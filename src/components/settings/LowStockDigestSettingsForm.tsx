import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Mail,
  Plus,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import {
  BusinessLowStockDigestSettings,
  LowStockDigestDispatch,
  LowStockDigestSnapshot,
} from '../../types';
import {
  fetchLowStockDigestHistoryFromServer,
  sendLowStockDigestOnServer,
} from '../../lib/retailOpsService';

const COMMON_TIMEZONES = [
  'Africa/Nairobi',
  'Africa/Kampala',
  'Africa/Dar_es_Salaam',
  'Africa/Kigali',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'UTC',
];

function fmtMoney(currency: string, n: number): string {
  return `${currency} ${Number(n || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const LowStockDigestSettingsForm: React.FC = () => {
  const {
    currentBusiness,
    currentUser,
    locations,
    updateLowStockDigestSettings,
    can,
    isSuperAdmin,
    showToast,
  } = usePos();
  const canManage = can('manageStoreSettings') || isSuperAdmin;
  const savedCfg = currentBusiness?.lowStockDigestSettings;
  const isDemo = currentBusiness?.id === 'biz-demo';

  const [enabled, setEnabled] = useState<boolean>(Boolean(savedCfg?.enabled));
  const [dailyEmailHour, setDailyEmailHour] = useState<number>(
    Number.isFinite(savedCfg?.dailyEmailHour) ? Number(savedCfg?.dailyEmailHour) : 7
  );
  const [timezone, setTimezone] = useState<string>(savedCfg?.timezone || 'Africa/Nairobi');
  const [useOverrideThreshold, setUseOverrideThreshold] = useState<boolean>(
    Boolean(savedCfg?.useOverrideThreshold)
  );
  const [defaultThreshold, setDefaultThreshold] = useState<number>(
    Number.isFinite(savedCfg?.defaultThreshold) ? Number(savedCfg?.defaultThreshold) : 5
  );
  const [includeOutOfStockOnly, setIncludeOutOfStockOnly] = useState<boolean>(
    Boolean(savedCfg?.includeOutOfStockOnly)
  );
  const [sendOnlyWhenAlertsExist, setSendOnlyWhenAlertsExist] = useState<boolean>(
    savedCfg?.sendOnlyWhenAlertsExist !== false
  );
  const [maxItemsPerBranch, setMaxItemsPerBranch] = useState<number>(
    Number.isFinite(savedCfg?.maxItemsPerBranch) ? Number(savedCfg?.maxItemsPerBranch) : 25
  );
  const [includeExpiringBatches, setIncludeExpiringBatches] = useState<boolean>(
    savedCfg?.includeExpiringBatches !== false
  );
  const [expiryWarningDays, setExpiryWarningDays] = useState<number>(
    Number.isFinite(savedCfg?.expiryWarningDays) ? Number(savedCfg?.expiryWarningDays) : 30
  );
  const [expiryUrgentDays, setExpiryUrgentDays] = useState<number>(
    Number.isFinite(savedCfg?.expiryUrgentDays) ? Number(savedCfg?.expiryUrgentDays) : 7
  );
  const [recipientEmails, setRecipientEmails] = useState<string[]>(
    savedCfg?.recipientEmails && savedCfg.recipientEmails.length > 0
      ? savedCfg.recipientEmails
      : currentBusiness?.ownerEmail
      ? [currentBusiness.ownerEmail]
      : []
  );
  const [emailInput, setEmailInput] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSendingNow, setIsSendingNow] = useState(false);
  const [previewSnapshot, setPreviewSnapshot] = useState<LowStockDigestSnapshot | null>(null);
  const [history, setHistory] = useState<LowStockDigestDispatch[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  useEffect(() => {
    const cfg = currentBusiness?.lowStockDigestSettings;
    setEnabled(Boolean(cfg?.enabled));
    setDailyEmailHour(Number.isFinite(cfg?.dailyEmailHour) ? Number(cfg?.dailyEmailHour) : 7);
    setTimezone(cfg?.timezone || 'Africa/Nairobi');
    setUseOverrideThreshold(Boolean(cfg?.useOverrideThreshold));
    setDefaultThreshold(
      Number.isFinite(cfg?.defaultThreshold) ? Number(cfg?.defaultThreshold) : 5
    );
    setIncludeOutOfStockOnly(Boolean(cfg?.includeOutOfStockOnly));
    setSendOnlyWhenAlertsExist(cfg?.sendOnlyWhenAlertsExist !== false);
    setMaxItemsPerBranch(
      Number.isFinite(cfg?.maxItemsPerBranch) ? Number(cfg?.maxItemsPerBranch) : 25
    );
    setIncludeExpiringBatches(cfg?.includeExpiringBatches !== false);
    setExpiryWarningDays(
      Number.isFinite(cfg?.expiryWarningDays) ? Number(cfg?.expiryWarningDays) : 30
    );
    setExpiryUrgentDays(
      Number.isFinite(cfg?.expiryUrgentDays) ? Number(cfg?.expiryUrgentDays) : 7
    );
    setRecipientEmails(
      cfg?.recipientEmails && cfg.recipientEmails.length > 0
        ? cfg.recipientEmails
        : currentBusiness?.ownerEmail
        ? [currentBusiness.ownerEmail]
        : []
    );
  }, [currentBusiness?.id, currentBusiness?.lowStockDigestSettings, currentBusiness?.ownerEmail]);

  const loadHistory = useCallback(async () => {
    if (!currentBusiness?.id || currentBusiness.id === 'biz-demo') {
      setHistory([]);
      return;
    }
    setIsLoadingHistory(true);
    try {
      const items = await fetchLowStockDigestHistoryFromServer(currentBusiness.id);
      setHistory(items.slice(0, 6));
    } finally {
      setIsLoadingHistory(false);
    }
  }, [currentBusiness?.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const resolvePendingRecipients = (): string[] => {
    const pendingEmail = emailInput.trim().toLowerCase();
    let nextEmails = [...recipientEmails];
    if (
      pendingEmail &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pendingEmail) &&
      !nextEmails.includes(pendingEmail)
    ) {
      nextEmails = [...nextEmails, pendingEmail].slice(0, 10);
      setRecipientEmails(nextEmails);
      setEmailInput('');
    }
    return nextEmails;
  };

  const handleAddEmail = () => {
    const clean = emailInput.trim().toLowerCase();
    if (!clean) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      showToast('Enter a valid email address.', 'warning');
      return;
    }
    if (recipientEmails.length >= 10) {
      showToast('Maximum of 10 recipient email addresses supported.', 'warning');
      return;
    }
    if (!recipientEmails.includes(clean)) {
      setRecipientEmails((prev) => [...prev, clean]);
    }
    setEmailInput('');
  };

  const handleRemoveEmail = (email: string) => {
    setRecipientEmails((prev) => prev.filter((e) => e !== email));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) {
      showToast('Only store owners or managers can update low-stock digest rules.', 'warning');
      return;
    }
    setIsSaving(true);
    try {
      const nextEmails = resolvePendingRecipients();
      const safeWarning = Math.max(7, Math.min(180, Math.floor(expiryWarningDays || 30)));
      const safeUrgent = Math.max(1, Math.min(safeWarning, Math.floor(expiryUrgentDays || 7)));
      const payload: BusinessLowStockDigestSettings = {
        enabled,
        dailyEmailHour,
        timezone,
        recipientEmails: nextEmails,
        useOverrideThreshold,
        defaultThreshold,
        includeOutOfStockOnly,
        sendOnlyWhenAlertsExist,
        maxItemsPerBranch,
        includeExpiringBatches,
        expiryWarningDays: safeWarning,
        expiryUrgentDays: safeUrgent,
      };
      await updateLowStockDigestSettings(payload);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreview = async () => {
    if (!currentBusiness?.id || isDemo) {
      showToast('Live low-stock preview is unavailable for demo stores.', 'warning');
      return;
    }
    setIsPreviewing(true);
    try {
      const safeWarning = Math.max(7, Math.min(180, Math.floor(expiryWarningDays || 30)));
      const safeUrgent = Math.max(1, Math.min(safeWarning, Math.floor(expiryUrgentDays || 7)));
      const res = await sendLowStockDigestOnServer({
        businessId: currentBusiness.id,
        dryRun: true,
        settingsOverride: {
          useOverrideThreshold,
          defaultThreshold,
          includeOutOfStockOnly,
          maxItemsPerBranch,
          timezone,
          includeExpiringBatches,
          expiryWarningDays: safeWarning,
          expiryUrgentDays: safeUrgent,
        },
      });
      if (res.ok && res.snapshot) {
        setPreviewSnapshot(res.snapshot);
      } else {
        showToast(res.error || 'Could not preview low-stock digest.', 'error');
      }
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleSendNow = async () => {
    if (!currentBusiness?.id || isDemo) {
      showToast('Live email dispatch is unavailable for demo stores.', 'warning');
      return;
    }
    const nextEmails = resolvePendingRecipients();
    if (nextEmails.length === 0) {
      showToast('Add at least one valid recipient email first.', 'warning');
      return;
    }
    setIsSendingNow(true);
    try {
      const safeWarning = Math.max(7, Math.min(180, Math.floor(expiryWarningDays || 30)));
      const safeUrgent = Math.max(1, Math.min(safeWarning, Math.floor(expiryUrgentDays || 7)));
      const res = await sendLowStockDigestOnServer({
        businessId: currentBusiness.id,
        dryRun: false,
        recipients: nextEmails,
        dispatchedByName: currentUser?.name || currentBusiness.ownerName || 'Store Manager',
        settingsOverride: {
          useOverrideThreshold,
          defaultThreshold,
          includeOutOfStockOnly,
          maxItemsPerBranch,
          timezone,
          includeExpiringBatches,
          expiryWarningDays: safeWarning,
          expiryUrgentDays: safeUrgent,
        },
      });
      if (res.snapshot) {
        setPreviewSnapshot(res.snapshot);
      }
      if (res.ok) {
        showToast(
          `Low-stock digest sent to ${nextEmails.length} recipient${nextEmails.length === 1 ? '' : 's'}.`,
          'success'
        );
        void loadHistory();
      } else {
        showToast(res.error || 'Failed to send low-stock digest email.', 'error');
        void loadHistory();
      }
    } finally {
      setIsSendingNow(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            disabled={!canManage}
            className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
          />
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Enable Automated Daily Low-Stock Digest
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Emails a single multi-branch summary across all {locations.length} active branch
              {locations.length === 1 ? '' : 'es'} via Resend once per day.
            </div>
          </div>
        </label>

        <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
          <input
            type="checkbox"
            checked={sendOnlyWhenAlertsExist}
            onChange={(e) => setSendOnlyWhenAlertsExist(e.target.checked)}
            disabled={!canManage}
            className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
          />
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Send Only When Alerts Exist
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Skip the email when every tracked SKU across all active branches is above threshold.
            </div>
          </div>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>Daily Dispatch Hour</span>
          </label>
          <select
            value={dailyEmailHour}
            onChange={(e) => setDailyEmailHour(Number(e.target.value))}
            disabled={!canManage}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
          >
            {Array.from({ length: 24 }, (_, hr) => (
              <option key={hr} value={hr}>
                {String(hr).padStart(2, '0')}:00 Local Time
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Store Timezone
          </label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            disabled={!canManage}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100"
          >
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Max Items / Branch
          </label>
          <input
            type="number"
            min={5}
            max={100}
            value={maxItemsPerBranch}
            onChange={(e) =>
              setMaxItemsPerBranch(Math.max(5, Math.min(100, Number(e.target.value) || 25)))
            }
            disabled={!canManage}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={useOverrideThreshold}
            onChange={(e) => setUseOverrideThreshold(e.target.checked)}
            disabled={!canManage}
            className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
          />
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Override Per-Item Reorder Point
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Apply one threshold to every SKU
            </div>
          </div>
        </label>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {useOverrideThreshold ? 'Uniform Threshold (≤ units)' : 'Fallback Threshold (if unset)'}
          </label>
          <input
            type="number"
            min={0}
            max={100000}
            value={defaultThreshold}
            onChange={(e) =>
              setDefaultThreshold(Math.max(0, Math.min(100000, Number(e.target.value) || 0)))
            }
            disabled={!canManage}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
          />
        </div>

        <label className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 cursor-pointer">
          <input
            type="checkbox"
            checked={includeOutOfStockOnly}
            onChange={(e) => setIncludeOutOfStockOnly(e.target.checked)}
            disabled={!canManage}
            className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
          />
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Out-of-stock only (≤ 0)
          </span>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={includeExpiringBatches}
            onChange={(e) => setIncludeExpiringBatches(e.target.checked)}
            disabled={!canManage}
            className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
          />
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Include Expiring Batches (FEFO)
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Flag expired & near-expiry stock in the daily digest
            </div>
          </div>
        </label>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Warning Window (days)
          </label>
          <input
            type="number"
            min={7}
            max={180}
            value={expiryWarningDays}
            onChange={(e) => {
              const nextWarn = Math.max(7, Math.min(180, Number(e.target.value) || 30));
              setExpiryWarningDays(nextWarn);
              if (expiryUrgentDays > nextWarn) setExpiryUrgentDays(nextWarn);
            }}
            disabled={!canManage || !includeExpiringBatches}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 disabled:opacity-50"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            Urgent Tier (≤ days)
          </label>
          <input
            type="number"
            min={1}
            max={Math.max(1, expiryWarningDays)}
            value={expiryUrgentDays}
            onChange={(e) =>
              setExpiryUrgentDays(
                Math.max(1, Math.min(Math.max(1, expiryWarningDays), Number(e.target.value) || 7))
              )
            }
            disabled={!canManage || !includeExpiringBatches}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 disabled:opacity-50"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
          <Mail className="w-3.5 h-3.5 text-slate-400" />
          <span>Digest Recipients ({recipientEmails.length}/10)</span>
        </label>
        <div className="flex gap-2">
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddEmail();
              }
            }}
            disabled={!canManage}
            placeholder="buyer@yourstore.co.ke"
            className="flex-1 px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleAddEmail}
            disabled={!canManage}
            className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        {recipientEmails.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {recipientEmails.map((em) => (
              <div
                key={em}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-200"
              >
                <span>{em}</span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => handleRemoveEmail(em)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    aria-label={`Remove ${em}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {previewSnapshot && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              {previewSnapshot.totalFlaggedCount > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>
                Live Multi-Branch Snapshot ({previewSnapshot.branchesWithAlerts}/
                {previewSnapshot.totalActiveBranches} branches flagged)
              </span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {previewSnapshot.totalOutOfStockCount} out · {previewSnapshot.totalLowStockCount} low ·
              Est. {fmtMoney(previewSnapshot.currency, previewSnapshot.totalEstimatedRestockCost)}
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {previewSnapshot.branches.map((branch) => (
              <div
                key={branch.locationId}
                className="py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {branch.locationName}
                  {branch.locationCode ? ` (${branch.locationCode})` : ''}
                </span>
                {branch.totalFlaggedCount === 0 ? (
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    All stocked
                  </span>
                ) : (
                  <span className="text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      {branch.outOfStockCount} out
                    </span>
                    {' · '}
                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                      {branch.lowStockCount} low
                    </span>
                    {branch.truncatedCount > 0 ? ` (+${branch.truncatedCount} omitted)` : ''}
                  </span>
                )}
              </div>
            ))}
          </div>

          {previewSnapshot.expirySummary && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                FEFO Batch Expiry Watchlist (≤ {previewSnapshot.expirySummary.warningDays}d · urgent ≤ {previewSnapshot.expirySummary.urgentDays}d)
              </span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                  {previewSnapshot.expirySummary.totalExpiredCount} expired
                </span>
                {' · '}
                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                  {previewSnapshot.expirySummary.totalUrgentCount} urgent
                </span>
                {' · '}
                {previewSnapshot.expirySummary.totalWarningCount} expiring · At risk{' '}
                {fmtMoney(previewSnapshot.currency, previewSnapshot.expirySummary.totalAtRiskValue)}
              </span>
            </div>
          )}
        </div>
      )}

      {canManage && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePreview}
              disabled={isPreviewing || isSendingNow || isDemo}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
            >
              {isPreviewing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>Preview Alerts</span>
            </button>
            <button
              type="button"
              onClick={handleSendNow}
              disabled={isSendingNow || isPreviewing || isDemo}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              {isSendingNow ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{isSendingNow ? 'Sending...' : 'Send Digest Now'}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Digest Rules'}</span>
          </button>
        </div>
      )}

      {(isLoadingHistory || history.length > 0) && (
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Recent Digest Deliveries
          </div>
          {isLoadingHistory ? (
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Loading history...</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {history.map((entry) => (
                <div
                  key={entry.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`font-semibold uppercase ${
                        entry.status === 'sent'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : entry.status === 'skipped'
                          ? 'text-slate-500'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {entry.status}
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {entry.dateKey}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      ({entry.triggerType}) · {entry.totalFlaggedCount} flagged across{' '}
                      {entry.branchesWithAlerts}/{entry.totalActiveBranches} branches
                      {((entry.totalExpiredBatchCount || 0) > 0 ||
                        (entry.totalExpiringBatchCount || 0) > 0) &&
                        ` · ${entry.totalExpiredBatchCount || 0} expired, ${
                          entry.totalExpiringBatchCount || 0
                        } expiring`}
                    </span>
                  </div>
                  <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">
                    {entry.recipients.length} recipient{entry.recipients.length === 1 ? '' : 's'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </form>
  );
};
