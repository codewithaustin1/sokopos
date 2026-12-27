import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type {
  AdminActivityEntry,
  SuperAdminAuditEntry,
  SupervisorOverrideAuditEntry,
} from '../../types';
import type {
  TenantAuditLogEntry,
  TenantAuditSeverity,
} from '../../types/activity';
import type { DateRange } from '../../types/reporting';
import { isTimestampInRange } from '../../utils/dateRangeUtils';
import { isSuperAdminEmail } from '../../data/initialData';
import {
  maskEmailAddress,
  redactPiiInText,
} from '../../utils/privacyAndKraSecurity';

export type AuditClassificationFilter =
  | 'all'
  | 'Administrative'
  | 'Supervisor Override'
  | 'Inventory Adjustment'
  | 'Security Ledger';

export interface AuditReportFilters {
  classification: AuditClassificationFilter;
  category: string;
  severity: 'all' | TenantAuditSeverity;
  actor: string;
}

export const DEFAULT_AUDIT_REPORT_FILTERS: AuditReportFilters = {
  classification: 'all',
  category: 'all',
  severity: 'all',
  actor: 'all',
};

export interface AuditDiffRow {
  field: string;
  before: string;
  after: string;
  changed: boolean;
}

export interface StructuredAuditRecord {
  key: string;
  timestamp: string;
  recordedAt: string | null;
  classification: string;
  classGroup: Exclude<AuditClassificationFilter, 'all'>;
  category: string;
  severity: TenantAuditSeverity;
  actor: string;
  actorName: string;
  supervisor: string;
  action: string;
  description: string;
  reason: string | null;
  referenceCode: string | null;
  locationId: string | null;
  locationName: string | null;
  amount: number | null;
  syncState: 'synced' | 'pending_sync' | 'local_only';
  diffRows: AuditDiffRow[] | null;
}

function formatDiffVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') return redactPiiInText(val);
  try {
    return redactPiiInText(JSON.stringify(val));
  } catch {
    return String(val);
  }
}

export function buildAuditDiffRows(
  beforeVal: unknown,
  afterVal: unknown
): AuditDiffRow[] | null {
  if (
    (beforeVal === null || beforeVal === undefined) &&
    (afterVal === null || afterVal === undefined)
  ) {
    return null;
  }
  if (
    (beforeVal !== null && beforeVal !== undefined && typeof beforeVal !== 'object') ||
    (afterVal !== null && afterVal !== undefined && typeof afterVal !== 'object')
  ) {
    const b = formatDiffVal(beforeVal);
    const a = formatDiffVal(afterVal);
    return [{ field: 'Value', before: b, after: a, changed: b !== a }];
  }
  const bObj = (beforeVal as Record<string, unknown>) || {};
  const aObj = (afterVal as Record<string, unknown>) || {};
  const keys = Array.from(new Set([...Object.keys(bObj), ...Object.keys(aObj)])).slice(0, 32);
  if (keys.length === 0) return null;
  return keys.map((k) => {
    const b = formatDiffVal(bObj[k]);
    const a = formatDiffVal(aObj[k]);
    return {
      field: k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim(),
      before: b,
      after: a,
      changed: b !== a,
    };
  });
}

function inferSeverity(action: string, fallback: TenantAuditSeverity = 'info'): TenantAuditSeverity {
  if (/delete|purge|reset|suspend|void|revoke|remove|write_off/i.test(action)) return 'critical';
  if (/override|adjust|update_role|settings|tax|pin|security|price|refund|discount/i.test(action)) {
    return 'warning';
  }
  return fallback;
}

/**
 * Single source of truth for building strictly tenant-scoped, date-bounded,
 * branch-aware audit records with structured Before/After diffs.
 */
export function buildStructuredAuditRecords(params: {
  businessId: string;
  dateRange: DateRange;
  selectedLocationId: string;
  currency: string;
  cloudLogs: TenantAuditLogEntry[];
  pendingCloudLogs?: TenantAuditLogEntry[];
  adminActivityLogs: AdminActivityEntry[];
  supervisorOverrideLogs: SupervisorOverrideAuditEntry[];
  auditLogs: SuperAdminAuditEntry[];
  isDemoSession: boolean;
}): StructuredAuditRecord[] {
  const {
    businessId,
    dateRange,
    selectedLocationId,
    currency,
    cloudLogs,
    pendingCloudLogs = [],
    adminActivityLogs,
    supervisorOverrideLogs,
    auditLogs,
    isDemoSession,
  } = params;

  const byKey = new Map<string, StructuredAuditRecord>();
  const locMatches = (locId?: string | null) =>
    !selectedLocationId ||
    selectedLocationId === 'all' ||
    !locId ||
    locId === selectedLocationId;

  const inRange = (ts?: string | null) => Boolean(ts && isTimestampInRange(ts, dateRange));

  const mapCloudEntry = (
    entry: TenantAuditLogEntry,
    syncState: 'synced' | 'pending_sync' | 'local_only'
  ): StructuredAuditRecord | null => {
    if (!entry || entry.businessId !== businessId) return null;
    if (!inRange(entry.occurredAt)) return null;
    if (!locMatches(entry.locationId)) return null;

    const classGroup: Exclude<AuditClassificationFilter, 'all'> =
      entry.eventFamily === 'supervisor_override'
        ? 'Supervisor Override'
        : entry.eventFamily === 'inventory_adjustment'
        ? 'Inventory Adjustment'
        : 'Administrative';

    const maskedEmail = entry.actorEmail
      ? isSuperAdminEmail(entry.actorEmail)
        ? 'support@sokopos.co.ke'
        : maskEmailAddress(entry.actorEmail)
      : '';
    const maskedRole = entry.actorRole === 'super_admin' ? 'Platform Support' : entry.actorRole;

    return {
      key: `audit:${entry.id}`,
      timestamp: entry.occurredAt,
      recordedAt: entry.recordedAt || null,
      classification:
        classGroup === 'Supervisor Override'
          ? `Supervisor Override (${String(entry.category || 'override').toUpperCase()})`
          : classGroup === 'Inventory Adjustment'
          ? 'Inventory Adjustment'
          : 'Administrative Activity (Back-Office)',
      classGroup,
      category: String(entry.category || 'general').toLowerCase(),
      severity: entry.severity || inferSeverity(entry.action),
      actor: `${entry.actorName}${maskedEmail ? ` (${maskedEmail})` : ''} [${maskedRole}]`,
      actorName: entry.actorName || 'Staff',
      supervisor: entry.authorizingSupervisorName
        ? `${entry.authorizingSupervisorName} (${entry.authorizingSupervisorRole || 'Supervisor'})`
        : 'N/A (Initiated directly)',
      action: String(entry.action || 'activity').toUpperCase(),
      description: redactPiiInText(entry.description || entry.action || ''),
      reason: entry.reason ? redactPiiInText(entry.reason) : null,
      referenceCode: entry.receiptNumber || entry.refundNumber || entry.recordId || null,
      locationId: entry.locationId || null,
      locationName: entry.locationName || null,
      amount: typeof entry.amount === 'number' ? entry.amount : null,
      syncState,
      diffRows: buildAuditDiffRows(entry.beforeValue, entry.afterValue),
    };
  };

  // 1. Local arrays (strictly scoped to active businessId)
  const localSyncState = isDemoSession ? 'local_only' : 'local_only';
  adminActivityLogs.forEach((a) => {
    if (!a || a.businessId !== businessId) return;
    if (!inRange(a.timestamp)) return;
    const isInvAdjust =
      a.category === 'inventory' &&
      /adjust|stocktake|count|write_off|damage|restock/i.test(a.action);
    const classGroup: Exclude<AuditClassificationFilter, 'all'> = isInvAdjust
      ? 'Inventory Adjustment'
      : 'Administrative';
    const maskedEmail = isSuperAdminEmail(a.adminEmail)
      ? 'support@sokopos.co.ke'
      : maskEmailAddress(a.adminEmail);
    const maskedRole = a.adminRole === 'super_admin' ? 'Platform Support' : a.adminRole;
    const key = `audit:${a.id}`;
    byKey.set(key, {
      key,
      timestamp: a.timestamp,
      recordedAt: null,
      classification: isInvAdjust
        ? 'Inventory Adjustment'
        : 'Administrative Activity (Back-Office)',
      classGroup,
      category: String(a.category || 'general').toLowerCase(),
      severity: inferSeverity(a.action),
      actor: `${a.adminName} (${maskedEmail}) [${maskedRole}]`,
      actorName: a.adminName || 'Administrator',
      supervisor: 'N/A (Admin Initiated)',
      action: `${a.category.toUpperCase()}:${a.action.toUpperCase()}`,
      description: `${redactPiiInText(a.description)}${a.recordId ? ` [${a.recordType} #${a.recordId.slice(-6)}]` : ''}`,
      reason: null,
      referenceCode: a.recordId || null,
      locationId: null,
      locationName: null,
      amount: null,
      syncState: localSyncState,
      diffRows: buildAuditDiffRows(a.beforeValue, a.afterValue),
    });
  });

  supervisorOverrideLogs.forEach((s) => {
    if (!s || s.businessId !== businessId) return;
    if (!inRange(s.timestamp)) return;
    if (!locMatches(s.locationId)) return;
    const key = `audit:${s.id}`;
    const amt =
      typeof s.details?.amount === 'number' && Number.isFinite(s.details.amount)
        ? s.details.amount
        : null;
    byKey.set(key, {
      key,
      timestamp: s.timestamp,
      recordedAt: null,
      classification: `Supervisor Override (${s.overrideType.toUpperCase()})`,
      classGroup: 'Supervisor Override',
      category: String(s.overrideType || 'override').toLowerCase(),
      severity: s.overrideType === 'void' || s.overrideType === 'refund' ? 'critical' : 'warning',
      actor: `${s.performingOperatorName} (${s.performingOperatorRole})`,
      actorName: s.performingOperatorName || 'Staff',
      supervisor: `${s.authorizingSupervisorName} (${s.authorizingSupervisorRole})`,
      action: `OVERRIDE_${s.overrideType.toUpperCase()}`,
      description: `Reason: ${redactPiiInText(s.reason)}${s.transactionId ? ` | Tx: ${s.transactionId.slice(-8)}` : ''}${
        amt !== null ? ` | Amount: ${currency} ${amt.toFixed(2)}` : ''
      }`,
      reason: s.reason ? redactPiiInText(s.reason) : null,
      referenceCode: s.receiptNumber || s.refundNumber || s.transactionId || null,
      locationId: s.locationId || null,
      locationName: s.locationName || null,
      amount: amt,
      syncState: localSyncState,
      diffRows: null,
    });
  });

  // Strict businessId scoping on Super Admin ledger prevents cross-tenant leakage
  auditLogs.forEach((l) => {
    if (!l || l.businessId !== businessId) return;
    if (!inRange(l.timestamp)) return;
    const key = `sa:${l.id}`;
    const maskedEmail = isSuperAdminEmail(l.adminEmail)
      ? 'support@sokopos.co.ke'
      : maskEmailAddress(l.adminEmail);
    byKey.set(key, {
      key,
      timestamp: l.timestamp,
      recordedAt: null,
      classification: 'Security & Tenant Ledger',
      classGroup: 'Security Ledger',
      category: String(l.recordType || 'security').toLowerCase(),
      severity: inferSeverity(l.action),
      actor: maskedEmail,
      actorName: maskedEmail,
      supervisor: 'System / Platform Support',
      action: l.action.toUpperCase(),
      description: `${redactPiiInText(l.description)} [${l.recordType}:${l.recordId}]`,
      reason: null,
      referenceCode: l.recordId || null,
      locationId: null,
      locationName: null,
      amount: null,
      syncState: 'synced',
      diffRows: buildAuditDiffRows((l as any).beforeValue, (l as any).afterValue),
    });
  });

  // 2. Pending outbox entries override local cache
  pendingCloudLogs.forEach((entry) => {
    const mapped = mapCloudEntry(entry, 'pending_sync');
    if (mapped) byKey.set(mapped.key, mapped);
  });

  // 3. Immutable synced cloud entries win over local/pending
  cloudLogs.forEach((entry) => {
    const mapped = mapCloudEntry(entry, 'synced');
    if (mapped) byKey.set(mapped.key, mapped);
  });

  return Array.from(byKey.values()).sort(
    (a, b) => (new Date(b.timestamp).getTime() || 0) - (new Date(a.timestamp).getTime() || 0)
  );
}

export function applyAuditStructuredFilters(
  records: StructuredAuditRecord[],
  filters: AuditReportFilters,
  searchQuery: string
): StructuredAuditRecord[] {
  const q = searchQuery.trim().toLowerCase();
  return records.filter((r) => {
    if (filters.classification !== 'all' && r.classGroup !== filters.classification) return false;
    if (filters.category !== 'all' && r.category !== filters.category) return false;
    if (filters.severity !== 'all' && r.severity !== filters.severity) return false;
    if (filters.actor !== 'all' && r.actorName !== filters.actor) return false;
    if (q) {
      const hay = [
        r.classification,
        r.category,
        r.actor,
        r.supervisor,
        r.action,
        r.description,
        r.reason,
        r.referenceCode,
        r.locationName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function severityDot(sev: TenantAuditSeverity): string {
  if (sev === 'critical') return 'bg-rose-600';
  if (sev === 'warning') return 'bg-amber-500';
  return 'bg-emerald-600';
}

function severityLabelClass(sev: TenantAuditSeverity): string {
  if (sev === 'critical') return 'text-rose-700';
  if (sev === 'warning') return 'text-amber-700';
  return 'text-emerald-700';
}

interface AuditLogReportSectionProps {
  canReadAudit: boolean;
  allRecords: StructuredAuditRecord[];
  filteredRecords: StructuredAuditRecord[];
  filters: AuditReportFilters;
  onFiltersChange: (next: AuditReportFilters) => void;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  currency: string;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  errorMsg: string | null;
  isDemoSession: boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
}

export const AuditLogReportSection: React.FC<AuditLogReportSectionProps> = ({
  canReadAudit,
  allRecords,
  filteredRecords,
  filters,
  onFiltersChange,
  searchQuery,
  onSearchChange,
  currency,
  isLoading,
  isLoadingMore,
  hasMore,
  errorMsg,
  isDemoSession,
  onRefresh,
  onLoadMore,
}) => {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    allRecords.forEach((r) => {
      if (r.category) set.add(r.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allRecords]);

  const actorOptions = useMemo(() => {
    const set = new Set<string>();
    allRecords.forEach((r) => {
      if (r.actorName) set.add(r.actorName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allRecords]);

  if (!canReadAudit) {
    return (
      <div className="border border-slate-200 rounded-xl bg-slate-50 px-6 py-12 text-center space-y-2.5">
        <Lock className="w-7 h-7 text-slate-400 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900">Owner Access Required</h3>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          The immutable tenant audit log is restricted to the Shop Owner and Platform Super Admin to protect sensitive staff and pricing history.
        </p>
      </div>
    );
  }

  const hasFilters =
    filters.classification !== 'all' ||
    filters.category !== 'all' ||
    filters.severity !== 'all' ||
    filters.actor !== 'all' ||
    Boolean(searchQuery.trim());

  const resetAll = () => {
    onFiltersChange(DEFAULT_AUDIT_REPORT_FILTERS);
    onSearchChange('');
  };

  return (
    <div className="space-y-3.5">
      {/* Structured Filter Bar */}
      <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search action, actor, ref..."
              className="w-full pl-8 pr-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/25"
            />
          </div>

          <select
            aria-label="Filter by audit classification"
            value={filters.classification}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                classification: e.target.value as AuditClassificationFilter,
              })
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/25"
          >
            <option value="all">All classifications</option>
            <option value="Administrative">Administrative</option>
            <option value="Supervisor Override">Supervisor Override</option>
            <option value="Inventory Adjustment">Inventory Adjustment</option>
            <option value="Security Ledger">Security Ledger</option>
          </select>

          <select
            aria-label="Filter by audit category"
            value={filters.category}
            onChange={(e) => onFiltersChange({ ...filters, category: e.target.value })}
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/25"
          >
            <option value="all">All categories</option>
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat}>
                {cat.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by severity"
            value={filters.severity}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                severity: e.target.value as 'all' | TenantAuditSeverity,
              })
            }
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/25"
          >
            <option value="all">All severities</option>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>

          <select
            aria-label="Filter by actor"
            value={filters.actor}
            onChange={(e) => onFiltersChange({ ...filters, actor: e.target.value })}
            className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/25"
          >
            <option value="all">All actors</option>
            {actorOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex items-center gap-3 font-mono tabular-nums">
            <span>
              Showing {filteredRecords.length} of {allRecords.length} event{allRecords.length === 1 ? '' : 's'}
            </span>
            {isDemoSession && (
              <span className="text-amber-700 font-sans font-medium">Demo session preview</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {hasFilters && (
              <button
                type="button"
                onClick={resetAll}
                className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
              >
                Reset filters
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh cloud logs</span>
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden bg-white">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="px-4 py-3 animate-pulse flex items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 w-48 bg-slate-200 rounded" />
                <div className="h-3 w-80 max-w-full bg-slate-100 rounded" />
              </div>
              <div className="h-3.5 w-24 bg-slate-200 rounded shrink-0" />
            </div>
          ))}
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="border border-dashed border-slate-200 rounded-xl px-6 py-12 text-center space-y-2 bg-white">
          <ShieldAlert className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No audit records match this view</p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {hasFilters
              ? 'Clear or widen the classification, category, severity, or actor filters to see more events.'
              : 'No immutable audit logs were recorded for this tenant within the selected date range.'}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={resetAll}
              className="mt-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-x-auto bg-white">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <th className="py-2.5 pl-4 pr-2 w-8" />
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Classification</th>
                <th className="py-2.5 px-3">Operator / Actor</th>
                <th className="py-2.5 px-3">Supervisor</th>
                <th className="py-2.5 px-3">Action &amp; Summary</th>
                <th className="py-2.5 pl-2 pr-4 text-right">Sync / Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRecords.map((rec) => {
                const isExpanded = expandedKey === rec.key;
                const hasDiff = Boolean(rec.diffRows && rec.diffRows.length > 0);
                const changedCount = rec.diffRows
                  ? rec.diffRows.filter((d) => d.changed).length
                  : 0;
                return (
                  <React.Fragment key={rec.key}>
                    <tr
                      onClick={() => setExpandedKey(isExpanded ? null : rec.key)}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors align-top"
                    >
                      <td className="py-3 pl-4 pr-2 text-slate-400">
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-[11px] text-slate-700 whitespace-nowrap">
                        <div>{new Date(rec.timestamp).toLocaleDateString()}</div>
                        <div className="text-slate-500">
                          {new Date(rec.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${severityDot(rec.severity)}`} />
                          <span>{rec.classGroup}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                          {rec.category.replace(/_/g, ' ')}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-800 max-w-[180px] break-words">
                        <div className="font-medium">{rec.actorName}</div>
                        <div className="text-[11px] text-slate-500">{rec.actor}</div>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-600 max-w-[150px] break-words">
                        {rec.supervisor}
                      </td>
                      <td className="py-3 px-3 text-slate-800 max-w-[300px]">
                        <div className="font-mono text-[11px] font-semibold text-slate-900">
                          {rec.action}
                          {typeof rec.amount === 'number' && (
                            <span className="ml-2 text-slate-600 tabular-nums">
                              {currency} {rec.amount.toFixed(2)}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5 leading-snug break-words">
                          {rec.description}
                        </div>
                      </td>
                      <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                            {rec.syncState === 'synced' ? (
                              <>
                                <Cloud className="w-3 h-3 text-emerald-700" />
                                <span>Synced</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3 text-amber-600" />
                                <span>{rec.syncState === 'pending_sync' ? 'Pending' : 'Local'}</span>
                              </>
                            )}
                          </span>
                          {hasDiff && (
                            <span className="text-[11px] font-semibold text-emerald-700">
                              {isExpanded ? 'Hide diff' : `View diff (${changedCount || rec.diffRows!.length})`}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={7} className="px-6 py-4 space-y-3 border-t border-slate-100">
                          <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-[11px] text-slate-600">
                            <span>
                              <strong className="text-slate-800">Severity:</strong>{' '}
                              <span className={`font-semibold uppercase ${severityLabelClass(rec.severity)}`}>
                                {rec.severity}
                              </span>
                            </span>
                            {rec.locationName && (
                              <span>
                                <strong className="text-slate-800">Branch:</strong> {rec.locationName}
                              </span>
                            )}
                            {rec.referenceCode && (
                              <span>
                                <strong className="text-slate-800">Reference:</strong>{' '}
                                <span className="font-mono">{rec.referenceCode}</span>
                              </span>
                            )}
                            {rec.recordedAt && (
                              <span>
                                <strong className="text-slate-800">Cloud Recorded:</strong>{' '}
                                <span className="font-mono tabular-nums">
                                  {new Date(rec.recordedAt).toLocaleString()}
                                </span>
                              </span>
                            )}
                            {rec.reason && (
                              <span>
                                <strong className="text-slate-800">Reason:</strong> {rec.reason}
                              </span>
                            )}
                          </div>

                          {hasDiff ? (
                            <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                                    <th className="py-2 px-3 w-1/4">Field</th>
                                    <th className="py-2 px-3 w-[37.5%]">Before</th>
                                    <th className="py-2 px-3 w-[37.5%]">After</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                                  {rec.diffRows!.map((d) => (
                                    <tr
                                      key={d.field}
                                      className={d.changed ? 'bg-amber-50/40' : ''}
                                    >
                                      <td className="py-2 px-3 font-sans font-semibold text-slate-700 capitalize">
                                        {d.field}
                                      </td>
                                      <td className="py-2 px-3 text-rose-700 break-words">
                                        {d.before}
                                      </td>
                                      <td className="py-2 px-3 text-emerald-700 break-words">
                                        {d.after}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-500">
                              No field-level before/after snapshot recorded for this entry.
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={isLoadingMore}
          className="w-full py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
        >
          {isLoadingMore ? 'Loading older audit records…' : 'Load older audit records'}
        </button>
      )}
    </div>
  );
};
