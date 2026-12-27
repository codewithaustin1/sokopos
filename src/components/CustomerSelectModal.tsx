import React, { useState, useMemo, useEffect, useDeferredValue, useRef } from 'react';
import {
  X,
  Search,
  User,
  UserPlus,
  Phone,
  Star,
  Check,
  Cloud,
  WifiOff,
  ChevronDown,
  Loader2,
} from 'lucide-react';
import { Customer } from '../types';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { CustomerFormModal } from './CustomerFormModal';
import { maskPhoneNumber, isCustomerAnonymized } from '../utils/privacyAndKraSecurity';
import { ModalOverlay } from './common/MotionPrimitives';
import {
  buildCustomerPhoneSearchVariants,
  compareCustomersRecentThenAlpha,
  normalizeCustomerNameLower,
  normalizeCustomerPhone,
} from '../lib/customerSearchUtils';
import { isDemoBusinessId, isFirestoreQuotaCooldownActive } from '../lib/firestoreService';

interface CustomerSelectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer | null) => void;
}

interface IndexedCustomerEntry {
  customer: Customer;
  nameLower: string;
  emailLower: string;
  phoneNormalized: string;
  phoneDigits: string;
  tagsLower: string[];
}

const CUSTOMER_PAGE_SIZE = 50;
const CLOUD_SEARCH_DEBOUNCE_MS = 350;

export const CustomerSelectModal: React.FC<CustomerSelectModalProps> = ({
  isOpen,
  onClose,
  onSelectCustomer,
}) => {
  const {
    customers,
    activeBusinessId,
    isOnline,
    isCustomersLoading,
    refreshTenantCustomers,
    searchCustomersInCloud,
    currentLocation,
    showToast,
  } = usePos();
  const { selectedCustomer } = useCheckout();

  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [visibleCount, setVisibleCount] = useState(CUSTOMER_PAGE_SIZE);
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);

  const [cloudSearchStatus, setCloudSearchStatus] = useState<
    'idle' | 'searching' | 'done' | 'offline' | 'quota' | 'error'
  >('idle');
  const [cloudSearchMessage, setCloudSearchMessage] = useState<string | null>(null);
  const [cloudMatchedIds, setCloudMatchedIds] = useState<Set<string>>(() => new Set());

  const listScrollRef = useRef<HTMLDivElement>(null);
  const lastCloudQueryRef = useRef<string>('');
  const searchSeqRef = useRef<number>(0);

  useEffect(() => {
    if (isOpen) {
      refreshTenantCustomers(false).catch(() => {});
      setVisibleCount(CUSTOMER_PAGE_SIZE);
      setCloudSearchStatus('idle');
      setCloudSearchMessage(null);
      setCloudMatchedIds(new Set());
      lastCloudQueryRef.current = '';
      if (listScrollRef.current) {
        listScrollRef.current.scrollTop = 0;
      }
    } else {
      setSearchQuery('');
      setVisibleCount(CUSTOMER_PAGE_SIZE);
      setCloudSearchStatus('idle');
      setCloudSearchMessage(null);
      lastCloudQueryRef.current = '';
    }
  }, [isOpen, refreshTenantCustomers]);

  // Pre-sort active customers once per directory change: recent buyers first, then alphabetical
  const sortedIndexedCustomers = useMemo<IndexedCustomerEntry[]>(() => {
    const activeSorted = customers
      .filter((c) => c && !isCustomerAnonymized(c))
      .slice()
      .sort(compareCustomersRecentThenAlpha);

    return activeSorted.map((customer) => ({
      customer,
      nameLower: normalizeCustomerNameLower(customer.nameLower || customer.name),
      emailLower: String(customer.email || '').trim().toLowerCase(),
      phoneNormalized: normalizeCustomerPhone(customer.phoneNormalized || customer.phone),
      phoneDigits: String(customer.phone || '').replace(/\D/g, ''),
      tagsLower: Array.isArray(customer.tags)
        ? customer.tags.map((t) => String(t || '').toLowerCase())
        : [],
    }));
  }, [customers]);

  const cleanDeferredQuery = deferredQuery.trim();

  // Filter and rank matches locally using deferred query
  const filteredCustomers = useMemo<Customer[]>(() => {
    if (!cleanDeferredQuery) {
      return sortedIndexedCustomers.map((entry) => entry.customer);
    }

    const qLower = normalizeCustomerNameLower(cleanDeferredQuery);
    const { normalizedPrefixes, digits } = buildCustomerPhoneSearchVariants(cleanDeferredQuery);
    const scored: Array<{ customer: Customer; score: number }> = [];

    for (const entry of sortedIndexedCustomers) {
      let score = 0;

      if (digits.length >= 2) {
        if (normalizedPrefixes.some((p) => entry.phoneNormalized === p)) {
          score = Math.max(score, 100);
        } else if (normalizedPrefixes.some((p) => entry.phoneNormalized.startsWith(p))) {
          score = Math.max(score, 85);
        } else if (
          entry.phoneNormalized.includes(digits) ||
          entry.phoneDigits.includes(digits)
        ) {
          score = Math.max(score, 65);
        }
      }

      if (qLower) {
        if (entry.nameLower === qLower) {
          score = Math.max(score, 95);
        } else if (entry.nameLower.startsWith(qLower)) {
          score = Math.max(score, 75);
        } else if (entry.nameLower.includes(qLower)) {
          score = Math.max(score, 55);
        } else if (entry.emailLower.includes(qLower)) {
          score = Math.max(score, 45);
        } else if (entry.tagsLower.some((t) => t.includes(qLower))) {
          score = Math.max(score, 35);
        }
      }

      if (score > 0) {
        scored.push({ customer: entry.customer, score });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return 0; // preserve pre-sorted recent-first -> alphabetical order on ties
    });

    return scored.map((item) => item.customer);
  }, [sortedIndexedCustomers, cleanDeferredQuery]);

  // Reset pagination to first 50 rows whenever the deferred filter changes
  useEffect(() => {
    setVisibleCount(CUSTOMER_PAGE_SIZE);
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  }, [cleanDeferredQuery]);

  // Automatic cloud fallback when local directory search finds 0 matches (>2,000 customer stores)
  useEffect(() => {
    if (!isOpen) return;

    if (cleanDeferredQuery.length < 2) {
      setCloudSearchStatus('idle');
      setCloudSearchMessage(null);
      lastCloudQueryRef.current = '';
      return;
    }

    if (filteredCustomers.length > 0) {
      setCloudSearchStatus((prev) => (prev === 'idle' ? prev : 'idle'));
      setCloudSearchMessage((prev) => (prev === null ? prev : null));
      return;
    }

    if (isDemoBusinessId(activeBusinessId)) {
      setCloudSearchStatus('idle');
      setCloudSearchMessage(null);
      return;
    }

    if (!isOnline) {
      setCloudSearchStatus('offline');
      setCloudSearchMessage('Offline — searching saved customers on this device only.');
      return;
    }

    if (isFirestoreQuotaCooldownActive()) {
      setCloudSearchStatus('quota');
      setCloudSearchMessage('Cloud search temporarily paused — showing saved local customers.');
      return;
    }

    if (lastCloudQueryRef.current === cleanDeferredQuery) {
      return;
    }

    const controller = new AbortController();
    const requestSeq = ++searchSeqRef.current;
    setCloudSearchStatus('searching');
    setCloudSearchMessage(null);

    const timer = window.setTimeout(async () => {
      lastCloudQueryRef.current = cleanDeferredQuery;
      const res = await searchCustomersInCloud(cleanDeferredQuery, controller.signal);

      if (controller.signal.aborted || searchSeqRef.current !== requestSeq) {
        return;
      }

      if (res.ok) {
        if (res.customers.length > 0) {
          setCloudMatchedIds((prev) => {
            const next = new Set(prev);
            res.customers.forEach((c) => next.add(c.id));
            return next;
          });
        }
        setCloudSearchStatus('done');
        setCloudSearchMessage(null);
      } else if (res.quotaExhausted) {
        setCloudSearchStatus('quota');
        setCloudSearchMessage('Cloud search temporarily paused due to daily read quota.');
      } else if (res.networkError) {
        setCloudSearchStatus('offline');
        setCloudSearchMessage('Connection unavailable — showing saved customers only.');
      } else {
        setCloudSearchStatus('error');
        setCloudSearchMessage(res.error || 'Could not reach cloud customer directory.');
      }
    }, CLOUD_SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    isOpen,
    cleanDeferredQuery,
    filteredCustomers.length,
    activeBusinessId,
    isOnline,
    searchCustomersInCloud,
  ]);

  const visibleCustomers = useMemo(
    () => filteredCustomers.slice(0, visibleCount),
    [filteredCustomers, visibleCount]
  );
  const remainingCount = Math.max(0, filteredCustomers.length - visibleCustomers.length);
  const nextIncrementCount = Math.min(CUSTOMER_PAGE_SIZE, remainingCount);
  const totalActiveCount = sortedIndexedCustomers.length;

  return (
    <>
      <ModalOverlay
        isOpen={isOpen}
        onBackdropClick={onClose}
        id="customer-select-modal"
      >
        <div
          className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-slate-900 dark:bg-slate-950 text-white px-5 py-4 flex items-center justify-between shrink-0 border-b border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-400 shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold tracking-tight">
                  Assign Customer to Sale
                </h2>
                <p className="text-[11px] text-slate-400 truncate">
                  Track client purchase history, reward loyalty & enable store credit
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close customer selector"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Search & Actions Bar */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 space-y-3 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                aria-label="Search customers by name, phone, email, or tag"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, phone (+254... / 07...), or email"
                className="w-full min-h-[42px] pl-9 pr-9 py-2 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search query"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              {selectedCustomer ? (
                <button
                  type="button"
                  onClick={() => {
                    onSelectCustomer(null);
                    showToast('Removed customer assignment (Walk-in)', 'info');
                    onClose();
                  }}
                  className="min-h-[36px] text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-bold px-2.5 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
                >
                  Clear Customer (Walk-in Sale)
                </button>
              ) : (
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Walk-in sale unless assigned</span>
                  {totalActiveCount > 0 && (
                    <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500">
                      · {filteredCustomers.length} {cleanDeferredQuery ? 'match' : 'saved'}
                      {filteredCustomers.length === 1 ? '' : cleanDeferredQuery ? 'es' : ''}
                    </span>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setIsAddCustomerOpen(true)}
                className="min-h-[36px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer ml-auto"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>New Customer</span>
              </button>
            </div>
          </div>

          {/* Customer List */}
          <div
            ref={listScrollRef}
            className="flex-1 overflow-y-auto p-3"
          >
            {cloudSearchStatus === 'searching' && filteredCustomers.length === 0 ? (
              <div className="py-4 space-y-2.5" aria-live="polite">
                <div className="flex items-center justify-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 pb-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Searching cloud directory for &ldquo;{cleanDeferredQuery}&rdquo;...</span>
                </div>
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 animate-pulse"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-slate-200 dark:bg-slate-800" />
                      <div className="space-y-1.5">
                        <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-2.5 w-24 rounded bg-slate-100 dark:bg-slate-800/70" />
                      </div>
                    </div>
                    <div className="h-4 w-16 rounded bg-slate-200 dark:bg-slate-800" />
                  </div>
                ))}
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="text-center py-8 px-4 text-slate-400 dark:text-slate-500 space-y-2.5">
                {cloudSearchStatus === 'offline' ? (
                  <WifiOff className="w-8 h-8 mx-auto text-amber-500/80" />
                ) : (
                  <User className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
                )}
                <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {cleanDeferredQuery ? 'No Matching Customers Found' : 'No Saved Customers Yet'}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  {cleanDeferredQuery
                    ? cloudSearchMessage
                      ? `${cloudSearchMessage} No match found for "${cleanDeferredQuery}".`
                      : `No customer profiles matched "${cleanDeferredQuery}" locally or in the cloud directory.`
                    : 'Register your first customer to track visits, loyalty points, and store credit.'}
                </p>
                {cleanDeferredQuery.length === 1 && !isDemoBusinessId(activeBusinessId) && (
                  <p className="text-[10px] text-slate-400 dark:text-slate-500">
                    Type at least 2 characters to search the full cloud directory.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setIsAddCustomerOpen(true)}
                  className="mt-1 min-h-[40px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer inline-flex items-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Register New Customer</span>
                </button>
              </div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleCustomers.map((c) => {
                    const isAssigned = selectedCustomer?.id === c.id;
                    const balance = c.storeCreditBalance || 0;
                    const hasDebt = balance < 0;
                    const isFromCloudSearch = cloudMatchedIds.has(c.id);
                    const initials = (c.name || '?')
                      .trim()
                      .split(/\s+/)
                      .map((n) => n[0])
                      .join('')
                      .toUpperCase()
                      .slice(0, 2);

                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          onSelectCustomer(c);
                          showToast(`Assigned ${c.name} to checkout`, 'success');
                          onClose();
                        }}
                        className={`w-full min-h-[58px] text-left p-3 rounded-xl transition flex items-center justify-between gap-3 cursor-pointer group ${
                          isAssigned
                            ? 'bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl font-black text-xs flex items-center justify-center shrink-0 ${
                              isAssigned
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 group-hover:bg-slate-200 dark:group-hover:bg-slate-700'
                            }`}
                          >
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                {c.name}
                              </span>
                              {isFromCloudSearch && (
                                <span
                                  title="Fetched from cloud directory"
                                  className="inline-flex items-center gap-0.5 text-[9px] font-semibold text-blue-600 dark:text-blue-400 shrink-0"
                                >
                                  <Cloud className="w-2.5 h-2.5" />
                                  Cloud
                                </span>
                              )}
                              {c.tags?.slice(0, 2).map((tag) => (
                                <span
                                  key={tag}
                                  className="text-[9px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                              <span className="flex items-center gap-1">
                                <Phone className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                {maskPhoneNumber(c.phone)}
                              </span>
                              {c.loyaltyPoints !== undefined && (
                                <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400 font-bold">
                                  <Star className="w-3 h-3 text-amber-500 fill-amber-500 shrink-0" />
                                  {c.loyaltyPoints} pts
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md font-mono tabular-nums inline-block ${
                                hasDebt
                                  ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200/70 dark:border-red-900/60'
                                  : balance > 0
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/60'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {hasDebt
                                ? `Tab: -${currentLocation.currency} ${Math.abs(balance).toFixed(0)}`
                                : balance > 0
                                ? `+${currentLocation.currency} ${balance.toFixed(0)} Credit`
                                : 'Clear'}
                            </span>
                            <span className="text-[9px] text-slate-400 dark:text-slate-500 font-mono tabular-nums mt-0.5 block">
                              Limit: {currentLocation.currency} {c.creditLimit || 0}
                            </span>
                          </div>

                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center border transition ${
                              isAssigned
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'border-slate-300 dark:border-slate-700 text-transparent group-hover:border-slate-400 dark:group-hover:border-slate-500'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Pagination Footer */}
                <div className="pt-3 mt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col items-center gap-2">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>
                      Showing {visibleCustomers.length} of {filteredCustomers.length}{' '}
                      {cleanDeferredQuery ? 'matching' : 'recent'} customers
                    </span>
                    {isCustomersLoading && (
                      <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-sans">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Syncing...
                      </span>
                    )}
                  </div>

                  {remainingCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + CUSTOMER_PAGE_SIZE)}
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/60 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span className="font-mono tabular-nums">
                        Show {nextIncrementCount} More ({remainingCount} remaining)
                      </span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </ModalOverlay>

      {/* Quick Add Customer Modal */}
      <CustomerFormModal
        isOpen={isAddCustomerOpen}
        onClose={() => setIsAddCustomerOpen(false)}
        onSuccess={(newCust) => {
          setIsAddCustomerOpen(false);
          onSelectCustomer(newCust);
          showToast(`Created & assigned customer: ${newCust.name}`, 'success');
          onClose();
        }}
      />
    </>
  );
};
