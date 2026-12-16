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
import {
  deleteCloudDoc,
  getCachedSharedSecretKey,
  getCloudDoc,
  patchCloudDoc,
  queryCloudDocs,
  readLegacyJsonFileSafe,
  resolveSharedSecretKey,
  setCloudDoc,
} from './cloudStateStore';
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
  provider?: 'daraja' | 'intasend';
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
const LEGACY_MASTER_KEY_FILE = path.join(DATA_DIR, '.daraja-vault.key');
const LEGACY_POS_INTENTS_FILE = path.join(DATA_DIR, 'daraja-pos-intents.json');

const DARAJA_CONFIG_INDEX_COLLECTION = 'tenant_daraja_configs';
const SYSTEM_SECRETS_COLLECTION = 'system_secrets';
const POS_INTENTS_COLLECTION = 'daraja_pos_intents';
const POS_INTENT_TTL_MS = 24 * 60 * 60 * 1000;

async function resolveDarajaMasterKeyAsync(): Promise<Buffer> {
  const resolved = await resolveSharedSecretKey('daraja_vault_master', {
    envCandidates: ['DARAJA_CREDENTIALS_MASTER_KEY'],
    legacyLocalFiles: [LEGACY_MASTER_KEY_FILE],
  });
  return resolved.keyBuffer;
}

function getLegacyKeyCandidateSync(): Buffer | null {
  try {
    if (fs.existsSync(LEGACY_MASTER_KEY_FILE)) {
      const hex = fs.readFileSync(LEGACY_MASTER_KEY_FILE, 'utf-8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
      if (hex) {
        return crypto.createHash('sha256').update(hex).digest();
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function resolveDarajaMasterKeySync(): Buffer | null {
  const envSecret = (process.env.DARAJA_CREDENTIALS_MASTER_KEY || '').trim();
  if (envSecret && !/^MY_/i.test(envSecret)) {
    if (/^[a-f0-9]{64}$/i.test(envSecret)) {
      return Buffer.from(envSecret, 'hex');
    }
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  const cached = getCachedSharedSecretKey('daraja_vault_master');
  if (cached) return cached.keyBuffer;
  return getLegacyKeyCandidateSync();
}

function encryptWithKey(plaintext: string, key: Buffer): EncryptedCipherBlock {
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

function decryptWithKey(block: EncryptedCipherBlock | null | undefined, key: Buffer): string | null {
  if (!block?.ciphertext || !block?.iv || !block?.authTag) return null;
  try {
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

function buildDarajaCloudDocId(businessId: string, locationId?: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  if (locationId && String(locationId).trim()) {
    const safeLocId = sanitizeLocationIdForDaraja(locationId);
    return `${safeBizId}__${safeLocId}`;
  }
  return `${safeBizId}__default`;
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

async function indexDarajaConfigInFirestore(envelope: StoredDarajaSecretEnvelope): Promise<void> {
  const docId = buildDarajaCloudDocId(envelope.businessId, envelope.locationId);
  await setCloudDoc(DARAJA_CONFIG_INDEX_COLLECTION, docId, {
    id: docId,
    businessId: envelope.businessId,
    ...(envelope.locationId ? { locationId: envelope.locationId } : {}),
    scope: envelope.scope,
    status: envelope.status,
    environment: envelope.environment,
    transactionType: envelope.transactionType,
    shortCode: envelope.shortCode,
    ...(envelope.partyB ? { partyB: envelope.partyB } : {}),
    ...(envelope.scope === 'branch'
      ? { overrideEnabled: envelope.overrideEnabled !== false }
      : {}),
    updatedAt: envelope.updatedAt,
  }).catch(() => {});
}

export async function readDarajaSecretEnvelope(
  businessId: string,
  locationId?: string
): Promise<StoredDarajaSecretEnvelope | null> {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const r2Key = buildDarajaSecretR2Key(safeBizId, locationId);
  const docId = buildDarajaCloudDocId(safeBizId, locationId);

  if (getR2ConfigStatus().configured) {
    try {
      const fromR2 = await getJsonFromR2<StoredDarajaSecretEnvelope>(r2Key);
      if (fromR2 && fromR2.businessId === safeBizId) {
        return fromR2;
      }
    } catch (err) {
      console.warn(`[DarajaVault] R2 read notice for ${r2Key}:`, err);
    }
  }

  // Stateless Firestore fallback (when R2 is absent or unhydrated)
  const fsEnvelopeDoc = await getCloudDoc(SYSTEM_SECRETS_COLLECTION, `daraja_env__${docId}`).catch(
    () => null
  );
  if (fsEnvelopeDoc?.envelope && fsEnvelopeDoc.envelope.businessId === safeBizId) {
    return fsEnvelopeDoc.envelope as StoredDarajaSecretEnvelope;
  }

  // Legacy container-local check for seamless auto-migration
  const localPath = buildLocalSecretPath(safeBizId, locationId);
  const localEnv = readLegacyJsonFileSafe<StoredDarajaSecretEnvelope>(localPath);
  if (localEnv && localEnv.businessId === safeBizId) {
    // Auto-heal into R2 + Firestore index
    if (getR2ConfigStatus().configured) {
      putJsonToR2({
        objectKey: r2Key,
        data: localEnv,
        cacheControl: 'private, no-store, max-age=0',
      }).catch(() => {});
    }
    void indexDarajaConfigInFirestore(localEnv);
    return localEnv;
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
  storageBackend: 'r2_and_firestore' | 'firestore_only';
}> {
  const safeBizId = sanitizeBusinessIdForR2(params.businessId);
  const safeLocId =
    params.locationId && String(params.locationId).trim()
      ? sanitizeLocationIdForDaraja(params.locationId)
      : undefined;
  const nowIso = new Date().toISOString();
  const masterKey = await resolveDarajaMasterKeyAsync();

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
    encryptedConsumerKey: encryptWithKey(params.consumerKey.trim(), masterKey),
    encryptedConsumerSecret: encryptWithKey(params.consumerSecret.trim(), masterKey),
    encryptedPasskey: encryptWithKey(params.passkey.trim(), masterKey),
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

  const r2Key = buildDarajaSecretR2Key(safeBizId, safeLocId);
  const docId = buildDarajaCloudDocId(safeBizId, safeLocId);
  let storageBackend: 'r2_and_firestore' | 'firestore_only' = 'firestore_only';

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
    storageBackend = 'r2_and_firestore';
  }

  // Persist Firestore encrypted mirror + public shortcode index in parallel
  await Promise.all([
    setCloudDoc(SYSTEM_SECRETS_COLLECTION, `daraja_env__${docId}`, {
      id: `daraja_env__${docId}`,
      businessId: safeBizId,
      envelope,
      updatedAt: nowIso,
    }).catch(() => false),
    indexDarajaConfigInFirestore(envelope),
  ]);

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
  const docId = buildDarajaCloudDocId(safeBizId, safeLocId);
  const localPath = buildLocalSecretPath(safeBizId, safeLocId);

  await Promise.all([
    getR2ConfigStatus().configured
      ? deleteJsonFromR2(r2Key).catch((err) => {
          console.warn(`[DarajaVault] R2 delete notice for ${r2Key}:`, err);
        })
      : Promise.resolve(),
    deleteCloudDoc(DARAJA_CONFIG_INDEX_COLLECTION, docId).catch(() => false),
    deleteCloudDoc(SYSTEM_SECRETS_COLLECTION, `daraja_env__${docId}`).catch(() => false),
  ]);

  try {
    if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  } catch {
    // ignore local cleanup error
  }
}

export async function decryptEnvelopeCredentialsAsync(
  envelope: StoredDarajaSecretEnvelope | null
): Promise<DarajaCredentialsConfig | null> {
  if (!envelope || !envelope.hasCredentials || !envelope.shortCode) return null;
  const primaryKey = await resolveDarajaMasterKeyAsync();
  const keysToTry: Buffer[] = [primaryKey];
  const legacyKey = getLegacyKeyCandidateSync();
  if (legacyKey && !legacyKey.equals(primaryKey)) {
    keysToTry.push(legacyKey);
  }

  for (const key of keysToTry) {
    const consumerKey = decryptWithKey(envelope.encryptedConsumerKey, key);
    const consumerSecret = decryptWithKey(envelope.encryptedConsumerSecret, key);
    const passkey = decryptWithKey(envelope.encryptedPasskey, key);
    if (consumerKey && consumerSecret && passkey) {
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
  }
  return null;
}

export function decryptEnvelopeCredentials(
  envelope: StoredDarajaSecretEnvelope | null
): DarajaCredentialsConfig | null {
  if (!envelope || !envelope.hasCredentials || !envelope.shortCode) return null;
  const key = resolveDarajaMasterKeySync();
  if (!key) return null;
  const consumerKey = decryptWithKey(envelope.encryptedConsumerKey, key);
  const consumerSecret = decryptWithKey(envelope.encryptedConsumerSecret, key);
  const passkey = decryptWithKey(envelope.encryptedPasskey, key);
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
        const creds = await decryptEnvelopeCredentialsAsync(branchEnv);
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
    const creds = await decryptEnvelopeCredentialsAsync(bizEnv);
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
// Stateless POS STK Intents (Firestore primary + bounded RAM cache)
// ---------------------------------------------------------------------------
const posIntentRamCache = new Map<string, PersistedPosStkIntent>();

export async function savePosStkIntent(intent: PersistedPosStkIntent): Promise<void> {
  if (!intent?.reference) return;
  const cleanRef = String(intent.reference).trim();
  const prev = posIntentRamCache.get(cleanRef);
  const merged: PersistedPosStkIntent = {
    ...(prev || {}),
    ...intent,
    reference: cleanRef,
    updatedAt: new Date().toISOString(),
  };
  posIntentRamCache.set(cleanRef, merged);
  if (posIntentRamCache.size > 2000) {
    const oldest = posIntentRamCache.keys().next().value;
    if (oldest) posIntentRamCache.delete(oldest);
  }

  await patchCloudDoc(POS_INTENTS_COLLECTION, cleanRef, merged).catch(() => false);
}

export async function getPosStkIntentByRef(
  reference: string
): Promise<PersistedPosStkIntent | null> {
  const cleanRef = String(reference || '').trim();
  if (!cleanRef) return null;

  const remote = await getCloudDoc(POS_INTENTS_COLLECTION, cleanRef).catch(() => null);
  if (remote && remote.reference) {
    const normalized = remote as PersistedPosStkIntent;
    posIntentRamCache.set(cleanRef, normalized);
    return normalized;
  }

  return posIntentRamCache.get(cleanRef) || null;
}

export async function getPosStkIntentByCheckoutRequestId(
  checkoutRequestId: string
): Promise<PersistedPosStkIntent | null> {
  const cleanId = String(checkoutRequestId || '').trim();
  if (!cleanId) return null;

  const docs = await queryCloudDocs(POS_INTENTS_COLLECTION, 'checkoutRequestId', cleanId, 1).catch(
    () => []
  );
  if (docs[0]?.reference) {
    const normalized = docs[0] as PersistedPosStkIntent;
    posIntentRamCache.set(normalized.reference, normalized);
    return normalized;
  }

  for (const item of posIntentRamCache.values()) {
    if (item.checkoutRequestId === cleanId) {
      return item;
    }
  }
  return null;
}

export async function migrateLegacyDarajaVaultToCloud(): Promise<{
  envelopesMigrated: number;
  posIntentsMigrated: number;
}> {
  let envelopesMigrated = 0;
  let posIntentsMigrated = 0;

  // 1. Warm master key (migrates .data/.daraja-vault.key if present)
  await resolveDarajaMasterKeyAsync().catch(() => {});

  // 2. Migrate any .data/daraja-secrets/* files to R2 + Firestore
  try {
    if (fs.existsSync(SECRETS_DIR)) {
      const dirs = fs.readdirSync(SECRETS_DIR, { withFileTypes: true });
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        const bizPath = path.join(SECRETS_DIR, d.name);
        const files = fs.readdirSync(bizPath).filter((f) => f.endsWith('.json'));
        for (const f of files) {
          const parsed = readLegacyJsonFileSafe<StoredDarajaSecretEnvelope>(path.join(bizPath, f));
          if (!parsed?.businessId || !parsed.shortCode) continue;
          const docId = buildDarajaCloudDocId(parsed.businessId, parsed.locationId);
          const existingCloud = await getCloudDoc(SYSTEM_SECRETS_COLLECTION, `daraja_env__${docId}`).catch(
            () => null
          );
          if (!existingCloud) {
            if (getR2ConfigStatus().configured) {
              const r2Key = buildDarajaSecretR2Key(parsed.businessId, parsed.locationId);
              const existingR2 = await getJsonFromR2(r2Key).catch(() => null);
              if (!existingR2) {
                await putJsonToR2({
                  objectKey: r2Key,
                  data: parsed,
                  cacheControl: 'private, no-store, max-age=0',
                }).catch(() => {});
              }
            }
            await setCloudDoc(SYSTEM_SECRETS_COLLECTION, `daraja_env__${docId}`, {
              id: `daraja_env__${docId}`,
              businessId: parsed.businessId,
              envelope: parsed,
              updatedAt: parsed.updatedAt || new Date().toISOString(),
            }).catch(() => false);
            await indexDarajaConfigInFirestore(parsed);
            envelopesMigrated += 1;
          }
        }
      }
    }
  } catch {
    // ignore migration error
  }

  // 3. Migrate .data/daraja-pos-intents.json
  try {
    const legacyIntents = readLegacyJsonFileSafe<Record<string, PersistedPosStkIntent>>(
      LEGACY_POS_INTENTS_FILE
    );
    if (legacyIntents && typeof legacyIntents === 'object') {
      const now = Date.now();
      for (const item of Object.values(legacyIntents)) {
        if (!item?.reference) continue;
        const ts = new Date(item.createdAt || item.updatedAt || 0).getTime();
        if (Number.isFinite(ts) && now - ts > POS_INTENT_TTL_MS) continue;
        const existing = await getCloudDoc(POS_INTENTS_COLLECTION, item.reference).catch(() => null);
        if (!existing) {
          await patchCloudDoc(POS_INTENTS_COLLECTION, item.reference, item).catch(() => false);
          posIntentsMigrated += 1;
        }
      }
    }
  } catch {
    // ignore migration error
  }

  return { envelopesMigrated, posIntentsMigrated };
}
