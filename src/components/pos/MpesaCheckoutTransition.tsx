import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Printer, Receipt, RefreshCw } from 'lucide-react';
import { Transaction } from '../../types';
import { getItemDiscountedUnitPrice } from '../../utils/discountUtils';
import { isTransactionEtimsVerified } from '../../utils/etimsDisplay';
import { maskPhoneNumber } from '../../utils/privacyAndKraSecurity';
import { ModalOverlay, QUICK_EXIT_TRANSITION, SPRING_EASE } from '../common/MotionPrimitives';

export type MpesaCheckoutPhase =
  | 'dispatching'
  | 'awaiting_pin'
  | 'committing'
  | 'confirmed'
  | 'error';

export interface MpesaProgressAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}

interface MpesaProgressMorphRingProps {
  phase: MpesaCheckoutPhase;
  /** Progress fraction in [0, 1]. For awaiting_pin countdown, 1 = full time left, 0 = expired. */
  progress: number;
  remainingSeconds?: number;
  title: string;
  subtitle?: string;
  referenceLabel?: string;
  amountLabel?: string;
  receiptCode?: string;
  primaryAction?: MpesaProgressAction;
  secondaryAction?: MpesaProgressAction;
  className?: string;
}

const RING_SIZE = 64;
const RING_RADIUS = 26;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const MpesaProgressMorphRing: React.FC<MpesaProgressMorphRingProps> = ({
  phase,
  progress,
  remainingSeconds,
  title,
  subtitle,
  referenceLabel,
  amountLabel,
  receiptCode,
  primaryAction,
  secondaryAction,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const clamped = Math.max(0, Math.min(1, progress));
  const isWaitingSpin = phase === 'dispatching' || phase === 'committing';
  const isConfirmed = phase === 'confirmed';
  const isError = phase === 'error';

  const activeOffset = isConfirmed
    ? 0
    : isWaitingSpin
    ? RING_CIRCUMFERENCE * 0.34
    : RING_CIRCUMFERENCE * (1 - clamped);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border bg-white dark:bg-slate-900 p-4 transition-colors duration-200 ${
        isConfirmed
          ? 'border-emerald-300 dark:border-emerald-800/80'
          : isError
          ? 'border-red-300 dark:border-red-900/80'
          : 'border-slate-200 dark:border-slate-800'
      } ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3.5 min-w-0">
          {/* 64x64 Animated Progress Ring -> Morphing Checkmark */}
          <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
            <svg
              width={RING_SIZE}
              height={RING_SIZE}
              viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
              className={
                isWaitingSpin && !prefersReducedMotion
                  ? 'animate-spin'
                  : undefined
              }
              style={
                isWaitingSpin && !prefersReducedMotion
                  ? { animationDuration: '1.15s' }
                  : undefined
              }
              aria-hidden="true"
            >
              {/* Track Circle */}
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                strokeWidth={4}
                className={
                  isError
                    ? 'stroke-red-100 dark:stroke-red-950/60'
                    : 'stroke-slate-200 dark:stroke-slate-700'
                }
              />
              {/* Active Progress / Countdown Arc */}
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                strokeWidth={4}
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={activeOffset}
                transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
                className={
                  isError
                    ? 'stroke-red-600 dark:stroke-red-400 transition-[stroke-dashoffset] duration-200 ease-out'
                    : 'stroke-emerald-600 dark:stroke-emerald-400 transition-[stroke-dashoffset] duration-150 ease-linear'
                }
              />
            </svg>

            {/* Center Glyph / Countdown / Morphing Check */}
            <AnimatePresence mode="wait" initial={false}>
              {isConfirmed ? (
                <motion.div
                  key="ring-confirmed"
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.65 }
                  }
                  animate={{
                    opacity: 1,
                    scale: 1,
                    transition: { duration: 0.22, ease: SPRING_EASE },
                  }}
                  exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <svg
                    width={RING_SIZE}
                    height={RING_SIZE}
                    viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                    aria-hidden="true"
                  >
                    <circle
                      cx={RING_SIZE / 2}
                      cy={RING_SIZE / 2}
                      r={21}
                      className="fill-emerald-600 dark:fill-emerald-500"
                    />
                    <motion.path
                      d="M22.5 32.5 L29 39 L42 25"
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={3.25}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={
                        prefersReducedMotion
                          ? { pathLength: 1, opacity: 1 }
                          : { pathLength: 0, opacity: 0.4 }
                      }
                      animate={{
                        pathLength: 1,
                        opacity: 1,
                        transition: {
                          duration: prefersReducedMotion ? 0.08 : 0.24,
                          delay: prefersReducedMotion ? 0 : 0.06,
                          ease: SPRING_EASE,
                        },
                      }}
                    />
                  </svg>
                </motion.div>
              ) : isError ? (
                <motion.div
                  key="ring-error"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    transition: { duration: 0.16, ease: SPRING_EASE },
                  }}
                  exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <svg
                    width={RING_SIZE}
                    height={RING_SIZE}
                    viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                    aria-hidden="true"
                  >
                    <circle
                      cx={RING_SIZE / 2}
                      cy={RING_SIZE / 2}
                      r={20}
                      className="fill-red-50 dark:fill-red-950/60"
                    />
                    <path
                      d="M26 26 L38 38 M38 26 L26 38"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.75}
                      strokeLinecap="round"
                      className="text-red-600 dark:text-red-400"
                    />
                  </svg>
                </motion.div>
              ) : phase === 'awaiting_pin' && typeof remainingSeconds === 'number' ? (
                <motion.div
                  key="ring-countdown"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.16 } }}
                  exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
                  className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"
                >
                  <span className="font-mono tabular-nums font-bold text-xs text-slate-900 dark:text-slate-100 leading-none">
                    {formatMmSs(remainingSeconds)}
                  </span>
                </motion.div>
              ) : (
                <motion.div
                  key="ring-pending-dot"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.14 } }}
                  exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
                  className="absolute inset-0 flex items-center justify-center pointer-events-none"
                >
                  <span className="font-mono tabular-nums font-bold text-[10px] text-emerald-700 dark:text-emerald-400">
                    M-PESA
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Copy & Unboxed Monospace Metadata */}
          <div className="min-w-0 space-y-1">
            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
              {title}
            </h4>
            {subtitle && (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                {subtitle}
              </p>
            )}
            {(referenceLabel || amountLabel || receiptCode) && (
              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {amountLabel && (
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {amountLabel}
                  </span>
                )}
                {amountLabel && (receiptCode || referenceLabel) && (
                  <span aria-hidden="true">·</span>
                )}
                {receiptCode && (
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {receiptCode}
                  </span>
                )}
                {receiptCode && referenceLabel && <span aria-hidden="true">·</span>}
                {referenceLabel && <span>{referenceLabel}</span>}
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons (>= 40px touch target) */}
        {(primaryAction || secondaryAction) && (
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            {secondaryAction && (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                disabled={secondaryAction.disabled}
                className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {secondaryAction.label}
              </button>
            )}
            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                disabled={primaryAction.disabled}
                className="min-h-[40px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {primaryAction.loading && (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                )}
                <span>{primaryAction.label}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface CompactReceiptPreviewSheetProps {
  transaction: Transaction;
  currency: string;
  mpesaCode?: string;
  payerLabel?: string;
  onOpenFullReceipt: () => void;
  onPrintReceipt: () => void;
  onDone: () => void;
  className?: string;
}

export const CompactReceiptPreviewSheet: React.FC<CompactReceiptPreviewSheetProps> = ({
  transaction,
  currency,
  mpesaCode,
  payerLabel,
  onOpenFullReceipt,
  onPrintReceipt,
  onDone,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const confirmedCode =
    mpesaCode || transaction.paymentDetails?.mpesaCode || transaction.paymentDetails?.paymentReference;
  const resolvedPayer =
    payerLabel ||
    (transaction.paymentDetails?.mpesaPhone
      ? maskPhoneNumber(transaction.paymentDetails.mpesaPhone)
      : transaction.customerName || 'M-Pesa Customer');
  const previewItems = transaction.items.slice(0, 3);
  const extraItemCount = Math.max(0, transaction.items.length - previewItems.length);
  const totalUnits = transaction.items.reduce((sum, i) => sum + i.quantity, 0);
  const etimsVerified = isTransactionEtimsVerified(transaction.etimsData);
  const formattedTime = new Date(transaction.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <motion.div
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: 20, scale: 0.985 }
      }
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
        transition: {
          duration: prefersReducedMotion ? 0.1 : 0.24,
          delay: prefersReducedMotion ? 0 : 0.14,
          ease: SPRING_EASE,
        },
      }}
      exit={{ opacity: 0, y: prefersReducedMotion ? 0 : 12, transition: QUICK_EXIT_TRANSITION }}
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3 ${className}`}
    >
      {/* Top Receipt Summary Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            Receipt Preview Ready
          </div>
          <div className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
            {transaction.receiptNumber}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Paid Total</div>
          <div className="font-mono tabular-nums font-bold text-base text-slate-900 dark:text-slate-100">
            {currency} {transaction.total.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Unboxed Monospace Metadata Strip */}
      <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
        {confirmedCode && (
          <>
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              {confirmedCode}
            </span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span className="truncate max-w-[180px]">{resolvedPayer}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono">{totalUnits} {totalUnits === 1 ? 'item' : 'items'}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono">{formattedTime}</span>
        {etimsVerified && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-blue-700 dark:text-blue-400">
              KRA eTIMS Signed
            </span>
          </>
        )}
      </div>

      {/* Compact Line Items Preview */}
      {previewItems.length > 0 && (
        <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-1.5">
          {previewItems.map((item, idx) => {
            const lineTotal = getItemDiscountedUnitPrice(item) * item.quantity;
            return (
              <div
                key={`${item.productId}-${idx}`}
                className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300"
              >
                <span className="truncate">
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mr-1.5">
                    {item.quantity}×
                  </span>
                  {item.productName}
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 shrink-0">
                  {currency} {lineTotal.toFixed(2)}
                </span>
              </div>
            );
          })}
          {extraItemCount > 0 && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
              +{extraItemCount} additional {extraItemCount === 1 ? 'item' : 'items'} on full receipt
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="pt-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onOpenFullReceipt}
          className="min-h-[42px] px-3.5 py-2 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
        >
          <Receipt className="w-3.5 h-3.5 shrink-0" />
          <span>Open Full Receipt</span>
        </button>

        <button
          type="button"
          onClick={onPrintReceipt}
          className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
        >
          <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          <span>Print</span>
        </button>

        <button
          type="button"
          onClick={onDone}
          className="min-h-[42px] px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
        >
          <span>Next Sale</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>
    </motion.div>
  );
};

interface C2BSettlementOverlayProps {
  isOpen: boolean;
  phase: 'committing' | 'confirmed' | 'error';
  stageText: string;
  progress: number;
  amount: number;
  currency: string;
  transId: string;
  payerLabel?: string;
  errorMessage?: string | null;
  confirmedTransaction: Transaction | null;
  onOpenFullReceipt: () => void;
  onPrintReceipt: () => void;
  onDone: () => void;
}

export const C2BSettlementOverlay: React.FC<C2BSettlementOverlayProps> = ({
  isOpen,
  phase,
  stageText,
  progress,
  amount,
  currency,
  transId,
  payerLabel,
  errorMessage,
  confirmedTransaction,
  onOpenFullReceipt,
  onPrintReceipt,
  onDone,
}) => {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={phase === 'committing' ? undefined : onDone}
      id="c2b-settlement-transition-modal"
      containerClassName="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-2 sm:p-4"
      backdropClassName="bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-md"
    >
      <div className="bg-white dark:bg-slate-900 w-full rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg p-4 sm:p-5 space-y-3.5">
        <MpesaProgressMorphRing
          phase={phase === 'committing' ? 'committing' : phase === 'confirmed' ? 'confirmed' : 'error'}
          progress={progress}
          title={
            phase === 'confirmed'
              ? `M-Pesa Settled · ${transId}`
              : phase === 'error'
              ? 'Unable to Settle M-Pesa Payment'
              : stageText
          }
          subtitle={
            phase === 'confirmed'
              ? 'Payment claimed and inventory committed atomically.'
              : phase === 'error'
              ? errorMessage || 'This C2B payment could not be applied to the current cart.'
              : payerLabel
              ? `Settling ${payerLabel} against active cart`
              : 'Verifying C2B lock and updating register stock'
          }
          amountLabel={`${currency} ${amount.toFixed(2)}`}
          receiptCode={phase === 'confirmed' ? transId : undefined}
          referenceLabel={phase !== 'confirmed' ? `Ref ${transId}` : payerLabel}
          secondaryAction={
            phase === 'error'
              ? {
                  label: 'Dismiss',
                  onClick: onDone,
                }
              : undefined
          }
        />

        <AnimatePresence>
          {phase === 'confirmed' && confirmedTransaction && (
            <CompactReceiptPreviewSheet
              key={confirmedTransaction.id}
              transaction={confirmedTransaction}
              currency={currency}
              mpesaCode={transId}
              payerLabel={payerLabel}
              onOpenFullReceipt={onOpenFullReceipt}
              onPrintReceipt={onPrintReceipt}
              onDone={onDone}
            />
          )}
        </AnimatePresence>
      </div>
    </ModalOverlay>
  );
};
