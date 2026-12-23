import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Loader2,
  WifiOff,
  RefreshCw,
  Fingerprint,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import {
  initiatePasswordOtpLogin,
  requestLoginOtp,
  verifyLoginOtp,
} from '../../lib/affiliateService';
import {
  isPasskeySupported,
  signInWithPasskey,
} from '../../lib/webauthnService';

interface AppLoginCardProps {
  onLoginSuccess?: () => void;
}

type CardViewMode = 'signin' | 'otp' | 'forgot';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const AppLoginCard: React.FC<AppLoginCardProps> = ({ onLoginSuccess }) => {
  const {
    loginWithFirebaseEmailPassword,
    loginWithFirebaseEmailOtp,
    loginWithFirebaseGoogle,
    sendPasswordResetEmailAction,
    pendingVerificationEmail,
    resendVerificationEmail,
    checkEmailVerificationStatus,
    cancelEmailVerification,
    soundFx,
  } = usePos();

  const prefersReducedMotion = useReducedMotion();
  const [passkeySupported] = useState<boolean>(() => isPasskeySupported());

  const [mode, setMode] = useState<CardViewMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);
  const [isSubmittingGoogle, setIsSubmittingGoogle] = useState(false);
  const [isSubmittingPasskey, setIsSubmittingPasskey] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [isCheckingVerify, setIsCheckingVerify] = useState(false);
  const [isResendingVerify, setIsResendingVerify] = useState(false);

  // 6-digit email OTP state (kept strictly in memory)
  const [otpEmail, setOtpEmail] = useState('');
  const [otpChallengeToken, setOtpChallengeToken] = useState<string | null>(null);
  const [otpGrantToken, setOtpGrantToken] = useState<string | null>(null);
  const [otpPassword, setOtpPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpRemainingAttempts, setOtpRemainingAttempts] = useState<number | null>(null);
  const [otpResendCooldown, setOtpResendCooldown] = useState(0);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    if (mode !== 'otp' || otpResendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, otpResendCooldown]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const isBusy =
    isSubmittingEmail ||
    isSubmittingGoogle ||
    isSubmittingPasskey ||
    isSendingReset ||
    isVerifyingOtp ||
    isResendingOtp;
  const activeView: CardViewMode | 'verify' = pendingVerificationEmail ? 'verify' : mode;

  const clearFeedback = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const clearOtpState = () => {
    setOtpEmail('');
    setOtpChallengeToken(null);
    setOtpGrantToken(null);
    setOtpPassword('');
    setOtpCode('');
    setOtpRemainingAttempts(null);
    setOtpResendCooldown(0);
  };

  const handleSwitchMode = (next: CardViewMode) => {
    clearFeedback();
    if (next !== 'otp') {
      clearOtpState();
    }
    setMode(next);
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    clearFeedback();

    const cleanEmail = email.trim();
    const cleanPassword = password;
    if (!cleanEmail) {
      setErrorMsg('Enter your email address to continue.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (!cleanPassword) {
      setErrorMsg('Enter your password to sign in.');
      return;
    }
    if (!isOnline) {
      setErrorMsg('You appear to be offline. Reconnect to sign in to your account.');
      return;
    }

    setIsSubmittingEmail(true);
    try {
      const initRes = await initiatePasswordOtpLogin(cleanEmail, cleanPassword);
      if (!initRes.success) {
        setErrorMsg(
          initRes.error || 'Could not sign you in. Please check your credentials and try again.'
        );
        soundFx?.playError?.();
        return;
      }

      if (initRes.otpRequired) {
        const targetEmail = initRes.email || cleanEmail.toLowerCase();
        setOtpEmail(targetEmail);
        setOtpChallengeToken(initRes.challengeToken || null);
        setOtpGrantToken(null);
        setOtpPassword(cleanPassword);
        setOtpCode('');
        setOtpRemainingAttempts(null);
        setOtpResendCooldown(initRes.resendCooldownSeconds || 60);
        setMode('otp');
        setSuccessMsg(
          initRes.reusedActiveChallenge
            ? `Enter the active 6-digit code sent to ${targetEmail}.`
            : `We sent a 6-digit verification code to ${targetEmail}.`
        );
        return;
      }

      const res = await loginWithFirebaseEmailPassword(cleanEmail, cleanPassword, false);
      if (res.success) {
        soundFx?.playSuccess?.();
        onLoginSuccess?.();
      } else if (res.requiresVerification) {
        setSuccessMsg(
          `We sent a verification link to ${res.email || cleanEmail}. Open your inbox and verify to continue.`
        );
      } else {
        setErrorMsg(res.error || 'That email or password did not match. Please try again.');
        soundFx?.playError?.();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to sign in right now. Please try again.');
      soundFx?.playError?.();
    } finally {
      setIsSubmittingEmail(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    clearFeedback();

    const cleanOtp = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setErrorMsg('Enter the 6-digit verification code from your email.');
      return;
    }
    if (!otpEmail || !otpPassword) {
      setErrorMsg('Your verification session expired. Please sign in again.');
      handleSwitchMode('signin');
      return;
    }
    if (!isOnline) {
      setErrorMsg('You appear to be offline. Reconnect to verify your code.');
      return;
    }

    setIsVerifyingOtp(true);
    try {
      let activeGrantToken = otpGrantToken;
      if (!activeGrantToken) {
        const verifyRes = await verifyLoginOtp(
          otpEmail,
          cleanOtp,
          'email_password_2fa',
          otpChallengeToken || undefined
        );
        if (!verifyRes.success) {
          if (typeof verifyRes.remainingAttempts === 'number') {
            setOtpRemainingAttempts(verifyRes.remainingAttempts);
          }
          setErrorMsg(verifyRes.error || 'Incorrect 6-digit verification code. Please try again.');
          soundFx?.playError?.();
          return;
        }

        if (!verifyRes.verified || !verifyRes.otpGrantToken) {
          setErrorMsg('Your verification session expired. Please go back and re-enter your password.');
          soundFx?.playError?.();
          return;
        }
        activeGrantToken = verifyRes.otpGrantToken;
        setOtpGrantToken(activeGrantToken);
      }

      const sessionRes = await loginWithFirebaseEmailPassword(
        otpEmail,
        otpPassword,
        false,
        undefined,
        activeGrantToken
      );
      if (sessionRes.success) {
        clearOtpState();
        setPassword('');
        soundFx?.playSuccess?.();
        onLoginSuccess?.();
      } else if (sessionRes.requiresVerification) {
        const verifyTarget = sessionRes.email || otpEmail;
        clearOtpState();
        setSuccessMsg(
          `Your email address has not been verified yet. Check ${verifyTarget} and click the verification link.`
        );
      } else {
        const errText = sessionRes.error || 'Could not complete sign-in. Please try again.';
        const lowerErr = errText.toLowerCase();
        const isGrantOrCredentialFailure =
          lowerErr.includes('expired') ||
          lowerErr.includes('grant') ||
          lowerErr.includes('incorrect password') ||
          lowerErr.includes('invalid') ||
          lowerErr.includes('no user account') ||
          lowerErr.includes('superseded');
        if (isGrantOrCredentialFailure) {
          clearOtpState();
          setMode('signin');
        }
        setErrorMsg(errText);
        soundFx?.playError?.();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Verification failed. Please check the code and try again.');
      soundFx?.playError?.();
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (!otpEmail || otpResendCooldown > 0 || isBusy) return;
    clearFeedback();
    if (!isOnline) {
      setErrorMsg('You appear to be offline. Reconnect to resend the code.');
      return;
    }

    setIsResendingOtp(true);
    try {
      const res = await requestLoginOtp(
        otpEmail,
        'email_password_2fa',
        otpChallengeToken || undefined
      );
      if (res.success) {
        setOtpGrantToken(null);
        setOtpCode('');
        setOtpRemainingAttempts(null);
        setOtpResendCooldown(res.resendCooldownSeconds || 60);
        setSuccessMsg(`A new 6-digit verification code was sent to ${otpEmail}.`);
        soundFx?.playSuccess?.();
      } else {
        if (typeof res.retryAfterSeconds === 'number' && res.retryAfterSeconds > 0) {
          setOtpResendCooldown(res.retryAfterSeconds);
        }
        setErrorMsg(res.error || 'Could not resend verification code. Please try again.');
        soundFx?.playError?.();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resend verification code.');
      soundFx?.playError?.();
    } finally {
      setIsResendingOtp(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    clearFeedback();

    if (!isOnline) {
      setErrorMsg('You appear to be offline. Reconnect to sign in with Google.');
      return;
    }

    setIsSubmittingGoogle(true);
    try {
      const ok = await loginWithFirebaseGoogle();
      if (ok) {
        soundFx?.playSuccess?.();
        onLoginSuccess?.();
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (!msg.toLowerCase().includes('closed-by-user') && !msg.toLowerCase().includes('cancelled')) {
        setErrorMsg(msg || 'Google sign-in could not be completed. Please try again.');
      }
      soundFx?.playError?.();
    } finally {
      setIsSubmittingGoogle(false);
    }
  };

  const handlePasskeySignIn = async () => {
    if (isBusy) return;
    clearFeedback();

    if (!isOnline) {
      setErrorMsg('You appear to be offline. Reconnect to sign in with your passkey.');
      return;
    }

    setIsSubmittingPasskey(true);
    try {
      const cleanEmail = email.trim();
      const emailHint = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ? cleanEmail : undefined;
      const res = await signInWithPasskey(emailHint);
      if (!res.success || !res.customToken) {
        setErrorMsg(
          res.error ||
            'No matching passkey was found. Sign in with email or Google first to add one.'
        );
        soundFx?.playError?.();
        return;
      }

      const sessionRes = await loginWithFirebaseEmailOtp(res.customToken);
      if (sessionRes.success) {
        setPassword('');
        soundFx?.playSuccess?.();
        onLoginSuccess?.();
      } else {
        setErrorMsg(sessionRes.error || 'Could not complete passkey sign-in. Please try again.');
        soundFx?.playError?.();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Passkey sign-in failed. Please try again.');
      soundFx?.playError?.();
    } finally {
      setIsSubmittingPasskey(false);
    }
  };

  const handleSendResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    clearFeedback();

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Enter your account email address first.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (!isOnline) {
      setErrorMsg('You appear to be offline. Reconnect to request a password reset link.');
      return;
    }

    setIsSendingReset(true);
    try {
      const res = await sendPasswordResetEmailAction(cleanEmail);
      if (res.success) {
        setSuccessMsg(
          res.message || `Password reset link sent to ${cleanEmail}. Check your inbox or spam folder.`
        );
        soundFx?.playSuccess?.();
      } else {
        setErrorMsg(res.error || 'Could not send reset link. Please try again.');
        soundFx?.playError?.();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not send reset link. Please try again.');
      soundFx?.playError?.();
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleCheckVerified = async () => {
    if (isCheckingVerify) return;
    clearFeedback();
    setIsCheckingVerify(true);
    try {
      const res = await checkEmailVerificationStatus();
      if (res.verified) {
        soundFx?.playSuccess?.();
        onLoginSuccess?.();
      } else {
        setErrorMsg(
          res.error || 'Your email is not verified yet. Click the link in your inbox, then try again.'
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not check verification status.');
    } finally {
      setIsCheckingVerify(false);
    }
  };

  const handleResendVerification = async () => {
    if (isResendingVerify) return;
    clearFeedback();
    setIsResendingVerify(true);
    try {
      const res = await resendVerificationEmail();
      if (res.success) {
        setSuccessMsg(res.message || 'Verification email sent. Please check your inbox.');
        soundFx?.playSuccess?.();
      } else {
        setErrorMsg(res.error || 'Could not resend verification email.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resend verification email.');
    } finally {
      setIsResendingVerify(false);
    }
  };

  const handleCancelVerification = async () => {
    clearFeedback();
    await cancelEmailVerification();
    setMode('signin');
  };

  return (
    <motion.div
      id="sokopos-app-login-screen"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: prefersReducedMotion ? 0.15 : 0.28, ease: EASE_OUT_EXPO }}
      className="relative min-h-screen w-full overflow-y-auto bg-[#f1f5f9] flex flex-col"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Cohesive deep-navy atmospheric top band echoing the splash screen */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[36vh] min-h-[220px] max-h-[320px] bg-gradient-to-br from-[#0b1930] via-[#132c54] to-[#1a3a6b]"
      />

      {/* Centered Card Stage (balanced on both 375px mobile & 1440px desktop) */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6 lg:py-12">
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.18 : 0.42, ease: EASE_OUT_EXPO }}
          className="w-full max-w-[420px] mx-auto rounded-2xl bg-white border border-slate-200/90 shadow-[0_20px_50px_-20px_rgba(11,25,48,0.22)] p-6 sm:p-8"
        >
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center mb-6">
            <img
              src="/sokopos-logo.svg"
              alt="SokoPoS"
              className="w-12 h-12 rounded-xl shadow-sm"
            />
            <h1 className="mt-3.5 font-display text-2xl font-bold tracking-tight text-slate-900">
              {activeView === 'otp'
                ? 'Enter Verification Code'
                : activeView === 'forgot'
                ? 'Reset Password'
                : activeView === 'verify'
                ? 'Verify Your Email'
                : 'Sign in to SokoPoS'}
            </h1>
            <p className="mt-1 text-[13px] text-slate-500 leading-relaxed max-w-[320px]">
              {activeView === 'otp'
                ? `Enter the 6-digit code sent to ${otpEmail}.`
                : activeView === 'forgot'
                ? 'Enter your email and we will send you a password reset link.'
                : activeView === 'verify'
                ? `Confirm ${pendingVerificationEmail} to open your store terminal.`
                : 'Access your register, stock, and sales.'}
            </p>
          </div>

          {/* Offline Notice */}
          {!isOnline && (
            <div
              role="status"
              className="mb-4 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800"
            >
              <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
              <span>You are offline. Reconnect to sign in.</span>
            </div>
          )}

          {/* Inline Feedback Alerts */}
          {errorMsg && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {activeView === 'verify' ? (
              <motion.div
                key="verify"
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                className="space-y-3"
              >
                <button
                  type="button"
                  id="app-verify-check-btn"
                  onClick={handleCheckVerified}
                  disabled={isCheckingVerify}
                  className="w-full h-12 rounded-xl bg-[#132c54] hover:bg-[#0e2140] active:bg-[#0a1830] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#132c54] focus-visible:ring-offset-2"
                >
                  {isCheckingVerify ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>I&apos;ve Verified — Continue</span>
                </button>

                <button
                  type="button"
                  id="app-verify-resend-btn"
                  onClick={handleResendVerification}
                  disabled={isResendingVerify}
                  className="w-full h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed text-slate-700 text-sm font-medium transition flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:ring-offset-2"
                >
                  {isResendingVerify && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Resend Verification Email</span>
                </button>

                <button
                  type="button"
                  id="app-verify-cancel-btn"
                  onClick={handleCancelVerification}
                  className="w-full min-h-[44px] text-xs font-medium text-slate-500 hover:text-slate-800 transition flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Use Another Account</span>
                </button>
              </motion.div>
            ) : activeView === 'otp' ? (
              <motion.form
                key="otp"
                onSubmit={handleVerifyOtpSubmit}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                className="space-y-4"
                noValidate
              >
                <div>
                  <label
                    htmlFor="app-login-otp"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    6-Digit Code
                  </label>
                  <input
                    id="app-login-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    disabled={isVerifyingOtp}
                    className="w-full h-12 rounded-xl border border-slate-300 bg-white px-4 text-center font-mono text-xl font-bold tracking-[0.45em] text-slate-900 placeholder:text-slate-300 transition focus:outline-none focus:border-[#132c54] focus:ring-2 focus:ring-[#132c54]/15 disabled:bg-slate-50 tabular-nums"
                  />
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                    <span>
                      {otpRemainingAttempts !== null
                        ? `${otpRemainingAttempts} attempt${otpRemainingAttempts === 1 ? '' : 's'} remaining`
                        : 'Check your inbox or spam folder'}
                    </span>
                    <button
                      type="button"
                      id="app-resend-otp-btn"
                      onClick={handleResendOtp}
                      disabled={otpResendCooldown > 0 || isResendingOtp || !isOnline}
                      className="font-semibold text-[#132c54] hover:text-[#2563eb] disabled:text-slate-400 disabled:cursor-not-allowed transition cursor-pointer whitespace-nowrap py-1 tabular-nums"
                    >
                      {isResendingOtp
                        ? 'Sending...'
                        : otpResendCooldown > 0
                        ? `Resend in ${otpResendCooldown}s`
                        : 'Resend code'}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  id="app-verify-otp-submit-btn"
                  disabled={isVerifyingOtp || otpCode.length !== 6 || !isOnline}
                  className="w-full h-12 rounded-xl bg-[#132c54] hover:bg-[#0e2140] active:bg-[#0a1830] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#132c54] focus-visible:ring-offset-2"
                >
                  {isVerifyingOtp && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isVerifyingOtp ? 'Verifying...' : 'Verify & Sign In'}</span>
                </button>

                <button
                  type="button"
                  id="app-otp-back-btn"
                  onClick={() => handleSwitchMode('signin')}
                  className="w-full min-h-[44px] text-xs font-medium text-slate-600 hover:text-slate-900 transition flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              </motion.form>
            ) : activeView === 'forgot' ? (
              <motion.form
                key="forgot"
                onSubmit={handleSendResetLink}
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                className="space-y-4"
                noValidate
              >
                <div>
                  <label
                    htmlFor="app-reset-email"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="app-reset-email"
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@yourshop.co.ke"
                      disabled={isSendingReset}
                      className="w-full h-11 rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:outline-none focus:border-[#132c54] focus:ring-2 focus:ring-[#132c54]/15 disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  id="app-send-reset-btn"
                  disabled={isSendingReset || !isOnline}
                  className="w-full h-12 rounded-xl bg-[#132c54] hover:bg-[#0e2140] active:bg-[#0a1830] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#132c54] focus-visible:ring-offset-2"
                >
                  {isSendingReset && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSendingReset ? 'Sending Link...' : 'Send Reset Link'}</span>
                </button>

                <button
                  type="button"
                  id="app-back-to-signin-btn"
                  onClick={() => handleSwitchMode('signin')}
                  className="w-full min-h-[44px] text-xs font-medium text-slate-600 hover:text-slate-900 transition flex items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              </motion.form>
            ) : (
              <motion.div
                key="signin"
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                className="space-y-4"
              >
                <form onSubmit={handleEmailSignIn} className="space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="app-login-email"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="app-login-email"
                        type="email"
                        autoComplete="email"
                        inputMode="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@yourshop.co.ke"
                        disabled={isBusy}
                        className="w-full h-11 rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition focus:outline-none focus:border-[#132c54] focus:ring-2 focus:ring-[#132c54]/15 disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="app-login-password"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        id="app-forgot-password-btn"
                        onClick={() => handleSwitchMode('forgot')}
                        className="text-xs font-medium text-[#132c54] hover:text-[#2563eb] transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:underline py-1"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="app-login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        disabled={isBusy}
                        className="w-full h-11 rounded-xl border border-slate-300 bg-white pl-10 pr-12 text-sm text-slate-900 placeholder:text-slate-400 transition focus:outline-none focus:border-[#132c54] focus:ring-2 focus:ring-[#132c54]/15 disabled:bg-slate-50"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 transition cursor-pointer focus-visible:outline-none focus-visible:text-[#132c54]"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    id="app-signin-submit-btn"
                    disabled={isBusy || !isOnline}
                    className="w-full h-12 rounded-xl bg-[#132c54] hover:bg-[#0e2140] active:bg-[#0a1830] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-sm transition flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#132c54] focus-visible:ring-offset-2"
                  >
                    {isSubmittingEmail && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isSubmittingEmail ? 'Signing In...' : 'Sign In'}</span>
                  </button>
                </form>

                {/* Divider */}
                <div className="relative flex items-center py-0.5">
                  <div className="flex-1 border-t border-slate-200" />
                  <span className="px-3 text-[11px] font-medium text-slate-400 select-none">or</span>
                  <div className="flex-1 border-t border-slate-200" />
                </div>

                {/* Continue with Google */}
                <button
                  type="button"
                  id="app-google-signin-btn"
                  onClick={handleGoogleSignIn}
                  disabled={isBusy || !isOnline}
                  className="w-full h-11 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed text-slate-800 text-sm font-semibold transition flex items-center justify-center gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#132c54]/40 focus-visible:ring-offset-2"
                >
                  {isSubmittingGoogle ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                    </svg>
                  )}
                  <span>{isSubmittingGoogle ? 'Connecting...' : 'Continue with Google'}</span>
                </button>

                {/* Biometric Passkey Sign-In */}
                {passkeySupported && (
                  <button
                    type="button"
                    id="app-passkey-signin-btn"
                    onClick={handlePasskeySignIn}
                    disabled={isBusy || !isOnline}
                    className="w-full h-11 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 disabled:cursor-not-allowed text-slate-800 text-sm font-semibold transition flex items-center justify-center gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#132c54]/40 focus-visible:ring-offset-2"
                  >
                    {isSubmittingPasskey ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#132c54]" />
                    ) : (
                      <Fingerprint className="w-4 h-4 shrink-0 text-[#132c54]" />
                    )}
                    <span>{isSubmittingPasskey ? 'Verifying Passkey...' : 'Sign in with Passkey'}</span>
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        <p className="mt-6 text-xs text-slate-500 text-center">
          SokoPoS <span aria-hidden="true">·</span> Offline-ready retail POS
        </p>
      </main>
    </motion.div>
  );
};
