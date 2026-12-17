import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { usePos } from '../../context/PosContext';
import {
  AuthSecurityPolicy,
  fetchAuthSecurityPolicy,
  updateAuthSecurityPolicy,
} from '../../lib/affiliateService';
import { SettingsSectionHeader } from '../common/SettingsSectionHeader';

async function getFreshPlatformAdminToken(): Promise<string> {
  if (typeof (auth as unknown as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
    await (auth as unknown as { authStateReady: () => Promise<void> }).authStateReady().catch(() => undefined);
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No active authenticated session found. Please sign in again.');
  }
  return user.getIdToken(true);
}

export const SuperAdminAccountSecurityTab: React.FC = () => {
  const { superAdminAuditLogs, logSuperAdminAction, showToast } = usePos();

  const [policy, setPolicy] = useState<AuthSecurityPolicy | null>(null);
  const [emailProviderConfigured, setEmailProviderConfigured] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPolicy = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);
    try {
      const idToken = await getFreshPlatformAdminToken();
      const res = await fetchAuthSecurityPolicy(idToken);
      if (!res.success || !res.policy) {
        setError(res.error || 'Could not load account security settings.');
        return;
      }
      setPolicy(res.policy);
      setEmailProviderConfigured(Boolean(res.emailProviderConfigured));
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to authenticate request for account security policy.';
      setError(message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPolicy(false);
  }, [loadPolicy]);

  const handleToggleMandatoryOtp = async () => {
    if (!policy || isSaving) return;
    const nextEnabled = !policy.mandatoryEmailPasswordOtp;
    setIsSaving(true);
    setError(null);
    try {
      const idToken = await getFreshPlatformAdminToken();
      const res = await updateAuthSecurityPolicy(idToken, nextEnabled);
      if (!res.success || !res.policy) {
        const message = res.error || 'Failed to update mandatory email OTP policy.';
        setError(message);
        showToast(message, 'error');
        return;
      }

      setPolicy(res.policy);
      setEmailProviderConfigured(Boolean(res.emailProviderConfigured));

      logSuperAdminAction(
        'platform',
        'security',
        'auth_security',
        'update',
        nextEnabled
          ? 'Enabled mandatory 6-digit email OTP verification for Store Owner & Partner password logins'
          : 'Disabled mandatory 6-digit email OTP verification for Store Owner & Partner password logins',
        { mandatoryEmailPasswordOtp: res.previousEnabled ?? !nextEnabled },
        {
          mandatoryEmailPasswordOtp: res.policy.mandatoryEmailPasswordOtp,
          enforceScope: res.policy.enforceScope,
          updatedAt: res.policy.updatedAt,
        }
      );

      if (nextEnabled && !res.emailProviderConfigured) {
        showToast(
          'Mandatory email OTP enabled. Email delivery is unconfigured, so owner/partner password logins are blocked until configured.',
          'info'
        );
      } else {
        showToast(
          nextEnabled
            ? 'Mandatory email OTP is now required on every Store Owner & Partner password login.'
            : 'Mandatory email OTP requirement turned off.',
          'success'
        );
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Network error updating security policy.';
      setError(message);
      showToast(message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const securityAuditEntries = useMemo(() => {
    return superAdminAuditLogs
      .filter((entry) => entry.recordType === 'security')
      .slice(0, 8);
  }, [superAdminAuditLogs]);

  const isEnabled = Boolean(policy?.mandatoryEmailPasswordOtp);

  return (
    <div className="space-y-6">
      <SettingsSectionHeader
        title="Account Security Policy"
        description="Control mandatory 6-digit email OTP verification for email and password sign-ins across Store Owners and Partners."
        meta={
          !isLoading && policy ? (
            <>
              <span
                className={
                  isEnabled
                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                    : 'font-medium text-slate-600 dark:text-slate-300'
                }
              >
                {isEnabled ? 'Enforced' : 'Off'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Store Owners &amp; Partners</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  emailProviderConfigured
                    ? 'text-slate-600 dark:text-slate-300'
                    : 'font-medium text-amber-700 dark:text-amber-400'
                }
              >
                {emailProviderConfigured ? 'Email Delivery Active' : 'Email Unconfigured'}
              </span>
            </>
          ) : undefined
        }
        actions={
          <button
            type="button"
            id="superadmin-security-refresh-btn"
            onClick={() => void loadPolicy(true)}
            disabled={isLoading || isRefreshing || isSaving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 text-xs text-rose-800 dark:text-rose-200"
        >
          <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Security policy request failed</p>
            <p className="text-rose-700 dark:text-rose-300 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 flex items-center justify-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
          Loading platform account security policy...
        </div>
      ) : (
        <>
          {/* Fail-Closed Email Configuration Notice */}
          {!emailProviderConfigured && (
            <div
              className={`flex items-start gap-3 p-4 rounded-xl border text-xs ${
                isEnabled
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/30 text-rose-900 dark:text-rose-100'
                  : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-100'
              }`}
            >
              <AlertTriangle
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isEnabled
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <div className="space-y-1">
                <p className="font-semibold">
                  {isEnabled
                    ? 'Strict Lockout Active: Email Delivery Unconfigured'
                    : 'Email Sending Provider (RESEND_API_KEY) Is Not Configured'}
                </p>
                <p className="leading-relaxed opacity-90">
                  {isEnabled
                    ? 'Mandatory email OTP is currently enabled while email delivery is unavailable. All Store Owner and Partner email/password logins are strictly blocked until RESEND_API_KEY is configured or this setting is turned off.'
                    : 'Because fail-closed enforcement is enabled for this policy, turning Mandatory Email OTP on without RESEND_API_KEY configured will block Store Owner and Partner email/password sign-ins.'}
                </p>
              </div>
            </div>
          )}

          {/* Primary Policy Toggle Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-start gap-3.5 min-w-0">
                <div
                  className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                    isEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <KeyRound className="w-5 h-5" />
                </div>

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Mandatory Email OTP for Email &amp; Password Login
                    </h4>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        isEnabled
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isEnabled ? 'Enabled (Every Login)' : 'Disabled'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                    When turned on, every Store Owner and Partner signing in with an email address and password must verify a fresh 6-digit code sent to their inbox before access is granted.
                  </p>

                  {policy && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      <span>Last updated</span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {new Date(policy.updatedAt).toLocaleString()}
                      </span>
                      {policy.updatedBy && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>by {policy.updatedBy}</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
                <button
                  type="button"
                  id="superadmin-mandatory-email-otp-switch"
                  role="switch"
                  aria-checked={isEnabled}
                  aria-label="Toggle mandatory email OTP verification for email and password logins"
                  disabled={isSaving || !policy}
                  onClick={() => void handleToggleMandatoryOtp()}
                  className={`relative inline-flex h-6 w-11 items-center rounded-lg border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    isEnabled
                      ? 'bg-emerald-600 border-emerald-600'
                      : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded bg-white transition-transform ${
                      isEnabled ? 'translate-x-5.5' : 'translate-x-1'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  id="superadmin-mandatory-email-otp-btn"
                  disabled={isSaving || !policy}
                  onClick={() => void handleToggleMandatoryOtp()}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                    isEnabled
                      ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      : 'border-blue-600 bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Saving...
                    </>
                  ) : isEnabled ? (
                    'Turn Off'
                  ) : (
                    'Turn On'
                  )}
                </button>
              </div>
            </div>

            {/* Policy Behavior Breakdown */}
            <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 grid grid-cols-1 sm:grid-cols-3">
              <div className="p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  Covered Accounts
                </div>
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                  Store Owners &amp; Partners
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Applies to Store Owner and Affiliate Partner email/password sign-ins.
                </p>
              </div>

              <div className="p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Mail className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Challenge Rules
                </div>
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                  6-digit OTP · Every Sign-In
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  10-minute expiry, max 5 guesses, fail-closed if email delivery is unavailable.
                </p>
              </div>

              <div className="p-4 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <CheckCircle2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  Exempt Sign-In Flows
                </div>
                <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                  Google, Passwordless OTP &amp; Staff PIN
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Google OAuth, Email Code login, Staff POS PIN, and new sign-up links continue normally.
                </p>
              </div>
            </div>
          </div>

          {/* Recent Policy Change History */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Recent Security Policy Changes
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recorded automatically in the Platform Write Audit Ledger.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {securityAuditEntries.length} events
              </span>
            </div>

            {securityAuditEntries.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No security policy toggles recorded in the current audit window yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {securityAuditEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {entry.description}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Admin: {entry.adminEmail}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {new Date(entry.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
