import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  documentId,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  Unsubscribe,
  DocumentReference,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { scheduleOwnerTenantDirtyPing } from './tenantSyncPing';
import {
  Business,
  BusinessLegalConsent,
  Product,
  Category,
  Location,
  Cashier,
  Customer,
  CustomerCreditLedgerEntry,
  Supplier,
  Transaction,
  SyncLogEvent,
  StoreSalesBackup,
  PlatformSettings,
  PlatformPricingConfig,
  PartnerLogoEntry,
  PricingTier,
  DEFAULT_PRICING_TIERS,
  BrandingSlotAsset,
  BrandingSlotId,
  IndustrySolutionId,
  SectionMediaEntry,
  DarajaC2BReceipt,
  PurchaseOrder,
  GoodsReceivedNote,
  StocktakeAudit,
  ShiftSummaryDispatch,
} from '../types';
import {
  BUILTIN_SECTION_SLOT_IDS,
  getBrandingSlotDocId,
  isValidSectionSlotId,
} from '../config/landingSectionRegistry';
import {
  AnalyticsDailyRollup,
  AnalyticsTarget,
  AnalyticsSavedView,
} from '../types/reporting';
import { hasLegacyTierPricing, normalizePricingTiersArray } from '../types/pricing';
import {
  extractR2KeyFromUrl,
  fetchPublicPlatformConfigManifest,
  isCdnHttpsUrl,
  isLegacyDataUri,
  isValidAvatarR2Key,
  publishPlatformManifestToR2,
  sanitizeBrandingUrlForRead,
  syncCachedBrandingFromPlatformSettings,
} from './r2StorageService';
import {
  normalizeAvatarColorClass,
  sanitizeDisplayName,
} from '../utils/avatarConfig';
import {
  sanitizeEtimsDataPinsForFirestore,
  sanitizeKraPinForFirestore,
} from '../utils/etimsFiscalMapper';
import {
  sanitizeManualMpesaAccount,
  sanitizeManualMpesaForFirestore,
  sanitizeManualMpesaNumber,
} from '../utils/manualMpesaConfig';
import { withNormalizedCustomerSearchFields } from './customerSearchUtils';

function sanitizeCashierAvatarFields(
  raw: Record<string, any>,
  businessId?: string
): Record<string, any> {
  const next: Record<string, any> = { ...raw };
  const effectiveBiz = String(businessId || next.businessId || '').trim();
  if ('displayName' in next) {
    next.displayName = sanitizeDisplayName(next.displayName);
  }
  if ('avatarColor' in next) {
    next.avatarColor = normalizeAvatarColorClass(next.avatarColor);
  }
  if ('avatarUrl' in next) {
    const rawUrl = String(next.avatarUrl || '').trim();
    next.avatarUrl = rawUrl && isCdnHttpsUrl(rawUrl) ? rawUrl : '';
  }
  if ('avatarR2Key' in next) {
    const rawKey = String(next.avatarR2Key || '').trim();
    next.avatarR2Key =
      rawKey && isValidAvatarR2Key(rawKey, effectiveBiz || undefined) ? rawKey : '';
  }
  return next;
}

function sanitizeBusinessTaxForFirestore(biz: Record<string, any>): Record<string, any> {
  const next: Record<string, any> = { ...biz };
  delete next.digitaxApiKey;
  delete next.digitax_api_key;
  delete next.darajaConsumerKey;
  delete next.darajaConsumerSecret;
  delete next.darajaPasskey;

  if ('taxNumber' in next) {
    next.taxNumber = sanitizeKraPinForFirestore(next.taxNumber, { clearInvalidWithEmptyString: true }) ?? '';
  }

  if (next.taxSettings && typeof next.taxSettings === 'object') {
    const ts: Record<string, any> = { ...next.taxSettings };
    delete ts.digitaxApiKey;
    delete ts.digitax_api_key;
    if ('taxNumber' in ts) {
      ts.taxNumber = sanitizeKraPinForFirestore(ts.taxNumber, { clearInvalidWithEmptyString: true }) ?? '';
    }
    if ('digitaxBranchId' in ts) {
      const rawBranch = typeof ts.digitaxBranchId === 'string' ? ts.digitaxBranchId.trim() : '';
      ts.digitaxBranchId =
        rawBranch && rawBranch.length <= 32 && /^[a-zA-Z0-9_.\-]+$/.test(rawBranch) ? rawBranch : '';
    }
    next.taxSettings = ts;
  }

  return next;
}

function sanitizeBusinessBrandingForFirestore(
  branding?: Business['brandingSettings'] | null
): Business['brandingSettings'] | undefined {
  if (branding === undefined) return undefined;
  if (branding === null) return null as any;
  const cleanUrl = sanitizeBrandingUrlForRead(branding.logoUrl);
  const cleanKey =
    cleanUrl && typeof branding.r2ObjectKey === 'string' && !branding.r2ObjectKey.includes('..')
      ? branding.r2ObjectKey.trim()
      : cleanUrl
      ? extractR2KeyFromUrl(cleanUrl)
      : null;
  return {
    logoUrl: cleanUrl,
    r2ObjectKey: cleanKey,
    ...(branding.logoFileName ? { logoFileName: String(branding.logoFileName).slice(0, 160) } : {}),
    ...(branding.aspectRatio ? { aspectRatio: String(branding.aspectRatio).slice(0, 32) } : {}),
    ...(typeof branding.width === 'number' && branding.width > 0 ? { width: branding.width } : {}),
    ...(typeof branding.height === 'number' && branding.height > 0 ? { height: branding.height } : {}),
    ...(branding.updatedAt ? { updatedAt: String(branding.updatedAt).slice(0, 64) } : {}),
    ...(branding.updatedBy ? { updatedBy: String(branding.updatedBy).slice(0, 160) } : {}),
  };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const QUOTA_COOLDOWN_MS = 5 * 60 * 1000; // 5-minute cooldown when Firestore daily quota is exhausted
let firestoreQuotaCooldownUntil = 0;
let hasLoggedQuotaWarning = false;
const quotaStateListeners = new Set<(untilMs: number) => void>();

function notifyQuotaStateListeners(): void {
  quotaStateListeners.forEach((fn) => {
    try {
      fn(firestoreQuotaCooldownUntil);
    } catch {
      // ignore listener error
    }
  });
}

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code = String((error as any)?.code || '');
  const status = Number((error as any)?.status || 0);
  const msg = error instanceof Error ? error.message : String(error);
  return (
    status === 429 ||
    code === 'resource-exhausted' ||
    code === 'FIRESTORE_QUOTA_EXCEEDED' ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota limit exceeded') ||
    msg.includes('Quota exceeded') ||
    msg.includes('Free daily read units per project')
  );
}

export function isFirestoreQuotaCooldownActive(): boolean {
  return Date.now() < firestoreQuotaCooldownUntil;
}

export function getFirestoreQuotaCooldownUntilMs(): number {
  return Date.now() < firestoreQuotaCooldownUntil ? firestoreQuotaCooldownUntil : 0;
}

export function getFirestoreQuotaCooldownRemainingMs(): number {
  return Math.max(0, firestoreQuotaCooldownUntil - Date.now());
}

export function markFirestoreQuotaExceeded(durationMs?: number): void {
  const safeDuration =
    typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0
      ? Math.min(15 * 60 * 1000, Math.max(30 * 1000, Math.round(durationMs)))
      : QUOTA_COOLDOWN_MS;
  const targetUntil = Date.now() + safeDuration;
  if (targetUntil > firestoreQuotaCooldownUntil) {
    firestoreQuotaCooldownUntil = targetUntil;
  }
  notifyQuotaStateListeners();
  if (!hasLoggedQuotaWarning) {
    hasLoggedQuotaWarning = true;
    console.warn(
      '[SokoPoS Offline-First] Firestore daily quota reached. Serving R2/local cache & pausing queued outbox writes.'
    );
  }
}

export function clearFirestoreQuotaCooldown(): void {
  firestoreQuotaCooldownUntil = 0;
  hasLoggedQuotaWarning = false;
  notifyQuotaStateListeners();
}

export function subscribeFirestoreQuotaState(listener: (untilMs: number) => void): () => void {
  quotaStateListeners.add(listener);
  return () => {
    quotaStateListeners.delete(listener);
  };
}

function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified ?? false,
      isAnonymous: auth.currentUser?.isAnonymous ?? false,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function logFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaExceeded();
    return;
  }
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaExceeded();
    throw error instanceof Error ? error : new Error(String(error));
  }
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Recursively removes keys with `undefined` values from objects and nested objects/arrays.
 * Firestore strictly forbids `undefined` in document payloads (setDoc, updateDoc, writeBatch).
 * Preserves `null`, primitives, Dates, and Firestore FieldValues.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === undefined) {
    return undefined as unknown as T;
  }
  if (data === null || typeof data !== 'object') {
    return data;
  }
  if (data instanceof Date) {
    return data;
  }
  if (Array.isArray(data)) {
    return data
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  // Check for Firestore FieldValue or special objects
  if ('_methodName' in (data as Record<string, any>)) {
    return data;
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      const sanitized = sanitizeForFirestore(value);
      if (sanitized !== undefined) {
        clean[key] = sanitized;
      }
    }
  }
  return clean as T;
}

export function isDemoBusinessId(businessId?: string | null): boolean {
  return businessId === 'biz-demo';
}

export function isDemoRecordId(id?: string | null): boolean {
  if (!id) return false;
  return (
    id.startsWith('prod-demo-') ||
    id.startsWith('cust-demo-') ||
    id.startsWith('supp-demo-') ||
    id.startsWith('loc-demo-') ||
    id.startsWith('cat-demo-') ||
    id.startsWith('tx-demo-') ||
    id === 'biz-demo'
  );
}

const SUPER_ADMIN_EMAIL = 'upfrontretaile@gmail.com';
const SUPER_ADMIN_UID = 'ulGLrKgcsrWyqcGRJ6DzvHoEYY12';
const FIRESTORE_BATCH_LIMIT = 400;

export function isCurrentUserSuperAdmin(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  if (user.uid === SUPER_ADMIN_UID) return true;
  const cleanEmail = (user.email || '').trim().toLowerCase();
  return Boolean(user.emailVerified && cleanEmail === SUPER_ADMIN_EMAIL);
}

export function isCurrentUserEmailVerifiedOrSuperAdmin(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  if (isCurrentUserSuperAdmin()) return true;
  return Boolean(user.emailVerified);
}

const PROTECTED_BUSINESS_FIELD_KEYS = [
  'plan',
  'status',
  'subscription',
  'referredByAffiliateId',
  'referredByCode',
  'referredAt',
  'paystackSubaccountCode',
  'paystackSettlementBank',
  'paystackSettlementAccountMask',
  'paystackSubaccountStatus',
  'paystackSubaccountVerifiedAt',
  'paystackFeeBearer',
  'darajaConfig',
  'intasendConfig',
  'posStkSettings',
] as const;

export function stripProtectedBusinessFields<T extends Record<string, any>>(payload: T): Partial<T> {
  const clean: Record<string, any> = { ...payload };
  for (const key of PROTECTED_BUSINESS_FIELD_KEYS) {
    delete clean[key];
  }
  return clean as Partial<T>;
}

async function commitBatchDeletes(refs: DocumentReference[]): Promise<number> {
  if (!db || !Array.isArray(refs) || refs.length === 0) return 0;
  let deleted = 0;
  for (let i = 0; i < refs.length; i += FIRESTORE_BATCH_LIMIT) {
    const chunk = refs.slice(i, i + FIRESTORE_BATCH_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach((ref) => batch.delete(ref));
    await batch.commit();
    deleted += chunk.length;
  }
  return deleted;
}

const FIRESTORE_PURGE_PAGE_LIMIT = FIRESTORE_BATCH_LIMIT;
const FIRESTORE_PURGE_MAX_PAGES = 250;

async function purgeCollectionByBusinessInBatches(
  collName: string,
  businessId: string,
  throwOnError = false
): Promise<number> {
  if (!db) return 0;
  let totalDeleted = 0;
  for (let page = 0; page < FIRESTORE_PURGE_MAX_PAGES; page++) {
    if (isFirestoreQuotaCooldownActive()) break;
    try {
      const q = query(
        collection(db, collName),
        where('businessId', '==', businessId),
        limit(FIRESTORE_PURGE_PAGE_LIMIT)
      );
      const snap = await getDocs(q);
      if (snap.empty) break;
      const batchCount = await commitBatchDeletes(snap.docs.map((d) => d.ref));
      totalDeleted += batchCount;
      if (batchCount === 0 || snap.size < FIRESTORE_PURGE_PAGE_LIMIT) break;
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        markFirestoreQuotaExceeded();
        break;
      }
      if (throwOnError) {
        handleFirestoreError(err, OperationType.DELETE, collName);
      }
      logFirestoreErrorInfo(err, OperationType.DELETE, collName);
      break;
    }
  }
  return totalDeleted;
}

const DEFAULT_DIRECTORY_PAGE_SIZE = 200;

interface CursorPagesResult<T> {
  items: T[];
  complete: boolean;
  hitQuotaCooldown: boolean;
  hitMaxDocsCap: boolean;
}

async function fetchCollectionCursorPagesDetailed<T>(params: {
  path: string;
  constraints?: any[];
  orderByConstraints?: any[];
  pageSize?: number;
  maxDocs?: number;
  injectDocId?: boolean;
}): Promise<CursorPagesResult<T>> {
  if (!db) {
    return { items: [], complete: false, hitQuotaCooldown: false, hitMaxDocsCap: false };
  }
  const pageSize = Math.min(Math.max(1, params.pageSize ?? DEFAULT_DIRECTORY_PAGE_SIZE), 500);
  const maxDocs = Math.max(pageSize, params.maxDocs ?? 1000);
  const baseConstraints = params.constraints ?? [];
  const runPagedFetch = async (orderConstraints: any[]): Promise<CursorPagesResult<T>> => {
    const collected: T[] = [];
    let cursorDoc: QueryDocumentSnapshot<DocumentData> | null = null;

    while (collected.length < maxDocs) {
      if (!auth.currentUser) {
        return {
          items: collected,
          complete: false,
          hitQuotaCooldown: false,
          hitMaxDocsCap: false,
        };
      }
      if (isFirestoreQuotaCooldownActive()) {
        return {
          items: collected,
          complete: false,
          hitQuotaCooldown: true,
          hitMaxDocsCap: false,
        };
      }
      const remaining = maxDocs - collected.length;
      const batchLimit = Math.min(pageSize, remaining);
      const queryConstraints: any[] = [
        ...baseConstraints,
        ...orderConstraints,
        orderBy(documentId(), 'asc'),
        ...(cursorDoc ? [startAfter(cursorDoc)] : []),
        limit(batchLimit),
      ];

      const snap = await getDocs(query(collection(db!, params.path), ...queryConstraints));
      if (snap.empty) {
        return {
          items: collected,
          complete: true,
          hitQuotaCooldown: false,
          hitMaxDocsCap: false,
        };
      }
      for (const docSnap of snap.docs) {
        const data = docSnap.data() as Record<string, any>;
        if (params.injectDocId && !data.id) {
          collected.push({ ...data, id: docSnap.id } as T);
        } else {
          collected.push(data as T);
        }
      }
      cursorDoc = snap.docs[snap.docs.length - 1];
      if (snap.size < batchLimit) {
        return {
          items: collected,
          complete: true,
          hitQuotaCooldown: false,
          hitMaxDocsCap: false,
        };
      }
    }

    return {
      items: collected.slice(0, maxDocs),
      complete: false,
      hitQuotaCooldown: false,
      hitMaxDocsCap: true,
    };
  };

  const extraOrders = params.orderByConstraints ?? [];
  if (extraOrders.length === 0) {
    return runPagedFetch([]);
  }
  try {
    return await runPagedFetch(extraOrders);
  } catch (err: any) {
    if (err?.code === 'failed-precondition' || String(err?.message || '').toLowerCase().includes('index')) {
      return runPagedFetch([]);
    }
    throw err;
  }
}

async function fetchCollectionCursorPages<T>(params: {
  path: string;
  constraints?: any[];
  orderByConstraints?: any[];
  pageSize?: number;
  maxDocs?: number;
}): Promise<T[]> {
  const res = await fetchCollectionCursorPagesDetailed<T>(params);
  return res.items;
}

// -------------------------------------------------------------
// Tenant Businesses Firestore API
// -------------------------------------------------------------
export interface BusinessesDirectoryFetchResult {
  businesses: Business[];
  complete: boolean;
  truncatedReason?: 'not_authenticated' | 'not_super_admin' | 'quota_cooldown' | 'max_docs_cap';
}

export async function getBusinessesDirectoryFromFirestore(
  maxDocs = 5000
): Promise<BusinessesDirectoryFetchResult> {
  if (!db || !auth.currentUser) {
    return { businesses: [], complete: false, truncatedReason: 'not_authenticated' };
  }
  if (isFirestoreQuotaCooldownActive()) {
    return { businesses: [], complete: false, truncatedReason: 'quota_cooldown' };
  }
  if (!isCurrentUserSuperAdmin()) {
    return { businesses: [], complete: false, truncatedReason: 'not_super_admin' };
  }
  const path = 'businesses';
  try {
    const res = await fetchCollectionCursorPagesDetailed<Business>({
      path,
      pageSize: DEFAULT_DIRECTORY_PAGE_SIZE,
      maxDocs: Math.min(Math.max(1, maxDocs), 5000),
      injectDocId: true,
    });
    return {
      businesses: res.items,
      complete: res.complete,
      ...(res.hitQuotaCooldown
        ? { truncatedReason: 'quota_cooldown' as const }
        : res.hitMaxDocsCap
        ? { truncatedReason: 'max_docs_cap' as const }
        : {}),
    };
  } catch (error) {
    if (!auth.currentUser) {
      return { businesses: [], complete: false, truncatedReason: 'not_authenticated' };
    }
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      throw error instanceof Error ? error : new Error(String(error));
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getBusinessesFromFirestore(maxDocs = 5000): Promise<Business[]> {
  if (!db || !auth.currentUser || isFirestoreQuotaCooldownActive()) return [];
  if (!isCurrentUserSuperAdmin()) {
    return getBusinessesByOwnerEmailFromFirestore(auth.currentUser.email || '');
  }
  const res = await getBusinessesDirectoryFromFirestore(maxDocs);
  return res.businesses;
}

export async function getBusinessByIdFromFirestore(businessId: string): Promise<Business | null> {
  if (
    !db ||
    !businessId ||
    isDemoBusinessId(businessId) ||
    !auth.currentUser ||
    !isCurrentUserEmailVerifiedOrSuperAdmin() ||
    isFirestoreQuotaCooldownActive()
  ) {
    return null;
  }
  const path = `businesses/${businessId}`;
  try {
    const snap = await getDoc(doc(db, 'businesses', businessId));
    return snap.exists() ? (snap.data() as Business) : null;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return null;
    }
    logFirestoreErrorInfo(error, OperationType.GET, path);
    return null;
  }
}

export async function getBusinessesByOwnerEmailFromFirestore(email: string): Promise<Business[]> {
  const cleanEmail = (email || '').trim();
  if (
    !db ||
    !cleanEmail ||
    !auth.currentUser ||
    !isCurrentUserEmailVerifiedOrSuperAdmin() ||
    isFirestoreQuotaCooldownActive()
  ) {
    return [];
  }
  const path = 'businesses';
  const lowerEmail = cleanEmail.toLowerCase();
  const callerEmail = (auth.currentUser.email || '').trim().toLowerCase();
  if (!isCurrentUserSuperAdmin() && (!callerEmail || lowerEmail !== callerEmail)) {
    return [];
  }
  try {
    const qLower = query(
      collection(db, path),
      where('ownerEmail', '==', lowerEmail),
      orderBy(documentId(), 'asc'),
      limit(100)
    );
    const snapLower = await getDocs(qLower);
    const results = snapLower.docs.map((d) => d.data() as Business);

    if (results.length === 0 && cleanEmail !== lowerEmail && isCurrentUserSuperAdmin()) {
      const qExact = query(
        collection(db, path),
        where('ownerEmail', '==', cleanEmail),
        orderBy(documentId(), 'asc'),
        limit(100)
      );
      const snapExact = await getDocs(qExact);
      return snapExact.docs.map((d) => d.data() as Business);
    }
    return results;
  } catch (error) {
    if (!auth.currentUser) {
      return [];
    }
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function saveBusinessToFirestore(biz: Business): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(biz.id)) return;
  if (!isCurrentUserSuperAdmin()) {
    const res = await ensureBusinessDocInFirestore(biz, biz.ownerEmail || auth.currentUser.email || '');
    if (!res.ok) {
      throw new Error(res.error || 'Could not save business document to Firestore.');
    }
    return;
  }
  const path = `businesses/${biz.id}`;
  const normalizedBiz: Business = {
    ...biz,
    ownerEmail: (biz.ownerEmail || '').trim().toLowerCase(),
    ...(biz.brandingSettings !== undefined
      ? { brandingSettings: sanitizeBusinessBrandingForFirestore(biz.brandingSettings) }
      : {}),
    ...(biz.manualMpesaSettings !== undefined
      ? { manualMpesaSettings: sanitizeManualMpesaForFirestore(biz.manualMpesaSettings, biz.id, { isBranch: false }) }
      : {}),
  };
  try {
    await setDoc(doc(db, 'businesses', biz.id), sanitizeForFirestore(normalizedBiz));
    scheduleOwnerTenantDirtyPing({
      businessId: biz.id,
      scopes: ['business'],
      reason: 'owner_business_save',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateBusinessInFirestore(
  businessId: string,
  updates: Partial<Business>
): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(businessId)) return;
  const path = `businesses/${businessId}`;
  const rawUpdates: Partial<Business> = {
    ...updates,
    ...(typeof updates.ownerEmail === 'string' ? { ownerEmail: updates.ownerEmail.trim().toLowerCase() } : {}),
    ...(updates.brandingSettings !== undefined
      ? { brandingSettings: sanitizeBusinessBrandingForFirestore(updates.brandingSettings) }
      : {}),
    ...(updates.manualMpesaSettings !== undefined
      ? {
          manualMpesaSettings: sanitizeManualMpesaForFirestore(updates.manualMpesaSettings, businessId, {
            isBranch: false,
          }),
        }
      : {}),
  };
  const sanitizedUpdates = isCurrentUserSuperAdmin()
    ? rawUpdates
    : stripProtectedBusinessFields(rawUpdates);
  const cleaned = sanitizeForFirestore(sanitizedUpdates);
  if (!cleaned || Object.keys(cleaned).length === 0) return;
  try {
    await setDoc(doc(db, 'businesses', businessId), cleaned, { merge: true });
    const updatedKeys = Object.keys(cleaned);
    const isOnlyLoginHeartbeat = updatedKeys.length === 1 && updatedKeys[0] === 'lastLoginAt';
    if (!isOnlyLoginHeartbeat) {
      scheduleOwnerTenantDirtyPing({
        businessId,
        scopes: ['business'],
        reason: 'owner_business_update',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveBusinessLegalConsentToFirestore(
  biz: Business,
  legalConsent: BusinessLegalConsent
): Promise<void> {
  if (!db) {
    throw new Error('Cloud database service is unavailable.');
  }
  if (!auth.currentUser) {
    throw new Error('An active verified merchant sign-in session is required to record legal consent in Firestore.');
  }
  if (!biz?.id || isDemoBusinessId(biz.id)) {
    throw new Error('Legal consent is only recorded for live merchant stores.');
  }

  const ensureRes = await ensureBusinessDocInFirestore(
    biz,
    biz.ownerEmail || auth.currentUser.email || ''
  );
  if (!ensureRes.ok) {
    throw new Error(ensureRes.error || 'Could not initialize business record in Firestore.');
  }

  const path = `businesses/${biz.id}`;
  try {
    await setDoc(
      doc(db, 'businesses', biz.id),
      sanitizeForFirestore({ legalConsent }),
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureBusinessDocInFirestore(
  biz: Business,
  ownerEmail: string,
  options?: { skipInitialGet?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  if (!db || !auth.currentUser) {
    return { ok: false, error: 'Firebase session is not active.' };
  }
  if (!isCurrentUserEmailVerifiedOrSuperAdmin()) {
    return { ok: false, error: 'Please verify your email address before syncing your store.' };
  }
  if (!biz?.id || isDemoBusinessId(biz.id)) {
    return { ok: false, error: 'Demo stores cannot be synced for live billing.' };
  }
  const normalizedOwnerEmail = ownerEmail.trim().toLowerCase();
  try {
    const docRef = doc(db, 'businesses', biz.id);
    const nowIso = new Date().toISOString();

    const safeProfile = sanitizeBusinessTaxForFirestore(
      stripProtectedBusinessFields(biz as Record<string, any>)
    ) as typeof biz;

    const normalizedReferralFields: Record<string, string> = {};
    if (biz.referredByAffiliateId && String(biz.referredByAffiliateId).trim()) {
      normalizedReferralFields.referredByAffiliateId = String(biz.referredByAffiliateId).trim();
    }
    if (biz.referredByCode && String(biz.referredByCode).trim()) {
      normalizedReferralFields.referredByCode = String(biz.referredByCode).trim().toUpperCase();
    }
    if (
      (normalizedReferralFields.referredByAffiliateId || normalizedReferralFields.referredByCode) &&
      (biz.referredAt || nowIso)
    ) {
      normalizedReferralFields.referredAt = String(biz.referredAt || nowIso);
    }

    const createPayload = sanitizeForFirestore({
      ...safeProfile,
      ...(safeProfile.brandingSettings !== undefined
        ? { brandingSettings: sanitizeBusinessBrandingForFirestore(safeProfile.brandingSettings) }
        : {}),
      ...normalizedReferralFields,
      id: biz.id,
      ownerEmail: normalizedOwnerEmail,
      plan: 'free',
      status: 'active',
      lastLoginAt: nowIso,
    });

    if (options?.skipInitialGet) {
      try {
        await setDoc(docRef, createPayload);
        return { ok: true };
      } catch (createErr: any) {
        const code = String(createErr?.code || '').toLowerCase();
        if (!code.includes('permission-denied')) {
          throw createErr;
        }
        // Document may already exist on server; fall through to lookup + merge update.
      }
    }

    let existing: Business | null = null;
    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        existing = snap.data() as Business;
      }
    } catch (getErr: any) {
      // Firestore rules require `resource != null` on `get` when `users/{uid}` is not linked yet.
      // Treat permission-denied/not-found on initial lookup as non-existent so create can proceed.
      const code = String(getErr?.code || '').toLowerCase();
      if (!code.includes('permission-denied') && !code.includes('not-found')) {
        throw getErr;
      }
    }

    if (existing) {
      const existingOwner = String(existing.ownerEmail || '').trim().toLowerCase();
      const callerEmail = String(auth.currentUser.email || '').trim().toLowerCase();
      if (existingOwner && existingOwner !== normalizedOwnerEmail && callerEmail !== 'upfrontretaile@gmail.com') {
        return {
          ok: false,
          error: `Store "${biz.name}" is registered under a different owner (${existingOwner}).`,
        };
      }
      const existingHasNoReferralFields =
        !('referredByAffiliateId' in existing) &&
        !('referredByCode' in existing) &&
        !('referredAt' in existing);
      const canBackfillReferral =
        existingHasNoReferralFields &&
        Object.keys(normalizedReferralFields).length > 0 &&
        existingOwner === callerEmail;

      await setDoc(
        docRef,
        sanitizeForFirestore({
          name: biz.name,
          code: biz.code,
          ownerName: biz.ownerName || existing.ownerName || 'Business Owner',
          lastLoginAt: nowIso,
          ...(canBackfillReferral ? normalizedReferralFields : {}),
        }),
        { merge: true }
      );
      return { ok: true };
    }

    await setDoc(docRef, createPayload);
    return { ok: true };
  } catch (error: any) {
    console.warn(`ensureBusinessDocInFirestore failed for ${biz.id}:`, error);
    logFirestoreErrorInfo(error, OperationType.WRITE, `businesses/${biz.id}`);
    return {
      ok: false,
      error: error?.message || 'Could not sync store record to cloud database.',
    };
  }
}

export async function deleteBusinessFromFirestore(businessId: string): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(businessId)) return;
  const path = `businesses/${businessId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Enforces business uniqueness at both the Google account email and Tenant ID levels.
 * When conflicting businesses share the same email or tenant ID,
 * the business last logged into (most recent lastLoginAt, or fallback createdAt)
 * is prioritized. All other conflicting businesses are returned in conflictsToDelete.
 */
export function resolveBusinessUniquenessConflicts(businesses: Business[]): {
  uniqueBusinesses: Business[];
  conflictsToDelete: Business[];
} {
  if (!Array.isArray(businesses) || businesses.length === 0) {
    return { uniqueBusinesses: [], conflictsToDelete: [] };
  }

  // Calculate login priority score (most recent lastLoginAt wins; fallback to createdAt)
  const getSortScore = (b: Business): number => {
    const loginScore = b.lastLoginAt ? new Date(b.lastLoginAt).getTime() : 0;
    const createdScore = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return Math.max(loginScore, createdScore);
  };

  const conflictsToDelete: Business[] = [];
  const keptByEmail = new Map<string, Business>();

  // 1. Enforce Email Uniqueness: No two businesses may share the same Google account email
  for (const biz of businesses) {
    if (!biz || !biz.ownerEmail) {
      if (biz && biz.id) {
        conflictsToDelete.push(biz);
      }
      continue;
    }
    const normalizedEmail = biz.ownerEmail.trim().toLowerCase();

    const existing = keptByEmail.get(normalizedEmail);
    if (!existing) {
      keptByEmail.set(normalizedEmail, biz);
    } else {
      // Conflict on Google Account email!
      const existingScore = getSortScore(existing);
      const currentScore = getSortScore(biz);

      if (currentScore > existingScore) {
        // Current business was logged into more recently: keep current, delete existing
        keptByEmail.set(normalizedEmail, biz);
        conflictsToDelete.push(existing);
      } else {
        // Existing business was logged into more recently: keep existing, delete current
        conflictsToDelete.push(biz);
      }
    }
  }

  // 2. Enforce Tenant ID Uniqueness: No two businesses may share the same tenant ID
  const keptById = new Map<string, Business>();
  for (const biz of Array.from(keptByEmail.values())) {
    const bizId = (biz.id || '').trim();
    if (!bizId) {
      conflictsToDelete.push(biz);
      continue;
    }

    const existing = keptById.get(bizId);
    if (!existing) {
      keptById.set(bizId, biz);
    } else {
      // Conflict on tenant ID
      const existingScore = getSortScore(existing);
      const currentScore = getSortScore(biz);

      if (currentScore > existingScore) {
        keptById.set(bizId, biz);
        conflictsToDelete.push(existing);
      } else {
        conflictsToDelete.push(biz);
      }
    }
  }

  // Deduplicate conflicts to delete
  const uniqueConflictMap = new Map<string, Business>();
  for (const c of conflictsToDelete) {
    if (c && c.id) {
      uniqueConflictMap.set(c.id, c);
    }
  }

  const conflictIdSet = new Set(uniqueConflictMap.keys());
  const finalUniqueBusinesses = Array.from(keptById.values()).filter(
    (b) => !conflictIdSet.has(b.id)
  );

  return {
    uniqueBusinesses: finalUniqueBusinesses,
    conflictsToDelete: Array.from(uniqueConflictMap.values()),
  };
}

/**
 * Permanently deletes conflicting businesses and purges their tenant data at the Firestore level.
 */
export async function deleteBusinessConflictsFromFirestore(
  conflicts: Business[]
): Promise<number> {
  if (!db || !conflicts || conflicts.length === 0) return 0;

  let deletedCount = 0;
  for (const conflict of conflicts) {
    try {
      console.log(
        `[Firestore Uniqueness] Purging conflicting business "${conflict.name}" (ID: ${conflict.id}, Email: ${conflict.ownerEmail}) from Firestore...`
      );
      await deleteDoc(doc(db, 'businesses', conflict.id));
      await purgeTenantAllDataFromFirestore(conflict.id);
      deletedCount++;
    } catch (err) {
      console.warn(`[Firestore Uniqueness] Error deleting conflict ${conflict.id} from Firestore:`, err);
    }
  }
  return deletedCount;
}

export async function purgeTenantAllDataFromFirestore(businessId: string): Promise<{
  purgedRecords: number;
}> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return { purgedRecords: 0 };
  }
  let purgedRecords = 0;
  const collectionsToPurge = [
    'products',
    'categories',
    'locations',
    'cashiers',
    'transactions',
    'customers',
    'suppliers',
    'stock_transfers',
    'sync_logs',
    'purged_sales_backups',
    'analytics_daily_rollups',
    'analytics_targets',
    'analytics_saved_views',
  ];

  for (const collName of collectionsToPurge) {
    if (isFirestoreQuotaCooldownActive()) break;
    purgedRecords += await purgeCollectionByBusinessInBatches(collName, businessId, false);
  }

  return { purgedRecords };
}

export interface UserProfileDoc {
  uid: string;
  email: string;
  role: string;
  businessId?: string | null;
  displayName?: string;
  avatarUrl?: string;
  avatarR2Key?: string;
  avatarColor?: string;
  updatedAt?: string;
}

export async function getUserProfileFromFirestore(uid: string): Promise<UserProfileDoc | null> {
  if (!db || !uid || !auth.currentUser || !isCurrentUserEmailVerifiedOrSuperAdmin()) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, any>;
    const rawUrl = typeof data.avatarUrl === 'string' ? data.avatarUrl.trim() : '';
    const rawKey = typeof data.avatarR2Key === 'string' ? data.avatarR2Key.trim() : '';
    return {
      uid: String(data.uid || uid),
      email: String(data.email || ''),
      role: String(data.role || ''),
      businessId: data.businessId ?? null,
      displayName: typeof data.displayName === 'string' ? sanitizeDisplayName(data.displayName) : undefined,
      avatarUrl: rawUrl && isCdnHttpsUrl(rawUrl) ? rawUrl : rawUrl === '' ? '' : undefined,
      avatarR2Key: rawKey || undefined,
      avatarColor:
        typeof data.avatarColor === 'string' && data.avatarColor.trim()
          ? normalizeAvatarColorClass(data.avatarColor)
          : undefined,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  } catch (error) {
    logFirestoreErrorInfo(error, OperationType.GET, path);
    return null;
  }
}

export async function saveUserProfileToFirestore(user: {
  uid: string;
  email: string;
  role: string;
  businessId?: string | null;
  displayName?: string;
  avatarUrl?: string;
  avatarR2Key?: string;
  avatarColor?: string;
  isExplicitProfileUpdate?: boolean;
  referredByAffiliateId?: string;
  referredByCode?: string;
  referredAt?: string;
}): Promise<boolean> {
  if (!db || !auth.currentUser || !isCurrentUserEmailVerifiedOrSuperAdmin()) return false;
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  try {
    let existingData: Record<string, any> | null = null;
    const shouldInspectExisting =
      !user.isExplicitProfileUpdate || Boolean(user.referredByAffiliateId || user.referredByCode);

    if (shouldInspectExisting) {
      try {
        const snap = await getDoc(docRef);
        existingData = snap.exists() ? snap.data() || {} : null;
      } catch {
        existingData = null;
      }
    }

    let canWriteReferral = false;
    if (user.referredByAffiliateId || user.referredByCode) {
      if (!existingData) {
        canWriteReferral = true;
      } else {
        canWriteReferral =
          !('referredByAffiliateId' in existingData) &&
          !('referredByCode' in existingData) &&
          !('referredAt' in existingData);
      }
    }

    const referralPayload: Record<string, string> = {};
    if (canWriteReferral) {
      if (user.referredByAffiliateId && String(user.referredByAffiliateId).trim()) {
        referralPayload.referredByAffiliateId = String(user.referredByAffiliateId).trim();
      }
      if (user.referredByCode && String(user.referredByCode).trim()) {
        referralPayload.referredByCode = String(user.referredByCode).trim().toUpperCase();
      }
      if (referralPayload.referredByAffiliateId || referralPayload.referredByCode) {
        referralPayload.referredAt = String(user.referredAt || new Date().toISOString());
      }
    }

    const existingDisplayName =
      existingData && typeof existingData.displayName === 'string'
        ? sanitizeDisplayName(existingData.displayName)
        : '';

    const profileUpdates: Record<string, any> = {};
    if (user.isExplicitProfileUpdate) {
      if (user.displayName !== undefined) {
        profileUpdates.displayName = sanitizeDisplayName(user.displayName);
      }
      if (user.avatarUrl !== undefined) {
        const cleanUrl = String(user.avatarUrl || '').trim();
        profileUpdates.avatarUrl = cleanUrl && isCdnHttpsUrl(cleanUrl) ? cleanUrl : '';
      }
      if (user.avatarR2Key !== undefined) {
        const cleanKey = String(user.avatarR2Key || '').trim();
        profileUpdates.avatarR2Key =
          cleanKey && isValidAvatarR2Key(cleanKey, user.businessId || undefined) ? cleanKey : '';
      }
      if (user.avatarColor !== undefined) {
        profileUpdates.avatarColor = normalizeAvatarColorClass(user.avatarColor);
      }
    } else if (!existingData || !existingDisplayName) {
      profileUpdates.displayName = sanitizeDisplayName(user.displayName || '');
    }

    await setDoc(
      docRef,
      sanitizeForFirestore({
        uid: user.uid,
        email: user.email,
        role: user.role,
        businessId: user.businessId || null,
        ...profileUpdates,
        ...referralPayload,
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    );
    return true;
  } catch (error) {
    logFirestoreErrorInfo(error, OperationType.WRITE, path);
    return false;
  }
}

// -------------------------------------------------------------
// Tenant Products Firestore API (Row-Level Security Scoped)
// -------------------------------------------------------------
export interface ProductDeltaEvent {
  upserts: Product[];
  deletedIds: string[];
  isFullSync: boolean;
  isFromCache?: boolean;
  maxUpdatedAt?: string;
}

export interface ProductPageResult {
  products: Product[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

function stripFirestoreProductSearchArrays<T extends Record<string, any>>(product: T): T {
  const { searchTokens: _tokens, searchPrefixes: _prefixes, ...rest } = product;
  return rest as T;
}

export function normalizeProductCodeForSearch(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
    .slice(0, 120);
}

export function withNormalizedProductSearchFields<T extends Record<string, any>>(
  product: T,
  options?: { partial?: boolean; defaultUpdatedAt?: string }
): T {
  const stripped = stripFirestoreProductSearchArrays(product) as Record<string, any>;
  const partial = Boolean(options?.partial);

  if (!partial || typeof stripped.name === 'string') {
    stripped.nameLower = String(stripped.name || '').trim().toLowerCase().slice(0, 240);
  }
  if (!partial || typeof stripped.sku === 'string') {
    stripped.skuLower = normalizeProductCodeForSearch(stripped.sku);
  }
  if (!partial || typeof stripped.barcode === 'string') {
    stripped.barcodeNormalized = normalizeProductCodeForSearch(stripped.barcode);
  }
  if (!partial || 'isDeleted' in stripped) {
    stripped.isDeleted = Boolean(stripped.isDeleted);
  }
  if (!partial || !stripped.updatedAt) {
    stripped.updatedAt = stripped.updatedAt || options?.defaultUpdatedAt || new Date().toISOString();
  }
  return stripped as T;
}

const backfilledProductSearchDocIds = new Set<string>();

export function scheduleLegacyProductSearchBackfill(
  businessId: string,
  products: Product[]
): void {
  if (
    !db ||
    !auth.currentUser ||
    !businessId ||
    isDemoBusinessId(businessId) ||
    isFirestoreQuotaCooldownActive() ||
    !Array.isArray(products) ||
    products.length === 0
  ) {
    return;
  }

  const pending = products.filter((p) => {
    if (!p?.id || p.businessId !== businessId || isDemoRecordId(p.id)) return false;
    if (backfilledProductSearchDocIds.has(p.id)) return false;
    return (
      typeof p.nameLower !== 'string' ||
      typeof p.skuLower !== 'string' ||
      typeof p.barcodeNormalized !== 'string' ||
      typeof p.isDeleted !== 'boolean'
    );
  });
  if (pending.length === 0) return;

  pending.forEach((p) => {
    if (backfilledProductSearchDocIds.size >= 4000) {
      backfilledProductSearchDocIds.clear();
    }
    backfilledProductSearchDocIds.add(p.id);
  });

  void (async () => {
    try {
      for (let i = 0; i < pending.length; i += FIRESTORE_BATCH_LIMIT) {
        if (!db || !auth.currentUser || isFirestoreQuotaCooldownActive()) break;
        const chunk = pending.slice(i, i + FIRESTORE_BATCH_LIMIT);
        const batch = writeBatch(db);
        for (const p of chunk) {
          batch.set(
            doc(db, 'products', p.id),
            sanitizeForFirestore({
              nameLower: String(p.name || '').trim().toLowerCase().slice(0, 240),
              skuLower: normalizeProductCodeForSearch(p.sku),
              barcodeNormalized: normalizeProductCodeForSearch(p.barcode),
              isDeleted: Boolean(p.isDeleted),
            }),
            { merge: true }
          );
        }
        await batch.commit();
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        markFirestoreQuotaExceeded();
      } else {
        // Re-allow retry on transient network errors
        pending.forEach((p) => backfilledProductSearchDocIds.delete(p.id));
      }
    }
  })();
}

/**
 * Cursor-paginated tenant product fetch (`limit(pageSize + 1)` + `startAfter`).
 * Filters active products (`isDeleted == false`) ordered by `nameLower` on the server,
 * with automatic fallback + lazy backfill for unmigrated legacy catalogs or building indexes.
 */
export async function getTenantProductsPageFromFirestore(
  businessId: string,
  options?: {
    pageSize?: number;
    cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
    useServer?: boolean;
    category?: string;
  }
): Promise<ProductPageResult> {
  const pageSize = Math.max(1, Math.min(100, options?.pageSize ?? 25));
  const emptyResult: ProductPageResult = { products: [], lastDoc: null, hasMore: false };
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return emptyResult;
  }

  const path = 'products';
  const categoryFilter =
    options?.category && options.category !== 'All' && options.category !== 'all'
      ? options.category.trim()
      : '';

  const runPageQuery = async (mode: 'normalized' | 'legacy_name' | 'doc_id') => {
    const constraints: any[] = [where('businessId', '==', businessId)];
    if (mode === 'normalized') {
      constraints.push(where('isDeleted', '==', false));
      if (categoryFilter) {
        constraints.push(where('category', '==', categoryFilter));
      }
      constraints.push(orderBy('nameLower', 'asc'));
    } else if (mode === 'legacy_name') {
      constraints.push(orderBy('name', 'asc'));
    }
    constraints.push(orderBy(documentId(), 'asc'));
    if (options?.cursorDoc) {
      constraints.push(startAfter(options.cursorDoc));
    }
    constraints.push(limit(pageSize + 1));

    const q = query(collection(db!, path), ...constraints);
    return options?.useServer ? await getDocsFromServer(q) : await getDocs(q);
  };

  try {
    let snap;
    let usedMode: 'normalized' | 'legacy_name' | 'doc_id' = 'normalized';
    try {
      snap = await runPageQuery('normalized');
      // If page 1 is empty under normalized index, probe legacy schema once in case catalog awaits backfill
      if (snap.empty && !options?.cursorDoc && !categoryFilter) {
        try {
          const legacyProbe = await runPageQuery('legacy_name');
          if (!legacyProbe.empty) {
            snap = legacyProbe;
            usedMode = 'legacy_name';
          }
        } catch {
          const docIdProbe = await runPageQuery('doc_id');
          if (!docIdProbe.empty) {
            snap = docIdProbe;
            usedMode = 'doc_id';
          }
        }
      }
    } catch (orderedErr: any) {
      if (
        orderedErr?.code === 'failed-precondition' ||
        String(orderedErr?.message || '').includes('index')
      ) {
        console.warn('Products normalized composite index not ready; falling back to bounded legacy page query.');
        usedMode = 'legacy_name';
        try {
          snap = await runPageQuery('legacy_name');
        } catch {
          usedMode = 'doc_id';
          snap = await runPageQuery('doc_id');
        }
      } else {
        throw orderedErr;
      }
    }

    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const mapped = pageDocs.map((d) => ({ ...(d.data() as Product), isPendingCloudSync: false }));
    scheduleLegacyProductSearchBackfill(businessId, mapped);
    const products = mapped.filter(
      (p) => !p.isDeleted && (usedMode === 'normalized' || !categoryFilter || p.category === categoryFilter)
    );

    return {
      products,
      lastDoc: pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null,
      hasMore,
    };
  } catch (error: any) {
    if (!auth.currentUser) {
      return emptyResult;
    }
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return emptyResult;
    }
    // If getDocsFromServer failed because offline/transient, retry cache-aware getDocs once
    if (options?.useServer) {
      try {
        const qFallback = query(
          collection(db, path),
          where('businessId', '==', businessId),
          orderBy(documentId(), 'asc'),
          ...(options?.cursorDoc ? [startAfter(options.cursorDoc)] : []),
          limit(pageSize + 1)
        );
        const snap = await getDocs(qFallback);
        const hasMore = snap.docs.length > pageSize;
        const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
        const mapped = pageDocs.map((d) => ({ ...(d.data() as Product), isPendingCloudSync: false }));
        scheduleLegacyProductSearchBackfill(businessId, mapped);
        const products = mapped.filter((p) => !p.isDeleted);
        return {
          products,
          lastDoc: pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null,
          hasMore,
        };
      } catch (fallbackErr) {
        if (!auth.currentUser || isFirestoreQuotaError(fallbackErr)) {
          if (isFirestoreQuotaError(fallbackErr)) markFirestoreQuotaExceeded();
          return emptyResult;
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
        return emptyResult;
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return emptyResult;
  }
}

/**
 * Direct Server Fetch (Bounded): Retrieves the first page of tenant products directly
 * from the Firestore server without pulling the entire catalog.
 */
export async function getFreshTenantProductsFromFirestore(
  businessId: string,
  pageSize = 25
): Promise<Product[]> {
  const result = await getTenantProductsPageFromFirestore(businessId, {
    pageSize,
    useServer: true,
  });
  return result.products;
}

/**
 * Targeted Firestore lookup by normalized barcode (including UPC-A <-> EAN-13 leading zero)
 * or normalized SKU (`skuLower`), with legacy fallback + auto-backfill.
 */
export async function lookupTenantProductByCodeFromFirestore(
  businessId: string,
  rawCode: string
): Promise<Product | null> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return null;
  }
  const cleanCode = rawCode.trim().replace(/^['"]+|['"]+$/g, '').replace(/\s+/g, '');
  if (!cleanCode) return null;

  const barcodeCandidates = [cleanCode];
  if (cleanCode.length === 12) {
    barcodeCandidates.push(`0${cleanCode}`);
  } else if (cleanCode.length === 13 && cleanCode.startsWith('0')) {
    barcodeCandidates.push(cleanCode.substring(1));
  }
  const normalizedBarcodeCandidates = Array.from(
    new Set(barcodeCandidates.map((c) => normalizeProductCodeForSearch(c)).filter(Boolean))
  );
  const normalizedSku = normalizeProductCodeForSearch(cleanCode);

  const path = 'products';
  const pickActiveMatch = (docs: QueryDocumentSnapshot<DocumentData>[]): Product | null => {
    const mapped = docs.map((d) => ({ ...(d.data() as Product), isPendingCloudSync: false }));
    scheduleLegacyProductSearchBackfill(businessId, mapped);
    return mapped.find((p) => !p.isDeleted) || null;
  };

  try {
    // 1. Primary normalized indexed lookups (`barcodeNormalized` + `skuLower`)
    for (const candidate of normalizedBarcodeCandidates) {
      try {
        const snap = await getDocs(
          query(
            collection(db, path),
            where('businessId', '==', businessId),
            where('isDeleted', '==', false),
            where('barcodeNormalized', '==', candidate),
            limit(2)
          )
        );
        const match = pickActiveMatch(snap.docs);
        if (match) return match;
      } catch {
        // Fallback to legacy query below
      }
    }

    if (normalizedSku) {
      try {
        const snap = await getDocs(
          query(
            collection(db, path),
            where('businessId', '==', businessId),
            where('isDeleted', '==', false),
            where('skuLower', '==', normalizedSku),
            limit(2)
          )
        );
        const match = pickActiveMatch(snap.docs);
        if (match) return match;
      } catch {
        // Fallback to legacy query below
      }
    }

    // 2. Legacy fallback for unbackfilled docs
    for (const candidate of barcodeCandidates) {
      const snap = await getDocs(
        query(
          collection(db, path),
          where('businessId', '==', businessId),
          where('barcode', '==', candidate),
          limit(3)
        )
      );
      const match = pickActiveMatch(snap.docs);
      if (match) return match;
    }

    const skuCandidates = Array.from(new Set([cleanCode, cleanCode.toUpperCase()]));
    for (const skuVal of skuCandidates) {
      const snap = await getDocs(
        query(
          collection(db, path),
          where('businessId', '==', businessId),
          where('sku', '==', skuVal),
          limit(3)
        )
      );
      const match = pickActiveMatch(snap.docs);
      if (match) return match;
    }

    return null;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
    } else if (auth.currentUser) {
      console.warn('Targeted product code lookup failed:', error);
    }
    return null;
  }
}

/**
 * Bounded Firestore search (`limit(maxResults)`) using normalized `nameLower` prefix range
 * plus exact `barcodeNormalized` / `skuLower`, falling back to legacy prefix queries if needed.
 */
export async function searchTenantProductsFromFirestore(
  businessId: string,
  searchTerm: string,
  maxResults = 25
): Promise<Product[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const trimmed = searchTerm.trim();
  if (trimmed.length < 2) return [];

  const path = 'products';
  const cleanCode = trimmed.replace(/\s+/g, '');
  const lowerTerm = trimmed.toLowerCase().slice(0, 240);
  const normalizedCode = normalizeProductCodeForSearch(cleanCode);
  const resultsMap = new Map<string, Product>();

  const collectDocs = (docs: QueryDocumentSnapshot<DocumentData>[]) => {
    const mapped = docs.map((d) => ({ ...(d.data() as Product), isPendingCloudSync: false }));
    scheduleLegacyProductSearchBackfill(businessId, mapped);
    for (const prod of mapped) {
      if (!prod.isDeleted && prod.id) {
        resultsMap.set(prod.id, prod);
      }
    }
  };

  try {
    const primaryQueries: Promise<void>[] = [
      getDocs(
        query(
          collection(db, path),
          where('businessId', '==', businessId),
          where('isDeleted', '==', false),
          where('barcodeNormalized', '==', normalizedCode),
          limit(5)
        )
      )
        .then((s) => collectDocs(s.docs))
        .catch(() => {}),
      getDocs(
        query(
          collection(db, path),
          where('businessId', '==', businessId),
          where('isDeleted', '==', false),
          where('skuLower', '==', normalizedCode),
          limit(5)
        )
      )
        .then((s) => collectDocs(s.docs))
        .catch(() => {}),
      getDocs(
        query(
          collection(db, path),
          where('businessId', '==', businessId),
          where('isDeleted', '==', false),
          orderBy('nameLower', 'asc'),
          where('nameLower', '>=', lowerTerm),
          where('nameLower', '<=', `${lowerTerm}\uf8ff`),
          limit(maxResults)
        )
      )
        .then((s) => collectDocs(s.docs))
        .catch(() => {}),
    ];

    await Promise.all(primaryQueries);

    // Fallback for unmigrated docs or while composite indexes are building
    if (resultsMap.size === 0) {
      const legacyQueries: Promise<void>[] = [
        getDocs(
          query(
            collection(db, path),
            where('businessId', '==', businessId),
            where('barcode', '==', cleanCode),
            limit(5)
          )
        )
          .then((s) => collectDocs(s.docs))
          .catch(() => {}),
        ...Array.from(new Set([cleanCode, cleanCode.toUpperCase()])).map((skuVal) =>
          getDocs(
            query(
              collection(db, path),
              where('businessId', '==', businessId),
              where('sku', '==', skuVal),
              limit(5)
            )
          )
            .then((s) => collectDocs(s.docs))
            .catch(() => {})
        ),
        ...Array.from(
          new Set([trimmed, trimmed.replace(/\b\w/g, (c) => c.toUpperCase()), trimmed.toLowerCase()])
        ).map((prefix) =>
          getDocs(
            query(
              collection(db, path),
              where('businessId', '==', businessId),
              orderBy('name', 'asc'),
              where('name', '>=', prefix),
              where('name', '<=', `${prefix}\uf8ff`),
              limit(maxResults)
            )
          )
            .then((s) => collectDocs(s.docs))
            .catch(() => {})
        ),
      ];
      await Promise.all(legacyQueries);
    }

    return Array.from(resultsMap.values()).slice(0, maxResults);
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
    } else {
      console.warn('Targeted Firestore product search failed:', error);
    }
    return [];
  }
}

/**
 * Cursor-based incremental product listener.
 * Always bounds reads to incremental updates after `(sinceIso - 60s)` (defaulting to
 * `now - 60s` when no prior cursor exists) so initial startup never triggers an
 * unbounded full-catalog read; initial page batches come from `getTenantProductsPageFromFirestore`.
 */
export function subscribeToTenantProductsDelta(
  businessId: string,
  sinceIso: string | null | undefined,
  onDelta: (event: ProductDeltaEvent) => void
): Unsubscribe {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return () => {};
  }

  let activeUnsub: Unsubscribe | null = null;
  let disposed = false;

  const attach = (useDeltaQuery: boolean) => {
    if (disposed || !db || !auth.currentUser || isFirestoreQuotaCooldownActive()) return;

    const path = 'products';
    const parsedSinceMs = sinceIso ? new Date(sinceIso).getTime() : NaN;
    const baseMs = Number.isFinite(parsedSinceMs) && parsedSinceMs > 0 ? parsedSinceMs : Date.now();
    const effectiveSinceIso = new Date(Math.max(0, baseMs - 60_000)).toISOString();

    const q = useDeltaQuery
      ? query(
          collection(db, path),
          where('businessId', '==', businessId),
          where('updatedAt', '>', effectiveSinceIso)
        )
      : query(
          collection(db, path),
          where('businessId', '==', businessId),
          limit(25)
        );

    activeUnsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        const isFromCache = snap.metadata.fromCache;
        const upserts: Product[] = [];
        const deletedIds: string[] = [];
        let maxUpdatedAt = '';
        const seenProducts: Product[] = [];

        for (const docSnap of snap.docs) {
          const prod = docSnap.data() as Product;
          seenProducts.push(prod);
          if (prod.updatedAt && prod.updatedAt > maxUpdatedAt) {
            maxUpdatedAt = prod.updatedAt;
          }
          if (prod.isDeleted) {
            deletedIds.push(prod.id || docSnap.id);
          } else {
            upserts.push(prod);
          }
        }

        if (!isFromCache && seenProducts.length > 0) {
          scheduleLegacyProductSearchBackfill(businessId, seenProducts);
        }

        if (!maxUpdatedAt && !isFromCache) {
          maxUpdatedAt = new Date().toISOString();
        }

        onDelta({
          upserts,
          deletedIds,
          isFullSync: false,
          isFromCache,
          maxUpdatedAt: maxUpdatedAt || undefined,
        });
      },
      (error: any) => {
        if (!auth.currentUser || isFirestoreQuotaError(error)) {
          if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
          return;
        }
        if (
          useDeltaQuery &&
          (error?.code === 'failed-precondition' || String(error?.message || '').includes('index'))
        ) {
          console.warn('Products delta index missing; falling back to bounded 25-item products stream.');
          if (activeUnsub) {
            activeUnsub();
            activeUnsub = null;
          }
          attach(false);
          return;
        }
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch (err) {
          console.warn(`Firestore products delta subscription notice on "${path}":`, err);
        }
      }
    );
  };

  attach(true);

  return () => {
    disposed = true;
    if (activeUnsub) {
      activeUnsub();
      activeUnsub = null;
    }
  };
}

export async function saveProductToFirestore(product: Product): Promise<void> {
  if (!db || !auth.currentUser || product.businessId === 'biz-demo' || product.id.startsWith('prod-demo-')) return;
  const path = `products/${product.id}`;
  const payload: Product = withNormalizedProductSearchFields({
    ...product,
    isDeleted: false,
  });
  try {
    await setDoc(doc(db, 'products', product.id), sanitizeForFirestore(payload));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function batchSaveProductsToFirestore(products: Product[]): Promise<void> {
  if (!db || !auth.currentUser || !Array.isArray(products) || products.length === 0 || isFirestoreQuotaCooldownActive()) return;
  const eligible = products.filter(
    (p) => p.id && !p.id.startsWith('prod-demo-') && p.businessId !== 'biz-demo'
  );
  const nowIso = new Date().toISOString();
  for (let i = 0; i < eligible.length; i += FIRESTORE_BATCH_LIMIT) {
    const chunk = eligible.slice(i, i + FIRESTORE_BATCH_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach((product) => {
      batch.set(
        doc(db, 'products', product.id),
        sanitizeForFirestore(
          withNormalizedProductSearchFields(
            {
              ...product,
              isDeleted: false,
            },
            { defaultUpdatedAt: nowIso }
          )
        )
      );
    });
    try {
      await batch.commit();
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return;
      }
      handleFirestoreError(error, OperationType.WRITE, 'products');
    }
  }
}

export async function batchUpdateProductsInFirestore(
  items: Array<{ id: string; updates: Partial<Product> }>
): Promise<void> {
  if (!db || !auth.currentUser || !Array.isArray(items) || items.length === 0 || isFirestoreQuotaCooldownActive()) return;
  const eligible = items.filter(
    (item) => item.id && !item.id.startsWith('prod-demo-') && item.updates.businessId !== 'biz-demo'
  );
  const nowIso = new Date().toISOString();
  for (let i = 0; i < eligible.length; i += FIRESTORE_BATCH_LIMIT) {
    const chunk = eligible.slice(i, i + FIRESTORE_BATCH_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach(({ id, updates }) => {
      batch.set(
        doc(db, 'products', id),
        sanitizeForFirestore(
          withNormalizedProductSearchFields(updates, {
            partial: true,
            defaultUpdatedAt: nowIso,
          })
        ),
        { merge: true }
      );
    });
    try {
      await batch.commit();
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return;
      }
      handleFirestoreError(error, OperationType.UPDATE, 'products');
    }
  }
}

export async function batchDeleteProductsFromFirestore(productIds: string[]): Promise<void> {
  if (!db || !auth.currentUser || !Array.isArray(productIds) || productIds.length === 0 || isFirestoreQuotaCooldownActive()) return;
  const eligible = productIds.filter((id) => id && !id.startsWith('prod-demo-'));
  const nowIso = new Date().toISOString();
  try {
    for (let i = 0; i < eligible.length; i += FIRESTORE_BATCH_LIMIT) {
      const chunk = eligible.slice(i, i + FIRESTORE_BATCH_LIMIT);
      const batch = writeBatch(db);
      chunk.forEach((id) => {
        batch.update(doc(db, 'products', id), { isDeleted: true, updatedAt: nowIso });
      });
      try {
        await batch.commit();
      } catch (batchErr: any) {
        if (batchErr?.code === 'not-found') {
          await Promise.all(
            chunk.map((id) =>
              updateDoc(doc(db, 'products', id), { isDeleted: true, updatedAt: nowIso }).catch((err: any) => {
                if (err?.code === 'not-found') return;
                throw err;
              })
            )
          );
        } else {
          throw batchErr;
        }
      }
    }
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return;
    }
    handleFirestoreError(error, OperationType.DELETE, 'products');
  }
}

// -------------------------------------------------------------
// Tenant Categories Firestore API (Unique per Shop)
// -------------------------------------------------------------
export async function getTenantCategoriesFromFirestore(
  businessId: string,
  maxDocs = 500
): Promise<Category[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) return [];
  const path = 'categories';
  try {
    return await fetchCollectionCursorPages<Category>({
      path,
      constraints: [where('businessId', '==', businessId)],
      orderByConstraints: [orderBy('name', 'asc')],
      pageSize: DEFAULT_DIRECTORY_PAGE_SIZE,
      maxDocs: Math.min(Math.max(1, maxDocs), 500),
    });
  } catch (error) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

// -------------------------------------------------------------
// Tenant Locations Firestore API
// -------------------------------------------------------------
export function subscribeToTenantLocations(
  businessId: string,
  onData: (locations: Location[]) => void
): Unsubscribe {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return () => {};
  }
  const path = 'locations';
  const q = query(
    collection(db, path),
    where('businessId', '==', businessId),
    orderBy(documentId(), 'asc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as Location));
    },
    (error) => {
      if (!auth.currentUser || isFirestoreQuotaError(error)) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        console.warn(`Firestore locations subscription notice on "${path}":`, err);
      }
    }
  );
}

export async function saveLocationToFirestore(loc: Location): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(loc.businessId) || isDemoRecordId(loc.id)) return;
  const path = `locations/${loc.id}`;
  try {
    const {
      darajaConfig: _omitDarajaConfig,
      intasendConfig: _omitIntaSendConfig,
      posStkSettings: _omitPosStkSettings,
      ...restLocation
    } = loc;
    const safeLocation: Partial<Location> = {
      ...restLocation,
      ...(restLocation.mpesaTill !== undefined ? { mpesaTill: sanitizeManualMpesaNumber(restLocation.mpesaTill) } : {}),
      ...(restLocation.mpesaPaybill !== undefined ? { mpesaPaybill: sanitizeManualMpesaNumber(restLocation.mpesaPaybill) } : {}),
      ...(restLocation.mpesaAccount !== undefined ? { mpesaAccount: sanitizeManualMpesaAccount(restLocation.mpesaAccount) } : {}),
      ...(restLocation.manualMpesaSettings !== undefined
        ? {
            manualMpesaSettings: sanitizeManualMpesaForFirestore(
              restLocation.manualMpesaSettings,
              loc.businessId,
              { isBranch: true }
            ),
          }
        : {}),
    };
    await setDoc(doc(db, 'locations', loc.id), sanitizeForFirestore(safeLocation), { merge: true });
    scheduleOwnerTenantDirtyPing({
      businessId: loc.businessId,
      scopes: ['locations'],
      reason: 'owner_location_save',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -------------------------------------------------------------
// Tenant Cashiers / Staff Firestore API
// -------------------------------------------------------------
export async function getTenantCashiersFromFirestore(
  businessId: string,
  maxDocs = 500
): Promise<Cashier[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) return [];
  const path = 'cashiers';
  try {
    return await fetchCollectionCursorPages<Cashier>({
      path,
      constraints: [where('businessId', '==', businessId)],
      pageSize: DEFAULT_DIRECTORY_PAGE_SIZE,
      maxDocs: Math.min(Math.max(1, maxDocs), 500),
    });
  } catch (error) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function saveCashierToFirestore(cashier: Cashier): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(cashier.businessId) || isDemoRecordId(cashier.id)) return;
  const path = `cashiers/${cashier.id}`;
  try {
    // Sanitize public cashier document: Never expose raw bcrypt PIN hashes in public listings
    const publicDoc = sanitizeCashierAvatarFields(
      {
        ...cashier,
        pin: '••••••••',
        assignedLocationId:
          typeof cashier.assignedLocationId === 'string' ? cashier.assignedLocationId.trim() : '',
      },
      cashier.businessId
    );
    await setDoc(doc(db, 'cashiers', cashier.id), sanitizeForFirestore(publicDoc));
    scheduleOwnerTenantDirtyPing({
      businessId: cashier.businessId,
      scopes: ['staff', 'business'],
      reason: 'owner_cashier_save',
    });

    // Only Super Admin can write directly to private credentials subcollection; staff PINs use server vault
    if (
      isCurrentUserSuperAdmin() &&
      cashier.pin &&
      cashier.pin !== '••••••••' &&
      !cashier.pin.startsWith('[PROTECTED')
    ) {
      await setDoc(doc(db, 'cashiers', cashier.id, 'private', 'credentials'), {
        cashierId: cashier.id,
        businessId: cashier.businessId,
        hash: cashier.pin,
        updatedAt: new Date().toISOString(),
      }).catch((err) => {
        logFirestoreErrorInfo(err, OperationType.WRITE, `cashiers/${cashier.id}/private/credentials`);
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -------------------------------------------------------------
// Tenant Transactions Firestore API (30-Day Live Window + On-Demand Range)
// -------------------------------------------------------------
let hasLoggedTxIndexHint = false;

function sortTransactionsNewestFirst(txs: Transaction[]): Transaction[] {
  return txs.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
}

export async function getTenantTransactionsRangeFromFirestore(
  businessId: string,
  startIso: string,
  endIso: string,
  maxDocs = 1000
): Promise<Transaction[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'transactions';
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      where('timestamp', '>=', startIso),
      where('timestamp', '<=', endIso),
      orderBy('timestamp', 'desc'),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Transaction);
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    const errMsg = String(error?.message || '').toLowerCase();
    if (error?.code === 'failed-precondition' || errMsg.includes('index')) {
      if (!hasLoggedTxIndexHint) {
        hasLoggedTxIndexHint = true;
        console.info(
          '[Firestore Index Hint] Create composite index on transactions(businessId ASC, timestamp DESC) for server-side date range queries. Falling back to bounded client filter.'
        );
      }
      try {
        const fallbackCap = Math.min(Math.max(1, maxDocs), 500);
        const fallbackQ = query(
          collection(db, path),
          where('businessId', '==', businessId),
          orderBy(documentId(), 'asc'),
          limit(fallbackCap)
        );
        const fallbackSnap = await getDocs(fallbackQ);
        return sortTransactionsNewestFirst(
          fallbackSnap.docs
            .map((d) => d.data() as Transaction)
            .filter((tx) => tx.timestamp >= startIso && tx.timestamp <= endIso)
        ).slice(0, maxDocs);
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface TransactionPageQueryOptions {
  businessId: string;
  startIso?: string;
  endIso?: string;
  locationId?: string;
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface TransactionPageResult {
  items: Transaction[];
  firstDoc: QueryDocumentSnapshot<DocumentData> | null;
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

/**
 * Cursor-paginated 5-year cloud history query for Reports & Operations Ledger.
 * Scales O(log N + pageSize) across ~912,500 receipts per store without inflating browser RAM.
 */
export async function getTenantTransactionsPageFromFirestore(
  options: TransactionPageQueryOptions
): Promise<TransactionPageResult> {
  const {
    businessId,
    startIso,
    endIso,
    locationId,
    pageSize = 50,
    cursor = null,
  } = options;
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return { items: [], firstDoc: null, lastDoc: null, hasMore: false };
  }

  const path = 'transactions';
  const safePageSize = Math.min(Math.max(1, pageSize), 200);
  const fetchLimit = safePageSize + 1;

  try {
    const constraints: any[] = [where('businessId', '==', businessId)];
    if (locationId && locationId !== 'all') {
      constraints.push(where('locationId', '==', locationId));
    }
    if (startIso) {
      constraints.push(where('timestamp', '>=', startIso));
    }
    if (endIso) {
      constraints.push(where('timestamp', '<=', endIso));
    }
    constraints.push(orderBy('timestamp', 'desc'), orderBy(documentId(), 'desc'));
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    constraints.push(limit(fetchLimit));

    const q = query(collection(db, path), ...constraints);
    const snap = await getDocs(q);
    const docs = snap.docs;
    const hasMore = docs.length > safePageSize;
    const pageDocs = hasMore ? docs.slice(0, safePageSize) : docs;

    return {
      items: pageDocs.map((d) => d.data() as Transaction),
      firstDoc: pageDocs[0] ?? null,
      lastDoc: pageDocs[pageDocs.length - 1] ?? null,
      hasMore,
    };
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return { items: [], firstDoc: null, lastDoc: null, hasMore: false };
    }
    const errMsg = String(error?.message || '').toLowerCase();
    if (error?.code === 'failed-precondition' || errMsg.includes('index')) {
      try {
        // Fallback while composite indexes build: drop locationId filter cleanly
        const fallbackQ = query(
          collection(db, path),
          where('businessId', '==', businessId),
          ...(startIso ? [where('timestamp', '>=', startIso)] : []),
          ...(endIso ? [where('timestamp', '<=', endIso)] : []),
          orderBy('timestamp', 'desc'),
          orderBy(documentId(), 'desc'),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(fetchLimit)
        );
        const snap = await getDocs(fallbackQ);
        const docs = snap.docs;
        const hasMore = docs.length > safePageSize;
        const pageDocs = hasMore ? docs.slice(0, safePageSize) : docs;
        const rawItems = pageDocs.map((d) => d.data() as Transaction);
        const items =
          locationId && locationId !== 'all'
            ? rawItems.filter((tx) => tx.locationId === locationId)
            : rawItems;
        return {
          items,
          firstDoc: pageDocs[0] ?? null,
          lastDoc: pageDocs[pageDocs.length - 1] ?? null,
          hasMore,
        };
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return { items: [], firstDoc: null, lastDoc: null, hasMore: false };
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Streams matching cloud transactions sequentially in 500-doc cursor pages for KRA VAT / Audit CSV exports
 * without accumulating multi-year records inside React state.
 */
export async function streamTenantTransactionsForExport(params: {
  businessId: string;
  startIso?: string;
  endIso?: string;
  locationId?: string;
  maxExportDocs?: number;
  signal?: AbortSignal;
  onProgress?: (fetchedCount: number) => void;
}): Promise<Transaction[]> {
  const {
    businessId,
    startIso,
    endIso,
    locationId,
    maxExportDocs = 25000,
    signal,
    onProgress,
  } = params;
  const collected: Transaction[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  let hasMore = true;

  while (hasMore && collected.length < maxExportDocs) {
    if (signal?.aborted) break;
    const page = await getTenantTransactionsPageFromFirestore({
      businessId,
      startIso,
      endIso,
      locationId,
      pageSize: 200,
      cursor,
    });
    if (page.items.length > 0) {
      collected.push(...page.items);
      onProgress?.(collected.length);
    }
    cursor = page.lastDoc;
    hasMore = page.hasMore && Boolean(cursor);
  }

  return collected;
}

/**
 * Exact 5-year receipt number, transaction ID, or M-Pesa code cloud lookup for Returns & Reprints.
 */
export async function findTenantTransactionInCloud(
  businessId: string,
  searchQuery: string
): Promise<Transaction[]> {
  const raw = (searchQuery || '').trim();
  if (!raw || !db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }

  const path = 'transactions';
  const stripped = raw.replace(/^#/, '').trim();
  const upper = stripped.toUpperCase();
  const candidates = Array.from(new Set([raw, stripped, upper, `#${stripped}`, `#${upper}`])).filter(
    (s) => s.length > 0 && s.length <= 128
  );

  const byId = new Map<string, Transaction>();

  // 1. Direct document ID lookup if valid path segment
  if (/^[a-zA-Z0-9_.\-]+$/.test(stripped) && stripped.length <= 128) {
    try {
      const directSnap = await getDoc(doc(db, path, stripped));
      if (directSnap.exists()) {
        const tx = directSnap.data() as Transaction;
        if (tx.businessId === businessId) {
          byId.set(tx.id, tx);
        }
      }
    } catch {
      // Ignore direct ID miss or rule rejection on unrelated IDs
    }
  }

  // 2. Indexed receiptNumber lookup (up to 10 variants via 'in')
  if (byId.size === 0 && candidates.length > 0) {
    try {
      const receiptQ = query(
        collection(db, path),
        where('businessId', '==', businessId),
        where('receiptNumber', 'in', candidates.slice(0, 10)),
        limit(10)
      );
      const snap = await getDocs(receiptQ);
      snap.forEach((d) => {
        const tx = d.data() as Transaction;
        byId.set(tx.id, tx);
      });
    } catch (error: any) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return [];
      }
    }
  }

  // 3. Indexed M-Pesa confirmation code lookup
  if (byId.size === 0 && upper.length >= 6) {
    try {
      const mpesaQ = query(
        collection(db, path),
        where('businessId', '==', businessId),
        where('paymentDetails.mpesaCode', 'in', Array.from(new Set([stripped, upper])).slice(0, 5)),
        limit(10)
      );
      const snap = await getDocs(mpesaQ);
      snap.forEach((d) => {
        const tx = d.data() as Transaction;
        byId.set(tx.id, tx);
      });
    } catch (error: any) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return [];
      }
    }
  }

  return sortTransactionsNewestFirst(Array.from(byId.values()));
}

export function subscribeToTenantTransactions(
  businessId: string,
  onData: (
    transactions: Transaction[],
    meta?: { isFromCache?: boolean; maxSyncedTimestamp?: string }
  ) => void,
  options: {
    windowDays?: number;
    maxDocs?: number;
    sinceIso?: string | null;
    overlapMs?: number;
  } = {}
): Unsubscribe {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return () => {};
  }
  const { windowDays = 7, maxDocs = 500, sinceIso = null, overlapMs = 15 * 60 * 1000 } = options;
  const boundedMaxDocs = Math.min(Math.max(1, maxDocs), 500);
  const sevenDaysCutoffIso = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();
  const parsedSinceMs = sinceIso ? new Date(sinceIso).getTime() : NaN;
  const effectiveCutoffIso =
    Number.isFinite(parsedSinceMs) && parsedSinceMs > 0
      ? (() => {
          const overlapIso = new Date(Math.max(0, parsedSinceMs - Math.max(0, overlapMs))).toISOString();
          return overlapIso > sevenDaysCutoffIso ? overlapIso : sevenDaysCutoffIso;
        })()
      : sevenDaysCutoffIso;
  const path = 'transactions';

  let activeUnsub: Unsubscribe = () => {};
  let disposed = false;

  const extractMaxTimestamp = (items: Transaction[]): string | undefined => {
    let maxTs = '';
    for (const tx of items) {
      if (tx?.timestamp && tx.timestamp > maxTs) {
        maxTs = tx.timestamp;
      }
    }
    return maxTs || undefined;
  };

  const attachFallbackListener = () => {
    if (disposed || !db || !auth.currentUser) return;
    const fallbackQ = query(
      collection(db, path),
      where('businessId', '==', businessId),
      orderBy(documentId(), 'asc'),
      limit(boundedMaxDocs)
    );
    activeUnsub = onSnapshot(
      fallbackQ,
      { includeMetadataChanges: true },
      (snap) => {
        const isFromCache = snap.metadata.fromCache;
        const docs = sortTransactionsNewestFirst(
          snap.docs
            .map((d) => d.data() as Transaction)
            .filter((tx) => !tx.timestamp || tx.timestamp >= effectiveCutoffIso)
        ).slice(0, boundedMaxDocs);
        onData(docs, {
          isFromCache,
          maxSyncedTimestamp: !isFromCache ? extractMaxTimestamp(docs) : undefined,
        });
      },
      (error) => {
        if (!auth.currentUser || isFirestoreQuotaError(error)) {
          if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
          return;
        }
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch (err) {
          console.warn(`Firestore transactions fallback subscription notice on "${path}":`, err);
        }
      }
    );
  };

  const indexedQ = query(
    collection(db, path),
    where('businessId', '==', businessId),
    where('timestamp', '>=', effectiveCutoffIso),
    orderBy('timestamp', 'desc'),
    orderBy(documentId(), 'desc'),
    limit(boundedMaxDocs)
  );

  activeUnsub = onSnapshot(
    indexedQ,
    { includeMetadataChanges: true },
    (snap) => {
      const isFromCache = snap.metadata.fromCache;
      const docs = snap.docs.map((d) => d.data() as Transaction);
      onData(docs, {
        isFromCache,
        maxSyncedTimestamp: !isFromCache ? extractMaxTimestamp(docs) : undefined,
      });
    },
    (error: any) => {
      if (!auth.currentUser || isFirestoreQuotaError(error)) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        return;
      }
      const errMsg = String(error?.message || '').toLowerCase();
      if (error?.code === 'failed-precondition' || errMsg.includes('index')) {
        if (!hasLoggedTxIndexHint) {
          hasLoggedTxIndexHint = true;
          console.info(
            '[Firestore Index Hint] Create composite index on transactions(businessId ASC, timestamp DESC) for server-side 7d live sync. Falling back to bounded listener.'
          );
        }
        activeUnsub();
        attachFallbackListener();
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        console.warn(`Firestore transactions subscription notice on "${path}":`, err);
      }
    }
  );

  return () => {
    disposed = true;
    activeUnsub();
  };
}

export type BatchOutboxCollectionName =
  | 'transactions'
  | 'products'
  | 'locations'
  | 'cashiers'
  | 'categories'
  | 'customers'
  | 'suppliers'
  | 'purchase_orders'
  | 'stocktake_audits'
  | 'analytics_daily_rollups';

function normalizeOutboxDocumentPayload(
  collectionName: string,
  businessId: string,
  payload: Record<string, any>
): Record<string, any> {
  const rawPayload: Record<string, any> = { ...payload };
  if (collectionName === 'transactions') {
    rawPayload.businessId = rawPayload.businessId || businessId;
    rawPayload.syncedToCloud = true;
    rawPayload.syncTimestamp = rawPayload.syncTimestamp || new Date().toISOString();
    if (rawPayload.etimsData) {
      rawPayload.etimsData = sanitizeEtimsDataPinsForFirestore(rawPayload.etimsData, {
        clearInvalidWithEmptyString: true,
      });
    }
  } else if (
    collectionName === 'products' ||
    collectionName === 'locations' ||
    collectionName === 'cashiers' ||
    collectionName === 'purchase_orders' ||
    collectionName === 'stocktake_audits'
  ) {
    rawPayload.isPendingCloudSync = false;
    if (collectionName === 'products') {
      return withNormalizedProductSearchFields(rawPayload);
    }
  } else if (collectionName === 'customers') {
    return withNormalizedCustomerSearchFields(rawPayload);
  }

  if (collectionName === 'cashiers') {
    rawPayload.pin = '••••••••';
    rawPayload.assignedLocationId =
      typeof rawPayload.assignedLocationId === 'string'
        ? rawPayload.assignedLocationId.trim()
        : '';
    return sanitizeCashierAvatarFields(rawPayload, businessId);
  }
  return rawPayload;
}

/**
 * Atomic writeBatch flusher for pending offline queue items across all standard tenant collections.
 * Groups up to 400 documents per commit to reduce write latency and overhead.
 */
export async function flushPendingDocsBatch(
  items: Array<{
    collectionName: BatchOutboxCollectionName;
    id: string;
    data: Record<string, any>;
    businessId?: string;
  }>
): Promise<number> {
  if (!db || !auth.currentUser || !items || items.length === 0 || isFirestoreQuotaCooldownActive()) {
    return 0;
  }

  const eligible = items.filter(
    (item) => item.id && !isDemoRecordId(item.id) && !isDemoBusinessId(item.businessId || item.data?.businessId)
  );
  if (eligible.length === 0) return 0;

  let committed = 0;
  const CHUNK_SIZE = FIRESTORE_BATCH_LIMIT;
  for (let i = 0; i < eligible.length; i += CHUNK_SIZE) {
    const chunk = eligible.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const payload = normalizeOutboxDocumentPayload(
        item.collectionName,
        String(item.businessId || item.data?.businessId || ''),
        item.data
      );
      batch.set(doc(db, item.collectionName, item.id), sanitizeForFirestore(payload), { merge: true });
    }
    try {
      await batch.commit();
      committed += chunk.length;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return committed;
      }
      handleFirestoreError(error, OperationType.WRITE, 'batch');
    }
  }
  return committed;
}

export async function savePurgedSalesBackupToFirestore(backup: StoreSalesBackup): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(backup.businessId)) return;
  const path = `purged_sales_backups/${backup.id}`;
  try {
    await setDoc(doc(db, 'purged_sales_backups', backup.id), sanitizeForFirestore(backup));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function purgeTenantTransactionsFromFirestore(businessId: string): Promise<number> {
  if (!db || !businessId || !auth.currentUser || isDemoBusinessId(businessId) || isFirestoreQuotaCooldownActive()) return 0;
  return purgeCollectionByBusinessInBatches('transactions', businessId, true);
}

// -------------------------------------------------------------
// Tenant Sync Logs Firestore API
// -------------------------------------------------------------
export async function saveSyncLogToFirestore(log: SyncLogEvent): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(log.businessId)) return;
  const path = `sync_logs/${log.id}`;
  try {
    await setDoc(doc(db, 'sync_logs', log.id), sanitizeForFirestore(log));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -------------------------------------------------------------
// Multi-Tenant Seeding Utility for Firestore
// -------------------------------------------------------------
export async function seedInitialTenantDataToFirestore(params: {
  businesses: Business[];
  products: Product[];
  categories?: Category[];
  locations: Location[];
  cashiers: Cashier[];
  transactions: Transaction[];
}): Promise<{ seeded: boolean; counts: Record<string, number> }> {
  const counts = { businesses: 0, products: 0, categories: 0, locations: 0, cashiers: 0, transactions: 0 };
  if (!db || !auth.currentUser || !isCurrentUserSuperAdmin() || isFirestoreQuotaCooldownActive()) {
    return { seeded: false, counts };
  }
  try {
    // Point lookup on flagship doc instead of scanning the entire businesses collection
    const upfrontSnap = await getDoc(doc(db, 'businesses', 'biz-upfront'));
    if (!upfrontSnap.exists()) {
      const ops: Array<{ ref: DocumentReference; data: Record<string, any> }> = [];

      params.businesses
        .filter((b) => !isDemoBusinessId(b.id))
        .forEach((b) => {
          ops.push({
            ref: doc(db, 'businesses', b.id),
            data: sanitizeForFirestore({
              ...b,
              ownerEmail: (b.ownerEmail || '').trim().toLowerCase(),
            }),
          });
          counts.businesses++;
        });

      params.products
        .filter((p) => !isDemoBusinessId(p.businessId))
        .forEach((p) => {
          ops.push({
            ref: doc(db, 'products', p.id),
            data: sanitizeForFirestore(withNormalizedProductSearchFields(p)),
          });
          counts.products++;
        });

      if (params.categories) {
        params.categories
          .filter((cat) => !isDemoBusinessId(cat.businessId))
          .forEach((cat) => {
            ops.push({ ref: doc(db, 'categories', cat.id), data: sanitizeForFirestore(cat) });
            counts.categories++;
          });
      }

      params.locations
        .filter((l) => !isDemoBusinessId(l.businessId))
        .forEach((l) => {
          ops.push({ ref: doc(db, 'locations', l.id), data: sanitizeForFirestore(l) });
          counts.locations++;
        });

      params.cashiers
        .filter((c) => !isDemoBusinessId(c.businessId))
        .forEach((c) => {
          const maskedCashier = { ...c, pin: '••••••••' };
          ops.push({ ref: doc(db, 'cashiers', c.id), data: sanitizeForFirestore(maskedCashier) });
          counts.cashiers++;
        });

      params.transactions
        .filter((t) => !isDemoBusinessId(t.businessId))
        .forEach((t) => {
          ops.push({ ref: doc(db, 'transactions', t.id), data: sanitizeForFirestore(t) });
          counts.transactions++;
        });

      for (let i = 0; i < ops.length; i += FIRESTORE_BATCH_LIMIT) {
        const chunk = ops.slice(i, i + FIRESTORE_BATCH_LIMIT);
        const batch = writeBatch(db);
        chunk.forEach(({ ref, data }) => batch.set(ref, data));
        await batch.commit();
      }
      return { seeded: true, counts };
    }
    return { seeded: false, counts: { existing: 1 } };
  } catch (error) {
    logFirestoreErrorInfo(error, OperationType.WRITE, 'seed_initial_tenant_data');
    return { seeded: false, counts };
  }
}

// -------------------------------------------------------------
// Platform Global Settings & Per-Slot Branding (Super Admin, 24h TTL Cache)
// -------------------------------------------------------------

const PLATFORM_SETTINGS_CACHE_KEY = 'sokopos_platform_settings_cache_v2';
const PLATFORM_SETTINGS_TTL_MS = 24 * 60 * 60 * 1000;
let inFlightPlatformSettingsPromise: Promise<PlatformSettings | null> | null = null;

const ALL_BRANDING_SLOTS: BrandingSlotId[] = [
  'logo',
  'favicon',
  'hero',
  'industry_retail',
  'industry_bars',
  'industry_supermarkets',
  'industry_pharmacies',
  ...BUILTIN_SECTION_SLOT_IDS,
];

type BrandingDocReadResult<T> =
  | { status: 'exists'; data: T }
  | { status: 'missing' }
  | { status: 'error'; error: unknown };

function readStalePlatformSettingsCache(): PlatformSettings | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PLATFORM_SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data?: PlatformSettings | null };
    return parsed?.data || null;
  } catch {
    return null;
  }
}

async function getBrandingSlotDoc(
  slotId: BrandingSlotId
): Promise<BrandingDocReadResult<BrandingSlotAsset>> {
  if (!db) return { status: 'error', error: new Error('Firestore not initialized') };
  try {
    const snap = await getDoc(doc(db, 'platform_settings', getBrandingSlotDocId(slotId)));
    return snap.exists()
      ? { status: 'exists', data: snap.data() as BrandingSlotAsset }
      : { status: 'missing' };
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
    }
    return { status: 'error', error };
  }
}

const PARTNERS_DOC_ID = 'partners';

export function normalizePartnerLogosArray(raw: unknown): PartnerLogoEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: PartnerLogoEntry[] = [];
  for (let i = 0; i < Math.min(raw.length, 40); i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<PartnerLogoEntry>;
    const name = String(rec.name || '').trim().slice(0, 80);
    if (!name) continue;
    const id = String(rec.id || `partner-${i + 1}`).trim().slice(0, 64) || `partner-${i + 1}`;
    const title = String(rec.title || '').trim().slice(0, 80);
    const quote = String(rec.quote || '').trim().slice(0, 140);
    const cleanLogoUrl = sanitizeBrandingUrlForRead(rec.logoUrl || null) || '';
    const rawKey = typeof rec.r2ObjectKey === 'string' ? rec.r2ObjectKey.trim() : '';
    const cleanR2Key =
      cleanLogoUrl &&
      rawKey &&
      !rawKey.includes('..') &&
      /^platform\/partner_logo\/[a-zA-Z0-9_.-]{1,220}$/.test(rawKey)
        ? rawKey
        : extractR2KeyFromUrl(cleanLogoUrl);
    const entry: PartnerLogoEntry = { id, name };
    if (title) entry.title = title;
    if (quote) entry.quote = quote;
    if (cleanLogoUrl) entry.logoUrl = cleanLogoUrl;
    if (cleanLogoUrl && cleanR2Key && /^platform\/partner_logo\//.test(cleanR2Key)) {
      entry.r2ObjectKey = cleanR2Key;
    }
    cleaned.push(entry);
  }
  return cleaned;
}

async function getGlobalPlatformDoc(): Promise<BrandingDocReadResult<PlatformSettings>> {
  if (!db) return { status: 'error', error: new Error('Firestore not initialized') };
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'global'));
    return snap.exists()
      ? { status: 'exists', data: snap.data() as PlatformSettings }
      : { status: 'missing' };
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
    }
    return { status: 'error', error };
  }
}

async function getPartnersPlatformDoc(): Promise<BrandingDocReadResult<PartnerLogoEntry[]>> {
  if (!db) return { status: 'error', error: new Error('Firestore not initialized') };
  try {
    const snap = await getDoc(doc(db, 'platform_settings', PARTNERS_DOC_ID));
    if (!snap.exists()) return { status: 'missing' };
    const data = snap.data() as { partners?: unknown };
    return { status: 'exists', data: normalizePartnerLogosArray(data?.partners) || [] };
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
    }
    return { status: 'error', error };
  }
}

export async function getPlatformSettingsFromFirestore(forceRefresh = false): Promise<PlatformSettings | null> {
  if (typeof window !== 'undefined' && !forceRefresh) {
    try {
      const raw = localStorage.getItem(PLATFORM_SETTINGS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { data: PlatformSettings | null; fetchedAt: number };
        if (parsed && typeof parsed.fetchedAt === 'number' && Date.now() - parsed.fetchedAt < PLATFORM_SETTINGS_TTL_MS) {
          return parsed.data;
        }
      }
    } catch {
      // ignore storage cache parse error
    }
  }

  if (!forceRefresh && inFlightPlatformSettingsPromise) {
    return inFlightPlatformSettingsPromise;
  }

  const fetchPromise = (async (): Promise<PlatformSettings | null> => {
    try {
      // 1. Primary read: Cloudflare R2 public config manifest (0 Firestore reads)
      const r2ManifestRes = await fetchPublicPlatformConfigManifest(forceRefresh).catch(() => null);
      if (r2ManifestRes?.found && r2ManifestRes.manifest) {
        const rawManifest = r2ManifestRes.manifest;
        const cleanIndustry: PlatformSettings['industryImages'] = {};
        if (rawManifest.industryImages && typeof rawManifest.industryImages === 'object') {
          (['retail', 'bars', 'supermarkets', 'pharmacies'] as IndustrySolutionId[]).forEach((indId) => {
            const entry = rawManifest.industryImages?.[indId];
            if (!entry) return;
            const cleanUrl = sanitizeBrandingUrlForRead(entry.url);
            cleanIndustry[indId] = {
              url: cleanUrl,
              name: cleanUrl ? entry.name : undefined,
              r2ObjectKey: cleanUrl ? (entry.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null,
            };
          });
        }
        const cleanSectionMedia: Record<string, SectionMediaEntry> = {};
        if (rawManifest.sectionMedia && typeof rawManifest.sectionMedia === 'object') {
          Object.entries(rawManifest.sectionMedia).forEach(([slotId, rawEntry]) => {
            if (!isValidSectionSlotId(slotId) || !rawEntry || typeof rawEntry !== 'object') return;
            const entry = rawEntry as Partial<SectionMediaEntry>;
            const cleanUrl = sanitizeBrandingUrlForRead(entry.url);
            if (!cleanUrl && !entry.label) return;
            cleanSectionMedia[slotId] = {
              url: cleanUrl,
              name: cleanUrl ? entry.name : undefined,
              label: typeof entry.label === 'string' ? entry.label : undefined,
              r2ObjectKey: cleanUrl ? (entry.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null,
              width: typeof entry.width === 'number' ? entry.width : undefined,
              height: typeof entry.height === 'number' ? entry.height : undefined,
              format: typeof entry.format === 'string' ? entry.format : undefined,
              updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
            };
          });
        }

        const cleanLogo = sanitizeBrandingUrlForRead(rawManifest.platformLogo);
        const cleanFavicon = sanitizeBrandingUrlForRead(rawManifest.platformFavicon);
        const cleanHero = sanitizeBrandingUrlForRead(rawManifest.loginBgGraphic);

        const cleanPartners = normalizePartnerLogosArray(rawManifest.partners);

        const normalizedManifest: PlatformSettings = {
          ...rawManifest,
          platformLogo: cleanLogo,
          platformLogoName: cleanLogo ? rawManifest.platformLogoName || '' : '',
          platformLogoR2Key: cleanLogo ? (rawManifest.platformLogoR2Key ?? extractR2KeyFromUrl(cleanLogo)) : null,
          platformFavicon: cleanFavicon,
          platformFaviconName: cleanFavicon ? rawManifest.platformFaviconName || '' : '',
          platformFaviconR2Key: cleanFavicon ? (rawManifest.platformFaviconR2Key ?? extractR2KeyFromUrl(cleanFavicon)) : null,
          loginBgGraphic: cleanHero,
          loginBgGraphicName: cleanHero ? rawManifest.loginBgGraphicName || '' : '',
          loginBgGraphicR2Key: cleanHero ? (rawManifest.loginBgGraphicR2Key ?? extractR2KeyFromUrl(cleanHero)) : null,
          industryImages: cleanIndustry,
          sectionMedia: cleanSectionMedia,
          ...(cleanPartners !== undefined ? { partners: cleanPartners } : {}),
        };

        syncCachedBrandingFromPlatformSettings(normalizedManifest);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(
              PLATFORM_SETTINGS_CACHE_KEY,
              JSON.stringify({ data: normalizedManifest, fetchedAt: Date.now() })
            );
          } catch {
            // ignore storage quota errors
          }
        }
        return normalizedManifest;
      }

      if (!db) return forceRefresh ? null : readStalePlatformSettingsCache();
      if (isFirestoreQuotaCooldownActive()) {
        return forceRefresh ? null : readStalePlatformSettingsCache();
      }

      const [globalRes, partnersRes, ...slotResults] = await Promise.all([
        getGlobalPlatformDoc(),
        getPartnersPlatformDoc(),
        ...ALL_BRANDING_SLOTS.map((slotId) => getBrandingSlotDoc(slotId)),
      ]);

      const anyReadError =
        globalRes.status === 'error' ||
        partnersRes.status === 'error' ||
        slotResults.some((res) => res.status === 'error');
      const globalData = globalRes.status === 'exists' ? globalRes.data : null;

      const slotResultMap = new Map<BrandingSlotId, BrandingDocReadResult<BrandingSlotAsset>>();
      let existsCount = (globalData ? 1 : 0) + (partnersRes.status === 'exists' ? 1 : 0);
      ALL_BRANDING_SLOTS.forEach((slotId, index) => {
        const res = slotResults[index];
        slotResultMap.set(slotId, res);
        if (res.status === 'exists') existsCount++;
      });

      if (existsCount === 0) {
        if (anyReadError) {
          return forceRefresh ? null : readStalePlatformSettingsCache();
        }
        return null;
      }

      const resolveSlotFields = (
        slotId: BrandingSlotId,
        legacyUrl?: string | null,
        legacyName?: string | null,
        legacyKey?: string | null
      ): { provided: boolean; url: string | null; name: string; r2ObjectKey: string | null } => {
        const slotRes = slotResultMap.get(slotId);
        if (slotRes?.status === 'exists') {
          const cleanUrl = sanitizeBrandingUrlForRead(slotRes.data.assetUrl);
          return {
            provided: true,
            url: cleanUrl,
            name: cleanUrl ? slotRes.data.assetName || '' : '',
            r2ObjectKey: cleanUrl
              ? (slotRes.data.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl))
              : null,
          };
        }
        // Never fall back to globalData's nulled legacy fields when the per-slot doc errored (e.g. 429 quota)
        if (slotRes?.status === 'error') {
          return { provided: false, url: null, name: '', r2ObjectKey: null };
        }
        if (globalRes.status === 'exists' && legacyUrl !== undefined) {
          const cleanUrl = sanitizeBrandingUrlForRead(legacyUrl);
          return {
            provided: true,
            url: cleanUrl,
            name: cleanUrl ? legacyName || '' : '',
            r2ObjectKey: cleanUrl ? (legacyKey ?? extractR2KeyFromUrl(cleanUrl)) : null,
          };
        }
        return { provided: false, url: null, name: '', r2ObjectKey: null };
      };

      const logoResolved = resolveSlotFields(
        'logo',
        globalData?.platformLogo,
        globalData?.platformLogoName,
        globalData?.platformLogoR2Key
      );
      const faviconResolved = resolveSlotFields(
        'favicon',
        globalData?.platformFavicon,
        globalData?.platformFaviconName,
        globalData?.platformFaviconR2Key
      );
      const heroResolved = resolveSlotFields(
        'hero',
        globalData?.loginBgGraphic,
        globalData?.loginBgGraphicName,
        globalData?.loginBgGraphicR2Key
      );

      const industryEntries: Array<[IndustrySolutionId, BrandingSlotId]> = [
        ['retail', 'industry_retail'],
        ['bars', 'industry_bars'],
        ['supermarkets', 'industry_supermarkets'],
        ['pharmacies', 'industry_pharmacies'],
      ];

      const industryImages: Partial<
        Record<IndustrySolutionId, { url: string | null; name?: string; r2ObjectKey?: string | null }>
      > = {};
      for (const [indId, slotId] of industryEntries) {
        const slotRes = slotResultMap.get(slotId);
        if (slotRes?.status === 'exists') {
          const cleanUrl = sanitizeBrandingUrlForRead(slotRes.data.assetUrl);
          industryImages[indId] = {
            url: cleanUrl,
            name: cleanUrl ? slotRes.data.assetName || undefined : undefined,
            r2ObjectKey: cleanUrl
              ? (slotRes.data.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl))
              : null,
          };
        } else if (slotRes?.status !== 'error' && globalData?.industryImages?.[indId]) {
          const legacyEntry = globalData.industryImages[indId];
          const cleanUrl = sanitizeBrandingUrlForRead(legacyEntry?.url);
          industryImages[indId] = {
            url: cleanUrl,
            name: cleanUrl ? legacyEntry?.name : undefined,
            r2ObjectKey: cleanUrl
              ? (legacyEntry?.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl))
              : null,
          };
        }
      }

      const sectionMedia: Record<string, SectionMediaEntry> = {};
      if (globalData?.sectionMedia && typeof globalData.sectionMedia === 'object') {
        Object.entries(globalData.sectionMedia).forEach(([slotId, entry]) => {
          if (!isValidSectionSlotId(slotId) || !entry || typeof entry !== 'object') return;
          const cleanUrl = sanitizeBrandingUrlForRead(entry.url);
          if (!cleanUrl && !entry.label) return;
          sectionMedia[slotId] = {
            url: cleanUrl,
            name: cleanUrl ? entry.name : undefined,
            label: typeof entry.label === 'string' ? entry.label : undefined,
            r2ObjectKey: cleanUrl ? (entry.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null,
            width: typeof entry.width === 'number' ? entry.width : undefined,
            height: typeof entry.height === 'number' ? entry.height : undefined,
            format: typeof entry.format === 'string' ? entry.format : undefined,
            updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
          };
        });
      }

      for (const secSlotId of BUILTIN_SECTION_SLOT_IDS) {
        const slotRes = slotResultMap.get(secSlotId);
        if (slotRes?.status === 'exists') {
          const cleanUrl = sanitizeBrandingUrlForRead(slotRes.data.assetUrl);
          if (cleanUrl || slotRes.data.slotLabel) {
            sectionMedia[secSlotId] = {
              url: cleanUrl,
              name: cleanUrl ? slotRes.data.assetName || undefined : undefined,
              label: slotRes.data.slotLabel || sectionMedia[secSlotId]?.label,
              r2ObjectKey: cleanUrl
                ? (slotRes.data.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl))
                : null,
              width: slotRes.data.width ?? undefined,
              height: slotRes.data.height ?? undefined,
              format: slotRes.data.format || undefined,
              updatedAt: slotRes.data.updatedAt || undefined,
            };
          } else {
            delete sectionMedia[secSlotId];
          }
        }
      }

      const resolvedPartners =
        partnersRes.status === 'exists'
          ? partnersRes.data
          : normalizePartnerLogosArray(globalData?.partners);

      const merged: PlatformSettings = {
        ...(globalData || {}),
        industryImages,
        sectionMedia,
        ...(resolvedPartners !== undefined ? { partners: resolvedPartners } : {}),
      };

      // Remove nulled legacy fields if their authoritative branding slot read errored
      if (!logoResolved.provided) {
        delete merged.platformLogo;
        delete merged.platformLogoName;
        delete merged.platformLogoR2Key;
      } else {
        merged.platformLogo = logoResolved.url;
        merged.platformLogoName = logoResolved.name;
        merged.platformLogoR2Key = logoResolved.r2ObjectKey;
      }

      if (!faviconResolved.provided) {
        delete merged.platformFavicon;
        delete merged.platformFaviconName;
        delete merged.platformFaviconR2Key;
      } else {
        merged.platformFavicon = faviconResolved.url;
        merged.platformFaviconName = faviconResolved.name;
        merged.platformFaviconR2Key = faviconResolved.r2ObjectKey;
      }

      if (!heroResolved.provided) {
        delete merged.loginBgGraphic;
        delete merged.loginBgGraphicName;
        delete merged.loginBgGraphicR2Key;
      } else {
        merged.loginBgGraphic = heroResolved.url;
        merged.loginBgGraphicName = heroResolved.name;
        merged.loginBgGraphicR2Key = heroResolved.r2ObjectKey;
      }

      syncCachedBrandingFromPlatformSettings(merged);

      if (typeof window !== 'undefined' && !anyReadError) {
        try {
          localStorage.setItem(
            PLATFORM_SETTINGS_CACHE_KEY,
            JSON.stringify({ data: merged, fetchedAt: Date.now() })
          );
        } catch {
          // ignore quota error
        }
      }

      // One-time silent R2 backfill when Super Admin reads legacy Firestore config and R2 manifest didn't exist yet
      if (auth.currentUser && isCurrentUserSuperAdmin() && !anyReadError) {
        void publishPlatformManifestToR2({ settings: merged }).catch(() => {});
      }

      return merged;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return forceRefresh ? null : readStalePlatformSettingsCache();
      }
      console.warn('Failed to load platform settings from Firestore:', error);
      return forceRefresh ? null : readStalePlatformSettingsCache();
    } finally {
      inFlightPlatformSettingsPromise = null;
    }
  })();

  if (!forceRefresh) {
    inFlightPlatformSettingsPromise = fetchPromise;
  }
  return fetchPromise;
}

export async function saveBrandingSlotToFirestore(
  slotAsset: BrandingSlotAsset
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) {
    return { ok: false, error: 'Sign in with a verified Platform Support Google account to sync branding to cloud.' };
  }

  const rawUrl = slotAsset.assetUrl;
  if (rawUrl !== null && rawUrl !== undefined && rawUrl !== '') {
    if (isLegacyDataUri(rawUrl)) {
      return {
        ok: false,
        error: 'Base64 data URLs cannot be stored in Firestore. Upload the asset to Cloudflare R2 CDN first.',
      };
    }
    if (!isCdnHttpsUrl(rawUrl)) {
      return {
        ok: false,
        error: 'Only verified https:// CDN URLs (<= 2,048 chars) may be stored in Firestore.',
      };
    }
  }

  const docId = getBrandingSlotDocId(slotAsset.slotId);
  const nowIso = slotAsset.updatedAt || new Date().toISOString();
  const normalizedUrl = rawUrl ? rawUrl.trim() : null;
  const resolvedR2Key = normalizedUrl
    ? (slotAsset.r2ObjectKey ?? extractR2KeyFromUrl(normalizedUrl))
    : null;
  const actor = (slotAsset.updatedBy || auth.currentUser.email || 'super_admin').slice(0, 160);
  const assetName = normalizedUrl ? (slotAsset.assetName || '').slice(0, 160) : '';
  const cleanLabel = slotAsset.slotLabel ? slotAsset.slotLabel.trim().slice(0, 120) : '';

  // 1. Primary write: Publish slot change into Cloudflare R2 public manifest
  const manifestPatch: Partial<PlatformSettings> = {
    updatedAt: nowIso,
    updatedBy: actor,
  };
  if (slotAsset.slotId === 'logo') {
    manifestPatch.platformLogo = normalizedUrl;
    manifestPatch.platformLogoName = assetName;
    manifestPatch.platformLogoR2Key = resolvedR2Key;
  } else if (slotAsset.slotId === 'favicon') {
    manifestPatch.platformFavicon = normalizedUrl;
    manifestPatch.platformFaviconName = assetName;
    manifestPatch.platformFaviconR2Key = resolvedR2Key;
  } else if (slotAsset.slotId === 'hero') {
    manifestPatch.loginBgGraphic = normalizedUrl;
    manifestPatch.loginBgGraphicName = assetName;
    manifestPatch.loginBgGraphicR2Key = resolvedR2Key;
  } else if (isValidSectionSlotId(slotAsset.slotId)) {
    manifestPatch.sectionMedia = {
      [slotAsset.slotId]:
        normalizedUrl || cleanLabel
          ? {
              url: normalizedUrl,
              name: assetName || undefined,
              ...(cleanLabel ? { label: cleanLabel } : {}),
              r2ObjectKey: resolvedR2Key,
              ...(normalizedUrl && slotAsset.width ? { width: slotAsset.width } : {}),
              ...(normalizedUrl && slotAsset.height ? { height: slotAsset.height } : {}),
              ...(normalizedUrl && slotAsset.format ? { format: slotAsset.format.slice(0, 32) } : {}),
              updatedAt: nowIso,
            }
          : null,
    } as any;
  } else {
    const slotToIndustry: Partial<Record<BrandingSlotId, IndustrySolutionId>> = {
      industry_retail: 'retail',
      industry_bars: 'bars',
      industry_supermarkets: 'supermarkets',
      industry_pharmacies: 'pharmacies',
    };
    const indId = slotToIndustry[slotAsset.slotId];
    if (indId) {
      manifestPatch.industryImages = {
        [indId]: normalizedUrl
          ? { url: normalizedUrl, name: assetName || undefined, r2ObjectKey: resolvedR2Key }
          : { url: null, r2ObjectKey: null },
      };
    }
  }

  const r2Result = await publishPlatformManifestToR2({ settings: manifestPatch }).catch(() => ({
    ok: false,
    error: 'R2 manifest publish unavailable.',
  }));

  // 2. Backup write: Mirror slot metadata into Firestore platform_settings
  let firestoreOk = false;
  let firestoreError: string | undefined;

  if (db) {
    try {
      await setDoc(
        doc(db, 'platform_settings', docId),
        sanitizeForFirestore({
          slotId: slotAsset.slotId,
          ...(cleanLabel ? { slotLabel: cleanLabel } : {}),
          assetUrl: normalizedUrl,
          r2ObjectKey: resolvedR2Key,
          assetName,
          width: normalizedUrl ? slotAsset.width : null,
          height: normalizedUrl ? slotAsset.height : null,
          format: normalizedUrl ? (slotAsset.format || '').slice(0, 32) : null,
          updatedAt: nowIso,
          updatedBy: actor,
        }),
        { merge: true }
      );

      if (slotAsset.slotId === 'logo' || slotAsset.slotId === 'favicon' || slotAsset.slotId === 'hero') {
        const legacyClear: Partial<PlatformSettings> = {
          updatedAt: nowIso,
          updatedBy: actor,
        };
        if (slotAsset.slotId === 'logo') {
          legacyClear.platformLogo = null;
          legacyClear.platformLogoName = '';
          legacyClear.platformLogoR2Key = null;
        } else if (slotAsset.slotId === 'favicon') {
          legacyClear.platformFavicon = null;
          legacyClear.platformFaviconName = '';
          legacyClear.platformFaviconR2Key = null;
        } else if (slotAsset.slotId === 'hero') {
          legacyClear.loginBgGraphic = null;
          legacyClear.loginBgGraphicName = '';
          legacyClear.loginBgGraphicR2Key = null;
        }
        await setDoc(doc(db, 'platform_settings', 'global'), sanitizeForFirestore(legacyClear), { merge: true }).catch(() => undefined);
      } else if (isValidSectionSlotId(slotAsset.slotId)) {
        const globalRes = await getGlobalPlatformDoc();
        const existingMap =
          globalRes.status === 'exists' && globalRes.data?.sectionMedia && typeof globalRes.data.sectionMedia === 'object'
            ? { ...globalRes.data.sectionMedia }
            : {};
        if (normalizedUrl || cleanLabel) {
          existingMap[slotAsset.slotId] = {
            url: normalizedUrl,
            ...(assetName ? { name: assetName } : {}),
            ...(cleanLabel ? { label: cleanLabel } : {}),
            r2ObjectKey: resolvedR2Key,
            ...(normalizedUrl && slotAsset.format ? { format: slotAsset.format.slice(0, 32) } : {}),
            updatedAt: nowIso,
          };
        } else {
          delete existingMap[slotAsset.slotId];
        }
        await setDoc(
          doc(db, 'platform_settings', 'global'),
          sanitizeForFirestore({
            sectionMedia: existingMap,
            updatedAt: nowIso,
            updatedBy: actor,
          }),
          { merge: true }
        ).catch(() => undefined);
      }
      firestoreOk = true;
    } catch (error: any) {
      logFirestoreErrorInfo(error, OperationType.WRITE, `platform_settings/${docId}`);
      firestoreError = error?.message || 'Failed to persist branding backup to Firestore.';
    }
  }

  if (r2Result.ok || firestoreOk) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(PLATFORM_SETTINGS_CACHE_KEY);
      } catch {
        // ignore storage errors
      }
    }
    return { ok: true };
  }

  return {
    ok: false,
    error: r2Result.error || firestoreError || 'Failed to sync branding slot to R2 or Firestore.',
  };
}

export async function clearAllBrandingSlotsInFirestore(
  updatedBy?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) {
    return { ok: false, error: 'Sign in with a verified Platform Support Google account to reset cloud branding.' };
  }

  const nowIso = new Date().toISOString();
  const actor = (updatedBy || auth.currentUser.email || 'super_admin').slice(0, 160);

  // 1. Primary write: Clear slots inside Cloudflare R2 public manifest
  const r2Result = await publishPlatformManifestToR2({
    clearAllSlots: true,
    settings: {
      updatedAt: nowIso,
      updatedBy: actor,
    },
  }).catch(() => ({ ok: false, error: 'R2 manifest clear unavailable.' }));

  // 2. Backup write: Reset Firestore platform_settings docs
  let firestoreOk = false;
  let firestoreError: string | undefined;

  if (db) {
    try {
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'platform_settings', 'global'),
        sanitizeForFirestore({
          loginBgGraphic: null,
          loginBgGraphicName: '',
          loginBgGraphicR2Key: null,
          platformLogo: null,
          platformLogoName: '',
          platformLogoR2Key: null,
          platformFavicon: null,
          platformFaviconName: '',
          platformFaviconR2Key: null,
          sectionMedia: {},
          updatedAt: nowIso,
          updatedBy: actor,
        }),
        { merge: true }
      );

      for (const slotId of ALL_BRANDING_SLOTS) {
        batch.set(
          doc(db, 'platform_settings', getBrandingSlotDocId(slotId)),
          sanitizeForFirestore({
            slotId,
            assetUrl: null,
            r2ObjectKey: null,
            assetName: '',
            width: null,
            height: null,
            format: null,
            updatedAt: nowIso,
            updatedBy: actor,
          }),
          { merge: true }
        );
      }

      await batch.commit();
      firestoreOk = true;
    } catch (error: any) {
      logFirestoreErrorInfo(error, OperationType.WRITE, 'platform_settings');
      firestoreError = error?.message || 'Failed to reset platform branding slots in Firestore.';
    }
  }

  if (r2Result.ok || firestoreOk) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(PLATFORM_SETTINGS_CACHE_KEY);
      } catch {
        // ignore storage errors
      }
    }
    return { ok: true };
  }

  return {
    ok: false,
    error: r2Result.error || firestoreError || 'Failed to reset platform branding in R2 or Firestore.',
  };
}

export async function deleteSectionSlotInCloud(
  slotId: string,
  updatedBy?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) {
    return { ok: false, error: 'Sign in with a verified Platform Support Google account to delete section slots.' };
  }
  if (!isValidSectionSlotId(slotId)) {
    return { ok: false, error: 'Invalid landing section slot identifier.' };
  }

  const nowIso = new Date().toISOString();
  const actor = (updatedBy || auth.currentUser.email || 'super_admin').slice(0, 160);

  const r2Result = await publishPlatformManifestToR2({
    settings: {
      sectionMedia: { [slotId]: null } as any,
      updatedAt: nowIso,
      updatedBy: actor,
    },
  }).catch(() => ({ ok: false, error: 'R2 manifest update unavailable.' }));

  let firestoreOk = false;
  let firestoreError: string | undefined;

  if (db) {
    try {
      await deleteDoc(doc(db, 'platform_settings', getBrandingSlotDocId(slotId))).catch(() => undefined);
      const globalRes = await getGlobalPlatformDoc();
      if (globalRes.status === 'exists' && globalRes.data?.sectionMedia && typeof globalRes.data.sectionMedia === 'object') {
        const nextMap = { ...globalRes.data.sectionMedia };
        delete nextMap[slotId];
        await setDoc(
          doc(db, 'platform_settings', 'global'),
          sanitizeForFirestore({
            sectionMedia: nextMap,
            updatedAt: nowIso,
            updatedBy: actor,
          }),
          { merge: true }
        );
      }
      firestoreOk = true;
    } catch (error: any) {
      logFirestoreErrorInfo(error, OperationType.DELETE, `platform_settings/${getBrandingSlotDocId(slotId)}`);
      firestoreError = error?.message || 'Failed to delete section slot from Firestore.';
    }
  }

  if (r2Result.ok || firestoreOk) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(PLATFORM_SETTINGS_CACHE_KEY);
      } catch {
        // ignore storage errors
      }
    }
    return { ok: true };
  }

  return {
    ok: false,
    error: r2Result.error || firestoreError || 'Failed to delete landing section slot.',
  };
}

// -------------------------------------------------------------
// Global Pricing Tiers (R2 Manifest Primary + Firestore Backup, 24h Client Cache)
// -------------------------------------------------------------
const PRICING_TIERS_DOC_ID = 'pricing_tiers';
const PRICING_TIERS_CACHE_KEY = 'sokopos_pricing_tiers_cache_v4';
const LEGACY_PRICING_TIERS_CACHE_KEYS = ['sokopos_pricing_tiers_cache_v3', 'sokopos_pricing_tiers_cache_v2'];
const PRICING_TIERS_TTL_MS = 24 * 60 * 60 * 1000;
let pricingMigrationBackfillStarted = false;
let inFlightPricingTiersPromise: Promise<{
  tiers: PricingTier[];
  updatedAt?: string;
  updatedBy?: string;
} | null> | null = null;

export async function getPricingTiersFromFirestore(forceRefresh = false): Promise<{
  tiers: PricingTier[];
  updatedAt?: string;
  updatedBy?: string;
} | null> {
  if (typeof window !== 'undefined') {
    for (const oldKey of LEGACY_PRICING_TIERS_CACHE_KEYS) {
      try {
        localStorage.removeItem(oldKey);
      } catch {
        // ignore storage errors
      }
    }
  }

  if (typeof window !== 'undefined' && !forceRefresh) {
    try {
      const raw = localStorage.getItem(PRICING_TIERS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          payload: { tiers: PricingTier[]; updatedAt?: string; updatedBy?: string };
          fetchedAt: number;
        };
        if (
          parsed?.payload?.tiers &&
          typeof parsed.fetchedAt === 'number' &&
          Date.now() - parsed.fetchedAt < PRICING_TIERS_TTL_MS
        ) {
          const normalizedCached = normalizePricingTiersArray(parsed.payload.tiers);
          if (normalizedCached && normalizedCached.length > 0) {
            return {
              ...parsed.payload,
              tiers: normalizedCached,
            };
          }
        }
      }
    } catch {
      // ignore storage cache parse error
    }
  }

  if (!forceRefresh && inFlightPricingTiersPromise) {
    return inFlightPricingTiersPromise;
  }

  const fetchPromise = (async () => {
    try {
      // 1. Primary read: Cloudflare R2 public config manifest (0 Firestore reads)
      const r2Res = await fetchPublicPlatformConfigManifest(forceRefresh).catch(() => null);
      const r2HasLegacyPricing = Boolean(r2Res?.legacyPricingDetected) || hasLegacyTierPricing(r2Res?.manifest?.tiers);
      const r2Tiers = r2Res?.found ? normalizePricingTiersArray(r2Res.manifest?.tiers) : null;
      if (r2Tiers && r2Tiers.length > 0) {
        const payload = {
          tiers: r2Tiers,
          updatedAt: r2Res?.manifest?.updatedAt,
          updatedBy: r2Res?.manifest?.updatedBy,
        };
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(
              PRICING_TIERS_CACHE_KEY,
              JSON.stringify({ payload, fetchedAt: Date.now() })
            );
          } catch {
            // ignore storage quota errors
          }
        }
        if (r2HasLegacyPricing && !pricingMigrationBackfillStarted && auth.currentUser && isCurrentUserSuperAdmin()) {
          pricingMigrationBackfillStarted = true;
          void savePricingTiersToFirestore(
            r2Tiers,
            auth.currentUser.email || 'system_pricing_migration'
          ).catch(() => {});
        }
        return payload;
      }

      // 2. Fallback read: Firestore backup doc (when R2 manifest is unseeded/unavailable)
      if (!db || isFirestoreQuotaCooldownActive()) return null;
      const snap = await getDoc(doc(db, 'platform_settings', PRICING_TIERS_DOC_ID));
      if (!snap.exists()) return null;
      const data = snap.data() as Partial<PlatformPricingConfig>;
      const firestoreHasLegacyPricing = hasLegacyTierPricing(data?.tiers);
      const normalized = normalizePricingTiersArray(data?.tiers);
      if (!normalized) return null;
      const payload = {
        tiers: normalized,
        updatedAt: data?.updatedAt,
        updatedBy: data?.updatedBy,
      };
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(
            PRICING_TIERS_CACHE_KEY,
            JSON.stringify({ payload, fetchedAt: Date.now() })
          );
        } catch {
          // ignore storage quota errors
        }
      }
      // Silent R2 + Firestore migration backfill when Super Admin loads legacy pricing
      if (auth.currentUser && isCurrentUserSuperAdmin()) {
        if (firestoreHasLegacyPricing && !pricingMigrationBackfillStarted) {
          pricingMigrationBackfillStarted = true;
          void savePricingTiersToFirestore(
            normalized,
            auth.currentUser.email || 'system_pricing_migration'
          ).catch(() => {});
        } else {
          void publishPlatformManifestToR2({
            tiers: normalized,
            settings: {
              updatedAt: data?.updatedAt,
              updatedBy: data?.updatedBy,
            },
          }).catch(() => {});
        }
      }
      return payload;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return null;
      }
      console.warn('Failed to fetch global pricing tiers:', error);
      return null;
    } finally {
      inFlightPricingTiersPromise = null;
    }
  })();

  if (!forceRefresh) {
    inFlightPricingTiersPromise = fetchPromise;
  }
  return fetchPromise;
}

export async function savePricingTiersToFirestore(
  tiers: PricingTier[],
  updatedBy?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser) {
    return { ok: false, error: 'Sign in with a verified Platform Support Google account to sync pricing globally.' };
  }

  const nowIso = new Date().toISOString();
  const actor = updatedBy || auth.currentUser.email || 'super_admin';

  // 1. Primary write: Publish pricing tiers to Cloudflare R2 manifest
  const r2Result = await publishPlatformManifestToR2({
    tiers,
    settings: {
      updatedAt: nowIso,
      updatedBy: actor,
    },
  }).catch(() => ({ ok: false, error: 'R2 pricing manifest publish unavailable.' }));

  // 2. Backup write: Mirror into Firestore platform_settings/pricing_tiers
  let firestoreOk = false;
  let firestoreError: string | undefined;

  if (db) {
    try {
      await setDoc(
        doc(db, 'platform_settings', PRICING_TIERS_DOC_ID),
        sanitizeForFirestore({
          id: PRICING_TIERS_DOC_ID,
          tiers,
          updatedAt: nowIso,
          updatedBy: actor,
        }),
        { merge: true }
      );
      firestoreOk = true;
    } catch (error: any) {
      logFirestoreErrorInfo(error, OperationType.WRITE, `platform_settings/${PRICING_TIERS_DOC_ID}`);
      firestoreError = error?.message || 'Failed to persist global pricing tiers to Firestore.';
    }
  }

  if (r2Result.ok || firestoreOk) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          PRICING_TIERS_CACHE_KEY,
          JSON.stringify({
            payload: { tiers, updatedAt: nowIso, updatedBy: actor },
            fetchedAt: Date.now(),
          })
        );
      } catch {
        // ignore storage errors
      }
    }
    return { ok: true };
  }

  return {
    ok: false,
    error: r2Result.error || firestoreError || 'Failed to persist global pricing tiers to R2 or Firestore.',
  };
}

export async function savePartnerLogosToFirestore(
  partners: PartnerLogoEntry[],
  updatedBy?: string
): Promise<{ ok: boolean; error?: string; partners?: PartnerLogoEntry[] }> {
  if (!auth.currentUser) {
    return {
      ok: false,
      error: 'Sign in with a verified Platform Support Google account to sync partner logos globally.',
    };
  }

  const sanitized = normalizePartnerLogosArray(partners) || [];
  const nowIso = new Date().toISOString();
  const actor = updatedBy || auth.currentUser.email || 'super_admin';

  // 1. Primary write: Publish partners array to Cloudflare R2 public manifest
  const r2Result = await publishPlatformManifestToR2({
    settings: {
      partners: sanitized,
      updatedAt: nowIso,
      updatedBy: actor,
    },
  }).catch(() => ({ ok: false, error: 'R2 partner manifest publish unavailable.' }));

  // 2. Backup write: Mirror into Firestore platform_settings/partners
  let firestoreOk = false;
  let firestoreError: string | undefined;

  if (db) {
    try {
      await setDoc(
        doc(db, 'platform_settings', PARTNERS_DOC_ID),
        sanitizeForFirestore({
          id: PARTNERS_DOC_ID,
          partners: sanitized,
          updatedAt: nowIso,
          updatedBy: actor,
        })
      );
      firestoreOk = true;
    } catch (error: any) {
      logFirestoreErrorInfo(error, OperationType.WRITE, `platform_settings/${PARTNERS_DOC_ID}`);
      firestoreError = error?.message || 'Failed to persist partner logos to Firestore.';
    }
  }

  if (r2Result.ok || firestoreOk) {
    if (typeof window !== 'undefined') {
      try {
        const cached = readStalePlatformSettingsCache() || {};
        localStorage.setItem(
          PLATFORM_SETTINGS_CACHE_KEY,
          JSON.stringify({
            data: { ...cached, partners: sanitized, updatedAt: nowIso, updatedBy: actor },
            fetchedAt: Date.now(),
          })
        );
      } catch {
        // ignore storage errors
      }
    }
    return { ok: true, partners: sanitized };
  }

  return {
    ok: false,
    error: r2Result.error || firestoreError || 'Failed to persist partner logos to R2 or Firestore.',
  };
}

// -------------------------------------------------------------
// Customers & Store Credit Directory (Tenant Scoped)
// -------------------------------------------------------------
export async function getTenantCustomersFromFirestore(
  businessId: string,
  maxDocs = 2000
): Promise<Customer[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) return [];
  try {
    return await fetchCollectionCursorPages<Customer>({
      path: 'customers',
      constraints: [where('businessId', '==', businessId)],
      orderByConstraints: [orderBy('name', 'asc')],
      pageSize: DEFAULT_DIRECTORY_PAGE_SIZE,
      maxDocs: Math.min(Math.max(1, maxDocs), 2000),
    });
  } catch (error) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, 'customers');
    return [];
  }
}

export function mergeCustomerCreditLedgerEntries(
  subcollectionEntries: CustomerCreditLedgerEntry[] | undefined | null,
  legacyEntries: CustomerCreditLedgerEntry[] | undefined | null
): CustomerCreditLedgerEntry[] {
  const mergedMap = new Map<string, CustomerCreditLedgerEntry>();
  if (Array.isArray(legacyEntries)) {
    for (const row of legacyEntries) {
      if (!row || !row.id) continue;
      mergedMap.set(String(row.id), row);
    }
  }
  if (Array.isArray(subcollectionEntries)) {
    for (const row of subcollectionEntries) {
      if (!row || !row.id) continue;
      mergedMap.set(String(row.id), row);
    }
  }
  return Array.from(mergedMap.values()).sort((a, b) => {
    const aMs = Date.parse(a.timestamp || '') || 0;
    const bMs = Date.parse(b.timestamp || '') || 0;
    if (bMs !== aMs) return bMs - aMs;
    return String(b.id).localeCompare(String(a.id));
  });
}

export async function getCustomerCreditLedgerFromFirestore(
  customerId: string,
  maxDocs = 120
): Promise<CustomerCreditLedgerEntry[]> {
  if (!db || !customerId || isDemoRecordId(customerId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const cleanCustomerId = String(customerId).trim();
  const cappedLimit = Math.max(1, Math.min(250, Math.floor(maxDocs)));
  try {
    const q = query(
      collection(db, 'customers', cleanCustomerId, 'ledger'),
      orderBy('timestamp', 'desc'),
      limit(cappedLimit)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as CustomerCreditLedgerEntry),
      id: (d.data() as any)?.id || d.id,
    }));
  } catch (error) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    console.warn(`Firestore customer ledger fetch notice for customers/${cleanCustomerId}/ledger:`, error);
    return [];
  }
}

// -------------------------------------------------------------
// Suppliers Management (Tenant Scoped)
// -------------------------------------------------------------
export async function getTenantSuppliersFromFirestore(
  businessId: string,
  maxDocs = 500
): Promise<Supplier[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) return [];
  try {
    return await fetchCollectionCursorPages<Supplier>({
      path: 'suppliers',
      constraints: [where('businessId', '==', businessId)],
      orderByConstraints: [orderBy('name', 'asc')],
      pageSize: DEFAULT_DIRECTORY_PAGE_SIZE,
      maxDocs: Math.min(Math.max(1, maxDocs), 500),
    });
  } catch (error) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, 'suppliers');
    return [];
  }
}

export interface PaymentRecordSnapshot {
  reference: string;
  provider: 'paystack' | 'daraja' | 'intasend';
  flowType: 'subscription' | 'pos_sale';
  channel: 'mpesa_stk' | 'card';
  amountKes: number;
  status: 'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned';
  businessId: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  addOnKey?: 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  mpesaReceiptNumber?: string;
  phone?: string;
  resolvedBy?: string;
  gatewayResponse?: string;
  paidAt?: string;
  updatedAt?: string;
}

export function subscribeToBusinessDocument(
  businessId: string,
  onUpdate: (business: Business) => void
): Unsubscribe {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return () => {};
  }
  const path = `businesses/${businessId}`;
  return onSnapshot(
    doc(db, 'businesses', businessId),
    (snap) => {
      if (!snap.exists()) return;
      onUpdate({ ...(snap.data() as Business), id: snap.id });
    },
    (error) => {
      if (!auth.currentUser || isFirestoreQuotaError(error)) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        console.warn(`Firestore business subscription notice on "${path}":`, err);
      }
    }
  );
}

export function subscribeToPaymentRecord(
  reference: string,
  onUpdate: (record: PaymentRecordSnapshot) => void
): Unsubscribe {
  if (!db || !reference || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return () => {};
  }
  const path = `payment_records/${reference}`;
  return onSnapshot(
    doc(db, 'payment_records', reference),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, any>;
      onUpdate({
        reference: String(data.reference || snap.id),
        provider:
          data.provider === 'paystack'
            ? 'paystack'
            : data.provider === 'intasend'
            ? 'intasend'
            : 'daraja',
        flowType: data.flowType === 'pos_sale' ? 'pos_sale' : 'subscription',
        channel: data.channel === 'card' ? 'card' : 'mpesa_stk',
        amountKes: Number(data.amountKes || 0),
        status: (data.status as PaymentRecordSnapshot['status']) || 'pending',
        businessId: String(data.businessId || ''),
        planId: data.planId ? String(data.planId) : undefined,
        billingCycle: data.billingCycle === 'annual' ? 'annual' : 'monthly',
        mpesaReceiptNumber: data.mpesaReceiptNumber ? String(data.mpesaReceiptNumber) : undefined,
        phone: data.phone ? String(data.phone) : undefined,
        resolvedBy: data.resolvedBy ? String(data.resolvedBy) : undefined,
        gatewayResponse: data.gatewayResponse ? String(data.gatewayResponse) : undefined,
        paidAt: data.paidAt ? String(data.paidAt) : undefined,
        updatedAt: data.updatedAt ? String(data.updatedAt) : undefined,
      });
    },
    (error) => {
      if (!auth.currentUser || isFirestoreQuotaError(error)) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        console.warn(`Firestore payment record subscription notice on "${path}":`, err);
      }
    }
  );
}

export function subscribeToC2BReceipts(
  businessId: string,
  locationId: string | undefined,
  onReceipts: (receipts: DarajaC2BReceipt[]) => void,
  onFallbackNeeded?: (error?: unknown) => void
): Unsubscribe {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return () => {};
  }
  const path = 'daraja_c2b_receipts';
  const ttlMs = 48 * 60 * 60 * 1000;
  const cutoff48hIso = new Date(Date.now() - ttlMs).toISOString();

  let activeUnsub: Unsubscribe = () => {};
  let disposed = false;

  const mapSnapToReceipts = (snap: any): DarajaC2BReceipt[] => {
    const nowMs = Date.now();
    const items: DarajaC2BReceipt[] = [];
    snap.forEach((docSnap: any) => {
      const d = docSnap.data() as Record<string, any>;
      if (!d || !d.transId || !d.businessId) return;
      const receivedAtStr = String(d.receivedAt || '');
      const receivedAtMs = receivedAtStr ? new Date(receivedAtStr).getTime() : nowMs;
      if (Number.isFinite(receivedAtMs) && nowMs - receivedAtMs > ttlMs) return;

      const docLocationId = d.locationId ? String(d.locationId) : undefined;
      if (locationId && docLocationId && docLocationId !== locationId) return;

      const statusRaw = String(d.status || 'available');
      if (statusRaw === 'expired') return;
      const status: DarajaC2BReceipt['status'] = statusRaw === 'claimed' ? 'claimed' : 'available';

      items.push({
        id: String(d.id || docSnap.id),
        businessId: String(d.businessId),
        locationId: docLocationId,
        shortCode: String(d.shortCode || ''),
        transactionType: String(d.transactionType || 'Pay Bill'),
        transId: String(d.transId),
        transAmount: Number(d.transAmount || 0),
        transTime: String(d.transTime || ''),
        receivedAt: receivedAtStr || new Date().toISOString(),
        billRefNumber: d.billRefNumber ? String(d.billRefNumber) : undefined,
        invoiceNumber: d.invoiceNumber ? String(d.invoiceNumber) : undefined,
        payerDisplayName: d.payerDisplayName ? String(d.payerDisplayName) : undefined,
        payerPhoneMasked: d.payerPhoneMasked ? String(d.payerPhoneMasked) : undefined,
        isSimulated: Boolean(d.isSimulated),
        source: d.source === 'sandbox_simulator' ? 'sandbox_simulator' : 'daraja_webhook',
        status,
        claimedAt: d.claimedAt ? String(d.claimedAt) : undefined,
        claimedByCashierId: d.claimedByCashierId ? String(d.claimedByCashierId) : undefined,
        claimedByCashierName: d.claimedByCashierName ? String(d.claimedByCashierName) : undefined,
        claimedByTerminal: d.claimedByTerminal ? String(d.claimedByTerminal) : undefined,
        claimedLocationId: d.claimedLocationId ? String(d.claimedLocationId) : undefined,
        claimedTransactionId: d.claimedTransactionId ? String(d.claimedTransactionId) : undefined,
        claimedReceiptNumber: d.claimedReceiptNumber ? String(d.claimedReceiptNumber) : undefined,
      });
    });

    items.sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || '')));
    return items;
  };

  const attachListener = (useIndexedQuery: boolean) => {
    if (disposed || !db || !auth.currentUser) return;
    const q = useIndexedQuery
      ? query(
          collection(db, path),
          where('businessId', '==', businessId),
          where('receivedAt', '>=', cutoff48hIso),
          orderBy('receivedAt', 'desc'),
          limit(80)
        )
      : query(
          collection(db, path),
          where('businessId', '==', businessId),
          limit(120)
        );

    activeUnsub = onSnapshot(
      q,
      (snap) => {
        onReceipts(mapSnapToReceipts(snap));
      },
      (error: any) => {
        if (isFirestoreQuotaError(error)) {
          markFirestoreQuotaExceeded();
        }
        const errMsg = String(error?.message || '').toLowerCase();
        if (
          useIndexedQuery &&
          (error?.code === 'failed-precondition' || errMsg.includes('index'))
        ) {
          activeUnsub();
          attachListener(false);
          return;
        }
        console.warn('Firestore daraja_c2b_receipts listener notice, activating polling fallback:', error);
        onFallbackNeeded?.(error);
      }
    );
  };

  attachListener(true);

  return () => {
    disposed = true;
    activeUnsub();
  };
}

// -------------------------------------------------------------
// Business Intelligence Suite (Daily Rollups, Targets, Saved Views)
// -------------------------------------------------------------
function pickRollupDoc(r: AnalyticsDailyRollup): AnalyticsDailyRollup {
  return {
    id: r.id,
    businessId: r.businessId,
    locationId: r.locationId,
    locationName: (r.locationName || 'Main Branch').slice(0, 160),
    dateKey: r.dateKey,
    grossSales: Number(r.grossSales || 0),
    refundsTotal: Number(r.refundsTotal || 0),
    discountsTotal: Number(r.discountsTotal || 0),
    netSales: Number(r.netSales || 0),
    taxTotal: Number(r.taxTotal || 0),
    cogsTotal: Number(r.cogsTotal || 0),
    grossProfit: Number(r.grossProfit || 0),
    operatingExpenses: Number(r.operatingExpenses || 0),
    transactionCount: Number(r.transactionCount || 0),
    unitsSold: Number(r.unitsSold || 0),
    mpesaTotal: Number(r.mpesaTotal || 0),
    cashTotal: Number(r.cashTotal || 0),
    cardTotal: Number(r.cardTotal || 0),
    storeCreditTotal: Number(r.storeCreditTotal || 0),
    loyaltyPointsTotal: Number(r.loyaltyPointsTotal || 0),
    uncostedRevenue: Number(r.uncostedRevenue || 0),
    updatedAt: r.updatedAt || new Date().toISOString(),
  };
}

export async function getTenantAnalyticsRollupsFromFirestore(
  businessId: string,
  options: { startDateKey?: string; endDateKey?: string; locationId?: string; maxDocs?: number } = {}
): Promise<AnalyticsDailyRollup[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const { startDateKey, endDateKey, locationId, maxDocs = 2500 } = options;
  const scopedLocation = locationId && locationId !== 'all' ? locationId.trim() : '';
  const path = 'analytics_daily_rollups';
  try {
    const constraints: any[] = [where('businessId', '==', businessId)];
    if (scopedLocation) constraints.push(where('locationId', '==', scopedLocation));
    if (startDateKey) constraints.push(where('dateKey', '>=', startDateKey));
    if (endDateKey) constraints.push(where('dateKey', '<=', endDateKey));
    constraints.push(orderBy('dateKey', 'desc'));
    constraints.push(limit(Math.max(1, maxDocs)));

    const q = query(collection(db, path), ...constraints);
    const snap = await getDocs(q);
    const items: AnalyticsDailyRollup[] = [];
    snap.forEach((d) => items.push(d.data() as AnalyticsDailyRollup));
    items.sort((a, b) => (b.dateKey || '').localeCompare(a.dateKey || ''));
    return items;
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    const errMsg = String(error?.message || '').toLowerCase();
    if (error?.code === 'failed-precondition' || errMsg.includes('index')) {
      try {
        const fallbackQ = query(
          collection(db, path),
          where('businessId', '==', businessId),
          limit(Math.max(1, maxDocs))
        );
        const snap = await getDocs(fallbackQ);
        const items: AnalyticsDailyRollup[] = [];
        snap.forEach((d) => {
          const row = d.data() as AnalyticsDailyRollup;
          if (scopedLocation && row.locationId !== scopedLocation) return;
          if (startDateKey && row.dateKey < startDateKey) return;
          if (endDateKey && row.dateKey > endDateKey) return;
          items.push(row);
        });
        items.sort((a, b) => (b.dateKey || '').localeCompare(a.dateKey || ''));
        return items;
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertAnalyticsDailyRollupsBatch(
  rollups: AnalyticsDailyRollup[]
): Promise<number> {
  if (!db || !auth.currentUser || !rollups || rollups.length === 0 || isFirestoreQuotaCooldownActive()) {
    return 0;
  }
  const eligible = rollups.filter(
    (r) =>
      r.id &&
      r.businessId &&
      !isDemoBusinessId(r.businessId) &&
      !isDemoRecordId(r.id) &&
      /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(r.dateKey)
  );
  if (eligible.length === 0) return 0;

  let committed = 0;
  const CHUNK = 400;
  for (let i = 0; i < eligible.length; i += CHUNK) {
    const chunk = eligible.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const r of chunk) {
      batch.set(
        doc(db, 'analytics_daily_rollups', r.id),
        sanitizeForFirestore(pickRollupDoc(r)),
        { merge: true }
      );
    }
    try {
      await batch.commit();
      committed += chunk.length;
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        return committed;
      }
      handleFirestoreError(error, OperationType.WRITE, 'analytics_daily_rollups');
    }
  }
  return committed;
}

export async function deleteAnalyticsDailyRollupsBatch(
  businessId: string,
  rollupIds: string[]
): Promise<number> {
  if (
    !db ||
    !auth.currentUser ||
    !businessId ||
    isDemoBusinessId(businessId) ||
    !rollupIds ||
    rollupIds.length === 0 ||
    isFirestoreQuotaCooldownActive()
  ) {
    return 0;
  }

  const refs = Array.from(new Set(rollupIds.filter(Boolean)))
    .filter((id) => !isDemoRecordId(id))
    .map((id) => doc(db!, 'analytics_daily_rollups', id));
  if (refs.length === 0) return 0;

  try {
    return await commitBatchDeletes(refs);
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return 0;
    }
    console.warn('Non-blocking BI rollup cleanup notice:', error);
    return 0;
  }
}

export async function getTenantAnalyticsTargetsFromFirestore(
  businessId: string
): Promise<AnalyticsTarget[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'analytics_targets';
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      orderBy('periodKey', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    const items: AnalyticsTarget[] = [];
    snap.forEach((d) => items.push(d.data() as AnalyticsTarget));
    return items;
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    if (error?.code === 'failed-precondition' || String(error?.message || '').toLowerCase().includes('index')) {
      try {
        const snap = await getDocs(query(collection(db, path), where('businessId', '==', businessId), limit(100)));
        const items: AnalyticsTarget[] = [];
        snap.forEach((d) => items.push(d.data() as AnalyticsTarget));
        return items.sort((a, b) => (b.periodKey || '').localeCompare(a.periodKey || ''));
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getTenantAnalyticsSavedViewsFromFirestore(
  businessId: string
): Promise<AnalyticsSavedView[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'analytics_saved_views';
  const sortViews = (items: AnalyticsSavedView[]) =>
    items.sort(
      (a, b) =>
        Number(b.isPinned) - Number(a.isPinned) ||
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
    );
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      orderBy('isPinned', 'desc'),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    const items: AnalyticsSavedView[] = [];
    snap.forEach((d) => items.push(d.data() as AnalyticsSavedView));
    return sortViews(items);
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    if (error?.code === 'failed-precondition' || String(error?.message || '').toLowerCase().includes('index')) {
      try {
        const snap = await getDocs(query(collection(db, path), where('businessId', '==', businessId), limit(100)));
        const items: AnalyticsSavedView[] = [];
        snap.forEach((d) => items.push(d.data() as AnalyticsSavedView));
        return sortViews(items);
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export type OutboxDispatchResult =
  | { status: 'acked' }
  | { status: 'skipped_offline_or_quota'; reason: string }
  | { status: 'failed'; retryable: boolean; error: string; errorCode: string };

export type TenantPermissionSelfHealHandler = (businessId: string) => Promise<boolean>;

let registeredTenantSelfHealHandler: TenantPermissionSelfHealHandler | null = null;
const tenantSelfHealAttemptAt = new Map<string, number>();

export function registerTenantPermissionSelfHeal(
  handler: TenantPermissionSelfHealHandler | null
): void {
  registeredTenantSelfHealHandler = handler;
}

async function attemptTenantPermissionSelfHeal(businessId: string): Promise<boolean> {
  if (!auth.currentUser || isDemoBusinessId(businessId)) return false;
  try {
    // Refresh token claims first so recent email verification (`email_verified: true`) propagates to rules
    await auth.currentUser.getIdToken(true).catch(() => {});
    if (!isCurrentUserEmailVerifiedOrSuperAdmin()) {
      return false;
    }
    const lastHealAt = tenantSelfHealAttemptAt.get(businessId) || 0;
    if (Date.now() - lastHealAt < 8000) {
      return true;
    }
    tenantSelfHealAttemptAt.set(businessId, Date.now());
    if (registeredTenantSelfHealHandler) {
      return await registeredTenantSelfHealHandler(businessId);
    }
    return true;
  } catch {
    return false;
  }
}

async function executeOutboxWriteToFirestore(entry: {
  businessId: string;
  collectionName: string;
  docId: string;
  operation: 'upsert' | 'delete';
  payload: Record<string, any>;
  scopedFields?: Record<string, any>;
}): Promise<void> {
  if (!db) throw new Error('Firestore is unavailable.');

  if (entry.operation === 'delete') {
    if (entry.collectionName === 'products') {
      try {
        await updateDoc(doc(db, 'products', entry.docId), {
          isDeleted: true,
          updatedAt: new Date().toISOString(),
        });
      } catch (delErr: any) {
        if (delErr?.code !== 'not-found') throw delErr;
      }
      return;
    }
    await deleteDoc(doc(db, entry.collectionName, entry.docId));
    return;
  }

  if (entry.scopedFields && Object.keys(entry.scopedFields).length > 0) {
    const rawScoped: Record<string, any> = { ...entry.scopedFields };
    if (entry.collectionName === 'transactions' && rawScoped.etimsData) {
      rawScoped.etimsData = sanitizeEtimsDataPinsForFirestore(rawScoped.etimsData, {
        clearInvalidWithEmptyString: true,
      });
    }
    const cleanScoped = sanitizeForFirestore(rawScoped);
    try {
      await updateDoc(doc(db, entry.collectionName, entry.docId), cleanScoped);
      return;
    } catch (scopedErr: any) {
      if (scopedErr?.code !== 'not-found') {
        throw scopedErr;
      }
    }
  }

  if (entry.collectionName === 'customer_ledger') {
    const rawLedger: Record<string, any> = {
      ...entry.payload,
      id: entry.docId,
      businessId: String(entry.payload?.businessId || entry.businessId || '').trim(),
    };
    const customerId = String(rawLedger.customerId || '').trim();
    if (!customerId) {
      throw new Error('customer_ledger outbox entry is missing customerId.');
    }
    const cleanLedger = sanitizeForFirestore(rawLedger);
    await setDoc(doc(db, 'customers', customerId, 'ledger', entry.docId), cleanLedger, { merge: true });
    return;
  }

  if (entry.collectionName === 'tenant_audit_logs') {
    const cleanAudit: Record<string, any> = sanitizeForFirestore({
      ...entry.payload,
      id: entry.docId,
      businessId: String(entry.payload?.businessId || entry.businessId || '').trim(),
    });
    delete cleanAudit.recordedAt;
    try {
      await setDoc(doc(db, 'tenant_audit_logs', entry.docId), {
        ...cleanAudit,
        recordedAt: serverTimestamp(),
      });
    } catch (auditErr: any) {
      // Immutable doc retries hit permission-denied because update is forbidden; verify if already recorded.
      if (auditErr?.code === 'permission-denied' || auditErr?.code === 'already-exists') {
        try {
          const existing = await getDoc(doc(db, 'tenant_audit_logs', entry.docId));
          if (existing.exists()) {
            return;
          }
        } catch {
          // Staff/non-owner cannot read; if already-exists, treat as idempotent success.
          if (auditErr?.code === 'already-exists') return;
        }
      }
      throw auditErr;
    }
    return;
  }

  if (entry.collectionName === 'stock_movements') {
    const cleanMovement: Record<string, any> = sanitizeForFirestore({
      ...entry.payload,
      id: entry.docId,
      businessId: String(entry.payload?.businessId || entry.businessId || '').trim(),
    });
    delete cleanMovement.recordedAt;
    try {
      await setDoc(doc(db, 'stock_movements', entry.docId), {
        ...cleanMovement,
        recordedAt: serverTimestamp(),
      });
    } catch (moveErr: any) {
      if (moveErr?.code === 'permission-denied' || moveErr?.code === 'already-exists') {
        try {
          const existing = await getDoc(doc(db, 'stock_movements', entry.docId));
          if (existing.exists()) {
            return;
          }
        } catch {
          if (moveErr?.code === 'already-exists') return;
        }
      }
      throw moveErr;
    }
    return;
  }

  const cleanPayload = sanitizeForFirestore(
    normalizeOutboxDocumentPayload(entry.collectionName, entry.businessId, entry.payload)
  );
  await setDoc(doc(db, entry.collectionName, entry.docId), cleanPayload, { merge: true });
}

/**
 * Dispatches a single transactional Sync Outbox mutation to Firestore with
 * strict sanitization, demo-tenant exclusion, cashier PIN masking, and quota guards.
 */
export async function flushOutboxMutationToFirestore(entry: {
  businessId: string;
  collectionName: string;
  docId: string;
  operation: 'upsert' | 'delete';
  payload: Record<string, any>;
  scopedFields?: Record<string, any>;
}): Promise<OutboxDispatchResult> {
  if (entry.collectionName === 'sync_logs') {
    // Sync logs are retained locally in IndexedDB/OPFS and never shipped to Firestore
    return { status: 'acked' };
  }
  if (!db || !auth.currentUser) {
    return { status: 'skipped_offline_or_quota', reason: 'Unauthenticated or offline' };
  }
  if (isDemoBusinessId(entry.businessId) || isDemoRecordId(entry.docId)) {
    return { status: 'acked' };
  }
  if (isFirestoreQuotaCooldownActive()) {
    return {
      status: 'skipped_offline_or_quota',
      reason: 'Firestore quota cooldown active',
    };
  }

  const pingOutboxMutationScope = () => {
    const scopeMap: Record<string, Array<'catalog' | 'transactions' | 'business' | 'locations' | 'staff' | 'ops'>> = {
      products: ['catalog'],
      categories: ['catalog'],
      locations: ['locations'],
      cashiers: ['staff'],
      transactions: ['transactions'],
      purchase_orders: ['ops'],
      goods_received_notes: ['ops'],
      stocktake_audits: ['ops'],
      shift_summary_dispatches: ['ops'],
    };
    const scopes = scopeMap[entry.collectionName];
    if (scopes && scopes.length > 0) {
      scheduleOwnerTenantDirtyPing({
        businessId: entry.businessId,
        scopes,
        reason: `owner_outbox_${entry.collectionName}_${entry.operation}`,
      });
    }
  };

  const path = `${entry.collectionName}/${entry.docId}`;
  try {
    await executeOutboxWriteToFirestore(entry);
    pingOutboxMutationScope();
    return { status: 'acked' };
  } catch (error: any) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return {
        status: 'skipped_offline_or_quota',
        reason: 'Firestore daily quota exhausted; cooled down for 5 minutes',
      };
    }

    let finalError = error;
    const initialCode = String(error?.code || 'unknown');
    const initialMessage = error instanceof Error ? error.message : String(error);
    if (
      (initialCode === 'permission-denied' || initialMessage.includes('Missing or insufficient permissions')) &&
      isCurrentUserEmailVerifiedOrSuperAdmin()
    ) {
      const healed = await attemptTenantPermissionSelfHeal(entry.businessId);
      if (healed) {
        try {
          await executeOutboxWriteToFirestore(entry);
          pingOutboxMutationScope();
          return { status: 'acked' };
        } catch (retryErr: any) {
          finalError = retryErr;
        }
      }
    }

    if (isFirestoreQuotaError(finalError)) {
      markFirestoreQuotaExceeded();
      return {
        status: 'skipped_offline_or_quota',
        reason: 'Firestore daily quota exhausted; cooled down for 5 minutes',
      };
    }

    const code = String(finalError?.code || 'unknown');
    const message = finalError instanceof Error ? finalError.message : String(finalError);
    const nonRetryable =
      code === 'permission-denied' ||
      code === 'invalid-argument' ||
      message.includes('Missing or insufficient permissions');

    try {
      handleFirestoreError(
        finalError,
        entry.operation === 'delete' ? OperationType.DELETE : OperationType.WRITE,
        path
      );
    } catch (wrappedErr: any) {
      return {
        status: 'failed',
        retryable: !nonRetryable,
        error: wrappedErr?.message || message,
        errorCode: code,
      };
    }

    return {
      status: 'failed',
      retryable: !nonRetryable,
      error: message,
      errorCode: code,
    };
  }
}

// -------------------------------------------------------------
// Deeper Retail Operations Firestore APIs (POs, GRNs, Stocktake Audits, Summary Dispatches)
// -------------------------------------------------------------
export async function getPurchaseOrdersFromFirestore(
  businessId: string,
  maxDocs = 150
): Promise<PurchaseOrder[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'purchase_orders';
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      orderBy('updatedAt', 'desc'),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PurchaseOrder);
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    if (error?.code === 'failed-precondition' || String(error?.message || '').toLowerCase().includes('index')) {
      try {
        const fallbackQ = query(collection(db, path), where('businessId', '==', businessId), limit(maxDocs));
        const fallbackSnap = await getDocs(fallbackQ);
        return fallbackSnap.docs
          .map((d) => d.data() as PurchaseOrder)
          .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function savePurchaseOrderToFirestore(po: PurchaseOrder): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(po.businessId) || isDemoRecordId(po.id)) return;
  const path = `purchase_orders/${po.id}`;
  try {
    await setDoc(doc(db, 'purchase_orders', po.id), sanitizeForFirestore(po), { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePurchaseOrderFromFirestore(poId: string): Promise<void> {
  if (!db || !auth.currentUser || !poId || isDemoRecordId(poId)) return;
  const path = `purchase_orders/${poId}`;
  try {
    await deleteDoc(doc(db, 'purchase_orders', poId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getGoodsReceivedNotesFromFirestore(
  businessId: string,
  maxDocs = 150
): Promise<GoodsReceivedNote[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'goods_received_notes';
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      orderBy('receivedAt', 'desc'),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GoodsReceivedNote);
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    if (error?.code === 'failed-precondition' || String(error?.message || '').toLowerCase().includes('index')) {
      try {
        const fallbackQ = query(collection(db, path), where('businessId', '==', businessId), limit(maxDocs));
        const fallbackSnap = await getDocs(fallbackQ);
        return fallbackSnap.docs
          .map((d) => d.data() as GoodsReceivedNote)
          .sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || '')));
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function getStocktakeAuditsFromFirestore(
  businessId: string,
  maxDocs = 100
): Promise<StocktakeAudit[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'stocktake_audits';
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      orderBy('updatedAt', 'desc'),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StocktakeAudit);
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    if (error?.code === 'failed-precondition' || String(error?.message || '').toLowerCase().includes('index')) {
      try {
        const fallbackQ = query(collection(db, path), where('businessId', '==', businessId), limit(maxDocs));
        const fallbackSnap = await getDocs(fallbackQ);
        return fallbackSnap.docs
          .map((d) => d.data() as StocktakeAudit)
          .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function saveStocktakeAuditToFirestore(audit: StocktakeAudit): Promise<void> {
  if (!db || !auth.currentUser || isDemoBusinessId(audit.businessId) || isDemoRecordId(audit.id)) return;
  const path = `stocktake_audits/${audit.id}`;
  try {
    await setDoc(doc(db, 'stocktake_audits', audit.id), sanitizeForFirestore(audit), { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getShiftSummaryDispatchesFromFirestore(
  businessId: string,
  maxDocs = 60
): Promise<ShiftSummaryDispatch[]> {
  if (!db || !businessId || isDemoBusinessId(businessId) || !auth.currentUser || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'shift_summary_dispatches';
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      orderBy('dispatchedAt', 'desc'),
      limit(maxDocs)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ShiftSummaryDispatch);
  } catch (error: any) {
    if (!auth.currentUser || isFirestoreQuotaError(error)) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return [];
    }
    if (error?.code === 'failed-precondition' || String(error?.message || '').toLowerCase().includes('index')) {
      try {
        const fallbackQ = query(collection(db, path), where('businessId', '==', businessId), limit(maxDocs));
        const fallbackSnap = await getDocs(fallbackQ);
        return fallbackSnap.docs
          .map((d) => d.data() as ShiftSummaryDispatch)
          .sort((a, b) => String(b.dispatchedAt || '').localeCompare(String(a.dispatchedAt || '')));
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}
