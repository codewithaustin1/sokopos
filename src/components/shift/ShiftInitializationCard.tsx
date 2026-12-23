import React, { useEffect, useMemo, useState } from 'react';
import { Lock, AlignLeft, ChevronDown, AlertTriangle, Zap, CheckCircle2, X, ShieldCheck } from 'lucide-react';
import { usePos } from '../../context/PosContext';
import {
  computeShiftCashSummary,
  getVarianceApprovalLimit,
  requiresManagerVarianceApproval,
} from '../../utils/shiftCashControl';

interface ShiftInitializationCardProps {
  onSuccess?: () => void;
  className?: string;
}

const DENOMINATIONS = [
  { value: 1000, label: '1,000 Notes' },
  { value: 500, label: '500 Notes' },
  { value: 200, label: '200 Notes' },
  { value: 100, label: '100 Notes' },
  { value: 50, label: '50 Notes' },
  { value: 20, label: '20 Coins' },
  { value: 10, label: '10 Coins' },
  { value: 5, label: '5 Coins' },
  { value: 1, label: '1 Coins' },
];

const QUICK_FLOAT_PRESETS = [2000, 3000, 5000, 10000, 20000];

export const ShiftInitializationCard: React.FC<ShiftInitializationCardProps> = ({
  onSuccess,
  className = '',
}) => {
  const {
    currentLocation,
    currentCashier,
    currentUser,
    openShift,
    showToast,
    interruptedSession,
    resumeInterruptedShift,
    closeShift,
    transactions,
    verifyManagerOverridePin,
    soundFx,
  } = usePos();

  const [openingFloatInput, setOpeningFloatInput] = useState<string>('5000');
  const [openingNotes, setOpeningNotes] = useState<string>('');
  const [isDenomDrawerOpen, setIsDenomDrawerOpen] = useState<boolean>(false);
  const [isNotesDrawerOpen, setIsNotesDrawerOpen] = useState<boolean>(false);
  const [openDenoms, setOpenDenoms] = useState<Record<string, number>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isReconcilingInterrupted, setIsReconcilingInterrupted] = useState<boolean>(false);
  const [reconcileCountedInput, setReconcileCountedInput] = useState<string>('');
  const [reconcileNotes, setReconcileNotes] = useState<string>('');
  const [managerPinInput, setManagerPinInput] = useState<string>('');
  const [managerPinError, setManagerPinError] = useState<string | null>(null);
  const [isClosingInterrupted, setIsClosingInterrupted] = useState<boolean>(false);

  const currency = currentLocation?.currency || 'KES';
  const varianceApprovalLimit = useMemo(
    () => getVarianceApprovalLimit(currentLocation?.id || 'default'),
    [currentLocation?.id, isReconcilingInterrupted]
  );

  useEffect(() => {
    setIsReconcilingInterrupted(false);
    setReconcileCountedInput('');
    setReconcileNotes('');
    setManagerPinInput('');
    setManagerPinError(null);
  }, [interruptedSession?.id]);

  // Compute expected cash for the interrupted session using the shared formula
  const interruptedReconciliation = useMemo(() => {
    if (!interruptedSession) return null;
    return computeShiftCashSummary(interruptedSession, transactions);
  }, [interruptedSession, transactions]);

  const parsedReconcileCounted =
    reconcileCountedInput.trim() === '' ? null : Number(reconcileCountedInput);
  const isReconcileCountedValid =
    parsedReconcileCounted !== null &&
    Number.isFinite(parsedReconcileCounted) &&
    parsedReconcileCounted >= 0;
  const reconcileVariance =
    isReconcileCountedValid && interruptedReconciliation
      ? Number((parsedReconcileCounted! - interruptedReconciliation.expectedCash).toFixed(2))
      : null;
  const needsManagerPin =
    reconcileVariance !== null &&
    requiresManagerVarianceApproval(reconcileVariance, varianceApprovalLimit);

  const handleConfirmCloseInterrupted = async () => {
    if (!interruptedSession || !isReconcileCountedValid || isClosingInterrupted) {
      showToast('Please enter a valid counted cash amount to close this shift.', 'error');
      return;
    }
    if (reconcileVariance !== null && Math.abs(reconcileVariance) > 0.01 && !reconcileNotes.trim()) {
      showToast('Please add a brief note explaining the cash variance.', 'error');
      return;
    }

    let approvalTag = '';
    if (needsManagerPin) {
      if (!managerPinInput.trim()) {
        setManagerPinError(
          `Manager PIN required for variances above ${currency} ${varianceApprovalLimit.toLocaleString()}.`
        );
        return;
      }
      setIsClosingInterrupted(true);
      setManagerPinError(null);
      try {
        const res = await verifyManagerOverridePin(managerPinInput.trim());
        if (!res.success) {
          setManagerPinError(res.error || 'Invalid manager PIN. Please try again.');
          soundFx?.playError?.();
          setIsClosingInterrupted(false);
          return;
        }
        approvalTag = ` [Variance approved by ${res.managerName || 'Manager'}${res.managerRole ? ` (${res.managerRole.replace('_', ' ')})` : ''}]`;
      } catch (err: any) {
        setManagerPinError(err?.message || 'Could not verify manager PIN.');
        setIsClosingInterrupted(false);
        return;
      }
    } else {
      setIsClosingInterrupted(true);
    }

    try {
      const baseNote =
        reconcileNotes.trim() ||
        'Interrupted shift reconciled and closed with counted cash.';
      closeShift({
        closingCountedCash: Number(parsedReconcileCounted!.toFixed(2)),
        notes: `${baseNote}${approvalTag}`,
      });
      setIsReconcilingInterrupted(false);
      setReconcileCountedInput('');
      setReconcileNotes('');
      setManagerPinInput('');
      setManagerPinError(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to close interrupted shift', 'error');
    } finally {
      setIsClosingInterrupted(false);
    }
  };

  // Display operator details
  const operatorName = currentCashier?.name || currentUser?.name || 'Store Manager / Cashier';
  const rawRole = currentCashier?.role || currentUser?.role || 'cashier';
  const formattedRole = (() => {
    if (rawRole === 'super_admin') return 'Super Admin';
    if (rawRole === 'business_owner') return 'Business Owner';
    if (rawRole === 'manager') return 'Store Manager';
    if (rawRole === 'supervisor') return 'Shift Supervisor';
    return 'Cashier';
  })();
  const operatorInitials =
    currentCashier?.initials ||
    operatorName
      .split(' ')
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() ||
    'SM';
  const operatorCode = currentCashier?.code || '1001';

  const terminalLocation = currentLocation?.name || 'Garden City';
  const terminalName = currentLocation?.terminalName || 'Terminal 02 - PoS Register';

  const calculateDenomTotal = (denoms: Record<string, number>) => {
    return DENOMINATIONS.reduce((sum, item) => {
      const count = denoms[String(item.value)] || 0;
      return sum + count * item.value;
    }, 0);
  };

  const handleDenomChange = (valStr: string, count: number) => {
    const updated = { ...openDenoms, [valStr]: Math.max(0, count) };
    setOpenDenoms(updated);
    const total = calculateDenomTotal(updated);
    setOpeningFloatInput(String(total));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (interruptedSession) {
      soundFx?.playError?.();
      showToast(
        `Resolve Shift #${interruptedSession.shiftNumber} above (resume or reconcile & close) before opening a new shift.`,
        'warning'
      );
      return;
    }

    const floatAmount = parseFloat(openingFloatInput);
    if (isNaN(floatAmount) || floatAmount < 0) {
      showToast('Please enter a valid opening float amount.', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      openShift(
        floatAmount,
        openingNotes.trim() || undefined,
        Object.keys(openDenoms).length > 0 ? openDenoms : undefined,
        false // Block opening new shift until any interrupted shift is explicitly resolved
      );

      showToast(`Shift opened successfully with ${currency} ${floatAmount.toLocaleString()} float!`, 'success');
      if (onSuccess) {
        onSuccess();
      }
    } catch (err: any) {
      soundFx?.playError?.();
      showToast(err?.message || 'Could not open shift session', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const parsedFloat = parseFloat(openingFloatInput) || 0;

  return (
    <div
      className={`max-w-[410px] w-full bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200/90 dark:border-slate-800 overflow-hidden text-left ${className}`}
    >
      <div className="bg-gradient-to-b from-[#e8edf3] to-[#f4f7fa] dark:from-slate-950 dark:to-slate-900 pt-4 pb-3.5 px-5 text-center border-b border-slate-200/60 dark:border-slate-800">
        <img
          src="/assets/aistudio/padlock_b81826fe.png"
          alt="Padlock"
          className="w-8 h-8 mx-auto mb-1.5 object-contain"
        />
        <h2 className="text-base sm:text-lg font-black text-[#132c54] dark:text-slate-100 text-center tracking-tight">
          Open Shift &amp; Unlock Register
        </h2>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
          Shift session is closed. Enter your opening float to start selling.
        </p>
      </div>

      {/* Main Form Body */}
      <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-3 bg-white dark:bg-slate-900">
        {/* Interrupted Session Detected Callout */}
        {interruptedSession && (
          <div className="bg-amber-50/90 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl p-3 space-y-2 shadow-2xs">
            <div className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-black text-xs text-amber-950 dark:text-amber-100">
                    Interrupted Session: Shift #{interruptedSession.shiftNumber}
                  </span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-200/80 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                    Needs Resolution
                  </span>
                </div>
                <p className="text-[10px] text-amber-800 dark:text-amber-200 mt-1 leading-relaxed">
                  Operator: <strong>{interruptedSession.cashierName}</strong> • Opening Float: <strong>{currency} {interruptedSession.openingFloat.toLocaleString()}</strong>
                  {interruptedSession.cashDrops?.length > 0 && (
                    <>
                      {' '}• Cash Drops: <strong>{interruptedSession.cashDrops.length}</strong> ({currency}{' '}
                      {interruptedSession.cashDrops.reduce((sum, d) => sum + d.amount, 0).toLocaleString()})
                    </>
                  )}
                  {interruptedSession.expenses?.length > 0 && (
                    <>
                      {' '}• Expenses: <strong>{interruptedSession.expenses.length}</strong> ({currency}{' '}
                      {interruptedSession.expenses.reduce((sum, ex) => sum + ex.amount, 0).toLocaleString()})
                    </>
                  )}
                  .{' '}
                  {interruptedSession.interruptionReason === 'timeout'
                    ? 'This shift was interrupted after 15 minutes of inactivity. All opening float details, cash drops, expenses, sales, and attribution are preserved.'
                    : interruptedSession.interruptionReason === 'admin_action'
                    ? 'This shift was interrupted by an administrator sign-out. All opening float details, cash drops, expenses, sales, and attribution are preserved.'
                    : 'This shift was interrupted following an unexpected reload or restart. All recorded transactions and attribution are preserved.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                id="resume-interrupted-shift-btn"
                onClick={() => {
                  const ok = resumeInterruptedShift(interruptedSession.id);
                  if (ok) {
                    onSuccess?.();
                  }
                }}
                className="w-full py-2 px-2.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white font-bold text-[11px] rounded-lg shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3 h-3 fill-white text-white" />
                <span>Resume Shift #{interruptedSession.shiftNumber}</span>
              </button>

              <button
                type="button"
                id="reconcile-close-interrupted-btn"
                onClick={() => setIsReconcilingInterrupted((prev) => !prev)}
                className="w-full py-2 px-2.5 bg-slate-800 hover:bg-slate-900 active:bg-slate-950 text-white font-bold text-[11px] rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                <span>
                  {isReconcilingInterrupted ? 'Hide Reconciliation' : 'Reconcile & Close Previous'}
                </span>
              </button>
            </div>

            {isReconcilingInterrupted && interruptedReconciliation && (
              <div className="mt-2 pt-2.5 border-t border-amber-300/80 dark:border-amber-800/70 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-amber-950 dark:text-amber-100">
                    Cash Drawer Reconciliation
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsReconcilingInterrupted(false)}
                    className="p-1 rounded-md text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/50 cursor-pointer"
                    aria-label="Cancel reconciliation"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="bg-white/90 dark:bg-slate-900/90 border border-amber-200 dark:border-amber-800/60 rounded-lg p-2.5 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Opening Float</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {currency} {interruptedReconciliation.openingFloat.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Cash Sales</span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      + {currency} {interruptedReconciliation.cashSales.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  {interruptedReconciliation.cashRefunds > 0 && (
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>Cash Refunds</span>
                      <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                        - {currency} {interruptedReconciliation.cashRefunds.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Cash Drops ({interruptedReconciliation.dropCount})</span>
                    <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                      - {currency} {interruptedReconciliation.totalDrops.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span>Shift Expenses ({interruptedReconciliation.expenseCount})</span>
                    <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                      - {currency} {interruptedReconciliation.totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 mt-1 border-t border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
                    <span>Expected Cash</span>
                    <span className="font-mono tabular-nums">
                      {currency} {interruptedReconciliation.expectedCash.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="interrupted-counted-cash-input"
                    className="block text-[10px] font-bold uppercase tracking-wider text-amber-950 dark:text-amber-100 mb-1"
                  >
                    Counted Cash in Drawer
                  </label>
                  <div className="relative flex items-center bg-white dark:bg-slate-950 border border-amber-300 dark:border-amber-700 rounded-lg overflow-hidden focus-within:border-[#132c54] dark:focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-[#132c54]/10">
                    <span className="pl-2.5 pr-1 font-bold text-slate-400 text-[11px] select-none">
                      {currency}
                    </span>
                    <input
                      id="interrupted-counted-cash-input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={reconcileCountedInput}
                      onChange={(e) => setReconcileCountedInput(e.target.value)}
                      placeholder="Enter physical cash counted"
                      className="w-full py-2 pr-2.5 pl-1 text-sm font-bold bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal focus:outline-hidden"
                    />
                  </div>

                  {reconcileVariance !== null && (
                    <div
                      className={`mt-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-between border ${
                        reconcileVariance === 0
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                          : reconcileVariance > 0
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                      }`}
                    >
                      <span>
                        {reconcileVariance === 0
                          ? 'Drawer Balanced'
                          : reconcileVariance > 0
                          ? 'Cash Over'
                          : 'Cash Short'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {reconcileVariance > 0 ? '+' : ''}
                        {currency} {reconcileVariance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  )}
                </div>

                <input
                  type="text"
                  value={reconcileNotes}
                  onChange={(e) => setReconcileNotes(e.target.value)}
                  placeholder={
                    reconcileVariance !== null && Math.abs(reconcileVariance) > 0.01
                      ? 'Required: reason for cash variance'
                      : 'Optional closing note'
                  }
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-amber-200 dark:border-amber-800/70 rounded-lg text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:border-[#132c54] dark:focus:border-blue-500"
                />

                {needsManagerPin && (
                  <div className="bg-rose-50/90 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/70 rounded-lg p-2.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-900 dark:text-rose-200">
                      <ShieldCheck className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span>
                        Manager PIN required (over {currency} {varianceApprovalLimit.toLocaleString()} limit)
                      </span>
                    </div>
                    <input
                      id="interrupted-manager-pin-input"
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={managerPinInput}
                      onChange={(e) => {
                        setManagerPinInput(e.target.value);
                        setManagerPinError(null);
                      }}
                      placeholder="Enter manager / owner PIN"
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-700 rounded-lg text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-hidden focus:border-rose-600"
                    />
                    {managerPinError && (
                      <p className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">
                        {managerPinError}
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsReconcilingInterrupted(false)}
                    className="w-full py-2 px-2.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] rounded-lg border border-slate-300 dark:border-slate-700 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    id="confirm-close-interrupted-btn"
                    disabled={!isReconcileCountedValid || isClosingInterrupted}
                    onClick={() => void handleConfirmCloseInterrupted()}
                    className="w-full py-2 px-2.5 bg-[#132c54] hover:bg-[#0e2140] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-[11px] rounded-lg transition cursor-pointer"
                  >
                    {isClosingInterrupted ? 'Verifying...' : 'Confirm Close Shift'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Branch, Terminal & Operating Cashier Context */}
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-[#f8fafc] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 min-w-0">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
              Branch &amp; Terminal
            </div>
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
              {terminalLocation}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {terminalName}
            </div>
          </div>

          <div className="bg-[#f8fafc] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[11px] shrink-0">
              {operatorInitials}
            </div>
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-0.5">
                Operator
              </div>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {operatorName}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {formattedRole} • #{operatorCode}
              </div>
            </div>
          </div>
        </div>

        {/* Opening Cash Float Amount */}
        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
            OPENING FLOAT
          </label>
          <div className="relative flex items-center bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg overflow-hidden shadow-2xs focus-within:border-[#132c54] dark:focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-[#132c54]/10 dark:focus-within:ring-blue-500/20 transition">
            <span className="pl-3 pr-1 font-bold text-slate-400 dark:text-slate-500 text-xs select-none">
              {currency}
            </span>
            <input
              type="number"
              min="0"
              step="1"
              required
              value={openingFloatInput}
              onChange={(e) => setOpeningFloatInput(e.target.value)}
              placeholder="5000"
              className="w-full py-2 pr-3 pl-1 text-lg sm:text-xl font-bold bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-hidden"
            />
          </div>

          {/* Quick Floats Chips */}
          <div className="flex items-center gap-1 flex-wrap pt-1.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mr-0.5">Quick Floats:</span>
            {QUICK_FLOAT_PRESETS.map((preset) => {
              const isSelected = openingFloatInput === String(preset);
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setOpeningFloatInput(String(preset))}
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer ${
                    isSelected
                      ? 'bg-[#132c54] dark:bg-blue-600 border-[#132c54] dark:border-blue-600 text-white shadow-2xs'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-2xs'
                  }`}
                >
                  {currency} {preset.toLocaleString()}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Denomination Counter Collapsible */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <button
            type="button"
            onClick={() => setIsDenomDrawerOpen(!isDenomDrawerOpen)}
            className="w-full py-2 px-3 bg-[#f1f5f9] dark:bg-slate-800/80 border-b border-transparent hover:bg-[#e9eff5] dark:hover:bg-slate-800 flex items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer"
          >
            <div className="flex items-center gap-1.5">
              <AlignLeft className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Denomination (Optional)</span>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-150 ${
                isDenomDrawerOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isDenomDrawerOpen && (
            <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Count notes and coins. The total will automatically calculate into the opening float.
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {DENOMINATIONS.map((d) => (
                  <div key={d.value} className="bg-[#f8fafc] dark:bg-slate-950 p-1.5 rounded-md border border-slate-200 dark:border-slate-800">
                    <div className="text-[9px] font-bold text-slate-500 dark:text-slate-400 mb-1">{d.label}</div>
                    <input
                      type="number"
                      min="0"
                      value={openDenoms[String(d.value)] || ''}
                      onChange={(e) => handleDenomChange(String(d.value), parseInt(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-bold text-right text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-[#132c54] dark:focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Opening Notes Collapsible */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <button
            type="button"
            onClick={() => setIsNotesDrawerOpen(!isNotesDrawerOpen)}
            className="w-full py-2 px-3 bg-[#f1f5f9] dark:bg-slate-800/80 border-b border-transparent hover:bg-[#e9eff5] dark:hover:bg-slate-800 flex items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer"
          >
            <div className="flex items-center gap-1.5">
              <AlignLeft className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Opening Notes (Optional)</span>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-150 ${
                isNotesDrawerOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {isNotesDrawerOpen && (
            <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
              <input
                type="text"
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
                placeholder="e.g. Standard morning float received from supervisor"
                className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-hidden focus:border-[#132c54] dark:focus:border-blue-500 transition"
              />
            </div>
          )}
        </div>

        {/* Action Button: Deep Navy Blue (Blocked until interrupted shift is resolved) */}
        <div className="space-y-1.5">
          {interruptedSession && (
            <p className="text-[11px] text-amber-800 dark:text-amber-300 text-center font-medium">
              Resume or reconcile Shift #{interruptedSession.shiftNumber} above before opening a new shift.
            </p>
          )}
          <button
            type="submit"
            disabled={Boolean(interruptedSession) || isSubmitting}
            className="w-full py-2.5 px-3.5 bg-[#132c54] hover:bg-[#0e2140] active:bg-[#0a1830] disabled:opacity-50 disabled:cursor-not-allowed dark:bg-blue-600 dark:hover:bg-blue-700 text-white font-bold rounded-xl shadow-md transition flex items-center justify-center gap-1.5 text-xs sm:text-[13px] cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5 text-white" />
            <span>
              {interruptedSession
                ? 'Resolve Interrupted Shift First'
                : `Open Shift (${currency} ${parsedFloat.toLocaleString()})`}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
