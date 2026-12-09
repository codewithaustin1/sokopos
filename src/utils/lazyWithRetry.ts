import React, { Component, ComponentType, LazyExoticComponent, ReactNode, lazy } from 'react';

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === 'string'
      ? err
      : err instanceof Error
      ? `${err.name}: ${err.message}`
      : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('loading chunk') ||
    lower.includes('loading css chunk') ||
    lower.includes('chunkloaderror')
  );
}

export function isStaleReactHookMismatchError(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === 'string'
      ? err
      : err instanceof Error
      ? `${err.name}: ${err.message}`
      : String(err);
  const lower = msg.toLowerCase();
  return (
    lower.includes('invalid hook call') ||
    /cannot read properties of null \(reading ['"]use(state|effect|context|ref|memo|callback|reducer|layouteffect|id)['"]\)/.test(
      lower
    )
  );
}

const CHUNK_RELOAD_GUARD_KEY = 'sokopos_chunk_reload_at';

export function triggerGuardedPageReload(reason?: unknown): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0');
    if (!Number.isFinite(lastReload) || Date.now() - lastReload > 15_000) {
      sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
      console.warn('[SokoPoS] Recovering from stale module chunk via reload:', reason);
      window.location.reload();
      return true;
    }
  } catch {
    // Ignore storage restrictions
  }
  return false;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Wraps React.lazy with automatic transient-network retries so brief dev-server restarts,
 * connection blips, or Vite pre-bundle invalidations do not crash the React tree.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  maxRetries = 5
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err) || attempt === maxRetries) {
          throw err;
        }
        await wait(250 * Math.pow(2, attempt));
      }
    }
    throw lastError;
  });
}

interface SilentBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface SilentBoundaryState {
  hasError: boolean;
}

/**
 * Isolates non-critical background overlays & banners so a single failed optional chunk
 * never tears down the primary POS checkout screen.
 */
export class SilentLazyBoundary extends Component<SilentBoundaryProps, SilentBoundaryState> {
  public state: SilentBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): SilentBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error) {
    if (isChunkLoadError(error) || isStaleReactHookMismatchError(error)) {
      if (triggerGuardedPageReload(error?.message || error)) {
        return;
      }
    }
    console.warn('[SokoPoS] Isolated optional module error:', error?.message || error);
  }

  public render() {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}
