import {
  buildProductSearchIndexFields,
  getBarcodeLookupCandidates,
  matchesProductSearchTokens,
  normalizeBarcodeValue,
  productNeedsSearchIndexBackfill,
  tokenizeSearchQuery,
} from '../utils/productSearchIndex';
import {
  cloudDocResourceName,
  commitCloudBatch,
  getServerFirestoreQuotaStatus,
  queryCloudDocs,
  runCloudStructuredQuery,
  toCloudFirestoreValue,
} from './cloudStateStore';
import {
  patchR2InventoryMirrorProducts,
  searchR2InventoryMirror,
} from './r2InventoryMirror';

export interface ServerProductSearchParams {
  businessId: string;
  query?: string;
  category?: string;
  locationId?: string;
  inStockOnly?: boolean;
  codeOnly?: boolean;
  pageSize?: number;
  cursor?: string | null;
  fallbackBearerToken?: string;
}

export interface ServerProductSearchResult {
  ok: boolean;
  products: Record<string, any>[];
  nextCursor: string | null;
  hasMore: boolean;
  backfilledCount: number;
  mode: 'exact_code' | 'tokenized_index' | 'browse_index' | 'fallback_scan' | 'r2_mirror';
  source?: 'firestore' | 'r2_mirror';
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  mirrorUpdatedAt?: string | null;
  error?: string;
}

type SearchCursorPayload =
  | { mode: 'indexed'; nameLower: string; docId: string }
  | { mode: 'fallback'; offset: number }
  | { mode: 'r2_mirror'; offset: number };

// Per-container cooldown so legacy catalog backfill checks run at most once per 10 min per tenant
const tenantBackfillCheckedAt = new Map<string, number>();

function encodeSearchCursor(payload: SearchCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeSearchCursor(raw?: string | null): SearchCursorPayload | null {
  const clean = String(raw || '').trim();
  if (!clean || clean.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(clean, 'base64url').toString('utf8'));
    if (
      parsed?.mode === 'indexed' &&
      typeof parsed.nameLower === 'string' &&
      typeof parsed.docId === 'string' &&
      parsed.docId.length > 0 &&
      parsed.docId.length <= 160
    ) {
      return { mode: 'indexed', nameLower: parsed.nameLower, docId: parsed.docId };
    }
    if (parsed?.mode === 'fallback' && typeof parsed.offset === 'number' && parsed.offset >= 0) {
      return { mode: 'fallback', offset: Math.floor(parsed.offset) };
    }
    if (parsed?.mode === 'r2_mirror' && typeof parsed.offset === 'number' && parsed.offset >= 0) {
      return { mode: 'r2_mirror', offset: Math.floor(parsed.offset) };
    }
  } catch {
    // ignore malformed cursor
  }
  return null;
}

async function runR2MirrorFallbackSearch(params: {
  businessId: string;
  query: string;
  category: string;
  locationId: string;
  inStockOnly: boolean;
  codeOnly: boolean;
  pageSize: number;
  offset: number;
  backfilledCount: number;
  errorReason?: string;
}): Promise<ServerProductSearchResult> {
  const quotaStatus = getServerFirestoreQuotaStatus();
  const r2Res = await searchR2InventoryMirror({
    businessId: params.businessId,
    query: params.query,
    category: params.category,
    locationId: params.locationId,
    inStockOnly: params.inStockOnly,
    codeOnly: params.codeOnly,
    pageSize: params.pageSize,
    offset: params.offset,
  });

  if (r2Res.found) {
    return {
      ok: true,
      products: r2Res.products,
      nextCursor:
        r2Res.hasMore && r2Res.nextOffset !== null
          ? encodeSearchCursor({ mode: 'r2_mirror', offset: r2Res.nextOffset })
          : null,
      hasMore: r2Res.hasMore,
      backfilledCount: params.backfilledCount,
      mode: 'r2_mirror',
      source: 'r2_mirror',
      quotaExhausted: quotaStatus.active,
      retryAfterSeconds: quotaStatus.active ? quotaStatus.retryAfterSeconds : undefined,
      mirrorUpdatedAt: r2Res.updatedAt,
    };
  }

  return {
    ok: false,
    products: [],
    nextCursor: null,
    hasMore: false,
    backfilledCount: params.backfilledCount,
    mode: 'r2_mirror',
    source: 'r2_mirror',
    quotaExhausted: quotaStatus.active,
    retryAfterSeconds: quotaStatus.active ? quotaStatus.retryAfterSeconds : undefined,
    error:
      params.errorReason ||
      (quotaStatus.active
        ? 'Firestore quota exhausted and R2 inventory mirror is not populated yet.'
        : 'Firestore search unavailable and no R2 inventory mirror found.'),
  };
}

function cleanProductForClient(raw: Record<string, any>): Record<string, any> {
  return {
    ...raw,
    isDeleted: Boolean(raw.isDeleted),
    isPendingCloudSync: false,
  };
}

function matchesLocationAndCategory(
  prod: Record<string, any>,
  category: string,
  locationId: string,
  inStockOnly: boolean
): boolean {
  if (prod.isDeleted) return false;
  if (category && category.toLowerCase() !== 'all') {
    const prodCat = String(prod.category || '').trim().toLowerCase();
    if (prodCat !== category.toLowerCase()) return false;
  }
  if (inStockOnly && locationId) {
    const qty = Number(prod.stockByLocation?.[locationId] ?? 0);
    if (!(qty > 0)) return false;
  }
  return true;
}

/**
 * Ensures existing Firestore products for a tenant have normalized searchTokens,
 * nameLower, skuLower, barcodeNormalized, and explicit boolean isDeleted fields.
 */
export async function ensureTenantProductSearchIndexBackfill(
  businessId: string,
  fallbackBearerToken?: string,
  force = false
): Promise<number> {
  const now = Date.now();
  const lastChecked = tenantBackfillCheckedAt.get(businessId) || 0;
  if (!force && now - lastChecked < 10 * 60_000) {
    return 0;
  }
  tenantBackfillCheckedAt.set(businessId, now);

  const docsRes = await runCloudStructuredQuery(
    {
      from: [{ collectionId: 'products' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'businessId' },
          op: 'EQUAL',
          value: toCloudFirestoreValue(businessId),
        },
      },
      limit: 300,
    },
    fallbackBearerToken
  );

  if (!docsRes.ok || docsRes.docs.length === 0) {
    return 0;
  }

  const updates: Array<{
    collection: string;
    docId: string;
    data: Record<string, any>;
    updateMask: string[];
    precondition?: { updateTime: string };
  }> = [];

  for (const row of docsRes.docs) {
    const p = row.data;
    if (!p?.id || p.businessId !== businessId) continue;
    if (!productNeedsSearchIndexBackfill(p)) continue;

    const indexFields = buildProductSearchIndexFields(p);
    updates.push({
      collection: 'products',
      docId: String(p.id),
      data: indexFields,
      updateMask: ['nameLower', 'skuLower', 'barcodeNormalized', 'searchTokens', 'isDeleted'],
      ...(row.updateTime ? { precondition: { updateTime: row.updateTime } } : {}),
    });
  }

  if (updates.length === 0) return 0;

  let patched = 0;
  for (let i = 0; i < updates.length; i += 40) {
    const slice = updates.slice(i, i + 40);
    const res = await commitCloudBatch(slice, fallbackBearerToken);
    if (res.ok) patched += slice.length;
  }
  return patched;
}

async function runExactCodeLookup(
  businessId: string,
  rawQuery: string,
  fallbackBearerToken?: string
): Promise<Record<string, any>[]> {
  const cleanCode = normalizeBarcodeValue(rawQuery);
  if (!cleanCode) return [];

  const barcodeCandidates = getBarcodeLookupCandidates(cleanCode);
  const skuCandidates = Array.from(new Set([cleanCode, cleanCode.toLowerCase(), cleanCode.toUpperCase()]));
  const foundMap = new Map<string, Record<string, any>>();

  const collect = (docs: Array<{ data: Record<string, any> }>) => {
    for (const row of docs) {
      const p = row.data;
      if (p?.id && p.businessId === businessId && !p.isDeleted) {
        foundMap.set(String(p.id), cleanProductForClient(p));
      }
    }
  };

  const queries: Promise<void>[] = [];

  for (const bc of barcodeCandidates) {
    queries.push(
      runCloudStructuredQuery(
        {
          from: [{ collectionId: 'products' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'businessId' },
                    op: 'EQUAL',
                    value: toCloudFirestoreValue(businessId),
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'isDeleted' },
                    op: 'EQUAL',
                    value: toCloudFirestoreValue(false),
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'barcodeNormalized' },
                    op: 'EQUAL',
                    value: toCloudFirestoreValue(bc),
                  },
                },
              ],
            },
          },
          limit: 5,
        },
        fallbackBearerToken
      ).then((r) => {
        if (r.ok) collect(r.docs);
      })
    );

    // Also check legacy `barcode` index for older docs without `barcodeNormalized`
    queries.push(
      runCloudStructuredQuery(
        {
          from: [{ collectionId: 'products' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'businessId' },
                    op: 'EQUAL',
                    value: toCloudFirestoreValue(businessId),
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'barcode' },
                    op: 'EQUAL',
                    value: toCloudFirestoreValue(bc),
                  },
                },
              ],
            },
          },
          limit: 5,
        },
        fallbackBearerToken
      ).then((r) => {
        if (r.ok) collect(r.docs);
      })
    );
  }

  queries.push(
    runCloudStructuredQuery(
      {
        from: [{ collectionId: 'products' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: 'businessId' },
                  op: 'EQUAL',
                  value: toCloudFirestoreValue(businessId),
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'isDeleted' },
                  op: 'EQUAL',
                  value: toCloudFirestoreValue(false),
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'skuLower' },
                  op: 'EQUAL',
                  value: toCloudFirestoreValue(cleanCode.toLowerCase()),
                },
              },
            ],
          },
        },
        limit: 5,
      },
      fallbackBearerToken
    ).then((r) => {
      if (r.ok) collect(r.docs);
    })
  );

  for (const skuVal of skuCandidates.slice(0, 2)) {
    queries.push(
      runCloudStructuredQuery(
        {
          from: [{ collectionId: 'products' }],
          where: {
            compositeFilter: {
              op: 'AND',
              filters: [
                {
                  fieldFilter: {
                    field: { fieldPath: 'businessId' },
                    op: 'EQUAL',
                    value: toCloudFirestoreValue(businessId),
                  },
                },
                {
                  fieldFilter: {
                    field: { fieldPath: 'sku' },
                    op: 'EQUAL',
                    value: toCloudFirestoreValue(skuVal),
                  },
                },
              ],
            },
          },
          limit: 5,
        },
        fallbackBearerToken
      ).then((r) => {
        if (r.ok) collect(r.docs);
      })
    );
  }

  await Promise.all(queries);
  return Array.from(foundMap.values());
}

export async function searchTenantProductsServer(
  params: ServerProductSearchParams
): Promise<ServerProductSearchResult> {
  const businessId = String(params.businessId || '').trim();
  if (!businessId) {
    return {
      ok: false,
      products: [],
      nextCursor: null,
      hasMore: false,
      backfilledCount: 0,
      mode: 'browse_index',
      error: 'businessId is required.',
    };
  }

  const pageSize = Math.max(1, Math.min(50, Math.floor(Number(params.pageSize) || 25)));
  const rawQuery = String(params.query || '').trim().slice(0, 120);
  const category = String(params.category || '').trim().slice(0, 100);
  const locationId = String(params.locationId || '').trim().slice(0, 120);
  const inStockOnly = Boolean(params.inStockOnly);
  const codeOnly = Boolean(params.codeOnly);
  const cursor = decodeSearchCursor(params.cursor);
  const bearer = params.fallbackBearerToken;

  let backfilledCount = 0;

  // 0. If Firestore server quota circuit breaker is active (or continuing an R2 mirror cursor), serve straight from R2 Mirror
  const preQuotaStatus = getServerFirestoreQuotaStatus();
  if (preQuotaStatus.active || cursor?.mode === 'r2_mirror') {
    return runR2MirrorFallbackSearch({
      businessId,
      query: rawQuery,
      category,
      locationId,
      inStockOnly,
      codeOnly,
      pageSize,
      offset: cursor?.mode === 'r2_mirror' ? cursor.offset : 0,
      backfilledCount,
    });
  }

  // 1. Exact Barcode / SKU Scan Mode (POS scanner or Enter-key lookup)
  if (codeOnly && rawQuery) {
    const exactMatches = (await runExactCodeLookup(businessId, rawQuery, bearer)).filter((p) =>
      matchesLocationAndCategory(p, category, locationId, inStockOnly)
    );
    if (getServerFirestoreQuotaStatus().active && exactMatches.length === 0) {
      return runR2MirrorFallbackSearch({
        businessId,
        query: rawQuery,
        category,
        locationId,
        inStockOnly,
        codeOnly: true,
        pageSize,
        offset: 0,
        backfilledCount,
      });
    }
    if (exactMatches.length > 0) {
      void patchR2InventoryMirrorProducts(businessId, exactMatches, 'server_firestore_warm').catch(() => {});
    }
    return {
      ok: true,
      products: exactMatches.slice(0, pageSize),
      nextCursor: null,
      hasMore: false,
      backfilledCount,
      mode: 'exact_code',
      source: 'firestore',
    };
  }

  // 2. Tokenized Keyword Search Mode
  if (rawQuery.length >= 1) {
    const tokens = tokenizeSearchQuery(rawQuery);
    const primaryToken = tokens[0] || rawQuery.toLowerCase().slice(0, 48);

    const exactPromise =
      !cursor && rawQuery.length >= 2 && !/\s/.test(rawQuery)
        ? runExactCodeLookup(businessId, rawQuery, bearer)
        : Promise.resolve([]);

    const needsPostFilter =
      tokens.length > 1 ||
      (Boolean(category) && category.toLowerCase() !== 'all') ||
      (inStockOnly && Boolean(locationId));

    const fetchLimit = needsPostFilter ? Math.min(120, pageSize * 3 + 1) : pageSize + 1;

    const buildTokenQuery = () => {
      const sq: Record<string, any> = {
        from: [{ collectionId: 'products' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: 'businessId' },
                  op: 'EQUAL',
                  value: toCloudFirestoreValue(businessId),
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'isDeleted' },
                  op: 'EQUAL',
                  value: toCloudFirestoreValue(false),
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: 'searchTokens' },
                  op: 'ARRAY_CONTAINS',
                  value: toCloudFirestoreValue(primaryToken),
                },
              },
            ],
          },
        },
        orderBy: [
          { field: { fieldPath: 'nameLower' }, direction: 'ASCENDING' },
          { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
        ],
        limit: fetchLimit,
      };
      if (cursor?.mode === 'indexed') {
        sq.startAt = {
          values: [
            { stringValue: cursor.nameLower },
            { referenceValue: cloudDocResourceName('products', cursor.docId) },
          ],
          before: false,
        };
      }
      return sq;
    };

    const [exactRaw, indexedResInit] = await Promise.all([
      exactPromise,
      runCloudStructuredQuery(buildTokenQuery(), bearer),
    ]);

    let indexedRes = indexedResInit;

    // On page 1, if indexed search returned zero docs (and wasn't rejected for missing index), check if legacy docs need token backfill
    if (
      indexedRes.ok &&
      indexedRes.docs.length === 0 &&
      !cursor &&
      !tenantBackfillCheckedAt.has(businessId)
    ) {
      backfilledCount = await ensureTenantProductSearchIndexBackfill(businessId, bearer);
      if (backfilledCount > 0) {
        indexedRes = await runCloudStructuredQuery(buildTokenQuery(), bearer);
      }
    }

    if (indexedRes.ok && !indexedRes.indexMissing) {
      const exactFiltered = exactRaw.filter((p) =>
        matchesLocationAndCategory(p, category, locationId, inStockOnly)
      );

      const seenIds = new Set<string>();
      const combined: Record<string, any>[] = [];
      for (const p of exactFiltered) {
        if (!seenIds.has(String(p.id))) {
          seenIds.add(String(p.id));
          combined.push(p);
        }
      }

      // Walk raw Firestore slice so pagination cursor aligns deterministically with Firestore docs
      let lastCursorSource: Record<string, any> | null = null;
      let reachedPageCap = false;

      for (let i = 0; i < indexedRes.docs.length; i += 1) {
        const docItem = cleanProductForClient(indexedRes.docs[i].data);
        const docId = String(docItem.id || '');
        if (!docId || seenIds.has(docId)) continue;

        if (
          matchesProductSearchTokens(docItem, tokens, rawQuery) &&
          matchesLocationAndCategory(docItem, category, locationId, inStockOnly)
        ) {
          if (combined.length < pageSize) {
            seenIds.add(docId);
            combined.push(docItem);
            lastCursorSource = docItem;
          } else {
            reachedPageCap = true;
            break;
          }
        } else {
          lastCursorSource = docItem;
        }
      }

      const rawSliceFull = indexedRes.docs.length >= fetchLimit;
      const hasMore = reachedPageCap || rawSliceFull;
      const nextCursor =
        hasMore && lastCursorSource?.id
          ? encodeSearchCursor({
              mode: 'indexed',
              nameLower: String(lastCursorSource.nameLower ?? lastCursorSource.name ?? '').toLowerCase(),
              docId: String(lastCursorSource.id),
            })
          : null;

      if (combined.length > 0) {
        void patchR2InventoryMirrorProducts(businessId, combined, 'server_firestore_warm').catch(() => {});
      }

      return {
        ok: true,
        products: combined,
        nextCursor,
        hasMore,
        backfilledCount,
        mode: exactFiltered.length > 0 && combined.length === exactFiltered.length ? 'exact_code' : 'tokenized_index',
        source: 'firestore',
      };
    }

    if (indexedRes.quotaExhausted || getServerFirestoreQuotaStatus().active) {
      return runR2MirrorFallbackSearch({
        businessId,
        query: rawQuery,
        category,
        locationId,
        inStockOnly,
        codeOnly: false,
        pageSize,
        offset: 0,
        backfilledCount,
        errorReason: indexedRes.error,
      });
    }

    // Fallback if composite index is still building in Firebase
    return runFallbackScanSearch({
      businessId,
      rawQuery,
      tokens,
      category,
      locationId,
      inStockOnly,
      pageSize,
      offset: cursor?.mode === 'fallback' ? cursor.offset : 0,
      backfilledCount,
      fallbackBearerToken: bearer,
    });
  }

  // 3. Browse Pagination Mode (no search query)
  const useCategoryFilter = Boolean(category) && category.toLowerCase() !== 'all';
  const fetchLimit = inStockOnly && locationId ? Math.min(100, pageSize * 3 + 1) : pageSize + 1;

  const buildBrowseQuery = () => {
    const filters: Record<string, any>[] = [
      {
        fieldFilter: {
          field: { fieldPath: 'businessId' },
          op: 'EQUAL',
          value: toCloudFirestoreValue(businessId),
        },
      },
      {
        fieldFilter: {
          field: { fieldPath: 'isDeleted' },
          op: 'EQUAL',
          value: toCloudFirestoreValue(false),
        },
      },
    ];
    if (useCategoryFilter) {
      filters.push({
        fieldFilter: {
          field: { fieldPath: 'category' },
          op: 'EQUAL',
          value: toCloudFirestoreValue(category),
        },
      });
    }
    const sq: Record<string, any> = {
      from: [{ collectionId: 'products' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters,
        },
      },
      orderBy: [
        { field: { fieldPath: 'nameLower' }, direction: 'ASCENDING' },
        { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
      ],
      limit: fetchLimit,
    };
    if (cursor?.mode === 'indexed') {
      sq.startAt = {
        values: [
          { stringValue: cursor.nameLower },
          { referenceValue: cloudDocResourceName('products', cursor.docId) },
        ],
        before: false,
      };
    }
    return sq;
  };

  let browseRes = await runCloudStructuredQuery(buildBrowseQuery(), bearer);
  if (
    browseRes.ok &&
    browseRes.docs.length === 0 &&
    !cursor &&
    !tenantBackfillCheckedAt.has(businessId)
  ) {
    backfilledCount = await ensureTenantProductSearchIndexBackfill(businessId, bearer);
    if (backfilledCount > 0) {
      browseRes = await runCloudStructuredQuery(buildBrowseQuery(), bearer);
    }
  }

  if (browseRes.ok && !browseRes.indexMissing) {
    const collected: Record<string, any>[] = [];
    let lastCursorSource: Record<string, any> | null = null;
    let reachedCap = false;

    for (let i = 0; i < browseRes.docs.length; i += 1) {
      const docItem = cleanProductForClient(browseRes.docs[i].data);
      if (matchesLocationAndCategory(docItem, useCategoryFilter ? category : '', locationId, inStockOnly)) {
        if (collected.length < pageSize) {
          collected.push(docItem);
          lastCursorSource = docItem;
        } else {
          reachedCap = true;
          break;
        }
      } else {
        lastCursorSource = docItem;
      }
    }

    const hasMore = reachedCap || browseRes.docs.length >= fetchLimit;
    const nextCursor =
      hasMore && lastCursorSource?.id
        ? encodeSearchCursor({
            mode: 'indexed',
            nameLower: String(lastCursorSource.nameLower ?? lastCursorSource.name ?? '').toLowerCase(),
            docId: String(lastCursorSource.id),
          })
        : null;

    if (collected.length > 0) {
      void patchR2InventoryMirrorProducts(businessId, collected, 'server_firestore_warm').catch(() => {});
    }

    return {
      ok: true,
      products: collected,
      nextCursor,
      hasMore,
      backfilledCount,
      mode: 'browse_index',
      source: 'firestore',
    };
  }

  if (browseRes.quotaExhausted || getServerFirestoreQuotaStatus().active) {
    return runR2MirrorFallbackSearch({
      businessId,
      query: '',
      category,
      locationId,
      inStockOnly,
      codeOnly: false,
      pageSize,
      offset: 0,
      backfilledCount,
      errorReason: browseRes.error,
    });
  }

  return runFallbackScanSearch({
    businessId,
    rawQuery: '',
    tokens: [],
    category,
    locationId,
    inStockOnly,
    pageSize,
    offset: cursor?.mode === 'fallback' ? cursor.offset : 0,
    backfilledCount,
    fallbackBearerToken: bearer,
  });
}

async function runFallbackScanSearch(params: {
  businessId: string;
  rawQuery: string;
  tokens: string[];
  category: string;
  locationId: string;
  inStockOnly: boolean;
  pageSize: number;
  offset: number;
  backfilledCount: number;
  fallbackBearerToken?: string;
}): Promise<ServerProductSearchResult> {
  // 1. Prefer warm Cloudflare R2 inventory mirror first (0 Firestore reads instead of 500-doc fallback scan)
  const r2FirstAttempt = await runR2MirrorFallbackSearch({
    businessId: params.businessId,
    query: params.rawQuery,
    category: params.category,
    locationId: params.locationId,
    inStockOnly: params.inStockOnly,
    codeOnly: false,
    pageSize: params.pageSize,
    offset: params.offset,
    backfilledCount: params.backfilledCount,
  });
  if (r2FirstAttempt.ok) {
    return r2FirstAttempt;
  }

  // 2. Last-resort bounded Firestore scan only if R2 inventory mirror is not yet populated
  const queryRes = await runCloudStructuredQuery(
    {
      from: [{ collectionId: 'products' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'businessId' },
          op: 'EQUAL',
          value: toCloudFirestoreValue(params.businessId),
        },
      },
      limit: 500,
    },
    params.fallbackBearerToken
  );

  let docs: Record<string, any>[] = [];
  if (queryRes.ok) {
    docs = queryRes.docs.map((d) => d.data);
  } else if (queryRes.quotaExhausted || getServerFirestoreQuotaStatus().active) {
    return runR2MirrorFallbackSearch({
      businessId: params.businessId,
      query: params.rawQuery,
      category: params.category,
      locationId: params.locationId,
      inStockOnly: params.inStockOnly,
      codeOnly: false,
      pageSize: params.pageSize,
      offset: params.offset,
      backfilledCount: params.backfilledCount,
      errorReason: queryRes.error,
    });
  } else {
    docs = await queryCloudDocs('products', 'businessId', params.businessId, 500).catch(() => []);
    if (docs.length === 0 && getServerFirestoreQuotaStatus().active) {
      return runR2MirrorFallbackSearch({
        businessId: params.businessId,
        query: params.rawQuery,
        category: params.category,
        locationId: params.locationId,
        inStockOnly: params.inStockOnly,
        codeOnly: false,
        pageSize: params.pageSize,
        offset: params.offset,
        backfilledCount: params.backfilledCount,
      });
    }
    if (!queryRes.ok && docs.length === 0) {
      const r2Attempt = await runR2MirrorFallbackSearch({
        businessId: params.businessId,
        query: params.rawQuery,
        category: params.category,
        locationId: params.locationId,
        inStockOnly: params.inStockOnly,
        codeOnly: false,
        pageSize: params.pageSize,
        offset: params.offset,
        backfilledCount: params.backfilledCount,
        errorReason: queryRes.error,
      });
      if (r2Attempt.ok) return r2Attempt;
      return {
        ok: false,
        products: [],
        nextCursor: null,
        hasMore: false,
        backfilledCount: params.backfilledCount,
        mode: 'fallback_scan',
        error: queryRes.error || 'Firestore product search unavailable.',
      };
    }
  }

  const filtered = docs
    .map(cleanProductForClient)
    .filter((p) => {
      if (!matchesLocationAndCategory(p, params.category, params.locationId, params.inStockOnly)) {
        return false;
      }
      if (!params.rawQuery) return true;
      return matchesProductSearchTokens(p, params.tokens, params.rawQuery);
    })
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

  const slice = filtered.slice(params.offset, params.offset + params.pageSize);
  const nextOffset = params.offset + slice.length;
  const hasMore = nextOffset < filtered.length;

  if (filtered.length > 0) {
    void patchR2InventoryMirrorProducts(params.businessId, filtered.slice(0, 200), 'server_firestore_warm').catch(() => {});
  }

  return {
    ok: true,
    products: slice,
    nextCursor: hasMore ? encodeSearchCursor({ mode: 'fallback', offset: nextOffset }) : null,
    hasMore,
    backfilledCount: params.backfilledCount,
    mode: 'fallback_scan',
    source: 'firestore',
  };
}
