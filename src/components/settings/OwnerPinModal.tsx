import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ModalOverlay } from '../common/MotionPrimitives';
import {
  fetchOwnerPinStatus,
  saveOwnerPin,
  sendOwnerPinResetOtp,
  validateOwnerPinClient,
  verifyOwnerPinResetOtp,
  verifyOwnerPinResetWithPasskey,
} from '../../lib/ownerPinService';
import { isPasskeySupported } from '../../lib/webauthnService';

interface OwnerPinModalProps {
  isOpen: boolean;
  mode: 'setup' | 'reset';
  businessId?: string;
  userEmail?: string;
  roleLabel?: string;
  allowDismiss?: boolean;
  hasPasskeyHint?: boolean;
  onClose: () => void;
  onSuccess?: (result: { updatedAt?: string; emailSent?: boolean; emailWarning?: string }) => void;
}

type ResetStep = 'verify' | 'set_pin';
type VerifyTab = 'passkey' | 'email_otp';

export const OwnerPinModal: React.FC<OwnerPinModalProps> = ({
  isOpen,
  mode,
  businessId,
  userEmail,
  roleLabel = 'Store Owner',
  allowDismiss = true,
  hasPasskeyHint,
  onClose,
  onSuccess,
}) => {
  const [step, setStep] = useState<ResetStep>(mode === 'setup' ? 'set_pin' : 'verify');
  const [verifyTab, setVerifyTab] = useState<VerifyTab>('email_otp');
  const [hasPasskey, setHasPasskey] = useState<boolean>(Boolean(hasPasskeyHint));
  const [emailProviderConfigured, setEmailProviderConfigured] = useState<boolean>(true);
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(false);

  const [resetGrantId, setResetGrantId] = useState<string | undefined>(undefined);
  const [otpSent, setOtpSent] = useState<boolean>(false);
  const [otpCode, setOtpCode] = useState<string>('');
  const [resendCooldown, setResendCooldown] = useState<number>(0);

  const [newPin, setNewPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');

  const [isWorking, setIsWorking] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const passkeyAvailableOnDevice = isPasskeySupported() && hasPasskey;

  useEffect(() => {
    if (!isOpen) return;
    setStep(mode === 'setup' ? 'set_pin' : 'verify');
    setResetGrantId(undefined);
    setOtpSent(false);
    setOtpCode('');
    setResendCooldown(0);
    setNewPin('');
    setConfirmPin('');
    setErrorMsg(null);
    setInfoMsg(null);
    setIsWorking(false);

    if (mode === 'reset') {
      let active = true;
      setIsCheckingStatus(true);
      void fetchOwnerPinStatus(businessId).then((status) => {
        if (!active) return;
        setIsCheckingStatus(false);
        if (status) {
          setHasPasskey(status.hasPasskey);
          setEmailProviderConfigured(status.emailProviderConfigured);
          if (status.hasPasskey && isPasskeySupported()) {
            setVerifyTab('passkey');
          } else {
            setVerifyTab('email_otp');
          }
        }
      });
      return () => {
        active = false;
      };
    }
  }, [isOpen, mode, businessId]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleClose = () => {
    if (!allowDismiss || isWorking) return;
    onClose();
  };

  const handleSendOtp = async () => {
    if (isWorking || resendCooldown > 0) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setIsWorking(true);
    try {
      const res = await sendOwnerPinResetOtp(businessId);
      if (!res.success) {
        if (res.retryAfterSeconds && res.retryAfterSeconds > 0) {
          setResendCooldown(res.retryAfterSeconds);
        }
        setErrorMsg(res.error || 'Could not send verification code.');
        return;
      }
      setOtpSent(true);
      setResendCooldown(res.resendCooldownSeconds || 60);
      setInfoMsg(`We sent a 6-digit code to ${res.email || userEmail || 'your email'}.`);
    } finally {
      setIsWorking(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isWorking) return;
    const cleanOtp = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setErrorMsg('Enter the full 6-digit verification code.');
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setIsWorking(true);
    try {
      const res = await verifyOwnerPinResetOtp(cleanOtp, businessId);
      if (!res.success || !res.resetGrantId) {
        setErrorMsg(res.error || 'Invalid or expired code.');
        return;
      }
      setResetGrantId(res.resetGrantId);
      setStep('set_pin');
      setInfoMsg('Identity verified. Choose your new 4-digit PIN.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleVerifyPasskey = async () => {
    if (isWorking) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setIsWorking(true);
    try {
      const res = await verifyOwnerPinResetWithPasskey(businessId);
      if (!res.success || !res.resetGrantId) {
        setErrorMsg(res.error || 'Passkey verification failed. Try Email OTP instead.');
        if (res.code === 'NO_PASSKEY' || res.code === 'UNSUPPORTED' || res.code === 'FRAME_BLOCKED') {
          setVerifyTab('email_otp');
        }
        return;
      }
      setResetGrantId(res.resetGrantId);
      setStep('set_pin');
      setInfoMsg('Biometric passkey verified. Choose your new 4-digit PIN.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isWorking) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const validationError = validateOwnerPinClient(newPin);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    if (newPin !== confirmPin) {
      setErrorMsg('Both 4-digit PIN entries must match.');
      return;
    }

    setIsWorking(true);
    try {
      const res = await saveOwnerPin({
        pin: newPin,
        resetGrantId: mode === 'reset' ? resetGrantId : undefined,
        businessId,
      });
      if (!res.success) {
        if (
          res.code === 'VERIFICATION_REQUIRED' ||
          res.code === 'GRANT_INVALID_OR_EXPIRED' ||
          res.code === 'GRANT_ALREADY_USED'
        ) {
          setResetGrantId(undefined);
          setStep('verify');
        }
        setErrorMsg(res.error || 'Could not save your PIN.');
        return;
      }

      onSuccess?.({
        updatedAt: res.updatedAt,
        emailSent: res.emailSent,
        emailWarning: res.emailWarning,
      });
      onClose();
    } finally {
      setIsWorking(false);
    }
  };

  const sanitizedPinChange = (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
    setter(digits);
    if (errorMsg) setErrorMsg(null);
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      id="owner-pin-modal-backdrop"
      ariaLabelledBy="owner-pin-modal-title"
      containerClassName="fixed inset-0 z-[70] overflow-y-auto p-3 sm:p-4 flex justify-center items-center"
      onBackdropClick={allowDismiss ? handleClose : undefined}
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 my-auto">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#132c54] text-white flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="owner-pin-modal-title"
                className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-tight"
              >
                {mode === 'setup' ? 'Set Your Personal 4-Digit PIN' : 'Reset Your Personal PIN'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {roleLabel}
                {userEmail ? ` · ${userEmail}` : ''}
              </p>
            </div>
          </div>
          {allowDismiss && (
            <button
              type="button"
              onClick={handleClose}
              disabled={isWorking}
              aria-label="Close personal PIN dialog"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="mt-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {mode === 'reset' && step === 'verify' ? (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Confirm your identity before choosing a new 4-digit register PIN.
              </p>

              {isCheckingStatus ? (
                <div className="flex items-center justify-center py-6 text-xs text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Checking available verification methods...</span>
                </div>
              ) : (
                <>
                  {passkeyAvailableOnDevice && (
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyTab('passkey');
                          setErrorMsg(null);
                        }}
                        className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          verifyTab === 'passkey'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <Fingerprint className="w-3.5 h-3.5" />
                        <span>Passkey</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyTab('email_otp');
                          setErrorMsg(null);
                        }}
                        className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                          verifyTab === 'email_otp'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Email Code</span>
                      </button>
                    </div>
                  )}

                  {verifyTab === 'passkey' && passkeyAvailableOnDevice ? (
                    <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-4 text-center">
                      <div className="w-11 h-11 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
                        <Fingerprint className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Verify with your biometric passkey
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          Use Face ID, Touch ID, Windows Hello, or your device fingerprint.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleVerifyPasskey}
                        disabled={isWorking}
                        className="w-full min-h-[44px] px-4 bg-[#132c54] hover:bg-[#1b3b6f] dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {isWorking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
                        <span>Verify with Passkey</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleVerifyOtp} className="space-y-3">
                      {!emailProviderConfigured && (
                        <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                          Email delivery is not configured on this server yet. If you have a passkey registered on this device, switch to the Passkey tab.
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 px-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">Verification email</div>
                          <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                            {userEmail || 'Your verified account email'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleSendOtp}
                          disabled={isWorking || resendCooldown > 0 || !emailProviderConfigured}
                          className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isWorking && !otpSent
                            ? 'Sending...'
                            : resendCooldown > 0
                            ? `Resend (${resendCooldown}s)`
                            : otpSent
                            ? 'Resend Code'
                            : 'Send Code'}
                        </button>
                      </div>

                      {otpSent && (
                        <>
                          <div>
                            <label
                              htmlFor="owner-pin-otp-input"
                              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                            >
                              6-digit email code
                            </label>
                            <input
                              id="owner-pin-otp-input"
                              type="text"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={otpCode}
                              onChange={(e) => {
                                setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                                if (errorMsg) setErrorMsg(null);
                              }}
                              placeholder="000000"
                              className="w-full min-h-[46px] px-3.5 text-center font-mono text-lg tracking-[0.3em] tabular-nums rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={isWorking || otpCode.length !== 6}
                            className="w-full min-h-[44px] px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            {isWorking && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>Verify Code</span>
                          </button>
                        </>
                      )}
                    </form>
                  )}
                </>
              )}

              {allowDismiss && (
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isWorking}
                  className="w-full min-h-[42px] px-4 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={handleSavePin} className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3 text-xs text-slate-600 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  {mode === 'setup'
                    ? 'Create your private 4-digit PIN to unlock idle tills and approve cash variances, voids, and discounts. Avoid repeats like 0000 or 1234.'
                    : 'Choose a new private 4-digit PIN. Your change is logged and a confirmation email is sent to your account.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="owner-pin-new-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    New 4-digit PIN
                  </label>
                  <input
                    id="owner-pin-new-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={4}
                    value={newPin}
                    onChange={sanitizedPinChange(setNewPin)}
                    placeholder="••••"
                    className="w-full min-h-[46px] px-3 text-center font-mono text-xl tracking-[0.4em] tabular-nums rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="owner-pin-confirm-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Confirm PIN
                  </label>
                  <input
                    id="owner-pin-confirm-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={4}
                    value={confirmPin}
                    onChange={sanitizedPinChange(setConfirmPin)}
                    placeholder="••••"
                    className="w-full min-h-[46px] px-3 text-center font-mono text-xl tracking-[0.4em] tabular-nums rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                {allowDismiss && (
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={isWorking}
                    className="min-h-[44px] sm:min-h-[40px] px-4 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer disabled:opacity-50"
                  >
                    {mode === 'setup' ? 'Skip for now' : 'Cancel'}
                  </button>
                )}
                <button
                  id="btn-save-owner-pin"
                  type="submit"
                  disabled={isWorking || newPin.length !== 4 || confirmPin.length !== 4}
                  className="min-h-[44px] sm:min-h-[40px] px-5 bg-[#132c54] hover:bg-[#1b3b6f] dark:bg-blue-600 dark:hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isWorking && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{mode === 'setup' ? 'Save Personal PIN' : 'Update Personal PIN'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};
