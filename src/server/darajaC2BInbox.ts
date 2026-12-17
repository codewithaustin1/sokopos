import crypto from 'crypto';
import path from 'path';
import type { DarajaC2BReceipt } from '../types';
import {
  commitCloudWrite,
  getCachedSharedSecretKey,
  getCloudDocWithMeta,
  queryCloudDocs,
  readLegacyJsonFileSafe,
  resolveSharedSecretKey,
  runCloudStructuredQuery,
  toCloudFirestoreValue,
} from './cloudStateStore';
import {
  readDarajaSecretEnvelope,
  type StoredDarajaSecretEnvelope,
} from './darajaMerchantVault';
import {
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const C2B_INBOX_COLLECTION = 'daraja_c2b_receipts';
const DARAJA_CONFIG_INDEX_COLLECTION = 'tenant_daraja_configs';
const LEGACY_C2B_INBOX_FILE = path.join(DATA_DIR, 'daraja-c2b-inbox.json');
const LEGACY_DARAJA_KEY_FILE = path.join(DATA_DIR, '.daraja-vault.key');

const C2B_TTL_MS = 48 * 60 * 60 * 1000;
const MAX_C2B_RECEIPTS_PER_BUSINESS = 300;

export type C2BSseEventType = 'c2b_received' | 'c2b_claimed' | 'c2b_released';

export interface TenantDirtySsePayload {
  businessId: string;
  dirtyVersion: number;
  lastChangeAt: string;
  scopes: string[];
  reason: string;
}

export interface C2BSseListener {
  id: string;
  businessId: string;
  locationId?: string;
  send: (event: C2BSseEventType, receipt: DarajaC2BReceipt) => void;
  sendTenantDirty?: (payload: TenantDirtySsePayload) => void;
}

const listenersByBusiness = new Map<string, Map<string, C2BSseListener>>();
const localFallbackReceipts = new Map<string, DarajaC2BReceipt>();

const C2B_INBOX_MEM_TTL_MS = 20_000;
const SHORTCODE_CACHE_TTL_MS = 5 * 60_000;
const c2bInboxMemCache = new Map<
  string,
  { receipts: DarajaC2BReceipt[]; cachedAtMs: number }
>();
const c2bCacheWriteChains = new Map<string, Promise<void>>();
const shortCodeMerchantCache = new Map<
  string,
  { businessId: string; locationId?: string; cachedAtMs: number }
>();

function buildC2BInboxR2Key(businessId: string): string {
  const safeBiz = sanitizeBusinessIdForR2(businessId);
  return `${safeBiz}/payments/c2b-inbox.json`;
}

function pruneAndSortC2BReceipts(receipts: DarajaC2BReceipt[], nowMs = Date.now()): DarajaC2BReceipt[] {
  const deduped = new Map<string, DarajaC2BReceipt>();
  for (const r of receipts) {
    if (!r || !r.businessId || !r.transId) continue;
    const ts = new Date(r.receivedAt || 0).getTime();
    if (Number.isFinite(ts) && nowMs - ts > C2B_TTL_MS) continue;
    const key = buildC2BDocId(r.businessId, r.transId);
    deduped.set(key, r);
  }
  return Array.from(deduped.values())
    .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
    .slice(0, MAX_C2B_RECEIPTS_PER_BUSINESS);
}

async function persistC2BInboxCacheToR2(businessId: string, receipts: DarajaC2BReceipt[]): Promise<void> {
  const cleanBiz = sanitizeBusinessIdForR2(businessId);
  const pruned = pruneAndSortC2BReceipts(receipts);
  c2bInboxMemCache.set(cleanBiz, { receipts: pruned, cachedAtMs: Date.now() });
  if (!getR2ConfigStatus().configured) return;
  try {
    await putJsonToR2({
      objectKey: buildC2BInboxR2Key(cleanBiz),
      data: {
        version: 1,
        businessId: cleanBiz,
        updatedAt: new Date().toISOString(),
        receipts: pruned,
      },
    });
  } catch {
    // non-fatal R2 cache update
  }
}

function enqueueC2BReceiptCacheUpsert(businessId: string, receipt: DarajaC2BReceipt): void {
  const cleanBiz = String(businessId || '').trim();
  if (!cleanBiz) return;

  const prev = c2bCacheWriteChains.get(cleanBiz) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      let base: DarajaC2BReceipt[] = [];
      const mem = c2bInboxMemCache.get(cleanBiz);
      if (mem) {
        base = mem.receipts;
      } else if (getR2ConfigStatus().configured) {
        const r2Doc = await getJsonFromR2<{ receipts?: unknown[] }>(
          buildC2BInboxR2Key(cleanBiz)
        ).catch(() => null);
        if (Array.isArray(r2Doc?.receipts)) {
          base = r2Doc.receipts
            .map((raw) => normalizeReceiptFromDoc(raw as Record<string, any>))
            .filter(Boolean) as DarajaC2BReceipt[];
        }
      }

      const targetKey = buildC2BDocId(cleanBiz, receipt.transId);
      const nextList = [
        receipt,
        ...base.filter((item) => buildC2BDocId(item.businessId, item.transId) !== targetKey),
      ];
      await persistC2BInboxCacheToR2(cleanBiz, nextList);
    })
    .finally(() => {
      if (c2bCacheWriteChains.get(cleanBiz) === next) {
        c2bCacheWriteChains.delete(cleanBiz);
      }
    });

  c2bCacheWriteChains.set(cleanBiz, next);
}

function buildC2BDocId(businessId: string, transId: string): string {
  const safeBiz = sanitizeBusinessIdForR2(businessId);
  const safeTrans = String(transId || '')
    .trim()
    .toUpperCase()
    .replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${safeBiz}__${safeTrans}`;
}

async function resolveC2BHmacKeyAsync(): Promise<string> {
  const callbackSecret = (process.env.DARAJA_CALLBACK_SECRET || '').trim();
  if (callbackSecret && !/^MY_/i.test(callbackSecret)) {
    return `c2b-v2:${callbackSecret}`;
  }
  const master = await resolveSharedSecretKey('daraja_vault_master', {
    envCandidates: ['DARAJA_CREDENTIALS_MASTER_KEY', 'DARAJA_CALLBACK_SECRET'],
    legacyLocalFiles: [LEGACY_DARAJA_KEY_FILE],
  });
  return `c2b-v2:${master.rawSecret}`;
}

function resolveC2BHmacKeySync(): string {
  const callbackSecret = (process.env.DARAJA_CALLBACK_SECRET || '').trim();
  if (callbackSecret && !/^MY_/i.test(callbackSecret)) {
    return `c2b-v2:${callbackSecret}`;
  }
  const masterEnv = (process.env.DARAJA_CREDENTIALS_MASTER_KEY || '').trim();
  if (masterEnv && !/^MY_/i.test(masterEnv)) {
    return `c2b-v2:${masterEnv}`;
  }
  const cached = getCachedSharedSecretKey('daraja_vault_master');
  if (cached?.rawSecret) {
    return `c2b-v2:${cached.rawSecret}`;
  }
  return 'c2b-v2:sokopos-ephemeral-local-secret';
}

export async function signC2BTenantTokenAsync(
  businessId: string,
  locationId?: string
): Promise<string> {
  const payload = `${businessId.trim()}|${String(locationId || '').trim()}`;
  const hmacKey = await resolveC2BHmacKeyAsync();
  return crypto
    .createHmac('sha256', hmacKey)
    .update(payload)
    .digest('hex')
    .slice(0, 28);
}

export function signC2BTenantToken(businessId: string, locationId?: string): string {
  const payload = `${businessId.trim()}|${String(locationId || '').trim()}`;
  return crypto
    .createHmac('sha256', resolveC2BHmacKeySync())
    .update(payload)
    .digest('hex')
    .slice(0, 28);
}

export async function verifyC2BTenantTokenAsync(
  businessId: string,
  locationId: string | undefined,
  providedSig: string | undefined
): Promise<boolean> {
  const cleanBiz = String(businessId || '').trim();
  const cleanSig = String(providedSig || '').trim();
  if (!cleanBiz || !cleanSig) return false;
  const expected = await signC2BTenantTokenAsync(cleanBiz, locationId);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(cleanSig, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyC2BTenantToken(
  businessId: string,
  locationId: string | undefined,
  providedSig: string | undefined
): boolean {
  const cleanBiz = String(businessId || '').trim();
  const cleanSig = String(providedSig || '').trim();
  if (!cleanBiz || !cleanSig) return false;
  const expected = signC2BTenantToken(cleanBiz, locationId);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(cleanSig, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Generates clean Daraja C2B v2 callback URLs free of Safaricom-prohibited keywords
 * (`mpesa`, `safaricom`, `query`, `sql`, `exe`, `cmd`).
 */
export async function buildCleanDarajaC2BUrlsAsync(params: {
  appBaseUrl: string;
  businessId: string;
  locationId?: string;
}): Promise<{ validationUrl: string; confirmationUrl: string }> {
  const cleanBase = params.appBaseUrl.replace(/\/+$/, '');
  const cleanBiz = sanitizeBusinessIdForR2(params.businessId);
  const cleanLoc = params.locationId ? String(params.locationId).trim() : '';
  const sig = await signC2BTenantTokenAsync(cleanBiz, cleanLoc || undefined);

  const qs = new URLSearchParams();
  qs.set('biz', cleanBiz);
  if (cleanLoc) qs.set('loc', cleanLoc);
  qs.set('sig', sig);

  return {
    validationUrl: `${cleanBase}/api/c2b/validation?${qs.toString()}`,
    confirmationUrl: `${cleanBase}/api/c2b/confirmation?${qs.toString()}`,
  };
}

export function buildCleanDarajaC2BUrls(params: {
  appBaseUrl: string;
  businessId: string;
  locationId?: string;
}): { validationUrl: string; confirmationUrl: string } {
  const cleanBase = params.appBaseUrl.replace(/\/+$/, '');
  const cleanBiz = sanitizeBusinessIdForR2(params.businessId);
  const cleanLoc = params.locationId ? String(params.locationId).trim() : '';
  const sig = signC2BTenantToken(cleanBiz, cleanLoc || undefined);

  const qs = new URLSearchParams();
  qs.set('biz', cleanBiz);
  if (cleanLoc) qs.set('loc', cleanLoc);
  qs.set('sig', sig);

  return {
    validationUrl: `${cleanBase}/api/c2b/validation?${qs.toString()}`,
    confirmationUrl: `${cleanBase}/api/c2b/confirmation?${qs.toString()}`,
  };
}

export function formatC2BPayerDetails(raw: {
  FirstName?: unknown;
  MiddleName?: unknown;
  LastName?: unknown;
  MSISDN?: unknown;
}): { payerDisplayName?: string; payerPhoneMasked?: string } {
  const parts = [raw.FirstName, raw.MiddleName, raw.LastName]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  const payerDisplayName = parts.length > 0 ? parts.join(' ').slice(0, 80) : undefined;

  const rawMsisdn = String(raw.MSISDN || '').trim();
  if (!rawMsisdn) {
    return { payerDisplayName };
  }
  if (/^[a-f0-9]{40,128}$/i.test(rawMsisdn)) {
    return {
      payerDisplayName,
      payerPhoneMasked: 'Verified Payer',
    };
  }
  const digits = rawMsisdn.replace(/\D/g, '');
  if (digits.length >= 9) {
    const tail = digits.slice(-3);
    const head = digits.startsWith('254') ? `+254 ${digits.slice(3, 6)}` : digits.slice(0, 4);
    return {
      payerDisplayName,
      payerPhoneMasked: `${head} *** ${tail}`,
    };
  }
  return {
    payerDisplayName,
    payerPhoneMasked: rawMsisdn.slice(0, 24),
  };
}

function normalizeReceiptFromDoc(raw: Record<string, any> | null): DarajaC2BReceipt | null {
  if (!raw || !raw.businessId || !raw.transId) return null;
  const businessId = String(raw.businessId).trim();
  const transId = String(raw.transId).trim().toUpperCase();
  const status: DarajaC2BReceipt['status'] = raw.status === 'claimed' ? 'claimed' : 'available';
  const source: DarajaC2BReceipt['source'] =
    raw.source === 'sandbox_simulator' ? 'sandbox_simulator' : 'daraja_webhook';

  const receipt: DarajaC2BReceipt = {
    id: String(raw.id || buildC2BDocId(businessId, transId)),
    businessId,
    ...(raw.locationId ? { locationId: String(raw.locationId) } : {}),
    shortCode: String(raw.shortCode || ''),
    transactionType: String(raw.transactionType || 'Buy Goods'),
    transId,
    transAmount: Number(raw.transAmount || 0),
    transTime: String(raw.transTime || raw.receivedAt || new Date().toISOString()),
    receivedAt: String(raw.receivedAt || new Date().toISOString()),
    ...(raw.billRefNumber ? { billRefNumber: String(raw.billRefNumber) } : {}),
    ...(raw.invoiceNumber ? { invoiceNumber: String(raw.invoiceNumber) } : {}),
    ...(raw.payerDisplayName ? { payerDisplayName: String(raw.payerDisplayName) } : {}),
    ...(raw.payerPhoneMasked ? { payerPhoneMasked: String(raw.payerPhoneMasked) } : {}),
    ...(raw.isSimulated ? { isSimulated: true } : {}),
    source,
    status,
    ...(status === 'claimed' && raw.claimedAt ? { claimedAt: String(raw.claimedAt) } : {}),
    ...(status === 'claimed' && raw.claimedByCashierId
      ? { claimedByCashierId: String(raw.claimedByCashierId) }
      : {}),
    ...(status === 'claimed' && raw.claimedByCashierName
      ? { claimedByCashierName: String(raw.claimedByCashierName) }
      : {}),
    ...(status === 'claimed' && raw.claimedByTerminal
      ? { claimedByTerminal: String(raw.claimedByTerminal) }
      : {}),
    ...(status === 'claimed' && raw.claimedLocationId
      ? { claimedLocationId: String(raw.claimedLocationId) }
      : {}),
    ...(status === 'claimed' && raw.claimedTransactionId
      ? { claimedTransactionId: String(raw.claimedTransactionId) }
      : {}),
    ...(status === 'claimed' && raw.claimedReceiptNumber
      ? { claimedReceiptNumber: String(raw.claimedReceiptNumber) }
      : {}),
  };
  return receipt;
}

function broadcastLocalC2BEvent(event: C2BSseEventType, receipt: DarajaC2BReceipt): void {
  const bizListeners = listenersByBusiness.get(receipt.businessId);
  if (!bizListeners || bizListeners.size === 0) return;

  for (const listener of bizListeners.values()) {
    if (receipt.locationId && listener.locationId && receipt.locationId !== listener.locationId) {
      continue;
    }
    try {
      listener.send(event, receipt);
    } catch {
      // handled on socket close
    }
  }
}

export function broadcastTenantDirtyEvent(payload: TenantDirtySsePayload): void {
  const bizListeners = listenersByBusiness.get(payload.businessId);
  if (!bizListeners || bizListeners.size === 0) return;

  for (const listener of bizListeners.values()) {
    if (!listener.sendTenantDirty) continue;
    try {
      listener.sendTenantDirty(payload);
    } catch {
      // handled on socket close
    }
  }
}

export function subscribeC2BStreamListener(listener: C2BSseListener): () => void {
  let bizListeners = listenersByBusiness.get(listener.businessId);
  if (!bizListeners) {
    bizListeners = new Map<string, C2BSseListener>();
    listenersByBusiness.set(listener.businessId, bizListeners);
  }
  bizListeners.set(listener.id, listener);

  return () => {
    const map = listenersByBusiness.get(listener.businessId);
    if (!map) return;
    map.delete(listener.id);
    if (map.size === 0) {
      listenersByBusiness.delete(listener.businessId);
    }
  };
}

export async function listC2BReceiptsForBusiness(
  businessId: string,
  locationId?: string,
  limit = 60
): Promise<DarajaC2BReceipt[]> {
  const cleanBiz = String(businessId || '').trim();
  const cleanLoc = locationId ? String(locationId).trim() : undefined;
  if (!cleanBiz) return [];

  const now = Date.now();
  const filterAndSlice = (list: DarajaC2BReceipt[]) =>
    pruneAndSortC2BReceipts(list, now)
      .filter((item) => !item.locationId || !cleanLoc || item.locationId === cleanLoc)
      .slice(0, Math.max(1, Math.min(limit, 200)));

  // 1. Fresh process memory cache
  const mem = c2bInboxMemCache.get(cleanBiz);
  if (mem && now - mem.cachedAtMs < C2B_INBOX_MEM_TTL_MS) {
    return filterAndSlice(mem.receipts);
  }

  // 2. R2 48-hour tenant inbox snapshot (0 Firestore reads)
  if (getR2ConfigStatus().configured) {
    const r2Doc = await getJsonFromR2<{ receipts?: unknown[] }>(
      buildC2BInboxR2Key(cleanBiz)
    ).catch(() => null);
    if (Array.isArray(r2Doc?.receipts)) {
      const normalized = r2Doc.receipts
        .map((raw) => normalizeReceiptFromDoc(raw as Record<string, any>))
        .filter(Boolean) as DarajaC2BReceipt[];
      const pruned = pruneAndSortC2BReceipts(normalized, now);
      c2bInboxMemCache.set(cleanBiz, { receipts: pruned, cachedAtMs: now });
      return filterAndSlice(pruned);
    }
  }

  // 3. Cold-start / R2-unconfigured Firestore fallback -> warms R2 + RAM cache
  const cutoffIso = new Date(now - C2B_TTL_MS).toISOString();
  const structuredRes = await runCloudStructuredQuery({
    from: [{ collectionId: C2B_INBOX_COLLECTION }],
    where: {
      compositeFilter: {
        op: 'AND',
        filters: [
          {
            fieldFilter: {
              field: { fieldPath: 'businessId' },
              op: 'EQUAL',
              value: toCloudFirestoreValue(cleanBiz),
            },
          },
          {
            fieldFilter: {
              field: { fieldPath: 'receivedAt' },
              op: 'GREATER_THAN_OR_EQUAL',
              value: toCloudFirestoreValue(cutoffIso),
            },
          },
        ],
      },
    },
    orderBy: [{ field: { fieldPath: 'receivedAt' }, direction: 'DESCENDING' }],
    limit: MAX_C2B_RECEIPTS_PER_BUSINESS,
  }).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }>, quotaExhausted: false }));

  const docs = structuredRes.ok
    ? structuredRes.docs.map((d) => d.data)
    : structuredRes.quotaExhausted
      ? []
      : await queryCloudDocs(
          C2B_INBOX_COLLECTION,
          'businessId',
          cleanBiz,
          MAX_C2B_RECEIPTS_PER_BUSINESS
        ).catch(() => []);

  const byDocId = new Map<string, DarajaC2BReceipt>();

  for (const raw of docs) {
    const rec = normalizeReceiptFromDoc(raw);
    if (!rec) continue;
    const ts = new Date(rec.receivedAt || 0).getTime();
    if (Number.isFinite(ts) && now - ts > C2B_TTL_MS) continue;
    byDocId.set(buildC2BDocId(rec.businessId, rec.transId), rec);
  }

  // Merge any local fallback entries when Firestore Admin credentials are absent
  for (const [docId, rec] of localFallbackReceipts.entries()) {
    if (rec.businessId !== cleanBiz) continue;
    const ts = new Date(rec.receivedAt || 0).getTime();
    if (Number.isFinite(ts) && now - ts > C2B_TTL_MS) {
      localFallbackReceipts.delete(docId);
      continue;
    }
    if (!byDocId.has(docId)) {
      byDocId.set(docId, rec);
    }
  }

  const combined = pruneAndSortC2BReceipts(Array.from(byDocId.values()), now);
  void persistC2BInboxCacheToR2(cleanBiz, combined);

  return filterAndSlice(combined);
}

/**
 * Resolves a businessId/locationId from a Daraja C2B payload via signed query parameters
 * or by querying Firestore `tenant_daraja_configs` by BusinessShortCode (stateless across containers).
 */
export async function resolveMerchantFromC2BWebhook(params: {
  bizQuery?: string;
  locQuery?: string;
  sigQuery?: string;
  businessShortCode?: string;
}): Promise<{
  matched: boolean;
  signatureVerified: boolean;
  businessId?: string;
  locationId?: string;
}> {
  const cleanBiz = String(params.bizQuery || '').trim();
  const cleanLoc = String(params.locQuery || '').trim() || undefined;
  const cleanSig = String(params.sigQuery || '').trim();
  const cleanShortCode = String(params.businessShortCode || '').trim();

  if (cleanBiz && cleanSig) {
    const valid = await verifyC2BTenantTokenAsync(cleanBiz, cleanLoc, cleanSig);
    if (valid) {
      const env: StoredDarajaSecretEnvelope | null = await readDarajaSecretEnvelope(cleanBiz, cleanLoc).catch(
        () => null
      );
      if (env && cleanShortCode) {
        const matchesCode = env.shortCode === cleanShortCode || env.partyB === cleanShortCode;
        if (matchesCode || env.environment === 'sandbox') {
          return {
            matched: true,
            signatureVerified: true,
            businessId: cleanBiz,
            locationId: cleanLoc,
          };
        }
      }
      return {
        matched: true,
        signatureVerified: true,
        businessId: cleanBiz,
        locationId: cleanLoc,
      };
    }
    return { matched: false, signatureVerified: false };
  }

  // Cached / stateless Firestore index lookup by BusinessShortCode / PartyB if URL has no query signature
  if (cleanShortCode) {
    const cachedShortCode = shortCodeMerchantCache.get(cleanShortCode);
    if (cachedShortCode && Date.now() - cachedShortCode.cachedAtMs < SHORTCODE_CACHE_TTL_MS) {
      return {
        matched: true,
        signatureVerified: false,
        businessId: cachedShortCode.businessId,
        locationId: cachedShortCode.locationId,
      };
    }

    const [byShortCode, byPartyB] = await Promise.all([
      queryCloudDocs(DARAJA_CONFIG_INDEX_COLLECTION, 'shortCode', cleanShortCode, 10).catch(() => []),
      queryCloudDocs(DARAJA_CONFIG_INDEX_COLLECTION, 'partyB', cleanShortCode, 10).catch(() => []),
    ]);

    const seen = new Set<string>();
    const candidates: Array<{ businessId: string; locationId?: string }> = [];
    for (const row of [...byShortCode, ...byPartyB]) {
      if (!row || row.status !== 'verified' || !row.businessId) continue;
      const biz = String(row.businessId).trim();
      const loc = row.scope === 'branch' && row.locationId ? String(row.locationId).trim() : undefined;
      const key = `${biz}::${loc || 'default'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ businessId: biz, locationId: loc });
    }

    if (candidates.length === 1) {
      shortCodeMerchantCache.set(cleanShortCode, {
        businessId: candidates[0].businessId,
        locationId: candidates[0].locationId,
        cachedAtMs: Date.now(),
      });
      return {
        matched: true,
        signatureVerified: false,
        businessId: candidates[0].businessId,
        locationId: candidates[0].locationId,
      };
    }
  }

  return { matched: false, signatureVerified: false };
}

export async function ingestC2BReceipt(params: {
  businessId: string;
  locationId?: string;
  shortCode: string;
  transactionType: string;
  transId: string;
  transAmount: number;
  transTime: string;
  billRefNumber?: string;
  invoiceNumber?: string;
  payerDisplayName?: string;
  payerPhoneMasked?: string;
  isSimulated?: boolean;
  source: 'daraja_webhook' | 'sandbox_simulator';
}): Promise<{ inserted: boolean; receipt: DarajaC2BReceipt }> {
  const cleanBiz = sanitizeBusinessIdForR2(params.businessId);
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  if (!cleanTransId) {
    throw new Error('TransID is required for C2B ingestion.');
  }

  const docId = buildC2BDocId(cleanBiz, cleanTransId);
  const receipt: DarajaC2BReceipt = {
    id: docId,
    businessId: cleanBiz,
    ...(params.locationId ? { locationId: String(params.locationId).trim() } : {}),
    shortCode: String(params.shortCode || '').trim(),
    transactionType: String(params.transactionType || 'Buy Goods').trim(),
    transId: cleanTransId,
    transAmount: Number(Number(params.transAmount).toFixed(2)),
    transTime: String(params.transTime || '').trim() || new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    ...(params.billRefNumber
      ? { billRefNumber: String(params.billRefNumber).trim().slice(0, 48) }
      : {}),
    ...(params.invoiceNumber
      ? { invoiceNumber: String(params.invoiceNumber).trim().slice(0, 48) }
      : {}),
    ...(params.payerDisplayName ? { payerDisplayName: params.payerDisplayName } : {}),
    ...(params.payerPhoneMasked ? { payerPhoneMasked: params.payerPhoneMasked } : {}),
    ...(params.isSimulated ? { isSimulated: true } : {}),
    source: params.source,
    status: 'available',
  };

  const commitRes = await commitCloudWrite({
    collection: C2B_INBOX_COLLECTION,
    docId,
    data: receipt,
    precondition: { exists: false },
  });

  if (commitRes.conflict) {
    const existingMeta = await getCloudDocWithMeta(C2B_INBOX_COLLECTION, docId).catch(() => null);
    const existing = normalizeReceiptFromDoc(existingMeta?.data || null) || receipt;
    return { inserted: false, receipt: existing };
  }

  if (!commitRes.ok) {
    const fallbackExisting = localFallbackReceipts.get(docId);
    if (fallbackExisting) {
      return { inserted: false, receipt: fallbackExisting };
    }
    localFallbackReceipts.set(docId, receipt);
  }

  enqueueC2BReceiptCacheUpsert(cleanBiz, receipt);
  broadcastLocalC2BEvent('c2b_received', receipt);
  return { inserted: true, receipt };
}

export async function claimC2BReceipt(params: {
  businessId: string;
  transId: string;
  cashierId: string;
  cashierName: string;
  terminalName: string;
  locationId?: string;
}): Promise<{
  success: boolean;
  conflict?: boolean;
  notFound?: boolean;
  error?: string;
  receipt?: DarajaC2BReceipt;
}> {
  const cleanBiz = String(params.businessId || '').trim();
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  if (!cleanBiz || !cleanTransId) {
    return { success: false, error: 'businessId and transId are required.' };
  }

  let docId: string;
  try {
    docId = buildC2BDocId(cleanBiz, cleanTransId);
  } catch (err: any) {
    return { success: false, error: err?.message || 'Invalid businessId.' };
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const meta = await getCloudDocWithMeta(C2B_INBOX_COLLECTION, docId);

    if (meta === null) {
      // Cloud Firestore Admin unavailable: use process fallback
      const localTarget = localFallbackReceipts.get(docId);
      if (!localTarget) {
        return {
          success: false,
          notFound: true,
          error: `M-Pesa receipt ${cleanTransId} was not found in the live branch inbox.`,
        };
      }
      if (localTarget.status === 'claimed') {
        const same =
          localTarget.claimedByCashierId === params.cashierId &&
          localTarget.claimedByTerminal === params.terminalName &&
          !localTarget.claimedReceiptNumber;
        if (same) return { success: true, receipt: localTarget };
        return {
          success: false,
          conflict: true,
          error: `Already claimed by ${localTarget.claimedByCashierName || 'another cashier'}${
            localTarget.claimedByTerminal ? ` (${localTarget.claimedByTerminal})` : ''
          }${localTarget.claimedReceiptNumber ? ` · Receipt ${localTarget.claimedReceiptNumber}` : ''}.`,
          receipt: localTarget,
        };
      }
      const localUpdated: DarajaC2BReceipt = {
        ...localTarget,
        status: 'claimed',
        claimedAt: new Date().toISOString(),
        claimedByCashierId: String(params.cashierId || '').trim(),
        claimedByCashierName: String(params.cashierName || 'Cashier').trim(),
        claimedByTerminal: String(params.terminalName || 'POS Terminal').trim(),
        ...(params.locationId ? { claimedLocationId: String(params.locationId).trim() } : {}),
      };
      localFallbackReceipts.set(docId, localUpdated);
      enqueueC2BReceiptCacheUpsert(cleanBiz, localUpdated);
      broadcastLocalC2BEvent('c2b_claimed', localUpdated);
      return { success: true, receipt: localUpdated };
    }

    if (!meta.exists || !meta.data) {
      return {
        success: false,
        notFound: true,
        error: `M-Pesa receipt ${cleanTransId} was not found in the live branch inbox.`,
      };
    }

    const target = normalizeReceiptFromDoc(meta.data);
    if (!target) {
      return {
        success: false,
        notFound: true,
        error: `M-Pesa receipt ${cleanTransId} could not be parsed.`,
      };
    }

    if (target.status === 'claimed') {
      const sameCashierSameTerminal =
        target.claimedByCashierId === params.cashierId &&
        target.claimedByTerminal === params.terminalName &&
        !target.claimedReceiptNumber;

      if (sameCashierSameTerminal) {
        return { success: true, receipt: target };
      }

      return {
        success: false,
        conflict: true,
        error: `Already claimed by ${target.claimedByCashierName || 'another cashier'}${
          target.claimedByTerminal ? ` (${target.claimedByTerminal})` : ''
        }${target.claimedReceiptNumber ? ` · Receipt ${target.claimedReceiptNumber}` : ''}.`,
        receipt: target,
      };
    }

    const updated: DarajaC2BReceipt = {
      ...target,
      id: docId,
      status: 'claimed',
      claimedAt: new Date().toISOString(),
      claimedByCashierId: String(params.cashierId || '').trim(),
      claimedByCashierName: String(params.cashierName || 'Cashier').trim(),
      claimedByTerminal: String(params.terminalName || 'POS Terminal').trim(),
      ...(params.locationId ? { claimedLocationId: String(params.locationId).trim() } : {}),
    };

    const commitRes = await commitCloudWrite({
      collection: C2B_INBOX_COLLECTION,
      docId,
      data: updated,
      precondition: meta.updateTime ? { updateTime: meta.updateTime } : { exists: true },
    });

    if (commitRes.ok) {
      enqueueC2BReceiptCacheUpsert(cleanBiz, updated);
      broadcastLocalC2BEvent('c2b_claimed', updated);
      return { success: true, receipt: updated };
    }

    if (!commitRes.conflict) {
      return {
        success: false,
        error: commitRes.error || 'Could not persist claim lock to Firestore.',
      };
    }
    // Conflict on concurrent updateTime -> retry loop so next read returns winner details cleanly
  }

  return {
    success: false,
    conflict: true,
    error: 'This M-Pesa receipt was just claimed by another terminal.',
  };
}

export async function attachSaleToClaimedC2BReceipt(params: {
  businessId: string;
  transId: string;
  transactionId: string;
  receiptNumber: string;
}): Promise<DarajaC2BReceipt | null> {
  const cleanBiz = String(params.businessId || '').trim();
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  if (!cleanBiz || !cleanTransId) return null;

  let docId: string;
  try {
    docId = buildC2BDocId(cleanBiz, cleanTransId);
  } catch {
    return null;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const meta = await getCloudDocWithMeta(C2B_INBOX_COLLECTION, docId);
    if (meta === null) {
      const localTarget = localFallbackReceipts.get(docId);
      if (!localTarget) return null;
      const localUpdated: DarajaC2BReceipt = {
        ...localTarget,
        status: 'claimed',
        claimedTransactionId: String(params.transactionId || '').trim(),
        claimedReceiptNumber: String(params.receiptNumber || '').trim(),
      };
      localFallbackReceipts.set(docId, localUpdated);
      enqueueC2BReceiptCacheUpsert(cleanBiz, localUpdated);
      broadcastLocalC2BEvent('c2b_claimed', localUpdated);
      return localUpdated;
    }

    if (!meta.exists || !meta.data) return null;
    const target = normalizeReceiptFromDoc(meta.data);
    if (!target) return null;

    const updated: DarajaC2BReceipt = {
      ...target,
      id: docId,
      status: 'claimed',
      claimedTransactionId: String(params.transactionId || '').trim(),
      claimedReceiptNumber: String(params.receiptNumber || '').trim(),
    };

    const commitRes = await commitCloudWrite({
      collection: C2B_INBOX_COLLECTION,
      docId,
      data: updated,
      precondition: meta.updateTime ? { updateTime: meta.updateTime } : { exists: true },
    });

    if (commitRes.ok) {
      enqueueC2BReceiptCacheUpsert(cleanBiz, updated);
      broadcastLocalC2BEvent('c2b_claimed', updated);
      return updated;
    }
    if (!commitRes.conflict) return null;
  }

  return null;
}

export async function releaseC2BReceipt(params: {
  businessId: string;
  transId: string;
  cashierId?: string;
  forceOwnerOrManager?: boolean;
}): Promise<{
  success: boolean;
  error?: string;
  receipt?: DarajaC2BReceipt;
}> {
  const cleanBiz = String(params.businessId || '').trim();
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  if (!cleanBiz || !cleanTransId) {
    return { success: false, error: 'C2B receipt not found.' };
  }

  let docId: string;
  try {
    docId = buildC2BDocId(cleanBiz, cleanTransId);
  } catch {
    return { success: false, error: 'Invalid businessId.' };
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const meta = await getCloudDocWithMeta(C2B_INBOX_COLLECTION, docId);
    if (meta === null) {
      const localTarget = localFallbackReceipts.get(docId);
      if (!localTarget) return { success: false, error: 'C2B receipt not found.' };
      if (localTarget.status === 'available') return { success: true, receipt: localTarget };
      if (localTarget.claimedReceiptNumber && !params.forceOwnerOrManager) {
        return {
          success: false,
          error: `Cannot release: already settled onto POS receipt ${localTarget.claimedReceiptNumber}.`,
        };
      }
      if (
        !params.forceOwnerOrManager &&
        params.cashierId &&
        localTarget.claimedByCashierId &&
        localTarget.claimedByCashierId !== params.cashierId
      ) {
        return {
          success: false,
          error: `Receipt is currently locked by ${localTarget.claimedByCashierName || 'another cashier'}.`,
        };
      }
      const localReleased: DarajaC2BReceipt = {
        ...localTarget,
        status: 'available',
      };
      delete localReleased.claimedAt;
      delete localReleased.claimedByCashierId;
      delete localReleased.claimedByCashierName;
      delete localReleased.claimedByTerminal;
      delete localReleased.claimedLocationId;
      delete localReleased.claimedTransactionId;
      delete localReleased.claimedReceiptNumber;
      localFallbackReceipts.set(docId, localReleased);
      enqueueC2BReceiptCacheUpsert(cleanBiz, localReleased);
      broadcastLocalC2BEvent('c2b_released', localReleased);
      return { success: true, receipt: localReleased };
    }

    if (!meta.exists || !meta.data) {
      return { success: false, error: 'C2B receipt not found.' };
    }

    const target = normalizeReceiptFromDoc(meta.data);
    if (!target) {
      return { success: false, error: 'C2B receipt not found.' };
    }
    if (target.status === 'available') {
      return { success: true, receipt: target };
    }
    if (target.claimedReceiptNumber && !params.forceOwnerOrManager) {
      return {
        success: false,
        error: `Cannot release: already settled onto POS receipt ${target.claimedReceiptNumber}.`,
      };
    }
    if (
      !params.forceOwnerOrManager &&
      params.cashierId &&
      target.claimedByCashierId &&
      target.claimedByCashierId !== params.cashierId
    ) {
      return {
        success: false,
        error: `Receipt is currently locked by ${target.claimedByCashierName || 'another cashier'}.`,
      };
    }

    const released: DarajaC2BReceipt = {
      id: docId,
      businessId: target.businessId,
      ...(target.locationId ? { locationId: target.locationId } : {}),
      shortCode: target.shortCode,
      transactionType: target.transactionType,
      transId: target.transId,
      transAmount: target.transAmount,
      transTime: target.transTime,
      receivedAt: target.receivedAt,
      ...(target.billRefNumber ? { billRefNumber: target.billRefNumber } : {}),
      ...(target.invoiceNumber ? { invoiceNumber: target.invoiceNumber } : {}),
      ...(target.payerDisplayName ? { payerDisplayName: target.payerDisplayName } : {}),
      ...(target.payerPhoneMasked ? { payerPhoneMasked: target.payerPhoneMasked } : {}),
      ...(target.isSimulated ? { isSimulated: true } : {}),
      source: target.source,
      status: 'available',
    };

    const commitRes = await commitCloudWrite({
      collection: C2B_INBOX_COLLECTION,
      docId,
      data: released,
      precondition: meta.updateTime ? { updateTime: meta.updateTime } : { exists: true },
    });

    if (commitRes.ok) {
      enqueueC2BReceiptCacheUpsert(cleanBiz, released);
      broadcastLocalC2BEvent('c2b_released', released);
      return { success: true, receipt: released };
    }
    if (!commitRes.conflict) {
      return { success: false, error: commitRes.error || 'Failed to release C2B receipt.' };
    }
  }

  return { success: false, error: 'Failed to release C2B receipt due to concurrent update.' };
}

export async function migrateLegacyLocalC2BInboxToCloud(): Promise<number> {
  const legacy = readLegacyJsonFileSafe<DarajaC2BReceipt[]>(LEGACY_C2B_INBOX_FILE);
  if (!Array.isArray(legacy) || legacy.length === 0) return 0;

  const now = Date.now();
  let migrated = 0;
  for (const item of legacy) {
    if (!item?.businessId || !item?.transId) continue;
    const ts = new Date(item.receivedAt || 0).getTime();
    if (Number.isFinite(ts) && now - ts > C2B_TTL_MS) continue;
    try {
      const docId = buildC2BDocId(item.businessId, item.transId);
      const normalized = normalizeReceiptFromDoc({ ...item, id: docId });
      if (!normalized) continue;
      const res = await commitCloudWrite({
        collection: C2B_INBOX_COLLECTION,
        docId,
        data: normalized,
        precondition: { exists: false },
      });
      if (res.ok) migrated += 1;
    } catch {
      // skip invalid record
    }
  }
  return migrated;
}
