import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { ShiftSession } from '../types';
import { auth, db } from './firebase';
import {
  OperationType,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  logFirestoreErrorInfo,
  markFirestoreQuotaExceeded,
  sanitizeForFirestore,
} from './firestoreService';

const SHIFTS_COLLECTION = 'shifts';
const MAX_SYNCED_SHIFTS = 50;
const MAX_SHIFT_LIST_ENTRIES = 200;

export type SaveShiftOutcome = {
  synced: boolean;
  remoteShift?: ShiftSession;
  reason: 'ok' | 'already_closed' | 'skipped' | 'permission_denied' | 'quota' | 'error';
};

const shiftWriteChains = new Map<string, Promise<unknown>>();

function serializeShiftWrite<T>(shiftId: string, fn: () => Promise<T>): Promise<T> {
  const previous = shiftWriteChains.get(shiftId) || Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  shiftWriteChains.set(shiftId, next);
  return next.finally(() => {
    if (shiftWriteChains.get(shiftId) === next) {
      shiftWriteChains.delete(shiftId);
    }
  });
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function isPermissionDeniedError(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
  const message = String((error as { message?: unknown } | null)?.message || error || '').toLowerCase();
  return code === 'permission-denied' || message.includes('missing or insufficient permissions');
}

function isDemoTenant(businessId?: string | null): boolean {
  if (!businessId) return true;
  return businessId === 'biz-demo' || businessId.startsWith('demo-');
}

function parseIsoMs(val?: string | null): number {
  if (!val) return 0;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : 0;
}

export function getShiftFreshnessMs(shift: ShiftSession): number {
  return Math.max(
    parseIsoMs(shift.updatedAt),
    parseIsoMs(shift.closedAt),
    parseIsoMs(shift.interruptedAt),
    parseIsoMs(shift.openedAt)
  );
}

const STATUS_PRIORITY: Record<ShiftSession['status'], number> = {
  open: 1,
  interrupted: 2,
  closed: 3,
};

function sortShiftsNewestFirst(shifts: ShiftSession[]): ShiftSession[] {
  return [...shifts].sort((a, b) => parseIsoMs(b.openedAt) - parseIsoMs(a.openedAt));
}

/**
 * Merges local and remote shifts for a tenant deterministically by shift ID.
 * Prefers the copy with the latest mutation timestamp; on ties, respects
 * terminal `closed` status and richer drop/expense lists.
 */
export function mergeShiftLists(
  localShifts: ShiftSession[],
  remoteShifts: ShiftSession[]
): ShiftSession[] {
  const merged = new Map<string, ShiftSession>();

  const upsert = (candidate: ShiftSession) => {
    const existing = merged.get(candidate.id);
    if (!existing) {
      merged.set(candidate.id, candidate);
      return;
    }

    // Closed shifts are immutable financial records once finalized.
    if (existing.status === 'closed' && candidate.status !== 'closed') {
      return;
    }
    if (candidate.status === 'closed' && existing.status !== 'closed') {
      merged.set(candidate.id, candidate);
      return;
    }

    const existingTs = getShiftFreshnessMs(existing);
    const candidateTs = getShiftFreshnessMs(candidate);

    if (candidateTs > existingTs) {
      merged.set(candidate.id, candidate);
      return;
    }

    if (candidateTs === existingTs) {
      const candidateScore =
        (STATUS_PRIORITY[candidate.status] || 0) * 10000 +
        (candidate.cashDrops?.length || 0) +
        (candidate.expenses?.length || 0);
      const existingScore =
        (STATUS_PRIORITY[existing.status] || 0) * 10000 +
        (existing.cashDrops?.length || 0) +
        (existing.expenses?.length || 0);
      if (candidateScore > existingScore) {
        merged.set(candidate.id, candidate);
      }
    }
  };

  localShifts.forEach(upsert);
  remoteShifts.forEach(upsert);

  return sortShiftsNewestFirst(Array.from(merged.values()));
}

function clampNonNegative(n: unknown, max: number): number {
  const parsed = Number(n);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(max, Number(parsed.toFixed(2)));
}

function clampSigned(n: unknown, maxAbs: number): number {
  const parsed = Number(n);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(-maxAbs, Math.min(maxAbs, Number(parsed.toFixed(2))));
}

function prepareShiftForFirestore(shift: ShiftSession): Record<string, any> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, any> = {
    id: String(shift.id).trim().slice(0, 128),
    shiftNumber: String(shift.shiftNumber || shift.id).trim().slice(0, 64) || String(shift.id).slice(0, 64),
    businessId: String(shift.businessId).trim().slice(0, 128),
    locationId: String(shift.locationId || 'loc-main').trim().slice(0, 128) || 'loc-main',
    locationName: String(shift.locationName || 'Main Branch').slice(0, 160),
    terminalName: String(shift.terminalName || 'Terminal #01').slice(0, 160),
    cashierId: String(shift.cashierId || 'unknown').trim().slice(0, 128) || 'unknown',
    cashierName: String(shift.cashierName || 'Cashier').slice(0, 160),
    openedAt: String(shift.openedAt || nowIso).slice(0, 64),
    openingFloat: clampNonNegative(shift.openingFloat, 100000000),
    status:
      shift.status === 'closed' || shift.status === 'interrupted'
        ? shift.status
        : 'open',
    cashDrops: Array.isArray(shift.cashDrops)
      ? shift.cashDrops.filter((item) => isPlainRecord(item)).slice(0, MAX_SHIFT_LIST_ENTRIES)
      : [],
    expenses: Array.isArray(shift.expenses)
      ? shift.expenses.filter((item) => isPlainRecord(item)).slice(0, MAX_SHIFT_LIST_ENTRIES)
      : [],
    cashSales: clampNonNegative(shift.cashSales, 1000000000),
    cashRefunds: clampNonNegative(shift.cashRefunds, 1000000000),
    mpesaSales: clampNonNegative(shift.mpesaSales, 1000000000),
    cardSales: clampNonNegative(shift.cardSales, 1000000000),
    totalSales: clampNonNegative(shift.totalSales, 1000000000),
    transactionCount: Math.max(
      0,
      Math.min(1000000, Math.round(Number(shift.transactionCount) || 0))
    ),
    updatedAt: String(shift.updatedAt || nowIso).slice(0, 64),
  };

  if (isPlainRecord(shift.openingFloatDenominations)) {
    payload.openingFloatDenominations = shift.openingFloatDenominations;
  }
  if (shift.openingNotes !== undefined) {
    payload.openingNotes = String(shift.openingNotes || '').slice(0, 500);
  }
  if (shift.interruptedAt !== undefined) {
    payload.interruptedAt = String(shift.interruptedAt).slice(0, 64);
  }
  if (
    shift.interruptionReason === 'timeout' ||
    shift.interruptionReason === 'admin_action' ||
    shift.interruptionReason === 'system_restart'
  ) {
    payload.interruptionReason = shift.interruptionReason;
  }
  if (shift.interruptedByAdminEmail !== undefined) {
    payload.interruptedByAdminEmail = String(shift.interruptedByAdminEmail).slice(0, 160);
  }
  if (shift.interruptionNote !== undefined) {
    payload.interruptionNote = String(shift.interruptionNote).slice(0, 1000);
  }
  if (shift.closedAt !== undefined) {
    payload.closedAt = String(shift.closedAt).slice(0, 64);
  }
  if (shift.closedByCashierId !== undefined) {
    payload.closedByCashierId = String(shift.closedByCashierId).slice(0, 128);
  }
  if (shift.closedByCashierName !== undefined) {
    payload.closedByCashierName = String(shift.closedByCashierName).slice(0, 160);
  }
  if (shift.closingCountedCash !== undefined) {
    payload.closingCountedCash = clampNonNegative(shift.closingCountedCash, 1000000000);
  }
  if (isPlainRecord(shift.closingDenominations)) {
    payload.closingDenominations = shift.closingDenominations;
  }
  if (shift.expectedCash !== undefined) {
    payload.expectedCash = clampSigned(shift.expectedCash, 1000000000);
  }
  if (shift.cashVariance !== undefined) {
    payload.cashVariance = clampSigned(shift.cashVariance, 1000000000);
  }
  if (shift.closingNotes !== undefined) {
    payload.closingNotes = String(shift.closingNotes || '').slice(0, 1000);
  }
  if (shift.handoverToCashierId !== undefined) {
    payload.handoverToCashierId = String(shift.handoverToCashierId).slice(0, 128);
  }
  if (shift.handoverToCashierName !== undefined) {
    payload.handoverToCashierName = String(shift.handoverToCashierName).slice(0, 160);
  }

  return sanitizeForFirestore(payload);
}

export async function saveShiftToFirestoreDetailed(shift: ShiftSession): Promise<SaveShiftOutcome> {
  if (!shift?.id || isDemoTenant(shift.businessId)) {
    return { synced: false, reason: 'skipped' };
  }
  if (!auth.currentUser) {
    return { synced: false, reason: 'skipped' };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: false, reason: 'skipped' };
  }
  if (isFirestoreQuotaCooldownActive()) {
    return { synced: false, reason: 'quota' };
  }

  const path = `${SHIFTS_COLLECTION}/${shift.id}`;
  return serializeShiftWrite(shift.id, async () => {
    const ref = doc(db, SHIFTS_COLLECTION, shift.id);
    const payload = prepareShiftForFirestore(shift);

    try {
      await setDoc(ref, payload);
      return { synced: true, reason: 'ok' };
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return { synced: false, reason: 'quota' };
      }

      if (isPermissionDeniedError(error)) {
        // Reconcile against authoritative remote doc: closed shifts are immutable
        // financial records, and local drift on openedAt must preserve the server value.
        try {
          const remoteSnap = await getDoc(ref);
          if (remoteSnap.exists()) {
            const remoteData = {
              ...(remoteSnap.data() as ShiftSession),
              id: remoteSnap.id,
              isPendingCloudSync: false,
            };

            if (remoteData.businessId === shift.businessId) {
              if (remoteData.status === 'closed') {
                return { synced: true, remoteShift: remoteData, reason: 'already_closed' };
              }
              if (remoteData.openedAt && remoteData.openedAt !== payload.openedAt) {
                const retryPayload = { ...payload, openedAt: remoteData.openedAt };
                await setDoc(ref, retryPayload);
                return {
                  synced: true,
                  remoteShift: {
                    ...shift,
                    openedAt: remoteData.openedAt,
                    isPendingCloudSync: false,
                  },
                  reason: 'ok',
                };
              }
            }
          }
        } catch (reconcileError) {
          if (isFirestoreQuotaError(reconcileError)) {
            markFirestoreQuotaExceeded();
            return { synced: false, reason: 'quota' };
          }
        }

        logFirestoreErrorInfo(error, OperationType.WRITE, path);
        return { synced: false, reason: 'permission_denied' };
      }

      logFirestoreErrorInfo(error, OperationType.WRITE, path);
      return { synced: false, reason: 'error' };
    }
  });
}

export async function saveShiftToFirestore(shift: ShiftSession): Promise<boolean> {
  const result = await saveShiftToFirestoreDetailed(shift);
  return result.synced;
}

export async function fetchShiftsFromFirestore(businessId: string): Promise<ShiftSession[]> {
  if (isDemoTenant(businessId) || !auth.currentUser) return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
  if (isFirestoreQuotaCooldownActive()) return [];

  try {
    const q = query(
      collection(db, SHIFTS_COLLECTION),
      where('businessId', '==', businessId),
      limit(MAX_SYNCED_SHIFTS)
    );
    const snap = await getDocs(q);
    const shifts: ShiftSession[] = snap.docs.map((docSnap) => ({
      ...(docSnap.data() as ShiftSession),
      id: docSnap.id,
      isPendingCloudSync: false,
    }));
    return sortShiftsNewestFirst(shifts);
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return [];
    }
    logFirestoreErrorInfo(error, OperationType.LIST, SHIFTS_COLLECTION);
    return [];
  }
}

export function subscribeToTenantShifts(
  businessId: string,
  onShifts: (shifts: ShiftSession[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (isDemoTenant(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return () => {};
  }

  const q = query(
    collection(db, SHIFTS_COLLECTION),
    where('businessId', '==', businessId),
    limit(MAX_SYNCED_SHIFTS)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const shifts: ShiftSession[] = snapshot.docs.map((docSnap) => ({
        ...(docSnap.data() as ShiftSession),
        id: docSnap.id,
        isPendingCloudSync: false,
      }));
      onShifts(sortShiftsNewestFirst(shifts));
    },
    (error) => {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
      } else {
        logFirestoreErrorInfo(error, OperationType.LIST, SHIFTS_COLLECTION);
      }
      onError?.(error);
    }
  );
}
