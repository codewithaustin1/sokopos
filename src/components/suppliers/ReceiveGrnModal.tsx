import React, { useState, useEffect, useMemo, useId } from 'react';
import {
  X,
  Truck,
  CheckCircle2,
  Loader2,
  TrendingUp,
  TrendingDown,
  AlertCircle,
} from 'lucide-react';
import { PurchaseOrder } from '../../types';
import { usePos } from '../../context/PosContext';
import { roundCurrency2 } from '../../utils/etimsFiscalMapper';
import { ModalOverlay } from '../common/MotionPrimitives';

interface ReceiveGrnModalProps {
  isOpen: boolean;
  onClose: () => void;
  purchaseOrder: PurchaseOrder | null;
}

interface GrnDraftLine {
  productId: string;
  productName: string;
  sku: string;
  orderedQty: number;
  prevReceivedQty: number;
  remainingQty: number;
  receiveNowQty: number;
  unitCost: number;
}

function previewWeightedCost(params: {
  totalExistingStock: number;
  previousBuyingPrice: number;
  receivedQty: number;
  grnUnitCost: number;
}): number {
  const existingQty = Math.max(0, params.totalExistingStock);
  const prevCost = Math.max(0, params.previousBuyingPrice);
  const recvQty = Math.max(0, params.receivedQty);
  const unitCost = Math.max(0, params.grnUnitCost);
  if (recvQty <= 0) return roundCurrency2(prevCost);
  if (existingQty <= 0) return roundCurrency2(unitCost);
  return roundCurrency2((existingQty * prevCost + recvQty * unitCost) / (existingQty + recvQty));
}

export const ReceiveGrnModal: React.FC<ReceiveGrnModalProps> = ({
  isOpen,
  onClose,
  purchaseOrder,
}) => {
  const { products, currentBusiness, currentLocation, receiveGrnForPo, showToast } = usePos();
  const titleId = useId();
  const currency = currentBusiness?.currency || currentLocation?.currency || 'KES';

  const [lines, setLines] = useState<GrnDraftLine[]>([]);
  const [supplierInvoiceRef, setSupplierInvoiceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [allowOverReceive, setAllowOverReceive] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !purchaseOrder) return;
    setLines(
      (purchaseOrder.items || []).map((item) => {
        const remaining = Math.max(
          0,
          Math.round((Number(item.orderedQty || 0) - Number(item.receivedQty || 0)) * 1000) / 1000
        );
        return {
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          orderedQty: Number(item.orderedQty || 0),
          prevReceivedQty: Number(item.receivedQty || 0),
          remainingQty: remaining,
          receiveNowQty: remaining,
          unitCost: Number(item.unitCost || 0),
        };
      })
    );
    setSupplierInvoiceRef('');
    setNotes('');
    setAllowOverReceive(false);
    setIsSubmitting(false);
  }, [isOpen, purchaseOrder]);

  const productById = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const totals = useMemo(() => {
    let receiveUnits = 0;
    let receiveValue = 0;
    let activeLinesCount = 0;
    lines.forEach((l) => {
      if (l.receiveNowQty > 0) {
        activeLinesCount += 1;
        receiveUnits += l.receiveNowQty;
        receiveValue = roundCurrency2(receiveValue + l.receiveNowQty * l.unitCost);
      }
    });
    const willCompleteAll = lines.every(
      (l) => l.prevReceivedQty + l.receiveNowQty >= l.orderedQty - 0.0001
    );
    return {
      receiveUnits: Math.round(receiveUnits * 1000) / 1000,
      receiveValue,
      activeLinesCount,
      willCompleteAll,
    };
  }, [lines]);

  if (!purchaseOrder) return null;

  const handleUpdateLine = (productId: string, patch: Partial<GrnDraftLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.productId !== productId) return l;
        return { ...l, ...patch };
      })
    );
  };

  const handleSubmit = async () => {
    const itemsToReceive = lines
      .filter((l) => Number(l.receiveNowQty) > 0)
      .map((l) => ({
        productId: l.productId,
        receivedQty: Number(l.receiveNowQty),
        unitCost: Number(l.unitCost),
      }));

    if (itemsToReceive.length === 0) {
      showToast('Specify at least one line with Received Now > 0.', 'warning');
      return;
    }

    if (!allowOverReceive) {
      const overLine = lines.find((l) => l.receiveNowQty > l.remainingQty + 0.0001);
      if (overLine) {
        showToast(
          `Receive Now (${overLine.receiveNowQty}) exceeds remaining balance (${overLine.remainingQty}) for ${overLine.productName}. Enable Over-Receive or lower quantity.`,
          'warning'
        );
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const res = await receiveGrnForPo({
        purchaseOrderId: purchaseOrder.id,
        locationId: purchaseOrder.locationId,
        supplierInvoiceRef: supplierInvoiceRef.trim() || undefined,
        notes: notes.trim() || undefined,
        allowOverReceive,
        items: itemsToReceive,
      });
      if (res.ok) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={() => !isSubmitting && onClose()}
      id="receive-grn-modal"
      ariaLabelledBy={titleId}
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-emerald-600 flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id={titleId} className="font-bold text-base sm:text-lg truncate">
                Receive Goods (GRN) — PO #{purchaseOrder.poNumber}
              </h3>
              <p className="text-xs text-slate-300 truncate">
                {purchaseOrder.supplierName} · Branch: {purchaseOrder.locationName}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Supplier Delivery Note / Invoice Ref
              </label>
              <input
                type="text"
                value={supplierInvoiceRef}
                onChange={(e) => setSupplierInvoiceRef(e.target.value)}
                placeholder="e.g. INV-88412"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Receiving Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Condition / partial shipment note"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-end">
              <label className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span>Allow Over-Receipt</span>
                <input
                  type="checkbox"
                  checked={allowOverReceive}
                  onChange={(e) => setAllowOverReceive(e.target.checked)}
                  className="w-4 h-4 accent-blue-600 rounded"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 rounded-lg px-3 py-2">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                Weighted-average COGS updates automatically per GRN using{' '}
                <span className="font-mono">(Existing Stock × Old Cost + Received × New Cost) ÷ Total Stock</span>.
              </span>
            </span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => prev.map((l) => ({ ...l, receiveNowQty: 0 })))
              }
              className="text-blue-700 dark:text-blue-400 font-semibold hover:underline shrink-0 cursor-pointer"
            >
              Clear Qty
            </button>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                    <th className="py-2.5 px-3 font-semibold">Item</th>
                    <th className="py-2.5 px-2 font-semibold text-right">Ordered / Prev</th>
                    <th className="py-2.5 px-2 font-semibold text-right">Remaining</th>
                    <th className="py-2.5 px-2 font-semibold w-28">Receive Now</th>
                    <th className="py-2.5 px-2 font-semibold w-28">Actual Cost</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Weighted COGS Impact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((line) => {
                    const liveProd = productById.get(line.productId);
                    const totalExistingStock = liveProd
                      ? Object.values(liveProd.stockByLocation || {}).reduce(
                          (s, v) => s + Math.max(0, Number(v) || 0),
                          0
                        )
                      : 0;
                    const oldBuyingPrice = Number(liveProd?.buyingPrice ?? line.unitCost ?? 0);
                    const nextWeightedCost = previewWeightedCost({
                      totalExistingStock,
                      previousBuyingPrice: oldBuyingPrice,
                      receivedQty: line.receiveNowQty,
                      grnUnitCost: line.unitCost,
                    });
                    const costDelta = roundCurrency2(nextWeightedCost - oldBuyingPrice);

                    return (
                      <tr key={line.productId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900 dark:text-white text-xs sm:text-sm">
                            {line.productName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {line.sku} · On hand all branches: {totalExistingStock}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {line.orderedQty} / {line.prevReceivedQty}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                          {line.remainingQty}
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={line.receiveNowQty}
                            onChange={(e) =>
                              handleUpdateLine(line.productId, {
                                receiveNowQty: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            aria-label={`Receive quantity for ${line.productName}`}
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-white"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={line.unitCost}
                            onChange={(e) =>
                              handleUpdateLine(line.productId, {
                                unitCost: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            aria-label={`Actual unit cost for ${line.productName}`}
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-white"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {oldBuyingPrice.toFixed(2)} → {nextWeightedCost.toFixed(2)}
                          </div>
                          {Math.abs(costDelta) >= 0.01 && line.receiveNowQty > 0 && (
                            <div
                              className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
                                costDelta > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {costDelta > 0 ? (
                                <TrendingUp className="w-3 h-3" />
                              ) : (
                                <TrendingDown className="w-3 h-3" />
                              )}
                              <span>
                                {costDelta > 0 ? '+' : ''}
                                {costDelta.toFixed(2)}
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <span className="text-slate-500">Receiving Now: </span>
              <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {totals.receiveUnits} units ({totals.activeLinesCount} SKUs)
              </span>
            </div>
            <div>
              <span className="text-slate-500">GRN Value: </span>
              <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                {currency} {totals.receiveValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {totals.willCompleteAll ? 'Result: PO Fully Received' : 'Result: Partial Receipt'}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting || totals.activeLinesCount === 0}
              onClick={handleSubmit}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>Post GRN &amp; Update Stock</span>
            </button>
          </div>
        </div>
      </div>
    </ModalOverlay>
  );
};
