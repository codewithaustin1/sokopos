import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { DarajaC2BReceipt } from '../types';
import {
  readDarajaSecretEnvelope,
  type StoredDarajaSecretEnvelope,
} from './darajaMerchantVault';
import { sanitizeBusinessIdForR2 } from './r2Storage';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const SECRETS_DIR = path.join(DATA_DIR, 'daraja-secrets');
const C2B_INBOX_FILE = path.join(DATA_DIR, 'daraja-c2b-inbox.json');
const C2B_TTL_MS = 48 * 60 * 60 * 1000;
const MAX_C2B_RECEIPTS_PER_BUSINESS = 300;
const MAX_C2B_TOTAL_RECEIPTS = 2500;

export type C2BSseEventType = 'c2b_received' | 'c2b_claimed' | 'c2b_released';

export interface C2BSseListener {
  id: string;
  businessId: string;
  locationId?: string;
  send: (event: C2BSseEventType, receipt: DarajaC2BReceipt) => void;
}

const listenersByBusiness = new Map<string, Map<string, C2BSseListener>>();
let c2bInboxCache: DarajaC2BReceipt[] | null = null;

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function resolveC2BHmacKey(): string {
  const configured =
    (process.env.DARAJA_CALLBACK_SECRET || '').trim() ||
    (process.env.DARAJA_CREDENTIALS_MASTER_KEY || '').trim();
  if (configured && !/^MY_/i.test(configured)) {
    return `c2b-v2:${configured}`;
  }
  const fallbackKeyFile = path.join(DATA_DIR, '.daraja-vault.key');
  try {
    if (fs.existsSync(fallbackKeyFile)) {
      const hex = fs.readFileSync(fallbackKeyFile, 'utf-8').trim();
      if (hex) return `c2b-v2:${hex}`;
    }
  } catch {
    // fallback below
  }
  return 'c2b-v2:sokopos-ephemeral-local-secret';
}

export function signC2BTenantToken(businessId: string, locationId?: string): string {
  const payload = `${businessId.trim()}|${String(locationId || '').trim()}`;
  return crypto
    .createHmac('sha256', resolveC2BHmacKey())
    .update(payload)
    .digest('hex')
    .slice(0, 28);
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
  // Safaricom C2B v2 masks/hashes MSISDN as a 64-char SHA-256 hex digest for privacy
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

function pruneReceipts(list: DarajaC2BReceipt[]): DarajaC2BReceipt[] {
  const now = Date.now();
  const valid = list.filter((item) => {
    const ts = new Date(item.receivedAt || 0).getTime();
    return !Number.isFinite(ts) || now - ts <= C2B_TTL_MS;
  });

  // Sort newest first
  valid.sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime());

  const perBizCounts = new Map<string, number>();
  const bounded: DarajaC2BReceipt[] = [];
  for (const item of valid) {
    const count = perBizCounts.get(item.businessId) || 0;
    if (count >= MAX_C2B_RECEIPTS_PER_BUSINESS) continue;
    perBizCounts.set(item.businessId, count + 1);
    bounded.push(item);
    if (bounded.length >= MAX_C2B_TOTAL_RECEIPTS) break;
  }
  return bounded;
}

function loadInboxFromDisk(): DarajaC2BReceipt[] {
  if (c2bInboxCache) return c2bInboxCache;
  try {
    if (fs.existsSync(C2B_INBOX_FILE)) {
      const raw = fs.readFileSync(C2B_INBOX_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        c2bInboxCache = pruneReceipts(parsed as DarajaC2BReceipt[]);
        return c2bInboxCache;
      }
    }
  } catch (err) {
    console.warn('[DarajaC2B] Failed reading inbox disk cache:', err);
  }
  c2bInboxCache = [];
  return c2bInboxCache;
}

function persistInboxToDisk(items: DarajaC2BReceipt[]): void {
  const pruned = pruneReceipts(items);
  c2bInboxCache = pruned;
  try {
    ensureDir(DATA_DIR);
    fs.writeFileSync(C2B_INBOX_FILE, JSON.stringify(pruned, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch (err) {
    console.warn('[DarajaC2B] Failed writing inbox disk cache:', err);
  }
}

function broadcastC2BEvent(
  event: C2BSseEventType,
  receipt: DarajaC2BReceipt
): void {
  const bizListeners = listenersByBusiness.get(receipt.businessId);
  if (!bizListeners || bizListeners.size === 0) return;

  for (const listener of bizListeners.values()) {
    // If receipt is tied to a branch-specific override locationId, only deliver to that branch
    // (or all terminals if receipt has no location restriction / store-wide shortcode)
    if (
      receipt.locationId &&
      listener.locationId &&
      receipt.locationId !== listener.locationId
    ) {
      continue;
    }
    try {
      listener.send(event, receipt);
    } catch {
      // Listener cleanup happens on socket close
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

export function listC2BReceiptsForBusiness(
  businessId: string,
  locationId?: string,
  limit = 60
): DarajaC2BReceipt[] {
  const cleanBiz = String(businessId || '').trim();
  const cleanLoc = locationId ? String(locationId).trim() : undefined;
  const all = loadInboxFromDisk();
  return all
    .filter(
      (item) =>
        item.businessId === cleanBiz &&
        (!item.locationId || !cleanLoc || item.locationId === cleanLoc)
    )
    .slice(0, Math.max(1, Math.min(limit, 200)));
}

/**
 * Resolves a businessId/locationId from a Daraja C2B payload via signed query parameters
 * or by matching BusinessShortCode against local encrypted merchant vault envelopes.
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
    const valid = verifyC2BTenantToken(cleanBiz, cleanLoc, cleanSig);
    if (valid) {
      const env = await readDarajaSecretEnvelope(cleanBiz, cleanLoc).catch(() => null);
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

  // Fallback lookup by BusinessShortCode if merchant pasted bare URL without query signature
  if (cleanShortCode && fs.existsSync(SECRETS_DIR)) {
    const candidates: Array<{ businessId: string; locationId?: string }> = [];
    try {
      const bizDirs = fs.readdirSync(SECRETS_DIR, { withFileTypes: true });
      for (const dir of bizDirs) {
        if (!dir.isDirectory()) continue;
        const bizPath = path.join(SECRETS_DIR, dir.name);
        const files = fs.readdirSync(bizPath).filter((f) => f.endsWith('.json'));
        for (const file of files) {
          try {
            const parsed = JSON.parse(
              fs.readFileSync(path.join(bizPath, file), 'utf-8')
            ) as StoredDarajaSecretEnvelope;
            if (
              parsed &&
              parsed.status === 'verified' &&
              (parsed.shortCode === cleanShortCode || parsed.partyB === cleanShortCode)
            ) {
              candidates.push({
                businessId: parsed.businessId,
                locationId: parsed.scope === 'branch' ? parsed.locationId : undefined,
              });
            }
          } catch {
            // Skip unreadable vault file
          }
        }
      }
    } catch {
      // ignore scan error
    }

    // Only auto-match unsigned fallback if unambiguously mapped to a single tenant
    if (candidates.length === 1) {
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

export function ingestC2BReceipt(params: {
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
}): { inserted: boolean; receipt: DarajaC2BReceipt } {
  const cleanBiz = sanitizeBusinessIdForR2(params.businessId);
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  if (!cleanTransId) {
    throw new Error('TransID is required for C2B ingestion.');
  }

  const all = loadInboxFromDisk();
  const existing = all.find(
    (item) => item.businessId === cleanBiz && item.transId === cleanTransId
  );
  if (existing) {
    return { inserted: false, receipt: existing };
  }

  const receipt: DarajaC2BReceipt = {
    id: `${cleanBiz}:${cleanTransId}`,
    businessId: cleanBiz,
    ...(params.locationId ? { locationId: String(params.locationId).trim() } : {}),
    shortCode: String(params.shortCode || '').trim(),
    transactionType: String(params.transactionType || 'Buy Goods').trim(),
    transId: cleanTransId,
    transAmount: Number(Number(params.transAmount).toFixed(2)),
    transTime: String(params.transTime || '').trim() || new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    ...(params.billRefNumber ? { billRefNumber: String(params.billRefNumber).trim().slice(0, 48) } : {}),
    ...(params.invoiceNumber ? { invoiceNumber: String(params.invoiceNumber).trim().slice(0, 48) } : {}),
    ...(params.payerDisplayName ? { payerDisplayName: params.payerDisplayName } : {}),
    ...(params.payerPhoneMasked ? { payerPhoneMasked: params.payerPhoneMasked } : {}),
    ...(params.isSimulated ? { isSimulated: true } : {}),
    source: params.source,
    status: 'available',
  };

  persistInboxToDisk([receipt, ...all]);
  broadcastC2BEvent('c2b_received', receipt);
  return { inserted: true, receipt };
}

export function claimC2BReceipt(params: {
  businessId: string;
  transId: string;
  cashierId: string;
  cashierName: string;
  terminalName: string;
  locationId?: string;
}): {
  success: boolean;
  conflict?: boolean;
  notFound?: boolean;
  error?: string;
  receipt?: DarajaC2BReceipt;
} {
  const cleanBiz = String(params.businessId || '').trim();
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  const all = loadInboxFromDisk();
  const idx = all.findIndex(
    (item) => item.businessId === cleanBiz && item.transId === cleanTransId
  );
  if (idx === -1) {
    return {
      success: false,
      notFound: true,
      error: `M-Pesa receipt ${cleanTransId} was not found in the live branch inbox.`,
    };
  }

  const target = all[idx];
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
    status: 'claimed',
    claimedAt: new Date().toISOString(),
    claimedByCashierId: String(params.cashierId || '').trim(),
    claimedByCashierName: String(params.cashierName || 'Cashier').trim(),
    claimedByTerminal: String(params.terminalName || 'POS Terminal').trim(),
    ...(params.locationId ? { claimedLocationId: String(params.locationId).trim() } : {}),
  };

  const next = [...all];
  next[idx] = updated;
  persistInboxToDisk(next);
  broadcastC2BEvent('c2b_claimed', updated);

  return { success: true, receipt: updated };
}

export function attachSaleToClaimedC2BReceipt(params: {
  businessId: string;
  transId: string;
  transactionId: string;
  receiptNumber: string;
}): DarajaC2BReceipt | null {
  const cleanBiz = String(params.businessId || '').trim();
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  const all = loadInboxFromDisk();
  const idx = all.findIndex(
    (item) => item.businessId === cleanBiz && item.transId === cleanTransId
  );
  if (idx === -1) return null;

  const updated: DarajaC2BReceipt = {
    ...all[idx],
    status: 'claimed',
    claimedTransactionId: String(params.transactionId || '').trim(),
    claimedReceiptNumber: String(params.receiptNumber || '').trim(),
  };
  const next = [...all];
  next[idx] = updated;
  persistInboxToDisk(next);
  broadcastC2BEvent('c2b_claimed', updated);
  return updated;
}

export function releaseC2BReceipt(params: {
  businessId: string;
  transId: string;
  cashierId?: string;
  forceOwnerOrManager?: boolean;
}): {
  success: boolean;
  error?: string;
  receipt?: DarajaC2BReceipt;
} {
  const cleanBiz = String(params.businessId || '').trim();
  const cleanTransId = String(params.transId || '').trim().toUpperCase();
  const all = loadInboxFromDisk();
  const idx = all.findIndex(
    (item) => item.businessId === cleanBiz && item.transId === cleanTransId
  );
  if (idx === -1) {
    return { success: false, error: 'C2B receipt not found.' };
  }

  const target = all[idx];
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

  const updated: DarajaC2BReceipt = {
    ...target,
    status: 'available',
    claimedAt: undefined,
    claimedByCashierId: undefined,
    claimedByCashierName: undefined,
    claimedByTerminal: undefined,
    claimedLocationId: undefined,
    claimedTransactionId: undefined,
    claimedReceiptNumber: undefined,
  };
  const next = [...all];
  next[idx] = updated;
  persistInboxToDisk(next);
  broadcastC2BEvent('c2b_released', updated);
  return { success: true, receipt: updated };
}
