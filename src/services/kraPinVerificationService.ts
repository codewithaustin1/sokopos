import { auth } from '../lib/firebase';
import { resolveApiUrl } from '../lib/apiConfig';
import {
  KraPinVerificationRecord,
  clampKraVerificationRecord,
  normalizeKraPinKey,
} from '../utils/kraPinVerification';

export interface KraPinVerifyApiResponse {
  success: boolean;
  validFormat: boolean;
  isPlaceholder: boolean;
  normalizedPin: string | null;
  status: KraPinVerificationRecord['status'];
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
  gavaConnectConfigured?: boolean;
}

export async function verifyKraPinWithKra(params: {
  taxPin: string;
  businessId?: string;
  subjectType?: 'store' | 'customer' | 'supplier';
  allowPlaceholderInSandbox?: boolean;
  skipCache?: boolean;
}): Promise<{
  response: KraPinVerifyApiResponse;
  record?: KraPinVerificationRecord;
}> {
  const normalizedPin = normalizeKraPinKey(params.taxPin);
  let idToken: string | undefined;
  try {
    if (typeof (auth as any).authStateReady === 'function') {
      await (auth as any).authStateReady().catch(() => undefined);
    }
    if (auth.currentUser) {
      idToken = await auth.currentUser.getIdToken();
    }
  } catch {
    // Proceed — server enforces auth
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  if (params.businessId) headers['x-business-id'] = params.businessId;

  const resp = await fetch(resolveApiUrl('/api/kyc/kra-pin/verify'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      taxPin: normalizedPin,
      businessId: params.businessId,
      subjectType: params.subjectType || 'store',
      allowPlaceholderInSandbox: params.allowPlaceholderInSandbox,
      skipCache: params.skipCache,
    }),
  });

  const data: KraPinVerifyApiResponse = await resp.json().catch(() => ({
    success: false,
    validFormat: false,
    isPlaceholder: false,
    normalizedPin: normalizedPin || null,
    status: 'unavailable',
    taxpayerName: null,
    taxpayerType: null,
    obligationStatus: null,
    source: 'local_format',
    environment: 'sandbox',
    checkedAt: new Date().toISOString(),
    message: 'Unable to reach KRA PIN verification service.',
  }));

  const record =
    data.normalizedPin && data.validFormat
      ? clampKraVerificationRecord({
          pin: data.normalizedPin,
          status: data.status,
          taxpayerName: data.taxpayerName,
          taxpayerType: data.taxpayerType,
          obligationStatus: data.obligationStatus,
          source: data.source,
          environment: data.environment,
          verifiedAt: data.verifiedAt,
          checkedAt: data.checkedAt || new Date().toISOString(),
          message: data.message,
        })
      : undefined;

  return { response: data, record };
}
