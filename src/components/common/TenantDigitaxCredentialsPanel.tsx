import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Business, Location } from '../../types';
import { usePos } from '../../context/PosContext';
import {
  digitaxService,
  TenantDigitaxCredentialSummary,
  TenantDigitaxCredentialsResponse,
  UpsertTenantDigitaxCredentialResponse,
} from '../../services/digitaxService';
import { validateKraPinStrict } from '../../utils/privacyAndKraSecurity';
import { isTenantEtimsEligible } from '../../utils/etimsDisplay';

interface TenantDigitaxCredentialsPanelProps {
  targetBusiness: Business;
  locations?: Location[];
  activeLocationId?: string;
  readOnly?: boolean;
  onUpgradeRequired?: () => void;
  onSaved?: (res?: UpsertTenantDigitaxCredentialResponse) => void;
}

function formatCredentialSourceLabel(summary: {
  effectiveSource?: string;
  hasApiKey?: boolean;
  maskedApiKey?: string;
}): string {
  if (summary.effectiveSource === 'branch_override') {
    return summary.maskedApiKey
      ? `Branch Override · ${summary.maskedApiKey}`
      : 'Branch Override';
  }
  if (summary.effectiveSource === 'tenant_default' || summary.hasApiKey) {
    return summary.maskedApiKey
      ? `Tenant Key · ${summary.maskedApiKey}`
      : 'Tenant Key';
  }
  if (summary.effectiveSource === 'global_fallback') {
    return 'Platform Fallback';
  }
  return 'Not Configured';
}

export const TenantDigitaxCredentialsPanel: React.FC<TenantDigitaxCredentialsPanelProps> = ({
  targetBusiness,
  locations = [],
  activeLocationId,
  readOnly = false,
  onUpgradeRequired,
  onSaved,
}) => {
  const { applyBusinessLocalUpdate, showToast, pricingTiers } = usePos();

  const isDemoBiz = targetBusiness.id === 'biz-demo';
  const isEtimsEligible = isTenantEtimsEligible(targetBusiness, pricingTiers);
  const effectiveReadOnly = readOnly || !isEtimsEligible;

  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serverData, setServerData] = useState<TenantDigitaxCredentialsResponse | null>(null);

  // Business Default Form State
  const [defaultEnv, setDefaultEnv] = useState<'sandbox' | 'production'>(
    targetBusiness.taxSettings?.digitaxEnvironment || 'sandbox'
  );
  const [defaultKraPin, setDefaultKraPin] = useState(
    targetBusiness.taxSettings?.taxNumber || targetBusiness.taxNumber || ''
  );
  const [defaultBranchId, setDefaultBranchId] = useState(
    targetBusiness.taxSettings?.digitaxBranchId || ''
  );
  const [defaultApiKeyInput, setDefaultApiKeyInput] = useState('');
  const [showDefaultApiKey, setShowDefaultApiKey] = useState(false);
  const [isSavingDefault, setIsSavingDefault] = useState(false);
  const [isTestingDefault, setIsTestingDefault] = useState(false);
  const [confirmClearDefaultKey, setConfirmClearDefaultKey] = useState(false);

  const [defaultStatusBanner, setDefaultStatusBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  // Branch Override Editor State
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [branchEnv, setBranchEnv] = useState<'sandbox' | 'production'>('sandbox');
  const [branchKraPin, setBranchKraPin] = useState('');
  const [branchDigitaxId, setBranchDigitaxId] = useState('');
  const [branchApiKeyInput, setBranchApiKeyInput] = useState('');
  const [showBranchApiKey, setShowBranchApiKey] = useState(false);
  const [isSavingBranch, setIsSavingBranch] = useState(false);
  const [isTestingBranch, setIsTestingBranch] = useState(false);
  const [branchBanner, setBranchBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  const syncDefaultFormFromSummary = useCallback(
    (summary: TenantDigitaxCredentialSummary) => {
      setDefaultEnv(summary.environment || 'sandbox');
      setDefaultKraPin(
        summary.kraPin ||
          targetBusiness.taxSettings?.taxNumber ||
          targetBusiness.taxNumber ||
          ''
      );
      setDefaultBranchId(summary.branchId || '');
      setDefaultApiKeyInput('');
      setShowDefaultApiKey(false);
      setConfirmClearDefaultKey(false);
    },
    [targetBusiness.taxNumber, targetBusiness.taxSettings?.taxNumber]
  );

  const loadCredentials = useCallback(async () => {
    if (effectiveReadOnly || isDemoBiz) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await digitaxService.getTenantCredentials(targetBusiness.id);
      setServerData(res);
      if (res.defaultCredential) {
        syncDefaultFormFromSummary(res.defaultCredential);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load DigiTax credential configuration.');
    } finally {
      setIsLoading(false);
    }
  }, [effectiveReadOnly, isDemoBiz, targetBusiness.id, syncDefaultFormFromSummary]);

  useEffect(() => {
    setServerData(null);
    setLoadError(null);
    setDefaultStatusBanner(null);
    setBranchBanner(null);
    setEditingBranchId(null);
    setDefaultEnv(targetBusiness.taxSettings?.digitaxEnvironment || 'sandbox');
    setDefaultKraPin(
      targetBusiness.taxSettings?.taxNumber || targetBusiness.taxNumber || ''
    );
    setDefaultBranchId(targetBusiness.taxSettings?.digitaxBranchId || '');
    setDefaultApiKeyInput('');
    setConfirmClearDefaultKey(false);

    if (!effectiveReadOnly && !isDemoBiz) {
      void loadCredentials();
    }
  }, [
    targetBusiness.id,
    effectiveReadOnly,
    isDemoBiz,
    loadCredentials,
    targetBusiness.taxNumber,
    targetBusiness.taxSettings?.digitaxBranchId,
    targetBusiness.taxSettings?.digitaxEnvironment,
    targetBusiness.taxSettings?.taxNumber,
  ]);

  const syncBusinessMaskedMirror = useCallback(
    (
      cred: TenantDigitaxCredentialSummary,
      fallbackAvail?: { sandbox: boolean; production: boolean }
    ) => {
      const env = cred.environment || 'sandbox';
      const hasFallback = fallbackAvail ? Boolean(fallbackAvail[env]) : false;
      const mode: 'tenant_key' | 'platform_fallback' | 'unconfigured' = cred.hasApiKey
        ? 'tenant_key'
        : cred.effectiveSource === 'global_fallback' || hasFallback
          ? 'platform_fallback'
          : 'unconfigured';

      const prevTax = targetBusiness.taxSettings;
      applyBusinessLocalUpdate(
        targetBusiness.id,
        {
          ...(cred.kraPin ? { taxNumber: cred.kraPin } : {}),
          ...(prevTax
            ? {
                taxSettings: {
                  ...prevTax,
                  digitaxEnvironment: env,
                  digitaxBranchId: cred.branchId || '',
                  digitaxHasApiKey: cred.hasApiKey,
                  digitaxKeyMasked: cred.maskedApiKey || '',
                  digitaxKeyUpdatedAt: cred.updatedAt || new Date().toISOString(),
                  digitaxCredentialMode: mode,
                  ...(cred.kraPin ? { taxNumber: cred.kraPin } : {}),
                  updatedAt: new Date().toISOString(),
                },
              }
            : {}),
        },
        false
      );
    },
    [applyBusinessLocalUpdate, targetBusiness.id, targetBusiness.taxSettings]
  );

  const defaultSummary: TenantDigitaxCredentialSummary = useMemo(() => {
    if (serverData?.defaultCredential) return serverData.defaultCredential;
    const mode = targetBusiness.taxSettings?.digitaxCredentialMode;
    const hasKey = Boolean(targetBusiness.taxSettings?.digitaxHasApiKey);
    return {
      id: `${targetBusiness.id}__default`,
      businessId: targetBusiness.id,
      locationId: null,
      scope: 'business',
      overrideEnabled: false,
      environment: targetBusiness.taxSettings?.digitaxEnvironment || 'sandbox',
      kraPin:
        targetBusiness.taxSettings?.taxNumber || targetBusiness.taxNumber || '',
      branchId: targetBusiness.taxSettings?.digitaxBranchId || '',
      hasApiKey: hasKey,
      maskedApiKey: targetBusiness.taxSettings?.digitaxKeyMasked || undefined,
      effectiveSource: hasKey
        ? 'tenant_default'
        : mode === 'platform_fallback'
          ? 'global_fallback'
          : 'unconfigured',
      updatedAt: targetBusiness.taxSettings?.digitaxKeyUpdatedAt,
    };
  }, [serverData?.defaultCredential, targetBusiness]);

  const branchRows: TenantDigitaxCredentialSummary[] = useMemo(() => {
    const map = new Map<string, TenantDigitaxCredentialSummary>();

    for (const loc of locations) {
      if (!loc?.id) continue;
      const overrideEnabled = Boolean(loc.digitaxOverrideEnabled);
      map.set(loc.id, {
        id: `${targetBusiness.id}__${loc.id}`,
        businessId: targetBusiness.id,
        locationId: loc.id,
        scope: 'branch',
        overrideEnabled,
        environment: overrideEnabled
          ? loc.digitaxEnvironment || defaultSummary.environment
          : defaultSummary.environment,
        kraPin: overrideEnabled
          ? loc.digitaxKraPin || defaultSummary.kraPin
          : defaultSummary.kraPin,
        branchId: loc.digitaxBranchId || defaultSummary.branchId || '',
        hasApiKey: Boolean(loc.digitaxHasApiKey),
        maskedApiKey: loc.digitaxKeyMasked || undefined,
        effectiveSource:
          overrideEnabled && loc.digitaxHasApiKey
            ? 'branch_override'
            : defaultSummary.effectiveSource,
        updatedAt: loc.digitaxKeyUpdatedAt,
        locationName: loc.name,
        locationCode: loc.code,
      });
    }

    for (const bc of serverData?.branchCredentials || []) {
      if (!bc.locationId) continue;
      const existing = map.get(bc.locationId);
      map.set(bc.locationId, {
        ...existing,
        ...bc,
        locationName: bc.locationName || existing?.locationName || bc.locationId,
        locationCode: bc.locationCode || existing?.locationCode || '',
      });
    }

    return Array.from(map.values());
  }, [locations, serverData?.branchCredentials, targetBusiness.id, defaultSummary]);

  const handleTestDefault = async () => {
    setDefaultStatusBanner(null);
    const trimmedKey = defaultApiKeyInput.trim();
    if (trimmedKey && (trimmedKey.length < 8 || trimmedKey.length > 512)) {
      setDefaultStatusBanner({
        tone: 'error',
        title: 'Invalid API key length',
        detail: 'DigiTax API keys must be between 8 and 512 characters.',
      });
      return;
    }

    setIsTestingDefault(true);
    try {
      const res = await digitaxService.testTenantCredentials({
        businessId: targetBusiness.id,
        environment: defaultEnv,
        kraPin: defaultKraPin.trim() || undefined,
        branchId: defaultBranchId.trim() || undefined,
        apiKey: trimmedKey || undefined,
      });
      const cuPin = res.etimsInfo?.tax_pin || res.taxPin || 'Unknown PIN';
      const cuBranch =
        res.etimsInfo?.branch_office_id || res.branchOfficeId || '00';
      const pinMismatchNote =
        res.pinMatches === false && res.expectedKraPin
          ? ` Warning: KRA PIN entered (${res.expectedKraPin}) differs from CU PIN (${cuPin}).`
          : '';

      setDefaultStatusBanner({
        tone: res.pinMatches === false ? 'info' : 'success',
        title: `Handshake Verified (${res.environment.toUpperCase()})`,
        detail: `Control Unit PIN ${cuPin} · Branch ${cuBranch} · Key ${res.maskedApiKey || formatCredentialSourceLabel(defaultSummary)}.${pinMismatchNote}`,
      });
      showToast(`DigiTax ${res.environment} handshake verified (${cuPin})`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'DigiTax handshake failed.';
      setDefaultStatusBanner({
        tone: 'error',
        title: 'Handshake Failed',
        detail: msg,
      });
      showToast(msg, 'error');
    } finally {
      setIsTestingDefault(false);
    }
  };

  const handleSaveDefault = async (e: React.FormEvent) => {
    e.preventDefault();
    setDefaultStatusBanner(null);

    const pinCheck = validateKraPinStrict(defaultKraPin, {
      required: false,
      allowPlaceholderInSandbox: defaultEnv === 'sandbox',
    });
    if (!pinCheck.isValid) {
      setDefaultStatusBanner({
        tone: 'error',
        title: 'Invalid KRA PIN',
        detail: pinCheck.reason || 'Enter a valid Kenyan KRA PIN.',
      });
      return;
    }

    const cleanBranchId = defaultBranchId.trim();
    if (cleanBranchId && !/^[a-zA-Z0-9_.\-]{1,32}$/.test(cleanBranchId)) {
      setDefaultStatusBanner({
        tone: 'error',
        title: 'Invalid DigiTax Branch ID',
        detail: 'Branch ID must be 1–32 letters, digits, dots, underscores, or hyphens.',
      });
      return;
    }

    const cleanKey = defaultApiKeyInput.trim();
    if (cleanKey && (cleanKey.length < 8 || cleanKey.length > 512)) {
      setDefaultStatusBanner({
        tone: 'error',
        title: 'Invalid API key length',
        detail: 'DigiTax API keys must be between 8 and 512 characters.',
      });
      return;
    }

    setIsSavingDefault(true);
    try {
      const res = await digitaxService.saveTenantCredentials({
        businessId: targetBusiness.id,
        environment: defaultEnv,
        kraPin: pinCheck.normalized || '',
        branchId: cleanBranchId,
        apiKey: cleanKey || undefined,
        verifyConnection: true,
      });

      if (res.credential) {
        syncBusinessMaskedMirror(res.credential, serverData?.globalFallback);
      }
      setDefaultApiKeyInput('');
      setShowDefaultApiKey(false);
      await loadCredentials();

      if (res.verification?.checked && !res.verification.connected) {
        setDefaultStatusBanner({
          tone: 'info',
          title: 'Credentials Saved (Gateway Check Notice)',
          detail:
            res.verification.error ||
            'Saved encrypted key, but Control Unit handshake did not succeed yet.',
        });
        showToast('DigiTax credentials saved; gateway check returned a notice.', 'info');
      } else {
        const cuLabel = res.verification?.taxPin
          ? `Verified CU PIN ${res.verification.taxPin} (Branch ${res.verification.branchOfficeId || cleanBranchId || '00'}).`
          : 'Encrypted credentials saved.';
        setDefaultStatusBanner({
          tone: 'success',
          title: `Saved ${defaultEnv === 'production' ? 'Live' : 'Sandbox'} Credentials`,
          detail: cuLabel,
        });
        showToast(
          `Saved ${defaultEnv === 'production' ? 'Live' : 'Sandbox'} DigiTax credentials for ${targetBusiness.name}`,
          'success'
        );
      }
      onSaved?.(res);
    } catch (err: any) {
      const msg = err?.message || 'Failed to save DigiTax credentials.';
      setDefaultStatusBanner({
        tone: 'error',
        title: 'Save Failed',
        detail: msg,
      });
      showToast(msg, 'error');
    } finally {
      setIsSavingDefault(false);
    }
  };

  const handleClearDefaultKey = async () => {
    setIsSavingDefault(true);
    setDefaultStatusBanner(null);
    try {
      const res = await digitaxService.saveTenantCredentials({
        businessId: targetBusiness.id,
        environment: defaultEnv,
        kraPin: defaultKraPin.trim(),
        branchId: defaultBranchId.trim(),
        clearApiKey: true,
      });
      if (res.credential) {
        syncBusinessMaskedMirror(res.credential, serverData?.globalFallback);
      }
      setConfirmClearDefaultKey(false);
      setDefaultApiKeyInput('');
      await loadCredentials();
      setDefaultStatusBanner({
        tone: 'info',
        title: 'Custom Tenant Key Cleared',
        detail: 'This tenant will now use branch overrides (if any) or the platform fallback key.',
      });
      showToast('Tenant DigiTax API key cleared', 'info');
      onSaved?.(res);
    } catch (err: any) {
      const msg = err?.message || 'Failed to clear DigiTax key.';
      setDefaultStatusBanner({
        tone: 'error',
        title: 'Clear Failed',
        detail: msg,
      });
      showToast(msg, 'error');
    } finally {
      setIsSavingDefault(false);
    }
  };

  const openBranchEditor = (row: TenantDigitaxCredentialSummary) => {
    if (!row.locationId) return;
    setEditingBranchId(row.locationId);
    setBranchEnv(row.environment || defaultSummary.environment || 'sandbox');
    setBranchKraPin(row.kraPin || defaultSummary.kraPin || '');
    setBranchDigitaxId(row.branchId || '');
    setBranchApiKeyInput('');
    setShowBranchApiKey(false);
    setBranchBanner(null);
  };

  const handleTestBranch = async (locationId: string) => {
    setBranchBanner(null);
    const trimmedKey = branchApiKeyInput.trim();
    if (trimmedKey && (trimmedKey.length < 8 || trimmedKey.length > 512)) {
      setBranchBanner({
        tone: 'error',
        title: 'Invalid API key length',
        detail: 'DigiTax API keys must be between 8 and 512 characters.',
      });
      return;
    }

    setIsTestingBranch(true);
    try {
      const res = await digitaxService.testTenantCredentials({
        businessId: targetBusiness.id,
        locationId,
        environment: branchEnv,
        kraPin: branchKraPin.trim() || undefined,
        branchId: branchDigitaxId.trim() || undefined,
        apiKey: trimmedKey || undefined,
      });
      const cuPin = res.etimsInfo?.tax_pin || res.taxPin || 'Unknown PIN';
      const cuBranch =
        res.etimsInfo?.branch_office_id || res.branchOfficeId || '00';
      setBranchBanner({
        tone: res.pinMatches === false ? 'info' : 'success',
        title: `Branch Handshake Verified (${res.environment.toUpperCase()})`,
        detail: `CU PIN ${cuPin} · Branch ${cuBranch} · Key ${res.maskedApiKey || 'Stored'}.`,
      });
      showToast(`Branch DigiTax handshake verified (${cuPin})`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Branch handshake failed.';
      setBranchBanner({
        tone: 'error',
        title: 'Branch Handshake Failed',
        detail: msg,
      });
      showToast(msg, 'error');
    } finally {
      setIsTestingBranch(false);
    }
  };

  const handleSaveBranch = async (e: React.FormEvent, locationId: string) => {
    e.preventDefault();
    setBranchBanner(null);

    const pinCheck = validateKraPinStrict(branchKraPin, {
      required: false,
      allowPlaceholderInSandbox: branchEnv === 'sandbox',
    });
    if (!pinCheck.isValid) {
      setBranchBanner({
        tone: 'error',
        title: 'Invalid Branch KRA PIN',
        detail: pinCheck.reason || 'Enter a valid Kenyan KRA PIN.',
      });
      return;
    }

    const cleanBranchId = branchDigitaxId.trim();
    if (cleanBranchId && !/^[a-zA-Z0-9_.\-]{1,32}$/.test(cleanBranchId)) {
      setBranchBanner({
        tone: 'error',
        title: 'Invalid DigiTax Branch ID',
        detail: 'Branch ID must be 1–32 alphanumeric characters (dots/hyphens allowed).',
      });
      return;
    }

    const cleanKey = branchApiKeyInput.trim();
    if (cleanKey && (cleanKey.length < 8 || cleanKey.length > 512)) {
      setBranchBanner({
        tone: 'error',
        title: 'Invalid API key length',
        detail: 'DigiTax API keys must be between 8 and 512 characters.',
      });
      return;
    }

    setIsSavingBranch(true);
    try {
      const res = await digitaxService.saveTenantCredentials({
        businessId: targetBusiness.id,
        locationId,
        environment: branchEnv,
        kraPin: pinCheck.normalized || '',
        branchId: cleanBranchId,
        apiKey: cleanKey || undefined,
        verifyConnection: true,
      });
      setBranchApiKeyInput('');
      setShowBranchApiKey(false);
      await loadCredentials();
      setEditingBranchId(null);
      showToast('Branch DigiTax override saved', 'success');
      onSaved?.(res);
    } catch (err: any) {
      const msg = err?.message || 'Failed to save branch override.';
      setBranchBanner({
        tone: 'error',
        title: 'Save Failed',
        detail: msg,
      });
      showToast(msg, 'error');
    } finally {
      setIsSavingBranch(false);
    }
  };

  const handleRemoveBranchOverride = async (locationId: string) => {
    setIsSavingBranch(true);
    setBranchBanner(null);
    try {
      const res = await digitaxService.saveTenantCredentials({
        businessId: targetBusiness.id,
        locationId,
        removeOverride: true,
      });
      await loadCredentials();
      if (editingBranchId === locationId) {
        setEditingBranchId(null);
      }
      showToast('Branch override removed; inheriting store default', 'info');
      onSaved?.(res);
    } catch (err: any) {
      showToast(err?.message || 'Failed to remove branch override', 'error');
    } finally {
      setIsSavingBranch(false);
    }
  };

  if (isDemoBiz) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 text-xs text-slate-600 dark:text-slate-400">
        <div className="font-semibold text-slate-800 dark:text-slate-200">
          Demo Workspace Fiscal Simulation
        </div>
        <p className="mt-1">
          The demo store runs local fiscal simulation only. Sign in with a live store owner account to bind per-tenant or per-branch DigiTax KRA eTIMS API keys.
        </p>
      </div>
    );
  }

  if (!isEtimsEligible) {
    return (
      <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <div>
            <div className="font-semibold">
              eTIMS Credential Configuration Locked
            </div>
            <p className="mt-0.5 text-[11px] opacity-90">
              Your current subscription does not include KRA eTIMS receipt transmission. Upgrade to an active Business (Pro) or Premium (Enterprise) plan to configure DigiTax API keys and branch overrides.
            </p>
          </div>
        </div>
        {onUpgradeRequired && (
          <button
            type="button"
            onClick={onUpgradeRequired}
            className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer transition"
          >
            Upgrade Plan
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Summary Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Tenant &amp; Branch DigiTax API Credentials
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <span
                className={`font-mono font-medium ${
                  defaultSummary.hasApiKey
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : defaultSummary.effectiveSource === 'global_fallback'
                      ? 'text-blue-700 dark:text-blue-400'
                      : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {formatCredentialSourceLabel(defaultSummary)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              API keys are encrypted on the server and never sent to cashier devices. Unapproved stores can operate safely in Sandbox and switch independently to Live once KRA approves their OSCU.
            </p>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={() => void loadCredentials()}
              disabled={isLoading}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Status</span>
            </button>
          )}
        </div>

        {/* Read-Only Cashier / Manager View */}
        {readOnly ? (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Store Mode</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 uppercase">
                  {defaultSummary.environment}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Credential Source</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatCredentialSourceLabel(defaultSummary)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Store KRA PIN &amp; Branch</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {defaultSummary.kraPin || 'Unset'}
                  {defaultSummary.branchId ? ` · Branch ${defaultSummary.branchId}` : ''}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Only the Store Owner or Platform Super Admin can enter, rotate, or clear DigiTax API keys.
              </span>
            </div>
          </div>
        ) : loadError ? (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3 flex items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-300">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadCredentials()}
              className="px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap"
            >
              Retry
            </button>
          </div>
        ) : (
          /* Owner / Super Admin Business Default Editor */
          <form
            onSubmit={handleSaveDefault}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Building2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Store Default Credential
                </span>
                {defaultSummary.updatedAt && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Updated {new Date(defaultSummary.updatedAt).toLocaleDateString()}
                    </span>
                  </>
                )}
              </div>

              {serverData?.globalFallback && (
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Sandbox Fallback: {serverData.globalFallback.sandbox ? 'Ready' : 'Unset'} · Live: Tenant Key Required
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {/* Environment Switch */}
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  DigiTax Environment
                </label>
                <div className="inline-flex w-full bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setDefaultEnv('sandbox')}
                    className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                      defaultEnv === 'sandbox'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Sandbox
                  </button>
                  <button
                    type="button"
                    onClick={() => setDefaultEnv('production')}
                    className={`flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                      defaultEnv === 'production'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Live
                  </button>
                </div>
              </div>

              {/* KRA PIN */}
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tenant KRA PIN
                </label>
                <input
                  type="text"
                  value={defaultKraPin}
                  onChange={(e) => setDefaultKraPin(e.target.value.toUpperCase())}
                  placeholder="e.g., P051234567X"
                  className="w-full px-3 py-1.5 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* DigiTax Branch ID */}
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  DigiTax Branch ID (branch_id)
                </label>
                <input
                  type="text"
                  value={defaultBranchId}
                  onChange={(e) => setDefaultBranchId(e.target.value)}
                  placeholder="e.g., 00"
                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Write-only API Key */}
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  DigiTax X-API-Key {defaultSummary.maskedApiKey ? `(${defaultSummary.maskedApiKey})` : ''}
                </label>
                <div className="relative">
                  <input
                    type={showDefaultApiKey ? 'text' : 'password'}
                    value={defaultApiKeyInput}
                    onChange={(e) => setDefaultApiKeyInput(e.target.value)}
                    autoComplete="new-password"
                    placeholder={
                      defaultSummary.hasApiKey
                        ? 'Enter new key to rotate...'
                        : 'Paste key (optional fallback)'
                    }
                    className="w-full pl-3 pr-8 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDefaultApiKey((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    title={showDefaultApiKey ? 'Hide entered key' : 'Show entered key'}
                  >
                    {showDefaultApiKey ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {defaultEnv === 'production' && (
              <div className="text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3 py-2">
                Live Production mode active: invoices bind directly to this tenant&apos;s approved KRA OSCU device, and catalog SKUs automatically re-register under the Live unit when sold.
              </div>
            )}

            {defaultStatusBanner && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                  defaultStatusBanner.tone === 'success'
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                    : defaultStatusBanner.tone === 'error'
                      ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
                      : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-300'
                }`}
              >
                {defaultStatusBanner.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : defaultStatusBanner.tone === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold">{defaultStatusBanner.title}</div>
                  {defaultStatusBanner.detail && (
                    <div className="text-[11px] opacity-90 mt-0.5 font-mono tabular-nums break-words">
                      {defaultStatusBanner.detail}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                {defaultSummary.hasApiKey &&
                  (!confirmClearDefaultKey ? (
                    <button
                      type="button"
                      disabled={isSavingDefault || isTestingDefault}
                      onClick={() => setConfirmClearDefaultKey(true)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear Custom Key</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        disabled={isSavingDefault}
                        onClick={() => void handleClearDefaultKey()}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium cursor-pointer whitespace-nowrap"
                      >
                        Confirm Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearDefaultKey(false)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isTestingDefault || isSavingDefault}
                  onClick={() => void handleTestDefault()}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isTestingDefault ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{isTestingDefault ? 'Testing...' : 'Test Handshake'}</span>
                </button>

                <button
                  type="submit"
                  disabled={isSavingDefault || isTestingDefault}
                  className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isSavingDefault ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isSavingDefault ? 'Saving...' : 'Save Store Credentials'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Per-Branch Overrides Section */}
        {branchRows.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
              <div className="flex items-center gap-2 text-xs">
                <GitBranch className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Multi-Branch OSCU Overrides ({branchRows.length})
                </span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Branches inherit store default unless overridden
              </span>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {branchRows.map((branch) => {
                const locId = branch.locationId || '';
                const isEditingThis = !readOnly && editingBranchId === locId;
                const isActiveBranch = Boolean(activeLocationId && activeLocationId === locId);

                return (
                  <div key={locId} className="p-3.5 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {branch.locationName || locId}
                          </span>
                          {branch.locationCode && (
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 uppercase">
                              {branch.locationCode}
                            </span>
                          )}
                          {isActiveBranch && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                              <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                                Active Terminal
                              </span>
                            </>
                          )}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                          <span
                            className={
                              branch.overrideEnabled
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : ''
                            }
                          >
                            {branch.overrideEnabled
                              ? formatCredentialSourceLabel(branch)
                              : 'Inherits Store Default'}
                          </span>
                          <span>·</span>
                          <span className="uppercase">{branch.environment}</span>
                          <span>·</span>
                          <span>PIN {branch.kraPin || 'Unset'}</span>
                          {branch.branchId && (
                            <>
                              <span>·</span>
                              <span>Branch ID {branch.branchId}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {!readOnly && (
                        <div className="flex items-center gap-2 shrink-0">
                          {branch.overrideEnabled && (
                            <button
                              type="button"
                              disabled={isSavingBranch}
                              onClick={() => void handleRemoveBranchOverride(locId)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Use Default</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              isEditingThis ? setEditingBranchId(null) : openBranchEditor(branch)
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                          >
                            {isEditingThis
                              ? 'Close'
                              : branch.overrideEnabled
                                ? 'Edit Override'
                                : 'Configure Override'}
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditingThis && (
                      <form
                        onSubmit={(e) => void handleSaveBranch(e, locId)}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                              Branch Env
                            </label>
                            <select
                              value={branchEnv}
                              onChange={(e) =>
                                setBranchEnv(
                                  e.target.value === 'production' ? 'production' : 'sandbox'
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 cursor-pointer"
                            >
                              <option value="sandbox">Sandbox</option>
                              <option value="production">Live (Production)</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                              Branch KRA PIN
                            </label>
                            <input
                              type="text"
                              value={branchKraPin}
                              onChange={(e) => setBranchKraPin(e.target.value.toUpperCase())}
                              placeholder={defaultSummary.kraPin || 'e.g., P051234567X'}
                              className="w-full px-2.5 py-1.5 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                              DigiTax Branch ID
                            </label>
                            <input
                              type="text"
                              value={branchDigitaxId}
                              onChange={(e) => setBranchDigitaxId(e.target.value)}
                              placeholder="e.g., 01"
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                              Branch API Key {branch.maskedApiKey ? `(${branch.maskedApiKey})` : ''}
                            </label>
                            <div className="relative">
                              <input
                                type={showBranchApiKey ? 'text' : 'password'}
                                value={branchApiKeyInput}
                                onChange={(e) => setBranchApiKeyInput(e.target.value)}
                                autoComplete="new-password"
                                placeholder={
                                  branch.hasApiKey ? 'Enter key to rotate...' : 'Paste branch key'
                                }
                                className="w-full pl-2.5 pr-7 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={() => setShowBranchApiKey((v) => !v)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                              >
                                {showBranchApiKey ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>

                        {branchBanner && (
                          <div
                            className={`rounded-lg border px-3 py-2 text-[11px] ${
                              branchBanner.tone === 'success'
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                                : branchBanner.tone === 'error'
                                  ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
                                  : 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-300'
                            }`}
                          >
                            <span className="font-semibold">{branchBanner.title}</span>
                            {branchBanner.detail ? ` — ${branchBanner.detail}` : ''}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isTestingBranch || isSavingBranch}
                            onClick={() => void handleTestBranch(locId)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            {isTestingBranch ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            <span>Test Branch</span>
                          </button>

                          <button
                            type="submit"
                            disabled={isSavingBranch || isTestingBranch}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            {isSavingBranch ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Save className="w-3 h-3" />
                            )}
                            <span>Save Branch Override</span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
