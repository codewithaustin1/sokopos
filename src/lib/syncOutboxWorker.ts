import { auth } from './firebase';
import {
  type BatchOutboxCollectionName,
  flushOutboxMutationToFirestore,
  flushPendingDocsBatch,
  getFirestoreQuotaCooldownUntilMs,
  isDemoBusinessId,
  isFirestoreQuotaCooldownActive,
  markFirestoreQuotaExceeded,
  OutboxDispatchResult,
} from './firestoreService';
import { scheduleOwnerTenantDirtyPing } from './tenantSyncPing';
import {
  getAllOutboxEntries,
  removeOutboxEntries,
  updateOutboxEntries,
} from './localTerminalDb';
import { getStaffTerminalToken, syncStaffOutboxViaServer } from './pinSecurityService';
import {
  AtomicSaleCommitRequest,
  BufferedRollupDelta,
  commitAtomicSaleOnServer,
  CustomerCheckoutDelta,
  SaleStockConflict,
} from './posServerApi';
import {
  OutboxCollectionName,
  OutboxMutationEntry,
  OutboxStockConflictDetail,
} from '../types/storage';
import type { Customer, Product, Transaction } from '../types';

// Exponential backoff ladder: 5s -> 15s -> 45s -> 2m -> 5m
const BACKOFF_SCHEDULE_MS = [5_000, 15_000, 45_000, 120_000, 300_000];

export function computeNextRetryDelayMs(attempts: number): number {
  const idx = Math.max(0, Math.min(attempts - 1, BACKOFF_SCHEDULE_MS.length - 1));
  const base = BACKOFF_SCHEDULE_MS[idx];
  const jitter = Math.floor(Math.random() * 1000);
  return base + jitter;
}

export function isEtimsOutboxCollection(collectionName: OutboxCollectionName): boolean {
  return collectionName === 'etims_sales' || collectionName === 'etims_credit_notes';
}

function getOutboxPriorityRank(collectionName: OutboxCollectionName): number {
  if (collectionName === 'atomic_sales') return 0;
  if (collectionName === 'tenant_audit_logs' || collectionName === 'stock_movements') return 2;
  if (collectionName === 'etims_sales') return 2;
  if (collectionName === 'etims_credit_notes') return 3;
  return 1;
}

const BATCH_OUTBOX_COLLECTIONS = new Set<OutboxCollectionName>([
  'transactions',
  'products',
  'locations',
  'cashiers',
  'categories',
  'customers',
  'suppliers',
  'purchase_orders',
  'stocktake_audits',
  'analytics_daily_rollups',
]);

function isBatchableOutboxEntry(entry: OutboxMutationEntry): boolean {
  return (
    entry.operation === 'upsert' &&
    BATCH_OUTBOX_COLLECTIONS.has(entry.collectionName) &&
    (!entry.scopedFields || Object.keys(entry.scopedFields).length === 0)
  );
}

const OUTBOX_DIRTY_SCOPE_MAP: Record<
  string,
  Array<'catalog' | 'transactions' | 'business' | 'locations' | 'staff' | 'ops'>
> = {
  products: ['catalog'],
  categories: ['catalog'],
  locations: ['locations'],
  cashiers: ['staff'],
  transactions: ['transactions'],
  purchase_orders: ['ops'],
  goods_received_notes: ['ops'],
  stocktake_audits: ['ops'],
  shift_summary_dispatches: ['ops'],
};

export interface AtomicSaleReconciledEvent {
  entryId: string;
  transaction: Transaction;
  updatedProducts: Product[];
  updatedCustomer: Customer | null;
  customerDelta: CustomerCheckoutDelta | null;
  updatedRollup: Record<string, any> | null;
  rollupDelta: BufferedRollupDelta | null;
}

export interface AtomicSaleConflictEvent {
  entry: OutboxMutationEntry;
  code: string;
  error: string;
  conflicts?: SaleStockConflict[];
  updatedProducts?: Product[];
}

export interface OutboxFlushReport {
  ackedCount: number;
  retriedCount: number;
  deadLetteredCount: number;
  conflictCount: number;
  pausedAtomicSalesCount: number;
  quotaCooldownUntilMs: number;
  skippedQuotaOrOffline: boolean;
  remainingQueue: OutboxMutationEntry[];
  reconciledSales: AtomicSaleReconciledEvent[];
  saleConflicts: AtomicSaleConflictEvent[];
}

/**
 * Processes due `pending` and `retry_scheduled` entries from IndexedDB `sync_outbox`
 * for the active tenant. Orders `atomic_sales` and Firestore mutations first, followed by
 * `etims_sales`, and finally `etims_credit_notes` so KRA Credit Notes always link to fiscalized sales.
 *
 * When Firestore quota is exhausted (cooldown active or 429/503 FIRESTORE_QUOTA_EXCEEDED),
 * queued `atomic_sales` are paused in `retry_scheduled` WITHOUT incrementing `attempts` toward `dead_letter`.
 */
export async function flushSyncOutbox(params: {
  businessId: string;
  isOnline: boolean;
  includeScheduledOrDeadLetter?: boolean;
  dispatchEtimsOutboxEntry?: (entry: OutboxMutationEntry) => Promise<OutboxDispatchResult>;
}): Promise<OutboxFlushReport> {
  const allEntries = await getAllOutboxEntries();
  const staffToken = getStaffTerminalToken();
  const canUseFirebase = Boolean(auth.currentUser);
  const canUseStaffRelay = !canUseFirebase && Boolean(staffToken);

  if (
    !params.isOnline ||
    (!canUseFirebase && !canUseStaffRelay) ||
    !params.businessId ||
    isDemoBusinessId(params.businessId)
  ) {
    return {
      ackedCount: 0,
      retriedCount: 0,
      deadLetteredCount: 0,
      conflictCount: 0,
      pausedAtomicSalesCount: 0,
      quotaCooldownUntilMs: getFirestoreQuotaCooldownUntilMs(),
      skippedQuotaOrOffline: true,
      remainingQueue: allEntries,
      reconciledSales: [],
      saleConflicts: [],
    };
  }

  const now = Date.now();
  const dueEntries = allEntries
    .filter((entry) => {
      if (entry.businessId !== params.businessId) return false;
      if (isEtimsOutboxCollection(entry.collectionName) && !params.dispatchEtimsOutboxEntry) {
        return false;
      }
      if (params.includeScheduledOrDeadLetter) {
        return entry.status !== 'dead_letter' || params.includeScheduledOrDeadLetter;
      }
      if (entry.status === 'pending') return true;
      if (entry.status === 'retry_scheduled') return entry.nextRetryAt <= now;
      return false;
    })
    .sort((a, b) => {
      const rankDiff = getOutboxPriorityRank(a.collectionName) - getOutboxPriorityRank(b.collectionName);
      if (rankDiff !== 0) return rankDiff;
      return a.createdAt.localeCompare(b.createdAt);
    });

  const localOnlySyncLogIds = dueEntries
    .filter((entry) => entry.collectionName === 'sync_logs')
    .map((entry) => entry.id);
  const remoteDueEntries = dueEntries.filter((entry) => entry.collectionName !== 'sync_logs');

  if (remoteDueEntries.length === 0 && localOnlySyncLogIds.length === 0) {
    return {
      ackedCount: 0,
      retriedCount: 0,
      deadLetteredCount: 0,
      conflictCount: 0,
      pausedAtomicSalesCount: 0,
      quotaCooldownUntilMs: getFirestoreQuotaCooldownUntilMs(),
      skippedQuotaOrOffline: false,
      remainingQueue: allEntries,
      reconciledSales: [],
      saleConflicts: [],
    };
  }

  const ackedIds: string[] = [...localOnlySyncLogIds];
  const updatedEntries: OutboxMutationEntry[] = [];
  const reconciledSales: AtomicSaleReconciledEvent[] = [];
  const saleConflicts: AtomicSaleConflictEvent[] = [];
  let retriedCount = 0;
  let deadLetteredCount = 0;
  let conflictCount = 0;
  let pausedAtomicSalesCount = 0;
  let firestoreQuotaHit = isFirestoreQuotaCooldownActive();

  const scheduleQuotaPause = (entry: OutboxMutationEntry, reason?: string) => {
    const resumeAt = Math.max(Date.now() + 60_000, getFirestoreQuotaCooldownUntilMs() || Date.now() + 5 * 60_000);
    if (entry.collectionName === 'atomic_sales') {
      pausedAtomicSalesCount += 1;
    }
    // Preserve exact attempt count so quota pauses NEVER push valid sales into dead_letter
    updatedEntries.push({
      ...entry,
      status: 'retry_scheduled',
      nextRetryAt: resumeAt,
      updatedAt: new Date().toISOString(),
      lastError: reason || 'Paused during Firestore quota cooldown (auto-resumes)',
      errorCode: 'FIRESTORE_QUOTA_EXCEEDED',
    });
  };

  const handleEntryFailure = (
    entry: OutboxMutationEntry,
    errMsg: string,
    errorCode: string | undefined,
    retryable: boolean,
    conflictDetails?: OutboxStockConflictDetail[]
  ) => {
    const nextAttempts = entry.attempts + 1;
    const shouldDeadLetter = !retryable || nextAttempts >= entry.maxAttempts;
    const nowIso = new Date().toISOString();
    if (shouldDeadLetter) {
      deadLetteredCount += 1;
      updatedEntries.push({
        ...entry,
        attempts: nextAttempts,
        status: 'dead_letter',
        updatedAt: nowIso,
        lastError: errMsg,
        errorCode,
        ...(conflictDetails ? { conflictDetails } : {}),
      });
    } else {
      retriedCount += 1;
      updatedEntries.push({
        ...entry,
        attempts: nextAttempts,
        status: 'retry_scheduled',
        nextRetryAt: Date.now() + computeNextRetryDelayMs(nextAttempts),
        updatedAt: nowIso,
        lastError: errMsg,
        errorCode,
      });
    }
  };

  // Process atomic_sales first for both Firebase and Staff Terminal sessions
  const atomicSaleEntries = remoteDueEntries.filter((e) => e.collectionName === 'atomic_sales');
  const otherEntries = remoteDueEntries.filter((e) => e.collectionName !== 'atomic_sales');

  for (const entry of atomicSaleEntries) {
    if (firestoreQuotaHit || isFirestoreQuotaCooldownActive()) {
      firestoreQuotaHit = true;
      scheduleQuotaPause(
        entry,
        'Paused during Firestore quota cooldown (sale preserved safely; auto-resumes)'
      );
      continue;
    }

    const reqPayload = {
      ...(entry.payload as AtomicSaleCommitRequest),
      isOfflineReplay: true,
    };
    const commitRes = await commitAtomicSaleOnServer(reqPayload);
    if (commitRes.ok) {
      ackedIds.push(entry.id);
      reconciledSales.push({
        entryId: entry.id,
        transaction: commitRes.transaction,
        updatedProducts: commitRes.updatedProducts,
        updatedCustomer: commitRes.updatedCustomer,
        customerDelta: commitRes.customerDelta || null,
        updatedRollup: commitRes.updatedRollup,
        rollupDelta: commitRes.rollupDelta || null,
      });
    } else if (
      commitRes.quotaExhausted ||
      commitRes.code === 'FIRESTORE_QUOTA_EXCEEDED' ||
      commitRes.status === 429
    ) {
      markFirestoreQuotaExceeded(
        commitRes.retryAfterSeconds ? commitRes.retryAfterSeconds * 1000 : undefined
      );
      firestoreQuotaHit = true;
      scheduleQuotaPause(entry, commitRes.error);
    } else {
      const isBusinessConflict =
        commitRes.status === 409 &&
        (commitRes.code === 'INSUFFICIENT_STOCK' ||
          commitRes.code === 'INSUFFICIENT_LOYALTY_POINTS' ||
          commitRes.code === 'CREDIT_LIMIT_EXCEEDED' ||
          commitRes.code === 'C2B_ALREADY_CLAIMED');
      const isFatalValidation =
        commitRes.status === 400 || commitRes.status === 401 || commitRes.status === 403;

      if (isBusinessConflict) {
        conflictCount += 1;
        saleConflicts.push({
          entry,
          code: commitRes.code,
          error: commitRes.error,
          conflicts: commitRes.conflicts,
          updatedProducts: commitRes.updatedProducts,
        });
      }

      handleEntryFailure(
        entry,
        commitRes.error,
        commitRes.code,
        !(isBusinessConflict || isFatalValidation),
        commitRes.conflicts
      );
    }
  }

  if (canUseStaffRelay) {
    const dataEntries = otherEntries.filter((e) => !isEtimsOutboxCollection(e.collectionName));
    if (dataEntries.length > 0) {
      for (let i = 0; i < dataEntries.length; i += 40) {
        const batch = dataEntries.slice(i, i + 40);
        if (firestoreQuotaHit || isFirestoreQuotaCooldownActive()) {
          firestoreQuotaHit = true;
          batch.forEach((entry) => scheduleQuotaPause(entry));
          continue;
        }
        const relayRes = await syncStaffOutboxViaServer(
          batch.map((e) => ({
            id: e.id,
            collectionName: e.collectionName,
            docId: e.docId,
            operation: e.operation,
            payload: e.payload,
            ...(e.scopedFields ? { scopedFields: e.scopedFields } : {}),
          })),
          staffToken
        );
        const ackSet = new Set(relayRes.ackedIds);
        for (const entry of batch) {
          if (ackSet.has(entry.id)) {
            ackedIds.push(entry.id);
          } else if (relayRes.quotaExhausted || relayRes.unavailable) {
            if (relayRes.quotaExhausted) {
              markFirestoreQuotaExceeded(
                relayRes.retryAfterSeconds ? relayRes.retryAfterSeconds * 1000 : undefined
              );
            }
            firestoreQuotaHit = true;
            scheduleQuotaPause(entry, relayRes.error);
          } else {
            const failInfo = relayRes.failed.find((f) => f.id === entry.id);
            handleEntryFailure(
              entry,
              failInfo?.error || relayRes.error || 'Staff sync relay rejected mutation.',
              relayRes.code || 'staff-relay-error',
              failInfo ? failInfo.retryable : true
            );
          }
        }
      }
    }
  } else {
    const dispatchSingleEntry = async (entry: OutboxMutationEntry) => {
      const isEtims = isEtimsOutboxCollection(entry.collectionName);

      if (!isEtims && (firestoreQuotaHit || isFirestoreQuotaCooldownActive())) {
        scheduleQuotaPause(entry);
        firestoreQuotaHit = true;
        return;
      }

      const res: OutboxDispatchResult = isEtims
        ? await params.dispatchEtimsOutboxEntry!(entry)
        : await flushOutboxMutationToFirestore(entry);

      if (res.status === 'acked') {
        ackedIds.push(entry.id);
      } else if (res.status === 'skipped_offline_or_quota') {
        if (!isEtims) {
          firestoreQuotaHit = true;
          scheduleQuotaPause(entry, res.reason);
        } else {
          updatedEntries.push({
            ...entry,
            status: 'retry_scheduled',
            nextRetryAt: Date.now() + 60_000,
            updatedAt: new Date().toISOString(),
            lastError: res.reason,
            errorCode: 'etims-deferred',
          });
        }
      } else {
        handleEntryFailure(entry, res.error, res.errorCode, res.retryable);
      }
    };

    const pingBatchScopes = (committedEntries: OutboxMutationEntry[]) => {
      const scopes = new Set<'catalog' | 'transactions' | 'business' | 'locations' | 'staff' | 'ops'>();
      for (const entry of committedEntries) {
        const entryScopes = OUTBOX_DIRTY_SCOPE_MAP[entry.collectionName];
        if (entryScopes) {
          entryScopes.forEach((s) => scopes.add(s));
        }
      }
      if (scopes.size > 0) {
        scheduleOwnerTenantDirtyPing({
          businessId: params.businessId,
          scopes: Array.from(scopes),
          reason: 'owner_outbox_batch_upsert',
        });
      }
    };

    const flushBatchRun = async (runEntries: OutboxMutationEntry[]) => {
      if (runEntries.length === 0) return;
      if (runEntries.length === 1) {
        await dispatchSingleEntry(runEntries[0]);
        return;
      }
      const OUTBOX_BATCH_CHUNK = 400;
      for (let i = 0; i < runEntries.length; i += OUTBOX_BATCH_CHUNK) {
        const chunk = runEntries.slice(i, i + OUTBOX_BATCH_CHUNK);
        if (firestoreQuotaHit || isFirestoreQuotaCooldownActive()) {
          firestoreQuotaHit = true;
          chunk.forEach((entry) => scheduleQuotaPause(entry));
          continue;
        }
        try {
          const committed = await flushPendingDocsBatch(
            chunk.map((entry) => ({
              collectionName: entry.collectionName as BatchOutboxCollectionName,
              id: entry.docId,
              data: entry.payload,
              businessId: entry.businessId,
            }))
          );
          if (committed === chunk.length) {
            chunk.forEach((entry) => ackedIds.push(entry.id));
            pingBatchScopes(chunk);
          } else if (isFirestoreQuotaCooldownActive()) {
            firestoreQuotaHit = true;
            chunk.forEach((entry) => scheduleQuotaPause(entry));
          } else {
            // Replay chunk entry-by-entry so skipped demo/invalid records or single-doc failures handle cleanly
            for (const entry of chunk) {
              await dispatchSingleEntry(entry);
            }
          }
        } catch {
          if (isFirestoreQuotaCooldownActive()) {
            firestoreQuotaHit = true;
            chunk.forEach((entry) => scheduleQuotaPause(entry));
          } else {
            // Fallback to single-doc dispatch (preserves tenant permission self-heal and dead-letter rules)
            for (const entry of chunk) {
              await dispatchSingleEntry(entry);
            }
          }
        }
      }
    };

    let pendingBatchRun: OutboxMutationEntry[] = [];
    for (const entry of otherEntries) {
      if (!isEtimsOutboxCollection(entry.collectionName) && isBatchableOutboxEntry(entry)) {
        pendingBatchRun.push(entry);
      } else {
        if (pendingBatchRun.length > 0) {
          await flushBatchRun(pendingBatchRun);
          pendingBatchRun = [];
        }
        await dispatchSingleEntry(entry);
      }
    }
    if (pendingBatchRun.length > 0) {
      await flushBatchRun(pendingBatchRun);
    }
  }

  if (ackedIds.length > 0) {
    await removeOutboxEntries(ackedIds);
  }
  if (updatedEntries.length > 0) {
    await updateOutboxEntries(updatedEntries);
  }

  const remainingQueue = await getAllOutboxEntries();
  return {
    ackedCount: ackedIds.length,
    retriedCount,
    deadLetteredCount,
    conflictCount,
    pausedAtomicSalesCount,
    quotaCooldownUntilMs: getFirestoreQuotaCooldownUntilMs(),
    skippedQuotaOrOffline: firestoreQuotaHit,
    remainingQueue,
    reconciledSales,
    saleConflicts,
  };
}

export async function resetOutboxEntriesForImmediateRetry(
  entryIds: string[]
): Promise<OutboxMutationEntry[]> {
  if (entryIds.length === 0) return getAllOutboxEntries();
  const idSet = new Set(entryIds);
  const all = await getAllOutboxEntries();
  const toReset = all
    .filter((e) => idSet.has(e.id))
    .map<OutboxMutationEntry>((e) => ({
      ...e,
      status: 'pending',
      attempts: 0,
      nextRetryAt: Date.now(),
      updatedAt: new Date().toISOString(),
    }));
  if (toReset.length > 0) {
    await updateOutboxEntries(toReset);
  }
  return getAllOutboxEntries();
}
