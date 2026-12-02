import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  X,
  Check,
  SlidersHorizontal,
  DollarSign,
  Receipt,
  Package,
  Tag,
  Truck,
  AlertTriangle,
  Building2,
} from 'lucide-react';
import { KraTaxTypeCode, Product } from '../../types';
import { usePos } from '../../context/PosContext';
import {
  getExpectedTaxRateForCode,
  resolveKraTaxTypeCode,
} from '../../utils/etimsFiscalMapper';
import { resolveDynamicTaxRate } from '../../utils/taxResolver';
import { ModalOverlay } from '../common/MotionPrimitives';

export type BulkActionMode =
  | 'all'
  | 'pricing'
  | 'tax'
  | 'stock'
  | 'category'
  | 'supplier'
  | 'price';

type NumericAdjustOp = 'pct_inc' | 'pct_dec' | 'flat_inc' | 'flat_dec' | 'set_exact';
type StockAdjustOp = 'set' | 'add' | 'subtract';

interface BulkInventoryActionModalProps {
  isOpen: boolean;
  mode: BulkActionMode | null;
  selectedProducts: Product[];
  onClose: () => void;
  onComplete: () => void;
}

function applyNumericAdjustment(
  base: number,
  op: NumericAdjustOp,
  amount: number,
  roundToInt: boolean
): number {
  let next = base;
  if (op === 'pct_inc') next = base * (1 + amount / 100);
  else if (op === 'pct_dec') next = base * (1 - amount / 100);
  else if (op === 'flat_inc') next = base + amount;
  else if (op === 'flat_dec') next = base - amount;
  else if (op === 'set_exact') next = amount;

  const clamped = Math.max(0, Number.isFinite(next) ? next : base);
  return roundToInt ? Math.round(clamped) : Number(clamped.toFixed(2));
}

const KRA_TAX_OPTIONS: Array<{ value: 'AUTO' | KraTaxTypeCode; label: string; rateHint: string }> = [
  { value: 'AUTO', label: 'Auto (Store Tax Rules)', rateHint: 'Dynamic' },
  { value: 'B', label: 'B · Standard VAT', rateHint: '16%' },
  { value: 'E', label: 'E · Special / Concession VAT', rateHint: '8%' },
  { value: 'C', label: 'C · Zero-Rated', rateHint: '0%' },
  { value: 'A', label: 'A · Tax Exempt', rateHint: '0%' },
  { value: 'D', label: 'D · Non-VAT', rateHint: '0%' },
];

export const BulkInventoryActionModal: React.FC<BulkInventoryActionModalProps> = ({
  isOpen,
  mode,
  selectedProducts,
  onClose,
  onComplete,
}) => {
  const {
    categories,
    suppliers,
    locations,
    currentLocation,
    currentBusiness,
    bulkUpdateProducts,
    can,
  } = usePos();

  const canViewCost = can('viewCostPrice');
  const titleId = useId();
  const lastProductsRef = useRef<Product[]>(selectedProducts);
  if (selectedProducts.length > 0) {
    lastProductsRef.current = selectedProducts;
  }
  const activeProducts = selectedProducts.length > 0 ? selectedProducts : lastProductsRef.current;

  // Independent field-group enable toggles
  const [enableSellingPrice, setEnableSellingPrice] = useState(false);
  const [enableBuyingPrice, setEnableBuyingPrice] = useState(false);
  const [enableTax, setEnableTax] = useState(false);
  const [enableStock, setEnableStock] = useState(false);
  const [enableReorderPoint, setEnableReorderPoint] = useState(false);
  const [enableCategory, setEnableCategory] = useState(false);
  const [enableSupplier, setEnableSupplier] = useState(false);

  // Selling price state
  const [priceOp, setPriceOp] = useState<NumericAdjustOp>('pct_inc');
  const [priceAmount, setPriceAmount] = useState('10');
  const [roundPriceInt, setRoundPriceInt] = useState(false);

  // Buying price (cost) state
  const [costOp, setCostOp] = useState<NumericAdjustOp>('pct_inc');
  const [costAmount, setCostAmount] = useState('5');
  const [roundCostInt, setRoundCostInt] = useState(false);

  // KRA tax state
  const [taxChoice, setTaxChoice] = useState<'AUTO' | KraTaxTypeCode>('B');

  // Branch stock state
  const [targetLocationId, setTargetLocationId] = useState<string>(currentLocation.id);
  const [stockOp, setStockOp] = useState<StockAdjustOp>('add');
  const [stockQtyInput, setStockQtyInput] = useState('10');
  const [stockReason, setStockReason] = useState('Bulk stock adjustment');

  // Reorder point state
  const [reorderInput, setReorderInput] = useState('5');

  // Category & Supplier state
  const [categoryValue, setCategoryValue] = useState(
    categories.find((c) => c !== 'All' && c !== 'All Items') || 'All'
  );
  const [customCategory, setCustomCategory] = useState('');
  const [supplierValue, setSupplierValue] = useState('');

  // Reset toggles & defaults cleanly whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setEnableSellingPrice(mode === 'pricing' || mode === 'price');
    setEnableBuyingPrice(false);
    setEnableTax(mode === 'tax');
    setEnableStock(mode === 'stock');
    setEnableReorderPoint(false);
    setEnableCategory(mode === 'category');
    setEnableSupplier(mode === 'supplier');

    setPriceOp('pct_inc');
    setPriceAmount('10');
    setRoundPriceInt(false);

    setCostOp('pct_inc');
    setCostAmount('5');
    setRoundCostInt(false);

    setTaxChoice('B');
    setTargetLocationId(currentLocation.id);
    setStockOp('add');
    setStockQtyInput('10');
    setStockReason('Bulk stock adjustment');
    setReorderInput('5');
    setCategoryValue(categories.find((c) => c !== 'All' && c !== 'All Items') || 'All');
    setCustomCategory('');
    setSupplierValue('');
  }, [isOpen, mode, currentLocation.id, categories]);

  // Escape key dismissal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const activeFieldCount = [
    enableSellingPrice,
    canViewCost && enableBuyingPrice,
    enableTax,
    enableStock,
    enableReorderPoint,
    enableCategory,
    enableSupplier,
  ].filter(Boolean).length;

  // Input validation
  const validationErrors = useMemo(() => {
    const errors: string[] = [];
    if (enableSellingPrice) {
      const val = Number(priceAmount);
      if (priceAmount.trim() === '' || !Number.isFinite(val) || val < 0) {
        errors.push('Selling price adjustment must be 0 or greater.');
      }
    }
    if (canViewCost && enableBuyingPrice) {
      const val = Number(costAmount);
      if (costAmount.trim() === '' || !Number.isFinite(val) || val < 0) {
        errors.push('Buying cost adjustment must be 0 or greater.');
      }
    }
    if (enableStock) {
      const trimmed = stockQtyInput.trim();
      const val = Number(trimmed);
      if (!trimmed || !/^\d+$/.test(trimmed) || !Number.isFinite(val) || val < 0) {
        errors.push('Stock quantity must be a whole number (0 or greater).');
      }
    }
    if (enableReorderPoint) {
      const trimmed = reorderInput.trim();
      const val = Number(trimmed);
      if (!trimmed || !/^\d+$/.test(trimmed) || !Number.isFinite(val) || val < 0) {
        errors.push('Reorder point must be a whole number (0 or greater).');
      }
    }
    return errors;
  }, [
    enableSellingPrice,
    priceAmount,
    canViewCost,
    enableBuyingPrice,
    costAmount,
    enableStock,
    stockQtyInput,
    enableReorderPoint,
    reorderInput,
  ]);

  const previewBranch = useMemo(() => {
    if (targetLocationId === 'ALL_BRANCHES') return currentLocation;
    return locations.find((l) => l.id === targetLocationId) || currentLocation;
  }, [targetLocationId, locations, currentLocation]);

  const targetLocations = useMemo(() => {
    if (targetLocationId === 'ALL_BRANCHES') {
      return locations.length > 0 ? locations : [currentLocation];
    }
    const found = locations.find((l) => l.id === targetLocationId);
    return found ? [found] : [currentLocation];
  }, [targetLocationId, locations, currentLocation]);

  // Real-time projected diff & mutation builder
  const projectedRows = useMemo(() => {
    const sellingNum = Math.max(0, Number(priceAmount) || 0);
    const costNum = Math.max(0, Number(costAmount) || 0);
    const stockNum = Math.max(0, parseInt(stockQtyInput, 10) || 0);
    const reorderNum = Math.max(0, parseInt(reorderInput, 10) || 0);
    const nextCategoryValue = customCategory.trim() || categoryValue || 'All';
    const chosenSupplier = suppliers.find((s) => s.id === supplierValue) || null;

    return activeProducts.map((p) => {
      const updates: Partial<Product> = {};

      const oldSelling = p.sellingPrice;
      const nextSelling = enableSellingPrice
        ? applyNumericAdjustment(oldSelling, priceOp, sellingNum, roundPriceInt)
        : oldSelling;
      if (enableSellingPrice) {
        updates.sellingPrice = nextSelling;
      }

      const oldBuying = p.buyingPrice;
      const nextBuying =
        canViewCost && enableBuyingPrice
          ? applyNumericAdjustment(oldBuying, costOp, costNum, roundCostInt)
          : oldBuying;
      if (canViewCost && enableBuyingPrice) {
        updates.buyingPrice = nextBuying;
      }

      const nextCategory = enableCategory ? nextCategoryValue : p.category;
      if (enableCategory) {
        updates.category = nextCategoryValue;
      }

      if (enableSupplier) {
        updates.supplierId = chosenSupplier ? chosenSupplier.id : null;
        updates.supplierName = chosenSupplier ? chosenSupplier.name : null;
      }

      // Tax resolution before & after
      const prevTaxResolved = resolveDynamicTaxRate(
        { category: p.category, taxRate: p.taxRate, id: p.id },
        currentLocation.id,
        currentBusiness?.taxSettings
      );
      const oldTaxCode = resolveKraTaxTypeCode({
        taxRate: prevTaxResolved.rate,
        ruleCode: prevTaxResolved.code,
        ruleName: prevTaxResolved.ruleName,
        explicitTaxTypeCode: p.taxTypeCode,
      });
      const oldTaxRate =
        p.taxTypeCode !== undefined
          ? getExpectedTaxRateForCode(p.taxTypeCode) ?? prevTaxResolved.rate
          : prevTaxResolved.rate;

      let nextTaxCodeDisplay: string = oldTaxCode;
      let nextTaxRate: number = oldTaxRate;
      if (enableTax) {
        if (taxChoice === 'AUTO') {
          const autoResolved = resolveDynamicTaxRate(
            { category: nextCategory, taxRate: undefined, id: p.id },
            currentLocation.id,
            currentBusiness?.taxSettings
          );
          const autoCode = resolveKraTaxTypeCode({
            taxRate: autoResolved.rate,
            ruleCode: autoResolved.code,
            ruleName: autoResolved.ruleName,
          });
          updates.taxTypeCode = undefined;
          updates.taxRate = autoResolved.rate;
          nextTaxCodeDisplay = `Auto (${autoCode})`;
          nextTaxRate = autoResolved.rate;
        } else {
          const expectedRate = getExpectedTaxRateForCode(taxChoice) ?? 0.16;
          updates.taxTypeCode = taxChoice;
          updates.taxRate = expectedRate;
          nextTaxCodeDisplay = taxChoice;
          nextTaxRate = expectedRate;
        }
      }

      // Branch stock calculation
      const oldPreviewStock = p.stockByLocation?.[previewBranch.id] ?? 0;
      let nextPreviewStock = oldPreviewStock;
      if (enableStock) {
        const branchPatch: Record<string, number> = {};
        targetLocations.forEach((loc) => {
          const currentQty = p.stockByLocation?.[loc.id] ?? 0;
          let computedQty = currentQty;
          if (stockOp === 'set') computedQty = stockNum;
          else if (stockOp === 'add') computedQty = currentQty + stockNum;
          else if (stockOp === 'subtract') computedQty = Math.max(0, currentQty - stockNum);
          branchPatch[loc.id] = Math.max(0, computedQty);
        });
        updates.stockByLocation = branchPatch;
        nextPreviewStock = branchPatch[previewBranch.id] ?? oldPreviewStock;
      }

      const oldReorder = p.reorderPoint;
      const nextReorder = enableReorderPoint ? reorderNum : oldReorder;
      if (enableReorderPoint) {
        updates.reorderPoint = nextReorder;
      }

      return {
        product: p,
        updates,
        oldSelling,
        nextSelling,
        oldBuying,
        nextBuying,
        oldTaxCode,
        oldTaxRate,
        nextTaxCodeDisplay,
        nextTaxRate,
        oldPreviewStock,
        nextPreviewStock,
        oldReorder,
        nextReorder,
        oldCategory: p.category,
        nextCategory,
        oldSupplier: p.supplierName || 'Unlinked',
        nextSupplier: enableSupplier
          ? chosenSupplier?.name || 'Unlinked'
          : p.supplierName || 'Unlinked',
        belowCostWarning: nextSelling < nextBuying && (enableSellingPrice || enableBuyingPrice),
        zeroStockWarning: enableStock && nextPreviewStock === 0,
      };
    });
  }, [
    activeProducts,
    enableSellingPrice,
    priceOp,
    priceAmount,
    roundPriceInt,
    canViewCost,
    enableBuyingPrice,
    costOp,
    costAmount,
    roundCostInt,
    enableTax,
    taxChoice,
    enableStock,
    targetLocations,
    previewBranch.id,
    stockOp,
    stockQtyInput,
    enableReorderPoint,
    reorderInput,
    enableCategory,
    categoryValue,
    customCategory,
    enableSupplier,
    supplierValue,
    suppliers,
    currentLocation.id,
    currentBusiness?.taxSettings,
  ]);

  const warningStats = useMemo(() => {
    let belowCostCount = 0;
    let zeroStockCount = 0;
    projectedRows.forEach((r) => {
      if (r.belowCostWarning) belowCostCount += 1;
      if (r.zeroStockWarning) zeroStockCount += 1;
    });
    return { belowCostCount, zeroStockCount };
  }, [projectedRows]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeFieldCount === 0 || validationErrors.length > 0) return;

    const changedParts: string[] = [];
    if (enableSellingPrice) changedParts.push('selling price');
    if (canViewCost && enableBuyingPrice) changedParts.push('buying cost');
    if (enableTax) changedParts.push(`KRA tax (${taxChoice === 'AUTO' ? 'Auto' : `Class ${taxChoice}`})`);
    if (enableStock) {
      const branchLabel =
        targetLocationId === 'ALL_BRANCHES'
          ? `all ${targetLocations.length} branches`
          : previewBranch.name;
      changedParts.push(`stock (${branchLabel})`);
    }
    if (enableReorderPoint) changedParts.push('reorder point');
    if (enableCategory) changedParts.push('category');
    if (enableSupplier) changedParts.push('supplier');

    const summaryLabel = `Bulk updated ${changedParts.join(', ')} for ${activeProducts.length} product${
      activeProducts.length === 1 ? '' : 's'
    }`;

    bulkUpdateProducts(
      projectedRows.map((r) => ({
        id: r.product.id,
        updates: r.updates,
      })),
      summaryLabel,
      {
        auditCategory:
          enableStock &&
          !enableSellingPrice &&
          !enableBuyingPrice &&
          !enableTax &&
          !enableCategory &&
          !enableSupplier
            ? 'inventory'
            : 'catalog',
        stockAdjustmentReason: enableStock ? stockReason.trim() || 'Bulk stock adjustment' : undefined,
      }
    );

    onComplete();
    onClose();
  };

  return (
    <ModalOverlay
      isOpen={isOpen && selectedProducts.length > 0}
      onBackdropClick={onClose}
      id="bulk-inventory-edit-modal"
      ariaLabelledBy={titleId}
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white w-full max-w-5xl rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id={titleId} className="text-sm sm:text-base font-bold truncate">
                Bulk Edit Inventory
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-300 flex items-center gap-1.5 truncate">
                <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                  {activeProducts.length} {activeProducts.length === 1 ? 'SKU' : 'SKUs'} selected
                </span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="tabular-nums">
                  {activeFieldCount} {activeFieldCount === 1 ? 'field' : 'fields'} enabled
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer shrink-0"
            aria-label="Close bulk edit dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Responsive Split Controls (Left) + Live Impact Preview (Right) */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left Pane: Composable Field Groups */}
            <div className="lg:col-span-5 space-y-2.5">
              <div className="text-xs font-semibold text-slate-600 px-0.5">
                Select fields to update simultaneously
              </div>

              {/* 1. Selling Price */}
              <div
                className={`rounded-xl border transition ${
                  enableSellingPrice ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200 bg-white'
                }`}
              >
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="checkbox"
                      checked={enableSellingPrice}
                      onChange={(e) => setEnableSellingPrice(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                    />
                    <DollarSign className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                    <span>Selling Price</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {enableSellingPrice ? 'Active' : 'Unchanged'}
                  </span>
                </label>

                {enableSellingPrice && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Method
                        </label>
                        <select
                          value={priceOp}
                          onChange={(e) => setPriceOp(e.target.value as NumericAdjustOp)}
                          className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                        >
                          <option value="pct_inc">Increase by %</option>
                          <option value="pct_dec">Decrease by %</option>
                          <option value="flat_inc">Add {currentLocation.currency}</option>
                          <option value="flat_dec">Subtract {currentLocation.currency}</option>
                          <option value="set_exact">Set Exact Price</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {priceOp.startsWith('pct') ? 'Percent (%)' : `Amount (${currentLocation.currency})`}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={priceAmount}
                          onChange={(e) => setPriceAmount(e.target.value)}
                          className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono tabular-nums text-slate-900 bg-white"
                        />
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={roundPriceInt}
                        onChange={(e) => setRoundPriceInt(e.target.checked)}
                        className="rounded text-blue-600 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span>Round resulting selling prices to nearest whole {currentLocation.currency}</span>
                    </label>
                  </div>
                )}
              </div>

              {/* 2. Buying Price (Cost) — only for cost-permitted users */}
              {canViewCost && (
                <div
                  className={`rounded-xl border transition ${
                    enableBuyingPrice ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200 bg-white'
                  }`}
                >
                  <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none">
                    <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <input
                        type="checkbox"
                        checked={enableBuyingPrice}
                        onChange={(e) => setEnableBuyingPrice(e.target.checked)}
                        className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                      />
                      <DollarSign className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                      <span>Buying Cost Price</span>
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {enableBuyingPrice ? 'Active' : 'Unchanged'}
                    </span>
                  </label>

                  {enableBuyingPrice && (
                    <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Method
                          </label>
                          <select
                            value={costOp}
                            onChange={(e) => setCostOp(e.target.value as NumericAdjustOp)}
                            className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                          >
                            <option value="pct_inc">Increase by %</option>
                            <option value="pct_dec">Decrease by %</option>
                            <option value="flat_inc">Add {currentLocation.currency}</option>
                            <option value="flat_dec">Subtract {currentLocation.currency}</option>
                            <option value="set_exact">Set Exact Cost</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {costOp.startsWith('pct') ? 'Percent (%)' : `Amount (${currentLocation.currency})`}
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={costAmount}
                            onChange={(e) => setCostAmount(e.target.value)}
                            className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono tabular-nums text-slate-900 bg-white"
                          />
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={roundCostInt}
                          onChange={(e) => setRoundCostInt(e.target.checked)}
                          className="rounded text-blue-600 h-3.5 w-3.5 cursor-pointer"
                        />
                        <span>Round resulting cost prices to nearest whole {currentLocation.currency}</span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* 3. KRA Tax Category & Rate */}
              <div
                className={`rounded-xl border transition ${
                  enableTax ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200 bg-white'
                }`}
              >
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="checkbox"
                      checked={enableTax}
                      onChange={(e) => setEnableTax(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                    />
                    <Receipt className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                    <span>KRA Tax Category &amp; Rate</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {enableTax ? 'Active' : 'Unchanged'}
                  </span>
                </label>

                {enableTax && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 space-y-2">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      KRA eTIMS Tax Class
                    </label>
                    <select
                      value={taxChoice}
                      onChange={(e) => setTaxChoice(e.target.value as 'AUTO' | KraTaxTypeCode)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-900 bg-white"
                    >
                      {KRA_TAX_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label} ({opt.rateHint})
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Updates both tax classification and effective rate. Prior eTIMS item IDs reset automatically if class changes.
                    </p>
                  </div>
                )}
              </div>

              {/* 4. Branch Stock Level */}
              <div
                className={`rounded-xl border transition ${
                  enableStock ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200 bg-white'
                }`}
              >
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="checkbox"
                      checked={enableStock}
                      onChange={(e) => setEnableStock(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                    />
                    <Package className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Branch Stock Level</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {enableStock ? 'Active' : 'Unchanged'}
                  </span>
                </label>

                {enableStock && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Target Branch
                      </label>
                      <div className="relative">
                        <Building2
                          className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none"
                          aria-hidden="true"
                        />
                        <select
                          value={targetLocationId}
                          onChange={(e) => setTargetLocationId(e.target.value)}
                          className="w-full min-h-[36px] pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                        >
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.id === currentLocation.id ? `${loc.name} (Active Branch)` : loc.name}
                            </option>
                          ))}
                          {locations.length > 1 && (
                            <option value="ALL_BRANCHES">
                              All Branches ({locations.length} locations)
                            </option>
                          )}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Operation
                        </label>
                        <div className="grid grid-cols-3 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-semibold">
                          {(
                            [
                              { id: 'set', label: 'Set' },
                              { id: 'add', label: '+ Add' },
                              { id: 'subtract', label: '- Sub' },
                            ] as const
                          ).map((op) => (
                            <button
                              key={op.id}
                              type="button"
                              onClick={() => setStockOp(op.id)}
                              className={`min-h-[32px] rounded-md transition cursor-pointer ${
                                stockOp === op.id
                                  ? 'bg-white text-slate-900 border border-slate-200'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {op.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Units (Whole #)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={stockQtyInput}
                          onChange={(e) => setStockQtyInput(e.target.value)}
                          className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono tabular-nums text-slate-900 bg-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Adjustment Reason (Audit Log)
                      </label>
                      <input
                        type="text"
                        value={stockReason}
                        onChange={(e) => setStockReason(e.target.value)}
                        placeholder="e.g. Cycle count, Supplier delivery, Shrinkage"
                        className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Reorder Point */}
              <div
                className={`rounded-xl border transition ${
                  enableReorderPoint ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200 bg-white'
                }`}
              >
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="checkbox"
                      checked={enableReorderPoint}
                      onChange={(e) => setEnableReorderPoint(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                    />
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                    <span>Reorder Point Threshold</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {enableReorderPoint ? 'Active' : 'Unchanged'}
                  </span>
                </label>

                {enableReorderPoint && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Low-Stock Alert Threshold (Units)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={reorderInput}
                      onChange={(e) => setReorderInput(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono tabular-nums text-slate-900 bg-white"
                    />
                  </div>
                )}
              </div>

              {/* 6. Category */}
              <div
                className={`rounded-xl border transition ${
                  enableCategory ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200 bg-white'
                }`}
              >
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="checkbox"
                      checked={enableCategory}
                      onChange={(e) => setEnableCategory(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                    />
                    <Tag className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                    <span>Category</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {enableCategory ? 'Active' : 'Unchanged'}
                  </span>
                </label>

                {enableCategory && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 space-y-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Existing Category
                      </label>
                      <select
                        value={categoryValue}
                        onChange={(e) => setCategoryValue(e.target.value)}
                        className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                      >
                        {categories
                          .filter((c) => c !== 'All Items')
                          .map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Or Enter New Category (Optional)
                      </label>
                      <input
                        type="text"
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="Overrides dropdown if filled"
                        className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 7. Supplier */}
              <div
                className={`rounded-xl border transition ${
                  enableSupplier ? 'border-blue-400 bg-blue-50/20' : 'border-slate-200 bg-white'
                }`}
              >
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer select-none">
                  <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <input
                      type="checkbox"
                      checked={enableSupplier}
                      onChange={(e) => setEnableSupplier(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                    />
                    <Truck className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                    <span>Primary Supplier</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {enableSupplier ? 'Active' : 'Unchanged'}
                  </span>
                </label>

                {enableSupplier && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Target Supplier
                    </label>
                    <select
                      value={supplierValue}
                      onChange={(e) => setSupplierValue(e.target.value)}
                      className="w-full min-h-[36px] px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 bg-white"
                    >
                      <option value="">Unlink Supplier (None)</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Right Pane: Live Impact Preview Grid */}
            <div className="lg:col-span-7 flex flex-col min-h-[260px] border border-slate-200 rounded-xl bg-white overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold text-slate-900">Live Impact Preview</span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className="text-slate-600 tabular-nums">
                    {activeProducts.length} SKUs
                  </span>
                  {enableStock && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-slate-600">
                        {targetLocationId === 'ALL_BRANCHES'
                          ? `${previewBranch.name} (+${targetLocations.length - 1} branches)`
                          : previewBranch.name}
                      </span>
                    </>
                  )}
                </div>

                {(warningStats.belowCostCount > 0 || warningStats.zeroStockCount > 0) && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    {warningStats.belowCostCount > 0 && (
                      <span className="text-amber-700 tabular-nums">
                        {warningStats.belowCostCount} below cost
                      </span>
                    )}
                    {warningStats.belowCostCount > 0 && warningStats.zeroStockCount > 0 && (
                      <span className="text-slate-300" aria-hidden="true">·</span>
                    )}
                    {warningStats.zeroStockCount > 0 && (
                      <span className="text-rose-700 tabular-nums">
                        {warningStats.zeroStockCount} at 0 stock
                      </span>
                    )}
                  </div>
                )}
              </div>

              {validationErrors.length > 0 && (
                <div
                  role="alert"
                  className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 font-medium"
                >
                  {validationErrors[0]}
                </div>
              )}

              {activeFieldCount === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <SlidersHorizontal className="w-7 h-7 text-slate-300 mb-2.5" aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-800">
                    No fields enabled yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
                    Check one or more sections on the left to preview exact before-and-after values for your {activeProducts.length} selected items.
                  </p>
                </div>
              ) : (
                <div className="flex-1 overflow-auto max-h-[460px] lg:max-h-[540px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 z-10">
                      <tr>
                        <th scope="col" className="py-2 px-3">
                          Product
                        </th>
                        {enableSellingPrice && (
                          <th scope="col" className="py-2 px-3 text-right whitespace-nowrap">
                            Selling ({currentLocation.currency})
                          </th>
                        )}
                        {canViewCost && enableBuyingPrice && (
                          <th scope="col" className="py-2 px-3 text-right whitespace-nowrap">
                            Cost ({currentLocation.currency})
                          </th>
                        )}
                        {enableTax && (
                          <th scope="col" className="py-2 px-3 whitespace-nowrap">
                            KRA Tax
                          </th>
                        )}
                        {enableStock && (
                          <th scope="col" className="py-2 px-3 text-right whitespace-nowrap">
                            Stock
                          </th>
                        )}
                        {enableReorderPoint && (
                          <th scope="col" className="py-2 px-3 text-right whitespace-nowrap">
                            Reorder
                          </th>
                        )}
                        {(enableCategory || enableSupplier) && (
                          <th scope="col" className="py-2 px-3 whitespace-nowrap">
                            Catalog
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {projectedRows.slice(0, 100).map((row) => {
                        const priceDelta = row.nextSelling - row.oldSelling;
                        const stockDelta = row.nextPreviewStock - row.oldPreviewStock;

                        return (
                          <tr key={row.product.id} className="hover:bg-slate-50/80">
                            <td className="py-2 px-3 max-w-[180px]">
                              <div className="font-semibold text-slate-900 truncate">
                                {row.product.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
                                {row.product.sku}
                              </div>
                            </td>

                            {enableSellingPrice && (
                              <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                <span className="text-slate-400 line-through mr-1.5">
                                  {row.oldSelling.toFixed(2)}
                                </span>
                                <span
                                  className={`font-semibold ${
                                    row.belowCostWarning
                                      ? 'text-amber-700'
                                      : priceDelta > 0
                                      ? 'text-emerald-700'
                                      : priceDelta < 0
                                      ? 'text-rose-700'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {row.nextSelling.toFixed(2)}
                                </span>
                              </td>
                            )}

                            {canViewCost && enableBuyingPrice && (
                              <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                <span className="text-slate-400 line-through mr-1.5">
                                  {row.oldBuying.toFixed(2)}
                                </span>
                                <span className="font-semibold text-slate-900">
                                  {row.nextBuying.toFixed(2)}
                                </span>
                              </td>
                            )}

                            {enableTax && (
                              <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                                <span className="text-slate-400 mr-1.5">
                                  {row.oldTaxCode} {Math.round(row.oldTaxRate * 100)}%
                                </span>
                                <span className="text-slate-300 mr-1.5">→</span>
                                <span className="font-semibold text-blue-700">
                                  {row.nextTaxCodeDisplay} {Math.round(row.nextTaxRate * 100)}%
                                </span>
                              </td>
                            )}

                            {enableStock && (
                              <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                <span className="text-slate-400 mr-1.5">{row.oldPreviewStock}</span>
                                <span className="text-slate-300 mr-1.5">→</span>
                                <span
                                  className={`font-semibold ${
                                    row.nextPreviewStock === 0
                                      ? 'text-rose-700'
                                      : stockDelta > 0
                                      ? 'text-emerald-700'
                                      : stockDelta < 0
                                      ? 'text-amber-700'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {row.nextPreviewStock}
                                </span>
                              </td>
                            )}

                            {enableReorderPoint && (
                              <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                <span className="text-slate-400 mr-1.5">{row.oldReorder}</span>
                                <span className="text-slate-300 mr-1.5">→</span>
                                <span className="font-semibold text-slate-900">
                                  {row.nextReorder}
                                </span>
                              </td>
                            )}

                            {(enableCategory || enableSupplier) && (
                              <td className="py-2 px-3 max-w-[180px] text-[11px] text-slate-700">
                                {enableCategory && (
                                  <div className="truncate">
                                    <span className="text-slate-400">{row.oldCategory} → </span>
                                    <span className="font-semibold text-slate-900">
                                      {row.nextCategory}
                                    </span>
                                  </div>
                                )}
                                {enableSupplier && (
                                  <div className="truncate">
                                    <span className="text-slate-400">{row.oldSupplier} → </span>
                                    <span className="font-semibold text-slate-900">
                                      {row.nextSupplier}
                                    </span>
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {projectedRows.length > 100 && (
                    <div className="px-4 py-2 text-[11px] text-slate-500 border-t border-slate-100 bg-slate-50">
                      Showing first 100 rows in preview; all {projectedRows.length} selected products will be updated.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-slate-600 tabular-nums">
              {activeFieldCount === 0
                ? 'Enable at least one field to continue'
                : `${activeFieldCount} field${activeFieldCount === 1 ? '' : 's'} queued across ${activeProducts.length} item${activeProducts.length === 1 ? '' : 's'}`}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={activeFieldCount === 0 || validationErrors.length > 0}
                className="min-h-[38px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Apply to {activeProducts.length} Items</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </ModalOverlay>
  );
};
