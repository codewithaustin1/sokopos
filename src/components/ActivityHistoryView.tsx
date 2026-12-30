import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Download,
  History,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { GlidingIndicator } from './common/MotionPrimitives';
import {
  type ActivityStreamCursors,
  type ActivityStreamHasMore,
  buildTenantAuditEntryFromAdmin,
  buildTenantAuditEntryFromOverride,
  exportUnifiedActivityCsv,
  fetchPendingLocalAuditItems,
  fetchUnifiedActivityBatch,
  mapAuditLogToUnified,
  mapGrnToUnified,
  mapPurchaseOrderToUnified,
  mapShiftToUnified,
  mapStocktakeToUnified,
  mapTransactionToUnified,
  resolveActivityDateWindow,
} from '../lib/tenantAuditService';
import {
  getLocalSessionStockMovements,
  mapStockMovementToUnified,
} from '../lib/stockMovementService';
import type {
  ActivityDatePreset,
  ActivitySortOrder,
  TenantAuditSeverity,
  UnifiedActivityItem,
  UnifiedActivityNature,
} from '../types/activity';

const NATURE_TABS: Array<{ id: UnifiedActivityNature; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'sales_payments', label: 'Sales & Payments' },
  { id: 'overrides_voids', label: 'Overrides & Voids' },
  { id: 'shifts', label: 'Shifts' },
  { id: 'inventory_ops', label: 'Inventory Ops' },
  { id: 'stock_movements', label: 'Stock Movements' },
  { id: 'admin_changes', label: 'Admin Changes' },
];

const DATE_PRESETS: Array<{ id: ActivityDatePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'custom', label: 'Custom range' },
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatFullDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatMoney(amount: number | null | undefined, currency: string): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '—';
  const sign = amount < 0 ? '-' : '';
  return `${sign}${currency} ${Math.abs(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function severityDotClass(severity: TenantAuditSeverity): string {
  if (severity === 'critical') return 'bg-rose-600 dark:bg-rose-500';
  if (severity === 'warning') return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-emerald-600 dark:bg-emerald-500';
}

function severityTextClass(severity: TenantAuditSeverity): string {
  if (severity === 'critical') return 'text-rose-700 dark:text-rose-400';
  if (severity === 'warning') return 'text-amber-700 dark:text-amber-400';
  return 'text-emerald-700 dark:text-emerald-400';
}

function formatDiffValue(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') return val || '—';
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function buildBeforeAfterRows(
  beforeVal: Record<string, any> | string | null | undefined,
  afterVal: Record<string, any> | string | null | undefined
): Array<{ field: string; before: string; after: string }> | null {
  if (!beforeVal && !afterVal) return null;
  if (
    (beforeVal && typeof beforeVal !== 'object') ||
    (afterVal && typeof afterVal !== 'object')
  ) {
    return [
      {
        field: 'Value',
        before: formatDiffValue(beforeVal),
        after: formatDiffValue(afterVal),
      },
    ];
  }
  const bObj = (beforeVal as Record<string, any>) || {};
  const aObj = (afterVal as Record<string, any>) || {};
  const keys = Array.from(new Set([...Object.keys(bObj), ...Object.keys(aObj)])).slice(0, 30);
  if (keys.length === 0) return null;
  return keys.map((k) => ({
    field: k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim(),
    before: formatDiffValue(bObj[k]),
    after: formatDiffValue(aObj[k]),
  }));
}

export const ActivityHistoryView: React.FC = () => {
  const {
    currentUser,
    isSuperAdmin,
    isDemoSession,
    currentBusiness,
    activeBusinessId,
    locations,
    transactions,
    shiftHistory,
    purchaseOrders,
    goodsReceivedNotes,
    stocktakeAudits,
    adminActivityLogs,
    supervisorOverrideLogs,
    showToast,
  } = usePos();

  const canReadAudit = currentUser?.role === 'business_owner' || isSuperAdmin;
  const currency = currentBusiness?.currency || 'KES';

  // Filter state
  const [nature, setNature] = useState<UnifiedActivityNature>('all');
  const [datePreset, setDatePreset] = useState<ActivityDatePreset>('7d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [locationId, setLocationId] = useState<string>('all');
  const [actorFilter, setActorFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<ActivitySortOrder>('newest');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Data state
  const [cloudItems, setCloudItems] = useState<UnifiedActivityItem[]>([]);
  const [pendingOutboxItems, setPendingOutboxItems] = useState<UnifiedActivityItem[]>([]);
  const [cursors, setCursors] = useState<ActivityStreamCursors>({});
  const [hasMore, setHasMore] = useState<ActivityStreamHasMore>({
    tenant_audit_logs: false,
    stock_movements: false,
    transactions: false,
    shifts: false,
    stock_transfers: false,
    goods_received_notes: false,
    purchase_orders: false,
    stocktake_audits: false,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [streamErrors, setStreamErrors] = useState<string[]>([]);
  const [quotaHit, setQuotaHit] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const requestSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim().toLowerCase()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const dateWindow = useMemo(
    () => resolveActivityDateWindow(datePreset, customStart, customEnd),
    [datePreset, customStart, customEnd]
  );

  // Load initial cloud page + local pending outbox items
  useEffect(() => {
    if (!canReadAudit) return;
    const seq = ++requestSeqRef.current;

    const runLoad = async () => {
      setIsLoading(true);
      setStreamErrors([]);
      setQuotaHit(false);
      setCursors({});

      if (isDemoSession || !activeBusinessId || activeBusinessId === 'biz-demo') {
        setCloudItems([]);
        setPendingOutboxItems([]);
        setHasMore({
          tenant_audit_logs: false,
          stock_movements: false,
          transactions: false,
          shifts: false,
          stock_transfers: false,
          goods_received_notes: false,
          purchase_orders: false,
          stocktake_audits: false,
        });
        setIsLoading(false);
        return;
      }

      const [pending, batch] = await Promise.all([
        fetchPendingLocalAuditItems(activeBusinessId),
        fetchUnifiedActivityBatch({
          businessId: activeBusinessId,
          nature,
          startIso: dateWindow.startIso,
          endIso: dateWindow.endIso,
          locationId,
          pageSize: 40,
        }),
      ]);

      if (seq !== requestSeqRef.current) return;
      setPendingOutboxItems(pending);
      setCloudItems(batch.items);
      setCursors(batch.cursors);
      setHasMore(batch.hasMore);
      setStreamErrors(batch.errors);
      setQuotaHit(batch.quotaHit);
      setIsLoading(false);
    };

    void runLoad();
  }, [
    canReadAudit,
    isDemoSession,
    activeBusinessId,
    nature,
    dateWindow.startIso,
    dateWindow.endIso,
    locationId,
    refreshNonce,
  ]);

  const handleLoadMore = useCallback(async () => {
    if (isLoadingMore || isDemoSession || !activeBusinessId || activeBusinessId === 'biz-demo') {
      return;
    }
    setIsLoadingMore(true);
    const batch = await fetchUnifiedActivityBatch({
      businessId: activeBusinessId,
      nature,
      startIso: dateWindow.startIso,
      endIso: dateWindow.endIso,
      locationId,
      pageSize: 40,
      cursors,
    });
    setCloudItems((prev) => {
      const map = new Map<string, UnifiedActivityItem>();
      prev.forEach((it) => map.set(it.dedupeKey, it));
      batch.items.forEach((it) => {
        if (!map.has(it.dedupeKey)) map.set(it.dedupeKey, it);
      });
      return Array.from(map.values());
    });
    setCursors(batch.cursors);
    setHasMore(batch.hasMore);
    if (batch.errors.length > 0) setStreamErrors(batch.errors);
    if (batch.quotaHit) setQuotaHit(true);
    setIsLoadingMore(false);
  }, [isLoadingMore, isDemoSession, activeBusinessId, nature, dateWindow.startIso, dateWindow.endIso, locationId, cursors]);

  const anyHasMore = useMemo(
    () => Object.values(hasMore).some(Boolean),
    [hasMore]
  );

  // Build local-preview fallback items (demo mode, offline cache, & instant un-synced actions)
  const localItems = useMemo<UnifiedActivityItem[]>(() => {
    const out: UnifiedActivityItem[] = [];
    const syncState = isDemoSession ? 'local_only' : 'local_only';

    adminActivityLogs.forEach((a) => {
      if (a.businessId && activeBusinessId && a.businessId !== activeBusinessId) return;
      out.push(mapAuditLogToUnified(buildTenantAuditEntryFromAdmin(a), syncState, 'local_pending'));
    });

    supervisorOverrideLogs.forEach((o) => {
      if (o.businessId && activeBusinessId && o.businessId !== activeBusinessId) return;
      out.push(mapAuditLogToUnified(buildTenantAuditEntryFromOverride(o), syncState, 'local_pending'));
    });

    if (activeBusinessId) {
      getLocalSessionStockMovements(activeBusinessId).forEach((m) => {
        out.push(mapStockMovementToUnified(m, isDemoSession ? 'local_only' : 'pending_sync'));
      });
    }

    // In demo mode or quota cooldown, also include in-memory operational records directly
    if (isDemoSession || quotaHit || streamErrors.length > 0) {
      transactions.forEach((tx) => {
        if (tx.businessId === activeBusinessId) out.push(mapTransactionToUnified(tx, syncState));
      });
      shiftHistory.forEach((sh) => {
        if (sh.businessId === activeBusinessId) out.push(mapShiftToUnified(sh, syncState));
      });
      purchaseOrders.forEach((po) => {
        if (po.businessId === activeBusinessId) out.push(mapPurchaseOrderToUnified(po, syncState));
      });
      goodsReceivedNotes.forEach((grn) => {
        if (grn.businessId === activeBusinessId) out.push(mapGrnToUnified(grn, syncState));
      });
      stocktakeAudits.forEach((st) => {
        if (st.businessId === activeBusinessId) out.push(mapStocktakeToUnified(st, syncState));
      });
    }

    return out;
  }, [
    isDemoSession,
    quotaHit,
    streamErrors.length,
    activeBusinessId,
    adminActivityLogs,
    supervisorOverrideLogs,
    transactions,
    shiftHistory,
    purchaseOrders,
    goodsReceivedNotes,
    stocktakeAudits,
  ]);

  // Merge, deduplicate (preferring synced cloud records over local cache, while flagging pending outbox)
  const mergedItems = useMemo<UnifiedActivityItem[]>(() => {
    const byKey = new Map<string, UnifiedActivityItem>();
    localItems.forEach((item) => byKey.set(item.dedupeKey, item));
    pendingOutboxItems.forEach((item) => byKey.set(item.dedupeKey, item));
    cloudItems.forEach((item) => byKey.set(item.dedupeKey, item));
    return Array.from(byKey.values());
  }, [localItems, pendingOutboxItems, cloudItems]);

  const actorOptions = useMemo(() => {
    const names = new Set<string>();
    mergedItems.forEach((it) => {
      if (it.actorName) names.add(it.actorName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [mergedItems]);

  const filteredItems = useMemo<UnifiedActivityItem[]>(() => {
    const startMs = new Date(dateWindow.startIso).getTime();
    const endMs = new Date(dateWindow.endIso).getTime();

    const matches = mergedItems.filter((item) => {
      if (nature !== 'all' && item.nature !== nature) return false;
      const tMs = new Date(item.occurredAt).getTime();
      if (!Number.isNaN(tMs) && (tMs < startMs || tMs > endMs)) return false;
      if (locationId !== 'all' && item.locationId && item.locationId !== locationId) return false;
      if (actorFilter !== 'all' && item.actorName !== actorFilter) return false;
      if (debouncedSearch) {
        const hay = [
          item.actionLabel,
          item.summary,
          item.actorName,
          item.actorRole,
          item.authorizingSupervisorName,
          item.referenceCode,
          item.locationName,
          item.reason,
          item.category,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(debouncedSearch)) return false;
      }
      return true;
    });

    matches.sort((a, b) => {
      if (sortOrder === 'amount_desc') {
        const amtA = Math.abs(a.amount ?? -1);
        const amtB = Math.abs(b.amount ?? -1);
        if (amtA !== amtB) return amtB - amtA;
      }
      const ta = new Date(a.occurredAt).getTime() || 0;
      const tb = new Date(b.occurredAt).getTime() || 0;
      return sortOrder === 'oldest' ? ta - tb : tb - ta;
    });

    return matches;
  }, [mergedItems, nature, dateWindow.startIso, dateWindow.endIso, locationId, actorFilter, debouncedSearch, sortOrder]);

  const summary = useMemo(() => {
    let salesCount = 0;
    let overrideCount = 0;
    let pendingCount = 0;
    filteredItems.forEach((it) => {
      if (it.nature === 'sales_payments') salesCount += 1;
      if (it.nature === 'overrides_voids') overrideCount += 1;
      if (it.syncState === 'pending_sync') pendingCount += 1;
    });
    return {
      total: filteredItems.length,
      salesCount,
      overrideCount,
      pendingCount,
    };
  }, [filteredItems]);

  const selectedItem = useMemo(
    () => (selectedId ? filteredItems.find((it) => it.dedupeKey === selectedId) || null : null),
    [selectedId, filteredItems]
  );

  // Keyboard navigation for detail drawer (Escape, ArrowUp, ArrowDown)
  useEffect(() => {
    if (!selectedItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedId(null);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const idx = filteredItems.findIndex((it) => it.dedupeKey === selectedItem.dedupeKey);
        if (idx === -1) return;
        const nextIdx = e.key === 'ArrowDown' ? idx + 1 : idx - 1;
        if (nextIdx >= 0 && nextIdx < filteredItems.length) {
          e.preventDefault();
          setSelectedId(filteredItems[nextIdx].dedupeKey);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItem, filteredItems]);

  const handleResetFilters = () => {
    setNature('all');
    setDatePreset('7d');
    setCustomStart('');
    setCustomEnd('');
    setLocationId('all');
    setActorFilter('all');
    setSortOrder('newest');
    setSearchInput('');
    setDebouncedSearch('');
  };

  const handleExportCsv = () => {
    if (filteredItems.length === 0) {
      showToast('No activity entries to export for the current filters.', 'info');
      return;
    }
    const label = datePreset === 'custom' ? `${customStart || 'start'}_to_${customEnd || 'today'}` : datePreset;
    exportUnifiedActivityCsv(filteredItems, currentBusiness?.name || 'sokopos', currency, label);
    showToast(`Exported ${filteredItems.length} activity entries to CSV.`, 'success');
  };

  // Owner & Platform Super Admin only guard
  if (!canReadAudit) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center">
          <div className="w-11 h-11 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Owner Access Required
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
            The tenant activity history and immutable audit trail are restricted to the shop owner and platform support administrators.
          </p>
        </div>
      </div>
    );
  }

  const hasActiveFilters =
    nature !== 'all' ||
    datePreset !== '7d' ||
    locationId !== 'all' ||
    actorFilter !== 'all' ||
    Boolean(debouncedSearch);

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top Bar: Breadcrumb + Title + Primary Actions */}
      <header className="px-4 sm:px-6 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Back Office</span>
            <ChevronRight className="w-3 h-3 shrink-0" />
            <span className="text-slate-700 dark:text-slate-200">Activity &amp; History</span>
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <History className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
              Activity &amp; History
            </h1>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hidden sm:inline">
              · Immutable store ledger
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="activity-refresh-btn"
            onClick={() => setRefreshNonce((n) => n + 1)}
            disabled={isLoading}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            id="activity-export-csv-btn"
            onClick={handleExportCsv}
            className="min-h-[36px] px-3 rounded-lg bg-[#15803d] hover:bg-[#166534] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto min-h-0 px-4 sm:px-6 py-4 space-y-4">
        {/* Flat Single-Elevation Summary Strip */}
        <section
          aria-label="Activity summary"
          className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800"
        >
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Events in View</p>
            <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white mt-0.5">
              {summary.total.toLocaleString()}
            </p>
          </div>
          <div className="px-4 py-3 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Sales &amp; Payments</p>
            <p className="font-mono tabular-nums text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
              {summary.salesCount.toLocaleString()}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Overrides &amp; Voids</p>
            <p className="font-mono tabular-nums text-xl font-bold text-amber-700 dark:text-amber-400 mt-0.5">
              {summary.overrideCount.toLocaleString()}
            </p>
          </div>
          <div className="px-4 py-3 border-l border-slate-200 dark:border-slate-800 lg:border-l-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Waiting to Sync</p>
            <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white mt-0.5">
              {summary.pendingCount.toLocaleString()}
            </p>
          </div>
        </section>

        {/* Non-blocking Notice Banners */}
        {(quotaHit || streamErrors.length > 0 || isDemoSession) && (
          <div
            role="status"
            className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-start gap-2.5 ${
              quotaHit || streamErrors.length > 0
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              {isDemoSession ? (
                <span>
                  Viewing local preview history for Test Mode. Sign in with a live store account to sync the immutable cloud audit trail across all staff terminals.
                </span>
              ) : (
                <span>
                  {streamErrors.join(' ')} Showing locally recorded and pending offline activity where available.
                </span>
              )}
            </div>
          </div>
        )}

        {/* Filter Controls Surface */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-3">
          {/* Segmented Nature Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Filter by activity type">
            {NATURE_TABS.map((tab) => {
              const isActive = nature === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setNature(tab.id)}
                  className={`relative min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isActive
                      ? 'text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isActive && (
                    <GlidingIndicator
                      layoutId="activity-nature-pill"
                      className="absolute inset-0 rounded-lg bg-blue-600"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Search & Dropdown Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
            <div className="relative lg:col-span-4">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                id="activity-search-input"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search receipt, actor, reason, SKU..."
                className="w-full min-h-[36px] pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <select
              aria-label="Date range"
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as ActivityDatePreset)}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 lg:col-span-2"
            >
              {DATE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Branch"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 lg:col-span-2"
            >
              <option value="all">All branches</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Actor"
              value={actorFilter}
              onChange={(e) => setActorFilter(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200 lg:col-span-2"
            >
              <option value="all">All staff &amp; owners</option>
              {actorOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <div className="relative lg:col-span-2">
              <ArrowDownUp className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Sort order"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as ActivitySortOrder)}
                className="w-full min-h-[36px] pl-7 pr-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="amount_desc">Highest amount</option>
              </select>
            </div>
          </div>

          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                From
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </label>
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                To
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </label>
            </div>
          )}
        </section>

        {/* Data Ledger Container */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {isLoading ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800" aria-busy="true" aria-label="Loading activity">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="px-4 py-3 flex items-center gap-4 animate-pulse">
                  <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-800 shrink-0" />
                  <div className="h-3.5 w-44 rounded bg-slate-200 dark:bg-slate-800 shrink-0" />
                  <div className="h-3.5 flex-1 rounded bg-slate-100 dark:bg-slate-800/70" />
                  <div className="h-3.5 w-20 rounded bg-slate-200 dark:bg-slate-800 shrink-0" />
                </div>
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Clock className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto mb-2.5" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                {hasActiveFilters ? 'No activity matches your filters' : 'No activity recorded yet'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                {hasActiveFilters
                  ? 'Try widening your date window, switching activity type, or clearing the search text.'
                  : 'Sales, shifts, overrides, inventory moves, and admin changes will appear here automatically as your team works.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="mt-4 min-h-[36px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop High-Density Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pl-4 pr-3 whitespace-nowrap">Time</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Event &amp; Summary</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Actor</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Branch / Ref</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount</th>
                      <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">Sync</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    {filteredItems.map((item) => {
                      const isSelected = selectedId === item.dedupeKey;
                      return (
                        <tr
                          key={item.dedupeKey}
                          onClick={() => setSelectedId(item.dedupeKey)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="py-2.5 pl-4 pr-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {formatDateTime(item.occurredAt)}
                          </td>
                          <td className="py-2.5 px-3 min-w-[240px] max-w-[420px]">
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${severityDotClass(item.severity)}`}
                                aria-hidden="true"
                              />
                              <span className="font-semibold text-slate-900 dark:text-white truncate">
                                {item.actionLabel}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 pl-3.5">
                              {item.summary}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <p className="font-medium text-slate-800 dark:text-slate-200">{item.actorName}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                              {item.actorRole.replace(/_/g, ' ')}
                              {item.authorizingSupervisorName
                                ? ` · App. ${item.authorizingSupervisorName}`
                                : ''}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <p className="text-slate-700 dark:text-slate-300 truncate max-w-[160px]">
                              {item.locationName || 'All / Store'}
                            </p>
                            {item.referenceCode && (
                              <p className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                                {item.referenceCode}
                              </p>
                            )}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              typeof item.amount === 'number' && item.amount < 0
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {formatMoney(item.amount, currency)}
                          </td>
                          <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                            {item.syncState === 'pending_sync' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                <CloudOff className="w-3.5 h-3.5" />
                                Pending
                              </span>
                            ) : item.syncState === 'local_only' ? (
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Local
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                <Cloud className="w-3.5 h-3.5" />
                                Synced
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filteredItems.map((item) => (
                  <button
                    key={item.dedupeKey}
                    type="button"
                    onClick={() => setSelectedId(item.dedupeKey)}
                    className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${severityDotClass(item.severity)}`}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {item.actionLabel}
                        </span>
                      </div>
                      <span
                        className={`font-mono tabular-nums text-xs font-semibold shrink-0 ${
                          typeof item.amount === 'number' && item.amount < 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {formatMoney(item.amount, currency)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 mt-1">
                      {item.summary}
                    </p>
                    <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">{item.actorName}</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatDateTime(item.occurredAt)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {/* Pagination Footer */}
              {anyHasMore && (
                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-center bg-slate-50/60 dark:bg-slate-950/40">
                  <button
                    type="button"
                    id="activity-load-more-btn"
                    onClick={handleLoadMore}
                    disabled={isLoadingMore}
                    className="min-h-[36px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {isLoadingMore && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isLoadingMore ? 'Loading older activity...' : 'Load older activity'}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Slide-Over Detail Drawer */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="activity-detail-title"
          onClick={() => setSelectedId(null)}
        >
          <aside
            className="w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <p className={`text-[11px] font-semibold uppercase tracking-wide ${severityTextClass(selectedItem.severity)}`}>
                  {selectedItem.nature.replace(/_/g, ' ')} · {selectedItem.severity}
                </p>
                <h2
                  id="activity-detail-title"
                  className="font-display text-base font-bold text-slate-900 dark:text-white mt-0.5"
                >
                  {selectedItem.actionLabel}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setSelectedId(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                {selectedItem.summary}
              </p>

              {/* Key Metadata Grid */}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-slate-200 dark:border-slate-800 py-4">
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Event time</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatFullDateTime(selectedItem.occurredAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Cloud recorded</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {selectedItem.recordedAt ? formatFullDateTime(selectedItem.recordedAt) : 'Pending'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Performing actor</dt>
                  <dd className="font-medium text-slate-900 dark:text-white mt-0.5">
                    {selectedItem.actorName}
                    <span className="block text-[11px] font-normal text-slate-500 capitalize">
                      {selectedItem.actorRole.replace(/_/g, ' ')}
                      {selectedItem.actorEmail ? ` · ${selectedItem.actorEmail}` : ''}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Sync state</dt>
                  <dd className="font-medium mt-0.5">
                    {selectedItem.syncState === 'pending_sync' ? (
                      <span className="text-amber-700 dark:text-amber-400">Waiting to sync</span>
                    ) : selectedItem.syncState === 'local_only' ? (
                      <span className="text-slate-600 dark:text-slate-400">Local preview</span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400">Synced (immutable)</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Branch / Location</dt>
                  <dd className="text-slate-900 dark:text-white mt-0.5">
                    {selectedItem.locationName || 'Store-wide'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400">Reference</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {selectedItem.referenceCode || selectedItem.recordId || '—'}
                  </dd>
                </div>
                {typeof selectedItem.amount === 'number' && (
                  <div className="col-span-2">
                    <dt className="text-[11px] text-slate-500 dark:text-slate-400">Amount</dt>
                    <dd
                      className={`font-mono tabular-nums text-base font-bold mt-0.5 ${
                        selectedItem.amount < 0
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {formatMoney(selectedItem.amount, currency)}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Authorization Chain for Overrides & Voids */}
              {selectedItem.authorizingSupervisorName && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/30 p-3 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-amber-900 dark:text-amber-200">
                      Authorized by {selectedItem.authorizingSupervisorName}
                    </p>
                    {selectedItem.authorizingSupervisorRole && (
                      <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 capitalize">
                        Role: {selectedItem.authorizingSupervisorRole.replace(/_/g, ' ')}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {selectedItem.reason && (
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Reason / Notes
                  </h3>
                  <p className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200">
                    {selectedItem.reason}
                  </p>
                </div>
              )}

              {/* Before / After Diff for Admin & Adjustment Events */}
              {(() => {
                const diffRows = buildBeforeAfterRows(selectedItem.beforeValue, selectedItem.afterValue);
                if (!diffRows) return null;
                return (
                  <div>
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                      Before &amp; After Changes
                    </h3>
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <th className="py-2 px-2.5 font-semibold">Field</th>
                            <th className="py-2 px-2.5 font-semibold">Before</th>
                            <th className="py-2 px-2.5 font-semibold">After</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {diffRows.map((row) => (
                            <tr key={row.field}>
                              <td className="py-2 px-2.5 font-medium text-slate-700 dark:text-slate-300 capitalize">
                                {row.field}
                              </td>
                              <td className="py-2 px-2.5 font-mono text-rose-700 dark:text-rose-400 break-all">
                                {row.before}
                              </td>
                              <td className="py-2 px-2.5 font-mono text-emerald-700 dark:text-emerald-400 break-all">
                                {row.after}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {/* Event-Specific Details */}
              {selectedItem.details && Object.keys(selectedItem.details).length > 0 && (
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                    Record Details
                  </h3>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {Object.entries(selectedItem.details)
                      .filter(([, val]) => val !== null && val !== undefined && val !== '')
                      .map(([key, val]) => (
                        <div key={key} className="px-3 py-2 flex items-start justify-between gap-4">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 capitalize shrink-0">
                            {key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim()}
                          </span>
                          <span className="font-mono text-[11px] text-slate-900 dark:text-slate-100 text-right break-all">
                            {Array.isArray(val)
                              ? val.length === 0
                                ? '—'
                                : val
                                    .map((entry) =>
                                      typeof entry === 'object' && entry !== null
                                        ? `${entry.name || entry.productName || 'Item'} × ${entry.qty || entry.quantity || 1}`
                                        : String(entry)
                                    )
                                    .join(', ')
                              : typeof val === 'number'
                              ? val.toLocaleString()
                              : typeof val === 'boolean'
                              ? val
                                ? 'Yes'
                                : 'No'
                              : typeof val === 'object'
                              ? JSON.stringify(val)
                              : String(val)}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
