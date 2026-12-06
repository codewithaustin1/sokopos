import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  DarajaC2BResponseType,
  DarajaConfigStatus,
  DarajaEnvironment,
  DarajaMerchantConfig,
  DarajaTransactionType,
} from '../types';
import type { DarajaCredentialsConfig } from './paymentAdapter';
import {
  deleteJsonFromR2,
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const SHORTCODE_REGEX = /^\d{4,12}$/;

interface EncryptedCipherBlock {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface StoredDarajaSecretEnvelope {
  version: 1;
  businessId: string;
  locationId?: string;
  scope: 'business' | 'branch';
  status: DarajaConfigStatus;
  environment: DarajaEnvironment;
  transactionType: DarajaTransactionType;
  shortCode: string;
  partyB?: string;
  accountReferencePrefix?: string;
  overrideEnabled?: boolean;
  encryptedConsumerKey: EncryptedCipherBlock;
  encryptedConsumerSecret: EncryptedCipherBlock;
  encryptedPasskey: EncryptedCipherBlock;
  consumerKeyMasked: string;
  consumerSecretMasked: string;
  passkeyMasked: string;
  hasCredentials: boolean;
  verifiedAt?: string;
  updatedAt: string;
  updatedBy?: string;
  lastError?: string;
  c2bRegisteredAt?: string;
  c2bResponseType?: DarajaC2BResponseType;
  c2bValidationUrl?: string;
  c2bConfirmationUrl?: string;
  c2bLastError?: string;
}

export interface ResolvedMerchantDaraja {
  scope: 'branch' | 'business';
  businessId: string;
  locationId?: string;
  metadata: DarajaMerchantConfig;
  credentials: DarajaCredentialsConfig;
}

export interface PersistedPosStkIntent {
  reference: string;
  businessId: string;
  locationId?: string;
  darajaEnv: DarajaEnvironment;
  checkoutRequestId?: string;
  merchantRequestId?: string;
  amountKes: number;
  phone?: string;
  status: 'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned';
  mpesaReceiptNumber?: string;
  resolvedBy?: string;
  gatewayResponse?: string;
  paidAt?: string;
  createdAt: string;
  updatedAt?: string;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const SECRETS_DIR = path.join(DATA_DIR, 'daraja-secrets');
const MASTER_KEY_FILE = path.join(DATA_DIR, '.daraja-vault.key');
const POS_INTENTS_FILE = path.join(DATA_DIR, 'daraja-pos-intents.json');

let cachedMasterKey: Buffer | null = null;

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function resolveDarajaMasterKey(): Buffer {
  if (cachedMasterKey) return cachedMasterKey;
  const envSecret = (process.env.DARAJA_CREDENTIALS_MASTER_KEY || '').trim();
  if (envSecret && !/^MY_/i.test(envSecret)) {
    cachedMasterKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedMasterKey;
  }
  try {
    ensureDir(DATA_DIR);
    if (fs.existsSync(MASTER_KEY_FILE)) {
      const storedHex = fs.readFileSync(MASTER_KEY_FILE, 'utf-8').trim();
      if (/^[a-f0-9]{64}$/i.test(storedHex)) {
        cachedMasterKey = Buffer.from(storedHex, 'hex');
        return cachedMasterKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(MASTER_KEY_FILE, generated.toString('hex'), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    cachedMasterKey = generated;
    return cachedMasterKey;
  } catch {
    cachedMasterKey = crypto.randomBytes(32);
    return cachedMasterKey;
  }
}

function encryptSecretValue(plaintext: string): EncryptedCipherBlock {
  const key = resolveDarajaMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

function decryptSecretValue(block?: EncryptedCipherBlock | null): string | null {
  if (!block?.ciphertext || !block?.iv || !block?.authTag) return null;
  try {
    const key = resolveDarajaMasterKey();
    const iv = Buffer.from(block.iv, 'base64');
    const authTag = Buffer.from(block.authTag, 'base64');
    const ciphertext = Buffer.from(block.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()])
      .toString('utf8')
      .trim();
    return decrypted || null;
  } catch {
    return null;
  }
}

export function maskDarajaSecret(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '••••••••';
  if (clean.length <= 6) return '••••••••';
  return `••••••••${clean.slice(-4)}`;
}

export function sanitizeLocationIdForDaraja(raw: unknown): string {
  const clean = String(raw || '').trim();
  if (!clean || clean.includes('..') || !SAFE_ID_REGEX.test(clean)) {
    throw new Error('Invalid branch locationId for Daraja configuration.');
  }
  return clean;
}

export function isValidDarajaShortcode(raw: unknown): boolean {
  const clean = String(raw || '').trim();
  return SHORTCODE_REGEX.test(clean);
}

export function normalizeDarajaEnvironment(raw: unknown): DarajaEnvironment {
  const clean = String(raw || '').trim().toLowerCase();
  return clean === 'production' || clean === 'live' ? 'production' : 'sandbox';
}

export function normalizeDarajaTransactionType(raw: unknown): DarajaTransactionType {
  return String(raw || '').trim() === 'CustomerBuyGoodsOnline'
    ? 'CustomerBuyGoodsOnline'
    : 'CustomerPayBillOnline';
}

export function buildDarajaSecretR2Key(businessId: string, locationId?: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  if (locationId && String(locationId).trim()) {
    const safeLocId = sanitizeLocationIdForDaraja(locationId);
    return `${safeBizId}/secrets/daraja-${safeLocId}.json`;
  }
  return `${safeBizId}/secrets/daraja.json`;
}

function buildLocalSecretPath(businessId: string, locationId?: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  if (locationId && String(locationId).trim()) {
    const safeLocId = sanitizeLocationIdForDaraja(locationId);
    return path.join(SECRETS_DIR, safeBizId, `daraja-${safeLocId}.json`);
  }
  return path.join(SECRETS_DIR, safeBizId, 'daraja.json');
}

export function toPublicDarajaMetadata(envelope: StoredDarajaSecretEnvelope): DarajaMerchantConfig {
  return {
    status: envelope.status,
    environment: envelope.environment,
    transactionType: envelope.transactionType,
    shortCode: envelope.shortCode,
    ...(envelope.partyB ? { partyB: envelope.partyB } : {}),
    ...(envelope.accountReferencePrefix
      ? { accountReferencePrefix: envelope.accountReferencePrefix }
      : {}),
    consumerKeyMasked: envelope.consumerKeyMasked,
    consumerSecretMasked: envelope.consumerSecretMasked,
    passkeyMasked: envelope.passkeyMasked,
    hasCredentials: envelope.hasCredentials,
    ...(envelope.scope === 'branch'
      ? { overrideEnabled: envelope.overrideEnabled !== false }
      : {}),
    ...(envelope.verifiedAt ? { verifiedAt: envelope.verifiedAt } : {}),
    updatedAt: envelope.updatedAt,
    ...(envelope.updatedBy ? { updatedBy: envelope.updatedBy } : {}),
    ...(envelope.lastError ? { lastError: envelope.lastError } : {}),
    ...(envelope.c2bRegisteredAt ? { c2bRegisteredAt: envelope.c2bRegisteredAt } : {}),
    ...(envelope.c2bResponseType ? { c2bResponseType: envelope.c2bResponseType } : {}),
    ...(envelope.c2bValidationUrl ? { c2bValidationUrl: envelope.c2bValidationUrl } : {}),
    ...(envelope.c2bConfirmationUrl ? { c2bConfirmationUrl: envelope.c2bConfirmationUrl } : {}),
    ...(envelope.c2bLastError ? { c2bLastError: envelope.c2bLastError } : {}),
  };
}

export async function readDarajaSecretEnvelope(
  businessId: string,
  locationId?: string
): Promise<StoredDarajaSecretEnvelope | null> {
  const r2Key = buildDarajaSecretR2Key(businessId, locationId);
  const localPath = buildLocalSecretPath(businessId, locationId);

  if (getR2ConfigStatus().configured) {
    try {
      const fromR2 = await getJsonFromR2<StoredDarajaSecretEnvelope>(r2Key);
      if (fromR2 && fromR2.businessId === sanitizeBusinessIdForR2(businessId)) {
        return fromR2;
      }
    } catch (err) {
      console.warn(`[DarajaVault] R2 read notice for ${r2Key}:`, err);
    }
  }

  try {
    if (fs.existsSync(localPath)) {
      const parsed = JSON.parse(fs.readFileSync(localPath, 'utf-8')) as StoredDarajaSecretEnvelope;
      if (parsed && parsed.businessId === sanitizeBusinessIdForR2(businessId)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn(`[DarajaVault] Local read notice for ${localPath}:`, err);
  }

  return null;
}

export async function writeDarajaSecretEnvelope(params: {
  businessId: string;
  locationId?: string;
  status: DarajaConfigStatus;
  environment: DarajaEnvironment;
  transactionType: DarajaTransactionType;
  shortCode: string;
  partyB?: string;
  accountReferencePrefix?: string;
  overrideEnabled?: boolean;
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  verifiedAt?: string;
  updatedBy?: string;
  lastError?: string;
  c2bRegisteredAt?: string;
  c2bResponseType?: DarajaC2BResponseType;
  c2bValidationUrl?: string;
  c2bConfirmationUrl?: string;
  c2bLastError?: string;
}): Promise<{
  envelope: StoredDarajaSecretEnvelope;
  metadata: DarajaMerchantConfig;
  storageBackend: 'r2_and_local' | 'local_only';
}> {
  const safeBizId = sanitizeBusinessIdForR2(params.businessId);
  const safeLocId =
    params.locationId && String(params.locationId).trim()
      ? sanitizeLocationIdForDaraja(params.locationId)
      : undefined;
  const nowIso = new Date().toISOString();

  const envelope: StoredDarajaSecretEnvelope = {
    version: 1,
    businessId: safeBizId,
    ...(safeLocId ? { locationId: safeLocId } : {}),
    scope: safeLocId ? 'branch' : 'business',
    status: params.status,
    environment: params.environment,
    transactionType: params.transactionType,
    shortCode: params.shortCode.trim(),
    ...(params.partyB && params.partyB.trim() ? { partyB: params.partyB.trim() } : {}),
    ...(params.accountReferencePrefix && params.accountReferencePrefix.trim()
      ? { accountReferencePrefix: params.accountReferencePrefix.trim().slice(0, 24) }
      : {}),
    ...(safeLocId ? { overrideEnabled: params.overrideEnabled !== false } : {}),
    encryptedConsumerKey: encryptSecretValue(params.consumerKey.trim()),
    encryptedConsumerSecret: encryptSecretValue(params.consumerSecret.trim()),
    encryptedPasskey: encryptSecretValue(params.passkey.trim()),
    consumerKeyMasked: maskDarajaSecret(params.consumerKey),
    consumerSecretMasked: maskDarajaSecret(params.consumerSecret),
    passkeyMasked: maskDarajaSecret(params.passkey),
    hasCredentials: true,
    ...(params.verifiedAt ? { verifiedAt: params.verifiedAt } : {}),
    updatedAt: nowIso,
    ...(params.updatedBy ? { updatedBy: params.updatedBy } : {}),
    ...(params.lastError ? { lastError: params.lastError.slice(0, 300) } : {}),
    ...(params.c2bRegisteredAt ? { c2bRegisteredAt: params.c2bRegisteredAt } : {}),
    ...(params.c2bResponseType ? { c2bResponseType: params.c2bResponseType } : {}),
    ...(params.c2bValidationUrl ? { c2bValidationUrl: params.c2bValidationUrl.slice(0, 512) } : {}),
    ...(params.c2bConfirmationUrl ? { c2bConfirmationUrl: params.c2bConfirmationUrl.slice(0, 512) } : {}),
    ...(params.c2bLastError ? { c2bLastError: params.c2bLastError.slice(0, 300) } : {}),
  };

  let storageBackend: 'r2_and_local' | 'local_only' = 'local_only';
  const r2Key = buildDarajaSecretR2Key(safeBizId, safeLocId);

  if (getR2ConfigStatus().configured) {
    await putJsonToR2({
      objectKey: r2Key,
      data: envelope,
      cacheControl: 'private, no-store, max-age=0',
      metadata: {
        businessid: safeBizId,
        scope: envelope.scope,
        ...(safeLocId ? { locationid: safeLocId } : {}),
      },
    });
    storageBackend = 'r2_and_local';
  }

  const localPath = buildLocalSecretPath(safeBizId, safeLocId);
  ensureDir(path.dirname(localPath));
  fs.writeFileSync(localPath, JSON.stringify(envelope, null, 2), {
    encoding: 'utf-8',
    mode: 0o600,
  });

  return {
    envelope,
    metadata: toPublicDarajaMetadata(envelope),
    storageBackend,
  };
}

export async function deleteDarajaSecretEnvelope(
  businessId: string,
  locationId?: string
): Promise<void> {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const safeLocId =
    locationId && String(locationId).trim()
      ? sanitizeLocationIdForDaraja(locationId)
      : undefined;
  const r2Key = buildDarajaSecretR2Key(safeBizId, safeLocId);
  const localPath = buildLocalSecretPath(safeBizId, safeLocId);

  if (getR2ConfigStatus().configured) {
    try {
      await deleteJsonFromR2(r2Key);
    } catch (err) {
      console.warn(`[DarajaVault] R2 delete notice for ${r2Key}:`, err);
    }
  }
  try {
    if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  } catch (err) {
    console.warn(`[DarajaVault] Local delete notice for ${localPath}:`, err);
  }
}

export function decryptEnvelopeCredentials(
  envelope: StoredDarajaSecretEnvelope | null
): DarajaCredentialsConfig | null {
  if (!envelope || !envelope.hasCredentials || !envelope.shortCode) return null;
  const consumerKey = decryptSecretValue(envelope.encryptedConsumerKey);
  const consumerSecret = decryptSecretValue(envelope.encryptedConsumerSecret);
  const passkey = decryptSecretValue(envelope.encryptedPasskey);
  if (!consumerKey || !consumerSecret || !passkey) return null;

  const partyB =
    envelope.transactionType === 'CustomerBuyGoodsOnline'
      ? envelope.partyB || envelope.shortCode
      : envelope.shortCode;

  return {
    environment: envelope.environment,
    transactionType: envelope.transactionType,
    shortCode: envelope.shortCode,
    partyB,
    passkey,
    consumerKey,
    consumerSecret,
    accountReferencePrefix: envelope.accountReferencePrefix,
  };
}

export async function resolveMerchantDarajaCredentials(
  businessId: string,
  locationId?: string
): Promise<ResolvedMerchantDaraja | null> {
  let safeBizId: string;
  try {
    safeBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return null;
  }

  if (locationId && String(locationId).trim()) {
    try {
      const safeLocId = sanitizeLocationIdForDaraja(locationId);
      const branchEnv = await readDarajaSecretEnvelope(safeBizId, safeLocId);
      if (branchEnv && branchEnv.overrideEnabled !== false && branchEnv.status === 'verified') {
        const creds = decryptEnvelopeCredentials(branchEnv);
        if (creds) {
          return {
            scope: 'branch',
            businessId: safeBizId,
            locationId: safeLocId,
            metadata: toPublicDarajaMetadata(branchEnv),
            credentials: creds,
          };
        }
      }
    } catch {
      // Fall back cleanly to store-wide config if locationId is invalid
    }
  }

  const bizEnv = await readDarajaSecretEnvelope(safeBizId);
  if (bizEnv && bizEnv.status === 'verified') {
    const creds = decryptEnvelopeCredentials(bizEnv);
    if (creds) {
      return {
        scope: 'business',
        businessId: safeBizId,
        metadata: toPublicDarajaMetadata(bizEnv),
        credentials: creds,
      };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Active POS STK Intent Disk Cache (survives server restarts & cashier tokens)
// ---------------------------------------------------------------------------
const POS_INTENT_TTL_MS = 24 * 60 * 60 * 1000;

function readAllPosStkIntents(): Record<string, PersistedPosStkIntent> {
  try {
    if (!fs.existsSync(POS_INTENTS_FILE)) return {};
    const raw = fs.readFileSync(POS_INTENTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, PersistedPosStkIntent>;
  } catch {
    return {};
  }
}

function writeAllPosStkIntents(records: Record<string, PersistedPosStkIntent>): void {
  try {
    ensureDir(DATA_DIR);
    const now = Date.now();
    const pruned: Record<string, PersistedPosStkIntent> = {};
    for (const [ref, item] of Object.entries(records)) {
      const ts = new Date(item.createdAt || item.updatedAt || 0).getTime();
      if (!Number.isFinite(ts) || now - ts <= POS_INTENT_TTL_MS) {
        pruned[ref] = item;
      }
    }
    fs.writeFileSync(POS_INTENTS_FILE, JSON.stringify(pruned, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch (err) {
    console.warn('[DarajaVault] Could not persist POS STK intent cache:', err);
  }
}

export function savePosStkIntent(intent: PersistedPosStkIntent): void {
  if (!intent?.reference) return;
  const all = readAllPosStkIntents();
  all[intent.reference] = {
    ...all[intent.reference],
    ...intent,
    updatedAt: new Date().toISOString(),
  };
  writeAllPosStkIntents(all);
}

export function getPosStkIntentByRef(reference: string): PersistedPosStkIntent | null {
  const cleanRef = String(reference || '').trim();
  if (!cleanRef) return null;
  const all = readAllPosStkIntents();
  return all[cleanRef] || null;
}

export function getPosStkIntentByCheckoutRequestId(
  checkoutRequestId: string
): PersistedPosStkIntent | null {
  const cleanId = String(checkoutRequestId || '').trim();
  if (!cleanId) return null;
  const all = readAllPosStkIntents();
  for (const item of Object.values(all)) {
    if (item.checkoutRequestId === cleanId) {
      return item;
    }
  }
  return null;
}
