import React, { useRef, useState } from 'react';
import {
  Printer,
  MessageSquare,
  Check,
  X,
  RotateCcw,
  Bluetooth,
  Clock,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Download,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { isDemoBusinessId } from '../lib/firestoreService';
import { ReceiptShareModal } from './ReceiptShareModal';
import { formatRefundVoucherText } from '../utils/receiptFormatter';
import { generateReceiptPdfAsync } from '../utils/receiptPdfGenerator';
import { printPdfBlob } from '../utils/pdfPrintHelper';
import { BarcodeRenderer } from './BarcodeRenderer';
import { bluetoothPrinterService } from '../services/bluetoothPrinterService';
import {
  isEtimsRelayEnabled,
  isKraQrEnabled,
  isCreditNoteEtimsVerified,
  shouldShowCreditNoteEtimsInfo,
} from '../utils/etimsDisplay';
import {
  maskPhoneNumber,
  isPlaceholderOrRepeatedKraPin,
  canViewUnmaskedCustomerPii,
} from '../utils/privacyAndKraSecurity';
import {
  extractLogoDataUrlFromElement,
  getReceiptFlexJustifyClass,
  getReceiptLogoSizeClass,
  getReceiptTextAlignmentClass,
  resolveReceiptCustomization,
} from '../utils/receiptLayout';
import { BUNDLED_STATIC_LOGO_PATH, readCachedTenantLogo } from '../lib/r2StorageService';
import { useCachedBrandingAsset } from '../hooks/useCachedBrandingAsset';
import { ModalOverlay } from './common/MotionPrimitives';

export const RefundReceiptModal: React.FC = () => {
  const {
    activeRefundReceipt,
    setActiveRefundReceipt,
    currentLocation,
    currentBusiness,
    currentUser,
    isSuperAdmin,
    isDemoSession,
    showToast,
    printerType,
    receiptFormat,
    retryRefundCreditNote,
  } = usePos();
  const receiptRef = useRef<HTMLDivElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isBluetoothPrinting, setIsBluetoothPrinting] = useState(false);
  const [isPreparingPdfPrint, setIsPreparingPdfPrint] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isRetryingCreditNote, setIsRetryingCreditNote] = useState(false);

  const lastRefundRef = useRef(activeRefundReceipt);
  if (activeRefundReceipt) {
    lastRefundRef.current = activeRefundReceipt;
  }
  const displayRefund = activeRefundReceipt ?? lastRefundRef.current;

  const refund = displayRefund?.refund;
  const originalTx = displayRefund?.originalTx;
  const isDemoRefund = Boolean(
    isDemoSession || currentUser?.isDemoSession || (originalTx && isDemoBusinessId(originalTx.businessId))
  );
  const receiptLayout = resolveReceiptCustomization(currentBusiness?.hardwareSettings);
  const cachedTenantLogo =
    !isDemoRefund && currentBusiness?.id && !isDemoBusinessId(currentBusiness.id)
      ? readCachedTenantLogo(currentBusiness.id)
      : null;
  const receiptLogoSource =
    currentBusiness?.brandingSettings?.logoUrl ||
    cachedTenantLogo?.url ||
    currentBusiness?.brandingSettings?.logoBase64 ||
    null;
  const resolvedReceiptLogo = useCachedBrandingAsset(receiptLogoSource, BUNDLED_STATIC_LOGO_PATH);
  const etimsRelayEnabled = isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness);
  const kraQrEnabled = isKraQrEnabled(currentBusiness?.taxSettings, currentBusiness);
  const etimsCn = refund?.etimsCreditNote;
  const isCnVerified = Boolean(!isDemoRefund && isCreditNoteEtimsVerified(etimsCn));
  const isCnFailed = Boolean(!isDemoRefund && etimsCn?.status === 'FAILED');
  const showCnEtimsSection = shouldShowCreditNoteEtimsInfo(
    etimsCn,
    etimsRelayEnabled,
    isDemoRefund
  );
  const showDemoCnNote = Boolean(isDemoRefund && etimsRelayEnabled);

  const handleRetryCreditNote = async () => {
    if (isRetryingCreditNote || !originalTx || !refund) return;
    setIsRetryingCreditNote(true);
    try {
      await retryRefundCreditNote(originalTx.id, refund.id);
    } finally {
      setIsRetryingCreditNote(false);
    }
  };

  const buildUnifiedCreditNotePdf = async () => {
    if (!originalTx || !refund) return null;
    return generateReceiptPdfAsync({
      refund,
      originalTx,
      location: currentLocation,
      businessName: currentBusiness?.name,
      businessTaxNumber: currentBusiness?.taxNumber,
      etimsRelayEnabled,
      kraQrEnabled,
      isDemoReceipt: isDemoRefund,
      taxPinVerificationStatus: currentBusiness?.taxSettings?.taxPinVerificationStatus,
      taxLabel: currentBusiness?.taxSettings?.taxLabel,
      hardwareSettings: currentBusiness?.hardwareSettings,
      receiptFormat: receiptFormat || '80mm',
      logoImage: extractLogoDataUrlFromElement(logoImgRef.current),
    });
  };

  const handlePrint = async () => {
    if (!originalTx || !refund) return;
    if (printerType === 'bluetooth') {
      setIsBluetoothPrinting(true);
      try {
        const mockTx: any = {
          ...originalTx,
          receiptNumber: refund.refundNumber,
          timestamp: refund.timestamp,
          items: refund.items.map(ri => ({
            ...ri,
            unitPrice: -ri.refundUnitAmount,
          })),
          total: -refund.totalRefund,
          subtotal: -refund.subtotalRefund,
          taxAmount: -refund.taxRefund,
          paymentMethod: refund.refundMethod,
          status: 'refunded',
          etimsData:
            etimsCn && (isCnVerified || etimsRelayEnabled)
              ? {
                  status: etimsCn.status,
                  cuSerialNumber: etimsCn.cuSerialNumber,
                  cuInvoiceNumber: etimsCn.cuInvoiceNumber,
                  receiptSignature: etimsCn.receiptSignature,
                  etimsUrl: etimsCn.etimsUrl,
                }
              : undefined,
        };

        await bluetoothPrinterService.printReceipt(mockTx, currentLocation, {
          businessName: currentBusiness?.name,
          businessTaxNumber: currentBusiness?.taxNumber,
          format: receiptFormat === 'standard' ? '80mm' : receiptFormat,
          headerNote: ['OFFICIAL CREDIT NOTE', receiptLayout.headerNote].filter(Boolean).join('\n'),
          footerNote: receiptLayout.footerNote,
          headerAlignment: receiptLayout.headerAlignment,
          footerAlignment: receiptLayout.footerAlignment,
          showBranchAddress: receiptLayout.showBranchAddress,
          showTaxPin: receiptLayout.showTaxPin,
          etimsRelayEnabled,
        });
        showToast('Credit note sent to Bluetooth printer', 'success');
      } catch (err) {
        console.warn('Bluetooth print error:', err);
        showToast('Bluetooth print failed', 'error');
      } finally {
        setIsBluetoothPrinting(false);
      }
      return;
    }

    setIsPreparingPdfPrint(true);
    try {
      const pdf = await buildUnifiedCreditNotePdf();
      if (!pdf) return;
      const result = await printPdfBlob({
        blob: pdf.blob,
        url: pdf.url,
        fileName: pdf.fileName,
      });
      if (result.status === 'fallback_download') {
        showToast(
          `Direct PDF print was blocked by the browser. Downloaded ${pdf.fileName} so you can print it identically.`,
          'info'
        );
      }
      setTimeout(() => URL.revokeObjectURL(pdf.url), 65_000);
    } catch (err) {
      console.warn('Unified credit note PDF print error:', err);
      showToast('Could not prepare credit note PDF for printing.', 'error');
    } finally {
      setIsPreparingPdfPrint(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!originalTx || !refund || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const pdf = await buildUnifiedCreditNotePdf();
      if (!pdf) return;
      const link = document.createElement('a');
      link.href = pdf.url;
      link.download = pdf.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(pdf.url), 10000);
      showToast(`Credit note PDF (${pdf.fileName}) downloaded`, 'success');
    } catch (err) {
      console.warn('Credit note PDF download error:', err);
      showToast('Failed to generate credit note PDF.', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleOpenShare = () => {
    setIsShareModalOpen(true);
  };

  const handleClose = () => {
    setActiveRefundReceipt(null);
  };

  const voucherText = refund
    ? formatRefundVoucherText(
        refund,
        currentLocation,
        currentBusiness?.name,
        currentBusiness?.taxNumber,
        {
          etimsRelayEnabled,
          headerNote: receiptLayout.headerNote,
          footerNote: receiptLayout.footerNote,
        }
      )
    : '';

  const totalRestockedCount = refund
    ? refund.items.reduce(
        (sum, item) => sum + (item.restockToInventory ? item.quantity : 0),
        0
      )
    : 0;

  return (
    <>
    <ModalOverlay
      isOpen={Boolean(activeRefundReceipt && refund && originalTx)}
      onBackdropClick={handleClose}
      id="refund-receipt-display-modal"
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      backdropClassName="bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-[400px] my-auto"
    >
      {refund && originalTx && (
      <div className="bg-slate-200/90 dark:bg-slate-900 border border-transparent dark:border-slate-800 p-3 sm:p-6 rounded-2xl shadow-2xl flex flex-col items-center max-h-[96vh] sm:max-h-[95vh] overflow-y-auto w-full">
        {/* Printable Thermal Refund Voucher Canvas */}
        <div
          ref={receiptRef}
          id="receipt-printable-canvas"
          className={`receipt-printable-canvas receipt-format-${receiptFormat || 'standard'} bg-white print:bg-white w-full max-w-[380px] rounded-xl shadow-xl border border-slate-300 dark:border-slate-700 print:border-0 p-4 sm:p-6 flex flex-col justify-between text-black font-mono text-xs select-text`}
        >
          {/* Header */}
          <div className="space-y-1.5 pb-3 border-b border-dashed border-slate-300">
            <div className="text-center">
              <div className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider mb-1">
                <RotateCcw className="w-3 h-3" /> Official Credit Note
              </div>
            </div>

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
                      {isDemoRefund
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
                        {isDemoRefund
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
          </div>

          {/* Meta Details */}
          <div className="text-left text-[11px] space-y-1 py-3 border-b border-dashed border-slate-300">
            <div className="flex justify-between">
              <span className="text-slate-500">Credit Note No:</span>
              <span className="font-bold text-slate-900 font-mono">{refund.refundNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Original Sale:</span>
              <span className="font-bold text-blue-600 font-mono">#{refund.receiptNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Date/Time:</span>
              <span>{new Date(refund.timestamp).toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Cashier:</span>
              <span>{refund.cashierName}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Refund Method:</span>
              <span className="font-bold text-amber-700 uppercase">
                {refund.refundMethod.replace('_', ' ')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Reason:</span>
              <span className="font-semibold text-slate-800 text-right truncate max-w-[180px]">
                {refund.refundReason}
              </span>
            </div>
            {refund.customerName && (
              <div className="flex justify-between">
                <span className="text-slate-500">Customer:</span>
                <span>
                  {refund.customerName}{' '}
                  {refund.customerPhone ? `(${maskPhoneNumber(refund.customerPhone)})` : ''}
                </span>
              </div>
            )}
            <div className="flex justify-between items-center text-[10px] text-emerald-600 font-semibold pt-0.5">
              <span>Cloud Status:</span>
              <span className="flex items-center gap-1">
                <Check className="w-3 h-3" /> Ledger Reconciled & Synced
              </span>
            </div>
          </div>

          {/* Returned Items Table */}
          <div className="py-3 space-y-2 border-b border-dashed border-slate-300 text-left">
            <div className="flex justify-between font-bold text-slate-900 text-[11px] pb-1 border-b border-slate-100">
              <span>RETURNED ITEM</span>
              <span>REFUND</span>
            </div>
            {refund.items.map((it, idx) => (
              <div key={idx} className="space-y-0.5 text-[11px] border-b border-slate-50 pb-1.5 last:border-0 last:pb-0">
                <div className="flex justify-between">
                  <div className="pr-2 font-medium">
                    <span className="font-bold text-amber-700">{it.quantity}x</span> {it.productName}
                  </div>
                  <div className="text-right font-mono font-bold shrink-0 text-slate-900">
                    -{it.refundTotalAmount.toFixed(2)}
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span className="font-mono">SKU: {it.sku}</span>
                  <span className={it.restockToInventory ? 'text-emerald-600 font-semibold' : 'text-slate-400'}>
                    {it.restockToInventory ? '✓ Restocked to inventory' : '✗ Damaged / not restocked'}
                  </span>
                </div>
                {it.reason && it.reason !== refund.refundReason && (
                  <div className="text-[10px] text-slate-500 italic">
                    Note: {it.reason}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Refund Calculations */}
          <div className="space-y-1.5 py-3 text-right text-[11px]">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal Credited:</span>
              <span>
                {currentLocation.currency} {refund.subtotalRefund.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>{currentBusiness?.taxSettings?.taxLabel || 'VAT'} Refunded:</span>
              <span>
                {currentLocation.currency} {refund.taxRefund.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between text-sm font-black text-amber-700 pt-2 border-t border-slate-200">
              <span>TOTAL REFUNDED:</span>
              <span>
                {currentLocation.currency} {refund.totalRefund.toFixed(2)}
              </span>
            </div>

            <div className="pt-2 text-[10px] text-slate-500 space-y-0.5 text-left bg-slate-50 p-2 rounded-lg border border-slate-100">
              <div className="flex justify-between">
                <span>Original Sale Total:</span>
                <span className="font-mono">{currentLocation.currency} {originalTx.total.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Total Cumulative Refunded:</span>
                <span className="font-mono text-amber-700">
                  {currentLocation.currency} {(originalTx.totalRefunded || refund.totalRefund).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-slate-700 pt-0.5 border-t border-slate-200">
                <span>Updated Sale Status:</span>
                <span className="uppercase text-amber-700 font-black">
                  {originalTx.status.replace('_', ' ')}
                </span>
              </div>
            </div>
          </div>

          {/* Barcode Graphic & Footer */}
          <div className="pt-3 flex flex-col items-center text-center">
            {receiptLayout.showBarcode && (
              <div className="flex flex-col items-center">
                <BarcodeRenderer
                  value={refund.refundNumber}
                  format="CODE128"
                  width={receiptFormat === '58mm' ? 1.2 : 1.5}
                  height={36}
                  displayValue={false}
                  margin={2}
                />
                <span className="text-[10px] font-mono text-black mt-0.5">
                  *{refund.refundNumber}*
                </span>
              </div>
            )}

            <p className="text-[10px] text-slate-400 mt-2">
              {totalRestockedCount > 0
                ? `${totalRestockedCount} units returned to active store stock`
                : 'Inventory write-off / damaged goods recorded'}
            </p>

            {/* Honest KRA eTIMS Credit Note Verification Block */}
            {(showCnEtimsSection || showDemoCnNote) && (
              <div className="mt-2.5 pt-2.5 border-t border-dashed border-slate-200 text-center w-full max-w-[260px] space-y-1">
                {isCnVerified ? (
                  <>
                    <div className="text-[10px] font-bold text-slate-900 flex items-center justify-center gap-1.5">
                      <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                      <span>KRA Credit Note Verified</span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-blue-600 font-semibold">Digitax</span>
                    </div>
                    <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                      <span>CU Serial:</span>
                      <span className="font-bold text-slate-900">{etimsCn?.cuSerialNumber || '—'}</span>
                    </div>
                    <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                      <span>CU Credit Note:</span>
                      <span className="font-bold text-slate-900">{etimsCn?.cuInvoiceNumber ?? '—'}</span>
                    </div>
                    {etimsCn?.reasonCode && (
                      <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                        <span>KRA Reason Code:</span>
                        <span className="font-bold text-slate-900">{etimsCn.reasonCode}</span>
                      </div>
                    )}
                    {etimsCn?.receiptSignature && (
                      <div className="text-[8px] font-mono text-slate-500 truncate px-1 pt-0.5 border-t border-slate-100">
                        KRA Sig: {etimsCn.receiptSignature}
                      </div>
                    )}
                    {(etimsCn?.etimsUrl || etimsCn?.offlineUrl) && (
                      <a
                        href={etimsCn.etimsUrl || etimsCn.offlineUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-blue-600 hover:text-blue-700 underline cursor-pointer"
                      >
                        <span>Verify Credit Note on KRA</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </>
                ) : isDemoRefund ? (
                  <div className="space-y-0.5">
                    <div className="text-[10px] font-bold text-slate-700 flex items-center justify-center gap-1.5">
                      <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                      <span>Demo Sandbox Credit Note</span>
                    </div>
                    <p className="text-[9px] font-sans text-slate-500">
                      Sandbox demonstration only · Not transmitted to KRA eTIMS
                    </p>
                  </div>
                ) : isCnFailed ? (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold text-rose-700 flex items-center justify-center gap-1.5">
                      <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                      <span>Credit Note Sync Attention Required</span>
                    </div>
                    {etimsCn?.lastError && (
                      <p className="text-[9px] font-sans text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1 text-left break-words">
                        {etimsCn.lastError}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleRetryCreditNote}
                      disabled={isRetryingCreditNote}
                      className="no-print w-full py-1.5 px-2.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-60 text-rose-800 font-sans font-semibold text-[10px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRetryingCreditNote ? 'animate-spin' : ''}`} />
                      <span>
                        {isRetryingCreditNote ? 'Transmitting Credit Note...' : 'Retry KRA Credit Note'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold text-amber-800 flex items-center justify-center gap-1.5">
                      <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                      <span>Pending KRA Credit Note</span>
                    </div>
                    <div className="text-[9px] font-mono text-slate-600 flex justify-between px-1 tabular-nums">
                      <span>Linked Sale Ref:</span>
                      <span className="font-bold text-slate-800">
                        {etimsCn?.originalTraderInvoiceNumber || refund.receiptNumber}
                      </span>
                    </div>
                    {etimsCn?.lastError && (
                      <p className="text-[9px] font-sans text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 text-left break-words">
                        {etimsCn.lastError}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleRetryCreditNote}
                      disabled={isRetryingCreditNote}
                      className="no-print w-full py-1.5 px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-60 text-amber-900 font-sans font-semibold text-[10px] inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRetryingCreditNote ? 'animate-spin' : ''}`} />
                      <span>
                        {isRetryingCreditNote ? 'Transmitting Credit Note...' : 'Retry KRA Credit Note'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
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

            <p className="text-[10px] text-slate-400 mt-2">Powered by Sokoplus Horizon</p>
            <p className="text-[10px] text-slate-500 font-sans font-bold mt-1">
              Customer copy
            </p>
          </div>
        </div>

        {/* Action Buttons Below Receipt */}
        <div className="w-full max-w-[380px] mt-3 sm:mt-4 space-y-2">
          <button
            onClick={() => void handlePrint()}
            disabled={isBluetoothPrinting || isPreparingPdfPrint}
            className={`w-full ${
              isBluetoothPrinting || isPreparingPdfPrint
                ? 'bg-blue-800'
                : 'bg-blue-600 hover:bg-blue-700'
            } text-white py-2.5 rounded-xl font-bold text-xs shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer`}
          >
            {isBluetoothPrinting || isPreparingPdfPrint ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-blue-200 border-t-white rounded-full animate-spin" />
                <span>{isBluetoothPrinting ? 'Printing...' : 'Preparing PDF Print...'}</span>
              </>
            ) : (
              <>
                {printerType === 'bluetooth' ? (
                  <Bluetooth className="w-4 h-4" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>
                  {printerType === 'bluetooth' ? 'Print via Bluetooth' : 'Print Credit Note'}
                </span>
              </>
            )}
          </button>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={() => void handleDownloadPdf()}
              disabled={isDownloadingPdf}
              className="bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60 text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-700 py-2.5 rounded-xl font-bold text-xs shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              title={`Download official ${receiptFormat || '80mm'} credit note PDF`}
            >
              <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              <span>{isDownloadingPdf ? 'Saving...' : 'PDF'}</span>
            </button>
            <button
              id="refund-share-voucher-btn"
              onClick={handleOpenShare}
              className="bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 border border-slate-300 dark:border-slate-700 py-2.5 rounded-xl font-bold text-xs shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              title="Share credit note via WhatsApp, SMS, Email, or System Share"
            >
              <MessageSquare className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Share</span>
            </button>
            <button
              onClick={handleClose}
              className="bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white px-3 py-2.5 rounded-xl font-bold text-xs shadow-md transition flex items-center justify-center gap-1 cursor-pointer"
              title="Close and return to POS"
            >
              <X className="w-4 h-4" />
              <span>Done</span>
            </button>
          </div>
        </div>
      </div>
      )}
    </ModalOverlay>

      {/* Share Modal Dialog for Credit Note */}
      {refund && originalTx && (
        <ReceiptShareModal
          isOpen={isShareModalOpen}
          onClose={() => setIsShareModalOpen(false)}
          refund={refund}
          originalTx={originalTx}
          customText={voucherText}
          customTitle={`Credit Note #${refund.refundNumber}`}
          customSubtitle={`-${currentLocation.currency} ${refund.totalRefund.toFixed(2)}`}
          defaultPhone={
            canViewUnmaskedCustomerPii(currentUser?.role, isSuperAdmin)
              ? refund.customerPhone
              : undefined
          }
          location={currentLocation}
          businessName={currentBusiness?.name}
          businessTaxNumber={currentBusiness?.taxNumber}
          etimsRelayEnabled={etimsRelayEnabled}
          kraQrEnabled={kraQrEnabled}
          isDemoReceipt={isDemoRefund}
          taxPinVerificationStatus={currentBusiness?.taxSettings?.taxPinVerificationStatus}
          taxLabel={currentBusiness?.taxSettings?.taxLabel}
          receiptFormat={receiptFormat || '80mm'}
          hardwareSettings={currentBusiness?.hardwareSettings}
          logoImage={extractLogoDataUrlFromElement(logoImgRef.current)}
          showToast={showToast}
        />
      )}
    </>
  );
};
