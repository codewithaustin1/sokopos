import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Printer,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import {
  buildKraVat3Pack,
  downloadVat3CreditNotesCsv,
  downloadVat3FullBundleCsv,
  downloadVat3InputPurchasesCsv,
  downloadVat3OutputB2BCsv,
  downloadVat3OutputB2CCsv,
  getCurrentMonthKey,
  printVat3PackPdf,
  shiftMonthKey,
} from '../../utils/kraVat3Engine';

type Vat3ScheduleTab = 'summary' | 'b2b' | 'b2c' | 'credit_notes' | 'input_vat';

interface KraVat3FilingPackProps {
  onOpenRetryQueue?: () => void;
}

function fmtMoney(v: number): string {
  return v.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const KraVat3FilingPack: React.FC<KraVat3FilingPackProps> = ({
  onOpenRetryQueue,
}) => {
  const {
    currentBusiness,
    locations,
    transactions,
    purchaseOrders,
    suppliers,
    showToast,
    soundFx,
    requireCapability,
  } = usePos();

  const [periodMonth, setPeriodMonth] = useState<string>(() => getCurrentMonthKey());
  const [selectedLocationId, setSelectedLocationId] = useState<string>('all');
  const [includeUnverifiedSales, setIncludeUnverifiedSales] = useState<boolean>(true);
  const [includeSentPos, setIncludeSentPos] = useState<boolean>(false);
  const [activeSchedule, setActiveSchedule] = useState<Vat3ScheduleTab>('summary');

  const pack = useMemo(
    () =>
      buildKraVat3Pack({
        business: currentBusiness,
        locations,
        transactions,
        purchaseOrders,
        suppliers,
        periodMonth,
        selectedLocationId,
        includeUnverifiedSales,
        includeSentPos,
      }),
    [
      currentBusiness,
      locations,
      transactions,
      purchaseOrders,
      suppliers,
      periodMonth,
      selectedLocationId,
      includeUnverifiedSales,
      includeSentPos,
    ]
  );

  const handleDownloadFullPack = () => {
    if (!requireCapability('advancedReportsAndExport')) return;
    downloadVat3FullBundleCsv(pack);
    soundFx.playSuccess();
    showToast(`Downloaded KRA iTax VAT3 pack for ${pack.periodLabel}.`, 'success');
  };

  const handleDownloadActiveScheduleCsv = () => {
    if (!requireCapability('advancedReportsAndExport')) return;
    if (activeSchedule === 'b2b') downloadVat3OutputB2BCsv(pack);
    else if (activeSchedule === 'b2c') downloadVat3OutputB2CCsv(pack);
    else if (activeSchedule === 'credit_notes') downloadVat3CreditNotesCsv(pack);
    else if (activeSchedule === 'input_vat') downloadVat3InputPurchasesCsv(pack);
    else downloadVat3FullBundleCsv(pack);
    showToast(`Exported ${activeSchedule.replace('_', ' ')} CSV schedule.`, 'success');
  };

  const handlePrintPdf = () => {
    if (!requireCapability('advancedReportsAndExport')) return;
    printVat3PackPdf(pack);
    showToast('Opened A4 VAT3 Filing Pack print / Save-as-PDF preview.', 'info');
  };

  const hasExceptions =
    !pack.hasValidSellerPin ||
    pack.readiness.unverifiedSalesCount > 0 ||
    pack.readiness.unverifiedCreditNotesCount > 0 ||
    pack.readiness.posMissingSupplierPinCount > 0;

  return (
    <div id="kra-vat3-filing-pack" className="space-y-5">
      {/* Header & Exports */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            KRA iTax VAT3 Filing Pack
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
            Monthly Output VAT, B2B Buyer KRA PIN schedule, Credit Note adjustments, and claimable Input VAT from Purchase Orders — formatted for accountant review and iTax filing by the 20th.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            id="btn-print-vat3-pdf"
            onClick={handlePrintPdf}
            className="min-h-[38px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Print / PDF (A4)</span>
          </button>
          <button
            type="button"
            id="btn-download-vat3-full-csv"
            onClick={handleDownloadFullPack}
            className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>Download Full VAT3 CSV</span>
          </button>
        </div>
      </div>

      {/* Period, Branch & Toggle Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 py-3 border-y border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setPeriodMonth((m) => shiftMonthKey(m, -1))}
              aria-label="Previous month"
              className="min-h-[36px] px-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => {
                if (e.target.value) setPeriodMonth(e.target.value);
              }}
              aria-label="VAT3 filing month"
              className="min-h-[36px] px-2 bg-transparent text-xs font-semibold font-mono text-slate-900 dark:text-slate-100 focus:outline-hidden cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setPeriodMonth((m) => shiftMonthKey(m, 1))}
              aria-label="Next month"
              className="min-h-[36px] px-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <select
            value={selectedLocationId}
            onChange={(e) => setSelectedLocationId(e.target.value)}
            aria-label="Filter VAT3 pack by branch"
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Branches</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeUnverifiedSales}
              onChange={(e) => setIncludeUnverifiedSales(e.target.checked)}
              className="w-4 h-4 rounded cursor-pointer"
            />
            <span>Include unverified receipts</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeSentPos}
              onChange={(e) => setIncludeSentPos(e.target.checked)}
              className="w-4 h-4 rounded cursor-pointer"
            />
            <span>Include open (Sent) POs</span>
          </label>
        </div>
      </div>

      {/* Pre-Filing Readiness Notice */}
      {hasExceptions ? (
        <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-950 dark:text-amber-200 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Pre-Filing Checks Needed Before Submitting {pack.periodLabel}</span>
            </div>
            {pack.readiness.unverifiedSalesCount > 0 && onOpenRetryQueue && (
              <button
                type="button"
                onClick={onOpenRetryQueue}
                className="inline-flex items-center gap-1 font-semibold text-amber-900 dark:text-amber-200 hover:underline cursor-pointer"
              >
                <span>Open Retry Queue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="text-[11px] leading-relaxed text-amber-900/90 dark:text-amber-200/90 tabular-nums">
            {!pack.hasValidSellerPin && (
              <div>Seller KRA PIN is missing or invalid — set it under Setup &amp; Credentials before filing.</div>
            )}
            {pack.readiness.unverifiedSalesCount > 0 && (
              <div>
                {pack.readiness.unverifiedSalesCount} receipt(s) (KES {fmtMoney(pack.readiness.unverifiedSalesValueKes)}) are not yet KRA-verified
                {pack.includeUnverifiedSales ? ' and are included as provisional output.' : ' and are currently excluded from totals.'}
              </div>
            )}
            {pack.readiness.unverifiedCreditNotesCount > 0 && (
              <div>
                {pack.readiness.unverifiedCreditNotesCount} refund credit note(s) are not yet signed by KRA eTIMS.
              </div>
            )}
            {pack.readiness.posMissingSupplierPinCount > 0 && (
              <div>
                {pack.readiness.posMissingSupplierPinCount} Purchase Order(s) lack a valid Supplier KRA PIN — KES {fmtMoney(pack.readiness.posMissingSupplierPinVatKes)} input VAT is held back as unclaimable until updated.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="px-3.5 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            Ready for review — all {pack.periodLabel} receipts, credit notes, and supplier PINs pass pre-filing checks.
          </span>
        </div>
      )}

      {/* Key VAT3 Summary Figures */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Net Output VAT
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            KES {fmtMoney(pack.totals.netOutputVat)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Taxable KES {fmtMoney(pack.totals.netOutputTaxable)}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Credit Note Adjustments
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            -KES {fmtMoney(pack.totals.creditNoteVat)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {pack.creditNoteRows.length} credit note(s)
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Claimable Input VAT
          </div>
          <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            KES {fmtMoney(pack.totals.claimableInputVat)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {pack.totals.blockedInputVat > 0
              ? `KES ${fmtMoney(pack.totals.blockedInputVat)} held (no PIN)`
              : `${pack.inputPurchaseRows.length} PO(s) matched`}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {pack.totals.netVatPayable >= 0 ? 'Net VAT Payable to KRA' : 'VAT Credit Carry-Forward'}
          </div>
          <div
            className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 ${
              pack.totals.netVatPayable >= 0
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            KES {fmtMoney(Math.abs(pack.totals.netVatPayable))}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Due 20th of next month
          </div>
        </div>
      </div>

      {/* Schedule Tabs & Single-Schedule CSV Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'summary', label: 'Tax Bands', count: pack.bands.length },
              { id: 'b2b', label: 'Output B2B PINs', count: pack.outputB2bRows.length },
              { id: 'b2c', label: 'Output B2C', count: pack.outputB2cRows.length },
              { id: 'credit_notes', label: 'Credit Notes', count: pack.creditNoteRows.length },
              { id: 'input_vat', label: 'Input VAT (POs)', count: pack.inputPurchaseRows.length },
            ] as const
          ).map((t) => {
            const active = activeSchedule === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveSchedule(t.id)}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{t.label}</span>
                <span className="font-mono text-[11px] opacity-80">{t.count}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleDownloadActiveScheduleCsv}
          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Export This Schedule</span>
        </button>
      </div>

      {/* Active Schedule Table */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
        {activeSchedule === 'summary' && (
          <table className="w-full text-left text-xs border-collapse min-w-[680px]">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3">KRA Tax Band</th>
                <th className="py-2.5 px-3 text-right">B2B Taxable</th>
                <th className="py-2.5 px-3 text-right">B2B VAT</th>
                <th className="py-2.5 px-3 text-right">B2C Taxable</th>
                <th className="py-2.5 px-3 text-right">B2C VAT</th>
                <th className="py-2.5 px-3 text-right">CN VAT Adj.</th>
                <th className="py-2.5 px-3 text-right">Net Output VAT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
              {pack.bands.map((b) => (
                <tr key={b.band}>
                  <td className="py-2.5 px-3 font-sans font-semibold text-slate-900 dark:text-slate-100">
                    {b.label}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">{fmtMoney(b.b2bTaxable)}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">{fmtMoney(b.b2bVat)}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">{fmtMoney(b.b2cTaxable)}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">{fmtMoney(b.b2cVat)}</td>
                  <td className="py-2.5 px-3 text-right text-rose-700 dark:text-rose-400">
                    {b.creditNoteVat > 0 ? `-${fmtMoney(b.creditNoteVat)}` : '0.00'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-slate-100">
                    {fmtMoney(b.netVat)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 dark:bg-slate-950 border-t border-slate-300 dark:border-slate-700 font-mono tabular-nums font-bold">
              <tr>
                <td className="py-2.5 px-3 font-sans text-slate-900 dark:text-slate-100">Total Output</td>
                <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">{fmtMoney(pack.totals.b2bTaxable)}</td>
                <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">{fmtMoney(pack.totals.b2bVat)}</td>
                <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">{fmtMoney(pack.totals.b2cTaxable)}</td>
                <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">{fmtMoney(pack.totals.b2cVat)}</td>
                <td className="py-2.5 px-3 text-right text-rose-700 dark:text-rose-400">
                  {pack.totals.creditNoteVat > 0 ? `-${fmtMoney(pack.totals.creditNoteVat)}` : '0.00'}
                </td>
                <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100">{fmtMoney(pack.totals.netOutputVat)}</td>
              </tr>
            </tfoot>
          </table>
        )}

        {activeSchedule === 'b2b' && (
          <table className="w-full text-left text-xs border-collapse min-w-[740px]">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Buyer KRA PIN</th>
                <th className="py-2.5 px-3">Buyer Name</th>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">CU Inv / Receipt</th>
                <th className="py-2.5 px-3 text-right">Taxable</th>
                <th className="py-2.5 px-3 text-right">VAT</th>
                <th className="py-2.5 px-3 text-right">Gross</th>
                <th className="py-2.5 px-3">eTIMS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pack.outputB2bRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No B2B Buyer KRA PIN invoices recorded for {pack.periodLabel}.
                  </td>
                </tr>
              ) : (
                pack.outputB2bRows.map((r) => (
                  <tr key={r.transactionId}>
                    <td className="py-2.5 px-3 font-mono font-semibold text-blue-700 dark:text-blue-400">{r.buyerPin}</td>
                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200">{r.buyerName || '—'}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">{r.date}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {r.cuInvoiceNumber ? `#${r.cuInvoiceNumber}` : 'Pending'} · {r.receiptNumber}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtMoney(r.taxableValue)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtMoney(r.vatAmount)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">{fmtMoney(r.grossTotal)}</td>
                    <td className={`py-2.5 px-3 font-semibold text-[11px] ${r.etimsVerified ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {r.etimsVerified ? 'Verified' : r.etimsStatus}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {activeSchedule === 'b2c' && (
          <table className="w-full text-left text-xs border-collapse min-w-[700px]">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Receipt / CU Inv</th>
                <th className="py-2.5 px-3">Branch</th>
                <th className="py-2.5 px-3 text-right">Taxable</th>
                <th className="py-2.5 px-3 text-right">VAT</th>
                <th className="py-2.5 px-3 text-right">Gross</th>
                <th className="py-2.5 px-3">eTIMS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pack.outputB2cRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No B2C retail receipts recorded for {pack.periodLabel}.
                  </td>
                </tr>
              ) : (
                pack.outputB2cRows.slice(0, 150).map((r) => (
                  <tr key={r.transactionId}>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">{r.date}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {r.receiptNumber}{r.cuInvoiceNumber ? ` · CU #${r.cuInvoiceNumber}` : ''}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{r.locationName}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtMoney(r.taxableValue)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtMoney(r.vatAmount)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">{fmtMoney(r.grossTotal)}</td>
                    <td className={`py-2.5 px-3 font-semibold text-[11px] ${r.etimsVerified ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {r.etimsVerified ? 'Verified' : r.etimsStatus}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {activeSchedule === 'credit_notes' && (
          <table className="w-full text-left text-xs border-collapse min-w-[700px]">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Credit Note / Original</th>
                <th className="py-2.5 px-3">Reason</th>
                <th className="py-2.5 px-3 text-right">Taxable Adj.</th>
                <th className="py-2.5 px-3 text-right">VAT Adj.</th>
                <th className="py-2.5 px-3">eTIMS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pack.creditNoteRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No refund credit notes recorded for {pack.periodLabel}.
                  </td>
                </tr>
              ) : (
                pack.creditNoteRows.map((r) => (
                  <tr key={`${r.transactionId}-${r.refundId}`}>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">{r.date}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {r.refundNumber} · Orig {r.originalReceiptNumber}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                      Code {r.reasonCode} · {r.reasonText}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                      -{fmtMoney(r.taxableRefund)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 dark:text-rose-400 font-semibold">
                      -{fmtMoney(r.vatRefund)}
                    </td>
                    <td className={`py-2.5 px-3 font-semibold text-[11px] ${r.etimsVerified ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {r.etimsVerified ? 'Verified' : r.etimsStatus}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {activeSchedule === 'input_vat' && (
          <table className="w-full text-left text-xs border-collapse min-w-[740px]">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Supplier KRA PIN</th>
                <th className="py-2.5 px-3">Supplier</th>
                <th className="py-2.5 px-3">Date &amp; PO #</th>
                <th className="py-2.5 px-3 text-right">Taxable</th>
                <th className="py-2.5 px-3 text-right">Input VAT</th>
                <th className="py-2.5 px-3 text-right">Gross</th>
                <th className="py-2.5 px-3">VAT3 Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pack.inputPurchaseRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No qualifying Purchase Orders found for {pack.periodLabel}. Receive POs under Suppliers to populate Input VAT.
                  </td>
                </tr>
              ) : (
                pack.inputPurchaseRows.map((r) => (
                  <tr key={r.purchaseOrderId}>
                    <td className={`py-2.5 px-3 font-mono font-semibold ${r.hasValidSupplierPin ? 'text-slate-800 dark:text-slate-200' : 'text-rose-700 dark:text-rose-400'}`}>
                      {r.supplierKraPin || 'Missing PIN'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200">{r.supplierName}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {r.date} · {r.poNumber}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtMoney(r.taxableValue)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">{fmtMoney(r.vatAmount)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{fmtMoney(r.grossTotal)}</td>
                    <td className={`py-2.5 px-3 font-semibold text-[11px] ${r.claimable ? 'text-emerald-700 dark:text-emerald-400' : r.hasValidSupplierPin ? 'text-slate-500' : 'text-rose-700 dark:text-rose-400'}`}>
                      {r.claimable ? 'Claimable' : r.hasValidSupplierPin ? 'Zero VAT' : 'Held (No PIN)'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {activeSchedule === 'b2c' && pack.outputB2cRows.length > 150 && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          Showing the latest 150 of {pack.outputB2cRows.length} B2C receipts on screen. Use Export This Schedule or Download Full VAT3 CSV for all rows.
        </div>
      )}
    </div>
  );
};
