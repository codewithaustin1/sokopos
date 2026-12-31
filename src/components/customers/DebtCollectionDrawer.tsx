import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Printer,
  MessageCircle,
  Wallet,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Download,
  Loader2,
} from 'lucide-react';
import { DrawerOverlay } from '../common/MotionPrimitives';
import { Customer } from '../../types';
import {
  CustomerDebtPlan,
  buildWhatsAppDebtUrl,
  formatAllDebtorsSummaryText,
  formatDebtAlertLabel,
  formatSingleDebtReminderText,
} from '../../utils/debtReminderPlanner';
import { generateDebtStatementPdfAsync } from '../../utils/debtStatementPdfGenerator';
import { printPdfBlob } from '../../utils/pdfPrintHelper';
import { isCustomerAnonymized, maskPhoneNumber } from '../../utils/privacyAndKraSecurity';
import { Haptics } from '../../utils/haptics';

interface DebtCollectionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  plans: CustomerDebtPlan[];
  businessName: string;
  branchName: string;
  currency: string;
  paymentInstructions: string;
  canSendReminder: boolean;
  isPiiRevealed: boolean;
  onRecordPayment: (customer: Customer) => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

type DrawerFilterMode = 'all' | 'over_limit' | 'near_limit' | 'idle_14';

export const DebtCollectionDrawer: React.FC<DebtCollectionDrawerProps> = ({
  isOpen,
  onClose,
  plans,
  businessName,
  branchName,
  currency,
  paymentInstructions,
  canSendReminder,
  isPiiRevealed,
  onRecordPayment,
  onShowToast,
}) => {
  const [filterMode, setFilterMode] = useState<DrawerFilterMode>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isPreparingPdfPrint, setIsPreparingPdfPrint] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const counts = useMemo(() => {
    let overLimit = 0;
    let nearLimit = 0;
    let idle14 = 0;
    for (const p of plans) {
      if (p.isOverLimit) overLimit += 1;
      if (p.isNearLimit) nearLimit += 1;
      if (p.isIdle14Plus) idle14 += 1;
    }
    return { all: plans.length, overLimit, nearLimit, idle14 };
  }, [plans]);

  const filteredPlans = useMemo(() => {
    return plans.filter((p) => {
      if (filterMode === 'over_limit') return p.isOverLimit;
      if (filterMode === 'near_limit') return p.isNearLimit;
      if (filterMode === 'idle_14') return p.isIdle14Plus;
      return true;
    });
  }, [plans, filterMode]);

  const filteredTotalDebt = useMemo(
    () => filteredPlans.reduce((sum, p) => sum + p.debtAmount, 0),
    [filteredPlans]
  );

  const handleCopyText = async (key: string, text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      Haptics.light();
      setCopiedKey(key);
      onShowToast(`Copied ${label}`, 'success');
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      onShowToast('Could not copy automatically. Try Print Sheet.', 'warning');
    }
  };

  const filterLabel =
    filterMode === 'over_limit'
      ? 'Over / At Credit Limit'
      : filterMode === 'near_limit'
      ? 'Near Credit Limit (80%+)'
      : filterMode === 'idle_14'
      ? 'Idle 14+ Days'
      : 'All Open Tabs';

  const buildDebtStatementPdf = async () => {
    return generateDebtStatementPdfAsync({
      plans: filteredPlans,
      businessName,
      branchName,
      currency,
      filterLabel,
      paymentInstructions,
      isPiiRevealed,
    });
  };

  const handlePrintSheet = async () => {
    if (filteredPlans.length === 0 || isPreparingPdfPrint) return;
    Haptics.light();
    setIsPreparingPdfPrint(true);
    try {
      const pdf = await buildDebtStatementPdf();
      const result = await printPdfBlob({
        blob: pdf.blob,
        url: pdf.url,
        fileName: pdf.fileName,
      });
      if (result.status === 'fallback_download') {
        onShowToast(
          `Direct PDF print was blocked on this device. Downloaded ${pdf.fileName} instead.`,
          'info'
        );
      }
      window.setTimeout(() => URL.revokeObjectURL(pdf.url), 65_000);
    } catch {
      onShowToast('Could not prepare debt statement PDF.', 'error');
    } finally {
      setIsPreparingPdfPrint(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (filteredPlans.length === 0 || isDownloadingPdf) return;
    Haptics.light();
    setIsDownloadingPdf(true);
    try {
      const pdf = await buildDebtStatementPdf();
      const link = document.createElement('a');
      link.href = pdf.url;
      link.download = pdf.fileName;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(pdf.url), 10_000);
      onShowToast(`Downloaded ${pdf.fileName}`, 'success');
    } catch {
      onShowToast('Could not generate debt statement PDF.', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <DrawerOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      side="right"
      id="debt-collection-drawer"
      ariaLabelledBy="debt-collection-drawer-title"
      panelClassName="relative z-10 h-full w-full max-w-[600px]"
    >
      <div
        id="debt-printable-sheet"
        className="h-full w-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col text-slate-900 dark:text-slate-100"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="debt-collection-drawer-title"
              className="text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate"
            >
              Debt Collection List
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {businessName}
              {branchName && branchName.trim().toLowerCase() !== businessName.trim().toLowerCase()
                ? ` · ${branchName}`
                : ''}
              <span aria-hidden="true"> · </span>
              Sorted by risk &amp; balance
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close debt collection list"
            className="no-print min-w-[44px] min-h-[44px] rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Strip + Filters */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shrink-0 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Owed
              </div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-red-700 dark:text-red-400 truncate">
                {currency}{' '}
                {filteredTotalDebt.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                {filteredPlans.length} open {filteredPlans.length === 1 ? 'tab' : 'tabs'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Over / At Limit
              </div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                {counts.overLimit}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                {counts.nearLimit} near limit (80%+)
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Idle 14d+
              </div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {counts.idle14}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                Follow-up priority
              </div>
            </div>
          </div>

          {paymentInstructions ? (
            <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 truncate">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Reminder pay info:{' '}
              </span>
              {paymentInstructions}
            </div>
          ) : (
            <div className="no-print text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-3 py-1.5">
              Tip: Add your M-Pesa Till or Paybill in Business Settings to include it in reminders.
            </div>
          )}

          {/* Filter Tabs + Global Actions */}
          <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="inline-flex bg-slate-200/80 dark:bg-slate-800 rounded-lg p-0.5 text-xs font-semibold overflow-x-auto max-w-full">
              {(
                [
                  { id: 'all', label: `All (${counts.all})` },
                  { id: 'over_limit', label: `Over Limit (${counts.overLimit})` },
                  { id: 'near_limit', label: `Near (${counts.nearLimit})` },
                  { id: 'idle_14', label: `Idle 14d+ (${counts.idle14})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`min-h-[36px] px-2.5 rounded-md transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    filterMode === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={filteredPlans.length === 0}
                onClick={() =>
                  void handleCopyText(
                    'all-debtors',
                    formatAllDebtorsSummaryText({
                      plans: filteredPlans,
                      businessName,
                      branchName,
                      currency,
                      paymentInstructions,
                      includeUnmaskedPhones: isPiiRevealed,
                    }),
                    'debt collection list'
                  )
                }
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'all-debtors' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{copiedKey === 'all-debtors' ? 'Copied' : 'Copy All'}</span>
              </button>

              <button
                type="button"
                disabled={filteredPlans.length === 0 || isDownloadingPdf}
                onClick={() => void handleDownloadPdf()}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {isDownloadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>PDF</span>
              </button>

              <button
                type="button"
                disabled={filteredPlans.length === 0 || isPreparingPdfPrint}
                onClick={() => void handlePrintSheet()}
                className="min-h-[40px] px-3 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 text-xs font-semibold text-white dark:text-slate-900 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {isPreparingPdfPrint ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{isPreparingPdfPrint ? 'Preparing...' : 'Print Sheet'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Debtor List */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-2.5">
          {filteredPlans.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <AlertTriangle className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                No matching open tabs
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {plans.length === 0
                  ? 'All customer tabs are currently clear.'
                  : 'Try switching filters to see other customers with open balances.'}
              </p>
            </div>
          ) : (
            filteredPlans.map((plan) => {
              const { customer } = plan;
              const anonymized = isCustomerAnonymized(customer);
              const displayPhone = anonymized
                ? customer.phone
                : isPiiRevealed
                ? customer.phone
                : maskPhoneNumber(customer.phone);

              const alertLabel = formatDebtAlertLabel(plan);
              const reminderMessage = formatSingleDebtReminderText({
                plan,
                businessName,
                branchName,
                currency,
                paymentInstructions,
              });
              const whatsappUrl =
                !anonymized && canSendReminder
                  ? buildWhatsAppDebtUrl(customer.phone, reminderMessage)
                  : null;

              const barWidth =
                plan.utilizationPct !== null ? Math.min(100, Math.max(4, plan.utilizationPct)) : 0;
              const barColor = plan.isOverLimit
                ? 'bg-red-600'
                : plan.isNearLimit
                ? 'bg-amber-500'
                : 'bg-blue-600';

              return (
                <section
                  key={customer.id}
                  className={`border rounded-xl p-3.5 bg-white dark:bg-slate-900 space-y-2.5 ${
                    plan.isOverLimit
                      ? 'border-red-200 dark:border-red-900/70'
                      : plan.isNearLimit
                      ? 'border-amber-200 dark:border-amber-900/70'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {customer.name}
                        </h3>
                        {anonymized && (
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                            Anonymized
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {displayPhone}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            plan.isIdle14Plus
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : ''
                          }`}
                        >
                          <Clock className="w-3 h-3 shrink-0" />
                          {plan.lastVisitLabel}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
                        {currency}{' '}
                        {plan.debtAmount.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                      {alertLabel && (
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            plan.isOverLimit
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {alertLabel}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Credit limit utilization bar */}
                  {plan.creditLimit > 0 && plan.utilizationPct !== null && (
                    <div className="space-y-1">
                      <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <span>{plan.utilizationPct}% of limit</span>
                        <span>
                          Limit {currency} {plan.creditLimit.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Per-customer actions */}
                  <div className="no-print flex flex-wrap items-center justify-end gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    {!anonymized && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            customer.id,
                            reminderMessage,
                            `reminder for ${customer.name}`
                          )
                        }
                        className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                      >
                        {copiedKey === customer.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{copiedKey === customer.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}

                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition whitespace-nowrap"
                        title={`Send friendly WhatsApp reminder to ${customer.name}`}
                      >
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>WhatsApp</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => onRecordPayment(customer)}
                      className="min-h-[40px] px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <Wallet className="w-3.5 h-3.5 shrink-0" />
                      <span>Record Payment</span>
                    </button>
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>
    </DrawerOverlay>
  );
};
