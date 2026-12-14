import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { useCachedBrandingAsset } from '../../hooks/useCachedBrandingAsset';
import { parseYouTubeUrl } from '../../utils/youtubeMedia';
import heroKenyanPos from '../../assets/images/hero_kenyan_pos_1794857444336.jpg';

export type AdaptiveMediaKind = 'image' | 'video' | 'youtube';
export type HeroMediaKind = AdaptiveMediaKind;

const VIDEO_EXTENSION_REGEX = /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i;
const VIDEO_FORMAT_HINT_REGEX = /^(mp4|webm|mov|quicktime|m4v|ogv|ogg|video\/)/i;

export function detectAdaptiveMediaKind(
  mediaUrl?: string | null,
  mediaName?: string | null,
  formatHint?: string | null
): AdaptiveMediaKind {
  if (parseYouTubeUrl(mediaUrl)) {
    return 'youtube';
  }
  const hint = String(formatHint || '').trim();
  if (hint && /^youtube/i.test(hint)) {
    return 'youtube';
  }
  if (hint && VIDEO_FORMAT_HINT_REGEX.test(hint)) {
    return 'video';
  }
  const src = String(mediaUrl || '').trim().toLowerCase();
  if (src.startsWith('data:video/') || VIDEO_EXTENSION_REGEX.test(src)) {
    return 'video';
  }
  const name = String(mediaName || '').trim().toLowerCase();
  if (name && VIDEO_EXTENSION_REGEX.test(name)) {
    return 'video';
  }
  return 'image';
}

export const detectHeroMediaKind = detectAdaptiveMediaKind;

export function isRenderableMediaUrl(url?: string | null): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:video/') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  );
}

function isRenderableVideoSource(url?: string | null): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:video/') ||
    trimmed.startsWith('/')
  );
}

export interface AdaptiveMediaFieldProps {
  mediaUrl?: string | null;
  mediaName?: string | null;
  mediaFormat?: string | null;
  fallbackImage?: string;
  fallbackNode?: React.ReactNode;
  alt?: string;
  className?: string;
  mediaClassName?: string;
  maxHeightClass?: string;
  objectFit?: 'contain' | 'cover';
  showVideoControls?: boolean;
  controlsSize?: 'sm' | 'md';
  onMediaError?: () => void;
}

/**
 * Adaptive landing media field accommodating:
 * 1. Transparent-background images (PNG, SVG, WebP) floating cleanly with subtle alpha drop-shadow
 * 2. Opaque photos or UI screenshots with balanced aspect framing
 * 3. Looping showcase videos (MP4, WebM, MOV) with reduced-motion respect and accessible controls
 * 4. Click-to-play YouTube videos & Shorts using thumbnail poster facades and youtube-nocookie.com embeds
 * 5. Optional built-in fallback widget (e.g., interactive simulators or card badges) when unset
 */
export const AdaptiveMediaField: React.FC<AdaptiveMediaFieldProps> = ({
  mediaUrl,
  mediaName,
  mediaFormat,
  fallbackImage,
  fallbackNode,
  alt = 'SokoPoS showcase visual',
  className = '',
  mediaClassName = '',
  maxHeightClass = 'max-h-[430px]',
  objectFit = 'contain',
  showVideoControls = true,
  controlsSize = 'md',
  onMediaError,
}) => {
  const youtubeMedia = parseYouTubeUrl(mediaUrl);
  const hasCustomUrl = Boolean(mediaUrl && isRenderableMediaUrl(mediaUrl));
  const mediaKind = detectAdaptiveMediaKind(mediaUrl, mediaName, mediaFormat);
  const canPlayYoutube = hasCustomUrl && mediaKind === 'youtube' && Boolean(youtubeMedia);
  const canPlayVideo = hasCustomUrl && mediaKind === 'video' && isRenderableVideoSource(mediaUrl);

  const [assetFailed, setAssetFailed] = useState(false);
  const [isYoutubePlaying, setIsYoutubePlaying] = useState(false);
  const [ytPosterSrc, setYtPosterSrc] = useState<string>(() => youtubeMedia?.posterUrl || '');
  const [ytPosterFallbackUsed, setYtPosterFallbackUsed] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [isPlaying, setIsPlaying] = useState(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return true;
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setAssetFailed(false);
    setIsYoutubePlaying(false);
    setYtPosterFallbackUsed(false);
    setYtPosterSrc(youtubeMedia?.posterUrl || '');
  }, [mediaUrl, youtubeMedia?.posterUrl]);

  const resolvedImage = useCachedBrandingAsset(
    canPlayYoutube || canPlayVideo || !hasCustomUrl || assetFailed ? null : mediaUrl,
    fallbackImage || ''
  );

  // When no custom media exists (or failed without a fallback static image) and a built-in component exists, render it
  if ((!hasCustomUrl || assetFailed) && fallbackNode && (!fallbackImage || assetFailed)) {
    return <>{fallbackNode}</>;
  }
  if ((!hasCustomUrl || assetFailed) && !fallbackImage && fallbackNode) {
    return <>{fallbackNode}</>;
  }

  const controlBtnDim = controlsSize === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  const controlIconDim = controlsSize === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const fitClass = objectFit === 'cover' ? 'object-cover w-full h-full' : `w-auto max-w-full ${maxHeightClass} h-auto object-contain`;

  const togglePlayPause = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = videoRef.current;
    if (!el) return;
    const nextMuted = !isMuted;
    el.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  if (canPlayYoutube && !assetFailed && youtubeMedia) {
    const aspectFrameClass = youtubeMedia.isShorts
      ? `aspect-[9/16] w-full max-w-[260px] ${maxHeightClass} mx-auto`
      : `aspect-video w-full ${maxHeightClass}`;

    return (
      <div
        className={`relative w-full flex items-center justify-center bg-transparent ${className}`}
      >
        <div
          onClick={(e) => {
            if (isYoutubePlaying) e.stopPropagation();
          }}
          className={`group/yt relative ${aspectFrameClass} rounded-2xl overflow-hidden bg-slate-950 [filter:drop-shadow(0_18px_32px_rgba(9,13,22,0.16))] ${mediaClassName}`}
        >
          {isYoutubePlaying ? (
            <>
              <iframe
                src={youtubeMedia.embedUrl}
                title={alt}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
                className="w-full h-full border-0 block"
              />
              {showVideoControls && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsYoutubePlaying(false);
                  }}
                  aria-label="Close YouTube video preview"
                  className="absolute top-2.5 right-2.5 inline-flex items-center justify-center w-8 h-8 rounded-full bg-slate-950/75 hover:bg-slate-950/90 text-white opacity-0 group-hover/yt:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsYoutubePlaying(true);
              }}
              aria-label={`Play video: ${alt}`}
              className="relative w-full h-full block cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
            >
              <img
                src={ytPosterSrc || youtubeMedia.posterUrl}
                alt={alt}
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  if (!ytPosterFallbackUsed && e.currentTarget.naturalWidth <= 120) {
                    setYtPosterFallbackUsed(true);
                    setYtPosterSrc(youtubeMedia.fallbackPosterUrl);
                  }
                }}
                onError={() => {
                  if (!ytPosterFallbackUsed) {
                    setYtPosterFallbackUsed(true);
                    setYtPosterSrc(youtubeMedia.fallbackPosterUrl);
                  } else {
                    setAssetFailed(true);
                    onMediaError?.();
                  }
                }}
                className="w-full h-full object-cover block"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/15 transition-opacity duration-200 group-hover/yt:from-black/80 group-hover/yt:via-black/30"
              />
              <span
                aria-hidden="true"
                className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 inline-flex items-center justify-center rounded-full bg-white/95 text-slate-950 shadow-lg transition-transform duration-200 motion-reduce:transition-none motion-reduce:transform-none group-hover/yt:scale-105 ${
                  controlsSize === 'sm' ? 'w-11 h-11' : 'w-14 h-14 sm:w-16 sm:h-16'
                }`}
              >
                <Play
                  className={`${
                    controlsSize === 'sm' ? 'w-4 h-4' : 'w-6 h-6'
                  } translate-x-0.5 fill-current`}
                />
              </span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (canPlayVideo && !assetFailed && mediaUrl) {
    return (
      <div
        className={`relative w-full flex items-center justify-center bg-transparent ${className}`}
      >
        <div className="group/video relative inline-flex items-center justify-center max-w-full w-full">
          <video
            ref={videoRef}
            src={mediaUrl}
            poster={fallbackImage || undefined}
            autoPlay={isPlaying}
            loop
            muted={isMuted}
            playsInline
            preload="metadata"
            aria-label={alt}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onError={() => {
              setAssetFailed(true);
              onMediaError?.();
            }}
            className={`block ${fitClass} rounded-2xl bg-transparent [filter:drop-shadow(0_18px_32px_rgba(9,13,22,0.14))] ${mediaClassName}`}
          />

          {showVideoControls && (
            <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 opacity-85 group-hover/video:opacity-100 focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause showcase video' : 'Play showcase video'}
                className={`inline-flex items-center justify-center ${controlBtnDim} rounded-full bg-slate-950/75 hover:bg-slate-950/90 text-white backdrop-blur-xs transition cursor-pointer focus-visible:outline-2 focus-visible:outline-white`}
              >
                {isPlaying ? <Pause className={controlIconDim} /> : <Play className={controlIconDim} />}
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Unmute showcase video' : 'Mute showcase video'}
                className={`inline-flex items-center justify-center ${controlBtnDim} rounded-full bg-slate-950/75 hover:bg-slate-950/90 text-white backdrop-blur-xs transition cursor-pointer focus-visible:outline-2 focus-visible:outline-white`}
              >
                {isMuted ? <VolumeX className={controlIconDim} /> : <Volume2 className={controlIconDim} />}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const finalSrc = resolvedImage.src || fallbackImage || '';
  if (!finalSrc) {
    return fallbackNode ? <>{fallbackNode}</> : null;
  }

  return (
    <div
      className={`relative w-full flex items-center justify-center bg-transparent ${className}`}
    >
      <img
        src={finalSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => {
          resolvedImage.handleImageError();
          setAssetFailed(true);
          onMediaError?.();
        }}
        className={`block ${fitClass} rounded-2xl bg-transparent [filter:drop-shadow(0_18px_32px_rgba(9,13,22,0.12))] ${mediaClassName}`}
      />
    </div>
  );
};

export interface HeroMediaFieldProps {
  mediaUrl?: string | null;
  mediaName?: string | null;
  mediaFormat?: string | null;
  fallbackImage?: string;
  alt?: string;
  className?: string;
  maxHeightClass?: string;
  showVideoControls?: boolean;
  onMediaError?: () => void;
}

export const HeroMediaField: React.FC<HeroMediaFieldProps> = ({
  fallbackImage = heroKenyanPos,
  alt = 'SokoPoS checkout showcase',
  ...rest
}) => {
  return <AdaptiveMediaField fallbackImage={fallbackImage} alt={alt} {...rest} />;
};
