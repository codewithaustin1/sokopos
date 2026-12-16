import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  BiChartFilter,
  BranchBenchmarkRow,
  CategoryProfitabilityRow,
  HourlyRhythmPoint,
  TenderMixRow,
} from '../../types/reporting';
import {
  CHART_COLORS,
  formatChartAxisValue,
  formatChartMetricValue,
  InlineMicroBarSvg,
} from '../charts/MicroCharts';

const TENDER_COLOR_MAP: Record<TenderMixRow['method'], string> = {
  mpesa: CHART_COLORS.emerald,
  cash: CHART_COLORS.blue,
  card: CHART_COLORS.slate,
  store_credit: CHART_COLORS.amber,
  loyalty_points: CHART_COLORS.indigo,
};

interface TenderMixDonutCardProps {
  tenderMix: TenderMixRow[];
  currency: string;
  activeFilter: BiChartFilter;
  onToggleTender: (method: TenderMixRow['method'], label: string) => void;
}

export const TenderMixDonutCard: React.FC<TenderMixDonutCardProps> = React.memo(
  ({ tenderMix, currency, activeFilter, onToggleTender }) => {
    const activeTender = activeFilter?.type === 'tender' ? activeFilter.value : null;

    const nonZeroMix = useMemo(
      () =>
        tenderMix.filter((t) => t.amount > 0).map((t) => ({
          ...t,
          color: TENDER_COLOR_MAP[t.method] || CHART_COLORS.slateMuted,
        })),
      [tenderMix]
    );

    const totalNet = useMemo(
      () => tenderMix.reduce((sum, t) => sum + t.amount, 0),
      [tenderMix]
    );

    const fmtCompact = (n: number) =>
      n >= 1_000_000
        ? `${currency} ${(n / 1_000_000).toFixed(1)}M`
        : n >= 1_000
        ? `${currency} ${(n / 1_000).toFixed(1)}k`
        : `${currency} ${n.toFixed(0)}`;

    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">Tender Channel Mix</h3>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              Click a slice or channel to filter ledger
            </p>
          </div>
          {activeTender && (
            <button
              type="button"
              onClick={() => {
                const matched = tenderMix.find((t) => t.method === activeTender);
                if (matched) onToggleTender(matched.method, matched.label);
              }}
              className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              Clear
            </button>
          )}
        </div>

        {nonZeroMix.length === 0 ? (
          <div className="h-[168px] rounded-lg border border-dashed border-slate-200 flex flex-col items-center justify-center text-center px-3">
            <p className="text-xs font-semibold text-slate-600">No tender activity in window</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Completed M-Pesa, cash, and card sales populate here.
            </p>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-3">
            <div className="relative w-[132px] h-[132px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={nonZeroMix}
                    dataKey="amount"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={58}
                    paddingAngle={2}
                    strokeWidth={0}
                    isAnimationActive={false}
                    className="cursor-pointer focus:outline-none"
                    onClick={(_, index) => {
                      const item = nonZeroMix[index];
                      if (item) onToggleTender(item.method, item.label);
                    }}
                  >
                    {nonZeroMix.map((entry) => {
                      const isDimmed = Boolean(activeTender && activeTender !== entry.method);
                      return (
                        <Cell
                          key={entry.method}
                          fill={entry.color}
                          fillOpacity={isDimmed ? 0.28 : 1}
                          className="cursor-pointer transition-opacity duration-150"
                        />
                      );
                    })}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as TenderMixRow & { color: string };
                      return (
                        <div className="bg-white border border-slate-200 rounded-lg shadow-lg px-2.5 py-1.5 text-xs text-slate-900">
                          <div className="font-semibold flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: d.color }}
                            />
                            <span>{d.label}</span>
                          </div>
                          <div className="font-mono tabular-nums font-semibold mt-0.5">
                            {formatChartMetricValue(d.amount, 'currency', currency)} ({d.sharePct.toFixed(1)}%)
                          </div>
                        </div>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-2">
                <span className="text-[10px] text-slate-500 font-medium">Realized</span>
                <span className="text-[11px] font-bold font-mono tabular-nums text-slate-900 truncate max-w-[74px]">
                  {fmtCompact(totalNet)}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-1.5 min-w-0">
              {tenderMix.map((t) => {
                const isSelected = activeTender === t.method;
                const isDimmed = Boolean(activeTender && !isSelected);
                const barTone =
                  t.method === 'mpesa'
                    ? 'emerald'
                    : t.method === 'cash'
                    ? 'blue'
                    : t.method === 'store_credit'
                    ? 'amber'
                    : 'slate';
                return (
                  <button
                    key={t.method}
                    type="button"
                    onClick={() => onToggleTender(t.method, t.label)}
                    className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-blue-50 border border-blue-200'
                        : 'hover:bg-slate-50 border border-transparent'
                    } ${isDimmed ? 'opacity-50' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1 text-xs">
                        <span className="font-medium text-slate-800 truncate">{t.label}</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                          {t.sharePct.toFixed(0)}%
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <InlineMicroBarSvg pct={t.sharePct} tone={barTone} width={48} height={5} />
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                          {fmtCompact(t.amount)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }
);

TenderMixDonutCard.displayName = 'TenderMixDonutCard';

interface BranchPnlBarCardProps {
  branchBenchmarks: BranchBenchmarkRow[];
  selectedLocationId: string;
  lockedAnalyticsLocationId?: string | null;
  currency: string;
  canViewCost: boolean;
  onToggleBranch: (locationId: string) => void;
}

export const BranchPnlBarCard: React.FC<BranchPnlBarCardProps> = React.memo(
  ({
    branchBenchmarks,
    selectedLocationId,
    lockedAnalyticsLocationId,
    currency,
    canViewCost,
    onToggleBranch,
  }) => {
    const [metric, setMetric] = useState<'netRevenue' | 'grossProfit'>('netRevenue');
    const activeMetric = canViewCost ? metric : 'netRevenue';

    const chartData = useMemo(
      () =>
        branchBenchmarks.slice(0, 6).map((b) => ({
          ...b,
          shortName:
            b.locationName.length > 14 ? `${b.locationName.slice(0, 13)}…` : b.locationName,
          value: activeMetric === 'grossProfit' ? b.grossProfit : b.netRevenue,
        })),
      [branchBenchmarks, activeMetric]
    );

    return (
      <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">Branch P&amp;L Split</h3>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
              {branchBenchmarks.length} node{branchBenchmarks.length === 1 ? '' : 's'} ·{' '}
              {lockedAnalyticsLocationId ? 'Assigned scope' : 'Click branch to focus'}
            </p>
          </div>
          {canViewCost && branchBenchmarks.length > 0 && (
            <div className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 bg-slate-50 shrink-0">
              <button
                type="button"
                onClick={() => setMetric('netRevenue')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
                  activeMetric === 'netRevenue'
                    ? 'bg-white text-slate-900 border border-slate-200 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Rev
              </button>
              <button
                type="button"
                onClick={() => setMetric('grossProfit')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
                  activeMetric === 'grossProfit'
                    ? 'bg-white text-slate-900 border border-slate-200 font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Profit
              </button>
            </div>
          )}
        </div>

        {branchBenchmarks.length === 0 ? (
          <p className="text-xs text-slate-500">No active branches configured.</p>
        ) : (
          <div className="space-y-3">
            {chartData.length > 1 && (
              <div className="h-[132px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 2, right: 12, left: 0, bottom: 2 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                    <XAxis
                      type="number"
                      tickFormatter={(v) => formatChartAxisValue(v, 'currency')}
                      tick={{ fill: '#64748B', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortName"
                      width={86}
                      tick={{ fill: '#334155', fontSize: 11, fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: '#F8FAFC' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0].payload as BranchBenchmarkRow;
                        return (
                          <div className="bg-white border border-slate-200 rounded-lg shadow-lg px-2.5 py-2 text-xs text-slate-900">
                            <p className="font-semibold text-slate-900">{row.locationName}</p>
                            <p className="font-mono tabular-nums text-slate-700 mt-1">
                              Net: {formatChartMetricValue(row.netRevenue, 'currency', currency)}
                            </p>
                            {canViewCost && (
                              <p className="font-mono tabular-nums text-emerald-700">
                                GP: {formatChartMetricValue(row.grossProfit, 'currency', currency)} ({row.marginPct.toFixed(1)}%)
                              </p>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="value"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={16}
                      isAnimationActive={false}
                      className={lockedAnalyticsLocationId ? '' : 'cursor-pointer'}
                      onClick={(_, index) => {
                        if (lockedAnalyticsLocationId) return;
                        const locId = chartData[index]?.locationId;
                        if (locId) onToggleBranch(locId);
                      }}
                    >
                      {chartData.map((entry) => {
                        const isSelected = selectedLocationId === entry.locationId;
                        const hasScope = selectedLocationId !== 'all';
                        const fill =
                          activeMetric === 'grossProfit' ? CHART_COLORS.emerald : CHART_COLORS.blue;
                        return (
                          <Cell
                            key={entry.locationId}
                            fill={fill}
                            fillOpacity={hasScope && !isSelected ? 0.28 : 1}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {branchBenchmarks.map((b) => {
                const selected = selectedLocationId === b.locationId;
                return (
                  <button
                    key={b.locationId}
                    type="button"
                    onClick={() => {
                      if (!lockedAnalyticsLocationId) onToggleBranch(b.locationId);
                    }}
                    className={`w-full py-2 flex items-center justify-between text-left hover:bg-slate-50 px-1.5 -mx-1.5 rounded transition cursor-pointer ${
                      selected ? 'bg-blue-50/70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {b.locationName}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {b.ordersCount} orders · {b.revenueSharePct.toFixed(0)}% share
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-mono font-semibold text-slate-900 tabular-nums">
                        {formatChartMetricValue(b.netRevenue, 'currency', currency)}
                      </p>
                      <p className="text-[11px] font-mono text-emerald-700 tabular-nums">
                        {canViewCost ? `${b.marginPct.toFixed(1)}% GP` : '••••'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }
);

BranchPnlBarCard.displayName = 'BranchPnlBarCard';

interface CategoryAndHourlyBandProps {
  categoryRows: CategoryProfitabilityRow[];
  hourlyRhythm: HourlyRhythmPoint[];
  currency: string;
  canViewCost: boolean;
  activeFilter: BiChartFilter;
  onToggleCategory: (category: string) => void;
  onToggleHour: (hour: number, label: string) => void;
  isLoading?: boolean;
}

export const CategoryAndHourlyBand: React.FC<CategoryAndHourlyBandProps> = React.memo(
  ({
    categoryRows,
    hourlyRhythm,
    currency,
    canViewCost,
    activeFilter,
    onToggleCategory,
    onToggleHour,
    isLoading = false,
  }) => {
    const topCategories = useMemo(
      () =>
        categoryRows.slice(0, 8).map((c) => ({
          ...c,
          shortCat: c.category.length > 13 ? `${c.category.slice(0, 12)}…` : c.category,
        })),
      [categoryRows]
    );

    const activeCategory = activeFilter?.type === 'category' ? activeFilter.value : null;
    const activeHour = activeFilter?.type === 'hour' ? Number(activeFilter.value) : null;

    const peakHour = useMemo(() => {
      if (hourlyRhythm.length === 0) return null;
      return hourlyRhythm.reduce(
        (best, cur) => (cur.netSales > best.netSales ? cur : best),
        hourlyRhythm[0]
      );
    }, [hourlyRhythm]);

    const hasHourlyActivity = hourlyRhythm.some((h) => h.orders > 0 || h.netSales > 0);

    return (
      <section
        aria-label="Category Profitability and Hourly Trading Rhythm"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5"
      >
        {/* Left: Category Revenue vs Margin % */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Category Revenue &amp; Margin Matrix
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                {canViewCost
                  ? 'Top categories by net sales & GP % · Click bar to filter SKUs'
                  : 'Top categories by net sales · Click bar to filter SKUs'}
              </p>
            </div>
            {activeCategory && (
              <button
                type="button"
                onClick={() => onToggleCategory(activeCategory)}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear ({activeCategory})
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="h-[220px] w-full rounded-lg bg-slate-50 border border-slate-100 animate-pulse" />
          ) : topCategories.length === 0 ? (
            <div className="h-[220px] w-full rounded-lg border border-dashed border-slate-200 flex flex-col items-center justify-center text-center px-4">
              <p className="text-xs font-semibold text-slate-700">No category sales in range</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Live transactions within the active window populate category bars.
              </p>
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={topCategories}
                  margin={{ top: 8, right: canViewCost ? 8 : 4, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="shortCat"
                    tick={{ fill: '#475569', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                    angle={topCategories.length > 5 ? -18 : 0}
                    textAnchor={topCategories.length > 5 ? 'end' : 'middle'}
                    height={topCategories.length > 5 ? 42 : 24}
                  />
                  <YAxis
                    yAxisId="rev"
                    tickFormatter={(v) => formatChartAxisValue(v, 'currency')}
                    tick={{ fill: '#64748B', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  {canViewCost && (
                    <YAxis
                      yAxisId="margin"
                      orientation="right"
                      tickFormatter={(v) => `${Math.round(v)}%`}
                      tick={{ fill: '#16A34A', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      width={36}
                    />
                  )}
                  <Tooltip
                    cursor={{ fill: '#F8FAFC' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0].payload as CategoryProfitabilityRow;
                      return (
                        <div className="bg-white border border-slate-200 rounded-lg shadow-lg px-3 py-2 text-xs text-slate-900">
                          <p className="font-semibold text-slate-900 mb-1 pb-1 border-b border-slate-100">
                            {row.category} ({row.revenueSharePct.toFixed(1)}% share)
                          </p>
                          <div className="space-y-0.5 font-mono tabular-nums">
                            <p className="text-blue-700">
                              Net Sales: {formatChartMetricValue(row.netRevenue, 'currency', currency)}
                            </p>
                            {canViewCost && (
                              <p className="text-emerald-700">
                                Gross Profit: {formatChartMetricValue(row.grossProfit, 'currency', currency)} ({row.marginPct.toFixed(1)}%)
                              </p>
                            )}
                            <p className="text-slate-600">{row.unitsSold.toLocaleString()} units sold</p>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-1">Click bar to cross-filter</p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    yAxisId="rev"
                    dataKey="netRevenue"
                    name="Net Revenue"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={28}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(_, index) => {
                      const cat = topCategories[index]?.category;
                      if (cat) onToggleCategory(cat);
                    }}
                  >
                    {topCategories.map((entry) => {
                      const dimmed = Boolean(activeCategory && activeCategory !== entry.category);
                      return (
                        <Cell
                          key={entry.category}
                          fill={CHART_COLORS.blue}
                          fillOpacity={dimmed ? 0.28 : 0.9}
                        />
                      );
                    })}
                  </Bar>
                  {canViewCost && (
                    <Line
                      yAxisId="margin"
                      type="monotone"
                      dataKey="marginPct"
                      name="Margin %"
                      stroke={CHART_COLORS.emerald}
                      strokeWidth={2}
                      dot={{ r: 3, fill: CHART_COLORS.emerald, strokeWidth: 0 }}
                      activeDot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Right: Hourly Trading Rhythm */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Hourly Trading Rhythm
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
                {peakHour && peakHour.netSales > 0
                  ? `Peak hour ${peakHour.fullLabel} (${formatChartMetricValue(peakHour.netSales, 'currency', currency)}) · Click hour to filter receipts`
                  : 'Checkout volume & order throughput by hour of day'}
              </p>
            </div>
            {activeHour !== null && !Number.isNaN(activeHour) && (
              <button
                type="button"
                onClick={() => onToggleHour(activeHour, '')}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear ({String(activeHour).padStart(2, '0')}:00)
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="h-[220px] w-full rounded-lg bg-slate-50 border border-slate-100 animate-pulse" />
          ) : !hasHourlyActivity ? (
            <div className="h-[220px] w-full rounded-lg border border-dashed border-slate-200 flex flex-col items-center justify-center text-center px-4">
              <p className="text-xs font-semibold text-slate-700">No hourly checkout cadence yet</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Timestamped sales in the active window map peak trading hours automatically.
              </p>
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={hourlyRhythm}
                  margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#64748B', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={16}
                  />
                  <YAxis
                    yAxisId="sales"
                    tickFormatter={(v) => formatChartAxisValue(v, 'currency')}
                    tick={{ fill: '#64748B', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <YAxis
                    yAxisId="orders"
                    orientation="right"
                    tickFormatter={(v) => formatChartAxisValue(v, 'count')}
                    tick={{ fill: '#475569', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={30}
                  />
                  <Tooltip
                    cursor={{ fill: '#F8FAFC' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload as HourlyRhythmPoint;
                      return (
                        <div className="bg-white border border-slate-200 rounded-lg shadow-lg px-3 py-2 text-xs text-slate-900">
                          <p className="font-semibold text-slate-900 mb-1 pb-1 border-b border-slate-100">
                            {pt.fullLabel}
                          </p>
                          <div className="space-y-0.5 font-mono tabular-nums">
                            <p className="text-blue-700">
                              Sales: {formatChartMetricValue(pt.netSales, 'currency', currency)}
                            </p>
                            <p className="text-slate-700">
                              Orders: {pt.orders} · Avg {formatChartMetricValue(pt.avgBasket, 'currency', currency)}
                            </p>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-1">Click hour bar to filter ledger</p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    yAxisId="sales"
                    dataKey="netSales"
                    name="Net Sales"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(_, index) => {
                      const pt = hourlyRhythm[index];
                      if (pt && typeof pt.hour === 'number') {
                        onToggleHour(pt.hour, pt.fullLabel);
                      }
                    }}
                  >
                    {hourlyRhythm.map((entry) => {
                      const isPeak = peakHour && entry.hour === peakHour.hour && entry.netSales > 0;
                      const dimmed = Boolean(activeHour !== null && activeHour !== entry.hour);
                      return (
                        <Cell
                          key={entry.hour}
                          fill={
                            activeHour === entry.hour || isPeak
                              ? CHART_COLORS.blue
                              : CHART_COLORS.blueSoft
                          }
                          fillOpacity={dimmed ? 0.25 : 0.95}
                        />
                      );
                    })}
                  </Bar>
                  <Line
                    yAxisId="orders"
                    type="monotone"
                    dataKey="orders"
                    name="Orders"
                    stroke={CHART_COLORS.slate}
                    strokeWidth={1.75}
                    dot={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>
    );
  }
);

CategoryAndHourlyBand.displayName = 'CategoryAndHourlyBand';
