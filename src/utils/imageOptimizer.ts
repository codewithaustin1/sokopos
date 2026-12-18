/**
 * Image validation, inspection, and optimization utility for platform branding assets.
 * Enforces format safety, file size bounds, natural dimension inspection, and Firestore-safe payload sizes.
 */

import { BrandingSlotId } from '../types';
import {
  getBrandingSlotDocId,
  getBuiltinSectionDefinition,
  isValidSectionSlotId,
} from '../config/landingSectionRegistry';
import {
  isYouTubeHostname,
  parseYouTubeUrl,
  probeYouTubePoster,
} from './youtubeMedia';

export interface BrandingSlotSpec {
  slotId: BrandingSlotId;
  docId: string;
  label: string;
  recommendedDimensions: string;
  aspectRatioLabel: string;
  recommendedHint: string;
  maxWidth: number;
  maxHeight: number;
  quality: number;
  outputFormat: 'auto' | 'image/png' | 'image/jpeg' | 'image/webp';
  maxFileBytes: number;
  allowIco: boolean;
  allowVideo?: boolean;
  maxVideoBytes?: number;
  accept: string;
  formatsLabel: string;
}

export const BRANDING_SLOT_SPECS: Record<string, BrandingSlotSpec> = {
  logo: {
    slotId: 'logo',
    docId: 'branding_logo',
    label: 'platform logo',
    recommendedDimensions: '400 × 100 px',
    aspectRatioLabel: '4:1 or 1:1',
    recommendedHint: 'Recommended: 400 × 100 px (4:1 horizontal) or 512 × 512 px (1:1 mark)',
    maxWidth: 800,
    maxHeight: 400,
    quality: 0.94,
    outputFormat: 'image/png',
    maxFileBytes: 2 * 1024 * 1024,
    allowIco: false,
    accept: 'image/png,image/svg+xml,image/webp,image/jpeg',
    formatsLabel: 'PNG, SVG, WebP, JPG · Max 2 MB',
  },
  favicon: {
    slotId: 'favicon',
    docId: 'branding_favicon',
    label: 'favicon',
    recommendedDimensions: '128 × 128 px',
    aspectRatioLabel: '1:1',
    recommendedHint: 'Recommended: 64 × 64 px or 128 × 128 px (1:1 square)',
    maxWidth: 128,
    maxHeight: 128,
    quality: 0.94,
    outputFormat: 'image/png',
    maxFileBytes: 2 * 1024 * 1024,
    allowIco: true,
    accept: 'image/png,image/x-icon,image/vnd.microsoft.icon,image/svg+xml,image/webp,image/jpeg,.ico',
    formatsLabel: 'PNG, ICO, SVG, WebP · Max 2 MB',
  },
  hero: {
    slotId: 'hero',
    docId: 'branding_hero',
    label: 'hero showcase media',
    recommendedDimensions: 'Transparent PNG/SVG, 16:9 image, or MP4/WebM',
    aspectRatioLabel: 'Flexible',
    recommendedHint: 'Transparent PNG/SVG/WebP cutout, landscape image (1920 × 1080 px), or looping MP4/WebM video',
    maxWidth: 1920,
    maxHeight: 1080,
    quality: 0.85,
    outputFormat: 'auto',
    maxFileBytes: 5 * 1024 * 1024,
    allowIco: false,
    allowVideo: true,
    maxVideoBytes: 25 * 1024 * 1024,
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov',
    formatsLabel: 'PNG (transparent), WebP, SVG, JPG · 5 MB | MP4, WebM · 25 MB',
  },
  industry_retail: {
    slotId: 'industry_retail',
    docId: 'branding_industry_retail',
    label: 'Retail card photo',
    recommendedDimensions: '1200 × 900 px',
    aspectRatioLabel: '4:3',
    recommendedHint: 'Recommended: 1200 × 900 px (4:3 landscape)',
    maxWidth: 1200,
    maxHeight: 900,
    quality: 0.84,
    outputFormat: 'auto',
    maxFileBytes: 5 * 1024 * 1024,
    allowIco: false,
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
    formatsLabel: 'PNG, JPG, WebP · Max 5 MB',
  },
  industry_bars: {
    slotId: 'industry_bars',
    docId: 'branding_industry_bars',
    label: 'Bars card photo',
    recommendedDimensions: '1200 × 900 px',
    aspectRatioLabel: '4:3',
    recommendedHint: 'Recommended: 1200 × 900 px (4:3 landscape)',
    maxWidth: 1200,
    maxHeight: 900,
    quality: 0.84,
    outputFormat: 'auto',
    maxFileBytes: 5 * 1024 * 1024,
    allowIco: false,
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
    formatsLabel: 'PNG, JPG, WebP · Max 5 MB',
  },
  industry_supermarkets: {
    slotId: 'industry_supermarkets',
    docId: 'branding_industry_supermarkets',
    label: 'Supermarkets card photo',
    recommendedDimensions: '1200 × 900 px',
    aspectRatioLabel: '4:3',
    recommendedHint: 'Recommended: 1200 × 900 px (4:3 landscape)',
    maxWidth: 1200,
    maxHeight: 900,
    quality: 0.84,
    outputFormat: 'auto',
    maxFileBytes: 5 * 1024 * 1024,
    allowIco: false,
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
    formatsLabel: 'PNG, JPG, WebP · Max 5 MB',
  },
  industry_pharmacies: {
    slotId: 'industry_pharmacies',
    docId: 'branding_industry_pharmacies',
    label: 'Pharmacies card photo',
    recommendedDimensions: '1200 × 900 px',
    aspectRatioLabel: '4:3',
    recommendedHint: 'Recommended: 1200 × 900 px (4:3 landscape)',
    maxWidth: 1200,
    maxHeight: 900,
    quality: 0.84,
    outputFormat: 'auto',
    maxFileBytes: 5 * 1024 * 1024,
    allowIco: false,
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
    formatsLabel: 'PNG, JPG, WebP · Max 5 MB',
  },
  partner_logo: {
    slotId: 'partner_logo',
    docId: 'branding_partner_logo',
    label: 'partner logo',
    recommendedDimensions: '256 × 256 px or SVG',
    aspectRatioLabel: '1:1 or flexible',
    recommendedHint: 'Crisp transparent PNG, vector SVG, or high-resolution WebP/JPG logo',
    maxWidth: 512,
    maxHeight: 512,
    quality: 0.96,
    outputFormat: 'auto',
    maxFileBytes: 3 * 1024 * 1024,
    allowIco: false,
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml',
    formatsLabel: 'PNG, SVG, WebP, JPG · Max 3 MB',
  },
};

export function getBrandingSlotSpec(slotId: BrandingSlotId): BrandingSlotSpec {
  if (BRANDING_SLOT_SPECS[slotId]) {
    return BRANDING_SLOT_SPECS[slotId];
  }
  const sectionDef = getBuiltinSectionDefinition(slotId);
  const label = sectionDef?.title || (isValidSectionSlotId(slotId) ? slotId.replace(/^section_/, '').replace(/_/g, ' ') : 'landing section media');
  return {
    slotId,
    docId: getBrandingSlotDocId(slotId),
    label,
    recommendedDimensions: 'Transparent PNG/SVG, 16:10 image, or MP4/WebM',
    aspectRatioLabel: 'Flexible',
    recommendedHint:
      sectionDef?.recommendedHint ||
      'Transparent PNG/SVG/WebP cutout, landscape photo/screenshot (max 1920 × 1080 px), or looping MP4/WebM video',
    maxWidth: 1920,
    maxHeight: 1080,
    quality: 0.85,
    outputFormat: 'auto',
    maxFileBytes: 5 * 1024 * 1024,
    allowIco: false,
    allowVideo: true,
    maxVideoBytes: 25 * 1024 * 1024,
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov',
    formatsLabel: 'PNG (transparent), WebP, SVG, JPG · 5 MB | MP4, WebM · 25 MB',
  };
}

export interface BrandingFileValidationOptions {
  allowIco?: boolean;
  allowVideo?: boolean;
  maxBytes?: number;
  maxVideoBytes?: number;
  label?: string;
}

export interface BrandingFileValidationResult {
  valid: boolean;
  error?: string;
  extension?: string;
  formatLabel?: string;
  mediaKind?: 'image' | 'video';
}

export interface InspectedImageAsset {
  valid: boolean;
  width: number;
  height: number;
  aspectRatio: number;
  format?: string;
  mediaKind?: 'image' | 'video' | 'youtube';
  error?: string;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

const ALLOWED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const ALLOWED_ICO_MIME_TYPES = new Set([
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/ico',
  'application/octet-stream',
]);

export function detectBrandingMediaKind(
  src?: string | null,
  fallbackName?: string | null,
  declaredFormat?: string | null
): 'image' | 'video' | 'youtube' {
  if (parseYouTubeUrl(src)) {
    return 'youtube';
  }
  const hint = (declaredFormat || '').trim().toLowerCase();
  if (hint.startsWith('youtube')) return 'youtube';
  if (/^(mp4|webm|mov|m4v|ogv|ogg|quicktime|video\/)/.test(hint)) return 'video';
  const lower = (src || '').trim().toLowerCase();
  const lowerName = (fallbackName || '').trim().toLowerCase();
  if (
    lower.startsWith('data:video/') ||
    /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(lower) ||
    /\.(mp4|webm|mov|m4v|ogv|ogg)$/i.test(lowerName)
  ) {
    return 'video';
  }
  return 'image';
}

export function detectImageFormatLabel(src: string, fallbackName?: string | null): string {
  const yt = parseYouTubeUrl(src);
  if (yt) return yt.formatLabel;
  const lower = (src || '').toLowerCase();
  const lowerName = (fallbackName || '').toLowerCase();
  if (lower.startsWith('data:video/mp4') || /\.mp4(\?|#|$)/i.test(lower) || lowerName.endsWith('.mp4')) {
    return 'MP4';
  }
  if (lower.startsWith('data:video/webm') || /\.webm(\?|#|$)/i.test(lower) || lowerName.endsWith('.webm')) {
    return 'WebM';
  }
  if (lower.startsWith('data:video/quicktime') || /\.mov(\?|#|$)/i.test(lower) || lowerName.endsWith('.mov')) {
    return 'MOV';
  }
  if (lower.startsWith('data:image/svg+xml') || lowerName.endsWith('.svg')) return 'SVG';
  if (lower.startsWith('data:image/png') || lowerName.endsWith('.png')) return 'PNG';
  if (lower.startsWith('data:image/webp') || lowerName.endsWith('.webp')) return 'WebP';
  if (
    lower.startsWith('data:image/jpeg') ||
    lower.startsWith('data:image/jpg') ||
    /\.(jpe?g)(\?|$)/i.test(lower) ||
    /\.(jpe?g)$/i.test(lowerName)
  ) {
    return 'JPG';
  }
  if (
    lower.startsWith('data:image/x-icon') ||
    lower.startsWith('data:image/vnd.microsoft.icon') ||
    lower.endsWith('.ico') ||
    lowerName.endsWith('.ico')
  ) {
    return 'ICO';
  }
  if (/\.png(\?|$)/i.test(lower)) return 'PNG';
  if (/\.webp(\?|$)/i.test(lower)) return 'WebP';
  if (/\.svg(\?|$)/i.test(lower)) return 'SVG';
  return 'Image';
}

export function validateBrandingAssetUrl(
  rawUrl: string,
  options: { allowDataUri?: boolean; allowVideo?: boolean } = {}
): { valid: boolean; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: options.allowVideo
        ? 'Enter an https:// image or video URL to verify and apply.'
        : 'Enter an https:// image URL to verify and apply.',
    };
  }
  if (trimmed.length > 2048) {
    return { valid: false, error: 'Asset URL exceeds the 2,048-character limit.' };
  }
  if (trimmed.startsWith('data:image/')) {
    if (!options.allowDataUri) {
      return {
        valid: false,
        error: 'Inline Base64 data: URLs are not stored in Firestore. Upload a file to host on Cloudflare R2 CDN or paste an https:// URL.',
      };
    }
    if (!/^data:image\/(png|jpeg|jpg|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i.test(trimmed)) {
      return { valid: false, error: 'Data URL must be a PNG, JPG, WebP, SVG, or ICO image.' };
    }
    return { valid: true };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'URL must use https:// for CDN and PWA security.' };
    }
    if (isYouTubeHostname(parsed.hostname)) {
      if (!options.allowVideo) {
        return {
          valid: false,
          error: 'YouTube video links are only supported in Hero and Landing Section media slots.',
        };
      }
      if (!parseYouTubeUrl(trimmed)) {
        return {
          valid: false,
          error: 'Enter a valid YouTube video link (watch, youtu.be, Shorts, or embed URL with a video ID).',
        };
      }
    }
    return { valid: true };
  } catch {
    return {
      valid: false,
      error: options.allowVideo
        ? 'Enter a valid https:// image, video, or YouTube URL.'
        : 'Enter a valid https:// image URL.',
    };
  }
}

export function validateBrandingAssetFile(
  file: File,
  options: BrandingFileValidationOptions = {}
): BrandingFileValidationResult {
  const {
    allowIco = false,
    allowVideo = false,
    maxBytes = 2 * 1024 * 1024,
    maxVideoBytes = 25 * 1024 * 1024,
    label = 'asset',
  } = options;
  const nameLower = (file.name || '').toLowerCase();
  const ext = nameLower.includes('.') ? nameLower.split('.').pop() || '' : '';
  const mime = (file.type || '').toLowerCase();

  const videoExtensions = ['mp4', 'webm', 'mov'];
  const isVideoFile =
    allowVideo &&
    (ALLOWED_VIDEO_MIME_TYPES.has(mime) || videoExtensions.includes(ext));

  if (isVideoFile) {
    if (file.size === 0) {
      return {
        valid: false,
        error: `The selected ${label} video appears to be empty.`,
      };
    }
    if (file.size > maxVideoBytes) {
      const maxMb = (maxVideoBytes / (1024 * 1024)).toFixed(0);
      return {
        valid: false,
        error: `Video is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum allowed size is ${maxMb} MB.`,
      };
    }
    return {
      valid: true,
      extension: ext || (mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4'),
      formatLabel: ext ? ext.toUpperCase() : 'MP4',
      mediaKind: 'video',
    };
  }

  const validExtensions = allowIco
    ? ['png', 'jpg', 'jpeg', 'webp', 'svg', 'ico']
    : ['png', 'jpg', 'jpeg', 'webp', 'svg'];

  const isAllowedIco =
    allowIco &&
    (ext === 'ico'
      ? mime === '' || ALLOWED_ICO_MIME_TYPES.has(mime)
      : mime === 'image/x-icon' || mime === 'image/vnd.microsoft.icon' || mime === 'image/ico');

  const isAllowedMime =
    ALLOWED_IMAGE_MIME_TYPES.has(mime) ||
    isAllowedIco ||
    (!mime && validExtensions.includes(ext));

  if (!isAllowedMime || (ext && !validExtensions.includes(ext))) {
    const allowedText = allowVideo
      ? 'PNG, SVG, WebP, JPG, MP4, WebM, or MOV'
      : allowIco
      ? 'PNG, ICO, SVG, WebP, or JPG'
      : 'PNG, SVG, WebP, or JPG';
    return {
      valid: false,
      error: `Unsupported file format for ${label}. Please upload a ${allowedText} file.`,
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: `The selected ${label} file appears to be empty.`,
    };
  }

  if (file.size > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(maxBytes >= 1024 * 1024 ? 0 : 1);
    return {
      valid: false,
      error: `File is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum allowed size is ${maxMb} MB.`,
    };
  }

  return {
    valid: true,
    extension: ext,
    formatLabel: ext ? ext.toUpperCase() : undefined,
    mediaKind: 'image',
  };
}

function sanitizeSvgTextIfNeeded(svgText: string): string {
  const trimmed = svgText.trim();
  if (!trimmed.toLowerCase().includes('<svg')) {
    throw new Error('Invalid SVG file: missing <svg> root element.');
  }
  const hasUnsafePattern =
    /<script[\s>]/i.test(trimmed) ||
    /<foreignObject[\s>]/i.test(trimmed) ||
    /\son[a-z]+\s*=/i.test(trimmed) ||
    /javascript:/i.test(trimmed);
  if (hasUnsafePattern) {
    throw new Error('SVG contains active scripts, foreignObject, or event handlers which are blocked for security.');
  }
  return trimmed;
}

function extractSvgFallbackDimensions(src: string): { width: number; height: number } | null {
  if (!src.toLowerCase().startsWith('data:image/svg+xml')) return null;
  try {
    const commaIdx = src.indexOf(',');
    if (commaIdx === -1) return null;
    const header = src.slice(0, commaIdx).toLowerCase();
    const payload = src.slice(commaIdx + 1);
    const decoded = header.includes(';base64') ? atob(payload) : decodeURIComponent(payload);

    const widthMatch = decoded.match(/<svg[^>]*\bwidth=["']?(\d+(?:\.\d+)?)(?:px)?["']?/i);
    const heightMatch = decoded.match(/<svg[^>]*\bheight=["']?(\d+(?:\.\d+)?)(?:px)?["']?/i);
    if (widthMatch && heightMatch) {
      const w = Math.round(parseFloat(widthMatch[1]));
      const h = Math.round(parseFloat(heightMatch[1]));
      if (w > 0 && h > 0) return { width: w, height: h };
    }

    const viewBoxMatch = decoded.match(/viewBox=["']?\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']?/i);
    if (viewBoxMatch) {
      const w = Math.round(parseFloat(viewBoxMatch[1]));
      const h = Math.round(parseFloat(viewBoxMatch[2]));
      if (w > 0 && h > 0) return { width: w, height: h };
    }
  } catch {
    return null;
  }
  return null;
}

export function inspectImageAsset(src: string, timeoutMs = 8000): Promise<InspectedImageAsset> {
  return new Promise((resolve) => {
    if (!src || typeof src !== 'string') {
      resolve({ valid: false, width: 0, height: 0, aspectRatio: 0, error: 'Empty image source.' });
      return;
    }

    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    let settled = false;
    const format = detectImageFormatLabel(src);

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({
        valid: false,
        width: 0,
        height: 0,
        aspectRatio: 0,
        format,
        error: 'Timed out while loading image preview. Check the URL or network access.',
      });
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      let w = img.naturalWidth || img.width || 0;
      let h = img.naturalHeight || img.height || 0;

      if (w === 0 || h === 0) {
        const svgFallback = extractSvgFallbackDimensions(src);
        if (svgFallback) {
          w = svgFallback.width;
          h = svgFallback.height;
        }
      }

      if (w === 0 || h === 0) {
        resolve({
          valid: false,
          width: 0,
          height: 0,
          aspectRatio: 0,
          format,
          error: 'Image loaded with zero dimensions. Ensure SVGs include a viewBox or explicit width/height.',
        });
        return;
      }

      resolve({
        valid: true,
        width: w,
        height: h,
        aspectRatio: w / h,
        format,
        mediaKind: 'image',
      });
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({
        valid: false,
        width: 0,
        height: 0,
        aspectRatio: 0,
        format,
        mediaKind: 'image',
        error: 'Unable to load image. Verify the URL points directly to a valid image file.',
      });
    };

    img.src = src;
  });
}

export function inspectVideoAsset(
  src: string,
  fallbackName?: string | null,
  timeoutMs = 10000
): Promise<InspectedImageAsset> {
  return new Promise((resolve) => {
    if (!src || typeof src !== 'string') {
      resolve({ valid: false, width: 0, height: 0, aspectRatio: 0, mediaKind: 'video', error: 'Empty video source.' });
      return;
    }

    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let settled = false;
    const format = detectImageFormatLabel(src, fallbackName);

    const cleanup = () => {
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        // ignore cleanup error
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        valid: false,
        width: 0,
        height: 0,
        aspectRatio: 0,
        format,
        mediaKind: 'video',
        error: 'Timed out while loading video metadata. Verify the MP4/WebM URL and CORS headers.',
      });
    }, timeoutMs);

    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const w = video.videoWidth || 1280;
      const h = video.videoHeight || 720;
      cleanup();
      resolve({
        valid: true,
        width: w,
        height: h,
        aspectRatio: h > 0 ? w / h : 16 / 9,
        format: format === 'Image' ? 'MP4' : format,
        mediaKind: 'video',
      });
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve({
        valid: false,
        width: 0,
        height: 0,
        aspectRatio: 0,
        format,
        mediaKind: 'video',
        error: 'Unable to decode video. Ensure the URL points directly to an MP4, WebM, or MOV video file.',
      });
    };

    video.src = src;
  });
}

export async function inspectMediaAsset(
  src: string,
  fallbackName?: string | null,
  timeoutMs = 9000
): Promise<InspectedImageAsset> {
  const yt = parseYouTubeUrl(src);
  if (yt) {
    const ytRes = await probeYouTubePoster(yt, timeoutMs);
    return {
      valid: ytRes.valid,
      width: ytRes.width,
      height: ytRes.height,
      aspectRatio: ytRes.aspectRatio,
      format: yt.formatLabel,
      mediaKind: 'youtube',
      error: ytRes.error,
    };
  }
  if (detectBrandingMediaKind(src, fallbackName) === 'video') {
    return inspectVideoAsset(src, fallbackName, timeoutMs);
  }
  return inspectImageAsset(src, timeoutMs);
}

export function estimateAssetSizeKb(src: string): number {
  if (!src) return 0;
  if (src.startsWith('data:')) {
    return Math.max(1, Math.round((src.length * 0.75) / 1024));
  }
  return 0;
}

export async function processAndOptimizeImage(
  file: File,
  maxWidth = 1920,
  maxHeight = 1080,
  quality = 0.84,
  outputFormat: 'auto' | 'image/png' | 'image/jpeg' | 'image/webp' = 'auto'
): Promise<string> {
  // Handle SVG cleanly with script validation and size cap
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    const svgText = await file.text();
    const safeSvg = sanitizeSvgTextIfNeeded(svgText);
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`;
    if (encoded.length > 750 * 1024) {
      throw new Error('SVG asset exceeds the 750 KB cloud sync limit. Please simplify or export as PNG.');
    }
    return encoded;
  }

  // Handle ICO favicons directly with Firestore-safe size cap
  if (
    file.type === 'image/x-icon' ||
    file.type === 'image/vnd.microsoft.icon' ||
    file.type === 'image/ico' ||
    file.name.toLowerCase().endsWith('.ico')
  ) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        if (result.length > 750 * 1024) {
          reject(new Error('ICO favicon exceeds the 750 KB cloud sync limit. Use a 64×64 or 128×128 PNG or ICO.'));
          return;
        }
        resolve(result);
      };
      reader.onerror = () => reject(new Error('Failed to read ICO favicon file.'));
      reader.readAsDataURL(file);
    });
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const rawDataUrl = readerEvent.target?.result as string;
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (!width || !height) {
          reject(new Error('Image has invalid dimensions (0 × 0).'));
          return;
        }

        // Preserve already-optimal raster files verbatim to prevent PNG re-encoding bloat
        const fitsBounds = width <= maxWidth && height <= maxHeight;
        if (fitsBounds && rawDataUrl && rawDataUrl.length <= 480 * 1024) {
          resolve(rawDataUrl);
          return;
        }

        // Calculate aspect-ratio preserving dimensions
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        const sourceIsPngOrWebp =
          file.type === 'image/png' ||
          file.type === 'image/webp' ||
          file.name.toLowerCase().endsWith('.png') ||
          file.name.toLowerCase().endsWith('.webp');

        const isPng =
          outputFormat === 'image/png' ||
          (outputFormat === 'auto' && (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')));

        let mimeType = isPng
          ? 'image/png'
          : outputFormat === 'image/webp'
          ? 'image/webp'
          : 'image/jpeg';
        let dataUrl = canvas.toDataURL(mimeType, quality);

        // Ensure payload stays safely under Firestore 1MB per-slot document limit (~650 KB max data URL)
        const MAX_DATA_URL_CHARS = 650 * 1024;
        if (dataUrl.length > MAX_DATA_URL_CHARS) {
          if (sourceIsPngOrWebp) {
            const webpUrl = canvas.toDataURL('image/webp', 0.86);
            if (webpUrl.startsWith('data:image/webp')) {
              dataUrl = webpUrl;
              mimeType = 'image/webp';
            }
          }
          let stepQuality = Math.min(quality, 0.78);
          while (dataUrl.length > MAX_DATA_URL_CHARS && stepQuality >= 0.42) {
            const targetMime = mimeType === 'image/png' ? 'image/jpeg' : mimeType;
            dataUrl = canvas.toDataURL(targetMime, stepQuality);
            stepQuality -= 0.12;
          }
        }

        if (dataUrl.length > 900 * 1024) {
          reject(
            new Error(
              'Optimized asset still exceeds the Firestore storage limit (~900 KB). Please use a smaller image or external HTTPS URL.'
            )
          );
          return;
        }

        resolve(dataUrl);
      };

      img.onerror = () => {
        reject(new Error('The selected file could not be decoded as a valid image.'));
      };

      img.src = rawDataUrl;
    };

    reader.onerror = () => reject(new Error('Failed to read image file from disk.'));
    reader.readAsDataURL(file);
  });
}

export async function optimizeBrandingSlotFile(
  slotId: BrandingSlotId,
  file: File
): Promise<{ dataUrl: string; metrics: InspectedImageAsset }> {
  const spec = getBrandingSlotSpec(slotId);
  const validation = validateBrandingAssetFile(file, {
    allowIco: spec.allowIco,
    maxBytes: spec.maxFileBytes,
    label: spec.label,
  });

  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  const optimized = await processAndOptimizeImage(
    file,
    spec.maxWidth,
    spec.maxHeight,
    spec.quality,
    spec.outputFormat
  );

  const check = await inspectImageAsset(optimized);
  if (!check.valid) {
    throw new Error(check.error || 'Processed image could not be rendered.');
  }

  return { dataUrl: optimized, metrics: check };
}

export interface OptimizedStorageBlobResult {
  blob: Blob;
  contentType: string;
  extension: string;
  metrics: InspectedImageAsset;
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mimeType, quality);
  });
}

function extractSvgDimensionsFromMarkup(svgText: string): { width: number; height: number } | null {
  try {
    const widthMatch = svgText.match(/<svg[^>]*\bwidth=["']?(\d+(?:\.\d+)?)(?:px)?["']?/i);
    const heightMatch = svgText.match(/<svg[^>]*\bheight=["']?(\d+(?:\.\d+)?)(?:px)?["']?/i);
    if (widthMatch && heightMatch) {
      const w = Math.round(parseFloat(widthMatch[1]));
      const h = Math.round(parseFloat(heightMatch[1]));
      if (w > 0 && h > 0) return { width: w, height: h };
    }
    const viewBoxMatch = svgText.match(/viewBox=["']?\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']?/i);
    if (viewBoxMatch) {
      const w = Math.round(parseFloat(viewBoxMatch[1]));
      const h = Math.round(parseFloat(viewBoxMatch[2]));
      if (w > 0 && h > 0) return { width: w, height: h };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Validates and optimizes a user-selected branding File directly into a binary Blob
 * ready for Cloudflare R2 CDN upload (never encoding into Firestore Base64 payloads).
 */
export async function optimizeBrandingSlotToBlob(
  slotId: BrandingSlotId,
  file: File
): Promise<OptimizedStorageBlobResult> {
  const spec = getBrandingSlotSpec(slotId);
  const validation = validateBrandingAssetFile(file, {
    allowIco: spec.allowIco,
    allowVideo: spec.allowVideo,
    maxBytes: spec.maxFileBytes,
    maxVideoBytes: spec.maxVideoBytes,
    label: spec.label,
  });

  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid media file.');
  }

  const lowerName = (file.name || '').toLowerCase();

  // 0. Video path (hero slot MP4, WebM, MOV)
  if (spec.allowVideo && validation.mediaKind === 'video') {
    const ext = validation.extension || (lowerName.endsWith('.webm') ? 'webm' : lowerName.endsWith('.mov') ? 'mov' : 'mp4');
    const contentType =
      file.type && file.type.startsWith('video/')
        ? file.type
        : ext === 'webm'
        ? 'video/webm'
        : ext === 'mov'
        ? 'video/quicktime'
        : 'video/mp4';
    const objUrl = URL.createObjectURL(file);
    try {
      const check = await inspectVideoAsset(objUrl, file.name);
      if (!check.valid) {
        throw new Error(check.error || 'Selected video could not be decoded by the browser.');
      }
      return {
        blob: file,
        contentType,
        extension: ext,
        metrics: {
          ...check,
          format: ext.toUpperCase(),
          mediaKind: 'video',
        },
      };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  // 1. SVG vector path
  if (file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    const rawSvg = await file.text();
    const safeSvg = sanitizeSvgTextIfNeeded(rawSvg);
    const blob = new Blob([safeSvg], { type: 'image/svg+xml' });
    if (blob.size > 1024 * 1024) {
      throw new Error('SVG asset exceeds the 1 MB CDN asset cap. Simplify the vector or export as PNG.');
    }
    const objUrl = URL.createObjectURL(blob);
    try {
      const check = await inspectImageAsset(objUrl);
      const dims = check.valid ? { width: check.width, height: check.height } : extractSvgDimensionsFromMarkup(safeSvg);
      if (!dims || !dims.width || !dims.height) {
        throw new Error(check.error || 'SVG image has missing viewBox or width/height dimensions.');
      }
      return {
        blob,
        contentType: 'image/svg+xml',
        extension: 'svg',
        metrics: {
          valid: true,
          width: dims.width,
          height: dims.height,
          aspectRatio: dims.width / dims.height,
          format: 'SVG',
        },
      };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  // 2. ICO favicon path
  if (
    file.type === 'image/x-icon' ||
    file.type === 'image/vnd.microsoft.icon' ||
    file.type === 'image/ico' ||
    lowerName.endsWith('.ico')
  ) {
    if (file.size > 512 * 1024) {
      throw new Error('ICO favicon exceeds 512 KB. Use a 64×64 or 128×128 PNG or ICO.');
    }
    const objUrl = URL.createObjectURL(file);
    try {
      const check = await inspectImageAsset(objUrl);
      return {
        blob: file,
        contentType: 'image/x-icon',
        extension: 'ico',
        metrics: check.valid
          ? { ...check, format: 'ICO' }
          : { valid: true, width: 64, height: 64, aspectRatio: 1, format: 'ICO' },
      };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  // 3. Raster image path (PNG, JPG, WebP)
  const sourceObjUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('The selected file could not be decoded as a valid image.'));
      el.src = sourceObjUrl;
    });

    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (!origW || !origH) {
      throw new Error('Image has invalid dimensions (0 × 0).');
    }

    const fitsBounds = origW <= spec.maxWidth && origH <= spec.maxHeight;
    if (fitsBounds && file.size <= 512 * 1024) {
      const contentType = file.type || (lowerName.endsWith('.webp') ? 'image/webp' : lowerName.endsWith('.png') ? 'image/png' : 'image/jpeg');
      const ext = contentType === 'image/webp' ? 'webp' : contentType === 'image/png' ? 'png' : 'jpg';
      return {
        blob: file,
        contentType,
        extension: ext,
        metrics: {
          valid: true,
          width: origW,
          height: origH,
          aspectRatio: origW / origH,
          format: detectImageFormatLabel('', file.name),
        },
      };
    }

    let width = origW;
    let height = origH;
    if (width > spec.maxWidth || height > spec.maxHeight) {
      const ratio = Math.min(spec.maxWidth / width, spec.maxHeight / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is not available in this browser.');
    }

    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const sourceHasTransparencyFormat =
      file.type === 'image/png' ||
      file.type === 'image/webp' ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.webp');

    let targetMime =
      spec.outputFormat === 'image/png'
        ? 'image/png'
        : spec.outputFormat === 'image/webp'
        ? 'image/webp'
        : sourceHasTransparencyFormat
        ? 'image/webp'
        : 'image/jpeg';

    let blob = await canvasToBlob(canvas, targetMime, spec.quality);
    if (!blob && targetMime === 'image/webp') {
      targetMime = sourceHasTransparencyFormat ? 'image/png' : 'image/jpeg';
      blob = await canvasToBlob(canvas, targetMime, spec.quality);
    }
    if (!blob) {
      throw new Error('Failed to encode optimized image blob for upload.');
    }

    // Compact further if raster asset is above 1.2 MB
    const maxTargetBytes = 1.2 * 1024 * 1024;
    if (blob.size > maxTargetBytes) {
      let stepQuality = Math.min(spec.quality, 0.8);
      while (blob && blob.size > maxTargetBytes && stepQuality >= 0.48) {
        const nextMime = targetMime === 'image/png' ? 'image/webp' : targetMime;
        const candidate = await canvasToBlob(canvas, nextMime, stepQuality);
        if (candidate) {
          blob = candidate;
          targetMime = nextMime;
        }
        stepQuality -= 0.1;
      }
    }

    const ext = targetMime === 'image/webp' ? 'webp' : targetMime === 'image/png' ? 'png' : 'jpg';
    const format = targetMime === 'image/webp' ? 'WebP' : targetMime === 'image/png' ? 'PNG' : 'JPG';

    return {
      blob,
      contentType: targetMime,
      extension: ext,
      metrics: {
        valid: true,
        width,
        height,
        aspectRatio: width / height,
        format,
      },
    };
  } finally {
    URL.revokeObjectURL(sourceObjUrl);
  }
}

export type PartnerLogoQualityMode = 'original' | 'high' | 'compact';

/**
 * Processes a partner logo file with explicit quality mode control:
 * - 'original': preserves lossless original PNG/WebP/SVG/JPG bytes directly (only downscales above 1024px safety cap)
 * - 'high': crisp 512px max retina export (95% quality, preserves transparency)
 * - 'compact': lightweight 256px WebP/PNG export (84% quality) for fastest load
 */
export async function optimizePartnerLogoFile(
  file: File,
  qualityMode: PartnerLogoQualityMode = 'original'
): Promise<OptimizedStorageBlobResult> {
  const maxBytes = 3 * 1024 * 1024;
  const validation = validateBrandingAssetFile(file, {
    allowIco: false,
    allowVideo: false,
    maxBytes,
    label: 'partner logo',
  });
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid partner logo image file.');
  }

  const lowerName = (file.name || '').toLowerCase();

  // Vector SVGs remain crisp at every resolution
  if (file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    const rawSvg = await file.text();
    const safeSvg = sanitizeSvgTextIfNeeded(rawSvg);
    const blob = new Blob([safeSvg], { type: 'image/svg+xml' });
    if (blob.size > 1024 * 1024) {
      throw new Error('SVG partner logo exceeds 1 MB. Simplify the vector or export as PNG.');
    }
    const objUrl = URL.createObjectURL(blob);
    try {
      const check = await inspectImageAsset(objUrl);
      const dims = check.valid ? { width: check.width, height: check.height } : extractSvgDimensionsFromMarkup(safeSvg);
      if (!dims || !dims.width || !dims.height) {
        throw new Error(check.error || 'SVG logo has missing viewBox or width/height dimensions.');
      }
      return {
        blob,
        contentType: 'image/svg+xml',
        extension: 'svg',
        metrics: {
          valid: true,
          width: dims.width,
          height: dims.height,
          aspectRatio: dims.width / dims.height,
          format: 'SVG',
        },
      };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  const sourceObjUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('The selected partner image could not be decoded.'));
      el.src = sourceObjUrl;
    });

    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (!origW || !origH) {
      throw new Error('Image has invalid dimensions (0 × 0).');
    }

    const detectedFormat = detectImageFormatLabel('', file.name);
    const origMime =
      file.type ||
      (lowerName.endsWith('.webp')
        ? 'image/webp'
        : lowerName.endsWith('.png')
        ? 'image/png'
        : 'image/jpeg');
    const origExt = origMime === 'image/webp' ? 'webp' : origMime === 'image/png' ? 'png' : 'jpg';

    // Original Quality mode: upload exact un-recompressed file if <= 1024px & <= 2 MB
    if (qualityMode === 'original' && origW <= 1024 && origH <= 1024 && file.size <= 2 * 1024 * 1024) {
      return {
        blob: file,
        contentType: origMime,
        extension: origExt,
        metrics: {
          valid: true,
          width: origW,
          height: origH,
          aspectRatio: origW / origH,
          format: detectedFormat,
        },
      };
    }

    const maxBound = qualityMode === 'original' ? 1024 : qualityMode === 'high' ? 512 : 256;
    const targetQuality = qualityMode === 'original' ? 0.98 : qualityMode === 'high' ? 0.95 : 0.84;

    let width = origW;
    let height = origH;
    if (width > maxBound || height > maxBound) {
      const ratio = Math.min(maxBound / width, maxBound / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is not available.');
    }

    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const hasAlpha =
      origMime === 'image/png' ||
      origMime === 'image/webp' ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.webp');

    let targetMime =
      qualityMode === 'original'
        ? hasAlpha
          ? 'image/png'
          : 'image/jpeg'
        : hasAlpha
        ? 'image/webp'
        : 'image/jpeg';

    let blob = await canvasToBlob(canvas, targetMime, targetQuality);
    if (!blob && targetMime === 'image/webp') {
      targetMime = hasAlpha ? 'image/png' : 'image/jpeg';
      blob = await canvasToBlob(canvas, targetMime, targetQuality);
    }
    if (!blob) {
      throw new Error('Failed to encode partner logo for upload.');
    }

    const ext = targetMime === 'image/webp' ? 'webp' : targetMime === 'image/png' ? 'png' : 'jpg';
    const format = targetMime === 'image/webp' ? 'WebP' : targetMime === 'image/png' ? 'PNG' : 'JPG';

    return {
      blob,
      contentType: targetMime,
      extension: ext,
      metrics: {
        valid: true,
        width,
        height,
        aspectRatio: width / height,
        format,
      },
    };
  } finally {
    URL.revokeObjectURL(sourceObjUrl);
  }
}

/**
 * Converts a built-in curated preset (inline SVG or bundled asset URL) into an uploadable Blob + metrics
 * so selecting a preset uploads cleanly to Cloudflare R2 CDN without ever storing data: URIs in Firestore.
 */
export async function presetAssetUrlToBlob(
  presetUrl: string,
  presetName = 'preset-asset'
): Promise<OptimizedStorageBlobResult> {
  const resp = await fetch(presetUrl);
  if (!resp.ok) {
    throw new Error('Could not load preset asset for CDN upload.');
  }
  const rawBlob = await resp.blob();
  const isSvg = presetUrl.startsWith('data:image/svg+xml') || rawBlob.type.includes('svg');
  const contentType = isSvg ? 'image/svg+xml' : rawBlob.type || 'image/jpeg';
  const extension = isSvg ? 'svg' : contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';

  const file = new File([rawBlob], `${presetName}.${extension}`, { type: contentType });
  const check = await inspectImageAsset(presetUrl);

  return {
    blob: file,
    contentType,
    extension,
    metrics: check.valid
      ? check
      : {
          valid: true,
          width: isSvg ? 400 : 1200,
          height: isSvg ? 100 : 675,
          aspectRatio: isSvg ? 4 : 16 / 9,
          format: isSvg ? 'SVG' : 'JPG',
        },
  };
}

export interface StandardizedCanvasResizeOptions {
  targetWidth?: number;
  targetHeight?: number;
  mode?: 'contain' | 'cover';
  outputMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  quality?: number;
  maxBase64Bytes?: number;
  backgroundColor?: string | null;
}

export interface StandardizedCanvasResizeResult {
  blob: Blob;
  contentType: string;
  base64DataUrl: string;
  width: number;
  height: number;
  aspectRatioLabel: string;
  sizeKb: number;
}

/**
 * Resizes a user-selected image File to a standardized aspect ratio and exact pixel dimensions
 * using an offscreen HTMLCanvasElement, returning a Firestore-safe base64 data URL.
 */
export async function resizeImageToStandardAspectRatio(
  file: File,
  options: StandardizedCanvasResizeOptions = {}
): Promise<StandardizedCanvasResizeResult> {
  const {
    targetWidth = 400,
    targetHeight = 100,
    mode = 'contain',
    outputMimeType = 'image/png',
    quality = 0.92,
    maxBase64Bytes = 450 * 1024,
    backgroundColor = null,
  } = options;

  const validation = validateBrandingAssetFile(file, {
    allowIco: false,
    maxBytes: 5 * 1024 * 1024,
    label: 'business logo',
  });
  if (!validation.valid) {
    throw new Error(validation.error || 'Please choose a valid PNG, JPG, WebP, or SVG image.');
  }

  let sourceUrl: string;
  if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
    const svgText = await file.text();
    const safeSvg = sanitizeSvgTextIfNeeded(svgText);
    sourceUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safeSvg)}`;
  } else {
    sourceUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read the selected image from your device.'));
      reader.readAsDataURL(file);
    });
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const imageEl = new Image();
    imageEl.onload = () => resolve(imageEl);
    imageEl.onerror = () => reject(new Error('Could not decode the selected image file.'));
    imageEl.src = sourceUrl;
  });

  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('Selected image has invalid dimensions (0 × 0).');
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available in this browser.');
  }

  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else if (outputMimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else {
    ctx.clearRect(0, 0, targetWidth, targetHeight);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scale =
    mode === 'cover'
      ? Math.max(targetWidth / srcWidth, targetHeight / srcHeight)
      : Math.min(targetWidth / srcWidth, targetHeight / srcHeight);

  const drawWidth = Math.max(1, Math.round(srcWidth * scale));
  const drawHeight = Math.max(1, Math.round(srcHeight * scale));
  const offsetX = Math.round((targetWidth - drawWidth) / 2);
  const offsetY = Math.round((targetHeight - drawHeight) / 2);

  ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);

  let base64DataUrl = canvas.toDataURL(outputMimeType, quality);

  // Compact gracefully if base64 exceeds target Firestore budget
  if (base64DataUrl.length > maxBase64Bytes) {
    const webpUrl = canvas.toDataURL('image/webp', 0.85);
    if (webpUrl.startsWith('data:image/webp') && webpUrl.length < base64DataUrl.length) {
      base64DataUrl = webpUrl;
    }
    let stepQuality = 0.8;
    while (base64DataUrl.length > maxBase64Bytes && stepQuality >= 0.45) {
      base64DataUrl = canvas.toDataURL('image/jpeg', stepQuality);
      stepQuality -= 0.12;
    }
  }

  if (base64DataUrl.length > 750 * 1024) {
    throw new Error('Resized branding image exceeds the 750 KB size limit. Choose a simpler graphic.');
  }

  const finalMimeMatch = base64DataUrl.match(/^data:([^;]+);/);
  const finalContentType = finalMimeMatch?.[1] || outputMimeType;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b && b.size > 0) resolve(b);
        else reject(new Error('Failed to encode resized logo blob for R2 upload.'));
      },
      finalContentType,
      quality
    );
  });

  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(targetWidth, targetHeight);
  const aspectRatioLabel = `${targetWidth / divisor}:${targetHeight / divisor}`;

  return {
    blob,
    contentType: blob.type || finalContentType,
    base64DataUrl,
    width: targetWidth,
    height: targetHeight,
    aspectRatioLabel,
    sizeKb: Math.max(1, Math.round(blob.size / 1024)),
  };
}

export interface ProductPhotoOptimizeResult {
  blob: Blob;
  contentType: string;
  extension: 'webp' | 'jpg';
  width: number;
  height: number;
  sizeKb: number;
  format: string;
}

/**
 * Center-crops and resizes any product photo (file upload or camera snapshot)
 * into a uniform 1:1 square 512x512 WebP thumbnail (~25-80 KB) for Cloudflare R2 storage.
 */
export async function optimizeProductPhotoToWebp(
  source: File | Blob,
  originalName = 'product-photo.webp'
): Promise<ProductPhotoOptimizeResult> {
  if (!source || source.size === 0) {
    throw new Error('Selected product photo is empty.');
  }
  if (source.size > 5 * 1024 * 1024) {
    throw new Error(
      `Photo is too large (${(source.size / (1024 * 1024)).toFixed(2)} MB). Maximum allowed file size is 5 MB.`
    );
  }

  const fileForValidation =
    source instanceof File
      ? source
      : new File([source], originalName, { type: source.type || 'image/jpeg' });

  const validation = validateBrandingAssetFile(fileForValidation, {
    allowIco: false,
    maxBytes: 5 * 1024 * 1024,
    label: 'product photo',
  });
  if (!validation.valid) {
    throw new Error(validation.error || 'Please choose a valid PNG, JPG, or WebP photo.');
  }

  const TARGET_SIZE = 512;
  const sourceUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected product image.'));
      el.src = sourceUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Selected product image has invalid dimensions (0 × 0).');
    }

    const canvas = document.createElement('canvas');
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable in this browser.');
    }

    ctx.clearRect(0, 0, TARGET_SIZE, TARGET_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Center-crop ("cover") into exact 1:1 square
    const scale = Math.max(TARGET_SIZE / srcW, TARGET_SIZE / srcH);
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));
    const offsetX = Math.round((TARGET_SIZE - drawW) / 2);
    const offsetY = Math.round((TARGET_SIZE - drawH) / 2);
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

    let targetMime: 'image/webp' | 'image/jpeg' = 'image/webp';
    let quality = 0.84;
    let blob = await canvasToBlob(canvas, targetMime, quality);

    if (!blob || blob.type !== 'image/webp') {
      targetMime = 'image/jpeg';
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      blob = await canvasToBlob(canvas, targetMime, quality);
    }

    if (!blob) {
      throw new Error('Failed to encode square product photo.');
    }

    // Keep thumbnails compact (~<=160 KB) for instant offline Cache API storage across large catalogs
    const MAX_THUMB_BYTES = 160 * 1024;
    while (blob && blob.size > MAX_THUMB_BYTES && quality >= 0.52) {
      quality -= 0.08;
      const next = await canvasToBlob(canvas, targetMime, quality);
      if (next) blob = next;
    }

    const extension = targetMime === 'image/webp' ? 'webp' : 'jpg';
    return {
      blob,
      contentType: blob.type || targetMime,
      extension,
      width: TARGET_SIZE,
      height: TARGET_SIZE,
      sizeKb: Math.max(1, Math.round(blob.size / 1024)),
      format: extension === 'webp' ? 'WebP' : 'JPG',
    };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

export interface OptimizedMpesaStickerResult {
  blob: Blob;
  contentType: string;
  extension: string;
  width: number;
  height: number;
  aspectRatioLabel: string;
  sizeKb: number;
  format: string;
}

/**
 * Validates and optimizes a Safaricom-issued M-Pesa sticker image (PNG, JPG, WebP, SVG)
 * while strictly preserving its natural aspect ratio (max 1400×1400 contain) so printed
 * Till/Paybill numbers and QR matrices remain crisp and scannable on enlarge view.
 */
export async function optimizeMpesaStickerToBlob(
  file: File
): Promise<OptimizedMpesaStickerResult> {
  const validation = validateBrandingAssetFile(file, {
    allowIco: false,
    maxBytes: 5 * 1024 * 1024,
    label: 'Safaricom M-Pesa sticker',
  });
  if (!validation.valid) {
    throw new Error(
      validation.error || 'Please select a valid PNG, JPG, WebP, or SVG sticker image (max 5 MB).'
    );
  }

  const lowerName = (file.name || '').toLowerCase();
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const formatRatio = (w: number, h: number): string => {
    const div = gcd(Math.max(1, w), Math.max(1, h));
    return `${Math.round(w / div)}:${Math.round(h / div)}`;
  };

  // Vector SVG sticker path
  if (file.type === 'image/svg+xml' || lowerName.endsWith('.svg')) {
    const rawSvg = await file.text();
    const safeSvg = sanitizeSvgTextIfNeeded(rawSvg);
    const blob = new Blob([safeSvg], { type: 'image/svg+xml' });
    if (blob.size > 1024 * 1024) {
      throw new Error('SVG sticker exceeds 1 MB. Export as PNG or WebP.');
    }
    const objUrl = URL.createObjectURL(blob);
    try {
      const check = await inspectImageAsset(objUrl);
      const dims = check.valid
        ? { width: check.width, height: check.height }
        : extractSvgDimensionsFromMarkup(safeSvg) || { width: 800, height: 1000 };
      return {
        blob,
        contentType: 'image/svg+xml',
        extension: 'svg',
        width: dims.width,
        height: dims.height,
        aspectRatioLabel: formatRatio(dims.width, dims.height),
        sizeKb: Math.max(1, Math.round(blob.size / 1024)),
        format: 'SVG',
      };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  // Raster sticker path preserving natural aspect ratio up to 1400×1400
  const MAX_EDGE = 1400;
  const sourceObjUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected sticker image file.'));
      el.src = sourceObjUrl;
    });

    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (!origW || !origH) {
      throw new Error('Selected sticker image has invalid dimensions (0 × 0).');
    }

    // Preserve pristine original raster file when already within bounds and lightweight
    if (origW <= MAX_EDGE && origH <= MAX_EDGE && file.size <= 900 * 1024) {
      const contentType =
        file.type ||
        (lowerName.endsWith('.webp')
          ? 'image/webp'
          : lowerName.endsWith('.png')
          ? 'image/png'
          : 'image/jpeg');
      const ext =
        contentType === 'image/webp' ? 'webp' : contentType === 'image/png' ? 'png' : 'jpg';
      return {
        blob: file,
        contentType,
        extension: ext,
        width: origW,
        height: origH,
        aspectRatioLabel: formatRatio(origW, origH),
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        format: ext.toUpperCase(),
      };
    }

    const scale = Math.min(1, MAX_EDGE / origW, MAX_EDGE / origH);
    const width = Math.max(1, Math.round(origW * scale));
    const height = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable in this browser.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const hasAlphaFormat =
      file.type === 'image/png' ||
      file.type === 'image/webp' ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.webp');

    let targetMime: 'image/webp' | 'image/png' | 'image/jpeg' = hasAlphaFormat
      ? 'image/webp'
      : 'image/jpeg';
    let quality = 0.9;
    let blob = await canvasToBlob(canvas, targetMime, quality);
    if (!blob && targetMime === 'image/webp') {
      targetMime = 'image/png';
      blob = await canvasToBlob(canvas, targetMime, 0.92);
    }
    if (!blob) {
      throw new Error('Failed to encode Safaricom sticker image.');
    }

    const maxBytes = 1.5 * 1024 * 1024;
    while (blob && blob.size > maxBytes && quality >= 0.55) {
      quality -= 0.1;
      const nextMime = targetMime === 'image/png' ? 'image/webp' : targetMime;
      const next = await canvasToBlob(canvas, nextMime, quality);
      if (next) {
        blob = next;
        targetMime = nextMime;
      }
    }

    const ext = targetMime === 'image/webp' ? 'webp' : targetMime === 'image/png' ? 'png' : 'jpg';
    return {
      blob,
      contentType: blob.type || targetMime,
      extension: ext,
      width,
      height,
      aspectRatioLabel: formatRatio(width, height),
      sizeKb: Math.max(1, Math.round(blob.size / 1024)),
      format: ext.toUpperCase(),
    };
  } finally {
    URL.revokeObjectURL(sourceObjUrl);
  }
}

