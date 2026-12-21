import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

interface AppLogoRevealSplashProps {
  /** Hold the deep-navy backdrop quietly while initial auth state resolves. */
  isHolding?: boolean;
  onComplete: () => void;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
const REVEAL_DURATION_MS = 1600;
const REDUCED_MOTION_DURATION_MS = 450;

export const AppLogoRevealSplash: React.FC<AppLogoRevealSplashProps> = ({
  isHolding = false,
  onComplete,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [canSkip, setCanSkip] = useState(false);

  useEffect(() => {
    if (isHolding) {
      setCanSkip(false);
      return;
    }

    const totalMs = prefersReducedMotion ? REDUCED_MOTION_DURATION_MS : REVEAL_DURATION_MS;
    const skipTimer = window.setTimeout(() => setCanSkip(true), prefersReducedMotion ? 100 : 450);
    const doneTimer = window.setTimeout(() => {
      onComplete();
    }, totalMs);

    return () => {
      window.clearTimeout(skipTimer);
      window.clearTimeout(doneTimer);
    };
  }, [isHolding, prefersReducedMotion, onComplete]);

  const handleSkip = () => {
    if (!isHolding && canSkip) {
      onComplete();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === 'Enter' || e.key === ' ') && !isHolding && canSkip) {
      e.preventDefault();
      onComplete();
    }
  };

  return (
    <motion.div
      id="sokopos-app-splash"
      role="status"
      aria-live="polite"
      aria-label="Opening SokoPoS"
      tabIndex={0}
      onClick={handleSkip}
      onKeyDown={handleKeyDown}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: prefersReducedMotion ? 0.15 : 0.32, ease: EASE_OUT_EXPO } }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden select-none outline-none bg-gradient-to-br from-[#0b1930] via-[#132c54] to-[#1a3a6b] text-white"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      {/* Subtle radial depth glow behind emblem (compositor-only, non-distracting) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[420px] w-[420px] rounded-full opacity-35 blur-3xl"
        style={{
          background:
            'radial-gradient(circle, rgba(37,99,235,0.55) 0%, rgba(19,44,84,0.18) 52%, transparent 75%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center px-6">
        {/* Animated SokoPoS emblem matching public/sokopos-logo.svg */}
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.84, y: 8 }}
          animate={
            isHolding
              ? { opacity: 0.92, scale: 1, y: 0 }
              : { opacity: 1, scale: 1, y: 0 }
          }
          transition={{
            duration: prefersReducedMotion ? 0.25 : 0.55,
            ease: EASE_OUT_EXPO,
          }}
          className="relative"
        >
          <svg
            viewBox="0 0 128 128"
            className="w-24 h-24 sm:w-28 sm:h-28 drop-shadow-[0_18px_40px_rgba(11,25,48,0.55)]"
            role="img"
            aria-label="SokoPoS logo mark"
          >
            <defs>
              <linearGradient id="appSplashLogoBg" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#2563eb" />
                <stop offset="100%" stopColor="#4338ca" />
              </linearGradient>
              <linearGradient id="appSplashLogoMark" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="100%" stopColor="#e0e7ff" />
              </linearGradient>
            </defs>

            <rect width="128" height="128" rx="30" fill="url(#appSplashLogoBg)" />
            <rect
              x="6"
              y="6"
              width="116"
              height="116"
              rx="25"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.2"
              strokeWidth="2"
            />

            <motion.path
              d="M84 44 C84 35.5 75.5 29 64 29 C52.5 29 44 35.5 44 44 C44 54 54.5 58 70 62 C85.5 66 88 72 88 82 C88 90.5 79.5 97 68 97 C56.5 97 48 90.5 48 82"
              fill="none"
              stroke="url(#appSplashLogoMark)"
              strokeWidth="12.5"
              strokeLinecap="round"
              initial={prefersReducedMotion ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.4 }}
              animate={
                isHolding
                  ? { pathLength: 1, opacity: 0.85 }
                  : { pathLength: 1, opacity: 1 }
              }
              transition={{
                duration: prefersReducedMotion ? 0.2 : 0.72,
                delay: prefersReducedMotion || isHolding ? 0 : 0.12,
                ease: EASE_OUT_EXPO,
              }}
            />

            <motion.circle
              cx="84"
              cy="44"
              r="4.5"
              fill="#10b981"
              style={{ transformOrigin: '84px 44px' }}
              initial={prefersReducedMotion || isHolding ? { scale: 1, opacity: 1 } : { scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{
                duration: prefersReducedMotion ? 0.15 : 0.34,
                delay: prefersReducedMotion || isHolding ? 0 : 0.62,
                ease: EASE_OUT_EXPO,
              }}
            />

            <motion.circle
              cx="48"
              cy="82"
              r="4.5"
              fill="#38bdf8"
              style={{ transformOrigin: '48px 82px' }}
              initial={prefersReducedMotion || isHolding ? { scale: 1, opacity: 1 } : { scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{
                duration: prefersReducedMotion ? 0.15 : 0.34,
                delay: prefersReducedMotion || isHolding ? 0 : 0.72,
                ease: EASE_OUT_EXPO,
              }}
            />
          </svg>
        </motion.div>

        {/* Wordmark reveal */}
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: prefersReducedMotion ? 0.2 : 0.45,
            delay: prefersReducedMotion || isHolding ? 0 : 0.58,
            ease: EASE_OUT_EXPO,
          }}
          className="mt-5 text-center"
        >
          <h1 className="font-display text-3xl sm:text-[34px] font-bold tracking-tight text-white">
            SokoPoS
          </h1>
          <p className="mt-1.5 text-[13px] text-slate-300/90 font-normal tracking-wide">
            {isHolding ? 'Starting terminal' : 'Point of Sale'}
          </p>
        </motion.div>

        {/* Restrained compositor-only hairline progress sweep */}
        <div
          aria-hidden="true"
          className="mt-8 h-[2px] w-28 overflow-hidden rounded-full bg-white/15"
        >
          {isHolding ? (
            <motion.div
              className="h-full w-full origin-left bg-gradient-to-r from-[#38bdf8] via-white to-[#10b981]"
              initial={{ opacity: 0.45, scaleX: 0.25 }}
              animate={{ opacity: 0.9, scaleX: 0.55 }}
              transition={{ duration: 0.6, ease: EASE_OUT_EXPO }}
            />
          ) : (
            <motion.div
              className="h-full w-full origin-left bg-gradient-to-r from-[#38bdf8] via-white to-[#10b981]"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{
                duration: prefersReducedMotion ? 0.35 : 1.35,
                delay: prefersReducedMotion ? 0 : 0.1,
                ease: EASE_OUT_EXPO,
              }}
            />
          )}
        </div>
      </div>
    </motion.div>
  );
};
