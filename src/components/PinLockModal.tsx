import React, { useState, useEffect } from 'react';
import { Shield, Loader2, LogOut, KeyRound } from 'lucide-react';
import { usePos } from '../context/PosContext';
import { AppLogo } from './common/AppLogo';
import { UserAvatar } from './common/UserAvatar';
import { ModalOverlay } from './common/MotionPrimitives';
import { OwnerPinModal } from './settings/OwnerPinModal';

export const PinLockModal: React.FC = () => {
  const {
    isPinLocked,
    pinLockReason,
    setIsPinLocked,
    currentCashier,
    currentUser,
    verifyPin,
    currentLocation,
    forceLogoutSession,
    logout,
    isAuthTransitioning,
    isDarkMode,
    isOwnerPinEligible,
    hasOwnerPin,
    ownerPinHasPasskey,
    markOwnerPinConfigured,
    showToast,
  } = usePos();

  const [pinInput, setPinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);

  // Listen for physical keyboard / numpad input when locked
  useEffect(() => {
    if (!isPinLocked || isResetModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if an explicit form input element is active
      if (
        document.activeElement?.tagName === 'INPUT' &&
        (document.activeElement as HTMLInputElement).type !== 'password'
      ) {
        return;
      }

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setPinInput((prev) => prev.slice(0, -1));
        setErrorMsg(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleEnter();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPinLocked, isResetModalOpen, isVerifying, pinInput]);

  const performVerification = async (pin: string) => {
    if (isVerifying || isAuthTransitioning) return;
    setIsVerifying(true);
    setErrorMsg(null);
    try {
      const ok = await verifyPin(pin);
      if (!ok) {
        setErrorMsg('That PIN did not match. Try your 4 digits again.');
        setPinInput('');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not check your PIN. Please try again.');
      setPinInput('');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (isVerifying || isAuthTransitioning) return;
    if (pinInput.length < 4) {
      const nextPin = pinInput + digit;
      setPinInput(nextPin);
      setErrorMsg(null);
      if (nextPin.length === 4) {
        // Auto-verify on 4th digit with server bcrypt
        setTimeout(() => {
          performVerification(nextPin);
        }, 100);
      }
    }
  };

  const handleClear = () => {
    if (isVerifying || isAuthTransitioning) return;
    setPinInput('');
    setErrorMsg(null);
  };

  const handleEnter = () => {
    if (isVerifying || isAuthTransitioning || pinInput.length === 0) return;
    performVerification(pinInput);
  };

  return (
    <>
      <ModalOverlay
        isOpen={isPinLocked}
        id="pin-lock-screen"
        containerClassName="fixed inset-0 z-50 overflow-y-auto p-3 sm:p-4 md:p-6 flex justify-center items-center"
        backdropClassName="bg-slate-900/75 dark:bg-slate-950/85 soko-frosted-backdrop"
        panelClassName="relative z-10 w-full max-w-md my-auto"
      >
      <div className="bg-slate-50 dark:bg-slate-950 w-full max-w-md rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-7 flex flex-col max-h-[92vh] overflow-y-auto modal-scrollbar overscroll-contain">
        {/* Top Branding */}
        <div className="flex justify-between items-center mb-4 sm:mb-6 shrink-0">
          <AppLogo theme={isDarkMode ? 'dark' : 'light'} size="md" />
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 truncate max-w-[160px]">
            {currentLocation.name}
          </span>
        </div>

        {/* PIN Auth Card with Dedicated Scrolling Protection */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl shadow-md border border-slate-200 dark:border-slate-800 flex flex-col items-center shrink-0">
          {/* Cashier Avatar */}
          <UserAvatar
            name={currentCashier.name}
            displayName={currentCashier.displayName}
            initials={currentCashier.initials}
            avatarUrl={currentCashier.avatarUrl}
            avatarColor={currentCashier.avatarColor}
            size="xl"
            roundedClassName="rounded-xl"
            className="mb-1.5 border-2 border-white dark:border-slate-800 shadow-md"
          />

          <h2 className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100">
            {currentCashier.displayName || currentCashier.name}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mb-2">
            {currentCashier.code} · {currentCashier.role}
          </p>

          {/* Shift attribution notice */}
          <div className="w-full border-y border-slate-200 dark:border-slate-800 py-2.5 mb-2.5 text-center">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Shield className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                {pinLockReason === 'inactivity'
                  ? 'Locked after 15 min idle'
                  : 'Till locked for this shift'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
              {pinLockReason === 'inactivity'
                ? 'Your active shift, cart, and cash entries are safe. Enter your 4-digit PIN to resume.'
                : 'Enter your 4-digit PIN to resume selling so every sale stays under your name.'}
            </p>
          </div>

          {/* Masked PIN Input Dots */}
          <div className="flex gap-3 sm:gap-4 my-1.5 sm:my-2">
            {[0, 1, 2, 3].map((idx) => {
              const isFilled = idx < pinInput.length;
              return (
                <div
                  key={idx}
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full transition-all ${
                    isFilled
                      ? 'bg-blue-600 scale-110 shadow-xs'
                      : 'bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700'
                  }`}
                />
              );
            })}
          </div>

          {errorMsg && (
            <p className="text-xs text-red-600 dark:text-red-400 font-bold mt-1 text-center animate-shake">
              {errorMsg}
            </p>
          )}

          {/* Touch Keypad */}
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5 w-full mt-3 sm:mt-4">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => handleDigit(num)}
                className="h-11 sm:h-12 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:bg-blue-50 dark:active:bg-blue-950/60 font-bold text-base sm:text-lg text-slate-800 dark:text-slate-100 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs transition active:scale-95 cursor-pointer"
              >
                {num}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClear}
              className="h-11 sm:h-12 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 active:bg-red-200 dark:active:bg-red-900 font-bold text-xs rounded-xl border border-red-100 dark:border-red-900/60 transition active:scale-95 cursor-pointer"
            >
              CLEAR
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              className="h-11 sm:h-12 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:bg-blue-50 dark:active:bg-blue-950/60 font-bold text-base sm:text-lg text-slate-800 dark:text-slate-100 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs transition active:scale-95 cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleEnter}
              disabled={isVerifying || pinInput.length === 0}
              className="h-11 sm:h-12 bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed font-bold text-xs rounded-xl transition shadow-xs flex items-center justify-center cursor-pointer active:scale-95"
            >
              {isVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : 'ENTER'}
            </button>
          </div>

          {/* Forgot PIN Recovery for Store Owners & Super Admins */}
          {isOwnerPinEligible && (
            <button
              type="button"
              id="btn-pin-lock-forgot"
              disabled={isAuthTransitioning}
              onClick={() => {
                setErrorMsg(null);
                setPinInput('');
                setIsResetModalOpen(true);
              }}
              className="mt-3 min-h-[40px] text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer px-3 py-1.5 rounded-lg"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>{hasOwnerPin === false ? 'Set up your personal PIN' : 'Forgot PIN?'}</span>
            </button>
          )}

          {/* Switch Account Action */}
          <button
            type="button"
            disabled={isAuthTransitioning}
            onClick={() => {
              if (isAuthTransitioning) return;
              if (typeof forceLogoutSession === 'function') {
                forceLogoutSession('admin_action', undefined, 'Operator switched at locked terminal');
              } else {
                logout();
              }
            }}
            className="mt-1 sm:mt-2 min-h-[40px] text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center gap-1.5 cursor-pointer py-2 px-3 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isAuthTransitioning
                ? 'Switching operator...'
                : `Not ${(currentCashier.displayName || currentCashier.name).split(' ')[0]}? Switch cashier`}
            </span>
          </button>
        </div>

        {/* Footer */}
        <div className="flex justify-between items-center text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-3 sm:pt-4 mt-4 sm:mt-5 shrink-0">
          <span>Ready to resume shift</span>
          <span className="font-mono tabular-nums">Help: +254 740 463 021</span>
        </div>
      </div>
    </ModalOverlay>

    {isOwnerPinEligible && (
      <OwnerPinModal
        isOpen={isResetModalOpen}
        mode={hasOwnerPin === false ? 'setup' : 'reset'}
        businessId={currentCashier.businessId}
        userEmail={currentUser?.email}
        roleLabel={currentUser?.role === 'super_admin' ? 'Super Admin' : 'Store Owner'}
        hasPasskeyHint={ownerPinHasPasskey}
        onClose={() => setIsResetModalOpen(false)}
        onSuccess={({ updatedAt, emailWarning }) => {
          markOwnerPinConfigured(updatedAt);
          setIsPinLocked(false);
          showToast(
            emailWarning || 'Personal PIN updated — till unlocked.',
            emailWarning ? 'warning' : 'success'
          );
        }}
      />
    )}
    </>
  );
};
