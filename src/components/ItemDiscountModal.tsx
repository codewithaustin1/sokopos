import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  X,
  Tag,
  Percent,
  DollarSign,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Check,
  RotateCcw,
  AlertCircle,
  KeyRound,
  ArrowRight,
} from 'lucide-react';
import { CartItem } from '../types';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { soundFx } from '../utils/audio';
import { calculateMonthlyTargetPacing, getPeriodKey } from '../utils/biEngine';
import { ModalOverlay, SPRING_ENTER_TRANSITION } from './common/MotionPrimitives';

interface ItemDiscountModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: CartItem | null;
}

export const ItemDiscountModal: React.FC<ItemDiscountModalProps> = ({
  isOpen,
  onClose,
  item,
}) => {
  const {
    currentLocation,
    currentCashier,
    currentUser,
    hasDiscountPermission,
    verifyManagerOverridePin,
    systemUsers,
    allSystemUsers,
    analyticsTargets,
    analyticsRollups,
    transactions,
    products,
    shiftHistory,
    showToast,
  } = usePos();
  const { applyItemDiscount, removeItemDiscount } = useCheckout();

  const branchTargetPacing = useMemo(
    () =>
      calculateMonthlyTargetPacing({
        periodKey: getPeriodKey(),
        selectedLocationId: currentLocation.id,
        targets: analyticsTargets,
        transactions: transactions || [],
        rollups: analyticsRollups || [],
        products: products || [],
        shifts: shiftHistory || [],
        allowStoreFallback: true,
      }),
    [
      currentLocation.id,
      analyticsTargets,
      transactions,
      analyticsRollups,
      products,
      shiftHistory,
    ]
  );

  // Mode: 'percentage' or 'flat'
  const [discountType, setDiscountType] = useState<'percentage' | 'flat'>('flat');
  const [flatAmount, setFlatAmount] = useState<number>(50);
  const [percentValue, setPercentValue] = useState<number>(10);
  const [customInput, setCustomInput] = useState<string>('');
  const [selectedReason, setSelectedReason] = useState<string>('Promotional');

  // Permission / Manager Override state
  const isDirectlyAuthorized = useMemo(() => {
    return hasDiscountPermission(currentCashier);
  }, [hasDiscountPermission, currentCashier, currentUser]);

  const [isPromptingManagerPin, setIsPromptingManagerPin] = useState(false);
  const [selectedManagerId, setSelectedManagerId] = useState<string>('');
  const [managerPin, setManagerPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);
  const [overrideAuthorizedBy, setOverrideAuthorizedBy] = useState<string | null>(null);

  // Eligible managers for override in this location/store
  const eligibleManagers = useMemo(() => {
    const userPool = systemUsers || allSystemUsers || [];
    const targetBizId = currentLocation?.businessId;
    return userPool.filter(
      (u) =>
        (!targetBizId || u.businessId === targetBizId) &&
        (u.role === 'manager' ||
          u.role === 'supervisor' ||
          u.role === 'business_owner' ||
          u.canApplyDiscount === true)
    );
  }, [systemUsers, allSystemUsers, currentLocation?.businessId]);

  // Sync state when item opens
  useEffect(() => {
    if (isOpen && item) {
      setIsPromptingManagerPin(false);
      setManagerPin('');
      setPinError('');
      setOverrideAuthorizedBy(null);

      if (eligibleManagers.length > 0 && !selectedManagerId) {
        setSelectedManagerId(eligibleManagers[0].id);
      }

      if (item.discountType === 'percentage' && (item.discountPercent || 0) > 0) {
        setDiscountType('percentage');
        setPercentValue(item.discountPercent);
        setCustomInput(item.discountPercent.toString());
      } else if (item.discountType === 'flat' && (item.discountAmount || 0) > 0) {
        setDiscountType('flat');
        setFlatAmount(item.discountAmount || 50);
        setCustomInput((item.discountAmount || 50).toString());
      } else if ((item.discountPercent || 0) > 0) {
        setDiscountType('percentage');
        setPercentValue(item.discountPercent);
        setCustomInput(item.discountPercent.toString());
      } else {
        // Default to flat KES 50 as requested
        setDiscountType('flat');
        setFlatAmount(50);
        setPercentValue(10);
        setCustomInput('50');
      }

      if (item.discountReason) {
        setSelectedReason(item.discountReason);
      }
    }
  }, [isOpen, item, eligibleManagers]);

  const lastItemRef = useRef<CartItem | null>(item);
  if (item) {
    lastItemRef.current = item;
  }
  const activeItem = item ?? lastItemRef.current;

  if (!activeItem) return null;

  // Calculations preview
  const originalUnitPrice = activeItem.unitPrice;
  const currentDiscountAmount =
    discountType === 'flat'
      ? Math.min(originalUnitPrice, Math.max(0, flatAmount))
      : Math.min(originalUnitPrice, originalUnitPrice * (Math.min(100, Math.max(0, percentValue)) / 100));

  const discountedUnitPrice = Math.max(0, originalUnitPrice - currentDiscountAmount);
  const totalLineSavings = currentDiscountAmount * activeItem.quantity;
  const newTotalLinePrice = discountedUnitPrice * activeItem.quantity;

  const handleApplyPreset = (type: 'flat' | 'percentage', value: number) => {
    setDiscountType(type);
    if (type === 'flat') {
      setFlatAmount(value);
      setCustomInput(value.toString());
    } else {
      setPercentValue(value);
      setCustomInput(value.toString());
    }

    // If already authorized, apply immediately with 1-tap convenience!
    if (isDirectlyAuthorized || overrideAuthorizedBy) {
      applyItemDiscount(activeItem.productId, type, value, {
        reason: selectedReason,
        authorizedBy: overrideAuthorizedBy || currentCashier.name,
      });
      soundFx.playSuccess();
      showToast(
        `Applied ${type === 'flat' ? `-${currentLocation.currency} ${value}` : `-${value}%`} discount to ${activeItem.productName}`,
        'success'
      );
      onClose();
    } else {
      // Cashier requires approval: switch to PIN step
      setIsPromptingManagerPin(true);
      setPinError('');
    }
  };

  const handleApplyCustom = () => {
    const val = parseFloat(customInput);
    if (isNaN(val) || val <= 0) {
      showToast('Please enter a valid discount value', 'warning');
      return;
    }

    if (discountType === 'percentage' && val > 100) {
      showToast('Percentage cannot exceed 100%', 'warning');
      return;
    }

    if (discountType === 'flat' && val > originalUnitPrice) {
      showToast(`Flat discount cannot exceed unit price (${currentLocation.currency} ${originalUnitPrice.toFixed(2)})`, 'warning');
      return;
    }

    if (isDirectlyAuthorized || overrideAuthorizedBy) {
      applyItemDiscount(activeItem.productId, discountType, val, {
        reason: selectedReason,
        authorizedBy: overrideAuthorizedBy || currentCashier.name,
      });
      soundFx.playSuccess();
      showToast(
        `Applied ${discountType === 'flat' ? `-${currentLocation.currency} ${val.toFixed(2)}` : `-${val}%`} to ${activeItem.productName}`,
        'success'
      );
      onClose();
    } else {
      setIsPromptingManagerPin(true);
      setPinError('');
    }
  };

  const handleRemoveDiscount = () => {
    removeItemDiscount(activeItem.productId);
    soundFx.playBeep(450, 0.08);
    showToast(`Removed discount from ${activeItem.productName}`, 'info');
    onClose();
  };

  const handleVerifyManagerPin = async () => {
    if (!managerPin.trim()) {
      setPinError('Please enter the 4-digit Manager PIN');
      return;
    }

    setIsVerifyingPin(true);
    setPinError('');

    try {
      const result = await verifyManagerOverridePin(managerPin, selectedManagerId || undefined);
      if (result.success) {
        soundFx.playSuccess();
        const authName = result.managerName || 'Store Manager';
        setOverrideAuthorizedBy(authName);
        setIsPromptingManagerPin(false);

        // Commit discount with distinct performing operator and authorizing supervisor audit fields
        const val = discountType === 'flat' ? flatAmount : percentValue;
        applyItemDiscount(activeItem.productId, discountType, val, {
          reason: selectedReason,
          authorizedBy: authName,
          authorizingSupervisorId: result.managerId || selectedManagerId || 'supervisor-mgr',
          authorizingSupervisorName: authName,
          authorizingSupervisorRole: result.managerRole || 'supervisor',
          isSupervisorOverride: true,
        });

        showToast(
          `Discount authorized by ${authName} and applied to cart!`,
          'success'
        );
        onClose();
      } else {
        soundFx.playError();
        setPinError(result.error || 'Invalid PIN entered. Try again.');
      }
    } catch {
      soundFx.playError();
      setPinError('Verification error. Please retry.');
    } finally {
      setIsVerifyingPin(false);
    }
  };

  const appendPinDigit = (digit: string) => {
    if (managerPin.length < 6) {
      setManagerPin((prev) => prev + digit);
      setPinError('');
    }
  };

  const clearPin = () => {
    setManagerPin('');
    setPinError('');
  };

  const backspacePin = () => {
    setManagerPin((prev) => prev.slice(0, -1));
    setPinError('');
  };

  return (
    <ModalOverlay isOpen={Boolean(isOpen && item)} onBackdropClick={onClose}>
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Tag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight">Line Item Discount</h3>
              <p className="text-[11px] text-slate-400 truncate max-w-[240px]">
                {activeItem.productName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Item Summary Bar */}
        <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400 font-mono">SKU: {activeItem.sku}</span>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <span className="font-bold text-slate-700 dark:text-slate-200">Qty: {activeItem.quantity}</span>
          </div>
          <div className="flex items-center gap-1.5 font-mono">
            <span className="text-slate-500 dark:text-slate-400 text-[11px]">Unit Price:</span>
            <span className="font-bold text-slate-800 dark:text-slate-100">
              {currentLocation.currency} {activeItem.unitPrice.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Cashier Permission Status Banner */}
        <div className="px-5 pt-3 pb-1">
          {isDirectlyAuthorized || overrideAuthorizedBy ? (
            <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-xl flex items-center justify-between text-xs text-emerald-900 dark:text-emerald-200">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <span className="font-bold">
                    {overrideAuthorizedBy
                      ? `Authorized by ${overrideAuthorizedBy}`
                      : `${currentCashier.name} (${currentCashier.role.replace('_', ' ')})`}
                  </span>
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300/90">
                    Pre-approved for instant line item markdown
                  </p>
                </div>
              </div>
              <span className="text-[10px] bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                Authorized
              </span>
            </div>
          ) : (
            <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <div>
                  <span className="font-bold">{currentCashier.name} (Cashier)</span>
                  <p className="text-[10px] text-amber-700 dark:text-amber-300/90">
                    Requires Manager / Supervisor PIN approval
                  </p>
                </div>
              </div>
              <span className="text-[10px] bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                PIN Required
              </span>
            </div>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* VIEW A: MANAGER PIN OVERRIDE STEP */}
          {isPromptingManagerPin ? (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0, transition: SPRING_ENTER_TRANSITION }}
              className="space-y-4"
            >
              <div className="bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
                <KeyRound className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold text-amber-900 dark:text-amber-200">
                    Manager Override Authorization
                  </h4>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
                    Cashier <span className="font-bold">{currentCashier.name}</span> is applying a discount of{' '}
                    <span className="font-bold text-amber-950 dark:text-amber-100">
                      {discountType === 'flat'
                        ? `- ${currentLocation.currency} ${flatAmount}`
                        : `- ${percentValue}%`}
                    </span>{' '}
                    on <span className="font-bold">{activeItem.productName}</span>.
                  </p>
                </div>
              </div>

              {/* Manager Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Approving Manager / Supervisor
                </label>
                <select
                  value={selectedManagerId}
                  onChange={(e) => setSelectedManagerId(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-blue-500"
                >
                  {eligibleManagers.map((mgr) => (
                    <option key={mgr.id} value={mgr.id}>
                      {mgr.name} — {mgr.role === 'manager' ? 'Store Manager' : mgr.role === 'supervisor' ? 'Supervisor' : 'Authorized Staff'}
                    </option>
                  ))}
                  <option value="">Any Registered Manager PIN</option>
                </select>
              </div>

              {/* PIN Input & Keypad */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Enter Manager 4-Digit Security PIN
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 relative">
                    <input
                      type="password"
                      maxLength={6}
                      value={managerPin}
                      onChange={(e) => {
                        setManagerPin(e.target.value);
                        setPinError('');
                      }}
                      placeholder="••••"
                      autoFocus
                      className="w-full text-center tracking-widest text-lg font-mono font-bold py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-hidden focus:border-blue-600"
                    />
                    <Lock className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
                  </div>
                  <button
                    type="button"
                    onClick={handleVerifyManagerPin}
                    disabled={isVerifyingPin || !managerPin}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    {isVerifyingPin ? (
                      <span>Checking...</span>
                    ) : (
                      <>
                        <span>Approve</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>

                {pinError && (
                  <p className="text-xs text-red-600 dark:text-red-400 font-bold mt-1.5 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>{pinError}</span>
                  </p>
                )}
              </div>

              {/* Touch Numpad */}
              <div className="grid grid-cols-3 gap-1.5 max-w-[240px] mx-auto pt-1">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => appendPinDigit(digit)}
                    className="h-10 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-black text-sm rounded-lg transition active:scale-95 cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearPin}
                  className="h-10 bg-slate-200 dark:bg-slate-800/80 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs rounded-lg transition cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => appendPinDigit('0')}
                  className="h-10 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-black text-sm rounded-lg transition active:scale-95 cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={backspacePin}
                  className="h-10 bg-slate-200 dark:bg-slate-800/80 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs rounded-lg transition cursor-pointer"
                >
                  ⌫
                </button>
              </div>

              {/* Demo Hint */}
              <div className="p-2 bg-slate-100 dark:bg-slate-800/70 rounded-lg text-[10px] text-slate-500 dark:text-slate-400 text-center font-mono">
                Store Demo PINs: David Omondi (3456) • Sarah Wanjiku (2345) • Admin (1234)
              </div>

              <div className="pt-2 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setIsPromptingManagerPin(false)}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 font-bold cursor-pointer"
                >
                  ← Back to Discount Selection
                </button>
              </div>
            </motion.div>
          ) : (
            /* VIEW B: MAIN DISCOUNT SELECTION & PRESETS */
            <>
              {/* Branch Discount Ceiling Guardrail Warning (Non-Blocking) */}
              {(() => {
                const maxCeiling = branchTargetPacing.target?.maxDiscountPct ?? 0;
                if (maxCeiling <= 0) return null;
                const itemDiscountPct =
                  originalUnitPrice > 0 ? (currentDiscountAmount / originalUnitPrice) * 100 : 0;
                const itemExceedsCeiling = itemDiscountPct > maxCeiling;
                if (!itemExceedsCeiling && !branchTargetPacing.discountBreached) return null;
                return (
                  <div
                    className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                      itemExceedsCeiling
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200'
                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {itemExceedsCeiling
                          ? `Exceeds ${maxCeiling.toFixed(1)}% branch discount ceiling`
                          : `Branch MTD discounts (${branchTargetPacing.discountLeakagePct.toFixed(1)}%) exceed ${maxCeiling.toFixed(1)}% ceiling`}
                      </p>
                      <p className="text-[11px] opacity-90 font-mono tabular-nums mt-0.5">
                        Line discount: {itemDiscountPct.toFixed(1)}% · Branch MTD:{' '}
                        {branchTargetPacing.discountLeakagePct.toFixed(2)}%
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Type Switcher: Flat Amount vs. Percentage */}
              <div className="flex bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType('flat');
                    setCustomInput(flatAmount.toString());
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    discountType === 'flat'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <DollarSign className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Flat Amount (- KES)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscountType('percentage');
                    setCustomInput(percentValue.toString());
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    discountType === 'percentage'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Percent className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Percentage (- %)</span>
                </button>
              </div>

              {/* SECTION 1: FLAT PRESETS */}
              {discountType === 'flat' ? (
                <div className="space-y-3">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Quick Tap Flat Presets
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {/* User-requested - KES 50 */}
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('flat', 50)}
                      className={`p-3 rounded-xl border text-center transition cursor-pointer ${
                        flatAmount === 50
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-300 dark:ring-emerald-500/40'
                          : 'bg-emerald-50/60 dark:bg-emerald-950/30 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800/70'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase opacity-80">Popular</div>
                      <div className="text-base font-black tracking-tight">- 50 KES</div>
                      <div className="text-[10px] font-medium opacity-90">Instant Apply</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyPreset('flat', 20)}
                      className={`p-3 rounded-xl border text-center transition cursor-pointer ${
                        flatAmount === 20
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-300 dark:ring-emerald-500/40'
                          : 'bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className={`text-[10px] font-bold uppercase ${flatAmount === 20 ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-400'}`}>Small</div>
                      <div className="text-base font-black tracking-tight">- 20 KES</div>
                      <div className={`text-[10px] ${flatAmount === 20 ? 'text-emerald-50' : 'text-slate-500 dark:text-slate-400'}`}>Instant Apply</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyPreset('flat', 100)}
                      className={`p-3 rounded-xl border text-center transition cursor-pointer ${
                        flatAmount === 100
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-300 dark:ring-emerald-500/40'
                          : 'bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className={`text-[10px] font-bold uppercase ${flatAmount === 100 ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-400'}`}>Major</div>
                      <div className="text-base font-black tracking-tight">- 100 KES</div>
                      <div className={`text-[10px] ${flatAmount === 100 ? 'text-emerald-50' : 'text-slate-500 dark:text-slate-400'}`}>Instant Apply</div>
                    </button>
                  </div>

                  {/* Custom Flat Amount Input */}
                  <div className="pt-1">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Or Enter Custom Flat Discount ({currentLocation.currency})
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400 dark:text-slate-500">
                          {currentLocation.currency}
                        </span>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          max={originalUnitPrice}
                          value={customInput}
                          onChange={(e) => {
                            setCustomInput(e.target.value);
                            const n = parseFloat(e.target.value);
                            if (!isNaN(n)) setFlatAmount(n);
                          }}
                          placeholder="e.g. 50"
                          className="w-full pl-12 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-hidden focus:border-emerald-500"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyCustom}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        Set
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* SECTION 2: PERCENTAGE PRESETS */
                <div className="space-y-3">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Quick Tap Percentage Presets
                  </label>
                  <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                    {/* User-requested -10% */}
                    <button
                      type="button"
                      onClick={() => handleApplyPreset('percentage', 10)}
                      className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                        percentValue === 10
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm ring-2 ring-blue-300 dark:ring-blue-500/40'
                          : 'bg-blue-50/60 dark:bg-blue-950/30 hover:bg-blue-100/80 dark:hover:bg-blue-900/40 text-blue-900 dark:text-blue-200 border-blue-200 dark:border-blue-800/70'
                      }`}
                    >
                      <div className="text-[9px] font-bold uppercase opacity-80">Popular</div>
                      <div className="text-sm sm:text-base font-black">- 10%</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyPreset('percentage', 5)}
                      className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                        percentValue === 5
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm ring-2 ring-blue-300 dark:ring-blue-500/40'
                          : 'bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className={`text-[9px] font-bold uppercase ${percentValue === 5 ? 'text-blue-100' : 'text-slate-400 dark:text-slate-400'}`}>Minor</div>
                      <div className="text-sm sm:text-base font-black">- 5%</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyPreset('percentage', 15)}
                      className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                        percentValue === 15
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm ring-2 ring-blue-300 dark:ring-blue-500/40'
                          : 'bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className={`text-[9px] font-bold uppercase ${percentValue === 15 ? 'text-blue-100' : 'text-slate-400 dark:text-slate-400'}`}>Loyalty</div>
                      <div className="text-sm sm:text-base font-black">- 15%</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyPreset('percentage', 20)}
                      className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                        percentValue === 20
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm ring-2 ring-blue-300 dark:ring-blue-500/40'
                          : 'bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className={`text-[9px] font-bold uppercase ${percentValue === 20 ? 'text-blue-100' : 'text-slate-400 dark:text-slate-400'}`}>Staff</div>
                      <div className="text-sm sm:text-base font-black">- 20%</div>
                    </button>
                  </div>

                  {/* Custom Percentage Input */}
                  <div className="pt-1">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Or Enter Custom Percentage (%)
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          step="1"
                          min="1"
                          max="100"
                          value={customInput}
                          onChange={(e) => {
                            setCustomInput(e.target.value);
                            const n = parseFloat(e.target.value);
                            if (!isNaN(n)) setPercentValue(n);
                          }}
                          placeholder="e.g. 10"
                          className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-hidden focus:border-blue-500"
                        />
                        <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400 dark:text-slate-500">
                          %
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyCustom}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        Set
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Live Price & Savings Preview Card */}
              <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Original Unit Price:</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    {currentLocation.currency} {originalUnitPrice.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs text-emerald-700 dark:text-emerald-400 font-bold">
                  <span>
                    Discount Applied (
                    {discountType === 'flat'
                      ? `- ${currentLocation.currency} ${currentDiscountAmount.toFixed(2)}`
                      : `- ${percentValue}%`}
                    ):
                  </span>
                  <span className="font-mono">
                    - {currentLocation.currency} {currentDiscountAmount.toFixed(2)} / ea
                  </span>
                </div>
                <div className="border-t border-slate-200 dark:border-slate-800 pt-2 flex justify-between items-center">
                  <div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider">
                      New Line Total ({activeItem.quantity} units)
                    </div>
                    <div className="text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                      Save {currentLocation.currency} {totalLineSavings.toFixed(2)}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs line-through text-slate-400 dark:text-slate-500 mr-2 font-mono">
                      {currentLocation.currency} {(originalUnitPrice * activeItem.quantity).toFixed(2)}
                    </span>
                    <span className="text-base font-black text-slate-900 dark:text-slate-100 font-mono">
                      {currentLocation.currency} {newTotalLinePrice.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Discount Reason Tag Chips */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1.5">
                  Markdown Justification / Audit Reason
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Promotional',
                    'Customer Goodwill',
                    'Damaged Box',
                    'Loyalty Reward',
                    'Manager Discretion',
                    'Expiry Clearance',
                  ].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSelectedReason(r)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                        selectedReason === r
                          ? 'bg-slate-900 dark:bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center gap-2">
                {(activeItem.discountPercent > 0 || (activeItem.discountAmount || 0) > 0) && (
                  <button
                    type="button"
                    onClick={handleRemoveDiscount}
                    className="px-3 py-2.5 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/70 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleApplyCustom}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    Apply Discount ({discountType === 'flat' ? `- ${currentLocation.currency} ${flatAmount}` : `- ${percentValue}%`})
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};
