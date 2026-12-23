import React, { useEffect, useMemo, useState } from 'react';
import {
  LogOut,
  AlertTriangle,
  X,
  ShieldAlert,
  ShoppingBag,
  CheckCircle2,
  ShieldCheck,
  PauseCircle,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { isSuperAdminEmail } from '../data/initialData';
import { ModalOverlay } from './common/MotionPrimitives';
import { UserAvatar } from './common/UserAvatar';
import {
  computeShiftCashSummary,
  getVarianceApprovalLimit,
  requiresManagerVarianceApproval,
} from '../utils/shiftCashControl';

interface SignOutConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SignOutConfirmModal: React.FC<SignOutConfirmModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    currentUser,
    currentBusiness,
    currentLocation,
    logout,
    forceLogoutSession,
    closeShift,
    transactions,
    verifyManagerOverridePin,
    showToast,
    activeShift,
    isDemoSession,
    isAuthTransitioning,
    soundFx,
  } = usePos();
  const { cart, cartTotal } = useCheckout();

  const isShiftOpen = Boolean(activeShift && activeShift.status === 'open');
  const currency = currentLocation?.currency || 'KES';

  const [mode, setMode] = useState<'confirm' | 'count'>('confirm');
  const [countedCashInput, setCountedCashInput] = useState('');
  const [closingNote, setClosingNote] = useState('');
  const [managerPin, setManagerPin] = useState('');
  const [managerPinError, setManagerPinError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode('confirm');
      setCountedCashInput('');
      setClosingNote('');
      setManagerPin('');
      setManagerPinError(null);
      setIsProcessing(false);
    }
  }, [isOpen]);

  const varianceLimit = useMemo(
    () => getVarianceApprovalLimit(currentLocation?.id || 'default'),
    [currentLocation?.id, isOpen, mode]
  );

  const shiftSummary = useMemo(() => {
    if (!activeShift || !isShiftOpen) return null;
    return computeShiftCashSummary(activeShift, transactions);
  }, [activeShift, isShiftOpen, transactions]);

  const parsedCounted = countedCashInput.trim() === '' ? null : Number(countedCashInput);
  const isCountValid = parsedCounted !== null && Number.isFinite(parsedCounted) && parsedCounted >= 0;
  const variance =
    isCountValid && shiftSummary
      ? Number((parsedCounted! - shiftSummary.expectedCash).toFixed(2))
      : null;
  const needsManagerPin =
    variance !== null && requiresManagerVarianceApproval(variance, varianceLimit);

  const handleConfirmDirectSignOut = () => {
    if (isAuthTransitioning || isProcessing) return;
    const success = logout();
    if (success) {
      onClose();
    }
  };

  const handleLeaveInterruptedSignOut = () => {
    if (isAuthTransitioning || isProcessing) return;
    forceLogoutSession(
      'admin_action',
      currentUser?.email,
      'Manual sign-out with open shift marked interrupted (cash count deferred).'
    );
    onClose();
  };

  const handleCountAndCloseSignOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isShiftOpen || !activeShift || !isCountValid || isProcessing || isAuthTransitioning) {
      showToast('Enter a valid physical cash count before closing your shift.', 'error');
      return;
    }

    if (variance !== null && Math.abs(variance) > 0.01 && !closingNote.trim()) {
      showToast('Add a brief note explaining the cash variance.', 'error');
      return;
    }

    let approvalTag = '';
    if (needsManagerPin) {
      if (!managerPin.trim()) {
        setManagerPinError(
          `Manager PIN required for variances above ${currency} ${varianceLimit.toLocaleString()}.`
        );
        return;
      }
      setIsProcessing(true);
      setManagerPinError(null);
      try {
        const res = await verifyManagerOverridePin(managerPin.trim());
        if (!res.success) {
          setManagerPinError(res.error || 'Invalid manager PIN. Please try again.');
          soundFx?.playError?.();
          setIsProcessing(false);
          return;
        }
        approvalTag = ` [Variance approved by ${res.managerName || 'Manager'}${res.managerRole ? ` (${res.managerRole.replace('_', ' ')})` : ''}]`;
      } catch (err: any) {
        setManagerPinError(err?.message || 'Could not verify manager PIN.');
        setIsProcessing(false);
        return;
      }
    } else {
      setIsProcessing(true);
    }

    try {
      const noteText =
        closingNote.trim() || 'Shift counted and closed during operator sign-out.';
      closeShift({
        closingCountedCash: Number(parsedCounted!.toFixed(2)),
        notes: `${noteText}${approvalTag}`,
      });
      const success = logout();
      if (success) {
        onClose();
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not close shift before sign-out.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <ModalOverlay
      isOpen={Boolean(isOpen && currentUser)}
      onBackdropClick={onClose}
      containerClassName="fixed inset-0 z-[110] flex items-center justify-center p-4"
      backdropClassName="bg-slate-950/65 dark:bg-slate-950/80 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-md"
    >
      {currentUser && (
        <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col">
          {/* Header */}
          <div className="bg-slate-900 dark:bg-slate-950 px-6 py-4 text-white flex items-center justify-between transition-colors border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl border bg-red-500/20 text-red-400 border-red-500/30">
                <LogOut className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">
                  {mode === 'count' ? 'Count Cash & Sign Out' : 'Sign out of your till?'}
                </h3>
                <p className="text-[11px] text-slate-300 dark:text-slate-400">
                  {mode === 'count'
                    ? `Close Shift #${activeShift?.shiftNumber} cleanly before signing out`
                    : 'Check your open shift and unfinished basket before leaving'}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
            {mode === 'confirm' ? (
              <>
                {/* Active User Card */}
                <div className="bg-slate-50 dark:bg-slate-950/70 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
                  <UserAvatar
                    name={currentUser.name}
                    displayName={currentUser.displayName}
                    initials={currentUser.initials}
                    avatarUrl={currentUser.avatarUrl}
                    avatarColor={
                      currentUser.avatarColor ||
                      (currentUser.role === 'super_admin' && !isDemoSession
                        ? 'bg-slate-800'
                        : 'bg-blue-600')
                    }
                    size="lg"
                    roundedClassName="rounded-lg"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-800 dark:text-slate-100 truncate">
                        {currentUser.displayName || currentUser.name}
                      </span>
                      <span className="text-[11px] capitalize font-medium text-slate-500 dark:text-slate-400">
                        ·{' '}
                        {currentUser.role === 'super_admin'
                          ? isDemoSession
                            ? 'Store Manager'
                            : 'Platform Support'
                          : currentUser.role.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {isSuperAdminEmail(currentUser.email) ? 'support@sokopos.co.ke' : currentUser.email}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {currentBusiness.name} · {currentLocation.name}
                    </div>
                  </div>
                </div>

                {/* Active Shift Notice */}
                {isShiftOpen && activeShift && (
                  <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl p-3.5 space-y-2">
                    <div className="flex items-start gap-2.5">
                      <div className="p-1.5 bg-amber-100 dark:bg-amber-900/60 rounded-lg text-amber-700 dark:text-amber-300 shrink-0 mt-0.5">
                        <ShieldAlert className="w-4 h-4" />
                      </div>
                      <div className="text-xs text-amber-900 dark:text-amber-200 flex-1">
                        <div className="font-bold text-xs text-amber-950 dark:text-amber-100 font-mono tabular-nums">
                          Shift #{activeShift.shiftNumber} is still open
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300/90 mt-1">
                          Count the drawer cash to close this shift accurately, or leave it marked as interrupted so <span className="font-bold">{activeShift.cashierName}</span> or a manager can resume or reconcile it later.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {cart.length > 0 ? (
                  <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl p-3.5 flex items-start gap-3">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-900 dark:text-amber-200">
                      <div className="font-bold mb-1 flex items-center gap-1.5 tabular-nums">
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>Unfinished customer basket ({cart.length} item{cart.length > 1 ? 's' : ''})</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300/90">
                        You still have <span className="font-bold tabular-nums">{cart.length} item{cart.length > 1 ? 's' : ''}</span> totaling{' '}
                        <span className="font-bold font-mono tabular-nums">{currency} {cartTotal.toLocaleString()}</span> in
                        the basket. Signing out now will clear this unfinished sale.
                      </p>
                    </div>
                  </div>
                ) : !isShiftOpen ? (
                  <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Your shift is closed and no customer items are waiting in the basket. You can sign out safely now.
                  </div>
                ) : null}

                {/* Action Buttons */}
                {isShiftOpen ? (
                  <div className="pt-1 space-y-2">
                    <button
                      type="button"
                      id="signout-count-cash-btn"
                      onClick={() => setMode('count')}
                      className="w-full min-h-[44px] bg-[#132c54] hover:bg-[#0e2140] text-white text-xs font-bold px-4 py-2.5 rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Count Cash &amp; Close Shift</span>
                    </button>

                    <button
                      type="button"
                      id="signout-mark-interrupted-btn"
                      disabled={isAuthTransitioning}
                      onClick={handleLeaveInterruptedSignOut}
                      className="w-full min-h-[44px] bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <PauseCircle className="w-4 h-4 shrink-0" />
                      <span>
                        {isAuthTransitioning ? 'Signing out...' : 'Mark Shift Interrupted & Sign Out'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={onClose}
                      className="w-full min-h-[40px] px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                    >
                      Stay on till
                    </button>
                  </div>
                ) : (
                  <div className="pt-2 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-[44px] px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer whitespace-nowrap"
                    >
                      Stay on till
                    </button>

                    <button
                      type="button"
                      id="confirm-signout-btn"
                      disabled={isAuthTransitioning}
                      onClick={handleConfirmDirectSignOut}
                      className="min-h-[44px] bg-red-600 hover:bg-red-700 active:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold px-5 py-2 rounded-xl transition shadow-xs flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>{isAuthTransitioning ? 'Signing out...' : 'Sign out now'}</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              shiftSummary && (
                <form onSubmit={(e) => void handleCountAndCloseSignOut(e)} className="space-y-3.5">
                  <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Opening Float</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {currency} {shiftSummary.openingFloat.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Cash Sales</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        + {currency} {shiftSummary.cashSales.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    {shiftSummary.cashRefunds > 0 && (
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>Cash Refunds</span>
                        <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                          - {currency} {shiftSummary.cashRefunds.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Cash Drops ({shiftSummary.dropCount})</span>
                      <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                        - {currency} {shiftSummary.totalDrops.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Shift Expenses ({shiftSummary.expenseCount})</span>
                      <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                        - {currency} {shiftSummary.totalExpenses.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1.5 mt-1 border-t border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
                      <span>Expected Cash</span>
                      <span className="font-mono tabular-nums">
                        {currency} {shiftSummary.expectedCash.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="signout-counted-cash-input"
                      className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-1"
                    >
                      Counted Cash in Drawer
                    </label>
                    <div className="relative flex items-center bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl overflow-hidden focus-within:border-[#132c54] dark:focus-within:border-blue-500">
                      <span className="pl-3 pr-1 font-bold text-slate-400 text-xs select-none">
                        {currency}
                      </span>
                      <input
                        id="signout-counted-cash-input"
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        autoFocus
                        value={countedCashInput}
                        onChange={(e) => setCountedCashInput(e.target.value)}
                        placeholder="Enter physical cash counted"
                        className="w-full py-2.5 pr-3 pl-1 text-base font-bold bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:text-xs placeholder:font-normal focus:outline-hidden"
                      />
                    </div>

                    {variance !== null && (
                      <div
                        className={`mt-2 px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between border ${
                          variance === 0
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                            : variance > 0
                            ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70'
                            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                        }`}
                      >
                        <span>
                          {variance === 0
                            ? 'Drawer Balanced'
                            : variance > 0
                            ? 'Cash Over'
                            : 'Cash Short'}
                        </span>
                        <span className="font-mono tabular-nums">
                          {variance > 0 ? '+' : ''}
                          {currency} {variance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    )}
                  </div>

                  <input
                    type="text"
                    value={closingNote}
                    onChange={(e) => setClosingNote(e.target.value)}
                    placeholder={
                      variance !== null && Math.abs(variance) > 0.01
                        ? 'Required: reason for cash variance'
                        : 'Optional closing note'
                    }
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:border-[#132c54] dark:focus:border-blue-500"
                  />

                  {needsManagerPin && (
                    <div className="bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/70 rounded-xl p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-rose-900 dark:text-rose-200">
                        <ShieldCheck className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>
                          Manager PIN required (over {currency} {varianceLimit.toLocaleString()} limit)
                        </span>
                      </div>
                      <input
                        id="signout-manager-pin-input"
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        value={managerPin}
                        onChange={(e) => {
                          setManagerPin(e.target.value);
                          setManagerPinError(null);
                        }}
                        placeholder="Enter manager / owner PIN"
                        className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-700 rounded-lg text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-hidden focus:border-rose-600"
                      />
                      {managerPinError && (
                        <p className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">
                          {managerPinError}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="pt-1 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setMode('confirm')}
                      className="min-h-[44px] px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      id="confirm-count-close-signout-btn"
                      disabled={!isCountValid || isProcessing || isAuthTransitioning}
                      className="min-h-[44px] px-5 py-2 rounded-xl bg-[#132c54] hover:bg-[#0e2140] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold transition cursor-pointer"
                    >
                      {isProcessing ? 'Closing...' : 'Close Shift & Sign Out'}
                    </button>
                  </div>
                </form>
              )
            )}
          </div>
        </div>
      )}
    </ModalOverlay>
  );
};
