const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'sms:', 'tel:']);

export function sanitizeSafeExternalUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export async function copyUrlToClipboard(url: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely opens an external URL without calling window.open(), avoiding silent
 * popup blocking on Safari iOS and installed standalone PWAs. Validates the
 * URL protocol against an explicit allowlist before dispatching navigation.
 */
export function openSafeExternalUrl(rawUrl: string): boolean {
  const safeHref = sanitizeSafeExternalUrl(rawUrl);
  if (!safeHref || typeof document === 'undefined') {
    return false;
  }

  const parsed = new URL(safeHref);
  const anchor = document.createElement('a');
  anchor.href = safeHref;

  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  }

  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
    return true;
  } catch {
    return false;
  } finally {
    anchor.remove();
  }
}

export function isLikelyStandaloneOrIos(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    Boolean(nav.standalone) ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  return isStandalone || isIos;
}
