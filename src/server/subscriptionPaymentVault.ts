import fs from 'fs';
import path from 'path';
import { getJsonFromR2, getR2ConfigStatus, putJsonToR2 } from './r2Storage';

export interface PersistedSubscriptionIntent {
  reference: string;
  provider: 'daraja' | 'paystack';
  flowType: 'subscription';
  channel: 'mpesa_stk' | 'card';
  amountKes: number;
  status: 'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned';
  businessId?: string;
  darajaEnv?: 'sandbox' | 'production';
  ownerEmail?: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual';
  durationDays?: number;
  checkoutRequestId?: string;
  merchantRequestId?: string;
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
const SUBSCRIPTION_INTENTS_FILE = path.join(DATA_DIR, 'subscription_intents.json');
const SUBSCRIPTION_ACTIVE_FILE = path.join(DATA_DIR, 'subscription_active.json');
const MAX_STORED_INTENTS = 2000;
const INTENT_HISTORY_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
const SAFE_KEY_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function sanitizeKeySegment(raw?: string | null): string | null {
  const clean = String(raw || '').trim();
  if (!clean || clean.includes('..') || !SAFE_KEY_SEGMENT_REGEX.test(clean)) {
    return null;
  }
  return clean;
}

function readAllIntents(): Record<string, PersistedSubscriptionIntent> {
  try {
    if (!fs.existsSync(SUBSCRIPTION_INTENTS_FILE)) return {};
    const raw = fs.readFileSync(SUBSCRIPTION_INTENTS_FILE, 'utf-8');
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, PersistedSubscriptionIntent>;
  } catch {
    return {};
  }
}

function writeAllIntents(records: Record<string, PersistedSubscriptionIntent>): void {
  try {
    ensureDataDir();
    const now = Date.now();
    const entries = Object.entries(records).filter(([, item]) => {
      if (!item?.reference) return false;
      if (item.status === 'pending' || item.status === 'pay_offline') return true;
      const ts = new Date(item.updatedAt || item.createdAt || 0).getTime();
      return !Number.isFinite(ts) || now - ts <= INTENT_HISTORY_RETENTION_MS;
    });

    // Enforce bounded file size by keeping most recent entries
    if (entries.length > MAX_STORED_INTENTS) {
      entries.sort((a, b) => {
        const aTime = new Date(a[1].updatedAt || a[1].createdAt || 0).getTime() || 0;
        const bTime = new Date(b[1].updatedAt || b[1].createdAt || 0).getTime() || 0;
        return bTime - aTime;
      });
      entries.length = MAX_STORED_INTENTS;
    }

    const pruned: Record<string, PersistedSubscriptionIntent> = {};
    for (const [ref, item] of entries) {
      pruned[ref] = item;
    }
    fs.writeFileSync(SUBSCRIPTION_INTENTS_FILE, JSON.stringify(pruned, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch (err) {
    console.warn('[SubscriptionVault] Could not persist subscription_intents.json:', err);
  }
}

function readAllActiveSubscriptions(): Record<string, VerifiedBusinessSubscriptionRecord> {
  try {
    if (!fs.existsSync(SUBSCRIPTION_ACTIVE_FILE)) return {};
    const raw = fs.readFileSync(SUBSCRIPTION_ACTIVE_FILE, 'utf-8');
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, VerifiedBusinessSubscriptionRecord>;
  } catch {
    return {};
  }
}

function writeAllActiveSubscriptions(
  records: Record<string, VerifiedBusinessSubscriptionRecord>
): void {
  try {
    ensureDataDir();
    fs.writeFileSync(SUBSCRIPTION_ACTIVE_FILE, JSON.stringify(records, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch (err) {
    console.warn('[SubscriptionVault] Could not persist subscription_active.json:', err);
  }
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

function mirrorIntentToR2(intent: PersistedSubscriptionIntent, businessHistory: PersistedSubscriptionIntent[]): void {
  if (!getR2ConfigStatus().configured) return;

  const intentKey = buildIntentR2Key(intent.reference);
  if (intentKey) {
    putJsonToR2({
      objectKey: intentKey,
      data: intent,
      cacheControl: 'private, no-store, max-age=0',
    }).catch((err) => {
      console.warn(`[SubscriptionVault] R2 mirror notice for ${intentKey}:`, err?.message || err);
    });
  }

  if (intent.businessId) {
    const historyKey = buildHistoryR2Key(intent.businessId);
    if (historyKey) {
      putJsonToR2({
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

export function saveSubscriptionIntent(intent: PersistedSubscriptionIntent): PersistedSubscriptionIntent {
  const cleanRef = String(intent?.reference || '').trim();
  if (!cleanRef) return intent;

  const all = readAllIntents();
  const prev = all[cleanRef];
  const merged: PersistedSubscriptionIntent = {
    ...(prev || {}),
    ...intent,
    reference: cleanRef,
    flowType: 'subscription',
    createdAt: intent.createdAt || prev?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  all[cleanRef] = merged;
  writeAllIntents(all);

  const bizHistory = merged.businessId
    ? Object.values(all)
        .filter((item) => item.businessId === merged.businessId)
        .sort((a, b) => {
          const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime() || 0;
          const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime() || 0;
          return bTime - aTime;
        })
    : [];

  mirrorIntentToR2(merged, bizHistory);
  return merged;
}

export function getSubscriptionIntentByRef(reference: string): PersistedSubscriptionIntent | null {
  const cleanRef = String(reference || '').trim();
  if (!cleanRef) return null;
  const all = readAllIntents();
  return all[cleanRef] || null;
}

export async function getSubscriptionIntentByRefAsync(
  reference: string
): Promise<PersistedSubscriptionIntent | null> {
  const local = getSubscriptionIntentByRef(reference);
  if (local) return local;

  const key = buildIntentR2Key(reference);
  if (!key || !getR2ConfigStatus().configured) return null;

  try {
    const remote = await getJsonFromR2<PersistedSubscriptionIntent>(key);
    if (remote && remote.reference) {
      const all = readAllIntents();
      all[remote.reference] = remote;
      writeAllIntents(all);
      return remote;
    }
  } catch (err: any) {
    console.warn(`[SubscriptionVault] R2 read notice for ${key}:`, err?.message || err);
  }
  return null;
}

export function getSubscriptionIntentByCheckoutRequestId(
  checkoutRequestId: string
): PersistedSubscriptionIntent | null {
  const cleanId = String(checkoutRequestId || '').trim();
  if (!cleanId) return null;
  const all = readAllIntents();
  for (const item of Object.values(all)) {
    if (item.checkoutRequestId === cleanId) {
      return item;
    }
  }
  return null;
}

export function listSubscriptionIntentsByBusiness(
  businessId: string
): PersistedSubscriptionIntent[] {
  const cleanBiz = String(businessId || '').trim();
  if (!cleanBiz) return [];
  const all = readAllIntents();
  return Object.values(all)
    .filter((item) => item.businessId === cleanBiz)
    .sort((a, b) => {
      const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime() || 0;
      const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime() || 0;
      return bTime - aTime;
    });
}

export async function listSubscriptionIntentsByBusinessAsync(
  businessId: string
): Promise<PersistedSubscriptionIntent[]> {
  const local = listSubscriptionIntentsByBusiness(businessId);
  const key = buildHistoryR2Key(businessId);
  if (!key || !getR2ConfigStatus().configured) {
    return local;
  }

  try {
    const remote = await getJsonFromR2<{ records?: PersistedSubscriptionIntent[] }>(key);
    const remoteRecords = Array.isArray(remote?.records) ? remote.records : [];
    if (remoteRecords.length === 0) return local;

    const all = readAllIntents();
    let changed = false;
    const mergedMap = new Map<string, PersistedSubscriptionIntent>();
    for (const item of remoteRecords) {
      if (!item?.reference) continue;
      mergedMap.set(item.reference, item);
      if (!all[item.reference]) {
        all[item.reference] = item;
        changed = true;
      }
    }
    for (const item of local) {
      const prev = mergedMap.get(item.reference);
      if (!prev) {
        mergedMap.set(item.reference, item);
      } else {
        const prevUpdated = new Date(prev.updatedAt || prev.createdAt || 0).getTime() || 0;
        const localUpdated = new Date(item.updatedAt || item.createdAt || 0).getTime() || 0;
        if (localUpdated >= prevUpdated) {
          mergedMap.set(item.reference, item);
        }
      }
    }
    if (changed) {
      writeAllIntents(all);
    }

    return Array.from(mergedMap.values()).sort((a, b) => {
      const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime() || 0;
      const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime() || 0;
      return bTime - aTime;
    });
  } catch (err: any) {
    console.warn(`[SubscriptionVault] R2 history read notice for ${key}:`, err?.message || err);
    return local;
  }
}

export function listPendingSubscriptionIntents(): PersistedSubscriptionIntent[] {
  const all = readAllIntents();
  return Object.values(all).filter(
    (item) =>
      item.provider === 'daraja' &&
      item.flowType === 'subscription' &&
      Boolean(item.checkoutRequestId) &&
      (item.status === 'pending' || item.status === 'pay_offline')
  );
}

export function markSupersededSubscriptionIntentsAbandoned(
  businessId: string,
  reason = 'Superseded by a new subscription payment attempt.'
): PersistedSubscriptionIntent[] {
  const cleanBiz = String(businessId || '').trim();
  if (!cleanBiz) return [];
  const all = readAllIntents();
  const updated: PersistedSubscriptionIntent[] = [];
  const nowIso = new Date().toISOString();

  for (const [ref, item] of Object.entries(all)) {
    if (
      item.businessId === cleanBiz &&
      item.flowType === 'subscription' &&
      (item.status === 'pending' || item.status === 'pay_offline')
    ) {
      const next: PersistedSubscriptionIntent = {
        ...item,
        status: 'abandoned',
        gatewayResponse: reason,
        updatedAt: nowIso,
      };
      all[ref] = next;
      updated.push(next);
    }
  }

  if (updated.length > 0) {
    writeAllIntents(all);
    const bizHistory = Object.values(all)
      .filter((item) => item.businessId === cleanBiz)
      .sort((a, b) => {
        const aTime = new Date(a.createdAt || a.updatedAt || 0).getTime() || 0;
        const bTime = new Date(b.createdAt || b.updatedAt || 0).getTime() || 0;
        return bTime - aTime;
      });
    for (const item of updated) {
      mirrorIntentToR2(item, bizHistory);
    }
  }

  return updated;
}

export function saveVerifiedBusinessSubscription(
  record: VerifiedBusinessSubscriptionRecord
): void {
  const cleanBiz = String(record?.businessId || '').trim();
  if (!cleanBiz) return;

  const all = readAllActiveSubscriptions();
  const prev = all[cleanBiz];
  const next: VerifiedBusinessSubscriptionRecord = {
    ...record,
    businessId: cleanBiz,
    firestoreSynced: record.firestoreSynced || Boolean(prev?.firestoreSynced && prev?.subscription?.lastPaymentReference === record.subscription?.lastPaymentReference),
    updatedAt: record.updatedAt || new Date().toISOString(),
  };
  all[cleanBiz] = next;
  writeAllActiveSubscriptions(all);

  const key = buildActiveSubR2Key(cleanBiz);
  if (key && getR2ConfigStatus().configured) {
    putJsonToR2({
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
  const all = readAllActiveSubscriptions();
  return all[cleanBiz] || null;
}

export async function getVerifiedBusinessSubscriptionAsync(
  businessId: string
): Promise<VerifiedBusinessSubscriptionRecord | null> {
  const local = getVerifiedBusinessSubscription(businessId);
  if (local) return local;

  const key = buildActiveSubR2Key(businessId);
  if (!key || !getR2ConfigStatus().configured) return null;

  try {
    const remote = await getJsonFromR2<VerifiedBusinessSubscriptionRecord>(key);
    if (remote && remote.businessId && remote.subscription) {
      const all = readAllActiveSubscriptions();
      all[remote.businessId] = remote;
      writeAllActiveSubscriptions(all);
      return remote;
    }
  } catch (err: any) {
    console.warn(`[SubscriptionVault] R2 active sub read notice for ${key}:`, err?.message || err);
  }
  return null;
}
