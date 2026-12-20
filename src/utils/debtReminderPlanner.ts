import { Customer } from '../types';
import { ResolvedManualMpesaConfig } from './manualMpesaConfig';
import { isCustomerAnonymized, maskPhoneNumber } from './privacyAndKraSecurity';

export interface CustomerDebtPlan {
  customer: Customer;
  debtAmount: number;
  creditLimit: number;
  /** Utilization percentage (0..∞) when creditLimit > 0, or null when no limit is set. */
  utilizationPct: number | null;
  /** True when debtAmount >= creditLimit (maxed out or exceeded). */
  isOverLimit: boolean;
  /** True specifically when debtAmount strictly exceeds creditLimit. */
  isStrictlyOverLimit: boolean;
  /** True when creditLimit > 0 and utilization is 80%–99.9%. */
  isNearLimit: boolean;
  /** Days since customer.lastVisitAt, or null when no valid visit date exists. */
  daysSinceLastVisit: number | null;
  /** Human-readable label like 'Today', '5d ago', or 'No visit date'. */
  lastVisitLabel: string;
  /** True when last visit was 14 or more days ago. */
  isIdle14Plus: boolean;
  /** Lower number = higher collection priority. */
  riskRank: number;
}

export interface DebtSummaryStats {
  totalDebt: number;
  debtCount: number;
  overLimitCount: number;
  nearLimitCount: number;
  idle14PlusCount: number;
}

export function computeDaysSinceVisit(
  lastVisitAt: string | undefined,
  nowMs = Date.now()
): { days: number | null; label: string } {
  if (!lastVisitAt) return { days: null, label: 'No visit date' };
  const visitedMs = new Date(lastVisitAt).getTime();
  if (Number.isNaN(visitedMs) || visitedMs <= 0) return { days: null, label: 'No visit date' };

  const diffMs = Math.max(0, nowMs - visitedMs);
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days === 0) return { days: 0, label: 'Today' };
  return { days, label: `${days}d ago` };
}

export function buildCustomerDebtPlan(
  customer: Customer,
  nowMs = Date.now()
): CustomerDebtPlan {
  const balance = customer.storeCreditBalance || 0;
  const debtAmount = balance < 0 ? Math.abs(balance) : 0;
  const creditLimit = Math.max(0, customer.creditLimit || 0);
  const utilizationPct =
    debtAmount > 0 && creditLimit > 0
      ? Math.round((debtAmount / creditLimit) * 100)
      : null;

  const isOverLimit = debtAmount > 0 && creditLimit > 0 && debtAmount >= creditLimit;
  const isStrictlyOverLimit = debtAmount > 0 && creditLimit > 0 && debtAmount > creditLimit;
  const isNearLimit =
    debtAmount > 0 &&
    creditLimit > 0 &&
    !isOverLimit &&
    utilizationPct !== null &&
    utilizationPct >= 80;

  const { days: daysSinceLastVisit, label: lastVisitLabel } = computeDaysSinceVisit(
    customer.lastVisitAt,
    nowMs
  );
  const isIdle14Plus = debtAmount > 0 && daysSinceLastVisit !== null && daysSinceLastVisit >= 14;

  let riskRank = 4;
  if (isStrictlyOverLimit) riskRank = 0;
  else if (isOverLimit) riskRank = 1;
  else if (isNearLimit) riskRank = 2;
  else if (isIdle14Plus) riskRank = 3;

  return {
    customer,
    debtAmount,
    creditLimit,
    utilizationPct,
    isOverLimit,
    isStrictlyOverLimit,
    isNearLimit,
    daysSinceLastVisit,
    lastVisitLabel,
    isIdle14Plus,
    riskRank,
  };
}

export function buildDebtPlansAndSummary(
  customers: Customer[],
  nowMs = Date.now()
): {
  plans: CustomerDebtPlan[];
  planById: Map<string, CustomerDebtPlan>;
  summary: DebtSummaryStats;
} {
  const planById = new Map<string, CustomerDebtPlan>();
  const debtors: CustomerDebtPlan[] = [];
  let totalDebt = 0;
  let overLimitCount = 0;
  let nearLimitCount = 0;
  let idle14PlusCount = 0;

  for (const customer of customers) {
    const plan = buildCustomerDebtPlan(customer, nowMs);
    planById.set(customer.id, plan);
    if (plan.debtAmount > 0) {
      debtors.push(plan);
      totalDebt += plan.debtAmount;
      if (plan.isOverLimit) overLimitCount += 1;
      else if (plan.isNearLimit) nearLimitCount += 1;
      if (plan.isIdle14Plus) idle14PlusCount += 1;
    }
  }

  debtors.sort((a, b) => {
    if (a.riskRank !== b.riskRank) return a.riskRank - b.riskRank;
    if (b.debtAmount !== a.debtAmount) return b.debtAmount - a.debtAmount;
    const dA = a.daysSinceLastVisit ?? -1;
    const dB = b.daysSinceLastVisit ?? -1;
    if (dB !== dA) return dB - dA;
    return a.customer.name.localeCompare(b.customer.name);
  });

  return {
    plans: debtors,
    planById,
    summary: {
      totalDebt,
      debtCount: debtors.length,
      overLimitCount,
      nearLimitCount,
      idle14PlusCount,
    },
  };
}

export function formatDebtAlertLabel(plan: CustomerDebtPlan): string | null {
  if (plan.debtAmount <= 0 || plan.creditLimit <= 0 || plan.utilizationPct === null) {
    return null;
  }
  if (plan.isStrictlyOverLimit) return `Over limit (${plan.utilizationPct}%)`;
  if (plan.isOverLimit) return `At limit (${plan.utilizationPct}%)`;
  if (plan.isNearLimit) return `Near limit (${plan.utilizationPct}%)`;
  return null;
}

export function formatPaymentInstructions(
  manualMpesa?: ResolvedManualMpesaConfig | null,
  fallbackPhone?: string | null
): string {
  if (manualMpesa) {
    if (manualMpesa.mode === 'paybill' && manualMpesa.paybillNumber) {
      const acct = manualMpesa.accountNumber
        ? ` Account: ${manualMpesa.accountNumber}.`
        : ' Use your name as the Account.';
      return `M-Pesa Paybill: ${manualMpesa.paybillNumber}.${acct}`;
    }
    if (manualMpesa.mode === 'buy_goods' && manualMpesa.tillNumber) {
      return `M-Pesa Buy Goods Till: ${manualMpesa.tillNumber}.`;
    }
    if (manualMpesa.paybillNumber) {
      const acct = manualMpesa.accountNumber
        ? ` Account: ${manualMpesa.accountNumber}.`
        : ' Use your name as the Account.';
      return `M-Pesa Paybill: ${manualMpesa.paybillNumber}.${acct}`;
    }
    if (manualMpesa.tillNumber) {
      return `M-Pesa Buy Goods Till: ${manualMpesa.tillNumber}.`;
    }
  }

  const cleanPhone = (fallbackPhone || '').trim();
  if (cleanPhone) {
    return `Pay at the counter or reach us on ${cleanPhone}.`;
  }

  return '';
}

export function normalizeKenyanPhoneForWhatsApp(phone: string | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0') && digits.length === 10) {
    digits = `254${digits.slice(1)}`;
  } else if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('1'))) {
    digits = `254${digits}`;
  }
  if (digits.length < 9) return null;
  return digits;
}

export function buildWhatsAppDebtUrl(phone: string | undefined, message: string): string | null {
  const digits = normalizeKenyanPhoneForWhatsApp(phone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function formatSingleDebtReminderText(options: {
  plan: CustomerDebtPlan;
  businessName: string;
  branchName?: string;
  currency: string;
  paymentInstructions?: string;
}): string {
  const { plan, businessName, branchName, currency, paymentInstructions } = options;
  const formattedAmount = plan.debtAmount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const shopLabel =
    branchName && branchName.trim().toLowerCase() !== businessName.trim().toLowerCase()
      ? `${businessName} (${branchName})`
      : businessName;

  const lines: string[] = [
    `Hello ${plan.customer.name},`,
    '',
    `Friendly reminder from ${shopLabel}: your current store tab balance is ${currency} ${formattedAmount}.`,
  ];

  if (plan.isStrictlyOverLimit) {
    lines.push(
      `This is above your credit limit of ${currency} ${plan.creditLimit.toLocaleString()}. Please clear or reduce the balance when you can.`
    );
  } else if (plan.isOverLimit) {
    lines.push(
      `Your tab has reached your credit limit of ${currency} ${plan.creditLimit.toLocaleString()}.`
    );
  }

  if (paymentInstructions) {
    lines.push('', `How to pay: ${paymentInstructions}`);
  }

  lines.push('', 'If you have already paid, please ignore this message. Thank you for your continued support!');

  return lines.join('\n');
}

export function formatAllDebtorsSummaryText(options: {
  plans: CustomerDebtPlan[];
  businessName: string;
  branchName?: string;
  currency: string;
  paymentInstructions?: string;
  includeUnmaskedPhones: boolean;
}): string {
  const {
    plans,
    businessName,
    branchName,
    currency,
    paymentInstructions,
    includeUnmaskedPhones,
  } = options;
  if (plans.length === 0) return '';

  const dateLabel = new Date().toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const totalDebt = plans.reduce((sum, p) => sum + p.debtAmount, 0);
  const shopLabel =
    branchName && branchName.trim().toLowerCase() !== businessName.trim().toLowerCase()
      ? `${businessName} — ${branchName}`
      : businessName;

  const lines: string[] = [
    `DEBT COLLECTION LIST — ${shopLabel}`,
    `Date: ${dateLabel}`,
    `Open Tabs: ${plans.length} · Total Owed: ${currency} ${totalDebt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    '',
  ];

  plans.forEach((plan, index) => {
    const anonymized = isCustomerAnonymized(plan.customer);
    const phonePart = anonymized
      ? '[Anonymized]'
      : includeUnmaskedPhones
      ? plan.customer.phone
      : maskPhoneNumber(plan.customer.phone);
    const alertLabel = formatDebtAlertLabel(plan);
    const statusParts: string[] = [];
    if (alertLabel) statusParts.push(alertLabel);
    statusParts.push(`Last visit: ${plan.lastVisitLabel}`);
    const amountStr = `${currency} ${plan.debtAmount.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
    lines.push(
      `${index + 1}. ${plan.customer.name} (${phonePart}) — ${amountStr} [${statusParts.join(' · ')}]`
    );
  });

  if (paymentInstructions) {
    lines.push('', `Payment Instructions: ${paymentInstructions}`);
  }

  return lines.join('\n');
}
