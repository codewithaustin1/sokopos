import {
  buildProductSearchIndexFields,
  getBarcodeLookupCandidates,
  matchesProductSearchTokens,
  normalizeBarcodeValue,
  tokenizeSearchQuery,
} from '../utils/productSearchIndex';
import {
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';

export type InventoryMirrorSource =
  | 'catalog_mutation'
  | 'csv_import'
  | 'periodic_sync'
  | 'atomic_sale_patch'
  | 'server_firestore_warm';

export interface InventoryMirrorSnapshot {
  version: 1;
  businessId: string;
  updatedAt: string;
  source: InventoryMirrorSource;
  productCount: number;
  products: Record<string, any>[];
  categories?: Record<string, any>[];
  locations?: Record<string, any>[];
  cashiers?: Record<string, any>[];
  recentDeletedIds?: Array<{ id: string; deletedAt: string }>;
}

const MIRROR_MEMORY_TTL_MS = 2 * 60 * 1000;
const MAX_CACHED_TENANTS = 250;
const MAX_MIRROR_PRODUCTS_PER_TENANT = 25000;

const mirrorMemoryCache = new Map<
  string,
  { snapshot: InventoryMirrorSnapshot; cachedAtMs: number }
>();
const inFlightReads = new Map<string, Promise<InventoryMirrorSnapshot | null>>();
const writeChains = new Map<string, Promise<any>>();

export function buildInventoryMirrorObjectKey(businessId: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  return `${safeBizId}/inventory/catalog-mirror.json`;
}

function setMemoryCachedMirror(businessId: string, snapshot: InventoryMirrorSnapshot): void {
  if (mirrorMemoryCache.size >= MAX_CACHED_TENANTS && !mirrorMemoryCache.has(businessId)) {
    const oldestKey = mirrorMemoryCache.keys().next().value;
    if (oldestKey) mirrorMemoryCache.delete(oldestKey);
  }
  mirrorMemoryCache.set(businessId, {
    snapshot,
    cachedAtMs: Date.now(),
  });
}

function sanitizeMirrorProduct(
  raw: Record<string, any>,
  businessId: string
): Record<string, any> | null {
  const id = String(raw?.id || '').trim();
  if (!id || id.length > 160) return null;
  if (raw.businessId && String(raw.businessId).trim() !== businessId) return null;

  const isDeleted = Boolean(raw.isDeleted);
  const indexFields = buildProductSearchIndexFields({
    name: raw.name,
    sku: raw.sku,
    barcode: raw.barcode,
    category: raw.category,
    isDeleted,
  });

  const cleanStockByLocation: Record<string, number> = {};
  if (raw.stockByLocation && typeof raw.stockByLocation === 'object') {
    for (const [locId, val] of Object.entries(raw.stockByLocation)) {
      const cleanLocId = String(locId || '').trim();
      if (!cleanLocId || cleanLocId.length > 120) continue;
      const num = Number(val);
      cleanStockByLocation[cleanLocId] = Number.isFinite(num) ? num : 0;
    }
  }

  return {
    id,
    businessId,
    name: String(raw.name || '').slice(0, 240),
    sku: String(raw.sku || '').slice(0, 120),
    barcode: raw.barcode != null ? String(raw.barcode).slice(0, 120) : '',
    category: String(raw.category || 'All').slice(0, 120),
    supplierId: raw.supplierId ? String(raw.supplierId).slice(0, 120) : null,
    supplierName: raw.supplierName ? String(raw.supplierName).slice(0, 180) : null,
    buyingPrice: Number.isFinite(Number(raw.buyingPrice)) ? Number(raw.buyingPrice) : 0,
    sellingPrice: Number.isFinite(Number(raw.sellingPrice)) ? Number(raw.sellingPrice) : 0,
    stockByLocation: cleanStockByLocation,
    unit: raw.unit ? String(raw.unit).slice(0, 40) : 'piece',
    reorderPoint: Number.isFinite(Number(raw.reorderPoint)) ? Number(raw.reorderPoint) : 5,
    ...(typeof raw.trackExpiry === 'boolean' ? { trackExpiry: raw.trackExpiry } : {}),
    ...(Number.isFinite(Number(raw.defaultShelfLifeDays)) && Number(raw.defaultShelfLifeDays) > 0
      ? { defaultShelfLifeDays: Math.floor(Number(raw.defaultShelfLifeDays)) }
      : {}),
    ...(typeof raw.taxRate === 'number' && Number.isFinite(raw.taxRate)
      ? { taxRate: raw.taxRate }
      : {}),
    ...(raw.taxTypeCode ? { taxTypeCode: String(raw.taxTypeCode).slice(0, 12) } : {}),
    ...(raw.itemClassCode !== undefined && raw.itemClassCode !== null
      ? { itemClassCode: String(raw.itemClassCode).trim().slice(0, 32) }
      : {}),
    ...(raw.itemTypeCode ? { itemTypeCode: String(raw.itemTypeCode).trim().slice(0, 8) } : {}),
    ...(raw.etimsItemCode ? { etimsItemCode: String(raw.etimsItemCode).trim().slice(0, 64) } : {}),
    ...(raw.packageUnitCode ? { packageUnitCode: String(raw.packageUnitCode).trim().slice(0, 16) } : {}),
    ...(raw.quantityUnitCode ? { quantityUnitCode: String(raw.quantityUnitCode).trim().slice(0, 16) } : {}),
    ...(raw.originNationCode ? { originNationCode: String(raw.originNationCode).trim().slice(0, 8) } : {}),
    ...(typeof raw.insurable === 'boolean' ? { insurable: raw.insurable } : {}),
    ...(Array.isArray(raw.levies) && raw.levies.length > 0
      ? { levies: raw.levies.map((l) => String(l).trim().slice(0, 32)).filter(Boolean).slice(0, 10) }
      : {}),
    ...(raw.digitaxItemId ? { digitaxItemId: String(raw.digitaxItemId).slice(0, 120) } : {}),
    ...(raw.digitaxSyncedAt ? { digitaxSyncedAt: String(raw.digitaxSyncedAt).slice(0, 64) } : {}),
    ...(raw.digitaxSyncedEnv ? { digitaxSyncedEnv: String(raw.digitaxSyncedEnv).slice(0, 24) } : {}),
    ...(raw.digitaxSyncedBranchId
      ? { digitaxSyncedBranchId: String(raw.digitaxSyncedBranchId).slice(0, 120) }
      : {}),
    ...(raw.description ? { description: String(raw.description).slice(0, 1000) } : {}),
    ...(raw.imageUrl ? { imageUrl: String(raw.imageUrl).slice(0, 1024) } : {}),
    ...(raw.r2ObjectKey ? { r2ObjectKey: String(raw.r2ObjectKey).slice(0, 512) } : {}),
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt.trim()
        : new Date().toISOString(),
    isDeleted,
    isPendingCloudSync: false,
    ...indexFields,
  };
}

function sanitizeMirrorMetaList(
  list: unknown,
  businessId: string,
  maxItems: number
): Record<string, any>[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out: Record<string, any>[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, any>;
    if (rec.businessId && String(rec.businessId).trim() !== businessId) continue;
    if (!rec.id) continue;
    out.push({ ...rec, businessId, isPendingCloudSync: false });
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeMirrorCashiers(
  list: unknown,
  businessId: string,
  maxItems: number
): Record<string, any>[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const out: Record<string, any>[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, any>;
    if (rec.businessId && String(rec.businessId).trim() !== businessId) continue;
    if (!rec.id) continue;
    const {
      pinHash: _omitPinHash,
      pinSalt: _omitPinSalt,
      password: _omitPassword,
      passwordHash: _omitPasswordHash,
      ...rest
    } = rec;
    out.push({
      ...rest,
      id: String(rec.id),
      businessId,
      pin: '••••••••',
      isPendingCloudSync: false,
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

export async function readR2InventoryMirror(
  businessId: string,
  options: { bypassCache?: boolean } = {}
): Promise<InventoryMirrorSnapshot | null> {
  const cleanBizId = String(businessId || '').trim();
  if (!cleanBizId) return null;

  if (!options.bypassCache) {
    const cached = mirrorMemoryCache.get(cleanBizId);
    if (cached && Date.now() - cached.cachedAtMs < MIRROR_MEMORY_TTL_MS) {
      return cached.snapshot;
    }
  }

  const inflight = inFlightReads.get(cleanBizId);
  if (inflight) return inflight;

  const task = (async (): Promise<InventoryMirrorSnapshot | null> => {
    try {
      const status = getR2ConfigStatus();
      if (!status.configured) {
        return mirrorMemoryCache.get(cleanBizId)?.snapshot || null;
      }
      const key = buildInventoryMirrorObjectKey(cleanBizId);
      const doc = await getJsonFromR2<InventoryMirrorSnapshot>(key).catch(() => null);
      if (!doc || !Array.isArray(doc.products)) {
        return mirrorMemoryCache.get(cleanBizId)?.snapshot || null;
      }
      const sanitizedCashiers = Array.isArray(doc.cashiers)
        ? sanitizeMirrorCashiers(doc.cashiers, cleanBizId, 250)
        : undefined;
      const normalized: InventoryMirrorSnapshot = {
        version: 1,
        businessId: cleanBizId,
        updatedAt: String(doc.updatedAt || new Date().toISOString()),
        source: doc.source || 'periodic_sync',
        productCount: doc.products.length,
        products: doc.products,
        ...(Array.isArray(doc.categories) ? { categories: doc.categories } : {}),
        ...(Array.isArray(doc.locations) ? { locations: doc.locations } : {}),
        ...(sanitizedCashiers ? { cashiers: sanitizedCashiers } : {}),
        ...(Array.isArray(doc.recentDeletedIds) ? { recentDeletedIds: doc.recentDeletedIds } : {}),
      };
      setMemoryCachedMirror(cleanBizId, normalized);
      return normalized;
    } finally {
      inFlightReads.delete(cleanBizId);
    }
  })();

  inFlightReads.set(cleanBizId, task);
  return task;
}

function serializeMirrorWrite<T>(businessId: string, op: () => Promise<T>): Promise<T> {
  const prev = writeChains.get(businessId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(op);
  writeChains.set(businessId, next);
  return next.finally(() => {
    if (writeChains.get(businessId) === next) {
      writeChains.delete(businessId);
    }
  });
}

export async function upsertR2InventoryMirrorSnapshot(params: {
  businessId: string;
  products: Record<string, any>[];
  deletedIds?: string[];
  categories?: Record<string, any>[];
  locations?: Record<string, any>[];
  cashiers?: Record<string, any>[];
  replaceCatalog?: boolean;
  source?: InventoryMirrorSource;
}): Promise<{
  ok: boolean;
  productCount: number;
  updatedAt: string;
  r2Persisted: boolean;
}> {
  const cleanBizId = String(params.businessId || '').trim();
  if (!cleanBizId) {
    return { ok: false, productCount: 0, updatedAt: new Date().toISOString(), r2Persisted: false };
  }

  return serializeMirrorWrite(cleanBizId, async () => {
    const existing = params.replaceCatalog
      ? null
      : await readR2InventoryMirror(cleanBizId).catch(() => null);

    const productMap = new Map<string, Record<string, any>>();
    if (existing?.products) {
      for (const prevProd of existing.products) {
        if (prevProd?.id && !prevProd.isDeleted) {
          productMap.set(String(prevProd.id), prevProd);
        }
      }
    }

    for (const rawProd of params.products || []) {
      const clean = sanitizeMirrorProduct(rawProd, cleanBizId);
      if (!clean) continue;
      if (clean.isDeleted) {
        productMap.delete(clean.id);
      } else {
        productMap.set(clean.id, clean);
      }
    }

    if (Array.isArray(params.deletedIds)) {
      for (const delId of params.deletedIds) {
        const cleanDel = String(delId || '').trim();
        if (cleanDel) productMap.delete(cleanDel);
      }
    }

    const mergedProducts = Array.from(productMap.values())
      .slice(0, MAX_MIRROR_PRODUCTS_PER_TENANT)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    const categories = sanitizeMirrorMetaList(params.categories, cleanBizId, 500) ?? existing?.categories;
    const locations = sanitizeMirrorMetaList(params.locations, cleanBizId, 200) ?? existing?.locations;
    const cashiers = sanitizeMirrorCashiers(params.cashiers, cleanBizId, 250) ?? existing?.cashiers;

    const nowIso = new Date().toISOString();
    const deletedMap = new Map<string, string>();
    if (Array.isArray(existing?.recentDeletedIds)) {
      for (const entry of existing.recentDeletedIds) {
        if (entry?.id && entry?.deletedAt && !productMap.has(String(entry.id))) {
          deletedMap.set(String(entry.id), String(entry.deletedAt));
        }
      }
    }
    for (const rawProd of params.products || []) {
      const clean = sanitizeMirrorProduct(rawProd, cleanBizId);
      if (!clean) continue;
      if (clean.isDeleted) {
        deletedMap.set(clean.id, nowIso);
      } else {
        deletedMap.delete(clean.id);
      }
    }
    if (Array.isArray(params.deletedIds)) {
      for (const delId of params.deletedIds) {
        const cleanDel = String(delId || '').trim();
        if (cleanDel) deletedMap.set(cleanDel, nowIso);
      }
    }
    const recentDeletedIds = Array.from(deletedMap.entries())
      .map(([id, deletedAt]) => ({ id, deletedAt }))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
      .slice(0, 200);

    const updatedAt = nowIso;
    const snapshot: InventoryMirrorSnapshot = {
      version: 1,
      businessId: cleanBizId,
      updatedAt,
      source: params.source || 'periodic_sync',
      productCount: mergedProducts.length,
      products: mergedProducts,
      ...(categories ? { categories } : {}),
      ...(locations ? { locations } : {}),
      ...(cashiers ? { cashiers } : {}),
      ...(recentDeletedIds.length > 0 ? { recentDeletedIds } : {}),
    };

    setMemoryCachedMirror(cleanBizId, snapshot);

    const r2Status = getR2ConfigStatus();
    if (!r2Status.configured) {
      return {
        ok: true,
        productCount: mergedProducts.length,
        updatedAt,
        r2Persisted: false,
      };
    }

    try {
      const objectKey = buildInventoryMirrorObjectKey(cleanBizId);
      await putJsonToR2({
        objectKey,
        data: snapshot,
        cacheControl: 'private, no-store, max-age=0',
        metadata: {
          scope: 'inventory_mirror',
          businessid: sanitizeBusinessIdForR2(cleanBizId),
          productcount: String(mergedProducts.length),
        },
      });
      return {
        ok: true,
        productCount: mergedProducts.length,
        updatedAt,
        r2Persisted: true,
      };
    } catch (err) {
      console.warn('[R2InventoryMirror] Failed persisting mirror snapshot to R2:', err);
      return {
        ok: true,
        productCount: mergedProducts.length,
        updatedAt,
        r2Persisted: false,
      };
    }
  });
}

export async function patchR2InventoryMirrorProducts(
  businessId: string,
  updatedProducts: Record<string, any>[],
  source: InventoryMirrorSource = 'atomic_sale_patch'
): Promise<void> {
  if (!businessId || !Array.isArray(updatedProducts) || updatedProducts.length === 0) return;
  await upsertR2InventoryMirrorSnapshot({
    businessId,
    products: updatedProducts,
    source,
  });
}

/**
 * Serialized relative stock deduction in the RAM + R2 catalog mirror.
 * Prevents concurrent checkouts from overwriting each other's branch stock counts.
 */
export async function applyR2StockDeductions(
  businessId: string,
  locationId: string,
  deductionsByProductId: Map<string, number>,
  updatedAtIso = new Date().toISOString()
): Promise<Record<string, any>[]> {
  const cleanBizId = String(businessId || '').trim();
  if (!cleanBizId || !locationId || deductionsByProductId.size === 0) return [];

  return serializeMirrorWrite(cleanBizId, async () => {
    const existing = await readR2InventoryMirror(cleanBizId).catch(() => null);
    if (!existing || !Array.isArray(existing.products)) return [];

    const updatedProductsList: Record<string, any>[] = [];
    const nextProducts = existing.products.map((prod) => {
      const pid = String(prod?.id || '');
      const qtyToDeduct = deductionsByProductId.get(pid);
      if (!qtyToDeduct || qtyToDeduct <= 0) return prod;

      const prevStock = Number(prod.stockByLocation?.[locationId] ?? 0);
      const nextStock = Math.max(0, Math.round((prevStock - qtyToDeduct + Number.EPSILON) * 1000) / 1000);
      const patched = {
        ...prod,
        stockByLocation: {
          ...(prod.stockByLocation || {}),
          [locationId]: nextStock,
        },
        updatedAt: updatedAtIso,
        isPendingCloudSync: false,
      };
      updatedProductsList.push(patched);
      return patched;
    });

    if (updatedProductsList.length === 0) return [];

    const nextSnapshot: InventoryMirrorSnapshot = {
      ...existing,
      updatedAt: updatedAtIso,
      source: 'atomic_sale_patch',
      productCount: nextProducts.length,
      products: nextProducts,
    };
    setMemoryCachedMirror(cleanBizId, nextSnapshot);

    if (getR2ConfigStatus().configured) {
      await putJsonToR2({
        objectKey: buildInventoryMirrorObjectKey(cleanBizId),
        data: nextSnapshot,
        cacheControl: 'private, no-store, max-age=0',
        metadata: {
          scope: 'inventory_mirror',
          businessid: sanitizeBusinessIdForR2(cleanBizId),
          productcount: String(nextProducts.length),
        },
      }).catch((err) => {
        console.warn('[R2InventoryMirror] Failed persisting atomic stock patch to R2:', err);
      });
    }

    return updatedProductsList;
  });
}

function matchesLocationAndCategory(
  prod: Record<string, any>,
  category: string,
  locationId: string,
  inStockOnly: boolean
): boolean {
  if (prod.isDeleted) return false;
  if (category && category.toLowerCase() !== 'all' && category.toLowerCase() !== 'all items' && category.toLowerCase() !== 'all categories') {
    const prodCat = String(prod.category || '').trim().toLowerCase();
    if (prodCat !== category.toLowerCase()) return false;
  }
  if (inStockOnly && locationId) {
    const qty = Number(prod.stockByLocation?.[locationId] ?? 0);
    if (!(qty > 0)) return false;
  }
  return true;
}

export async function searchR2InventoryMirror(params: {
  businessId: string;
  query?: string;
  category?: string;
  locationId?: string;
  inStockOnly?: boolean;
  codeOnly?: boolean;
  pageSize?: number;
  offset?: number;
}): Promise<{
  found: boolean;
  updatedAt: string | null;
  products: Record<string, any>[];
  totalMatched: number;
  nextOffset: number | null;
  hasMore: boolean;
}> {
  const snapshot = await readR2InventoryMirror(params.businessId);
  if (!snapshot) {
    return {
      found: false,
      updatedAt: null,
      products: [],
      totalMatched: 0,
      nextOffset: null,
      hasMore: false,
    };
  }

  const rawQuery = String(params.query || '').trim().slice(0, 120);
  const category = String(params.category || '').trim().slice(0, 100);
  const locationId = String(params.locationId || '').trim().slice(0, 120);
  const inStockOnly = Boolean(params.inStockOnly);
  const codeOnly = Boolean(params.codeOnly);
  const pageSize = Math.max(1, Math.min(50, Math.floor(Number(params.pageSize) || 25)));
  const offset = Math.max(0, Math.floor(Number(params.offset) || 0));

  let matched: Record<string, any>[] = [];

  if (codeOnly && rawQuery) {
    const cleanCode = normalizeBarcodeValue(rawQuery);
    const barcodeCandidates = new Set(getBarcodeLookupCandidates(cleanCode).map((c) => c.toLowerCase()));
    const lowerCode = cleanCode.toLowerCase();
    matched = snapshot.products.filter((p) => {
      if (!matchesLocationAndCategory(p, category, locationId, inStockOnly)) return false;
      const pBarcode = normalizeBarcodeValue(String(p.barcode || '')).toLowerCase();
      const pNorm = String(p.barcodeNormalized || '').toLowerCase();
      const pSku = String(p.sku || '').trim().toLowerCase();
      return (
        barcodeCandidates.has(pBarcode) ||
        barcodeCandidates.has(pNorm) ||
        (Boolean(lowerCode) && pSku === lowerCode)
      );
    });
  } else if (rawQuery) {
    const tokens = tokenizeSearchQuery(rawQuery);
    const cleanCode = normalizeBarcodeValue(rawQuery).toLowerCase();
    const exactCodeHits: Record<string, any>[] = [];
    const textHits: Record<string, any>[] = [];

    for (const p of snapshot.products) {
      if (!matchesLocationAndCategory(p, category, locationId, inStockOnly)) continue;
      const pBarcode = normalizeBarcodeValue(String(p.barcode || '')).toLowerCase();
      const pSku = String(p.sku || '').trim().toLowerCase();
      if (cleanCode && (pBarcode === cleanCode || pSku === cleanCode)) {
        exactCodeHits.push(p);
      } else if (matchesProductSearchTokens(p, tokens, rawQuery)) {
        textHits.push(p);
      }
    }
    matched = [...exactCodeHits, ...textHits];
  } else {
    matched = snapshot.products.filter((p) =>
      matchesLocationAndCategory(p, category, locationId, inStockOnly)
    );
  }

  const slice = matched.slice(offset, offset + pageSize).map((p) => ({
    ...p,
    isDeleted: false,
    isPendingCloudSync: false,
  }));
  const nextOffset = offset + slice.length;
  const hasMore = nextOffset < matched.length;

  return {
    found: true,
    updatedAt: snapshot.updatedAt,
    products: slice,
    totalMatched: matched.length,
    nextOffset: hasMore ? nextOffset : null,
    hasMore,
  };
}
