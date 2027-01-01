import type { User } from 'firebase/auth';
import { resolveApiUrl } from './apiConfig';

export const PLATFORM_SUPPORT_EMAIL = 'support@sokopos.co.ke';

interface VerifiedSessionState {
  uid: string | null;
  email: string | null;
  isSuperAdmin: boolean;
  emailVerified: boolean;
  verified: boolean;
}

const DEFAULT_SESSION_STATE: VerifiedSessionState = {
  uid: null,
  email: null,
  isSuperAdmin: false,
  emailVerified: false,
  verified: false,
};

// Strictly in-memory: never persisted to localStorage/sessionStorage so role flags cannot be tampered with.
let currentSession: VerifiedSessionState = { ...DEFAULT_SESSION_STATE };
let pendingLookup: { uid: string; promise: Promise<{ isSuperAdmin: boolean; emailVerified: boolean }> } | null = null;
let generation = 0;

export function clearCachedSuperAdminSession(): void {
  generation += 1;
  currentSession = { ...DEFAULT_SESSION_STATE };
  pendingLookup = null;
}

export function setCachedSuperAdminSession(
  uid: string | null,
  email: string | null | undefined,
  isSuperAdmin: boolean,
  emailVerified = false
): void {
  if (!uid) {
    clearCachedSuperAdminSession();
    return;
  }
  currentSession = {
    uid,
    email: email ? email.trim().toLowerCase() : null,
    isSuperAdmin: Boolean(isSuperAdmin),
    emailVerified: Boolean(emailVerified),
    verified: true,
  };
}

export function isVerifiedSuperAdminForUid(uid: string | null | undefined): boolean {
  if (!uid) return false;
  return Boolean(currentSession.verified && currentSession.uid === uid && currentSession.isSuperAdmin);
}

export function isVerifiedSuperAdminEmail(email: string | null | undefined): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  if (clean === PLATFORM_SUPPORT_EMAIL) return true;
  return Boolean(
    currentSession.verified &&
      currentSession.isSuperAdmin &&
      currentSession.email &&
      currentSession.email === clean
  );
}

export async function verifySuperAdminSessionWithServer(
  user: User | null,
  forceRefresh = false
): Promise<{ isSuperAdmin: boolean; emailVerified: boolean }> {
  if (!user) {
    clearCachedSuperAdminSession();
    return { isSuperAdmin: false, emailVerified: false };
  }

  if (
    !forceRefresh &&
    currentSession.verified &&
    currentSession.uid === user.uid
  ) {
    return {
      isSuperAdmin: currentSession.isSuperAdmin,
      emailVerified: currentSession.emailVerified,
    };
  }

  if (!forceRefresh && pendingLookup && pendingLookup.uid === user.uid) {
    return pendingLookup.promise;
  }

  const reqGen = ++generation;
  const uid = user.uid;
  const normalizedEmail = (user.email || '').trim().toLowerCase();

  const promise = (async () => {
    try {
      const idToken = await user.getIdToken(forceRefresh);
      const resp = await fetch(resolveApiUrl('/api/auth/session-role'), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: 'no-store',
      });
      if (!resp.ok) {
        if (reqGen === generation) {
          currentSession = {
            uid,
            email: normalizedEmail || null,
            isSuperAdmin: false,
            emailVerified: Boolean(user.emailVerified),
            verified: false,
          };
        }
        return { isSuperAdmin: false, emailVerified: Boolean(user.emailVerified) };
      }
      const data = (await resp.json().catch(() => null)) as {
        isSuperAdmin?: unknown;
        emailVerified?: unknown;
      } | null;
      const isSuperAdmin = Boolean(data?.isSuperAdmin);
      const emailVerified = Boolean(data?.emailVerified ?? user.emailVerified);
      if (reqGen === generation) {
        currentSession = {
          uid,
          email: normalizedEmail || null,
          isSuperAdmin,
          emailVerified,
          verified: true,
        };
      }
      return { isSuperAdmin, emailVerified };
    } catch {
      // Fail closed on network errors so elevated controls never unlock without server confirmation.
      if (reqGen === generation) {
        currentSession = {
          uid,
          email: normalizedEmail || null,
          isSuperAdmin: false,
          emailVerified: Boolean(user.emailVerified),
          verified: false,
        };
      }
      return { isSuperAdmin: false, emailVerified: Boolean(user.emailVerified) };
    } finally {
      if (pendingLookup && pendingLookup.uid === uid && pendingLookup.promise === promise) {
        pendingLookup = null;
      }
    }
  })();

  pendingLookup = { uid, promise };
  return promise;
}
