import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Inbox,
  Loader2,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  X,
} from 'lucide-react';
import { DarajaC2BReceipt } from '../../types';
import { C2BStreamConnectionStatus } from '../../lib/paymentService';
import { ModalOverlay } from '../common/MotionPrimitives';

interface SharedC2BInboxDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  receipts: DarajaC2BReceipt[];
  streamStatus: C2BStreamConnectionStatus;
  currency: string;
  cartTotal: number;
  cartItemCount: number;
  hasZeroStock?: boolean;
  isDarajaVerified: boolean;
  isC2BRegistered: boolean;
  canConfigureSettings: boolean;
  onRefresh: () => Promise<void> | void;
  onSettleExact: (receipt: DarajaC2BReceipt) => Promise<boolean> | Promise<void> | void;
  onApplyToCheckout: (receipt: DarajaC2BReceipt) => void;
  onOpenSettings?: () => void;
}

type InboxFilterTab = 'available' | 'claimed' | 'all';

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export const SharedC2BInboxDrawer: React.FC<SharedC2BInboxDrawerProps> = ({
  isOpen,
  onClose,
  receipts,
  streamStatus,
  currency,
  cartTotal,
  cartItemCount,
  hasZeroStock = false,
  isDarajaVerified,
  isC2BRegistered,
  canConfigureSettings,
  onRefresh,
  onSettleExact,
  onApplyToCheckout,
  onOpenSettings,
}) => {
  const [filterTab, setFilterTab] = useState<InboxFilterTab>('available');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [settlingTransId, setSettlingTransId] = useState<string | null>(null);

  const availableCount = useMemo(
    () => receipts.filter((r) => r.status === 'available').length,
    [receipts]
  );
  const claimedCount = useMemo(
    () => receipts.filter((r) => r.status === 'claimed').length,
    [receipts]
  );

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return receipts.filter((r) => {
      if (filterTab !== 'all' && r.status !== filterTab) return false;
      if (!q) return true;
      return (
        r.transId.toLowerCase().includes(q) ||
        (r.payerDisplayName || '').toLowerCase().includes(q) ||
        (r.payerPhoneMasked || '').toLowerCase().includes(q) ||
        (r.billRefNumber || '').toLowerCase().includes(q) ||
        (r.shortCode || '').toLowerCase().includes(q) ||
        r.transAmount.toFixed(2).includes(q)
      );
    });
  }, [receipts, filterTab, searchQuery]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSettle = async (receipt: DarajaC2BReceipt) => {
    setSettlingTransId(receipt.transId);
    try {
      const result = await onSettleExact(receipt);
      if (result === true) {
        onClose();
      }
    } finally {
      setSettlingTransId(null);
    }
  };

  const streamLabel =
    streamStatus === 'connected'
      ? 'Live SSE Connected'
      : streamStatus === 'connecting'
      ? 'Connecting...'
      : streamStatus === 'reconnecting'
      ? 'Reconnecting...'
      : streamStatus === 'offline'
      ? 'Stream Offline'
      : 'Standby';

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      id="shared-c2b-inbox-modal"
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      backdropClassName="bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-2xl"
    >
      <div className="bg-white dark:bg-slate-900 w-full rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Inbox className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                Shared Branch M-Pesa Inbox
              </h3>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {streamStatus === 'connected' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                )}
                <span>{streamLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {availableCount} unclaimed
                </span>
                {cartItemCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      Cart {currency} {cartTotal.toFixed(2)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close M-Pesa inbox"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="px-4 sm:px-5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 self-start">
            {(
              [
                { key: 'available', label: `Available (${availableCount})` },
                { key: 'claimed', label: `Claimed (${claimedCount})` },
                { key: 'all', label: `All (${receipts.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterTab(tab.key)}
                className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  filterTab === tab.key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search receipt code, payer, amount..."
              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#1d4ed8]"
            />
          </div>
        </div>

        {/* List Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {filteredReceipts.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2.5">
              <Smartphone className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto stroke-1" />
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {searchQuery.trim()
                  ? `No M-Pesa receipts match "${searchQuery.trim()}"`
                  : filterTab === 'available'
                  ? 'No unclaimed Till or Paybill payments yet'
                  : 'No matching M-Pesa C2B receipts'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {!isDarajaVerified
                  ? 'Link and verify your Safaricom Daraja credentials in Store Settings to enable live counter notifications.'
                  : !isC2BRegistered
                  ? 'Register your store C2B v2 webhook URLs in Store Settings so customer Till, Paybill, and QR payments appear here live.'
                  : 'Customer payments sent to your registered Buy Goods Till or Paybill appear here in real time across all branch registers.'}
              </p>
              {canConfigureSettings && onOpenSettings && (!isDarajaVerified || !isC2BRegistered) && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Configure C2B Webhooks</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            filteredReceipts.map((r) => {
              const isExactMatch =
                r.status === 'available' &&
                cartItemCount > 0 &&
                !hasZeroStock &&
                Math.abs(r.transAmount - cartTotal) < 0.51;
              const isPaybill = r.transactionType.toLowerCase().includes('pay');
              const isSettling = settlingTransId === r.transId;

              return (
                <div
                  key={r.transId}
                  className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono font-bold tabular-nums text-sm text-emerald-700 dark:text-emerald-400">
                        {currency} {r.transAmount.toFixed(2)}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {r.transId}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-700 dark:text-slate-200 font-medium truncate max-w-[180px]">
                        {r.payerDisplayName || r.payerPhoneMasked || 'M-Pesa Payer'}
                      </span>
                      {r.isSimulated && (
                        <>
                          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-[11px] text-amber-700 dark:text-amber-300">
                            Sandbox
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{isPaybill ? `Paybill ${r.shortCode}` : `Till ${r.shortCode}`}</span>
                      {r.billRefNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">Ref {r.billRefNumber}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(r.receivedAt)}</span>
                      {r.status === 'claimed' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600 dark:text-slate-300 font-medium">
                            Claimed by {r.claimedByCashierName || 'Cashier'}
                            {r.claimedByTerminal ? ` · ${r.claimedByTerminal}` : ''}
                            {r.claimedReceiptNumber ? ` · ${r.claimedReceiptNumber}` : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    {r.status === 'claimed' ? (
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Settled
                      </span>
                    ) : isExactMatch ? (
                      <button
                        type="button"
                        onClick={() => handleSettle(r)}
                        disabled={isSettling}
                        className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {isSettling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>{isSettling ? 'Settling...' : '1-Tap Settle'}</span>
                      </button>
                    ) : cartItemCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onApplyToCheckout(r);
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {r.transAmount < cartTotal - 0.5 ? 'Apply as Split' : 'Apply in Checkout'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Add cart items to settle
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};
