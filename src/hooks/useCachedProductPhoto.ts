import { useCallback, useEffect, useState } from 'react';
import {
  getSynchronouslyCachedProductPhotoUrl,
  isCdnHttpsUrl,
  isExpiredSignedUrl,
  resolveProductPhotoForDisplay,
} from '../lib/r2StorageService';

export interface CachedProductPhotoState {
  src: string | null;
  cachedOffline: boolean;
  isLoading: boolean;
  failed: boolean;
  handleImageError: () => void;
}

/**
 * Resolves a product SKU photo URL through the in-memory ObjectURL pool and Browser Cache API
 * (`sokopos-product-photos-v1`), returning `null` cleanly whenever the SKU has no photo,
 * the terminal is offline without a cached copy, or the CDN fetch fails—so the UI renders
 * the Category Color Monogram fallback with zero broken <img> frames.
 */
export function useCachedProductPhoto(cdnUrl?: string | null): CachedProductPhotoState {
  const validUrl =
    isCdnHttpsUrl(cdnUrl) && !isExpiredSignedUrl(cdnUrl) ? cdnUrl.trim() : null;
  const syncObjUrl = validUrl ? getSynchronouslyCachedProductPhotoUrl(validUrl) : null;

  const [state, setState] = useState<{
    src: string | null;
    cachedOffline: boolean;
    isLoading: boolean;
    failed: boolean;
  }>(() => ({
    src: syncObjUrl,
    cachedOffline: Boolean(syncObjUrl),
    isLoading: Boolean(validUrl && !syncObjUrl),
    failed: false,
  }));

  useEffect(() => {
    let cancelled = false;

    if (!validUrl) {
      setState({
        src: null,
        cachedOffline: false,
        isLoading: false,
        failed: false,
      });
      return;
    }

    const immediateObjUrl = getSynchronouslyCachedProductPhotoUrl(validUrl);
    if (immediateObjUrl) {
      setState({
        src: immediateObjUrl,
        cachedOffline: true,
        isLoading: false,
        failed: false,
      });
      return;
    }

    setState({
      src: null,
      cachedOffline: false,
      isLoading: true,
      failed: false,
    });

    resolveProductPhotoForDisplay(validUrl).then((resolved) => {
      if (cancelled) return;
      setState({
        src: resolved.src,
        cachedOffline: resolved.cachedOffline,
        isLoading: false,
        failed: resolved.src === null,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [validUrl]);

  const handleImageError = useCallback(() => {
    setState((prev) => {
      if (prev.src === null && prev.failed) return prev;
      return {
        src: null,
        cachedOffline: false,
        isLoading: false,
        failed: true,
      };
    });
  }, []);

  return {
    src: state.src,
    cachedOffline: state.cachedOffline,
    isLoading: state.isLoading,
    failed: state.failed,
    handleImageError,
  };
}
