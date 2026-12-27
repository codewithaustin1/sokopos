import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';
import { markFirestoreQuotaExceeded } from './firestoreService';
import { getStaffTerminalToken } from './pinSecurityService';
import type {
  Business,
  CartItem,
  Cashier,
  Category,
  Customer,
  CustomerCreditLedgerEntry,
  GoodsReceivedNote,
  Location,
  PaymentMethod,
  Product,
  PurchaseOrder,
  ShiftSummaryDispatch,
  StocktakeAudit,
  Supplier,
  TaxBreakdownEntry,
  Transaction,
} from '../types';
import type { AnalyticsDailyRollup } from '../types/reporting';

export interface ServerProductSearchRequest {
  businessId: string;
  query?: string;
  category?: string;
  locationId?: string;
  inStockOnly?: boolean;
  codeOnly?: boolean;
  pageSize?: number;
  cursor?: string | null;
  signal?: AbortSignal;
}

export interface ServerProductSearchResponse {
  ok: boolean;
  products: Product[];
  nextCursor: string | null;
  hasMore: boolean;
  backfilledCount?: number;
  mode?: 'exact_code' | 'tokenized_index' | 'browse_index' | 'fallback_scan' | 'r2_mirror';
  source?: 'firestore' | 'r2_mirror';
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  mirrorUpdatedAt?: string | null;
  error?: string;
  networkError?: boolean;
}

export interface ServerCustomerSearchRequest {
  businessId: string;
  query: string;
  limit?: number;
  signal?: AbortSignal;
}

export interface ServerCustomerSearchResponse {
  ok: boolean;
  customers: Customer[];
  hasMore: boolean;
  source?: 'firestore';
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  error?: string;
  networkError?: boolean;
}

export interface R2MirrorSyncRequest {
  businessId: string;
  products: Product[];
  deletedIds?: string[];
  categories?: Category[];
  locations?: Location[];
  cashiers?: Cashier[];
  replaceCatalog?: boolean;
  bumpStamp?: boolean;
  source?: 'catalog_mutation' | 'csv_import' | 'periodic_sync';
}

export interface R2MirrorFetchResponse {
  ok: boolean;
  found: boolean;
  updatedAt: string | null;
  productCount: number;
  products: Product[];
  categories: Category[];
  locations: Location[];
  cashiers?: Cashier[];
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  error?: string;
}

export interface SaleStockConflict {
  productId: string;
  productName: string;
  sku: string;
  requestedQty: number;
  availableStock: number;
  reason: 'missing_or_deleted' | 'out_of_stock' | 'insufficient_stock';
}

export interface AtomicSaleCommitRequest {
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

export interface BufferedRollupDelta {
  id: string;
  businessId: string;
  locationId: string;
  locationName: string;
  dateKey: string;
  updatedAt: string;
  grossSales: number;
  refundsTotal: number;
  discountsTotal: number;
  netSales: number;
  taxTotal: number;
  cogsTotal: number;
  grossProfit: number;
  operatingExpenses: number;
  transactionCount: number;
  unitsSold: number;
  mpesaTotal: number;
  cashTotal: number;
  cardTotal: number;
  storeCreditTotal: number;
  loyaltyPointsTotal: number;
  uncostedRevenue: number;
}

export interface AtomicSaleCommitResponse {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  idempotentReplay?: boolean;
  transaction?: Transaction;
  updatedProducts?: Product[];
  updatedCustomer?: Customer | null;
  customerDelta?: CustomerCheckoutDelta | null;
  createdLedgerEntry?: CustomerCreditLedgerEntry | null;
  updatedRollup?: Record<string, any> | null;
  rollupDelta?: BufferedRollupDelta | null;
  updatedC2BReceipt?: Record<string, any> | null;
  conflicts?: SaleStockConflict[];
  networkError?: boolean;
}

export async function resolvePosCallerBearerToken(): Promise<string | null> {
  try {
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      if (idToken) return idToken;
    }
  } catch {
    // Fallback to staff terminal token
  }
  return getStaffTerminalToken() || null;
}

export async function searchProductsOnServer(
  params: ServerProductSearchRequest
): Promise<ServerProductSearchResponse> {
  const token = await resolvePosCallerBearerToken();
  if (!token) {
    return {
      ok: false,
      products: [],
      nextCursor: null,
      hasMore: false,
      error: 'Authentication session required for cloud search.',
    };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/products/search'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        businessId: params.businessId,
        query: params.query || '',
        category: params.category || '',
        locationId: params.locationId || '',
        inStockOnly: Boolean(params.inStockOnly),
        codeOnly: Boolean(params.codeOnly),
        pageSize: params.pageSize ?? 25,
        cursor: params.cursor ?? null,
      }),
      signal: params.signal,
    });

    const data: any = await resp.json().catch(() => ({}));
    const retryAfterSec =
      typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
        ? data.retryAfterSeconds
        : undefined;
    const isQuotaExceeded =
      resp.status === 429 ||
      data?.code === 'FIRESTORE_QUOTA_EXCEEDED' ||
      Boolean(data?.quotaExhausted);

    if (isQuotaExceeded) {
      markFirestoreQuotaExceeded(retryAfterSec ? retryAfterSec * 1000 : undefined);
    }

    if (!resp.ok || !data?.success) {
      return {
        ok: false,
        products: [],
        nextCursor: null,
        hasMore: false,
        quotaExhausted: isQuotaExceeded,
        retryAfterSeconds: retryAfterSec,
        error: data?.error || `Server search returned HTTP ${resp.status}`,
      };
    }

    return {
      ok: true,
      products: Array.isArray(data.products) ? (data.products as Product[]) : [],
      nextCursor: typeof data.nextCursor === 'string' ? data.nextCursor : null,
      hasMore: Boolean(data.hasMore),
      backfilledCount: Number(data.backfilledCount || 0),
      mode: data.mode,
      source: data.source || (data.mode === 'r2_mirror' ? 'r2_mirror' : 'firestore'),
      quotaExhausted: Boolean(data.quotaExhausted),
      retryAfterSeconds: retryAfterSec,
      mirrorUpdatedAt: typeof data.mirrorUpdatedAt === 'string' ? data.mirrorUpdatedAt : null,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, products: [], nextCursor: null, hasMore: false, error: 'aborted' };
    }
    return {
      ok: false,
      products: [],
      nextCursor: null,
      hasMore: false,
      error: err?.message || 'Network error while querying server product index.',
      networkError: true,
    };
  }
}

export async function searchCustomersOnServer(
  params: ServerCustomerSearchRequest
): Promise<ServerCustomerSearchResponse> {
  const cleanQuery = String(params.query || '').trim();
  if (!params.businessId || cleanQuery.length < 2) {
    return { ok: true, customers: [], hasMore: false, source: 'firestore' };
  }

  const token = await resolvePosCallerBearerToken();
  if (!token) {
    return {
      ok: false,
      customers: [],
      hasMore: false,
      error: 'Authentication session required for cloud customer search.',
    };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/customers/search'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        businessId: params.businessId,
        query: cleanQuery,
        limit: params.limit ?? 25,
      }),
      signal: params.signal,
    });

    const data: any = await resp.json().catch(() => ({}));
    const retryAfterSec =
      typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
        ? data.retryAfterSeconds
        : undefined;
    const isQuotaExceeded =
      resp.status === 429 ||
      data?.code === 'FIRESTORE_QUOTA_EXCEEDED' ||
      Boolean(data?.quotaExhausted);

    if (isQuotaExceeded) {
      markFirestoreQuotaExceeded(retryAfterSec ? retryAfterSec * 1000 : undefined);
    }

    if (!resp.ok || !data?.success) {
      return {
        ok: false,
        customers: [],
        hasMore: false,
        quotaExhausted: isQuotaExceeded,
        retryAfterSeconds: retryAfterSec,
        error: data?.error || `Server customer search returned HTTP ${resp.status}`,
      };
    }

    return {
      ok: true,
      customers: Array.isArray(data.customers) ? (data.customers as Customer[]) : [],
      hasMore: Boolean(data.hasMore),
      source: 'firestore',
      quotaExhausted: Boolean(data.quotaExhausted),
      retryAfterSeconds: retryAfterSec,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { ok: false, customers: [], hasMore: false, error: 'aborted' };
    }
    return {
      ok: false,
      customers: [],
      hasMore: false,
      error: err?.message || 'Network error while querying cloud customer directory.',
      networkError: true,
    };
  }
}

export async function syncR2InventoryMirrorOnServer(
  params: R2MirrorSyncRequest
): Promise<{ ok: boolean; productCount?: number; updatedAt?: string; error?: string }> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !params.businessId) {
    return { ok: false, error: 'Missing session or businessId' };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/products/mirror/sync'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        businessId: params.businessId,
        products: params.products,
        ...(params.deletedIds?.length ? { deletedIds: params.deletedIds } : {}),
        ...(params.categories?.length ? { categories: params.categories } : {}),
        ...(params.locations?.length ? { locations: params.locations } : {}),
        ...(params.cashiers?.length ? { cashiers: params.cashiers } : {}),
        ...(params.bumpStamp ? { bumpStamp: true } : {}),
        replaceCatalog: Boolean(params.replaceCatalog),
        source: params.source || 'periodic_sync',
      }),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return { ok: false, error: data?.error || `HTTP ${resp.status}` };
    }
    return {
      ok: true,
      productCount: Number(data.productCount || 0),
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'R2 mirror sync network error' };
  }
}

export async function fetchR2InventoryMirrorFromServer(
  businessId: string
): Promise<R2MirrorFetchResponse> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !businessId) {
    return {
      ok: false,
      found: false,
      updatedAt: null,
      productCount: 0,
      products: [],
      categories: [],
      locations: [],
      cashiers: [],
      error: 'Authentication required to fetch R2 mirror.',
    };
  }

  try {
    const resp = await fetch(
      resolveApiUrl(`/api/products/mirror?businessId=${encodeURIComponent(businessId)}`),
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const data: any = await resp.json().catch(() => ({}));
    const retryAfterSec =
      typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
        ? data.retryAfterSeconds
        : undefined;
    if (data?.quotaExhausted) {
      markFirestoreQuotaExceeded(retryAfterSec ? retryAfterSec * 1000 : undefined);
    }
    if (!resp.ok || !data?.success) {
      return {
        ok: false,
        found: false,
        updatedAt: null,
        productCount: 0,
        products: [],
        categories: [],
        locations: [],
        cashiers: [],
        error: data?.error || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      found: Boolean(data.found),
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
      productCount: Number(data.productCount || 0),
      products: Array.isArray(data.products) ? (data.products as Product[]) : [],
      categories: Array.isArray(data.categories) ? (data.categories as Category[]) : [],
      locations: Array.isArray(data.locations) ? (data.locations as Location[]) : [],
      cashiers: Array.isArray(data.cashiers) ? (data.cashiers as Cashier[]) : [],
      quotaExhausted: Boolean(data.quotaExhausted),
      retryAfterSeconds: retryAfterSec,
    };
  } catch (err: any) {
    return {
      ok: false,
      found: false,
      updatedAt: null,
      productCount: 0,
      products: [],
      categories: [],
      locations: [],
      cashiers: [],
      error: err?.message || 'Network error reading R2 mirror.',
    };
  }
}

export async function commitAtomicSaleOnServer(
  payload: AtomicSaleCommitRequest
): Promise<AtomicSaleCommitResponse> {
  const token = await resolvePosCallerBearerToken();
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'No active owner or staff authentication session found.',
    };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/pos/commit-sale'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success && data?.transaction) {
      return {
        ok: true,
        idempotentReplay: Boolean(data.idempotentReplay),
        transaction: data.transaction as Transaction,
        updatedProducts: Array.isArray(data.updatedProducts) ? (data.updatedProducts as Product[]) : [],
        updatedCustomer: (data.updatedCustomer as Customer) || null,
        customerDelta: (data.customerDelta as CustomerCheckoutDelta) || null,
        createdLedgerEntry: (data.createdLedgerEntry as CustomerCreditLedgerEntry) || null,
        updatedRollup: data.updatedRollup || null,
        rollupDelta: (data.rollupDelta as BufferedRollupDelta) || null,
        updatedC2BReceipt: data.updatedC2BReceipt || null,
      };
    }

    const retryAfterSec =
      typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
        ? data.retryAfterSeconds
        : undefined;
    const isQuotaExhausted =
      resp.status === 429 || data?.code === 'FIRESTORE_QUOTA_EXCEEDED';

    if (isQuotaExhausted) {
      markFirestoreQuotaExceeded(retryAfterSec ? retryAfterSec * 1000 : undefined);
    }

    return {
      ok: false,
      status: resp.status,
      code: String(data?.code || (isQuotaExhausted ? 'FIRESTORE_QUOTA_EXCEEDED' : 'COMMIT_FAILED')),
      error: String(data?.error || `Checkout commit failed (HTTP ${resp.status}).`),
      quotaExhausted: isQuotaExhausted,
      retryAfterSeconds: retryAfterSec,
      conflicts: Array.isArray(data?.conflicts) ? (data.conflicts as SaleStockConflict[]) : undefined,
      updatedProducts: Array.isArray(data?.updatedProducts) ? (data.updatedProducts as Product[]) : undefined,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_UNREACHABLE',
      error: err?.message || 'Unable to reach checkout server.',
      networkError: true,
    };
  }
}

export async function fetchCustomerLedgerOnServer(
  businessId: string,
  customerId: string
): Promise<{
  ok: boolean;
  entries: CustomerCreditLedgerEntry[];
  error?: string;
}> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !businessId || !customerId) {
    return { ok: false, entries: [], error: 'Missing session or customer identifier.' };
  }

  try {
    const resp = await fetch(
      resolveApiUrl(
        `/api/customers/${encodeURIComponent(customerId)}/ledger?businessId=${encodeURIComponent(businessId)}`
      ),
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return {
        ok: false,
        entries: [],
        error: data?.error || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      entries: Array.isArray(data.entries) ? (data.entries as CustomerCreditLedgerEntry[]) : [],
    };
  } catch (err: any) {
    return {
      ok: false,
      entries: [],
      error: err?.message || 'Failed to load customer ledger.',
    };
  }
}

export interface TenantBootstrapResponse {
  success: boolean;
  status?: number;
  businessId?: string;
  business?: Business;
  locations?: Location[];
  products?: Product[];
  categories?: Category[];
  cashiers?: Cashier[];
  transactions?: Transaction[];
  productsMode?: 'r2_mirror' | 'firestore';
  mirrorUpdatedAt?: string | null;
  dirtyVersion?: number;
  lastChangeAt?: string | null;
  scopes?: Record<string, string>;
  error?: string;
}

export async function fetchTenantBootstrapFromServer(
  businessId: string,
  options?: { skipTransactions?: boolean }
): Promise<TenantBootstrapResponse> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !businessId) {
    return { success: false, error: 'Missing authentication or businessId.' };
  }

  try {
    const qs = new URLSearchParams({ businessId });
    if (options?.skipTransactions) qs.set('skipTransactions', '1');
    const resp = await fetch(resolveApiUrl(`/api/tenant/bootstrap?${qs.toString()}`), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        status: resp.status,
        error: data?.error || `Tenant bootstrap failed (HTTP ${resp.status}).`,
      };
    }
    return {
      success: true,
      businessId: data.businessId,
      business: data.business as Business | undefined,
      locations: Array.isArray(data.locations) ? (data.locations as Location[]) : [],
      products: Array.isArray(data.products) ? (data.products as Product[]) : [],
      categories: Array.isArray(data.categories) ? (data.categories as Category[]) : [],
      cashiers: Array.isArray(data.cashiers) ? (data.cashiers as Cashier[]) : [],
      transactions: Array.isArray(data.transactions) ? (data.transactions as Transaction[]) : [],
      productsMode: data.productsMode,
      mirrorUpdatedAt: typeof data.mirrorUpdatedAt === 'string' ? data.mirrorUpdatedAt : null,
      dirtyVersion:
        typeof data.dirtyVersion === 'number' && data.dirtyVersion > 0 ? data.dirtyVersion : undefined,
      lastChangeAt: typeof data.lastChangeAt === 'string' ? data.lastChangeAt : null,
      scopes: data.scopes && typeof data.scopes === 'object' ? data.scopes : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach tenant bootstrap server.',
    };
  }
}

export interface TenantSyncPullRequest {
  businessId: string;
  includeOps?: boolean;
  includeCustomers?: boolean;
  includeSuppliers?: boolean;
  txSince?: string | null;
  productSince?: string | null;
  mirrorUpdatedAt?: string | null;
  dirtyVersion?: number | null;
  lastChangeAt?: string | null;
  scopes?: string[];
}

export interface TenantSyncPullResponse {
  success: boolean;
  unchanged?: boolean;
  dirtyVersion?: number;
  lastChangeAt?: string | null;
  scopes?: Record<string, string>;
  businessId?: string;
  business?: Business;
  businessUnchanged?: boolean;
  locations?: Location[];
  locationsUnchanged?: boolean;
  categories?: Category[];
  cashiers?: Cashier[];
  cashiersUnchanged?: boolean;
  products?: Product[];
  deletedProductIds?: string[];
  productsUnchanged?: boolean;
  productsMode?: 'r2_mirror' | 'r2_delta' | 'firestore';
  mirrorUpdatedAt?: string | null;
  transactions?: Transaction[];
  transactionsUnchanged?: boolean;
  customers?: Customer[];
  suppliers?: Supplier[];
  purchaseOrders?: PurchaseOrder[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  stocktakeAudits?: StocktakeAudit[];
  shiftSummaryDispatches?: ShiftSummaryDispatch[];
  syncedAt?: string;
}

export async function fetchTenantSyncPullFromServer(
  params: TenantSyncPullRequest
): Promise<TenantSyncPullResponse> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !params.businessId) return { success: false };

  try {
    const qs = new URLSearchParams({ businessId: params.businessId });
    if (params.includeOps) qs.set('includeOps', '1');
    if (params.includeCustomers) qs.set('includeCustomers', '1');
    if (params.includeSuppliers) qs.set('includeSuppliers', '1');
    if (params.txSince) qs.set('txSince', params.txSince);
    if (params.productSince) qs.set('productSince', params.productSince);
    if (params.mirrorUpdatedAt) qs.set('mirrorUpdatedAt', params.mirrorUpdatedAt);
    if (params.lastChangeAt) qs.set('lastChangeAt', params.lastChangeAt);
    if (Array.isArray(params.scopes) && params.scopes.length > 0) {
      qs.set('scopes', params.scopes.join(','));
    }
    if (typeof params.dirtyVersion === 'number' && params.dirtyVersion > 0) {
      qs.set('dirtyVersion', String(Math.floor(params.dirtyVersion)));
    }

    const resp = await fetch(resolveApiUrl(`/api/tenant/sync-pull?${qs.toString()}`), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return { success: false };
    const data: any = await resp.json().catch(() => ({}));
    if (!data?.success) return { success: false };

    const resolvedDirtyVersion =
      typeof data.dirtyVersion === 'number' && data.dirtyVersion > 0 ? data.dirtyVersion : undefined;

    if (data.unchanged === true) {
      return {
        success: true,
        unchanged: true,
        businessId: data.businessId,
        dirtyVersion: resolvedDirtyVersion,
        lastChangeAt: typeof data.lastChangeAt === 'string' ? data.lastChangeAt : null,
        scopes: data.scopes && typeof data.scopes === 'object' ? data.scopes : undefined,
        syncedAt: typeof data.syncedAt === 'string' ? data.syncedAt : undefined,
      };
    }

    return {
      success: true,
      unchanged: false,
      dirtyVersion: resolvedDirtyVersion,
      lastChangeAt: typeof data.lastChangeAt === 'string' ? data.lastChangeAt : null,
      scopes: data.scopes && typeof data.scopes === 'object' ? data.scopes : undefined,
      businessId: data.businessId,
      business: data.business as Business | undefined,
      businessUnchanged: Boolean(data.businessUnchanged),
      locations: Array.isArray(data.locations) ? (data.locations as Location[]) : [],
      locationsUnchanged: Boolean(data.locationsUnchanged),
      categories: Array.isArray(data.categories) ? (data.categories as Category[]) : [],
      cashiers: Array.isArray(data.cashiers) ? (data.cashiers as Cashier[]) : [],
      cashiersUnchanged: Boolean(data.cashiersUnchanged),
      products: Array.isArray(data.products) ? (data.products as Product[]) : [],
      deletedProductIds: Array.isArray(data.deletedProductIds)
        ? data.deletedProductIds.map((id: unknown) => String(id))
        : [],
      productsUnchanged: Boolean(data.productsUnchanged),
      productsMode: data.productsMode,
      mirrorUpdatedAt: typeof data.mirrorUpdatedAt === 'string' ? data.mirrorUpdatedAt : null,
      transactions: Array.isArray(data.transactions) ? (data.transactions as Transaction[]) : [],
      transactionsUnchanged: Boolean(data.transactionsUnchanged),
      ...(Array.isArray(data.customers) ? { customers: data.customers as Customer[] } : {}),
      ...(Array.isArray(data.suppliers) ? { suppliers: data.suppliers as Supplier[] } : {}),
      ...(Array.isArray(data.purchaseOrders)
        ? { purchaseOrders: data.purchaseOrders as PurchaseOrder[] }
        : {}),
      ...(Array.isArray(data.goodsReceivedNotes)
        ? { goodsReceivedNotes: data.goodsReceivedNotes as GoodsReceivedNote[] }
        : {}),
      ...(Array.isArray(data.stocktakeAudits)
        ? { stocktakeAudits: data.stocktakeAudits as StocktakeAudit[] }
        : {}),
      ...(Array.isArray(data.shiftSummaryDispatches)
        ? { shiftSummaryDispatches: data.shiftSummaryDispatches as ShiftSummaryDispatch[] }
        : {}),
      syncedAt: typeof data.syncedAt === 'string' ? data.syncedAt : undefined,
    };
  } catch {
    return { success: false };
  }
}

export async function fetchLiveBiRollupsOnServer(
  businessId: string,
  startDateKey: string
): Promise<{
  ok: boolean;
  rollups: AnalyticsDailyRollup[];
  flushedDocs?: number;
  error?: string;
}> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !businessId) {
    return { ok: false, rollups: [], error: 'Missing session or businessId.' };
  }

  try {
    const qs = new URLSearchParams({ businessId, startDateKey });
    const resp = await fetch(resolveApiUrl(`/api/analytics/rollups/live?${qs.toString()}`), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.ok) {
      return {
        ok: false,
        rollups: [],
        error: data?.error || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      rollups: Array.isArray(data.rollups) ? (data.rollups as AnalyticsDailyRollup[]) : [],
      flushedDocs: Number(data.flushedDocs || 0),
    };
  } catch (err: any) {
    return {
      ok: false,
      rollups: [],
      error: err?.message || 'Unable to load live BI rollups.',
    };
  }
}
