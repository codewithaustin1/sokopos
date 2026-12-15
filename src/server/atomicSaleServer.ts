import {
  CartItem,
  Customer,
  CustomerCreditLedgerEntry,
  PaymentMethod,
  SplitPaymentTender,
  TaxBreakdownEntry,
  Transaction,
} from '../types';
import {
  resolveKraTaxTypeCode,
  roundCurrency2,
  sanitizeEtimsDataPinsForFirestore,
} from '../utils/etimsFiscalMapper';
import { getCachedBusinessStatus } from './businessStatusCache';
import {
  CloudBatchWriteItem,
  commitCloudBatch,
  getCloudDocWithMeta,
  getServerFirestoreQuotaStatus,
} from './cloudStateStore';
import { patchR2InventoryMirrorProducts } from './r2InventoryMirror';
import { sanitizeBusinessIdForR2 } from './r2Storage';
import { bumpTenantDirtyStamp } from './tenantSyncStamp';

export interface StockConflictDetail {
  productId: string;
  productName: string;
  sku: string;
  requestedQty: number;
  availableStock: number;
  reason: 'missing_or_deleted' | 'out_of_stock' | 'insufficient_stock';
}

export interface AtomicSaleCommitInput {
  businessId: string;
  locationId: string;
  locationName?: string;
  terminalName?: string;
  cashierId: string;
  cashierName: string;
  shiftId?: string;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  paymentMethod: PaymentMethod;
  paymentDetails?: Record<string, any>;
  items: CartItem[];
  clientTransactionId: string;
  receiptNumber: string;
  clientTimestamp?: string;
  subtotal?: number;
  taxAmount?: number;
  taxLabel?: string;
  taxBreakdown?: TaxBreakdownEntry[];
  pricingType?: 'inclusive' | 'exclusive';
  discountAmount?: number;
  rawTotal?: number;
  roundingAmount?: number;
  total: number;
  authorizingSupervisorId?: string;
  authorizingSupervisorName?: string;
  overrideType?: 'discount' | 'refund' | 'void';
  etimsData?: Record<string, any>;
  c2bTransId?: string;
  loyaltySettings?: {
    enabled?: boolean;
    spendPerPoint?: number;
    pointsPerCurrencyUnit?: number;
  };
  isOfflineReplay?: boolean;
  fallbackBearerToken?: string;
}

export interface AtomicSaleCommitResult {
  ok: boolean;
  status: 200 | 400 | 403 | 409 | 500 | 503;
  idempotentReplay?: boolean;
  transaction?: Transaction;
  updatedProducts?: Record<string, any>[];
  updatedCustomer?: Customer | null;
  createdLedgerEntry?: (CustomerCreditLedgerEntry & { businessId?: string; customerId?: string }) | null;
  updatedRollup?: Record<string, any> | null;
  updatedC2BReceipt?: Record<string, any> | null;
  code?:
    | 'INVALID_PAYLOAD'
    | 'SUBSCRIPTION_SUSPENDED'
    | 'INSUFFICIENT_STOCK'
    | 'INSUFFICIENT_LOYALTY_POINTS'
    | 'CREDIT_LIMIT_EXCEEDED'
    | 'C2B_ALREADY_CLAIMED'
    | 'CONCURRENCY_CONFLICT'
    | 'FIRESTORE_QUOTA_EXCEEDED'
    | 'COMMIT_FAILED';
  error?: string;
  retryAfterSeconds?: number;
  conflicts?: StockConflictDetail[];
}

const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function buildC2BDocId(businessId: string, transId: string): string {
  const safeBiz = sanitizeBusinessIdForR2(businessId);
  const safeTrans = String(transId || '')
    .trim()
    .toUpperCase()
    .replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${safeBiz}__${safeTrans}`;
}

function toDateKey(isoOrDate: string): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sanitizeSeg(seg: string): string {
  return String(seg || 'unknown')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 48);
}

function makeRollupDocId(businessId: string, locationId: string, dateKey: string): string {
  return `${sanitizeSeg(businessId)}__${sanitizeSeg(locationId)}__${dateKey}`;
}

function roundQty(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

function computeSaleFinancialsForRollup(
  tx: Transaction,
  prodById: Map<string, Record<string, any>>
) {
  const grossSales = roundCurrency2(Number(tx.total || 0));
  const netSales = grossSales;
  const taxTotal = roundCurrency2(Number(tx.taxAmount || 0));

  let discountsTotal = Number(tx.discountAmount || 0);
  if (!(discountsTotal > 0)) {
    let lineDisc = 0;
    for (const it of tx.items || []) {
      if (it.discountType === 'flat' && typeof it.discountAmount === 'number') {
        lineDisc += Math.max(0, it.discountAmount);
      } else if ((it.discountPercent || 0) > 0) {
        lineDisc += (it.unitPrice * it.quantity * it.discountPercent) / 100;
      }
    }
    discountsTotal = roundCurrency2(lineDisc);
  } else {
    discountsTotal = roundCurrency2(discountsTotal);
  }

  let cogsTotal = 0;
  let uncostedRevenue = 0;
  let unitsSold = 0;

  for (const item of tx.items || []) {
    const qty = Number(item.quantity || 0);
    if (!(qty > 0)) continue;
    unitsSold += qty;

    const prod = prodById.get(item.productId);
    const unitCost =
      typeof item.unitCost === 'number' && item.unitCost > 0
        ? item.unitCost
        : typeof prod?.buyingPrice === 'number' && prod.buyingPrice > 0
        ? prod.buyingPrice
        : 0;
    const hasCost = unitCost > 0;

    const disc =
      item.discountType === 'flat' && typeof item.discountAmount === 'number'
        ? Math.max(0, item.discountAmount)
        : (item.unitPrice * qty * (item.discountPercent || 0)) / 100;
    const lineNetRevenue = Math.max(0, item.unitPrice * qty - disc);

    if (hasCost) {
      cogsTotal += unitCost * qty;
    } else {
      uncostedRevenue += lineNetRevenue;
    }
  }

  cogsTotal = roundCurrency2(cogsTotal);
  uncostedRevenue = roundCurrency2(uncostedRevenue);
  const revenueExTax = Math.max(0, netSales - taxTotal);
  const grossProfit = roundCurrency2(revenueExTax - cogsTotal);

  let mpesa = 0;
  let cash = 0;
  let card = 0;
  let storeCredit = 0;
  let loyaltyPoints = 0;
  const applyTender = (m: string, amt: number) => {
    if (m === 'mpesa') mpesa += amt;
    else if (m === 'cash') cash += amt;
    else if (m === 'card') card += amt;
    else if (m === 'store_credit') storeCredit += amt;
    else if (m === 'loyalty_points') loyaltyPoints += amt;
  };
  if (tx.paymentMethod === 'split' && Array.isArray(tx.paymentDetails?.splitBreakdown)) {
    for (const row of tx.paymentDetails.splitBreakdown) {
      applyTender(row.method, Number(row.amount || 0));
    }
  } else {
    applyTender(tx.paymentMethod, grossSales);
  }

  return {
    grossSales,
    discountsTotal,
    netSales,
    taxTotal,
    cogsTotal,
    grossProfit,
    uncostedRevenue,
    unitsSold: roundQty(unitsSold),
    mpesa: roundCurrency2(mpesa),
    cash: roundCurrency2(cash),
    card: roundCurrency2(card),
    storeCredit: roundCurrency2(storeCredit),
    loyaltyPoints: roundCurrency2(loyaltyPoints),
  };
}

export async function commitAtomicSaleServer(
  input: AtomicSaleCommitInput
): Promise<AtomicSaleCommitResult> {
  const businessId = String(input.businessId || '').trim();
  const locationId = String(input.locationId || '').trim();
  const txId = String(input.clientTransactionId || '').trim();
  const receiptNumber = String(input.receiptNumber || '').trim();
  const bearer = input.fallbackBearerToken;

  if (!VALID_DOC_ID_RE.test(businessId) || !VALID_DOC_ID_RE.test(locationId) || !VALID_DOC_ID_RE.test(txId)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PAYLOAD',
      error: 'Valid businessId, locationId, and transaction ID are required.',
    };
  }
  if (!receiptNumber || receiptNumber.length > 64) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PAYLOAD',
      error: 'Valid receiptNumber is required.',
    };
  }
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 200) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PAYLOAD',
      error: 'Sale must contain between 1 and 200 line items.',
    };
  }

  const requiredQtyByProductId = new Map<string, number>();
  for (const item of input.items) {
    const prodId = String(item?.productId || '').trim();
    const qty = Number(item?.quantity);
    if (!VALID_DOC_ID_RE.test(prodId) || !Number.isFinite(qty) || qty <= 0) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PAYLOAD',
        error: `Invalid line item quantity or productId (${prodId || 'unknown'}).`,
      };
    }
    requiredQtyByProductId.set(prodId, roundQty((requiredQtyByProductId.get(prodId) || 0) + qty));
  }

  const preQuotaStatus = getServerFirestoreQuotaStatus();
  if (preQuotaStatus.active) {
    return {
      ok: false,
      status: 503,
      code: 'FIRESTORE_QUOTA_EXCEEDED',
      retryAfterSeconds: preQuotaStatus.retryAfterSeconds,
      error: `Firestore daily quota cooldown active (${preQuotaStatus.retryAfterSeconds}s remaining). Sale preserved locally until sync resumes.`,
    };
  }

  const uniqueProductIds = Array.from(requiredQtyByProductId.keys());
  const customerId =
    input.customerId && VALID_DOC_ID_RE.test(String(input.customerId).trim())
      ? String(input.customerId).trim()
      : null;
  const c2bTransId = String(input.c2bTransId || '').trim().toUpperCase();
  const c2bDocId = c2bTransId ? buildC2BDocId(businessId, c2bTransId) : null;

  const txTimestamp =
    input.clientTimestamp && !Number.isNaN(new Date(input.clientTimestamp).getTime())
      ? new Date(input.clientTimestamp).toISOString()
      : new Date().toISOString();
  const dateKey = toDateKey(txTimestamp);
  const rollupDocId = makeRollupDocId(businessId, locationId, dateKey);

  const MAX_CONCURRENCY_RETRIES = 3;

  for (let attempt = 0; attempt < MAX_CONCURRENCY_RETRIES; attempt += 1) {
    const nowIso = new Date().toISOString();

    const [bizStatusRes, existingTxMeta, customerMeta, c2bMeta, rollupMeta, ...productMetas] =
      await Promise.all([
        getCachedBusinessStatus(businessId, { fallbackBearerToken: bearer }),
        getCloudDocWithMeta('transactions', txId, bearer),
        customerId ? getCloudDocWithMeta('customers', customerId, bearer) : Promise.resolve(null),
        c2bDocId ? getCloudDocWithMeta('daraja_c2b_receipts', c2bDocId, bearer) : Promise.resolve(null),
        getCloudDocWithMeta('analytics_daily_rollups', rollupDocId, bearer),
        ...uniqueProductIds.map((pid) => getCloudDocWithMeta('products', pid, bearer)),
      ]);

    if (
      !bizStatusRes.ok ||
      existingTxMeta === null ||
      (customerId && customerMeta === null) ||
      (c2bDocId && c2bMeta === null) ||
      rollupMeta === null ||
      productMetas.some((m) => m === null)
    ) {
      const readQuotaStatus = getServerFirestoreQuotaStatus();
      if (readQuotaStatus.active || bizStatusRes.quotaExhausted) {
        const retrySec = bizStatusRes.retryAfterSeconds ?? readQuotaStatus.retryAfterSeconds;
        return {
          ok: false,
          status: 503,
          code: 'FIRESTORE_QUOTA_EXCEEDED',
          retryAfterSeconds: retrySec,
          error: `Firestore quota exhausted (RESOURCE_EXHAUSTED). Sale queued locally and will auto-resume in ${retrySec}s.`,
        };
      }
      return {
        ok: false,
        status: 503,
        code: 'COMMIT_FAILED',
        error: 'Cloud database temporarily unavailable. Please retry.',
      };
    }

    if (bizStatusRes.exists && bizStatusRes.status === 'suspended') {
      return {
        ok: false,
        status: 403,
        code: 'SUBSCRIPTION_SUSPENDED',
        error: 'Store access is suspended. Complete subscription payment before posting live sales.',
      };
    }

    // Idempotent replay check: if transaction already committed cleanly earlier, return 200 OK without re-deducting stock
    if (existingTxMeta.exists && existingTxMeta.data) {
      if (existingTxMeta.data.businessId === businessId) {
        const latestProducts = productMetas
          .filter((m) => m?.exists && m.data && m.data.businessId === businessId)
          .map((m) => ({ ...(m!.data as Record<string, any>), isPendingCloudSync: false }));
        return {
          ok: true,
          status: 200,
          idempotentReplay: true,
          transaction: existingTxMeta.data as Transaction,
          updatedProducts: latestProducts,
          updatedCustomer:
            customerMeta?.exists && customerMeta.data?.businessId === businessId
              ? (customerMeta.data as Customer)
              : null,
          updatedRollup:
            rollupMeta?.exists && rollupMeta.data?.businessId === businessId ? rollupMeta.data : null,
          updatedC2BReceipt:
            c2bMeta?.exists && c2bMeta.data?.businessId === businessId ? c2bMeta.data : null,
        };
      }
      return {
        ok: false,
        status: 409,
        code: 'CONCURRENCY_CONFLICT',
        error: 'Transaction ID already claimed by another tenant.',
      };
    }

    // Strict stock availability verification against authoritative Firestore product documents
    const conflicts: StockConflictDetail[] = [];
    const authProdMap = new Map<string, { data: Record<string, any>; updateTime?: string }>();
    const authoritativeProductsSnapshot: Record<string, any>[] = [];

    for (let i = 0; i < uniqueProductIds.length; i += 1) {
      const pid = uniqueProductIds[i];
      const meta = productMetas[i];
      const requestedQty = requiredQtyByProductId.get(pid) || 0;
      const lineTemplate = input.items.find((it) => it.productId === pid);

      if (!meta) {
        return {
          ok: false,
          status: 503,
          code: 'COMMIT_FAILED',
          error: 'Could not read live product inventory from Firestore.',
        };
      }

      if (!meta.exists || !meta.data || meta.data.businessId !== businessId || meta.data.isDeleted) {
        conflicts.push({
          productId: pid,
          productName: lineTemplate?.productName || pid,
          sku: lineTemplate?.sku || '',
          requestedQty,
          availableStock: 0,
          reason: 'missing_or_deleted',
        });
        continue;
      }

      const prod = meta.data;
      authoritativeProductsSnapshot.push({ ...prod, isPendingCloudSync: false });
      authProdMap.set(pid, { data: prod, updateTime: meta.updateTime });

      const availableStock = Number(prod.stockByLocation?.[locationId] ?? 0);
      if (availableStock <= 0) {
        conflicts.push({
          productId: pid,
          productName: String(prod.name || lineTemplate?.productName || pid),
          sku: String(prod.sku || lineTemplate?.sku || ''),
          requestedQty,
          availableStock: 0,
          reason: 'out_of_stock',
        });
      } else if (availableStock < requestedQty) {
        conflicts.push({
          productId: pid,
          productName: String(prod.name || lineTemplate?.productName || pid),
          sku: String(prod.sku || lineTemplate?.sku || ''),
          requestedQty,
          availableStock,
          reason: 'insufficient_stock',
        });
      }
    }

    if (conflicts.length > 0) {
      const summary = conflicts
        .slice(0, 3)
        .map((c) => `${c.productName} (requested ${c.requestedQty}, available ${c.availableStock})`)
        .join('; ');
      return {
        ok: false,
        status: 409,
        code: 'INSUFFICIENT_STOCK',
        error: `Stock conflict: ${summary}`,
        conflicts,
        updatedProducts: authoritativeProductsSnapshot,
      };
    }

    // Validate C2B receipt claim atomically if attached
    let nextC2BReceipt: Record<string, any> | null = null;
    if (c2bDocId && c2bMeta?.exists && c2bMeta.data && c2bMeta.data.businessId === businessId) {
      const c2b = c2bMeta.data;
      const claimedBySomeoneElse =
        c2b.status === 'claimed' &&
        ((c2b.claimedByCashierId && c2b.claimedByCashierId !== input.cashierId) ||
          (c2b.claimedTransactionId && c2b.claimedTransactionId !== txId));
      if (claimedBySomeoneElse) {
        return {
          ok: false,
          status: 409,
          code: 'C2B_ALREADY_CLAIMED',
          error: `M-Pesa receipt ${c2bTransId} was already claimed by ${c2b.claimedByCashierName || 'another cashier'}.`,
        };
      }
      nextC2BReceipt = {
        ...c2b,
        status: 'claimed',
        claimedAt: c2b.claimedAt || nowIso,
        claimedByCashierId: c2b.claimedByCashierId || input.cashierId,
        claimedByCashierName: c2b.claimedByCashierName || input.cashierName,
        claimedByTerminal: c2b.claimedByTerminal || input.terminalName || input.locationName || 'POS Terminal',
        claimedLocationId: c2b.claimedLocationId || locationId,
        claimedTransactionId: txId,
        claimedReceiptNumber: receiptNumber,
        updatedAt: nowIso,
      };
    }

    // Validate customer loyalty & store credit atomically
    const paymentDetails = { ...(input.paymentDetails || {}) };
    const payableAmount = roundCurrency2(Number(input.total || 0));
    const loyaltyRate =
      input.loyaltySettings?.pointsPerCurrencyUnit && input.loyaltySettings.pointsPerCurrencyUnit > 0
        ? input.loyaltySettings.pointsPerCurrencyUnit
        : 10;
    const splitBreakdown = Array.isArray(paymentDetails.splitBreakdown)
      ? (paymentDetails.splitBreakdown as SplitPaymentTender[])
      : undefined;

    const loyaltyCurrencyAmount =
      input.paymentMethod === 'loyalty_points'
        ? payableAmount
        : input.paymentMethod === 'split' && splitBreakdown
        ? splitBreakdown
            .filter((b) => b.method === 'loyalty_points')
            .reduce((sum, b) => sum + (Number(b.amount) || 0), 0)
        : 0;
    let loyaltyPointsRedeemed = Number(paymentDetails.loyaltyPointsRedeemed || 0);
    if (loyaltyCurrencyAmount > 0) {
      loyaltyPointsRedeemed = Math.max(Math.ceil(loyaltyCurrencyAmount * loyaltyRate), loyaltyPointsRedeemed);
    }

    const splitStoreCreditAmount =
      input.paymentMethod === 'split'
        ? splitBreakdown?.find((b) => b.method === 'store_credit')?.amount ||
          Number(paymentDetails.storeCreditUsed || 0)
        : 0;
    const storeCreditUsed = roundCurrency2(
      input.paymentMethod === 'store_credit' ? payableAmount : Number(splitStoreCreditAmount || 0)
    );

    let updatedCustomer: Customer | null = null;
    let createdLedgerEntry:
      | (CustomerCreditLedgerEntry & { businessId: string; customerId: string })
      | null = null;
    let loyaltyPointsEarned = 0;
    let customerPreviousPoints: number | undefined;
    let customerCurrentPoints: number | undefined;
    let newStoreCreditBalance: number | undefined;

    if (customerId && customerMeta?.exists && customerMeta.data && customerMeta.data.businessId === businessId) {
      const cust = customerMeta.data as Customer;
      customerPreviousPoints = Number(cust.loyaltyPoints || 0);

      if (loyaltyPointsRedeemed > 0 && customerPreviousPoints < loyaltyPointsRedeemed) {
        return {
          ok: false,
          status: 409,
          code: 'INSUFFICIENT_LOYALTY_POINTS',
          error: `Insufficient loyalty points for ${cust.name}: available ${customerPreviousPoints}, needed ${loyaltyPointsRedeemed}.`,
        };
      }

      if (storeCreditUsed > 0) {
        if (!cust.isCreditAllowed) {
          return {
            ok: false,
            status: 403,
            code: 'CREDIT_LIMIT_EXCEEDED',
            error: `Store credit is not authorized for ${cust.name}.`,
          };
        }
        const potentialDebt = Math.max(0, -((cust.storeCreditBalance || 0) - storeCreditUsed));
        if (potentialDebt > (cust.creditLimit || 0)) {
          return {
            ok: false,
            status: 409,
            code: 'CREDIT_LIMIT_EXCEEDED',
            error: `Credit limit exceeded for ${cust.name}.`,
          };
        }
        newStoreCreditBalance = roundCurrency2((cust.storeCreditBalance || 0) - storeCreditUsed);
      }

      const eligibleEarnAmount = Math.max(0, payableAmount - loyaltyCurrencyAmount);
      if (input.loyaltySettings?.enabled && eligibleEarnAmount > 0) {
        const spendPerPt =
          input.loyaltySettings.spendPerPoint && input.loyaltySettings.spendPerPoint > 0
            ? input.loyaltySettings.spendPerPoint
            : 100;
        loyaltyPointsEarned = Math.floor(eligibleEarnAmount / spendPerPt);
      }
      customerCurrentPoints = Math.max(
        0,
        customerPreviousPoints + loyaltyPointsEarned - loyaltyPointsRedeemed
      );

      if (storeCreditUsed > 0) {
        createdLedgerEntry = {
          id: `ledg-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
          businessId,
          customerId: cust.id,
          timestamp: nowIso,
          type: 'sale_credit',
          amount: -storeCreditUsed,
          balanceAfter: newStoreCreditBalance ?? roundCurrency2((cust.storeCreditBalance || 0) - storeCreditUsed),
          referenceId: receiptNumber,
          notes: `Sale #${receiptNumber} (${input.paymentMethod === 'split' ? 'Split payment (Store Credit tab)' : 'Charged to credit tab'}, ${input.items.length} item${input.items.length > 1 ? 's' : ''})`,
          recordedByCashierId: input.cashierId,
          recordedByCashierName: input.cashierName,
        };
      }

      const nextLocalLedger: CustomerCreditLedgerEntry[] = createdLedgerEntry
        ? [createdLedgerEntry, ...(Array.isArray(cust.ledger) ? cust.ledger : [])].slice(0, 120)
        : Array.isArray(cust.ledger)
        ? [...cust.ledger]
        : [];

      updatedCustomer = {
        ...cust,
        totalSpent: roundCurrency2((cust.totalSpent || 0) + payableAmount),
        visitCount: (cust.visitCount || 0) + 1,
        lastVisitAt: nowIso,
        loyaltyPoints: customerCurrentPoints,
        storeCreditBalance: newStoreCreditBalance ?? cust.storeCreditBalance,
        ledger: nextLocalLedger,
        updatedAt: nowIso,
      };
    } else if (loyaltyPointsRedeemed > 0 || storeCreditUsed > 0) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PAYLOAD',
        error: 'Assigned customer profile not found for loyalty or store credit redemption.',
      };
    }

    // Build authoritative line items & transaction document
    const mappedItems: CartItem[] = input.items.map((item) => {
      const authProd = authProdMap.get(item.productId)?.data;
      const resolvedRate =
        typeof item.taxRate === 'number'
          ? item.taxRate
          : typeof authProd?.taxRate === 'number'
          ? authProd.taxRate
          : 0.16;
      const taxTypeCode = resolveKraTaxTypeCode({
        taxRate: resolvedRate,
        explicitTaxTypeCode: item.taxTypeCode || authProd?.taxTypeCode,
      });
      return {
        ...item,
        productName: item.productName || String(authProd?.name || 'Item'),
        sku: item.sku || String(authProd?.sku || ''),
        barcode: item.barcode ?? String(authProd?.barcode || ''),
        unitCost:
          typeof item.unitCost === 'number' && item.unitCost > 0
            ? item.unitCost
            : Number(authProd?.buyingPrice ?? 0),
        taxRate: resolvedRate,
        taxTypeCode,
        digitaxItemId: item.digitaxItemId || authProd?.digitaxItemId,
      };
    });

    if (loyaltyPointsRedeemed > 0) {
      paymentDetails.loyaltyPointsRedeemed = loyaltyPointsRedeemed;
    }

    const newTx: Transaction = {
      id: txId,
      businessId,
      ...(input.shiftId ? { shiftId: input.shiftId } : {}),
      receiptNumber,
      timestamp: txTimestamp,
      locationId,
      locationName: String(input.locationName || 'Main Branch'),
      terminalName: String(input.terminalName || 'POS Terminal'),
      cashierId: String(input.cashierId || ''),
      cashierName: String(input.cashierName || 'Cashier'),
      customerId: updatedCustomer ? updatedCustomer.id : input.customerId ?? null,
      customerName: updatedCustomer ? updatedCustomer.name : input.customerName ?? null,
      customerPhone: updatedCustomer ? updatedCustomer.phone : input.customerPhone ?? null,
      ...(updatedCustomer ? { loyaltyPointsEarned } : {}),
      ...(updatedCustomer && loyaltyPointsRedeemed > 0 ? { loyaltyPointsRedeemed } : {}),
      ...(customerPreviousPoints !== undefined ? { customerPreviousPoints } : {}),
      ...(customerCurrentPoints !== undefined ? { customerCurrentPoints } : {}),
      ...(storeCreditUsed > 0 ? { storeCreditUsed } : {}),
      ...(newStoreCreditBalance !== undefined ? { newStoreCreditBalance } : {}),
      ...(input.authorizingSupervisorId ? { authorizingSupervisorId: input.authorizingSupervisorId } : {}),
      ...(input.authorizingSupervisorName ? { authorizingSupervisorName: input.authorizingSupervisorName } : {}),
      ...(input.overrideType ? { overrideType: input.overrideType } : {}),
      items: mappedItems,
      subtotal: roundCurrency2(Number(input.subtotal ?? payableAmount)),
      taxAmount: roundCurrency2(Number(input.taxAmount ?? 0)),
      ...(input.taxLabel ? { taxLabel: input.taxLabel } : {}),
      ...(Array.isArray(input.taxBreakdown) ? { taxBreakdown: input.taxBreakdown } : {}),
      ...(input.pricingType ? { pricingType: input.pricingType } : {}),
      discountAmount: roundCurrency2(Number(input.discountAmount ?? 0)),
      rawTotal: roundCurrency2(Number(input.rawTotal ?? payableAmount)),
      roundingAmount: roundCurrency2(Number(input.roundingAmount ?? 0)),
      total: payableAmount,
      paymentMethod: input.paymentMethod,
      paymentDetails,
      status: 'completed',
      syncedToCloud: true,
      syncTimestamp: nowIso,
      ...(input.etimsData
        ? { etimsData: sanitizeEtimsDataPinsForFirestore(input.etimsData) as any }
        : {}),
    };

    // Build targeted field-mask stock updates for products (no search arrays or full-doc rewrites)
    const updatedProducts: Record<string, any>[] = [];
    const writes: CloudBatchWriteItem[] = [
      {
        collection: 'transactions',
        docId: txId,
        data: newTx,
        precondition: { exists: false },
      },
    ];

    for (const [pid, qtyToDeduct] of requiredQtyByProductId.entries()) {
      const entry = authProdMap.get(pid)!;
      const prod = entry.data;
      const prevStock = Number(prod.stockByLocation?.[locationId] ?? 0);
      const nextStock = Math.max(0, roundQty(prevStock - qtyToDeduct));
      const { searchTokens: _omitTokens, searchPrefixes: _omitPrefixes, ...prodWithoutSearchArrays } = prod;
      const updatedProd: Record<string, any> = {
        ...prodWithoutSearchArrays,
        stockByLocation: {
          ...(prod.stockByLocation || {}),
          [locationId]: nextStock,
        },
        updatedAt: nowIso,
        isPendingCloudSync: false,
      };
      updatedProducts.push(updatedProd);
      writes.push({
        collection: 'products',
        docId: pid,
        data: {
          stockByLocation: {
            [locationId]: nextStock,
          },
          updatedAt: nowIso,
          isPendingCloudSync: false,
        },
        updateMask: [
          `stockByLocation.${locationId}`,
          'updatedAt',
          'isPendingCloudSync',
        ],
        precondition: entry.updateTime ? { updateTime: entry.updateTime } : { exists: true },
      });
    }

    if (updatedCustomer && customerMeta?.exists) {
      writes.push({
        collection: 'customers',
        docId: updatedCustomer.id,
        data: {
          totalSpent: updatedCustomer.totalSpent,
          visitCount: updatedCustomer.visitCount,
          lastVisitAt: updatedCustomer.lastVisitAt,
          loyaltyPoints: updatedCustomer.loyaltyPoints,
          storeCreditBalance: updatedCustomer.storeCreditBalance,
          updatedAt: nowIso,
        },
        updateMask: [
          'totalSpent',
          'visitCount',
          'lastVisitAt',
          'loyaltyPoints',
          'storeCreditBalance',
          'updatedAt',
        ],
        precondition: customerMeta.updateTime ? { updateTime: customerMeta.updateTime } : { exists: true },
      });
      if (createdLedgerEntry) {
        writes.push({
          collection: `customers/${updatedCustomer.id}/ledger`,
          docId: createdLedgerEntry.id,
          data: createdLedgerEntry,
          precondition: { exists: false },
        });
      }
    }

    if (nextC2BReceipt && c2bDocId && c2bMeta?.exists) {
      writes.push({
        collection: 'daraja_c2b_receipts',
        docId: c2bDocId,
        data: nextC2BReceipt,
        precondition: c2bMeta.updateTime ? { updateTime: c2bMeta.updateTime } : { exists: true },
      });
    }

    // Daily BI Rollup atomic increment
    const prodDataMap = new Map<string, Record<string, any>>();
    for (const [pid, entry] of authProdMap.entries()) prodDataMap.set(pid, entry.data);
    const fin = computeSaleFinancialsForRollup(newTx, prodDataMap);
    const prevRollup = rollupMeta?.exists && rollupMeta.data ? rollupMeta.data : null;
    const nextRollup: Record<string, any> = {
      id: rollupDocId,
      businessId,
      locationId,
      locationName: String(prevRollup?.locationName || input.locationName || 'Main Branch'),
      dateKey,
      grossSales: roundCurrency2(Number(prevRollup?.grossSales || 0) + fin.grossSales),
      refundsTotal: roundCurrency2(Number(prevRollup?.refundsTotal || 0)),
      discountsTotal: roundCurrency2(Number(prevRollup?.discountsTotal || 0) + fin.discountsTotal),
      netSales: roundCurrency2(Number(prevRollup?.netSales || 0) + fin.netSales),
      taxTotal: roundCurrency2(Number(prevRollup?.taxTotal || 0) + fin.taxTotal),
      cogsTotal: roundCurrency2(Number(prevRollup?.cogsTotal || 0) + fin.cogsTotal),
      grossProfit: roundCurrency2(Number(prevRollup?.grossProfit || 0) + fin.grossProfit),
      operatingExpenses: roundCurrency2(Number(prevRollup?.operatingExpenses || 0)),
      transactionCount: Number(prevRollup?.transactionCount || 0) + 1,
      unitsSold: roundQty(Number(prevRollup?.unitsSold || 0) + fin.unitsSold),
      mpesaTotal: roundCurrency2(Number(prevRollup?.mpesaTotal || 0) + fin.mpesa),
      cashTotal: roundCurrency2(Number(prevRollup?.cashTotal || 0) + fin.cash),
      cardTotal: roundCurrency2(Number(prevRollup?.cardTotal || 0) + fin.card),
      storeCreditTotal: roundCurrency2(Number(prevRollup?.storeCreditTotal || 0) + fin.storeCredit),
      loyaltyPointsTotal: roundCurrency2(Number(prevRollup?.loyaltyPointsTotal || 0) + fin.loyaltyPoints),
      uncostedRevenue: roundCurrency2(Number(prevRollup?.uncostedRevenue || 0) + fin.uncostedRevenue),
      updatedAt: nowIso,
    };

    writes.push({
      collection: 'analytics_daily_rollups',
      docId: rollupDocId,
      data: nextRollup,
      precondition:
        rollupMeta?.exists && rollupMeta.updateTime
          ? { updateTime: rollupMeta.updateTime }
          : { exists: false },
    });

    const commitRes = await commitCloudBatch(writes, bearer);
    if (commitRes.ok) {
      void patchR2InventoryMirrorProducts(businessId, updatedProducts, 'atomic_sale_patch').catch(() => {});
      void bumpTenantDirtyStamp({
        businessId,
        scopes: ['transactions', 'catalog'],
        reason: 'atomic_sale',
      }).catch(() => {});
      return {
        ok: true,
        status: 200,
        transaction: newTx,
        updatedProducts,
        updatedCustomer,
        createdLedgerEntry,
        updatedRollup: nextRollup,
        updatedC2BReceipt: nextC2BReceipt,
      };
    }

    if (commitRes.quotaExhausted || getServerFirestoreQuotaStatus().active) {
      const postQuotaStatus = getServerFirestoreQuotaStatus();
      const retryAfter = commitRes.retryAfterSeconds || postQuotaStatus.retryAfterSeconds || 300;
      return {
        ok: false,
        status: 503,
        code: 'FIRESTORE_QUOTA_EXCEEDED',
        retryAfterSeconds: retryAfter,
        error: `Firestore quota exhausted (RESOURCE_EXHAUSTED). Sale safely queued locally until sync resumes (${retryAfter}s).`,
      };
    }

    if (commitRes.conflict && attempt < MAX_CONCURRENCY_RETRIES - 1) {
      // Brief jitter before reloading fresh updateTimes (or catching stock depletion on next iteration)
      await new Promise((r) => setTimeout(r, 35 + Math.floor(Math.random() * 55)));
      continue;
    }

    return {
      ok: false,
      status: commitRes.conflict ? 409 : 500,
      code: commitRes.conflict ? 'CONCURRENCY_CONFLICT' : 'COMMIT_FAILED',
      error: commitRes.error || 'Atomic inventory & sale commit failed.',
      updatedProducts: authoritativeProductsSnapshot,
    };
  }

  return {
    ok: false,
    status: 409,
    code: 'CONCURRENCY_CONFLICT',
    error: 'High concurrency on checkout. Please tap Complete Payment again.',
  };
}
