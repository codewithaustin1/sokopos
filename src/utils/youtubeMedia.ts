/**
 * Shared YouTube URL parsing and thumbnail verification utilities for landing media slots.
 */

export interface ParsedYouTubeMedia {
  videoId: string;
  isShorts: boolean;
  canonicalWatchUrl: string;
  embedUrl: string;
  posterUrl: string;
  fallbackPosterUrl: string;
  formatLabel: 'YouTube' | 'YouTube Shorts';
}

const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);

export function isYouTubeHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return YOUTUBE_HOSTS.has(normalized);
}

export function parseYouTubeUrl(rawUrl?: string | null): ParsedYouTubeMedia | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.toLowerCase();
  if (!isYouTubeHostname(host)) return null;

  const pathSegments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  let videoId: string | null = null;
  let isShorts = false;

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    videoId = pathSegments[0] || null;
  } else {
    const first = (pathSegments[0] || '').toLowerCase();
    if (first === 'watch' || pathSegments.length === 0) {
      videoId = parsed.searchParams.get('v');
    } else if (first === 'shorts') {
      videoId = pathSegments[1] || null;
      isShorts = true;
    } else if (first === 'live' || first === 'embed' || first === 'v') {
      videoId = pathSegments[1] || null;
    } else if (parsed.searchParams.get('v')) {
      videoId = parsed.searchParams.get('v');
    }
  }

  if (!videoId || !YOUTUBE_VIDEO_ID_REGEX.test(videoId)) {
    return null;
  }

  return {
    videoId,
    isShorts,
    canonicalWatchUrl: isShorts
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
    posterUrl: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    fallbackPosterUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    formatLabel: isShorts ? 'YouTube Shorts' : 'YouTube',
  };
}

export function isYouTubeUrl(rawUrl?: string | null): boolean {
  return parseYouTubeUrl(rawUrl) !== null;
}

function loadThumbnailCandidate(
  src: string,
  timeoutMs: number
): Promise<{ ok: boolean; width: number; height: number }> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve({ ok: true, width: 1280, height: 720 });
      return;
    }
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    let settled = false;

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, width: 0, height: 0 });
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      // YouTube returns a 120x90 grey placeholder when a thumbnail size or video ID is missing
      if (w <= 120 || h <= 90) {
        resolve({ ok: false, width: w, height: h });
        return;
      }
      resolve({ ok: true, width: w, height: h });
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({ ok: false, width: 0, height: 0 });
    };

    img.src = src;
  });
}

export async function probeYouTubePoster(
  parsed: ParsedYouTubeMedia,
  timeoutMs = 8000
): Promise<{
  valid: boolean;
  width: number;
  height: number;
  aspectRatio: number;
  posterUrl: string;
  error?: string;
}> {
  const maxRes = await loadThumbnailCandidate(parsed.posterUrl, timeoutMs);
  if (maxRes.ok) {
    const width = parsed.isShorts ? 720 : Math.max(1280, maxRes.width);
    const height = parsed.isShorts ? 1280 : Math.max(720, maxRes.height);
    return {
      valid: true,
      width,
      height,
      aspectRatio: width / height,
      posterUrl: parsed.posterUrl,
    };
  }

  const hqRes = await loadThumbnailCandidate(parsed.fallbackPosterUrl, timeoutMs);
  if (hqRes.ok) {
    const width = parsed.isShorts ? 720 : 1280;
    const height = parsed.isShorts ? 1280 : 720;
    return {
      valid: true,
      width,
      height,
      aspectRatio: width / height,
      posterUrl: parsed.fallbackPosterUrl,
    };
  }

  return {
    valid: false,
    width: 0,
    height: 0,
    aspectRatio: 0,
    posterUrl: parsed.fallbackPosterUrl,
    error: 'Could not verify YouTube video thumbnail. Check that the video is public or unlisted and the link is valid.',
  };
}
