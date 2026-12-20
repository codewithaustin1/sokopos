import React, { useState } from 'react';
import { Copy, Check, MessageCircle } from 'lucide-react';
import { SubscriptionHealth, SubscriptionHealthState } from '../../utils/subscriptionHealth';

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe contexts
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function getHealthToneClasses(state: SubscriptionHealthState): {
  text: string;
  bar: string;
} {
  switch (state) {
    case 'expired':
      return {
        text: 'text-rose-700 dark:text-rose-400',
        bar: 'bg-rose-600 dark:bg-rose-500',
      };
    case 'expiring':
    case 'grace_trial':
      return {
        text: 'text-amber-700 dark:text-amber-400',
        bar: 'bg-amber-500 dark:bg-amber-400',
      };
    case 'healthy':
      return {
        text: 'text-emerald-700 dark:text-emerald-400',
        bar: 'bg-emerald-600 dark:bg-emerald-500',
      };
    default:
      return {
        text: 'text-slate-500 dark:text-slate-400',
        bar: 'bg-slate-300 dark:bg-slate-700',
      };
  }
}

interface SubscriptionValidityStripProps {
  health: SubscriptionHealth;
  onCopyProof?: (value: string, label: string) => void;
  className?: string;
}

export const SubscriptionValidityStrip: React.FC<SubscriptionValidityStripProps> = ({
  health,
  onCopyProof,
  className = '',
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const tone = getHealthToneClasses(health.state);

  const proofCode = health.receiptCode || health.paymentReference;
  const proofLabel = health.receiptCode ? 'Receipt' : 'Ref';

  const handleCopyProof = async () => {
    if (!proofCode) return;
    const ok = await copyTextWithFallback(proofCode);
    if (ok) {
      setCopiedKey(proofCode);
      window.setTimeout(() => setCopiedKey((prev) => (prev === proofCode ? null : prev)), 1600);
      onCopyProof?.(proofCode, proofLabel);
    }
  };

  const hasBillingMeta =
    Boolean(health.billingCycleLabel) ||
    Boolean(health.lastAmountKes && health.lastAmountKes > 0) ||
    Boolean(health.providerLabel) ||
    Boolean(proofCode) ||
    health.isSimulated;

  return (
    <div className={`space-y-1.5 ${className}`}>
      {/* Primary unboxed status line */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
          <span className={`font-semibold ${tone.text}`}>{health.statusLabel}</span>
          {health.countdownLabel && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                {health.countdownLabel}
              </span>
            </>
          )}
          {health.expiresAtLabel && !health.isExempt && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {health.state === 'expired' ? 'Ended' : 'Ends'} {health.expiresAtLabel}
              </span>
            </>
          )}
        </div>

        {health.progressPct !== null && (
          <span
            className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 shrink-0"
            title={
              health.isEstimatedWindow
                ? 'Estimated from billing cycle because activation date was not recorded'
                : 'Percentage of current billing period elapsed'
            }
          >
            {health.isEstimatedWindow ? '~' : ''}
            {health.progressPct}% elapsed
          </span>
        )}
      </div>

      {/* Period elapsed progress bar */}
      {health.progressPct !== null && (
        <div
          className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
          role="progressbar"
          aria-valuenow={health.progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Subscription term ${health.progressPct}% elapsed`}
        >
          <div
            className={`h-full rounded-full transition-all duration-200 ${tone.bar}`}
            style={{ width: `${Math.max(health.progressPct > 0 ? 4 : 0, health.progressPct)}%` }}
          />
        </div>
      )}

      {/* Secondary unboxed billing & receipt metadata line */}
      {hasBillingMeta && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          {health.billingCycleLabel && (
            <span className="font-medium text-slate-600 dark:text-slate-300">
              {health.billingCycleLabel}
            </span>
          )}
          {health.billingCycleLabel &&
            Boolean(health.lastAmountKes && health.lastAmountKes > 0) && (
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
            )}
          {health.lastAmountKes !== null && health.lastAmountKes > 0 && (
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              KES {health.lastAmountKes.toLocaleString()}
            </span>
          )}
          {health.providerLabel && (
            <>
              {(health.billingCycleLabel || (health.lastAmountKes ?? 0) > 0) && (
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
              )}
              <span>{health.providerLabel}</span>
            </>
          )}
          {health.isSimulated && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                Simulated Test
              </span>
            </>
          )}
          {proofCode && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={handleCopyProof}
                className="inline-flex items-center gap-1 font-mono text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer"
                title={`Copy ${proofLabel.toLowerCase()} code`}
              >
                <span>
                  {proofLabel}: {proofCode.length > 18 ? `${proofCode.slice(0, 16)}…` : proofCode}
                </span>
                {copiedKey === proofCode ? (
                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <Copy className="w-3 h-3 opacity-60 shrink-0" />
                )}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

interface SubscriptionRemindActionsProps {
  health: SubscriptionHealth;
  businessName: string;
  onCopied: () => void;
  compact?: boolean;
}

export const SubscriptionRemindActions: React.FC<SubscriptionRemindActionsProps> = ({
  health,
  businessName,
  onCopied,
  compact = false,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopyReminder = async () => {
    const ok = await copyTextWithFallback(health.reminderText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      onCopied();
    }
  };

  if (compact) {
    return (
      <div className="flex items-center gap-2 shrink-0">
        {health.whatsappUrl && (
          <a
            href={health.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            title={`Send WhatsApp renewal reminder to ${businessName}`}
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span>WhatsApp</span>
          </a>
        )}
        <button
          type="button"
          onClick={handleCopyReminder}
          className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          title={
            health.hasWhatsAppPhone
              ? `Copy renewal reminder for ${businessName}`
              : `No phone number on file — copy renewal reminder for ${businessName}`
          }
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <Copy className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{copied ? 'Copied' : health.hasWhatsAppPhone ? 'Copy' : 'Copy Reminder'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {health.whatsappUrl && (
        <a
          href={health.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition whitespace-nowrap shrink-0"
          title={`Open WhatsApp renewal reminder for ${businessName}`}
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span>WhatsApp</span>
        </a>
      )}
      <button
        type="button"
        onClick={handleCopyReminder}
        className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
        title={
          health.hasWhatsAppPhone
            ? `Copy renewal reminder message for ${businessName}`
            : `No phone number on file — copy renewal reminder for ${businessName}`
        }
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        ) : (
          <Copy className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{copied ? 'Copied' : health.hasWhatsAppPhone ? 'Copy' : 'Copy Reminder'}</span>
      </button>
    </div>
  );
};
