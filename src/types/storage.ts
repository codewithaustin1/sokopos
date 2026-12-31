import {
  AdminActivityEntry,
  Business,
  Cashier,
  Category,
  Customer,
  IndustrySolutionId,
  Location,
  PricingTier,
  Product,
  ShiftSession,
  StoreSalesBackup,
  SuperAdminAuditEntry,
  SupervisorOverrideAuditEntry,
  Supplier,
  SyncLogEvent,
  Transaction,
  VoidRecord,
} from '../types';
import {
  AnalyticsDailyRollup,
  AnalyticsSavedView,
  AnalyticsTarget,
} from './reporting';

export type NormalizedStoreName =
  | 'products'
  | 'categories'
  | 'locations'
  | 'system_users'
  | 'customers'
  | 'suppliers'
  | 'transactions'
  | 'shifts';

export type CollectionStoreKey =
  | 'businesses'
  | 'sync_logs'
  | 'sales_backups'
  | 'super_admin_audit'
  | 'admin_activity_logs'
  | 'supervisor_overrides'
  | 'void_records'
  | 'pricing_tiers'
  | 'bi_rollups'
  | 'bi_targets'
  | 'bi_saved_views';

export type OutboxCollectionName =
  | 'transactions'
  | 'products'
  | 'locations'
  | 'cashiers'
  | 'categories'
  | 'customers'
  | 'customer_ledger'
  | 'suppliers'
  | 'purchase_orders'
  | 'stocktake_audits'
  | 'stock_transfers'
  | 'sync_logs'
  | 'analytics_daily_rollups'
  | 'analytics_targets'
  | 'analytics_saved_views'
  | 'atomic_sales'
  | 'etims_sales'
  | 'etims_credit_notes'
  | 'tenant_audit_logs'
  | 'stock_movements';

export type OutboxStatus = 'pending' | 'in_flight' | 'retry_scheduled' | 'dead_letter';

export type OutboxOperation = 'upsert' | 'delete';

export interface OutboxStockConflictDetail {
  productId: string;
  productName: string;
  sku: string;
  requestedQty: number;
  availableStock: number;
  reason: 'missing_or_deleted' | 'out_of_stock' | 'insufficient_stock';
}

export interface OutboxMutationEntry {
  id: string;
  businessId: string;
  collectionName: OutboxCollectionName;
  docId: string;
  operation: OutboxOperation;
  payload: Record<string, any>;
  scopedFields?: Record<string, any>;
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  nextRetryAt: number;
  lastError?: string;
  errorCode?: string;
  conflictDetails?: OutboxStockConflictDetail[];
  label?: string;
}

export interface LargeBrandingAssetMap {
  loginBgGraphic?: string | null;
  loginBgGraphicName?: string | null;
  loginBgGraphicR2Key?: string | null;
  platformLogo?: string | null;
  platformLogoName?: string | null;
  platformLogoR2Key?: string | null;
  platformFavicon?: string | null;
  platformFaviconName?: string | null;
  platformFaviconR2Key?: string | null;
  industryImages?: Partial<
    Record<IndustrySolutionId, { url: string; name?: string; r2ObjectKey?: string | null }>
  >;
  sectionMedia?: Record<
    string,
    { url: string | null; name?: string; label?: string; r2ObjectKey?: string | null; format?: string }
  >;
  tenantLogos?: Record<string, { url: string; name?: string | null }>;
}

export interface LegacyMigrationReceipt {
  version: number;
  migratedAt: string;
  migratedKeys: string[];
  migratedOutboxCount: number;
  recordSummary: Record<string, number>;
}

export interface OpfsSnapshotManifest {
  fileName: string;
  businessId: string;
  businessName: string;
  createdAt: string;
  trigger: 'migration' | 'shift_close' | 'manual';
  byteSize: number;
  uncompressedSize: number;
  compression: 'gzip' | 'raw_json';
  sha256: string;
  recordCounts: {
    products: number;
    transactions: number;
    shifts: number;
    customers: number;
    suppliers: number;
    outbox: number;
  };
}

export interface StorageQuotaTelemetry {
  engine: 'IndexedDB + OPFS' | 'IndexedDB (OPFS Restricted)';
  usageBytes: number;
  quotaBytes: number;
  usagePct: number;
  opfsSupported: boolean;
  migratedFromLocalStorageAt: string | null;
  migratedKeysCount: number;
  lastSnapshot: OpfsSnapshotManifest | null;
}

export interface HydratedTerminalDataset {
  businesses: Business[] | null;
  products: Product[] | null;
  categories: Category[] | null;
  locations: Location[] | null;
  systemUsers: Cashier[] | null;
  customers: Customer[] | null;
  suppliers: Supplier[] | null;
  transactions: Transaction[] | null;
  shifts: ShiftSession[] | null;
  syncLogs: SyncLogEvent[] | null;
  salesBackups: StoreSalesBackup[] | null;
  superAdminAuditLogs: SuperAdminAuditEntry[] | null;
  adminActivityLogs: AdminActivityEntry[] | null;
  supervisorOverrideLogs: SupervisorOverrideAuditEntry[] | null;
  voidRecords: VoidRecord[] | null;
  pricingTiers: PricingTier[] | null;
  biRollups: AnalyticsDailyRollup[] | null;
  biTargets: AnalyticsTarget[] | null;
  biSavedViews: AnalyticsSavedView[] | null;
  branding: LargeBrandingAssetMap;
  outbox: OutboxMutationEntry[];
  migrationReceipt: LegacyMigrationReceipt | null;
  opfsManifests: OpfsSnapshotManifest[];
}

export type TenantR2SnapshotTrigger = 'manual' | 'shift_close' | 'pre_restore';

export interface TenantR2SnapshotCounts {
  products: number;
  categories: number;
  locations: number;
  systemUsers: number;
  customers: number;
  suppliers: number;
  transactions: number;
  shifts: number;
  biRollups: number;
  biTargets: number;
  biSavedViews: number;
}

export interface TenantR2SnapshotSummary {
  id: string;
  businessId: string;
  businessName: string;
  createdAt: string;
  createdByEmail: string;
  createdByName: string;
  trigger: TenantR2SnapshotTrigger;
  salesWindowDays: number;
  byteSize: number;
  sha256: string;
  counts: TenantR2SnapshotCounts;
  r2ObjectKey: string;
  version: 1;
}

export interface TenantR2SnapshotData {
  business: Record<string, any> | null;
  products: Record<string, any>[];
  categories: Record<string, any>[];
  locations: Record<string, any>[];
  systemUsers: Record<string, any>[];
  customers: Record<string, any>[];
  suppliers: Record<string, any>[];
  transactions: Record<string, any>[];
  shifts: Record<string, any>[];
  biRollups: Record<string, any>[];
  biTargets: Record<string, any>[];
  biSavedViews: Record<string, any>[];
}

export interface TenantR2SnapshotArchive {
  version: 1;
  id: string;
  businessId: string;
  businessName: string;
  createdAt: string;
  createdByEmail: string;
  createdByName: string;
  trigger: TenantR2SnapshotTrigger;
  salesWindowDays: number;
  sha256: string;
  counts: TenantR2SnapshotCounts;
  data: TenantR2SnapshotData;
}

export interface TenantSnapshotMergeCollectionDiff {
  toAdd: number;
  keptExisting: number;
  incomingTotal: number;
}

export interface TenantSnapshotMergeDiff {
  totalToAdd: number;
  totalKeptExisting: number;
  products: TenantSnapshotMergeCollectionDiff;
  categories: TenantSnapshotMergeCollectionDiff;
  locations: TenantSnapshotMergeCollectionDiff;
  systemUsers: TenantSnapshotMergeCollectionDiff;
  customers: TenantSnapshotMergeCollectionDiff;
  suppliers: TenantSnapshotMergeCollectionDiff;
  transactions: TenantSnapshotMergeCollectionDiff;
  shifts: TenantSnapshotMergeCollectionDiff;
  biRollups: TenantSnapshotMergeCollectionDiff;
  biTargets: TenantSnapshotMergeCollectionDiff;
  biSavedViews: TenantSnapshotMergeCollectionDiff;
}

