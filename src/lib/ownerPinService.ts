import { startAuthentication } from '@simplewebauthn/browser';
import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';
import { isPasskeySupported } from './webauthnService';

export type OwnerPinResetMethod = 'initial_setup' | 'email_otp' | 'passkey';

export interface OwnerPinStatus {
  configured: boolean;
  updatedAt?: string;
  resetMethod?: OwnerPinResetMethod;
  hasPasskey: boolean;
  role?: 'business_owner' | 'super_admin';
  emailProviderConfigured: boolean;
}

export interface OwnerPinActionResult {
  success: boolean;
  code?: string;
  error?: string;
}

export interface OwnerPinSetResult extends OwnerPinActionResult {
  configured?: boolean;
  action?: 'initial_setup' | 'reset';
  resetMethod?: OwnerPinResetMethod;
  updatedAt?: string;
  emailSent?: boolean;
  emailWarning?: string;
}

export interface OwnerPinVerifyResult {
  valid: boolean;
  code?: string;
  role?: 'business_owner' | 'super_admin';
  updatedAt?: string;
  error?: string;
}

const TRIVIAL_PIN_SEQUENCES = new Set([
  '0123', '1234', '2345', '3456', '4567', '5678', '6789',
  '9876', '8765', '7654', '6543', '5432', '4321', '3210',
]);

export function validateOwnerPinClient(pin: string): string | null {
  const clean = pin.trim();
  if (!/^\d{4}$/.test(clean)) {
    return 'Enter exactly 4 digits.';
  }
  if (/^(\d)\1{3}$/.test(clean)) {
    return 'Avoid repeated digits like 0000 or 1111.';
  }
  if (TRIVIAL_PIN_SEQUENCES.has(clean)) {
    return 'Avoid simple sequences like 1234 or 4321.';
  }
  return null;
}

async function getBearerHeaders(includeJson = false): Promise<Record<string, string> | null> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  if (!token) return null;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export async function fetchOwnerPinStatus(businessId?: string): Promise<OwnerPinStatus | null> {
  try {
    const headers = await getBearerHeaders(false);
    if (!headers) return null;
    const qs = businessId && businessId !== 'biz-demo' ? `?businessId=${encodeURIComponent(businessId)}` : '';
    const resp = await fetch(resolveApiUrl(`/api/auth/owner-pin/status${qs}`), {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!resp.ok) return null;
    const data = await resp.json().catch(() => null);
    if (!data?.success) return null;
    return {
      configured: Boolean(data.configured),
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
      resetMethod:
        data.resetMethod === 'email_otp' || data.resetMethod === 'passkey' || data.resetMethod === 'initial_setup'
          ? data.resetMethod
          : undefined,
      hasPasskey: Boolean(data.hasPasskey),
      role: data.role === 'super_admin' ? 'super_admin' : data.role === 'business_owner' ? 'business_owner' : undefined,
      emailProviderConfigured: Boolean(data.emailProviderConfigured),
    };
  } catch {
    return null;
  }
}

export async function sendOwnerPinResetOtp(businessId?: string): Promise<{
  success: boolean;
  email?: string;
  resendCooldownSeconds?: number;
  retryAfterSeconds?: number;
  code?: string;
  error?: string;
}> {
  try {
    const headers = await getBearerHeaders(true);
    if (!headers) {
      return { success: false, code: 'AUTH_REQUIRED', error: 'Please sign in again to verify your identity.' };
    }
    const resp = await fetch(resolveApiUrl('/api/auth/owner-pin/reset/otp/send'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(businessId && businessId !== 'biz-demo' ? { businessId } : {}),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        retryAfterSeconds: typeof data?.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
        error: data?.error || 'Could not send verification code.',
      };
    }
    return {
      success: true,
      email: typeof data.email === 'string' ? data.email : undefined,
      resendCooldownSeconds: typeof data.resendCooldownSeconds === 'number' ? data.resendCooldownSeconds : 60,
    };
  } catch {
    return { success: false, error: 'You appear to be offline. Reconnect and try again.' };
  }
}

export async function verifyOwnerPinResetOtp(
  otp: string,
  businessId?: string
): Promise<{
  success: boolean;
  resetGrantId?: string;
  code?: string;
  error?: string;
}> {
  try {
    const headers = await getBearerHeaders(true);
    if (!headers) {
      return { success: false, code: 'AUTH_REQUIRED', error: 'Please sign in again to verify your code.' };
    }
    const resp = await fetch(resolveApiUrl('/api/auth/owner-pin/reset/otp/verify'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        otp: otp.trim(),
        ...(businessId && businessId !== 'biz-demo' ? { businessId } : {}),
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success || !data?.resetGrantId) {
      return {
        success: false,
        code: data?.code,
        error: data?.error || 'Invalid or expired verification code.',
      };
    }
    return {
      success: true,
      resetGrantId: String(data.resetGrantId),
    };
  } catch {
    return { success: false, error: 'You appear to be offline. Reconnect and try again.' };
  }
}

export async function verifyOwnerPinResetWithPasskey(businessId?: string): Promise<{
  success: boolean;
  resetGrantId?: string;
  code?: string;
  error?: string;
}> {
  if (!isPasskeySupported()) {
    return {
      success: false,
      code: 'UNSUPPORTED',
      error: 'Passkeys are not supported on this device. Use Email OTP instead.',
    };
  }

  try {
    const headers = await getBearerHeaders(true);
    if (!headers) {
      return { success: false, code: 'AUTH_REQUIRED', error: 'Please sign in again to verify your passkey.' };
    }

    const optResp = await fetch(resolveApiUrl('/api/auth/owner-pin/reset/passkey/options'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(businessId && businessId !== 'biz-demo' ? { businessId } : {}),
    });
    const optData = await optResp.json().catch(() => ({}));
    if (!optResp.ok || !optData?.success || !optData?.options || !optData?.challengeId) {
      return {
        success: false,
        code: optData?.code,
        error: optData?.error || 'No passkey available for this device. Use Email OTP instead.',
      };
    }

    const assertion = await startAuthentication({ optionsJSON: optData.options });

    const verifyResp = await fetch(resolveApiUrl('/api/auth/owner-pin/reset/passkey/verify'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        challengeId: optData.challengeId,
        response: assertion,
        ...(businessId && businessId !== 'biz-demo' ? { businessId } : {}),
      }),
    });
    const verifyData = await verifyResp.json().catch(() => ({}));
    if (!verifyResp.ok || !verifyData?.success || !verifyData?.resetGrantId) {
      return {
        success: false,
        code: verifyData?.code,
        error: verifyData?.error || 'Passkey verification failed. Use Email OTP instead.',
      };
    }

    return {
      success: true,
      resetGrantId: String(verifyData.resetGrantId),
    };
  } catch (err: unknown) {
    const e = err as { name?: string; message?: string };
    const name = String(e?.name || '');
    const msg = String(e?.message || '').toLowerCase();
    if (name === 'NotAllowedError' || name === 'AbortError' || msg.includes('timed out')) {
      return {
        success: false,
        code: 'CANCELLED',
        error: 'Biometric prompt was cancelled. Try again or switch to Email OTP.',
      };
    }
    if (name === 'SecurityError' || msg.includes('permissions policy')) {
      return {
        success: false,
        code: 'FRAME_BLOCKED',
        error: 'Passkeys require the installed app or its own browser tab. Use Email OTP here.',
      };
    }
    return {
      success: false,
      error: e?.message || 'Could not verify your passkey. Use Email OTP instead.',
    };
  }
}

export async function saveOwnerPin(params: {
  pin: string;
  resetGrantId?: string;
  businessId?: string;
}): Promise<OwnerPinSetResult> {
  try {
    const headers = await getBearerHeaders(true);
    if (!headers) {
      return { success: false, code: 'AUTH_REQUIRED', error: 'Please sign in again to save your PIN.' };
    }
    const resp = await fetch(resolveApiUrl('/api/auth/owner-pin/set'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        pin: params.pin.trim(),
        ...(params.resetGrantId ? { resetGrantId: params.resetGrantId } : {}),
        ...(params.businessId && params.businessId !== 'biz-demo' ? { businessId: params.businessId } : {}),
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        error: data?.error || 'Could not save your personal PIN.',
      };
    }
    return {
      success: true,
      configured: Boolean(data.configured),
      action: data.action,
      resetMethod: data.resetMethod,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
      emailSent: Boolean(data.emailSent),
      emailWarning: typeof data.emailWarning === 'string' ? data.emailWarning : undefined,
    };
  } catch {
    return { success: false, error: 'You appear to be offline. Reconnect and try again.' };
  }
}

export async function verifyOwnerPinViaServer(
  pin: string,
  businessId?: string
): Promise<OwnerPinVerifyResult> {
  try {
    const headers = await getBearerHeaders(true);
    if (!headers) {
      return { valid: false, code: 'AUTH_REQUIRED', error: 'Please sign in again to verify your PIN.' };
    }
    const resp = await fetch(resolveApiUrl('/api/auth/owner-pin/verify'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        pin: pin.trim(),
        ...(businessId && businessId !== 'biz-demo' ? { businessId } : {}),
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.status === 429) {
      throw new Error(data?.error || 'Too many failed verification attempts. Wait 15 minutes and try again.');
    }
    if (!resp.ok || !data?.valid) {
      return {
        valid: false,
        code: data?.code,
        error: data?.error || 'Incorrect PIN entered.',
      };
    }
    return {
      valid: true,
      role: data.role,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  } catch (err: unknown) {
    const e = err as { message?: string };
    if (e?.message?.includes('locked') || e?.message?.includes('Too many')) {
      throw err;
    }
    return { valid: false, error: 'Verification server is currently unreachable.' };
  }
}
