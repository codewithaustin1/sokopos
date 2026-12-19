import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Trash2, X, Check } from 'lucide-react';
import { CartItem } from '../../types';
import { ModalOverlay } from '../common/MotionPrimitives';
import { Haptics } from '../../utils/haptics';
import { getItemDiscountedUnitPrice } from '../../utils/discountUtils';

interface QuantityEditorPopoverProps {
  item: CartItem | null;
  currency: string;
  maxStock: number;
  onClose: () => void;
  onApplyQuantity: (productId: string, quantity: number) => void;
  onRequestVoid: (item: CartItem) => void;
}

const EXACT_QTY_PRESETS = [1, 2, 5, 10, 12, 24] as const;
const BULK_ADD_PRESETS = [2, 5, 10, 12, 24] as const;

export const QuantityEditorPopover: React.FC<QuantityEditorPopoverProps> = ({
  item,
  currency,
  maxStock,
  onClose,
  onApplyQuantity,
  onRequestVoid,
}) => {
  const [draftQty, setDraftQty] = useState<string>('1');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!item) return;
    setDraftQty(String(item.quantity));
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [item]);

  if (!item) return null;

  const parsed = Number.parseInt(draftQty, 10);
  const numericQty = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
  const hasStockCap = maxStock > 0;
  const isOverStock = hasStockCap && numericQty > maxStock;
  const effectiveQty = hasStockCap ? Math.min(numericQty, maxStock) : numericQty;
  const discountedUnitPrice = getItemDiscountedUnitPrice(item);
  const previewTotal = discountedUnitPrice * effectiveQty;

  const handleStep = (delta: number) => {
    Haptics.light();
    const next = Math.max(0, numericQty + delta);
    const bounded = hasStockCap ? Math.min(next, maxStock) : next;
    setDraftQty(String(bounded));
  };

  const handleSetExact = (preset: number) => {
    Haptics.light();
    const bounded = hasStockCap ? Math.min(preset, maxStock) : preset;
    setDraftQty(String(bounded));
  };

  const handleAddBulk = (increment: number) => {
    Haptics.light();
    const next = numericQty + increment;
    const bounded = hasStockCap ? Math.min(next, maxStock) : next;
    setDraftQty(String(bounded));
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (numericQty <= 0) {
      Haptics.warning();
      onClose();
      onRequestVoid(item);
      return;
    }
    Haptics.light();
    onApplyQuantity(item.productId, effectiveQty);
    onClose();
  };

  return (
    <ModalOverlay
      isOpen={Boolean(item)}
      onBackdropClick={onClose}
      containerClassName="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      backdropClassName="bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full sm:max-w-sm"
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qty-editor-title"
        className="w-full bg-white dark:bg-slate-900 border-t sm:border border-slate-300 dark:border-slate-700 rounded-t-2xl sm:rounded-2xl shadow-xl p-4 sm:p-5 space-y-4 text-slate-900 dark:text-slate-100"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto -mt-1" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3
              id="qty-editor-title"
              className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate"
            >
              {item.productName}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              {currency} {discountedUnitPrice.toFixed(2)} each
              <span aria-hidden="true"> · </span>
              <span>
                {hasStockCap ? `Max ${maxStock} in stock` : 'Out of stock'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quantity editor"
            className="min-w-[40px] min-h-[40px] -mr-1 -mt-1 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Exact Count Stepper Input */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleStep(-1)}
            aria-label="Decrease count"
            className="w-12 h-12 shrink-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-900 dark:text-slate-100 transition cursor-pointer touch-manipulation"
          >
            <Minus className="w-5 h-5" />
          </button>

          <input
            ref={inputRef}
            type="number"
            inputMode="numeric"
            min={0}
            max={hasStockCap ? maxStock : undefined}
            value={draftQty}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') {
                setDraftQty('');
                return;
              }
              const cleaned = raw.replace(/[^\d]/g, '');
              setDraftQty(cleaned);
            }}
            aria-label="Exact quantity"
            className="flex-1 min-w-0 h-12 px-3 rounded-xl border-2 border-[#1d4ed8] dark:border-blue-500 bg-white dark:bg-slate-950 text-center text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-200 dark:focus:ring-blue-900/50"
          />

          <button
            type="button"
            onClick={() => handleStep(1)}
            disabled={hasStockCap && numericQty >= maxStock}
            aria-label="Increase count"
            className="w-12 h-12 shrink-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-slate-900 dark:text-slate-100 transition cursor-pointer touch-manipulation"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {/* Exact Count Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            <span>Set exact count</span>
            <span className="font-mono tabular-nums">Was {item.quantity}</span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {EXACT_QTY_PRESETS.map((preset) => {
              const disabled = hasStockCap && preset > maxStock;
              const active = numericQty === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleSetExact(preset)}
                  className={`min-h-[40px] rounded-lg font-mono text-xs font-bold tabular-nums transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed touch-manipulation ${
                    active
                      ? 'bg-[#1d4ed8] text-white border border-[#1d4ed8]'
                      : 'bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:border-[#1d4ed8] dark:hover:border-blue-500'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Bulk Multipliers */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            Add bulk pack
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {BULK_ADD_PRESETS.map((inc) => {
              const disabled = hasStockCap && numericQty >= maxStock;
              return (
                <button
                  key={inc}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleAddBulk(inc)}
                  className="min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-[#1d4ed8] dark:hover:border-blue-500 hover:text-[#1d4ed8] dark:hover:text-blue-400 disabled:opacity-35 disabled:cursor-not-allowed font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100 transition cursor-pointer touch-manipulation"
                >
                  +{inc}
                </button>
              );
            })}
          </div>
        </div>

        {isOverStock && (
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
            Only {maxStock} units available — quantity will cap at {maxStock}.
          </p>
        )}

        {/* Preview + Actions */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Line total
            </div>
            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {currency} {previewTotal.toFixed(2)}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>

            {numericQty <= 0 ? (
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Void Line</span>
              </button>
            ) : (
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Apply ({effectiveQty})</span>
              </button>
            )}
          </div>
        </div>
      </form>
    </ModalOverlay>
  );
};
