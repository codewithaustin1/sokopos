import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getJsonFromR2,
  getJsonFromR2WithMeta,
  getR2ConfigStatus,
  putJsonToR2,
  putJsonToR2Conditional,
  sanitizeBusinessIdForR2,
} from './r2Storage';

interface FirebaseTargetConfig {
  projectId: string;
  databaseId: string;
}

interface ParsedServiceAccount {
  clientEmail: string;
  privateKey: string;
  projectId?: string;
}

export interface CloudDocMeta {
  exists: boolean;
  data: Record<string, any> | null;
  updateTime?: string;
  createTime?: string;
}

export interface CloudCommitResult {
  ok: boolean;
  conflict: boolean;
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  error?: string;
}

export interface CloudFieldTransform {
  fieldPath: string;
  increment?: number;
  setToServerValue?: 'REQUEST_TIME';
}

export interface CloudBatchWriteItem {
  collection: string;
  docId: string;
  data: Record<string, any>;
  updateMask?: string[];
  updateTransforms?: CloudFieldTransform[];
  precondition?: { exists: boolean } | { updateTime: string };
}

export interface CloudStructuredQueryResult {
  ok: boolean;
  docs: Array<{ data: Record<string, any>; updateTime?: string; name?: string }>;
  indexMissing?: boolean;
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  error?: string;
}

export interface ResolvedSharedSecretKey {
  keyName: string;
  rawSecret: string;
  keyBuffer: Buffer;
  source: 'env' | 'r2' | 'firestore' | 'migrated_local' | 'generated_cloud' | 'ephemeral_fallback';
}

const SERVER_FIRESTORE_QUOTA_COOLDOWN_MS = 5 * 60 * 1000;
let serverQuotaCooldownUntilMs = 0;
let serverQuotaTriggerCount = 0;
let serverQuotaLastError = '';
let lastServerQuotaLogAtMs = 0;

export function isServerFirestoreQuotaError(status: number, errText?: string): boolean {
  if (status === 429) return true;
  const text = String(errText || '');
  return /RESOURCE_EXHAUSTED|Quota exceeded|Quota limit exceeded|Free daily read units|quota/i.test(
    text
  ) && status >= 400;
}

export function isServerFirestoreQuotaCooldownActive(): boolean {
  return Date.now() < serverQuotaCooldownUntilMs;
}

export function getServerFirestoreQuotaStatus(): {
  active: boolean;
  untilMs: number;
  retryAfterSeconds: number;
  triggeredCount: number;
  lastError: string;
} {
  const now = Date.now();
  const active = now < serverQuotaCooldownUntilMs;
  const retryAfterSeconds = active
    ? Math.max(1, Math.ceil((serverQuotaCooldownUntilMs - now) / 1000))
    : 0;
  return {
    active,
    untilMs: serverQuotaCooldownUntilMs,
    retryAfterSeconds,
    triggeredCount: serverQuotaTriggerCount,
    lastError: serverQuotaLastError,
  };
}

export function tripServerFirestoreQuotaCooldown(
  reason?: string,
  retryAfterSecondsHint?: number
): number {
  const durationMs =
    typeof retryAfterSecondsHint === 'number' &&
    Number.isFinite(retryAfterSecondsHint) &&
    retryAfterSecondsHint > 0
      ? Math.min(15 * 60_000, Math.max(30_000, Math.round(retryAfterSecondsHint * 1000)))
      : SERVER_FIRESTORE_QUOTA_COOLDOWN_MS;
  const nextUntil = Date.now() + durationMs;
  if (nextUntil > serverQuotaCooldownUntilMs) {
    serverQuotaCooldownUntilMs = nextUntil;
  }
  serverQuotaTriggerCount += 1;
  if (reason) {
    serverQuotaLastError = formatCloudErrorSummary(String(reason)).slice(0, 240);
  }
  const now = Date.now();
  if (now - lastServerQuotaLogAtMs > 60_000) {
    lastServerQuotaLogAtMs = now;
    console.warn(
      `[CloudStore CircuitBreaker] Firestore 429 RESOURCE_EXHAUSTED detected — tripping ${Math.round(
        durationMs / 1000
      )}s server cooldown. (${serverQuotaLastError || 'Quota exhausted'})`
    );
  }
  return Math.max(1, Math.ceil((serverQuotaCooldownUntilMs - now) / 1000));
}

function parseRetryAfterSecondsHeader(resp: Response): number | undefined {
  const raw = resp.headers.get('retry-after');
  if (!raw) return undefined;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) return num;
  const parsedDate = Date.parse(raw);
  if (!Number.isNaN(parsedDate)) {
    const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
    if (diffSec > 0) return diffSec;
  }
  return undefined;
}

export function formatCloudErrorSummary(rawText?: string): string {
  const clean = String(rawText || '').trim();
  if (!clean) return 'Unknown error';
  const braceIdx = clean.indexOf('{');
  if (braceIdx !== -1) {
    const prefix = clean.slice(0, braceIdx).replace(/\s+/g, ' ').trim();
    const jsonCandidate = clean.slice(braceIdx);
    try {
      const parsed = JSON.parse(jsonCandidate);
      const err = parsed?.error && typeof parsed.error === 'object' ? parsed.error : parsed;
      const code = err?.code != null ? String(err.code) : '';
      const status = typeof err?.status === 'string' ? err.status : '';
      const msg =
        typeof err?.message === 'string'
          ? err.message
          : typeof parsed?.error_description === 'string'
          ? parsed.error_description
          : '';
      const head = [code, status].filter(Boolean).join(' ');
      if (head || msg) {
        const body = `${head}${head && msg ? ': ' : ''}${msg}`.replace(/\s+/g, ' ').trim();
        return `${prefix ? `${prefix} ` : ''}${body}`.trim().slice(0, 220);
      }
    } catch {
      // Partial or truncated JSON: extract code/status/message fields cleanly without leaking raw JSON braces
      const codeMatch = jsonCandidate.match(/"code"\s*:\s*(\d+)/);
      const statusMatch = jsonCandidate.match(/"status"\s*:\s*"([^"]+)"/);
      const msgMatch = jsonCandidate.match(/"message"\s*:\s*"([^"]+)"/);
      const head = [codeMatch?.[1], statusMatch?.[1]].filter(Boolean).join(' ');
      const msg = msgMatch?.[1] || '';
      if (head || msg) {
        const body = `${head}${head && msg ? ': ' : ''}${msg}`.replace(/\s+/g, ' ').trim();
        return `${prefix ? `${prefix} ` : ''}${body}`.trim().slice(0, 220);
      }
    }
  }
  return clean.replace(/\s+/g, ' ').trim().slice(0, 220);
}

let cachedFirebaseTarget: FirebaseTargetConfig | null = null;
let cachedServiceAccountToken: { token: string; expiresAt: number } | null = null;
let cachedAdcToken: { token: string; expiresAt: number } | null = null;
let adcInFlight: Promise<string | null> | null = null;
let serviceAccountDenied = false;
let adcDeniedUntil = 0;
let hasLoggedAdcDenialNotice = false;

export function isAdcFirestoreDenied(): boolean {
  return Date.now() < adcDeniedUntil;
}

export function markAdcFirestoreDenied(status: number): void {
  cachedAdcToken = null;
  const cooldownMs = status === 403 ? 60 * 60_000 : 5 * 60_000;
  const nextUntil = Date.now() + cooldownMs;
  if (nextUntil > adcDeniedUntil) {
    adcDeniedUntil = nextUntil;
  }
  if (!hasLoggedAdcDenialNotice) {
    hasLoggedAdcDenialNotice = true;
    console.info(
      `[CloudStore] Runtime ADC token returned HTTP ${status} for Firestore; using R2 mirror & user-scoped tokens instead.`
    );
  }
}

const sharedKeyCache = new Map<string, ResolvedSharedSecretKey>();
const sharedKeyInFlight = new Map<string, Promise<ResolvedSharedSecretKey>>();

export function getCloudFirebaseTarget(): FirebaseTargetConfig {
  if (cachedFirebaseTarget) return cachedFirebaseTarget;

  let fileProjectId = '';
  let fileDatabaseId = '';
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      fileProjectId = String(parsed?.projectId || '').trim();
      fileDatabaseId = String(parsed?.firestoreDatabaseId || '').trim();
    }
  } catch {
    // ignore invalid config file
  }

  const projectId =
    (process.env.FIREBASE_PROJECT_ID || '').trim() ||
    (process.env.VITE_FIREBASE_PROJECT_ID || '').trim() ||
    fileProjectId ||
    'gen-lang-client-0820403611';

  const databaseId =
    (process.env.FIRESTORE_DATABASE_ID || '').trim() ||
    fileDatabaseId ||
    '(default)';

  cachedFirebaseTarget = { projectId, databaseId };
  return cachedFirebaseTarget;
}

function parseServiceAccountConfig(): ParsedServiceAccount | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const jsonText = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = JSON.parse(jsonText);
      if (parsed?.client_email && parsed?.private_key) {
        return {
          clientEmail: String(parsed.client_email).trim(),
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
          projectId: parsed.project_id ? String(parsed.project_id).trim() : undefined,
        };
      }
    } catch {
      // ignore malformed JSON
    }
  }
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKeyRaw = (process.env.FIREBASE_PRIVATE_KEY || '').trim();
  if (clientEmail && privateKeyRaw) {
    return {
      clientEmail,
      privateKey: privateKeyRaw.replace(/\\n/g, '\n'),
    };
  }
  return null;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getServiceAccountAccessToken(): Promise<string | null> {
  if (serviceAccountDenied) return null;
  if (cachedServiceAccountToken && Date.now() < cachedServiceAccountToken.expiresAt - 60_000) {
    return cachedServiceAccountToken.token;
  }
  const sa = parseServiceAccountConfig();
  if (!sa) return null;

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: sa.clientEmail,
        sub: sa.clientEmail,
        aud: 'https://oauth2.googleapis.com/token',
        scope: 'https://www.googleapis.com/auth/datastore',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    );
    const signingInput = `${header}.${payload}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = base64UrlEncode(signer.sign(sa.privateKey));
    const assertion = `${signingInput}.${signature}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!resp.ok) {
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        serviceAccountDenied = true;
      }
      return null;
    }
    const data: any = await resp.json().catch(() => null);
    if (data?.access_token) {
      cachedServiceAccountToken = {
        token: String(data.access_token),
        expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      };
      return cachedServiceAccountToken.token;
    }
  } catch {
    // network error
  }
  return null;
}

async function getAdcAccessToken(): Promise<string | null> {
  if (Date.now() < adcDeniedUntil) return null;
  if (cachedAdcToken && Date.now() < cachedAdcToken.expiresAt - 60_000) {
    return cachedAdcToken.token;
  }
  if (adcInFlight) return adcInFlight;

  adcInFlight = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1500);
      const resp = await fetch(
        'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
        {
          headers: { 'Metadata-Flavor': 'Google' },
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);
      if (!resp.ok) {
        adcDeniedUntil = Date.now() + 5 * 60_000;
        return null;
      }
      const data: any = await resp.json().catch(() => null);
      if (data?.access_token) {
        cachedAdcToken = {
          token: String(data.access_token),
          expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        };
        return cachedAdcToken.token;
      }
    } catch {
      adcDeniedUntil = Date.now() + 5 * 60_000;
    }
    return null;
  })();

  try {
    return await adcInFlight;
  } finally {
    adcInFlight = null;
  }
}

export async function getCloudFirestoreAdminToken(): Promise<{
  token: string;
  source: 'service_account' | 'adc';
} | null> {
  const saToken = await getServiceAccountAccessToken();
  if (saToken) return { token: saToken, source: 'service_account' };
  const adcToken = await getAdcAccessToken();
  if (adcToken) return { token: adcToken, source: 'adc' };
  return null;
}

export async function resolveFirestoreAuthHeader(
  fallbackBearerToken?: string
): Promise<{
  token: string;
  source: 'service_account' | 'adc' | 'caller_bearer';
} | null> {
  const admin = await getCloudFirestoreAdminToken();
  if (admin) return admin;
  const cleanCaller = String(fallbackBearerToken || '').trim();
  if (cleanCaller) {
    return { token: cleanCaller, source: 'caller_bearer' };
  }
  return null;
}

function getDocumentsRootPath(): string {
  const { projectId, databaseId } = getCloudFirebaseTarget();
  return `projects/${projectId}/databases/${databaseId}/documents`;
}

function getDocumentsBaseUrl(): string {
  const { projectId, databaseId } = getCloudFirebaseTarget();
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

function encodeCollectionPathSegments(collection: string): string {
  return String(collection || '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join('/');
}

/**
 * Escapes Firestore FieldPath segments in updateMask.fieldPaths (e.g. `stockByLocation.loc-main` -> `stockByLocation.`loc-main``).
 */
export function formatFirestoreFieldMaskPath(fieldPath: string): string {
  const raw = String(fieldPath || '').trim();
  if (!raw) return raw;
  const segments: string[] = [];
  let current = '';
  let inBackticks = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inBackticks) {
      escaped = true;
      continue;
    }
    if (ch === '`') {
      inBackticks = !inBackticks;
      continue;
    }
    if (ch === '.' && !inBackticks) {
      segments.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  segments.push(current);

  return segments
    .filter((seg) => seg.length > 0)
    .map((seg) => {
      if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(seg)) {
        return seg;
      }
      const safe = seg.replace(/\\/g, '\\\\').replace(/`/g, '\\`');
      return `\`${safe}\``;
    })
    .join('.');
}

export function cloudCollectionUrl(collection: string): string {
  return `${getDocumentsBaseUrl()}/${encodeCollectionPathSegments(collection)}`;
}

export function cloudDocResourceName(collection: string, docId: string): string {
  const cleanCol = String(collection || '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');
  return `${getDocumentsRootPath()}/${cleanCol}/${docId}`;
}

export function toCloudFirestoreValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toCloudFirestoreValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toCloudFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromCloudFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map((v: any) => fromCloudFirestoreValue(v))
      : [];
  }
  if ('mapValue' in val) {
    const out: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromCloudFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function fromCloudFirestoreDoc(doc: any): Record<string, any> | null {
  if (!doc || !doc.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = fromCloudFirestoreValue(v);
  }
  if (!out.id && doc.name) {
    out.id = String(doc.name).split('/').pop();
  }
  return out;
}

export function toCloudFirestoreFields(data: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toCloudFirestoreValue(v);
    }
  }
  return fields;
}

export async function getCloudDocWithMeta(
  collection: string,
  docId: string,
  fallbackBearerToken?: string
): Promise<CloudDocMeta | null> {
  if (!docId) return { exists: false, data: null };
  if (isServerFirestoreQuotaCooldownActive()) return null;

  const authHeader = await resolveFirestoreAuthHeader(fallbackBearerToken);
  if (!authHeader) return null;

  const url = `${cloudCollectionUrl(collection)}/${encodeURIComponent(docId)}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${authHeader.token}` },
    });
    if (resp.status === 404) {
      return { exists: false, data: null };
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (isServerFirestoreQuotaError(resp.status, errText)) {
        tripServerFirestoreQuotaCooldown(
          `GET ${collection}/${docId} (${resp.status}): ${errText}`,
          parseRetryAfterSecondsHeader(resp)
        );
        return null;
      }
      if ((resp.status === 401 || resp.status === 403) && authHeader.source === 'adc') {
        markAdcFirestoreDenied(resp.status);
      }
      return null;
    }
    const raw: any = await resp.json().catch(() => null);
    if (!raw || !raw.fields) return { exists: false, data: null };
    return {
      exists: true,
      data: fromCloudFirestoreDoc(raw),
      updateTime: raw.updateTime ? String(raw.updateTime) : undefined,
      createTime: raw.createTime ? String(raw.createTime) : undefined,
    };
  } catch {
    return null;
  }
}

export async function getCloudDoc(
  collection: string,
  docId: string
): Promise<Record<string, any> | null> {
  const meta = await getCloudDocWithMeta(collection, docId);
  return meta?.exists ? meta.data : null;
}

export async function patchCloudDoc(
  collection: string,
  docId: string,
  data: Record<string, any>,
  fieldPaths?: string[]
): Promise<boolean> {
  if (!docId || isServerFirestoreQuotaCooldownActive()) return false;
  const admin = await getCloudFirestoreAdminToken();
  if (!admin) return false;

  const fields = toCloudFirestoreFields(data);
  const paths = (fieldPaths || Object.keys(fields)).map((p) => formatFirestoreFieldMaskPath(p));
  const maskQuery = paths
    .map((p) => `updateMask.fieldPaths=${encodeURIComponent(p)}`)
    .join('&');
  const url = `${cloudCollectionUrl(collection)}/${encodeURIComponent(docId)}${maskQuery ? `?${maskQuery}` : ''}`;

  try {
    const resp = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${admin.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    });
    if (resp.ok) return true;
    const errText = await resp.text().catch(() => '');
    if (isServerFirestoreQuotaError(resp.status, errText)) {
      tripServerFirestoreQuotaCooldown(
        `PATCH ${collection}/${docId} (${resp.status}): ${errText}`,
        parseRetryAfterSecondsHeader(resp)
      );
      return false;
    }
    if ((resp.status === 401 || resp.status === 403) && admin.source === 'adc') {
      markAdcFirestoreDenied(resp.status);
      return false;
    }
    console.warn(
      `[CloudStore] PATCH ${collection}/${docId} failed (${resp.status}):`,
      formatCloudErrorSummary(errText)
    );
    return false;
  } catch (err: any) {
    console.warn(`[CloudStore] PATCH ${collection}/${docId} notice:`, err?.message || err);
    return false;
  }
}

export async function setCloudDoc(
  collection: string,
  docId: string,
  data: Record<string, any>
): Promise<boolean> {
  if (!docId || isServerFirestoreQuotaCooldownActive()) return false;
  const admin = await getCloudFirestoreAdminToken();
  if (!admin) return false;

  const fields = toCloudFirestoreFields(data);
  const url = `${cloudCollectionUrl(collection)}/${encodeURIComponent(docId)}`;

  try {
    const resp = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${admin.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    });
    if (resp.ok) return true;
    const errText = await resp.text().catch(() => '');
    if (isServerFirestoreQuotaError(resp.status, errText)) {
      tripServerFirestoreQuotaCooldown(
        `SET ${collection}/${docId} (${resp.status}): ${errText}`,
        parseRetryAfterSecondsHeader(resp)
      );
      return false;
    }
    if ((resp.status === 401 || resp.status === 403) && admin.source === 'adc') {
      markAdcFirestoreDenied(resp.status);
      return false;
    }
    console.warn(
      `[CloudStore] SET ${collection}/${docId} failed (${resp.status}):`,
      formatCloudErrorSummary(errText)
    );
    return false;
  } catch (err: any) {
    console.warn(`[CloudStore] SET ${collection}/${docId} notice:`, err?.message || err);
    return false;
  }
}

export async function deleteCloudDoc(collection: string, docId: string): Promise<boolean> {
  if (!docId || isServerFirestoreQuotaCooldownActive()) return false;
  const admin = await getCloudFirestoreAdminToken();
  if (!admin) return false;

  const url = `${cloudCollectionUrl(collection)}/${encodeURIComponent(docId)}`;
  try {
    const resp = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    if (!resp.ok && resp.status !== 404) {
      const errText = await resp.text().catch(() => '');
      if (isServerFirestoreQuotaError(resp.status, errText)) {
        tripServerFirestoreQuotaCooldown(
          `DELETE ${collection}/${docId} (${resp.status}): ${errText}`,
          parseRetryAfterSecondsHeader(resp)
        );
      }
      if ((resp.status === 401 || resp.status === 403) && admin.source === 'adc') {
        markAdcFirestoreDenied(resp.status);
        return false;
      }
    }
    return resp.ok || resp.status === 404;
  } catch {
    return false;
  }
}

export function buildCloudBatchWritePayload(item: CloudBatchWriteItem): Record<string, any> {
  const resourceName = cloudDocResourceName(item.collection, item.docId);
  const rawTransforms = Array.isArray(item.updateTransforms) ? item.updateTransforms : [];
  const transformedRawPaths = new Set<string>();
  const transformedTopFields = new Set<string>();

  const fieldTransforms: Record<string, any>[] = [];
  for (const t of rawTransforms) {
    const cleanPath = String(t?.fieldPath || '').trim();
    if (!cleanPath) continue;
    transformedRawPaths.add(cleanPath);
    const rootSeg = cleanPath.split('.')[0];
    if (rootSeg) transformedTopFields.add(rootSeg);
    const encodedPath = formatFirestoreFieldMaskPath(cleanPath);
    if (typeof t.increment === 'number' && Number.isFinite(t.increment)) {
      fieldTransforms.push({
        fieldPath: encodedPath,
        increment: toCloudFirestoreValue(t.increment),
      });
    } else if (t.setToServerValue === 'REQUEST_TIME') {
      fieldTransforms.push({
        fieldPath: encodedPath,
        setToServerValue: 'REQUEST_TIME',
      });
    }
  }

  // Strip transformed paths from update.fields / updateMask so Firestore REST API never sees duplicate/conflicting paths.
  const cleanData: Record<string, any> = {};
  for (const [k, v] of Object.entries(item.data || {})) {
    if (v === undefined) continue;
    if (transformedRawPaths.has(k) || transformedTopFields.has(k)) continue;
    cleanData[k] = v;
  }

  const filteredMaskPaths = Array.isArray(item.updateMask)
    ? item.updateMask
        .map((p) => String(p || '').trim())
        .filter((p) => {
          if (!p) return false;
          if (transformedRawPaths.has(p)) return false;
          for (const tPath of transformedRawPaths) {
            if (p === tPath || p.startsWith(`${tPath}.`) || tPath.startsWith(`${p}.`)) {
              return false;
            }
          }
          return true;
        })
    : [];

  const hasDataFields = Object.keys(cleanData).length > 0;
  const hasMask = filteredMaskPaths.length > 0;

  if (!hasDataFields && !hasMask && fieldTransforms.length > 0) {
    const write: Record<string, any> = {
      transform: {
        document: resourceName,
        fieldTransforms,
      },
    };
    if (item.precondition) {
      write.currentDocument = item.precondition;
    }
    return write;
  }

  const write: Record<string, any> = {
    update: {
      name: resourceName,
      fields: toCloudFirestoreFields(cleanData),
    },
  };
  if (hasMask) {
    write.updateMask = {
      fieldPaths: filteredMaskPaths.map((p) => formatFirestoreFieldMaskPath(p)),
    };
  }
  if (fieldTransforms.length > 0) {
    write.updateTransforms = fieldTransforms;
  }
  if (item.precondition) {
    write.currentDocument = item.precondition;
  }
  return write;
}

export async function commitCloudBatch(
  writesInput: CloudBatchWriteItem[],
  fallbackBearerToken?: string
): Promise<CloudCommitResult> {
  if (!Array.isArray(writesInput) || writesInput.length === 0) {
    return { ok: true, conflict: false };
  }
  const quotaStatus = getServerFirestoreQuotaStatus();
  if (quotaStatus.active) {
    return {
      ok: false,
      conflict: false,
      quotaExhausted: true,
      retryAfterSeconds: quotaStatus.retryAfterSeconds,
      error: 'Firestore server quota circuit breaker is active.',
    };
  }
  const authHeader = await resolveFirestoreAuthHeader(fallbackBearerToken);
  if (!authHeader) {
    return { ok: false, conflict: false, error: 'Firestore credentials unavailable.' };
  }

  const commitUrl = `${getDocumentsBaseUrl()}:commit`;
  const writes = writesInput.map((item) => buildCloudBatchWritePayload(item));

  try {
    const resp = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authHeader.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });
    if (resp.ok) {
      return { ok: true, conflict: false };
    }
    const errText = await resp.text().catch(() => '');
    if (isServerFirestoreQuotaError(resp.status, errText)) {
      const retryAfterSeconds = tripServerFirestoreQuotaCooldown(
        `COMMIT (${resp.status}): ${errText}`,
        parseRetryAfterSecondsHeader(resp)
      );
      return {
        ok: false,
        conflict: false,
        quotaExhausted: true,
        retryAfterSeconds,
        error: `HTTP ${resp.status}: RESOURCE_EXHAUSTED`,
      };
    }
    const isPreconditionFailure =
      resp.status === 409 ||
      (resp.status === 400 &&
        /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED|does not match|currentDocument/i.test(errText));
    if (isPreconditionFailure) {
      return { ok: false, conflict: true, error: formatCloudErrorSummary(errText) };
    }
    if ((resp.status === 401 || resp.status === 403) && authHeader.source === 'adc') {
      markAdcFirestoreDenied(resp.status);
    }
    return {
      ok: false,
      conflict: false,
      error: `HTTP ${resp.status}: ${formatCloudErrorSummary(errText)}`,
    };
  } catch (err: any) {
    return { ok: false, conflict: false, error: err?.message || 'Commit network error' };
  }
}

export async function commitCloudWrite(
  params: {
    collection: string;
    docId: string;
    data: Record<string, any>;
    precondition?: { exists: boolean } | { updateTime: string };
  },
  fallbackBearerToken?: string
): Promise<CloudCommitResult> {
  return commitCloudBatch([params], fallbackBearerToken);
}

export async function runCloudStructuredQuery(
  structuredQuery: Record<string, any>,
  fallbackBearerToken?: string,
  parentDocument?: { collection: string; docId: string }
): Promise<CloudStructuredQueryResult> {
  const quotaStatus = getServerFirestoreQuotaStatus();
  if (quotaStatus.active) {
    return {
      ok: false,
      docs: [],
      quotaExhausted: true,
      retryAfterSeconds: quotaStatus.retryAfterSeconds,
      error: 'Firestore server quota circuit breaker is active.',
    };
  }
  const authHeader = await resolveFirestoreAuthHeader(fallbackBearerToken);
  if (!authHeader) {
    return { ok: false, docs: [], error: 'Firestore credentials unavailable.' };
  }

  const runQueryUrl = parentDocument
    ? `${cloudCollectionUrl(parentDocument.collection)}/${encodeURIComponent(parentDocument.docId)}:runQuery`
    : `${getDocumentsBaseUrl()}:runQuery`;
  try {
    const resp = await fetch(runQueryUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authHeader.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (isServerFirestoreQuotaError(resp.status, errText)) {
        const retryAfterSeconds = tripServerFirestoreQuotaCooldown(
          `QUERY (${resp.status}): ${errText}`,
          parseRetryAfterSecondsHeader(resp)
        );
        return {
          ok: false,
          docs: [],
          quotaExhausted: true,
          retryAfterSeconds,
          error: `HTTP ${resp.status}: RESOURCE_EXHAUSTED`,
        };
      }
      if ((resp.status === 401 || resp.status === 403) && authHeader.source === 'adc') {
        markAdcFirestoreDenied(resp.status);
      }
      const indexMissing =
        resp.status === 400 && /FAILED_PRECONDITION|requires an index|index/i.test(errText);
      return {
        ok: false,
        docs: [],
        indexMissing,
        error: `HTTP ${resp.status}: ${formatCloudErrorSummary(errText)}`,
      };
    }
    const rows: any = await resp.json().catch(() => []);
    if (!Array.isArray(rows)) return { ok: true, docs: [] };
    const docs: Array<{ data: Record<string, any>; updateTime?: string; name?: string }> = [];
    for (const r of rows) {
      if (r?.document) {
        const parsed = fromCloudFirestoreDoc(r.document);
        if (parsed) {
          docs.push({
            data: parsed,
            updateTime: r.document.updateTime ? String(r.document.updateTime) : undefined,
            name: r.document.name ? String(r.document.name) : undefined,
          });
        }
      }
    }
    return { ok: true, docs };
  } catch (err: any) {
    return { ok: false, docs: [], error: err?.message || 'Query network error' };
  }
}

export async function queryCloudDocs(
  collection: string,
  fieldPath: string,
  value: string | number | boolean,
  pageSize = 100
): Promise<Record<string, any>[]> {
  if (isServerFirestoreQuotaCooldownActive()) return [];
  const admin = await getCloudFirestoreAdminToken();
  if (!admin) return [];

  const runQueryUrl = `${getDocumentsBaseUrl()}:runQuery`;
  try {
    const resp = await fetch(runQueryUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${admin.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collection }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: toCloudFirestoreValue(value),
            },
          },
          limit: pageSize,
        },
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (isServerFirestoreQuotaError(resp.status, errText)) {
        tripServerFirestoreQuotaCooldown(
          `QUERY_DOCS ${collection} (${resp.status}): ${errText}`,
          parseRetryAfterSecondsHeader(resp)
        );
        return [];
      }
      if ((resp.status === 401 || resp.status === 403) && admin.source === 'adc') {
        markAdcFirestoreDenied(resp.status);
      }
      return [];
    }
    const rows: any = await resp.json().catch(() => []);
    if (!Array.isArray(rows)) return [];
    return rows
      .map((r: any) => (r?.document ? fromCloudFirestoreDoc(r.document) : null))
      .filter(Boolean) as Record<string, any>[];
  } catch {
    return [];
  }
}

export async function listCloudDocs(
  collection: string,
  maxDocs = 500
): Promise<Record<string, any>[]> {
  if (isServerFirestoreQuotaCooldownActive()) return [];
  const admin = await getCloudFirestoreAdminToken();
  if (!admin) return [];

  const collected: Record<string, any>[] = [];
  let pageToken: string | undefined;

  try {
    while (collected.length < maxDocs) {
      if (isServerFirestoreQuotaCooldownActive()) break;
      const batchSize = Math.min(300, maxDocs - collected.length);
      const qp = new URLSearchParams({ pageSize: String(batchSize) });
      if (pageToken) qp.set('pageToken', pageToken);
      const url = `${cloudCollectionUrl(collection)}?${qp.toString()}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${admin.token}` },
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(
            `LIST ${collection} (${resp.status}): ${errText}`,
            parseRetryAfterSecondsHeader(resp)
          );
          break;
        }
        if ((resp.status === 401 || resp.status === 403) && admin.source === 'adc') {
          markAdcFirestoreDenied(resp.status);
        }
        break;
      }
      const json: any = await resp.json().catch(() => ({}));
      const docs = Array.isArray(json.documents) ? json.documents : [];
      for (const d of docs) {
        const parsed = fromCloudFirestoreDoc(d);
        if (parsed) collected.push(parsed);
      }
      if (!json.nextPageToken || docs.length === 0) {
        break;
      }
      pageToken = String(json.nextPageToken);
    }
  } catch {
    // return collected so far
  }

  return collected;
}

// ---------------------------------------------------------------------------
// Shared Private Key Resolution Across Scaled Containers
// Precedence: Environment Secret -> Private R2 -> Firestore system_secrets
// Auto-migrates any legacy container-local .data/*key file into R2/Firestore.
// ---------------------------------------------------------------------------
function deriveKeyBuffer(rawSecret: string): Buffer {
  const trimmed = rawSecret.trim();
  if (/^[a-f0-9]{64}$/i.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  return crypto.createHash('sha256').update(trimmed).digest();
}

function buildSharedKeyR2Path(keyName: string): string {
  const safe = keyName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `platform/secrets/shared-keys/${safe}.json`;
}

export async function resolveSharedSecretKey(
  keyName: string,
  options: {
    envCandidates?: string[];
    legacyLocalFiles?: string[];
  } = {}
): Promise<ResolvedSharedSecretKey> {
  // 1. Environment variables / Secrets Manager take immediate synchronous priority
  for (const envVar of options.envCandidates || []) {
    const val = String(process.env[envVar] || '').trim();
    if (val && !/^MY_/i.test(val)) {
      const resolved: ResolvedSharedSecretKey = {
        keyName,
        rawSecret: val,
        keyBuffer: deriveKeyBuffer(val),
        source: 'env',
      };
      sharedKeyCache.set(keyName, resolved);
      return resolved;
    }
  }

  // 2. Process-level cache once hydrated from R2 / Firestore
  const cached = sharedKeyCache.get(keyName);
  if (cached) return cached;

  // 3. Deduplicate concurrent cold-start lookups
  const inFlight = sharedKeyInFlight.get(keyName);
  if (inFlight) return inFlight;

  const task = (async (): Promise<ResolvedSharedSecretKey> => {
    const r2Key = buildSharedKeyR2Path(keyName);
    const r2Ready = getR2ConfigStatus().configured;

    // 3a. Try private R2 first
    if (r2Ready) {
      const r2Doc = await getJsonFromR2<{ secret?: string }>(r2Key).catch(() => null);
      const r2Secret = typeof r2Doc?.secret === 'string' ? r2Doc.secret.trim() : '';
      if (r2Secret) {
        const res: ResolvedSharedSecretKey = {
          keyName,
          rawSecret: r2Secret,
          keyBuffer: deriveKeyBuffer(r2Secret),
          source: 'r2',
        };
        sharedKeyCache.set(keyName, res);
        return res;
      }
    }

    // 3b. Try Firestore server-only system_secrets collection
    const fsDoc = await getCloudDoc('system_secrets', keyName).catch(() => null);
    const fsSecret = typeof fsDoc?.secret === 'string' ? fsDoc.secret.trim() : '';
    if (fsSecret) {
      if (r2Ready) {
        await putJsonToR2({
          objectKey: r2Key,
          data: {
            keyName,
            secret: fsSecret,
            syncedAt: new Date().toISOString(),
          },
          cacheControl: 'private, no-store, max-age=0',
        }).catch(() => {});
      }
      const res: ResolvedSharedSecretKey = {
        keyName,
        rawSecret: fsSecret,
        keyBuffer: deriveKeyBuffer(fsSecret),
        source: 'firestore',
      };
      sharedKeyCache.set(keyName, res);
      return res;
    }

    // 3c. Check legacy local key files (auto-migrate existing container key to shared cloud)
    let migratedRaw = '';
    for (const filePath of options.legacyLocalFiles || []) {
      try {
        if (filePath && fs.existsSync(filePath)) {
          const content = fs.readFileSync(filePath, 'utf-8').trim();
          if (content && content.length >= 16) {
            migratedRaw = content;
            break;
          }
        }
      } catch {
        // continue checking
      }
    }

    const candidateSecret = migratedRaw || crypto.randomBytes(32).toString('hex');
    const nowIso = new Date().toISOString();

    // Use atomic create-if-absent in Firestore so concurrent cold-starting containers converge
    const commitRes = await commitCloudWrite({
      collection: 'system_secrets',
      docId: keyName,
      data: {
        id: keyName,
        secret: candidateSecret,
        source: migratedRaw ? 'migrated_local' : 'generated_cloud',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      precondition: { exists: false },
    }).catch(() => ({ ok: false, conflict: false }));

    let winningSecret = candidateSecret;
    let source: ResolvedSharedSecretKey['source'] = migratedRaw ? 'migrated_local' : 'generated_cloud';

    if (commitRes.conflict) {
      const winnerDoc = await getCloudDoc('system_secrets', keyName).catch(() => null);
      if (typeof winnerDoc?.secret === 'string' && winnerDoc.secret.trim()) {
        winningSecret = winnerDoc.secret.trim();
        source = 'firestore';
      }
    }

    if (r2Ready) {
      await putJsonToR2({
        objectKey: r2Key,
        data: {
          keyName,
          secret: winningSecret,
          source,
          updatedAt: nowIso,
        },
        cacheControl: 'private, no-store, max-age=0',
      }).catch(() => {});
      if (!commitRes.ok && !commitRes.conflict) {
        source = migratedRaw ? 'migrated_local' : 'r2';
      }
    } else if (!commitRes.ok && !commitRes.conflict) {
      source = migratedRaw ? 'migrated_local' : 'ephemeral_fallback';
    }

    const finalResolved: ResolvedSharedSecretKey = {
      keyName,
      rawSecret: winningSecret,
      keyBuffer: deriveKeyBuffer(winningSecret),
      source,
    };
    sharedKeyCache.set(keyName, finalResolved);
    return finalResolved;
  })();

  sharedKeyInFlight.set(keyName, task);
  try {
    return await task;
  } finally {
    sharedKeyInFlight.delete(keyName);
  }
}

export function getCachedSharedSecretKey(keyName: string): ResolvedSharedSecretKey | null {
  return sharedKeyCache.get(keyName) || null;
}

// ---------------------------------------------------------------------------
// Distributed Lease Election (Cloudflare R2 ETag locks w/ in-memory fallback)
// ---------------------------------------------------------------------------
interface StoredCloudLeaseDoc {
  id: string;
  holderId: string;
  leaseExpiresAtMs: number;
  heartbeatAt: string;
  acquiredAt: string;
}

const localLeaseFallbackMap = new Map<string, StoredCloudLeaseDoc>();

function buildCloudLeaseR2Key(leaseId: string): string {
  const safeId = sanitizeBusinessIdForR2(
    String(leaseId || 'default_lease')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 120) || 'default_lease'
  );
  return `platform/leases/${safeId}.json`;
}

function tryAcquireOrRenewLocalLease(
  leaseId: string,
  holderId: string,
  nowMs: number,
  expiresAtMs: number,
  nowIso: string
): { acquired: boolean; mode: 'local_fallback'; holderId: string } {
  const existing = localLeaseFallbackMap.get(leaseId);
  if (!existing || existing.holderId === holderId || existing.leaseExpiresAtMs <= nowMs) {
    localLeaseFallbackMap.set(leaseId, {
      id: leaseId,
      holderId,
      leaseExpiresAtMs: expiresAtMs,
      heartbeatAt: nowIso,
      acquiredAt: existing?.holderId === holderId ? existing.acquiredAt : nowIso,
    });
    return { acquired: true, mode: 'local_fallback', holderId };
  }
  return { acquired: false, mode: 'local_fallback', holderId: existing.holderId };
}

export async function tryAcquireOrRenewCloudLease(params: {
  leaseId: string;
  holderId: string;
  ttlMs?: number;
}): Promise<{
  acquired: boolean;
  mode: 'r2_lease' | 'local_fallback';
  holderId: string;
}> {
  const ttlMs = Math.max(10_000, params.ttlMs ?? 25_000);
  const nowMs = Date.now();
  const expiresAtMs = nowMs + ttlMs;
  const nowIso = new Date(nowMs).toISOString();

  if (!getR2ConfigStatus().configured) {
    return tryAcquireOrRenewLocalLease(params.leaseId, params.holderId, nowMs, expiresAtMs, nowIso);
  }

  const r2Key = buildCloudLeaseR2Key(params.leaseId);
  try {
    const meta = await getJsonFromR2WithMeta<StoredCloudLeaseDoc>(r2Key);
    if (!meta) {
      const createRes = await putJsonToR2Conditional({
        objectKey: r2Key,
        data: {
          id: params.leaseId,
          holderId: params.holderId,
          leaseExpiresAtMs: expiresAtMs,
          heartbeatAt: nowIso,
          acquiredAt: nowIso,
        } satisfies StoredCloudLeaseDoc,
        ifNoneMatch: '*',
      });
      return {
        acquired: createRes.ok,
        mode: 'r2_lease',
        holderId: params.holderId,
      };
    }

    const currentHolder = String(meta.data?.holderId || '');
    const currentExpiry = Number(meta.data?.leaseExpiresAtMs || 0);
    const isOurs = currentHolder === params.holderId;
    const isExpired = !Number.isFinite(currentExpiry) || currentExpiry <= nowMs;

    if (!isOurs && !isExpired) {
      return {
        acquired: false,
        mode: 'r2_lease',
        holderId: currentHolder,
      };
    }

    const updateRes = await putJsonToR2Conditional({
      objectKey: r2Key,
      data: {
        id: params.leaseId,
        holderId: params.holderId,
        leaseExpiresAtMs: expiresAtMs,
        heartbeatAt: nowIso,
        acquiredAt: isOurs ? String(meta.data?.acquiredAt || nowIso) : nowIso,
      } satisfies StoredCloudLeaseDoc,
      ...(meta.etag ? { ifMatch: meta.etag } : {}),
    });

    return {
      acquired: updateRes.ok,
      mode: 'r2_lease',
      holderId: params.holderId,
    };
  } catch {
    return tryAcquireOrRenewLocalLease(params.leaseId, params.holderId, nowMs, expiresAtMs, nowIso);
  }
}

export async function releaseCloudLease(leaseId: string, holderId: string): Promise<void> {
  const local = localLeaseFallbackMap.get(leaseId);
  if (local?.holderId === holderId) {
    localLeaseFallbackMap.delete(leaseId);
  }

  if (!getR2ConfigStatus().configured) return;

  const r2Key = buildCloudLeaseR2Key(leaseId);
  try {
    const meta = await getJsonFromR2WithMeta<StoredCloudLeaseDoc>(r2Key);
    if (!meta?.data || String(meta.data.holderId || '') !== holderId) return;

    await putJsonToR2Conditional({
      objectKey: r2Key,
      data: {
        id: leaseId,
        holderId: '',
        leaseExpiresAtMs: 0,
        heartbeatAt: new Date().toISOString(),
        acquiredAt: String(meta.data.acquiredAt || ''),
      } satisfies StoredCloudLeaseDoc,
      ...(meta.etag ? { ifMatch: meta.etag } : {}),
    }).catch(() => {});
  } catch {
    // non-fatal lease cleanup
  }
}

export function readLegacyJsonFileSafe<T = any>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
