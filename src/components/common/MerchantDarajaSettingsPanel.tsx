import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  PlugZap,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  Business,
  DarajaC2BResponseType,
  DarajaEnvironment,
  DarajaMerchantConfig,
  DarajaTransactionType,
  IntaSendMerchantConfig,
  Location,
  PosStkProvider,
  PosStkRoutingSettings,
} from '../../types';
import { auth } from '../../lib/firebase';
import { usePos } from '../../context/PosContext';
import {
  fetchMerchantDarajaConfig,
  fetchMerchantIntaSendConfig,
  registerMerchantDarajaC2BUrls,
  saveMerchantDarajaConfig,
  saveMerchantIntaSendConfig,
  saveMerchantPosStkRouting,
  simulateMerchantDarajaC2B,
  testMerchantDarajaConnection,
  testMerchantIntaSendConnection,
} from '../../lib/paymentService';
import { SettingsSectionHeader } from './SettingsSectionHeader';

interface MerchantDarajaSettingsPanelProps {
  targetBusiness: Business;
  locations?: Location[];
  onUpdated?: () => void;
}

export const MerchantDarajaSettingsPanel: React.FC<MerchantDarajaSettingsPanelProps> = ({
  targetBusiness,
  locations: propLocations,
  onUpdated,
}) => {
  const {
    locations,
    currentUser,
    applyBusinessLocalUpdate,
    applyLocationLocalUpdate,
    showToast,
  } = usePos();

  const isDemoBiz = targetBusiness.id === 'biz-demo';

  const businessBranches = useMemo(() => {
    const source = propLocations && propLocations.length > 0 ? propLocations : locations;
    return (source || []).filter((loc) => loc.businessId === targetBusiness.id);
  }, [propLocations, locations, targetBusiness.id]);

  // Provider tab ('daraja' | 'intasend')
  const [activeProviderTab, setActiveProviderTab] = useState<PosStkProvider>('daraja');

  // 'business' edits store-wide default; any locationId edits that branch override
  const [selectedScope, setSelectedScope] = useState<'business' | string>('business');
  const [serverDefaultConfig, setServerDefaultConfig] = useState<DarajaMerchantConfig | null>(
    targetBusiness.darajaConfig || null
  );
  const [branchOverridesMap, setBranchOverridesMap] = useState<
    Record<string, DarajaMerchantConfig | null>
  >(() => {
    const initial: Record<string, DarajaMerchantConfig | null> = {};
    for (const loc of businessBranches) {
      if (loc.darajaConfig) initial[loc.id] = loc.darajaConfig;
    }
    return initial;
  });

  // IntaSend metadata & overrides
  const [serverDefaultIntaSendConfig, setServerDefaultIntaSendConfig] =
    useState<IntaSendMerchantConfig | null>(targetBusiness.intasendConfig || null);
  const [intasendBranchOverridesMap, setIntasendBranchOverridesMap] = useState<
    Record<string, IntaSendMerchantConfig | null>
  >(() => {
    const initial: Record<string, IntaSendMerchantConfig | null> = {};
    for (const loc of businessBranches) {
      if (loc.intasendConfig) initial[loc.id] = loc.intasendConfig;
    }
    return initial;
  });
  const [intasendWebhookUrls, setIntasendWebhookUrls] = useState<{
    default: string;
    branches: Record<string, string>;
  } | null>(null);

  // POS Register STK Routing state (Business + Branch overrides)
  const [businessRoutingSettings, setBusinessRoutingSettings] = useState<PosStkRoutingSettings>(
    targetBusiness.posStkSettings || { defaultProvider: 'daraja', allowCashierSwitch: true }
  );
  const [branchRoutingOverridesMap, setBranchRoutingOverridesMap] = useState<
    Record<string, PosStkRoutingSettings | null>
  >(() => {
    const initial: Record<string, PosStkRoutingSettings | null> = {};
    for (const loc of businessBranches) {
      if (loc.posStkSettings) initial[loc.id] = loc.posStkSettings;
    }
    return initial;
  });
  const [routingDefaultProvider, setRoutingDefaultProvider] = useState<PosStkProvider>(
    targetBusiness.posStkSettings?.defaultProvider || 'daraja'
  );
  const [routingAllowSwitch, setRoutingAllowSwitch] = useState<boolean>(
    targetBusiness.posStkSettings?.allowCashierSwitch !== false
  );
  const [isSavingRouting, setIsSavingRouting] = useState(false);
  const [routingBanner, setRoutingBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  const [isLoadingServer, setIsLoadingServer] = useState(false);
  const [r2VaultConfigured, setR2VaultConfigured] = useState<boolean | null>(null);

  // Daraja Form fields for the currently selected scope
  const [environment, setEnvironment] = useState<DarajaEnvironment>('sandbox');
  const [transactionType, setTransactionType] =
    useState<DarajaTransactionType>('CustomerBuyGoodsOnline');
  const [shortCode, setShortCode] = useState('');
  const [partyB, setPartyB] = useState('');
  const [accountReferencePrefix, setAccountReferencePrefix] = useState('');
  const [consumerKey, setConsumerKey] = useState('');
  const [consumerSecret, setConsumerSecret] = useState('');
  const [passkey, setPasskey] = useState('');
  const [branchOverrideEnabled, setBranchOverrideEnabled] = useState(true);

  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showPasskey, setShowPasskey] = useState(false);

  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const [statusBanner, setStatusBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  // IntaSend Form fields for the currently selected scope
  const [intaSendSecretKey, setIntaSendSecretKey] = useState('');
  const [intaSendPublicKey, setIntaSendPublicKey] = useState('');
  const [intaSendWebhookChallenge, setIntaSendWebhookChallenge] = useState('');
  const [intaSendOverrideEnabled, setIntaSendOverrideEnabled] = useState(true);
  const [showIntaSendSecret, setShowIntaSendSecret] = useState(false);
  const [showIntaSendChallenge, setShowIntaSendChallenge] = useState(false);
  const [isTestingIntaSend, setIsTestingIntaSend] = useState(false);
  const [isSavingIntaSend, setIsSavingIntaSend] = useState(false);
  const [confirmIntaSendDisconnect, setConfirmIntaSendDisconnect] = useState(false);
  const [copiedIntaSendWebhook, setCopiedIntaSendWebhook] = useState(false);
  const [intaSendStatusBanner, setIntaSendStatusBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  // C2B v2 Webhook Registration & Sandbox Simulator state
  const [c2bUrls, setC2bUrls] = useState<{
    default?: { validationUrl: string; confirmationUrl: string };
    branches?: Record<string, { validationUrl: string; confirmationUrl: string }>;
  } | null>(null);
  const [c2bResponseType, setC2bResponseType] = useState<DarajaC2BResponseType>('Completed');
  const [isRegisteringC2B, setIsRegisteringC2B] = useState(false);
  const [c2bStatusBanner, setC2bStatusBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);
  const [copiedC2BField, setCopiedC2BField] = useState<'validation' | 'confirmation' | null>(null);

  const [simAmount, setSimAmount] = useState('150');
  const [simPhone, setSimPhone] = useState('254708374149');
  const [simPayerName, setSimPayerName] = useState('Wanjiku Mwangi');
  const [simBillRef, setSimBillRef] = useState('INV-101');
  const [isSimulatingC2B, setIsSimulatingC2B] = useState<'direct_webhook' | 'safaricom_sandbox' | null>(null);
  const [simResultBanner, setSimResultBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);

  const getBearerToken = useCallback(async (): Promise<string | null> => {
    if (auth.currentUser) {
      try {
        return await auth.currentUser.getIdToken();
      } catch {
        // fallback below
      }
    }
    return currentUser?.idToken || null;
  }, [currentUser?.idToken]);

  const activeConfigForScope: DarajaMerchantConfig | null = useMemo(() => {
    if (selectedScope === 'business') {
      return serverDefaultConfig || targetBusiness.darajaConfig || null;
    }
    const locObj = businessBranches.find((b) => b.id === selectedScope);
    return branchOverridesMap[selectedScope] ?? locObj?.darajaConfig ?? null;
  }, [selectedScope, serverDefaultConfig, targetBusiness.darajaConfig, branchOverridesMap, businessBranches]);

  const activeIntaSendConfigForScope: IntaSendMerchantConfig | null = useMemo(() => {
    if (selectedScope === 'business') {
      return serverDefaultIntaSendConfig || targetBusiness.intasendConfig || null;
    }
    const locObj = businessBranches.find((b) => b.id === selectedScope);
    return intasendBranchOverridesMap[selectedScope] ?? locObj?.intasendConfig ?? null;
  }, [
    selectedScope,
    serverDefaultIntaSendConfig,
    targetBusiness.intasendConfig,
    intasendBranchOverridesMap,
    businessBranches,
  ]);

  const activeRoutingForScope: PosStkRoutingSettings = useMemo(() => {
    if (selectedScope === 'business') {
      return businessRoutingSettings;
    }
    return (
      branchRoutingOverridesMap[selectedScope] ||
      businessBranches.find((b) => b.id === selectedScope)?.posStkSettings ||
      businessRoutingSettings
    );
  }, [selectedScope, businessRoutingSettings, branchRoutingOverridesMap, businessBranches]);

  const hasBranchRoutingOverride = Boolean(
    selectedScope !== 'business' &&
      (branchRoutingOverridesMap[selectedScope] ||
        businessBranches.find((b) => b.id === selectedScope)?.posStkSettings)
  );

  const selectedBranchObj = useMemo(
    () => (selectedScope === 'business' ? null : businessBranches.find((b) => b.id === selectedScope) || null),
    [selectedScope, businessBranches]
  );

  const populateFormFromConfig = useCallback(
    (cfg: DarajaMerchantConfig | null, scope: 'business' | string) => {
      if (cfg && (cfg.hasCredentials || cfg.shortCode)) {
        setEnvironment(cfg.environment || 'sandbox');
        setTransactionType(cfg.transactionType || 'CustomerBuyGoodsOnline');
        setShortCode(cfg.shortCode || '');
        setPartyB(cfg.partyB || '');
        setAccountReferencePrefix(cfg.accountReferencePrefix || '');
        setBranchOverrideEnabled(scope === 'business' ? true : cfg.overrideEnabled !== false);
      } else {
        const branchLoc = scope === 'business' ? null : businessBranches.find((b) => b.id === scope);
        const suggestedTill = branchLoc?.mpesaTill || '';
        const suggestedPaybill = branchLoc?.mpesaPaybill || '';
        setEnvironment('sandbox');
        setTransactionType(suggestedPaybill && !suggestedTill ? 'CustomerPayBillOnline' : 'CustomerBuyGoodsOnline');
        setShortCode(suggestedPaybill || '');
        setPartyB(suggestedTill || '');
        setAccountReferencePrefix('');
        setBranchOverrideEnabled(true);
      }
      setConsumerKey('');
      setConsumerSecret('');
      setPasskey('');
      setShowKey(false);
      setShowSecret(false);
      setShowPasskey(false);
      setConfirmDisconnect(false);
    },
    [businessBranches]
  );

  const populateIntaSendFormFromConfig = useCallback(
    (cfg: IntaSendMerchantConfig | null, scope: 'business' | string) => {
      setIntaSendSecretKey('');
      setIntaSendPublicKey('');
      setIntaSendWebhookChallenge('');
      setIntaSendOverrideEnabled(scope === 'business' ? true : cfg?.overrideEnabled !== false);
      setShowIntaSendSecret(false);
      setShowIntaSendChallenge(false);
      setConfirmIntaSendDisconnect(false);
    },
    []
  );

  const loadConfigFromServer = useCallback(async () => {
    if (isDemoBiz) return;
    const token = await getBearerToken();
    if (!token) return;
    setIsLoadingServer(true);
    try {
      const locIds = businessBranches.map((b) => b.id);
      const [darajaRes, intasendRes] = await Promise.all([
        fetchMerchantDarajaConfig(targetBusiness.id, token, locIds),
        fetchMerchantIntaSendConfig(targetBusiness.id, token, locIds),
      ]);

      if (darajaRes.success) {
        if (darajaRes.defaultConfig !== undefined) {
          setServerDefaultConfig(darajaRes.defaultConfig);
          applyBusinessLocalUpdate(
            targetBusiness.id,
            { darajaConfig: darajaRes.defaultConfig || undefined },
            false
          );
        }
        if (darajaRes.branchOverrides) {
          setBranchOverridesMap((prev) => ({ ...prev, ...darajaRes.branchOverrides }));
          for (const [locId, cfg] of Object.entries(darajaRes.branchOverrides)) {
            applyLocationLocalUpdate(locId, { darajaConfig: cfg || undefined });
          }
        }
        if (darajaRes.c2bUrls) {
          setC2bUrls(darajaRes.c2bUrls);
        }
        if (typeof darajaRes.r2VaultConfigured === 'boolean') {
          setR2VaultConfigured(darajaRes.r2VaultConfigured);
        }
      }

      if (intasendRes.success) {
        if (intasendRes.defaultConfig !== undefined) {
          setServerDefaultIntaSendConfig(intasendRes.defaultConfig);
          applyBusinessLocalUpdate(
            targetBusiness.id,
            { intasendConfig: intasendRes.defaultConfig || undefined },
            false
          );
        }
        if (intasendRes.branchOverrides) {
          setIntasendBranchOverridesMap((prev) => ({ ...prev, ...intasendRes.branchOverrides }));
          for (const [locId, cfg] of Object.entries(intasendRes.branchOverrides)) {
            applyLocationLocalUpdate(locId, { intasendConfig: cfg || undefined });
          }
        }
        if (intasendRes.posStkSettings) {
          setBusinessRoutingSettings(intasendRes.posStkSettings);
          applyBusinessLocalUpdate(
            targetBusiness.id,
            { posStkSettings: intasendRes.posStkSettings },
            false
          );
        }
        if (intasendRes.branchRoutingOverrides) {
          setBranchRoutingOverridesMap((prev) => ({ ...prev, ...intasendRes.branchRoutingOverrides }));
          for (const [locId, rCfg] of Object.entries(intasendRes.branchRoutingOverrides)) {
            applyLocationLocalUpdate(locId, { posStkSettings: rCfg || undefined });
          }
        }
        if (intasendRes.webhookUrls) {
          setIntasendWebhookUrls(intasendRes.webhookUrls);
        }
        if (typeof intasendRes.r2VaultConfigured === 'boolean') {
          setR2VaultConfigured((prev) => prev ?? Boolean(intasendRes.r2VaultConfigured));
        }
      }
    } finally {
      setIsLoadingServer(false);
    }
  }, [
    isDemoBiz,
    getBearerToken,
    businessBranches,
    targetBusiness.id,
    applyBusinessLocalUpdate,
    applyLocationLocalUpdate,
  ]);

  useEffect(() => {
    setSelectedScope('business');
    setServerDefaultConfig(targetBusiness.darajaConfig || null);
    setServerDefaultIntaSendConfig(targetBusiness.intasendConfig || null);
    setBusinessRoutingSettings(
      targetBusiness.posStkSettings || { defaultProvider: 'daraja', allowCashierSwitch: true }
    );
    setStatusBanner(null);
    setIntaSendStatusBanner(null);
    setRoutingBanner(null);
    setC2bStatusBanner(null);
    setSimResultBanner(null);
    void loadConfigFromServer();
  }, [targetBusiness.id]);

  useEffect(() => {
    populateFormFromConfig(activeConfigForScope, selectedScope);
    populateIntaSendFormFromConfig(activeIntaSendConfigForScope, selectedScope);
    setRoutingDefaultProvider(activeRoutingForScope.defaultProvider || 'daraja');
    setRoutingAllowSwitch(activeRoutingForScope.allowCashierSwitch !== false);
    setC2bResponseType(activeConfigForScope?.c2bResponseType || 'Completed');
    setStatusBanner(null);
    setIntaSendStatusBanner(null);
    setRoutingBanner(null);
    setC2bStatusBanner(null);
    setSimResultBanner(null);
  }, [
    selectedScope,
    activeConfigForScope,
    activeIntaSendConfigForScope,
    activeRoutingForScope,
    populateFormFromConfig,
    populateIntaSendFormFromConfig,
  ]);

  const handleTestConnection = async () => {
    setStatusBanner(null);
    const token = await getBearerToken();
    if (!token) {
      setStatusBanner({
        tone: 'error',
        title: 'Owner authentication required',
        detail: 'Sign in with a verified Business Owner or Super Admin Google account to test Daraja credentials.',
      });
      return;
    }

    setIsTesting(true);
    try {
      const res = await testMerchantDarajaConnection(
        {
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          environment,
          transactionType,
          shortCode: shortCode.trim(),
          partyB: transactionType === 'CustomerBuyGoodsOnline' ? partyB.trim() : shortCode.trim(),
          consumerKey: consumerKey.trim() || undefined,
          consumerSecret: consumerSecret.trim() || undefined,
          passkey: passkey.trim() || undefined,
        },
        token
      );
      if (res.success) {
        setStatusBanner({
          tone: 'success',
          title: `Safaricom ${res.environment === 'production' ? 'Production Live' : 'Sandbox'} OAuth verified`,
          detail: `Access token issued successfully${res.expiresInSec ? ` · valid ${res.expiresInSec}s` : ''}. Click Save & Activate to store encrypted credentials.`,
        });
      } else {
        setStatusBanner({
          tone: 'error',
          title: 'Daraja OAuth test failed',
          detail: res.error || 'Check Consumer Key, Consumer Secret, and selected environment.',
        });
      }
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusBanner(null);

    const token = await getBearerToken();
    if (!token) {
      setStatusBanner({
        tone: 'error',
        title: 'Owner authentication required',
        detail: 'Sign in with your verified Business Owner Google account to save Daraja settings.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const res = await saveMerchantDarajaConfig(
        {
          action: 'save',
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          environment,
          transactionType,
          shortCode: shortCode.trim(),
          partyB: transactionType === 'CustomerBuyGoodsOnline' ? partyB.trim() : shortCode.trim(),
          accountReferencePrefix:
            transactionType === 'CustomerPayBillOnline'
              ? accountReferencePrefix.trim()
              : undefined,
          overrideEnabled: selectedScope !== 'business' ? branchOverrideEnabled : undefined,
          consumerKey: consumerKey.trim() || undefined,
          consumerSecret: consumerSecret.trim() || undefined,
          passkey: passkey.trim() || undefined,
        },
        token
      );

      if (!res.success || !res.darajaConfig) {
        setStatusBanner({
          tone: 'error',
          title: 'Could not activate Daraja M-Pesa Checkout',
          detail: res.error || 'Please check your credentials and retry.',
        });
        return;
      }

      if (selectedScope === 'business') {
        setServerDefaultConfig(res.darajaConfig);
        applyBusinessLocalUpdate(targetBusiness.id, { darajaConfig: res.darajaConfig }, false);
      } else {
        setBranchOverridesMap((prev) => ({ ...prev, [selectedScope]: res.darajaConfig! }));
        applyLocationLocalUpdate(selectedScope, { darajaConfig: res.darajaConfig });
      }

      setConsumerKey('');
      setConsumerSecret('');
      setPasskey('');
      setStatusBanner({
        tone: 'success',
        title: `${selectedBranchObj ? `${selectedBranchObj.name} override` : 'Store Default'} verified & saved`,
        detail: `Encrypted in ${res.storageBackend === 'r2_and_local' ? 'private Cloudflare R2 vault' : 'server encrypted vault'}${res.expiresInSec ? ` · OAuth token active (${res.expiresInSec}s)` : ''}.`,
      });
      showToast('Live M-Pesa Daraja settings saved and verified.', 'success');
      onUpdated?.();
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleBranchOverride = async (nextEnabled: boolean) => {
    if (selectedScope === 'business') return;
    setBranchOverrideEnabled(nextEnabled);

    if (!activeConfigForScope?.hasCredentials) {
      return;
    }

    const token = await getBearerToken();
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await saveMerchantDarajaConfig(
        {
          action: 'toggle_override',
          businessId: targetBusiness.id,
          locationId: selectedScope,
          environment,
          transactionType,
          shortCode,
          overrideEnabled: nextEnabled,
        },
        token
      );
      if (res.success && res.darajaConfig) {
        setBranchOverridesMap((prev) => ({ ...prev, [selectedScope]: res.darajaConfig! }));
        applyLocationLocalUpdate(selectedScope, { darajaConfig: res.darajaConfig });
        showToast(
          nextEnabled
            ? `${selectedBranchObj?.name || 'Branch'} override enabled.`
            : `${selectedBranchObj?.name || 'Branch'} now inherits Store Default.`,
          'success'
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisconnect = async () => {
    const token = await getBearerToken();
    if (!token) return;
    setIsSaving(true);
    setStatusBanner(null);
    try {
      const res = await saveMerchantDarajaConfig(
        {
          action: selectedScope === 'business' ? 'disconnect' : 'remove_override',
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          environment,
          transactionType,
          shortCode,
        },
        token
      );
      if (!res.success) {
        setStatusBanner({
          tone: 'error',
          title: 'Could not remove Daraja credentials',
          detail: res.error,
        });
        return;
      }

      if (selectedScope === 'business') {
        setServerDefaultConfig(res.darajaConfig || null);
        applyBusinessLocalUpdate(
          targetBusiness.id,
          { darajaConfig: res.darajaConfig || undefined },
          false
        );
      } else {
        setBranchOverridesMap((prev) => ({ ...prev, [selectedScope]: null }));
        applyLocationLocalUpdate(selectedScope, { darajaConfig: undefined });
      }
      setConfirmDisconnect(false);
      setStatusBanner({
        tone: 'info',
        title: selectedScope === 'business' ? 'Store Daraja credentials cleared' : 'Branch override removed',
        detail:
          selectedScope === 'business'
            ? 'Register checkouts now use Dynamic QR Scan or External PDQ Card until new credentials are connected.'
            : 'This branch now inherits the Store Default M-Pesa Daraja configuration.',
      });
      showToast('Daraja credentials removed.', 'info');
      onUpdated?.();
    } finally {
      setIsSaving(false);
    }
  };

  const effectiveDefaultMeta = serverDefaultConfig || targetBusiness.darajaConfig;
  const effectiveDefaultIntaSendMeta = serverDefaultIntaSendConfig || targetBusiness.intasendConfig;
  const isScopeVerified = Boolean(
    activeConfigForScope?.status === 'verified' && activeConfigForScope?.hasCredentials
  );
  const isIntaSendScopeVerified = Boolean(
    activeIntaSendConfigForScope?.status === 'verified' &&
      activeIntaSendConfigForScope?.hasCredentials
  );

  // Determine effective Daraja & IntaSend verification for current scope (including inheritance)
  const effectiveScopeDarajaVerified = Boolean(
    selectedScope === 'business'
      ? effectiveDefaultMeta?.status === 'verified' && effectiveDefaultMeta?.hasCredentials
      : (activeConfigForScope?.overrideEnabled !== false &&
          activeConfigForScope?.status === 'verified' &&
          activeConfigForScope?.hasCredentials) ||
          (effectiveDefaultMeta?.status === 'verified' && effectiveDefaultMeta?.hasCredentials)
  );
  const effectiveScopeIntaSendVerified = Boolean(
    selectedScope === 'business'
      ? effectiveDefaultIntaSendMeta?.status === 'verified' &&
          effectiveDefaultIntaSendMeta?.hasCredentials
      : (activeIntaSendConfigForScope?.overrideEnabled !== false &&
          activeIntaSendConfigForScope?.status === 'verified' &&
          activeIntaSendConfigForScope?.hasCredentials) ||
          (effectiveDefaultIntaSendMeta?.status === 'verified' &&
            effectiveDefaultIntaSendMeta?.hasCredentials)
  );

  const detectedIntaSendEnv: DarajaEnvironment | null = useMemo(() => {
    const trimmed = intaSendSecretKey.trim();
    if (trimmed.startsWith('ISSecretKey_live_')) return 'production';
    if (trimmed.startsWith('ISSecretKey_test_')) return 'sandbox';
    return activeIntaSendConfigForScope?.environment || null;
  }, [intaSendSecretKey, activeIntaSendConfigForScope?.environment]);

  const effectiveIntaSendWebhookUrl = useMemo(() => {
    if (selectedScope === 'business') {
      return intasendWebhookUrls?.default || '';
    }
    return intasendWebhookUrls?.branches?.[selectedScope] || intasendWebhookUrls?.default || '';
  }, [selectedScope, intasendWebhookUrls]);

  const handleCopyIntaSendWebhook = () => {
    if (!effectiveIntaSendWebhookUrl) return;
    navigator.clipboard.writeText(effectiveIntaSendWebhookUrl);
    setCopiedIntaSendWebhook(true);
    setTimeout(() => setCopiedIntaSendWebhook(false), 1800);
  };

  const handleTestIntaSendConnection = async () => {
    setIntaSendStatusBanner(null);
    const token = await getBearerToken();
    if (!token) {
      setIntaSendStatusBanner({
        tone: 'error',
        title: 'Owner authentication required',
        detail: 'Sign in with a verified Business Owner or Super Admin Google account to test IntaSend keys.',
      });
      return;
    }

    setIsTestingIntaSend(true);
    try {
      const res = await testMerchantIntaSendConnection(
        {
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          secretKey: intaSendSecretKey.trim() || undefined,
          publicKey: intaSendPublicKey.trim() || undefined,
          webhookChallenge: intaSendWebhookChallenge.trim() || undefined,
        },
        token
      );
      if (res.success) {
        setIntaSendStatusBanner({
          tone: 'success',
          title: `IntaSend ${res.environment === 'production' ? 'Production Live' : 'Sandbox'} verified`,
          detail: `API key authenticated${
            typeof res.walletCount === 'number' ? ` · ${res.walletCount} wallet(s) reachable` : ''
          }. Click Save & Verify to store encrypted credentials.`,
        });
      } else {
        setIntaSendStatusBanner({
          tone: 'error',
          title: 'IntaSend connection test failed',
          detail: res.error || 'Check your ISSecretKey_... and optional ISPubKey_... values.',
        });
      }
    } finally {
      setIsTestingIntaSend(false);
    }
  };

  const handleSaveIntaSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntaSendStatusBanner(null);

    const token = await getBearerToken();
    if (!token) {
      setIntaSendStatusBanner({
        tone: 'error',
        title: 'Owner authentication required',
        detail: 'Sign in with your verified Business Owner Google account to save IntaSend credentials.',
      });
      return;
    }

    setIsSavingIntaSend(true);
    try {
      const res = await saveMerchantIntaSendConfig(
        {
          action: 'save',
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          secretKey: intaSendSecretKey.trim() || undefined,
          publicKey: intaSendPublicKey.trim() || undefined,
          webhookChallenge: intaSendWebhookChallenge.trim() || undefined,
          overrideEnabled: selectedScope !== 'business' ? intaSendOverrideEnabled : undefined,
        },
        token
      );

      if (!res.success || !res.intasendConfig) {
        setIntaSendStatusBanner({
          tone: 'error',
          title: 'Could not activate IntaSend credentials',
          detail: res.error || 'Please check your Secret Key and retry.',
        });
        return;
      }

      if (selectedScope === 'business') {
        setServerDefaultIntaSendConfig(res.intasendConfig);
        applyBusinessLocalUpdate(targetBusiness.id, { intasendConfig: res.intasendConfig }, false);
      } else {
        setIntasendBranchOverridesMap((prev) => ({ ...prev, [selectedScope]: res.intasendConfig! }));
        applyLocationLocalUpdate(selectedScope, { intasendConfig: res.intasendConfig });
      }

      setIntaSendSecretKey('');
      setIntaSendPublicKey('');
      setIntaSendWebhookChallenge('');
      setIntaSendStatusBanner({
        tone: 'success',
        title: `${selectedBranchObj ? `${selectedBranchObj.name} IntaSend override` : 'Store IntaSend Default'} verified & saved`,
        detail: `Encrypted in ${
          res.storageBackend === 'r2_and_firestore' ? 'private Cloudflare R2 vault' : 'server encrypted vault'
        }${res.environment === 'production' ? ' · Production Live' : ' · Sandbox'}.`,
      });
      showToast('IntaSend credentials verified and saved.', 'success');
      onUpdated?.();
    } finally {
      setIsSavingIntaSend(false);
    }
  };

  const handleToggleIntaSendBranchOverride = async (nextEnabled: boolean) => {
    if (selectedScope === 'business') return;
    setIntaSendOverrideEnabled(nextEnabled);

    if (!activeIntaSendConfigForScope?.hasCredentials) {
      return;
    }

    const token = await getBearerToken();
    if (!token) return;
    setIsSavingIntaSend(true);
    try {
      const res = await saveMerchantIntaSendConfig(
        {
          action: 'toggle_override',
          businessId: targetBusiness.id,
          locationId: selectedScope,
          overrideEnabled: nextEnabled,
        },
        token
      );
      if (res.success && res.intasendConfig) {
        setIntasendBranchOverridesMap((prev) => ({ ...prev, [selectedScope]: res.intasendConfig! }));
        applyLocationLocalUpdate(selectedScope, { intasendConfig: res.intasendConfig });
        showToast(
          nextEnabled
            ? `${selectedBranchObj?.name || 'Branch'} IntaSend override enabled.`
            : `${selectedBranchObj?.name || 'Branch'} now inherits Store Default IntaSend.`,
          'success'
        );
      }
    } finally {
      setIsSavingIntaSend(false);
    }
  };

  const handleDisconnectIntaSend = async () => {
    const token = await getBearerToken();
    if (!token) return;
    setIsSavingIntaSend(true);
    setIntaSendStatusBanner(null);
    try {
      const res = await saveMerchantIntaSendConfig(
        {
          action: selectedScope === 'business' ? 'disconnect' : 'remove_override',
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
        },
        token
      );
      if (!res.success) {
        setIntaSendStatusBanner({
          tone: 'error',
          title: 'Could not remove IntaSend credentials',
          detail: res.error,
        });
        return;
      }

      if (selectedScope === 'business') {
        setServerDefaultIntaSendConfig(res.intasendConfig || null);
        applyBusinessLocalUpdate(
          targetBusiness.id,
          { intasendConfig: res.intasendConfig || undefined },
          false
        );
      } else {
        setIntasendBranchOverridesMap((prev) => ({ ...prev, [selectedScope]: null }));
        applyLocationLocalUpdate(selectedScope, { intasendConfig: undefined });
      }
      setConfirmIntaSendDisconnect(false);
      setIntaSendStatusBanner({
        tone: 'info',
        title:
          selectedScope === 'business'
            ? 'Store IntaSend credentials cleared'
            : 'Branch IntaSend override removed',
        detail:
          selectedScope === 'business'
            ? 'Register checkouts use Safaricom Daraja (if verified), Dynamic QR, or PDQ Card.'
            : 'This branch now inherits Store Default IntaSend credentials.',
      });
      showToast('IntaSend credentials removed.', 'info');
      onUpdated?.();
    } finally {
      setIsSavingIntaSend(false);
    }
  };

  const handleSavePosStkRouting = async (clearBranchRouting = false) => {
    setRoutingBanner(null);
    const token = await getBearerToken();
    if (!token) {
      setRoutingBanner({
        tone: 'error',
        title: 'Owner authentication required',
        detail: 'Sign in with a verified Business Owner Google account to update prompt routing.',
      });
      return;
    }

    setIsSavingRouting(true);
    try {
      const res = await saveMerchantPosStkRouting(
        {
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          defaultProvider: routingDefaultProvider,
          allowCashierSwitch: routingAllowSwitch,
          ...(clearBranchRouting && selectedScope !== 'business' ? { clearBranchRouting: true } : {}),
        },
        token
      );

      if (!res.success) {
        setRoutingBanner({
          tone: 'error',
          title: 'Could not update Register prompt routing',
          detail: res.error || 'Please retry.',
        });
        return;
      }

      if (selectedScope === 'business' && res.posStkSettings) {
        setBusinessRoutingSettings(res.posStkSettings);
        applyBusinessLocalUpdate(targetBusiness.id, { posStkSettings: res.posStkSettings }, false);
        setRoutingBanner({
          tone: 'success',
          title: 'Store-wide prompt routing updated',
          detail: `Default: ${
            res.posStkSettings.defaultProvider === 'intasend' ? 'IntaSend' : 'Safaricom Daraja'
          } · Cashier switcher ${res.posStkSettings.allowCashierSwitch ? 'enabled' : 'locked to default'}.`,
        });
      } else if (selectedScope !== 'business') {
        if (clearBranchRouting || !res.posStkSettings) {
          setBranchRoutingOverridesMap((prev) => ({ ...prev, [selectedScope]: null }));
          applyLocationLocalUpdate(selectedScope, { posStkSettings: undefined });
          setRoutingBanner({
            tone: 'info',
            title: `${selectedBranchObj?.name || 'Branch'} routing reset to Store Default`,
          });
        } else {
          setBranchRoutingOverridesMap((prev) => ({ ...prev, [selectedScope]: res.posStkSettings! }));
          applyLocationLocalUpdate(selectedScope, { posStkSettings: res.posStkSettings });
          setRoutingBanner({
            tone: 'success',
            title: `${selectedBranchObj?.name || 'Branch'} prompt routing saved`,
            detail: `Default: ${
              res.posStkSettings.defaultProvider === 'intasend' ? 'IntaSend' : 'Safaricom Daraja'
            } · Cashier switcher ${res.posStkSettings.allowCashierSwitch ? 'enabled' : 'locked'}.`,
          });
        }
      }
      showToast('Register STK prompt routing saved.', 'success');
      onUpdated?.();
    } finally {
      setIsSavingRouting(false);
    }
  };

  const scopedDefaultUrls = useMemo(() => {
    if (selectedScope === 'business') {
      return c2bUrls?.default || null;
    }
    return c2bUrls?.branches?.[selectedScope] || null;
  }, [selectedScope, c2bUrls]);

  const effectiveValidationUrl =
    activeConfigForScope?.c2bValidationUrl || scopedDefaultUrls?.validationUrl || '';
  const effectiveConfirmationUrl =
    activeConfigForScope?.c2bConfirmationUrl || scopedDefaultUrls?.confirmationUrl || '';

  const handleCopyC2BUrl = (field: 'validation' | 'confirmation', value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedC2BField(field);
    setTimeout(() => setCopiedC2BField((prev) => (prev === field ? null : prev)), 1800);
  };

  const handleRegisterC2BUrls = async () => {
    setC2bStatusBanner(null);
    const token = await getBearerToken();
    if (!token) {
      setC2bStatusBanner({
        tone: 'error',
        title: 'Owner authentication required',
        detail: 'Sign in with a verified Business Owner Google account to register Safaricom C2B webhooks.',
      });
      return;
    }

    setIsRegisteringC2B(true);
    try {
      const res = await registerMerchantDarajaC2BUrls(
        {
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          responseType: c2bResponseType,
        },
        token
      );

      if (!res.success) {
        setC2bStatusBanner({
          tone: 'error',
          title: 'Safaricom C2B v2 registration failed',
          detail:
            res.error ||
            'Check your Daraja portal permissions and shortcode status, then retry.',
        });
        return;
      }

      if (res.darajaConfig) {
        if (selectedScope === 'business') {
          setServerDefaultConfig(res.darajaConfig);
          applyBusinessLocalUpdate(targetBusiness.id, { darajaConfig: res.darajaConfig }, false);
        } else {
          setBranchOverridesMap((prev) => ({ ...prev, [selectedScope]: res.darajaConfig! }));
          applyLocationLocalUpdate(selectedScope, { darajaConfig: res.darajaConfig });
        }
      }

      if (res.validationUrl && res.confirmationUrl) {
        setC2bUrls((prev) => {
          const next = { ...(prev || {}) };
          if (selectedScope === 'business') {
            next.default = {
              validationUrl: res.validationUrl!,
              confirmationUrl: res.confirmationUrl!,
            };
          } else {
            next.branches = {
              ...(next.branches || {}),
              [selectedScope]: {
                validationUrl: res.validationUrl!,
                confirmationUrl: res.confirmationUrl!,
              },
            };
          }
          return next;
        });
      }

      setC2bStatusBanner({
        tone: 'success',
        title: 'C2B v2 Validation & Confirmation URLs registered',
        detail:
          res.responseDescription ||
          'Incoming Till and Paybill payments will now stream live to your open POS registers.',
      });
      showToast('Safaricom C2B v2 webhooks registered.', 'success');
      onUpdated?.();
    } finally {
      setIsRegisteringC2B(false);
    }
  };

  const handleSimulateC2B = async (mode: 'direct_webhook' | 'safaricom_sandbox') => {
    setSimResultBanner(null);
    const parsedAmount = parseFloat(simAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setSimResultBanner({
        tone: 'error',
        title: 'Enter a valid test amount in KES',
      });
      return;
    }

    const token = await getBearerToken();
    if (!token) {
      setSimResultBanner({
        tone: 'error',
        title: 'Owner authentication required',
        detail: 'Sign in with a verified Business Owner account to simulate a C2B payment.',
      });
      return;
    }

    setIsSimulatingC2B(mode);
    try {
      const res = await simulateMerchantDarajaC2B(
        {
          businessId: targetBusiness.id,
          ...(selectedScope !== 'business' ? { locationId: selectedScope } : {}),
          amountKes: parsedAmount,
          msisdn: simPhone.trim() || undefined,
          customerName: simPayerName.trim() || undefined,
          billRefNumber:
            transactionType === 'CustomerPayBillOnline'
              ? simBillRef.trim() || 'INV-101'
              : simBillRef.trim() || undefined,
          commandId: transactionType,
          mode,
        },
        token
      );

      if (!res.success) {
        setSimResultBanner({
          tone: 'error',
          title:
            mode === 'direct_webhook'
              ? 'Local C2B simulation failed'
              : 'Safaricom Sandbox simulate call failed',
          detail: res.error || 'Verify Sandbox Daraja credentials and retry.',
        });
        return;
      }

      setSimResultBanner({
        tone: 'success',
        title:
          mode === 'direct_webhook' && res.receipt
            ? `Live Counter Alert pushed · ${res.receipt.transId} (KES ${res.receipt.transAmount.toFixed(2)})`
            : 'Safaricom Sandbox C2B Simulate dispatched',
        detail:
          mode === 'direct_webhook'
            ? 'Open the POS Register to see the 1-Tap Settle banner and Shared Branch Inbox update immediately.'
            : res.responseDescription ||
              'Safaricom Sandbox accepted the simulation and will deliver the webhook if publicly reachable.',
      });
      showToast(
        mode === 'direct_webhook'
          ? 'Test C2B receipt pushed to live register stream.'
          : 'Safaricom Sandbox C2B simulate sent.',
        'success'
      );
    } finally {
      setIsSimulatingC2B(null);
    }
  };

  const darajaHeaderVerified = effectiveDefaultMeta?.status === 'verified';
  const intasendHeaderVerified = effectiveDefaultIntaSendMeta?.status === 'verified';
  const anyHeaderVerified = darajaHeaderVerified || intasendHeaderVerified;

  const headerStatusText = useMemo(() => {
    if (!anyHeaderVerified) return 'Store Default Unconfigured';
    const parts: string[] = [];
    if (darajaHeaderVerified && effectiveDefaultMeta) {
      parts.push(
        `Daraja ${effectiveDefaultMeta.environment === 'production' ? 'Live' : 'Sandbox'} · ${
          effectiveDefaultMeta.transactionType === 'CustomerBuyGoodsOnline'
            ? `Till ${effectiveDefaultMeta.partyB || effectiveDefaultMeta.shortCode}`
            : `Paybill ${effectiveDefaultMeta.shortCode}`
        }`
      );
    }
    if (intasendHeaderVerified && effectiveDefaultIntaSendMeta) {
      parts.push(
        `IntaSend ${effectiveDefaultIntaSendMeta.environment === 'production' ? 'Live' : 'Sandbox'}`
      );
    }
    return parts.join(' · ');
  }, [anyHeaderVerified, darajaHeaderVerified, intasendHeaderVerified, effectiveDefaultMeta, effectiveDefaultIntaSendMeta]);

  return (
    <div className="space-y-5">
      <SettingsSectionHeader
        title="M-Pesa Live Checkout (Daraja & IntaSend)"
        description="Connect your Safaricom Daraja or IntaSend merchant credentials so POS registers dispatch M-Pesa STK Push prompts straight to your store or branch account."
        meta={
          <span className="inline-flex items-center gap-1.5 font-mono text-xs">
            <span
              className={`w-2 h-2 rounded-full ${
                anyHeaderVerified
                  ? 'bg-emerald-500'
                  : 'bg-slate-400 dark:bg-slate-600'
              }`}
            />
            <span
              className={
                anyHeaderVerified
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              {headerStatusText}
            </span>
          </span>
        }
        actions={
          !isDemoBiz && (
            <button
              type="button"
              onClick={loadConfigFromServer}
              disabled={isLoadingServer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingServer ? 'animate-spin' : ''}`} />
              <span>Sync Vault</span>
            </button>
          )
        }
      />

      {isDemoBiz && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Demo Sandbox Store</p>
            <p className="text-amber-700 dark:text-amber-300/90 mt-0.5">
              Live Safaricom Daraja and IntaSend credentials are disabled on demo accounts. Register M-Pesa operates in Dynamic QR &amp; Sandbox STK simulator mode here.
            </p>
          </div>
        </div>
      )}

      {!isDemoBiz && (
        <>
          {/* Scope Selector: Store Default vs Per-Branch Override */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Configuration Scope
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure one Store-Wide gateway setup by default, or override individual branches that settle into separate tills or IntaSend wallets.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>
                  AES-256-GCM · {r2VaultConfigured ? 'Private R2 Vault' : 'Server Encrypted Vault'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedScope('business')}
                className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedScope === 'business'
                    ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                <span>Store Default</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    anyHeaderVerified ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
              </button>

              {businessBranches.map((branch) => {
                const branchDarajaCfg = branchOverridesMap[branch.id] ?? branch.darajaConfig;
                const branchIntaSendCfg =
                  intasendBranchOverridesMap[branch.id] ?? branch.intasendConfig;
                const hasDarajaOverride = Boolean(
                  branchDarajaCfg?.hasCredentials &&
                    branchDarajaCfg?.status === 'verified' &&
                    branchDarajaCfg?.overrideEnabled !== false
                );
                const hasIntaSendOverride = Boolean(
                  branchIntaSendCfg?.hasCredentials &&
                    branchIntaSendCfg?.status === 'verified' &&
                    branchIntaSendCfg?.overrideEnabled !== false
                );
                const overrideLabel =
                  hasDarajaOverride && hasIntaSendOverride
                    ? 'Daraja + IntaSend'
                    : hasDarajaOverride
                    ? branchDarajaCfg?.partyB || branchDarajaCfg?.shortCode || 'Daraja'
                    : hasIntaSendOverride
                    ? 'IntaSend'
                    : 'Inherits';
                return (
                  <button
                    key={branch.id}
                    type="button"
                    onClick={() => setSelectedScope(branch.id)}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedScope === branch.id
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <GitBranch className="w-3.5 h-3.5 shrink-0" />
                    <span>{branch.name}</span>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                      {overrideLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Provider Switcher Tabs: Safaricom Daraja | IntaSend */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 w-full sm:w-auto sm:min-w-[360px]">
              <button
                type="button"
                onClick={() => setActiveProviderTab('daraja')}
                className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-2 ${
                  activeProviderTab === 'daraja'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>Safaricom Daraja</span>
                <span
                  className={`font-mono text-[10px] ${
                    isScopeVerified
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {isScopeVerified
                    ? activeConfigForScope?.environment === 'production'
                      ? '· Live'
                      : '· Sandbox'
                    : '· Setup'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveProviderTab('intasend')}
                className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-2 ${
                  activeProviderTab === 'intasend'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>IntaSend</span>
                <span
                  className={`font-mono text-[10px] ${
                    isIntaSendScopeVerified
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {isIntaSendScopeVerified
                    ? activeIntaSendConfigForScope?.environment === 'production'
                      ? '· Live'
                      : '· Sandbox'
                    : '· Setup'}
                </span>
              </button>
            </div>

            <div className="px-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {selectedBranchObj ? `Scope: ${selectedBranchObj.name}` : 'Scope: Store Default'}
            </div>
          </div>

          {activeProviderTab === 'daraja' && (
            <>
              {/* Branch Override Activation Row (Daraja) */}
              {selectedScope !== 'business' && selectedBranchObj && (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Daraja Branch Override for {selectedBranchObj.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {branchOverrideEnabled
                        ? 'Enabled — Daraja STK Push & C2B alerts at this branch use these branch-specific credentials.'
                        : `Inheriting Store Default (${
                            effectiveDefaultMeta?.status === 'verified'
                              ? `${effectiveDefaultMeta.environment} · ${
                                  effectiveDefaultMeta.partyB || effectiveDefaultMeta.shortCode
                                }`
                              : 'Unconfigured'
                          }).`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleBranchOverride(!branchOverrideEnabled)}
                    disabled={isSaving}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer shrink-0 ${
                      branchOverrideEnabled
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {branchOverrideEnabled ? 'Override Active' : 'Use Branch Override'}
                  </button>
                </div>
              )}

          {/* Main Daraja Credential Form */}
          <form
            onSubmit={handleSave}
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
          >
            {/* Environment & Transaction Type Controls */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Safaricom Environment
                </label>
                <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setEnvironment('sandbox')}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer ${
                      environment === 'sandbox'
                        ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Sandbox (Test)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnvironment('production')}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer ${
                      environment === 'production'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Production (Live)
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {environment === 'production'
                    ? 'Dispatches real M-Pesa prompts via api.safaricom.co.ke.'
                    : 'Safe testing against sandbox.safaricom.co.ke simulator keys.'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Settlement Channel Type
                </label>
                <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setTransactionType('CustomerBuyGoodsOnline')}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer ${
                      transactionType === 'CustomerBuyGoodsOnline'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Buy Goods Till
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransactionType('CustomerPayBillOnline')}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer ${
                      transactionType === 'CustomerPayBillOnline'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Paybill
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {transactionType === 'CustomerBuyGoodsOnline'
                    ? 'CustomerBuyGoodsOnline: requires Head Office shortcode + Till number.'
                    : 'CustomerPayBillOnline: requires Business Paybill shortcode.'}
                </p>
              </div>
            </div>

            {/* Shortcode / Till / Account Prefix Inputs */}
            {transactionType === 'CustomerBuyGoodsOnline' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Head Office / Store Shortcode
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={shortCode}
                      onChange={(e) => setShortCode(e.target.value.replace(/[^\d]/g, '').slice(0, 12))}
                      placeholder="e.g. 600987"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                      required
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Sent as BusinessShortCode in Safaricom STK Push payloads.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Till Number (PartyB)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={partyB}
                      onChange={(e) => setPartyB(e.target.value.replace(/[^\d]/g, '').slice(0, 12))}
                      placeholder="e.g. 882910"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                      required
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Counter Buy Goods Till receiving customer funds directly.
                    </p>
                  </div>
                </div>

                {environment === 'sandbox' && (shortCode.trim() === '174379' || partyB.trim() === '174379') && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-950 dark:text-amber-100">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <p className="text-[11px] text-amber-800 dark:text-amber-200 leading-snug">
                        Safaricom Sandbox shortcode <strong className="font-mono">174379</strong> is a Paybill test shortcode (<span className="font-mono">CustomerPayBillOnline</span>). Sandbox STK Push automatically routes <span className="font-mono">174379</span> as Paybill, or switch the channel type below.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTransactionType('CustomerPayBillOnline');
                        setShortCode('174379');
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 font-semibold text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Switch to Paybill (174379)
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Paybill Shortcode
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={shortCode}
                    onChange={(e) => setShortCode(e.target.value.replace(/[^\d]/g, '').slice(0, 12))}
                    placeholder="e.g. 174379 or 522522"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Default Account Reference Prefix (Optional)
                  </label>
                  <input
                    type="text"
                    value={accountReferencePrefix}
                    onChange={(e) =>
                      setAccountReferencePrefix(
                        e.target.value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12)
                      )
                    }
                    placeholder="e.g. SOKOPOS"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Used when receipt reference is omitted (max 12 alphanumeric chars).
                  </p>
                </div>
              </div>
            )}

            {/* Daraja Portal App Keys & Passkey */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Safaricom Daraja API Credentials</span>
                </div>
                {activeConfigForScope?.hasCredentials && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Leave blank to keep existing encrypted secrets
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Consumer Key
                    </label>
                    {activeConfigForScope?.consumerKeyMasked && (
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        Saved: {activeConfigForScope.consumerKeyMasked}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={consumerKey}
                      onChange={(e) => setConsumerKey(e.target.value)}
                      placeholder={
                        activeConfigForScope?.consumerKeyMasked
                          ? activeConfigForScope.consumerKeyMasked
                          : 'Paste Daraja Consumer Key'
                      }
                      autoComplete="off"
                      className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? 'Hide Consumer Key' : 'Show Consumer Key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                    >
                      {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Consumer Secret
                    </label>
                    {activeConfigForScope?.consumerSecretMasked && (
                      <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        Saved: {activeConfigForScope.consumerSecretMasked}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showSecret ? 'text' : 'password'}
                      value={consumerSecret}
                      onChange={(e) => setConsumerSecret(e.target.value)}
                      placeholder={
                        activeConfigForScope?.consumerSecretMasked
                          ? activeConfigForScope.consumerSecretMasked
                          : 'Paste Daraja Consumer Secret'
                      }
                      autoComplete="off"
                      className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret((v) => !v)}
                      aria-label={showSecret ? 'Hide Consumer Secret' : 'Show Consumer Secret'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                    >
                      {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Lipa na M-Pesa Online Passkey
                  </label>
                  {activeConfigForScope?.passkeyMasked && (
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      Saved: {activeConfigForScope.passkeyMasked}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPasskey ? 'text' : 'password'}
                    value={passkey}
                    onChange={(e) => setPasskey(e.target.value)}
                    placeholder={
                      activeConfigForScope?.passkeyMasked
                        ? activeConfigForScope.passkeyMasked
                        : 'Paste Lipa na M-Pesa Online Passkey from Daraja Portal'
                    }
                    autoComplete="off"
                    className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasskey((v) => !v)}
                    aria-label={showPasskey ? 'Hide Passkey' : 'Show Passkey'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                  >
                    {showPasskey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {statusBanner && (
              <div
                className={`rounded-lg border p-3.5 flex items-start gap-2.5 text-xs ${
                  statusBanner.tone === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : statusBanner.tone === 'error'
                    ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                {statusBanner.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : statusBanner.tone === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <Smartphone className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold">{statusBanner.title}</p>
                  {statusBanner.detail && <p className="mt-0.5 opacity-90">{statusBanner.detail}</p>}
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={isTesting || isSaving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                >
                  {isTesting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  )}
                  <span>{isTesting ? 'Testing OAuth...' : 'Test Connection'}</span>
                </button>

                <button
                  type="submit"
                  disabled={isSaving || isTesting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  <span>{isSaving ? 'Verifying & Saving...' : 'Save & Activate'}</span>
                </button>
              </div>

              {isScopeVerified && (
                <div>
                  {confirmDisconnect ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDisconnect}
                        disabled={isSaving}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                      >
                        {selectedScope === 'business' ? 'Confirm Disconnect' : 'Confirm Remove Override'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDisconnect(false)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnect(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {selectedScope === 'business' ? 'Disconnect Credentials' : 'Remove Override'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </form>

          {/* Daraja C2B v2 Instant Counter Alerts & Sandbox Simulator */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    C2B v2 Instant Counter Alerts
                  </h4>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
                  Register Safaricom Customer-to-Business webhooks so manual Till, Paybill, and Dynamic QR payments appear immediately on your open POS counters for 1-Tap Settlement.
                </p>
              </div>

              <div className="text-left sm:text-right shrink-0">
                <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300 block">
                  {activeConfigForScope?.c2bRegisteredAt
                    ? `Registered · ${new Date(activeConfigForScope.c2bRegisteredAt).toLocaleString()}`
                    : isScopeVerified
                    ? 'Ready to register URLs'
                    : 'Verify & save credentials first'}
                </span>
              </div>
            </div>

            {/* Clean Tenant Callback URLs */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    C2B Validation URL
                  </span>
                  <button
                    type="button"
                    disabled={!effectiveValidationUrl}
                    onClick={() => handleCopyC2BUrl('validation', effectiveValidationUrl)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    {copiedC2BField === 'validation' ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all select-all">
                  {effectiveValidationUrl || 'Save credentials or sync vault to preview webhook URL'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    C2B Confirmation URL
                  </span>
                  <button
                    type="button"
                    disabled={!effectiveConfirmationUrl}
                    onClick={() => handleCopyC2BUrl('confirmation', effectiveConfirmationUrl)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    {copiedC2BField === 'confirmation' ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all select-all">
                  {effectiveConfirmationUrl || 'Save credentials or sync vault to preview webhook URL'}
                </div>
              </div>
            </div>

            {/* ResponseType & One-Click Registration Action */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Fallback ResponseType:
                </span>
                <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setC2bResponseType('Completed')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                      c2bResponseType === 'Completed'
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Completed
                  </button>
                  <button
                    type="button"
                    onClick={() => setC2bResponseType('Cancelled')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                      c2bResponseType === 'Cancelled'
                        ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Cancelled
                  </button>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Recommended: Completed so Safaricom settles if validation times out.
                </span>
              </div>

              <button
                type="button"
                onClick={handleRegisterC2BUrls}
                disabled={!isScopeVerified || isRegisteringC2B || isSaving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                {isRegisteringC2B ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Radio className="w-3.5 h-3.5" />
                )}
                <span>
                  {isRegisteringC2B
                    ? 'Registering with Safaricom...'
                    : activeConfigForScope?.c2bRegisteredAt
                    ? 'Re-Register C2B Webhooks'
                    : 'Register C2B Webhooks'}
                </span>
              </button>
            </div>

            {activeConfigForScope?.c2bLastError && !c2bStatusBanner && (
              <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 flex items-start gap-2 text-xs text-rose-900 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-semibold">Last C2B registration note</p>
                  <p className="mt-0.5 opacity-90">{activeConfigForScope.c2bLastError}</p>
                </div>
              </div>
            )}

            {c2bStatusBanner && (
              <div
                className={`rounded-lg border p-3.5 flex items-start gap-2.5 text-xs ${
                  c2bStatusBanner.tone === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : c2bStatusBanner.tone === 'error'
                    ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                {c2bStatusBanner.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold">{c2bStatusBanner.title}</p>
                  {c2bStatusBanner.detail && <p className="mt-0.5 opacity-90">{c2bStatusBanner.detail}</p>}
                </div>
              </div>
            )}

            {/* Sandbox C2B Payment Simulator */}
            {environment === 'sandbox' && isScopeVerified && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Sandbox C2B Payment Simulator
                    </h5>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Push a test C2B confirmation through your server webhook or call Safaricom Sandbox simulate directly.
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                    Sandbox Mode Only
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Amount (KES)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={simAmount}
                      onChange={(e) => setSimAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Customer MSISDN
                    </label>
                    <input
                      type="text"
                      value={simPhone}
                      onChange={(e) => setSimPhone(e.target.value.replace(/[^\d+]/g, '').slice(0, 14))}
                      placeholder="254708374149"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Customer Name
                    </label>
                    <input
                      type="text"
                      value={simPayerName}
                      onChange={(e) => setSimPayerName(e.target.value.slice(0, 48))}
                      placeholder="Wanjiku Mwangi"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Bill Reference (Paybill)
                    </label>
                    <input
                      type="text"
                      value={simBillRef}
                      onChange={(e) => setSimBillRef(e.target.value.slice(0, 24))}
                      placeholder="INV-101"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSimulateC2B('direct_webhook')}
                    disabled={isSimulatingC2B !== null}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isSimulatingC2B === 'direct_webhook' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Simulate Instant Counter Payment</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSimulateC2B('safaricom_sandbox')}
                    disabled={isSimulatingC2B !== null}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isSimulatingC2B === 'safaricom_sandbox' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    )}
                    <span>Trigger Safaricom Sandbox Simulate</span>
                  </button>
                </div>

                {simResultBanner && (
                  <div
                    className={`rounded-lg border p-3 flex items-start gap-2.5 text-xs ${
                      simResultBanner.tone === 'success'
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                        : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                    }`}
                  >
                    {simResultBanner.tone === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold">{simResultBanner.title}</p>
                      {simResultBanner.detail && (
                        <p className="mt-0.5 opacity-90">{simResultBanner.detail}</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
            </>
          )}

          {activeProviderTab === 'intasend' && (
            <>
              {/* Branch Override Activation Row (IntaSend) */}
              {selectedScope !== 'business' && selectedBranchObj && (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      IntaSend Branch Override for {selectedBranchObj.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {intaSendOverrideEnabled
                        ? 'Enabled — register M-Pesa prompts routed to IntaSend at this branch settle into this branch IntaSend wallet.'
                        : `Inheriting Store Default (${
                            effectiveDefaultIntaSendMeta?.status === 'verified'
                              ? `IntaSend ${
                                  effectiveDefaultIntaSendMeta.environment === 'production'
                                    ? 'Live'
                                    : 'Sandbox'
                                }`
                              : 'Unconfigured'
                          }).`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleIntaSendBranchOverride(!intaSendOverrideEnabled)}
                    disabled={isSavingIntaSend}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer shrink-0 ${
                      intaSendOverrideEnabled
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {intaSendOverrideEnabled ? 'Override Active' : 'Use Branch Override'}
                  </button>
                </div>
              )}

              {/* IntaSend Credential Form */}
              <form
                onSubmit={handleSaveIntaSend}
                className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>IntaSend Merchant API Credentials</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Funds from Register M-Pesa STK Push prompts settle directly into your own IntaSend wallet.
                    </p>
                  </div>
                  <div className="font-mono text-[11px] font-semibold shrink-0">
                    {detectedIntaSendEnv === 'production' ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Environment · Production (Live)
                      </span>
                    ) : detectedIntaSendEnv === 'sandbox' ? (
                      <span className="text-amber-600 dark:text-amber-400">
                        Environment · Sandbox (Test)
                      </span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">
                        Auto-detected from ISSecretKey_...
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        IntaSend Secret Key
                      </label>
                      {activeIntaSendConfigForScope?.secretKeyMasked && (
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                          Saved: {activeIntaSendConfigForScope.secretKeyMasked}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showIntaSendSecret ? 'text' : 'password'}
                        value={intaSendSecretKey}
                        onChange={(e) => setIntaSendSecretKey(e.target.value)}
                        placeholder={
                          activeIntaSendConfigForScope?.secretKeyMasked
                            ? activeIntaSendConfigForScope.secretKeyMasked
                            : 'Paste ISSecretKey_live_... or ISSecretKey_test_...'
                        }
                        autoComplete="off"
                        required={!activeIntaSendConfigForScope?.hasCredentials}
                        className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowIntaSendSecret((v) => !v)}
                        aria-label={showIntaSendSecret ? 'Hide Secret Key' : 'Show Secret Key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                      >
                        {showIntaSendSecret ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Leave blank to retain your existing encrypted Secret Key when updating Webhook Challenge.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          Publishable Key (Optional)
                        </label>
                        {activeIntaSendConfigForScope?.publicKeyMasked && (
                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            Saved: {activeIntaSendConfigForScope.publicKeyMasked}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={intaSendPublicKey}
                        onChange={(e) => setIntaSendPublicKey(e.target.value)}
                        placeholder={
                          activeIntaSendConfigForScope?.publicKeyMasked
                            ? activeIntaSendConfigForScope.publicKeyMasked
                            : 'ISPubKey_live_... or ISPubKey_test_...'
                        }
                        autoComplete="off"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          Webhook Challenge Token (Optional)
                        </label>
                        {activeIntaSendConfigForScope?.webhookChallengeMasked && (
                          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            Saved: {activeIntaSendConfigForScope.webhookChallengeMasked}
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showIntaSendChallenge ? 'text' : 'password'}
                          value={intaSendWebhookChallenge}
                          onChange={(e) => setIntaSendWebhookChallenge(e.target.value)}
                          placeholder={
                            activeIntaSendConfigForScope?.webhookChallengeMasked
                              ? activeIntaSendConfigForScope.webhookChallengeMasked
                              : 'Shared secret configured in IntaSend Webhooks'
                          }
                          autoComplete="off"
                          className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowIntaSendChallenge((v) => !v)}
                          aria-label={
                            showIntaSendChallenge
                              ? 'Hide Webhook Challenge'
                              : 'Show Webhook Challenge'
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                        >
                          {showIntaSendChallenge ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Tenant IntaSend Webhook Callback URL */}
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      <Webhook className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Tenant IntaSend Webhook URL</span>
                    </div>
                    <button
                      type="button"
                      disabled={!effectiveIntaSendWebhookUrl}
                      onClick={handleCopyIntaSendWebhook}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      {copiedIntaSendWebhook ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy URL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all select-all">
                    {effectiveIntaSendWebhookUrl ||
                      'Sync Vault to view your dedicated IntaSend webhook URL'}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Add this URL and your optional Challenge token in your IntaSend Dashboard under Settings → Webhooks so instant confirmation events verify immediately.
                  </p>
                </div>

                {/* Channel Scope Note */}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Register Scope: IntaSend powers <strong className="text-slate-700 dark:text-slate-300">M-Pesa STK Push prompts</strong> only. Card checkout remains on your external bank PDQ terminal, and Shared C2B Live Counter Alerts apply to Safaricom Daraja Till/Paybill setups only.
                </p>

                {intaSendStatusBanner && (
                  <div
                    className={`rounded-lg border p-3.5 flex items-start gap-2.5 text-xs ${
                      intaSendStatusBanner.tone === 'success'
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                        : intaSendStatusBanner.tone === 'error'
                        ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {intaSendStatusBanner.tone === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : intaSendStatusBanner.tone === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <Smartphone className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold">{intaSendStatusBanner.title}</p>
                      {intaSendStatusBanner.detail && (
                        <p className="mt-0.5 opacity-90">{intaSendStatusBanner.detail}</p>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTestIntaSendConnection}
                      disabled={isTestingIntaSend || isSavingIntaSend}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
                    >
                      {isTestingIntaSend ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <PlugZap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      )}
                      <span>{isTestingIntaSend ? 'Testing API...' : 'Test Connection'}</span>
                    </button>

                    <button
                      type="submit"
                      disabled={isSavingIntaSend || isTestingIntaSend}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      {isSavingIntaSend ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      <span>{isSavingIntaSend ? 'Verifying & Saving...' : 'Save & Verify'}</span>
                    </button>
                  </div>

                  {isIntaSendScopeVerified && (
                    <div>
                      {confirmIntaSendDisconnect ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleDisconnectIntaSend}
                            disabled={isSavingIntaSend}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                          >
                            {selectedScope === 'business'
                              ? 'Confirm Disconnect'
                              : 'Confirm Remove Override'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmIntaSendDisconnect(false)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmIntaSendDisconnect(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            {selectedScope === 'business'
                              ? 'Disconnect IntaSend'
                              : 'Remove Override'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </form>
            </>
          )}

          {/* Register STK Prompt Routing Control (Store Default or Branch Override) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Register STK Prompt Routing
                    {selectedBranchObj ? ` · ${selectedBranchObj.name}` : ' · Store Default'}
                  </h4>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
                  Choose the default M-Pesa STK Push gateway for cashiers at{' '}
                  {selectedBranchObj ? selectedBranchObj.name : 'all counters'}, and control whether cashiers can switch providers inside the Register payment modal.
                </p>
              </div>
              {selectedScope !== 'business' && hasBranchRoutingOverride && (
                <button
                  type="button"
                  onClick={() => handleSavePosStkRouting(true)}
                  disabled={isSavingRouting}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  Reset to Store Default
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Default Prompt Gateway
                </label>
                <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setRoutingDefaultProvider('daraja')}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                      routingDefaultProvider === 'daraja'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>Safaricom Daraja</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        effectiveScopeDarajaVerified
                          ? 'bg-emerald-500'
                          : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoutingDefaultProvider('intasend')}
                    className={`py-2 px-3 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 ${
                      routingDefaultProvider === 'intasend'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>IntaSend</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        effectiveScopeIntaSendVerified
                          ? 'bg-emerald-500'
                          : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  If the chosen default is unverified for a branch, checkout falls back to the verified gateway automatically.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Cashier Gateway Switcher
                </label>
                <button
                  type="button"
                  onClick={() => setRoutingAllowSwitch((v) => !v)}
                  className={`w-full py-2.5 px-3.5 rounded-lg border text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                    routingAllowSwitch
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="text-xs font-semibold">
                    {routingAllowSwitch
                      ? 'Allow cashiers to switch between verified gateways'
                      : 'Lock cashiers to owner default gateway'}
                  </span>
                  <span className="font-mono text-[11px] font-semibold shrink-0">
                    {routingAllowSwitch ? 'ON' : 'LOCKED'}
                  </span>
                </button>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Cashier switcher only appears when both Safaricom Daraja and IntaSend are verified for the counter.
                </p>
              </div>
            </div>

            {routingBanner && (
              <div
                className={`rounded-lg border p-3 flex items-start gap-2.5 text-xs ${
                  routingBanner.tone === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : routingBanner.tone === 'error'
                    ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                }`}
              >
                {routingBanner.tone === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : routingBanner.tone === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <ArrowLeftRight className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold">{routingBanner.title}</p>
                  {routingBanner.detail && (
                    <p className="mt-0.5 opacity-90">{routingBanner.detail}</p>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end pt-1">
              <button
                type="button"
                onClick={() => handleSavePosStkRouting(false)}
                disabled={isSavingRouting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                {isSavingRouting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>{isSavingRouting ? 'Saving Routing...' : 'Save Prompt Routing'}</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
