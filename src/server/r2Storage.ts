import crypto from 'crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { BrandingSlotId } from '../types';
import { isValidSectionSlotId } from '../config/landingSectionRegistry';

export const PLATFORM_PUBLIC_MANIFEST_KEY = 'platform/config/public-manifest.json';
export const PLATFORM_PRICING_TIERS_KEY = 'platform/config/pricing-tiers.json';
export const PLATFORM_TELEMETRY_MIGRATION_KEY = 'platform/telemetry/migration-state.json';
export const PLATFORM_TELEMETRY_MILESTONES_KEY = 'platform/telemetry/milestones.json';

export const ALLOWED_PLATFORM_BRANDING_SLOTS: readonly BrandingSlotId[] = [
  'logo',
  'favicon',
  'hero',
  'partner_logo',
  'industry_retail',
  'industry_bars',
  'industry_supermarkets',
  'industry_pharmacies',
] as const;

export const MAX_R2_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB hard server limit for images
export const MAX_R2_HERO_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB limit for hero/section showcase videos

export type R2StorageScope = 'tenant' | 'platform' | 'product' | 'avatar';

const SAFE_BUSINESS_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_AVATAR_SUBJECT_REGEX = /^[a-zA-Z0-9_.-]{1,128}$/;
const PLATFORM_KEY_REGEX =
  /^platform\/(logo|favicon|hero|partner_logo|industry_retail|industry_bars|industry_supermarkets|industry_pharmacies|section_[a-z0-9_]{2,48})\/[a-zA-Z0-9_.-]{1,220}$/;
const TENANT_KEY_REGEX = /^[a-zA-Z0-9_-]{1,128}\/branding\/[a-zA-Z0-9_.-]{1,220}$/;
const PRODUCT_KEY_REGEX = /^[a-zA-Z0-9_-]{1,128}\/products\/[a-zA-Z0-9_.-]{1,220}$/;
const AVATAR_KEY_REGEX =
  /^[a-zA-Z0-9_-]{1,128}\/avatars\/[a-zA-Z0-9_.-]{1,128}\/[a-zA-Z0-9_.-]{1,220}$/;

export interface R2ConfigStatus {
  configured: boolean;
  missingVars: string[];
  publicBaseUrl: string | null;
  bucketConfigured: boolean;
}

export interface R2ResolvedConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string;
}

export function normalizeR2PublicBaseUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function getR2ConfigStatus(): R2ConfigStatus {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = normalizeR2PublicBaseUrl(process.env.R2_PUBLIC_BASE_URL);

  const missingVars: string[] = [];
  if (!accountId) missingVars.push('R2_ACCOUNT_ID');
  if (!accessKeyId) missingVars.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missingVars.push('R2_SECRET_ACCESS_KEY');
  if (!bucketName) missingVars.push('R2_BUCKET_NAME');
  if (!publicBaseUrl) missingVars.push('R2_PUBLIC_BASE_URL');

  return {
    configured: missingVars.length === 0,
    missingVars,
    publicBaseUrl,
    bucketConfigured: Boolean(bucketName),
  };
}

function getResolvedR2Config(): R2ResolvedConfig {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = String(process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = normalizeR2PublicBaseUrl(process.env.R2_PUBLIC_BASE_URL);

  const status = getR2ConfigStatus();
  if (!status.configured || !publicBaseUrl) {
    throw new Error(
      `Cloudflare R2 storage is not fully configured on the server (missing: ${status.missingVars.join(', ')}).`
    );
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl,
  };
}

let cachedClientKey = '';
let cachedS3Client: S3Client | null = null;

function getR2S3Client(cfg: R2ResolvedConfig): S3Client {
  const cacheSignature = `${cfg.accountId}:${cfg.accessKeyId}:${cfg.bucketName}`;
  if (cachedS3Client && cachedClientKey === cacheSignature) {
    return cachedS3Client;
  }
  cachedS3Client = new S3Client({
    region: 'auto',
    endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    forcePathStyle: true,
  });
  cachedClientKey = cacheSignature;
  return cachedS3Client;
}

export function isValidPlatformSlotId(value: unknown): value is BrandingSlotId {
  return (
    typeof value === 'string' &&
    ((ALLOWED_PLATFORM_BRANDING_SLOTS as readonly string[]).includes(value) ||
      isValidSectionSlotId(value))
  );
}

export function sanitizeBusinessIdForR2(businessId: unknown): string {
  const clean = String(businessId || '').trim();
  if (
    !clean ||
    clean === 'biz-demo' ||
    clean === 'platform' ||
    clean.includes('..') ||
    !SAFE_BUSINESS_ID_REGEX.test(clean)
  ) {
    throw new Error('Invalid or forbidden tenant businessId for R2 storage scope.');
  }
  return clean;
}

export function sanitizeAvatarSubjectId(subjectId: unknown): string {
  const clean = String(subjectId || '').trim();
  if (!clean || clean.includes('..') || clean === '.' || clean === '..' || !SAFE_AVATAR_SUBJECT_REGEX.test(clean)) {
    throw new Error('Invalid user subjectId for R2 avatar storage scope.');
  }
  return clean;
}

export function isObjectKeyOwnedByScope(
  objectKey: unknown,
  scope: R2StorageScope,
  businessId?: string,
  subjectId?: string
): objectKey is string {
  if (typeof objectKey !== 'string') return false;
  const key = objectKey.trim();
  if (!key || key.length > 512 || key.startsWith('/') || key.includes('\\') || key.includes('..')) {
    return false;
  }
  if (scope === 'platform') {
    return PLATFORM_KEY_REGEX.test(key);
  }
  if (!businessId) return false;
  let safeBizId: string;
  try {
    safeBizId = sanitizeBusinessIdForR2(businessId);
  } catch {
    return false;
  }
  if (scope === 'product') {
    return key.startsWith(`${safeBizId}/products/`) && PRODUCT_KEY_REGEX.test(key);
  }
  if (scope === 'avatar') {
    if (!key.startsWith(`${safeBizId}/avatars/`) || !AVATAR_KEY_REGEX.test(key)) {
      return false;
    }
    if (subjectId !== undefined) {
      try {
        const safeSubject = sanitizeAvatarSubjectId(subjectId);
        return key.startsWith(`${safeBizId}/avatars/${safeSubject}/`);
      } catch {
        return false;
      }
    }
    return true;
  }
  return key.startsWith(`${safeBizId}/branding/`) && TENANT_KEY_REGEX.test(key);
}

interface DetectedImageFormat {
  contentType: string;
  ext: 'png' | 'jpg' | 'webp' | 'ico' | 'svg' | 'mp4' | 'webm' | 'mov';
}

function isPngMagic(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isJpegMagic(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isWebpMagic(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function isIcoMagic(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x00 &&
    buf[1] === 0x00 &&
    (buf[2] === 0x01 || buf[2] === 0x02) &&
    buf[3] === 0x00
  );
}

function detectIsoBmffVideo(buf: Buffer): { contentType: string; ext: 'mp4' | 'mov' } | null {
  if (buf.length < 12) return null;
  if (buf.subarray(4, 8).toString('ascii') !== 'ftyp') return null;
  const majorBrand = buf.subarray(8, 12).toString('ascii').toLowerCase();
  if (majorBrand === 'qt  ') {
    return { contentType: 'video/quicktime', ext: 'mov' };
  }
  return { contentType: 'video/mp4', ext: 'mp4' };
}

function isWebmMagic(buf: Buffer, declaredMime?: string, originalName?: string): boolean {
  if (buf.length < 16) return false;
  const isEbml = buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  if (!isEbml) return false;
  const headerAscii = buf.subarray(0, Math.min(buf.length, 64)).toString('ascii').toLowerCase();
  const lowerName = String(originalName || '').toLowerCase();
  const lowerMime = String(declaredMime || '').toLowerCase();
  return headerAscii.includes('webm') || lowerMime.includes('webm') || lowerName.endsWith('.webm');
}

function validateSafeSvgText(buf: Buffer): boolean {
  const sample = buf.toString('utf8');
  const trimmed = sample.trimStart();
  if (!trimmed.includes('<svg')) return false;
  const dangerousPatterns = [
    /<!\s*(doctype|entity)\b/i,
    /<\s*script\b/i,
    /<\s*(foreignObject|iframe|object|embed|applet|animate|animateTransform|animateMotion|set|use|feImage)\b/i,
    /\bon[a-z]+\s*=/i,
    /javascript\s*:/i,
    /vbscript\s*:/i,
    /data\s*:\s*(text\/html|application\/xhtml|image\/svg)/i,
    /\b(?:xlink:)?href\s*=\s*["']\s*(?!#)/i,
    /&#x?[0-9a-f]+;/i,
    /@import\b/i,
    /expression\s*\(/i,
    /url\s*\(\s*["']?\s*(?!#)/i,
  ];
  return !dangerousPatterns.some((re) => re.test(sample));
}

export function validateImageUploadPayload(
  buffer: Buffer,
  declaredMime?: string,
  originalName?: string,
  options?: { allowVideo?: boolean; disallowSvg?: boolean }
): DetectedImageFormat {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  const normalizedMime = String(declaredMime || '').trim().toLowerCase();
  const lowerName = String(originalName || '').trim().toLowerCase();

  if (options?.allowVideo) {
    const isoVideo = detectIsoBmffVideo(buffer);
    if (isoVideo) {
      if (buffer.length > MAX_R2_HERO_VIDEO_BYTES) {
        throw new Error('Uploaded showcase video exceeds the 25 MB server limit.');
      }
      return isoVideo;
    }
    if (isWebmMagic(buffer, normalizedMime, lowerName)) {
      if (buffer.length > MAX_R2_HERO_VIDEO_BYTES) {
        throw new Error('Uploaded showcase video exceeds the 25 MB server limit.');
      }
      return { contentType: 'video/webm', ext: 'webm' };
    }
  }

  if (buffer.length > MAX_R2_IMAGE_BYTES) {
    throw new Error('Uploaded image exceeds the 5 MB server limit.');
  }

  if (isPngMagic(buffer)) {
    return { contentType: 'image/png', ext: 'png' };
  }
  if (isJpegMagic(buffer)) {
    return { contentType: 'image/jpeg', ext: 'jpg' };
  }
  if (isWebpMagic(buffer)) {
    return { contentType: 'image/webp', ext: 'webp' };
  }
  if (!options?.disallowSvg && isIcoMagic(buffer)) {
    return { contentType: 'image/x-icon', ext: 'ico' };
  }

  const looksLikeSvg =
    normalizedMime === 'image/svg+xml' ||
    lowerName.endsWith('.svg') ||
    buffer.subarray(0, 512).toString('utf8').toLowerCase().includes('<svg');

  if (looksLikeSvg && !options?.disallowSvg) {
    if (!validateSafeSvgText(buffer)) {
      throw new Error('SVG file failed security sanitization (disallowed script or active content).');
    }
    return { contentType: 'image/svg+xml', ext: 'svg' };
  }

  throw new Error(
    options?.allowVideo
      ? 'Unsupported or corrupted media format. Allowed formats: PNG, JPEG, WebP, sanitized SVG, MP4, WebM, or MOV.'
      : options?.disallowSvg
      ? 'Unsupported profile photo format. Please upload a PNG, JPEG, or WebP photo.'
      : 'Unsupported or corrupted image format. Allowed formats: PNG, JPEG, WebP, ICO, or sanitized SVG.'
  );
}

function buildSafeBaseFilename(originalName: string | undefined, fallback: string): string {
  const base = String(originalName || fallback)
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || fallback;
}

export function buildR2ObjectKey(params: {
  scope: R2StorageScope;
  businessId?: string;
  slotId?: BrandingSlotId;
  productId?: string;
  subjectId?: string;
  originalName?: string;
  ext: string;
}): string {
  const ts = Date.now();
  const shortUuid = crypto.randomBytes(6).toString('hex');
  const safeExt = params.ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webp';

  if (params.scope === 'platform') {
    if (!isValidPlatformSlotId(params.slotId)) {
      throw new Error('Invalid platform branding slotId.');
    }
    const base = buildSafeBaseFilename(params.originalName, params.slotId);
    return `platform/${params.slotId}/${ts}-${shortUuid}-${base}.${safeExt}`;
  }

  const safeBizId = sanitizeBusinessIdForR2(params.businessId);
  if (params.scope === 'product') {
    const cleanProdPrefix = String(params.productId || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '')
      .slice(0, 32);
    const base = buildSafeBaseFilename(params.originalName, cleanProdPrefix || 'sku');
    const prodSeg = cleanProdPrefix ? `${cleanProdPrefix}-` : '';
    return `${safeBizId}/products/${prodSeg}${ts}-${shortUuid}-${base}.${safeExt}`;
  }

  if (params.scope === 'avatar') {
    const safeSubject = sanitizeAvatarSubjectId(params.subjectId);
    const base = buildSafeBaseFilename(params.originalName, 'avatar');
    return `${safeBizId}/avatars/${safeSubject}/${ts}-${shortUuid}-${base}.${safeExt}`;
  }

  const base = buildSafeBaseFilename(params.originalName, 'logo');
  return `${safeBizId}/branding/${ts}-${shortUuid}-${base}.${safeExt}`;
}

export function buildR2PublicUrl(publicBaseUrl: string, objectKey: string): string {
  const cleanKey = objectKey.replace(/^\/+/, '');
  return `${publicBaseUrl}/${cleanKey}`;
}

export async function uploadImageToR2(params: {
  scope: R2StorageScope;
  businessId?: string;
  slotId?: BrandingSlotId;
  productId?: string;
  subjectId?: string;
  buffer: Buffer;
  declaredMime?: string;
  originalName?: string;
  uploadedByUid?: string;
}): Promise<{
  objectKey: string;
  publicUrl: string;
  contentType: string;
  bytes: number;
}> {
  const cfg = getResolvedR2Config();
  const allowVideo =
    params.scope === 'platform' &&
    (params.slotId === 'hero' || isValidSectionSlotId(params.slotId));
  const disallowSvg = params.scope === 'avatar';
  const detected = validateImageUploadPayload(
    params.buffer,
    params.declaredMime,
    params.originalName,
    { allowVideo, disallowSvg }
  );
  const objectKey = buildR2ObjectKey({
    scope: params.scope,
    businessId: params.businessId,
    slotId: params.slotId,
    productId: params.productId,
    subjectId: params.subjectId,
    originalName: params.originalName,
    ext: detected.ext,
  });

  if (!isObjectKeyOwnedByScope(objectKey, params.scope, params.businessId, params.subjectId)) {
    throw new Error('Generated R2 key failed scope ownership verification.');
  }

  const client = getR2S3Client(cfg);
  await client.send(
    new PutObjectCommand({
      Bucket: cfg.bucketName,
      Key: objectKey,
      Body: params.buffer,
      ContentType: detected.contentType,
      CacheControl: 'public, max-age=31536000, immutable',
      Metadata: {
        scope: params.scope,
        ...(params.businessId ? { businessid: sanitizeBusinessIdForR2(params.businessId) } : {}),
        ...(params.slotId ? { slotid: params.slotId } : {}),
        ...(params.productId ? { productid: params.productId.slice(0, 64) } : {}),
        ...(params.subjectId ? { subjectid: sanitizeAvatarSubjectId(params.subjectId).slice(0, 64) } : {}),
        ...(params.uploadedByUid ? { uploadedby: params.uploadedByUid.slice(0, 64) } : {}),
      },
    })
  );

  return {
    objectKey,
    publicUrl: buildR2PublicUrl(cfg.publicBaseUrl, objectKey),
    contentType: detected.contentType,
    bytes: params.buffer.length,
  };
}

export async function deleteImageFromR2(params: {
  scope: R2StorageScope;
  businessId?: string;
  subjectId?: string;
  objectKey: string;
}): Promise<{ deleted: boolean; objectKey: string }> {
  if (!isObjectKeyOwnedByScope(params.objectKey, params.scope, params.businessId, params.subjectId)) {
    throw new Error('Object key is outside your authorized R2 tenant prefix.');
  }
  const cfg = getResolvedR2Config();
  const client = getR2S3Client(cfg);
  await client.send(
    new DeleteObjectCommand({
      Bucket: cfg.bucketName,
      Key: params.objectKey.trim(),
    })
  );
  return { deleted: true, objectKey: params.objectKey.trim() };
}

export async function headR2Object(params: {
  scope: R2StorageScope;
  businessId?: string;
  objectKey: string;
}): Promise<{
  exists: boolean;
  objectKey: string;
  publicUrl: string | null;
  contentType?: string;
  contentLength?: number;
  error?: string;
}> {
  if (!isObjectKeyOwnedByScope(params.objectKey, params.scope, params.businessId)) {
    return {
      exists: false,
      objectKey: String(params.objectKey || ''),
      publicUrl: null,
      error: 'Object key is outside authorized scope.',
    };
  }
  try {
    const cfg = getResolvedR2Config();
    const client = getR2S3Client(cfg);
    const resp = await client.send(
      new HeadObjectCommand({
        Bucket: cfg.bucketName,
        Key: params.objectKey.trim(),
      })
    );
    return {
      exists: true,
      objectKey: params.objectKey.trim(),
      publicUrl: buildR2PublicUrl(cfg.publicBaseUrl, params.objectKey.trim()),
      contentType: resp.ContentType,
      contentLength: resp.ContentLength,
    };
  } catch (err: any) {
    const statusCode = err?.$metadata?.httpStatusCode;
    return {
      exists: false,
      objectKey: params.objectKey.trim(),
      publicUrl: null,
      error:
        statusCode === 404 || err?.name === 'NotFound'
          ? 'Object not found in Cloudflare R2 bucket'
          : err?.message || 'R2 HeadObject check failed',
    };
  }
}

export async function checkR2BucketHealth(): Promise<{
  configured: boolean;
  reachable: boolean;
  missingVars: string[];
  publicBaseUrl: string | null;
  error?: string;
}> {
  const status = getR2ConfigStatus();
  if (!status.configured) {
    return {
      configured: false,
      reachable: false,
      missingVars: status.missingVars,
      publicBaseUrl: status.publicBaseUrl,
      error: `Missing R2 server env vars: ${status.missingVars.join(', ')}`,
    };
  }
  try {
    const cfg = getResolvedR2Config();
    const client = getR2S3Client(cfg);
    await client.send(new HeadBucketCommand({ Bucket: cfg.bucketName }));
    return {
      configured: true,
      reachable: true,
      missingVars: [],
      publicBaseUrl: cfg.publicBaseUrl,
    };
  } catch (err: any) {
    return {
      configured: true,
      reachable: false,
      missingVars: [],
      publicBaseUrl: status.publicBaseUrl,
      error: err?.message || 'Failed to reach Cloudflare R2 bucket',
    };
  }
}

export function getR2PublicConfigUrls(): {
  configured: boolean;
  manifestUrl: string | null;
  pricingUrl: string | null;
} {
  const status = getR2ConfigStatus();
  if (!status.configured || !status.publicBaseUrl) {
    return { configured: false, manifestUrl: null, pricingUrl: null };
  }
  return {
    configured: true,
    manifestUrl: buildR2PublicUrl(status.publicBaseUrl, PLATFORM_PUBLIC_MANIFEST_KEY),
    pricingUrl: buildR2PublicUrl(status.publicBaseUrl, PLATFORM_PRICING_TIERS_KEY),
  };
}

export function sanitizeTelemetryMonthKey(raw: unknown): string {
  const clean = String(raw || '').trim();
  if (!/^\d{4}-\d{2}$/.test(clean)) {
    throw new Error('Invalid telemetry month key (expected YYYY-MM).');
  }
  return clean;
}

export function buildTelemetryMonthObjectKey(monthKey: string): string {
  const safeMonth = sanitizeTelemetryMonthKey(monthKey);
  return `platform/telemetry/monthly/${safeMonth}.json`;
}

export function sanitizeArchiveYear(raw: unknown): string {
  const clean = String(raw || '').trim();
  if (!/^\d{4}$/.test(clean)) {
    throw new Error('Invalid archive year (expected YYYY).');
  }
  return clean;
}

export function buildBiArchiveObjectKey(businessId: string, year: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const safeYear = sanitizeArchiveYear(year);
  return `${safeBizId}/analytics/rollups-${safeYear}.json`;
}

export function sanitizeBackupIdForR2(backupId: unknown): string {
  const clean = String(backupId || '').trim();
  if (!clean || clean.includes('..') || !/^[a-zA-Z0-9_-]{1,128}$/.test(clean)) {
    throw new Error('Invalid purged sales backupId for R2 storage.');
  }
  return clean;
}

export function buildSalesBackupIndexKey(businessId: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  return `${safeBizId}/backups/index.json`;
}

export function buildSalesBackupObjectKey(businessId: string, backupId: string): string {
  const safeBizId = sanitizeBusinessIdForR2(businessId);
  const safeBackupId = sanitizeBackupIdForR2(backupId);
  return `${safeBizId}/backups/${safeBackupId}.json`;
}

async function streamToUtf8String(body: any): Promise<string> {
  if (!body) return '';
  if (typeof body.transformToString === 'function') {
    return body.transformToString('utf-8');
  }
  if (typeof body === 'string') return body;
  if (Buffer.isBuffer(body)) return body.toString('utf-8');
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf-8') : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

export async function putJsonToR2(params: {
  objectKey: string;
  data: unknown;
  cacheControl?: string;
  metadata?: Record<string, string>;
}): Promise<{
  objectKey: string;
  publicUrl: string;
  bytes: number;
}> {
  const cleanKey = String(params.objectKey || '').trim().replace(/^\/+/, '');
  if (!cleanKey || cleanKey.includes('..') || cleanKey.includes('\\')) {
    throw new Error('Invalid R2 JSON object key.');
  }
  const cfg = getResolvedR2Config();
  const client = getR2S3Client(cfg);
  const jsonText = JSON.stringify(params.data);
  const buf = Buffer.from(jsonText, 'utf-8');

  await client.send(
    new PutObjectCommand({
      Bucket: cfg.bucketName,
      Key: cleanKey,
      Body: buf,
      ContentType: 'application/json; charset=utf-8',
      CacheControl: params.cacheControl || 'private, no-store, max-age=0',
      ...(params.metadata ? { Metadata: params.metadata } : {}),
    })
  );

  return {
    objectKey: cleanKey,
    publicUrl: buildR2PublicUrl(cfg.publicBaseUrl, cleanKey),
    bytes: buf.length,
  };
}

export async function getJsonFromR2WithMeta<T = any>(
  objectKey: string
): Promise<{ data: T; etag?: string } | null> {
  const status = getR2ConfigStatus();
  if (!status.configured) return null;

  const cleanKey = String(objectKey || '').trim().replace(/^\/+/, '');
  if (!cleanKey || cleanKey.includes('..') || cleanKey.includes('\\')) {
    throw new Error('Invalid R2 JSON object key.');
  }

  try {
    const cfg = getResolvedR2Config();
    const client = getR2S3Client(cfg);
    const resp = await client.send(
      new GetObjectCommand({
        Bucket: cfg.bucketName,
        Key: cleanKey,
      })
    );
    const raw = await streamToUtf8String(resp.Body);
    if (!raw) return null;
    return {
      data: JSON.parse(raw) as T,
      etag: resp.ETag,
    };
  } catch (err: any) {
    const statusCode = err?.$metadata?.httpStatusCode;
    if (statusCode === 404 || err?.name === 'NoSuchKey' || err?.Code === 'NoSuchKey') {
      return null;
    }
    throw err;
  }
}

export async function getJsonFromR2<T = any>(objectKey: string): Promise<T | null> {
  const res = await getJsonFromR2WithMeta<T>(objectKey);
  return res ? res.data : null;
}

export async function putJsonToR2Conditional(params: {
  objectKey: string;
  data: unknown;
  ifMatch?: string;
  ifNoneMatch?: string;
  cacheControl?: string;
  metadata?: Record<string, string>;
}): Promise<{ ok: boolean; conflict: boolean; etag?: string }> {
  const cleanKey = String(params.objectKey || '').trim().replace(/^\/+/, '');
  if (!cleanKey || cleanKey.includes('..') || cleanKey.includes('\\')) {
    throw new Error('Invalid R2 JSON object key.');
  }
  const status = getR2ConfigStatus();
  if (!status.configured) {
    return { ok: false, conflict: false };
  }
  const cfg = getResolvedR2Config();
  const client = getR2S3Client(cfg);
  const jsonText = JSON.stringify(params.data);
  const buf = Buffer.from(jsonText, 'utf-8');

  try {
    const resp = await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: cleanKey,
        Body: buf,
        ContentType: 'application/json; charset=utf-8',
        CacheControl: params.cacheControl || 'private, no-store, max-age=0',
        ...(params.ifMatch ? { IfMatch: params.ifMatch } : {}),
        ...(params.ifNoneMatch ? { IfNoneMatch: params.ifNoneMatch } : {}),
        ...(params.metadata ? { Metadata: params.metadata } : {}),
      })
    );
    return { ok: true, conflict: false, etag: resp.ETag };
  } catch (err: any) {
    const statusCode = err?.$metadata?.httpStatusCode;
    if (
      statusCode === 412 ||
      statusCode === 409 ||
      err?.name === 'PreconditionFailed' ||
      err?.Code === 'PreconditionFailed' ||
      err?.name === 'ConditionalRequestConflict' ||
      err?.Code === 'ConditionalRequestConflict'
    ) {
      return { ok: false, conflict: true };
    }
    throw err;
  }
}

export async function deleteJsonFromR2(objectKey: string): Promise<{ deleted: boolean; objectKey: string }> {
  const cleanKey = String(objectKey || '').trim().replace(/^\/+/, '');
  if (!cleanKey || cleanKey.includes('..') || cleanKey.includes('\\')) {
    throw new Error('Invalid R2 JSON object key.');
  }
  const status = getR2ConfigStatus();
  if (!status.configured) {
    return { deleted: false, objectKey: cleanKey };
  }
  const cfg = getResolvedR2Config();
  const client = getR2S3Client(cfg);
  await client.send(
    new DeleteObjectCommand({
      Bucket: cfg.bucketName,
      Key: cleanKey,
    })
  );
  return { deleted: true, objectKey: cleanKey };
}


