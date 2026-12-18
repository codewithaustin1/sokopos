import React, { useState, useRef, useEffect } from 'react';
import { X, Trash2, KeyRound, Loader2, ChevronDown } from 'lucide-react';
import { usePos } from '../context/PosContext';
import { CartItem } from '../types';
import { ModalOverlay } from './common/MotionPrimitives';
import { UserAvatar } from './common/UserAvatar';

interface VoidModalProps {
  isOpen: boolean;
  onClose: () => void;
  voidType: 'line_item' | 'cart_void';
  item?: CartItem | null;
  itemsToVoid: CartItem[];
  onConfirmVoid: () => void;
}

const COMMON_VOID_REASONS = [
  'Customer Changed Mind',
  'Wrong Item Scanned',
  'Customer Insufficient Funds',
  'Defective / Damaged Packaging',
  'Pricing Dispute / Discrepancy',
  'Operator Scan Error',
  'Customer Abandoned Cart',
  'Other Reason',
];

export const VoidModal: React.FC<VoidModalProps> = ({
  isOpen,
  onClose,
  voidType,
  item,
  itemsToVoid,
  onConfirmVoid,
}) => {
  const {
    currentCashier,
    currentLocation,
    verifyOperatorPin,
    recordVoid,
    showToast,
  } = usePos();

  const [selectedReason, setSelectedReason] = useState<string>(COMMON_VOID_REASONS[0]);
  const [customReason, setCustomReason] = useState<string>('');
  const [showOptionalReason, setShowOptionalReason] = useState<boolean>(false);
  const [operatorPin, setOperatorPin] = useState<string>('');
  const [isVerifyingPin, setIsVerifyingPin] = useState(false);
  const [pinError, setPinError] = useState<string>('');
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const lastVoidRef = useRef<{
    voidType: 'line_item' | 'cart_void';
    item?: CartItem | null;
    itemsToVoid: CartItem[];
  }>({ voidType, item, itemsToVoid });
  if (isOpen && itemsToVoid.length > 0) {
    lastVoidRef.current = { voidType, item, itemsToVoid };
  }
  const activeVoidType = isOpen ? voidType : lastVoidRef.current.voidType;
  const activeItem = isOpen ? item : lastVoidRef.current.item;
  const activeItemsToVoid = isOpen && itemsToVoid.length > 0 ? itemsToVoid : lastVoidRef.current.itemsToVoid;

  useEffect(() => {
    if (isOpen) {
      setOperatorPin('');
      setPinError('');
      setShowOptionalReason(false);
      setSelectedReason(COMMON_VOID_REASONS[0]);
      setCustomReason('');
      const focusTimer = setTimeout(() => {
        pinInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(focusTimer);
    } else {
      setOperatorPin('');
      setPinError('');
    }
  }, [isOpen]);

  const totalVoidAmount = activeItemsToVoid.reduce((sum, it) => {
    const discountedUnitPrice =
      it.discountType === 'flat'
        ? Math.max(0, it.unitPrice - (it.discountAmount || 0))
        : it.unitPrice * (1 - (it.discountPercent || 0) / 100);
    return sum + discountedUnitPrice * it.quantity;
  }, 0);

  const finalReason =
    selectedReason === 'Other Reason' && customReason.trim()
      ? customReason.trim()
      : selectedReason;

  const handleExecuteVoid = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isVerifyingPin) return;

    if (!operatorPin.trim()) {
      setPinError('Enter your login PIN to void.');
      pinInputRef.current?.focus();
      return;
    }

    setIsVerifyingPin(true);
    setPinError('');

    try {
      const verifyResult = await verifyOperatorPin(operatorPin);
      if (!verifyResult.success) {
        setPinError(verifyResult.error || 'Incorrect login PIN. Please try again.');
        setOperatorPin('');
        pinInputRef.current?.focus();
        return;
      }
    } catch {
      setPinError('Failed to verify login PIN. Please retry.');
      return;
    } finally {
      setIsVerifyingPin(false);
    }

    // Record the void attributed directly to the authenticated active operator
    recordVoid({
      voidType,
      items: itemsToVoid.map((i) => ({
        productId: i.productId,
        productName: i.productName,
        sku: i.sku,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        total: Number(
          (
            (i.discountType === 'flat'
              ? Math.max(0, i.unitPrice - (i.discountAmount || 0))
              : i.unitPrice * (1 - (i.discountPercent || 0) / 100)) * i.quantity
          ).toFixed(2)
        ),
      })),
      reason: finalReason,
      authorizingSupervisorId: currentCashier.id,
      authorizingSupervisorName: currentCashier.name,
      authorizingSupervisorRole: currentCashier.role,
    });

    onConfirmVoid();

    showToast(
      `${voidType === 'cart_void' ? 'Cart Void' : 'Line Void'} recorded (${currentCashier.name})`,
      'info'
    );

    onClose();
  };

  return (
    <ModalOverlay isOpen={isOpen} onBackdropClick={onClose}>
      <form
        onSubmit={handleExecuteVoid}
        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="bg-red-600 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center font-bold">
              <Trash2 className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-black">
                {activeVoidType === 'cart_void' ? 'Void Cart Items' : 'Void Added Product'}
              </h2>
              <p className="text-[11px] text-red-100">
                Enter your operator login PIN to confirm
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs">
          {/* Target items summary */}
          <div className="bg-slate-50 dark:bg-slate-950 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex justify-between items-center mb-1 text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">
              <span>
                {activeVoidType === 'cart_void'
                  ? `Cart Items (${activeItemsToVoid.length})`
                  : 'Item to Void'}
              </span>
              <span className="font-mono tabular-nums">
                Total: {currentLocation.currency} {totalVoidAmount.toFixed(2)}
              </span>
            </div>
            {activeItem ? (
              <div className="font-bold text-slate-800 dark:text-slate-100 text-sm truncate">
                {activeItem.quantity}x {activeItem.productName}
              </div>
            ) : (
              <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                {activeItemsToVoid.map((it) => (
                  <div
                    key={it.productId}
                    className="flex justify-between text-slate-700 dark:text-slate-300 font-medium"
                  >
                    <span className="truncate max-w-[240px]">
                      {it.quantity}x {it.productName}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {currentLocation.currency} {(it.unitPrice * it.quantity).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Operator Login PIN (Only required verification) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <UserAvatar
                  name={currentCashier.name}
                  displayName={currentCashier.displayName}
                  initials={currentCashier.initials}
                  avatarUrl={currentCashier.avatarUrl}
                  avatarColor={currentCashier.avatarColor}
                  size="xs"
                  roundedClassName="rounded-lg"
                />
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                    {currentCashier.displayName || currentCashier.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                    {currentCashier.code} · {currentCashier.role.replace('_', ' ')}
                  </div>
                </div>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                Active Operator
              </span>
            </div>

            <div>
              <label
                htmlFor="void-operator-pin-input"
                className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 mb-1.5"
              >
                <KeyRound className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                <span>Operator Login PIN *</span>
              </label>
              <input
                ref={pinInputRef}
                id="void-operator-pin-input"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={operatorPin}
                onChange={(e) => {
                  setOperatorPin(e.target.value);
                  setPinError('');
                }}
                placeholder="••••"
                className="w-full tracking-widest text-center text-lg font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl p-2.5 focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
              />
              {pinError && (
                <p className="text-xs text-red-600 dark:text-red-400 font-bold text-center mt-1.5 animate-shake">
                  {pinError}
                </p>
              )}
            </div>
          </div>

          {/* Optional Reason Toggle */}
          <div className="pt-1 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowOptionalReason((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition cursor-pointer"
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showOptionalReason ? 'rotate-180' : ''}`}
              />
              <span>Void reason (optional): {finalReason}</span>
            </button>

            {showOptionalReason && (
              <div className="mt-2 space-y-2">
                <select
                  value={selectedReason}
                  onChange={(e) => setSelectedReason(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-xs text-slate-800 dark:text-slate-100 font-medium focus:outline-none focus:border-red-500"
                >
                  {COMMON_VOID_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                {selectedReason === 'Other Reason' && (
                  <input
                    type="text"
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    placeholder="Enter optional reason for void..."
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-red-500"
                  />
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-slate-50 dark:bg-slate-950 p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2 justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isVerifyingPin}
            className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
          >
            {isVerifyingPin ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm Void</span>
              </>
            )}
          </button>
        </div>
      </form>
    </ModalOverlay>
  );
};
