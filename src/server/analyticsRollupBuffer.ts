import {
  CloudBatchWriteItem,
  commitCloudBatch,
} from './cloudStateStore';
import {
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';

export const ROLLUP_NUMERIC_FIELDS = [
  'grossSales',
  'refundsTotal',
  'discountsTotal',
  'netSales',
  'taxTotal',
  'cogsTotal',
  'grossProfit',
  'operatingExpenses',
  'transactionCount',
  'unitsSold',
  'mpesaTotal',
  'cashTotal',
  'cardTotal',
  'storeCreditTotal',
  'loyaltyPointsTotal',
  'uncostedRevenue',
] as const;

export type RollupNumericField = (typeof ROLLUP_NUMERIC_FIELDS)[number];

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

export interface RollupDeltaInput {
  id?: string;
  businessId: string;
  locationId: string;
  locationName?: string;
  dateKey: string;
  updatedAt?: string;
  grossSales?: number;
  refundsTotal?: number;
  discountsTotal?: number;
  netSales?: number;
  taxTotal?: number;
  cogsTotal?: number;
  grossProfit?: number;
  operatingExpenses?: number;
  transactionCount?: number;
  unitsSold?: number;
  mpesaTotal?: number;
  cashTotal?: number;
  cardTotal?: number;
  storeCreditTotal?: number;
  loyaltyPointsTotal?: number;
  uncostedRevenue?: number;
}

interface PersistedRollupBufferDoc {
  version: 1;
  businessId: string;
  updatedAt: string;
  buckets: BufferedRollupDelta[];
}

const FLUSH_THRESHOLD_BUCKETS = 15;
const FLUSH_THRESHOLD_TX_COUNT = 25;
const DEFAULT_FLUSH_INTERVAL_MS = 30_000;

const tenantBuffers = new Map<string, Map<string, BufferedRollupDelta>>();
const hydratedTenants = new Set<string>();
const hydrateInFlight = new Map<string, Promise<void>>();
const r2WriteChains = new Map<string, Promise<void>>();
const flushInFlight = new Map<string, Promise<{ flushedDocs: number; remainingDocs: number; ok: boolean }>>();

let backgroundFlusherTimer: ReturnType<typeof setInterval> | null = null;
let backgroundFlushTickInFlight = false;

function roundNum(value: unknown): number {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function buildRollupDocId(
  businessId: string,
  locationId: string,
  dateKey: string
): string {
  return `${businessId}__${locationId}__${dateKey}`;
}

export function buildRollupBufferR2Key(businessId: string): string {
  const safeBiz = sanitizeBusinessIdForR2(businessId);
  return `${safeBiz}/sync/rollup-buffer.json`;
}

function getOrCreateTenantBucketMap(businessId: string): Map<string, BufferedRollupDelta> {
  let map = tenantBuffers.get(businessId);
  if (!map) {
    map = new Map<string, BufferedRollupDelta>();
    tenantBuffers.set(businessId, map);
  }
  return map;
}

function hasNonZeroDelta(bucket: BufferedRollupDelta): boolean {
  for (const field of ROLLUP_NUMERIC_FIELDS) {
    if (Math.abs(Number(bucket[field] || 0)) > 0.0001) {
      return true;
    }
  }
  return false;
}

function createEmptyBucket(params: {
  id: string;
  businessId: string;
  locationId: string;
  locationName: string;
  dateKey: string;
  updatedAt: string;
}): BufferedRollupDelta {
  return {
    id: params.id,
    businessId: params.businessId,
    locationId: params.locationId,
    locationName: params.locationName || 'Main Branch',
    dateKey: params.dateKey,
    updatedAt: params.updatedAt,
    grossSales: 0,
    refundsTotal: 0,
    discountsTotal: 0,
    netSales: 0,
    taxTotal: 0,
    cogsTotal: 0,
    grossProfit: 0,
    operatingExpenses: 0,
    transactionCount: 0,
    unitsSold: 0,
    mpesaTotal: 0,
    cashTotal: 0,
    cardTotal: 0,
    storeCreditTotal: 0,
    loyaltyPointsTotal: 0,
    uncostedRevenue: 0,
  };
}

function addDeltaIntoBucket(
  target: BufferedRollupDelta,
  input: RollupDeltaInput
): BufferedRollupDelta {
  if (input.locationName && String(input.locationName).trim()) {
    target.locationName = String(input.locationName).trim().slice(0, 160);
  }
  if (input.updatedAt && String(input.updatedAt) > target.updatedAt) {
    target.updatedAt = String(input.updatedAt);
  }
  for (const field of ROLLUP_NUMERIC_FIELDS) {
    const delta = Number(input[field] || 0);
    if (Number.isFinite(delta) && delta !== 0) {
      target[field] = roundNum(target[field] + delta);
    }
  }
  return target;
}

function serializeR2BufferOp(businessId: string, op: () => Promise<void>): Promise<void> {
  const prev = r2WriteChains.get(businessId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(op);
  r2WriteChains.set(businessId, next);
  return next.finally(() => {
    if (r2WriteChains.get(businessId) === next) {
      r2WriteChains.delete(businessId);
    }
  });
}

async function persistTenantRollupBufferToR2(businessId: string): Promise<void> {
  if (!getR2ConfigStatus().configured) return;
  return serializeR2BufferOp(businessId, async () => {
    const map = tenantBuffers.get(businessId);
    const buckets = map
      ? Array.from(map.values())
          .filter((b) => hasNonZeroDelta(b))
          .map((b) => ({ ...b }))
      : [];
    const payload: PersistedRollupBufferDoc = {
      version: 1,
      businessId,
      updatedAt: new Date().toISOString(),
      buckets,
    };
    await putJsonToR2({
      objectKey: buildRollupBufferR2Key(businessId),
      data: payload,
      cacheControl: 'private, no-store, max-age=0',
    }).catch(() => {});
  });
}

export async function hydrateTenantRollupBuffer(businessId: string): Promise<void> {
  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return;
  }
  if (hydratedTenants.has(cleanBizId)) return;
  const inflight = hydrateInFlight.get(cleanBizId);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      if (!getR2ConfigStatus().configured) {
        hydratedTenants.add(cleanBizId);
        return;
      }
      const key = buildRollupBufferR2Key(cleanBizId);
      const doc = await getJsonFromR2<PersistedRollupBufferDoc>(key).catch(() => null);
      if (doc && Array.isArray(doc.buckets)) {
        const map = getOrCreateTenantBucketMap(cleanBizId);
        for (const raw of doc.buckets) {
          if (!raw || !raw.locationId || !raw.dateKey) continue;
          const docId =
            raw.id || buildRollupDocId(cleanBizId, String(raw.locationId), String(raw.dateKey));
          const existing =
            map.get(docId) ||
            createEmptyBucket({
              id: docId,
              businessId: cleanBizId,
              locationId: String(raw.locationId),
              locationName: String(raw.locationName || 'Main Branch'),
              dateKey: String(raw.dateKey),
              updatedAt: String(raw.updatedAt || new Date().toISOString()),
            });
          addDeltaIntoBucket(existing, raw);
          if (hasNonZeroDelta(existing)) {
            map.set(docId, existing);
          }
        }
      }
      hydratedTenants.add(cleanBizId);
    } finally {
      hydrateInFlight.delete(cleanBizId);
    }
  })();

  hydrateInFlight.set(cleanBizId, task);
  return task;
}

/**
 * Buffers an additive BI daily rollup delta in RAM and Cloudflare R2, eliminating
 * per-receipt Firestore rollup reads and hot-document contention during checkouts.
 */
export async function recordRollupDelta(
  input: RollupDeltaInput,
  options: { fallbackBearerToken?: string; waitForR2?: boolean } = {}
): Promise<BufferedRollupDelta> {
  const cleanBizId = sanitizeBusinessIdForR2(input.businessId);
  await hydrateTenantRollupBuffer(cleanBizId);

  const nowIso = input.updatedAt || new Date().toISOString();
  const docId = input.id || buildRollupDocId(cleanBizId, input.locationId, input.dateKey);
  const map = getOrCreateTenantBucketMap(cleanBizId);
  const bucket =
    map.get(docId) ||
    createEmptyBucket({
      id: docId,
      businessId: cleanBizId,
      locationId: input.locationId,
      locationName: String(input.locationName || 'Main Branch'),
      dateKey: input.dateKey,
      updatedAt: nowIso,
    });

  bucket.updatedAt = nowIso;
  addDeltaIntoBucket(bucket, { ...input, updatedAt: nowIso });
  map.set(docId, bucket);

  const singleDeltaCopy: BufferedRollupDelta = createEmptyBucket({
    id: docId,
    businessId: cleanBizId,
    locationId: input.locationId,
    locationName: bucket.locationName,
    dateKey: input.dateKey,
    updatedAt: nowIso,
  });
  addDeltaIntoBucket(singleDeltaCopy, { ...input, updatedAt: nowIso });

  const persistTask = persistTenantRollupBufferToR2(cleanBizId);
  if (options.waitForR2) {
    await persistTask;
  } else {
    void persistTask;
  }

  // Trigger early non-blocking flush if a tenant accumulates high buffered volume
  let totalBufferedTxs = 0;
  for (const b of map.values()) {
    totalBufferedTxs += Math.max(0, Number(b.transactionCount || 0));
  }
  if (map.size >= FLUSH_THRESHOLD_BUCKETS || totalBufferedTxs >= FLUSH_THRESHOLD_TX_COUNT) {
    void flushTenantRollupDeltas(cleanBizId, options.fallbackBearerToken);
  }

  return singleDeltaCopy;
}

export function buildRollupIncrementBatchWrite(
  bucket: BufferedRollupDelta,
  nowIso = new Date().toISOString()
): CloudBatchWriteItem {
  return {
    collection: 'analytics_daily_rollups',
    docId: bucket.id,
    data: {
      id: bucket.id,
      businessId: bucket.businessId,
      locationId: bucket.locationId,
      locationName: String(bucket.locationName || 'Main Branch').slice(0, 160),
      dateKey: bucket.dateKey,
      updatedAt: nowIso,
    },
    updateMask: ['id', 'businessId', 'locationId', 'locationName', 'dateKey', 'updatedAt'],
    updateTransforms: ROLLUP_NUMERIC_FIELDS.map((field) => ({
      fieldPath: field,
      increment: roundNum(bucket[field]),
    })),
  };
}

/**
 * Flushes buffered daily BI rollup deltas for a tenant to Firestore using additive
 * FieldTransform increments (`updateTransforms`), then clears only the committed deltas.
 */
export async function flushTenantRollupDeltas(
  businessId: string,
  fallbackBearerToken?: string
): Promise<{ flushedDocs: number; remainingDocs: number; ok: boolean }> {
  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return { flushedDocs: 0, remainingDocs: 0, ok: false };
  }

  const activeFlush = flushInFlight.get(cleanBizId);
  if (activeFlush) return activeFlush;

  const task = (async () => {
    await hydrateTenantRollupBuffer(cleanBizId);
    const map = tenantBuffers.get(cleanBizId);
    if (!map || map.size === 0) {
      return { flushedDocs: 0, remainingDocs: 0, ok: true };
    }

    const snapshots: BufferedRollupDelta[] = [];
    for (const bucket of map.values()) {
      if (hasNonZeroDelta(bucket)) {
        snapshots.push({ ...bucket });
      }
    }
    if (snapshots.length === 0) {
      map.clear();
      await persistTenantRollupBufferToR2(cleanBizId);
      return { flushedDocs: 0, remainingDocs: 0, ok: true };
    }

    const nowIso = new Date().toISOString();
    let flushedDocs = 0;
    let allOk = true;
    const CHUNK_SIZE = 400;

    for (let i = 0; i < snapshots.length; i += CHUNK_SIZE) {
      const chunk = snapshots.slice(i, i + CHUNK_SIZE);
      const writes = chunk.map((b) => buildRollupIncrementBatchWrite(b, nowIso));
      const commitRes = await commitCloudBatch(writes, fallbackBearerToken);
      if (!commitRes.ok) {
        allOk = false;
        break;
      }
      flushedDocs += chunk.length;

      // Subtract exact flushed deltas so concurrent checkouts occurring during flush are preserved
      const liveMap = getOrCreateTenantBucketMap(cleanBizId);
      for (const flushed of chunk) {
        const current = liveMap.get(flushed.id);
        if (!current) continue;
        for (const field of ROLLUP_NUMERIC_FIELDS) {
          current[field] = roundNum(current[field] - flushed[field]);
        }
        if (!hasNonZeroDelta(current)) {
          liveMap.delete(flushed.id);
        }
      }
    }

    await persistTenantRollupBufferToR2(cleanBizId);
    const remainingDocs = tenantBuffers.get(cleanBizId)?.size || 0;
    return { flushedDocs, remainingDocs, ok: allOk };
  })().finally(() => {
    flushInFlight.delete(cleanBizId);
  });

  flushInFlight.set(cleanBizId, task);
  return task;
}

export async function flushAllRollupDeltas(): Promise<{
  tenantsAttempted: number;
  flushedDocs: number;
  remainingDocs: number;
}> {
  const businessIds = Array.from(tenantBuffers.keys());
  let flushedDocs = 0;
  let remainingDocs = 0;
  for (const bizId of businessIds) {
    const res = await flushTenantRollupDeltas(bizId).catch(() => ({
      flushedDocs: 0,
      remainingDocs: tenantBuffers.get(bizId)?.size || 0,
      ok: false,
    }));
    flushedDocs += res.flushedDocs;
    remainingDocs += res.remainingDocs;
  }
  return {
    tenantsAttempted: businessIds.length,
    flushedDocs,
    remainingDocs,
  };
}

export async function getBufferedRollupDeltas(
  businessId: string
): Promise<BufferedRollupDelta[]> {
  let cleanBizId: string;
  try {
    cleanBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return [];
  }
  await hydrateTenantRollupBuffer(cleanBizId);
  const map = tenantBuffers.get(cleanBizId);
  if (!map) return [];
  return Array.from(map.values())
    .filter((b) => hasNonZeroDelta(b))
    .map((b) => ({ ...b }));
}

export async function mergeRollupsWithBufferedDeltas(
  businessId: string,
  baseRollups: Record<string, any>[]
): Promise<Record<string, any>[]> {
  const pending = await getBufferedRollupDeltas(businessId);
  const map = new Map<string, Record<string, any>>();
  for (const r of baseRollups || []) {
    if (!r || !r.id) continue;
    map.set(String(r.id), { ...r });
  }
  for (const delta of pending) {
    const existing = map.get(delta.id);
    if (!existing) {
      map.set(delta.id, { ...delta });
    } else {
      const merged: Record<string, any> = {
        ...existing,
        updatedAt:
          String(delta.updatedAt || '') > String(existing.updatedAt || '')
            ? delta.updatedAt
            : existing.updatedAt,
      };
      for (const field of ROLLUP_NUMERIC_FIELDS) {
        merged[field] = roundNum(Number(existing[field] || 0) + Number(delta[field] || 0));
      }
      map.set(delta.id, merged);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    String(b.dateKey || '').localeCompare(String(a.dateKey || ''))
  );
}

export function startRollupBufferFlusher(intervalMs = DEFAULT_FLUSH_INTERVAL_MS): () => void {
  if (backgroundFlusherTimer) {
    clearInterval(backgroundFlusherTimer);
    backgroundFlusherTimer = null;
  }
  const safeInterval = Math.max(5_000, intervalMs);
  backgroundFlusherTimer = setInterval(() => {
    if (backgroundFlushTickInFlight) return;
    backgroundFlushTickInFlight = true;
    void flushAllRollupDeltas()
      .catch(() => {})
      .finally(() => {
        backgroundFlushTickInFlight = false;
      });
  }, safeInterval);
  if (typeof (backgroundFlusherTimer as any).unref === 'function') {
    (backgroundFlusherTimer as any).unref();
  }
  return () => {
    if (backgroundFlusherTimer) {
      clearInterval(backgroundFlusherTimer);
      backgroundFlusherTimer = null;
    }
  };
}

export function clearRollupBufferForTesting(): void {
  tenantBuffers.clear();
  hydratedTenants.clear();
  hydrateInFlight.clear();
  r2WriteChains.clear();
  flushInFlight.clear();
}
