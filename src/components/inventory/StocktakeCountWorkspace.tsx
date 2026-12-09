import React, { useState, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Search,
  Barcode,
  EyeOff,
  CheckCircle2,
  RotateCcw,
  Send,
  Minus,
  Plus,
  Loader2,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { StocktakeAudit } from '../../types';
import { usePos } from '../../context/PosContext';

interface StocktakeCountWorkspaceProps {
  audit: StocktakeAudit;
  currency: string;
  onBack: () => void;
}

export const StocktakeCountWorkspace: React.FC<StocktakeCountWorkspaceProps> = ({
  audit,
  currency,
  onBack,
}) => {
  const {
    can,
    updateStocktakeCount,
    submitStocktakeAuditForReview,
    reviewStocktakeAudit,
    showToast,
  } = usePos();

  const canApprove = can('approveStocktake');
  const isCountingPhase = audit.status === 'in_progress' || audit.status === 'rejected';
  const isPendingReview = audit.status === 'pending_review';
  const isApproved = audit.status === 'approved';

  // Blind mode hides expected system stock during counting and from non-approvers until approved
  const showExpectedAndVariance =
    (isApproved || (isPendingReview && canApprove)) && (!audit.blindCount || !isCountingPhase);

  const [searchQuery, setSearchQuery] = useState('');
  const [countFilter, setCountFilter] = useState<'all' | 'uncounted' | 'counted' | 'variances'>('all');
  const [lastHighlightedProductId, setLastHighlightedProductId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const scanInputRef = useRef<HTMLInputElement>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (audit.items || []).filter((line) => {
      if (countFilter === 'uncounted' && line.countedQty !== null && line.countedQty !== undefined) {
        return false;
      }
      if (countFilter === 'counted' && (line.countedQty === null || line.countedQty === undefined)) {
        return false;
      }
      if (
        countFilter === 'variances' &&
        (line.varianceQty === undefined || Math.abs(line.varianceQty) < 0.0001)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        line.productName.toLowerCase().includes(q) ||
        line.sku.toLowerCase().includes(q) ||
        (line.barcode && line.barcode.toLowerCase().includes(q)) ||
        line.category.toLowerCase().includes(q)
      );
    });
  }, [audit.items, searchQuery, countFilter]);

  const progressPct =
    audit.totalSkus > 0 ? Math.min(100, Math.round((audit.countedSkus / audit.totalSkus) * 100)) : 0;

  const handleScanEnter = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const raw = searchQuery.trim();
    if (!raw || !isCountingPhase) return;
    const q = raw.toLowerCase();

    const exactMatch = audit.items.find(
      (it) =>
        (it.barcode && it.barcode.toLowerCase() === q) ||
        it.sku.toLowerCase() === q
    );
    const target =
      exactMatch || (filteredItems.length === 1 ? filteredItems[0] : undefined);

    if (!target) return;
    e.preventDefault();
    const nextQty = Number(target.countedQty ?? 0) + 1;
    await updateStocktakeCount(audit.id, target.productId, nextQty);
    setLastHighlightedProductId(target.productId);
    setSearchQuery('');
    showToast(`${target.productName}: counted ${nextQty}`, 'info', 1800);
    scanInputRef.current?.focus();
  };

  const handleSubmitForApproval = async () => {
    setIsSubmitting(true);
    try {
      await submitStocktakeAuditForReview(audit.id);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewAction = async (action: 'approve' | 'reject') => {
    setIsSubmitting(true);
    try {
      await reviewStocktakeAudit({
        auditId: audit.id,
        action,
        reviewNotes: reviewNotes.trim() || undefined,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Sticky Workspace Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="min-w-[40px] min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              aria-label="Back to Stocktake Audits list"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold font-mono text-slate-900 dark:text-white">
                  #{audit.auditNumber}
                </h3>
                <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                  {audit.status === 'in_progress'
                    ? 'In Progress'
                    : audit.status === 'pending_review'
                    ? 'Pending Manager Approval'
                    : audit.status === 'approved'
                    ? 'Approved & Applied'
                    : 'Returned for Recount'}
                </span>
                {audit.blindCount && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Blind Mode</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Branch: <strong className="text-slate-700 dark:text-slate-300">{audit.locationName}</strong>
                {' · '}Scope: <span className="capitalize">{audit.scope.replace('_', ' ')}</span>
                {audit.categoryFilter ? ` (${audit.categoryFilter})` : ''}
                {audit.reviewNotes ? ` · Review Note: ${audit.reviewNotes}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isCountingPhase && (
              <button
                type="button"
                disabled={isSubmitting || audit.countedSkus === 0}
                onClick={handleSubmitForApproval}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>Submit for Manager Approval</span>
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Count Progress
            </span>
            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
              {audit.countedSkus} / {audit.totalSkus} SKUs ({progressPct}%)
            </span>
          </div>
          <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Manager Approval Bar */}
        {isPendingReview && (
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {canApprove ? (
              <>
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Manager Variance Review Ready
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 mt-0.5">
                      Submitted by {audit.submittedByName || audit.createdByName}. Net variance:{' '}
                      <strong className="font-mono tabular-nums">
                        {(audit.totalVarianceUnits || 0) >= 0 ? '+' : ''}
                        {audit.totalVarianceUnits || 0} units ({currency}{' '}
                        {Number(audit.totalVarianceValue || 0).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })})
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="Optional approval / recount note..."
                    className="min-h-[40px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleReviewAction('reject')}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-800 dark:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Return for Recount</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleReviewAction('approve')}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>Approve &amp; Apply Stock</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  This blind count has been submitted and is awaiting Manager or Store Owner approval before branch stock levels update.
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Search / Barcode Scan Bar & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={scanInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleScanEnter}
            placeholder={
              isCountingPhase
                ? 'Scan barcode + Enter to increment (+1), or filter by name / SKU...'
                : 'Search audited items by name, SKU, or barcode...'
            }
            className="w-full min-h-[42px] pl-9 pr-9 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          />
          <Barcode
            className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'uncounted', 'counted'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setCountFilter(tab)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer transition ${
                countFilter === tab
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
          {showExpectedAndVariance && (
            <button
              type="button"
              onClick={() => setCountFilter('variances')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                countFilter === 'variances'
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              Variances Only
            </button>
          )}
        </div>
      </div>

      {/* Items List: Responsive Desktop Table + Mobile Touch Cards */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No items match the selected filter in this stocktake audit.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    <th className="py-2.5 px-4 font-semibold">Product / SKU</th>
                    <th className="py-2.5 px-3 font-semibold">Category</th>
                    {showExpectedAndVariance ? (
                      <th className="py-2.5 px-3 font-semibold text-right">System Expected</th>
                    ) : (
                      <th className="py-2.5 px-3 font-semibold text-right">System Stock</th>
                    )}
                    <th className="py-2.5 px-3 font-semibold text-center w-52">Physical Count</th>
                    {showExpectedAndVariance && (
                      <>
                        <th className="py-2.5 px-3 font-semibold text-right">Variance</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Value Impact</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredItems.map((line) => {
                    const isHighlighted = lastHighlightedProductId === line.productId;
                    const expectedQty = line.expectedQtyAtApproval ?? line.expectedQtyAtSubmit;
                    const varianceQty = line.varianceQty ?? 0;
                    const varianceVal = line.varianceValue ?? 0;

                    return (
                      <tr
                        key={line.productId}
                        className={`transition-colors ${
                          isHighlighted
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white text-sm">
                            {line.productName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {line.sku}
                            {line.barcode ? ` · ${line.barcode}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {line.category}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {showExpectedAndVariance
                            ? expectedQty ?? '—'
                            : 'Hidden (Blind)'}
                        </td>
                        <td className="py-2 px-3">
                          {isCountingPhase ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateStocktakeCount(
                                    audit.id,
                                    line.productId,
                                    Math.max(0, Number(line.countedQty ?? 0) - 1)
                                  )
                                }
                                aria-label={`Decrease count for ${line.productName}`}
                                className="w-10 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={line.countedQty === null || line.countedQty === undefined ? '' : line.countedQty}
                                placeholder="—"
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  updateStocktakeCount(
                                    audit.id,
                                    line.productId,
                                    raw === '' ? null : Number(raw)
                                  );
                                }}
                                aria-label={`Physical count for ${line.productName}`}
                                className="w-20 h-10 text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateStocktakeCount(
                                    audit.id,
                                    line.productId,
                                    Number(line.countedQty ?? 0) + 1
                                  )
                                }
                                aria-label={`Increase count for ${line.productName}`}
                                className="w-10 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="text-center font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-white">
                              {line.countedQty ?? 'Uncounted'}
                            </div>
                          )}
                        </td>
                        {showExpectedAndVariance && (
                          <>
                            <td
                              className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                                Math.abs(varianceQty) < 0.0001
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : varianceQty < 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-blue-700 dark:text-blue-400'
                              }`}
                            >
                              {line.countedQty === null || line.countedQty === undefined
                                ? '—'
                                : `${varianceQty > 0 ? '+' : ''}${varianceQty}`}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                                Math.abs(varianceVal) < 0.01
                                  ? 'text-slate-500'
                                  : varianceVal < 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-blue-700 dark:text-blue-400'
                              }`}
                            >
                              {line.countedQty === null || line.countedQty === undefined
                                ? '—'
                                : `${varianceVal > 0 ? '+' : ''}${currency} ${varianceVal.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Touch Card List */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {filteredItems.map((line) => {
                const expectedQty = line.expectedQtyAtApproval ?? line.expectedQtyAtSubmit;
                const varianceQty = line.varianceQty ?? 0;
                return (
                  <div key={line.productId} className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {line.productName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {line.sku} · {line.category}
                        </div>
                      </div>
                      {showExpectedAndVariance && (
                        <div className="text-right font-mono tabular-nums text-xs shrink-0">
                          <div className="text-slate-500">Exp: {expectedQty ?? '—'}</div>
                          <div
                            className={`font-bold ${
                              varianceQty === 0
                                ? 'text-emerald-700'
                                : varianceQty < 0
                                ? 'text-red-600'
                                : 'text-blue-700'
                            }`}
                          >
                            Var: {varianceQty > 0 ? '+' : ''}
                            {varianceQty}
                          </div>
                        </div>
                      )}
                    </div>

                    {isCountingPhase ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateStocktakeCount(
                              audit.id,
                              line.productId,
                              Math.max(0, Number(line.countedQty ?? 0) - 1)
                            )
                          }
                          aria-label={`Decrease count for ${line.productName}`}
                          className="w-11 h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={line.countedQty === null || line.countedQty === undefined ? '' : line.countedQty}
                          placeholder="Count"
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateStocktakeCount(
                              audit.id,
                              line.productId,
                              raw === '' ? null : Number(raw)
                            );
                          }}
                          className="flex-1 h-11 text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums font-bold text-base text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateStocktakeCount(
                              audit.id,
                              line.productId,
                              Number(line.countedQty ?? 0) + 1
                            )
                          }
                          aria-label={`Increase count for ${line.productName}`}
                          className="w-11 h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        Counted: <strong>{line.countedQty ?? 'Uncounted'}</strong>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
