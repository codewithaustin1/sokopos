import { useEffect, useState } from 'react';
import { isStandaloneAppMode } from '../utils/appLaunchMode';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type BrowserInstallHint = 'edge' | 'firefox' | 'chrome' | 'safari' | 'desktop';

interface PWAInstallSnapshot {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  browserHint: BrowserInstallHint;
}

const listeners = new Set<() => void>();
let initialized = false;
let state: PWAInstallSnapshot = {
  deferredPrompt: null,
  isInstalled: false,
  isIOS: false,
  browserHint: 'desktop',
};

function detectBrowserEnvironment(): Pick<PWAInstallSnapshot, 'isIOS' | 'browserHint'> {
  if (typeof navigator === 'undefined') {
    return { isIOS: false, browserHint: 'desktop' };
  }
  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  let browserHint: BrowserInstallHint = 'desktop';
  if (ua.includes('edg/')) browserHint = 'edge';
  else if (ua.includes('firefox/')) browserHint = 'firefox';
  else if (ua.includes('chrome/') || ua.includes('crios/')) browserHint = 'chrome';
  else if (ua.includes('safari/')) browserHint = 'safari';
  return { isIOS, browserHint };
}

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Registers global beforeinstallprompt & appinstalled listeners once at app startup
 * so early events and route remounts never drop the native install prompt.
 */
export function initPWAInstallStore(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  const env = detectBrowserEnvironment();
  state = {
    ...state,
    isInstalled: isStandaloneAppMode(),
    isIOS: env.isIOS,
    browserHint: env.browserHint,
  };

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    state = {
      ...state,
      deferredPrompt: e as BeforeInstallPromptEvent,
    };
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    state = {
      ...state,
      isInstalled: true,
      deferredPrompt: null,
    };
    notifyListeners();
  });

  // Keep standalone detection accurate if display mode changes dynamically
  try {
    const media = window.matchMedia?.('(display-mode: standalone)');
    if (media && typeof media.addEventListener === 'function') {
      media.addEventListener('change', (ev) => {
        if (ev.matches && !state.isInstalled) {
          state = {
            ...state,
            isInstalled: true,
            deferredPrompt: null,
          };
          notifyListeners();
        }
      });
    }
  } catch {
    // ignore matchMedia listener errors
  }
}

export async function triggerPWAInstall(): Promise<boolean> {
  const promptEvent = state.deferredPrompt;
  if (!promptEvent) return false;
  await promptEvent.prompt();
  const { outcome } = await promptEvent.userChoice;
  if (outcome === 'accepted') {
    state = {
      ...state,
      isInstalled: true,
      deferredPrompt: null,
    };
    notifyListeners();
    return true;
  }
  state = {
    ...state,
    deferredPrompt: null,
  };
  notifyListeners();
  return false;
}

export function usePWAInstall() {
  initPWAInstallStore();
  const [snapshot, setSnapshot] = useState<PWAInstallSnapshot>(state);

  useEffect(() => {
    const handleUpdate = () => setSnapshot(state);
    listeners.add(handleUpdate);
    // Sync immediately in case an event fired between initial render and effect commit
    setSnapshot(state);
    return () => {
      listeners.delete(handleUpdate);
    };
  }, []);

  return {
    isInstallable: Boolean(snapshot.deferredPrompt),
    isInstalled: snapshot.isInstalled,
    isIOS: snapshot.isIOS,
    browserHint: snapshot.browserHint,
    install: triggerPWAInstall,
  };
}
