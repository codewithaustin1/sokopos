import React, { useCallback, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { hasAppSplashCompleted, markAppSplashCompleted } from '../../utils/appLaunchMode';
import { AppLogoRevealSplash } from './AppLogoRevealSplash';
import { AppLoginCard } from './AppLoginCard';

interface AppLaunchExperienceProps {
  isAuthLoading: boolean;
  onLoginSuccess: () => void;
}

/**
 * Installed-app entry flow:
 * 1. Holds a deep-navy backdrop while Firebase auth state resolves on cold launch.
 * 2. If signed out and not yet played in this session, plays the animated logo reveal once.
 * 3. Smoothly transitions into the focused light login card (and stays there after sign-out).
 */
export const AppLaunchExperience: React.FC<AppLaunchExperienceProps> = ({
  isAuthLoading,
  onLoginSuccess,
}) => {
  const [splashDone, setSplashDone] = useState<boolean>(() => hasAppSplashCompleted());

  const handleSplashComplete = useCallback(() => {
    markAppSplashCompleted();
    setSplashDone(true);
  }, []);

  const showSplash = !splashDone;

  return (
    <div className="relative min-h-screen w-screen overflow-hidden bg-[#0b1930] font-sans">
      <AnimatePresence mode="wait">
        {showSplash ? (
          <AppLogoRevealSplash
            key="app-splash"
            isHolding={isAuthLoading}
            onComplete={handleSplashComplete}
          />
        ) : (
          <AppLoginCard key="app-login" onLoginSuccess={onLoginSuccess} />
        )}
      </AnimatePresence>
    </div>
  );
};
