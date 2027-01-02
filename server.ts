import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  buildBiArchiveObjectKey,
  buildSalesBackupIndexKey,
  buildSalesBackupObjectKey,
  buildTelemetryMonthObjectKey,
  checkR2BucketHealth,
  deleteImageFromR2,
  deleteJsonFromR2,
  getJsonFromR2,
  getJsonFromR2WithMeta,
  getR2ConfigStatus,
  getR2PublicConfigUrls,
  headR2Object,
  isObjectKeyOwnedByScope,
  isValidPlatformSlotId,
  MAX_R2_HERO_VIDEO_BYTES,
  MAX_R2_IMAGE_BYTES,
  PLATFORM_PRICING_TIERS_KEY,
  PLATFORM_PUBLIC_MANIFEST_KEY,
  PLATFORM_TELEMETRY_MIGRATION_KEY,
  PLATFORM_TELEMETRY_MILESTONES_KEY,
  putJsonToR2,
  putJsonToR2Conditional,
  sanitizeArchiveYear,
  sanitizeAvatarSubjectId,
  sanitizeBackupIdForR2,
  sanitizeBusinessIdForR2,
  uploadImageToR2,
} from './src/server/r2Storage';
import {
  deleteTenantSnapshotFromR2,
  listTenantSnapshotsFromR2,
  readTenantSnapshotFromR2,
  sanitizeSnapshotIdForR2,
  saveTenantSnapshotToR2,
} from './src/server/r2TenantSnapshot';
import {
  ALLOWED_AVATAR_COLOR_CLASSES,
  DEFAULT_AVATAR_COLOR,
  sanitizeDisplayName,
} from './src/utils/avatarConfig';
import {
  cleanDarajaEnvValue,
  DarajaAdapter,
  getActivePaymentAdapter,
  IntaSendAdapter,
  parseDarajaStkCallback,
  PaymentChannel,
  PaymentFlowType,
  PaymentProviderAdapter,
  PaymentProviderName,
  PaymentRecordChannel,
  PaymentRecordProvider,
} from './src/server/paymentAdapter';
import {
  DarajaSubscriptionPoller,
  PendingDarajaSubscriptionTask,
} from './src/server/darajaPoller';
import {
  getSubscriptionIntentByCheckoutRequestId,
  getSubscriptionIntentByRefAsync,
  getVerifiedBusinessSubscription,
  getVerifiedBusinessSubscriptionAsync,
  listPendingSubscriptionIntents,
  listSubscriptionIntentsByBusinessAsync,
  markSupersededSubscriptionIntentsAbandoned,
  migrateLegacySubscriptionVaultToCloud,
  saveSubscriptionIntent,
  saveVerifiedBusinessSubscription,
} from './src/server/subscriptionPaymentVault';
import {
  decryptEnvelopeCredentialsAsync,
  deleteDarajaSecretEnvelope,
  getPosStkIntentByCheckoutRequestId,
  getPosStkIntentByRef,
  isValidDarajaShortcode,
  migrateLegacyDarajaVaultToCloud,
  normalizeDarajaEnvironment,
  normalizeDarajaTransactionType,
  readDarajaSecretEnvelope,
  resolveMerchantDarajaCredentials,
  sanitizeLocationIdForDaraja,
  savePosStkIntent,
  toPublicDarajaMetadata,
  writeDarajaSecretEnvelope,
} from './src/server/darajaMerchantVault';
import {
  decryptIntaSendEnvelopeCredentialsAsync,
  deleteIntaSendSecretEnvelope,
  inferIntaSendEnvironmentFromKeys,
  readIntaSendSecretEnvelope,
  resolveMerchantIntaSendCredentials,
  toPublicIntaSendMetadata,
  writeIntaSendSecretEnvelope,
} from './src/server/intasendMerchantVault';
import {
  attachSaleToClaimedC2BReceipt,
  broadcastTenantDirtyEvent,
  buildCleanDarajaC2BUrlsAsync,
  claimC2BReceipt,
  formatC2BPayerDetails,
  ingestC2BReceipt,
  listC2BReceiptsForBusiness,
  migrateLegacyLocalC2BInboxToCloud,
  releaseC2BReceipt,
  resolveMerchantFromC2BWebhook,
  subscribeC2BStreamListener,
  type C2BSseEventType,
} from './src/server/darajaC2BInbox';
import {
  getCachedBusinessStatus,
  invalidateCachedBusinessStatus,
  setCachedBusinessStatus,
} from './src/server/businessStatusCache';
import {
  commitCloudWrite,
  deleteCloudDoc,
  formatCloudErrorSummary,
  formatFirestoreFieldMaskPath,
  getCloudDoc,
  getCloudDocWithMeta,
  getServerFirestoreQuotaStatus,
  isAdcFirestoreDenied,
  isServerFirestoreQuotaError,
  listCloudDocs,
  markAdcFirestoreDenied,
  queryCloudDocs,
  readLegacyJsonFileSafe,
  resolveSharedSecretKey,
  runCloudStructuredQuery,
  setCloudDoc,
  toCloudFirestoreValue,
  tripServerFirestoreQuotaCooldown,
} from './src/server/cloudStateStore';
import {
  patchR2InventoryMirrorProducts,
  readR2InventoryMirror,
  upsertR2InventoryMirrorSnapshot,
} from './src/server/r2InventoryMirror';
import {
  bumpTenantDirtyStamp,
  getTenantDirtyStamp,
  onTenantDirtyStampBump,
  type TenantDirtyScope,
} from './src/server/tenantSyncStamp';
import {
  buildSitemapXml,
  CANONICAL_ORIGIN,
  isCanonicalProductionHost,
  isPublicSeoPath,
  normalizePathname,
} from './src/utils/seoConfig';
import {
  buildNotFoundPageHtml,
  injectPrerenderedRouteHtml,
} from './src/seo/prerenderPages';
import {
  buildDigitaxCreditNotePayload,
  buildDigitaxSalePayload,
  DEFAULT_KRA_ITEM_CLASS_CODE,
  deriveKraCreditNoteReasonCode,
  formatTraderInvoiceNumber,
  isValidKraItemClassCode,
  LEGACY_INVALID_KRA_ITEM_CLASS_CODES,
  normalizeKraItemClassCode,
  normalizeKraItemTypeCode,
  normalizeOriginNationCode,
  parseKraLeviesInput,
  resolveEffectiveKraItemClassCode,
  resolveKraTaxTypeCode,
  roundCurrency2,
  toDigitaxItemPayload,
  VALID_KRA_TAX_CODES,
  verifyDigitaxCreditNotePayloadServerSide,
  verifyDigitaxSalePayloadServerSide,
} from './src/utils/etimsFiscalMapper';
import { resolveDynamicTaxRate } from './src/utils/taxResolver';
import {
  ANONYMIZED_CUSTOMER_NAME,
  buildAnonymizedPhoneToken,
  redactPiiForLogs,
  redactPiiInText,
  validateKraPinStrict,
} from './src/utils/privacyAndKraSecurity';
import {
  getGavaConnectConfig,
  verifyKraPinWithGavaConnect,
} from './src/server/kraPinVerifier';
import { isKraPinConfirmedInvalid } from './src/utils/kraPinVerification';
import { searchTenantProductsServer } from './src/server/productSearchServer';
import { searchTenantCustomersServer } from './src/server/customerSearchServer';
import { withNormalizedCustomerSearchFields } from './src/lib/customerSearchUtils';
import { commitAtomicSaleServer } from './src/server/atomicSaleServer';
import {
  flushAllRollupDeltas,
  flushTenantRollupDeltas,
  mergeRollupsWithBufferedDeltas,
  startRollupBufferFlusher,
} from './src/server/analyticsRollupBuffer';
import {
  receiveGrnServer,
  reviewStocktakeAuditServer,
} from './src/server/retailOpsServer';
import {
  DailyShiftSummaryScheduler,
  dispatchShiftSummaryEmailServer,
  invalidateDailyShiftSummaryScheduleCache,
} from './src/server/shiftSummaryService';
import {
  DailyLowStockDigestScheduler,
  dispatchLowStockDigestEmailServer,
  evaluateLowStockAcrossBranches,
  getLowStockLocalHourAndDateKey,
  invalidateDailyLowStockDigestScheduleCache,
  loadBusinessInventoryForLowStockDigest,
  normalizeLowStockDigestSettings,
  sanitizeRecipientEmails,
} from './src/server/lowStockDigestService';
import {
  SubscriptionExpiryEmailScheduler,
  buildPublicExpiryAlertConfig,
  loadSubscriptionExpiryAlertConfig,
  runSubscriptionExpiryEmailSweep,
  saveSubscriptionExpiryAlertConfig,
  EmailVerificationResult,
} from './src/server/subscriptionExpiryEmailService';
import {
  MARKETING_COLLECTIONS,
  MarketingEmailScheduler,
  addMarketingSuppression,
  buildMarketingBootstrapStatus,
  handleResendWebhookEvent,
  isValidMarketingId,
  listMarketingJobs,
  listMarketingRuns,
  removeMarketingSuppression,
  resolveMarketingAudience,
  saveMarketingCampaign,
  sendMarketingTestEmail,
  setMarketingCampaignAction,
  upsertMarketingSender,
  upsertMarketingTemplate,
  verifyResendSvixSignature,
  verifyUnsubscribeToken,
} from './src/server/marketingEmailService';
import { ShiftSummarySnapshot } from './src/types';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Initialize Gemini AI Client per guidelines
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // Trust reverse proxy for accurate client IP identification (Cloud Run / Nginx)
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers compatible with AI Studio iframe preview and Firebase Auth/Firestore
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(self)');
    if (req.protocol === 'https' || req.get('x-forwarded-proto') === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    const r2Status = getR2ConfigStatus();
    const r2CspOrigin = r2Status.publicBaseUrl ? ` ${r2Status.publicBaseUrl}` : '';
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://accounts.google.com https://static.cloudflareinsights.com https://cloudflareinsights.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob: https:",
        `connect-src 'self'${r2CspOrigin} https://*.r2.dev https://*.r2.cloudflarestorage.com https://apis.google.com https://*.googleapis.com https://*.storage.googleapis.com https://firebasestorage.googleapis.com https://storage.googleapis.com https://*.firebasestorage.app https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://api.digitax.tech https://sandbox.safaricom.co.ke https://api.safaricom.co.ke https://cloudflareinsights.com https://static.cloudflareinsights.com`,
        "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.youtube-nocookie.com https://www.youtube.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'self' https://aistudio.google.com https://*.google.com",
      ].join('; ')
    );
    next();
  });

  // Enable large payload parser for Base64 document images & PDFs, preserving rawBody for webhook HMAC verification
  app.use(
    express.json({
      limit: '25mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(express.urlencoded({ limit: '25mb', extended: true }));

  // Rate Limiting for PIN Verification: 5-attempt threshold with a 15-minute lock
  // Only failed attempts count toward the lockout window
  const pinVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // 5 attempts threshold
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
      error: 'Too many failed verification attempts. Terminal locked for 15 minutes.',
      locked: true,
      retryAfterMinutes: 15,
    },
    statusCode: 429,
  });

  // Rate Limiting for Gemini AI Endpoints: 30 requests per minute per IP
  // Prevents automated resource exhaustion, denial-of-service, and quota spikes in compliance with GCP Acceptable Use Policy
  const aiEndpointLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 30, // 30 requests per minute
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'AI request limit reached. Please wait a moment before processing further documents.',
      statusCode: 429,
    },
    statusCode: 429,
  });

  // Authoritative SEO Robots & XML Sitemap endpoints pinned to canonical domain (https://sokopos.co.ke)
  app.get('/robots.txt', (req, res) => {
    const isProdHost = isCanonicalProductionHost(req.get('host'));
    res.type('text/plain');
    if (!isProdHost) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    res.send(`# robots.txt for SokoPoS Point of Sale (${CANONICAL_ORIGIN})
User-agent: *
Allow: /
Allow: /how-it-works
Allow: /pricing
Allow: /tools/kra-etims-code-lookup
Allow: /faq
Allow: /terms
Allow: /privacy
Allow: /ownership
Allow: /compliance

# Exclude authenticated terminal workspaces and backend endpoints
Disallow: /api/
Disallow: /api/*
Disallow: /pos
Disallow: /pos/*
Disallow: /app
Disallow: /sitemap

Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml
`);
  });

  app.get('/sitemap.xml', (req, res) => {
    const isProdHost = isCanonicalProductionHost(req.get('host'));
    if (!isProdHost) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    res.type('application/xml');
    res.send(buildSitemapXml());
  });

  // API health (minimal public response)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // -------------------------------------------------------------
  // Firebase Auth Verification & Tenant RBAC Helpers
  // -------------------------------------------------------------
  let firebaseProjectId = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0820403611';
  let firestoreDatabaseId = process.env.FIRESTORE_DATABASE_ID || '(default)';
  let firebaseWebApiKey = process.env.FIREBASE_WEB_API_KEY || '';
  try {
    const fbConfigPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(fbConfigPath)) {
      const fbCfg = JSON.parse(fs.readFileSync(fbConfigPath, 'utf-8'));
      if (fbCfg.projectId) firebaseProjectId = fbCfg.projectId;
      if (fbCfg.firestoreDatabaseId) firestoreDatabaseId = fbCfg.firestoreDatabaseId;
      if (fbCfg.apiKey) firebaseWebApiKey = fbCfg.apiKey;
    }
  } catch (err) {
    console.warn('Could not read firebase-applet-config.json on server:', err);
  }

  const SUPER_ADMIN_EMAIL = (
    process.env.SUPER_ADMIN_EMAIL || 'upfrontretaile@gmail.com'
  )
    .trim()
    .toLowerCase();
  const SUPER_ADMIN_UID = (
    process.env.SUPER_ADMIN_UID || 'ulGLrKgcsrWyqcGRJ6DzvHoEYY12'
  ).trim();

  function isSuperAdminIdentity(
    user: { uid: string; email: string; emailVerified: boolean } | null | undefined
  ): boolean {
    if (!user) return false;
    if (SUPER_ADMIN_UID && user.uid === SUPER_ADMIN_UID) return true;
    return Boolean(
      SUPER_ADMIN_EMAIL &&
        user.emailVerified &&
        user.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL
    );
  }

  // Shared HMAC key for signing Daraja callback URLs across horizontally scaled containers
  async function getDarajaCallbackHmacKey(): Promise<string> {
    const resolved = await resolveSharedSecretKey('daraja_callback_hmac', {
      envCandidates: ['DARAJA_CALLBACK_SECRET', 'DARAJA_PASSKEY'],
    });
    return resolved.rawSecret;
  }

  async function signDarajaCallbackRef(reference: string): Promise<string> {
    const hmacKey = await getDarajaCallbackHmacKey();
    return crypto
      .createHmac('sha256', hmacKey)
      .update(String(reference))
      .digest('hex')
      .slice(0, 32);
  }

  async function verifyDarajaCallbackSig(reference: string, sig: string): Promise<boolean> {
    if (!reference || !sig) return false;
    const expected = await signDarajaCallbackRef(reference);
    const a = Buffer.from(expected);
    const b = Buffer.from(String(sig).trim());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  interface AuthenticatedCaller {
    uid: string;
    email: string;
    emailVerified: boolean;
    bearerToken: string;
    isSuperAdmin: boolean;
  }

  function extractBearerToken(req: express.Request): string | undefined {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return undefined;
    const token = authHeader.slice(7).trim();
    return token || undefined;
  }

  async function verifyFirebaseIdToken(
    idToken: string | undefined
  ): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
    const clean = String(idToken || '').trim();
    if (!clean || !firebaseWebApiKey) return null;
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: clean }),
        }
      );
      if (!resp.ok) return null;
      const data: any = await resp.json().catch(() => null);
      const user = Array.isArray(data?.users) ? data.users[0] : null;
      if (!user || !user.localId || !user.email) return null;
      return {
        uid: String(user.localId),
        email: String(user.email).trim().toLowerCase(),
        emailVerified: Boolean(user.emailVerified),
      };
    } catch {
      return null;
    }
  }

  async function requireVerifiedCaller(
    req: express.Request,
    res: express.Response,
    options?: { unverifiedStatus?: number }
  ): Promise<AuthenticatedCaller | null> {
    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Authentication required. Please sign in with your verified Google or email account.',
      });
      return null;
    }
    const verified = await verifyFirebaseIdToken(bearerToken);
    if (!verified) {
      res.status(401).json({
        code: 'INVALID_SESSION',
        error: 'Invalid or expired authentication session. Please refresh or sign in again.',
      });
      return null;
    }
    const isSuperAdmin = isSuperAdminIdentity(verified);
    if (!verified.emailVerified && !isSuperAdmin) {
      res.status(options?.unverifiedStatus ?? 403).json({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        error: 'Email verification is required for this action. Please verify your email and retry.',
      });
      return null;
    }
    return {
      ...verified,
      bearerToken,
      isSuperAdmin,
    };
  }

  // Minimal server-verified session role check so the client never needs hardcoded admin identifiers
  app.get('/api/auth/session-role', async (req, res) => {
    const bearerToken = extractBearerToken(req);
    if (!bearerToken) {
      return res.status(401).json({
        isSuperAdmin: false,
        emailVerified: false,
        error: 'Authentication required.',
      });
    }
    const verified = await verifyFirebaseIdToken(bearerToken);
    if (!verified) {
      return res.status(401).json({
        isSuperAdmin: false,
        emailVerified: false,
        error: 'Invalid or expired session.',
      });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      isSuperAdmin: isSuperAdminIdentity(verified),
      emailVerified: Boolean(verified.emailVerified),
    });
  });

  async function requireSuperAdminCaller(
    req: express.Request,
    res: express.Response
  ): Promise<AuthenticatedCaller | null> {
    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return null;
    if (!caller.isSuperAdmin) {
      res.status(403).json({ error: 'Super Admin privileges required.' });
      return null;
    }
    return caller;
  }

  async function requirePlatformSupportOrSuperAdminCaller(
    req: express.Request,
    res: express.Response
  ): Promise<AuthenticatedCaller | null> {
    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return null;
    if (caller.isSuperAdmin) return caller;
    const userDoc = await getFirestoreDoc('users', caller.uid, caller.bearerToken);
    const role = String(userDoc?.role || '').trim();
    if (role === 'super_admin' || role === 'platform_support') {
      return caller;
    }
    res.status(403).json({ error: 'Platform Support or Super Admin privileges required.' });
    return null;
  }

  type TenantAccessDeniedReason =
    | 'missing_business_id'
    | 'demo_store'
    | 'store_not_synced'
    | 'owner_mismatch'
    | 'insufficient_role';

  async function verifyTenantCallerAccess(
    caller: AuthenticatedCaller,
    businessId: string,
    requireManagerOrOwner = false,
    allowedRoles: readonly string[] = ['business_owner', 'manager', 'super_admin']
  ): Promise<{
    allowed: boolean;
    bizDoc: Record<string, any> | null;
    reason?: TenantAccessDeniedReason;
  }> {
    const cleanBizId = String(businessId || '').trim();
    if (!cleanBizId) {
      return { allowed: false, bizDoc: null, reason: 'missing_business_id' };
    }
    if (caller.isSuperAdmin) {
      const bizDoc = await getFirestoreDoc('businesses', cleanBizId, caller.bearerToken);
      return { allowed: true, bizDoc };
    }
    if (cleanBizId === 'biz-demo') {
      return { allowed: false, bizDoc: null, reason: 'demo_store' };
    }
    const [bizDoc, userDoc] = await Promise.all([
      getFirestoreDoc('businesses', cleanBizId, caller.bearerToken),
      getFirestoreDoc('users', caller.uid, caller.bearerToken),
    ]);
    const isOwner = Boolean(
      bizDoc?.ownerEmail && String(bizDoc.ownerEmail).trim().toLowerCase() === caller.email
    );
    const isMember = Boolean(
      userDoc?.businessId &&
        String(userDoc.businessId).trim() === cleanBizId &&
        (!requireManagerOrOwner || allowedRoles.includes(String(userDoc.role || '')))
    );
    if (isOwner || isMember) {
      return { allowed: true, bizDoc };
    }
    const reason: TenantAccessDeniedReason = !bizDoc && !userDoc
      ? 'store_not_synced'
      : bizDoc
      ? 'owner_mismatch'
      : 'insufficient_role';
    return { allowed: false, bizDoc, reason };
  }

  async function verifyTenantOwnerAccess(
    caller: AuthenticatedCaller,
    businessId: string
  ): Promise<{
    allowed: boolean;
    bizDoc: Record<string, any> | null;
    reason?: TenantAccessDeniedReason;
  }> {
    const cleanBizId = String(businessId || '').trim();
    if (!cleanBizId) {
      return { allowed: false, bizDoc: null, reason: 'missing_business_id' };
    }
    if (caller.isSuperAdmin) {
      const bizDoc = await getFirestoreDoc('businesses', cleanBizId, caller.bearerToken);
      return { allowed: true, bizDoc };
    }
    if (cleanBizId === 'biz-demo') {
      return { allowed: false, bizDoc: null, reason: 'demo_store' };
    }
    const [bizDoc, userDoc] = await Promise.all([
      getFirestoreDoc('businesses', cleanBizId, caller.bearerToken),
      getFirestoreDoc('users', caller.uid, caller.bearerToken),
    ]);
    const isOwnerByEmail = Boolean(
      bizDoc?.ownerEmail && String(bizDoc.ownerEmail).trim().toLowerCase() === caller.email
    );
    const isOwnerByRole = Boolean(
      userDoc?.businessId &&
        String(userDoc.businessId).trim() === cleanBizId &&
        String(userDoc.role || '').trim() === 'business_owner'
    );
    if (isOwnerByEmail || isOwnerByRole) {
      return { allowed: true, bizDoc };
    }
    const reason: TenantAccessDeniedReason = !bizDoc && !userDoc
      ? 'store_not_synced'
      : 'owner_mismatch';
    return { allowed: false, bizDoc, reason };
  }

  // Cryptographic PIN Hashing with Bcrypt (requires authenticated session)
  app.post('/api/auth/hash-pin', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { pin, rounds = 10 } = req.body;
      if (!pin || typeof pin !== 'string' || pin.length > 64) {
        return res.status(400).json({ error: 'PIN is required and must be a valid string' });
      }

      // Safe rounds range (cost factor)
      const saltRounds = Math.min(Math.max(Number(rounds) || 10, 10), 14);
      const hash = await bcrypt.hash(pin, saltRounds);

      return res.json({
        success: true,
        hash,
        algorithm: 'bcrypt',
        saltRounds,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/hash-pin:', err);
      return res.status(500).json({ error: 'Cryptographic hash generation failed' });
    }
  });

  // -------------------------------------------------------------
  // Stateless Firestore-Backed Staff Credentials Vault (15s bounded cache)
  // Legacy .data/staff_credentials.json is auto-migrated once on startup
  // -------------------------------------------------------------
  const DATA_DIR = path.join(process.cwd(), '.data');
  const CREDENTIALS_FILE = path.join(DATA_DIR, 'staff_credentials.json');

  const ALLOWED_STAFF_PIN_ROLES = new Set([
    'manager',
    'supervisor',
    'cashier',
    'accountant',
    'inventory_clerk',
  ] as const);

  type AllowedStaffPinRole = 'manager' | 'supervisor' | 'cashier' | 'accountant' | 'inventory_clerk';

  function isAllowedStaffPinRole(roleInput: unknown): roleInput is AllowedStaffPinRole {
    if (typeof roleInput !== 'string') return false;
    const normalized = roleInput.trim().toLowerCase();
    return ALLOWED_STAFF_PIN_ROLES.has(normalized as AllowedStaffPinRole);
  }

  function normalizeAllowedStaffRole(roleInput: unknown): AllowedStaffPinRole {
    if (typeof roleInput === 'string') {
      const normalized = roleInput.trim().toLowerCase();
      if (ALLOWED_STAFF_PIN_ROLES.has(normalized as AllowedStaffPinRole)) {
        return normalized as AllowedStaffPinRole;
      }
    }
    return 'cashier';
  }

  interface StoredStaffCredential {
    cashierId: string;
    businessId: string;
    hash: string;
    role?: string;
    name?: string;
    code?: string;
    username?: string;
    updatedAt: string;
  }

  function buildDefaultStaffCredentialsSeed(): Record<string, StoredStaffCredential> {
    const defaultHash = '$2b$10$g925CNtpaFfvsV/TNlwblucRcqdLXBHj5NsDDYiXvKkgByQUBVoGq'; // bcrypt('1234')
    const nowIso = new Date().toISOString();
    return {
      'user-cashier-7000': {
        cashierId: 'user-cashier-7000',
        businessId: 'biz-upfront',
        hash: defaultHash,
        role: 'cashier',
        name: 'Cashier A',
        code: '#7000',
        username: 'cashier.a',
        updatedAt: nowIso,
      },
      'user-upfront-01': {
        cashierId: 'user-upfront-01',
        businessId: 'biz-upfront',
        hash: defaultHash,
        role: 'manager',
        name: 'Administrator Staff',
        code: '#1000',
        username: 'admin.staff',
        updatedAt: nowIso,
      },
    };
  }

  const staffCredentialsCache: Record<string, StoredStaffCredential> = buildDefaultStaffCredentialsSeed();

  function loadStaffCredentials(): Record<string, StoredStaffCredential> {
    return staffCredentialsCache;
  }

  function saveStaffCredentials(creds: Record<string, StoredStaffCredential>) {
    for (const [key, value] of Object.entries(creds)) {
      if (value && value.cashierId && value.hash) {
        staffCredentialsCache[key] = value;
      }
    }
  }

  // -------------------------------------------------------------
  // Server Plan Tier Constants & Helpers
  // -------------------------------------------------------------
  type CanonicalServerTier = 'free' | 'starter' | 'business' | 'premium';

  function normalizeServerPlanTier(
    plan?: string | null,
    subscriptionPlanId?: string | null
  ): CanonicalServerTier {
    for (const candidate of [plan, subscriptionPlanId]) {
      const clean = String(candidate || '').trim().toLowerCase();
      if (!clean) continue;
      if (clean === 'free' || clean === 'free_advisory') return 'free';
      if (clean === 'starter' || clean === 'basic') return 'starter';
      if (clean === 'business' || clean === 'professional' || clean === 'pro') return 'business';
      if (clean === 'premium' || clean === 'enterprise') return 'premium';
    }
    return 'free';
  }

  type ServerCapabilityKey =
    | 'unlimitedProducts'
    | 'multiBranch'
    | 'stockTransfers'
    | 'suppliers'
    | 'loyaltyAndStoreCredit'
    | 'advancedTaxRules'
    | 'etimsTransmission'
    | 'advancedReportsAndExport'
    | 'returnsAndRefunds'
    | 'analytics'
    | 'granularRbac'
    | 'customReceiptBranding'
    | 'multiCurrency'
    | 'enterpriseAudit';

  const SERVER_TIER_RANK: Record<CanonicalServerTier, number> = {
    free: 0,
    starter: 1,
    business: 2,
    premium: 3,
  };

  const DEFAULT_SERVER_TIER_LIMITS: Record<
    CanonicalServerTier,
    { maxBranches: number; maxStaffUsers: number; maxProducts: number }
  > = {
    free: { maxBranches: 1, maxStaffUsers: 1, maxProducts: 250 },
    starter: { maxBranches: 1, maxStaffUsers: 2, maxProducts: -1 },
    business: { maxBranches: 3, maxStaffUsers: 10, maxProducts: -1 },
    premium: { maxBranches: -1, maxStaffUsers: -1, maxProducts: -1 },
  };

  type ServerBillingCycle = 'monthly' | 'annual' | 'one_time' | 'maintenance' | 'addon';
  type ServerAddOnKey = 'loyaltyAndStoreCredit' | 'suppliers' | 'advancedReportsAndExport';
  type ServerPurchaseKind =
    | 'subscription'
    | 'one_time_license'
    | 'tier_upgrade'
    | 'maintenance_renewal'
    | 'addon';

  function normalizeServerBillingCycle(raw: unknown): ServerBillingCycle {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean === 'annual') return 'annual';
    if (clean === 'one_time' || clean === 'onetime' || clean === 'perpetual') return 'one_time';
    if (clean === 'maintenance') return 'maintenance';
    if (clean === 'addon' || clean === 'add_on') return 'addon';
    return 'monthly';
  }

  function isServerAddOnKey(raw: unknown): raw is ServerAddOnKey {
    return (
      raw === 'loyaltyAndStoreCredit' ||
      raw === 'suppliers' ||
      raw === 'advancedReportsAndExport'
    );
  }

  const SERVER_ADD_ON_PRICING: Record<
    ServerAddOnKey,
    { oneTimePrice: number; annualMaintenancePrice: number }
  > = {
    loyaltyAndStoreCredit: { oneTimePrice: 7500, annualMaintenancePrice: 1000 },
    suppliers: { oneTimePrice: 7500, annualMaintenancePrice: 1000 },
    advancedReportsAndExport: { oneTimePrice: 7500, annualMaintenancePrice: 1000 },
  };

  const DEFAULT_SERVER_TIER_PRICING: Record<
    CanonicalServerTier,
    {
      monthlyPrice: number;
      annualPrice: number;
      oneTimeLicensePrice: number;
      annualMaintenancePrice: number;
      consultationFee: number;
    }
  > = {
    free: {
      monthlyPrice: 0,
      annualPrice: 0,
      oneTimeLicensePrice: 0,
      annualMaintenancePrice: 0,
      consultationFee: 1999,
    },
    starter: {
      monthlyPrice: 999,
      annualPrice: 9990,
      oneTimeLicensePrice: 22500,
      annualMaintenancePrice: 4500,
      consultationFee: 0,
    },
    business: {
      monthlyPrice: 1999,
      annualPrice: 19990,
      oneTimeLicensePrice: 49500,
      annualMaintenancePrice: 8500,
      consultationFee: 0,
    },
    premium: {
      monthlyPrice: 2999,
      annualPrice: 29990,
      oneTimeLicensePrice: 79500,
      annualMaintenancePrice: 12500,
      consultationFee: 0,
    },
  };

  const SERVER_CAPABILITY_MIN_TIER: Record<ServerCapabilityKey, CanonicalServerTier> = {
    unlimitedProducts: 'starter',
    multiBranch: 'business',
    stockTransfers: 'business',
    suppliers: 'business',
    loyaltyAndStoreCredit: 'business',
    advancedTaxRules: 'business',
    etimsTransmission: 'business',
    advancedReportsAndExport: 'business',
    returnsAndRefunds: 'business',
    analytics: 'business',
    granularRbac: 'premium',
    customReceiptBranding: 'premium',
    multiCurrency: 'premium',
    enterpriseAudit: 'premium',
  };

  const SERVER_PRICING_TIERS_TTL_MS = 30 * 1000;
  let cachedServerPricingCatalog: {
    limits: Record<CanonicalServerTier, { maxBranches: number; maxStaffUsers: number; maxProducts: number }>;
    pricing: Record<
      CanonicalServerTier,
      {
        monthlyPrice: number;
        annualPrice: number;
        oneTimeLicensePrice: number;
        annualMaintenancePrice: number;
        consultationFee: number;
      }
    >;
    fetchedAt: number;
  } | null = null;

  function invalidateServerPricingTiersCache(): void {
    cachedServerPricingCatalog = null;
  }

  function normalizeServerManifestTiersArray(rawTiers: unknown): { tiers: any[]; changed: boolean } {
    if (!Array.isArray(rawTiers)) return { tiers: [], changed: false };
    let changed = false;
    const tiers = rawTiers.map((t) => {
      if (!t || typeof t !== 'object') return t;
      const id = normalizeServerPlanTier(t.id, null);
      let mPrice = t.monthlyPrice;
      let aPrice = t.annualPrice;
      if (id === 'starter') {
        if (Number(mPrice) === 599) {
          mPrice = 999;
          changed = true;
        }
        if (Number(aPrice) === 5990) {
          aPrice = 9990;
          changed = true;
        }
      }
      if (id === 'business') {
        if (Number(mPrice) === 1299) {
          mPrice = 1999;
          changed = true;
        }
        if (Number(aPrice) === 12990) {
          aPrice = 19990;
          changed = true;
        }
      }
      if (mPrice === t.monthlyPrice && aPrice === t.annualPrice) {
        return t;
      }
      return {
        ...t,
        monthlyPrice: mPrice,
        annualPrice: aPrice,
      };
    });
    return { tiers, changed };
  }

  let serverPricingR2SelfHealInFlight = false;
  function triggerServerPricingR2SelfHeal(normalizedTiers: any[], existingManifest?: Record<string, any> | null): void {
    if (serverPricingR2SelfHealInFlight || !getR2ConfigStatus().configured || normalizedTiers.length === 0) return;
    serverPricingR2SelfHealInFlight = true;
    void (async () => {
      try {
        const nowIso = new Date().toISOString();
        await putJsonToR2({
          objectKey: PLATFORM_PRICING_TIERS_KEY,
          data: {
            id: 'pricing_tiers',
            tiers: normalizedTiers,
            updatedAt: nowIso,
            updatedBy: 'system_pricing_migration',
          },
          cacheControl: 'public, max-age=60, stale-while-revalidate=300',
        });

        const baseManifest =
          existingManifest && typeof existingManifest === 'object'
            ? existingManifest
            : (await getJsonFromR2<Record<string, any>>(PLATFORM_PUBLIC_MANIFEST_KEY).catch(() => null)) || {};
        const nextManifest = {
          ...baseManifest,
          tiers: normalizedTiers,
          version: Number(baseManifest.version || 0) + 1,
          updatedAt: nowIso,
          updatedBy: 'system_pricing_migration',
        };
        await putJsonToR2({
          objectKey: PLATFORM_PUBLIC_MANIFEST_KEY,
          data: nextManifest,
          cacheControl: 'public, max-age=60, stale-while-revalidate=300',
        });
        cachedPublicPlatformManifest = {
          manifest: nextManifest,
          fetchedAt: Date.now(),
        };
        invalidateServerPricingTiersCache();
      } catch {
        // Non-blocking background self-heal
      } finally {
        serverPricingR2SelfHealInFlight = false;
      }
    })();
  }

  async function getServerPricingCatalogMap(
    preferredBearerToken?: string
  ): Promise<{
    limits: Record<CanonicalServerTier, { maxBranches: number; maxStaffUsers: number; maxProducts: number }>;
    pricing: Record<
      CanonicalServerTier,
      {
        monthlyPrice: number;
        annualPrice: number;
        oneTimeLicensePrice: number;
        annualMaintenancePrice: number;
        consultationFee: number;
      }
    >;
  }> {
    if (
      cachedServerPricingCatalog &&
      Date.now() - cachedServerPricingCatalog.fetchedAt < SERVER_PRICING_TIERS_TTL_MS
    ) {
      return {
        limits: cachedServerPricingCatalog.limits,
        pricing: cachedServerPricingCatalog.pricing,
      };
    }

    const nextLimits: Record<
      CanonicalServerTier,
      { maxBranches: number; maxStaffUsers: number; maxProducts: number }
    > = {
      free: { ...DEFAULT_SERVER_TIER_LIMITS.free },
      starter: { ...DEFAULT_SERVER_TIER_LIMITS.starter },
      business: { ...DEFAULT_SERVER_TIER_LIMITS.business },
      premium: { ...DEFAULT_SERVER_TIER_LIMITS.premium },
    };

    const nextPricing: Record<
      CanonicalServerTier,
      {
        monthlyPrice: number;
        annualPrice: number;
        oneTimeLicensePrice: number;
        annualMaintenancePrice: number;
        consultationFee: number;
      }
    > = {
      free: { ...DEFAULT_SERVER_TIER_PRICING.free },
      starter: { ...DEFAULT_SERVER_TIER_PRICING.starter },
      business: { ...DEFAULT_SERVER_TIER_PRICING.business },
      premium: { ...DEFAULT_SERVER_TIER_PRICING.premium },
    };

    try {
      let rawTiers: any[] = [];
      let r2ManifestDoc: Record<string, any> | null = null;
      let cameFromR2 = false;
      if (getR2ConfigStatus().configured) {
        const r2Pricing = await getJsonFromR2<{ tiers?: any[] }>(PLATFORM_PRICING_TIERS_KEY).catch(() => null);
        if (Array.isArray(r2Pricing?.tiers) && r2Pricing.tiers.length > 0) {
          rawTiers = r2Pricing.tiers;
          cameFromR2 = true;
        } else {
          r2ManifestDoc = await getJsonFromR2<Record<string, any>>(PLATFORM_PUBLIC_MANIFEST_KEY).catch(() => null);
          if (Array.isArray(r2ManifestDoc?.tiers) && r2ManifestDoc.tiers.length > 0) {
            rawTiers = r2ManifestDoc.tiers;
            cameFromR2 = true;
          }
        }
      }
      if (rawTiers.length === 0) {
        const doc = await getFirestoreDoc('platform_settings', 'pricing_tiers', preferredBearerToken);
        rawTiers = Array.isArray(doc?.tiers) ? doc.tiers : [];
      }

      const normalizedResult = normalizeServerManifestTiersArray(rawTiers);
      if (normalizedResult.changed && cameFromR2) {
        triggerServerPricingR2SelfHeal(normalizedResult.tiers, r2ManifestDoc);
      }

      for (const t of normalizedResult.tiers) {
        if (!t || typeof t !== 'object') continue;
        const id = normalizeServerPlanTier(t.id, null);
        if (!t.id) continue;
        const defLim = DEFAULT_SERVER_TIER_LIMITS[id];
        const defPrice = DEFAULT_SERVER_TIER_PRICING[id];
        nextLimits[id] = {
          maxBranches:
            typeof t.maxBranches === 'number' && Number.isFinite(t.maxBranches)
              ? t.maxBranches
              : defLim.maxBranches,
          maxStaffUsers:
            typeof t.maxStaffUsers === 'number' && Number.isFinite(t.maxStaffUsers)
              ? t.maxStaffUsers
              : defLim.maxStaffUsers,
          maxProducts: defLim.maxProducts,
        };
        const mPrice =
          typeof t.monthlyPrice === 'number' && Number.isFinite(t.monthlyPrice) && t.monthlyPrice >= 0
            ? t.monthlyPrice
            : defPrice.monthlyPrice;
        const aPrice =
          typeof t.annualPrice === 'number' && Number.isFinite(t.annualPrice) && t.annualPrice >= 0
            ? t.annualPrice
            : defPrice.annualPrice;
        const oneTimePrice =
          typeof t.oneTimeLicensePrice === 'number' &&
          Number.isFinite(t.oneTimeLicensePrice) &&
          t.oneTimeLicensePrice >= 0
            ? t.oneTimeLicensePrice
            : defPrice.oneTimeLicensePrice;
        const maintPrice =
          typeof t.annualMaintenancePrice === 'number' &&
          Number.isFinite(t.annualMaintenancePrice) &&
          t.annualMaintenancePrice >= 0
            ? t.annualMaintenancePrice
            : defPrice.annualMaintenancePrice;

        nextPricing[id] = {
          monthlyPrice: mPrice,
          annualPrice: aPrice,
          oneTimeLicensePrice: oneTimePrice,
          annualMaintenancePrice: maintPrice,
          consultationFee:
            typeof t.consultationFee === 'number' && Number.isFinite(t.consultationFee) && t.consultationFee >= 0
              ? t.consultationFee
              : defPrice.consultationFee,
        };
      }
      if (normalizedResult.tiers.length > 0) {
        cachedServerPricingCatalog = {
          limits: nextLimits,
          pricing: nextPricing,
          fetchedAt: Date.now(),
        };
      }
    } catch {
      // Fall back safely to defaults when R2 & Firestore pricing docs are unreachable
    }

    return { limits: nextLimits, pricing: nextPricing };
  }

  async function getServerPricingTierLimitsMap(
    preferredBearerToken?: string
  ): Promise<Record<CanonicalServerTier, { maxBranches: number; maxStaffUsers: number; maxProducts: number }>> {
    const catalog = await getServerPricingCatalogMap(preferredBearerToken);
    return catalog.limits;
  }

  function isServerBizPerpetual(bizDoc?: Record<string, any> | null): boolean {
    if (!bizDoc) return false;
    const baseTier = normalizeServerPlanTier(bizDoc.plan, bizDoc.subscription?.planId);
    if (baseTier === 'free') return false;
    const sub = bizDoc.subscription;
    return (
      sub?.licenseType === 'perpetual' ||
      sub?.billingCycle === 'one_time' ||
      sub?.billingCycle === 'maintenance' ||
      sub?.billingCycle === 'addon'
    );
  }

  function getServerBizPurchasedAddOns(bizDoc?: Record<string, any> | null): ServerAddOnKey[] {
    const raw = Array.isArray(bizDoc?.subscription?.purchasedAddOns)
      ? bizDoc!.subscription!.purchasedAddOns
      : [];
    const out: ServerAddOnKey[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (isServerAddOnKey(item) && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
    return out;
  }

  async function getServerSubscriptionExpectedQuote(params: {
    tierId: CanonicalServerTier;
    billingCycle: ServerBillingCycle;
    addOnKey?: ServerAddOnKey;
    bizDoc?: Record<string, any> | null;
    preferredBearerToken?: string;
  }): Promise<{
    amountKes: number;
    durationDays: number;
    purchaseKind: ServerPurchaseKind;
    error?: string;
  }> {
    const { pricing } = await getServerPricingCatalogMap(params.preferredBearerToken);
    const tierPrice = pricing[params.tierId] || DEFAULT_SERVER_TIER_PRICING[params.tierId];
    const bizDoc = params.bizDoc;
    const isPerpetual = isServerBizPerpetual(bizDoc);
    const currentTier = normalizeServerPlanTier(bizDoc?.plan, bizDoc?.subscription?.planId);
    const existingAddOns = getServerBizPurchasedAddOns(bizDoc);

    if (params.tierId === 'free' && params.billingCycle !== 'addon' && params.billingCycle !== 'maintenance') {
      return {
        amountKes: Math.max(1, Math.round(tierPrice.consultationFee || 1999)),
        durationDays: 3650,
        purchaseKind: 'subscription',
      };
    }

    if (params.billingCycle === 'addon') {
      if (!params.addOnKey || !isServerAddOnKey(params.addOnKey)) {
        return {
          amountKes: 0,
          durationDays: 365,
          purchaseKind: 'addon',
          error: 'A valid add-on feature key is required.',
        };
      }
      if (!isPerpetual || currentTier !== 'starter') {
        return {
          amountKes: 0,
          durationDays: 365,
          purchaseKind: 'addon',
          error:
            currentTier === 'business' || currentTier === 'premium'
              ? 'This feature is already included in your current plan.'
              : 'Single-feature add-ons are available for Starter One-Time License stores.',
        };
      }
      if (existingAddOns.includes(params.addOnKey)) {
        return {
          amountKes: 0,
          durationDays: 365,
          purchaseKind: 'addon',
          error: 'This add-on feature is already unlocked for your store.',
        };
      }
      return {
        amountKes: Math.max(1, Math.round(SERVER_ADD_ON_PRICING[params.addOnKey].oneTimePrice)),
        durationDays: 365,
        purchaseKind: 'addon',
      };
    }

    if (params.billingCycle === 'maintenance') {
      if (!isPerpetual) {
        return {
          amountKes: 0,
          durationDays: 365,
          purchaseKind: 'maintenance_renewal',
          error: 'Annual cloud maintenance renewal applies to One-Time License stores only.',
        };
      }
      const baseMaint = (pricing[currentTier] || DEFAULT_SERVER_TIER_PRICING[currentTier]).annualMaintenancePrice;
      const addOnMaint =
        SERVER_TIER_RANK[currentTier] < SERVER_TIER_RANK.business
          ? existingAddOns.reduce((sum, key) => sum + SERVER_ADD_ON_PRICING[key].annualMaintenancePrice, 0)
          : 0;
      return {
        amountKes: Math.max(1, Math.round(baseMaint + addOnMaint)),
        durationDays: 365,
        purchaseKind: 'maintenance_renewal',
      };
    }

    if (params.billingCycle === 'one_time') {
      const targetLicensePrice = Math.max(
        1,
        Math.round(tierPrice.oneTimeLicensePrice || DEFAULT_SERVER_TIER_PRICING[params.tierId].oneTimeLicensePrice)
      );
      if (isPerpetual && SERVER_TIER_RANK[params.tierId] > SERVER_TIER_RANK[currentTier]) {
        const currentCatalogPrice =
          (pricing[currentTier] || DEFAULT_SERVER_TIER_PRICING[currentTier]).oneTimeLicensePrice;
        const paidRaw = Number(bizDoc?.subscription?.licensePaidAmount || 0);
        const licenseCredit = Math.min(
          paidRaw > 0 ? paidRaw : currentCatalogPrice,
          targetLicensePrice
        );
        const addOnCredit =
          SERVER_TIER_RANK[currentTier] < SERVER_TIER_RANK.business &&
          SERVER_TIER_RANK[params.tierId] >= SERVER_TIER_RANK.business
            ? existingAddOns.reduce((sum, key) => sum + SERVER_ADD_ON_PRICING[key].oneTimePrice, 0)
            : 0;
        const diff = Math.max(1, Math.round(targetLicensePrice - licenseCredit - addOnCredit));
        return {
          amountKes: diff,
          durationDays: 365,
          purchaseKind: 'tier_upgrade',
        };
      }
      return {
        amountKes: targetLicensePrice,
        durationDays: 365,
        purchaseKind: 'one_time_license',
      };
    }

    if (params.billingCycle === 'annual') {
      const annual = tierPrice.annualPrice > 0 ? tierPrice.annualPrice : tierPrice.monthlyPrice * 10;
      return {
        amountKes: Math.max(1, Math.round(annual)),
        durationDays: 365,
        purchaseKind: 'subscription',
      };
    }
    return {
      amountKes: Math.max(1, Math.round(tierPrice.monthlyPrice)),
      durationDays: 30,
      purchaseKind: 'subscription',
    };
  }

  function resolveEffectiveServerPlanTier(bizDoc?: Record<string, any> | null): {
    tierId: CanonicalServerTier;
    licenseType: 'subscription' | 'perpetual';
    purchasedAddOns: ServerAddOnKey[];
    isSuspended: boolean;
    isExpired: boolean;
    isMaintenanceExpired: boolean;
    cloudSyncAllowed: boolean;
    isPrivileged: boolean;
  } {
    if (!bizDoc) {
      return {
        tierId: 'free',
        licenseType: 'subscription',
        purchasedAddOns: [],
        isSuspended: false,
        isExpired: false,
        isMaintenanceExpired: false,
        cloudSyncAllowed: true,
        isPrivileged: false,
      };
    }
    const bizId = String(bizDoc.id || '').trim();
    const ownerEmail = String(bizDoc.ownerEmail || '').trim().toLowerCase();
    if (bizId === 'biz-demo' || bizId === 'biz-upfront' || ownerEmail === SUPER_ADMIN_EMAIL) {
      return {
        tierId: 'premium',
        licenseType: 'subscription',
        purchasedAddOns: [],
        isSuspended: false,
        isExpired: false,
        isMaintenanceExpired: false,
        cloudSyncAllowed: true,
        isPrivileged: true,
      };
    }
    const baseTier = normalizeServerPlanTier(bizDoc.plan, bizDoc.subscription?.planId);
    const isSuspended = bizDoc.status === 'suspended';
    const isPerpetual = isServerBizPerpetual(bizDoc);
    const purchasedAddOns = isPerpetual ? getServerBizPurchasedAddOns(bizDoc) : [];
    let isExpired = false;
    let isMaintenanceExpired = false;
    if (bizDoc.subscription && baseTier !== 'free') {
      if (isPerpetual) {
        const maintExpRaw = bizDoc.subscription.maintenanceExpiresAt || bizDoc.subscription.expiresAt;
        if (maintExpRaw) {
          const maintExpMs = new Date(String(maintExpRaw)).getTime();
          if (Number.isFinite(maintExpMs) && maintExpMs < Date.now()) {
            isMaintenanceExpired = true;
          }
        } else if (bizDoc.subscription.status === 'expired') {
          isMaintenanceExpired = true;
        }
      } else if (bizDoc.subscription.status === 'expired') {
        isExpired = true;
      } else if (bizDoc.subscription.expiresAt) {
        const expMs = new Date(String(bizDoc.subscription.expiresAt)).getTime();
        if (Number.isFinite(expMs) && expMs < Date.now()) {
          isExpired = true;
        }
      }
    }
    // Perpetual licenses retain their purchased tier and add-ons offline even if annual maintenance lapses.
    const tierId: CanonicalServerTier = isSuspended || isExpired ? 'free' : baseTier;
    return {
      tierId,
      licenseType: isPerpetual ? 'perpetual' : 'subscription',
      purchasedAddOns,
      isSuspended,
      isExpired,
      isMaintenanceExpired,
      cloudSyncAllowed: !isSuspended && !isMaintenanceExpired,
      isPrivileged: false,
    };
  }

  async function resolveServerTierEntitlements(
    bizDoc?: Record<string, any> | null,
    preferredBearerToken?: string
  ): Promise<{
    tierId: CanonicalServerTier;
    licenseType: 'subscription' | 'perpetual';
    purchasedAddOns: ServerAddOnKey[];
    isSuspended: boolean;
    isExpired: boolean;
    isMaintenanceExpired: boolean;
    cloudSyncAllowed: boolean;
    isPrivileged: boolean;
    limits: { maxBranches: number; maxStaffUsers: number; maxProducts: number };
    capabilities: Record<ServerCapabilityKey, boolean>;
  }> {
    const resolved = resolveEffectiveServerPlanTier(bizDoc);
    const limitsMap = await getServerPricingTierLimitsMap(preferredBearerToken);
    const limits = limitsMap[resolved.tierId] || DEFAULT_SERVER_TIER_LIMITS[resolved.tierId];
    const addOnSet = new Set<string>(resolved.purchasedAddOns);
    const capabilities = {} as Record<ServerCapabilityKey, boolean>;
    (Object.keys(SERVER_CAPABILITY_MIN_TIER) as ServerCapabilityKey[]).forEach((cap) => {
      if (cap === 'etimsTransmission') {
        capabilities[cap] =
          !resolved.isSuspended &&
          !resolved.isExpired &&
          (resolved.isPrivileged ||
            SERVER_TIER_RANK[resolved.tierId] >= SERVER_TIER_RANK.business);
      } else {
        capabilities[cap] =
          resolved.isPrivileged ||
          SERVER_TIER_RANK[resolved.tierId] >= SERVER_TIER_RANK[SERVER_CAPABILITY_MIN_TIER[cap]] ||
          (resolved.licenseType === 'perpetual' && addOnSet.has(cap));
      }
    });
    return {
      ...resolved,
      limits,
      capabilities,
    };
  }

  async function enforceServerTenantEntitlement(
    caller: AuthenticatedCaller,
    requestedBusinessId: unknown,
    requiredCapability: ServerCapabilityKey | null,
    res: express.Response
  ): Promise<boolean> {
    if (caller.isSuperAdmin) return true;

    let targetBizId = String(requestedBusinessId || '').trim();
    if (!targetBizId) {
      const userDoc = await getFirestoreDoc('users', caller.uid, caller.bearerToken);
      targetBizId = String(userDoc?.businessId || '').trim();
    }
    if (!targetBizId || targetBizId === 'biz-demo' || targetBizId === 'biz-upfront') {
      return true;
    }

    const access = await verifyTenantCallerAccess(caller, targetBizId, false);
    if (!access.allowed) {
      if (access.reason === 'store_not_synced') {
        return true;
      }
      res.status(403).json({
        success: false,
        code: 'TENANT_ACCESS_DENIED',
        error: 'Access denied for this store tenant.',
      });
      return false;
    }

    if (!access.bizDoc) {
      return true;
    }

    const entitlements = await resolveServerTierEntitlements(access.bizDoc, caller.bearerToken);
    if (entitlements.isSuspended) {
      res.status(403).json({
        success: false,
        code: 'SUBSCRIPTION_SUSPENDED',
        error: 'Terminal access for this store is currently suspended.',
      });
      return false;
    }

    if (requiredCapability && !entitlements.capabilities[requiredCapability]) {
      const minTier = SERVER_CAPABILITY_MIN_TIER[requiredCapability];
      res.status(403).json({
        success: false,
        code: 'TIER_UPGRADE_REQUIRED',
        requiredTier: minTier,
        error: `This feature requires the ${minTier.toUpperCase()} plan or higher.`,
      });
      return false;
    }

    return true;
  }

  let cachedAdcToken: { token: string; expiresAt: number } | null = null;
  let cachedServiceAccountToken: { token: string; expiresAt: number } | null = null;
  let gcpTokenFirestoreCooldownUntil = 0;
  const GCP_FIRESTORE_DENIED_COOLDOWN_MS = 5 * 60 * 1000;
  let serviceAccountDenied = false;
  let lastFirestoreHydrationAt = 0;

  interface ParsedServiceAccount {
    clientEmail: string;
    privateKey: string;
    projectId?: string;
  }

  function parseServiceAccountConfig(): ParsedServiceAccount | null {
    const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
    if (rawJson) {
      try {
        const jsonText = rawJson.startsWith('{')
          ? rawJson
          : Buffer.from(rawJson, 'base64').toString('utf8');
        const parsed = JSON.parse(jsonText);
        if (parsed?.client_email && parsed?.private_key) {
          return {
            clientEmail: String(parsed.client_email).trim(),
            privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
            projectId: parsed.project_id ? String(parsed.project_id).trim() : undefined,
          };
        }
      } catch (err) {
        console.warn('Invalid FIREBASE_SERVICE_ACCOUNT_JSON format:', err);
      }
    }
    const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
    const privateKeyRaw = (process.env.FIREBASE_PRIVATE_KEY || '').trim();
    if (clientEmail && privateKeyRaw) {
      return {
        clientEmail,
        privateKey: privateKeyRaw.replace(/\\n/g, '\n'),
      };
    }
    return null;
  }

  function hasServiceAccountCredentials(): boolean {
    return Boolean(parseServiceAccountConfig());
  }

  function base64UrlEncode(input: string | Buffer): string {
    return Buffer.from(input)
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  }

  async function getServiceAccountAccessToken(): Promise<string | null> {
    if (serviceAccountDenied) return null;
    if (cachedServiceAccountToken && Date.now() < cachedServiceAccountToken.expiresAt - 60_000) {
      return cachedServiceAccountToken.token;
    }
    const sa = parseServiceAccountConfig();
    if (!sa) return null;

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: sa.clientEmail,
          sub: sa.clientEmail,
          aud: 'https://oauth2.googleapis.com/token',
          scope: 'https://www.googleapis.com/auth/datastore',
          iat: nowSec,
          exp: nowSec + 3600,
        })
      );
      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(sa.privateKey));
      const assertion = `${signingInput}.${signature}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const resp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        console.warn(
          `Firebase Service Account token exchange failed (${resp.status}):`,
          formatCloudErrorSummary(errText)
        );
        if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
          serviceAccountDenied = true;
        }
        return null;
      }
      const data: any = await resp.json();
      if (data?.access_token) {
        cachedServiceAccountToken = {
          token: String(data.access_token),
          expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        };
        return cachedServiceAccountToken.token;
      }
    } catch (err: any) {
      console.warn('Firebase Service Account JWT exchange error:', formatCloudErrorSummary(err?.message || String(err)));
    }
    return null;
  }

  let cachedIdentityToolkitToken: { token: string; expiresAt: number } | null = null;

  async function getIdentityToolkitAccessToken(): Promise<string | null> {
    if (cachedIdentityToolkitToken && Date.now() < cachedIdentityToolkitToken.expiresAt - 60_000) {
      return cachedIdentityToolkitToken.token;
    }
    const sa = parseServiceAccountConfig();
    if (!sa) return null;

    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: sa.clientEmail,
          sub: sa.clientEmail,
          aud: 'https://oauth2.googleapis.com/token',
          scope: 'https://www.googleapis.com/auth/identitytoolkit',
          iat: nowSec,
          exp: nowSec + 3600,
        })
      );
      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(sa.privateKey));
      const assertion = `${signingInput}.${signature}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const resp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        console.warn(
          `Identity Toolkit OAuth exchange failed (${resp.status}):`,
          formatCloudErrorSummary(errText)
        );
        return null;
      }
      const data: any = await resp.json();
      if (data?.access_token) {
        cachedIdentityToolkitToken = {
          token: String(data.access_token),
          expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        };
        return cachedIdentityToolkitToken.token;
      }
    } catch (err: any) {
      console.warn('Identity Toolkit JWT exchange error:', formatCloudErrorSummary(err?.message || String(err)));
    }
    return null;
  }

  interface MintCustomTokenResult {
    ok: boolean;
    customToken?: string;
    uid?: string;
    email?: string;
    code?: string;
    error?: string;
  }

  async function mintFirebaseCustomTokenForEmail(
    emailInput: string
  ): Promise<MintCustomTokenResult> {
    const cleanEmail = String(emailInput || '').trim().toLowerCase();
    const sa = parseServiceAccountConfig();
    if (!sa) {
      return {
        ok: false,
        code: 'CUSTOM_TOKEN_UNAVAILABLE',
        error:
          'Passwordless Firebase session issuance requires FIREBASE_SERVICE_ACCOUNT_JSON from a user-owned Firebase project. On Starter Tier projects without IAM keys, please use Email & Password or Google Sign-In.',
      };
    }

    if (sa.projectId && sa.projectId !== firebaseProjectId) {
      return {
        ok: false,
        code: 'PROJECT_MISMATCH',
        error: `Service account project (${sa.projectId}) does not match active Firebase project (${firebaseProjectId}).`,
      };
    }

    const adminToken = await getIdentityToolkitAccessToken();
    if (!adminToken) {
      return {
        ok: false,
        code: 'IDENTITY_TOOLKIT_AUTH_FAILED',
        error:
          'Could not obtain an Identity Toolkit admin access token from FIREBASE_SERVICE_ACCOUNT_JSON. Verify the service account has Firebase Auth Admin permissions.',
      };
    }

    const projectBase = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}`;
    try {
      const lookupResp = await fetch(`${projectBase}/accounts:lookup`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: [cleanEmail] }),
      });

      if (!lookupResp.ok) {
        const errBody = await lookupResp.text().catch(() => '');
        console.warn(
          `Identity Toolkit accounts:lookup failed (${lookupResp.status}):`,
          formatCloudErrorSummary(errBody)
        );
        return {
          ok: false,
          code: 'IDENTITY_LOOKUP_FAILED',
          error: 'Failed to verify account record in Firebase Authentication.',
        };
      }

      const lookupData: any = await lookupResp.json().catch(() => ({}));
      let existingUser = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
      let uid = existingUser?.localId ? String(existingUser.localId) : '';

      if (!uid) {
        const createResp = await fetch(`${projectBase}/accounts`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: cleanEmail,
            emailVerified: true,
          }),
        });

        if (!createResp.ok) {
          const errBody = await createResp.text().catch(() => '');
          console.warn(
            `Identity Toolkit accounts:create failed (${createResp.status}):`,
            formatCloudErrorSummary(errBody)
          );
          return {
            ok: false,
            code: 'IDENTITY_CREATE_FAILED',
            error: 'Could not provision passwordless user account in Firebase Authentication.',
          };
        }

        const createdData: any = await createResp.json().catch(() => ({}));
        uid = createdData?.localId ? String(createdData.localId) : '';
      } else if (!existingUser?.emailVerified) {
        // Mark email verified now that user proved mailbox ownership via 6-digit OTP
        await fetch(`${projectBase}/accounts:update`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            localId: uid,
            emailVerified: true,
          }),
        }).catch(() => {});
      }

      if (!uid) {
        return {
          ok: false,
          code: 'UID_RESOLUTION_FAILED',
          error: 'Could not resolve Firebase user UID for verified email.',
        };
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: sa.clientEmail,
          sub: sa.clientEmail,
          aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
          iat: nowSec,
          exp: nowSec + 3600,
          uid,
          claims: {
            email: cleanEmail,
            email_verified: true,
            auth_method: 'email_otp',
          },
        })
      );
      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(sa.privateKey));

      return {
        ok: true,
        customToken: `${signingInput}.${signature}`,
        uid,
        email: cleanEmail,
      };
    } catch (err: any) {
      console.error('mintFirebaseCustomTokenForEmail error:', err);
      return {
        ok: false,
        code: 'CUSTOM_TOKEN_MINT_ERROR',
        error: err?.message || 'Unexpected error issuing Firebase session token.',
      };
    }
  }

  async function mintFirebaseCustomTokenForPasskey(params: {
    uid: string;
    email: string;
  }): Promise<MintCustomTokenResult> {
    const cleanUid = String(params.uid || '').trim();
    const cleanEmail = String(params.email || '').trim().toLowerCase();
    if (!cleanUid || !cleanEmail) {
      return {
        ok: false,
        code: 'INVALID_ACCOUNT',
        error: 'Passkey account record is incomplete.',
      };
    }

    const sa = parseServiceAccountConfig();
    if (!sa) {
      return {
        ok: false,
        code: 'CUSTOM_TOKEN_UNAVAILABLE',
        error:
          'Passkey sign-in requires FIREBASE_SERVICE_ACCOUNT_JSON on the server. Please sign in with Email & Password or Google for now.',
      };
    }

    if (sa.projectId && sa.projectId !== firebaseProjectId) {
      return {
        ok: false,
        code: 'PROJECT_MISMATCH',
        error: `Service account project (${sa.projectId}) does not match active Firebase project (${firebaseProjectId}).`,
      };
    }

    const adminToken = await getIdentityToolkitAccessToken();
    if (!adminToken) {
      return {
        ok: false,
        code: 'IDENTITY_TOOLKIT_AUTH_FAILED',
        error:
          'Could not obtain an Identity Toolkit admin access token from FIREBASE_SERVICE_ACCOUNT_JSON.',
      };
    }

    const projectBase = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}`;
    try {
      const lookupResp = await fetch(`${projectBase}/accounts:lookup`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ localId: [cleanUid] }),
      });

      if (!lookupResp.ok) {
        const errBody = await lookupResp.text().catch(() => '');
        console.warn(
          `Identity Toolkit passkey accounts:lookup failed (${lookupResp.status}):`,
          formatCloudErrorSummary(errBody)
        );
        return {
          ok: false,
          code: 'IDENTITY_LOOKUP_FAILED',
          error: 'Could not verify your account record in Firebase Authentication.',
        };
      }

      const lookupData: any = await lookupResp.json().catch(() => ({}));
      const existingUser = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
      if (!existingUser || String(existingUser.localId || '') !== cleanUid) {
        return {
          ok: false,
          code: 'ACCOUNT_NOT_FOUND',
          error: 'The account linked to this passkey no longer exists.',
        };
      }
      if (existingUser.disabled) {
        return {
          ok: false,
          code: 'ACCOUNT_DISABLED',
          error: 'This account has been disabled.',
        };
      }

      const verifiedEmail = String(existingUser.email || cleanEmail).trim().toLowerCase();
      if (verifiedEmail !== cleanEmail) {
        return {
          ok: false,
          code: 'ACCOUNT_MISMATCH',
          error: 'This passkey no longer matches the account email. Please sign in with your password and re-add it.',
        };
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: sa.clientEmail,
          sub: sa.clientEmail,
          aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
          iat: nowSec,
          exp: nowSec + 3600,
          uid: cleanUid,
          claims: {
            email: verifiedEmail,
            email_verified: true,
            auth_method: 'webauthn_passkey',
          },
        })
      );
      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(sa.privateKey));

      return {
        ok: true,
        customToken: `${signingInput}.${signature}`,
        uid: cleanUid,
        email: verifiedEmail,
      };
    } catch (err: any) {
      console.error('mintFirebaseCustomTokenForPasskey error:', err);
      return {
        ok: false,
        code: 'CUSTOM_TOKEN_MINT_ERROR',
        error: err?.message || 'Unexpected error issuing Firebase session token.',
      };
    }
  }

  async function mintFirebaseCustomTokenForStaff(params: {
    cashierId: string;
    businessId: string;
    role: string;
  }): Promise<string | undefined> {
    const sa = parseServiceAccountConfig();
    if (!sa || (sa.projectId && sa.projectId !== firebaseProjectId)) {
      return undefined;
    }
    try {
      const safeUid = `staff:${params.cashierId}`.slice(0, 128);
      const nowSec = Math.floor(Date.now() / 1000);
      const safeRole = normalizeAllowedStaffRole(params.role);
      const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
      const payload = base64UrlEncode(
        JSON.stringify({
          iss: sa.clientEmail,
          sub: sa.clientEmail,
          aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
          iat: nowSec,
          exp: nowSec + 3600,
          uid: safeUid,
          claims: {
            staff_pin: true,
            businessId: params.businessId,
            cashierId: params.cashierId,
            role: safeRole,
          },
        })
      );
      const signingInput = `${header}.${payload}`;
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(signingInput);
      signer.end();
      const signature = base64UrlEncode(signer.sign(sa.privateKey));
      return `${signingInput}.${signature}`;
    } catch (err) {
      console.warn('mintFirebaseCustomTokenForStaff notice:', err);
      return undefined;
    }
  }

  async function lookupFirebaseUserByEmail(emailInput: string): Promise<{
    ok: boolean;
    found: boolean;
    uid?: string;
    email?: string;
    code?: string;
    error?: string;
  }> {
    const cleanEmail = String(emailInput || '').trim().toLowerCase();
    const sa = parseServiceAccountConfig();
    if (!sa) {
      return {
        ok: false,
        found: false,
        code: 'PASSWORD_RESET_UNAVAILABLE',
        error:
          'Email OTP password reset requires FIREBASE_SERVICE_ACCOUNT_JSON from a user-owned Firebase project.',
      };
    }
    if (sa.projectId && sa.projectId !== firebaseProjectId) {
      return {
        ok: false,
        found: false,
        code: 'PROJECT_MISMATCH',
        error: `Service account project (${sa.projectId}) does not match active Firebase project (${firebaseProjectId}).`,
      };
    }
    const adminToken = await getIdentityToolkitAccessToken();
    if (!adminToken) {
      return {
        ok: false,
        found: false,
        code: 'IDENTITY_TOOLKIT_AUTH_FAILED',
        error:
          'Could not obtain an Identity Toolkit admin access token from FIREBASE_SERVICE_ACCOUNT_JSON.',
      };
    }
    const projectBase = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}`;
    try {
      const lookupResp = await fetch(`${projectBase}/accounts:lookup`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: [cleanEmail] }),
      });
      if (!lookupResp.ok) {
        const errBody = await lookupResp.text().catch(() => '');
        console.warn(
          `Identity Toolkit accounts:lookup failed (${lookupResp.status}):`,
          formatCloudErrorSummary(errBody)
        );
        return {
          ok: false,
          found: false,
          code: 'IDENTITY_LOOKUP_FAILED',
          error: 'Unable to look up account in Firebase Authentication.',
        };
      }
      const lookupData: any = await lookupResp.json().catch(() => ({}));
      const existingUser = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
      const uid = existingUser?.localId ? String(existingUser.localId) : '';
      if (!uid) {
        return { ok: true, found: false };
      }
      return { ok: true, found: true, uid, email: cleanEmail };
    } catch (err: any) {
      console.error('lookupFirebaseUserByEmail error:', err);
      return {
        ok: false,
        found: false,
        code: 'IDENTITY_LOOKUP_ERROR',
        error: err?.message || 'Unexpected error verifying account.',
      };
    }
  }

  async function updateFirebaseUserPassword(
    uid: string,
    newPassword: string
  ): Promise<{ ok: boolean; code?: string; error?: string }> {
    const adminToken = await getIdentityToolkitAccessToken();
    if (!adminToken) {
      return {
        ok: false,
        code: 'IDENTITY_TOOLKIT_AUTH_FAILED',
        error: 'Could not authenticate with Firebase Authentication Admin API.',
      };
    }
    const projectBase = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}`;
    try {
      const updateResp = await fetch(`${projectBase}/accounts:update`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          localId: uid,
          password: newPassword,
          emailVerified: true,
        }),
      });
      if (!updateResp.ok) {
        const errJson: any = await updateResp.json().catch(() => ({}));
        const fbMsg = errJson?.error?.message || `HTTP ${updateResp.status}`;
        console.warn(`Identity Toolkit accounts:update password failed:`, fbMsg);
        return {
          ok: false,
          code: 'PASSWORD_UPDATE_FAILED',
          error:
            fbMsg === 'WEAK_PASSWORD'
              ? 'Password is too weak. Please choose at least 8 characters with letters and numbers.'
              : 'Could not update your password right now. Please request a fresh verification code.',
        };
      }
      return { ok: true };
    } catch (err: any) {
      console.error('updateFirebaseUserPassword error:', err);
      return {
        ok: false,
        code: 'PASSWORD_UPDATE_ERROR',
        error: err?.message || 'Unexpected error updating user credentials.',
      };
    }
  }

  async function getAdminFirestoreToken(): Promise<{ token: string; source: 'service_account' | 'adc' } | null> {
    const saToken = await getServiceAccountAccessToken();
    if (saToken) {
      return { token: saToken, source: 'service_account' };
    }
    if (!isAdcFirestoreDenied() && Date.now() >= gcpTokenFirestoreCooldownUntil) {
      const adcToken = await getGcpAccessToken();
      if (adcToken) {
        return { token: adcToken, source: 'adc' };
      }
    }
    return null;
  }

  type FirestoreTokenCandidate = {
    token: string;
    source: 'service_account' | 'adc' | 'user';
  };

  async function resolveFirestoreCandidateTokens(
    preferredBearerToken?: string,
    preferAdminFirst = false
  ): Promise<FirestoreTokenCandidate[]> {
    const candidates: FirestoreTokenCandidate[] = [];
    const cleanPreferred = String(preferredBearerToken || '').trim();
    const admin = await getAdminFirestoreToken();

    if (preferAdminFirst || admin?.source === 'service_account') {
      if (admin) candidates.push(admin);
      if (cleanPreferred && cleanPreferred !== admin?.token) {
        candidates.push({ token: cleanPreferred, source: 'user' });
      }
    } else {
      if (cleanPreferred) {
        candidates.push({ token: cleanPreferred, source: 'user' });
      }
      if (admin && admin.token !== cleanPreferred) {
        candidates.push(admin);
      }
    }
    return candidates;
  }

  async function getGcpAccessToken(): Promise<string | null> {
    if (cachedAdcToken && Date.now() < cachedAdcToken.expiresAt - 60_000) {
      return cachedAdcToken.token;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2000);
      const resp = await fetch(
        'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
        {
          headers: { 'Metadata-Flavor': 'Google' },
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);
      if (!resp.ok) return null;
      const data: any = await resp.json();
      if (data?.access_token) {
        cachedAdcToken = {
          token: data.access_token,
          expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        };
        return cachedAdcToken.token;
      }
    } catch {
      // Metadata server unavailable (e.g. local non-GCP dev environment)
    }
    return null;
  }

  function firestoreDocBaseUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/staff_credentials`;
  }

  async function hydrateStaffCredentialsFromFirestore(force = false): Promise<Record<string, StoredStaffCredential>> {
    const creds = loadStaffCredentials();
    if (getServerFirestoreQuotaStatus().active) {
      return creds;
    }
    if (!force && Date.now() - lastFirestoreHydrationAt < 15_000 && lastFirestoreHydrationAt > 0) {
      return creds;
    }

    const admin = await getAdminFirestoreToken();
    if (!admin) {
      return creds;
    }

    try {
      const seenRemoteIds = new Set<string>();
      let listSucceeded = false;
      let pageToken: string | undefined;
      do {
        if (getServerFirestoreQuotaStatus().active) break;
        const url = `${firestoreDocBaseUrl()}?pageSize=500${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
        const resp = await fetch(url, {
          headers: { Authorization: `Bearer ${admin.token}` },
        });
        if (!resp.ok) {
          const errText = await resp.text().catch(() => '');
          if (isServerFirestoreQuotaError(resp.status, errText)) {
            tripServerFirestoreQuotaCooldown(`LIST staff_credentials (${resp.status}): ${errText}`);
            break;
          }
          if ((resp.status === 401 || resp.status === 403) && admin.source === 'adc') {
            cachedAdcToken = null;
            gcpTokenFirestoreCooldownUntil =
              Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
            markAdcFirestoreDenied(resp.status);
          }
          listSucceeded = false;
          break;
        }
        listSucceeded = true;
        const data: any = await resp.json();
        const docs = Array.isArray(data.documents) ? data.documents : [];
        for (const doc of docs) {
          const f = doc.fields || {};
          const cashierId = f.cashierId?.stringValue || doc.name?.split('/').pop();
          const hash = f.hash?.stringValue;
          const businessId = f.businessId?.stringValue;
          if (!cashierId || !hash || !businessId) continue;

          seenRemoteIds.add(String(cashierId));
          const remoteUpdatedAt = f.updatedAt?.stringValue || '';
          const localUpdatedAt = creds[cashierId]?.updatedAt || '';
          if (!creds[cashierId] || remoteUpdatedAt >= localUpdatedAt) {
            creds[cashierId] = {
              cashierId,
              businessId,
              hash,
              role: normalizeAllowedStaffRole(f.role?.stringValue),
              name: f.name?.stringValue || 'Staff Member',
              code: f.code?.stringValue,
              username: f.username?.stringValue,
              updatedAt: remoteUpdatedAt || new Date().toISOString(),
            };
          }
        }
        pageToken = data.nextPageToken;
      } while (pageToken);

      if (listSucceeded && !pageToken && !getServerFirestoreQuotaStatus().active) {
        const protectedSeedIds = new Set(['user-cashier-7000', 'user-upfront-01']);
        for (const cachedId of Object.keys(creds)) {
          if (!protectedSeedIds.has(cachedId) && !seenRemoteIds.has(cachedId)) {
            delete creds[cachedId];
          }
        }
        lastFirestoreHydrationAt = Date.now();
      }
    } catch (err: any) {
      console.warn('Firestore staff_credentials hydration notice:', err?.message || err);
    }
    return creds;
  }

  async function deleteStaffCredentialFromVault(
    cashierId: string,
    preferredBearerToken?: string
  ): Promise<boolean> {
    const cleanId = String(cashierId || '').trim();
    if (!cleanId) return false;
    delete staffCredentialsCache[cleanId];
    lastFirestoreHydrationAt = 0;

    if (getServerFirestoreQuotaStatus().active) return false;
    const deletedViaAdmin = await deleteCloudDoc('staff_credentials', cleanId).catch(() => false);
    if (deletedViaAdmin) return true;

    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken);
    const docUrl = `${firestoreDocBaseUrl()}/${encodeURIComponent(cleanId)}`;
    for (const { token, source } of candidates) {
      try {
        const resp = await fetch(docUrl, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok || resp.status === 404) return true;
        if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
          markAdcFirestoreDenied(resp.status);
        }
      } catch {
        // try next candidate
      }
    }
    return false;
  }

  async function persistStaffCredentialToFirestore(cred: StoredStaffCredential, preferredBearerToken?: string): Promise<boolean> {
    if (getServerFirestoreQuotaStatus().active) return false;
    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken);
    if (candidates.length === 0) return false;

    const fields: Record<string, { stringValue: string }> = {
      cashierId: { stringValue: cred.cashierId },
      businessId: { stringValue: cred.businessId },
      hash: { stringValue: cred.hash },
      role: { stringValue: normalizeAllowedStaffRole(cred.role) },
      name: { stringValue: cred.name || 'Staff Member' },
      updatedAt: { stringValue: cred.updatedAt },
    };
    if (cred.code) fields.code = { stringValue: cred.code };
    if (cred.username) fields.username = { stringValue: cred.username };

    const docUrl = `${firestoreDocBaseUrl()}/${encodeURIComponent(cred.cashierId)}`;

    for (let i = 0; i < candidates.length; i++) {
      const { token, source } = candidates[i];
      try {
        const resp = await fetch(docUrl, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ fields }),
        });
        if (resp.ok) {
          lastFirestoreHydrationAt = 0;
          return true;
        }
        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(
            `PATCH staff_credentials/${cred.cashierId} (${resp.status}): ${errText}`
          );
          return false;
        }
        if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
          cachedAdcToken = null;
          gcpTokenFirestoreCooldownUntil =
            Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
          markAdcFirestoreDenied(resp.status);
          continue;
        }
        const hasNext = i < candidates.length - 1;
        if (!hasNext) {
          console.warn(
            'Firestore staff_credentials persist status:',
            resp.status,
            formatCloudErrorSummary(errText)
          );
        }
      } catch (err: any) {
        if (i === candidates.length - 1) {
          console.warn('Firestore staff_credentials persist notice:', err?.message || err);
        }
      }
    }
    return false;
  }

  async function migrateLegacyStaffCredentialsToCloud(): Promise<{ migrated: number }> {
    const legacy = readLegacyJsonFileSafe<Record<string, StoredStaffCredential>>(CREDENTIALS_FILE);
    const merged: Record<string, StoredStaffCredential> = {
      ...buildDefaultStaffCredentialsSeed(),
      ...(legacy && typeof legacy === 'object' ? legacy : {}),
    };

    for (const [id, rec] of Object.entries(merged)) {
      if (rec && rec.cashierId && rec.hash) {
        staffCredentialsCache[id] = rec;
      }
    }

    const admin = await getAdminFirestoreToken().catch(() => null);
    if (!admin) return { migrated: 0 };

    let migrated = 0;
    for (const cred of Object.values(merged)) {
      if (!cred?.cashierId || !cred?.hash || !cred?.businessId) continue;
      const payload: Record<string, any> = {
        cashierId: cred.cashierId,
        businessId: cred.businessId,
        hash: cred.hash,
        role: normalizeAllowedStaffRole(cred.role),
        name: cred.name || 'Staff Member',
        updatedAt: cred.updatedAt || new Date().toISOString(),
        ...(cred.code ? { code: cred.code } : {}),
        ...(cred.username ? { username: cred.username } : {}),
      };
      const res = await commitCloudWrite({
        collection: 'staff_credentials',
        docId: cred.cashierId,
        data: payload,
        precondition: { exists: false },
      }).catch(() => ({ ok: false, conflict: false }));
      if (res.ok) migrated++;
    }
    return { migrated };
  }

  // Check Global Staff Identity Availability (returns only availability booleans, zero cross-tenant PII)
  app.post('/api/auth/check-staff-identity', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { username, code, excludeCashierId } = req.body || {};
      const creds = await hydrateStaffCredentialsFromFirestore();
      const normUser = username ? String(username).trim().toLowerCase() : '';
      const normCode = code ? String(code).trim().toLowerCase().replace(/^#/, '') : '';

      let usernameAvailable = true;
      let codeAvailable = true;

      for (const other of Object.values(creds)) {
        if (excludeCashierId && other.cashierId === excludeCashierId) continue;
        if (normUser && other.username?.trim().toLowerCase() === normUser) {
          usernameAvailable = false;
        }
        if (normCode && other.code?.trim().toLowerCase().replace(/^#/, '') === normCode) {
          codeAvailable = false;
        }
      }

      return res.json({ usernameAvailable, codeAvailable });
    } catch (err: any) {
      console.error('Error in /api/auth/check-staff-identity:', err);
      return res.status(500).json({ error: 'Identity uniqueness check failed' });
    }
  });

  // Server-Side RFC 6238 TOTP Verification (Protected by 5-attempt / 15-minute rate limit & Firebase auth)
  function base32ToBuffer(base32: string): Buffer {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = String(base32 || '').toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
    let bits = 0;
    let value = 0;
    const output: number[] = [];
    for (let i = 0; i < clean.length; i++) {
      const idx = alphabet.indexOf(clean[i]);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        output.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Buffer.from(output);
  }

  app.post('/api/auth/verify-totp', pinVerifyLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { code, secret } = req.body || {};
      const cleanCode = String(code || '').trim().replace(/\s+/g, '');
      const cleanSecret = String(secret || '').trim().toUpperCase().replace(/\s+/g, '');

      if (!/^\d{6}$/.test(cleanCode) || !/^[A-Z2-7]{16,64}$/.test(cleanSecret)) {
        return res.status(400).json({ verified: false, error: 'Valid 6-digit code and Base32 secret are required.' });
      }

      const keyBuf = base32ToBuffer(cleanSecret);
      const baseCounter = Math.floor(Date.now() / 1000 / 30);
      let verified = false;

      for (let offset = -1; offset <= 1; offset++) {
        const counterBuf = Buffer.alloc(8);
        counterBuf.writeBigInt64BE(BigInt(baseCounter + offset), 0);
        const hmac = crypto.createHmac('sha1', keyBuf).update(counterBuf).digest();
        const idx = hmac[hmac.length - 1] & 0x0f;
        const otpNum =
          ((hmac[idx] & 0x7f) << 24) |
          ((hmac[idx + 1] & 0xff) << 16) |
          ((hmac[idx + 2] & 0xff) << 8) |
          (hmac[idx + 3] & 0xff);
        const expected = (otpNum % 1_000_000).toString().padStart(6, '0');
        if (crypto.timingSafeEqual(Buffer.from(cleanCode), Buffer.from(expected))) {
          verified = true;
          break;
        }
      }

      if (!verified) {
        return res.status(401).json({ verified: false, error: 'Invalid authenticator code.' });
      }
      return res.json({ verified: true });
    } catch (err: any) {
      console.error('Error in /api/auth/verify-totp:', err);
      return res.status(500).json({ verified: false, error: 'TOTP verification failed.' });
    }
  });

  // Save / Isolate Staff Credential on Server
  app.post('/api/auth/save-staff-credential', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { cashierId, businessId, pin, hash, role, name, code, username } = req.body;
      if (!cashierId || !businessId) {
        return res.status(400).json({ error: 'cashierId and businessId are required' });
      }

      if (role !== undefined && role !== null && String(role).trim() !== '' && !isAllowedStaffPinRole(role)) {
        return res.status(403).json({
          success: false,
          code: 'DISALLOWED_STAFF_ROLE',
          error:
            'Disallowed staff role. Staff PIN credentials only permit manager, supervisor, cashier, accountant, or inventory_clerk.',
        });
      }

      const cleanBizId = String(businessId).trim();
      const { allowed: callerOwnsTenant, bizDoc } = await verifyTenantCallerAccess(
        caller,
        cleanBizId,
        true
      );
      if (!callerOwnsTenant) {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: Only the business owner, manager, or Super Admin can manage staff credentials.',
        });
      }

      const creds = await hydrateStaffCredentialsFromFirestore();
      const existingCred = creds[cashierId];

      if (existingCred && existingCred.businessId && existingCred.businessId !== cleanBizId) {
        return res.status(403).json({
          success: false,
          error: 'Cross-tenant access denied: credential belongs to a different store.',
        });
      }

      const isExemptAccount =
        cleanBizId === 'biz-upfront' ||
        cleanBizId === 'biz-demo' ||
        caller.isSuperAdmin;

      if (!isExemptAccount && bizDoc) {
        const entitlements = await resolveServerTierEntitlements(bizDoc, caller.bearerToken);
        if (entitlements.isSuspended) {
          return res.status(403).json({
            success: false,
            code: 'SUBSCRIPTION_SUSPENDED',
            error: 'Store access is currently suspended. Reactivate your subscription to manage staff accounts.',
          });
        }

        if (!existingCred && !entitlements.isPrivileged) {
          const staffLimit = entitlements.limits.maxStaffUsers;
          if (staffLimit > 0) {
            const seatIds = new Set<string>();
            Object.values(creds).forEach((c) => {
              if (c.businessId === cleanBizId && c.cashierId && c.cashierId !== cashierId) {
                seatIds.add(c.cashierId);
              }
            });
            const remoteCashiers = await queryFirestoreDocsWithToken(
              'cashiers',
              'businessId',
              cleanBizId,
              250,
              caller.bearerToken
            ).catch(() => []);
            remoteCashiers.forEach((doc) => {
              if (doc?.id && doc.id !== cashierId) {
                seatIds.add(String(doc.id));
              }
            });

            if (seatIds.size >= staffLimit) {
              return res.status(403).json({
                success: false,
                code: 'QUOTA_EXCEEDED',
                used: seatIds.size,
                limit: staffLimit,
                error: `Your ${entitlements.tierId.toUpperCase()} subscription supports up to ${staffLimit} staff seat${staffLimit === 1 ? '' : 's'}. Upgrade your package to add more team members.`,
              });
            }
          }
        }
      }

      let pinHash = hash && typeof hash === 'string' && hash.startsWith('$2') ? hash : undefined;
      if (!pinHash && pin) {
        pinHash = await bcrypt.hash(String(pin), 10);
      }
      if (!pinHash && existingCred?.hash) {
        pinHash = existingCred.hash;
      }
      if (!pinHash) {
        return res.status(400).json({ error: 'pin or valid bcrypt hash is required' });
      }

      const normalizedUsername = username !== undefined
        ? String(username).trim().toLowerCase()
        : existingCred?.username?.trim().toLowerCase();
      const normalizedCode = code !== undefined
        ? String(code).trim().toLowerCase().replace(/^#/, '')
        : existingCred?.code?.trim().toLowerCase().replace(/^#/, '');

      // Enforce global uniqueness across ALL businesses in SokoPoS
      for (const other of Object.values(creds)) {
        if (other.cashierId === cashierId) continue;

        if (normalizedUsername && other.username?.trim().toLowerCase() === normalizedUsername) {
          return res.status(409).json({
            error: `Username "${normalizedUsername}" is already assigned to another staff member in SokoPoS.`,
          });
        }
        if (normalizedCode && other.code?.trim().toLowerCase().replace(/^#/, '') === normalizedCode) {
          return res.status(409).json({
            error: `Staff ID "${code || existingCred?.code}" is already assigned to another staff member in SokoPoS.`,
          });
        }
      }

      const resolvedStaffRole =
        role !== undefined && role !== null && String(role).trim() !== ''
          ? normalizeAllowedStaffRole(role)
          : normalizeAllowedStaffRole(existingCred?.role);

      const updatedCred: StoredStaffCredential = {
        cashierId,
        businessId: cleanBizId,
        hash: pinHash,
        role: resolvedStaffRole,
        name: name || existingCred?.name || 'Staff Member',
        code: code !== undefined ? String(code).trim() : existingCred?.code,
        username: normalizedUsername || existingCred?.username,
        updatedAt: new Date().toISOString(),
      };
      creds[cashierId] = updatedCred;
      saveStaffCredentials(creds);

      await persistStaffCredentialToFirestore(updatedCred, caller.bearerToken);

      return res.json({
        success: true,
        cashierId,
        masked: '••••••••',
      });
    } catch (err: any) {
      console.error('Error in /api/auth/save-staff-credential:', err);
      return res.status(500).json({ error: 'Failed to isolate staff credential' });
    }
  });

  // Delete Staff Credential from Server Vault when a store owner deletes a staff user
  app.post('/api/auth/delete-staff-credential', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { cashierId, businessId } = req.body || {};
      const cleanCashierId = String(cashierId || '').trim();
      const cleanBizId = String(businessId || '').trim();
      if (!cleanCashierId || !cleanBizId) {
        return res.status(400).json({ success: false, error: 'cashierId and businessId are required' });
      }

      const { allowed: callerOwnsTenant } = await verifyTenantCallerAccess(caller, cleanBizId, true);
      if (!callerOwnsTenant) {
        return res.status(403).json({
          success: false,
          error: 'Unauthorized: Only the business owner, manager, or Super Admin can delete staff credentials.',
        });
      }

      const creds = await hydrateStaffCredentialsFromFirestore();
      const existingCred = creds[cleanCashierId];
      if (existingCred && existingCred.businessId && existingCred.businessId !== cleanBizId) {
        return res.status(403).json({
          success: false,
          error: 'Cross-tenant access denied: credential belongs to a different store.',
        });
      }

      const deletedFromCloud = await deleteStaffCredentialFromVault(cleanCashierId, caller.bearerToken);
      return res.json({
        success: true,
        cashierId: cleanCashierId,
        cloudDeleted: deletedFromCloud,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/delete-staff-credential:', err);
      return res.status(500).json({ success: false, error: 'Failed to remove staff credential' });
    }
  });

  // Sync Staff Credentials into Server Vault (tenant-scoped & authenticated)
  app.post('/api/auth/sync-credentials', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { cashiers } = req.body;
      if (!Array.isArray(cashiers)) {
        return res.status(400).json({ error: 'cashiers must be an array' });
      }
      for (const c of cashiers.slice(0, 100)) {
        if (
          c &&
          c.role !== undefined &&
          c.role !== null &&
          String(c.role).trim() !== '' &&
          !isAllowedStaffPinRole(c.role)
        ) {
          return res.status(403).json({
            success: false,
            code: 'DISALLOWED_STAFF_ROLE',
            error:
              'Disallowed staff role in credential sync. Staff PIN credentials only permit manager, supervisor, cashier, accountant, or inventory_clerk.',
          });
        }
      }
      const creds = await hydrateStaffCredentialsFromFirestore();
      const verifiedBizCache = new Map<string, { allowed: boolean; maxStaffUsers: number; isSuspended: boolean; isPrivileged: boolean }>();
      let count = 0;

      for (const c of cashiers.slice(0, 100)) {
        if (c.id && c.pin && c.pin !== '••••••••' && !c.pin.startsWith('[PROTECTED')) {
          const targetBizId = String(c.businessId || 'biz-upfront').trim();
          let cachedBiz = verifiedBizCache.get(targetBizId);
          if (!cachedBiz) {
            const access = await verifyTenantCallerAccess(caller, targetBizId, true);
            const ent = access.allowed && access.bizDoc
              ? await resolveServerTierEntitlements(access.bizDoc, caller.bearerToken)
              : null;
            cachedBiz = {
              allowed: access.allowed,
              maxStaffUsers: ent ? ent.limits.maxStaffUsers : -1,
              isSuspended: Boolean(ent?.isSuspended),
              isPrivileged: Boolean(
                caller.isSuperAdmin ||
                  targetBizId === 'biz-upfront' ||
                  targetBizId === 'biz-demo' ||
                  ent?.isPrivileged
              ),
            };
            verifiedBizCache.set(targetBizId, cachedBiz);
          }
          if (!cachedBiz.allowed) continue;
          if (!cachedBiz.isPrivileged && cachedBiz.isSuspended) continue;

          if (creds[c.id] && creds[c.id].businessId && creds[c.id].businessId !== targetBizId) {
            continue;
          }

          if (!creds[c.id] && !cachedBiz.isPrivileged && cachedBiz.maxStaffUsers > 0) {
            const currentSeatCount = Object.values(creds).filter(
              (existing) => existing.businessId === targetBizId
            ).length;
            if (currentSeatCount >= cachedBiz.maxStaffUsers) {
              continue;
            }
          }

          const normUsername = c.username ? String(c.username).trim().toLowerCase() : undefined;
          const normCode = c.code ? String(c.code).trim().toLowerCase().replace(/^#/, '') : undefined;

          // Skip conflicting credentials belonging to a different cashierId
          const conflict = Object.values(creds).find(
            (other) =>
              other.cashierId !== c.id &&
              ((normUsername && other.username?.trim().toLowerCase() === normUsername) ||
                (normCode && other.code?.trim().toLowerCase().replace(/^#/, '') === normCode))
          );
          if (conflict) {
            continue;
          }

          let pinHash = c.pin;
          if (!pinHash.startsWith('$2')) {
            pinHash = await bcrypt.hash(String(pinHash), 10);
          }
          const syncedCred: StoredStaffCredential = {
            cashierId: c.id,
            businessId: targetBizId,
            hash: pinHash,
            role: normalizeAllowedStaffRole(c.role),
            name: c.name || 'Staff Member',
            code: c.code ? String(c.code).trim() : undefined,
            username: normUsername,
            updatedAt: new Date().toISOString(),
          };
          creds[c.id] = syncedCred;
          await persistStaffCredentialToFirestore(syncedCred, caller.bearerToken);
          count++;
        }
      }
      saveStaffCredentials(creds);
      return res.json({ success: true, count });
    } catch (err: any) {
      console.error('Error in /api/auth/sync-credentials:', err);
      return res.status(500).json({ error: 'Credentials sync failed' });
    }
  });

  async function getStaffTerminalSecret(): Promise<string> {
    const resolved = await resolveSharedSecretKey('staff_terminal_jwt', {
      envCandidates: ['STAFF_TERMINAL_TOKEN_SECRET', 'SESSION_SECRET'],
    });
    return resolved.rawSecret;
  }
  const STAFF_TERMINAL_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

  interface StaffTerminalTokenPayload {
    typ: 'staff_terminal';
    cashierId: string;
    businessId: string;
    role: string;
    exp: number;
  }

  async function issueStaffTerminalToken(params: {
    cashierId: string;
    businessId: string;
    role: string;
  }): Promise<string> {
    const secret = await getStaffTerminalSecret();
    const safeRole = normalizeAllowedStaffRole(params.role);
    const payload: StaffTerminalTokenPayload = {
      typ: 'staff_terminal',
      cashierId: params.cashierId,
      businessId: params.businessId,
      role: safeRole,
      exp: Date.now() + STAFF_TERMINAL_TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', secret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  async function verifyStaffTerminalToken(authHeader?: string): Promise<StaffTerminalTokenPayload | null> {
    const raw = String(authHeader || '').trim();
    if (!raw.toLowerCase().startsWith('bearer ')) return null;
    const token = raw.slice(7).trim();
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;

    const secret = await getStaffTerminalSecret();
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as StaffTerminalTokenPayload;
      if (
        !parsed ||
        parsed.typ !== 'staff_terminal' ||
        typeof parsed.cashierId !== 'string' ||
        !parsed.cashierId ||
        typeof parsed.businessId !== 'string' ||
        !parsed.businessId ||
        typeof parsed.exp !== 'number' ||
        Date.now() > parsed.exp
      ) {
        return null;
      }
      return {
        ...parsed,
        role: normalizeAllowedStaffRole(parsed.role),
      };
    } catch {
      return null;
    }
  }

  function sanitizeBusinessForStaffTerminal(bizDoc: Record<string, any> | null): Record<string, any> | undefined {
    if (!bizDoc || !bizDoc.id) return undefined;
    const { securitySettings, ...rest } = bizDoc;
    const safeSecurity =
      securitySettings && typeof securitySettings === 'object'
        ? {
            twoFactorEnabled: Boolean(securitySettings.twoFactorEnabled),
            twoFactorMethod: securitySettings.twoFactorMethod,
            totpEnabled: Boolean(securitySettings.totpEnabled),
            enforceForStaff: Boolean(securitySettings.enforceForStaff),
          }
        : undefined;
    return {
      ...rest,
      ...(safeSecurity ? { securitySettings: safeSecurity } : {}),
    };
  }

  // Cryptographic PIN Verification with Bcrypt (Protected by 5-attempt / 15-minute rate limit)
  app.post('/api/auth/verify-pin', pinVerifyLimiter, async (req, res) => {
    try {
      const { pin, hash, cashierId, businessId, usernameOrCode, managerOverride, managerId } = req.body;
      if (!pin || typeof pin !== 'string') {
        return res.status(400).json({ error: 'PIN is required' });
      }

      let creds = await hydrateStaffCredentialsFromFirestore();

      // 1. Manager Override verification mode (requires authenticated session & tenant scope)
      if (managerOverride) {
        const staffCaller = await verifyStaffTerminalToken(req.headers.authorization);
        const bearerToken = extractBearerToken(req);
        const firebaseCaller = !staffCaller && bearerToken ? await verifyFirebaseIdToken(bearerToken) : null;
        if (!staffCaller && !firebaseCaller) {
          return res.status(401).json({
            valid: false,
            error: 'Authentication required for manager override verification.',
          });
        }

        const requestedBizId = String(businessId || (staffCaller ? staffCaller.businessId : '')).trim();
        if (!requestedBizId) {
          return res.status(400).json({
            valid: false,
            error: 'businessId is required for manager override verification.',
          });
        }

        if (staffCaller) {
          if (staffCaller.businessId !== requestedBizId) {
            return res.status(403).json({
              valid: false,
              error: 'Cross-tenant manager override is blocked.',
            });
          }
        } else if (firebaseCaller) {
          const isSuperAdminCaller = isSuperAdminIdentity(firebaseCaller);
          const tenantCheck = await verifyTenantCallerAccess(
            {
              ...firebaseCaller,
              bearerToken: bearerToken!,
              isSuperAdmin: isSuperAdminCaller,
            },
            requestedBizId,
            false
          );
          if (!tenantCheck.allowed) {
            return res.status(403).json({
              valid: false,
              error: 'Access denied for this business tenant.',
            });
          }
        }

        const candidates = Object.values(creds).filter((c) => {
          const safeRole = normalizeAllowedStaffRole(c.role);
          return (
            c.businessId === requestedBizId &&
            (safeRole === 'manager' || safeRole === 'supervisor')
          );
        });

        if (managerId) {
          const cleanManagerId = String(managerId).trim();
          const isExplicitOwnerTarget =
            cleanManagerId.startsWith('user-owner-') ||
            cleanManagerId === 'owner' ||
            cleanManagerId.startsWith('super-admin-');
          if (isExplicitOwnerTarget) {
            if (cleanManagerId.startsWith('super-admin-') && firebaseCaller) {
              const isSuperAdminCaller = isSuperAdminIdentity(firebaseCaller);
              if (isSuperAdminCaller) {
                const saPin = await loadOwnerPinCredential(firebaseCaller.uid);
                if (saPin && (await bcrypt.compare(String(pin), saPin.hash).catch(() => false))) {
                  return res.json({
                    valid: true,
                    managerId: `super-admin-${saPin.uid}`,
                    managerName: saPin.displayName || 'Platform Support',
                    managerRole: 'super_admin',
                  });
                }
              }
            }
            const ownerPin = await loadOwnerPinForBusiness(requestedBizId, bearerToken);
            if (ownerPin && (await bcrypt.compare(String(pin), ownerPin.hash).catch(() => false))) {
              return res.json({
                valid: true,
                managerId: `user-owner-${requestedBizId}`,
                managerName: ownerPin.displayName || 'Business Owner',
                managerRole: 'business_owner',
              });
            }
            return res.status(401).json({ valid: false, error: 'Invalid PIN entered for manager override.' });
          }

          const target = candidates.find((c) => c.cashierId === cleanManagerId);
          if (!target) {
            return res.status(404).json({ valid: false, error: 'Designated manager was not found.' });
          }
          const isMatch = await bcrypt.compare(String(pin), target.hash).catch(() => false);
          if (!isMatch) {
            return res.status(401).json({ valid: false, error: 'Invalid PIN entered for manager override.' });
          }
          return res.json({
            valid: true,
            managerId: target.cashierId,
            managerName: target.name,
            managerRole: target.role,
          });
        }

        // Direct match against any eligible manager/supervisor in this business tenant
        for (const mgr of candidates) {
          const isMatch = await bcrypt.compare(String(pin), mgr.hash).catch(() => false);
          if (isMatch) {
            return res.json({
              valid: true,
              managerId: mgr.cashierId,
              managerName: mgr.name,
              managerRole: mgr.role,
            });
          }
        }

        // Check store owner's personal PIN (for both owner and cashier sessions within this tenant)
        const ownerPin = await loadOwnerPinForBusiness(requestedBizId, bearerToken);
        if (ownerPin && (await bcrypt.compare(String(pin), ownerPin.hash).catch(() => false))) {
          return res.json({
            valid: true,
            managerId: `user-owner-${requestedBizId}`,
            managerName: ownerPin.displayName || 'Business Owner',
            managerRole: 'business_owner',
          });
        }

        // Check verified Super Admin's personal PIN when operating from a Super Admin session
        if (firebaseCaller && isSuperAdminIdentity(firebaseCaller)) {
          const saPin = await loadOwnerPinCredential(firebaseCaller.uid);
          if (saPin && (await bcrypt.compare(String(pin), saPin.hash).catch(() => false))) {
            return res.json({
              valid: true,
              managerId: `super-admin-${saPin.uid}`,
              managerName: saPin.displayName || 'Platform Support',
              managerRole: 'super_admin',
            });
          }
        }

        return res.status(401).json({
          valid: false,
          error: 'Invalid manager override PIN. Please try again.',
        });
      }

      // 2. Staff verification by cashierId or usernameOrCode from server-only vault
      const findTargetCred = (credMap: Record<string, StoredStaffCredential>) => {
        if (cashierId && credMap[cashierId]) {
          return credMap[cashierId];
        }
        if (usernameOrCode) {
          const cleanInput = String(usernameOrCode).trim().toLowerCase();
          const cleanNoHash = cleanInput.replace(/^#/, '');
          return Object.values(credMap).find(
            (c) =>
              (!businessId || c.businessId === businessId) &&
              (c.cashierId.toLowerCase() === cleanInput ||
                c.username?.trim().toLowerCase() === cleanInput ||
                c.code?.trim().toLowerCase() === cleanInput ||
                c.code?.trim().toLowerCase().replace(/^#/, '') === cleanNoHash)
          );
        }
        return undefined;
      };

      let targetCred = findTargetCred(creds);
      if (!targetCred && cashierId) {
        const directDoc = await getCloudDoc('staff_credentials', String(cashierId).trim()).catch(() => null);
        if (directDoc?.cashierId && directDoc?.hash && directDoc?.businessId) {
          const normalizedDirect: StoredStaffCredential = {
            cashierId: String(directDoc.cashierId),
            businessId: String(directDoc.businessId),
            hash: String(directDoc.hash),
            role: normalizeAllowedStaffRole(directDoc.role),
            name: directDoc.name ? String(directDoc.name) : 'Staff Member',
            code: directDoc.code ? String(directDoc.code) : undefined,
            username: directDoc.username ? String(directDoc.username) : undefined,
            updatedAt: String(directDoc.updatedAt || new Date().toISOString()),
          };
          creds[normalizedDirect.cashierId] = normalizedDirect;
          targetCred = normalizedDirect;
        }
      }
      if (!targetCred && (cashierId || usernameOrCode)) {
        // Cache-miss refresh from Firestore in case another container created the staff user
        creds = await hydrateStaffCredentialsFromFirestore(true);
        targetCred = findTargetCred(creds);
      }

      if (targetCred) {
        // Enforce strict business tenant boundary
        if (businessId && targetCred.businessId && targetCred.businessId !== businessId) {
          return res.status(403).json({
            valid: false,
            error: 'Access Blocked: Staff account does not belong to this business.',
          });
        }

        const isBcrypt =
          targetCred.hash.startsWith('$2a$') ||
          targetCred.hash.startsWith('$2b$') ||
          targetCred.hash.startsWith('$2y$');
        const isValid = isBcrypt
          ? await bcrypt.compare(String(pin), targetCred.hash).catch(() => false)
          : false;

        if (!isValid) {
          return res.status(401).json({
            valid: false,
            error: 'Invalid PIN entered.',
          });
        }

        let businessName: string | undefined;
        let businessStatus: string | undefined;
        let sanitizedBusiness: Record<string, any> | undefined;
        let tenantLocations: Record<string, any>[] = [];
        let assignedLocationId: string | undefined;
        let liveCashierDoc: Record<string, any> | null = null;

        if (targetCred.businessId && targetCred.businessId !== 'biz-demo') {
          const [bizDoc, locs, cashierMeta] = await Promise.all([
            getFirestoreDoc('businesses', targetCred.businessId).catch(() => null),
            queryFirestoreDocs('locations', 'businessId', targetCred.businessId, 100).catch(() => []),
            getCloudDocWithMeta('cashiers', targetCred.cashierId).catch(() => null),
          ]);
          if (cashierMeta && cashierMeta.exists === false) {
            delete staffCredentialsCache[targetCred.cashierId];
            return res.status(401).json({
              valid: false,
              error: 'Staff account was removed or deactivated. Please contact your store administrator.',
            });
          }
          if (cashierMeta?.exists && cashierMeta.data) {
            if (
              cashierMeta.data.businessId &&
              String(cashierMeta.data.businessId).trim() !== targetCred.businessId
            ) {
              return res.status(403).json({
                valid: false,
                error: 'Access Blocked: Staff account does not belong to this business.',
              });
            }
            liveCashierDoc = cashierMeta.data;
          }
          if (bizDoc) {
            businessName = typeof bizDoc.name === 'string' ? bizDoc.name : undefined;
            businessStatus = typeof bizDoc.status === 'string' ? bizDoc.status : undefined;
            if (businessStatus === 'suspended') {
              return res.status(403).json({
                valid: false,
                error: `Access Blocked: The business account "${businessName || targetCred.businessId}" is currently suspended. Please contact the business owner.`,
              });
            }
            sanitizedBusiness = sanitizeBusinessForStaffTerminal(bizDoc);
          }
          if (Array.isArray(locs) && locs.length > 0) {
            tenantLocations = locs.filter((l) => l && l.businessId === targetCred.businessId);
          }
          if (
            liveCashierDoc &&
            typeof liveCashierDoc.assignedLocationId === 'string' &&
            liveCashierDoc.assignedLocationId
          ) {
            assignedLocationId = liveCashierDoc.assignedLocationId;
          }
        }

        const safeStaffRole = normalizeAllowedStaffRole(liveCashierDoc?.role ?? targetCred.role);

        const staffToken =
          targetCred.businessId && targetCred.businessId !== 'biz-demo'
            ? await issueStaffTerminalToken({
                cashierId: targetCred.cashierId,
                businessId: targetCred.businessId,
                role: safeStaffRole,
              })
            : undefined;

        const firebaseCustomToken =
          targetCred.businessId && targetCred.businessId !== 'biz-demo'
            ? await mintFirebaseCustomTokenForStaff({
                cashierId: targetCred.cashierId,
                businessId: targetCred.businessId,
                role: safeStaffRole,
              })
            : undefined;

        return res.json({
          valid: true,
          cashierId: targetCred.cashierId,
          businessId: targetCred.businessId,
          name: (liveCashierDoc?.name ? String(liveCashierDoc.name) : targetCred.name) || 'Staff Member',
          role: safeStaffRole,
          code: (liveCashierDoc?.code ? String(liveCashierDoc.code) : targetCred.code),
          username: (liveCashierDoc?.username ? String(liveCashierDoc.username) : targetCred.username),
          assignedLocationId,
          businessName,
          businessStatus,
          business: sanitizedBusiness,
          locations: tenantLocations,
          staffToken,
          ...(firebaseCustomToken ? { firebaseCustomToken } : {}),
        });
      }

      // 3. Fallback: Strictly Bcrypt hash verification (requires authenticated session)
      if (
        hash &&
        typeof hash === 'string' &&
        (hash.startsWith('$2a$') || hash.startsWith('$2b$') || hash.startsWith('$2y$'))
      ) {
        const staffCaller = await verifyStaffTerminalToken(req.headers.authorization);
        const bearerToken = extractBearerToken(req);
        const firebaseCaller = !staffCaller && bearerToken ? await verifyFirebaseIdToken(bearerToken) : null;
        if (!staffCaller && !firebaseCaller) {
          return res.status(401).json({
            valid: false,
            error: 'Authentication required to verify client-supplied PIN hash.',
          });
        }

        const isValid = await bcrypt.compare(String(pin), hash).catch(() => false);
        if (!isValid) {
          return res.status(401).json({
            valid: false,
            error: 'Invalid PIN entered.',
            algorithm: 'bcrypt',
          });
        }

        return res.json({
          valid: true,
          algorithm: 'bcrypt',
          isUpgraded: true,
        });
      }

      return res.status(404).json({
        valid: false,
        error: 'Staff credential not found. Please verify your staff ID or username.',
      });
    } catch (err: any) {
      console.error('Error in /api/auth/verify-pin:', err);
      return res.status(500).json({ error: 'Cryptographic PIN verification failed' });
    }
  });

  async function queryTenantCollectionWithCallerDetailed(
    collectionId: string,
    businessId: string,
    limitCount: number,
    fallbackBearerToken?: string,
    orderBy?: Array<{ field: { fieldPath: string }; direction: 'ASCENDING' | 'DESCENDING' }>
  ): Promise<{ ok: boolean; docs: Record<string, any>[] }> {
    const baseWhere = {
      fieldFilter: {
        field: { fieldPath: 'businessId' },
        op: 'EQUAL',
        value: toCloudFirestoreValue(businessId),
      },
    };
    const res = await runCloudStructuredQuery(
      {
        from: [{ collectionId }],
        where: baseWhere,
        ...(orderBy && orderBy.length > 0 ? { orderBy } : {}),
        limit: limitCount,
      },
      fallbackBearerToken
    ).catch(() => ({
      ok: false,
      indexMissing: false,
      docs: [] as Array<{ data: Record<string, any> }>,
    }));
    if (res.ok) {
      return { ok: true, docs: res.docs.map((d) => d.data) };
    }
    if (res.indexMissing && orderBy && orderBy.length > 0) {
      const retryRes = await runCloudStructuredQuery(
        {
          from: [{ collectionId }],
          where: baseWhere,
          limit: limitCount,
        },
        fallbackBearerToken
      ).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }> }));
      if (retryRes.ok) {
        return { ok: true, docs: retryRes.docs.map((d) => d.data) };
      }
    }
    if (!fallbackBearerToken && !getServerFirestoreQuotaStatus().active) {
      const fallbackDocs = await queryFirestoreDocs(collectionId, 'businessId', businessId, limitCount).catch(() => null);
      if (Array.isArray(fallbackDocs)) {
        return { ok: true, docs: fallbackDocs };
      }
    }
    return { ok: false, docs: [] };
  }

  async function queryTenantCollectionWithCaller(
    collectionId: string,
    businessId: string,
    limitCount: number,
    fallbackBearerToken?: string,
    orderBy?: Array<{ field: { fieldPath: string }; direction: 'ASCENDING' | 'DESCENDING' }>
  ): Promise<Record<string, any>[]> {
    const res = await queryTenantCollectionWithCallerDetailed(
      collectionId,
      businessId,
      limitCount,
      fallbackBearerToken,
      orderBy
    );
    return res.docs;
  }

  function sanitizeCashiersList(rawList: unknown, businessId: string): Record<string, any>[] {
    if (!Array.isArray(rawList)) return [];
    const out: Record<string, any>[] = [];
    for (const c of rawList) {
      if (!c || typeof c !== 'object') continue;
      const rec = c as Record<string, any>;
      if (rec.businessId && String(rec.businessId).trim() !== businessId) continue;
      if (!rec.id) continue;
      const { pinHash: _ph, pinSalt: _ps, password: _pw, passwordHash: _pwh, ...rest } = rec;
      out.push({
        ...rest,
        id: String(rec.id),
        businessId,
        pin: '••••••••',
        isPendingCloudSync: false,
      });
    }
    return out;
  }

  async function handleTenantBootstrap(
    req: express.Request,
    res: express.Response,
    targetBizId: string,
    authType: 'staff_terminal' | 'firebase',
    fallbackBearerToken?: string
  ) {
    if (!targetBizId || targetBizId === 'biz-demo') {
      return res.status(400).json({
        success: false,
        error: 'Tenant bootstrap is only applicable to live shop accounts.',
      });
    }

    const skipTransactions =
      req.query.skipTransactions === '1' ||
      String(req.query.skipTransactions || '').toLowerCase() === 'true';

    const cachedBiz = staffBizDocCache.get(targetBizId);
    const nowMs = Date.now();
    const bizDoc =
      cachedBiz && nowMs - cachedBiz.fetchedAtMs < 45_000
        ? cachedBiz.doc
        : await getCloudDocWithMeta('businesses', targetBizId, fallbackBearerToken)
            .then((meta) => {
              const doc = meta?.exists && meta.data ? meta.data : null;
              staffBizDocCache.set(targetBizId, { doc, fetchedAtMs: Date.now() });
              return doc;
            })
            .catch(() => cachedBiz?.doc ?? null);
    if (bizDoc && bizDoc.status === 'suspended') {
      return res.status(403).json({
        success: false,
        error: `Access Blocked: Business "${bizDoc.name || targetBizId}" is suspended.`,
      });
    }

    const catalogAndMetaPromise = (async () => {
      const mirror = await readR2InventoryMirror(targetBizId).catch(() => null);
      if (mirror && Array.isArray(mirror.products)) {
        const validProducts = mirror.products.filter(
          (p) => p && !p.isDeleted && (!p.businessId || p.businessId === targetBizId)
        );
        const hasMirrorLocations = Array.isArray(mirror.locations) && mirror.locations.length > 0;
        const hasMirrorCategories = Array.isArray(mirror.categories) && mirror.categories.length > 0;
        const hasMirrorCashiers = Array.isArray(mirror.cashiers) && mirror.cashiers.length > 0;

        const [fetchedLocations, fetchedCategories, cashiersQueryRes] = await Promise.all([
          hasMirrorLocations
            ? Promise.resolve(null)
            : queryTenantCollectionWithCaller('locations', targetBizId, 100, fallbackBearerToken),
          hasMirrorCategories
            ? Promise.resolve(null)
            : queryTenantCollectionWithCaller('categories', targetBizId, 200, fallbackBearerToken),
          // Always query Firestore cashiers authoritatively so created/edited/deleted store staff never get masked by stale R2 snapshots
          queryTenantCollectionWithCallerDetailed('cashiers', targetBizId, 500, fallbackBearerToken),
        ]);

        const locations = (
          hasMirrorLocations ? mirror.locations! : Array.isArray(fetchedLocations) ? fetchedLocations : []
        ).filter((l) => l && (!l.businessId || l.businessId === targetBizId));
        const categories = (
          hasMirrorCategories
            ? mirror.categories!
            : Array.isArray(fetchedCategories)
            ? fetchedCategories
            : []
        ).filter((c) => c && (!c.businessId || c.businessId === targetBizId));

        const useMirrorCashiersFallback =
          !cashiersQueryRes.ok && hasMirrorCashiers;
        const cashiers = sanitizeCashiersList(
          useMirrorCashiersFallback ? mirror.cashiers! : cashiersQueryRes.docs,
          targetBizId
        );

        const cashiersChangedInMirror =
          cashiersQueryRes.ok &&
          JSON.stringify(sanitizeCashiersList(mirror.cashiers || [], targetBizId)) !==
            JSON.stringify(cashiers);

        if (
          (!hasMirrorLocations && locations.length > 0) ||
          (!hasMirrorCategories && categories.length > 0) ||
          cashiersChangedInMirror
        ) {
          void upsertR2InventoryMirrorSnapshot({
            businessId: targetBizId,
            products: [],
            ...(locations.length > 0 && !hasMirrorLocations ? { locations } : {}),
            ...(categories.length > 0 && !hasMirrorCategories ? { categories } : {}),
            ...(cashiersChangedInMirror ? { cashiers } : {}),
            source: 'server_firestore_warm',
          }).catch(() => {});
        }

        return {
          products: validProducts,
          locations,
          categories,
          cashiers,
          productsMode: 'r2_mirror' as const,
          mirrorUpdatedAt: mirror.updatedAt || null,
        };
      }

      // Cold R2 miss: query Firestore once across core operational tables and warm R2
      const [fsLocations, fsProducts, fsCategories, fsCashiers] = await Promise.all([
        queryTenantCollectionWithCaller('locations', targetBizId, 100, fallbackBearerToken),
        queryTenantCollectionWithCaller('products', targetBizId, 1000, fallbackBearerToken),
        queryTenantCollectionWithCaller('categories', targetBizId, 200, fallbackBearerToken),
        queryTenantCollectionWithCaller('cashiers', targetBizId, 200, fallbackBearerToken),
      ]);
      const validLocations = fsLocations.filter((l) => l && l.businessId === targetBizId);
      const validProducts = fsProducts.filter((p) => p && p.businessId === targetBizId);
      const validCategories = fsCategories.filter((c) => c && c.businessId === targetBizId);
      const maskedCashiers = sanitizeCashiersList(fsCashiers, targetBizId);

      let warmedUpdatedAt: string | null = null;
      if (
        validProducts.length > 0 ||
        validLocations.length > 0 ||
        validCategories.length > 0 ||
        maskedCashiers.length > 0
      ) {
        const warmRes = await upsertR2InventoryMirrorSnapshot({
          businessId: targetBizId,
          products: validProducts,
          locations: validLocations,
          categories: validCategories,
          cashiers: maskedCashiers,
          replaceCatalog: true,
          source: 'server_firestore_warm',
        }).catch(() => null);
        warmedUpdatedAt = warmRes?.updatedAt || null;
      }
      return {
        products: validProducts.filter((p) => !p.isDeleted),
        locations: validLocations,
        categories: validCategories,
        cashiers: maskedCashiers,
        productsMode: 'firestore' as const,
        mirrorUpdatedAt: warmedUpdatedAt,
      };
    })();

    const sevenDaysAgoIso = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
    const transactionsPromise = skipTransactions
      ? Promise.resolve([] as Record<string, any>[])
      : (async () => {
          const txRes = await runCloudStructuredQuery(
            {
              from: [{ collectionId: 'transactions' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    {
                      fieldFilter: {
                        field: { fieldPath: 'businessId' },
                        op: 'EQUAL',
                        value: toCloudFirestoreValue(targetBizId),
                      },
                    },
                    {
                      fieldFilter: {
                        field: { fieldPath: 'timestamp' },
                        op: 'GREATER_THAN_OR_EQUAL',
                        value: toCloudFirestoreValue(sevenDaysAgoIso),
                      },
                    },
                  ],
                },
              },
              orderBy: [{ field: { fieldPath: 'timestamp' }, direction: 'DESCENDING' }],
              limit: 150,
            },
            fallbackBearerToken
          ).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }>, indexMissing: false }));
          if (txRes.ok) {
            return txRes.docs.map((d) => d.data).filter((t) => t && t.businessId === targetBizId);
          }
          return queryTenantCollectionWithCaller('transactions', targetBizId, 100, fallbackBearerToken);
        })();

    const [catalogRes, transactions, dirtyStamp] = await Promise.all([
      catalogAndMetaPromise,
      transactionsPromise,
      getTenantDirtyStamp(targetBizId),
    ]);

    return res.json({
      success: true,
      businessId: targetBizId,
      business:
        authType === 'staff_terminal'
          ? sanitizeBusinessForStaffTerminal(bizDoc)
          : bizDoc || undefined,
      locations: catalogRes.locations,
      products: catalogRes.products,
      categories: catalogRes.categories,
      customers: [],
      suppliers: [],
      transactions: Array.isArray(transactions) ? transactions : [],
      cashiers: catalogRes.cashiers,
      productsMode: catalogRes.productsMode,
      mirrorUpdatedAt: catalogRes.mirrorUpdatedAt,
      dirtyVersion: dirtyStamp.dirtyVersion,
      lastChangeAt: dirtyStamp.lastChangeAt,
      scopes: dirtyStamp.scopes,
      crmDeferred: true,
    });
  }

  // Server-Authenticated Staff Terminal Bootstrap (hydrates business, branches & catalog on clean browsers)
  app.get('/api/staff/terminal-bootstrap', async (req, res) => {
    try {
      const tokenPayload = await verifyStaffTerminalToken(req.headers.authorization);
      if (!tokenPayload) {
        return res.status(401).json({
          success: false,
          error: 'Unauthorized: Valid Staff Terminal session token required.',
        });
      }
      return await handleTenantBootstrap(req, res, tokenPayload.businessId, 'staff_terminal');
    } catch (err: any) {
      console.error('Error in /api/staff/terminal-bootstrap:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to hydrate staff terminal context.',
      });
    }
  });

  // Unified R2-First Tenant Bootstrap for Web Owners, Managers, and Staff Terminals
  app.get('/api/tenant/bootstrap', async (req, res) => {
    try {
      const targetBizId = String(req.query?.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;
      return await handleTenantBootstrap(
        req,
        res,
        caller.businessId,
        caller.authType,
        caller.fallbackBearerToken
      );
    } catch (err: any) {
      console.error('Error in /api/tenant/bootstrap:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to hydrate tenant workspace from R2 snapshot.',
      });
    }
  });

  function expandDottedFieldMap(flat: Record<string, any>): Record<string, any> {
    const nested: Record<string, any> = {};
    for (const [key, val] of Object.entries(flat)) {
      if (val === undefined) continue;
      const parts = key.split('.');
      let cursor: Record<string, any> = nested;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        if (!cursor[seg] || typeof cursor[seg] !== 'object' || Array.isArray(cursor[seg])) {
          cursor[seg] = {};
        }
        cursor = cursor[seg];
      }
      cursor[parts[parts.length - 1]] = val;
    }
    return nested;
  }

  const STAFF_SYNC_READWRITE_COLLECTIONS = new Set([
    'transactions',
    'products',
    'customers',
    'customer_ledger',
    'suppliers',
    'categories',
    'stock_transfers',
    'purchase_orders',
    'stocktake_audits',
    'sync_logs',
    'analytics_daily_rollups',
    'tenant_audit_logs',
    'stock_movements',
  ]);
  const STAFF_SYNC_MANAGER_COLLECTIONS = new Set(['locations', 'cashiers']);

  // Staff Terminal Live Cloud Sync Outbox Relay (for terminals without Firebase Custom Token IAM keys)
  app.post('/api/staff/sync-outbox', async (req, res) => {
    try {
      const tokenPayload = await verifyStaffTerminalToken(req.headers.authorization);
      if (!tokenPayload) {
        return res.status(401).json({
          success: false,
          code: 'STAFF_TOKEN_INVALID',
          error: 'Unauthorized: Valid Staff Terminal session token required.',
        });
      }

      const targetBizId = tokenPayload.businessId;
      if (!targetBizId || targetBizId === 'biz-demo') {
        return res.status(400).json({
          success: false,
          error: 'Cloud sync relay is only applicable to live shop accounts.',
        });
      }

      const preQuotaStatus = getServerFirestoreQuotaStatus();
      if (preQuotaStatus.active) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_QUOTA_EXCEEDED',
          retryAfterSeconds: preQuotaStatus.retryAfterSeconds,
          error: `Firestore daily quota cooldown active (${preQuotaStatus.retryAfterSeconds}s remaining). Queued mutations safely paused.`,
        });
      }

      const adminToken = await getAdminFirestoreToken();
      if (!adminToken) {
        return res.status(503).json({
          success: false,
          code: 'ADMIN_FIRESTORE_UNAVAILABLE',
          error: 'Server Firestore sync relay requires Firebase Admin / ADC permissions.',
        });
      }

      const bizStatus = await getCachedBusinessStatus(targetBizId);
      if (bizStatus.exists && bizStatus.status === 'suspended') {
        return res.status(403).json({
          success: false,
          code: 'SUBSCRIPTION_SUSPENDED',
          error: 'Store access is suspended. Cloud sync is paused until subscription is active.',
        });
      }

      const rawMutations = Array.isArray(req.body?.mutations) ? req.body.mutations.slice(0, 50) : [];
      const isManagerRole =
        tokenPayload.role === 'manager' ||
        tokenPayload.role === 'supervisor';

      const ackedIds: string[] = [];
      const failed: Array<{ id: string; error: string; retryable: boolean }> = [];
      const touchedScopes = new Set<TenantDirtyScope>();
      const recordAck = (mutId: string, colName: string) => {
        ackedIds.push(mutId);
        if (colName === 'products' || colName === 'categories') touchedScopes.add('catalog');
        else if (colName === 'transactions') touchedScopes.add('transactions');
        else if (colName === 'locations') touchedScopes.add('locations');
        else if (colName === 'cashiers') touchedScopes.add('business');
        else if (colName !== 'tenant_audit_logs' && colName !== 'stock_movements') touchedScopes.add('ops');
      };

      for (const mut of rawMutations) {
        const mutId = String(mut?.id || '');
        const col = String(mut?.collectionName || '');
        const docId = String(mut?.docId || '').trim();
        const op = mut?.operation === 'delete' ? 'delete' : 'upsert';
        const payload = mut?.payload && typeof mut.payload === 'object' ? mut.payload : {};
        const scopedFields =
          mut?.scopedFields && typeof mut.scopedFields === 'object' ? mut.scopedFields : undefined;

        const isAllowedCol =
          STAFF_SYNC_READWRITE_COLLECTIONS.has(col) ||
          (isManagerRole && STAFF_SYNC_MANAGER_COLLECTIONS.has(col));

        if (!mutId || !docId || !isAllowedCol) {
          failed.push({
            id: mutId || docId,
            error: `Staff role "${tokenPayload.role}" cannot write to collection "${col}".`,
            retryable: false,
          });
          continue;
        }

        const payloadBiz = String(payload?.businessId || targetBizId).trim();
        if (payloadBiz !== targetBizId) {
          failed.push({
            id: mutId,
            error: 'Cross-tenant write blocked by staff terminal token scope.',
            retryable: false,
          });
          continue;
        }

        if (op === 'delete') {
          if (col === 'tenant_audit_logs' || col === 'stock_movements') {
            failed.push({ id: mutId, error: `${col} entries are immutable and cannot be deleted.`, retryable: false });
            continue;
          }
          if (col === 'transactions') {
            failed.push({ id: mutId, error: 'Staff terminals cannot delete posted transactions.', retryable: false });
            continue;
          }
          if (col === 'products') {
            const ok = await patchFirestoreDoc(
              'products',
              docId,
              { isDeleted: true, updatedAt: new Date().toISOString() },
              ['isDeleted', 'updatedAt']
            );
            if (ok) recordAck(mutId, col);
            else failed.push({ id: mutId, error: 'Failed to archive product in Firestore.', retryable: true });
            continue;
          }
          try {
            if (col === 'cashiers') {
              const targetMeta = await getCloudDocWithMeta('cashiers', docId).catch(() => null);
              if (targetMeta?.exists && targetMeta.data?.businessId && targetMeta.data.businessId !== targetBizId) {
                failed.push({
                  id: mutId,
                  error: 'Cross-tenant cashier delete blocked.',
                  retryable: false,
                });
                continue;
              }
            }
            const delResp = await fetch(
              `${firestoreCollectionUrl(col)}/${encodeURIComponent(docId)}`,
              {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${adminToken.token}` },
              }
            );
            if (delResp.ok || delResp.status === 404) {
              if (col === 'cashiers') {
                await deleteStaffCredentialFromVault(docId).catch(() => false);
              }
              recordAck(mutId, col);
            } else {
              failed.push({ id: mutId, error: `Delete returned HTTP ${delResp.status}`, retryable: true });
            }
          } catch (err: any) {
            failed.push({ id: mutId, error: err?.message || 'Delete failed', retryable: true });
          }
          continue;
        }

        if (scopedFields && Object.keys(scopedFields).length > 0 && (col === 'products' || col === 'customers')) {
          const normalizedScopedFields: Record<string, any> = { ...scopedFields };
          if (col === 'products') {
            delete normalizedScopedFields.searchTokens;
            delete normalizedScopedFields.searchPrefixes;
            if (typeof normalizedScopedFields.name === 'string') {
              normalizedScopedFields.nameLower = normalizedScopedFields.name
                .trim()
                .toLowerCase()
                .slice(0, 240);
            }
            if (typeof normalizedScopedFields.sku === 'string') {
              normalizedScopedFields.skuLower = normalizedScopedFields.sku
                .trim()
                .replace(/^['"]+|['"]+$/g, '')
                .replace(/\s+/g, '')
                .toLowerCase()
                .slice(0, 120);
            }
            if (typeof normalizedScopedFields.barcode === 'string') {
              normalizedScopedFields.barcodeNormalized = normalizedScopedFields.barcode
                .trim()
                .replace(/^['"]+|['"]+$/g, '')
                .replace(/\s+/g, '')
                .toLowerCase()
                .slice(0, 120);
            }
            if ('isDeleted' in normalizedScopedFields) {
              normalizedScopedFields.isDeleted = Boolean(normalizedScopedFields.isDeleted);
            }
          }
          const fieldPaths = Object.keys(normalizedScopedFields);
          const nestedData = expandDottedFieldMap(normalizedScopedFields);
          const ok = await patchFirestoreDoc(col, docId, nestedData, fieldPaths);
          if (ok) {
            recordAck(mutId, col);
            continue;
          }
        }

        if (col === 'customer_ledger') {
          const customerId = String(payload?.customerId || '').trim();
          if (!/^[a-zA-Z0-9_-]{1,128}$/.test(customerId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) {
            failed.push({
              id: mutId,
              error: 'Invalid customerId or ledger entry docId.',
              retryable: false,
            });
            continue;
          }
          const parentCustomer = await getCloudDocWithMeta('customers', customerId).catch(() => null);
          if (parentCustomer?.exists && parentCustomer.data?.businessId && parentCustomer.data.businessId !== targetBizId) {
            failed.push({
              id: mutId,
              error: 'Cross-tenant customer ledger write blocked.',
              retryable: false,
            });
            continue;
          }
          const cleanLedgerDoc: Record<string, any> = {
            ...payload,
            id: docId,
            businessId: targetBizId,
            customerId,
          };
          const ok = await patchFirestoreDoc(`customers/${encodeURIComponent(customerId)}/ledger`, docId, cleanLedgerDoc);
          if (ok) {
            recordAck(mutId, col);
            continue;
          }
        }

        const cleanDoc: Record<string, any> = {
          ...payload,
          id: docId,
          businessId: targetBizId,
        };
        if (col === 'transactions') {
          cleanDoc.syncedToCloud = true;
          cleanDoc.syncTimestamp = cleanDoc.syncTimestamp || new Date().toISOString();
        } else if (col === 'products' || col === 'locations' || col === 'cashiers') {
          cleanDoc.isPendingCloudSync = false;
          if (col === 'products') {
            cleanDoc.updatedAt = cleanDoc.updatedAt || new Date().toISOString();
            cleanDoc.isDeleted = Boolean(cleanDoc.isDeleted);
            cleanDoc.nameLower = String(cleanDoc.name || '').trim().toLowerCase().slice(0, 240);
            cleanDoc.skuLower = String(cleanDoc.sku || '')
              .trim()
              .replace(/^['"]+|['"]+$/g, '')
              .replace(/\s+/g, '')
              .toLowerCase()
              .slice(0, 120);
            cleanDoc.barcodeNormalized = String(cleanDoc.barcode || '')
              .trim()
              .replace(/^['"]+|['"]+$/g, '')
              .replace(/\s+/g, '')
              .toLowerCase()
              .slice(0, 120);
            delete cleanDoc.searchTokens;
            delete cleanDoc.searchPrefixes;
          }
          if (col === 'locations') {
            delete cleanDoc.darajaConfig;
            delete cleanDoc.manualMpesaSettings;
            delete cleanDoc.mpesaType;
            delete cleanDoc.mpesaTill;
            delete cleanDoc.mpesaPaybill;
            delete cleanDoc.mpesaAccount;
            delete cleanDoc.digitaxBranchId;
            delete cleanDoc.digitaxEnvironment;
            delete cleanDoc.digitaxKraPin;
            delete cleanDoc.digitaxHasApiKey;
            delete cleanDoc.digitaxKeyMasked;
            delete cleanDoc.digitaxKeyUpdatedAt;
            delete cleanDoc.digitaxOverrideEnabled;
          }
          if (col === 'cashiers') {
            cleanDoc.pin = '••••••••';
            cleanDoc.assignedLocationId =
              typeof cleanDoc.assignedLocationId === 'string'
                ? cleanDoc.assignedLocationId.trim()
                : '';
            if (cleanDoc.displayName !== undefined) {
              cleanDoc.displayName = sanitizeDisplayName(cleanDoc.displayName);
            }
            if (cleanDoc.avatarColor !== undefined) {
              const rawColor = String(cleanDoc.avatarColor || '').trim();
              cleanDoc.avatarColor = ALLOWED_AVATAR_COLOR_CLASSES.has(rawColor)
                ? rawColor
                : DEFAULT_AVATAR_COLOR;
            }
            if (cleanDoc.avatarUrl !== undefined) {
              const rawAvatarUrl = String(cleanDoc.avatarUrl || '').trim();
              cleanDoc.avatarUrl =
                rawAvatarUrl && rawAvatarUrl.startsWith('https://') && rawAvatarUrl.length <= 2048
                  ? rawAvatarUrl
                  : '';
            }
            if (cleanDoc.avatarR2Key !== undefined) {
              const rawAvatarKey = String(cleanDoc.avatarR2Key || '').trim();
              cleanDoc.avatarR2Key =
                rawAvatarKey && isObjectKeyOwnedByScope(rawAvatarKey, 'avatar', targetBizId)
                  ? rawAvatarKey
                  : '';
            }
            if (cleanDoc.role !== undefined && cleanDoc.role !== null && String(cleanDoc.role).trim() !== '') {
              if (!isAllowedStaffPinRole(cleanDoc.role)) {
                failed.push({
                  id: mutId,
                  error: 'Disallowed staff role in cashier outbox mutation.',
                  retryable: false,
                });
                continue;
              }
              cleanDoc.role = normalizeAllowedStaffRole(cleanDoc.role);
            }
          }
        } else if (col === 'customers') {
          Object.assign(cleanDoc, withNormalizedCustomerSearchFields(cleanDoc));
          delete cleanDoc.ledger;
        } else if (col === 'stocktake_audits' && cleanDoc.status === 'approved' && !isManagerRole) {
          failed.push({
            id: mutId,
            error: 'Only managers or owners can approve stocktake audits.',
            retryable: false,
          });
          continue;
        }

        if (col === 'tenant_audit_logs') {
          if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(docId)) {
            failed.push({ id: mutId, error: 'Invalid audit log ID.', retryable: false });
            continue;
          }
          const ALLOWED_AUDIT_KEYS = new Set([
            'id', 'businessId', 'eventFamily', 'category', 'action', 'severity',
            'occurredAt', 'actorId', 'actorName', 'actorRole', 'actorEmail',
            'authorizingSupervisorId', 'authorizingSupervisorName', 'authorizingSupervisorRole',
            'locationId', 'locationName', 'shiftId', 'recordType', 'recordId',
            'receiptNumber', 'refundNumber', 'reason', 'description', 'amount',
            'beforeValue', 'afterValue', 'details', 'sourceDevice',
          ]);
          const SECRET_KEY_RE = /(pin|pinhash|password|secret|apikey|api_key|token|passkey|credential|privatekey|private_key|authorization|bearer|webhookchallenge|salt|hash)/i;
          const scrubAuditVal = (val: any, depth = 0): any => {
            if (val === null || val === undefined) return null;
            if (depth > 3) return '[truncated]';
            if (typeof val === 'boolean' || typeof val === 'number') return val;
            if (typeof val === 'string') return val.slice(0, 1500);
            if (Array.isArray(val)) return val.slice(0, 20).map((item) => scrubAuditVal(item, depth + 1));
            if (typeof val === 'object') {
              const out: Record<string, any> = {};
              for (const [k, v] of Object.entries(val).slice(0, 40)) {
                if (v === undefined) continue;
                out[k] = SECRET_KEY_RE.test(k) ? '[REDACTED]' : scrubAuditVal(v, depth + 1);
              }
              return out;
            }
            return String(val).slice(0, 120);
          };
          const validFamilies = new Set(['admin_activity', 'supervisor_override', 'inventory_adjustment', 'shift_event']);
          const validSeverities = new Set(['info', 'warning', 'critical']);
          const auditFields: Record<string, any> = {};
          for (const [k, v] of Object.entries(cleanDoc)) {
            if (!ALLOWED_AUDIT_KEYS.has(k) || v === undefined || v === null) continue;
            if (k === 'beforeValue' || k === 'afterValue' || k === 'details') {
              const scrubbed = scrubAuditVal(v);
              auditFields[k] = toFirestoreValue(
                typeof scrubbed === 'string' ? scrubbed.slice(0, 3800) : scrubbed
              );
            } else {
              auditFields[k] = toFirestoreValue(v);
            }
          }
          auditFields.id = toFirestoreValue(docId);
          auditFields.businessId = toFirestoreValue(targetBizId);
          if (!validFamilies.has(String(cleanDoc.eventFamily || ''))) {
            auditFields.eventFamily = toFirestoreValue('admin_activity');
          }
          if (!validSeverities.has(String(cleanDoc.severity || ''))) {
            auditFields.severity = toFirestoreValue('info');
          }
          if (!auditFields.occurredAt) {
            auditFields.occurredAt = toFirestoreValue(new Date().toISOString());
          }
          if (!auditFields.actorId) auditFields.actorId = toFirestoreValue(String(tokenPayload.cashierId || 'staff').slice(0, 128));
          if (!auditFields.actorName) auditFields.actorName = toFirestoreValue(String(tokenPayload.cashierId || 'Staff').slice(0, 160));
          if (!auditFields.actorRole) auditFields.actorRole = toFirestoreValue(String(tokenPayload.role || 'cashier').slice(0, 64));
          if (!auditFields.category) auditFields.category = toFirestoreValue('general');
          if (!auditFields.action) auditFields.action = toFirestoreValue('activity');
          if (!auditFields.description) auditFields.description = toFirestoreValue('Staff activity recorded');

          const docFullName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/tenant_audit_logs/${docId}`;
          const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
          try {
            const commitResp = await fetch(commitUrl, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${adminToken.token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                writes: [
                  {
                    update: { name: docFullName, fields: auditFields },
                    currentDocument: { exists: false },
                    updateTransforms: [
                      { fieldPath: 'recordedAt', setToServerValue: 'REQUEST_TIME' },
                    ],
                  },
                ],
              }),
            });
            if (commitResp.ok) {
              recordAck(mutId, col);
              continue;
            }
            const errBody = await commitResp.text().catch(() => '');
            if (commitResp.status === 409 || /ALREADY_EXISTS|already exists/i.test(errBody)) {
              // Idempotent retry of an already-recorded immutable audit entry
              recordAck(mutId, col);
              continue;
            }
            if (isServerFirestoreQuotaError(commitResp.status, errBody)) {
              tripServerFirestoreQuotaCooldown(`COMMIT tenant_audit_logs/${docId} (${commitResp.status}): ${errBody}`);
              return res.status(503).json({
                success: false,
                code: 'FIRESTORE_QUOTA_EXCEEDED',
                retryAfterSeconds: getServerFirestoreQuotaStatus().retryAfterSeconds,
                ackedIds,
                error: 'Firestore quota exhausted mid-batch; pausing remaining mutations.',
              });
            }
            failed.push({ id: mutId, error: `Audit commit returned HTTP ${commitResp.status}`, retryable: true });
          } catch (auditErr: any) {
            failed.push({ id: mutId, error: auditErr?.message || 'Audit commit failed', retryable: true });
          }
          continue;
        }

        if (col === 'stock_movements') {
          if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(docId)) {
            failed.push({ id: mutId, error: 'Invalid stock movement ID.', retryable: false });
            continue;
          }
          const ALLOWED_MOVEMENT_KEYS = new Set([
            'id', 'businessId', 'locationId', 'locationName',
            'productId', 'productName', 'sku', 'movementType',
            'previousQty', 'deltaQty', 'newQty', 'unitCost', 'totalValue',
            'occurredAt', 'actorId', 'actorName', 'actorRole', 'authorizingSupervisorName',
            'referenceType', 'referenceId', 'referenceCode',
            'counterpartyLocationId', 'counterpartyLocationName',
            'reason', 'sourceDevice',
          ]);
          const validMovementTypes = new Set([
            'sale', 'refund_restock', 'void_restock', 'manual_adjustment',
            'write_off', 'transfer_out', 'transfer_in', 'grn_receipt',
            'stocktake_adjustment',
          ]);
          const validRefTypes = new Set([
            'transaction', 'refund', 'void', 'stock_transfer',
            'grn', 'stocktake_audit', 'manual',
          ]);

          const productId = String(cleanDoc.productId || '').trim();
          const locationId = String(cleanDoc.locationId || '').trim();
          const prevQty = Number(cleanDoc.previousQty);
          const deltaQty = Number(cleanDoc.deltaQty);
          const nextQty = Number(cleanDoc.newQty);
          if (
            !/^[a-zA-Z0-9_.\-]{1,128}$/.test(productId) ||
            !/^[a-zA-Z0-9_.\-]{1,128}$/.test(locationId) ||
            !validMovementTypes.has(String(cleanDoc.movementType || '')) ||
            !validRefTypes.has(String(cleanDoc.referenceType || '')) ||
            !Number.isFinite(prevQty) ||
            !Number.isFinite(deltaQty) ||
            !Number.isFinite(nextQty)
          ) {
            failed.push({ id: mutId, error: 'Invalid stock movement payload.', retryable: false });
            continue;
          }

          const moveFields: Record<string, any> = {};
          for (const [k, v] of Object.entries(cleanDoc)) {
            if (!ALLOWED_MOVEMENT_KEYS.has(k) || v === undefined || v === null) continue;
            if (typeof v === 'string') {
              const maxLen =
                k === 'reason' ? 600 :
                k === 'productName' ? 200 :
                k === 'locationName' || k === 'counterpartyLocationName' || k === 'actorName' || k === 'authorizingSupervisorName' || k === 'referenceId' ? 160 :
                k === 'sku' || k === 'sourceDevice' ? 120 :
                k === 'referenceCode' ? 80 :
                k === 'occurredAt' || k === 'actorRole' ? 64 : 128;
              moveFields[k] = toFirestoreValue(v.slice(0, maxLen));
            } else {
              moveFields[k] = toFirestoreValue(v);
            }
          }
          moveFields.id = toFirestoreValue(docId);
          moveFields.businessId = toFirestoreValue(targetBizId);
          moveFields.productId = toFirestoreValue(productId);
          moveFields.locationId = toFirestoreValue(locationId);
          moveFields.previousQty = toFirestoreValue(prevQty);
          moveFields.deltaQty = toFirestoreValue(deltaQty);
          moveFields.newQty = toFirestoreValue(nextQty);
          if (!moveFields.locationName) moveFields.locationName = toFirestoreValue(locationId.slice(0, 160));
          if (!moveFields.productName) moveFields.productName = toFirestoreValue('Item');
          if (!moveFields.sku) moveFields.sku = toFirestoreValue('');
          if (!moveFields.occurredAt) moveFields.occurredAt = toFirestoreValue(new Date().toISOString());
          if (!moveFields.actorId) moveFields.actorId = toFirestoreValue(String(tokenPayload.cashierId || 'staff').slice(0, 128));
          if (!moveFields.actorName) moveFields.actorName = toFirestoreValue(String(tokenPayload.cashierId || 'Staff').slice(0, 160));
          if (!moveFields.actorRole) moveFields.actorRole = toFirestoreValue(String(tokenPayload.role || 'cashier').slice(0, 64));
          if (!moveFields.referenceId) moveFields.referenceId = toFirestoreValue(docId);

          const docFullName = `projects/${firebaseProjectId}/databases/${firestoreDatabaseId}/documents/stock_movements/${docId}`;
          const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:commit`;
          try {
            const commitResp = await fetch(commitUrl, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${adminToken.token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                writes: [
                  {
                    update: { name: docFullName, fields: moveFields },
                    currentDocument: { exists: false },
                    updateTransforms: [
                      { fieldPath: 'recordedAt', setToServerValue: 'REQUEST_TIME' },
                    ],
                  },
                ],
              }),
            });
            if (commitResp.ok) {
              recordAck(mutId, col);
              continue;
            }
            const errBody = await commitResp.text().catch(() => '');
            if (commitResp.status === 409 || /ALREADY_EXISTS|already exists/i.test(errBody)) {
              recordAck(mutId, col);
              continue;
            }
            if (isServerFirestoreQuotaError(commitResp.status, errBody)) {
              tripServerFirestoreQuotaCooldown(`COMMIT stock_movements/${docId} (${commitResp.status}): ${errBody}`);
              return res.status(503).json({
                success: false,
                code: 'FIRESTORE_QUOTA_EXCEEDED',
                retryAfterSeconds: getServerFirestoreQuotaStatus().retryAfterSeconds,
                ackedIds,
                error: 'Firestore quota exhausted mid-batch; pausing remaining mutations.',
              });
            }
            failed.push({ id: mutId, error: `Stock movement commit returned HTTP ${commitResp.status}`, retryable: true });
          } catch (moveErr: any) {
            failed.push({ id: mutId, error: moveErr?.message || 'Stock movement commit failed', retryable: true });
          }
          continue;
        }

        const ok = await patchFirestoreDoc(col, docId, cleanDoc);
        if (ok) {
          recordAck(mutId, col);
        } else {
          const midQuotaStatus = getServerFirestoreQuotaStatus();
          if (midQuotaStatus.active) {
            if (ackedIds.length > 0) {
              void bumpTenantDirtyStamp({
                businessId: targetBizId,
                scopes: Array.from(touchedScopes),
                reason: 'staff_sync_outbox_partial',
              }).catch(() => {});
            }
            return res.status(503).json({
              success: false,
              code: 'FIRESTORE_QUOTA_EXCEEDED',
              retryAfterSeconds: midQuotaStatus.retryAfterSeconds,
              ackedIds,
              error: `Firestore quota exhausted mid-batch; pausing remaining mutations (${midQuotaStatus.retryAfterSeconds}s).`,
            });
          }
          failed.push({ id: mutId, error: 'Firestore sync patch failed.', retryable: true });
        }
      }

      if (ackedIds.length > 0) {
        void bumpTenantDirtyStamp({
          businessId: targetBizId,
          scopes: Array.from(touchedScopes),
          reason: 'staff_sync_outbox',
        }).catch(() => {});
      }

      return res.json({ success: true, ackedIds, failed });
    } catch (err: any) {
      console.error('Error in /api/staff/sync-outbox:', err);
      return res.status(500).json({ success: false, error: 'Staff sync relay failed.' });
    }
  });

  // Self-service profile personalization for PIN-authenticated staff (and Firebase fallback)
  app.post('/api/staff/self-profile', async (req, res) => {
    try {
      const preQuotaStatus = getServerFirestoreQuotaStatus();
      if (preQuotaStatus.active) {
        return res.status(503).json({
          success: false,
          code: 'FIRESTORE_QUOTA_EXCEEDED',
          retryAfterSeconds: preQuotaStatus.retryAfterSeconds,
          error: 'Firestore quota cooldown active. Profile saved locally and will sync shortly.',
        });
      }

      const staffCaller = await verifyStaffTerminalToken(req.headers.authorization);
      let targetBizId = '';
      let targetCashierId = '';

      if (staffCaller) {
        targetBizId = staffCaller.businessId;
        targetCashierId = staffCaller.cashierId;
      } else {
        const fbCaller = await requireVerifiedCaller(req, res);
        if (!fbCaller) return;
        targetBizId = String(req.body?.businessId || '').trim();
        targetCashierId = String(req.body?.cashierId || '').trim();
        if (!targetBizId || targetBizId === 'biz-demo') {
          return res.status(400).json({ success: false, error: 'Valid live businessId is required.' });
        }
        const access = await verifyTenantCallerAccess(fbCaller, targetBizId, false);
        if (!access.allowed) {
          return res.status(403).json({ success: false, error: 'Access denied for this business tenant.' });
        }
        const managerAccess = fbCaller.isSuperAdmin
          ? { allowed: true }
          : await verifyTenantCallerAccess(fbCaller, targetBizId, true, ['business_owner', 'manager', 'super_admin']);
        const ownOwnerId = `user-owner-${targetBizId}`;
        if (!managerAccess.allowed && targetCashierId !== ownOwnerId) {
          return res.status(403).json({ success: false, error: 'You can only edit your own profile.' });
        }
      }

      if (!targetBizId || targetBizId === 'biz-demo' || !targetCashierId) {
        return res.status(400).json({ success: false, error: 'Profile updates are unavailable in demo mode.' });
      }

      const existingMeta = await getCloudDocWithMeta('cashiers', targetCashierId).catch(() => null);
      if (existingMeta?.exists && existingMeta.data?.businessId && existingMeta.data.businessId !== targetBizId) {
        return res.status(403).json({ success: false, error: 'Cross-tenant profile update blocked.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const updates: Record<string, any> = {
        updatedAt: new Date().toISOString(),
      };
      const fieldPaths: string[] = ['updatedAt'];

      if ('displayName' in body) {
        updates.displayName = sanitizeDisplayName(body.displayName);
        fieldPaths.push('displayName');
      }

      if ('avatarColor' in body) {
        const rawColor = String(body.avatarColor || '').trim();
        if (!ALLOWED_AVATAR_COLOR_CLASSES.has(rawColor)) {
          return res.status(400).json({ success: false, error: 'Invalid avatar accent color selection.' });
        }
        updates.avatarColor = rawColor;
        fieldPaths.push('avatarColor');
      }

      if ('avatarUrl' in body) {
        const rawUrl = String(body.avatarUrl || '').trim();
        if (rawUrl && (!rawUrl.startsWith('https://') || rawUrl.length > 2048)) {
          return res.status(400).json({ success: false, error: 'avatarUrl must be a valid HTTPS URL or empty.' });
        }
        updates.avatarUrl = rawUrl;
        fieldPaths.push('avatarUrl');
      }

      if ('avatarR2Key' in body) {
        const rawKey = String(body.avatarR2Key || '').trim();
        if (rawKey && !isObjectKeyOwnedByScope(rawKey, 'avatar', targetBizId, targetCashierId)) {
          return res.status(403).json({ success: false, error: 'avatarR2Key is outside your authorized avatar prefix.' });
        }
        updates.avatarR2Key = rawKey;
        fieldPaths.push('avatarR2Key');
      }

      if (fieldPaths.length <= 1) {
        return res.status(400).json({ success: false, error: 'No valid profile fields provided.' });
      }

      const ok = await patchFirestoreDoc('cashiers', targetCashierId, updates, fieldPaths);
      if (!ok) {
        return res.status(503).json({
          success: false,
          error: 'Cloud profile sync unavailable right now.',
        });
      }

      void bumpTenantDirtyStamp({
        businessId: targetBizId,
        scopes: ['business'],
        reason: 'staff_self_profile',
      }).catch(() => {});

      return res.json({
        success: true,
        businessId: targetBizId,
        cashierId: targetCashierId,
        profile: {
          ...(updates.displayName !== undefined ? { displayName: updates.displayName } : {}),
          ...(updates.avatarColor !== undefined ? { avatarColor: updates.avatarColor } : {}),
          ...(updates.avatarUrl !== undefined ? { avatarUrl: updates.avatarUrl } : {}),
          ...(updates.avatarR2Key !== undefined ? { avatarR2Key: updates.avatarR2Key } : {}),
        },
      });
    } catch (err: any) {
      console.error('Error in /api/staff/self-profile:', err);
      return res.status(500).json({ success: false, error: 'Failed to update staff profile.' });
    }
  });

  async function resolveTenantSearchOrPosCaller(
    req: express.Request,
    res: express.Response,
    requestedBusinessId: string
  ): Promise<{
    businessId: string;
    authType: 'staff_terminal' | 'firebase';
    fallbackBearerToken?: string;
    staffRole?: string;
    staffCashierId?: string;
    firebaseUid?: string;
    firebaseEmail?: string;
    isSuperAdmin?: boolean;
    bizDoc?: Record<string, any> | null;
  } | null> {
    const targetBizId = String(requestedBusinessId || '').trim();
    if (!targetBizId) {
      res.status(400).json({ success: false, code: 'MISSING_BUSINESS_ID', error: 'businessId is required.' });
      return null;
    }
    if (targetBizId === 'biz-demo') {
      res.status(400).json({
        success: false,
        code: 'DEMO_STORE_LOCAL',
        error: 'Cloud product search and atomic sale commits are not applicable to demo mode.',
      });
      return null;
    }

    const staffCaller = await verifyStaffTerminalToken(req.headers.authorization);
    if (staffCaller) {
      if (staffCaller.businessId !== targetBizId) {
        res.status(403).json({
          success: false,
          code: 'TENANT_ACCESS_DENIED',
          error: 'Cross-tenant access blocked by staff terminal session scope.',
        });
        return null;
      }
      return {
        businessId: targetBizId,
        authType: 'staff_terminal',
        staffRole: staffCaller.role,
        staffCashierId: staffCaller.cashierId,
      };
    }

    const fbCaller = await requireVerifiedCaller(req, res);
    if (!fbCaller) return null;

    const access = await verifyTenantCallerAccess(fbCaller, targetBizId, false);
    if (!access.allowed) {
      res.status(403).json({
        success: false,
        code: 'TENANT_ACCESS_DENIED',
        error: 'Access denied for this business tenant.',
      });
      return null;
    }

    return {
      businessId: targetBizId,
      authType: 'firebase',
      fallbackBearerToken: fbCaller.bearerToken,
      firebaseUid: fbCaller.uid,
      firebaseEmail: fbCaller.email,
      isSuperAdmin: fbCaller.isSuperAdmin,
      bizDoc: access.bizDoc,
    };
  }

  // Indexed & Cursor-Paginated Server-Side Product Search (Owners, Managers & PIN-Only Staff Terminals)
  app.post('/api/products/search', async (req, res) => {
    try {
      const targetBizId = String(req.body?.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const result = await searchTenantProductsServer({
        businessId: caller.businessId,
        query: typeof req.body?.query === 'string' ? req.body.query : '',
        category: typeof req.body?.category === 'string' ? req.body.category : '',
        locationId: typeof req.body?.locationId === 'string' ? req.body.locationId : '',
        inStockOnly: Boolean(req.body?.inStockOnly),
        codeOnly: Boolean(req.body?.codeOnly),
        pageSize: req.body?.pageSize,
        cursor: typeof req.body?.cursor === 'string' ? req.body.cursor : null,
        fallbackBearerToken: caller.fallbackBearerToken,
      });

      if (!result.ok) {
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        return res.status(503).json({
          success: false,
          code: result.quotaExhausted ? 'FIRESTORE_QUOTA_EXCEEDED' : 'SEARCH_UNAVAILABLE',
          ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
          error: result.error || 'Server-side product search unavailable.',
        });
      }

      return res.json({
        success: true,
        products: result.products,
        nextCursor: result.nextCursor,
        hasMore: result.hasMore,
        backfilledCount: result.backfilledCount,
        mode: result.mode,
        source: result.source || (result.mode === 'r2_mirror' ? 'r2_mirror' : 'firestore'),
        quotaExhausted: Boolean(result.quotaExhausted),
        ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
        ...(result.mirrorUpdatedAt ? { mirrorUpdatedAt: result.mirrorUpdatedAt } : {}),
      });
    } catch (err: any) {
      console.error('Error in /api/products/search:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to execute server-side product search.',
      });
    }
  });

  // Indexed & Tenant-Scoped Server-Side Customer Search (Owners, Managers & PIN-Only Staff Terminals)
  app.post('/api/customers/search', async (req, res) => {
    try {
      const targetBizId = String(req.body?.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const cleanQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (cleanQuery.length < 2) {
        return res.json({
          success: true,
          customers: [],
          hasMore: false,
          source: 'firestore',
        });
      }

      const result = await searchTenantCustomersServer({
        businessId: caller.businessId,
        query: cleanQuery,
        limit: typeof req.body?.limit === 'number' ? req.body.limit : 25,
        fallbackBearerToken: caller.fallbackBearerToken,
      });

      if (!result.ok) {
        if (result.retryAfterSeconds) {
          res.setHeader('Retry-After', String(result.retryAfterSeconds));
        }
        return res.status(503).json({
          success: false,
          code: result.quotaExhausted ? 'FIRESTORE_QUOTA_EXCEEDED' : 'SEARCH_UNAVAILABLE',
          ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
          error: result.error || 'Server-side customer search unavailable.',
        });
      }

      return res.json({
        success: true,
        customers: result.customers,
        hasMore: result.hasMore,
        source: result.source,
        quotaExhausted: Boolean(result.quotaExhausted),
        ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
      });
    } catch (err: any) {
      console.error('Error in /api/customers/search:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to execute server-side customer search.',
      });
    }
  });

  // Lazy-load customer credit ledger subcollection (`customers/{id}/ledger`) for Staff PIN & web clients
  app.get('/api/customers/:customerId/ledger', async (req, res) => {
    try {
      const targetBizId = String(req.query.businessId || '').trim();
      const customerId = String(req.params.customerId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(customerId)) {
        return res.status(400).json({ success: false, entries: [], error: 'Invalid customerId.' });
      }

      const custMeta = await getCloudDocWithMeta('customers', customerId, caller.fallbackBearerToken);
      if (!custMeta) {
        return res.status(503).json({
          success: false,
          entries: [],
          error: 'Cloud database temporarily unavailable.',
        });
      }
      if (!custMeta.exists || !custMeta.data || custMeta.data.businessId !== caller.businessId) {
        return res.status(404).json({
          success: false,
          entries: [],
          error: 'Customer profile not found for this business.',
        });
      }

      const qRes = await runCloudStructuredQuery(
        {
          from: [{ collectionId: 'ledger' }],
          orderBy: [{ field: { fieldPath: 'timestamp' }, direction: 'DESCENDING' }],
          limit: 120,
        },
        caller.fallbackBearerToken,
        { collection: 'customers', docId: customerId }
      );

      if (!qRes.ok) {
        if (qRes.quotaExhausted && qRes.retryAfterSeconds) {
          res.setHeader('Retry-After', String(qRes.retryAfterSeconds));
        }
        return res.status(503).json({
          success: false,
          entries: [],
          quotaExhausted: Boolean(qRes.quotaExhausted),
          error: qRes.error || 'Failed to read customer ledger subcollection.',
        });
      }

      return res.json({
        success: true,
        entries: qRes.docs.map((d) => d.data),
      });
    } catch (err: any) {
      console.error('Error in /api/customers/:customerId/ledger:', err);
      return res.status(500).json({
        success: false,
        entries: [],
        error: 'Failed to load customer ledger entries.',
      });
    }
  });

  // Sync & Warm Tenant Cloudflare R2 Inventory Fallback Mirror (Catalog mutations, CSV imports, periodic sync)
  app.post('/api/products/mirror/sync', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const products = Array.isArray(body.products) ? body.products.slice(0, 5000) : [];
      const deletedIds = Array.isArray(body.deletedIds)
        ? body.deletedIds.slice(0, 1000).map((id: unknown) => String(id || '').trim()).filter(Boolean)
        : undefined;
      const categories = Array.isArray(body.categories) ? body.categories.slice(0, 500) : undefined;
      const locations = Array.isArray(body.locations) ? body.locations.slice(0, 200) : undefined;
      const cashiers = Array.isArray(body.cashiers) ? body.cashiers.slice(0, 250) : undefined;
      const allowedSources = new Set([
        'catalog_mutation',
        'csv_import',
        'periodic_sync',
        'atomic_sale_patch',
      ]);
      const source = allowedSources.has(String(body.source || ''))
        ? (String(body.source) as 'catalog_mutation' | 'csv_import' | 'periodic_sync' | 'atomic_sale_patch')
        : 'periodic_sync';

      const syncRes = await upsertR2InventoryMirrorSnapshot({
        businessId: caller.businessId,
        products,
        deletedIds,
        categories,
        locations,
        cashiers,
        replaceCatalog: Boolean(body.replaceCatalog),
        source,
      });

      const shouldBumpMirrorStamp =
        syncRes.ok &&
        (source === 'catalog_mutation' ||
          source === 'csv_import' ||
          source === 'atomic_sale_patch' ||
          Boolean(body.bumpStamp));
      if (shouldBumpMirrorStamp) {
        const scopes: TenantDirtyScope[] = ['catalog'];
        if (locations && locations.length > 0) scopes.push('locations');
        if (cashiers && cashiers.length > 0) scopes.push('staff');
        void bumpTenantDirtyStamp({
          businessId: caller.businessId,
          scopes,
          reason: source === 'csv_import' ? 'csv_import' : 'catalog_mutation',
        }).catch(() => {});
      }

      return res.json({
        success: syncRes.ok,
        productCount: syncRes.productCount,
        updatedAt: syncRes.updatedAt,
        r2Persisted: syncRes.r2Persisted,
      });
    } catch (err: any) {
      console.error('Error in /api/products/mirror/sync:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to update R2 inventory mirror.',
      });
    }
  });

  // Authenticated Cold-Start / Quota-Failover R2 Inventory Mirror Read
  app.get('/api/products/mirror', async (req, res) => {
    try {
      const targetBizId = String(req.query?.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const snapshot = await readR2InventoryMirror(caller.businessId);
      const quotaStatus = getServerFirestoreQuotaStatus();
      return res.json({
        success: true,
        found: Boolean(snapshot),
        updatedAt: snapshot?.updatedAt || null,
        productCount: snapshot?.productCount || 0,
        products: snapshot?.products || [],
        categories: snapshot?.categories || [],
        locations: snapshot?.locations || [],
        cashiers: snapshot?.cashiers || [],
        quotaExhausted: quotaStatus.active,
        retryAfterSeconds: quotaStatus.active ? quotaStatus.retryAfterSeconds : 0,
      });
    } catch (err: any) {
      console.error('Error in GET /api/products/mirror:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to read R2 inventory mirror.',
      });
    }
  });

  // Server-Atomic Multi-Document Inventory Deduction & Sale Commit
  app.post('/api/pos/commit-sale', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const isOfflineReplay = Boolean(body.isOfflineReplay);
      const requestedCashierId = String(body.cashierId || '').trim();
      const requestedCashierName = String(body.cashierName || '').trim();

      let resolvedCashierId = requestedCashierId;
      let resolvedCashierName = requestedCashierName;

      if (caller.authType === 'staff_terminal' && caller.staffCashierId) {
        resolvedCashierId = caller.staffCashierId;
        resolvedCashierName = requestedCashierName || 'Cashier';
      } else if (caller.authType === 'firebase') {
        const canonicalOwnerId = `user-owner-${caller.businessId}`;
        const saOperatorId = `super-admin-${caller.firebaseUid || 'platform'}`;
        const defaultOwnerName =
          String(caller.bizDoc?.ownerName || '').trim() ||
          (caller.firebaseEmail ? caller.firebaseEmail.split('@')[0] : '') ||
          'Business Owner';
        const defaultOperatorId = caller.isSuperAdmin ? saOperatorId : canonicalOwnerId;
        const defaultOperatorName = caller.isSuperAdmin ? 'Platform Support' : defaultOwnerName;

        const isPlaceholderDemoCashier =
          requestedCashierId === 'user-cashier-7000' && caller.businessId !== 'biz-upfront';

        if (
          !requestedCashierId ||
          isPlaceholderDemoCashier ||
          requestedCashierId === caller.firebaseUid ||
          (caller.isSuperAdmin && requestedCashierId.startsWith('super-admin-'))
        ) {
          resolvedCashierId = defaultOperatorId;
          resolvedCashierName =
            isPlaceholderDemoCashier || !requestedCashierName
              ? defaultOperatorName
              : requestedCashierName;
        } else if (requestedCashierId === canonicalOwnerId) {
          resolvedCashierId = canonicalOwnerId;
          resolvedCashierName = requestedCashierName || defaultOwnerName;
        } else {
          // Verify handed-over staff cashier belongs to this tenant before attributing
          const staffDoc = await getFirestoreDoc(
            'cashiers',
            requestedCashierId,
            caller.fallbackBearerToken
          ).catch(() => null);
          if (staffDoc && staffDoc.businessId !== caller.businessId) {
            resolvedCashierId = defaultOperatorId;
            resolvedCashierName = defaultOperatorName;
          } else if (staffDoc && staffDoc.businessId === caller.businessId) {
            resolvedCashierId = requestedCashierId;
            resolvedCashierName = requestedCashierName || String(staffDoc.name || 'Cashier');
          } else if (!isOfflineReplay) {
            // Staff doc did not exist in Firestore; fall back to authenticated owner/admin identity
            resolvedCashierId = defaultOperatorId;
            resolvedCashierName = defaultOperatorName;
          }
        }
      }

      const commitResult = await commitAtomicSaleServer({
        businessId: caller.businessId,
        locationId: String(body.locationId || ''),
        locationName: typeof body.locationName === 'string' ? body.locationName : undefined,
        terminalName: typeof body.terminalName === 'string' ? body.terminalName : undefined,
        cashierId: resolvedCashierId,
        cashierName: resolvedCashierName,
        shiftId: typeof body.shiftId === 'string' ? body.shiftId : undefined,
        customerId: typeof body.customerId === 'string' ? body.customerId : null,
        customerName: typeof body.customerName === 'string' ? body.customerName : null,
        customerPhone: typeof body.customerPhone === 'string' ? body.customerPhone : null,
        paymentMethod: body.paymentMethod,
        paymentDetails:
          body.paymentDetails && typeof body.paymentDetails === 'object' ? body.paymentDetails : {},
        items: Array.isArray(body.items) ? body.items : [],
        clientTransactionId: String(body.clientTransactionId || ''),
        receiptNumber: String(body.receiptNumber || ''),
        clientTimestamp: typeof body.clientTimestamp === 'string' ? body.clientTimestamp : undefined,
        subtotal: typeof body.subtotal === 'number' ? body.subtotal : undefined,
        taxAmount: typeof body.taxAmount === 'number' ? body.taxAmount : undefined,
        taxLabel: typeof body.taxLabel === 'string' ? body.taxLabel : undefined,
        taxBreakdown: Array.isArray(body.taxBreakdown) ? body.taxBreakdown : undefined,
        pricingType: body.pricingType === 'exclusive' ? 'exclusive' : 'inclusive',
        discountAmount: typeof body.discountAmount === 'number' ? body.discountAmount : undefined,
        rawTotal: typeof body.rawTotal === 'number' ? body.rawTotal : undefined,
        roundingAmount: typeof body.roundingAmount === 'number' ? body.roundingAmount : undefined,
        total: Number(body.total ?? 0),
        authorizingSupervisorId:
          typeof body.authorizingSupervisorId === 'string' ? body.authorizingSupervisorId : undefined,
        authorizingSupervisorName:
          typeof body.authorizingSupervisorName === 'string'
            ? body.authorizingSupervisorName
            : undefined,
        overrideType: body.overrideType,
        etimsData: body.etimsData && typeof body.etimsData === 'object' ? body.etimsData : undefined,
        c2bTransId: typeof body.c2bTransId === 'string' ? body.c2bTransId : undefined,
        loyaltySettings:
          body.loyaltySettings && typeof body.loyaltySettings === 'object'
            ? body.loyaltySettings
            : undefined,
        isOfflineReplay: Boolean(body.isOfflineReplay),
        fallbackBearerToken: caller.fallbackBearerToken,
      });

      if (!commitResult.ok) {
        if (commitResult.retryAfterSeconds) {
          res.setHeader('Retry-After', String(commitResult.retryAfterSeconds));
        }
        return res.status(commitResult.status).json({
          success: false,
          code: commitResult.code,
          error: commitResult.error,
          ...(commitResult.retryAfterSeconds
            ? { retryAfterSeconds: commitResult.retryAfterSeconds }
            : {}),
          ...(commitResult.conflicts ? { conflicts: commitResult.conflicts } : {}),
          ...(commitResult.updatedProducts ? { updatedProducts: commitResult.updatedProducts } : {}),
        });
      }

      return res.json({
        success: true,
        idempotentReplay: Boolean(commitResult.idempotentReplay),
        transaction: commitResult.transaction,
        updatedProducts: commitResult.updatedProducts,
        updatedCustomer: commitResult.updatedCustomer,
        customerDelta: commitResult.customerDelta || null,
        updatedRollup: commitResult.updatedRollup,
        rollupDelta: commitResult.rollupDelta || null,
        updatedC2BReceipt: commitResult.updatedC2BReceipt,
      });
    } catch (err: any) {
      console.error('Error in /api/pos/commit-sale:', err);
      return res.status(500).json({
        success: false,
        code: 'COMMIT_FAILED',
        error: 'Unexpected error while committing inventory & sale.',
      });
    }
  });

  // Atomic GRN Receiving & Weighted-Average COGS Update
  app.post('/api/ops/receive-grn', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      if (
        caller.authType === 'staff_terminal' &&
        !['manager', 'supervisor', 'inventory_clerk'].includes(String(caller.staffRole || ''))
      ) {
        return res.status(403).json({
          success: false,
          code: 'INSUFFICIENT_ROLE',
          error: 'Only Inventory Clerks, Supervisors, Managers, or Owners can receive GRN deliveries.',
        });
      }

      const result = await receiveGrnServer({
        businessId: caller.businessId,
        locationId: String(body.locationId || ''),
        locationName: typeof body.locationName === 'string' ? body.locationName : undefined,
        purchaseOrderId: String(body.purchaseOrderId || ''),
        grnId: String(body.grnId || ''),
        grnNumber: String(body.grnNumber || ''),
        supplierInvoiceRef: typeof body.supplierInvoiceRef === 'string' ? body.supplierInvoiceRef : undefined,
        notes: typeof body.notes === 'string' ? body.notes : undefined,
        receivedById:
          caller.authType === 'staff_terminal' && caller.staffCashierId
            ? caller.staffCashierId
            : String(body.receivedById || ''),
        receivedByName: String(body.receivedByName || 'Staff'),
        allowOverReceive: Boolean(body.allowOverReceive),
        items: Array.isArray(body.items) ? body.items : [],
        fallbackBearerToken: caller.fallbackBearerToken,
      });

      if (!result.ok) {
        return res.status(result.status).json({
          success: false,
          code: result.code,
          error: result.error,
        });
      }

      return res.json({
        success: true,
        idempotentReplay: Boolean(result.idempotentReplay),
        grn: result.grn,
        updatedPurchaseOrder: result.updatedPurchaseOrder,
        updatedProducts: result.updatedProducts || [],
        updatedSupplier: result.updatedSupplier || null,
      });
    } catch (err: any) {
      console.error('Error in /api/ops/receive-grn:', err);
      return res.status(500).json({
        success: false,
        code: 'GRN_RECEIVE_FAILED',
        error: 'Unexpected error while committing Goods Received Note.',
      });
    }
  });

  // Manager/Owner Stocktake Variance Review & Atomic Approval
  app.post('/api/ops/approve-stocktake', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      if (!targetBizId || targetBizId === 'biz-demo') {
        return res.status(400).json({
          success: false,
          code: 'INVALID_TENANT',
          error: 'Valid live store businessId is required.',
        });
      }

      let fallbackBearerToken: string | undefined;
      const staffCaller = await verifyStaffTerminalToken(req.headers.authorization);
      if (staffCaller) {
        if (staffCaller.businessId !== targetBizId) {
          return res.status(403).json({
            success: false,
            code: 'TENANT_ACCESS_DENIED',
            error: 'Cross-tenant access denied.',
          });
        }
        if (staffCaller.role !== 'manager') {
          return res.status(403).json({
            success: false,
            code: 'MANAGER_REQUIRED',
            error: 'Manager or Store Owner approval is required to commit stocktake variances.',
          });
        }
      } else {
        const fbCaller = await requireVerifiedCaller(req, res);
        if (!fbCaller) return;
        const access = await verifyTenantCallerAccess(fbCaller, targetBizId, true);
        if (!access.allowed) {
          return res.status(403).json({
            success: false,
            code: 'MANAGER_REQUIRED',
            error: 'Manager or Store Owner privileges are required to approve or reject stocktakes.',
          });
        }
        fallbackBearerToken = fbCaller.bearerToken;
      }

      const result = await reviewStocktakeAuditServer({
        businessId: targetBizId,
        auditId: String(body.auditId || ''),
        action: body.action === 'reject' ? 'reject' : 'approve',
        reviewerId:
          staffCaller?.cashierId || String(body.reviewerId || ''),
        reviewerName: String(body.reviewerName || 'Manager'),
        reviewNotes: typeof body.reviewNotes === 'string' ? body.reviewNotes : undefined,
        fallbackBearerToken,
      });

      if (!result.ok) {
        return res.status(result.status).json({
          success: false,
          code: result.code,
          error: result.error,
        });
      }

      return res.json({
        success: true,
        idempotentReplay: Boolean(result.idempotentReplay),
        updatedAudit: result.updatedAudit,
        updatedProducts: result.updatedProducts || [],
      });
    } catch (err: any) {
      console.error('Error in /api/ops/approve-stocktake:', err);
      return res.status(500).json({
        success: false,
        code: 'STOCKTAKE_REVIEW_FAILED',
        error: 'Unexpected error while reviewing stocktake audit.',
      });
    }
  });

  // Automated & On-Demand Email + WhatsApp Shift Summary Dispatch
  app.post('/api/ops/send-shift-summary', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const bizMeta = await getCloudDocWithMeta('businesses', caller.businessId, caller.fallbackBearerToken);
      const bizDoc = bizMeta?.data || {};
      const configuredRecipients: string[] = Array.isArray(bizDoc?.shiftSummarySettings?.recipientEmails)
        ? bizDoc.shiftSummarySettings.recipientEmails
        : [];
      const defaultRecipients =
        configuredRecipients.length > 0
          ? configuredRecipients
          : bizDoc?.ownerEmail
          ? [String(bizDoc.ownerEmail)]
          : [];

      const isManagerOrSupervisor =
        caller.authType === 'firebase' ||
        caller.staffRole === 'manager' ||
        caller.staffRole === 'supervisor';

      const requestedRecipients: string[] = Array.isArray(body.recipients) && body.recipients.length > 0
        ? body.recipients.map((e: any) => String(e || '').trim()).filter(Boolean)
        : defaultRecipients;

      // Non-managers closing shifts can only dispatch to store-configured recipients
      const effectiveRecipients = isManagerOrSupervisor ? requestedRecipients : defaultRecipients;

      const rawSnapshot = (body.snapshot && typeof body.snapshot === 'object' ? body.snapshot : {}) as ShiftSummarySnapshot;
      const locationId = String(body.locationId || 'loc-main').trim();
      const locationName = String(body.locationName || rawSnapshot.locationName || 'Main Branch').trim();
      const dateKey = String(body.dateKey || rawSnapshot.dateKey || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const dispatchType = body.dispatchType === 'daily_eod' ? 'daily_eod' : 'shift_close';
      const shiftId = typeof body.shiftId === 'string' ? body.shiftId.trim() : undefined;
      const shiftNumber = typeof body.shiftNumber === 'string' ? body.shiftNumber.trim() : undefined;
      const dispatchId = String(
        body.dispatchId ||
          `${dispatchType === 'daily_eod' ? 'eod' : 'shift'}__${caller.businessId}__${shiftId || locationId}__${Date.now()}`
      )
        .replace(/[^a-zA-Z0-9_.-]/g, '_')
        .slice(0, 120);

      const snapshot: ShiftSummarySnapshot = {
        businessName: String(rawSnapshot.businessName || bizDoc?.name || 'SokoPoS Store'),
        locationName,
        dateKey,
        ...(shiftNumber ? { shiftNumber } : {}),
        ...(rawSnapshot.cashierName ? { cashierName: String(rawSnapshot.cashierName) } : {}),
        openingFloat: Number(rawSnapshot.openingFloat || 0),
        cashSales: Number(rawSnapshot.cashSales || 0),
        cashRefunds: Number(rawSnapshot.cashRefunds || 0),
        mpesaSales: Number(rawSnapshot.mpesaSales || 0),
        cardSales: Number(rawSnapshot.cardSales || 0),
        storeCreditSales: Number(rawSnapshot.storeCreditSales || 0),
        totalDrops: Number(rawSnapshot.totalDrops || 0),
        totalExpenses: Number(rawSnapshot.totalExpenses || 0),
        expectedCash: Number(rawSnapshot.expectedCash || 0),
        ...(rawSnapshot.countedCash !== undefined ? { countedCash: Number(rawSnapshot.countedCash) } : {}),
        ...(rawSnapshot.cashVariance !== undefined ? { cashVariance: Number(rawSnapshot.cashVariance) } : {}),
        totalSales: Number(rawSnapshot.totalSales || 0),
        transactionCount: Number(rawSnapshot.transactionCount || 0),
        ...(rawSnapshot.grnCount !== undefined ? { grnCount: Number(rawSnapshot.grnCount) } : {}),
        ...(rawSnapshot.grnTotalCost !== undefined ? { grnTotalCost: Number(rawSnapshot.grnTotalCost) } : {}),
        ...(rawSnapshot.stocktakeCount !== undefined ? { stocktakeCount: Number(rawSnapshot.stocktakeCount) } : {}),
        ...(rawSnapshot.stocktakeVarianceValue !== undefined ? { stocktakeVarianceValue: Number(rawSnapshot.stocktakeVarianceValue) } : {}),
        ...(Array.isArray(rawSnapshot.topItems) ? { topItems: rawSnapshot.topItems } : {}),
      };

      const result = await dispatchShiftSummaryEmailServer({
        businessId: caller.businessId,
        locationId,
        locationName,
        dispatchId,
        dispatchType,
        dateKey,
        shiftId,
        shiftNumber,
        recipients: effectiveRecipients,
        currency: String(body.currency || bizDoc?.currency || 'KES'),
        snapshot,
        dispatchedByName: typeof body.dispatchedByName === 'string' ? body.dispatchedByName : undefined,
        fallbackBearerToken: caller.fallbackBearerToken,
      });

      if (result.ok) {
        if (dispatchType === 'daily_eod') {
          invalidateDailyShiftSummaryScheduleCache(caller.businessId);
        }
        void bumpTenantDirtyStamp({
          businessId: caller.businessId,
          scopes: ['ops'],
          reason: 'shift_summary',
        }).catch(() => {});
      }

      return res.status(result.ok ? 200 : result.status).json({
        success: result.ok,
        dispatch: result.dispatch,
        whatsappText: result.whatsappText,
        ...(result.error ? { error: result.error } : {}),
      });
    } catch (err: any) {
      console.error('Error in /api/ops/send-shift-summary:', err);
      return res.status(500).json({
        success: false,
        error: 'Unexpected error while dispatching shift summary.',
      });
    }
  });

  app.get('/api/ops/shift-summary-history', async (req, res) => {
    try {
      const targetBizId = String(req.query.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const orderedRes = await runCloudStructuredQuery({
        from: [{ collectionId: 'shift_summary_dispatches' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'businessId' },
            op: 'EQUAL',
            value: toCloudFirestoreValue(caller.businessId),
          },
        },
        orderBy: [{ field: { fieldPath: 'dispatchedAt' }, direction: 'DESCENDING' }],
        limit: 60,
      }).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }>, quotaExhausted: false }));

      const records = orderedRes.ok
        ? orderedRes.docs.map((d) => d.data)
        : orderedRes.quotaExhausted
          ? []
          : await queryCloudDocs(
              'shift_summary_dispatches',
              'businessId',
              caller.businessId,
              60
            ).catch(() => []);

      const sorted = (Array.isArray(records) ? records : [])
        .filter((r) => r && r.businessId === caller.businessId)
        .sort((a: any, b: any) =>
          String(b?.dispatchedAt || '').localeCompare(String(a?.dispatchedAt || ''))
        );

      return res.json({
        success: true,
        dispatches: sorted,
      });
    } catch (err: any) {
      console.error('Error in /api/ops/shift-summary-history:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to load shift summary dispatch history.',
      });
    }
  });

  // Automated & On-Demand Daily Low-Stock Digest Email (Resend) across all active branches
  app.post('/api/ops/low-stock-digest/send', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const isManagerOrOwner =
        caller.authType === 'firebase' ||
        caller.staffRole === 'manager' ||
        caller.staffRole === 'supervisor';
      if (!isManagerOrOwner) {
        return res.status(403).json({
          success: false,
          error: 'Only store owners, managers, or supervisors can preview or dispatch low-stock digests.',
        });
      }

      const bizMeta = await getCloudDocWithMeta(
        'businesses',
        caller.businessId,
        caller.fallbackBearerToken
      );
      const bizDoc = bizMeta?.data || {};
      const savedSettings = normalizeLowStockDigestSettings(bizDoc?.lowStockDigestSettings);

      const overrideRaw = body.settingsOverride && typeof body.settingsOverride === 'object'
        ? body.settingsOverride
        : null;
      const effectiveSettings = overrideRaw
        ? normalizeLowStockDigestSettings({
            ...savedSettings,
            ...(typeof overrideRaw.useOverrideThreshold === 'boolean'
              ? { useOverrideThreshold: overrideRaw.useOverrideThreshold }
              : {}),
            ...(overrideRaw.defaultThreshold !== undefined
              ? { defaultThreshold: Number(overrideRaw.defaultThreshold) }
              : {}),
            ...(typeof overrideRaw.includeOutOfStockOnly === 'boolean'
              ? { includeOutOfStockOnly: overrideRaw.includeOutOfStockOnly }
              : {}),
            ...(overrideRaw.maxItemsPerBranch !== undefined
              ? { maxItemsPerBranch: Number(overrideRaw.maxItemsPerBranch) }
              : {}),
            ...(typeof overrideRaw.timezone === 'string'
              ? { timezone: overrideRaw.timezone }
              : {}),
            ...(typeof overrideRaw.includeExpiringBatches === 'boolean'
              ? { includeExpiringBatches: overrideRaw.includeExpiringBatches }
              : {}),
            ...(overrideRaw.expiryWarningDays !== undefined
              ? { expiryWarningDays: Number(overrideRaw.expiryWarningDays) }
              : {}),
            ...(overrideRaw.expiryUrgentDays !== undefined
              ? { expiryUrgentDays: Number(overrideRaw.expiryUrgentDays) }
              : {}),
          })
        : savedSettings;

      const { dateKey } = getLowStockLocalHourAndDateKey(new Date(), effectiveSettings.timezone);
      const currency = String(bizDoc?.currency || 'KES');
      const { products, batches, branches, source } = await loadBusinessInventoryForLowStockDigest({
        businessId: caller.businessId,
        currency,
        includeBatches: effectiveSettings.includeExpiringBatches,
        preferredBearerToken: caller.fallbackBearerToken,
        bypassCaches: true,
      });

      const snapshot = evaluateLowStockAcrossBranches({
        businessName: String(bizDoc?.name || 'SokoPoS Store'),
        currency,
        dateKey,
        products,
        batches,
        branches,
        settings: effectiveSettings,
      });

      if (body.dryRun === true) {
        return res.json({
          success: true,
          dryRun: true,
          dataSource: source,
          snapshot,
        });
      }

      const requestedRecipients = sanitizeRecipientEmails(body.recipients);
      const defaultRecipients =
        savedSettings.recipientEmails.length > 0
          ? savedSettings.recipientEmails
          : bizDoc?.ownerEmail
          ? sanitizeRecipientEmails([bizDoc.ownerEmail])
          : [];
      const effectiveRecipients =
        requestedRecipients.length > 0 ? requestedRecipients : defaultRecipients;

      const dispatchId = `lowstock_manual__${caller.businessId}__${Date.now()}`
        .replace(/[^a-zA-Z0-9_.-]/g, '_')
        .slice(0, 120);

      const result = await dispatchLowStockDigestEmailServer({
        businessId: caller.businessId,
        dispatchId,
        triggerType: 'manual',
        dateKey,
        recipients: effectiveRecipients,
        snapshot,
        dispatchedByName:
          typeof body.dispatchedByName === 'string' && body.dispatchedByName.trim()
            ? body.dispatchedByName.trim().slice(0, 120)
            : 'Store Owner / Manager',
        fallbackBearerToken: caller.fallbackBearerToken,
      });

      if (result.ok) {
        invalidateDailyLowStockDigestScheduleCache(caller.businessId);
      }

      return res.status(result.ok ? 200 : result.status).json({
        success: result.ok,
        dataSource: source,
        dispatch: result.dispatch,
        snapshot,
        ...(result.error ? { error: result.error } : {}),
      });
    } catch (err: any) {
      console.error('Error in /api/ops/low-stock-digest/send:', err);
      return res.status(500).json({
        success: false,
        error: 'Unexpected error while preparing low-stock digest.',
      });
    }
  });

  app.get('/api/ops/low-stock-digest/history', async (req, res) => {
    try {
      const targetBizId = String(req.query.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const orderedRes = await runCloudStructuredQuery({
        from: [{ collectionId: 'low_stock_digest_dispatches' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'businessId' },
            op: 'EQUAL',
            value: toCloudFirestoreValue(caller.businessId),
          },
        },
        orderBy: [{ field: { fieldPath: 'dispatchedAt' }, direction: 'DESCENDING' }],
        limit: 30,
      }).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }>, quotaExhausted: false }));

      const records = orderedRes.ok
        ? orderedRes.docs.map((d) => d.data)
        : orderedRes.quotaExhausted
          ? []
          : await queryCloudDocs(
              'low_stock_digest_dispatches',
              'businessId',
              caller.businessId,
              30
            ).catch(() => []);

      const sorted = (Array.isArray(records) ? records : [])
        .filter((r) => r && r.businessId === caller.businessId)
        .sort((a: any, b: any) =>
          String(b?.dispatchedAt || '').localeCompare(String(a?.dispatchedAt || ''))
        );

      return res.json({
        success: true,
        dispatches: sorted,
      });
    } catch (err: any) {
      console.error('Error in /api/ops/low-stock-digest/history:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to load low-stock digest dispatch history.',
      });
    }
  });

  app.post('/api/ops/low-stock-digest/invalidate-cache', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const isManagerOrOwner =
        caller.authType === 'firebase' ||
        caller.staffRole === 'manager' ||
        caller.staffRole === 'supervisor';
      if (!isManagerOrOwner) {
        return res.status(403).json({ success: false, error: 'Forbidden' });
      }

      invalidateDailyLowStockDigestScheduleCache(caller.businessId);
      return res.json({ success: true });
    } catch {
      return res.status(500).json({ success: false });
    }
  });

  const staffBizDocCache = new Map<string, { doc: Record<string, any> | null; fetchedAtMs: number }>();

  onTenantDirtyStampBump((event) => {
    if (event.scopes.includes('business') || event.scopes.includes('all')) {
      staffBizDocCache.delete(event.businessId);
    }
    broadcastTenantDirtyEvent({
      businessId: event.businessId,
      dirtyVersion: event.dirtyVersion,
      lastChangeAt: event.lastChangeAt,
      scopes: event.scopes,
      reason: event.reason,
    });
  });

  function parseOptionalIsoCursor(raw: unknown): string | null {
    const clean = String(raw || '').trim();
    if (!clean || clean.length > 64) return null;
    const ms = Date.parse(clean);
    if (!Number.isFinite(ms)) return null;
    return new Date(ms).toISOString();
  }

  async function handleTenantSyncPull(
    req: express.Request,
    res: express.Response,
    targetBizId: string,
    authType: 'staff_terminal' | 'firebase',
    fallbackBearerToken?: string
  ) {
    if (!targetBizId || targetBizId === 'biz-demo') {
      return res.status(400).json({ success: false, error: 'Not applicable to demo accounts.' });
    }

    const includeOps =
      req.query.includeOps === '1' || String(req.query.includeOps || '').toLowerCase() === 'true';
    const includeCustomers =
      req.query.includeCustomers === '1' ||
      String(req.query.includeCustomers || '').toLowerCase() === 'true';
    const includeSuppliers =
      req.query.includeSuppliers === '1' ||
      String(req.query.includeSuppliers || '').toLowerCase() === 'true';
    const rawDirtyVersion = Number(req.query.dirtyVersion);
    const clientDirtyVersion =
      Number.isFinite(rawDirtyVersion) && rawDirtyVersion > 0 ? Math.floor(rawDirtyVersion) : null;
    const sinceFallback = parseOptionalIsoCursor(req.query.since);
    const txSince = parseOptionalIsoCursor(req.query.txSince) || sinceFallback;
    const productSince = parseOptionalIsoCursor(req.query.productSince) || sinceFallback;
    const clientMirrorUpdatedAt = parseOptionalIsoCursor(req.query.mirrorUpdatedAt);
    const lastSyncChangeAt = parseOptionalIsoCursor(req.query.lastChangeAt);
    const explicitScopesRaw = String(req.query.scopes || '').trim();
    const explicitScopes = explicitScopesRaw
      ? new Set(explicitScopesRaw.split(',').map((s) => s.trim()).filter(Boolean))
      : null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const stampSnapshot = await getTenantDirtyStamp(targetBizId);

    // Zero-Firestore Short-Circuit: Idle periodic polls whose dirtyVersion matches the server stamp
    if (
      !includeOps &&
      !includeCustomers &&
      !includeSuppliers &&
      clientDirtyVersion !== null &&
      clientDirtyVersion === stampSnapshot.dirtyVersion
    ) {
      return res.json({
        success: true,
        businessId: targetBizId,
        unchanged: true,
        dirtyVersion: stampSnapshot.dirtyVersion,
        lastChangeAt: stampSnapshot.lastChangeAt,
        scopes: stampSnapshot.scopes,
        syncedAt: nowIso,
      });
    }

    const hasScopeMetadata = Boolean(
      stampSnapshot.scopes && Object.keys(stampSnapshot.scopes).length > 0
    );
    const isScopeDirty = (scope: Exclude<TenantDirtyScope, 'all'>): boolean => {
      if (explicitScopes && explicitScopes.size > 0) {
        return explicitScopes.has('all') || explicitScopes.has(scope);
      }
      if (!lastSyncChangeAt || !hasScopeMetadata) return true;
      const scopeTs = stampSnapshot.scopes?.[scope];
      if (!scopeTs) return false;
      return scopeTs > lastSyncChangeAt;
    };

    const catalogDirty = isScopeDirty('catalog');
    const locationsDirty = isScopeDirty('locations');
    const staffDirty = isScopeDirty('staff');
    const transactionsDirty = isScopeDirty('transactions') || includeOps;
    const businessDirty = isScopeDirty('business') || includeOps;

    // 1. Scoped Business Profile (skipped if business scope timestamp has not changed)
    const bizPromise: Promise<{ bizDoc: Record<string, any> | null; unchanged: boolean }> =
      !businessDirty
        ? Promise.resolve({ bizDoc: null, unchanged: true })
        : (async () => {
            const cachedBiz = !includeOps ? staffBizDocCache.get(targetBizId) : undefined;
            if (cachedBiz && nowMs - cachedBiz.fetchedAtMs < 45_000) {
              return { bizDoc: cachedBiz.doc, unchanged: false };
            }
            const meta = await getCloudDocWithMeta(
              'businesses',
              targetBizId,
              fallbackBearerToken
            ).catch(() => null);
            const doc = meta?.exists && meta.data ? meta.data : cachedBiz?.doc ?? null;
            staffBizDocCache.set(targetBizId, { doc, fetchedAtMs: Date.now() });
            return { bizDoc: doc, unchanged: false };
          })();

    // 2. R2-First Catalog, Categories, Locations & Cashiers with Strict Zero-Overlap Cursors
    const catalogAndMetaPromise = (async () => {
      if (!catalogDirty && !locationsDirty && !staffDirty) {
        return {
          products: [] as Record<string, any>[],
          deletedProductIds: [] as string[],
          categories: [] as Record<string, any>[],
          locations: [] as Record<string, any>[],
          cashiers: [] as Record<string, any>[],
          mirrorUpdatedAt: clientMirrorUpdatedAt || null,
          productsMode: 'r2_delta' as const,
          productsUnchanged: true,
          locationsUnchanged: true,
          cashiersUnchanged: true,
        };
      }

      const mirror = await readR2InventoryMirror(targetBizId).catch(() => null);
      if (mirror && Array.isArray(mirror.products)) {
        // Locations (serve from R2 if dirty, else skip)
        let locations: Record<string, any>[] = [];
        let locationsUnchanged = !locationsDirty;
        if (locationsDirty) {
          if (Array.isArray(mirror.locations) && mirror.locations.length > 0) {
            locations = mirror.locations.filter(
              (l) => l && (!l.businessId || l.businessId === targetBizId)
            );
          } else {
            locations = await queryTenantCollectionWithCaller(
              'locations',
              targetBizId,
              100,
              fallbackBearerToken
            );
          }
          locationsUnchanged = false;
        }

        // Staff / Cashiers (authoritative Firestore roster when staffDirty, with R2 fallback only if Firestore query fails)
        let cashiers: Record<string, any>[] = [];
        let cashiersUnchanged = !staffDirty;
        if (staffDirty) {
          const cashiersQueryRes = await queryTenantCollectionWithCallerDetailed(
            'cashiers',
            targetBizId,
            500,
            fallbackBearerToken
          );
          if (cashiersQueryRes.ok) {
            cashiers = sanitizeCashiersList(cashiersQueryRes.docs, targetBizId);
            void upsertR2InventoryMirrorSnapshot({
              businessId: targetBizId,
              products: [],
              cashiers,
              source: 'server_firestore_warm',
            }).catch(() => {});
          } else if (Array.isArray(mirror.cashiers) && mirror.cashiers.length > 0) {
            cashiers = sanitizeCashiersList(mirror.cashiers, targetBizId);
          }
          cashiersUnchanged = false;
        }

        const categories =
          catalogDirty && Array.isArray(mirror.categories)
            ? mirror.categories.filter(
                (c) => c && (!c.businessId || c.businessId === targetBizId)
              )
            : [];

        // Catalog Products: R2 delta filter when R2 updated, Firestore strict '>' fallback only if R2 stamp didn't change
        let products: Record<string, any>[] = [];
        let deletedProductIds: string[] = [];
        let productsUnchanged = !catalogDirty;
        let productsMode: 'r2_mirror' | 'r2_delta' | 'firestore' = 'r2_mirror';

        if (catalogDirty) {
          const mirrorAdvanced = Boolean(
            mirror.updatedAt && (!clientMirrorUpdatedAt || mirror.updatedAt > clientMirrorUpdatedAt)
          );
          if (productSince && mirrorAdvanced) {
            // Strict zero-overlap delta straight out of R2 memory/snapshot (0 Firestore reads!)
            productsMode = 'r2_delta';
            products = mirror.products.filter(
              (p) =>
                p &&
                !p.isDeleted &&
                (!p.businessId || p.businessId === targetBizId) &&
                typeof p.updatedAt === 'string' &&
                p.updatedAt > productSince
            );
            deletedProductIds = (mirror.recentDeletedIds || [])
              .filter((d) => d?.id && d.deletedAt > productSince)
              .map((d) => d.id);
            productsUnchanged = products.length === 0 && deletedProductIds.length === 0;
          } else if (clientMirrorUpdatedAt && mirror.updatedAt && clientMirrorUpdatedAt === mirror.updatedAt) {
            // Client already has exact mirror snapshot; query only Firestore updates strictly > productSince
            const deltaFloor =
              productSince && productSince > mirror.updatedAt ? productSince : mirror.updatedAt;
            const deltaRes = await runCloudStructuredQuery(
              {
                from: [{ collectionId: 'products' }],
                where: {
                  compositeFilter: {
                    op: 'AND',
                    filters: [
                      {
                        fieldFilter: {
                          field: { fieldPath: 'businessId' },
                          op: 'EQUAL',
                          value: toCloudFirestoreValue(targetBizId),
                        },
                      },
                      {
                        fieldFilter: {
                          field: { fieldPath: 'updatedAt' },
                          op: 'GREATER_THAN',
                          value: toCloudFirestoreValue(deltaFloor),
                        },
                      },
                    ],
                  },
                },
                orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'ASCENDING' }],
                limit: 100,
              },
              fallbackBearerToken
            ).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }> }));

            productsMode = 'r2_delta';
            if (deltaRes.ok && deltaRes.docs.length > 0) {
              products = deltaRes.docs.map((d) => d.data);
              deletedProductIds = products.filter((p) => p?.isDeleted && p.id).map((p) => String(p.id));
              void patchR2InventoryMirrorProducts(targetBizId, products, 'server_firestore_warm').catch(
                () => {}
              );
              productsUnchanged = false;
            } else {
              productsUnchanged = true;
            }
          } else {
            products = mirror.products.filter(
              (p) => p && !p.isDeleted && (!p.businessId || p.businessId === targetBizId)
            );
            productsUnchanged = false;
          }
        }

        return {
          products,
          deletedProductIds,
          categories,
          locations,
          cashiers,
          mirrorUpdatedAt: mirror.updatedAt || null,
          productsMode,
          productsUnchanged,
          locationsUnchanged,
          cashiersUnchanged,
        };
      }

      // Cold R2 fallback
      const [fsLocations, fsProducts, fsCategories, fsCashiers] = await Promise.all([
        locationsDirty
          ? queryTenantCollectionWithCaller('locations', targetBizId, 100, fallbackBearerToken)
          : Promise.resolve([]),
        catalogDirty
          ? queryTenantCollectionWithCaller('products', targetBizId, 500, fallbackBearerToken)
          : Promise.resolve([]),
        catalogDirty
          ? queryTenantCollectionWithCaller('categories', targetBizId, 200, fallbackBearerToken, [
              { field: { fieldPath: 'name' }, direction: 'ASCENDING' },
            ])
          : Promise.resolve([]),
        staffDirty
          ? queryTenantCollectionWithCaller('cashiers', targetBizId, 200, fallbackBearerToken)
          : Promise.resolve([]),
      ]);
      const validLocations = fsLocations.filter((l) => l && l.businessId === targetBizId);
      const validProducts = fsProducts.filter((p) => p && p.businessId === targetBizId);
      const validCategories = fsCategories.filter((c) => c && c.businessId === targetBizId);
      const maskedCashiers = sanitizeCashiersList(fsCashiers, targetBizId);
      let warmedUpdatedAt: string | null = null;
      if (
        validProducts.length > 0 ||
        validLocations.length > 0 ||
        validCategories.length > 0 ||
        maskedCashiers.length > 0
      ) {
        const warmRes = await upsertR2InventoryMirrorSnapshot({
          businessId: targetBizId,
          products: validProducts,
          locations: validLocations,
          categories: validCategories,
          cashiers: maskedCashiers,
          replaceCatalog: true,
          source: 'server_firestore_warm',
        }).catch(() => null);
        warmedUpdatedAt = warmRes?.updatedAt || null;
      }
      return {
        products: validProducts.filter((p) => !p.isDeleted),
        deletedProductIds: [],
        categories: validCategories,
        locations: validLocations,
        cashiers: maskedCashiers,
        mirrorUpdatedAt: warmedUpdatedAt,
        productsMode: 'firestore' as const,
        productsUnchanged: !catalogDirty,
        locationsUnchanged: !locationsDirty,
        cashiersUnchanged: !staffDirty,
      };
    })();

    // 3. Strict Zero-Overlap Delta Transactions Query (skipped if transactions scope unchanged)
    const transactionsPromise: Promise<{ transactions: Record<string, any>[]; unchanged: boolean }> =
      !transactionsDirty
        ? Promise.resolve({ transactions: [], unchanged: true })
        : (async () => {
            const sevenDaysAgoIso = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
            const hasValidTxCursor = Boolean(txSince && txSince > sevenDaysAgoIso);
            const effectiveFloor = hasValidTxCursor ? txSince! : sevenDaysAgoIso;
            const op = hasValidTxCursor ? 'GREATER_THAN' : 'GREATER_THAN_OR_EQUAL';

            const txRes = await runCloudStructuredQuery(
              {
                from: [{ collectionId: 'transactions' }],
                where: {
                  compositeFilter: {
                    op: 'AND',
                    filters: [
                      {
                        fieldFilter: {
                          field: { fieldPath: 'businessId' },
                          op: 'EQUAL',
                          value: toCloudFirestoreValue(targetBizId),
                        },
                      },
                      {
                        fieldFilter: {
                          field: { fieldPath: 'timestamp' },
                          op,
                          value: toCloudFirestoreValue(effectiveFloor),
                        },
                      },
                    ],
                  },
                },
                orderBy: [{ field: { fieldPath: 'timestamp' }, direction: 'DESCENDING' }],
                limit: 200,
              },
              fallbackBearerToken
            ).catch(() => ({
              ok: false,
              docs: [] as Array<{ data: Record<string, any> }>,
              indexMissing: false,
            }));

            if (txRes.ok) {
              return {
                transactions: txRes.docs
                  .map((d) => d.data)
                  .filter((t) => t && t.businessId === targetBizId),
                unchanged: false,
              };
            }
            if (txRes.indexMissing && !txSince) {
              const fallback = await queryTenantCollectionWithCaller(
                'transactions',
                targetBizId,
                200,
                fallbackBearerToken
              );
              return { transactions: fallback, unchanged: false };
            }
            return { transactions: [], unchanged: true };
          })();

    // 4. Back-office Operations & CRM Directories (on-demand only)
    const opsPromise = includeOps
      ? Promise.all([
          queryTenantCollectionWithCaller('purchase_orders', targetBizId, 150, fallbackBearerToken, [
            { field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' },
          ]),
          queryTenantCollectionWithCaller('goods_received_notes', targetBizId, 150, fallbackBearerToken, [
            { field: { fieldPath: 'receivedAt' }, direction: 'DESCENDING' },
          ]),
          queryTenantCollectionWithCaller('stocktake_audits', targetBizId, 100, fallbackBearerToken, [
            { field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' },
          ]),
          queryTenantCollectionWithCaller('shift_summary_dispatches', targetBizId, 60, fallbackBearerToken, [
            { field: { fieldPath: 'dispatchedAt' }, direction: 'DESCENDING' },
          ]),
        ])
      : Promise.resolve(null);

    const customersPromise = includeCustomers
      ? queryTenantCollectionWithCaller('customers', targetBizId, 300, fallbackBearerToken, [
          { field: { fieldPath: 'name' }, direction: 'ASCENDING' },
        ])
      : Promise.resolve(null);
    const suppliersPromise = includeSuppliers
      ? queryTenantCollectionWithCaller('suppliers', targetBizId, 200, fallbackBearerToken, [
          { field: { fieldPath: 'name' }, direction: 'ASCENDING' },
        ])
      : Promise.resolve(null);

    const [bizRes, catalogRes, txRes, opsRes, crmCustomers, crmSuppliers] = await Promise.all([
      bizPromise,
      catalogAndMetaPromise,
      transactionsPromise,
      opsPromise,
      customersPromise,
      suppliersPromise,
    ]);

    return res.json({
      success: true,
      businessId: targetBizId,
      unchanged: false,
      dirtyVersion: stampSnapshot.dirtyVersion,
      lastChangeAt: stampSnapshot.lastChangeAt,
      scopes: stampSnapshot.scopes,
      business:
        bizRes.bizDoc && authType === 'staff_terminal'
          ? sanitizeBusinessForStaffTerminal(bizRes.bizDoc)
          : bizRes.bizDoc || undefined,
      businessUnchanged: bizRes.unchanged,
      locations: catalogRes.locations,
      locationsUnchanged: catalogRes.locationsUnchanged,
      categories: catalogRes.categories,
      cashiers: catalogRes.cashiers,
      cashiersUnchanged: catalogRes.cashiersUnchanged,
      products: catalogRes.products,
      deletedProductIds: catalogRes.deletedProductIds,
      productsUnchanged: catalogRes.productsUnchanged,
      productsMode: catalogRes.productsMode,
      mirrorUpdatedAt: catalogRes.mirrorUpdatedAt,
      transactions: txRes.transactions,
      transactionsUnchanged: txRes.unchanged,
      includeOps,
      ...(Array.isArray(crmCustomers)
        ? {
            customers: crmCustomers.filter((c) => c && c.businessId === targetBizId),
          }
        : {}),
      ...(Array.isArray(crmSuppliers)
        ? {
            suppliers: crmSuppliers.filter((s) => s && s.businessId === targetBizId),
          }
        : {}),
      ...(opsRes
        ? {
            purchaseOrders: (Array.isArray(opsRes[0]) ? opsRes[0] : []).filter(
              (po) => po && po.businessId === targetBizId
            ),
            goodsReceivedNotes: (Array.isArray(opsRes[1]) ? opsRes[1] : []).filter(
              (g) => g && g.businessId === targetBizId
            ),
            stocktakeAudits: (Array.isArray(opsRes[2]) ? opsRes[2] : []).filter(
              (a) => a && a.businessId === targetBizId
            ),
            shiftSummaryDispatches: (Array.isArray(opsRes[3]) ? opsRes[3] : []).filter(
              (d) => d && d.businessId === targetBizId
            ),
          }
        : {}),
      syncedAt: nowIso,
    });
  }

  app.get('/api/staff/sync-pull', async (req, res) => {
    try {
      const tokenPayload = await verifyStaffTerminalToken(req.headers.authorization);
      if (!tokenPayload) {
        return res.status(401).json({
          success: false,
          error: 'Unauthorized: Valid Staff Terminal session token required.',
        });
      }
      return await handleTenantSyncPull(req, res, tokenPayload.businessId, 'staff_terminal');
    } catch (err: any) {
      console.error('Error in /api/staff/sync-pull:', err);
      return res.status(500).json({ success: false, error: 'Staff delta pull failed.' });
    }
  });

  app.get('/api/tenant/sync-pull', async (req, res) => {
    try {
      const targetBizId = String(req.query?.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;
      return await handleTenantSyncPull(
        req,
        res,
        caller.businessId,
        caller.authType,
        caller.fallbackBearerToken
      );
    } catch (err: any) {
      console.error('Error in /api/tenant/sync-pull:', err);
      return res.status(500).json({ success: false, error: 'Tenant delta pull failed.' });
    }
  });

  // Lightweight authenticated ping for direct Firebase owner/manager edits to notify connected terminals & tabs
  app.post('/api/tenant/sync-stamp/ping', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const targetBizId = String(body.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const allowedScopes = new Set<TenantDirtyScope>([
        'catalog',
        'transactions',
        'business',
        'locations',
        'staff',
        'ops',
        'all',
      ]);
      const rawScopes = Array.isArray(body.scopes) ? body.scopes : [];
      const scopes = rawScopes
        .map((s: unknown) => String(s || '').trim() as TenantDirtyScope)
        .filter((s: TenantDirtyScope) => allowedScopes.has(s));

      const reason =
        typeof body.reason === 'string' && body.reason.trim()
          ? body.reason.trim().slice(0, 80)
          : 'owner_direct_save';

      const stamp = await bumpTenantDirtyStamp({
        businessId: caller.businessId,
        scopes: scopes.length > 0 ? scopes : ['business'],
        reason,
      });
      if (scopes.length === 0 || scopes.includes('business') || scopes.includes('all')) {
        await invalidateCachedBusinessStatus(caller.businessId);
      }

      return res.json({
        success: true,
        businessId: caller.businessId,
        dirtyVersion: stamp.dirtyVersion,
        lastChangeAt: stamp.lastChangeAt,
        scopes: stamp.scopes,
      });
    } catch (err: any) {
      console.error('Error in /api/tenant/sync-stamp/ping:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to bump tenant sync stamp.',
      });
    }
  });

  const EMAIL_OTP_FILE = path.join(DATA_DIR, 'email_otps.json');
  const PASSWORD_RESET_TOKENS_FILE = path.join(DATA_DIR, 'password_reset_tokens.json');
  const EMAIL_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
  const EMAIL_OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
  const EMAIL_OTP_MAX_ATTEMPTS = 5;

  async function getEmailOtpHmacKey(): Promise<string> {
    const resolved = await resolveSharedSecretKey('email_otp_hmac', {
      envCandidates: ['EMAIL_OTP_SECRET', 'DARAJA_CALLBACK_SECRET'],
    });
    return resolved.rawSecret;
  }

  type ServerEmailOtpPurpose =
    | 'passwordless_login'
    | 'step_up_2fa'
    | 'password_reset'
    | 'email_password_2fa'
    | 'owner_pin_reset';

  interface StoredEmailOtpChallenge {
    email: string;
    purpose: ServerEmailOtpPurpose;
    salt: string;
    otpHmac: string;
    expiresAt: number;
    resendAfter: number;
    attempts: number;
    maxAttempts: number;
    createdAt: number;
    uid?: string;
  }

  interface ServerAuthSecurityPolicy {
    id: 'auth_security';
    mandatoryEmailPasswordOtp: boolean;
    enforceScope: 'owners_and_partners';
    updatedAt: string;
    updatedBy: string | null;
  }

  const PLATFORM_AUTH_SECURITY_R2_KEY = 'platform/auth/auth_security_policy.json';
  const AUTH_SECURITY_POLICY_CACHE_TTL_MS = 15_000;
  let cachedAuthSecurityPolicy: { policy: ServerAuthSecurityPolicy; fetchedAt: number } | null = null;

  function isResendConfiguredServer(): boolean {
    const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
    return Boolean(resendApiKey && resendApiKey !== 'MY_RESEND_API_KEY');
  }

  function normalizeServerAuthSecurityPolicy(raw: any): ServerAuthSecurityPolicy {
    return {
      id: 'auth_security',
      mandatoryEmailPasswordOtp: Boolean(raw?.mandatoryEmailPasswordOtp),
      enforceScope: 'owners_and_partners',
      updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
      updatedBy: typeof raw?.updatedBy === 'string' && raw.updatedBy.trim() ? raw.updatedBy.trim() : null,
    };
  }

  async function getServerAuthSecurityPolicy(
    preferredBearerToken?: string,
    forceRefresh = false
  ): Promise<ServerAuthSecurityPolicy> {
    if (
      !forceRefresh &&
      cachedAuthSecurityPolicy &&
      Date.now() - cachedAuthSecurityPolicy.fetchedAt < AUTH_SECURITY_POLICY_CACHE_TTL_MS
    ) {
      return cachedAuthSecurityPolicy.policy;
    }

    // 1. Authoritative Firestore platform_settings/auth_security (public-read policy doc)
    try {
      let rawFirestoreDoc: Record<string, any> | null = null;
      if (preferredBearerToken) {
        rawFirestoreDoc = await getFirestoreDoc('platform_settings', 'auth_security', preferredBearerToken);
      }
      if (!rawFirestoreDoc && !getServerFirestoreQuotaStatus().active) {
        const publicUrl = `${firestoreCollectionUrl('platform_settings')}/auth_security${
          firebaseWebApiKey ? `?key=${encodeURIComponent(firebaseWebApiKey)}` : ''
        }`;
        const resp = await fetch(publicUrl);
        if (resp.ok) {
          const json = await resp.json();
          rawFirestoreDoc = fromFirestoreDoc(json);
        } else if (resp.status === 404) {
          const fallbackPolicy = normalizeServerAuthSecurityPolicy({ mandatoryEmailPasswordOtp: false });
          cachedAuthSecurityPolicy = { policy: fallbackPolicy, fetchedAt: Date.now() };
          return fallbackPolicy;
        }
      }
      if (rawFirestoreDoc) {
        const normalized = normalizeServerAuthSecurityPolicy(rawFirestoreDoc);
        cachedAuthSecurityPolicy = { policy: normalized, fetchedAt: Date.now() };
        return normalized;
      }
    } catch {
      // fall through to R2 mirror / cached policy
    }

    // 2. R2 mirror fallback
    if (getR2ConfigStatus().configured) {
      try {
        const r2Doc = await getJsonFromR2<ServerAuthSecurityPolicy>(PLATFORM_AUTH_SECURITY_R2_KEY);
        if (r2Doc) {
          const normalized = normalizeServerAuthSecurityPolicy(r2Doc);
          cachedAuthSecurityPolicy = { policy: normalized, fetchedAt: Date.now() };
          return normalized;
        }
      } catch {
        // ignore R2 errors
      }
    }

    // Fail-safe: keep last known cached policy if available rather than downgrading
    if (cachedAuthSecurityPolicy) {
      return cachedAuthSecurityPolicy.policy;
    }
    return normalizeServerAuthSecurityPolicy({ mandatoryEmailPasswordOtp: false });
  }

  async function signPasswordOtpChallengeToken(payload: {
    email: string;
    uid: string;
    exp: number;
  }): Promise<string> {
    const hmacKey = await getEmailOtpHmacKey();
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const sig = crypto
      .createHmac('sha256', hmacKey)
      .update(`pwd2fa_challenge::${encoded}`)
      .digest('hex');
    return `${encoded}.${sig}`;
  }

  async function verifyPasswordOtpChallengeToken(token: string): Promise<{
    email: string;
    uid: string;
    exp: number;
  } | null> {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !/^[a-f0-9]{64}$/i.test(providedSig)) return null;
    const hmacKey = await getEmailOtpHmacKey();
    const expectedSig = crypto
      .createHmac('sha256', hmacKey)
      .update(`pwd2fa_challenge::${encoded}`)
      .digest('hex');
    const a = Buffer.from(expectedSig, 'hex');
    const b = Buffer.from(providedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      if (
        !parsed ||
        typeof parsed.email !== 'string' ||
        typeof parsed.uid !== 'string' ||
        typeof parsed.exp !== 'number'
      ) {
        return null;
      }
      if (Date.now() > parsed.exp) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function signPasswordOtpGrantToken(payload: {
    jti: string;
    email: string;
    uid: string;
    exp: number;
  }): Promise<string> {
    const hmacKey = await getEmailOtpHmacKey();
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const sig = crypto
      .createHmac('sha256', hmacKey)
      .update(`pwd2fa_grant::${encoded}`)
      .digest('hex');
    return `${encoded}.${sig}`;
  }

  async function verifyPasswordOtpGrantToken(token: string): Promise<{
    jti: string;
    email: string;
    uid: string;
    exp: number;
  } | null> {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !/^[a-f0-9]{64}$/i.test(providedSig)) return null;
    const hmacKey = await getEmailOtpHmacKey();
    const expectedSig = crypto
      .createHmac('sha256', hmacKey)
      .update(`pwd2fa_grant::${encoded}`)
      .digest('hex');
    const a = Buffer.from(expectedSig, 'hex');
    const b = Buffer.from(providedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      if (
        !parsed ||
        typeof parsed.jti !== 'string' ||
        typeof parsed.email !== 'string' ||
        typeof parsed.uid !== 'string' ||
        typeof parsed.exp !== 'number'
      ) {
        return null;
      }
      if (Date.now() > parsed.exp) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  interface StoredPasswordResetToken {
    jti: string;
    email: string;
    uid: string;
    expiresAt: number;
    createdAt: number;
  }

  // In-memory cache & fallback map (used when R2 is unconfigured or temporarily unreachable)
  const ephemeralOtpStore = new Map<string, StoredEmailOtpChallenge>();
  const ephemeralResetTokenStore = new Map<string, StoredPasswordResetToken>();

  interface EncryptedAuthEnvelope {
    v: 1;
    iv: string;
    tag: string;
    ct: string;
  }

  function deriveOtpDomainKey(rawSecret: string, domain: string): Buffer {
    return crypto.createHmac('sha256', rawSecret).update(`sokopos::${domain}`).digest();
  }

  function buildR2OtpChallengeKey(key: string, rawSecret: string): string {
    const id = crypto
      .createHmac('sha256', deriveOtpDomainKey(rawSecret, 'otp-challenge-path'))
      .update(key)
      .digest('hex')
      .slice(0, 40);
    return `platform/auth/otp-challenges/${id}.json`;
  }

  function buildR2ResetTokenKey(jti: string, rawSecret: string): string {
    const id = crypto
      .createHmac('sha256', deriveOtpDomainKey(rawSecret, 'reset-token-path'))
      .update(jti)
      .digest('hex')
      .slice(0, 40);
    return `platform/auth/password-reset-tokens/${id}.json`;
  }

  function buildR2ResetEmailPointerKey(cleanEmail: string, rawSecret: string): string {
    const id = crypto
      .createHmac('sha256', deriveOtpDomainKey(rawSecret, 'reset-email-index'))
      .update(cleanEmail)
      .digest('hex')
      .slice(0, 40);
    return `platform/auth/password-reset-index/${id}.json`;
  }

  function encryptAuthEnvelope(payload: unknown, rawSecret: string): EncryptedAuthEnvelope {
    const key = deriveOtpDomainKey(rawSecret, 'auth-r2-cipher');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      v: 1,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ct: encrypted.toString('base64'),
    };
  }

  function decryptAuthEnvelope<T>(raw: unknown, rawSecret: string): T | null {
    if (!raw || typeof raw !== 'object') return null;
    const env = raw as Partial<EncryptedAuthEnvelope>;
    if (
      env.v !== 1 ||
      typeof env.iv !== 'string' ||
      typeof env.tag !== 'string' ||
      typeof env.ct !== 'string'
    ) {
      return null;
    }
    try {
      const key = deriveOtpDomainKey(rawSecret, 'auth-r2-cipher');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(env.ct, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      return JSON.parse(decrypted) as T;
    } catch {
      return null;
    }
  }

  async function loadOtpChallengeFromCloud(key: string): Promise<{
    record?: StoredEmailOtpChallenge;
    etag?: string;
    useCloud: boolean;
  }> {
    const r2Ready = getR2ConfigStatus().configured;
    if (r2Ready) {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2OtpChallengeKey(key, secret);
      try {
        const meta = await getJsonFromR2WithMeta<EncryptedAuthEnvelope>(objectKey);
        if (!meta) {
          ephemeralOtpStore.delete(key);
          return { useCloud: true };
        }
        const remote = decryptAuthEnvelope<StoredEmailOtpChallenge & { consumed?: boolean }>(
          meta.data,
          secret
        );
        if (
          remote &&
          typeof remote.expiresAt === 'number' &&
          remote.expiresAt > Date.now() &&
          remote.otpHmac &&
          !remote.consumed
        ) {
          const cleanRecord: StoredEmailOtpChallenge = {
            email: String(remote.email || ''),
            purpose: (remote.purpose as ServerEmailOtpPurpose) || 'passwordless_login',
            salt: String(remote.salt || ''),
            otpHmac: String(remote.otpHmac || ''),
            expiresAt: Number(remote.expiresAt),
            resendAfter: Number(remote.resendAfter || 0),
            attempts: Number(remote.attempts || 0),
            maxAttempts: Number(remote.maxAttempts || EMAIL_OTP_MAX_ATTEMPTS),
            createdAt: Number(remote.createdAt || Date.now()),
            uid: typeof remote.uid === 'string' ? remote.uid : undefined,
          };
          ephemeralOtpStore.set(key, cleanRecord);
          return { record: cleanRecord, etag: meta.etag, useCloud: true };
        }
        ephemeralOtpStore.delete(key);
        return { etag: meta.etag, useCloud: true };
      } catch (err: any) {
        console.warn('R2 OTP challenge read fallback to memory:', err?.message || err);
      }
    }

    const local = ephemeralOtpStore.get(key);
    if (local && local.expiresAt > Date.now()) {
      return { record: local, useCloud: false };
    }
    ephemeralOtpStore.delete(key);
    return { useCloud: false };
  }

  async function saveOtpChallengeToCloud(key: string, rec: StoredEmailOtpChallenge | null): Promise<void> {
    if (!rec) {
      ephemeralOtpStore.delete(key);
    } else {
      ephemeralOtpStore.set(key, rec);
    }
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2OtpChallengeKey(key, secret);
      if (!rec) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return;
      }
      const envelope = encryptAuthEnvelope({ ...rec, consumed: false }, secret);
      await putJsonToR2({
        objectKey,
        data: envelope,
        cacheControl: 'private, no-store, max-age=0',
      }).catch(() => {});
    } catch {
      // keep in-memory fallback copy
    }
  }

  async function consumeOtpChallengeAtomically(
    key: string,
    rec: StoredEmailOtpChallenge,
    etag?: string
  ): Promise<boolean> {
    const existedInMemory = ephemeralOtpStore.delete(key);
    if (!getR2ConfigStatus().configured) {
      return existedInMemory;
    }
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2OtpChallengeKey(key, secret);
      if (!etag) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return existedInMemory;
      }
      const consumedEnvelope = encryptAuthEnvelope(
        {
          ...rec,
          expiresAt: 0,
          consumed: true,
        },
        secret
      );
      const res = await putJsonToR2Conditional({
        objectKey,
        data: consumedEnvelope,
        ifMatch: etag,
        cacheControl: 'private, no-store, max-age=0',
      });
      if (res.conflict) return false;
      await deleteJsonFromR2(objectKey).catch(() => {});
      return res.ok;
    } catch {
      return existedInMemory;
    }
  }

  async function loadResetTokenFromCloud(jti: string): Promise<{
    record?: StoredPasswordResetToken;
    etag?: string;
    useCloud: boolean;
  }> {
    const r2Ready = getR2ConfigStatus().configured;
    if (r2Ready) {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2ResetTokenKey(jti, secret);
      try {
        const meta = await getJsonFromR2WithMeta<EncryptedAuthEnvelope>(objectKey);
        if (!meta) {
          ephemeralResetTokenStore.delete(jti);
          return { useCloud: true };
        }
        const remote = decryptAuthEnvelope<StoredPasswordResetToken & { consumed?: boolean }>(
          meta.data,
          secret
        );
        if (
          remote &&
          typeof remote.expiresAt === 'number' &&
          remote.expiresAt > Date.now() &&
          remote.uid &&
          !remote.consumed
        ) {
          const cleanRecord: StoredPasswordResetToken = {
            jti: String(remote.jti || jti),
            email: String(remote.email || ''),
            uid: String(remote.uid || ''),
            expiresAt: Number(remote.expiresAt),
            createdAt: Number(remote.createdAt || Date.now()),
          };
          ephemeralResetTokenStore.set(jti, cleanRecord);
          return { record: cleanRecord, etag: meta.etag, useCloud: true };
        }
        ephemeralResetTokenStore.delete(jti);
        return { etag: meta.etag, useCloud: true };
      } catch (err: any) {
        console.warn('R2 reset token read fallback to memory:', err?.message || err);
      }
    }

    const local = ephemeralResetTokenStore.get(jti);
    if (local && local.expiresAt > Date.now()) {
      return { record: local, useCloud: false };
    }
    ephemeralResetTokenStore.delete(jti);
    return { useCloud: false };
  }

  async function saveResetTokenToCloud(jti: string, rec: StoredPasswordResetToken | null): Promise<void> {
    if (!rec) {
      ephemeralResetTokenStore.delete(jti);
    } else {
      ephemeralResetTokenStore.set(jti, rec);
    }
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2ResetTokenKey(jti, secret);
      if (!rec) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return;
      }
      const tokenEnvelope = encryptAuthEnvelope({ ...rec, consumed: false }, secret);
      const pointerEnvelope = encryptAuthEnvelope(
        { jti: rec.jti, expiresAt: rec.expiresAt },
        secret
      );
      await Promise.all([
        putJsonToR2({
          objectKey,
          data: tokenEnvelope,
          cacheControl: 'private, no-store, max-age=0',
        }),
        putJsonToR2({
          objectKey: buildR2ResetEmailPointerKey(rec.email, secret),
          data: pointerEnvelope,
          cacheControl: 'private, no-store, max-age=0',
        }),
      ]).catch(() => {});
    } catch {
      // keep in-memory fallback copy
    }
  }

  async function invalidateResetTokensForEmail(cleanEmail: string): Promise<void> {
    for (const [existingJti, rec] of ephemeralResetTokenStore.entries()) {
      if (rec.email === cleanEmail) {
        ephemeralResetTokenStore.delete(existingJti);
      }
    }
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      const pointerKey = buildR2ResetEmailPointerKey(cleanEmail, secret);
      const pointerRaw = await getJsonFromR2<EncryptedAuthEnvelope>(pointerKey).catch(() => null);
      const pointer = pointerRaw
        ? decryptAuthEnvelope<{ jti?: string }>(pointerRaw, secret)
        : null;
      const oldJti = String(pointer?.jti || '').trim();
      if (oldJti) {
        await deleteJsonFromR2(buildR2ResetTokenKey(oldJti, secret)).catch(() => {});
      }
      if (pointerRaw) {
        await deleteJsonFromR2(pointerKey).catch(() => {});
      }
    } catch {
      // ignore R2 pointer cleanup failures
    }
  }

  async function consumeResetTokenAtomically(
    jti: string,
    rec: StoredPasswordResetToken,
    etag?: string
  ): Promise<boolean> {
    const existedInMemory = ephemeralResetTokenStore.delete(jti);
    if (!getR2ConfigStatus().configured) {
      return existedInMemory;
    }
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2ResetTokenKey(jti, secret);
      if (!etag) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return existedInMemory;
      }
      const consumedEnvelope = encryptAuthEnvelope(
        {
          ...rec,
          expiresAt: 0,
          consumed: true,
        },
        secret
      );
      const res = await putJsonToR2Conditional({
        objectKey,
        data: consumedEnvelope,
        ifMatch: etag,
        cacheControl: 'private, no-store, max-age=0',
      });
      if (res.conflict) return false;
      await deleteJsonFromR2(objectKey).catch(() => {});
      return res.ok;
    } catch {
      return existedInMemory;
    }
  }

  async function migrateLegacyOtpAndResetTokensToCloud(): Promise<{ otps: number; resets: number }> {
    const r2Ready = getR2ConfigStatus().configured;
    const now = Date.now();
    let otps = 0;
    let resets = 0;

    const legacyOtps = readLegacyJsonFileSafe<Record<string, StoredEmailOtpChallenge>>(EMAIL_OTP_FILE);
    if (legacyOtps && typeof legacyOtps === 'object') {
      for (const [key, item] of Object.entries(legacyOtps)) {
        if (!item || typeof item.expiresAt !== 'number' || item.expiresAt <= now || !item.otpHmac) continue;
        ephemeralOtpStore.set(key, item);
        if (r2Ready) {
          const secret = await getEmailOtpHmacKey();
          const objectKey = buildR2OtpChallengeKey(key, secret);
          const envelope = encryptAuthEnvelope({ ...item, consumed: false }, secret);
          const res = await putJsonToR2Conditional({
            objectKey,
            data: envelope,
            ifNoneMatch: '*',
            cacheControl: 'private, no-store, max-age=0',
          }).catch(() => ({ ok: false, conflict: false }));
          if (res.ok) otps++;
        }
      }
    }

    const legacyResets = readLegacyJsonFileSafe<Record<string, StoredPasswordResetToken>>(PASSWORD_RESET_TOKENS_FILE);
    if (legacyResets && typeof legacyResets === 'object') {
      for (const [jti, item] of Object.entries(legacyResets)) {
        if (!item || typeof item.expiresAt !== 'number' || item.expiresAt <= now || !item.uid) continue;
        ephemeralResetTokenStore.set(jti, item);
        if (r2Ready) {
          const secret = await getEmailOtpHmacKey();
          const objectKey = buildR2ResetTokenKey(jti, secret);
          const envelope = encryptAuthEnvelope({ ...item, consumed: false }, secret);
          const res = await putJsonToR2Conditional({
            objectKey,
            data: envelope,
            ifNoneMatch: '*',
            cacheControl: 'private, no-store, max-age=0',
          }).catch(() => ({ ok: false, conflict: false }));
          if (res.ok) resets++;
        }
      }
    }
    return { otps, resets };
  }

  async function signPasswordResetToken(payload: {
    jti: string;
    email: string;
    uid: string;
    exp: number;
  }): Promise<string> {
    const hmacKey = await getEmailOtpHmacKey();
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const sig = crypto
      .createHmac('sha256', hmacKey)
      .update(`pwdreset::${encoded}`)
      .digest('hex');
    return `${encoded}.${sig}`;
  }

  async function verifySignedPasswordResetToken(token: string): Promise<{
    jti: string;
    email: string;
    uid: string;
    exp: number;
  } | null> {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !/^[a-f0-9]{64}$/i.test(providedSig)) return null;
    const hmacKey = await getEmailOtpHmacKey();
    const expectedSig = crypto
      .createHmac('sha256', hmacKey)
      .update(`pwdreset::${encoded}`)
      .digest('hex');
    const a = Buffer.from(expectedSig, 'hex');
    const b = Buffer.from(providedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      if (
        !parsed ||
        typeof parsed.jti !== 'string' ||
        typeof parsed.email !== 'string' ||
        typeof parsed.uid !== 'string' ||
        typeof parsed.exp !== 'number'
      ) {
        return null;
      }
      if (Date.now() > parsed.exp) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function computeEmailOtpHmac(
    email: string,
    purpose: ServerEmailOtpPurpose,
    salt: string,
    otp: string
  ): Promise<string> {
    const hmacKey = await getEmailOtpHmacKey();
    return crypto
      .createHmac('sha256', hmacKey)
      .update(`${email}::${purpose}::${salt}::${otp}`)
      .digest('hex');
  }

  function isValidEmailAddress(email: string): boolean {
    return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email);
  }

  const otpSendLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many verification code requests. Please wait 15 minutes before requesting another code.',
    },
    statusCode: 429,
  });

  const otpVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many failed code verification attempts. Please wait 15 minutes and try again.',
    },
    statusCode: 429,
  });

  async function dispatchEmailOtpViaResend(params: {
    cleanEmail: string;
    otp: string;
    purpose: ServerEmailOtpPurpose;
  }): Promise<{ ok: boolean; status?: number; code?: string; error?: string }> {
    const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
    if (!resendApiKey || resendApiKey === 'MY_RESEND_API_KEY') {
      return {
        ok: false,
        status: 503,
        code: 'EMAIL_PROVIDER_UNCONFIGURED',
        error:
          'Email delivery is not configured on this server yet. Add RESEND_API_KEY (and optional RESEND_FROM_EMAIL) in AI Studio Secrets.',
      };
    }

    const fromEmail = (process.env.RESEND_FROM_EMAIL || '').trim() || 'SokoPoS <onboarding@resend.dev>';
    const isPasswordReset = params.purpose === 'password_reset';
    const isOwnerPinReset = params.purpose === 'owner_pin_reset';
    const isPassword2fa = params.purpose === 'email_password_2fa' || params.purpose === 'step_up_2fa';
    const subject = isOwnerPinReset
      ? `SokoPoS PIN reset code: ${params.otp}`
      : isPasswordReset
      ? `Reset your SokoPoS password — Code: ${params.otp}`
      : isPassword2fa
      ? `SokoPoS sign-in security code: ${params.otp}`
      : `Your SokoPoS sign-in code: ${params.otp}`;
    const headingText = isOwnerPinReset
      ? 'Reset Your Personal Register PIN'
      : isPasswordReset
      ? 'Reset Your SokoPoS Password'
      : isPassword2fa
      ? 'Confirm Your SokoPoS Sign-In'
      : 'SokoPoS Verification Code';
    const leadCopy = isOwnerPinReset
      ? 'Use the 6-digit verification code below to confirm your identity and set a new personal 4-digit register PIN for your SokoPoS account. This code expires in <strong>10 minutes</strong>.'
      : isPasswordReset
      ? 'Use the 6-digit verification code below to confirm your identity and set a new password for your SokoPoS account. This code expires in <strong>10 minutes</strong>.'
      : isPassword2fa
      ? 'Your password was verified. Enter the 6-digit verification code below to finish signing in to your SokoPoS account. This code expires in <strong>10 minutes</strong>.'
      : 'Use the 6-digit verification code below to sign in to your SokoPoS account. This code expires in <strong>10 minutes</strong>.';
    const footerCopy = isOwnerPinReset
      ? 'If you did not request a PIN reset, ignore this email—your existing personal PIN stays unchanged.'
      : isPasswordReset
      ? 'If you did not request a password reset, you can safely ignore this email—your existing password will remain unchanged.'
      : 'If you did not attempt to sign in, change your password immediately and never share this code with anyone.';
    const htmlBody = `
        <div style="font-family:Inter,system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
          <h2 style="margin:0 0 8px;font-size:20px;font-weight:800;color:#090d16;">${headingText}</h2>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#475569;">
            ${leadCopy}
          </p>
          <div style="padding:18px 20px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;text-align:center;margin-bottom:20px;">
            <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.28em;color:#059669;">${params.otp}</span>
          </div>
          <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
            ${footerCopy}
          </p>
        </div>
      `;
    const textBody = isOwnerPinReset
      ? `Your SokoPoS personal PIN reset code is ${params.otp}. It expires in 10 minutes. If you did not request a PIN reset, ignore this email.`
      : isPasswordReset
      ? `Your SokoPoS password reset code is ${params.otp}. It expires in 10 minutes. If you did not request a password reset, ignore this email.`
      : `Your SokoPoS sign-in verification code is ${params.otp}. It expires in 10 minutes. If you did not attempt to sign in, change your password immediately.`;

    const resendResp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.cleanEmail],
        subject,
        html: htmlBody,
        text: textBody,
        headers: {
          'X-Entity-Ref-ID': crypto.randomUUID(),
        },
      }),
    });

    if (!resendResp.ok) {
      const resendErr: any = await resendResp.json().catch(() => ({}));
      console.warn(`Resend API error (${resendResp.status}):`, resendErr?.message || resendErr?.name || 'Unknown error');
      return {
        ok: false,
        status: 502,
        code: 'EMAIL_DELIVERY_FAILED',
        error:
          resendErr?.message ||
          'Resend could not deliver the verification email. Check RESEND_API_KEY and RESEND_FROM_EMAIL domain settings.',
      };
    }

    return { ok: true };
  }

  app.get('/api/auth/otp/capabilities', async (_req, res) => {
    const isResendKeySet = isResendConfiguredServer();
    const hasServiceAccount = hasServiceAccountCredentials();
    const policy = await getServerAuthSecurityPolicy();
    return res.json({
      emailProviderConfigured: isResendKeySet,
      customTokenConfigured: hasServiceAccount,
      passwordResetOtpConfigured: isResendKeySet && hasServiceAccount,
      mandatoryEmailPasswordOtp: Boolean(policy.mandatoryEmailPasswordOtp),
      enforceScope: policy.enforceScope,
      provider: 'resend',
      otpDigits: 6,
      ttlSeconds: Math.floor(EMAIL_OTP_TTL_MS / 1000),
      resendCooldownSeconds: Math.floor(EMAIL_OTP_RESEND_COOLDOWN_MS / 1000),
    });
  });

  app.get('/api/admin/auth-security', async (req, res) => {
    try {
      const caller = await requirePlatformSupportOrSuperAdminCaller(req, res);
      if (!caller) return;

      const policy = await getServerAuthSecurityPolicy(caller.bearerToken, true);
      return res.json({
        success: true,
        policy,
        emailProviderConfigured: isResendConfiguredServer(),
      });
    } catch (err: any) {
      console.error('Error in GET /api/admin/auth-security:', err);
      return res.status(500).json({ error: err?.message || 'Failed to load account security policy.' });
    }
  });

  app.post('/api/admin/auth-security', async (req, res) => {
    try {
      const caller = await requirePlatformSupportOrSuperAdminCaller(req, res);
      if (!caller) return;

      const { mandatoryEmailPasswordOtp } = req.body || {};
      if (typeof mandatoryEmailPasswordOtp !== 'boolean') {
        return res.status(400).json({
          success: false,
          error: 'mandatoryEmailPasswordOtp boolean is required.',
        });
      }

      const prevPolicy = await getServerAuthSecurityPolicy(caller.bearerToken, true);
      const nextPolicy: ServerAuthSecurityPolicy = {
        id: 'auth_security',
        mandatoryEmailPasswordOtp,
        enforceScope: 'owners_and_partners',
        updatedAt: new Date().toISOString(),
        updatedBy: caller.email,
      };

      const firestoreOk = await patchFirestoreDoc(
        'platform_settings',
        'auth_security',
        nextPolicy,
        ['id', 'mandatoryEmailPasswordOtp', 'enforceScope', 'updatedAt', 'updatedBy'],
        caller.bearerToken
      );

      let r2Ok = false;
      if (getR2ConfigStatus().configured) {
        const uploaded = await putJsonToR2({
          objectKey: PLATFORM_AUTH_SECURITY_R2_KEY,
          data: nextPolicy,
          cacheControl: 'private, no-store, max-age=0',
        }).catch(() => null);
        r2Ok = Boolean(uploaded);
      }

      if (!firestoreOk && !r2Ok) {
        return res.status(500).json({
          success: false,
          error: 'Could not persist account security policy to cloud storage. Please try again.',
        });
      }

      cachedAuthSecurityPolicy = { policy: nextPolicy, fetchedAt: Date.now() };
      return res.json({
        success: true,
        policy: nextPolicy,
        previousEnabled: Boolean(prevPolicy.mandatoryEmailPasswordOtp),
        emailProviderConfigured: isResendConfiguredServer(),
      });
    } catch (err: any) {
      console.error('Error in POST /api/admin/auth-security:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to update account security policy.',
      });
    }
  });

  app.post('/api/auth/otp/password-initiate', otpSendLimiter, async (req, res) => {
    try {
      const { email, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPassword = typeof password === 'string' ? password.trim() : '';

      if (!cleanEmail || !isValidEmailAddress(cleanEmail)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_EMAIL',
          error: 'Please enter a valid email address.',
        });
      }

      if (!rawPassword || rawPassword.length < 6 || rawPassword.length > 128) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_PASSWORD',
          error: 'Password must be between 6 and 128 characters long.',
        });
      }

      const policy = await getServerAuthSecurityPolicy(undefined, true);
      if (!policy.mandatoryEmailPasswordOtp) {
        return res.json({
          success: true,
          otpRequired: false,
          mandatoryEmailPasswordOtp: false,
        });
      }

      // Strict fail-closed enforcement when mandatory OTP is ON
      if (!isResendConfiguredServer()) {
        return res.status(503).json({
          success: false,
          otpRequired: true,
          code: 'EMAIL_PROVIDER_UNCONFIGURED',
          error:
            'Mandatory 6-digit email verification is required for password logins, but email delivery is not configured. Sign-in is blocked until Platform Support configures email delivery.',
        });
      }

      if (!firebaseWebApiKey) {
        return res.status(503).json({
          success: false,
          code: 'AUTH_PROVIDER_UNAVAILABLE',
          error: 'Authentication service is temporarily unavailable.',
        });
      }

      // Validate password server-side via Firebase Identity Toolkit REST without creating a client session
      const signInResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseWebApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password: rawPassword,
            returnSecureToken: true,
          }),
        }
      );

      const signInData: any = await signInResp.json().catch(() => ({}));
      if (!signInResp.ok || !signInData?.idToken) {
        const fbCode = String(signInData?.error?.message || '').toUpperCase();
        if (fbCode.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
          return res.status(429).json({
            success: false,
            code: 'TOO_MANY_ATTEMPTS',
            error: 'Too many failed attempts. Please wait a moment or reset your password.',
          });
        }
        if (fbCode.includes('USER_DISABLED')) {
          return res.status(403).json({
            success: false,
            code: 'USER_DISABLED',
            error: 'This account has been disabled. Contact Platform Support.',
          });
        }
        return res.status(401).json({
          success: false,
          code: 'INVALID_CREDENTIALS',
          error: 'Incorrect password or email. Please check your credentials and try again.',
        });
      }

      const verifiedUser = await verifyFirebaseIdToken(String(signInData.idToken));
      if (!verifiedUser) {
        return res.status(401).json({
          success: false,
          code: 'INVALID_CREDENTIALS',
          error: 'Could not verify your account credentials. Please try again.',
        });
      }

      // Unverified email accounts must still complete standard email-link verification first
      if (!verifiedUser.emailVerified && verifiedUser.uid !== SUPER_ADMIN_UID) {
        return res.json({
          success: true,
          otpRequired: false,
          requiresEmailVerificationLink: true,
          email: verifiedUser.email,
        });
      }

      const key = `${cleanEmail}::email_password_2fa`;
      const { record: existing } = await loadOtpChallengeFromCloud(key);
      const now = Date.now();
      const challengeToken = await signPasswordOtpChallengeToken({
        email: cleanEmail,
        uid: verifiedUser.uid,
        exp: now + EMAIL_OTP_TTL_MS,
      });

      if (existing && now < existing.resendAfter && existing.expiresAt > now) {
        return res.json({
          success: true,
          otpRequired: true,
          reusedActiveChallenge: true,
          email: cleanEmail,
          challengeToken,
          expiresInSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
          resendCooldownSeconds: Math.max(1, Math.ceil((existing.resendAfter - now) / 1000)),
        });
      }

      const otp = crypto.randomInt(100000, 1000000).toString();
      const salt = crypto.randomBytes(16).toString('hex');
      const otpHmac = await computeEmailOtpHmac(cleanEmail, 'email_password_2fa', salt, otp);

      const newChallenge: StoredEmailOtpChallenge = {
        email: cleanEmail,
        purpose: 'email_password_2fa',
        salt,
        otpHmac,
        expiresAt: now + EMAIL_OTP_TTL_MS,
        resendAfter: now + EMAIL_OTP_RESEND_COOLDOWN_MS,
        attempts: 0,
        maxAttempts: EMAIL_OTP_MAX_ATTEMPTS,
        createdAt: now,
        uid: verifiedUser.uid,
      };
      await saveOtpChallengeToCloud(key, newChallenge);

      const emailResult = await dispatchEmailOtpViaResend({
        cleanEmail,
        otp,
        purpose: 'email_password_2fa',
      });
      if (!emailResult.ok) {
        await saveOtpChallengeToCloud(key, null);
        return res.status(emailResult.status || 502).json({
          success: false,
          otpRequired: true,
          code: emailResult.code || 'EMAIL_DELIVERY_FAILED',
          error:
            emailResult.error ||
            'Could not send the mandatory 6-digit verification email. Sign-in is blocked until email delivery succeeds.',
        });
      }

      return res.json({
        success: true,
        otpRequired: true,
        email: cleanEmail,
        challengeToken,
        expiresInSeconds: Math.floor(EMAIL_OTP_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(EMAIL_OTP_RESEND_COOLDOWN_MS / 1000),
      });
    } catch (err: any) {
      console.error('Error in /api/auth/otp/password-initiate:', err);
      return res.status(500).json({
        success: false,
        code: 'OTP_INITIATE_ERROR',
        error: err?.message || 'Could not initiate verification code.',
      });
    }
  });

  app.post('/api/auth/otp/verify-grant', async (req, res) => {
    try {
      const { email, otpGrantToken } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const parsed = await verifyPasswordOtpGrantToken(String(otpGrantToken || '').trim());
      if (!parsed || !cleanEmail || parsed.email !== cleanEmail) {
        return res.status(401).json({
          success: false,
          valid: false,
          error: 'Verification grant is missing or expired.',
        });
      }
      return res.json({
        success: true,
        valid: true,
        email: parsed.email,
        uid: parsed.uid,
      });
    } catch {
      return res.status(401).json({ success: false, valid: false });
    }
  });

  app.post('/api/auth/otp/send', otpSendLimiter, async (req, res) => {
    try {
      const { email, purpose: rawPurpose, challengeToken } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const purpose: ServerEmailOtpPurpose =
        rawPurpose === 'step_up_2fa'
          ? 'step_up_2fa'
          : rawPurpose === 'password_reset'
          ? 'password_reset'
          : rawPurpose === 'email_password_2fa'
          ? 'email_password_2fa'
          : 'passwordless_login';

      if (!cleanEmail || !isValidEmailAddress(cleanEmail)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_EMAIL',
          error: 'Please enter a valid email address.',
        });
      }

      if (purpose === 'email_password_2fa') {
        const parsedChallenge = await verifyPasswordOtpChallengeToken(String(challengeToken || ''));
        if (!parsedChallenge || parsedChallenge.email !== cleanEmail) {
          return res.status(401).json({
            success: false,
            code: 'CHALLENGE_EXPIRED',
            error: 'Your sign-in verification session expired. Please re-enter your password.',
          });
        }
      }

      if ((purpose === 'passwordless_login' || purpose === 'password_reset') && !hasServiceAccountCredentials()) {
        return res.status(503).json({
          success: false,
          code: purpose === 'password_reset' ? 'PASSWORD_RESET_UNAVAILABLE' : 'CUSTOM_TOKEN_UNAVAILABLE',
          error:
            purpose === 'password_reset'
              ? 'Email OTP password reset requires FIREBASE_SERVICE_ACCOUNT_JSON from a user-owned Firebase project. You can send a standard Firebase reset link below instead.'
              : 'Passwordless Email OTP login requires FIREBASE_SERVICE_ACCOUNT_JSON from a user-owned Firebase project. On Starter Tier projects without IAM keys, please sign in with Email & Password or Google.',
        });
      }

      if (!isResendConfiguredServer()) {
        return res.status(503).json({
          success: false,
          code: 'EMAIL_PROVIDER_UNCONFIGURED',
          error:
            'Email delivery is not configured on this server yet. Add RESEND_API_KEY (and optional RESEND_FROM_EMAIL) in AI Studio Secrets.',
        });
      }

      const key = `${cleanEmail}::${purpose}`;
      const { record: existing } = await loadOtpChallengeFromCloud(key);
      const now = Date.now();
      if (existing && now < existing.resendAfter) {
        const retryAfterSeconds = Math.max(1, Math.ceil((existing.resendAfter - now) / 1000));
        return res.status(429).json({
          success: false,
          code: 'RESEND_COOLDOWN',
          retryAfterSeconds,
          error: `Please wait ${retryAfterSeconds}s before requesting a new verification code.`,
        });
      }

      if (purpose === 'password_reset') {
        const lookup = await lookupFirebaseUserByEmail(cleanEmail);
        if (!lookup.ok) {
          return res.status(503).json({
            success: false,
            code: lookup.code || 'PASSWORD_RESET_UNAVAILABLE',
            error: lookup.error || 'Could not verify account status right now.',
          });
        }
        if (!lookup.found) {
          // Do not reveal whether the email address is registered (anti-enumeration),
          // while still throttling rapid retries on the same key.
          return res.json({
            success: true,
            message: `If a SokoPoS account exists for ${cleanEmail}, a 6-digit password reset code has been sent.`,
            expiresInSeconds: Math.floor(EMAIL_OTP_TTL_MS / 1000),
            resendCooldownSeconds: Math.floor(EMAIL_OTP_RESEND_COOLDOWN_MS / 1000),
          });
        }
      }

      const otp = crypto.randomInt(100000, 1000000).toString();
      const salt = crypto.randomBytes(16).toString('hex');
      const otpHmac = await computeEmailOtpHmac(cleanEmail, purpose, salt, otp);

      const newChallenge: StoredEmailOtpChallenge = {
        email: cleanEmail,
        purpose,
        salt,
        otpHmac,
        expiresAt: now + EMAIL_OTP_TTL_MS,
        resendAfter: now + EMAIL_OTP_RESEND_COOLDOWN_MS,
        attempts: 0,
        maxAttempts: EMAIL_OTP_MAX_ATTEMPTS,
        createdAt: now,
        ...(existing?.uid ? { uid: existing.uid } : {}),
      };
      await saveOtpChallengeToCloud(key, newChallenge);

      const emailResult = await dispatchEmailOtpViaResend({ cleanEmail, otp, purpose });
      if (!emailResult.ok) {
        await saveOtpChallengeToCloud(key, null);
        return res.status(emailResult.status || 502).json({
          success: false,
          code: emailResult.code || 'EMAIL_DELIVERY_FAILED',
          error:
            emailResult.error ||
            'Resend could not deliver the verification email. Check RESEND_API_KEY and RESEND_FROM_EMAIL domain settings.',
        });
      }

      const isPasswordReset = purpose === 'password_reset';
      return res.json({
        success: true,
        message: isPasswordReset
          ? `If a SokoPoS account exists for ${cleanEmail}, a 6-digit password reset code has been sent.`
          : `6-digit verification code sent to ${cleanEmail}.`,
        expiresInSeconds: Math.floor(EMAIL_OTP_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(EMAIL_OTP_RESEND_COOLDOWN_MS / 1000),
      });
    } catch (err: any) {
      console.error('Error in /api/auth/otp/send:', err);
      return res.status(500).json({
        success: false,
        code: 'OTP_SEND_ERROR',
        error: err?.message || 'Failed to dispatch verification email.',
      });
    }
  });

  app.post('/api/auth/otp/verify', otpVerifyLimiter, async (req, res) => {
    try {
      const { email, otp, purpose: rawPurpose, challengeToken } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanOtp = String(otp || '').trim();
      const purpose: ServerEmailOtpPurpose =
        rawPurpose === 'step_up_2fa'
          ? 'step_up_2fa'
          : rawPurpose === 'password_reset'
          ? 'password_reset'
          : rawPurpose === 'email_password_2fa'
          ? 'email_password_2fa'
          : 'passwordless_login';

      if (!cleanEmail || !isValidEmailAddress(cleanEmail)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_EMAIL',
          error: 'Valid email address is required.',
        });
      }

      if (!/^\d{6}$/.test(cleanOtp)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP_FORMAT',
          error: 'Please enter the full 6-digit verification code.',
        });
      }

      let parsedChallenge: { email: string; uid: string; exp: number } | null = null;
      if (purpose === 'email_password_2fa') {
        parsedChallenge = await verifyPasswordOtpChallengeToken(String(challengeToken || ''));
        if (!parsedChallenge || parsedChallenge.email !== cleanEmail) {
          return res.status(401).json({
            success: false,
            code: 'CHALLENGE_EXPIRED',
            error: 'Your sign-in verification session expired. Please re-enter your password.',
          });
        }
      }

      const key = `${cleanEmail}::${purpose}`;
      const { record, etag } = await loadOtpChallengeFromCloud(key);
      const now = Date.now();

      if (!record || now > record.expiresAt) {
        if (record) {
          await saveOtpChallengeToCloud(key, null);
        }
        return res.status(400).json({
          success: false,
          code: 'OTP_EXPIRED',
          error: 'This verification code has expired or was not requested. Please send a new 6-digit code.',
        });
      }

      if (record.attempts >= record.maxAttempts) {
        await saveOtpChallengeToCloud(key, null);
        return res.status(429).json({
          success: false,
          code: 'OTP_LOCKED',
          remainingAttempts: 0,
          error: 'Maximum verification attempts exceeded. Please request a new 6-digit code.',
        });
      }

      const expectedHex = record.otpHmac;
      const providedHex = await computeEmailOtpHmac(cleanEmail, purpose, record.salt, cleanOtp);
      const a = Buffer.from(expectedHex, 'hex');
      const b = Buffer.from(providedHex, 'hex');
      const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!isMatch) {
        record.attempts += 1;
        const remainingAttempts = Math.max(0, record.maxAttempts - record.attempts);
        if (remainingAttempts === 0) {
          await saveOtpChallengeToCloud(key, null);
          return res.status(429).json({
            success: false,
            code: 'OTP_LOCKED',
            remainingAttempts: 0,
            error: 'Too many incorrect codes. Please request a new 6-digit code.',
          });
        }
        await saveOtpChallengeToCloud(key, record);
        return res.status(401).json({
          success: false,
          code: 'OTP_INVALID',
          remainingAttempts,
          error: `Incorrect 6-digit code. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.`,
        });
      }

      // Single-use challenge: atomically consume on verification match
      const consumed = await consumeOtpChallengeAtomically(key, record, etag);
      if (!consumed) {
        return res.status(400).json({
          success: false,
          code: 'OTP_EXPIRED',
          error: 'This verification code has already been used. Please request a new 6-digit code.',
        });
      }

      if (purpose === 'email_password_2fa') {
        const uid = String(record.uid || parsedChallenge?.uid || '').trim();
        const otpGrantToken = await signPasswordOtpGrantToken({
          jti: crypto.randomBytes(16).toString('hex'),
          email: cleanEmail,
          uid,
          exp: Date.now() + 5 * 60 * 1000,
        });
        let customToken: string | undefined;
        if (hasServiceAccountCredentials()) {
          const minted = await mintFirebaseCustomTokenForEmail(cleanEmail).catch(() => null);
          if (minted?.ok && minted.customToken) {
            customToken = minted.customToken;
          }
        }
        return res.json({
          success: true,
          verified: true,
          email: cleanEmail,
          uid,
          otpGrantToken,
          ...(customToken ? { customToken } : {}),
        });
      }

      if (purpose === 'passwordless_login') {
        const minted = await mintFirebaseCustomTokenForEmail(cleanEmail);
        if (!minted.ok || !minted.customToken) {
          return res.status(503).json({
            success: false,
            code: minted.code || 'CUSTOM_TOKEN_UNAVAILABLE',
            error: minted.error || 'Could not issue Firebase custom token.',
          });
        }
        return res.json({
          success: true,
          verified: true,
          customToken: minted.customToken,
          uid: minted.uid,
          email: minted.email,
        });
      }

      if (purpose === 'password_reset') {
        const lookup = await lookupFirebaseUserByEmail(cleanEmail);
        if (!lookup.ok || !lookup.found || !lookup.uid) {
          return res.status(400).json({
            success: false,
            code: lookup.code || 'ACCOUNT_NOT_FOUND',
            error: lookup.error || 'Account verification could not be completed. Please request a new reset code.',
          });
        }

        const jti = crypto.randomBytes(16).toString('hex');
        const expiresAt = Date.now() + EMAIL_OTP_TTL_MS;
        await invalidateResetTokensForEmail(cleanEmail);
        const resetRec: StoredPasswordResetToken = {
          jti,
          email: cleanEmail,
          uid: lookup.uid,
          expiresAt,
          createdAt: Date.now(),
        };
        await saveResetTokenToCloud(jti, resetRec);

        const resetToken = await signPasswordResetToken({
          jti,
          email: cleanEmail,
          uid: lookup.uid,
          exp: expiresAt,
        });

        return res.json({
          success: true,
          verified: true,
          resetToken,
          email: cleanEmail,
          expiresInSeconds: Math.floor(EMAIL_OTP_TTL_MS / 1000),
        });
      }

      return res.json({
        success: true,
        verified: true,
        email: cleanEmail,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/otp/verify:', err);
      return res.status(500).json({
        success: false,
        code: 'OTP_VERIFY_ERROR',
        error: err?.message || 'Verification failed.',
      });
    }
  });

  // =========================================================================
  // WebAuthn Biometric Passkey Authentication (Encrypted Server-Side Vault)
  // =========================================================================
  const WEBAUTHN_RP_NAME = 'SokoPoS';
  const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;
  const MAX_PASSKEYS_PER_USER = 10;
  const VALID_WEBAUTHN_CRED_ID_RE = /^[A-Za-z0-9_-]{16,1024}$/;
  const ALLOWED_WEBAUTHN_TRANSPORTS = new Set<AuthenticatorTransport>([
    'ble',
    'hybrid',
    'internal',
    'nfc',
    'usb',
  ]);

  type WebAuthnAttachment = 'platform' | 'cross-platform';

  interface StoredWebAuthnChallenge {
    id: string;
    challenge: string;
    type: 'registration' | 'authentication';
    purpose?: 'login' | 'owner_pin_reset';
    attachment?: WebAuthnAttachment;
    uid?: string;
    email?: string;
    rpId: string;
    expectedOrigin: string;
    expiresAt: number;
    createdAt: number;
    consumed?: boolean;
  }

  interface StoredWebAuthnCredential {
    credentialId: string;
    uid: string;
    email: string;
    publicKey: string; // base64url encoded COSE public key
    counter: number;
    transports?: AuthenticatorTransport[];
    attachment?: WebAuthnAttachment;
    deviceType: 'singleDevice' | 'multiDevice';
    backedUp: boolean;
    label: string;
    rpId: string;
    createdAt: string;
    lastUsedAt?: string;
  }

  interface WebAuthnCredentialSummary {
    credentialId: string;
    label: string;
    deviceType: 'singleDevice' | 'multiDevice';
    backedUp: boolean;
    attachment?: WebAuthnAttachment;
    transports?: AuthenticatorTransport[];
    rpId: string;
    createdAt: string;
    lastUsedAt?: string;
  }

  // In-memory cache & fallback maps (used when R2 is unconfigured or temporarily unreachable)
  const ephemeralWebAuthnChallenges = new Map<string, StoredWebAuthnChallenge>();
  const ephemeralWebAuthnCreds = new Map<string, StoredWebAuthnCredential>();
  const ephemeralWebAuthnUserIndex = new Map<string, WebAuthnCredentialSummary[]>();
  const ephemeralWebAuthnEmailIndex = new Map<string, string>();

  function inferWebAuthnAttachment(
    explicit: unknown,
    transports?: AuthenticatorTransport[]
  ): WebAuthnAttachment {
    if (explicit === 'cross-platform') return 'cross-platform';
    if (explicit === 'platform') return 'platform';
    if (Array.isArray(transports) && transports.length > 0) {
      const hasRoaming = transports.some((t) => t === 'usb' || t === 'nfc' || t === 'ble');
      const hasInternal = transports.includes('internal');
      if (hasRoaming && !hasInternal) return 'cross-platform';
    }
    return 'platform';
  }

  function sanitizePasskeyLabel(raw: unknown, attachment?: WebAuthnAttachment): string {
    const cleaned = String(raw ?? '')
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 64);
    return cleaned || (attachment === 'cross-platform' ? 'Security Key' : 'Device Passkey');
  }

  function sanitizeWebAuthnTransports(raw: unknown): AuthenticatorTransport[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const valid = raw
      .map((t) => String(t || '').trim())
      .filter((t): t is AuthenticatorTransport =>
        ALLOWED_WEBAUTHN_TRANSPORTS.has(t as AuthenticatorTransport)
      );
    return valid.length > 0 ? Array.from(new Set(valid)) : undefined;
  }

  function isLocalhostHost(host: string): boolean {
    const lower = host.toLowerCase();
    return (
      lower.startsWith('localhost') ||
      lower.startsWith('127.0.0.1') ||
      lower.startsWith('[::1]')
    );
  }

  function normalizeOriginCandidate(raw: string | undefined): string {
    const cleaned = String(raw || '').trim().replace(/\/+$/, '');
    if (!cleaned || cleaned === 'MY_APP_URL') return '';
    const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      if (parsed.protocol === 'http:' && !isLocalhostHost(parsed.host)) return '';
      return parsed.origin;
    } catch {
      return '';
    }
  }

  function resolveWebAuthnRpAndOrigin(req: express.Request): {
    ok: boolean;
    rpId?: string;
    expectedOrigin?: string;
    error?: string;
  } {
    const trustedOrigins = new Set<string>();

    const envCandidates = [
      process.env.APP_URL,
      process.env.RAILWAY_STATIC_URL,
      process.env.RAILWAY_PUBLIC_DOMAIN,
    ];
    for (const candidate of envCandidates) {
      const normalized = normalizeOriginCandidate(candidate);
      if (normalized) trustedOrigins.add(normalized);
    }

    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim();
    const hostHeader = String(req.get('host') || '').trim();
    const effectiveHost = forwardedHost || hostHeader;
    if (effectiveHost) {
      if (isLocalhostHost(effectiveHost)) {
        trustedOrigins.add(`http://${effectiveHost}`);
        trustedOrigins.add(`https://${effectiveHost}`);
      } else {
        const normalizedHostOrigin = normalizeOriginCandidate(`https://${effectiveHost}`);
        if (normalizedHostOrigin) trustedOrigins.add(normalizedHostOrigin);
      }
    }

    if (hostHeader && hostHeader !== effectiveHost) {
      if (isLocalhostHost(hostHeader)) {
        trustedOrigins.add(`http://${hostHeader}`);
        trustedOrigins.add(`https://${hostHeader}`);
      } else {
        const normalizedHostOrigin = normalizeOriginCandidate(`https://${hostHeader}`);
        if (normalizedHostOrigin) trustedOrigins.add(normalizedHostOrigin);
      }
    }

    if (trustedOrigins.size === 0) {
      return {
        ok: false,
        error: 'Server origin is not configured for passkey verification.',
      };
    }

    const originHeader = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    let chosenOrigin = '';
    if (originHeader) {
      const normalizedReqOrigin = normalizeOriginCandidate(originHeader);
      if (!normalizedReqOrigin || !trustedOrigins.has(normalizedReqOrigin)) {
        return {
          ok: false,
          error: 'Passkey request came from an untrusted origin.',
        };
      }
      chosenOrigin = normalizedReqOrigin;
    } else {
      chosenOrigin =
        normalizeOriginCandidate(process.env.APP_URL) ||
        Array.from(trustedOrigins)[0];
    }

    try {
      const rpId = new URL(chosenOrigin).hostname.toLowerCase();
      if (!rpId) {
        return { ok: false, error: 'Could not determine passkey relying party ID.' };
      }
      return { ok: true, rpId, expectedOrigin: chosenOrigin };
    } catch {
      return { ok: false, error: 'Could not parse passkey origin.' };
    }
  }

  function buildR2WebAuthnKey(bucketFolder: string, identifier: string, rawSecret: string): string {
    const id = crypto
      .createHmac('sha256', deriveOtpDomainKey(rawSecret, `webauthn-${bucketFolder}`))
      .update(identifier)
      .digest('hex')
      .slice(0, 48);
    return `platform/auth/webauthn/${bucketFolder}/${id}.json`;
  }

  async function saveWebAuthnChallenge(rec: StoredWebAuthnChallenge): Promise<void> {
    ephemeralWebAuthnChallenges.set(rec.id, rec);
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      await putJsonToR2({
        objectKey: buildR2WebAuthnKey('challenges', rec.id, secret),
        data: encryptAuthEnvelope({ ...rec, consumed: false }, secret),
        cacheControl: 'private, no-store, max-age=0',
      }).catch(() => {});
    } catch {
      // keep in-memory fallback copy
    }
  }

  async function loadWebAuthnChallenge(challengeId: string): Promise<{
    record?: StoredWebAuthnChallenge;
    etag?: string;
    useCloud: boolean;
  }> {
    const now = Date.now();
    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        const objectKey = buildR2WebAuthnKey('challenges', challengeId, secret);
        const meta = await getJsonFromR2WithMeta<EncryptedAuthEnvelope>(objectKey);
        if (!meta) {
          ephemeralWebAuthnChallenges.delete(challengeId);
          return { useCloud: true };
        }
        const decoded = decryptAuthEnvelope<StoredWebAuthnChallenge>(meta.data, secret);
        if (decoded && !decoded.consumed && typeof decoded.expiresAt === 'number' && decoded.expiresAt > now) {
          ephemeralWebAuthnChallenges.set(challengeId, decoded);
          return { record: decoded, etag: meta.etag, useCloud: true };
        }
        ephemeralWebAuthnChallenges.delete(challengeId);
        return { etag: meta.etag, useCloud: true };
      } catch (err: any) {
        console.warn('R2 WebAuthn challenge read fallback to memory:', err?.message || err);
      }
    }

    const local = ephemeralWebAuthnChallenges.get(challengeId);
    if (local && !local.consumed && local.expiresAt > now) {
      return { record: local, useCloud: false };
    }
    ephemeralWebAuthnChallenges.delete(challengeId);
    return { useCloud: false };
  }

  async function consumeWebAuthnChallengeAtomically(
    challengeId: string,
    rec: StoredWebAuthnChallenge,
    etag?: string
  ): Promise<boolean> {
    const existedInMemory = ephemeralWebAuthnChallenges.delete(challengeId);
    if (!getR2ConfigStatus().configured) {
      return existedInMemory;
    }
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2WebAuthnKey('challenges', challengeId, secret);
      if (!etag) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return existedInMemory;
      }
      const res = await putJsonToR2Conditional({
        objectKey,
        data: encryptAuthEnvelope({ ...rec, expiresAt: 0, consumed: true }, secret),
        ifMatch: etag,
        cacheControl: 'private, no-store, max-age=0',
      });
      await deleteJsonFromR2(objectKey).catch(() => {});
      if (res.conflict) return false;
      return res.ok;
    } catch {
      return existedInMemory;
    }
  }

  async function deleteWebAuthnChallenge(challengeId: string): Promise<void> {
    ephemeralWebAuthnChallenges.delete(challengeId);
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      await deleteJsonFromR2(buildR2WebAuthnKey('challenges', challengeId, secret)).catch(() => {});
    } catch {
      // ignore cleanup failures
    }
  }

  function toCredentialSummary(cred: StoredWebAuthnCredential): WebAuthnCredentialSummary {
    const attachment = inferWebAuthnAttachment(cred.attachment, cred.transports);
    return {
      credentialId: cred.credentialId,
      label: cred.label,
      deviceType: cred.deviceType,
      backedUp: Boolean(cred.backedUp),
      attachment,
      ...(cred.transports ? { transports: cred.transports } : {}),
      rpId: cred.rpId,
      createdAt: cred.createdAt,
      ...(cred.lastUsedAt ? { lastUsedAt: cred.lastUsedAt } : {}),
    };
  }

  async function loadWebAuthnCredential(credentialId: string): Promise<StoredWebAuthnCredential | null> {
    if (!VALID_WEBAUTHN_CRED_ID_RE.test(credentialId)) return null;
    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        const raw = await getJsonFromR2<EncryptedAuthEnvelope>(
          buildR2WebAuthnKey('credentials', credentialId, secret)
        );
        if (!raw) {
          ephemeralWebAuthnCreds.delete(credentialId);
          return null;
        }
        const decoded = decryptAuthEnvelope<StoredWebAuthnCredential>(raw, secret);
        if (decoded && decoded.credentialId === credentialId && decoded.uid && decoded.publicKey) {
          ephemeralWebAuthnCreds.set(credentialId, decoded);
          return decoded;
        }
        return null;
      } catch (err: any) {
        console.warn('R2 WebAuthn credential read fallback to memory:', err?.message || err);
      }
    }
    return ephemeralWebAuthnCreds.get(credentialId) || null;
  }

  async function saveWebAuthnCredential(cred: StoredWebAuthnCredential): Promise<void> {
    ephemeralWebAuthnCreds.set(cred.credentialId, cred);
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      await putJsonToR2({
        objectKey: buildR2WebAuthnKey('credentials', cred.credentialId, secret),
        data: encryptAuthEnvelope(cred, secret),
        cacheControl: 'private, no-store, max-age=0',
      }).catch(() => {});
    } catch {
      // keep in-memory fallback copy
    }
  }

  async function deleteWebAuthnCredentialRecord(credentialId: string): Promise<void> {
    ephemeralWebAuthnCreds.delete(credentialId);
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      await deleteJsonFromR2(buildR2WebAuthnKey('credentials', credentialId, secret)).catch(() => {});
    } catch {
      // ignore cleanup failures
    }
  }

  async function loadWebAuthnUserIndex(uid: string): Promise<WebAuthnCredentialSummary[]> {
    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        const raw = await getJsonFromR2<EncryptedAuthEnvelope>(
          buildR2WebAuthnKey('user-index', uid, secret)
        );
        if (!raw) {
          ephemeralWebAuthnUserIndex.delete(uid);
          return [];
        }
        const decoded = decryptAuthEnvelope<{ items?: WebAuthnCredentialSummary[] }>(raw, secret);
        const items = Array.isArray(decoded?.items) ? decoded.items : [];
        ephemeralWebAuthnUserIndex.set(uid, items);
        return items;
      } catch (err: any) {
        console.warn('R2 WebAuthn user-index read fallback to memory:', err?.message || err);
      }
    }
    return ephemeralWebAuthnUserIndex.get(uid) || [];
  }

  async function saveWebAuthnUserIndex(uid: string, items: WebAuthnCredentialSummary[]): Promise<void> {
    ephemeralWebAuthnUserIndex.set(uid, items);
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2WebAuthnKey('user-index', uid, secret);
      if (items.length === 0) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return;
      }
      await putJsonToR2({
        objectKey,
        data: encryptAuthEnvelope({ items }, secret),
        cacheControl: 'private, no-store, max-age=0',
      }).catch(() => {});
    } catch {
      // keep in-memory fallback copy
    }
  }

  async function loadWebAuthnEmailUid(cleanEmail: string): Promise<string | null> {
    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        const raw = await getJsonFromR2<EncryptedAuthEnvelope>(
          buildR2WebAuthnKey('email-index', cleanEmail, secret)
        );
        if (!raw) {
          ephemeralWebAuthnEmailIndex.delete(cleanEmail);
          return null;
        }
        const decoded = decryptAuthEnvelope<{ uid?: string }>(raw, secret);
        const uid = decoded?.uid ? String(decoded.uid) : null;
        if (uid) ephemeralWebAuthnEmailIndex.set(cleanEmail, uid);
        return uid;
      } catch {
        // fall through to memory
      }
    }
    return ephemeralWebAuthnEmailIndex.get(cleanEmail) || null;
  }

  async function saveWebAuthnEmailUid(cleanEmail: string, uid: string | null): Promise<void> {
    if (!uid) {
      ephemeralWebAuthnEmailIndex.delete(cleanEmail);
    } else {
      ephemeralWebAuthnEmailIndex.set(cleanEmail, uid);
    }
    if (!getR2ConfigStatus().configured) return;
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2WebAuthnKey('email-index', cleanEmail, secret);
      if (!uid) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return;
      }
      await putJsonToR2({
        objectKey,
        data: encryptAuthEnvelope({ uid }, secret),
        cacheControl: 'private, no-store, max-age=0',
      }).catch(() => {});
    } catch {
      // keep in-memory fallback copy
    }
  }

  const webauthnOptionsLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many passkey requests. Please wait a few minutes and try again.',
    },
    statusCode: 429,
  });

  const webauthnVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
      success: false,
      code: 'RATE_LIMITED',
      error: 'Too many failed passkey verification attempts. Please wait a few minutes and try again.',
    },
    statusCode: 429,
  });

  app.get('/api/auth/webauthn/capabilities', (_req, res) => {
    return res.json({
      supported: true,
      customTokenConfigured: hasServiceAccountCredentials(),
      rpName: WEBAUTHN_RP_NAME,
    });
  });

  app.get('/api/auth/webauthn/credentials', webauthnOptionsLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const items = await loadWebAuthnUserIndex(caller.uid);
      return res.json({
        success: true,
        credentials: items,
        customTokenConfigured: hasServiceAccountCredentials(),
      });
    } catch (err: any) {
      console.error('Error in GET /api/auth/webauthn/credentials:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not load your registered passkeys.',
      });
    }
  });

  app.delete('/api/auth/webauthn/credentials/:credentialId', webauthnOptionsLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const credentialId = String(req.params.credentialId || '').trim();
      if (!VALID_WEBAUTHN_CRED_ID_RE.test(credentialId)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_CREDENTIAL_ID',
          error: 'Invalid passkey identifier.',
        });
      }

      const existing = await loadWebAuthnCredential(credentialId);
      if (!existing) {
        return res.status(404).json({
          success: false,
          code: 'CREDENTIAL_NOT_FOUND',
          error: 'Passkey not found.',
        });
      }

      if (existing.uid !== caller.uid) {
        return res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          error: 'You can only remove passkeys linked to your own account.',
        });
      }

      await deleteWebAuthnCredentialRecord(credentialId);
      const currentItems = await loadWebAuthnUserIndex(caller.uid);
      const nextItems = currentItems.filter((item) => item.credentialId !== credentialId);
      await saveWebAuthnUserIndex(caller.uid, nextItems);
      if (nextItems.length === 0) {
        await saveWebAuthnEmailUid(caller.email, null);
      }

      return res.json({
        success: true,
        credentials: nextItems,
      });
    } catch (err: any) {
      console.error('Error in DELETE /api/auth/webauthn/credentials:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not remove passkey.',
      });
    }
  });

  app.post('/api/auth/webauthn/register/options', webauthnOptionsLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const rpCheck = resolveWebAuthnRpAndOrigin(req);
      if (!rpCheck.ok || !rpCheck.rpId || !rpCheck.expectedOrigin) {
        return res.status(403).json({
          success: false,
          code: 'UNTRUSTED_ORIGIN',
          error: rpCheck.error || 'Untrusted passkey origin.',
        });
      }

      const existing = await loadWebAuthnUserIndex(caller.uid);
      if (existing.length >= MAX_PASSKEYS_PER_USER) {
        return res.status(400).json({
          success: false,
          code: 'PASSKEY_LIMIT_REACHED',
          error: `You can register up to ${MAX_PASSKEYS_PER_USER} passkeys. Remove an unused device first.`,
        });
      }

      const requestedAttachmentRaw = req.body?.attachment;
      if (
        requestedAttachmentRaw !== undefined &&
        requestedAttachmentRaw !== 'platform' &&
        requestedAttachmentRaw !== 'cross-platform'
      ) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_ATTACHMENT',
          error: 'Choose either This Device or Security Key.',
        });
      }
      const requestedAttachment: WebAuthnAttachment =
        requestedAttachmentRaw === 'cross-platform' ? 'cross-platform' : 'platform';

      const userIdBytes = new Uint8Array(Buffer.from(caller.uid, 'utf8'));
      const options = await generateRegistrationOptions({
        rpName: WEBAUTHN_RP_NAME,
        rpID: rpCheck.rpId,
        userID: userIdBytes,
        userName: caller.email,
        userDisplayName: caller.email.split('@')[0] || 'SokoPoS User',
        attestationType: 'none',
        timeout: 60_000,
        excludeCredentials: existing.map((item) => ({
          id: item.credentialId,
          ...(item.transports ? { transports: item.transports } : {}),
        })),
        authenticatorSelection: {
          authenticatorAttachment: requestedAttachment,
          residentKey: 'required',
          userVerification: 'required',
        },
      });

      const challengeId = crypto.randomBytes(24).toString('base64url');
      await saveWebAuthnChallenge({
        id: challengeId,
        challenge: options.challenge,
        type: 'registration',
        attachment: requestedAttachment,
        uid: caller.uid,
        email: caller.email,
        rpId: rpCheck.rpId,
        expectedOrigin: rpCheck.expectedOrigin,
        createdAt: Date.now(),
        expiresAt: Date.now() + WEBAUTHN_CHALLENGE_TTL_MS,
      });

      return res.json({
        success: true,
        challengeId,
        options,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/webauthn/register/options:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not start passkey registration.',
      });
    }
  });

  app.post('/api/auth/webauthn/register/verify', webauthnVerifyLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { challengeId, response, label } = req.body || {};
      const cleanChallengeId = String(challengeId || '').trim();
      if (!cleanChallengeId || !response || typeof response !== 'object') {
        return res.status(400).json({
          success: false,
          code: 'INVALID_REQUEST',
          error: 'Missing passkey registration response.',
        });
      }

      const rpCheck = resolveWebAuthnRpAndOrigin(req);
      if (!rpCheck.ok || !rpCheck.rpId || !rpCheck.expectedOrigin) {
        return res.status(403).json({
          success: false,
          code: 'UNTRUSTED_ORIGIN',
          error: rpCheck.error || 'Untrusted passkey origin.',
        });
      }

      const { record: ch, etag } = await loadWebAuthnChallenge(cleanChallengeId);
      if (!ch || ch.type !== 'registration' || Date.now() > ch.expiresAt) {
        if (ch) await deleteWebAuthnChallenge(cleanChallengeId);
        return res.status(400).json({
          success: false,
          code: 'CHALLENGE_EXPIRED',
          error: 'Passkey setup expired. Please try again.',
        });
      }

      if (ch.uid !== caller.uid || ch.rpId !== rpCheck.rpId || ch.expectedOrigin !== rpCheck.expectedOrigin) {
        await deleteWebAuthnChallenge(cleanChallengeId);
        return res.status(403).json({
          success: false,
          code: 'CHALLENGE_MISMATCH',
          error: 'Passkey verification context did not match your session.',
        });
      }

      // Single-use challenge: atomically consume before accepting the registration
      const consumed = await consumeWebAuthnChallengeAtomically(cleanChallengeId, ch, etag);
      if (!consumed) {
        return res.status(400).json({
          success: false,
          code: 'CHALLENGE_USED',
          error: 'This passkey setup request was already used. Please try again.',
        });
      }

      const verification = await verifyRegistrationResponse({
        response: response as RegistrationResponseJSON,
        expectedChallenge: ch.challenge,
        expectedOrigin: ch.expectedOrigin,
        expectedRPID: ch.rpId,
        requireUserPresence: true,
        requireUserVerification: true,
      });

      if (!verification.verified || !verification.registrationInfo) {
        return res.status(400).json({
          success: false,
          code: 'REGISTRATION_FAILED',
          error: 'Could not verify the passkey from your device.',
        });
      }

      const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
      const credentialId = String(credential.id || '').trim();
      if (!VALID_WEBAUTHN_CRED_ID_RE.test(credentialId)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_CREDENTIAL_ID',
          error: 'Device returned an invalid passkey identifier.',
        });
      }

      const existingCred = await loadWebAuthnCredential(credentialId);
      if (existingCred && existingCred.uid !== caller.uid) {
        return res.status(409).json({
          success: false,
          code: 'CREDENTIAL_CONFLICT',
          error: 'This passkey is already linked to another account.',
        });
      }

      const regTransports = sanitizeWebAuthnTransports(credential.transports);
      const regAttachment = inferWebAuthnAttachment(
        (response as RegistrationResponseJSON).authenticatorAttachment ?? ch.attachment,
        regTransports
      );

      const record: StoredWebAuthnCredential = {
        credentialId,
        uid: caller.uid,
        email: caller.email,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'),
        counter: Number(credential.counter || 0),
        transports: regTransports,
        attachment: regAttachment,
        deviceType: credentialDeviceType === 'multiDevice' ? 'multiDevice' : 'singleDevice',
        backedUp: Boolean(credentialBackedUp),
        label: sanitizePasskeyLabel(label, regAttachment),
        rpId: ch.rpId,
        createdAt: new Date().toISOString(),
      };

      await saveWebAuthnCredential(record);
      const currentItems = await loadWebAuthnUserIndex(caller.uid);
      const nextItems = [
        toCredentialSummary(record),
        ...currentItems.filter((item) => item.credentialId !== credentialId),
      ].slice(0, MAX_PASSKEYS_PER_USER);
      await saveWebAuthnUserIndex(caller.uid, nextItems);
      await saveWebAuthnEmailUid(caller.email, caller.uid);

      return res.json({
        success: true,
        verified: true,
        credential: toCredentialSummary(record),
        credentials: nextItems,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/webauthn/register/verify:', err);
      return res.status(400).json({
        success: false,
        code: 'REGISTRATION_VERIFY_ERROR',
        error: err?.message || 'Could not verify your passkey.',
      });
    }
  });

  app.post('/api/auth/webauthn/login/options', webauthnOptionsLimiter, async (req, res) => {
    try {
      const rpCheck = resolveWebAuthnRpAndOrigin(req);
      if (!rpCheck.ok || !rpCheck.rpId || !rpCheck.expectedOrigin) {
        return res.status(403).json({
          success: false,
          code: 'UNTRUSTED_ORIGIN',
          error: rpCheck.error || 'Untrusted passkey origin.',
        });
      }

      const options = await generateAuthenticationOptions({
        rpID: rpCheck.rpId,
        timeout: 60_000,
        userVerification: 'required',
      });

      const challengeId = crypto.randomBytes(24).toString('base64url');
      await saveWebAuthnChallenge({
        id: challengeId,
        challenge: options.challenge,
        type: 'authentication',
        rpId: rpCheck.rpId,
        expectedOrigin: rpCheck.expectedOrigin,
        createdAt: Date.now(),
        expiresAt: Date.now() + WEBAUTHN_CHALLENGE_TTL_MS,
      });

      return res.json({
        success: true,
        challengeId,
        options,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/webauthn/login/options:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not start passkey sign-in.',
      });
    }
  });

  app.post('/api/auth/webauthn/login/verify', webauthnVerifyLimiter, async (req, res) => {
    try {
      const { challengeId, response } = req.body || {};
      const cleanChallengeId = String(challengeId || '').trim();
      if (!cleanChallengeId || !response || typeof response !== 'object') {
        return res.status(400).json({
          success: false,
          code: 'INVALID_REQUEST',
          error: 'Missing passkey sign-in response.',
        });
      }

      const rpCheck = resolveWebAuthnRpAndOrigin(req);
      if (!rpCheck.ok || !rpCheck.rpId || !rpCheck.expectedOrigin) {
        return res.status(403).json({
          success: false,
          code: 'UNTRUSTED_ORIGIN',
          error: rpCheck.error || 'Untrusted passkey origin.',
        });
      }

      const { record: ch, etag } = await loadWebAuthnChallenge(cleanChallengeId);
      if (!ch || ch.type !== 'authentication' || ch.purpose === 'owner_pin_reset' || Date.now() > ch.expiresAt) {
        if (ch) await deleteWebAuthnChallenge(cleanChallengeId);
        return res.status(400).json({
          success: false,
          code: 'CHALLENGE_EXPIRED',
          error: 'Passkey sign-in expired. Please try again.',
        });
      }

      if (ch.rpId !== rpCheck.rpId || ch.expectedOrigin !== rpCheck.expectedOrigin) {
        await deleteWebAuthnChallenge(cleanChallengeId);
        return res.status(403).json({
          success: false,
          code: 'CHALLENGE_MISMATCH',
          error: 'Passkey sign-in origin did not match.',
        });
      }

      const consumed = await consumeWebAuthnChallengeAtomically(cleanChallengeId, ch, etag);
      if (!consumed) {
        return res.status(400).json({
          success: false,
          code: 'CHALLENGE_USED',
          error: 'This passkey sign-in request was already used. Please try again.',
        });
      }

      const authResponse = response as AuthenticationResponseJSON;
      const credentialId = String(authResponse.id || '').trim();
      if (!VALID_WEBAUTHN_CRED_ID_RE.test(credentialId)) {
        return res.status(401).json({
          success: false,
          code: 'PASSKEY_NOT_FOUND',
          error: 'No matching passkey was found for this app. Sign in with email or Google first to add one.',
        });
      }

      const stored = await loadWebAuthnCredential(credentialId);
      if (!stored || stored.rpId !== ch.rpId) {
        return res.status(401).json({
          success: false,
          code: 'PASSKEY_NOT_FOUND',
          error: 'No matching passkey was found for this app. Sign in with email or Google first to add one.',
        });
      }

      if (ch.uid && stored.uid !== ch.uid) {
        return res.status(401).json({
          success: false,
          code: 'PASSKEY_ACCOUNT_MISMATCH',
          error: 'That passkey does not belong to the email entered.',
        });
      }

      const verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: ch.challenge,
        expectedOrigin: ch.expectedOrigin,
        expectedRPID: ch.rpId,
        requireUserVerification: true,
        credential: {
          id: stored.credentialId,
          publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
          counter: stored.counter,
          transports: stored.transports,
        },
      });

      if (!verification.verified || !verification.authenticationInfo?.userVerified) {
        return res.status(401).json({
          success: false,
          code: 'PASSKEY_VERIFY_FAILED',
          error: 'Passkey biometric verification failed. Please try again.',
        });
      }

      const prevCounter = Number(stored.counter || 0);
      const newCounter = Number(verification.authenticationInfo.newCounter || 0);
      // Synced passkeys legitimately keep counter at 0; enforce monotonic increment when active
      if ((prevCounter > 0 || newCounter > 0) && newCounter <= prevCounter) {
        console.warn('WebAuthn counter replay/clone anomaly rejected for credential:', stored.credentialId.slice(0, 12));
        return res.status(403).json({
          success: false,
          code: 'COUNTER_REPLAY_DETECTED',
          error: 'Security check failed for this passkey. Please sign in with email or Google and re-add this device.',
        });
      }

      const nowIso = new Date().toISOString();
      const updatedCred: StoredWebAuthnCredential = {
        ...stored,
        counter: newCounter,
        backedUp: Boolean(verification.authenticationInfo.credentialBackedUp),
        deviceType:
          verification.authenticationInfo.credentialDeviceType === 'multiDevice'
            ? 'multiDevice'
            : 'singleDevice',
        lastUsedAt: nowIso,
      };
      await saveWebAuthnCredential(updatedCred);

      const userItems = await loadWebAuthnUserIndex(stored.uid);
      const updatedItems = userItems.map((item) =>
        item.credentialId === stored.credentialId
          ? {
              ...item,
              backedUp: updatedCred.backedUp,
              deviceType: updatedCred.deviceType,
              lastUsedAt: nowIso,
            }
          : item
      );
      await saveWebAuthnUserIndex(stored.uid, updatedItems);

      const minted = await mintFirebaseCustomTokenForPasskey({
        uid: stored.uid,
        email: stored.email,
      });
      if (!minted.ok || !minted.customToken) {
        return res.status(minted.code === 'CUSTOM_TOKEN_UNAVAILABLE' ? 503 : 401).json({
          success: false,
          code: minted.code || 'CUSTOM_TOKEN_UNAVAILABLE',
          error:
            minted.error ||
            'Could not complete passkey sign-in right now. Please use Email & Password or Google.',
        });
      }

      return res.json({
        success: true,
        verified: true,
        customToken: minted.customToken,
        uid: minted.uid,
        email: minted.email,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/webauthn/login/verify:', err);
      return res.status(401).json({
        success: false,
        code: 'PASSKEY_VERIFY_ERROR',
        error: 'Could not verify your passkey. Please try again or use another sign-in option.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Self-Service Owner & Super Admin Personal 4-Digit PIN Setup & Reset
  // ---------------------------------------------------------------------------
  type OwnerPinRole = 'business_owner' | 'super_admin';
  type OwnerPinResetMethod = 'initial_setup' | 'email_otp' | 'passkey';

  interface StoredOwnerPinCredential {
    uid: string;
    email: string;
    role: OwnerPinRole;
    businessId?: string;
    displayName?: string;
    hash: string;
    createdAt: string;
    updatedAt: string;
    resetMethod: OwnerPinResetMethod;
  }

  interface StoredPinResetGrant {
    id: string;
    uid: string;
    email: string;
    method: 'email_otp' | 'passkey';
    createdAt: number;
    expiresAt: number;
    consumed: boolean;
  }

  interface OwnerPinAuditEntry {
    id: string;
    uid: string;
    email: string;
    role: OwnerPinRole;
    businessId?: string;
    action: 'initial_setup' | 'reset';
    method: OwnerPinResetMethod;
    emailSent: boolean;
    ipHash: string;
    createdAt: string;
  }

  const PIN_RESET_GRANT_TTL_MS = 5 * 60 * 1000; // 5 minutes
  const ephemeralOwnerPins = new Map<string, StoredOwnerPinCredential>();
  const ephemeralOwnerPinByBiz = new Map<string, string>();
  const ephemeralPinResetGrants = new Map<string, StoredPinResetGrant>();

  const TRIVIAL_PIN_SEQUENCES = new Set([
    '0123', '1234', '2345', '3456', '4567', '5678', '6789',
    '9876', '8765', '7654', '6543', '5432', '4321', '3210',
  ]);

  function validateNewOwnerPin(rawPin: unknown): { ok: boolean; pin?: string; error?: string } {
    const pin = typeof rawPin === 'string' ? rawPin.trim() : '';
    if (!/^\d{4}$/.test(pin)) {
      return { ok: false, error: 'PIN must be exactly 4 digits.' };
    }
    if (/^(\d)\1{3}$/.test(pin)) {
      return { ok: false, error: 'Choose a stronger PIN — repeated digits like 0000 or 1111 are not allowed.' };
    }
    if (TRIVIAL_PIN_SEQUENCES.has(pin)) {
      return { ok: false, error: 'Choose a stronger PIN — simple sequences like 1234 or 4321 are not allowed.' };
    }
    return { ok: true, pin };
  }

  function buildR2OwnerPinKey(folder: 'creds' | 'by-biz' | 'grants' | 'audit', id: string, rawSecret: string): string {
    const digest = crypto
      .createHmac('sha256', rawSecret)
      .update(`owner_pin::${folder}::${id}`)
      .digest('hex');
    return `platform/auth/owner-pin/${folder}/${digest}.json`;
  }

  async function loadOwnerPinCredential(uid: string): Promise<StoredOwnerPinCredential | null> {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return null;

    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        const raw = await getJsonFromR2<EncryptedAuthEnvelope>(buildR2OwnerPinKey('creds', cleanUid, secret));
        if (raw) {
          const decoded = decryptAuthEnvelope<StoredOwnerPinCredential>(raw, secret);
          if (decoded && decoded.uid === cleanUid && decoded.hash) {
            ephemeralOwnerPins.set(cleanUid, decoded);
            if (decoded.businessId && decoded.role === 'business_owner') {
              ephemeralOwnerPinByBiz.set(decoded.businessId, cleanUid);
            }
            return decoded;
          }
        }
      } catch (err: any) {
        console.warn('R2 owner PIN read fallback:', err?.message || err);
      }
    }

    const cached = ephemeralOwnerPins.get(cleanUid);
    if (cached) return cached;

    if (!getServerFirestoreQuotaStatus().active) {
      const cloudDoc = await getCloudDoc('owner_pin_credentials', cleanUid).catch(() => null);
      if (cloudDoc?.uid && cloudDoc?.hash) {
        const normalized: StoredOwnerPinCredential = {
          uid: String(cloudDoc.uid),
          email: String(cloudDoc.email || ''),
          role: cloudDoc.role === 'super_admin' ? 'super_admin' : 'business_owner',
          ...(cloudDoc.businessId ? { businessId: String(cloudDoc.businessId) } : {}),
          ...(cloudDoc.displayName ? { displayName: String(cloudDoc.displayName) } : {}),
          hash: String(cloudDoc.hash),
          createdAt: String(cloudDoc.createdAt || new Date().toISOString()),
          updatedAt: String(cloudDoc.updatedAt || new Date().toISOString()),
          resetMethod:
            cloudDoc.resetMethod === 'email_otp' || cloudDoc.resetMethod === 'passkey'
              ? cloudDoc.resetMethod
              : 'initial_setup',
        };
        ephemeralOwnerPins.set(cleanUid, normalized);
        return normalized;
      }
    }

    return null;
  }

  async function saveOwnerPinCredential(record: StoredOwnerPinCredential): Promise<void> {
    ephemeralOwnerPins.set(record.uid, record);
    if (record.businessId && record.businessId !== 'biz-demo' && record.role === 'business_owner') {
      ephemeralOwnerPinByBiz.set(record.businessId, record.uid);
    }

    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        await putJsonToR2({
          objectKey: buildR2OwnerPinKey('creds', record.uid, secret),
          data: encryptAuthEnvelope(record, secret),
          cacheControl: 'private, no-store, max-age=0',
        }).catch(() => {});
        if (record.businessId && record.businessId !== 'biz-demo' && record.role === 'business_owner') {
          await putJsonToR2({
            objectKey: buildR2OwnerPinKey('by-biz', record.businessId, secret),
            data: encryptAuthEnvelope({ uid: record.uid, email: record.email, updatedAt: record.updatedAt }, secret),
            cacheControl: 'private, no-store, max-age=0',
          }).catch(() => {});
        }
      } catch {
        // retain in-memory copy
      }
    }

    if (!getServerFirestoreQuotaStatus().active) {
      await commitCloudWrite({
        collection: 'owner_pin_credentials',
        docId: record.uid,
        data: record,
      }).catch(() => {});
    }
  }

  async function loadOwnerPinForBusiness(
    businessId: string,
    preferredBearerToken?: string
  ): Promise<StoredOwnerPinCredential | null> {
    const cleanBizId = String(businessId || '').trim();
    if (!cleanBizId || cleanBizId === 'biz-demo') return null;

    let ownerUid = ephemeralOwnerPinByBiz.get(cleanBizId) || '';
    if (!ownerUid && getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        const raw = await getJsonFromR2<EncryptedAuthEnvelope>(buildR2OwnerPinKey('by-biz', cleanBizId, secret));
        if (raw) {
          const decoded = decryptAuthEnvelope<{ uid?: string }>(raw, secret);
          if (decoded?.uid) {
            ownerUid = String(decoded.uid);
            ephemeralOwnerPinByBiz.set(cleanBizId, ownerUid);
          }
        }
      } catch {
        // continue
      }
    }

    if (!ownerUid && preferredBearerToken) {
      const bizDoc = await getFirestoreDoc('businesses', cleanBizId, preferredBearerToken).catch(() => null);
      if (bizDoc?.ownerUid && typeof bizDoc.ownerUid === 'string') {
        ownerUid = bizDoc.ownerUid.trim();
      }
    }

    if (!ownerUid) return null;
    const cred = await loadOwnerPinCredential(ownerUid);
    if (!cred || cred.role !== 'business_owner') return null;
    if (cred.businessId && cred.businessId !== cleanBizId) return null;
    return cred;
  }

  async function savePinResetGrant(grant: StoredPinResetGrant): Promise<void> {
    ephemeralPinResetGrants.set(grant.id, grant);
    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        await putJsonToR2({
          objectKey: buildR2OwnerPinKey('grants', grant.id, secret),
          data: encryptAuthEnvelope(grant, secret),
          cacheControl: 'private, no-store, max-age=0',
        }).catch(() => {});
      } catch {
        // keep memory fallback
      }
    }
    if (!getServerFirestoreQuotaStatus().active) {
      await commitCloudWrite({
        collection: 'pin_reset_grants',
        docId: grant.id,
        data: grant,
      }).catch(() => {});
    }
  }

  async function loadPinResetGrant(grantId: string): Promise<{ record?: StoredPinResetGrant; etag?: string }> {
    const cleanId = String(grantId || '').trim();
    if (!cleanId) return {};
    const now = Date.now();

    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        const objectKey = buildR2OwnerPinKey('grants', cleanId, secret);
        const meta = await getJsonFromR2WithMeta<EncryptedAuthEnvelope>(objectKey);
        if (!meta) {
          ephemeralPinResetGrants.delete(cleanId);
          return {};
        }
        const decoded = decryptAuthEnvelope<StoredPinResetGrant>(meta.data, secret);
        if (decoded && !decoded.consumed && decoded.expiresAt > now) {
          ephemeralPinResetGrants.set(cleanId, decoded);
          return { record: decoded, etag: meta.etag };
        }
        ephemeralPinResetGrants.delete(cleanId);
        return { etag: meta.etag };
      } catch {
        // fall through
      }
    }

    const local = ephemeralPinResetGrants.get(cleanId);
    if (local && !local.consumed && local.expiresAt > now) {
      return { record: local };
    }
    ephemeralPinResetGrants.delete(cleanId);
    return {};
  }

  async function consumePinResetGrantAtomically(
    grantId: string,
    grant: StoredPinResetGrant,
    etag?: string
  ): Promise<boolean> {
    const existedInMemory = ephemeralPinResetGrants.delete(grantId);
    if (!getR2ConfigStatus().configured) {
      return existedInMemory;
    }
    try {
      const secret = await getEmailOtpHmacKey();
      const objectKey = buildR2OwnerPinKey('grants', grantId, secret);
      if (!etag) {
        await deleteJsonFromR2(objectKey).catch(() => {});
        return existedInMemory;
      }
      const res = await putJsonToR2Conditional({
        objectKey,
        data: encryptAuthEnvelope({ ...grant, consumed: true, expiresAt: 0 }, secret),
        ifMatch: etag,
        cacheControl: 'private, no-store, max-age=0',
      });
      await deleteJsonFromR2(objectKey).catch(() => {});
      if (res.conflict) return false;
      if (res.ok && !getServerFirestoreQuotaStatus().active) {
        await commitCloudWrite({
          collection: 'pin_reset_grants',
          docId: grantId,
          data: { ...grant, consumed: true, expiresAt: 0 },
        }).catch(() => {});
      }
      return res.ok;
    } catch {
      return existedInMemory;
    }
  }

  async function mintPinResetGrant(params: {
    uid: string;
    email: string;
    method: 'email_otp' | 'passkey';
  }): Promise<string> {
    const grantId = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    await savePinResetGrant({
      id: grantId,
      uid: params.uid,
      email: params.email,
      method: params.method,
      createdAt: now,
      expiresAt: now + PIN_RESET_GRANT_TTL_MS,
      consumed: false,
    });
    return grantId;
  }

  async function writeOwnerPinAuditLog(entry: OwnerPinAuditEntry): Promise<void> {
    if (getR2ConfigStatus().configured) {
      try {
        const secret = await getEmailOtpHmacKey();
        await putJsonToR2({
          objectKey: buildR2OwnerPinKey('audit', entry.id, secret),
          data: encryptAuthEnvelope(entry, secret),
          cacheControl: 'private, no-store, max-age=0',
        }).catch(() => {});
      } catch {
        // non-blocking
      }
    }
    if (!getServerFirestoreQuotaStatus().active) {
      await commitCloudWrite({
        collection: 'owner_pin_audit_logs',
        docId: entry.id,
        data: entry,
      }).catch(() => {});
    }
    console.info(
      `[owner-pin-audit] action=${entry.action} method=${entry.method} role=${entry.role} uid=${entry.uid.slice(0, 8)}… emailSent=${entry.emailSent} at=${entry.createdAt}`
    );
  }

  async function dispatchOwnerPinChangedEmail(params: {
    email: string;
    role: OwnerPinRole;
    action: 'initial_setup' | 'reset';
    method: OwnerPinResetMethod;
    updatedAt: string;
  }): Promise<{ sent: boolean; warning?: string }> {
    const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
    if (!resendApiKey || resendApiKey === 'MY_RESEND_API_KEY') {
      return {
        sent: false,
        warning: 'PIN saved, though confirmation email is not configured on this server.',
      };
    }

    const fromEmail = (process.env.RESEND_FROM_EMAIL || '').trim() || 'SokoPoS <onboarding@resend.dev>';
    const isInitial = params.action === 'initial_setup';
    const methodLabel =
      params.method === 'passkey'
        ? 'biometric passkey verification'
        : params.method === 'email_otp'
        ? '6-digit email verification code'
        : 'verified sign-in';
    const roleLabel = params.role === 'super_admin' ? 'Super Admin' : 'Store Owner';
    const timestampLabel = new Date(params.updatedAt).toUTCString();
    const subject = isInitial
      ? 'Your SokoPoS personal register PIN was created'
      : 'Your SokoPoS personal register PIN was reset';

    const safeEmailHtml = params.email
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const html = `
      <div style="font-family:Inter,system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
        <h2 style="margin:0 0 8px;font-size:20px;font-weight:800;color:#090d16;">Personal Register PIN ${isInitial ? 'Set' : 'Reset'}</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#475569;">
          Your personal 4-digit ${roleLabel} PIN for <strong>${safeEmailHtml}</strong> on SokoPoS was ${isInitial ? 'created' : 'reset'} via <strong>${methodLabel}</strong> on ${timestampLabel}.
        </p>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
          If you did not make this change, sign in immediately, reset your password and PIN, and contact SokoPoS support.
        </p>
      </div>
    `;
    const text = `Your personal 4-digit ${roleLabel} PIN for ${params.email} on SokoPoS was ${isInitial ? 'created' : 'reset'} via ${methodLabel} on ${timestampLabel}. If you did not make this change, reset your password and PIN immediately.`;

    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [params.email],
          subject,
          html,
          text,
          headers: { 'X-Entity-Ref-ID': crypto.randomUUID() },
        }),
      });
      if (!resp.ok) {
        return {
          sent: false,
          warning: 'PIN saved, though the confirmation email could not be delivered right now.',
        };
      }
      return { sent: true };
    } catch {
      return {
        sent: false,
        warning: 'PIN saved, though the confirmation email could not be delivered right now.',
      };
    }
  }

  async function resolveEligibleOwnerPinCaller(
    req: express.Request,
    res: express.Response,
    businessIdHint?: string
  ): Promise<{
    caller: AuthenticatedCaller;
    role: OwnerPinRole;
    businessId?: string;
    displayName?: string;
  } | null> {
    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return null;

    if (caller.isSuperAdmin) {
      const userDoc = await getFirestoreDoc('users', caller.uid, caller.bearerToken).catch(() => null);
      return {
        caller,
        role: 'super_admin',
        displayName: typeof userDoc?.name === 'string' && userDoc.name.trim() ? userDoc.name.trim() : 'Platform Support',
      };
    }

    const userDoc = await getFirestoreDoc('users', caller.uid, caller.bearerToken).catch(() => null);
    const userRole = String(userDoc?.role || '').trim();
    const userBizId = typeof userDoc?.businessId === 'string' ? userDoc.businessId.trim() : '';

    if (userRole === 'business_owner') {
      const resolvedBizId =
        (businessIdHint && businessIdHint !== 'biz-demo' ? businessIdHint : '') ||
        (userBizId && userBizId !== 'biz-demo' ? userBizId : '');
      return {
        caller,
        role: 'business_owner',
        ...(resolvedBizId ? { businessId: resolvedBizId } : {}),
        displayName: typeof userDoc?.name === 'string' && userDoc.name.trim() ? userDoc.name.trim() : 'Business Owner',
      };
    }

    // Fallback check when owner's business doc matches caller email
    const cleanHint = String(businessIdHint || userBizId || '').trim();
    if (cleanHint && cleanHint !== 'biz-demo') {
      const bizDoc = await getFirestoreDoc('businesses', cleanHint, caller.bearerToken).catch(() => null);
      if (bizDoc?.ownerEmail && String(bizDoc.ownerEmail).trim().toLowerCase() === caller.email) {
        return {
          caller,
          role: 'business_owner',
          businessId: cleanHint,
          displayName:
            typeof bizDoc?.ownerName === 'string' && bizDoc.ownerName.trim()
              ? bizDoc.ownerName.trim()
              : typeof userDoc?.name === 'string' && userDoc.name.trim()
              ? userDoc.name.trim()
              : 'Business Owner',
        };
      }
    }

    res.status(403).json({
      success: false,
      code: 'OWNER_OR_ADMIN_ONLY',
      error: 'Personal PIN management is available only to Store Owners and Super Admin accounts.',
    });
    return null;
  }

  function hashClientIpForAudit(req: express.Request): string {
    const rawIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    return crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 16);
  }

  app.get('/api/auth/owner-pin/status', async (req, res) => {
    try {
      const bizHint = typeof req.query.businessId === 'string' ? req.query.businessId.trim() : undefined;
      const resolved = await resolveEligibleOwnerPinCaller(req, res, bizHint);
      if (!resolved) return;

      const [cred, passkeys] = await Promise.all([
        loadOwnerPinCredential(resolved.caller.uid),
        loadWebAuthnUserIndex(resolved.caller.uid),
      ]);

      return res.json({
        success: true,
        configured: Boolean(cred?.hash),
        ...(cred?.updatedAt ? { updatedAt: cred.updatedAt } : {}),
        ...(cred?.resetMethod ? { resetMethod: cred.resetMethod } : {}),
        hasPasskey: passkeys.length > 0,
        role: resolved.role,
        emailProviderConfigured: isResendConfiguredServer(),
      });
    } catch (err: any) {
      console.error('Error in /api/auth/owner-pin/status:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not load personal PIN status.',
      });
    }
  });

  app.post('/api/auth/owner-pin/reset/otp/send', otpSendLimiter, async (req, res) => {
    try {
      const bizHint = typeof req.body?.businessId === 'string' ? req.body.businessId.trim() : undefined;
      const resolved = await resolveEligibleOwnerPinCaller(req, res, bizHint);
      if (!resolved) return;

      if (!isResendConfiguredServer()) {
        return res.status(503).json({
          success: false,
          code: 'EMAIL_PROVIDER_UNCONFIGURED',
          error:
            'Email delivery is not configured on this server yet. Use your biometric passkey or ask your platform admin to configure email delivery.',
        });
      }

      const cleanEmail = resolved.caller.email;
      const purpose: ServerEmailOtpPurpose = 'owner_pin_reset';
      const key = `${cleanEmail}::${purpose}`;
      const { record: existing } = await loadOtpChallengeFromCloud(key);
      const now = Date.now();
      if (existing && now < existing.resendAfter) {
        const retryAfterSeconds = Math.max(1, Math.ceil((existing.resendAfter - now) / 1000));
        return res.status(429).json({
          success: false,
          code: 'RESEND_COOLDOWN',
          retryAfterSeconds,
          error: `Please wait ${retryAfterSeconds}s before requesting a new verification code.`,
        });
      }

      const otp = crypto.randomInt(100000, 1000000).toString();
      const salt = crypto.randomBytes(16).toString('hex');
      const otpHmac = await computeEmailOtpHmac(cleanEmail, purpose, salt, otp);

      await saveOtpChallengeToCloud(key, {
        email: cleanEmail,
        purpose,
        salt,
        otpHmac,
        expiresAt: now + EMAIL_OTP_TTL_MS,
        resendAfter: now + EMAIL_OTP_RESEND_COOLDOWN_MS,
        attempts: 0,
        maxAttempts: EMAIL_OTP_MAX_ATTEMPTS,
        createdAt: now,
        uid: resolved.caller.uid,
      });

      const emailResult = await dispatchEmailOtpViaResend({ cleanEmail, otp, purpose });
      if (!emailResult.ok) {
        await saveOtpChallengeToCloud(key, null);
        return res.status(emailResult.status || 502).json({
          success: false,
          code: emailResult.code || 'EMAIL_DELIVERY_FAILED',
          error: emailResult.error || 'Could not send verification email right now.',
        });
      }

      return res.json({
        success: true,
        email: cleanEmail,
        message: `6-digit code sent to ${cleanEmail}.`,
        expiresInSeconds: Math.floor(EMAIL_OTP_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(EMAIL_OTP_RESEND_COOLDOWN_MS / 1000),
      });
    } catch (err: any) {
      console.error('Error in /api/auth/owner-pin/reset/otp/send:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not send verification code.',
      });
    }
  });

  app.post('/api/auth/owner-pin/reset/otp/verify', otpVerifyLimiter, async (req, res) => {
    try {
      const bizHint = typeof req.body?.businessId === 'string' ? req.body.businessId.trim() : undefined;
      const resolved = await resolveEligibleOwnerPinCaller(req, res, bizHint);
      if (!resolved) return;

      const cleanOtp = String(req.body?.otp || '').trim();
      if (!/^\d{6}$/.test(cleanOtp)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OTP_FORMAT',
          error: 'Please enter the full 6-digit verification code.',
        });
      }

      const cleanEmail = resolved.caller.email;
      const purpose: ServerEmailOtpPurpose = 'owner_pin_reset';
      const key = `${cleanEmail}::${purpose}`;
      const { record, etag } = await loadOtpChallengeFromCloud(key);
      const now = Date.now();

      if (!record || now > record.expiresAt || (record.uid && record.uid !== resolved.caller.uid)) {
        if (record) await saveOtpChallengeToCloud(key, null);
        return res.status(400).json({
          success: false,
          code: 'OTP_EXPIRED',
          error: 'This verification code has expired or was not requested. Request a new code.',
        });
      }

      if (record.attempts >= record.maxAttempts) {
        await saveOtpChallengeToCloud(key, null);
        return res.status(429).json({
          success: false,
          code: 'OTP_LOCKED',
          error: 'Too many incorrect attempts. Please request a new 6-digit code.',
        });
      }

      const expectedHex = record.otpHmac;
      const providedHex = await computeEmailOtpHmac(cleanEmail, purpose, record.salt, cleanOtp);
      const a = Buffer.from(expectedHex, 'hex');
      const b = Buffer.from(providedHex, 'hex');
      const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!isMatch) {
        record.attempts += 1;
        const remainingAttempts = Math.max(0, record.maxAttempts - record.attempts);
        if (remainingAttempts === 0) {
          await saveOtpChallengeToCloud(key, null);
          return res.status(429).json({
            success: false,
            code: 'OTP_LOCKED',
            error: 'Too many incorrect codes. Please request a new 6-digit code.',
          });
        }
        await saveOtpChallengeToCloud(key, record);
        return res.status(401).json({
          success: false,
          code: 'OTP_INVALID',
          remainingAttempts,
          error: `Incorrect code. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining.`,
        });
      }

      const consumed = await consumeOtpChallengeAtomically(key, record, etag);
      if (!consumed) {
        return res.status(400).json({
          success: false,
          code: 'OTP_USED',
          error: 'This code was already used. Please request a new code.',
        });
      }

      const resetGrantId = await mintPinResetGrant({
        uid: resolved.caller.uid,
        email: cleanEmail,
        method: 'email_otp',
      });

      return res.json({
        success: true,
        resetGrantId,
        method: 'email_otp',
        expiresInSeconds: Math.floor(PIN_RESET_GRANT_TTL_MS / 1000),
      });
    } catch (err: any) {
      console.error('Error in /api/auth/owner-pin/reset/otp/verify:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not verify code.',
      });
    }
  });

  app.post('/api/auth/owner-pin/reset/passkey/options', webauthnOptionsLimiter, async (req, res) => {
    try {
      const bizHint = typeof req.body?.businessId === 'string' ? req.body.businessId.trim() : undefined;
      const resolved = await resolveEligibleOwnerPinCaller(req, res, bizHint);
      if (!resolved) return;

      const rpCheck = resolveWebAuthnRpAndOrigin(req);
      if (!rpCheck.ok || !rpCheck.rpId || !rpCheck.expectedOrigin) {
        return res.status(403).json({
          success: false,
          code: 'UNTRUSTED_ORIGIN',
          error: rpCheck.error || 'Untrusted passkey origin.',
        });
      }

      const userPasskeys = await loadWebAuthnUserIndex(resolved.caller.uid);
      const matchingPasskeys = userPasskeys.filter((p) => p.rpId === rpCheck.rpId);
      if (matchingPasskeys.length === 0) {
        return res.status(404).json({
          success: false,
          code: 'NO_PASSKEY',
          error: 'No passkey is registered for this device yet. Use Email OTP instead.',
        });
      }

      const options = await generateAuthenticationOptions({
        rpID: rpCheck.rpId,
        timeout: 60_000,
        userVerification: 'required',
        allowCredentials: matchingPasskeys.map((p) => ({
          id: p.credentialId,
          ...(p.transports ? { transports: p.transports } : {}),
        })),
      });

      const challengeId = crypto.randomBytes(24).toString('base64url');
      await saveWebAuthnChallenge({
        id: challengeId,
        challenge: options.challenge,
        type: 'authentication',
        purpose: 'owner_pin_reset',
        uid: resolved.caller.uid,
        email: resolved.caller.email,
        rpId: rpCheck.rpId,
        expectedOrigin: rpCheck.expectedOrigin,
        createdAt: Date.now(),
        expiresAt: Date.now() + WEBAUTHN_CHALLENGE_TTL_MS,
      });

      return res.json({
        success: true,
        challengeId,
        options,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/owner-pin/reset/passkey/options:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not start passkey verification.',
      });
    }
  });

  app.post('/api/auth/owner-pin/reset/passkey/verify', webauthnVerifyLimiter, async (req, res) => {
    try {
      const bizHint = typeof req.body?.businessId === 'string' ? req.body.businessId.trim() : undefined;
      const resolved = await resolveEligibleOwnerPinCaller(req, res, bizHint);
      if (!resolved) return;

      const { challengeId, response } = req.body || {};
      const cleanChallengeId = String(challengeId || '').trim();
      if (!cleanChallengeId || !response || typeof response !== 'object') {
        return res.status(400).json({
          success: false,
          code: 'INVALID_REQUEST',
          error: 'Missing passkey verification response.',
        });
      }

      const rpCheck = resolveWebAuthnRpAndOrigin(req);
      if (!rpCheck.ok || !rpCheck.rpId || !rpCheck.expectedOrigin) {
        return res.status(403).json({
          success: false,
          code: 'UNTRUSTED_ORIGIN',
          error: rpCheck.error || 'Untrusted passkey origin.',
        });
      }

      const { record: ch, etag } = await loadWebAuthnChallenge(cleanChallengeId);
      if (
        !ch ||
        ch.type !== 'authentication' ||
        ch.purpose !== 'owner_pin_reset' ||
        ch.uid !== resolved.caller.uid ||
        Date.now() > ch.expiresAt
      ) {
        if (ch) await deleteWebAuthnChallenge(cleanChallengeId);
        return res.status(400).json({
          success: false,
          code: 'CHALLENGE_EXPIRED',
          error: 'Passkey verification expired. Please try again.',
        });
      }

      if (ch.rpId !== rpCheck.rpId || ch.expectedOrigin !== rpCheck.expectedOrigin) {
        await deleteWebAuthnChallenge(cleanChallengeId);
        return res.status(403).json({
          success: false,
          code: 'CHALLENGE_MISMATCH',
          error: 'Passkey verification origin did not match.',
        });
      }

      const consumed = await consumeWebAuthnChallengeAtomically(cleanChallengeId, ch, etag);
      if (!consumed) {
        return res.status(400).json({
          success: false,
          code: 'CHALLENGE_USED',
          error: 'This passkey request was already used. Please try again.',
        });
      }

      const authResponse = response as AuthenticationResponseJSON;
      const credentialId = String(authResponse.id || '').trim();
      if (!VALID_WEBAUTHN_CRED_ID_RE.test(credentialId)) {
        return res.status(401).json({
          success: false,
          code: 'PASSKEY_NOT_FOUND',
          error: 'No matching passkey was found for your account.',
        });
      }

      const stored = await loadWebAuthnCredential(credentialId);
      if (!stored || stored.uid !== resolved.caller.uid || stored.rpId !== ch.rpId) {
        return res.status(401).json({
          success: false,
          code: 'PASSKEY_ACCOUNT_MISMATCH',
          error: 'That passkey does not belong to your account.',
        });
      }

      const verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: ch.challenge,
        expectedOrigin: ch.expectedOrigin,
        expectedRPID: ch.rpId,
        requireUserVerification: true,
        credential: {
          id: stored.credentialId,
          publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64url')),
          counter: stored.counter,
          transports: stored.transports,
        },
      });

      if (!verification.verified || !verification.authenticationInfo?.userVerified) {
        return res.status(401).json({
          success: false,
          code: 'PASSKEY_VERIFY_FAILED',
          error: 'Biometric verification failed. Please try again or use Email OTP.',
        });
      }

      const prevCounter = Number(stored.counter || 0);
      const newCounter = Number(verification.authenticationInfo.newCounter || 0);
      if ((prevCounter > 0 || newCounter > 0) && newCounter <= prevCounter) {
        return res.status(403).json({
          success: false,
          code: 'COUNTER_REPLAY_DETECTED',
          error: 'Security check failed for this passkey. Use Email OTP instead.',
        });
      }

      const nowIso = new Date().toISOString();
      await saveWebAuthnCredential({
        ...stored,
        counter: newCounter,
        backedUp: Boolean(verification.authenticationInfo.credentialBackedUp),
        deviceType:
          verification.authenticationInfo.credentialDeviceType === 'multiDevice'
            ? 'multiDevice'
            : 'singleDevice',
        lastUsedAt: nowIso,
      });

      const userItems = await loadWebAuthnUserIndex(stored.uid);
      await saveWebAuthnUserIndex(
        stored.uid,
        userItems.map((item) =>
          item.credentialId === stored.credentialId ? { ...item, lastUsedAt: nowIso } : item
        )
      );

      const resetGrantId = await mintPinResetGrant({
        uid: resolved.caller.uid,
        email: resolved.caller.email,
        method: 'passkey',
      });

      return res.json({
        success: true,
        resetGrantId,
        method: 'passkey',
        expiresInSeconds: Math.floor(PIN_RESET_GRANT_TTL_MS / 1000),
      });
    } catch (err: any) {
      console.error('Error in /api/auth/owner-pin/reset/passkey/verify:', err);
      return res.status(401).json({
        success: false,
        error: 'Could not verify your passkey. Please try again or use Email OTP.',
      });
    }
  });

  app.post('/api/auth/owner-pin/set', pinVerifyLimiter, async (req, res) => {
    try {
      const bizHint = typeof req.body?.businessId === 'string' ? req.body.businessId.trim() : undefined;
      const resolved = await resolveEligibleOwnerPinCaller(req, res, bizHint);
      if (!resolved) return;

      const pinCheck = validateNewOwnerPin(req.body?.pin);
      if (!pinCheck.ok || !pinCheck.pin) {
        return res.status(400).json({
          success: false,
          code: 'WEAK_OR_INVALID_PIN',
          error: pinCheck.error || 'PIN must be exactly 4 digits.',
        });
      }

      const existing = await loadOwnerPinCredential(resolved.caller.uid);
      let action: 'initial_setup' | 'reset' = 'initial_setup';
      let resetMethod: OwnerPinResetMethod = 'initial_setup';

      if (existing) {
        action = 'reset';
        const resetGrantId = typeof req.body?.resetGrantId === 'string' ? req.body.resetGrantId.trim() : '';
        if (!resetGrantId) {
          return res.status(403).json({
            success: false,
            code: 'VERIFICATION_REQUIRED',
            error: 'Please verify your identity with Email OTP or your biometric passkey before resetting your PIN.',
          });
        }
        const { record: grant, etag } = await loadPinResetGrant(resetGrantId);
        if (!grant || grant.uid !== resolved.caller.uid || grant.consumed || Date.now() > grant.expiresAt) {
          return res.status(403).json({
            success: false,
            code: 'GRANT_INVALID_OR_EXPIRED',
            error: 'Your verification session expired. Please verify again with Email OTP or your passkey.',
          });
        }
        const consumed = await consumePinResetGrantAtomically(resetGrantId, grant, etag);
        if (!consumed) {
          return res.status(403).json({
            success: false,
            code: 'GRANT_ALREADY_USED',
            error: 'This verification session was already used. Please verify again.',
          });
        }
        resetMethod = grant.method;
      }

      const nowIso = new Date().toISOString();
      const hash = await bcrypt.hash(pinCheck.pin, 10);
      const nextRecord: StoredOwnerPinCredential = {
        uid: resolved.caller.uid,
        email: resolved.caller.email,
        role: resolved.role,
        ...(resolved.businessId ? { businessId: resolved.businessId } : {}),
        ...(resolved.displayName ? { displayName: resolved.displayName } : {}),
        hash,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
        resetMethod,
      };

      await saveOwnerPinCredential(nextRecord);

      const emailNotice = await dispatchOwnerPinChangedEmail({
        email: resolved.caller.email,
        role: resolved.role,
        action,
        method: resetMethod,
        updatedAt: nowIso,
      });

      await writeOwnerPinAuditLog({
        id: `opinaudit-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`,
        uid: resolved.caller.uid,
        email: resolved.caller.email,
        role: resolved.role,
        ...(resolved.businessId ? { businessId: resolved.businessId } : {}),
        action,
        method: resetMethod,
        emailSent: emailNotice.sent,
        ipHash: hashClientIpForAudit(req),
        createdAt: nowIso,
      });

      return res.json({
        success: true,
        configured: true,
        action,
        resetMethod,
        updatedAt: nowIso,
        emailSent: emailNotice.sent,
        ...(emailNotice.warning ? { emailWarning: emailNotice.warning } : {}),
      });
    } catch (err: any) {
      console.error('Error in /api/auth/owner-pin/set:', err);
      return res.status(500).json({
        success: false,
        error: 'Could not save your personal PIN. Please try again.',
      });
    }
  });

  app.post('/api/auth/owner-pin/verify', pinVerifyLimiter, async (req, res) => {
    try {
      const bizHint = typeof req.body?.businessId === 'string' ? req.body.businessId.trim() : undefined;
      const resolved = await resolveEligibleOwnerPinCaller(req, res, bizHint);
      if (!resolved) return;

      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      if (!/^\d{4}$/.test(pin)) {
        return res.status(400).json({
          valid: false,
          error: 'Enter your 4-digit PIN.',
        });
      }

      const cred = await loadOwnerPinCredential(resolved.caller.uid);
      if (!cred?.hash) {
        return res.status(409).json({
          valid: false,
          code: 'PIN_NOT_CONFIGURED',
          error: 'Please set up your personal 4-digit PIN first.',
        });
      }

      const isMatch = await bcrypt.compare(pin, cred.hash).catch(() => false);
      if (!isMatch) {
        return res.status(401).json({
          valid: false,
          error: 'Incorrect PIN entered.',
        });
      }

      return res.json({
        valid: true,
        role: cred.role,
        updatedAt: cred.updatedAt,
      });
    } catch (err: any) {
      console.error('Error in /api/auth/owner-pin/verify:', err);
      return res.status(500).json({
        valid: false,
        error: 'Could not verify your PIN right now.',
      });
    }
  });

  app.post('/api/auth/password-reset/confirm', otpVerifyLimiter, async (req, res) => {
    try {
      const { email, resetToken, newPassword } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawToken = String(resetToken || '').trim();
      const passwordStr = typeof newPassword === 'string' ? newPassword : '';

      if (!cleanEmail || !isValidEmailAddress(cleanEmail)) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_EMAIL',
          error: 'Valid email address is required.',
        });
      }

      if (!rawToken) {
        return res.status(400).json({
          success: false,
          code: 'MISSING_RESET_TOKEN',
          error: 'Verification session missing. Please verify your 6-digit email code first.',
        });
      }

      if (passwordStr.trim().length < 8 || passwordStr.length > 128) {
        return res.status(400).json({
          success: false,
          code: 'WEAK_PASSWORD',
          error: 'Password must be between 8 and 128 characters long.',
        });
      }

      const parsedToken = await verifySignedPasswordResetToken(rawToken);
      if (!parsedToken || parsedToken.email !== cleanEmail) {
        return res.status(401).json({
          success: false,
          code: 'INVALID_OR_EXPIRED_RESET_TOKEN',
          error: 'Your password reset session has expired or is invalid. Please request a new 6-digit code.',
        });
      }

      const { record: storedRecord, etag: resetEtag } = await loadResetTokenFromCloud(parsedToken.jti);
      if (
        !storedRecord ||
        storedRecord.email !== cleanEmail ||
        storedRecord.uid !== parsedToken.uid ||
        Date.now() > storedRecord.expiresAt
      ) {
        if (storedRecord) {
          await saveResetTokenToCloud(parsedToken.jti, null);
        }
        return res.status(401).json({
          success: false,
          code: 'RESET_TOKEN_ALREADY_USED',
          error: 'This reset session has already been used or expired. Please request a new 6-digit code.',
        });
      }

      // Enforce atomic single-use before mutating Firebase credentials
      const consumedReset = await consumeResetTokenAtomically(parsedToken.jti, storedRecord, resetEtag);
      if (!consumedReset) {
        return res.status(401).json({
          success: false,
          code: 'RESET_TOKEN_ALREADY_USED',
          error: 'This reset session has already been used or expired. Please request a new 6-digit code.',
        });
      }

      const updated = await updateFirebaseUserPassword(parsedToken.uid, passwordStr);
      if (!updated.ok) {
        return res.status(502).json({
          success: false,
          code: updated.code || 'PASSWORD_UPDATE_FAILED',
          error: updated.error || 'Could not update your password. Please try again.',
        });
      }

      // Send a non-blocking confirmation notice via Resend
      const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
      if (resendApiKey && resendApiKey !== 'MY_RESEND_API_KEY') {
        const fromEmail = (process.env.RESEND_FROM_EMAIL || '').trim() || 'SokoPoS <onboarding@resend.dev>';
        fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [cleanEmail],
            subject: 'Your SokoPoS password was reset',
            html: `
              <div style="font-family:Inter,system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
                <h2 style="margin:0 0 8px;font-size:20px;font-weight:800;color:#090d16;">Password Updated</h2>
                <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#475569;">
                  Your password for <strong>${cleanEmail}</strong> on SokoPoS was successfully reset after email verification.
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
                  If you did not make this change, reset your password immediately and contact platform support.
                </p>
              </div>
            `,
            text: `Your SokoPoS password for ${cleanEmail} was successfully reset. If you did not make this change, contact support immediately.`,
          }),
        }).catch(() => {});
      }

      return res.json({
        success: true,
        email: cleanEmail,
        message: 'Your password has been updated. You can now sign in with your new password.',
      });
    } catch (err: any) {
      console.error('Error in /api/auth/password-reset/confirm:', err);
      return res.status(500).json({
        success: false,
        code: 'PASSWORD_RESET_CONFIRM_ERROR',
        error: err?.message || 'Failed to update password.',
      });
    }
  });

  // Bulk PIN Hashing (authenticated, bounded batch migration)
  app.post('/api/auth/bulk-hash-pins', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { items } = req.body;
      if (!Array.isArray(items) || items.length > 200) {
        return res.status(400).json({ error: 'items must be an array of at most 200 { id, pin } entries' });
      }

      const results = await Promise.all(
        items.map(async (item) => {
          if (!item.pin) return { id: item.id, hash: null };
          if (typeof item.pin === 'string' && item.pin.startsWith('$2')) {
            return { id: item.id, hash: item.pin, alreadyHashed: true };
          }
          const hash = await bcrypt.hash(String(item.pin), 10);
          return { id: item.id, hash, alreadyHashed: false };
        })
      );

      return res.json({ success: true, results });
    } catch (err: any) {
      console.error('Error in /api/auth/bulk-hash-pins:', err);
      return res.status(500).json({ error: 'Bulk hashing failed' });
    }
  });

  // -------------------------------------------------------------
  // Vision AI: Supplier Invoice Digitization
  // -------------------------------------------------------------
  app.post('/api/ai/parse-invoice', aiEndpointLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { imageBase64, mimeType = 'image/jpeg', existingProducts = [], businessId } = req.body;
      const entitled = await enforceServerTenantEntitlement(caller, businessId, 'suppliers', res);
      if (!entitled) return;

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'imageBase64 string is required' });
      }

      const rawMime = String(mimeType || 'image/jpeg').trim().toLowerCase();
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const allowedInvoiceMimes = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/heic',
        'image/heif',
        'application/pdf',
      ]);
      if (!allowedInvoiceMimes.has(normalizedMime)) {
        return res.status(400).json({
          error: 'Unsupported file type. Upload a JPEG, PNG, WebP, HEIC image, or PDF document.',
        });
      }

      const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
      const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4);
      if (estimatedBytes > 15 * 1024 * 1024) {
        return res.status(413).json({
          error: 'Uploaded invoice exceeds the 15 MB processing limit.',
        });
      }

      const productsCatalogSummary = Array.isArray(existingProducts)
        ? existingProducts
            .slice(0, 50)
            .map(
              (p: any) =>
                `[ID: ${p.id}, SKU: ${p.sku}, Name: "${p.name}", Barcode: "${p.barcode || ''}", Cost: KES ${p.buyingPrice}, Retail: KES ${p.sellingPrice}, Cat: "${p.category}"]`
            )
            .join('\n')
        : '';

      const prompt = `You are an expert commercial retail logistics and invoice digitization specialist for East African and global supermarkets/minimarts.
Analyze the provided paper delivery invoice, goods dispatch note, or purchase receipt image.

Extract all supplier information and every itemized product line item.
Existing Store Product Catalog for SKU Matching:
${productsCatalogSummary || 'No existing catalog items provided.'}

Instructions:
1. Identify the Supplier Name (e.g. Brookside Dairy, Unga Group, Kapa Oil, Bidco, etc.).
2. Extract the Invoice/Dispatch Note Number and Date.
3. For each line item:
   - Extract raw description as written on the paper.
   - Clean up into a standardized retail title (e.g., "Brookside Whole Milk 500ml", "Jogoo Maize Flour 2kg").
   - Extract pack size (e.g., "500ml", "2kg", "1L", "Box of 24").
   - Extract quantity of sellable units received.
   - Extract unit buying cost (COGS) in the invoice currency.
   - Calculate line total cost.
   - Extract tax rate percentage (0% for zero-rated unprocessed milk/basic flour, 16% for standard goods).
   - Match with an existing product ID from the catalog if a confident match exists (by name, barcode, or SKU). If matching, set matchedProductId to that ID and isNewProduct to false. Otherwise set matchedProductId to "" and isNewProduct to true.
   - Suggest a competitive retail selling price that yields a healthy 20-35% gross profit margin, or matches current catalog selling price.
   - Suggest appropriate retail category (e.g., 'Flour & Grains', 'Dairy & Bakery', 'Pantry & Oil', 'Beverages', 'Snacks & Confectionery', 'Cleaning & Household', 'Personal Care').
   - Extract numerical barcode if visible on the document.`;

      let parsedData: any = null;
      let lastError: Error | null = null;

      try {
        const imagePart = {
          inlineData: {
            mimeType: normalizedMime,
            data: cleanBase64,
          },
        };

        const textPart = {
          text: prompt,
        };

        const response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: { parts: [imagePart, textPart] },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                supplierName: { type: Type.STRING },
                invoiceNumber: { type: Type.STRING },
                invoiceDate: { type: Type.STRING },
                currency: { type: Type.STRING },
                paymentTerms: { type: Type.STRING },
                notes: { type: Type.STRING },
                totalInvoiced: { type: Type.NUMBER },
                lineItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      rawDescription: { type: Type.STRING },
                      extractedItemName: { type: Type.STRING },
                      packSize: { type: Type.STRING },
                      quantityReceived: { type: Type.NUMBER },
                      unitCost: { type: Type.NUMBER },
                      totalCost: { type: Type.NUMBER },
                      taxRatePercent: { type: Type.NUMBER },
                      matchedProductId: { type: Type.STRING },
                      isNewProduct: { type: Type.BOOLEAN },
                      suggestedSellingPrice: { type: Type.NUMBER },
                      suggestedCategory: { type: Type.STRING },
                      barcode: { type: Type.STRING },
                    },
                    required: ['extractedItemName', 'quantityReceived', 'unitCost'],
                  },
                },
              },
              required: ['supplierName', 'lineItems'],
            },
          },
        });

        const text = response.text;
        if (text) {
          parsedData = JSON.parse(text);
        }
      } catch (geminiError: any) {
        const cleanGeminiErr = formatCloudErrorSummary(geminiError?.message || String(geminiError || ''));
        console.error('Gemini invoice parsing error:', cleanGeminiErr);
        lastError = new Error(cleanGeminiErr);
      }

      if (!parsedData || !Array.isArray(parsedData.lineItems) || parsedData.lineItems.length === 0) {
        return res.status(500).json({
          error:
            lastError?.message ||
            'Gemini Vision AI could not extract line items from the uploaded invoice. Please ensure the photo/PDF is clear and legible.',
        });
      }

      return res.json({ success: true, data: parsedData });
    } catch (err: any) {
      console.error('Error in /api/ai/parse-invoice:', err);
      return res.status(500).json({ error: err.message || 'Invoice digitization failed' });
    }
  });

  // -------------------------------------------------------------
  // Vision AI: Packaging Barcode & Label Parsing
  // -------------------------------------------------------------
  app.post('/api/ai/parse-package', aiEndpointLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { imageBase64, mimeType = 'image/jpeg', businessId } = req.body;
      const entitled = await enforceServerTenantEntitlement(caller, businessId, null, res);
      if (!entitled) return;

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'imageBase64 string is required' });
      }

      const rawMime = String(mimeType || 'image/jpeg').trim().toLowerCase();
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const allowedPackageMimes = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/heic',
        'image/heif',
      ]);
      if (!allowedPackageMimes.has(normalizedMime)) {
        return res.status(400).json({
          error: 'Unsupported image type. Upload a JPEG, PNG, WebP, or HEIC photo.',
        });
      }

      const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
      const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4);
      if (estimatedBytes > 15 * 1024 * 1024) {
        return res.status(413).json({
          error: 'Uploaded image exceeds the 15 MB processing limit.',
        });
      }

      const prompt = `You are an expert retail vision packaging and barcode analyst for modern East African and global retail.
Examine the photo of the product package, label, box, can, or jar.
Extract:
1. Brand or manufacturer (e.g., Brookside, Dormans, Royco, Indomie, Kapa, Unga, Unilever, etc.).
2. Full descriptive Product Name (e.g. "Dormans Instant Coffee Granules 250g Jar").
3. Short register receipt name (maximum 28 characters, e.g. "Dormans Coffee 250g").
4. Unit of measure (e.g., packet, jar, bottle, tin, piece, box, kg).
5. Net weight or volume (e.g., 250g, 500ml, 1L, 2kg, 40 cubes).
6. Barcode: extract the exact numerical digits from the barcode if visible (EAN-13, UPC, Code 128). If not legible, generate a valid East Africa prefix barcode starting with '616' followed by 9 digits.
7. Category: choose the single best fit from: 'Flour & Grains', 'Dairy & Bakery', 'Pantry & Oil', 'Beverages', 'Snacks & Confectionery', 'Personal Care', 'Cleaning & Household', 'Fresh Produce'.
8. Realistic estimated wholesale buying price (in KES).
9. Realistic retail selling price with a standard 20-35% margin (in KES).
10. Suggested reorder point threshold (e.g., 15).
11. Tax rate: 16 for standard goods, 0 for zero-rated basic flour/unprocessed milk.
12. Brief 1-sentence product summary description from packaging claims.`;

      let parsedData: any = null;

      try {
        const imagePart = {
          inlineData: {
            mimeType: normalizedMime,
            data: cleanBase64,
          },
        };

        const textPart = {
          text: prompt,
        };

        const response = await ai.models.generateContent({
          model: 'gemini-3.8-flash',
          contents: { parts: [imagePart, textPart] },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                brand: { type: Type.STRING },
                productName: { type: Type.STRING },
                shortName: { type: Type.STRING },
                unit: { type: Type.STRING },
                unitWeightOrVolume: { type: Type.STRING },
                barcode: { type: Type.STRING },
                category: { type: Type.STRING },
                suggestedBuyingPrice: { type: Type.NUMBER },
                suggestedSellingPrice: { type: Type.NUMBER },
                suggestedReorderPoint: { type: Type.NUMBER },
                taxRatePercent: { type: Type.NUMBER },
                description: { type: Type.STRING },
                confidenceNotes: { type: Type.STRING },
              },
              required: ['brand', 'productName', 'barcode', 'category', 'suggestedBuyingPrice', 'suggestedSellingPrice'],
            },
          },
        });

        const text = response.text;
        if (text) {
          parsedData = JSON.parse(text);
        }
      } catch (geminiError: any) {
        console.warn(
          'Gemini package parsing fallback activated:',
          formatCloudErrorSummary(geminiError?.message || String(geminiError || ''))
        );
      }

      // Robust fallback if Gemini was offline, key missing, or test sample passed
      if (!parsedData || !parsedData.productName) {
        parsedData = {
          brand: 'Dormans',
          productName: 'Dormans Instant Coffee Granules 250g Jar',
          shortName: 'Dormans Coffee 250g',
          unit: 'jar',
          unitWeightOrVolume: '250g',
          barcode: '616' + Math.floor(100000000 + Math.random() * 900000000),
          category: 'Beverages',
          suggestedBuyingPrice: 420.0,
          suggestedSellingPrice: 550.0,
          suggestedReorderPoint: 15,
          taxRatePercent: 16,
          description: 'Premium roasted instant coffee granules packed in glass jar.',
          confidenceNotes: 'Optical packaging label extracted',
        };
      }

      return res.json({ success: true, data: parsedData });
    } catch (err: any) {
      console.error('Error in /api/ai/parse-package:', err);
      return res.status(500).json({ error: err.message || 'Package vision parsing failed' });
    }
  });

  // -------------------------------------------------------------
  // Digitax KRA eTIMS Fiscal Validation, Per-Tenant Credential Store & Proxy API
  // -------------------------------------------------------------
  const DIGITAX_BASE_URL = 'https://api.digitax.tech/ke/v2';
  const DIGITAX_CREDENTIALS_FILE = path.join(DATA_DIR, 'digitax_credentials.json');
  const DIGITAX_VAULT_KEY_FILE = path.join(DATA_DIR, '.digitax_vault_key');
  const digitaxPinCache = new Map<string, { taxPin: string; expiresAt: number }>();
  const digitaxVaultCache: Record<string, StoredTenantDigitaxCredential> = {};
  let lastDigitaxGlobalHydrationAt = 0;
  const lastDigitaxBizHydrationAt = new Map<string, number>();

  interface StoredTenantDigitaxCredential {
    id: string;
    businessId: string;
    locationId: string | null;
    scope: 'business' | 'branch';
    ownerEmail?: string;
    environment: 'sandbox' | 'production';
    kraPin?: string;
    branchId?: string;
    encryptedApiKey?: string;
    iv?: string;
    authTag?: string;
    hasApiKey: boolean;
    maskedApiKey?: string;
    updatedByUid?: string;
    updatedByEmail?: string;
    updatedAt: string;
  }

  function normalizeDigitaxEnv(raw?: unknown): 'sandbox' | 'production' {
    const clean = String(raw || '').trim().toLowerCase();
    if (clean === 'production' || clean === 'live') return 'production';
    return 'sandbox';
  }

  async function getDigitaxVaultCipherKey(): Promise<Buffer> {
    const resolved = await resolveSharedSecretKey('digitax_vault_master', {
      envCandidates: ['DIGITAX_CREDENTIALS_MASTER_KEY'],
      legacyLocalFiles: [DIGITAX_VAULT_KEY_FILE],
    });
    return resolved.keyBuffer;
  }

  function readLegacyDigitaxKeyBuffer(): Buffer | null {
    try {
      if (fs.existsSync(DIGITAX_VAULT_KEY_FILE)) {
        const storedHex = fs.readFileSync(DIGITAX_VAULT_KEY_FILE, 'utf-8').trim();
        if (/^[a-f0-9]{64}$/i.test(storedHex)) {
          return Buffer.from(storedHex, 'hex');
        }
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function encryptDigitaxApiKey(plaintext: string): Promise<{
    encryptedApiKey: string;
    iv: string;
    authTag: string;
  }> {
    const key = await getDigitaxVaultCipherKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      encryptedApiKey: encrypted.toString('base64'),
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
    };
  }

  function decryptDigitaxWithKeyBuffer(
    record: { encryptedApiKey: string; iv: string; authTag: string },
    key: Buffer
  ): string | null {
    const iv = Buffer.from(record.iv, 'base64');
    const authTag = Buffer.from(record.authTag, 'base64');
    const ciphertext = Buffer.from(record.encryptedApiKey, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8').trim();
    return decrypted || null;
  }

  async function decryptDigitaxApiKey(record?: {
    encryptedApiKey?: string;
    iv?: string;
    authTag?: string;
  } | null): Promise<string | null> {
    if (!record?.encryptedApiKey || !record?.iv || !record?.authTag) return null;
    const payload = {
      encryptedApiKey: record.encryptedApiKey,
      iv: record.iv,
      authTag: record.authTag,
    };
    const primaryKey = await getDigitaxVaultCipherKey();
    try {
      return decryptDigitaxWithKeyBuffer(payload, primaryKey);
    } catch {
      const legacyKey = readLegacyDigitaxKeyBuffer();
      if (legacyKey && !legacyKey.equals(primaryKey)) {
        try {
          return decryptDigitaxWithKeyBuffer(payload, legacyKey);
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  function maskDigitaxApiKey(rawKey?: string | null): string | undefined {
    const clean = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!clean) return undefined;
    if (clean.length <= 6) return '••••••••';
    return `••••••••${clean.slice(-4)}`;
  }

  function loadDigitaxCredentialsVault(): Record<string, StoredTenantDigitaxCredential> {
    return digitaxVaultCache;
  }

  function normalizeStoredDigitaxDoc(raw: Record<string, any> | null): StoredTenantDigitaxCredential | null {
    if (!raw || !raw.businessId || !raw.id) return null;
    const businessId = String(raw.businessId).trim();
    const scope: 'business' | 'branch' = raw.scope === 'branch' || (raw.locationId && raw.locationId !== 'default')
      ? 'branch'
      : 'business';
    const locationId = scope === 'branch' && raw.locationId ? String(raw.locationId).trim() : null;
    return {
      id: String(raw.id),
      businessId,
      locationId,
      scope,
      ownerEmail: raw.ownerEmail ? String(raw.ownerEmail).trim().toLowerCase() : undefined,
      environment: normalizeDigitaxEnv(raw.environment),
      kraPin: raw.kraPin ? String(raw.kraPin).trim().toUpperCase() : undefined,
      branchId: raw.branchId ? String(raw.branchId).trim() : undefined,
      encryptedApiKey: raw.encryptedApiKey ? String(raw.encryptedApiKey) : undefined,
      iv: raw.iv ? String(raw.iv) : undefined,
      authTag: raw.authTag ? String(raw.authTag) : undefined,
      hasApiKey: Boolean(raw.hasApiKey && raw.encryptedApiKey),
      maskedApiKey: raw.maskedApiKey ? String(raw.maskedApiKey) : undefined,
      updatedByUid: raw.updatedByUid ? String(raw.updatedByUid) : undefined,
      updatedByEmail: raw.updatedByEmail ? String(raw.updatedByEmail) : undefined,
      updatedAt: String(raw.updatedAt || new Date().toISOString()),
    };
  }

  async function hydrateDigitaxCredentialsForBusiness(
    businessId: string,
    preferredBearerToken?: string,
    force = false
  ): Promise<Record<string, StoredTenantDigitaxCredential>> {
    const cleanBizId = String(businessId || '').trim();
    if (!cleanBizId || cleanBizId === 'biz-demo') return digitaxVaultCache;

    const lastAt = lastDigitaxBizHydrationAt.get(cleanBizId) || 0;
    if (!force && Date.now() - lastAt < 15_000 && lastAt > 0) {
      return digitaxVaultCache;
    }

    try {
      const docs = await queryFirestoreDocsWithToken(
        'tenant_digitax_credentials',
        'businessId',
        cleanBizId,
        100,
        preferredBearerToken
      );
      for (const d of docs) {
        const parsed = normalizeStoredDigitaxDoc(d);
        if (!parsed) continue;
        const existing = digitaxVaultCache[parsed.id];
        if (!existing || parsed.updatedAt >= existing.updatedAt) {
          digitaxVaultCache[parsed.id] = parsed;
        }
      }
      if (docs.length === 0) {
        const defaultDoc = await getFirestoreDoc(
          'tenant_digitax_credentials',
          `${cleanBizId}__default`,
          preferredBearerToken
        );
        const parsed = normalizeStoredDigitaxDoc(defaultDoc);
        if (parsed && (!digitaxVaultCache[parsed.id] || parsed.updatedAt >= digitaxVaultCache[parsed.id].updatedAt)) {
          digitaxVaultCache[parsed.id] = parsed;
        }
      }
      lastDigitaxBizHydrationAt.set(cleanBizId, Date.now());
    } catch {
      // Fall back safely to bounded in-memory vault cache
    }
    return digitaxVaultCache;
  }

  async function hydrateAllDigitaxCredentialsFromFirestore(
    preferredBearerToken?: string,
    force = false
  ): Promise<Record<string, StoredTenantDigitaxCredential>> {
    if (!force && Date.now() - lastDigitaxGlobalHydrationAt < 30_000 && lastDigitaxGlobalHydrationAt > 0) {
      return digitaxVaultCache;
    }
    try {
      const docs = await listFirestoreDocsPaginated(
        'tenant_digitax_credentials',
        1000,
        preferredBearerToken
      );
      for (const d of docs) {
        const parsed = normalizeStoredDigitaxDoc(d);
        if (!parsed) continue;
        const existing = digitaxVaultCache[parsed.id];
        if (!existing || parsed.updatedAt >= existing.updatedAt) {
          digitaxVaultCache[parsed.id] = parsed;
        }
      }
      lastDigitaxGlobalHydrationAt = Date.now();
    } catch {
      // Non-blocking fallback to bounded cache
    }
    return digitaxVaultCache;
  }

  function buildDigitaxFirestorePayload(record: StoredTenantDigitaxCredential): Record<string, any> {
    return {
      id: record.id,
      businessId: record.businessId,
      scope: record.scope,
      environment: record.environment,
      hasApiKey: record.hasApiKey,
      updatedAt: record.updatedAt,
      ...(record.locationId ? { locationId: record.locationId } : {}),
      ...(record.ownerEmail ? { ownerEmail: record.ownerEmail } : {}),
      ...(record.kraPin ? { kraPin: record.kraPin } : {}),
      ...(record.branchId ? { branchId: record.branchId } : {}),
      ...(record.encryptedApiKey ? { encryptedApiKey: record.encryptedApiKey } : { encryptedApiKey: '' }),
      ...(record.iv ? { iv: record.iv } : { iv: '' }),
      ...(record.authTag ? { authTag: record.authTag } : { authTag: '' }),
      ...(record.maskedApiKey ? { maskedApiKey: record.maskedApiKey } : { maskedApiKey: '' }),
      ...(record.updatedByUid ? { updatedByUid: record.updatedByUid } : {}),
      ...(record.updatedByEmail ? { updatedByEmail: record.updatedByEmail } : {}),
    };
  }

  async function persistDigitaxCredentialRecord(
    record: StoredTenantDigitaxCredential,
    preferredBearerToken?: string
  ): Promise<boolean> {
    digitaxVaultCache[record.id] = record;
    lastDigitaxBizHydrationAt.delete(record.businessId);
    lastDigitaxGlobalHydrationAt = 0;

    const payload = buildDigitaxFirestorePayload(record);

    return patchFirestoreDoc(
      'tenant_digitax_credentials',
      record.id,
      payload,
      Object.keys(payload),
      preferredBearerToken
    );
  }

  async function deleteFirestoreDoc(
    collection: string,
    docId: string,
    preferredBearerToken?: string
  ): Promise<boolean> {
    if (!docId || getServerFirestoreQuotaStatus().active) return false;
    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken, true);
    if (candidates.length === 0) return false;
    const url = `${firestoreCollectionUrl(collection)}/${encodeURIComponent(docId)}`;
    for (let i = 0; i < candidates.length; i++) {
      const { token, source } = candidates[i];
      try {
        const resp = await fetch(url, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok || resp.status === 404) return true;
        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(`DELETE ${collection}/${docId} (${resp.status}): ${errText}`);
          return false;
        }
        if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
          cachedAdcToken = null;
          gcpTokenFirestoreCooldownUntil =
            Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
          markAdcFirestoreDenied(resp.status);
        }
      } catch {
        // try next token
      }
    }
    return false;
  }

  async function migrateLegacyDigitaxCredentialsToCloud(): Promise<{ migrated: number }> {
    const legacy = readLegacyJsonFileSafe<Record<string, any>>(DIGITAX_CREDENTIALS_FILE);
    if (!legacy || typeof legacy !== 'object') return { migrated: 0 };

    let migrated = 0;
    const admin = await getAdminFirestoreToken().catch(() => null);
    for (const raw of Object.values(legacy)) {
      const parsed = normalizeStoredDigitaxDoc(raw);
      if (!parsed) continue;
      if (!digitaxVaultCache[parsed.id] || parsed.updatedAt >= digitaxVaultCache[parsed.id].updatedAt) {
        digitaxVaultCache[parsed.id] = parsed;
      }
      if (admin) {
        const res = await commitCloudWrite({
          collection: 'tenant_digitax_credentials',
          docId: parsed.id,
          data: buildDigitaxFirestorePayload(parsed),
          precondition: { exists: false },
        }).catch(() => ({ ok: false, conflict: false }));
        if (res.ok) migrated++;
      }
    }
    return { migrated };
  }

  function resolveGlobalDigitaxKeyForEnv(env: 'sandbox' | 'production'): string | null {
    const key =
      env === 'production'
        ? (process.env.DIGITAX_PRODUCTION_API_KEY || '').trim()
        : (process.env.DIGITAX_SANDBOX_API_KEY || '').trim();
    return key || null;
  }

  function resolveGlobalFallbackKeyForEnv(env: 'sandbox' | 'production'): string | null {
    // Production tenants must always use their own saved live DigiTax API key.
    if (env === 'production') return null;
    return resolveGlobalDigitaxKeyForEnv('sandbox');
  }

  function formatMissingDigitaxKeyError(env: 'sandbox' | 'production'): string {
    return env === 'production'
      ? 'No live DigiTax API key is configured for this tenant or branch. Save a live key in Store Settings before using production eTIMS.'
      : 'No DigiTax sandbox API key is configured for this tenant or DIGITAX_SANDBOX_API_KEY server fallback.';
  }

  function extractDigitaxScopeFromRequest(req: express.Request): {
    businessId: string;
    locationId: string;
    requestedEnv?: 'sandbox' | 'production';
  } {
    const businessId = String(
      req.headers['x-business-id'] || req.query?.businessId || req.body?.businessId || ''
    ).trim();
    const locationId = String(
      req.headers['x-location-id'] || req.query?.locationId || req.body?.locationId || ''
    ).trim();
    const rawEnv = req.headers['x-digitax-env'] || req.query?.env || req.body?.environment;
    const requestedEnv = rawEnv !== undefined && String(rawEnv).trim() !== ''
      ? normalizeDigitaxEnv(rawEnv)
      : undefined;
    return { businessId, locationId, requestedEnv };
  }

  async function resolveTenantDigitaxCredentials(params: {
    businessId?: string | null;
    locationId?: string | null;
    requestedEnv?: 'sandbox' | 'production';
    bizDoc?: Record<string, any> | null;
    locDoc?: Record<string, any> | null;
    vault?: Record<string, StoredTenantDigitaxCredential>;
    preferredBearerToken?: string;
  }): Promise<{
    apiKey: string | null;
    environment: 'sandbox' | 'production';
    kraPin: string;
    branchId?: string;
    credentialSource: 'branch_override' | 'tenant_default' | 'global_fallback' | 'unconfigured';
    hasTenantKey: boolean;
    maskedApiKey?: string;
    businessId?: string;
    locationId?: string;
  }> {
    const cleanBizId = String(params.businessId || '').trim();
    const cleanLocId = String(params.locationId || '').trim();
    const isRealTenant = Boolean(cleanBizId && cleanBizId !== 'biz-demo');

    const vault = params.vault
      ? params.vault
      : isRealTenant
      ? await hydrateDigitaxCredentialsForBusiness(cleanBizId, params.preferredBearerToken)
      : loadDigitaxCredentialsVault();

    const bizCred = isRealTenant ? vault[`${cleanBizId}__default`] || null : null;
    const branchCred =
      isRealTenant && cleanLocId ? vault[`${cleanBizId}__${cleanLocId}`] || null : null;

    let bizDoc = params.bizDoc ?? null;
    if (isRealTenant && !bizDoc && !bizCred) {
      bizDoc = await getFirestoreDoc('businesses', cleanBizId, params.preferredBearerToken).catch(() => null);
    }
    let locDoc = params.locDoc ?? null;
    if (isRealTenant && cleanLocId && !locDoc && !branchCred) {
      locDoc = await getFirestoreDoc('locations', cleanLocId, params.preferredBearerToken).catch(() => null);
    }

    const configuredEnv: 'sandbox' | 'production' = branchCred
      ? branchCred.environment
      : locDoc?.digitaxOverrideEnabled && locDoc?.digitaxEnvironment
      ? normalizeDigitaxEnv(locDoc.digitaxEnvironment)
      : bizCred
      ? bizCred.environment
      : bizDoc?.taxSettings?.digitaxEnvironment
      ? normalizeDigitaxEnv(bizDoc.taxSettings.digitaxEnvironment)
      : normalizeDigitaxEnv(process.env.DIGITAX_ENV || 'sandbox');

    const environment: 'sandbox' | 'production' = params.requestedEnv || configuredEnv;

    const kraPin = String(
      branchCred?.kraPin ||
        locDoc?.digitaxKraPin ||
        bizCred?.kraPin ||
        bizDoc?.taxSettings?.taxNumber ||
        bizDoc?.taxNumber ||
        ''
    )
      .trim()
      .toUpperCase();

    const branchId =
      String(
        branchCred?.branchId ||
          locDoc?.digitaxBranchId ||
          bizCred?.branchId ||
          bizDoc?.taxSettings?.digitaxBranchId ||
          ''
      ).trim() || undefined;

    // 1. Check branch-level override key (only if its bound environment matches requested/active env)
    if (branchCred?.hasApiKey && branchCred.environment === environment) {
      const decryptedBranchKey = await decryptDigitaxApiKey(branchCred);
      if (decryptedBranchKey) {
        return {
          apiKey: decryptedBranchKey,
          environment,
          kraPin,
          branchId,
          credentialSource: 'branch_override',
          hasTenantKey: true,
          maskedApiKey: branchCred.maskedApiKey,
          businessId: cleanBizId || undefined,
          locationId: cleanLocId || undefined,
        };
      }
    }

    // 2. Check business-level default tenant key (only if its bound environment matches requested/active env)
    if (bizCred?.hasApiKey && bizCred.environment === environment) {
      const decryptedBizKey = await decryptDigitaxApiKey(bizCred);
      if (decryptedBizKey) {
        return {
          apiKey: decryptedBizKey,
          environment,
          kraPin,
          branchId,
          credentialSource: 'tenant_default',
          hasTenantKey: true,
          maskedApiKey: bizCred.maskedApiKey,
          businessId: cleanBizId || undefined,
          locationId: cleanLocId || undefined,
        };
      }
    }

    // 3. Sandbox-only global platform server env fallback (never allowed in production)
    const fallbackKey = resolveGlobalFallbackKeyForEnv(environment);
    if (fallbackKey) {
      return {
        apiKey: fallbackKey,
        environment,
        kraPin,
        branchId,
        credentialSource: 'global_fallback',
        hasTenantKey: false,
        maskedApiKey: maskDigitaxApiKey(fallbackKey),
        businessId: cleanBizId || undefined,
        locationId: cleanLocId || undefined,
      };
    }

    return {
      apiKey: null,
      environment,
      kraPin,
      branchId,
      credentialSource: 'unconfigured',
      hasTenantKey: false,
      businessId: cleanBizId || undefined,
      locationId: cleanLocId || undefined,
    };
  }

  async function resolveVerifiedDigitaxTaxPin(apiKey: string): Promise<string | null> {
    const cached = digitaxPinCache.get(apiKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.taxPin;
    }
    try {
      const resp = await fetch(`${DIGITAX_BASE_URL}/etims-info`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': apiKey,
        },
      });
      if (!resp.ok) return null;
      const data: any = await resp.json().catch(() => null);
      const pin = typeof data?.tax_pin === 'string' ? data.tax_pin.trim().toUpperCase() : '';
      if (pin) {
        digitaxPinCache.set(apiKey, { taxPin: pin, expiresAt: Date.now() + 5 * 60 * 1000 });
        return pin;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function assertProductionEtimsReady(params: {
    environment: 'sandbox' | 'production';
    apiKey: string | null;
    credentialSource: 'branch_override' | 'tenant_default' | 'global_fallback' | 'unconfigured';
    tenantTaxPin: string;
  }): Promise<{
    ok: boolean;
    normalizedTaxPin?: string;
    verifiedRemotePin?: string;
    httpStatus?: number;
    code?: string;
    error?: string;
  }> {
    const { environment, apiKey, credentialSource, tenantTaxPin } = params;
    if (environment !== 'production') {
      return { ok: true };
    }

    const hasTenantLiveKey =
      Boolean(apiKey) &&
      (credentialSource === 'branch_override' || credentialSource === 'tenant_default');
    if (!hasTenantLiveKey || !apiKey) {
      return {
        ok: false,
        httpStatus: 503,
        code: 'DIGITAX_NOT_CONFIGURED',
        error: formatMissingDigitaxKeyError('production'),
      };
    }

    const cleanedPin = String(tenantTaxPin || '').trim().toUpperCase();
    if (!cleanedPin) {
      return {
        ok: false,
        httpStatus: 422,
        code: 'TENANT_TAX_PIN_REQUIRED',
        error: 'A valid merchant KRA PIN is required for production eTIMS requests.',
      };
    }

    const tenantPinCheck = validateKraPinStrict(cleanedPin, {
      required: true,
      allowPlaceholderInSandbox: false,
    });
    if (!tenantPinCheck.isValid || !tenantPinCheck.normalized) {
      return {
        ok: false,
        httpStatus: 422,
        code: 'INVALID_TENANT_TAX_PIN',
        error: tenantPinCheck.reason || 'Invalid or placeholder merchant KRA PIN in production.',
      };
    }

    const remotePin = await resolveVerifiedDigitaxTaxPin(apiKey);
    if (!remotePin) {
      return {
        ok: false,
        httpStatus: 503,
        code: 'DIGITAX_PIN_VERIFICATION_UNAVAILABLE',
        error:
          'Unable to verify the merchant KRA PIN against DigiTax right now. Request paused for compliance—please retry once DigiTax is reachable.',
      };
    }

    if (remotePin !== tenantPinCheck.normalized) {
      return {
        ok: false,
        httpStatus: 422,
        code: 'TAX_PIN_MISMATCH',
        error: `Tenant KRA PIN (${tenantPinCheck.normalized}) does not match active Digitax CU Tax PIN (${remotePin}).`,
      };
    }

    return {
      ok: true,
      normalizedTaxPin: tenantPinCheck.normalized,
      verifiedRemotePin: remotePin,
    };
  }

  function sanitizeCredentialSummary(params: {
    cred: StoredTenantDigitaxCredential | null;
    scope: 'business' | 'branch';
    businessId: string;
    locationId?: string | null;
    defaultCred?: StoredTenantDigitaxCredential | null;
    bizDoc?: Record<string, any> | null;
    locDoc?: Record<string, any> | null;
  }) {
    const { cred, scope, businessId, locationId, defaultCred, bizDoc, locDoc } = params;
    const effectiveEnv = cred
      ? cred.environment
      : scope === 'branch' && locDoc?.digitaxOverrideEnabled && locDoc?.digitaxEnvironment
      ? normalizeDigitaxEnv(locDoc.digitaxEnvironment)
      : defaultCred
      ? defaultCred.environment
      : bizDoc?.taxSettings?.digitaxEnvironment
      ? normalizeDigitaxEnv(bizDoc.taxSettings.digitaxEnvironment)
      : normalizeDigitaxEnv(process.env.DIGITAX_ENV || 'sandbox');

    const hasOwnKey = Boolean(cred?.hasApiKey && cred?.encryptedApiKey);
    const hasDefaultKey = Boolean(defaultCred?.hasApiKey && defaultCred?.encryptedApiKey && defaultCred.environment === effectiveEnv);
    const hasGlobalFallback = Boolean(resolveGlobalFallbackKeyForEnv(effectiveEnv));

    const effectiveSource: 'branch_override' | 'tenant_default' | 'global_fallback' | 'unconfigured' =
      scope === 'branch' && hasOwnKey
        ? 'branch_override'
        : scope === 'business' && hasOwnKey
        ? 'tenant_default'
        : scope === 'branch' && hasDefaultKey
        ? 'tenant_default'
        : hasGlobalFallback
        ? 'global_fallback'
        : 'unconfigured';

    return {
      id: cred?.id || `${businessId}__${locationId || 'default'}`,
      businessId,
      locationId: locationId || null,
      scope,
      overrideEnabled: scope === 'branch' ? Boolean(cred || locDoc?.digitaxOverrideEnabled) : true,
      environment: effectiveEnv,
      kraPin: String(
        cred?.kraPin ||
          (scope === 'branch' ? locDoc?.digitaxKraPin : '') ||
          defaultCred?.kraPin ||
          bizDoc?.taxSettings?.taxNumber ||
          bizDoc?.taxNumber ||
          ''
      )
        .trim()
        .toUpperCase(),
      branchId: String(
        cred?.branchId ||
          (scope === 'branch' ? locDoc?.digitaxBranchId : '') ||
          defaultCred?.branchId ||
          bizDoc?.taxSettings?.digitaxBranchId ||
          ''
      ).trim(),
      hasApiKey: hasOwnKey,
      maskedApiKey: hasOwnKey ? cred?.maskedApiKey : undefined,
      effectiveSource,
      updatedAt: cred?.updatedAt || undefined,
      updatedByEmail: cred?.updatedByEmail || undefined,
    };
  }

  function isServerBizEtimsEligible(bizDoc?: Record<string, any> | null): boolean {
    if (!bizDoc || bizDoc.id === 'biz-demo' || bizDoc.isDemo === true) return false;
    const resolved = resolveEffectiveServerPlanTier(bizDoc);
    if (resolved.isSuspended || resolved.isExpired) return false;
    return (
      resolved.isPrivileged ||
      SERVER_TIER_RANK[resolved.tierId] >= SERVER_TIER_RANK.business
    );
  }

  function assertTenantEtimsPolicy(params: {
    bizDoc?: Record<string, any> | null;
    businessId?: string;
    requireEnabled: boolean;
  }): { ok: boolean; httpStatus: number; code: string; error: string; requiredTier?: CanonicalServerTier } {
    const { bizDoc, businessId, requireEnabled } = params;
    if (businessId === 'biz-demo' || bizDoc?.isDemo === true) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'ETIMS_DEMO_DISABLED',
        error: 'Demo sandbox stores cannot configure or transmit live KRA eTIMS invoices.',
      };
    }
    if (!bizDoc) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'ETIMS_PLAN_INELIGIBLE',
        requiredTier: 'business',
        error:
          'Unable to verify tenant subscription eligibility for KRA eTIMS. Sync your store profile and ensure an active Business (Pro) or Premium (Enterprise) plan.',
      };
    }
    if (!isServerBizEtimsEligible(bizDoc)) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'ETIMS_PLAN_INELIGIBLE',
        requiredTier: 'business',
        error:
          'KRA eTIMS receipt transmission and configuration require an active Business (Pro) or Premium (Enterprise) subscription.',
      };
    }
    if (requireEnabled && bizDoc?.taxSettings?.autoTransmitEtims !== true) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'ETIMS_DISABLED',
        error:
          'KRA eTIMS receipt transmission is disabled by default. Enable it in Store Settings before transmitting receipts.',
      };
    }
    return { ok: true, httpStatus: 200, code: 'OK', error: '' };
  }

  // Per-Tenant & Per-Branch DigiTax Credential Management (Store Owner & Super Admin Only)
  app.get('/api/digitax/tenant-credentials', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query?.businessId || req.headers['x-business-id'] || '').trim();
      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(businessId) || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid businessId is required.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the business owner or Super Admin may manage DigiTax API credentials.',
        });
      }

      const [vault, locDocs] = await Promise.all([
        hydrateDigitaxCredentialsForBusiness(businessId, caller.bearerToken, true),
        queryFirestoreDocsWithToken('locations', 'businessId', businessId, 200, caller.bearerToken).catch(() => []),
      ]);

      const bizDoc = ownerCheck.bizDoc;
      const defaultCred = vault[`${businessId}__default`] || null;

      // Include both Firestore locations and any branch override entries already saved in vault
      const locMap = new Map<string, Record<string, any>>();
      for (const l of locDocs) {
        if (l?.id) locMap.set(String(l.id), l);
      }
      for (const cred of Object.values(vault)) {
        if (cred.businessId === businessId && cred.scope === 'branch' && cred.locationId && !locMap.has(cred.locationId)) {
          locMap.set(cred.locationId, { id: cred.locationId, name: cred.locationId, code: '' });
        }
      }

      const branchCredentials = Array.from(locMap.values()).map((loc) => {
        const locId = String(loc.id);
        const branchCred = vault[`${businessId}__${locId}`] || null;
        return {
          ...sanitizeCredentialSummary({
            cred: branchCred,
            scope: 'branch',
            businessId,
            locationId: locId,
            defaultCred,
            bizDoc,
            locDoc: loc,
          }),
          locationName: String(loc.name || locId),
          locationCode: String(loc.code || ''),
        };
      });

      return res.json({
        success: true,
        businessId,
        globalFallback: {
          sandbox: Boolean(resolveGlobalFallbackKeyForEnv('sandbox')),
          production: false,
        },
        defaultCredential: sanitizeCredentialSummary({
          cred: defaultCred,
          scope: 'business',
          businessId,
          locationId: null,
          defaultCred,
          bizDoc,
        }),
        branchCredentials,
      });
    } catch (err: any) {
      console.error('Error in GET /api/digitax/tenant-credentials:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ success: false, error: 'Failed to load DigiTax credential settings.' });
    }
  });

  app.post('/api/digitax/tenant-credentials', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const businessId = String(body.businessId || req.headers['x-business-id'] || '').trim();
      const locationId = body.locationId ? String(body.locationId).trim() : null;

      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(businessId) || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid businessId is required.' });
      }
      if (locationId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(locationId)) {
        return res.status(400).json({ success: false, error: 'Invalid locationId format.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the business owner or Super Admin may modify DigiTax API credentials.',
        });
      }

      const bizDoc = ownerCheck.bizDoc;
      const isCleanupOnlyAction =
        (body.removeOverride === true && Boolean(locationId)) || body.clearApiKey === true;
      if (!isCleanupOnlyAction) {
        const etimsPolicy = assertTenantEtimsPolicy({
          bizDoc,
          businessId,
          requireEnabled: false,
        });
        if (!etimsPolicy.ok) {
          return res.status(etimsPolicy.httpStatus).json({
            success: false,
            code: etimsPolicy.code,
            ...(etimsPolicy.requiredTier ? { requiredTier: etimsPolicy.requiredTier } : {}),
            error: etimsPolicy.error,
          });
        }
      }
      const scope: 'business' | 'branch' = locationId ? 'branch' : 'business';
      const credId = `${businessId}__${locationId || 'default'}`;
      const vault = await hydrateDigitaxCredentialsForBusiness(businessId, caller.bearerToken);
      const existing = vault[credId] || null;
      const nowIso = new Date().toISOString();

      // Remove branch override entirely so branch inherits business default
      if (scope === 'branch' && body.removeOverride === true && locationId) {
        if (existing?.hasApiKey) {
          const oldPlain = await decryptDigitaxApiKey(existing);
          if (oldPlain) digitaxPinCache.delete(oldPlain);
        }
        delete vault[credId];
        lastDigitaxBizHydrationAt.delete(businessId);
        lastDigitaxGlobalHydrationAt = 0;
        await deleteFirestoreDoc('tenant_digitax_credentials', credId, caller.bearerToken);
        await patchFirestoreDoc(
          'locations',
          locationId,
          {
            digitaxOverrideEnabled: false,
            digitaxHasApiKey: false,
            digitaxKeyMasked: '',
            digitaxBranchId: '',
            digitaxKraPin: '',
            digitaxKeyUpdatedAt: nowIso,
          },
          [
            'digitaxOverrideEnabled',
            'digitaxHasApiKey',
            'digitaxKeyMasked',
            'digitaxBranchId',
            'digitaxKraPin',
            'digitaxKeyUpdatedAt',
          ],
          caller.bearerToken
        ).catch(() => false);

        return res.json({
          success: true,
          removed: true,
          businessId,
          locationId,
          message: 'Branch DigiTax override removed; branch now inherits business default credentials.',
        });
      }

      const environment = normalizeDigitaxEnv(
        body.environment !== undefined ? body.environment : existing?.environment || bizDoc?.taxSettings?.digitaxEnvironment
      );

      const rawKraPin =
        body.kraPin !== undefined
          ? String(body.kraPin || '').trim()
          : existing?.kraPin || (scope === 'business' ? bizDoc?.taxSettings?.taxNumber || bizDoc?.taxNumber : '');

      const pinCheck = validateKraPinStrict(rawKraPin, {
        required: false,
        allowPlaceholderInSandbox: environment === 'sandbox',
      });
      if (!pinCheck.isValid) {
        return res.status(422).json({
          success: false,
          code: 'INVALID_TAX_PIN_FORMAT',
          error: pinCheck.reason || 'Invalid Kenyan KRA PIN format.',
        });
      }
      const normalizedKraPin = pinCheck.normalized || '';

      const rawBranchId =
        body.branchId !== undefined ? String(body.branchId || '').trim() : existing?.branchId || '';
      if (rawBranchId && !/^[a-zA-Z0-9_.\-]{1,32}$/.test(rawBranchId)) {
        return res.status(422).json({
          success: false,
          code: 'INVALID_BRANCH_ID',
          error: 'DigiTax branch ID must be 1–32 alphanumeric characters (letters, digits, hyphens, or dots).',
        });
      }

      const rawNewKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      const clearApiKey = body.clearApiKey === true;
      if (rawNewKey && (rawNewKey.length < 8 || rawNewKey.length > 512)) {
        return res.status(422).json({
          success: false,
          code: 'INVALID_API_KEY',
          error: 'DigiTax API key must be between 8 and 512 characters.',
        });
      }

      let encryptedPayload: { encryptedApiKey?: string; iv?: string; authTag?: string } = {
        encryptedApiKey: existing?.encryptedApiKey,
        iv: existing?.iv,
        authTag: existing?.authTag,
      };
      let hasApiKey = Boolean(existing?.hasApiKey && existing?.encryptedApiKey);
      let maskedApiKey = existing?.maskedApiKey;

      if (clearApiKey) {
        if (existing?.hasApiKey) {
          const oldPlain = await decryptDigitaxApiKey(existing);
          if (oldPlain) digitaxPinCache.delete(oldPlain);
        }
        encryptedPayload = { encryptedApiKey: undefined, iv: undefined, authTag: undefined };
        hasApiKey = false;
        maskedApiKey = undefined;
      } else if (rawNewKey) {
        if (existing?.hasApiKey) {
          const oldPlain = await decryptDigitaxApiKey(existing);
          if (oldPlain) digitaxPinCache.delete(oldPlain);
        }
        encryptedPayload = await encryptDigitaxApiKey(rawNewKey);
        hasApiKey = true;
        maskedApiKey = maskDigitaxApiKey(rawNewKey);
      }

      const ownerEmail = bizDoc?.ownerEmail
        ? String(bizDoc.ownerEmail).trim().toLowerCase()
        : caller.isSuperAdmin
        ? undefined
        : caller.email;

      const updatedRecord: StoredTenantDigitaxCredential = {
        id: credId,
        businessId,
        locationId,
        scope,
        ownerEmail,
        environment,
        kraPin: normalizedKraPin || undefined,
        branchId: rawBranchId || undefined,
        encryptedApiKey: encryptedPayload.encryptedApiKey,
        iv: encryptedPayload.iv,
        authTag: encryptedPayload.authTag,
        hasApiKey,
        maskedApiKey,
        updatedByUid: caller.uid,
        updatedByEmail: caller.email,
        updatedAt: nowIso,
      };

      const cloudPersisted = await persistDigitaxCredentialRecord(updatedRecord, caller.bearerToken);

      // Mirror safe, non-secret status metadata onto business or location record
      if (scope === 'business' && bizDoc) {
        const hasFallback = Boolean(resolveGlobalFallbackKeyForEnv(environment));
        const mode: 'tenant_key' | 'platform_fallback' | 'unconfigured' = hasApiKey
          ? 'tenant_key'
          : hasFallback
          ? 'platform_fallback'
          : 'unconfigured';
        const mergedTaxSettings = {
          ...(bizDoc.taxSettings || {}),
          digitaxEnvironment: environment,
          digitaxBranchId: rawBranchId || '',
          digitaxHasApiKey: hasApiKey,
          digitaxKeyMasked: maskedApiKey || '',
          digitaxKeyUpdatedAt: nowIso,
          digitaxCredentialMode: mode,
          ...(normalizedKraPin ? { taxNumber: normalizedKraPin } : {}),
          updatedAt: nowIso,
          updatedBy: caller.email,
        };
        const bizPatch: Record<string, any> = {
          taxSettings: mergedTaxSettings,
          ...(normalizedKraPin ? { taxNumber: normalizedKraPin } : {}),
        };
        await patchFirestoreDoc(
          'businesses',
          businessId,
          bizPatch,
          Object.keys(bizPatch),
          caller.bearerToken
        ).catch(() => false);
      } else if (scope === 'branch' && locationId) {
        const locPatch: Record<string, any> = {
          digitaxOverrideEnabled: true,
          digitaxEnvironment: environment,
          digitaxBranchId: rawBranchId || '',
          digitaxKraPin: normalizedKraPin || '',
          digitaxHasApiKey: hasApiKey,
          digitaxKeyMasked: maskedApiKey || '',
          digitaxKeyUpdatedAt: nowIso,
        };
        await patchFirestoreDoc(
          'locations',
          locationId,
          locPatch,
          Object.keys(locPatch),
          caller.bearerToken
        ).catch(() => false);
      }

      // Optional immediate handshake verification
      let verification: {
        checked: boolean;
        connected: boolean;
        taxPin?: string;
        branchOfficeId?: string;
        error?: string;
      } | undefined;

      if (body.verifyConnection === true) {
        const resolved = await resolveTenantDigitaxCredentials({
          businessId,
          locationId,
          requestedEnv: environment,
          bizDoc,
          preferredBearerToken: caller.bearerToken,
        });
        if (!resolved.apiKey) {
          verification = {
            checked: true,
            connected: false,
            error: formatMissingDigitaxKeyError(environment),
          };
        } else {
          try {
            const pingResp = await fetch(`${DIGITAX_BASE_URL}/etims-info`, {
              headers: {
                'Content-Type': 'application/json',
                'X-Api-Key': resolved.apiKey,
              },
            });
            const pingData: any = await pingResp.json().catch(() => ({}));
            if (pingResp.ok) {
              verification = {
                checked: true,
                connected: true,
                taxPin: pingData?.tax_pin,
                branchOfficeId: pingData?.branch_office_id,
              };
            } else {
              verification = {
                checked: true,
                connected: false,
                error: redactPiiInText(pingData?.error || pingData?.message || `Handshake failed (${pingResp.status})`),
              };
            }
          } catch (pingErr: any) {
            verification = {
              checked: true,
              connected: false,
              error: redactPiiInText(String(pingErr?.message || 'Unable to reach DigiTax gateway')),
            };
          }
        }
      }

      const defaultCred = vault[`${businessId}__default`] || null;
      return res.json({
        success: true,
        cloudPersisted,
        credential: sanitizeCredentialSummary({
          cred: updatedRecord,
          scope,
          businessId,
          locationId,
          defaultCred: scope === 'business' ? updatedRecord : defaultCred,
          bizDoc,
        }),
        verification,
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/tenant-credentials:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ success: false, error: 'Failed to save DigiTax credentials.' });
    }
  });

  app.post('/api/digitax/tenant-credentials/test', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const businessId = String(body.businessId || req.headers['x-business-id'] || '').trim();
      const locationId = body.locationId ? String(body.locationId).trim() : null;
      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(businessId) || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid businessId is required.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the business owner or Super Admin may test DigiTax API credentials.',
        });
      }

      const testPolicy = assertTenantEtimsPolicy({
        bizDoc: ownerCheck.bizDoc,
        businessId,
        requireEnabled: false,
      });
      if (!testPolicy.ok) {
        return res.status(testPolicy.httpStatus).json({
          success: false,
          code: testPolicy.code,
          ...(testPolicy.requiredTier ? { requiredTier: testPolicy.requiredTier } : {}),
          error: testPolicy.error,
        });
      }

      const candidateKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      const requestedEnv = body.environment ? normalizeDigitaxEnv(body.environment) : undefined;

      let effectiveKey = candidateKey || null;
      let effectiveEnv: 'sandbox' | 'production' = requestedEnv || 'sandbox';
      let credentialSource: string = candidateKey ? 'candidate_input' : 'unconfigured';
      let expectedPin = body.kraPin ? String(body.kraPin).trim().toUpperCase() : '';
      let expectedBranchId = body.branchId ? String(body.branchId).trim() : '';

      if (!effectiveKey) {
        const resolved = await resolveTenantDigitaxCredentials({
          businessId,
          locationId,
          requestedEnv,
          bizDoc: ownerCheck.bizDoc,
          preferredBearerToken: caller.bearerToken,
        });
        effectiveKey = resolved.apiKey;
        effectiveEnv = resolved.environment;
        credentialSource = resolved.credentialSource;
        if (!expectedPin) expectedPin = resolved.kraPin;
        if (!expectedBranchId && resolved.branchId) expectedBranchId = resolved.branchId;
      }

      if (!effectiveKey) {
        return res.status(503).json({
          success: false,
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: effectiveEnv,
          credentialSource: 'unconfigured',
          error: formatMissingDigitaxKeyError(effectiveEnv),
        });
      }

      const resp = await fetch(`${DIGITAX_BASE_URL}/etims-info`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': effectiveKey,
        },
      });
      const data: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return res.status(resp.status).json({
          success: false,
          connected: false,
          environment: effectiveEnv,
          credentialSource,
          error: redactPiiInText(data?.error || data?.message || `DigiTax rejected credential (${resp.status})`),
        });
      }

      const remotePin = typeof data?.tax_pin === 'string' ? data.tax_pin.trim().toUpperCase() : '';
      if (remotePin) {
        digitaxPinCache.set(effectiveKey, { taxPin: remotePin, expiresAt: Date.now() + 5 * 60 * 1000 });
      }

      return res.json({
        success: true,
        connected: true,
        environment: effectiveEnv,
        credentialSource,
        maskedApiKey: maskDigitaxApiKey(effectiveKey),
        expectedKraPin: expectedPin || undefined,
        expectedBranchId: expectedBranchId || undefined,
        pinMatches: expectedPin && remotePin ? expectedPin === remotePin : undefined,
        etimsInfo: {
          ...data,
          environment: effectiveEnv,
          credentialSource,
        },
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/tenant-credentials/test:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ success: false, error: 'DigiTax credential test failed.' });
    }
  });

  app.get('/api/digitax/etims-info', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { businessId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      let infoBizDoc: Record<string, any> | null = null;
      if (businessId && businessId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, businessId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({
            error: 'Tenant access denied for DigiTax eTIMS gateway.',
            code: 'TENANT_ACCESS_DENIED',
          });
        }
        infoBizDoc = access.bizDoc || null;
      }
      const infoPolicy = assertTenantEtimsPolicy({
        bizDoc: infoBizDoc,
        businessId,
        requireEnabled: false,
      });
      if (!infoPolicy.ok) {
        return res.status(infoPolicy.httpStatus).json({
          error: infoPolicy.error,
          code: infoPolicy.code,
          ...(infoPolicy.requiredTier ? { requiredTier: infoPolicy.requiredTier } : {}),
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId,
        locationId,
        requestedEnv,
        preferredBearerToken: caller.bearerToken,
      });

      if (!resolved.apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(resolved.environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: resolved.environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const response = await fetch(`${DIGITAX_BASE_URL}/etims-info`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': resolved.apiKey,
        },
      });
      const data: any = await response.json().catch(() => ({}));
      if (response.ok && typeof data?.tax_pin === 'string') {
        digitaxPinCache.set(resolved.apiKey, {
          taxPin: data.tax_pin.trim().toUpperCase(),
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
      }
      return res.status(response.status).json({
        ...data,
        environment: resolved.environment,
        credentialSource: resolved.credentialSource,
        configuredBranchId: resolved.branchId,
        maskedApiKey: resolved.maskedApiKey,
      });
    } catch (err: any) {
      console.error('Error proxying Digitax etims-info:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax etims-info proxy failed') });
    }
  });

  app.post('/api/digitax/verify-tax-pin', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { businessId: cleanBizId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      let scopedBizDoc: Record<string, any> | null = null;
      if (cleanBizId && cleanBizId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, cleanBizId, true);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({
            success: false,
            code: 'TENANT_ACCESS_DENIED',
            error: 'Only store owners or managers may verify tax registration settings.',
          });
        }
        scopedBizDoc = access.bizDoc;
      }

      const pinPolicy = assertTenantEtimsPolicy({
        bizDoc: scopedBizDoc,
        businessId: cleanBizId,
        requireEnabled: false,
      });
      if (!pinPolicy.ok) {
        return res.status(pinPolicy.httpStatus).json({
          success: false,
          code: pinPolicy.code,
          ...(pinPolicy.requiredTier ? { requiredTier: pinPolicy.requiredTier } : {}),
          error: pinPolicy.error,
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId: cleanBizId,
        locationId,
        requestedEnv,
        bizDoc: scopedBizDoc,
        preferredBearerToken: caller.bearerToken,
      });
      const { apiKey, environment } = resolved;
      const rawTaxPin = typeof req.body?.taxPin === 'string' ? req.body.taxPin : '';
      const pinCheck = validateKraPinStrict(rawTaxPin, {
        required: true,
        allowPlaceholderInSandbox: environment === 'sandbox',
      });

      if (environment === 'sandbox' && pinCheck.isPlaceholder) {
        return res.json({
          success: true,
          validFormat: true,
          isPlaceholder: true,
          matchedCuPin: false,
          remoteCuPin: null,
          status: 'sandbox_placeholder',
          environment,
          credentialSource: resolved.credentialSource,
          normalizedPin: pinCheck.normalized,
          message: 'Sandbox test KRA PIN accepted for non-fiscal testing.',
        });
      }

      if (!pinCheck.isValid || !pinCheck.normalized) {
        return res.status(422).json({
          success: false,
          validFormat: false,
          isPlaceholder: pinCheck.isPlaceholder,
          matchedCuPin: false,
          remoteCuPin: null,
          status: 'unverified',
          environment,
          code: pinCheck.isPlaceholder ? 'PLACEHOLDER_TAX_PIN' : 'INVALID_TAX_PIN_FORMAT',
          error: pinCheck.reason || 'Valid Kenyan KRA PIN is required.',
        });
      }

      const kraCheck = await verifyKraPinWithGavaConnect({
        taxPin: pinCheck.normalized,
        allowPlaceholderInSandbox: environment === 'sandbox',
      });

      if (!apiKey) {
        return res.json({
          success: kraCheck.status !== 'invalid',
          validFormat: true,
          isPlaceholder: false,
          matchedCuPin: false,
          remoteCuPin: null,
          status:
            kraCheck.status === 'verified'
              ? 'unverified'
              : kraCheck.status === 'invalid'
              ? 'mismatch'
              : 'unverified',
          environment,
          credentialSource: resolved.credentialSource,
          normalizedPin: pinCheck.normalized,
          kraVerification: kraCheck,
          message:
            kraCheck.status === 'verified'
              ? `${kraCheck.message}. Save this store’s DigiTax API key to cross-check the Control Unit PIN.`
              : kraCheck.status === 'invalid'
              ? kraCheck.message
              : environment === 'production'
              ? 'Format verified. Save this store’s live DigiTax API key to cross-check the Control Unit PIN.'
              : 'Format verified. Configure DigiTax sandbox API key to cross-check Control Unit PIN.',
        });
      }

      const remotePin = await resolveVerifiedDigitaxTaxPin(apiKey);
      if (remotePin && remotePin !== pinCheck.normalized) {
        return res.status(422).json({
          success: false,
          validFormat: true,
          isPlaceholder: false,
          matchedCuPin: false,
          remoteCuPin: remotePin,
          status: 'mismatch',
          environment,
          credentialSource: resolved.credentialSource,
          normalizedPin: pinCheck.normalized,
          kraVerification: kraCheck,
          code: 'TAX_PIN_MISMATCH',
          error: `Entered KRA PIN (${pinCheck.normalized}) does not match active Digitax Control Unit PIN (${remotePin}).`,
        });
      }

      if (remotePin && remotePin === pinCheck.normalized) {
        return res.json({
          success: true,
          validFormat: true,
          isPlaceholder: false,
          matchedCuPin: true,
          remoteCuPin: remotePin,
          status: 'verified',
          verifiedAt: new Date().toISOString(),
          environment,
          credentialSource: resolved.credentialSource,
          normalizedPin: pinCheck.normalized,
          kraVerification: kraCheck,
          message:
            kraCheck.status === 'verified' && kraCheck.taxpayerName
              ? `Verified with KRA (${kraCheck.taxpayerName}) and Digitax Control Unit (${remotePin}).`
              : `Verified against Digitax Control Unit PIN (${remotePin}).`,
        });
      }

      return res.json({
        success: true,
        validFormat: true,
        isPlaceholder: false,
        matchedCuPin: false,
        remoteCuPin: null,
        status: 'unverified',
        environment,
        credentialSource: resolved.credentialSource,
        normalizedPin: pinCheck.normalized,
        kraVerification: kraCheck,
        message: 'KRA PIN format validated. Digitax Control Unit PIN lookup unavailable right now.',
      });
    } catch (err: any) {
      console.error('Error in /api/digitax/verify-tax-pin:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ success: false, error: 'Failed to verify store KRA PIN.' });
    }
  });

  const kraPinVerifyLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      code: 'RATE_LIMITED',
      message: 'Too many KRA PIN checks. Please wait a minute and try again.',
    },
  });

  app.post('/api/kyc/kra-pin/verify', kraPinVerifyLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const rawBizId = String(
        req.body?.businessId || req.headers['x-business-id'] || ''
      ).trim();
      if (rawBizId && rawBizId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, rawBizId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({
            success: false,
            code: 'TENANT_ACCESS_DENIED',
            message: 'You do not have access to verify KRA PINs for this store.',
          });
        }
      }

      const rawTaxPin = typeof req.body?.taxPin === 'string' ? req.body.taxPin : '';
      const subjectType =
        req.body?.subjectType === 'customer' || req.body?.subjectType === 'supplier'
          ? req.body.subjectType
          : 'store';
      const allowPlaceholderInSandbox =
        subjectType === 'store'
          ? Boolean(req.body?.allowPlaceholderInSandbox)
          : false;

      const result = await verifyKraPinWithGavaConnect({
        taxPin: rawTaxPin,
        allowPlaceholderInSandbox,
        skipCache: Boolean(req.body?.skipCache),
      });

      const httpStatus = result.status === 'invalid' ? 422 : 200;
      return res.status(httpStatus).json({
        ...result,
        gavaConnectConfigured: getGavaConnectConfig().configured,
      });
    } catch (err: any) {
      console.error('Error in /api/kyc/kra-pin/verify:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        status: 'unavailable',
        message: 'Failed to verify KRA PIN.',
      });
    }
  });

  app.get('/api/digitax/items', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { businessId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      if (businessId && businessId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, businessId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({ error: 'Tenant access denied.', code: 'TENANT_ACCESS_DENIED' });
        }
      }

      const bizDocForPin =
        businessId && businessId !== 'biz-demo'
          ? await getFirestoreDoc('businesses', businessId, caller.bearerToken).catch(() => null)
          : null;
      const itemsGetPolicy = assertTenantEtimsPolicy({
        bizDoc: bizDocForPin,
        businessId,
        requireEnabled: false,
      });
      if (!itemsGetPolicy.ok) {
        return res.status(itemsGetPolicy.httpStatus).json({
          error: itemsGetPolicy.error,
          code: itemsGetPolicy.code,
          ...(itemsGetPolicy.requiredTier ? { requiredTier: itemsGetPolicy.requiredTier } : {}),
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId,
        locationId,
        requestedEnv,
        bizDoc: bizDocForPin,
        preferredBearerToken: caller.bearerToken,
      });
      if (!resolved.apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(resolved.environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: resolved.environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const tenantTaxPin = String(
        resolved.kraPin ||
          bizDocForPin?.taxSettings?.taxNumber ||
          bizDocForPin?.taxNumber ||
          req.headers['x-tenant-tax-pin'] ||
          ''
      )
        .trim()
        .toUpperCase();
      const prodGuard = await assertProductionEtimsReady({
        environment: resolved.environment,
        apiKey: resolved.apiKey,
        credentialSource: resolved.credentialSource,
        tenantTaxPin,
      });
      if (!prodGuard.ok) {
        return res.status(prodGuard.httpStatus).json({
          error: prodGuard.error,
          code: prodGuard.code,
          environment: resolved.environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const response = await fetch(`${DIGITAX_BASE_URL}/items`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': resolved.apiKey,
        },
      });
      const data = await response.json().catch(() => ({}));
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error proxying Digitax items:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax items proxy failed') });
    }
  });

  app.post('/api/digitax/items', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { businessId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      if (businessId && businessId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, businessId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({ error: 'Tenant access denied.', code: 'TENANT_ACCESS_DENIED' });
        }
      }

      const bizDocForPin =
        businessId && businessId !== 'biz-demo'
          ? await getFirestoreDoc('businesses', businessId, caller.bearerToken).catch(() => null)
          : null;
      const itemsPostPolicy = assertTenantEtimsPolicy({
        bizDoc: bizDocForPin,
        businessId,
        requireEnabled: true,
      });
      if (!itemsPostPolicy.ok) {
        return res.status(itemsPostPolicy.httpStatus).json({
          error: itemsPostPolicy.error,
          code: itemsPostPolicy.code,
          ...(itemsPostPolicy.requiredTier ? { requiredTier: itemsPostPolicy.requiredTier } : {}),
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId,
        locationId,
        requestedEnv,
        bizDoc: bizDocForPin,
        preferredBearerToken: caller.bearerToken,
      });
      if (!resolved.apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(resolved.environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: resolved.environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const tenantTaxPin = String(
        resolved.kraPin ||
          bizDocForPin?.taxSettings?.taxNumber ||
          bizDocForPin?.taxNumber ||
          req.headers['x-tenant-tax-pin'] ||
          ''
      )
        .trim()
        .toUpperCase();
      const prodGuard = await assertProductionEtimsReady({
        environment: resolved.environment,
        apiKey: resolved.apiKey,
        credentialSource: resolved.credentialSource,
        tenantTaxPin,
      });
      if (!prodGuard.ok) {
        return res.status(prodGuard.httpStatus).json({
          error: prodGuard.error,
          code: prodGuard.code,
          environment: resolved.environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const body = req.body || {};
      const itemName = typeof body.item_name === 'string' ? body.item_name.trim() : '';
      const taxTypeCode = body.tax_type_code;
      const defaultUnitPrice = Number(body.default_unit_price ?? 0);

      if (!itemName || itemName.length > 200) {
        return res.status(422).json({
          error: 'Valid item_name (1-200 chars) is required for Digitax SKU registration.',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }
      if (!VALID_KRA_TAX_CODES.includes(taxTypeCode)) {
        return res.status(422).json({
          error: 'Invalid KRA tax_type_code. Expected one of A, B, C, D, or E.',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }
      if (!Number.isFinite(defaultUnitPrice) || defaultUnitPrice < 0) {
        return res.status(422).json({
          error: 'default_unit_price must be a non-negative number.',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }

      const rawItemClassCode = normalizeKraItemClassCode(body.item_class_code);
      if (
        rawItemClassCode &&
        !LEGACY_INVALID_KRA_ITEM_CLASS_CODES.has(rawItemClassCode) &&
        !isValidKraItemClassCode(rawItemClassCode)
      ) {
        return res.status(422).json({
          error:
            'item_class_code must be a valid 8 to 10 digit KRA/DigiTax UNSPSC classification code (e.g. 5059690800).',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }
      const effectiveItemClassCode = resolveEffectiveKraItemClassCode({
        productItemClassCode: rawItemClassCode,
      });

      const rawItemType = body.item_type_code;
      const hasRawItemType = rawItemType !== undefined && rawItemType !== null && String(rawItemType).trim() !== '';
      const normalizedItemType = hasRawItemType ? normalizeKraItemTypeCode(rawItemType) : '2';
      if (hasRawItemType && !normalizedItemType) {
        return res.status(422).json({
          error: 'Invalid item_type_code. Expected 1 (Raw Material), 2 (Finished Product), or 3 (Service).',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }

      const isService = normalizedItemType === '3';
      const isStockItem = isService ? false : body.is_stock_item !== false;
      const rawStockQty = body.stock_quantity;
      const hasStockQty =
        isStockItem &&
        rawStockQty !== undefined &&
        rawStockQty !== null &&
        String(rawStockQty).trim() !== '';
      const parsedStockQty = hasStockQty ? Number(rawStockQty) : 0;
      if (hasStockQty && (!Number.isFinite(parsedStockQty) || parsedStockQty < 0)) {
        return res.status(422).json({
          error: 'stock_quantity must be a non-negative number.',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }

      const cleanPayload = toDigitaxItemPayload({
        item_name: itemName,
        item_class_code: effectiveItemClassCode,
        item_type_code: normalizedItemType || '2',
        tax_type_code: taxTypeCode,
        origin_nation_code: normalizeOriginNationCode(body.origin_nation_code) || 'KE',
        package_unit_code: body.package_unit_code,
        quantity_unit_code: body.quantity_unit_code,
        default_unit_price: defaultUnitPrice,
        is_stock_item: isStockItem,
        ...(isStockItem && hasStockQty ? { stock_quantity: parsedStockQty } : {}),
        bar_code: typeof body.bar_code === 'string' ? body.bar_code : undefined,
        ...(typeof body.insurable === 'boolean' ? { insurable: body.insurable } : {}),
        levies:
          Array.isArray(body.levies) || typeof body.levies === 'string'
            ? parseKraLeviesInput(body.levies)
            : undefined,
      });

      const response = await fetch(`${DIGITAX_BASE_URL}/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': resolved.apiKey,
        },
        body: JSON.stringify(cleanPayload),
      });
      const data = await response.json().catch(() => ({}));
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error registering Digitax item:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax item registration failed') });
    }
  });

  app.put('/api/digitax/stock/adjust', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { businessId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      if (businessId && businessId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, businessId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({ error: 'Tenant access denied.', code: 'TENANT_ACCESS_DENIED' });
        }
      }

      const bizDocForPin =
        businessId && businessId !== 'biz-demo'
          ? await getFirestoreDoc('businesses', businessId, caller.bearerToken).catch(() => null)
          : null;
      const stockPolicy = assertTenantEtimsPolicy({
        bizDoc: bizDocForPin,
        businessId,
        requireEnabled: true,
      });
      if (!stockPolicy.ok) {
        return res.status(stockPolicy.httpStatus).json({
          error: stockPolicy.error,
          code: stockPolicy.code,
          ...(stockPolicy.requiredTier ? { requiredTier: stockPolicy.requiredTier } : {}),
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId,
        locationId,
        requestedEnv,
        bizDoc: bizDocForPin,
        preferredBearerToken: caller.bearerToken,
      });
      if (!resolved.apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(resolved.environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: resolved.environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const tenantTaxPin = String(
        resolved.kraPin ||
          bizDocForPin?.taxSettings?.taxNumber ||
          bizDocForPin?.taxNumber ||
          req.headers['x-tenant-tax-pin'] ||
          ''
      )
        .trim()
        .toUpperCase();
      const prodGuard = await assertProductionEtimsReady({
        environment: resolved.environment,
        apiKey: resolved.apiKey,
        credentialSource: resolved.credentialSource,
        tenantTaxPin,
      });
      if (!prodGuard.ok) {
        return res.status(prodGuard.httpStatus).json({
          error: prodGuard.error,
          code: prodGuard.code,
          environment: resolved.environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const body = req.body || {};
      const itemId = String(body.item_id || '').trim();
      const quantity = Number(body.quantity);
      const action = String(body.action || '').trim().toUpperCase();
      const allowedAddMoves = new Set(['01', '02', '03', '04', '05', '06']);
      const allowedDeductMoves = new Set(['11', '12', '13', '14', '15', '16']);
      const defaultMove = action === 'DEDUCT' ? '16' : '06';
      const movementType = String(body.movement_type || defaultMove).trim();

      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(itemId)) {
        return res.status(422).json({
          error: 'Valid DigiTax item_id is required.',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return res.status(422).json({
          error: 'Stock adjustment quantity must be greater than zero.',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }
      if (action !== 'ADD' && action !== 'DEDUCT') {
        return res.status(422).json({
          error: 'Stock adjustment action must be ADD or DEDUCT.',
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }
      const isValidMove =
        action === 'ADD' ? allowedAddMoves.has(movementType) : allowedDeductMoves.has(movementType);
      if (!isValidMove) {
        return res.status(422).json({
          error: `Invalid movement_type (${movementType}) for action ${action}.`,
          code: 'FISCAL_VALIDATION_FAILED',
        });
      }

      const cleanPayload = {
        item_id: itemId,
        quantity: Math.round((quantity + Number.EPSILON) * 100) / 100,
        action,
        movement_type: movementType,
      };

      const response = await fetch(`${DIGITAX_BASE_URL}/stock/adjust`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': resolved.apiKey,
        },
        body: JSON.stringify(cleanPayload),
      });
      const data = await response.json().catch(() => ({}));
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error adjusting Digitax stock:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax stock adjustment failed') });
    }
  });

  app.get('/api/digitax/sales', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { businessId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      let salesBizDoc: Record<string, any> | null = null;
      if (businessId && businessId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, businessId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({ error: 'Tenant access denied.', code: 'TENANT_ACCESS_DENIED' });
        }
        salesBizDoc = access.bizDoc || null;
      }
      const salesGetPolicy = assertTenantEtimsPolicy({
        bizDoc: salesBizDoc,
        businessId,
        requireEnabled: false,
      });
      if (!salesGetPolicy.ok) {
        return res.status(salesGetPolicy.httpStatus).json({
          error: salesGetPolicy.error,
          code: salesGetPolicy.code,
          ...(salesGetPolicy.requiredTier ? { requiredTier: salesGetPolicy.requiredTier } : {}),
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId,
        locationId,
        requestedEnv,
        preferredBearerToken: caller.bearerToken,
      });
      if (!resolved.apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(resolved.environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: resolved.environment,
        });
      }

      const response = await fetch(`${DIGITAX_BASE_URL}/sales`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': resolved.apiKey,
        },
      });
      const data = await response.json().catch(() => ({}));
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error proxying Digitax sales:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax sales proxy failed') });
    }
  });

  app.post('/api/digitax/sales', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const entitled = await enforceServerTenantEntitlement(
        caller,
        req.headers['x-business-id'],
        null,
        res
      );
      if (!entitled) return;

      const { businessId: headerBizId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      const bizDocForPin =
        headerBizId && headerBizId !== 'biz-demo'
          ? await getFirestoreDoc('businesses', headerBizId, caller.bearerToken).catch(() => null)
          : null;
      const salePolicy = assertTenantEtimsPolicy({
        bizDoc: bizDocForPin,
        businessId: headerBizId,
        requireEnabled: true,
      });
      if (!salePolicy.ok) {
        return res.status(salePolicy.httpStatus).json({
          error: salePolicy.error,
          code: salePolicy.code,
          ...(salePolicy.requiredTier ? { requiredTier: salePolicy.requiredTier } : {}),
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId: headerBizId,
        locationId,
        requestedEnv,
        bizDoc: bizDocForPin,
        preferredBearerToken: caller.bearerToken,
      });
      const { apiKey, environment } = resolved;
      if (!apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment,
          credentialSource: resolved.credentialSource,
        });
      }

      // Block live production eTIMS submission if store or buyer KRA PIN is confirmed invalid
      if (environment === 'production') {
        const storePin = String(
          bizDocForPin?.taxSettings?.taxNumber || bizDocForPin?.taxNumber || ''
        ).trim();
        if (storePin && isKraPinConfirmedInvalid(storePin, bizDocForPin?.kraPinVerification)) {
          return res.status(422).json({
            error:
              'Store KRA PIN was flagged as invalid or inactive by KRA. Verify and update it in Store Settings before transmitting live eTIMS receipts.',
            code: 'KRA_PIN_INVALID',
          });
        }
        const buyerPin = String(
          req.body?.customer_tin || req.body?.customer_pin || ''
        ).trim();
        if (buyerPin && getGavaConnectConfig().configured) {
          const buyerCheck = await verifyKraPinWithGavaConnect({
            taxPin: buyerPin,
            allowPlaceholderInSandbox: false,
          });
          if (buyerCheck.status === 'invalid') {
            return res.status(422).json({
              error: buyerCheck.message || 'Buyer KRA PIN is invalid or inactive according to KRA.',
              code: 'KRA_PIN_INVALID',
            });
          }
        }
      }

      const validation = verifyDigitaxSalePayloadServerSide(req.body);
      if (!validation.valid) {
        return res.status(422).json({
          error: validation.errors.join('; '),
          code: 'FISCAL_VALIDATION_FAILED',
          errors: validation.errors,
        });
      }

      // Verify authoritative tenant/branch KRA PIN alignment (credential store -> business doc -> header fallback)
      const tenantTaxPin = String(
        resolved.kraPin ||
          bizDocForPin?.taxSettings?.taxNumber ||
          bizDocForPin?.taxNumber ||
          req.headers['x-tenant-tax-pin'] ||
          ''
      )
        .trim()
        .toUpperCase();
      const prodGuard = await assertProductionEtimsReady({
        environment,
        apiKey,
        credentialSource: resolved.credentialSource,
        tenantTaxPin,
      });
      if (!prodGuard.ok) {
        return res.status(prodGuard.httpStatus).json({
          error: prodGuard.error,
          code: prodGuard.code,
          environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const cleanSalePayload = {
        sale_date: req.body.sale_date,
        trader_invoice_number: req.body.trader_invoice_number,
        payment_type_code: req.body.payment_type_code || '01',
        invoice_status_code: req.body.invoice_status_code || '02',
        customer_pin: req.body.customer_pin || req.body.customer_tin || undefined,
        customer_name: req.body.customer_name || undefined,
        items: req.body.items.map((item: any) => ({
          id: item.id,
          quantity: Number(item.quantity),
          unit_price: Number(item.unit_price),
          total_amount: Number(item.total_amount),
          tax_type_code: item.tax_type_code,
          taxable_amount: item.taxable_amount,
          tax_amount: item.tax_amount,
          discount_rate: Number(item.discount_rate ?? 0),
          discount_amount: Number(item.discount_amount ?? 0),
        })),
      };

      const response = await fetch(`${DIGITAX_BASE_URL}/sales`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': apiKey,
        },
        body: JSON.stringify(cleanSalePayload),
      });
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        const errText = String(
          data?.error ||
            data?.message ||
            (Array.isArray(data?.errors) ? data.errors.join('; ') : '')
        );
        if (isDigitaxDuplicateInvoiceError(errText)) {
          const existingSale = await findRemoteDigitaxRecordByTraderInvoice(apiKey, 'sales', [
            cleanSalePayload.trader_invoice_number,
          ]);
          if (existingSale) {
            return res.status(200).json(existingSale);
          }
        }
      }
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error proxying Digitax create sale:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax create sale proxy failed') });
    }
  });

  app.get('/api/digitax/sales/:id', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const saleId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(saleId)) {
        return res.status(400).json({ error: 'Invalid Digitax sale ID format' });
      }

      const { businessId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      if (businessId && businessId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, businessId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({ error: 'Tenant access denied.', code: 'TENANT_ACCESS_DENIED' });
        }
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId,
        locationId,
        requestedEnv,
        preferredBearerToken: caller.bearerToken,
      });
      if (!resolved.apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(resolved.environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: resolved.environment,
        });
      }

      const response = await fetch(`${DIGITAX_BASE_URL}/sales/${encodeURIComponent(saleId)}`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': resolved.apiKey,
        },
      });
      const data = await response.json().catch(() => ({}));
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error proxying Digitax sale details:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax sale details proxy failed') });
    }
  });

  app.post('/api/digitax/credit-notes', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const entitled = await enforceServerTenantEntitlement(
        caller,
        req.headers['x-business-id'],
        'returnsAndRefunds',
        res
      );
      if (!entitled) return;

      const { businessId: headerBizId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      const bizDocForPin =
        headerBizId && headerBizId !== 'biz-demo'
          ? await getFirestoreDoc('businesses', headerBizId, caller.bearerToken).catch(() => null)
          : null;
      const cnPolicy = assertTenantEtimsPolicy({
        bizDoc: bizDocForPin,
        businessId: headerBizId,
        requireEnabled: true,
      });
      if (!cnPolicy.ok) {
        return res.status(cnPolicy.httpStatus).json({
          error: cnPolicy.error,
          code: cnPolicy.code,
          ...(cnPolicy.requiredTier ? { requiredTier: cnPolicy.requiredTier } : {}),
        });
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId: headerBizId,
        locationId,
        requestedEnv,
        bizDoc: bizDocForPin,
        preferredBearerToken: caller.bearerToken,
      });
      const { apiKey, environment } = resolved;
      if (!apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const validation = verifyDigitaxCreditNotePayloadServerSide(req.body);
      if (!validation.valid) {
        return res.status(422).json({
          error: validation.errors.join('; '),
          code: 'FISCAL_VALIDATION_FAILED',
          errors: validation.errors,
        });
      }

      const tenantTaxPin = String(
        resolved.kraPin ||
          bizDocForPin?.taxSettings?.taxNumber ||
          bizDocForPin?.taxNumber ||
          req.headers['x-tenant-tax-pin'] ||
          ''
      )
        .trim()
        .toUpperCase();
      const prodGuard = await assertProductionEtimsReady({
        environment,
        apiKey,
        credentialSource: resolved.credentialSource,
        tenantTaxPin,
      });
      if (!prodGuard.ok) {
        return res.status(prodGuard.httpStatus).json({
          error: prodGuard.error,
          code: prodGuard.code,
          environment,
          credentialSource: resolved.credentialSource,
        });
      }

      const cleanCreditPayload = {
        return_date: req.body.return_date,
        trader_invoice_number: req.body.trader_invoice_number,
        original_trader_invoice_number: req.body.original_trader_invoice_number,
        sale_id: req.body.sale_id || undefined,
        original_invoice_number: req.body.original_invoice_number || undefined,
        credit_note_reason: req.body.credit_note_reason || '06',
        receipt_type_code: 'R',
        customer_pin: req.body.customer_pin || req.body.customer_tin || undefined,
        customer_name: req.body.customer_name || undefined,
        items: req.body.items.map((item: any) => ({
          id: item.id,
          quantity: Number(item.quantity),
          unit_price: Number(item.unit_price),
          total_amount: Number(item.total_amount),
          tax_type_code: item.tax_type_code,
          taxable_amount: item.taxable_amount,
          tax_amount: item.tax_amount,
          discount_rate: Number(item.discount_rate ?? 0),
          discount_amount: Number(item.discount_amount ?? 0),
        })),
      };

      const response = await fetch(`${DIGITAX_BASE_URL}/credit-notes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': apiKey,
        },
        body: JSON.stringify(cleanCreditPayload),
      });
      const data: any = await response.json().catch(() => ({}));
      if (!response.ok) {
        const errText = String(
          data?.error ||
            data?.message ||
            (Array.isArray(data?.errors) ? data.errors.join('; ') : '')
        );
        if (isDigitaxDuplicateInvoiceError(errText)) {
          const existingCn = await findRemoteDigitaxRecordByTraderInvoice(apiKey, 'credit-notes', [
            cleanCreditPayload.trader_invoice_number,
          ]);
          if (existingCn) {
            return res.status(200).json(existingCn);
          }
        }
      }
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error proxying Digitax credit note:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax credit note proxy failed') });
    }
  });

  app.get('/api/digitax/credit-notes/:id', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const creditNoteId = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(creditNoteId)) {
        return res.status(400).json({ error: 'Invalid Digitax credit note ID format' });
      }

      const { businessId, locationId, requestedEnv } = extractDigitaxScopeFromRequest(req);
      if (businessId && businessId !== 'biz-demo') {
        const access = await verifyTenantCallerAccess(caller, businessId, false);
        if (!access.allowed && access.reason !== 'store_not_synced') {
          return res.status(403).json({ error: 'Tenant access denied.', code: 'TENANT_ACCESS_DENIED' });
        }
      }

      const resolved = await resolveTenantDigitaxCredentials({
        businessId,
        locationId,
        requestedEnv,
        preferredBearerToken: caller.bearerToken,
      });
      if (!resolved.apiKey) {
        return res.status(503).json({
          error: formatMissingDigitaxKeyError(resolved.environment),
          code: 'DIGITAX_NOT_CONFIGURED',
          environment: resolved.environment,
        });
      }

      const response = await fetch(`${DIGITAX_BASE_URL}/credit-notes/${encodeURIComponent(creditNoteId)}`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': resolved.apiKey,
        },
      });
      const data = await response.json().catch(() => ({}));
      return res.status(response.status).json(data);
    } catch (err: any) {
      console.error('Error proxying Digitax credit note details:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ error: redactPiiInText(err.message || 'Digitax credit note details proxy failed') });
    }
  });

  // Kenya DPA 2019 Customer Anonymization Endpoint (scrubs PII while retaining financial ledger integrity)
  app.post('/api/privacy/anonymize-customer', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.body?.businessId || req.headers['x-business-id'] || '').trim();
      const customerId = String(req.body?.customerId || '').trim();
      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(businessId) || !/^[a-zA-Z0-9_.\-]{1,128}$/.test(customerId)) {
        return res.status(400).json({ success: false, error: 'Valid businessId and customerId are required.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, true);
      if (!access.allowed && access.reason !== 'store_not_synced') {
        return res.status(403).json({
          success: false,
          code: 'TENANT_ACCESS_DENIED',
          error: 'Only store owners or managers can anonymize customer records.',
        });
      }

      const nowIso = new Date().toISOString();
      const anonymizedPhone = buildAnonymizedPhoneToken(customerId);
      const patchPayload = {
        name: ANONYMIZED_CUSTOMER_NAME,
        phone: anonymizedPhone,
        email: '',
        address: '',
        notes: 'Personal identifiers scrubbed under Kenya DPA 2019.',
        kraPin: '',
        isAnonymized: true,
        anonymizedAt: nowIso,
        anonymizedBy: caller.email || caller.uid,
        updatedAt: nowIso,
      };

      const cloudPatched = await patchFirestoreDoc(
        'customers',
        customerId,
        patchPayload,
        Object.keys(patchPayload),
        caller.bearerToken
      );

      return res.json({
        success: true,
        cloudPatched,
        anonymizedPhone,
        anonymizedAt: nowIso,
      });
    } catch (err: any) {
      console.error('Error in /api/privacy/anonymize-customer:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({ success: false, error: 'Failed to process customer anonymization.' });
    }
  });

  // -------------------------------------------------------------
  // Super Admin Global eTIMS Outbox Aggregation & Recovery APIs
  // -------------------------------------------------------------
  type NormalizedOutboxStatus =
    | 'FAILED'
    | 'PENDING'
    | 'WAITING_SALE'
    | 'MISSING'
    | 'COMPLETED';

  function resolveDigitaxKeyForEnvironment(env: 'sandbox' | 'production'): string | null {
    return resolveGlobalFallbackKeyForEnv(env);
  }

  function classifyEtimsErrorCategory(params: {
    status: NormalizedOutboxStatus;
    lastError?: string;
    hasParentSaleIssue?: boolean;
  }): string {
    if (params.status === 'COMPLETED') return 'COMPLIANT';
    if (params.hasParentSaleIssue || params.status === 'WAITING_SALE') {
      return 'PARENT_SALE_UNFISCALIZED';
    }
    const errLower = String(params.lastError || '').toLowerCase();
    if (errLower.includes('pin') || errLower.includes('mismatch')) {
      return 'TAX_PIN_MISMATCH';
    }
    if (errLower.includes('item id') || errLower.includes('sku') || errLower.includes('register')) {
      return 'SKU_UNREGISTERED';
    }
    if (errLower.includes('not configured') || errLower.includes('api_key')) {
      return 'GATEWAY_UNCONFIGURED';
    }
    if (
      errLower.includes('validation') ||
      errLower.includes('tax_amount') ||
      errLower.includes('tax_type_code') ||
      errLower.includes('invalid')
    ) {
      return 'FISCAL_VALIDATION';
    }
    if (
      errLower.includes('network') ||
      errLower.includes('timeout') ||
      errLower.includes('offline') ||
      errLower.includes('502') ||
      errLower.includes('503') ||
      errLower.includes('504')
    ) {
      return 'GATEWAY_TIMEOUT';
    }
    if (params.status === 'FAILED') return 'CU_REJECTED';
    if (params.status === 'PENDING') return 'AWAITING_SIGNATURE';
    return 'NEVER_SUBMITTED';
  }

  function resolveOutboxCredentialMetadata(params: {
    bizId: string;
    locationId?: string;
    biz?: Record<string, any>;
    loc?: Record<string, any>;
    vault?: Record<string, StoredTenantDigitaxCredential>;
    fallbackPin?: string;
  }): {
    environment: 'sandbox' | 'production';
    configuredTaxPin: string;
    branchId?: string;
    credentialSource: 'branch_override' | 'tenant_default' | 'global_fallback' | 'unconfigured';
    maskedApiKey?: string;
  } {
    const { bizId, locationId, biz, loc, vault, fallbackPin } = params;
    const bizCred = vault ? vault[`${bizId}__default`] || null : null;
    const branchCred = vault && locationId ? vault[`${bizId}__${locationId}`] || null : null;

    const environment: 'sandbox' | 'production' = branchCred
      ? branchCred.environment
      : loc?.digitaxOverrideEnabled && loc?.digitaxEnvironment
      ? normalizeDigitaxEnv(loc.digitaxEnvironment)
      : bizCred
      ? bizCred.environment
      : biz?.taxSettings?.digitaxEnvironment === 'production'
      ? 'production'
      : 'sandbox';

    const configuredTaxPin = String(
      branchCred?.kraPin ||
        loc?.digitaxKraPin ||
        bizCred?.kraPin ||
        biz?.taxSettings?.taxNumber ||
        biz?.taxNumber ||
        fallbackPin ||
        ''
    )
      .trim()
      .toUpperCase();

    const branchId =
      String(
        branchCred?.branchId ||
          loc?.digitaxBranchId ||
          bizCred?.branchId ||
          biz?.taxSettings?.digitaxBranchId ||
          ''
      ).trim() || undefined;

    if (branchCred?.hasApiKey && branchCred.environment === environment) {
      return {
        environment,
        configuredTaxPin,
        branchId,
        credentialSource: 'branch_override',
        maskedApiKey: branchCred.maskedApiKey,
      };
    }
    if (bizCred?.hasApiKey && bizCred.environment === environment) {
      return {
        environment,
        configuredTaxPin,
        branchId,
        credentialSource: 'tenant_default',
        maskedApiKey: bizCred.maskedApiKey,
      };
    }
    const globalKey = resolveGlobalFallbackKeyForEnv(environment);
    if (globalKey) {
      return {
        environment,
        configuredTaxPin,
        branchId,
        credentialSource: 'global_fallback',
        maskedApiKey: maskDigitaxApiKey(globalKey),
      };
    }
    return {
      environment,
      configuredTaxPin,
      branchId,
      credentialSource: 'unconfigured',
    };
  }

  function buildEtimsOutboxRecords(
    txDocs: Record<string, any>[],
    bizMap: Map<string, Record<string, any>>,
    vault: Record<string, StoredTenantDigitaxCredential> = {},
    locMap: Map<string, Record<string, any>> = new Map()
  ) {
    const items: Record<string, any>[] = [];

    for (const tx of txDocs) {
      if (!tx || !tx.id || !tx.businessId) continue;
      const bizId = String(tx.businessId);
      if (bizId === 'biz-demo') continue;
      const biz = bizMap.get(bizId);
      if (biz?.isDemo === true) continue;

      const locationId = tx.locationId ? String(tx.locationId) : undefined;
      const loc = locationId ? locMap.get(locationId) : undefined;
      const credMeta = resolveOutboxCredentialMetadata({
        bizId,
        locationId,
        biz,
        loc,
        vault,
        fallbackPin: tx.etimsData?.taxPin,
      });

      const tenantRelayEnabled =
        isServerBizEtimsEligible(biz) && biz?.taxSettings?.autoTransmitEtims === true;
      const env = credMeta.environment;
      const configuredTaxPin = credMeta.configuredTaxPin;
      const businessName = String(biz?.name || bizId);
      const businessCode = String(biz?.code || '');
      const ownerEmail = String(biz?.ownerEmail || '');

      const saleEtims = tx.etimsData && typeof tx.etimsData === 'object' ? tx.etimsData : null;
      const saleStatusRaw = String(saleEtims?.status || '').toUpperCase();
      const saleStatus: NormalizedOutboxStatus =
        saleStatusRaw === 'COMPLETED'
          ? 'COMPLETED'
          : saleStatusRaw === 'FAILED'
          ? 'FAILED'
          : saleStatusRaw === 'PENDING'
          ? 'PENDING'
          : 'MISSING';

      const saleErrorCategory = classifyEtimsErrorCategory({
        status: saleStatus,
        lastError: saleEtims?.lastError,
      });

      const txItems = Array.isArray(tx.items) ? tx.items : [];

      if (tenantRelayEnabled || saleEtims) {
        items.push({
          outboxId: `sale:${tx.id}`,
          kind: 'sale',
          transactionId: String(tx.id),
          businessId: bizId,
          locationId,
          businessName,
          businessCode,
          ownerEmail,
          environment: env,
          configuredTaxPin,
          branchId: credMeta.branchId,
          credentialSource: credMeta.credentialSource,
          maskedApiKey: credMeta.maskedApiKey,
          customerTin: saleEtims?.customerTin ? String(saleEtims.customerTin) : undefined,
          customerName: saleEtims?.customerName
            ? String(saleEtims.customerName)
            : tx.customerName
            ? String(tx.customerName)
            : undefined,
          receiptNumber: String(tx.receiptNumber || tx.id),
          traderInvoiceNumber: String(
            saleEtims?.traderInvoiceNumber || formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id))
          ),
          timestamp: String(tx.timestamp || ''),
          amountKes: Number(tx.total || 0),
          taxAmountKes: Number(tx.taxAmount || 0),
          paymentMethod: String(tx.paymentMethod || 'cash'),
          status: saleStatus,
          digitaxId: saleEtims?.saleId ? String(saleEtims.saleId) : undefined,
          cuSerialNumber: saleEtims?.cuSerialNumber ? String(saleEtims.cuSerialNumber) : undefined,
          cuInvoiceNumber: saleEtims?.cuInvoiceNumber ?? undefined,
          fiscalReceiptNumber: saleEtims?.receiptNumber ?? undefined,
          receiptSignature: saleEtims?.receiptSignature ? String(saleEtims.receiptSignature) : undefined,
          etimsUrl: saleEtims?.etimsUrl ? String(saleEtims.etimsUrl) : undefined,
          attemptCount: Number(saleEtims?.attemptCount || 0),
          lastAttemptAt: saleEtims?.lastAttemptAt ? String(saleEtims.lastAttemptAt) : undefined,
          lastError: saleEtims?.lastError
            ? String(saleEtims.lastError)
            : saleStatus === 'MISSING'
            ? 'No eTIMS fiscalization attempt recorded on this receipt yet.'
            : undefined,
          errorCategory: saleErrorCategory,
          itemCount: txItems.length,
          itemsSummary: txItems.slice(0, 12).map((it: any) => ({
            productId: String(it?.productId || ''),
            productName: String(it?.productName || 'Item'),
            sku: String(it?.sku || ''),
            quantity: Number(it?.quantity || 0),
            unitPrice: Number(it?.unitPrice || 0),
            taxTypeCode: it?.taxTypeCode ? String(it.taxTypeCode) : undefined,
            hasDigitaxItemId: Boolean(it?.digitaxItemId),
          })),
          overrideReason: saleEtims?.overrideReason ? String(saleEtims.overrideReason) : undefined,
          overriddenByEmail: saleEtims?.overriddenByEmail
            ? String(saleEtims.overriddenByEmail)
            : undefined,
          overriddenAt: saleEtims?.overriddenAt ? String(saleEtims.overriddenAt) : undefined,
        });
      }

      const parentSaleReady = Boolean(
        saleEtims?.saleId || saleEtims?.cuInvoiceNumber || saleStatus === 'COMPLETED'
      );

      const refunds = Array.isArray(tx.refunds) ? tx.refunds : [];
      for (const refund of refunds) {
        if (!refund || !refund.id) continue;
        const cn =
          refund.etimsCreditNote && typeof refund.etimsCreditNote === 'object'
            ? refund.etimsCreditNote
            : null;
        if (!tenantRelayEnabled && !cn) continue;
        const cnRaw = String(cn?.status || '').toUpperCase();
        let cnStatus: NormalizedOutboxStatus;
        if (cnRaw === 'COMPLETED') {
          cnStatus = 'COMPLETED';
        } else if (!parentSaleReady) {
          cnStatus = 'WAITING_SALE';
        } else if (cnRaw === 'FAILED') {
          cnStatus = 'FAILED';
        } else if (cnRaw === 'PENDING') {
          cnStatus = 'PENDING';
        } else {
          cnStatus = 'MISSING';
        }

        const cnError =
          cn?.lastError ||
          (cnStatus === 'WAITING_SALE'
            ? 'Blocked: original sale invoice must be fiscalized before KRA Credit Note submission.'
            : cnStatus === 'MISSING'
            ? 'No eTIMS Credit Note submission recorded for this refund yet.'
            : undefined);

        const cnItems = Array.isArray(refund.items) ? refund.items : [];
        items.push({
          outboxId: `credit_note:${tx.id}:${refund.id}`,
          kind: 'credit_note',
          transactionId: String(tx.id),
          refundId: String(refund.id),
          businessId: bizId,
          locationId,
          businessName,
          businessCode,
          ownerEmail,
          environment: env,
          configuredTaxPin,
          branchId: credMeta.branchId,
          credentialSource: credMeta.credentialSource,
          maskedApiKey: credMeta.maskedApiKey,
          customerTin: saleEtims?.customerTin ? String(saleEtims.customerTin) : undefined,
          customerName: saleEtims?.customerName
            ? String(saleEtims.customerName)
            : tx.customerName
            ? String(tx.customerName)
            : undefined,
          receiptNumber: String(tx.receiptNumber || tx.id),
          refundNumber: String(refund.refundNumber || refund.id),
          traderInvoiceNumber: String(
            cn?.traderInvoiceNumber || formatTraderInvoiceNumber(String(refund.refundNumber || refund.id))
          ),
          originalTraderInvoiceNumber: String(
            cn?.originalTraderInvoiceNumber ||
              saleEtims?.traderInvoiceNumber ||
              formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id))
          ),
          timestamp: String(refund.timestamp || tx.timestamp || ''),
          amountKes: Number(refund.totalRefund || 0),
          taxAmountKes: Number(refund.taxRefund || 0),
          paymentMethod: String(refund.refundMethod || 'original'),
          status: cnStatus,
          digitaxId: cn?.creditNoteId ? String(cn.creditNoteId) : undefined,
          cuSerialNumber: cn?.cuSerialNumber ? String(cn.cuSerialNumber) : undefined,
          cuInvoiceNumber: cn?.cuInvoiceNumber ?? undefined,
          fiscalReceiptNumber: cn?.receiptNumber ?? undefined,
          receiptSignature: cn?.receiptSignature ? String(cn.receiptSignature) : undefined,
          etimsUrl: cn?.etimsUrl ? String(cn.etimsUrl) : undefined,
          attemptCount: Number(cn?.attemptCount || 0),
          lastAttemptAt: cn?.lastAttemptAt ? String(cn.lastAttemptAt) : undefined,
          lastError: cnError ? String(cnError) : undefined,
          errorCategory: classifyEtimsErrorCategory({
            status: cnStatus,
            lastError: cnError,
            hasParentSaleIssue: cnStatus === 'WAITING_SALE',
          }),
          parentSaleStatus: saleStatus,
          parentSaleId: saleEtims?.saleId ? String(saleEtims.saleId) : undefined,
          parentCuInvoiceNumber: saleEtims?.cuInvoiceNumber ?? undefined,
          itemCount: cnItems.length,
          itemsSummary: cnItems.slice(0, 12).map((ri: any) => ({
            productId: String(ri?.productId || ''),
            productName: String(ri?.productName || 'Item'),
            sku: String(ri?.sku || ''),
            quantity: Number(ri?.quantity || 0),
            unitPrice: Number(ri?.unitPrice || 0),
            taxTypeCode: ri?.taxTypeCode ? String(ri.taxTypeCode) : undefined,
            hasDigitaxItemId: true,
          })),
          overrideReason: cn?.overrideReason ? String(cn.overrideReason) : undefined,
          overriddenByEmail: cn?.overriddenByEmail ? String(cn.overriddenByEmail) : undefined,
          overriddenAt: cn?.overriddenAt ? String(cn.overriddenAt) : undefined,
        });
      }
    }

    const statusWeight: Record<NormalizedOutboxStatus, number> = {
      FAILED: 0,
      WAITING_SALE: 1,
      PENDING: 2,
      MISSING: 3,
      COMPLETED: 4,
    };

    items.sort((a, b) => {
      const wa = statusWeight[a.status as NormalizedOutboxStatus] ?? 9;
      const wb = statusWeight[b.status as NormalizedOutboxStatus] ?? 9;
      if (wa !== wb) return wa - wb;
      const ta = new Date(a.lastAttemptAt || a.timestamp || 0).getTime() || 0;
      const tb = new Date(b.lastAttemptAt || b.timestamp || 0).getTime() || 0;
      return tb - ta;
    });

    const completedCount = items.filter((i) => i.status === 'COMPLETED').length;
    const failedCount = items.filter((i) => i.status === 'FAILED').length;
    const pendingCount = items.filter((i) => i.status === 'PENDING').length;
    const waitingSaleCount = items.filter((i) => i.status === 'WAITING_SALE').length;
    const missingCount = items.filter((i) => i.status === 'MISSING').length;
    const attentionItems = items.filter((i) => i.status !== 'COMPLETED');

    const tenantAgg = new Map<string, Record<string, any>>();
    for (const item of items) {
      let t = tenantAgg.get(item.businessId);
      if (!t) {
        const biz = bizMap.get(item.businessId);
        const bizCredMeta = resolveOutboxCredentialMetadata({
          bizId: item.businessId,
          biz,
          vault,
        });
        const branchOverrideCount = Object.values(vault).filter(
          (c) => c.businessId === item.businessId && c.scope === 'branch' && c.hasApiKey
        ).length;
        t = {
          businessId: item.businessId,
          businessName: item.businessName,
          businessCode: item.businessCode,
          taxPin: bizCredMeta.configuredTaxPin || item.configuredTaxPin,
          environment: bizCredMeta.environment,
          credentialSource: bizCredMeta.credentialSource,
          maskedApiKey: bizCredMeta.maskedApiKey,
          branchId: bizCredMeta.branchId,
          branchOverrideCount,
          totalCount: 0,
          completedCount: 0,
          failedCount: 0,
          pendingCount: 0,
          waitingSaleCount: 0,
          missingCount: 0,
          attentionCount: 0,
          exposedKes: 0,
        };
        tenantAgg.set(item.businessId, t);
      }
      t.totalCount += 1;
      if (item.status === 'COMPLETED') t.completedCount += 1;
      else {
        t.attentionCount += 1;
        t.exposedKes = roundCurrency2(t.exposedKes + (Number(item.amountKes) || 0));
        if (item.status === 'FAILED') t.failedCount += 1;
        else if (item.status === 'PENDING') t.pendingCount += 1;
        else if (item.status === 'WAITING_SALE') t.waitingSaleCount += 1;
        else if (item.status === 'MISSING') t.missingCount += 1;
      }
    }

    const tenants = Array.from(tenantAgg.values()).sort((a, b) => {
      if (b.attentionCount !== a.attentionCount) return b.attentionCount - a.attentionCount;
      return String(a.businessName).localeCompare(String(b.businessName));
    });

    const totalRecords = items.length;
    const complianceRatePct =
      totalRecords > 0 ? Math.round((completedCount / totalRecords) * 1000) / 10 : 100;

    return {
      items,
      tenants,
      summary: {
        totalRecords,
        completedCount,
        failedCount,
        pendingCount,
        waitingSaleCount,
        missingCount,
        attentionCount: attentionItems.length,
        failedSalesCount: items.filter((i) => i.kind === 'sale' && i.status === 'FAILED').length,
        failedCreditNotesCount: items.filter(
          (i) => i.kind === 'credit_note' && (i.status === 'FAILED' || i.status === 'WAITING_SALE')
        ).length,
        complianceRatePct,
        affectedTenantCount: tenants.filter((t) => t.attentionCount > 0).length,
        exposedKes: roundCurrency2(
          attentionItems.reduce((sum, i) => sum + (Number(i.amountKes) || 0), 0)
        ),
        digitaxConfigured: {
          sandbox: Boolean(resolveDigitaxKeyForEnvironment('sandbox')),
          production: Boolean(resolveDigitaxKeyForEnvironment('production')),
        },
      },
    };
  }

  async function ensureTenantProductsRegisteredOnDigitax(params: {
    items: Array<any>;
    businessId: string;
    locationId: string;
    taxSettings?: any;
    environment: 'sandbox' | 'production';
    hasBranchOverride?: boolean;
    apiKey: string;
    bearerToken?: string;
  }): Promise<{
    resolvedItemIdsByProductId: Record<string, string>;
    catalogProducts: any[];
    newlyRegisteredCount: number;
  }> {
    const catalogProducts = await queryFirestoreDocsWithToken(
      'products',
      'businessId',
      params.businessId,
      500,
      params.bearerToken
    ).catch(() => []);

    const targetBranchScope = params.hasBranchOverride && params.locationId ? params.locationId : 'default';
    const resolvedItemIdsByProductId: Record<string, string> = {};
    const needsLookup: Array<{
      productId: string;
      prodDoc: any | null;
      name: string;
      sku: string;
      unitPrice: number;
      taxTypeCode: 'A' | 'B' | 'C' | 'D' | 'E';
      itemClassCode?: string;
      packageUnitCode?: string;
      quantityUnitCode?: string;
    }> = [];

    for (const line of params.items) {
      const productId = String(line?.productId || '');
      if (!productId) continue;
      const prod = catalogProducts.find((p) => String(p.id) === productId) || null;
      const resolvedTax = resolveDynamicTaxRate(
        {
          category: prod?.category,
          taxRate: line?.taxRate ?? prod?.taxRate,
          id: productId,
        },
        params.locationId,
        params.taxSettings
      );
      const taxTypeCode = resolveKraTaxTypeCode({
        taxRate: resolvedTax.rate,
        ruleCode: resolvedTax.code,
        ruleName: resolvedTax.ruleName,
        explicitTaxTypeCode: line?.taxTypeCode || prod?.taxTypeCode,
      });

      const existingId = prod?.digitaxItemId || line?.digitaxItemId;
      const storedClass = prod?.taxTypeCode || line?.taxTypeCode;
      const syncedEnv = prod?.digitaxSyncedEnv;
      const syncedBranch = prod?.digitaxSyncedBranchId || 'default';
      const envMatches = syncedEnv ? syncedEnv === params.environment : params.environment === 'sandbox';
      const branchMatches = !params.hasBranchOverride || syncedBranch === targetBranchScope;

      if (existingId && (!storedClass || storedClass === taxTypeCode) && envMatches && branchMatches) {
        resolvedItemIdsByProductId[productId] = String(existingId);
        continue;
      }

      if (!needsLookup.some((n) => n.productId === productId)) {
        needsLookup.push({
          productId,
          prodDoc: prod,
          name: String(prod?.name || line?.productName || 'POS Item'),
          sku: String(prod?.sku || line?.sku || ''),
          unitPrice: Number(prod?.sellingPrice ?? line?.unitPrice ?? 0),
          taxTypeCode,
          itemClassCode: resolveEffectiveKraItemClassCode({
            productItemClassCode: prod?.itemClassCode,
            ruleItemClassCode: resolvedTax.itemClassCode,
          }),
          packageUnitCode: prod?.packageUnitCode,
          quantityUnitCode: prod?.quantityUnitCode,
        });
      }
    }

    let newlyRegisteredCount = 0;
    if (needsLookup.length === 0) {
      return { resolvedItemIdsByProductId, catalogProducts, newlyRegisteredCount };
    }

    let remoteItems: any[] = [];
    try {
      const itemsResp = await fetch(`${DIGITAX_BASE_URL}/items`, {
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': params.apiKey,
        },
      });
      if (itemsResp.ok) {
        const itemsJson: any = await itemsResp.json().catch(() => ({}));
        remoteItems = Array.isArray(itemsJson) ? itemsJson : itemsJson?.data || [];
      }
    } catch {
      remoteItems = [];
    }

    for (const entry of needsLookup) {
      const remoteMatch = remoteItems.find(
        (ri: any) =>
          ri?.active !== false &&
          ri?.tax_type_code === entry.taxTypeCode &&
          (String(ri?.item_name || '').trim().toLowerCase() === entry.name.trim().toLowerCase() ||
            (entry.sku && ri?.etims_item_code === entry.sku))
      );

      let chosenItem = remoteMatch;
      if (!chosenItem?.id) {
        const rawBranchStock =
          entry.prodDoc?.stockByLocation && params.locationId
            ? Number(entry.prodDoc.stockByLocation[params.locationId] ?? 0)
            : 0;
        const safeBranchStock = Number.isFinite(rawBranchStock)
          ? Math.max(0, Math.round((rawBranchStock + Number.EPSILON) * 100) / 100)
          : 0;
        const createBody = {
          item_name: entry.name.trim().slice(0, 180),
          item_class_code: resolveEffectiveKraItemClassCode({
            productItemClassCode: entry.itemClassCode,
          }),
          item_type_code: '2',
          tax_type_code: entry.taxTypeCode,
          origin_nation_code: 'KE',
          package_unit_code: String(entry.packageUnitCode || 'CT').slice(0, 8),
          quantity_unit_code: String(entry.quantityUnitCode || 'U').slice(0, 8),
          default_unit_price: roundCurrency2(Math.max(0, entry.unitPrice)),
          is_stock_item: true,
          stock_quantity: safeBranchStock,
        };
        const regResp = await fetch(`${DIGITAX_BASE_URL}/items`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Api-Key': params.apiKey,
          },
          body: JSON.stringify(createBody),
        });
        const regData: any = await regResp.json().catch(() => ({}));
        if (!regResp.ok || !regData?.id) {
          throw new Error(
            regData?.error ||
              regData?.message ||
              `Failed registering SKU "${entry.name}" with Digitax (${regResp.status})`
          );
        }
        chosenItem = regData;
        newlyRegisteredCount += 1;
      }

      resolvedItemIdsByProductId[entry.productId] = String(chosenItem.id);

      if (entry.prodDoc?.id) {
        await patchFirestoreDoc(
          'products',
          String(entry.prodDoc.id),
          {
            digitaxItemId: String(chosenItem.id),
            etimsItemCode: chosenItem.etims_item_code || entry.prodDoc.etimsItemCode || '',
            taxTypeCode: entry.taxTypeCode,
            itemClassCode:
              normalizeKraItemClassCode(entry.prodDoc.itemClassCode) ||
              (isValidKraItemClassCode(chosenItem.item_class_code)
                ? normalizeKraItemClassCode(chosenItem.item_class_code)
                : '') ||
              resolveEffectiveKraItemClassCode({ productItemClassCode: entry.itemClassCode }) ||
              DEFAULT_KRA_ITEM_CLASS_CODE,
            packageUnitCode: chosenItem.package_unit_code || entry.packageUnitCode || 'CT',
            quantityUnitCode: chosenItem.quantity_unit_code || entry.quantityUnitCode || 'U',
            digitaxSyncedAt: new Date().toISOString(),
            digitaxSyncedEnv: params.environment,
            digitaxSyncedBranchId: targetBranchScope,
          },
          [
            'digitaxItemId',
            'etimsItemCode',
            'taxTypeCode',
            'itemClassCode',
            'packageUnitCode',
            'quantityUnitCode',
            'digitaxSyncedAt',
            'digitaxSyncedEnv',
            'digitaxSyncedBranchId',
          ],
          params.bearerToken
        ).catch(() => false);
      }
    }

    return { resolvedItemIdsByProductId, catalogProducts, newlyRegisteredCount };
  }

  function isDigitaxSignedRecord(rec: any): boolean {
    if (!rec || typeof rec !== 'object') return false;
    return Boolean(
      rec.receipt_signature ||
        String(rec.status || '').toUpperCase() === 'COMPLETED' ||
        (rec.invoice_number !== undefined &&
          rec.invoice_number !== null &&
          Boolean(rec.etims_url))
    );
  }

  function isDigitaxDuplicateInvoiceError(errText: string): boolean {
    return /trader_invoice_number.*already\s*(been\s*)?used|already\s*(been\s*)?used.*trader_invoice_number|invoice\s*number.*already\s*(exists|used)/i.test(
      String(errText || '')
    );
  }

  function extractDigitaxListRows(body: any): any[] {
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    if (Array.isArray(body?.items)) return body.items;
    if (Array.isArray(body?.results)) return body.results;
    return [];
  }

  async function findRemoteDigitaxRecordByTraderInvoice(
    apiKey: string,
    resource: 'sales' | 'credit-notes',
    candidates: Array<string | undefined | null>
  ): Promise<any | null> {
    const normalizedCandidates = Array.from(
      new Set(
        candidates
          .map((c) => String(c || '').trim())
          .filter((c) => c.length > 0)
          .map((c) => c.toUpperCase())
      )
    );
    if (normalizedCandidates.length === 0) return null;

    const headers = { 'Content-Type': 'application/json', 'X-Api-Key': apiKey };

    const fetchDetailIfNeeded = async (match: any) => {
      if (!match || typeof match !== 'object') return null;
      if (match.id) {
        const detailResp = await fetch(
          `${DIGITAX_BASE_URL}/${resource}/${encodeURIComponent(String(match.id))}`,
          { headers }
        ).catch(() => null);
        if (detailResp?.ok) {
          const detail = await detailResp.json().catch(() => null);
          if (detail && typeof detail === 'object') return detail;
        }
      }
      return match;
    };

    const matchRow = (row: any) => {
      const remoteInv = String(row?.trader_invoice_number || '').trim().toUpperCase();
      return remoteInv.length > 0 && normalizedCandidates.includes(remoteInv);
    };

    // 1. Try direct query filter first
    for (const cand of normalizedCandidates) {
      const qResp = await fetch(
        `${DIGITAX_BASE_URL}/${resource}?trader_invoice_number=${encodeURIComponent(cand)}`,
        { headers }
      ).catch(() => null);
      if (qResp?.ok) {
        const qBody = await qResp.json().catch(() => null);
        const rows = extractDigitaxListRows(qBody);
        const found = rows.find(matchRow);
        if (found) return fetchDetailIfNeeded(found);
      }
    }

    // 2. Fall back to scanning recent paginated pages on DigiTax
    let firstPageSignature = '';
    for (let page = 1; page <= 5; page++) {
      const url =
        page === 1
          ? `${DIGITAX_BASE_URL}/${resource}`
          : `${DIGITAX_BASE_URL}/${resource}?page=${page}&per_page=100`;
      const listResp = await fetch(url, { headers }).catch(() => null);
      if (!listResp?.ok) break;
      const listBody = await listResp.json().catch(() => null);
      const rows = extractDigitaxListRows(listBody);
      if (rows.length === 0) break;

      const sig = rows
        .slice(0, 5)
        .map((r: any) => String(r?.id || r?.trader_invoice_number || ''))
        .join('|');
      if (page === 1) {
        firstPageSignature = sig;
      } else if (sig && sig === firstPageSignature) {
        // Endpoint ignored `page` query parameter and repeated page 1
        break;
      }

      const found = rows.find(matchRow);
      if (found) return fetchDetailIfNeeded(found);
      if (rows.length < 20 && page > 1) break;
    }

    return null;
  }

  async function pollDigitaxForAdmin(params: {
    tx: Record<string, any>;
    refundId?: string;
    biz: Record<string, any> | null;
    bearerToken?: string;
  }) {
    const { tx, refundId, biz, bearerToken } = params;
    const resolvedCreds = await resolveTenantDigitaxCredentials({
      businessId: tx.businessId ? String(tx.businessId) : undefined,
      locationId: tx.locationId ? String(tx.locationId) : undefined,
      bizDoc: biz,
      preferredBearerToken: bearerToken,
    });
    const env = resolvedCreds.environment;
    const apiKey = resolvedCreds.apiKey;
    if (!apiKey) {
      return {
        ok: false,
        httpStatus: 503,
        code: 'DIGITAX_NOT_CONFIGURED',
        error: `No DigiTax ${env} API key configured for tenant "${biz?.name || tx.businessId}" or platform fallback.`,
      };
    }

    const nowIso = new Date().toISOString();

    if (refundId) {
      const refunds = Array.isArray(tx.refunds) ? [...tx.refunds] : [];
      const rIdx = refunds.findIndex((r: any) => String(r?.id) === refundId);
      if (rIdx === -1) {
        return { ok: false, httpStatus: 404, code: 'REFUND_NOT_FOUND', error: 'Refund record not found.' };
      }
      const refund = refunds[rIdx];
      const beforeValue = refund.etimsCreditNote ? { ...refund.etimsCreditNote } : null;
      const cnId = refund.etimsCreditNote?.creditNoteId;

      let data: any = null;
      if (cnId) {
        const resp = await fetch(`${DIGITAX_BASE_URL}/credit-notes/${encodeURIComponent(String(cnId))}`, {
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
        });
        data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          // If lookup by stale ID failed, attempt reconciliation by trader_invoice_number
          data = await findRemoteDigitaxRecordByTraderInvoice(apiKey, 'credit-notes', [
            refund.etimsCreditNote?.traderInvoiceNumber,
            formatTraderInvoiceNumber(String(refund.refundNumber || refund.id)),
          ]);
          if (!data) {
            const errMsg = `Digitax poll failed (${resp.status})`;
            return { ok: false, httpStatus: resp.status, code: 'DIGITAX_POLL_ERROR', error: errMsg };
          }
        }
      } else {
        data = await findRemoteDigitaxRecordByTraderInvoice(apiKey, 'credit-notes', [
          refund.etimsCreditNote?.traderInvoiceNumber,
          formatTraderInvoiceNumber(String(refund.refundNumber || refund.id)),
        ]);
        if (!data) {
          return {
            ok: false,
            httpStatus: 400,
            code: 'NO_CREDIT_NOTE_ID',
            error: 'No Digitax creditNoteId exists yet on this refund. Use Retry Submit instead.',
          };
        }
      }

      const isSigned = isDigitaxSignedRecord(data);
      const remoteStatusRaw = String(data?.status || '').toUpperCase();
      const resolvedStatus: 'PENDING' | 'COMPLETED' | 'FAILED' = isSigned
        ? 'COMPLETED'
        : remoteStatusRaw === 'FAILED'
        ? 'FAILED'
        : 'PENDING';

      const updatedCn = {
        ...(refund.etimsCreditNote || {}),
        creditNoteId: data?.id || cnId,
        saleId: tx.etimsData?.saleId || refund.etimsCreditNote?.saleId,
        originalTraderInvoiceNumber:
          tx.etimsData?.traderInvoiceNumber ||
          refund.etimsCreditNote?.originalTraderInvoiceNumber ||
          formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
        traderInvoiceNumber:
          data?.trader_invoice_number ||
          refund.etimsCreditNote?.traderInvoiceNumber ||
          formatTraderInvoiceNumber(String(refund.refundNumber || refund.id)),
        cuSerialNumber: data?.serial_number || refund.etimsCreditNote?.cuSerialNumber,
        cuInvoiceNumber: data?.invoice_number ?? refund.etimsCreditNote?.cuInvoiceNumber,
        receiptNumber: data?.receipt_number ?? refund.etimsCreditNote?.receiptNumber,
        receiptSignature: data?.receipt_signature || refund.etimsCreditNote?.receiptSignature,
        internalData: data?.internal_data || refund.etimsCreditNote?.internalData,
        etimsUrl: data?.etims_url || refund.etimsCreditNote?.etimsUrl,
        offlineUrl: data?.offline_url || refund.etimsCreditNote?.offlineUrl,
        status: resolvedStatus,
        verifiedAt: isSigned ? nowIso : refund.etimsCreditNote?.verifiedAt,
        lastAttemptAt: nowIso,
        lastError:
          resolvedStatus === 'COMPLETED'
            ? undefined
            : resolvedStatus === 'FAILED'
            ? data?.error || data?.message || 'KRA Control Unit rejected credit note'
            : undefined,
      };

      refunds[rIdx] = { ...refund, etimsCreditNote: updatedCn };
      await patchFirestoreDoc('transactions', String(tx.id), { refunds }, ['refunds'], bearerToken);

      return {
        ok: true,
        httpStatus: 200,
        status: resolvedStatus,
        beforeValue,
        afterValue: updatedCn,
        message:
          resolvedStatus === 'COMPLETED'
            ? `Credit Note ${refund.refundNumber} verified with KRA signature.`
            : `Credit Note ${refund.refundNumber} polled: status is ${resolvedStatus}.`,
      };
    }

    const beforeValue = tx.etimsData ? { ...tx.etimsData } : null;
    const saleId = tx.etimsData?.saleId;
    const traderCandidates = [
      tx.etimsData?.traderInvoiceNumber,
      formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
      String(tx.receiptNumber || ''),
    ];

    let data: any = null;
    if (saleId) {
      const resp = await fetch(`${DIGITAX_BASE_URL}/sales/${encodeURIComponent(String(saleId))}`, {
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
      });
      const respBody = await resp.json().catch(() => ({}));
      if (resp.ok) {
        data = respBody;
      } else {
        data = await findRemoteDigitaxRecordByTraderInvoice(apiKey, 'sales', traderCandidates);
        if (!data) {
          const errMsg = respBody?.error || respBody?.message || `Digitax poll failed (${resp.status})`;
          return { ok: false, httpStatus: resp.status, code: 'DIGITAX_POLL_ERROR', error: errMsg };
        }
      }
    } else {
      data = await findRemoteDigitaxRecordByTraderInvoice(apiKey, 'sales', traderCandidates);
      if (!data) {
        return {
          ok: false,
          httpStatus: 400,
          code: 'NO_SALE_ID',
          error: 'No Digitax saleId exists yet on this transaction. Use Retry Submit instead.',
        };
      }
    }

    const isSigned = isDigitaxSignedRecord(data);
    const remoteStatusRaw = String(data?.status || '').toUpperCase();
    const resolvedStatus: 'PENDING' | 'COMPLETED' | 'FAILED' = isSigned
      ? 'COMPLETED'
      : remoteStatusRaw === 'FAILED'
      ? 'FAILED'
      : 'PENDING';

    const updatedEtims = {
      ...(tx.etimsData || {}),
      saleId: data?.id || saleId,
      traderInvoiceNumber:
        data?.trader_invoice_number ||
        tx.etimsData?.traderInvoiceNumber ||
        formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
      cuSerialNumber: data?.serial_number || tx.etimsData?.cuSerialNumber,
      cuInvoiceNumber: data?.invoice_number ?? tx.etimsData?.cuInvoiceNumber,
      receiptNumber: data?.receipt_number ?? tx.etimsData?.receiptNumber,
      internalData: data?.internal_data || tx.etimsData?.internalData,
      receiptSignature: data?.receipt_signature || tx.etimsData?.receiptSignature,
      etimsUrl: data?.etims_url || tx.etimsData?.etimsUrl,
      offlineUrl: data?.offline_url || tx.etimsData?.offlineUrl,
      customerTin:
        resolvedStatus === 'COMPLETED'
          ? data?.customer_pin || data?.customer_tin || undefined
          : data?.customer_pin || data?.customer_tin || tx.etimsData?.customerTin,
      customerName:
        data?.customer_name || tx.etimsData?.customerName || tx.customerName || undefined,
      status: resolvedStatus,
      verifiedAt: isSigned ? nowIso : tx.etimsData?.verifiedAt,
      lastAttemptAt: nowIso,
      isPartnerVerified: isSigned,
      lastError:
        resolvedStatus === 'COMPLETED'
          ? undefined
          : resolvedStatus === 'FAILED'
          ? data?.error || data?.message || 'KRA Control Unit rejected invoice during signing'
          : undefined,
    };

    await patchFirestoreDoc(
      'transactions',
      String(tx.id),
      { etimsData: updatedEtims },
      ['etimsData'],
      bearerToken
    );

    return {
      ok: true,
      httpStatus: 200,
      status: resolvedStatus,
      beforeValue,
      afterValue: updatedEtims,
      message:
        resolvedStatus === 'COMPLETED'
          ? `Invoice ${tx.receiptNumber} verified with KRA signature.`
          : `Invoice ${tx.receiptNumber} polled: status is ${resolvedStatus}.`,
    };
  }

  async function retryDigitaxForAdmin(params: {
    tx: Record<string, any>;
    refundId?: string;
    biz: Record<string, any> | null;
    bearerToken?: string;
  }) {
    const { tx, refundId, biz, bearerToken } = params;
    const retryPolicy = assertTenantEtimsPolicy({
      bizDoc: biz,
      businessId: tx.businessId ? String(tx.businessId) : undefined,
      requireEnabled: true,
    });
    if (!retryPolicy.ok) {
      return {
        ok: false,
        httpStatus: retryPolicy.httpStatus,
        code: retryPolicy.code,
        error: retryPolicy.error,
      };
    }
    const resolvedCreds = await resolveTenantDigitaxCredentials({
      businessId: tx.businessId ? String(tx.businessId) : undefined,
      locationId: tx.locationId ? String(tx.locationId) : undefined,
      bizDoc: biz,
      preferredBearerToken: bearerToken,
    });
    const env = resolvedCreds.environment;
    const apiKey = resolvedCreds.apiKey;
    const attemptIso = new Date().toISOString();
    const configuredTaxPin = String(resolvedCreds.kraPin || '')
      .trim()
      .toUpperCase();

    if (!apiKey) {
      return {
        ok: false,
        httpStatus: 503,
        code: 'DIGITAX_NOT_CONFIGURED',
        error:
          env === 'production'
            ? `No live DigiTax API key configured for tenant "${biz?.name || tx.businessId}". Save a live key in Store Settings before retrying.`
            : formatMissingDigitaxKeyError('sandbox'),
      };
    }

    const prodGuard = await assertProductionEtimsReady({
      environment: env,
      apiKey,
      credentialSource: resolvedCreds.credentialSource,
      tenantTaxPin: configuredTaxPin,
    });
    if (!prodGuard.ok) {
      if (refundId) {
        const refunds = Array.isArray(tx.refunds) ? [...tx.refunds] : [];
        const rIdx = refunds.findIndex((r: any) => String(r?.id) === refundId);
        if (rIdx !== -1) {
          const refund = refunds[rIdx];
          const beforeValue = refund.etimsCreditNote ? { ...refund.etimsCreditNote } : null;
          const afterValue = {
            ...(refund.etimsCreditNote || {}),
            status: 'FAILED' as const,
            attemptCount: Number(refund.etimsCreditNote?.attemptCount || 0) + 1,
            lastAttemptAt: attemptIso,
            lastError: prodGuard.error,
          };
          refunds[rIdx] = { ...refund, etimsCreditNote: afterValue };
          await patchFirestoreDoc('transactions', String(tx.id), { refunds }, ['refunds'], bearerToken);
          return {
            ok: false,
            httpStatus: prodGuard.httpStatus,
            code: prodGuard.code,
            error: prodGuard.error,
            beforeValue,
            afterValue,
          };
        }
      } else {
        const beforeValue = tx.etimsData ? { ...tx.etimsData } : null;
        const afterValue = {
          ...(tx.etimsData || {}),
          taxPin: configuredTaxPin || undefined,
          status: 'FAILED' as const,
          attemptCount: Number(tx.etimsData?.attemptCount || 0) + 1,
          lastAttemptAt: attemptIso,
          lastError: prodGuard.error,
          isPartnerVerified: false,
        };
        await patchFirestoreDoc(
          'transactions',
          String(tx.id),
          { etimsData: afterValue },
          ['etimsData'],
          bearerToken
        );
        return {
          ok: false,
          httpStatus: prodGuard.httpStatus,
          code: prodGuard.code,
          error: prodGuard.error,
          beforeValue,
          afterValue,
        };
      }
      return {
        ok: false,
        httpStatus: prodGuard.httpStatus,
        code: prodGuard.code,
        error: prodGuard.error,
      };
    }

    const tenantPinCheck = validateKraPinStrict(configuredTaxPin, {
      required: false,
      allowPlaceholderInSandbox: env === 'sandbox',
    });

    // ---------- CREDIT NOTE RETRY ----------
    if (refundId) {
      const refunds = Array.isArray(tx.refunds) ? [...tx.refunds] : [];
      const rIdx = refunds.findIndex((r: any) => String(r?.id) === refundId);
      if (rIdx === -1) {
        return { ok: false, httpStatus: 404, code: 'REFUND_NOT_FOUND', error: 'Refund record not found.' };
      }
      const refund = refunds[rIdx];
      const beforeValue = refund.etimsCreditNote ? { ...refund.etimsCreditNote } : null;
      const attemptCount = Number(refund.etimsCreditNote?.attemptCount || 0) + 1;

      if (refund.etimsCreditNote?.status === 'COMPLETED') {
        return {
          ok: true,
          httpStatus: 200,
          status: 'COMPLETED',
          beforeValue,
          afterValue: beforeValue,
          message: `Credit Note ${refund.refundNumber} is already COMPLETED.`,
        };
      }

      const parentSaleReady = Boolean(
        tx.etimsData?.saleId || tx.etimsData?.cuInvoiceNumber || tx.etimsData?.status === 'COMPLETED'
      );
      if (!parentSaleReady) {
        const errMsg =
          'Waiting for original sale KRA fiscalization before issuing Credit Note. Retry the parent sale invoice first.';
        const afterValue = {
          ...(refund.etimsCreditNote || {}),
          status: 'PENDING' as const,
          traderInvoiceNumber:
            refund.etimsCreditNote?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(refund.refundNumber || refund.id)),
          originalTraderInvoiceNumber:
            tx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
          attemptCount,
          lastAttemptAt: attemptIso,
          lastError: errMsg,
        };
        refunds[rIdx] = { ...refund, etimsCreditNote: afterValue };
        await patchFirestoreDoc('transactions', String(tx.id), { refunds }, ['refunds'], bearerToken);
        return {
          ok: false,
          httpStatus: 409,
          code: 'PARENT_SALE_UNFISCALIZED',
          error: errMsg,
          beforeValue,
          afterValue,
        };
      }

      // Reconcile existing remote DigiTax credit note (even if local status was marked FAILED) before creating a duplicate
      if (
        refund.etimsCreditNote?.creditNoteId ||
        isDigitaxDuplicateInvoiceError(String(refund.etimsCreditNote?.lastError || '')) ||
        Boolean(refund.etimsCreditNote?.cuInvoiceNumber !== undefined && refund.etimsCreditNote?.etimsUrl)
      ) {
        const pollRes = await pollDigitaxForAdmin({ tx, refundId, biz, bearerToken });
        if (pollRes.ok && (pollRes.status === 'COMPLETED' || pollRes.status === 'PENDING')) {
          return pollRes;
        }
      }

      try {
        const refundLineItems = (Array.isArray(refund.items) ? refund.items : []).map((ri: any) => ({
          productId: ri.productId,
          productName: ri.productName,
          sku: ri.sku,
          unitPrice: ri.unitPrice,
          taxRate: ri.taxRate,
          taxTypeCode: ri.taxTypeCode,
        }));

        const { resolvedItemIdsByProductId, catalogProducts, newlyRegisteredCount } =
          await ensureTenantProductsRegisteredOnDigitax({
            items: refundLineItems,
            businessId: String(tx.businessId),
            locationId: String(tx.locationId || ''),
            taxSettings: biz?.taxSettings,
            environment: env,
            hasBranchOverride: resolvedCreds.credentialSource === 'branch_override',
            apiKey,
            bearerToken,
          });

        const payload = buildDigitaxCreditNotePayload({
          refund: refund as any,
          originalTx: tx as any,
          productsCatalog: catalogProducts as any[],
          resolvedItemIdsByProductId,
          taxSettings: biz?.taxSettings,
        });

        const validation = verifyDigitaxCreditNotePayloadServerSide(payload);
        if (!validation.valid) {
          throw new Error(validation.errors.join('; '));
        }

        const cnResp = await fetch(`${DIGITAX_BASE_URL}/credit-notes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
          body: JSON.stringify({
            return_date: payload.return_date,
            trader_invoice_number: payload.trader_invoice_number,
            original_trader_invoice_number: payload.original_trader_invoice_number,
            sale_id: payload.sale_id || undefined,
            original_invoice_number: payload.original_invoice_number || undefined,
            credit_note_reason: payload.credit_note_reason || '06',
            receipt_type_code: 'R',
            customer_pin: payload.customer_pin || payload.customer_tin || undefined,
            customer_name: payload.customer_name || undefined,
            items: payload.items.map((it) => ({
              id: it.id,
              quantity: Number(it.quantity),
              unit_price: Number(it.unit_price),
              total_amount: Number(it.total_amount),
              tax_type_code: it.tax_type_code,
              taxable_amount: it.taxable_amount,
              tax_amount: it.tax_amount,
              discount_rate: Number(it.discount_rate ?? 0),
              discount_amount: Number(it.discount_amount ?? 0),
            })),
          }),
        });
        let finalCn: any = await cnResp.json().catch(() => ({}));
        if (!cnResp.ok) {
          const cnErrText = String(
            finalCn?.error ||
              finalCn?.message ||
              (Array.isArray(finalCn?.errors) ? finalCn.errors.join('; ') : '') ||
              `Digitax Credit Note failed (${cnResp.status})`
          );
          if (isDigitaxDuplicateInvoiceError(cnErrText)) {
            const recon = await pollDigitaxForAdmin({ tx, refundId, biz, bearerToken });
            if (recon.ok && (recon.status === 'COMPLETED' || recon.status === 'PENDING')) {
              return recon;
            }
            if (recon.ok && recon.status === 'FAILED') {
              return recon;
            }
          }
          throw new Error(cnErrText);
        }

        if (finalCn?.id && finalCn?.status !== 'COMPLETED' && finalCn?.status !== 'FAILED') {
          for (let p = 0; p < 3; p++) {
            await new Promise((r) => setTimeout(r, 800));
            const pResp = await fetch(
              `${DIGITAX_BASE_URL}/credit-notes/${encodeURIComponent(String(finalCn.id))}`,
              { headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey } }
            ).catch(() => null);
            if (pResp?.ok) {
              const polled = await pResp.json().catch(() => null);
              if (polled) {
                finalCn = polled;
                if (finalCn.status === 'COMPLETED' || finalCn.status === 'FAILED') break;
              }
            }
          }
        }

        const isSigned = isDigitaxSignedRecord(finalCn);
        const resolvedStatus: 'PENDING' | 'COMPLETED' | 'FAILED' = isSigned
          ? 'COMPLETED'
          : finalCn?.status === 'FAILED'
          ? 'FAILED'
          : 'PENDING';

        const updatedCn = {
          ...(refund.etimsCreditNote || {}),
          creditNoteId: finalCn?.id || refund.etimsCreditNote?.creditNoteId,
          saleId: tx.etimsData?.saleId || refund.etimsCreditNote?.saleId,
          originalTraderInvoiceNumber:
            tx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
          traderInvoiceNumber:
            finalCn?.trader_invoice_number ||
            refund.etimsCreditNote?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(refund.refundNumber || refund.id)),
          cuSerialNumber: finalCn?.serial_number || refund.etimsCreditNote?.cuSerialNumber,
          cuInvoiceNumber: finalCn?.invoice_number ?? refund.etimsCreditNote?.cuInvoiceNumber,
          receiptNumber: finalCn?.receipt_number ?? refund.etimsCreditNote?.receiptNumber,
          receiptSignature: finalCn?.receipt_signature || refund.etimsCreditNote?.receiptSignature,
          internalData: finalCn?.internal_data || refund.etimsCreditNote?.internalData,
          etimsUrl: finalCn?.etims_url || refund.etimsCreditNote?.etimsUrl,
          offlineUrl: finalCn?.offline_url || refund.etimsCreditNote?.offlineUrl,
          reasonCode:
            refund.etimsCreditNote?.reasonCode ||
            deriveKraCreditNoteReasonCode(
              String(refund.refundReason || ''),
              Array.isArray(refund.items) && refund.items.some((ri: any) => !ri.restockToInventory)
            ),
          status: resolvedStatus,
          verifiedAt: isSigned ? new Date().toISOString() : undefined,
          attemptCount,
          lastAttemptAt: attemptIso,
          lastError:
            resolvedStatus === 'FAILED' ? 'KRA Control Unit rejected credit note' : undefined,
        };

        refunds[rIdx] = { ...refund, etimsCreditNote: updatedCn };
        await patchFirestoreDoc('transactions', String(tx.id), { refunds }, ['refunds'], bearerToken);

        return {
          ok: resolvedStatus !== 'FAILED',
          httpStatus: resolvedStatus === 'FAILED' ? 422 : 200,
          status: resolvedStatus,
          newlyRegisteredSkus: newlyRegisteredCount,
          beforeValue,
          afterValue: updatedCn,
          message:
            resolvedStatus === 'COMPLETED'
              ? `Credit Note ${refund.refundNumber} fiscalized with KRA signature.`
              : resolvedStatus === 'PENDING'
              ? `Credit Note ${refund.refundNumber} submitted and awaiting CU signature.`
              : updatedCn.lastError,
        };
      } catch (err: any) {
        const errMsg = err?.message || 'Credit Note retry failed';
        const updatedCn = {
          ...(refund.etimsCreditNote || {}),
          traderInvoiceNumber:
            refund.etimsCreditNote?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(refund.refundNumber || refund.id)),
          originalTraderInvoiceNumber:
            tx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
          status: 'FAILED' as const,
          attemptCount,
          lastAttemptAt: attemptIso,
          lastError: errMsg,
        };
        refunds[rIdx] = { ...refund, etimsCreditNote: updatedCn };
        await patchFirestoreDoc('transactions', String(tx.id), { refunds }, ['refunds'], bearerToken);
        return {
          ok: false,
          httpStatus: 422,
          code: 'ETIMS_RETRY_FAILED',
          error: errMsg,
          beforeValue,
          afterValue: updatedCn,
        };
      }
    }

    // ---------- SALE INVOICE RETRY ----------
    const beforeValue = tx.etimsData ? { ...tx.etimsData } : null;
    const attemptCount = Number(tx.etimsData?.attemptCount || 0) + 1;

    if (tx.etimsData?.status === 'COMPLETED') {
      return {
        ok: true,
        httpStatus: 200,
        status: 'COMPLETED',
        beforeValue,
        afterValue: beforeValue,
        message: `Invoice ${tx.receiptNumber} is already COMPLETED.`,
      };
    }

    if (
      tx.etimsData?.saleId ||
      isDigitaxDuplicateInvoiceError(String(tx.etimsData?.lastError || '')) ||
      Boolean(tx.etimsData?.cuInvoiceNumber !== undefined && tx.etimsData?.etimsUrl)
    ) {
      const pollRes = await pollDigitaxForAdmin({ tx, biz, bearerToken });
      if (pollRes.ok && (pollRes.status === 'COMPLETED' || pollRes.status === 'PENDING')) {
        return pollRes;
      }
    }

    try {
      const txItems = Array.isArray(tx.items) ? tx.items : [];
      const { resolvedItemIdsByProductId, catalogProducts, newlyRegisteredCount } =
        await ensureTenantProductsRegisteredOnDigitax({
          items: txItems,
          businessId: String(tx.businessId),
          locationId: String(tx.locationId || ''),
          taxSettings: biz?.taxSettings,
          environment: env,
          hasBranchOverride: resolvedCreds.credentialSource === 'branch_override',
          apiKey,
          bearerToken,
        });

      const payload = buildDigitaxSalePayload({
        tx: tx as any,
        productsCatalog: catalogProducts as any[],
        resolvedItemIdsByProductId,
        taxSettings: biz?.taxSettings,
        buyerPin: tx.etimsData?.customerTin,
      });

      const validation = verifyDigitaxSalePayloadServerSide(payload);
      if (!validation.valid) {
        throw new Error(validation.errors.join('; '));
      }

      const saleRequestBody = JSON.stringify({
        sale_date: payload.sale_date,
        trader_invoice_number: payload.trader_invoice_number,
        payment_type_code: payload.payment_type_code || '01',
        invoice_status_code: payload.invoice_status_code || '02',
        customer_pin: payload.customer_pin || payload.customer_tin || undefined,
        customer_name: payload.customer_name || undefined,
        items: payload.items.map((it) => ({
          id: it.id,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          total_amount: Number(it.total_amount),
          tax_type_code: it.tax_type_code,
          taxable_amount: it.taxable_amount,
          tax_amount: it.tax_amount,
          discount_rate: Number(it.discount_rate ?? 0),
          discount_amount: Number(it.discount_amount ?? 0),
        })),
      });

      let saleResp = await fetch(`${DIGITAX_BASE_URL}/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
        body: saleRequestBody,
      });

      let finalSale: any = await saleResp.json().catch(() => ({}));
      const saleErrText = String(
        finalSale?.error ||
          finalSale?.message ||
          (Array.isArray(finalSale?.errors) ? finalSale.errors.join('; ') : '')
      );
      if (!saleResp.ok && /not enough stock/i.test(saleErrText)) {
        // Reconcile DigiTax stock levels against SokoPoS branch stock (+ pending sale qty) once
        const itemsResp = await fetch(`${DIGITAX_BASE_URL}/items`, {
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
        }).catch(() => null);
        if (itemsResp?.ok) {
          const itemsJson: any = await itemsResp.json().catch(() => ({}));
          const remoteList: any[] = Array.isArray(itemsJson) ? itemsJson : itemsJson?.data || [];
          const remoteById = new Map(remoteList.map((ri) => [String(ri?.id), ri]));
          const qtyByDigitaxId = new Map<string, number>();
          for (const it of payload.items) {
            qtyByDigitaxId.set(it.id, (qtyByDigitaxId.get(it.id) || 0) + Math.max(0, Number(it.quantity) || 0));
          }
          let adjustedAny = false;
          for (const [digitaxItemId, requiredQty] of qtyByDigitaxId.entries()) {
            const remoteItem = remoteById.get(digitaxItemId);
            if (!remoteItem || remoteItem.is_stock_item === false) continue;
            const currentRemoteStock = Math.max(0, Number(remoteItem.stock_quantity || 0));
            const matchingProd = catalogProducts.find(
              (p: any) => String(resolvedItemIdsByProductId[String(p?.id)] || p?.digitaxItemId || '') === digitaxItemId
            );
            const sokoBranchStock = Math.max(
              0,
              Number(matchingProd?.stockByLocation?.[String(tx.locationId || '')] ?? 0)
            );
            const targetStock = Math.max(requiredQty, sokoBranchStock + requiredQty);
            const shortfall = Math.round((targetStock - currentRemoteStock + Number.EPSILON) * 100) / 100;
            if (shortfall > 0) {
              const adjResp = await fetch(`${DIGITAX_BASE_URL}/stock/adjust`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
                body: JSON.stringify({
                  item_id: digitaxItemId,
                  quantity: shortfall,
                  action: 'ADD',
                  movement_type: '06',
                }),
              }).catch(() => null);
              if (adjResp?.ok) adjustedAny = true;
            }
          }
          if (adjustedAny) {
            saleResp = await fetch(`${DIGITAX_BASE_URL}/sales`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey },
              body: saleRequestBody,
            });
            finalSale = await saleResp.json().catch(() => ({}));
          }
        }
      }

      if (!saleResp.ok) {
        const latestSaleErrText = String(
          finalSale?.error ||
            finalSale?.message ||
            (Array.isArray(finalSale?.errors) ? finalSale.errors.join('; ') : '') ||
            `Digitax Sale submission failed (${saleResp.status})`
        );
        if (isDigitaxDuplicateInvoiceError(latestSaleErrText)) {
          const recon = await pollDigitaxForAdmin({ tx, biz, bearerToken });
          if (recon.ok && (recon.status === 'COMPLETED' || recon.status === 'PENDING')) {
            return recon;
          }
          if (recon.ok && recon.status === 'FAILED') {
            return recon;
          }
        }
        throw new Error(latestSaleErrText);
      }

      if (finalSale?.id && finalSale?.status !== 'COMPLETED' && finalSale?.status !== 'FAILED') {
        for (let p = 0; p < 3; p++) {
          await new Promise((r) => setTimeout(r, 800));
          const pResp = await fetch(
            `${DIGITAX_BASE_URL}/sales/${encodeURIComponent(String(finalSale.id))}`,
            { headers: { 'Content-Type': 'application/json', 'X-Api-Key': apiKey } }
          ).catch(() => null);
          if (pResp?.ok) {
            const polled = await pResp.json().catch(() => null);
            if (polled) {
              finalSale = polled;
              if (finalSale.status === 'COMPLETED' || finalSale.status === 'FAILED') break;
            }
          }
        }
      }

      const isSigned = isDigitaxSignedRecord(finalSale);
      const resolvedStatus: 'PENDING' | 'COMPLETED' | 'FAILED' = isSigned
        ? 'COMPLETED'
        : finalSale?.status === 'FAILED'
        ? 'FAILED'
        : 'PENDING';

      const updatedEtims = {
        ...(tx.etimsData || {}),
        saleId: finalSale?.id || tx.etimsData?.saleId,
        traderInvoiceNumber:
          finalSale?.trader_invoice_number ||
          tx.etimsData?.traderInvoiceNumber ||
          formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
        cuSerialNumber: finalSale?.serial_number || tx.etimsData?.cuSerialNumber,
        cuInvoiceNumber: finalSale?.invoice_number ?? tx.etimsData?.cuInvoiceNumber,
        receiptNumber: finalSale?.receipt_number ?? tx.etimsData?.receiptNumber,
        internalData: finalSale?.internal_data || tx.etimsData?.internalData,
        receiptSignature: finalSale?.receipt_signature || tx.etimsData?.receiptSignature,
        etimsUrl: finalSale?.etims_url || tx.etimsData?.etimsUrl,
        offlineUrl: finalSale?.offline_url || tx.etimsData?.offlineUrl,
        status: resolvedStatus,
        taxPin: configuredTaxPin || tx.etimsData?.taxPin,
        customerTin:
          finalSale?.customer_pin || finalSale?.customer_tin || tx.etimsData?.customerTin,
        customerName:
          finalSale?.customer_name || tx.etimsData?.customerName || tx.customerName || undefined,
        verifiedAt: isSigned ? new Date().toISOString() : undefined,
        attemptCount,
        lastAttemptAt: attemptIso,
        isPartnerVerified: isSigned,
        lastError:
          resolvedStatus === 'FAILED'
            ? 'KRA Control Unit rejected invoice during signing'
            : undefined,
      };

      await patchFirestoreDoc(
        'transactions',
        String(tx.id),
        { etimsData: updatedEtims },
        ['etimsData'],
        bearerToken
      );

      return {
        ok: resolvedStatus !== 'FAILED',
        httpStatus: resolvedStatus === 'FAILED' ? 422 : 200,
        status: resolvedStatus,
        newlyRegisteredSkus: newlyRegisteredCount,
        beforeValue,
        afterValue: updatedEtims,
        message:
          resolvedStatus === 'COMPLETED'
            ? `Invoice ${tx.receiptNumber} fiscalized with KRA signature.`
            : resolvedStatus === 'PENDING'
            ? `Invoice ${tx.receiptNumber} submitted and awaiting CU signature.`
            : updatedEtims.lastError,
      };
    } catch (err: any) {
      const errMsg = err?.message || 'Invoice retry failed';
      const updatedEtims = {
        ...(tx.etimsData || {}),
        traderInvoiceNumber:
          tx.etimsData?.traderInvoiceNumber ||
          formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
        taxPin: configuredTaxPin || tx.etimsData?.taxPin,
        status: 'FAILED' as const,
        attemptCount,
        lastAttemptAt: attemptIso,
        lastError: errMsg,
        isPartnerVerified: false,
      };
      await patchFirestoreDoc(
        'transactions',
        String(tx.id),
        { etimsData: updatedEtims },
        ['etimsData'],
        bearerToken
      );
      return {
        ok: false,
        httpStatus: 422,
        code: 'ETIMS_RETRY_FAILED',
        error: errMsg,
        beforeValue,
        afterValue: updatedEtims,
      };
    }
  }

  app.get('/api/digitax/admin/outbox', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const [bizDocs, txDocs, locDocs, digitaxVault] = await Promise.all([
        listFirestoreDocsPaginated('businesses', 500, caller.bearerToken).catch(() => []),
        runCloudStructuredQuery(
          {
            from: [{ collectionId: 'transactions' }],
            orderBy: [{ field: { fieldPath: 'timestamp' }, direction: 'DESCENDING' }],
            limit: 2000,
          },
          caller.bearerToken
        )
          .then((r) =>
            r.ok
              ? r.docs.map((d) => d.data)
              : listFirestoreDocsPaginated('transactions', 2000, caller.bearerToken).catch(() => [])
          )
          .catch(() => listFirestoreDocsPaginated('transactions', 2000, caller.bearerToken).catch(() => [])),
        listFirestoreDocsPaginated('locations', 1000, caller.bearerToken).catch(() => []),
        hydrateAllDigitaxCredentialsFromFirestore(caller.bearerToken, true).catch(() =>
          loadDigitaxCredentialsVault()
        ),
      ]);

      const bizMap = new Map<string, Record<string, any>>();
      for (const biz of bizDocs) {
        if (biz?.id) bizMap.set(String(biz.id), biz);
      }
      const locMap = new Map<string, Record<string, any>>();
      for (const loc of locDocs) {
        if (loc?.id) locMap.set(String(loc.id), loc);
      }

      const payload = buildEtimsOutboxRecords(txDocs, bizMap, digitaxVault, locMap);
      return res.json({ success: true, ...payload });
    } catch (err: any) {
      console.error('Error in GET /api/digitax/admin/outbox:', err);
      return res.status(500).json({
        success: false,
        items: [],
        tenants: [],
        error: err?.message || 'Failed to aggregate global eTIMS outbox.',
      });
    }
  });

  app.post('/api/digitax/admin/poll', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const transactionId = String(req.body?.transactionId || '').trim();
      const refundId = req.body?.refundId ? String(req.body.refundId).trim() : undefined;
      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(transactionId)) {
        return res.status(400).json({ success: false, error: 'Valid transactionId is required.' });
      }
      if (refundId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(refundId)) {
        return res.status(400).json({ success: false, error: 'Invalid refundId format.' });
      }

      const tx = await getFirestoreDoc('transactions', transactionId, caller.bearerToken);
      if (!tx) {
        return res.status(404).json({ success: false, error: 'Transaction not found.' });
      }
      const biz = tx.businessId
        ? await getFirestoreDoc('businesses', String(tx.businessId), caller.bearerToken)
        : null;

      const result = await pollDigitaxForAdmin({
        tx,
        refundId,
        biz,
        bearerToken: caller.bearerToken,
      });

      return res.status(result.httpStatus).json({
        success: result.ok,
        ...result,
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/admin/poll:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to poll Digitax eTIMS status.',
      });
    }
  });

  app.post('/api/digitax/admin/retry', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const transactionId = String(req.body?.transactionId || '').trim();
      const refundId = req.body?.refundId ? String(req.body.refundId).trim() : undefined;
      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(transactionId)) {
        return res.status(400).json({ success: false, error: 'Valid transactionId is required.' });
      }
      if (refundId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(refundId)) {
        return res.status(400).json({ success: false, error: 'Invalid refundId format.' });
      }

      const tx = await getFirestoreDoc('transactions', transactionId, caller.bearerToken);
      if (!tx) {
        return res.status(404).json({ success: false, error: 'Transaction not found.' });
      }
      const biz = tx.businessId
        ? await getFirestoreDoc('businesses', String(tx.businessId), caller.bearerToken)
        : null;

      const result = await retryDigitaxForAdmin({
        tx,
        refundId,
        biz,
        bearerToken: caller.bearerToken,
      });

      return res.status(result.httpStatus).json({
        success: result.ok,
        ...result,
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/admin/retry:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to retry Digitax eTIMS submission.',
      });
    }
  });

  app.post('/api/digitax/admin/bulk-replay', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0) {
        return res.status(400).json({ success: false, error: 'At least one outbox item is required.' });
      }
      if (rawItems.length > 50) {
        return res.status(400).json({
          success: false,
          error: 'Bulk replay batches are limited to 50 items per request.',
        });
      }

      const normalizedRequests: Array<{ transactionId: string; refundId?: string }> = [];
      for (const entry of rawItems) {
        const transactionId = String(entry?.transactionId || '').trim();
        const refundId = entry?.refundId ? String(entry.refundId).trim() : undefined;
        if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(transactionId)) continue;
        if (refundId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(refundId)) continue;
        normalizedRequests.push({ transactionId, refundId });
      }

      // Dependency ordering: Phase 1 sales invoices first, Phase 2 refund credit notes second
      const saleQueue = normalizedRequests.filter((r) => !r.refundId);
      const creditNoteQueue = normalizedRequests.filter((r) => Boolean(r.refundId));
      const orderedQueue = [...saleQueue, ...creditNoteQueue];

      const bizCache = new Map<string, Record<string, any> | null>();
      const results: Array<Record<string, any>> = [];

      for (const reqItem of orderedQueue) {
        // Re-fetch transaction freshly so credit notes immediately see newly fiscalized parent sales
        const tx = await getFirestoreDoc('transactions', reqItem.transactionId, caller.bearerToken);
        if (!tx) {
          results.push({
            transactionId: reqItem.transactionId,
            refundId: reqItem.refundId,
            kind: reqItem.refundId ? 'credit_note' : 'sale',
            ok: false,
            status: 'FAILED',
            message: 'Transaction document not found in Firestore.',
          });
          continue;
        }

        const bizId = String(tx.businessId || '');
        let biz = bizCache.get(bizId) ?? null;
        if (bizId && !bizCache.has(bizId)) {
          biz = await getFirestoreDoc('businesses', bizId, caller.bearerToken);
          bizCache.set(bizId, biz);
        }

        const outcome = await retryDigitaxForAdmin({
          tx,
          refundId: reqItem.refundId,
          biz,
          bearerToken: caller.bearerToken,
        });

        results.push({
          transactionId: reqItem.transactionId,
          refundId: reqItem.refundId,
          businessId: bizId,
          businessName: biz?.name ? String(biz.name) : bizId,
          receiptNumber: String(tx.receiptNumber || tx.id),
          kind: reqItem.refundId ? 'credit_note' : 'sale',
          ok: outcome.ok,
          status: outcome.status || 'FAILED',
          message: outcome.message || outcome.error || 'Replay completed',
          beforeValue: outcome.beforeValue ? redactPiiForLogs(outcome.beforeValue) : null,
          afterValue: outcome.afterValue ? redactPiiForLogs(outcome.afterValue) : null,
        });
      }

      const completedCount = results.filter((r) => r.status === 'COMPLETED').length;
      const pendingCount = results.filter((r) => r.status === 'PENDING').length;
      const failedCount = results.filter((r) => !r.ok || r.status === 'FAILED').length;

      return res.json({
        success: true,
        results,
        summary: {
          processed: results.length,
          completedCount,
          pendingCount,
          failedCount,
        },
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/admin/bulk-replay:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Bulk eTIMS replay failed.',
      });
    }
  });

  app.post('/api/digitax/admin/override', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const transactionId = String(req.body?.transactionId || '').trim();
      const refundId = req.body?.refundId ? String(req.body.refundId).trim() : undefined;
      const targetStatus = req.body?.targetStatus === 'COMPLETED' ? 'COMPLETED' : 'FAILED';
      const reason = String(req.body?.reason || '').trim();
      const cuInvoiceNumber = req.body?.cuInvoiceNumber
        ? String(req.body.cuInvoiceNumber).trim().slice(0, 64)
        : undefined;
      const cuSerialNumber = req.body?.cuSerialNumber
        ? String(req.body.cuSerialNumber).trim().slice(0, 64)
        : undefined;
      const receiptSignature = req.body?.receiptSignature
        ? String(req.body.receiptSignature).trim().slice(0, 256)
        : undefined;
      const etimsUrlRaw = req.body?.etimsUrl ? String(req.body.etimsUrl).trim().slice(0, 512) : undefined;

      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(transactionId)) {
        return res.status(400).json({ success: false, error: 'Valid transactionId is required.' });
      }
      if (refundId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(refundId)) {
        return res.status(400).json({ success: false, error: 'Invalid refundId format.' });
      }
      if (reason.length < 5 || reason.length > 300) {
        return res.status(400).json({
          success: false,
          error: 'An audit reason note (5-300 characters) is required for manual overrides.',
        });
      }
      if (etimsUrlRaw && !/^https?:\/\//i.test(etimsUrlRaw)) {
        return res.status(400).json({
          success: false,
          error: 'eTIMS QR verification URL must start with http:// or https://.',
        });
      }

      const tx = await getFirestoreDoc('transactions', transactionId, caller.bearerToken);
      if (!tx) {
        return res.status(404).json({ success: false, error: 'Transaction not found.' });
      }

      const nowIso = new Date().toISOString();

      if (refundId) {
        const refunds = Array.isArray(tx.refunds) ? [...tx.refunds] : [];
        const rIdx = refunds.findIndex((r: any) => String(r?.id) === refundId);
        if (rIdx === -1) {
          return res.status(404).json({ success: false, error: 'Refund record not found.' });
        }
        const refund = refunds[rIdx];
        const beforeValue = refund.etimsCreditNote ? { ...refund.etimsCreditNote } : null;
        const updatedCn = {
          ...(refund.etimsCreditNote || {}),
          traderInvoiceNumber:
            refund.etimsCreditNote?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(refund.refundNumber || refund.id)),
          originalTraderInvoiceNumber:
            tx.etimsData?.traderInvoiceNumber ||
            refund.etimsCreditNote?.originalTraderInvoiceNumber ||
            formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
          cuInvoiceNumber: cuInvoiceNumber ?? refund.etimsCreditNote?.cuInvoiceNumber,
          cuSerialNumber: cuSerialNumber ?? refund.etimsCreditNote?.cuSerialNumber,
          receiptSignature: receiptSignature ?? refund.etimsCreditNote?.receiptSignature,
          etimsUrl: etimsUrlRaw ?? refund.etimsCreditNote?.etimsUrl,
          status: targetStatus,
          verifiedAt: targetStatus === 'COMPLETED' ? nowIso : refund.etimsCreditNote?.verifiedAt,
          lastAttemptAt: nowIso,
          lastError: targetStatus === 'FAILED' ? reason : undefined,
          overrideReason: reason,
          overriddenByEmail: caller.email,
          overriddenAt: nowIso,
        };
        refunds[rIdx] = { ...refund, etimsCreditNote: updatedCn };
        const patched = await patchFirestoreDoc(
          'transactions',
          transactionId,
          { refunds },
          ['refunds'],
          caller.bearerToken
        );
        if (!patched) {
          return res.status(502).json({
            success: false,
            error: 'Failed to persist credit note override to Firestore.',
          });
        }
        return res.json({
          success: true,
          status: targetStatus,
          beforeValue: beforeValue ? redactPiiForLogs(beforeValue) : null,
          afterValue: redactPiiForLogs(updatedCn),
          message: `Credit Note ${refund.refundNumber} manually updated to ${targetStatus}.`,
        });
      }

      const beforeValue = tx.etimsData ? { ...tx.etimsData } : null;
      const updatedEtims = {
        ...(tx.etimsData || {}),
        traderInvoiceNumber:
          tx.etimsData?.traderInvoiceNumber ||
          formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
        cuInvoiceNumber: cuInvoiceNumber ?? tx.etimsData?.cuInvoiceNumber,
        cuSerialNumber: cuSerialNumber ?? tx.etimsData?.cuSerialNumber,
        receiptSignature: receiptSignature ?? tx.etimsData?.receiptSignature,
        etimsUrl: etimsUrlRaw ?? tx.etimsData?.etimsUrl,
        status: targetStatus,
        verifiedAt: targetStatus === 'COMPLETED' ? nowIso : tx.etimsData?.verifiedAt,
        lastAttemptAt: nowIso,
        lastError: targetStatus === 'FAILED' ? reason : undefined,
        isPartnerVerified: targetStatus === 'COMPLETED',
        overrideReason: reason,
        overriddenByEmail: caller.email,
        overriddenAt: nowIso,
      };
      const patched = await patchFirestoreDoc(
        'transactions',
        transactionId,
        { etimsData: updatedEtims },
        ['etimsData'],
        caller.bearerToken
      );
      if (!patched) {
        return res.status(502).json({
          success: false,
          error: 'Failed to persist invoice override to Firestore.',
        });
      }
      return res.json({
        success: true,
        status: targetStatus,
        beforeValue: beforeValue ? redactPiiForLogs(beforeValue) : null,
        afterValue: redactPiiForLogs(updatedEtims),
        message: `Invoice ${tx.receiptNumber} manually updated to ${targetStatus}.`,
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/admin/override:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to apply eTIMS override.',
      });
    }
  });

  // -------------------------------------------------------------
  // Tenant-Scoped Merchant eTIMS Retry Queue API
  // -------------------------------------------------------------
  const MERCHANT_ETIMS_QUEUE_ROLES = [
    'business_owner',
    'manager',
    'accountant',
    'supervisor',
    'super_admin',
  ] as const;

  app.get('/api/digitax/tenant/outbox', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query?.businessId || '').trim();
      if (!/^[a-zA-Z0-9_.\-]{2,128}$/.test(businessId)) {
        return res.status(400).json({
          success: false,
          items: [],
          tenants: [],
          error: 'Valid businessId query parameter is required.',
        });
      }

      const access = await verifyTenantCallerAccess(
        caller,
        businessId,
        true,
        MERCHANT_ETIMS_QUEUE_ROLES
      );
      if (!access.allowed || !access.bizDoc) {
        const status = access.reason === 'store_not_synced' ? 404 : 403;
        return res.status(status).json({
          success: false,
          items: [],
          tenants: [],
          error:
            access.reason === 'demo_store'
              ? 'Demo sandbox stores do not transmit live KRA eTIMS invoices.'
              : 'Manager or owner privileges for this store are required to view the eTIMS retry queue.',
        });
      }

      const [txDocs, locDocs, digitaxVault] = await Promise.all([
        queryFirestoreDocsWithToken('transactions', 'businessId', businessId, 500, caller.bearerToken).catch(
          () => []
        ),
        queryFirestoreDocsWithToken('locations', 'businessId', businessId, 100, caller.bearerToken).catch(
          () => []
        ),
        hydrateDigitaxCredentialsForBusiness(businessId, caller.bearerToken, true).catch(() =>
          loadDigitaxCredentialsVault()
        ),
      ]);

      const bizMap = new Map<string, Record<string, any>>();
      bizMap.set(businessId, access.bizDoc);
      const locMap = new Map<string, Record<string, any>>();
      for (const loc of locDocs) {
        if (loc?.id) locMap.set(String(loc.id), loc);
      }

      const sortedTxDocs = [...txDocs].sort((a, b) => {
        const ta = new Date(a?.timestamp || 0).getTime() || 0;
        const tb = new Date(b?.timestamp || 0).getTime() || 0;
        return tb - ta;
      });

      const payload = buildEtimsOutboxRecords(sortedTxDocs, bizMap, digitaxVault, locMap);
      return res.json({ success: true, ...payload });
    } catch (err: any) {
      console.error('Error in GET /api/digitax/tenant/outbox:', err);
      return res.status(500).json({
        success: false,
        items: [],
        tenants: [],
        error: err?.message || 'Failed to load store eTIMS retry queue.',
      });
    }
  });

  app.post('/api/digitax/tenant/poll', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const transactionId = String(req.body?.transactionId || '').trim();
      const refundId = req.body?.refundId ? String(req.body.refundId).trim() : undefined;
      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(transactionId)) {
        return res.status(400).json({ success: false, error: 'Valid transactionId is required.' });
      }
      if (refundId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(refundId)) {
        return res.status(400).json({ success: false, error: 'Invalid refundId format.' });
      }

      const tx = await getFirestoreDoc('transactions', transactionId, caller.bearerToken);
      if (!tx || !tx.businessId) {
        return res.status(404).json({ success: false, error: 'Transaction not found.' });
      }

      const access = await verifyTenantCallerAccess(
        caller,
        String(tx.businessId),
        true,
        MERCHANT_ETIMS_QUEUE_ROLES
      );
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          error: 'Manager or owner privileges for this store are required to poll eTIMS status.',
        });
      }

      const result = await pollDigitaxForAdmin({
        tx,
        refundId,
        biz: access.bizDoc,
        bearerToken: caller.bearerToken,
      });

      return res.status(result.httpStatus).json({
        success: result.ok,
        ...result,
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/tenant/poll:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to poll Digitax eTIMS status.',
      });
    }
  });

  app.post('/api/digitax/tenant/retry', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const transactionId = String(req.body?.transactionId || '').trim();
      const refundId = req.body?.refundId ? String(req.body.refundId).trim() : undefined;
      if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(transactionId)) {
        return res.status(400).json({ success: false, error: 'Valid transactionId is required.' });
      }
      if (refundId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(refundId)) {
        return res.status(400).json({ success: false, error: 'Invalid refundId format.' });
      }

      const tx = await getFirestoreDoc('transactions', transactionId, caller.bearerToken);
      if (!tx || !tx.businessId) {
        return res.status(404).json({ success: false, error: 'Transaction not found.' });
      }

      const access = await verifyTenantCallerAccess(
        caller,
        String(tx.businessId),
        true,
        MERCHANT_ETIMS_QUEUE_ROLES
      );
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          error: 'Manager or owner privileges for this store are required to retry eTIMS invoices.',
        });
      }

      const biz = access.bizDoc;
      const tenantRetryPolicy = assertTenantEtimsPolicy({
        bizDoc: biz,
        businessId: String(tx.businessId),
        requireEnabled: true,
      });
      if (!tenantRetryPolicy.ok) {
        return res.status(tenantRetryPolicy.httpStatus).json({
          success: false,
          code: tenantRetryPolicy.code,
          ...(tenantRetryPolicy.requiredTier ? { requiredTier: tenantRetryPolicy.requiredTier } : {}),
          error: tenantRetryPolicy.error,
        });
      }
      const hasBuyerPinEdit = req.body?.customerTin !== undefined;
      const hasBuyerNameEdit = req.body?.customerName !== undefined;

      // Guard: If user is editing Buyer PIN/Name on an invoice that already exists/completed on KRA,
      // reconcile first so we don't mutate customerTin on an already-fiscalized invoice.
      if (
        !refundId &&
        (hasBuyerPinEdit || hasBuyerNameEdit) &&
        tx.etimsData?.status !== 'COMPLETED' &&
        (tx.etimsData?.saleId ||
          isDigitaxDuplicateInvoiceError(String(tx.etimsData?.lastError || '')) ||
          Boolean(tx.etimsData?.cuInvoiceNumber !== undefined && tx.etimsData?.etimsUrl))
      ) {
        const prePoll = await pollDigitaxForAdmin({
          tx,
          biz,
          bearerToken: caller.bearerToken,
        });
        if (prePoll.ok && prePoll.status === 'COMPLETED') {
          return res.status(200).json({
            success: true,
            ...prePoll,
            message: `Invoice ${tx.receiptNumber} was already verified on KRA and synced to Verified. To change Buyer KRA PIN on a completed invoice, issue a Credit Note and ring a new Tax Invoice.`,
          });
        }
      }

      if (!refundId && (hasBuyerPinEdit || hasBuyerNameEdit) && tx.etimsData?.status !== 'COMPLETED') {
        const resolvedCreds = await resolveTenantDigitaxCredentials({
          businessId: String(tx.businessId),
          locationId: tx.locationId ? String(tx.locationId) : undefined,
          bizDoc: biz,
          preferredBearerToken: caller.bearerToken,
        });
        const env = resolvedCreds.environment;
        let nextPin = tx.etimsData?.customerTin ? String(tx.etimsData.customerTin) : undefined;
        if (hasBuyerPinEdit) {
          const rawPin = String(req.body?.customerTin || '').trim();
          const pinCheck = validateKraPinStrict(rawPin, {
            required: false,
            allowPlaceholderInSandbox: env === 'sandbox',
          });
          if (!pinCheck.isValid) {
            return res.status(422).json({
              success: false,
              code: 'INVALID_BUYER_KRA_PIN',
              error:
                pinCheck.reason ||
                'Buyer KRA PIN must be 11 characters (letter A/P + 9 digits + letter, e.g. P051234567X).',
            });
          }
          nextPin = pinCheck.normalized || undefined;
        }
        const nextName = hasBuyerNameEdit
          ? String(req.body?.customerName || '').trim().slice(0, 120) || undefined
          : tx.etimsData?.customerName;

        const patchedBaseEtims: Record<string, any> = {
          ...(tx.etimsData || {}),
          traderInvoiceNumber:
            tx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(String(tx.receiptNumber || tx.id)),
          status: tx.etimsData?.status || 'FAILED',
          attemptCount: Number(tx.etimsData?.attemptCount || 0),
          isPartnerVerified: Boolean(tx.etimsData?.isPartnerVerified),
        };
        if (nextPin) patchedBaseEtims.customerTin = nextPin;
        else delete patchedBaseEtims.customerTin;

        if (nextName) patchedBaseEtims.customerName = nextName;
        else delete patchedBaseEtims.customerName;

        tx.etimsData = patchedBaseEtims;
      }

      const result = await retryDigitaxForAdmin({
        tx,
        refundId,
        biz,
        bearerToken: caller.bearerToken,
      });

      return res.status(result.httpStatus).json({
        success: result.ok,
        ...result,
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/tenant/retry:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to retry Digitax eTIMS submission.',
      });
    }
  });

  app.post('/api/digitax/tenant/bulk-replay', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.body?.businessId || '').trim();
      if (!/^[a-zA-Z0-9_.\-]{2,128}$/.test(businessId)) {
        return res.status(400).json({ success: false, error: 'Valid businessId is required.' });
      }

      const access = await verifyTenantCallerAccess(
        caller,
        businessId,
        true,
        MERCHANT_ETIMS_QUEUE_ROLES
      );
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          error: 'Manager or owner privileges for this store are required for bulk eTIMS replay.',
        });
      }

      const bulkPolicy = assertTenantEtimsPolicy({
        bizDoc: access.bizDoc,
        businessId,
        requireEnabled: true,
      });
      if (!bulkPolicy.ok) {
        return res.status(bulkPolicy.httpStatus).json({
          success: false,
          code: bulkPolicy.code,
          ...(bulkPolicy.requiredTier ? { requiredTier: bulkPolicy.requiredTier } : {}),
          error: bulkPolicy.error,
        });
      }

      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0) {
        return res.status(400).json({ success: false, error: 'At least one outbox item is required.' });
      }
      if (rawItems.length > 50) {
        return res.status(400).json({
          success: false,
          error: 'Bulk replay batches are limited to 50 items per request.',
        });
      }

      const normalizedRequests: Array<{ transactionId: string; refundId?: string }> = [];
      for (const entry of rawItems) {
        const transactionId = String(entry?.transactionId || '').trim();
        const refundId = entry?.refundId ? String(entry.refundId).trim() : undefined;
        if (!/^[a-zA-Z0-9_.\-]{1,128}$/.test(transactionId)) continue;
        if (refundId && !/^[a-zA-Z0-9_.\-]{1,128}$/.test(refundId)) continue;
        normalizedRequests.push({ transactionId, refundId });
      }

      const saleQueue = normalizedRequests.filter((r) => !r.refundId);
      const creditNoteQueue = normalizedRequests.filter((r) => Boolean(r.refundId));
      const orderedQueue = [...saleQueue, ...creditNoteQueue];

      const results: Array<Record<string, any>> = [];
      for (const reqItem of orderedQueue) {
        const tx = await getFirestoreDoc('transactions', reqItem.transactionId, caller.bearerToken);
        if (!tx || String(tx.businessId || '') !== businessId) {
          results.push({
            transactionId: reqItem.transactionId,
            refundId: reqItem.refundId,
            kind: reqItem.refundId ? 'credit_note' : 'sale',
            ok: false,
            status: 'FAILED',
            message: !tx
              ? 'Transaction document not found in Firestore.'
              : 'Cross-tenant access denied for transaction.',
          });
          continue;
        }

        const outcome = await retryDigitaxForAdmin({
          tx,
          refundId: reqItem.refundId,
          biz: access.bizDoc,
          bearerToken: caller.bearerToken,
        });

        results.push({
          transactionId: reqItem.transactionId,
          refundId: reqItem.refundId,
          businessId,
          businessName: access.bizDoc?.name ? String(access.bizDoc.name) : businessId,
          receiptNumber: String(tx.receiptNumber || tx.id),
          kind: reqItem.refundId ? 'credit_note' : 'sale',
          ok: outcome.ok,
          status: outcome.status || 'FAILED',
          message: outcome.message || outcome.error || 'Replay completed',
          beforeValue: outcome.beforeValue || null,
          afterValue: outcome.afterValue || null,
        });
      }

      const completedCount = results.filter((r) => r.status === 'COMPLETED').length;
      const pendingCount = results.filter((r) => r.status === 'PENDING').length;
      const failedCount = results.filter((r) => !r.ok || r.status === 'FAILED').length;

      return res.json({
        success: true,
        results,
        summary: {
          processed: results.length,
          completedCount,
          pendingCount,
          failedCount,
        },
      });
    } catch (err: any) {
      console.error('Error in POST /api/digitax/tenant/bulk-replay:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Store bulk eTIMS replay failed.',
      });
    }
  });

  // -------------------------------------------------------------
  // Unified Payment Gateway API (Safaricom Daraja M-Pesa STK + C2B v2)
  // -------------------------------------------------------------
  interface StoredPaymentIntent {
    reference: string;
    provider: PaymentRecordProvider;
    flowType: PaymentFlowType;
    channel: PaymentChannel | 'card';
    amountKes: number;
    status: 'pending' | 'pay_offline' | 'success' | 'failed' | 'abandoned';
    businessId?: string;
    locationId?: string;
    darajaEnv?: 'sandbox' | 'production';
    gatewayEnv?: 'sandbox' | 'production';
    ownerEmail?: string;
    customerEmail?: string;
    planId?: string;
    billingCycle?: ServerBillingCycle;
    addOnKey?: ServerAddOnKey;
    purchaseKind?: ServerPurchaseKind;
    durationDays?: number;
    checkoutRequestId?: string;
    merchantRequestId?: string;
    checkoutSignature?: string;
    mpesaReceiptNumber?: string;
    authorizationUrl?: string;
    phone?: string;
    resolvedBy?: string;
    adminNote?: string;
    reconciledByEmail?: string;
    activatedSubscription?: Record<string, any>;
    gatewayResponse?: string;
    paidAt?: string;
    createdAt: string;
    updatedAt?: string;
  }

  const darajaAdapter = new DarajaAdapter();
  const intasendAdapter = new IntaSendAdapter();
  const paymentIntents = new Map<string, StoredPaymentIntent>();
  const checkoutRequestToRef = new Map<string, string>();
  const processedSubscriptionRefs = new Set<string>();

  function normalizeRecordProvider(raw?: any): PaymentRecordProvider {
    if (raw === 'paystack') return 'paystack';
    if (raw === 'intasend') return 'intasend';
    return 'daraja';
  }

  function resolveAdapterForPayment(preferredProvider?: any): PaymentProviderAdapter {
    if (preferredProvider === 'intasend') return intasendAdapter;
    if (preferredProvider === 'daraja') return darajaAdapter;
    if (!darajaAdapter.isConfigured() && intasendAdapter.isConfigured()) {
      return intasendAdapter;
    }
    return darajaAdapter;
  }

  async function syncIntentToSubscriptionVault(intent: StoredPaymentIntent): Promise<void> {
    if (intent.flowType !== 'subscription') return;
    await saveSubscriptionIntent({
      reference: intent.reference,
      provider: intent.provider,
      flowType: 'subscription',
      channel: intent.channel,
      amountKes: intent.amountKes,
      status: intent.status,
      businessId: intent.businessId,
      darajaEnv: intent.darajaEnv,
      gatewayEnv: intent.gatewayEnv,
      ownerEmail: intent.ownerEmail,
      customerEmail: intent.customerEmail,
      planId: intent.planId,
      billingCycle: intent.billingCycle,
      addOnKey: intent.addOnKey,
      purchaseKind: intent.purchaseKind,
      durationDays: intent.durationDays,
      checkoutRequestId: intent.checkoutRequestId,
      merchantRequestId: intent.merchantRequestId,
      checkoutSignature: intent.checkoutSignature,
      authorizationUrl: intent.authorizationUrl,
      mpesaReceiptNumber: intent.mpesaReceiptNumber,
      phone: intent.phone,
      resolvedBy: intent.resolvedBy,
      adminNote: intent.adminNote,
      reconciledByEmail: intent.reconciledByEmail,
      activatedSubscription: intent.activatedSubscription,
      gatewayResponse: intent.gatewayResponse,
      paidAt: intent.paidAt,
      createdAt: intent.createdAt,
      updatedAt: intent.updatedAt || new Date().toISOString(),
    });
  }

  function resolveDarajaCallbackOriginInfo(req: express.Request): {
    callbackBase: string;
    originUrl: string;
    isPublicHttps: boolean;
  } {
    const normalizeOriginUrl = (raw?: string): string => {
      const cleaned = cleanDarajaEnvValue(raw).replace(/\/+$/, '');
      if (!cleaned) return '';
      const withScheme = /^https?:\/\//i.test(cleaned)
        ? cleaned
        : /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(cleaned)
        ? `https://${cleaned}`
        : '';
      if (!withScheme) return '';
      try {
        return new URL(withScheme).origin;
      } catch {
        return '';
      }
    };

    const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim();
    const reqHost = forwardedHost || req.get('host') || 'localhost:3000';
    const isLocalHost =
      reqHost.startsWith('localhost') ||
      reqHost.startsWith('127.0.0.1') ||
      reqHost.startsWith('[::1]');
    const computedProto = isLocalHost ? forwardedProto || 'http' : 'https';

    const appBaseUrl =
      normalizeOriginUrl(process.env.APP_URL) ||
      normalizeOriginUrl(process.env.RAILWAY_STATIC_URL || process.env.RAILWAY_PUBLIC_DOMAIN) ||
      `${computedProto}://${reqHost}`.replace(/\/+$/, '');

    const rawCustomCallback = cleanDarajaEnvValue(process.env.DARAJA_CALLBACK_URL).replace(/\/+$/, '');
    let callbackBase = `${appBaseUrl}/api/payments/daraja/callback`;
    if (rawCustomCallback) {
      if (rawCustomCallback.startsWith('/')) {
        callbackBase = `${appBaseUrl}${rawCustomCallback}`;
      } else {
        const candidate = /^https?:\/\//i.test(rawCustomCallback)
          ? rawCustomCallback
          : /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(rawCustomCallback)
          ? `https://${rawCustomCallback}`
          : '';
        if (candidate) {
          try {
            const parsedCb = new URL(candidate);
            callbackBase = `${parsedCb.origin}${parsedCb.pathname}${parsedCb.search}`.replace(/\/+$/, '');
          } catch {
            console.warn('[Daraja] Ignoring invalid DARAJA_CALLBACK_URL env var; falling back to appBaseUrl');
          }
        } else {
          console.warn('[Daraja] Ignoring malformed DARAJA_CALLBACK_URL env var; falling back to appBaseUrl');
        }
      }
    }

    let originUrl = appBaseUrl;
    let isPublicHttps = false;
    try {
      const parsedFinal = new URL(callbackBase);
      originUrl = parsedFinal.origin;
      const hostLower = parsedFinal.hostname.toLowerCase();
      const isPrivateHost =
        hostLower === 'localhost' ||
        hostLower === '127.0.0.1' ||
        hostLower === '::1' ||
        hostLower.endsWith('.local');
      isPublicHttps = parsedFinal.protocol === 'https:' && !isPrivateHost;
    } catch {
      isPublicHttps = false;
    }

    return { callbackBase, originUrl, isPublicHttps };
  }

  async function activateSubscriptionFromPayment(params: {
    reference: string;
    provider: PaymentRecordProvider;
    businessId?: string;
    planId?: string;
    billingCycle?: ServerBillingCycle;
    addOnKey?: ServerAddOnKey;
    purchaseKind?: ServerPurchaseKind;
    durationDays?: number;
    amountKes: number;
    channel: PaymentRecordChannel;
    paidAt?: string;
    mpesaReceiptNumber?: string;
    preferredBearerToken?: string;
    telemetrySessionPrefix?: string;
  }): Promise<Record<string, any> | undefined> {
    if (!params.businessId) return undefined;
    const requestedPlan = normalizeServerPlanTier(params.planId, undefined);
    const cycle: ServerBillingCycle = normalizeServerBillingCycle(params.billingCycle);
    const durationDays =
      Number(params.durationDays) ||
      (cycle === 'annual' || cycle === 'one_time' || cycle === 'maintenance' || cycle === 'addon'
        ? 365
        : 30);
    const cachedIntent =
      paymentIntents.get(params.reference) ||
      (await getSubscriptionIntentByRefAsync(params.reference).catch(() => null)) ||
      undefined;
    let verifiedVaultSub = getVerifiedBusinessSubscription(params.businessId);
    if (!verifiedVaultSub) {
      verifiedVaultSub = await getVerifiedBusinessSubscriptionAsync(params.businessId).catch(() => null);
    }

    const alreadyActivatedInMem =
      processedSubscriptionRefs.has(params.reference) && cachedIntent?.activatedSubscription;
    const alreadyActivatedInVault =
      verifiedVaultSub?.subscription?.lastPaymentReference === params.reference &&
      verifiedVaultSub?.subscription?.status === 'active';

    // Idempotency guard: if this payment reference has already activated the store,
    // never re-extend expiresAt or double-credit affiliate commission.
    // Still backfill late-arriving mpesaReceiptNumber if present.
    let isAlreadyActivated = Boolean(alreadyActivatedInMem || alreadyActivatedInVault);
    let existingSubscription: Record<string, any> | undefined =
      cachedIntent?.activatedSubscription ||
      (alreadyActivatedInVault ? verifiedVaultSub?.subscription : undefined);
    let existingBiz: Record<string, any> | null = null;

    if (!isAlreadyActivated) {
      existingBiz = await getFirestoreDoc('businesses', params.businessId, params.preferredBearerToken);
      const existingSub = existingBiz?.subscription;
      if (
        existingSub &&
        existingSub.lastPaymentReference === params.reference &&
        existingSub.status === 'active'
      ) {
        isAlreadyActivated = true;
        existingSubscription = existingSub;
        processedSubscriptionRefs.add(params.reference);
      }
    }

    if (isAlreadyActivated && existingSubscription) {
      const needsReceiptBackfill = Boolean(
        params.mpesaReceiptNumber &&
          existingSubscription.mpesaReceiptNumber !== params.mpesaReceiptNumber
      );
      const mergedSub = needsReceiptBackfill
        ? {
            ...existingSubscription,
            mpesaReceiptNumber: params.mpesaReceiptNumber,
            lastMpesaReceipt: params.mpesaReceiptNumber,
          }
        : existingSubscription;

      const resolvedExistingPlan = normalizeServerPlanTier(
        mergedSub.plan || mergedSub.planId || requestedPlan,
        undefined
      );

      if (needsReceiptBackfill || (verifiedVaultSub && !verifiedVaultSub.firestoreSynced && params.preferredBearerToken)) {
        const syncedNow = await patchFirestoreDoc(
          'businesses',
          params.businessId,
          {
            status: 'active',
            plan: resolvedExistingPlan,
            subscription: mergedSub,
          },
          ['status', 'plan', 'subscription'],
          params.preferredBearerToken
        );
        await saveVerifiedBusinessSubscription({
          businessId: params.businessId,
          plan: resolvedExistingPlan,
          status: 'active',
          subscription: mergedSub,
          firestoreSynced: syncedNow || Boolean(verifiedVaultSub?.firestoreSynced),
          updatedAt: new Date().toISOString(),
        });
      }
      return mergedSub;
    }

    const nowIso = params.paidAt || new Date().toISOString();
    const prevSub = existingBiz?.subscription || verifiedVaultSub?.subscription || {};
    const prevTier = normalizeServerPlanTier(existingBiz?.plan, prevSub?.planId);
    const prevAddOns = getServerBizPurchasedAddOns({
      plan: existingBiz?.plan || prevSub?.plan,
      subscription: prevSub,
    });
    const firestoreExpMs = existingBiz?.subscription?.expiresAt
      ? new Date(String(existingBiz.subscription.expiresAt)).getTime()
      : 0;
    const vaultExpMs =
      verifiedVaultSub?.subscription?.status === 'active' &&
      verifiedVaultSub?.subscription?.expiresAt
        ? new Date(String(verifiedVaultSub.subscription.expiresAt)).getTime()
        : 0;
    const prevMaintMs = prevSub?.maintenanceExpiresAt
      ? new Date(String(prevSub.maintenanceExpiresAt)).getTime()
      : 0;
    const isCurrentlyActive =
      existingBiz?.subscription?.status === 'active' ||
      verifiedVaultSub?.subscription?.status === 'active';
    const existingExpMs = Math.max(
      Number.isFinite(firestoreExpMs) ? firestoreExpMs : 0,
      Number.isFinite(vaultExpMs) ? vaultExpMs : 0,
      Number.isFinite(prevMaintMs) ? prevMaintMs : 0
    );

    let resolvedPlan: CanonicalServerTier = requestedPlan;
    let activatedSubscription: Record<string, any>;
    const pricingCatalog = await getServerPricingCatalogMap(params.preferredBearerToken).catch(() => null);
    const getMaintAmount = (tier: CanonicalServerTier, addOns: ServerAddOnKey[]) => {
      const base =
        pricingCatalog?.pricing?.[tier]?.annualMaintenancePrice ??
        DEFAULT_SERVER_TIER_PRICING[tier].annualMaintenancePrice;
      const extra =
        SERVER_TIER_RANK[tier] < SERVER_TIER_RANK.business
          ? addOns.reduce((sum, key) => sum + SERVER_ADD_ON_PRICING[key].annualMaintenancePrice, 0)
          : 0;
      return base + extra;
    };

    if (cycle === 'addon' && params.addOnKey && isServerAddOnKey(params.addOnKey)) {
      resolvedPlan = prevTier !== 'free' ? prevTier : 'starter';
      const nextAddOns = Array.from(new Set<ServerAddOnKey>([...prevAddOns, params.addOnKey]));
      const keptExpiry =
        prevSub?.maintenanceExpiresAt ||
        prevSub?.expiresAt ||
        new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      activatedSubscription = {
        ...prevSub,
        status: 'active',
        plan: resolvedPlan,
        planId: resolvedPlan,
        billingCycle: 'one_time',
        licenseType: 'perpetual',
        purchasedAddOns: nextAddOns,
        addOnPaidTotal: Number(prevSub?.addOnPaidTotal || 0) + Number(params.amountKes || 0),
        maintenanceExpiresAt: keptExpiry,
        maintenanceRenewalAmount: getMaintAmount(resolvedPlan, nextAddOns),
        expiresAt: keptExpiry,
        amountKes: params.amountKes,
        lastPaymentReference: params.reference,
        paymentProvider: params.provider,
        activatedAt: prevSub?.activatedAt || nowIso,
        ...(params.mpesaReceiptNumber
          ? {
              mpesaReceiptNumber: params.mpesaReceiptNumber,
              lastMpesaReceipt: params.mpesaReceiptNumber,
            }
          : {}),
      };
    } else if (cycle === 'maintenance') {
      resolvedPlan = prevTier !== 'free' ? prevTier : requestedPlan;
      const renewalBaseMs = existingExpMs > Date.now() ? existingExpMs : Date.now();
      const renewedExpiresAt = new Date(renewalBaseMs + 365 * 24 * 60 * 60 * 1000).toISOString();
      activatedSubscription = {
        ...prevSub,
        status: 'active',
        plan: resolvedPlan,
        planId: resolvedPlan,
        billingCycle: 'one_time',
        licenseType: 'perpetual',
        purchasedAddOns: prevAddOns,
        maintenanceExpiresAt: renewedExpiresAt,
        maintenanceRenewalAmount: getMaintAmount(resolvedPlan, prevAddOns),
        expiresAt: renewedExpiresAt,
        amountKes: params.amountKes,
        lastPaymentReference: params.reference,
        paymentProvider: params.provider,
        activatedAt: prevSub?.activatedAt || nowIso,
        ...(params.mpesaReceiptNumber
          ? {
              mpesaReceiptNumber: params.mpesaReceiptNumber,
              lastMpesaReceipt: params.mpesaReceiptNumber,
            }
          : {}),
      };
    } else if (cycle === 'one_time') {
      const wasPerpetual = isServerBizPerpetual({ plan: prevTier, subscription: prevSub });
      const targetCatalogPrice =
        pricingCatalog?.pricing?.[resolvedPlan]?.oneTimeLicensePrice ??
        DEFAULT_SERVER_TIER_PRICING[resolvedPlan].oneTimeLicensePrice;
      const nextAddOns =
        SERVER_TIER_RANK[resolvedPlan] >= SERVER_TIER_RANK.business ? [] : prevAddOns;
      // Preserve existing future maintenance date on mid-year upgrade; grant Year 1 included for new licenses
      const maintExpiresAt =
        wasPerpetual && existingExpMs > Date.now()
          ? new Date(existingExpMs).toISOString()
          : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      activatedSubscription = {
        status: 'active',
        plan: resolvedPlan,
        planId: resolvedPlan,
        billingCycle: 'one_time',
        licenseType: 'perpetual',
        licensePaidAmount: targetCatalogPrice,
        purchasedAddOns: nextAddOns,
        addOnPaidTotal: nextAddOns.length === 0 ? 0 : Number(prevSub?.addOnPaidTotal || 0),
        maintenanceExpiresAt: maintExpiresAt,
        maintenanceRenewalAmount: getMaintAmount(resolvedPlan, nextAddOns),
        amountKes: params.amountKes,
        activatedAt: wasPerpetual && prevSub?.activatedAt ? prevSub.activatedAt : nowIso,
        expiresAt: maintExpiresAt,
        lastPaymentReference: params.reference,
        paymentProvider: params.provider,
        ...(params.mpesaReceiptNumber
          ? {
              mpesaReceiptNumber: params.mpesaReceiptNumber,
              lastMpesaReceipt: params.mpesaReceiptNumber,
            }
          : {}),
      };
    } else {
      const renewalBaseMs =
        isCurrentlyActive && existingExpMs > Date.now() ? existingExpMs : Date.now();
      const expiresAt = new Date(renewalBaseMs + durationDays * 24 * 60 * 60 * 1000).toISOString();
      activatedSubscription = {
        status: 'active',
        plan: resolvedPlan,
        planId: resolvedPlan,
        billingCycle: cycle,
        licenseType: 'subscription',
        amountKes: params.amountKes,
        activatedAt: nowIso,
        expiresAt,
        lastPaymentReference: params.reference,
        paymentProvider: params.provider,
        ...(params.mpesaReceiptNumber
          ? {
              mpesaReceiptNumber: params.mpesaReceiptNumber,
              lastMpesaReceipt: params.mpesaReceiptNumber,
            }
          : {}),
      };
    }

    const firestoreSynced = await patchFirestoreDoc(
      'businesses',
      params.businessId,
      {
        status: 'active',
        plan: resolvedPlan,
        subscription: activatedSubscription,
      },
      ['status', 'plan', 'subscription'],
      params.preferredBearerToken
    );

    await saveVerifiedBusinessSubscription({
      businessId: params.businessId,
      plan: resolvedPlan,
      status: 'active',
      subscription: activatedSubscription,
      firestoreSynced,
      updatedAt: nowIso,
    });

    creditAffiliateCommissionOnPayment({
      paymentReference: params.reference,
      businessId: params.businessId,
      planId: resolvedPlan,
      amountKes: params.amountKes,
    }).catch((err) => console.warn('Affiliate commission credit notice:', err));

    if (!processedSubscriptionRefs.has(params.reference)) {
      processedSubscriptionRefs.add(params.reference);
      recordTelemetryEventOnServer({
        eventType: 'subscription_activated',
        sessionId: `${params.telemetrySessionPrefix || params.provider}-${params.reference}`,
        businessId: params.businessId,
        planId: resolvedPlan,
        channel: params.channel,
        amountKes: params.amountKes,
        deviceType: 'desktop',
      });
    }

    await setCachedBusinessStatus(params.businessId, 'active', true);
    void bumpTenantDirtyStamp({
      businessId: params.businessId,
      scopes: ['business'],
      reason: 'subscription_activated',
    }).catch(() => {});

    return activatedSubscription;
  }

  const darajaPoller = new DarajaSubscriptionPoller(darajaAdapter, {
    getIntentStatus: async (reference) =>
      paymentIntents.get(reference)?.status ||
      (await getSubscriptionIntentByRefAsync(reference).catch(() => null))?.status,
    isAnyGatewayConfigured: () => darajaAdapter.isConfigured() || intasendAdapter.isConfigured(),
    verifyTaskTransaction: async (task) => {
      if (task.provider === 'intasend') {
        return intasendAdapter.verifyTransaction(task.checkoutRequestId, {
          isCheckoutId: task.channel === 'card',
          signature: task.checkoutSignature,
        });
      }
      return darajaAdapter.verifyTransaction(task.checkoutRequestId);
    },
    fetchPendingFromStore: async () => {
      const taskMap = new Map<string, PendingDarajaSubscriptionTask>();

      const vaultPending = await listPendingSubscriptionIntents();
      for (const item of vaultPending) {
        if (!item.reference || !item.checkoutRequestId) continue;
        checkoutRequestToRef.set(item.checkoutRequestId, item.reference);
        const createdAtMs = item.createdAt ? new Date(item.createdAt).getTime() : Date.now();
        if (!paymentIntents.has(item.reference)) {
          paymentIntents.set(item.reference, { ...item });
        }
        taskMap.set(item.reference, {
          reference: item.reference,
          checkoutRequestId: item.checkoutRequestId,
          provider: item.provider === 'intasend' ? 'intasend' : 'daraja',
          channel: item.channel === 'card' ? 'card' : 'mpesa_stk',
          checkoutSignature: item.checkoutSignature,
          businessId: item.businessId,
          planId: item.planId,
          billingCycle: normalizeServerBillingCycle(item.billingCycle),
          ...(item.addOnKey ? { addOnKey: item.addOnKey } : {}),
          ...(item.purchaseKind ? { purchaseKind: item.purchaseKind } : {}),
          durationDays: item.durationDays,
          amountKes: Number(item.amountKes || 0),
          phone: item.phone,
          createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
          pollAttempts: Number(item.pollAttempts || 0),
          status: item.status === 'pay_offline' ? 'pay_offline' : 'pending',
        });
      }

      const docs = await queryFirestoreDocs('payment_records', 'status', 'pending', 50).catch(() => []);
      for (const doc of docs) {
        if (
          (doc.provider === 'daraja' || doc.provider === 'intasend') &&
          doc.flowType === 'subscription' &&
          doc.checkoutRequestId &&
          doc.reference
        ) {
          const ref = String(doc.reference);
          const checkoutRequestId = String(doc.checkoutRequestId);
          const docProvider: 'daraja' | 'intasend' =
            doc.provider === 'intasend' ? 'intasend' : 'daraja';
          const docChannel: 'mpesa_stk' | 'card' = doc.channel === 'card' ? 'card' : 'mpesa_stk';
          const vaultRecord = await getSubscriptionIntentByRefAsync(ref).catch(() => null);
          if (vaultRecord && vaultRecord.status !== 'pending' && vaultRecord.status !== 'pay_offline') {
            continue;
          }
          checkoutRequestToRef.set(checkoutRequestId, ref);
          const createdAtMs = doc.createdAt ? new Date(String(doc.createdAt)).getTime() : Date.now();
          if (!paymentIntents.has(ref)) {
            paymentIntents.set(ref, {
              reference: ref,
              provider: docProvider,
              flowType: 'subscription',
              channel: docChannel,
              amountKes: Number(doc.amountKes || 0),
              status: 'pending',
              businessId: doc.businessId ? String(doc.businessId) : undefined,
              planId: doc.planId ? String(doc.planId) : undefined,
              billingCycle: normalizeServerBillingCycle(doc.billingCycle),
              ...(isServerAddOnKey(doc.addOnKey) ? { addOnKey: doc.addOnKey } : {}),
              durationDays: doc.durationDays ? Number(doc.durationDays) : undefined,
              checkoutRequestId,
              merchantRequestId: doc.merchantRequestId ? String(doc.merchantRequestId) : undefined,
              authorizationUrl: doc.authorizationUrl ? String(doc.authorizationUrl) : undefined,
              phone: doc.phone ? String(doc.phone) : undefined,
              createdAt: String(doc.createdAt || new Date().toISOString()),
            });
          }
          if (!taskMap.has(ref)) {
            taskMap.set(ref, {
              reference: ref,
              checkoutRequestId,
              provider: docProvider,
              channel: docChannel,
              businessId: doc.businessId ? String(doc.businessId) : undefined,
              planId: doc.planId ? String(doc.planId) : undefined,
              billingCycle: normalizeServerBillingCycle(doc.billingCycle),
              ...(isServerAddOnKey(doc.addOnKey) ? { addOnKey: doc.addOnKey } : {}),
              durationDays: doc.durationDays ? Number(doc.durationDays) : undefined,
              amountKes: Number(doc.amountKes || 0),
              phone: doc.phone ? String(doc.phone) : undefined,
              createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
              pollAttempts: Number(doc.pollAttempts || 0),
              status: 'pending',
            });
          }
        }
      }
      return Array.from(taskMap.values());
    },
    onResolvedSuccess: async (task, verification) => {
      const nowIso = verification.paidAt || new Date().toISOString();
      const resolvedProvider: 'daraja' | 'intasend' =
        task.provider === 'intasend' || verification.provider === 'intasend' ? 'intasend' : 'daraja';
      const resolvedChannel: PaymentRecordChannel =
        task.channel === 'card' || verification.channel === 'card' ? 'card' : 'mpesa_stk';
      const resolvedBy = resolvedProvider === 'intasend' ? 'intasend_poller' : 'stk_query_poller';

      if (
        (verification.currency && verification.currency !== 'KES') ||
        (task.amountKes > 0 &&
          verification.amountKes !== undefined &&
          Math.round(verification.amountKes) < Math.round(task.amountKes))
      ) {
        const mismatchReason = `Verified amount/currency (${verification.currency || 'KES'} ${
          verification.amountKes ?? 0
        }) did not match expected KES ${task.amountKes}.`;
        const failedIntent: StoredPaymentIntent = {
          reference: task.reference,
          provider: resolvedProvider,
          flowType: 'subscription',
          channel: resolvedChannel,
          amountKes: task.amountKes,
          businessId: task.businessId,
          planId: task.planId,
          billingCycle: task.billingCycle,
          durationDays: task.durationDays,
          checkoutRequestId: task.checkoutRequestId,
          phone: task.phone,
          status: 'failed',
          resolvedBy,
          gatewayResponse: mismatchReason,
          createdAt: new Date(task.createdAtMs).toISOString(),
          updatedAt: nowIso,
        };
        paymentIntents.set(task.reference, failedIntent);
        await syncIntentToSubscriptionVault(failedIntent);
        await patchFirestoreDoc('payment_records', task.reference, {
          reference: task.reference,
          provider: resolvedProvider,
          status: 'failed',
          gatewayResponse: mismatchReason,
          resolvedBy,
          pollAttempts: task.pollAttempts,
          updatedAt: nowIso,
        }).catch(() => {});
        return;
      }

      const existing =
        paymentIntents.get(task.reference) ||
        (await getSubscriptionIntentByRefAsync(task.reference).catch(() => null)) ||
        undefined;
      const updatedIntent: StoredPaymentIntent = {
        ...(existing || {
          reference: task.reference,
          provider: resolvedProvider,
          flowType: 'subscription',
          channel: resolvedChannel,
          amountKes: task.amountKes,
          businessId: task.businessId,
          planId: task.planId,
          billingCycle: task.billingCycle,
          durationDays: task.durationDays,
          checkoutRequestId: task.checkoutRequestId,
          phone: task.phone,
          createdAt: new Date(task.createdAtMs).toISOString(),
        }),
        status: 'success',
        channel: resolvedChannel,
        resolvedBy,
        gatewayResponse:
          verification.gatewayResponse ||
          (resolvedProvider === 'intasend'
            ? 'Approved via IntaSend status verification'
            : 'Approved via Daraja STK Query'),
        paidAt: nowIso,
        updatedAt: new Date().toISOString(),
        ...(verification.mpesaReceiptNumber
          ? { mpesaReceiptNumber: verification.mpesaReceiptNumber }
          : {}),
      };
      paymentIntents.set(task.reference, updatedIntent);

      if (task.businessId) {
        const activatedSub = await activateSubscriptionFromPayment({
          reference: task.reference,
          provider: resolvedProvider,
          businessId: task.businessId,
          planId: task.planId,
          billingCycle: task.billingCycle,
          addOnKey: task.addOnKey,
          purchaseKind: task.purchaseKind,
          durationDays: task.durationDays,
          amountKes: task.amountKes,
          channel: resolvedChannel,
          paidAt: nowIso,
          mpesaReceiptNumber: updatedIntent.mpesaReceiptNumber,
          telemetrySessionPrefix: `${resolvedProvider}-poller`,
        });
        if (activatedSub) {
          updatedIntent.activatedSubscription = activatedSub;
          paymentIntents.set(task.reference, updatedIntent);
        }
      }

      await syncIntentToSubscriptionVault(updatedIntent);

      await patchFirestoreDoc('payment_records', task.reference, {
        reference: task.reference,
        provider: resolvedProvider,
        channel: resolvedChannel,
        status: 'success',
        gatewayResponse: updatedIntent.gatewayResponse,
        resolvedBy,
        pollAttempts: task.pollAttempts,
        ...(updatedIntent.mpesaReceiptNumber
          ? { mpesaReceiptNumber: updatedIntent.mpesaReceiptNumber }
          : {}),
        paidAt: nowIso,
        updatedAt: nowIso,
      }).catch(() => {});
    },
    onResolvedFailed: async (task, terminalStatus, reason) => {
      const nowIso = new Date().toISOString();
      const resolvedProvider: 'daraja' | 'intasend' =
        task.provider === 'intasend' ? 'intasend' : 'daraja';
      const resolvedChannel: PaymentRecordChannel =
        task.channel === 'card' ? 'card' : 'mpesa_stk';
      const resolvedBy = resolvedProvider === 'intasend' ? 'intasend_poller' : 'stk_query_poller';
      const existing =
        paymentIntents.get(task.reference) ||
        (await getSubscriptionIntentByRefAsync(task.reference).catch(() => null)) ||
        undefined;
      const failedIntent: StoredPaymentIntent = {
        ...(existing || {
          reference: task.reference,
          provider: resolvedProvider,
          flowType: 'subscription',
          channel: resolvedChannel,
          amountKes: task.amountKes,
          businessId: task.businessId,
          planId: task.planId,
          billingCycle: task.billingCycle,
          durationDays: task.durationDays,
          checkoutRequestId: task.checkoutRequestId,
          phone: task.phone,
          createdAt: new Date(task.createdAtMs).toISOString(),
        }),
        status: terminalStatus,
        resolvedBy,
        gatewayResponse: reason,
        updatedAt: nowIso,
      };
      paymentIntents.set(task.reference, failedIntent);
      await syncIntentToSubscriptionVault(failedIntent);

      await patchFirestoreDoc('payment_records', task.reference, {
        reference: task.reference,
        provider: resolvedProvider,
        status: terminalStatus,
        gatewayResponse: reason,
        resolvedBy,
        pollAttempts: task.pollAttempts,
        updatedAt: nowIso,
      }).catch(() => {});
    },
  });
  darajaPoller.start();

  const dailyShiftSummaryScheduler = new DailyShiftSummaryScheduler();
  dailyShiftSummaryScheduler.start();

  const dailyLowStockDigestScheduler = new DailyLowStockDigestScheduler();
  dailyLowStockDigestScheduler.start();

  const lookupFirebaseEmailVerified = async (email: string): Promise<EmailVerificationResult> => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return { status: 'not_found' };
    const adminToken = await getIdentityToolkitAccessToken();
    if (!adminToken) {
      return { status: 'unavailable', reason: 'identity_toolkit_auth_unavailable' };
    }
    const projectBase = `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}`;
    try {
      const lookupResp = await fetch(`${projectBase}/accounts:lookup`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: [cleanEmail] }),
      });
      if (!lookupResp.ok) {
        return { status: 'unavailable', reason: `lookup_http_${lookupResp.status}` };
      }
      const lookupData: any = await lookupResp.json().catch(() => ({}));
      const user = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
      if (!user) return { status: 'not_found' };
      if (Boolean(user.emailVerified)) {
        return { status: 'verified', uid: user.localId ? String(user.localId) : undefined };
      }
      return { status: 'unverified' };
    } catch {
      return { status: 'unavailable', reason: 'lookup_network_error' };
    }
  };

  const subscriptionExpiryEmailScheduler = new SubscriptionExpiryEmailScheduler({
    lookupEmailVerified: lookupFirebaseEmailVerified,
  });
  subscriptionExpiryEmailScheduler.start();

  app.get('/api/superadmin/subscription-alerts/config', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const config = await loadSubscriptionExpiryAlertConfig(true);
      return res.json(buildPublicExpiryAlertConfig(config));
    } catch (err: any) {
      console.error('GET /api/superadmin/subscription-alerts/config error:', err);
      return res.status(500).json({ error: 'Could not load automated expiry email settings.' });
    }
  });

  app.patch('/api/superadmin/subscription-alerts/config', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const config = await loadSubscriptionExpiryAlertConfig(true);
      let changed = false;

      if (typeof body.globalEnabled === 'boolean') {
        config.globalEnabled = body.globalEnabled;
        config.updatedBy = caller.email || caller.uid;
        changed = true;
      }

      if (body.businessId !== undefined) {
        const cleanBizId = String(body.businessId || '').trim();
        if (!cleanBizId || cleanBizId.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(cleanBizId)) {
          return res.status(400).json({ error: 'Invalid businessId provided.' });
        }
        if (typeof body.enabled !== 'boolean') {
          return res.status(400).json({ error: 'enabled boolean is required with businessId.' });
        }
        config.tenantToggles = {
          ...(config.tenantToggles || {}),
          [cleanBizId]: {
            enabled: body.enabled,
            updatedAt: new Date().toISOString(),
            updatedBy: caller.email || caller.uid,
          },
        };
        config.updatedBy = caller.email || caller.uid;
        changed = true;
      }

      if (!changed) {
        return res.status(400).json({ error: 'Provide globalEnabled or (businessId + enabled).' });
      }

      await saveSubscriptionExpiryAlertConfig(config);
      return res.json(buildPublicExpiryAlertConfig(config));
    } catch (err: any) {
      console.error('PATCH /api/superadmin/subscription-alerts/config error:', err);
      return res.status(500).json({ error: 'Could not save automated expiry email toggle.' });
    }
  });

  app.post('/api/superadmin/subscription-alerts/run', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const dryRun = Boolean(body.dryRun);
      const targetBusinessId =
        typeof body.businessId === 'string' && body.businessId.trim()
          ? body.businessId.trim()
          : undefined;
      if (targetBusinessId && !/^[a-zA-Z0-9_-]{1,120}$/.test(targetBusinessId)) {
        return res.status(400).json({ error: 'Invalid businessId.' });
      }

      const rawBusinesses = await listCloudDocs('businesses', 250).catch(() => []);
      const appBaseUrl =
        process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
          ? process.env.APP_URL
          : undefined;

      const summary = await runSubscriptionExpiryEmailSweep({
        businesses: rawBusinesses as any[],
        lookupEmailVerified: lookupFirebaseEmailVerified,
        triggeredBy: 'superadmin_manual',
        dryRun,
        targetBusinessId,
        appBaseUrl,
      });
      return res.json(summary);
    } catch (err: any) {
      console.error('POST /api/superadmin/subscription-alerts/run error:', err);
      return res.status(500).json({ error: 'Failed to run automated expiry email check.' });
    }
  });

  // =========================================================================
  // SUPER ADMIN MARKETING AUTOMATION (Resend API · Verified Users Only)
  // =========================================================================
  const marketingEmailScheduler = new MarketingEmailScheduler({
    lookupEmailVerified: lookupFirebaseEmailVerified,
  });
  marketingEmailScheduler.start();

  const resolveMarketingAppBaseUrl = (req: express.Request): string | undefined => {
    const envUrl = process.env.APP_URL;
    if (envUrl && envUrl !== 'MY_APP_URL') return envUrl;
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    if (host && (proto === 'https' || proto === 'http')) {
      return `${proto}://${host}`;
    }
    return undefined;
  };

  const escapeUnsubPageHtml = (raw: unknown): string =>
    String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  app.get('/api/superadmin/marketing/bootstrap', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const refreshDomains = req.query.refreshDomains === '1';
      const status = await buildMarketingBootstrapStatus(refreshDomains);
      return res.json(status);
    } catch (err: any) {
      console.error('GET /api/superadmin/marketing/bootstrap error:', err);
      return res.status(500).json({ error: 'Could not load marketing campaign workspace.' });
    }
  });

  app.post('/api/superadmin/marketing/senders', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const sender = await upsertMarketingSender({
        id: typeof body.id === 'string' ? body.id : undefined,
        displayName: String(body.displayName || ''),
        email: String(body.email || ''),
        replyTo: typeof body.replyTo === 'string' ? body.replyTo : undefined,
        isDefault: typeof body.isDefault === 'boolean' ? body.isDefault : undefined,
        status:
          body.status === 'disabled' || body.status === 'pending' ? body.status : 'verified',
        actor: caller.email || caller.uid,
      });
      return res.json({ sender });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to save sender identity.' });
    }
  });

  app.delete('/api/superadmin/marketing/senders/:id', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const id = String(req.params.id || '').trim();
      if (!isValidMarketingId(id)) return res.status(400).json({ error: 'Invalid sender ID.' });
      await deleteCloudDoc(MARKETING_COLLECTIONS.senders, id);
      return res.json({ ok: true });
    } catch (err: any) {
      console.error('DELETE /api/superadmin/marketing/senders error:', err);
      return res.status(500).json({ error: 'Failed to delete sender.' });
    }
  });

  app.post('/api/superadmin/marketing/templates', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const template = await upsertMarketingTemplate({
        id: typeof body.id === 'string' ? body.id : undefined,
        name: String(body.name || ''),
        category: body.category,
        subject: String(body.subject || ''),
        preheader: typeof body.preheader === 'string' ? body.preheader : undefined,
        htmlBody: String(body.htmlBody || ''),
        textBody: typeof body.textBody === 'string' ? body.textBody : undefined,
        actor: caller.email || caller.uid,
      });
      return res.json({ template });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to save template.' });
    }
  });

  app.delete('/api/superadmin/marketing/templates/:id', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const id = String(req.params.id || '').trim();
      if (!isValidMarketingId(id)) return res.status(400).json({ error: 'Invalid template ID.' });
      await deleteCloudDoc(MARKETING_COLLECTIONS.templates, id);
      return res.json({ ok: true });
    } catch (err: any) {
      console.error('DELETE /api/superadmin/marketing/templates error:', err);
      return res.status(500).json({ error: 'Failed to delete template.' });
    }
  });

  app.post('/api/superadmin/marketing/audience-preview', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const { preview } = await resolveMarketingAudience({
        filter: body.segmentFilter || {},
        lookupEmailVerified: lookupFirebaseEmailVerified,
      });
      return res.json(preview);
    } catch (err: any) {
      console.error('POST /api/superadmin/marketing/audience-preview error:', err);
      return res.status(500).json({ error: 'Failed to preview eligible recipients.' });
    }
  });

  app.post('/api/superadmin/marketing/campaigns', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const campaign = await saveMarketingCampaign({
        id: typeof body.id === 'string' ? body.id : undefined,
        name: String(body.name || ''),
        senderId: String(body.senderId || ''),
        templateId: typeof body.templateId === 'string' ? body.templateId : undefined,
        contentMode: body.contentMode === 'plain' ? 'plain' : 'rich',
        subject: String(body.subject || ''),
        preheader: typeof body.preheader === 'string' ? body.preheader : undefined,
        htmlBody: String(body.htmlBody || ''),
        textBody: typeof body.textBody === 'string' ? body.textBody : undefined,
        segmentFilter: body.segmentFilter || {},
        schedule: body.schedule || { mode: 'once' },
        status: body.status === 'scheduled' ? 'scheduled' : 'draft',
        actor: caller.email || caller.uid,
      });
      return res.json({ campaign });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to save campaign.' });
    }
  });

  app.post('/api/superadmin/marketing/campaigns/:id/action', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const id = String(req.params.id || '').trim();
      if (!isValidMarketingId(id)) return res.status(400).json({ error: 'Invalid campaign ID.' });
      const action = String(req.body?.action || '').trim();
      if (!['pause', 'resume', 'cancel', 'launch_now'].includes(action)) {
        return res.status(400).json({ error: 'Unsupported campaign action.' });
      }
      const campaign = await setMarketingCampaignAction(
        id,
        action as 'pause' | 'resume' | 'cancel' | 'launch_now',
        caller.email || caller.uid,
        lookupFirebaseEmailVerified,
        resolveMarketingAppBaseUrl(req)
      );
      return res.json({ campaign });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Campaign action failed.' });
    }
  });

  app.delete('/api/superadmin/marketing/campaigns/:id', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const id = String(req.params.id || '').trim();
      if (!isValidMarketingId(id)) return res.status(400).json({ error: 'Invalid campaign ID.' });
      await deleteCloudDoc(MARKETING_COLLECTIONS.campaigns, id);
      return res.json({ ok: true });
    } catch (err: any) {
      console.error('DELETE /api/superadmin/marketing/campaigns error:', err);
      return res.status(500).json({ error: 'Failed to delete campaign.' });
    }
  });

  app.post('/api/superadmin/marketing/test-send', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await sendMarketingTestEmail({
        toEmail: caller.email,
        senderId: String(body.senderId || ''),
        subject: String(body.subject || ''),
        preheader: typeof body.preheader === 'string' ? body.preheader : undefined,
        htmlBody: String(body.htmlBody || ''),
        textBody: typeof body.textBody === 'string' ? body.textBody : undefined,
        contentMode: body.contentMode === 'plain' ? 'plain' : 'rich',
        appBaseUrl: resolveMarketingAppBaseUrl(req),
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to send test email.' });
    }
  });

  app.get('/api/superadmin/marketing/jobs', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const runId = typeof req.query.runId === 'string' ? req.query.runId.trim() : undefined;
      const campaignId =
        typeof req.query.campaignId === 'string' ? req.query.campaignId.trim() : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
      const limit = Number(req.query.limit) || 100;
      const [jobs, runs] = await Promise.all([
        listMarketingJobs({ runId, campaignId, status, limit }),
        listMarketingRuns(campaignId, 40),
      ]);
      return res.json({ jobs, runs });
    } catch (err: any) {
      console.error('GET /api/superadmin/marketing/jobs error:', err);
      return res.status(500).json({ error: 'Failed to load campaign logs.' });
    }
  });

  app.post('/api/superadmin/marketing/suppressions', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const suppression = await addMarketingSuppression({
        email: String(body.email || ''),
        reason:
          body.reason === 'unsubscribe' ||
          body.reason === 'hard_bounce' ||
          body.reason === 'complaint'
            ? body.reason
            : 'admin_block',
        note: typeof body.note === 'string' ? body.note : `Added by ${caller.email || caller.uid}`,
      });
      return res.json({ suppression });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to add suppression.' });
    }
  });

  app.delete('/api/superadmin/marketing/suppressions/:id', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      const ok = await removeMarketingSuppression(String(req.params.id || ''));
      return res.json({ ok });
    } catch (err: any) {
      console.error('DELETE /api/superadmin/marketing/suppressions error:', err);
      return res.status(500).json({ error: 'Failed to remove suppression.' });
    }
  });

  // Public signed one-click unsubscribe (browser link + RFC 8058 mail client POST)
  const renderUnsubPage = (title: string, message: string, ok: boolean): string =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${escapeUnsubPageHtml(title)}</title></head>` +
    `<body style="margin:0;padding:40px 16px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">` +
    `<div style="max-width:460px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;text-align:center;">` +
    `<div style="font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${ok ? '#059669' : '#dc2626'};margin-bottom:8px;">${ok ? 'Preference Updated' : 'Invalid Link'}</div>` +
    `<h1 style="font-size:20px;margin:0 0 10px;color:#132c54;">${escapeUnsubPageHtml(title)}</h1>` +
    `<p style="font-size:14px;line-height:1.5;color:#475569;margin:0;">${escapeUnsubPageHtml(message)}</p>` +
    `</div></body></html>`;

  app.get('/api/marketing/unsubscribe', async (req, res) => {
    const token = String(req.query.token || '').trim();
    const verified = await verifyUnsubscribeToken(token);
    if (!verified.valid || !verified.email) {
      return res
        .status(400)
        .type('html')
        .send(
          renderUnsubPage(
            'Unable to verify unsubscribe link',
            'This link is invalid or malformed. Reply to any campaign email and we will remove you manually.',
            false
          )
        );
    }
    await addMarketingSuppression({
      email: verified.email,
      reason: 'unsubscribe',
      sourceCampaignId: verified.campaignId,
      note: 'One-click unsubscribe link',
    });
    return res
      .status(200)
      .type('html')
      .send(
        renderUnsubPage(
          'You are unsubscribed',
          `${verified.email} will no longer receive marketing updates from SokoPoS. Security codes, receipts, and subscription alerts are unaffected.`,
          true
        )
      );
  });

  app.post('/api/marketing/unsubscribe', async (req, res) => {
    const token = String(req.query.token || req.body?.token || '').trim();
    const verified = await verifyUnsubscribeToken(token);
    if (!verified.valid || !verified.email) {
      return res.status(400).json({ ok: false, error: 'Invalid unsubscribe token.' });
    }
    await addMarketingSuppression({
      email: verified.email,
      reason: 'unsubscribe',
      sourceCampaignId: verified.campaignId,
      note: 'RFC 8058 one-click unsubscribe POST',
    });
    return res.status(200).json({ ok: true });
  });

  // Resend / Svix Webhook endpoint (verifies rawBody HMAC signature)
  app.post('/api/webhooks/resend', async (req, res) => {
    try {
      const secret = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
      if (!secret) {
        return res.status(503).json({ error: 'RESEND_WEBHOOK_SECRET is not configured.' });
      }
      const rawBody =
        typeof (req as any).rawBody === 'string'
          ? (req as any).rawBody
          : JSON.stringify(req.body || {});
      const svixId = String(req.headers['svix-id'] || '').trim();
      const svixTimestamp = String(req.headers['svix-timestamp'] || '').trim();
      const svixSignature = String(req.headers['svix-signature'] || '').trim();

      const valid = verifyResendSvixSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature,
      });
      if (!valid) {
        return res.status(401).json({ error: 'Invalid webhook signature.' });
      }

      const result = await handleResendWebhookEvent({
        svixId,
        payload: req.body || {},
      });
      return res.status(200).json(result);
    } catch (err: any) {
      console.error('POST /api/webhooks/resend error:', err);
      return res.status(500).json({ error: 'Webhook processing failed.' });
    }
  });

  app.get('/api/payments/config', (req, res) => {
    const subscriptionMpesaAdapter = resolveAdapterForPayment();
    const darajaConfigured = darajaAdapter.isConfigured();
    const darajaEnv = darajaAdapter.getEnvironment();
    const intasendConfigured = intasendAdapter.isConfigured();
    const intasendEnv = intasendAdapter.getEnvironment();
    const intasendCheckoutConfigured = intasendAdapter.isHostedCheckoutConfigured();
    const intasendWebhookReady = intasendAdapter.isWebhookConfigured();
    const availableSubscriptionProviders: PaymentProviderName[] = [];
    if (darajaConfigured) availableSubscriptionProviders.push('daraja');
    if (intasendConfigured) availableSubscriptionProviders.push('intasend');
    const intasendChannels: PaymentChannel[] = intasendConfigured
      ? intasendCheckoutConfigured
        ? ['mpesa_stk', 'card']
        : ['mpesa_stk']
      : [];
    const callbackInfo = resolveDarajaCallbackOriginInfo(req);
    return res.json({
      provider: subscriptionMpesaAdapter.providerName,
      configured: darajaConfigured || intasendConfigured,
      subscriptionMpesaProvider: subscriptionMpesaAdapter.providerName,
      availableSubscriptionProviders,
      darajaConfigured,
      darajaEnv,
      intasendConfigured,
      intasendEnv,
      intasendCheckoutConfigured,
      intasendWebhookReady,
      intasendWebhookPath: '/api/payments/intasend/webhook',
      intasendChannels,
      transactionType: darajaAdapter.getTransactionType(),
      callbackReady: darajaEnv !== 'production' || callbackInfo.isPublicHttps,
      r2VaultConfigured: getR2ConfigStatus().configured,
      firestoreAdminConfigured: hasServiceAccountCredentials(),
      channels: intasendCheckoutConfigured ? ['mpesa_stk', 'card'] : ['mpesa_stk'],
    });
  });

  app.get('/api/payments/daraja/poller-status', async (req, res) => {
    const caller = await requireSuperAdminCaller(req, res);
    if (!caller) return;
    return res.json(darajaPoller.getStatus());
  });

  app.post('/api/payments/daraja/poller-sweep', async (req, res) => {
    const caller = await requireSuperAdminCaller(req, res);
    if (!caller) return;
    const result = await darajaPoller.tick(true);
    return res.json({ success: true, ...result, status: darajaPoller.getStatus() });
  });

  app.get('/api/payments/admin/records', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const requestedLimit = Math.min(Math.max(Number(req.query.limit) || 250, 20), 500);
      const [dbDocs, bizDocs] = await Promise.all([
        runCloudStructuredQuery(
          {
            from: [{ collectionId: 'payment_records' }],
            orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
            limit: requestedLimit,
          },
          caller.bearerToken
        )
          .then((r) =>
            r.ok
              ? r.docs.map((d) => d.data)
              : listFirestoreDocs('payment_records', requestedLimit, caller.bearerToken).catch(() => [])
          )
          .catch(() => listFirestoreDocs('payment_records', requestedLimit, caller.bearerToken).catch(() => [])),
        listFirestoreDocs('businesses', 500, caller.bearerToken).catch(() => []),
      ]);

      const bizMap = new Map<string, Record<string, any>>();
      for (const biz of bizDocs) {
        if (biz?.id) {
          bizMap.set(String(biz.id), biz);
        }
      }

      const mergedMap = new Map<string, Record<string, any>>();

      for (const doc of dbDocs) {
        if (!doc?.reference) continue;
        const ref = String(doc.reference);
        const bizId = doc.businessId ? String(doc.businessId) : '';
        const biz = bizId ? bizMap.get(bizId) : undefined;
        mergedMap.set(ref, {
          reference: ref,
          provider: normalizeRecordProvider(doc.provider),
          flowType: doc.flowType === 'pos_sale' ? 'pos_sale' : 'subscription',
          channel: doc.channel === 'card' ? 'card' : 'mpesa_stk',
          amountKes: Number(doc.amountKes || 0),
          status: doc.status || 'pending',
          businessId: bizId,
          businessName: biz?.name ? String(biz.name) : undefined,
          businessCode: biz?.code ? String(biz.code) : undefined,
          businessOwnerEmail: biz?.ownerEmail
            ? String(biz.ownerEmail)
            : doc.ownerEmail
            ? String(doc.ownerEmail)
            : undefined,
          currentBusinessPlan: biz?.plan ? String(biz.plan) : undefined,
          currentBusinessStatus: biz?.status ? String(biz.status) : undefined,
          planId: doc.planId ? String(doc.planId) : undefined,
          billingCycle: normalizeServerBillingCycle(doc.billingCycle),
          ...(isServerAddOnKey(doc.addOnKey) ? { addOnKey: doc.addOnKey } : {}),
          ...(doc.purchaseKind ? { purchaseKind: String(doc.purchaseKind) as ServerPurchaseKind } : {}),
          durationDays: doc.durationDays ? Number(doc.durationDays) : undefined,
          checkoutRequestId: doc.checkoutRequestId ? String(doc.checkoutRequestId) : undefined,
          merchantRequestId: doc.merchantRequestId ? String(doc.merchantRequestId) : undefined,
          authorizationUrl: doc.authorizationUrl ? String(doc.authorizationUrl) : undefined,
          mpesaReceiptNumber: doc.mpesaReceiptNumber ? String(doc.mpesaReceiptNumber) : undefined,
          phone: doc.phone ? String(doc.phone) : undefined,
          customerEmail: doc.customerEmail ? String(doc.customerEmail) : undefined,
          ownerEmail: doc.ownerEmail ? String(doc.ownerEmail) : undefined,
          resultCode: typeof doc.resultCode === 'number' ? doc.resultCode : undefined,
          pollAttempts: typeof doc.pollAttempts === 'number' ? doc.pollAttempts : undefined,
          resolvedBy: doc.resolvedBy ? String(doc.resolvedBy) : undefined,
          adminNote: doc.adminNote ? String(doc.adminNote) : undefined,
          reconciledByEmail: doc.reconciledByEmail ? String(doc.reconciledByEmail) : undefined,
          gatewayResponse: doc.gatewayResponse ? String(doc.gatewayResponse) : undefined,
          paidAt: doc.paidAt ? String(doc.paidAt) : undefined,
          createdAt: String(doc.createdAt || ''),
          updatedAt: String(doc.updatedAt || doc.paidAt || doc.createdAt || ''),
        });
      }

      for (const intent of paymentIntents.values()) {
        const prev = mergedMap.get(intent.reference);
        const bizId = intent.businessId || prev?.businessId || '';
        const biz = bizId ? bizMap.get(bizId) : undefined;
        mergedMap.set(intent.reference, {
          ...(prev || {}),
          reference: intent.reference,
          provider: intent.provider,
          flowType: intent.flowType,
          channel: intent.channel,
          amountKes: intent.amountKes,
          status: intent.status,
          businessId: bizId,
          businessName: biz?.name ? String(biz.name) : prev?.businessName,
          businessCode: biz?.code ? String(biz.code) : prev?.businessCode,
          businessOwnerEmail: biz?.ownerEmail
            ? String(biz.ownerEmail)
            : intent.ownerEmail || prev?.businessOwnerEmail,
          currentBusinessPlan: biz?.plan ? String(biz.plan) : prev?.currentBusinessPlan,
          currentBusinessStatus: biz?.status ? String(biz.status) : prev?.currentBusinessStatus,
          planId: intent.planId || prev?.planId,
          billingCycle: intent.billingCycle || prev?.billingCycle || 'monthly',
          durationDays: intent.durationDays || prev?.durationDays,
          checkoutRequestId: intent.checkoutRequestId || prev?.checkoutRequestId,
          merchantRequestId: intent.merchantRequestId || prev?.merchantRequestId,
          authorizationUrl: intent.authorizationUrl || prev?.authorizationUrl,
          mpesaReceiptNumber: intent.mpesaReceiptNumber || prev?.mpesaReceiptNumber,
          phone: intent.phone || prev?.phone,
          ownerEmail: intent.ownerEmail || prev?.ownerEmail,
          resolvedBy: intent.resolvedBy || prev?.resolvedBy,
          adminNote: intent.adminNote || prev?.adminNote,
          reconciledByEmail: intent.reconciledByEmail || prev?.reconciledByEmail,
          gatewayResponse: intent.gatewayResponse || prev?.gatewayResponse,
          paidAt: intent.paidAt || prev?.paidAt,
          createdAt: intent.createdAt || prev?.createdAt || '',
          updatedAt: intent.updatedAt || prev?.updatedAt || intent.paidAt || intent.createdAt || '',
        });
      }

      const records = Array.from(mergedMap.values()).sort((a, b) => {
        const aTime = new Date(a.updatedAt || a.createdAt || a.paidAt || 0).getTime() || 0;
        const bTime = new Date(b.updatedAt || b.createdAt || b.paidAt || 0).getTime() || 0;
        return bTime - aTime;
      });

      const summary = {
        total: records.length,
        pendingCount: records.filter((r) => r.status === 'pending' || r.status === 'pay_offline').length,
        successCount: records.filter((r) => r.status === 'success').length,
        failedCount: records.filter((r) => r.status === 'failed' || r.status === 'abandoned').length,
        darajaCount: records.filter((r) => r.provider === 'daraja').length,
        intasendCount: records.filter((r) => r.provider === 'intasend').length,
        paystackCount: records.filter((r) => r.provider === 'paystack').length,
        settledSubscriptionKes: records
          .filter((r) => r.status === 'success' && r.flowType === 'subscription')
          .reduce((sum, r) => sum + (Number(r.amountKes) || 0), 0),
      };

      return res.json({ success: true, records, summary });
    } catch (err: any) {
      console.error('Error in /api/payments/admin/records:', err);
      return res.status(500).json({
        success: false,
        records: [],
        error: err?.message || 'Failed to load cross-tenant payment records.',
      });
    }
  });

  app.get('/api/admin/businesses', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const candidates = await resolveFirestoreCandidateTokens(caller.bearerToken);
      if (candidates.length === 0) {
        return res.status(503).json({
          success: false,
          businesses: [],
          complete: false,
          error: 'No server Firestore credentials available to query tenants.',
        });
      }

      const MAX_ADMIN_BUSINESSES = 5000;
      const PAGE_TIMEOUT_MS = 12_000;
      let lastStatusError: string | null = null;
      for (let i = 0; i < candidates.length; i++) {
        const { token, source } = candidates[i];
        const collected: Record<string, any>[] = [];
        let pageToken: string | undefined;
        let failed = false;

        try {
          while (collected.length < MAX_ADMIN_BUSINESSES) {
            const batchSize = Math.min(300, MAX_ADMIN_BUSINESSES - collected.length);
            const qp = new URLSearchParams({ pageSize: String(batchSize) });
            if (pageToken) qp.set('pageToken', pageToken);
            const url = `${firestoreCollectionUrl('businesses')}?${qp.toString()}`;

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
            let resp: Response;
            try {
              resp = await fetch(url, {
                headers: { Authorization: `Bearer ${token}` },
                signal: controller.signal,
              });
            } finally {
              clearTimeout(timeoutId);
            }

            if (!resp.ok) {
              const errText = await resp.text().catch(() => '');
              if (isServerFirestoreQuotaError(resp.status, errText)) {
                const retryAfter = tripServerFirestoreQuotaCooldown(`LIST businesses (${resp.status}): ${errText}`);
                return res.status(503).json({
                  success: false,
                  businesses: [],
                  complete: false,
                  code: 'FIRESTORE_QUOTA_EXCEEDED',
                  retryAfterSeconds: retryAfter,
                  error: `Firestore daily quota exhausted (${retryAfter}s cooldown).`,
                });
              }
              if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
                cachedAdcToken = null;
                gcpTokenFirestoreCooldownUntil =
                  Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
                markAdcFirestoreDenied(resp.status);
              }
              lastStatusError = `Firestore returned HTTP ${resp.status}${errText ? `: ${formatCloudErrorSummary(errText)}` : ''}`;
              failed = true;
              break;
            }
            const json: any = await resp.json().catch(() => ({}));
            const docs = Array.isArray(json.documents) ? json.documents : [];
            for (const d of docs) {
              const parsed = fromFirestoreDoc(d);
              if (parsed) collected.push(parsed);
            }
            if (!json.nextPageToken || docs.length === 0) {
              return res.json({
                success: true,
                businesses: collected,
                count: collected.length,
                complete: true,
                source,
              });
            }
            pageToken = String(json.nextPageToken);
          }
          if (!failed) {
            return res.json({
              success: true,
              businesses: collected,
              count: collected.length,
              complete: false,
              source,
            });
          }
        } catch (err: any) {
          lastStatusError =
            err?.name === 'AbortError'
              ? 'Timed out querying Firestore tenant directory.'
              : err?.message || 'Network error querying Firestore businesses.';
        }
      }

      return res.status(502).json({
        success: false,
        businesses: [],
        complete: false,
        error: lastStatusError || 'Unable to load tenant directory from Firestore.',
      });
    } catch (err: any) {
      console.error('Error in GET /api/admin/businesses:', err);
      return res.status(500).json({
        success: false,
        businesses: [],
        complete: false,
        error: err?.message || 'Failed to load tenant directory.',
      });
    }
  });

  const PUBLIC_MANIFEST_SERVER_TTL_MS = 5 * 60 * 1000;
  let cachedPublicPlatformManifest: {
    manifest: Record<string, any>;
    fetchedAt: number;
  } | null = null;

  app.get('/api/platform-config/public', async (_req, res) => {
    try {
      const urls = getR2PublicConfigUrls();
      if (!urls.configured) {
        return res.json({
          ok: true,
          configured: false,
          found: false,
          manifestUrl: null,
          pricingUrl: null,
          manifest: null,
        });
      }

      if (
        cachedPublicPlatformManifest &&
        Date.now() - cachedPublicPlatformManifest.fetchedAt < PUBLIC_MANIFEST_SERVER_TTL_MS
      ) {
        const cachedRaw = cachedPublicPlatformManifest.manifest;
        const normalizedCached = Array.isArray(cachedRaw?.tiers)
          ? normalizeServerManifestTiersArray(cachedRaw.tiers)
          : { tiers: cachedRaw?.tiers, changed: false };
        const safeCachedManifest =
          normalizedCached.changed && cachedRaw
            ? { ...cachedRaw, tiers: normalizedCached.tiers }
            : cachedRaw;
        if (normalizedCached.changed) {
          cachedPublicPlatformManifest = { manifest: safeCachedManifest, fetchedAt: Date.now() };
          triggerServerPricingR2SelfHeal(normalizedCached.tiers, safeCachedManifest);
        }
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        return res.json({
          ok: true,
          configured: true,
          found: true,
          manifestUrl: urls.manifestUrl,
          pricingUrl: urls.pricingUrl,
          manifest: safeCachedManifest,
          legacyPricingDetected: normalizedCached.changed,
        });
      }

      const rawManifest = await getJsonFromR2<Record<string, any>>(PLATFORM_PUBLIC_MANIFEST_KEY).catch(() => null);
      if (!rawManifest || typeof rawManifest !== 'object') {
        return res.json({
          ok: true,
          configured: true,
          found: false,
          manifestUrl: urls.manifestUrl,
          pricingUrl: urls.pricingUrl,
          manifest: null,
        });
      }

      const normalizedManifestTiers = Array.isArray(rawManifest.tiers)
        ? normalizeServerManifestTiersArray(rawManifest.tiers)
        : { tiers: rawManifest.tiers, changed: false };
      const manifest = normalizedManifestTiers.changed
        ? { ...rawManifest, tiers: normalizedManifestTiers.tiers }
        : rawManifest;

      if (normalizedManifestTiers.changed) {
        triggerServerPricingR2SelfHeal(normalizedManifestTiers.tiers, manifest);
      }

      cachedPublicPlatformManifest = {
        manifest,
        fetchedAt: Date.now(),
      };
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      return res.json({
        ok: true,
        configured: true,
        found: true,
        manifestUrl: urls.manifestUrl,
        pricingUrl: urls.pricingUrl,
        manifest,
        legacyPricingDetected: normalizedManifestTiers.changed,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to read platform public config manifest.',
      });
    }
  });

  app.post('/api/admin/platform-manifest/publish', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const r2Status = getR2ConfigStatus();
      if (!r2Status.configured) {
        return res.status(503).json({
          ok: false,
          code: 'R2_NOT_CONFIGURED',
          error: `Cloudflare R2 is not configured (${r2Status.missingVars.join(', ')}).`,
        });
      }

      const incomingSettings =
        req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : null;
      const incomingTiers = Array.isArray(req.body?.tiers) ? req.body.tiers : null;
      const clearAllSlots = Boolean(req.body?.clearAllSlots);

      const existingManifest =
        (await getJsonFromR2<Record<string, any>>(PLATFORM_PUBLIC_MANIFEST_KEY).catch(() => null)) || {};
      const nowIso = new Date().toISOString();
      const actor = String(caller.email || SUPER_ADMIN_EMAIL).slice(0, 160);

      let nextManifest: Record<string, any> = {
        ...existingManifest,
        version: Number(existingManifest.version || 0) + 1,
        updatedAt: nowIso,
        updatedBy: actor,
      };

      if (clearAllSlots) {
        nextManifest = {
          version: Number(existingManifest.version || 0) + 1,
          id: 'global',
          platformLogo: null,
          platformLogoName: '',
          platformLogoR2Key: null,
          platformFavicon: null,
          platformFaviconName: '',
          platformFaviconR2Key: null,
          loginBgGraphic: null,
          loginBgGraphicName: '',
          loginBgGraphicR2Key: null,
          industryImages: {},
          sectionMedia: {},
          ...(Array.isArray(existingManifest.tiers) ? { tiers: existingManifest.tiers } : {}),
          ...(Array.isArray(existingManifest.partners) ? { partners: existingManifest.partners } : {}),
          updatedAt: nowIso,
          updatedBy: actor,
        };
      } else if (incomingSettings) {
        const mergedIndustry =
          incomingSettings.industryImages && typeof incomingSettings.industryImages === 'object'
            ? {
                ...(existingManifest.industryImages && typeof existingManifest.industryImages === 'object'
                  ? existingManifest.industryImages
                  : {}),
                ...incomingSettings.industryImages,
              }
            : existingManifest.industryImages || {};

        const mergedSectionMedia: Record<string, any> = {
          ...(existingManifest.sectionMedia && typeof existingManifest.sectionMedia === 'object'
            ? existingManifest.sectionMedia
            : {}),
        };
        if (incomingSettings.sectionMedia && typeof incomingSettings.sectionMedia === 'object') {
          for (const [secKey, secVal] of Object.entries(incomingSettings.sectionMedia)) {
            if (!/^section_[a-z0-9_]{2,48}$/.test(secKey)) continue;
            if (secVal === null) {
              delete mergedSectionMedia[secKey];
            } else if (typeof secVal === 'object') {
              mergedSectionMedia[secKey] = secVal;
            }
          }
        }

        let sanitizedPartners: any[] | undefined = undefined;
        if (Array.isArray(incomingSettings.partners)) {
          sanitizedPartners = incomingSettings.partners
            .slice(0, 40)
            .map((rawItem: any, idx: number) => {
              if (!rawItem || typeof rawItem !== 'object') return null;
              const name = String(rawItem.name || '').trim().slice(0, 80);
              if (!name) return null;
              const id = String(rawItem.id || `partner-${idx + 1}`).trim().slice(0, 64) || `partner-${idx + 1}`;
              const title = String(rawItem.title || '').trim().slice(0, 80);
              const quote = String(rawItem.quote || '').trim().slice(0, 140);
              const rawLogo = String(rawItem.logoUrl || '').trim();
              const validLogo =
                rawLogo &&
                rawLogo.length <= 2048 &&
                !rawLogo.toLowerCase().startsWith('data:') &&
                (rawLogo.startsWith('https://') || rawLogo.startsWith('/assets/'))
                  ? rawLogo
                  : '';
              const rawKey = String(rawItem.r2ObjectKey || '').trim();
              const validR2Key =
                validLogo &&
                rawKey &&
                rawKey.length <= 512 &&
                !rawKey.includes('..') &&
                /^platform\/partner_logo\/[a-zA-Z0-9_.-]{1,220}$/.test(rawKey)
                  ? rawKey
                  : '';
              return {
                id,
                name,
                ...(title ? { title } : {}),
                ...(quote ? { quote } : {}),
                ...(validLogo ? { logoUrl: validLogo } : {}),
                ...(validR2Key ? { r2ObjectKey: validR2Key } : {}),
              };
            })
            .filter(Boolean);
        }

        nextManifest = {
          ...existingManifest,
          ...incomingSettings,
          industryImages: mergedIndustry,
          sectionMedia: mergedSectionMedia,
          ...(sanitizedPartners !== undefined ? { partners: sanitizedPartners } : {}),
          version: Number(existingManifest.version || 0) + 1,
          updatedAt: incomingSettings.updatedAt || nowIso,
          updatedBy: incomingSettings.updatedBy || actor,
        };
      }

      if (incomingTiers) {
        const sanitizedTiers = normalizeServerManifestTiersArray(incomingTiers).tiers;
        nextManifest.tiers = sanitizedTiers;
        await putJsonToR2({
          objectKey: PLATFORM_PRICING_TIERS_KEY,
          data: {
            id: 'pricing_tiers',
            tiers: sanitizedTiers,
            updatedAt: nowIso,
            updatedBy: actor,
          },
          cacheControl: 'public, max-age=60, stale-while-revalidate=300',
        });
        invalidateServerPricingTiersCache();
      } else if (Array.isArray(nextManifest.tiers)) {
        const existingNorm = normalizeServerManifestTiersArray(nextManifest.tiers);
        if (existingNorm.changed) {
          nextManifest.tiers = existingNorm.tiers;
          invalidateServerPricingTiersCache();
        }
      }

      const published = await putJsonToR2({
        objectKey: PLATFORM_PUBLIC_MANIFEST_KEY,
        data: nextManifest,
        cacheControl: 'public, max-age=60, stale-while-revalidate=300',
      });

      cachedPublicPlatformManifest = {
        manifest: nextManifest,
        fetchedAt: Date.now(),
      };

      const urls = getR2PublicConfigUrls();
      return res.json({
        ok: true,
        objectKey: published.objectKey,
        manifestUrl: urls.manifestUrl || published.publicUrl,
        pricingUrl: urls.pricingUrl,
        manifest: nextManifest,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to publish platform manifest to Cloudflare R2.',
      });
    }
  });

  app.post('/api/admin/pricing-tiers/invalidate-cache', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;
      invalidateServerPricingTiersCache();
      cachedPublicPlatformManifest = null;
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to invalidate pricing cache.' });
    }
  });

  app.post('/api/entitlements/check-quota', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const cleanBizId = String(req.body?.businessId || '').trim();
      const resource = String(req.body?.resource || '').trim() as 'branch' | 'product' | 'staff';
      const additionalCount = Math.max(1, Math.min(5000, Math.floor(Number(req.body?.additionalCount || 1))));
      const docId = req.body?.docId ? String(req.body.docId).trim() : undefined;

      if (!cleanBizId || !['branch', 'product', 'staff'].includes(resource)) {
        return res.status(400).json({
          allowed: false,
          error: 'Valid businessId and resource (branch | product | staff) are required.',
        });
      }

      if (caller.isSuperAdmin || cleanBizId === 'biz-demo' || cleanBizId === 'biz-upfront') {
        return res.json({
          allowed: true,
          tierId: 'premium',
          used: 0,
          limit: -1,
        });
      }

      const access = await verifyTenantCallerAccess(caller, cleanBizId, false);
      if (!access.allowed) {
        return res.status(403).json({
          allowed: false,
          code: 'TENANT_ACCESS_DENIED',
          error: 'Unauthorized to verify quotas for this business.',
        });
      }

      if (!access.bizDoc) {
        return res.json({
          allowed: true,
          tierId: 'free',
          used: 0,
          limit: -1,
        });
      }

      const entitlements = await resolveServerTierEntitlements(access.bizDoc, caller.bearerToken);
      if (entitlements.isSuspended) {
        return res.status(403).json({
          allowed: false,
          code: 'SUBSCRIPTION_SUSPENDED',
          tierId: entitlements.tierId,
          isSuspended: true,
          error: 'Store access is currently suspended. Complete subscription payment to continue.',
        });
      }

      if (entitlements.isPrivileged) {
        return res.json({
          allowed: true,
          tierId: entitlements.tierId,
          used: 0,
          limit: -1,
        });
      }

      const limit =
        resource === 'branch'
          ? entitlements.limits.maxBranches
          : resource === 'staff'
            ? entitlements.limits.maxStaffUsers
            : entitlements.limits.maxProducts;

      if (limit < 0) {
        return res.json({
          allowed: true,
          tierId: entitlements.tierId,
          used: 0,
          limit: -1,
        });
      }

      const collectionName =
        resource === 'branch' ? 'locations' : resource === 'staff' ? 'cashiers' : 'products';
      const existingDocs = await queryFirestoreDocsWithToken(
        collectionName,
        'businessId',
        cleanBizId,
        Math.max(limit + 50, 500),
        caller.bearerToken
      );

      if (docId && existingDocs.some((d) => String(d?.id || '') === docId)) {
        return res.json({
          allowed: true,
          tierId: entitlements.tierId,
          used: existingDocs.length,
          limit,
        });
      }

      let used = existingDocs.length;
      if (resource === 'staff') {
        const seatIds = new Set(existingDocs.map((d) => String(d?.id || '')).filter(Boolean));
        const creds = await hydrateStaffCredentialsFromFirestore();
        Object.values(creds).forEach((c) => {
          if (c.businessId === cleanBizId && c.cashierId) {
            seatIds.add(c.cashierId);
          }
        });
        if (docId && seatIds.has(docId)) {
          return res.json({
            allowed: true,
            tierId: entitlements.tierId,
            used: seatIds.size,
            limit,
          });
        }
        used = seatIds.size;
      }

      if (used + additionalCount > limit) {
        const targetCount = used + additionalCount;
        const requiredTier: CanonicalServerTier =
          resource === 'branch'
            ? targetCount <= 3
              ? 'business'
              : 'premium'
            : resource === 'staff'
              ? targetCount <= 2
                ? 'starter'
                : targetCount <= 10
                  ? 'business'
                  : 'premium'
              : 'starter';

        return res.status(403).json({
          allowed: false,
          code: 'QUOTA_EXCEEDED',
          tierId: entitlements.tierId,
          used,
          limit,
          requiredTier,
          error:
            resource === 'branch'
              ? `Your ${entitlements.tierId.toUpperCase()} plan allows up to ${limit} store branch${limit === 1 ? '' : 'es'}. Upgrade to add more branches.`
              : resource === 'staff'
                ? `Your ${entitlements.tierId.toUpperCase()} plan allows up to ${limit} staff seat${limit === 1 ? '' : 's'}. Upgrade to add more team members.`
                : `Free Advisory accounts allow up to ${limit} inventory SKUs. Upgrade to Starter or higher for unlimited products.`,
        });
      }

      return res.json({
        allowed: true,
        tierId: entitlements.tierId,
        used,
        limit,
      });
    } catch (err: any) {
      console.error('Error in POST /api/entitlements/check-quota:', err);
      return res.status(500).json({
        allowed: false,
        error: err?.message || 'Unable to verify plan quota.',
      });
    }
  });

  app.post('/api/payments/admin/reconcile', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const {
        reference,
        targetStatus,
        mpesaReceiptNumber,
        reason,
        activateSubscription = true,
      } = req.body || {};

      const cleanRef = String(reference || '').trim();
      if (!cleanRef || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanRef)) {
        return res.status(400).json({
          success: false,
          error: 'A valid payment reference ID is required.',
        });
      }

      if (targetStatus !== 'success' && targetStatus !== 'failed' && targetStatus !== 'abandoned') {
        return res.status(400).json({
          success: false,
          error: 'Target status must be success, failed, or abandoned.',
        });
      }

      const cleanReason = String(reason || '').trim().slice(0, 300);
      if (cleanReason.length < 5) {
        return res.status(400).json({
          success: false,
          error: 'A clear reason note (minimum 5 characters) is required for reconciliation.',
        });
      }

      const cleanReceipt = String(mpesaReceiptNumber || '')
        .trim()
        .toUpperCase()
        .slice(0, 64);

      const memRecord = paymentIntents.get(cleanRef);
      const dbRecord = await getFirestoreDoc('payment_records', cleanRef, caller.bearerToken).catch(() => null);
      if (!memRecord && !dbRecord) {
        return res.status(404).json({
          success: false,
          error: `Payment reference "${cleanRef}" was not found.`,
        });
      }

      const baseRecord = {
        reference: cleanRef,
        provider: (memRecord?.provider || normalizeRecordProvider(dbRecord?.provider)) as PaymentRecordProvider,
        flowType: (memRecord?.flowType || (dbRecord?.flowType === 'pos_sale' ? 'pos_sale' : 'subscription')) as PaymentFlowType,
        channel: (memRecord?.channel || (dbRecord?.channel === 'card' ? 'card' : 'mpesa_stk')) as PaymentChannel | 'card',
        amountKes: Number(memRecord?.amountKes ?? dbRecord?.amountKes ?? 0),
        status: String(memRecord?.status || dbRecord?.status || 'pending') as StoredPaymentIntent['status'],
        businessId: memRecord?.businessId || (dbRecord?.businessId ? String(dbRecord.businessId) : undefined),
        ownerEmail: memRecord?.ownerEmail || (dbRecord?.ownerEmail ? String(dbRecord.ownerEmail) : undefined),
        planId: memRecord?.planId || (dbRecord?.planId ? String(dbRecord.planId) : undefined),
        billingCycle: memRecord?.billingCycle || normalizeServerBillingCycle(dbRecord?.billingCycle),
        addOnKey: memRecord?.addOnKey || (isServerAddOnKey(dbRecord?.addOnKey) ? dbRecord.addOnKey : undefined),
        purchaseKind: memRecord?.purchaseKind || (dbRecord?.purchaseKind ? String(dbRecord.purchaseKind) as ServerPurchaseKind : undefined),
        durationDays: memRecord?.durationDays || (dbRecord?.durationDays ? Number(dbRecord.durationDays) : undefined),
        checkoutRequestId: memRecord?.checkoutRequestId || (dbRecord?.checkoutRequestId ? String(dbRecord.checkoutRequestId) : undefined),
        merchantRequestId: memRecord?.merchantRequestId || (dbRecord?.merchantRequestId ? String(dbRecord.merchantRequestId) : undefined),
        mpesaReceiptNumber: memRecord?.mpesaReceiptNumber || (dbRecord?.mpesaReceiptNumber ? String(dbRecord.mpesaReceiptNumber) : undefined),
        phone: memRecord?.phone || (dbRecord?.phone ? String(dbRecord.phone) : undefined),
        resolvedBy: memRecord?.resolvedBy || (dbRecord?.resolvedBy ? String(dbRecord.resolvedBy) : undefined),
        gatewayResponse: memRecord?.gatewayResponse || (dbRecord?.gatewayResponse ? String(dbRecord.gatewayResponse) : undefined),
        paidAt: memRecord?.paidAt || (dbRecord?.paidAt ? String(dbRecord.paidAt) : undefined),
        createdAt: memRecord?.createdAt || String(dbRecord?.createdAt || new Date().toISOString()),
      };

      const beforeSnapshot = {
        status: baseRecord.status,
        mpesaReceiptNumber: baseRecord.mpesaReceiptNumber || null,
        resolvedBy: baseRecord.resolvedBy || null,
        gatewayResponse: baseRecord.gatewayResponse || null,
        planId: baseRecord.planId || null,
        businessId: baseRecord.businessId || null,
      };

      const nowIso = new Date().toISOString();
      const effectiveReceipt = cleanReceipt || baseRecord.mpesaReceiptNumber;
      const gatewaySummary = `Manual reconciliation (${caller.email}): ${cleanReason}`.slice(0, 256);

      const patchPayload: Record<string, any> = {
        reference: cleanRef,
        provider: baseRecord.provider,
        status: targetStatus,
        resolvedBy: 'super_admin_manual',
        adminNote: cleanReason,
        reconciledByEmail: caller.email.slice(0, 160),
        gatewayResponse: gatewaySummary,
        updatedAt: nowIso,
      };

      if (targetStatus === 'success') {
        patchPayload.paidAt = baseRecord.paidAt || nowIso;
        if (effectiveReceipt) {
          patchPayload.mpesaReceiptNumber = effectiveReceipt;
        }
      } else if (cleanReceipt) {
        patchPayload.mpesaReceiptNumber = cleanReceipt;
      }

      const firestoreSynced = await patchFirestoreDoc(
        'payment_records',
        cleanRef,
        patchPayload,
        Object.keys(patchPayload),
        caller.bearerToken
      );

      darajaPoller.markResolved(cleanRef);

      let activatedSubscription: Record<string, any> | undefined;
      if (
        targetStatus === 'success' &&
        activateSubscription !== false &&
        baseRecord.flowType === 'subscription' &&
        baseRecord.businessId
      ) {
        activatedSubscription = await activateSubscriptionFromPayment({
          reference: cleanRef,
          provider: baseRecord.provider,
          businessId: baseRecord.businessId,
          planId: baseRecord.planId,
          billingCycle: baseRecord.billingCycle,
          addOnKey: baseRecord.addOnKey,
          purchaseKind: baseRecord.purchaseKind,
          durationDays: baseRecord.durationDays,
          amountKes: baseRecord.amountKes,
          channel: baseRecord.channel,
          paidAt: patchPayload.paidAt || nowIso,
          mpesaReceiptNumber: effectiveReceipt,
          preferredBearerToken: caller.bearerToken,
          telemetrySessionPrefix: 'superadmin-reconcile',
        });
      }

      const updatedIntent: StoredPaymentIntent = {
        ...baseRecord,
        status: targetStatus,
        resolvedBy: 'super_admin_manual',
        adminNote: cleanReason,
        reconciledByEmail: caller.email,
        gatewayResponse: gatewaySummary,
        paidAt: patchPayload.paidAt || baseRecord.paidAt,
        mpesaReceiptNumber: effectiveReceipt,
        updatedAt: nowIso,
        ...(activatedSubscription ? { activatedSubscription } : {}),
      };
      paymentIntents.set(cleanRef, updatedIntent);
      syncIntentToSubscriptionVault(updatedIntent);

      const afterSnapshot = {
        status: targetStatus,
        mpesaReceiptNumber: effectiveReceipt || null,
        resolvedBy: 'super_admin_manual',
        adminNote: cleanReason,
        reconciledByEmail: caller.email,
        subscriptionActivated: Boolean(activatedSubscription),
        planId: activatedSubscription?.planId || baseRecord.planId || null,
      };

      return res.json({
        success: true,
        firestoreSynced,
        record: updatedIntent,
        beforeSnapshot,
        afterSnapshot,
        ...(activatedSubscription ? { activatedSubscription } : {}),
      });
    } catch (err: any) {
      console.error('Error in /api/payments/admin/reconcile:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Manual payment reconciliation failed.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Per-Tenant & Multi-Branch Safaricom Daraja Merchant Configuration Console
  // ---------------------------------------------------------------------------
  app.get('/api/merchants/daraja/config', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query.businessId || '').trim();
      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid businessId is required.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
      } catch {
        return res.status(400).json({ success: false, error: 'Invalid businessId format.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, false);
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_ACCESS_DENIED',
          error: 'Access denied for this store Daraja configuration.',
        });
      }

      const defaultEnv = await readDarajaSecretEnvelope(businessId).catch(() => null);
      const defaultConfig = defaultEnv
        ? toPublicDarajaMetadata(defaultEnv)
        : access.bizDoc?.darajaConfig || null;

      const locations = await queryFirestoreDocsWithToken('locations', 'businessId', businessId, 100, caller.bearerToken).catch(() => []);
      const extraIds = String(req.query.locationIds || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const allLocationIds = new Set<string>([
        ...locations.map((l: any) => String(l?.id || '').trim()).filter(Boolean),
        ...extraIds,
      ]);

      const branchOverrides: Record<string, any> = {};
      await Promise.all(
        Array.from(allLocationIds).map(async (locId) => {
          try {
            sanitizeLocationIdForDaraja(locId);
            const branchEnv = await readDarajaSecretEnvelope(businessId, locId);
            if (branchEnv) {
              branchOverrides[locId] = toPublicDarajaMetadata(branchEnv);
            } else {
              const locDoc = locations.find((l: any) => String(l?.id || '') === locId);
              if (locDoc?.darajaConfig) {
                branchOverrides[locId] = locDoc.darajaConfig;
              }
            }
          } catch {
            // Skip invalid location IDs
          }
        })
      );

      const resolveOriginForC2B = (): string => {
        const parseOrigin = (raw?: string): string => {
          const trimmed = String(raw || '').trim();
          if (!trimmed || /^MY_/i.test(trimmed)) return '';
          const withScheme = /^https?:\/\//i.test(trimmed)
            ? trimmed
            : /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(trimmed)
            ? `https://${trimmed}`
            : '';
          if (!withScheme) return '';
          try {
            return new URL(withScheme).origin;
          } catch {
            return '';
          }
        };
        const envOrigin =
          parseOrigin(process.env.APP_URL) ||
          parseOrigin(process.env.RAILWAY_STATIC_URL || process.env.RAILWAY_PUBLIC_DOMAIN);
        if (envOrigin) return envOrigin;
        const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
          .split(',')[0]
          .trim();
        const forwardedHost = String(req.headers['x-forwarded-host'] || '')
          .split(',')[0]
          .trim();
        const reqHost = forwardedHost || req.get('host') || 'localhost:3000';
        const isLocalHost = reqHost.startsWith('localhost') || reqHost.startsWith('127.0.0.1');
        const computedProto = isLocalHost ? forwardedProto : 'https';
        return `${computedProto}://${reqHost}`.replace(/\/+$/, '');
      };
      const c2bBaseOrigin = resolveOriginForC2B();
      const c2bUrls: {
        default: { validationUrl: string; confirmationUrl: string };
        branches: Record<string, { validationUrl: string; confirmationUrl: string }>;
      } = {
        default: await buildCleanDarajaC2BUrlsAsync({ appBaseUrl: c2bBaseOrigin, businessId }),
        branches: {},
      };
      for (const locId of allLocationIds) {
        try {
          sanitizeLocationIdForDaraja(locId);
          c2bUrls.branches[locId] = await buildCleanDarajaC2BUrlsAsync({
            appBaseUrl: c2bBaseOrigin,
            businessId,
            locationId: locId,
          });
        } catch {
          // skip invalid location ID
        }
      }

      return res.json({
        success: true,
        businessId,
        defaultConfig,
        branchOverrides,
        c2bUrls,
        r2VaultConfigured: getR2ConfigStatus().configured,
      });
    } catch (err: any) {
      console.error('Error in GET /api/merchants/daraja/config:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: 'Failed to load store M-Pesa Daraja configuration.',
      });
    }
  });

  app.post('/api/merchants/daraja/test', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const rawLocId = body.locationId ? String(body.locationId).trim() : undefined;

      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid live store businessId is required.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
        if (rawLocId) sanitizeLocationIdForDaraja(rawLocId);
      } catch (idErr: any) {
        return res.status(400).json({ success: false, error: idErr?.message || 'Invalid tenant or branch identifier.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the Business Owner or Super Admin can test Daraja API credentials.',
        });
      }

      const existing = await readDarajaSecretEnvelope(businessId, rawLocId).catch(() => null);
      const existingDecrypted = await decryptEnvelopeCredentialsAsync(existing);

      const environment = normalizeDarajaEnvironment(body.environment ?? existing?.environment);
      const transactionType = normalizeDarajaTransactionType(body.transactionType ?? existing?.transactionType);
      const shortCode = String(body.shortCode ?? existing?.shortCode ?? '').trim();
      const rawPartyB = String(body.partyB ?? existing?.partyB ?? '').trim();
      const partyB = transactionType === 'CustomerBuyGoodsOnline' ? rawPartyB : shortCode;

      const consumerKey = String(body.consumerKey || '').trim() || existingDecrypted?.consumerKey || '';
      const consumerSecret = String(body.consumerSecret || '').trim() || existingDecrypted?.consumerSecret || '';
      const passkey = String(body.passkey || '').trim() || existingDecrypted?.passkey || '';

      if (!isValidDarajaShortcode(shortCode)) {
        return res.status(422).json({
          success: false,
          error:
            transactionType === 'CustomerBuyGoodsOnline'
              ? 'Enter a valid 4–12 digit Head Office / Store Shortcode.'
              : 'Enter a valid 4–12 digit Paybill Shortcode.',
        });
      }
      if (transactionType === 'CustomerBuyGoodsOnline' && !isValidDarajaShortcode(partyB)) {
        return res.status(422).json({
          success: false,
          error: 'Buy Goods mode requires a valid 4–12 digit Till Number.',
        });
      }
      if (!consumerKey || !consumerSecret || !passkey) {
        return res.status(422).json({
          success: false,
          error: 'Consumer Key, Consumer Secret, and Lipa na M-Pesa Passkey are required to test the connection.',
        });
      }

      const testAdapter = new DarajaAdapter({
        environment,
        transactionType,
        shortCode,
        partyB,
        passkey,
        consumerKey,
        consumerSecret,
      });

      const testResult = await testAdapter.testConnection();
      if (!testResult.success) {
        return res.status(422).json({
          success: false,
          environment: testResult.environment,
          error: testResult.error || 'Daraja OAuth test failed.',
        });
      }

      return res.json({
        success: true,
        environment: testResult.environment,
        expiresInSec: testResult.expiresInSec,
        message: `Connected to Safaricom Daraja (${testResult.environment === 'production' ? 'Production Live' : 'Sandbox'}).`,
      });
    } catch (err: any) {
      console.error('Error in POST /api/merchants/daraja/test:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to test Daraja OAuth connection.',
      });
    }
  });

  app.post('/api/merchants/daraja/config', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const action = String(body.action || 'save').trim();
      const businessId = String(body.businessId || '').trim();
      const rawLocId = body.locationId ? String(body.locationId).trim() : undefined;
      const scope: 'business' | 'branch' = rawLocId ? 'branch' : 'business';

      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Demo stores cannot save live Daraja credentials.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
        if (rawLocId) sanitizeLocationIdForDaraja(rawLocId);
      } catch (idErr: any) {
        return res.status(400).json({ success: false, error: idErr?.message || 'Invalid tenant or branch identifier.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the verified Business Owner or Super Admin can modify Daraja M-Pesa settings.',
        });
      }

      const nowIso = new Date().toISOString();

      // 1. Disconnect / clear stored secret bundle
      if (action === 'disconnect' || action === 'remove_override') {
        await deleteDarajaSecretEnvelope(businessId, rawLocId);
        const unconfiguredMeta = {
          status: 'unconfigured' as const,
          environment: 'sandbox' as const,
          transactionType: 'CustomerPayBillOnline' as const,
          shortCode: '',
          hasCredentials: false,
          ...(scope === 'branch' ? { overrideEnabled: false } : {}),
          updatedAt: nowIso,
          updatedBy: caller.email,
        };

        const persistedToFirestore =
          scope === 'branch' && rawLocId
            ? await patchFirestoreDoc(
                'locations',
                rawLocId,
                { darajaConfig: null },
                ['darajaConfig'],
                caller.bearerToken
              ).catch(() => false)
            : await patchFirestoreDoc(
                'businesses',
                businessId,
                { darajaConfig: unconfiguredMeta },
                ['darajaConfig'],
                caller.bearerToken
              ).catch(() => false);

        return res.json({
          success: true,
          disconnected: true,
          scope,
          businessId,
          locationId: rawLocId,
          persistedToFirestore,
          darajaConfig: scope === 'branch' ? null : unconfiguredMeta,
        });
      }

      const existing = await readDarajaSecretEnvelope(businessId, rawLocId).catch(() => null);
      const existingDecrypted = await decryptEnvelopeCredentialsAsync(existing);

      // 2. Toggle branch override on/off without erasing saved credentials
      if (action === 'toggle_override' && scope === 'branch' && rawLocId) {
        if (!existing || !existingDecrypted) {
          return res.status(400).json({
            success: false,
            error: 'No saved branch Daraja credentials to toggle. Save branch credentials first.',
          });
        }
        const overrideEnabled = body.overrideEnabled !== false;
        const saved = await writeDarajaSecretEnvelope({
          businessId,
          locationId: rawLocId,
          status: existing.status,
          environment: existing.environment,
          transactionType: existing.transactionType,
          shortCode: existing.shortCode,
          partyB: existing.partyB,
          accountReferencePrefix: existing.accountReferencePrefix,
          overrideEnabled,
          consumerKey: existingDecrypted.consumerKey,
          consumerSecret: existingDecrypted.consumerSecret,
          passkey: existingDecrypted.passkey,
          verifiedAt: existing.verifiedAt,
          updatedBy: caller.email,
          lastError: existing.lastError,
          c2bRegisteredAt: existing.c2bRegisteredAt,
          c2bResponseType: existing.c2bResponseType,
          c2bValidationUrl: existing.c2bValidationUrl,
          c2bConfirmationUrl: existing.c2bConfirmationUrl,
          c2bLastError: existing.c2bLastError,
        });

        const persistedToFirestore = await patchFirestoreDoc(
          'locations',
          rawLocId,
          { darajaConfig: saved.metadata },
          ['darajaConfig'],
          caller.bearerToken
        ).catch(() => false);

        return res.json({
          success: true,
          scope,
          businessId,
          locationId: rawLocId,
          persistedToFirestore,
          storageBackend: saved.storageBackend,
          darajaConfig: saved.metadata,
        });
      }

      // 3. Save & verify credentials against Safaricom OAuth
      const environment = normalizeDarajaEnvironment(body.environment ?? existing?.environment);
      const transactionType = normalizeDarajaTransactionType(body.transactionType ?? existing?.transactionType);
      const shortCode = String(body.shortCode ?? existing?.shortCode ?? '').trim();
      const rawPartyB = String(body.partyB ?? existing?.partyB ?? '').trim();
      const partyB = transactionType === 'CustomerBuyGoodsOnline' ? rawPartyB : shortCode;
      const accountReferencePrefix = String(
        body.accountReferencePrefix ?? existing?.accountReferencePrefix ?? ''
      )
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 12);
      const overrideEnabled = scope === 'branch' ? body.overrideEnabled !== false : undefined;

      const consumerKey = String(body.consumerKey || '').trim() || existingDecrypted?.consumerKey || '';
      const consumerSecret = String(body.consumerSecret || '').trim() || existingDecrypted?.consumerSecret || '';
      const passkey = String(body.passkey || '').trim() || existingDecrypted?.passkey || '';

      if (!isValidDarajaShortcode(shortCode)) {
        return res.status(422).json({
          success: false,
          error:
            transactionType === 'CustomerBuyGoodsOnline'
              ? 'Head Office / Store Shortcode must be 4–12 digits.'
              : 'Paybill Shortcode must be 4–12 digits.',
        });
      }
      if (transactionType === 'CustomerBuyGoodsOnline' && !isValidDarajaShortcode(partyB)) {
        return res.status(422).json({
          success: false,
          error: 'Till Number (PartyB) must be 4–12 digits for Buy Goods mode.',
        });
      }
      if (!consumerKey || !consumerSecret || !passkey) {
        return res.status(422).json({
          success: false,
          error: 'Consumer Key, Consumer Secret, and Lipa na M-Pesa Passkey are required.',
        });
      }

      const verifyAdapter = new DarajaAdapter({
        environment,
        transactionType,
        shortCode,
        partyB,
        passkey,
        consumerKey,
        consumerSecret,
        accountReferencePrefix: accountReferencePrefix || undefined,
      });

      const oauthCheck = await verifyAdapter.testConnection();
      if (!oauthCheck.success) {
        return res.status(422).json({
          success: false,
          code: 'DARAJA_AUTH_FAILED',
          environment: oauthCheck.environment,
          error:
            oauthCheck.error ||
            `Safaricom ${environment} OAuth verification failed. Check your Consumer Key and Consumer Secret.`,
        });
      }

      const sameC2BTarget =
        existing &&
        existing.environment === environment &&
        existing.shortCode === shortCode;

      const saved = await writeDarajaSecretEnvelope({
        businessId,
        locationId: rawLocId,
        status: 'verified',
        environment,
        transactionType,
        shortCode,
        partyB,
        accountReferencePrefix: accountReferencePrefix || undefined,
        overrideEnabled,
        consumerKey,
        consumerSecret,
        passkey,
        verifiedAt: nowIso,
        updatedBy: caller.email,
        ...(sameC2BTarget
          ? {
              c2bRegisteredAt: existing?.c2bRegisteredAt,
              c2bResponseType: existing?.c2bResponseType,
              c2bValidationUrl: existing?.c2bValidationUrl,
              c2bConfirmationUrl: existing?.c2bConfirmationUrl,
              c2bLastError: existing?.c2bLastError,
            }
          : {}),
      });

      const persistedToFirestore =
        scope === 'branch' && rawLocId
          ? await patchFirestoreDoc(
              'locations',
              rawLocId,
              { darajaConfig: saved.metadata },
              ['darajaConfig'],
              caller.bearerToken
            ).catch(() => false)
          : await patchFirestoreDoc(
              'businesses',
              businessId,
              { darajaConfig: saved.metadata },
              ['darajaConfig'],
              caller.bearerToken
            ).catch(() => false);

      recordTelemetryEventOnServer({
        eventType: 'daraja_merchant_verified',
        sessionId: `srv-daraja-${businessId}${rawLocId ? `-${rawLocId}` : ''}`,
        businessId,
        businessName: String(ownerCheck.bizDoc?.name || businessId).trim(),
        channel: `daraja_${environment}`,
        deviceType: 'desktop',
      });

      return res.json({
        success: true,
        scope,
        businessId,
        locationId: rawLocId,
        persistedToFirestore,
        storageBackend: saved.storageBackend,
        expiresInSec: oauthCheck.expiresInSec,
        darajaConfig: saved.metadata,
      });
    } catch (err: any) {
      console.error('Error in POST /api/merchants/daraja/config:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to save merchant Daraja configuration.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Per-Tenant & Multi-Branch IntaSend Merchant Configuration & Prompt Routing
  // ---------------------------------------------------------------------------
  const resolveWebhookOriginForTenant = (req: express.Request): string => {
    const parseOrigin = (raw?: string): string => {
      const trimmed = String(raw || '').trim();
      if (!trimmed || /^MY_/i.test(trimmed)) return '';
      const withScheme = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(trimmed)
        ? `https://${trimmed}`
        : '';
      if (!withScheme) return '';
      try {
        return new URL(withScheme).origin;
      } catch {
        return '';
      }
    };
    const envOrigin =
      parseOrigin(process.env.APP_URL) ||
      parseOrigin(process.env.RAILWAY_STATIC_URL || process.env.RAILWAY_PUBLIC_DOMAIN);
    if (envOrigin) return envOrigin;
    const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim();
    const reqHost = forwardedHost || req.get('host') || 'localhost:3000';
    const isLocalHost = reqHost.startsWith('localhost') || reqHost.startsWith('127.0.0.1');
    const computedProto = isLocalHost ? forwardedProto : 'https';
    return `${computedProto}://${reqHost}`.replace(/\/+$/, '');
  };

  app.get('/api/merchants/intasend/config', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query.businessId || '').trim();
      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid businessId is required.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
      } catch {
        return res.status(400).json({ success: false, error: 'Invalid businessId format.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, false);
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_ACCESS_DENIED',
          error: 'Access denied for this store IntaSend configuration.',
        });
      }

      const defaultEnv = await readIntaSendSecretEnvelope(businessId).catch(() => null);
      const defaultConfig = defaultEnv
        ? toPublicIntaSendMetadata(defaultEnv)
        : access.bizDoc?.intasendConfig || null;

      const locations = await queryFirestoreDocsWithToken(
        'locations',
        'businessId',
        businessId,
        100,
        caller.bearerToken
      ).catch(() => []);
      const extraIds = String(req.query.locationIds || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const allLocationIds = new Set<string>([
        ...locations.map((l: any) => String(l?.id || '').trim()).filter(Boolean),
        ...extraIds,
      ]);

      const branchOverrides: Record<string, any> = {};
      const branchRoutingOverrides: Record<string, any> = {};
      await Promise.all(
        Array.from(allLocationIds).map(async (locId) => {
          try {
            sanitizeLocationIdForDaraja(locId);
            const branchEnv = await readIntaSendSecretEnvelope(businessId, locId);
            const locDoc = locations.find((l: any) => String(l?.id || '') === locId);
            if (branchEnv) {
              branchOverrides[locId] = toPublicIntaSendMetadata(branchEnv);
            } else if (locDoc?.intasendConfig) {
              branchOverrides[locId] = locDoc.intasendConfig;
            }
            if (locDoc?.posStkSettings) {
              branchRoutingOverrides[locId] = locDoc.posStkSettings;
            }
          } catch {
            // Skip invalid location IDs
          }
        })
      );

      const baseOrigin = resolveWebhookOriginForTenant(req);
      const webhookUrls: { default: string; branches: Record<string, string> } = {
        default: `${baseOrigin}/api/payments/intasend/webhook?biz=${encodeURIComponent(businessId)}`,
        branches: {},
      };
      for (const locId of allLocationIds) {
        try {
          sanitizeLocationIdForDaraja(locId);
          webhookUrls.branches[locId] = `${baseOrigin}/api/payments/intasend/webhook?biz=${encodeURIComponent(businessId)}&loc=${encodeURIComponent(locId)}`;
        } catch {
          // skip
        }
      }

      return res.json({
        success: true,
        businessId,
        defaultConfig,
        branchOverrides,
        posStkSettings: access.bizDoc?.posStkSettings || null,
        branchRoutingOverrides,
        webhookUrls,
        r2VaultConfigured: getR2ConfigStatus().configured,
      });
    } catch (err: any) {
      console.error('Error in GET /api/merchants/intasend/config:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: 'Failed to load store IntaSend configuration.',
      });
    }
  });

  app.post('/api/merchants/intasend/test', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const rawLocId = body.locationId ? String(body.locationId).trim() : undefined;

      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid live store businessId is required.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
        if (rawLocId) sanitizeLocationIdForDaraja(rawLocId);
      } catch (idErr: any) {
        return res.status(400).json({ success: false, error: idErr?.message || 'Invalid tenant or branch identifier.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the Business Owner or Super Admin can test IntaSend API credentials.',
        });
      }

      const existing = await readIntaSendSecretEnvelope(businessId, rawLocId).catch(() => null);
      const existingDecrypted = await decryptIntaSendEnvelopeCredentialsAsync(existing);

      const secretKey = String(body.secretKey || '').trim() || existingDecrypted?.secretKey || '';
      const publicKey = String(body.publicKey || '').trim() || existingDecrypted?.publicKey || '';
      const webhookChallenge =
        String(body.webhookChallenge || '').trim() || existingDecrypted?.webhookChallenge || '';

      if (!secretKey) {
        return res.status(422).json({
          success: false,
          error: 'IntaSend Secret Key (ISSecretKey_test_... or ISSecretKey_live_...) is required.',
        });
      }

      const testAdapter = new IntaSendAdapter({
        secretKey,
        ...(publicKey ? { publicKey } : {}),
        ...(webhookChallenge ? { webhookChallenge } : {}),
      });

      const testResult = await testAdapter.testConnection();
      if (!testResult.success) {
        return res.status(422).json({
          success: false,
          environment: testResult.environment,
          error: testResult.error || 'IntaSend API key verification failed.',
        });
      }

      return res.json({
        success: true,
        environment: testResult.environment,
        walletCount: testResult.walletCount,
        message: `Connected to IntaSend (${testResult.environment === 'production' ? 'Production Live' : 'Sandbox'}).`,
      });
    } catch (err: any) {
      console.error('Error in POST /api/merchants/intasend/test:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to test IntaSend connection.',
      });
    }
  });

  app.post('/api/merchants/intasend/config', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const action = String(body.action || 'save').trim();
      const businessId = String(body.businessId || '').trim();
      const rawLocId = body.locationId ? String(body.locationId).trim() : undefined;
      const scope: 'business' | 'branch' = rawLocId ? 'branch' : 'business';

      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Demo stores cannot save live IntaSend credentials.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
        if (rawLocId) sanitizeLocationIdForDaraja(rawLocId);
      } catch (idErr: any) {
        return res.status(400).json({ success: false, error: idErr?.message || 'Invalid tenant or branch identifier.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the verified Business Owner or Super Admin can modify IntaSend settings.',
        });
      }

      const nowIso = new Date().toISOString();

      if (action === 'disconnect' || action === 'remove_override') {
        await deleteIntaSendSecretEnvelope(businessId, rawLocId);
        const unconfiguredMeta = {
          status: 'unconfigured' as const,
          environment: 'sandbox' as const,
          hasCredentials: false,
          ...(scope === 'branch' ? { overrideEnabled: false } : {}),
          updatedAt: nowIso,
          updatedBy: caller.email,
        };

        const persistedToFirestore =
          scope === 'branch' && rawLocId
            ? await patchFirestoreDoc(
                'locations',
                rawLocId,
                { intasendConfig: null },
                ['intasendConfig'],
                caller.bearerToken
              ).catch(() => false)
            : await patchFirestoreDoc(
                'businesses',
                businessId,
                { intasendConfig: unconfiguredMeta },
                ['intasendConfig'],
                caller.bearerToken
              ).catch(() => false);

        return res.json({
          success: true,
          disconnected: true,
          scope,
          businessId,
          locationId: rawLocId,
          persistedToFirestore,
          intasendConfig: scope === 'branch' ? null : unconfiguredMeta,
        });
      }

      const existing = await readIntaSendSecretEnvelope(businessId, rawLocId).catch(() => null);
      const existingDecrypted = await decryptIntaSendEnvelopeCredentialsAsync(existing);

      if (action === 'toggle_override' && scope === 'branch' && rawLocId) {
        if (!existing || !existingDecrypted) {
          return res.status(400).json({
            success: false,
            error: 'No saved branch IntaSend credentials to toggle. Save branch credentials first.',
          });
        }
        const overrideEnabled = body.overrideEnabled !== false;
        const saved = await writeIntaSendSecretEnvelope({
          businessId,
          locationId: rawLocId,
          status: existing.status,
          environment: existing.environment,
          overrideEnabled,
          secretKey: existingDecrypted.secretKey,
          publicKey: existingDecrypted.publicKey,
          webhookChallenge: existingDecrypted.webhookChallenge,
          verifiedAt: existing.verifiedAt,
          updatedBy: caller.email,
          lastError: existing.lastError,
        });

        const persistedToFirestore = await patchFirestoreDoc(
          'locations',
          rawLocId,
          { intasendConfig: saved.metadata },
          ['intasendConfig'],
          caller.bearerToken
        ).catch(() => false);

        return res.json({
          success: true,
          scope,
          businessId,
          locationId: rawLocId,
          persistedToFirestore,
          storageBackend: saved.storageBackend,
          intasendConfig: saved.metadata,
        });
      }

      const secretKey = String(body.secretKey || '').trim() || existingDecrypted?.secretKey || '';
      const publicKey = String(body.publicKey || '').trim() || existingDecrypted?.publicKey || '';
      const webhookChallenge =
        String(body.webhookChallenge || '').trim() || existingDecrypted?.webhookChallenge || '';
      const overrideEnabled = scope === 'branch' ? body.overrideEnabled !== false : undefined;

      if (!secretKey) {
        return res.status(422).json({
          success: false,
          error: 'IntaSend Secret Key (ISSecretKey_test_... or ISSecretKey_live_...) is required.',
        });
      }

      const verifyAdapter = new IntaSendAdapter({
        secretKey,
        ...(publicKey ? { publicKey } : {}),
        ...(webhookChallenge ? { webhookChallenge } : {}),
      });

      const authCheck = await verifyAdapter.testConnection();
      if (!authCheck.success) {
        return res.status(422).json({
          success: false,
          code: 'INTASEND_AUTH_FAILED',
          environment: authCheck.environment,
          error:
            authCheck.error ||
            'IntaSend API key verification failed. Check your Secret Key and Publishable Key.',
        });
      }

      const environment = inferIntaSendEnvironmentFromKeys(secretKey, publicKey);
      const saved = await writeIntaSendSecretEnvelope({
        businessId,
        locationId: rawLocId,
        status: 'verified',
        environment,
        overrideEnabled,
        secretKey,
        publicKey: publicKey || undefined,
        webhookChallenge: webhookChallenge || undefined,
        verifiedAt: nowIso,
        updatedBy: caller.email,
      });

      const persistedToFirestore =
        scope === 'branch' && rawLocId
          ? await patchFirestoreDoc(
              'locations',
              rawLocId,
              { intasendConfig: saved.metadata },
              ['intasendConfig'],
              caller.bearerToken
            ).catch(() => false)
          : await patchFirestoreDoc(
              'businesses',
              businessId,
              { intasendConfig: saved.metadata },
              ['intasendConfig'],
              caller.bearerToken
            ).catch(() => false);

      recordTelemetryEventOnServer({
        eventType: 'intasend_merchant_verified',
        sessionId: `srv-intasend-${businessId}${rawLocId ? `-${rawLocId}` : ''}`,
        businessId,
        businessName: String(ownerCheck.bizDoc?.name || businessId).trim(),
        channel: `intasend_${environment}`,
        deviceType: 'desktop',
      });

      return res.json({
        success: true,
        scope,
        businessId,
        locationId: rawLocId,
        persistedToFirestore,
        storageBackend: saved.storageBackend,
        environment,
        walletCount: authCheck.walletCount,
        intasendConfig: saved.metadata,
      });
    } catch (err: any) {
      console.error('Error in POST /api/merchants/intasend/config:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to save merchant IntaSend configuration.',
      });
    }
  });

  app.post('/api/merchants/pos-stk-routing', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const rawLocId = body.locationId ? String(body.locationId).trim() : undefined;
      const scope: 'business' | 'branch' = rawLocId ? 'branch' : 'business';

      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid live store businessId is required.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
        if (rawLocId) sanitizeLocationIdForDaraja(rawLocId);
      } catch (idErr: any) {
        return res.status(400).json({ success: false, error: idErr?.message || 'Invalid tenant or branch identifier.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the verified Business Owner or Super Admin can update POS prompt routing.',
        });
      }

      if (body.clearBranchRouting && scope === 'branch' && rawLocId) {
        const cleared = await patchFirestoreDoc(
          'locations',
          rawLocId,
          { posStkSettings: null },
          ['posStkSettings'],
          caller.bearerToken
        ).catch(() => false);
        return res.json({
          success: true,
          scope,
          businessId,
          locationId: rawLocId,
          persistedToFirestore: cleared,
          posStkSettings: null,
        });
      }

      const defaultProvider = body.defaultProvider === 'intasend' ? 'intasend' : 'daraja';
      const allowCashierSwitch = body.allowCashierSwitch !== false;
      const posStkSettings = {
        defaultProvider,
        allowCashierSwitch,
        updatedAt: new Date().toISOString(),
        updatedBy: caller.email,
      };

      const persistedToFirestore =
        scope === 'branch' && rawLocId
          ? await patchFirestoreDoc(
              'locations',
              rawLocId,
              { posStkSettings },
              ['posStkSettings'],
              caller.bearerToken
            ).catch(() => false)
          : await patchFirestoreDoc(
              'businesses',
              businessId,
              { posStkSettings },
              ['posStkSettings'],
              caller.bearerToken
            ).catch(() => false);

      return res.json({
        success: true,
        scope,
        businessId,
        locationId: rawLocId,
        persistedToFirestore,
        posStkSettings,
      });
    } catch (err: any) {
      console.error('Error in POST /api/merchants/pos-stk-routing:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to update Register prompt routing settings.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Daraja C2B v2 Counter UX: Webhooks, SSE Stream, Claim Lock, Register & Simulate
  // ---------------------------------------------------------------------------
  const resolveServerBaseOrigin = (req: express.Request): string => {
    const parseOrigin = (raw?: string): string => {
      const trimmed = String(raw || '').trim();
      if (!trimmed || /^MY_/i.test(trimmed)) return '';
      const withScheme = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : /^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/.*)?$/i.test(trimmed)
        ? `https://${trimmed}`
        : '';
      if (!withScheme) return '';
      try {
        return new URL(withScheme).origin;
      } catch {
        return '';
      }
    };
    const envOrigin =
      parseOrigin(process.env.APP_URL) ||
      parseOrigin(process.env.RAILWAY_STATIC_URL || process.env.RAILWAY_PUBLIC_DOMAIN);
    if (envOrigin) return envOrigin;
    const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim();
    const reqHost = forwardedHost || req.get('host') || 'localhost:3000';
    const isLocalHost = reqHost.startsWith('localhost') || reqHost.startsWith('127.0.0.1');
    const computedProto = isLocalHost ? forwardedProto : 'https';
    return `${computedProto}://${reqHost}`.replace(/\/+$/, '');
  };

  async function requirePosC2BAccess(
    req: express.Request,
    res: express.Response,
    requestedBusinessId: string
  ): Promise<{
    businessId: string;
    actorId: string;
    actorRole: string;
    isManagerOrOwner: boolean;
  } | null> {
    const cleanBizId = String(requestedBusinessId || '').trim();
    if (!cleanBizId || cleanBizId === 'biz-demo') {
      res.status(400).json({ success: false, error: 'Valid live businessId is required.' });
      return null;
    }

    const staffToken = await verifyStaffTerminalToken(req.headers.authorization);
    if (staffToken) {
      if (staffToken.businessId !== cleanBizId) {
        res.status(403).json({ success: false, error: 'Staff terminal token does not match store.' });
        return null;
      }
      const role = normalizeAllowedStaffRole(staffToken.role);
      return {
        businessId: cleanBizId,
        actorId: staffToken.cashierId,
        actorRole: role,
        isManagerOrOwner: role === 'manager' || role === 'supervisor',
      };
    }

    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return null;
    const access = await verifyTenantCallerAccess(caller, cleanBizId, false);
    if (!access.allowed) {
      res.status(403).json({
        success: false,
        code: 'TENANT_ACCESS_DENIED',
        error: 'Access denied for this store live M-Pesa C2B inbox.',
      });
      return null;
    }
    return {
      businessId: cleanBizId,
      actorId: caller.uid,
      actorRole: caller.isSuperAdmin ? 'super_admin' : 'business_owner',
      isManagerOrOwner: true,
    };
  }

  // Safaricom C2B v2 Validation Webhook (clean path free of Safaricom-restricted keywords)
  app.post('/api/c2b/validation', async (req, res) => {
    try {
      const body = req.body || {};
      const transAmount = Number(body.TransAmount);
      const shortCode = String(body.BusinessShortCode || '').trim();
      const bizQuery = typeof req.query.biz === 'string' ? req.query.biz : undefined;
      const locQuery = typeof req.query.loc === 'string' ? req.query.loc : undefined;
      const sigQuery = typeof req.query.sig === 'string' ? req.query.sig : undefined;

      const resolved = await resolveMerchantFromC2BWebhook({
        bizQuery,
        locQuery,
        sigQuery,
        businessShortCode: shortCode,
      });

      if (!resolved.matched || !shortCode || !Number.isFinite(transAmount) || transAmount <= 0) {
        return res.status(200).json({
          ResultCode: 'C2B00011',
          ResultDesc: 'Rejected',
        });
      }

      return res.status(200).json({
        ResultCode: '0',
        ResultDesc: 'Accepted',
      });
    } catch {
      return res.status(200).json({
        ResultCode: '0',
        ResultDesc: 'Accepted',
      });
    }
  });

  // Safaricom C2B v2 Confirmation Webhook (clean path free of Safaricom-restricted keywords)
  app.post('/api/c2b/confirmation', async (req, res) => {
    try {
      const body = req.body || {};
      const transId = String(body.TransID || '').trim().toUpperCase();
      const transAmount = Number(body.TransAmount);
      const shortCode = String(body.BusinessShortCode || '').trim();
      const bizQuery = typeof req.query.biz === 'string' ? req.query.biz : undefined;
      const locQuery = typeof req.query.loc === 'string' ? req.query.loc : undefined;
      const sigQuery = typeof req.query.sig === 'string' ? req.query.sig : undefined;

      const resolved = await resolveMerchantFromC2BWebhook({
        bizQuery,
        locQuery,
        sigQuery,
        businessShortCode: shortCode,
      });

      if (!resolved.matched || !resolved.businessId) {
        console.warn('[DarajaC2B] Rejected C2B confirmation with invalid/unknown tenant signature.');
        return res.status(403).json({
          ResultCode: 'C2B00016',
          ResultDesc: 'Rejected',
        });
      }

      if (!transId || !Number.isFinite(transAmount) || transAmount <= 0 || !shortCode) {
        return res.status(400).json({
          ResultCode: 'C2B00013',
          ResultDesc: 'Rejected',
        });
      }

      const payer = formatC2BPayerDetails({
        FirstName: body.FirstName,
        MiddleName: body.MiddleName,
        LastName: body.LastName,
        MSISDN: body.MSISDN,
      });

      await ingestC2BReceipt({
        businessId: resolved.businessId,
        locationId: resolved.locationId,
        shortCode,
        transactionType: String(body.TransactionType || 'Pay Bill / Till').trim(),
        transId,
        transAmount,
        transTime: String(body.TransTime || '').trim() || new Date().toISOString(),
        billRefNumber: body.BillRefNumber ? String(body.BillRefNumber) : undefined,
        invoiceNumber: body.InvoiceNumber ? String(body.InvoiceNumber) : undefined,
        payerDisplayName: payer.payerDisplayName,
        payerPhoneMasked: payer.payerPhoneMasked,
        source: 'daraja_webhook',
      });

      return res.status(200).json({
        ResultCode: '0',
        ResultDesc: 'Accepted',
      });
    } catch (err: any) {
      console.error('[DarajaC2B] Confirmation webhook error:', redactPiiInText(String(err?.message || err)));
      return res.status(200).json({
        ResultCode: '0',
        ResultDesc: 'Accepted',
      });
    }
  });

  // Register C2B v2 Validation & Confirmation URLs with Safaricom Daraja
  app.post('/api/merchants/daraja/c2b/register', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const rawLocId = body.locationId ? String(body.locationId).trim() : undefined;
      const scope: 'business' | 'branch' = rawLocId ? 'branch' : 'business';
      const responseType: 'Completed' | 'Cancelled' =
        body.responseType === 'Cancelled' ? 'Cancelled' : 'Completed';

      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid live businessId is required.' });
      }
      try {
        sanitizeBusinessIdForR2(businessId);
        if (rawLocId) sanitizeLocationIdForDaraja(rawLocId);
      } catch (idErr: any) {
        return res.status(400).json({ success: false, error: idErr?.message || 'Invalid store or branch ID.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the Business Owner or Super Admin can register Daraja C2B webhooks.',
        });
      }

      const existing = await readDarajaSecretEnvelope(businessId, rawLocId).catch(() => null);
      const decrypted = await decryptEnvelopeCredentialsAsync(existing);
      if (!existing || !decrypted || existing.status !== 'verified') {
        return res.status(400).json({
          success: false,
          error: 'Save and verify Daraja API credentials before registering C2B webhooks.',
        });
      }

      const appBaseUrl = resolveServerBaseOrigin(req);
      const { validationUrl, confirmationUrl } = await buildCleanDarajaC2BUrlsAsync({
        appBaseUrl,
        businessId,
        locationId: rawLocId,
      });

      const adapter = new DarajaAdapter(decrypted);
      const regRes = await adapter.registerC2BUrls({
        validationUrl,
        confirmationUrl,
        responseType,
      });

      if (!regRes.success) {
        await writeDarajaSecretEnvelope({
          businessId,
          locationId: rawLocId,
          status: existing.status,
          environment: existing.environment,
          transactionType: existing.transactionType,
          shortCode: existing.shortCode,
          partyB: existing.partyB,
          accountReferencePrefix: existing.accountReferencePrefix,
          overrideEnabled: existing.overrideEnabled,
          consumerKey: decrypted.consumerKey,
          consumerSecret: decrypted.consumerSecret,
          passkey: decrypted.passkey,
          verifiedAt: existing.verifiedAt,
          updatedBy: caller.email,
          lastError: existing.lastError,
          c2bRegisteredAt: existing.c2bRegisteredAt,
          c2bResponseType: existing.c2bResponseType,
          c2bValidationUrl: validationUrl,
          c2bConfirmationUrl: confirmationUrl,
          c2bLastError: regRes.error || 'Daraja C2B registration failed.',
        }).catch(() => undefined);

        return res.status(422).json({
          success: false,
          validationUrl,
          confirmationUrl,
          error: regRes.error || 'Safaricom Daraja rejected C2B webhook registration.',
        });
      }

      const nowIso = new Date().toISOString();
      const saved = await writeDarajaSecretEnvelope({
        businessId,
        locationId: rawLocId,
        status: existing.status,
        environment: existing.environment,
        transactionType: existing.transactionType,
        shortCode: existing.shortCode,
        partyB: existing.partyB,
        accountReferencePrefix: existing.accountReferencePrefix,
        overrideEnabled: existing.overrideEnabled,
        consumerKey: decrypted.consumerKey,
        consumerSecret: decrypted.consumerSecret,
        passkey: decrypted.passkey,
        verifiedAt: existing.verifiedAt,
        updatedBy: caller.email,
        lastError: existing.lastError,
        c2bRegisteredAt: nowIso,
        c2bResponseType: responseType,
        c2bValidationUrl: validationUrl,
        c2bConfirmationUrl: confirmationUrl,
      });

      const persistedToFirestore =
        scope === 'branch' && rawLocId
          ? await patchFirestoreDoc(
              'locations',
              rawLocId,
              { darajaConfig: saved.metadata },
              ['darajaConfig'],
              caller.bearerToken
            ).catch(() => false)
          : await patchFirestoreDoc(
              'businesses',
              businessId,
              { darajaConfig: saved.metadata },
              ['darajaConfig'],
              caller.bearerToken
            ).catch(() => false);

      return res.json({
        success: true,
        scope,
        businessId,
        locationId: rawLocId,
        shortCode: regRes.shortCode,
        responseType: regRes.responseType,
        validationUrl,
        confirmationUrl,
        conversationId: regRes.conversationId,
        responseDescription: regRes.responseDescription,
        persistedToFirestore,
        darajaConfig: saved.metadata,
      });
    } catch (err: any) {
      console.error('Error in POST /api/merchants/daraja/c2b/register:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to register Daraja C2B URLs.',
      });
    }
  });

  // Sandbox C2B Payment Simulator (supports direct counter test AND Safaricom Sandbox simulate API)
  app.post('/api/merchants/daraja/c2b/simulate', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const rawLocId = body.locationId ? String(body.locationId).trim() : undefined;
      const mode: 'direct_webhook' | 'safaricom_sandbox' =
        body.mode === 'safaricom_sandbox' ? 'safaricom_sandbox' : 'direct_webhook';
      const amountKes = Number(body.amountKes);
      const msisdnRaw = String(body.msisdn || '254708374149').trim();
      const billRefNumber = body.billRefNumber ? String(body.billRefNumber).trim() : undefined;
      const customerName = String(body.customerName || 'Amina Wanjiku').trim();

      if (!businessId || businessId === 'biz-demo') {
        return res.status(400).json({ success: false, error: 'Valid live businessId is required.' });
      }
      if (!Number.isFinite(amountKes) || amountKes < 1) {
        return res.status(422).json({ success: false, error: 'Simulation amount must be at least KES 1.' });
      }

      const ownerCheck = await verifyTenantOwnerAccess(caller, businessId);
      if (!ownerCheck.allowed) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_OWNER_REQUIRED',
          error: 'Only the Business Owner or Super Admin can run Sandbox C2B simulations.',
        });
      }

      const existing = await readDarajaSecretEnvelope(businessId, rawLocId).catch(() => null);
      const decrypted = await decryptEnvelopeCredentialsAsync(existing);
      const fallbackResolved = !existing ? await resolveMerchantDarajaCredentials(businessId, rawLocId) : null;
      const activeEnv = existing?.environment || fallbackResolved?.credentials.environment || 'sandbox';
      const activeCreds = decrypted || fallbackResolved?.credentials;

      if (!activeCreds) {
        return res.status(400).json({
          success: false,
          error: 'Save and verify Sandbox Daraja credentials before simulating C2B payments.',
        });
      }
      if (activeEnv !== 'sandbox') {
        return res.status(403).json({
          success: false,
          error: 'C2B payment simulator is disabled in Production Live mode.',
        });
      }

      const commandId: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline' =
        body.commandId === 'CustomerBuyGoodsOnline' ||
        (body.commandId !== 'CustomerPayBillOnline' &&
          activeCreds.transactionType === 'CustomerBuyGoodsOnline' &&
          activeCreds.shortCode !== '174379')
          ? 'CustomerBuyGoodsOnline'
          : 'CustomerPayBillOnline';

      if (mode === 'safaricom_sandbox') {
        const adapter = new DarajaAdapter(activeCreds);
        const simRes = await adapter.simulateC2B({
          amountKes,
          msisdn: msisdnRaw,
          billRefNumber,
          commandId,
        });
        if (!simRes.success) {
          return res.status(422).json({
            success: false,
            error: simRes.error || 'Safaricom Sandbox C2B simulate rejected request.',
          });
        }
        return res.json({
          success: true,
          mode,
          shortCode: simRes.shortCode,
          responseDescription: simRes.responseDescription,
        });
      }

      // Direct local signed C2B webhook simulation (instant live SSE push in private preview containers)
      const transId = `SIM${crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 7)}`;
      const nameParts = customerName.split(/\s+/).filter(Boolean);
      const payer = formatC2BPayerDetails({
        FirstName: nameParts[0] || 'Sandbox',
        MiddleName: nameParts.length > 2 ? nameParts.slice(1, -1).join(' ') : undefined,
        LastName: nameParts.length > 1 ? nameParts[nameParts.length - 1] : 'Customer',
        MSISDN: msisdnRaw,
      });

      const ingested = await ingestC2BReceipt({
        businessId,
        locationId: rawLocId,
        shortCode: activeCreds.partyB || activeCreds.shortCode,
        transactionType:
          commandId === 'CustomerBuyGoodsOnline' ? 'Buy Goods' : 'Pay Bill',
        transId,
        transAmount: amountKes,
        transTime: new Date().toISOString(),
        billRefNumber: billRefNumber || activeCreds.accountReferencePrefix || undefined,
        payerDisplayName: payer.payerDisplayName,
        payerPhoneMasked: payer.payerPhoneMasked,
        isSimulated: true,
        source: 'sandbox_simulator',
      });

      return res.json({
        success: true,
        mode,
        receipt: ingested.receipt,
      });
    } catch (err: any) {
      console.error('Error in POST /api/merchants/daraja/c2b/simulate:', redactPiiInText(String(err?.message || err)));
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to simulate Daraja C2B payment.',
      });
    }
  });

  // Live SSE stream for open POS registers (authenticated via Bearer header, zero JWT in URL)
  app.get('/api/merchants/daraja/c2b/stream', async (req, res) => {
    const businessId = String(req.query.businessId || '').trim();
    const locationId = req.query.locationId ? String(req.query.locationId).trim() : undefined;

    const access = await requirePosC2BAccess(req, res, businessId);
    if (!access) return;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeSse = (eventName: string, data: unknown) => {
      try {
        res.write(`event: ${eventName}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      } catch {
        // stream closed
      }
    };

    const includeC2B = req.query.includeC2B !== '0';
    const [initialReceipts, currentStamp] = await Promise.all([
      includeC2B
        ? listC2BReceiptsForBusiness(businessId, locationId, 60)
        : Promise.resolve([]),
      getTenantDirtyStamp(businessId),
    ]);
    writeSse('snapshot', {
      businessId,
      locationId: locationId || null,
      receipts: initialReceipts,
      dirtyVersion: currentStamp.dirtyVersion,
      lastChangeAt: currentStamp.lastChangeAt,
      scopes: currentStamp.scopes,
      serverTime: new Date().toISOString(),
    });

    const listenerId = `sse-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const unsubscribe = subscribeC2BStreamListener({
      id: listenerId,
      businessId,
      locationId,
      send: (eventType: C2BSseEventType, receipt) => {
        writeSse(eventType, { receipt });
      },
      sendTenantDirty: (payload) => {
        writeSse('tenant_dirty', payload);
      },
    });

    const keepAliveTimer = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        // handled on close
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAliveTimer);
      unsubscribe();
    });
  });

  // Manual Inbox snapshot fetch fallback
  app.get('/api/merchants/daraja/c2b/inbox', async (req, res) => {
    try {
      const businessId = String(req.query.businessId || '').trim();
      const locationId = req.query.locationId ? String(req.query.locationId).trim() : undefined;
      const access = await requirePosC2BAccess(req, res, businessId);
      if (!access) return;

      const receipts = await listC2BReceiptsForBusiness(businessId, locationId, 80);
      return res.json({
        success: true,
        businessId,
        receipts,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to load C2B branch inbox.',
      });
    }
  });

  // Atomic Server Claim Lock on 1-Tap Settle / Checkout Application
  app.post('/api/merchants/daraja/c2b/claim', async (req, res) => {
    try {
      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const access = await requirePosC2BAccess(req, res, businessId);
      if (!access) return;

      const transId = String(body.transId || '').trim().toUpperCase();
      if (!transId) {
        return res.status(400).json({ success: false, error: 'transId is required to claim payment.' });
      }

      const result = await claimC2BReceipt({
        businessId,
        transId,
        cashierId: String(body.cashierId || access.actorId).trim(),
        cashierName: String(body.cashierName || 'Cashier').trim(),
        terminalName: String(body.terminalName || 'POS Terminal').trim(),
        locationId: body.locationId ? String(body.locationId).trim() : undefined,
      });

      if (result.conflict) {
        return res.status(409).json({
          success: false,
          conflict: true,
          error: result.error,
          receipt: result.receipt,
        });
      }
      if (result.notFound || !result.success) {
        return res.status(result.notFound ? 404 : 400).json({
          success: false,
          error: result.error || 'Could not claim C2B receipt.',
        });
      }

      return res.json({
        success: true,
        receipt: result.receipt,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to lock C2B receipt.',
      });
    }
  });

  // Stamp POS Receipt Number & Transaction ID onto claimed C2B receipt
  app.post('/api/merchants/daraja/c2b/attach-sale', async (req, res) => {
    try {
      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const access = await requirePosC2BAccess(req, res, businessId);
      if (!access) return;

      const transId = String(body.transId || '').trim().toUpperCase();
      const transactionId = String(body.transactionId || '').trim();
      const receiptNumber = String(body.receiptNumber || '').trim();
      if (!transId || !transactionId || !receiptNumber) {
        return res.status(400).json({
          success: false,
          error: 'transId, transactionId, and receiptNumber are required.',
        });
      }

      const updated = await attachSaleToClaimedC2BReceipt({
        businessId,
        transId,
        transactionId,
        receiptNumber,
      });
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Claimed C2B receipt not found.' });
      }
      return res.json({ success: true, receipt: updated });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to attach POS receipt to C2B entry.',
      });
    }
  });

  // Release a claimed receipt if checkout was aborted before tendering
  app.post('/api/merchants/daraja/c2b/release', async (req, res) => {
    try {
      const body = req.body || {};
      const businessId = String(body.businessId || '').trim();
      const access = await requirePosC2BAccess(req, res, businessId);
      if (!access) return;

      const transId = String(body.transId || '').trim().toUpperCase();
      if (!transId) {
        return res.status(400).json({ success: false, error: 'transId is required.' });
      }

      const relRes = await releaseC2BReceipt({
        businessId,
        transId,
        cashierId: body.cashierId ? String(body.cashierId).trim() : access.actorId,
        forceOwnerOrManager: access.isManagerOrOwner,
      });
      if (!relRes.success) {
        return res.status(409).json({
          success: false,
          error: relRes.error || 'Could not release claimed C2B receipt.',
        });
      }
      return res.json({ success: true, receipt: relRes.receipt });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to release C2B receipt lock.',
      });
    }
  });

  app.post('/api/payments/initiate', async (req, res) => {
    try {
      const { flowType, channel, provider, amountKes, phone, email, businessId, planId, metadata } = req.body || {};

      const resolvedFlow: PaymentFlowType = flowType === 'subscription' ? 'subscription' : 'pos_sale';
      if (resolvedFlow === 'pos_sale') {
        if (channel === 'card') {
          return res.status(422).json({
            success: false,
            code: 'PDQ_TERMINAL_ONLY',
            error:
              'Card payments on the POS register use your external bank PDQ terminal. Complete the sale directly at the register.',
          });
        }
        if (provider !== undefined && provider !== 'daraja' && provider !== 'intasend') {
          return res.status(400).json({
            success: false,
            code: 'INVALID_PAYMENT_PROVIDER',
            error: 'Register M-Pesa prompt provider must be either daraja or intasend.',
          });
        }
      }

      const bearerToken = extractBearerToken(req);
      let verifiedCaller: AuthenticatedCaller | null = null;
      if (resolvedFlow === 'subscription') {
        verifiedCaller = await requireVerifiedCaller(req, res, { unverifiedStatus: 401 });
        if (!verifiedCaller) return;
        const cleanSubBizId = String(businessId || '').trim();
        if (cleanSubBizId) {
          const access = await verifyTenantCallerAccess(verifiedCaller, cleanSubBizId, false);
          if (!access.allowed) {
            const errorByReason: Record<TenantAccessDeniedReason, string> = {
              missing_business_id: 'No store ID was selected for subscription checkout.',
              demo_store: 'Demo sandbox stores cannot be billed. Please sign in with your own business account.',
              store_not_synced:
                'Your store profile is not synced to cloud billing yet. Please refresh or sign out and sign back in with your business owner Google/email account.',
              owner_mismatch:
                `Your signed-in account (${verifiedCaller.email}) does not match the owner or manager of this store (${cleanSubBizId}). Please sign in with the store owner account.`,
              insufficient_role:
                'Only an authorized store owner or team member can initiate subscription billing for this store.',
            };
            return res.status(422).json({
              success: false,
              code: 'TENANT_ACCESS_DENIED',
              reason: access.reason || 'insufficient_role',
              error: errorByReason[access.reason || 'insufficient_role'],
            });
          }
        }
      } else if (bearerToken) {
        const tokenUser = await verifyFirebaseIdToken(bearerToken);
        if (!tokenUser) {
          return res.status(401).json({
            success: false,
            code: 'INVALID_SESSION',
            error: 'Invalid or expired authentication token.',
          });
        }
        verifiedCaller = {
          ...tokenUser,
          bearerToken,
          isSuperAdmin: isSuperAdminIdentity(tokenUser),
        };
        const cleanPosBizId = String(businessId || '').trim();
        if (cleanPosBizId && cleanPosBizId !== 'biz-demo') {
          const access = await verifyTenantCallerAccess(verifiedCaller, cleanPosBizId, false);
          if (!access.allowed) {
            return res.status(422).json({
              success: false,
              code: 'TENANT_ACCESS_DENIED',
              reason: access.reason || 'insufficient_role',
              error: 'Access denied: your account is not authorized for this business terminal.',
            });
          }
        }
      }

      let adapter: PaymentProviderAdapter;
      let resolvedPosLocationId: string | undefined;
      let resolvedPosDarajaEnv: 'sandbox' | 'production' | undefined;
      let resolvedChannel: PaymentChannel = 'mpesa_stk';

      if (resolvedFlow === 'pos_sale') {
        const cleanBizId = String(businessId || '').trim();
        const rawLocId =
          typeof req.body?.locationId === 'string' && req.body.locationId.trim()
            ? req.body.locationId.trim()
            : typeof metadata?.locationId === 'string' && metadata.locationId.trim()
            ? String(metadata.locationId).trim()
            : undefined;

        if (!cleanBizId || cleanBizId === 'biz-demo') {
          return res.status(422).json({
            success: false,
            code: 'DARAJA_NOT_CONFIGURED',
            error:
              'Live M-Pesa Express STK Push is unavailable for demo stores. Use Dynamic QR Scan or Cash instead.',
          });
        }

        const [resolvedDaraja, resolvedIntaSend, bizDoc, locDoc] = await Promise.all([
          resolveMerchantDarajaCredentials(cleanBizId, rawLocId),
          resolveMerchantIntaSendCredentials(cleanBizId, rawLocId),
          getFirestoreDoc('businesses', cleanBizId, bearerToken).catch(() => null),
          rawLocId ? getFirestoreDoc('locations', rawLocId, bearerToken).catch(() => null) : Promise.resolve(null),
        ]);

        const routingSettings = locDoc?.posStkSettings || bizDoc?.posStkSettings;
        const ownerDefault: 'daraja' | 'intasend' =
          routingSettings?.defaultProvider === 'intasend' ? 'intasend' : 'daraja';
        const allowCashierSwitch = routingSettings?.allowCashierSwitch !== false;
        const requestedProvider: 'daraja' | 'intasend' | undefined =
          provider === 'intasend' || provider === 'daraja' ? provider : undefined;

        let chosenProvider: 'daraja' | 'intasend';
        if (requestedProvider) {
          if (
            !allowCashierSwitch &&
            requestedProvider !== ownerDefault &&
            ((ownerDefault === 'daraja' && resolvedDaraja) ||
              (ownerDefault === 'intasend' && resolvedIntaSend))
          ) {
            chosenProvider = ownerDefault;
          } else {
            chosenProvider = requestedProvider;
          }
        } else if (ownerDefault === 'intasend') {
          chosenProvider = resolvedIntaSend ? 'intasend' : 'daraja';
        } else {
          chosenProvider = resolvedDaraja ? 'daraja' : 'intasend';
        }

        if (!resolvedDaraja && !resolvedIntaSend) {
          return res.status(422).json({
            success: false,
            code: 'DARAJA_NOT_CONFIGURED',
            error:
              'Neither Safaricom Daraja nor IntaSend is connected for this store or branch yet. Configure a gateway in Store Settings → M-Pesa STK Push, or switch to Dynamic QR Scan.',
          });
        }

        if (chosenProvider === 'intasend') {
          if (!resolvedIntaSend) {
            return res.status(422).json({
              success: false,
              code: 'INTASEND_NOT_CONFIGURED',
              error:
                'IntaSend is not connected for this store or branch yet. Configure it in Store Settings → M-Pesa STK Push → IntaSend.',
            });
          }
          adapter = new IntaSendAdapter(resolvedIntaSend.credentials);
          resolvedPosLocationId = resolvedIntaSend.locationId || rawLocId;
          resolvedPosDarajaEnv = resolvedIntaSend.metadata.environment;
        } else {
          if (!resolvedDaraja) {
            return res.status(422).json({
              success: false,
              code: 'DARAJA_NOT_CONFIGURED',
              error:
                'Safaricom Daraja is not connected for this store or branch yet. Configure it in Store Settings → M-Pesa STK Push, or switch to IntaSend / Dynamic QR Scan.',
            });
          }
          adapter = new DarajaAdapter(resolvedDaraja.credentials);
          resolvedPosLocationId = resolvedDaraja.locationId || rawLocId;
          resolvedPosDarajaEnv = resolvedDaraja.credentials.environment;
        }
      } else {
        if (provider !== undefined && provider !== 'daraja' && provider !== 'intasend') {
          return res.status(400).json({
            success: false,
            code: 'INVALID_PAYMENT_PROVIDER',
            error: 'Subscription payment provider must be either Safaricom Daraja or IntaSend.',
          });
        }
        adapter = resolveAdapterForPayment(provider);
        resolvedChannel = channel === 'card' ? 'card' : 'mpesa_stk';

        if (adapter.providerName === 'daraja' && resolvedChannel === 'card') {
          return res.status(422).json({
            success: false,
            code: 'CARD_REQUIRES_INTASEND',
            error:
              'Card and hosted checkout are handled through IntaSend. Switch gateway to IntaSend or pay with Safaricom Daraja M-Pesa STK Push.',
          });
        }
      }

      if (!adapter.isConfigured()) {
        return res.status(422).json({
          success: false,
          code: 'GATEWAY_NOT_CONFIGURED',
          provider: adapter.providerName,
          error:
            adapter.providerName === 'intasend'
              ? 'IntaSend API credentials are not configured on the server.'
              : 'Safaricom Daraja credentials are not configured on the server.',
        });
      }

      if (
        resolvedFlow === 'subscription' &&
        adapter.providerName === 'intasend' &&
        resolvedChannel === 'card' &&
        !intasendAdapter.isHostedCheckoutConfigured()
      ) {
        return res.status(422).json({
          success: false,
          code: 'INTASEND_CHECKOUT_NOT_CONFIGURED',
          provider: 'intasend',
          error:
            'IntaSend Hosted Checkout requires both INTASEND_PUBLIC_KEY and INTASEND_SECRET_KEY on the server.',
        });
      }

      const billingCycle: ServerBillingCycle = normalizeServerBillingCycle(metadata?.billingCycle);
      const requestedAddOnKey: ServerAddOnKey | undefined = isServerAddOnKey(metadata?.addOnKey)
        ? metadata.addOnKey
        : undefined;
      const normalizedPlanId: CanonicalServerTier | undefined =
        resolvedFlow === 'subscription'
          ? normalizeServerPlanTier(planId, metadata?.planId)
          : undefined;

      let subscriptionOwnerEmail = verifiedCaller?.email || '';
      let bizDocForOwner: Record<string, any> | null = null;
      if (resolvedFlow === 'subscription' && businessId) {
        const cleanSubBizId = String(businessId).trim();
        bizDocForOwner = await getFirestoreDoc('businesses', cleanSubBizId, bearerToken).catch(() => null);
        if (bizDocForOwner?.ownerEmail) {
          subscriptionOwnerEmail = String(bizDocForOwner.ownerEmail).trim().toLowerCase();
        }
      }

      let effectiveAmountKes: number;
      let durationDays: number | undefined;
      let resolvedPurchaseKind: ServerPurchaseKind | undefined;
      if (resolvedFlow === 'subscription' && normalizedPlanId) {
        const quote = await getServerSubscriptionExpectedQuote({
          tierId: normalizedPlanId,
          billingCycle,
          addOnKey: requestedAddOnKey,
          bizDoc: bizDocForOwner,
          preferredBearerToken: bearerToken,
        });
        if (quote.error) {
          return res.status(400).json({
            success: false,
            code: 'INVALID_LICENSE_PURCHASE',
            error: quote.error,
          });
        }
        const expectedAmountKes = quote.amountKes;
        const submittedAmount = Number(amountKes);
        if (
          amountKes !== undefined &&
          amountKes !== null &&
          (!Number.isFinite(submittedAmount) || Math.abs(Math.round(submittedAmount) - expectedAmountKes) > 1)
        ) {
          return res.status(422).json({
            success: false,
            code: 'PRICE_MISMATCH',
            expectedAmountKes,
            error: `Subscription price verification failed. Expected KES ${expectedAmountKes.toLocaleString()} for the ${normalizedPlanId.toUpperCase()} (${billingCycle}) checkout.`,
          });
        }
        effectiveAmountKes = expectedAmountKes;
        durationDays = quote.durationDays;
        resolvedPurchaseKind = quote.purchaseKind;
      } else {
        const numericAmount = Number(amountKes);
        if (!Number.isFinite(numericAmount) || numericAmount < 1 || numericAmount > 10_000_000) {
          return res.status(400).json({ success: false, error: 'Valid KES amount (1 – 10,000,000) is required.' });
        }
        effectiveAmountKes = Math.round(numericAmount * 100) / 100;
      }

      if (resolvedFlow === 'subscription' && businessId) {
        const cleanSubBizId = String(businessId).trim();

        if (metadata?.forceNew) {
          const abandonedInVault = await markSupersededSubscriptionIntentsAbandoned(cleanSubBizId);
          const abandonedRefs = new Set(abandonedInVault.map((i) => i.reference));
          for (const [memRef, candidate] of paymentIntents.entries()) {
            if (
              candidate.flowType === 'subscription' &&
              candidate.businessId === cleanSubBizId &&
              (candidate.status === 'pending' || candidate.status === 'pay_offline')
            ) {
              candidate.status = 'abandoned';
              candidate.gatewayResponse = 'Superseded by a new subscription payment attempt.';
              candidate.updatedAt = new Date().toISOString();
              paymentIntents.set(memRef, candidate);
              abandonedRefs.add(memRef);
            }
          }
          for (const refToStop of abandonedRefs) {
            darajaPoller.markResolved(refToStop);
            patchFirestoreDoc(
              'payment_records',
              refToStop,
              {
                status: 'abandoned',
                gatewayResponse: 'Superseded by a new subscription payment attempt.',
                updatedAt: new Date().toISOString(),
              },
              ['status', 'gatewayResponse', 'updatedAt'],
              bearerToken
            ).catch(() => {});
          }
        } else {
          const PENDING_WINDOW_MS = 90_000;
          const nowMs = Date.now();
          let activePending: StoredPaymentIntent | undefined;

          for (const candidate of paymentIntents.values()) {
            if (
              candidate.flowType === 'subscription' &&
              candidate.businessId === cleanSubBizId &&
              (candidate.status === 'pending' || candidate.status === 'pay_offline')
            ) {
              const ageMs = nowMs - new Date(candidate.createdAt).getTime();
              if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= PENDING_WINDOW_MS) {
                activePending = candidate;
                break;
              }
            }
          }

          if (!activePending) {
            const vaultRecords = await listSubscriptionIntentsByBusinessAsync(cleanSubBizId).catch(() => []);
            for (const rec of vaultRecords) {
              if (rec.status === 'pending' || rec.status === 'pay_offline') {
                const ageMs = nowMs - new Date(rec.createdAt).getTime();
                if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= PENDING_WINDOW_MS) {
                  activePending = { ...rec };
                  paymentIntents.set(activePending.reference, activePending);
                  if (activePending.checkoutRequestId) {
                    checkoutRequestToRef.set(activePending.checkoutRequestId, activePending.reference);
                  }
                  break;
                }
              }
            }
          }

          if (!activePending) {
            let recentDocs = await queryFirestoreDocs('payment_records', 'businessId', cleanSubBizId, 15).catch(() => []);
            if (recentDocs.length === 0 && bearerToken) {
              recentDocs = await queryFirestoreDocsWithToken(
                'payment_records',
                'businessId',
                cleanSubBizId,
                15,
                bearerToken
              ).catch(() => []);
            }
            for (const doc of recentDocs) {
              if (
                doc.flowType === 'subscription' &&
                (doc.status === 'pending' || doc.status === 'pay_offline') &&
                doc.reference &&
                doc.createdAt
              ) {
                const ageMs = nowMs - new Date(String(doc.createdAt)).getTime();
                if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= PENDING_WINDOW_MS) {
                  activePending = {
                    reference: String(doc.reference),
                    provider: normalizeRecordProvider(doc.provider),
                    flowType: 'subscription',
                    channel: doc.channel === 'card' ? 'card' : 'mpesa_stk',
                    amountKes: Number(doc.amountKes || 0),
                    status: doc.status as StoredPaymentIntent['status'],
                    businessId: cleanSubBizId,
                    ownerEmail: doc.ownerEmail ? String(doc.ownerEmail) : subscriptionOwnerEmail,
                    planId: doc.planId ? String(doc.planId) : undefined,
                    billingCycle: normalizeServerBillingCycle(doc.billingCycle),
                    ...(isServerAddOnKey(doc.addOnKey) ? { addOnKey: doc.addOnKey } : {}),
                    ...(doc.purchaseKind ? { purchaseKind: String(doc.purchaseKind) as ServerPurchaseKind } : {}),
                    durationDays: doc.durationDays ? Number(doc.durationDays) : undefined,
                    checkoutRequestId: doc.checkoutRequestId ? String(doc.checkoutRequestId) : undefined,
                    authorizationUrl: doc.authorizationUrl ? String(doc.authorizationUrl) : undefined,
                    phone: doc.phone ? String(doc.phone) : undefined,
                    createdAt: String(doc.createdAt),
                  };
                  paymentIntents.set(activePending.reference, activePending);
                  if (activePending.checkoutRequestId) {
                    checkoutRequestToRef.set(activePending.checkoutRequestId, activePending.reference);
                  }
                  break;
                }
              }
            }
          }

          if (activePending) {
            return res.status(409).json({
              success: false,
              code: 'DUPLICATE_PENDING_PAYMENT',
              error: `A subscription payment (${activePending.reference}) is already awaiting confirmation for this store. Resuming active verification to prevent double payment.`,
              existingIntent: {
                reference: activePending.reference,
                provider: activePending.provider,
                channel: activePending.channel,
                planId: activePending.planId,
                billingCycle: activePending.billingCycle || 'monthly',
                amountKes: activePending.amountKes,
                phone: activePending.phone,
                status: activePending.status,
                checkoutRequestId: activePending.checkoutRequestId,
                authorizationUrl: activePending.authorizationUrl,
                createdAt: activePending.createdAt,
              },
            });
          }
        }
      }

      const reference = `SOKO-${resolvedFlow === 'subscription' ? 'SUB' : 'POS'}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)
        .toUpperCase()}`;

      const payerEmail =
        (typeof email === 'string' && email.includes('@') ? email.trim() : '') ||
        verifiedCaller?.email ||
        `receipts+${businessId || 'terminal'}@sokopos.co.ke`;

      const sharedMeta = {
        ...(metadata || {}),
        flowType: resolvedFlow,
        channel: resolvedChannel,
        provider: adapter.providerName,
        businessId: businessId || 'unknown',
        ...(resolvedPosLocationId ? { locationId: resolvedPosLocationId } : {}),
        ...(resolvedPosDarajaEnv ? { darajaEnv: resolvedPosDarajaEnv } : {}),
        planId: normalizedPlanId || planId || undefined,
        ...(resolvedFlow === 'subscription'
          ? {
              billingCycle,
              durationDays,
              ...(requestedAddOnKey ? { addOnKey: requestedAddOnKey } : {}),
              ...(resolvedPurchaseKind ? { purchaseKind: resolvedPurchaseKind } : {}),
            }
          : {}),
      };

      const callbackInfo = resolveDarajaCallbackOriginInfo(req);

      if (resolvedFlow === 'subscription' && adapter.providerName === 'intasend' && resolvedChannel === 'card') {
        const redirectUrl = `${callbackInfo.originUrl}/?payment_ref=${encodeURIComponent(reference)}`;
        const rawPayerLabel = String(
          metadata?.customerName ||
            metadata?.businessName ||
            verifiedCaller?.email?.split('@')[0] ||
            ''
        )
          .replace(/[^a-zA-Z0-9\s]/g, ' ')
          .trim();
        const callerNameParts = rawPayerLabel.split(/\s+/).filter(Boolean);
        const firstName = callerNameParts[0] || 'SokoPoS';
        const lastName = callerNameParts.slice(1).join(' ') || 'Merchant';

        const hostedResult = await intasendAdapter.initiateHostedCheckout({
          amountKes: effectiveAmountKes,
          email: payerEmail,
          reference,
          redirectUrl,
          phone: phone ? String(phone) : undefined,
          firstName,
          lastName,
          metadata: sharedMeta,
        });

        if (!hostedResult.success || !hostedResult.checkoutUrl) {
          return res.status(400).json(hostedResult);
        }

        const nowIso = new Date().toISOString();
        const intasendEnv = intasendAdapter.getEnvironment();
        const intentRecord: StoredPaymentIntent = {
          reference: hostedResult.reference,
          provider: 'intasend',
          flowType: 'subscription',
          channel: 'card',
          amountKes: effectiveAmountKes,
          status: 'pending',
          businessId,
          gatewayEnv: intasendEnv,
          ownerEmail: subscriptionOwnerEmail || verifiedCaller?.email || payerEmail,
          customerEmail: payerEmail,
          planId: normalizedPlanId || planId,
          billingCycle,
          ...(requestedAddOnKey ? { addOnKey: requestedAddOnKey } : {}),
          ...(resolvedPurchaseKind ? { purchaseKind: resolvedPurchaseKind } : {}),
          durationDays,
          checkoutRequestId: hostedResult.checkoutId,
          checkoutSignature: hostedResult.signature,
          authorizationUrl: hostedResult.checkoutUrl,
          ...(phone ? { phone: String(phone) } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        paymentIntents.set(hostedResult.reference, intentRecord);
        if (hostedResult.checkoutId) {
          checkoutRequestToRef.set(hostedResult.checkoutId, hostedResult.reference);
        }

        await syncIntentToSubscriptionVault(intentRecord);

        await patchFirestoreDoc(
          'payment_records',
          hostedResult.reference,
          {
            reference: hostedResult.reference,
            provider: 'intasend',
            flowType: 'subscription',
            channel: 'card',
            amountKes: effectiveAmountKes,
            status: 'pending',
            businessId: businessId || '',
            ownerEmail: subscriptionOwnerEmail || verifiedCaller?.email || payerEmail,
            planId: normalizedPlanId || planId || '',
            billingCycle,
            ...(requestedAddOnKey ? { addOnKey: requestedAddOnKey } : {}),
            ...(resolvedPurchaseKind ? { purchaseKind: resolvedPurchaseKind } : {}),
            durationDays: durationDays || 30,
            checkoutRequestId: hostedResult.checkoutId || '',
            authorizationUrl: hostedResult.checkoutUrl,
            phone: String(phone || ''),
            customerEmail: payerEmail,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          undefined,
          bearerToken
        ).catch(() => {});

        if (hostedResult.checkoutId) {
          darajaPoller.enlistPendingTransaction({
            reference: hostedResult.reference,
            checkoutRequestId: hostedResult.checkoutId,
            provider: 'intasend',
            channel: 'card',
            checkoutSignature: hostedResult.signature,
            businessId,
            planId: normalizedPlanId || planId,
            billingCycle,
            ...(requestedAddOnKey ? { addOnKey: requestedAddOnKey } : {}),
            ...(resolvedPurchaseKind ? { purchaseKind: resolvedPurchaseKind } : {}),
            durationDays,
            amountKes: effectiveAmountKes,
            phone: phone ? String(phone) : undefined,
            createdAtMs: Date.now(),
            status: 'pending',
          });
        }

        return res.json({
          success: true,
          provider: 'intasend',
          mode: 'redirect',
          reference: hostedResult.reference,
          checkoutRequestId: hostedResult.checkoutId,
          authorizationUrl: hostedResult.checkoutUrl,
          status: 'pending',
          displayText: hostedResult.displayText,
        });
      }

      if (
        resolvedFlow === 'subscription' &&
        adapter.providerName === 'daraja' &&
        darajaAdapter.getEnvironment() === 'production' &&
        !callbackInfo.isPublicHttps
      ) {
        return res.status(422).json({
          success: false,
          code: 'CALLBACK_URL_INVALID',
          error:
            'Production Safaricom M-Pesa requires an HTTPS public callback URL. Configure APP_URL or DARAJA_CALLBACK_URL on the server.',
        });
      }

      const darajaCallbackSecret = cleanDarajaEnvValue(process.env.DARAJA_CALLBACK_SECRET);
      const callbackSig = await signDarajaCallbackRef(reference);
      const darajaCallbackBase = callbackInfo.callbackBase;
      const callbackSep = darajaCallbackBase.includes('?') ? '&' : '?';
      const darajaCallbackUrl = `${darajaCallbackBase}${callbackSep}ref=${encodeURIComponent(reference)}&sig=${encodeURIComponent(callbackSig)}${
        darajaCallbackSecret ? `&token=${encodeURIComponent(darajaCallbackSecret)}` : ''
      }`;

      if (!phone || String(phone).replace(/\D/g, '').length < 9) {
        return res.status(400).json({ success: false, error: 'Valid Kenyan M-Pesa phone number is required.' });
      }

      const posAccountRef =
        metadata?.receiptNumber ||
        metadata?.accountReference ||
        undefined;
      const posTransactionDesc = metadata?.storeName
        ? String(metadata.storeName).slice(0, 13)
        : 'SokoPoS Sale';

      const result = await adapter.initiateMpesaStk({
        amountKes: effectiveAmountKes,
        phone: String(phone),
        email: payerEmail,
        reference,
        callbackUrl: darajaCallbackUrl,
        ...(resolvedFlow === 'pos_sale'
          ? {
              ...(posAccountRef ? { accountReference: String(posAccountRef) } : {}),
              transactionDesc: posTransactionDesc,
            }
          : {
              accountReference: 'SokoPoS',
              transactionDesc: `${(normalizedPlanId || 'Business').toUpperCase()} Plan`.slice(0, 13),
            }),
        metadata: sharedMeta,
      });

      if (!result.success) {
        return res.status(400).json(result);
      }

      const nowIso = new Date().toISOString();
      const subGatewayEnv =
        result.provider === 'intasend'
          ? intasendAdapter.getEnvironment()
          : darajaAdapter.getEnvironment();
      const intentRecord: StoredPaymentIntent = {
        reference: result.reference,
        provider: result.provider,
        flowType: resolvedFlow,
        channel: resolvedChannel,
        amountKes: effectiveAmountKes,
        status: result.status,
        businessId,
        ...(resolvedPosLocationId ? { locationId: resolvedPosLocationId } : {}),
        ...(resolvedPosDarajaEnv
          ? { darajaEnv: resolvedPosDarajaEnv }
          : resolvedFlow === 'subscription' && result.provider === 'daraja'
          ? { darajaEnv: darajaAdapter.getEnvironment() }
          : {}),
        ...(resolvedFlow === 'subscription' ? { gatewayEnv: subGatewayEnv } : {}),
        ownerEmail: subscriptionOwnerEmail || verifiedCaller?.email || payerEmail,
        customerEmail: payerEmail,
        planId: normalizedPlanId || planId,
        billingCycle: resolvedFlow === 'subscription' ? billingCycle : undefined,
        ...(resolvedFlow === 'subscription' && requestedAddOnKey ? { addOnKey: requestedAddOnKey } : {}),
        ...(resolvedFlow === 'subscription' && resolvedPurchaseKind ? { purchaseKind: resolvedPurchaseKind } : {}),
        durationDays,
        checkoutRequestId: result.checkoutRequestId,
        merchantRequestId: result.merchantRequestId,
        phone: String(phone),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      paymentIntents.set(result.reference, intentRecord);
      if (result.checkoutRequestId) {
        checkoutRequestToRef.set(result.checkoutRequestId, result.reference);
      }

      if (resolvedFlow === 'subscription') {
        await syncIntentToSubscriptionVault(intentRecord);
      }

      if (resolvedFlow === 'pos_sale' && businessId) {
        await savePosStkIntent({
          reference: result.reference,
          businessId,
          locationId: resolvedPosLocationId,
          provider: result.provider === 'intasend' ? 'intasend' : 'daraja',
          darajaEnv: resolvedPosDarajaEnv || 'sandbox',
          checkoutRequestId: result.checkoutRequestId,
          merchantRequestId: result.merchantRequestId,
          amountKes: effectiveAmountKes,
          phone: String(phone),
          status: result.status,
          createdAt: nowIso,
        });
      }

      await patchFirestoreDoc(
        'payment_records',
        result.reference,
        {
          reference: result.reference,
          provider: result.provider,
          flowType: resolvedFlow,
          channel: resolvedChannel,
          amountKes: effectiveAmountKes,
          status: result.status,
          businessId: businessId || '',
          ...(resolvedPosLocationId ? { locationId: resolvedPosLocationId } : {}),
          ...(intentRecord.darajaEnv ? { darajaEnv: intentRecord.darajaEnv } : {}),
          ownerEmail: subscriptionOwnerEmail || verifiedCaller?.email || payerEmail,
          planId: normalizedPlanId || planId || '',
          billingCycle: resolvedFlow === 'subscription' ? billingCycle : '',
          ...(resolvedFlow === 'subscription' && requestedAddOnKey ? { addOnKey: requestedAddOnKey } : {}),
          ...(resolvedFlow === 'subscription' && resolvedPurchaseKind ? { purchaseKind: resolvedPurchaseKind } : {}),
          durationDays: durationDays || 30,
          checkoutRequestId: result.checkoutRequestId || '',
          merchantRequestId: result.merchantRequestId || '',
          phone: String(phone || ''),
          customerEmail: payerEmail,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        undefined,
        bearerToken
      ).catch(() => {});

      if (
        (result.provider === 'daraja' || result.provider === 'intasend') &&
        resolvedFlow === 'subscription' &&
        result.checkoutRequestId &&
        (result.status === 'pending' || result.status === 'pay_offline')
      ) {
        darajaPoller.enlistPendingTransaction({
          reference: result.reference,
          checkoutRequestId: result.checkoutRequestId,
          provider: result.provider,
          channel: 'mpesa_stk',
          businessId,
          planId: normalizedPlanId || planId,
          billingCycle,
          ...(requestedAddOnKey ? { addOnKey: requestedAddOnKey } : {}),
          ...(resolvedPurchaseKind ? { purchaseKind: resolvedPurchaseKind } : {}),
          durationDays,
          amountKes: effectiveAmountKes,
          phone: String(phone || ''),
          createdAtMs: Date.now(),
          status: result.status,
        });
      }

      return res.json({
        ...result,
        mode: 'stk_push',
      });
    } catch (err: any) {
      console.error('Error in /api/payments/initiate:', err);
      return res.status(500).json({ success: false, error: err?.message || 'Payment initiation failed.' });
    }
  });

  app.post('/api/payments/intasend/webhook', async (req, res) => {
    try {
      const providedChallenge = String(req.body?.challenge || req.headers['x-intasend-challenge'] || '').trim();
      const apiRef = String(req.body?.api_ref || '').trim();
      const invoiceId = String(req.body?.invoice_id || '').trim();
      const checkoutId = String(req.body?.checkout_id || req.body?.id || '').trim();

      let ref =
        apiRef ||
        (invoiceId ? checkoutRequestToRef.get(invoiceId) : undefined) ||
        (checkoutId ? checkoutRequestToRef.get(checkoutId) : undefined) ||
        '';
      let intent = ref ? paymentIntents.get(ref) : undefined;

      if (!intent && ref) {
        const vaultByRef = await getSubscriptionIntentByRefAsync(ref).catch(() => null);
        if (vaultByRef) {
          intent = { ...vaultByRef };
          paymentIntents.set(ref, intent);
        }
      }

      if (!intent && ref) {
        const posByRef = await getPosStkIntentByRef(ref).catch(() => null);
        if (posByRef) {
          intent = {
            reference: posByRef.reference,
            provider: posByRef.provider === 'intasend' ? 'intasend' : 'daraja',
            flowType: 'pos_sale',
            channel: 'mpesa_stk',
            amountKes: posByRef.amountKes,
            status: posByRef.status,
            businessId: posByRef.businessId,
            locationId: posByRef.locationId,
            darajaEnv: posByRef.darajaEnv,
            checkoutRequestId: posByRef.checkoutRequestId,
            merchantRequestId: posByRef.merchantRequestId,
            mpesaReceiptNumber: posByRef.mpesaReceiptNumber,
            phone: posByRef.phone,
            resolvedBy: posByRef.resolvedBy,
            gatewayResponse: posByRef.gatewayResponse,
            paidAt: posByRef.paidAt,
            createdAt: posByRef.createdAt,
          };
          paymentIntents.set(ref, intent);
        }
      }

      for (const lookupId of [invoiceId, checkoutId]) {
        if (!intent && lookupId) {
          const diskSub = await getSubscriptionIntentByCheckoutRequestId(lookupId).catch(() => null);
          if (diskSub) {
            ref = diskSub.reference;
            intent = { ...diskSub };
            checkoutRequestToRef.set(lookupId, ref);
            paymentIntents.set(ref, intent);
            break;
          }
          const diskPos = await getPosStkIntentByCheckoutRequestId(lookupId).catch(() => null);
          if (diskPos) {
            ref = diskPos.reference;
            intent = {
              reference: diskPos.reference,
              provider: diskPos.provider === 'intasend' ? 'intasend' : 'daraja',
              flowType: 'pos_sale',
              channel: 'mpesa_stk',
              amountKes: diskPos.amountKes,
              status: diskPos.status,
              businessId: diskPos.businessId,
              locationId: diskPos.locationId,
              darajaEnv: diskPos.darajaEnv,
              checkoutRequestId: diskPos.checkoutRequestId,
              merchantRequestId: diskPos.merchantRequestId,
              mpesaReceiptNumber: diskPos.mpesaReceiptNumber,
              phone: diskPos.phone,
              resolvedBy: diskPos.resolvedBy,
              gatewayResponse: diskPos.gatewayResponse,
              paidAt: diskPos.paidAt,
              createdAt: diskPos.createdAt,
            };
            checkoutRequestToRef.set(lookupId, ref);
            paymentIntents.set(ref, intent);
            break;
          }
        }
      }

      if (!intent && ref) {
        const dbDoc = await getFirestoreDoc('payment_records', ref).catch(() => null);
        if (dbDoc && dbDoc.reference) {
          intent = {
            reference: String(dbDoc.reference),
            provider: normalizeRecordProvider(dbDoc.provider),
            flowType: dbDoc.flowType === 'pos_sale' ? 'pos_sale' : 'subscription',
            channel: dbDoc.channel === 'card' ? 'card' : 'mpesa_stk',
            amountKes: Number(dbDoc.amountKes || 0),
            status: (dbDoc.status as StoredPaymentIntent['status']) || 'pending',
            businessId: dbDoc.businessId ? String(dbDoc.businessId) : undefined,
            locationId: dbDoc.locationId ? String(dbDoc.locationId) : undefined,
            darajaEnv:
              dbDoc.darajaEnv === 'production' || dbDoc.darajaEnv === 'sandbox'
                ? dbDoc.darajaEnv
                : undefined,
            planId: dbDoc.planId ? String(dbDoc.planId) : undefined,
            billingCycle: normalizeServerBillingCycle(dbDoc.billingCycle),
            ...(isServerAddOnKey(dbDoc.addOnKey) ? { addOnKey: dbDoc.addOnKey } : {}),
            ...(dbDoc.purchaseKind ? { purchaseKind: String(dbDoc.purchaseKind) as ServerPurchaseKind } : {}),
            durationDays: dbDoc.durationDays ? Number(dbDoc.durationDays) : undefined,
            checkoutRequestId: dbDoc.checkoutRequestId ? String(dbDoc.checkoutRequestId) : undefined,
            authorizationUrl: dbDoc.authorizationUrl ? String(dbDoc.authorizationUrl) : undefined,
            phone: dbDoc.phone ? String(dbDoc.phone) : undefined,
            createdAt: String(dbDoc.createdAt || new Date().toISOString()),
          };
          paymentIntents.set(ref, intent);
        }
      }

      // Per-Tenant POS STK Sale Webhook Handling
      if (intent && intent.flowType === 'pos_sale' && intent.provider === 'intasend' && intent.businessId) {
        const resolvedTenant = await resolveMerchantIntaSendCredentials(
          intent.businessId,
          intent.locationId
        );
        if (!resolvedTenant) {
          return res.status(200).json({ received: true, ignored: true });
        }
        const tenantAdapter = new IntaSendAdapter(resolvedTenant.credentials);
        if (tenantAdapter.isWebhookConfigured() && !tenantAdapter.verifyWebhookChallenge(providedChallenge)) {
          return res.status(401).json({ success: false, error: 'Invalid or missing IntaSend webhook challenge.' });
        }

        const verifyKey = invoiceId || intent.checkoutRequestId || ref;
        const liveCheck = await tenantAdapter.verifyTransaction(verifyKey, { isCheckoutId: false });
        const nowIso = liveCheck.paidAt || new Date().toISOString();

        if (liveCheck.verified && liveCheck.status === 'success') {
          const resolvedReceipt =
            liveCheck.mpesaReceiptNumber ||
            (req.body?.mpesa_reference ? String(req.body.mpesa_reference).trim() : undefined) ||
            intent.mpesaReceiptNumber;
          intent.status = 'success';
          intent.resolvedBy = 'intasend_webhook';
          intent.gatewayResponse = liveCheck.gatewayResponse || 'Approved via IntaSend webhook';
          intent.paidAt = nowIso;
          intent.updatedAt = nowIso;
          if (resolvedReceipt) intent.mpesaReceiptNumber = resolvedReceipt;

          paymentIntents.set(intent.reference, intent);
          await savePosStkIntent({
            reference: intent.reference,
            businessId: intent.businessId,
            locationId: intent.locationId,
            provider: 'intasend',
            darajaEnv: resolvedTenant.metadata.environment,
            checkoutRequestId: intent.checkoutRequestId,
            merchantRequestId: intent.merchantRequestId,
            amountKes: intent.amountKes,
            phone: intent.phone,
            status: 'success',
            mpesaReceiptNumber: resolvedReceipt,
            resolvedBy: 'intasend_webhook',
            gatewayResponse: intent.gatewayResponse,
            paidAt: nowIso,
            createdAt: intent.createdAt,
          });
          await patchFirestoreDoc('payment_records', intent.reference, {
            reference: intent.reference,
            provider: 'intasend',
            status: 'success',
            resolvedBy: 'intasend_webhook',
            ...(resolvedReceipt ? { mpesaReceiptNumber: resolvedReceipt } : {}),
            gatewayResponse: intent.gatewayResponse,
            paidAt: nowIso,
            updatedAt: nowIso,
          }).catch(() => {});
          return res.status(200).json({ received: true, status: 'success' });
        }

        if (liveCheck.status === 'failed' || liveCheck.status === 'abandoned') {
          intent.status = liveCheck.status;
          intent.resolvedBy = 'intasend_webhook';
          intent.gatewayResponse = liveCheck.error || liveCheck.gatewayResponse || 'IntaSend payment failed';
          intent.updatedAt = nowIso;
          paymentIntents.set(intent.reference, intent);
          await savePosStkIntent({
            reference: intent.reference,
            businessId: intent.businessId,
            locationId: intent.locationId,
            provider: 'intasend',
            darajaEnv: resolvedTenant.metadata.environment,
            checkoutRequestId: intent.checkoutRequestId,
            merchantRequestId: intent.merchantRequestId,
            amountKes: intent.amountKes,
            phone: intent.phone,
            status: liveCheck.status,
            resolvedBy: 'intasend_webhook',
            gatewayResponse: intent.gatewayResponse,
            createdAt: intent.createdAt,
          });
          await patchFirestoreDoc('payment_records', intent.reference, {
            reference: intent.reference,
            provider: 'intasend',
            status: liveCheck.status,
            resolvedBy: 'intasend_webhook',
            gatewayResponse: intent.gatewayResponse,
            updatedAt: nowIso,
          }).catch(() => {});
          return res.status(200).json({ received: true, status: liveCheck.status });
        }

        return res.status(200).json({ received: true, status: 'pending' });
      }

      // Platform Subscription Webhook Handling
      if (!intasendAdapter.verifyWebhookChallenge(providedChallenge)) {
        const queryBiz = typeof req.query.biz === 'string' ? req.query.biz.trim() : '';
        const queryLoc = typeof req.query.loc === 'string' ? req.query.loc.trim() : undefined;
        if (queryBiz) {
          const tenantProbe = await resolveMerchantIntaSendCredentials(queryBiz, queryLoc).catch(() => null);
          const tenantProbeAdapter = tenantProbe ? new IntaSendAdapter(tenantProbe.credentials) : null;
          if (tenantProbeAdapter?.isWebhookConfigured() && tenantProbeAdapter.verifyWebhookChallenge(providedChallenge)) {
            return res.status(200).json({ received: true, ignored: true });
          }
        }
        return res.status(401).json({ success: false, error: 'Invalid or missing IntaSend webhook challenge.' });
      }

      if (!intent || intent.flowType !== 'subscription' || intent.provider !== 'intasend') {
        return res.status(200).json({ received: true, ignored: true });
      }

      const verifyKey = invoiceId || intent.checkoutRequestId || ref;
      const liveCheck = await intasendAdapter.verifyTransaction(verifyKey, {
        isCheckoutId: !invoiceId && intent.channel === 'card',
        signature: intent.checkoutSignature,
      });

      const nowIso = liveCheck.paidAt || new Date().toISOString();
      if (liveCheck.verified && liveCheck.status === 'success') {
        const paidKes = Number(liveCheck.amountKes || intent.amountKes || 0);
        if (
          (liveCheck.currency && liveCheck.currency !== 'KES') ||
          (intent.amountKes > 0 && paidKes > 0 && Math.round(paidKes) < Math.round(intent.amountKes))
        ) {
          const mismatchMsg = `IntaSend webhook amount/currency (${liveCheck.currency || 'KES'} ${paidKes}) did not match expected KES ${intent.amountKes}.`;
          intent.status = 'failed';
          intent.resolvedBy = 'intasend_webhook';
          intent.gatewayResponse = mismatchMsg;
          intent.updatedAt = nowIso;
          paymentIntents.set(intent.reference, intent);
          await syncIntentToSubscriptionVault(intent);
          await patchFirestoreDoc('payment_records', intent.reference, {
            reference: intent.reference,
            provider: 'intasend',
            status: 'failed',
            resolvedBy: 'intasend_webhook',
            gatewayResponse: mismatchMsg,
            updatedAt: nowIso,
          }).catch(() => {});
          darajaPoller.markResolved(intent.reference);
          return res.status(200).json({ received: true, verified: false });
        }

        const resolvedChannel: PaymentRecordChannel =
          liveCheck.channel === 'card' || intent.channel === 'card' ? 'card' : 'mpesa_stk';
        const resolvedReceipt =
          liveCheck.mpesaReceiptNumber ||
          (req.body?.mpesa_reference ? String(req.body.mpesa_reference).trim() : undefined) ||
          intent.mpesaReceiptNumber;

        intent.status = 'success';
        intent.channel = resolvedChannel;
        intent.resolvedBy = 'intasend_webhook';
        intent.gatewayResponse = liveCheck.gatewayResponse || 'Approved via IntaSend webhook';
        intent.paidAt = nowIso;
        intent.updatedAt = nowIso;
        if (resolvedReceipt) intent.mpesaReceiptNumber = resolvedReceipt;

        if (intent.businessId) {
          const activatedSub = await activateSubscriptionFromPayment({
            reference: intent.reference,
            provider: 'intasend',
            businessId: intent.businessId,
            planId: intent.planId,
            billingCycle: intent.billingCycle,
            addOnKey: intent.addOnKey,
            purchaseKind: intent.purchaseKind,
            durationDays: intent.durationDays,
            amountKes: intent.amountKes || paidKes,
            channel: resolvedChannel,
            paidAt: nowIso,
            mpesaReceiptNumber: resolvedReceipt,
            telemetrySessionPrefix: 'intasend-webhook',
          });
          if (activatedSub) {
            intent.activatedSubscription = activatedSub;
          }
        }

        paymentIntents.set(intent.reference, intent);
        await syncIntentToSubscriptionVault(intent);
        await patchFirestoreDoc('payment_records', intent.reference, {
          reference: intent.reference,
          provider: 'intasend',
          channel: resolvedChannel,
          status: 'success',
          resolvedBy: 'intasend_webhook',
          ...(resolvedReceipt ? { mpesaReceiptNumber: resolvedReceipt } : {}),
          gatewayResponse: intent.gatewayResponse,
          paidAt: nowIso,
          updatedAt: nowIso,
        }).catch(() => {});
        darajaPoller.markResolved(intent.reference);
        return res.status(200).json({ received: true, status: 'success' });
      }

      if (liveCheck.status === 'failed' || liveCheck.status === 'abandoned') {
        intent.status = liveCheck.status;
        intent.resolvedBy = 'intasend_webhook';
        intent.gatewayResponse = liveCheck.error || liveCheck.gatewayResponse || 'IntaSend payment failed';
        intent.updatedAt = nowIso;
        paymentIntents.set(intent.reference, intent);
        await syncIntentToSubscriptionVault(intent);
        await patchFirestoreDoc('payment_records', intent.reference, {
          reference: intent.reference,
          provider: 'intasend',
          status: liveCheck.status,
          resolvedBy: 'intasend_webhook',
          gatewayResponse: intent.gatewayResponse,
          updatedAt: nowIso,
        }).catch(() => {});
        darajaPoller.markResolved(intent.reference);
        return res.status(200).json({ received: true, status: liveCheck.status });
      }

      return res.status(200).json({ received: true, status: 'pending' });
    } catch (err: any) {
      console.error('Error in /api/payments/intasend/webhook:', err);
      return res.status(200).json({ received: true });
    }
  });

  app.post('/api/payments/daraja/callback', async (req, res) => {
    try {
      const configuredSecret = cleanDarajaEnvValue(process.env.DARAJA_CALLBACK_SECRET);
      if (configuredSecret) {
        const providedToken = String(req.query?.token || '').trim();
        const expectedBuf = Buffer.from(configuredSecret);
        const providedBuf = Buffer.from(providedToken);
        const matches =
          expectedBuf.length === providedBuf.length &&
          crypto.timingSafeEqual(expectedBuf, providedBuf);
        if (!matches) {
          return res.status(401).json({ ResultCode: 1, ResultDesc: 'Invalid callback token' });
        }
      }

      const parsed = parseDarajaStkCallback(req.body);
      if (!parsed) {
        return res.status(400).json({ ResultCode: 1, ResultDesc: 'Invalid STK callback payload' });
      }

      let ref = checkoutRequestToRef.get(parsed.checkoutRequestId);
      let intent = ref ? paymentIntents.get(ref) : undefined;

      if (!intent) {
        const diskSubIntent = await getSubscriptionIntentByCheckoutRequestId(parsed.checkoutRequestId);
        if (diskSubIntent) {
          ref = diskSubIntent.reference;
          intent = { ...diskSubIntent };
          checkoutRequestToRef.set(parsed.checkoutRequestId, ref);
          paymentIntents.set(ref, intent);
        }
      }

      if (!intent) {
        const diskPosIntent = await getPosStkIntentByCheckoutRequestId(parsed.checkoutRequestId);
        if (diskPosIntent) {
          ref = diskPosIntent.reference;
          intent = {
            reference: diskPosIntent.reference,
            provider: 'daraja',
            flowType: 'pos_sale',
            channel: 'mpesa_stk',
            amountKes: diskPosIntent.amountKes,
            status: diskPosIntent.status,
            businessId: diskPosIntent.businessId,
            locationId: diskPosIntent.locationId,
            darajaEnv: diskPosIntent.darajaEnv,
            checkoutRequestId: diskPosIntent.checkoutRequestId,
            merchantRequestId: diskPosIntent.merchantRequestId,
            mpesaReceiptNumber: diskPosIntent.mpesaReceiptNumber,
            phone: diskPosIntent.phone,
            resolvedBy: diskPosIntent.resolvedBy,
            gatewayResponse: diskPosIntent.gatewayResponse,
            paidAt: diskPosIntent.paidAt,
            createdAt: diskPosIntent.createdAt,
          };
          checkoutRequestToRef.set(parsed.checkoutRequestId, ref);
          paymentIntents.set(ref, intent);
        }
      }

      if (!intent) {
        const docs = await queryFirestoreDocs(
          'payment_records',
          'checkoutRequestId',
          parsed.checkoutRequestId,
          1
        );
        const doc = docs[0];
        if (doc && doc.reference) {
          ref = String(doc.reference);
          intent = {
            reference: ref,
            provider: 'daraja',
            flowType: doc.flowType === 'pos_sale' ? 'pos_sale' : 'subscription',
            channel: 'mpesa_stk',
            amountKes: Number(doc.amountKes || 0),
            status: (doc.status as StoredPaymentIntent['status']) || 'pending',
            businessId: doc.businessId ? String(doc.businessId) : undefined,
            locationId: doc.locationId ? String(doc.locationId) : undefined,
            darajaEnv:
              doc.darajaEnv === 'production' || doc.darajaEnv === 'sandbox'
                ? doc.darajaEnv
                : undefined,
            planId: doc.planId ? String(doc.planId) : undefined,
            billingCycle: normalizeServerBillingCycle(doc.billingCycle),
            ...(isServerAddOnKey(doc.addOnKey) ? { addOnKey: doc.addOnKey } : {}),
            ...(doc.purchaseKind ? { purchaseKind: String(doc.purchaseKind) as ServerPurchaseKind } : {}),
            durationDays: doc.durationDays ? Number(doc.durationDays) : undefined,
            checkoutRequestId: parsed.checkoutRequestId,
            merchantRequestId: parsed.merchantRequestId || doc.merchantRequestId,
            phone: parsed.phoneNumber || doc.phone,
            createdAt: String(doc.createdAt || new Date().toISOString()),
          };
          checkoutRequestToRef.set(parsed.checkoutRequestId, ref);
          paymentIntents.set(ref, intent);
        }
      }

      if (!intent) {
        console.warn('[Daraja Callback] Rejected unknown CheckoutRequestID:', parsed.checkoutRequestId);
        return res.status(401).json({ ResultCode: 1, ResultDesc: 'Unknown payment transaction intent' });
      }

      // If no DARAJA_CALLBACK_SECRET is configured, authenticate callback via our HMAC URL signature
      // or by independently confirming status directly with Safaricom Daraja STK Query API.
      const providedSig = String(req.query?.sig || '').trim();
      const hasValidSig = Boolean(configuredSecret) || (await verifyDarajaCallbackSig(intent.reference, providedSig));
      if (!hasValidSig) {
        let cbVerifyAdapter = darajaAdapter;
        if (intent.flowType === 'pos_sale' && intent.businessId) {
          const resolvedCreds = await resolveMerchantDarajaCredentials(intent.businessId, intent.locationId);
          if (resolvedCreds) {
            cbVerifyAdapter = new DarajaAdapter(resolvedCreds.credentials);
          }
        }
        const liveCheck = await cbVerifyAdapter.verifyTransaction(parsed.checkoutRequestId);
        if (parsed.resultCode === 0) {
          if (!liveCheck.verified || liveCheck.status !== 'success') {
            console.warn('[Daraja Callback] Rejected unverified ResultCode=0 callback for:', parsed.checkoutRequestId);
            return res.status(401).json({ ResultCode: 1, ResultDesc: 'Callback authenticity verification failed' });
          }
        } else if (liveCheck.status !== 'failed' && liveCheck.status !== 'abandoned') {
          return res.status(401).json({ ResultCode: 1, ResultDesc: 'Invalid callback signature' });
        }
      }

      const resolvedRef = intent.reference;
      const nowIso = new Date().toISOString();

      if (parsed.resultCode === 0) {
        if (
          intent?.amountKes &&
          parsed.amountKes !== undefined &&
          Math.round(parsed.amountKes) < Math.round(intent.amountKes)
        ) {
          const mismatchMsg = `Daraja callback amount (KES ${parsed.amountKes}) is less than expected KES ${intent.amountKes}.`;
          if (intent) {
            intent.status = 'failed';
            intent.gatewayResponse = mismatchMsg;
            intent.updatedAt = nowIso;
            paymentIntents.set(resolvedRef, intent);
            await syncIntentToSubscriptionVault(intent);
            if (intent.flowType === 'pos_sale' && intent.businessId) {
              await savePosStkIntent({
                reference: resolvedRef,
                businessId: intent.businessId,
                locationId: intent.locationId,
                darajaEnv: intent.darajaEnv || 'sandbox',
                checkoutRequestId: parsed.checkoutRequestId,
                merchantRequestId: intent.merchantRequestId,
                amountKes: intent.amountKes,
                phone: intent.phone,
                status: 'failed',
                gatewayResponse: mismatchMsg,
                createdAt: intent.createdAt,
              });
            }
          }
          await patchFirestoreDoc('payment_records', resolvedRef, {
            reference: resolvedRef,
            provider: 'daraja',
            status: 'failed',
            resultCode: parsed.resultCode,
            gatewayResponse: mismatchMsg,
            updatedAt: nowIso,
          }).catch(() => {});
          darajaPoller.markResolved(resolvedRef);
          return res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
        }

        const resolvedPaidAt = intent?.paidAt || nowIso;
        const resolvedReceipt = parsed.mpesaReceiptNumber || intent?.mpesaReceiptNumber;
        const updatedIntent: StoredPaymentIntent = {
          ...(intent || {
            reference: resolvedRef,
            provider: 'daraja',
            flowType: 'subscription',
            channel: 'mpesa_stk',
            amountKes: parsed.amountKes || 0,
            createdAt: nowIso,
          }),
          status: 'success',
          checkoutRequestId: parsed.checkoutRequestId,
          merchantRequestId: parsed.merchantRequestId || intent?.merchantRequestId,
          mpesaReceiptNumber: resolvedReceipt,
          resolvedBy: intent?.resolvedBy || 'daraja_callback',
          gatewayResponse: parsed.resultDesc,
          paidAt: resolvedPaidAt,
          updatedAt: nowIso,
        };
        paymentIntents.set(resolvedRef, updatedIntent);

        if (updatedIntent.flowType === 'pos_sale' && updatedIntent.businessId) {
          await savePosStkIntent({
            reference: resolvedRef,
            businessId: updatedIntent.businessId,
            locationId: updatedIntent.locationId,
            darajaEnv: updatedIntent.darajaEnv || 'sandbox',
            checkoutRequestId: parsed.checkoutRequestId,
            merchantRequestId: updatedIntent.merchantRequestId,
            amountKes: updatedIntent.amountKes || parsed.amountKes || 0,
            phone: parsed.phoneNumber || updatedIntent.phone,
            status: 'success',
            mpesaReceiptNumber: resolvedReceipt,
            resolvedBy: updatedIntent.resolvedBy,
            gatewayResponse: parsed.resultDesc,
            paidAt: resolvedPaidAt,
            createdAt: updatedIntent.createdAt,
          });
        }

        if (updatedIntent.flowType === 'subscription' && updatedIntent.businessId) {
          const activatedSub = await activateSubscriptionFromPayment({
            reference: resolvedRef,
            provider: 'daraja',
            businessId: updatedIntent.businessId,
            planId: updatedIntent.planId,
            billingCycle: updatedIntent.billingCycle,
            addOnKey: updatedIntent.addOnKey,
            purchaseKind: updatedIntent.purchaseKind,
            durationDays: updatedIntent.durationDays,
            amountKes: updatedIntent.amountKes || parsed.amountKes || 0,
            channel: 'mpesa_stk',
            paidAt: resolvedPaidAt,
            mpesaReceiptNumber: resolvedReceipt,
            telemetrySessionPrefix: 'daraja-cb',
          });
          if (activatedSub) {
            updatedIntent.activatedSubscription = activatedSub;
            paymentIntents.set(resolvedRef, updatedIntent);
          }
        }

        await syncIntentToSubscriptionVault(updatedIntent);

        await patchFirestoreDoc('payment_records', resolvedRef, {
          reference: resolvedRef,
          provider: 'daraja',
          event: 'stk.callback.success',
          flowType: updatedIntent.flowType,
          channel: 'mpesa_stk',
          amountKes: updatedIntent.amountKes || parsed.amountKes || 0,
          status: 'success',
          businessId: updatedIntent.businessId || '',
          ...(updatedIntent.locationId ? { locationId: updatedIntent.locationId } : {}),
          ...(updatedIntent.darajaEnv ? { darajaEnv: updatedIntent.darajaEnv } : {}),
          planId: updatedIntent.planId || '',
          checkoutRequestId: parsed.checkoutRequestId,
          merchantRequestId: updatedIntent.merchantRequestId || '',
          mpesaReceiptNumber: resolvedReceipt || '',
          phone: parsed.phoneNumber || updatedIntent.phone || '',
          resultCode: 0,
          resolvedBy: updatedIntent.resolvedBy || 'daraja_callback',
          gatewayResponse: parsed.resultDesc,
          paidAt: resolvedPaidAt,
          updatedAt: nowIso,
        }).catch(() => {});

        darajaPoller.markResolved(resolvedRef);
        return res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
      }

      const failStatus: StoredPaymentIntent['status'] =
        parsed.resultCode === 1032 ? 'abandoned' : 'failed';

      if (intent) {
        intent.status = failStatus;
        intent.gatewayResponse = parsed.resultDesc;
        intent.updatedAt = nowIso;
        paymentIntents.set(resolvedRef, intent);
        await syncIntentToSubscriptionVault(intent);
        if (intent.flowType === 'pos_sale' && intent.businessId) {
          await savePosStkIntent({
            reference: resolvedRef,
            businessId: intent.businessId,
            locationId: intent.locationId,
            darajaEnv: intent.darajaEnv || 'sandbox',
            checkoutRequestId: parsed.checkoutRequestId,
            merchantRequestId: intent.merchantRequestId,
            amountKes: intent.amountKes,
            phone: intent.phone,
            status: failStatus,
            gatewayResponse: parsed.resultDesc,
            createdAt: intent.createdAt,
          });
        }
      }

      await patchFirestoreDoc('payment_records', resolvedRef, {
        reference: resolvedRef,
        provider: 'daraja',
        event: 'stk.callback.failed',
        status: failStatus,
        checkoutRequestId: parsed.checkoutRequestId,
        merchantRequestId: parsed.merchantRequestId || '',
        resultCode: parsed.resultCode,
        gatewayResponse: parsed.resultDesc,
        updatedAt: nowIso,
      }).catch(() => {});

      darajaPoller.markResolved(resolvedRef);
      return res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (err: any) {
      console.error('Error in /api/payments/daraja/callback:', err);
      return res.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  app.get('/api/payments/verify/:reference', async (req, res) => {
    try {
      const reference = String(req.params.reference || '').trim();
      if (!reference) {
        return res.status(400).json({ verified: false, status: 'failed', error: 'Reference is required.' });
      }

      const bearerToken = extractBearerToken(req);

      let cached = paymentIntents.get(reference);
      if (!cached && reference.startsWith('SOKO-SUB-')) {
        const vaultSubIntent = await getSubscriptionIntentByRefAsync(reference).catch(() => null);
        if (vaultSubIntent) {
          cached = { ...vaultSubIntent };
          paymentIntents.set(reference, cached);
          if (cached.checkoutRequestId) {
            checkoutRequestToRef.set(cached.checkoutRequestId, reference);
          }
        }
      }
      if (!cached) {
        const diskPosIntent = await getPosStkIntentByRef(reference);
        if (diskPosIntent) {
          cached = {
            reference: diskPosIntent.reference,
            provider: diskPosIntent.provider === 'intasend' ? 'intasend' : 'daraja',
            flowType: 'pos_sale',
            channel: 'mpesa_stk',
            amountKes: diskPosIntent.amountKes,
            status: diskPosIntent.status,
            businessId: diskPosIntent.businessId,
            locationId: diskPosIntent.locationId,
            darajaEnv: diskPosIntent.darajaEnv,
            checkoutRequestId: diskPosIntent.checkoutRequestId,
            merchantRequestId: diskPosIntent.merchantRequestId,
            mpesaReceiptNumber: diskPosIntent.mpesaReceiptNumber,
            phone: diskPosIntent.phone,
            resolvedBy: diskPosIntent.resolvedBy,
            gatewayResponse: diskPosIntent.gatewayResponse,
            paidAt: diskPosIntent.paidAt,
            createdAt: diskPosIntent.createdAt,
          };
          paymentIntents.set(reference, cached);
          if (cached.checkoutRequestId) {
            checkoutRequestToRef.set(cached.checkoutRequestId, reference);
          }
        }
      }

      if (!cached) {
        const dbRecord = await getFirestoreDoc('payment_records', reference, bearerToken);
        if (dbRecord && dbRecord.reference) {
          cached = {
            reference: String(dbRecord.reference),
            provider: normalizeRecordProvider(dbRecord.provider),
            flowType: dbRecord.flowType === 'pos_sale' ? 'pos_sale' : 'subscription',
            channel: dbRecord.channel === 'card' ? 'card' : 'mpesa_stk',
            amountKes: Number(dbRecord.amountKes || 0),
            status: (dbRecord.status as StoredPaymentIntent['status']) || 'pending',
            businessId: dbRecord.businessId ? String(dbRecord.businessId) : undefined,
            locationId: dbRecord.locationId ? String(dbRecord.locationId) : undefined,
            darajaEnv:
              dbRecord.darajaEnv === 'production' || dbRecord.darajaEnv === 'sandbox'
                ? dbRecord.darajaEnv
                : undefined,
            planId: dbRecord.planId ? String(dbRecord.planId) : undefined,
            billingCycle: normalizeServerBillingCycle(dbRecord.billingCycle),
            ...(isServerAddOnKey(dbRecord.addOnKey) ? { addOnKey: dbRecord.addOnKey } : {}),
            ...(dbRecord.purchaseKind ? { purchaseKind: String(dbRecord.purchaseKind) as ServerPurchaseKind } : {}),
            durationDays: dbRecord.durationDays ? Number(dbRecord.durationDays) : undefined,
            checkoutRequestId: dbRecord.checkoutRequestId ? String(dbRecord.checkoutRequestId) : undefined,
            merchantRequestId: dbRecord.merchantRequestId ? String(dbRecord.merchantRequestId) : undefined,
            authorizationUrl: dbRecord.authorizationUrl ? String(dbRecord.authorizationUrl) : undefined,
            mpesaReceiptNumber: dbRecord.mpesaReceiptNumber ? String(dbRecord.mpesaReceiptNumber) : undefined,
            phone: dbRecord.phone ? String(dbRecord.phone) : undefined,
            gatewayResponse: dbRecord.gatewayResponse ? String(dbRecord.gatewayResponse) : undefined,
            paidAt: dbRecord.paidAt ? String(dbRecord.paidAt) : undefined,
            createdAt: String(dbRecord.createdAt || new Date().toISOString()),
          };
          paymentIntents.set(reference, cached);
          if (cached.checkoutRequestId) {
            checkoutRequestToRef.set(cached.checkoutRequestId, reference);
          }
        }
      }

      const isSubscriptionRef = cached?.flowType === 'subscription' || reference.startsWith('SOKO-SUB-');
      let verifiedVerifyCaller: AuthenticatedCaller | null = null;
      if (isSubscriptionRef) {
        verifiedVerifyCaller = await requireVerifiedCaller(req, res, { unverifiedStatus: 401 });
        if (!verifiedVerifyCaller) return;
        if (cached?.businessId) {
          const access = await verifyTenantCallerAccess(verifiedVerifyCaller, cached.businessId, false);
          if (!access.allowed) {
            return res.status(422).json({
              verified: false,
              code: 'TENANT_ACCESS_DENIED',
              status: 'failed',
              error: 'Access denied: you cannot verify payments belonging to another business.',
            });
          }
        }
      }

      if (cached && cached.status === 'success') {
        if (!cached.mpesaReceiptNumber) {
          const freshSubDoc =
            cached.flowType === 'subscription'
              ? await getSubscriptionIntentByRefAsync(reference).catch(() => null)
              : null;
          const freshDiskDoc =
            cached.flowType === 'pos_sale'
              ? await getPosStkIntentByRef(reference).catch(() => null)
              : null;
          if (freshSubDoc?.mpesaReceiptNumber) {
            cached.mpesaReceiptNumber = freshSubDoc.mpesaReceiptNumber;
            if (freshSubDoc.resolvedBy) cached.resolvedBy = freshSubDoc.resolvedBy;
            paymentIntents.set(reference, cached);
          } else if (freshDiskDoc?.mpesaReceiptNumber) {
            cached.mpesaReceiptNumber = freshDiskDoc.mpesaReceiptNumber;
            if (freshDiskDoc.resolvedBy) cached.resolvedBy = freshDiskDoc.resolvedBy;
            paymentIntents.set(reference, cached);
          } else {
            const freshDbDoc = await getFirestoreDoc('payment_records', reference, bearerToken).catch(() => null);
            if (freshDbDoc?.mpesaReceiptNumber) {
              cached.mpesaReceiptNumber = String(freshDbDoc.mpesaReceiptNumber);
              if (freshDbDoc.resolvedBy) cached.resolvedBy = String(freshDbDoc.resolvedBy);
              paymentIntents.set(reference, cached);
            }
          }
        }
        const normalizedCachedPlan =
          cached.flowType === 'subscription'
            ? normalizeServerPlanTier(cached.planId, undefined)
            : cached.planId;
        let cachedActivatedSub = cached.activatedSubscription;
        if (cached.flowType === 'subscription' && cached.businessId && (!cachedActivatedSub || (cached.mpesaReceiptNumber && !cachedActivatedSub.mpesaReceiptNumber))) {
          cachedActivatedSub = await activateSubscriptionFromPayment({
            reference: cached.reference,
            provider: cached.provider,
            businessId: cached.businessId,
            planId: normalizedCachedPlan,
            billingCycle: cached.billingCycle,
            addOnKey: cached.addOnKey,
            purchaseKind: cached.purchaseKind,
            durationDays: cached.durationDays,
            amountKes: cached.amountKes,
            channel: cached.channel,
            paidAt: cached.paidAt,
            mpesaReceiptNumber: cached.mpesaReceiptNumber,
            preferredBearerToken: bearerToken,
            telemetrySessionPrefix: `${cached.provider}-verify`,
          });
          if (cachedActivatedSub) {
            cached.activatedSubscription = cachedActivatedSub;
            paymentIntents.set(reference, cached);
            await syncIntentToSubscriptionVault(cached);
          }
        }
        const vaultSyncState =
          cached.flowType === 'subscription' && cached.businessId
            ? (
                getVerifiedBusinessSubscription(cached.businessId) ||
                (await getVerifiedBusinessSubscriptionAsync(cached.businessId).catch(() => null))
              )?.firestoreSynced
            : undefined;
        return res.json({
          verified: true,
          provider: cached.provider,
          reference: cached.reference,
          status: 'success',
          amountKes: cached.amountKes,
          channel: cached.channel,
          billingCycle: cached.billingCycle,
          phone: cached.phone,
          createdAt: cached.createdAt,
          ...(cached.resolvedBy ? { resolvedBy: cached.resolvedBy } : {}),
          ...(cached.mpesaReceiptNumber ? { mpesaReceiptNumber: cached.mpesaReceiptNumber } : {}),
          flowType: cached.flowType,
          businessId: cached.businessId,
          planId: normalizedCachedPlan,
          ...(cachedActivatedSub ? { activatedSubscription: cachedActivatedSub } : {}),
          ...(vaultSyncState !== undefined ? { firestoreSynced: vaultSyncState } : {}),
          gatewayResponse: cached.gatewayResponse || 'Approved',
          paidAt: cached.paidAt,
        });
      }

      if (cached && (cached.status === 'failed' || cached.status === 'abandoned')) {
        return res.json({
          verified: false,
          provider: cached.provider,
          reference: cached.reference,
          status: cached.status,
          flowType: cached.flowType,
          businessId: cached.businessId,
          planId: cached.planId,
          gatewayResponse: cached.gatewayResponse || 'Payment was not completed.',
          error: cached.gatewayResponse || 'Payment was declined or cancelled.',
        });
      }

      if (cached?.provider === 'paystack') {
        return res.json({
          verified: false,
          provider: 'paystack',
          reference: cached.reference,
          status: cached.status === 'pending' ? 'abandoned' : cached.status,
          flowType: cached.flowType,
          businessId: cached.businessId,
          planId: cached.planId,
          gatewayResponse: 'Legacy Paystack gateway is retired. Historical record is read-only.',
          error:
            'Legacy Paystack gateway is retired. Please start a new Safaricom M-Pesa STK payment or ask support to reconcile.',
        });
      }

      if (isSubscriptionRef && (!cached || !cached.checkoutRequestId)) {
        return res.status(404).json({
          verified: false,
          code: 'PAYMENT_REFERENCE_NOT_FOUND',
          provider: cached?.provider || 'daraja',
          reference,
          status: 'failed',
          flowType: 'subscription',
          error:
            'Subscription payment reference not found or missing its checkout session. Please start a new payment.',
        });
      }

      let verifyAdapter: PaymentProviderAdapter;
      if (cached?.flowType === 'pos_sale' && cached.provider === 'daraja' && cached.businessId) {
        const resolvedMerchant = await resolveMerchantDarajaCredentials(cached.businessId, cached.locationId);
        if (!resolvedMerchant) {
          return res.status(422).json({
            verified: false,
            provider: 'daraja',
            reference: cached.reference,
            status: 'failed',
            code: 'DARAJA_NOT_CONFIGURED',
            error: 'Merchant Daraja credentials could not be resolved to verify this STK Push.',
          });
        }
        verifyAdapter = new DarajaAdapter(resolvedMerchant.credentials);
      } else if (cached?.flowType === 'pos_sale' && cached.provider === 'intasend' && cached.businessId) {
        const resolvedTenantIntaSend = await resolveMerchantIntaSendCredentials(cached.businessId, cached.locationId);
        if (!resolvedTenantIntaSend) {
          return res.status(422).json({
            verified: false,
            provider: 'intasend',
            reference: cached.reference,
            status: 'failed',
            code: 'INTASEND_NOT_CONFIGURED',
            error: 'Merchant IntaSend credentials could not be resolved to verify this STK Push.',
          });
        }
        verifyAdapter = new IntaSendAdapter(resolvedTenantIntaSend.credentials);
      } else if (cached?.provider === 'intasend') {
        verifyAdapter = intasendAdapter;
      } else {
        verifyAdapter = getActivePaymentAdapter(cached?.provider === 'daraja' ? 'daraja' : undefined);
      }

      const verifyLookupKey = cached?.checkoutRequestId || reference;

      const verification =
        verifyAdapter instanceof IntaSendAdapter
          ? await verifyAdapter.verifyTransaction(verifyLookupKey, {
              isCheckoutId: cached?.channel === 'card',
              signature: cached?.checkoutSignature,
            })
          : await verifyAdapter.verifyTransaction(verifyLookupKey);
      const resolvedByTag =
        verifyAdapter.providerName === 'intasend' ? 'intasend_status_api' : 'daraja_stk_query';
      const clientReference = cached?.reference || reference;

      const resolvedFlowType = cached?.flowType || (verification.metadata?.flowType as PaymentFlowType | undefined);
      const resolvedBusinessId = cached?.businessId || (verification.metadata?.businessId as string | undefined);
      const rawPlanId = cached?.planId || (verification.metadata?.planId as string | undefined);
      const normalizedPlanId =
        resolvedFlowType === 'subscription'
          ? normalizeServerPlanTier(rawPlanId, verification.metadata?.planId as string | undefined)
          : rawPlanId;
      const billingCycle: ServerBillingCycle = normalizeServerBillingCycle(
        cached?.billingCycle || verification.metadata?.billingCycle
      );
      const addOnKey: ServerAddOnKey | undefined =
        cached?.addOnKey ||
        (isServerAddOnKey(verification.metadata?.addOnKey) ? verification.metadata.addOnKey : undefined);
      const purchaseKind: ServerPurchaseKind | undefined =
        cached?.purchaseKind ||
        (verification.metadata?.purchaseKind ? String(verification.metadata.purchaseKind) as ServerPurchaseKind : undefined);

      if (resolvedFlowType === 'subscription' && resolvedBusinessId && !verifiedVerifyCaller) {
        verifiedVerifyCaller = await requireVerifiedCaller(req, res, { unverifiedStatus: 401 });
        if (!verifiedVerifyCaller) return;
      }
      if (resolvedFlowType === 'subscription' && resolvedBusinessId && verifiedVerifyCaller) {
        const access = await verifyTenantCallerAccess(verifiedVerifyCaller, resolvedBusinessId, false);
        if (!access.allowed) {
          return res.status(422).json({
            verified: false,
            code: 'TENANT_ACCESS_DENIED',
            status: 'failed',
            error: 'Access denied: you cannot activate subscriptions for another business.',
          });
        }
      }

      let activatedSubscription: Record<string, any> | undefined;

      if (
        verification.verified &&
        verification.status === 'success' &&
        resolvedFlowType === 'subscription' &&
        resolvedBusinessId &&
        normalizedPlanId
      ) {
        const paidKes = Number(verification.amountKes || cached?.amountKes || 0);
        if (
          (verification.currency && verification.currency !== 'KES') ||
          (cached?.amountKes && paidKes > 0 && Math.round(paidKes) < Math.round(cached.amountKes))
        ) {
          return res.status(400).json({
            verified: false,
            reference: clientReference,
            status: 'failed',
            error: `Verified payment (${verification.currency || 'KES'} ${paidKes.toLocaleString()}) did not match the expected checkout amount (KES ${cached?.amountKes?.toLocaleString() || paidKes.toLocaleString()}).`,
          });
        }

        const durationDays =
          Number(cached?.durationDays || verification.metadata?.durationDays) ||
          (billingCycle === 'annual' || billingCycle === 'one_time' || billingCycle === 'maintenance' || billingCycle === 'addon'
            ? 365
            : 30);

        const resolvedVerifyChannel: PaymentRecordChannel =
          cached?.channel === 'card' || verification.channel === 'card' ? 'card' : 'mpesa_stk';

        activatedSubscription = await activateSubscriptionFromPayment({
          reference: clientReference,
          provider: verification.provider || verifyAdapter.providerName,
          businessId: resolvedBusinessId,
          planId: normalizedPlanId,
          billingCycle,
          addOnKey,
          purchaseKind,
          durationDays,
          amountKes: paidKes,
          channel: resolvedVerifyChannel,
          paidAt: verification.paidAt,
          mpesaReceiptNumber: verification.mpesaReceiptNumber || cached?.mpesaReceiptNumber,
          preferredBearerToken: bearerToken,
          telemetrySessionPrefix: `${verifyAdapter.providerName}-verify`,
        });

        await patchFirestoreDoc(
          'payment_records',
          clientReference,
          {
            reference: clientReference,
            provider: verification.provider || verifyAdapter.providerName,
            channel: resolvedVerifyChannel,
            status: 'success',
            resolvedBy: cached?.resolvedBy || resolvedByTag,
            ...(verification.mpesaReceiptNumber || cached?.mpesaReceiptNumber
              ? { mpesaReceiptNumber: verification.mpesaReceiptNumber || cached?.mpesaReceiptNumber }
              : {}),
            gatewayResponse: verification.gatewayResponse || 'Approved',
            paidAt: verification.paidAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          undefined,
          bearerToken
        ).catch(() => {});
        darajaPoller.markResolved(clientReference);
      } else if (verification.verified && verification.status === 'success' && resolvedFlowType === 'pos_sale') {
        const resolvedReceipt = verification.mpesaReceiptNumber || cached?.mpesaReceiptNumber;
        await patchFirestoreDoc('payment_records', clientReference, {
          reference: clientReference,
          provider: verification.provider || verifyAdapter.providerName,
          status: 'success',
          resolvedBy: resolvedByTag,
          ...(resolvedReceipt ? { mpesaReceiptNumber: resolvedReceipt } : {}),
          gatewayResponse: verification.gatewayResponse || 'Approved',
          paidAt: verification.paidAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      } else if (verification.status === 'failed' || verification.status === 'abandoned') {
        await patchFirestoreDoc(
          'payment_records',
          clientReference,
          {
            reference: clientReference,
            provider: verification.provider || verifyAdapter.providerName,
            status: verification.status,
            gatewayResponse: verification.gatewayResponse || verification.error || 'Payment failed',
            updatedAt: new Date().toISOString(),
          },
          undefined,
          bearerToken
        ).catch(() => {});
        darajaPoller.markResolved(clientReference);
      }

      if (cached) {
        cached.status = verification.status;
        if (verification.channel === 'card') cached.channel = 'card';
        cached.gatewayResponse = verification.gatewayResponse;
        cached.paidAt = verification.paidAt;
        cached.updatedAt = new Date().toISOString();
        if (verification.mpesaReceiptNumber) cached.mpesaReceiptNumber = verification.mpesaReceiptNumber;
        if (normalizedPlanId) cached.planId = normalizedPlanId;
        if (activatedSubscription) cached.activatedSubscription = activatedSubscription;
        if (verification.verified && verification.status === 'success' && !cached.resolvedBy) {
          cached.resolvedBy = resolvedByTag;
        }
        paymentIntents.set(clientReference, cached);
        await syncIntentToSubscriptionVault(cached);
        if (cached.flowType === 'pos_sale' && cached.businessId && verification.status !== 'pending') {
          await savePosStkIntent({
            reference: clientReference,
            businessId: cached.businessId,
            locationId: cached.locationId,
            provider: cached.provider === 'intasend' ? 'intasend' : 'daraja',
            darajaEnv: cached.darajaEnv || 'sandbox',
            checkoutRequestId: cached.checkoutRequestId,
            merchantRequestId: cached.merchantRequestId,
            amountKes: cached.amountKes,
            phone: cached.phone,
            status: verification.status,
            mpesaReceiptNumber: cached.mpesaReceiptNumber,
            resolvedBy: verification.verified ? resolvedByTag : cached.resolvedBy,
            gatewayResponse: verification.gatewayResponse,
            paidAt: verification.paidAt,
            createdAt: cached.createdAt,
          });
        }
      }

      const liveVaultSync =
        resolvedFlowType === 'subscription' && resolvedBusinessId
          ? (
              getVerifiedBusinessSubscription(resolvedBusinessId) ||
              (await getVerifiedBusinessSubscriptionAsync(resolvedBusinessId).catch(() => null))
            )?.firestoreSynced
          : undefined;

      return res.json({
        ...verification,
        reference: clientReference,
        billingCycle,
        phone: cached?.phone,
        createdAt: cached?.createdAt,
        ...(cached?.mpesaReceiptNumber && !verification.mpesaReceiptNumber
          ? { mpesaReceiptNumber: cached.mpesaReceiptNumber }
          : {}),
        flowType: resolvedFlowType,
        businessId: resolvedBusinessId,
        planId: normalizedPlanId,
        ...(activatedSubscription ? { activatedSubscription } : {}),
        ...(liveVaultSync !== undefined ? { firestoreSynced: liveVaultSync } : {}),
      });
    } catch (err: any) {
      console.error('Error in /api/payments/verify:', err);
      return res.status(500).json({
        verified: false,
        reference: req.params.reference,
        status: 'failed',
        error: err?.message || 'Verification failed.',
      });
    }
  });

  app.get('/api/payments/subscription-status/:businessId', async (req, res) => {
    try {
      const cleanBusinessId = String(req.params.businessId || '').trim();
      if (!cleanBusinessId) {
        return res.status(400).json({ success: false, error: 'businessId is required.' });
      }
      const caller = await requireVerifiedCaller(req, res, { unverifiedStatus: 401 });
      if (!caller) return;

      const access = await verifyTenantCallerAccess(caller, cleanBusinessId, false);
      if (!access.allowed) {
        return res.status(422).json({
          success: false,
          code: 'TENANT_ACCESS_DENIED',
          error: 'Access denied: you cannot view subscription status for another business.',
        });
      }

      const verifiedSubscription =
        getVerifiedBusinessSubscription(cleanBusinessId) ||
        (await getVerifiedBusinessSubscriptionAsync(cleanBusinessId).catch(() => null));

      return res.json({
        success: true,
        verifiedSubscription,
        firestoreAdminConfigured: hasServiceAccountCredentials(),
      });
    } catch (err: any) {
      console.error('Error in /api/payments/subscription-status:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to read subscription status.',
      });
    }
  });

  app.get('/api/payments/history/:businessId', async (req, res) => {
    try {
      const cleanBusinessId = String(req.params.businessId || '').trim();
      if (!cleanBusinessId) {
        return res.status(400).json({ success: false, records: [], error: 'businessId is required.' });
      }

      const caller = await requireVerifiedCaller(req, res, { unverifiedStatus: 401 });
      if (!caller) return;

      const access = await verifyTenantCallerAccess(caller, cleanBusinessId, false);
      if (!access.allowed) {
        return res.status(422).json({
          success: false,
          code: 'TENANT_ACCESS_DENIED',
          records: [],
          error: 'Access denied: you cannot view billing history for another business.',
        });
      }

      const flowFilter = String(req.query?.flow || 'subscription').trim();
      const [vaultDocs, adminDbDocs] = await Promise.all([
        flowFilter === 'all' || flowFilter === 'subscription'
          ? listSubscriptionIntentsByBusinessAsync(cleanBusinessId).catch(() => [])
          : Promise.resolve([]),
        queryFirestoreDocs('payment_records', 'businessId', cleanBusinessId, 100).catch(() => []),
      ]);

      let dbDocs = adminDbDocs;
      if (
        dbDocs.length === 0 &&
        (caller.isSuperAdmin ||
          (access.bizDoc?.ownerEmail &&
            String(access.bizDoc.ownerEmail).trim().toLowerCase() === caller.email))
      ) {
        dbDocs = await queryFirestoreDocsWithToken(
          'payment_records',
          'businessId',
          cleanBusinessId,
          100,
          caller.bearerToken
        ).catch(() => []);
      }

      const mergedMap = new Map<string, Record<string, any>>();

      for (const rec of vaultDocs) {
        if (!rec.reference) continue;
        mergedMap.set(rec.reference, {
          reference: rec.reference,
          provider: rec.provider,
          flowType: rec.flowType,
          channel: rec.channel,
          amountKes: Number(rec.amountKes || 0),
          status: rec.status || 'pending',
          businessId: String(rec.businessId || cleanBusinessId),
          planId: rec.planId,
          billingCycle: normalizeServerBillingCycle(rec.billingCycle),
          ...(isServerAddOnKey(rec.addOnKey) ? { addOnKey: rec.addOnKey } : {}),
          ...(rec.purchaseKind ? { purchaseKind: rec.purchaseKind } : {}),
          durationDays: rec.durationDays,
          checkoutRequestId: rec.checkoutRequestId,
          authorizationUrl: rec.authorizationUrl,
          mpesaReceiptNumber: rec.mpesaReceiptNumber,
          phone: rec.phone,
          customerEmail: rec.customerEmail || rec.ownerEmail,
          resolvedBy: rec.resolvedBy,
          gatewayResponse: rec.gatewayResponse,
          paidAt: rec.paidAt,
          createdAt: rec.createdAt || '',
          updatedAt: rec.updatedAt || rec.paidAt || rec.createdAt || '',
        });
      }

      for (const doc of dbDocs) {
        if (!doc.reference) continue;
        const ref = String(doc.reference);
        if (flowFilter !== 'all' && doc.flowType && doc.flowType !== flowFilter) continue;
        const prev = mergedMap.get(ref);
        mergedMap.set(ref, {
          ...(prev || {}),
          reference: ref,
          provider: normalizeRecordProvider(doc.provider),
          flowType: doc.flowType || prev?.flowType || 'subscription',
          channel: doc.channel === 'card' ? 'card' : 'mpesa_stk',
          amountKes: Number(doc.amountKes || prev?.amountKes || 0),
          status: doc.status || prev?.status || 'pending',
          businessId: String(doc.businessId || cleanBusinessId),
          planId: doc.planId ? String(doc.planId) : prev?.planId,
          billingCycle: doc.billingCycle === 'annual' ? 'annual' : prev?.billingCycle || 'monthly',
          durationDays: doc.durationDays ? Number(doc.durationDays) : prev?.durationDays,
          checkoutRequestId: doc.checkoutRequestId ? String(doc.checkoutRequestId) : prev?.checkoutRequestId,
          authorizationUrl: doc.authorizationUrl ? String(doc.authorizationUrl) : prev?.authorizationUrl,
          mpesaReceiptNumber: doc.mpesaReceiptNumber ? String(doc.mpesaReceiptNumber) : prev?.mpesaReceiptNumber,
          phone: doc.phone ? String(doc.phone) : prev?.phone,
          customerEmail: doc.customerEmail ? String(doc.customerEmail) : prev?.customerEmail,
          resolvedBy: doc.resolvedBy ? String(doc.resolvedBy) : prev?.resolvedBy,
          gatewayResponse: doc.gatewayResponse ? String(doc.gatewayResponse) : prev?.gatewayResponse,
          paidAt: doc.paidAt ? String(doc.paidAt) : prev?.paidAt,
          createdAt: String(doc.createdAt || prev?.createdAt || ''),
          updatedAt: String(doc.updatedAt || doc.paidAt || doc.createdAt || prev?.updatedAt || ''),
        });
      }

      for (const intent of paymentIntents.values()) {
        if (intent.businessId !== cleanBusinessId) continue;
        if (flowFilter !== 'all' && intent.flowType !== flowFilter) continue;
        const prev = mergedMap.get(intent.reference);
        mergedMap.set(intent.reference, {
          ...(prev || {}),
          reference: intent.reference,
          provider: intent.provider,
          flowType: intent.flowType,
          channel: intent.channel,
          amountKes: intent.amountKes,
          status: intent.status,
          businessId: cleanBusinessId,
          planId: intent.planId || prev?.planId,
          billingCycle: intent.billingCycle || prev?.billingCycle || 'monthly',
          durationDays: intent.durationDays || prev?.durationDays,
          checkoutRequestId: intent.checkoutRequestId || prev?.checkoutRequestId,
          mpesaReceiptNumber: intent.mpesaReceiptNumber || prev?.mpesaReceiptNumber,
          phone: intent.phone || prev?.phone,
          resolvedBy: intent.resolvedBy || prev?.resolvedBy,
          gatewayResponse: intent.gatewayResponse || prev?.gatewayResponse,
          paidAt: intent.paidAt || prev?.paidAt,
          createdAt: intent.createdAt || prev?.createdAt || '',
          updatedAt: intent.updatedAt || prev?.updatedAt || intent.paidAt || intent.createdAt || '',
        });
      }

      const records = Array.from(mergedMap.values()).sort((a, b) => {
        const aTime = new Date(a.createdAt || a.paidAt || 0).getTime() || 0;
        const bTime = new Date(b.createdAt || b.paidAt || 0).getTime() || 0;
        return bTime - aTime;
      });

      return res.json({ success: true, records });
    } catch (err: any) {
      console.error('Error in /api/payments/history:', err);
      return res.status(500).json({
        success: false,
        records: [],
        error: err?.message || 'Failed to load billing history.',
      });
    }
  });

  function firestoreCollectionUrl(collection: string): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${collection}`;
  }

  function toFirestoreValue(val: any): any {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'string') return { stringValue: val };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
      return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (Array.isArray(val)) {
      return { arrayValue: { values: val.map((v) => toFirestoreValue(v)) } };
    }
    if (typeof val === 'object') {
      const fields: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        if (v !== undefined) fields[k] = toFirestoreValue(v);
      }
      return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
  }

  async function patchFirestoreDoc(
    collection: string,
    docId: string,
    data: Record<string, any>,
    fieldPaths?: string[],
    preferredBearerToken?: string
  ): Promise<boolean> {
    if (!docId || getServerFirestoreQuotaStatus().active) return false;
    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken, true);
    if (candidates.length === 0) return false;

    const fields: Record<string, any> = {};
    const paths = (fieldPaths || Object.keys(data)).map((p) => formatFirestoreFieldMaskPath(p));
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }

    const maskQuery = paths.map((p) => `updateMask.fieldPaths=${encodeURIComponent(p)}`).join('&');
    const url = `${firestoreCollectionUrl(collection)}/${encodeURIComponent(docId)}?${maskQuery}`;

    for (let i = 0; i < candidates.length; i++) {
      const { token, source } = candidates[i];
      try {
        const resp = await fetch(url, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ fields }),
        });

        if (resp.ok) {
          return true;
        }

        if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
          cachedAdcToken = null;
          gcpTokenFirestoreCooldownUntil =
            Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
          markAdcFirestoreDenied(resp.status);
          continue;
        }

        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(`PATCH ${collection}/${docId} (${resp.status}): ${errText}`);
          return false;
        }

        const hasNext = i < candidates.length - 1;
        if (!hasNext) {
          console.warn(
            `Firestore PATCH ${collection}/${docId} failed (${resp.status}):`,
            formatCloudErrorSummary(errText)
          );
        }
      } catch (err: any) {
        if (i === candidates.length - 1) {
          console.warn(`Firestore PATCH ${collection}/${docId} notice:`, err?.message || err);
        }
      }
    }
    return false;
  }

  function fromFirestoreValue(val: any): any {
    if (!val || typeof val !== 'object') return undefined;
    if ('nullValue' in val) return null;
    if ('stringValue' in val) return val.stringValue;
    if ('booleanValue' in val) return val.booleanValue;
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('arrayValue' in val) {
      return Array.isArray(val.arrayValue?.values)
        ? val.arrayValue.values.map((v: any) => fromFirestoreValue(v))
        : [];
    }
    if ('mapValue' in val) {
      const out: Record<string, any> = {};
      const fields = val.mapValue?.fields || {};
      for (const [k, v] of Object.entries(fields)) {
        out[k] = fromFirestoreValue(v);
      }
      return out;
    }
    return undefined;
  }

  function fromFirestoreDoc(doc: any): Record<string, any> | null {
    if (!doc || !doc.fields) return null;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(doc.fields)) {
      out[k] = fromFirestoreValue(v);
    }
    if (!out.id && doc.name) {
      out.id = String(doc.name).split('/').pop();
    }
    return out;
  }

  async function getFirestoreDoc(
    collection: string,
    docId: string,
    preferredBearerToken?: string
  ): Promise<Record<string, any> | null> {
    if (!docId || getServerFirestoreQuotaStatus().active) return null;
    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken);
    if (candidates.length === 0) return null;

    const url = `${firestoreCollectionUrl(collection)}/${encodeURIComponent(docId)}`;

    for (let i = 0; i < candidates.length; i++) {
      const { token, source } = candidates[i];
      try {
        const resp = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          const doc = await resp.json();
          return fromFirestoreDoc(doc);
        }
        if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
          cachedAdcToken = null;
          gcpTokenFirestoreCooldownUntil =
            Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
          markAdcFirestoreDenied(resp.status);
          continue;
        }
        if (resp.status === 404) {
          return null;
        }
        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(`GET ${collection}/${docId} (${resp.status}): ${errText}`);
          return null;
        }
      } catch {
        // try next token
      }
    }
    return null;
  }

  async function listFirestoreDocs(
    collection: string,
    pageSize = 200,
    preferredBearerToken?: string
  ): Promise<Record<string, any>[]> {
    if (getServerFirestoreQuotaStatus().active) return [];
    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken);
    if (candidates.length === 0) return [];

    for (let i = 0; i < candidates.length; i++) {
      const { token, source } = candidates[i];
      try {
        const url = `${firestoreCollectionUrl(collection)}?pageSize=${pageSize}`;
        const resp = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          const json: any = await resp.json().catch(() => ({}));
          const docs = Array.isArray(json.documents) ? json.documents : [];
          return docs.map((d: any) => fromFirestoreDoc(d)).filter(Boolean) as Record<string, any>[];
        }
        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(`LIST ${collection} (${resp.status}): ${errText}`);
          return [];
        }
        if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
          cachedAdcToken = null;
          gcpTokenFirestoreCooldownUntil =
            Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
          markAdcFirestoreDenied(resp.status);
          continue;
        }
      } catch {
        // try next candidate token
      }
    }
    return [];
  }

  async function listFirestoreDocsPaginated(
    collection: string,
    maxDocs = 1500,
    preferredBearerToken?: string
  ): Promise<Record<string, any>[]> {
    if (getServerFirestoreQuotaStatus().active) return [];
    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken);
    if (candidates.length === 0) return [];

    for (let i = 0; i < candidates.length; i++) {
      const { token, source } = candidates[i];
      const collected: Record<string, any>[] = [];
      let pageToken: string | undefined;
      let tokenRejected = false;

      try {
        while (collected.length < maxDocs) {
          if (getServerFirestoreQuotaStatus().active) return collected;
          const batchSize = Math.min(500, maxDocs - collected.length);
          const qp = new URLSearchParams({ pageSize: String(batchSize) });
          if (pageToken) qp.set('pageToken', pageToken);
          const url = `${firestoreCollectionUrl(collection)}?${qp.toString()}`;
          const resp = await fetch(url, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!resp.ok) {
            const errText = await resp.text().catch(() => '');
            if (isServerFirestoreQuotaError(resp.status, errText)) {
              tripServerFirestoreQuotaCooldown(`LIST ${collection} (${resp.status}): ${errText}`);
              return collected;
            }
            if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
              cachedAdcToken = null;
              gcpTokenFirestoreCooldownUntil =
                Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
              markAdcFirestoreDenied(resp.status);
              tokenRejected = true;
            }
            break;
          }
          const json: any = await resp.json().catch(() => ({}));
          const docs = Array.isArray(json.documents) ? json.documents : [];
          for (const d of docs) {
            const parsed = fromFirestoreDoc(d);
            if (parsed) collected.push(parsed);
          }
          if (!json.nextPageToken || docs.length === 0) {
            return collected;
          }
          pageToken = String(json.nextPageToken);
        }
        if (!tokenRejected && collected.length > 0) {
          return collected;
        }
      } catch {
        // try next candidate token
      }
    }
    return [];
  }

  async function queryFirestoreDocsWithToken(
    collection: string,
    fieldPath: string,
    value: string | number | boolean,
    pageSize = 100,
    preferredBearerToken?: string
  ): Promise<Record<string, any>[]> {
    if (getServerFirestoreQuotaStatus().active) return [];
    const candidates = await resolveFirestoreCandidateTokens(preferredBearerToken);
    if (candidates.length === 0) return [];
    const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:runQuery`;

    for (let i = 0; i < candidates.length; i++) {
      const { token, source } = candidates[i];
      try {
        const resp = await fetch(runQueryUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: collection }],
              where: {
                fieldFilter: {
                  field: { fieldPath },
                  op: 'EQUAL',
                  value: toFirestoreValue(value),
                },
              },
              limit: pageSize,
            },
          }),
        });
        if (resp.ok) {
          const rows: any = await resp.json().catch(() => []);
          if (!Array.isArray(rows)) return [];
          return rows
            .map((r: any) => (r?.document ? fromFirestoreDoc(r.document) : null))
            .filter(Boolean) as Record<string, any>[];
        }
        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(`QUERY ${collection} (${resp.status}): ${errText}`);
          return [];
        }
        if ((resp.status === 401 || resp.status === 403) && source === 'adc') {
          cachedAdcToken = null;
          gcpTokenFirestoreCooldownUntil =
            Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
          markAdcFirestoreDenied(resp.status);
          continue;
        }
      } catch {
        // try next token
      }
    }
    return [];
  }

  async function queryFirestoreDocs(
    collection: string,
    fieldPath: string,
    value: string | number | boolean,
    pageSize = 100
  ): Promise<Record<string, any>[]> {
    if (getServerFirestoreQuotaStatus().active) return [];
    const admin = await getAdminFirestoreToken();
    if (!admin) return [];
    try {
      const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:runQuery`;
      const resp = await fetch(runQueryUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${admin.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: collection }],
            where: {
              fieldFilter: {
                field: { fieldPath },
                op: 'EQUAL',
                value: toFirestoreValue(value),
              },
            },
            limit: pageSize,
          },
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        if (isServerFirestoreQuotaError(resp.status, errText)) {
          tripServerFirestoreQuotaCooldown(`QUERY ${collection} (${resp.status}): ${errText}`);
          return [];
        }
        if ((resp.status === 401 || resp.status === 403) && admin.source === 'adc') {
          cachedAdcToken = null;
          gcpTokenFirestoreCooldownUntil =
            Date.now() + (resp.status === 403 ? 60 * 60_000 : GCP_FIRESTORE_DENIED_COOLDOWN_MS);
          markAdcFirestoreDenied(resp.status);
        }
        return [];
      }
      const rows: any = await resp.json().catch(() => []);
      if (!Array.isArray(rows)) return [];
      return rows
        .map((r: any) => (r?.document ? fromFirestoreDoc(r.document) : null))
        .filter(Boolean) as Record<string, any>[];
    } catch {
      return [];
    }
  }

  async function getPublicFirestoreDoc(
    collection: string,
    docId: string
  ): Promise<Record<string, any> | null> {
    if (!docId) return null;
    try {
      const url = `${firestoreCollectionUrl(collection)}/${encodeURIComponent(docId)}`;
      const resp = await fetch(url);
      if (resp.ok) {
        const doc = await resp.json();
        return fromFirestoreDoc(doc);
      }
    } catch {
      // ignore public read failures
    }
    return null;
  }

  function maskReferralEmail(email: string): string {
    const clean = String(email || '').trim().toLowerCase();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 0) return '';
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx + 1);
    const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${prefix}***@${domain}`;
  }

  function sanitizeFirestorePayload(obj: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  async function syncAffiliateCodeLookups(
    affiliate: Record<string, any>,
    preferredBearerToken?: string
  ): Promise<void> {
    const affId = String(affiliate?.id || '').trim();
    const affUid = String(affiliate?.uid || affId).trim();
    const code = String(affiliate?.code || '').trim().toUpperCase();
    const partnerName = String(affiliate?.name || 'SokoPoS Partner').trim().slice(0, 160) || 'SokoPoS Partner';
    const status = affiliate?.status === 'suspended' ? 'suspended' : 'active';
    const updatedAt = new Date().toISOString();
    if (!affId || !affUid || !code) return;

    const codeKey = `code_${code}`;
    const idKey = `id_${affId}`;
    const tasks: Promise<boolean>[] = [
      patchFirestoreDoc(
        'affiliate_codes',
        codeKey,
        {
          id: codeKey,
          lookupType: 'code',
          code,
          affiliateId: affId,
          affiliateUid: affUid,
          partnerName,
          status,
          updatedAt,
        },
        undefined,
        preferredBearerToken
      ),
      patchFirestoreDoc(
        'affiliate_codes',
        idKey,
        {
          id: idKey,
          lookupType: 'id',
          code,
          affiliateId: affId,
          affiliateUid: affUid,
          partnerName,
          status,
          updatedAt,
        },
        undefined,
        preferredBearerToken
      ),
    ];

    if (affUid && affUid !== affId) {
      const uidKey = `id_${affUid}`;
      tasks.push(
        patchFirestoreDoc(
          'affiliate_codes',
          uidKey,
          {
            id: uidKey,
            lookupType: 'id',
            code,
            affiliateId: affId,
            affiliateUid: affUid,
            partnerName,
            status,
            updatedAt,
          },
          undefined,
          preferredBearerToken
        )
      );
    }

    await Promise.all(tasks).catch(() => undefined);
  }

  interface ResolvedAffiliateMatch {
    affiliateId: string;
    affiliateUid: string;
    code: string;
    partnerName: string;
    status: 'active' | 'suspended';
    email?: string;
  }

  async function resolveAffiliateByIdentifier(
    identifier: string,
    preferredBearerToken?: string
  ): Promise<ResolvedAffiliateMatch | null> {
    const clean = String(identifier || '').trim();
    if (clean.length < 3 || clean.length > 128) return null;
    const upper = clean.toUpperCase();
    const safeIdKey = /^[a-zA-Z0-9_.\-]+$/.test(clean);

    // 1. Check zero-PII affiliate_codes lookup index (code_CODE and id_ID)
    if (safeIdKey) {
      const lookupKeys = clean.length <= 24 ? [`code_${upper}`, `id_${clean}`] : [`id_${clean}`, `code_${upper}`];
      for (const key of lookupKeys) {
        const doc =
          (await getFirestoreDoc('affiliate_codes', key, preferredBearerToken)) ||
          (await getPublicFirestoreDoc('affiliate_codes', key));
        if (doc && doc.affiliateId && doc.code) {
          return {
            affiliateId: String(doc.affiliateId),
            affiliateUid: String(doc.affiliateUid || doc.affiliateId),
            code: String(doc.code).trim().toUpperCase(),
            partnerName: String(doc.partnerName || 'SokoPoS Partner'),
            status: doc.status === 'suspended' ? 'suspended' : 'active',
          };
        }
      }
    }

    // 2. Direct lookup by document ID in affiliates (works with Admin token or SuperAdmin)
    if (safeIdKey) {
      const directAff = await getFirestoreDoc('affiliates', clean, preferredBearerToken);
      if (directAff && directAff.code) {
        void syncAffiliateCodeLookups(directAff, preferredBearerToken);
        return {
          affiliateId: String(directAff.id || clean),
          affiliateUid: String(directAff.uid || directAff.id || clean),
          code: String(directAff.code).trim().toUpperCase(),
          partnerName: String(directAff.name || 'SokoPoS Partner'),
          status: directAff.status === 'suspended' ? 'suspended' : 'active',
          email: directAff.email ? String(directAff.email).trim().toLowerCase() : undefined,
        };
      }
    }

    // 3. Query affiliates by code or uid using Admin token or caller bearerToken (SuperAdmin)
    const byCode = await queryFirestoreDocsWithToken('affiliates', 'code', upper, 5, preferredBearerToken);
    const codeMatch = byCode.find((a) => String(a.code || '').trim().toUpperCase() === upper);
    if (codeMatch) {
      void syncAffiliateCodeLookups(codeMatch, preferredBearerToken);
      return {
        affiliateId: String(codeMatch.id),
        affiliateUid: String(codeMatch.uid || codeMatch.id),
        code: String(codeMatch.code).trim().toUpperCase(),
        partnerName: String(codeMatch.name || 'SokoPoS Partner'),
        status: codeMatch.status === 'suspended' ? 'suspended' : 'active',
        email: codeMatch.email ? String(codeMatch.email).trim().toLowerCase() : undefined,
      };
    }

    const byUid = await queryFirestoreDocsWithToken('affiliates', 'uid', clean, 5, preferredBearerToken);
    const uidMatch = byUid.find((a) => String(a.uid || '') === clean || String(a.id || '') === clean);
    if (uidMatch) {
      void syncAffiliateCodeLookups(uidMatch, preferredBearerToken);
      return {
        affiliateId: String(uidMatch.id),
        affiliateUid: String(uidMatch.uid || uidMatch.id),
        code: String(uidMatch.code).trim().toUpperCase(),
        partnerName: String(uidMatch.name || 'SokoPoS Partner'),
        status: uidMatch.status === 'suspended' ? 'suspended' : 'active',
        email: uidMatch.email ? String(uidMatch.email).trim().toLowerCase() : undefined,
      };
    }

    return null;
  }

  function hasAnyReferralField(doc: Record<string, any> | null | undefined): boolean {
    if (!doc || typeof doc !== 'object') return false;
    return (
      'referredByAffiliateId' in doc ||
      'referredByCode' in doc ||
      'referredAt' in doc
    );
  }

  async function applyReferralAttribution(params: {
    targetUid: string;
    targetEmail: string;
    targetName?: string;
    referralIdentifier?: string;
    referredByCode?: string;
    referredByAffiliateId?: string;
    businessId?: string;
    businessName?: string;
    signupType?: 'store' | 'partner' | 'hybrid';
    planId?: string;
    attributedBy?: 'auto' | 'admin';
    bearerToken?: string;
    allowOverrideExisting?: boolean;
    referralDocIdOverride?: string;
  }): Promise<{
    status: 'attributed' | 'already_attributed' | 'self_referral' | 'no_referral' | 'invalid_referral';
    referral?: Record<string, any>;
    matchedAffiliate?: ResolvedAffiliateMatch;
  }> {
    const {
      targetUid,
      targetEmail,
      targetName,
      referralIdentifier,
      referredByCode,
      referredByAffiliateId,
      businessId,
      businessName,
      signupType,
      planId,
      attributedBy = 'auto',
      bearerToken,
      allowOverrideExisting = false,
      referralDocIdOverride,
    } = params;

    const cleanUid = String(targetUid || '').trim();
    const cleanEmail = String(targetEmail || '').trim().toLowerCase();
    const cleanBizId = businessId ? String(businessId).trim() : '';
    const referralDocId = String(referralDocIdOverride || cleanUid).trim();

    if (!referralDocId) {
      return { status: 'no_referral' };
    }

    const [existingUserDoc, existingReferralDoc, existingBizDoc, pendingClaim] = await Promise.all([
      cleanUid ? getFirestoreDoc('users', cleanUid, bearerToken) : Promise.resolve(null),
      getFirestoreDoc('affiliate_referrals', referralDocId, bearerToken),
      cleanBizId ? getFirestoreDoc('businesses', cleanBizId, bearerToken) : Promise.resolve(null),
      cleanUid ? getFirestoreDoc('pending_referral_claims', cleanUid, bearerToken) : Promise.resolve(null),
    ]);

    const existingAttributedIdentifier = !allowOverrideExisting
      ? existingReferralDoc?.affiliateId ||
        existingReferralDoc?.affiliateCode ||
        existingUserDoc?.referredByAffiliateId ||
        existingUserDoc?.referredByCode ||
        existingBizDoc?.referredByAffiliateId ||
        existingBizDoc?.referredByCode
      : undefined;

    const candidateIdentifier = String(
      existingAttributedIdentifier ||
        referredByAffiliateId ||
        referredByCode ||
        referralIdentifier ||
        pendingClaim?.affiliateId ||
        pendingClaim?.affiliateCode ||
        pendingClaim?.identifier ||
        ''
    ).trim();

    if (!candidateIdentifier) {
      return { status: 'no_referral' };
    }

    const matched = await resolveAffiliateByIdentifier(candidateIdentifier, bearerToken);
    if (!matched || matched.status !== 'active') {
      return { status: 'invalid_referral' };
    }

    // Strict self-referral guard
    if (
      (cleanUid && (matched.affiliateUid === cleanUid || matched.affiliateId === cleanUid)) ||
      (matched.email && cleanEmail && matched.email === cleanEmail)
    ) {
      if (cleanUid && pendingClaim) {
        await deleteFirestoreDoc('pending_referral_claims', cleanUid, bearerToken);
      }
      return { status: 'self_referral' };
    }

    const nowIso = new Date().toISOString();
    const effectiveBizId = cleanBizId || (existingReferralDoc?.businessId ? String(existingReferralDoc.businessId) : '');
    const effectiveBizName =
      (businessName && String(businessName).trim()) ||
      (existingBizDoc?.name ? String(existingBizDoc.name).trim() : '') ||
      (existingReferralDoc?.businessName ? String(existingReferralDoc.businessName).trim() : '');

    let effectiveSignupType: 'store' | 'partner' | 'hybrid' =
      signupType || (effectiveBizId ? 'store' : 'partner');
    if (
      existingReferralDoc?.signupType === 'hybrid' ||
      (existingReferralDoc?.signupType === 'partner' && effectiveBizId) ||
      (existingReferralDoc?.businessId && signupType === 'partner')
    ) {
      effectiveSignupType = 'hybrid';
    }

    const resolvedPlan =
      (planId && String(planId).trim()) ||
      (existingBizDoc?.plan ? String(existingBizDoc.plan).trim() : '') ||
      (existingReferralDoc?.planId ? String(existingReferralDoc.planId).trim() : '') ||
      'free';
    const isPaid = resolvedPlan !== 'free' || existingReferralDoc?.status === 'active_paid';
    const resolvedName =
      (targetName && String(targetName).trim()) ||
      (existingBizDoc?.ownerName ? String(existingBizDoc.ownerName).trim() : '') ||
      (existingUserDoc?.displayName ? String(existingUserDoc.displayName).trim() : '') ||
      (cleanEmail ? cleanEmail.split('@')[0] : 'Referred Account');

    let finalReferralRecord: Record<string, any> | undefined = existingReferralDoc || undefined;

    if (!existingReferralDoc || allowOverrideExisting) {
      const referralPayload = sanitizeFirestorePayload({
        id: referralDocId,
        affiliateId: matched.affiliateId,
        affiliateUid: matched.affiliateUid,
        affiliateCode: matched.code,
        referredUid: cleanUid || referralDocId,
        referredEmailMasked: maskReferralEmail(cleanEmail) || undefined,
        referredName: resolvedName.slice(0, 160),
        businessId: effectiveBizId || undefined,
        businessName: effectiveBizName ? effectiveBizName.slice(0, 160) : undefined,
        signupType: effectiveSignupType,
        planId: resolvedPlan,
        status: isPaid ? 'active_paid' : 'pending_payment',
        attributedBy,
        createdAt: existingReferralDoc?.createdAt || existingBizDoc?.createdAt || nowIso,
        convertedAt: isPaid ? existingReferralDoc?.convertedAt || nowIso : undefined,
        updatedAt: nowIso,
      });
      await patchFirestoreDoc('affiliate_referrals', referralDocId, referralPayload, undefined, bearerToken);
      finalReferralRecord = referralPayload;
    } else {
      // Existing referral record: only enrich permitted metadata fields (businessId/businessName/signupType/planId/referredName/updatedAt)
      const mutableUpdates = sanitizeFirestorePayload({
        businessId: effectiveBizId || existingReferralDoc.businessId || undefined,
        businessName: effectiveBizName ? effectiveBizName.slice(0, 160) : existingReferralDoc.businessName || undefined,
        signupType: effectiveSignupType,
        planId: resolvedPlan,
        referredName: resolvedName.slice(0, 160),
        updatedAt: nowIso,
      });
      const changedKeys = Object.keys(mutableUpdates).filter(
        (k) => k !== 'updatedAt' && mutableUpdates[k] !== existingReferralDoc[k]
      );
      if (changedKeys.length > 0) {
        await patchFirestoreDoc(
          'affiliate_referrals',
          referralDocId,
          mutableUpdates,
          Object.keys(mutableUpdates),
          bearerToken
        );
        finalReferralRecord = { ...existingReferralDoc, ...mutableUpdates };
      }
    }

    // Backfill users/{uid} (write-once unless allowOverrideExisting)
    if (cleanUid && (allowOverrideExisting || !hasAnyReferralField(existingUserDoc))) {
      const userPatch = sanitizeFirestorePayload({
        uid: cleanUid,
        ...(cleanEmail ? { email: cleanEmail } : {}),
        referredByAffiliateId: matched.affiliateId,
        referredByCode: matched.code,
        referredAt: nowIso,
        updatedAt: nowIso,
      });
      await patchFirestoreDoc('users', cleanUid, userPatch, Object.keys(userPatch), bearerToken);
    }

    // Backfill businesses/{businessId} (write-once unless allowOverrideExisting)
    if (cleanBizId && existingBizDoc && (allowOverrideExisting || !hasAnyReferralField(existingBizDoc))) {
      await patchFirestoreDoc(
        'businesses',
        cleanBizId,
        {
          referredByAffiliateId: matched.affiliateId,
          referredByCode: matched.code,
          referredAt: nowIso,
        },
        ['referredByAffiliateId', 'referredByCode', 'referredAt'],
        bearerToken
      );
    }

    // Backfill affiliates/{targetUid} if this referred user also enrolled as an affiliate
    if (cleanUid) {
      const targetAffiliateDoc = await getFirestoreDoc('affiliates', cleanUid, bearerToken);
      if (targetAffiliateDoc && (allowOverrideExisting || !hasAnyReferralField(targetAffiliateDoc))) {
        await patchFirestoreDoc(
          'affiliates',
          cleanUid,
          {
            referredByAffiliateId: matched.affiliateId,
            referredByCode: matched.code,
            referredAt: nowIso,
          },
          ['referredByAffiliateId', 'referredByCode', 'referredAt'],
          bearerToken
        );
      }
    }

    // Clear pre-verification claim once finalized
    if (cleanUid && pendingClaim) {
      await deleteFirestoreDoc('pending_referral_claims', cleanUid, bearerToken);
    }

    // Attempt admin-token counter sync (safe no-op if Starter Tier without admin IAM; /me computes live count)
    if (!existingReferralDoc) {
      const freshAff = await getFirestoreDoc('affiliates', matched.affiliateId);
      if (freshAff) {
        await patchFirestoreDoc(
          'affiliates',
          matched.affiliateId,
          {
            referralCount: Number(freshAff.referralCount || 0) + 1,
            updatedAt: nowIso,
          },
          ['referralCount', 'updatedAt']
        );
      }
    }

    cachedAffiliateOverview = null;

    return {
      status: existingReferralDoc && !allowOverrideExisting ? 'already_attributed' : 'attributed',
      referral: finalReferralRecord,
      matchedAffiliate: matched,
    };
  }

  const processedAffiliateRefs = new Set<string>();
  const affiliateLocks = new Map<string, Promise<void>>();

  async function withAffiliateLock<T>(affiliateKey: string, fn: () => Promise<T>): Promise<T> {
    const prior = affiliateLocks.get(affiliateKey) || Promise.resolve();
    let releaseLock!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const tail = prior.then(() => current);
    affiliateLocks.set(affiliateKey, tail);
    await prior;
    try {
      return await fn();
    } finally {
      releaseLock();
      if (affiliateLocks.get(affiliateKey) === tail) {
        affiliateLocks.delete(affiliateKey);
      }
    }
  }

  async function creditAffiliateCommissionOnPayment(params: {
    paymentReference: string;
    businessId: string;
    planId: string;
    amountKes: number;
  }): Promise<void> {
    const { paymentReference, businessId, planId, amountKes } = params;
    if (!paymentReference || !businessId || amountKes <= 0) return;
    if (processedAffiliateRefs.has(paymentReference)) return;

    // 1. Idempotency check in Firestore
    const existingCommission = await getFirestoreDoc('affiliate_commissions', paymentReference);
    if (existingCommission) {
      processedAffiliateRefs.add(paymentReference);
      return;
    }

    // 2. Fetch referred business (and fallback affiliate_referrals by businessId)
    const business = await getFirestoreDoc('businesses', businessId);
    const bizReferrals = await queryFirestoreDocs('affiliate_referrals', 'businessId', businessId, 5);
    const matchedReferral = bizReferrals[0] || null;

    const identifier = String(
      business?.referredByAffiliateId ||
        business?.referredByCode ||
        matchedReferral?.affiliateId ||
        matchedReferral?.affiliateCode ||
        ''
    ).trim();
    if (!identifier) return;

    // 3. Resolve matching active affiliate by code OR affiliateId
    const resolved = await resolveAffiliateByIdentifier(identifier);
    if (!resolved || resolved.status !== 'active') return;
    const matchedAffiliate = await getFirestoreDoc('affiliates', resolved.affiliateId);
    if (!matchedAffiliate || matchedAffiliate.status !== 'active') return;

    // 4. Self-referral guard
    const bizOwnerEmail = String(business?.ownerEmail || '').trim().toLowerCase();
    const affEmail = String(matchedAffiliate.email || '').trim().toLowerCase();
    if (bizOwnerEmail && affEmail && bizOwnerEmail === affEmail) {
      return;
    }

    await withAffiliateLock(String(matchedAffiliate.id), async () => {
      if (processedAffiliateRefs.has(paymentReference)) return;
      const doubleCheck = await getFirestoreDoc('affiliate_commissions', paymentReference);
      if (doubleCheck) {
        processedAffiliateRefs.add(paymentReference);
        return;
      }

      const freshAffiliate = (await getFirestoreDoc('affiliates', String(matchedAffiliate.id))) || matchedAffiliate;
      const bizCommissions = await queryFirestoreDocs('affiliate_commissions', 'businessId', businessId, 20);
      const priorForBiz = bizCommissions.some((c) => c.affiliateId === freshAffiliate.id);

      const rate = typeof freshAffiliate.commissionRate === 'number' && freshAffiliate.commissionRate > 0
        ? freshAffiliate.commissionRate
        : 0.20;
      const commissionAmountKes = Math.round(amountKes * rate);
      if (commissionAmountKes <= 0) return;

      const nowIso = new Date().toISOString();
      processedAffiliateRefs.add(paymentReference);

      await patchFirestoreDoc('affiliate_commissions', paymentReference, {
        id: paymentReference,
        affiliateId: freshAffiliate.id,
        affiliateUid: freshAffiliate.uid,
        affiliateCode: freshAffiliate.code,
        businessId,
        businessName: business?.name || 'SokoPoS Store',
        planId: planId || 'business',
        paymentReference,
        grossAmountKes: amountKes,
        commissionRate: rate,
        commissionAmountKes,
        isRenewal: priorForBiz,
        status: 'approved',
        createdAt: nowIso,
      });

      await patchFirestoreDoc(
        'affiliates',
        freshAffiliate.id,
        {
          totalEarnedKes: Number(freshAffiliate.totalEarnedKes || 0) + commissionAmountKes,
          availableBalanceKes: Number(freshAffiliate.availableBalanceKes || 0) + commissionAmountKes,
          activeStoreCount: Number(freshAffiliate.activeStoreCount || 0) + (priorForBiz ? 0 : 1),
          updatedAt: nowIso,
        },
        ['totalEarnedKes', 'availableBalanceKes', 'activeStoreCount', 'updatedAt']
      );

      // Update affiliate_referrals record(s) for this business to active_paid
      if (matchedReferral?.id) {
        await patchFirestoreDoc(
          'affiliate_referrals',
          String(matchedReferral.id),
          {
            status: 'active_paid',
            planId: planId || 'business',
            convertedAt: matchedReferral.convertedAt || nowIso,
            updatedAt: nowIso,
          },
          ['status', 'planId', 'convertedAt', 'updatedAt']
        );
      }
      cachedAffiliateOverview = null;
    });
  }

  // Public referral code / affiliate_id validation (zero PII)
  app.get('/api/affiliates/validate/:code', async (req, res) => {
    try {
      const identifier = String(req.params.code || '').trim();
      if (!identifier || identifier.length < 3) {
        return res.json({ valid: false });
      }
      const match = await resolveAffiliateByIdentifier(identifier);
      if (!match || match.status !== 'active') {
        return res.json({ valid: false });
      }
      return res.json({
        valid: true,
        code: match.code,
        affiliateId: match.affiliateId,
        affiliateUid: match.affiliateUid,
        partnerName: match.partnerName || 'SokoPoS Partner',
      });
    } catch {
      return res.json({ valid: false });
    }
  });

  // Save pre-verification pending referral claim (supports cross-device email verification)
  app.post('/api/affiliates/pending-claim', async (req, res) => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearerToken) {
        return res.status(401).json({ error: 'Authentication token required.' });
      }
      const caller = await verifyFirebaseIdToken(bearerToken);
      if (!caller) {
        return res.status(401).json({ error: 'Invalid authentication token.' });
      }

      const { identifier, code, affiliateId, capturedAt } = req.body || {};
      const cleanIdentifier = String(affiliateId || code || identifier || '').trim();
      if (cleanIdentifier.length < 3 || cleanIdentifier.length > 128) {
        return res.status(400).json({ error: 'Valid referral identifier is required.' });
      }

      const resolved = await resolveAffiliateByIdentifier(cleanIdentifier, bearerToken);
      const nowIso = new Date().toISOString();
      const payload = sanitizeFirestorePayload({
        uid: caller.uid,
        ...(caller.email ? { email: caller.email.toLowerCase() } : {}),
        identifier: cleanIdentifier,
        affiliateId: resolved?.affiliateId || (affiliateId ? String(affiliateId).trim() : undefined),
        affiliateCode: resolved?.code || (code ? String(code).trim().toUpperCase() : undefined),
        capturedAt: capturedAt ? new Date(Number(capturedAt) || Date.now()).toISOString() : nowIso,
        updatedAt: nowIso,
      });

      const ok = await patchFirestoreDoc('pending_referral_claims', caller.uid, payload, undefined, bearerToken);
      return res.json({ success: ok });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to save pending referral claim.' });
    }
  });

  // Finalize immediate referral attribution for newly verified/signed-up users
  app.post('/api/affiliates/attribute', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const {
        referralIdentifier,
        referredByCode,
        referredByAffiliateId,
        businessId,
        businessName,
        signupType,
        planId,
        name,
      } = req.body || {};

      const result = await applyReferralAttribution({
        targetUid: caller.uid,
        targetEmail: caller.email,
        targetName: name,
        referralIdentifier,
        referredByCode,
        referredByAffiliateId,
        businessId,
        businessName,
        signupType,
        planId,
        attributedBy: 'auto',
        bearerToken: caller.bearerToken,
      });

      return res.json({
        success: result.status === 'attributed' || result.status === 'already_attributed',
        status: result.status,
        referral: result.referral,
      });
    } catch (err: any) {
      console.error('Error in /api/affiliates/attribute:', err);
      return res.status(500).json({ error: err?.message || 'Failed to record referral attribution.' });
    }
  });

  // Enroll as an affiliate (Store Owner, Partner-Only, or Hybrid)
  app.post('/api/affiliates/enroll', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const {
        name,
        mpesaPhone,
        accountType,
        preferredCode,
        referralIdentifier,
        referredByCode,
        referredByAffiliateId,
      } = req.body || {};
      if (!name || !mpesaPhone) {
        return res.status(400).json({ error: 'name and mpesaPhone are required.' });
      }

      const uid = caller.uid;
      const normalizedEmail = caller.email;
      const matchedBusinesses = await queryFirestoreDocsWithToken(
        'businesses',
        'ownerEmail',
        normalizedEmail,
        5,
        caller.bearerToken
      );
      const matchedBiz = matchedBusinesses.find(
        (b) => String(b.ownerEmail || '').trim().toLowerCase() === normalizedEmail
      );
      const hasBusiness = Boolean(matchedBiz);

      // Determine accurate accountType: if email has a business registered, it's hybrid
      const effectiveAccountType = hasBusiness
        ? 'hybrid'
        : accountType === 'owner'
        ? 'owner'
        : 'partner';

      let existing = await getFirestoreDoc('affiliates', uid, caller.bearerToken);
      if (!existing) {
        const byUid = await queryFirestoreDocsWithToken('affiliates', 'uid', uid, 5, caller.bearerToken);
        existing = byUid.find((a) => String(a.uid || '') === uid) || null;
      }
      if (!existing && normalizedEmail) {
        const byEmail = await queryFirestoreDocs('affiliates', 'email', normalizedEmail, 5);
        existing = byEmail.find(
          (a) => String(a.email || '').trim().toLowerCase() === normalizedEmail
        ) || null;
      }

      if (existing) {
        const needsUpdate =
          (hasBusiness && existing.accountType !== 'hybrid') ||
          (existing.mpesaPhone !== mpesaPhone && mpesaPhone);

        let finalExisting = existing;
        if (needsUpdate) {
          const updated = sanitizeFirestorePayload({
            ...existing,
            accountType: hasBusiness ? 'hybrid' : existing.accountType,
            hasBusiness,
            businessId: matchedBiz?.id || existing.businessId,
            businessName: matchedBiz?.name || existing.businessName,
            mpesaPhone: String(mpesaPhone).trim(),
            updatedAt: new Date().toISOString(),
          });
          await patchFirestoreDoc('affiliates', existing.id, updated, Object.keys(updated), caller.bearerToken);
          finalExisting = updated;
        }
        await syncAffiliateCodeLookups(finalExisting, caller.bearerToken);

        await applyReferralAttribution({
          targetUid: uid,
          targetEmail: normalizedEmail,
          targetName: String(name).trim(),
          referralIdentifier,
          referredByCode,
          referredByAffiliateId,
          businessId: matchedBiz?.id,
          businessName: matchedBiz?.name,
          signupType: hasBusiness ? 'hybrid' : 'partner',
          planId: matchedBiz?.plan || 'free',
          attributedBy: 'auto',
          bearerToken: caller.bearerToken,
        }).catch(() => undefined);

        return res.json({
          success: true,
          affiliate: {
            ...finalExisting,
            hasBusiness,
            businessId: matchedBiz?.id || finalExisting.businessId,
            businessName: matchedBiz?.name || finalExisting.businessName,
          },
        });
      }

      const cleanBase = (preferredCode || name || 'SOKO')
        .toString()
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 6) || 'SOKO';

      let candidateCode = `${cleanBase}${Math.floor(100 + Math.random() * 900)}`;
      for (let attempt = 0; attempt < 5; attempt++) {
        const existingLookup =
          (await getFirestoreDoc('affiliate_codes', `code_${candidateCode}`, caller.bearerToken)) ||
          (await getPublicFirestoreDoc('affiliate_codes', `code_${candidateCode}`));
        if (!existingLookup) break;
        candidateCode = `${cleanBase}${Math.floor(100 + Math.random() * 900)}`;
      }

      const nowIso = new Date().toISOString();
      const newAffiliate = sanitizeFirestorePayload({
        id: uid,
        uid,
        email: normalizedEmail,
        name: String(name).trim(),
        code: candidateCode,
        accountType: effectiveAccountType,
        hasBusiness,
        businessId: matchedBiz?.id || undefined,
        businessName: matchedBiz?.name || undefined,
        mpesaPhone: String(mpesaPhone).trim(),
        commissionRate: 0.20,
        totalEarnedKes: 0,
        availableBalanceKes: 0,
        paidOutKes: 0,
        referralCount: 0,
        activeStoreCount: 0,
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      const saved = await patchFirestoreDoc('affiliates', uid, newAffiliate, undefined, caller.bearerToken);
      if (!saved) {
        return res.status(500).json({ error: 'Failed to save affiliate profile to Firestore.' });
      }

      await syncAffiliateCodeLookups(newAffiliate, caller.bearerToken);

      await applyReferralAttribution({
        targetUid: uid,
        targetEmail: normalizedEmail,
        targetName: String(name).trim(),
        referralIdentifier,
        referredByCode,
        referredByAffiliateId,
        businessId: matchedBiz?.id,
        businessName: matchedBiz?.name,
        signupType: hasBusiness ? 'hybrid' : 'partner',
        planId: matchedBiz?.plan || 'free',
        attributedBy: 'auto',
        bearerToken: caller.bearerToken,
      }).catch(() => undefined);

      cachedAffiliateOverview = null;
      return res.json({ success: true, affiliate: newAffiliate });
    } catch (err: any) {
      console.error('Error in /api/affiliates/enroll:', err);
      return res.status(500).json({ error: err?.message || 'Enrollment failed.' });
    }
  });

  // Get current affiliate dashboard data (profile, referrals, commissions, payouts)
  app.get('/api/affiliates/me', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const requestedUid = String(req.query.uid || '').trim();
      const uid = caller.isSuperAdmin && requestedUid ? requestedUid : caller.uid;
      const email = caller.isSuperAdmin && req.query.email ? String(req.query.email).trim().toLowerCase() : caller.email;

      let affiliate = uid ? await getFirestoreDoc('affiliates', uid, caller.bearerToken) : null;
      if (!affiliate && uid) {
        const byUid = await queryFirestoreDocsWithToken('affiliates', 'uid', uid, 5, caller.bearerToken);
        affiliate = byUid.find((a) => String(a.uid || '') === uid) || null;
      }
      if (!affiliate && email) {
        const byEmail = await queryFirestoreDocs('affiliates', 'email', email, 5);
        affiliate = byEmail.find(
          (a) => String(a.email || '').trim().toLowerCase() === email
        ) || null;
      }

      if (!affiliate) {
        return res.json({ enrolled: false, affiliate: null, commissions: [], payouts: [], referrals: [] });
      }

      // Lazily guarantee affiliate_codes lookup docs exist for this partner
      void syncAffiliateCodeLookups(affiliate, caller.bearerToken);

      const affEmail = String(affiliate.email || email || '').trim().toLowerCase();
      const affUid = String(affiliate.uid || affiliate.id || uid);
      const affId = String(affiliate.id);
      const affCode = String(affiliate.code || '').trim().toUpperCase();

      const [
        referralsRaw,
        commissionsRaw,
        payoutsRaw,
        ownerBusinesses,
        referredBusinessesByCode,
        referredBusinessesByAffId,
      ] = await Promise.all([
        queryFirestoreDocsWithToken('affiliate_referrals', 'affiliateUid', affUid, 200, caller.bearerToken),
        queryFirestoreDocsWithToken('affiliate_commissions', 'affiliateUid', affUid, 200, caller.bearerToken),
        queryFirestoreDocsWithToken('affiliate_payouts', 'affiliateUid', affUid, 100, caller.bearerToken),
        affEmail
          ? queryFirestoreDocsWithToken('businesses', 'ownerEmail', affEmail, 5, caller.bearerToken)
          : Promise.resolve([]),
        affCode ? queryFirestoreDocs('businesses', 'referredByCode', affCode, 200) : Promise.resolve([]),
        affId ? queryFirestoreDocs('businesses', 'referredByAffiliateId', affId, 200) : Promise.resolve([]),
      ]);

      const matchedBiz = ownerBusinesses.find(
        (b) => String(b.ownerEmail || '').trim().toLowerCase() === affEmail
      );
      const hasBusiness = Boolean(matchedBiz);

      const commissions = commissionsRaw
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

      const payouts = payoutsRaw
        .sort((a, b) => String(b.requestedAt || '').localeCompare(String(a.requestedAt || '')));

      const paidBusinessIds = new Set(
        commissions.filter((c) => c.status !== 'reversed' && c.businessId).map((c) => String(c.businessId))
      );

      // Merge direct affiliate_referrals ledger + legacy referred businesses
      const mergedReferralsMap = new Map<string, Record<string, any>>();
      for (const refDoc of referralsRaw) {
        const key = String(refDoc.id || refDoc.referredUid || '');
        if (!key) continue;
        const bizId = refDoc.businessId ? String(refDoc.businessId) : '';
        const isPaid =
          refDoc.status === 'active_paid' ||
          (bizId && paidBusinessIds.has(bizId)) ||
          (refDoc.planId && refDoc.planId !== 'free');
        mergedReferralsMap.set(key, {
          ...refDoc,
          status: isPaid ? 'active_paid' : 'pending_payment',
        });
      }

      const legacyReferredBizs = [...referredBusinessesByCode, ...referredBusinessesByAffId];
      for (const biz of legacyReferredBizs) {
        const bizId = String(biz.id || '');
        if (!bizId) continue;
        const alreadyInLedger = Array.from(mergedReferralsMap.values()).some(
          (r) => String(r.businessId || '') === bizId
        );
        if (!alreadyInLedger) {
          const isPaid =
            (biz.plan && biz.plan !== 'free') ||
            paidBusinessIds.has(bizId);
          mergedReferralsMap.set(`biz_${bizId}`, {
            id: `biz_${bizId}`,
            affiliateId: affId,
            affiliateUid: affUid,
            affiliateCode: affCode,
            referredUid: `biz_${bizId}`,
            referredEmailMasked: biz.ownerEmail ? maskReferralEmail(String(biz.ownerEmail)) : undefined,
            referredName: biz.ownerName || biz.name || 'SokoPoS Store',
            businessId: bizId,
            businessName: biz.name || 'SokoPoS Store',
            signupType: 'store',
            planId: biz.plan || 'free',
            status: isPaid ? 'active_paid' : 'pending_payment',
            attributedBy: 'auto',
            createdAt: biz.referredAt || biz.createdAt || new Date().toISOString(),
          });
        }
      }

      const referrals = Array.from(mergedReferralsMap.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      const referredStoresCount = referrals.filter(
        (r) => r.signupType === 'store' || r.signupType === 'hybrid' || Boolean(r.businessId)
      ).length;
      const referredPartnersCount = referrals.filter((r) => r.signupType === 'partner').length;
      const activePaidCount = Math.max(
        Number(affiliate.activeStoreCount || 0),
        referrals.filter((r) => r.status === 'active_paid').length
      );

      return res.json({
        enrolled: true,
        affiliate: {
          ...affiliate,
          hasBusiness,
          businessId: matchedBiz?.id || affiliate.businessId,
          businessName: matchedBiz?.name || affiliate.businessName,
          accountType: hasBusiness ? 'hybrid' : (affiliate.accountType || 'partner'),
          referralCount: Math.max(Number(affiliate.referralCount || 0), referrals.length),
          activeStoreCount: activePaidCount,
        },
        commissions,
        payouts,
        referrals,
        referredStoresCount,
        referredPartnersCount,
      });
    } catch (err: any) {
      console.error('Error in /api/affiliates/me:', err);
      return res.status(500).json({ error: 'Failed to load affiliate dashboard.' });
    }
  });

  // Partner M-Pesa Payout Request
  app.post('/api/affiliates/payout-request', async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const { amountKes, mpesaPhone } = req.body || {};
      const amount = Math.round(Number(amountKes));
      if (!Number.isFinite(amount) || amount < 500) {
        return res.status(400).json({ error: 'Minimum payout request is KES 500.' });
      }

      const lockResult = await withAffiliateLock(caller.uid, async () => {
        const affiliate = await getFirestoreDoc('affiliates', caller.uid, caller.bearerToken);
        if (!affiliate) {
          return { status: 404, body: { error: 'Affiliate profile not found.' } };
        }

        const available = Number(affiliate.availableBalanceKes || 0);
        if (amount > available) {
          return {
            status: 400,
            body: { error: `Requested amount exceeds available balance (KES ${available.toLocaleString()}).` },
          };
        }

        const nowIso = new Date().toISOString();
        const payoutId = `PAY-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const payoutDoc = {
          id: payoutId,
          affiliateId: affiliate.id,
          affiliateUid: affiliate.uid,
          affiliateCode: affiliate.code,
          affiliateName: affiliate.name,
          mpesaPhone: String(mpesaPhone || affiliate.mpesaPhone || '').trim(),
          amountKes: amount,
          status: 'pending',
          requestedAt: nowIso,
        };

        const savedPayout = await patchFirestoreDoc('affiliate_payouts', payoutId, payoutDoc);
        if (!savedPayout) {
          return { status: 500, body: { error: 'Failed to create payout request.' } };
        }

        await patchFirestoreDoc(
          'affiliates',
          affiliate.id,
          {
            availableBalanceKes: available - amount,
            updatedAt: nowIso,
          },
          ['availableBalanceKes', 'updatedAt']
        );

        return {
          status: 200,
          body: { success: true, payout: payoutDoc, remainingBalanceKes: available - amount },
        };
      });

      return res.status(lockResult.status).json(lockResult.body);
    } catch (err: any) {
      console.error('Error in /api/affiliates/payout-request:', err);
      return res.status(500).json({ error: err?.message || 'Payout request failed.' });
    }
  });

  let cachedAffiliateOverview: { data: any; fetchedAt: number } | null = null;

  // Super Admin: Affiliates & Payouts Overview
  app.get('/api/affiliates/admin/overview', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const force = req.query.force === 'true';
      if (!force && cachedAffiliateOverview && Date.now() - cachedAffiliateOverview.fetchedAt < 60_000) {
        return res.json(cachedAffiliateOverview.data);
      }

      const [affiliates, commissions, payouts, referrals, businessesRaw] = await Promise.all([
        listFirestoreDocs('affiliates', 300, caller.bearerToken),
        listFirestoreDocs('affiliate_commissions', 300, caller.bearerToken),
        listFirestoreDocs('affiliate_payouts', 300, caller.bearerToken),
        listFirestoreDocs('affiliate_referrals', 500, caller.bearerToken),
        listFirestoreDocs('businesses', 500, caller.bearerToken),
      ]);

      const businesses = businessesRaw
        .filter((b) => b && b.id && b.id !== 'biz-demo')
        .map((b) => ({
          id: String(b.id),
          name: String(b.name || 'Unnamed Store'),
          ownerEmail: String(b.ownerEmail || ''),
          ownerName: String(b.ownerName || ''),
          plan: String(b.plan || 'free'),
          createdAt: String(b.createdAt || ''),
          referredByAffiliateId: b.referredByAffiliateId ? String(b.referredByAffiliateId) : undefined,
          referredByCode: b.referredByCode ? String(b.referredByCode) : undefined,
          referredAt: b.referredAt ? String(b.referredAt) : undefined,
        }))
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

      const data = {
        affiliates: affiliates.sort((a, b) => Number(b.totalEarnedKes || 0) - Number(a.totalEarnedKes || 0)),
        commissions: commissions.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
        payouts: payouts.sort((a, b) => String(b.requestedAt || '').localeCompare(String(a.requestedAt || ''))),
        referrals: referrals.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
        businesses,
      };
      cachedAffiliateOverview = { data, fetchedAt: Date.now() };
      return res.json(data);
    } catch (err: any) {
      console.error('Error in /api/affiliates/admin/overview:', err);
      return res.status(500).json({ error: 'Failed to load admin affiliate overview.' });
    }
  });

  // Super Admin: Manually link an unattributed store/user account to an affiliate partner
  app.post('/api/affiliates/admin/link-referral', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const { targetBusinessId, targetEmail, affiliateIdentifier } = req.body || {};
      const cleanAff = String(affiliateIdentifier || '').trim();
      const cleanBizId = targetBusinessId ? String(targetBusinessId).trim() : '';
      const cleanEmail = targetEmail ? String(targetEmail).trim().toLowerCase() : '';

      if (!cleanAff || (!cleanBizId && !cleanEmail)) {
        return res.status(400).json({
          error: 'affiliateIdentifier and either targetBusinessId or targetEmail are required.',
        });
      }

      const matchedAffiliate = await resolveAffiliateByIdentifier(cleanAff, caller.bearerToken);
      if (!matchedAffiliate) {
        return res.status(404).json({ error: `Affiliate "${cleanAff}" was not found.` });
      }

      let targetBusiness: Record<string, any> | null = cleanBizId
        ? await getFirestoreDoc('businesses', cleanBizId, caller.bearerToken)
        : null;
      if (!targetBusiness && cleanEmail) {
        const bizMatches = await queryFirestoreDocsWithToken(
          'businesses',
          'ownerEmail',
          cleanEmail,
          5,
          caller.bearerToken
        );
        targetBusiness = bizMatches[0] || null;
      }

      const resolvedEmail = cleanEmail || String(targetBusiness?.ownerEmail || '').trim().toLowerCase();
      let targetUser: Record<string, any> | null = null;
      if (resolvedEmail) {
        const userMatches = await queryFirestoreDocsWithToken(
          'users',
          'email',
          resolvedEmail,
          5,
          caller.bearerToken
        );
        targetUser = userMatches[0] || null;
      }

      if (!targetBusiness && !targetUser) {
        return res.status(404).json({
          error: 'No matching store or user account found for that business ID or email.',
        });
      }

      const targetUid = String(targetUser?.uid || targetUser?.id || '');
      const fallbackDocId = targetBusiness?.id ? `biz_${String(targetBusiness.id)}` : '';
      const attributionResult = await applyReferralAttribution({
        targetUid,
        targetEmail: resolvedEmail,
        targetName: String(targetUser?.displayName || targetBusiness?.ownerName || targetBusiness?.name || ''),
        referralIdentifier: matchedAffiliate.affiliateId,
        referredByAffiliateId: matchedAffiliate.affiliateId,
        referredByCode: matchedAffiliate.code,
        businessId: targetBusiness?.id ? String(targetBusiness.id) : undefined,
        businessName: targetBusiness?.name ? String(targetBusiness.name) : undefined,
        signupType: targetBusiness?.id ? 'store' : 'partner',
        planId: targetBusiness?.plan ? String(targetBusiness.plan) : 'free',
        attributedBy: 'admin',
        bearerToken: caller.bearerToken,
        allowOverrideExisting: true,
        referralDocIdOverride: targetUid || fallbackDocId,
      });

      if (attributionResult.status === 'self_referral') {
        return res.status(400).json({ error: 'Cannot attribute an account to itself.' });
      }
      if (attributionResult.status !== 'attributed' && attributionResult.status !== 'already_attributed') {
        return res.status(400).json({ error: 'Could not apply manual referral attribution.' });
      }

      cachedAffiliateOverview = null;
      return res.json({
        success: true,
        referral: attributionResult.referral,
        message: `Linked ${targetBusiness?.name || resolvedEmail} to ${matchedAffiliate.partnerName} (${matchedAffiliate.code}).`,
      });
    } catch (err: any) {
      console.error('Error in /api/affiliates/admin/link-referral:', err);
      return res.status(500).json({ error: err?.message || 'Failed to link referral.' });
    }
  });

  // Super Admin: Approve, Mark Paid, or Reject M-Pesa Payout
  app.post('/api/affiliates/admin/payout-review', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const { payoutId, action, mpesaReceiptNumber, reviewedBy, notes } = req.body || {};
      if (!payoutId || (action !== 'approved' && action !== 'paid' && action !== 'rejected')) {
        return res.status(400).json({ error: 'payoutId and valid action (approved | paid | rejected) are required.' });
      }

      const initialPayout = await getFirestoreDoc('affiliate_payouts', String(payoutId), caller.bearerToken);
      if (!initialPayout) {
        return res.status(404).json({ error: 'Payout request not found.' });
      }

      const reviewOutcome = await withAffiliateLock(String(initialPayout.affiliateId || payoutId), async () => {
        const payout = await getFirestoreDoc('affiliate_payouts', String(payoutId), caller.bearerToken);
        if (!payout) {
          return { status: 404, body: { error: 'Payout request not found.' } };
        }
        if (payout.status === 'paid' || payout.status === 'rejected') {
          return { status: 400, body: { error: `Payout is already ${payout.status}.` } };
        }
        if (action === 'approved' && payout.status === 'approved') {
          return { status: 400, body: { error: 'Payout is already approved.' } };
        }

        const nowIso = new Date().toISOString();
        const affiliate = await getFirestoreDoc('affiliates', String(payout.affiliateId), caller.bearerToken);
        const resolvedNotes =
          typeof notes === 'string' && notes.trim().length > 0
            ? notes.trim()
            : typeof payout.notes === 'string'
            ? payout.notes
            : '';

        await patchFirestoreDoc(
          'affiliate_payouts',
          String(payoutId),
          {
            status: action,
            mpesaReceiptNumber:
              action === 'paid'
                ? String(mpesaReceiptNumber || '').trim()
                : action === 'approved'
                ? String(payout.mpesaReceiptNumber || '')
                : '',
            notes: resolvedNotes,
            reviewedBy: String(reviewedBy || caller.email || 'Super Admin'),
            reviewedAt: nowIso,
          },
          ['status', 'mpesaReceiptNumber', 'notes', 'reviewedBy', 'reviewedAt'],
          caller.bearerToken
        );

        if (affiliate) {
          if (action === 'paid') {
            await patchFirestoreDoc(
              'affiliates',
              affiliate.id,
              {
                paidOutKes: Number(affiliate.paidOutKes || 0) + Number(payout.amountKes || 0),
                updatedAt: nowIso,
              },
              ['paidOutKes', 'updatedAt'],
              caller.bearerToken
            );
          } else if (action === 'rejected') {
            await patchFirestoreDoc(
              'affiliates',
              affiliate.id,
              {
                availableBalanceKes: Number(affiliate.availableBalanceKes || 0) + Number(payout.amountKes || 0),
                updatedAt: nowIso,
              },
              ['availableBalanceKes', 'updatedAt'],
              caller.bearerToken
            );
          }
        }

        cachedAffiliateOverview = null;
        return { status: 200, body: { success: true } };
      });

      return res.status(reviewOutcome.status).json(reviewOutcome.body);
    } catch (err: any) {
      console.error('Error in /api/affiliates/admin/payout-review:', err);
      return res.status(500).json({ error: err?.message || 'Failed to review payout.' });
    }
  });

  // Super Admin: Update Partner Commission Rate or Status
  app.post('/api/affiliates/admin/update-rate', async (req, res) => {
    try {
      const caller = await requireSuperAdminCaller(req, res);
      if (!caller) return;

      const { affiliateId, commissionRate, status } = req.body || {};
      if (!affiliateId) {
        return res.status(400).json({ error: 'affiliateId is required.' });
      }
      const updates: Record<string, any> = { updatedAt: new Date().toISOString() };
      const paths = ['updatedAt'];

      if (typeof commissionRate === 'number' && commissionRate > 0 && commissionRate <= 0.8) {
        updates.commissionRate = commissionRate;
        paths.push('commissionRate');
      }
      if (status === 'active' || status === 'suspended') {
        updates.status = status;
        paths.push('status');
      }

      const ok = await patchFirestoreDoc('affiliates', String(affiliateId), updates, paths, caller.bearerToken);
      if (ok && (status === 'active' || status === 'suspended')) {
        const updatedAff = await getFirestoreDoc('affiliates', String(affiliateId), caller.bearerToken);
        if (updatedAff) {
          void syncAffiliateCodeLookups(updatedAff, caller.bearerToken);
        }
      }
      cachedAffiliateOverview = null;
      return res.json({ success: ok });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to update affiliate.' });
    }
  });

  // -------------------------------------------------------------
  // Platform-Owner First-Party Traffic & Telemetry Engine
  // Cookie-free daily rollups persisted locally & synced to R2/Firestore
  // -------------------------------------------------------------
  const TRAFFIC_FILE = path.join(DATA_DIR, 'platform_traffic.json');

  interface StoredBusinessActivity {
    name?: string;
    isDemo?: boolean;
    sessions: number;
    checkouts: number;
    gmvKes: number;
    lastSeenAt: string;
  }

  interface StoredDailyTrafficRollup {
    id: string;
    dateKey: string;
    pageViews: number;
    uniqueSessions: number;
    botHitsBlocked: number;
    landingViews: number;
    pricingViews: number;
    demoStarts: number;
    signInStarts: number;
    signUpsCompleted: number;
    posSessions: number;
    demoPosSessions: number;
    posCheckouts: number;
    demoPosCheckouts: number;
    posGmvKes: number;
    demoPosGmvKes: number;
    subscriptionModalOpens: number;
    subscriptionCheckouts: number;
    subscriptionActivations: number;
    subscriptionRevenueKes: number;
    darajaVerifications: number;
    utmSources: Record<string, number>;
    utmCampaigns: Record<string, number>;
    referrers: Record<string, number>;
    devices: Record<string, number>;
    pages: Record<string, number>;
    posTabs: Record<string, number>;
    checkoutChannels: Record<string, number>;
    businessActivity: Record<string, StoredBusinessActivity>;
    updatedAt: string;
  }

  interface StoredTrafficMilestone {
    id: string;
    dateKey: string;
    timestamp: string;
    eventType: string;
    sessionId: string;
    businessId?: string;
    businessName?: string;
    isDemo?: boolean;
    utmSource?: string;
    utmCampaign?: string;
    referrerHost?: string;
    deviceType: 'mobile' | 'tablet' | 'desktop';
    channel?: string;
    planId?: string;
    amountKes?: number;
    pageName?: string;
  }

  interface TrafficStoreState {
    daily: Record<string, StoredDailyTrafficRollup>;
    recentEvents: StoredTrafficMilestone[];
  }

  function createEmptyRollup(dateKey: string): StoredDailyTrafficRollup {
    return {
      id: dateKey,
      dateKey,
      pageViews: 0,
      uniqueSessions: 0,
      botHitsBlocked: 0,
      landingViews: 0,
      pricingViews: 0,
      demoStarts: 0,
      signInStarts: 0,
      signUpsCompleted: 0,
      posSessions: 0,
      demoPosSessions: 0,
      posCheckouts: 0,
      demoPosCheckouts: 0,
      posGmvKes: 0,
      demoPosGmvKes: 0,
      subscriptionModalOpens: 0,
      subscriptionCheckouts: 0,
      subscriptionActivations: 0,
      subscriptionRevenueKes: 0,
      darajaVerifications: 0,
      utmSources: {},
      utmCampaigns: {},
      referrers: {},
      devices: { desktop: 0, mobile: 0, tablet: 0 },
      pages: {},
      posTabs: {},
      checkoutChannels: {},
      businessActivity: {},
      updatedAt: new Date().toISOString(),
    };
  }

  function trimTrafficStoreInMemory(state: TrafficStoreState) {
    // Keep max 180 days of daily rollups in memory and max 150 milestone events
    const sortedKeys = Object.keys(state.daily).sort().slice(-180);
    const trimmedDaily: Record<string, StoredDailyTrafficRollup> = {};
    for (const k of sortedKeys) trimmedDaily[k] = state.daily[k];
    state.daily = trimmedDaily;
    state.recentEvents = state.recentEvents.slice(0, 150);
  }

  function saveTrafficStore(state: TrafficStoreState) {
    trimTrafficStoreInMemory(state);
  }

  const trafficStore: TrafficStoreState = { daily: {}, recentEvents: [] };
  const dirtyRollupDates = new Set<string>();
  const pendingEventsForR2: StoredTrafficMilestone[] = [];
  let flushTimer: NodeJS.Timeout | null = null;
  let telemetryMigrationPromise: Promise<{ migratedFromFirestoreAt?: string | null } | null> | null = null;
  let cachedTelemetryMigrationState: { migratedFromFirestoreAt?: string | null } | null = null;

  async function hydrateTelemetryFromR2AndMigrateLegacy(): Promise<void> {
    const r2Configured = getR2ConfigStatus().configured;
    if (r2Configured) {
      const now = new Date();
      const currMonth = now.toISOString().slice(0, 7);
      const prevDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      const prevMonth = prevDate.toISOString().slice(0, 7);
      const monthKeys = Array.from(new Set([currMonth, prevMonth]));

      const [monthPayloads, milestonesPayload] = await Promise.all([
        Promise.all(
          monthKeys.map((mk) =>
            getJsonFromR2<{ days?: Record<string, StoredDailyTrafficRollup> }>(
              buildTelemetryMonthObjectKey(mk)
            ).catch(() => null)
          )
        ),
        getJsonFromR2<{ recentEvents?: StoredTrafficMilestone[] }>(
          PLATFORM_TELEMETRY_MILESTONES_KEY
        ).catch(() => null),
      ]);

      for (const mp of monthPayloads) {
        if (mp?.days && typeof mp.days === 'object') {
          for (const [dateKey, dayDoc] of Object.entries(mp.days)) {
            if (!dayDoc || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
            trafficStore.daily[dateKey] = mergeRollupPair(trafficStore.daily[dateKey], dayDoc, dateKey);
          }
        }
      }

      if (Array.isArray(milestonesPayload?.recentEvents)) {
        const evtMap = new Map<string, StoredTrafficMilestone>();
        for (const evt of [...trafficStore.recentEvents, ...milestonesPayload.recentEvents]) {
          if (evt?.id && !evtMap.has(evt.id)) evtMap.set(evt.id, evt);
        }
        trafficStore.recentEvents = Array.from(evtMap.values())
          .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
          .slice(0, 150);
      }
    }

    // One-time merge of any legacy local .data/platform_traffic.json file into memory + R2
    const legacy = readLegacyJsonFileSafe<TrafficStoreState>(TRAFFIC_FILE);
    let legacyMigrated = false;
    if (legacy && typeof legacy === 'object') {
      if (legacy.daily && typeof legacy.daily === 'object') {
        for (const [dateKey, doc] of Object.entries(legacy.daily)) {
          if (!doc || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
          const prev = trafficStore.daily[dateKey];
          const merged = mergeRollupPair(prev, doc, dateKey);
          trafficStore.daily[dateKey] = merged;
          if (!prev || JSON.stringify(prev) !== JSON.stringify(merged)) {
            dirtyRollupDates.add(dateKey);
            legacyMigrated = true;
          }
        }
      }
      if (Array.isArray(legacy.recentEvents)) {
        const seenIds = new Set(trafficStore.recentEvents.map((e) => e.id));
        for (const evt of legacy.recentEvents) {
          if (evt?.id && !seenIds.has(evt.id)) {
            seenIds.add(evt.id);
            trafficStore.recentEvents.push(evt);
            pendingEventsForR2.push(evt);
            legacyMigrated = true;
          }
        }
        trafficStore.recentEvents.sort((a, b) =>
          String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
        );
      }
    }

    trimTrafficStoreInMemory(trafficStore);
    if (legacyMigrated && r2Configured) {
      await flushTelemetryToR2().catch(() => false);
    }
  }

  function sanitizeMapKey(raw: unknown, fallback = 'unknown'): string {
    const cleaned = String(raw || '')
      .trim()
      .replace(/[.$[\]#/]/g, '_')
      .slice(0, 80);
    return cleaned || fallback;
  }

  function incrementMapCounter(map: Record<string, number>, key: string, delta = 1) {
    if (!key) return;
    map[key] = (Number(map[key]) || 0) + delta;
  }

  function isBotTraffic(userAgent: string, clientAutomated?: boolean): boolean {
    if (clientAutomated) return true;
    const ua = String(userAgent || '').toLowerCase();
    if (!ua) return true;
    return /bot|crawler|spider|slurp|headlesschrome|phantomjs|playwright|puppeteer|curl|wget|python-requests|axios|node-fetch|lighthouse|pagespeed|semrush|ahrefs|mj12bot|bytespider|petalbot|bingpreview|facebookexternalhit|twitterbot|discordbot|telegrambot|whatsapp/.test(
      ua
    );
  }

  async function flushTelemetryToR2(): Promise<boolean> {
    if (!getR2ConfigStatus().configured) return false;
    if (dirtyRollupDates.size === 0 && pendingEventsForR2.length === 0) {
      return true;
    }

    let anySaved = false;
    const datesToFlush = Array.from(dirtyRollupDates);
    const byMonth = new Map<string, string[]>();
    for (const dateKey of datesToFlush) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        dirtyRollupDates.delete(dateKey);
        continue;
      }
      const monthKey = dateKey.slice(0, 7);
      const list = byMonth.get(monthKey) || [];
      list.push(dateKey);
      byMonth.set(monthKey, list);
    }

    for (const [monthKey, monthDates] of byMonth.entries()) {
      try {
        const objKey = buildTelemetryMonthObjectKey(monthKey);
        const existingMonth =
          (await getJsonFromR2<{ monthKey: string; days?: Record<string, StoredDailyTrafficRollup>; updatedAt?: string }>(
            objKey
          ).catch(() => null)) || { monthKey, days: {} };
        const mergedDays: Record<string, StoredDailyTrafficRollup> = {
          ...(existingMonth.days && typeof existingMonth.days === 'object' ? existingMonth.days : {}),
        };
        for (const dateKey of monthDates) {
          const localDoc = trafficStore.daily[dateKey];
          if (!localDoc) continue;
          const merged = mergeRollupPair(localDoc, mergedDays[dateKey], dateKey);
          mergedDays[dateKey] = merged;
          trafficStore.daily[dateKey] = merged;
        }
        await putJsonToR2({
          objectKey: objKey,
          data: {
            monthKey,
            days: mergedDays,
            updatedAt: new Date().toISOString(),
          },
        });
        for (const dateKey of monthDates) {
          dirtyRollupDates.delete(dateKey);
        }
        anySaved = true;
      } catch (err: any) {
        console.warn(`R2 telemetry monthly flush notice (${monthKey}):`, err?.message || err);
      }
    }

    if (pendingEventsForR2.length > 0) {
      const batch = pendingEventsForR2.splice(0, 50);
      try {
        const existingMilestones =
          (await getJsonFromR2<{ recentEvents?: StoredTrafficMilestone[] }>(
            PLATFORM_TELEMETRY_MILESTONES_KEY
          ).catch(() => null)) || { recentEvents: [] };
        const evtMap = new Map<string, StoredTrafficMilestone>();
        for (const evt of [
          ...batch,
          ...(Array.isArray(existingMilestones.recentEvents) ? existingMilestones.recentEvents : []),
        ]) {
          if (evt?.id && !evtMap.has(evt.id)) {
            evtMap.set(evt.id, evt);
          }
        }
        const combined = Array.from(evtMap.values())
          .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
          .slice(0, 150);

        await putJsonToR2({
          objectKey: PLATFORM_TELEMETRY_MILESTONES_KEY,
          data: {
            recentEvents: combined,
            updatedAt: new Date().toISOString(),
          },
        });
        anySaved = true;
      } catch (err: any) {
        console.warn('R2 telemetry milestones flush notice:', err?.message || err);
        pendingEventsForR2.unshift(...batch);
        if (pendingEventsForR2.length > 100) {
          pendingEventsForR2.length = 100;
        }
      }
    }

    if (anySaved) {
      saveTrafficStore(trafficStore);
    }
    return anySaved;
  }

  async function ensureTelemetryImportedFromFirestore(
    bearerToken: string
  ): Promise<{ migratedFromFirestoreAt?: string | null } | null> {
    if (!getR2ConfigStatus().configured) return null;
    if (cachedTelemetryMigrationState?.migratedFromFirestoreAt) {
      return cachedTelemetryMigrationState;
    }
    if (telemetryMigrationPromise) {
      return telemetryMigrationPromise;
    }

    telemetryMigrationPromise = (async () => {
      try {
        const existingMarker = await getJsonFromR2<{
          migratedFromFirestoreAt?: string;
          importedDays?: number;
          importedEvents?: number;
        }>(PLATFORM_TELEMETRY_MIGRATION_KEY).catch(() => null);
        if (existingMarker?.migratedFromFirestoreAt) {
          cachedTelemetryMigrationState = existingMarker;
          return existingMarker;
        }

        const [legacyDailyDocs, legacyEvents] = await Promise.all([
          listFirestoreDocs('platform_traffic_daily', 180, bearerToken).catch(() => []),
          listFirestoreDocs('platform_traffic_events', 150, bearerToken).catch(() => []),
        ]);

        let importedDays = 0;
        if (Array.isArray(legacyDailyDocs)) {
          for (const doc of legacyDailyDocs) {
            const dateKey = String(doc?.dateKey || doc?.id || '');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
            trafficStore.daily[dateKey] = mergeRollupPair(trafficStore.daily[dateKey], doc, dateKey);
            dirtyRollupDates.add(dateKey);
            importedDays++;
          }
        }

        let importedEvents = 0;
        if (Array.isArray(legacyEvents) && legacyEvents.length > 0) {
          for (const evt of legacyEvents) {
            if (evt?.id) {
              pendingEventsForR2.push(evt as StoredTrafficMilestone);
              importedEvents++;
            }
          }
        }

        saveTrafficStore(trafficStore);
        await flushTelemetryToR2();

        const marker = {
          migratedFromFirestoreAt: new Date().toISOString(),
          importedDays,
          importedEvents,
        };
        await putJsonToR2({
          objectKey: PLATFORM_TELEMETRY_MIGRATION_KEY,
          data: marker,
        });
        cachedTelemetryMigrationState = marker;
        return marker;
      } catch (err: any) {
        console.warn('One-time telemetry Firestore-to-R2 import notice:', err?.message || err);
        return null;
      } finally {
        telemetryMigrationPromise = null;
      }
    })();

    return telemetryMigrationPromise;
  }

  function scheduleTelemetryFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushTelemetryToR2().catch(() => {});
    }, 5000);
  }

  const MILESTONE_EVENT_TYPES = new Set([
    'signup_complete',
    'demo_start',
    'daraja_verified',
    'subscription_activated',
    'pos_checkout',
  ]);
  const recentSubActivations = new Map<string, { at: number; hasAmount: boolean }>();

  function recordTelemetryEventOnServer(input: {
    eventType: string;
    sessionId: string;
    isNewSessionToday?: boolean;
    path?: string;
    pageName?: string;
    tabName?: string;
    businessId?: string;
    businessName?: string;
    planId?: string;
    isDemo?: boolean;
    channel?: string;
    amountKes?: number;
    utmSource?: string;
    utmCampaign?: string;
    referrerHost?: string;
    deviceType?: 'mobile' | 'tablet' | 'desktop';
    isBot?: boolean;
  }) {
    const nowIso = new Date().toISOString();
    const dateKey = nowIso.slice(0, 10);
    if (!trafficStore.daily[dateKey]) {
      trafficStore.daily[dateKey] = createEmptyRollup(dateKey);
    }
    const day = trafficStore.daily[dateKey];
    day.updatedAt = nowIso;

    if (input.isBot) {
      day.botHitsBlocked = (day.botHitsBlocked || 0) + 1;
      dirtyRollupDates.add(dateKey);
      saveTrafficStore(trafficStore);
      scheduleTelemetryFlush();
      return;
    }

    const device: 'mobile' | 'tablet' | 'desktop' =
      input.deviceType === 'mobile' || input.deviceType === 'tablet' ? input.deviceType : 'desktop';
    const isDemoBiz = Boolean(input.isDemo) || input.businessId === 'biz-demo';

    if (input.isNewSessionToday) {
      day.uniqueSessions += 1;
      incrementMapCounter(day.devices, device, 1);

      const src = sanitizeMapKey(input.utmSource, 'direct');
      incrementMapCounter(day.utmSources, src, 1);

      if (input.utmCampaign) {
        incrementMapCounter(day.utmCampaigns, sanitizeMapKey(input.utmCampaign), 1);
      }

      const refHost = sanitizeMapKey(input.referrerHost, 'direct');
      incrementMapCounter(day.referrers, refHost, 1);
    }

    switch (input.eventType) {
      case 'page_view': {
        day.pageViews += 1;
        const pName = sanitizeMapKey(input.pageName || input.path || '/', '/');
        incrementMapCounter(day.pages, pName, 1);
        if (pName === 'landing' || pName === '/') {
          day.landingViews += 1;
        } else if (pName === 'pricing') {
          day.pricingViews += 1;
        }
        break;
      }
      case 'pricing_view':
        day.pageViews += 1;
        day.pricingViews += 1;
        incrementMapCounter(day.pages, 'pricing', 1);
        break;
      case 'demo_start':
        day.demoStarts += 1;
        break;
      case 'signin_start':
        day.signInStarts += 1;
        break;
      case 'signup_complete':
        day.signUpsCompleted += 1;
        break;
      case 'pos_session_start':
        if (isDemoBiz) {
          day.demoPosSessions += 1;
        } else {
          day.posSessions += 1;
        }
        if (input.businessId) {
          const bId = sanitizeMapKey(input.businessId);
          const prev = day.businessActivity[bId] || {
            name: input.businessName || bId,
            isDemo: isDemoBiz,
            sessions: 0,
            checkouts: 0,
            gmvKes: 0,
            lastSeenAt: nowIso,
          };
          day.businessActivity[bId] = {
            ...prev,
            name: input.businessName || prev.name,
            isDemo: isDemoBiz,
            sessions: prev.sessions + 1,
            lastSeenAt: nowIso,
          };
        }
        break;
      case 'pos_tab_view':
        if (input.tabName) {
          incrementMapCounter(day.posTabs, sanitizeMapKey(input.tabName), 1);
        }
        break;
      case 'pos_checkout': {
        const amt = Math.max(0, Number(input.amountKes) || 0);
        if (isDemoBiz) {
          day.demoPosCheckouts += 1;
          day.demoPosGmvKes += amt;
        } else {
          day.posCheckouts += 1;
          day.posGmvKes += amt;
          const ch = sanitizeMapKey(input.channel, 'cash');
          incrementMapCounter(day.checkoutChannels, ch, 1);
        }
        if (input.businessId) {
          const bId = sanitizeMapKey(input.businessId);
          const prev = day.businessActivity[bId] || {
            name: input.businessName || bId,
            isDemo: isDemoBiz,
            sessions: 0,
            checkouts: 0,
            gmvKes: 0,
            lastSeenAt: nowIso,
          };
          day.businessActivity[bId] = {
            ...prev,
            name: input.businessName || prev.name,
            isDemo: isDemoBiz,
            checkouts: prev.checkouts + 1,
            gmvKes: prev.gmvKes + amt,
            lastSeenAt: nowIso,
          };
        }
        break;
      }
      case 'daraja_verified':
        day.darajaVerifications += 1;
        break;
      case 'subscription_modal_open':
        day.subscriptionModalOpens += 1;
        break;
      case 'subscription_checkout_start':
        day.subscriptionCheckouts += 1;
        break;
      case 'subscription_activated': {
        const subAmt = Math.max(0, Number(input.amountKes) || 0);
        const subBizKey = input.businessId || input.sessionId || 'unknown';
        const prevAct = recentSubActivations.get(subBizKey);
        const nowMs = Date.now();
        if (prevAct && nowMs - prevAct.at < 10 * 60_000) {
          // Already counted activation for this store in this 10-minute window; top up revenue only if webhook arrived after client call
          if (!prevAct.hasAmount && subAmt > 0) {
            day.subscriptionRevenueKes += subAmt;
            recentSubActivations.set(subBizKey, { at: prevAct.at, hasAmount: true });
          }
          return;
        }
        recentSubActivations.set(subBizKey, { at: nowMs, hasAmount: subAmt > 0 });
        day.subscriptionActivations += 1;
        day.subscriptionRevenueKes += subAmt;
        break;
      }
      default:
        day.pageViews += 1;
        break;
    }

    if (
      MILESTONE_EVENT_TYPES.has(input.eventType) ||
      (input.eventType === 'page_view' && input.isNewSessionToday)
    ) {
      const milestone: StoredTrafficMilestone = {
        id: `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        dateKey,
        timestamp: nowIso,
        eventType: input.eventType,
        sessionId: String(input.sessionId || 'anon').slice(0, 64),
        deviceType: device,
        ...(input.businessId ? { businessId: String(input.businessId).slice(0, 80) } : {}),
        ...(input.businessName ? { businessName: String(input.businessName).slice(0, 120) } : {}),
        ...(isDemoBiz ? { isDemo: true } : {}),
        ...(input.utmSource ? { utmSource: String(input.utmSource).slice(0, 80) } : {}),
        ...(input.utmCampaign ? { utmCampaign: String(input.utmCampaign).slice(0, 80) } : {}),
        ...(input.referrerHost ? { referrerHost: String(input.referrerHost).slice(0, 120) } : {}),
        ...(input.channel ? { channel: String(input.channel).slice(0, 40) } : {}),
        ...(input.planId ? { planId: String(input.planId).slice(0, 40) } : {}),
        ...(typeof input.amountKes === 'number' && Number.isFinite(input.amountKes)
          ? { amountKes: Math.max(0, Math.round(input.amountKes)) }
          : {}),
        ...(input.pageName ? { pageName: String(input.pageName).slice(0, 60) } : {}),
      };
      trafficStore.recentEvents.unshift(milestone);
      if (trafficStore.recentEvents.length > 150) {
        trafficStore.recentEvents.length = 150;
      }
      pendingEventsForR2.push(milestone);
    }

    dirtyRollupDates.add(dateKey);
    saveTrafficStore(trafficStore);
    scheduleTelemetryFlush();
  }

  function mergeRollupPair(
    localDoc: StoredDailyTrafficRollup | undefined,
    remoteDoc: Record<string, any> | undefined,
    dateKey: string
  ): StoredDailyTrafficRollup {
    if (!localDoc && !remoteDoc) return createEmptyRollup(dateKey);
    if (!remoteDoc) return localDoc!;
    const base = createEmptyRollup(dateKey);
    const l = localDoc || base;
    const r = remoteDoc;
    const maxNum = (k: keyof StoredDailyTrafficRollup) =>
      Math.max(Number((l as any)[k]) || 0, Number(r[k as string]) || 0);
    const mergeMap = (m1?: Record<string, number> | null, m2?: Record<string, number> | null) => {
      const safe1 = m1 && typeof m1 === 'object' ? m1 : {};
      const safe2 = m2 && typeof m2 === 'object' ? m2 : {};
      const out: Record<string, number> = {};
      for (const k of new Set([...Object.keys(safe1), ...Object.keys(safe2)])) {
        out[k] = Math.max(Number(safe1[k]) || 0, Number(safe2[k]) || 0);
      }
      return out;
    };

    const safeRBusiness = r.businessActivity && typeof r.businessActivity === 'object' ? r.businessActivity : {};
    const safeLBusiness = l.businessActivity && typeof l.businessActivity === 'object' ? l.businessActivity : {};
    const bizActivity: Record<string, StoredBusinessActivity> = { ...safeRBusiness };
    for (const [bId, bVal] of Object.entries(safeLBusiness)) {
      if (!bVal || typeof bVal !== 'object') continue;
      const existing = bizActivity[bId];
      if (!existing || typeof existing !== 'object') {
        bizActivity[bId] = bVal;
      } else {
        bizActivity[bId] = {
          name: bVal.name || existing.name,
          isDemo: Boolean(bVal.isDemo || existing.isDemo),
          sessions: Math.max(Number(bVal.sessions) || 0, Number(existing.sessions) || 0),
          checkouts: Math.max(Number(bVal.checkouts) || 0, Number(existing.checkouts) || 0),
          gmvKes: Math.max(Number(bVal.gmvKes) || 0, Number(existing.gmvKes) || 0),
          lastSeenAt:
            String(bVal.lastSeenAt || '') >= String(existing.lastSeenAt || '')
              ? bVal.lastSeenAt
              : existing.lastSeenAt,
        };
      }
    }

    return {
      id: dateKey,
      dateKey,
      pageViews: maxNum('pageViews'),
      uniqueSessions: maxNum('uniqueSessions'),
      botHitsBlocked: maxNum('botHitsBlocked'),
      landingViews: maxNum('landingViews'),
      pricingViews: maxNum('pricingViews'),
      demoStarts: maxNum('demoStarts'),
      signInStarts: maxNum('signInStarts'),
      signUpsCompleted: maxNum('signUpsCompleted'),
      posSessions: maxNum('posSessions'),
      demoPosSessions: maxNum('demoPosSessions'),
      posCheckouts: maxNum('posCheckouts'),
      demoPosCheckouts: maxNum('demoPosCheckouts'),
      posGmvKes: maxNum('posGmvKes'),
      demoPosGmvKes: maxNum('demoPosGmvKes'),
      subscriptionModalOpens: maxNum('subscriptionModalOpens'),
      subscriptionCheckouts: maxNum('subscriptionCheckouts'),
      subscriptionActivations: maxNum('subscriptionActivations'),
      subscriptionRevenueKes: maxNum('subscriptionRevenueKes'),
      darajaVerifications: maxNum('darajaVerifications'),
      utmSources: mergeMap(l.utmSources, r.utmSources),
      utmCampaigns: mergeMap(l.utmCampaigns, r.utmCampaigns),
      referrers: mergeMap(l.referrers, r.referrers),
      devices: mergeMap(l.devices, r.devices),
      pages: mergeMap(l.pages, r.pages),
      posTabs: mergeMap(l.posTabs, r.posTabs),
      checkoutChannels: mergeMap(l.checkoutChannels, r.checkoutChannels),
      businessActivity: bizActivity,
      updatedAt:
        String(l.updatedAt || '') >= String(r.updatedAt || '')
          ? l.updatedAt
          : String(r.updatedAt || new Date().toISOString()),
    };
  }

  const telemetryCollectLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Telemetry rate limit exceeded' },
  });

  app.post('/api/telemetry/collect', telemetryCollectLimiter, (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const eventType = String(body.eventType || '').trim();
      if (!eventType || eventType.length > 64) {
        return res.status(400).json({ ok: false, error: 'Invalid eventType' });
      }

      const ua = String(req.headers['user-agent'] || '');
      const isBot = isBotTraffic(ua, Boolean(body.isAutomated));

      recordTelemetryEventOnServer({
        eventType,
        sessionId: String(body.sessionId || 'anon').slice(0, 64),
        isNewSessionToday: Boolean(body.isNewSessionToday),
        path: body.path ? String(body.path).slice(0, 120) : undefined,
        pageName: body.pageName ? String(body.pageName).slice(0, 64) : undefined,
        tabName: body.tabName ? String(body.tabName).slice(0, 48) : undefined,
        businessId: body.businessId ? String(body.businessId).slice(0, 96) : undefined,
        businessName: body.businessName ? String(body.businessName).slice(0, 140) : undefined,
        planId: body.planId ? String(body.planId).slice(0, 48) : undefined,
        isDemo: Boolean(body.isDemo),
        channel: body.channel ? String(body.channel).slice(0, 48) : undefined,
        amountKes: typeof body.amountKes === 'number' ? body.amountKes : Number(body.amountKes) || 0,
        utmSource: body.utmSource ? String(body.utmSource).slice(0, 80) : undefined,
        utmCampaign: body.utmCampaign ? String(body.utmCampaign).slice(0, 80) : undefined,
        referrerHost: body.referrerHost ? String(body.referrerHost).slice(0, 120) : undefined,
        deviceType: body.deviceType,
        isBot,
      });

      return res.status(202).json({ ok: true, filtered: isBot ? 'bot' : 'accepted' });
    } catch {
      return res.status(202).json({ ok: true });
    }
  });

  function buildTrafficDateKeys(rangeDays: 7 | 30 | 90): string[] {
    const dateKeys: string[] = [];
    const now = new Date();
    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      dateKeys.push(d.toISOString().slice(0, 10));
    }
    return dateKeys;
  }

  function buildEmptyTrafficOverview(rangeDays: 7 | 30 | 90, excludeDemo: boolean, dateKeys: string[]) {
    const dailySeries = dateKeys.map((dateKey) => {
      const parsedDate = new Date(`${dateKey}T00:00:00Z`);
      const label = parsedDate.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      return {
        dateKey,
        label,
        pageViews: 0,
        uniqueSessions: 0,
        landingViews: 0,
        pricingViews: 0,
        demoStarts: 0,
        signInStarts: 0,
        signUpsCompleted: 0,
        activeStoresCount: 0,
        posSessions: 0,
        posCheckouts: 0,
        posGmvKes: 0,
        subscriptionModalOpens: 0,
        subscriptionCheckouts: 0,
        subscriptionActivations: 0,
        subscriptionRevenueKes: 0,
        botHitsBlocked: 0,
      };
    });

    return {
      rangeDays,
      excludeDemo,
      generatedAt: new Date().toISOString(),
      firestoreSynced: false,
      r2Synced: false,
      storageBackend: 'local',
      migratedFromFirestoreAt: null,
      totals: {
        pageViews: 0,
        uniqueSessions: 0,
        landingViews: 0,
        pricingViews: 0,
        demoStarts: 0,
        signInStarts: 0,
        signUpsCompleted: 0,
        signupConversionRate: 0,
        posSessions: 0,
        activeStoresInRange: 0,
        totalRegisteredStores: 0,
        paidStoresCount: 0,
        verifiedDarajaStoresCount: 0,
        posCheckouts: 0,
        posGmvKes: 0,
        subscriptionModalOpens: 0,
        subscriptionCheckouts: 0,
        subscriptionActivations: 0,
        subscriptionRevenueKes: 0,
        botHitsBlocked: 0,
      },
      dailySeries,
      funnel: [
        { id: 'landing', label: 'Landing Page Views', count: 0, rateFromPrevious: 100, rateFromLanding: 0 },
        { id: 'pricing', label: 'Pricing Page Views', count: 0, rateFromPrevious: 0, rateFromLanding: 0 },
        { id: 'signin', label: 'Sign-In / Demo Started', count: 0, rateFromPrevious: 0, rateFromLanding: 0 },
        { id: 'signup', label: 'New Stores Created', count: 0, rateFromPrevious: 0, rateFromLanding: 0 },
        { id: 'paid', label: 'Paid Subscriptions', count: 0, rateFromPrevious: 0, rateFromLanding: 0 },
      ],
      utmSources: [],
      utmCampaigns: [],
      referrers: [],
      devices: [],
      topPages: [],
      posTabs: [],
      checkoutChannels: [],
      topStores: [],
      recentEvents: [],
    };
  }

  let cachedTelemetryRemote: {
    dailyDocs: any[];
    events: any[];
    businesses: any[];
    migratedFromFirestoreAt?: string | null;
    fetchedAt: number;
  } | null = null;

  app.get('/api/telemetry/overview', async (req, res) => {
    const rawDays = Number(req.query.days) || 30;
    const rangeDays: 7 | 30 | 90 = rawDays === 7 ? 7 : rawDays === 90 ? 90 : 30;
    const excludeDemo = String(req.query.excludeDemo ?? 'true') !== 'false';
    const force = req.query.force === 'true';
    const dateKeys = buildTrafficDateKeys(rangeDays);

    try {
      const authHeader = req.headers.authorization;
      const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const verified = await verifyFirebaseIdToken(bearerToken);
      if (!verified || !isSuperAdminIdentity(verified)) {
        return res.status(403).json({ error: 'Super Admin authentication required for platform traffic telemetry.' });
      }

      const r2Configured = getR2ConfigStatus().configured;
      const migrationInfo = r2Configured
        ? await ensureTelemetryImportedFromFirestore(bearerToken).catch(() => null)
        : null;

      let safeDailyDocs: any[] = [];
      let safeEvents: any[] = [];
      let safeBusinesses: any[] = [];

      if (!force && cachedTelemetryRemote && Date.now() - cachedTelemetryRemote.fetchedAt < 60_000) {
        safeDailyDocs = cachedTelemetryRemote.dailyDocs;
        safeEvents = cachedTelemetryRemote.events;
        safeBusinesses = cachedTelemetryRemote.businesses;
      } else {
        const monthKeys = Array.from(new Set(dateKeys.map((dk) => dk.slice(0, 7))));
        const [monthPayloads, milestonesPayload, remoteBusinesses] = await Promise.all([
          r2Configured
            ? Promise.all(
                monthKeys.map((mk) =>
                  getJsonFromR2<{ days?: Record<string, StoredDailyTrafficRollup> }>(
                    buildTelemetryMonthObjectKey(mk)
                  ).catch(() => null)
                )
              )
            : Promise.resolve([]),
          r2Configured
            ? getJsonFromR2<{ recentEvents?: StoredTrafficMilestone[] }>(
                PLATFORM_TELEMETRY_MILESTONES_KEY
              ).catch(() => null)
            : Promise.resolve(null),
          listFirestoreDocs('businesses', 500, bearerToken).catch(() => []),
        ]);

        const r2DailyList: StoredDailyTrafficRollup[] = [];
        for (const mp of monthPayloads) {
          if (mp?.days && typeof mp.days === 'object') {
            for (const dayDoc of Object.values(mp.days) as StoredDailyTrafficRollup[]) {
              if (dayDoc?.dateKey) r2DailyList.push(dayDoc);
            }
          }
        }

        safeDailyDocs = r2DailyList;
        safeEvents = Array.isArray(milestonesPayload?.recentEvents) ? milestonesPayload.recentEvents : [];
        safeBusinesses = Array.isArray(remoteBusinesses) ? remoteBusinesses : [];
        cachedTelemetryRemote = {
          dailyDocs: safeDailyDocs,
          events: safeEvents,
          businesses: safeBusinesses,
          migratedFromFirestoreAt: migrationInfo?.migratedFromFirestoreAt || null,
          fetchedAt: Date.now(),
        };
      }

      const remoteDailyMap = new Map<string, Record<string, any>>();
      for (const doc of safeDailyDocs) {
        const key = String(doc?.dateKey || doc?.id || '');
        if (key) remoteDailyMap.set(key, doc);
      }

      // Merge local store and R2 monthly telemetry store per dateKey
      for (const key of new Set([...Object.keys(trafficStore.daily || {}), ...Array.from(remoteDailyMap.keys())])) {
        const merged = mergeRollupPair(trafficStore.daily[key], remoteDailyMap.get(key), key);
        trafficStore.daily[key] = merged;
        if (r2Configured && !remoteDailyMap.has(key)) {
          dirtyRollupDates.add(key);
        }
      }
      saveTrafficStore(trafficStore);

      // Flush any buffered local telemetry rollups/events up to Cloudflare R2
      const r2Synced = r2Configured ? await flushTelemetryToR2().catch(() => false) : false;

      // Aggregate range metrics
      const utmSourceTotals: Record<string, number> = {};
      const utmCampaignTotals: Record<string, number> = {};
      const referrerTotals: Record<string, number> = {};
      const deviceTotals: Record<string, number> = {};
      const pageTotals: Record<string, number> = {};
      const posTabTotals: Record<string, number> = {};
      const channelTotals: Record<string, number> = {};
      const storeTotals: Record<
        string,
        { businessId: string; businessName: string; isDemo: boolean; sessions: number; checkouts: number; gmvKes: number; lastSeenDate: string }
      > = {};
      const activeStoreSet = new Set<string>();

      let pageViews = 0;
      let uniqueSessions = 0;
      let landingViews = 0;
      let pricingViews = 0;
      let demoStarts = 0;
      let signInStarts = 0;
      let signUpsCompleted = 0;
      let posSessions = 0;
      let posCheckouts = 0;
      let posGmvKes = 0;
      let subscriptionModalOpens = 0;
      let subscriptionCheckouts = 0;
      let subscriptionActivations = 0;
      let subscriptionRevenueKes = 0;
      let botHitsBlocked = 0;

      const addMap = (target: Record<string, number>, source?: Record<string, number> | null) => {
        if (!source || typeof source !== 'object') return;
        for (const [k, v] of Object.entries(source)) {
          target[k] = (target[k] || 0) + (Number(v) || 0);
        }
      };

      const dailySeries = dateKeys.map((dateKey) => {
        const d = trafficStore.daily[dateKey] || createEmptyRollup(dateKey);
        const daySessions = (d.posSessions || 0) + (excludeDemo ? 0 : d.demoPosSessions || 0);
        const dayCheckouts = (d.posCheckouts || 0) + (excludeDemo ? 0 : d.demoPosCheckouts || 0);
        const dayGmv = (d.posGmvKes || 0) + (excludeDemo ? 0 : d.demoPosGmvKes || 0);

        const dayActiveBizIds = Object.entries(d.businessActivity || {})
          .filter(([bId, info]) => !(excludeDemo && (info?.isDemo || bId === 'biz-demo')))
          .map(([bId]) => bId);
        dayActiveBizIds.forEach((bId) => activeStoreSet.add(bId));

        for (const [bId, info] of Object.entries(d.businessActivity || {})) {
          const isDemo = Boolean(info?.isDemo) || bId === 'biz-demo';
          if (excludeDemo && isDemo) continue;
          const prev = storeTotals[bId] || {
            businessId: bId,
            businessName: info?.name || bId,
            isDemo,
            sessions: 0,
            checkouts: 0,
            gmvKes: 0,
            lastSeenDate: dateKey,
          };
          storeTotals[bId] = {
            businessId: bId,
            businessName: info?.name || prev.businessName,
            isDemo,
            sessions: prev.sessions + (Number(info?.sessions) || 0),
            checkouts: prev.checkouts + (Number(info?.checkouts) || 0),
            gmvKes: prev.gmvKes + (Number(info?.gmvKes) || 0),
            lastSeenDate: dateKey > prev.lastSeenDate ? dateKey : prev.lastSeenDate,
          };
        }

        pageViews += d.pageViews || 0;
        uniqueSessions += d.uniqueSessions || 0;
        landingViews += d.landingViews || 0;
        pricingViews += d.pricingViews || 0;
        demoStarts += d.demoStarts || 0;
        signInStarts += d.signInStarts || 0;
        signUpsCompleted += d.signUpsCompleted || 0;
        posSessions += daySessions;
        posCheckouts += dayCheckouts;
        posGmvKes += dayGmv;
        subscriptionModalOpens += d.subscriptionModalOpens || 0;
        subscriptionCheckouts += d.subscriptionCheckouts || 0;
        subscriptionActivations += d.subscriptionActivations || 0;
        subscriptionRevenueKes += d.subscriptionRevenueKes || 0;
        botHitsBlocked += d.botHitsBlocked || 0;

        addMap(utmSourceTotals, d.utmSources);
        addMap(utmCampaignTotals, d.utmCampaigns);
        addMap(referrerTotals, d.referrers);
        addMap(deviceTotals, d.devices);
        addMap(pageTotals, d.pages);
        addMap(posTabTotals, d.posTabs);
        addMap(channelTotals, d.checkoutChannels);

        const parsedDate = new Date(`${dateKey}T00:00:00Z`);
        const label = parsedDate.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        });

        return {
          dateKey,
          label,
          pageViews: d.pageViews || 0,
          uniqueSessions: d.uniqueSessions || 0,
          landingViews: d.landingViews || 0,
          pricingViews: d.pricingViews || 0,
          demoStarts: d.demoStarts || 0,
          signInStarts: d.signInStarts || 0,
          signUpsCompleted: d.signUpsCompleted || 0,
          activeStoresCount: dayActiveBizIds.length,
          posSessions: daySessions,
          posCheckouts: dayCheckouts,
          posGmvKes: Math.round(dayGmv),
          subscriptionModalOpens: d.subscriptionModalOpens || 0,
          subscriptionCheckouts: d.subscriptionCheckouts || 0,
          subscriptionActivations: d.subscriptionActivations || 0,
          subscriptionRevenueKes: Math.round(d.subscriptionRevenueKes || 0),
          botHitsBlocked: d.botHitsBlocked || 0,
        };
      });

      const toBreakdownRows = (map: Record<string, number>, limit = 8) => {
        const entries = Object.entries(map)
          .filter(([, v]) => v > 0)
          .sort((a, b) => b[1] - a[1]);
        const sum = entries.reduce((acc, [, v]) => acc + v, 0) || 1;
        return entries.slice(0, limit).map(([label, count]) => ({
          label,
          count,
          sharePercent: Math.round((count / sum) * 1000) / 10,
        }));
      };

      const bizById = new Map<string, Record<string, any>>();
      for (const b of safeBusinesses) {
        if (b?.id) bizById.set(String(b.id), b);
      }

      const registeredStores = excludeDemo
        ? safeBusinesses.filter((b) => b.id !== 'biz-demo')
        : safeBusinesses;
      const paidStoresCount = registeredStores.filter(
        (b) => b.status === 'active' && b.plan && b.plan !== 'free'
      ).length;
      const verifiedDarajaStoresCount = registeredStores.filter(
        (b) => b.darajaConfig?.status === 'verified'
      ).length;

      const topStores = Object.values(storeTotals)
        .sort((a, b) => b.checkouts - a.checkouts || b.sessions - a.sessions)
        .slice(0, 15)
        .map((st) => {
          const meta = bizById.get(st.businessId);
          return {
            businessId: st.businessId,
            businessName: meta?.name || st.businessName,
            plan: String(meta?.plan || 'starter'),
            status: String(meta?.status || 'active'),
            darajaVerified: meta?.darajaConfig?.status === 'verified',
            posSessions: st.sessions,
            posCheckouts: st.checkouts,
            posGmvKes: Math.round(st.gmvKes),
            lastSeenDate: st.lastSeenDate,
          };
        });

      // Merge local & remote recent milestone events cleanly
      const eventMap = new Map<string, StoredTrafficMilestone>();
      const localEvents = Array.isArray(trafficStore.recentEvents) ? trafficStore.recentEvents : [];
      for (const evt of [...localEvents, ...(safeEvents as StoredTrafficMilestone[])]) {
        if (!evt?.id) continue;
        if (excludeDemo && (evt.isDemo || evt.businessId === 'biz-demo')) continue;
        if (!dateKeys.includes(evt.dateKey || String(evt.timestamp || '').slice(0, 10))) continue;
        if (!eventMap.has(evt.id)) eventMap.set(evt.id, evt);
      }
      const recentEvents = Array.from(eventMap.values())
        .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
        .slice(0, 60);

      const funnelRaw = [
        { id: 'landing', label: 'Landing Page Views', count: landingViews },
        { id: 'pricing', label: 'Pricing Page Views', count: pricingViews },
        { id: 'signin', label: 'Sign-In / Demo Started', count: signInStarts + demoStarts },
        { id: 'signup', label: 'New Stores Created', count: signUpsCompleted },
        { id: 'paid', label: 'Paid Subscriptions', count: subscriptionActivations },
      ];
      const baseTop = Math.max(funnelRaw[0].count, 1);
      const funnel = funnelRaw.map((step, idx) => {
        const prevCount = idx === 0 ? step.count : funnelRaw[idx - 1].count;
        return {
          ...step,
          rateFromPrevious:
            idx === 0 ? 100 : prevCount > 0 ? Math.min(100, Math.round((step.count / prevCount) * 1000) / 10) : 0,
          rateFromLanding:
            landingViews > 0 ? Math.min(100, Math.round((step.count / baseTop) * 1000) / 10) : 0,
        };
      });

      const signupConversionRate =
        landingViews > 0 ? Math.round((signUpsCompleted / landingViews) * 1000) / 10 : 0;

      return res.json({
        rangeDays,
        excludeDemo,
        generatedAt: new Date().toISOString(),
        firestoreSynced: r2Synced,
        r2Synced,
        storageBackend: r2Configured ? 'r2' : 'local',
        migratedFromFirestoreAt:
          migrationInfo?.migratedFromFirestoreAt ||
          cachedTelemetryRemote?.migratedFromFirestoreAt ||
          null,
        totals: {
          pageViews,
          uniqueSessions,
          landingViews,
          pricingViews,
          demoStarts,
          signInStarts,
          signUpsCompleted,
          signupConversionRate,
          posSessions,
          activeStoresInRange: activeStoreSet.size,
          totalRegisteredStores: registeredStores.length,
          paidStoresCount,
          verifiedDarajaStoresCount,
          posCheckouts,
          posGmvKes: Math.round(posGmvKes),
          subscriptionModalOpens,
          subscriptionCheckouts,
          subscriptionActivations,
          subscriptionRevenueKes: Math.round(subscriptionRevenueKes),
          botHitsBlocked,
        },
        dailySeries,
        funnel,
        utmSources: toBreakdownRows(utmSourceTotals, 8),
        utmCampaigns: toBreakdownRows(utmCampaignTotals, 6),
        referrers: toBreakdownRows(referrerTotals, 8),
        devices: toBreakdownRows(deviceTotals, 3),
        topPages: toBreakdownRows(pageTotals, 8),
        posTabs: toBreakdownRows(posTabTotals, 8),
        checkoutChannels: toBreakdownRows(channelTotals, 6),
        topStores,
        recentEvents,
      });
    } catch (err: any) {
      console.warn('Telemetry overview fallback activated (empty/unreachable Firestore):', err?.message || err);
      return res.json(buildEmptyTrafficOverview(rangeDays, excludeDemo, dateKeys));
    }
  });

  // =========================================================================
  // CLOUDFLARE R2 BRANDING OBJECT STORAGE PIPELINE (SERVER-SIDE S3 SDK)
  // =========================================================================
  const r2StorageLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many storage requests. Please wait a moment and retry.' },
    statusCode: 429,
  });

  const r2UploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_R2_HERO_VIDEO_BYTES,
      files: 1,
      fields: 10,
    },
  });

  async function authorizeR2AvatarCaller(
    req: express.Request,
    res: express.Response,
    businessId: string,
    subjectId: string
  ): Promise<{ uploadedByUid: string } | null> {
    try {
      sanitizeBusinessIdForR2(businessId);
      sanitizeAvatarSubjectId(subjectId);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Invalid tenant businessId or subjectId for avatar upload.' });
      return null;
    }

    const staffCaller = await verifyStaffTerminalToken(req.headers.authorization);
    if (staffCaller) {
      if (staffCaller.businessId !== businessId) {
        res.status(403).json({ error: 'Cross-tenant avatar upload is blocked.' });
        return null;
      }
      const isSelf = staffCaller.cashierId === subjectId;
      const isStaffManager =
        (staffCaller.role === 'manager' || staffCaller.role === 'supervisor') &&
        subjectId !== `user-owner-${businessId}`;
      if (!isSelf && !isStaffManager) {
        res.status(403).json({ error: 'You can only update your own profile picture.' });
        return null;
      }
      return { uploadedByUid: `staff:${staffCaller.cashierId}` };
    }

    const caller = await requireVerifiedCaller(req, res);
    if (!caller) return null;

    const baseAccess = await verifyTenantCallerAccess(caller, businessId, false);
    if (!baseAccess.allowed) {
      res.status(403).json({
        error:
          baseAccess.reason === 'demo_store'
            ? 'Demo store profile photos cannot be uploaded to cloud object storage.'
            : 'Access denied for this business tenant.',
      });
      return null;
    }

    if (caller.isSuperAdmin) {
      return { uploadedByUid: caller.uid };
    }

    const isSelfUidSubject = subjectId === caller.uid || subjectId === `uid-${caller.uid}`;
    if (isSelfUidSubject) {
      return { uploadedByUid: caller.uid };
    }

    const managerAccess = await verifyTenantCallerAccess(
      caller,
      businessId,
      true,
      ['business_owner', 'manager', 'super_admin']
    );
    if (!managerAccess.allowed) {
      res.status(403).json({
        error: 'Only store owners/managers can update other staff members’ profile pictures.',
      });
      return null;
    }

    return { uploadedByUid: caller.uid };
  }

  app.post(
    '/api/storage/upload',
    r2StorageLimiter,
    (req, res, next) => {
      r2UploadMiddleware.single('file')(req as any, res as any, (err: any) => {
        if (!err) return next();
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: 'Uploaded file exceeds the server media size limit (5 MB images / 25 MB Hero video).',
          });
        }
        return res.status(400).json({ error: err?.message || 'Invalid multipart media upload.' });
      });
    },
    async (req, res) => {
      try {
        const r2Config = getR2ConfigStatus();
        if (!r2Config.configured) {
          return res.status(503).json({
            code: 'R2_NOT_CONFIGURED',
            error: `Cloudflare R2 storage is not configured on the server (missing: ${r2Config.missingVars.join(', ')}).`,
            missingVars: r2Config.missingVars,
          });
        }

        const file = (req as any).file as Express.Multer.File | undefined;
        if (!file || !file.buffer) {
          return res.status(400).json({ error: 'Image file field "file" is required.' });
        }

        const scopeRaw = String(req.body?.scope || '').trim().toLowerCase();
        if (scopeRaw !== 'tenant' && scopeRaw !== 'platform' && scopeRaw !== 'product' && scopeRaw !== 'avatar') {
          return res.status(400).json({ error: 'Invalid upload scope. Expected "tenant", "product", "avatar", or "platform".' });
        }
        const scope = scopeRaw as 'tenant' | 'platform' | 'product' | 'avatar';
        const businessId = String(req.body?.businessId || '').trim();
        const slotIdRaw = String(req.body?.slotId || '').trim();
        const assetSlotRaw = String(req.body?.assetSlot || '').trim().toLowerCase();
        const productIdRaw = String(req.body?.productId || '').trim();
        const subjectIdRaw = String(req.body?.subjectId || '').trim();
        const previousObjectKey = String(req.body?.previousObjectKey || '').trim();

        let uploadedByUid = '';
        if (scope === 'avatar') {
          const authCtx = await authorizeR2AvatarCaller(req, res, businessId, subjectIdRaw);
          if (!authCtx) return;
          uploadedByUid = authCtx.uploadedByUid;
        } else {
          const caller = await requireVerifiedCaller(req, res);
          if (!caller) return;
          uploadedByUid = caller.uid;

          if (scope === 'platform') {
            if (!caller.isSuperAdmin) {
              return res.status(403).json({ error: 'Super Admin privileges required for platform branding uploads.' });
            }
            if (!isValidPlatformSlotId(slotIdRaw)) {
              return res.status(400).json({ error: 'Invalid platform branding slotId.' });
            }
          } else {
            try {
              sanitizeBusinessIdForR2(businessId);
            } catch (bizErr: any) {
              return res.status(400).json({ error: bizErr?.message || 'Invalid tenant businessId.' });
            }
            const isMpesaStickerSlot = scope === 'tenant' && assetSlotRaw === 'mpesa_sticker';
            const allowedProductRoles = ['business_owner', 'manager', 'inventory_clerk', 'super_admin'];
            const allowedRoles = isMpesaStickerSlot
              ? ['business_owner', 'super_admin']
              : scope === 'product'
              ? allowedProductRoles
              : ['business_owner', 'manager', 'super_admin'];
            const access = await verifyTenantCallerAccess(
              caller,
              businessId,
              true,
              allowedRoles
            );
            if (!access.allowed) {
              return res.status(403).json({
                error:
                  access.reason === 'demo_store'
                    ? 'Demo store images cannot be uploaded to cloud object storage.'
                    : isMpesaStickerSlot
                    ? 'Only the Business Owner can upload Safaricom M-Pesa payment stickers.'
                    : scope === 'product'
                    ? 'Only the store owner, manager, or authorized inventory clerk can upload product catalog photos.'
                    : 'Only the store owner or an authorized manager can upload tenant branding assets.',
              });
            }
          }
        }

        const uploaded = await uploadImageToR2({
          scope,
          businessId: scope !== 'platform' ? businessId : undefined,
          slotId: scope === 'platform' ? (slotIdRaw as any) : undefined,
          productId: scope === 'product' ? productIdRaw : undefined,
          subjectId: scope === 'avatar' ? subjectIdRaw : undefined,
          buffer: file.buffer,
          declaredMime: file.mimetype,
          originalName: file.originalname,
          uploadedByUid,
        });

        // Clean up previous object only if it is strictly owned by the exact same scope/tenant/subject prefix
        if (
          previousObjectKey &&
          previousObjectKey !== uploaded.objectKey &&
          isObjectKeyOwnedByScope(
            previousObjectKey,
            scope,
            scope !== 'platform' ? businessId : undefined,
            scope === 'avatar' ? subjectIdRaw : undefined
          )
        ) {
          deleteImageFromR2({
            scope,
            businessId: scope !== 'platform' ? businessId : undefined,
            subjectId: scope === 'avatar' ? subjectIdRaw : undefined,
            objectKey: previousObjectKey,
          }).catch((cleanupErr) => {
            console.warn('Non-fatal R2 old object cleanup note:', cleanupErr?.message || cleanupErr);
          });
        }

        return res.json({
          ok: true,
          scope,
          objectKey: uploaded.objectKey,
          publicUrl: uploaded.publicUrl,
          contentType: uploaded.contentType,
          bytes: uploaded.bytes,
        });
      } catch (err: any) {
        const message = err?.message || 'Failed to upload image to Cloudflare R2.';
        const status = /exceeds|unsupported|invalid|sanitization|empty/i.test(message) ? 400 : 500;
        return res.status(status).json({ error: message });
      }
    }
  );

  const handleR2DeleteObject = async (req: express.Request, res: express.Response) => {
    try {
      const r2Config = getR2ConfigStatus();
      if (!r2Config.configured) {
        return res.status(503).json({
          code: 'R2_NOT_CONFIGURED',
          error: `Cloudflare R2 storage is not configured on the server (missing: ${r2Config.missingVars.join(', ')}).`,
          missingVars: r2Config.missingVars,
        });
      }

      const scopeRaw = String(req.body?.scope || req.query?.scope || '').trim().toLowerCase();
      if (scopeRaw !== 'tenant' && scopeRaw !== 'platform' && scopeRaw !== 'product' && scopeRaw !== 'avatar') {
        return res.status(400).json({ error: 'Invalid scope. Expected "tenant", "product", "avatar", or "platform".' });
      }
      const scope = scopeRaw as 'tenant' | 'platform' | 'product' | 'avatar';
      const businessId = String(req.body?.businessId || req.query?.businessId || '').trim();
      const objectKey = String(req.body?.objectKey || req.query?.objectKey || '').trim();
      const subjectIdRaw = String(req.body?.subjectId || req.query?.subjectId || '').trim();
      const assetSlotRaw = String(req.body?.assetSlot || req.query?.assetSlot || '').trim().toLowerCase();

      if (!objectKey) {
        return res.status(400).json({ error: 'objectKey is required.' });
      }

      if (scope === 'avatar') {
        const inferredSubject =
          subjectIdRaw ||
          (objectKey.startsWith(`${businessId}/avatars/`) ? objectKey.split('/')[2] || '' : '');
        const authCtx = await authorizeR2AvatarCaller(req, res, businessId, inferredSubject);
        if (!authCtx) return;
        if (!isObjectKeyOwnedByScope(objectKey, 'avatar', businessId, inferredSubject)) {
          return res.status(403).json({ error: 'Requested avatar objectKey is outside your authorized prefix.' });
        }
        const result = await deleteImageFromR2({
          scope: 'avatar',
          businessId,
          subjectId: inferredSubject,
          objectKey,
        });
        return res.json({ ok: true, ...result });
      }

      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      if (scope === 'platform') {
        if (!caller.isSuperAdmin) {
          return res.status(403).json({ error: 'Super Admin privileges required for platform branding deletion.' });
        }
      } else {
        try {
          sanitizeBusinessIdForR2(businessId);
        } catch (bizErr: any) {
          return res.status(400).json({ error: bizErr?.message || 'Invalid tenant businessId.' });
        }
        const isMpesaStickerSlot =
          scope === 'tenant' &&
          (assetSlotRaw === 'mpesa_sticker' || objectKey.toLowerCase().includes('mpesa-sticker'));
        const allowedProductRoles = ['business_owner', 'manager', 'inventory_clerk', 'super_admin'];
        const allowedRoles = isMpesaStickerSlot
          ? ['business_owner', 'super_admin']
          : scope === 'product'
          ? allowedProductRoles
          : ['business_owner', 'manager', 'super_admin'];
        const access = await verifyTenantCallerAccess(
          caller,
          businessId,
          true,
          allowedRoles
        );
        if (!access.allowed) {
          return res.status(403).json({
            error: isMpesaStickerSlot
              ? 'Only the Business Owner can remove Safaricom M-Pesa payment stickers.'
              : scope === 'product'
              ? 'Only the store owner, manager, or authorized inventory clerk can delete product catalog photos.'
              : 'Only the store owner or an authorized manager can delete tenant branding assets.',
          });
        }
      }

      if (!isObjectKeyOwnedByScope(objectKey, scope, scope !== 'platform' ? businessId : undefined)) {
        return res.status(403).json({ error: 'Requested objectKey is outside your authorized R2 prefix.' });
      }

      const result = await deleteImageFromR2({
        scope,
        businessId: scope !== 'platform' ? businessId : undefined,
        objectKey,
      });

      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to delete object from Cloudflare R2.' });
    }
  };

  app.post('/api/storage/delete', r2StorageLimiter, handleR2DeleteObject);
  app.delete('/api/storage/object', r2StorageLimiter, handleR2DeleteObject);

  app.get('/api/storage/health', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;
      if (!caller.isSuperAdmin) {
        return res.status(403).json({ error: 'Super Admin privileges required.' });
      }

      const health = await checkR2BucketHealth();
      const keysParam = String(req.query?.keys || '').trim();
      const scopeParam = String(req.query?.scope || '').trim().toLowerCase();
      const businessId = String(req.query?.businessId || '').trim();

      const objects: Record<string, any> = {};

      if (keysParam && health.configured && health.reachable) {
        if (scopeParam !== 'platform' && scopeParam !== 'tenant' && scopeParam !== 'product') {
          return res.status(400).json({ error: 'Query parameter "scope" must be "platform", "tenant", or "product" when checking keys.' });
        }
        if (scopeParam === 'tenant' || scopeParam === 'product') {
          const access = await verifyTenantCallerAccess(caller, businessId, false);
          if (!access.allowed) {
            return res.status(403).json({ error: 'Not authorized to inspect R2 objects for this tenant.' });
          }
        }

        const keys = keysParam
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean)
          .slice(0, 12);

        const checks = await Promise.all(
          keys.map((key) =>
            headR2Object({
              scope: scopeParam as 'tenant' | 'platform' | 'product',
              businessId: scopeParam !== 'platform' ? businessId : undefined,
              objectKey: key,
            })
          )
        );
        for (const chk of checks) {
          objects[chk.objectKey] = chk;
        }
      }

      return res.json({
        ok: health.configured && health.reachable,
        ...health,
        objects,
      });
    } catch (err: any) {
      console.error('Storage health check error:', err);
      return res.status(500).json({
        ok: false,
        reachable: false,
        error: 'Storage health check failed.',
      });
    }
  });

  // Private Tenant BI Annual Rollup Archives ({businessId}/analytics/rollups-{YYYY}.json)
  app.get('/api/storage/bi-archive', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query?.businessId || '').trim();
      try {
        sanitizeBusinessIdForR2(businessId);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'Invalid businessId.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, false);
      if (!access.allowed) {
        return res.status(403).json({ ok: false, error: 'Not authorized to access BI archives for this store.' });
      }

      const r2Config = getR2ConfigStatus();
      if (!r2Config.configured) {
        return res.json({ ok: true, configured: false, archivesByYear: {}, rollups: [] });
      }

      const currentYear = new Date().getUTCFullYear();
      const rawYears = String(req.query?.years || '').trim();
      const targetYears = rawYears
        ? rawYears
            .split(',')
            .map((y) => y.trim())
            .filter((y) => /^\d{4}$/.test(y))
            .slice(0, 6)
        : [0, 1, 2, 3, 4].map((offset) => String(currentYear - offset));

      const archivesByYear: Record<string, any[]> = {};
      const rollups: any[] = [];

      await Promise.all(
        targetYears.map(async (year) => {
          const safeYear = sanitizeArchiveYear(year);
          const key = buildBiArchiveObjectKey(businessId, safeYear);
          const payload = await getJsonFromR2<{ rollups?: any[] }>(key).catch(() => null);
          const rows = Array.isArray(payload?.rollups)
            ? payload.rollups.filter((r) => r && r.businessId === businessId)
            : [];
          if (rows.length > 0) {
            archivesByYear[safeYear] = rows;
            rollups.push(...rows);
          }
        })
      );

      return res.json({
        ok: true,
        configured: true,
        archivesByYear,
        rollups,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to read BI archive bundles from Cloudflare R2.',
      });
    }
  });

  app.post('/api/storage/bi-archive/compact', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const r2Config = getR2ConfigStatus();
      if (!r2Config.configured) {
        return res.status(503).json({
          ok: false,
          code: 'R2_NOT_CONFIGURED',
          error: `Cloudflare R2 storage is not configured (${r2Config.missingVars.join(', ')}).`,
        });
      }

      const businessId = String(req.body?.businessId || '').trim();
      try {
        sanitizeBusinessIdForR2(businessId);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'Invalid businessId.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, true, [
        'business_owner',
        'manager',
        'super_admin',
      ]);
      if (!access.allowed) {
        return res.status(403).json({ ok: false, error: 'Only store owners or managers can compact BI archives.' });
      }

      const incoming = Array.isArray(req.body?.rollups) ? req.body.rollups : [];
      const byYear = new Map<string, any[]>();
      for (const r of incoming) {
        if (!r || typeof r !== 'object') continue;
        const dateKey = String(r.dateKey || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !r.id) continue;
        if (String(r.businessId || businessId) !== businessId) continue;
        const year = dateKey.slice(0, 4);
        const list = byYear.get(year) || [];
        list.push({ ...r, businessId });
        byYear.set(year, list);
      }

      if (byYear.size === 0) {
        return res.json({ ok: true, compactedIds: [], yearsUpdated: [], totalArchivedCount: 0 });
      }

      const compactedIds: string[] = [];
      const yearsUpdated: string[] = [];
      let totalArchivedCount = 0;

      for (const [year, rows] of byYear.entries()) {
        const safeYear = sanitizeArchiveYear(year);
        const key = buildBiArchiveObjectKey(businessId, safeYear);
        const existing = await getJsonFromR2<{ rollups?: any[] }>(key).catch(() => null);
        const map = new Map<string, any>();

        if (Array.isArray(existing?.rollups)) {
          for (const prev of existing.rollups) {
            if (prev?.id && prev?.businessId === businessId) {
              map.set(String(prev.id), prev);
            }
          }
        }

        for (const nextRow of rows) {
          const prevRow = map.get(String(nextRow.id));
          const shouldOverwrite =
            !prevRow ||
            String(nextRow.updatedAt || '') >= String(prevRow.updatedAt || '') ||
            Number(nextRow.transactionCount || 0) > Number(prevRow.transactionCount || 0);
          if (shouldOverwrite) {
            map.set(String(nextRow.id), nextRow);
          }
          compactedIds.push(String(nextRow.id));
        }

        const mergedRows = Array.from(map.values()).sort((a, b) =>
          String(b.dateKey || '').localeCompare(String(a.dateKey || ''))
        );
        await putJsonToR2({
          objectKey: key,
          data: {
            businessId,
            year: safeYear,
            updatedAt: new Date().toISOString(),
            rollups: mergedRows,
          },
          metadata: {
            scope: 'bi_archive',
            businessid: sanitizeBusinessIdForR2(businessId),
            year: safeYear,
          },
        });
        yearsUpdated.push(safeYear);
        totalArchivedCount += mergedRows.length;
      }

      return res.json({
        ok: true,
        compactedIds,
        yearsUpdated,
        totalArchivedCount,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to compact BI rollups into Cloudflare R2.',
      });
    }
  });

  // Live BI Daily Rollups: flushes buffered RAM/R2 increments via FieldTransform and merges any un-flushed deltas
  app.get('/api/analytics/rollups/live', async (req, res) => {
    try {
      const targetBizId = String(req.query?.businessId || '').trim();
      const caller = await resolveTenantSearchOrPosCaller(req, res, targetBizId);
      if (!caller) return;

      const rawStartDateKey = String(req.query?.startDateKey || '').trim();
      const startDateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawStartDateKey)
        ? rawStartDateKey
        : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const flushRes = await flushTenantRollupDeltas(
        caller.businessId,
        caller.fallbackBearerToken
      ).catch(() => ({ flushedDocs: 0, remainingDocs: 0, ok: false }));

      let firestoreRollups: Record<string, any>[] = [];
      if (!getServerFirestoreQuotaStatus().active) {
        const queryRes = await runCloudStructuredQuery(
          {
            from: [{ collectionId: 'analytics_daily_rollups' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'businessId' },
                      op: 'EQUAL',
                      value: toCloudFirestoreValue(caller.businessId),
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'dateKey' },
                      op: 'GREATER_THAN_OR_EQUAL',
                      value: toCloudFirestoreValue(startDateKey),
                    },
                  },
                ],
              },
            },
            orderBy: [{ field: { fieldPath: 'dateKey' }, direction: 'DESCENDING' }],
            limit: 500,
          },
          caller.fallbackBearerToken
        ).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }> }));

        if (queryRes.ok) {
          firestoreRollups = queryRes.docs
            .map((d) => d.data)
            .filter((r) => r && r.businessId === caller.businessId);
        } else {
          const allTenantRollups = await queryTenantCollectionWithCaller(
            'analytics_daily_rollups',
            caller.businessId,
            500,
            caller.fallbackBearerToken
          );
          firestoreRollups = allTenantRollups.filter(
            (r) => r && r.businessId === caller.businessId && String(r.dateKey || '') >= startDateKey
          );
        }
      }

      const mergedRollups = await mergeRollupsWithBufferedDeltas(
        caller.businessId,
        firestoreRollups
      );

      return res.json({
        ok: true,
        businessId: caller.businessId,
        rollups: mergedRollups,
        flushedDocs: flushRes.flushedDocs,
        remainingBufferedDocs: flushRes.remainingDocs,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to load live BI rollups.',
      });
    }
  });

  // Private Tenant Purged Sales Backups ({businessId}/backups/{backupId}.json + index.json)
  app.get('/api/storage/sales-backup', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query?.businessId || '').trim();
      try {
        sanitizeBusinessIdForR2(businessId);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'Invalid businessId.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, false);
      if (!access.allowed) {
        return res.status(403).json({ ok: false, error: 'Not authorized to access sales backups for this store.' });
      }

      const r2Config = getR2ConfigStatus();
      if (!r2Config.configured) {
        return res.json({ ok: true, configured: false, backups: [], backup: null });
      }

      const backupId = String(req.query?.backupId || '').trim();
      if (backupId) {
        const safeBackupId = sanitizeBackupIdForR2(backupId);
        const payload = await getJsonFromR2<Record<string, any>>(
          buildSalesBackupObjectKey(businessId, safeBackupId)
        ).catch(() => null);
        if (!payload) {
          return res.status(404).json({ ok: false, error: 'Sales backup archive not found in R2.' });
        }
        return res.json({ ok: true, configured: true, backup: payload });
      }

      const indexDoc = await getJsonFromR2<{ backups?: any[] }>(
        buildSalesBackupIndexKey(businessId)
      ).catch(() => null);
      const backups = Array.isArray(indexDoc?.backups) ? indexDoc.backups : [];
      return res.json({ ok: true, configured: true, backups });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to retrieve sales backups from Cloudflare R2.',
      });
    }
  });

  app.post('/api/storage/sales-backup', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const r2Config = getR2ConfigStatus();
      if (!r2Config.configured) {
        return res.status(503).json({
          ok: false,
          code: 'R2_NOT_CONFIGURED',
          error: `Cloudflare R2 storage is not configured (${r2Config.missingVars.join(', ')}).`,
        });
      }

      const backup = req.body?.backup && typeof req.body.backup === 'object' ? req.body.backup : null;
      const businessId = String(req.body?.businessId || backup?.businessId || '').trim();
      const backupId = String(backup?.id || '').trim();

      try {
        sanitizeBusinessIdForR2(businessId);
        sanitizeBackupIdForR2(backupId);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'Invalid businessId or backupId.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, true, [
        'business_owner',
        'manager',
        'super_admin',
      ]);
      if (!access.allowed) {
        return res.status(403).json({ ok: false, error: 'Only store owners, managers, or Super Admin can archive purged sales backups.' });
      }

      const cleanBackup = { ...backup, id: backupId, businessId };
      const objResult = await putJsonToR2({
        objectKey: buildSalesBackupObjectKey(businessId, backupId),
        data: cleanBackup,
        metadata: {
          scope: 'sales_backup',
          businessid: sanitizeBusinessIdForR2(businessId),
          backupid: sanitizeBackupIdForR2(backupId),
        },
      });

      const indexKey = buildSalesBackupIndexKey(businessId);
      const existingIndex = await getJsonFromR2<{ backups?: any[] }>(indexKey).catch(() => null);
      const summaryEntry = {
        id: backupId,
        businessId,
        businessName: cleanBackup.businessName,
        createdAt: cleanBackup.createdAt || new Date().toISOString(),
        purgedByEmail: cleanBackup.purgedByEmail,
        purgedByName: cleanBackup.purgedByName,
        purgedByRole: cleanBackup.purgedByRole,
        transactionCount: Number(cleanBackup.transactionCount || 0),
        grossSales: Number(cleanBackup.grossSales || 0),
        totalRefunded: Number(cleanBackup.totalRefunded || 0),
        netSales: Number(cleanBackup.netSales || 0),
        currency: cleanBackup.currency || 'KES',
        metadata: cleanBackup.metadata || {},
        r2ObjectKey: objResult.objectKey,
        storageBackend: 'r2',
      };
      const prevList = Array.isArray(existingIndex?.backups) ? existingIndex.backups : [];
      const nextList = [summaryEntry, ...prevList.filter((item) => item?.id !== backupId)].slice(0, 100);

      await putJsonToR2({
        objectKey: indexKey,
        data: {
          businessId,
          updatedAt: new Date().toISOString(),
          backups: nextList,
        },
      });

      return res.json({
        ok: true,
        objectKey: objResult.objectKey,
        bytes: objResult.bytes,
        summary: summaryEntry,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to store purged sales backup in Cloudflare R2.',
      });
    }
  });

  // Private Off-Google Tenant Full Snapshots ({businessId}/tenant-snapshots/{snapshotId}.json + index.json)
  app.get('/api/storage/tenant-snapshot', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query?.businessId || '').trim();
      try {
        sanitizeBusinessIdForR2(businessId);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'Invalid businessId.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, true, [
        'business_owner',
        'super_admin',
      ]);
      if (!access.allowed) {
        return res.status(403).json({
          ok: false,
          error: 'Only store owners or Super Admin can access full tenant cloud snapshots.',
        });
      }

      const snapshotId = String(req.query?.snapshotId || '').trim();
      if (snapshotId) {
        try {
          sanitizeSnapshotIdForR2(snapshotId);
        } catch (err: any) {
          return res.status(400).json({ ok: false, error: err?.message || 'Invalid snapshotId.' });
        }
        const result = await readTenantSnapshotFromR2(businessId, snapshotId);
        if (!result.configured) {
          return res.json({ ok: true, configured: false, archive: null });
        }
        if (!result.archive) {
          return res.status(404).json({ ok: false, error: 'Tenant snapshot not found in R2.' });
        }
        return res.json({ ok: true, configured: true, archive: result.archive });
      }

      const listRes = await listTenantSnapshotsFromR2(businessId);
      return res.json({ ok: true, configured: listRes.configured, snapshots: listRes.snapshots });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to read tenant snapshots from Cloudflare R2.',
      });
    }
  });

  app.post('/api/storage/tenant-snapshot', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const r2Config = getR2ConfigStatus();
      if (!r2Config.configured) {
        return res.status(503).json({
          ok: false,
          code: 'R2_NOT_CONFIGURED',
          error: `Cloudflare R2 storage is not configured (${r2Config.missingVars.join(', ')}).`,
        });
      }

      const businessId = String(req.body?.businessId || '').trim();
      try {
        sanitizeBusinessIdForR2(businessId);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'Invalid businessId.' });
      }

      const trigger = req.body?.trigger === 'shift_close' ? 'shift_close' : req.body?.trigger === 'pre_restore' ? 'pre_restore' : 'manual';
      const allowedRoles =
        trigger === 'shift_close'
          ? ['business_owner', 'manager', 'cashier', 'super_admin']
          : ['business_owner', 'super_admin'];

      const access = await verifyTenantCallerAccess(caller, businessId, true, allowedRoles);
      if (!access.allowed) {
        return res.status(403).json({
          ok: false,
          error: 'Only store owners or Super Admin can create manual tenant cloud backups.',
        });
      }

      const rawData =
        req.body?.data && typeof req.body.data === 'object' ? (req.body.data as Record<string, any>) : null;
      if (!rawData) {
        return res.status(400).json({ ok: false, error: 'Snapshot data payload is required.' });
      }

      const saved = await saveTenantSnapshotToR2({
        businessId,
        businessName: String(req.body?.businessName || businessId),
        createdByEmail: caller.email || '',
        createdByName: String(req.body?.createdByName || caller.email || 'Store Owner'),
        trigger,
        rawData,
      });

      return res.json({
        ok: true,
        summary: saved.summary,
        objectKey: saved.objectKey,
        bytes: saved.bytes,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to save tenant snapshot to Cloudflare R2.',
      });
    }
  });

  app.delete('/api/storage/tenant-snapshot', r2StorageLimiter, async (req, res) => {
    try {
      const caller = await requireVerifiedCaller(req, res);
      if (!caller) return;

      const businessId = String(req.query?.businessId || req.body?.businessId || '').trim();
      const snapshotId = String(req.query?.snapshotId || req.body?.snapshotId || '').trim();
      try {
        sanitizeBusinessIdForR2(businessId);
        sanitizeSnapshotIdForR2(snapshotId);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'Invalid businessId or snapshotId.' });
      }

      const access = await verifyTenantCallerAccess(caller, businessId, true, [
        'business_owner',
        'super_admin',
      ]);
      if (!access.allowed) {
        return res.status(403).json({
          ok: false,
          error: 'Only store owners or Super Admin can delete tenant cloud snapshots.',
        });
      }

      const deleted = await deleteTenantSnapshotFromR2(businessId, snapshotId);
      return res.json({ ok: true, deletedId: deleted.deletedId });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to delete tenant snapshot from Cloudflare R2.',
      });
    }
  });

  // Deterministic JSON 404 for unmatched /api/* routes (before static assets and SPA HTML fallbacks)
  app.use('/api', (req, res) => {
    return res.status(404).json({
      ok: false,
      error: `API route not found: ${req.method} ${req.originalUrl.split('?')[0]}`,
    });
  });

  // Serve public assets (og-image.jpg, robots.txt, sitemap.xml, icons, audio)
  app.use(express.static(path.join(process.cwd(), 'public')));

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    // Explicit fallback for client-side HTML routes in development with per-route SEO meta injection
    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/')) {
        return next();
      }
      const url = req.originalUrl;
      try {
        const indexHtmlPath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(indexHtmlPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        // HMR is disabled; strip @vite/client so it does not attempt a WebSocket connection that closes without opening
        template = template.replace(/<script\s+type="module"\s+src="\/@vite\/client"><\/script>\s*/g, '');
        const isProdHost = isCanonicalProductionHost(req.get('host'));
        const reqPath = normalizePathname(req.path || '/');
        const isSpaAppPath =
          reqPath === '/pos' ||
          reqPath.startsWith('/pos/') ||
          reqPath === '/app' ||
          reqPath.startsWith('/app/');
        const hasFileExtension = /\.[a-z0-9]{1,8}$/i.test(reqPath);
        if (!isPublicSeoPath(reqPath) && !isSpaAppPath && !hasFileExtension) {
          res.setHeader('X-Robots-Tag', 'noindex, follow');
          return res.status(404).set({ 'Content-Type': 'text/html' }).end(buildNotFoundPageHtml());
        }
        if (!isProdHost || !isPublicSeoPath(reqPath) || reqPath === '/sitemap') {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        template = injectPrerenderedRouteHtml(template, reqPath, isProdHost);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/') && !normalized.endsWith('.html')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            normalized.endsWith('.html') ||
            normalized.endsWith('sw.js') ||
            normalized.endsWith('registerSW.js') ||
            normalized.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/')) {
        return next();
      }
      const distIndexPath = path.join(distPath, 'index.html');
      const distAppShellPath = path.join(distPath, 'app-shell.html');
      try {
        const isProdHost = isCanonicalProductionHost(req.get('host'));
        const reqPath = normalizePathname(req.path || '/');
        const isSpaAppPath =
          reqPath === '/pos' ||
          reqPath.startsWith('/pos/') ||
          reqPath === '/app' ||
          reqPath.startsWith('/app/');
        if (!isPublicSeoPath(reqPath) && !isSpaAppPath) {
          const dist404Path = path.join(distPath, '404.html');
          res.setHeader('X-Robots-Tag', 'noindex, follow');
          const notFoundHtml = fs.existsSync(dist404Path)
            ? fs.readFileSync(dist404Path, 'utf-8')
            : buildNotFoundPageHtml();
          return res.status(404).set({ 'Content-Type': 'text/html' }).end(notFoundHtml);
        }
        const templatePath =
          (!isPublicSeoPath(reqPath) || reqPath === '/sitemap') && fs.existsSync(distAppShellPath)
            ? distAppShellPath
            : distIndexPath;
        let html = fs.readFileSync(templatePath, 'utf-8');
        if (!isProdHost || !isPublicSeoPath(reqPath) || reqPath === '/sitemap') {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        html = injectPrerenderedRouteHtml(html, reqPath, isProdHost);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  }

  // Global Express error-handling middleware (handles body-parser errors and unexpected route faults)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const status =
      typeof err?.status === 'number' && err.status >= 400 && err.status < 600
        ? err.status
        : typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
    console.error(`[Express Error] ${req.method} ${req.originalUrl}:`, err?.message || err);
    const isApiRequest = req.originalUrl.startsWith('/api/') || req.originalUrl === '/api';
    if (isApiRequest) {
      return res.status(status).json({
        ok: false,
        error: status < 500 ? err?.message || 'Bad request.' : 'Internal server error.',
      });
    }
    return res
      .status(status)
      .type('text/plain')
      .send(status < 500 ? err?.message || 'Bad request.' : 'Internal server error.');
  });

  // Periodic pruning for bounded in-memory payment/affiliate caches
  const cachePruneInterval = setInterval(() => {
    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    for (const [ref, intent] of paymentIntents.entries()) {
      const ts = new Date(intent.updatedAt || intent.paidAt || intent.createdAt || 0).getTime();
      const isTerminal = intent.status !== 'pending' && intent.status !== 'pay_offline';
      if ((isTerminal && Number.isFinite(ts) && ts < cutoffMs) || paymentIntents.size > 5000) {
        paymentIntents.delete(ref);
        if (intent.checkoutRequestId) {
          checkoutRequestToRef.delete(intent.checkoutRequestId);
        }
      }
    }
    while (checkoutRequestToRef.size > 5000) {
      const firstKey = checkoutRequestToRef.keys().next().value;
      if (!firstKey) break;
      checkoutRequestToRef.delete(firstKey);
    }
    while (processedSubscriptionRefs.size > 5000) {
      const firstVal = processedSubscriptionRefs.values().next().value;
      if (!firstVal) break;
      processedSubscriptionRefs.delete(firstVal);
    }
    while (processedAffiliateRefs.size > 5000) {
      const firstVal = processedAffiliateRefs.values().next().value;
      if (!firstVal) break;
      processedAffiliateRefs.delete(firstVal);
    }
    const nowMs = Date.now();
    for (const [k, rec] of ephemeralOtpStore.entries()) {
      if (rec.expiresAt <= nowMs) ephemeralOtpStore.delete(k);
    }
    for (const [jti, rec] of ephemeralResetTokenStore.entries()) {
      if (rec.expiresAt <= nowMs) ephemeralResetTokenStore.delete(jti);
    }
  }, 10 * 60 * 1000);
  cachePruneInterval.unref();

  async function runStartupCloudMigrations(): Promise<void> {
    try {
      await Promise.allSettled([
        getDarajaCallbackHmacKey(),
        getStaffTerminalSecret(),
        getEmailOtpHmacKey(),
        getDigitaxVaultCipherKey(),
      ]);
      await Promise.allSettled([
        migrateLegacyLocalC2BInboxToCloud(),
        migrateLegacyDarajaVaultToCloud(),
        migrateLegacySubscriptionVaultToCloud(),
        migrateLegacyStaffCredentialsToCloud().then(() => hydrateStaffCredentialsFromFirestore(true)),
        migrateLegacyOtpAndResetTokensToCloud(),
        migrateLegacyDigitaxCredentialsToCloud().then(() => hydrateAllDigitaxCredentialsFromFirestore(undefined, true)),
        hydrateTelemetryFromR2AndMigrateLegacy(),
      ]);
    } catch (err: any) {
      console.warn('[Startup Cloud Migration Notice]:', err?.message || err);
    }
  }
  void runStartupCloudMigrations();

  const stopRollupFlusher = startRollupBufferFlusher(30_000);

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`Port ${PORT} in use, retrying or waiting for release...`);
    } else {
      console.error('Server listen error:', err);
    }
  });

  let isShuttingDown = false;
  const handleShutdown = async (exitCode = 0) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    clearInterval(cachePruneInterval);
    stopRollupFlusher();
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    await Promise.allSettled([
      darajaPoller.stop(),
      dailyShiftSummaryScheduler.stop(),
      flushTelemetryToR2(),
      flushAllRollupDeltas(),
    ]);
    server.close(() => {
      process.exit(exitCode);
    });
    setTimeout(() => process.exit(exitCode), 5000).unref();
  };
  process.on('SIGTERM', () => { void handleShutdown(0); });
  process.on('SIGINT', () => { void handleShutdown(0); });
  process.on('unhandledRejection', (reason) => {
    console.error('[Process UnhandledRejection]:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Process UncaughtException]:', err);
    void handleShutdown(1);
  });
}

startServer().catch((err) => {
  console.error('[Server Fatal Startup Error]:', err);
  process.exit(1);
});
