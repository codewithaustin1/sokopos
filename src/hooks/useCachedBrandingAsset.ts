import { useCallback, useEffect, useState } from 'react';
import {
  getSynchronouslyCachedObjectUrl,
  isBrandingUrlFailed,
  isCdnHttpsUrl,
  isExpiredSignedUrl,
  isLegacyDataUri,
  markBrandingUrlFailed,
  resolveBrandingAssetForDisplay,
} from '../lib/r2StorageService';

export interface CachedBrandingAssetState {
  src: string;
  source: 'cache' | 'cdn' | 'static' | 'legacy_inline';
  cachedOffline: boolean;
  hasCustomUrl: boolean;
  cdnFailed: boolean;
  handleImageError: () => void;
}

/**
 * Resolves a branding CDN URL through the in-memory ObjectURL map, localStorage/IndexedDB URL cache,
 * and Browser Cache API, falling back to the bundled static asset whenever offline or if CDN fetch fails.
 */
export function useCachedBrandingAsset(
  cdnUrl: string | null | undefined,
  fallbackStaticUrl: string
): CachedBrandingAssetState {
  const isLegacyInline = isLegacyDataUri(cdnUrl);
  const validCdnUrl =
    isCdnHttpsUrl(cdnUrl) && !isExpiredSignedUrl(cdnUrl) ? cdnUrl : null;
  const syncObjUrl = validCdnUrl ? getSynchronouslyCachedObjectUrl(validCdnUrl) : null;
  const knownFailed = validCdnUrl ? isBrandingUrlFailed(validCdnUrl) : false;

  const [state, setState] = useState<{
    src: string;
    source: 'cache' | 'cdn' | 'static' | 'legacy_inline';
    cachedOffline: boolean;
    cdnFailed: boolean;
  }>(() => ({
    src: isLegacyInline
      ? String(cdnUrl)
      : knownFailed
      ? fallbackStaticUrl
      : syncObjUrl || validCdnUrl || fallbackStaticUrl,
    source: isLegacyInline
      ? 'legacy_inline'
      : knownFailed
      ? 'static'
      : syncObjUrl
      ? 'cache'
      : validCdnUrl
      ? 'cdn'
      : 'static',
    cachedOffline: Boolean(syncObjUrl || isLegacyInline),
    cdnFailed: knownFailed,
  }));

  useEffect(() => {
    let cancelled = false;
    if (isLegacyInline && cdnUrl) {
      setState({
        src: cdnUrl,
        source: 'legacy_inline',
        cachedOffline: true,
        cdnFailed: false,
      });
      return;
    }
    if (!validCdnUrl) {
      setState({
        src: fallbackStaticUrl,
        source: 'static',
        cachedOffline: false,
        cdnFailed: false,
      });
      return;
    }

    if (isBrandingUrlFailed(validCdnUrl)) {
      setState({
        src: fallbackStaticUrl,
        source: 'static',
        cachedOffline: false,
        cdnFailed: true,
      });
      return;
    }

    const immediateObjUrl = getSynchronouslyCachedObjectUrl(validCdnUrl);
    if (immediateObjUrl) {
      setState({
        src: immediateObjUrl,
        source: 'cache',
        cachedOffline: true,
        cdnFailed: false,
      });
    }

    resolveBrandingAssetForDisplay(validCdnUrl, fallbackStaticUrl).then((resolved) => {
      if (cancelled) return;
      setState({
        src: resolved.src,
        source: resolved.source,
        cachedOffline: resolved.cachedOffline,
        cdnFailed: resolved.source === 'static',
      });
    });

    return () => {
      cancelled = true;
    };
  }, [validCdnUrl, isLegacyInline, cdnUrl, fallbackStaticUrl]);

  const handleImageError = useCallback(() => {
    if (validCdnUrl) {
      markBrandingUrlFailed(validCdnUrl);
    }
    setState((prev) => {
      if (prev.src === fallbackStaticUrl) return prev;
      return {
        src: fallbackStaticUrl,
        source: 'static',
        cachedOffline: false,
        cdnFailed: Boolean(validCdnUrl || isLegacyInline),
      };
    });
  }, [fallbackStaticUrl, validCdnUrl, isLegacyInline]);

  return {
    src: state.src,
    source: state.source,
    cachedOffline: state.cachedOffline,
    hasCustomUrl: Boolean(validCdnUrl || isLegacyInline),
    cdnFailed: state.cdnFailed,
    handleImageError,
  };
}
