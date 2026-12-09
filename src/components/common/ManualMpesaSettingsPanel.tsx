import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  GitBranch,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  QrCode,
  Save,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { Business, Location, ManualMpesaConfig, ManualMpesaMode } from '../../types';
import { usePos } from '../../context/PosContext';
import { useCachedBrandingAsset } from '../../hooks/useCachedBrandingAsset';
import { optimizeMpesaStickerToBlob } from '../../utils/imageOptimizer';
import {
  isLegacyPlaceholderNumber,
  sanitizeManualMpesaAccount,
  sanitizeManualMpesaNumber,
} from '../../utils/manualMpesaConfig';
import { SettingsSectionHeader } from './SettingsSectionHeader';
import { MpesaStickerLightboxModal } from './MpesaStickerLightboxModal';

interface ManualMpesaSettingsPanelProps {
  targetBusiness: Business;
  locations?: Location[];
}

export const ManualMpesaSettingsPanel: React.FC<ManualMpesaSettingsPanelProps> = ({
  targetBusiness,
  locations: propLocations,
}) => {
  const {
    locations,
    currentUser,
    isSuperAdmin,
    saveBusinessManualMpesaSettings,
    saveLocationManualMpesaSettings,
    uploadManualMpesaStickerBlob,
    showToast,
  } = usePos();

  const isDemoBiz = targetBusiness.id === 'biz-demo';

  const isVerifiedOwner = useMemo(() => {
    if (isSuperAdmin) return true;
    if (!currentUser || currentUser.authProvider === 'credentials') return false;
    if (currentUser.role === 'business_owner' || currentUser.isBusinessOwner) return true;
    return Boolean(
      currentUser.email &&
        targetBusiness.ownerEmail &&
        currentUser.email.toLowerCase() === targetBusiness.ownerEmail.toLowerCase()
    );
  }, [isSuperAdmin, currentUser, targetBusiness.ownerEmail]);

  const businessBranches = useMemo(() => {
    const source = propLocations && propLocations.length > 0 ? propLocations : locations;
    return (source || []).filter((loc) => loc.businessId === targetBusiness.id);
  }, [propLocations, locations, targetBusiness.id]);

  // 'business' edits store-wide default; any locationId edits a branch override
  const [selectedScope, setSelectedScope] = useState<'business' | string>('business');

  const selectedBranchObj = useMemo(
    () => (selectedScope === 'business' ? null : businessBranches.find((b) => b.id === selectedScope) || null),
    [selectedScope, businessBranches]
  );

  const [mode, setMode] = useState<ManualMpesaMode>('buy_goods');
  const [tillNumber, setTillNumber] = useState('');
  const [paybillNumber, setPaybillNumber] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [useBranchOverride, setUseBranchOverride] = useState(false);
  const [inheritStoreSticker, setInheritStoreSticker] = useState(true);

  const [stickerUrl, setStickerUrl] = useState<string | null>(null);
  const [stickerR2Key, setStickerR2Key] = useState<string | null>(null);
  const [stickerFileName, setStickerFileName] = useState<string | undefined>(undefined);
  const [stickerWidth, setStickerWidth] = useState<number | undefined>(undefined);
  const [stickerHeight, setStickerHeight] = useState<number | undefined>(undefined);
  const [stickerAspectRatio, setStickerAspectRatio] = useState<string | undefined>(undefined);

  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingSticker, setIsUploadingSticker] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [statusBanner, setStatusBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const hydrateScopeForm = useCallback(
    (scope: 'business' | string) => {
      if (scope === 'business') {
        const cfg = targetBusiness.manualMpesaSettings;
        setMode(cfg?.mode === 'paybill' ? 'paybill' : 'buy_goods');
        setTillNumber(sanitizeManualMpesaNumber(cfg?.tillNumber));
        setPaybillNumber(sanitizeManualMpesaNumber(cfg?.paybillNumber));
        setAccountNumber(sanitizeManualMpesaAccount(cfg?.accountNumber));
        setUseBranchOverride(true);
        setInheritStoreSticker(true);
        setStickerUrl(cfg?.stickerUrl || null);
        setStickerR2Key(cfg?.stickerR2Key || null);
        setStickerFileName(cfg?.stickerFileName);
        setStickerWidth(cfg?.stickerWidth);
        setStickerHeight(cfg?.stickerHeight);
        setStickerAspectRatio(cfg?.stickerAspectRatio);
      } else {
        const branch = businessBranches.find((b) => b.id === scope);
        const branchCfg = branch?.manualMpesaSettings;
        const legacyTill =
          branch?.mpesaTill && !isLegacyPlaceholderNumber(branch.mpesaTill, 'till')
            ? sanitizeManualMpesaNumber(branch.mpesaTill)
            : '';
        const legacyPaybill =
          branch?.mpesaPaybill && !isLegacyPlaceholderNumber(branch.mpesaPaybill, 'paybill')
            ? sanitizeManualMpesaNumber(branch.mpesaPaybill)
            : '';

        setUseBranchOverride(Boolean(branchCfg?.useBranchOverride));
        setInheritStoreSticker(branchCfg?.inheritStoreSticker !== false);
        setMode(
          branchCfg?.mode === 'paybill'
            ? 'paybill'
            : branchCfg?.mode === 'buy_goods'
            ? 'buy_goods'
            : branch?.mpesaType === 'paybill' && legacyPaybill
            ? 'paybill'
            : targetBusiness.manualMpesaSettings?.mode || 'buy_goods'
        );
        setTillNumber(
          sanitizeManualMpesaNumber(branchCfg?.tillNumber) ||
            (branchCfg?.useBranchOverride ? '' : legacyTill)
        );
        setPaybillNumber(
          sanitizeManualMpesaNumber(branchCfg?.paybillNumber) ||
            (branchCfg?.useBranchOverride ? '' : legacyPaybill)
        );
        setAccountNumber(
          sanitizeManualMpesaAccount(branchCfg?.accountNumber) ||
            (branchCfg?.useBranchOverride ? '' : sanitizeManualMpesaAccount(branch?.mpesaAccount))
        );
        setStickerUrl(branchCfg?.stickerUrl || null);
        setStickerR2Key(branchCfg?.stickerR2Key || null);
        setStickerFileName(branchCfg?.stickerFileName);
        setStickerWidth(branchCfg?.stickerWidth);
        setStickerHeight(branchCfg?.stickerHeight);
        setStickerAspectRatio(branchCfg?.stickerAspectRatio);
      }
      setStatusBanner(null);
    },
    [targetBusiness.manualMpesaSettings, businessBranches]
  );

  useEffect(() => {
    setSelectedScope('business');
    hydrateScopeForm('business');
  }, [targetBusiness.id]);

  useEffect(() => {
    hydrateScopeForm(selectedScope);
  }, [selectedScope, hydrateScopeForm]);

  const storeStickerUrl = targetBusiness.manualMpesaSettings?.stickerUrl || null;
  const effectivePreviewStickerUrl =
    selectedScope !== 'business' && useBranchOverride
      ? stickerUrl || (inheritStoreSticker ? storeStickerUrl : null)
      : selectedScope !== 'business' && !useBranchOverride
      ? storeStickerUrl
      : stickerUrl;

  const stickerAsset = useCachedBrandingAsset(effectivePreviewStickerUrl, '');

  const buildPayload = (overrides?: Partial<ManualMpesaConfig>): ManualMpesaConfig => {
    const cleanTill = sanitizeManualMpesaNumber(tillNumber);
    const cleanPaybill = sanitizeManualMpesaNumber(paybillNumber);
    const cleanAccount = sanitizeManualMpesaAccount(accountNumber);

    return {
      enabled: selectedScope === 'business' ? true : useBranchOverride,
      ...(selectedScope !== 'business'
        ? {
            useBranchOverride,
            inheritStoreSticker,
          }
        : {}),
      mode,
      tillNumber: cleanTill,
      paybillNumber: cleanPaybill,
      accountNumber: cleanAccount,
      stickerUrl,
      stickerR2Key,
      stickerFileName,
      stickerWidth,
      stickerHeight,
      stickerAspectRatio,
      ...overrides,
    };
  };

  const validateBeforeSave = (payload: ManualMpesaConfig): string | null => {
    const isActiveConfig = selectedScope === 'business' || Boolean(payload.useBranchOverride);
    if (!isActiveConfig) return null;

    if (payload.mode === 'buy_goods') {
      if (payload.tillNumber && !/^\d{4,12}$/.test(payload.tillNumber)) {
        return 'Buy Goods Till number must contain 4 to 12 digits.';
      }
      if (!payload.tillNumber && !payload.stickerUrl && !(payload.useBranchOverride && payload.inheritStoreSticker && storeStickerUrl)) {
        return 'Enter a Buy Goods Till number or upload a Safaricom sticker.';
      }
    } else {
      if (payload.paybillNumber && !/^\d{4,12}$/.test(payload.paybillNumber)) {
        return 'Paybill Business Number must contain 4 to 12 digits.';
      }
      if (!payload.paybillNumber && !payload.stickerUrl && !(payload.useBranchOverride && payload.inheritStoreSticker && storeStickerUrl)) {
        return 'Enter a Paybill Business Number or upload a Safaricom sticker.';
      }
    }
    return null;
  };

  const persistConfig = async (payload: ManualMpesaConfig, successTitle: string, successDetail: string) => {
    const validationErr = validateBeforeSave(payload);
    if (validationErr) {
      setStatusBanner({ tone: 'error', title: validationErr });
      return;
    }

    setIsSaving(true);
    setStatusBanner(null);
    try {
      if (selectedScope === 'business') {
        await saveBusinessManualMpesaSettings(payload);
      } else {
        await saveLocationManualMpesaSettings(selectedScope, payload);
      }
      setStatusBanner({
        tone: 'success',
        title: successTitle,
        detail: successDetail,
      });
      showToast(successTitle, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Could not save Manual M-Pesa settings.';
      setStatusBanner({ tone: 'error', title: 'Save failed', detail: msg });
      showToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async () => {
    if (!isVerifiedOwner) return;
    const payload = buildPayload();
    const scopeLabel =
      selectedScope === 'business'
        ? 'Store default Manual M-Pesa details saved'
        : payload.useBranchOverride
        ? `Branch Manual M-Pesa override saved for ${selectedBranchObj?.name || 'branch'}`
        : `${selectedBranchObj?.name || 'Branch'} reset to inherit Store Default`;
    const detail =
      selectedScope !== 'business' && !payload.useBranchOverride
        ? 'Registers at this branch now follow your Store Default Till/Paybill and Safaricom sticker.'
        : 'Values remain locked across cashiers, registers, and login/logout cycles.';
    await persistConfig(payload, scopeLabel, detail);
  };

  const handleStickerFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isVerifiedOwner) return;

    if (isDemoBiz) {
      setStatusBanner({
        tone: 'error',
        title: 'Demo store uploads are disabled',
        detail: 'Sign in with a live merchant store to upload Safaricom stickers to Cloudflare R2.',
      });
      return;
    }

    setIsUploadingSticker(true);
    setUploadProgress(10);
    setStatusBanner(null);

    try {
      const optimized = await optimizeMpesaStickerToBlob(file);
      setUploadProgress(35);

      const uploaded = await uploadManualMpesaStickerBlob({
        locationId: selectedScope === 'business' ? null : selectedScope,
        blob: optimized.blob,
        fileName: file.name,
        contentType: optimized.contentType,
        width: optimized.width,
        height: optimized.height,
        aspectRatio: optimized.aspectRatioLabel,
        previousObjectKey: stickerR2Key,
        onProgress: (pct) => setUploadProgress(Math.max(35, Math.min(95, pct))),
      });

      setStickerUrl(uploaded.stickerUrl);
      setStickerR2Key(uploaded.stickerR2Key);
      setStickerFileName(uploaded.stickerFileName);
      setStickerWidth(uploaded.stickerWidth);
      setStickerHeight(uploaded.stickerHeight);
      setStickerAspectRatio(uploaded.stickerAspectRatio);

      if (selectedScope !== 'business' && !useBranchOverride) {
        setUseBranchOverride(true);
      }

      const payload = buildPayload({
        ...(selectedScope !== 'business' ? { useBranchOverride: true, enabled: true } : { enabled: true }),
        stickerUrl: uploaded.stickerUrl,
        stickerR2Key: uploaded.stickerR2Key,
        stickerFileName: uploaded.stickerFileName,
        stickerWidth: uploaded.stickerWidth,
        stickerHeight: uploaded.stickerHeight,
        stickerAspectRatio: uploaded.stickerAspectRatio,
      });

      if (selectedScope === 'business') {
        await saveBusinessManualMpesaSettings(payload);
      } else {
        await saveLocationManualMpesaSettings(selectedScope, payload);
      }

      setUploadProgress(100);
      setStatusBanner({
        tone: 'success',
        title: 'Safaricom sticker uploaded & saved',
        detail: `${uploaded.stickerWidth} × ${uploaded.stickerHeight} px (${uploaded.stickerAspectRatio}) stored persistently for all counter registers.`,
      });
      showToast('Safaricom M-Pesa sticker saved.', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to upload Safaricom M-Pesa sticker.';
      setStatusBanner({ tone: 'error', title: 'Sticker upload failed', detail: msg });
      showToast(msg, 'error');
    } finally {
      setIsUploadingSticker(false);
      setUploadProgress(0);
    }
  };

  const handleRemoveSticker = async () => {
    if (!isVerifiedOwner || (!stickerUrl && !stickerR2Key)) return;

    setStickerUrl(null);
    setStickerR2Key(null);
    setStickerFileName(undefined);
    setStickerWidth(undefined);
    setStickerHeight(undefined);
    setStickerAspectRatio(undefined);

    const payload = buildPayload({
      stickerUrl: null,
      stickerR2Key: null,
      stickerFileName: undefined,
      stickerWidth: undefined,
      stickerHeight: undefined,
      stickerAspectRatio: undefined,
    });

    // If neither number nor sticker remains for an active scope, still persist clean removal
    setIsSaving(true);
    setStatusBanner(null);
    try {
      if (selectedScope === 'business') {
        await saveBusinessManualMpesaSettings(payload);
      } else {
        await saveLocationManualMpesaSettings(selectedScope, payload);
      }
      setStatusBanner({
        tone: 'info',
        title: 'Safaricom sticker removed',
        detail: 'Dynamic QR checkout continues using your saved Till or Paybill number.',
      });
      showToast('Safaricom sticker removed.', 'info');
    } catch (err: any) {
      const msg = err?.message || 'Could not remove sticker.';
      setStatusBanner({ tone: 'error', title: 'Remove failed', detail: msg });
      showToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const storeDefaultMeta = targetBusiness.manualMpesaSettings;
  const storeDefaultLabel = storeDefaultMeta
    ? storeDefaultMeta.mode === 'paybill'
      ? storeDefaultMeta.paybillNumber
        ? `Paybill ${storeDefaultMeta.paybillNumber}`
        : storeDefaultMeta.stickerUrl
        ? 'Sticker Saved'
        : 'Unconfigured'
      : storeDefaultMeta.tillNumber
      ? `Till ${storeDefaultMeta.tillNumber}`
      : storeDefaultMeta.stickerUrl
      ? 'Sticker Saved'
      : 'Unconfigured'
    : 'Store Default Unconfigured';

  const isEditingBranchWithoutOverride = selectedScope !== 'business' && !useBranchOverride;
  const hasOwnSticker = Boolean(stickerUrl);

  return (
    <div className="space-y-5" id="manual-mpesa-settings-panel">
      <SettingsSectionHeader
        title="Manual M-Pesa Payment Details & Safaricom Sticker"
        description="Save your Buy Goods Till or Paybill numbers and upload your Safaricom-issued payment sticker. These owner-configured details persist across logins and are locked for cashiers during checkout."
        meta={
          <span className="inline-flex items-center gap-1.5 font-mono text-xs">
            <span
              className={`w-2 h-2 rounded-full ${
                storeDefaultMeta?.tillNumber || storeDefaultMeta?.paybillNumber || storeDefaultMeta?.stickerUrl
                  ? 'bg-emerald-500'
                  : 'bg-slate-400 dark:bg-slate-600'
              }`}
            />
            <span
              className={
                storeDefaultMeta?.tillNumber || storeDefaultMeta?.paybillNumber || storeDefaultMeta?.stickerUrl
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              {storeDefaultLabel}
            </span>
          </span>
        }
      />

      {!isVerifiedOwner && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Locked by Business Owner</p>
            <p className="text-amber-700 dark:text-amber-300/90 mt-0.5">
              Only a verified Business Owner account can modify manual Till/Paybill numbers or replace the Safaricom sticker.
            </p>
          </div>
        </div>
      )}

      {/* Scope Selector: Store Default vs Per-Branch Overrides */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Configuration Scope
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Configure a Store-Wide manual M-Pesa default, or enable overrides on individual branches that settle into separate tills.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Locked at Staff Checkout</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            id="manual-mpesa-scope-business-btn"
            onClick={() => setSelectedScope('business')}
            className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
              selectedScope === 'business'
                ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span>Store Default</span>
          </button>

          {businessBranches.map((branch) => {
            const bCfg = branch.manualMpesaSettings;
            const hasOverride = Boolean(bCfg?.useBranchOverride);
            const summary = hasOverride
              ? bCfg?.mode === 'paybill'
                ? bCfg.paybillNumber
                  ? `Paybill ${bCfg.paybillNumber}`
                  : 'Override'
                : bCfg?.tillNumber
                ? `Till ${bCfg.tillNumber}`
                : 'Override'
              : 'Inherits Default';

            return (
              <button
                key={branch.id}
                type="button"
                id={`manual-mpesa-scope-branch-${branch.id}`}
                onClick={() => setSelectedScope(branch.id)}
                className={`px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-2 transition cursor-pointer ${
                  selectedScope === branch.id
                    ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5 shrink-0" />
                <span>{branch.name}</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {summary}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Per-Branch Override Toggle */}
      {selectedScope !== 'business' && selectedBranchObj && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Override Store Default for {selectedBranchObj.name}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {useBranchOverride
                ? 'Active — checkout at this branch displays the branch-specific Till/Paybill below.'
                : `Inheriting Store Default (${storeDefaultLabel}). Enable override to assign a separate branch Till or Paybill.`}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={useBranchOverride}
              disabled={!isVerifiedOwner}
              onChange={(e) => setUseBranchOverride(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
            />
            <span>Use Branch Override</span>
          </label>
        </div>
      )}

      {/* Main Editor Form + Sticker Card */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Till / Paybill Inputs */}
          <div className="lg:col-span-7 space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Manual M-Pesa Payment Method
              </label>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1">
                <button
                  type="button"
                  disabled={!isVerifiedOwner || isEditingBranchWithoutOverride}
                  onClick={() => setMode('buy_goods')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    mode === 'buy_goods'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Buy Goods (Till)
                </button>
                <button
                  type="button"
                  disabled={!isVerifiedOwner || isEditingBranchWithoutOverride}
                  onClick={() => setMode('paybill')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    mode === 'paybill'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Paybill (Business No. &amp; Account)
                </button>
              </div>
            </div>

            {mode === 'buy_goods' ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="manual-mpesa-till-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Buy Goods Till Number
                </label>
                <input
                  id="manual-mpesa-till-input"
                  type="text"
                  inputMode="numeric"
                  disabled={!isVerifiedOwner || isEditingBranchWithoutOverride}
                  value={tillNumber}
                  onChange={(e) => setTillNumber(sanitizeManualMpesaNumber(e.target.value))}
                  placeholder="Enter store Till number (e.g. 5412098)"
                  maxLength={12}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-900 disabled:text-slate-500"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Displayed to cashiers and customers on Manual M-Pesa QR &amp; Till checkout.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-mpesa-paybill-input"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Paybill Business Number
                  </label>
                  <input
                    id="manual-mpesa-paybill-input"
                    type="text"
                    inputMode="numeric"
                    disabled={!isVerifiedOwner || isEditingBranchWithoutOverride}
                    value={paybillNumber}
                    onChange={(e) => setPaybillNumber(sanitizeManualMpesaNumber(e.target.value))}
                    placeholder="e.g. 4092811"
                    maxLength={12}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-900 disabled:text-slate-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-mpesa-account-input"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Account Number / Reference
                  </label>
                  <input
                    id="manual-mpesa-account-input"
                    type="text"
                    disabled={!isVerifiedOwner || isEditingBranchWithoutOverride}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(sanitizeManualMpesaAccount(e.target.value))}
                    placeholder="e.g. MAIN-COUNTER"
                    maxLength={48}
                    className="w-full px-3 py-2 text-sm font-mono font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-900 disabled:text-slate-500"
                  />
                </div>
              </div>
            )}

            {selectedScope !== 'business' && useBranchOverride && (
              <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={inheritStoreSticker}
                  disabled={!isVerifiedOwner}
                  onChange={(e) => setInheritStoreSticker(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                />
                <span>
                  Fall back to Store Default Safaricom sticker when this branch has no custom branch sticker uploaded
                </span>
              </label>
            )}

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                id="save-manual-mpesa-settings-btn"
                disabled={!isVerifiedOwner || isSaving || isUploadingSticker}
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>
                  {selectedScope === 'business'
                    ? 'Save Store Default'
                    : useBranchOverride
                    ? 'Save Branch Override'
                    : 'Save Inheritance Mode'}
                </span>
              </button>

              {effectivePreviewStickerUrl && (
                <button
                  type="button"
                  onClick={() => setIsLightboxOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Enlarge Sticker</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Safaricom-Issued Sticker Upload & Crisp Preview */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Safaricom-Issued M-Pesa Sticker
              </span>
              {stickerWidth && stickerHeight && hasOwnSticker && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {stickerWidth} × {stickerHeight} px · {stickerAspectRatio || 'Auto'}
                </span>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={handleStickerFileSelected}
              className="hidden"
            />

            {effectivePreviewStickerUrl ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 space-y-3">
                <div className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-center min-h-[176px] max-h-56 overflow-hidden">
                  {stickerAsset.src && !stickerAsset.cdnFailed ? (
                    <img
                      src={stickerAsset.src}
                      alt="Safaricom M-Pesa Payment Sticker Preview"
                      referrerPolicy="no-referrer"
                      onError={stickerAsset.handleImageError}
                      className="max-h-48 w-auto h-auto object-contain rounded"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-slate-400 py-6">
                      <QrCode className="w-7 h-7" />
                      <span className="text-xs font-medium">Sticker preview unavailable offline</span>
                    </div>
                  )}
                </div>

                {selectedScope !== 'business' && !hasOwnSticker && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Showing Store Default Safaricom sticker. Upload a branch image to override it.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setIsLightboxOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Enlarge</span>
                  </button>

                  {isVerifiedOwner && !isEditingBranchWithoutOverride && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isUploadingSticker || isSaving}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer disabled:opacity-50"
                      >
                        {isUploadingSticker ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <UploadCloud className="w-3.5 h-3.5" />
                        )}
                        <span>{hasOwnSticker ? 'Replace' : 'Upload Branch Sticker'}</span>
                      </button>

                      {hasOwnSticker && (
                        <button
                          type="button"
                          disabled={isUploadingSticker || isSaving}
                          onClick={handleRemoveSticker}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={!isVerifiedOwner || isEditingBranchWithoutOverride || isUploadingSticker}
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-emerald-500 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 p-6 flex flex-col items-center justify-center text-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  {isUploadingSticker ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-5 h-5" />
                  )}
                </div>
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {isUploadingSticker
                      ? `Uploading sticker (${uploadProgress}%)...`
                      : 'Upload Safaricom M-Pesa Sticker'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    PNG, JPG, WebP, or SVG · Preserves full portrait/square proportions (max 5 MB)
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>

        {statusBanner && (
          <div
            className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-xs ${
              statusBanner.tone === 'success'
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                : statusBanner.tone === 'error'
                ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200'
            }`}
          >
            {statusBanner.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="font-semibold">{statusBanner.title}</p>
              {statusBanner.detail && <p className="opacity-90 mt-0.5">{statusBanner.detail}</p>}
            </div>
          </div>
        )}
      </div>

      <MpesaStickerLightboxModal
        isOpen={isLightboxOpen}
        onClose={() => setIsLightboxOpen(false)}
        stickerUrl={effectivePreviewStickerUrl}
        businessName={targetBusiness.name}
        branchName={selectedBranchObj?.name}
        mode={mode}
        tillNumber={tillNumber}
        paybillNumber={paybillNumber}
        accountNumber={accountNumber}
        sourceLabel={selectedScope === 'business' ? 'Store Default' : useBranchOverride ? 'Branch Override' : 'Inherited Default'}
      />
    </div>
  );
};
