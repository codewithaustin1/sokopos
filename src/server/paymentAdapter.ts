import crypto from 'crypto';

export type PaymentProviderName = 'daraja';
export type PaymentRecordProvider = 'daraja' | 'paystack';
export type PaymentChannel = 'mpesa_stk';
export type PaymentRecordChannel = 'mpesa_stk' | 'card';
export type PaymentFlowType = 'pos_sale' | 'subscription';

export interface MpesaStkInitParams {
  amountKes: number;
  phone: string;
  email: string;
  reference: string;
  callbackUrl?: string;
  accountReference?: string;
  transactionDesc?: string;
  metadata?: Record<string, any>;
}

export interface MpesaStkInitResult {
  success: boolean;
  provider: PaymentProviderName;
  reference: string;
  checkoutRequestId?: string;
  merchantRequestId?: string;
  customerMessage?: string;
  status: 'pay_offline' | 'pending' | 'success' | 'failed';
  displayText: string;
  error?: string;
}

export interface PaymentVerificationResult {
  verified: boolean;
  provider: PaymentRecordProvider;
  reference: string;
  status: 'success' | 'pending' | 'failed' | 'abandoned';
  amountKes?: number;
  channel?: string;
  mpesaReceiptNumber?: string;
  gatewayResponse?: string;
  paidAt?: string;
  metadata?: Record<string, any>;
  error?: string;
}

export interface PaymentProviderAdapter {
  readonly providerName: PaymentProviderName;
  isConfigured(): boolean;
  initiateMpesaStk(params: MpesaStkInitParams): Promise<MpesaStkInitResult>;
  verifyTransaction(reference: string): Promise<PaymentVerificationResult>;
  verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean;
}

export function normalizeKenyanPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length >= 12) {
    return `+${digits.slice(0, 12)}`;
  }
  if (digits.startsWith('0') && digits.length >= 10) {
    return `+254${digits.slice(1, 10)}`;
  }
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length >= 9) {
    return `+254${digits.slice(0, 9)}`;
  }
  return phone.startsWith('+') ? phone : `+${digits}`;
}




export function normalizeDarajaMsisdn(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length >= 12) {
    return digits.slice(0, 12);
  }
  if (digits.startsWith('0') && digits.length >= 10) {
    return `254${digits.slice(1, 10)}`;
  }
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length >= 9) {
    return `254${digits.slice(0, 9)}`;
  }
  return digits;
}

export function formatDarajaTimestamp(date = new Date()): string {
  // Format YYYYMMDDHHmmss strictly in East Africa Time (UTC+3)
  const eatMs = date.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    String(eat.getUTCFullYear()) +
    pad(eat.getUTCMonth() + 1) +
    pad(eat.getUTCDate()) +
    pad(eat.getUTCHours()) +
    pad(eat.getUTCMinutes()) +
    pad(eat.getUTCSeconds())
  );
}

export interface DarajaCallbackParsed {
  merchantRequestId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  amountKes?: number;
  mpesaReceiptNumber?: string;
  transactionDate?: string;
  phoneNumber?: string;
}

export function parseDarajaStkCallback(body: any): DarajaCallbackParsed | null {
  const cb = body?.Body?.stkCallback;
  if (!cb || !cb.CheckoutRequestID) return null;

  const resultCode = Number(cb.ResultCode);
  const resultDesc = String(cb.ResultDesc || '').trim();
  const parsed: DarajaCallbackParsed = {
    merchantRequestId: String(cb.MerchantRequestID || ''),
    checkoutRequestId: String(cb.CheckoutRequestID || ''),
    resultCode: Number.isFinite(resultCode) ? resultCode : -1,
    resultDesc: resultDesc || 'Daraja STK callback received',
  };

  const items = Array.isArray(cb.CallbackMetadata?.Item) ? cb.CallbackMetadata.Item : [];
  for (const item of items) {
    if (!item || !item.Name) continue;
    if (item.Name === 'Amount' && item.Value !== undefined) {
      const amt = Number(item.Value);
      if (Number.isFinite(amt)) parsed.amountKes = amt;
    } else if (item.Name === 'MpesaReceiptNumber' && item.Value !== undefined) {
      parsed.mpesaReceiptNumber = String(item.Value).trim();
    } else if (item.Name === 'TransactionDate' && item.Value !== undefined) {
      parsed.transactionDate = String(item.Value).trim();
    } else if (item.Name === 'PhoneNumber' && item.Value !== undefined) {
      parsed.phoneNumber = String(item.Value).trim();
    }
  }

  return parsed;
}

export interface DarajaCredentialsConfig {
  environment: 'sandbox' | 'production';
  transactionType: 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline';
  shortCode: string;
  partyB?: string;
  passkey: string;
  consumerKey: string;
  consumerSecret: string;
  accountReferencePrefix?: string;
}

export function cleanDarajaEnvValue(raw?: string | null): string {
  const trimmed = String(raw || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
  if (!trimmed || /^MY_/i.test(trimmed)) return '';
  return trimmed;
}

export class DarajaAdapter implements PaymentProviderAdapter {
  readonly providerName: PaymentProviderName = 'daraja';
  private static readonly tokenCache = new Map<string, { token: string; expiresAt: number }>();
  private static readonly stkQueryCache = new Map<
    string,
    { result: PaymentVerificationResult; fetchedAt: number }
  >();
  private static readonly stkQueryInFlight = new Map<string, Promise<PaymentVerificationResult>>();
  private readonly credentialsOverride?: DarajaCredentialsConfig;

  constructor(credentialsOverride?: DarajaCredentialsConfig) {
    this.credentialsOverride = credentialsOverride;
  }

  getEnvironment(): 'sandbox' | 'production' {
    if (this.credentialsOverride) {
      return this.credentialsOverride.environment === 'production' ? 'production' : 'sandbox';
    }
    const raw = cleanDarajaEnvValue(process.env.DARAJA_ENV || 'sandbox').toLowerCase();
    return raw === 'production' || raw === 'live' ? 'production' : 'sandbox';
  }

  private getBaseUrl(): string {
    return this.getEnvironment() === 'production'
      ? 'https://api.safaricom.co.ke'
      : 'https://sandbox.safaricom.co.ke';
  }

  private getCredentials(): DarajaCredentialsConfig {
    if (this.credentialsOverride) {
      const shortCode = cleanDarajaEnvValue(this.credentialsOverride.shortCode);
      const txType =
        cleanDarajaEnvValue(this.credentialsOverride.transactionType).toLowerCase() ===
        'customerbuygoodsonline'
          ? 'CustomerBuyGoodsOnline'
          : 'CustomerPayBillOnline';
      const partyB = cleanDarajaEnvValue(this.credentialsOverride.partyB) || shortCode;
      return {
        environment: this.credentialsOverride.environment === 'production' ? 'production' : 'sandbox',
        transactionType: txType,
        shortCode,
        partyB,
        passkey: cleanDarajaEnvValue(this.credentialsOverride.passkey),
        consumerKey: cleanDarajaEnvValue(this.credentialsOverride.consumerKey),
        consumerSecret: cleanDarajaEnvValue(this.credentialsOverride.consumerSecret),
        accountReferencePrefix: this.credentialsOverride.accountReferencePrefix
          ? cleanDarajaEnvValue(this.credentialsOverride.accountReferencePrefix)
          : undefined,
      };
    }

    const shortCode = cleanDarajaEnvValue(process.env.DARAJA_SHORTCODE);
    const rawTxType = cleanDarajaEnvValue(process.env.DARAJA_TRANSACTION_TYPE).toLowerCase();
    return {
      environment: this.getEnvironment(),
      consumerKey: cleanDarajaEnvValue(process.env.DARAJA_CONSUMER_KEY),
      consumerSecret: cleanDarajaEnvValue(process.env.DARAJA_CONSUMER_SECRET),
      shortCode,
      partyB: cleanDarajaEnvValue(process.env.DARAJA_PARTY_B) || shortCode,
      passkey: cleanDarajaEnvValue(process.env.DARAJA_PASSKEY),
      transactionType:
        rawTxType === 'customerbuygoodsonline'
          ? 'CustomerBuyGoodsOnline'
          : 'CustomerPayBillOnline',
    };
  }

  private getTokenCacheKey(creds: DarajaCredentialsConfig): string {
    const keyHash = crypto
      .createHash('sha256')
      .update(creds.consumerKey || '')
      .digest('hex')
      .slice(0, 12);
    return `${creds.environment}:${creds.shortCode}:${keyHash}`;
  }

  isConfigured(): boolean {
    const { consumerKey, consumerSecret, shortCode, passkey } = this.getCredentials();
    return Boolean(consumerKey && consumerSecret && shortCode && passkey);
  }

  getTransactionType(): 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline' {
    return this.getCredentials().transactionType;
  }

  private async fetchOAuthToken(forceRefresh = false): Promise<{ token: string; expiresInSec: number }> {
    const creds = this.getCredentials();
    const { consumerKey, consumerSecret } = creds;
    if (!consumerKey || !consumerSecret) {
      throw new Error('Daraja Consumer Key and Consumer Secret are required.');
    }

    const cacheKey = this.getTokenCacheKey(creds);
    const cached = DarajaAdapter.tokenCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() < cached.expiresAt - 60_000) {
      return {
        token: cached.token,
        expiresInSec: Math.max(60, Math.round((cached.expiresAt - Date.now()) / 1000)),
      };
    }

    const authBasic = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let resp: Response;
    try {
      resp = await fetch(
        `${this.getBaseUrl()}/oauth/v1/generate?grant_type=client_credentials`,
        {
          method: 'GET',
          headers: {
            Authorization: `Basic ${authBasic}`,
          },
          signal: controller.signal,
        }
      );
    } finally {
      clearTimeout(timeout);
    }

    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.access_token) {
      DarajaAdapter.tokenCache.delete(cacheKey);
      throw new Error(
        data?.errorMessage ||
          data?.error_description ||
          `Daraja OAuth failed (${resp.status}). Verify Consumer Key & Consumer Secret match ${this.getEnvironment()} mode.`
      );
    }

    const expiresInSec = Math.max(120, Number(data.expires_in) || 3599);
    const token = String(data.access_token);
    DarajaAdapter.tokenCache.set(cacheKey, {
      token,
      expiresAt: Date.now() + expiresInSec * 1000,
    });
    return { token, expiresInSec };
  }

  private async getAccessToken(forceRefresh = false): Promise<string> {
    const res = await this.fetchOAuthToken(forceRefresh);
    return res.token;
  }

  async testConnection(): Promise<{
    success: boolean;
    environment: 'sandbox' | 'production';
    expiresInSec?: number;
    error?: string;
  }> {
    const env = this.getEnvironment();
    const creds = this.getCredentials();
    if (!creds.consumerKey || !creds.consumerSecret || !creds.shortCode || !creds.passkey) {
      return {
        success: false,
        environment: env,
        error: 'Shortcode, Passkey, Consumer Key, and Consumer Secret are all required.',
      };
    }
    try {
      const oauth = await this.fetchOAuthToken(true);
      return {
        success: true,
        environment: env,
        expiresInSec: oauth.expiresInSec,
      };
    } catch (err: any) {
      return {
        success: false,
        environment: env,
        error: err?.message || `Unable to authenticate with Safaricom ${env} OAuth API.`,
      };
    }
  }

  private buildPassword(shortCode: string, passkey: string, timestamp: string): string {
    return Buffer.from(`${shortCode}${passkey}${timestamp}`).toString('base64');
  }

  async initiateMpesaStk(params: MpesaStkInitParams): Promise<MpesaStkInitResult> {
    if (!this.isConfigured()) {
      return {
        success: false,
        provider: this.providerName,
        reference: params.reference,
        status: 'failed',
        displayText: 'Safaricom Daraja credentials are not configured.',
        error:
          'Daraja Consumer Key, Consumer Secret, Shortcode, and Passkey must be configured.',
      };
    }

    const msisdn = normalizeDarajaMsisdn(params.phone);
    if (!/^254(7|1)\d{8}$/.test(msisdn)) {
      return {
        success: false,
        provider: this.providerName,
        reference: params.reference,
        status: 'failed',
        displayText: 'Enter a valid Safaricom M-Pesa phone number (e.g. 07XX or 01XX).',
        error: 'Phone number must be a valid 12-digit Kenyan mobile number (2547XXXXXXXX or 2541XXXXXXXX).',
      };
    }

    const amountKes = Math.round(Number(params.amountKes));
    if (!Number.isFinite(amountKes) || amountKes < 1) {
      return {
        success: false,
        provider: this.providerName,
        reference: params.reference,
        status: 'failed',
        displayText: 'Invalid KES amount.',
        error: 'Amount must be at least KES 1.',
      };
    }

    if (!params.callbackUrl || !/^https?:\/\//i.test(params.callbackUrl)) {
      return {
        success: false,
        provider: this.providerName,
        reference: params.reference,
        status: 'failed',
        displayText: 'Daraja callback URL is missing.',
        error: 'Valid CallBackURL is required for Daraja STK Push.',
      };
    }

    try {
      const { shortCode, partyB, passkey, transactionType, accountReferencePrefix } = this.getCredentials();
      const env = this.getEnvironment();
      // Safaricom's public Sandbox test shortcode 174379 only supports CustomerPayBillOnline.
      // Automatically map sandbox 174379 to CustomerPayBillOnline so merchants testing in Sandbox
      // don't get "Bad Request - Invalid TransactionType" from Safaricom's simulator.
      const effectiveTxType =
        env === 'sandbox' && shortCode === '174379'
          ? 'CustomerPayBillOnline'
          : transactionType;
      const effectivePartyB =
        effectiveTxType === 'CustomerBuyGoodsOnline' ? partyB || shortCode : shortCode;

      const rawAccountRef = params.accountReference || accountReferencePrefix || params.reference || 'SokoPoS';
      const accountReference =
        String(rawAccountRef)
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .slice(0, 12) || 'SokoPoS';
      const transactionDesc =
        String(params.transactionDesc || 'SokoPoS POS')
          .replace(/[^a-zA-Z0-9 _-]/g, '')
          .slice(0, 13) || 'SokoPoS POS';

      const sendStkRequest = async (token: string) => {
        const timestamp = formatDarajaTimestamp();
        const password = this.buildPassword(shortCode, passkey, timestamp);
        const payload = {
          BusinessShortCode: shortCode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: effectiveTxType,
          Amount: amountKes,
          PartyA: msisdn,
          PartyB: effectivePartyB,
          PhoneNumber: msisdn,
          CallBackURL: params.callbackUrl,
          AccountReference: accountReference,
          TransactionDesc: transactionDesc,
        };

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20_000);
        try {
          const resp = await fetch(`${this.getBaseUrl()}/mpesa/stkpush/v1/processrequest`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
          const data: any = await resp.json().catch(() => ({}));
          return { resp, data };
        } finally {
          clearTimeout(timeout);
        }
      };

      let token = await this.getAccessToken();
      let { resp, data } = await sendStkRequest(token);

      // Retry once with a fresh OAuth token if Daraja rejected a cached access token
      if (resp.status === 401) {
        token = await this.getAccessToken(true);
        ({ resp, data } = await sendStkRequest(token));
      }

      if (!resp.ok || String(data?.ResponseCode) !== '0' || !data?.CheckoutRequestID) {
        const rawErrMsg =
          data?.errorMessage ||
          data?.ResponseDescription ||
          `Daraja STK Push failed (${resp.status}).`;
        const errMsg = /invalid transactiontype/i.test(rawErrMsg)
          ? `${rawErrMsg}. Verify whether shortcode ${shortCode} is a Buy Goods Till or Paybill in Store Settings → M-Pesa Live Checkout.`
          : rawErrMsg;
        return {
          success: false,
          provider: this.providerName,
          reference: params.reference,
          status: 'failed',
          displayText: errMsg,
          error: errMsg,
        };
      }

      const customerMsg =
        data?.CustomerMessage ||
        `M-Pesa Express prompt sent to +${msisdn}. Enter your M-Pesa PIN to authorize KES ${amountKes.toLocaleString()}.`;

      return {
        success: true,
        provider: this.providerName,
        reference: params.reference,
        checkoutRequestId: String(data.CheckoutRequestID),
        merchantRequestId: String(data.MerchantRequestID || ''),
        customerMessage: customerMsg,
        status: 'pending',
        displayText: customerMsg,
      };
    } catch (err: any) {
      return {
        success: false,
        provider: this.providerName,
        reference: params.reference,
        status: 'failed',
        displayText: err?.message || 'Unable to reach Safaricom Daraja API.',
        error: err?.message || 'Daraja STK Push request failed.',
      };
    }
  }



  async verifyTransaction(checkoutRequestId: string): Promise<PaymentVerificationResult> {
    if (!this.isConfigured()) {
      return {
        verified: false,
        provider: this.providerName,
        reference: checkoutRequestId,
        status: 'failed',
        error: 'Daraja credentials are not configured on the server.',
      };
    }
    if (!checkoutRequestId) {
      return {
        verified: false,
        provider: this.providerName,
        reference: checkoutRequestId,
        status: 'failed',
        error: 'CheckoutRequestID is required for Daraja STK Query.',
      };
    }

    const cacheKey = `${this.getEnvironment()}:${checkoutRequestId}`;
    const cached = DarajaAdapter.stkQueryCache.get(cacheKey);
    const cacheTtlMs = cached?.result.status === 'pending' ? 4_000 : 30_000;
    if (cached && Date.now() - cached.fetchedAt < cacheTtlMs) {
      return cached.result;
    }

    const existingFlight = DarajaAdapter.stkQueryInFlight.get(cacheKey);
    if (existingFlight) {
      return existingFlight;
    }

    const runVerification = async (): Promise<PaymentVerificationResult> => {
      try {
        const { shortCode, passkey } = this.getCredentials();
        const sendQuery = async (token: string) => {
          const timestamp = formatDarajaTimestamp();
          const password = this.buildPassword(shortCode, passkey, timestamp);
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 15_000);
          try {
            const resp = await fetch(`${this.getBaseUrl()}/mpesa/stkpushquery/v1/query`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                BusinessShortCode: shortCode,
                Password: password,
                Timestamp: timestamp,
                CheckoutRequestID: checkoutRequestId,
              }),
              signal: controller.signal,
            });
            const data: any = await resp.json().catch(() => ({}));
            return { resp, data };
          } finally {
            clearTimeout(timeout);
          }
        };

        let token = await this.getAccessToken();
        let { resp, data } = await sendQuery(token);
        if (resp.status === 401) {
          token = await this.getAccessToken(true);
          ({ resp, data } = await sendQuery(token));
        }

        const errorCode = String(data?.errorCode || '');
        const rawErrorMessage = String(data?.errorMessage || '').trim();
        const errorMessageLower = rawErrorMessage.toLowerCase();

        // Treat Safaricom rate-limit / SpikeArrest / 429 / 5xx as transient pending rather than failing live checkout
        const isThrottled =
          resp.status === 429 ||
          resp.status >= 500 ||
          errorMessageLower.includes('spike') ||
          errorMessageLower.includes('quota') ||
          errorMessageLower.includes('too many') ||
          errorMessageLower.includes('rate limit');

        // Daraja uses 500.001.1001 for both "The transaction is being processed" and credential validation errors.
        const isProcessing500 =
          errorCode === '500.001.1001' &&
          !errorMessageLower.includes('credential') &&
          !errorMessageLower.includes('wrong') &&
          !errorMessageLower.includes('invalid') &&
          !errorMessageLower.includes('mismatch') &&
          !errorMessageLower.includes('merchant') &&
          !errorMessageLower.includes('not found');

        const hasExplicitResultCode =
          data?.ResultCode !== undefined &&
          data?.ResultCode !== null &&
          String(data.ResultCode).trim() !== '';

        if (
          isThrottled ||
          errorMessageLower.includes('being processed') ||
          errorMessageLower.includes('under processing') ||
          isProcessing500 ||
          (resp.ok && !hasExplicitResultCode && String(data?.ResponseCode) === '0')
        ) {
          return {
            verified: false,
            provider: this.providerName,
            reference: checkoutRequestId,
            status: 'pending',
            gatewayResponse:
              rawErrorMessage || data?.ResponseDescription || 'Awaiting M-Pesa PIN confirmation',
          };
        }

        if (!resp.ok && !hasExplicitResultCode) {
          // Fail fast only on explicit credential or permanent validation errors
          if (
            resp.status === 400 ||
            errorMessageLower.includes('credential') ||
            errorMessageLower.includes('wrong') ||
            errorMessageLower.includes('invalid') ||
            errorMessageLower.includes('access token')
          ) {
            const errMsg = rawErrorMessage || `Daraja STK query failed (${resp.status}).`;
            return {
              verified: false,
              provider: this.providerName,
              reference: checkoutRequestId,
              status: 'failed',
              gatewayResponse: errMsg,
              error: errMsg,
            };
          }
          return {
            verified: false,
            provider: this.providerName,
            reference: checkoutRequestId,
            status: 'pending',
            gatewayResponse: rawErrorMessage || `STK query returned ${resp.status}`,
          };
        }

        const resultCode = hasExplicitResultCode ? Number(data.ResultCode) : NaN;
        const resultDesc = String(data?.ResultDesc || data?.ResponseDescription || '').trim();

        if (hasExplicitResultCode && resultCode === 0) {
          return {
            verified: true,
            provider: this.providerName,
            reference: checkoutRequestId,
            status: 'success',
            channel: 'mpesa_stk',
            gatewayResponse: resultDesc || 'The service request is processed successfully.',
            paidAt: new Date().toISOString(),
          };
        }

        if (hasExplicitResultCode && resultCode === 1032) {
          return {
            verified: false,
            provider: this.providerName,
            reference: checkoutRequestId,
            status: 'abandoned',
            gatewayResponse: resultDesc || 'M-Pesa prompt was cancelled by the user.',
            error: resultDesc || 'M-Pesa prompt was cancelled by the user.',
          };
        }

        if (hasExplicitResultCode && resultCode === 1037) {
          const timeoutMsg =
            resultDesc || 'M-Pesa prompt timed out on phone. Unlock your phone and retry.';
          return {
            verified: false,
            provider: this.providerName,
            reference: checkoutRequestId,
            status: 'failed',
            gatewayResponse: timeoutMsg,
            error: timeoutMsg,
          };
        }

        if (hasExplicitResultCode && Number.isFinite(resultCode)) {
          return {
            verified: false,
            provider: this.providerName,
            reference: checkoutRequestId,
            status: 'failed',
            gatewayResponse: resultDesc || `M-Pesa request declined (code ${resultCode}).`,
            error: resultDesc || `M-Pesa request declined (code ${resultCode}).`,
          };
        }

        return {
          verified: false,
          provider: this.providerName,
          reference: checkoutRequestId,
          status: 'pending',
          gatewayResponse: resultDesc || 'Awaiting M-Pesa confirmation',
        };
      } catch (err: any) {
        return {
          verified: false,
          provider: this.providerName,
          reference: checkoutRequestId,
          status: 'pending',
          gatewayResponse: err?.message || 'Temporary network notice querying Daraja STK status.',
        };
      }
    };

    const promise = runVerification()
      .then((res) => {
        DarajaAdapter.stkQueryCache.set(cacheKey, { result: res, fetchedAt: Date.now() });
        if (DarajaAdapter.stkQueryCache.size > 300) {
          const oldestKey = DarajaAdapter.stkQueryCache.keys().next().value;
          if (oldestKey) DarajaAdapter.stkQueryCache.delete(oldestKey);
        }
        return res;
      })
      .finally(() => {
        DarajaAdapter.stkQueryInFlight.delete(cacheKey);
      });

    DarajaAdapter.stkQueryInFlight.set(cacheKey, promise);
    return promise;
  }

  verifyWebhookSignature(): boolean {
    return true;
  }

  async registerC2BUrls(params: {
    validationUrl: string;
    confirmationUrl: string;
    responseType?: 'Completed' | 'Cancelled';
  }): Promise<{
    success: boolean;
    responseType: 'Completed' | 'Cancelled';
    shortCode: string;
    conversationId?: string;
    originatorConversationId?: string;
    responseDescription?: string;
    error?: string;
  }> {
    const creds = this.getCredentials();
    const responseType: 'Completed' | 'Cancelled' =
      params.responseType === 'Cancelled' ? 'Cancelled' : 'Completed';

    if (!creds.consumerKey || !creds.consumerSecret || !creds.shortCode) {
      return {
        success: false,
        responseType,
        shortCode: creds.shortCode || '',
        error: 'Shortcode, Consumer Key, and Consumer Secret are required to register C2B webhooks.',
      };
    }

    const forbidden = /(mpesa|safaricom|query|sql|exe|cmd)/i;
    const extractPathAndQuery = (urlStr: string): string => {
      try {
        const u = new URL(urlStr);
        return `${u.pathname}${u.search}`;
      } catch {
        return urlStr;
      }
    };
    if (
      forbidden.test(extractPathAndQuery(params.validationUrl)) ||
      forbidden.test(extractPathAndQuery(params.confirmationUrl))
    ) {
      return {
        success: false,
        responseType,
        shortCode: creds.shortCode,
        error: 'C2B callback URLs cannot contain Safaricom-restricted keywords (mpesa, safaricom, query, sql, exe, cmd).',
      };
    }

    const payload = {
      ShortCode: creds.shortCode,
      ResponseType: responseType,
      ConfirmationURL: params.confirmationUrl,
      ValidationURL: params.validationUrl,
    };

    const callRegister = async (version: 'v2' | 'v1', token: string) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 18_000);
      try {
        const resp = await fetch(`${this.getBaseUrl()}/mpesa/c2b/${version}/registerurl`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        const data: any = await resp.json().catch(() => ({}));
        return { resp, data };
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      let token = await this.getAccessToken();
      let { resp, data } = await callRegister('v2', token);
      if (resp.status === 401) {
        token = await this.getAccessToken(true);
        ({ resp, data } = await callRegister('v2', token));
      }
      if (resp.status === 404) {
        ({ resp, data } = await callRegister('v1', token));
      }

      const desc = String(data?.ResponseDescription || '').trim();
      const isOk =
        resp.ok &&
        (String(data?.ResponseCode || '') === '0' ||
          /success/i.test(desc) ||
          Boolean(data?.ConversationID || data?.OriginatorCoversationID || data?.OriginatorConversationID));

      if (!isOk) {
        return {
          success: false,
          responseType,
          shortCode: creds.shortCode,
          error:
            data?.errorMessage ||
            desc ||
            `Safaricom C2B URL registration failed (${resp.status}).`,
        };
      }

      return {
        success: true,
        responseType,
        shortCode: creds.shortCode,
        conversationId: data?.ConversationID ? String(data.ConversationID) : undefined,
        originatorConversationId:
          data?.OriginatorCoversationID || data?.OriginatorConversationID
            ? String(data.OriginatorCoversationID || data.OriginatorConversationID)
            : undefined,
        responseDescription: desc || 'C2B Validation & Confirmation URLs registered successfully.',
      };
    } catch (err: any) {
      return {
        success: false,
        responseType,
        shortCode: creds.shortCode,
        error: err?.message || 'Unable to reach Safaricom Daraja C2B registerurl API.',
      };
    }
  }

  async simulateC2B(params: {
    amountKes: number;
    msisdn: string;
    billRefNumber?: string;
    commandId?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
  }): Promise<{
    success: boolean;
    shortCode: string;
    responseCode?: string;
    responseDescription?: string;
    error?: string;
  }> {
    if (this.getEnvironment() !== 'sandbox') {
      return {
        success: false,
        shortCode: this.getCredentials().shortCode || '',
        error: 'Safaricom C2B simulation is only available in Sandbox mode.',
      };
    }

    const creds = this.getCredentials();
    const msisdn = normalizeDarajaMsisdn(params.msisdn);
    const amountKes = Math.round(Number(params.amountKes));
    if (!Number.isFinite(amountKes) || amountKes < 1) {
      return {
        success: false,
        shortCode: creds.shortCode,
        error: 'Simulated C2B amount must be at least KES 1.',
      };
    }
    if (!/^254(7|1)\d{8}$/.test(msisdn)) {
      return {
        success: false,
        shortCode: creds.shortCode,
        error: 'Enter a valid Kenyan phone number (e.g. 254708374149).',
      };
    }

    const commandId =
      params.commandId ||
      (creds.transactionType === 'CustomerBuyGoodsOnline' && creds.shortCode !== '174379'
        ? 'CustomerBuyGoodsOnline'
        : 'CustomerPayBillOnline');
    const billRefNumber =
      commandId === 'CustomerPayBillOnline'
        ? String(params.billRefNumber || creds.accountReferencePrefix || 'SOKOPOS').slice(0, 20)
        : String(params.billRefNumber || '');

    try {
      const sendSim = async (token: string) => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 18_000);
        try {
          const resp = await fetch('https://sandbox.safaricom.co.ke/mpesa/c2b/v1/simulate', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              ShortCode: creds.shortCode,
              CommandID: commandId,
              Amount: amountKes,
              Msisdn: msisdn,
              ...(billRefNumber ? { BillRefNumber: billRefNumber } : {}),
            }),
            signal: controller.signal,
          });
          const data: any = await resp.json().catch(() => ({}));
          return { resp, data };
        } finally {
          clearTimeout(timeout);
        }
      };

      let token = await this.getAccessToken();
      let { resp, data } = await sendSim(token);
      if (resp.status === 401) {
        token = await this.getAccessToken(true);
        ({ resp, data } = await sendSim(token));
      }

      if (!resp.ok || (data?.ResponseCode !== undefined && String(data.ResponseCode) !== '0')) {
        return {
          success: false,
          shortCode: creds.shortCode,
          error:
            data?.errorMessage ||
            data?.ResponseDescription ||
            `Safaricom Sandbox C2B simulate failed (${resp.status}).`,
        };
      }

      return {
        success: true,
        shortCode: creds.shortCode,
        responseCode: data?.ResponseCode ? String(data.ResponseCode) : '0',
        responseDescription: String(
          data?.ResponseDescription || 'Safaricom Sandbox C2B payment simulation accepted.'
        ),
      };
    } catch (err: any) {
      return {
        success: false,
        shortCode: creds.shortCode,
        error: err?.message || 'Unable to reach Safaricom Sandbox C2B simulate API.',
      };
    }
  }
}

export function getActivePaymentAdapter(): PaymentProviderAdapter {
  return new DarajaAdapter();
}
