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
import {
  BufferedRollupDelta,
  recordRollupDelta,
} from './analyticsRollupBuffer';
import { getCachedBusinessStatus } from './businessStatusCache';
import {
  CloudBatchWriteItem,
  commitCloudBatch,
  getCloudDocWithMeta,
  getServerFirestoreQuotaStatus,
} from './cloudStateStore';
import { warmR2MirrorOnceFromFirestore } from './productSearchServer';
import {
  applyR2StockDeductions,
  readR2InventoryMirror,
} from './r2InventoryMirror';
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

export interface CustomerCheckoutDelta {
  id: string;
  businessId: string;
  totalSpentDelta: number;
  visitCountDelta: number;
  loyaltyPointsDelta: number;
  lastVisitAt: string;
  updatedAt: string;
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
  customerDelta?: CustomerCheckoutDelta | null;
  createdLedgerEntry?: (CustomerCreditLedgerEntry & { businessId?: string; customerId?: string }) | null;
  updatedRollup?: Record<string, any> | null;
  rollupDelta?: BufferedRollupDelta | null;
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

/**
 * Zero-contention server checkout commit:
 * - Zero unconditional pre-reads for transactions/{txId}, products/*, analytics_daily_rollups/*, or cash customers
 * - Validates SKU metadata & stock against the Cloudflare R2 catalog mirror (warming once on cold miss)
 * - Deducts stock via Firestore FieldTransform increment(-qty) with currentDocument: { exists: true }
 * - Creates transactions/{txId} with exists: false (falling back to single tx read only on ALREADY_EXISTS conflict)
 * - Buffers BI daily rollup increments in RAM + R2 for batched background flushing
 */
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

  // Pre-compute tender & redemption amounts so cash/card/M-Pesa checkouts skip reading customers/*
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

  const needsCustomerRead = Boolean(
    customerId && (storeCreditUsed > 0 || loyaltyPointsRedeemed > 0)
  );
  if (!customerId && (loyaltyPointsRedeemed > 0 || storeCreditUsed > 0)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PAYLOAD',
      error: 'Assigned customer profile is required for loyalty or store credit redemption.',
    };
  }

  const MAX_CONCURRENCY_RETRIES = 3;

  for (let attempt = 0; attempt < MAX_CONCURRENCY_RETRIES; attempt += 1) {
    const nowIso = new Date().toISOString();

    const [bizStatusRes, mirrorInitial, customerMeta, c2bMeta] = await Promise.all([
      getCachedBusinessStatus(businessId, { fallbackBearerToken: bearer }),
      readR2InventoryMirror(businessId, attempt > 0 ? { bypassCache: true } : undefined),
      needsCustomerRead ? getCloudDocWithMeta('customers', customerId!, bearer) : Promise.resolve(null),
      c2bDocId ? getCloudDocWithMeta('daraja_c2b_receipts', c2bDocId, bearer) : Promise.resolve(null),
    ]);

    if (
      !bizStatusRes.ok ||
      (needsCustomerRead && customerMeta === null) ||
      (c2bDocId && c2bMeta === null)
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

    // Warm R2 mirror once on cold store miss
    let mirror = mirrorInitial;
    if (!mirror) {
      const warmRes = await warmR2MirrorOnceFromFirestore(businessId, bearer);
      mirror = await readR2InventoryMirror(businessId);
      if (!mirror && !warmRes.ok) {
        const quota = getServerFirestoreQuotaStatus();
        if (warmRes.quotaExhausted || quota.active) {
          const retrySec = warmRes.retryAfterSeconds ?? quota.retryAfterSeconds;
          return {
            ok: false,
            status: 503,
            code: 'FIRESTORE_QUOTA_EXCEEDED',
            retryAfterSeconds: retrySec,
            error: warmRes.error || 'Firestore quota exceeded while warming catalog mirror.',
          };
        }
        return {
          ok: false,
          status: 503,
          code: 'COMMIT_FAILED',
          error: warmRes.error || 'Catalog inventory mirror unavailable. Please retry.',
        };
      }
    }

    const buildMirrorProductIndex = (prods: Record<string, any>[]) => {
      const map = new Map<string, Record<string, any>>();
      for (const p of prods) {
        if (p?.id && p.businessId === businessId && !p.isDeleted) {
          map.set(String(p.id), p);
        }
      }
      return map;
    };

    let mirrorProdById = buildMirrorProductIndex(mirror?.products || []);
    if (uniqueProductIds.some((pid) => !mirrorProdById.has(pid))) {
      // Bypass 2m RAM cache once if any SKU is missing from memory snapshot (e.g., recently saved on another node)
      const freshR2 = await readR2InventoryMirror(businessId, { bypassCache: true }).catch(() => null);
      if (freshR2?.products) {
        mirror = freshR2;
        mirrorProdById = buildMirrorProductIndex(freshR2.products);
      }
    }

    // Verify SKU ownership & stock availability against the Cloudflare R2 catalog mirror
    const conflicts: StockConflictDetail[] = [];
    const authProdMap = new Map<string, Record<string, any>>();
    const authoritativeProductsSnapshot: Record<string, any>[] = [];

    for (const pid of uniqueProductIds) {
      const prod = mirrorProdById.get(pid);
      const requestedQty = requiredQtyByProductId.get(pid) || 0;
      const lineTemplate = input.items.find((it) => it.productId === pid);

      if (!prod || prod.businessId !== businessId || prod.isDeleted) {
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

      authoritativeProductsSnapshot.push({ ...prod, isPendingCloudSync: false });
      authProdMap.set(pid, prod);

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

    let updatedCustomer: Customer | null = null;
    let customerDelta: CustomerCheckoutDelta | null = null;
    let createdLedgerEntry:
      | (CustomerCreditLedgerEntry & { businessId: string; customerId: string })
      | null = null;
    let loyaltyPointsEarned = 0;
    let customerPreviousPoints: number | undefined;
    let customerCurrentPoints: number | undefined;
    let newStoreCreditBalance: number | undefined;

    const eligibleEarnAmount = Math.max(0, payableAmount - loyaltyCurrencyAmount);
    if (customerId && input.loyaltySettings?.enabled && eligibleEarnAmount > 0) {
      const spendPerPt =
        input.loyaltySettings.spendPerPoint && input.loyaltySettings.spendPerPoint > 0
          ? input.loyaltySettings.spendPerPoint
          : 100;
      loyaltyPointsEarned = Math.floor(eligibleEarnAmount / spendPerPt);
    }

    if (needsCustomerRead) {
      if (!customerMeta?.exists || !customerMeta.data || customerMeta.data.businessId !== businessId) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_PAYLOAD',
          error: 'Assigned customer profile not found for loyalty or store credit redemption.',
        };
      }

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
    } else if (customerId) {
      // Cash/M-Pesa/card customer without credit or redemption: use zero-read FieldTransform increments
      customerDelta = {
        id: customerId,
        businessId,
        totalSpentDelta: payableAmount,
        visitCountDelta: 1,
        loyaltyPointsDelta: loyaltyPointsEarned,
        lastVisitAt: nowIso,
        updatedAt: nowIso,
      };
    }

    // Build authoritative line items & transaction document from R2 metadata
    const mappedItems: CartItem[] = input.items.map((item) => {
      const authProd = authProdMap.get(item.productId);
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
      customerId: updatedCustomer ? updatedCustomer.id : customerId ?? null,
      customerName: updatedCustomer ? updatedCustomer.name : input.customerName ?? null,
      customerPhone: updatedCustomer ? updatedCustomer.phone : input.customerPhone ?? null,
      ...(customerId ? { loyaltyPointsEarned } : {}),
      ...(customerId && loyaltyPointsRedeemed > 0 ? { loyaltyPointsRedeemed } : {}),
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

    const writes: CloudBatchWriteItem[] = [
      {
        collection: 'transactions',
        docId: txId,
        data: newTx,
        precondition: { exists: false },
      },
    ];

    // Atomic FieldTransform increment stock deductions (zero product pre-reads & zero hot-doc write contention)
    const fallbackUpdatedProducts: Record<string, any>[] = [];
    for (const [pid, qtyToDeduct] of requiredQtyByProductId.entries()) {
      const prod = authProdMap.get(pid)!;
      const prevStock = Number(prod.stockByLocation?.[locationId] ?? 0);
      const nextStock = Math.max(0, roundQty(prevStock - qtyToDeduct));
      const { searchTokens: _omitTokens, searchPrefixes: _omitPrefixes, ...prodWithoutSearchArrays } = prod;
      fallbackUpdatedProducts.push({
        ...prodWithoutSearchArrays,
        stockByLocation: {
          ...(prod.stockByLocation || {}),
          [locationId]: nextStock,
        },
        updatedAt: nowIso,
        isPendingCloudSync: false,
      });

      writes.push({
        collection: 'products',
        docId: pid,
        data: {
          updatedAt: nowIso,
          isPendingCloudSync: false,
        },
        updateMask: ['updatedAt', 'isPendingCloudSync'],
        updateTransforms: [
          {
            fieldPath: `stockByLocation.${locationId}`,
            increment: -roundQty(qtyToDeduct),
          },
        ],
        precondition: { exists: true },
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
    } else if (customerDelta && customerId) {
      const customerTransforms: Array<{ fieldPath: string; increment: number }> = [
        { fieldPath: 'totalSpent', increment: payableAmount },
        { fieldPath: 'visitCount', increment: 1 },
      ];
      if (loyaltyPointsEarned > 0) {
        customerTransforms.push({ fieldPath: 'loyaltyPoints', increment: loyaltyPointsEarned });
      }
      writes.push({
        collection: 'customers',
        docId: customerId,
        data: {
          lastVisitAt: nowIso,
          updatedAt: nowIso,
        },
        updateMask: ['lastVisitAt', 'updatedAt'],
        updateTransforms: customerTransforms,
        precondition: { exists: true },
      });
    }

    if (nextC2BReceipt && c2bDocId && c2bMeta?.exists) {
      writes.push({
        collection: 'daraja_c2b_receipts',
        docId: c2bDocId,
        data: nextC2BReceipt,
        precondition: c2bMeta.updateTime ? { updateTime: c2bMeta.updateTime } : { exists: true },
      });
    }

    const commitRes = await commitCloudBatch(writes, bearer);
    if (commitRes.ok) {
      // Serialized relative R2 stock patch so concurrent checkouts stay accurate in RAM & R2
      const r2PatchedProducts = await applyR2StockDeductions(
        businessId,
        locationId,
        requiredQtyByProductId,
        nowIso
      ).catch(() => []);
      const updatedProducts =
        r2PatchedProducts.length > 0 ? r2PatchedProducts : fallbackUpdatedProducts;

      // Buffer daily BI rollup delta in RAM + R2 instead of hot-doc writes on every receipt
      const fin = computeSaleFinancialsForRollup(newTx, authProdMap);
      const rollupDelta = await recordRollupDelta(
        {
          id: rollupDocId,
          businessId,
          locationId,
          locationName: String(input.locationName || 'Main Branch'),
          dateKey,
          updatedAt: nowIso,
          grossSales: fin.grossSales,
          refundsTotal: 0,
          discountsTotal: fin.discountsTotal,
          netSales: fin.netSales,
          taxTotal: fin.taxTotal,
          cogsTotal: fin.cogsTotal,
          grossProfit: fin.grossProfit,
          operatingExpenses: 0,
          transactionCount: 1,
          unitsSold: fin.unitsSold,
          mpesaTotal: fin.mpesa,
          cashTotal: fin.cash,
          cardTotal: fin.card,
          storeCreditTotal: fin.storeCredit,
          loyaltyPointsTotal: fin.loyaltyPoints,
          uncostedRevenue: fin.uncostedRevenue,
        },
        { fallbackBearerToken: bearer }
      ).catch(() => null);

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
        customerDelta,
        createdLedgerEntry,
        updatedRollup: null,
        rollupDelta,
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

    if (commitRes.conflict) {
      // Lazy fallback read of transactions/{txId} ONLY when commit reports ALREADY_EXISTS / precondition failure
      const existingTxMeta = await getCloudDocWithMeta('transactions', txId, bearer).catch(() => null);
      if (existingTxMeta?.exists && existingTxMeta.data) {
        if (existingTxMeta.data.businessId === businessId) {
          return {
            ok: true,
            status: 200,
            idempotentReplay: true,
            transaction: existingTxMeta.data as Transaction,
            updatedProducts: authoritativeProductsSnapshot,
            updatedCustomer:
              customerMeta?.exists && customerMeta.data?.businessId === businessId
                ? (customerMeta.data as Customer)
                : null,
            updatedRollup: null,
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

      if (attempt < MAX_CONCURRENCY_RETRIES - 1) {
        await new Promise((r) => setTimeout(r, 35 + Math.floor(Math.random() * 55)));
        continue;
      }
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
