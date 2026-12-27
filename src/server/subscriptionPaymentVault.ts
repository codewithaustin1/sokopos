import path from 'path';
import {
  getCloudDoc,
  patchCloudDoc,
  queryCloudDocs,
  readLegacyJsonFileSafe,
  setCloudDoc,
} from './cloudStateStore';
import { getJsonFromR2, getR2ConfigStatus, putJsonToR2 } from './r2Storage';

export interface PersistedSubscriptionIntent {
  reference: string;
  provider: 'daraja' | 'paystack' | 'intasend';
  flowType: 'subscription';
  channel: 'mpesa_stk' | 'card';
  amountKes: number;
  status: 'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned';
  businessId?: string;
  darajaEnv?: 'sandbox' | 'production';
  gatewayEnv?: 'sandbox' | 'production';
  ownerEmail?: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  addOnKey?: 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  purchaseKind?: 'subscription' | 'one_time_license' | 'tier_upgrade' | 'maintenance_renewal' | 'addon';
  durationDays?: number;
  checkoutRequestId?: string;
  merchantRequestId?: string;
  checkoutSignature?: string;
  authorizationUrl?: string;
  mpesaReceiptNumber?: string;
  phone?: string;
  customerEmail?: string;
  resolvedBy?: string;
  adminNote?: string;
  reconciledByEmail?: string;
  activatedSubscription?: Record<string, any>;
  gatewayResponse?: string;
  pollAttempts?: number;
  paidAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface VerifiedBusinessSubscriptionRecord {
  businessId: string;
  plan: string;
  status: 'active';
  subscription: Record<string, any>;
  firestoreSynced: boolean;
  updatedAt: string;
}

const DATA_DIR = path.join(process.cwd(), '.data');
const LEGACY_SUBSCRIPTION_INTENTS_FILE = path.join(DATA_DIR, 'subscription_intents.json');
const LEGACY_SUBSCRIPTION_ACTIVE_FILE = path.join(DATA_DIR, 'subscription_active.json');

const SUB_INTENTS_COLLECTION = 'subscription_payment_intents';
const SUB_ACTIVE_COLLECTION = 'subscription_active_records';
const SAFE_KEY_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

// Bounded in-process caches (only optimization; authoritative state lives in Firestore & R2)
const intentRamCache = new Map<string, PersistedSubscriptionIntent>();
const activeSubRamCache = new Map<string, VerifiedBusinessSubscriptionRecord>();

function sanitizeKeySegment(raw?: string | null): string | null {
  const clean = String(raw || '').trim();
  if (!clean || clean.includes('..') || !SAFE_KEY_SEGMENT_REGEX.test(clean)) {
    return null;
  }
  return clean;
}

function buildIntentR2Key(reference: string): string | null {
  const safeRef = sanitizeKeySegment(reference);
  return safeRef ? `platform/subscriptions/intents/${safeRef}.json` : null;
}

function buildHistoryR2Key(businessId: string): string | null {
  const safeBiz = sanitizeKeySegment(businessId);
  if (!safeBiz || safeBiz === 'biz-demo' || safeBiz === 'platform') return null;
  return `platform/subscriptions/history/${safeBiz}.json`;
}

function buildActiveSubR2Key(businessId: string): string | null {
  const safeBiz = sanitizeKeySegment(businessId);
  if (!safeBiz || safeBiz === 'biz-demo' || safeBiz === 'platform') return null;
  return `platform/subscriptions/active/${safeBiz}.json`;
}

async function mirrorIntentToR2Async(
  intent: PersistedSubscriptionIntent,
  businessHistory?: PersistedSubscriptionIntent[]
): Promise<void> {
  if (!getR2ConfigStatus().configured) return;

  const intentKey = buildIntentR2Key(intent.reference);
  if (intentKey) {
    await putJsonToR2({
      objectKey: intentKey,
      data: intent,
      cacheControl: 'private, no-store, max-age=0',
    }).catch((err) => {
      console.warn(`[SubscriptionVault] R2 mirror notice for ${intentKey}:`, err?.message || err);
    });
  }

  if (intent.businessId && businessHistory) {
    const historyKey = buildHistoryR2Key(intent.businessId);
    if (historyKey) {
      await putJsonToR2({
        objectKey: historyKey,
        data: {
          businessId: intent.businessId,
          updatedAt: new Date().toISOString(),
          records: businessHistory.slice(0, 100),
        },
        cacheControl: 'private, no-store, max-age=0',
      }).catch((err) => {
        console.warn(`[SubscriptionVault] R2 history mirror notice for ${historyKey}:`, err?.message || err);
      });
    }
  }
}

export async function saveSubscriptionIntent(
  intent: PersistedSubscriptionIntent
): Promise<PersistedSubscriptionIntent> {
  const cleanRef = String(intent?.reference || '').trim();
  if (!cleanRef) return intent;

  const prev =
    intentRamCache.get(cleanRef) ||
    ((await getCloudDoc(SUB_INTENTS_COLLECTION, cleanRef).catch(() => null)) as PersistedSubscriptionIntent | null) ||
    undefined;

  const merged: PersistedSubscriptionIntent = {
    ...(prev || {}),
    ...intent,
    reference: cleanRef,
    flowType: 'subscription',
    createdAt: intent.createdAt || prev?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  intentRamCache.set(cleanRef, merged);
  if (intentRamCache.size > 2000) {
    const oldest = intentRamCache.keys().next().value;
    if (oldest) intentRamCache.delete(oldest);
  }

  await setCloudDoc(SUB_INTENTS_COLLECTION, cleanRef, merged).catch(() => false);

  let bizHistory: PersistedSubscriptionIntent[] | undefined;
  if (merged.businessId && getR2ConfigStatus().configured) {
    const docs = await queryCloudDocs(SUB_INTENTS_COLLECTION, 'businessId', merged.businessId, 100).catch(
      () => []
    );
    const byRef = new Map<string, PersistedSubscriptionIntent>();
    for (const d of docs) {
      if (d?.reference) byRef.set(String(d.reference), d as PersistedSubscriptionIntent);
    }
    byRef.set(cleanRef, merged);
    bizHistory = Array.from(byRef.values()).sort((a, b) => {
      const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime() || 0;
      const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime() || 0;
      return bTime - aTime;
    });
  }

  await mirrorIntentToR2Async(merged, bizHistory);
  return merged;
}

export function getSubscriptionIntentByRef(reference: string): PersistedSubscriptionIntent | null {
  const cleanRef = String(reference || '').trim();
  if (!cleanRef) return null;
  return intentRamCache.get(cleanRef) || null;
}

export async function getSubscriptionIntentByRefAsync(
  reference: string
): Promise<PersistedSubscriptionIntent | null> {
  const cleanRef = String(reference || '').trim();
  if (!cleanRef) return null;

  const remoteFs = await getCloudDoc(SUB_INTENTS_COLLECTION, cleanRef).catch(() => null);
  if (remoteFs && remoteFs.reference) {
    const parsed = remoteFs as PersistedSubscriptionIntent;
    intentRamCache.set(cleanRef, parsed);
    return parsed;
  }

  const key = buildIntentR2Key(cleanRef);
  if (key && getR2ConfigStatus().configured) {
    try {
      const remoteR2 = await getJsonFromR2<PersistedSubscriptionIntent>(key);
      if (remoteR2 && remoteR2.reference) {
        intentRamCache.set(cleanRef, remoteR2);
        return remoteR2;
      }
    } catch (err: any) {
      console.warn(`[SubscriptionVault] R2 read notice for ${key}:`, err?.message || err);
    }
  }

  return intentRamCache.get(cleanRef) || null;
}

export async function getSubscriptionIntentByCheckoutRequestId(
  checkoutRequestId: string
): Promise<PersistedSubscriptionIntent | null> {
  const cleanId = String(checkoutRequestId || '').trim();
  if (!cleanId) return null;

  const docs = await queryCloudDocs(SUB_INTENTS_COLLECTION, 'checkoutRequestId', cleanId, 1).catch(
    () => []
  );
  if (docs[0]?.reference) {
    const parsed = docs[0] as PersistedSubscriptionIntent;
    intentRamCache.set(parsed.reference, parsed);
    return parsed;
  }

  for (const item of intentRamCache.values()) {
    if (item.checkoutRequestId === cleanId) {
      return item;
    }
  }
  return null;
}

export async function listSubscriptionIntentsByBusinessAsync(
  businessId: string
): Promise<PersistedSubscriptionIntent[]> {
  const cleanBiz = String(businessId || '').trim();
  if (!cleanBiz) return [];

  const mergedMap = new Map<string, PersistedSubscriptionIntent>();
  const key = buildHistoryR2Key(cleanBiz);

  const [fsDocs, r2Payload] = await Promise.all([
    queryCloudDocs(SUB_INTENTS_COLLECTION, 'businessId', cleanBiz, 100).catch(() => []),
    key && getR2ConfigStatus().configured
      ? getJsonFromR2<{ records?: PersistedSubscriptionIntent[] }>(key).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (Array.isArray(r2Payload?.records)) {
    for (const item of r2Payload.records) {
      if (item?.reference) mergedMap.set(item.reference, item);
    }
  }

  for (const doc of fsDocs) {
    if (!doc?.reference) continue;
    const item = doc as PersistedSubscriptionIntent;
    const prev = mergedMap.get(item.reference);
    if (!prev) {
      mergedMap.set(item.reference, item);
    } else {
      const prevUpdated = new Date(prev.updatedAt || prev.createdAt || 0).getTime() || 0;
      const fsUpdated = new Date(item.updatedAt || item.createdAt || 0).getTime() || 0;
      if (fsUpdated >= prevUpdated) {
        mergedMap.set(item.reference, item);
      }
    }
    intentRamCache.set(item.reference, mergedMap.get(item.reference)!);
  }

  for (const item of intentRamCache.values()) {
    if (item.businessId === cleanBiz && !mergedMap.has(item.reference)) {
      mergedMap.set(item.reference, item);
    }
  }

  return Array.from(mergedMap.values()).sort((a, b) => {
    const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime() || 0;
    const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime() || 0;
    return bTime - aTime;
  });
}

export async function listPendingSubscriptionIntents(): Promise<PersistedSubscriptionIntent[]> {
  const [pendingDocs, offlineDocs] = await Promise.all([
    queryCloudDocs(SUB_INTENTS_COLLECTION, 'status', 'pending', 50).catch(() => []),
    queryCloudDocs(SUB_INTENTS_COLLECTION, 'status', 'pay_offline', 25).catch(() => []),
  ]);

  const byRef = new Map<string, PersistedSubscriptionIntent>();
  for (const raw of [...pendingDocs, ...offlineDocs]) {
    if (!raw?.reference) continue;
    const item = raw as PersistedSubscriptionIntent;
    if (
      (item.provider === 'daraja' || item.provider === 'intasend') &&
      item.flowType === 'subscription' &&
      Boolean(item.checkoutRequestId) &&
      (item.status === 'pending' || item.status === 'pay_offline')
    ) {
      byRef.set(item.reference, item);
      intentRamCache.set(item.reference, item);
    }
  }

  for (const item of intentRamCache.values()) {
    if (
      (item.provider === 'daraja' || item.provider === 'intasend') &&
      item.flowType === 'subscription' &&
      Boolean(item.checkoutRequestId) &&
      (item.status === 'pending' || item.status === 'pay_offline') &&
      !byRef.has(item.reference)
    ) {
      byRef.set(item.reference, item);
    }
  }

  return Array.from(byRef.values());
}

export async function markSupersededSubscriptionIntentsAbandoned(
  businessId: string,
  reason = 'Superseded by a new subscription payment attempt.'
): Promise<PersistedSubscriptionIntent[]> {
  const cleanBiz = String(businessId || '').trim();
  if (!cleanBiz) return [];

  const allForBiz = await listSubscriptionIntentsByBusinessAsync(cleanBiz);
  const updated: PersistedSubscriptionIntent[] = [];
  const nowIso = new Date().toISOString();

  const nextHistory: PersistedSubscriptionIntent[] = [];
  for (const item of allForBiz) {
    if (
      item.flowType === 'subscription' &&
      (item.status === 'pending' || item.status === 'pay_offline')
    ) {
      const next: PersistedSubscriptionIntent = {
        ...item,
        status: 'abandoned',
        gatewayResponse: reason,
        updatedAt: nowIso,
      };
      intentRamCache.set(next.reference, next);
      await patchCloudDoc(
        SUB_INTENTS_COLLECTION,
        next.reference,
        {
          status: 'abandoned',
          gatewayResponse: reason,
          updatedAt: nowIso,
        },
        ['status', 'gatewayResponse', 'updatedAt']
      ).catch(() => false);
      updated.push(next);
      nextHistory.push(next);
    } else {
      nextHistory.push(item);
    }
  }

  if (updated.length > 0 && getR2ConfigStatus().configured) {
    for (const item of updated) {
      await mirrorIntentToR2Async(item, nextHistory);
    }
  }

  return updated;
}

export async function saveVerifiedBusinessSubscription(
  record: VerifiedBusinessSubscriptionRecord
): Promise<void> {
  const cleanBiz = String(record?.businessId || '').trim();
  if (!cleanBiz) return;

  const prev =
    activeSubRamCache.get(cleanBiz) ||
    ((await getCloudDoc(SUB_ACTIVE_COLLECTION, cleanBiz).catch(() => null)) as VerifiedBusinessSubscriptionRecord | null);

  const next: VerifiedBusinessSubscriptionRecord = {
    ...record,
    businessId: cleanBiz,
    firestoreSynced:
      record.firestoreSynced ||
      Boolean(
        prev?.firestoreSynced &&
          prev?.subscription?.lastPaymentReference === record.subscription?.lastPaymentReference
      ),
    updatedAt: record.updatedAt || new Date().toISOString(),
  };

  activeSubRamCache.set(cleanBiz, next);
  await setCloudDoc(SUB_ACTIVE_COLLECTION, cleanBiz, next).catch(() => false);

  const key = buildActiveSubR2Key(cleanBiz);
  if (key && getR2ConfigStatus().configured) {
    await putJsonToR2({
      objectKey: key,
      data: next,
      cacheControl: 'private, no-store, max-age=0',
    }).catch((err) => {
      console.warn(`[SubscriptionVault] R2 active sub mirror notice for ${key}:`, err?.message || err);
    });
  }
}

export function getVerifiedBusinessSubscription(
  businessId: string
): VerifiedBusinessSubscriptionRecord | null {
  const cleanBiz = String(businessId || '').trim();
  if (!cleanBiz) return null;
  return activeSubRamCache.get(cleanBiz) || null;
}

export async function getVerifiedBusinessSubscriptionAsync(
  businessId: string
): Promise<VerifiedBusinessSubscriptionRecord | null> {
  const cleanBiz = String(businessId || '').trim();
  if (!cleanBiz) return null;

  const remoteFs = await getCloudDoc(SUB_ACTIVE_COLLECTION, cleanBiz).catch(() => null);
  if (remoteFs && remoteFs.businessId && remoteFs.subscription) {
    const parsed = remoteFs as VerifiedBusinessSubscriptionRecord;
    activeSubRamCache.set(cleanBiz, parsed);
    return parsed;
  }

  const key = buildActiveSubR2Key(cleanBiz);
  if (key && getR2ConfigStatus().configured) {
    try {
      const remoteR2 = await getJsonFromR2<VerifiedBusinessSubscriptionRecord>(key);
      if (remoteR2 && remoteR2.businessId && remoteR2.subscription) {
        activeSubRamCache.set(cleanBiz, remoteR2);
        return remoteR2;
      }
    } catch (err: any) {
      console.warn(`[SubscriptionVault] R2 active sub read notice for ${key}:`, err?.message || err);
    }
  }

  return activeSubRamCache.get(cleanBiz) || null;
}

export async function migrateLegacySubscriptionVaultToCloud(): Promise<{
  intentsMigrated: number;
  activeMigrated: number;
}> {
  let intentsMigrated = 0;
  let activeMigrated = 0;

  const legacyIntents = readLegacyJsonFileSafe<Record<string, PersistedSubscriptionIntent>>(
    LEGACY_SUBSCRIPTION_INTENTS_FILE
  );
  if (legacyIntents && typeof legacyIntents === 'object') {
    for (const item of Object.values(legacyIntents)) {
      if (!item?.reference) continue;
      const existing = await getCloudDoc(SUB_INTENTS_COLLECTION, item.reference).catch(() => null);
      if (!existing) {
        await setCloudDoc(SUB_INTENTS_COLLECTION, item.reference, item).catch(() => false);
        const r2Key = buildIntentR2Key(item.reference);
        if (r2Key && getR2ConfigStatus().configured) {
          await putJsonToR2({
            objectKey: r2Key,
            data: item,
            cacheControl: 'private, no-store, max-age=0',
          }).catch(() => {});
        }
        intentsMigrated += 1;
      }
    }
  }

  const legacyActive = readLegacyJsonFileSafe<Record<string, VerifiedBusinessSubscriptionRecord>>(
    LEGACY_SUBSCRIPTION_ACTIVE_FILE
  );
  if (legacyActive && typeof legacyActive === 'object') {
    for (const rec of Object.values(legacyActive)) {
      if (!rec?.businessId || !rec.subscription) continue;
      const existing = await getCloudDoc(SUB_ACTIVE_COLLECTION, rec.businessId).catch(() => null);
      if (!existing) {
        await saveVerifiedBusinessSubscription(rec);
        activeMigrated += 1;
      }
    }
  }

  return { intentsMigrated, activeMigrated };
}
