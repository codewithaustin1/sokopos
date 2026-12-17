import {
  AffiliateAccountType,
  AffiliateAdminBusinessSummary,
  AffiliateCommission,
  AffiliatePayout,
  AffiliateProfile,
  AffiliateReferral,
} from '../types';
import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';

const REFERRAL_STORAGE_KEY = 'sokopos_referral_attribution';
const REFERRAL_COOKIE_NAME = 'sokopos_ref_attr';
const REFERRAL_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30-day attribution window

async function getAffiliateAuthHeaders(
  includeJsonContentType = false,
  explicitIdToken?: string
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  const idToken = explicitIdToken || (await auth.currentUser?.getIdToken().catch(() => undefined));
  if (idToken) {
    headers['Authorization'] = `Bearer ${idToken}`;
  }
  return headers;
}

export interface StoredReferralAttribution {
  identifier: string; // Either code or affiliate_id as resolved/captured
  code?: string;
  affiliateId?: string;
  partnerName?: string;
  paramSource?: 'ref' | 'affiliate_id';
  capturedAt: number;
}

function readReferralCookie(): StoredReferralAttribution | null {
  if (typeof document === 'undefined') return null;
  try {
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(`${REFERRAL_COOKIE_NAME}=`)) {
        const rawVal = decodeURIComponent(trimmed.slice(REFERRAL_COOKIE_NAME.length + 1));
        const parsed = JSON.parse(rawVal);
        if (parsed && (parsed.identifier || parsed.code) && parsed.capturedAt) {
          return {
            ...parsed,
            identifier: String(parsed.identifier || parsed.code || '').trim(),
          };
        }
      }
    }
  } catch {
    // ignore malformed cookie
  }
  return null;
}

function writeReferralPersistence(payload: StoredReferralAttribution): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(payload);
  try {
    localStorage.setItem(REFERRAL_STORAGE_KEY, serialized);
  } catch {
    // ignore localStorage errors
  }
  try {
    sessionStorage.setItem(REFERRAL_STORAGE_KEY, serialized);
  } catch {
    // ignore sessionStorage errors
  }
  try {
    const maxAgeSec = Math.floor(REFERRAL_TTL_MS / 1000);
    const isHttps = window.location.protocol === 'https:';
    const sameSite = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
    document.cookie = `${REFERRAL_COOKIE_NAME}=${encodeURIComponent(serialized)}; Path=/; Max-Age=${maxAgeSec}; ${sameSite}`;
  } catch {
    // ignore cookie write errors
  }
}

function isValidStoredReferral(parsed: any): parsed is StoredReferralAttribution {
  if (!parsed || typeof parsed !== 'object') return false;
  const identifier = String(parsed.identifier || parsed.code || '').trim();
  const capturedAt = Number(parsed.capturedAt);
  if (!identifier || !Number.isFinite(capturedAt)) return false;
  if (Date.now() - capturedAt > REFERRAL_TTL_MS) return false;
  return true;
}

export function getCapturedReferralAttribution(): StoredReferralAttribution | null {
  if (typeof window === 'undefined') return null;
  const candidates: Array<StoredReferralAttribution | null> = [];
  try {
    const rawLocal = localStorage.getItem(REFERRAL_STORAGE_KEY);
    if (rawLocal) candidates.push(JSON.parse(rawLocal));
  } catch {
    // ignore
  }
  try {
    const rawSession = sessionStorage.getItem(REFERRAL_STORAGE_KEY);
    if (rawSession) candidates.push(JSON.parse(rawSession));
  } catch {
    // ignore
  }
  candidates.push(readReferralCookie());

  for (const candidate of candidates) {
    if (isValidStoredReferral(candidate)) {
      const normalized: StoredReferralAttribution = {
        identifier: String(candidate.identifier || candidate.code || '').trim(),
        code: candidate.code ? String(candidate.code).trim().toUpperCase() : undefined,
        affiliateId: candidate.affiliateId ? String(candidate.affiliateId).trim() : undefined,
        partnerName: candidate.partnerName ? String(candidate.partnerName).trim() : undefined,
        paramSource: candidate.paramSource,
        capturedAt: Number(candidate.capturedAt),
      };
      // Rehydrate across any missing storage layer
      writeReferralPersistence(normalized);
      return normalized;
    }
  }

  // Clean up expired remnants
  clearCapturedReferralCode();
  return null;
}

export function captureReferralCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const hashStr = window.location.hash || '';
    const hashQueryIdx = hashStr.indexOf('?');
    const hashParams = hashQueryIdx >= 0 ? new URLSearchParams(hashStr.slice(hashQueryIdx + 1)) : null;

    const getParam = (key: string): string | null =>
      searchParams.get(key) || (hashParams ? hashParams.get(key) : null);

    const rawCode = getParam('ref') || getParam('referral');
    const rawAffiliateId =
      getParam('affiliate_id') ||
      getParam('affiliateId') ||
      getParam('aff') ||
      getParam('via');

    const safePattern = /^[a-zA-Z0-9_.-]{3,128}$/;

    if (rawAffiliateId && safePattern.test(rawAffiliateId.trim())) {
      const cleanId = rawAffiliateId.trim();
      const existing = getCapturedReferralAttribution();
      const payload: StoredReferralAttribution = {
        identifier: cleanId,
        affiliateId: cleanId.length > 14 ? cleanId : existing?.affiliateId,
        code:
          rawCode && /^[a-zA-Z0-9_-]{3,32}$/.test(rawCode.trim())
            ? rawCode.trim().toUpperCase()
            : cleanId.length <= 16 && /^[a-zA-Z0-9_-]+$/.test(cleanId)
            ? cleanId.toUpperCase()
            : existing?.code,
        paramSource: 'affiliate_id',
        capturedAt: Date.now(),
      };
      writeReferralPersistence(payload);
      return payload.code || payload.identifier;
    }

    if (rawCode && safePattern.test(rawCode.trim())) {
      const cleanCode = rawCode.trim();
      const isLikelyUid = cleanCode.length > 20;
      const normalizedCode = isLikelyUid ? cleanCode : cleanCode.toUpperCase();
      const payload: StoredReferralAttribution = {
        identifier: normalizedCode,
        code: isLikelyUid ? undefined : normalizedCode,
        affiliateId: isLikelyUid ? cleanCode : undefined,
        paramSource: 'ref',
        capturedAt: Date.now(),
      };
      writeReferralPersistence(payload);
      return normalizedCode;
    }
  } catch {
    // ignore URL/storage errors
  }
  return getCapturedReferralCode();
}

export function getCapturedReferralCode(): string | null {
  const attr = getCapturedReferralAttribution();
  if (!attr) return null;
  return attr.code || attr.identifier || null;
}

export function clearCapturedReferralCode(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    const isHttps = window.location.protocol === 'https:';
    const sameSite = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
    document.cookie = `${REFERRAL_COOKIE_NAME}=; Path=/; Max-Age=0; ${sameSite}`;
  } catch {
    // ignore
  }
}

export async function validateReferralIdentifier(identifier: string): Promise<{
  valid: boolean;
  code?: string;
  affiliateId?: string;
  affiliateUid?: string;
  partnerName?: string;
}> {
  const clean = (identifier || '').trim();
  if (clean.length < 3) return { valid: false };
  try {
    const resp = await fetch(resolveApiUrl(`/api/affiliates/validate/${encodeURIComponent(clean)}`));
    if (!resp.ok) return { valid: false };
    const data = await resp.json().catch(() => ({}));
    return {
      valid: Boolean(data?.valid),
      code: data?.code,
      affiliateId: data?.affiliateId,
      affiliateUid: data?.affiliateUid,
      partnerName: data?.partnerName,
    };
  } catch {
    return { valid: false };
  }
}

export async function captureAndValidateReferralFromUrl(): Promise<StoredReferralAttribution | null> {
  const captured = captureReferralCodeFromUrl();
  const attr = getCapturedReferralAttribution();
  if (!captured || !attr) return null;
  if (attr.affiliateId && attr.code && attr.partnerName) {
    return attr;
  }
  const validated = await validateReferralIdentifier(attr.identifier);
  if (validated.valid && (validated.code || validated.affiliateId)) {
    const enriched: StoredReferralAttribution = {
      ...attr,
      code: validated.code || attr.code,
      affiliateId: validated.affiliateId || attr.affiliateId,
      partnerName: validated.partnerName || attr.partnerName,
    };
    writeReferralPersistence(enriched);
    return enriched;
  }
  return attr;
}

export async function claimPendingReferral(
  params: {
    identifier: string;
    code?: string;
    affiliateId?: string;
    capturedAt?: number;
  },
  explicitIdToken?: string
): Promise<{ success: boolean }> {
  try {
    const headers = await getAffiliateAuthHeaders(true, explicitIdToken);
    if (!headers['Authorization']) return { success: false };
    const resp = await fetch(resolveApiUrl('/api/affiliates/pending-claim'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    return { success: resp.ok };
  } catch {
    return { success: false };
  }
}

export async function recordReferralAttribution(
  params: {
    referralIdentifier?: string;
    referredByCode?: string;
    referredByAffiliateId?: string;
    businessId?: string;
    businessName?: string;
    signupType?: 'store' | 'partner' | 'hybrid';
    planId?: string;
    name?: string;
  },
  explicitIdToken?: string
): Promise<{
  success: boolean;
  status?: 'attributed' | 'already_attributed' | 'self_referral' | 'no_referral' | 'invalid_referral';
  referral?: AffiliateReferral;
  error?: string;
}> {
  try {
    const headers = await getAffiliateAuthHeaders(true, explicitIdToken);
    if (!headers['Authorization']) {
      return { success: false, error: 'Missing authentication token.' };
    }
    const resp = await fetch(resolveApiUrl('/api/affiliates/attribute'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { success: false, status: data?.status, error: data?.error || 'Failed to record referral attribution.' };
    }
    return {
      success: Boolean(data?.success),
      status: data?.status,
      referral: data?.referral,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error recording referral attribution.' };
  }
}

export async function enrollAffiliate(params: {
  uid: string;
  email: string;
  name: string;
  mpesaPhone: string;
  accountType: AffiliateAccountType;
  preferredCode?: string;
  referralIdentifier?: string;
  referredByCode?: string;
  referredByAffiliateId?: string;
}): Promise<{ success: boolean; affiliate?: AffiliateProfile; error?: string }> {
  try {
    const headers = await getAffiliateAuthHeaders(true);
    const resp = await fetch(resolveApiUrl('/api/affiliates/enroll'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { success: false, error: data?.error || 'Failed to enroll as affiliate.' };
    }
    return { success: true, affiliate: data.affiliate };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error enrolling affiliate.' };
  }
}

export interface AffiliateDashboardData {
  enrolled: boolean;
  affiliate: AffiliateProfile | null;
  commissions: AffiliateCommission[];
  payouts: AffiliatePayout[];
  referrals: AffiliateReferral[];
  referredStoresCount?: number;
  referredPartnersCount?: number;
}

export async function fetchAffiliateDashboard(uid: string, email?: string): Promise<AffiliateDashboardData> {
  const query = new URLSearchParams();
  if (uid) query.set('uid', uid);
  if (email) query.set('email', email.trim().toLowerCase());
  const headers = await getAffiliateAuthHeaders(false);
  const resp = await fetch(resolveApiUrl(`/api/affiliates/me?${query.toString()}`), { headers });
  if (!resp.ok) {
    throw new Error('Failed to load affiliate dashboard');
  }
  const data = await resp.json();
  return {
    ...data,
    referrals: Array.isArray(data?.referrals) ? data.referrals : [],
  };
}

export async function requestAffiliatePayout(params: {
  uid: string;
  amountKes: number;
  mpesaPhone: string;
}): Promise<{ success: boolean; payout?: AffiliatePayout; remainingBalanceKes?: number; error?: string }> {
  try {
    const headers = await getAffiliateAuthHeaders(true);
    const resp = await fetch(resolveApiUrl('/api/affiliates/payout-request'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { success: false, error: data?.error || 'Failed to request payout.' };
    }
    return { success: true, payout: data.payout, remainingBalanceKes: data.remainingBalanceKes };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error requesting payout.' };
  }
}

export interface AdminAffiliateOverview {
  affiliates: AffiliateProfile[];
  commissions: AffiliateCommission[];
  payouts: AffiliatePayout[];
  referrals?: AffiliateReferral[];
  businesses?: AffiliateAdminBusinessSummary[];
}

export async function fetchAdminAffiliateOverview(force = false): Promise<AdminAffiliateOverview> {
  const headers = await getAffiliateAuthHeaders(false);
  const url = force ? '/api/affiliates/admin/overview?force=true' : '/api/affiliates/admin/overview';
  const resp = await fetch(resolveApiUrl(url), { headers });
  if (!resp.ok) {
    throw new Error('Failed to load admin affiliate overview');
  }
  return await resp.json();
}

export async function adminLinkReferral(params: {
  targetBusinessId?: string;
  targetEmail?: string;
  affiliateIdentifier: string;
}): Promise<{ success: boolean; referral?: AffiliateReferral; message?: string; error?: string }> {
  try {
    const headers = await getAffiliateAuthHeaders(true);
    const resp = await fetch(resolveApiUrl('/api/affiliates/admin/link-referral'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { success: false, error: data?.error || 'Failed to link referral.' };
    }
    return { success: true, referral: data.referral, message: data.message };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error linking referral.' };
  }
}

export async function reviewAffiliatePayout(params: {
  payoutId: string;
  action: 'approved' | 'paid' | 'rejected';
  mpesaReceiptNumber?: string;
  reviewedBy?: string;
  notes?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await getAffiliateAuthHeaders(true);
    const resp = await fetch(resolveApiUrl('/api/affiliates/admin/payout-review'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { success: false, error: data?.error || 'Failed to review payout.' };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error reviewing payout.' };
  }
}

export async function updateAffiliateRateOrStatus(params: {
  affiliateId: string;
  commissionRate?: number;
  status?: 'active' | 'suspended';
}): Promise<{ success: boolean; error?: string }> {
  try {
    const headers = await getAffiliateAuthHeaders(true);
    const resp = await fetch(resolveApiUrl('/api/affiliates/admin/update-rate'), {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { success: false, error: data?.error || 'Failed to update affiliate.' };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error updating affiliate.' };
  }
}

export interface EmailOtpCapabilities {
  emailProviderConfigured: boolean;
  customTokenConfigured: boolean;
  passwordResetOtpConfigured?: boolean;
  mandatoryEmailPasswordOtp: boolean;
  enforceScope?: 'owners_and_partners';
  otpDigits: number;
  ttlSeconds: number;
  resendCooldownSeconds: number;
}

export type EmailOtpPurpose =
  | 'passwordless_login'
  | 'step_up_2fa'
  | 'password_reset'
  | 'email_password_2fa';

export interface AuthSecurityPolicy {
  id: 'auth_security';
  mandatoryEmailPasswordOtp: boolean;
  enforceScope: 'owners_and_partners';
  updatedAt: string;
  updatedBy: string | null;
}

export async function fetchEmailOtpCapabilities(): Promise<EmailOtpCapabilities | null> {
  try {
    const resp = await fetch(resolveApiUrl('/api/auth/otp/capabilities'), { method: 'GET' });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    if (!data) return null;
    return {
      emailProviderConfigured: Boolean(data.emailProviderConfigured),
      customTokenConfigured: Boolean(data.customTokenConfigured),
      passwordResetOtpConfigured: Boolean(data.passwordResetOtpConfigured),
      mandatoryEmailPasswordOtp: Boolean(data.mandatoryEmailPasswordOtp),
      enforceScope: data.enforceScope === 'owners_and_partners' ? 'owners_and_partners' : undefined,
      otpDigits: Number(data.otpDigits) || 6,
      ttlSeconds: Number(data.ttlSeconds) || 600,
      resendCooldownSeconds: Number(data.resendCooldownSeconds) || 60,
    };
  } catch {
    return null;
  }
}

export async function initiatePasswordOtpLogin(
  email: string,
  password: string
): Promise<{
  success: boolean;
  otpRequired?: boolean;
  requiresEmailVerificationLink?: boolean;
  reusedActiveChallenge?: boolean;
  email?: string;
  challengeToken?: string;
  expiresInSeconds?: number;
  resendCooldownSeconds?: number;
  code?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/auth/otp/password-initiate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        success: false,
        otpRequired: Boolean(data?.otpRequired),
        code: data?.code,
        error: data?.error || 'Could not sign in. Please check your credentials and try again.',
      };
    }
    return {
      success: true,
      otpRequired: Boolean(data?.otpRequired),
      requiresEmailVerificationLink: Boolean(data?.requiresEmailVerificationLink),
      reusedActiveChallenge: Boolean(data?.reusedActiveChallenge),
      email: typeof data?.email === 'string' ? data.email : undefined,
      challengeToken: typeof data?.challengeToken === 'string' ? data.challengeToken : undefined,
      expiresInSeconds: typeof data?.expiresInSeconds === 'number' ? data.expiresInSeconds : 600,
      resendCooldownSeconds: typeof data?.resendCooldownSeconds === 'number' ? data.resendCooldownSeconds : 60,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error validating sign-in security policy.',
    };
  }
}

export async function verifyPasswordOtpGrant(
  email: string,
  otpGrantToken: string
): Promise<{ success: boolean; valid: boolean; uid?: string; error?: string }> {
  try {
    const resp = await fetch(resolveApiUrl('/api/auth/otp/verify-grant'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, otpGrantToken }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.valid) {
      return {
        success: false,
        valid: false,
        error: data?.error || 'Verification session expired.',
      };
    }
    return {
      success: true,
      valid: true,
      uid: typeof data?.uid === 'string' ? data.uid : undefined,
    };
  } catch {
    return { success: false, valid: false, error: 'Network error verifying OTP session grant.' };
  }
}

export async function fetchAuthSecurityPolicy(idToken: string): Promise<{
  success: boolean;
  policy?: AuthSecurityPolicy;
  emailProviderConfigured?: boolean;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/admin/auth-security'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.policy) {
      return {
        success: false,
        error: data?.error || 'Failed to load account security policy.',
      };
    }
    return {
      success: true,
      policy: data.policy as AuthSecurityPolicy,
      emailProviderConfigured: Boolean(data.emailProviderConfigured),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error loading security policy.' };
  }
}

export async function updateAuthSecurityPolicy(
  idToken: string,
  mandatoryEmailPasswordOtp: boolean
): Promise<{
  success: boolean;
  policy?: AuthSecurityPolicy;
  previousEnabled?: boolean;
  emailProviderConfigured?: boolean;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/admin/auth-security'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mandatoryEmailPasswordOtp }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.policy) {
      return {
        success: false,
        error: data?.error || 'Failed to update account security policy.',
      };
    }
    return {
      success: true,
      policy: data.policy as AuthSecurityPolicy,
      previousEnabled: Boolean(data.previousEnabled),
      emailProviderConfigured: Boolean(data.emailProviderConfigured),
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error updating security policy.' };
  }
}

export async function requestLoginOtp(
  email: string,
  purpose: EmailOtpPurpose = 'passwordless_login',
  challengeToken?: string
): Promise<{
  success: boolean;
  expiresInSeconds?: number;
  resendCooldownSeconds?: number;
  retryAfterSeconds?: number;
  code?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/auth/otp/send'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        purpose,
        ...(challengeToken ? { challengeToken } : {}),
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        success: false,
        code: data?.code,
        retryAfterSeconds: typeof data?.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
        error: data?.error || 'Failed to send verification code.',
      };
    }
    return {
      success: true,
      expiresInSeconds: typeof data?.expiresInSeconds === 'number' ? data.expiresInSeconds : 600,
      resendCooldownSeconds: typeof data?.resendCooldownSeconds === 'number' ? data.resendCooldownSeconds : 60,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error sending verification code.' };
  }
}

export async function verifyLoginOtp(
  email: string,
  otp: string,
  purpose: EmailOtpPurpose = 'passwordless_login',
  challengeToken?: string
): Promise<{
  success: boolean;
  verified?: boolean;
  customToken?: string;
  resetToken?: string;
  otpGrantToken?: string;
  expiresInSeconds?: number;
  uid?: string;
  email?: string;
  remainingAttempts?: number;
  code?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/auth/otp/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        otp,
        purpose,
        ...(challengeToken ? { challengeToken } : {}),
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        success: false,
        code: data?.code,
        remainingAttempts: typeof data?.remainingAttempts === 'number' ? data.remainingAttempts : undefined,
        error: data?.error || 'Invalid verification code.',
      };
    }
    return {
      success: true,
      verified: Boolean(data?.verified),
      customToken: typeof data?.customToken === 'string' ? data.customToken : undefined,
      resetToken: typeof data?.resetToken === 'string' ? data.resetToken : undefined,
      otpGrantToken: typeof data?.otpGrantToken === 'string' ? data.otpGrantToken : undefined,
      expiresInSeconds: typeof data?.expiresInSeconds === 'number' ? data.expiresInSeconds : undefined,
      uid: typeof data?.uid === 'string' ? data.uid : undefined,
      email: typeof data?.email === 'string' ? data.email : undefined,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error verifying code.' };
  }
}

export async function confirmPasswordResetWithToken(
  email: string,
  resetToken: string,
  newPassword: string
): Promise<{
  success: boolean;
  message?: string;
  code?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/auth/password-reset/confirm'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, resetToken, newPassword }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        success: false,
        code: data?.code,
        error: data?.error || 'Could not reset your password. Please request a fresh verification code.',
      };
    }
    return {
      success: true,
      message: typeof data?.message === 'string' ? data.message : 'Your password has been updated.',
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error updating password.' };
  }
}

