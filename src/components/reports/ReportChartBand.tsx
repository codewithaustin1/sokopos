import React from 'react';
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
  ReferenceLine,
} from 'recharts';
import { Lock } from 'lucide-react';
import { ReportChartDatum, ReportChartFilter, ReportChartSpec } from '../../types/reporting';
import {
  CHART_COLORS,
  FinancialChartTooltip,
  formatChartAxisValue,
  formatChartMetricValue,
  InlineMicroBarSvg,
  SERIES_PALETTE,
} from '../charts/MicroCharts';

interface ReportChartBandProps {
  charts: ReportChartSpec[];
  currency: string;
  activeFilter: ReportChartFilter | null;
  onToggleFilter: (next: ReportChartFilter) => void;
  onClearFilter: () => void;
  isLoading?: boolean;
}

const SingleReportChartCard: React.FC<{
  spec: ReportChartSpec;
  currency: string;
  activeFilter: ReportChartFilter | null;
  onToggleFilter: (next: ReportChartFilter) => void;
  isLoading?: boolean;
}> = React.memo(({ spec, currency, activeFilter, onToggleFilter, isLoading }) => {
  const isFilterKeyActive = activeFilter?.key === spec.filterKey;
  const activeVal = isFilterKeyActive ? activeFilter?.value : null;

  const handleSelectDatum = (datum?: ReportChartDatum) => {
    if (!datum?.filterValue) return;
    onToggleFilter({
      key: spec.filterKey,
      value: datum.filterValue,
      label: datum.filterLabel || datum.fullLabel || datum.label,
    });
  };

  const renderChartBody = () => {
    if (spec.costRestricted) {
      return (
        <div className="h-[200px] rounded-lg border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-center px-4">
          <Lock className="w-5 h-5 text-slate-400 mb-1.5" aria-hidden="true" />
          <p className="text-xs font-semibold text-slate-700">Cost &amp; margin charts restricted</p>
          <p className="text-[11px] text-slate-500 mt-0.5 max-w-xs">
            Your current role permissions restrict buying price and gross margin visualizations.
          </p>
        </div>
      );
    }

    if (isLoading) {
      return (
        <div className="h-[200px] w-full rounded-lg bg-slate-50 border border-slate-100 animate-pulse" />
      );
    }

    if (!spec.data || spec.data.length === 0) {
      return (
        <div className="h-[200px] rounded-lg border border-dashed border-slate-200 flex flex-col items-center justify-center text-center px-4">
          <p className="text-xs font-semibold text-slate-700">
            {spec.emptyMessage || 'No chart data in selected timeframe'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Adjust date range or branch filters to populate visual series.
          </p>
        </div>
      );
    }

    if (spec.type === 'donut') {
      const total = spec.data.reduce((sum, d) => sum + Math.max(0, d.primary), 0);
      return (
        <div className="flex flex-col sm:flex-row items-center gap-4 min-h-[200px]">
          <div className="relative w-[152px] h-[152px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={spec.data}
                  dataKey="primary"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={44}
                  outerRadius={66}
                  paddingAngle={2}
                  strokeWidth={0}
                  isAnimationActive={false}
                  className="cursor-pointer focus:outline-none"
                  onClick={(_, index) => handleSelectDatum(spec.data[index])}
                >
                  {spec.data.map((entry, idx) => {
                    const color = entry.color || SERIES_PALETTE[idx % SERIES_PALETTE.length];
                    const dimmed = Boolean(activeVal && activeVal !== entry.filterValue);
                    return (
                      <Cell
                        key={entry.id}
                        fill={color}
                        fillOpacity={dimmed ? 0.25 : 1}
                        className="cursor-pointer"
                      />
                    );
                  })}
                </Pie>
                <Tooltip
                  content={
                    <FinancialChartTooltip
                      currency={currency}
                      valueKind={spec.valueKind}
                      clickHint="Click slice to filter table"
                    />
                  }
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-2">
              <span className="text-[10px] text-slate-500 font-medium">Total</span>
              <span className="text-[11px] font-bold font-mono tabular-nums text-slate-900 truncate max-w-[78px]">
                {formatChartAxisValue(total, spec.valueKind)}
              </span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-1.5 min-w-0">
            {spec.data.map((entry, idx) => {
              const color = entry.color || SERIES_PALETTE[idx % SERIES_PALETTE.length];
              const pct = total > 0 ? (Math.max(0, entry.primary) / total) * 100 : 0;
              const isSelected = Boolean(activeVal && activeVal === entry.filterValue);
              const isDimmed = Boolean(activeVal && !isSelected);
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => handleSelectDatum(entry)}
                  className={`w-full text-left px-2 py-1.5 rounded-lg transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-blue-50 border border-blue-200'
                      : 'hover:bg-slate-50 border border-transparent'
                  } ${isDimmed ? 'opacity-45' : ''}`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-slate-800 truncate">
                      {entry.label}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2 shrink-0">
                    <InlineMicroBarSvg pct={pct} tone="blue" width={36} height={5} />
                    <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-900">
                      {formatChartMetricValue(entry.primary, spec.valueKind, currency)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (spec.type === 'horizontal_bar') {
      const hasSecondary = spec.data.some((d) => typeof d.secondary === 'number');
      return (
        <div className="h-[208px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={spec.data}
              layout="vertical"
              margin={{ top: 4, right: 14, left: 0, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
              <XAxis
                type="number"
                tickFormatter={(v) => formatChartAxisValue(v, spec.valueKind)}
                tick={{ fill: '#64748B', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={106}
                tick={{ fill: '#334155', fontSize: 11, fontWeight: 500 }}
                axisLine={false}
                tickLine={false}
              />
              {typeof spec.referenceLineValue === 'number' && (
                <ReferenceLine
                  x={spec.referenceLineValue}
                  stroke={CHART_COLORS.slate}
                  strokeDasharray="3 3"
                  label={{
                    value: `${spec.referenceLineLabel || 'Avg'} ${spec.referenceLineValue.toFixed(1)}%`,
                    position: 'top',
                    fill: '#475569',
                    fontSize: 10,
                  }}
                />
              )}
              <Tooltip
                cursor={{ fill: '#F8FAFC' }}
                content={
                  <FinancialChartTooltip
                    currency={currency}
                    valueKind={spec.valueKind}
                    secondaryKind={hasSecondary ? spec.secondaryKind : undefined}
                    clickHint={spec.data[0]?.filterValue ? 'Click bar to filter table' : undefined}
                  />
                }
              />
              <Bar
                dataKey="primary"
                name={spec.primaryLabel}
                radius={[0, 4, 4, 0]}
                maxBarSize={18}
                isAnimationActive={false}
                className="cursor-pointer"
                onClick={(_, index) => {
                  const datum = spec.data[index];
                  if (datum) handleSelectDatum(datum);
                }}
              >
                {spec.data.map((entry) => {
                  const dimmed = Boolean(activeVal && activeVal !== entry.filterValue);
                  return (
                    <Cell
                      key={entry.id}
                      fill={entry.color || CHART_COLORS.blue}
                      fillOpacity={dimmed ? 0.28 : 0.92}
                    />
                  );
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (spec.type === 'stacked_bar') {
      return (
        <div className="h-[208px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={spec.data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fill: '#475569', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                interval={0}
                angle={spec.data.length > 5 ? -16 : 0}
                textAnchor={spec.data.length > 5 ? 'end' : 'middle'}
                height={spec.data.length > 5 ? 40 : 24}
              />
              <YAxis
                tickFormatter={(v) => formatChartAxisValue(v, spec.valueKind)}
                tick={{ fill: '#64748B', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={46}
              />
              <Tooltip
                cursor={{ fill: '#F8FAFC' }}
                content={
                  <FinancialChartTooltip
                    currency={currency}
                    valueKind={spec.valueKind}
                    secondaryKind={spec.valueKind}
                    clickHint="Click bar to filter table"
                  />
                }
              />
              <Bar
                dataKey="primary"
                name={spec.primaryLabel}
                stackId="a"
                fill={CHART_COLORS.slate}
                maxBarSize={28}
                isAnimationActive={false}
                className="cursor-pointer"
                onClick={(_, index) => {
                  const datum = spec.data[index];
                  if (datum) handleSelectDatum(datum);
                }}
              >
                {spec.data.map((entry) => (
                  <Cell
                    key={`p-${entry.id}`}
                    fill={CHART_COLORS.slate}
                    fillOpacity={activeVal && activeVal !== entry.filterValue ? 0.25 : 0.9}
                  />
                ))}
              </Bar>
              {spec.secondaryLabel && (
                <Bar
                  dataKey="secondary"
                  name={spec.secondaryLabel}
                  stackId="a"
                  radius={[4, 4, 0, 0]}
                  fill={CHART_COLORS.emerald}
                  maxBarSize={28}
                  isAnimationActive={false}
                  className="cursor-pointer"
                  onClick={(_, index) => {
                    const datum = spec.data[index];
                    if (datum) handleSelectDatum(datum);
                  }}
                >
                  {spec.data.map((entry) => (
                    <Cell
                      key={`s-${entry.id}`}
                      fill={CHART_COLORS.emerald}
                      fillOpacity={activeVal && activeVal !== entry.filterValue ? 0.25 : 0.92}
                    />
                  ))}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (spec.type === 'diverging_bar') {
      return (
        <div className="h-[208px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={spec.data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fill: '#475569', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) => formatChartAxisValue(v, 'percent')}
                tick={{ fill: '#64748B', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={42}
              />
              <ReferenceLine y={0} stroke="#94A3B8" strokeWidth={1.5} />
              <Tooltip
                cursor={{ fill: '#F8FAFC' }}
                content={
                  <FinancialChartTooltip
                    currency={currency}
                    valueKind="percent"
                    clickHint="Click bar to focus row"
                  />
                }
              />
              <Bar
                dataKey="primary"
                name={spec.primaryLabel}
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
                isAnimationActive={false}
                className="cursor-pointer"
                onClick={(_, index) => {
                  const datum = spec.data[index];
                  if (datum) handleSelectDatum(datum);
                }}
              >
                {spec.data.map((entry) => {
                  const dimmed = Boolean(activeVal && activeVal !== entry.filterValue);
                  const fill = entry.primary >= 0 ? CHART_COLORS.emerald : CHART_COLORS.rose;
                  return (
                    <Cell key={entry.id} fill={fill} fillOpacity={dimmed ? 0.28 : 0.92} />
                  );
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (spec.type === 'composed') {
      const hasSecondary = Boolean(spec.secondaryLabel);
      return (
        <div className="h-[208px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={spec.data} margin={{ top: 8, right: hasSecondary ? 8 : 4, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fill: '#475569', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                minTickGap={12}
              />
              <YAxis
                yAxisId="left"
                tickFormatter={(v) => formatChartAxisValue(v, spec.valueKind)}
                tick={{ fill: '#64748B', fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                width={46}
              />
              {hasSecondary && (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tickFormatter={(v) => formatChartAxisValue(v, spec.secondaryKind || 'count')}
                  tick={{ fill: '#475569', fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  width={34}
                />
              )}
              <Tooltip
                cursor={{ fill: '#F8FAFC' }}
                content={
                  <FinancialChartTooltip
                    currency={currency}
                    valueKind={spec.valueKind}
                    secondaryKind={spec.secondaryKind || 'count'}
                    clickHint="Click bar to filter table"
                  />
                }
              />
              <Bar
                yAxisId="left"
                dataKey="primary"
                name={spec.primaryLabel}
                radius={[4, 4, 0, 0]}
                maxBarSize={26}
                isAnimationActive={false}
                className="cursor-pointer"
                onClick={(_, index) => {
                  const datum = spec.data[index];
                  if (datum) handleSelectDatum(datum);
                }}
              >
                {spec.data.map((entry) => {
                  const dimmed = Boolean(activeVal && activeVal !== entry.filterValue);
                  return (
                    <Cell
                      key={entry.id}
                      fill={entry.color || CHART_COLORS.blue}
                      fillOpacity={dimmed ? 0.25 : 0.9}
                    />
                  );
                })}
              </Bar>
              {hasSecondary && (
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="secondary"
                  name={spec.secondaryLabel}
                  stroke={CHART_COLORS.emerald}
                  strokeWidth={2}
                  dot={{ r: 3, fill: CHART_COLORS.emerald, strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      );
    }

    // Default: grouped/single vertical BarChart
    const hasSecondary = Boolean(spec.secondaryLabel);
    return (
      <div className="h-[208px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={spec.data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis
              dataKey="label"
              tick={{ fill: '#475569', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              interval={0}
              angle={spec.data.length > 6 ? -16 : 0}
              textAnchor={spec.data.length > 6 ? 'end' : 'middle'}
              height={spec.data.length > 6 ? 40 : 24}
            />
            <YAxis
              tickFormatter={(v) => formatChartAxisValue(v, spec.valueKind)}
              tick={{ fill: '#64748B', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              width={46}
            />
            <Tooltip
              cursor={{ fill: '#F8FAFC' }}
              content={
                <FinancialChartTooltip
                  currency={currency}
                  valueKind={spec.valueKind}
                  secondaryKind={hasSecondary ? spec.secondaryKind || spec.valueKind : undefined}
                  clickHint={spec.data[0]?.filterValue ? 'Click bar to filter table' : undefined}
                />
              }
            />
            <Bar
              dataKey="primary"
              name={spec.primaryLabel}
              radius={[4, 4, 0, 0]}
              maxBarSize={26}
              isAnimationActive={false}
              className={spec.data[0]?.filterValue ? 'cursor-pointer' : ''}
              onClick={(_, index) => {
                const datum = spec.data[index];
                if (datum) handleSelectDatum(datum);
              }}
            >
              {spec.data.map((entry) => {
                const dimmed = Boolean(activeVal && activeVal !== entry.filterValue);
                return (
                  <Cell
                    key={entry.id}
                    fill={entry.color || CHART_COLORS.blue}
                    fillOpacity={dimmed ? 0.25 : 0.92}
                  />
                );
              })}
            </Bar>
            {hasSecondary && (
              <Bar
                dataKey="secondary"
                name={spec.secondaryLabel}
                radius={[4, 4, 0, 0]}
                maxBarSize={26}
                isAnimationActive={false}
                className={spec.data[0]?.filterValue ? 'cursor-pointer' : ''}
                onClick={(_, index) => {
                  const datum = spec.data[index];
                  if (datum) handleSelectDatum(datum);
                }}
              >
                {spec.data.map((entry) => {
                  const dimmed = Boolean(activeVal && activeVal !== entry.filterValue);
                  return (
                    <Cell
                      key={`sec-${entry.id}`}
                      fill={CHART_COLORS.slateMuted}
                      fillOpacity={dimmed ? 0.25 : 0.85}
                    />
                  );
                })}
              </Bar>
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col min-w-0">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">{spec.title}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5 truncate">{spec.subtitle}</p>
        </div>
        {isFilterKeyActive && (
          <button
            type="button"
            onClick={() => activeFilter && onToggleFilter(activeFilter)}
            className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            Reset
          </button>
        )}
      </div>
      {renderChartBody()}
    </div>
  );
});

SingleReportChartCard.displayName = 'SingleReportChartCard';

export const ReportChartBand: React.FC<ReportChartBandProps> = React.memo(
  ({ charts, currency, activeFilter, onToggleFilter, onClearFilter, isLoading = false }) => {
    if (!charts || charts.length === 0) return null;

    return (
      <div className="space-y-3">
        <div
          role="region"
          aria-label="Report visual analytics"
          className={`grid grid-cols-1 ${charts.length > 1 ? 'lg:grid-cols-2' : ''} gap-4`}
        >
          {charts.map((spec) => (
            <SingleReportChartCard
              key={spec.id}
              spec={spec}
              currency={currency}
              activeFilter={activeFilter}
              onToggleFilter={onToggleFilter}
              isLoading={isLoading}
            />
          ))}
        </div>

        {activeFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <span>
                Filtered by chart:{' '}
                <strong className="font-semibold text-slate-900">{activeFilter.label}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <button
                type="button"
                onClick={onClearFilter}
                className="font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
              >
                Clear chart filter
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

ReportChartBand.displayName = 'ReportChartBand';
