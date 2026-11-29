import React, { useState, useEffect, useRef } from 'react';
import { Check, Phone } from 'lucide-react';
import { validateKenyanMpesaPhone } from '../../lib/paymentService';

interface HardenedKenyanPhoneInputProps {
  id?: string;
  value: string;
  onChange: (formattedValue: string, msisdn: string, isValid: boolean) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  inputClassName?: string;
  showValidationBanner?: boolean;
}

const normalizeKenyanNineDigits = (raw: string): string => {
  let cleaned = String(raw || '').replace(/\D/g, '');
  if (cleaned.startsWith('254')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.startsWith('0')) {
    cleaned = cleaned.slice(1);
  }
  return cleaned.slice(0, 9);
};

const formatGrouped = (digits: string): string => {
  const d = digits.replace(/\D/g, '').slice(0, 9);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)} ${d.slice(3)}`;
  return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
};

const caretIndexForDigitOffset = (formattedText: string, digitCount: number): number => {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formattedText.length; i++) {
    if (/\d/.test(formattedText[i])) {
      seen++;
      if (seen === digitCount) {
        return i + 1;
      }
    }
  }
  return formattedText.length;
};

export const HardenedKenyanPhoneInput: React.FC<HardenedKenyanPhoneInputProps> = ({
  id = 'hardened-kenyan-phone-input',
  value,
  onChange,
  placeholder = '712 345 678',
  required = true,
  className = '',
  inputClassName = '',
  showValidationBanner = true,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [touched, setTouched] = useState(false);
  const [nineDigits, setNineDigits] = useState(() => normalizeKenyanNineDigits(value));

  useEffect(() => {
    const nextDigits = normalizeKenyanNineDigits(value);
    setNineDigits((prev) => (prev === nextDigits ? prev : nextDigits));
  }, [value]);

  const emitUpdatedDigits = (nextDigits: string, targetDigitCursor?: number) => {
    const truncated = nextDigits.slice(0, 9);
    setNineDigits(truncated);

    const grouped = formatGrouped(truncated);
    const fullMsisdn = truncated.length === 9 ? `254${truncated}` : '';
    const formatted = truncated ? `+254 ${grouped}` : '';
    const isValid =
      truncated.length === 9 && (truncated.startsWith('7') || truncated.startsWith('1'));
    onChange(formatted, fullMsisdn, isValid);

    if (typeof targetDigitCursor === 'number') {
      const nextCaret = caretIndexForDigitOffset(grouped, targetDigitCursor);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (el && document.activeElement === el) {
          el.setSelectionRange(nextCaret, nextCaret);
        }
      });
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawInput = e.target.value;
    const selectionStart = e.target.selectionStart ?? rawInput.length;

    const rawAllDigits = rawInput.replace(/\D/g, '');
    const rawDigitsBeforeCursor = rawInput.slice(0, selectionStart).replace(/\D/g, '').length;

    let strippedPrefixCount = 0;
    let remaining = rawAllDigits;
    if (remaining.startsWith('254')) {
      strippedPrefixCount += 3;
      remaining = remaining.slice(3);
    }
    if (remaining.startsWith('0')) {
      strippedPrefixCount += 1;
      remaining = remaining.slice(1);
    }

    const truncated = remaining.slice(0, 9);
    const targetDigitCursor = Math.max(
      0,
      Math.min(truncated.length, rawDigitsBeforeCursor - strippedPrefixCount)
    );

    emitUpdatedDigits(truncated, targetDigitCursor);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Backspace') return;
    const el = inputRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start !== end || start <= 0) return;

    if (el.value[start - 1] === ' ') {
      e.preventDefault();
      const digitsBeforeSpace = el.value.slice(0, start - 1).replace(/\D/g, '').length;
      if (digitsBeforeSpace <= 0) return;
      const removeIdx = digitsBeforeSpace - 1;
      const nextDigits = nineDigits.slice(0, removeIdx) + nineDigits.slice(removeIdx + 1);
      emitUpdatedDigits(nextDigits, removeIdx);
    }
  };

  const validation = validateKenyanMpesaPhone(`+254${nineDigits}`);

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus-within:ring-2 focus-within:ring-emerald-500 focus-within:border-emerald-500 transition shadow-2xs">
        {/* Locked Country Prefix Badge */}
        <div className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold px-3.5 py-2 text-xs flex items-center gap-1.5 border-r border-slate-300 dark:border-slate-700 select-none shrink-0">
          <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>+254</span>
        </div>

        <input
          ref={inputRef}
          id={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          required={required}
          value={formatGrouped(nineDigits)}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onBlur={() => setTouched(true)}
          placeholder={placeholder}
          maxLength={24}
          className={`flex-1 bg-transparent px-3.5 py-2 font-mono font-bold text-slate-900 dark:text-slate-100 text-xs tracking-wide focus:outline-hidden ${inputClassName}`}
        />
      </div>

      {showValidationBanner && (
        <div>
          {validation.valid ? (
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1">
              <Check className="w-3 h-3 shrink-0" />
              <span>STK Push target: {validation.formattedDisplay}</span>
            </p>
          ) : touched && nineDigits.length > 0 ? (
            <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">
              Enter a valid 9-digit Safaricom or Airtel number starting with 7 or 1 (e.g. 712 345 678).
            </p>
          ) : (
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Type 9 digits (e.g. 712 345 678). Leading 0 or +254 are auto-stripped.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
