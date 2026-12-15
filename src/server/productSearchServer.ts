import {
  getServerFirestoreQuotaStatus,
  queryCloudDocs,
  runCloudStructuredQuery,
  toCloudFirestoreValue,
} from './cloudStateStore';
import {
  searchR2InventoryMirror,
  upsertR2InventoryMirrorSnapshot,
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
  | { mode: 'r2_mirror'; offset: number }
  | { mode: 'fallback'; offset: number };

const COLD_WARM_EMPTY_COOLDOWN_MS = 2 * 60_000;
const coldWarmInFlight = new Map<string, Promise<{ ok: boolean; error?: string; quotaExhausted?: boolean; retryAfterSeconds?: number }>>();
const coldWarmEmptyCheckedAt = new Map<string, number>();

function encodeSearchCursor(payload: SearchCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeSearchCursor(raw?: string | null): SearchCursorPayload | null {
  const clean = String(raw || '').trim();
  if (!clean || clean.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(clean, 'base64url').toString('utf8'));
    if (
      (parsed?.mode === 'r2_mirror' || parsed?.mode === 'fallback') &&
      typeof parsed.offset === 'number' &&
      parsed.offset >= 0
    ) {
      return { mode: 'r2_mirror', offset: Math.floor(parsed.offset) };
    }
  } catch {
    // ignore malformed cursor
  }
  return null;
}

function stripFirestoreSearchArrays(raw: Record<string, any>): Record<string, any> {
  const { searchTokens: _tokens, searchPrefixes: _prefixes, ...rest } = raw;
  return {
    ...rest,
    isDeleted: Boolean(rest.isDeleted),
    isPendingCloudSync: false,
  };
}

/**
 * Legacy helper retained as a no-op so existing callers compile cleanly;
 * Firestore no longer stores or backfills large searchTokens/searchPrefixes arrays.
 */
export async function ensureTenantProductSearchIndexBackfill(
  _businessId: string,
  _fallbackBearerToken?: string,
  _force = false
): Promise<number> {
  return 0;
}

/**
 * Warms a cold store's R2 inventory mirror once from Firestore when R2 has not been populated yet.
 * Coalesces concurrent requests per tenant via single-flight locking.
 */
export async function warmR2MirrorOnceFromFirestore(
  businessId: string,
  fallbackBearerToken?: string
): Promise<{
  ok: boolean;
  warmedCount: number;
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  error?: string;
}> {
  const existingTask = coldWarmInFlight.get(businessId);
  if (existingTask) {
    const res = await existingTask;
    return { ...res, warmedCount: 0 };
  }

  const lastEmptyAt = coldWarmEmptyCheckedAt.get(businessId) || 0;
  if (Date.now() - lastEmptyAt < COLD_WARM_EMPTY_COOLDOWN_MS) {
    return { ok: true, warmedCount: 0 };
  }

  const task = (async (): Promise<{
    ok: boolean;
    error?: string;
    quotaExhausted?: boolean;
    retryAfterSeconds?: number;
    warmedCount: number;
  }> => {
    const preQuota = getServerFirestoreQuotaStatus();
    if (preQuota.active) {
      return {
        ok: false,
        warmedCount: 0,
        quotaExhausted: true,
        retryAfterSeconds: preQuota.retryAfterSeconds,
        error: 'Firestore daily quota cooldown active while warming catalog mirror.',
      };
    }

    let rawDocs: Record<string, any>[] = [];
    const activeQueryRes = await runCloudStructuredQuery(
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
            ],
          },
        },
        limit: 2500,
      },
      fallbackBearerToken
    );

    if (activeQueryRes.ok) {
      rawDocs = activeQueryRes.docs.map((d) => d.data);
    } else if (activeQueryRes.quotaExhausted || getServerFirestoreQuotaStatus().active) {
      const q = getServerFirestoreQuotaStatus();
      return {
        ok: false,
        warmedCount: 0,
        quotaExhausted: true,
        retryAfterSeconds: activeQueryRes.retryAfterSeconds ?? q.retryAfterSeconds,
        error: activeQueryRes.error || 'Firestore quota exceeded while warming R2 catalog mirror.',
      };
    } else {
      // Fallback if composite index on (businessId, isDeleted) is not present or building
      const singleQueryRes = await runCloudStructuredQuery(
        {
          from: [{ collectionId: 'products' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'businessId' },
              op: 'EQUAL',
              value: toCloudFirestoreValue(businessId),
            },
          },
          limit: 2500,
        },
        fallbackBearerToken
      );

      if (singleQueryRes.ok) {
        rawDocs = singleQueryRes.docs.map((d) => d.data);
      } else if (singleQueryRes.quotaExhausted || getServerFirestoreQuotaStatus().active) {
        const q = getServerFirestoreQuotaStatus();
        return {
          ok: false,
          warmedCount: 0,
          quotaExhausted: true,
          retryAfterSeconds: singleQueryRes.retryAfterSeconds ?? q.retryAfterSeconds,
          error: singleQueryRes.error || 'Firestore quota exceeded while warming R2 catalog mirror.',
        };
      } else {
        const legacyDocs = await queryCloudDocs('products', 'businessId', businessId, 2500).catch(() => []);
        if (legacyDocs.length === 0 && getServerFirestoreQuotaStatus().active) {
          const q = getServerFirestoreQuotaStatus();
          return {
            ok: false,
            warmedCount: 0,
            quotaExhausted: true,
            retryAfterSeconds: q.retryAfterSeconds,
            error: 'Firestore quota exceeded while warming R2 catalog mirror.',
          };
        }
        if (legacyDocs.length === 0 && !singleQueryRes.ok) {
          return {
            ok: false,
            warmedCount: 0,
            error: singleQueryRes.error || activeQueryRes.error || 'Firestore product search unavailable.',
          };
        }
        rawDocs = legacyDocs;
      }
    }

    const activeProducts = rawDocs
      .map(stripFirestoreSearchArrays)
      .filter((p) => p?.id && p.businessId === businessId && !p.isDeleted);

    if (activeProducts.length === 0) {
      coldWarmEmptyCheckedAt.set(businessId, Date.now());
    } else {
      coldWarmEmptyCheckedAt.delete(businessId);
    }

    await upsertR2InventoryMirrorSnapshot({
      businessId,
      products: activeProducts,
      replaceCatalog: true,
      source: 'server_firestore_warm',
    });

    return {
      ok: true,
      warmedCount: activeProducts.length,
    };
  })();

  coldWarmInFlight.set(businessId, task);
  try {
    return await task;
  } finally {
    coldWarmInFlight.delete(businessId);
  }
}

/**
 * R2-first server product search.
 * Eliminates Firestore `searchTokens` array queries and backfills:
 * 1) Search the R2 catalog mirror directly (0 Firestore reads on warm stores).
 * 2) On cold store miss (no R2 mirror snapshot yet), warm R2 once from Firestore then search R2.
 */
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
      mode: 'r2_mirror',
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
  const offset = cursor ? cursor.offset : 0;

  // 1. Primary path: search Cloudflare R2 / in-memory catalog mirror (0 Firestore reads)
  let r2Res = await searchR2InventoryMirror({
    businessId,
    query: rawQuery,
    category,
    locationId,
    inStockOnly,
    codeOnly,
    pageSize,
    offset,
  });

  if (r2Res.found) {
    const quota = getServerFirestoreQuotaStatus();
    return {
      ok: true,
      products: r2Res.products.map(stripFirestoreSearchArrays),
      nextCursor:
        r2Res.hasMore && r2Res.nextOffset !== null
          ? encodeSearchCursor({ mode: 'r2_mirror', offset: r2Res.nextOffset })
          : null,
      hasMore: r2Res.hasMore,
      backfilledCount: 0,
      mode: 'r2_mirror',
      source: 'r2_mirror',
      quotaExhausted: quota.active,
      retryAfterSeconds: quota.active ? quota.retryAfterSeconds : undefined,
      mirrorUpdatedAt: r2Res.updatedAt,
    };
  }

  // 2. Cold store miss: warm R2 mirror once from Firestore, then search R2
  const warmRes = await warmR2MirrorOnceFromFirestore(businessId, params.fallbackBearerToken);
  r2Res = await searchR2InventoryMirror({
    businessId,
    query: rawQuery,
    category,
    locationId,
    inStockOnly,
    codeOnly,
    pageSize,
    offset,
  });

  if (r2Res.found) {
    const quota = getServerFirestoreQuotaStatus();
    return {
      ok: true,
      products: r2Res.products.map(stripFirestoreSearchArrays),
      nextCursor:
        r2Res.hasMore && r2Res.nextOffset !== null
          ? encodeSearchCursor({ mode: 'r2_mirror', offset: r2Res.nextOffset })
          : null,
      hasMore: r2Res.hasMore,
      backfilledCount: 0,
      mode: 'r2_mirror',
      source: 'r2_mirror',
      quotaExhausted: quota.active,
      retryAfterSeconds: quota.active ? quota.retryAfterSeconds : undefined,
      mirrorUpdatedAt: r2Res.updatedAt,
    };
  }

  if (warmRes.ok) {
    return {
      ok: true,
      products: [],
      nextCursor: null,
      hasMore: false,
      backfilledCount: 0,
      mode: 'r2_mirror',
      source: 'r2_mirror',
    };
  }

  const quota = getServerFirestoreQuotaStatus();
  return {
    ok: false,
    products: [],
    nextCursor: null,
    hasMore: false,
    backfilledCount: 0,
    mode: 'r2_mirror',
    source: 'r2_mirror',
    quotaExhausted: Boolean(warmRes.quotaExhausted || quota.active),
    retryAfterSeconds:
      warmRes.retryAfterSeconds ?? (quota.active ? quota.retryAfterSeconds : undefined),
    error:
      warmRes.error ||
      (quota.active
        ? 'Firestore quota exhausted and R2 inventory mirror is not populated yet.'
        : 'Product catalog mirror is unavailable right now.'),
  };
}
