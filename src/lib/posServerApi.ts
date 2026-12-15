import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';
import { markFirestoreQuotaExceeded } from './firestoreService';
import { getStaffTerminalToken } from './pinSecurityService';
import type {
  CartItem,
  Category,
  Customer,
  CustomerCreditLedgerEntry,
  Location,
  PaymentMethod,
  Product,
  TaxBreakdownEntry,
  Transaction,
} from '../types';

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

export interface R2MirrorSyncRequest {
  businessId: string;
  products: Product[];
  deletedIds?: string[];
  categories?: Category[];
  locations?: Location[];
  replaceCatalog?: boolean;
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
  createdLedgerEntry?: CustomerCreditLedgerEntry | null;
  updatedRollup?: Record<string, any> | null;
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
        updatedRollup: data.updatedRollup || null,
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
