import { Business, DEFAULT_PRICING_TIERS, PricingTier } from '../types';
import { CanonicalTierId, normalizePlanTier, formatTierDisplayName } from './subscriptionEntitlements';
import { normalizeKenyanPhoneForWhatsApp } from './debtReminderPlanner';
import { safeExternalHttpUrl } from './urlSafety';

const DAY_MS = 24 * 60 * 60 * 1000;

export type SubscriptionHealthState =
  | 'expired'
  | 'expiring'
  | 'grace_trial'
  | 'healthy'
  | 'unscheduled'
  | 'free'
  | 'exempt';

export type SubscriptionUrgencyFilter =
  | 'all'
  | 'expiring'
  | 'expired'
  | 'grace_trial'
  | 'healthy'
  | 'free';

export type SubscriptionSortKey = 'urgency' | 'name' | 'newest' | 'fee_desc';

export interface SubscriptionHealth {
  businessId: string;
  tierId: CanonicalTierId;
  tierLabel: string;
  state: SubscriptionHealthState;
  statusLabel: string;
  /** Short countdown phrase such as "3 days left", "Expires today", "5d overdue", or null. */
  countdownLabel: string | null;
  /** Formatted expiry date such as "23 Dec 2026", or null. */
  expiresAtLabel: string | null;
  /** Raw ISO expiry string if valid. */
  expiresAtIso: string | null;
  /** Signed days until expiry (negative when past due), or null when no expiry exists. */
  daysRemaining: number | null;
  /** Elapsed percentage of the current billing term (0–100), or null when indeterminate. */
  progressPct: number | null;
  /** True when elapsed progress was estimated from billingCycle because activatedAt was absent. */
  isEstimatedWindow: boolean;
  /** Billing cadence label such as "Monthly", "Annual", "Lifetime", or null. */
  billingCycleLabel: string | null;
  rawBillingCycle: string | null;
  /** KES fee used for MRR & renewal messaging. */
  monthlyFeeKes: number;
  /** Exact amount recorded on the last payment, or estimated cycle fee. */
  lastAmountKes: number | null;
  /** Friendly payment provider label such as "Daraja M-Pesa" or "IntaSend". */
  providerLabel: string | null;
  /** M-Pesa receipt code when available. */
  receiptCode: string | null;
  /** Payment reference string (fallback when no M-Pesa receipt is present). */
  paymentReference: string | null;
  /** Flag indicating a test/simulated subscription activation. */
  isSimulated: boolean;
  /** True when the tenant is a privileged platform/demo account exempt from expiry. */
  isExempt: boolean;
  /** Lower rank sorts first in urgency mode. */
  urgencyRank: number;
  /** Reminder copy ready for WhatsApp or clipboard. */
  reminderText: string;
  /** Validated https://wa.me/... link when a usable phone number is on file. */
  whatsappUrl: string | null;
  /** True when a valid phone number enables direct WhatsApp launch. */
  hasWhatsAppPhone: boolean;
}

export interface SubscriptionHealthSummary {
  total: number;
  healthyCount: number;
  expiringCount: number;
  expiredCount: number;
  graceTrialCount: number;
  freeCount: number;
  unscheduledCount: number;
  exemptCount: number;
  /** Paid tenants that are either expiring (<=7d), in grace/trial, or already expired. */
  attentionCount: number;
  /** Monthly recurring KES value currently expiring within 7 days, in grace/trial, or expired. */
  atRiskMrrKes: number;
}

function parseValidMs(value?: string | null): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function formatShortDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function getMonthlyFeeForTier(
  tierId: CanonicalTierId,
  pricingTiers: PricingTier[] = DEFAULT_PRICING_TIERS
): number {
  if (tierId === 'free') return 0;
  const found =
    pricingTiers.find((t) => t.id === tierId) ||
    DEFAULT_PRICING_TIERS.find((t) => t.id === tierId);
  if (found && typeof found.monthlyPrice === 'number') {
    return found.monthlyPrice;
  }
  return tierId === 'premium' ? 2999 : tierId === 'business' ? 1999 : 999;
}

function getCycleFee(
  tierId: CanonicalTierId,
  rawCycle: string | null,
  pricingTiers: PricingTier[]
): number {
  const monthly = getMonthlyFeeForTier(tierId, pricingTiers);
  if (monthly <= 0) return 0;
  if (rawCycle === 'annual') {
    const found =
      pricingTiers.find((t) => t.id === tierId) ||
      DEFAULT_PRICING_TIERS.find((t) => t.id === tierId);
    if (found && typeof found.annualPrice === 'number' && found.annualPrice > 0) {
      return found.annualPrice;
    }
    return monthly * 10;
  }
  return monthly;
}

function formatBillingCycleLabel(rawCycle: string | null): string | null {
  if (!rawCycle) return null;
  const clean = rawCycle.trim().toLowerCase();
  if (clean === 'annual' || clean === 'yearly') return 'Annual';
  if (clean === 'monthly') return 'Monthly';
  if (clean === 'lifetime') return 'Lifetime';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function formatProviderLabel(
  rawProvider?: string | null,
  isSimulated?: boolean,
  hasReceipt?: boolean
): string | null {
  const clean = String(rawProvider || '').trim().toLowerCase();
  if (clean === 'daraja' || clean === 'mpesa' || clean === 'safaricom') return 'Daraja M-Pesa';
  if (clean === 'intasend') return 'IntaSend';
  if (clean === 'paystack') return 'Paystack';
  if (clean === 'manual' || clean === 'override' || clean === 'admin') return 'Manual Override';
  if (clean) return clean.charAt(0).toUpperCase() + clean.slice(1);
  if (isSimulated) return 'Test Checkout';
  if (hasReceipt) return 'M-Pesa';
  return null;
}

export function formatSubscriptionRenewalReminder(options: {
  biz: Business;
  tierLabel: string;
  state: SubscriptionHealthState;
  daysRemaining: number | null;
  expiresAtLabel: string | null;
  billingCycleLabel: string | null;
  renewalAmountKes: number;
}): string {
  const {
    biz,
    tierLabel,
    state,
    daysRemaining,
    expiresAtLabel,
    billingCycleLabel,
    renewalAmountKes,
  } = options;
  const greetingName = (biz.ownerName || '').trim() || `${biz.name} Team`;
  const cycleText = billingCycleLabel ? ` (${billingCycleLabel})` : '';
  const amountText =
    renewalAmountKes > 0
      ? `KES ${renewalAmountKes.toLocaleString()}${billingCycleLabel === 'Annual' ? '/year' : '/month'}`
      : '';

  const lines: string[] = [`Hello ${greetingName},`, ''];

  if (state === 'expired') {
    const expiredNote = expiresAtLabel
      ? `expired on ${expiresAtLabel}`
      : daysRemaining !== null && daysRemaining < 0
      ? `expired ${Math.abs(daysRemaining)} day${Math.abs(daysRemaining) === 1 ? '' : 's'} ago`
      : 'has expired';
    lines.push(
      `Your SokoPoS ${tierLabel}${cycleText} subscription for ${biz.name} (${biz.code}) ${expiredNote}.`
    );
    lines.push(
      'Renewing keeps all paid features, branch limits, and staff access active without interruption.'
    );
  } else if (state === 'grace_trial') {
    const endNote = expiresAtLabel ? ` on ${expiresAtLabel}` : ' soon';
    lines.push(
      `Friendly reminder from SokoPoS: your ${biz.name} (${biz.code}) ${tierLabel} access window ends${endNote}.`
    );
  } else if (state === 'expiring') {
    const whenText =
      daysRemaining === 0
        ? 'today'
        : daysRemaining === 1
        ? `tomorrow (${expiresAtLabel})`
        : `in ${daysRemaining} days (${expiresAtLabel})`;
    lines.push(
      `Friendly reminder from SokoPoS: your ${tierLabel}${cycleText} subscription for ${biz.name} (${biz.code}) renews ${whenText}.`
    );
  } else if (state === 'healthy' && expiresAtLabel) {
    lines.push(
      `Quick update from SokoPoS: your ${tierLabel}${cycleText} subscription for ${biz.name} (${biz.code}) is active through ${expiresAtLabel}.`
    );
  } else if (state === 'free') {
    lines.push(
      `Hello from SokoPoS! ${biz.name} (${biz.code}) is currently on the Free Advisory plan. Upgrade anytime inside Settings to unlock unlimited SKUs, multi-branch tools, and advanced reports.`
    );
  } else {
    lines.push(
      `Friendly check-in from SokoPoS regarding your ${tierLabel} subscription for ${biz.name} (${biz.code}).`
    );
  }

  if (amountText && state !== 'free') {
    lines.push('', `Renewal amount: ${amountText}.`);
  }

  if (state !== 'free') {
    lines.push(
      '',
      `To renew via M-Pesa, sign in to SokoPoS → Settings → Subscription (Reference code: ${biz.code}).`
    );
  }

  lines.push('', 'If you have already renewed, please disregard this message. Thank you for choosing SokoPoS!');
  return lines.join('\n');
}

export function buildWhatsAppRenewalUrl(
  phone: string | undefined,
  message: string
): string | null {
  const digits = normalizeKenyanPhoneForWhatsApp(phone);
  if (!digits) return null;
  return safeExternalHttpUrl(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`);
}

export function computeSubscriptionHealth(
  biz: Business,
  pricingTiers: PricingTier[] = DEFAULT_PRICING_TIERS,
  nowMs = Date.now()
): SubscriptionHealth {
  const sub = biz.subscription;
  const tierId = normalizePlanTier(biz.plan, sub?.planId);
  const tierLabel = formatTierDisplayName(tierId);
  const isExempt = biz.id === 'biz-demo' || biz.id === 'biz-upfront';

  const rawCycle =
    typeof sub?.billingCycle === 'string' && sub.billingCycle.trim()
      ? sub.billingCycle.trim().toLowerCase()
      : null;
  const billingCycleLabel = formatBillingCycleLabel(rawCycle);

  const monthlyFeeKes = getMonthlyFeeForTier(tierId, pricingTiers);
  const recordedAmount =
    typeof sub?.amountKes === 'number' && Number.isFinite(sub.amountKes) && sub.amountKes > 0
      ? sub.amountKes
      : null;
  const lastAmountKes =
    recordedAmount !== null
      ? recordedAmount
      : tierId !== 'free'
      ? getCycleFee(tierId, rawCycle, pricingTiers)
      : null;

  const receiptCodeRaw = String(sub?.mpesaReceiptNumber || sub?.lastMpesaReceipt || '').trim();
  const receiptCode = receiptCodeRaw || null;
  const paymentReferenceRaw = String(sub?.lastPaymentReference || '').trim();
  const paymentReference = paymentReferenceRaw || null;
  const isSimulated = Boolean(sub?.isSimulatedPayment);
  const providerLabel = formatProviderLabel(sub?.paymentProvider, isSimulated, Boolean(receiptCode));

  const activatedMs = parseValidMs(sub?.activatedAt);
  const expiresMs = parseValidMs(sub?.expiresAt);
  const expiresAtIso = expiresMs ? new Date(expiresMs).toISOString() : null;
  const expiresAtLabel = expiresMs ? formatShortDate(expiresMs) : null;

  let daysRemaining: number | null = null;
  if (expiresMs !== null) {
    const diff = expiresMs - nowMs;
    daysRemaining = diff >= 0 ? Math.ceil(diff / DAY_MS) : Math.floor(diff / DAY_MS);
  }

  const rawSubStatus = String(sub?.status || '').trim().toLowerCase();

  let state: SubscriptionHealthState = 'unscheduled';
  let statusLabel = 'Validity not set';
  let countdownLabel: string | null = null;
  let urgencyRank = 4;

  if (isExempt) {
    state = 'exempt';
    statusLabel = 'Platform / Exempt';
    countdownLabel = expiresAtLabel ? `Refreshes ${expiresAtLabel}` : 'No expiry';
    urgencyRank = 6;
  } else if (tierId === 'free' && rawSubStatus !== 'trial' && rawSubStatus !== 'grace_period') {
    state = 'free';
    statusLabel = 'Free Advisory';
    countdownLabel = 'No expiry';
    urgencyRank = 5;
  } else if (rawSubStatus === 'expired' || (daysRemaining !== null && daysRemaining < 0)) {
    state = 'expired';
    statusLabel = 'Expired';
    if (daysRemaining !== null && daysRemaining < 0) {
      const overdue = Math.abs(daysRemaining);
      countdownLabel = `${overdue}d overdue`;
    } else {
      countdownLabel = 'Past due';
    }
    urgencyRank = 0;
  } else if (rawSubStatus === 'grace_period') {
    state = 'grace_trial';
    statusLabel = 'Grace Period';
    countdownLabel =
      daysRemaining !== null
        ? daysRemaining === 0
          ? 'Ends today'
          : `${daysRemaining}d left`
        : 'Pending renewal';
    urgencyRank = 1;
  } else if (rawSubStatus === 'trial') {
    state = 'grace_trial';
    statusLabel = 'Trial';
    countdownLabel =
      daysRemaining !== null
        ? daysRemaining === 0
          ? 'Ends today'
          : `${daysRemaining}d left`
        : 'Trial active';
    urgencyRank = 2;
  } else if (daysRemaining !== null && daysRemaining <= 7) {
    state = 'expiring';
    statusLabel = 'Expiring Soon';
    countdownLabel =
      daysRemaining === 0
        ? 'Expires today'
        : daysRemaining === 1
        ? '1 day left'
        : `${daysRemaining} days left`;
    urgencyRank = 1;
  } else if (daysRemaining !== null) {
    state = 'healthy';
    statusLabel = 'Active';
    countdownLabel = `${daysRemaining} days left`;
    urgencyRank = 3;
  } else if (rawCycle === 'lifetime') {
    state = 'healthy';
    statusLabel = 'Active';
    countdownLabel = 'Lifetime';
    urgencyRank = 4;
  } else {
    state = 'unscheduled';
    statusLabel = 'Validity not set';
    countdownLabel = null;
    urgencyRank = 4;
  }

  let progressPct: number | null = null;
  let isEstimatedWindow = false;
  if (!isExempt && state !== 'free' && expiresMs !== null) {
    if (activatedMs !== null && expiresMs > activatedMs) {
      const total = expiresMs - activatedMs;
      const elapsed = nowMs - activatedMs;
      progressPct = Math.max(0, Math.min(100, Math.round((elapsed / total) * 100)));
    } else {
      const windowDays = rawCycle === 'annual' ? 365 : 30;
      const estStartMs = expiresMs - windowDays * DAY_MS;
      const elapsed = nowMs - estStartMs;
      progressPct = Math.max(0, Math.min(100, Math.round((elapsed / (windowDays * DAY_MS)) * 100)));
      isEstimatedWindow = true;
    }
  }

  const reminderText = formatSubscriptionRenewalReminder({
    biz,
    tierLabel,
    state,
    daysRemaining,
    expiresAtLabel,
    billingCycleLabel,
    renewalAmountKes: lastAmountKes ?? monthlyFeeKes,
  });
  const whatsappUrl = buildWhatsAppRenewalUrl(biz.phone, reminderText);

  return {
    businessId: biz.id,
    tierId,
    tierLabel,
    state,
    statusLabel,
    countdownLabel,
    expiresAtLabel,
    expiresAtIso,
    daysRemaining,
    progressPct,
    isEstimatedWindow,
    billingCycleLabel,
    rawBillingCycle: rawCycle,
    monthlyFeeKes,
    lastAmountKes,
    providerLabel,
    receiptCode,
    paymentReference,
    isSimulated,
    isExempt,
    urgencyRank,
    reminderText,
    whatsappUrl,
    hasWhatsAppPhone: Boolean(whatsappUrl),
  };
}

export function summarizeSubscriptionHealth(
  healthMap: Map<string, SubscriptionHealth>
): SubscriptionHealthSummary {
  let healthyCount = 0;
  let expiringCount = 0;
  let expiredCount = 0;
  let graceTrialCount = 0;
  let freeCount = 0;
  let unscheduledCount = 0;
  let exemptCount = 0;
  let atRiskMrrKes = 0;

  healthMap.forEach((h) => {
    switch (h.state) {
      case 'healthy':
        healthyCount += 1;
        break;
      case 'expiring':
        expiringCount += 1;
        atRiskMrrKes += h.monthlyFeeKes;
        break;
      case 'expired':
        expiredCount += 1;
        atRiskMrrKes += h.monthlyFeeKes;
        break;
      case 'grace_trial':
        graceTrialCount += 1;
        atRiskMrrKes += h.monthlyFeeKes;
        break;
      case 'free':
        freeCount += 1;
        break;
      case 'unscheduled':
        unscheduledCount += 1;
        break;
      case 'exempt':
        exemptCount += 1;
        break;
    }
  });

  return {
    total: healthMap.size,
    healthyCount,
    expiringCount,
    expiredCount,
    graceTrialCount,
    freeCount,
    unscheduledCount,
    exemptCount,
    attentionCount: expiringCount + expiredCount + graceTrialCount,
    atRiskMrrKes,
  };
}

export function matchesSubscriptionUrgencyFilter(
  health: SubscriptionHealth,
  filter: SubscriptionUrgencyFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'expiring') return health.state === 'expiring';
  if (filter === 'expired') return health.state === 'expired';
  if (filter === 'grace_trial') return health.state === 'grace_trial';
  if (filter === 'healthy') return health.state === 'healthy';
  if (filter === 'free') {
    return (
      health.state === 'free' ||
      health.state === 'unscheduled' ||
      health.state === 'exempt'
    );
  }
  return true;
}

export function sortBusinessesBySubscriptionHealth(
  businesses: Business[],
  healthMap: Map<string, SubscriptionHealth>,
  sortBy: SubscriptionSortKey
): Business[] {
  const list = [...businesses];
  list.sort((a, b) => {
    const hA = healthMap.get(a.id);
    const hB = healthMap.get(b.id);

    if (sortBy === 'name') {
      return (a.name || '').localeCompare(b.name || '');
    }
    if (sortBy === 'newest') {
      const tA = parseValidMs(a.createdAt) ?? 0;
      const tB = parseValidMs(b.createdAt) ?? 0;
      return tB - tA;
    }
    if (sortBy === 'fee_desc') {
      const fDiff = (hB?.monthlyFeeKes ?? 0) - (hA?.monthlyFeeKes ?? 0);
      if (fDiff !== 0) return fDiff;
      return (a.name || '').localeCompare(b.name || '');
    }

    // Default: urgency (expired -> expiring soonest -> grace/trial -> healthy soonest -> unscheduled/free/exempt)
    const rDiff = (hA?.urgencyRank ?? 9) - (hB?.urgencyRank ?? 9);
    if (rDiff !== 0) return rDiff;

    const dA = hA?.daysRemaining ?? Number.POSITIVE_INFINITY;
    const dB = hB?.daysRemaining ?? Number.POSITIVE_INFINITY;
    if (dA !== dB) return dA - dB;

    return (a.name || '').localeCompare(b.name || '');
  });
  return list;
}
