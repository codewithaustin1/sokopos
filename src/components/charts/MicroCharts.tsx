import React from 'react';

export const CHART_COLORS = {
  blue: '#2563EB',
  blueSoft: '#93C5FD',
  emerald: '#16A34A',
  emeraldSoft: '#86EFAC',
  amber: '#D97706',
  amberSoft: '#FCD34D',
  rose: '#DC2626',
  roseSoft: '#FCA5A5',
  slate: '#334155',
  slateMuted: '#94A3B8',
  indigo: '#4F46E5',
  teal: '#0D9488',
  grid: '#E2E8F0',
  track: '#F1F5F9',
} as const;

export const SERIES_PALETTE = [
  CHART_COLORS.blue,
  CHART_COLORS.emerald,
  CHART_COLORS.slate,
  CHART_COLORS.amber,
  CHART_COLORS.teal,
  CHART_COLORS.indigo,
  CHART_COLORS.rose,
] as const;

export type ChartValueKind = 'currency' | 'count' | 'percent';

export function formatChartAxisValue(value: number, kind: ChartValueKind = 'currency'): string {
  if (!Number.isFinite(value)) return '0';
  if (kind === 'percent') return `${value.toFixed(0)}%`;
  if (kind === 'count') {
    if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
    return `${Math.round(value)}`;
  }
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return `${Math.round(value)}`;
}

export function formatChartMetricValue(
  value: number,
  kind: ChartValueKind = 'currency',
  currency = 'KES'
): string {
  if (!Number.isFinite(value)) return kind === 'percent' ? '0.0%' : '0';
  if (kind === 'percent') return `${value.toFixed(1)}%`;
  if (kind === 'count') return Math.round(value).toLocaleString();
  return `${currency} ${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface TargetPacingBulletSvgProps {
  actualPct: number;
  expectedPct?: number;
  status: 'achieved' | 'on_track' | 'watch' | 'behind' | 'unset';
  height?: number;
  ariaLabel?: string;
}

/**
 * Pure inline SVG bullet gauge showing MTD revenue progress vs. expected calendar pace.
 */
export const TargetPacingBulletSvg: React.FC<TargetPacingBulletSvgProps> = React.memo(
  ({ actualPct, expectedPct, status, height = 12, ariaLabel }) => {
    const clampedActual = Math.max(0, Math.min(100, Number.isFinite(actualPct) ? actualPct : 0));
    const hasExpected = typeof expectedPct === 'number' && Number.isFinite(expectedPct) && expectedPct > 0;
    const clampedExpected = hasExpected ? Math.max(1, Math.min(99, expectedPct!)) : 0;

    const fill =
      status === 'achieved' || status === 'on_track'
        ? CHART_COLORS.emerald
        : status === 'watch'
        ? CHART_COLORS.amber
        : status === 'behind'
        ? CHART_COLORS.rose
        : CHART_COLORS.slateMuted;

    const trackY = Math.round((height - 6) / 2);

    return (
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 200 ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={ariaLabel || `Target pacing ${clampedActual.toFixed(1)}%`}
        className="block w-full overflow-visible"
      >
        <rect x="0" y={trackY} width="200" height="6" rx="3" fill={CHART_COLORS.track} />
        {clampedActual > 0 && (
          <rect
            x="0"
            y={trackY}
            width={(clampedActual / 100) * 200}
            height="6"
            rx="3"
            fill={fill}
          />
        )}
        {hasExpected && (
          <line
            x1={(clampedExpected / 100) * 200}
            x2={(clampedExpected / 100) * 200}
            y1={0}
            y2={height}
            stroke="#0F172A"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        )}
      </svg>
    );
  }
);

TargetPacingBulletSvg.displayName = 'TargetPacingBulletSvg';

interface InlineMicroBarSvgProps {
  pct: number;
  tone?: 'blue' | 'emerald' | 'amber' | 'rose' | 'slate';
  width?: number;
  height?: number;
  ariaLabel?: string;
}

/**
 * Compact inline horizontal SVG bar for tabular share %, margin %, or stock fill readouts.
 */
export const InlineMicroBarSvg: React.FC<InlineMicroBarSvgProps> = React.memo(
  ({ pct, tone = 'blue', width = 56, height = 6, ariaLabel }) => {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
    const fill =
      tone === 'emerald'
        ? CHART_COLORS.emerald
        : tone === 'amber'
        ? CHART_COLORS.amber
        : tone === 'rose'
        ? CHART_COLORS.rose
        : tone === 'slate'
        ? CHART_COLORS.slate
        : CHART_COLORS.blue;

    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel || `${clamped.toFixed(0)}%`}
        className="inline-block align-middle shrink-0"
      >
        <rect x="0" y="0" width={width} height={height} rx={height / 2} fill={CHART_COLORS.track} />
        {clamped > 0 && (
          <rect
            x="0"
            y="0"
            width={Math.max(2, (clamped / 100) * width)}
            height={height}
            rx={height / 2}
            fill={fill}
          />
        )}
      </svg>
    );
  }
);

InlineMicroBarSvg.displayName = 'InlineMicroBarSvg';

interface InlineSparklineSvgProps {
  values: number[];
  stroke?: string;
  width?: number;
  height?: number;
  ariaLabel?: string;
}

/**
 * Lightweight zero-dependency SVG sparkline for summary tiles and dense scorecards.
 */
export const InlineSparklineSvg: React.FC<InlineSparklineSvgProps> = React.memo(
  ({ values, stroke = CHART_COLORS.blue, width = 72, height = 22, ariaLabel }) => {
    if (!values || values.length < 2) {
      return (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
          className="inline-block shrink-0 opacity-40"
        >
          <line
            x1="0"
            x2={width}
            y1={height / 2}
            y2={height / 2}
            stroke={CHART_COLORS.grid}
            strokeWidth="1.5"
            strokeDasharray="2 2"
          />
        </svg>
      );
    }

    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const padY = 2;
    const usableH = height - padY * 2;
    const pts = values.map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = padY + usableH - ((v - min) / span) * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

    const areaPts = `0,${height} ${pts.join(' ')} ${width},${height}`;

    return (
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel || 'Trend sparkline'}
        className="inline-block shrink-0 overflow-visible"
      >
        <polygon points={areaPts} fill={stroke} fillOpacity="0.1" />
        <polyline
          points={pts.join(' ')}
          fill="none"
          stroke={stroke}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
);

InlineSparklineSvg.displayName = 'InlineSparklineSvg';

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: {
    fullLabel?: string;
    label?: string;
    pct?: number;
    orders?: number;
    avgBasket?: number;
  };
}

interface FinancialTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
  currency?: string;
  valueKind?: ChartValueKind;
  secondaryKind?: ChartValueKind;
  primaryKey?: string;
  secondaryKey?: string;
  clickHint?: string;
}

export const FinancialChartTooltip: React.FC<FinancialTooltipProps> = ({
  active,
  payload,
  label,
  currency = 'KES',
  valueKind = 'currency',
  secondaryKind,
  primaryKey = 'primary',
  secondaryKey = 'secondary',
  clickHint,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const heading = payload[0]?.payload?.fullLabel || payload[0]?.payload?.label || label || '';

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-lg px-3 py-2 text-xs text-slate-900 max-w-[260px]">
      {heading && (
        <p className="font-semibold text-slate-900 mb-1.5 pb-1 border-b border-slate-100 truncate">
          {heading}
        </p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const val = Number(entry.value ?? 0);
          const isSecondary =
            secondaryKind !== undefined &&
            (entry.dataKey === secondaryKey || (primaryKey !== secondaryKey && idx > 0));
          const kind = isSecondary ? secondaryKind : valueKind;
          return (
            <div key={`${entry.name || entry.dataKey || idx}`} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-slate-600 truncate">
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: entry.color || CHART_COLORS.blue }}
                  aria-hidden="true"
                />
                <span className="truncate">{entry.name || entry.dataKey}</span>
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                {formatChartMetricValue(val, kind, currency)}
              </span>
            </div>
          );
        })}
      </div>
      {clickHint && (
        <p className="text-[10px] text-slate-500 mt-1.5 pt-1 border-t border-slate-100">
          {clickHint}
        </p>
      )}
    </div>
  );
};
