import {
  GoodsReceivedNote,
  ShiftSession,
  ShiftSummarySnapshot,
  StocktakeAudit,
  Transaction,
} from '../types';
import { normalizePhoneNumber } from './receiptFormatter';

function computeCartItemLineRevenue(item: {
  unitPrice?: number;
  quantity?: number;
  discountPercent?: number;
  discountAmount?: number;
}): number {
  const gross = Number(item.unitPrice || 0) * Number(item.quantity || 0);
  const disc =
    typeof item.discountAmount === 'number' && item.discountAmount > 0
      ? item.discountAmount
      : (gross * Number(item.discountPercent || 0)) / 100;
  return Number(Math.max(0, gross - disc).toFixed(2));
}

export function buildShiftSummarySnapshotFromShift(params: {
  shift: ShiftSession;
  businessName: string;
  locationName?: string;
  transactions?: Transaction[];
  grns?: GoodsReceivedNote[];
  audits?: StocktakeAudit[];
  includeTopItems?: boolean;
  grnCount?: number;
  grnTotalCost?: number;
  stocktakeCount?: number;
  stocktakeVarianceValue?: number;
  topItems?: Array<{ productName: string; quantity: number; revenue: number }>;
}): ShiftSummarySnapshot {
  const { shift, businessName, locationName } = params;
  const totalDrops = Number(
    (shift.cashDrops || []).reduce((acc, d) => acc + Number(d.amount || 0), 0).toFixed(2)
  );
  const totalExpenses = Number(
    (shift.expenses || []).reduce((acc, e) => acc + Number(e.amount || 0), 0).toFixed(2)
  );
  const expectedCash =
    shift.expectedCash !== undefined
      ? Number(shift.expectedCash.toFixed(2))
      : Number(
          (
            Number(shift.openingFloat || 0) +
            Number(shift.cashSales || 0) -
            Number(shift.cashRefunds || 0) -
            totalDrops -
            totalExpenses
          ).toFixed(2)
        );
  const countedCash =
    shift.closingCountedCash !== undefined
      ? Number(shift.closingCountedCash.toFixed(2))
      : expectedCash;
  const cashVariance =
    shift.cashVariance !== undefined
      ? Number(shift.cashVariance.toFixed(2))
      : Number((countedCash - expectedCash).toFixed(2));

  const dateSource = shift.closedAt || shift.openedAt || new Date().toISOString();
  const dateKey = new Date(dateSource).toISOString().slice(0, 10);

  let derivedGrnCount = params.grnCount;
  let derivedGrnTotalCost = params.grnTotalCost;
  if (derivedGrnCount === undefined && Array.isArray(params.grns)) {
    const dayGrns = params.grns.filter(
      (g) =>
        (!shift.locationId || g.locationId === shift.locationId) &&
        String(g.receivedAt || '').slice(0, 10) === dateKey
    );
    derivedGrnCount = dayGrns.length;
    derivedGrnTotalCost = Number(
      dayGrns.reduce((acc, g) => acc + Number(g.totalReceivedValue || 0), 0).toFixed(2)
    );
  }

  let derivedStocktakeCount = params.stocktakeCount;
  let derivedStocktakeVariance = params.stocktakeVarianceValue;
  if (derivedStocktakeCount === undefined && Array.isArray(params.audits)) {
    const dayAudits = params.audits.filter(
      (a) =>
        a.status === 'approved' &&
        (!shift.locationId || a.locationId === shift.locationId) &&
        String(a.reviewedAt || a.updatedAt || '').slice(0, 10) === dateKey
    );
    derivedStocktakeCount = dayAudits.length;
    derivedStocktakeVariance = Number(
      dayAudits.reduce((acc, a) => acc + Number(a.totalVarianceValue || 0), 0).toFixed(2)
    );
  }

  let derivedTopItems = params.topItems;
  if (
    derivedTopItems === undefined &&
    params.includeTopItems !== false &&
    Array.isArray(params.transactions)
  ) {
    const openMs = new Date(shift.openedAt).getTime();
    const closeMs = shift.closedAt ? new Date(shift.closedAt).getTime() : Date.now();
    const shiftTxs = params.transactions.filter((tx) => {
      if (tx.status === 'refunded') return false;
      if (tx.shiftId) return tx.shiftId === shift.id;
      if (shift.locationId && tx.locationId && tx.locationId !== shift.locationId) return false;
      const ms = new Date(tx.timestamp).getTime();
      return !isNaN(ms) && ms >= openMs - 2000 && ms <= closeMs + 2000;
    });

    const itemMap = new Map<string, { productName: string; quantity: number; revenue: number }>();
    for (const tx of shiftTxs) {
      for (const item of tx.items || []) {
        const key = item.productId || item.productName;
        const cur = itemMap.get(key) || {
          productName: item.productName,
          quantity: 0,
          revenue: 0,
        };
        cur.quantity += Number(item.quantity || 0);
        cur.revenue = Number((cur.revenue + computeCartItemLineRevenue(item)).toFixed(2));
        itemMap.set(key, cur);
      }
    }
    derivedTopItems = Array.from(itemMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }

  return {
    businessName: businessName || 'SokoPoS Store',
    locationName: locationName || shift.locationName || 'Main Branch',
    dateKey,
    shiftNumber: shift.shiftNumber,
    cashierName: shift.cashierName,
    openingFloat: Number(Number(shift.openingFloat || 0).toFixed(2)),
    cashSales: Number(Number(shift.cashSales || 0).toFixed(2)),
    cashRefunds: Number(Number(shift.cashRefunds || 0).toFixed(2)),
    mpesaSales: Number(Number(shift.mpesaSales || 0).toFixed(2)),
    cardSales: Number(Number(shift.cardSales || 0).toFixed(2)),
    totalDrops,
    totalExpenses,
    expectedCash,
    countedCash,
    cashVariance,
    totalSales: Number(Number(shift.totalSales || 0).toFixed(2)),
    transactionCount: Number(shift.transactionCount || 0),
    ...(derivedGrnCount !== undefined ? { grnCount: derivedGrnCount } : {}),
    ...(derivedGrnTotalCost !== undefined ? { grnTotalCost: derivedGrnTotalCost } : {}),
    ...(derivedStocktakeCount !== undefined ? { stocktakeCount: derivedStocktakeCount } : {}),
    ...(derivedStocktakeVariance !== undefined
      ? { stocktakeVarianceValue: derivedStocktakeVariance }
      : {}),
    ...(derivedTopItems && derivedTopItems.length > 0 ? { topItems: derivedTopItems } : {}),
  };
}

export function buildDailyEodSnapshot(params: {
  businessName: string;
  locationId?: string;
  locationName: string;
  dateKey?: string;
  shifts: ShiftSession[];
  transactions: Transaction[];
  grns?: GoodsReceivedNote[];
  audits?: StocktakeAudit[];
  includeTopItems?: boolean;
}): ShiftSummarySnapshot {
  const dateKey = params.dateKey || new Date().toISOString().slice(0, 10);
  const matchLocation = (locId?: string) => !params.locationId || !locId || locId === params.locationId;

  const dayTxs = (params.transactions || []).filter((tx) => {
    if (!matchLocation(tx.locationId)) return false;
    return String(tx.timestamp || '').slice(0, 10) === dateKey;
  });

  const dayShifts = (params.shifts || []).filter((s) => {
    if (!matchLocation(s.locationId)) return false;
    const closedDay = s.closedAt ? s.closedAt.slice(0, 10) : '';
    const openedDay = s.openedAt ? s.openedAt.slice(0, 10) : '';
    return closedDay === dateKey || openedDay === dateKey;
  });

  let cashSales = 0;
  let cashRefunds = 0;
  let mpesaSales = 0;
  let cardSales = 0;
  let storeCreditSales = 0;
  let totalSales = 0;
  let txCount = 0;

  const topMap = new Map<string, { productName: string; quantity: number; revenue: number }>();

  for (const tx of dayTxs) {
    if (tx.refunds && tx.refunds.length > 0) {
      for (const rf of tx.refunds) {
        if (rf.refundMethod === 'cash') {
          cashRefunds += Number(rf.totalRefund || 0);
        }
      }
    }
    if (tx.status === 'refunded') {
      continue;
    }

    txCount += 1;
    const amt = Number(tx.total || 0);
    totalSales += amt;
    if (tx.paymentMethod === 'cash') cashSales += amt;
    else if (tx.paymentMethod === 'mpesa') mpesaSales += amt;
    else if (tx.paymentMethod === 'card') cardSales += amt;
    else if (tx.paymentMethod === 'store_credit') storeCreditSales += amt;
    else if (tx.paymentMethod === 'split' && Array.isArray(tx.paymentDetails?.splitBreakdown)) {
      for (const tender of tx.paymentDetails.splitBreakdown) {
        if (tender.method === 'cash') cashSales += Number(tender.amount || 0);
        else if (tender.method === 'mpesa') mpesaSales += Number(tender.amount || 0);
        else if (tender.method === 'card') cardSales += Number(tender.amount || 0);
        else if (tender.method === 'store_credit') storeCreditSales += Number(tender.amount || 0);
      }
    }

    if (params.includeTopItems !== false) {
      for (const item of tx.items || []) {
        const key = item.productId || item.productName;
        const cur = topMap.get(key) || { productName: item.productName, quantity: 0, revenue: 0 };
        cur.quantity += Number(item.quantity || 0);
        cur.revenue = Number((cur.revenue + computeCartItemLineRevenue(item)).toFixed(2));
        topMap.set(key, cur);
      }
    }
  }

  let openingFloat = 0;
  let totalDrops = 0;
  let totalExpenses = 0;
  let countedCash = 0;
  let hasCounted = false;
  for (const s of dayShifts) {
    openingFloat += Number(s.openingFloat || 0);
    totalDrops += (s.cashDrops || []).reduce((acc, d) => acc + Number(d.amount || 0), 0);
    totalExpenses += (s.expenses || []).reduce((acc, e) => acc + Number(e.amount || 0), 0);
    if (typeof s.closingCountedCash === 'number') {
      countedCash += s.closingCountedCash;
      hasCounted = true;
    }
  }

  const expectedCash = Number(
    (openingFloat + cashSales - cashRefunds - totalDrops - totalExpenses).toFixed(2)
  );
  const cashVariance = hasCounted ? Number((countedCash - expectedCash).toFixed(2)) : undefined;

  const dayGrns = (params.grns || []).filter(
    (g) => matchLocation(g.locationId) && String(g.receivedAt || '').slice(0, 10) === dateKey
  );
  const dayAudits = (params.audits || []).filter(
    (a) =>
      a.status === 'approved' &&
      matchLocation(a.locationId) &&
      String(a.reviewedAt || a.updatedAt || '').slice(0, 10) === dateKey
  );

  const topItems = Array.from(topMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  return {
    businessName: params.businessName || 'SokoPoS Store',
    locationName: params.locationName || 'All Branches',
    dateKey,
    openingFloat: Number(openingFloat.toFixed(2)),
    cashSales: Number(cashSales.toFixed(2)),
    cashRefunds: Number(cashRefunds.toFixed(2)),
    mpesaSales: Number(mpesaSales.toFixed(2)),
    cardSales: Number(cardSales.toFixed(2)),
    ...(storeCreditSales > 0 ? { storeCreditSales: Number(storeCreditSales.toFixed(2)) } : {}),
    totalDrops: Number(totalDrops.toFixed(2)),
    totalExpenses: Number(totalExpenses.toFixed(2)),
    expectedCash,
    ...(hasCounted ? { countedCash: Number(countedCash.toFixed(2)), cashVariance } : {}),
    totalSales: Number(totalSales.toFixed(2)),
    transactionCount: txCount,
    grnCount: dayGrns.length,
    grnTotalCost: Number(dayGrns.reduce((acc, g) => acc + Number(g.totalReceivedValue || 0), 0).toFixed(2)),
    stocktakeCount: dayAudits.length,
    stocktakeVarianceValue: Number(
      dayAudits.reduce((acc, a) => acc + Number(a.totalVarianceValue || 0), 0).toFixed(2)
    ),
    ...(topItems.length > 0 ? { topItems } : {}),
  };
}

function fmtMoney(currency: string, val: number | undefined): string {
  const num = Number(val || 0);
  return `${currency} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatShiftSummaryWhatsAppText(
  snapshot: ShiftSummarySnapshot,
  currency = 'KES',
  isDailyEod = false
): string {
  const variance = Number(snapshot.cashVariance ?? 0);
  const varianceLabel =
    Math.abs(variance) < 0.01
      ? 'Balanced (0.00)'
      : `${variance > 0 ? '+' : ''}${fmtMoney(currency, variance)}`;

  const lines: string[] = [
    `*${isDailyEod ? 'DAILY EOD SUMMARY' : 'SHIFT RECONCILIATION SUMMARY'}*`,
    `*${snapshot.businessName}* · ${snapshot.locationName}`,
    `Date: ${snapshot.dateKey}`,
  ];

  if (snapshot.shiftNumber) {
    lines.push(`Shift: #${snapshot.shiftNumber}${snapshot.cashierName ? ` (${snapshot.cashierName})` : ''}`);
  }

  lines.push('------------------------');
  lines.push('*SALES & TENDERS*');
  lines.push(`Gross Sales: *${fmtMoney(currency, snapshot.totalSales)}*`);
  lines.push(`Orders: ${snapshot.transactionCount}`);
  lines.push(`- Cash: ${fmtMoney(currency, snapshot.cashSales)}`);
  lines.push(`- M-Pesa: ${fmtMoney(currency, snapshot.mpesaSales)}`);
  lines.push(`- Card: ${fmtMoney(currency, snapshot.cardSales)}`);
  if ((snapshot.storeCreditSales || 0) > 0) {
    lines.push(`- Store Credit: ${fmtMoney(currency, snapshot.storeCreditSales)}`);
  }

  lines.push('------------------------');
  lines.push('*CASH DRAWER*');
  lines.push(`Opening Float: ${fmtMoney(currency, snapshot.openingFloat)}`);
  if (snapshot.cashRefunds > 0) {
    lines.push(`Cash Refunds: -${fmtMoney(currency, snapshot.cashRefunds)}`);
  }
  if (snapshot.totalDrops > 0) {
    lines.push(`Safe Drops: -${fmtMoney(currency, snapshot.totalDrops)}`);
  }
  if (snapshot.totalExpenses > 0) {
    lines.push(`Petty Expenses: -${fmtMoney(currency, snapshot.totalExpenses)}`);
  }
  lines.push(`Expected Cash: ${fmtMoney(currency, snapshot.expectedCash)}`);
  if (snapshot.countedCash !== undefined) {
    lines.push(`Counted Cash: ${fmtMoney(currency, snapshot.countedCash)}`);
    lines.push(`Variance: *${varianceLabel}*`);
  }

  if ((snapshot.grnCount || 0) > 0 || (snapshot.stocktakeCount || 0) > 0) {
    lines.push('------------------------');
    lines.push('*BACK-OFFICE OPS*');
    if ((snapshot.grnCount || 0) > 0) {
      lines.push(
        `GRN Deliveries: ${snapshot.grnCount} (${fmtMoney(currency, snapshot.grnTotalCost)})`
      );
    }
    if ((snapshot.stocktakeCount || 0) > 0) {
      const stVar = Number(snapshot.stocktakeVarianceValue || 0);
      lines.push(
        `Stocktakes Approved: ${snapshot.stocktakeCount} (Variance ${stVar >= 0 ? '+' : ''}${fmtMoney(currency, stVar)})`
      );
    }
  }

  if (snapshot.topItems && snapshot.topItems.length > 0) {
    lines.push('------------------------');
    lines.push('*TOP ITEMS*');
    snapshot.topItems.slice(0, 5).forEach((item, idx) => {
      lines.push(`${idx + 1}. ${item.productName} (${item.quantity}x) · ${fmtMoney(currency, item.revenue)}`);
    });
  }

  return lines.join('\n');
}

export function buildWhatsAppShareUrl(
  snapshot: ShiftSummarySnapshot,
  phone?: string,
  currency = 'KES',
  isDailyEod = false
): string {
  const message = formatShiftSummaryWhatsAppText(snapshot, currency, isDailyEod);
  const encoded = encodeURIComponent(message);
  const cleanPhone = normalizePhoneNumber(phone || '');
  return cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
