import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Search,
  RotateCcw,
  AlertCircle,
  ArrowLeft,
  Plus,
  Minus,
  Check,
  Receipt,
  KeyRound,
  ShieldCheck,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { Transaction } from '../types';
import { getItemDiscountedUnitPrice } from '../utils/discountUtils';
import { ModalOverlay } from './common/MotionPrimitives';

const RETURN_REASONS = [
  'Customer Changed Mind',
  'Defective / Damaged Item',
  'Wrong Item / Variant Purchased',
  'Expired Product',
  'Pricing Discrepancy / Overcharge',
  'Customer Unsatisfied with Quality',
  'Store Discretionary Goodwill',
  'Other / Custom Reason',
];

export const ReturnsModal: React.FC = () => {
  const {
    isReturnsModalOpen,
    closeReturnsModal,
    selectedReturnTx,
    transactions,
    currentLocation,
    currentCashier,
    systemUsers,
    verifyManagerOverridePin,
    processRefund,
    lookupCloudTransaction,
    isOnline,
    isDemoSession,
    can,
  } = usePos();

  const isDirectlyAuthorized = can('processRefunds');

  // Navigation within modal
  const [activeTx, setActiveTx] = useState<Transaction | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'eligible' | 'partially_refunded' | 'refunded'>('all');
  const [cloudMatches, setCloudMatches] = useState<Transaction[]>([]);
  const [isSearchingCloud, setIsSearchingCloud] = useState(false);
  const [cloudSearchNotice, setCloudSearchNotice] = useState<string | null>(null);

  // Refund Form State
  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});
  const [restockSettings, setRestockSettings] = useState<Record<string, boolean>>({});
  const [itemReasons, setItemReasons] = useState<Record<string, string>>({});
  const [refundMethod, setRefundMethod] = useState<'original' | 'cash' | 'mpesa' | 'card' | 'store_credit'>('original');
  const [generalReason, setGeneralReason] = useState<string>(RETURN_REASONS[0]);
  const [customNote, setCustomNote] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Supervisor Override State (Edge Case 1)
  const [isSupervisorPromptOpen, setIsSupervisorPromptOpen] = useState(false);
  const [supervisorPin, setSupervisorPin] = useState('');
  const [selectedSupervisorId, setSelectedSupervisorId] = useState('');
  const [isVerifyingSupervisorPin, setIsVerifyingSupervisorPin] = useState(false);
  const [supervisorPinError, setSupervisorPinError] = useState('');

  // Sync activeTx with selectedReturnTx prop if provided
  useEffect(() => {
    if (selectedReturnTx) {
      setActiveTx(selectedReturnTx);
      initializeReturnState(selectedReturnTx);
    } else {
      setActiveTx(null);
    }
  }, [selectedReturnTx, isReturnsModalOpen]);

  // Reset form when active transaction changes
  const initializeReturnState = (tx: Transaction) => {
    const initialQty: Record<string, number> = {};
    const initialRestock: Record<string, boolean> = {};
    const initialReasons: Record<string, string> = {};

    // Calculate previously refunded quantities for each line item
    const previouslyRefundedMap: Record<string, number> = {};
    (tx.refunds || []).forEach((ref) => {
      ref.items.forEach((it) => {
        previouslyRefundedMap[it.productId] = (previouslyRefundedMap[it.productId] || 0) + it.quantity;
      });
    });

    tx.items.forEach((it) => {
      initialQty[it.productId] = 0; // Default to 0 selected
      initialRestock[it.productId] = true; // Default to restock
      initialReasons[it.productId] = generalReason;
    });

    setSelectedQuantities(initialQty);
    setRestockSettings(initialRestock);
    setItemReasons(initialReasons);
    setRefundMethod('original');
    setCustomNote('');
    setCustomerName(tx.paymentDetails.mpesaPhone ? `M-Pesa Customer` : '');
    setCustomerPhone(tx.paymentDetails.mpesaPhone || '');
    setErrorMessage(null);
  };

  // Filter local 7-day window + any matched 5-year cloud archive receipts
  const localIds = useMemo(
    () => new Set((transactions || []).map((tx) => tx.id)),
    [transactions]
  );

  const combinedTransactions = useMemo(() => {
    const map = new Map<string, Transaction>();
    (transactions || []).forEach((tx) => map.set(tx.id, tx));
    cloudMatches.forEach((tx) => map.set(tx.id, tx));
    return Array.from(map.values());
  }, [transactions, cloudMatches]);

  const handleSearchCloudArchive = async (explicitQuery?: string) => {
    const q = (explicitQuery ?? searchQuery).trim();
    if (!q) return;
    if (isDemoSession) {
      setCloudSearchNotice('Cloud archive lookup applies to live merchant stores.');
      return;
    }
    if (!isOnline) {
      setCloudSearchNotice('Terminal is offline — connect to search receipts older than 7 days.');
      return;
    }
    setIsSearchingCloud(true);
    setCloudSearchNotice(null);
    try {
      const results = await lookupCloudTransaction(q);
      setCloudMatches(results);
      if (results.length === 0) {
        setCloudSearchNotice(
          `No receipt found in 5-year cloud archive matching "${q}". Check the exact Receipt # or M-Pesa code.`
        );
      } else {
        setCloudSearchNotice(
          `Found ${results.length} archived receipt${results.length > 1 ? 's' : ''} in 5-year cloud ledger.`
        );
      }
    } catch {
      setCloudSearchNotice('Could not reach cloud archive. Please retry.');
    } finally {
      setIsSearchingCloud(false);
    }
  };

  const filteredTransactions = useMemo(() => {
    return combinedTransactions.filter((tx) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        tx.receiptNumber.toLowerCase().includes(q) ||
        tx.id.toLowerCase().includes(q) ||
        tx.cashierName.toLowerCase().includes(q) ||
        tx.paymentMethod.toLowerCase().includes(q) ||
        tx.paymentDetails.mpesaCode?.toLowerCase().includes(q) ||
        tx.paymentDetails.mpesaPhone?.includes(q) ||
        tx.items.some((it) => it.productName.toLowerCase().includes(q) || it.sku.toLowerCase().includes(q));

      if (!matchesSearch) return false;

      if (statusFilter === 'eligible') {
        return tx.status !== 'refunded';
      }
      if (statusFilter === 'partially_refunded') {
        return tx.status === 'partially_refunded';
      }
      if (statusFilter === 'refunded') {
        return tx.status === 'refunded';
      }
      return true;
    });
  }, [combinedTransactions, searchQuery, statusFilter]);

  // Selected Transaction Analytics & Limits
  const previouslyRefundedMap: Record<string, number> = {};
  if (activeTx) {
    (activeTx.refunds || []).forEach((ref) => {
      ref.items.forEach((it) => {
        previouslyRefundedMap[it.productId] = (previouslyRefundedMap[it.productId] || 0) + it.quantity;
      });
    });
  }

  // Calculate live refund totals based on selected quantities
  let totalItemsToReturn = 0;
  let calculatedSubtotalRefund = 0;
  let calculatedTaxRefund = 0;
  let calculatedTotalRefund = 0;
  let totalRestockUnits = 0;

  if (activeTx) {
    const isExclusivePricing = activeTx.pricingType === 'exclusive';
    activeTx.items.forEach((it) => {
      const returnQty = selectedQuantities[it.productId] || 0;
      if (returnQty > 0) {
        totalItemsToReturn += returnQty;
        if (restockSettings[it.productId]) {
          totalRestockUnits += returnQty;
        }

        const discountedUnitPrice = getItemDiscountedUnitPrice(it);
        const rate = Number(it.taxRate || 0);
        let lineSubtotal: number;
        let lineTax: number;
        let lineTotal: number;

        if (isExclusivePricing) {
          lineSubtotal = discountedUnitPrice * returnQty;
          lineTax = lineSubtotal * rate;
          lineTotal = lineSubtotal + lineTax;
        } else {
          lineTotal = discountedUnitPrice * returnQty;
          lineSubtotal = lineTotal / (1 + rate);
          lineTax = lineTotal - lineSubtotal;
        }

        calculatedSubtotalRefund += lineSubtotal;
        calculatedTaxRefund += lineTax;
        calculatedTotalRefund += lineTotal;
      }
    });
  }

  const handleSelectTransaction = (tx: Transaction) => {
    setActiveTx(tx);
    initializeReturnState(tx);
  };

  const handleQuantityChange = (productId: string, newQty: number, maxQty: number) => {
    const clamped = Math.max(0, Math.min(newQty, maxQty));
    setSelectedQuantities((prev) => ({
      ...prev,
      [productId]: clamped,
    }));
  };

  const handleToggleRestock = (productId: string) => {
    setRestockSettings((prev) => ({
      ...prev,
      [productId]: !prev[productId],
    }));
  };

  const handleSelectAllReturn = () => {
    if (!activeTx) return;
    const allQty: Record<string, number> = {};
    activeTx.items.forEach((it) => {
      const alreadyRefunded = previouslyRefundedMap[it.productId] || 0;
      const eligible = Math.max(0, it.quantity - alreadyRefunded);
      allQty[it.productId] = eligible;
    });
    setSelectedQuantities(allQty);
  };

  const handleClearAllReturn = () => {
    if (!activeTx) return;
    const allQty: Record<string, number> = {};
    activeTx.items.forEach((it) => {
      allQty[it.productId] = 0;
    });
    setSelectedQuantities(allQty);
  };

  const handleSubmitRefund = async () => {
    if (!activeTx) return;
    if (totalItemsToReturn === 0) {
      setErrorMessage('Please select at least 1 item quantity to return.');
      return;
    }

    // Cashiers require supervisor override PIN
    if (!isDirectlyAuthorized) {
      setIsSupervisorPromptOpen(true);
      setSupervisorPin('');
      setSupervisorPinError('');
      return;
    }

    await executeRefund();
  };

  const handleAuthorizeAndExecuteRefund = async () => {
    if (!supervisorPin.trim()) {
      setSupervisorPinError('Supervisor Override PIN is required');
      return;
    }

    setIsVerifyingSupervisorPin(true);
    setSupervisorPinError('');

    try {
      const result = await verifyManagerOverridePin(supervisorPin, selectedSupervisorId || undefined);
      if (!result.success) {
        setSupervisorPinError(result.error || 'Invalid supervisor PIN. Try again.');
        setIsVerifyingSupervisorPin(false);
        return;
      }

      setIsSupervisorPromptOpen(false);
      await executeRefund({
        id: result.managerId || selectedSupervisorId || 'supervisor-mgr',
        name: result.managerName || 'Store Supervisor',
        role: result.managerRole || 'supervisor',
      });
    } catch {
      setSupervisorPinError('Verification error. Please retry.');
    } finally {
      setIsVerifyingSupervisorPin(false);
    }
  };

  const executeRefund = async (overrideSupervisor?: { id: string; name: string; role: string }) => {
    if (!activeTx) return;
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const refundItems = activeTx.items
        .filter((it) => (selectedQuantities[it.productId] || 0) > 0)
        .map((it) => ({
          productId: it.productId,
          quantity: selectedQuantities[it.productId],
          restockToInventory: restockSettings[it.productId] ?? true,
          reason: itemReasons[it.productId] || generalReason,
        }));

      const resolvedRefundMethod =
        refundMethod === 'original'
          ? (activeTx.paymentMethod as 'cash' | 'mpesa' | 'card')
          : refundMethod;

      const result = await processRefund({
        transactionId: activeTx.id,
        refundMethod: resolvedRefundMethod,
        refundReason: generalReason,
        refundNote: customNote,
        customerName,
        customerPhone,
        items: refundItems,
        authorizingSupervisorId: overrideSupervisor?.id || (isDirectlyAuthorized ? currentCashier.id : undefined),
        authorizingSupervisorName: overrideSupervisor?.name || (isDirectlyAuthorized ? currentCashier.name : undefined),
        authorizingSupervisorRole: overrideSupervisor?.role || (isDirectlyAuthorized ? currentCashier.role : undefined),
        isSupervisorOverride: !isDirectlyAuthorized || !!overrideSupervisor,
        supervisorOverrideReason: generalReason,
        transactionOverride: activeTx,
      });

      if (!result.success) {
        setErrorMessage(result.error || 'Refund operation could not be completed.');
      } else {
        // Modal cleanly closes and activeRefundReceipt takes over
        closeReturnsModal();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown refund failure';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
    <ModalOverlay
      isOpen={isReturnsModalOpen}
      onBackdropClick={closeReturnsModal}
      id="returns-and-refunds-modal"
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      backdropClassName="bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-4xl"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col w-full max-w-4xl max-h-[95vh] overflow-hidden">
        {/* Header */}
        <div className="bg-slate-900 dark:bg-slate-950 text-white px-5 py-4 flex items-center justify-between shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-black tracking-tight">Returns & Refunds Desk</h2>
              <p className="text-[11px] text-slate-400">
                Process customer item returns, restock inventory, and issue official credit notes
              </p>
            </div>
          </div>
          <button
            onClick={closeReturnsModal}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 dark:bg-slate-950">
          {errorMessage && (
            <div className="mb-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {!activeTx ? (
            /* ================= STAGE 1: LOOKUP TRANSACTIONS ================= */
            <div className="space-y-4">
              {/* Search Bar & Quick Filters */}
              <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
                    <input
                      type="text"
                      placeholder="Search receipt # (e.g. RCP-2026-9918), M-Pesa code, phone, or product..."
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (!e.target.value.trim()) setCloudSearchNotice(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && searchQuery.trim()) {
                          e.preventDefault();
                          void handleSearchCloudArchive();
                        }
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 pl-9 pr-14 text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCloudSearchNotice(null);
                        }}
                        className="absolute right-3 top-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {!isDemoSession && (
                    <button
                      type="button"
                      onClick={() => void handleSearchCloudArchive()}
                      disabled={isSearchingCloud || !searchQuery.trim()}
                      className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isSearchingCloud ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>Searching 5yr Archive...</span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span>Search 5-Year Cloud</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {cloudSearchNotice && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">{cloudSearchNotice}</p>
                )}

                <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
                  <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 whitespace-nowrap">Filter:</span>
                  {[
                    { id: 'all', label: 'All Sales' },
                    { id: 'eligible', label: 'Eligible for Return' },
                    { id: 'partially_refunded', label: 'Partially Refunded' },
                    { id: 'refunded', label: 'Fully Refunded' },
                  ].map((filter) => (
                    <button
                      key={filter.id}
                      type="button"
                      onClick={() => setStatusFilter(filter.id as any)}
                      className={`px-3 py-1.5 rounded-lg font-bold text-xs whitespace-nowrap transition cursor-pointer ${
                        statusFilter === filter.id
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Transactions List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 px-1 tabular-nums">
                  <span>
                    Found {filteredTransactions.length} transaction records · 7-day hot window
                    {cloudMatches.length > 0 ? ` + ${cloudMatches.length} archived` : ''}
                  </span>
                  <span>Select any sale to begin return</span>
                </div>

                {filteredTransactions.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-slate-400 dark:text-slate-500 space-y-2.5">
                    <Receipt className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 stroke-1" />
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No matching transactions in 7-day window</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Older receipts across 5 years can be retrieved directly by Receipt # or M-Pesa code.
                    </p>
                    {!isDemoSession && searchQuery.trim().length >= 3 && (
                      <button
                        type="button"
                        onClick={() => void handleSearchCloudArchive()}
                        disabled={isSearchingCloud}
                        className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                      >
                        {isSearchingCloud ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5" />
                        )}
                        <span>Search 5-Year Cloud Archive for "{searchQuery.trim()}"</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredTransactions.map((tx) => {
                      const isFullyRefunded = tx.status === 'refunded';
                      const isPartiallyRefunded = tx.status === 'partially_refunded';
                      const refundCount = tx.refunds?.length || 0;
                      const isFromCloudArchive = !localIds.has(tx.id);

                      return (
                        <div
                          key={tx.id}
                          onClick={() => handleSelectTransaction(tx)}
                          className={`bg-white dark:bg-slate-900 p-4 rounded-xl border transition cursor-pointer hover:shadow-md flex flex-col justify-between ${
                            isFullyRefunded
                              ? 'border-slate-200 dark:border-slate-800 opacity-75 bg-slate-50/60 dark:bg-slate-900/60'
                              : isPartiallyRefunded
                              ? 'border-amber-300 dark:border-amber-700/70 hover:border-amber-400 dark:hover:border-amber-500'
                              : 'border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500'
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-black text-xs text-slate-900 dark:text-slate-100">
                                    #{tx.receiptNumber}
                                  </span>
                                  {isFullyRefunded ? (
                                    <span className="text-red-700 dark:text-red-400 text-[10px] font-bold">
                                      · Fully Refunded
                                    </span>
                                  ) : isPartiallyRefunded ? (
                                    <span className="text-amber-800 dark:text-amber-400 text-[10px] font-bold">
                                      · Partial Refund
                                    </span>
                                  ) : (
                                    <span className="text-emerald-700 dark:text-emerald-400 text-[10px] font-bold">
                                      · Completed
                                    </span>
                                  )}
                                  {isFromCloudArchive && (
                                    <span className="text-blue-700 dark:text-blue-400 text-[10px] font-semibold">
                                      · Cloud Archive
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                                  {new Date(tx.timestamp).toLocaleString()} · {tx.locationName}
                                </div>
                              </div>

                              <div className="text-right">
                                <div className="text-sm font-black text-slate-900 dark:text-slate-100">
                                  {currentLocation.currency} {tx.total.toFixed(2)}
                                </div>
                                <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500">
                                  {tx.paymentMethod}
                                </div>
                              </div>
                            </div>

                            {/* Line items preview */}
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-1 border-t border-slate-100 dark:border-slate-800 pt-2 mb-2">
                              {tx.items.map((it) => `${it.quantity}x ${it.productName}`).join(', ')}
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-50 dark:border-slate-800/80">
                            <span>Cashier: {tx.cashierName}</span>
                            {refundCount > 0 ? (
                              <span className="text-amber-700 dark:text-amber-400 font-bold">
                                {refundCount} past refund record{refundCount > 1 ? 's' : ''} (Total: {currentLocation.currency} {(tx.totalRefunded || 0).toFixed(2)})
                              </span>
                            ) : (
                              <span className="text-blue-600 dark:text-blue-400 font-bold">Click to process return →</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* ================= STAGE 2: PROCESS RETURN ON SELECTED TRANSACTION ================= */
            <div className="space-y-5">
              {/* Back navigation */}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setActiveTx(null)}
                  className="flex items-center gap-1 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-lg shadow-2xs transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Choose Different Sale</span>
                </button>

                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono font-bold">
                  Receipt: #{activeTx.receiptNumber}
                </span>
              </div>

              {/* Selected Transaction Summary Card */}
              <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 dark:text-slate-500 text-[10px] font-bold block uppercase">Original Sale</span>
                    <span className="font-mono font-black text-slate-800 dark:text-slate-100 text-sm">
                      {currentLocation.currency} {activeTx.total.toFixed(2)}
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">
                      {new Date(activeTx.timestamp).toLocaleString()}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-400 dark:text-slate-500 text-[10px] font-bold block uppercase">Payment Method</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 uppercase">
                      {activeTx.paymentMethod}
                    </span>
                    {activeTx.paymentDetails.mpesaCode && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono block">
                        Code: {activeTx.paymentDetails.mpesaCode}
                      </span>
                    )}
                  </div>

                  <div>
                    <span className="text-slate-400 dark:text-slate-500 text-[10px] font-bold block uppercase">Store Branch</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">{activeTx.locationName}</span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">
                      Cashier: {activeTx.cashierName}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-400 dark:text-slate-500 text-[10px] font-bold block uppercase">Return Status</span>
                    {activeTx.status === 'refunded' ? (
                      <span className="inline-block bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300 font-black text-[10px] px-2 py-0.5 rounded">
                        100% REFUNDED
                      </span>
                    ) : activeTx.status === 'partially_refunded' ? (
                      <span className="inline-block bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-black text-[10px] px-2 py-0.5 rounded">
                        PARTIAL ({currentLocation.currency} {(activeTx.totalRefunded || 0).toFixed(2)} refunded)
                      </span>
                    ) : (
                      <span className="inline-block bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-black text-[10px] px-2 py-0.5 rounded">
                        FULLY ELIGIBLE
                      </span>
                    )}
                  </div>
                </div>

                {/* Previous Refunds Details (if any) */}
                {activeTx.refunds && activeTx.refunds.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                    <span className="font-bold text-slate-700 dark:text-slate-200 text-[11px] block">Past Refund Audit Trail:</span>
                    {activeTx.refunds.map((ref, i) => (
                      <div key={i} className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 p-1.5 rounded">
                        <span>
                          <strong className="text-slate-700 dark:text-slate-200">{ref.refundNumber}</strong> • {new Date(ref.timestamp).toLocaleDateString()} ({ref.refundReason})
                        </span>
                        <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                          -{currentLocation.currency} {ref.totalRefund.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {activeTx.status === 'refunded' ? (
                <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-200 p-5 rounded-xl text-center">
                  <AlertCircle className="w-8 h-8 text-red-500 dark:text-red-400 mx-auto mb-2" />
                  <h3 className="font-bold text-sm">All Items in this receipt have already been refunded</h3>
                  <p className="text-xs text-red-600 dark:text-red-300 mt-1 max-w-md mx-auto">
                    This transaction has been reconciled and settled. No further items are available for return.
                  </p>
                </div>
              ) : (
                /* Item Selection & Return Details Form */
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  {/* Left 2 Cols: Line Item Selection */}
                  <div className="lg:col-span-2 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                        Select Items to Return
                      </h3>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSelectAllReturn}
                          className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 px-2 py-1 rounded transition cursor-pointer"
                        >
                          Return All
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAllReturn}
                          className="text-[11px] font-bold text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2 py-1 rounded transition cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {activeTx.items.map((it) => {
                        const alreadyRefunded = previouslyRefundedMap[it.productId] || 0;
                        const maxReturnable = Math.max(0, it.quantity - alreadyRefunded);
                        const currentReturnQty = selectedQuantities[it.productId] || 0;
                        const isRestocked = restockSettings[it.productId] ?? true;
                        const discountedUnitPrice = it.unitPrice * (1 - it.discountPercent / 100);
                        const lineReturnAmount = discountedUnitPrice * currentReturnQty;

                        if (maxReturnable === 0) {
                          return (
                            <div
                              key={it.productId}
                              className="bg-white/60 dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 opacity-60 flex items-center justify-between text-xs"
                            >
                              <div>
                                <span className="font-bold text-slate-700 dark:text-slate-300">{it.productName}</span>
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-mono">
                                  {it.quantity} purchased • All {alreadyRefunded} previously refunded
                                </span>
                              </div>
                              <span className="text-[10px] font-black bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded">
                                Fully Returned
                              </span>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={it.productId}
                            className={`p-3.5 rounded-xl border transition ${
                              currentReturnQty > 0
                                ? 'bg-white dark:bg-slate-900 border-blue-500 shadow-xs'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                                    {it.productName}
                                  </h4>
                                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                                    SKU: {it.sku}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  Paid {currentLocation.currency} {discountedUnitPrice.toFixed(2)} ea •{' '}
                                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                                    {maxReturnable} of {it.quantity} eligible
                                  </span>
                                  {alreadyRefunded > 0 && ` (${alreadyRefunded} returned prior)`}
                                </div>
                              </div>

                              {/* Quantity Stepper */}
                              <div className="flex items-center gap-3 shrink-0">
                                <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-950 overflow-hidden">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleQuantityChange(it.productId, currentReturnQty - 1, maxReturnable)
                                    }
                                    className="w-8 h-8 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 font-bold transition cursor-pointer"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="w-8 text-center text-xs font-black text-slate-800 dark:text-slate-100">
                                    {currentReturnQty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleQuantityChange(it.productId, currentReturnQty + 1, maxReturnable)
                                    }
                                    className="w-8 h-8 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 font-bold transition cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <div className="min-w-[70px] text-right">
                                  <span className="text-xs font-black text-slate-900 dark:text-slate-100">
                                    {currentLocation.currency} {lineReturnAmount.toFixed(2)}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Additional line-item controls when selected */}
                            {currentReturnQty > 0 && (
                              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
                                <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={isRestocked}
                                    onChange={() => handleToggleRestock(it.productId)}
                                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                                  />
                                  <span>Restock {currentReturnQty} unit(s) to store inventory</span>
                                </label>

                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  isRestocked ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                }`}>
                                  {isRestocked ? '+ Stock Reversal' : 'Damaged / Disposed'}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Col: Refund Method, Reason & Confirmation Card */}
                  <div className="space-y-4">
                    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs space-y-3.5">
                      <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                        Refund Options
                      </h3>

                      {/* Refund Payment Channel */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          Refund Disbursement Method
                        </label>
                        <select
                          value={refundMethod}
                          onChange={(e) => setRefundMethod(e.target.value as any)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500"
                        >
                          <option value="original">
                            Original Payment Method ({activeTx.paymentMethod.toUpperCase()})
                          </option>
                          <option value="cash">Cash Tender</option>
                          <option value="mpesa">M-Pesa Refund</option>
                          <option value="card">Card Reversal</option>
                          <option value="store_credit">Store Credit Voucher</option>
                        </select>
                      </div>

                      {/* Return Reason */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          Reason for Return
                        </label>
                        <select
                          value={generalReason}
                          onChange={(e) => setGeneralReason(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500"
                        >
                          {RETURN_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Optional Note */}
                      <div>
                        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                          Auditor / Cashier Note (Optional)
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Broken seal, receipt presented..."
                          value={customNote}
                          onChange={(e) => setCustomNote(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500"
                        />
                      </div>

                      {/* Customer Contact for Refund Voucher */}
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                            Customer Name
                          </label>
                          <input
                            type="text"
                            placeholder="Optional"
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md p-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                            Customer Phone
                          </label>
                          <input
                            type="text"
                            placeholder="2547..."
                            value={customerPhone}
                            onChange={(e) => setCustomerPhone(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md p-1.5 text-xs font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600"
                          />
                        </div>
                      </div>

                      {/* Calculations Summary Box */}
                      <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                        <div className="flex justify-between text-slate-500 dark:text-slate-400">
                          <span>Items to return:</span>
                          <span className="font-bold text-slate-800 dark:text-slate-100">{totalItemsToReturn} units</span>
                        </div>
                        <div className="flex justify-between text-slate-500 dark:text-slate-400">
                          <span>Subtotal refund:</span>
                          <span>{currentLocation.currency} {calculatedSubtotalRefund.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-slate-500 dark:text-slate-400">
                          <span>VAT (16%) refund:</span>
                          <span>{currentLocation.currency} {calculatedTaxRefund.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-sm font-black text-amber-700 dark:text-amber-400 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                          <span>Total Refund Due:</span>
                          <span>{currentLocation.currency} {calculatedTotalRefund.toFixed(2)}</span>
                        </div>

                        {totalRestockUnits > 0 && (
                          <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold pt-1 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            <span>{totalRestockUnits} units will be restocked to {currentLocation.name}</span>
                          </div>
                        )}
                      </div>

                      {/* Process Refund Action Button */}
                      <button
                        type="button"
                        disabled={totalItemsToReturn === 0 || isSubmitting}
                        onClick={handleSubmitRefund}
                        className="w-full bg-amber-600 hover:bg-amber-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-white font-black py-3 px-4 rounded-xl shadow-md hover:shadow-lg transition text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {isSubmitting ? (
                          <span>Processing Cloud Reconcile...</span>
                        ) : (
                          <>
                            <RotateCcw className="w-4 h-4" />
                            <span>
                              Issue Refund ({currentLocation.currency} {calculatedTotalRefund.toFixed(2)})
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer info banner */}
        <div className="bg-slate-100 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 py-2.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between shrink-0">
          <span>
            Operating Terminal: <strong className="text-slate-700 dark:text-slate-200">{currentLocation.name}</strong> • Cashier: <strong className="text-slate-700 dark:text-slate-200">{currentCashier.name}</strong>
          </span>
          <span className="text-[10px] text-slate-400 dark:text-slate-500">
            Returns comply with KRA Electronic Tax Register standards
          </span>
        </div>
      </div>
    </ModalOverlay>

      {/* Supervisor Override PIN Modal (Edge Case 1) */}
      <ModalOverlay
        isOpen={isSupervisorPromptOpen}
        onBackdropClick={() => setIsSupervisorPromptOpen(false)}
        containerClassName="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4"
        backdropClassName="bg-slate-950/60 dark:bg-slate-950/80 soko-frosted-backdrop"
        panelClassName="relative z-10 w-full max-w-sm"
      >
        <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
            <div className="bg-amber-600 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
                  <KeyRound className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-black">Supervisor Authorization</h3>
                  <p className="text-[11px] text-amber-100">Refund Override Required</p>
                </div>
              </div>
              <button
                onClick={() => setIsSupervisorPromptOpen(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 p-2.5 rounded-xl text-amber-800 dark:text-amber-200 text-[11px] space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Cashier Refund Audit Guardrail</span>
                </div>
                <p className="text-amber-700 dark:text-amber-300">
                  Performing Operator: <strong>{currentCashier.name}</strong> ({currentCashier.role}).
                  Attribution remains with this account; authorizing supervisor is captured as a distinct audit field.
                </p>
              </div>

              {systemUsers.filter((u) => can('processRefunds', u.role)).length > 1 && (
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Select Supervisor / Manager
                  </label>
                  <select
                    value={selectedSupervisorId}
                    onChange={(e) => setSelectedSupervisorId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Any Eligible Supervisor</option>
                    {systemUsers
                      .filter((u) => can('processRefunds', u.role))
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.role.replace('_', ' ')})
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Supervisor 4-Digit Security PIN
                </label>
                <input
                  type="password"
                  maxLength={6}
                  value={supervisorPin}
                  onChange={(e) => {
                    setSupervisorPin(e.target.value);
                    setSupervisorPinError('');
                  }}
                  placeholder="••••"
                  autoFocus
                  className="w-full tracking-widest text-center text-lg font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                />
              </div>

              {supervisorPinError && (
                <p className="text-xs text-red-600 dark:text-red-400 font-bold text-center animate-shake">
                  {supervisorPinError}
                </p>
              )}
            </div>

            <div className="bg-slate-50 dark:bg-slate-950 p-4 border-t border-slate-200 dark:border-slate-800 flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setIsSupervisorPromptOpen(false)}
                className="px-3.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isVerifyingSupervisorPin || !supervisorPin.trim()}
                onClick={handleAuthorizeAndExecuteRefund}
                className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                {isVerifyingSupervisorPin ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Authorize & Issue Refund</span>
                  </>
                )}
              </button>
            </div>
        </div>
      </ModalOverlay>
    </>
  );
};
