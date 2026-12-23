import React, { useMemo, useState } from 'react';
import { AlertTriangle, CloudOff, RefreshCw, ArrowRight, CheckCircle2 } from 'lucide-react';
import { usePos } from '../../context/PosContext';

interface ShiftStatusBannerProps {
  onViewHistory?: () => void;
  compact?: boolean;
  className?: string;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const ShiftStatusBanner: React.FC<ShiftStatusBannerProps> = ({
  onViewHistory,
  compact = false,
  className = '',
}) => {
  const {
    shiftHistory,
    currentLocation,
    currentCashier,
    currentUser,
    isSuperAdmin,
    isOnline,
    syncPendingShiftsNow,
    showToast,
  } = usePos();
  const [isSyncing, setIsSyncing] = useState(false);

  const currency = currentLocation?.currency || 'KES';
  const role = currentCashier?.role || currentUser?.role || 'cashier';
  const isManagerOrOwner =
    isSuperAdmin || role === 'business_owner' || role === 'manager' || role === 'supervisor';

  const summary = useMemo(() => {
    const unsyncedCount = shiftHistory.filter((s) => Boolean(s.isPendingCloudSync)).length;
    const interruptedCount = shiftHistory.filter((s) => s.status === 'interrupted').length;

    const cutoff = Date.now() - SEVEN_DAYS_MS;
    const recentWithVariance = shiftHistory.filter((s) => {
      if (s.status !== 'closed') return false;
      const closedMs = s.closedAt ? Date.parse(s.closedAt) : 0;
      if (closedMs > 0 && closedMs < cutoff) return false;
      return typeof s.cashVariance === 'number' && Math.abs(s.cashVariance) >= 0.01;
    });

    const netVariance = Number(
      recentWithVariance.reduce((sum, s) => sum + (s.cashVariance || 0), 0).toFixed(2)
    );

    return {
      unsyncedCount,
      interruptedCount,
      varianceCount: recentWithVariance.length,
      netVariance,
    };
  }, [shiftHistory]);

  const showUnsynced = summary.unsyncedCount > 0;
  const showVariance = isManagerOrOwner && summary.varianceCount > 0;
  const showInterrupted = isManagerOrOwner && summary.interruptedCount > 0;

  if (!showUnsynced && !showVariance && !showInterrupted) {
    return null;
  }

  const handleSyncNow = async () => {
    if (isSyncing) return;
    if (!isOnline) {
      showToast('Device is offline. Pending shifts will sync automatically once connected.', 'info');
      return;
    }
    setIsSyncing(true);
    try {
      const synced = await syncPendingShiftsNow();
      if (synced > 0) {
        showToast(`Synced ${synced} pending shift${synced === 1 ? '' : 's'} to cloud.`, 'success');
      } else {
        showToast('Could not sync pending shifts right now. Will retry automatically.', 'warning');
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const tone = showUnsynced || showInterrupted
    ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-100'
    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100';

  const parts: React.ReactNode[] = [];
  if (showUnsynced) {
    parts.push(
      <span key="unsynced" className="inline-flex items-center gap-1.5 font-semibold">
        <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>
          {summary.unsyncedCount} shift{summary.unsyncedCount === 1 ? '' : 's'} pending cloud sync
        </span>
      </span>
    );
  }
  if (showInterrupted) {
    parts.push(
      <span key="interrupted" className="inline-flex items-center gap-1.5 font-semibold">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>
          {summary.interruptedCount} interrupted shift{summary.interruptedCount === 1 ? '' : 's'} awaiting resolution
        </span>
      </span>
    );
  }
  if (showVariance) {
    const isShort = summary.netVariance < 0;
    const isBalanced = Math.abs(summary.netVariance) < 0.01;
    parts.push(
      <span key="variance" className="inline-flex items-center gap-1.5 font-medium">
        {isBalanced ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        ) : (
          <AlertTriangle
            className={`w-3.5 h-3.5 shrink-0 ${
              isShort ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'
            }`}
          />
        )}
        <span>
          {summary.varianceCount} shift{summary.varianceCount === 1 ? '' : 's'} with variance (7d):{' '}
          <strong
            className={`font-mono tabular-nums ${
              isBalanced
                ? 'text-emerald-700 dark:text-emerald-400'
                : isShort
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-blue-700 dark:text-blue-400'
            }`}
          >
            {summary.netVariance > 0 ? '+' : ''}
            {currency} {summary.netVariance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </strong>
        </span>
      </span>
    );
  }

  return (
    <div
      className={`border rounded-xl ${compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-2.5 text-xs'} flex flex-wrap items-center justify-between gap-2 ${tone} ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
        {parts.map((part, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && (
              <span aria-hidden="true" className="opacity-35 select-none">
                ·
              </span>
            )}
            {part}
          </React.Fragment>
        ))}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {showUnsynced && (
          <button
            type="button"
            onClick={handleSyncNow}
            disabled={isSyncing}
            className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-[11px] transition cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
          </button>
        )}
        {onViewHistory && showVariance && (
          <button
            type="button"
            onClick={onViewHistory}
            className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] rounded-lg bg-white/80 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-semibold text-[11px] transition cursor-pointer whitespace-nowrap"
          >
            <span>Review History</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
};
