import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useCachedBrandingAsset } from '../../hooks/useCachedBrandingAsset';
import heroKenyanPos from '../../assets/images/hero_kenyan_pos_1794857444336.jpg';

export type HeroMediaKind = 'image' | 'video';

const VIDEO_EXTENSION_REGEX = /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i;
const VIDEO_FORMAT_HINT_REGEX = /^(mp4|webm|mov|quicktime|m4v|ogv|ogg|video\/)/i;

export function detectHeroMediaKind(
  mediaUrl?: string | null,
  mediaName?: string | null,
  formatHint?: string | null
): HeroMediaKind {
  const hint = String(formatHint || '').trim();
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

/**
 * Adaptive landing Hero media field designed to accommodate:
 * 1. Transparent-background images (PNG, SVG, WebP) floating natively over gradients with alpha drop-shadow
 * 2. Opaque photos or UI screenshots with balanced aspect containment and soft radius framing
 * 3. Looping showcase videos (MP4, WebM, MOV) with reduced-motion respect and accessible controls
 */
export const HeroMediaField: React.FC<HeroMediaFieldProps> = ({
  mediaUrl,
  mediaName,
  mediaFormat,
  fallbackImage = heroKenyanPos,
  alt = 'SokoPoS checkout showcase',
  className = '',
  maxHeightClass = 'max-h-[430px]',
  showVideoControls = true,
  onMediaError,
}) => {
  const mediaKind = detectHeroMediaKind(mediaUrl, mediaName, mediaFormat);
  const canPlayVideo = mediaKind === 'video' && isRenderableVideoSource(mediaUrl);

  const [videoFailed, setVideoFailed] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [isPlaying, setIsPlaying] = useState(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return true;
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setVideoFailed(false);
  }, [mediaUrl]);

  const resolvedImage = useCachedBrandingAsset(
    canPlayVideo && !videoFailed ? null : mediaUrl,
    fallbackImage
  );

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

  if (canPlayVideo && !videoFailed && mediaUrl) {
    return (
      <div
        className={`relative w-full flex items-center justify-center bg-transparent ${className}`}
      >
        <div className="group/video relative inline-flex items-center justify-center max-w-full">
          <video
            ref={videoRef}
            src={mediaUrl}
            poster={fallbackImage}
            autoPlay={isPlaying}
            loop
            muted={isMuted}
            playsInline
            preload="metadata"
            aria-label={alt}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onError={() => {
              setVideoFailed(true);
              onMediaError?.();
            }}
            className={`block w-auto max-w-full ${maxHeightClass} h-auto object-contain rounded-2xl bg-transparent [filter:drop-shadow(0_22px_36px_rgba(9,13,22,0.16))]`}
          />

          {showVideoControls && (
            <div className="absolute bottom-3 right-3 flex items-center gap-1.5 opacity-85 group-hover/video:opacity-100 focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause showcase video' : 'Play showcase video'}
                className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-slate-950/75 hover:bg-slate-950/90 text-white backdrop-blur-xs transition cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Unmute showcase video' : 'Mute showcase video'}
                className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-slate-950/75 hover:bg-slate-950/90 text-white backdrop-blur-xs transition cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full flex items-center justify-center bg-transparent ${className}`}
    >
      <img
        src={resolvedImage.src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => {
          resolvedImage.handleImageError();
          onMediaError?.();
        }}
        className={`block w-auto max-w-full ${maxHeightClass} h-auto object-contain rounded-2xl bg-transparent [filter:drop-shadow(0_22px_36px_rgba(9,13,22,0.14))]`}
      />
    </div>
  );
};
