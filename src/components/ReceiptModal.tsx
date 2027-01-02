import React, { useRef, useEffect, useState } from 'react';
import {
  Printer,
  ArrowRight,
  Check,
  Share2,
  RotateCcw,
  AlertTriangle,
  Download,
  Star,
  ExternalLink,
  Bluetooth,
  Clock,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import QRCode from 'qrcode';
import { usePos } from '../context/PosContext';
import { isDemoBusinessId } from '../lib/firestoreService';
import { getItemDiscountedUnitPrice, formatDiscountBadge } from '../utils/discountUtils';
import { ReceiptShareModal } from './ReceiptShareModal';
import { generateReceiptPdfAsync } from '../utils/receiptPdfGenerator';
import { printPdfBlob } from '../utils/pdfPrintHelper';
import { BarcodeRenderer } from './BarcodeRenderer';
import { formatTaxBreakdownLabel, resolveDisplayKraTaxCode } from '../utils/taxResolver';
import { bluetoothPrinterService } from '../services/bluetoothPrinterService';
import { safeExternalHttpUrl } from '../utils/urlSafety';
import {
  isEtimsRelayEnabled,
  isKraQrEnabled,
  isTransactionEtimsVerified,
  shouldShowSaleEtimsInfo,
} from '../utils/etimsDisplay';
import {
  maskPhoneNumber,
  isPlaceholderOrRepeatedKraPin,
} from '../utils/privacyAndKraSecurity';
import {
  extractLogoDataUrlFromElement,
  getReceiptFlexJustifyClass,
  getReceiptLogoSizeClass,
  getReceiptTextAlignmentClass,
  resolveReceiptCustomization,
} from '../utils/receiptLayout';
import { ModalOverlay } from './common/MotionPrimitives';
import { BUNDLED_STATIC_LOGO_PATH, readCachedTenantLogo } from '../lib/r2StorageService';
import { useCachedBrandingAsset } from '../hooks/useCachedBrandingAsset';

export const ReceiptModal: React.FC = () => {
  const {
    activeReceipt,
    setActiveReceipt,
    currentLocation,
    currentBusiness,
    currentUser,
    isSuperAdmin,
    isDemoSession,
    showToast,
    openReturnsModal,
    openBusinessSettings,
    retryTransactionEtims,
    autoPrintReceipt,
    toggleAutoPrintReceipt,
    oneShotPrintReceiptId,
    clearOneShotPrintReceiptId,
    receiptFormat,
    printerType,
    isSellingMode,
  } = usePos();
  const receiptRef = useRef<HTMLDivElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const hasAutoPrintedRef = useRef<string | null>(null);
  const [isAutoPrinting, setIsAutoPrinting] = useState<boolean>(false);
  const [isBluetoothPrinting, setIsBluetoothPrinting] = useState<boolean>(false);
  const [isPreparingPdfPrint, setIsPreparingPdfPrint] = useState<boolean>(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [isRetryingEtims, setIsRetryingEtims] = useState<boolean>(false);

  const lastReceiptRef = useRef(activeReceipt);
  if (activeReceipt) {
    lastReceiptRef.current = activeReceipt;
  }
  const displayReceipt = activeReceipt ?? lastReceiptRef.current;

  const isDemoReceipt = Boolean(
    isDemoSession ||
      currentUser?.isDemoSession ||
      (displayReceipt && isDemoBusinessId(displayReceipt.businessId))
  );
  const etimsRelayEnabled = isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness);
  const kraQrEnabled = isKraQrEnabled(currentBusiness?.taxSettings, currentBusiness);

  const cachedTenantLogo =
    !isDemoReceipt && currentBusiness?.id && !isDemoBusinessId(currentBusiness.id)
      ? readCachedTenantLogo(currentBusiness.id)
      : null;
  const receiptLogoSource =
    currentBusiness?.brandingSettings?.logoUrl ||
    cachedTenantLogo?.url ||
    currentBusiness?.brandingSettings?.logoBase64 ||
    null;
  const resolvedReceiptLogo = useCachedBrandingAsset(receiptLogoSource, BUNDLED_STATIC_LOGO_PATH);
  const receiptLayout = resolveReceiptCustomization(currentBusiness?.hardwareSettings);
  const canCustomizeReceipt = Boolean(
    isSuperAdmin ||
      currentUser?.role === 'business_owner' ||
      (currentUser?.email &&
        currentBusiness?.ownerEmail &&
        currentUser.email.trim().toLowerCase() === currentBusiness.ownerEmail.trim().toLowerCase())
  );

  // Generate KRA eTIMS verification QR code ONLY from a genuinely verified Digitax/KRA URL
  useEffect(() => {
    if (!activeReceipt || isDemoReceipt) {
      setQrCodeDataUrl('');
      return;
    }

    const etims = activeReceipt.etimsData;
    const isVerified = isTransactionEtimsVerified(etims);
    const canShowQr = isVerified && (etimsRelayEnabled ? kraQrEnabled : true);
    const qrTargetUrl = canShowQr ? etims?.etimsUrl || etims?.offlineUrl || '' : '';

    if (!qrTargetUrl) {
      setQrCodeDataUrl('');
      return;
    }

    QRCode.toDataURL(qrTargetUrl, {
      width: 140,
      margin: 1,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => setQrCodeDataUrl(url))
      .catch((err) => console.warn('KRA QR Code generation error:', err));
  }, [activeReceipt, isDemoReceipt, etimsRelayEnabled, kraQrEnabled]);

  const buildUnifiedPdf = async (targetTx = activeReceipt ?? displayReceipt) => {
    if (!targetTx) return null;
    return generateReceiptPdfAsync({
      transaction: targetTx,
      location: currentLocation,
      businessName: currentBusiness?.name,
      businessTaxNumber: currentBusiness?.taxNumber,
      etimsRelayEnabled,
      kraQrEnabled,
      isDemoReceipt: isDemoReceipt,
      taxPinVerificationStatus: currentBusiness?.taxSettings?.taxPinVerificationStatus,
      taxLabel: currentBusiness?.taxSettings?.taxLabel,
      hardwareSettings: currentBusiness?.hardwareSettings,
      receiptFormat: receiptFormat || '80mm',
      logoImage: extractLogoDataUrlFromElement(logoImgRef.current),
      qrCodeDataUrl: qrCodeDataUrl || undefined,
    });
  };

  // Dedicated Unified Receipt Print Handler:
  // Generates the canonical pure-black monospace PDF and prints that exact blob via hidden iframe,
  // or dispatches raw ESC/POS when Bluetooth hardware printing is selected.
  const handlePrintReceipt = async () => {
    if (!activeReceipt) return;

    if (printerType === 'bluetooth') {
      setIsBluetoothPrinting(true);
      try {
        await bluetoothPrinterService.printReceipt(activeReceipt, currentLocation, {
          businessName: currentBusiness?.name,
          businessTaxNumber: currentBusiness?.taxNumber,
          format: receiptFormat === 'standard' ? '80mm' : receiptFormat,
          headerNote: receiptLayout.headerNote,
          footerNote: receiptLayout.footerNote,
          headerAlignment: receiptLayout.headerAlignment,
          footerAlignment: receiptLayout.footerAlignment,
          showBranchAddress: receiptLayout.showBranchAddress,
          showTaxPin: receiptLayout.showTaxPin,
          etimsRelayEnabled,
        });
        showToast('Receipt sent to Bluetooth printer', 'success');
      } catch (err) {
        console.warn('Bluetooth print error:', err);
        showToast('Bluetooth print failed. Ensure printer is paired.', 'error');
      } finally {
        setIsBluetoothPrinting(false);
      }
      return;
    }

    setIsPreparingPdfPrint(true);
    try {
      const pdf = await buildUnifiedPdf(activeReceipt);
      if (!pdf) return;
      const result = await printPdfBlob({
        blob: pdf.blob,
        url: pdf.url,
        fileName: pdf.fileName,
      });
      if (result.status === 'fallback_download') {
        showToast(
          `Direct PDF print was blocked by the browser. Downloaded ${pdf.fileName} so you can print it with identical formatting.`,
          'info'
        );
      }
      // Revoke the generated URL after print spool completes
      setTimeout(() => URL.revokeObjectURL(pdf.url), 65_000);
    } catch (err) {
      console.warn('Unified PDF receipt print error:', err);
      showToast('Could not prepare receipt PDF for printing.', 'error');
    } finally {
      setIsPreparingPdfPrint(false);
    }
  };

  // Browser print lifecycle listener: keep modal styling isolated if user invokes browser menu print
  useEffect(() => {
    if (!activeReceipt) return;

    const onBeforePrint = () => {
      document.body.classList.add('printing-thermal-receipt');
    };
    const onAfterPrint = () => {
      document.body.classList.remove('printing-thermal-receipt');
    };

    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);

    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      document.body.classList.remove('printing-thermal-receipt');
    };
  }, [activeReceipt]);

  // Auto-Print on Checkout or One-Shot Print from Compact Preview
  useEffect(() => {
    const shouldPrint =
      Boolean(activeReceipt) &&
      (autoPrintReceipt || oneShotPrintReceiptId === activeReceipt?.id);
    if (activeReceipt && shouldPrint) {
      if (hasAutoPrintedRef.current !== activeReceipt.id) {
        hasAutoPrintedRef.current = activeReceipt.id;
        setIsAutoPrinting(true);
        if (oneShotPrintReceiptId === activeReceipt.id) {
          clearOneShotPrintReceiptId();
        }

        const timer = setTimeout(() => {
          void handlePrintReceipt().finally(() => {
            setIsAutoPrinting(false);
          });
        }, 280);

        return () => clearTimeout(timer);
      }
    }
  }, [activeReceipt, autoPrintReceipt, oneShotPrintReceiptId, clearOneShotPrintReceiptId]);

  // Keyboard shortcut listener for receipt modal: Ctrl+P / Cmd+P to print, Esc or Enter to dismiss/next sale
  useEffect(() => {
    if (!activeReceipt) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        void handlePrintReceipt();
        return;
      }
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        setActiveReceipt(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeReceipt, setActiveReceipt]);

  const handleDownloadPdf = async () => {
    if (!displayReceipt || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const pdf = await buildUnifiedPdf(displayReceipt);
      if (!pdf) return;
      const link = document.createElement('a');
      link.href = pdf.url;
      link.download = pdf.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(pdf.url), 10000);
      showToast(`PDF receipt (${pdf.fileName}) downloaded`, 'success');
    } catch (err) {
      console.warn('Receipt PDF download error:', err);
      showToast('Failed to generate PDF receipt.', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleOpenShare = () => {
    setIsShareModalOpen(true);
  };

  const handleClose = () => {
    setActiveReceipt(null);
  };

  const handleInitiateReturn = () => {
    if (!displayReceipt) return;
    const tx = displayReceipt;
    setActiveReceipt(null);
    openReturnsModal(tx);
  };

  const handleRetryEtims = async () => {
    if (!displayReceipt || isRetryingEtims) return;
    setIsRetryingEtims(true);
    try {
      await retryTransactionEtims(displayReceipt.id);
    } finally {
      setIsRetryingEtims(false);
    }
  };

  const isFullyRefunded = displayReceipt?.status === 'refunded';
  const isPartiallyRefunded = displayReceipt?.status === 'partially_refunded';
  const hasRefunds = Boolean(
    displayReceipt &&
      ((displayReceipt.refunds && displayReceipt.refunds.length > 0) ||
        (displayReceipt.totalRefunded && displayReceipt.totalRefunded > 0))
  );
  const etims = displayReceipt?.etimsData;
  const buyerKraPin = etims?.customerTin?.trim() || '';
  const buyerLegalName =
    etims?.customerName?.trim() || displayReceipt?.customerName?.trim() || '';
  const isB2BTaxInvoice = Boolean(buyerKraPin);
  const isEtimsVerified = Boolean(!isDemoReceipt && isTransactionEtimsVerified(etims));
  const isEtimsFailed = Boolean(!isDemoReceipt && etims?.status === 'FAILED');
  const showEtimsSection = shouldShowSaleEtimsInfo(etims, etimsRelayEnabled, isDemoReceipt);
  const showDemoEtimsNote = Boolean(isDemoReceipt && etimsRelayEnabled);
  const showDigitaxFooter = isEtimsVerified || etimsRelayEnabled;

  // Paper width styling based on user hardware preference
  const receiptMaxWidthClass =
    receiptFormat === '58mm'
      ? 'max-w-[280px]'
      : receiptFormat === 'standard'
      ? 'max-w-[420px]'
      : 'max-w-[360px]';

  const receiptContainerMaxWidth =
    receiptFormat === 'standard'
      ? 'max-w-[460px]'
      : receiptFormat === '58mm'
      ? 'max-w-[320px]'
      : 'max-w-[400px]';

  return (
    <>
    <ModalOverlay
      isOpen={Boolean(activeReceipt && displayReceipt)}
      onBackdropClick={handleClose}
      id="receipt-display-modal"
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      backdropClassName="bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
      panelClassName={`relative z-10 w-full ${receiptContainerMaxWidth} my-auto`}
    >
      {displayReceipt && (
      <div className="bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 sm:p-4 rounded-2xl shadow-lg flex flex-col items-center max-h-[96vh] sm:max-h-[95vh] overflow-y-auto w-full">
        
        {/* Quick Auto-Print Preference Toggle Banner */}
        <div className="no-print w-full mb-3 px-3 py-2 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                autoPrintReceipt
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Printer className="w-4 h-4" />
            </div>
            <div className="text-left">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                  Auto-Print on Checkout
                </span>
                <span className={`text-[11px] font-medium ${autoPrintReceipt ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                  · {autoPrintReceipt ? 'Enabled' : 'Manual'}
                </span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block leading-tight mt-0.5">
                {isAutoPrinting ? (
                  <span className="text-blue-700 dark:text-blue-400 font-medium inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin inline-block" />
                    <span>
                      {printerType === 'bluetooth' ? 'Dispatching Bluetooth print...' : 'Opening print dialog...'}
                    </span>
                  </span>
                ) : autoPrintReceipt ? (
                  printerType === 'bluetooth' ? 'Direct Bluetooth thermal auto-print ready' : 'Browser print dialog triggers automatically'
                ) : (
                  'Print manually using controls below'
                )}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canCustomizeReceipt && (
              <button
                id="receipt-customize-layout-btn"
                type="button"
                onClick={() => {
                  setActiveReceipt(null);
                  openBusinessSettings('hardware');
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300 transition cursor-pointer"
                title="Customize receipt header, footer, and logo layout"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Customize</span>
              </button>
            )}
            <button
              id="receipt-auto-print-quick-toggle"
              type="button"
              role="switch"
              aria-checked={autoPrintReceipt}
              onClick={toggleAutoPrintReceipt}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:ring-offset-1 ${
                autoPrintReceipt ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
              title={autoPrintReceipt ? 'Turn off Auto-Print' : 'Turn on Auto-Print'}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${
                  autoPrintReceipt ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Printable Thermal Receipt Canvas */}
        <div
          ref={receiptRef}
          id="receipt-printable-canvas"
          className={`receipt-printable-canvas receipt-format-${receiptFormat || 'standard'} bg-white print:bg-white w-full ${receiptMaxWidthClass} rounded-xl border border-slate-300 dark:border-slate-700 print:border-0 p-4 sm:p-6 flex flex-col justify-between text-black font-mono text-xs select-text`}
        >
          {/* Header */}
          <div className="space-y-1.5 pb-3 border-b border-dashed border-slate-300">
            {(isFullyRefunded || isPartiallyRefunded || displayReceipt.isReprint) && (
              <div className="text-center space-y-1">
                {isFullyRefunded && (
                  <div className="inline-flex items-center gap-1 bg-red-100 text-red-900 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider mb-1">
                    <AlertTriangle className="w-3 h-3 text-red-600" /> Fully Refunded
                  </div>
                )}
                {isPartiallyRefunded && (
                  <div className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider mb-1">
                    <RotateCcw className="w-3 h-3 text-amber-700" /> Partially Refunded
                  </div>
                )}
                {displayReceipt.isReprint && (
                  <div className="inline-flex items-center gap-1 bg-blue-100 text-blue-900 border border-blue-200 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider mb-1">
                    <Printer className="w-3 h-3 text-blue-700" /> Duplicate Receipt • Manager Reprint
                  </div>
                )}
              </div>
            )}

            {receiptLogoSource && receiptLayout.logoPosition === 'top_center' && (
              <div className="flex justify-center pb-1">
                <img
                  ref={logoImgRef}
                  src={resolvedReceiptLogo.src}
                  alt={`${currentBusiness?.name || 'Business'} Logo`}
                  referrerPolicy="no-referrer"
                  onError={resolvedReceiptLogo.handleImageError}
                  className={`${getReceiptLogoSizeClass(receiptLayout.logoSize, receiptFormat === '58mm')} object-contain`}
                />
              </div>
            )}

            {receiptLogoSource &&
            (receiptLayout.logoPosition === 'top_left' ||
              receiptLayout.logoPosition === 'top_right') ? (
              <div
                className={`flex items-start justify-between gap-2.5 ${
                  receiptLayout.logoPosition === 'top_right' ? 'flex-row-reverse' : 'flex-row'
                }`}
              >
                <img
                  ref={logoImgRef}
                  src={resolvedReceiptLogo.src}
                  alt={`${currentBusiness?.name || 'Business'} Logo`}
                  referrerPolicy="no-referrer"
                  onError={resolvedReceiptLogo.handleImageError}
                  className={`${getReceiptLogoSizeClass(receiptLayout.logoSize, receiptFormat === '58mm')} object-contain shrink-0`}
                />
                <div
                  className={`min-w-0 flex-1 space-y-0.5 ${
                    receiptLayout.logoPosition === 'top_left' ? 'text-right' : 'text-left'
                  }`}
                >
                  <h2 className="text-base font-black tracking-tight text-slate-900 font-sans leading-tight uppercase break-words">
                    {currentBusiness?.name || 'SokoPoS Retail'}
                  </h2>
                  {receiptLayout.showBranchAddress && (
                    <p className="text-[10px] text-slate-500 leading-snug">
                      {currentLocation.name}
                      {currentLocation.address ? ` • ${currentLocation.address}` : ''}
                      {currentLocation.phone ? ` • Tel: ${currentLocation.phone}` : ''}
                    </p>
                  )}
                  {receiptLayout.showTaxPin && (
                    <p className="text-[10px] text-slate-500">
                      KRA PIN: {currentBusiness?.taxNumber || currentLocation.taxId}
                      {isDemoReceipt
                        ? ' (Demo)'
                        : isPlaceholderOrRepeatedKraPin(
                            currentBusiness?.taxNumber || currentLocation.taxId
                          )
                        ? ' (Sample PIN)'
                        : currentBusiness?.taxSettings?.taxPinVerificationStatus === 'mismatch'
                        ? ' (CU Mismatch)'
                        : currentBusiness?.taxSettings?.taxPinVerificationStatus === 'unverified'
                        ? ' (Unverified)'
                        : ''}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className={`${getReceiptTextAlignmentClass(receiptLayout.headerAlignment)} space-y-1`}>
                <h2 className="text-lg font-black tracking-tight text-slate-900 font-sans leading-none uppercase">
                  {currentBusiness?.name || 'SokoPoS Retail'}
                </h2>
                {receiptLayout.showBranchAddress && (
                  <p className="text-[10px] text-slate-500">
                    {currentLocation.name}
                    {currentLocation.address ? ` • ${currentLocation.address}` : ''}
                  </p>
                )}
                {(receiptLayout.showTaxPin || receiptLayout.showBranchAddress) && (
                  <p className="text-[10px] text-slate-500">
                    {receiptLayout.showTaxPin && (
                      <>
                        KRA PIN: {currentBusiness?.taxNumber || currentLocation.taxId}
                        {isDemoReceipt
                          ? ' (Demo)'
                          : isPlaceholderOrRepeatedKraPin(
                              currentBusiness?.taxNumber || currentLocation.taxId
                            )
                          ? ' (Sample PIN)'
                          : currentBusiness?.taxSettings?.taxPinVerificationStatus === 'mismatch'
                          ? ' (CU Mismatch)'
                          : currentBusiness?.taxSettings?.taxPinVerificationStatus === 'unverified'
                          ? ' (Unverified)'
                          : ''}
                      </>
                    )}
                    {receiptLayout.showTaxPin && receiptLayout.showBranchAddress && currentLocation.phone
                      ? ' • '
                      : ''}
                    {receiptLayout.showBranchAddress && currentLocation.phone
                      ? `Tel: ${currentLocation.phone}`
                      : ''}
                  </p>
                )}
              </div>
            )}

            {receiptLogoSource && receiptLayout.logoPosition === 'below_header' && (
              <div className={`flex ${getReceiptFlexJustifyClass(receiptLayout.headerAlignment)} pt-1`}>
                <img
                  ref={logoImgRef}
                  src={resolvedReceiptLogo.src}
                  alt={`${currentBusiness?.name || 'Business'} Logo`}
                  referrerPolicy="no-referrer"
                  onError={resolvedReceiptLogo.handleImageError}
                  className={`${getReceiptLogoSizeClass(receiptLayout.logoSize, receiptFormat === '58mm')} object-contain`}
                />
              </div>
            )}

            {receiptLayout.headerNote && (
              <p
                className={`text-[10px] font-bold text-slate-700 pt-0.5 whitespace-pre-line break-words leading-snug ${getReceiptTextAlignmentClass(receiptLayout.headerAlignment)}`}
              >
                {receiptLayout.headerNote}
              </p>
            )}

            {isB2BTaxInvoice && (
              <div className="pt-2 mt-1 border-t border-dashed border-slate-300 text-center">
                <div className="font-sans text-xs font-black tracking-widest uppercase text-slate-900">
                  TAX INVOICE
                </div>
                <div className="text-[9px] font-sans font-semibold text-slate-500 tracking-wide">
                  B2B Input VAT · Buyer KRA PIN Attached
                </div>
              </div>
            )}
          </div>

          {/* Meta Details */}
          <div className="text-left text-[11px] space-y-1 py-3 border-b border-dashed border-slate-300">
            <div className="flex justify-between">
              <span className="text-slate-500">Receipt No:</span>
              <span className="font-bold text-slate-900">{displayReceipt.receiptNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Date/Time:</span>
              <span>{new Date(displayReceipt.timestamp).toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Cashier:</span>
              <span>{displayReceipt.cashierName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Terminal:</span>
              <span>{displayReceipt.terminalName}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Payment:</span>
              <span className="font-bold text-emerald-700 uppercase">
                {displayReceipt.paymentMethod === 'split'
                  ? 'SPLIT TENDER'
                  : displayReceipt.paymentMethod === 'loyalty_points'
                  ? 'LOYALTY POINTS'
                  : displayReceipt.paymentMethod === 'store_credit'
                  ? 'STORE CREDIT'
                  : displayReceipt.paymentMethod}
                {displayReceipt.paymentDetails.mpesaCode && ` (${displayReceipt.paymentDetails.mpesaCode})`}
                {(() => {
                  const cardParts = [
                    displayReceipt.paymentMethod === 'card' ||
                    displayReceipt.paymentDetails.cardLast4 ||
                    displayReceipt.paymentDetails.cardAuthCode
                      ? displayReceipt.paymentDetails.cardNetwork
                      : undefined,
                    displayReceipt.paymentDetails.cardLast4
                      ? `*${displayReceipt.paymentDetails.cardLast4}`
                      : undefined,
                    displayReceipt.paymentDetails.cardAuthCode,
                  ].filter(Boolean);
                  return cardParts.length > 0 ? ` (${cardParts.join(' · ')})` : '';
                })()}
              </span>
            </div>

            {/* Buyer B2B Tax Invoice Details, Customer Account & Loyalty Balance */}
            {(displayReceipt.customerName || buyerLegalName || buyerKraPin) && (
              <div className="pt-2 mt-1.5 border-t border-slate-200/80 space-y-1.5">
                {(buyerLegalName || displayReceipt.customerName) && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 shrink-0">
                      {isB2BTaxInvoice ? 'Buyer Name:' : 'Customer:'}
                    </span>
                    <span className="font-bold text-slate-900 text-right break-words">
                      {buyerLegalName || displayReceipt.customerName}
                    </span>
                  </div>
                )}
                {buyerKraPin && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Buyer KRA PIN:</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {buyerKraPin}
                    </span>
                  </div>
                )}
                {displayReceipt.customerPhone && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Phone:</span>
                    <span className="font-mono text-slate-700">
                      {maskPhoneNumber(displayReceipt.customerPhone)}
                    </span>
                  </div>
                )}

                {/* Loyalty Rewards Ledger for Existing Customer */}
                {(displayReceipt.customerPreviousPoints !== undefined ||
                  displayReceipt.customerCurrentPoints !== undefined ||
                  (displayReceipt.loyaltyPointsEarned !== undefined && displayReceipt.loyaltyPointsEarned > 0) ||
                  (displayReceipt.loyaltyPointsRedeemed !== undefined && displayReceipt.loyaltyPointsRedeemed > 0)) && (
                  <div className="mt-1.5 pt-2 border-t border-dashed border-amber-300/80 space-y-1 text-left">
                    <div className="text-[11px] font-bold text-amber-900 flex items-center justify-between pb-1">
                      <span className="flex items-center gap-1">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-600 shrink-0" />
                        Loyalty Points Balance
                      </span>
                    </div>

                    <div className="flex justify-between text-[11px] text-slate-700">
                      <span>Previous Points Balance:</span>
                      <span className="font-mono font-bold text-slate-900">
                        {displayReceipt.customerPreviousPoints ?? 0} pts
                      </span>
                    </div>

                    {displayReceipt.loyaltyPointsEarned !== undefined && displayReceipt.loyaltyPointsEarned > 0 && (
                      <div className="flex justify-between text-[11px] text-emerald-800 font-semibold">
                        <span>+ Points Earned This Sale:</span>
                        <span className="font-mono font-bold">
                          +{displayReceipt.loyaltyPointsEarned} pts
                        </span>
                      </div>
                    )}

                    {displayReceipt.loyaltyPointsRedeemed !== undefined && displayReceipt.loyaltyPointsRedeemed > 0 && (
                      <div className="flex justify-between text-[11px] text-rose-700 font-semibold">
                        <span>- Points Redeemed:</span>
                        <span className="font-mono font-bold">
                          -{displayReceipt.loyaltyPointsRedeemed} pts
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between text-[11px] text-amber-950 font-black pt-1 border-t border-amber-200/80">
                      <span>Current Points Balance:</span>
                      <span className="font-mono text-xs font-black text-amber-900">
                        {displayReceipt.customerCurrentPoints !== undefined
                          ? displayReceipt.customerCurrentPoints
                          : ((displayReceipt.customerPreviousPoints ?? 0) + (displayReceipt.loyaltyPointsEarned || 0) - (displayReceipt.loyaltyPointsRedeemed || 0))} pts
                      </span>
                    </div>
                  </div>
                )}

                {displayReceipt.paymentMethod === 'store_credit' && displayReceipt.newStoreCreditBalance !== undefined && (
                  <div className="flex justify-between text-indigo-800 font-bold pt-0.5">
                    <span>Store Credit Tab Balance:</span>
                    <span className="font-mono">{currentLocation.currency} {displayReceipt.newStoreCreditBalance.toFixed(2)}</span>
                  </div>
                )}
              </div>
            )}

            {displayReceipt.syncedToCloud && (
              <div className="flex justify-between items-center text-[10px] text-blue-600 font-semibold pt-0.5">
                <span>Cloud Status:</span>
                <span className="flex items-center gap-1">
                  <Check className="w-3 h-3" /> Synced & Replicated
                </span>
              </div>
            )}
          </div>

          {/* Itemized Table */}
          <div className="py-3 space-y-2 border-b border-dashed border-slate-300 text-left">
            <div className="flex justify-between font-bold text-slate-900 text-[11px] pb-1 border-b border-slate-100">
              <span>QTY / ITEM</span>
              <span>AMOUNT</span>
            </div>
            {displayReceipt.items.map((it, idx) => {
              const discountedUnit = getItemDiscountedUnitPrice(it);
              const lineTotal = discountedUnit * it.quantity;
              const discountBadge = formatDiscountBadge(it, currentLocation.currency);
              return (
                <div key={idx} className="flex justify-between text-[11px] leading-tight">
                  <div className="pr-2">
                    <span className="font-bold">{it.quantity}x</span> {it.productName}
                    {discountBadge && (
                      <span className="ml-1.5 text-[9px] text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded font-bold">
                        {discountBadge}
                      </span>
                    )}
                  </div>
                  <div className="text-right font-mono shrink-0">
                    {lineTotal.toFixed(2)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Calculations */}
          <div className="space-y-1.5 py-3 text-right text-[11px]">
            <div className="flex justify-between text-slate-600">
              <span>Net Subtotal:</span>
              <span>
                {currentLocation.currency} {displayReceipt.subtotal.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>{displayReceipt.taxLabel || currentBusiness?.taxSettings?.taxLabel || 'VAT'} ({displayReceipt.pricingType === 'exclusive' ? 'Exclusive' : 'Inclusive'}):</span>
              <span className="font-semibold font-mono">
                {currentLocation.currency} {displayReceipt.taxAmount.toFixed(2)}
              </span>
            </div>
            {displayReceipt.taxBreakdown && displayReceipt.taxBreakdown.length > 0 && (
              <div className="py-2 border-t border-b border-dashed border-slate-200 text-left space-y-1 my-1">
                <div className="text-[10px] font-semibold text-slate-600">
                  Fiscal Tax Breakdown:
                </div>
                {displayReceipt.taxBreakdown.map((tb) => {
                  const displayCode = resolveDisplayKraTaxCode({
                    code: tb.code,
                    rate: tb.rate,
                    name: tb.name,
                  });
                  return (
                  <div key={`${displayCode}-${tb.rate}`} className="flex justify-between text-[10px] text-slate-600">
                    <span>
                      <strong className="font-mono text-slate-800">[{displayCode}]</strong> {formatTaxBreakdownLabel(tb.name, tb.ratePercent)}:
                    </span>
                    <span className="font-mono">
                      {currentLocation.currency} {tb.taxAmount.toFixed(2)}
                    </span>
                  </div>
                  );
                })}
              </div>
            )}
            {displayReceipt.rawTotal !== undefined && displayReceipt.roundingAmount !== undefined && displayReceipt.roundingAmount !== 0 && (
              <>
                <div className="flex justify-between text-slate-600 text-[11px]">
                  <span>Cart Total (Exact):</span>
                  <span>
                    {currentLocation.currency} {displayReceipt.rawTotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600 text-[11px]">
                  <span>Cash Rounding (Half-up):</span>
                  <span>
                    {displayReceipt.roundingAmount >= 0 ? '+' : ''}
                    {currentLocation.currency} {displayReceipt.roundingAmount.toFixed(2)}
                  </span>
                </div>
              </>
            )}

            <div className="flex justify-between text-sm font-black text-slate-900 pt-2 border-t border-slate-200">
              <span>
                TOTAL PAID (
                {displayReceipt.paymentMethod === 'loyalty_points'
                  ? 'LOYALTY POINTS'
                  : displayReceipt.paymentMethod === 'store_credit'
                  ? 'STORE CREDIT'
                  : displayReceipt.paymentMethod.toUpperCase()}
                ):
              </span>
              <span>
                {currentLocation.currency} {displayReceipt.total.toFixed(2)}
              </span>
            </div>

            {displayReceipt.paymentMethod !== 'cash' && displayReceipt.total % 1 !== 0 && (
              <div className="text-[9px] text-slate-500 text-right italic">
                Exact electronic settlement (no rounding applied)
              </div>
            )}

            {displayReceipt.paymentMethod === 'cash' &&
              displayReceipt.paymentDetails.cashTendered !== undefined && (
                <div className="pt-2 text-[10px] text-slate-500 space-y-0.5">
                  <div className="flex justify-between">
                    <span>Cash Tendered:</span>
                    <span>
                      {currentLocation.currency}{' '}
                      {displayReceipt.paymentDetails.cashTendered.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-700">
                    <span>Change Returned:</span>
                    <span>
                      {currentLocation.currency}{' '}
                      {(displayReceipt.paymentDetails.cashChange ?? 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

            {displayReceipt.paymentMethod === 'split' && (
              <div className="pt-2 text-[10px] text-slate-600 space-y-1 border-t border-dashed border-slate-200 mt-1">
                <div className="font-semibold text-slate-800 text-[10px] pb-1 flex justify-between items-center">
                  <span>Split Tender Breakdown</span>
                  <span className="text-emerald-700 font-mono font-bold">
                    {displayReceipt.paymentDetails.splitBreakdown?.length || 2} Methods
                  </span>
                </div>
                {displayReceipt.paymentDetails.splitBreakdown && displayReceipt.paymentDetails.splitBreakdown.length > 0 ? (
                  displayReceipt.paymentDetails.splitBreakdown.map((b, idx) => (
                    <div key={b.id || idx} className="flex justify-between items-center py-0.5">
                      <span className="font-medium text-slate-700 capitalize flex items-center gap-1">
                        <span>
                          {b.method === 'mpesa'
                            ? 'M-Pesa'
                            : b.method === 'store_credit'
                            ? 'Store Credit'
                            : b.method === 'loyalty_points'
                            ? 'Loyalty Points'
                            : b.method}
                        </span>
                        {b.mpesaCode && <span className="text-[9px] font-mono text-emerald-700">({b.mpesaCode})</span>}
                        {b.method === 'card' && (() => {
                          const parts = [
                            b.cardNetwork,
                            b.cardLast4 ? `*${b.cardLast4}` : undefined,
                            b.cardAuthCode,
                          ].filter(Boolean);
                          return parts.length > 0 ? (
                            <span className="text-[9px] font-mono text-purple-700">
                              ({parts.join(' · ')})
                            </span>
                          ) : null;
                        })()}
                        {b.loyaltyPointsRedeemed && (
                          <span className="text-[9px] font-mono text-pink-700">(-{b.loyaltyPointsRedeemed} pts)</span>
                        )}
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {currentLocation.currency} {b.amount.toFixed(2)}
                      </span>
                    </div>
                  ))
                ) : (
                  <>
                    {displayReceipt.paymentDetails.cashTendered !== undefined && (
                      <div className="flex justify-between">
                        <span>Cash Tender:</span>
                        <span className="font-mono font-bold">
                          {currentLocation.currency} {displayReceipt.paymentDetails.cashTendered.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span>Electronic / Other:</span>
                      <span className="font-mono font-bold">
                        {currentLocation.currency}{' '}
                        {(displayReceipt.total - (displayReceipt.paymentDetails.cashTendered || 0)).toFixed(2)}
                      </span>
                    </div>
                  </>
                )}
                {(displayReceipt.paymentDetails.cashChange ?? 0) > 0 && (
                  <div className="flex justify-between text-blue-700 font-bold pt-1 border-t border-slate-200">
                    <span>Cash Change Returned:</span>
                    <span className="font-mono">
                      {currentLocation.currency} {(displayReceipt.paymentDetails.cashChange ?? 0).toFixed(2)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Refund Reconciliation Record (if any) */}
            {hasRefunds && (
              <div className="pt-2 mt-2 border-t border-dashed border-slate-300 text-left bg-amber-50/70 p-2 rounded-lg text-[10px] space-y-1">
                <div className="flex justify-between text-amber-900 font-bold">
                  <span>Cumulative Refunded:</span>
                  <span>
                    -{currentLocation.currency}{' '}
                    {(displayReceipt.totalRefunded || (displayReceipt.refunds?.reduce((s, r) => s + r.totalRefund, 0) ?? 0)).toFixed(2)}
                  </span>
                </div>
                {displayReceipt.refunds && displayReceipt.refunds.length > 0 && (
                  <div className="text-[9px] text-amber-700 space-y-0.5">
                    {displayReceipt.refunds.map((ref, i) => (
                      <div key={i} className="flex justify-between">
                        <span>{ref.refundNumber} ({ref.refundReason})</span>
                        <span className="font-mono">-{ref.totalRefund.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex justify-between font-bold text-slate-800 pt-0.5 border-t border-amber-200">
                  <span>Net Retained Revenue:</span>
                  <span className="font-mono">
                    {currentLocation.currency}{' '}
                    {Math.max(0, displayReceipt.total - (displayReceipt.totalRefunded || 0)).toFixed(2)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Barcode Graphic & Footer */}
          <div className="pt-4 flex flex-col items-center text-center">
            {receiptLayout.showBarcode && (
              <div className="flex flex-col items-center">
                <BarcodeRenderer
                  value={displayReceipt.receiptNumber}
                  format="CODE128"
                  width={receiptFormat === '58mm' ? 1.2 : 1.5}
                  height={38}
                  displayValue={false}
                  margin={2}
                />
                <span className="text-[10px] font-mono text-black mt-0.5">
                  *{displayReceipt.receiptNumber}*
                </span>
              </div>
            )}

            {/* Scannable KRA eTIMS Dynamic QR Code (Only rendered when genuinely KRA-verified) */}
            {qrCodeDataUrl ? (
              <div className="mt-2.5 p-2 bg-white border border-slate-200 rounded-lg flex flex-col items-center">
                <img
                  src={qrCodeDataUrl}
                  alt="KRA eTIMS Verification QR Code"
                  className="w-24 h-24 object-contain"
                />
                <span className="text-[9px] font-mono text-slate-600 mt-1 font-semibold">
                  Scan to verify with KRA
                </span>
              </div>
            ) : null}

            {/* Honest Fiscal eTIMS & Digitax Status Block */}
            {(showEtimsSection || showDemoEtimsNote) && (
              <div className="mt-2.5 pt-2.5 border-t border-dashed border-slate-200 text-center w-full max-w-[260px] space-y-1">
                {isEtimsVerified ? (
                  <>
                    <div className="text-[10px] font-bold text-slate-900 flex items-center justify-center gap-1.5">
                      <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                      <span>KRA eTIMS Verified</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-blue-600 font-semibold">Digitax</span>
                    </div>
                    <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                      <span>CU Serial:</span>
                      <span className="font-bold text-slate-900">{etims?.cuSerialNumber || '—'}</span>
                    </div>
                    <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                      <span>CU Invoice:</span>
                      <span className="font-bold text-slate-900">{etims?.cuInvoiceNumber ?? '—'}</span>
                    </div>
                    {etims?.receiptNumber && (
                      <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                        <span>Fiscal Receipt:</span>
                        <span className="font-bold text-slate-900">{etims.receiptNumber}</span>
                      </div>
                    )}
                    {etims?.receiptSignature && (
                      <div className="text-[8px] font-mono text-slate-500 truncate px-1 pt-0.5 border-t border-slate-100">
                        KRA Sig: {etims.receiptSignature}
                      </div>
                    )}
                  </>
                ) : isDemoReceipt ? (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-slate-700 flex items-center justify-center gap-1.5">
                      <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                      <span>Demo Sandbox Receipt</span>
                    </div>
                    <p className="text-[9px] font-sans text-slate-500 leading-snug">
                      Sandbox demonstration only · Not transmitted to KRA eTIMS
                    </p>
                  </div>
                ) : isEtimsFailed ? (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold text-rose-700 flex items-center justify-center gap-1.5">
                      <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                      <span>Fiscal Sync Attention Required</span>
                    </div>
                    {etims?.traderInvoiceNumber && (
                      <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                        <span>Invoice Ref:</span>
                        <span className="font-bold text-slate-800">{etims.traderInvoiceNumber}</span>
                      </div>
                    )}
                    {etims?.lastError && (
                      <p className="text-[9px] font-sans text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1 text-left break-words">
                        {etims.lastError}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleRetryEtims}
                      disabled={isRetryingEtims}
                      className="no-print w-full py-1.5 px-2.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-800 font-sans font-semibold text-[10px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRetryingEtims ? 'animate-spin' : ''}`} />
                      <span>{isRetryingEtims ? 'Retrying KRA Signing...' : 'Retry KRA Signing'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold text-amber-800 flex items-center justify-center gap-1.5">
                      <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                      <span>Pending KRA Fiscalization</span>
                    </div>
                    <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                      <span>Trader Inv:</span>
                      <span className="font-bold text-slate-800">
                        {etims?.traderInvoiceNumber || displayReceipt.receiptNumber}
                      </span>
                    </div>
                    {etims?.lastError && (
                      <p className="text-[9px] font-sans text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 text-left break-words">
                        {etims.lastError}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleRetryEtims}
                      disabled={isRetryingEtims}
                      className="no-print w-full py-1.5 px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-60 text-amber-900 font-sans font-semibold text-[10px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRetryingEtims ? 'animate-spin' : ''}`} />
                      <span>{isRetryingEtims ? 'Transmitting to KRA...' : 'Retry KRA Signing'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Direct External Link to KRA / Digitax portal verification */}
            {isEtimsVerified && safeExternalHttpUrl(etims?.etimsUrl || etims?.offlineUrl) && (
              <a
                href={safeExternalHttpUrl(etims?.etimsUrl || etims?.offlineUrl) || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-1 text-[9px] font-bold text-blue-600 hover:text-blue-700 underline cursor-pointer"
              >
                <span>Verify on KRA eTIMS Portal</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            )}

            {receiptLogoSource && receiptLayout.logoPosition === 'bottom_center' && (
              <div className="flex justify-center pt-2">
                <img
                  ref={logoImgRef}
                  src={resolvedReceiptLogo.src}
                  alt={`${currentBusiness?.name || 'Business'} Logo`}
                  referrerPolicy="no-referrer"
                  onError={resolvedReceiptLogo.handleImageError}
                  className={`${getReceiptLogoSizeClass(receiptLayout.logoSize, receiptFormat === '58mm')} object-contain`}
                />
              </div>
            )}

            {receiptLayout.footerNote && (
              <p
                className={`w-full text-[10px] font-bold text-slate-800 pt-1.5 whitespace-pre-line break-words leading-snug ${getReceiptTextAlignmentClass(receiptLayout.footerAlignment)}`}
              >
                {receiptLayout.footerNote}
              </p>
            )}
            <p className="text-[10px] text-slate-400 mt-2">
              {showDigitaxFooter
                ? 'Powered by SokoPoS in partnership with Digitax'
                : 'Powered by SokoPoS'}
            </p>
            <p className="text-[10px] text-slate-600 font-sans font-bold">
              Asante kwa kununua na sisi!
            </p>
          </div>
        </div>

        {/* Action Buttons Below Receipt (Clear 1 Primary + Neutral Secondary Hierarchy) */}
        <div className="no-print w-full max-w-[360px] mt-3 space-y-2">
          {/* Primary Action: Dedicated 'Print Receipt' Button */}
          <button
            id="print-receipt-btn"
            type="button"
            onClick={() => void handlePrintReceipt()}
            disabled={isBluetoothPrinting || isPreparingPdfPrint}
            className={`w-full min-h-[44px] py-3 px-4 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer group ${
              isBluetoothPrinting || isPreparingPdfPrint
                ? 'bg-blue-800'
                : 'bg-blue-600 hover:bg-blue-700 active:bg-blue-800'
            } text-white`}
            title={
              printerType === 'bluetooth'
                ? 'Print via Bluetooth thermal printer'
                : 'Print unified thermal PDF receipt'
            }
          >
            {isBluetoothPrinting || isPreparingPdfPrint ? (
              <>
                <div className="w-4 h-4 border-2 border-blue-200 border-t-white rounded-full animate-spin" />
                <span>
                  {isBluetoothPrinting ? 'Printing via Bluetooth...' : 'Preparing PDF Print...'}
                </span>
              </>
            ) : (
              <>
                {printerType === 'bluetooth' ? (
                  <Bluetooth className="w-4 h-4" />
                ) : (
                  <Printer className="w-4 h-4 text-blue-100" />
                )}
                <span>{printerType === 'bluetooth' ? 'Print via Bluetooth' : 'Print Receipt'}</span>
              </>
            )}
          </button>

          {!isSellingMode && !isFullyRefunded && (
            <button
              onClick={handleInitiateReturn}
              className="w-full min-h-[40px] bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-700 py-2 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>{isPartiallyRefunded ? 'Return Additional Items' : 'Process Return / Refund'}</span>
            </button>
          )}

          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <button
              onClick={() => void handleDownloadPdf()}
              disabled={isDownloadingPdf}
              className="min-h-[44px] bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-700 py-2 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1 cursor-pointer"
              title={`Download official ${receiptFormat || '80mm'} PDF receipt`}
            >
              <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>{isDownloadingPdf ? 'Saving...' : 'PDF'}</span>
            </button>
            <button
              id="receipt-sms-share-btn"
              onClick={handleOpenShare}
              className="min-h-[44px] bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-700 py-2 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1 cursor-pointer"
              title="Share receipt via Instagram, WhatsApp, SMS, Email, or PDF"
            >
              <Share2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>Share</span>
            </button>
            <button
              onClick={handleClose}
              className="min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white py-2 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1 cursor-pointer"
              title="Start Next Sale"
            >
              <span>Next Sale</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </div>
      )}
    </ModalOverlay>

      {/* Share Modal Dialog */}
      {displayReceipt && (
        <ReceiptShareModal
          isOpen={isShareModalOpen}
          onClose={() => setIsShareModalOpen(false)}
          transaction={displayReceipt}
          location={currentLocation}
          businessName={currentBusiness?.name}
          businessTaxNumber={currentBusiness?.taxNumber}
          etimsRelayEnabled={etimsRelayEnabled}
          kraQrEnabled={kraQrEnabled}
          isDemoReceipt={isDemoReceipt}
          taxPinVerificationStatus={currentBusiness?.taxSettings?.taxPinVerificationStatus}
          taxLabel={currentBusiness?.taxSettings?.taxLabel}
          receiptFormat={receiptFormat || '80mm'}
          hardwareSettings={currentBusiness?.hardwareSettings}
          logoImage={extractLogoDataUrlFromElement(logoImgRef.current)}
          qrCodeDataUrl={qrCodeDataUrl || undefined}
          showToast={showToast}
        />
      )}
    </>
  );
};
