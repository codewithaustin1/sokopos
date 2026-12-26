/**
 * Cloudflare R2 CDN upload/cleanup, URL health & expiration validation,
 * R2 -> Firestore link consistency checks, and resilient browser caching
 * (localStorage + IndexedDB kv_large + Browser Cache API) with bundled static fallbacks.
 */

import { auth } from './firebase';
import { resolveApiUrl } from './apiConfig';
import { saveLargeKvAsset } from './localTerminalDb';
import { getStaffTerminalToken } from './pinSecurityService';
import {
  BrandingSlotId,
  IndustrySolutionId,
  PlatformSettings,
  PricingTier,
  StoreSalesBackup,
} from '../types';
import { hasLegacyTierPricing, normalizePricingTiersArray } from '../types/pricing';
import type { AnalyticsDailyRollup } from '../types/reporting';
import { isYouTubeUrl, parseYouTubeUrl } from '../utils/youtubeMedia';

export const BRANDING_CACHE_API_NAME = 'sokopos-branding-cdn-v1';
export const PRODUCT_PHOTOS_CACHE_API_NAME = 'sokopos-product-photos-v1';
export const USER_AVATARS_CACHE_API_NAME = 'sokopos-user-avatars-v1';
export const BRANDING_URL_MAP_STORAGE_KEY = 'sokopos_branding_cdn_urls_v1';
export const TENANT_BRANDING_URL_MAP_STORAGE_KEY = 'sokopos_tenant_branding_cdn_urls_v1';
export const TENANT_MPESA_STICKERS_STORAGE_KEY = 'sokopos_tenant_mpesa_stickers_v1';
export const BOOT_LOGO_STORAGE_KEY = 'sokopos_platform_logo_v1';

export const BUNDLED_STATIC_LOGO_PATH = '/sokopos-logo.svg';
export const BUNDLED_STATIC_FAVICON_PATH = '/icon.svg';

const PLATFORM_R2_KEY_REGEX =
  /^platform\/(logo|favicon|hero|partner_logo|industry_retail|industry_bars|industry_supermarkets|industry_pharmacies|section_[a-z0-9_]{2,48})\/[a-zA-Z0-9_.-]+$/;
const TENANT_R2_KEY_REGEX = /^[a-zA-Z0-9_-]{1,128}\/branding\/[a-zA-Z0-9_.-]+$/;
const PRODUCT_R2_KEY_REGEX = /^[a-zA-Z0-9_-]{1,128}\/products\/[a-zA-Z0-9_.-]+$/;
const AVATAR_R2_KEY_REGEX = /^[a-zA-Z0-9_-]{1,128}\/avatars\/[a-zA-Z0-9_.-]{1,128}\/[a-zA-Z0-9_.-]+$/;

export interface CachedBrandingSlotRecord {
  url: string | null;
  name?: string;
  label?: string;
  format?: string;
  r2ObjectKey?: string | null;
  updatedAt?: string;
  cachedAt: number;
}

export type CachedBrandingUrlMap = Partial<Record<string, CachedBrandingSlotRecord>>;

export interface CachedTenantLogoRecord {
  url: string;
  r2ObjectKey?: string | null;
  logoFileName?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  updatedAt?: string;
  cachedAt: number;
}

export interface ResolvedBrandingAsset {
  src: string;
  source: 'cache' | 'cdn' | 'static' | 'legacy_inline';
  cachedOffline: boolean;
}

export type BrandingSlotHealthStatus =
  | 'healthy'
  | 'cors_missing'
  | 'expired_signed_url'
  | 'broken_url'
  | 'r2_unconfigured'
  | 'repaired'
  | 'static_default';

export interface R2StorageHealthResult {
  ok: boolean;
  status: 'ready' | 'r2_unconfigured' | 'offline' | 'error';
  publicBaseUrl: string | null;
  missingVars: string[];
  detail: string;
  objects?: Record<
    string,
    {
      exists: boolean;
      objectKey: string;
      publicUrl: string | null;
      contentType?: string;
      contentLength?: number;
      error?: string;
    }
  >;
}

export interface BrandingSlotDiagnosticResult {
  slotId: BrandingSlotId;
  status: BrandingSlotHealthStatus;
  url: string | null;
  r2ObjectKey: string | null;
  repaired: boolean;
  cachedOffline: boolean;
  detail: string;
}

const sessionObjectUrlMap = new Map<string, string>();
const inFlightResolutionMap = new Map<string, Promise<ResolvedBrandingAsset>>();
const failedBrandingUrlSet = new Set<string>();

export function isBrandingUrlFailed(cdnUrl?: string | null): boolean {
  if (!cdnUrl || typeof cdnUrl !== 'string') return false;
  return failedBrandingUrlSet.has(cdnUrl.trim());
}

export function markBrandingUrlFailed(cdnUrl?: string | null): void {
  if (!cdnUrl || typeof cdnUrl !== 'string') return;
  const trimmed = cdnUrl.trim();
  if (trimmed) failedBrandingUrlSet.add(trimmed);
}

export function isCdnHttpsUrl(val?: string | null): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (!trimmed.startsWith('https://')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isLegacyDataUri(val?: string | null): boolean {
  return typeof val === 'string' && val.trim().toLowerCase().startsWith('data:');
}

export function sanitizeBrandingUrlForRead(val?: string | null): string | null {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || isLegacyDataUri(trimmed)) return null;
  if (isCdnHttpsUrl(trimmed)) return trimmed;
  return null;
}

export function isValidPlatformR2Key(val?: string | null): val is string {
  return typeof val === 'string' && !val.includes('..') && PLATFORM_R2_KEY_REGEX.test(val.trim());
}

export function isValidTenantR2Key(val?: string | null, businessId?: string): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.includes('..') || !TENANT_R2_KEY_REGEX.test(trimmed)) return false;
  if (businessId) {
    return trimmed.startsWith(`${businessId.trim()}/branding/`);
  }
  return true;
}

export function isValidAvatarR2Key(
  val?: string | null,
  businessId?: string,
  subjectId?: string
): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.includes('..') || !AVATAR_R2_KEY_REGEX.test(trimmed)) return false;
  if (businessId) {
    const bizPrefix = `${businessId.trim()}/avatars/`;
    if (!trimmed.startsWith(bizPrefix)) return false;
    if (subjectId && !trimmed.startsWith(`${bizPrefix}${subjectId.trim()}/`)) return false;
  }
  return true;
}

export function isValidProductR2Key(val?: string | null, businessId?: string): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.includes('..') || !PRODUCT_R2_KEY_REGEX.test(trimmed)) return false;
  if (businessId) {
    return trimmed.startsWith(`${businessId.trim()}/products/`);
  }
  return true;
}

/**
 * Detects expired AWS S3 / R2 or GCS pre-signed URLs before attempting fetch.
 */
export function isExpiredSignedUrl(rawUrl?: string | null): boolean {
  if (!isCdnHttpsUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    const params = parsed.searchParams;

    const googDate = params.get('X-Goog-Date');
    const googExpires = params.get('X-Goog-Expires');
    if (googDate && googExpires) {
      const m = googDate.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i);
      const ttlSec = Number(googExpires);
      if (m && Number.isFinite(ttlSec)) {
        const startMs = Date.UTC(
          Number(m[1]),
          Number(m[2]) - 1,
          Number(m[3]),
          Number(m[4]),
          Number(m[5]),
          Number(m[6])
        );
        if (startMs + ttlSec * 1000 <= Date.now()) {
          return true;
        }
      }
    }

    const amzDate = params.get('X-Amz-Date');
    const amzExpires = params.get('X-Amz-Expires');
    if (amzDate && amzExpires) {
      const m = amzDate.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i);
      const ttlSec = Number(amzExpires);
      if (m && Number.isFinite(ttlSec)) {
        const startMs = Date.UTC(
          Number(m[1]),
          Number(m[2]) - 1,
          Number(m[3]),
          Number(m[4]),
          Number(m[5]),
          Number(m[6])
        );
        if (startMs + ttlSec * 1000 <= Date.now()) {
          return true;
        }
      }
    }

    const unixExpires = params.get('Expires');
    if (unixExpires && /^\d+$/.test(unixExpires)) {
      const expMs = Number(unixExpires) * 1000;
      if (expMs > 0 && expMs <= Date.now()) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Extracts canonical Cloudflare R2 object key (e.g. "platform/logo/179...-logo.png" or "{bizId}/branding/...")
 * from a public CDN URL when present.
 */
export function extractR2KeyFromUrl(rawUrl?: string | null): string | null {
  if (!isCdnHttpsUrl(rawUrl)) return null;
  try {
    const parsed = new URL(rawUrl);
    const path = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    if (!path || path.includes('..')) return null;

    if (PLATFORM_R2_KEY_REGEX.test(path)) {
      return path;
    }
    if (TENANT_R2_KEY_REGEX.test(path)) {
      return path;
    }
    if (PRODUCT_R2_KEY_REGEX.test(path)) {
      return path;
    }

    // Handle path-style URLs like https://<acct>.r2.cloudflarestorage.com/<bucket>/<key>
    const parts = path.split('/');
    if (parts.length >= 4) {
      const withoutBucket = parts.slice(1).join('/');
      if (
        PLATFORM_R2_KEY_REGEX.test(withoutBucket) ||
        TENANT_R2_KEY_REGEX.test(withoutBucket) ||
        PRODUCT_R2_KEY_REGEX.test(withoutBucket)
      ) {
        return withoutBucket;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function industryIdToSlotId(industryId: IndustrySolutionId): BrandingSlotId {
  const map: Record<IndustrySolutionId, BrandingSlotId> = {
    retail: 'industry_retail',
    bars: 'industry_bars',
    supermarkets: 'industry_supermarkets',
    pharmacies: 'industry_pharmacies',
  };
  return map[industryId];
}

function getExtensionFromContentType(contentType: string, fallbackName?: string): string {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('mp4')) return 'mp4';
  if (ct.includes('webm')) return 'webm';
  if (ct.includes('quicktime') || ct.includes('mov')) return 'mov';
  if (ct.includes('svg')) return 'svg';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('png')) return 'png';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  if (ct.includes('icon') || ct.includes('ico')) return 'ico';
  const extMatch = (fallbackName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  if (extMatch && ['svg', 'webp', 'png', 'jpg', 'jpeg', 'ico', 'mp4', 'webm', 'mov'].includes(extMatch[1])) {
    return extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1];
  }
  return 'png';
}

export function readCachedBrandingUrlMap(): CachedBrandingUrlMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(BRANDING_URL_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, any>;
    if (!parsed || typeof parsed !== 'object') return {};

    const clean: CachedBrandingUrlMap = {};
    let mutated = false;
    (Object.keys(parsed) as BrandingSlotId[]).forEach((slotId) => {
      const entry = parsed[slotId];
      const isSectionLabelStub =
        /^section_[a-z0-9_]{2,48}$/.test(slotId) &&
        entry &&
        !entry.url &&
        typeof entry.label === 'string' &&
        entry.label.trim().length > 0;
      if (isSectionLabelStub) {
        clean[slotId] = {
          url: null,
          label: entry.label.trim(),
          r2ObjectKey: null,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
          cachedAt: typeof entry.cachedAt === 'number' ? entry.cachedAt : Date.now(),
        };
      } else if (entry && isCdnHttpsUrl(entry.url) && !isExpiredSignedUrl(entry.url)) {
        const keyCandidate =
          typeof entry.r2ObjectKey === 'string' && isValidPlatformR2Key(entry.r2ObjectKey)
            ? entry.r2ObjectKey
            : extractR2KeyFromUrl(entry.url);
        clean[slotId] = {
          url: entry.url,
          name: typeof entry.name === 'string' ? entry.name : undefined,
          label: typeof entry.label === 'string' ? entry.label : undefined,
          format: typeof entry.format === 'string' ? entry.format : undefined,
          r2ObjectKey: keyCandidate,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
          cachedAt: typeof entry.cachedAt === 'number' ? entry.cachedAt : Date.now(),
        };
      } else if (entry !== undefined) {
        mutated = true;
      }
    });

    if (mutated) {
      window.localStorage.setItem(BRANDING_URL_MAP_STORAGE_KEY, JSON.stringify(clean));
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeCachedBrandingSlot(
  slotId: BrandingSlotId,
  entry: Omit<CachedBrandingSlotRecord, 'cachedAt'> | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const current = readCachedBrandingUrlMap();
    const isSectionLabelStub =
      /^section_[a-z0-9_]{2,48}$/.test(slotId) &&
      entry &&
      !entry.url &&
      typeof entry.label === 'string' &&
      entry.label.trim().length > 0;
    if (isSectionLabelStub) {
      current[slotId] = {
        url: null,
        label: entry.label!.trim(),
        r2ObjectKey: null,
        updatedAt: entry.updatedAt,
        cachedAt: Date.now(),
      };
    } else if (entry && entry.url && isCdnHttpsUrl(entry.url) && !isExpiredSignedUrl(entry.url)) {
      current[slotId] = {
        url: entry.url,
        name: entry.name,
        ...(entry.label ? { label: entry.label } : {}),
        ...(entry.format ? { format: entry.format } : {}),
        r2ObjectKey: entry.r2ObjectKey ?? extractR2KeyFromUrl(entry.url),
        updatedAt: entry.updatedAt,
        cachedAt: Date.now(),
      };
      if (slotId === 'logo') {
        window.localStorage.setItem(BOOT_LOGO_STORAGE_KEY, entry.url);
      }
    } else {
      delete current[slotId];
      if (slotId === 'logo') {
        window.localStorage.removeItem(BOOT_LOGO_STORAGE_KEY);
      }
    }
    window.localStorage.setItem(BRANDING_URL_MAP_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore localStorage quota/restriction errors
  }
}

export function readCachedTenantLogoMap(): Record<string, CachedTenantLogoRecord> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(TENANT_BRANDING_URL_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, any>;
    if (!parsed || typeof parsed !== 'object') return {};

    const clean: Record<string, CachedTenantLogoRecord> = {};
    let mutated = false;
    Object.keys(parsed).forEach((bizId) => {
      const entry = parsed[bizId];
      if (entry && isCdnHttpsUrl(entry.url) && !isExpiredSignedUrl(entry.url)) {
        clean[bizId] = {
          url: entry.url,
          r2ObjectKey:
            typeof entry.r2ObjectKey === 'string' && isValidTenantR2Key(entry.r2ObjectKey, bizId)
              ? entry.r2ObjectKey
              : extractR2KeyFromUrl(entry.url),
          logoFileName: typeof entry.logoFileName === 'string' ? entry.logoFileName : undefined,
          width: typeof entry.width === 'number' ? entry.width : undefined,
          height: typeof entry.height === 'number' ? entry.height : undefined,
          aspectRatio: typeof entry.aspectRatio === 'string' ? entry.aspectRatio : undefined,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
          cachedAt: typeof entry.cachedAt === 'number' ? entry.cachedAt : Date.now(),
        };
      } else if (entry !== undefined) {
        mutated = true;
      }
    });

    if (mutated) {
      window.localStorage.setItem(TENANT_BRANDING_URL_MAP_STORAGE_KEY, JSON.stringify(clean));
    }
    return clean;
  } catch {
    return {};
  }
}

export function readCachedTenantLogo(businessId?: string | null): CachedTenantLogoRecord | null {
  if (!businessId) return null;
  const map = readCachedTenantLogoMap();
  return map[businessId] || null;
}

export function writeCachedTenantLogo(
  businessId: string,
  entry: Omit<CachedTenantLogoRecord, 'cachedAt'> | null
): void {
  if (!businessId || businessId === 'biz-demo') return;

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const current = readCachedTenantLogoMap();
      if (entry && isCdnHttpsUrl(entry.url) && !isExpiredSignedUrl(entry.url)) {
        current[businessId] = {
          url: entry.url,
          r2ObjectKey: entry.r2ObjectKey ?? extractR2KeyFromUrl(entry.url),
          logoFileName: entry.logoFileName,
          width: entry.width,
          height: entry.height,
          aspectRatio: entry.aspectRatio,
          updatedAt: entry.updatedAt,
          cachedAt: Date.now(),
        };
      } else {
        delete current[businessId];
      }
      window.localStorage.setItem(TENANT_BRANDING_URL_MAP_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // ignore localStorage errors
    }
  }

  // Mirror slim CDN URL to IndexedDB kv_large for offline persistence
  const kvKey = `tenant_logo_${businessId}`;
  if (entry && isCdnHttpsUrl(entry.url)) {
    void saveLargeKvAsset(kvKey, entry.url, entry.logoFileName || null).catch(() => {});
    void warmBrandingAssetCache(entry.url).catch(() => {});
  } else {
    void saveLargeKvAsset(kvKey, null).catch(() => {});
  }
}

export interface CachedMpesaStickerRecord {
  url: string;
  r2ObjectKey?: string | null;
  fileName?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  updatedAt?: string;
  cachedAt: number;
}

function buildMpesaStickerCacheKey(businessId: string, locationId?: string | null): string {
  return locationId ? `${businessId}::${locationId}` : `${businessId}::default`;
}

export function readCachedMpesaStickerMap(): Record<string, CachedMpesaStickerRecord> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(TENANT_MPESA_STICKERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, any>;
    if (!parsed || typeof parsed !== 'object') return {};

    const clean: Record<string, CachedMpesaStickerRecord> = {};
    let mutated = false;
    Object.keys(parsed).forEach((compositeKey) => {
      const bizId = compositeKey.split('::')[0];
      const entry = parsed[compositeKey];
      if (entry && isCdnHttpsUrl(entry.url) && !isExpiredSignedUrl(entry.url)) {
        clean[compositeKey] = {
          url: entry.url,
          r2ObjectKey:
            typeof entry.r2ObjectKey === 'string' && isValidTenantR2Key(entry.r2ObjectKey, bizId)
              ? entry.r2ObjectKey
              : extractR2KeyFromUrl(entry.url),
          fileName: typeof entry.fileName === 'string' ? entry.fileName : undefined,
          width: typeof entry.width === 'number' ? entry.width : undefined,
          height: typeof entry.height === 'number' ? entry.height : undefined,
          aspectRatio: typeof entry.aspectRatio === 'string' ? entry.aspectRatio : undefined,
          updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
          cachedAt: typeof entry.cachedAt === 'number' ? entry.cachedAt : Date.now(),
        };
      } else if (entry !== undefined) {
        mutated = true;
      }
    });

    if (mutated) {
      window.localStorage.setItem(TENANT_MPESA_STICKERS_STORAGE_KEY, JSON.stringify(clean));
    }
    return clean;
  } catch {
    return {};
  }
}

export function readCachedMpesaSticker(
  businessId?: string | null,
  locationId?: string | null
): CachedMpesaStickerRecord | null {
  if (!businessId || businessId === 'biz-demo') return null;
  const map = readCachedMpesaStickerMap();
  return map[buildMpesaStickerCacheKey(businessId, locationId)] || null;
}

export function writeCachedMpesaSticker(
  businessId: string,
  locationId: string | null | undefined,
  entry: Omit<CachedMpesaStickerRecord, 'cachedAt'> | null
): void {
  if (!businessId || businessId === 'biz-demo') return;
  const compositeKey = buildMpesaStickerCacheKey(businessId, locationId);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const current = readCachedMpesaStickerMap();
      if (entry && isCdnHttpsUrl(entry.url) && !isExpiredSignedUrl(entry.url)) {
        current[compositeKey] = {
          url: entry.url,
          r2ObjectKey: entry.r2ObjectKey ?? extractR2KeyFromUrl(entry.url),
          fileName: entry.fileName,
          width: entry.width,
          height: entry.height,
          aspectRatio: entry.aspectRatio,
          updatedAt: entry.updatedAt,
          cachedAt: Date.now(),
        };
      } else {
        delete current[compositeKey];
      }
      window.localStorage.setItem(TENANT_MPESA_STICKERS_STORAGE_KEY, JSON.stringify(current));
    } catch {
      // ignore localStorage quota errors
    }
  }

  const kvKey = locationId ? `mpesa_sticker_${businessId}_${locationId}` : `mpesa_sticker_${businessId}`;
  if (entry && isCdnHttpsUrl(entry.url)) {
    void saveLargeKvAsset(kvKey, entry.url, entry.fileName || null).catch(() => {});
    void warmBrandingAssetCache(entry.url).catch(() => {});
  } else {
    void saveLargeKvAsset(kvKey, null).catch(() => {});
  }
}

export function syncCachedBrandingFromPlatformSettings(settings: PlatformSettings): void {
  if (typeof window === 'undefined') return;
  if (settings.platformLogo !== undefined) {
    const url = sanitizeBrandingUrlForRead(settings.platformLogo);
    writeCachedBrandingSlot(
      'logo',
      url
        ? {
            url,
            name: settings.platformLogoName,
            r2ObjectKey: settings.platformLogoR2Key ?? extractR2KeyFromUrl(url),
            updatedAt: settings.updatedAt,
          }
        : null
    );
    if (url) void warmBrandingAssetCache(url);
  }

  if (settings.platformFavicon !== undefined) {
    const url = sanitizeBrandingUrlForRead(settings.platformFavicon);
    writeCachedBrandingSlot(
      'favicon',
      url
        ? {
            url,
            name: settings.platformFaviconName,
            r2ObjectKey: settings.platformFaviconR2Key ?? extractR2KeyFromUrl(url),
            updatedAt: settings.updatedAt,
          }
        : null
    );
    if (url) void warmBrandingAssetCache(url);
  }

  if (settings.loginBgGraphic !== undefined) {
    const url = sanitizeBrandingUrlForRead(settings.loginBgGraphic);
    writeCachedBrandingSlot(
      'hero',
      url
        ? {
            url,
            name: settings.loginBgGraphicName,
            r2ObjectKey: settings.loginBgGraphicR2Key ?? extractR2KeyFromUrl(url),
            updatedAt: settings.updatedAt,
          }
        : null
    );
    if (url) void warmBrandingAssetCache(url);
  }

  if (settings.industryImages) {
    const ids: IndustrySolutionId[] = ['retail', 'bars', 'supermarkets', 'pharmacies'];
    ids.forEach((indId) => {
      const entry = settings.industryImages?.[indId];
      if (entry === undefined) return;
      const slotId = industryIdToSlotId(indId);
      const url = sanitizeBrandingUrlForRead(entry?.url);
      writeCachedBrandingSlot(
        slotId,
        url
          ? {
              url,
              name: entry?.name,
              r2ObjectKey: entry?.r2ObjectKey ?? extractR2KeyFromUrl(url),
              updatedAt: settings.updatedAt,
            }
          : null
      );
      if (url) void warmBrandingAssetCache(url);
    });
  }

  if (settings.sectionMedia) {
    Object.entries(settings.sectionMedia).forEach(([slotId, entry]) => {
      if (!/^section_[a-z0-9_]{2,48}$/.test(slotId)) return;
      const url = sanitizeBrandingUrlForRead(entry?.url);
      writeCachedBrandingSlot(
        slotId as BrandingSlotId,
        url || entry?.label
          ? {
              url: url || null,
              name: url ? entry?.name : undefined,
              label: entry?.label,
              format: url ? entry?.format : undefined,
              r2ObjectKey: url ? (entry?.r2ObjectKey ?? extractR2KeyFromUrl(url)) : null,
              updatedAt: entry?.updatedAt || settings.updatedAt,
            }
          : null
      );
      const isVid = Boolean(
        url &&
          (/\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(url) ||
            /^(mp4|webm|mov)/i.test(entry?.format || ''))
      );
      if (url && !isVid) void warmBrandingAssetCache(url);
    });
  }
}

async function warmAvatarCache(publicUrl: string, blob?: Blob): Promise<void> {
  if (!isCdnHttpsUrl(publicUrl) || typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(USER_AVATARS_CACHE_API_NAME);
    if (blob) {
      await cache.put(
        publicUrl,
        new Response(blob, {
          status: 200,
          headers: {
            'Content-Type': blob.type || 'image/webp',
            'Cache-Control': 'public, max-age=31536000',
          },
        })
      );
      return;
    }
    const existing = await cache.match(publicUrl);
    if (!existing) {
      const resp = await fetch(publicUrl, { mode: 'cors', cache: 'default' });
      if (resp.ok) await cache.put(publicUrl, resp);
    }
  } catch {
    // Non-fatal
  }
}

async function getAuthBearerToken(allowStaffToken = false): Promise<string> {
  if (allowStaffToken) {
    const staffToken = getStaffTerminalToken();
    if (staffToken && (!auth.currentUser || auth.currentUser.uid.startsWith('staff:'))) {
      return staffToken;
    }
  }
  if (!auth.currentUser) {
    if (allowStaffToken) {
      const staffToken = getStaffTerminalToken();
      if (staffToken) return staffToken;
    }
    throw new Error('Authentication required. Please sign in with a verified Google or email account.');
  }
  return auth.currentUser.getIdToken();
}

async function uploadBlobToR2Api(params: {
  scope: 'platform' | 'tenant' | 'product' | 'avatar';
  slotId?: BrandingSlotId;
  assetSlot?: 'logo' | 'mpesa_sticker';
  businessId?: string;
  productId?: string;
  subjectId?: string;
  blob: Blob;
  fileName: string;
  contentType?: string;
  previousObjectKey?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<{ publicUrl: string; objectKey: string; contentType: string; bytes: number }> {
  const token = await getAuthBearerToken(params.scope === 'avatar');
  const contentType = params.contentType || params.blob.type || 'image/webp';
  const ext = getExtensionFromContentType(contentType, params.fileName);
  const safeFileName = (params.fileName || `asset.${ext}`).slice(0, 140);

  const formData = new FormData();
  formData.append('scope', params.scope);
  if (params.slotId) formData.append('slotId', params.slotId);
  if (params.assetSlot) formData.append('assetSlot', params.assetSlot);
  if (params.businessId) formData.append('businessId', params.businessId);
  if (params.productId) formData.append('productId', params.productId);
  if (params.subjectId) formData.append('subjectId', params.subjectId);
  if (params.previousObjectKey) formData.append('previousObjectKey', params.previousObjectKey);
  formData.append('file', params.blob, safeFileName);

  const endpoint = resolveApiUrl('/api/storage/upload');

  const responseJson = await new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.upload.onprogress = (evt) => {
      if (params.onProgress && evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(95, Math.max(5, Math.round((evt.loaded / evt.total) * 95)));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      const rawText = xhr.responseText || '';
      const respContentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText || '{}');
      } catch {
        parsed = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed?.ok && parsed?.publicUrl && parsed?.objectKey) {
        params.onProgress?.(100);
        resolve(parsed);
        return;
      }
      const looksLikeHtml =
        respContentType.includes('text/html') || /^\s*</.test(rawText);
      const errMsg =
        parsed?.error ||
        (looksLikeHtml
          ? `Upload endpoint returned HTML instead of JSON (HTTP ${xhr.status}). Ensure the Express backend is updated/restarted, click "Apply changes" in Secrets, and reload the app.`
          : xhr.status === 503
          ? 'Cloudflare R2 storage is not configured on the server yet.'
          : xhr.status === 413
          ? 'Uploaded file exceeds the size limit (5 MB images / 25 MB Hero video).'
          : `R2 upload failed (HTTP ${xhr.status}).`);
      reject(new Error(errMsg));
    };

    xhr.onerror = () => {
      reject(new Error('Network error communicating with SokoPoS R2 upload endpoint.'));
    };

    xhr.send(formData);
  });

  if (params.scope === 'product') {
    await warmProductPhotoCache(responseJson.publicUrl, params.blob).catch(() => {});
  } else if (params.scope === 'avatar') {
    await warmAvatarCache(responseJson.publicUrl, params.blob).catch(() => {});
  } else {
    await warmBrandingAssetCache(responseJson.publicUrl, params.blob).catch(() => {});
  }

  return {
    publicUrl: responseJson.publicUrl,
    objectKey: responseJson.objectKey,
    contentType: responseJson.contentType || contentType,
    bytes: Number(responseJson.bytes || params.blob.size),
  };
}

export async function uploadPlatformSlotToR2(params: {
  slotId: BrandingSlotId;
  blob: Blob;
  fileName: string;
  contentType?: string;
  previousObjectKey?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<{ publicUrl: string; objectKey: string; contentType: string; bytes: number }> {
  return uploadBlobToR2Api({
    scope: 'platform',
    slotId: params.slotId,
    blob: params.blob,
    fileName: params.fileName,
    contentType: params.contentType,
    previousObjectKey: params.previousObjectKey,
    onProgress: params.onProgress,
  });
}

export async function uploadTenantLogoToR2(params: {
  businessId: string;
  blob: Blob;
  fileName: string;
  contentType?: string;
  previousObjectKey?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<{ publicUrl: string; objectKey: string; contentType: string; bytes: number }> {
  if (!params.businessId || params.businessId === 'biz-demo') {
    throw new Error('Demo store logos cannot be uploaded to Cloudflare R2.');
  }
  const uploaded = await uploadBlobToR2Api({
    scope: 'tenant',
    businessId: params.businessId,
    blob: params.blob,
    fileName: params.fileName,
    contentType: params.contentType,
    previousObjectKey: params.previousObjectKey,
    onProgress: params.onProgress,
  });

  writeCachedTenantLogo(params.businessId, {
    url: uploaded.publicUrl,
    r2ObjectKey: uploaded.objectKey,
    logoFileName: params.fileName,
    updatedAt: new Date().toISOString(),
  });

  return uploaded;
}

export async function uploadManualMpesaStickerToR2(params: {
  businessId: string;
  locationId?: string | null;
  blob: Blob;
  fileName: string;
  contentType?: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  previousObjectKey?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<{ publicUrl: string; objectKey: string; contentType: string; bytes: number }> {
  if (!params.businessId || params.businessId === 'biz-demo') {
    throw new Error('Demo store stickers cannot be uploaded to Cloudflare R2.');
  }
  const cleanName = params.fileName?.trim()
    ? `mpesa-sticker-${params.fileName.trim()}`
    : 'mpesa-sticker.webp';
  const uploaded = await uploadBlobToR2Api({
    scope: 'tenant',
    assetSlot: 'mpesa_sticker',
    businessId: params.businessId,
    blob: params.blob,
    fileName: cleanName,
    contentType: params.contentType,
    previousObjectKey: params.previousObjectKey,
    onProgress: params.onProgress,
  });

  writeCachedMpesaSticker(params.businessId, params.locationId, {
    url: uploaded.publicUrl,
    r2ObjectKey: uploaded.objectKey,
    fileName: params.fileName,
    width: params.width,
    height: params.height,
    aspectRatio: params.aspectRatio,
    updatedAt: new Date().toISOString(),
  });

  return uploaded;
}

export async function uploadProductPhotoToR2(params: {
  businessId: string;
  productId?: string;
  blob: Blob;
  fileName: string;
  contentType?: string;
  previousObjectKey?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<{ publicUrl: string; objectKey: string; contentType: string; bytes: number }> {
  if (!params.businessId || params.businessId === 'biz-demo') {
    throw new Error('Demo store product photos cannot be uploaded to Cloudflare R2.');
  }
  return uploadBlobToR2Api({
    scope: 'product',
    businessId: params.businessId,
    productId: params.productId,
    blob: params.blob,
    fileName: params.fileName,
    contentType: params.contentType,
    previousObjectKey: params.previousObjectKey,
    onProgress: params.onProgress,
  });
}

export async function uploadUserAvatarToR2(params: {
  businessId: string;
  subjectId: string;
  blob: Blob;
  fileName: string;
  contentType?: string;
  previousObjectKey?: string | null;
  onProgress?: (pct: number) => void;
}): Promise<{ publicUrl: string; objectKey: string; contentType: string; bytes: number }> {
  if (!params.businessId || params.businessId === 'biz-demo') {
    throw new Error('Demo store profile photos cannot be uploaded to cloud storage.');
  }
  if (!params.subjectId || !params.subjectId.trim()) {
    throw new Error('User subject ID is required for profile photo upload.');
  }
  return uploadBlobToR2Api({
    scope: 'avatar',
    businessId: params.businessId,
    subjectId: params.subjectId.trim(),
    blob: params.blob,
    fileName: params.fileName,
    contentType: params.contentType,
    previousObjectKey: params.previousObjectKey,
    onProgress: params.onProgress,
  });
}

export async function deleteR2Object(params: {
  scope: 'platform' | 'tenant' | 'product' | 'avatar';
  assetSlot?: 'logo' | 'mpesa_sticker';
  businessId?: string;
  subjectId?: string;
  objectKey?: string | null;
}): Promise<void> {
  const cleanKey = String(params.objectKey || '').trim();
  if (!cleanKey) return;
  if (params.scope !== 'avatar' && !auth.currentUser) return;
  if (params.scope === 'platform' && !isValidPlatformR2Key(cleanKey)) return;
  if (params.scope === 'tenant' && !isValidTenantR2Key(cleanKey, params.businessId)) return;
  if (params.scope === 'product' && !isValidProductR2Key(cleanKey, params.businessId)) return;
  if (params.scope === 'avatar' && !isValidAvatarR2Key(cleanKey, params.businessId, params.subjectId)) return;

  try {
    const token = await getAuthBearerToken(params.scope === 'avatar');
    await fetch(resolveApiUrl('/api/storage/delete'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        scope: params.scope,
        ...(params.assetSlot ? { assetSlot: params.assetSlot } : {}),
        ...(params.subjectId ? { subjectId: params.subjectId } : {}),
        businessId: params.businessId,
        objectKey: cleanKey,
      }),
    });
  } catch (err: any) {
    console.warn('Non-blocking R2 object cleanup notice:', err?.message || err);
  }
}

export async function checkR2StorageHealth(params?: {
  scope?: 'platform' | 'tenant';
  businessId?: string;
  objectKeys?: string[];
}): Promise<R2StorageHealthResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      status: 'offline',
      publicBaseUrl: null,
      missingVars: [],
      detail: 'Terminal is offline; using cached CDN assets or static fallbacks.',
    };
  }

  if (!auth.currentUser) {
    return {
      ok: false,
      status: 'error',
      publicBaseUrl: null,
      missingVars: [],
      detail: 'Sign in with a verified account to inspect Cloudflare R2 storage health.',
    };
  }

  try {
    const token = await getAuthBearerToken();
    const qs = new URLSearchParams();
    if (params?.scope) qs.set('scope', params.scope);
    if (params?.businessId) qs.set('businessId', params.businessId);
    if (params?.objectKeys && params.objectKeys.length > 0) {
      qs.set('keys', params.objectKeys.filter(Boolean).slice(0, 12).join(','));
    }
    const querySuffix = qs.toString() ? `?${qs.toString()}` : '';
    const resp = await fetch(resolveApiUrl(`/api/storage/health${querySuffix}`), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    const respType = (resp.headers.get('content-type') || '').toLowerCase();
    const rawBody = await resp.text().catch(() => '');
    let data: any = null;
    try {
      data = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      data = null;
    }

    if (!data || typeof data !== 'object' || respType.includes('text/html')) {
      return {
        ok: false,
        status: 'error',
        publicBaseUrl: null,
        missingVars: [],
        detail: `Storage health endpoint returned non-JSON response (HTTP ${resp.status}). Restart/republish the Express backend and reload.`,
      };
    }

    if (!data?.configured) {
      const missing = Array.isArray(data?.missingVars) ? data.missingVars : [];
      return {
        ok: false,
        status: 'r2_unconfigured',
        publicBaseUrl: data?.publicBaseUrl || null,
        missingVars: missing,
        detail:
          data?.error ||
          `Cloudflare R2 env vars missing on server (${missing.join(', ') || 'R2_*'}). Configure them in AI Studio / Cloud Run Secrets.`,
      };
    }

    if (data?.ok) {
      return {
        ok: true,
        status: 'ready',
        publicBaseUrl: data.publicBaseUrl || null,
        missingVars: [],
        objects: data.objects || {},
        detail: `Cloudflare R2 bucket is connected (${data.publicBaseUrl}).`,
      };
    }

    return {
      ok: false,
      status: 'error',
      publicBaseUrl: data?.publicBaseUrl || null,
      missingVars: Array.isArray(data?.missingVars) ? data.missingVars : [],
      objects: data?.objects || {},
      detail: data?.error || `Cloudflare R2 health check returned HTTP ${resp.status}.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 'error',
      publicBaseUrl: null,
      missingVars: [],
      detail: err?.message || 'Unable to reach SokoPoS R2 storage health endpoint.',
    };
  }
}

function probeImageElementLoad(url: string, timeoutMs = 5000): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve((img.naturalWidth || img.width || 1) > 0);
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(false);
    };

    img.src = url;
  });
}

export async function warmBrandingAssetCache(
  cdnUrl: string,
  preloadedBlob?: Blob
): Promise<boolean> {
  if (typeof window === 'undefined' || !isCdnHttpsUrl(cdnUrl) || isExpiredSignedUrl(cdnUrl)) {
    return false;
  }

  // Video streams & YouTube embeds should not be pre-buffered as whole Blobs
  if (
    isYouTubeUrl(cdnUrl) ||
    /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(cdnUrl) ||
    (preloadedBlob?.type && preloadedBlob.type.toLowerCase().startsWith('video/'))
  ) {
    return false;
  }

  if (preloadedBlob && preloadedBlob.size > 0) {
    if (!sessionObjectUrlMap.has(cdnUrl)) {
      sessionObjectUrlMap.set(cdnUrl, URL.createObjectURL(preloadedBlob));
    }
    if ('caches' in window) {
      try {
        const cache = await window.caches.open(BRANDING_CACHE_API_NAME);
        const syntheticResp = new Response(preloadedBlob, {
          status: 200,
          statusText: 'OK',
          headers: {
            'Content-Type': preloadedBlob.type || 'image/png',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
        await cache.put(cdnUrl, syntheticResp);
      } catch {
        // ignore Cache API quota/restriction errors
      }
    }
    return true;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(cdnUrl, {
      method: 'GET',
      mode: 'cors',
      signal: controller.signal,
    });
    if (!resp.ok) return false;
    const blob = await resp.clone().blob();
    if (!blob || blob.size === 0) return false;

    if (!sessionObjectUrlMap.has(cdnUrl)) {
      sessionObjectUrlMap.set(cdnUrl, URL.createObjectURL(blob));
    }
    if ('caches' in window) {
      try {
        const cache = await window.caches.open(BRANDING_CACHE_API_NAME);
        await cache.put(cdnUrl, resp);
      } catch {
        // ignore Cache API quota errors
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function isBrandingUrlCachedOffline(cdnUrl?: string | null): Promise<boolean> {
  if (typeof window === 'undefined' || !isCdnHttpsUrl(cdnUrl) || isExpiredSignedUrl(cdnUrl)) {
    return false;
  }
  if (sessionObjectUrlMap.has(cdnUrl)) return true;
  if (!('caches' in window)) return false;
  try {
    const cache = await window.caches.open(BRANDING_CACHE_API_NAME);
    const matched = await cache.match(cdnUrl);
    return Boolean(matched);
  } catch {
    return false;
  }
}

export function getSynchronouslyCachedObjectUrl(cdnUrl?: string | null): string | null {
  if (!cdnUrl || isExpiredSignedUrl(cdnUrl)) return null;
  return sessionObjectUrlMap.get(cdnUrl) || null;
}

export async function resolveBrandingAssetForDisplay(
  cdnUrl: string | null | undefined,
  fallbackStaticUrl: string
): Promise<ResolvedBrandingAsset> {
  if (!cdnUrl || typeof cdnUrl !== 'string') {
    return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
  }

  const trimmed = cdnUrl.trim();
  if (!trimmed) {
    return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
  }

  // Allow legacy pre-R2 tenant base64 logos to display gracefully until re-uploaded to R2
  if (isLegacyDataUri(trimmed)) {
    return { src: trimmed, source: 'legacy_inline', cachedOffline: true };
  }

  // Relative bundled paths under /public or Vite assets resolve directly as static assets
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { src: trimmed, source: 'static', cachedOffline: true };
  }

  if (!isCdnHttpsUrl(trimmed) || isExpiredSignedUrl(trimmed)) {
    return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
  }

  const existingObjUrl = sessionObjectUrlMap.get(trimmed);
  if (existingObjUrl) {
    return { src: existingObjUrl, source: 'cache', cachedOffline: true };
  }

  if (failedBrandingUrlSet.has(trimmed)) {
    return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
  }

  const pending = inFlightResolutionMap.get(trimmed);
  if (pending) return pending;

  const task = (async (): Promise<ResolvedBrandingAsset> => {
    // 1. Check Cache API first for instant offline resolution
    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const cache = await window.caches.open(BRANDING_CACHE_API_NAME);
        const matched = await cache.match(trimmed);
        if (matched) {
          if (matched.type === 'opaque') {
            return { src: trimmed, source: 'cache', cachedOffline: true };
          }
          const blob = await matched.blob();
          if (blob && blob.size > 0) {
            const objUrl = sessionObjectUrlMap.get(trimmed) || URL.createObjectURL(blob);
            sessionObjectUrlMap.set(trimmed, objUrl);
            return { src: objUrl, source: 'cache', cachedOffline: true };
          }
        }
      } catch {
        // continue to network lookup
      }
    }

    // 2. If offline with no Cache API entry, fall back immediately to bundled static asset
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
    }

    // 3. Fetch from R2 CDN with CORS & populate Cache API
    const controller = new AbortController();
    const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 8000) : null;
    try {
      const resp = await fetch(trimmed, {
        method: 'GET',
        mode: 'cors',
        signal: controller.signal,
      });
      if (!resp.ok) {
        if (resp.status === 404 || resp.status === 410 || resp.status === 403) {
          failedBrandingUrlSet.add(trimmed);
        }
        return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
      }
      const blob = await resp.clone().blob();
      if (!blob || blob.size === 0) {
        return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
      }

      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const cache = await window.caches.open(BRANDING_CACHE_API_NAME);
          await cache.put(trimmed, resp);
        } catch {
          // ignore cache write failure
        }
      }
      const objUrl = sessionObjectUrlMap.get(trimmed) || URL.createObjectURL(blob);
      sessionObjectUrlMap.set(trimmed, objUrl);
      return { src: objUrl, source: 'cache', cachedOffline: true };
    } catch {
      // Distinguish CORS-restricted external host (still loadable via <img>) from genuine 404/403/network failures
      const imgLoadsCleanly = await probeImageElementLoad(trimmed, 5000);
      if (imgLoadsCleanly) {
        return { src: trimmed, source: 'cdn', cachedOffline: false };
      }
      failedBrandingUrlSet.add(trimmed);
      return { src: fallbackStaticUrl, source: 'static', cachedOffline: false };
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
  })().finally(() => {
    inFlightResolutionMap.delete(trimmed);
  });

  inFlightResolutionMap.set(trimmed, task);
  return task;
}

/**
 * Verifies a single branding slot's R2 CDN URL, Cache API readiness, CORS status, and R2 -> DB link.
 * Reconstructs canonical CDN URL when an R2 object exists in the bucket under `r2ObjectKey`.
 */
export async function verifyBrandingSlotHealth(params: {
  slotId: BrandingSlotId;
  assetUrl?: string | null;
  r2ObjectKey?: string | null;
  bucketHealth?: R2StorageHealthResult;
}): Promise<BrandingSlotDiagnosticResult> {
  const { slotId, assetUrl } = params;
  const cleanUrl = sanitizeBrandingUrlForRead(assetUrl);
  const extractedKey = params.r2ObjectKey || extractR2KeyFromUrl(cleanUrl);

  if (!cleanUrl && !extractedKey) {
    return {
      slotId,
      status: 'static_default',
      url: null,
      r2ObjectKey: null,
      repaired: false,
      cachedOffline: true,
      detail: 'Using bundled static fallback asset.',
    };
  }

  const headInfo = extractedKey ? params.bucketHealth?.objects?.[extractedKey] : undefined;
  const canonicalUrlFromR2 =
    headInfo?.exists && headInfo.publicUrl && isCdnHttpsUrl(headInfo.publicUrl)
      ? headInfo.publicUrl
      : null;

  const candidateUrl = cleanUrl || canonicalUrlFromR2;

  if (candidateUrl && isExpiredSignedUrl(candidateUrl)) {
    if (canonicalUrlFromR2 && !isExpiredSignedUrl(canonicalUrlFromR2)) {
      await warmBrandingAssetCache(canonicalUrlFromR2).catch(() => {});
      return {
        slotId,
        status: 'repaired',
        url: canonicalUrlFromR2,
        r2ObjectKey: extractedKey,
        repaired: true,
        cachedOffline: await isBrandingUrlCachedOffline(canonicalUrlFromR2),
        detail: 'Replaced expired signed URL with public Cloudflare R2 CDN URL.',
      };
    }
    return {
      slotId,
      status: 'expired_signed_url',
      url: candidateUrl,
      r2ObjectKey: extractedKey,
      repaired: false,
      cachedOffline: false,
      detail: 'URL is a pre-signed link that expired. Re-upload to Cloudflare R2 public CDN.',
    };
  }

  const ytMedia = parseYouTubeUrl(candidateUrl);
  const isVideoAsset =
    Boolean(candidateUrl && /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(candidateUrl));

  if (candidateUrl) {
    if (ytMedia) {
      const thumbOk = await probeImageElementLoad(ytMedia.fallbackPosterUrl, 5000);
      if (thumbOk) {
        return {
          slotId,
          status: 'healthy',
          url: candidateUrl,
          r2ObjectKey: extractedKey,
          repaired: false,
          cachedOffline: false,
          detail: `${ytMedia.formatLabel} video link verified and ready for click-to-play embed.`,
        };
      }
      return {
        slotId,
        status: 'broken_url',
        url: candidateUrl,
        r2ObjectKey: extractedKey,
        repaired: false,
        cachedOffline: false,
        detail: 'YouTube video thumbnail could not be reached. Verify the video ID and network.',
      };
    }

    if (isVideoAsset) {
      try {
        const headResp = await fetch(candidateUrl, { method: 'HEAD', mode: 'cors' });
        if (headResp.ok) {
          const repairedMeta = Boolean(
            (extractedKey && !params.r2ObjectKey) || (!cleanUrl && canonicalUrlFromR2)
          );
          return {
            slotId,
            status: repairedMeta ? 'repaired' : 'healthy',
            url: candidateUrl,
            r2ObjectKey: extractedKey,
            repaired: repairedMeta,
            cachedOffline: false,
            detail: 'Healthy streaming video URL verified on CDN.',
          };
        }
      } catch {
        // Check metadata via <video> fallback below
      }
      if (typeof document !== 'undefined') {
        const videoOk = await new Promise<boolean>((resolve) => {
          const el = document.createElement('video');
          el.preload = 'metadata';
          el.muted = true;
          let done = false;
          const t = window.setTimeout(() => {
            if (!done) {
              done = true;
              resolve(false);
            }
          }, 6000);
          el.onloadedmetadata = () => {
            if (!done) {
              done = true;
              window.clearTimeout(t);
              resolve(true);
            }
          };
          el.onerror = () => {
            if (!done) {
              done = true;
              window.clearTimeout(t);
              resolve(false);
            }
          };
          el.src = candidateUrl;
        });
        if (videoOk) {
          return {
            slotId,
            status: 'healthy',
            url: candidateUrl,
            r2ObjectKey: extractedKey,
            repaired: false,
            cachedOffline: false,
            detail: 'Video stream verified.',
          };
        }
      }
    } else {
      try {
        const resp = await fetch(candidateUrl, { method: 'GET', mode: 'cors' });
        if (resp.ok) {
          const blob = await resp.clone().blob();
          if (blob && blob.size > 0) {
            await warmBrandingAssetCache(candidateUrl, blob);
            const repairedMeta = Boolean((extractedKey && !params.r2ObjectKey) || (!cleanUrl && canonicalUrlFromR2));
            return {
              slotId,
              status: repairedMeta ? 'repaired' : 'healthy',
              url: candidateUrl,
              r2ObjectKey: extractedKey,
              repaired: repairedMeta,
              cachedOffline: true,
              detail: repairedMeta
                ? 'Healthy R2 CDN asset; repaired missing link metadata in Firestore.'
                : 'Healthy Cloudflare R2 CDN URL and cached offline in Cache API.',
            };
          }
        }
      } catch {
        // Fall through to <img> probe
      }

      const imgLoads = await probeImageElementLoad(candidateUrl, 5000);
      if (imgLoads) {
        return {
          slotId,
          status: 'cors_missing',
          url: candidateUrl,
          r2ObjectKey: extractedKey,
          repaired: false,
          cachedOffline: await isBrandingUrlCachedOffline(candidateUrl),
          detail:
            'Image loads in <img>, but the R2 public domain lacks CORS headers required for offline Cache API mirroring.',
        };
      }
    }
  }

  // If current URL failed but R2 HeadObject confirms the object exists at a refreshed public URL, repair it
  if (canonicalUrlFromR2 && canonicalUrlFromR2 !== cleanUrl) {
    const loads = await probeImageElementLoad(canonicalUrlFromR2, 5000);
    if (loads) {
      await warmBrandingAssetCache(canonicalUrlFromR2).catch(() => {});
      return {
        slotId,
        status: 'repaired',
        url: canonicalUrlFromR2,
        r2ObjectKey: extractedKey,
        repaired: true,
        cachedOffline: await isBrandingUrlCachedOffline(canonicalUrlFromR2),
        detail: 'Reconnected broken URL to canonical Cloudflare R2 public CDN URL.',
      };
    }
  }

  const bucketCheck = params.bucketHealth;
  if (bucketCheck?.status === 'r2_unconfigured') {
    return {
      slotId,
      status: 'r2_unconfigured',
      url: cleanUrl,
      r2ObjectKey: extractedKey,
      repaired: false,
      cachedOffline: false,
      detail: bucketCheck.detail,
    };
  }

  return {
    slotId,
    status: 'broken_url',
    url: cleanUrl,
    r2ObjectKey: extractedKey,
    repaired: false,
    cachedOffline: false,
    detail:
      headInfo && !headInfo.exists
        ? 'Object key is missing in Cloudflare R2 bucket. Re-upload or select a curated preset.'
        : 'Image URL returned 404/error from CDN. Re-upload asset to Cloudflare R2.',
  };
}

export async function evictBrandingAssetCache(
  oldUrl?: string | null,
  activeUrls: Array<string | null | undefined> = []
): Promise<void> {
  if (!oldUrl || !isCdnHttpsUrl(oldUrl)) return;
  if (activeUrls.some((u) => u === oldUrl)) return;

  const objUrl = sessionObjectUrlMap.get(oldUrl);
  if (objUrl) {
    sessionObjectUrlMap.delete(oldUrl);
    try {
      URL.revokeObjectURL(objUrl);
    } catch {
      // ignore revoke errors
    }
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(BRANDING_CACHE_API_NAME);
      await cache.delete(oldUrl);
    } catch {
      // ignore Cache API delete errors
    }
  }
}

export async function clearAllBrandingAssetCaches(): Promise<void> {
  sessionObjectUrlMap.forEach((objUrl) => {
    try {
      URL.revokeObjectURL(objUrl);
    } catch {
      // ignore revoke errors
    }
  });
  sessionObjectUrlMap.clear();
  inFlightResolutionMap.clear();

  if (typeof window !== 'undefined') {
    if (window.localStorage) {
      try {
        window.localStorage.removeItem(BRANDING_URL_MAP_STORAGE_KEY);
        window.localStorage.removeItem(BOOT_LOGO_STORAGE_KEY);
      } catch {
        // ignore storage removal errors
      }
    }
    if ('caches' in window) {
      try {
        await window.caches.delete(BRANDING_CACHE_API_NAME);
      } catch {
        // ignore Cache API delete errors
      }
    }
  }
}

// =========================================================================
// PRODUCT CATALOG PHOTOGRAPHY OFFLINE CACHE (sokopos-product-photos-v1)
// =========================================================================

const productPhotoObjectUrlMap = new Map<string, string>();
const inFlightProductPhotoMap = new Map<string, Promise<ResolvedProductPhoto>>();

export interface ResolvedProductPhoto {
  src: string | null;
  source: 'cache' | 'cdn' | 'none';
  cachedOffline: boolean;
}

export function getSynchronouslyCachedProductPhotoUrl(cdnUrl?: string | null): string | null {
  if (!cdnUrl || !isCdnHttpsUrl(cdnUrl) || isExpiredSignedUrl(cdnUrl)) return null;
  return productPhotoObjectUrlMap.get(cdnUrl.trim()) || null;
}

export async function warmProductPhotoCache(
  cdnUrl: string,
  preloadedBlob?: Blob
): Promise<boolean> {
  if (typeof window === 'undefined' || !isCdnHttpsUrl(cdnUrl) || isExpiredSignedUrl(cdnUrl)) {
    return false;
  }
  const cleanUrl = cdnUrl.trim();

  if (preloadedBlob && preloadedBlob.size > 0) {
    if (!productPhotoObjectUrlMap.has(cleanUrl)) {
      productPhotoObjectUrlMap.set(cleanUrl, URL.createObjectURL(preloadedBlob));
    }
    if ('caches' in window) {
      try {
        const cache = await window.caches.open(PRODUCT_PHOTOS_CACHE_API_NAME);
        const syntheticResp = new Response(preloadedBlob, {
          status: 200,
          statusText: 'OK',
          headers: {
            'Content-Type': preloadedBlob.type || 'image/webp',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
        await cache.put(cleanUrl, syntheticResp);
      } catch {
        // ignore Cache API quota errors
      }
    }
    return true;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  if (productPhotoObjectUrlMap.has(cleanUrl)) {
    return true;
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(cleanUrl, {
      method: 'GET',
      mode: 'cors',
      signal: controller.signal,
    });
    if (!resp.ok) return false;
    const blob = await resp.clone().blob();
    if (!blob || blob.size === 0) return false;

    if (!productPhotoObjectUrlMap.has(cleanUrl)) {
      productPhotoObjectUrlMap.set(cleanUrl, URL.createObjectURL(blob));
    }
    if ('caches' in window) {
      try {
        const cache = await window.caches.open(PRODUCT_PHOTOS_CACHE_API_NAME);
        await cache.put(cleanUrl, resp);
      } catch {
        // ignore Cache API quota errors
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function resolveProductPhotoForDisplay(
  cdnUrl?: string | null
): Promise<ResolvedProductPhoto> {
  if (!cdnUrl || typeof cdnUrl !== 'string') {
    return { src: null, source: 'none', cachedOffline: false };
  }
  const trimmed = cdnUrl.trim();
  if (!trimmed || isLegacyDataUri(trimmed) || !isCdnHttpsUrl(trimmed) || isExpiredSignedUrl(trimmed)) {
    return { src: null, source: 'none', cachedOffline: false };
  }

  const existingObjUrl = productPhotoObjectUrlMap.get(trimmed);
  if (existingObjUrl) {
    return { src: existingObjUrl, source: 'cache', cachedOffline: true };
  }

  const pending = inFlightProductPhotoMap.get(trimmed);
  if (pending) return pending;

  const task = (async (): Promise<ResolvedProductPhoto> => {
    // 1. Check Cache API for instant offline hit
    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const cache = await window.caches.open(PRODUCT_PHOTOS_CACHE_API_NAME);
        const matched = await cache.match(trimmed);
        if (matched) {
          if (matched.type === 'opaque') {
            return { src: trimmed, source: 'cache', cachedOffline: true };
          }
          const blob = await matched.blob();
          if (blob && blob.size > 0) {
            const objUrl = productPhotoObjectUrlMap.get(trimmed) || URL.createObjectURL(blob);
            productPhotoObjectUrlMap.set(trimmed, objUrl);
            return { src: objUrl, source: 'cache', cachedOffline: true };
          }
        }
      } catch {
        // proceed to network check
      }
    }

    // 2. If offline and not in cache, return null immediately for Category Color Monogram fallback
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { src: null, source: 'none', cachedOffline: false };
    }

    // 3. Fetch from R2 CDN with CORS & store in Cache API
    const controller = new AbortController();
    const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 8000) : null;
    try {
      const resp = await fetch(trimmed, {
        method: 'GET',
        mode: 'cors',
        signal: controller.signal,
      });
      if (!resp.ok) {
        return { src: null, source: 'none', cachedOffline: false };
      }
      const blob = await resp.clone().blob();
      if (!blob || blob.size === 0) {
        return { src: null, source: 'none', cachedOffline: false };
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const cache = await window.caches.open(PRODUCT_PHOTOS_CACHE_API_NAME);
          await cache.put(trimmed, resp);
        } catch {
          // ignore cache write failure
        }
      }
      const objUrl = productPhotoObjectUrlMap.get(trimmed) || URL.createObjectURL(blob);
      productPhotoObjectUrlMap.set(trimmed, objUrl);
      return { src: objUrl, source: 'cache', cachedOffline: true };
    } catch {
      const imgLoads = await probeImageElementLoad(trimmed, 4500);
      if (imgLoads) {
        return { src: trimmed, source: 'cdn', cachedOffline: false };
      }
      return { src: null, source: 'none', cachedOffline: false };
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
  })().finally(() => {
    inFlightProductPhotoMap.delete(trimmed);
  });

  inFlightProductPhotoMap.set(trimmed, task);
  return task;
}

export async function evictProductPhotoCache(
  oldUrl?: string | null,
  activeUrls: Array<string | null | undefined> = []
): Promise<void> {
  if (!oldUrl || !isCdnHttpsUrl(oldUrl)) return;
  const trimmed = oldUrl.trim();
  if (activeUrls.some((u) => u?.trim() === trimmed)) return;

  const objUrl = productPhotoObjectUrlMap.get(trimmed);
  if (objUrl) {
    productPhotoObjectUrlMap.delete(trimmed);
    try {
      URL.revokeObjectURL(objUrl);
    } catch {
      // ignore revoke error
    }
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cache = await window.caches.open(PRODUCT_PHOTOS_CACHE_API_NAME);
      await cache.delete(trimmed);
    } catch {
      // ignore Cache API delete error
    }
  }
}

export async function warmCatalogProductPhotoBatch(urls: Array<string | null | undefined>): Promise<void> {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return;
  }
  const uniqueUrls = Array.from(
    new Set(
      urls
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter((u) => isCdnHttpsUrl(u) && !isExpiredSignedUrl(u) && !productPhotoObjectUrlMap.has(u))
    )
  ).slice(0, 24);

  if (uniqueUrls.length === 0) return;

  const CONCURRENCY = 4;
  for (let i = 0; i < uniqueUrls.length; i += CONCURRENCY) {
    const slice = uniqueUrls.slice(i, i + CONCURRENCY);
    await Promise.all(slice.map((u) => resolveProductPhotoForDisplay(u).catch(() => null)));
  }
}

// =========================================================================
// TIER 1 R2 JSON MANIFESTS, PRIVATE BI ARCHIVES & PURGED SALES BACKUPS
// =========================================================================

const R2_PUBLIC_MANIFEST_URL_KEY = 'sokopos_r2_manifest_url_v1';

export interface PublicPlatformConfigManifest extends PlatformSettings {
  version?: number;
  tiers?: PricingTier[];
}

export async function fetchPublicPlatformConfigManifest(
  forceRefresh = false
): Promise<{
  found: boolean;
  manifestUrl: string | null;
  pricingUrl: string | null;
  manifest: PublicPlatformConfigManifest | null;
  legacyPricingDetected?: boolean;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { found: false, manifestUrl: null, pricingUrl: null, manifest: null };
  }

  let knownManifestUrl: string | null = null;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const saved = window.localStorage.getItem(R2_PUBLIC_MANIFEST_URL_KEY);
      if (saved && isCdnHttpsUrl(saved)) {
        knownManifestUrl = saved;
      }
    } catch {
      // ignore storage errors
    }
  }

  // Try direct CDN manifest URL first when already discovered (0 backend hops, 0 Firestore reads)
  if (knownManifestUrl) {
    try {
      const cdnTarget = forceRefresh
        ? `${knownManifestUrl}${knownManifestUrl.includes('?') ? '&' : '?'}t=${Date.now()}`
        : knownManifestUrl;
      const cdnResp = await fetch(cdnTarget, {
        method: 'GET',
        mode: 'cors',
        cache: forceRefresh ? 'no-store' : 'default',
      });
      if (cdnResp.ok) {
        const data = (await cdnResp.json().catch(() => null)) as PublicPlatformConfigManifest | null;
        if (data && typeof data === 'object') {
          const legacyPricingDetected = hasLegacyTierPricing(data.tiers);
          const normalizedTiers = Array.isArray(data.tiers)
            ? normalizePricingTiersArray(data.tiers) || data.tiers
            : data.tiers;
          return {
            found: true,
            manifestUrl: knownManifestUrl,
            pricingUrl: knownManifestUrl.replace(/public-manifest\.json$/i, 'pricing-tiers.json'),
            manifest: normalizedTiers ? { ...data, tiers: normalizedTiers } : data,
            legacyPricingDetected,
          };
        }
      }
    } catch {
      // Fall back to /api/platform-config/public if CDN CORS or path misses
    }
  }

  try {
    const apiUrl = resolveApiUrl(
      forceRefresh ? `/api/platform-config/public?t=${Date.now()}` : '/api/platform-config/public'
    );
    const resp = await fetch(apiUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: forceRefresh ? 'no-store' : 'default',
    });
    if (!resp.ok) {
      return { found: false, manifestUrl: knownManifestUrl, pricingUrl: null, manifest: null };
    }
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      found?: boolean;
      manifestUrl?: string | null;
      pricingUrl?: string | null;
      manifest?: PublicPlatformConfigManifest | null;
      legacyPricingDetected?: boolean;
    } | null;

    if (json?.manifestUrl && isCdnHttpsUrl(json.manifestUrl) && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(R2_PUBLIC_MANIFEST_URL_KEY, json.manifestUrl);
      } catch {
        // ignore storage errors
      }
    }

    if (json?.ok && json?.found && json?.manifest && typeof json.manifest === 'object') {
      const legacyPricingDetected =
        Boolean(json.legacyPricingDetected) || hasLegacyTierPricing(json.manifest.tiers);
      const normalizedTiers = Array.isArray(json.manifest.tiers)
        ? normalizePricingTiersArray(json.manifest.tiers) || json.manifest.tiers
        : json.manifest.tiers;
      return {
        found: true,
        manifestUrl: json.manifestUrl || null,
        pricingUrl: json.pricingUrl || null,
        manifest: normalizedTiers ? { ...json.manifest, tiers: normalizedTiers } : json.manifest,
        legacyPricingDetected,
      };
    }

    return {
      found: false,
      manifestUrl: json?.manifestUrl || null,
      pricingUrl: json?.pricingUrl || null,
      manifest: null,
    };
  } catch {
    return { found: false, manifestUrl: knownManifestUrl, pricingUrl: null, manifest: null };
  }
}

export async function publishPlatformManifestToR2(params: {
  settings?: Partial<PlatformSettings>;
  tiers?: PricingTier[];
  clearAllSlots?: boolean;
}): Promise<{
  ok: boolean;
  manifestUrl?: string | null;
  pricingUrl?: string | null;
  manifest?: PublicPlatformConfigManifest | null;
  error?: string;
}> {
  if (!auth.currentUser) {
    return { ok: false, error: 'Verified Platform Support sign-in required.' };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch(resolveApiUrl('/api/admin/platform-manifest/publish'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(params),
    });
    const json = (await resp.json().catch(() => ({}))) as any;
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || `Manifest publish failed (HTTP ${resp.status})` };
    }
    if (json?.manifestUrl && isCdnHttpsUrl(json.manifestUrl) && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(R2_PUBLIC_MANIFEST_URL_KEY, json.manifestUrl);
      } catch {
        // ignore storage error
      }
    }
    return {
      ok: true,
      manifestUrl: json.manifestUrl || null,
      pricingUrl: json.pricingUrl || null,
      manifest: json.manifest || null,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error publishing platform manifest to R2.' };
  }
}

export async function fetchTenantBiArchiveFromR2(
  businessId: string,
  years?: string[]
): Promise<{
  ok: boolean;
  configured: boolean;
  archivesByYear: Record<string, AnalyticsDailyRollup[]>;
  rollups: AnalyticsDailyRollup[];
}> {
  if (!auth.currentUser || !businessId || businessId === 'biz-demo') {
    return { ok: false, configured: false, archivesByYear: {}, rollups: [] };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, configured: false, archivesByYear: {}, rollups: [] };
  }

  try {
    const token = await auth.currentUser.getIdToken();
    const qs = new URLSearchParams({ businessId });
    if (years && years.length > 0) {
      qs.set('years', years.join(','));
    }
    const resp = await fetch(resolveApiUrl(`/api/storage/bi-archive?${qs.toString()}`), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    const json = (await resp.json().catch(() => null)) as any;
    if (!resp.ok || !json?.ok) {
      return { ok: false, configured: false, archivesByYear: {}, rollups: [] };
    }
    return {
      ok: true,
      configured: Boolean(json.configured),
      archivesByYear: json.archivesByYear || {},
      rollups: Array.isArray(json.rollups) ? (json.rollups as AnalyticsDailyRollup[]) : [],
    };
  } catch {
    return { ok: false, configured: false, archivesByYear: {}, rollups: [] };
  }
}

export async function compactTenantBiRollupsToR2(
  businessId: string,
  rollups: AnalyticsDailyRollup[]
): Promise<{
  ok: boolean;
  compactedIds: string[];
  yearsUpdated: string[];
  totalArchivedCount: number;
  error?: string;
}> {
  if (!auth.currentUser || !businessId || businessId === 'biz-demo' || rollups.length === 0) {
    return { ok: false, compactedIds: [], yearsUpdated: [], totalArchivedCount: 0 };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch(resolveApiUrl('/api/storage/bi-archive/compact'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ businessId, rollups }),
    });
    const json = (await resp.json().catch(() => ({}))) as any;
    if (!resp.ok || !json?.ok) {
      return {
        ok: false,
        compactedIds: [],
        yearsUpdated: [],
        totalArchivedCount: 0,
        error: json?.error || `BI archive compaction failed (HTTP ${resp.status})`,
      };
    }
    return {
      ok: true,
      compactedIds: Array.isArray(json.compactedIds) ? json.compactedIds : [],
      yearsUpdated: Array.isArray(json.yearsUpdated) ? json.yearsUpdated : [],
      totalArchivedCount: Number(json.totalArchivedCount || 0),
    };
  } catch (err: any) {
    return {
      ok: false,
      compactedIds: [],
      yearsUpdated: [],
      totalArchivedCount: 0,
      error: err?.message || 'Failed to compact BI rollups to R2.',
    };
  }
}

export async function uploadSalesBackupToR2(
  businessId: string,
  backup: StoreSalesBackup
): Promise<{ ok: boolean; objectKey?: string; error?: string }> {
  if (!auth.currentUser || !businessId || businessId === 'biz-demo') {
    return { ok: false, error: 'Authenticated store session required for R2 backup.' };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch(resolveApiUrl('/api/storage/sales-backup'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ businessId, backup }),
    });
    const json = (await resp.json().catch(() => ({}))) as any;
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || `R2 backup upload failed (HTTP ${resp.status})` };
    }
    return { ok: true, objectKey: json.objectKey };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to upload purged sales backup to R2.' };
  }
}

export async function fetchTenantSalesBackupIndexFromR2(
  businessId: string
): Promise<{ ok: boolean; backups: Partial<StoreSalesBackup>[] }> {
  if (!auth.currentUser || !businessId || businessId === 'biz-demo') {
    return { ok: false, backups: [] };
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const resp = await fetch(
      resolveApiUrl(`/api/storage/sales-backup?businessId=${encodeURIComponent(businessId)}`),
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      }
    );
    const json = (await resp.json().catch(() => null)) as any;
    if (!resp.ok || !json?.ok || !Array.isArray(json.backups)) {
      return { ok: false, backups: [] };
    }
    return { ok: true, backups: json.backups };
  } catch {
    return { ok: false, backups: [] };
  }
}

export async function fetchSingleSalesBackupFromR2(
  businessId: string,
  backupId: string
): Promise<StoreSalesBackup | null> {
  if (!auth.currentUser || !businessId || !backupId || businessId === 'biz-demo') {
    return null;
  }
  try {
    const token = await auth.currentUser.getIdToken();
    const qs = new URLSearchParams({ businessId, backupId });
    const resp = await fetch(resolveApiUrl(`/api/storage/sales-backup?${qs.toString()}`), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    const json = (await resp.json().catch(() => null)) as any;
    if (!resp.ok || !json?.ok || !json?.backup) {
      return null;
    }
    return json.backup as StoreSalesBackup;
  } catch {
    return null;
  }
}


