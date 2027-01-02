import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, ShieldCheck, ShieldOff } from 'lucide-react';
import {
  KraPinVerificationRecord,
  normalizeKraPinKey,
  resolveKraPinVerificationForPin,
} from '../../utils/kraPinVerification';
import { validateKraPinStrict } from '../../utils/privacyAndKraSecurity';

interface KraPinVerificationControlProps {
  pin: string;
  record?: KraPinVerificationRecord | null;
  isVerifying: boolean;
  onVerify: () => void;
  allowPlaceholderInSandbox?: boolean;
  compact?: boolean;
}

export const KraPinVerificationControl: React.FC<KraPinVerificationControlProps> = ({
  pin,
  record,
  isVerifying,
  onVerify,
  allowPlaceholderInSandbox = false,
  compact = false,
}) => {
  const norm = normalizeKraPinKey(pin);
  if (!norm) return null;

  const formatCheck = validateKraPinStrict(norm, {
    required: false,
    allowPlaceholderInSandbox,
  });

  const matched = resolveKraPinVerificationForPin(norm, record);
  const canClickVerify = formatCheck.isValid && !formatCheck.isPlaceholder && !isVerifying;

  return (
    <div className="mt-1.5 flex flex-wrap items-start justify-between gap-2 text-[11px]">
      <div className="min-w-0 flex-1">
        {!formatCheck.isValid ? (
          <p className="text-rose-600 dark:text-rose-400 font-medium inline-flex items-start gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
            <span>{formatCheck.reason}</span>
          </p>
        ) : formatCheck.isPlaceholder ? (
          <p className="text-amber-700 dark:text-amber-400 font-medium inline-flex items-center gap-1">
            <Clock className="w-3 h-3 shrink-0" />
            <span>Sandbox test PIN · Blocked in live production</span>
          </p>
        ) : matched?.status === 'verified' ? (
          <p className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-start gap-1">
            <CheckCircle2 className="w-3 h-3 shrink-0 mt-0.5" />
            <span>
              KRA Verified
              {matched.taxpayerName ? ` · ${matched.taxpayerName}` : ''}
              {matched.obligationStatus ? ` (${matched.obligationStatus})` : ''}
            </span>
          </p>
        ) : matched?.status === 'invalid' ? (
          <p className="text-rose-600 dark:text-rose-400 font-semibold inline-flex items-start gap-1">
            <ShieldOff className="w-3 h-3 shrink-0 mt-0.5" />
            <span>
              {matched.message || 'KRA reported this PIN as invalid or inactive.'}
            </span>
          </p>
        ) : matched?.status === 'unconfigured' ? (
          <p className="text-amber-700 dark:text-amber-400 font-medium inline-flex items-start gap-1">
            <Clock className="w-3 h-3 shrink-0 mt-0.5" />
            <span>
              {compact
                ? 'Format valid · GavaConnect not configured'
                : 'Format valid · GavaConnect API not configured yet'}
            </span>
          </p>
        ) : matched?.status === 'unavailable' ? (
          <p className="text-amber-700 dark:text-amber-400 font-medium inline-flex items-start gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
            <span>
              {compact
                ? 'KRA check unavailable · Retry later'
                : 'Format valid · KRA GavaConnect temporarily unavailable'}
            </span>
          </p>
        ) : (
          <p className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span>Format valid · Not yet verified with KRA</span>
          </p>
        )}
      </div>

      {formatCheck.isValid && !formatCheck.isPlaceholder && (
        <button
          type="button"
          onClick={onVerify}
          disabled={!canClickVerify}
          className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
        >
          {isVerifying ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Checking KRA...</span>
            </>
          ) : matched?.status === 'verified' ? (
            <span>Re-check KRA</span>
          ) : (
            <span>Verify with KRA</span>
          )}
        </button>
      )}
    </div>
  );
};
