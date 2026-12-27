import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import {
  handleFirestoreError,
  isDemoBusinessId,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
  OperationType,
} from './firestoreService';
import { enqueueOutboxMutations, getAllOutboxEntries } from './localTerminalDb';
import { normalizeTimestampToIso } from './tenantAuditService';
import type {
  StockMovementEntry,
  StockMovementReferenceType,
  StockMovementType,
  TenantAuditSeverity,
  UnifiedActivityItem,
} from '../types/activity';
import type { OutboxMutationEntry } from '../types/storage';

const VALID_ID_PATTERN = /^[a-zA-Z0-9_.\-]+$/;
const MAX_LOCAL_CACHE_PER_BIZ = 400;

const localSessionMovementsByBiz = new Map<string, StockMovementEntry[]>();

function clampString(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeId(raw: unknown, fallbackPrefix = 'mov'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.\-]/g, '_')
    .slice(0, 128);
  if (cleaned && VALID_ID_PATTERN.test(cleaned)) return cleaned;
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function clampFiniteNumber(val: unknown, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(min, Math.min(max, num));
}

function detectSourceDevice(): string {
  if (typeof navigator === 'undefined') return 'pos-terminal';
  const ua = navigator.userAgent || '';
  const platform = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad/i.test(ua)
    ? 'iOS'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Mac/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Browser';
  const isPwa =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return `${platform} ${isPwa ? 'PWA' : 'Web'}`.slice(0, 120);
}

export interface BuildStockMovementInput {
  id?: string;
  businessId: string;
  productId: string;
  productName: string;
  sku?: string;
  locationId: string;
  locationName: string;
  movementType: StockMovementType;
  previousQty: number;
  newQty: number;
  deltaQty?: number;
  unitCost?: number | null;
  referenceType: StockMovementReferenceType;
  referenceId: string;
  referenceCode?: string | null;
  counterpartyLocationId?: string | null;
  counterpartyLocationName?: string | null;
  reason?: string | null;
  actorId: string;
  actorName: string;
  actorRole: string;
  authorizingSupervisorName?: string | null;
  occurredAt?: string;
}

export function buildStockMovementEntry(input: BuildStockMovementInput): StockMovementEntry {
  const previousQty = Number(clampFiniteNumber(input.previousQty, -100_000_000, 100_000_000).toFixed(4));
  const newQty = Number(clampFiniteNumber(input.newQty, -100_000_000, 100_000_000).toFixed(4));
  const rawDelta =
    typeof input.deltaQty === 'number' && Number.isFinite(input.deltaQty)
      ? input.deltaQty
      : newQty - previousQty;
  const deltaQty = Number(clampFiniteNumber(rawDelta, -100_000_000, 100_000_000).toFixed(4));

  const unitCost =
    typeof input.unitCost === 'number' && Number.isFinite(input.unitCost) && input.unitCost >= 0
      ? Number(clampFiniteNumber(input.unitCost, 0, 100_000_000).toFixed(4))
      : null;

  const totalValue =
    unitCost !== null
      ? Number(clampFiniteNumber(deltaQty * unitCost, -1_000_000_000, 1_000_000_000).toFixed(2))
      : null;

  const nowIso = new Date().toISOString();
  const id = sanitizeId(
    input.id ||
      `mov-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    'mov'
  );

  return {
    id,
    businessId: sanitizeId(input.businessId, 'biz'),
    productId: sanitizeId(input.productId, 'prod'),
    productName: clampString(input.productName || 'Item', 200) || 'Item',
    sku: clampString(input.sku || '', 120),
    locationId: sanitizeId(input.locationId, 'loc'),
    locationName: clampString(input.locationName || input.locationId, 160),
    movementType: input.movementType,
    previousQty,
    deltaQty,
    newQty,
    unitCost,
    totalValue,
    referenceType: input.referenceType,
    referenceId: clampString(input.referenceId || id, 160) || id,
    referenceCode: input.referenceCode ? clampString(input.referenceCode, 80) : null,
    counterpartyLocationId: input.counterpartyLocationId
      ? clampString(input.counterpartyLocationId, 128)
      : null,
    counterpartyLocationName: input.counterpartyLocationName
      ? clampString(input.counterpartyLocationName, 160)
      : null,
    reason: input.reason ? clampString(input.reason, 600) : null,
    actorId: clampString(input.actorId || 'system', 128) || 'system',
    actorName: clampString(input.actorName || 'Staff', 160) || 'Staff',
    actorRole: clampString(input.actorRole || 'staff', 64) || 'staff',
    authorizingSupervisorName: input.authorizingSupervisorName
      ? clampString(input.authorizingSupervisorName, 160)
      : null,
    occurredAt: clampString(input.occurredAt || nowIso, 64) || nowIso,
    recordedAt: null,
    sourceDevice: detectSourceDevice(),
  };
}

function recordLocalSessionMovements(entries: StockMovementEntry[]): void {
  for (const entry of entries) {
    if (!entry.businessId) continue;
    const list = localSessionMovementsByBiz.get(entry.businessId) || [];
    if (!list.some((existing) => existing.id === entry.id)) {
      list.unshift(entry);
      if (list.length > MAX_LOCAL_CACHE_PER_BIZ) {
        list.length = MAX_LOCAL_CACHE_PER_BIZ;
      }
      localSessionMovementsByBiz.set(entry.businessId, list);
    }
  }
}

export function getLocalSessionStockMovements(
  businessId: string,
  filter?: StockMovementFilter
): StockMovementEntry[] {
  const list = localSessionMovementsByBiz.get(businessId) || [];
  return list.filter((entry) => matchesMovementFilter(entry, filter));
}

export interface StockMovementFilter {
  productId?: string;
  locationId?: string;
  movementType?: StockMovementType | 'all' | 'refunds_voids' | 'adjustments';
  startIso?: string;
  endIso?: string;
}

export function matchesMovementFilter(
  entry: StockMovementEntry,
  filter?: StockMovementFilter
): boolean {
  if (!filter) return true;
  if (filter.productId && entry.productId !== filter.productId) return false;
  if (filter.locationId && filter.locationId !== 'all' && entry.locationId !== filter.locationId) {
    return false;
  }
  if (filter.movementType && filter.movementType !== 'all') {
    if (filter.movementType === 'refunds_voids') {
      if (entry.movementType !== 'refund_restock' && entry.movementType !== 'void_restock') {
        return false;
      }
    } else if (filter.movementType === 'adjustments') {
      if (entry.movementType !== 'manual_adjustment' && entry.movementType !== 'write_off') {
        return false;
      }
    } else if (entry.movementType !== filter.movementType) {
      return false;
    }
  }
  if (filter.startIso && entry.occurredAt < filter.startIso) return false;
  if (filter.endIso && entry.occurredAt > filter.endIso) return false;
  return true;
}

/**
 * Enqueues append-only stock movement entries into IndexedDB `sync_outbox`.
 * Also retains a bounded in-memory buffer so Demo mode & immediate UI inspection
 * reflect newly posted movements right away before cloud acknowledgement.
 */
export async function enqueueStockMovements(entries: StockMovementEntry[]): Promise<void> {
  const validEntries = entries.filter((e) => e && e.businessId && e.productId && e.locationId);
  if (validEntries.length === 0) return;

  recordLocalSessionMovements(validEntries);

  const cloudEntries = validEntries.filter((e) => !isDemoBusinessId(e.businessId));
  if (cloudEntries.length === 0) return;

  const nowIso = new Date().toISOString();
  const mutations: OutboxMutationEntry[] = cloudEntries.map((entry) => {
    const payload: Record<string, any> = {
      id: entry.id,
      businessId: entry.businessId,
      locationId: entry.locationId,
      locationName: entry.locationName,
      productId: entry.productId,
      productName: entry.productName,
      sku: entry.sku,
      movementType: entry.movementType,
      previousQty: entry.previousQty,
      deltaQty: entry.deltaQty,
      newQty: entry.newQty,
      occurredAt: entry.occurredAt,
      actorId: entry.actorId,
      actorName: entry.actorName,
      actorRole: entry.actorRole,
      referenceType: entry.referenceType,
      referenceId: entry.referenceId,
    };
    if (entry.unitCost !== null && entry.unitCost !== undefined) payload.unitCost = entry.unitCost;
    if (entry.totalValue !== null && entry.totalValue !== undefined) payload.totalValue = entry.totalValue;
    if (entry.authorizingSupervisorName) payload.authorizingSupervisorName = entry.authorizingSupervisorName;
    if (entry.referenceCode) payload.referenceCode = entry.referenceCode;
    if (entry.counterpartyLocationId) payload.counterpartyLocationId = entry.counterpartyLocationId;
    if (entry.counterpartyLocationName) payload.counterpartyLocationName = entry.counterpartyLocationName;
    if (entry.reason) payload.reason = entry.reason;
    if (entry.sourceDevice) payload.sourceDevice = entry.sourceDevice;

    return {
      id: `mov-${entry.id}`,
      businessId: entry.businessId,
      collectionName: 'stock_movements',
      docId: entry.id,
      operation: 'upsert',
      payload,
      status: 'pending',
      attempts: 0,
      maxAttempts: 10,
      createdAt: nowIso,
      updatedAt: nowIso,
      nextRetryAt: 0,
      label: `Stock: ${entry.movementType} (${entry.sku || entry.productName})`,
    };
  });

  try {
    await enqueueOutboxMutations(mutations);
  } catch (err) {
    console.warn('Could not enqueue stock movement entries:', err);
  }
}

export async function fetchPendingLocalStockMovements(
  businessId: string,
  filter?: StockMovementFilter
): Promise<StockMovementEntry[]> {
  try {
    const outbox = await getAllOutboxEntries();
    return outbox
      .filter((e) => e.collectionName === 'stock_movements' && e.businessId === businessId)
      .map((e) => e.payload as StockMovementEntry)
      .filter((entry) => matchesMovementFilter(entry, filter))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  } catch {
    return [];
  }
}

export interface FetchStockMovementsPageParams {
  businessId: string;
  productId?: string;
  locationId?: string;
  movementType?: StockMovementType | 'all' | 'refunds_voids' | 'adjustments';
  startIso?: string;
  endIso?: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot | null;
}

export interface FetchStockMovementsPageResult {
  items: StockMovementEntry[];
  nextCursor: QueryDocumentSnapshot | null;
  hasMore: boolean;
  error: string | null;
  quotaHit: boolean;
}

export async function fetchStockMovementsPage(
  params: FetchStockMovementsPageParams
): Promise<FetchStockMovementsPageResult> {
  if (!db || !auth.currentUser || !params.businessId || isDemoBusinessId(params.businessId)) {
    return { items: [], nextCursor: null, hasMore: false, error: null, quotaHit: false };
  }

  if (isFirestoreQuotaCooldownActive()) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      error: 'Cloud read quota cooldown is active. Showing local and pending movements.',
      quotaHit: true,
    };
  }

  const pageSize = Math.min(Math.max(params.pageSize || 35, 10), 80);
  const constraints: QueryConstraint[] = [where('businessId', '==', params.businessId)];

  if (params.productId) {
    constraints.push(where('productId', '==', params.productId));
  }
  if (params.locationId && params.locationId !== 'all') {
    constraints.push(where('locationId', '==', params.locationId));
  }
  const exactType =
    params.movementType &&
    params.movementType !== 'all' &&
    params.movementType !== 'refunds_voids' &&
    params.movementType !== 'adjustments'
      ? params.movementType
      : null;
  if (exactType && !params.productId) {
    constraints.push(where('movementType', '==', exactType));
  }
  if (params.startIso) {
    constraints.push(where('occurredAt', '>=', params.startIso));
  }
  if (params.endIso) {
    constraints.push(where('occurredAt', '<=', params.endIso));
  }

  constraints.push(orderBy('occurredAt', 'desc'), orderBy(documentId(), 'desc'), limit(pageSize));
  if (params.cursor) {
    constraints.push(startAfter(params.cursor));
  }

  try {
    const snap = await getDocs(query(collection(db, 'stock_movements'), ...constraints));
    const items = snap.docs
      .map((docSnap) => {
        const raw = docSnap.data() as Record<string, any>;
        return {
          ...raw,
          id: raw.id || docSnap.id,
          occurredAt: normalizeTimestampToIso(raw.occurredAt),
          recordedAt: normalizeTimestampToIso(raw.recordedAt) || null,
        } as StockMovementEntry;
      })
      .filter((entry) =>
        matchesMovementFilter(entry, {
          productId: params.productId,
          locationId: params.locationId,
          movementType: params.movementType,
          startIso: params.startIso,
          endIso: params.endIso,
        })
      );

    const hasMore = snap.docs.length === pageSize;
    return {
      items,
      nextCursor: hasMore ? snap.docs[snap.docs.length - 1] : null,
      hasMore,
      error: null,
      quotaHit: false,
    };
  } catch (err: any) {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaExceeded();
      return {
        items: [],
        nextCursor: null,
        hasMore: false,
        error: 'Cloud read quota reached. Showing locally cached and pending movements.',
        quotaHit: true,
      };
    }
    const code = String(err?.code || '');
    if (code === 'permission-denied') {
      try {
        handleFirestoreError(err, OperationType.LIST, 'stock_movements');
      } catch {
        // Keep UI graceful
      }
      return {
        items: [],
        nextCursor: null,
        hasMore: false,
        error: 'Stock ledger access requires Manager, Inventory Clerk, Owner, or Super Admin permissions.',
        quotaHit: false,
      };
    }
    console.warn('[StockMovements] Query notice:', err);
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      error: 'Could not load older stock movements from the cloud right now.',
      quotaHit: false,
    };
  }
}

export function formatMovementTypeLabel(type: StockMovementType): string {
  switch (type) {
    case 'sale':
      return 'Sale';
    case 'refund_restock':
      return 'Refund Restock';
    case 'void_restock':
      return 'Void Restock';
    case 'manual_adjustment':
      return 'Manual Adjustment';
    case 'write_off':
      return 'Write-Off / Shrinkage';
    case 'transfer_out':
      return 'Transfer Out';
    case 'transfer_in':
      return 'Transfer In';
    case 'grn_receipt':
      return 'GRN Receipt';
    case 'stocktake_adjustment':
      return 'Stocktake Adjustment';
    default:
      return String(type).replace(/_/g, ' ');
  }
}

export function mapStockMovementToUnified(
  entry: StockMovementEntry,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced'
): UnifiedActivityItem {
  const severity: TenantAuditSeverity =
    entry.movementType === 'write_off'
      ? 'critical'
      : entry.movementType === 'manual_adjustment' ||
        entry.movementType === 'stocktake_adjustment' ||
        entry.movementType === 'void_restock'
      ? 'warning'
      : 'info';

  const signedDelta = entry.deltaQty > 0 ? `+${entry.deltaQty}` : String(entry.deltaQty);
  const label = formatMovementTypeLabel(entry.movementType);
  const summaryParts = [
    `${entry.productName}${entry.sku ? ` (${entry.sku})` : ''}`,
    `${signedDelta} units (${entry.previousQty} → ${entry.newQty})`,
  ];
  if (entry.counterpartyLocationName) {
    summaryParts.push(
      entry.movementType === 'transfer_out'
        ? `to ${entry.counterpartyLocationName}`
        : `from ${entry.counterpartyLocationName}`
    );
  }

  return {
    id: entry.id,
    dedupeKey: `mov:${entry.id}`,
    source: syncState === 'pending_sync' ? 'local_pending' : 'stock_movements',
    nature: 'stock_movements',
    eventFamily: 'stock_movement',
    category: entry.movementType,
    action: entry.movementType,
    actionLabel: label,
    severity,
    occurredAt: entry.occurredAt,
    recordedAt: entry.recordedAt || null,
    actorId: entry.actorId,
    actorName: entry.actorName,
    actorRole: entry.actorRole,
    authorizingSupervisorName: entry.authorizingSupervisorName || null,
    locationId: entry.locationId,
    locationName: entry.locationName,
    recordType: entry.referenceType,
    recordId: entry.referenceId,
    referenceCode: entry.referenceCode || entry.referenceId,
    reason: entry.reason || null,
    summary: summaryParts.join(' · '),
    amount: typeof entry.totalValue === 'number' ? entry.totalValue : null,
    syncState,
    beforeValue: {
      quantity: entry.previousQty,
      location: entry.locationName,
    },
    afterValue: {
      quantity: entry.newQty,
      delta: signedDelta,
      location: entry.locationName,
    },
    details: {
      productId: entry.productId,
      productName: entry.productName,
      sku: entry.sku,
      movementType: label,
      previousQty: entry.previousQty,
      deltaQty: entry.deltaQty,
      newQty: entry.newQty,
      unitCost: entry.unitCost ?? null,
      totalValue: entry.totalValue ?? null,
      referenceType: entry.referenceType,
      referenceCode: entry.referenceCode || entry.referenceId,
      counterpartyLocation: entry.counterpartyLocationName || null,
      sourceDevice: entry.sourceDevice || null,
    },
    raw: entry,
  };
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportStockMovementsCsv(
  items: Array<StockMovementEntry & { syncState?: string }>,
  label: string,
  currency: string,
  includeCost = false
): void {
  const headers = [
    'Event Time',
    'Cloud Recorded Time',
    'SKU',
    'Product',
    'Branch',
    'Movement Type',
    'Previous Qty',
    'Delta Qty',
    'New Qty',
    ...(includeCost ? [`Unit Cost (${currency})`, `Total Value (${currency})`] : []),
    'Reference Type',
    'Reference Code',
    'Counterparty Branch',
    'Actor Name',
    'Actor Role',
    'Supervisor',
    'Reason',
    'Sync Status',
  ];

  const rows = items.map((item) => [
    item.occurredAt,
    item.recordedAt || '',
    item.sku,
    item.productName,
    item.locationName,
    formatMovementTypeLabel(item.movementType),
    item.previousQty,
    item.deltaQty > 0 ? `+${item.deltaQty}` : String(item.deltaQty),
    item.newQty,
    ...(includeCost
      ? [
          typeof item.unitCost === 'number' ? item.unitCost.toFixed(2) : '',
          typeof item.totalValue === 'number' ? item.totalValue.toFixed(2) : '',
        ]
      : []),
    item.referenceType,
    item.referenceCode || item.referenceId,
    item.counterpartyLocationName || '',
    item.actorName,
    item.actorRole,
    item.authorizingSupervisorName || '',
    item.reason || '',
    item.syncState === 'pending_sync'
      ? 'Waiting to sync'
      : item.syncState === 'local_only'
      ? 'Local preview'
      : 'Synced',
  ]);

  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\r\n');

  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = (label || 'stock-ledger').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);
  const datePart = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${slug}-movements-${datePart}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
