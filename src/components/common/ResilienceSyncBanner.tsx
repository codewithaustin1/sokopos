import React, { useEffect, useState } from 'react';
import { DatabaseBackup, PauseCircle, RefreshCw } from 'lucide-react';
import { usePos } from '../../context/PosContext';

interface ResilienceSyncBannerProps {
  variant?: 'strip' | 'card';
  showMirrorUtility?: boolean;
  className?: string;
}

function formatCountdownMmSs(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function formatMirrorTime(timestamp: number | string | null): string | null {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const ResilienceSyncBanner: React.FC<ResilienceSyncBannerProps> = ({
  variant = 'strip',
  showMirrorUtility = false,
  className = '',
}) => {
  const {
    isOnline,
    syncStatus,
    inventorySource,
    r2MirrorLastSyncedAt,
    isFirestoreQuotaPaused,
    firestoreQuotaCooldownUntilMs,
    pausedAtomicSalesCount,
    retryPausedSyncNow,
    syncR2InventoryMirrorNow,
    isDemoSession,
  } = usePos();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isRetryingSync, setIsRetryingSync] = useState<boolean>(false);
  const [isWarmingMirror, setIsWarmingMirror] = useState<boolean>(false);

  const hasCooldown = Boolean(
    firestoreQuotaCooldownUntilMs && firestoreQuotaCooldownUntilMs > nowMs
  );

  useEffect(() => {
    if (!firestoreQuotaCooldownUntilMs || firestoreQuotaCooldownUntilMs <= Date.now()) {
      return;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= firestoreQuotaCooldownUntilMs) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [firestoreQuotaCooldownUntilMs]);

  if (isDemoSession) {
    return null;
  }

  const remainingMs = firestoreQuotaCooldownUntilMs
    ? Math.max(0, firestoreQuotaCooldownUntilMs - nowMs)
    : 0;
  const isQuotaAlert = isFirestoreQuotaPaused || pausedAtomicSalesCount > 0 || hasCooldown;
  const isR2Fallback = inventorySource === 'r2_mirror';
  const shouldShowAlert = isOnline && (isQuotaAlert || isR2Fallback);
  const formattedMirrorTime = formatMirrorTime(r2MirrorLastSyncedAt);

  if (!shouldShowAlert && !showMirrorUtility) {
    return null;
  }

  const handleRetrySync = async () => {
    if (isRetryingSync || !isOnline) return;
    setIsRetryingSync(true);
    try {
      await retryPausedSyncNow();
    } finally {
      setIsRetryingSync(false);
    }
  };

  const handleWarmMirror = async () => {
    if (isWarmingMirror || !isOnline) return;
    setIsWarmingMirror(true);
    try {
      await syncR2InventoryMirrorNow();
    } finally {
      setIsWarmingMirror(false);
    }
  };

  const isBusy = isRetryingSync || syncStatus === 'syncing';

  return (
    <div className={`space-y-2.5 shrink-0 ${className}`}>
      {shouldShowAlert && (
        <div
          id={variant === 'card' ? 'resilience-sync-card' : 'resilience-sync-strip'}
          role="status"
          aria-live="polite"
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
            isQuotaAlert
              ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50/90 dark:bg-amber-950/35 text-amber-950 dark:text-amber-100'
              : 'border-blue-200 dark:border-blue-800/70 bg-blue-50/80 dark:bg-blue-950/35 text-slate-900 dark:text-slate-100'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            {isQuotaAlert ? (
              <PauseCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <DatabaseBackup className="w-4 h-4 text-[#1d4ed8] dark:text-blue-400 shrink-0 mt-0.5 sm:mt-0" />
            )}

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <span className="font-bold whitespace-nowrap">
                {isQuotaAlert ? 'Firestore quota cooldown' : 'R2 Mirror Active'}
              </span>

              {isQuotaAlert ? (
                <>
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                  <span className="tabular-nums">
                    {pausedAtomicSalesCount > 0 ? (
                      <>
                        <span className="font-mono font-bold tabular-nums">
                          {pausedAtomicSalesCount}
                        </span>{' '}
                        queued {pausedAtomicSalesCount === 1 ? 'sale' : 'sales'} safely paused
                      </>
                    ) : (
                      'Queued sales & catalog writes safely paused locally'
                    )}
                  </span>
                  {remainingMs > 0 && (
                    <>
                      <span aria-hidden="true" className="opacity-40">
                        ·
                      </span>
                      <span className="tabular-nums">
                        Auto-resumes in{' '}
                        <span className="font-mono font-bold tabular-nums">
                          {formatCountdownMmSs(remainingMs)}
                        </span>
                      </span>
                    </>
                  )}
                  {isR2Fallback && (
                    <>
                      <span aria-hidden="true" className="opacity-40">
                        ·
                      </span>
                      <span className="font-semibold">
                        R2 Mirror Active{formattedMirrorTime ? ` (${formattedMirrorTime})` : ''}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                  <span>
                    Serving backed-up catalog until Firestore sync resumes
                    {formattedMirrorTime ? ` (Snapshot ${formattedMirrorTime})` : ''}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            id="btn-retry-paused-sync"
            onClick={() => void handleRetrySync()}
            disabled={isBusy || !isOnline}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
              isQuotaAlert
                ? 'border-amber-300 dark:border-amber-700 bg-white dark:bg-amber-950/60 text-amber-950 dark:text-amber-100 hover:bg-amber-100/70 dark:hover:bg-amber-900/50'
                : 'border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 text-[#1d4ed8] dark:text-blue-300 hover:bg-blue-100/60 dark:hover:bg-blue-900/40'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            <span>{isBusy ? 'Retrying...' : 'Retry Sync Now'}</span>
          </button>
        </div>
      )}

      {showMirrorUtility && (
        <div
          id="r2-mirror-utility-card"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <DatabaseBackup className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Cloudflare R2 Inventory Fallback Mirror
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {isR2Fallback
                  ? 'Currently serving read fallback from R2 snapshot'
                  : 'Standby failover mirror ready for catalog & search during Firestore cooldowns'}
                {formattedMirrorTime ? ` · Last snapshot ${formattedMirrorTime}` : ' · Pending first snapshot'}
              </p>
            </div>
          </div>

          <button
            type="button"
            id="btn-sync-r2-mirror"
            onClick={() => void handleWarmMirror()}
            disabled={isWarmingMirror || !isOnline}
            className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isWarmingMirror ? 'animate-spin' : ''}`} />
            <span>{isWarmingMirror ? 'Syncing Mirror...' : 'Sync R2 Mirror'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
