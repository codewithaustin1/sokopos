import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';
import { getStaffTerminalToken } from './pinSecurityService';
import type {
  CartItem,
  Customer,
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
  mode?: 'exact_code' | 'tokenized_index' | 'browse_index' | 'fallback_scan';
  error?: string;
  networkError?: boolean;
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
  idempotentReplay?: boolean;
  transaction?: Transaction;
  updatedProducts?: Product[];
  updatedCustomer?: Customer | null;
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
    if (!resp.ok || !data?.success) {
      return {
        ok: false,
        products: [],
        nextCursor: null,
        hasMore: false,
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

    return {
      ok: false,
      status: resp.status,
      code: String(data?.code || 'COMMIT_FAILED'),
      error: String(data?.error || `Checkout commit failed (HTTP ${resp.status}).`),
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
