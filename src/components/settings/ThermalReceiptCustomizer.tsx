import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Lock,
  Receipt,
  RotateCcw,
  Save,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import {
  BusinessHardwareSettings,
  ReceiptLogoPosition,
  ReceiptLogoSize,
  ReceiptTextAlignment,
} from '../../types';
import {
  DEFAULT_RECEIPT_CUSTOMIZATION,
  getReceiptFlexJustifyClass,
  getReceiptLogoSizeClass,
  getReceiptTextAlignmentClass,
  resolveReceiptCustomization,
} from '../../utils/receiptLayout';
import { validateKraPinStrict } from '../../utils/privacyAndKraSecurity';
import { resizeImageToStandardAspectRatio } from '../../utils/imageOptimizer';
import { BUNDLED_STATIC_LOGO_PATH, readCachedTenantLogo } from '../../lib/r2StorageService';
import { useCachedBrandingAsset } from '../../hooks/useCachedBrandingAsset';
import { isEtimsRelayEnabled } from '../../utils/etimsDisplay';

const LOGO_POSITION_OPTIONS: Array<{
  id: ReceiptLogoPosition;
  label: string;
  hint: string;
}> = [
  { id: 'top_center', label: 'Top Center', hint: 'Centered above store name' },
  { id: 'top_left', label: 'Top Left', hint: 'Left of store header' },
  { id: 'top_right', label: 'Top Right', hint: 'Right of store header' },
  { id: 'below_header', label: 'Below Info', hint: 'Under address & PIN' },
  { id: 'bottom_center', label: 'Bottom Footer', hint: 'Above return policy' },
  { id: 'hidden', label: 'No Logo', hint: 'Text-only thermal slip' },
];

const LOGO_SIZE_OPTIONS: Array<{
  id: ReceiptLogoSize;
  label: string;
}> = [
  { id: 'compact', label: 'Compact' },
  { id: 'standard', label: 'Standard' },
  { id: 'large', label: 'Large' },
];

const ALIGNMENT_OPTIONS: Array<{
  id: ReceiptTextAlignment;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'left', label: 'Left', icon: AlignLeft },
  { id: 'center', label: 'Center', icon: AlignCenter },
  { id: 'right', label: 'Right', icon: AlignRight },
];

const HEADER_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'Welcome Note', value: 'Karibu Tena! Fresh Quality Guaranteed Daily' },
  { label: 'Opening Hours', value: 'Open Daily: 7:00 AM - 9:30 PM' },
  { label: 'Till / Paybill', value: 'M-Pesa Paybill: 247247 · Acc: STORE01' },
];

const FOOTER_PRESETS: Array<{ label: string; value: string }> = [
  {
    label: '7-Day Exchange',
    value: 'Goods once sold are exchangeable within 7 days with original receipt & intact tags.',
  },
  {
    label: 'Final Sale Policy',
    value: 'Please verify items and change before leaving the counter. No cash refunds.',
  },
  {
    label: 'Support & Socials',
    value: 'Questions? Call +254 700 000000\nFollow @ourstore on Instagram & TikTok',
  },
];

const PositionDiagram: React.FC<{ position: ReceiptLogoPosition; active: boolean }> = ({
  position,
  active,
}) => {
  const blockTone = active ? 'bg-blue-600 dark:bg-blue-400' : 'bg-slate-400 dark:bg-slate-500';
  const lineTone = active ? 'bg-blue-300/90 dark:bg-blue-700' : 'bg-slate-200 dark:bg-slate-700';

  return (
    <div className="w-10 h-11 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 flex flex-col justify-between shrink-0">
      {position === 'top_center' && (
        <>
          <div className={`w-4 h-2 rounded-[2px] mx-auto ${blockTone}`} />
          <div className="space-y-0.5">
            <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
            <div className={`w-3/4 h-1 rounded-[1px] mx-auto ${lineTone}`} />
          </div>
          <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
        </>
      )}
      {position === 'top_left' && (
        <>
          <div className="flex items-start gap-1">
            <div className={`w-3 h-3 rounded-[2px] shrink-0 ${blockTone}`} />
            <div className="flex-1 space-y-0.5 pt-0.5">
              <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
              <div className={`w-2/3 h-1 rounded-[1px] ${lineTone}`} />
            </div>
          </div>
          <div className="space-y-0.5">
            <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
            <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
          </div>
        </>
      )}
      {position === 'top_right' && (
        <>
          <div className="flex items-start gap-1">
            <div className="flex-1 space-y-0.5 pt-0.5">
              <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
              <div className={`w-2/3 h-1 rounded-[1px] ml-auto ${lineTone}`} />
            </div>
            <div className={`w-3 h-3 rounded-[2px] shrink-0 ${blockTone}`} />
          </div>
          <div className="space-y-0.5">
            <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
            <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
          </div>
        </>
      )}
      {position === 'below_header' && (
        <>
          <div className="space-y-0.5">
            <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
            <div className={`w-2/3 h-1 rounded-[1px] mx-auto ${lineTone}`} />
          </div>
          <div className={`w-4 h-2 rounded-[2px] mx-auto ${blockTone}`} />
          <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
        </>
      )}
      {position === 'bottom_center' && (
        <>
          <div className="space-y-0.5">
            <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
            <div className={`w-3/4 h-1 rounded-[1px] mx-auto ${lineTone}`} />
          </div>
          <div className={`w-full h-1 rounded-[1px] ${lineTone}`} />
          <div className={`w-4 h-2 rounded-[2px] mx-auto ${blockTone}`} />
        </>
      )}
      {position === 'hidden' && (
        <div className="w-full h-full flex items-center justify-center text-slate-400 dark:text-slate-500">
          <EyeOff className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );
};

export const ThermalReceiptCustomizer: React.FC = () => {
  const {
    currentBusiness,
    currentLocation,
    currentUser,
    isSuperAdmin,
    isDemoSession,
    receiptFormat,
    updateBusinessProfile,
    uploadBusinessBrandingLogoBlob,
    saveBusinessBrandingLogo,
    showToast,
  } = usePos();

  const isOwner = useMemo(() => {
    if (isSuperAdmin || currentUser?.role === 'business_owner') return true;
    const userEmail = currentUser?.email?.trim().toLowerCase();
    const ownerEmail = currentBusiness?.ownerEmail?.trim().toLowerCase();
    return Boolean(userEmail && ownerEmail && userEmail === ownerEmail);
  }, [isSuperAdmin, currentUser?.role, currentUser?.email, currentBusiness?.ownerEmail]);

  const savedLayout = useMemo(
    () => resolveReceiptCustomization(currentBusiness?.hardwareSettings),
    [currentBusiness?.hardwareSettings]
  );

  const [headerNote, setHeaderNote] = useState(savedLayout.headerNote);
  const [footerNote, setFooterNote] = useState(savedLayout.footerNote);
  const [headerAlignment, setHeaderAlignment] = useState<ReceiptTextAlignment>(
    savedLayout.headerAlignment
  );
  const [footerAlignment, setFooterAlignment] = useState<ReceiptTextAlignment>(
    savedLayout.footerAlignment
  );
  const [logoPosition, setLogoPosition] = useState<ReceiptLogoPosition>(savedLayout.logoPosition);
  const [logoSize, setLogoSize] = useState<ReceiptLogoSize>(savedLayout.logoSize);
  const [showBranchAddress, setShowBranchAddress] = useState(savedLayout.showBranchAddress);
  const [showTaxPin, setShowTaxPin] = useState(savedLayout.showTaxPin);
  const [showBarcode, setShowBarcode] = useState(savedLayout.showBarcode);
  const [taxPin, setTaxPin] = useState(currentBusiness?.taxNumber || '');

  const [previewFormat, setPreviewFormat] = useState<'80mm' | '58mm' | 'standard'>(
    receiptFormat || '80mm'
  );
  const [enhancedGrid, setEnhancedGrid] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHeaderNote(savedLayout.headerNote);
    setFooterNote(savedLayout.footerNote);
    setHeaderAlignment(savedLayout.headerAlignment);
    setFooterAlignment(savedLayout.footerAlignment);
    setLogoPosition(savedLayout.logoPosition);
    setLogoSize(savedLayout.logoSize);
    setShowBranchAddress(savedLayout.showBranchAddress);
    setShowTaxPin(savedLayout.showTaxPin);
    setShowBarcode(savedLayout.showBarcode);
  }, [savedLayout]);

  useEffect(() => {
    setTaxPin(currentBusiness?.taxNumber || '');
  }, [currentBusiness?.taxNumber]);

  useEffect(() => {
    setPreviewFormat(receiptFormat || '80mm');
  }, [receiptFormat]);

  const cachedTenantLogo =
    currentBusiness?.id && currentBusiness.id !== 'biz-demo'
      ? readCachedTenantLogo(currentBusiness.id)
      : null;

  const hasConfiguredBrandLogo = Boolean(
    currentBusiness?.brandingSettings?.logoUrl ||
      cachedTenantLogo?.url ||
      currentBusiness?.brandingSettings?.logoBase64
  );

  const brandLogoSource =
    currentBusiness?.brandingSettings?.logoUrl ||
    cachedTenantLogo?.url ||
    currentBusiness?.brandingSettings?.logoBase64 ||
    null;

  const resolvedBrandLogo = useCachedBrandingAsset(brandLogoSource, BUNDLED_STATIC_LOGO_PATH);

  const effectiveEnv = currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
  const pinValidation = useMemo(
    () =>
      validateKraPinStrict(taxPin, {
        required: false,
        allowPlaceholderInSandbox: effectiveEnv === 'sandbox',
      }),
    [taxPin, effectiveEnv]
  );

  const isDirty = useMemo(() => {
    const cleanPin = (pinValidation.normalized || '').trim().toUpperCase();
    const existingPin = (currentBusiness?.taxNumber || '').trim().toUpperCase();
    return (
      headerNote.trim() !== savedLayout.headerNote ||
      footerNote.trim() !== savedLayout.footerNote ||
      headerAlignment !== savedLayout.headerAlignment ||
      footerAlignment !== savedLayout.footerAlignment ||
      logoPosition !== savedLayout.logoPosition ||
      logoSize !== savedLayout.logoSize ||
      showBranchAddress !== savedLayout.showBranchAddress ||
      showTaxPin !== savedLayout.showTaxPin ||
      showBarcode !== savedLayout.showBarcode ||
      cleanPin !== existingPin
    );
  }, [
    headerNote,
    footerNote,
    headerAlignment,
    footerAlignment,
    logoPosition,
    logoSize,
    showBranchAddress,
    showTaxPin,
    showBarcode,
    pinValidation.normalized,
    currentBusiness?.taxNumber,
    savedLayout,
  ]);

  const handleSaveLayout = () => {
    if (!isOwner) {
      showToast('Only the verified store owner can save thermal receipt customization.', 'error');
      return;
    }

    if (!pinValidation.isValid) {
      showToast(pinValidation.reason || 'Invalid KRA eTIMS Tax PIN.', 'error');
      return;
    }

    const cleanPin = (pinValidation.normalized || '').trim().toUpperCase();
    const existingPin = (currentBusiness?.taxNumber || '').trim().toUpperCase();
    const pinChanged = cleanPin !== existingPin;

    const nextHardwareSettings: BusinessHardwareSettings = {
      ...(currentBusiness?.hardwareSettings || {}),
      printerHeaderNote: headerNote.trim(),
      printerFooterNote: footerNote.trim(),
      receiptHeaderAlignment: headerAlignment,
      receiptFooterAlignment: footerAlignment,
      receiptLogoPosition: logoPosition,
      receiptLogoSize: logoSize,
      showReceiptBranchAddress: showBranchAddress,
      showReceiptTaxPin: showTaxPin,
      showReceiptBarcode: showBarcode,
      updatedAt: new Date().toISOString(),
    };

    updateBusinessProfile({
      hardwareSettings: nextHardwareSettings,
      ...(pinChanged
        ? {
            taxNumber: cleanPin,
            ...(currentBusiness?.taxSettings
              ? {
                  taxSettings: {
                    ...currentBusiness.taxSettings,
                    taxNumber: cleanPin,
                    taxPinVerificationStatus: pinValidation.isPlaceholder
                      ? 'sandbox_placeholder'
                      : 'unverified',
                  },
                }
              : {}),
          }
        : {}),
    });
  };

  const handleResetDefaults = () => {
    if (!isOwner) return;
    setHeaderNote(DEFAULT_RECEIPT_CUSTOMIZATION.headerNote);
    setFooterNote(DEFAULT_RECEIPT_CUSTOMIZATION.footerNote);
    setHeaderAlignment(DEFAULT_RECEIPT_CUSTOMIZATION.headerAlignment);
    setFooterAlignment(DEFAULT_RECEIPT_CUSTOMIZATION.footerAlignment);
    setLogoPosition(DEFAULT_RECEIPT_CUSTOMIZATION.logoPosition);
    setLogoSize(DEFAULT_RECEIPT_CUSTOMIZATION.logoSize);
    setShowBranchAddress(DEFAULT_RECEIPT_CUSTOMIZATION.showBranchAddress);
    setShowTaxPin(DEFAULT_RECEIPT_CUSTOMIZATION.showTaxPin);
    setShowBarcode(DEFAULT_RECEIPT_CUSTOMIZATION.showBarcode);
    showToast('Draft reset to default thermal layout. Save to apply.', 'info');
  };

  const handleLogoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!isOwner) {
      showToast('Only the verified store owner can change the receipt logo.', 'error');
      return;
    }

    if (isDemoSession || currentBusiness?.id === 'biz-demo') {
      showToast(
        'Demo stores cannot upload custom logos to Cloudflare R2. Sign in with a merchant account.',
        'warning'
      );
      return;
    }

    setIsUploadingLogo(true);
    try {
      const resized = await resizeImageToStandardAspectRatio(file, {
        targetWidth: 400,
        targetHeight: 100,
        mode: 'contain',
        outputMimeType: 'image/png',
        quality: 0.92,
      });

      await uploadBusinessBrandingLogoBlob({
        blob: resized.blob,
        fileName: file.name,
        contentType: resized.contentType,
        width: resized.width,
        height: resized.height,
        aspectRatio: resized.aspectRatioLabel,
      });

      if (logoPosition === 'hidden') {
        setLogoPosition('top_center');
      }

      showToast('Receipt logo uploaded and synced across terminals.', 'success');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to upload receipt logo to Cloudflare R2.';
      showToast(msg, 'error');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!isOwner) return;
    setIsUploadingLogo(true);
    try {
      await saveBusinessBrandingLogo(null);
      showToast('Store receipt logo removed.', 'info');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to remove receipt logo.';
      showToast(msg, 'error');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const previewWidthClass =
    previewFormat === '58mm'
      ? 'max-w-[238px]'
      : previewFormat === 'standard'
      ? 'max-w-[336px]'
      : 'max-w-[292px]';

  const logoSizeClass = getReceiptLogoSizeClass(logoSize, previewFormat === '58mm');
  const headerAlignClass = getReceiptTextAlignmentClass(headerAlignment);
  const footerAlignClass = getReceiptTextAlignmentClass(footerAlignment);
  const headerJustifyClass = getReceiptFlexJustifyClass(headerAlignment);
  const currency = currentLocation.currency || 'KES';

  const renderPreviewLogo = (extraClass = '') => {
    if (logoPosition === 'hidden') return null;

    if (hasConfiguredBrandLogo) {
      return (
        <img
          src={resolvedBrandLogo.src}
          alt="Store receipt logo"
          referrerPolicy="no-referrer"
          onError={resolvedBrandLogo.handleImageError}
          className={`${logoSizeClass} object-contain shrink-0 ${extraClass}`}
        />
      );
    }

    return (
      <div
        className={`px-2 py-1 border border-dashed border-slate-300 text-[8px] font-sans text-slate-400 uppercase tracking-wider shrink-0 ${extraClass}`}
      >
        Store Logo
      </div>
    );
  };

  return (
    <div id="thermal-receipt-customizer" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Thermal Receipt Customizer</span>
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Configure logo placement, scale, custom multi-line headers, return policy footers, and live roll layout.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>{isOwner ? 'Store Owner Control' : 'Read-Only View'}</span>
          {isDirty && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <span className="font-medium text-amber-600 dark:text-amber-400">Unsaved changes</span>
            </>
          )}
        </div>
      </div>

      {!isOwner && (
        <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            Only the verified Store Owner can modify receipt headers, footers, and logo positioning. You can preview the current store layout below.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Controls Column */}
        <div className="xl:col-span-7 space-y-4">
          {/* 1. Store Logo & Positioning */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-16 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                  {hasConfiguredBrandLogo ? (
                    <img
                      src={resolvedBrandLogo.src}
                      alt="Configured store logo"
                      referrerPolicy="no-referrer"
                      onError={resolvedBrandLogo.handleImageError}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <ImageIcon className="w-4 h-4 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 block">
                    Receipt Header / Footer Logo
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                    {hasConfiguredBrandLogo
                      ? currentBusiness?.brandingSettings?.logoFileName || 'Synced store logo (4:1 thermal ready)'
                      : 'No custom logo uploaded yet · Using placeholder in preview'}
                  </span>
                </div>
              </div>

              {isOwner && (
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleLogoFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingLogo}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="w-3.5 h-3.5" />
                    )}
                    <span>{hasConfiguredBrandLogo ? 'Change Logo' : 'Upload Logo'}</span>
                  </button>
                  {hasConfiguredBrandLogo && (
                    <button
                      type="button"
                      disabled={isUploadingLogo}
                      onClick={handleRemoveLogo}
                      title="Remove uploaded logo"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Logo Position
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {LOGO_POSITION_OPTIONS.find((p) => p.id === logoPosition)?.hint}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {LOGO_POSITION_OPTIONS.map((opt) => {
                  const active = logoPosition === opt.id;
                  return (
                    <button
                      key={opt.id}
                      id={`receipt-logo-pos-${opt.id}`}
                      type="button"
                      disabled={!isOwner}
                      onClick={() => setLogoPosition(opt.id)}
                      className={`p-2 rounded-lg border text-left transition flex items-center gap-2.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                        active
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <PositionDiagram position={opt.id} active={active} />
                      <div className="min-w-0">
                        <span className="text-xs font-semibold block truncate">{opt.label}</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block leading-tight mt-0.5">
                          {opt.id === 'hidden'
                            ? 'Hide logo'
                            : opt.id.startsWith('top_')
                            ? 'Top header'
                            : opt.id === 'below_header'
                            ? 'Mid header'
                            : 'Bottom slip'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Logo Print Scale
              </span>
              <div className="inline-grid grid-cols-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                {LOGO_SIZE_OPTIONS.map((sz) => {
                  const active = logoSize === sz.id;
                  const disabled = !isOwner || logoPosition === 'hidden';
                  return (
                    <button
                      key={sz.id}
                      id={`receipt-logo-size-${sz.id}`}
                      type="button"
                      disabled={disabled}
                      onClick={() => setLogoSize(sz.id)}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {sz.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Custom Header & Display Options */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <label
                  htmlFor="receipt-custom-header-input"
                  className="text-xs font-semibold text-slate-900 dark:text-slate-100 block"
                >
                  Custom Receipt Header
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Printed beneath store details on every receipt, PDF, and Bluetooth slip.
                </span>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shrink-0">
                {ALIGNMENT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = headerAlignment === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isOwner}
                      onClick={() => setHeaderAlignment(opt.id)}
                      title={`Align header ${opt.label.toLowerCase()}`}
                      className={`px-2 py-1 rounded-md text-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <textarea
              id="receipt-custom-header-input"
              rows={2}
              maxLength={240}
              disabled={!isOwner}
              value={headerNote}
              onChange={(e) => setHeaderNote(e.target.value)}
              placeholder="e.g. Karibu Tena! Open Mon-Sun 7AM - 10PM&#10;M-Pesa Till: 5482910"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {HEADER_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={!isOwner}
                    onClick={() => setHeaderNote(preset.value)}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 transition cursor-pointer disabled:opacity-50"
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                {headerNote.length}/240
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label
                  htmlFor="receipt-kra-pin-input"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1"
                >
                  KRA eTIMS Tax PIN
                </label>
                <input
                  id="receipt-kra-pin-input"
                  type="text"
                  maxLength={11}
                  disabled={!isOwner}
                  value={taxPin}
                  onChange={(e) => setTaxPin(e.target.value.toUpperCase())}
                  placeholder="e.g. A011001890C"
                  className="w-full px-3 py-1.5 text-xs font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
                {!pinValidation.isValid && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {pinValidation.reason}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 pt-0.5">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Slip Elements
                </span>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isOwner}
                    checked={showBranchAddress}
                    onChange={(e) => setShowBranchAddress(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-blue-600"
                  />
                  <span>Show branch address & phone</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isOwner}
                    checked={showTaxPin}
                    onChange={(e) => setShowTaxPin(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-blue-600"
                  />
                  <span>Show KRA Tax PIN line</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isOwner}
                    checked={showBarcode}
                    onChange={(e) => setShowBarcode(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-blue-600"
                  />
                  <span>Show bottom receipt barcode</span>
                </label>
              </div>
            </div>
          </div>

          {/* 3. Custom Footer / Return Policy */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <label
                  htmlFor="receipt-custom-footer-input"
                  className="text-xs font-semibold text-slate-900 dark:text-slate-100 block"
                >
                  Custom Receipt Footer & Return Policy
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Multi-line message printed at the bottom of printed and shared receipts.
                </span>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 shrink-0">
                {ALIGNMENT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = footerAlignment === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!isOwner}
                      onClick={() => setFooterAlignment(opt.id)}
                      title={`Align footer ${opt.label.toLowerCase()}`}
                      className={`px-2 py-1 rounded-md text-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <textarea
              id="receipt-custom-footer-input"
              rows={3}
              maxLength={320}
              disabled={!isOwner}
              value={footerNote}
              onChange={(e) => setFooterNote(e.target.value)}
              placeholder="e.g. Goods once sold cannot be returned after 7 days.&#10;Thank you for supporting local retail!"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500/30 disabled:opacity-60"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {FOOTER_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={!isOwner}
                    onClick={() => setFooterNote(preset.value)}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 transition cursor-pointer disabled:opacity-50"
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                {footerNote.length}/320
              </span>
            </div>
          </div>

          {/* Save / Reset Controls */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              id="save-receipt-customizer-btn"
              type="button"
              disabled={!isOwner || !pinValidation.isValid}
              onClick={handleSaveLayout}
              className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-lg font-semibold text-xs transition cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isDirty ? 'Save Receipt Layout' : 'Receipt Layout Saved'}</span>
            </button>
            <button
              id="reset-receipt-customizer-btn"
              type="button"
              disabled={!isOwner}
              onClick={handleResetDefaults}
              className="py-2.5 px-4 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg font-medium text-xs transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          </div>
        </div>

        {/* Live Interactive Thermal Roll Preview Column */}
        <div className="xl:col-span-5 bg-slate-100 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col items-center">
          <div className="w-full flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
              {(['58mm', '80mm', 'standard'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setPreviewFormat(fmt)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                    previewFormat === fmt
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {fmt === 'standard' ? 'Std' : fmt}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-slate-600 dark:text-slate-300 select-none">
              <input
                type="checkbox"
                checked={enhancedGrid}
                onChange={(e) => setEnhancedGrid(e.target.checked)}
                className="w-3.5 h-3.5 text-blue-600 rounded"
              />
              <span>Alignment Grid</span>
            </label>
          </div>

          <div
            className={`relative bg-white text-slate-900 w-full ${previewWidthClass} rounded-lg border border-slate-300 p-4 font-mono text-[11px] space-y-2 select-none overflow-hidden transition-all duration-200`}
          >
            {enhancedGrid && (
              <div className="absolute inset-0 pointer-events-none z-20 bg-blue-500/5">
                <div className="absolute inset-0 grid grid-cols-6 divide-x divide-blue-500/25 border border-blue-500/30">
                  <div className="h-full" />
                  <div className="h-full" />
                  <div className="h-full" />
                  <div className="h-full" />
                  <div className="h-full" />
                  <div className="h-full" />
                </div>
                <div className="absolute inset-y-0 left-1/2 w-px border-r border-dashed border-rose-500/60" />
                <div className="absolute top-1 right-1 bg-slate-900/85 text-white text-[9px] font-sans font-medium px-1.5 py-0.5 rounded">
                  {previewFormat === '58mm' ? '32-col · 58mm' : previewFormat === '80mm' ? '48-col · 80mm' : 'Full Page'}
                </div>
              </div>
            )}

            {/* Top Header Section */}
            <div className="pb-2.5 border-b border-dashed border-slate-300 space-y-1.5">
              {logoPosition === 'top_center' && (
                <div className="flex justify-center pb-0.5">{renderPreviewLogo()}</div>
              )}

              {logoPosition === 'top_left' || logoPosition === 'top_right' ? (
                <div
                  className={`flex items-start justify-between gap-2.5 ${
                    logoPosition === 'top_right' ? 'flex-row-reverse' : 'flex-row'
                  }`}
                >
                  {renderPreviewLogo()}
                  <div
                    className={`min-w-0 flex-1 space-y-0.5 ${
                      logoPosition === 'top_left' ? 'text-right' : 'text-left'
                    }`}
                  >
                    <div className="text-xs font-black uppercase text-slate-900 leading-tight break-words">
                      {currentBusiness?.name || 'SokoPoS Retail'}
                    </div>
                    {showBranchAddress && (
                      <div className="text-[9px] text-slate-500 leading-snug">
                        {currentLocation.name}
                        {currentLocation.address ? ` · ${currentLocation.address}` : ''}
                        {currentLocation.phone ? ` · ${currentLocation.phone}` : ''}
                      </div>
                    )}
                    {showTaxPin && (
                      <div className="text-[9px] text-slate-500">
                        KRA PIN: {taxPin.trim() || 'Not Configured'}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className={`${headerAlignClass} space-y-0.5`}>
                  <div className="text-xs font-black uppercase text-slate-900 leading-tight">
                    {currentBusiness?.name || 'SokoPoS Retail'}
                  </div>
                  {showBranchAddress && (
                    <div className="text-[9px] text-slate-500 leading-snug">
                      {currentLocation.name}
                      {currentLocation.address ? ` · ${currentLocation.address}` : ''}
                      {currentLocation.phone ? ` · ${currentLocation.phone}` : ''}
                    </div>
                  )}
                  {showTaxPin && (
                    <div className="text-[9px] text-slate-500">
                      KRA PIN: {taxPin.trim() || 'Not Configured'}
                    </div>
                  )}
                </div>
              )}

              {logoPosition === 'below_header' && (
                <div className={`flex ${headerJustifyClass} pt-1`}>{renderPreviewLogo()}</div>
              )}

              {headerNote.trim() && (
                <div
                  className={`text-[10px] font-semibold text-slate-700 pt-1 whitespace-pre-line break-words leading-snug ${headerAlignClass}`}
                >
                  {headerNote.trim()}
                </div>
              )}
            </div>

            {/* Sample Metadata */}
            <div className="text-[10px] space-y-0.5 py-1 border-b border-dashed border-slate-300 tabular-nums">
              <div className="flex justify-between text-slate-500">
                <span>Receipt No:</span>
                <span className="font-bold text-slate-900">SOKO-2026-9941</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Date:</span>
                <span>{new Date().toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Cashier:</span>
                <span>Wanjiku K.</span>
              </div>
            </div>

            {/* Sample Items */}
            <div className="py-1 space-y-1 text-[10px] border-b border-dashed border-slate-300 tabular-nums">
              <div className="flex justify-between font-bold text-slate-900 gap-2">
                <span className="truncate">1x Maize Flour 2kg</span>
                <span className="shrink-0">{currency} 220.00</span>
              </div>
              <div className="flex justify-between font-bold text-slate-900 gap-2">
                <span className="truncate">2x Fresh Milk 500ml</span>
                <span className="shrink-0">{currency} 140.00</span>
              </div>
            </div>

            {/* Sample Totals */}
            <div className="space-y-0.5 pt-0.5 text-[10px] tabular-nums">
              <div className="flex justify-between text-slate-500">
                <span>VAT (16% Incl.):</span>
                <span>{currency} 49.66</span>
              </div>
              <div className="flex justify-between font-bold text-slate-900 text-[11px]">
                <span>TOTAL PAID:</span>
                <span>{currency} 360.00</span>
              </div>
              <div className="flex justify-between text-slate-500 text-[9px]">
                <span>M-Pesa (QG789XYZ):</span>
                <span>{currency} 360.00</span>
              </div>
            </div>

            {/* Bottom Barcode & Footer */}
            <div className="pt-2.5 border-t border-dashed border-slate-300 space-y-1.5">
              {showBarcode && (
                <div className="flex flex-col items-center">
                  <div className="w-44 h-6 bg-slate-900 rounded-xs flex items-center justify-center text-white text-[8px] tracking-widest">
                    |||| ||| ||||| || |||||| ||
                  </div>
                  <span className="text-[9px] text-slate-400 mt-0.5">*SOKO-2026-9941*</span>
                </div>
              )}

              {logoPosition === 'bottom_center' && (
                <div className="flex justify-center pt-1">{renderPreviewLogo()}</div>
              )}

              <div className={`${footerAlignClass} space-y-1`}>
                {footerNote.trim() ? (
                  <p className="text-[10px] font-semibold text-slate-800 whitespace-pre-line break-words leading-snug">
                    {footerNote.trim()}
                  </p>
                ) : (
                  <p className="text-[9px] text-slate-500">
                    Thank you for shopping with us!
                  </p>
                )}
              </div>

              <p className="text-center text-[9px] text-slate-400 pt-0.5">
                {isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness)
                  ? 'Powered by SokoPoS · Digitax eTIMS'
                  : 'Powered by SokoPoS'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
