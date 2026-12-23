import React, { useState, useMemo, useEffect } from 'react';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Coins,
  Banknote,
  Lock,
  History,
  Calculator,
  ArrowDownRight,
  ArrowUpRight,
  X,
  Search,
  Cloud,
  CloudOff,
  RefreshCw,
  BellRing,
  Mail,
  MessageSquare,
  Send,
  Loader2,
  Download,
  ShieldCheck,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { ShiftSession, ExpenseCategory } from '../types';
import { ShiftReconciliationSlipModal } from './ShiftReconciliationSlipModal';
import { ShiftInitializationCard } from './shift/ShiftInitializationCard';
import { ShiftStatusBanner } from './shift/ShiftStatusBanner';
import { ShiftSummarySettingsModal } from './shifts/ShiftSummarySettingsModal';
import {
  DEFAULT_VARIANCE_APPROVAL_LIMIT,
  computeShiftCashSummary,
  getVarianceApprovalLimit,
  requiresManagerVarianceApproval,
  setVarianceApprovalLimit,
} from '../utils/shiftCashControl';
import {
  buildDailyEodSnapshot,
  buildShiftSummarySnapshotFromShift,
  buildWhatsAppShareUrl,
} from '../utils/shiftSummaryFormatter';
import {
  FlipList,
  FlipItem,
  FlipTableBody,
  FlipTableRow,
  ModalOverlay,
} from './common/MotionPrimitives';

const DENOMINATIONS = [
  { value: 1000, label: '1,000 Notes', type: 'note' },
  { value: 500, label: '500 Notes', type: 'note' },
  { value: 200, label: '200 Notes', type: 'note' },
  { value: 100, label: '100 Notes', type: 'note' },
  { value: 50, label: '50 Notes', type: 'note' },
  { value: 20, label: '20 Coins', type: 'coin' },
  { value: 10, label: '10 Coins', type: 'coin' },
  { value: 5, label: '5 Coins', type: 'coin' },
  { value: 1, label: '1 Coins', type: 'coin' },
];

const VARIANCE_REASON_CHIPS = [
  'Rounding / loose coins',
  'Change error',
  'Unlogged petty cash',
  'M-Pesa mix-up',
  'Prior shift carryover',
];

const DEFAULT_SAFE_DROP_THRESHOLD = 15000;

const escapeCsvField = (value: string | number | undefined | null): string => {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const ShiftManagementView: React.FC = () => {
  const {
    currentBusiness,
    currentLocation,
    currentCashier,
    systemUsers,
    activeShift,
    interruptedSession,
    shiftHistory,
    resumeInterruptedShift,
    recordCashDrop,
    recordShiftExpense,
    closeShift,
    transactions,
    setCurrentCashier,
    setIsPinLocked,
    showToast,
    isOnline,
    syncStatus,
    triggerCloudSync,
    pendingOfflineCount,
    goodsReceivedNotes,
    stocktakeAudits,
    shiftSummaryDispatches,
    refreshRetailOpsData,
    sendShiftSummaryEmail,
    verifyManagerOverridePin,
    can,
    isSuperAdmin,
    t,
  } = usePos();

  useEffect(() => {
    refreshRetailOpsData(false).catch(() => {});
  }, [refreshRetailOpsData]);

  const currency = currentLocation.currency || 'KES';

  // Sub-tabs: 'active' | 'history'
  const [activeTab, setActiveTab] = useState<'current' | 'history'>('current');

  // Mid-Shift Cash Drop Modal State
  const [isDropModalOpen, setIsDropModalOpen] = useState<boolean>(false);
  const [dropAmount, setDropAmount] = useState<string>('');
  const [dropReason, setDropReason] = useState<string>('Mid-day cash safe drop');
  const [dropAuthorizedBy, setDropAuthorizedBy] = useState<string>('Store Manager');
  const [dropEnvelope, setDropEnvelope] = useState<string>('');
  const [dropWarningConfirmed, setDropWarningConfirmed] = useState<boolean>(false);

  // Petty Cash / Drawer Expense Modal State
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState<boolean>(false);
  const [expenseAmount, setExpenseAmount] = useState<string>('');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('supplies');
  const [expenseDescription, setExpenseDescription] = useState<string>('');
  const [expensePayee, setExpensePayee] = useState<string>('');
  const [expenseApprovedBy, setExpenseApprovedBy] = useState<string>('Store Manager');
  const [expenseReceiptRef, setExpenseReceiptRef] = useState<string>('');

  // End of Shift Reconciliation Modal State
  const [isCloseModalOpen, setIsCloseModalOpen] = useState<boolean>(false);
  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [nextShiftFloatInput, setNextShiftFloatInput] = useState<string>('');
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [handoverCashierId, setHandoverCashierId] = useState<string>('');
  const [closeDenoms, setCloseDenoms] = useState<Record<string, number>>({});
  const [isCloseDenomActive, setIsCloseDenomActive] = useState<boolean>(true);
  const [closeManagerPin, setCloseManagerPin] = useState<string>('');
  const [closeManagerPinError, setCloseManagerPinError] = useState<string | null>(null);
  const [isVerifyingClosePin, setIsVerifyingClosePin] = useState<boolean>(false);

  // Branch-local Manager Variance Approval Limit (default KES 500)
  const [varianceApprovalLimit, setVarianceApprovalLimitState] = useState<number>(() =>
    getVarianceApprovalLimit(currentLocation.id)
  );
  const [isEditingVarianceLimit, setIsEditingVarianceLimit] = useState<boolean>(false);
  const [varianceLimitDraft, setVarianceLimitDraft] = useState<string>('');

  useEffect(() => {
    setVarianceApprovalLimitState(getVarianceApprovalLimit(currentLocation.id));
  }, [currentLocation.id]);

  const handleSaveVarianceLimit = () => {
    const parsed = parseFloat(varianceLimitDraft);
    const nextVal = Number.isNaN(parsed) || parsed < 0 ? DEFAULT_VARIANCE_APPROVAL_LIMIT : Math.round(parsed);
    setVarianceApprovalLimitState(nextVal);
    setVarianceApprovalLimit(currentLocation.id, nextVal);
    setIsEditingVarianceLimit(false);
    showToast(`Manager PIN limit set to ${currency} ${nextVal.toLocaleString()} variance`, 'success');
  };

  // Branch-local Safe Drop Threshold Nudge (no schema change)
  const thresholdStorageKey = `sokopos_safe_drop_threshold_${currentLocation.id}`;
  const [safeDropThreshold, setSafeDropThreshold] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(`sokopos_safe_drop_threshold_${currentLocation.id}`);
      if (saved !== null) {
        const parsed = parseFloat(saved);
        if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SAFE_DROP_THRESHOLD;
  });
  const [isEditingThreshold, setIsEditingThreshold] = useState<boolean>(false);
  const [thresholdDraft, setThresholdDraft] = useState<string>('');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(thresholdStorageKey);
      if (saved !== null) {
        const parsed = parseFloat(saved);
        if (!Number.isNaN(parsed) && parsed >= 0) {
          setSafeDropThreshold(parsed);
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    setSafeDropThreshold(DEFAULT_SAFE_DROP_THRESHOLD);
  }, [thresholdStorageKey]);

  const handleSaveSafeDropThreshold = () => {
    const parsed = parseFloat(thresholdDraft);
    const nextVal = Number.isNaN(parsed) || parsed < 0 ? 0 : Math.round(parsed);
    setSafeDropThreshold(nextVal);
    try {
      window.localStorage.setItem(thresholdStorageKey, String(nextVal));
    } catch {
      // ignore storage errors
    }
    setIsEditingThreshold(false);
    showToast(
      nextVal > 0
        ? `Safe-drop alert set to ${currency} ${nextVal.toLocaleString()}`
        : 'Safe-drop alert turned off for this branch',
      'success'
    );
  };

  // Reconciliation Slip Modal State
  const [selectedSlipShift, setSelectedSlipShift] = useState<ShiftSession | null>(null);
  const [isSlipModalOpen, setIsSlipModalOpen] = useState<boolean>(false);
  const [isMidShiftAuditSlip, setIsMidShiftAuditSlip] = useState<boolean>(false);

  // Search & Variance Filters in History
  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');
  const [historyVarianceFilter, setHistoryVarianceFilter] = useState<'all' | 'balanced' | 'short' | 'over'>('all');
  const [isSummarySettingsOpen, setIsSummarySettingsOpen] = useState<boolean>(false);
  const [isSendingDailyEod, setIsSendingDailyEod] = useState<boolean>(false);
  const [sendingShiftId, setSendingShiftId] = useState<string | null>(null);

  // Calculate live statistics for active (or interrupted) shift using shared formula
  const closingTargetShift = activeShift || interruptedSession;
  const liveStats = useMemo(() => {
    if (!closingTargetShift) return null;
    return computeShiftCashSummary(closingTargetShift, transactions);
  }, [closingTargetShift, transactions]);

  // Denomination calculators
  const calculateDenomTotal = (denoms: Record<string, number>) => {
    return DENOMINATIONS.reduce((sum, item) => {
      const count = denoms[String(item.value)] || 0;
      return sum + count * item.value;
    }, 0);
  };

  const handleCloseDenomChange = (valStr: string, count: number) => {
    const updated = { ...closeDenoms, [valStr]: Math.max(0, count) };
    setCloseDenoms(updated);
    const total = calculateDenomTotal(updated);
    setCountedCashInput(String(total));
  };

  // Submit Cash Drop
  const handleDropSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(dropAmount);
    if (isNaN(amount) || amount <= 0) {
      showToast('Please enter a valid cash drop amount.', 'error');
      return;
    }

    if (liveStats && amount > liveStats.expectedCash && !dropWarningConfirmed) {
      setDropWarningConfirmed(true);
      showToast(
        `Drop amount exceeds expected drawer cash (${currency} ${liveStats.expectedCash.toFixed(2)}). Click Confirm again to proceed.`,
        'info'
      );
      return;
    }

    recordCashDrop(amount, dropReason, dropAuthorizedBy, dropEnvelope);
    setDropAmount('');
    setDropEnvelope('');
    setDropWarningConfirmed(false);
    setIsDropModalOpen(false);
  };

  // Submit Petty Cash Expense
  const handleExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(expenseAmount);
    if (isNaN(amount) || amount <= 0) {
      showToast('Please enter a valid expense amount.', 'error');
      return;
    }
    if (!expenseDescription.trim()) {
      showToast('Please specify an expense purpose or description.', 'error');
      return;
    }
    if (!expensePayee.trim()) {
      showToast('Please specify the recipient or vendor name.', 'error');
      return;
    }

    recordShiftExpense({
      amount,
      category: expenseCategory,
      description: expenseDescription,
      payee: expensePayee,
      approvedBy: expenseApprovedBy,
      receiptRef: expenseReceiptRef,
    });

    setExpenseAmount('');
    setExpenseDescription('');
    setExpensePayee('');
    setExpenseReceiptRef('');
    setIsExpenseModalOpen(false);
  };

  // Open Close Shift Modal
  const handleStartCloseShift = () => {
    if (!liveStats || !closingTargetShift) return;
    setCountedCashInput('');
    setNextShiftFloatInput(String(closingTargetShift.openingFloat));
    setCloseDenoms({});
    setClosingNotes('');
    setCloseManagerPin('');
    setCloseManagerPinError(null);
    setIsCloseModalOpen(true);
  };

  // Submit Shift Close (with Manager PIN enforcement when |variance| > branch limit)
  const handleConfirmCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifyingClosePin) return;
    const counted = parseFloat(countedCashInput);
    if (isNaN(counted) || counted < 0) {
      showToast('Please enter the physical cash count in drawer.', 'error');
      return;
    }

    const variance = liveStats ? counted - liveStats.expectedCash : 0;
    const rawNote = closingNotes.trim();
    if (Math.abs(variance) > 0.01 && !rawNote) {
      showToast('Please select a variance reason or add a closing note.', 'error');
      return;
    }

    let approvalTag = '';
    if (requiresManagerVarianceApproval(variance, varianceApprovalLimit)) {
      if (!closeManagerPin.trim()) {
        setCloseManagerPinError(
          `Manager PIN required for variances above ${currency} ${varianceApprovalLimit.toLocaleString()}.`
        );
        return;
      }
      setIsVerifyingClosePin(true);
      setCloseManagerPinError(null);
      try {
        const res = await verifyManagerOverridePin(closeManagerPin.trim());
        if (!res.success) {
          setCloseManagerPinError(res.error || 'Invalid manager PIN. Please try again.');
          setIsVerifyingClosePin(false);
          return;
        }
        approvalTag = ` [Variance approved by ${res.managerName || 'Manager'}${res.managerRole ? ` (${res.managerRole.replace('_', ' ')})` : ''}]`;
      } catch (err: any) {
        setCloseManagerPinError(err?.message || 'Could not verify manager PIN.');
        setIsVerifyingClosePin(false);
        return;
      } finally {
        setIsVerifyingClosePin(false);
      }
    }

    const parsedNextFloat = parseFloat(nextShiftFloatInput);
    const hasFloatSplit =
      nextShiftFloatInput.trim() !== '' && !Number.isNaN(parsedNextFloat) && parsedNextFloat >= 0;
    const keptFloat = hasFloatSplit ? Math.min(counted, Math.max(0, parsedNextFloat)) : 0;
    const depositToSafe = hasFloatSplit ? Math.max(0, Number((counted - keptFloat).toFixed(2))) : 0;
    const splitSummary = hasFloatSplit
      ? `Safe deposit: ${currency} ${depositToSafe.toFixed(2)} · Next float kept: ${currency} ${keptFloat.toFixed(2)}`
      : '';
    const finalNote = [rawNote, splitSummary].filter(Boolean).join(' | ') + approvalTag;

    try {
      const closed = closeShift({
        closingCountedCash: counted,
        notes: finalNote.trim() || undefined,
        denominations: Object.keys(closeDenoms).length > 0 ? closeDenoms : undefined,
        handoverToCashierId: handoverCashierId || undefined,
      });

      setIsCloseModalOpen(false);
      setCloseManagerPin('');
      setCloseManagerPinError(null);
      // Immediately open the Z-Reconciliation Slip
      setSelectedSlipShift(closed);
      setIsMidShiftAuditSlip(false);
      setIsSlipModalOpen(true);

      // Edge Case 2: Outgoing session is closed and attributed; if handed over, prepare terminal for incoming operator
      if (handoverCashierId) {
        const nextCashier = systemUsers.find((u) => u.id === handoverCashierId);
        if (nextCashier) {
          setCurrentCashier(nextCashier);
          setIsPinLocked(true);
        }
      }
    } catch (err) {
      showToast('Error closing shift: ' + (err as Error).message, 'error');
    }
  };

  // Open Mid-Shift Audit (X-Report)
  const handleOpenMidShiftSlip = () => {
    if (!activeShift || !liveStats) return;
    const currentShiftState: ShiftSession = {
      ...activeShift,
      cashSales: liveStats.cashSales,
      cashRefunds: liveStats.cashRefunds,
      mpesaSales: liveStats.mpesaSales,
      cardSales: liveStats.cardSales,
      totalSales: liveStats.totalSales,
      transactionCount: liveStats.transactionCount,
      expectedCash: liveStats.expectedCash,
    };
    setSelectedSlipShift(currentShiftState);
    setIsMidShiftAuditSlip(true);
    setIsSlipModalOpen(true);
  };

  // Search-filtered history + variance counts
  const searchMatchedHistory = useMemo(() => {
    return shiftHistory.filter((s) => {
      if (!historySearchQuery.trim()) return true;
      const q = historySearchQuery.toLowerCase();
      return (
        s.shiftNumber.toLowerCase().includes(q) ||
        s.cashierName.toLowerCase().includes(q) ||
        s.terminalName.toLowerCase().includes(q) ||
        (s.closingNotes && s.closingNotes.toLowerCase().includes(q))
      );
    });
  }, [shiftHistory, historySearchQuery]);

  const historyCounts = useMemo(() => {
    let balanced = 0;
    let short = 0;
    let over = 0;
    for (const s of searchMatchedHistory) {
      const v = s.cashVariance !== undefined ? s.cashVariance : 0;
      if (Math.abs(v) < 0.01) balanced += 1;
      else if (v < 0) short += 1;
      else over += 1;
    }
    return {
      all: searchMatchedHistory.length,
      balanced,
      short,
      over,
    };
  }, [searchMatchedHistory]);

  const filteredHistory = useMemo(() => {
    return searchMatchedHistory.filter((s) => {
      const v = s.cashVariance !== undefined ? s.cashVariance : 0;
      if (historyVarianceFilter === 'balanced') return Math.abs(v) < 0.01;
      if (historyVarianceFilter === 'short') return v <= -0.01;
      if (historyVarianceFilter === 'over') return v >= 0.01;
      return true;
    });
  }, [searchMatchedHistory, historyVarianceFilter]);

  const historySummary = useMemo(() => {
    let totalSales = 0;
    let totalDrops = 0;
    let netVariance = 0;
    let shortCount = 0;
    let overCount = 0;

    for (const s of filteredHistory) {
      const sales =
        typeof s.totalSales === 'number'
          ? s.totalSales
          : Number(s.cashSales || 0) + Number(s.mpesaSales || 0) + Number(s.cardSales || 0);
      totalSales += sales;
      totalDrops += (s.cashDrops || []).reduce((acc, d) => acc + d.amount, 0);
      const v = s.cashVariance !== undefined ? s.cashVariance : 0;
      netVariance += v;
      if (v <= -0.01) shortCount += 1;
      else if (v >= 0.01) overCount += 1;
    }

    return {
      count: filteredHistory.length,
      totalSales: Number(totalSales.toFixed(2)),
      totalDrops: Number(totalDrops.toFixed(2)),
      netVariance: Number(netVariance.toFixed(2)),
      shortCount,
      overCount,
    };
  }, [filteredHistory]);

  const handleExportHistoryCsv = () => {
    if (filteredHistory.length === 0) {
      showToast('No shifts to export for the current filter.', 'warning');
      return;
    }
    const headers = [
      'Shift Number',
      'Status',
      'Branch',
      'Terminal',
      'Cashier',
      'Opened At',
      'Closed At',
      'Opening Float',
      'Cash Sales',
      'Cash Refunds',
      'Cash Drops',
      'Expenses',
      'Expected Cash',
      'Counted Cash',
      'Cash Variance',
      'M-Pesa Sales',
      'Card Sales',
      'Total Sales',
      'Transactions',
      'Closing Notes',
    ];
    const rows = filteredHistory.map((s) => {
      const drops = (s.cashDrops || []).reduce((acc, d) => acc + d.amount, 0);
      const expenses = (s.expenses || []).reduce((acc, e) => acc + e.amount, 0);
      const sales =
        typeof s.totalSales === 'number'
          ? s.totalSales
          : Number(s.cashSales || 0) + Number(s.mpesaSales || 0) + Number(s.cardSales || 0);
      return [
        s.shiftNumber,
        s.status,
        s.locationName || currentLocation.name,
        s.terminalName,
        s.cashierName,
        new Date(s.openedAt).toISOString(),
        s.closedAt ? new Date(s.closedAt).toISOString() : '',
        s.openingFloat.toFixed(2),
        (s.cashSales || 0).toFixed(2),
        (s.cashRefunds || 0).toFixed(2),
        drops.toFixed(2),
        expenses.toFixed(2),
        (s.expectedCash ?? 0).toFixed(2),
        (s.closingCountedCash ?? 0).toFixed(2),
        (s.cashVariance ?? 0).toFixed(2),
        (s.mpesaSales || 0).toFixed(2),
        (s.cardSales || 0).toFixed(2),
        sales.toFixed(2),
        s.transactionCount || 0,
        s.closingNotes || '',
      ]
        .map(escapeCsvField)
        .join(',');
    });

    const csv = [headers.map(escapeCsvField).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeBranch = currentLocation.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.href = url;
    link.download = `shift-reconciliations-${safeBranch}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredHistory.length} shifts to CSV`, 'success');
  };

  const canSendSummaries = can('sendShiftSummaries') || isSuperAdmin;
  const canManageSummarySettings = can('manageStoreSettings') || isSuperAdmin;
  const managerWhatsappPhone =
    currentBusiness?.shiftSummarySettings?.whatsappPhone || currentBusiness?.phone;

  const todayDateKey = new Date().toISOString().slice(0, 10);
  const todayEodSnapshot = useMemo(() => {
    const allBranchShifts = [
      ...(activeShift ? [activeShift] : []),
      ...shiftHistory,
    ];
    return buildDailyEodSnapshot({
      businessName: currentBusiness?.name || 'SokoPoS Store',
      locationId: currentLocation.id,
      locationName: currentLocation.name,
      dateKey: todayDateKey,
      shifts: allBranchShifts,
      transactions,
      grns: goodsReceivedNotes,
      audits: stocktakeAudits,
      includeTopItems: currentBusiness?.shiftSummarySettings?.includeTopItems !== false,
    });
  }, [
    activeShift,
    shiftHistory,
    currentBusiness?.name,
    currentBusiness?.shiftSummarySettings?.includeTopItems,
    currentLocation.id,
    currentLocation.name,
    todayDateKey,
    transactions,
    goodsReceivedNotes,
    stocktakeAudits,
  ]);

  const todayEodWhatsappUrl = useMemo(() => {
    return buildWhatsAppShareUrl(todayEodSnapshot, managerWhatsappPhone, currency, true);
  }, [todayEodSnapshot, managerWhatsappPhone, currency]);

  const handleSendDailyEodEmail = async () => {
    if (isSendingDailyEod) return;
    setIsSendingDailyEod(true);
    try {
      await sendShiftSummaryEmail({
        snapshot: todayEodSnapshot,
        dispatchType: 'daily_eod',
        locationId: currentLocation.id,
        locationName: currentLocation.name,
        dateKey: todayDateKey,
      });
    } finally {
      setIsSendingDailyEod(false);
    }
  };

  const handleEmailSingleShift = async (shiftItem: ShiftSession) => {
    if (sendingShiftId) return;
    setSendingShiftId(shiftItem.id);
    try {
      await sendShiftSummaryEmail({
        shift: shiftItem,
        dispatchType: 'shift_close',
      });
    } finally {
      setSendingShiftId(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-50 overflow-y-auto min-w-0">
      {/* View Header */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Shift & Till Management
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
            <span>{currentBusiness?.name || 'Active Store'}</span>
            <span aria-hidden="true">·</span>
            <span>{currentLocation.name}</span>
            <span aria-hidden="true">·</span>
            <span>{currentLocation.terminalName}</span>
          </div>
        </div>

        {/* Shift & Sync Status Pill + Segmented Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start sm:self-auto">
          <div className="flex items-center bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 rounded-lg p-0.5">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                activeShift
                  ? 'text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
              }`}
              title="Cash Drawer & Shift Session Status"
            >
              <Clock
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeShift ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <span className="tabular-nums">
                {activeShift
                  ? `${t('action_shift_number', 'Shift')} #${activeShift.shiftNumber}`
                  : t('action_open_shift', 'Open Shift')}
              </span>
            </div>

            <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />

            <button
              id="shift-tab-cloud-sync-btn"
              type="button"
              onClick={() => {
                if (!isOnline) {
                  showToast(
                    'Offline simulator is active. Switch Network Mode to Online in Terminal Utilities to sync.',
                    'info'
                  );
                  return;
                }
                triggerCloudSync();
              }}
              disabled={syncStatus === 'syncing'}
              className={`inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isOnline
                  ? 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-900'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-900/50 font-semibold'
              }`}
              title={isOnline ? 'Sync Data to Cloud Now' : 'Offline Mode Active'}
            >
              {syncStatus === 'syncing' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
              ) : isOnline ? (
                <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              )}
              <span className="tabular-nums">
                {syncStatus === 'syncing'
                  ? 'Syncing'
                  : isOnline
                  ? t('action_synced', 'Synced')
                  : `${t('action_offline', 'Offline')}${pendingOfflineCount > 0 ? ` · ${pendingOfflineCount}` : ''}`}
              </span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('current')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[36px] ${
                activeTab === 'current'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Active Session</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[36px] ${
                activeTab === 'history'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Audit History ({shiftHistory.length})</span>
            </button>
          </div>

          {canManageSummarySettings && (
            <button
              type="button"
              onClick={() => setIsSummarySettingsOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition cursor-pointer whitespace-nowrap shrink-0"
              title="Configure Automated Email & WhatsApp Shift Summaries"
            >
              <BellRing className="w-3.5 h-3.5 text-blue-600" />
              <span>Summary Alerts</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
        <ShiftStatusBanner onViewHistory={() => setActiveTab('history')} />
        {activeTab === 'current' ? (
          <>
            {/* Interrupted Session Banner (Edge Case 4) */}
            {interruptedSession && (
              <div className="bg-amber-50 rounded-3xl border-2 border-amber-300 p-5 sm:p-6 shadow-md mb-6 space-y-4 animate-in fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center font-bold shadow-xs">
                      <AlertTriangle className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-black text-amber-950">
                          Session Interrupted (Shift #{interruptedSession.shiftNumber})
                        </h3>
                        <span className="text-[10px] font-black bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full uppercase tracking-wider">
                          Attribution Preserved
                        </span>
                      </div>
                      <p className="text-xs text-amber-800 mt-0.5">
                        Attributed Operator: <strong>{interruptedSession.cashierName}</strong> • Interrupted at:{' '}
                        {new Date(interruptedSession.interruptedAt || interruptedSession.openedAt).toLocaleTimeString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => resumeInterruptedShift(interruptedSession.id)}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Resume Session ({interruptedSession.cashierName})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCountedCashInput('');
                        setNextShiftFloatInput(String(interruptedSession.openingFloat));
                        setCloseDenoms({});
                        setClosingNotes('');
                        setIsCloseModalOpen(true);
                      }}
                      className="px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reconcile & Close Interrupted Session</span>
                    </button>
                  </div>
                </div>

                <div className="bg-white/80 p-3 rounded-2xl border border-amber-200 text-xs text-amber-900 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <span className="text-[10px] text-amber-600 block">Interruption Trigger</span>
                    <strong className="capitalize">
                      {interruptedSession.interruptionReason === 'timeout'
                        ? 'Inactivity Timeout (15m)'
                        : interruptedSession.interruptionReason === 'admin_action'
                        ? 'Admin Sign-Out Action'
                        : 'System Restart / Reload'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-amber-600 block">Opening Float</span>
                    <strong>{currency} {interruptedSession.openingFloat.toLocaleString()}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-amber-600 block">Terminal</span>
                    <strong>{interruptedSession.terminalName}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-amber-600 block">Compliance Status</span>
                    <strong className="text-emerald-700">Audit Trail Protected</strong>
                  </div>
                </div>
              </div>
            )}

            {!activeShift ? (
              /* ================= NO ACTIVE SHIFT: TERMINAL INITIALIZATION ================= */
              <div className="max-w-xl mx-auto my-6 px-2 flex flex-col items-center">
                <ShiftInitializationCard />
              </div>
            ) : (
              /* ================= ACTIVE SHIFT SUMMARY & LEDGERS ================= */
              <div className="space-y-6">
                {/* Current Active Shift Summary Card */}
                <section
                  aria-label="Current Active Shift Summary"
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
                >
                  {/* Summary Header & Quick Actions */}
                  <div className="px-5 py-5 sm:px-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Active Shift</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-500 font-normal tabular-nums">
                          Opened {new Date(activeShift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-1 tabular-nums">
                        Shift #{activeShift.shiftNumber}
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
                        <span>
                          Operator: <strong className="font-semibold text-slate-800">{activeShift.cashierName}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{activeShift.locationName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{activeShift.terminalName}</span>
                      </div>
                    </div>

                    {/* Quick-Action Buttons */}
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setDropWarningConfirmed(false);
                          setIsDropModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
                        title="Transfer excess cash to drop safe"
                      >
                        <ArrowDownRight className="w-4 h-4 text-amber-600" />
                        <span>Cash Drop</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsExpenseModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
                        title="Record petty cash paid out from till"
                      >
                        <ArrowUpRight className="w-4 h-4 text-rose-600" />
                        <span>Add Expense</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleOpenMidShiftSlip}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
                        title="Print mid-shift X-Report without closing drawer"
                      >
                        <Printer className="w-4 h-4 text-slate-600" />
                        <span>X-Report</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleStartCloseShift}
                        className="inline-flex items-center gap-2 px-5 py-2 min-h-[40px] rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 active:bg-black transition cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600"
                        title="Count drawer cash and close active shift"
                      >
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Close Shift</span>
                      </button>
                    </div>
                  </div>

                  {/* Primary 4-Column Financial Summary Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                    {/* Total Sales */}
                    <div className="p-5 sm:p-6">
                      <div className="text-xs font-medium text-slate-500">
                        Total Sales
                      </div>
                      <div className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1.5 font-mono tabular-nums tracking-tight">
                        {currency} {(liveStats?.totalSales || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs text-slate-500 mt-2 tabular-nums">
                        {liveStats?.transactionCount || 0} {liveStats?.transactionCount === 1 ? 'transaction' : 'transactions'} completed
                      </div>
                    </div>

                    {/* Cash Collected */}
                    <div className="p-5 sm:p-6">
                      <div className="text-xs font-medium text-slate-500">
                        Cash Collected
                      </div>
                      <div className="text-2xl sm:text-3xl font-bold text-emerald-700 mt-1.5 font-mono tabular-nums tracking-tight">
                        {currency} {(liveStats?.cashSales || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs mt-2 tabular-nums">
                        {liveStats && liveStats.cashRefunds > 0 ? (
                          <span className="text-rose-600 font-medium">
                            Cash refunds: -{currency} {liveStats.cashRefunds.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-slate-500">Gross cash tendered in shift</span>
                        )}
                      </div>
                    </div>

                    {/* Expected in Drawer */}
                    <div className="p-5 sm:p-6">
                      <div className="text-xs font-medium text-slate-500">
                        Expected in Drawer
                      </div>
                      <div className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1.5 font-mono tabular-nums tracking-tight">
                        {currency} {(liveStats?.expectedCash || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs text-slate-500 mt-2 tabular-nums">
                        Opening float: {currency} {activeShift.openingFloat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </div>

                    {/* Digital / Non-Cash Tenders */}
                    <div className="p-5 sm:p-6">
                      <div className="text-xs font-medium text-slate-500">
                        M-Pesa & Card Sales
                      </div>
                      <div className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1.5 font-mono tabular-nums tracking-tight">
                        {currency} {((liveStats?.mpesaSales || 0) + (liveStats?.cardSales || 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-xs text-slate-500 mt-2 flex items-center gap-2 tabular-nums">
                        <span>M-Pesa {currency} {(liveStats?.mpesaSales || 0).toLocaleString()}</span>
                        <span aria-hidden="true">·</span>
                        <span>Card {currency} {(liveStats?.cardSales || 0).toLocaleString()}</span>
                      </div>
                    </div>
                  </div>

                  {/* Drawer Reconciliation Formula Summary Strip */}
                  <div className="bg-slate-50/80 border-t border-slate-100 px-5 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-600 tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Float: <strong className="font-mono text-slate-800">{currency} {activeShift.openingFloat.toLocaleString()}</strong>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">+</span>
                      <span>
                        Cash: <strong className="font-mono text-emerald-700">{currency} {(liveStats?.cashSales || 0).toLocaleString()}</strong>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">-</span>
                      <span>
                        Drops: <strong className="font-mono text-slate-800">{currency} {(liveStats?.totalDrops || 0).toLocaleString()}</strong>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">-</span>
                      <span>
                        Expenses: <strong className="font-mono text-slate-800">{currency} {(liveStats?.totalExpenses || 0).toLocaleString()}</strong>
                      </span>
                      {liveStats && liveStats.cashRefunds > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">-</span>
                          <span>
                            Refunds: <strong className="font-mono text-rose-700">{currency} {liveStats.cashRefunds.toLocaleString()}</strong>
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-slate-500">
                      <span>
                        {activeShift.cashDrops.length} {activeShift.cashDrops.length === 1 ? 'drop' : 'drops'} · {activeShift.expenses.length} {activeShift.expenses.length === 1 ? 'expense' : 'expenses'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      {isEditingThreshold ? (
                        <div className="inline-flex items-center gap-1.5">
                          <label htmlFor="safe-drop-threshold-input" className="text-[11px] text-slate-600">
                            Alert at {currency}:
                          </label>
                          <input
                            id="safe-drop-threshold-input"
                            type="number"
                            min="0"
                            step="500"
                            value={thresholdDraft}
                            onChange={(e) => setThresholdDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveSafeDropThreshold();
                              if (e.key === 'Escape') setIsEditingThreshold(false);
                            }}
                            placeholder="0 = off"
                            className="w-24 px-2 py-0.5 rounded-md border border-blue-500 bg-white text-xs font-mono text-slate-900 focus:outline-hidden"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={handleSaveSafeDropThreshold}
                            className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsEditingThreshold(false)}
                            className="px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setThresholdDraft(String(safeDropThreshold));
                            setIsEditingThreshold(true);
                          }}
                          className="text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:underline cursor-pointer tabular-nums"
                          title="Set drawer cash level for gentle safe-drop reminder (0 to turn off)"
                        >
                          {safeDropThreshold > 0
                            ? `Drop alert: ${currency} ${safeDropThreshold.toLocaleString()}`
                            : 'Drop alert: Off'}
                        </button>
                      )}
                      {canManageSummarySettings && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          {isEditingVarianceLimit ? (
                            <div className="inline-flex items-center gap-1.5">
                              <label htmlFor="variance-limit-input" className="text-[11px] text-slate-600">
                                PIN limit ({currency}):
                              </label>
                              <input
                                id="variance-limit-input"
                                type="number"
                                min="0"
                                step="100"
                                value={varianceLimitDraft}
                                onChange={(e) => setVarianceLimitDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveVarianceLimit();
                                  if (e.key === 'Escape') setIsEditingVarianceLimit(false);
                                }}
                                className="w-20 px-2 py-0.5 rounded-md border border-blue-500 bg-white text-xs font-mono text-slate-900 focus:outline-hidden"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={handleSaveVarianceLimit}
                                className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsEditingVarianceLimit(false)}
                                className="px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setVarianceLimitDraft(String(varianceApprovalLimit));
                                setIsEditingVarianceLimit(true);
                              }}
                              className="text-[11px] font-medium text-slate-500 hover:text-slate-900 hover:underline cursor-pointer tabular-nums"
                              title="Cash variance threshold requiring a manager PIN to close shift"
                            >
                              {`Variance PIN: ${currency} ${varianceApprovalLimit.toLocaleString()}`}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Gentle Safe-Drop Nudge when drawer cash passes threshold */}
                  {safeDropThreshold > 0 && liveStats && liveStats.expectedCash >= safeDropThreshold && (() => {
                    const suggestedDrop = Math.max(
                      0,
                      Math.floor(liveStats.expectedCash - activeShift.openingFloat)
                    );
                    return (
                      <div className="bg-amber-50/90 border-t border-amber-200/80 px-5 py-3 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                          <p className="text-xs text-amber-950 leading-relaxed">
                            Drawer cash is <strong className="font-mono tabular-nums">{currency} {liveStats.expectedCash.toLocaleString(undefined, { maximumFractionDigits: 0 })}</strong> (above your {currency} {safeDropThreshold.toLocaleString()} alert level). Consider moving excess cash to the safe.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDropAmount(suggestedDrop > 0 ? String(suggestedDrop) : '');
                            setDropWarningConfirmed(false);
                            setIsDropModalOpen(true);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {suggestedDrop > 0
                              ? `Record Drop (${currency} ${suggestedDrop.toLocaleString()})`
                              : 'Record Safe Drop'}
                          </span>
                        </button>
                      </div>
                    );
                  })()}
                </section>

                {/* Activity Ledgers Grid: Expenses & Cash Drops */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Petty Cash Expenses List */}
                  <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 flex flex-col">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Petty Cash Expenses</h3>
                        <p className="text-xs text-slate-500 mt-0.5">Paid out directly from active till</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsExpenseModalOpen(true)}
                        className="text-xs font-semibold text-rose-700 hover:text-rose-800 px-2.5 py-1.5 rounded-lg hover:bg-rose-50 transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        + Add Expense
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto max-h-64 mt-2">
                      {activeShift.expenses.length === 0 ? (
                        <div className="py-8 text-center space-y-2.5">
                          <p className="text-xs text-slate-500">
                            No petty cash expenses recorded for this shift yet.
                          </p>
                          <button
                            type="button"
                            onClick={() => setIsExpenseModalOpen(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                          >
                            <Coins className="w-3.5 h-3.5 text-rose-600" />
                            <span>Log First Expense</span>
                          </button>
                        </div>
                      ) : (
                        <FlipList className="divide-y divide-slate-100">
                          {activeShift.expenses.map((exp) => (
                            <FlipItem key={exp.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 truncate">{exp.description}</div>
                                <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span className="capitalize font-medium text-rose-700">{exp.category.replace('_', ' ')}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>Payee: {exp.payee}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{new Date(exp.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                </div>
                              </div>
                              <div className="font-mono tabular-nums font-bold text-rose-700 shrink-0">
                                -{currency} {exp.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </div>
                            </FlipItem>
                          ))}
                        </FlipList>
                      )}
                    </div>
                  </div>

                  {/* Mid-Shift Cash Drops to Safe List */}
                  <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 flex flex-col">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Safe Cash Drops</h3>
                        <p className="text-xs text-slate-500 mt-0.5">Excess till cash skimmed to safe</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDropWarningConfirmed(false);
                          setIsDropModalOpen(true);
                        }}
                        className="text-xs font-semibold text-amber-700 hover:text-amber-800 px-2.5 py-1.5 rounded-lg hover:bg-amber-50 transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        + Add Cash Drop
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto max-h-64 mt-2">
                      {activeShift.cashDrops.length === 0 ? (
                        <div className="py-8 text-center space-y-2.5">
                          <p className="text-xs text-slate-500">
                            No mid-shift cash drops recorded for this session.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setDropWarningConfirmed(false);
                              setIsDropModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5 text-amber-600" />
                            <span>Record Cash Drop</span>
                          </button>
                        </div>
                      ) : (
                        <FlipList className="divide-y divide-slate-100">
                          {activeShift.cashDrops.map((drop) => (
                            <FlipItem key={drop.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 truncate">{drop.reason}</div>
                                <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span>Auth: {drop.authorizedBy}</span>
                                  {drop.envelopeNumber && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>Env #{drop.envelopeNumber}</span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{new Date(drop.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                </div>
                              </div>
                              <div className="font-mono tabular-nums font-bold text-amber-700 shrink-0">
                                -{currency} {drop.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </div>
                            </FlipItem>
                          ))}
                        </FlipList>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-6">
          {/* ================= SHIFT AUDIT HISTORY TAB ================= */}
          <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Past Shift Reconciliations &amp; Z-Reports
                </h2>
                <p className="text-xs text-slate-500">
                  Archived cash register sessions, operator variances, and verified Z-reports.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                {/* Search Bar */}
                <div className="relative sm:w-64 w-full">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={historySearchQuery}
                    onChange={(e) => setHistorySearchQuery(e.target.value)}
                    placeholder="Search shift #, cashier, note..."
                    className="w-full pl-9 pr-3 py-2 min-h-[38px] bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-hidden focus:border-blue-600"
                  />
                </div>

                {/* CSV Export */}
                <button
                  type="button"
                  onClick={handleExportHistoryCsv}
                  disabled={filteredHistory.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Variance Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 sm:p-4">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Shifts Shown</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {historySummary.count}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {historySummary.shortCount} short · {historySummary.overCount} over
                </div>
              </div>

              <div>
                <div className="text-[11px] font-medium text-slate-500">Gross Sales</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5 truncate">
                  {currency} {historySummary.totalSales.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </div>
                <div className="text-[11px] text-slate-500">Filtered period</div>
              </div>

              <div>
                <div className="text-[11px] font-medium text-slate-500">Total Cash Drops</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5 truncate">
                  {currency} {historySummary.totalDrops.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </div>
                <div className="text-[11px] text-slate-500">Moved to safe</div>
              </div>

              <div>
                <div className="text-[11px] font-medium text-slate-500">Net Variance</div>
                <div
                  className={`text-lg font-bold font-mono tabular-nums mt-0.5 truncate ${
                    Math.abs(historySummary.netVariance) < 0.01
                      ? 'text-emerald-700'
                      : historySummary.netVariance < 0
                      ? 'text-rose-700'
                      : 'text-blue-700'
                  }`}
                >
                  {historySummary.netVariance > 0 ? '+' : ''}
                  {currency} {historySummary.netVariance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-slate-500">
                  {Math.abs(historySummary.netVariance) < 0.01
                    ? 'Balanced overall'
                    : historySummary.netVariance < 0
                    ? 'Net shortage'
                    : 'Net overage'}
                </div>
              </div>
            </div>

            {/* Variance Filter Tabs */}
            <div className="flex items-center gap-1 overflow-x-auto bg-slate-100 rounded-xl p-1 border border-slate-200 w-full sm:w-fit text-xs font-semibold">
              {(
                [
                  { id: 'all', label: `All (${historyCounts.all})`, activeClass: 'bg-white text-slate-900 border border-slate-200 shadow-xs' },
                  { id: 'balanced', label: `Balanced (${historyCounts.balanced})`, activeClass: 'bg-white text-emerald-700 border border-emerald-200 shadow-xs' },
                  { id: 'short', label: `Short (${historyCounts.short})`, activeClass: 'bg-white text-rose-700 border border-rose-200 shadow-xs' },
                  { id: 'over', label: `Over (${historyCounts.over})`, activeClass: 'bg-white text-blue-700 border border-blue-200 shadow-xs' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryVarianceFilter(tab.id)}
                  className={`min-h-[34px] px-3 rounded-lg transition cursor-pointer shrink-0 whitespace-nowrap tabular-nums ${
                    historyVarianceFilter === tab.id
                      ? tab.activeClass
                      : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Mobile Shift History Cards (< md) */}
            <div className="md:hidden space-y-2.5">
              {filteredHistory.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 border border-slate-200 rounded-xl bg-slate-50/50">
                  {historySearchQuery.trim() || historyVarianceFilter !== 'all'
                    ? 'No shift records match your current filter.'
                    : 'Completed shifts and Z-reports will appear here after your first shift is closed.'}
                </div>
              ) : (
                filteredHistory.map((s) => {
                  const variance = s.cashVariance !== undefined ? s.cashVariance : 0;
                  const isBalanced = Math.abs(variance) < 0.01;
                  const totalSales =
                    typeof s.totalSales === 'number'
                      ? s.totalSales
                      : Number(s.cashSales || 0) + Number(s.mpesaSales || 0) + Number(s.cardSales || 0);
                  return (
                    <div
                      key={s.id}
                      className="rounded-xl border border-slate-200 p-3.5 bg-white space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 tabular-nums">
                            #{s.shiftNumber}
                            {s.status === 'interrupted' && (
                              <span className="ml-1.5 text-[11px] font-medium text-amber-700">· Interrupted</span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {s.cashierName} · {s.terminalName}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                            {new Date(s.openedAt).toLocaleDateString()}{' '}
                            {new Date(s.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {' – '}
                            {s.closedAt ? new Date(s.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Open'}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-[10px] font-medium text-slate-400 uppercase">Variance</div>
                          {isBalanced ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Balanced</span>
                            </span>
                          ) : (
                            <span className={`text-sm font-bold font-mono tabular-nums ${variance < 0 ? 'text-rose-700' : 'text-blue-700'}`}>
                              {variance > 0 ? '+' : ''}
                              {currency} {variance.toFixed(2)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px] tabular-nums">
                        <div>
                          <span className="text-slate-400 block">Total Sales</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {currency} {totalSales.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Cash Sales</span>
                          <span className="font-mono font-semibold text-emerald-700">
                            {currency} {(s.cashSales || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-400 block">Counted</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {currency} {(s.closingCountedCash || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                          </span>
                        </div>
                      </div>

                      {s.closingNotes && (
                        <p className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 leading-snug">
                          {s.closingNotes}
                        </p>
                      )}

                      <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-100">
                        <a
                          href={buildWhatsAppShareUrl(
                            buildShiftSummarySnapshotFromShift({
                              shift: s,
                              businessName: currentBusiness?.name || 'SokoPoS Store',
                              locationName: s.locationName || currentLocation.name,
                            }),
                            managerWhatsappPhone,
                            currency,
                            false
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-2.5 rounded-lg text-emerald-700 hover:bg-emerald-50 inline-flex items-center gap-1 text-xs font-semibold transition"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                        {canSendSummaries && (
                          <button
                            type="button"
                            disabled={sendingShiftId === s.id}
                            onClick={() => handleEmailSingleShift(s)}
                            className="min-h-[38px] px-2.5 rounded-lg text-indigo-600 hover:bg-indigo-50 inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                          >
                            {sendingShiftId === s.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Mail className="w-3.5 h-3.5" />
                            )}
                            <span>Email</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSlipShift(s);
                            setIsMidShiftAuditSlip(s.status === 'open');
                            setIsSlipModalOpen(true);
                          }}
                          className="min-h-[38px] px-3 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                        >
                          View Slip
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Shifts Table (md+) */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Shift ID</th>
                    <th className="px-4 py-3">Cashier</th>
                    <th className="px-4 py-3">Started / Closed</th>
                    <th className="px-4 py-3 text-right">Opening Float</th>
                    <th className="px-4 py-3 text-right">Total Sales</th>
                    <th className="px-4 py-3 text-right">Cash Sales</th>
                    <th className="px-4 py-3 text-right">Counted Cash</th>
                    <th className="px-4 py-3 text-right">Variance</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <FlipTableBody className="divide-y divide-slate-100">
                  {filteredHistory.length === 0 ? (
                    <FlipTableRow key="empty-shifts">
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        {historySearchQuery.trim() || historyVarianceFilter !== 'all'
                          ? 'No shift records match your current filter.'
                          : 'Completed shifts and Z-reports will appear here after your first shift is closed.'}
                      </td>
                    </FlipTableRow>
                  ) : (
                    filteredHistory.map((s) => {
                      const variance = s.cashVariance !== undefined ? s.cashVariance : 0;
                      const isBalanced = Math.abs(variance) < 0.01;
                      const totalSales =
                        typeof s.totalSales === 'number'
                          ? s.totalSales
                          : Number(s.cashSales || 0) + Number(s.mpesaSales || 0) + Number(s.cardSales || 0);

                      return (
                        <FlipTableRow key={s.id} className="hover:bg-slate-50/70 transition">
                          <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 tabular-nums">
                              <span>{s.shiftNumber}</span>
                              {s.status === 'interrupted' && (
                                <span className="text-[11px] font-medium text-amber-700" title="Interrupted - Attribution Preserved">
                                  · Interrupted
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-normal text-slate-500 block">{s.terminalName}</span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {s.cashierName}
                          </td>
                          <td className="px-4 py-3 text-slate-600 whitespace-nowrap tabular-nums">
                            <div>
                              {new Date(s.openedAt).toLocaleDateString()}{' '}
                              {new Date(s.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {s.closedAt ? new Date(s.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Still Open'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                            {currency} {s.openingFloat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {currency} {totalSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                            {currency} {s.cashSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {currency} {(s.closingCountedCash || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {isBalanced ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Balanced</span>
                              </span>
                            ) : (
                              <span className={`font-semibold ${variance < 0 ? 'text-rose-700' : 'text-blue-700'}`}>
                                {variance > 0 ? '+' : ''}
                                {currency} {variance.toFixed(2)}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <a
                                href={buildWhatsAppShareUrl(
                                  buildShiftSummarySnapshotFromShift({
                                    shift: s,
                                    businessName: currentBusiness?.name || 'SokoPoS Store',
                                    locationName: s.locationName || currentLocation.name,
                                  }),
                                  managerWhatsappPhone,
                                  currency,
                                  false
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 transition"
                                title="Share Shift Summary on WhatsApp"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                              </a>
                              {canSendSummaries && (
                                <button
                                  type="button"
                                  disabled={sendingShiftId === s.id}
                                  onClick={() => handleEmailSingleShift(s)}
                                  className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition cursor-pointer disabled:opacity-50"
                                  title="Email Z-Report via Resend"
                                >
                                  {sendingShiftId === s.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Mail className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedSlipShift(s);
                                  setIsMidShiftAuditSlip(s.status === 'open');
                                  setIsSlipModalOpen(true);
                                }}
                                className="px-2.5 py-1 text-xs font-semibold text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition cursor-pointer whitespace-nowrap"
                              >
                                View Slip
                              </button>
                            </div>
                          </td>
                        </FlipTableRow>
                      );
                    })
                  )}
                </FlipTableBody>
              </table>
            </div>
          </div>

          {/* ================= DAILY EOD DIGEST & DISPATCH LOG ================= */}
          <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Daily End-of-Day Digest &amp; Dispatch History
                </h2>
                <p className="text-xs text-slate-500">
                  Consolidates {currentLocation.name} sales, drawer balances, GRN receipts, and approved stocktakes for {todayDateKey}.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={todayEodWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Share EOD on WhatsApp</span>
                </a>
                {canSendSummaries && (
                  <button
                    type="button"
                    onClick={handleSendDailyEodEmail}
                    disabled={isSendingDailyEod}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    {isSendingDailyEod ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{isSendingDailyEod ? 'Sending Digest...' : 'Send Daily EOD Email'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs">
              <div>
                <span className="text-[11px] text-slate-500 block">Today&apos;s Gross Sales</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                  {currency} {todayEodSnapshot.totalSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">Completed Orders</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                  {todayEodSnapshot.transactionCount}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">GRNs Received</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                  {todayEodSnapshot.grnCount || 0} ({currency} {(todayEodSnapshot.grnTotalCost || 0).toLocaleString()})
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-500 block">Approved Stocktakes</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 text-sm">
                  {todayEodSnapshot.stocktakeCount || 0}
                </span>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Dispatched</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Branch / Shift</th>
                    <th className="px-4 py-2.5">Recipients</th>
                    <th className="px-4 py-2.5 text-right">Turnover</th>
                    <th className="px-4 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shiftSummaryDispatches.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No summary email dispatches logged yet. Use &ldquo;Send Daily EOD Email&rdquo; or enable auto-dispatch on shift close.
                      </td>
                    </tr>
                  ) : (
                    shiftSummaryDispatches.slice(0, 20).map((disp) => (
                      <tr key={disp.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {new Date(disp.dispatchedAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                          {disp.dispatchType === 'daily_eod' ? 'Daily EOD Digest' : 'Shift Close Z-Report'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          <div>{disp.locationName}</div>
                          {disp.shiftNumber && (
                            <div className="text-[11px] font-mono text-slate-400">#{disp.shiftNumber}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {disp.recipients.join(', ') || '—'}
                          {disp.errorMessage && (
                            <div className="text-rose-600 font-sans mt-0.5">{disp.errorMessage}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {currency} {Number(disp.summarySnapshot?.totalSales || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              disp.status === 'sent'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : disp.status === 'failed'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                            }`}
                          >
                            {disp.status === 'sent'
                              ? 'Sent'
                              : disp.status === 'failed'
                              ? 'Failed'
                              : 'Skipped'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* ================= MODAL: MID-SHIFT CASH DROP (SAFE SKIM) ================= */}
      <ModalOverlay
        isOpen={isDropModalOpen}
        onBackdropClick={() => {
          setDropWarningConfirmed(false);
          setIsDropModalOpen(false);
        }}
      >
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-amber-600 text-white">
              <div className="flex items-center gap-2">
                <Banknote className="w-5 h-5" />
                <h3 className="text-sm font-black tracking-tight">Record Safe Cash Drop (Skim)</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDropWarningConfirmed(false);
                  setIsDropModalOpen(false);
                }}
                className="p-1 text-white/80 hover:text-white rounded-lg hover:bg-amber-700 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleDropSubmit} className="p-5 space-y-4">
              <p className="text-xs text-slate-500">
                Transfers excess cash from drawer to the back-office drop safe. Reduces cash liability in till without affecting gross revenue.
              </p>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1">
                  Cash Drop Amount ({currency})
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 font-bold text-xs">
                    {currency}
                  </div>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={dropAmount}
                    onChange={(e) => {
                      setDropAmount(e.target.value);
                      setDropWarningConfirmed(false);
                    }}
                    placeholder="10000"
                    className="w-full pl-12 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-base font-black text-slate-900 focus:outline-hidden focus:border-amber-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Reason / Purpose</label>
                <select
                  value={dropReason}
                  onChange={(e) => setDropReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                >
                  <option value="Mid-day cash safe drop">Mid-day cash safe drop</option>
                  <option value="Cash threshold exceeded (> KES 30,000)">Cash threshold exceeded</option>
                  <option value="Bank deposit preparation">Bank deposit preparation</option>
                  <option value="End of peak-hour cash skim">End of peak-hour cash skim</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Authorized Manager</label>
                  <input
                    type="text"
                    required
                    value={dropAuthorizedBy}
                    onChange={(e) => setDropAuthorizedBy(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Envelope / Bag #</label>
                  <input
                    type="text"
                    value={dropEnvelope}
                    onChange={(e) => setDropEnvelope(e.target.value)}
                    placeholder="ENV-048"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
              </div>

              {dropWarningConfirmed && liveStats && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Drop exceeds expected drawer cash ({currency}{' '}
                    {liveStats.expectedCash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}). Click{' '}
                    <strong>Confirm Drop &amp; Log Voucher</strong> again to proceed.
                  </span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDropWarningConfirmed(false);
                    setIsDropModalOpen(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-xs font-black text-white bg-amber-600 hover:bg-amber-700 transition cursor-pointer shadow-xs"
                >
                  Confirm Drop & Log Voucher
                </button>
              </div>
            </form>
          </div>
      </ModalOverlay>

      {/* ================= MODAL: PETTY CASH / DRAWER EXPENSE ================= */}
      <ModalOverlay
        isOpen={isExpenseModalOpen}
        onBackdropClick={() => setIsExpenseModalOpen(false)}
      >
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-rose-600 text-white">
              <div className="flex items-center gap-2">
                <Coins className="w-5 h-5" />
                <h3 className="text-sm font-black tracking-tight">Record Petty Cash Paid From Till</h3>
              </div>
              <button
                onClick={() => setIsExpenseModalOpen(false)}
                className="p-1 text-white/80 hover:text-white rounded-lg hover:bg-rose-700 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleExpenseSubmit} className="p-5 space-y-4">
              <p className="text-xs text-slate-500">
                Deducts cash directly from active till. Requires expense category and payee documentation for accounting export reconciliation.
              </p>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-1">
                  Expense Amount ({currency})
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 font-bold text-xs">
                    {currency}
                  </div>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={expenseAmount}
                    onChange={(e) => setExpenseAmount(e.target.value)}
                    placeholder="1500"
                    className="w-full pl-12 pr-4 py-2.5 bg-white border border-slate-300 rounded-xl text-base font-black text-slate-900 focus:outline-hidden focus:border-rose-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Expense Category</label>
                  <select
                    value={expenseCategory}
                    onChange={(e) => setExpenseCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  >
                    <option value="supplies">Store Supplies</option>
                    <option value="logistics">Courier & Freight</option>
                    <option value="meals">Staff Lunch / Water</option>
                    <option value="utilities">Minor Utilities</option>
                    <option value="repairs">Emergency Repair</option>
                    <option value="inventory_cod">Urgent Supplier COD</option>
                    <option value="other">General Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Payee / Recipient</label>
                  <input
                    type="text"
                    required
                    value={expensePayee}
                    onChange={(e) => setExpensePayee(e.target.value)}
                    placeholder="Vendor / Rider Name"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Description / Item Purchased</label>
                <input
                  type="text"
                  required
                  value={expenseDescription}
                  onChange={(e) => setExpenseDescription(e.target.value)}
                  placeholder="e.g. Receipt paper rolls (box of 24)"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Approved By</label>
                  <input
                    type="text"
                    required
                    value={expenseApprovedBy}
                    onChange={(e) => setExpenseApprovedBy(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Voucher / Receipt Ref</label>
                  <input
                    type="text"
                    value={expenseReceiptRef}
                    onChange={(e) => setExpenseReceiptRef(e.target.value)}
                    placeholder="VCH-1029"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-xs font-black text-white bg-rose-600 hover:bg-rose-700 transition cursor-pointer shadow-xs"
                >
                  Record Paid Out
                </button>
              </div>
            </form>
          </div>
      </ModalOverlay>

      {/* ================= MODAL: END OF SHIFT RECONCILIATION ================= */}
      <ModalOverlay
        isOpen={Boolean(isCloseModalOpen && liveStats)}
        onBackdropClick={() => setIsCloseModalOpen(false)}
      >
        {liveStats && (
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden my-4">
            <div className="flex items-center justify-between px-6 py-4 bg-slate-900 text-white">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-base font-black tracking-tight">Shift Close & Drawer Reconciliation</h3>
                  <p className="text-[11px] text-slate-400">Physical count verification & variance calculation</p>
                </div>
              </div>
              <button
                onClick={() => setIsCloseModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleConfirmCloseShift(e)} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Expected vs Actual Live Breakdown */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs space-y-2">
                <div className="flex items-center justify-between pb-1.5 mb-1 border-b border-slate-200 text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
                  <span>Reconciliation Formula Breakdown</span>
                  <span className="font-mono text-slate-600">Float + Counter Sales - Returns - Drops - Expenses</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span className="font-medium">Opening Float:</span>
                  <span className="font-bold">{currency} {closingTargetShift?.openingFloat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>(+) Counter Sales Tendered (Cash):</span>
                  <span className="font-bold">+{currency} {liveStats.cashSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className={`flex justify-between font-medium ${liveStats.cashRefunds > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                  <span>(-) Cash Returns / Refunds:</span>
                  <span className={liveStats.cashRefunds > 0 ? 'font-bold' : ''}>
                    -{currency} {liveStats.cashRefunds.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className={`flex justify-between font-medium ${liveStats.totalDrops > 0 ? 'text-amber-700' : 'text-slate-500'}`}>
                  <span>(-) Mid-Shift Safe Drops:</span>
                  <span className={liveStats.totalDrops > 0 ? 'font-bold' : ''}>
                    -{currency} {liveStats.totalDrops.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className={`flex justify-between font-medium ${liveStats.totalExpenses > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                  <span>(-) Petty Cash Expenses:</span>
                  <span className={liveStats.totalExpenses > 0 ? 'font-bold' : ''}>
                    -{currency} {liveStats.totalExpenses.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-300 flex justify-between font-black text-sm text-slate-900 bg-white -mx-4 -mb-4 px-4 py-2.5 rounded-b-2xl shadow-xs">
                  <span>THEORETICAL EXPECTED CASH:</span>
                  <span className="text-blue-700 font-mono text-base">
                    {currency} {liveStats.expectedCash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              {/* Total Active Session Counter Turnover Summary */}
              <div className="flex items-center justify-between text-[11px] text-slate-600 bg-blue-50/70 border border-blue-200/60 px-3.5 py-2 rounded-xl">
                <span>Total Active Session Counter Sales:</span>
                <span className="font-black text-blue-900">
                  {currency} {liveStats.totalSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({liveStats.transactionCount} transactions)
                </span>
              </div>

              {/* Physical Cash Count Input */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Actual Physical Counted Cash ({currency})
                  </label>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCountedCashInput(liveStats.expectedCash.toFixed(2));
                        setCloseDenoms({});
                      }}
                      className="text-xs font-bold text-emerald-700 hover:text-emerald-800 cursor-pointer whitespace-nowrap"
                    >
                      Match Expected
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCloseDenomActive(!isCloseDenomActive)}
                      className="text-xs font-bold text-blue-600 hover:text-blue-700 cursor-pointer flex items-center gap-1 whitespace-nowrap"
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>{isCloseDenomActive ? 'Hide Denominations' : 'Count Notes & Coins'}</span>
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 font-bold text-sm">
                    {currency}
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={countedCashInput}
                    onChange={(e) => setCountedCashInput(e.target.value)}
                    placeholder="Enter physical cash in drawer"
                    className="w-full pl-14 pr-4 py-3 bg-white border-2 border-slate-300 rounded-2xl text-lg font-black text-slate-900 font-mono tabular-nums focus:outline-hidden focus:border-blue-600 focus:ring-4 focus:ring-blue-100 transition"
                  />
                </div>
              </div>

              {/* Denomination Counter for Closing */}
              {isCloseDenomActive && (
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                  <div className="text-[11px] font-bold text-slate-600 mb-1">
                    Count Notes &amp; Coins (Sums directly into counted cash):
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {DENOMINATIONS.map((d) => (
                      <div key={d.value} className="bg-white p-2 rounded-xl border border-slate-200">
                        <div className="text-[10px] font-bold text-slate-500 mb-1">{d.label}</div>
                        <input
                          type="number"
                          min="0"
                          value={closeDenoms[String(d.value)] || ''}
                          onChange={(e) => handleCloseDenomChange(String(d.value), parseInt(e.target.value) || 0)}
                          placeholder="0"
                          className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded-lg text-xs font-black font-mono tabular-nums text-right"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Real-time Variance Feedback Card */}
              {countedCashInput !== '' && (
                <div
                  className={`p-4 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
                    Math.abs(parseFloat(countedCashInput) - liveStats.expectedCash) < 0.01
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : parseFloat(countedCashInput) < liveStats.expectedCash
                      ? 'bg-rose-50 border-rose-300 text-rose-900'
                      : 'bg-blue-50 border-blue-300 text-blue-900'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {Math.abs(parseFloat(countedCashInput) - liveStats.expectedCash) < 0.01 ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-sm">
                        {Math.abs(parseFloat(countedCashInput) - liveStats.expectedCash) < 0.01
                          ? 'Zero Variance (Perfect Balance)'
                          : parseFloat(countedCashInput) < liveStats.expectedCash
                          ? 'Cash Shortage Detected'
                          : 'Cash Overage Detected'}
                      </div>
                      <div className="text-[11px] opacity-80">
                        {Math.abs(parseFloat(countedCashInput) - liveStats.expectedCash) < 0.01
                          ? 'Drawer matches expected cash balance to the cent.'
                          : 'Pick a quick reason below or explain in closing notes.'}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[10px] uppercase font-bold block opacity-70">Variance</span>
                    <span className="font-mono font-black text-base tabular-nums">
                      {parseFloat(countedCashInput) - liveStats.expectedCash >= 0 ? '+' : ''}
                      {currency} {(parseFloat(countedCashInput) - liveStats.expectedCash).toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              {/* Next-Shift Float Kept vs Safe Deposit Calculator */}
              {countedCashInput !== '' && !Number.isNaN(parseFloat(countedCashInput)) && (() => {
                const countedNum = Math.max(0, parseFloat(countedCashInput));
                const rawFloat = parseFloat(nextShiftFloatInput);
                const floatKept = Number.isNaN(rawFloat) ? 0 : Math.min(countedNum, Math.max(0, rawFloat));
                const safeDeposit = Math.max(0, Number((countedNum - floatKept).toFixed(2)));
                const openingVal = activeShift?.openingFloat ?? 0;

                return (
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900">
                          Next-Shift Float vs Safe Deposit
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          Split counted cash into tomorrow&apos;s drawer float and tonight&apos;s safe deposit.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          { label: '0', value: 0 },
                          ...(openingVal > 0 ? [{ label: `Opening`, value: openingVal }] : []),
                          { label: '2k', value: 2000 },
                          { label: '5k', value: 5000 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setNextShiftFloatInput(String(preset.value))}
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                              Math.abs(floatKept - preset.value) < 0.01
                                ? 'bg-slate-900 text-white'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="bg-white rounded-xl border border-slate-200 p-3">
                        <label
                          htmlFor="next-shift-float-input"
                          className="block text-[11px] font-semibold text-slate-500 mb-1"
                        >
                          Keep in Drawer (Next Float)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-400">{currency}</span>
                          <input
                            id="next-shift-float-input"
                            type="number"
                            min="0"
                            step="10"
                            value={nextShiftFloatInput}
                            onChange={(e) => setNextShiftFloatInput(e.target.value)}
                            className="w-full font-mono text-sm font-bold text-slate-900 tabular-nums focus:outline-hidden"
                          />
                        </div>
                      </div>

                      <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-3 flex flex-col justify-center">
                        <span className="text-[11px] font-semibold text-emerald-800">
                          Deposit to Safe / Bank
                        </span>
                        <span className="font-mono text-lg font-black text-emerald-900 tabular-nums mt-0.5">
                          {currency} {safeDeposit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Quick Variance Reason Chips + Closing Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Closing Notes / Variance Reason {countedCashInput !== '' && Math.abs(parseFloat(countedCashInput || '0') - liveStats.expectedCash) > 0.01 && <span className="text-rose-600">*</span>}
                </label>
                {countedCashInput !== '' && Math.abs(parseFloat(countedCashInput || '0') - liveStats.expectedCash) > 0.01 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {VARIANCE_REASON_CHIPS.map((reason) => {
                      const isSelected = closingNotes.trim() === reason;
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => setClosingNotes(reason)}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                            isSelected
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                          }`}
                        >
                          {reason}
                        </button>
                      );
                    })}
                  </div>
                )}
                <textarea
                  rows={2}
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Explain any discrepancy or note any incident during the shift..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-hidden focus:border-blue-600"
                />
              </div>

              {/* Handover to Next Operator (Optional) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Handover Register To Operator (Optional)
                </label>
                <select
                  value={handoverCashierId}
                  onChange={(e) => setHandoverCashierId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                >
                  <option value="">No immediate handover (Till locked)</option>
                  {systemUsers
                    .filter((u) => u.id !== currentCashier.id)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.role.replace('_', ' ')})
                      </option>
                    ))}
                </select>
              </div>

              {/* Manager PIN Approval when variance exceeds branch limit */}
              {countedCashInput !== '' &&
                !Number.isNaN(parseFloat(countedCashInput)) &&
                requiresManagerVarianceApproval(
                  parseFloat(countedCashInput) - liveStats.expectedCash,
                  varianceApprovalLimit
                ) && (
                  <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
                      <ShieldCheck className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        Manager PIN Required (variance exceeds {currency} {varianceApprovalLimit.toLocaleString()})
                      </span>
                    </div>
                    <p className="text-[11px] text-rose-700">
                      A manager, supervisor, or owner must authorize this cash variance before the shift can close.
                    </p>
                    <input
                      id="close-shift-manager-pin-input"
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={closeManagerPin}
                      onChange={(e) => {
                        setCloseManagerPin(e.target.value);
                        setCloseManagerPinError(null);
                      }}
                      placeholder="Enter manager / owner PIN"
                      className="w-full px-3.5 py-2.5 bg-white border border-rose-300 rounded-xl text-xs font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-hidden focus:border-rose-600"
                    />
                    {closeManagerPinError && (
                      <p className="text-[11px] text-rose-700 font-semibold">{closeManagerPinError}</p>
                    )}
                  </div>
                )}

              {/* Modal Buttons */}
              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsCloseModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isVerifyingClosePin}
                  className="px-6 py-2.5 rounded-xl text-xs font-black text-white bg-slate-900 hover:bg-black disabled:opacity-60 transition cursor-pointer shadow-md"
                >
                  {isVerifyingClosePin ? 'Verifying PIN...' : 'Finalize & Close Shift'}
                </button>
              </div>
            </form>
          </div>
        )}
      </ModalOverlay>

      {/* ================= RECONCILIATION SLIP (X/Z-REPORT) MODAL ================= */}
      <ShiftReconciliationSlipModal
        shift={selectedSlipShift}
        isOpen={isSlipModalOpen}
        onClose={() => setIsSlipModalOpen(false)}
        isMidShiftXReport={isMidShiftAuditSlip}
      />

      {/* ================= SUMMARY ALERT RULES MODAL ================= */}
      <ShiftSummarySettingsModal
        isOpen={isSummarySettingsOpen}
        onClose={() => setIsSummarySettingsOpen(false)}
      />
    </div>
  );
};
