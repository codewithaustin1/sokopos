/**
 * Server-only KRA GavaConnect PIN Checker integration.
 * Uses only official KRA developer.go.ke endpoints:
 *  - Sandbox:    https://sbx.kra.go.ke
 *  - Production: https://api.kra.go.ke
 *
 * Returns structured statuses distinguishing:
 *  - verified:            Confirmed active by GavaConnect
 *  - invalid:             Explicitly rejected / not found / inactive by KRA
 *  - unconfigured:        GavaConnect credentials not set (local format check only)
 *  - unavailable:         Upstream timeout, auth failure, or 5xx outage
 *  - sandbox_placeholder: Known test PIN allowed only in sandbox mode
 */

import { redactPiiInText, validateKraPinStrict } from '../utils/privacyAndKraSecurity';

export type KraPinVerificationStatus =
  | 'verified'
  | 'invalid'
  | 'unverified'
  | 'unconfigured'
  | 'unavailable'
  | 'sandbox_placeholder';

export interface KraPinCheckResponse {
  success: boolean;
  validFormat: boolean;
  isPlaceholder: boolean;
  normalizedPin: string | null;
  status: KraPinVerificationStatus;
  taxpayerName: string | null;
  taxpayerType: string | null;
  obligationStatus: string | null;
  source: 'gavaconnect' | 'local_format';
  environment: 'sandbox' | 'production';
  verifiedAt?: string;
  checkedAt: string;
  cached?: boolean;
  code?: string;
  message: string;
}

const GAVACONNECT_HOSTS = {
  sandbox: 'https://sbx.kra.go.ke',
  production: 'https://api.kra.go.ke',
} as const;

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_CACHE_ENTRIES = 2_000;
const VERIFIED_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const INVALID_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  host: string;
}

interface CachedPinEntry {
  result: KraPinCheckResponse;
  expiresAtMs: number;
}

let cachedToken: CachedToken | null = null;
const pinResultCache = new Map<string, CachedPinEntry>();

export function getGavaConnectConfig(): {
  configured: boolean;
  environment: 'sandbox' | 'production';
  host: string;
  consumerKey: string;
  consumerSecret: string;
} {
  const rawEnv = String(process.env.GAVACONNECT_ENV || 'sandbox')
    .trim()
    .toLowerCase();
  const environment: 'sandbox' | 'production' =
    rawEnv === 'production' || rawEnv === 'prod' || rawEnv === 'live'
      ? 'production'
      : 'sandbox';
  const consumerKey = String(process.env.GAVACONNECT_CONSUMER_KEY || '').trim();
  const consumerSecret = String(process.env.GAVACONNECT_CONSUMER_SECRET || '').trim();
  return {
    configured: Boolean(consumerKey && consumerSecret),
    environment,
    host: GAVACONNECT_HOSTS[environment],
    consumerKey,
    consumerSecret,
  };
}

function setPinCache(cacheKey: string, result: KraPinCheckResponse, ttlMs: number): void {
  if (pinResultCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = pinResultCache.keys().next().value;
    if (oldestKey) pinResultCache.delete(oldestKey);
  }
  pinResultCache.set(cacheKey, {
    result,
    expiresAtMs: Date.now() + ttlMs,
  });
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getGavaConnectAccessToken(forceRefresh = false): Promise<string> {
  const cfg = getGavaConnectConfig();
  if (!cfg.configured) {
    throw new Error('GAVACONNECT_NOT_CONFIGURED');
  }
  const now = Date.now();
  if (!forceRefresh && cachedToken && cachedToken.host === cfg.host && cachedToken.expiresAtMs > now + 60_000) {
    return cachedToken.accessToken;
  }

  const basic = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`).toString('base64');
  const tokenUrl = `${cfg.host}/v1/token/generate?grant_type=client_credentials`;
  const resp = await fetchWithTimeout(tokenUrl, {
    method: 'GET',
    headers: {
      Authorization: `Basic ${basic}`,
      Accept: 'application/json',
    },
  });

  if (!resp.ok) {
    const bodyText = await resp.text().catch(() => '');
    throw new Error(
      `GavaConnect auth failed (${resp.status}): ${redactPiiInText(bodyText.slice(0, 160))}`
    );
  }

  const data: any = await resp.json().catch(() => ({}));
  const accessToken = String(data?.access_token || '').trim();
  if (!accessToken) {
    throw new Error('GavaConnect auth response missing access_token.');
  }

  const expiresInSec = Number(data?.expires_in);
  const ttlMs =
    Number.isFinite(expiresInSec) && expiresInSec > 120
      ? expiresInSec * 1000
      : 3500 * 1000;

  cachedToken = {
    accessToken,
    expiresAtMs: now + ttlMs,
    host: cfg.host,
  };
  return accessToken;
}

function firstNonEmptyString(values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) {
      return v.trim().slice(0, 200);
    }
  }
  return null;
}

function parseGavaConnectPayload(payload: any): {
  outcome: 'verified' | 'invalid' | 'unavailable';
  taxpayerName: string | null;
  taxpayerType: string | null;
  obligationStatus: string | null;
  rawMessage: string | null;
} {
  if (!payload || typeof payload !== 'object') {
    return {
      outcome: 'unavailable',
      taxpayerName: null,
      taxpayerType: null,
      obligationStatus: null,
      rawMessage: null,
    };
  }

  // Unwrap nested envelopes if present (GavaConnect variants return top-level or inside response/data)
  const root =
    payload.TaxpayerName || payload.PIN || payload.StatusOfPIN || payload.ResponseCode
      ? payload
      : payload.response && typeof payload.response === 'object'
      ? payload.response
      : payload.data && typeof payload.data === 'object'
      ? payload.data
      : payload;

  const responseCode = String(
    root?.ResponseCode ?? root?.responseCode ?? payload?.ResponseCode ?? ''
  ).trim();
  const statusText = String(
    root?.StatusOfPIN ??
      root?.statusOfPin ??
      root?.PINStatus ??
      root?.pinStatus ??
      root?.Status ??
      root?.status ??
      ''
  ).trim();
  const errorText = firstNonEmptyString([
    root?.ErrorMessage,
    root?.errorMessage,
    root?.ErrorDescription,
    root?.Message,
    root?.message,
    payload?.ErrorMessage,
    payload?.message,
  ]);
  const taxpayerName = firstNonEmptyString([
    root?.TaxpayerName,
    root?.taxpayerName,
    root?.Name,
    root?.name,
    root?.LegalName,
    root?.TaxpayerFullName,
  ]);
  const taxpayerType = firstNonEmptyString([
    root?.TaxpayerType,
    root?.taxpayerType,
    root?.TypeOfTaxpayer,
    root?.taxpayerCategory,
  ]);

  let obligationStatus: string | null = null;
  if (Array.isArray(root?.Obligations) && root.Obligations.length > 0) {
    const names = root.Obligations.map((ob: any) =>
      typeof ob === 'string'
        ? ob.trim()
        : String(ob?.ObligationName || ob?.Name || ob?.obligationName || '').trim()
    )
      .filter(Boolean)
      .slice(0, 6);
    if (names.length > 0) {
      obligationStatus = names.join(', ').slice(0, 240);
    }
  } else if (statusText) {
    obligationStatus = statusText.slice(0, 120);
  }

  const combinedMsg = `${responseCode} ${statusText} ${errorText || ''}`.toLowerCase();

  // Explicit inactive / cancelled / not found signals
  if (
    /not\s*found|invalid\s*pin|does\s*not\s*exist|no\s*record|inactive|cancelled|deregistered|dormant|suspended/.test(
      combinedMsg
    )
  ) {
    return {
      outcome: 'invalid',
      taxpayerName,
      taxpayerType,
      obligationStatus: statusText || null,
      rawMessage: errorText || statusText || 'KRA PIN not found or inactive.',
    };
  }

  if (
    taxpayerName ||
    /^active$/i.test(statusText) ||
    responseCode === '30000' ||
    responseCode === '00' ||
    responseCode === '0'
  ) {
    return {
      outcome: 'verified',
      taxpayerName,
      taxpayerType,
      obligationStatus: obligationStatus || (statusText || 'Active'),
      rawMessage: errorText,
    };
  }

  // Non-empty PIN error response codes without taxpayer details
  if (responseCode && responseCode !== '200' && errorText) {
    return {
      outcome: 'invalid',
      taxpayerName: null,
      taxpayerType: null,
      obligationStatus: statusText || null,
      rawMessage: errorText,
    };
  }

  return {
    outcome: 'unavailable',
    taxpayerName: null,
    taxpayerType: null,
    obligationStatus: null,
    rawMessage: errorText || 'Unexpected KRA GavaConnect response format.',
  };
}

export async function verifyKraPinWithGavaConnect(params: {
  taxPin: string;
  allowPlaceholderInSandbox?: boolean;
  skipCache?: boolean;
}): Promise<KraPinCheckResponse> {
  const cfg = getGavaConnectConfig();
  const checkedAt = new Date().toISOString();
  const allowPlaceholder =
    typeof params.allowPlaceholderInSandbox === 'boolean'
      ? params.allowPlaceholderInSandbox
      : cfg.environment === 'sandbox';

  const pinCheck = validateKraPinStrict(params.taxPin, {
    required: true,
    allowPlaceholderInSandbox: allowPlaceholder,
  });

  if (allowPlaceholder && pinCheck.isPlaceholder && pinCheck.normalized) {
    return {
      success: true,
      validFormat: true,
      isPlaceholder: true,
      normalizedPin: pinCheck.normalized,
      status: 'sandbox_placeholder',
      taxpayerName: null,
      taxpayerType: null,
      obligationStatus: null,
      source: 'local_format',
      environment: cfg.environment,
      checkedAt,
      message: 'Sandbox test KRA PIN accepted for non-fiscal testing only.',
    };
  }

  if (!pinCheck.isValid || !pinCheck.normalized) {
    return {
      success: false,
      validFormat: false,
      isPlaceholder: pinCheck.isPlaceholder,
      normalizedPin: pinCheck.normalized || null,
      status: 'invalid',
      taxpayerName: null,
      taxpayerType: null,
      obligationStatus: null,
      source: 'local_format',
      environment: cfg.environment,
      checkedAt,
      code: pinCheck.isPlaceholder ? 'PLACEHOLDER_TAX_PIN' : 'INVALID_TAX_PIN_FORMAT',
      message: pinCheck.reason || 'Enter a valid Kenyan KRA PIN (e.g. A011001890C).',
    };
  }

  const normalizedPin = pinCheck.normalized;

  if (!cfg.configured) {
    return {
      success: true,
      validFormat: true,
      isPlaceholder: false,
      normalizedPin,
      status: 'unconfigured',
      taxpayerName: null,
      taxpayerType: null,
      obligationStatus: null,
      source: 'local_format',
      environment: cfg.environment,
      checkedAt,
      code: 'GAVACONNECT_NOT_CONFIGURED',
      message:
        'Format valid. Connect KRA GavaConnect credentials on the server to confirm taxpayer registration.',
    };
  }

  const cacheKey = `${cfg.environment}:${normalizedPin}`;
  if (!params.skipCache) {
    const cached = pinResultCache.get(cacheKey);
    if (cached && cached.expiresAtMs > Date.now()) {
      return {
        ...cached.result,
        cached: true,
      };
    }
  }

  try {
    let token = await getGavaConnectAccessToken(false);
    const callPinEndpoint = async (bearer: string) =>
      fetchWithTimeout(`${cfg.host}/checker/v1/pinbypin`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ KRAPIN: normalizedPin }),
      });

    let resp = await callPinEndpoint(token);
    if (resp.status === 401) {
      token = await getGavaConnectAccessToken(true);
      resp = await callPinEndpoint(token);
    }

    const payload: any = await resp.json().catch(() => null);

    if (resp.status === 404) {
      const invalidResult: KraPinCheckResponse = {
        success: false,
        validFormat: true,
        isPlaceholder: false,
        normalizedPin,
        status: 'invalid',
        taxpayerName: null,
        taxpayerType: null,
        obligationStatus: null,
        source: 'gavaconnect',
        environment: cfg.environment,
        checkedAt,
        code: 'KRA_PIN_NOT_FOUND',
        message: 'KRA GavaConnect reported that this PIN was not found.',
      };
      setPinCache(cacheKey, invalidResult, INVALID_CACHE_TTL_MS);
      return invalidResult;
    }

    if (resp.status >= 500 || resp.status === 429 || resp.status === 401 || resp.status === 403) {
      return {
        success: true,
        validFormat: true,
        isPlaceholder: false,
        normalizedPin,
        status: 'unavailable',
        taxpayerName: null,
        taxpayerType: null,
        obligationStatus: null,
        source: 'local_format',
        environment: cfg.environment,
        checkedAt,
        code: 'GAVACONNECT_UNAVAILABLE',
        message:
          'Format valid. KRA GavaConnect is temporarily unavailable — retry verification shortly.',
      };
    }

    const parsed = parseGavaConnectPayload(payload);

    if (parsed.outcome === 'verified') {
      const verifiedResult: KraPinCheckResponse = {
        success: true,
        validFormat: true,
        isPlaceholder: false,
        normalizedPin,
        status: 'verified',
        taxpayerName: parsed.taxpayerName,
        taxpayerType: parsed.taxpayerType,
        obligationStatus: parsed.obligationStatus,
        source: 'gavaconnect',
        environment: cfg.environment,
        verifiedAt: checkedAt,
        checkedAt,
        message: parsed.taxpayerName
          ? `Verified with KRA: ${parsed.taxpayerName}`
          : 'Verified active with KRA GavaConnect.',
      };
      setPinCache(cacheKey, verifiedResult, VERIFIED_CACHE_TTL_MS);
      return verifiedResult;
    }

    if (parsed.outcome === 'invalid') {
      const invalidResult: KraPinCheckResponse = {
        success: false,
        validFormat: true,
        isPlaceholder: false,
        normalizedPin,
        status: 'invalid',
        taxpayerName: parsed.taxpayerName,
        taxpayerType: parsed.taxpayerType,
        obligationStatus: parsed.obligationStatus,
        source: 'gavaconnect',
        environment: cfg.environment,
        checkedAt,
        code: 'KRA_PIN_INVALID',
        message: parsed.rawMessage || 'KRA reported this PIN as invalid or inactive.',
      };
      setPinCache(cacheKey, invalidResult, INVALID_CACHE_TTL_MS);
      return invalidResult;
    }

    return {
      success: true,
      validFormat: true,
      isPlaceholder: false,
      normalizedPin,
      status: 'unavailable',
      taxpayerName: null,
      taxpayerType: null,
      obligationStatus: null,
      source: 'local_format',
      environment: cfg.environment,
      checkedAt,
      code: 'GAVACONNECT_UNAVAILABLE',
      message:
        'Format valid. Could not confirm registration with KRA right now — retry shortly.',
    };
  } catch (err: any) {
    console.warn(
      'GavaConnect KRA PIN check error:',
      redactPiiInText(String(err?.message || err))
    );
    return {
      success: true,
      validFormat: true,
      isPlaceholder: false,
      normalizedPin,
      status: 'unavailable',
      taxpayerName: null,
      taxpayerType: null,
      obligationStatus: null,
      source: 'local_format',
      environment: cfg.environment,
      checkedAt,
      code: 'GAVACONNECT_UNAVAILABLE',
      message:
        'Format valid. KRA GavaConnect timed out or is unreachable — retry verification shortly.',
    };
  }
}

export function getCachedKraPinStatus(pin?: string | null): KraPinCheckResponse | null {
  const normalized = String(pin || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!normalized) return null;
  const cfg = getGavaConnectConfig();
  const entry = pinResultCache.get(`${cfg.environment}:${normalized}`);
  if (!entry || entry.expiresAtMs <= Date.now()) return null;
  return entry.result;
}
