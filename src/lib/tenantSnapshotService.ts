import { auth } from './firebase';
import { isDemoBusinessId } from './firestoreService';
import { resolveApiUrl } from './apiConfig';
import { computeSha256Hex } from './opfsArchive';
import type {
  TenantR2SnapshotArchive,
  TenantR2SnapshotData,
  TenantR2SnapshotSummary,
  TenantR2SnapshotTrigger,
  TenantSnapshotMergeCollectionDiff,
  TenantSnapshotMergeDiff,
} from '../types/storage';

export const CLIENT_SNAPSHOT_SALES_WINDOW_DAYS = 90;

const CLIENT_SECRET_KEY_PATTERNS = [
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
  /clientSecret/i,
  /encryptionKey/i,
];

function stripClientSecrets(value: any, depth = 0): any {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripClientSecrets(item, depth + 1));
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (CLIENT_SECRET_KEY_PATTERNS.some((re) => re.test(k))) continue;
    out[k] = stripClientSecrets(v, depth + 1);
  }
  return out;
}

export function buildTenantSnapshotPayload(params: {
  businessId: string;
  business: Record<string, any> | null;
  products: Record<string, any>[];
  categories: Record<string, any>[];
  locations: Record<string, any>[];
  systemUsers: Record<string, any>[];
  customers: Record<string, any>[];
  suppliers: Record<string, any>[];
  transactions: Record<string, any>[];
  shifts: Record<string, any>[];
  biRollups: Record<string, any>[];
  biTargets: Record<string, any>[];
  biSavedViews: Record<string, any>[];
}): TenantR2SnapshotData {
  const { businessId } = params;
  const cutoffMs = Date.now() - CLIENT_SNAPSHOT_SALES_WINDOW_DAYS * 24 * 60 * 60 * 1000;

  const pickTenant = (list: Record<string, any>[]) =>
    (Array.isArray(list) ? list : [])
      .filter((item) => item && item.id && (!item.businessId || item.businessId === businessId))
      .map((item) => stripClientSecrets(item));

  const recentSales = pickTenant(params.transactions).filter((tx) => {
    const rawTs = tx.timestamp || tx.createdAt || tx.date;
    const ms = rawTs ? new Date(rawTs).getTime() : NaN;
    return !Number.isFinite(ms) || ms >= cutoffMs;
  });

  const safeUsers = pickTenant(params.systemUsers).map((u) => {
    const copy = { ...u };
    delete copy.pin;
    delete copy.pinHash;
    delete copy.pinSalt;
    delete copy.password;
    delete copy.passwordHash;
    return copy;
  });

  return {
    business: params.business ? stripClientSecrets(params.business) : null,
    products: pickTenant(params.products),
    categories: pickTenant(params.categories),
    locations: pickTenant(params.locations),
    systemUsers: safeUsers,
    customers: pickTenant(params.customers),
    suppliers: pickTenant(params.suppliers),
    transactions: recentSales,
    shifts: pickTenant(params.shifts),
    biRollups: pickTenant(params.biRollups),
    biTargets: pickTenant(params.biTargets),
    biSavedViews: pickTenant(params.biSavedViews),
  };
}

export async function createTenantR2Snapshot(params: {
  businessId: string;
  businessName: string;
  createdByName: string;
  trigger: TenantR2SnapshotTrigger;
  data: TenantR2SnapshotData;
}): Promise<{
  ok: boolean;
  summary?: TenantR2SnapshotSummary;
  error?: string;
}> {
  if (!auth.currentUser || !params.businessId || isDemoBusinessId(params.businessId)) {
    return { ok: false, error: 'Authenticated store session required for R2 cloud backup.' };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch(resolveApiUrl('/api/storage/tenant-snapshot'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        businessId: params.businessId,
        businessName: params.businessName,
        createdByName: params.createdByName,
        trigger: params.trigger,
        data: params.data,
      }),
    });
    const json = (await resp.json().catch(() => ({}))) as any;
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || `Cloud backup failed (HTTP ${resp.status}).` };
    }
    return { ok: true, summary: json.summary as TenantR2SnapshotSummary };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to upload tenant snapshot to R2.' };
  }
}

export async function listTenantR2Snapshots(businessId: string): Promise<{
  ok: boolean;
  configured: boolean;
  snapshots: TenantR2SnapshotSummary[];
  error?: string;
}> {
  if (!auth.currentUser || !businessId || isDemoBusinessId(businessId)) {
    return { ok: false, configured: false, snapshots: [] };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch(
      resolveApiUrl(`/api/storage/tenant-snapshot?businessId=${encodeURIComponent(businessId)}`),
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      }
    );
    const json = (await resp.json().catch(() => null)) as any;
    if (!resp.ok || !json?.ok) {
      return {
        ok: false,
        configured: true,
        snapshots: [],
        error: json?.error || `Could not list cloud backups (HTTP ${resp.status}).`,
      };
    }
    return {
      ok: true,
      configured: json.configured !== false,
      snapshots: Array.isArray(json.snapshots) ? json.snapshots : [],
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      snapshots: [],
      error: err?.message || 'Network error while reading cloud backups.',
    };
  }
}

export async function fetchTenantR2Snapshot(
  businessId: string,
  snapshotId: string
): Promise<{ ok: boolean; archive?: TenantR2SnapshotArchive; error?: string }> {
  if (!auth.currentUser || !businessId || !snapshotId || isDemoBusinessId(businessId)) {
    return { ok: false, error: 'Authenticated store session required.' };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const qs = new URLSearchParams({ businessId, snapshotId });
    const resp = await fetch(resolveApiUrl(`/api/storage/tenant-snapshot?${qs.toString()}`), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    const json = (await resp.json().catch(() => null)) as any;
    if (!resp.ok || !json?.ok || !json?.archive) {
      return {
        ok: false,
        error: json?.error || `Could not download snapshot (HTTP ${resp.status}).`,
      };
    }
    return { ok: true, archive: json.archive as TenantR2SnapshotArchive };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to download tenant snapshot.' };
  }
}

export async function deleteTenantR2Snapshot(
  businessId: string,
  snapshotId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser || !businessId || !snapshotId || isDemoBusinessId(businessId)) {
    return { ok: false, error: 'Authenticated store session required.' };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const qs = new URLSearchParams({ businessId, snapshotId });
    const resp = await fetch(resolveApiUrl(`/api/storage/tenant-snapshot?${qs.toString()}`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    const json = (await resp.json().catch(() => null)) as any;
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || `Delete failed (HTTP ${resp.status}).` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to delete snapshot.' };
  }
}

export async function verifyTenantSnapshotChecksum(archive: TenantR2SnapshotArchive): Promise<{
  ok: boolean;
  computedSha256: string;
  expectedSha256: string;
}> {
  const bytes = new TextEncoder().encode(JSON.stringify(archive.data));
  const computedSha256 = await computeSha256Hex(bytes);
  const expectedSha256 = String(archive.sha256 || '').trim().toLowerCase();
  return {
    ok: Boolean(expectedSha256) && computedSha256.toLowerCase() === expectedSha256,
    computedSha256,
    expectedSha256,
  };
}

export function downloadTenantSnapshotFile(archive: TenantR2SnapshotArchive): string {
  const slug = String(archive.businessName || archive.businessId || 'store')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'store';
  const datePart = String(archive.createdAt || new Date().toISOString()).slice(0, 10);
  const fileName = `sokopos-r2-backup_${slug}_${datePart}_${archive.id.slice(-6)}.json`;
  const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return fileName;
}

export const MAX_LOCAL_SNAPSHOT_FILE_BYTES = 25 * 1024 * 1024;

export async function parseAndValidateLocalSnapshotFile(
  file: File,
  expectedBusinessId: string
): Promise<{
  ok: boolean;
  archive?: TenantR2SnapshotArchive;
  checksumOk?: boolean;
  error?: string;
}> {
  if (!file) {
    return { ok: false, error: 'No backup file selected.' };
  }
  if (file.size > MAX_LOCAL_SNAPSHOT_FILE_BYTES) {
    return { ok: false, error: 'Backup file exceeds the 25 MB limit.' };
  }
  let parsed: any;
  try {
    const rawText = await file.text();
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Selected file is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
    return { ok: false, error: 'File does not match the SokoPOS snapshot archive format.' };
  }

  const fileBizId = String(parsed.businessId || parsed.data?.business?.id || '').trim();
  if (!fileBizId || fileBizId !== expectedBusinessId) {
    return {
      ok: false,
      error: `This backup belongs to a different store (${fileBizId || 'unknown'}) and cannot be restored here.`,
    };
  }

  const data = parsed.data as TenantR2SnapshotData;
  const arrayKeys: Array<keyof TenantR2SnapshotData> = [
    'products',
    'categories',
    'locations',
    'systemUsers',
    'customers',
    'suppliers',
    'transactions',
    'shifts',
    'biRollups',
    'biTargets',
    'biSavedViews',
  ];
  const normalizedData: TenantR2SnapshotData = {
    business: data.business && typeof data.business === 'object' ? data.business : null,
    products: [],
    categories: [],
    locations: [],
    systemUsers: [],
    customers: [],
    suppliers: [],
    transactions: [],
    shifts: [],
    biRollups: [],
    biTargets: [],
    biSavedViews: [],
  };
  for (const key of arrayKeys) {
    (normalizedData as any)[key] = Array.isArray(data[key]) ? data[key] : [];
  }

  const archive: TenantR2SnapshotArchive = {
    version: 1,
    id: String(parsed.id || `local_${Date.now()}`).slice(0, 100),
    businessId: expectedBusinessId,
    businessName: String(parsed.businessName || normalizedData.business?.name || expectedBusinessId),
    createdAt: String(parsed.createdAt || new Date().toISOString()),
    createdByEmail: String(parsed.createdByEmail || ''),
    createdByName: String(parsed.createdByName || 'Offline Archive'),
    trigger:
      parsed.trigger === 'shift_close' || parsed.trigger === 'pre_restore'
        ? parsed.trigger
        : 'manual',
    salesWindowDays: Number(parsed.salesWindowDays) || CLIENT_SNAPSHOT_SALES_WINDOW_DAYS,
    sha256: String(parsed.sha256 || '').trim(),
    counts: parsed.counts || {
      products: normalizedData.products.length,
      categories: normalizedData.categories.length,
      locations: normalizedData.locations.length,
      systemUsers: normalizedData.systemUsers.length,
      customers: normalizedData.customers.length,
      suppliers: normalizedData.suppliers.length,
      transactions: normalizedData.transactions.length,
      shifts: normalizedData.shifts.length,
      biRollups: normalizedData.biRollups.length,
      biTargets: normalizedData.biTargets.length,
      biSavedViews: normalizedData.biSavedViews.length,
    },
    data: normalizedData,
  };

  const check = await verifyTenantSnapshotChecksum(archive);
  return {
    ok: true,
    archive,
    checksumOk: check.ok,
  };
}

function diffCollection(
  existing: Record<string, any>[],
  incoming: Record<string, any>[]
): TenantSnapshotMergeCollectionDiff {
  const existingIds = new Set(
    (Array.isArray(existing) ? existing : []).map((r) => String(r?.id || '')).filter(Boolean)
  );
  let toAdd = 0;
  let keptExisting = 0;
  for (const rec of Array.isArray(incoming) ? incoming : []) {
    const id = String(rec?.id || '').trim();
    if (!id) continue;
    if (existingIds.has(id)) {
      keptExisting += 1;
    } else {
      toAdd += 1;
    }
  }
  return {
    toAdd,
    keptExisting,
    incomingTotal: toAdd + keptExisting,
  };
}

export function computeSafeMergeDiff(
  currentData: Partial<TenantR2SnapshotData>,
  incomingData: Partial<TenantR2SnapshotData>
): TenantSnapshotMergeDiff {
  const products = diffCollection(currentData.products || [], incomingData.products || []);
  const categories = diffCollection(currentData.categories || [], incomingData.categories || []);
  const locations = diffCollection(currentData.locations || [], incomingData.locations || []);
  const systemUsers = diffCollection(currentData.systemUsers || [], incomingData.systemUsers || []);
  const customers = diffCollection(currentData.customers || [], incomingData.customers || []);
  const suppliers = diffCollection(currentData.suppliers || [], incomingData.suppliers || []);
  const transactions = diffCollection(
    currentData.transactions || [],
    incomingData.transactions || []
  );
  const shifts = diffCollection(currentData.shifts || [], incomingData.shifts || []);
  const biRollups = diffCollection(currentData.biRollups || [], incomingData.biRollups || []);
  const biTargets = diffCollection(currentData.biTargets || [], incomingData.biTargets || []);
  const biSavedViews = diffCollection(
    currentData.biSavedViews || [],
    incomingData.biSavedViews || []
  );

  const all = [
    products,
    categories,
    locations,
    systemUsers,
    customers,
    suppliers,
    transactions,
    shifts,
    biRollups,
    biTargets,
    biSavedViews,
  ];
  return {
    totalToAdd: all.reduce((sum, item) => sum + item.toAdd, 0),
    totalKeptExisting: all.reduce((sum, item) => sum + item.keptExisting, 0),
    products,
    categories,
    locations,
    systemUsers,
    customers,
    suppliers,
    transactions,
    shifts,
    biRollups,
    biTargets,
    biSavedViews,
  };
}
