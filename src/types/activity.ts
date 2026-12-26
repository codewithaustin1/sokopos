export type TenantAuditEventFamily =
  | 'admin_activity'
  | 'supervisor_override'
  | 'inventory_adjustment'
  | 'shift_event';

export type TenantAuditSeverity = 'info' | 'warning' | 'critical';

export interface TenantAuditLogEntry {
  id: string;
  businessId: string;
  eventFamily: TenantAuditEventFamily;
  category: string;
  action: string;
  severity: TenantAuditSeverity;
  occurredAt: string;
  recordedAt?: string | null;
  actorId: string;
  actorName: string;
  actorRole: string;
  actorEmail?: string | null;
  authorizingSupervisorId?: string | null;
  authorizingSupervisorName?: string | null;
  authorizingSupervisorRole?: string | null;
  locationId?: string | null;
  locationName?: string | null;
  shiftId?: string | null;
  recordType?: string | null;
  recordId?: string | null;
  receiptNumber?: string | null;
  refundNumber?: string | null;
  reason?: string | null;
  description: string;
  amount?: number | null;
  beforeValue?: Record<string, any> | string | null;
  afterValue?: Record<string, any> | string | null;
  details?: Record<string, any> | string | null;
  sourceDevice?: string | null;
}

export type UnifiedActivityNature =
  | 'all'
  | 'sales_payments'
  | 'overrides_voids'
  | 'shifts'
  | 'inventory_ops'
  | 'admin_changes';

export type UnifiedActivitySource =
  | 'tenant_audit_logs'
  | 'transactions'
  | 'shifts'
  | 'stock_transfers'
  | 'purchase_orders'
  | 'goods_received_notes'
  | 'stocktake_audits'
  | 'local_pending';

export type UnifiedActivitySyncState = 'synced' | 'pending_sync' | 'local_only';

export interface UnifiedActivityItem {
  id: string;
  dedupeKey: string;
  source: UnifiedActivitySource;
  nature: Exclude<UnifiedActivityNature, 'all'>;
  eventFamily: string;
  category: string;
  action: string;
  actionLabel: string;
  severity: TenantAuditSeverity;
  occurredAt: string;
  recordedAt?: string | null;
  actorId: string;
  actorName: string;
  actorRole: string;
  actorEmail?: string | null;
  authorizingSupervisorName?: string | null;
  authorizingSupervisorRole?: string | null;
  locationId?: string | null;
  locationName?: string | null;
  shiftId?: string | null;
  recordType?: string | null;
  recordId?: string | null;
  referenceCode?: string | null;
  paymentMethod?: string | null;
  status?: string | null;
  reason?: string | null;
  summary: string;
  amount?: number | null;
  syncState: UnifiedActivitySyncState;
  beforeValue?: Record<string, any> | string | null;
  afterValue?: Record<string, any> | string | null;
  details?: Record<string, any> | null;
  raw?: unknown;
}

export type ActivityDatePreset = 'today' | '7d' | '30d' | '90d' | 'custom';

export type ActivitySortOrder = 'newest' | 'oldest' | 'amount_desc';
