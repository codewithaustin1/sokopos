import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  X,
  Printer,
  Copy,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Mail,
  MessageSquare,
  Loader2,
  Download,
} from 'lucide-react';
import { ShiftSession } from '../types';
import { usePos } from '../context/PosContext';
import { ModalOverlay } from './common/MotionPrimitives';
import {
  buildShiftSummarySnapshotFromShift,
  buildWhatsAppShareUrl,
} from '../utils/shiftSummaryFormatter';
import { generateShiftSlipPdfAsync } from '../utils/shiftSlipPdfGenerator';
import { printPdfBlob } from '../utils/pdfPrintHelper';
import { extractLogoDataUrlFromElement } from '../utils/receiptLayout';
import { BUNDLED_STATIC_LOGO_PATH, readCachedTenantLogo } from '../lib/r2StorageService';
import { useCachedBrandingAsset } from '../hooks/useCachedBrandingAsset';
import { isDemoBusinessId } from '../lib/firestoreService';

interface ShiftReconciliationSlipModalProps {
  shift: ShiftSession | null;
  isOpen: boolean;
  onClose: () => void;
  isMidShiftXReport?: boolean;
}

export const ShiftReconciliationSlipModal: React.FC<ShiftReconciliationSlipModalProps> = ({
  shift,
  isOpen,
  onClose,
  isMidShiftXReport = false,
}) => {
  const {
    currentBusiness,
    currentLocation,
    transactions,
    goodsReceivedNotes,
    stocktakeAudits,
    refreshRetailOpsData,
    sendShiftSummaryEmail,
    can,
    isSuperAdmin,
    showToast,
    receiptFormat,
  } = usePos();
  const printRef = useRef<HTMLDivElement>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isPreparingPdfPrint, setIsPreparingPdfPrint] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const cachedTenantLogo =
    currentBusiness?.id && !isDemoBusinessId(currentBusiness.id)
      ? readCachedTenantLogo(currentBusiness.id)
      : null;
  const slipLogoSource =
    currentBusiness?.brandingSettings?.logoUrl ||
    cachedTenantLogo?.url ||
    currentBusiness?.brandingSettings?.logoBase64 ||
    null;
  const resolvedSlipLogo = useCachedBrandingAsset(slipLogoSource, BUNDLED_STATIC_LOGO_PATH);

  useEffect(() => {
    if (isOpen) {
      refreshRetailOpsData(false).catch(() => {});
    }
  }, [isOpen, refreshRetailOpsData]);

  const lastShiftRef = useRef<ShiftSession | null>(shift);
  if (shift) {
    lastShiftRef.current = shift;
  }
  const activeShift = shift || lastShiftRef.current;

  const currency = currentLocation.currency || 'KES';
  const isClosed = activeShift?.status === 'closed';
  const canSendEmail = can('sendShiftSummaries') || isSuperAdmin || isClosed;

  const startMs = activeShift ? new Date(activeShift.openedAt).getTime() : Date.now();
  const endMs = activeShift?.closedAt ? new Date(activeShift.closedAt).getTime() : Date.now();
  const diffMinutes = Math.max(1, Math.round((endMs - startMs) / 60000));
  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;
  const durationStr = `${hours}h ${mins}m`;

  const totalDrops = Number(
    (activeShift?.cashDrops || []).reduce((acc, d) => acc + d.amount, 0).toFixed(2)
  );
  const totalExpenses = Number(
    (activeShift?.expenses || []).reduce((acc, e) => acc + e.amount, 0).toFixed(2)
  );
  const expectedCash = activeShift
    ? activeShift.expectedCash !== undefined
      ? activeShift.expectedCash
      : Number(
          (
            activeShift.openingFloat +
            activeShift.cashSales -
            activeShift.cashRefunds -
            totalDrops -
            totalExpenses
          ).toFixed(2)
        )
    : 0;

  const countedCash =
    activeShift && activeShift.closingCountedCash !== undefined
      ? activeShift.closingCountedCash
      : expectedCash;
  const variance =
    activeShift && activeShift.cashVariance !== undefined
      ? activeShift.cashVariance
      : Number((countedCash - expectedCash).toFixed(2));

  const summarySnapshot = useMemo(() => {
    if (!activeShift) return null;
    return buildShiftSummarySnapshotFromShift({
      shift: activeShift,
      businessName: currentBusiness?.name || 'SokoPoS Store',
      locationName: activeShift.locationName || currentLocation.name,
      transactions,
      grns: goodsReceivedNotes,
      audits: stocktakeAudits,
      includeTopItems: currentBusiness?.shiftSummarySettings?.includeTopItems !== false,
    });
  }, [
    activeShift,
    currentBusiness?.name,
    currentBusiness?.shiftSummarySettings?.includeTopItems,
    currentLocation.name,
    transactions,
    goodsReceivedNotes,
    stocktakeAudits,
  ]);

  const whatsappUrl = useMemo(() => {
    if (!summarySnapshot) return '#';
    return buildWhatsAppShareUrl(
      summarySnapshot,
      currentBusiness?.shiftSummarySettings?.whatsappPhone || currentBusiness?.phone,
      currency,
      false
    );
  }, [
    summarySnapshot,
    currentBusiness?.shiftSummarySettings?.whatsappPhone,
    currentBusiness?.phone,
    currency,
  ]);

  const handleSendEmail = async () => {
    if (!activeShift || isSendingEmail) return;
    setIsSendingEmail(true);
    try {
      await sendShiftSummaryEmail({
        shift: activeShift,
        snapshot: summarySnapshot || undefined,
        dispatchType: 'shift_close',
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const buildShiftSlipPdf = async () => {
    if (!activeShift) return null;
    return generateShiftSlipPdfAsync({
      shift: activeShift,
      location: currentLocation,
      businessName: currentBusiness?.name || 'SokoPoS Store',
      businessPhone: currentBusiness?.phone,
      businessTaxNumber: currentBusiness?.taxNumber,
      hardwareSettings: currentBusiness?.hardwareSettings,
      receiptFormat: receiptFormat || '80mm',
      isMidShiftXReport,
      logoImage: extractLogoDataUrlFromElement(logoImgRef.current),
    });
  };

  const handlePrint = async () => {
    if (!activeShift || isPreparingPdfPrint) return;
    setIsPreparingPdfPrint(true);
    try {
      const pdf = await buildShiftSlipPdf();
      if (!pdf) return;
      const result = await printPdfBlob({
        blob: pdf.blob,
        url: pdf.url,
        fileName: pdf.fileName,
      });
      if (result.status === 'fallback_download') {
        showToast(
          `Direct PDF print was blocked by the browser. Downloaded ${pdf.fileName} with identical thermal formatting.`,
          'info'
        );
      }
      setTimeout(() => URL.revokeObjectURL(pdf.url), 65_000);
    } catch (err) {
      console.warn('Shift slip PDF print error:', err);
      showToast('Could not prepare shift slip PDF for printing.', 'error');
    } finally {
      setIsPreparingPdfPrint(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!activeShift || isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const pdf = await buildShiftSlipPdf();
      if (!pdf) return;
      const link = document.createElement('a');
      link.href = pdf.url;
      link.download = pdf.fileName;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(pdf.url), 10_000);
      showToast(`Downloaded ${pdf.fileName}`, 'success');
    } catch (err) {
      console.warn('Shift slip PDF download error:', err);
      showToast('Could not generate shift slip PDF.', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleCopy = () => {
    if (!activeShift) return;
    const text = `
========================================
   ${currentBusiness?.name || 'SokoPoS Store'}
   ${currentLocation.name} - ${activeShift.terminalName}
========================================
${isMidShiftXReport ? '*** MID-SHIFT AUDIT (X-REPORT) ***' : '*** SHIFT RECONCILIATION (Z-REPORT) ***'}
Shift #: ${activeShift.shiftNumber}
Cashier: ${activeShift.cashierName}
Opened:  ${new Date(activeShift.openedAt).toLocaleString()}
${activeShift.closedAt ? `Closed:  ${new Date(activeShift.closedAt).toLocaleString()}` : 'Status:  ACTIVE (OPEN)'}
Duration: ${durationStr}
----------------------------------------
CASH DRAWER RECONCILIATION:
(+) Opening Float:        ${currency} ${activeShift.openingFloat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
(+) Cash Counter Sales:   ${currency} ${activeShift.cashSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
(-) Cash Returns/Refunds: ${currency} ${activeShift.cashRefunds.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
(-) Safe Cash Drops:      ${currency} ${totalDrops.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
(-) Drawer Expenses:      ${currency} ${totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
----------------------------------------
(=) Expected Cash:        ${currency} ${expectedCash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
Actual Counted Cash:      ${currency} ${countedCash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
Variance (Over/Short):    ${currency} ${variance >= 0 ? '+' : ''}${variance.toFixed(2)}
----------------------------------------
DIGITAL & TOTAL REVENUE:
M-Pesa Tender:            ${currency} ${activeShift.mpesaSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
Card Tender:              ${currency} ${activeShift.cardSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
Total Gross Turnover:     ${currency} ${activeShift.totalSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
Total Transactions:       ${activeShift.transactionCount}
========================================
`.trim();

    navigator.clipboard.writeText(text);
    showToast('Reconciliation slip copied to clipboard', 'success');
  };

  return (
    <ModalOverlay isOpen={Boolean(isOpen && activeShift)} onBackdropClick={onClose}>
      {activeShift && (
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden flex flex-col my-4">
          {/* Modal Top Bar */}
          <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black tracking-tight">
                  {isMidShiftXReport ? 'Mid-Shift Audit (X-Report)' : 'Shift Close & Cash Reconciliation'}
                </h3>
                <p className="text-[11px] text-slate-400 font-medium">
                  {activeShift.shiftNumber} • {activeShift.terminalName}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Printable Thermal Receipt Slip Container */}
          <div className="p-5 overflow-y-auto max-h-[68vh] bg-slate-100 flex justify-center">
            <div
              ref={printRef}
              id="shift-thermal-slip"
              className="w-full max-w-[340px] bg-white p-5 rounded-2xl shadow-xs border border-slate-200 text-slate-900 font-mono text-xs select-text leading-relaxed"
            >
              {/* Header */}
              <div className="text-center pb-3 border-b border-dashed border-slate-300">
                {resolvedSlipLogo.src && (
                  <img
                    ref={logoImgRef}
                    src={resolvedSlipLogo.src}
                    onError={resolvedSlipLogo.handleImageError}
                    alt=""
                    crossOrigin="anonymous"
                    className="hidden"
                  />
                )}
                <h2 className="text-base font-black tracking-tight font-sans text-slate-950">
                  {currentBusiness?.name || 'SokoPoS Horizon'}
                </h2>
                <p className="text-[11px] text-slate-600 font-sans">{currentLocation.name}</p>
                <p className="text-[10px] text-slate-500 font-sans">
                  {currentLocation.address} • Tel: {currentBusiness?.phone || '+254 700 000 000'}
                </p>
                <p className="text-[10px] text-slate-500 font-sans">
                  Tax PIN: {currentBusiness?.taxNumber || 'Not configured'}
                </p>
                <div className="mt-2 inline-block px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-slate-900 text-white font-sans">
                  {isMidShiftXReport
                    ? 'MID-SHIFT AUDIT (X-SLIP)'
                    : isClosed
                    ? 'SHIFT RECONCILIATION (Z-SLIP)'
                    : 'DRAWER STATUS AUDIT'}
                </div>
              </div>

              {/* Shift Metadata */}
              <div className="py-2.5 border-b border-dashed border-slate-300 text-[11px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Shift Number:</span>
                  <span className="font-bold">{activeShift.shiftNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Register Terminal:</span>
                  <span className="font-bold">{activeShift.terminalName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Operator / Cashier:</span>
                  <span className="font-bold">{activeShift.cashierName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Opened At:</span>
                  <span>
                    {new Date(activeShift.openedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    ({new Date(activeShift.openedAt).toLocaleDateString()})
                  </span>
                </div>
                {activeShift.closedAt && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Closed At:</span>
                    <span>
                      {new Date(activeShift.closedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      ({new Date(activeShift.closedAt).toLocaleDateString()})
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Trading Duration:</span>
                  <span>{durationStr}</span>
                </div>
              </div>

              {/* Cash Drawer Movement Ledger */}
              <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between font-sans font-black text-slate-800 uppercase tracking-wider text-[10px] pb-1">
                  <span>Cash Drawer Movements</span>
                  <span className="font-normal lowercase text-[9px] text-slate-400">
                    float + sales - returns - drops - exp
                  </span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>(+) Opening Float</span>
                  <span className="font-bold">
                    {currency}{' '}
                    {activeShift.openingFloat.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>(+) Cash Counter Sales Tendered</span>
                  <span className="font-bold">
                    +{currency}{' '}
                    {activeShift.cashSales.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div
                  className={`flex justify-between ${
                    activeShift.cashRefunds > 0 ? 'text-red-600 font-bold' : 'text-slate-400'
                  }`}
                >
                  <span>(-) Cash Returns / Refunds</span>
                  <span>
                    -{currency}{' '}
                    {activeShift.cashRefunds.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div
                  className={`flex justify-between ${
                    totalDrops > 0 ? 'text-amber-700 font-bold' : 'text-slate-400'
                  }`}
                >
                  <span>(-) Mid-Shift Safe Drops</span>
                  <span>
                    -{currency}{' '}
                    {totalDrops.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div
                  className={`flex justify-between ${
                    totalExpenses > 0 ? 'text-rose-700 font-bold' : 'text-slate-400'
                  }`}
                >
                  <span>(-) Petty Cash Expenses</span>
                  <span>
                    -{currency}{' '}
                    {totalExpenses.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-300 flex justify-between font-black text-xs text-slate-900 bg-slate-50 -mx-2 px-2 py-1.5 rounded-lg">
                  <span>(=) Theoretical Expected Cash:</span>
                  <span className="text-blue-700 font-mono text-sm">
                    {currency}{' '}
                    {expectedCash.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-xs text-slate-800 pt-1">
                  <span>Actual Counted Cash:</span>
                  <span className="font-mono">
                    {currency}{' '}
                    {countedCash.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>

                {/* Variance Card */}
                <div
                  className={`mt-2 p-2 rounded-lg flex items-center justify-between text-[11px] font-sans font-bold ${
                    Math.abs(variance) < 0.01
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : variance < 0
                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                      : 'bg-blue-50 text-blue-800 border border-blue-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {Math.abs(variance) < 0.01 ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    <span>
                      {Math.abs(variance) < 0.01
                        ? 'Drawer Balanced (Zero Variance)'
                        : variance < 0
                        ? 'Cash Shortage'
                        : 'Cash Overage'}
                    </span>
                  </div>
                  <span className="font-mono font-black text-xs">
                    {variance >= 0 ? '+' : ''}
                    {currency} {variance.toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Petty Cash Itemization if any */}
              {activeShift.expenses.length > 0 && (
                <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 text-[10px]">
                  <div className="font-sans font-black text-slate-800 uppercase tracking-wider text-[9px] pb-0.5">
                    Itemized Drawer Expenses ({activeShift.expenses.length})
                  </div>
                  {activeShift.expenses.map((e) => (
                    <div key={e.id} className="flex justify-between items-start text-slate-700">
                      <div className="max-w-[200px]">
                        <span className="font-bold uppercase text-[9px] text-slate-500 mr-1">
                          [{e.category}]
                        </span>
                        <span className="truncate">{e.description}</span>
                      </div>
                      <span className="font-mono shrink-0">
                        -{currency} {e.amount.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Mid-Shift Drops if any */}
              {activeShift.cashDrops.length > 0 && (
                <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 text-[10px]">
                  <div className="font-sans font-black text-slate-800 uppercase tracking-wider text-[9px] pb-0.5">
                    Safe Cash Drops ({activeShift.cashDrops.length})
                  </div>
                  {activeShift.cashDrops.map((d) => (
                    <div key={d.id} className="flex justify-between text-slate-700">
                      <span>
                        {new Date(d.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        • {d.reason}
                      </span>
                      <span className="font-mono shrink-0">
                        -{currency} {d.amount.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Non-Cash & Total Turnover */}
              <div className="py-2.5 border-b border-dashed border-slate-300 text-[11px] space-y-1">
                <div className="font-sans font-black text-slate-800 uppercase tracking-wider text-[10px] pb-1">
                  Total Trading Revenue
                </div>
                <div className="flex justify-between">
                  <span>M-Pesa Mobile Money:</span>
                  <span className="font-bold">
                    {currency} {activeShift.mpesaSales.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Card Terminal:</span>
                  <span className="font-bold">
                    {currency} {activeShift.cardSales.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Cash Tendered:</span>
                  <span className="font-bold">
                    {currency} {activeShift.cashSales.toLocaleString()}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-slate-200 flex justify-between font-black text-xs text-slate-950 font-sans">
                  <span>GROSS SALES TURNOVER:</span>
                  <span>
                    {currency} {activeShift.totalSales.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-[10px] text-slate-500">
                  <span>Completed Orders:</span>
                  <span>{activeShift.transactionCount} transactions</span>
                </div>
              </div>

              {/* Handover & Notes */}
              {(activeShift.handoverToCashierName || activeShift.closingNotes) && (
                <div className="py-2.5 border-b border-dashed border-slate-300 text-[10px] space-y-1 text-slate-600">
                  {activeShift.handoverToCashierName && (
                    <div className="flex justify-between font-sans">
                      <span className="font-bold">Handover To:</span>
                      <span>{activeShift.handoverToCashierName}</span>
                    </div>
                  )}
                  {activeShift.closingNotes && (
                    <div>
                      <span className="font-bold block">Closing Remarks:</span>
                      <span className="italic">{activeShift.closingNotes}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Signature Blocks */}
              <div className="pt-5 pb-2 text-[10px] text-slate-500 space-y-5 font-sans">
                <div className="flex justify-between items-end gap-4">
                  <div className="flex-1 text-center">
                    <div className="border-b border-slate-400 mb-1 h-6"></div>
                    <span>Cashier: {activeShift.cashierName}</span>
                  </div>
                  <div className="flex-1 text-center">
                    <div className="border-b border-slate-400 mb-1 h-6"></div>
                    <span>Supervisor / Auditor</span>
                  </div>
                </div>
                <p className="text-center text-[9px] text-slate-400 pt-2">
                  Certified audit slip generated by SokoPoS Enterprise System
                </p>
              </div>
            </div>
          </div>

          {/* Modal Footer Controls */}
          <div className="p-4 bg-white border-t border-slate-200 space-y-2.5 shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-emerald-700" />
                <span>WhatsApp</span>
              </a>
              {canSendEmail && (
                <button
                  type="button"
                  onClick={handleSendEmail}
                  disabled={isSendingEmail}
                  className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition cursor-pointer disabled:opacity-50"
                >
                  {isSendingEmail ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Mail className="w-3.5 h-3.5" />
                  )}
                  <span>{isSendingEmail ? 'Sending...' : 'Email Summary'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isDownloadingPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer disabled:opacity-50"
                >
                  {isDownloadingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>PDF</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  disabled={isPreparingPdfPrint}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  {isPreparingPdfPrint ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                  <span>{isPreparingPdfPrint ? 'Preparing...' : 'Print Slip'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModalOverlay>
  );
};
