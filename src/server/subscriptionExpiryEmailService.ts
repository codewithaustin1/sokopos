import crypto from 'crypto';
import { Business, DEFAULT_PRICING_TIERS, PricingTier } from '../types';
import { normalizePlanTier, formatTierDisplayName } from '../utils/subscriptionEntitlements';
import { getCloudDoc, listCloudDocs, setCloudDoc, tryAcquireOrRenewCloudLease } from './cloudStateStore';
import { getJsonFromR2, getR2ConfigStatus, putJsonToR2 } from './r2Storage';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export type ExpiryAlertMilestone = 'elapsed_50' | 'elapsed_75' | 'hours_24';

export type EmailVerificationResult =
  | { status: 'verified'; uid?: string }
  | { status: 'unverified' }
  | { status: 'not_found' }
  | { status: 'unavailable'; reason?: string };

export type EmailVerificationLookupFn = (email: string) => Promise<EmailVerificationResult>;

export interface TenantAlertToggleRecord {
  enabled: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface SubscriptionExpiryEmailLogEntry {
  id: string;
  businessId: string;
  businessName: string;
  businessCode: string;
  recipientEmail: string;
  milestone: ExpiryAlertMilestone;
  milestoneLabel: string;
  expiresAtIso: string;
  status: 'sent' | 'skipped' | 'failed';
  reason?: string;
  providerMessageId?: string;
  triggeredBy: 'scheduler' | 'superadmin_manual';
  dispatchedAt: string;
}

export interface SubscriptionExpiryAlertConfig {
  globalEnabled: boolean;
  tenantToggles: Record<string, TenantAlertToggleRecord>;
  /** Map of idempotency termKey -> ISO timestamp sent */
  sentKeys: Record<string, string>;
  /** Recent delivery/skip/failure log (capped at 60 newest entries) */
  recentLogs: SubscriptionExpiryEmailLogEntry[];
  lastRunAt: string | null;
  updatedAt: string;
  updatedBy?: string;
}

export interface SubscriptionAlertSweepItemResult {
  businessId: string;
  businessName: string;
  businessCode: string;
  recipientEmail: string | null;
  milestone: ExpiryAlertMilestone | null;
  milestoneLabel: string | null;
  expiresAtIso: string | null;
  elapsedPct: number | null;
  hoursRemaining: number | null;
  action: 'sent' | 'would_send' | 'skipped' | 'failed';
  reason: string;
  providerMessageId?: string;
}

export interface SubscriptionAlertSweepSummary {
  ok: boolean;
  dryRun: boolean;
  resendConfigured: boolean;
  globalEnabled: boolean;
  evaluatedCount: number;
  sentCount: number;
  wouldSendCount: number;
  skippedCount: number;
  failedCount: number;
  ranAt: string;
  results: SubscriptionAlertSweepItemResult[];
}

export interface PublicSubscriptionExpiryAlertConfig {
  resendConfigured: boolean;
  fromEmail: string;
  globalEnabled: boolean;
  tenantToggles: Record<string, TenantAlertToggleRecord>;
  recentLogs: SubscriptionExpiryEmailLogEntry[];
  lastRunAt: string | null;
  /** Map of businessId -> array of `${expiresAtIso}::${milestone}` already sent */
  sentMilestonesByBusiness: Record<string, Array<{ expiresAtIso: string; milestone: ExpiryAlertMilestone; sentAt: string }>>;
}

const SYSTEM_SECRETS_COLLECTION = 'system_secrets';
const CONFIG_DOC_ID = 'subscription_expiry_email_config';
const R2_CONFIG_KEY = 'subscription_expiry_emails/config.json';
const MAX_LOG_ENTRIES = 60;
const MAX_SENT_KEYS = 1000;
const VERIFY_CACHE_TTL_MS = 15 * 60 * 1000;
const CONFIG_CACHE_TTL_MS = 30 * 1000;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BLOCKED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.local',
  'sokopos.local',
  'localhost',
]);

let cachedConfig: { data: SubscriptionExpiryAlertConfig; fetchedAtMs: number } | null = null;
const verifyCache = new Map<string, { result: EmailVerificationResult; expiresAtMs: number }>();

function defaultConfig(): SubscriptionExpiryAlertConfig {
  return {
    globalEnabled: true,
    tenantToggles: {},
    sentKeys: {},
    recentLogs: [],
    lastRunAt: null,
    updatedAt: new Date().toISOString(),
  };
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeAppUrl(rawUrl: string | undefined): string | null {
  const candidate = String(rawUrl || '').trim();
  if (!candidate || candidate === 'MY_APP_URL') return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

export function isResendConfiguredForExpiryAlerts(): boolean {
  const key = (process.env.RESEND_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_RESEND_API_KEY');
}

export function getResendFromEmail(): string {
  return (process.env.RESEND_FROM_EMAIL || '').trim() || 'SokoPoS <onboarding@resend.dev>';
}

export function isDeliverableOwnerEmail(rawEmail: unknown): string | null {
  const clean = String(rawEmail || '').trim().toLowerCase();
  if (!clean || !EMAIL_PATTERN.test(clean)) return null;
  const domain = clean.split('@')[1] || '';
  if (!domain || BLOCKED_EMAIL_DOMAINS.has(domain)) return null;
  if (clean.startsWith('demo@') || clean.startsWith('noreply@')) return null;
  return clean;
}

export function getMilestoneLabel(milestone: ExpiryAlertMilestone): string {
  switch (milestone) {
    case 'elapsed_50':
      return '50% Elapsed';
    case 'elapsed_75':
      return '75% Elapsed';
    case 'hours_24':
      return '24h Before Expiry';
  }
}

export function buildExpiryTermKey(
  businessId: string,
  expiresAtIso: string,
  milestone: ExpiryAlertMilestone
): string {
  return `${businessId}__${expiresAtIso}__${milestone}`;
}

export function isTenantExpiryAlertEnabled(
  config: SubscriptionExpiryAlertConfig,
  businessId: string
): boolean {
  const override = config.tenantToggles?.[businessId];
  if (override && typeof override.enabled === 'boolean') {
    return override.enabled;
  }
  return true;
}

function normalizeConfig(raw: any): SubscriptionExpiryAlertConfig {
  if (!raw || typeof raw !== 'object') return defaultConfig();
  return {
    globalEnabled: typeof raw.globalEnabled === 'boolean' ? raw.globalEnabled : true,
    tenantToggles:
      raw.tenantToggles && typeof raw.tenantToggles === 'object' ? { ...raw.tenantToggles } : {},
    sentKeys: raw.sentKeys && typeof raw.sentKeys === 'object' ? { ...raw.sentKeys } : {},
    recentLogs: Array.isArray(raw.recentLogs) ? raw.recentLogs.slice(0, MAX_LOG_ENTRIES) : [],
    lastRunAt: typeof raw.lastRunAt === 'string' ? raw.lastRunAt : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    ...(typeof raw.updatedBy === 'string' ? { updatedBy: raw.updatedBy } : {}),
  };
}

export async function loadSubscriptionExpiryAlertConfig(
  forceRefresh = false
): Promise<SubscriptionExpiryAlertConfig> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedConfig && nowMs - cachedConfig.fetchedAtMs < CONFIG_CACHE_TTL_MS) {
    return cachedConfig.data;
  }

  const fsDoc = await getCloudDoc(SYSTEM_SECRETS_COLLECTION, CONFIG_DOC_ID).catch(() => null);
  if (fsDoc && typeof fsDoc === 'object') {
    const normalized = normalizeConfig(fsDoc);
    cachedConfig = { data: normalized, fetchedAtMs: nowMs };
    return normalized;
  }

  if (getR2ConfigStatus().configured) {
    const r2Doc = await getJsonFromR2<SubscriptionExpiryAlertConfig>(R2_CONFIG_KEY).catch(() => null);
    if (r2Doc && typeof r2Doc === 'object') {
      const normalized = normalizeConfig(r2Doc);
      cachedConfig = { data: normalized, fetchedAtMs: nowMs };
      return normalized;
    }
  }

  const fresh = defaultConfig();
  cachedConfig = { data: fresh, fetchedAtMs: nowMs };
  return fresh;
}

export async function saveSubscriptionExpiryAlertConfig(
  config: SubscriptionExpiryAlertConfig
): Promise<void> {
  // Trim sentKeys to prevent unbounded growth (keep newest timestamps)
  const sentEntries = Object.entries(config.sentKeys || {});
  const trimmedSentKeys: Record<string, string> = {};
  if (sentEntries.length > MAX_SENT_KEYS) {
    sentEntries
      .sort((a, b) => String(b[1]).localeCompare(String(a[1])))
      .slice(0, MAX_SENT_KEYS)
      .forEach(([k, v]) => {
        trimmedSentKeys[k] = v;
      });
  } else {
    sentEntries.forEach(([k, v]) => {
      trimmedSentKeys[k] = v;
    });
  }

  const next: SubscriptionExpiryAlertConfig = {
    ...config,
    sentKeys: trimmedSentKeys,
    recentLogs: (config.recentLogs || []).slice(0, MAX_LOG_ENTRIES),
    updatedAt: new Date().toISOString(),
  };

  cachedConfig = { data: next, fetchedAtMs: Date.now() };

  await setCloudDoc(SYSTEM_SECRETS_COLLECTION, CONFIG_DOC_ID, next).catch(() => false);

  if (getR2ConfigStatus().configured) {
    await putJsonToR2({
      objectKey: R2_CONFIG_KEY,
      data: next,
      cacheControl: 'private, no-store, max-age=0',
    }).catch((err) => {
      console.warn('[ExpiryEmailAlerts] R2 mirror notice:', err?.message || err);
    });
  }
}

export function buildPublicExpiryAlertConfig(
  config: SubscriptionExpiryAlertConfig
): PublicSubscriptionExpiryAlertConfig {
  const sentMilestonesByBusiness: Record<
    string,
    Array<{ expiresAtIso: string; milestone: ExpiryAlertMilestone; sentAt: string }>
  > = {};

  for (const [key, sentAt] of Object.entries(config.sentKeys || {})) {
    const parts = key.split('__');
    if (parts.length !== 3) continue;
    const [businessId, expiresAtIso, milestoneRaw] = parts;
    if (
      milestoneRaw !== 'elapsed_50' &&
      milestoneRaw !== 'elapsed_75' &&
      milestoneRaw !== 'hours_24'
    ) {
      continue;
    }
    if (!sentMilestonesByBusiness[businessId]) {
      sentMilestonesByBusiness[businessId] = [];
    }
    sentMilestonesByBusiness[businessId].push({
      expiresAtIso,
      milestone: milestoneRaw,
      sentAt,
    });
  }

  return {
    resendConfigured: isResendConfiguredForExpiryAlerts(),
    fromEmail: getResendFromEmail(),
    globalEnabled: config.globalEnabled,
    tenantToggles: config.tenantToggles || {},
    recentLogs: (config.recentLogs || []).slice(0, 40),
    lastRunAt: config.lastRunAt,
    sentMilestonesByBusiness,
  };
}

function getTierFeeKes(tierId: string, billingCycle: string | null, pricingTiers: PricingTier[]): number {
  if (tierId === 'free') return 0;
  const found =
    pricingTiers.find((t) => t.id === tierId) ||
    DEFAULT_PRICING_TIERS.find((t) => t.id === tierId);
  if (!found) {
    return tierId === 'premium' ? 2999 : tierId === 'business' ? 1999 : 999;
  }
  if (billingCycle === 'annual' && found.annualPrice > 0) return found.annualPrice;
  return found.monthlyPrice;
}

export function evaluateTenantExpiryMilestone(
  biz: Business,
  nowMs = Date.now()
): {
  eligible: boolean;
  skipReason?: string;
  milestone: ExpiryAlertMilestone | null;
  expiresAtIso: string | null;
  elapsedPct: number | null;
  hoursRemaining: number | null;
  billingCycle: string | null;
  tierLabel: string;
  tierId: string;
} {
  const sub = biz.subscription;
  const tierId = normalizePlanTier(biz.plan, sub?.planId);
  const tierLabel = formatTierDisplayName(tierId);

  if (biz.id === 'biz-demo' || biz.id === 'biz-upfront') {
    return {
      eligible: false,
      skipReason: 'platform_exempt',
      milestone: null,
      expiresAtIso: null,
      elapsedPct: null,
      hoursRemaining: null,
      billingCycle: null,
      tierLabel,
      tierId,
    };
  }
  if (biz.status === 'suspended') {
    return {
      eligible: false,
      skipReason: 'tenant_suspended',
      milestone: null,
      expiresAtIso: null,
      elapsedPct: null,
      hoursRemaining: null,
      billingCycle: null,
      tierLabel,
      tierId,
    };
  }
  if (tierId === 'free') {
    return {
      eligible: false,
      skipReason: 'free_plan',
      milestone: null,
      expiresAtIso: null,
      elapsedPct: null,
      hoursRemaining: null,
      billingCycle: null,
      tierLabel,
      tierId,
    };
  }

  const rawExpires = sub?.expiresAt ? new Date(String(sub.expiresAt)).getTime() : NaN;
  if (!Number.isFinite(rawExpires) || rawExpires <= 0) {
    return {
      eligible: false,
      skipReason: 'no_expiry_date',
      milestone: null,
      expiresAtIso: null,
      elapsedPct: null,
      hoursRemaining: null,
      billingCycle: null,
      tierLabel,
      tierId,
    };
  }

  const expiresAtIso = new Date(rawExpires).toISOString();
  const remainingMs = rawExpires - nowMs;
  if (remainingMs <= 0) {
    return {
      eligible: false,
      skipReason: 'already_expired',
      milestone: null,
      expiresAtIso,
      elapsedPct: 100,
      hoursRemaining: Math.floor(remainingMs / HOUR_MS),
      billingCycle: null,
      tierLabel,
      tierId,
    };
  }

  const billingCycle =
    typeof sub?.billingCycle === 'string' && sub.billingCycle.trim()
      ? sub.billingCycle.trim().toLowerCase()
      : null;
  if (billingCycle === 'lifetime') {
    return {
      eligible: false,
      skipReason: 'lifetime_plan',
      milestone: null,
      expiresAtIso,
      elapsedPct: null,
      hoursRemaining: null,
      billingCycle,
      tierLabel,
      tierId,
    };
  }

  const rawActivated = sub?.activatedAt ? new Date(String(sub.activatedAt)).getTime() : NaN;
  const cycleWindowDays = billingCycle === 'annual' ? 365 : 30;
  const startMs =
    Number.isFinite(rawActivated) && rawActivated > 0 && rawActivated < rawExpires
      ? rawActivated
      : rawExpires - cycleWindowDays * DAY_MS;

  const totalMs = rawExpires - startMs;
  const elapsedMs = Math.max(0, nowMs - startMs);
  const elapsedPct = totalMs > 0 ? Math.min(100, Math.round((elapsedMs / totalMs) * 100)) : 0;
  const hoursRemaining = Math.max(0, Math.ceil(remainingMs / HOUR_MS));

  // Pick the highest applicable milestone so catch-up runs send only 1 email, never a burst.
  let milestone: ExpiryAlertMilestone | null = null;
  if (remainingMs <= 24 * HOUR_MS) {
    milestone = 'hours_24';
  } else if (elapsedPct >= 75) {
    milestone = 'elapsed_75';
  } else if (elapsedPct >= 50) {
    milestone = 'elapsed_50';
  }

  return {
    eligible: Boolean(milestone),
    skipReason: milestone ? undefined : 'below_threshold',
    milestone,
    expiresAtIso,
    elapsedPct,
    hoursRemaining,
    billingCycle,
    tierLabel,
    tierId,
  };
}

function formatReadableDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function buildExpiryAlertEmailContent(params: {
  biz: Business;
  tierLabel: string;
  milestone: ExpiryAlertMilestone;
  expiresAtIso: string;
  elapsedPct: number | null;
  hoursRemaining: number | null;
  billingCycle: string | null;
  renewalAmountKes: number;
  appBaseUrl?: string;
}): { subject: string; html: string; text: string } {
  const {
    biz,
    tierLabel,
    milestone,
    expiresAtIso,
    elapsedPct,
    hoursRemaining,
    billingCycle,
    renewalAmountKes,
    appBaseUrl,
  } = params;

  const safeBizName = escapeHtml(biz.name);
  const safeCode = escapeHtml(biz.code);
  const safeOwner = escapeHtml((biz.ownerName || '').trim() || `${biz.name} Team`);
  const safeTier = escapeHtml(tierLabel);
  const expiryDateStr = formatReadableDate(expiresAtIso);
  const safeExpiryDate = escapeHtml(expiryDateStr);
  const cycleLabel =
    billingCycle === 'annual' ? 'Annual' : billingCycle === 'monthly' ? 'Monthly' : 'Subscription';
  const amountSuffix = billingCycle === 'annual' ? '/year' : '/month';
  const amountStr =
    renewalAmountKes > 0 ? `KES ${renewalAmountKes.toLocaleString()}${amountSuffix}` : '';

  const accentHex = milestone === 'hours_24' ? '#dc2626' : '#d97706';
  const headline =
    milestone === 'hours_24'
      ? `Final Notice: ${biz.name} expires in ${hoursRemaining !== null ? `${hoursRemaining}h` : '24 hours'}`
      : milestone === 'elapsed_75'
      ? `75% of your SokoPoS ${tierLabel} term has elapsed`
      : `Halfway check-in: 50% of your SokoPoS ${tierLabel} term has elapsed`;

  const subject =
    milestone === 'hours_24'
      ? `Action required: ${biz.name} SokoPoS subscription expires tomorrow`
      : milestone === 'elapsed_75'
      ? `Renewal reminder: 75% of your ${biz.name} SokoPoS plan period elapsed`
      : `SokoPoS update: 50% of your ${biz.name} subscription period elapsed`;

  const introText =
    milestone === 'hours_24'
      ? `Your ${tierLabel} (${cycleLabel}) subscription for ${biz.name} (${biz.code}) expires on ${expiryDateStr}. Renew within the next 24 hours to keep all registers, branch limits, and staff access active without interruption.`
      : milestone === 'elapsed_75'
      ? `You have used ${elapsedPct ?? 75}% of your current ${tierLabel} (${cycleLabel}) subscription period for ${biz.name} (${biz.code}). It is scheduled to end on ${expiryDateStr}.`
      : `Just a quick heads-up that ${elapsedPct ?? 50}% of your current ${tierLabel} (${cycleLabel}) subscription period for ${biz.name} (${biz.code}) has elapsed. Your current term remains active through ${expiryDateStr}.`;

  const safeUrl = safeAppUrl(appBaseUrl);
  const ctaHtml = safeUrl
    ? `<div style="margin-top:20px;">
        <a href="${escapeHtml(safeUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 18px;border-radius:8px;">
          Open SokoPoS to Renew
        </a>
      </div>`
    : '';

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
      <div style="border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:16px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:${accentHex};">
          ${escapeHtml(getMilestoneLabel(milestone))} · Subscription Reminder
        </div>
        <h1 style="margin:6px 0 2px;font-size:19px;font-weight:700;color:#0f172a;">
          ${escapeHtml(headline)}
        </h1>
        <div style="font-size:13px;color:#64748b;">
          ${safeBizName} · Code: <span style="font-family:monospace;">${safeCode}</span>
        </div>
      </div>

      <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
        Hello ${safeOwner},
      </p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
        ${escapeHtml(introText)}
      </p>

      <table style="width:100%;border-collapse:collapse;font-size:13px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
        <tr>
          <td style="padding:10px 14px;color:#64748b;border-bottom:1px solid #e2e8f0;">Plan</td>
          <td style="padding:10px 14px;text-align:right;font-weight:600;color:#0f172a;border-bottom:1px solid #e2e8f0;">${safeTier} (${escapeHtml(cycleLabel)})</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;color:#64748b;${amountStr ? 'border-bottom:1px solid #e2e8f0;' : ''}">Term Ends</td>
          <td style="padding:10px 14px;text-align:right;font-family:monospace;font-weight:600;color:#0f172a;${amountStr ? 'border-bottom:1px solid #e2e8f0;' : ''}">${safeExpiryDate}</td>
        </tr>
        ${
          amountStr
            ? `<tr>
                <td style="padding:10px 14px;color:#64748b;">Renewal Amount</td>
                <td style="padding:10px 14px;text-align:right;font-family:monospace;font-weight:600;color:#0f172a;">${escapeHtml(amountStr)}</td>
              </tr>`
            : ''
        }
      </table>

      <p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:#475569;">
        To renew via M-Pesa, sign in to SokoPoS and navigate to <strong>Settings &rarr; Subscription</strong>.
      </p>

      ${ctaHtml}

      <div style="margin-top:22px;padding-top:12px;border-top:1px solid #f1f5f9;font-size:11px;color:#94a3b8;">
        If you have already renewed, please disregard this notice. Automated reminders are sent only to verified tenant owner emails.
      </div>
    </div>
  `;

  const textLines = [
    `Hello ${(biz.ownerName || '').trim() || `${biz.name} Team`},`,
    '',
    introText,
    '',
    `Plan: ${tierLabel} (${cycleLabel})`,
    `Term Ends: ${expiryDateStr}`,
    ...(amountStr ? [`Renewal Amount: ${amountStr}`] : []),
    '',
    `To renew via M-Pesa, open SokoPoS -> Settings -> Subscription (Code: ${biz.code}).`,
    ...(safeUrl ? [safeUrl] : []),
    '',
    'If you have already renewed, please disregard this message. Thank you for choosing SokoPoS!',
  ];

  return { subject, html, text: textLines.join('\n') };
}

async function checkVerifiedEmailCached(
  email: string,
  lookupFn: EmailVerificationLookupFn
): Promise<EmailVerificationResult> {
  const nowMs = Date.now();
  const cached = verifyCache.get(email);
  if (cached && nowMs < cached.expiresAtMs) {
    return cached.result;
  }
  const result = await lookupFn(email);
  const ttl = result.status === 'unavailable' ? 60 * 1000 : VERIFY_CACHE_TTL_MS;
  verifyCache.set(email, { result, expiresAtMs: nowMs + ttl });
  return result;
}

export async function runSubscriptionExpiryEmailSweep(params: {
  businesses: Business[];
  pricingTiers?: PricingTier[];
  lookupEmailVerified: EmailVerificationLookupFn;
  triggeredBy: 'scheduler' | 'superadmin_manual';
  dryRun?: boolean;
  targetBusinessId?: string;
  appBaseUrl?: string;
}): Promise<SubscriptionAlertSweepSummary> {
  const dryRun = Boolean(params.dryRun);
  const resendConfigured = isResendConfiguredForExpiryAlerts();
  const config = await loadSubscriptionExpiryAlertConfig(true);
  const pricingTiers =
    Array.isArray(params.pricingTiers) && params.pricingTiers.length > 0
      ? params.pricingTiers
      : DEFAULT_PRICING_TIERS;
  const ranAt = new Date().toISOString();
  const nowMs = Date.now();

  const results: SubscriptionAlertSweepItemResult[] = [];
  const newLogs: SubscriptionExpiryEmailLogEntry[] = [];
  let sentCount = 0;
  let wouldSendCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let configDirty = false;

  const targetList = params.targetBusinessId
    ? params.businesses.filter((b) => b.id === params.targetBusinessId)
    : params.businesses;

  for (const biz of targetList) {
    if (!biz?.id) continue;

    const evalRes = evaluateTenantExpiryMilestone(biz, nowMs);
    const cleanEmail = isDeliverableOwnerEmail(biz.ownerEmail);
    const milestoneLabel = evalRes.milestone ? getMilestoneLabel(evalRes.milestone) : null;

    if (!evalRes.eligible || !evalRes.milestone || !evalRes.expiresAtIso) {
      skippedCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'skipped',
        reason: evalRes.skipReason || 'not_eligible',
      });
      continue;
    }

    if (!config.globalEnabled) {
      skippedCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'skipped',
        reason: 'global_paused',
      });
      continue;
    }

    if (!isTenantExpiryAlertEnabled(config, biz.id)) {
      skippedCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'skipped',
        reason: 'tenant_disabled',
      });
      continue;
    }

    const termKey = buildExpiryTermKey(biz.id, evalRes.expiresAtIso, evalRes.milestone);
    const final24hKey = buildExpiryTermKey(biz.id, evalRes.expiresAtIso, 'hours_24');
    if (
      config.sentKeys[termKey] ||
      (evalRes.milestone !== 'hours_24' && config.sentKeys[final24hKey])
    ) {
      skippedCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'skipped',
        reason: 'already_sent',
      });
      continue;
    }

    if (!cleanEmail) {
      skippedCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: null,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'skipped',
        reason: 'invalid_email',
      });
      continue;
    }

    const verification = await checkVerifiedEmailCached(cleanEmail, params.lookupEmailVerified);
    if (verification.status !== 'verified') {
      const skipReason =
        verification.status === 'unverified'
          ? 'email_unverified'
          : verification.status === 'not_found'
          ? 'account_not_found'
          : 'verification_unavailable';
      skippedCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'skipped',
        reason: skipReason,
      });
      if (!dryRun) {
        newLogs.push({
          id: `exp-${crypto.randomUUID()}`,
          businessId: biz.id,
          businessName: biz.name,
          businessCode: biz.code,
          recipientEmail: cleanEmail,
          milestone: evalRes.milestone,
          milestoneLabel: milestoneLabel || evalRes.milestone,
          expiresAtIso: evalRes.expiresAtIso,
          status: 'skipped',
          reason: skipReason,
          triggeredBy: params.triggeredBy,
          dispatchedAt: ranAt,
        });
        configDirty = true;
      }
      continue;
    }

    if (dryRun) {
      wouldSendCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'would_send',
        reason: 'eligible_verified',
      });
      continue;
    }

    if (!resendConfigured) {
      failedCount += 1;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'failed',
        reason: 'resend_not_configured',
      });
      continue;
    }

    const renewalAmountKes =
      typeof biz.subscription?.amountKes === 'number' && biz.subscription.amountKes > 0
        ? biz.subscription.amountKes
        : getTierFeeKes(evalRes.tierId, evalRes.billingCycle, pricingTiers);

    const { subject, html, text } = buildExpiryAlertEmailContent({
      biz,
      tierLabel: evalRes.tierLabel,
      milestone: evalRes.milestone,
      expiresAtIso: evalRes.expiresAtIso,
      elapsedPct: evalRes.elapsedPct,
      hoursRemaining: evalRes.hoursRemaining,
      billingCycle: evalRes.billingCycle,
      renewalAmountKes,
      appBaseUrl: params.appBaseUrl || process.env.APP_URL,
    });

    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${(process.env.RESEND_API_KEY || '').trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: getResendFromEmail(),
          to: [cleanEmail],
          subject,
          html,
          text,
          headers: {
            'X-Entity-Ref-ID': termKey,
          },
        }),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok) {
        const providerMessageId = json?.id ? String(json.id) : undefined;
        config.sentKeys[termKey] = ranAt;
        sentCount += 1;
        configDirty = true;
        results.push({
          businessId: biz.id,
          businessName: biz.name,
          businessCode: biz.code,
          recipientEmail: cleanEmail,
          milestone: evalRes.milestone,
          milestoneLabel,
          expiresAtIso: evalRes.expiresAtIso,
          elapsedPct: evalRes.elapsedPct,
          hoursRemaining: evalRes.hoursRemaining,
          action: 'sent',
          reason: 'delivered',
          providerMessageId,
        });
        newLogs.push({
          id: `exp-${crypto.randomUUID()}`,
          businessId: biz.id,
          businessName: biz.name,
          businessCode: biz.code,
          recipientEmail: cleanEmail,
          milestone: evalRes.milestone,
          milestoneLabel: milestoneLabel || evalRes.milestone,
          expiresAtIso: evalRes.expiresAtIso,
          status: 'sent',
          providerMessageId,
          triggeredBy: params.triggeredBy,
          dispatchedAt: ranAt,
        });
      } else {
        const errMsg = String(json?.message || `Resend returned HTTP ${resp.status}`);
        failedCount += 1;
        configDirty = true;
        results.push({
          businessId: biz.id,
          businessName: biz.name,
          businessCode: biz.code,
          recipientEmail: cleanEmail,
          milestone: evalRes.milestone,
          milestoneLabel,
          expiresAtIso: evalRes.expiresAtIso,
          elapsedPct: evalRes.elapsedPct,
          hoursRemaining: evalRes.hoursRemaining,
          action: 'failed',
          reason: errMsg,
        });
        newLogs.push({
          id: `exp-${crypto.randomUUID()}`,
          businessId: biz.id,
          businessName: biz.name,
          businessCode: biz.code,
          recipientEmail: cleanEmail,
          milestone: evalRes.milestone,
          milestoneLabel: milestoneLabel || evalRes.milestone,
          expiresAtIso: evalRes.expiresAtIso,
          status: 'failed',
          reason: errMsg,
          triggeredBy: params.triggeredBy,
          dispatchedAt: ranAt,
        });
      }
    } catch (err: any) {
      const errMsg = String(err?.message || 'Resend network request failed.');
      failedCount += 1;
      configDirty = true;
      results.push({
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel,
        expiresAtIso: evalRes.expiresAtIso,
        elapsedPct: evalRes.elapsedPct,
        hoursRemaining: evalRes.hoursRemaining,
        action: 'failed',
        reason: errMsg,
      });
      newLogs.push({
        id: `exp-${crypto.randomUUID()}`,
        businessId: biz.id,
        businessName: biz.name,
        businessCode: biz.code,
        recipientEmail: cleanEmail,
        milestone: evalRes.milestone,
        milestoneLabel: milestoneLabel || evalRes.milestone,
        expiresAtIso: evalRes.expiresAtIso,
        status: 'failed',
        reason: errMsg,
        triggeredBy: params.triggeredBy,
        dispatchedAt: ranAt,
      });
    }
  }

  if (!dryRun && (configDirty || !params.targetBusinessId)) {
    config.lastRunAt = ranAt;
    if (newLogs.length > 0) {
      config.recentLogs = [...newLogs.reverse(), ...(config.recentLogs || [])].slice(
        0,
        MAX_LOG_ENTRIES
      );
    }
    await saveSubscriptionExpiryAlertConfig(config);
  }

  return {
    ok: true,
    dryRun,
    resendConfigured,
    globalEnabled: config.globalEnabled,
    evaluatedCount: results.length,
    sentCount,
    wouldSendCount,
    skippedCount,
    failedCount,
    ranAt,
    results,
  };
}

export class SubscriptionExpiryEmailScheduler {
  private readonly holderId = `sub-exp-${crypto.randomUUID()}`;
  private timer: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;
  private readonly lookupEmailVerified: EmailVerificationLookupFn;

  constructor(options: { lookupEmailVerified: EmailVerificationLookupFn }) {
    this.lookupEmailVerified = options.lookupEmailVerified;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 15 * 60 * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      if (!isResendConfiguredForExpiryAlerts()) return;

      const config = await loadSubscriptionExpiryAlertConfig(true);
      if (!config.globalEnabled) return;

      const lease = await tryAcquireOrRenewCloudLease({
        leaseId: 'subscription_expiry_email_dispatcher',
        holderId: this.holderId,
        ttlMs: 120_000,
      });
      if (!lease.acquired) return;

      const businessesRaw = await listCloudDocs('businesses', 250).catch(() => []);
      const businesses = businessesRaw as Business[];
      if (businesses.length === 0) return;

      await runSubscriptionExpiryEmailSweep({
        businesses,
        lookupEmailVerified: this.lookupEmailVerified,
        triggeredBy: 'scheduler',
        dryRun: false,
      });
    } catch (err) {
      console.warn('[SubscriptionExpiryEmailScheduler] tick notice:', err);
    } finally {
      this.isTicking = false;
    }
  }
}
