import {
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';

export type TenantDirtyScope =
  | 'catalog'
  | 'transactions'
  | 'business'
  | 'locations'
  | 'staff'
  | 'ops'
  | 'all';

export interface TenantDirtyStamp {
  version: 1;
  businessId: string;
  dirtyVersion: number;
  lastChangeAt: string;
  lastReason: string;
  scopes: Partial<Record<Exclude<TenantDirtyScope, 'all'>, string>>;
}

export interface TenantDirtyBumpEvent {
  businessId: string;
  dirtyVersion: number;
  lastChangeAt: string;
  scopes: TenantDirtyScope[];
  reason: string;
}

const MAX_CACHED_STAMPS = 600;
const stampMemoryCache = new Map<
  string,
  { stamp: TenantDirtyStamp; loadedAtMs: number }
>();
const inFlightReads = new Map<string, Promise<TenantDirtyStamp>>();
const writeChains = new Map<string, Promise<TenantDirtyStamp>>();
const bumpObservers = new Set<(event: TenantDirtyBumpEvent) => void>();

export function onTenantDirtyStampBump(
  observer: (event: TenantDirtyBumpEvent) => void
): () => void {
  bumpObservers.add(observer);
  return () => {
    bumpObservers.delete(observer);
  };
}

function notifyBumpObservers(event: TenantDirtyBumpEvent): void {
  for (const observer of bumpObservers) {
    try {
      observer(event);
    } catch {
      // non-fatal observer error
    }
  }
}

export function buildTenantDirtyStampR2Key(businessId: string): string {
  const safeBiz = sanitizeBusinessIdForR2(businessId);
  return `${safeBiz}/sync/dirty-stamp.json`;
}

function setMemoryStamp(businessId: string, stamp: TenantDirtyStamp): void {
  if (stampMemoryCache.size >= MAX_CACHED_STAMPS && !stampMemoryCache.has(businessId)) {
    const oldestKey = stampMemoryCache.keys().next().value;
    if (oldestKey) stampMemoryCache.delete(oldestKey);
  }
  stampMemoryCache.set(businessId, {
    stamp,
    loadedAtMs: Date.now(),
  });
}

function createInitialStamp(businessId: string, reason = 'init'): TenantDirtyStamp {
  const nowIso = new Date().toISOString();
  return {
    version: 1,
    businessId,
    dirtyVersion: 1,
    lastChangeAt: nowIso,
    lastReason: reason,
    scopes: {},
  };
}

function normalizeStampFromRaw(
  businessId: string,
  raw: any
): TenantDirtyStamp | null {
  if (!raw || typeof raw !== 'object') return null;
  const ver = Number(raw.dirtyVersion);
  if (!Number.isFinite(ver) || ver < 1) return null;
  const lastChangeAt =
    typeof raw.lastChangeAt === 'string' && raw.lastChangeAt.trim()
      ? raw.lastChangeAt.trim()
      : new Date().toISOString();
  const rawScopes =
    raw.scopes && typeof raw.scopes === 'object' ? (raw.scopes as Record<string, any>) : {};
  const scopes: TenantDirtyStamp['scopes'] = {};
  for (const key of ['catalog', 'transactions', 'business', 'locations', 'staff', 'ops'] as const) {
    if (typeof rawScopes[key] === 'string' && rawScopes[key].trim()) {
      scopes[key] = rawScopes[key].trim();
    }
  }
  return {
    version: 1,
    businessId,
    dirtyVersion: Math.floor(ver),
    lastChangeAt,
    lastReason: typeof raw.lastReason === 'string' && raw.lastReason.trim()
      ? raw.lastReason.trim().slice(0, 80)
      : 'r2_hydrated',
    scopes,
  };
}

function serializeStampWrite<T>(businessId: string, op: () => Promise<T>): Promise<T> {
  const prev = writeChains.get(businessId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(op);
  writeChains.set(businessId, next as Promise<TenantDirtyStamp>);
  return next.finally(() => {
    if (writeChains.get(businessId) === next) {
      writeChains.delete(businessId);
    }
  });
}

/**
 * Reads the current dirtyVersion/lastChangeAt stamp from RAM first,
 * falling back to Cloudflare R2 on cold server boot (0 Firestore reads).
 */
export async function getTenantDirtyStamp(businessId: string): Promise<TenantDirtyStamp> {
  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return createInitialStamp(String(businessId || '').trim() || 'invalid', 'invalid_tenant');
  }

  const cached = stampMemoryCache.get(cleanBizId);
  if (cached) {
    return cached.stamp;
  }

  const inflight = inFlightReads.get(cleanBizId);
  if (inflight) {
    return inflight;
  }

  const task = (async (): Promise<TenantDirtyStamp> => {
    try {
      if (getR2ConfigStatus().configured) {
        const key = buildTenantDirtyStampR2Key(cleanBizId);
        const r2Raw = await getJsonFromR2<TenantDirtyStamp>(key).catch(() => null);
        // Re-check RAM in case a concurrent bump completed while R2 read was in flight
        const postReadMem = stampMemoryCache.get(cleanBizId);
        if (postReadMem) {
          return postReadMem.stamp;
        }
        const normalized = normalizeStampFromRaw(cleanBizId, r2Raw);
        if (normalized) {
          setMemoryStamp(cleanBizId, normalized);
          return normalized;
        }
      }

      const postCheckMem = stampMemoryCache.get(cleanBizId);
      if (postCheckMem) {
        return postCheckMem.stamp;
      }

      const initial = createInitialStamp(cleanBizId, 'cold_init');
      setMemoryStamp(cleanBizId, initial);
      return initial;
    } finally {
      inFlightReads.delete(cleanBizId);
    }
  })();

  inFlightReads.set(cleanBizId, task);
  return task;
}

/**
 * Atomically increments a tenant's monotonic dirtyVersion in RAM, notifies SSE listeners,
 * and persists the updated stamp to Cloudflare R2.
 */
export async function bumpTenantDirtyStamp(params: {
  businessId: string;
  scopes?: TenantDirtyScope[];
  reason?: string;
}): Promise<TenantDirtyStamp> {
  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(params.businessId);
  } catch {
    return createInitialStamp(String(params.businessId || '').trim() || 'invalid', 'invalid_tenant');
  }

  const rawScopes = Array.isArray(params.scopes) && params.scopes.length > 0
    ? params.scopes
    : (['all'] as TenantDirtyScope[]);
  const validScopeSet = new Set<TenantDirtyScope>([
    'catalog',
    'transactions',
    'business',
    'locations',
    'staff',
    'ops',
    'all',
  ]);
  const cleanScopes = Array.from(
    new Set(rawScopes.filter((s) => validScopeSet.has(s)))
  );
  if (cleanScopes.length === 0) cleanScopes.push('all');

  const cleanReason = String(params.reason || 'mutation')
    .trim()
    .slice(0, 80) || 'mutation';

  return serializeStampWrite(cleanBizId, async () => {
    const current = await getTenantDirtyStamp(cleanBizId);
    const nowIso = new Date().toISOString();
    const nextScopes: TenantDirtyStamp['scopes'] = { ...(current.scopes || {}) };
    for (const s of cleanScopes) {
      if (s === 'all') {
        nextScopes.catalog = nowIso;
        nextScopes.transactions = nowIso;
        nextScopes.business = nowIso;
        nextScopes.locations = nowIso;
        nextScopes.staff = nowIso;
        nextScopes.ops = nowIso;
      } else {
        nextScopes[s] = nowIso;
      }
    }

    const nextStamp: TenantDirtyStamp = {
      version: 1,
      businessId: cleanBizId,
      dirtyVersion: Math.max(2, current.dirtyVersion + 1),
      lastChangeAt: nowIso,
      lastReason: cleanReason,
      scopes: nextScopes,
    };

    // Update RAM immediately so follow-up sync-pull checks see the bumped version right away
    setMemoryStamp(cleanBizId, nextStamp);

    // Push invalidation over SSE and invalidate any local caches immediately
    notifyBumpObservers({
      businessId: cleanBizId,
      dirtyVersion: nextStamp.dirtyVersion,
      lastChangeAt: nextStamp.lastChangeAt,
      scopes: cleanScopes,
      reason: cleanReason,
    });

    // Persist asynchronously/durably to Cloudflare R2
    if (getR2ConfigStatus().configured) {
      try {
        await putJsonToR2({
          objectKey: buildTenantDirtyStampR2Key(cleanBizId),
          data: nextStamp,
          cacheControl: 'private, no-store, max-age=0',
        });
      } catch {
        // Non-fatal: RAM remains authoritative for this instance
      }
    }

    return nextStamp;
  });
}

export function clearTenantDirtyStampCacheForTesting(): void {
  stampMemoryCache.clear();
  inFlightReads.clear();
  writeChains.clear();
}
