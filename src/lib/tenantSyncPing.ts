import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';

export type TenantPingScope =
  | 'catalog'
  | 'transactions'
  | 'business'
  | 'locations'
  | 'staff'
  | 'ops'
  | 'all';

const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingScopes = new Map<string, Set<TenantPingScope>>();

/**
 * Fires a lightweight, coalesced server dirtyVersion bump ping after a Firebase-authenticated
 * owner or manager writes directly to Firestore. Non-blocking and ignored on Staff PIN terminals.
 */
export function scheduleOwnerTenantDirtyPing(params: {
  businessId?: string | null;
  scopes: TenantPingScope[];
  reason?: string;
  debounceMs?: number;
}): void {
  const cleanBizId = String(params.businessId || '').trim();
  if (!cleanBizId || cleanBizId === 'biz-demo') return;
  if (!auth.currentUser) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  let scopeSet = pendingScopes.get(cleanBizId);
  if (!scopeSet) {
    scopeSet = new Set<TenantPingScope>();
    pendingScopes.set(cleanBizId, scopeSet);
  }
  for (const s of params.scopes) {
    scopeSet.add(s);
  }

  const prevTimer = pendingTimers.get(cleanBizId);
  if (prevTimer) clearTimeout(prevTimer);

  const delay = Math.max(50, Math.min(params.debounceMs ?? 250, 2000));
  const timer = setTimeout(() => {
    pendingTimers.delete(cleanBizId);
    const scopeSetForBiz = pendingScopes.get(cleanBizId);
    const scopesToSend: TenantPingScope[] = scopeSetForBiz
      ? Array.from(scopeSetForBiz)
      : ['business'];
    pendingScopes.delete(cleanBizId);
    void sendOwnerTenantDirtyPing({
      businessId: cleanBizId,
      scopes: scopesToSend,
      reason: params.reason || 'owner_direct_save',
    });
  }, delay);

  pendingTimers.set(cleanBizId, timer);
}

export async function sendOwnerTenantDirtyPing(params: {
  businessId: string;
  scopes: TenantPingScope[];
  reason?: string;
}): Promise<void> {
  const cleanBizId = String(params.businessId || '').trim();
  if (!cleanBizId || cleanBizId === 'biz-demo' || !auth.currentUser) return;
  try {
    const token = await auth.currentUser.getIdToken();
    if (!token) return;
    await fetch(resolveApiUrl('/api/tenant/sync-stamp/ping'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        businessId: cleanBizId,
        scopes: params.scopes,
        reason: params.reason || 'owner_direct_save',
      }),
    });
  } catch {
    // non-fatal best-effort invalidation ping
  }
}
