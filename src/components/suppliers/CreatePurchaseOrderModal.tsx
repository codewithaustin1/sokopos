import React, { useState, useMemo, useEffect, useId } from 'react';
import {
  X,
  Plus,
  Trash2,
  Search,
  Sparkles,
  FileText,
  Send,
  Loader2,
  PackageCheck,
} from 'lucide-react';
import { PurchaseOrder, PurchaseOrderLineItem, Product } from '../../types';
import { usePos } from '../../context/PosContext';
import { roundCurrency2 } from '../../utils/etimsFiscalMapper';
import { ModalOverlay } from '../common/MotionPrimitives';

interface CreatePurchaseOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSupplierId?: string;
  poToEdit?: PurchaseOrder | null;
}

export const CreatePurchaseOrderModal: React.FC<CreatePurchaseOrderModalProps> = ({
  isOpen,
  onClose,
  initialSupplierId,
  poToEdit,
}) => {
  const {
    suppliers,
    locations,
    currentLocation,
    currentBusiness,
    products,
    savePurchaseOrder,
    showToast,
  } = usePos();

  const titleId = useId();
  const currency = currentBusiness?.currency || currentLocation?.currency || 'KES';

  const [supplierId, setSupplierId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<PurchaseOrderLineItem[]>([]);
  const [skuSearch, setSkuSearch] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (poToEdit) {
      setSupplierId(poToEdit.supplierId);
      setLocationId(poToEdit.locationId);
      setExpectedDeliveryDate(poToEdit.expectedDeliveryDate || '');
      setNotes(poToEdit.notes || '');
      setItems(poToEdit.items.map((it) => ({ ...it })));
    } else {
      const defaultSup =
        initialSupplierId ||
        suppliers.find((s) => s.status === 'active')?.id ||
        suppliers[0]?.id ||
        '';
      setSupplierId(defaultSup);
      setLocationId(currentLocation?.id || locations[0]?.id || '');
      setExpectedDeliveryDate('');
      setNotes('');
      setItems([]);
    }
    setSkuSearch('');
    setIsSubmitting(false);
  }, [isOpen, poToEdit, initialSupplierId, suppliers, currentLocation?.id, locations]);

  const activeCatalog = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    const eligible = products.filter((p) => !p.isDeleted);
    if (!q) {
      // Prioritize items linked to the chosen supplier
      const linked = eligible.filter((p) => supplierId && p.supplierId === supplierId);
      return (linked.length > 0 ? linked : eligible).slice(0, 18);
    }
    return eligible
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q))
      )
      .slice(0, 20);
  }, [products, skuSearch, supplierId]);

  const addProductLine = (prod: Product, suggestedQty = 10) => {
    setItems((prev) => {
      const existingIdx = prev.findIndex((l) => l.productId === prod.id);
      if (existingIdx >= 0) {
        return prev.map((l, idx) =>
          idx === existingIdx
            ? {
                ...l,
                orderedQty: l.orderedQty + 1,
                lineTotal: roundCurrency2((l.orderedQty + 1) * l.unitCost),
              }
            : l
        );
      }
      const unitCost = roundCurrency2(Number(prod.buyingPrice || 0));
      const qty = Math.max(1, suggestedQty);
      const taxRate = Number(prod.taxRate || 0);
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          barcode: prod.barcode,
          orderedQty: qty,
          receivedQty: 0,
          unitCost,
          lineTotal: roundCurrency2(qty * unitCost),
          taxRate,
        },
      ];
    });
  };

  const handleLoadLowStock = () => {
    const targetLoc = locationId || currentLocation?.id || '';
    const supplierLinkedLow = products.filter((p) => {
      if (p.isDeleted) return false;
      if (supplierId && p.supplierId !== supplierId) return false;
      const stock = Number(p.stockByLocation?.[targetLoc] ?? 0);
      return stock <= Number(p.reorderPoint ?? 5);
    });

    const candidates =
      supplierLinkedLow.length > 0
        ? supplierLinkedLow
        : products.filter((p) => {
            if (p.isDeleted) return false;
            const stock = Number(p.stockByLocation?.[targetLoc] ?? 0);
            return stock <= Number(p.reorderPoint ?? 5);
          });

    if (candidates.length === 0) {
      showToast('No low-stock items found for the selected branch/supplier.', 'info');
      return;
    }

    let added = 0;
    setItems((prev) => {
      const map = new Map<string, PurchaseOrderLineItem>();
      prev.forEach((l) => map.set(l.productId, l));
      candidates.slice(0, 40).forEach((p) => {
        if (!map.has(p.id)) {
          const currentStock = Number(p.stockByLocation?.[targetLoc] ?? 0);
          const targetQty = Math.max(5, Math.ceil(Number(p.reorderPoint || 10) * 2 - currentStock));
          const unitCost = roundCurrency2(Number(p.buyingPrice || 0));
          map.set(p.id, {
            productId: p.id,
            productName: p.name,
            sku: p.sku,
            barcode: p.barcode,
            orderedQty: targetQty,
            receivedQty: 0,
            unitCost,
            lineTotal: roundCurrency2(targetQty * unitCost),
            taxRate: Number(p.taxRate || 0),
          });
          added += 1;
        }
      });
      return Array.from(map.values());
    });
    showToast(
      added > 0
        ? `Added ${added} low-stock SKU${added === 1 ? '' : 's'} to Purchase Order`
        : 'All matching low-stock items are already listed.',
      added > 0 ? 'success' : 'info'
    );
  };

  const updateLine = (productId: string, patch: Partial<PurchaseOrderLineItem>) => {
    setItems((prev) =>
      prev.map((l) => {
        if (l.productId !== productId) return l;
        const nextQty =
          patch.orderedQty !== undefined ? Math.max(0.01, Number(patch.orderedQty) || 0) : l.orderedQty;
        const nextCost =
          patch.unitCost !== undefined ? Math.max(0, Number(patch.unitCost) || 0) : l.unitCost;
        return {
          ...l,
          ...patch,
          orderedQty: nextQty,
          unitCost: nextCost,
          lineTotal: roundCurrency2(nextQty * nextCost),
        };
      })
    );
  };

  const removeLine = (productId: string) => {
    setItems((prev) => prev.filter((l) => l.productId !== productId));
  };

  const totals = useMemo(() => {
    const subtotal = roundCurrency2(items.reduce((s, i) => s + Number(i.lineTotal || 0), 0));
    const taxTotal = roundCurrency2(
      items.reduce((s, i) => s + Number(i.lineTotal || 0) * Number(i.taxRate || 0), 0)
    );
    const totalUnits = items.reduce((s, i) => s + Number(i.orderedQty || 0), 0);
    return {
      subtotal,
      taxTotal,
      totalAmount: roundCurrency2(subtotal + taxTotal),
      totalUnits,
    };
  }, [items]);

  const handleSubmit = async (status: 'draft' | 'sent') => {
    if (!supplierId) {
      showToast('Select a supplier before saving this Purchase Order.', 'warning');
      return;
    }
    if (items.length === 0) {
      showToast('Add at least one catalog item to this Purchase Order.', 'warning');
      return;
    }
    setIsSubmitting(true);
    try {
      await savePurchaseOrder({
        id: poToEdit?.id,
        supplierId,
        locationId: locationId || currentLocation.id,
        status,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        notes: notes || undefined,
        items,
      });
      onClose();
    } catch (err: any) {
      showToast(err?.message || 'Could not save Purchase Order.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={() => !isSubmitting && onClose()}
      id="create-purchase-order-modal"
      ariaLabelledBy={titleId}
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id={titleId} className="font-bold text-base sm:text-lg truncate">
                {poToEdit ? `Edit Purchase Order #${poToEdit.poNumber}` : 'Create Purchase Order'}
              </h3>
              <p className="text-xs text-slate-300 truncate">
                Specify vendor, receiving branch, quantities, and expected unit cost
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
          {/* Header fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Supplier *
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Select supplier...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Receiving Branch *
              </label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Expected Delivery
              </label>
              <input
                type="date"
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Order Reference / Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Monthly restock"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Product Picker & Low-Stock Autofill */}
          <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                  placeholder="Search catalog by product name, SKU, or barcode to add..."
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <button
                type="button"
                onClick={handleLoadLowStock}
                className="min-h-[42px] px-3.5 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Auto-Load Low-Stock SKUs</span>
              </button>
            </div>

            {activeCatalog.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pt-1">
                {activeCatalog.map((prod) => {
                  const alreadyAdded = items.some((i) => i.productId === prod.id);
                  const branchStock = Number(prod.stockByLocation?.[locationId || currentLocation.id] ?? 0);
                  return (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => addProductLine(prod, 10)}
                      className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition ${
                        alreadyAdded
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="truncate max-w-[160px]">{prod.name}</span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        ({branchStock} in stock)
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Line Items */}
          {items.length === 0 ? (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center">
              <PackageCheck className="w-8 h-8 text-slate-400 mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No items added to this Purchase Order yet
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Click any product chip above, search by barcode/SKU, or use Auto-Load Low-Stock SKUs.
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-3 font-semibold">Item / SKU</th>
                      <th className="py-2.5 px-2 font-semibold w-28">Order Qty</th>
                      <th className="py-2.5 px-2 font-semibold w-32">Unit Cost ({currency})</th>
                      <th className="py-2.5 px-3 font-semibold text-right w-32">Line Total</th>
                      <th className="py-2.5 px-2 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((line) => (
                      <tr key={line.productId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900 dark:text-white text-xs sm:text-sm">
                            {line.productName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {line.sku}
                            {line.barcode ? ` · ${line.barcode}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            value={line.orderedQty}
                            onChange={(e) =>
                              updateLine(line.productId, { orderedQty: Number(e.target.value) })
                            }
                            aria-label={`Quantity for ${line.productName}`}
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
                              updateLine(line.productId, { unitCost: Number(e.target.value) })
                            }
                            aria-label={`Unit cost for ${line.productName}`}
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-white"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {currency} {line.lineTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => removeLine(line.productId)}
                            aria-label={`Remove ${line.productName}`}
                            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <span className="text-slate-500">Total Units: </span>
              <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {totals.totalUnits}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Order Value: </span>
              <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                {currency} {totals.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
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
              disabled={isSubmitting || items.length === 0}
              onClick={() => handleSubmit('draft')}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <span>Save Draft</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting || items.length === 0}
              onClick={() => handleSubmit('sent')}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>Save &amp; Issue Order</span>
            </button>
          </div>
        </div>
      </div>
    </ModalOverlay>
  );
};
