import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  RefreshCw,
  Wrench,
  ChevronDown,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Download,
  Printer,
  Bookmark,
  Target,
  History,
  RotateCcw,
  Building2,
  X,
  Lock,
  AlertTriangle,
  BarChart3,
  LayoutDashboard,
  Trash2,
  CheckCircle2,
  TrendingDown,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { GlidingIndicator } from './common/MotionPrimitives';
import { isSuperAdminEmail } from '../data/initialData';
import { Product, Transaction } from '../types';
import {
  BiChartFilter,
  BiChartMetric,
  BiFocusTab,
  BiInspectorTarget,
  DateRange,
  TenderMixRow,
} from '../types/reporting';
import {
  calculateDateRange,
  formatShortDateRange,
  isTimestampInRange,
} from '../utils/dateRangeUtils';
import {
  buildExecutiveTrendSeries,
  calculateBranchBenchmarks,
  calculateBranchTargetScorecards,
  calculateCategoryProfitability,
  calculateExecutivePLSummary,
  calculateHourlyTradingRhythm,
  calculateMonthlyTargetPacing,
  calculateSkuProfitability,
  calculateTenderMix,
  computeTransactionFinancials,
  exportBiTableToCsv,
  getPeriodKey,
} from '../utils/biEngine';
import { GlobalTimeRangeSelector } from './reports/GlobalTimeRangeSelector';
import { ReportViewContainer } from './reports/ReportViewContainer';
import { ReportPrintData, ReportPrintModal } from './reports/ReportPrintModal';
import { ExecutiveTrendVisualizer } from './analytics/ExecutiveTrendVisualizer';
import {
  BranchPnlBarCard,
  CategoryAndHourlyBand,
  TenderMixDonutCard,
} from './analytics/BiOverviewCharts';
import { InlineMicroBarSvg, TargetPacingBulletSvg } from './charts/MicroCharts';
import { BiInspectorDrawer } from './analytics/BiInspectorDrawer';
import { BiTargetModal } from './analytics/BiTargetModal';
import { BiSavedViewModal } from './analytics/BiSavedViewModal';
import { useCloudTransactionArchive } from '../hooks/useCloudTransactionArchive';
import { CloudPaginationControls } from './reports/ReportDataDisplay';

interface AnalyticsViewProps {
  onNavigateToReports?: () => void;
  onNavigateToInventory?: () => void;
  onNavigateToRegister?: () => void;
}

type SkuSortField =
  | 'name'
  | 'netUnitsSold'
  | 'netRevenue'
  | 'cogsTotal'
  | 'grossProfit'
  | 'marginPct'
  | 'stockOnHand';
type CatSortField =
  | 'category'
  | 'unitsSold'
  | 'netRevenue'
  | 'cogsTotal'
  | 'grossProfit'
  | 'marginPct';
type TxSortField = 'timestamp' | 'receiptNumber' | 'netSales' | 'status';

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  onNavigateToInventory,
  onNavigateToRegister,
}) => {
  const {
    transactions,
    products,
    locations,
    currentLocation,
    currentBusiness,
    systemUsers,
    currentUser,
    superAdminAuditLogs,
    shiftHistory,
    analyticsRollups,
    analyticsTargets,
    analyticsSavedViews,
    canEditAnalyticsTargets,
    lockedAnalyticsLocationId,
    isBiSyncing,
    isBiDataLoading,
    biLastSyncedAt,
    biArchiveStats,
    refreshTenantBiData,
    syncAnalyticsRollups,
    compactBiArchivesNow,
    saveAnalyticsTarget,
    saveAnalyticsSavedView,
    deleteAnalyticsSavedView,
    openReturnsModal,
    setActiveReceipt,
    openBusinessSettings,
    canResetStore,
    showToast,
    isDemoSession,
    can,
  } = usePos();

  const canViewCost = can('viewCostPrice');
  const canProcessReturns = can('processRefunds');
  const currency = currentBusiness?.currency || currentLocation?.currency || 'KES';

  // Top-level mode: Executive BI Dashboard vs 15-Report Suite
  const [viewMode, setViewMode] = useState<'overview' | 'reports'>('overview');

  // Filter & Slice Controls
  const [selectedLocationId, setSelectedLocationId] = useState<string>(
    () => lockedAnalyticsLocationId || 'all'
  );
  const [targetPeriodKey, setTargetPeriodKey] = useState<string>(() => getPeriodKey());
  const [dateRange, setDateRange] = useState<DateRange>(() => calculateDateRange('last_30d'));
  const [focusTab, setFocusTab] = useState<BiFocusTab>('sku_margin');
  const [chartMetric, setChartMetric] = useState<BiChartMetric>('net_sales');
  const [searchQuery, setSearchQuery] = useState('');
  const [biChartFilter, setBiChartFilter] = useState<BiChartFilter>(null);
  const [activeSavedViewId, setActiveSavedViewId] = useState<string | null>(null);

  useEffect(() => {
    if (lockedAnalyticsLocationId && selectedLocationId !== lockedAnalyticsLocationId) {
      setSelectedLocationId(lockedAnalyticsLocationId);
      setActiveSavedViewId(null);
    }
  }, [lockedAnalyticsLocationId, selectedLocationId]);

  // Sorting state per ledger mode
  const [skuSort, setSkuSort] = useState<{ field: SkuSortField; dir: 'asc' | 'desc' }>({
    field: 'netRevenue',
    dir: 'desc',
  });
  const [catSort, setCatSort] = useState<{ field: CatSortField; dir: 'asc' | 'desc' }>({
    field: 'netRevenue',
    dir: 'desc',
  });
  const [txSort, setTxSort] = useState<{ field: TxSortField; dir: 'asc' | 'desc' }>({
    field: 'timestamp',
    dir: 'desc',
  });

  // Menus, Drawers, Modals
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [inspectorTarget, setInspectorTarget] = useState<BiInspectorTarget>(null);
  const [isTargetModalOpen, setIsTargetModalOpen] = useState(false);
  const [targetModalLocationId, setTargetModalLocationId] = useState<string>('all');
  const [isSaveViewModalOpen, setIsSaveViewModalOpen] = useState(false);
  const [printData, setPrintData] = useState<ReportPrintData | null>(null);

  const openTargetModalForLocation = (locId?: string) => {
    if (!canEditAnalyticsTargets) return;
    setTargetModalLocationId(locId || selectedLocationId || 'all');
    setIsTargetModalOpen(true);
  };

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  // Keyboard shortcuts (`/` focuses search, `Escape` closes menus)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === '/' && !isTyping && viewMode === 'overview') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setIsToolsMenuOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [viewMode]);

  // Load BI rollups, targets, and saved views on demand (15-min TTL cached)
  useEffect(() => {
    if (isDemoSession) return;
    refreshTenantBiData(false).catch(() => {});
  }, [isDemoSession, refreshTenantBiData]);

  // Cursor-paginated 5-year cloud archive for ledger & reports (> 7d) without inflating global state
  const archive = useCloudTransactionArchive({
    dateRange,
    selectedLocationId,
    initialPageSize: 50,
  });

  const cloudPagination = useMemo<CloudPaginationControls | undefined>(() => {
    if (!archive.isCloudArchiveMode) return undefined;
    return {
      enabled: true,
      pageNumber: archive.pageNumber,
      hasPrev: archive.hasPrev,
      hasNext: archive.hasNext,
      isLoading: archive.isLoading,
      error: archive.error,
      onPrev: archive.goPrev,
      onNext: archive.goNext,
      onFirst: archive.goFirst,
      onRetry: archive.retry,
    };
  }, [
    archive.isCloudArchiveMode,
    archive.pageNumber,
    archive.hasPrev,
    archive.hasNext,
    archive.isLoading,
    archive.error,
    archive.goPrev,
    archive.goNext,
    archive.goFirst,
    archive.retry,
  ]);

  const productMap = useMemo(() => {
    const m = new Map<string, Product>();
    products.forEach((p) => m.set(p.id, p));
    return m;
  }, [products]);

  // Hot-window transactions inside active slice
  const filteredTxs = useMemo(() => {
    return (transactions || []).filter((tx) => {
      if (selectedLocationId !== 'all' && tx.locationId !== selectedLocationId) return false;
      return isTimestampInRange(tx.timestamp, dateRange);
    });
  }, [transactions, selectedLocationId, dateRange]);

  const ledgerSourceTxs = archive.isCloudArchiveMode ? archive.items : filteredTxs;

  const inspectorTransactions = useMemo(() => {
    if (!archive.isCloudArchiveMode || archive.items.length === 0) return filteredTxs;
    const seen = new Set<string>();
    const merged: Transaction[] = [];
    for (const tx of archive.items) {
      if (!seen.has(tx.id)) {
        seen.add(tx.id);
        merged.push(tx);
      }
    }
    for (const tx of filteredTxs) {
      if (!seen.has(tx.id)) {
        seen.add(tx.id);
        merged.push(tx);
      }
    }
    return merged;
  }, [archive.isCloudArchiveMode, archive.items, filteredTxs]);

  // Deterministic Executive P&L Engine
  const summary = useMemo(
    () =>
      calculateExecutivePLSummary({
        dateRange,
        selectedLocationId,
        transactions: transactions || [],
        rollups: analyticsRollups || [],
        products: products || [],
        shifts: shiftHistory || [],
      }),
    [dateRange, selectedLocationId, transactions, analyticsRollups, products, shiftHistory]
  );

  const skuRows = useMemo(
    () =>
      calculateSkuProfitability({
        transactions: transactions || [],
        products: products || [],
        dateRange,
        selectedLocationId,
      }),
    [transactions, products, dateRange, selectedLocationId]
  );

  const categoryRows = useMemo(() => calculateCategoryProfitability(skuRows), [skuRows]);

  const branchBenchmarks = useMemo(
    () =>
      calculateBranchBenchmarks({
        locations: locations || [],
        transactions: transactions || [],
        rollups: analyticsRollups || [],
        products: products || [],
        shifts: shiftHistory || [],
        dateRange,
      }),
    [locations, transactions, analyticsRollups, products, shiftHistory, dateRange]
  );

  const tenderMix = useMemo(
    () =>
      calculateTenderMix({
        transactions: transactions || [],
        rollups: analyticsRollups || [],
        dateRange,
        selectedLocationId,
      }),
    [transactions, analyticsRollups, dateRange, selectedLocationId]
  );

  const trendSeries = useMemo(
    () =>
      buildExecutiveTrendSeries({
        dateRange,
        selectedLocationId,
        transactions: transactions || [],
        rollups: analyticsRollups || [],
        products: products || [],
      }),
    [dateRange, selectedLocationId, transactions, analyticsRollups, products]
  );

  const hourlyRhythm = useMemo(
    () =>
      calculateHourlyTradingRhythm({
        transactions: transactions || [],
        products: products || [],
        dateRange,
        selectedLocationId,
      }),
    [transactions, products, dateRange, selectedLocationId]
  );

  // True calendar Month-to-Date target pacing & daily run-rate for active branch scope
  const targetPacing = useMemo(
    () =>
      calculateMonthlyTargetPacing({
        periodKey: targetPeriodKey,
        selectedLocationId,
        targets: analyticsTargets,
        transactions: transactions || [],
        rollups: analyticsRollups || [],
        products: products || [],
        shifts: shiftHistory || [],
        allowStoreFallback: selectedLocationId !== 'all',
      }),
    [
      targetPeriodKey,
      selectedLocationId,
      analyticsTargets,
      transactions,
      analyticsRollups,
      products,
      shiftHistory,
    ]
  );

  const branchTargetScorecards = useMemo(() => {
    if (selectedLocationId !== 'all' || (locations || []).length <= 1) return [];
    return calculateBranchTargetScorecards({
      periodKey: targetPeriodKey,
      locations: locations || [],
      targets: analyticsTargets,
      transactions: transactions || [],
      rollups: analyticsRollups || [],
      products: products || [],
      shifts: shiftHistory || [],
    });
  }, [
    selectedLocationId,
    locations,
    targetPeriodKey,
    analyticsTargets,
    transactions,
    analyticsRollups,
    products,
    shiftHistory,
  ]);

  // Search + Chart Cross-Filter + Sort for each ledger tab
  const q = searchQuery.trim().toLowerCase();

  const sortedSkuRows = useMemo(() => {
    let filtered = skuRows;
    if (biChartFilter?.type === 'category') {
      filtered = filtered.filter((r) => r.category === biChartFilter.value);
    }
    if (q) {
      filtered = filtered.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          r.sku.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q)
      );
    }

    return [...filtered].sort((a, b) => {
      const dir = skuSort.dir === 'asc' ? 1 : -1;
      if (skuSort.field === 'name') return a.name.localeCompare(b.name) * dir;
      return ((a[skuSort.field] || 0) - (b[skuSort.field] || 0)) * dir;
    });
  }, [skuRows, q, skuSort, biChartFilter]);

  const sortedCategoryRows = useMemo(() => {
    let filtered = categoryRows;
    if (biChartFilter?.type === 'category') {
      filtered = filtered.filter((r) => r.category === biChartFilter.value);
    }
    if (q) {
      filtered = filtered.filter((r) => r.category.toLowerCase().includes(q));
    }

    return [...filtered].sort((a, b) => {
      const dir = catSort.dir === 'asc' ? 1 : -1;
      if (catSort.field === 'category') return a.category.localeCompare(b.category) * dir;
      return ((a[catSort.field] || 0) - (b[catSort.field] || 0)) * dir;
    });
  }, [categoryRows, q, catSort, biChartFilter]);

  const sortedTxs = useMemo(() => {
    let filtered = ledgerSourceTxs;
    if (biChartFilter?.type === 'tender') {
      const targetTender = biChartFilter.value;
      filtered = filtered.filter(
        (tx) =>
          tx.paymentMethod === targetTender ||
          (tx.paymentMethod === 'split' &&
            tx.paymentDetails?.splitBreakdown?.some((b) => b.method === targetTender))
      );
    } else if (biChartFilter?.type === 'category') {
      const targetCat = biChartFilter.value;
      filtered = filtered.filter((tx) =>
        tx.items.some(
          (it) => (productMap.get(it.productId)?.category || 'Uncategorized') === targetCat
        )
      );
    } else if (biChartFilter?.type === 'hour') {
      const targetHour = Number(biChartFilter.value);
      filtered = filtered.filter((tx) => new Date(tx.timestamp).getHours() === targetHour);
    }

    if (q) {
      filtered = filtered.filter(
        (tx) =>
          tx.receiptNumber.toLowerCase().includes(q) ||
          tx.cashierName.toLowerCase().includes(q) ||
          tx.locationName.toLowerCase().includes(q) ||
          tx.items.some((it) => it.productName.toLowerCase().includes(q))
      );
    }

    return [...filtered].sort((a, b) => {
      const dir = txSort.dir === 'asc' ? 1 : -1;
      if (txSort.field === 'receiptNumber') return a.receiptNumber.localeCompare(b.receiptNumber) * dir;
      if (txSort.field === 'status') return a.status.localeCompare(b.status) * dir;
      if (txSort.field === 'netSales') {
        const finA = computeTransactionFinancials(a, productMap).netSales;
        const finB = computeTransactionFinancials(b, productMap).netSales;
        return (finA - finB) * dir;
      }
      return (new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()) * dir;
    });
  }, [ledgerSourceTxs, q, txSort, productMap, biChartFilter]);

  const fmtMoney = (n: number) =>
    `${currency} ${n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const fmtDelta = (val: number | null, suffix = '%') => {
    if (val === null || isNaN(val)) return 'No prior baseline';
    const sign = val > 0 ? '+' : '';
    return `${sign}${val.toFixed(1)}${suffix} vs prior`;
  };

  const selectedLocationName =
    selectedLocationId === 'all'
      ? 'All Branches'
      : locations.find((l) => l.id === selectedLocationId)?.name || 'Branch';

  const lastSyncDisplay = biLastSyncedAt
    ? `Synced ${new Date(biLastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : isDemoSession
    ? 'Sandbox preview'
    : 'Live cache';

  const handleApplySavedView = (viewId: string) => {
    const view = analyticsSavedViews.find((v) => v.id === viewId);
    if (!view) return;
    setActiveSavedViewId(view.id);
    setSelectedLocationId(lockedAnalyticsLocationId || view.locationId || 'all');
    setDateRange(calculateDateRange(view.preset, view.customStartIso, view.customEndIso));
    setFocusTab(view.focusTab);
    setChartMetric(
      !canViewCost && (view.chartMetric === 'gross_profit' || view.chartMetric === 'margin_pct')
        ? 'net_sales'
        : view.chartMetric
    );
    showToast(`Applied view "${view.name}"`, 'info');
  };

  const handleResetFilters = () => {
    setSelectedLocationId(lockedAnalyticsLocationId || 'all');
    setDateRange(calculateDateRange('last_30d'));
    setSearchQuery('');
    setBiChartFilter(null);
    setActiveSavedViewId(null);
  };

  const handleToggleTenderFilter = (method: TenderMixRow['method'], label: string) => {
    setBiChartFilter((prev) => {
      if (prev?.type === 'tender' && prev.value === method) return null;
      return { type: 'tender', value: method, label };
    });
    setFocusTab('ledger');
  };

  const handleToggleCategoryFilter = (category: string) => {
    setBiChartFilter((prev) => {
      if (prev?.type === 'category' && prev.value === category) return null;
      return { type: 'category', value: category, label: category };
    });
  };

  const handleToggleHourFilter = (hour: number, label: string) => {
    const val = String(hour);
    setBiChartFilter((prev) => {
      if (prev?.type === 'hour' && prev.value === val) return null;
      return { type: 'hour', value: val, label: label || `${String(hour).padStart(2, '0')}:00` };
    });
    setFocusTab('ledger');
  };

  const handleExportCsv = () => {
    setIsToolsMenuOpen(false);
    exportBiTableToCsv({
      mode: focusTab,
      skuRows: sortedSkuRows,
      categoryRows: sortedCategoryRows,
      transactions: sortedTxs,
      productMap,
      includeCostPrice: canViewCost,
      currency,
    });
    showToast('Exported BI table CSV.', 'success');
  };

  const handleOpenPrintSummary = () => {
    setIsToolsMenuOpen(false);
    const activeLoc =
      locations.find((l) => l.id === selectedLocationId) || currentLocation;

    const headers =
      focusTab === 'sku_margin'
        ? [
            'SKU',
            'Product',
            'Units',
            'Net Revenue',
            ...(canViewCost ? ['COGS', 'Gross Profit', 'Margin %'] : []),
          ]
        : focusTab === 'category_pl'
        ? [
            'Category',
            'SKUs',
            'Units',
            'Net Revenue',
            ...(canViewCost ? ['COGS', 'Gross Profit', 'Margin %'] : []),
          ]
        : ['Receipt #', 'Cashier', 'Branch', 'Tender', 'Net Total'];

    const rows =
      focusTab === 'sku_margin'
        ? sortedSkuRows.slice(0, 60).map((r) => [
            r.sku,
            r.name,
            r.netUnitsSold,
            fmtMoney(r.netRevenue),
            ...(canViewCost
              ? [fmtMoney(r.cogsTotal), fmtMoney(r.grossProfit), `${r.marginPct.toFixed(1)}%`]
              : []),
          ])
        : focusTab === 'category_pl'
        ? sortedCategoryRows.map((r) => [
            r.category,
            r.skuCount,
            r.unitsSold,
            fmtMoney(r.netRevenue),
            ...(canViewCost
              ? [fmtMoney(r.cogsTotal), fmtMoney(r.grossProfit), `${r.marginPct.toFixed(1)}%`]
              : []),
          ])
        : sortedTxs.slice(0, 60).map((tx) => {
            const fin = computeTransactionFinancials(tx, productMap);
            return [
              tx.receiptNumber,
              tx.cashierName,
              tx.locationName,
              tx.paymentMethod.toUpperCase(),
              fmtMoney(fin.netSales),
            ];
          });

    setPrintData({
      meta: {
        id: 'profit_margin',
        title: 'Executive P&L & Margin Statement',
        category: 'phase1',
        description: `${selectedLocationName} · ${dateRange.label}`,
        phaseLabel: 'Executive BI',
      },
      dateRange,
      business: currentBusiness,
      location: activeLoc,
      generatedBy: currentUser?.email || 'Store Manager',
      summaryCards: [
        { label: 'Net Revenue', value: fmtMoney(summary.netRevenue), sub: `${summary.ordersCount} orders` },
        {
          label: 'COGS',
          value: canViewCost ? fmtMoney(summary.cogsTotal) : 'Restricted',
          sub: `${summary.costCoveragePct.toFixed(0)}% costed`,
        },
        {
          label: 'Gross Profit',
          value: canViewCost ? fmtMoney(summary.grossProfit) : 'Restricted',
          sub: canViewCost ? `${summary.grossMarginPct.toFixed(1)}% margin` : undefined,
        },
        {
          label: 'Net Operating Profit',
          value: canViewCost ? fmtMoney(summary.netOperatingProfit) : 'Restricted',
          sub: `After ${fmtMoney(summary.operatingExpenses)} shift expenses`,
        },
      ],
      tableHeaders: headers,
      tableRows: rows,
      footerNotes: [
        `Tax Collected (${currentBusiness?.taxSettings?.taxLabel || 'VAT'}): ${fmtMoney(summary.taxTotal)}`,
        `Discounts Granted: ${fmtMoney(summary.discountsTotal)} · Refunds: ${fmtMoney(summary.refundsTotal)}`,
      ],
    });
  };

  const toggleSkuSort = (field: SkuSortField) => {
    setSkuSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { field, dir: field === 'name' ? 'asc' : 'desc' }
    );
  };

  const toggleCatSort = (field: CatSortField) => {
    setCatSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { field, dir: field === 'category' ? 'asc' : 'desc' }
    );
  };

  const toggleTxSort = (field: TxSortField) => {
    setTxSort((prev) =>
      prev.field === field
        ? { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { field, dir: 'desc' }
    );
  };

  const renderSortIcon = (active: boolean, dir: 'asc' | 'desc') => {
    if (!active) return <ArrowUpDown className="w-3 h-3 text-slate-400 shrink-0" />;
    return dir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600 shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600 shrink-0" />
    );
  };

  const isFiltered =
    selectedLocationId !== (lockedAnalyticsLocationId || 'all') ||
    dateRange.preset !== 'last_30d' ||
    searchQuery.trim().length > 0 ||
    Boolean(biChartFilter);

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-100 overflow-hidden">
      {/* ====================================================================
          Sticky Single-Line Top Bar (Mirrors InventoryView Header Discipline)
         ==================================================================== */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-tight truncate">
            Business Intelligence &amp; Analytics
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums flex items-center gap-2 flex-wrap">
            <span>{summary.ordersCount.toLocaleString()} orders</span>
            <span aria-hidden="true">·</span>
            <span>{skuRows.length} active SKUs</span>
            <span aria-hidden="true">·</span>
            <span>{lastSyncDisplay}</span>
            {!isDemoSession && biArchiveStats.archivedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{biArchiveStats.archivedCount}d R2 archive</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono">{currency}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Cloud Rollup Sync Icon Button */}
          <button
            type="button"
            onClick={() => {
              syncAnalyticsRollups(false);
              refreshTenantBiData(true).catch(() => {});
            }}
            disabled={isBiSyncing || isBiDataLoading}
            title="Sync 30d live rollups &amp; load R2 historical archives"
            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isBiSyncing || isBiDataLoading ? 'animate-spin text-blue-600' : ''}`} />
          </button>

          {/* Grouped Tools Dropdown */}
          <div className="relative" ref={toolsMenuRef}>
            <button
              type="button"
              onClick={() => setIsToolsMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wrench className="w-3.5 h-3.5 text-slate-500" />
              <span>Tools</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {isToolsMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-60 bg-white rounded-xl border border-slate-200 shadow-xl py-1.5 z-30">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Export Active Table CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenPrintSummary}
                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-500" />
                  <span>Print P&amp;L Statement (A4)</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    setIsToolsMenuOpen(false);
                    setIsSaveViewModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <Bookmark className="w-3.5 h-3.5 text-slate-500" />
                  <span>Save Current BI View</span>
                </button>
                {canEditAnalyticsTargets && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      openTargetModalForLocation();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Target className="w-3.5 h-3.5 text-slate-500" />
                    <span>Set Monthly Goals &amp; Floor</span>
                  </button>
                )}
                {!isDemoSession && (
                  <>
                    <button
                      type="button"
                      disabled={isBiDataLoading}
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        refreshTenantBiData(true).catch(() => {});
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                    >
                      <History className="w-3.5 h-3.5 text-slate-500" />
                      <span>
                        {isBiDataLoading
                          ? 'Refreshing 5-year rollups...'
                          : 'Refresh 5-Year Rollups'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isBiSyncing}
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        void compactBiArchivesNow();
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                      <span>Compact &amp; Archive &gt;30d BI to R2</span>
                    </button>
                  </>
                )}
                {canResetStore(currentBusiness?.id || '').allowed && (
                  <>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        openBusinessSettings('reset');
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                      <span>Clean Zero Store Reset</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Primary Action Toggle: Executive BI vs 15-Report Suite */}
          <button
            type="button"
            id="analytics-suite-toggle-btn"
            onClick={() =>
              setViewMode((prev) => (prev === 'overview' ? 'reports' : 'overview'))
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {viewMode === 'overview' ? (
              <>
                <BarChart3 className="w-4 h-4" />
                <span>Reporting Suite (15)</span>
              </>
            ) : (
              <>
                <LayoutDashboard className="w-4 h-4" />
                <span>BI Overview</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* ====================================================================
          Main Scrollable Canvas
         ==================================================================== */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 pb-24 lg:pb-8">
        {/* Shared Top Scope & Date Range Filter Bar (Overview Charts/KPIs + Reports Suite) */}
        <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Branch Selector */}
            <div
              className={`min-h-[40px] inline-flex items-center gap-1.5 border rounded-lg px-2.5 py-1.5 transition ${
                lockedAnalyticsLocationId
                  ? 'bg-slate-50 border-slate-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              {lockedAnalyticsLocationId ? (
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <select
                aria-label="Filter by branch"
                value={selectedLocationId}
                disabled={Boolean(lockedAnalyticsLocationId)}
                onChange={(e) => {
                  if (lockedAnalyticsLocationId) return;
                  setSelectedLocationId(e.target.value);
                  setActiveSavedViewId(null);
                }}
                className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none cursor-pointer disabled:cursor-default disabled:text-slate-600"
              >
                {!lockedAnalyticsLocationId && (
                  <option value="all">All Locations ({locations.length})</option>
                )}
                {(lockedAnalyticsLocationId
                  ? locations.filter((l) => l.id === lockedAnalyticsLocationId)
                  : locations
                ).map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 1-Tap Quick Timeframe Strip */}
            <div
              role="group"
              aria-label="Quick timeframe presets"
              className="hidden md:inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-50"
            >
              {(
                [
                  { preset: 'today', label: 'Today' },
                  { preset: 'last_7d', label: '7D' },
                  { preset: 'last_30d', label: '30D' },
                  { preset: 'last_90d', label: '90D' },
                  { preset: 'last_5y', label: '5Y' },
                  { preset: 'all', label: 'All' },
                ] as const
              ).map((item) => {
                const active = dateRange.preset === item.preset;
                return (
                  <button
                    key={item.preset}
                    type="button"
                    onClick={() => {
                      setDateRange(calculateDateRange(item.preset));
                      setActiveSavedViewId(null);
                    }}
                    className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-slate-900 border border-slate-200 font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Full Date Range Dropdown & Custom Start/End Picker */}
            <GlobalTimeRangeSelector
              currentRange={dateRange}
              onChange={(r) => {
                setDateRange(r);
                setActiveSavedViewId(null);
              }}
            />

            {isFiltered && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
            <span className="hidden sm:inline">{formatShortDateRange(dateRange)}</span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>{summary.ordersCount.toLocaleString()} orders in scope</span>
          </div>
        </div>

        {viewMode === 'reports' ? (
          <ReportViewContainer
            transactions={archive.isCloudArchiveMode ? archive.items : transactions}
            products={products}
            locations={locations}
            cashiers={systemUsers}
            currentBusiness={currentBusiness}
            currentLocation={currentLocation}
            currentUserEmail={
              !currentUser?.email || isSuperAdminEmail(currentUser.email)
                ? 'support@sokopos.co.ke'
                : currentUser.email
            }
            auditLogs={superAdminAuditLogs}
            dateRange={dateRange}
            selectedLocationId={selectedLocationId}
            cloudPagination={cloudPagination}
            cloudPageSize={archive.pageSize}
            onCloudPageSizeChange={archive.setPageSize}
            onExportFullRangeCsv={archive.exportFullRangeCsv}
            onCancelFullRangeExport={archive.cancelFullRangeExport}
            isExportingFullRange={archive.isExporting}
            exportProgressCount={archive.exportProgressCount}
          />
        ) : (
          <>
            {/* ----------------------------------------------------------------
                1. Saved Views Strip
               ---------------------------------------------------------------- */}
            <div className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                <span className="text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0">
                  Saved Views:
                </span>
                {analyticsSavedViews.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setIsSaveViewModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-dashed border-slate-300 text-xs text-slate-600 hover:border-blue-400 hover:text-blue-600 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Bookmark className="w-3 h-3" />
                    <span>Save current filter view</span>
                  </button>
                ) : (
                  analyticsSavedViews.map((v) => {
                    const active = activeSavedViewId === v.id;
                    return (
                      <div
                        key={v.id}
                        className={`inline-flex items-center rounded-lg border text-xs transition shrink-0 ${
                          active
                            ? 'bg-blue-50 border-blue-200 text-blue-700 font-semibold'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleApplySavedView(v.id)}
                          className="px-2.5 py-1 cursor-pointer whitespace-nowrap"
                        >
                          {v.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (activeSavedViewId === v.id) setActiveSavedViewId(null);
                            deleteAnalyticsSavedView(v.id);
                          }}
                          title="Delete saved view"
                          className="pr-2 pl-0.5 py-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsSaveViewModalOpen(true)}
                className="text-xs font-medium text-slate-600 hover:text-blue-600 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                + Save View
              </button>
            </div>

            {/* ----------------------------------------------------------------
                1b. Branch Monthly Target & Daily Run-Rate Scorecard
               ---------------------------------------------------------------- */}
            <section
              aria-label="Branch Monthly Targets and Daily Run-Rate"
              className="bg-white rounded-xl border border-slate-200 overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-blue-600 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Branch Target &amp; Run-Rate Scorecard
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span>{selectedLocationName}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {targetPacing.isStoreFallback
                        ? 'Using store-wide monthly target'
                        : canEditAnalyticsTargets
                        ? 'Owner editable'
                        : 'Assigned branch read-only view'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Day {targetPacing.daysElapsed}/{targetPacing.daysInMonth}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="month"
                    aria-label="Target Month"
                    value={targetPeriodKey}
                    onChange={(e) => {
                      if (e.target.value) setTargetPeriodKey(e.target.value);
                    }}
                    className="min-h-[36px] px-2.5 py-1 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {canEditAnalyticsTargets && (
                    <button
                      type="button"
                      onClick={() => openTargetModalForLocation()}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Target className="w-3.5 h-3.5 text-blue-600" />
                      <span>
                        {targetPacing.hasRevenueTarget && !targetPacing.isStoreFallback
                          ? 'Edit Target'
                          : 'Set Target'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {!targetPacing.target || !targetPacing.hasRevenueTarget ? (
                <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      No monthly goal configured for {selectedLocationName} ({targetPeriodKey})
                    </p>
                    <p className="text-xs text-slate-500 mt-1 max-w-xl">
                      {canEditAnalyticsTargets
                        ? 'Set a monthly net revenue target, gross margin floor, and discount ceiling to unlock daily run-rate guidance and live register warnings.'
                        : 'Monthly branch goals are configured by the store owner. Once set, your required daily run-rate and margin health will appear here.'}
                    </p>
                  </div>
                  {canEditAnalyticsTargets && (
                    <button
                      type="button"
                      onClick={() => openTargetModalForLocation()}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
                    >
                      <Target className="w-3.5 h-3.5" />
                      <span>Set {targetPeriodKey} Target</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                    {/* Column 1: Monthly Revenue & Required Daily Run-Rate */}
                    <div className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-500">
                          Monthly Revenue &amp; Daily Run-Rate
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            targetPacing.revenueStatus === 'achieved' ||
                            targetPacing.revenueStatus === 'on_track'
                              ? 'text-emerald-700'
                              : targetPacing.revenueStatus === 'watch'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {targetPacing.revenueStatus === 'achieved' ||
                          targetPacing.revenueStatus === 'on_track' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : targetPacing.revenueStatus === 'watch' ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            {targetPacing.revenueStatus === 'achieved'
                              ? 'Goal Achieved'
                              : targetPacing.revenueStatus === 'on_track'
                              ? 'On Pace'
                              : targetPacing.revenueStatus === 'watch'
                              ? 'Watch Pace'
                              : 'Behind Pace'}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-lg sm:text-xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                          {fmtMoney(targetPacing.mtdNetRevenue)}
                        </p>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          {targetPacing.revenuePct.toFixed(1)}% of {fmtMoney(targetPacing.target.revenueTarget)}
                        </span>
                      </div>

                      <div className="py-1">
                        <TargetPacingBulletSvg
                          actualPct={targetPacing.revenuePct}
                          expectedPct={targetPacing.isCurrentMonth ? targetPacing.expectedPacePct : undefined}
                          status={targetPacing.revenueStatus}
                          height={12}
                          ariaLabel={`MTD revenue ${targetPacing.revenuePct.toFixed(1)}% vs expected pace ${targetPacing.expectedPacePct.toFixed(1)}%`}
                        />
                      </div>

                      <div className="pt-0.5 text-xs text-slate-600 space-y-1 font-mono tabular-nums">
                        <p className="font-semibold text-slate-900">
                          {targetPacing.revenueRemaining <= 0
                            ? `Surplus +${fmtMoney(
                                Math.max(
                                  0,
                                  targetPacing.mtdNetRevenue - targetPacing.target.revenueTarget
                                )
                              )} above goal`
                            : targetPacing.isPastMonth
                            ? `Shortfall ${fmtMoney(targetPacing.revenueRemaining)} at month close`
                            : `Need ${fmtMoney(targetPacing.requiredDailyRunRate)}/day for ${
                                targetPacing.daysRemaining
                              } remaining day${targetPacing.daysRemaining === 1 ? '' : 's'}`}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Avg {fmtMoney(targetPacing.actualDailyAvg)}/day
                          {targetPacing.isCurrentMonth && (
                            <>
                              {' '}· Today {fmtMoney(targetPacing.todayNetRevenue)} · Est. close{' '}
                              {fmtMoney(targetPacing.projectedMonthEnd)}
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Column 2: Gross Margin Floor */}
                    <div className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-500">
                          Gross Margin Floor
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            !canViewCost || targetPacing.marginStatus === 'unset'
                              ? 'text-slate-500'
                              : targetPacing.marginStatus === 'on_track'
                              ? 'text-emerald-700'
                              : targetPacing.marginStatus === 'watch'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {canViewCost && targetPacing.marginStatus !== 'unset' && (
                            targetPacing.marginStatus === 'on_track' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )
                          )}
                          <span>
                            {!canViewCost
                              ? 'Restricted'
                              : targetPacing.marginStatus === 'unset'
                              ? 'No Floor Set'
                              : targetPacing.marginStatus === 'on_track'
                              ? 'Above Floor'
                              : targetPacing.marginStatus === 'watch'
                              ? 'Below Floor'
                              : 'Margin Alert'}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-lg sm:text-xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                          {canViewCost ? `${targetPacing.mtdGrossMarginPct.toFixed(1)}%` : '••••'}
                        </p>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          Floor {targetPacing.target.grossMarginTargetPct.toFixed(1)}%
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 font-mono tabular-nums space-y-1">
                        {canViewCost ? (
                          <>
                            <p>
                              MTD Gross Profit {fmtMoney(targetPacing.mtdGrossProfit)} ·{' '}
                              {targetPacing.mtdGrossMarginPct -
                                targetPacing.target.grossMarginTargetPct >=
                              0
                                ? `+${(
                                    targetPacing.mtdGrossMarginPct -
                                    targetPacing.target.grossMarginTargetPct
                                  ).toFixed(1)} pts`
                                : `${(
                                    targetPacing.mtdGrossMarginPct -
                                    targetPacing.target.grossMarginTargetPct
                                  ).toFixed(1)} pts`}
                            </p>
                            {targetPacing.mtdNetRevenue > 0 &&
                              targetPacing.mtdCostCoveragePct < 50 && (
                                <p className="text-[11px] text-amber-700">
                                  Cost verified on only {targetPacing.mtdCostCoveragePct.toFixed(0)}% of MTD sales
                                </p>
                              )}
                          </>
                        ) : (
                          <p className="text-[11px] text-slate-500">
                            Margin visibility restricted by role permission
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Column 3: Discount Ceiling & Leakage */}
                    <div className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-500">
                          Discount Ceiling &amp; Leakage
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            targetPacing.discountStatus === 'unset'
                              ? 'text-slate-500'
                              : targetPacing.discountStatus === 'healthy'
                              ? 'text-emerald-700'
                              : targetPacing.discountStatus === 'watch'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {targetPacing.discountStatus === 'healthy' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : targetPacing.discountStatus === 'watch' ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : targetPacing.discountStatus === 'breached' ? (
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          ) : null}
                          <span>
                            {targetPacing.discountStatus === 'unset'
                              ? 'No Ceiling Set'
                              : targetPacing.discountStatus === 'healthy'
                              ? 'Within Ceiling'
                              : targetPacing.discountStatus === 'watch'
                              ? 'Near Ceiling'
                              : 'Ceiling Exceeded'}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-lg sm:text-xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                          {targetPacing.discountLeakagePct.toFixed(2)}%
                        </p>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          Max {targetPacing.target.maxDiscountPct.toFixed(1)}%
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 font-mono tabular-nums space-y-1">
                        <p>
                          Discounts {fmtMoney(targetPacing.mtdDiscountsTotal)} on{' '}
                          {fmtMoney(targetPacing.mtdGrossSales)} gross
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {targetPacing.discountBreached
                            ? 'Register warnings active for branch discounts'
                            : 'Monitored live during checkout discounts'}
                        </p>
                      </div>
                    </div>
                  </div>
              )}

                  {/* Multi-Branch Target Leaderboard (Owner view when viewing All Locations) */}
                  {branchTargetScorecards.length > 0 && (
                    <div className="border-t border-slate-200 overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                            <th className="py-2.5 px-4">Branch</th>
                            <th className="py-2.5 px-3 text-right">Monthly Goal</th>
                            <th className="py-2.5 px-3 text-right">MTD Achieved</th>
                            <th className="py-2.5 px-3 text-right">Required / Day</th>
                            {canViewCost && <th className="py-2.5 px-3 text-right">Gross Margin</th>}
                            <th className="py-2.5 px-3 text-right">Discount Rate</th>
                            {canEditAnalyticsTargets && (
                              <th className="py-2.5 px-4 text-right">Target</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {branchTargetScorecards.map((row) => (
                            <tr
                              key={row.locationId}
                              onClick={() => {
                                if (!lockedAnalyticsLocationId) {
                                  setSelectedLocationId(row.locationId);
                                  setActiveSavedViewId(null);
                                }
                              }}
                              className="hover:bg-slate-50 transition cursor-pointer"
                            >
                              <td className="py-2.5 px-4 font-semibold text-slate-900">
                                {row.locationName}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                                {row.hasExplicitTarget && row.target
                                  ? fmtMoney(row.target.revenueTarget)
                                  : 'Unset'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <div className="flex flex-col items-end gap-1">
                                  <div>
                                    <span className="font-semibold text-slate-900">
                                      {fmtMoney(row.pacing.mtdNetRevenue)}
                                    </span>
                                    {row.hasExplicitTarget && (
                                      <span
                                        className={`ml-1.5 text-[11px] ${
                                          row.pacing.revenueStatus === 'achieved' ||
                                          row.pacing.revenueStatus === 'on_track'
                                            ? 'text-emerald-700'
                                            : row.pacing.revenueStatus === 'watch'
                                            ? 'text-amber-700'
                                            : 'text-rose-700'
                                        }`}
                                      >
                                        ({row.pacing.revenuePct.toFixed(0)}%)
                                      </span>
                                    )}
                                  </div>
                                  {row.hasExplicitTarget && (
                                    <div className="w-24">
                                      <TargetPacingBulletSvg
                                        actualPct={row.pacing.revenuePct}
                                        expectedPct={
                                          row.pacing.isCurrentMonth
                                            ? row.pacing.expectedPacePct
                                            : undefined
                                        }
                                        status={row.pacing.revenueStatus}
                                        height={8}
                                      />
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                                {!row.hasExplicitTarget
                                  ? '—'
                                  : row.pacing.revenueRemaining <= 0
                                  ? 'Goal Met'
                                  : `${fmtMoney(row.pacing.requiredDailyRunRate)}/d`}
                              </td>
                              {canViewCost && (
                                <td
                                  className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                                    row.pacing.marginStatus === 'behind'
                                      ? 'text-rose-700 font-semibold'
                                      : row.pacing.marginStatus === 'watch'
                                      ? 'text-amber-700 font-semibold'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {row.pacing.mtdGrossMarginPct.toFixed(1)}%
                                </td>
                              )}
                              <td
                                className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                                  row.pacing.discountBreached
                                    ? 'text-rose-700 font-semibold'
                                    : row.pacing.discountStatus === 'watch'
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-slate-700'
                                }`}
                              >
                                {row.pacing.discountLeakagePct.toFixed(2)}%
                              </td>
                              {canEditAnalyticsTargets && (
                                <td
                                  className="py-2.5 px-4 text-right"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => openTargetModalForLocation(row.locationId)}
                                    className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
                                  >
                                    {row.hasExplicitTarget ? 'Edit' : 'Set Target'}
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
            </section>

            {/* ----------------------------------------------------------------
                2. Executive P&L 4-Column Hairline Grid (Single Elevation)
               ---------------------------------------------------------------- */}
            <section
              aria-label="Executive P&L Summary"
              className="bg-white rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden"
            >
              {/* Net Revenue */}
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">Net Revenue</span>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-medium ${
                      summary.netRevenueDeltaPct === null
                        ? 'text-slate-400'
                        : summary.netRevenueDeltaPct >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {fmtDelta(summary.netRevenueDeltaPct)}
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5 tracking-tight">
                  {fmtMoney(summary.netRevenue)}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-2">
                  Gross {fmtMoney(summary.grossSales)} · Disc -{fmtMoney(summary.discountsTotal)}
                </p>
              </div>

              {/* Gross Profit & COGS */}
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">Gross Profit &amp; Margin</span>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-medium ${
                      !canViewCost || summary.marginDeltaPts === null
                        ? 'text-slate-400'
                        : summary.marginDeltaPts >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {canViewCost
                      ? summary.marginDeltaPts !== null
                        ? `${summary.marginDeltaPts >= 0 ? '+' : ''}${summary.marginDeltaPts.toFixed(1)} pts`
                        : `${summary.grossMarginPct.toFixed(1)}% margin`
                      : 'Restricted'}
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5 tracking-tight">
                  {canViewCost ? (
                    fmtMoney(summary.grossProfit)
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-slate-400 text-lg">
                      <Lock className="w-4 h-4" /> ••••
                    </span>
                  )}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-2">
                  {canViewCost
                    ? `COGS ${fmtMoney(summary.cogsTotal)} · ${summary.grossMarginPct.toFixed(1)}% GP`
                    : 'Cost visibility restricted by role'}
                </p>
              </div>

              {/* Net Operating Profit */}
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">Net Operating Profit</span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {canViewCost ? `${summary.netOperatingMarginPct.toFixed(1)}% op margin` : '—'}
                  </span>
                </div>
                <p
                  className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1.5 tracking-tight ${
                    !canViewCost
                      ? 'text-slate-400'
                      : summary.netOperatingProfit >= 0
                      ? 'text-slate-900'
                      : 'text-rose-700'
                  }`}
                >
                  {canViewCost ? fmtMoney(summary.netOperatingProfit) : '••••'}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-2">
                  Petty Cash -{fmtMoney(summary.operatingExpenses)} · Tax {fmtMoney(summary.taxTotal)}
                </p>
              </div>

              {/* Orders & Avg Basket */}
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">Orders &amp; Avg Basket</span>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-medium ${
                      summary.ordersDeltaPct === null
                        ? 'text-slate-400'
                        : summary.ordersDeltaPct >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {fmtDelta(summary.ordersDeltaPct)}
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5 tracking-tight">
                  {summary.ordersCount.toLocaleString()} orders
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-2">
                  Avg {fmtMoney(summary.avgBasket)} · {summary.refundedOrdersCount} returns
                </p>
              </div>
            </section>

            {/* ----------------------------------------------------------------
                3. Trajectory Chart + Tender Mix / Branch Benchmark Panels
               ---------------------------------------------------------------- */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8">
                <ExecutiveTrendVisualizer
                  data={trendSeries}
                  metric={chartMetric}
                  onMetricChange={setChartMetric}
                  currency={currency}
                  canViewCost={canViewCost}
                  usedRollupHistory={summary.usedRollupHistory}
                  dateLabel={
                    dateRange.preset === 'custom' || dateRange.preset === 'all'
                      ? dateRange.label
                      : `${dateRange.label} · ${formatShortDateRange(dateRange)}`
                  }
                  isLoading={isBiDataLoading}
                />
              </div>

              <div className="lg:col-span-4 space-y-5">
                <TenderMixDonutCard
                  tenderMix={tenderMix}
                  currency={currency}
                  activeFilter={biChartFilter}
                  onToggleTender={handleToggleTenderFilter}
                />

                <BranchPnlBarCard
                  branchBenchmarks={branchBenchmarks}
                  selectedLocationId={selectedLocationId}
                  lockedAnalyticsLocationId={lockedAnalyticsLocationId}
                  currency={currency}
                  canViewCost={canViewCost}
                  onToggleBranch={(locId) => {
                    if (lockedAnalyticsLocationId) return;
                    setSelectedLocationId((prev) => (prev === locId ? 'all' : locId));
                    setActiveSavedViewId(null);
                  }}
                />
              </div>
            </section>

            {/* ----------------------------------------------------------------
                3b. Category Profitability Matrix & Hourly Trading Rhythm
               ---------------------------------------------------------------- */}
            <CategoryAndHourlyBand
              categoryRows={categoryRows}
              hourlyRhythm={hourlyRhythm}
              currency={currency}
              canViewCost={canViewCost}
              activeFilter={biChartFilter}
              onToggleCategory={handleToggleCategoryFilter}
              onToggleHour={handleToggleHourFilter}
              isLoading={isBiDataLoading}
            />

            {/* ----------------------------------------------------------------
                4. Inventory-Aligned Filter Bar + Sortable Multi-Tab Ledger
               ---------------------------------------------------------------- */}
            <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              {/* Toolbar */}
              <div className="p-3 sm:p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {/* Segmented Focus Tabs */}
                <div className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-50 self-start overflow-x-auto max-w-full">
                  {(
                    [
                      { id: 'sku_margin', label: `SKU Profitability (${sortedSkuRows.length})` },
                      { id: 'category_pl', label: `Category P&L (${sortedCategoryRows.length})` },
                      {
                        id: 'ledger',
                        label: archive.isCloudArchiveMode
                          ? `Sales Ledger (Page ${archive.pageNumber})`
                          : `Sales Ledger (${sortedTxs.length})`,
                      },
                    ] as const
                  ).map((tab) => {
                    const active = focusTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFocusTab(tab.id)}
                        className={`relative px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'text-slate-900 font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {active && (
                          <GlidingIndicator
                            layoutId="analytics-focus-tab-pill"
                            className="absolute inset-0 rounded-md bg-white border border-slate-200 shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Search Input & Active Chart Filter */}
                <div className="flex flex-wrap items-center gap-2">
                  {biChartFilter && (
                    <div className="text-xs text-slate-700 flex items-center gap-2 pr-1">
                      <span>
                        Chart filter:{' '}
                        <strong className="font-semibold text-slate-900">
                          {biChartFilter.type === 'tender'
                            ? 'Tender'
                            : biChartFilter.type === 'category'
                            ? 'Category'
                            : 'Hour'}{' '}
                          = {biChartFilter.label}
                        </strong>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => setBiChartFilter(null)}
                        className="font-semibold text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                  <div className="relative flex-1 min-w-[220px] sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter SKU, category, receipt ( / )"
                      className="w-full min-h-[40px] pl-8 pr-8 py-1.5 text-base sm:text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label="Clear filter"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Cloud Archive Scope Notice when browsing > 7 days */}
              {archive.isCloudArchiveMode && (
                <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                  <span>
                    {focusTab === 'ledger'
                      ? `Paginated 5-year cloud ledger · Page ${archive.pageNumber} (${archive.items.length} receipts loaded). KPIs & charts above aggregate full 5-year daily rollups.`
                      : 'SKU & Category breakdown reflects the live 7-day hot window. Executive KPIs, charts & Sales Ledger cover the full 5-year archive.'}
                  </span>
                  {focusTab === 'ledger' && (
                    <button
                      type="button"
                      disabled={archive.isExporting}
                      onClick={() => archive.exportFullRangeCsv()}
                      className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:text-blue-900 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {archive.isExporting
                          ? `Exporting ${(archive.exportProgressCount ?? 0).toLocaleString()}...`
                          : 'Export Full Range CSV'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Cost Coverage Transparency Notice when uncosted revenue exists */}
              {canViewCost && summary.uncostedRevenue > 0 && summary.netRevenue > 0 && (
                <div className="px-4 py-2 border-b border-amber-200 bg-amber-50/70 flex items-center justify-between gap-3 text-xs text-amber-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span className="truncate">
                      Cost basis verified on{' '}
                      <strong className="font-mono tabular-nums">
                        {summary.costCoveragePct.toFixed(1)}%
                      </strong>{' '}
                      of net sales ({fmtMoney(summary.uncostedRevenue)} sold on SKUs missing buying prices).
                    </span>
                  </div>
                  {onNavigateToInventory && (
                    <button
                      type="button"
                      onClick={onNavigateToInventory}
                      className="font-semibold text-amber-900 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Update Buying Prices
                    </button>
                  )}
                </div>
              )}

              {/* Desktop Sticky-Header Sortable Tables */}
              <div className="hidden md:block max-h-[540px] overflow-auto">
                {focusTab === 'sku_margin' && (
                  <table className="w-full text-left text-xs text-slate-700 border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0] text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => toggleSkuSort('name')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>SKU &amp; Product</span>
                            {renderSortIcon(skuSort.field === 'name', skuSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleSkuSort('netUnitsSold')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Net Units</span>
                            {renderSortIcon(skuSort.field === 'netUnitsSold', skuSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleSkuSort('netRevenue')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Net Revenue</span>
                            {renderSortIcon(skuSort.field === 'netRevenue', skuSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleSkuSort('cogsTotal')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>COGS</span>
                            {renderSortIcon(skuSort.field === 'cogsTotal', skuSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleSkuSort('grossProfit')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Gross Profit</span>
                            {renderSortIcon(skuSort.field === 'grossProfit', skuSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleSkuSort('marginPct')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Margin %</span>
                            {renderSortIcon(skuSort.field === 'marginPct', skuSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => toggleSkuSort('stockOnHand')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Stock / Cover</span>
                            {renderSortIcon(skuSort.field === 'stockOnHand', skuSort.dir)}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sortedSkuRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center">
                            <p className="text-sm font-semibold text-slate-700">
                              No SKU sales recorded for this filter slice
                            </p>
                            <p className="text-xs text-slate-500 mt-1">
                              Adjust your date window, branch filter, or complete a checkout on the POS register.
                            </p>
                            {onNavigateToRegister && (
                              <button
                                type="button"
                                onClick={onNavigateToRegister}
                                className="mt-3 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition cursor-pointer"
                              >
                                Open POS Register
                              </button>
                            )}
                          </td>
                        </tr>
                      ) : (
                        sortedSkuRows.map((r) => (
                          <tr
                            key={r.productId}
                            onClick={() =>
                              setInspectorTarget({ type: 'sku', productId: r.productId })
                            }
                            className="hover:bg-slate-50 transition cursor-pointer"
                          >
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2">
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 truncate max-w-[240px]">
                                    {r.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                    {r.sku} · {r.category}
                                  </p>
                                </div>
                                {canViewCost && !r.hasCostData && (
                                  <span
                                    title="Missing buyingPrice in Inventory"
                                    className="text-amber-600 shrink-0"
                                  >
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                              {r.netUnitsSold}
                              {r.unitsRefunded > 0 && (
                                <span className="text-[10px] text-rose-600 block">
                                  -{r.unitsRefunded} ret
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {fmtMoney(r.netRevenue)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {canViewCost ? fmtMoney(r.cogsTotal) : '••••'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {canViewCost ? fmtMoney(r.grossProfit) : '••••'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                              {!canViewCost ? (
                                <span className="text-slate-400">Restricted</span>
                              ) : !r.hasCostData ? (
                                <span className="text-amber-700">Uncosted</span>
                              ) : (
                                <div className="inline-flex items-center justify-end gap-2">
                                  <InlineMicroBarSvg
                                    pct={Math.max(0, Math.min(100, r.marginPct))}
                                    tone={
                                      r.marginPct >= 25
                                        ? 'emerald'
                                        : r.marginPct >= 12
                                        ? 'amber'
                                        : 'rose'
                                    }
                                    width={40}
                                    height={5}
                                  />
                                  <span
                                    className={
                                      r.marginPct >= 25
                                        ? 'text-emerald-700'
                                        : r.marginPct >= 12
                                        ? 'text-amber-700'
                                        : 'text-rose-700'
                                    }
                                  >
                                    {r.marginPct.toFixed(1)}%
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                              {r.stockOnHand}{' '}
                              <span className="text-slate-400 text-[11px]">
                                {r.daysOfCover !== null ? `(${r.daysOfCover}d)` : ''}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}

                {focusTab === 'category_pl' && (
                  <table className="w-full text-left text-xs text-slate-700 border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0] text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => toggleCatSort('category')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Category</span>
                            {renderSortIcon(catSort.field === 'category', catSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">SKUs</th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleCatSort('unitsSold')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Units</span>
                            {renderSortIcon(catSort.field === 'unitsSold', catSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleCatSort('netRevenue')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Net Revenue</span>
                            {renderSortIcon(catSort.field === 'netRevenue', catSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleCatSort('cogsTotal')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>COGS</span>
                            {renderSortIcon(catSort.field === 'cogsTotal', catSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleCatSort('grossProfit')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Gross Profit</span>
                            {renderSortIcon(catSort.field === 'grossProfit', catSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => toggleCatSort('marginPct')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Margin %</span>
                            {renderSortIcon(catSort.field === 'marginPct', catSort.dir)}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sortedCategoryRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-slate-500">
                            No category P&amp;L activity recorded in this window.
                          </td>
                        </tr>
                      ) : (
                        sortedCategoryRows.map((c) => (
                          <tr
                            key={c.category}
                            onClick={() =>
                              setInspectorTarget({ type: 'category', category: c.category })
                            }
                            className="hover:bg-slate-50 transition cursor-pointer"
                          >
                            <td className="py-2.5 px-4 font-semibold text-slate-900">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate">{c.category}</span>
                                <span className="inline-flex items-center gap-1.5 shrink-0">
                                  <InlineMicroBarSvg
                                    pct={c.revenueSharePct}
                                    tone="blue"
                                    width={40}
                                    height={5}
                                  />
                                  <span className="text-[11px] font-mono font-normal text-slate-500 w-10 text-right tabular-nums">
                                    {c.revenueSharePct.toFixed(1)}%
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {c.skuCount}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {c.unitsSold}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {fmtMoney(c.netRevenue)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {canViewCost ? fmtMoney(c.cogsTotal) : '••••'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {canViewCost ? fmtMoney(c.grossProfit) : '••••'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                              {canViewCost ? `${c.marginPct.toFixed(1)}%` : 'Restricted'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}

                {focusTab === 'ledger' && (
                  <table className="w-full text-left text-xs text-slate-700 border-collapse">
                    <thead className="sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0] text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => toggleTxSort('receiptNumber')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Receipt #</span>
                            {renderSortIcon(txSort.field === 'receiptNumber', txSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => toggleTxSort('timestamp')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Timestamp</span>
                            {renderSortIcon(txSort.field === 'timestamp', txSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3">Branch &amp; Cashier</th>
                        <th className="py-2.5 px-3">Tender</th>
                        <th className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => toggleTxSort('netSales')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Net Total</span>
                            {renderSortIcon(txSort.field === 'netSales', txSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right">Est. Profit</th>
                        <th className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => toggleTxSort('status')}
                            className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"
                          >
                            <span>Status</span>
                            {renderSortIcon(txSort.field === 'status', txSort.dir)}
                          </button>
                        </th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {archive.isCloudArchiveMode && archive.isLoading ? (
                        Array.from({ length: 8 }).map((_, idx) => (
                          <tr key={`ledger-skeleton-${idx}`} className="h-[40px] animate-pulse">
                            <td colSpan={8} className="px-4 py-2.5">
                              <div className="flex items-center justify-between gap-4">
                                <div className="h-3 w-24 rounded bg-slate-200" />
                                <div className="h-3 w-32 rounded bg-slate-100" />
                                <div className="h-3 w-28 rounded bg-slate-100" />
                                <div className="h-3 w-20 rounded bg-slate-200" />
                              </div>
                            </td>
                          </tr>
                        ))
                      ) : archive.isCloudArchiveMode && archive.error ? (
                        <tr>
                          <td colSpan={8} className="py-10 px-4 text-center space-y-2">
                            <p className="text-sm font-semibold text-rose-900">
                              Could not load cloud archive page
                            </p>
                            <p className="text-xs text-rose-700">{archive.error}</p>
                            <button
                              type="button"
                              onClick={archive.retry}
                              className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                            >
                              Retry Cloud Query
                            </button>
                          </td>
                        </tr>
                      ) : sortedTxs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-slate-500">
                            No receipts found for this filter slice.
                          </td>
                        </tr>
                      ) : (
                        sortedTxs.slice(0, 100).map((tx) => {
                          const fin = computeTransactionFinancials(tx, productMap);
                          return (
                            <tr
                              key={tx.id}
                              onClick={() =>
                                setInspectorTarget({ type: 'transaction', transactionId: tx.id })
                              }
                              className="hover:bg-slate-50 transition cursor-pointer"
                            >
                              <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                #{tx.receiptNumber}
                              </td>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                                {new Date(tx.timestamp).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="font-medium text-slate-900">{tx.locationName}</span>
                                <span className="text-slate-400"> · {tx.cashierName}</span>
                              </td>
                              <td className="py-2.5 px-3 uppercase font-mono text-[11px] text-slate-600 whitespace-nowrap">
                                {tx.paymentMethod.replace('_', ' ')}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                {fmtMoney(fin.netSales)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                                {canViewCost ? fmtMoney(fin.grossProfit) : '••••'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span
                                  className={`text-[11px] font-semibold ${
                                    tx.status === 'refunded'
                                      ? 'text-rose-700'
                                      : tx.status === 'partially_refunded'
                                      ? 'text-amber-700'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {tx.status === 'refunded'
                                    ? 'Refunded'
                                    : tx.status === 'partially_refunded'
                                    ? 'Partial Return'
                                    : 'Completed'}
                                </span>
                              </td>
                              <td
                                className="py-2.5 px-4 text-right whitespace-nowrap space-x-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveReceipt({
                                      ...tx,
                                      isReprint: true,
                                      reprintedAt: new Date().toISOString(),
                                    })
                                  }
                                  className="text-xs font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
                                >
                                  Reprint
                                </button>
                                {canProcessReturns && tx.status !== 'refunded' && (
                                  <button
                                    type="button"
                                    onClick={() => openReturnsModal(tx)}
                                    className="text-xs font-medium text-amber-700 hover:text-amber-900 cursor-pointer"
                                  >
                                    Return
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Mobile Card List (< md) */}
              <div className="md:hidden divide-y divide-slate-100">
                {focusTab === 'sku_margin' &&
                  (sortedSkuRows.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No SKU sales recorded for this slice.
                    </div>
                  ) : (
                    sortedSkuRows.slice(0, 40).map((r) => (
                      <button
                        key={r.productId}
                        type="button"
                        onClick={() => setInspectorTarget({ type: 'sku', productId: r.productId })}
                        className="w-full p-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">{r.name}</p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            {r.sku} · {r.netUnitsSold} units · Stock {r.stockOnHand}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                            {fmtMoney(r.netRevenue)}
                          </p>
                          <p className="text-[11px] font-mono text-emerald-700 tabular-nums">
                            {canViewCost ? `${r.marginPct.toFixed(1)}% GP` : '••••'}
                          </p>
                        </div>
                      </button>
                    ))
                  ))}

                {focusTab === 'category_pl' &&
                  (sortedCategoryRows.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No category P&amp;L activity recorded for this slice.
                    </div>
                  ) : (
                    sortedCategoryRows.map((c) => (
                      <button
                        key={c.category}
                        type="button"
                        onClick={() =>
                          setInspectorTarget({ type: 'category', category: c.category })
                        }
                        className="w-full p-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {c.category}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                            {c.skuCount} SKUs · {c.unitsSold} units
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                            {fmtMoney(c.netRevenue)}
                          </p>
                          <p className="text-[11px] font-mono text-emerald-700 tabular-nums">
                            {canViewCost ? `${c.marginPct.toFixed(1)}% GP` : '••••'}
                          </p>
                        </div>
                      </button>
                    ))
                  ))}

                {focusTab === 'ledger' &&
                  (archive.isCloudArchiveMode && archive.isLoading ? (
                    <div className="divide-y divide-slate-100" aria-busy="true">
                      {Array.from({ length: 6 }).map((_, idx) => (
                        <div key={`mob-ledger-skel-${idx}`} className="p-3.5 flex items-center justify-between gap-3 animate-pulse">
                          <div className="space-y-1.5">
                            <div className="h-3 w-24 rounded bg-slate-200" />
                            <div className="h-2.5 w-36 rounded bg-slate-100" />
                          </div>
                          <div className="h-3 w-20 rounded bg-slate-200" />
                        </div>
                      ))}
                    </div>
                  ) : archive.isCloudArchiveMode && archive.error ? (
                    <div className="p-6 text-center space-y-2">
                      <p className="text-xs font-semibold text-rose-900">
                        Could not load cloud archive page
                      </p>
                      <button
                        type="button"
                        onClick={archive.retry}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  ) : sortedTxs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No receipts found in this window.
                    </div>
                  ) : (
                    sortedTxs.slice(0, 50).map((tx) => {
                      const fin = computeTransactionFinancials(tx, productMap);
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() =>
                            setInspectorTarget({ type: 'transaction', transactionId: tx.id })
                          }
                          className="w-full p-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                              #{tx.receiptNumber}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {tx.locationName} · {tx.cashierName}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                              {fmtMoney(fin.netSales)}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 uppercase">
                              {tx.paymentMethod.replace('_', ' ')}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  ))}
              </div>

              {/* Cloud Cursor Pagination Bar for Sales Ledger (> 7d archive) */}
              {focusTab === 'ledger' && archive.isCloudArchiveMode && (
                <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
                  <span className="font-mono tabular-nums text-slate-600">
                    Cloud Page {archive.pageNumber} · {archive.items.length} receipts
                    {archive.hasNext ? ' · more available' : ' · end of range'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={archive.goFirst}
                      disabled={!archive.hasPrev || archive.isLoading}
                      aria-label="First ledger page"
                      className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronsLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={archive.goPrev}
                      disabled={!archive.hasPrev || archive.isLoading}
                      className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      onClick={archive.goNext}
                      disabled={!archive.hasNext || archive.isLoading}
                      className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* ====================================================================
          Slide-Over BI Inspector Drawer & Modals
         ==================================================================== */}
      <BiInspectorDrawer
        target={inspectorTarget}
        onClose={() => setInspectorTarget(null)}
        onSelectTarget={(next) => setInspectorTarget(next)}
        skuRows={skuRows}
        categoryRows={categoryRows}
        transactions={inspectorTransactions}
        currency={currency}
        dateRange={dateRange}
        selectedLocationId={selectedLocationId}
        onNavigateToInventory={onNavigateToInventory}
      />

      <BiTargetModal
        isOpen={isTargetModalOpen}
        onClose={() => setIsTargetModalOpen(false)}
        locations={locations}
        selectedLocationId={targetModalLocationId}
        initialPeriodKey={targetPeriodKey}
        canEdit={canEditAnalyticsTargets}
        currency={currency}
        existingTargets={analyticsTargets}
        onSave={saveAnalyticsTarget}
      />

      <BiSavedViewModal
        isOpen={isSaveViewModalOpen}
        onClose={() => setIsSaveViewModalOpen(false)}
        selectedLocationName={selectedLocationName}
        dateRange={dateRange}
        focusTab={focusTab}
        chartMetric={chartMetric}
        onSave={async (name, isPinned) => {
          const saved = await saveAnalyticsSavedView({
            name,
            locationId: selectedLocationId,
            preset: dateRange.preset,
            customStartIso:
              dateRange.preset === 'custom' ? dateRange.start.toISOString() : undefined,
            customEndIso:
              dateRange.preset === 'custom' ? dateRange.end.toISOString() : undefined,
            focusTab,
            chartMetric,
            isPinned,
          });
          setActiveSavedViewId(saved.id);
        }}
      />

      <ReportPrintModal
        isOpen={Boolean(printData)}
        onClose={() => setPrintData(null)}
        data={printData}
      />
    </div>
  );
};
