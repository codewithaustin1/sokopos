import React, { useState } from 'react';
import {
  Mail,
  Send,
  Eye,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
} from 'lucide-react';
import {
  PublicSubscriptionExpiryAlertConfig,
  SubscriptionAlertSweepSummary,
  SentMilestoneMarker,
  formatAlertSkipReason,
} from '../../utils/subscriptionExpiryAlertsApi';

interface SubscriptionExpiryAlertsPanelProps {
  config: PublicSubscriptionExpiryAlertConfig | null;
  isLoading: boolean;
  error: string | null;
  isUpdatingGlobal: boolean;
  isRunningSweep: boolean;
  lastSweepSummary: SubscriptionAlertSweepSummary | null;
  onRefresh: () => void;
  onToggleGlobal: (nextEnabled: boolean) => void;
  onRunSweep: (dryRun: boolean) => void;
}

export const SubscriptionExpiryAlertsPanel: React.FC<SubscriptionExpiryAlertsPanelProps> = ({
  config,
  isLoading,
  error,
  isUpdatingGlobal,
  isRunningSweep,
  lastSweepSummary,
  onRefresh,
  onToggleGlobal,
  onRunSweep,
}) => {
  const [showLog, setShowLog] = useState(false);

  const globalEnabled = config?.globalEnabled ?? true;
  const resendConfigured = config?.resendConfigured ?? false;
  const disabledTenantCount = config
    ? Object.values(config.tenantToggles || {}).filter((t) => t && t.enabled === false).length
    : 0;

  const previewItems = lastSweepSummary
    ? lastSweepSummary.results.filter(
        (r) =>
          r.action === 'would_send' ||
          r.action === 'sent' ||
          r.action === 'failed' ||
          r.reason === 'email_unverified' ||
          r.reason === 'account_not_found' ||
          r.reason === 'tenant_disabled' ||
          r.reason === 'global_paused'
      )
    : [];

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <Mail className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Automated Expiry Emails (Resend)
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            {isLoading && !config ? (
              <span className="text-slate-400 dark:text-slate-500">Checking status…</span>
            ) : resendConfigured ? (
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                Resend Ready
              </span>
            ) : (
              <span className="font-medium text-amber-700 dark:text-amber-400">
                RESEND_API_KEY Not Configured
              </span>
            )}
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              50% elapsed · 75% elapsed · 24h before expiry
            </span>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Checks every 15 minutes and sends reminders strictly to{' '}
            <strong className="font-medium text-slate-700 dark:text-slate-300">
              verified tenant owner emails
            </strong>
            . Toggle individual stores on or off below.
            {disabledTenantCount > 0 && (
              <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 ml-1">
                ({disabledTenantCount} paused per tenant)
              </span>
            )}
            {config?.lastRunAt && (
              <span className="text-slate-400 dark:text-slate-500 ml-1.5 font-mono tabular-nums">
                · Last check:{' '}
                {new Date(config.lastRunAt).toLocaleString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 flex items-center gap-2.5">
            <div className="text-right">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                {globalEnabled ? 'Auto Emails: ON' : 'Auto Emails: OFF'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {globalEnabled ? 'Master schedule active' : 'Paused globally'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={globalEnabled}
              aria-label="Toggle automated subscription expiry emails globally"
              disabled={isUpdatingGlobal || !config}
              onClick={() => onToggleGlobal(!globalEnabled)}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-1 dark:focus:ring-offset-slate-900 disabled:opacity-50 ${
                globalEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-slate-300 dark:bg-slate-700 hover:bg-slate-400 dark:hover:bg-slate-600'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition duration-200 ${
                  globalEnabled ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <button
            type="button"
            disabled={isRunningSweep || isLoading || !config}
            onClick={() => onRunSweep(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap"
          >
            {isRunningSweep ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Eye className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Preview Due</span>
          </button>

          <button
            type="button"
            disabled={isRunningSweep || isLoading || !config || !resendConfigured || !globalEnabled}
            onClick={() => onRunSweep(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-medium text-white transition cursor-pointer whitespace-nowrap"
            title={
              !resendConfigured
                ? 'Configure RESEND_API_KEY on the server to send live emails'
                : !globalEnabled
                  ? 'Turn Auto Emails ON to run a live send'
                  : 'Send due expiry emails to eligible verified tenants now'
            }
          >
            {isRunningSweep ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Send className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Send Due Emails</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition cursor-pointer disabled:opacity-50"
            title="Refresh expiry email status"
            aria-label="Refresh expiry email status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 sm:px-5 py-2.5 border-t border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {lastSweepSummary && (
        <div className="px-4 sm:px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {lastSweepSummary.dryRun ? 'Dry-Run Preview' : 'Last Manual Sweep'}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {lastSweepSummary.dryRun
                  ? `${lastSweepSummary.wouldSendCount} ready to send`
                  : `${lastSweepSummary.sentCount} sent`}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {lastSweepSummary.skippedCount} skipped
              </span>
              {lastSweepSummary.failedCount > 0 && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400">
                    {lastSweepSummary.failedCount} failed
                  </span>
                </>
              )}
            </div>
          </div>

          {previewItems.length > 0 && (
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs max-h-48 overflow-y-auto modal-scrollbar">
              {previewItems.map((item) => (
                <div
                  key={`${item.businessId}-${item.milestone || 'none'}`}
                  className="py-1.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-x-2 min-w-0">
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                      {item.businessCode}
                    </span>
                    <span className="text-slate-800 dark:text-slate-200 truncate">
                      {item.businessName}
                    </span>
                    {item.milestoneLabel && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {item.milestoneLabel}
                        </span>
                      </>
                    )}
                    {item.recipientEmail && (
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 truncate">
                        ({item.recipientEmail})
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-medium shrink-0 ${
                      item.action === 'sent' || item.action === 'would_send'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : item.action === 'failed'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {formatAlertSkipReason(item.reason)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {config && config.recentLogs && config.recentLogs.length > 0 && (
        <div className="border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowLog((prev) => !prev)}
            className="w-full px-4 sm:px-5 py-2.5 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
          >
            <span>
              Recent Delivery Log{' '}
              <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">
                ({config.recentLogs.length})
              </span>
            </span>
            {showLog ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          {showLog && (
            <div className="px-4 sm:px-5 pb-3 max-h-56 overflow-y-auto modal-scrollbar divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {config.recentLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {entry.businessCode}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {entry.milestoneLabel}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {entry.recipientEmail}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        entry.status === 'sent'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : entry.status === 'failed'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {entry.status === 'sent' && <CheckCircle2 className="w-3 h-3" />}
                      <span>
                        {entry.status === 'sent'
                          ? 'Sent'
                          : entry.status === 'failed'
                            ? 'Failed'
                            : formatAlertSkipReason(entry.reason)}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                      {new Date(entry.dispatchedAt).toLocaleString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface TenantAutoAlertToggleProps {
  businessId: string;
  businessName: string;
  expiresAtIso: string | null;
  globalEnabled: boolean;
  tenantEnabled: boolean;
  isSaving: boolean;
  sentMarkers?: SentMilestoneMarker[];
  onToggle: (nextEnabled: boolean) => void;
  compact?: boolean;
}

export const TenantAutoAlertToggle: React.FC<TenantAutoAlertToggleProps> = ({
  businessName,
  expiresAtIso,
  globalEnabled,
  tenantEnabled,
  isSaving,
  sentMarkers = [],
  onToggle,
  compact = false,
}) => {
  const currentTermSent = expiresAtIso
    ? sentMarkers.filter((m) => m.expiresAtIso === expiresAtIso)
    : [];
  const sentSet = new Set(currentTermSent.map((m) => m.milestone));

  const milestoneText = (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 dark:text-slate-500">
      <span className={sentSet.has('elapsed_50') ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
        50%{sentSet.has('elapsed_50') ? '✓' : ''}
      </span>
      <span aria-hidden="true">·</span>
      <span className={sentSet.has('elapsed_75') ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
        75%{sentSet.has('elapsed_75') ? '✓' : ''}
      </span>
      <span aria-hidden="true">·</span>
      <span className={sentSet.has('hours_24') ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
        24h{sentSet.has('hours_24') ? '✓' : ''}
      </span>
    </span>
  );

  return (
    <div className="flex items-center justify-between gap-2.5 flex-wrap">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
          Auto expiry emails
        </span>
        {!globalEnabled && (
          <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium whitespace-nowrap">
            (Global OFF)
          </span>
        )}
        {expiresAtIso && milestoneText}
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={tenantEnabled}
        aria-label={`Toggle automated expiry emails for ${businessName}`}
        disabled={isSaving}
        onClick={() => onToggle(!tenantEnabled)}
        className={`relative inline-flex ${compact ? 'h-4 w-8' : 'h-5 w-9'} shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-1 dark:focus:ring-offset-slate-900 disabled:opacity-50 ${
          tenantEnabled
            ? 'bg-emerald-600 hover:bg-emerald-700'
            : 'bg-slate-300 dark:bg-slate-700 hover:bg-slate-400 dark:hover:bg-slate-600'
        }`}
        title={
          tenantEnabled
            ? `Automated 50% / 75% / 24h expiry emails enabled for ${businessName}`
            : `Automated expiry emails paused for ${businessName}`
        }
      >
        <span
          className={`pointer-events-none inline-block ${
            compact ? 'h-3 w-3' : 'h-4 w-4'
          } transform rounded-full bg-white shadow-sm transition duration-200 ${
            tenantEnabled ? (compact ? 'translate-x-4' : 'translate-x-4') : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
};
