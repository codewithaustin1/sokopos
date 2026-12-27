import {
  collection,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  Timestamp,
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
import type {
  AdminActivityEntry,
  GoodsReceivedNote,
  PurchaseOrder,
  ShiftSession,
  StocktakeAudit,
  StockTransfer,
  SupervisorOverrideAuditEntry,
  Transaction,
} from '../types';
import type {
  ActivityDatePreset,
  StockMovementEntry,
  TenantAuditEventFamily,
  TenantAuditLogEntry,
  TenantAuditSeverity,
  UnifiedActivityItem,
  UnifiedActivityNature,
  UnifiedActivitySource,
} from '../types/activity';
import type { OutboxMutationEntry } from '../types/storage';
import {
  fetchPendingLocalStockMovements,
  mapStockMovementToUnified,
} from './stockMovementService';

const SENSITIVE_KEY_PATTERN =
  /(pin|pinhash|password|secret|apikey|api_key|token|passkey|credential|privatekey|private_key|authorization|bearer|webhookchallenge|salt|hash)/i;

const VALID_ID_PATTERN = /^[a-zA-Z0-9_.\-]+$/;

function clampString(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeId(raw: unknown, fallbackPrefix = 'evt'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.\-]/g, '_')
    .slice(0, 128);
  if (cleaned && VALID_ID_PATTERN.test(cleaned)) return cleaned;
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

function sanitizeValueRecursive(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (depth > 3) return '[truncated]';
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value.slice(0, 320);
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValueRecursive(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 40);
    for (const [key, val] of entries) {
      if (val === undefined) continue;
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeValueRecursive(val, depth + 1);
      }
    }
    return out;
  }
  return String(value).slice(0, 120);
}

/**
 * Strips secrets/PINs/API keys and bounds map size so audit snapshots stay
 * strictly under Firestore rule limits (max 60 map keys or 4000-char string).
 */
export function sanitizeAuditSnapshot(
  raw: unknown
): Record<string, any> | string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    return raw.slice(0, 3800);
  }
  const sanitized = sanitizeValueRecursive(raw, 0);
  if (sanitized === null) return null;
  if (typeof sanitized === 'object' && !Array.isArray(sanitized)) {
    const obj = sanitized as Record<string, any>;
    const serialized = JSON.stringify(obj);
    if (serialized.length <= 16_000 && Object.keys(obj).length <= 60) {
      return obj;
    }
    return serialized.slice(0, 3800);
  }
  return JSON.stringify(sanitized).slice(0, 3800);
}

export function normalizeTimestampToIso(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null) {
    const maybeTs = val as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {}
    }
    if (typeof maybeTs.seconds === 'number') {
      return new Date(maybeTs.seconds * 1000).toISOString();
    }
  }
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function buildTenantAuditEntryFromAdmin(
  entry: AdminActivityEntry,
  locationContext?: { locationId?: string | null; locationName?: string | null }
): TenantAuditLogEntry {
  const isInventoryAdjust =
    entry.category === 'inventory' &&
    /adjust|stocktake|count|write_off|damage|restock/i.test(entry.action);
  const eventFamily: TenantAuditEventFamily = isInventoryAdjust
    ? 'inventory_adjustment'
    : 'admin_activity';
  const severity: TenantAuditSeverity =
    /delete|purge|reset|suspend|void|revoke|remove/i.test(entry.action)
      ? 'critical'
      : /override|adjust|update_role|settings|tax|pin|security|price/i.test(entry.action)
      ? 'warning'
      : 'info';

  return {
    id: sanitizeId(entry.id, 'adm'),
    businessId: sanitizeId(entry.businessId, 'biz'),
    eventFamily,
    category: clampString(entry.category || 'general', 64) || 'general',
    action: clampString(entry.action || 'update', 80) || 'update',
    severity,
    occurredAt: clampString(entry.timestamp || new Date().toISOString(), 64),
    actorId: clampString(entry.adminId || 'system', 128) || 'system',
    actorName: clampString(entry.adminName || 'Administrator', 160) || 'Administrator',
    actorRole: clampString(entry.adminRole || 'business_owner', 64) || 'business_owner',
    actorEmail: entry.adminEmail ? clampString(entry.adminEmail, 160) : null,
    authorizingSupervisorId: null,
    authorizingSupervisorName: null,
    authorizingSupervisorRole: null,
    locationId: locationContext?.locationId ? clampString(locationContext.locationId, 128) : null,
    locationName: locationContext?.locationName ? clampString(locationContext.locationName, 160) : null,
    shiftId: null,
    recordType: entry.recordType ? clampString(entry.recordType, 64) : null,
    recordId: entry.recordId ? clampString(entry.recordId, 160) : null,
    receiptNumber: null,
    refundNumber: null,
    reason: null,
    description: clampString(entry.description || entry.action, 1500) || entry.action,
    amount: null,
    beforeValue: sanitizeAuditSnapshot(entry.beforeValue),
    afterValue: sanitizeAuditSnapshot(entry.afterValue),
    details: null,
    sourceDevice: detectSourceDevice(),
  };
}

export function buildTenantAuditEntryFromOverride(
  entry: SupervisorOverrideAuditEntry
): TenantAuditLogEntry {
  const severity: TenantAuditSeverity =
    entry.overrideType === 'void' || entry.overrideType === 'refund' ? 'critical' : 'warning';
  const amountVal =
    typeof entry.details?.amount === 'number' && Number.isFinite(entry.details.amount)
      ? entry.details.amount
      : null;

  return {
    id: sanitizeId(entry.id, 'ovr'),
    businessId: sanitizeId(entry.businessId, 'biz'),
    eventFamily: 'supervisor_override',
    category: entry.overrideType,
    action: `override_${entry.overrideType}`,
    severity,
    occurredAt: clampString(entry.timestamp || new Date().toISOString(), 64),
    actorId: clampString(entry.performingOperatorId || 'unknown', 128) || 'unknown',
    actorName: clampString(entry.performingOperatorName || 'Staff Operator', 160) || 'Staff Operator',
    actorRole: clampString(entry.performingOperatorRole || 'cashier', 64) || 'cashier',
    actorEmail: null,
    authorizingSupervisorId: clampString(entry.authorizingSupervisorId || 'supervisor', 128),
    authorizingSupervisorName: clampString(entry.authorizingSupervisorName || 'Supervisor', 160),
    authorizingSupervisorRole: clampString(entry.authorizingSupervisorRole || 'supervisor', 64),
    locationId: entry.locationId ? clampString(entry.locationId, 128) : null,
    locationName: entry.locationName ? clampString(entry.locationName, 160) : null,
    shiftId: entry.shiftId ? clampString(entry.shiftId, 128) : null,
    recordType: entry.overrideType,
    recordId: clampString(entry.transactionId || entry.receiptNumber || entry.refundNumber || entry.id, 160),
    receiptNumber: entry.receiptNumber ? clampString(entry.receiptNumber, 64) : null,
    refundNumber: entry.refundNumber ? clampString(entry.refundNumber, 64) : null,
    reason: clampString(entry.reason || '', 1000) || null,
    description: clampString(
      `Supervisor override (${entry.overrideType}) by ${entry.performingOperatorName}, approved by ${entry.authorizingSupervisorName}: ${entry.reason || 'No reason provided'}`,
      1500
    ),
    amount: amountVal,
    beforeValue: null,
    afterValue: null,
    details: sanitizeAuditSnapshot(entry.details),
    sourceDevice: detectSourceDevice(),
  };
}

/**
 * Enqueues an immutable audit entry into the IndexedDB sync_outbox so it
 * syncs reliably whether online, offline, on an owner device, or on a staff PIN terminal.
 */
export async function enqueueTenantAuditLog(entry: TenantAuditLogEntry): Promise<void> {
  if (!entry.businessId || isDemoBusinessId(entry.businessId)) return;
  const nowIso = new Date().toISOString();
  const payload: Record<string, any> = {
    id: entry.id,
    businessId: entry.businessId,
    eventFamily: entry.eventFamily,
    category: entry.category,
    action: entry.action,
    severity: entry.severity,
    occurredAt: entry.occurredAt || nowIso,
    actorId: entry.actorId,
    actorName: entry.actorName,
    actorRole: entry.actorRole,
    description: entry.description,
  };
  if (entry.actorEmail) payload.actorEmail = entry.actorEmail;
  if (entry.authorizingSupervisorId) payload.authorizingSupervisorId = entry.authorizingSupervisorId;
  if (entry.authorizingSupervisorName) payload.authorizingSupervisorName = entry.authorizingSupervisorName;
  if (entry.authorizingSupervisorRole) payload.authorizingSupervisorRole = entry.authorizingSupervisorRole;
  if (entry.locationId) payload.locationId = entry.locationId;
  if (entry.locationName) payload.locationName = entry.locationName;
  if (entry.shiftId) payload.shiftId = entry.shiftId;
  if (entry.recordType) payload.recordType = entry.recordType;
  if (entry.recordId) payload.recordId = entry.recordId;
  if (entry.receiptNumber) payload.receiptNumber = entry.receiptNumber;
  if (entry.refundNumber) payload.refundNumber = entry.refundNumber;
  if (entry.reason) payload.reason = entry.reason;
  if (typeof entry.amount === 'number' && Number.isFinite(entry.amount)) payload.amount = entry.amount;
  if (entry.beforeValue !== undefined && entry.beforeValue !== null) payload.beforeValue = entry.beforeValue;
  if (entry.afterValue !== undefined && entry.afterValue !== null) payload.afterValue = entry.afterValue;
  if (entry.details !== undefined && entry.details !== null) payload.details = entry.details;
  if (entry.sourceDevice) payload.sourceDevice = entry.sourceDevice;

  const mutation: OutboxMutationEntry = {
    id: `audit-${entry.id}`,
    businessId: entry.businessId,
    collectionName: 'tenant_audit_logs',
    docId: entry.id,
    operation: 'upsert',
    payload,
    status: 'pending',
    attempts: 0,
    maxAttempts: 10,
    createdAt: nowIso,
    updatedAt: nowIso,
    nextRetryAt: 0,
    label: `Audit: ${entry.action}`,
  };

  try {
    await enqueueOutboxMutations([mutation]);
  } catch (err) {
    console.warn('Could not enqueue tenant audit log:', err);
  }
}

export function resolveActivityDateWindow(
  preset: ActivityDatePreset,
  customStartDate?: string,
  customEndDate?: string
): { startIso: string; endIso: string } {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  if (preset === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { startIso: start.toISOString(), endIso: endOfToday.toISOString() };
  }
  if (preset === 'custom' && customStartDate) {
    const start = new Date(`${customStartDate}T00:00:00.000`);
    const end = customEndDate ? new Date(`${customEndDate}T23:59:59.999`) : endOfToday;
    return {
      startIso: Number.isNaN(start.getTime()) ? new Date(now.getTime() - 7 * 86_400_000).toISOString() : start.toISOString(),
      endIso: Number.isNaN(end.getTime()) ? endOfToday.toISOString() : end.toISOString(),
    };
  }
  const days = preset === '30d' ? 30 : preset === '90d' ? 90 : 7;
  const start = new Date(now.getTime() - (days - 1) * 86_400_000);
  start.setHours(0, 0, 0, 0);
  return { startIso: start.toISOString(), endIso: endOfToday.toISOString() };
}

function humanizeAction(action: string): string {
  return String(action || 'activity')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function mapAuditLogToUnified(
  entry: TenantAuditLogEntry,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced',
  source: UnifiedActivitySource = 'tenant_audit_logs'
): UnifiedActivityItem {
  const nature: Exclude<UnifiedActivityNature, 'all'> =
    entry.eventFamily === 'supervisor_override'
      ? 'overrides_voids'
      : entry.eventFamily === 'shift_event'
      ? 'shifts'
      : entry.eventFamily === 'inventory_adjustment'
      ? 'inventory_ops'
      : 'admin_changes';

  return {
    id: entry.id,
    dedupeKey: `audit:${entry.id}`,
    source,
    nature,
    eventFamily: entry.eventFamily,
    category: entry.category,
    action: entry.action,
    actionLabel: humanizeAction(entry.action),
    severity: entry.severity,
    occurredAt: entry.occurredAt,
    recordedAt: entry.recordedAt || null,
    actorId: entry.actorId,
    actorName: entry.actorName,
    actorRole: entry.actorRole,
    actorEmail: entry.actorEmail || null,
    authorizingSupervisorName: entry.authorizingSupervisorName || null,
    authorizingSupervisorRole: entry.authorizingSupervisorRole || null,
    locationId: entry.locationId || null,
    locationName: entry.locationName || null,
    shiftId: entry.shiftId || null,
    recordType: entry.recordType || null,
    recordId: entry.recordId || null,
    referenceCode: entry.receiptNumber || entry.refundNumber || entry.recordId || null,
    reason: entry.reason || null,
    summary: entry.description,
    amount: typeof entry.amount === 'number' ? entry.amount : null,
    syncState,
    beforeValue: entry.beforeValue ?? null,
    afterValue: entry.afterValue ?? null,
    details:
      entry.details && typeof entry.details === 'object'
        ? (entry.details as Record<string, any>)
        : entry.details
        ? { note: entry.details }
        : null,
    raw: entry,
  };
}

export function mapTransactionToUnified(
  tx: Transaction,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced'
): UnifiedActivityItem {
  const isRefunded = tx.status === 'refunded' || (tx.totalRefunded || 0) > 0;
  const isVoidOverride = tx.overrideType === 'void';
  const hasDiscount = (tx.discountAmount || 0) > 0;
  const paymentLabel = String(tx.paymentMethod || 'cash').toUpperCase();
  const itemCount = Array.isArray(tx.items)
    ? tx.items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0)
    : 0;

  let action = 'sale_completed';
  let actionLabel = 'Sale Completed';
  let severity: TenantAuditSeverity = 'info';
  let nature: Exclude<UnifiedActivityNature, 'all'> = 'sales_payments';

  if (isVoidOverride) {
    action = 'sale_voided';
    actionLabel = 'Sale Voided';
    severity = 'critical';
    nature = 'overrides_voids';
  } else if (tx.status === 'refunded') {
    action = 'sale_refunded';
    actionLabel = 'Sale Refunded';
    severity = 'critical';
    nature = 'sales_payments';
  } else if (isRefunded || tx.status === 'partially_refunded') {
    action = 'partial_refund';
    actionLabel = 'Partial Refund';
    severity = 'warning';
    nature = 'sales_payments';
  } else if (hasDiscount) {
    action = 'sale_discounted';
    actionLabel = 'Discounted Sale';
    severity = 'warning';
    nature = 'sales_payments';
  }

  const mpesaCode = tx.paymentDetails?.mpesaCode;
  const summaryParts = [
    `${itemCount || 0} item${itemCount === 1 ? '' : 's'}`,
    paymentLabel,
  ];
  if (mpesaCode) summaryParts.push(`Ref ${mpesaCode}`);
  if (hasDiscount) summaryParts.push('Discount applied');
  if (tx.overrideType) summaryParts.push(`Override: ${tx.overrideType}`);

  return {
    id: tx.id,
    dedupeKey: `tx:${tx.id}`,
    source: 'transactions',
    nature,
    eventFamily: 'sale_transaction',
    category: paymentLabel.toLowerCase(),
    action,
    actionLabel,
    severity,
    occurredAt: tx.timestamp,
    recordedAt: tx.syncTimestamp || null,
    actorId: tx.cashierId || 'cashier',
    actorName: tx.cashierName || 'Cashier',
    actorRole: 'cashier',
    authorizingSupervisorName: tx.authorizingSupervisorName || null,
    locationId: tx.locationId || null,
    locationName: tx.locationName || null,
    shiftId: tx.shiftId || null,
    recordType: 'transaction',
    recordId: tx.id,
    referenceCode: tx.receiptNumber || mpesaCode || tx.id,
    paymentMethod: paymentLabel,
    status: tx.status || 'completed',
    reason: tx.paymentDetails?.notes || null,
    summary: summaryParts.join(' · '),
    amount: isVoidOverride ? -(Math.abs(tx.total) || 0) : Number(tx.total) || 0,
    syncState: tx.syncedToCloud === false ? 'pending_sync' : syncState,
    details: {
      receiptNumber: tx.receiptNumber,
      paymentMethod: paymentLabel,
      mpesaCode: mpesaCode || null,
      subtotal: tx.subtotal,
      discountTotal: tx.discountAmount || 0,
      taxTotal: tx.taxAmount || 0,
      refundedTotal: tx.totalRefunded || 0,
      itemCount,
      customerName: tx.customerName || null,
      items: Array.isArray(tx.items)
        ? tx.items.slice(0, 12).map((i) => ({
            name: i.productName,
            qty: i.quantity,
            total: Math.max(0, (i.unitPrice || 0) * (i.quantity || 0) - (i.discountAmount || 0)),
          }))
        : [],
    },
    raw: tx,
  };
}

export function mapShiftToUnified(
  shift: ShiftSession,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced'
): UnifiedActivityItem {
  const isClosed = shift.status === 'closed';
  const isInterrupted = shift.status === 'interrupted';
  const variance = typeof shift.cashVariance === 'number' ? shift.cashVariance : null;
  const severity: TenantAuditSeverity = isInterrupted
    ? 'warning'
    : variance !== null && Math.abs(variance) > 0.01
    ? 'warning'
    : 'info';

  const action = isClosed ? 'shift_closed' : isInterrupted ? 'shift_interrupted' : 'shift_opened';
  const actionLabel = isClosed ? 'Shift Closed' : isInterrupted ? 'Shift Interrupted' : 'Shift Opened';
  const timestamp = isClosed
    ? shift.closedAt || shift.updatedAt || shift.openedAt
    : isInterrupted
    ? shift.interruptedAt || shift.updatedAt || shift.openedAt
    : shift.openedAt;

  const summary = isClosed
    ? `${shift.transactionCount} sales · Variance ${variance === null ? 'N/A' : variance.toFixed(2)}`
    : isInterrupted
    ? `Interrupted (${shift.interruptionReason || 'session break'})`
    : `Opened register with float ${Number(shift.openingFloat || 0).toFixed(2)}`;

  return {
    id: shift.id,
    dedupeKey: `shift:${shift.id}`,
    source: 'shifts',
    nature: 'shifts',
    eventFamily: 'shift_event',
    category: 'register_shift',
    action,
    actionLabel,
    severity,
    occurredAt: timestamp,
    recordedAt: shift.updatedAt || null,
    actorId: isClosed && shift.closedByCashierId ? shift.closedByCashierId : shift.cashierId,
    actorName: isClosed && shift.closedByCashierName ? shift.closedByCashierName : shift.cashierName,
    actorRole: 'cashier',
    locationId: shift.locationId || null,
    locationName: shift.locationName || null,
    shiftId: shift.id,
    recordType: 'shift',
    recordId: shift.id,
    referenceCode: shift.shiftNumber,
    status: shift.status,
    reason: shift.closingNotes || shift.interruptionNote || shift.openingNotes || null,
    summary,
    amount: isClosed ? Number(shift.totalSales || 0) : Number(shift.openingFloat || 0),
    syncState,
    details: {
      shiftNumber: shift.shiftNumber,
      terminalName: shift.terminalName,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt || null,
      openingFloat: shift.openingFloat,
      expectedCash: shift.expectedCash ?? null,
      closingCountedCash: shift.closingCountedCash ?? null,
      cashVariance: variance,
      totalSales: shift.totalSales,
      cashSales: shift.cashSales,
      mpesaSales: shift.mpesaSales,
      cardSales: shift.cardSales,
      transactionCount: shift.transactionCount,
    },
    raw: shift,
  };
}

export function mapStockTransferToUnified(
  tr: StockTransfer,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced'
): UnifiedActivityItem {
  const fromLabel = tr.fromLocationId || 'Source';
  const toLabel = tr.toLocationId || 'Destination';
  return {
    id: tr.id,
    dedupeKey: `transfer:${tr.id}`,
    source: 'stock_transfers',
    nature: 'inventory_ops',
    eventFamily: 'stock_transfer',
    category: 'transfer',
    action: 'stock_transfer',
    actionLabel: 'Stock Transfer',
    severity: 'info',
    occurredAt: tr.timestamp,
    recordedAt: tr.timestamp,
    actorId: tr.initiatedBy || 'staff',
    actorName: tr.initiatedBy || 'Staff',
    actorRole: 'staff',
    locationId: tr.fromLocationId || tr.toLocationId || null,
    locationName: `${fromLabel} → ${toLabel}`,
    recordType: 'stock_transfer',
    recordId: tr.id,
    referenceCode: tr.id.slice(-8),
    status: tr.status || 'completed',
    summary: `Moved ${tr.quantity} × ${tr.productName} (${fromLabel} → ${toLabel})`,
    amount: null,
    syncState,
    details: {
      productName: tr.productName,
      quantity: tr.quantity,
      fromLocation: fromLabel,
      toLocation: toLabel,
    },
    raw: tr,
  };
}

export function mapGrnToUnified(
  grn: GoodsReceivedNote,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced'
): UnifiedActivityItem {
  return {
    id: grn.id,
    dedupeKey: `grn:${grn.id}`,
    source: 'goods_received_notes',
    nature: 'inventory_ops',
    eventFamily: 'goods_received',
    category: 'grn',
    action: 'goods_received_note',
    actionLabel: 'Goods Received (GRN)',
    severity: 'info',
    occurredAt: grn.receivedAt,
    recordedAt: grn.receivedAt,
    actorId: grn.receivedById || 'staff',
    actorName: grn.receivedByName || 'Staff',
    actorRole: 'inventory_clerk',
    locationId: grn.locationId || null,
    locationName: grn.locationName || null,
    recordType: 'grn',
    recordId: grn.id,
    referenceCode: grn.grnNumber || grn.supplierInvoiceRef || grn.id.slice(-8),
    status: 'received',
    summary: `${grn.totalReceivedQty} units from ${grn.supplierName}${grn.poNumber ? ` (PO ${grn.poNumber})` : ''}`,
    amount: typeof grn.totalReceivedValue === 'number' ? grn.totalReceivedValue : null,
    syncState,
    details: {
      grnNumber: grn.grnNumber,
      poNumber: grn.poNumber || null,
      supplierName: grn.supplierName,
      supplierInvoiceRef: grn.supplierInvoiceRef || null,
      totalReceivedQty: grn.totalReceivedQty,
      totalReceivedValue: grn.totalReceivedValue,
    },
    raw: grn,
  };
}

export function mapPurchaseOrderToUnified(
  po: PurchaseOrder,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced'
): UnifiedActivityItem {
  const orderedUnits = Array.isArray(po.items)
    ? po.items.reduce((sum, it) => sum + (Number(it.orderedQty) || 0), 0)
    : 0;
  const receivedUnits = Array.isArray(po.items)
    ? po.items.reduce((sum, it) => sum + (Number(it.receivedQty) || 0), 0)
    : 0;

  return {
    id: po.id,
    dedupeKey: `po:${po.id}`,
    source: 'purchase_orders',
    nature: 'inventory_ops',
    eventFamily: 'purchase_order',
    category: 'purchase_order',
    action: `po_${po.status}`,
    actionLabel: `PO ${humanizeAction(po.status)}`,
    severity: po.status === 'cancelled' ? 'warning' : 'info',
    occurredAt: po.updatedAt || po.createdAt,
    recordedAt: po.updatedAt || null,
    actorId: po.createdById || 'staff',
    actorName: po.createdByName || 'Staff',
    actorRole: 'manager',
    locationId: po.locationId || null,
    locationName: po.locationName || null,
    recordType: 'purchase_order',
    recordId: po.id,
    referenceCode: po.poNumber,
    status: po.status,
    summary: `Purchase order for ${po.supplierName} (${orderedUnits} units)`,
    amount: typeof po.totalAmount === 'number' ? po.totalAmount : null,
    syncState: po.isPendingCloudSync ? 'pending_sync' : syncState,
    details: {
      poNumber: po.poNumber,
      supplierName: po.supplierName,
      status: po.status,
      orderedUnits,
      receivedUnits,
      totalAmount: po.totalAmount,
    },
    raw: po,
  };
}

export function mapStocktakeToUnified(
  audit: StocktakeAudit,
  syncState: 'synced' | 'pending_sync' | 'local_only' = 'synced'
): UnifiedActivityItem {
  const varianceUnits = Number(audit.totalVarianceUnits || 0);
  const hasVariance = Math.abs(varianceUnits) > 0;
  return {
    id: audit.id,
    dedupeKey: `stocktake:${audit.id}`,
    source: 'stocktake_audits',
    nature: 'inventory_ops',
    eventFamily: 'stocktake',
    category: 'stocktake',
    action: `stocktake_${audit.status}`,
    actionLabel: `Stocktake ${humanizeAction(audit.status)}`,
    severity: hasVariance ? 'warning' : 'info',
    occurredAt: audit.reviewedAt || audit.submittedAt || audit.updatedAt || audit.createdAt,
    recordedAt: audit.updatedAt || null,
    actorId: audit.submittedById || audit.createdById || 'staff',
    actorName: audit.submittedByName || audit.createdByName || 'Staff',
    actorRole: 'inventory_clerk',
    authorizingSupervisorName: audit.reviewedByName || null,
    locationId: audit.locationId || null,
    locationName: audit.locationName || null,
    recordType: 'stocktake_audit',
    recordId: audit.id,
    referenceCode: audit.auditNumber,
    status: audit.status,
    summary: `${audit.countedSkus}/${audit.totalSkus} SKUs counted · Variance ${varianceUnits > 0 ? `+${varianceUnits}` : varianceUnits} units`,
    amount: typeof audit.totalVarianceValue === 'number' ? audit.totalVarianceValue : null,
    syncState: audit.isPendingCloudSync ? 'pending_sync' : syncState,
    details: {
      auditNumber: audit.auditNumber,
      scope: audit.scope,
      status: audit.status,
      totalSkus: audit.totalSkus,
      countedSkus: audit.countedSkus,
      totalVarianceUnits: varianceUnits,
      totalVarianceValue: audit.totalVarianceValue ?? null,
    },
    raw: audit,
  };
}

export interface ActivityStreamCursors {
  tenant_audit_logs?: QueryDocumentSnapshot | null;
  stock_movements?: QueryDocumentSnapshot | null;
  transactions?: QueryDocumentSnapshot | null;
  shifts?: QueryDocumentSnapshot | null;
  stock_transfers?: QueryDocumentSnapshot | null;
  goods_received_notes?: QueryDocumentSnapshot | null;
  purchase_orders?: QueryDocumentSnapshot | null;
  stocktake_audits?: QueryDocumentSnapshot | null;
}

export interface ActivityStreamHasMore {
  tenant_audit_logs: boolean;
  stock_movements: boolean;
  transactions: boolean;
  shifts: boolean;
  stock_transfers: boolean;
  goods_received_notes: boolean;
  purchase_orders: boolean;
  stocktake_audits: boolean;
}

export interface FetchUnifiedActivityParams {
  businessId: string;
  nature: UnifiedActivityNature;
  startIso: string;
  endIso: string;
  locationId?: string;
  pageSize?: number;
  cursors?: ActivityStreamCursors;
}

export interface FetchUnifiedActivityResult {
  items: UnifiedActivityItem[];
  cursors: ActivityStreamCursors;
  hasMore: ActivityStreamHasMore;
  errors: string[];
  quotaHit: boolean;
}

export async function fetchPendingLocalAuditItems(
  businessId: string
): Promise<UnifiedActivityItem[]> {
  try {
    const [outbox, pendingMovements] = await Promise.all([
      getAllOutboxEntries(),
      fetchPendingLocalStockMovements(businessId),
    ]);
    const auditItems = outbox
      .filter((e) => e.collectionName === 'tenant_audit_logs' && e.businessId === businessId)
      .map((e) => mapAuditLogToUnified(e.payload as TenantAuditLogEntry, 'pending_sync', 'local_pending'));
    const movementItems = pendingMovements.map((m) => mapStockMovementToUnified(m, 'pending_sync'));
    return [...auditItems, ...movementItems];
  } catch {
    return [];
  }
}

export interface FetchTenantAuditLogsPageParams {
  businessId: string;
  startIso: string;
  endIso: string;
  locationId?: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot | null;
}

export interface FetchTenantAuditLogsPageResult {
  items: TenantAuditLogEntry[];
  nextCursor: QueryDocumentSnapshot | null;
  hasMore: boolean;
  error: string | null;
  quotaHit: boolean;
}

/**
 * Quota-safe tenant-scoped cloud query against immutable `tenant_audit_logs`
 * strictly bounded by date range and optional branch.
 */
export async function fetchTenantAuditLogsPage(
  params: FetchTenantAuditLogsPageParams
): Promise<FetchTenantAuditLogsPageResult> {
  if (!db || !auth.currentUser || !params.businessId || isDemoBusinessId(params.businessId)) {
    return { items: [], nextCursor: null, hasMore: false, error: null, quotaHit: false };
  }
  if (isFirestoreQuotaCooldownActive()) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      error: 'Cloud read quota cooldown is active. Showing locally cached and pending audit entries.',
      quotaHit: true,
    };
  }

  const pageSize = Math.min(Math.max(params.pageSize || 50, 10), 100);
  const constraints: QueryConstraint[] = [
    where('businessId', '==', params.businessId),
  ];
  if (params.locationId && params.locationId !== 'all') {
    constraints.push(where('locationId', '==', params.locationId));
  }
  constraints.push(
    where('occurredAt', '>=', params.startIso),
    where('occurredAt', '<=', params.endIso),
    orderBy('occurredAt', 'desc'),
    orderBy(documentId(), 'desc'),
    limit(pageSize)
  );
  if (params.cursor) {
    constraints.push(startAfter(params.cursor));
  }

  try {
    const snap = await getDocs(query(collection(db, 'tenant_audit_logs'), ...constraints));
    const items = snap.docs.map((docSnap) => {
      const raw = docSnap.data() as Record<string, any>;
      return {
        ...raw,
        id: raw.id || docSnap.id,
        occurredAt: normalizeTimestampToIso(raw.occurredAt),
        recordedAt: normalizeTimestampToIso(raw.recordedAt) || null,
      } as TenantAuditLogEntry;
    });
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
        error: 'Cloud read quota reached. Showing locally cached and pending audit entries.',
        quotaHit: true,
      };
    }
    const code = String(err?.code || '');
    if (code === 'permission-denied') {
      try {
        handleFirestoreError(err, OperationType.LIST, 'tenant_audit_logs');
      } catch {
        // Keep UI graceful
      }
      return {
        items: [],
        nextCursor: null,
        hasMore: false,
        error: 'Audit log cloud access requires Shop Owner or Platform Super Admin permissions.',
        quotaHit: false,
      };
    }
    console.warn('[AuditLogReport] Cloud query notice:', err);
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      error: 'Could not fetch cloud audit logs for this range right now.',
      quotaHit: false,
    };
  }
}

/**
 * Quota-safe bounded multi-stream query merging immutable tenant_audit_logs
 * and stock_movements with operational collections.
 */
export async function fetchUnifiedActivityBatch(
  params: FetchUnifiedActivityParams
): Promise<FetchUnifiedActivityResult> {
  const emptyHasMore: ActivityStreamHasMore = {
    tenant_audit_logs: false,
    stock_movements: false,
    transactions: false,
    shifts: false,
    stock_transfers: false,
    goods_received_notes: false,
    purchase_orders: false,
    stocktake_audits: false,
  };
  const nextCursors: ActivityStreamCursors = { ...(params.cursors || {}) };
  const nextHasMore: ActivityStreamHasMore = { ...emptyHasMore };
  const collected: UnifiedActivityItem[] = [];
  const errors: string[] = [];

  if (!db || !auth.currentUser || !params.businessId || isDemoBusinessId(params.businessId)) {
    return {
      items: [],
      cursors: nextCursors,
      hasMore: nextHasMore,
      errors: [],
      quotaHit: false,
    };
  }

  if (isFirestoreQuotaCooldownActive()) {
    return {
      items: [],
      cursors: nextCursors,
      hasMore: nextHasMore,
      errors: ['Cloud read quota cooldown is active. Showing locally cached and pending activity.'],
      quotaHit: true,
    };
  }

  const pageSize = Math.min(Math.max(params.pageSize || 35, 10), 60);
  const { businessId, nature, startIso, endIso, locationId } = params;
  let quotaHit = false;

  const shouldFetchAudit =
    nature === 'all' ||
    nature === 'admin_changes' ||
    nature === 'overrides_voids' ||
    nature === 'inventory_ops' ||
    nature === 'shifts';
  const shouldFetchStockMovements = nature === 'all' || nature === 'stock_movements';
  const shouldFetchTx = nature === 'all' || nature === 'sales_payments' || nature === 'overrides_voids';
  const shouldFetchShifts = nature === 'all' || nature === 'shifts';
  const shouldFetchInvOps = nature === 'all' || nature === 'inventory_ops';

  const runStream = async <T>(
    colName: keyof ActivityStreamHasMore,
    timeField: string,
    extraWhere: QueryConstraint[],
    mapper: (docData: T, docId: string) => UnifiedActivityItem | null,
    clientFilter?: (item: UnifiedActivityItem) => boolean
  ) => {
    const prevCursor = params.cursors?.[colName];
    if (prevCursor === null) {
      nextHasMore[colName] = false;
      return;
    }

    const constraints: QueryConstraint[] = [
      where('businessId', '==', businessId),
      ...extraWhere,
      where(timeField, '>=', startIso),
      where(timeField, '<=', endIso),
      orderBy(timeField, 'desc'),
      orderBy(documentId(), 'desc'),
      limit(pageSize),
    ];
    if (prevCursor) constraints.push(startAfter(prevCursor));

    try {
      const snap = await getDocs(query(collection(db, colName), ...constraints));
      if (snap.docs.length === pageSize) {
        nextCursors[colName] = snap.docs[snap.docs.length - 1];
        nextHasMore[colName] = true;
      } else {
        nextCursors[colName] = null;
        nextHasMore[colName] = false;
      }
      snap.docs.forEach((docSnap) => {
        const raw = docSnap.data() as Record<string, any>;
        const normalized = {
          ...raw,
          id: raw.id || docSnap.id,
          ...(colName === 'tenant_audit_logs' || colName === 'stock_movements'
            ? {
                occurredAt: normalizeTimestampToIso(raw.occurredAt),
                recordedAt: normalizeTimestampToIso(raw.recordedAt) || null,
              }
            : {}),
        } as T;
        const mapped = mapper(normalized, docSnap.id);
        if (mapped && (!clientFilter || clientFilter(mapped))) {
          collected.push(mapped);
        }
      });
    } catch (err: any) {
      if (isFirestoreQuotaError(err)) {
        markFirestoreQuotaExceeded();
        quotaHit = true;
        return;
      }
      const code = String(err?.code || '');
      if (code === 'permission-denied') {
        errors.push(`Access denied for ${colName.replace(/_/g, ' ')}.`);
        try {
          handleFirestoreError(err, OperationType.LIST, colName);
        } catch {
          // Keep UI resilient and show remaining streams
        }
      } else {
        console.warn(`[ActivityHistory] Stream "${colName}" notice:`, err);
      }
    }
  };

  const tasks: Promise<void>[] = [];

  if (shouldFetchAudit) {
    const auditExtra: QueryConstraint[] = [];
    if (nature === 'overrides_voids') {
      auditExtra.push(where('eventFamily', '==', 'supervisor_override'));
    } else if (nature === 'admin_changes') {
      auditExtra.push(where('eventFamily', '==', 'admin_activity'));
    } else if (nature === 'inventory_ops') {
      auditExtra.push(where('eventFamily', '==', 'inventory_adjustment'));
    } else if (nature === 'shifts') {
      auditExtra.push(where('eventFamily', '==', 'shift_event'));
    } else if (locationId && locationId !== 'all') {
      auditExtra.push(where('locationId', '==', locationId));
    }
    tasks.push(
      runStream<TenantAuditLogEntry>(
        'tenant_audit_logs',
        'occurredAt',
        auditExtra,
        (docData) => mapAuditLogToUnified(docData, 'synced', 'tenant_audit_logs'),
        locationId && locationId !== 'all'
          ? (item) => !item.locationId || item.locationId === locationId
          : undefined
      )
    );
  }

  if (shouldFetchStockMovements) {
    const movExtra: QueryConstraint[] = [];
    if (locationId && locationId !== 'all') {
      movExtra.push(where('locationId', '==', locationId));
    }
    tasks.push(
      runStream<StockMovementEntry>(
        'stock_movements',
        'occurredAt',
        movExtra,
        (docData) => mapStockMovementToUnified(docData, 'synced')
      )
    );
  }

  if (shouldFetchTx) {
    const txExtra: QueryConstraint[] = [];
    if (locationId && locationId !== 'all') {
      txExtra.push(where('locationId', '==', locationId));
    }
    tasks.push(
      runStream<Transaction>(
        'transactions',
        'timestamp',
        txExtra,
        (docData) => mapTransactionToUnified(docData, 'synced'),
        nature === 'overrides_voids'
          ? (item) => item.action === 'sale_voided' || item.action === 'sale_refunded'
          : undefined
      )
    );
  }

  if (shouldFetchShifts) {
    tasks.push(
      runStream<ShiftSession>(
        'shifts',
        'updatedAt',
        [],
        (docData) => mapShiftToUnified(docData, 'synced'),
        locationId && locationId !== 'all'
          ? (item) => item.locationId === locationId
          : undefined
      )
    );
  }

  if (shouldFetchInvOps) {
    tasks.push(
      runStream<StockTransfer>(
        'stock_transfers',
        'timestamp',
        [],
        (docData) => mapStockTransferToUnified(docData, 'synced'),
        locationId && locationId !== 'all'
          ? (item) => {
              const raw = item.raw as StockTransfer;
              return raw?.fromLocationId === locationId || raw?.toLocationId === locationId;
            }
          : undefined
      )
    );
    tasks.push(
      runStream<GoodsReceivedNote>(
        'goods_received_notes',
        'receivedAt',
        locationId && locationId !== 'all' ? [where('locationId', '==', locationId)] : [],
        (docData) => mapGrnToUnified(docData, 'synced')
      )
    );
    tasks.push(
      runStream<PurchaseOrder>(
        'purchase_orders',
        'updatedAt',
        locationId && locationId !== 'all' ? [where('locationId', '==', locationId)] : [],
        (docData) => mapPurchaseOrderToUnified(docData, 'synced')
      )
    );
    tasks.push(
      runStream<StocktakeAudit>(
        'stocktake_audits',
        'updatedAt',
        locationId && locationId !== 'all' ? [where('locationId', '==', locationId)] : [],
        (docData) => mapStocktakeToUnified(docData, 'synced')
      )
    );
  }

  await Promise.all(tasks);

  return {
    items: collected,
    cursors: nextCursors,
    hasMore: nextHasMore,
    errors,
    quotaHit,
  };
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportUnifiedActivityCsv(
  items: UnifiedActivityItem[],
  businessName: string,
  currency: string,
  dateLabel: string
): void {
  const headers = [
    'Event Time',
    'Cloud Recorded Time',
    'Nature',
    'Action',
    'Severity',
    'Actor Name',
    'Actor Role',
    'Authorizing Supervisor',
    'Branch / Location',
    'Reference',
    `Amount (${currency})`,
    'Status',
    'Summary',
    'Reason',
    'Sync Status',
  ];

  const rows = items.map((item) => [
    item.occurredAt,
    item.recordedAt || '',
    item.nature,
    item.actionLabel,
    item.severity,
    item.actorName,
    item.actorRole,
    item.authorizingSupervisorName || '',
    item.locationName || '',
    item.referenceCode || item.recordId || '',
    typeof item.amount === 'number' ? item.amount.toFixed(2) : '',
    item.status || '',
    item.summary,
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
  const slugBiz = (businessName || 'sokopos').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
  const slugDate = (dateLabel || new Date().toISOString().slice(0, 10)).replace(/[^a-z0-9\-]+/gi, '-').slice(0, 32);
  link.href = url;
  link.download = `${slugBiz}-activity-history-${slugDate}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
