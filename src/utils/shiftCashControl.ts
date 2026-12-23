import { ShiftSession, Transaction } from '../types';

export const DEFAULT_VARIANCE_APPROVAL_LIMIT = 500;

function varianceLimitKey(locationId: string): string {
  return `sokopos_variance_approval_limit_${locationId || 'default'}`;
}

export function getVarianceApprovalLimit(locationId: string): number {
  try {
    if (typeof window === 'undefined') return DEFAULT_VARIANCE_APPROVAL_LIMIT;
    const saved = window.localStorage.getItem(varianceLimitKey(locationId));
    if (saved !== null) {
      const parsed = parseFloat(saved);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.round(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_VARIANCE_APPROVAL_LIMIT;
}

export function setVarianceApprovalLimit(locationId: string, limit: number): void {
  const safeVal = Number.isFinite(limit) && limit >= 0 ? Math.round(limit) : DEFAULT_VARIANCE_APPROVAL_LIMIT;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(varianceLimitKey(locationId), String(safeVal));
    }
  } catch {
    // ignore storage errors
  }
}

export function requiresManagerVarianceApproval(variance: number, limit: number): boolean {
  if (!Number.isFinite(variance) || !Number.isFinite(limit)) return false;
  return Math.abs(variance) > Math.max(0, limit);
}

export interface ShiftCashSummary {
  openingFloat: number;
  cashSales: number;
  cashRefunds: number;
  mpesaSales: number;
  cardSales: number;
  totalSales: number;
  transactionCount: number;
  totalDrops: number;
  totalExpenses: number;
  dropCount: number;
  expenseCount: number;
  expectedCash: number;
  shiftTxs: Transaction[];
}

/**
 * Single source of truth for shift cash drawer reconciliation.
 * Matches PosContext.closeShift() byte-for-byte, with safe fallback to
 * synced session figures when a secondary device has zero matching local txs.
 */
export function computeShiftCashSummary(
  shift: ShiftSession,
  transactions: Transaction[]
): ShiftCashSummary {
  const sOpen = new Date(shift.openedAt).getTime();
  const sClose = shift.closedAt ? new Date(shift.closedAt).getTime() : Infinity;

  const shiftTxs = transactions.filter((t) => {
    if (t.businessId && t.businessId !== shift.businessId) return false;
    if (t.locationId && shift.locationId && t.locationId !== shift.locationId) return false;
    if (t.shiftId) {
      return t.shiftId === shift.id;
    }
    const tTime = new Date(t.timestamp).getTime();
    return !isNaN(tTime) && tTime >= sOpen - 2000 && tTime <= sClose;
  });

  let cashSales = 0;
  let cashRefunds = 0;
  let mpesaSales = 0;
  let cardSales = 0;

  shiftTxs.forEach((t) => {
    if (t.paymentMethod === 'cash') {
      cashSales += t.total;
    } else if (t.paymentMethod === 'split') {
      if (t.paymentDetails?.splitBreakdown && t.paymentDetails.splitBreakdown.length > 0) {
        t.paymentDetails.splitBreakdown.forEach((entry) => {
          if (entry.method === 'cash') cashSales += entry.amount;
          else if (entry.method === 'mpesa') mpesaSales += entry.amount;
          else if (entry.method === 'card') cardSales += entry.amount;
        });
      } else {
        const cashPortion = t.paymentDetails?.cashTendered || 0;
        cashSales += cashPortion;
        mpesaSales += Math.max(0, t.total - cashPortion);
      }
    } else if (t.paymentMethod === 'mpesa') {
      mpesaSales += t.total;
    } else if (t.paymentMethod === 'card') {
      cardSales += t.total;
    }
  });

  transactions.forEach((t) => {
    if (t.locationId !== shift.locationId) return;
    if (t.refunds && t.refunds.length > 0) {
      t.refunds.forEach((r) => {
        if (r.shiftId) {
          if (r.shiftId !== shift.id) return;
        } else {
          const rTime = new Date(r.timestamp).getTime();
          if (isNaN(rTime) || rTime < sOpen || rTime > sClose) return;
        }

        const isCashRefund =
          r.refundMethod === 'cash' ||
          (r.refundMethod === 'original' && t.paymentMethod === 'cash');
        if (isCashRefund) {
          cashRefunds += r.totalRefund;
        }
      });
    }
  });

  // Fall back to synced session figures if this device has no matching local transactions yet
  if (
    shiftTxs.length === 0 &&
    ((shift.cashSales || 0) > 0 || (shift.cashRefunds || 0) > 0 || (shift.mpesaSales || 0) > 0 || (shift.cardSales || 0) > 0)
  ) {
    cashSales = shift.cashSales || 0;
    cashRefunds = shift.cashRefunds || 0;
    mpesaSales = shift.mpesaSales || 0;
    cardSales = shift.cardSales || 0;
  }

  const cashDrops = shift.cashDrops || [];
  const expenses = shift.expenses || [];
  const totalDrops = Number(cashDrops.reduce((sum, d) => sum + d.amount, 0).toFixed(2));
  const totalExpenses = Number(expenses.reduce((sum, ex) => sum + ex.amount, 0).toFixed(2));
  const openingFloat = Number((shift.openingFloat || 0).toFixed(2));
  cashSales = Number(cashSales.toFixed(2));
  cashRefunds = Number(cashRefunds.toFixed(2));
  mpesaSales = Number(mpesaSales.toFixed(2));
  cardSales = Number(cardSales.toFixed(2));

  const expectedCash = Number(
    (openingFloat + cashSales - cashRefunds - totalDrops - totalExpenses).toFixed(2)
  );

  return {
    openingFloat,
    cashSales,
    cashRefunds,
    mpesaSales,
    cardSales,
    totalSales: Number((cashSales + mpesaSales + cardSales).toFixed(2)),
    transactionCount: shiftTxs.length || shift.transactionCount || 0,
    totalDrops,
    totalExpenses,
    dropCount: cashDrops.length,
    expenseCount: expenses.length,
    expectedCash,
    shiftTxs,
  };
}
