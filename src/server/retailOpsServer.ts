import {
  GoodsReceivedNote,
  GoodsReceivedNoteLineItem,
  PurchaseOrder,
  PurchaseOrderLineItem,
  StocktakeAudit,
  StocktakeLineItem,
} from '../types';
import { roundCurrency2 } from '../utils/etimsFiscalMapper';
import { getCachedBusinessStatus } from './businessStatusCache';
import {
  CloudBatchWriteItem,
  commitCloudBatch,
  getCloudDocWithMeta,
} from './cloudStateStore';
import { patchR2InventoryMirrorProducts } from './r2InventoryMirror';
import { bumpTenantDirtyStamp } from './tenantSyncStamp';

const VALID_DOC_ID_RE = /^[a-zA-Z0-9_.-]{1,128}$/;

function roundQty(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export interface ReceiveGrnLineInput {
  productId: string;
  receivedQty: number;
  unitCost: number;
}

export interface ReceiveGrnInput {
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
  items: ReceiveGrnLineInput[];
  fallbackBearerToken?: string;
}

export interface ReceiveGrnResult {
  ok: boolean;
  status: 200 | 400 | 403 | 404 | 409 | 500 | 503;
  idempotentReplay?: boolean;
  grn?: GoodsReceivedNote;
  updatedPurchaseOrder?: PurchaseOrder;
  updatedProducts?: Record<string, any>[];
  updatedSupplier?: Record<string, any> | null;
  code?: string;
  error?: string;
}

export function computeWeightedAverageUnitCost(params: {
  totalExistingStock: number;
  previousBuyingPrice: number;
  receivedQty: number;
  grnUnitCost: number;
}): number {
  const existingQty = Math.max(0, Number(params.totalExistingStock || 0));
  const prevCost = Math.max(0, Number(params.previousBuyingPrice || 0));
  const recvQty = Math.max(0, Number(params.receivedQty || 0));
  const unitCost = Math.max(0, Number(params.grnUnitCost || 0));

  if (recvQty <= 0) return roundCurrency2(prevCost);
  if (existingQty <= 0) return roundCurrency2(unitCost);
  const blended = (existingQty * prevCost + recvQty * unitCost) / (existingQty + recvQty);
  return roundCurrency2(blended);
}

export async function receiveGrnServer(input: ReceiveGrnInput): Promise<ReceiveGrnResult> {
  const businessId = String(input.businessId || '').trim();
  const locationId = String(input.locationId || '').trim();
  const purchaseOrderId = String(input.purchaseOrderId || '').trim();
  const grnId = String(input.grnId || '').trim();
  const grnNumber = String(input.grnNumber || '').trim();
  const bearer = input.fallbackBearerToken;

  if (
    !VALID_DOC_ID_RE.test(businessId) ||
    !VALID_DOC_ID_RE.test(locationId) ||
    !VALID_DOC_ID_RE.test(purchaseOrderId) ||
    !VALID_DOC_ID_RE.test(grnId) ||
    !grnNumber
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PAYLOAD',
      error: 'Valid businessId, locationId, purchaseOrderId, grnId, and grnNumber are required.',
    };
  }

  const cleanLines = (Array.isArray(input.items) ? input.items : [])
    .map((line) => ({
      productId: String(line?.productId || '').trim(),
      receivedQty: roundQty(Number(line?.receivedQty || 0)),
      unitCost: roundCurrency2(Math.max(0, Number(line?.unitCost ?? 0))),
    }))
    .filter((line) => VALID_DOC_ID_RE.test(line.productId) && line.receivedQty > 0);

  if (cleanLines.length === 0 || cleanLines.length > 200) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PAYLOAD',
      error: 'At least one valid line item with received quantity > 0 is required.',
    };
  }

  const MAX_RETRIES = 3;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const nowIso = new Date().toISOString();

    const [bizStatusRes, existingGrnMeta, poMeta] = await Promise.all([
      getCachedBusinessStatus(businessId, { fallbackBearerToken: bearer }),
      getCloudDocWithMeta('goods_received_notes', grnId, bearer),
      getCloudDocWithMeta('purchase_orders', purchaseOrderId, bearer),
    ]);

    if (!bizStatusRes.ok || !existingGrnMeta || !poMeta) {
      return {
        ok: false,
        status: 503,
        code: 'CLOUD_UNAVAILABLE',
        error: 'Cloud database temporarily unavailable. Please retry.',
      };
    }

    if (bizStatusRes.exists && bizStatusRes.status === 'suspended') {
      return {
        ok: false,
        status: 403,
        code: 'SUBSCRIPTION_SUSPENDED',
        error: 'Store access is suspended. Complete subscription payment before receiving stock.',
      };
    }

    if (existingGrnMeta.exists && existingGrnMeta.data) {
      if (existingGrnMeta.data.businessId === businessId) {
        return {
          ok: true,
          status: 200,
          idempotentReplay: true,
          grn: existingGrnMeta.data as GoodsReceivedNote,
          updatedPurchaseOrder: poMeta.exists ? (poMeta.data as PurchaseOrder) : undefined,
        };
      }
      return {
        ok: false,
        status: 409,
        code: 'GRN_ID_CONFLICT',
        error: 'GRN ID already claimed by another tenant.',
      };
    }

    if (!poMeta.exists || !poMeta.data || poMeta.data.businessId !== businessId) {
      return {
        ok: false,
        status: 404,
        code: 'PO_NOT_FOUND',
        error: 'Purchase order not found for this store.',
      };
    }

    const po = poMeta.data as PurchaseOrder;
    if (po.status === 'cancelled' || po.status === 'received') {
      return {
        ok: false,
        status: 409,
        code: 'PO_ALREADY_CLOSED',
        error: `Purchase order #${po.poNumber} is already ${po.status} and cannot receive additional stock.`,
      };
    }

    const poItemByProductId = new Map<string, PurchaseOrderLineItem>();
    for (const poLine of po.items || []) {
      poItemByProductId.set(poLine.productId, poLine);
    }

    for (const reqLine of cleanLines) {
      const poLine = poItemByProductId.get(reqLine.productId);
      if (!poLine) {
        return {
          ok: false,
          status: 400,
          code: 'LINE_NOT_IN_PO',
          error: `Product ${reqLine.productId} is not present on Purchase Order #${po.poNumber}.`,
        };
      }
      const remaining = roundQty(Math.max(0, Number(poLine.orderedQty || 0) - Number(poLine.receivedQty || 0)));
      if (!input.allowOverReceive && reqLine.receivedQty > remaining + 0.0001) {
        return {
          ok: false,
          status: 409,
          code: 'OVER_RECEIPT',
          error: `Cannot receive ${reqLine.receivedQty} of ${poLine.productName}; only ${remaining} remaining on PO #${po.poNumber}.`,
        };
      }
    }

    const uniqueProdIds = Array.from(new Set(cleanLines.map((l) => l.productId)));
    const [supplierMeta, ...productMetas] = await Promise.all([
      po.supplierId ? getCloudDocWithMeta('suppliers', po.supplierId, bearer) : Promise.resolve(null),
      ...uniqueProdIds.map((pid) => getCloudDocWithMeta('products', pid, bearer)),
    ]);

    const productMetaById = new Map<string, NonNullable<(typeof productMetas)[number]>>();
    for (let i = 0; i < uniqueProdIds.length; i += 1) {
      const m = productMetas[i];
      if (!m || !m.exists || !m.data || m.data.businessId !== businessId || m.data.isDeleted) {
        return {
          ok: false,
          status: 404,
          code: 'PRODUCT_NOT_FOUND',
          error: `Catalog product ${uniqueProdIds[i]} was not found or has been deleted.`,
        };
      }
      productMetaById.set(uniqueProdIds[i], m);
    }

    const grnItems: GoodsReceivedNoteLineItem[] = [];
    const updatedProducts: Record<string, any>[] = [];
    const writes: CloudBatchWriteItem[] = [];
    const receivedByProdId = new Map<string, { qty: number; unitCost: number }>();
    let totalReceivedQty = 0;
    let totalReceivedValue = 0;

    for (const reqLine of cleanLines) {
      const prodMeta = productMetaById.get(reqLine.productId)!;
      const prod = prodMeta.data!;
      const poLine = poItemByProductId.get(reqLine.productId)!;

      const stockMap = { ...(prod.stockByLocation || {}) };
      const previousBranchStock = Number(stockMap[locationId] ?? 0);
      const totalExistingStock: number = Object.values(stockMap).reduce<number>(
        (sum, val) => sum + Math.max(0, Number(val) || 0),
        0
      );
      const previousBuyingPrice = Number(prod.buyingPrice ?? 0);
      const newWeightedBuyingPrice = computeWeightedAverageUnitCost({
        totalExistingStock,
        previousBuyingPrice,
        receivedQty: reqLine.receivedQty,
        grnUnitCost: reqLine.unitCost,
      });
      const newBranchStock = roundQty(Math.max(0, previousBranchStock) + reqLine.receivedQty);
      const lineTotal = roundCurrency2(reqLine.receivedQty * reqLine.unitCost);

      stockMap[locationId] = newBranchStock;
      const { searchTokens: _omitTokens, searchPrefixes: _omitPrefixes, ...prodWithoutSearch } = prod;

      const updatedProd: Record<string, any> = {
        ...prodWithoutSearch,
        buyingPrice: newWeightedBuyingPrice,
        stockByLocation: stockMap,
        updatedAt: nowIso,
        isPendingCloudSync: false,
      };
      updatedProducts.push(updatedProd);
      writes.push({
        collection: 'products',
        docId: reqLine.productId,
        data: {
          buyingPrice: newWeightedBuyingPrice,
          stockByLocation: {
            [locationId]: newBranchStock,
          },
          updatedAt: nowIso,
          isPendingCloudSync: false,
        },
        updateMask: [
          'buyingPrice',
          `stockByLocation.${locationId}`,
          'updatedAt',
          'isPendingCloudSync',
        ],
        precondition: prodMeta.updateTime ? { updateTime: prodMeta.updateTime } : { exists: true },
      });

      grnItems.push({
        productId: reqLine.productId,
        productName: String(prod.name || poLine.productName || 'Item'),
        sku: String(prod.sku || poLine.sku || ''),
        barcode: String(prod.barcode || poLine.barcode || ''),
        receivedQty: reqLine.receivedQty,
        unitCost: reqLine.unitCost,
        previousStock: roundQty(previousBranchStock),
        newStock: newBranchStock,
        previousBuyingPrice: roundCurrency2(previousBuyingPrice),
        newWeightedBuyingPrice,
        lineTotal,
      });

      receivedByProdId.set(reqLine.productId, { qty: reqLine.receivedQty, unitCost: reqLine.unitCost });
      totalReceivedQty = roundQty(totalReceivedQty + reqLine.receivedQty);
      totalReceivedValue = roundCurrency2(totalReceivedValue + lineTotal);
    }

    const updatedPoItems: PurchaseOrderLineItem[] = (po.items || []).map((line) => {
      const rec = receivedByProdId.get(line.productId);
      if (!rec) return line;
      const nextReceived = roundQty(Number(line.receivedQty || 0) + rec.qty);
      return {
        ...line,
        receivedQty: nextReceived,
        unitCost: rec.unitCost,
        lineTotal: roundCurrency2(Number(line.orderedQty || 0) * rec.unitCost),
      };
    });

    const allCompleted = updatedPoItems.every(
      (line) => Number(line.receivedQty || 0) >= Number(line.orderedQty || 0) - 0.0001
    );
    const updatedPoSubtotal = roundCurrency2(
      updatedPoItems.reduce((sum, l) => sum + Number(l.lineTotal || 0), 0)
    );
    const updatedPoTax = roundCurrency2(
      updatedPoItems.reduce((sum, l) => sum + Number(l.lineTotal || 0) * Number(l.taxRate || 0), 0)
    );
    const updatedPo: PurchaseOrder = {
      ...po,
      status: allCompleted ? 'received' : 'partially_received',
      items: updatedPoItems,
      subtotal: updatedPoSubtotal,
      taxTotal: updatedPoTax,
      totalAmount: roundCurrency2(updatedPoSubtotal + updatedPoTax),
      grnIds: Array.from(new Set([...(po.grnIds || []), grnId])),
      updatedAt: nowIso,
      isPendingCloudSync: false,
    };

    const newGrn: GoodsReceivedNote = {
      id: grnId,
      businessId,
      locationId,
      locationName: String(input.locationName || po.locationName || 'Main Branch'),
      grnNumber,
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      supplierId: po.supplierId,
      supplierName: po.supplierName,
      ...(input.supplierInvoiceRef ? { supplierInvoiceRef: String(input.supplierInvoiceRef).trim() } : {}),
      receivedAt: nowIso,
      receivedById: String(input.receivedById || ''),
      receivedByName: String(input.receivedByName || 'Staff'),
      ...(input.notes ? { notes: String(input.notes).trim() } : {}),
      items: grnItems,
      totalReceivedQty,
      totalReceivedValue,
      createdAt: nowIso,
    };

    writes.unshift(
      {
        collection: 'goods_received_notes',
        docId: grnId,
        data: newGrn,
        precondition: { exists: false },
      },
      {
        collection: 'purchase_orders',
        docId: po.id,
        data: updatedPo,
        precondition: poMeta.updateTime ? { updateTime: poMeta.updateTime } : { exists: true },
      }
    );

    let updatedSupplier: Record<string, any> | null = null;
    if (supplierMeta?.exists && supplierMeta.data && supplierMeta.data.businessId === businessId) {
      updatedSupplier = {
        ...supplierMeta.data,
        totalInvoiced: roundCurrency2(Number(supplierMeta.data.totalInvoiced || 0) + totalReceivedValue),
        ordersCount: Number(supplierMeta.data.ordersCount || 0) + 1,
        lastDeliveryDate: nowIso,
        updatedAt: nowIso,
        isPendingCloudSync: false,
      };
      writes.push({
        collection: 'suppliers',
        docId: po.supplierId,
        data: updatedSupplier,
        precondition: supplierMeta.updateTime ? { updateTime: supplierMeta.updateTime } : { exists: true },
      });
    }

    const syncLogId = `sync-grn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    writes.push({
      collection: 'sync_logs',
      docId: syncLogId,
      data: {
        id: syncLogId,
        businessId,
        timestamp: nowIso,
        locationId,
        locationName: newGrn.locationName,
        type: 'stock_adjustment',
        recordsAffected: grnItems.length,
        status: 'success',
        details: `GRN #${grnNumber} (${po.poNumber}): Received ${totalReceivedQty} units from ${po.supplierName} with weighted-average COGS update`,
      },
      precondition: { exists: false },
    });

    const commitRes = await commitCloudBatch(writes, bearer);
    if (commitRes.ok) {
      if (updatedProducts.length > 0) {
        void patchR2InventoryMirrorProducts(businessId, updatedProducts, 'catalog_mutation').catch(() => {});
      }
      void bumpTenantDirtyStamp({
        businessId,
        scopes: updatedProducts.length > 0 ? ['catalog', 'ops'] : ['ops'],
        reason: 'grn_receive',
      }).catch(() => {});
      return {
        ok: true,
        status: 200,
        grn: newGrn,
        updatedPurchaseOrder: updatedPo,
        updatedProducts,
        updatedSupplier,
      };
    }

    if (commitRes.conflict && attempt < MAX_RETRIES - 1) {
      await new Promise((r) => setTimeout(r, 40 + Math.floor(Math.random() * 50)));
      continue;
    }

    return {
      ok: false,
      status: commitRes.conflict ? 409 : 500,
      code: commitRes.conflict ? 'CONCURRENCY_CONFLICT' : 'COMMIT_FAILED',
      error: commitRes.error || 'Atomic GRN commit failed.',
    };
  }

  return {
    ok: false,
    status: 409,
    code: 'CONCURRENCY_CONFLICT',
    error: 'Concurrent inventory update detected. Please retry GRN submission.',
  };
}

export interface ReviewStocktakeInput {
  businessId: string;
  auditId: string;
  action: 'approve' | 'reject';
  reviewerId: string;
  reviewerName: string;
  reviewNotes?: string;
  fallbackBearerToken?: string;
}

export interface ReviewStocktakeResult {
  ok: boolean;
  status: 200 | 400 | 403 | 404 | 409 | 500 | 503;
  idempotentReplay?: boolean;
  updatedAudit?: StocktakeAudit;
  updatedProducts?: Record<string, any>[];
  code?: string;
  error?: string;
}

export async function reviewStocktakeAuditServer(
  input: ReviewStocktakeInput
): Promise<ReviewStocktakeResult> {
  const businessId = String(input.businessId || '').trim();
  const auditId = String(input.auditId || '').trim();
  const action = input.action === 'reject' ? 'reject' : 'approve';
  const bearer = input.fallbackBearerToken;

  if (!VALID_DOC_ID_RE.test(businessId) || !VALID_DOC_ID_RE.test(auditId)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PAYLOAD',
      error: 'Valid businessId and auditId are required.',
    };
  }

  const MAX_RETRIES = 3;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
    const nowIso = new Date().toISOString();
    const auditMeta = await getCloudDocWithMeta('stocktake_audits', auditId, bearer);
    if (!auditMeta) {
      return {
        ok: false,
        status: 503,
        code: 'CLOUD_UNAVAILABLE',
        error: 'Cloud database temporarily unavailable. Please retry.',
      };
    }

    if (!auditMeta.exists || !auditMeta.data || auditMeta.data.businessId !== businessId) {
      return {
        ok: false,
        status: 404,
        code: 'AUDIT_NOT_FOUND',
        error: 'Stocktake audit not found for this business.',
      };
    }

    const audit = auditMeta.data as StocktakeAudit;
    if (audit.status === 'approved' && action === 'approve') {
      return {
        ok: true,
        status: 200,
        idempotentReplay: true,
        updatedAudit: audit,
        updatedProducts: [],
      };
    }
    if (audit.status === 'approved' || audit.status === 'cancelled') {
      return {
        ok: false,
        status: 409,
        code: 'AUDIT_IMMUTABLE',
        error: `Audit #${audit.auditNumber} is already ${audit.status}.`,
      };
    }

    if (action === 'reject') {
      const rejectedAudit: StocktakeAudit = {
        ...audit,
        status: 'rejected',
        reviewedById: String(input.reviewerId || ''),
        reviewedByName: String(input.reviewerName || 'Manager'),
        reviewedAt: nowIso,
        reviewNotes: input.reviewNotes ? String(input.reviewNotes).trim() : audit.reviewNotes,
        updatedAt: nowIso,
      };
      const commitRes = await commitCloudBatch(
        [
          {
            collection: 'stocktake_audits',
            docId: auditId,
            data: rejectedAudit,
            precondition: auditMeta.updateTime ? { updateTime: auditMeta.updateTime } : { exists: true },
          },
        ],
        bearer
      );
      if (commitRes.ok) {
        void bumpTenantDirtyStamp({
          businessId,
          scopes: ['ops'],
          reason: 'stocktake_reject',
        }).catch(() => {});
        return {
          ok: true,
          status: 200,
          updatedAudit: rejectedAudit,
          updatedProducts: [],
        };
      }
      if (commitRes.conflict && attempt < MAX_RETRIES - 1) continue;
      return {
        ok: false,
        status: commitRes.conflict ? 409 : 500,
        code: commitRes.conflict ? 'CONCURRENCY_CONFLICT' : 'COMMIT_FAILED',
        error: commitRes.error || 'Could not reject stocktake audit.',
      };
    }

    const countedLines = (audit.items || []).filter(
      (it) => it.countedQty !== null && it.countedQty !== undefined && Number.isFinite(Number(it.countedQty))
    );
    if (countedLines.length === 0) {
      return {
        ok: false,
        status: 400,
        code: 'NO_COUNTED_ITEMS',
        error: 'At least one item must be counted before approving this stocktake audit.',
      };
    }

    const prodIds = countedLines.map((it) => it.productId);
    const productMetas = await Promise.all(
      prodIds.map((pid) => getCloudDocWithMeta('products', pid, bearer))
    );

    const prodMetaMap = new Map<string, NonNullable<(typeof productMetas)[number]>>();
    for (let i = 0; i < prodIds.length; i += 1) {
      const m = productMetas[i];
      if (m && m.exists && m.data && m.data.businessId === businessId && !m.data.isDeleted) {
        prodMetaMap.set(prodIds[i], m);
      }
    }

    const writes: CloudBatchWriteItem[] = [];
    const updatedProducts: Record<string, any>[] = [];
    let totalVarianceUnits = 0;
    let totalVarianceValue = 0;

    const updatedItems: StocktakeLineItem[] = (audit.items || []).map((line) => {
      if (line.countedQty === null || line.countedQty === undefined) {
        return line;
      }
      const counted = Math.max(0, roundQty(Number(line.countedQty)));
      const meta = prodMetaMap.get(line.productId);
      const liveProd = meta?.data;
      const liveStock = liveProd
        ? Number(liveProd.stockByLocation?.[audit.locationId] ?? 0)
        : Number(line.expectedQtyAtSubmit ?? 0);
      const unitCost = liveProd ? Number(liveProd.buyingPrice ?? line.buyingPrice ?? 0) : Number(line.buyingPrice ?? 0);
      const varianceQty = roundQty(counted - liveStock);
      const varianceValue = roundCurrency2(varianceQty * unitCost);

      totalVarianceUnits = roundQty(totalVarianceUnits + varianceQty);
      totalVarianceValue = roundCurrency2(totalVarianceValue + varianceValue);

      if (meta && liveProd && Math.abs(varianceQty) > 0.0001) {
        const { searchTokens: _omitTokens, searchPrefixes: _omitPrefixes, ...liveWithoutSearch } = liveProd;
        const updatedProd: Record<string, any> = {
          ...liveWithoutSearch,
          stockByLocation: {
            ...(liveProd.stockByLocation || {}),
            [audit.locationId]: counted,
          },
          updatedAt: nowIso,
          isPendingCloudSync: false,
        };
        updatedProducts.push(updatedProd);
        writes.push({
          collection: 'products',
          docId: line.productId,
          data: {
            stockByLocation: {
              [audit.locationId]: counted,
            },
            updatedAt: nowIso,
            isPendingCloudSync: false,
          },
          updateMask: [
            `stockByLocation.${audit.locationId}`,
            'updatedAt',
            'isPendingCloudSync',
          ],
          precondition: meta.updateTime ? { updateTime: meta.updateTime } : { exists: true },
        });
      }

      return {
        ...line,
        buyingPrice: roundCurrency2(unitCost),
        countedQty: counted,
        expectedQtyAtApproval: roundQty(liveStock),
        varianceQty,
        varianceValue,
      };
    });

    const approvedAudit: StocktakeAudit = {
      ...audit,
      status: 'approved',
      items: updatedItems,
      countedSkus: countedLines.length,
      totalVarianceUnits,
      totalVarianceValue,
      reviewedById: String(input.reviewerId || ''),
      reviewedByName: String(input.reviewerName || 'Manager'),
      reviewedAt: nowIso,
      ...(input.reviewNotes ? { reviewNotes: String(input.reviewNotes).trim() } : {}),
      updatedAt: nowIso,
    };

    writes.unshift({
      collection: 'stocktake_audits',
      docId: auditId,
      data: approvedAudit,
      precondition: auditMeta.updateTime ? { updateTime: auditMeta.updateTime } : { exists: true },
    });

    const syncLogId = `sync-st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    writes.push({
      collection: 'sync_logs',
      docId: syncLogId,
      data: {
        id: syncLogId,
        businessId,
        timestamp: nowIso,
        locationId: audit.locationId,
        locationName: audit.locationName,
        type: 'stock_adjustment',
        recordsAffected: updatedProducts.length,
        status: 'success',
        details: `Stocktake #${audit.auditNumber} approved by ${approvedAudit.reviewedByName}: ${updatedProducts.length} SKU stock levels updated (net variance ${totalVarianceUnits >= 0 ? '+' : ''}${totalVarianceUnits} units)`,
      },
      precondition: { exists: false },
    });

    const commitRes = await commitCloudBatch(writes, bearer);
    if (commitRes.ok) {
      if (updatedProducts.length > 0) {
        void patchR2InventoryMirrorProducts(businessId, updatedProducts, 'catalog_mutation').catch(() => {});
      }
      void bumpTenantDirtyStamp({
        businessId,
        scopes: updatedProducts.length > 0 ? ['catalog', 'ops'] : ['ops'],
        reason: 'stocktake_approve',
      }).catch(() => {});
      return {
        ok: true,
        status: 200,
        updatedAudit: approvedAudit,
        updatedProducts,
      };
    }

    if (commitRes.conflict && attempt < MAX_RETRIES - 1) {
      await new Promise((r) => setTimeout(r, 40 + Math.floor(Math.random() * 50)));
      continue;
    }

    return {
      ok: false,
      status: commitRes.conflict ? 409 : 500,
      code: commitRes.conflict ? 'CONCURRENCY_CONFLICT' : 'COMMIT_FAILED',
      error: commitRes.error || 'Atomic stocktake approval failed.',
    };
  }

  return {
    ok: false,
    status: 409,
    code: 'CONCURRENCY_CONFLICT',
    error: 'Concurrent stock update detected while approving audit. Please retry.',
  };
}
