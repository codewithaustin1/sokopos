import {
  getCloudDocWithMeta,
  getServerFirestoreQuotaStatus,
} from './cloudStateStore';
import {
  deleteJsonFromR2,
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';
import { onTenantDirtyStampBump } from './tenantSyncStamp';

export const BUSINESS_STATUS_TTL_MS = 5 * 60 * 1000;
const MAX_CACHED_STATUS_TENANTS = 600;

export interface CachedBusinessStatusEntry {
  version: 1;
  businessId: string;
  exists: boolean;
  status: 'active' | 'suspended';
  checkedAtMs: number;
  updatedAt: string;
}

export interface BusinessStatusLookupResult {
  ok: boolean;
  exists: boolean;
  status: 'active' | 'suspended';
  source: 'ram' | 'r2' | 'firestore' | 'demo';
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
}

const statusMemoryCache = new Map<string, CachedBusinessStatusEntry>();
const inFlightReads = new Map<string, Promise<BusinessStatusLookupResult>>();

export function buildBusinessStatusR2Key(businessId: string): string {
  const safeBiz = sanitizeBusinessIdForR2(businessId);
  return `${safeBiz}/sync/business-status.json`;
}

function setMemoryStatus(businessId: string, entry: CachedBusinessStatusEntry): void {
  if (
    statusMemoryCache.size >= MAX_CACHED_STATUS_TENANTS &&
    !statusMemoryCache.has(businessId)
  ) {
    const oldestKey = statusMemoryCache.keys().next().value;
    if (oldestKey) statusMemoryCache.delete(oldestKey);
  }
  statusMemoryCache.set(businessId, entry);
}

function normalizeEntryFromR2(
  businessId: string,
  raw: any
): CachedBusinessStatusEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const checkedAtMs = Number(raw.checkedAtMs);
  if (!Number.isFinite(checkedAtMs) || checkedAtMs <= 0) return null;
  return {
    version: 1,
    businessId,
    exists: Boolean(raw.exists),
    status: raw.status === 'suspended' ? 'suspended' : 'active',
    checkedAtMs,
    updatedAt:
      typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt.trim()
        : new Date(checkedAtMs).toISOString(),
  };
}

/**
 * Checks whether a business is suspended using a 5-minute RAM -> Cloudflare R2 -> Firestore cache hierarchy,
 * eliminating per-checkout Firestore reads on `businesses/{id}`.
 */
export async function getCachedBusinessStatus(
  businessId: string,
  options: { fallbackBearerToken?: string; bypassCache?: boolean } = {}
): Promise<BusinessStatusLookupResult> {
  const rawBiz = String(businessId || '').trim();
  if (rawBiz === 'biz-demo') {
    return { ok: true, exists: true, status: 'active', source: 'demo' };
  }

  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(rawBiz);
  } catch {
    return { ok: false, exists: false, status: 'active', source: 'firestore' };
  }

  const nowMs = Date.now();
  if (!options.bypassCache) {
    const cached = statusMemoryCache.get(cleanBizId);
    if (cached && nowMs - cached.checkedAtMs < BUSINESS_STATUS_TTL_MS) {
      return {
        ok: true,
        exists: cached.exists,
        status: cached.status,
        source: 'ram',
      };
    }
  }

  const inflight = !options.bypassCache ? inFlightReads.get(cleanBizId) : undefined;
  if (inflight) {
    return inflight;
  }

  const task = (async (): Promise<BusinessStatusLookupResult> => {
    try {
      const checkNow = Date.now();
      if (!options.bypassCache && getR2ConfigStatus().configured) {
        const key = buildBusinessStatusR2Key(cleanBizId);
        const r2Raw = await getJsonFromR2<CachedBusinessStatusEntry>(key).catch(() => null);
        // Re-check RAM in case an invalidation or write-through occurred while R2 read was in flight
        const ramAfterR2 = statusMemoryCache.get(cleanBizId);
        if (ramAfterR2 && checkNow - ramAfterR2.checkedAtMs < BUSINESS_STATUS_TTL_MS) {
          return {
            ok: true,
            exists: ramAfterR2.exists,
            status: ramAfterR2.status,
            source: 'ram',
          };
        }
        const normalizedR2 = normalizeEntryFromR2(cleanBizId, r2Raw);
        if (normalizedR2 && checkNow - normalizedR2.checkedAtMs < BUSINESS_STATUS_TTL_MS) {
          setMemoryStatus(cleanBizId, normalizedR2);
          return {
            ok: true,
            exists: normalizedR2.exists,
            status: normalizedR2.status,
            source: 'r2',
          };
        }
      }

      const bizMeta = await getCloudDocWithMeta(
        'businesses',
        cleanBizId,
        options.fallbackBearerToken
      );
      if (bizMeta === null) {
        const quota = getServerFirestoreQuotaStatus();
        return {
          ok: false,
          exists: false,
          status: 'active',
          source: 'firestore',
          quotaExhausted: quota.active,
          retryAfterSeconds: quota.active ? quota.retryAfterSeconds : undefined,
        };
      }

      const resolvedStatus: 'active' | 'suspended' =
        bizMeta.exists && bizMeta.data?.status === 'suspended' ? 'suspended' : 'active';
      const entry: CachedBusinessStatusEntry = {
        version: 1,
        businessId: cleanBizId,
        exists: bizMeta.exists,
        status: resolvedStatus,
        checkedAtMs: Date.now(),
        updatedAt: new Date().toISOString(),
      };
      setMemoryStatus(cleanBizId, entry);

      if (getR2ConfigStatus().configured) {
        void putJsonToR2({
          objectKey: buildBusinessStatusR2Key(cleanBizId),
          data: entry,
          cacheControl: 'private, no-store, max-age=0',
        }).catch(() => {});
      }

      return {
        ok: true,
        exists: bizMeta.exists,
        status: resolvedStatus,
        source: 'firestore',
      };
    } finally {
      inFlightReads.delete(cleanBizId);
    }
  })();

  if (!options.bypassCache) {
    inFlightReads.set(cleanBizId, task);
  }
  return task;
}

/**
 * Write-through cache update used after subscription activation or Super Admin status changes.
 */
export async function setCachedBusinessStatus(
  businessId: string,
  status: 'active' | 'suspended',
  exists = true
): Promise<void> {
  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return;
  }

  const entry: CachedBusinessStatusEntry = {
    version: 1,
    businessId: cleanBizId,
    exists,
    status: status === 'suspended' ? 'suspended' : 'active',
    checkedAtMs: Date.now(),
    updatedAt: new Date().toISOString(),
  };
  setMemoryStatus(cleanBizId, entry);

  if (getR2ConfigStatus().configured) {
    try {
      await putJsonToR2({
        objectKey: buildBusinessStatusR2Key(cleanBizId),
        data: entry,
        cacheControl: 'private, no-store, max-age=0',
      });
    } catch {
      // non-fatal
    }
  }
}

/**
 * Immediately clears a tenant's cached status from RAM and R2 so the next check fetches fresh state.
 */
export async function invalidateCachedBusinessStatus(businessId: string): Promise<void> {
  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return;
  }

  statusMemoryCache.delete(cleanBizId);
  inFlightReads.delete(cleanBizId);

  if (getR2ConfigStatus().configured) {
    try {
      await deleteJsonFromR2(buildBusinessStatusR2Key(cleanBizId));
    } catch {
      // non-fatal
    }
  }
}

onTenantDirtyStampBump((event) => {
  if (event.scopes.includes('business') || event.scopes.includes('all')) {
    statusMemoryCache.delete(event.businessId);
    inFlightReads.delete(event.businessId);
    if (getR2ConfigStatus().configured) {
      void deleteJsonFromR2(buildBusinessStatusR2Key(event.businessId)).catch(() => {});
    }
  }
});

export function clearBusinessStatusCacheForTesting(): void {
  statusMemoryCache.clear();
  inFlightReads.clear();
}
