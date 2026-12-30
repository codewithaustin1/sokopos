import { resolveApiUrl } from './apiConfig';
import { resolvePosCallerBearerToken } from './posServerApi';
import type {
  BusinessLowStockDigestSettings,
  GoodsReceivedNote,
  LowStockDigestDispatch,
  LowStockDigestSnapshot,
  Product,
  PurchaseOrder,
  ShiftSummaryDispatch,
  ShiftSummarySnapshot,
  StocktakeAudit,
  Supplier,
} from '../types';

export interface ReceiveGrnApiPayload {
  businessId: string;
  locationId: string;
  locationName?: string;
  purchaseOrderId: string;
  grnId: string;
  grnNumber: string;
  supplierInvoiceRef?: string;
  notes?: string;
  receivedById: string;
  receivedByName: string;
  allowOverReceive?: boolean;
  items: Array<{
    productId: string;
    receivedQty: number;
    unitCost: number;
  }>;
}

export interface ReceiveGrnApiResult {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  idempotentReplay?: boolean;
  grn?: GoodsReceivedNote;
  updatedPurchaseOrder?: PurchaseOrder;
  updatedProducts?: Product[];
  updatedSupplier?: Supplier | null;
}

export async function receiveGrnOnServer(
  payload: ReceiveGrnApiPayload
): Promise<ReceiveGrnApiResult> {
  const token = await resolvePosCallerBearerToken();
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'Authentication session required to receive goods.',
    };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/ops/receive-grn'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success) {
      return {
        ok: true,
        idempotentReplay: Boolean(data.idempotentReplay),
        grn: data.grn as GoodsReceivedNote,
        updatedPurchaseOrder: data.updatedPurchaseOrder as PurchaseOrder,
        updatedProducts: Array.isArray(data.updatedProducts) ? (data.updatedProducts as Product[]) : [],
        updatedSupplier: (data.updatedSupplier as Supplier) || null,
      };
    }
    return {
      ok: false,
      status: resp.status,
      code: String(data?.code || 'GRN_RECEIVE_FAILED'),
      error: String(data?.error || `Server returned HTTP ${resp.status}`),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_UNREACHABLE',
      error: err?.message || 'Unable to reach receiving server.',
    };
  }
}

export interface ReviewStocktakeApiPayload {
  businessId: string;
  auditId: string;
  action: 'approve' | 'reject';
  reviewerId: string;
  reviewerName: string;
  reviewNotes?: string;
}

export interface ReviewStocktakeApiResult {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  idempotentReplay?: boolean;
  updatedAudit?: StocktakeAudit;
  updatedProducts?: Product[];
}

export async function reviewStocktakeAuditOnServer(
  payload: ReviewStocktakeApiPayload
): Promise<ReviewStocktakeApiResult> {
  const token = await resolvePosCallerBearerToken();
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      error: 'Authentication session required to review stocktake audits.',
    };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/ops/approve-stocktake'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success) {
      return {
        ok: true,
        idempotentReplay: Boolean(data.idempotentReplay),
        updatedAudit: data.updatedAudit as StocktakeAudit,
        updatedProducts: Array.isArray(data.updatedProducts) ? (data.updatedProducts as Product[]) : [],
      };
    }
    return {
      ok: false,
      status: resp.status,
      code: String(data?.code || 'STOCKTAKE_REVIEW_FAILED'),
      error: String(data?.error || `Server returned HTTP ${resp.status}`),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_UNREACHABLE',
      error: err?.message || 'Unable to reach stocktake review server.',
    };
  }
}

export interface SendShiftSummaryApiPayload {
  businessId: string;
  locationId: string;
  locationName: string;
  dispatchId?: string;
  dispatchType: 'shift_close' | 'daily_eod';
  dateKey: string;
  shiftId?: string;
  shiftNumber?: string;
  recipients?: string[];
  currency: string;
  snapshot: ShiftSummarySnapshot;
  dispatchedByName?: string;
}

export interface SendShiftSummaryApiResult {
  ok: boolean;
  status?: number;
  dispatch?: ShiftSummaryDispatch;
  whatsappText?: string;
  error?: string;
}

export async function sendShiftSummaryEmailOnServer(
  payload: SendShiftSummaryApiPayload
): Promise<SendShiftSummaryApiResult> {
  const token = await resolvePosCallerBearerToken();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication session required to send shift summaries.',
    };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/ops/send-shift-summary'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data: any = await resp.json().catch(() => ({}));
    return {
      ok: Boolean(resp.ok && data?.success),
      status: resp.status,
      dispatch: data?.dispatch as ShiftSummaryDispatch | undefined,
      whatsappText: typeof data?.whatsappText === 'string' ? data.whatsappText : undefined,
      ...(data?.error ? { error: String(data.error) } : {}),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      error: err?.message || 'Unable to reach shift summary email server.',
    };
  }
}

export async function fetchShiftSummaryHistoryFromServer(
  businessId: string
): Promise<ShiftSummaryDispatch[]> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !businessId || businessId === 'biz-demo') return [];
  try {
    const resp = await fetch(
      resolveApiUrl(`/api/ops/shift-summary-history?businessId=${encodeURIComponent(businessId)}`),
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success && Array.isArray(data.dispatches)) {
      return data.dispatches as ShiftSummaryDispatch[];
    }
    return [];
  } catch {
    return [];
  }
}

export interface LowStockDigestApiPayload {
  businessId: string;
  dryRun?: boolean;
  recipients?: string[];
  dispatchedByName?: string;
  settingsOverride?: Partial<BusinessLowStockDigestSettings>;
}

export interface LowStockDigestApiResult {
  ok: boolean;
  status: number;
  dryRun?: boolean;
  dataSource?: 'r2_mirror' | 'firestore';
  snapshot?: LowStockDigestSnapshot;
  dispatch?: LowStockDigestDispatch;
  error?: string;
}

export async function sendLowStockDigestOnServer(
  payload: LowStockDigestApiPayload
): Promise<LowStockDigestApiResult> {
  const token = await resolvePosCallerBearerToken();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication session required to run low-stock digest.',
    };
  }

  try {
    const resp = await fetch(resolveApiUrl('/api/ops/low-stock-digest/send'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data: any = await resp.json().catch(() => ({}));
    return {
      ok: Boolean(resp.ok && data?.success),
      status: resp.status,
      dryRun: Boolean(data?.dryRun),
      dataSource: data?.dataSource,
      snapshot: data?.snapshot as LowStockDigestSnapshot | undefined,
      dispatch: data?.dispatch as LowStockDigestDispatch | undefined,
      ...(data?.error ? { error: String(data.error) } : {}),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      error: err?.message || 'Unable to reach low-stock digest email server.',
    };
  }
}

export async function fetchLowStockDigestHistoryFromServer(
  businessId: string
): Promise<LowStockDigestDispatch[]> {
  const token = await resolvePosCallerBearerToken();
  if (!token || !businessId || businessId === 'biz-demo') return [];
  try {
    const resp = await fetch(
      resolveApiUrl(`/api/ops/low-stock-digest/history?businessId=${encodeURIComponent(businessId)}`),
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success && Array.isArray(data.dispatches)) {
      return data.dispatches as LowStockDigestDispatch[];
    }
    return [];
  } catch {
    return [];
  }
}

export async function notifyLowStockDigestSettingsUpdated(businessId: string): Promise<void> {
  if (!businessId || businessId === 'biz-demo') return;
  const token = await resolvePosCallerBearerToken();
  if (!token) return;
  await fetch(resolveApiUrl('/api/ops/low-stock-digest/invalidate-cache'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ businessId }),
  }).catch(() => {});
}
