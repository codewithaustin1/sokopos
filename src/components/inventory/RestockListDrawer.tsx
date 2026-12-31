import React, { useMemo, useState, useEffect } from 'react';
import {
  X,
  Copy,
  Check,
  Printer,
  MessageCircle,
  Truck,
  Minus,
  Plus,
  AlertTriangle,
  PackagePlus,
  Download,
  Loader2,
} from 'lucide-react';
import { DrawerOverlay } from '../common/MotionPrimitives';
import {
  RestockItemPlan,
  SupplierRestockGroup,
  buildSupplierRestockGroups,
  buildWhatsAppOrderUrl,
  formatAllSuppliersRestockText,
  formatDaysOfStockLabel,
  formatSupplierRestockText,
} from '../../utils/restockPlanner';
import { generateRestockListPdfAsync } from '../../utils/restockPdfGenerator';
import { printPdfBlob } from '../../utils/pdfPrintHelper';
import { Supplier } from '../../types';
import { Haptics } from '../../utils/haptics';

interface RestockListDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  plans: RestockItemPlan[];
  supplierLookup: Map<string, Supplier>;
  velocityWindowDays: number;
  hasSalesData: boolean;
  businessName: string;
  branchName: string;
  currency: string;
  canViewCost: boolean;
  canManage: boolean;
  onQuickRestockItem: (productId: string, currentStock: number, addQty: number, name: string) => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const RestockListDrawer: React.FC<RestockListDrawerProps> = ({
  isOpen,
  onClose,
  plans,
  supplierLookup,
  velocityWindowDays,
  hasSalesData,
  businessName,
  branchName,
  currency,
  canViewCost,
  canManage,
  onQuickRestockItem,
  onShowToast,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'out' | 'low'>('all');
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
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

  const filteredPlans = useMemo(() => {
    return plans.filter((p) => {
      if (!p.needsRestock) return false;
      if (filterMode === 'out') return p.isOutOfStock;
      if (filterMode === 'low') return p.isLowStock;
      return true;
    });
  }, [plans, filterMode]);

  const groups: SupplierRestockGroup[] = useMemo(
    () => buildSupplierRestockGroups(filteredPlans, supplierLookup, qtyOverrides),
    [filteredPlans, supplierLookup, qtyOverrides]
  );

  const summary = useMemo(() => {
    let totalItems = 0;
    let outCount = 0;
    let lowCount = 0;
    let urgentCount = 0;
    let totalUnits = 0;
    let totalCost = 0;

    for (const group of groups) {
      totalUnits += group.totalUnits;
      totalCost += group.totalEstimatedCost;
      outCount += group.outOfStockCount;
      lowCount += group.lowStockCount;
      for (const item of group.items) {
        totalItems += 1;
        if (item.isOutOfStock || (item.daysOfStock !== null && item.daysOfStock <= 3)) {
          urgentCount += 1;
        }
      }
    }

    return { totalItems, outCount, lowCount, urgentCount, totalUnits, totalCost };
  }, [groups]);

  const handleCopyText = async (key: string, text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      Haptics.light();
      setCopiedKey(key);
      onShowToast(`Copied ${label} restock list`, 'success');
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      onShowToast('Could not copy automatically. Try Print Sheet.', 'warning');
    }
  };

  const filterLabel =
    filterMode === 'out'
      ? 'Out of Stock Only'
      : filterMode === 'low'
      ? 'Low Stock Only'
      : 'All Restock Items';

  const buildRestockPdf = async () => {
    return generateRestockListPdfAsync({
      groups,
      businessName,
      branchName,
      currency,
      canViewCost,
      filterLabel,
      velocityWindowDays,
      hasSalesData,
      qtyOverrides,
    });
  };

  const handlePrintSheet = async () => {
    if (groups.length === 0 || isPreparingPdfPrint) return;
    Haptics.light();
    setIsPreparingPdfPrint(true);
    try {
      const pdf = await buildRestockPdf();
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
      onShowToast('Could not prepare restock list PDF.', 'error');
    } finally {
      setIsPreparingPdfPrint(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (groups.length === 0 || isDownloadingPdf) return;
    Haptics.light();
    setIsDownloadingPdf(true);
    try {
      const pdf = await buildRestockPdf();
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
      onShowToast('Could not generate restock list PDF.', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const setOrderQty = (productId: string, nextQty: number) => {
    const clean = Math.max(0, Math.min(99999, Math.round(nextQty)));
    setQtyOverrides((prev) => ({ ...prev, [productId]: clean }));
  };

  return (
    <DrawerOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      side="right"
      id="restock-list-drawer"
      ariaLabelledBy="restock-drawer-title"
      panelClassName="relative z-10 h-full w-full max-w-[600px]"
    >
      <div
        id="restock-printable-sheet"
        className="h-full w-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col text-slate-900 dark:text-slate-100"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="restock-drawer-title"
              className="text-base font-bold font-display text-slate-900 dark:text-slate-100 truncate"
            >
              Supplier Restock List
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {branchName}
              <span aria-hidden="true"> · </span>
              {hasSalesData ? `${velocityWindowDays}-day sales pace` : 'Based on reorder thresholds'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close restock list"
            className="no-print min-w-[44px] min-h-[44px] rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Decision Summary Metrics */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shrink-0 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Items to Order
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalItems}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                {summary.outCount} out · {summary.lowCount} low
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Units
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalUnits.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                {groups.length} {groups.length === 1 ? 'supplier' : 'suppliers'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Est. Restock Cost
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 truncate">
                {canViewCost
                  ? `${currency} ${summary.totalCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                  : '••••'}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                {summary.urgentCount > 0
                  ? `${summary.urgentCount} urgent (≤3d)`
                  : 'No urgent run-outs'}
              </div>
            </div>
          </div>

          {/* Filter Toggle + Global Share Actions */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex bg-slate-200/80 dark:bg-slate-800 rounded-lg p-0.5 text-xs font-semibold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'out', label: 'Out of Stock' },
                  { id: 'low', label: 'Low Stock' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`min-h-[36px] px-2.5 rounded-md transition cursor-pointer whitespace-nowrap ${
                    filterMode === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={groups.length === 0}
                onClick={() =>
                  void handleCopyText(
                    'all-suppliers',
                    formatAllSuppliersRestockText({
                      groups,
                      businessName,
                      branchName,
                      currency,
                      includeCosts: canViewCost,
                      qtyOverrides,
                    }),
                    'all-supplier'
                  )
                }
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'all-suppliers' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{copiedKey === 'all-suppliers' ? 'Copied' : 'Copy All'}</span>
              </button>

              <button
                type="button"
                disabled={groups.length === 0 || isDownloadingPdf}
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
                disabled={groups.length === 0 || isPreparingPdfPrint}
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

        {/* Grouped Supplier Lists */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5">
          {groups.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <AlertTriangle className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Everything looks stocked
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No products match this restock filter in {branchName}.
              </p>
            </div>
          ) : (
            groups.map((group) => {
              const groupMessage = formatSupplierRestockText({
                group,
                businessName,
                branchName,
                currency,
                includeCosts: canViewCost,
                qtyOverrides,
              });
              const whatsappUrl = buildWhatsAppOrderUrl(group.supplierPhone, groupMessage);

              return (
                <section
                  key={group.supplierKey}
                  className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900"
                >
                  {/* Group Header */}
                  <div className="px-3.5 py-3 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {group.supplierName}
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                        <span aria-hidden="true"> · </span>
                        {group.totalUnits} units
                        {canViewCost && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                              {currency} {group.totalEstimatedCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                            </span>
                          </>
                        )}
                        {group.leadTimeDays ? (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{group.leadTimeDays}d lead</span>
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="no-print flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(group.supplierKey, groupMessage, group.supplierName)
                        }
                        className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      >
                        {copiedKey === group.supplierKey ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{copiedKey === group.supplierKey ? 'Copied' : 'Copy'}</span>
                      </button>

                      {whatsappUrl && (
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white inline-flex items-center gap-1 transition whitespace-nowrap"
                          title={`Send order to ${group.supplierName} via WhatsApp`}
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Group Items */}
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {group.items.map((plan) => {
                      const orderQty = qtyOverrides[plan.product.id] ?? plan.suggestedOrderQty;
                      const lineCost = orderQty * Math.max(0, plan.product.buyingPrice || 0);
                      const daysLabel = formatDaysOfStockLabel(plan.daysOfStock, plan.isOutOfStock);

                      return (
                        <div
                          key={plan.product.id}
                          className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {plan.product.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] mt-0.5 tabular-nums">
                              <span
                                className={`font-semibold ${
                                  plan.isOutOfStock
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {plan.isOutOfStock
                                  ? `Out (0/${plan.reorderPoint})`
                                  : `${plan.currentStock}/${plan.reorderPoint} min`}
                              </span>
                              {plan.deficitUnits > 0 && (
                                <>
                                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                                  <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                                    -{plan.deficitUnits} short
                                  </span>
                                </>
                              )}
                              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                              <span className="text-slate-600 dark:text-slate-400">{daysLabel}</span>
                              {canViewCost && (
                                <>
                                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                                  <span className="font-mono text-slate-700 dark:text-slate-300">
                                    {currency} {lineCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                            <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 overflow-hidden">
                              <button
                                type="button"
                                onClick={() => setOrderQty(plan.product.id, orderQty - 1)}
                                className="no-print w-9 h-9 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                                aria-label={`Decrease order quantity for ${plan.product.name}`}
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                value={orderQty}
                                onChange={(e) => {
                                  const next = parseInt(e.target.value, 10);
                                  setOrderQty(plan.product.id, Number.isNaN(next) ? 0 : next);
                                }}
                                aria-label={`Order quantity for ${plan.product.name}`}
                                className="w-12 h-9 bg-transparent text-center font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setOrderQty(plan.product.id, orderQty + 1)}
                                className="no-print w-9 h-9 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                                aria-label={`Increase order quantity for ${plan.product.name}`}
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {canManage && orderQty > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onQuickRestockItem(
                                    plan.product.id,
                                    plan.currentStock,
                                    orderQty,
                                    plan.product.name
                                  )
                                }
                                className="no-print min-h-[36px] px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                                title={`Receive +${orderQty} units into ${branchName}`}
                              >
                                <PackagePlus className="w-3.5 h-3.5 shrink-0" />
                                <span>Receive</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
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
