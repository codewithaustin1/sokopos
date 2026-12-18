import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';

import type {
  Business,
  Cashier,
  Category,
  Customer,
  GoodsReceivedNote,
  Location,
  Product,
  PurchaseOrder,
  ShiftSummaryDispatch,
  StocktakeAudit,
  Supplier,
  Transaction,
} from '../types';

export const PROTECTED_PIN_MASK = '••••••••';

// In-memory Staff Terminal Bearer Token (never stored in localStorage/sessionStorage)
let activeStaffTerminalToken: string | null = null;

export function setStaffTerminalToken(token: string | null): void {
  activeStaffTerminalToken = token;
}

export function getStaffTerminalToken(): string | null {
  return activeStaffTerminalToken;
}

export function clearStaffTerminalToken(): void {
  activeStaffTerminalToken = null;
}

export interface HashPinResult {
  hash: string;
  algorithm: 'bcrypt' | 'client_fallback';
}

export interface VerifyPinResult {
  isValid: boolean;
  algorithm?: string;
  cashierId?: string;
  businessId?: string;
  role?: string;
  name?: string;
  code?: string;
  username?: string;
  assignedLocationId?: string;
  businessName?: string;
  businessStatus?: string;
  business?: Business;
  locations?: Location[];
  staffToken?: string;
  firebaseCustomToken?: string;
  error?: string;
}

export interface StaffTerminalBootstrapResult {
  success: boolean;
  businessId?: string;
  business?: Business;
  locations?: Location[];
  products?: Product[];
  categories?: Category[];
  customers?: Customer[];
  suppliers?: Supplier[];
  transactions?: Transaction[];
  cashiers?: Cashier[];
  productsMode?: 'r2_mirror' | 'firestore';
  mirrorUpdatedAt?: string | null;
  dirtyVersion?: number;
  lastChangeAt?: string | null;
  scopes?: Record<string, string>;
  crmDeferred?: boolean;
  error?: string;
}

export interface ManagerOverrideResult {
  success: boolean;
  managerName?: string;
  managerId?: string;
  managerRole?: string;
  error?: string;
}

export function isProtectedPin(value?: string | null): boolean {
  if (!value) return false;
  return value === PROTECTED_PIN_MASK || value.startsWith('[PROTECTED');
}

/**
 * Checks if a PIN string is already a valid bcrypt hash
 */
export function isBcryptHash(value: string): boolean {
  if (!value || typeof value !== 'string') return false;
  return value.startsWith('$2a$') || value.startsWith('$2b$') || value.startsWith('$2y$');
}

/**
 * Request server-side cryptographic PIN hashing via bcrypt.
 * Falls back to client-side bcrypt if server endpoint is unreachable (e.g., offline terminal).
 */
export async function hashPinOnServer(pin: string): Promise<string> {
  if (!pin || typeof pin !== 'string') {
    throw new Error('PIN must be a non-empty string');
  }

  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idToken) {
      headers['Authorization'] = `Bearer ${idToken}`;
    }

    const response = await fetch(resolveApiUrl('/api/auth/hash-pin'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ pin }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data.hash) {
        return data.hash;
      }
    }
  } catch (err) {
    console.warn('Server PIN hashing request failed, using local cryptographic bcrypt fallback:', err);
  }

  // Cryptographic fallback (pure JS bcrypt in browser, dynamically loaded on demand)
  const { default: bcrypt } = await import('bcryptjs');
  const salt = bcrypt.genSaltSync(10);
  return bcrypt.hashSync(pin, salt);
}

export async function checkStaffIdentityAvailabilityOnServer(params: {
  username?: string;
  code?: string;
  excludeCashierId?: string;
}): Promise<{ usernameAvailable: boolean; codeAvailable: boolean } | null> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
    if (!idToken) return null;
    const response = await fetch(resolveApiUrl('/api/auth/check-staff-identity'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return {
      usernameAvailable: Boolean(data.usernameAvailable),
      codeAvailable: Boolean(data.codeAvailable),
    };
  } catch {
    return null;
  }
}

export interface SaveStaffCredentialResult {
  success: boolean;
  error?: string;
  code?: string;
  status?: number;
}

/**
 * Save staff credential directly into the server-only isolated vault.
 * Raw or hashed PIN is strictly stored server-side and never exposed to other clients.
 */
export async function saveStaffCredentialOnServer(params: {
  cashierId: string;
  businessId: string;
  pin?: string;
  hash?: string;
  role?: string;
  name?: string;
  code?: string;
  username?: string;
}): Promise<SaveStaffCredentialResult> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idToken) {
      headers['Authorization'] = `Bearer ${idToken}`;
    }

    const response = await fetch(resolveApiUrl('/api/auth/save-staff-credential'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    if (response.ok) {
      return { success: true, status: response.status };
    }
    const data = await response.json().catch(() => ({}));
    return {
      success: false,
      status: response.status,
      code: data.code,
      error: data.error || 'Failed to save staff credential on server.',
    };
  } catch (err) {
    console.warn('Failed saving staff credential to server vault:', err);
    return { success: false, error: 'Server unreachable while saving staff credential.' };
  }
}

export async function deleteStaffCredentialOnServer(params: {
  cashierId: string;
  businessId: string;
}): Promise<boolean> {
  try {
    const bearerToken = await resolveCallerAuthToken();
    if (!bearerToken) return false;
    const response = await fetch(resolveApiUrl('/api/auth/delete-staff-credential'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify(params),
    });
    return response.ok;
  } catch (err) {
    console.warn('Failed deleting staff credential from server vault:', err);
    return false;
  }
}

async function resolveCallerAuthToken(): Promise<string | undefined> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
    if (idToken) return idToken;
  } catch {
    // ignore
  }
  return getStaffTerminalToken() || undefined;
}

/**
 * Handle staff PIN validation through the protected /api/auth/verify-pin server route.
 * Never requires client to possess or expose the underlying PIN hash.
 */
export async function verifyStaffPinViaServer(params: {
  pin: string;
  cashierId?: string;
  businessId?: string;
  usernameOrCode?: string;
  fallbackHash?: string;
}): Promise<VerifyPinResult> {
  const { pin, cashierId, businessId, usernameOrCode, fallbackHash } = params;
  if (!pin) {
    return { isValid: false, error: 'PIN is required' };
  }

  try {
    const bearerToken = await resolveCallerAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (bearerToken) {
      headers['Authorization'] = `Bearer ${bearerToken}`;
    }

    const response = await fetch(resolveApiUrl('/api/auth/verify-pin'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        pin,
        cashierId,
        businessId,
        usernameOrCode,
        hash:
          bearerToken && fallbackHash && !isProtectedPin(fallbackHash)
            ? fallbackHash
            : undefined,
      }),
    });

    if (response.status === 429) {
      const data = await response.json().catch(() => ({}));
      const errorMsg =
        data.error || 'Too many failed verification attempts. Terminal locked for 15 minutes.';
      throw new Error(errorMsg);
    }

    if (response.status === 401) {
      return { isValid: false, error: 'Incorrect PIN entered.' };
    }

    if (response.status === 403) {
      const data = await response.json().catch(() => ({}));
      return {
        isValid: false,
        error: data.error || 'Access Blocked: Staff account does not belong to this business.',
      };
    }

    if (response.ok) {
      const data = await response.json();
      if (data.staffToken) {
        setStaffTerminalToken(String(data.staffToken));
      }
      return {
        isValid: Boolean(data.valid),
        cashierId: data.cashierId,
        businessId: data.businessId,
        role: data.role,
        name: data.name,
        code: data.code,
        username: data.username,
        assignedLocationId: data.assignedLocationId,
        businessName: data.businessName,
        businessStatus: data.businessStatus,
        business: data.business,
        locations: Array.isArray(data.locations) ? data.locations : undefined,
        staffToken: data.staffToken,
        firebaseCustomToken: typeof data.firebaseCustomToken === 'string' ? data.firebaseCustomToken : undefined,
      };
    }
  } catch (err: any) {
    if (err?.message?.includes('locked') || err?.message?.includes('Too many')) {
      throw err;
    }
    console.warn('Server PIN verification request unreachable:', err);
  }

  // Local fallback ONLY if an actual bcrypt hash was cached and available
  if (fallbackHash && !isProtectedPin(fallbackHash)) {
    try {
      if (isBcryptHash(fallbackHash)) {
        const { default: bcrypt } = await import('bcryptjs');
        const isValid = bcrypt.compareSync(pin, fallbackHash);
        return { isValid };
      }
      return { isValid: false, error: 'PIN hash upgrade required on server.' };
    } catch {
      return { isValid: false };
    }
  }

  return { isValid: false, error: 'Verification server is currently unreachable.' };
}

/**
 * Handle Manager Override validation strictly via protected server route.
 * Verifies supervisor credentials server-side without exposing supervisor hashes to cashier terminals.
 */
export async function verifyManagerOverrideViaServer(params: {
  pin: string;
  businessId: string;
  managerId?: string;
}): Promise<ManagerOverrideResult> {
  const { pin, businessId, managerId } = params;
  if (!pin) {
    return { success: false, error: 'PIN is required' };
  }

  try {
    const bearerToken = await resolveCallerAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (bearerToken) {
      headers['Authorization'] = `Bearer ${bearerToken}`;
    }

    const response = await fetch(resolveApiUrl('/api/auth/verify-pin'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        pin,
        businessId,
        managerId,
        managerOverride: true,
      }),
    });

    if (response.status === 429) {
      const data = await response.json().catch(() => ({}));
      const errorMsg =
        data.error || 'Too many failed verification attempts. Terminal locked for 15 minutes.';
      throw new Error(errorMsg);
    }

    if (response.status === 401) {
      return { success: false, error: 'Invalid manager override PIN entered.' };
    }

    if (response.ok) {
      const data = await response.json();
      return {
        success: Boolean(data.valid),
        managerName: data.managerName,
        managerId: data.managerId,
        managerRole: data.managerRole,
      };
    }
  } catch (err: any) {
    if (err?.message?.includes('locked') || err?.message?.includes('Too many')) {
      throw err;
    }
    console.warn('Server manager override verification request unreachable:', err);
  }

  return { success: false, error: 'Manager verification server unreachable.' };
}

/**
 * Offline / local bcrypt verification against a previously held bcrypt hash.
 */
export async function verifyPinOnServer(pin: string, storedHashOrPin: string): Promise<boolean> {
  if (!pin || !storedHashOrPin || isProtectedPin(storedHashOrPin)) {
    return false;
  }

  if (isBcryptHash(storedHashOrPin)) {
    try {
      const { default: bcrypt } = await import('bcryptjs');
      return bcrypt.compareSync(pin, storedHashOrPin);
    } catch {
      return false;
    }
  }

  const result = await verifyStaffPinViaServer({
    pin,
    fallbackHash: storedHashOrPin,
  });

  return result.isValid;
}

/**
 * Hydrate verified tenant operational catalog & branch context for Staff PIN logins
 * on clean or cleared terminal browsers using the memory-only staff token.
 */
export async function fetchStaffTerminalBootstrap(
  staffToken?: string | null
): Promise<StaffTerminalBootstrapResult> {
  const token = staffToken || getStaffTerminalToken();
  if (!token) {
    return { success: false, error: 'Missing Staff Terminal session token.' };
  }

  try {
    const response = await fetch(resolveApiUrl('/api/staff/terminal-bootstrap'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || 'Failed to hydrate shop context from server.',
      };
    }
    return {
      success: true,
      businessId: data.businessId,
      business: data.business,
      locations: Array.isArray(data.locations) ? data.locations : [],
      products: Array.isArray(data.products) ? data.products : [],
      categories: Array.isArray(data.categories) ? data.categories : [],
      customers: Array.isArray(data.customers) ? data.customers : [],
      suppliers: Array.isArray(data.suppliers) ? data.suppliers : [],
      transactions: Array.isArray(data.transactions) ? data.transactions : [],
      cashiers: Array.isArray(data.cashiers) ? data.cashiers : [],
      productsMode: data.productsMode,
      mirrorUpdatedAt: typeof data.mirrorUpdatedAt === 'string' ? data.mirrorUpdatedAt : null,
      dirtyVersion:
        typeof data.dirtyVersion === 'number' && data.dirtyVersion > 0
          ? data.dirtyVersion
          : undefined,
      lastChangeAt: typeof data.lastChangeAt === 'string' ? data.lastChangeAt : null,
      scopes: data.scopes && typeof data.scopes === 'object' ? data.scopes : undefined,
      crmDeferred: Boolean(data.crmDeferred),
    };
  } catch {
    return { success: false, error: 'Server unreachable during staff terminal hydration.' };
  }
}

export interface StaffOutboxRelayResponse {
  success: boolean;
  code?: string;
  ackedIds: string[];
  failed: Array<{ id: string; error: string; retryable: boolean }>;
  unavailable?: boolean;
  error?: string;
}

export async function syncStaffOutboxViaServer(
  mutations: Array<{
    id: string;
    collectionName: string;
    docId: string;
    operation: 'upsert' | 'delete';
    payload: Record<string, any>;
    scopedFields?: Record<string, any>;
  }>,
  staffToken?: string | null
): Promise<StaffOutboxRelayResponse & { quotaExhausted?: boolean; retryAfterSeconds?: number }> {
  const token = staffToken || getStaffTerminalToken();
  if (!token) {
    return { success: false, ackedIds: [], failed: [], unavailable: true, error: 'Missing Staff Terminal token.' };
  }
  if (mutations.length === 0) {
    return { success: true, ackedIds: [], failed: [] };
  }
  try {
    const response = await fetch(resolveApiUrl('/api/staff/sync-outbox'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ mutations }),
    });
    const data = await response.json().catch(() => ({}));
    const isQuotaExhausted =
      response.status === 429 || data?.code === 'FIRESTORE_QUOTA_EXCEEDED';
    const retryAfterSeconds =
      typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
        ? data.retryAfterSeconds
        : undefined;

    if (
      response.status === 503 ||
      isQuotaExhausted ||
      data?.code === 'ADMIN_FIRESTORE_UNAVAILABLE'
    ) {
      return {
        success: false,
        code: data?.code || (isQuotaExhausted ? 'FIRESTORE_QUOTA_EXCEEDED' : 'ADMIN_FIRESTORE_UNAVAILABLE'),
        ackedIds: Array.isArray(data?.ackedIds) ? data.ackedIds : [],
        failed: [],
        unavailable: true,
        quotaExhausted: isQuotaExhausted,
        retryAfterSeconds,
        error: data?.error || 'Server Firestore relay unavailable.',
      };
    }
    if (!response.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        ackedIds: Array.isArray(data?.ackedIds) ? data.ackedIds : [],
        failed: Array.isArray(data?.failed) ? data.failed : [],
        error: data?.error || `Sync relay returned HTTP ${response.status}`,
      };
    }
    return {
      success: true,
      ackedIds: Array.isArray(data.ackedIds) ? data.ackedIds : [],
      failed: Array.isArray(data.failed) ? data.failed : [],
    };
  } catch {
    return {
      success: false,
      ackedIds: [],
      failed: [],
      unavailable: true,
      error: 'Network error contacting staff sync relay.',
    };
  }
}

export async function pullStaffSyncViaServer(
  options?:
    | string
    | null
    | {
        staffToken?: string | null;
        includeOps?: boolean;
        includeCustomers?: boolean;
        includeSuppliers?: boolean;
        txSince?: string | null;
        productSince?: string | null;
        mirrorUpdatedAt?: string | null;
        dirtyVersion?: number | null;
        lastChangeAt?: string | null;
        scopes?: string[];
      }
): Promise<{
  success: boolean;
  unchanged?: boolean;
  dirtyVersion?: number;
  lastChangeAt?: string | null;
  scopes?: Record<string, string>;
  businessId?: string;
  business?: Business;
  businessUnchanged?: boolean;
  locations?: Location[];
  locationsUnchanged?: boolean;
  categories?: Category[];
  cashiers?: Cashier[];
  cashiersUnchanged?: boolean;
  products?: Product[];
  deletedProductIds?: string[];
  productsUnchanged?: boolean;
  productsMode?: 'r2_mirror' | 'r2_delta' | 'firestore';
  mirrorUpdatedAt?: string | null;
  transactions?: Transaction[];
  transactionsUnchanged?: boolean;
  customers?: Customer[];
  suppliers?: Supplier[];
  purchaseOrders?: PurchaseOrder[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  stocktakeAudits?: StocktakeAudit[];
  shiftSummaryDispatches?: ShiftSummaryDispatch[];
  syncedAt?: string;
}> {
  const opts: {
    staffToken?: string | null;
    includeOps?: boolean;
    includeCustomers?: boolean;
    includeSuppliers?: boolean;
    txSince?: string | null;
    productSince?: string | null;
    mirrorUpdatedAt?: string | null;
    dirtyVersion?: number | null;
    lastChangeAt?: string | null;
    scopes?: string[];
  } =
    typeof options === 'object' && options !== null
      ? options
      : { staffToken: typeof options === 'string' ? options : undefined };
  const token = opts.staffToken || getStaffTerminalToken();
  if (!token) return { success: false };
  try {
    const qs = new URLSearchParams();
    if (opts.includeOps) qs.set('includeOps', '1');
    if (opts.includeCustomers) qs.set('includeCustomers', '1');
    if (opts.includeSuppliers) qs.set('includeSuppliers', '1');
    if (opts.txSince) qs.set('txSince', opts.txSince);
    if (opts.productSince) qs.set('productSince', opts.productSince);
    if (opts.mirrorUpdatedAt) qs.set('mirrorUpdatedAt', opts.mirrorUpdatedAt);
    if (opts.lastChangeAt) qs.set('lastChangeAt', opts.lastChangeAt);
    if (Array.isArray(opts.scopes) && opts.scopes.length > 0) {
      qs.set('scopes', opts.scopes.join(','));
    }
    if (typeof opts.dirtyVersion === 'number' && opts.dirtyVersion > 0) {
      qs.set('dirtyVersion', String(Math.floor(opts.dirtyVersion)));
    }
    const queryStr = qs.toString();
    const url = resolveApiUrl(`/api/staff/sync-pull${queryStr ? `?${queryStr}` : ''}`);
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return { success: false };
    const data = await response.json().catch(() => ({}));
    if (!data?.success) return { success: false };
    const resolvedDirtyVersion =
      typeof data.dirtyVersion === 'number' && data.dirtyVersion > 0
        ? data.dirtyVersion
        : undefined;
    if (data.unchanged === true) {
      return {
        success: true,
        unchanged: true,
        businessId: data.businessId,
        dirtyVersion: resolvedDirtyVersion,
        lastChangeAt: typeof data.lastChangeAt === 'string' ? data.lastChangeAt : null,
        scopes: data.scopes && typeof data.scopes === 'object' ? data.scopes : undefined,
        syncedAt: typeof data.syncedAt === 'string' ? data.syncedAt : undefined,
      };
    }
    return {
      success: true,
      unchanged: false,
      dirtyVersion: resolvedDirtyVersion,
      lastChangeAt: typeof data.lastChangeAt === 'string' ? data.lastChangeAt : null,
      scopes: data.scopes && typeof data.scopes === 'object' ? data.scopes : undefined,
      businessId: data.businessId,
      business: data.business,
      businessUnchanged: Boolean(data.businessUnchanged),
      locations: Array.isArray(data.locations) ? data.locations : [],
      locationsUnchanged: Boolean(data.locationsUnchanged),
      categories: Array.isArray(data.categories) ? data.categories : [],
      cashiers: Array.isArray(data.cashiers) ? data.cashiers : [],
      cashiersUnchanged: Boolean(data.cashiersUnchanged),
      products: Array.isArray(data.products) ? data.products : [],
      deletedProductIds: Array.isArray(data.deletedProductIds)
        ? data.deletedProductIds.map((id: unknown) => String(id))
        : [],
      productsUnchanged: Boolean(data.productsUnchanged),
      productsMode: data.productsMode,
      mirrorUpdatedAt: typeof data.mirrorUpdatedAt === 'string' ? data.mirrorUpdatedAt : null,
      transactions: Array.isArray(data.transactions) ? data.transactions : [],
      transactionsUnchanged: Boolean(data.transactionsUnchanged),
      ...(Array.isArray(data.customers) ? { customers: data.customers } : {}),
      ...(Array.isArray(data.suppliers) ? { suppliers: data.suppliers } : {}),
      ...(Array.isArray(data.purchaseOrders) ? { purchaseOrders: data.purchaseOrders } : {}),
      ...(Array.isArray(data.goodsReceivedNotes)
        ? { goodsReceivedNotes: data.goodsReceivedNotes }
        : {}),
      ...(Array.isArray(data.stocktakeAudits) ? { stocktakeAudits: data.stocktakeAudits } : {}),
      ...(Array.isArray(data.shiftSummaryDispatches)
        ? { shiftSummaryDispatches: data.shiftSummaryDispatches }
        : {}),
      syncedAt: typeof data.syncedAt === 'string' ? data.syncedAt : undefined,
    };
  } catch {
    return { success: false };
  }
}

export async function updateStaffSelfProfileViaServer(params: {
  businessId?: string;
  cashierId?: string;
  displayName?: string;
  avatarColor?: string;
  avatarUrl?: string;
  avatarR2Key?: string;
  firebaseIdToken?: string | null;
  staffToken?: string | null;
}): Promise<{
  success: boolean;
  error?: string;
  profile?: {
    displayName?: string;
    avatarColor?: string;
    avatarUrl?: string;
    avatarR2Key?: string;
  };
}> {
  const token = params.staffToken || getStaffTerminalToken() || params.firebaseIdToken;
  if (!token) {
    return { success: false, error: 'Authentication token unavailable.' };
  }
  try {
    const response = await fetch(resolveApiUrl('/api/staff/self-profile'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ...(params.businessId ? { businessId: params.businessId } : {}),
        ...(params.cashierId ? { cashierId: params.cashierId } : {}),
        ...(params.displayName !== undefined ? { displayName: params.displayName } : {}),
        ...(params.avatarColor !== undefined ? { avatarColor: params.avatarColor } : {}),
        ...(params.avatarUrl !== undefined ? { avatarUrl: params.avatarUrl } : {}),
        ...(params.avatarR2Key !== undefined ? { avatarR2Key: params.avatarR2Key } : {}),
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Profile update returned HTTP ${response.status}`,
      };
    }
    return { success: true, profile: data.profile };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error updating staff profile.' };
  }
}




