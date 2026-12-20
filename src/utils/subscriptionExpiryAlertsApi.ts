import { auth } from '../lib/firebase';
import { resolveApiUrl } from '../lib/apiConfig';

export type ExpiryAlertMilestone = 'elapsed_50' | 'elapsed_75' | 'hours_24';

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

export interface SentMilestoneMarker {
  expiresAtIso: string;
  milestone: ExpiryAlertMilestone;
  sentAt: string;
}

export interface PublicSubscriptionExpiryAlertConfig {
  resendConfigured: boolean;
  fromEmail: string;
  globalEnabled: boolean;
  tenantToggles: Record<string, TenantAlertToggleRecord>;
  recentLogs: SubscriptionExpiryEmailLogEntry[];
  lastRunAt: string | null;
  sentMilestonesByBusiness: Record<string, SentMilestoneMarker[]>;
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

async function getFreshSuperAdminToken(): Promise<string> {
  if (typeof (auth as any).authStateReady === 'function') {
    await (auth as any).authStateReady().catch(() => undefined);
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with your verified Super Admin account to manage expiry emails.');
  }
  return user.getIdToken(true);
}

export async function fetchSubscriptionExpiryAlertConfig(): Promise<PublicSubscriptionExpiryAlertConfig> {
  const token = await getFreshSuperAdminToken();
  const resp = await fetch(resolveApiUrl('/api/superadmin/subscription-alerts/config'), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || `Failed to load automated expiry email settings (${resp.status}).`);
  }
  return json as PublicSubscriptionExpiryAlertConfig;
}

export async function updateSubscriptionExpiryAlertConfig(payload: {
  globalEnabled?: boolean;
  businessId?: string;
  enabled?: boolean;
}): Promise<PublicSubscriptionExpiryAlertConfig> {
  const token = await getFreshSuperAdminToken();
  const resp = await fetch(resolveApiUrl('/api/superadmin/subscription-alerts/config'), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || `Failed to update expiry email toggle (${resp.status}).`);
  }
  return json as PublicSubscriptionExpiryAlertConfig;
}

export async function runSubscriptionExpiryAlertsSweep(payload: {
  dryRun?: boolean;
  businessId?: string;
}): Promise<SubscriptionAlertSweepSummary> {
  const token = await getFreshSuperAdminToken();
  const resp = await fetch(resolveApiUrl('/api/superadmin/subscription-alerts/run'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || `Failed to run expiry email check (${resp.status}).`);
  }
  return json as SubscriptionAlertSweepSummary;
}

export function formatAlertSkipReason(reason?: string): string {
  switch (reason) {
    case 'global_paused':
      return 'Master switch OFF';
    case 'tenant_disabled':
      return 'Disabled for tenant';
    case 'already_sent':
      return 'Already sent for this term';
    case 'email_unverified':
      return 'Owner email not verified';
    case 'account_not_found':
      return 'No verified Auth account';
    case 'verification_unavailable':
      return 'Verification check unavailable';
    case 'invalid_email':
      return 'Invalid or placeholder email';
    case 'free_plan':
      return 'Free plan';
    case 'platform_exempt':
      return 'Platform exempt';
    case 'tenant_suspended':
      return 'Tenant suspended';
    case 'no_expiry_date':
      return 'No expiry date set';
    case 'already_expired':
      return 'Already expired';
    case 'lifetime_plan':
      return 'Lifetime plan';
    case 'below_threshold':
      return 'Under 50% elapsed';
    case 'resend_not_configured':
      return 'RESEND_API_KEY missing';
    case 'delivered':
      return 'Sent via Resend';
    case 'eligible_verified':
      return 'Ready to send';
    default:
      return reason || 'Skipped';
  }
}
