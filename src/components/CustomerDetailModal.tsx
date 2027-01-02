import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Phone,
  Mail,
  MapPin,
  CreditCard,
  ShoppingCart,
  Calendar,
  Star,
  Receipt,
  FileText,
  TrendingUp,
  Award,
  Wallet,
  Edit2,
  Trash2,
  Plus,
  Eye,
  EyeOff,
  ShieldCheck,
  FileCheck,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Customer, CustomerCreditLedgerEntry } from '../types';
import { usePos } from '../context/PosContext';
import { resolveKraPinVerificationForPin } from '../utils/kraPinVerification';
import { auth } from '../lib/firebase';
import {
  getCustomerCreditLedgerFromFirestore,
  isDemoBusinessId,
  isDemoRecordId,
  mergeCustomerCreditLedgerEntries,
} from '../lib/firestoreService';
import { fetchCustomerLedgerOnServer } from '../lib/posServerApi';
import { getStaffTerminalToken } from '../lib/pinSecurityService';
import {
  canViewUnmaskedCustomerPii,
  isCustomerAnonymized,
  maskPhoneNumber,
  maskEmailAddress,
  maskAddress,
  maskKraPin,
} from '../utils/privacyAndKraSecurity';
import { ModalOverlay } from './common/MotionPrimitives';

interface CustomerDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer | null;
  onEditCustomer: (customer: Customer) => void;
  onOpenCreditAdjustment: (customer: Customer) => void;
  onAssignToCart: (customer: Customer) => void;
}

export const CustomerDetailModal: React.FC<CustomerDetailModalProps> = ({
  isOpen,
  onClose,
  customer,
  onEditCustomer,
  onOpenCreditAdjustment,
  onAssignToCart,
}) => {
  const {
    transactions,
    currentLocation,
    setActiveReceipt,
    redeemCustomerLoyaltyPoints,
    showToast,
    deleteCustomer,
    anonymizeCustomer,
    currentUser,
    isSuperAdmin,
    logAdminActivity,
    loyaltySettings,
    requireCapability,
  } = usePos();

  const [activeTab, setActiveTab] = useState<'overview' | 'history' | 'ledger'>('overview');
  const [pointsToRedeemInput, setPointsToRedeemInput] = useState('');
  const [isRedeemingPoints, setIsRedeemingPoints] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isPiiRevealed, setIsPiiRevealed] = useState(false);
  const [isAnonymizing, setIsAnonymizing] = useState(false);
  const [fetchedLedgerState, setFetchedLedgerState] = useState<{
    customerId: string;
    entries: CustomerCreditLedgerEntry[];
  }>({ customerId: '', entries: [] });
  const [isLoadingLedger, setIsLoadingLedger] = useState(false);
  const [ledgerRefreshNonce, setLedgerRefreshNonce] = useState(0);

  useEffect(() => {
    setIsPiiRevealed(false);
    setIsConfirmingDelete(false);
  }, [customer?.id, isOpen]);

  const lastCustomerRef = useRef<Customer | null>(customer);
  if (customer) {
    lastCustomerRef.current = customer;
  }
  const activeCustomer = customer ?? lastCustomerRef.current;

  useEffect(() => {
    const targetCustomer = customer;
    if (!isOpen || !targetCustomer?.id) return;
    if (isDemoRecordId(targetCustomer.id) || isDemoBusinessId(targetCustomer.businessId)) {
      setFetchedLedgerState({ customerId: targetCustomer.id, entries: [] });
      setIsLoadingLedger(false);
      return;
    }

    let cancelled = false;
    setIsLoadingLedger(true);

    const loadSubcollectionLedger = async () => {
      try {
        let entries: CustomerCreditLedgerEntry[] = [];
        if (auth.currentUser) {
          entries = await getCustomerCreditLedgerFromFirestore(targetCustomer.id, 120);
        } else if (getStaffTerminalToken() && targetCustomer.businessId) {
          const res = await fetchCustomerLedgerOnServer(
            targetCustomer.businessId,
            targetCustomer.id
          );
          if (res.ok) {
            entries = res.entries;
          }
        }
        if (!cancelled) {
          setFetchedLedgerState({ customerId: targetCustomer.id, entries });
        }
      } catch (err) {
        console.warn('Customer ledger lazy-load notice:', err);
      } finally {
        if (!cancelled) {
          setIsLoadingLedger(false);
        }
      }
    };

    void loadSubcollectionLedger();
    return () => {
      cancelled = true;
    };
  }, [isOpen, customer?.id, customer?.businessId, customer?.storeCreditBalance, ledgerRefreshNonce]);

  const mergedLedger = useMemo(() => {
    if (!activeCustomer) return [];
    const subEntries =
      fetchedLedgerState.customerId === activeCustomer.id ? fetchedLedgerState.entries : [];
    return mergeCustomerCreditLedgerEntries(subEntries, activeCustomer.ledger);
  }, [activeCustomer, fetchedLedgerState]);

  // Filter transactions for this customer
  const customerTransactions = useMemo(() => {
    if (!activeCustomer) return [];
    return transactions.filter(
      (tx) =>
        tx.customerId === activeCustomer.id ||
        (tx.customerPhone && tx.customerPhone === activeCustomer.phone)
    );
  }, [transactions, activeCustomer]);

  if (!activeCustomer) return null;

  const currentBalance = activeCustomer.storeCreditBalance || 0;
  const isDebt = currentBalance < 0;
  const creditLimit = activeCustomer.creditLimit || 0;
  const availableCredit = Math.max(0, creditLimit + currentBalance);
  const canRevealPii = canViewUnmaskedCustomerPii(currentUser?.role, isSuperAdmin);
  const anonymized = isCustomerAnonymized(activeCustomer);
  const showUnmasked = canRevealPii && isPiiRevealed && !anonymized;
  const hasProtectedHistory =
    (activeCustomer.visitCount || 0) > 0 ||
    (activeCustomer.totalSpent || 0) > 0 ||
    mergedLedger.length > 0 ||
    customerTransactions.length > 0;

  const displayPhone = anonymized
    ? activeCustomer.phone
    : showUnmasked
    ? activeCustomer.phone
    : maskPhoneNumber(activeCustomer.phone);
  const displayEmail = anonymized
    ? ''
    : showUnmasked
    ? activeCustomer.email || ''
    : maskEmailAddress(activeCustomer.email);
  const displayAddress = anonymized
    ? ''
    : showUnmasked
    ? activeCustomer.address || ''
    : maskAddress(activeCustomer.address);
  const displayKraPin = anonymized
    ? ''
    : showUnmasked
    ? activeCustomer.kraPin || ''
    : maskKraPin(activeCustomer.kraPin);

  // Average basket value
  const avgBasket = activeCustomer.visitCount > 0 ? activeCustomer.totalSpent / activeCustomer.visitCount : 0;

  const handleToggleRevealPii = () => {
    if (!canRevealPii || anonymized) return;
    const next = !isPiiRevealed;
    setIsPiiRevealed(next);
    if (next) {
      logAdminActivity({
        category: 'customer',
        action: 'reveal_customer_pii',
        description: `Revealed unmasked PII in profile for ${activeCustomer.name}`,
        recordType: 'customer',
        recordId: activeCustomer.id,
      });
    }
  };

  const handleRedeemPoints = async () => {
    if (!requireCapability('loyaltyAndStoreCredit')) return;
    const pts = parseInt(pointsToRedeemInput, 10);
    if (!pts || pts <= 0) {
      showToast('Please enter a valid number of loyalty points to redeem', 'warning');
      return;
    }
    if (pts > (activeCustomer.loyaltyPoints || 0)) {
      showToast(`Cannot redeem more than current balance (${activeCustomer.loyaltyPoints} points)`, 'error');
      return;
    }

    setIsRedeemingPoints(true);
    const success = await redeemCustomerLoyaltyPoints(activeCustomer.id, pts);
    setIsRedeemingPoints(false);
    if (success) {
      setPointsToRedeemInput('');
      showToast(
        `Successfully redeemed ${pts} loyalty points (${currentLocation.currency} ${pts} value)`,
        'success'
      );
    }
  };

  const handleDeleteOrAnonymize = async () => {
    setIsAnonymizing(true);
    try {
      const ok = hasProtectedHistory
        ? await anonymizeCustomer(activeCustomer.id)
        : await deleteCustomer(activeCustomer.id);
      if (ok) {
        setIsConfirmingDelete(false);
        onClose();
      }
    } finally {
      setIsAnonymizing(false);
    }
  };

  return (
    <ModalOverlay
      isOpen={isOpen && Boolean(customer)}
      onBackdropClick={onClose}
      id="customer-detail-modal"
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden border border-slate-200 flex flex-col max-h-[94vh]">
        {/* Header Hero Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 text-white p-5 sm:p-6 shrink-0 relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-13 h-13 rounded-2xl bg-blue-600 text-white font-black text-xl flex items-center justify-center shadow-lg border-2 border-white/20 shrink-0">
                {activeCustomer.name
                  .split(' ')
                  .map((n) => n[0])
                  .join('')
                  .toUpperCase()
                  .slice(0, 2)}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-black tracking-tight">{activeCustomer.name}</h2>
                  {activeCustomer.tags?.map((tag) => (
                    <span
                      key={tag}
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-300 mt-1 flex-wrap">
                  <span className="flex items-center gap-1 font-mono">
                    <Phone className="w-3.5 h-3.5 text-emerald-400" />
                    {displayPhone}
                  </span>
                  {displayEmail && (
                    <span className="flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      {displayEmail}
                    </span>
                  )}
                  {displayAddress && (
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-rose-400" />
                      {displayAddress}
                    </span>
                  )}
                  {displayKraPin && (() => {
                    const kraMatch = resolveKraPinVerificationForPin(
                      activeCustomer.kraPin,
                      activeCustomer.kraPinVerification
                    );
                    return (
                      <span className="flex items-center gap-1 font-mono">
                        <FileCheck className="w-3.5 h-3.5 text-blue-300" />
                        PIN: {displayKraPin}
                        {kraMatch?.status === 'verified' && (
                          <span className="font-sans text-[10px] font-semibold text-emerald-300">
                            · KRA Verified{showUnmasked && kraMatch.taxpayerName ? ` (${kraMatch.taxpayerName})` : ''}
                          </span>
                        )}
                        {kraMatch?.status === 'invalid' && (
                          <span className="font-sans text-[10px] font-semibold text-rose-300">
                            · Invalid PIN
                          </span>
                        )}
                      </span>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2 self-end sm:self-auto flex-wrap">
              {canRevealPii && !anonymized && (
                <button
                  type="button"
                  onClick={handleToggleRevealPii}
                  className={`px-3 py-2 font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer border ${
                    showUnmasked
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 hover:bg-amber-500/30'
                      : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                  }`}
                  title={showUnmasked ? 'Mask personal contact details' : 'Reveal personal contact details (audited)'}
                >
                  {showUnmasked ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showUnmasked ? 'Hide PII' : 'Reveal PII'}</span>
                </button>
              )}

              {!anonymized && (
                <button
                  type="button"
                  onClick={() => onAssignToCart(activeCustomer)}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                  title="Assign this customer to current cart and open register"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>Ring Up Sale</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenCreditAdjustment(activeCustomer)}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                title="Record debt payment or credit advance"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Record Payment</span>
              </button>

              {!anonymized && (
                <button
                  type="button"
                  onClick={() => onEditCustomer(activeCustomer)}
                  className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-xl transition cursor-pointer"
                  title="Edit Customer Profile"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-xl transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="bg-slate-50 border-b border-slate-200 px-5 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`py-3 px-3.5 text-xs font-bold border-b-2 transition cursor-pointer ${
              activeTab === 'overview'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Overview & Metrics
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`py-3 px-3.5 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'history'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Purchase History</span>
            <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded-full font-mono">
              {customerTransactions.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`py-3 px-3.5 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'ledger'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Store Credit ("Daftari") Ledger</span>
            <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded-full font-mono">
              {isLoadingLedger && mergedLedger.length === 0 ? '...' : mergedLedger.length}
            </span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'overview' && (
            <div className="space-y-5">
              {anonymized && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-slate-700">
                  <ShieldCheck className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-slate-900">Anonymized under Kenya DPA 2019</div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Personal identifiers (name, phone, email, address, notes, KRA PIN) have been permanently redacted. Accounting totals and eTIMS fiscal records remain intact.
                    </p>
                  </div>
                </div>
              )}
              {/* Stat Cards Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <TrendingUp className="w-3 h-3 text-blue-600" />
                    <span>Lifetime Spend</span>
                  </div>
                  <div className="text-base sm:text-lg font-black text-slate-900 font-mono mt-1">
                    {currentLocation.currency} {activeCustomer.totalSpent.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Avg {currentLocation.currency} {avgBasket.toFixed(2)} / visit
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <ShoppingCart className="w-3 h-3 text-purple-600" />
                    <span>Visit Count</span>
                  </div>
                  <div className="text-base sm:text-lg font-black text-slate-900 mt-1">
                    {activeCustomer.visitCount} orders
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {activeCustomer.lastVisitAt
                      ? `Last: ${new Date(activeCustomer.lastVisitAt).toLocaleDateString()}`
                      : 'Never'}
                  </div>
                </div>

                <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1">
                    <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                    <span>Loyalty Points</span>
                  </div>
                  <div className="text-base sm:text-lg font-black text-amber-900 font-mono mt-1">
                    {activeCustomer.loyaltyPoints || 0} pts
                  </div>
                  <div className="text-[10px] text-amber-700 mt-0.5">
                    Value: {currentLocation.currency}{' '}
                    {(
                      (activeCustomer.loyaltyPoints || 0) /
                      (loyaltySettings.pointsPerCurrencyUnit > 0 ? loyaltySettings.pointsPerCurrencyUnit : 10)
                    ).toFixed(2)}
                  </div>
                </div>

                <div
                  className={`border rounded-xl p-3.5 ${
                    isDebt
                      ? 'bg-red-50/60 border-red-200'
                      : currentBalance > 0
                      ? 'bg-emerald-50/60 border-emerald-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Wallet className="w-3 h-3 text-indigo-600" />
                    <span>Tab / Store Credit</span>
                  </div>
                  <div
                    className={`text-base sm:text-lg font-black font-mono mt-1 ${
                      isDebt
                        ? 'text-red-700'
                        : currentBalance > 0
                        ? 'text-emerald-700'
                        : 'text-slate-800'
                    }`}
                  >
                    {isDebt ? '-' : '+'}
                    {currentLocation.currency} {Math.abs(currentBalance).toFixed(2)}
                  </div>
                  <div className="text-[10px] text-slate-600 mt-0.5">
                    {isDebt ? 'Customer owes store' : currentBalance > 0 ? 'Store credit balance' : 'Zero balance'}
                  </div>
                </div>
              </div>

              {/* Store Credit / Daftari Terms Box */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-indigo-600" />
                    <h3 className="text-xs font-bold text-slate-900">
                      Store Credit & "Daftari" Credit Facility
                    </h3>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      activeCustomer.isCreditAllowed
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {activeCustomer.isCreditAllowed ? 'Credit Authorized' : 'Cash / Digital Only'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[11px]">Approved Credit Limit</span>
                    <span className="font-bold text-slate-800 font-mono">
                      {currentLocation.currency} {creditLimit.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Current Tab / Debt</span>
                    <span
                      className={`font-bold font-mono ${
                        isDebt ? 'text-red-600 font-black' : 'text-slate-700'
                      }`}
                    >
                      {currentLocation.currency} {isDebt ? Math.abs(currentBalance).toFixed(2) : '0.00'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Remaining Purchasing Power</span>
                    <span className="font-bold text-emerald-600 font-mono">
                      {currentLocation.currency} {availableCredit.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Credit Limit utilization bar */}
                {creditLimit > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-[10px] text-slate-500 font-semibold">
                      <span>Limit Utilization</span>
                      <span>
                        {isDebt
                          ? `${Math.min(100, Math.round((Math.abs(currentBalance) / creditLimit) * 100))}%`
                          : '0%'}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          Math.abs(currentBalance) >= creditLimit
                            ? 'bg-red-600'
                            : Math.abs(currentBalance) > creditLimit * 0.7
                            ? 'bg-amber-500'
                            : 'bg-blue-600'
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            isDebt ? (Math.abs(currentBalance) / creditLimit) * 100 : 0
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Loyalty Points Redemption Box */}
              <div className="bg-amber-50/40 border border-amber-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-amber-100">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-600" />
                    <h3 className="text-xs font-bold text-slate-900">
                      Customer Loyalty Rewards Program
                    </h3>
                  </div>
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                    {loyaltySettings.pointsPerCurrencyUnit > 0 ? loyaltySettings.pointsPerCurrencyUnit : 10} Points = {currentLocation.currency} 1.00 Value
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-600 font-medium">
                      Available Points: <strong className="text-slate-900 font-black">{activeCustomer.loyaltyPoints || 0} pts</strong>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Earns 1 point per {currentLocation.currency} {loyaltySettings.spendPerPoint > 0 ? loyaltySettings.spendPerPoint : 100} spent automatically on checkout.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max={activeCustomer.loyaltyPoints || 0}
                      value={pointsToRedeemInput}
                      onChange={(e) => setPointsToRedeemInput(e.target.value)}
                      placeholder="Pts to redeem"
                      className="w-32 px-3 py-1.5 text-xs font-mono font-bold rounded-lg border border-amber-300 bg-white focus:outline-none focus:border-amber-600"
                    />
                    <button
                      type="button"
                      disabled={
                        isRedeemingPoints ||
                        !activeCustomer.loyaltyPoints ||
                        activeCustomer.loyaltyPoints <= 0 ||
                        !pointsToRedeemInput
                      }
                      onClick={handleRedeemPoints}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 disabled:bg-slate-300 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      Redeem
                    </button>
                  </div>
                </div>
              </div>

              {/* Notes & Client Timeline */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                    <span>Special Notes & Terms</span>
                  </div>
                  <p className="text-xs text-slate-600 whitespace-pre-wrap">
                    {activeCustomer.notes || 'No special notes recorded.'}
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs">
                  <div className="font-bold text-slate-700 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    <span>Relationship Timeline</span>
                  </div>
                  <div className="space-y-1 text-slate-600">
                    <div className="flex justify-between">
                      <span className="text-slate-400">First Visit:</span>
                      <span className="font-mono">
                        {activeCustomer.firstVisitAt
                          ? new Date(activeCustomer.firstVisitAt).toLocaleDateString()
                          : 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Last Active:</span>
                      <span className="font-mono">
                        {activeCustomer.lastVisitAt
                          ? new Date(activeCustomer.lastVisitAt).toLocaleDateString()
                          : 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Profile Created:</span>
                      <span className="font-mono">
                        {new Date(activeCustomer.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Delete / DPA 2019 Anonymize Safeguard */}
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">Client ID: {activeCustomer.id}</span>
                {anonymized ? (
                  <span className="inline-flex items-center gap-1.5 text-slate-600 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                    <span>Anonymized under Kenya DPA 2019</span>
                  </span>
                ) : !isConfirmingDelete ? (
                  <button
                    type="button"
                    onClick={() => setIsConfirmingDelete(true)}
                    className="text-red-600 hover:text-red-700 font-bold flex items-center gap-1 transition cursor-pointer"
                  >
                    {hasProtectedHistory ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Anonymize Customer (DPA 2019)</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Profile</span>
                      </>
                    )}
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-red-600 font-bold">
                      {hasProtectedHistory
                        ? 'Scrub personal PII & retain fiscal totals?'
                        : 'Confirm removal?'}
                    </span>
                    <button
                      type="button"
                      disabled={isAnonymizing}
                      onClick={handleDeleteOrAnonymize}
                      className="px-2.5 py-1 bg-red-600 text-white font-bold rounded-lg hover:bg-red-700 transition cursor-pointer disabled:opacity-50"
                    >
                      {isAnonymizing
                        ? 'Processing...'
                        : hasProtectedHistory
                        ? 'Yes, Anonymize'
                        : 'Yes, Remove'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsConfirmingDelete(false)}
                      className="px-2.5 py-1 bg-slate-200 text-slate-700 font-bold rounded-lg hover:bg-slate-300 transition cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 2: Purchase History */}
          {activeTab === 'history' && (
            <div className="space-y-3">
              {customerTransactions.length === 0 ? (
                <div className="text-center py-12 text-slate-400 space-y-2">
                  <Receipt className="w-10 h-10 mx-auto text-slate-300" />
                  <div className="text-xs font-bold text-slate-600">No Sales Assigned Yet</div>
                  <p className="text-[11px] max-w-xs mx-auto">
                    Sales assigned to {activeCustomer.name} during checkout will appear here with item breakdowns and thermal receipts.
                  </p>
                  <button
                    type="button"
                    onClick={() => onAssignToCart(activeCustomer)}
                    className="mt-2 px-4 py-2 bg-blue-600 text-white text-xs font-bold rounded-xl"
                  >
                    Start First Sale
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {customerTransactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="py-3 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/80 px-2 rounded-xl transition"
                    >
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black font-mono text-slate-800">
                            #{tx.receiptNumber}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 uppercase">
                            {tx.paymentMethod.replace('_', ' ')}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {new Date(tx.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                          {tx.items.length} item{tx.items.length > 1 ? 's' : ''}:{' '}
                          <span className="text-slate-700 font-medium">
                            {tx.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Cashier: {tx.cashierName} • Branch: {tx.locationName}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                        <div className="text-right">
                          <div className="text-sm font-black text-slate-900 font-mono">
                            {currentLocation.currency} {tx.total.toFixed(2)}
                          </div>
                          {tx.loyaltyPointsEarned && tx.loyaltyPointsEarned > 0 && (
                            <span className="text-[10px] font-bold text-amber-700 block">
                              +{tx.loyaltyPointsEarned} pts earned
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveReceipt(tx)}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 transition flex items-center gap-1 cursor-pointer"
                          title="View thermal printable receipt"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>Receipt</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Store Credit / Daftari Ledger */}
          {activeTab === 'ledger' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Chronological Credit & Repayment Ledger
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Audited record of all tab sales, M-Pesa/cash repayments, and manual adjustments
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isDemoRecordId(activeCustomer.id) && !isDemoBusinessId(activeCustomer.businessId) && (
                    <button
                      type="button"
                      onClick={() => setLedgerRefreshNonce((n) => n + 1)}
                      disabled={isLoadingLedger}
                      className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Refresh ledger entries"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLedger ? 'animate-spin' : ''}`} />
                      <span className="hidden sm:inline">Refresh</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenCreditAdjustment(activeCustomer)}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Record Entry</span>
                  </button>
                </div>
              </div>

              {isLoadingLedger && mergedLedger.length === 0 ? (
                <div className="text-center py-12 text-slate-400 space-y-2">
                  <Loader2 className="w-8 h-8 mx-auto text-indigo-500 animate-spin" />
                  <div className="text-xs font-bold text-slate-600">Loading store credit ledger...</div>
                  <p className="text-[11px] max-w-xs mx-auto">
                    Fetching chronological tab sales and repayment history.
                  </p>
                </div>
              ) : mergedLedger.length === 0 ? (
                <div className="text-center py-12 text-slate-400 space-y-2">
                  <CreditCard className="w-10 h-10 mx-auto text-slate-300" />
                  <div className="text-xs font-bold text-slate-600">Ledger is Empty</div>
                  <p className="text-[11px] max-w-xs mx-auto">
                    Transactions charged to Store Credit and repayments will be logged here chronologically.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
                        <th className="py-2.5 px-3">Date & Time</th>
                        <th className="py-2.5 px-3">Entry Type</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3 text-right">Balance After</th>
                        <th className="py-2.5 px-3">Reference / Receipt</th>
                        <th className="py-2.5 px-3">Cashier</th>
                        <th className="py-2.5 px-3">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {mergedLedger.map((entry) => {
                        const isCreditInflow = entry.amount >= 0;
                        return (
                          <tr key={entry.id} className="hover:bg-slate-50/80 transition">
                            <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">
                              {new Date(entry.timestamp).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  entry.type === 'payment_received'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : entry.type === 'sale_credit'
                                    ? 'bg-red-100 text-red-800'
                                    : entry.type === 'refund_credit'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {entry.type.replace('_', ' ')}
                              </span>
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-black font-mono ${
                                isCreditInflow ? 'text-emerald-600' : 'text-red-600'
                              }`}
                            >
                              {isCreditInflow ? '+' : ''}
                              {currentLocation.currency} {entry.amount.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold font-mono text-slate-800">
                              {currentLocation.currency} {entry.balanceAfter.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600 text-[11px]">
                              {entry.referenceId || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-500">
                              {entry.recordedByCashierName || 'System'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 max-w-[200px] truncate" title={entry.notes}>
                              {entry.notes || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};
