import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';

export type WebAuthnAttachment = 'platform' | 'cross-platform';

export interface PasskeySummary {
  credentialId: string;
  label: string;
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
  attachment?: WebAuthnAttachment;
  transports?: string[];
  rpId: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface PasskeyCapabilities {
  supported: boolean;
  customTokenConfigured: boolean;
  rpName: string;
}

export function isPasskeySupported(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return browserSupportsWebAuthn() && typeof window.PublicKeyCredential !== 'undefined';
  } catch {
    return false;
  }
}

export async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  if (!isPasskeySupported()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

export function suggestDevicePasskeyLabel(): string {
  if (typeof navigator === 'undefined') return 'This Device';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone (Face ID / Touch ID)';
  if (/iPad/i.test(ua)) return 'iPad (Face ID / Touch ID)';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac (Touch ID)';
  if (/Android/i.test(ua)) return 'Android Device';
  if (/Windows/i.test(ua)) return 'Windows Hello';
  if (/CrOS/i.test(ua)) return 'Chromebook';
  if (/Linux/i.test(ua)) return 'Linux Device';
  return 'This Device';
}

export function suggestSecurityKeyLabel(): string {
  return 'USB / NFC Security Key';
}

export function inferPasskeyAttachment(item: PasskeySummary): WebAuthnAttachment {
  if (item.attachment === 'cross-platform') return 'cross-platform';
  if (item.attachment === 'platform') return 'platform';
  const transports = Array.isArray(item.transports) ? item.transports : [];
  const hasRoaming = transports.some((t) => t === 'usb' || t === 'nfc' || t === 'ble');
  const hasInternal = transports.includes('internal');
  if (hasRoaming && !hasInternal) return 'cross-platform';
  return 'platform';
}

export function formatPasskeyTransportHint(item: PasskeySummary): string {
  const transports = Array.isArray(item.transports) ? item.transports : [];
  const labels: string[] = [];
  if (transports.includes('usb')) labels.push('USB');
  if (transports.includes('nfc')) labels.push('NFC');
  if (transports.includes('ble')) labels.push('Bluetooth');
  return labels.join(' / ');
}

function formatWebAuthnClientError(
  err: unknown,
  flow: 'login' | 'register',
  attachment: WebAuthnAttachment = 'platform'
): string {
  const e = err as { name?: string; message?: string; code?: string };
  const name = String(e?.name || '');
  const msg = String(e?.message || '').toLowerCase();
  const isKey = attachment === 'cross-platform';

  if (name === 'NotAllowedError' || msg.includes('timed out') || msg.includes('not allowed')) {
    if (flow === 'login') {
      return 'Biometric sign-in was cancelled or no passkey is saved for SokoPoS on this device yet.';
    }
    return isKey
      ? 'Security key setup was cancelled or timed out. Plug in or tap your FIDO2 key, ensure a PIN or fingerprint is set on it, and try again.'
      : 'Passkey setup was cancelled or timed out. Tap Save Passkey to try again.';
  }
  if (name === 'AbortError') {
    return flow === 'login'
      ? 'Passkey sign-in was cancelled.'
      : isKey
      ? 'Security key setup was cancelled.'
      : 'Passkey setup was cancelled.';
  }
  if (name === 'InvalidStateError') {
    return isKey
      ? 'This security key is already registered for your account.'
      : 'A passkey for this account is already saved on this device.';
  }
  if (name === 'SecurityError' || msg.includes('permissions policy') || msg.includes('iframe')) {
    return 'Passkeys cannot run inside an embedded frame. Open SokoPoS directly in the installed app or its own browser tab.';
  }
  if (name === 'NotSupportedError' || name === 'ConstraintError') {
    return isKey
      ? 'This security key may not support modern discoverable passkeys with PIN/fingerprint verification. Use a FIDO2 key such as YubiKey Bio.'
      : 'This device or browser does not support biometric passkeys.';
  }
  if (msg.includes('failed to fetch') || msg.includes('networkerror')) {
    return 'You appear to be offline. Reconnect and try again.';
  }
  return e?.message || (flow === 'login' ? 'Passkey sign-in failed. Please try again.' : 'Passkey setup failed. Please try again.');
}

async function getAuthHeaders(includeJson = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchPasskeyCapabilities(): Promise<PasskeyCapabilities> {
  try {
    const resp = await fetch(resolveApiUrl('/api/auth/webauthn/capabilities'), {
      method: 'GET',
      credentials: 'include',
    });
    if (!resp.ok) {
      return { supported: false, customTokenConfigured: false, rpName: 'SokoPoS' };
    }
    const data = await resp.json().catch(() => ({}));
    return {
      supported: Boolean(data?.supported),
      customTokenConfigured: Boolean(data?.customTokenConfigured),
      rpName: String(data?.rpName || 'SokoPoS'),
    };
  } catch {
    return { supported: false, customTokenConfigured: false, rpName: 'SokoPoS' };
  }
}

export async function listUserPasskeys(): Promise<{
  success: boolean;
  credentials: PasskeySummary[];
  customTokenConfigured?: boolean;
  error?: string;
}> {
  try {
    const headers = await getAuthHeaders(false);
    if (!headers.Authorization) {
      return { success: false, credentials: [], error: 'Sign in with a verified account to manage passkeys.' };
    }
    const resp = await fetch(resolveApiUrl('/api/auth/webauthn/credentials'), {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        credentials: [],
        error: data?.error || 'Could not load saved passkeys.',
      };
    }
    return {
      success: true,
      credentials: Array.isArray(data.credentials) ? data.credentials : [],
      customTokenConfigured: Boolean(data.customTokenConfigured),
    };
  } catch (err: unknown) {
    return {
      success: false,
      credentials: [],
      error: formatWebAuthnClientError(err, 'register'),
    };
  }
}

export async function registerDevicePasskey(
  label?: string,
  attachment: WebAuthnAttachment = 'platform'
): Promise<{
  success: boolean;
  credential?: PasskeySummary;
  credentials?: PasskeySummary[];
  error?: string;
}> {
  if (!isPasskeySupported()) {
    return {
      success: false,
      error: 'This device or browser does not support passkeys or security keys.',
    };
  }

  try {
    const headers = await getAuthHeaders(true);
    if (!headers.Authorization) {
      return { success: false, error: 'Sign in with a verified account before adding a passkey.' };
    }

    const optResp = await fetch(resolveApiUrl('/api/auth/webauthn/register/options'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ attachment }),
    });
    const optData = await optResp.json().catch(() => ({}));
    if (!optResp.ok || !optData?.success || !optData?.options || !optData?.challengeId) {
      return {
        success: false,
        error: optData?.error || 'Could not start passkey setup.',
      };
    }

    const attestation = await startRegistration({ optionsJSON: optData.options });

    const defaultLabel = attachment === 'cross-platform' ? suggestSecurityKeyLabel() : suggestDevicePasskeyLabel();
    const verifyResp = await fetch(resolveApiUrl('/api/auth/webauthn/register/verify'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        challengeId: optData.challengeId,
        response: attestation,
        label: (label || defaultLabel).trim(),
      }),
    });
    const verifyData = await verifyResp.json().catch(() => ({}));
    if (!verifyResp.ok || !verifyData?.success) {
      return {
        success: false,
        error: verifyData?.error || 'Could not save your passkey.',
      };
    }

    return {
      success: true,
      credential: verifyData.credential,
      credentials: Array.isArray(verifyData.credentials) ? verifyData.credentials : undefined,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: formatWebAuthnClientError(err, 'register', attachment),
    };
  }
}

export async function deleteUserPasskey(credentialId: string): Promise<{
  success: boolean;
  credentials?: PasskeySummary[];
  error?: string;
}> {
  try {
    const headers = await getAuthHeaders(false);
    if (!headers.Authorization) {
      return { success: false, error: 'Sign in with a verified account to remove a passkey.' };
    }

    const resp = await fetch(
      resolveApiUrl(`/api/auth/webauthn/credentials/${encodeURIComponent(credentialId)}`),
      {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || 'Could not remove passkey.',
      };
    }
    return {
      success: true,
      credentials: Array.isArray(data.credentials) ? data.credentials : undefined,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: formatWebAuthnClientError(err, 'register'),
    };
  }
}

export async function signInWithPasskey(email?: string): Promise<{
  success: boolean;
  customToken?: string;
  uid?: string;
  email?: string;
  code?: string;
  error?: string;
}> {
  if (!isPasskeySupported()) {
    return {
      success: false,
      code: 'UNSUPPORTED',
      error: 'Biometric passkeys are not supported on this device or browser.',
    };
  }

  try {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const optResp = await fetch(resolveApiUrl('/api/auth/webauthn/login/options'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(cleanEmail ? { email: cleanEmail } : {}),
    });
    const optData = await optResp.json().catch(() => ({}));
    if (!optResp.ok || !optData?.success || !optData?.options || !optData?.challengeId) {
      return {
        success: false,
        code: optData?.code,
        error: optData?.error || 'Could not start passkey sign-in.',
      };
    }

    const assertion = await startAuthentication({ optionsJSON: optData.options });

    const verifyResp = await fetch(resolveApiUrl('/api/auth/webauthn/login/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        challengeId: optData.challengeId,
        response: assertion,
      }),
    });
    const verifyData = await verifyResp.json().catch(() => ({}));
    if (!verifyResp.ok || !verifyData?.success || !verifyData?.customToken) {
      return {
        success: false,
        code: verifyData?.code,
        error:
          verifyData?.error ||
          'No matching passkey was found. Sign in with email or Google first to add one.',
      };
    }

    return {
      success: true,
      customToken: String(verifyData.customToken),
      uid: verifyData.uid ? String(verifyData.uid) : undefined,
      email: verifyData.email ? String(verifyData.email) : undefined,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: formatWebAuthnClientError(err, 'login'),
    };
  }
}
