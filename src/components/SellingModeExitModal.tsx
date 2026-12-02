import React, { useState, useEffect, useCallback } from 'react';
import { Lock, X, Loader2, ShieldCheck } from 'lucide-react';
import { usePos } from '../context/PosContext';
import { ModalOverlay } from './common/MotionPrimitives';

interface SellingModeExitModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SellingModeExitModal: React.FC<SellingModeExitModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { currentCashier, verifyAndExitSellingMode } = usePos();
  const [pinInput, setPinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setPinInput('');
      setErrorMsg(null);
      setIsVerifying(false);
    }
  }, [isOpen]);

  const performExitVerification = useCallback(
    async (pin: string) => {
      if (isVerifying || !pin.trim()) return;
      setIsVerifying(true);
      setErrorMsg(null);
      try {
        const res = await verifyAndExitSellingMode(pin);
        if (res.success) {
          onClose();
        } else {
          setErrorMsg(res.error || 'Incorrect PIN. Please try again.');
          setPinInput('');
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unable to verify PIN right now.');
        setPinInput('');
      } finally {
        setIsVerifying(false);
      }
    },
    [isVerifying, onClose, verifyAndExitSellingMode]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (isVerifying) return;
      setPinInput((prev) => {
        if (prev.length >= 4) return prev;
        const nextPin = prev + digit;
        setErrorMsg(null);
        if (nextPin.length === 4) {
          setTimeout(() => {
            performExitVerification(nextPin);
          }, 90);
        }
        return nextPin;
      });
    },
    [isVerifying, performExitVerification]
  );

  const handleClear = useCallback(() => {
    if (isVerifying) return;
    setPinInput('');
    setErrorMsg(null);
  }, [isVerifying]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        if (!isVerifying) {
          setPinInput((prev) => prev.slice(0, -1));
          setErrorMsg(null);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (pinInput.length > 0) {
          performExitVerification(pinInput);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleDigit, isOpen, isVerifying, onClose, performExitVerification, pinInput]);

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      id="selling-mode-exit-modal"
      ariaLabelledBy="selling-mode-exit-title"
      containerClassName="fixed inset-0 z-50 p-3 sm:p-4 flex items-center justify-center overflow-y-auto"
      panelClassName="relative z-10 w-full max-w-sm my-auto"
    >
      <div
        className="bg-white dark:bg-slate-900 w-full rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="selling-mode-exit-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-tight"
              >
                Exit Selling Mode
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {currentCashier.name} · PIN Verification
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancel exiting Selling Mode"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 mt-3 leading-relaxed border-t border-slate-100 dark:border-slate-800 pt-3">
          Enter your 4-digit operator or manager PIN to restore all navigation tabs and back-office screens.
        </p>

        {/* PIN Indicators */}
        <div className="flex justify-center gap-3.5 my-4" aria-label="PIN digits entered">
          {[0, 1, 2, 3].map((idx) => {
            const isFilled = idx < pinInput.length;
            return (
              <div
                key={idx}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                  isFilled
                    ? 'bg-blue-600 scale-110'
                    : 'bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700'
                }`}
              />
            );
          })}
        </div>

        {errorMsg && (
          <p className="text-xs text-red-600 dark:text-red-400 font-semibold text-center mb-3">
            {errorMsg}
          </p>
        )}

        {/* Touch & Click Numpad */}
        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              disabled={isVerifying}
              className="min-h-[46px] bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:bg-blue-50 dark:active:bg-blue-950/60 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-base text-slate-800 dark:text-slate-100 transition active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleClear}
            disabled={isVerifying}
            className="min-h-[46px] bg-white dark:bg-slate-800/70 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-300 border border-slate-200 dark:border-slate-700 hover:border-red-200 dark:hover:border-red-800/70 rounded-xl font-semibold text-xs transition active:scale-95 cursor-pointer disabled:opacity-50"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            disabled={isVerifying}
            className="min-h-[46px] bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:bg-blue-50 dark:active:bg-blue-950/60 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-base text-slate-800 dark:text-slate-100 transition active:scale-95 cursor-pointer disabled:opacity-50"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => performExitVerification(pinInput)}
            disabled={isVerifying || pinInput.length === 0}
            className="min-h-[46px] bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1 cursor-pointer active:scale-95"
          >
            {isVerifying ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Unlock</span>
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-3 w-full min-h-[40px] text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
        >
          Stay in Selling Mode
        </button>
      </div>
    </ModalOverlay>
  );
};
