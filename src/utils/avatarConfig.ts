export interface AvatarColorOption {
  className: string;
  label: string;
  hex: string;
}

export const AVATAR_COLOR_PALETTE: readonly AvatarColorOption[] = [
  { className: 'bg-blue-600', label: 'Cobalt Blue', hex: '#2563eb' },
  { className: 'bg-indigo-600', label: 'Royal Indigo', hex: '#4f46e5' },
  { className: 'bg-emerald-600', label: 'Emerald', hex: '#059669' },
  { className: 'bg-teal-600', label: 'Deep Teal', hex: '#0d9488' },
  { className: 'bg-amber-600', label: 'Warm Amber', hex: '#d97706' },
  { className: 'bg-orange-600', label: 'Terracotta', hex: '#ea580c' },
  { className: 'bg-rose-600', label: 'Crimson Rose', hex: '#e11d48' },
  { className: 'bg-purple-600', label: 'Plum Purple', hex: '#9333ea' },
  { className: 'bg-cyan-700', label: 'Ocean Cyan', hex: '#0e7490' },
  { className: 'bg-slate-800', label: 'Graphite Slate', hex: '#1e293b' },
] as const;

export const ALLOWED_AVATAR_COLOR_CLASSES = new Set<string>(
  AVATAR_COLOR_PALETTE.map((item) => item.className)
);

export const DEFAULT_AVATAR_COLOR = 'bg-blue-600';

export function isValidAvatarColorClass(value?: string | null): value is string {
  return typeof value === 'string' && ALLOWED_AVATAR_COLOR_CLASSES.has(value.trim());
}

export function normalizeAvatarColorClass(
  value?: string | null,
  fallback: string = DEFAULT_AVATAR_COLOR
): string {
  if (isValidAvatarColorClass(value)) {
    return value.trim();
  }
  return isValidAvatarColorClass(fallback) ? fallback : DEFAULT_AVATAR_COLOR;
}

export function deriveInitials(name?: string | null, fallback: string = 'U'): string {
  const clean = String(name || '').trim();
  if (!clean) return fallback.substring(0, 2).toUpperCase();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return clean.substring(0, 2).toUpperCase();
}

export const MAX_AVATAR_INPUT_BYTES = 5 * 1024 * 1024;
export const MAX_AVATAR_DISPLAY_NAME_LENGTH = 60;

export function sanitizeDisplayName(value?: string | null): string {
  return String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, MAX_AVATAR_DISPLAY_NAME_LENGTH);
}

/**
 * Center-crops an image file into a 256x256 square and compresses to WebP (JPEG/PNG fallback).
 * Never emits data URLs into application state — returns a compact binary Blob for Cloudflare R2 upload.
 */
export async function compressAvatarToWebpBlob(
  file: File,
  targetSizePx = 256
): Promise<{ blob: Blob; contentType: string; fileName: string }> {
  if (!file || !(file instanceof Blob)) {
    throw new Error('Please choose a valid image file.');
  }
  if (file.size === 0) {
    throw new Error('Selected image file is empty.');
  }
  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    throw new Error('Profile photo must be smaller than 5 MB.');
  }

  const allowedTypes = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
  ]);
  const lowerType = (file.type || '').toLowerCase();
  if (lowerType && !allowedTypes.has(lowerType)) {
    throw new Error('Please choose a PNG, JPEG, or WebP photo.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image. Please try a PNG or JPEG file.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Selected image has invalid dimensions.');
    }

    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = targetSizePx;
    canvas.height = targetSizePx;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image processor is unavailable in this browser.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSizePx, targetSizePx);

    const encodeCanvas = (mime: string, quality: number) =>
      new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), mime, quality);
      });

    let encoded = await encodeCanvas('image/webp', 0.86);
    let contentType = 'image/webp';
    let ext = 'webp';

    if (!encoded || encoded.type !== 'image/webp') {
      encoded = await encodeCanvas('image/jpeg', 0.88);
      contentType = 'image/jpeg';
      ext = 'jpg';
    }
    if (!encoded) {
      encoded = await encodeCanvas('image/png', 1);
      contentType = 'image/png';
      ext = 'png';
    }
    if (!encoded || encoded.size === 0) {
      throw new Error('Failed to encode compressed avatar image.');
    }

    const baseName = (file.name || 'avatar')
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .slice(0, 32) || 'avatar';

    return {
      blob: encoded,
      contentType,
      fileName: `${baseName}.${ext}`,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
