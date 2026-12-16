import crypto from 'crypto';
import type {
  DarajaConfigStatus,
  DarajaEnvironment,
  IntaSendMerchantConfig,
} from '../types';
import {
  deleteCloudDoc,
  getCloudDoc,
  resolveSharedSecretKey,
  setCloudDoc,
} from './cloudStateStore';
import { sanitizeLocationIdForDaraja } from './darajaMerchantVault';
import type { IntaSendCredentialsConfig } from './paymentAdapter';
import {
  deleteJsonFromR2,
  getJsonFromR2,
  getR2ConfigStatus,
  putJsonToR2,
  sanitizeBusinessIdForR2,
} from './r2Storage';

interface EncryptedCipherBlock {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface StoredIntaSendSecretEnvelope {
  version: 1;
  businessId: string;
  locationId?: string;
  scope: 'business' | 'branch';
  status: DarajaConfigStatus;
  environment: DarajaEnvironment;
  encryptedSecretKey: EncryptedCipherBlock;
  encryptedPublicKey?: EncryptedCipherBlock;
  encryptedWebhookChallenge?: EncryptedCipherBlock;
  secretKeyMasked: string;
  publicKeyMasked?: string;
  webhookChallengeMasked?: string;
  hasCredentials: boolean;
  overrideEnabled?: boolean;
  verifiedAt?: string;
  updatedAt: string;
  updatedBy?: string;
  lastError?: string;
}

export interface ResolvedMerchantIntaSend {
  scope: 'branch' | 'business';
  businessId: string;
  locationId?: string;
  metadata: IntaSendMerchantConfig;
  credentials: IntaSendCredentialsConfig;
}

const INTASEND_CONFIG_INDEX_COLLECTION = 'tenant_intasend_configs';
const SYSTEM_SECRETS_COLLECTION = 'system_secrets';

async function resolveIntaSendMasterKeyAsync(): Promise<Buffer> {
  const resolved = await resolveSharedSecretKey('intasend_vault_master', {
    envCandidates: ['INTASEND_CREDENTIALS_MASTER_KEY', 'DARAJA_CREDENTIALS_MASTER_KEY'],
    legacyLocalFiles: [],
  });
  return resolved.keyBuffer;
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

export function maskIntaSendSecret(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 6) return '••••••••';
  return `••••••••${clean.slice(-4)}`;
}

export function inferIntaSendEnvironmentFromKeys(
  secretKey?: string | null,
  publicKey?: string | null
): DarajaEnvironment {
  const sec = String(secretKey || '').trim();
  const pub = String(publicKey || '').trim();
  if (sec.startsWith('ISSecretKey_live_') || (!sec && pub.startsWith('ISPubKey_live_'))) {
    return 'production';
  }
  return 'sandbox';
}

export function buildIntaSendSecretR2Key(businessId: string, locationId?: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  if (locationId && String(locationId).trim()) {
    const safeLocId = sanitizeLocationIdForDaraja(locationId);
    return `${safeBizId}/secrets/intasend-${safeLocId}.json`;
  }
  return `${safeBizId}/secrets/intasend.json`;
}

function buildIntaSendCloudDocId(businessId: string, locationId?: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  if (locationId && String(locationId).trim()) {
    const safeLocId = sanitizeLocationIdForDaraja(locationId);
    return `${safeBizId}__${safeLocId}`;
  }
  return `${safeBizId}__default`;
}

export function toPublicIntaSendMetadata(
  envelope: StoredIntaSendSecretEnvelope
): IntaSendMerchantConfig {
  return {
    status: envelope.status,
    environment: envelope.environment,
    secretKeyMasked: envelope.secretKeyMasked,
    ...(envelope.publicKeyMasked ? { publicKeyMasked: envelope.publicKeyMasked } : {}),
    ...(envelope.webhookChallengeMasked
      ? { webhookChallengeMasked: envelope.webhookChallengeMasked }
      : {}),
    hasCredentials: envelope.hasCredentials,
    ...(envelope.scope === 'branch'
      ? { overrideEnabled: envelope.overrideEnabled !== false }
      : {}),
    ...(envelope.verifiedAt ? { verifiedAt: envelope.verifiedAt } : {}),
    updatedAt: envelope.updatedAt,
    ...(envelope.updatedBy ? { updatedBy: envelope.updatedBy } : {}),
    ...(envelope.lastError ? { lastError: envelope.lastError } : {}),
  };
}

async function indexIntaSendConfigInFirestore(
  envelope: StoredIntaSendSecretEnvelope
): Promise<void> {
  const docId = buildIntaSendCloudDocId(envelope.businessId, envelope.locationId);
  await setCloudDoc(INTASEND_CONFIG_INDEX_COLLECTION, docId, {
    id: docId,
    businessId: envelope.businessId,
    ...(envelope.locationId ? { locationId: envelope.locationId } : {}),
    scope: envelope.scope,
    status: envelope.status,
    environment: envelope.environment,
    ...(envelope.scope === 'branch'
      ? { overrideEnabled: envelope.overrideEnabled !== false }
      : {}),
    updatedAt: envelope.updatedAt,
  }).catch(() => {});
}

export async function readIntaSendSecretEnvelope(
  businessId: string,
  locationId?: string
): Promise<StoredIntaSendSecretEnvelope | null> {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const r2Key = buildIntaSendSecretR2Key(safeBizId, locationId);
  const docId = buildIntaSendCloudDocId(safeBizId, locationId);

  if (getR2ConfigStatus().configured) {
    try {
      const fromR2 = await getJsonFromR2<StoredIntaSendSecretEnvelope>(r2Key);
      if (fromR2 && fromR2.businessId === safeBizId) {
        return fromR2;
      }
    } catch (err) {
      console.warn(`[IntaSendVault] R2 read notice for ${r2Key}:`, err);
    }
  }

  const fsEnvelopeDoc = await getCloudDoc(SYSTEM_SECRETS_COLLECTION, `intasend_env__${docId}`).catch(
    () => null
  );
  if (fsEnvelopeDoc?.envelope && fsEnvelopeDoc.envelope.businessId === safeBizId) {
    return fsEnvelopeDoc.envelope as StoredIntaSendSecretEnvelope;
  }

  return null;
}

export async function writeIntaSendSecretEnvelope(params: {
  businessId: string;
  locationId?: string;
  status: DarajaConfigStatus;
  environment?: DarajaEnvironment;
  overrideEnabled?: boolean;
  secretKey: string;
  publicKey?: string;
  webhookChallenge?: string;
  verifiedAt?: string;
  updatedBy?: string;
  lastError?: string;
}): Promise<{
  envelope: StoredIntaSendSecretEnvelope;
  metadata: IntaSendMerchantConfig;
  storageBackend: 'r2_and_firestore' | 'firestore_only';
}> {
  const safeBizId = sanitizeBusinessIdForR2(params.businessId);
  const safeLocId =
    params.locationId && String(params.locationId).trim()
      ? sanitizeLocationIdForDaraja(params.locationId)
      : undefined;
  const nowIso = new Date().toISOString();
  const masterKey = await resolveIntaSendMasterKeyAsync();

  const cleanSecret = params.secretKey.trim();
  const cleanPublic = String(params.publicKey || '').trim();
  const cleanChallenge = String(params.webhookChallenge || '').trim();
  const environment =
    params.environment || inferIntaSendEnvironmentFromKeys(cleanSecret, cleanPublic);

  const envelope: StoredIntaSendSecretEnvelope = {
    version: 1,
    businessId: safeBizId,
    ...(safeLocId ? { locationId: safeLocId } : {}),
    scope: safeLocId ? 'branch' : 'business',
    status: params.status,
    environment,
    ...(safeLocId ? { overrideEnabled: params.overrideEnabled !== false } : {}),
    encryptedSecretKey: encryptWithKey(cleanSecret, masterKey),
    ...(cleanPublic ? { encryptedPublicKey: encryptWithKey(cleanPublic, masterKey) } : {}),
    ...(cleanChallenge
      ? { encryptedWebhookChallenge: encryptWithKey(cleanChallenge, masterKey) }
      : {}),
    secretKeyMasked: maskIntaSendSecret(cleanSecret),
    ...(cleanPublic ? { publicKeyMasked: maskIntaSendSecret(cleanPublic) } : {}),
    ...(cleanChallenge ? { webhookChallengeMasked: maskIntaSendSecret(cleanChallenge) } : {}),
    hasCredentials: true,
    ...(params.verifiedAt ? { verifiedAt: params.verifiedAt } : {}),
    updatedAt: nowIso,
    ...(params.updatedBy ? { updatedBy: params.updatedBy } : {}),
    ...(params.lastError ? { lastError: params.lastError.slice(0, 300) } : {}),
  };

  const r2Key = buildIntaSendSecretR2Key(safeBizId, safeLocId);
  const docId = buildIntaSendCloudDocId(safeBizId, safeLocId);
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

  await Promise.all([
    setCloudDoc(SYSTEM_SECRETS_COLLECTION, `intasend_env__${docId}`, {
      id: `intasend_env__${docId}`,
      businessId: safeBizId,
      envelope,
      updatedAt: nowIso,
    }).catch(() => false),
    indexIntaSendConfigInFirestore(envelope),
  ]);

  return {
    envelope,
    metadata: toPublicIntaSendMetadata(envelope),
    storageBackend,
  };
}

export async function deleteIntaSendSecretEnvelope(
  businessId: string,
  locationId?: string
): Promise<void> {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const safeLocId =
    locationId && String(locationId).trim()
      ? sanitizeLocationIdForDaraja(locationId)
      : undefined;
  const r2Key = buildIntaSendSecretR2Key(safeBizId, safeLocId);
  const docId = buildIntaSendCloudDocId(safeBizId, safeLocId);

  await Promise.all([
    getR2ConfigStatus().configured
      ? deleteJsonFromR2(r2Key).catch((err) => {
          console.warn(`[IntaSendVault] R2 delete notice for ${r2Key}:`, err);
        })
      : Promise.resolve(),
    deleteCloudDoc(INTASEND_CONFIG_INDEX_COLLECTION, docId).catch(() => false),
    deleteCloudDoc(SYSTEM_SECRETS_COLLECTION, `intasend_env__${docId}`).catch(() => false),
  ]);
}

export async function decryptIntaSendEnvelopeCredentialsAsync(
  envelope: StoredIntaSendSecretEnvelope | null
): Promise<IntaSendCredentialsConfig | null> {
  if (!envelope || !envelope.hasCredentials) return null;
  const masterKey = await resolveIntaSendMasterKeyAsync();
  const secretKey = decryptWithKey(envelope.encryptedSecretKey, masterKey);
  if (!secretKey) return null;
  const publicKey = envelope.encryptedPublicKey
    ? decryptWithKey(envelope.encryptedPublicKey, masterKey) || undefined
    : undefined;
  const webhookChallenge = envelope.encryptedWebhookChallenge
    ? decryptWithKey(envelope.encryptedWebhookChallenge, masterKey) || undefined
    : undefined;

  return {
    secretKey,
    ...(publicKey ? { publicKey } : {}),
    ...(webhookChallenge ? { webhookChallenge } : {}),
    environment: envelope.environment,
  };
}

export async function resolveMerchantIntaSendCredentials(
  businessId: string,
  locationId?: string
): Promise<ResolvedMerchantIntaSend | null> {
  let safeBizId: string;
  try {
    safeBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return null;
  }

  if (locationId && String(locationId).trim()) {
    try {
      const safeLocId = sanitizeLocationIdForDaraja(locationId);
      const branchEnv = await readIntaSendSecretEnvelope(safeBizId, safeLocId);
      if (branchEnv && branchEnv.overrideEnabled !== false && branchEnv.status === 'verified') {
        const creds = await decryptIntaSendEnvelopeCredentialsAsync(branchEnv);
        if (creds) {
          return {
            scope: 'branch',
            businessId: safeBizId,
            locationId: safeLocId,
            metadata: toPublicIntaSendMetadata(branchEnv),
            credentials: creds,
          };
        }
      }
    } catch {
      // Fall back cleanly to store-wide config if locationId is invalid
    }
  }

  const bizEnv = await readIntaSendSecretEnvelope(safeBizId);
  if (bizEnv && bizEnv.status === 'verified') {
    const creds = await decryptIntaSendEnvelopeCredentialsAsync(bizEnv);
    if (creds) {
      return {
        scope: 'business',
        businessId: safeBizId,
        metadata: toPublicIntaSendMetadata(bizEnv),
        credentials: creds,
      };
    }
  }

  return null;
}
