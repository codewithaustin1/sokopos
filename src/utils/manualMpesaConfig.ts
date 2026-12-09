import type { Business, Location, ManualMpesaConfig, ManualMpesaMode } from '../types';
import { extractR2KeyFromUrl, isValidTenantR2Key, sanitizeBrandingUrlForRead } from '../lib/r2StorageService';

export const LEGACY_PLACEHOLDER_TILL = '882910';
export const LEGACY_PLACEHOLDER_PAYBILL = '522522';

export interface ResolvedManualMpesaConfig {
  configured: boolean;
  source: 'branch_override' | 'store_default' | 'legacy_location' | 'unconfigured';
  mode: ManualMpesaMode;
  tillNumber: string;
  paybillNumber: string;
  accountNumber: string;
  stickerUrl: string | null;
  stickerR2Key: string | null;
  stickerFileName?: string;
  stickerWidth?: number;
  stickerHeight?: number;
  stickerAspectRatio?: string;
  stickerInheritedFromStore: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export function sanitizeManualMpesaNumber(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[^\d]/g, '')
    .slice(0, 16);
}

export function sanitizeManualMpesaAccount(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .slice(0, 48);
}

export function isLegacyPlaceholderNumber(
  value: string | null | undefined,
  kind: 'till' | 'paybill'
): boolean {
  const clean = String(value || '').trim();
  if (!clean) return true;
  if (kind === 'till' && clean === LEGACY_PLACEHOLDER_TILL) return true;
  if (kind === 'paybill' && clean === LEGACY_PLACEHOLDER_PAYBILL) return true;
  return false;
}

export function sanitizeManualMpesaForFirestore(
  config: ManualMpesaConfig | null | undefined,
  businessId?: string,
  options?: { isBranch?: boolean }
): ManualMpesaConfig | undefined {
  if (!config) return undefined;

  const mode: ManualMpesaMode = config.mode === 'paybill' ? 'paybill' : 'buy_goods';
  const tillNumber = sanitizeManualMpesaNumber(config.tillNumber);
  const paybillNumber = sanitizeManualMpesaNumber(config.paybillNumber);
  const accountNumber = sanitizeManualMpesaAccount(config.accountNumber);
  const cleanUrl = sanitizeBrandingUrlForRead(config.stickerUrl);
  const candidateKey =
    cleanUrl && typeof config.stickerR2Key === 'string' && !config.stickerR2Key.includes('..')
      ? config.stickerR2Key.trim()
      : cleanUrl
      ? extractR2KeyFromUrl(cleanUrl)
      : null;
  const cleanKey =
    cleanUrl && candidateKey && (!businessId || isValidTenantR2Key(candidateKey, businessId))
      ? candidateKey
      : null;

  const isBranch = Boolean(options?.isBranch);

  const sanitized: ManualMpesaConfig = {
    mode,
    tillNumber,
    paybillNumber,
    accountNumber,
    stickerUrl: cleanUrl,
    stickerR2Key: cleanKey,
    ...(typeof config.enabled === 'boolean' ? { enabled: config.enabled } : {}),
    ...(isBranch
      ? {
          useBranchOverride: Boolean(config.useBranchOverride),
          inheritStoreSticker: config.inheritStoreSticker !== false,
        }
      : {}),
    ...(cleanUrl && config.stickerFileName
      ? { stickerFileName: String(config.stickerFileName).slice(0, 160) }
      : {}),
    ...(cleanUrl && typeof config.stickerWidth === 'number' && config.stickerWidth > 0 && config.stickerWidth <= 8192
      ? { stickerWidth: Math.round(config.stickerWidth) }
      : {}),
    ...(cleanUrl && typeof config.stickerHeight === 'number' && config.stickerHeight > 0 && config.stickerHeight <= 8192
      ? { stickerHeight: Math.round(config.stickerHeight) }
      : {}),
    ...(cleanUrl && config.stickerAspectRatio
      ? { stickerAspectRatio: String(config.stickerAspectRatio).slice(0, 32) }
      : {}),
    ...(config.updatedAt ? { updatedAt: String(config.updatedAt).slice(0, 64) } : {}),
    ...(config.updatedBy ? { updatedBy: String(config.updatedBy).slice(0, 160) } : {}),
  };

  return sanitized;
}

export function resolveEffectiveManualMpesa(
  business?: Business | null,
  location?: Location | null,
  cachedFallback?: {
    storeStickerUrl?: string | null;
    branchStickerUrl?: string | null;
  }
): ResolvedManualMpesaConfig {
  const storeCfg = business?.manualMpesaSettings;
  const branchCfg = location?.manualMpesaSettings;

  // 1. Explicit Branch Override takes priority when enabled
  if (branchCfg?.useBranchOverride) {
    const mode: ManualMpesaMode = branchCfg.mode === 'paybill' ? 'paybill' : 'buy_goods';
    const tillNumber = sanitizeManualMpesaNumber(branchCfg.tillNumber);
    const paybillNumber = sanitizeManualMpesaNumber(branchCfg.paybillNumber);
    const accountNumber = sanitizeManualMpesaAccount(branchCfg.accountNumber);

    const branchStickerUrl =
      sanitizeBrandingUrlForRead(branchCfg.stickerUrl) ||
      sanitizeBrandingUrlForRead(cachedFallback?.branchStickerUrl) ||
      null;
    const allowStoreStickerFallback = branchCfg.inheritStoreSticker !== false;
    const storeStickerUrl =
      sanitizeBrandingUrlForRead(storeCfg?.stickerUrl) ||
      sanitizeBrandingUrlForRead(cachedFallback?.storeStickerUrl) ||
      null;

    const effectiveStickerUrl = branchStickerUrl || (allowStoreStickerFallback ? storeStickerUrl : null);
    const stickerInheritedFromStore = Boolean(!branchStickerUrl && effectiveStickerUrl && allowStoreStickerFallback);

    const hasTargetNumber = mode === 'buy_goods' ? Boolean(tillNumber) : Boolean(paybillNumber);
    return {
      configured: hasTargetNumber || Boolean(effectiveStickerUrl),
      source: 'branch_override',
      mode,
      tillNumber,
      paybillNumber,
      accountNumber,
      stickerUrl: effectiveStickerUrl,
      stickerR2Key: branchStickerUrl
        ? branchCfg.stickerR2Key || extractR2KeyFromUrl(branchStickerUrl)
        : stickerInheritedFromStore
        ? storeCfg?.stickerR2Key || extractR2KeyFromUrl(effectiveStickerUrl)
        : null,
      stickerFileName: branchStickerUrl
        ? branchCfg.stickerFileName
        : stickerInheritedFromStore
        ? storeCfg?.stickerFileName
        : undefined,
      stickerWidth: branchStickerUrl
        ? branchCfg.stickerWidth
        : stickerInheritedFromStore
        ? storeCfg?.stickerWidth
        : undefined,
      stickerHeight: branchStickerUrl
        ? branchCfg.stickerHeight
        : stickerInheritedFromStore
        ? storeCfg?.stickerHeight
        : undefined,
      stickerAspectRatio: branchStickerUrl
        ? branchCfg.stickerAspectRatio
        : stickerInheritedFromStore
        ? storeCfg?.stickerAspectRatio
        : undefined,
      stickerInheritedFromStore,
      updatedAt: branchCfg.updatedAt,
      updatedBy: branchCfg.updatedBy,
    };
  }

  // 2. Store Default Configuration saved by Business Owner
  if (storeCfg && (storeCfg.enabled !== false)) {
    const mode: ManualMpesaMode = storeCfg.mode === 'paybill' ? 'paybill' : 'buy_goods';
    const tillNumber = sanitizeManualMpesaNumber(storeCfg.tillNumber);
    const paybillNumber = sanitizeManualMpesaNumber(storeCfg.paybillNumber);
    const accountNumber = sanitizeManualMpesaAccount(storeCfg.accountNumber);
    const storeStickerUrl =
      sanitizeBrandingUrlForRead(storeCfg.stickerUrl) ||
      sanitizeBrandingUrlForRead(cachedFallback?.storeStickerUrl) ||
      null;

    const hasTargetNumber = mode === 'buy_goods' ? Boolean(tillNumber) : Boolean(paybillNumber);
    if (hasTargetNumber || Boolean(storeStickerUrl)) {
      return {
        configured: true,
        source: 'store_default',
        mode,
        tillNumber,
        paybillNumber,
        accountNumber,
        stickerUrl: storeStickerUrl,
        stickerR2Key: storeCfg.stickerR2Key || extractR2KeyFromUrl(storeStickerUrl),
        stickerFileName: storeCfg.stickerFileName,
        stickerWidth: storeCfg.stickerWidth,
        stickerHeight: storeCfg.stickerHeight,
        stickerAspectRatio: storeCfg.stickerAspectRatio,
        stickerInheritedFromStore: false,
        updatedAt: storeCfg.updatedAt,
        updatedBy: storeCfg.updatedBy,
      };
    }
  }

  // 3. Legacy flat fields saved directly on Location (excluding untouched dummy demo placeholders)
  const rawLegacyTill = sanitizeManualMpesaNumber(location?.mpesaTill);
  const rawLegacyPaybill = sanitizeManualMpesaNumber(location?.mpesaPaybill);
  const hasRealLegacyTill = Boolean(rawLegacyTill && !isLegacyPlaceholderNumber(rawLegacyTill, 'till'));
  const hasRealLegacyPaybill = Boolean(rawLegacyPaybill && !isLegacyPlaceholderNumber(rawLegacyPaybill, 'paybill'));
  const fallbackSticker =
    sanitizeBrandingUrlForRead(cachedFallback?.branchStickerUrl) ||
    sanitizeBrandingUrlForRead(cachedFallback?.storeStickerUrl) ||
    null;

  if (hasRealLegacyTill || hasRealLegacyPaybill || fallbackSticker) {
    const mode: ManualMpesaMode =
      location?.mpesaType === 'paybill' || (!hasRealLegacyTill && hasRealLegacyPaybill)
        ? 'paybill'
        : 'buy_goods';
    return {
      configured: true,
      source: 'legacy_location',
      mode,
      tillNumber: hasRealLegacyTill ? rawLegacyTill : '',
      paybillNumber: hasRealLegacyPaybill ? rawLegacyPaybill : '',
      accountNumber: sanitizeManualMpesaAccount(location?.mpesaAccount),
      stickerUrl: fallbackSticker,
      stickerR2Key: extractR2KeyFromUrl(fallbackSticker),
      stickerInheritedFromStore: false,
    };
  }

  // 4. Unconfigured state (never silently inject '882910' / '522522' fake destinations on live businesses)
  return {
    configured: false,
    source: 'unconfigured',
    mode: 'buy_goods',
    tillNumber: '',
    paybillNumber: '',
    accountNumber: '',
    stickerUrl: null,
    stickerR2Key: null,
    stickerInheritedFromStore: false,
  };
}
