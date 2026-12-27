import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Cloud,
  Download,
  History,
  RefreshCw,
} from 'lucide-react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import type { Location, Product } from '../../types';
import type { StockMovementEntry, StockMovementType } from '../../types/activity';
import {
  exportStockMovementsCsv,
  fetchPendingLocalStockMovements,
  fetchStockMovementsPage,
  formatMovementTypeLabel,
  getLocalSessionStockMovements,
} from '../../lib/stockMovementService';

interface ProductStockLedgerTabProps {
  product: Product;
  businessId: string;
  locations: Location[];
  currency: string;
  isDemoSession: boolean;
  canViewCost: boolean;
}

type LedgerTypeFilter =
  | 'all'
  | 'sale'
  | 'refunds_voids'
  | 'adjustments'
  | 'transfer_out'
  | 'transfer_in'
  | 'grn_receipt'
  | 'stocktake_adjustment';

const TYPE_OPTIONS: Array<{ id: LedgerTypeFilter; label: string }> = [
  { id: 'all', label: 'All events' },
  { id: 'sale', label: 'Sales' },
  { id: 'refunds_voids', label: 'Refunds & Voids' },
  { id: 'adjustments', label: 'Adjustments & Write-offs' },
  { id: 'transfer_out', label: 'Transfers Out' },
  { id: 'transfer_in', label: 'Transfers In' },
  { id: 'grn_receipt', label: 'GRN Receipts' },
  { id: 'stocktake_adjustment', label: 'Stocktake' },
];

type LedgerRow = StockMovementEntry & {
  syncState: 'synced' | 'pending_sync' | 'local_only';
};

function formatShortTime(iso: string | null | undefined): string {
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

function movementAccentClass(type: StockMovementType, delta: number): string {
  if (type === 'write_off') return 'text-rose-700 dark:text-rose-400';
  if (delta < 0) return 'text-rose-700 dark:text-rose-400';
  if (delta > 0) return 'text-emerald-700 dark:text-emerald-400';
  return 'text-slate-600 dark:text-slate-400';
}

export const ProductStockLedgerTab: React.FC<ProductStockLedgerTabProps> = ({
  product,
  businessId,
  locations,
  currency,
  isDemoSession,
  canViewCost,
}) => {
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<LedgerTypeFilter>('all');
  const [cloudRows, setCloudRows] = useState<StockMovementEntry[]>([]);
  const [pendingRows, setPendingRows] = useState<StockMovementEntry[]>([]);
  const [localSessionRows, setLocalSessionRows] = useState<StockMovementEntry[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const seqRef = useRef(0);

  useEffect(() => {
    const seq = ++seqRef.current;
    const load = async () => {
      setIsLoading(true);
      setErrorMsg(null);
      setCursor(null);

      const sessionLocal = getLocalSessionStockMovements(businessId, {
        productId: product.id,
        locationId: branchFilter,
        movementType: typeFilter,
      });

      if (isDemoSession || !businessId || businessId === 'biz-demo') {
        if (seq !== seqRef.current) return;
        setCloudRows([]);
        setPendingRows([]);
        setLocalSessionRows(sessionLocal);
        setHasMore(false);
        setIsLoading(false);
        return;
      }

      const [pending, page] = await Promise.all([
        fetchPendingLocalStockMovements(businessId, {
          productId: product.id,
          locationId: branchFilter,
          movementType: typeFilter,
        }),
        fetchStockMovementsPage({
          businessId,
          productId: product.id,
          locationId: branchFilter,
          movementType: typeFilter,
          pageSize: 30,
        }),
      ]);

      if (seq !== seqRef.current) return;
      setPendingRows(pending);
      setLocalSessionRows(sessionLocal);
      setCloudRows(page.items);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
      setErrorMsg(page.error);
      setIsLoading(false);
    };

    void load();
  }, [businessId, product.id, branchFilter, typeFilter, isDemoSession, refreshNonce]);

  const handleLoadMore = useCallback(async () => {
    if (!cursor || isLoadingMore || isDemoSession || !businessId || businessId === 'biz-demo') return;
    setIsLoadingMore(true);
    const page = await fetchStockMovementsPage({
      businessId,
      productId: product.id,
      locationId: branchFilter,
      movementType: typeFilter,
      pageSize: 30,
      cursor,
    });
    setCloudRows((prev) => {
      const seen = new Set(prev.map((r) => r.id));
      const merged = [...prev];
      page.items.forEach((it) => {
        if (!seen.has(it.id)) merged.push(it);
      });
      return merged;
    });
    setCursor(page.nextCursor);
    setHasMore(page.hasMore);
    if (page.error) setErrorMsg(page.error);
    setIsLoadingMore(false);
  }, [cursor, isLoadingMore, isDemoSession, businessId, product.id, branchFilter, typeFilter]);

  const rows = useMemo<LedgerRow[]>(() => {
    const byId = new Map<string, LedgerRow>();
    cloudRows.forEach((item) => {
      byId.set(item.id, { ...item, syncState: 'synced' });
    });
    pendingRows.forEach((item) => {
      if (!byId.has(item.id)) {
        byId.set(item.id, { ...item, syncState: 'pending_sync' });
      }
    });
    localSessionRows.forEach((item) => {
      if (!byId.has(item.id)) {
        byId.set(item.id, {
          ...item,
          syncState: isDemoSession ? 'local_only' : 'pending_sync',
        });
      }
    });
    return Array.from(byId.values()).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [cloudRows, pendingRows, localSessionRows, isDemoSession]);

  const hasActiveFilters = branchFilter !== 'all' || typeFilter !== 'all';

  return (
    <div className="space-y-3.5">
      {/* Compact Filter Strip */}
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Filter stock ledger by branch"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
          >
            <option value="all">All branches</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter stock ledger by movement type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as LedgerTypeFilter)}
            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
          >
            {TYPE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="font-mono tabular-nums">
            {rows.length} movement{rows.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              className="px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-600 font-medium inline-flex items-center gap-1 cursor-pointer"
              title="Refresh stock ledger"
            >
              <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={() => exportStockMovementsCsv(rows, product.sku || product.name, currency, canViewCost)}
              className="px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>
        </div>
      </div>

      {isDemoSession && (
        <div className="px-3 py-2 rounded-lg border border-amber-200 bg-amber-50/70 text-[11px] text-amber-800">
          Demo mode: showing movements recorded in this session only.
        </div>
      )}

      {errorMsg && (
        <div className="px-3 py-2 rounded-lg border border-amber-200 bg-amber-50/70 text-[11px] text-amber-800 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading ? (
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="p-3 rounded-lg border border-slate-200 animate-pulse space-y-2">
              <div className="flex justify-between gap-2">
                <div className="h-3.5 w-28 bg-slate-200 rounded" />
                <div className="h-3.5 w-16 bg-slate-200 rounded" />
              </div>
              <div className="h-3 w-48 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="border border-dashed border-slate-200 rounded-xl px-4 py-10 text-center space-y-2">
          <History className="w-6 h-6 text-slate-300 mx-auto" />
          <p className="text-xs font-semibold text-slate-700">No stock movements found</p>
          <p className="text-[11px] text-slate-500 max-w-[260px] mx-auto">
            {hasActiveFilters
              ? 'Try clearing the branch or movement filter to see earlier history.'
              : 'Sales, refunds, adjustments, transfers, GRNs, and stocktake approvals for this item will appear here.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setBranchFilter('all');
                setTypeFilter('all');
              }}
              className="mt-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden bg-white">
          {rows.map((row) => {
            const signedDelta = row.deltaQty > 0 ? `+${row.deltaQty}` : String(row.deltaQty);
            return (
              <div key={row.id} className="px-3.5 py-2.5 space-y-1 hover:bg-slate-50/70 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {formatMovementTypeLabel(row.movementType)}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {row.locationName}
                      {row.counterpartyLocationName
                        ? row.movementType === 'transfer_out'
                          ? ` → ${row.counterpartyLocationName}`
                          : ` ← ${row.counterpartyLocationName}`
                        : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-xs font-bold font-mono tabular-nums ${movementAccentClass(row.movementType, row.deltaQty)}`}>
                      {signedDelta}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 inline-flex items-center gap-0.5">
                      <span>{row.previousQty}</span>
                      <ArrowRight className="w-2.5 h-2.5 text-slate-400" />
                      <span className="font-semibold text-slate-700">{row.newQty}</span>
                    </div>
                  </div>
                </div>

                {row.reason && (
                  <p className="text-[11px] text-slate-600 leading-snug break-words">{row.reason}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                  <span className="truncate">
                    {row.actorName}
                    {row.referenceCode ? ` · ${row.referenceCode}` : ''}
                    {canViewCost && typeof row.totalValue === 'number'
                      ? ` · ${currency} ${Math.abs(row.totalValue).toFixed(2)}`
                      : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums shrink-0">
                    {row.syncState === 'synced' ? (
                      <Cloud className="w-3 h-3 text-emerald-700" aria-label="Synced to cloud" />
                    ) : (
                      <Clock className="w-3 h-3 text-amber-600" aria-label="Waiting to sync" />
                    )}
                    <span>{formatShortTime(row.occurredAt)}</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={() => void handleLoadMore()}
          disabled={isLoadingMore}
          className="w-full py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
        >
          {isLoadingMore ? 'Loading older movements…' : 'Load older movements'}
        </button>
      )}
    </div>
  );
};
