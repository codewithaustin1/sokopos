import crypto from 'crypto';
import type { Business } from '../types';
import type {
  MarketingActivityFilter,
  MarketingAudiencePreviewResult,
  MarketingBootstrapStatus,
  MarketingCampaign,
  MarketingCampaignRun,
  MarketingCampaignStats,
  MarketingIntervalUnit,
  MarketingOnboardedPreset,
  MarketingScheduleConfig,
  MarketingSegmentFilter,
  MarketingSender,
  MarketingSendJob,
  MarketingSuppression,
  MarketingSuppressionReason,
  MarketingTemplate,
} from '../types/marketing';
import {
  deleteCloudDoc,
  getCloudDoc,
  listCloudDocs,
  patchCloudDoc,
  queryCloudDocs,
  resolveSharedSecretKey,
  setCloudDoc,
  tryAcquireOrRenewCloudLease,
} from './cloudStateStore';
import {
  type EmailVerificationLookupFn,
  type EmailVerificationResult,
  isDeliverableOwnerEmail,
} from './subscriptionExpiryEmailService';
import { formatTierDisplayName, normalizePlanTier } from '../utils/subscriptionEntitlements';

export const MARKETING_COLLECTIONS = {
  senders: 'marketing_senders',
  templates: 'marketing_templates',
  campaigns: 'marketing_campaigns',
  runs: 'marketing_campaign_runs',
  jobs: 'marketing_send_jobs',
  suppressions: 'marketing_suppressions',
  webhookEvents: 'marketing_webhook_events',
  softBounces: 'marketing_soft_bounces',
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 50;
const BATCH_INTERVAL_SECONDS = 30;
const SCHEDULER_TICK_MS = 60_000;
const MAX_RETRY_ATTEMPTS = 3;
const MAX_BOUNCE_RATE_PCT = 3.0;
const MAX_COMPLAINT_RATE_PCT = 0.1;
const VERIFY_CACHE_TTL_MS = 15 * 60 * 1000;
const DOMAIN_PROBE_CACHE_TTL_MS = 10 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const verifyCache = new Map<string, { result: EmailVerificationResult; expiresAtMs: number }>();
let domainProbeCache: {
  keyMode: 'sending_only' | 'full_access' | 'unconfigured';
  verifiedDomains: Array<{ name: string; status: string }>;
  expiresAtMs: number;
} | null = null;

function getResendApiKey(): string {
  const key = (process.env.RESEND_API_KEY || '').trim();
  return key && key !== 'MY_RESEND_API_KEY' ? key : '';
}

export function isMarketingResendConfigured(): boolean {
  return Boolean(getResendApiKey());
}

export function getAllowedMarketingDomains(): string[] {
  const raw = (process.env.RESEND_ALLOWED_FROM_DOMAINS || '').trim();
  const parsed = raw
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
    .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : ['sokoplus.co.ke'];
}

export function getDefaultMarketingReplyTo(): string {
  const envVal = (process.env.MARKETING_DEFAULT_REPLY_TO || '').trim().toLowerCase();
  if (envVal && EMAIL_PATTERN.test(envVal)) return envVal;
  return `info@${getAllowedMarketingDomains()[0]}`;
}

export function isWebhookSecretConfigured(): boolean {
  return Boolean((process.env.RESEND_WEBHOOK_SECRET || '').trim());
}

export function hashEmailKey(email: string): string {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 40);
}

export function isValidMarketingId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{3,120}$/.test(raw.trim());
}

export function maskEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const [local, domain] = clean.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.min(5, Math.max(2, local.length - visible.length)))}@${domain}`;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeBaseUrl(rawUrl?: string): string {
  const candidate = String(rawUrl || process.env.APP_URL || '').trim();
  if (!candidate || candidate === 'MY_APP_URL') return 'https://sokoplus.co.ke';
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // ignore malformed URL
  }
  return 'https://sokoplus.co.ke';
}

function isSafeHref(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('{{') && trimmed.endsWith('}}')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

/**
 * Strips executable/dangerous markup and unsafe URL schemes from drafted email HTML.
 */
export function sanitizeMarketingHtml(rawHtml: string): string {
  let html = String(rawHtml || '').slice(0, 120_000);
  // Remove high-risk blocks including inner text
  html = html.replace(
    /<\s*(script|style|iframe|object|embed|form|input|textarea|button|select|svg|math|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ''
  );
  // Remove self-closing/unclosed dangerous tags
  html = html.replace(
    /<\s*\/?\s*(script|style|iframe|object|embed|form|input|textarea|button|select|svg|math|meta|link|base)[^>]*\/?\s*>/gi,
    ''
  );
  // Remove inline event handlers (onClick=, onerror=, etc.)
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Remove dangerous style expressions
  html = html.replace(/style\s*=\s*(["'])([\s\S]*?)\1/gi, (_match, q, val) => {
    const cleaned = String(val)
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/javascript\s*:/gi, '')
      .replace(/url\s*\([^)]*\)/gi, '')
      .trim();
    return cleaned ? `style=${q}${cleaned}${q}` : '';
  });
  // Enforce safe href/src schemes
  html = html.replace(/\s(href|src)\s*=\s*(["'])([\s\S]*?)\2/gi, (_match, attr, q, val) => {
    const decoded = String(val).trim();
    if (String(attr).toLowerCase() === 'href') {
      return isSafeHref(decoded) ? ` href=${q}${decoded}${q}` : ' href="#"';
    }
    if (/^https:\/\//i.test(decoded)) {
      return ` src=${q}${decoded}${q}`;
    }
    return '';
  });
  return html.trim();
}

export function htmlToPlainText(html: string): string {
  return String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, '\n\n')
    .replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<a\b[^>]*href=(["'])([\s\S]*?)\1[^>]*>([\s\S]*?)<\/a>/gi, '$3 ($2)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function interpolateVariables(
  template: string,
  vars: Record<string, string>,
  escapeValues: boolean
): string {
  return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) return '';
    const raw = vars[key] ?? '';
    if (!escapeValues) return raw;
    if (key === 'unsubscribeUrl') {
      return isSafeHref(raw) ? escapeHtml(raw) : '#';
    }
    return escapeHtml(raw);
  });
}

export async function createUnsubscribeToken(email: string, campaignId?: string): Promise<string> {
  const secret = await resolveSharedSecretKey('MARKETING_UNSUBSCRIBE_SECRET');
  const payloadObj = {
    e: email.trim().toLowerCase(),
    c: campaignId ? String(campaignId).slice(0, 80) : '',
    t: Date.now(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret.keyBuffer)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export async function verifyUnsubscribeToken(
  token: string
): Promise<{ valid: boolean; email?: string; campaignId?: string }> {
  try {
    const clean = String(token || '').trim();
    const parts = clean.split('.');
    if (parts.length !== 2) return { valid: false };
    const [payloadB64, providedSig] = parts;
    if (!payloadB64 || !providedSig) return { valid: false };
    const secret = await resolveSharedSecretKey('MARKETING_UNSUBSCRIBE_SECRET');
    const expectedSig = crypto
      .createHmac('sha256', secret.keyBuffer)
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false };
    }
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const email = String(parsed?.e || '').trim().toLowerCase();
    if (!email || !EMAIL_PATTERN.test(email)) return { valid: false };
    return {
      valid: true,
      email,
      campaignId: parsed?.c ? String(parsed.c) : undefined,
    };
  } catch {
    return { valid: false };
  }
}

export function buildMarketingEmailShell(params: {
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
  contentMode: 'rich' | 'plain';
  senderDisplayName: string;
  replyTo?: string;
  unsubscribeUrl: string;
  mergeVars: Record<string, string>;
}): { subject: string; html: string; text: string } {
  const vars: Record<string, string> = {
    ...params.mergeVars,
    unsubscribeUrl: params.unsubscribeUrl,
  };
  const subject = interpolateVariables(params.subject, vars, false).slice(0, 180);
  const preheader = params.preheader
    ? escapeHtml(interpolateVariables(params.preheader, vars, false).slice(0, 180))
    : '';
  const safeReplyTo = escapeHtml(params.replyTo || getDefaultMarketingReplyTo());
  const safeSenderName = escapeHtml(params.senderDisplayName || 'SokoPoS');
  const safeUnsub = isSafeHref(params.unsubscribeUrl) ? escapeHtml(params.unsubscribeUrl) : '#';

  const sanitizedInnerHtml =
    params.contentMode === 'plain'
      ? interpolateVariables(params.textBody || htmlToPlainText(params.htmlBody), vars, true)
          .split(/\n{2,}/)
          .map(
            (para) =>
              `<p style="margin:0 0 14px;line-height:1.6;color:#1e293b;font-size:15px;">${para.replace(/\n/g, '<br />')}</p>`
          )
          .join('')
      : interpolateVariables(sanitizeMarketingHtml(params.htmlBody), vars, true);

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    ${
      preheader
        ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${preheader}</div>`
        : ''
    }
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f1f5f9;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#132c54;padding:18px 28px;">
                <span style="font-size:16px;font-weight:700;letter-spacing:-0.01em;color:#ffffff;">${safeSenderName}</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;font-size:15px;line-height:1.6;color:#1e293b;">
                ${sanitizedInnerHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#64748b;">
                <p style="margin:0 0 6px;">You received this email because you have a verified account on SokoPoS (${escapeHtml(vars.email || '')}).</p>
                <p style="margin:0 0 6px;">Questions? Reply to <a href="mailto:${safeReplyTo}" style="color:#132c54;text-decoration:underline;">${safeReplyTo}</a>.</p>
                <p style="margin:0;">
                  <a href="${safeUnsub}" style="color:#475569;text-decoration:underline;">Unsubscribe from marketing updates</a>
                  &nbsp;·&nbsp;Transactional security &amp; receipt emails are not affected.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const baseText =
    params.contentMode === 'plain'
      ? interpolateVariables(params.textBody || htmlToPlainText(params.htmlBody), vars, false)
      : interpolateVariables(
          params.textBody?.trim() ? params.textBody : htmlToPlainText(sanitizeMarketingHtml(params.htmlBody)),
          vars,
          false
        );

  const text = `${baseText}\n\n---\nYou received this email because you have a verified account on SokoPoS.\nReply to: ${
    params.replyTo || getDefaultMarketingReplyTo()
  }\nUnsubscribe from marketing updates: ${params.unsubscribeUrl}`;

  return { subject, html, text };
}

export async function probeResendDomainAccess(force = false): Promise<{
  keyMode: 'sending_only' | 'full_access' | 'unconfigured';
  verifiedDomains: Array<{ name: string; status: string }>;
}> {
  const apiKey = getResendApiKey();
  if (!apiKey) {
    return { keyMode: 'unconfigured', verifiedDomains: [] };
  }
  if (!force && domainProbeCache && Date.now() < domainProbeCache.expiresAtMs) {
    return {
      keyMode: domainProbeCache.keyMode,
      verifiedDomains: domainProbeCache.verifiedDomains,
    };
  }
  try {
    const resp = await fetch('https://api.resend.com/domains', {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (resp.status === 401 || resp.status === 403) {
      domainProbeCache = {
        keyMode: 'sending_only',
        verifiedDomains: [],
        expiresAtMs: Date.now() + DOMAIN_PROBE_CACHE_TTL_MS,
      };
      return { keyMode: 'sending_only', verifiedDomains: [] };
    }
    if (!resp.ok) {
      return {
        keyMode: domainProbeCache?.keyMode || 'sending_only',
        verifiedDomains: domainProbeCache?.verifiedDomains || [],
      };
    }
    const json: any = await resp.json().catch(() => ({}));
    const list: any[] = Array.isArray(json?.data) ? json.data : [];
    const verifiedDomains = list
      .filter((d) => d && typeof d.name === 'string')
      .map((d) => ({
        name: String(d.name).trim().toLowerCase(),
        status: String(d.status || 'unknown').trim().toLowerCase(),
      }));
    domainProbeCache = {
      keyMode: 'full_access',
      verifiedDomains,
      expiresAtMs: Date.now() + DOMAIN_PROBE_CACHE_TTL_MS,
    };
    return { keyMode: 'full_access', verifiedDomains };
  } catch {
    return {
      keyMode: domainProbeCache?.keyMode || 'sending_only',
      verifiedDomains: domainProbeCache?.verifiedDomains || [],
    };
  }
}

function buildDefaultSenders(): MarketingSender[] {
  const now = new Date().toISOString();
  const domain = getAllowedMarketingDomains()[0];
  const replyTo = getDefaultMarketingReplyTo();
  return [
    {
      id: 'sender-updates',
      displayName: 'SokoPoS Updates',
      email: `updates@${domain}`,
      replyTo,
      domain,
      status: 'verified',
      source: 'allowlist',
      isDefault: true,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sender-info',
      displayName: 'SokoPoS Team',
      email: `info@${domain}`,
      replyTo,
      domain,
      status: 'verified',
      source: 'allowlist',
      isDefault: false,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sender-noreply',
      displayName: 'SokoPoS Notifications',
      email: `noreply@${domain}`,
      replyTo,
      domain,
      status: 'verified',
      source: 'allowlist',
      isDefault: false,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function buildDefaultTemplates(): MarketingTemplate[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'tpl-feature-launch',
      name: 'Product Update & Feature Launch',
      category: 'announcement',
      subject: 'New in SokoPoS: Faster checkout & smarter stock tracking',
      preheader: 'See what is newly available for {{businessName}}.',
      htmlBody:
        '<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Hi {{firstName}},</h2>' +
        '<p style="margin:0 0 14px;">We just rolled out updates in SokoPoS designed to save time at the counter and give you tighter inventory visibility at <strong>{{businessName}}</strong>.</p>' +
        '<ul style="margin:0 0 18px;padding-left:20px;">' +
        '<li style="margin-bottom:6px;">Unified thermal PDF receipts across direct print and downloads</li>' +
        '<li style="margin-bottom:6px;">Batch &amp; expiry tracking with FEFO deductions and alerts</li>' +
        '<li style="margin-bottom:6px;">Smoother workspace navigation across mobile and desktop registers</li>' +
        '</ul>' +
        '<p style="margin:0 0 20px;">Log in to your register anytime to try them out on your <strong>{{planName}}</strong> plan.</p>' +
        '<p style="margin:0;"><a href="https://sokoplus.co.ke" style="display:inline-block;background-color:#132c54;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px;">Open SokoPoS</a></p>',
      textBody:
        'Hi {{firstName}},\n\nWe just rolled out updates in SokoPoS designed to save time at the counter and give you tighter inventory visibility at {{businessName}}.\n\n• Unified thermal PDF receipts across direct print and downloads\n• Batch & expiry tracking with FEFO deductions and alerts\n• Smoother workspace navigation across mobile and desktop registers\n\nLog in anytime to try them out on your {{planName}} plan: https://sokoplus.co.ke',
      isSystemDefault: true,
      variables: ['firstName', 'businessName', 'planName', 'email', 'unsubscribeUrl'],
      updatedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'tpl-onboarding-checkin',
      name: 'New Store Onboarding Check-In',
      category: 'onboarding',
      subject: 'Getting the most out of {{businessName}} on SokoPoS',
      preheader: 'Quick tips to finish setup in minutes.',
      htmlBody:
        '<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Welcome aboard, {{firstName}}!</h2>' +
        '<p style="margin:0 0 14px;">Thanks for setting up <strong>{{businessName}}</strong> on SokoPoS. Here are three quick wins stores complete in their first week:</p>' +
        '<ol style="margin:0 0 18px;padding-left:20px;">' +
        '<li style="margin-bottom:6px;">Bulk-import products and set low-stock reorder levels</li>' +
        '<li style="margin-bottom:6px;">Verify your thermal receipt width (58mm or 80mm) in Settings</li>' +
        '<li style="margin-bottom:6px;">Add cashier PINs so shifts reconcile cleanly by operator</li>' +
        '</ol>' +
        '<p style="margin:0;">Need help with setup or eTIMS onboarding? Just reply to this email and our team will assist.</p>',
      textBody:
        'Welcome aboard, {{firstName}}!\n\nThanks for setting up {{businessName}} on SokoPoS. Three quick wins for your first week:\n1. Bulk-import products and set low-stock reorder levels\n2. Verify your thermal receipt width (58mm or 80mm) in Settings\n3. Add cashier PINs so shifts reconcile cleanly by operator\n\nNeed help with setup or eTIMS onboarding? Just reply to this email.',
      isSystemDefault: true,
      variables: ['firstName', 'businessName', 'planName', 'email', 'unsubscribeUrl'],
      updatedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'tpl-inactive-checkin',
      name: 'Inactive Store Check-In',
      category: 'retention',
      subject: 'Need a hand getting {{businessName}} back up and running?',
      preheader: 'Our team is here if anything blocked your setup.',
      htmlBody:
        '<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Hi {{firstName}},</h2>' +
        '<p style="margin:0 0 14px;">We noticed it has been a little while since <strong>{{businessName}}</strong> last signed in to SokoPoS.</p>' +
        '<p style="margin:0 0 14px;">If you ran into any trouble with inventory import, M-Pesa checkout, receipt printing, or eTIMS settings, just reply to this email—we will gladly help sort it out.</p>' +
        '<p style="margin:0;"><a href="https://sokoplus.co.ke" style="display:inline-block;background-color:#132c54;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px;">Return to Dashboard</a></p>',
      textBody:
        'Hi {{firstName}},\n\nWe noticed it has been a little while since {{businessName}} last signed in to SokoPoS.\n\nIf you ran into any trouble with inventory import, M-Pesa checkout, receipt printing, or eTIMS settings, just reply to this email—we will gladly help sort it out.\n\nReturn to dashboard: https://sokoplus.co.ke',
      isSystemDefault: true,
      variables: ['firstName', 'businessName', 'planName', 'email', 'unsubscribeUrl'],
      updatedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export async function listMarketingSenders(): Promise<MarketingSender[]> {
  const docs = (await listCloudDocs(MARKETING_COLLECTIONS.senders, 100).catch(() => [])) as MarketingSender[];
  if (docs.length > 0) {
    return docs.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
  }
  const defaults = buildDefaultSenders();
  await Promise.all(
    defaults.map((sender) => setCloudDoc(MARKETING_COLLECTIONS.senders, sender.id, sender).catch(() => false))
  );
  return defaults;
}

export async function upsertMarketingSender(params: {
  id?: string;
  displayName: string;
  email: string;
  replyTo?: string;
  isDefault?: boolean;
  status?: 'verified' | 'pending' | 'disabled';
  actor: string;
}): Promise<MarketingSender> {
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(cleanEmail)) {
    throw new Error('Enter a valid sender email address.');
  }
  const domain = cleanEmail.split('@')[1] || '';
  const allowedDomains = getAllowedMarketingDomains();
  const probe = await probeResendDomainAccess(false);
  const inVerifiedResend =
    probe.keyMode === 'full_access' &&
    probe.verifiedDomains.some((d) => d.name === domain && d.status === 'verified');
  const inAllowlist = allowedDomains.includes(domain);

  if (domain === 'resend.dev' || cleanEmail === 'onboarding@resend.dev') {
    throw new Error('onboarding@resend.dev cannot be used for marketing campaigns. Use your verified domain.');
  }
  if (!inAllowlist && !inVerifiedResend) {
    throw new Error(
      `Sender domain "${domain}" is not in the allowed verified domains (${allowedDomains.join(', ')}).`
    );
  }

  const cleanReplyTo = String(params.replyTo || getDefaultMarketingReplyTo()).trim().toLowerCase();
  if (cleanReplyTo && !EMAIL_PATTERN.test(cleanReplyTo)) {
    throw new Error('Enter a valid reply-to email address.');
  }

  const now = new Date().toISOString();
  const id = params.id && isValidMarketingId(params.id)
    ? params.id.trim()
    : `sender-${hashEmailKey(cleanEmail).slice(0, 12)}`;
  const existing = (await getCloudDoc(MARKETING_COLLECTIONS.senders, id).catch(() => null)) as MarketingSender | null;

  const sender: MarketingSender = {
    id,
    displayName: String(params.displayName || 'SokoPoS').trim().slice(0, 80) || 'SokoPoS',
    email: cleanEmail,
    replyTo: cleanReplyTo || undefined,
    domain,
    status: params.status === 'disabled' ? 'disabled' : 'verified',
    source: inVerifiedResend ? 'resend_api' : 'allowlist',
    isDefault: Boolean(params.isDefault ?? existing?.isDefault),
    lastCheckedAt: now,
    createdBy: existing?.createdBy || params.actor,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (sender.isDefault) {
    const all = await listMarketingSenders();
    await Promise.all(
      all
        .filter((s) => s.id !== sender.id && s.isDefault)
        .map((s) =>
          patchCloudDoc(MARKETING_COLLECTIONS.senders, s.id, { isDefault: false, updatedAt: now }, [
            'isDefault',
            'updatedAt',
          ]).catch(() => false)
        )
    );
  }

  await setCloudDoc(MARKETING_COLLECTIONS.senders, sender.id, sender);
  return sender;
}

export async function listMarketingTemplates(): Promise<MarketingTemplate[]> {
  const docs = (await listCloudDocs(MARKETING_COLLECTIONS.templates, 100).catch(() => [])) as MarketingTemplate[];
  if (docs.length > 0) {
    return docs.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }
  const defaults = buildDefaultTemplates();
  await Promise.all(
    defaults.map((tpl) => setCloudDoc(MARKETING_COLLECTIONS.templates, tpl.id, tpl).catch(() => false))
  );
  return defaults;
}

export async function upsertMarketingTemplate(params: {
  id?: string;
  name: string;
  category: MarketingTemplate['category'];
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
  actor: string;
}): Promise<MarketingTemplate> {
  const name = String(params.name || '').trim().slice(0, 120);
  const subject = String(params.subject || '').trim().slice(0, 180);
  if (!name) throw new Error('Template name is required.');
  if (!subject) throw new Error('Template subject line is required.');

  const sanitizedHtml = sanitizeMarketingHtml(params.htmlBody || '');
  const cleanText = String(params.textBody || '').trim() || htmlToPlainText(sanitizedHtml);
  const now = new Date().toISOString();
  const id =
    params.id && isValidMarketingId(params.id)
      ? params.id.trim()
      : `tpl-${crypto.randomUUID().slice(0, 12)}`;
  const existing = (await getCloudDoc(MARKETING_COLLECTIONS.templates, id).catch(() => null)) as MarketingTemplate | null;

  const tpl: MarketingTemplate = {
    id,
    name,
    category: ['onboarding', 'announcement', 'retention', 'promotion', 'general'].includes(params.category)
      ? params.category
      : 'general',
    subject,
    preheader: String(params.preheader || '').trim().slice(0, 180) || undefined,
    htmlBody: sanitizedHtml,
    textBody: cleanText.slice(0, 60_000),
    isSystemDefault: existing?.isSystemDefault ?? false,
    variables: ['firstName', 'businessName', 'planName', 'email', 'unsubscribeUrl'],
    updatedBy: params.actor,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await setCloudDoc(MARKETING_COLLECTIONS.templates, tpl.id, tpl);
  return tpl;
}

export async function listMarketingSuppressions(limit = 200): Promise<MarketingSuppression[]> {
  const docs = (await listCloudDocs(MARKETING_COLLECTIONS.suppressions, limit).catch(
    () => []
  )) as MarketingSuppression[];
  return docs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export async function addMarketingSuppression(params: {
  email: string;
  reason: MarketingSuppressionReason;
  sourceCampaignId?: string;
  note?: string;
  expiresAt?: string | null;
}): Promise<MarketingSuppression> {
  const email = String(params.email || '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new Error('Enter a valid email address.');
  const id = hashEmailKey(email);
  const doc: MarketingSuppression = {
    id,
    email,
    reason: params.reason,
    sourceCampaignId: params.sourceCampaignId ? String(params.sourceCampaignId).slice(0, 120) : undefined,
    note: params.note ? String(params.note).slice(0, 240) : undefined,
    createdAt: new Date().toISOString(),
    expiresAt: params.expiresAt ?? null,
  };
  await setCloudDoc(MARKETING_COLLECTIONS.suppressions, id, doc);
  return doc;
}

export async function removeMarketingSuppression(emailOrId: string): Promise<boolean> {
  const clean = String(emailOrId || '').trim().toLowerCase();
  const id = EMAIL_PATTERN.test(clean) ? hashEmailKey(clean) : clean;
  if (!isValidMarketingId(id)) return false;
  return deleteCloudDoc(MARKETING_COLLECTIONS.suppressions, id);
}

function isSuppressionActive(s?: MarketingSuppression | null): boolean {
  if (!s) return false;
  if (!s.expiresAt) return true;
  const expMs = Date.parse(s.expiresAt);
  if (Number.isNaN(expMs)) return true;
  return expMs > Date.now();
}

export function normalizeSegmentFilter(raw: any): MarketingSegmentFilter {
  const presetRaw = String(raw?.onboardedPreset || 'all');
  const onboardedPreset: MarketingOnboardedPreset = [
    'all',
    'last_7d',
    'last_30d',
    'last_90d',
    'custom',
  ].includes(presetRaw)
    ? (presetRaw as MarketingOnboardedPreset)
    : 'all';

  const activityRaw = String(raw?.activityFilter || 'all');
  const activityFilter: MarketingActivityFilter = [
    'all',
    'active_7d',
    'active_30d',
    'inactive_30d',
    'inactive_60d',
  ].includes(activityRaw)
    ? (activityRaw as MarketingActivityFilter)
    : 'all';

  const allowedPlans = new Set(['free', 'starter', 'business', 'premium']);
  const plans: string[] = Array.isArray(raw?.plans)
    ? Array.from(
        new Set<string>(
          raw.plans
            .map((p: any) => String(p).toLowerCase())
            .filter((p: string) => allowedPlans.has(p))
        )
      )
    : [];

  const statuses = Array.isArray(raw?.statuses)
    ? Array.from(
        new Set(
          raw.statuses
            .map((s: any) => String(s).toLowerCase())
            .filter((s: string) => s === 'active' || s === 'suspended')
        )
      ) as Array<'active' | 'suspended'>
    : [];

  const rawCooldown = Number(raw?.cooldownDays);
  const cooldownDays = Number.isFinite(rawCooldown) ? Math.max(0, Math.min(90, Math.round(rawCooldown))) : 3;

  return {
    verifiedOnly: true, // Hard-enforced non-overrideable policy
    onboardedPreset,
    onboardedFrom:
      onboardedPreset === 'custom' && typeof raw?.onboardedFrom === 'string' && raw.onboardedFrom.trim()
        ? raw.onboardedFrom.trim().slice(0, 32)
        : undefined,
    onboardedTo:
      onboardedPreset === 'custom' && typeof raw?.onboardedTo === 'string' && raw.onboardedTo.trim()
        ? raw.onboardedTo.trim().slice(0, 32)
        : undefined,
    activityFilter,
    plans,
    statuses,
    cooldownDays,
  };
}

export function normalizeScheduleConfig(raw: any): MarketingScheduleConfig {
  const modeRaw = String(raw?.mode || 'once');
  const mode: MarketingScheduleConfig['mode'] =
    modeRaw === 'now' || modeRaw === 'recurring' ? modeRaw : 'once';
  const unitRaw = String(raw?.intervalUnit || 'weeks');
  const intervalUnit: MarketingIntervalUnit =
    unitRaw === 'days' || unitRaw === 'months' ? unitRaw : 'weeks';
  const rawVal = Number(raw?.intervalValue);
  const intervalValue = Number.isFinite(rawVal) ? Math.max(1, Math.min(365, Math.round(rawVal))) : 1;
  const rawMax = Number(raw?.maxRuns);
  const maxRuns = Number.isFinite(rawMax) && rawMax > 0 ? Math.min(500, Math.round(rawMax)) : undefined;

  return {
    mode,
    sendAt: typeof raw?.sendAt === 'string' && raw.sendAt.trim() ? raw.sendAt.trim().slice(0, 64) : undefined,
    intervalUnit: mode === 'recurring' ? intervalUnit : undefined,
    intervalValue: mode === 'recurring' ? intervalValue : undefined,
    endAt:
      mode === 'recurring' && typeof raw?.endAt === 'string' && raw.endAt.trim()
        ? raw.endAt.trim().slice(0, 64)
        : undefined,
    maxRuns: mode === 'recurring' ? maxRuns : undefined,
  };
}

function computeNextOccurrence(currentIso: string, schedule: MarketingScheduleConfig): string | null {
  if (schedule.mode !== 'recurring') return null;
  const base = new Date(currentIso);
  if (Number.isNaN(base.getTime())) return null;
  const value = Math.max(1, schedule.intervalValue || 1);
  if (schedule.intervalUnit === 'days') {
    base.setUTCDate(base.getUTCDate() + value);
  } else if (schedule.intervalUnit === 'months') {
    base.setUTCMonth(base.getUTCMonth() + value);
  } else {
    base.setUTCDate(base.getUTCDate() + value * 7);
  }
  if (schedule.endAt) {
    const endMs = Date.parse(schedule.endAt);
    if (!Number.isNaN(endMs) && base.getTime() > endMs) return null;
  }
  return base.toISOString();
}

function matchesSegmentDatesAndAttrs(biz: Business, filter: MarketingSegmentFilter): boolean {
  const now = Date.now();
  const createdMs = Date.parse(String(biz.createdAt || ''));
  if (filter.onboardedPreset === 'last_7d') {
    if (Number.isNaN(createdMs) || now - createdMs > 7 * DAY_MS) return false;
  } else if (filter.onboardedPreset === 'last_30d') {
    if (Number.isNaN(createdMs) || now - createdMs > 30 * DAY_MS) return false;
  } else if (filter.onboardedPreset === 'last_90d') {
    if (Number.isNaN(createdMs) || now - createdMs > 90 * DAY_MS) return false;
  } else if (filter.onboardedPreset === 'custom') {
    if (filter.onboardedFrom) {
      const fromMs = Date.parse(filter.onboardedFrom);
      if (!Number.isNaN(fromMs) && (Number.isNaN(createdMs) || createdMs < fromMs)) return false;
    }
    if (filter.onboardedTo) {
      const toMs = Date.parse(filter.onboardedTo);
      const endOfDay = filter.onboardedTo.length <= 10 ? toMs + DAY_MS - 1 : toMs;
      if (!Number.isNaN(endOfDay) && (Number.isNaN(createdMs) || createdMs > endOfDay)) return false;
    }
  }

  const lastLoginMs = biz.lastLoginAt ? Date.parse(String(biz.lastLoginAt)) : NaN;
  if (filter.activityFilter === 'active_7d') {
    if (Number.isNaN(lastLoginMs) || now - lastLoginMs > 7 * DAY_MS) return false;
  } else if (filter.activityFilter === 'active_30d') {
    if (Number.isNaN(lastLoginMs) || now - lastLoginMs > 30 * DAY_MS) return false;
  } else if (filter.activityFilter === 'inactive_30d') {
    if (!Number.isNaN(lastLoginMs) && now - lastLoginMs <= 30 * DAY_MS) return false;
  } else if (filter.activityFilter === 'inactive_60d') {
    if (!Number.isNaN(lastLoginMs) && now - lastLoginMs <= 60 * DAY_MS) return false;
  }

  if (filter.plans.length > 0) {
    const tier = normalizePlanTier(biz.subscription?.plan || biz.plan);
    if (!filter.plans.includes(tier)) return false;
  }

  if (filter.statuses.length > 0) {
    const status = String(biz.status || 'active').toLowerCase() === 'suspended' ? 'suspended' : 'active';
    if (!filter.statuses.includes(status)) return false;
  }

  return true;
}

async function cachedLookupEmailVerified(
  email: string,
  lookupFn: EmailVerificationLookupFn
): Promise<EmailVerificationResult> {
  const key = email.trim().toLowerCase();
  const cached = verifyCache.get(key);
  if (cached && Date.now() < cached.expiresAtMs) {
    return cached.result;
  }
  const result = await lookupFn(key);
  verifyCache.set(key, {
    result,
    expiresAtMs: Date.now() + (result.status === 'unavailable' ? 60_000 : VERIFY_CACHE_TTL_MS),
  });
  return result;
}

interface ResolvedRecipient {
  email: string;
  businessId: string;
  businessName: string;
  firstName: string;
  planName: string;
  createdAt: string;
  lastLoginAt?: string;
}

function deriveFirstName(biz: Business, email: string): string {
  const owner = String((biz as any).ownerName || '').trim();
  if (owner) return owner.split(/\s+/)[0].slice(0, 40);
  const local = email.split('@')[0] || 'there';
  const cleaned = local.replace(/[._-]+/g, ' ').trim();
  return cleaned ? cleaned.split(/\s+/)[0].replace(/^./, (c) => c.toUpperCase()).slice(0, 40) : 'there';
}

export async function resolveMarketingAudience(params: {
  filter: MarketingSegmentFilter;
  lookupEmailVerified: EmailVerificationLookupFn;
  businesses?: Business[];
}): Promise<{
  eligible: ResolvedRecipient[];
  preview: MarketingAudiencePreviewResult;
}> {
  const filter = normalizeSegmentFilter(params.filter);
  const businesses =
    params.businesses || ((await listCloudDocs('businesses', 500).catch(() => [])) as Business[]);
  const suppressionsList = await listMarketingSuppressions(1000);
  const suppressionMap = new Map<string, MarketingSuppression>();
  for (const s of suppressionsList) {
    if (isSuppressionActive(s)) {
      suppressionMap.set(s.email.toLowerCase(), s);
    }
  }

  // Cooldown lookup from recent sent jobs
  const recentSentAtByEmail = new Map<string, number>();
  if (filter.cooldownDays > 0) {
    const [sentJobs, deliveredJobs] = await Promise.all([
      queryCloudDocs(MARKETING_COLLECTIONS.jobs, 'status', 'sent', 500).catch(() => []),
      queryCloudDocs(MARKETING_COLLECTIONS.jobs, 'status', 'delivered', 500).catch(() => []),
    ]);
    const recentJobs = [...sentJobs, ...deliveredJobs] as MarketingSendJob[];
    for (const job of recentJobs) {
      const ts = job.sentAt ? Date.parse(job.sentAt) : NaN;
      if (!Number.isNaN(ts) && job.email) {
        const lower = job.email.toLowerCase();
        const prev = recentSentAtByEmail.get(lower) || 0;
        if (ts > prev) recentSentAtByEmail.set(lower, ts);
      }
    }
  }

  const excluded = {
    unverified: 0,
    verificationUnavailable: 0,
    suppressed: 0,
    invalidDomain: 0,
    cooldown: 0,
    duplicate: 0,
    segmentMismatch: 0,
  };

  // Deduplicate by normalized email, keeping the most recently active/updated business
  const bestBizByEmail = new Map<string, Business>();
  for (const biz of businesses) {
    const rawEmail = biz?.ownerEmail;
    const cleanEmail = isDeliverableOwnerEmail(rawEmail);
    if (!cleanEmail) {
      excluded.invalidDomain += 1;
      continue;
    }
    const existing = bestBizByEmail.get(cleanEmail);
    if (existing) {
      excluded.duplicate += 1;
      const prevTime = Date.parse(String(existing.lastLoginAt || existing.createdAt || '')) || 0;
      const nextTime = Date.parse(String(biz.lastLoginAt || biz.createdAt || '')) || 0;
      if (nextTime > prevTime) {
        bestBizByEmail.set(cleanEmail, biz);
      }
    } else {
      bestBizByEmail.set(cleanEmail, biz);
    }
  }

  const eligible: ResolvedRecipient[] = [];
  const cooldownCutoffMs = filter.cooldownDays > 0 ? Date.now() - filter.cooldownDays * DAY_MS : 0;

  for (const [email, biz] of bestBizByEmail.entries()) {
    if (!matchesSegmentDatesAndAttrs(biz, filter)) {
      excluded.segmentMismatch += 1;
      continue;
    }
    if (suppressionMap.has(email)) {
      excluded.suppressed += 1;
      continue;
    }
    if (filter.cooldownDays > 0) {
      const lastSent = recentSentAtByEmail.get(email) || 0;
      if (lastSent > cooldownCutoffMs) {
        excluded.cooldown += 1;
        continue;
      }
    }

    // Non-overridable verified system user gate
    const verifyRes = await cachedLookupEmailVerified(email, params.lookupEmailVerified);
    if (verifyRes.status === 'unavailable') {
      excluded.verificationUnavailable += 1;
      continue;
    }
    if (verifyRes.status !== 'verified') {
      excluded.unverified += 1;
      continue;
    }

    const tierId = normalizePlanTier(biz.subscription?.plan || biz.plan);
    eligible.push({
      email,
      businessId: String(biz.id || ''),
      businessName: String(biz.name || 'Your Store').slice(0, 120),
      firstName: deriveFirstName(biz, email),
      planName: formatTierDisplayName(tierId),
      createdAt: String(biz.createdAt || ''),
      lastLoginAt: biz.lastLoginAt ? String(biz.lastLoginAt) : undefined,
    });
  }

  const batchesNeeded = Math.ceil(eligible.length / BATCH_SIZE);
  const estimatedMinutes =
    eligible.length === 0 ? 0 : Math.max(1, Math.ceil((batchesNeeded * BATCH_INTERVAL_SECONDS) / 60));

  return {
    eligible,
    preview: {
      totalBusinessesScanned: businesses.length,
      uniqueEmailsFound: bestBizByEmail.size,
      eligibleCount: eligible.length,
      excluded,
      sampleRecipients: eligible.slice(0, 10).map((r) => ({
        maskedEmail: maskEmail(r.email),
        businessName: r.businessName,
        planName: r.planName,
        createdAt: r.createdAt,
        lastLoginAt: r.lastLoginAt,
      })),
      estimatedMinutes,
      checkedAt: new Date().toISOString(),
    },
  };
}

function emptyStats(): MarketingCampaignStats {
  return {
    totalRuns: 0,
    totalQueued: 0,
    totalSent: 0,
    totalSkipped: 0,
    totalFailed: 0,
    totalDelivered: 0,
    totalBounced: 0,
    totalComplained: 0,
    totalOpened: 0,
    totalClicked: 0,
  };
}

export async function listMarketingCampaigns(): Promise<MarketingCampaign[]> {
  const docs = (await listCloudDocs(MARKETING_COLLECTIONS.campaigns, 100).catch(
    () => []
  )) as MarketingCampaign[];
  return docs.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export async function listMarketingRuns(campaignId?: string, limit = 50): Promise<MarketingCampaignRun[]> {
  const docs = (
    campaignId
      ? await queryCloudDocs(MARKETING_COLLECTIONS.runs, 'campaignId', campaignId, limit).catch(() => [])
      : await listCloudDocs(MARKETING_COLLECTIONS.runs, limit).catch(() => [])
  ) as MarketingCampaignRun[];
  return docs.sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
}

export async function listMarketingJobs(params: {
  runId?: string;
  campaignId?: string;
  status?: string;
  limit?: number;
}): Promise<MarketingSendJob[]> {
  const limit = Math.max(1, Math.min(200, Number(params.limit) || 100));
  let docs: MarketingSendJob[] = [];
  if (params.runId) {
    docs = (await queryCloudDocs(MARKETING_COLLECTIONS.jobs, 'runId', params.runId, limit).catch(() => [])) as MarketingSendJob[];
  } else if (params.campaignId) {
    docs = (await queryCloudDocs(MARKETING_COLLECTIONS.jobs, 'campaignId', params.campaignId, limit).catch(() => [])) as MarketingSendJob[];
  } else if (params.status && params.status !== 'all') {
    docs = (await queryCloudDocs(MARKETING_COLLECTIONS.jobs, 'status', params.status, limit).catch(() => [])) as MarketingSendJob[];
  } else {
    docs = (await listCloudDocs(MARKETING_COLLECTIONS.jobs, limit).catch(() => [])) as MarketingSendJob[];
  }
  if (params.status && params.status !== 'all') {
    docs = docs.filter((j) => j.status === params.status);
  }
  return docs.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export async function saveMarketingCampaign(params: {
  id?: string;
  name: string;
  senderId: string;
  templateId?: string;
  contentMode: 'rich' | 'plain';
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
  segmentFilter: any;
  schedule: any;
  status?: 'draft' | 'scheduled';
  actor: string;
}): Promise<MarketingCampaign> {
  const name = String(params.name || '').trim().slice(0, 120);
  const subject = String(params.subject || '').trim().slice(0, 180);
  if (!name) throw new Error('Campaign name is required.');
  if (!subject) throw new Error('Email subject line is required.');

  const senders = await listMarketingSenders();
  const sender = senders.find((s) => s.id === params.senderId && s.status !== 'disabled');
  if (!sender) throw new Error('Select an active, allowed sender address.');

  const sanitizedHtml = sanitizeMarketingHtml(params.htmlBody || '');
  const cleanText = String(params.textBody || '').trim() || htmlToPlainText(sanitizedHtml);
  if (!sanitizedHtml && !cleanText) {
    throw new Error('Campaign email body cannot be empty.');
  }

  const segmentFilter = normalizeSegmentFilter(params.segmentFilter);
  const schedule = normalizeScheduleConfig(params.schedule);
  const now = new Date().toISOString();
  const id =
    params.id && isValidMarketingId(params.id)
      ? params.id.trim()
      : `cmp-${crypto.randomUUID().slice(0, 12)}`;
  const existing = (await getCloudDoc(MARKETING_COLLECTIONS.campaigns, id).catch(
    () => null
  )) as MarketingCampaign | null;

  let status: MarketingCampaign['status'] = params.status === 'scheduled' ? 'scheduled' : 'draft';
  let nextRunAt: string | null = null;
  if (status === 'scheduled') {
    if (schedule.mode === 'now') {
      nextRunAt = now;
    } else if (schedule.sendAt) {
      const parsed = Date.parse(schedule.sendAt);
      if (Number.isNaN(parsed)) throw new Error('Enter a valid scheduled send date and time.');
      nextRunAt = new Date(parsed).toISOString();
    } else {
      nextRunAt = now;
    }
  }

  const campaign: MarketingCampaign = {
    id,
    name,
    status,
    senderId: sender.id,
    senderDisplayName: sender.displayName,
    senderEmail: sender.email,
    replyTo: sender.replyTo || getDefaultMarketingReplyTo(),
    templateId: params.templateId && isValidMarketingId(params.templateId) ? params.templateId : undefined,
    contentMode: params.contentMode === 'plain' ? 'plain' : 'rich',
    subject,
    preheader: String(params.preheader || '').trim().slice(0, 180) || undefined,
    htmlBody: sanitizedHtml,
    textBody: cleanText.slice(0, 60_000),
    segmentFilter,
    schedule,
    nextRunAt,
    lastRunAt: existing?.lastRunAt ?? null,
    runCount: existing?.runCount ?? 0,
    pausedReason: undefined,
    stats: existing?.stats || emptyStats(),
    createdBy: existing?.createdBy || params.actor,
    updatedBy: params.actor,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await setCloudDoc(MARKETING_COLLECTIONS.campaigns, campaign.id, campaign);
  return campaign;
}

export async function sendMarketingTestEmail(params: {
  toEmail: string;
  senderId: string;
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
  contentMode: 'rich' | 'plain';
  appBaseUrl?: string;
}): Promise<{ ok: boolean; providerMessageId?: string; fromEmail: string }> {
  const apiKey = getResendApiKey();
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is not configured on the server.');
  }
  const cleanTo = String(params.toEmail || '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(cleanTo)) {
    throw new Error('Your admin email address is invalid for test delivery.');
  }
  const senders = await listMarketingSenders();
  const sender = senders.find((s) => s.id === params.senderId && s.status !== 'disabled') || senders[0];
  if (!sender) {
    throw new Error('No active sender address is configured.');
  }

  const baseUrl = safeBaseUrl(params.appBaseUrl);
  const unsubToken = await createUnsubscribeToken(cleanTo, 'test-preview');
  const unsubUrl = `${baseUrl}/api/marketing/unsubscribe?token=${encodeURIComponent(unsubToken)}`;
  const built = buildMarketingEmailShell({
    subject: `[TEST] ${params.subject || 'Marketing Preview'}`,
    preheader: params.preheader,
    htmlBody: params.htmlBody,
    textBody: params.textBody,
    contentMode: params.contentMode,
    senderDisplayName: sender.displayName,
    replyTo: sender.replyTo || getDefaultMarketingReplyTo(),
    unsubscribeUrl: unsubUrl,
    mergeVars: {
      firstName: 'Admin',
      businessName: 'Demo Retail Store',
      planName: 'Business',
      email: cleanTo,
    },
  });

  const fromHeader = `${sender.displayName} <${sender.email}>`;
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromHeader,
      to: [cleanTo],
      reply_to: sender.replyTo || getDefaultMarketingReplyTo(),
      subject: built.subject,
      html: built.html,
      text: built.text,
      headers: {
        'List-Unsubscribe': `<${unsubUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    }),
  });
  const json: any = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(String(json?.message || `Resend returned HTTP ${resp.status}`));
  }
  return {
    ok: true,
    providerMessageId: json?.id ? String(json.id) : undefined,
    fromEmail: fromHeader,
  };
}

export async function startCampaignRun(params: {
  campaignId: string;
  triggeredBy: 'scheduler' | 'superadmin_manual';
  lookupEmailVerified: EmailVerificationLookupFn;
  businesses?: Business[];
}): Promise<MarketingCampaignRun> {
  const campaign = (await getCloudDoc(MARKETING_COLLECTIONS.campaigns, params.campaignId).catch(
    () => null
  )) as MarketingCampaign | null;
  if (!campaign) throw new Error('Campaign not found.');

  const senders = await listMarketingSenders();
  const sender = senders.find((s) => s.id === campaign.senderId && s.status !== 'disabled');
  if (!sender) {
    throw new Error('Selected sender address is disabled or missing.');
  }
  if (sender.email === 'onboarding@resend.dev' || sender.domain === 'resend.dev') {
    throw new Error('Cannot launch live campaign from onboarding@resend.dev.');
  }

  const { eligible } = await resolveMarketingAudience({
    filter: campaign.segmentFilter,
    lookupEmailVerified: params.lookupEmailVerified,
    businesses: params.businesses,
  });

  const now = new Date().toISOString();
  const runId = `run-${crypto.randomUUID().slice(0, 12)}`;
  const run: MarketingCampaignRun = {
    id: runId,
    campaignId: campaign.id,
    campaignName: campaign.name,
    status: eligible.length > 0 ? 'queued' : 'completed',
    scheduledFor: campaign.nextRunAt || now,
    startedAt: now,
    completedAt: eligible.length === 0 ? now : undefined,
    triggeredBy: params.triggeredBy,
    audienceSnapshotCount: eligible.length,
    pendingCount: eligible.length,
    sentCount: 0,
    skippedCount: 0,
    failedCount: 0,
    deliveredCount: 0,
    bouncedCount: 0,
    complainedCount: 0,
    openedCount: 0,
    clickedCount: 0,
    updatedAt: now,
  };
  await setCloudDoc(MARKETING_COLLECTIONS.runs, run.id, run);

  // Materialize deterministic send jobs so retries/restarts never double-enqueue
  for (const recipient of eligible) {
    const jobId = `${run.id}_${hashEmailKey(recipient.email).slice(0, 16)}`;
    const job: MarketingSendJob = {
      id: jobId,
      runId: run.id,
      campaignId: campaign.id,
      email: recipient.email,
      businessId: recipient.businessId,
      businessName: recipient.businessName,
      planName: recipient.planName,
      status: 'pending',
      attempts: 0,
      updatedAt: now,
    };
    await setCloudDoc(MARKETING_COLLECTIONS.jobs, job.id, job);
  }

  const nextRunCount = (campaign.runCount || 0) + 1;
  const maxReached =
    Boolean(campaign.schedule.maxRuns) && nextRunCount >= Number(campaign.schedule.maxRuns);
  const nextRecurringAt =
    campaign.schedule.mode === 'recurring' && !maxReached
      ? computeNextOccurrence(campaign.nextRunAt || now, campaign.schedule)
      : null;

  const updatedStatus: MarketingCampaign['status'] =
    eligible.length > 0
      ? 'sending'
      : nextRecurringAt
      ? 'scheduled'
      : 'completed';

  const stats: MarketingCampaignStats = {
    ...(campaign.stats || emptyStats()),
    totalRuns: nextRunCount,
    totalQueued: (campaign.stats?.totalQueued || 0) + eligible.length,
  };

  await patchCloudDoc(
    MARKETING_COLLECTIONS.campaigns,
    campaign.id,
    {
      status: updatedStatus,
      runCount: nextRunCount,
      lastRunAt: now,
      nextRunAt: nextRecurringAt,
      stats,
      updatedAt: now,
    },
    ['status', 'runCount', 'lastRunAt', 'nextRunAt', 'stats', 'updatedAt']
  );

  return run;
}

export async function processPendingMarketingBatch(appBaseUrl?: string): Promise<{
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
}> {
  const apiKey = getResendApiKey();
  if (!apiKey) return { processed: 0, sent: 0, skipped: 0, failed: 0 };

  const [queuedRuns, sendingRuns] = await Promise.all([
    queryCloudDocs(MARKETING_COLLECTIONS.runs, 'status', 'queued', 10).catch(() => []),
    queryCloudDocs(MARKETING_COLLECTIONS.runs, 'status', 'sending', 10).catch(() => []),
  ]);
  const runs = [...queuedRuns, ...sendingRuns] as MarketingCampaignRun[];
  if (runs.length === 0) return { processed: 0, sent: 0, skipped: 0, failed: 0 };

  const run = runs.sort((a, b) => String(a.startedAt || '').localeCompare(String(b.startedAt || '')))[0];
  const campaign = (await getCloudDoc(MARKETING_COLLECTIONS.campaigns, run.campaignId).catch(
    () => null
  )) as MarketingCampaign | null;

  if (!campaign || campaign.status === 'paused' || campaign.status === 'cancelled') {
    if (campaign?.status === 'paused' || campaign?.status === 'cancelled') {
      await patchCloudDoc(
        MARKETING_COLLECTIONS.runs,
        run.id,
        { status: campaign.status, updatedAt: new Date().toISOString() },
        ['status', 'updatedAt']
      );
    }
    return { processed: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const senders = await listMarketingSenders();
  const sender = senders.find((s) => s.id === campaign.senderId && s.status !== 'disabled');
  if (!sender || sender.domain === 'resend.dev') {
    await patchCloudDoc(
      MARKETING_COLLECTIONS.runs,
      run.id,
      {
        status: 'paused',
        pausedReason: 'Sender disabled or invalid domain.',
        updatedAt: new Date().toISOString(),
      },
      ['status', 'pausedReason', 'updatedAt']
    );
    await patchCloudDoc(
      MARKETING_COLLECTIONS.campaigns,
      campaign.id,
      {
        status: 'paused',
        pausedReason: 'Sender disabled or invalid domain.',
        updatedAt: new Date().toISOString(),
      },
      ['status', 'pausedReason', 'updatedAt']
    );
    return { processed: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const runJobs = (await queryCloudDocs(
    MARKETING_COLLECTIONS.jobs,
    'runId',
    run.id,
    500
  ).catch(() => [])) as MarketingSendJob[];
  const allPending = runJobs.filter((j) => j.status === 'pending').slice(0, BATCH_SIZE);

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dueJobs = allPending.filter((j) => {
    if (!j.nextAttemptAt) return true;
    const t = Date.parse(j.nextAttemptAt);
    return Number.isNaN(t) || t <= nowMs;
  });

  if (allPending.length === 0) {
    const nextStatus = campaign.nextRunAt ? 'scheduled' : 'completed';
    await patchCloudDoc(
      MARKETING_COLLECTIONS.runs,
      run.id,
      { status: 'completed', pendingCount: 0, completedAt: nowIso, updatedAt: nowIso },
      ['status', 'pendingCount', 'completedAt', 'updatedAt']
    );
    await patchCloudDoc(
      MARKETING_COLLECTIONS.campaigns,
      campaign.id,
      { status: nextStatus, updatedAt: nowIso },
      ['status', 'updatedAt']
    );
    return { processed: 0, sent: 0, skipped: 0, failed: 0 };
  }
  if (dueJobs.length === 0) {
    return { processed: 0, sent: 0, skipped: 0, failed: 0 };
  }

  // Re-check suppression right before dispatch
  const suppressions = await listMarketingSuppressions(1000);
  const suppressedSet = new Set(
    suppressions.filter((s) => isSuppressionActive(s)).map((s) => s.email.toLowerCase())
  );

  const sendableJobs: MarketingSendJob[] = [];
  let skippedCountDelta = 0;

  for (const job of dueJobs) {
    if (suppressedSet.has(job.email.toLowerCase())) {
      skippedCountDelta += 1;
      await patchCloudDoc(
        MARKETING_COLLECTIONS.jobs,
        job.id,
        { status: 'skipped', skipReason: 'suppressed_before_send', updatedAt: nowIso },
        ['status', 'skipReason', 'updatedAt']
      );
    } else {
      sendableJobs.push(job);
    }
  }

  let sentDelta = 0;
  let failedDelta = 0;

  if (sendableJobs.length > 0) {
    const baseUrl = safeBaseUrl(appBaseUrl);
    const fromHeader = `${sender.displayName} <${sender.email}>`;
    const replyTo = sender.replyTo || getDefaultMarketingReplyTo();
    const payload = await Promise.all(
      sendableJobs.map(async (job) => {
        const unsubToken = await createUnsubscribeToken(job.email, campaign.id);
        const unsubUrl = `${baseUrl}/api/marketing/unsubscribe?token=${encodeURIComponent(unsubToken)}`;
        const firstName = deriveFirstName(
          { name: job.businessName || '' } as Business,
          job.email
        );
        const built = buildMarketingEmailShell({
          subject: campaign.subject,
          preheader: campaign.preheader,
          htmlBody: campaign.htmlBody,
          textBody: campaign.textBody,
          contentMode: campaign.contentMode,
          senderDisplayName: sender.displayName,
          replyTo,
          unsubscribeUrl: unsubUrl,
          mergeVars: {
            firstName,
            businessName: job.businessName || 'Your Store',
            planName: job.planName || 'Standard',
            email: job.email,
          },
        });
        return {
          from: fromHeader,
          to: [job.email],
          reply_to: replyTo,
          subject: built.subject,
          html: built.html,
          text: built.text,
          headers: {
            'List-Unsubscribe': `<${unsubUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            'X-Entity-Ref-ID': job.id,
          },
          tags: [
            { name: 'campaign_id', value: campaign.id },
            { name: 'run_id', value: run.id },
          ],
        };
      })
    );

    const idempotencyKey = `mkt_${run.id}_${sendableJobs[0].id}_${sendableJobs.length}`;
    try {
      const resp = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey.slice(0, 120),
        },
        body: JSON.stringify(payload),
      });
      const json: any = await resp.json().catch(() => ({}));

      if (resp.ok) {
        const returnedItems: any[] = Array.isArray(json?.data) ? json.data : [];
        for (let i = 0; i < sendableJobs.length; i += 1) {
          const job = sendableJobs[i];
          const providerMessageId = returnedItems[i]?.id ? String(returnedItems[i].id) : undefined;
          sentDelta += 1;
          await patchCloudDoc(
            MARKETING_COLLECTIONS.jobs,
            job.id,
            {
              status: 'sent',
              providerMessageId: providerMessageId || '',
              attempts: (job.attempts || 0) + 1,
              sentAt: nowIso,
              updatedAt: nowIso,
            },
            ['status', 'providerMessageId', 'attempts', 'sentAt', 'updatedAt']
          );
        }
      } else {
        const retryAfterSec = Number(resp.headers.get('retry-after')) || 0;
        const isTransient = resp.status === 429 || resp.status >= 500;
        const errMsg = String(json?.message || `Resend batch HTTP ${resp.status}`).slice(0, 220);

        for (const job of sendableJobs) {
          const attempts = (job.attempts || 0) + 1;
          if (isTransient && attempts < MAX_RETRY_ATTEMPTS) {
            const delayMs = Math.max(retryAfterSec * 1000, attempts * 60_000);
            await patchCloudDoc(
              MARKETING_COLLECTIONS.jobs,
              job.id,
              {
                attempts,
                nextAttemptAt: new Date(Date.now() + delayMs).toISOString(),
                lastError: errMsg,
                updatedAt: nowIso,
              },
              ['attempts', 'nextAttemptAt', 'lastError', 'updatedAt']
            );
          } else {
            failedDelta += 1;
            await patchCloudDoc(
              MARKETING_COLLECTIONS.jobs,
              job.id,
              { status: 'failed', attempts, lastError: errMsg, updatedAt: nowIso },
              ['status', 'attempts', 'lastError', 'updatedAt']
            );
          }
        }
      }
    } catch (err: any) {
      const errMsg = String(err?.message || 'Network error calling Resend batch API').slice(0, 220);
      for (const job of sendableJobs) {
        const attempts = (job.attempts || 0) + 1;
        if (attempts < MAX_RETRY_ATTEMPTS) {
          await patchCloudDoc(
            MARKETING_COLLECTIONS.jobs,
            job.id,
            {
              attempts,
              nextAttemptAt: new Date(Date.now() + attempts * 60_000).toISOString(),
              lastError: errMsg,
              updatedAt: nowIso,
            },
            ['attempts', 'nextAttemptAt', 'lastError', 'updatedAt']
          );
        } else {
          failedDelta += 1;
          await patchCloudDoc(
            MARKETING_COLLECTIONS.jobs,
            job.id,
            { status: 'failed', attempts, lastError: errMsg, updatedAt: nowIso },
            ['status', 'attempts', 'lastError', 'updatedAt']
          );
        }
      }
    }
  }

  const nextSent = (run.sentCount || 0) + sentDelta;
  const nextSkipped = (run.skippedCount || 0) + skippedCountDelta;
  const nextFailed = (run.failedCount || 0) + failedDelta;
  const nextPending = Math.max(0, (run.pendingCount || 0) - sentDelta - skippedCountDelta - failedDelta);
  const runDone = nextPending === 0;

  await patchCloudDoc(
    MARKETING_COLLECTIONS.runs,
    run.id,
    {
      status: runDone ? 'completed' : 'sending',
      sentCount: nextSent,
      skippedCount: nextSkipped,
      failedCount: nextFailed,
      pendingCount: nextPending,
      completedAt: runDone ? nowIso : '',
      updatedAt: nowIso,
    },
    ['status', 'sentCount', 'skippedCount', 'failedCount', 'pendingCount', 'completedAt', 'updatedAt']
  );

  const nextStats: MarketingCampaignStats = {
    ...(campaign.stats || emptyStats()),
    totalSent: (campaign.stats?.totalSent || 0) + sentDelta,
    totalSkipped: (campaign.stats?.totalSkipped || 0) + skippedCountDelta,
    totalFailed: (campaign.stats?.totalFailed || 0) + failedDelta,
  };
  await patchCloudDoc(
    MARKETING_COLLECTIONS.campaigns,
    campaign.id,
    {
      status: runDone ? (campaign.nextRunAt ? 'scheduled' : 'completed') : 'sending',
      stats: nextStats,
      updatedAt: nowIso,
    },
    ['status', 'stats', 'updatedAt']
  );

  return {
    processed: sentDelta + skippedCountDelta + failedDelta,
    sent: sentDelta,
    skipped: skippedCountDelta,
    failed: failedDelta,
  };
}

/**
 * Verifies a Resend / Svix webhook signature over the raw request body.
 */
export function verifyResendSvixSignature(params: {
  rawBody: string;
  svixId?: string;
  svixTimestamp?: string;
  svixSignature?: string;
}): boolean {
  const secretRaw = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
  if (!secretRaw || !params.svixId || !params.svixTimestamp || !params.svixSignature) {
    return false;
  }
  const ts = Number(params.svixTimestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > 300) return false; // 5-minute replay window

  const secretKeyBase64 = secretRaw.startsWith('whsec_') ? secretRaw.slice(6) : secretRaw;
  let secretBytes: Buffer;
  try {
    secretBytes = Buffer.from(secretKeyBase64, 'base64');
  } catch {
    return false;
  }
  if (secretBytes.length === 0) return false;

  const signedContent = `${params.svixId}.${params.svixTimestamp}.${params.rawBody}`;
  const computedB64 = crypto
    .createHmac('sha256', secretBytes)
    .update(signedContent)
    .digest('base64');

  const candidates = params.svixSignature.split(/\s+/).filter(Boolean);
  for (const part of candidates) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(computedB64, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

export async function handleResendWebhookEvent(params: {
  svixId: string;
  payload: any;
}): Promise<{ ok: boolean; duplicate?: boolean; eventType?: string }> {
  const eventId = String(params.svixId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (!eventId) return { ok: false };
  const existingEvt = await getCloudDoc(MARKETING_COLLECTIONS.webhookEvents, eventId).catch(() => null);
  if (existingEvt) {
    return { ok: true, duplicate: true };
  }

  const eventType = String(params.payload?.type || '').trim();
  const data = params.payload?.data || {};
  const emailId = String(data?.email_id || '').trim();
  const toList: string[] = Array.isArray(data?.to)
    ? data.to.map((e: any) => String(e || '').trim().toLowerCase())
    : [];
  const recipientEmail = toList[0] || '';
  const nowIso = new Date().toISOString();

  await setCloudDoc(MARKETING_COLLECTIONS.webhookEvents, eventId, {
    id: eventId,
    eventType,
    emailId,
    receivedAt: nowIso,
  }).catch(() => false);

  if (!emailId) return { ok: true, eventType };

  const matchedJobs = (await queryCloudDocs(
    MARKETING_COLLECTIONS.jobs,
    'providerMessageId',
    emailId,
    2
  ).catch(() => [])) as MarketingSendJob[];

  const job = matchedJobs[0];
  if (!job) {
    // Still suppress hard bounces / complaints even if sent outside a campaign job
    if (recipientEmail && (eventType === 'email.complained' || (eventType === 'email.bounced' && data?.bounce?.type !== 'Transient'))) {
      await addMarketingSuppression({
        email: recipientEmail,
        reason: eventType === 'email.complained' ? 'complaint' : 'hard_bounce',
        note: `Auto-suppressed from Resend webhook (${eventType})`,
      }).catch(() => false);
    }
    return { ok: true, eventType };
  }

  const run = (await getCloudDoc(MARKETING_COLLECTIONS.runs, job.runId).catch(
    () => null
  )) as MarketingCampaignRun | null;
  const campaign = (await getCloudDoc(MARKETING_COLLECTIONS.campaigns, job.campaignId).catch(
    () => null
  )) as MarketingCampaign | null;

  let runPatch: Record<string, any> | null = null;
  let campaignStatsDelta: Partial<MarketingCampaignStats> = {};

  if (eventType === 'email.delivered' && job.status === 'sent') {
    await patchCloudDoc(MARKETING_COLLECTIONS.jobs, job.id, { status: 'delivered', updatedAt: nowIso }, [
      'status',
      'updatedAt',
    ]);
    if (run) runPatch = { deliveredCount: (run.deliveredCount || 0) + 1, updatedAt: nowIso };
    campaignStatsDelta.totalDelivered = 1;
  } else if (eventType === 'email.bounced') {
    const isSoft = String(data?.bounce?.type || '').toLowerCase() === 'transient';
    await patchCloudDoc(MARKETING_COLLECTIONS.jobs, job.id, { status: 'bounced', updatedAt: nowIso }, [
      'status',
      'updatedAt',
    ]);
    if (run) runPatch = { bouncedCount: (run.bouncedCount || 0) + 1, updatedAt: nowIso };
    campaignStatsDelta.totalBounced = 1;

    if (isSoft) {
      const sbId = hashEmailKey(job.email);
      const sbDoc = (await getCloudDoc(MARKETING_COLLECTIONS.softBounces, sbId).catch(() => null)) as any;
      const count = (Number(sbDoc?.count) || 0) + 1;
      await setCloudDoc(MARKETING_COLLECTIONS.softBounces, sbId, {
        id: sbId,
        email: job.email,
        count,
        updatedAt: nowIso,
      }).catch(() => false);
      if (count >= 3) {
        await addMarketingSuppression({
          email: job.email,
          reason: 'soft_bounce_limit',
          sourceCampaignId: job.campaignId,
          note: `Auto-suppressed after ${count} soft bounces`,
          expiresAt: new Date(Date.now() + 30 * DAY_MS).toISOString(),
        }).catch(() => false);
      }
    } else {
      await addMarketingSuppression({
        email: job.email,
        reason: 'hard_bounce',
        sourceCampaignId: job.campaignId,
        note: 'Auto-suppressed after hard bounce webhook event',
      }).catch(() => false);
    }
  } else if (eventType === 'email.complained') {
    await patchCloudDoc(MARKETING_COLLECTIONS.jobs, job.id, { status: 'complained', updatedAt: nowIso }, [
      'status',
      'updatedAt',
    ]);
    if (run) runPatch = { complainedCount: (run.complainedCount || 0) + 1, updatedAt: nowIso };
    campaignStatsDelta.totalComplained = 1;
    await addMarketingSuppression({
      email: job.email,
      reason: 'complaint',
      sourceCampaignId: job.campaignId,
      note: 'Auto-suppressed after spam complaint webhook event',
    }).catch(() => false);
  } else if (eventType === 'email.opened' && !job.openedAt) {
    await patchCloudDoc(MARKETING_COLLECTIONS.jobs, job.id, { openedAt: nowIso, updatedAt: nowIso }, [
      'openedAt',
      'updatedAt',
    ]);
    if (run) runPatch = { openedCount: (run.openedCount || 0) + 1, updatedAt: nowIso };
    campaignStatsDelta.totalOpened = 1;
  } else if (eventType === 'email.clicked' && !job.clickedAt) {
    await patchCloudDoc(MARKETING_COLLECTIONS.jobs, job.id, { clickedAt: nowIso, updatedAt: nowIso }, [
      'clickedAt',
      'updatedAt',
    ]);
    if (run) runPatch = { clickedCount: (run.clickedCount || 0) + 1, updatedAt: nowIso };
    campaignStatsDelta.totalClicked = 1;
  }

  if (run && runPatch) {
    await patchCloudDoc(MARKETING_COLLECTIONS.runs, run.id, runPatch, Object.keys(runPatch));

    // Deliverability circuit breaker: auto-pause active runs on bounce/complaint spikes
    const sentBasis = Math.max(run.sentCount || 0, 1);
    const totalBounced = Number(runPatch.bouncedCount ?? run.bouncedCount ?? 0);
    const totalComplained = Number(runPatch.complainedCount ?? run.complainedCount ?? 0);
    const bouncePct = (totalBounced / sentBasis) * 100;
    const complaintPct = (totalComplained / sentBasis) * 100;

    let pauseReason = '';
    if (sentBasis >= 10 && bouncePct >= MAX_BOUNCE_RATE_PCT) {
      pauseReason = `Auto-paused: bounce rate reached ${bouncePct.toFixed(1)}% (threshold ${MAX_BOUNCE_RATE_PCT}%).`;
    } else if (sentBasis >= 20 && complaintPct >= MAX_COMPLAINT_RATE_PCT) {
      pauseReason = `Auto-paused: complaint rate reached ${complaintPct.toFixed(2)}% (threshold ${MAX_COMPLAINT_RATE_PCT}%).`;
    }

    if (pauseReason && (run.status === 'sending' || run.status === 'queued')) {
      await patchCloudDoc(
        MARKETING_COLLECTIONS.runs,
        run.id,
        { status: 'paused', pausedReason: pauseReason, updatedAt: nowIso },
        ['status', 'pausedReason', 'updatedAt']
      );
      if (campaign) {
        await patchCloudDoc(
          MARKETING_COLLECTIONS.campaigns,
          campaign.id,
          { status: 'paused', pausedReason: pauseReason, updatedAt: nowIso },
          ['status', 'pausedReason', 'updatedAt']
        );
      }
    }
  }

  if (campaign && Object.keys(campaignStatsDelta).length > 0) {
    const nextStats: MarketingCampaignStats = {
      ...(campaign.stats || emptyStats()),
      totalDelivered: (campaign.stats?.totalDelivered || 0) + (campaignStatsDelta.totalDelivered || 0),
      totalBounced: (campaign.stats?.totalBounced || 0) + (campaignStatsDelta.totalBounced || 0),
      totalComplained: (campaign.stats?.totalComplained || 0) + (campaignStatsDelta.totalComplained || 0),
      totalOpened: (campaign.stats?.totalOpened || 0) + (campaignStatsDelta.totalOpened || 0),
      totalClicked: (campaign.stats?.totalClicked || 0) + (campaignStatsDelta.totalClicked || 0),
    };
    await patchCloudDoc(
      MARKETING_COLLECTIONS.campaigns,
      campaign.id,
      { stats: nextStats, updatedAt: nowIso },
      ['stats', 'updatedAt']
    );
  }

  return { ok: true, eventType };
}

export async function buildMarketingBootstrapStatus(
  forceDomainProbe = false
): Promise<MarketingBootstrapStatus> {
  const [probe, senders, templates, campaigns, recentRuns, suppressions] = await Promise.all([
    probeResendDomainAccess(forceDomainProbe),
    listMarketingSenders(),
    listMarketingTemplates(),
    listMarketingCampaigns(),
    listMarketingRuns(undefined, 40),
    listMarketingSuppressions(200),
  ]);

  return {
    resendConfigured: isMarketingResendConfigured(),
    keyMode: probe.keyMode,
    allowedDomains: getAllowedMarketingDomains(),
    resendVerifiedDomains: probe.verifiedDomains,
    webhookConfigured: isWebhookSecretConfigured(),
    webhookPath: '/api/webhooks/resend',
    batchSize: BATCH_SIZE,
    batchIntervalSeconds: BATCH_INTERVAL_SECONDS,
    maxBounceRatePct: MAX_BOUNCE_RATE_PCT,
    maxComplaintRatePct: MAX_COMPLAINT_RATE_PCT,
    defaultReplyTo: getDefaultMarketingReplyTo(),
    senderCount: senders.filter((s) => s.status !== 'disabled').length,
    suppressionCount: suppressions.filter((s) => isSuppressionActive(s)).length,
    senders,
    templates,
    campaigns,
    recentRuns,
    suppressions,
  };
}

export async function setMarketingCampaignAction(
  campaignId: string,
  action: 'pause' | 'resume' | 'cancel' | 'launch_now',
  actor: string,
  lookupEmailVerified: EmailVerificationLookupFn,
  appBaseUrl?: string
): Promise<MarketingCampaign> {
  const campaign = (await getCloudDoc(MARKETING_COLLECTIONS.campaigns, campaignId).catch(
    () => null
  )) as MarketingCampaign | null;
  if (!campaign) throw new Error('Campaign not found.');
  const nowIso = new Date().toISOString();

  if (action === 'launch_now') {
    await startCampaignRun({
      campaignId: campaign.id,
      triggeredBy: 'superadmin_manual',
      lookupEmailVerified,
    });
    await processPendingMarketingBatch(appBaseUrl).catch(() => undefined);
    const refreshed = (await getCloudDoc(MARKETING_COLLECTIONS.campaigns, campaign.id)) as MarketingCampaign;
    return refreshed;
  }

  if (action === 'pause') {
    await patchCloudDoc(
      MARKETING_COLLECTIONS.campaigns,
      campaign.id,
      { status: 'paused', pausedReason: `Paused by ${actor}`, updatedBy: actor, updatedAt: nowIso },
      ['status', 'pausedReason', 'updatedBy', 'updatedAt']
    );
    const runs = await listMarketingRuns(campaign.id, 10);
    await Promise.all(
      runs
        .filter((r) => r.status === 'queued' || r.status === 'sending')
        .map((r) =>
          patchCloudDoc(
            MARKETING_COLLECTIONS.runs,
            r.id,
            { status: 'paused', pausedReason: `Paused by ${actor}`, updatedAt: nowIso },
            ['status', 'pausedReason', 'updatedAt']
          ).catch(() => false)
        )
    );
  } else if (action === 'resume') {
    const runs = await listMarketingRuns(campaign.id, 10);
    const pausedRun = runs.find((r) => r.status === 'paused' && r.pendingCount > 0);
    const nextStatus: MarketingCampaign['status'] = pausedRun
      ? 'sending'
      : campaign.nextRunAt
      ? 'scheduled'
      : 'draft';
    if (pausedRun) {
      await patchCloudDoc(
        MARKETING_COLLECTIONS.runs,
        pausedRun.id,
        { status: 'sending', pausedReason: '', updatedAt: nowIso },
        ['status', 'pausedReason', 'updatedAt']
      );
    }
    await patchCloudDoc(
      MARKETING_COLLECTIONS.campaigns,
      campaign.id,
      { status: nextStatus, pausedReason: '', updatedBy: actor, updatedAt: nowIso },
      ['status', 'pausedReason', 'updatedBy', 'updatedAt']
    );
  } else if (action === 'cancel') {
    await patchCloudDoc(
      MARKETING_COLLECTIONS.campaigns,
      campaign.id,
      { status: 'cancelled', nextRunAt: null, updatedBy: actor, updatedAt: nowIso },
      ['status', 'nextRunAt', 'updatedBy', 'updatedAt']
    );
    const runs = await listMarketingRuns(campaign.id, 10);
    await Promise.all(
      runs
        .filter((r) => r.status === 'queued' || r.status === 'sending' || r.status === 'paused')
        .map((r) =>
          patchCloudDoc(
            MARKETING_COLLECTIONS.runs,
            r.id,
            { status: 'cancelled', completedAt: nowIso, updatedAt: nowIso },
            ['status', 'completedAt', 'updatedAt']
          ).catch(() => false)
        )
    );
  }

  return (await getCloudDoc(MARKETING_COLLECTIONS.campaigns, campaign.id)) as MarketingCampaign;
}

export class MarketingEmailScheduler {
  private readonly holderId = `mkt-email-${crypto.randomUUID()}`;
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
    }, SCHEDULER_TICK_MS);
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
      if (!isMarketingResendConfigured()) return;

      const lease = await tryAcquireOrRenewCloudLease({
        leaseId: 'marketing_email_dispatcher',
        holderId: this.holderId,
        ttlMs: 90_000,
      });
      if (!lease.acquired) return;

      const appBaseUrl =
        process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
          ? process.env.APP_URL
          : undefined;

      // 1. Trigger any due scheduled campaigns (one-time or recurring)
      const dueCampaigns = (await queryCloudDocs(
        MARKETING_COLLECTIONS.campaigns,
        'status',
        'scheduled',
        25
      ).catch(() => [])) as MarketingCampaign[];

      const nowMs = Date.now();
      for (const cmp of dueCampaigns) {
        if (!cmp.nextRunAt) continue;
        const runMs = Date.parse(cmp.nextRunAt);
        if (!Number.isNaN(runMs) && runMs <= nowMs) {
          await startCampaignRun({
            campaignId: cmp.id,
            triggeredBy: 'scheduler',
            lookupEmailVerified: this.lookupEmailVerified,
          }).catch((err) => {
            console.warn(`[MarketingScheduler] Failed starting run for ${cmp.id}:`, err?.message || err);
          });
        }
      }

      // 2. Drain at most one conservative batch per tick to keep shared Resend rate limit free for OTPs
      await processPendingMarketingBatch(appBaseUrl);
    } catch (err: any) {
      console.warn('[MarketingScheduler] Tick notice:', err?.message || err);
    } finally {
      this.isTicking = false;
    }
  }
}
