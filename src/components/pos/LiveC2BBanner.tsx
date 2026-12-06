import React, { useState } from 'react';
import { CheckCircle2, Inbox, Loader2, Smartphone, X } from 'lucide-react';
import { DarajaC2BReceipt } from '../../types';

interface LiveC2BBannerProps {
  receipts: DarajaC2BReceipt[];
  dismissedIds: string[];
  currency: string;
  cartTotal: number;
  cartItemCount: number;
  hasZeroStock?: boolean;
  onSettleExact: (receipt: DarajaC2BReceipt) => Promise<boolean> | Promise<void> | void;
  onApplyToCheckout: (receipt: DarajaC2BReceipt) => void;
  onOpenInbox: () => void;
  onDismiss: (transId: string) => void;
}

export const LiveC2BBanner: React.FC<LiveC2BBannerProps> = ({
  receipts,
  dismissedIds,
  currency,
  cartTotal,
  cartItemCount,
  hasZeroStock = false,
  onSettleExact,
  onApplyToCheckout,
  onOpenInbox,
  onDismiss,
}) => {
  const [settlingId, setSettlingId] = useState<string | null>(null);

  const availableReceipts = receipts.filter((r) => r.status === 'available');
  const visibleReceipt = availableReceipts.find((r) => !dismissedIds.includes(r.transId));

  if (!visibleReceipt) return null;

  const isExactCartMatch =
    cartItemCount > 0 && !hasZeroStock && Math.abs(visibleReceipt.transAmount - cartTotal) < 0.51;
  const isPartialCartMatch =
    cartItemCount > 0 && visibleReceipt.transAmount < cartTotal - 0.5;
  const isSettlingThis = settlingId === visibleReceipt.transId;
  const isPaybill = visibleReceipt.transactionType.toLowerCase().includes('pay');

  const handleSettleClick = async () => {
    if (isSettlingThis) return;
    setSettlingId(visibleReceipt.transId);
    try {
      await onSettleExact(visibleReceipt);
    } finally {
      setSettlingId(null);
    }
  };

  const matchSummary =
    isExactCartMatch
      ? 'Exact cart match'
      : cartItemCount > 0 && hasZeroStock
      ? 'Out-of-stock item in cart'
      : isPartialCartMatch
      ? `Split due · ${currency} ${(cartTotal - visibleReceipt.transAmount).toFixed(2)} remaining`
      : cartItemCount > 0
      ? `Cart is ${currency} ${cartTotal.toFixed(2)}`
      : 'No items in cart yet';

  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 rounded-xl border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/75 dark:bg-emerald-950/30 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-slate-900 dark:text-slate-100"
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
          <Smartphone className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs">
            <span className="font-mono font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
              {currency} {visibleReceipt.transAmount.toFixed(2)}
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {visibleReceipt.transId}
            </span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
            <span className="font-medium text-slate-700 dark:text-slate-200 truncate max-w-[160px]">
              {visibleReceipt.payerDisplayName || visibleReceipt.payerPhoneMasked || 'M-Pesa Payer'}
            </span>
            {visibleReceipt.isSimulated && (
              <>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-amber-700 dark:text-amber-300">
                  Sandbox
                </span>
              </>
            )}
          </div>
          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
            <span>
              {isPaybill ? `Paybill ${visibleReceipt.shortCode}` : `Till ${visibleReceipt.shortCode}`}
            </span>
            {visibleReceipt.billRefNumber && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">Ref {visibleReceipt.billRefNumber}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={
                isExactCartMatch
                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-600 dark:text-slate-300'
              }
            >
              {matchSummary}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
        {isExactCartMatch ? (
          <button
            type="button"
            onClick={handleSettleClick}
            disabled={isSettlingThis}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {isSettlingThis ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isSettlingThis ? 'Settling...' : '1-Tap Settle'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (cartItemCount > 0) {
                onApplyToCheckout(visibleReceipt);
              } else {
                onOpenInbox();
              }
            }}
            className="min-h-[40px] px-3 py-2 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{cartItemCount > 0 ? 'Apply / Split' : 'Hold in Inbox'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenInbox}
          className="min-h-[40px] px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          title="Open Shared Branch M-Pesa Inbox"
        >
          <Inbox className="w-3.5 h-3.5 shrink-0" />
          <span className="font-mono tabular-nums">Inbox ({availableReceipts.length})</span>
        </button>

        <button
          type="button"
          onClick={() => onDismiss(visibleReceipt.transId)}
          aria-label="Dismiss payment notification banner"
          title="Dismiss banner (stays in Inbox)"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 transition cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
