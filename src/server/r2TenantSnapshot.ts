import crypto from 'crypto';
import type {
  TenantR2SnapshotArchive,
  TenantR2SnapshotCounts,
  TenantR2SnapshotData,
  TenantR2SnapshotSummary,
  TenantR2SnapshotTrigger,
} from '../types/storage';
import {
  deleteJsonFromR2,
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';

export const TENANT_SNAPSHOT_SALES_WINDOW_DAYS = 90;
export const MAX_TENANT_SNAPSHOTS_RETAINED = 20;
export const MAX_TENANT_SNAPSHOT_BYTES = 20 * 1024 * 1024; // 20 MB ceiling per snapshot

const SAFE_SNAPSHOT_ID_REGEX = /^[a-zA-Z0-9_-]{4,100}$/;

const SECRET_FIELD_PATTERNS = [
  /^pin$/i,
  /pinHash/i,
  /pinSalt/i,
  /password/i,
  /passcode/i,
  /secret/i,
  /apiKey/i,
  /privateKey/i,
  /accessToken/i,
  /refreshToken/i,
  /authToken/i,
  /bearerToken/i,
  /webhookSecret/i,
  /consumerKey/i,
  /consumerSecret/i,
  /passkey/i,
  /clientSecret/i,
  /encryptionKey/i,
];

function isSecretFieldName(key: string): boolean {
  return SECRET_FIELD_PATTERNS.some((re) => re.test(key));
}

function stripSecretsDeep(value: any, depth = 0): any {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item, depth + 1));
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSecretFieldName(k)) continue;
    out[k] = stripSecretsDeep(v, depth + 1);
  }
  return out;
}

export function sanitizeSnapshotIdForR2(snapshotId: unknown): string {
  const clean = String(snapshotId || '').trim();
  if (!clean || clean.includes('..') || !SAFE_SNAPSHOT_ID_REGEX.test(clean)) {
    throw new Error('Invalid snapshotId format.');
  }
  return clean;
}

export function buildTenantSnapshotIndexKey(businessId: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  return `${safeBizId}/tenant-snapshots/index.json`;
}

export function buildTenantSnapshotObjectKey(businessId: string, snapshotId: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const safeSnapId = sanitizeSnapshotIdForR2(snapshotId);
  return `${safeBizId}/tenant-snapshots/${safeSnapId}.json`;
}

function normalizeTrigger(raw: unknown): TenantR2SnapshotTrigger {
  if (raw === 'shift_close' || raw === 'pre_restore' || raw === 'manual') {
    return raw;
  }
  return 'manual';
}

function filterToBusinessAndSanitize(
  list: unknown,
  businessId: string,
  maxItems: number
): Record<string, any>[] {
  if (!Array.isArray(list)) return [];
  const out: Record<string, any>[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, any>;
    const id = String(rec.id || '').trim();
    if (!id) continue;
    if (rec.businessId && String(rec.businessId).trim() !== businessId) continue;
    const cleaned = stripSecretsDeep(rec) as Record<string, any>;
    cleaned.id = id;
    cleaned.businessId = businessId;
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function filterRecentTransactions(
  list: unknown,
  businessId: string,
  windowDays: number,
  maxItems: number
): Record<string, any>[] {
  if (!Array.isArray(list)) return [];
  const cutoffMs = Date.now() - windowDays * 24 * 60 * 60 * 1000;
  const out: Record<string, any>[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, any>;
    const id = String(rec.id || '').trim();
    if (!id) continue;
    if (rec.businessId && String(rec.businessId).trim() !== businessId) continue;
    const tsRaw = rec.timestamp || rec.createdAt || rec.date;
    const tsMs = tsRaw ? new Date(tsRaw).getTime() : NaN;
    if (Number.isFinite(tsMs) && tsMs < cutoffMs) continue;
    const cleaned = stripSecretsDeep(rec) as Record<string, any>;
    cleaned.id = id;
    cleaned.businessId = businessId;
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeSnapshotUsers(list: unknown, businessId: string): Record<string, any>[] {
  return filterToBusinessAndSanitize(list, businessId, 500).map((u) => {
    const safeUser: Record<string, any> = { ...u };
    delete safeUser.pin;
    delete safeUser.pinHash;
    delete safeUser.pinSalt;
    delete safeUser.password;
    delete safeUser.passwordHash;
    return safeUser;
  });
}

function computeCanonicalDataSha256(data: TenantR2SnapshotData): string {
  return crypto.createHash('sha256').update(JSON.stringify(data), 'utf8').digest('hex');
}

function buildSnapshotCounts(data: TenantR2SnapshotData): TenantR2SnapshotCounts {
  return {
    products: data.products.length,
    categories: data.categories.length,
    locations: data.locations.length,
    systemUsers: data.systemUsers.length,
    customers: data.customers.length,
    suppliers: data.suppliers.length,
    transactions: data.transactions.length,
    shifts: data.shifts.length,
    biRollups: data.biRollups.length,
    biTargets: data.biTargets.length,
    biSavedViews: data.biSavedViews.length,
  };
}

export async function listTenantSnapshotsFromR2(businessId: string): Promise<{
  configured: boolean;
  snapshots: TenantR2SnapshotSummary[];
}> {
  const status = getR2ConfigStatus();
  if (!status.configured) {
    return { configured: false, snapshots: [] };
  }
  const indexKey = buildTenantSnapshotIndexKey(businessId);
  const indexDoc = await getJsonFromR2<{ snapshots?: TenantR2SnapshotSummary[] }>(indexKey).catch(
    () => null
  );
  const snapshots = Array.isArray(indexDoc?.snapshots) ? indexDoc.snapshots : [];
  return { configured: true, snapshots };
}

export async function readTenantSnapshotFromR2(
  businessId: string,
  snapshotId: string
): Promise<{ configured: boolean; archive: TenantR2SnapshotArchive | null }> {
  const status = getR2ConfigStatus();
  if (!status.configured) {
    return { configured: false, archive: null };
  }
  const objectKey = buildTenantSnapshotObjectKey(businessId, snapshotId);
  const archive = await getJsonFromR2<TenantR2SnapshotArchive>(objectKey).catch(() => null);
  if (!archive || archive.businessId !== sanitizeBusinessIdForR2(businessId)) {
    return { configured: true, archive: null };
  }
  return { configured: true, archive };
}

export async function saveTenantSnapshotToR2(params: {
  businessId: string;
  businessName: string;
  createdByEmail: string;
  createdByName: string;
  trigger: unknown;
  rawData: Record<string, any>;
}): Promise<{
  ok: boolean;
  summary: TenantR2SnapshotSummary;
  objectKey: string;
  bytes: number;
}> {
  const safeBizId = sanitizeBusinessIdForR2(params.businessId);
  const trigger = normalizeTrigger(params.trigger);
  const now = new Date();
  const createdAt = now.toISOString();
  const stamp = createdAt.replace(/[-:.TZ]/g, '').slice(0, 14);
  const rand = crypto.randomBytes(3).toString('hex');
  const snapshotId = `snap_${stamp}_${trigger}_${rand}`;

  const rawBusiness =
    params.rawData?.business && typeof params.rawData.business === 'object'
      ? (stripSecretsDeep(params.rawData.business) as Record<string, any>)
      : null;
  if (rawBusiness) {
    rawBusiness.id = safeBizId;
  }

  const data: TenantR2SnapshotData = {
    business: rawBusiness,
    products: filterToBusinessAndSanitize(params.rawData?.products, safeBizId, 25000),
    categories: filterToBusinessAndSanitize(params.rawData?.categories, safeBizId, 1000),
    locations: filterToBusinessAndSanitize(params.rawData?.locations, safeBizId, 250),
    systemUsers: sanitizeSnapshotUsers(params.rawData?.systemUsers, safeBizId),
    customers: filterToBusinessAndSanitize(params.rawData?.customers, safeBizId, 25000),
    suppliers: filterToBusinessAndSanitize(params.rawData?.suppliers, safeBizId, 5000),
    transactions: filterRecentTransactions(
      params.rawData?.transactions,
      safeBizId,
      TENANT_SNAPSHOT_SALES_WINDOW_DAYS,
      30000
    ),
    shifts: filterToBusinessAndSanitize(params.rawData?.shifts, safeBizId, 5000),
    biRollups: filterToBusinessAndSanitize(params.rawData?.biRollups, safeBizId, 2000),
    biTargets: filterToBusinessAndSanitize(params.rawData?.biTargets, safeBizId, 500),
    biSavedViews: filterToBusinessAndSanitize(params.rawData?.biSavedViews, safeBizId, 200),
  };

  const sha256 = computeCanonicalDataSha256(data);
  const counts = buildSnapshotCounts(data);
  const businessName = String(params.businessName || rawBusiness?.name || safeBizId).slice(0, 160);

  const archive: TenantR2SnapshotArchive = {
    version: 1,
    id: snapshotId,
    businessId: safeBizId,
    businessName,
    createdAt,
    createdByEmail: String(params.createdByEmail || '').slice(0, 160),
    createdByName: String(params.createdByName || 'Store Owner').slice(0, 120),
    trigger,
    salesWindowDays: TENANT_SNAPSHOT_SALES_WINDOW_DAYS,
    sha256,
    counts,
    data,
  };

  const serializedBytes = Buffer.byteLength(JSON.stringify(archive), 'utf8');
  if (serializedBytes > MAX_TENANT_SNAPSHOT_BYTES) {
    throw new Error(
      `Snapshot size (${(serializedBytes / (1024 * 1024)).toFixed(1)} MB) exceeds the 20 MB limit.`
    );
  }

  const objectKey = buildTenantSnapshotObjectKey(safeBizId, snapshotId);
  const uploadResult = await putJsonToR2({
    objectKey,
    data: archive,
    cacheControl: 'private, no-store, max-age=0',
    metadata: {
      scope: 'tenant_snapshot',
      businessid: safeBizId,
      snapshotid: snapshotId,
      trigger,
    },
  });

  const summary: TenantR2SnapshotSummary = {
    version: 1,
    id: snapshotId,
    businessId: safeBizId,
    businessName,
    createdAt,
    createdByEmail: archive.createdByEmail,
    createdByName: archive.createdByName,
    trigger,
    salesWindowDays: TENANT_SNAPSHOT_SALES_WINDOW_DAYS,
    byteSize: uploadResult.bytes,
    sha256,
    counts,
    r2ObjectKey: uploadResult.objectKey,
  };

  const indexKey = buildTenantSnapshotIndexKey(safeBizId);
  const existingIndex = await getJsonFromR2<{ snapshots?: TenantR2SnapshotSummary[] }>(
    indexKey
  ).catch(() => null);
  const prevList = Array.isArray(existingIndex?.snapshots) ? existingIndex.snapshots : [];
  const combined = [summary, ...prevList.filter((item) => item?.id !== snapshotId)];
  const kept = combined.slice(0, MAX_TENANT_SNAPSHOTS_RETAINED);
  const pruned = combined.slice(MAX_TENANT_SNAPSHOTS_RETAINED);

  await putJsonToR2({
    objectKey: indexKey,
    data: {
      businessId: safeBizId,
      updatedAt: createdAt,
      maxRetained: MAX_TENANT_SNAPSHOTS_RETAINED,
      salesWindowDays: TENANT_SNAPSHOT_SALES_WINDOW_DAYS,
      snapshots: kept,
    },
    cacheControl: 'private, no-store, max-age=0',
  });

  // Best-effort pruning of rotated snapshots beyond retention cap
  for (const old of pruned) {
    if (old?.r2ObjectKey && old.r2ObjectKey.startsWith(`${safeBizId}/tenant-snapshots/`)) {
      void deleteJsonFromR2(old.r2ObjectKey).catch(() => {});
    }
  }

  return {
    ok: true,
    summary,
    objectKey: uploadResult.objectKey,
    bytes: uploadResult.bytes,
  };
}

export async function deleteTenantSnapshotFromR2(
  businessId: string,
  snapshotId: string
): Promise<{ ok: boolean; deletedId: string }> {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const safeSnapId = sanitizeSnapshotIdForR2(snapshotId);
  const objectKey = buildTenantSnapshotObjectKey(safeBizId, safeSnapId);

  await deleteJsonFromR2(objectKey).catch(() => ({ deleted: false, objectKey }));

  const indexKey = buildTenantSnapshotIndexKey(safeBizId);
  const existingIndex = await getJsonFromR2<{ snapshots?: TenantR2SnapshotSummary[] }>(
    indexKey
  ).catch(() => null);
  const prevList = Array.isArray(existingIndex?.snapshots) ? existingIndex.snapshots : [];
  const nextList = prevList.filter((item) => item?.id !== safeSnapId);

  await putJsonToR2({
    objectKey: indexKey,
    data: {
      businessId: safeBizId,
      updatedAt: new Date().toISOString(),
      maxRetained: MAX_TENANT_SNAPSHOTS_RETAINED,
      salesWindowDays: TENANT_SNAPSHOT_SALES_WINDOW_DAYS,
      snapshots: nextList,
    },
    cacheControl: 'private, no-store, max-age=0',
  });

  return { ok: true, deletedId: safeSnapId };
}
