const APP_LAUNCH_MODE_KEY = 'sokopos_app_launch_mode';
const APP_SPLASH_DONE_KEY = 'sokopos_app_splash_done';

function readSessionFlag(key: string): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeSessionFlag(key: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(key, '1');
    }
  } catch {
    // Ignore storage errors in restricted webviews
  }
}

/**
 * Checks whether the current window is running in an installed standalone
 * PWA, iOS Home Screen app, or Android Trusted Web Activity (TWA).
 */
export function isStandaloneAppMode(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    if (window.matchMedia?.('(display-mode: standalone)')?.matches) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors
  }

  if ((window.navigator as unknown as { standalone?: boolean }).standalone === true) {
    return true;
  }

  if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
    return true;
  }

  return false;
}

/**
 * Single source of truth for branching the installed app launch experience
 * from the regular web browser. Combines standalone display mode, iOS
 * standalone flag, Android TWA referrer, and the manifest start_url query
 * flag (`?source=pwa`) persisted for the active session.
 */
export function isInstalledAppLaunch(): boolean {
  if (typeof window === 'undefined') return false;

  if (isStandaloneAppMode()) {
    writeSessionFlag(APP_LAUNCH_MODE_KEY);
    return true;
  }

  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('source') === 'pwa') {
      writeSessionFlag(APP_LAUNCH_MODE_KEY);
      params.delete('source');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
      return true;
    }
  } catch {
    // Ignore URL parsing or history errors
  }

  return readSessionFlag(APP_LAUNCH_MODE_KEY);
}

export function hasAppSplashCompleted(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(APP_SPLASH_DONE_KEY) === '1') {
      return true;
    }
  } catch {
    // Ignore storage errors in restricted webviews
  }
  return readSessionFlag(APP_SPLASH_DONE_KEY);
}

export function markAppSplashCompleted(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(APP_SPLASH_DONE_KEY, '1');
    }
  } catch {
    // Ignore storage errors in restricted webviews
  }
  writeSessionFlag(APP_SPLASH_DONE_KEY);
}
