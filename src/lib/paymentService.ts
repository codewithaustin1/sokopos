import { resolveApiUrl } from './apiConfig';

export type ClientSubscriptionProvider = 'daraja' | 'intasend';
export type ClientRecordProvider = 'paystack' | 'daraja' | 'intasend';
export type ClientPaymentChannel = 'mpesa_stk' | 'card';
export type ClientPaymentFlowType = 'pos_sale' | 'subscription';

export interface PaymentConfigResponse {
  provider: ClientSubscriptionProvider;
  configured: boolean;
  subscriptionMpesaProvider?: ClientSubscriptionProvider;
  availableSubscriptionProviders?: ClientSubscriptionProvider[];
  darajaConfigured?: boolean;
  darajaEnv?: 'sandbox' | 'production';
  intasendConfigured?: boolean;
  intasendEnv?: 'sandbox' | 'production';
  intasendCheckoutConfigured?: boolean;
  intasendWebhookReady?: boolean;
  intasendWebhookPath?: string;
  intasendChannels?: ClientPaymentChannel[];
  transactionType?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
  callbackReady?: boolean;
  r2VaultConfigured?: boolean;
  firestoreAdminConfigured?: boolean;
  channels: ClientPaymentChannel[];
}

export interface InitiatePaymentRequest {
  flowType: ClientPaymentFlowType;
  channel: ClientPaymentChannel;
  provider?: ClientSubscriptionProvider;
  amountKes: number;
  phone?: string;
  email?: string;
  businessId?: string;
  locationId?: string;
  planId?: string;
  metadata?: Record<string, any>;
}

export interface ExistingPendingIntent {
  reference: string;
  provider: ClientRecordProvider;
  channel: ClientPaymentChannel;
  planId?: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  addOnKey?: 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  purchaseKind?: 'subscription' | 'one_time_license' | 'tier_upgrade' | 'maintenance_renewal' | 'addon';
  amountKes: number;
  phone?: string;
  status: 'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned';
  checkoutRequestId?: string;
  authorizationUrl?: string;
  createdAt?: string;
}

export interface PendingSubscriptionCheckout {
  reference: string;
  businessId: string;
  businessName?: string;
  planId: 'free' | 'starter' | 'business' | 'premium';
  billingCycle: 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  addOnKey?: 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  purchaseKind?: 'subscription' | 'one_time_license' | 'tier_upgrade' | 'maintenance_renewal' | 'addon';
  amountKes: number;
  provider?: ClientRecordProvider;
  channel: ClientPaymentChannel;
  phone?: string;
  payerEmail?: string;
  authorizationUrl?: string;
  initiatedAt: string;
}

export interface SubscriptionPaymentRecord {
  reference: string;
  provider: ClientRecordProvider;
  flowType: ClientPaymentFlowType;
  channel: ClientPaymentChannel;
  amountKes: number;
  status: 'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned';
  businessId: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  addOnKey?: 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  purchaseKind?: 'subscription' | 'one_time_license' | 'tier_upgrade' | 'maintenance_renewal' | 'addon';
  durationDays?: number;
  checkoutRequestId?: string;
  authorizationUrl?: string;
  mpesaReceiptNumber?: string;
  phone?: string;
  customerEmail?: string;
  resolvedBy?: string;
  gatewayResponse?: string;
  paidAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface InitiatePaymentResponse {
  success: boolean;
  code?: string;
  reason?: string;
  expectedAmountKes?: number;
  provider?: ClientSubscriptionProvider;
  mode?: 'redirect' | 'stk_push';
  reference?: string;
  checkoutRequestId?: string;
  merchantRequestId?: string;
  status?: 'pay_offline' | 'pending' | 'success' | 'failed';
  displayText?: string;
  authorizationUrl?: string;
  accessCode?: string;
  existingIntent?: ExistingPendingIntent;
  error?: string;
}

export interface VerifyPaymentResponse {
  verified: boolean;
  code?: string;
  provider?: ClientRecordProvider;
  reference: string;
  status: 'success' | 'pending' | 'failed' | 'abandoned';
  amountKes?: number;
  currency?: string;
  channel?: string;
  billingCycle?: 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  addOnKey?: 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  purchaseKind?: 'subscription' | 'one_time_license' | 'tier_upgrade' | 'maintenance_renewal' | 'addon';
  phone?: string;
  createdAt?: string;
  resolvedBy?: string;
  mpesaReceiptNumber?: string;
  gatewayResponse?: string;
  paidAt?: string;
  flowType?: ClientPaymentFlowType;
  businessId?: string;
  planId?: string;
  activatedSubscription?: Record<string, any>;
  firestoreSynced?: boolean;
  metadata?: Record<string, any>;
  error?: string;
}

export interface AdminPaymentRecord extends SubscriptionPaymentRecord {
  businessName?: string;
  businessCode?: string;
  businessOwnerEmail?: string;
  currentBusinessPlan?: string;
  currentBusinessStatus?: string;
  merchantRequestId?: string;
  ownerEmail?: string;
  resultCode?: number;
  pollAttempts?: number;
  adminNote?: string;
  reconciledByEmail?: string;
}

export interface AdminPaymentSummary {
  total: number;
  pendingCount: number;
  successCount: number;
  failedCount: number;
  darajaCount: number;
  intasendCount?: number;
  paystackCount: number;
  settledSubscriptionKes: number;
}

export interface DarajaPollerStatusResponse {
  running: boolean;
  darajaConfigured: boolean;
  darajaEnv: 'sandbox' | 'production';
  activeTrackedCount: number;
  totalSweeps: number;
  totalResolvedSuccess: number;
  totalResolvedFailed: number;
  lastSweepAt: string | null;
  lastError: string | null;
  trackedReferences?: string[];
}

export interface DarajaPollerSweepResponse {
  success: boolean;
  checked?: number;
  settled?: number;
  failed?: number;
  stillPending?: number;
  status?: DarajaPollerStatusResponse;
  error?: string;
}

export interface AdminReconcilePaymentRequest {
  reference: string;
  targetStatus: 'success' | 'failed' | 'abandoned';
  mpesaReceiptNumber?: string;
  reason: string;
  activateSubscription?: boolean;
}

export interface AdminReconcilePaymentResponse {
  success: boolean;
  firestoreSynced?: boolean;
  record?: AdminPaymentRecord;
  beforeSnapshot?: Record<string, any>;
  afterSnapshot?: Record<string, any>;
  activatedSubscription?: Record<string, any>;
  error?: string;
}

const PENDING_SUB_STORAGE_KEY = 'sokopos_pending_sub_payment';
const PENDING_SUB_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function savePendingSubscriptionCheckout(pending: PendingSubscriptionCheckout): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(pending);
  try {
    localStorage.setItem(PENDING_SUB_STORAGE_KEY, serialized);
  } catch {
    // ignore storage quota errors
  }
  try {
    sessionStorage.setItem(PENDING_SUB_STORAGE_KEY, serialized);
  } catch {
    // ignore sessionStorage errors
  }
}

export function loadPendingSubscriptionCheckout(): PendingSubscriptionCheckout | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      localStorage.getItem(PENDING_SUB_STORAGE_KEY) ||
      sessionStorage.getItem(PENDING_SUB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSubscriptionCheckout;
    if (!parsed || !parsed.reference || !parsed.businessId) return null;
    if (parsed.initiatedAt) {
      const ageMs = Date.now() - new Date(parsed.initiatedAt).getTime();
      if (Number.isFinite(ageMs) && ageMs > PENDING_SUB_MAX_AGE_MS) {
        clearPendingSubscriptionCheckout();
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingSubscriptionCheckout(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PENDING_SUB_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(PENDING_SUB_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function getPaymentGatewayConfig(): Promise<PaymentConfigResponse> {
  try {
    const resp = await fetch(resolveApiUrl('/api/payments/config'));
    if (resp.ok) {
      return await resp.json();
    }
  } catch (err) {
    console.warn('Could not fetch payment gateway config:', err);
  }
  return {
    provider: 'daraja',
    configured: false,
    subscriptionMpesaProvider: 'daraja',
    availableSubscriptionProviders: [],
    darajaConfigured: false,
    intasendConfigured: false,
    channels: ['mpesa_stk'],
  };
}

async function readJsonSafe(resp: Response): Promise<Record<string, any> | null> {
  const raw = await resp.text().catch(() => '');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function initiateServerPayment(
  payload: InitiatePaymentRequest,
  idToken?: string
): Promise<InitiatePaymentResponse> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const resp = await fetch(resolveApiUrl('/api/payments/initiate'), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok) {
      const proxyFallback =
        resp.status === 403
          ? 'Checkout authorization or store sync check was blocked (403). Ensure you are signed in with your verified Business Owner account and retry.'
          : resp.status === 502 || resp.status === 503 || resp.status === 504
          ? 'Payment service is temporarily warming up or unreachable. Please retry in a few seconds.'
          : `Payment initiation failed (${resp.status})`;
      return {
        success: false,
        code: data?.code,
        reason: data?.reason,
        provider: data?.provider,
        expectedAmountKes:
          typeof data?.expectedAmountKes === 'number' ? data.expectedAmountKes : undefined,
        existingIntent: data?.existingIntent,
        error: data?.error || proxyFallback,
      };
    }
    if (!data) {
      return {
        success: false,
        error: 'Received an unexpected empty response from the payment server.',
      };
    }
    return data as InitiatePaymentResponse;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach payment server.',
    };
  }
}

export interface ServerSubscriptionStatusResponse {
  success: boolean;
  verifiedSubscription: {
    businessId: string;
    plan: string;
    status: 'active';
    subscription: Record<string, any>;
    firestoreSynced?: boolean;
    updatedAt: string;
  } | null;
  firestoreAdminConfigured?: boolean;
  error?: string;
}

export async function fetchServerSubscriptionStatus(
  businessId: string,
  idToken?: string
): Promise<ServerSubscriptionStatusResponse> {
  try {
    const headers: Record<string, string> = {};
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const resp = await fetch(
      resolveApiUrl(`/api/payments/subscription-status/${encodeURIComponent(businessId)}`),
      { headers }
    );
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        verifiedSubscription: null,
        error: data?.error || `Failed to load subscription status (${resp.status})`,
      };
    }
    return data as ServerSubscriptionStatusResponse;
  } catch (err: any) {
    return {
      success: false,
      verifiedSubscription: null,
      error: err?.message || 'Unable to reach subscription status endpoint.',
    };
  }
}

export async function fetchBusinessPaymentHistory(
  businessId: string,
  idToken?: string
): Promise<{
  success: boolean;
  records: SubscriptionPaymentRecord[];
  error?: string;
}> {
  try {
    const headers: Record<string, string> = {};
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const resp = await fetch(
      resolveApiUrl(`/api/payments/history/${encodeURIComponent(businessId)}?flow=subscription`),
      { headers }
    );
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        records: [],
        error: data?.error || `Failed to load billing history (${resp.status})`,
      };
    }
    return {
      success: true,
      records: Array.isArray(data.records) ? (data.records as SubscriptionPaymentRecord[]) : [],
    };
  } catch (err: any) {
    return {
      success: false,
      records: [],
      error: err?.message || 'Unable to reach billing history endpoint.',
    };
  }
}

export async function verifyServerPayment(
  reference: string,
  idToken?: string
): Promise<VerifyPaymentResponse> {
  try {
    const headers: Record<string, string> = {};
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    const resp = await fetch(resolveApiUrl(`/api/payments/verify/${encodeURIComponent(reference)}`), {
      headers,
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok && !data?.status) {
      return {
        verified: false,
        code: data?.code,
        reference,
        status: 'failed',
        error:
          data?.error ||
          (resp.status === 403
            ? 'Verification authorization failed (403). Please ensure you are signed in as the store owner.'
            : `Verification failed (${resp.status})`),
      };
    }
    if (!data) {
      return {
        verified: false,
        reference,
        status: 'pending',
        error: 'Temporary empty response while checking payment status.',
      };
    }
    return data as VerifyPaymentResponse;
  } catch (err: any) {
    return {
      verified: false,
      reference,
      status: 'pending',
      error: err?.message || 'Network error verifying payment.',
    };
  }
}

export interface KenyanMpesaValidationResult {
  valid: boolean;
  msisdn: string;
  formattedDisplay: string;
  error?: string;
}

/**
 * Validates Kenyan M-Pesa phone formats (`07XXXXXXXX`, `01XXXXXXXX`,
 * `2547XXXXXXXX`, `+2547XXXXXXXX`, `2541XXXXXXXX`, `+2541XXXXXXXX`)
 * and normalizes to the 12-digit Daraja MSISDN (`254XXXXXXXXX`).
 */
export function validateKenyanMpesaPhone(rawPhone: string): KenyanMpesaValidationResult {
  const compact = String(rawPhone || '').trim().replace(/[\s\-()]/g, '');
  if (!compact) {
    return {
      valid: false,
      msisdn: '',
      formattedDisplay: '',
      error: 'Please enter a Kenyan M-Pesa phone number (e.g. 07XXXXXXXX or +2547XXXXXXXX).',
    };
  }

  const localMatch = /^0((?:7|1)\d{8})$/.exec(compact);
  const intlMatch = /^\+?254((?:7|1)\d{8})$/.exec(compact);
  const nineDigits = localMatch?.[1] || intlMatch?.[1];

  if (!nineDigits) {
    return {
      valid: false,
      msisdn: '',
      formattedDisplay: '',
      error: 'Enter a valid Kenyan M-Pesa number (07XXXXXXXX, 01XXXXXXXX, or +2547XXXXXXXX).',
    };
  }

  const msisdn = `254${nineDigits}`;
  const formattedDisplay = `+254 ${nineDigits.slice(0, 3)} ${nineDigits.slice(3, 6)} ${nineDigits.slice(6, 9)}`;

  return {
    valid: true,
    msisdn,
    formattedDisplay,
  };
}

export interface PollPaymentOptions {
  getIdToken?: () => Promise<string | undefined>;
  intervalMs?: number;
  maxAttempts?: number;
  signal?: AbortSignal;
  onUpdate?: (res: VerifyPaymentResponse, attempt: number) => void;
}

/**
 * Periodically polls `/api/payments/verify/:reference` (which triggers Daraja STK Query)
 * until a terminal `'success'`, `'failed'`, or `'abandoned'`
 * status is reached, or polling is aborted / hits `maxAttempts`.
 */
export async function pollSubscriptionPaymentStatus(
  reference: string,
  options: PollPaymentOptions = {}
): Promise<VerifyPaymentResponse> {
  const {
    getIdToken,
    intervalMs = 3000,
    maxAttempts = 60,
    signal,
    onUpdate,
  } = options;

  let lastResult: VerifyPaymentResponse = {
    verified: false,
    reference,
    status: 'pending',
    gatewayResponse: 'Awaiting M-Pesa PIN confirmation.',
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      return lastResult;
    }

    const waitMs = attempt > 10 ? Math.max(intervalMs, 5000) : intervalMs;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, waitMs);
      if (signal) {
        const onAbort = () => {
          clearTimeout(timer);
          resolve();
        };
        if (signal.aborted) {
          clearTimeout(timer);
          resolve();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });

    if (signal?.aborted) {
      return lastResult;
    }

    const idToken = getIdToken ? await getIdToken().catch(() => undefined) : undefined;
    if (signal?.aborted) {
      return lastResult;
    }

    const res = await verifyServerPayment(reference, idToken);
    lastResult = res;
    onUpdate?.(res, attempt);

    if (
      (res.verified && res.status === 'success') ||
      res.status === 'failed' ||
      res.status === 'abandoned'
    ) {
      return res;
    }
  }

  return lastResult;
}

export async function fetchDarajaPollerStatus(idToken: string): Promise<{
  success: boolean;
  status?: DarajaPollerStatusResponse;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/payments/daraja/poller-status'), {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data) {
      return {
        success: false,
        error: data?.error || `Failed to load Daraja poller status (${resp.status})`,
      };
    }
    return {
      success: true,
      status: data as DarajaPollerStatusResponse,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach Daraja poller status endpoint.',
    };
  }
}

export async function triggerDarajaPollerSweep(idToken: string): Promise<DarajaPollerSweepResponse> {
  try {
    const resp = await fetch(resolveApiUrl('/api/payments/daraja/poller-sweep'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Daraja poller sweep failed (${resp.status})`,
      };
    }
    return data as DarajaPollerSweepResponse;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to trigger Daraja poller sweep.',
    };
  }
}

export async function fetchAdminPaymentRecords(
  idToken: string,
  limit = 250
): Promise<{
  success: boolean;
  records: AdminPaymentRecord[];
  summary?: AdminPaymentSummary;
  error?: string;
}> {
  try {
    const resp = await fetch(
      resolveApiUrl(`/api/payments/admin/records?limit=${encodeURIComponent(String(limit))}`),
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      }
    );
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        records: [],
        error: data?.error || `Failed to load payment records (${resp.status})`,
      };
    }
    return {
      success: true,
      records: Array.isArray(data.records) ? (data.records as AdminPaymentRecord[]) : [],
      summary: data.summary as AdminPaymentSummary | undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      records: [],
      error: err?.message || 'Unable to reach payment reconciliation ledger.',
    };
  }
}

export async function reconcileAdminPayment(
  payload: AdminReconcilePaymentRequest,
  idToken: string
): Promise<AdminReconcilePaymentResponse> {
  try {
    const resp = await fetch(resolveApiUrl('/api/payments/admin/reconcile'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Manual reconciliation failed (${resp.status})`,
      };
    }
    return data as AdminReconcilePaymentResponse;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach payment reconciliation server.',
    };
  }
}

export interface MerchantDarajaConfigFetchResponse {
  success: boolean;
  businessId?: string;
  defaultConfig?: import('../types').DarajaMerchantConfig | null;
  branchOverrides?: Record<string, import('../types').DarajaMerchantConfig>;
  c2bUrls?: {
    default: { validationUrl: string; confirmationUrl: string };
    branches: Record<string, { validationUrl: string; confirmationUrl: string }>;
  };
  r2VaultConfigured?: boolean;
  error?: string;
}

export interface MerchantDarajaTestRequest {
  businessId: string;
  locationId?: string;
  environment: import('../types').DarajaEnvironment;
  transactionType: import('../types').DarajaTransactionType;
  shortCode: string;
  partyB?: string;
  consumerKey?: string;
  consumerSecret?: string;
  passkey?: string;
}

export interface MerchantDarajaSaveRequest extends MerchantDarajaTestRequest {
  action?: 'save' | 'disconnect' | 'remove_override' | 'toggle_override';
  accountReferencePrefix?: string;
  overrideEnabled?: boolean;
}

export interface MerchantIntaSendConfigFetchResponse {
  success: boolean;
  businessId?: string;
  defaultConfig?: import('../types').IntaSendMerchantConfig | null;
  branchOverrides?: Record<string, import('../types').IntaSendMerchantConfig>;
  posStkSettings?: import('../types').PosStkRoutingSettings | null;
  branchRoutingOverrides?: Record<string, import('../types').PosStkRoutingSettings>;
  webhookUrls?: {
    default: string;
    branches: Record<string, string>;
  };
  r2VaultConfigured?: boolean;
  error?: string;
}

export interface MerchantIntaSendTestRequest {
  businessId: string;
  locationId?: string;
  secretKey?: string;
  publicKey?: string;
  webhookChallenge?: string;
}

export interface MerchantIntaSendSaveRequest extends MerchantIntaSendTestRequest {
  action?: 'save' | 'disconnect' | 'remove_override' | 'toggle_override';
  overrideEnabled?: boolean;
}

export interface PosStkRoutingSaveRequest {
  businessId: string;
  locationId?: string;
  defaultProvider: import('../types').PosStkProvider;
  allowCashierSwitch: boolean;
  clearBranchRouting?: boolean;
}

export async function fetchMerchantIntaSendConfig(
  businessId: string,
  idToken: string,
  locationIds?: string[]
): Promise<MerchantIntaSendConfigFetchResponse> {
  try {
    const qs = new URLSearchParams({ businessId });
    if (locationIds && locationIds.length > 0) {
      qs.set('locationIds', locationIds.join(','));
    }
    const resp = await fetch(resolveApiUrl(`/api/merchants/intasend/config?${qs.toString()}`), {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Failed to load store IntaSend config (${resp.status})`,
      };
    }
    return data as MerchantIntaSendConfigFetchResponse;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach IntaSend settings server.',
    };
  }
}

export async function testMerchantIntaSendConnection(
  payload: MerchantIntaSendTestRequest,
  idToken: string
): Promise<{
  success: boolean;
  environment?: 'sandbox' | 'production';
  walletCount?: number;
  message?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/intasend/test'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        environment: data?.environment,
        error: data?.error || `IntaSend connection test failed (${resp.status})`,
      };
    }
    return data as {
      success: boolean;
      environment?: 'sandbox' | 'production';
      walletCount?: number;
      message?: string;
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach IntaSend connection test endpoint.',
    };
  }
}

export async function saveMerchantIntaSendConfig(
  payload: MerchantIntaSendSaveRequest,
  idToken: string
): Promise<{
  success: boolean;
  code?: string;
  disconnected?: boolean;
  persistedToFirestore?: boolean;
  storageBackend?: 'r2_and_firestore' | 'firestore_only';
  environment?: 'sandbox' | 'production';
  walletCount?: number;
  intasendConfig?: import('../types').IntaSendMerchantConfig | null;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/intasend/config'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        error:
          data?.error ||
          (resp.status === 401 || resp.status === 403
            ? 'Authorization failed. Sign in as the verified Business Owner and try again.'
            : `Could not save IntaSend configuration (${resp.status})`),
      };
    }
    return {
      success: true,
      code: data.code,
      disconnected: data.disconnected,
      persistedToFirestore: data.persistedToFirestore,
      storageBackend: data.storageBackend,
      environment: data.environment,
      walletCount: data.walletCount,
      intasendConfig: data.intasendConfig,
      error: data.error,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach IntaSend settings server.',
    };
  }
}

export async function saveMerchantPosStkRouting(
  payload: PosStkRoutingSaveRequest,
  idToken: string
): Promise<{
  success: boolean;
  persistedToFirestore?: boolean;
  posStkSettings?: import('../types').PosStkRoutingSettings | null;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/pos-stk-routing'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Failed to save prompt routing settings (${resp.status})`,
      };
    }
    return {
      success: true,
      persistedToFirestore: data.persistedToFirestore,
      posStkSettings: data.posStkSettings,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach prompt routing settings endpoint.',
    };
  }
}

export async function fetchMerchantDarajaConfig(
  businessId: string,
  idToken: string,
  locationIds?: string[]
): Promise<MerchantDarajaConfigFetchResponse> {
  try {
    const qs = new URLSearchParams({ businessId });
    if (locationIds && locationIds.length > 0) {
      qs.set('locationIds', locationIds.join(','));
    }
    const resp = await fetch(resolveApiUrl(`/api/merchants/daraja/config?${qs.toString()}`), {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Failed to load store M-Pesa Daraja config (${resp.status})`,
      };
    }
    return data as MerchantDarajaConfigFetchResponse;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach M-Pesa Daraja settings server.',
    };
  }
}

export async function testMerchantDarajaConnection(
  payload: MerchantDarajaTestRequest,
  idToken: string
): Promise<{
  success: boolean;
  environment?: 'sandbox' | 'production';
  expiresInSec?: number;
  message?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/daraja/test'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        environment: data?.environment,
        error: data?.error || `Daraja connection test failed (${resp.status})`,
      };
    }
    return data as {
      success: boolean;
      environment?: 'sandbox' | 'production';
      expiresInSec?: number;
      message?: string;
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach Daraja connection test endpoint.',
    };
  }
}

export async function saveMerchantDarajaConfig(
  payload: MerchantDarajaSaveRequest,
  idToken: string
): Promise<{
  success: boolean;
  code?: string;
  disconnected?: boolean;
  persistedToFirestore?: boolean;
  storageBackend?: 'r2_and_local' | 'local_only';
  expiresInSec?: number;
  darajaConfig?: import('../types').DarajaMerchantConfig | null;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/daraja/config'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        code: data?.code,
        error:
          data?.error ||
          (resp.status === 401 || resp.status === 403
            ? 'Authorization failed. Sign in as the verified Business Owner and try again.'
            : `Could not save Daraja configuration (${resp.status})`),
      };
    }
    return {
      success: true,
      code: data.code,
      disconnected: data.disconnected,
      persistedToFirestore: data.persistedToFirestore,
      storageBackend: data.storageBackend,
      expiresInSec: data.expiresInSec,
      darajaConfig: data.darajaConfig,
      error: data.error,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach Daraja settings server.',
    };
  }
}

// ---------------------------------------------------------------------------
// Daraja C2B v2 Live Counter Client APIs & Authenticated SSE Stream
// ---------------------------------------------------------------------------
export type C2BStreamConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline';

export async function registerMerchantDarajaC2BUrls(
  payload: {
    businessId: string;
    locationId?: string;
    responseType?: import('../types').DarajaC2BResponseType;
  },
  idToken: string
): Promise<{
  success: boolean;
  validationUrl?: string;
  confirmationUrl?: string;
  responseDescription?: string;
  darajaConfig?: import('../types').DarajaMerchantConfig | null;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/daraja/c2b/register'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        validationUrl: data?.validationUrl,
        confirmationUrl: data?.confirmationUrl,
        error: data?.error || `C2B URL registration failed (${resp.status})`,
      };
    }
    return data as {
      success: boolean;
      validationUrl?: string;
      confirmationUrl?: string;
      responseDescription?: string;
      darajaConfig?: import('../types').DarajaMerchantConfig | null;
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to reach C2B URL registration endpoint.',
    };
  }
}

export async function simulateMerchantDarajaC2B(
  payload: {
    businessId: string;
    locationId?: string;
    amountKes: number;
    msisdn?: string;
    billRefNumber?: string;
    customerName?: string;
    commandId?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
    mode?: 'direct_webhook' | 'safaricom_sandbox';
  },
  idToken: string
): Promise<{
  success: boolean;
  mode?: 'direct_webhook' | 'safaricom_sandbox';
  receipt?: import('../types').DarajaC2BReceipt;
  responseDescription?: string;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/daraja/c2b/simulate'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Sandbox C2B simulation failed (${resp.status})`,
      };
    }
    return data as {
      success: boolean;
      mode?: 'direct_webhook' | 'safaricom_sandbox';
      receipt?: import('../types').DarajaC2BReceipt;
      responseDescription?: string;
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to trigger C2B simulation.',
    };
  }
}

export async function fetchDarajaC2BInbox(
  businessId: string,
  token: string,
  locationId?: string
): Promise<{
  success: boolean;
  receipts: import('../types').DarajaC2BReceipt[];
  error?: string;
}> {
  try {
    const qs = new URLSearchParams({ businessId });
    if (locationId) qs.set('locationId', locationId);
    const resp = await fetch(resolveApiUrl(`/api/merchants/daraja/c2b/inbox?${qs.toString()}`), {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    const data = await readJsonSafe(resp);
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        receipts: [],
        error: data?.error || `Failed to load C2B inbox (${resp.status})`,
      };
    }
    return {
      success: true,
      receipts: Array.isArray(data.receipts) ? data.receipts : [],
    };
  } catch (err: any) {
    return {
      success: false,
      receipts: [],
      error: err?.message || 'Unable to load C2B inbox.',
    };
  }
}

export interface TenantDirtySseEvent {
  businessId: string;
  dirtyVersion: number;
  lastChangeAt?: string;
  scopes?: string[];
  reason?: string;
}

export function subscribeToDarajaC2BStream(params: {
  businessId: string;
  locationId?: string;
  includeC2B?: boolean;
  getToken: () => Promise<string | null>;
  onSnapshot: (receipts: import('../types').DarajaC2BReceipt[]) => void;
  onSnapshotMeta?: (meta: { dirtyVersion?: number; lastChangeAt?: string }) => void;
  onTenantDirty?: (event: TenantDirtySseEvent) => void;
  onEvent: (
    event: 'c2b_received' | 'c2b_claimed' | 'c2b_released',
    receipt: import('../types').DarajaC2BReceipt
  ) => void;
  onStatusChange?: (status: C2BStreamConnectionStatus) => void;
  onFatalFallback?: (reason: 'auth' | 'unsupported') => void;
}): () => void {
  let disposed = false;
  let activeAbort: AbortController | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let retryDelayMs = 1500;

  const scheduleReconnect = () => {
    if (disposed) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    const delay = retryDelayMs;
    retryDelayMs = Math.min(30_000, Math.round(retryDelayMs * 1.8));
    reconnectTimer = setTimeout(() => {
      void connect();
    }, delay);
  };

  const connect = async () => {
    if (disposed) return;
    params.onStatusChange?.('connecting');
    const token = await params.getToken().catch(() => null);
    if (disposed) return;
    if (!token) {
      params.onStatusChange?.('offline');
      params.onFatalFallback?.('auth');
      return;
    }

    const qs = new URLSearchParams({ businessId: params.businessId });
    if (params.locationId) qs.set('locationId', params.locationId);
    if (params.includeC2B === false) qs.set('includeC2B', '0');

    const controller = new AbortController();
    activeAbort = controller;

    try {
      const resp = await fetch(
        resolveApiUrl(`/api/merchants/daraja/c2b/stream?${qs.toString()}`),
        {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        }
      );

      if (disposed) return;
      if (resp.status === 401 || resp.status === 403) {
        params.onStatusChange?.('offline');
        params.onFatalFallback?.('auth');
        return;
      }
      if (!resp.ok || !resp.body || typeof resp.body.getReader !== 'function') {
        if (resp.ok && (!resp.body || typeof resp.body.getReader !== 'function')) {
          params.onFatalFallback?.('unsupported');
          return;
        }
        params.onStatusChange?.('reconnecting');
        scheduleReconnect();
        return;
      }

      retryDelayMs = 1500;
      params.onStatusChange?.('connected');

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      const processBlock = (rawBlock: string) => {
        const lines = rawBlock.split(/\r?\n/);
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (!line || line.startsWith(':')) continue;
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length === 0) return;
        try {
          const parsed = JSON.parse(dataLines.join('\n'));
          if (eventName === 'snapshot') {
            if (Array.isArray(parsed?.receipts)) {
              params.onSnapshot(parsed.receipts);
            }
            if (typeof parsed?.dirtyVersion === 'number' && parsed.dirtyVersion > 0) {
              params.onSnapshotMeta?.({
                dirtyVersion: parsed.dirtyVersion,
                lastChangeAt: typeof parsed.lastChangeAt === 'string' ? parsed.lastChangeAt : undefined,
              });
            }
          } else if (eventName === 'tenant_dirty' && typeof parsed?.dirtyVersion === 'number') {
            params.onTenantDirty?.({
              businessId: String(parsed.businessId || params.businessId),
              dirtyVersion: parsed.dirtyVersion,
              lastChangeAt: typeof parsed.lastChangeAt === 'string' ? parsed.lastChangeAt : undefined,
              scopes: Array.isArray(parsed.scopes) ? parsed.scopes : undefined,
              reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
            });
          } else if (
            (eventName === 'c2b_received' ||
              eventName === 'c2b_claimed' ||
              eventName === 'c2b_released') &&
            parsed?.receipt
          ) {
            params.onEvent(eventName, parsed.receipt);
          }
        } catch {
          // ignore malformed SSE frame
        }
      };

      while (!disposed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        buffer += decoder.decode(value, { stream: true });
        let sepIdx = buffer.indexOf('\n\n');
        let sepLen = 2;
        const crlfIdx = buffer.indexOf('\r\n\r\n');
        if (crlfIdx !== -1 && (sepIdx === -1 || crlfIdx < sepIdx)) {
          sepIdx = crlfIdx;
          sepLen = 4;
        }
        while (sepIdx !== -1) {
          const block = buffer.slice(0, sepIdx);
          buffer = buffer.slice(sepIdx + sepLen);
          processBlock(block);
          sepIdx = buffer.indexOf('\n\n');
          sepLen = 2;
          const nextCrlf = buffer.indexOf('\r\n\r\n');
          if (nextCrlf !== -1 && (sepIdx === -1 || nextCrlf < sepIdx)) {
            sepIdx = nextCrlf;
            sepLen = 4;
          }
        }
      }

      if (!disposed) {
        params.onStatusChange?.('reconnecting');
        scheduleReconnect();
      }
    } catch {
      if (!disposed && !controller.signal.aborted) {
        params.onStatusChange?.('reconnecting');
        scheduleReconnect();
      }
    }
  };

  void connect();

  return () => {
    disposed = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
  };
}

export async function claimDarajaC2BReceipt(
  payload: {
    businessId: string;
    transId: string;
    cashierId: string;
    cashierName: string;
    terminalName: string;
    locationId?: string;
  },
  token: string
): Promise<{
  success: boolean;
  conflict?: boolean;
  receipt?: import('../types').DarajaC2BReceipt;
  error?: string;
}> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/daraja/c2b/claim'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe(resp);
    if (resp.status === 409) {
      return {
        success: false,
        conflict: true,
        receipt: data?.receipt,
        error: data?.error || 'This M-Pesa payment was just claimed by another counter.',
      };
    }
    if (!resp.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || `Could not lock C2B receipt (${resp.status})`,
      };
    }
    return {
      success: true,
      receipt: data.receipt,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to lock C2B receipt on server.',
    };
  }
}

export async function attachSaleToDarajaC2BReceipt(
  payload: {
    businessId: string;
    transId: string;
    transactionId: string;
    receiptNumber: string;
  },
  token: string
): Promise<boolean> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/daraja/c2b/attach-sale'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function releaseDarajaC2BReceipt(
  payload: {
    businessId: string;
    transId: string;
    cashierId?: string;
  },
  token: string
): Promise<boolean> {
  try {
    const resp = await fetch(resolveApiUrl('/api/merchants/daraja/c2b/release'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export interface SubscribeDarajaC2BStreamOptions {
  businessId: string;
  locationId?: string;
  getToken: () => Promise<string | null>;
  onSnapshot: (receipts: import('../types').DarajaC2BReceipt[]) => void;
  onEvent: (
    eventType: 'c2b_received' | 'c2b_claimed' | 'c2b_released',
    receipt: import('../types').DarajaC2BReceipt
  ) => void;
  onStatusChange?: (status: C2BStreamConnectionStatus) => void;
  signal: AbortSignal;
}

/**
 * Streams live Daraja C2B v2 events over authenticated fetch() SSE so Bearer
 * tokens are never placed in URL query strings.
 */
export async function subscribeDarajaC2BStream(
  options: SubscribeDarajaC2BStreamOptions
): Promise<void> {
  const { businessId, locationId, getToken, onSnapshot, onEvent, onStatusChange, signal } = options;
  let retryDelayMs = 1500;

  while (!signal.aborted) {
    onStatusChange?.(retryDelayMs > 1500 ? 'reconnecting' : 'connecting');
    try {
      const token = await getToken();
      if (signal.aborted) return;
      if (!token) {
        onStatusChange?.('offline');
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 4000);
          signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
        });
        continue;
      }

      const qs = new URLSearchParams({ businessId });
      if (locationId) qs.set('locationId', locationId);

      const resp = await fetch(resolveApiUrl(`/api/merchants/daraja/c2b/stream?${qs.toString()}`), {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        signal,
      });

      if (!resp.ok || !resp.body) {
        onStatusChange?.(resp.status === 401 || resp.status === 403 ? 'offline' : 'reconnecting');
        throw new Error(`SSE HTTP ${resp.status}`);
      }

      retryDelayMs = 1500;
      onStatusChange?.('connected');

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';
      let currentDataLines: string[] = [];

      const flushFrame = () => {
        if (currentDataLines.length === 0) {
          currentEvent = 'message';
          return;
        }
        const rawJson = currentDataLines.join('\n');
        currentDataLines = [];
        const evtName = currentEvent;
        currentEvent = 'message';
        try {
          const parsed = JSON.parse(rawJson);
          if (evtName === 'snapshot' && Array.isArray(parsed?.receipts)) {
            onSnapshot(parsed.receipts);
          } else if (
            (evtName === 'c2b_received' || evtName === 'c2b_claimed' || evtName === 'c2b_released') &&
            parsed?.receipt
          ) {
            onEvent(evtName, parsed.receipt);
          }
        } catch {
          // Ignore malformed event chunk
        }
      };

      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).replace(/\r$/, '');
          buffer = buffer.slice(newlineIdx + 1);

          if (line === '') {
            flushFrame();
          } else if (line.startsWith(':')) {
            // heartbeat comment
          } else if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim() || 'message';
          } else if (line.startsWith('data:')) {
            currentDataLines.push(line.slice(5).trimStart());
          }

          newlineIdx = buffer.indexOf('\n');
        }
      }
    } catch {
      if (signal.aborted) return;
      onStatusChange?.('reconnecting');
    }

    if (signal.aborted) return;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, retryDelayMs);
      signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
    });
    retryDelayMs = Math.min(retryDelayMs * 2, 15_000);
  }

  onStatusChange?.('idle');
}



