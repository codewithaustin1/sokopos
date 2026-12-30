import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Crop,
  Eye,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Link as LinkIcon,
  Loader2,
  Lock,
  Menu,
  Moon,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  UploadCloud,
  Wrench,
  X,
  Store,
  Building2,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { GlidingIndicator } from '../common/MotionPrimitives';
import { BrandingSlotId, IndustrySolutionId, SectionMediaSlotId } from '../../types';
import {
  BUILTIN_LANDING_SECTION_SLOTS,
  BUILTIN_SECTION_SLOT_IDS,
  LandingSectionSlotDefinition,
  isValidSectionSlotId,
  normalizeCustomSectionSlug,
} from '../../config/landingSectionRegistry';
import { AppLogo } from '../common/AppLogo';
import { InfiniteMovingCards, DEFAULT_PARTNERS, PartnerItem } from '../common/InfiniteMovingCards';
import { SettingsSectionHeader } from '../common/SettingsSectionHeader';
import { SectionResizer, useResizablePaneSize } from '../common/SectionResizer';
import { RETAIL_INDUSTRIES } from '../landing/SolutionsGallery';
import { AdaptiveMediaField, HeroMediaField } from '../landing/HeroMediaField';
import {
  BRANDING_SLOT_SPECS,
  detectBrandingMediaKind,
  detectImageFormatLabel,
  getBrandingSlotSpec,
  inspectImageAsset,
  inspectMediaAsset,
  InspectedImageAsset,
  optimizeBrandingSlotToBlob,
  optimizePartnerLogoFile,
  PartnerLogoQualityMode,
  presetAssetUrlToBlob,
  validateBrandingAssetUrl,
} from '../../utils/imageOptimizer';
import {
  BUNDLED_STATIC_FAVICON_PATH,
  BUNDLED_STATIC_LOGO_PATH,
  BrandingSlotHealthStatus,
  isBrandingUrlCachedOffline,
  isCdnHttpsUrl,
} from '../../lib/r2StorageService';
import { isFirestoreQuotaCooldownActive } from '../../lib/firestoreService';
import { useCachedBrandingAsset } from '../../hooks/useCachedBrandingAsset';
import { parseYouTubeUrl } from '../../utils/youtubeMedia';
import bgModernHypermarket from '../../assets/images/bg_modern_hypermarket_1794745035042.jpg';
import bgEveningMarket from '../../assets/images/bg_evening_market_1794745035836.jpg';
import bgMinimalBoutique from '../../assets/images/bg_minimal_boutique_1794745035140.jpg';
import bgDarkTechPos from '../../assets/images/bg_dark_tech_pos_1794745035491.jpg';
import heroKenyanPos from '../../assets/images/hero_kenyan_pos_1794857444336.jpg';

type BrandingAssetTab = 'logo' | 'favicon' | 'login-bg' | 'industries' | 'sections' | 'partners';

const DEFAULT_FAVICON_SVG =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="%232563eb"/><text x="16" y="23" font-size="20" font-family="sans-serif" font-weight="900" fill="white" text-anchor="middle">S</text></svg>';

const LOGO_PRESETS = [
  {
    id: 'logo-preset-sokomart',
    name: 'SokoMart Pro Retail',
    tag: '4:1 Horizontal Lockup',
    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100" viewBox="0 0 400 100"><rect width="400" height="100" fill="none"/><g transform="translate(15, 15)"><rect width="70" height="70" rx="18" fill="%232563eb"/><path d="M22 24h6l4 22h24l3.5-14H32" fill="none" stroke="white" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="36" cy="54" r="3.5" fill="white"/><circle cx="52" cy="54" r="3.5" fill="white"/></g><text x="100" y="55" fill="%230f172a" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-weight="900" font-size="32" letter-spacing="-0.03em">SOKOMART</text><rect x="306" y="32" width="68" height="24" rx="6" fill="%23fbbf24"/><text x="340" y="48" fill="%230f172a" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-weight="900" font-size="12" text-anchor="middle" letter-spacing="0.05em">PRO</text><text x="102" y="73" fill="%2364748b" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-weight="700" font-size="10.5" letter-spacing="0.1em">ENTERPRISE POINT OF SALE</text></svg>',
  },
  {
    id: 'logo-preset-apex',
    name: 'Apex Supermarket',
    tag: '4:1 Horizontal Lockup',
    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100" viewBox="0 0 400 100"><rect width="400" height="100" fill="none"/><g transform="translate(15, 15)"><rect width="70" height="70" rx="18" fill="%2328a745"/><path d="M22 30h26l-3 24H25L22 30z" fill="none" stroke="white" stroke-width="4" stroke-linejoin="round"/><path d="M28 30V24a7 7 0 0 1 14 0v6" fill="none" stroke="white" stroke-width="4" stroke-linecap="round"/></g><text x="100" y="55" fill="%23064e3b" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-weight="900" font-size="32" letter-spacing="-0.03em">APEX MART</text><rect x="306" y="32" width="76" height="24" rx="6" fill="%2310b981"/><text x="344" y="48" fill="white" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-weight="900" font-size="11" text-anchor="middle" letter-spacing="0.05em">RETAIL</text><text x="102" y="73" fill="%2328a745" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-weight="700" font-size="10.5" letter-spacing="0.1em">FRESH FOODS &amp; GROCERY</text></svg>',
  },
  {
    id: 'logo-preset-metro',
    name: 'Metro Retail Co.',
    tag: '1:1 Square Mark',
    url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" rx="44" fill="%234f46e5"/><g transform="translate(30, 30)"><path d="M70 20l50 30v60l-50 30-50-30v-60z" fill="none" stroke="white" stroke-width="12" stroke-linejoin="round"/><circle cx="70" cy="70" r="18" fill="%23fbbf24"/><text x="70" y="125" fill="white" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-weight="900" font-size="16" text-anchor="middle" letter-spacing="0.1em">METRO</text></g></svg>',
  },
];

const FAVICON_PRESETS = [
  {
    id: 'fav-preset-default',
    name: 'SokoPoS Classic',
    tag: 'Blue Mark',
    url: DEFAULT_FAVICON_SVG,
  },
  {
    id: 'fav-preset-emerald-cart',
    name: 'Emerald Cart',
    tag: 'Green Till',
    url: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="%2328a745"/><path d="M7 8h3l2.5 9h10l2-6H11" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="13" cy="21" r="1.5" fill="white"/><circle cx="21" cy="21" r="1.5" fill="white"/></svg>',
  },
  {
    id: 'fav-preset-amber-bag',
    name: 'Amber Bag',
    tag: 'Gold Store',
    url: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="%23d97706"/><path d="M9 11h14l-1.5 12h-11L9 11z" fill="none" stroke="white" stroke-width="2" stroke-linejoin="round"/><path d="M12 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="white" stroke-width="2" stroke-linecap="round"/></svg>',
  },
  {
    id: 'fav-preset-indigo-star',
    name: 'Indigo Hub',
    tag: 'Indigo Star',
    url: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="%234f46e5"/><path d="M16 6l3 7 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="white"/></svg>',
  },
];

const LOGIN_BG_PRESETS = [
  {
    id: 'preset-kenyan-flagship',
    name: 'Nairobi Retail Till (Curated Default)',
    tag: 'Kenyan Flagship · 16:9',
    url: heroKenyanPos,
  },
  {
    id: 'preset-hypermarket',
    name: 'Modern Hypermarket',
    tag: 'Retail Flagship · 16:9',
    url: bgModernHypermarket,
  },
  {
    id: 'preset-night-market',
    name: 'Evening Market & Cafe',
    tag: 'Warm Ambient · 16:9',
    url: bgEveningMarket,
  },
  {
    id: 'preset-minimal-store',
    name: 'Minimal Travertine Boutique',
    tag: 'Architectural · 16:9',
    url: bgMinimalBoutique,
  },
  {
    id: 'preset-tech-carbon',
    name: 'Dark Anodized Terminal',
    tag: 'Slate Geometric · 16:9',
    url: bgDarkTechPos,
  },
];

function getFormatAdvisory(
  tab: BrandingAssetTab,
  metrics: InspectedImageAsset | null
): string | null {
  if (!metrics || !metrics.valid) return null;
  const { width, height, aspectRatio } = metrics;

  if (tab === 'logo') {
    if (width < 120 || height < 32) {
      return `Low resolution (${width} × ${height} px). Aim for at least 400 × 100 px or a vector SVG so headers stay crisp on retina screens.`;
    }
    if (aspectRatio < 0.75) {
      return `Tall portrait ratio (${width} × ${height} px). Horizontal 4:1 lockups or 1:1 square marks fit the POS navigation bar cleanly.`;
    }
  }

  if (tab === 'favicon') {
    if (width < 32 || height < 32) {
      return `Small icon (${width} × ${height} px). Use at least 64 × 64 px so browser tabs and mobile shortcuts look sharp.`;
    }
    if (Math.abs(aspectRatio - 1) > 0.25) {
      return `Non-square aspect ratio (${width} × ${height} px). A 1:1 square icon prevents edge clipping inside browser tabs.`;
    }
  }

  if (tab === 'login-bg') {
    if (metrics.mediaKind === 'video') {
      if (width < 640 || height < 360) {
        return `Low video resolution (${width} × ${height} px). Aim for at least 1280 × 720 px so hero video playback stays crisp.`;
      }
      return null;
    }
    if (width < 480 || height < 320) {
      return `Low hero media resolution (${width} × ${height} px). Recommend at least 1200 px wide (or vector SVG) so visuals stay sharp on retina screens.`;
    }
  }

  return null;
}

interface ReadinessCheck {
  label: string;
  passed: boolean;
  detail: string;
}

function getAssetReadinessChecks(
  tab: BrandingAssetTab,
  assetUrl: string | null,
  metrics: InspectedImageAsset | null,
  previewLoadError: boolean,
  cachedOffline: boolean
): ReadinessCheck[] {
  if (!assetUrl) {
    return [
      { label: 'Active Asset', passed: true, detail: 'Bundled static fallback active' },
      { label: 'CDN Hosting & Cache', passed: true, detail: 'Available offline via app bundle' },
    ];
  }

  const isYoutube =
    metrics?.mediaKind === 'youtube' || detectBrandingMediaKind(assetUrl) === 'youtube';
  const isVideo =
    metrics?.mediaKind === 'video' || detectBrandingMediaKind(assetUrl) === 'video';
  const format = metrics?.format || detectImageFormatLabel(assetUrl);
  const renderOk = Boolean(!previewLoadError && metrics?.valid);

  let ratioOk = renderOk;
  let ratioDetail = renderOk && metrics ? `${metrics.width} × ${metrics.height} px` : 'Pending check';
  if (renderOk && metrics) {
    if (tab === 'logo') {
      ratioOk = metrics.aspectRatio >= 0.75 && metrics.width >= 120;
      ratioDetail = ratioOk ? `${metrics.width} × ${metrics.height} px (Header fit)` : `Suboptimal (${metrics.width} × ${metrics.height} px)`;
    } else if (tab === 'favicon') {
      ratioOk = Math.abs(metrics.aspectRatio - 1) <= 0.25 && metrics.width >= 32;
      ratioDetail = ratioOk ? `${metrics.width} × ${metrics.height} px (Square)` : `Non-square or small (${metrics.width} × ${metrics.height} px)`;
    } else if (isYoutube) {
      ratioOk = metrics.width >= 640 && metrics.height >= 360;
      ratioDetail = `${metrics.width} × ${metrics.height} px (${format} embed)`;
    } else if (isVideo) {
      ratioOk = metrics.width >= 640 && metrics.height >= 360;
      ratioDetail = ratioOk ? `${metrics.width} × ${metrics.height} px (Video fit)` : `Low-res video (${metrics.width} × ${metrics.height} px)`;
    } else {
      ratioOk = metrics.width >= 480 && metrics.height >= 320;
      ratioDetail = ratioOk ? `${metrics.width} × ${metrics.height} px (Hero fit)` : `Low-res (${metrics.width} × ${metrics.height} px)`;
    }
  }

  const isHttps = isCdnHttpsUrl(assetUrl);
  const cdnDetail = !isHttps
    ? 'Invalid non-HTTPS asset'
    : isYoutube
    ? 'YouTube URL · Click-to-play embed'
    : isVideo
    ? 'CDN URL · Streaming video'
    : cachedOffline
    ? 'CDN URL · Offline cached'
    : 'CDN URL · Firestore slim record';

  return [
    {
      label: `Format (${format})`,
      passed: renderOk,
      detail: renderOk ? 'Decoded & verified' : 'Failed (falling back to static asset)',
    },
    {
      label: 'Dimensions & Fit',
      passed: ratioOk,
      detail: ratioDetail,
    },
    {
      label: 'CDN Hosting & Cache',
      passed: isHttps,
      detail: cdnDetail,
    },
  ];
}

export const SuperAdminBrandingTab: React.FC = () => {
  const {
    platformLogo,
    platformLogoName,
    setPlatformLogo,
    removePlatformLogo,
    platformFavicon,
    platformFaviconName,
    setPlatformFavicon,
    removePlatformFavicon,
    loginBgGraphic,
    loginBgGraphicName,
    setLoginBgGraphic,
    removeLoginBgGraphic,
    industryImages,
    setIndustryImage,
    removeIndustryImage,
    sectionMedia,
    setSectionMedia,
    removeSectionMedia,
    registerCustomSectionSlot,
    deleteCustomSectionSlot,
    brandingUploadProgress,
    uploadBrandingSlotFile,
    refreshPlatformSettings,
    resetAllPlatformBranding,
    r2StorageHealth,
    brandingDiagnostics,
    isCheckingBrandingHealth,
    verifyAndRepairBrandingLinks,
    partnerLogos,
    updatePartnerLogos,
    uploadPartnerLogoFile,
    isRealGoogleAccount,
  } = usePos();

  const resolvedLogoPreview = useCachedBrandingAsset(platformLogo, BUNDLED_STATIC_LOGO_PATH);
  const resolvedFaviconPreview = useCachedBrandingAsset(platformFavicon, BUNDLED_STATIC_FAVICON_PATH);
  const resolvedHeroPreview = useCachedBrandingAsset(loginBgGraphic, heroKenyanPos);

  const [subTab, setSubTab] = useState<BrandingAssetTab>('logo');
  const [previewSurface, setPreviewSurface] = useState<'light' | 'dark'>('light');
  const [enableBgScrim, setEnableBgScrim] = useState(true);
  const [isResettingAll, setIsResettingAll] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [showDiagnosticsPanel, setShowDiagnosticsPanel] = useState(false);
  const [diagnosticSummary, setDiagnosticSummary] = useState<string | null>(null);

  // Per-tab upload & URL states
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPreviewDragging, setIsPreviewDragging] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [isApplyingUrl, setIsApplyingUrl] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [assetError, setAssetError] = useState<string | null>(null);
  const [previewLoadError, setPreviewLoadError] = useState(false);
  const [activeMetrics, setActiveMetrics] = useState<InspectedImageAsset | null>(null);
  const [activeCachedOffline, setActiveCachedOffline] = useState(false);

  // Per-industry card upload, drag-drop, URL & dimension metrics state
  const industryFileInputRefs = useRef<Partial<Record<IndustrySolutionId, HTMLInputElement | null>>>({});
  const [industryDraggingId, setIndustryDraggingId] = useState<IndustrySolutionId | null>(null);
  const [industryProcessingId, setIndustryProcessingId] = useState<IndustrySolutionId | null>(null);
  const [industryUrlOpenId, setIndustryUrlOpenId] = useState<IndustrySolutionId | null>(null);
  const [industryUrlValues, setIndustryUrlValues] = useState<Partial<Record<IndustrySolutionId, string>>>({});
  const [industryErrors, setIndustryErrors] = useState<Partial<Record<IndustrySolutionId, string | null>>>({});
  const [industryMetrics, setIndustryMetrics] = useState<Partial<Record<IndustrySolutionId, InspectedImageAsset>>>({});

  // Landing section slot upload, drag-drop, URL, creation & media metrics state
  const sectionFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [sectionDraggingId, setSectionDraggingId] = useState<string | null>(null);
  const [sectionProcessingId, setSectionProcessingId] = useState<string | null>(null);
  const [sectionUrlOpenId, setSectionUrlOpenId] = useState<string | null>(null);
  const [sectionUrlValues, setSectionUrlValues] = useState<Record<string, string>>({});
  const [sectionErrors, setSectionErrors] = useState<Record<string, string | null>>({});
  const [sectionMetrics, setSectionMetrics] = useState<Record<string, InspectedImageAsset>>({});
  const [newSectionLabel, setNewSectionLabel] = useState('');
  const [newSectionError, setNewSectionError] = useState<string | null>(null);
  const [isCreatingSectionSlot, setIsCreatingSectionSlot] = useState(false);
  const [copiedSlotId, setCopiedSlotId] = useState<string | null>(null);
  const [draftPartners, setDraftPartners] = useState<PartnerItem[]>(partnerLogos);
  const [partnersDirty, setPartnersDirty] = useState(false);
  const [isSavingPartners, setIsSavingPartners] = useState(false);
  const [newPartnerName, setNewPartnerName] = useState('');
  const [newPartnerTitle, setNewPartnerTitle] = useState('');
  const [newPartnerLogoUrl, setNewPartnerLogoUrl] = useState('');
  const [newPartnerR2Key, setNewPartnerR2Key] = useState<string | null>(null);
  const [isUploadingNewPartnerLogo, setIsUploadingNewPartnerLogo] = useState(false);
  const newPartnerFileInputRef = useRef<HTMLInputElement>(null);
  const partnerFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [partnerQualityMode, setPartnerQualityMode] = useState<PartnerLogoQualityMode>('original');
  const [uploadingPartnerId, setUploadingPartnerId] = useState<string | null>(null);
  const [draggingPartnerId, setDraggingPartnerId] = useState<string | null>(null);
  const [partnerCardErrors, setPartnerCardErrors] = useState<Record<string, string | null>>({});
  const [partnerUploadMeta, setPartnerUploadMeta] = useState<
    Record<string, { width: number; height: number; format: string; bytes: number }>
  >({});
  const [partnerFormError, setPartnerFormError] = useState<string | null>(null);
  const [brokenPartnerThumbs, setBrokenPartnerThumbs] = useState<Record<string, boolean>>({});
  const studioSplitRef = useRef<HTMLDivElement>(null);
  const [studioLeftPct, setStudioLeftPct, resetStudioLeftPct] = useResizablePaneSize({
    storageKey: 'sokopos_branding_studio_left_pct',
    defaultValue: 58,
    min: 38,
    max: 72,
  });

  useEffect(() => {
    if (!partnersDirty) {
      setDraftPartners(partnerLogos);
    }
  }, [partnerLogos, partnersDirty]);

  const validatePartnerLogoUrl = (rawUrl: string): string | null => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (trimmed.toLowerCase().startsWith('data:')) {
      return 'Inline Base64 data URIs are not allowed. Upload an image directly or paste an https:// URL.';
    }
    if (trimmed.startsWith('/assets/')) return null;
    if (!trimmed.startsWith('https://')) {
      return 'Logo image URL must start with https:// (or upload an image directly).';
    }
    if (trimmed.length > 2048) {
      return 'Logo image URL is too long (maximum 2048 characters).';
    }
    return null;
  };

  const formatCompactBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleUploadNewPartnerFile = async (file: File) => {
    setPartnerFormError(null);
    setIsUploadingNewPartnerLogo(true);
    try {
      const { blob, contentType, metrics } = await optimizePartnerLogoFile(file, partnerQualityMode);
      const uploaded = await uploadPartnerLogoFile(blob, file.name, contentType, newPartnerR2Key);
      setNewPartnerLogoUrl(uploaded.publicUrl);
      setNewPartnerR2Key(uploaded.objectKey);
      if (metrics.width && metrics.height) {
        setPartnerUploadMeta((prev) => ({
          ...prev,
          __new_partner__: {
            width: metrics.width,
            height: metrics.height,
            format: metrics.format || 'IMG',
            bytes: uploaded.bytes || blob.size,
          },
        }));
      }
    } catch (err: any) {
      setPartnerFormError(err?.message || 'Could not upload partner logo image.');
    } finally {
      setIsUploadingNewPartnerLogo(false);
    }
  };

  const handleUploadPartnerCardFile = async (index: number, file: File) => {
    const partner = draftPartners[index];
    if (!partner) return;
    const partnerId = partner.id;
    setPartnerCardErrors((prev) => ({ ...prev, [partnerId]: null }));
    setUploadingPartnerId(partnerId);
    try {
      const { blob, contentType, metrics } = await optimizePartnerLogoFile(file, partnerQualityMode);
      const uploaded = await uploadPartnerLogoFile(
        blob,
        file.name,
        contentType,
        partner.r2ObjectKey || null
      );
      const nextList = draftPartners.map((item, idx) =>
        idx === index
          ? {
              ...item,
              logoUrl: uploaded.publicUrl,
              r2ObjectKey: uploaded.objectKey,
            }
          : item
      );
      setDraftPartners(nextList);
      setBrokenPartnerThumbs((prev) => ({
        ...prev,
        [`${partnerId}:${uploaded.publicUrl}`]: false,
      }));
      if (metrics.width && metrics.height) {
        setPartnerUploadMeta((prev) => ({
          ...prev,
          [partnerId]: {
            width: metrics.width,
            height: metrics.height,
            format: metrics.format || 'IMG',
            bytes: uploaded.bytes || blob.size,
          },
        }));
      }
      await updatePartnerLogos(
        nextList.map((item) => ({
          id: item.id,
          name: item.name.trim().slice(0, 80) || 'Partner',
          title: (item.title || '').trim().slice(0, 80) || 'Trusted Partner',
          ...(item.logoUrl?.trim() ? { logoUrl: item.logoUrl.trim() } : {}),
          ...(item.logoUrl?.trim() && item.r2ObjectKey ? { r2ObjectKey: item.r2ObjectKey } : {}),
        }))
      );
      setPartnersDirty(false);
    } catch (err: any) {
      setPartnerCardErrors((prev) => ({
        ...prev,
        [partnerId]: err?.message || 'Failed to upload partner logo image.',
      }));
    } finally {
      setUploadingPartnerId(null);
    }
  };

  const handleAddPartner = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPartnerName.trim();
    if (!cleanName) {
      setPartnerFormError('Enter a partner or merchant name.');
      return;
    }
    if (draftPartners.length >= 40) {
      setPartnerFormError('Maximum of 40 partner cards allowed.');
      return;
    }
    const urlErr = validatePartnerLogoUrl(newPartnerLogoUrl);
    if (urlErr) {
      setPartnerFormError(urlErr);
      return;
    }
    const newItem: PartnerItem = {
      id: `partner-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName.slice(0, 80),
      title: newPartnerTitle.trim().slice(0, 80) || 'Trusted Partner',
      ...(newPartnerLogoUrl.trim() ? { logoUrl: newPartnerLogoUrl.trim() } : {}),
      ...(newPartnerLogoUrl.trim() && newPartnerR2Key ? { r2ObjectKey: newPartnerR2Key } : {}),
    };
    setDraftPartners((prev) => [...prev, newItem]);
    setPartnersDirty(true);
    setNewPartnerName('');
    setNewPartnerTitle('');
    setNewPartnerLogoUrl('');
    setNewPartnerR2Key(null);
    setPartnerUploadMeta((prev) => {
      const next = { ...prev };
      delete next.__new_partner__;
      return next;
    });
    setPartnerFormError(null);
  };

  const handleUpdateDraftPartner = (index: number, field: keyof PartnerItem, value: string) => {
    setDraftPartners((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'logoUrl') {
          return { ...item, logoUrl: value, r2ObjectKey: null };
        }
        return { ...item, [field]: value };
      })
    );
    setPartnersDirty(true);
    if (partnerFormError) setPartnerFormError(null);
  };

  const handleMoveDraftPartner = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= draftPartners.length) return;
    setDraftPartners((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setPartnersDirty(true);
  };

  const handleRemoveDraftPartner = (index: number) => {
    setDraftPartners((prev) => prev.filter((_, idx) => idx !== index));
    setPartnersDirty(true);
    setPartnerFormError(null);
  };

  const handleSavePartners = async () => {
    const invalidRow = draftPartners.find((item) => !item.name.trim());
    if (invalidRow) {
      setPartnerFormError('Every partner card must have a non-empty name.');
      return;
    }
    for (const item of draftPartners) {
      const urlErr = validatePartnerLogoUrl(item.logoUrl || '');
      if (urlErr) {
        setPartnerFormError(`${item.name}: ${urlErr}`);
        return;
      }
    }
    setPartnerFormError(null);
    setIsSavingPartners(true);
    try {
      await updatePartnerLogos(
        draftPartners.map((item) => ({
          id: item.id,
          name: item.name.trim().slice(0, 80),
          title: (item.title || '').trim().slice(0, 80) || 'Trusted Partner',
          ...(item.logoUrl?.trim() ? { logoUrl: item.logoUrl.trim() } : {}),
          ...(item.logoUrl?.trim() && item.r2ObjectKey ? { r2ObjectKey: item.r2ObjectKey } : {}),
        }))
      );
      setPartnersDirty(false);
    } finally {
      setIsSavingPartners(false);
    }
  };

  const handleResetDefaultPartners = async () => {
    setPartnerFormError(null);
    setIsSavingPartners(true);
    try {
      setDraftPartners(DEFAULT_PARTNERS);
      await updatePartnerLogos(DEFAULT_PARTNERS);
      setPartnersDirty(false);
    } finally {
      setIsSavingPartners(false);
    }
  };

  const currentAssetUrl =
    subTab === 'logo'
      ? platformLogo
      : subTab === 'favicon'
      ? platformFavicon
      : subTab === 'login-bg'
      ? loginBgGraphic
      : null;

  const currentAssetName =
    subTab === 'logo'
      ? platformLogoName || 'Custom Platform Brand Logo'
      : subTab === 'favicon'
      ? platformFaviconName || 'Custom Browser Favicon'
      : loginBgGraphicName || 'Custom Login Background';

  // Reset transient form errors when switching asset tabs
  useEffect(() => {
    setAssetError(null);
    setUrlInput('');
    setIsDragging(false);
    setIsPreviewDragging(false);
    setPreviewLoadError(false);
    setConfirmResetAll(false);
  }, [subTab]);

  // Inspect active asset dimensions, integrity, and Cache API status whenever the active asset changes
  useEffect(() => {
    let cancelled = false;
    if (!currentAssetUrl) {
      setActiveMetrics(null);
      setPreviewLoadError(false);
      setActiveCachedOffline(false);
      return;
    }

    isBrandingUrlCachedOffline(currentAssetUrl).then((cached) => {
      if (!cancelled) setActiveCachedOffline(cached);
    });

    inspectMediaAsset(currentAssetUrl, currentAssetName).then((res) => {
      if (cancelled) return;
      if (res.valid) {
        setActiveMetrics(res);
        setPreviewLoadError(false);
      } else {
        setActiveMetrics(null);
        setPreviewLoadError(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentAssetUrl, currentAssetName]);

  // Inspect natural dimensions for any custom industry images
  useEffect(() => {
    let cancelled = false;
    const ids: IndustrySolutionId[] = ['retail', 'bars', 'supermarkets', 'pharmacies'];
    ids.forEach((id) => {
      const customUrl = industryImages[id]?.url;
      if (!customUrl) {
        setIndustryMetrics((prev) => {
          if (!prev[id]) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        return;
      }
      inspectImageAsset(customUrl).then((res) => {
        if (cancelled) return;
        if (res.valid) {
          setIndustryMetrics((prev) => ({ ...prev, [id]: res }));
        }
      });
    });
    return () => {
      cancelled = true;
    };
  }, [industryImages]);

  // Inspect dimensions & media kind for configured section media slots
  useEffect(() => {
    let cancelled = false;
    const activeEntries = Object.entries(sectionMedia);
    const activeKeys = new Set<string>();
    activeEntries.forEach(([slotId, entry]) => {
      if (!entry?.url) return;
      activeKeys.add(slotId);
      inspectMediaAsset(entry.url, entry.name).then((res) => {
        if (cancelled) return;
        if (res.valid) {
          setSectionMetrics((prev) => ({ ...prev, [slotId]: res }));
        }
      });
    });
    setSectionMetrics((prev) => {
      let changed = false;
      const next: Record<string, InspectedImageAsset> = {};
      Object.entries(prev).forEach(([k, v]) => {
        if (activeKeys.has(k)) {
          next[k] = v;
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    return () => {
      cancelled = true;
    };
  }, [sectionMedia]);

  const applyAssetForTab = async (
    url: string,
    name: string,
    meta?: { width?: number; height?: number; format?: string }
  ) => {
    setAssetError(null);
    if (subTab === 'logo') {
      await setPlatformLogo(url, name, meta);
    } else if (subTab === 'favicon') {
      await setPlatformFavicon(url, name, meta);
    } else if (subTab === 'login-bg') {
      await setLoginBgGraphic(url, name, meta);
    }
  };

  const revertAssetForTab = async () => {
    setAssetError(null);
    if (subTab === 'logo') {
      await removePlatformLogo();
    } else if (subTab === 'favicon') {
      await removePlatformFavicon();
    } else if (subTab === 'login-bg') {
      await removeLoginBgGraphic();
    }
  };

  const handleResetAllBranding = async () => {
    setIsResettingAll(true);
    setAssetError(null);
    setIndustryErrors({});
    setSectionErrors({});
    try {
      await resetAllPlatformBranding();
      setConfirmResetAll(false);
    } finally {
      setIsResettingAll(false);
    }
  };

  const handleCloudSync = async () => {
    setIsSyncingCloud(true);
    setAssetError(null);
    try {
      await refreshPlatformSettings();
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleVerifyAndRepair = async (openPanel = true) => {
    if (openPanel) setShowDiagnosticsPanel(true);
    setAssetError(null);
    const summary = await verifyAndRepairBrandingLinks();
    if (summary.r2Unconfigured) {
      setDiagnosticSummary(
        'Cloudflare R2 credentials are not configured yet on the server. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL to enable uploads.'
      );
    } else if (summary.repairedCount > 0 && summary.brokenCount === 0) {
      setDiagnosticSummary(
        `Reconnected ${summary.repairedCount} Cloudflare R2-to-Firestore branding link${summary.repairedCount === 1 ? '' : 's'}.`
      );
    } else if (summary.brokenCount > 0) {
      setDiagnosticSummary(
        `Found ${summary.brokenCount} unreachable or expired branding asset${summary.brokenCount === 1 ? '' : 's'}. Re-upload or revert affected slots below.`
      );
    } else {
      setDiagnosticSummary('All configured CDN branding links verified cleanly.');
    }
  };

  useEffect(() => {
    void verifyAndRepairBrandingLinks();
  }, [verifyAndRepairBrandingLinks]);

  const handleProcessFile = async (file: File) => {
    const slotId: BrandingSlotId =
      subTab === 'logo' ? 'logo' : subTab === 'favicon' ? 'favicon' : 'hero';

    setAssetError(null);
    setIsProcessingFile(true);
    try {
      const { blob, contentType, metrics } = await optimizeBrandingSlotToBlob(slotId, file);
      await uploadBrandingSlotFile(slotId, blob, file.name, contentType, {
        width: metrics.width,
        height: metrics.height,
        format: metrics.format,
      });
    } catch (err: any) {
      setAssetError(err?.message || 'Failed to upload branding asset to CDN.');
    } finally {
      setIsProcessingFile(false);
    }
  };

  const applyPresetAsset = async (preset: { id: string; name: string; url: string }) => {
    const slotId: BrandingSlotId =
      subTab === 'logo' ? 'logo' : subTab === 'favicon' ? 'favicon' : 'hero';
    setAssetError(null);
    setIsProcessingFile(true);
    try {
      const { blob, contentType, metrics } = await presetAssetUrlToBlob(preset.url, preset.id);
      await uploadBrandingSlotFile(slotId, blob, preset.name, contentType, {
        width: metrics.width,
        height: metrics.height,
        format: metrics.format,
      });
    } catch (err: any) {
      setAssetError(err?.message || 'Failed to upload curated preset to CDN.');
    } finally {
      setIsProcessingFile(false);
    }
  };

  const handleProcessIndustryFile = async (industryId: IndustrySolutionId, file: File) => {
    const slotId = `industry_${industryId}` as BrandingSlotId;
    setIndustryErrors((prev) => ({ ...prev, [industryId]: null }));
    setIndustryProcessingId(industryId);
    try {
      const { blob, contentType, metrics } = await optimizeBrandingSlotToBlob(slotId, file);
      await uploadBrandingSlotFile(slotId, blob, file.name, contentType, {
        width: metrics.width,
        height: metrics.height,
        format: metrics.format,
      });
    } catch (err: any) {
      setIndustryErrors((prev) => ({
        ...prev,
        [industryId]: err?.message || 'Failed to upload industry photo to CDN.',
      }));
    } finally {
      setIndustryProcessingId(null);
    }
  };

  const handleApplyIndustryUrl = async (e: React.FormEvent, industryId: IndustrySolutionId) => {
    e.preventDefault();
    const raw = (industryUrlValues[industryId] || '').trim();
    const urlCheck = validateBrandingAssetUrl(raw);
    if (!urlCheck.valid) {
      setIndustryErrors((prev) => ({
        ...prev,
        [industryId]: urlCheck.error || 'Enter a valid image URL.',
      }));
      return;
    }

    setIndustryErrors((prev) => ({ ...prev, [industryId]: null }));
    setIndustryProcessingId(industryId);
    try {
      const check = await inspectImageAsset(raw);
      if (!check.valid) {
        setIndustryErrors((prev) => ({
          ...prev,
          [industryId]:
            check.error || 'URL did not resolve to a loadable image. Verify the link and CORS headers.',
        }));
        return;
      }
      await setIndustryImage(industryId, raw, `External ${industryId} Image`, {
        width: check.width,
        height: check.height,
        format: check.format,
      });
      setIndustryUrlValues((prev) => ({ ...prev, [industryId]: '' }));
      setIndustryUrlOpenId(null);
    } catch {
      setIndustryErrors((prev) => ({
        ...prev,
        [industryId]: 'Could not validate or apply this image URL.',
      }));
    } finally {
      setIndustryProcessingId(null);
    }
  };

  const handleProcessSectionFile = async (slotId: SectionMediaSlotId, file: File) => {
    setSectionErrors((prev) => ({ ...prev, [slotId]: null }));
    setSectionProcessingId(slotId);
    try {
      const { blob, contentType, metrics } = await optimizeBrandingSlotToBlob(slotId, file);
      await uploadBrandingSlotFile(slotId, blob, file.name, contentType, {
        width: metrics.width,
        height: metrics.height,
        format: metrics.format,
      });
    } catch (err: any) {
      setSectionErrors((prev) => ({
        ...prev,
        [slotId]: err?.message || 'Failed to upload section media to CDN.',
      }));
    } finally {
      setSectionProcessingId(null);
    }
  };

  const handleApplySectionUrl = async (e: React.FormEvent, slotId: SectionMediaSlotId) => {
    e.preventDefault();
    const raw = (sectionUrlValues[slotId] || '').trim();
    const urlCheck = validateBrandingAssetUrl(raw, { allowVideo: true });
    if (!urlCheck.valid) {
      setSectionErrors((prev) => ({
        ...prev,
        [slotId]: urlCheck.error || 'Enter a valid image, video, or YouTube URL.',
      }));
      return;
    }

    const yt = parseYouTubeUrl(raw);
    const resolvedUrl = yt ? yt.canonicalWatchUrl : raw;

    setSectionErrors((prev) => ({ ...prev, [slotId]: null }));
    setSectionProcessingId(slotId);
    try {
      const check = await inspectMediaAsset(resolvedUrl);
      if (!check.valid) {
        setSectionErrors((prev) => ({
          ...prev,
          [slotId]:
            check.error || 'URL did not resolve to a loadable image, video, or YouTube thumbnail.',
        }));
        return;
      }
      const fallbackName =
        check.mediaKind === 'youtube'
          ? yt?.isShorts
            ? 'YouTube Shorts Video'
            : 'YouTube Showcase Video'
          : check.mediaKind === 'video'
          ? 'External Section Video'
          : 'External Section Visual';
      await setSectionMedia(slotId, resolvedUrl, fallbackName, {
        width: check.width,
        height: check.height,
        format: check.format,
        label: sectionMedia[slotId]?.label,
      });
      setSectionUrlValues((prev) => ({ ...prev, [slotId]: '' }));
      setSectionUrlOpenId(null);
    } catch {
      setSectionErrors((prev) => ({
        ...prev,
        [slotId]: 'Could not validate or apply this media URL.',
      }));
    } finally {
      setSectionProcessingId(null);
    }
  };

  const handleCreateCustomSectionSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewSectionError(null);
    setIsCreatingSectionSlot(true);
    try {
      const res = await registerCustomSectionSlot(newSectionLabel);
      if (!res.ok) {
        setNewSectionError(res.error || 'Could not create custom section slot.');
        return;
      }
      setNewSectionLabel('');
    } finally {
      setIsCreatingSectionSlot(false);
    }
  };

  const handleCopySlotId = (slotId: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(slotId).catch(() => {});
    }
    setCopiedSlotId(slotId);
    window.setTimeout(() => {
      setCopiedSlotId((curr) => (curr === slotId ? null : curr));
    }, 1800);
  };

  const handleApplyUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    const allowVideo = subTab === 'login-bg';
    const urlCheck = validateBrandingAssetUrl(raw, { allowVideo });
    if (!urlCheck.valid) {
      setAssetError(urlCheck.error || 'Enter a valid media URL.');
      return;
    }

    const yt = allowVideo ? parseYouTubeUrl(raw) : null;
    const resolvedUrl = yt ? yt.canonicalWatchUrl : raw;

    setAssetError(null);
    setIsApplyingUrl(true);
    try {
      const check = allowVideo
        ? await inspectMediaAsset(resolvedUrl)
        : await inspectImageAsset(resolvedUrl);
      if (!check.valid) {
        setAssetError(
          check.error || 'URL did not resolve to a loadable media file or YouTube video.'
        );
        return;
      }

      const fallbackLabel =
        subTab === 'logo'
          ? 'External Brand Logo'
          : subTab === 'favicon'
          ? 'External Favicon Asset'
          : check.mediaKind === 'youtube'
          ? yt?.isShorts
            ? 'YouTube Shorts Hero Video'
            : 'YouTube Hero Video'
          : check.mediaKind === 'video'
          ? 'External Hero Video'
          : 'External Hero Visual';
      await applyAssetForTab(resolvedUrl, fallbackLabel, {
        width: check.width,
        height: check.height,
        format: check.format,
      });
      setUrlInput('');
    } catch {
      setAssetError('Could not validate or apply this media URL.');
    } finally {
      setIsApplyingUrl(false);
    }
  };

  const customIndustryCount = Object.values(industryImages).filter((v) => Boolean(v?.url)).length;
  const customSectionSlots = Object.keys(sectionMedia).filter(
    (k): k is SectionMediaSlotId => isValidSectionSlotId(k) && !BUILTIN_SECTION_SLOT_IDS.includes(k as SectionMediaSlotId)
  );
  const activeSectionMediaCount = Object.values(sectionMedia).filter((v) => Boolean(v?.url)).length;
  const totalSectionSlotsCount = BUILTIN_LANDING_SECTION_SLOTS.length + customSectionSlots.length;
  const totalBrandingSlotsCount = 7 + totalSectionSlotsCount;

  const advisoryWarning = getFormatAdvisory(subTab, activeMetrics);
  const activeCount =
    [platformLogo, platformFavicon, loginBgGraphic].filter(Boolean).length +
    customIndustryCount +
    activeSectionMediaCount;
  const hasAnyCustomAsset = activeCount > 0 || customSectionSlots.length > 0;
  const assetFormat = currentAssetUrl
    ? activeMetrics?.format || detectImageFormatLabel(currentAssetUrl, currentAssetName)
    : 'SVG';
  const readinessChecks = getAssetReadinessChecks(
    subTab,
    currentAssetUrl,
    activeMetrics,
    previewLoadError,
    activeCachedOffline
  );

  const inlineUrlValidation = urlInput.trim()
    ? validateBrandingAssetUrl(urlInput, { allowVideo: subTab === 'login-bg' })
    : null;

  const coreTabKey =
    subTab === 'industries' || subTab === 'sections' || subTab === 'partners' ? 'login-bg' : subTab;
  const tabMeta = {
    logo: {
      title: 'Platform Brand Logo',
      subtitle: 'Rendered in the POS top bar, mobile drawer, and terminal sign-in header.',
      accept: BRANDING_SLOT_SPECS.logo.accept,
      formatsLabel: BRANDING_SLOT_SPECS.logo.formatsLabel,
      dimensionsHint: BRANDING_SLOT_SPECS.logo.recommendedHint,
      recommendedBadge: BRANDING_SLOT_SPECS.logo.recommendedDimensions,
      inputId: 'platform-logo-file-input',
      dropzoneId: 'platform-logo-dropzone',
      urlPlaceholder: 'https://cdn.example.com/brand-logo.svg',
      buttonLabel: 'Verify & Apply',
      selectButtonLabel: 'Choose Logo File',
    },
    favicon: {
      title: 'Browser Favicon & Shortcut Icon',
      subtitle: 'Updates browser tabs, bookmarks, and mobile home-screen shortcut icons immediately.',
      accept: BRANDING_SLOT_SPECS.favicon.accept,
      formatsLabel: BRANDING_SLOT_SPECS.favicon.formatsLabel,
      dimensionsHint: BRANDING_SLOT_SPECS.favicon.recommendedHint,
      recommendedBadge: '64 × 64 px / 128 × 128 px',
      inputId: 'platform-favicon-file-input',
      dropzoneId: 'platform-favicon-dropzone',
      urlPlaceholder: 'https://cdn.example.com/favicon.png',
      buttonLabel: 'Verify & Apply',
      selectButtonLabel: 'Choose Favicon File',
    },
    'login-bg': {
      title: 'Landing Hero Showcase Media',
      subtitle: 'Featured in the landing Hero area. Accommodates transparent-background PNG/SVG cutouts, photos, looping MP4/WebM videos, or YouTube links.',
      accept: BRANDING_SLOT_SPECS.hero.accept,
      formatsLabel: `${BRANDING_SLOT_SPECS.hero.formatsLabel} | YouTube Link`,
      dimensionsHint: BRANDING_SLOT_SPECS.hero.recommendedHint,
      recommendedBadge: BRANDING_SLOT_SPECS.hero.recommendedDimensions,
      inputId: 'login-bg-file-input',
      dropzoneId: 'login-bg-dropzone',
      urlPlaceholder: 'https://youtube.com/watch?v=... or https://cdn.example.com/hero.mp4',
      buttonLabel: 'Verify & Apply',
      selectButtonLabel: 'Select Image or Video',
    },
  }[coreTabKey];

  return (
    <div className="space-y-6">
      <SettingsSectionHeader
        title="Platform Branding"
        description="Manage the global brand logo, browser favicon, Hero showcase visual, and Industry cards synced across all POS terminals."
        meta={
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span
              className={
                hasAnyCustomAsset
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              {activeCount} of {totalBrandingSlotsCount} custom assets active
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              platform_settings/branding_*
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span
              className={
                isRealGoogleAccount
                  ? 'text-slate-600 dark:text-slate-300 font-medium'
                  : 'text-amber-600 dark:text-amber-400 font-medium'
              }
            >
              {isRealGoogleAccount ? 'Cloud sync ready' : 'Local cache only'}
            </span>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleVerifyAndRepair(true)}
              disabled={isCheckingBrandingHealth}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800/70 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isCheckingBrandingHealth ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wrench className="w-3.5 h-3.5" />
              )}
              <span>{isCheckingBrandingHealth ? 'Checking Storage...' : 'Verify & Repair Links'}</span>
            </button>

            <button
              type="button"
              onClick={handleCloudSync}
              disabled={isSyncingCloud}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
              <span>{isSyncingCloud ? 'Syncing...' : 'Sync from Cloud'}</span>
            </button>

            {hasAnyCustomAsset && !confirmResetAll && (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset All</span>
              </button>
            )}

            {hasAnyCustomAsset && confirmResetAll && (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleResetAllBranding}
                  disabled={isResettingAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isResettingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Confirm Reset</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(false)}
                  disabled={isResettingAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              </div>
            )}
          </div>
        }
      />

      {/* Segmented Asset Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Branding asset type"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
        >
          {[
            { id: 'logo' as const, label: 'Brand Logo', icon: LayoutTemplate, active: Boolean(platformLogo) },
            { id: 'favicon' as const, label: 'Browser Favicon', icon: Globe, active: Boolean(platformFavicon) },
            { id: 'login-bg' as const, label: 'Hero Visual', icon: ImageIcon, active: Boolean(loginBgGraphic) },
            {
              id: 'industries' as const,
              label: 'Industry Cards (4)',
              icon: Store,
              active: customIndustryCount > 0,
              countLabel: customIndustryCount > 0 ? `${customIndustryCount}/4` : undefined,
            },
            {
              id: 'sections' as const,
              label: `Landing Sections (${totalSectionSlotsCount})`,
              icon: Layers,
              active: activeSectionMediaCount > 0 || customSectionSlots.length > 0,
              countLabel:
                activeSectionMediaCount > 0
                  ? `${activeSectionMediaCount}/${totalSectionSlotsCount}`
                  : customSectionSlots.length > 0
                  ? `+${customSectionSlots.length}`
                  : undefined,
            },
            {
              id: 'partners' as const,
              label: `Partners (${partnerLogos.length})`,
              icon: Building2,
              active: partnerLogos.length > 0,
              countLabel: `${partnerLogos.length}`,
            },
          ].map((item) => {
            const Icon = item.icon;
            const isSelected = subTab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                aria-selected={isSelected}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`relative px-3.5 py-2 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {isSelected && (
                  <GlidingIndicator
                    layoutId="superadmin-branding-subtab-pill"
                    className="absolute inset-0 rounded-lg bg-white dark:bg-slate-800 shadow-2xs"
                  />
                )}
                <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" />
                <span className="relative z-10">{item.label}</span>
                {item.active && (
                  <span className="relative z-10 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {item.countLabel || 'Custom'}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {currentAssetUrl && subTab !== 'industries' && subTab !== 'sections' && subTab !== 'partners' && (
          <button
            id={subTab === 'login-bg' ? 'remove-login-bg-top-btn' : undefined}
            type="button"
            onClick={revertAssetForTab}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-400 border border-slate-200 dark:border-slate-800 hover:border-rose-200 dark:hover:border-rose-800/60 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Revert {subTab === 'logo' ? 'Logo' : subTab === 'favicon' ? 'Favicon' : 'Hero Visual'}</span>
          </button>
        )}
      </div>

      {/* Validation Error Banner */}
      {assetError && (
        <div
          role="alert"
          className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1 font-medium leading-relaxed">{assetError}</div>
          <button
            type="button"
            onClick={() => setAssetError(null)}
            className="text-rose-600 dark:text-rose-400 hover:underline font-medium shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Format / Resolution Advisory */}
      {subTab !== 'industries' && subTab !== 'sections' && subTab !== 'partners' && !assetError && advisoryWarning && (
        <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 leading-relaxed">{advisoryWarning}</div>
        </div>
      )}

      {/* Cloudflare R2 & Database Link Diagnostics */}
      {(showDiagnosticsPanel ||
        r2StorageHealth?.status === 'r2_unconfigured' ||
        Object.values(brandingDiagnostics).some(
          (d) =>
            d &&
            (d.status === 'broken_url' ||
              d.status === 'expired_signed_url' ||
              d.status === 'cors_missing' ||
              d.status === 'r2_unconfigured')
        )) && (
        <div
          className={`rounded-xl border p-4 space-y-3 text-xs ${
            r2StorageHealth?.status === 'r2_unconfigured' ||
            Object.values(brandingDiagnostics).some(
              (d) => d && (d.status === 'broken_url' || d.status === 'expired_signed_url')
            )
              ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <ShieldCheck
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  r2StorageHealth?.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Cloudflare R2 &amp; Database Link Health
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {diagnosticSummary || r2StorageHealth?.detail || 'Checking Cloudflare R2 storage connectivity...'}
                </p>
                {r2StorageHealth?.status === 'r2_unconfigured' && (
                  <p className="text-[11px] font-mono text-amber-800 dark:text-amber-300 pt-1">
                    Setup needed: Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL in server secrets, plus GET/HEAD CORS on the R2 bucket.
                  </p>
                )}
                {isFirestoreQuotaCooldownActive() && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 pt-0.5">
                    Firestore daily read quota is currently exhausted; cached local CDN URLs remain active.
                  </p>
                )}
              </div>
            </div>
            {showDiagnosticsPanel && (
              <button
                type="button"
                onClick={() => setShowDiagnosticsPanel(false)}
                className="text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 font-medium cursor-pointer"
              >
                Hide
              </button>
            )}
          </div>

          {Object.keys(brandingDiagnostics).length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
              {(
                [
                  ['logo', 'Brand Logo'],
                  ['favicon', 'Favicon'],
                  ['hero', 'Hero Visual'],
                  ['industry_retail', 'Retail Card'],
                  ['industry_bars', 'Bars Card'],
                  ['industry_supermarkets', 'Supermarkets'],
                  ['industry_pharmacies', 'Pharmacies'],
                  ...BUILTIN_LANDING_SECTION_SLOTS.map(
                    (s): [BrandingSlotId, string] => [s.slotId, s.title.replace(/^[^·]+·\s*/, '')]
                  ),
                  ...customSectionSlots.map(
                    (id): [BrandingSlotId, string] => [id, sectionMedia[id]?.label || id]
                  ),
                ] as Array<[BrandingSlotId, string]>
              ).map(([slotId, label]) => {
                const diag = brandingDiagnostics[slotId];
                if (!diag) return null;
                const badgeMap: Record<BrandingSlotHealthStatus, { text: string; cls: string }> = {
                  healthy: {
                    text: 'Healthy',
                    cls: 'text-emerald-700 dark:text-emerald-400',
                  },
                  repaired: {
                    text: 'Repaired',
                    cls: 'text-blue-700 dark:text-blue-400',
                  },
                  static_default: {
                    text: 'Static Fallback',
                    cls: 'text-slate-500 dark:text-slate-400',
                  },
                  cors_missing: {
                    text: 'CORS Missing',
                    cls: 'text-amber-700 dark:text-amber-400',
                  },
                  expired_signed_url: {
                    text: 'Expired URL',
                    cls: 'text-rose-700 dark:text-rose-400',
                  },
                  broken_url: {
                    text: 'Broken URL',
                    cls: 'text-rose-700 dark:text-rose-400',
                  },
                  r2_unconfigured: {
                    text: 'R2 Unconfigured',
                    cls: 'text-rose-700 dark:text-rose-400',
                  },
                };
                const badge = badgeMap[diag.status];
                return (
                  <div
                    key={slotId}
                    title={diag.detail}
                    className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-950/60 px-2.5 py-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                      {label}
                    </span>
                    <span className={`font-semibold text-[11px] whitespace-nowrap ${badge.cls}`}>
                      {badge.text}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Partner Logos Infinite Moving Marquee Studio */}
      {subTab === 'partners' ? (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Our Partners &amp; Enterprise Merchants Marquee
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl leading-relaxed">
                  Upload crisp partner logos directly or paste verified <span className="font-mono">https://</span> URLs for the marquee beneath the &ldquo;Save the Ksh 80,000 POS hardware bundle&rdquo; section. Drop an image onto any card or choose an upload quality mode below.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    Upload Quality:
                  </span>
                  <select
                    aria-label="Partner logo upload quality"
                    value={partnerQualityMode}
                    onChange={(e) => setPartnerQualityMode(e.target.value as PartnerLogoQualityMode)}
                    className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                  >
                    <option value="original">Original / Lossless (up to 1024px)</option>
                    <option value="high">Retina 512px · 95%</option>
                    <option value="compact">Compact 256px WebP · 84%</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void handleResetDefaultPartners()}
                  disabled={isSavingPartners}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Defaults</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSavePartners()}
                  disabled={isSavingPartners || (!partnersDirty && draftPartners.length === partnerLogos.length)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isSavingPartners ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{isSavingPartners ? 'Saving...' : partnersDirty ? 'Save & Publish Partners' : 'Published'}</span>
                </button>
              </div>
            </div>

            {partnerFormError && (
              <div
                role="alert"
                className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200"
              >
                <div className="flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>{partnerFormError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPartnerFormError(null)}
                  className="text-rose-600 dark:text-rose-400 hover:underline font-medium cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Live Marquee Preview */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 py-4 px-2 overflow-hidden">
              <div className="flex items-center justify-between px-3 pb-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Live Landing Marquee Preview ({draftPartners.length} cards)
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Hover to pause
                </span>
              </div>
              {draftPartners.length > 0 ? (
                <InfiniteMovingCards items={draftPartners} direction="left" speed="normal" />
              ) : (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Add at least one partner below to display the marquee on the landing page.
                </div>
              )}
            </div>

            {/* Add Partner Form */}
            <form
              onSubmit={handleAddPartner}
              className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
            >
              <input
                ref={newPartnerFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadNewPartnerFile(file);
                  e.target.value = '';
                }}
              />
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Partner Name
                </label>
                <input
                  type="text"
                  value={newPartnerName}
                  onChange={(e) => {
                    setNewPartnerName(e.target.value);
                    if (partnerFormError) setPartnerFormError(null);
                  }}
                  placeholder="e.g., Naivas Supermarket"
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Sector / Subtitle
                </label>
                <input
                  type="text"
                  value={newPartnerTitle}
                  onChange={(e) => setNewPartnerTitle(e.target.value)}
                  placeholder="e.g., Retail Chain Partner"
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="md:col-span-4">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Partner Logo (Upload or URL)
                  </label>
                  {partnerUploadMeta.__new_partner__ && (
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                      {partnerUploadMeta.__new_partner__.width}×{partnerUploadMeta.__new_partner__.height} · {partnerUploadMeta.__new_partner__.format}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => newPartnerFileInputRef.current?.click()}
                    disabled={isUploadingNewPartnerLogo}
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800/70 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isUploadingNewPartnerLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="w-3.5 h-3.5" />
                    )}
                    <span>{isUploadingNewPartnerLogo ? 'Uploading...' : 'Upload'}</span>
                  </button>
                  <input
                    type="url"
                    value={newPartnerLogoUrl}
                    onChange={(e) => {
                      setNewPartnerLogoUrl(e.target.value);
                      setNewPartnerR2Key(null);
                      if (partnerFormError) setPartnerFormError(null);
                    }}
                    placeholder="https://cdn.example.com/logo.png"
                    className="min-w-0 flex-1 px-2.5 py-2 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={isUploadingNewPartnerLogo}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Partner</span>
                </button>
              </div>
            </form>
          </div>

          {/* Partner Cards Editor List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {draftPartners.map((partner, index) => {
              const thumbKey = `${partner.id}:${partner.logoUrl || ''}`;
              const hasValidThumb = Boolean(partner.logoUrl?.trim() && !brokenPartnerThumbs[thumbKey]);
              const initials = partner.name.trim().substring(0, 2).toUpperCase() || 'PT';
              const isUploadingCard = uploadingPartnerId === partner.id;
              const isDraggingCard = draggingPartnerId === partner.id;
              const cardError = partnerCardErrors[partner.id];
              const cardMeta = partnerUploadMeta[partner.id];
              return (
                <div
                  key={partner.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (draggingPartnerId !== partner.id) setDraggingPartnerId(partner.id);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    if (draggingPartnerId === partner.id) setDraggingPartnerId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDraggingPartnerId(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleUploadPartnerCardFile(index, file);
                  }}
                  className={`bg-white dark:bg-slate-900 rounded-xl p-4 space-y-3 border transition ${
                    isDraggingCard
                      ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/30 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <input
                    ref={(el) => {
                      partnerFileInputRefs.current[partner.id] = el;
                    }}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadPartnerCardFile(index, file);
                      e.target.value = '';
                    }}
                  />

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => partnerFileInputRefs.current[partner.id]?.click()}
                        disabled={isUploadingCard}
                        title="Click to upload partner logo image"
                        className="group relative w-12 h-12 rounded-xl overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
                      >
                        {isUploadingCard ? (
                          <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
                        ) : hasValidThumb ? (
                          <img
                            src={partner.logoUrl}
                            alt={partner.name}
                            className="w-full h-full object-contain p-1"
                            onError={() =>
                              setBrokenPartnerThumbs((prev) => ({ ...prev, [thumbKey]: true }))
                            }
                          />
                        ) : (
                          <span className="font-black text-xs text-blue-600 dark:text-blue-400">
                            {initials}
                          </span>
                        )}
                        {!isUploadingCard && (
                          <span className="absolute inset-0 bg-slate-900/55 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                            <UploadCloud className="w-4 h-4" />
                          </span>
                        )}
                      </button>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {partner.name || 'Untitled Partner'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Card #{index + 1} · {partner.title || 'Trusted Partner'}
                        </div>
                        {cardMeta && (
                          <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                            {cardMeta.width}×{cardMeta.height} px · {cardMeta.format} · {formatCompactBytes(cardMeta.bytes)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveDraftPartner(index, -1)}
                        disabled={index === 0}
                        title="Move earlier"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveDraftPartner(index, 1)}
                        disabled={index === draftPartners.length - 1}
                        title="Move later"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraftPartner(index)}
                        title="Remove partner"
                        className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {cardError && (
                    <div
                      role="alert"
                      className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-rose-700 dark:text-rose-300"
                    >
                      <span>{cardError}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPartnerCardErrors((prev) => ({ ...prev, [partner.id]: null }))
                        }
                        className="font-medium hover:underline shrink-0 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Partner Name
                      </label>
                      <input
                        type="text"
                        value={partner.name}
                        onChange={(e) => handleUpdateDraftPartner(index, 'name', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                        Subtitle / Category
                      </label>
                      <input
                        type="text"
                        value={partner.title || ''}
                        onChange={(e) => handleUpdateDraftPartner(index, 'title', e.target.value)}
                        placeholder="Trusted Partner"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Logo Image (Direct Upload or https:// URL)
                      </label>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        Drop image on card
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => partnerFileInputRefs.current[partner.id]?.click()}
                        disabled={isUploadingCard}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800/70 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {isUploadingCard ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <UploadCloud className="w-3.5 h-3.5" />
                        )}
                        <span>{isUploadingCard ? 'Uploading...' : 'Upload Image'}</span>
                      </button>
                      <input
                        type="text"
                        value={partner.logoUrl || ''}
                        onChange={(e) => handleUpdateDraftPartner(index, 'logoUrl', e.target.value)}
                        placeholder="https://... (or upload directly)"
                        className="min-w-0 flex-1 px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {partner.logoUrl && (
                        <button
                          type="button"
                          onClick={() => handleUpdateDraftPartner(index, 'logoUrl', '')}
                          title="Clear logo URL to use initials badge"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : /* Landing Sections Adaptive Media Studio */
      subTab === 'sections' ? (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Landing Page Section Media Slots
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl leading-relaxed">
                  Upload transparent PNG/SVG cutouts, photos, or looping MP4/WebM videos (or paste a verified https:// URL) for any landing showcase or decision card. Leaving a slot unset keeps its built-in interactive visual active.
                </p>
              </div>
              <span className="font-mono tabular-nums text-[11px] font-semibold px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 whitespace-nowrap shrink-0">
                PNG / SVG / WebP / JPG · MP4 / WebM / MOV
              </span>
            </div>

            {/* Register Custom / Future Section Slot */}
            <form
              onSubmit={handleCreateCustomSectionSlot}
              className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-2.5"
            >
              <div className="flex-1 min-w-0">
                <label htmlFor="new-section-slot-input" className="sr-only">
                  Add custom landing section slot
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="new-section-slot-input"
                    type="text"
                    value={newSectionLabel}
                    onChange={(e) => {
                      setNewSectionLabel(e.target.value);
                      if (newSectionError) setNewSectionError(null);
                    }}
                    placeholder="Add future section slot (e.g., Merchant Case Study or Hardware Spotlight)"
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {newSectionLabel.trim() && normalizeCustomSectionSlug(newSectionLabel) && (
                    <span className="hidden md:inline-block font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      ID: {normalizeCustomSectionSlug(newSectionLabel)}
                    </span>
                  )}
                </div>
                {newSectionError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium mt-1">
                    {newSectionError}
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={isCreatingSectionSlot || !newSectionLabel.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {isCreatingSectionSlot ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Add Section Slot</span>
              </button>
            </form>
          </div>

          {(() => {
            const renderSectionSlotCard = (
              def: LandingSectionSlotDefinition,
              isCustomSlot: boolean
            ) => {
              const slotId = def.slotId;
              const spec = getBrandingSlotSpec(slotId);
              const entry = sectionMedia[slotId];
              const activeUrl = entry?.url || null;
              const hasMedia = Boolean(activeUrl);
              const isCardDragging = sectionDraggingId === slotId;
              const isCardProcessing = sectionProcessingId === slotId;
              const cardError = sectionErrors[slotId];
              const cardMetrics = sectionMetrics[slotId];
              const urlVal = sectionUrlValues[slotId] || '';
              const inlineSecUrlCheck = urlVal.trim()
                ? validateBrandingAssetUrl(urlVal, { allowVideo: true })
                : null;
              const mediaFormatHint =
                cardMetrics?.format ||
                entry?.format ||
                (activeUrl ? detectImageFormatLabel(activeUrl, entry?.name) : undefined);

              return (
                <div
                  key={slotId}
                  className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
                >
                  {/* Top Spec Bar */}
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <span className="truncate">{def.title}</span>
                        <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={
                            hasMedia
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400 font-normal'
                          }
                        >
                          {hasMedia
                            ? (() => {
                                const secKind = detectBrandingMediaKind(activeUrl, entry?.name, mediaFormatHint);
                                if (secKind === 'youtube') return 'YouTube video';
                                if (secKind === 'video') return 'Custom video';
                                return 'Custom image';
                              })()
                            : 'Built-in visual active'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                        {def.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopySlotId(slotId)}
                      title="Copy slot ID for landing page integration"
                      className="inline-flex items-center gap-1 font-mono text-[10px] font-medium px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedSlotId === slotId ? (
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{slotId}</span>
                    </button>
                  </div>

                  {/* Hidden Per-Slot File Input */}
                  <input
                    id={`section-file-input-${slotId}`}
                    ref={(el) => {
                      sectionFileInputRefs.current[slotId] = el;
                    }}
                    type="file"
                    accept={spec.accept}
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        handleProcessSectionFile(slotId, e.target.files[0]);
                        e.target.value = '';
                      }
                    }}
                    className="hidden"
                  />

                  {/* Adaptive Drop & Live Media Preview Target */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Upload image or video for ${def.title}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        sectionFileInputRefs.current[slotId]?.click();
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setSectionDraggingId(null);
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        handleProcessSectionFile(slotId, e.dataTransfer.files[0]);
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setSectionDraggingId(slotId);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setSectionDraggingId(null);
                    }}
                    onClick={() => sectionFileInputRefs.current[slotId]?.click()}
                    className={`group relative min-h-[190px] w-full p-4 flex items-center justify-center overflow-hidden cursor-pointer border-b transition focus-visible:outline-2 focus-visible:outline-blue-600 bg-gradient-to-br from-emerald-50/80 via-sky-50/70 to-amber-50/80 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 ${
                      isCardDragging
                        ? 'border-blue-500 ring-2 ring-inset ring-blue-500/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <AdaptiveMediaField
                      mediaUrl={activeUrl}
                      mediaName={entry?.name}
                      mediaFormat={mediaFormatHint}
                      alt={def.defaultAlt}
                      maxHeightClass="max-h-[165px]"
                      showVideoControls={true}
                      controlsSize="sm"
                      fallbackNode={
                        <div className="flex flex-col items-center justify-center text-center px-4 py-5 gap-2">
                          <UploadCloud className="w-6 h-6 text-slate-400 dark:text-slate-500" />
                          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            {isCustomSlot
                              ? 'No custom media uploaded yet'
                              : 'Using built-in interactive landing visual'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-xs">
                            {def.recommendedHint}
                          </div>
                        </div>
                      }
                    />

                    {(isCardProcessing ||
                      isCardDragging ||
                      (hasMedia &&
                        detectBrandingMediaKind(activeUrl, entry?.name, mediaFormatHint) !==
                          'youtube')) && (
                      <div
                        className={`absolute inset-0 flex flex-col items-center justify-center p-4 text-center transition-opacity pointer-events-none ${
                          isCardProcessing || isCardDragging
                            ? 'bg-slate-950/70 opacity-100'
                            : 'bg-slate-950/50 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                        }`}
                      >
                        {isCardProcessing ? (
                          <>
                            <Loader2 className="w-6 h-6 text-white animate-spin mb-1.5" />
                            <span className="text-xs font-semibold text-white">
                              {brandingUploadProgress?.slotId === slotId
                                ? `${brandingUploadProgress.stage} ${brandingUploadProgress.percent}%`
                                : 'Uploading media to Cloudflare R2...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <UploadCloud className="w-6 h-6 text-white mb-1.5" />
                            <span className="text-xs font-semibold text-white">
                              {isCardDragging
                                ? 'Drop image or video to upload'
                                : 'Click or drop transparent PNG, photo, or video'}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-blue-200 mt-0.5">
                              {spec.formatsLabel}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Footer: Metadata, URL Form & Controls */}
                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span className="truncate font-sans font-medium text-slate-700 dark:text-slate-300">
                          {hasMedia ? entry?.name || 'Custom Asset' : 'Slot ready for image or video'}
                        </span>
                        {hasMedia && (
                          <span>
                            {cardMetrics?.valid
                              ? `${cardMetrics.width} × ${cardMetrics.height} px · ${mediaFormatHint || 'CDN'}`
                              : mediaFormatHint || 'CDN URL'}
                          </span>
                        )}
                      </div>

                      {cardError && (
                        <div className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-lg px-2.5 py-2 flex items-start gap-2">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span className="flex-1">{cardError}</span>
                        </div>
                      )}

                      {sectionUrlOpenId === slotId && (
                        <form
                          onSubmit={(e) => handleApplySectionUrl(e, slotId)}
                          className="flex items-center gap-1.5 pt-1"
                        >
                          <input
                            type="url"
                            value={urlVal}
                            onChange={(e) =>
                              setSectionUrlValues((prev) => ({
                                ...prev,
                                [slotId]: e.target.value,
                              }))
                            }
                            placeholder="https://youtube.com/watch?v=... or https://cdn.example.com/demo.mp4"
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="submit"
                            disabled={
                              isCardProcessing ||
                              !urlVal.trim() ||
                              Boolean(inlineSecUrlCheck && !inlineSecUrlCheck.valid)
                            }
                            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
                          >
                            Apply
                          </button>
                        </form>
                      )}
                      {sectionUrlOpenId === slotId && inlineSecUrlCheck && !inlineSecUrlCheck.valid && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          {inlineSecUrlCheck.error}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => sectionFileInputRefs.current[slotId]?.click()}
                          disabled={isCardProcessing}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition cursor-pointer whitespace-nowrap"
                        >
                          <UploadCloud className="w-3.5 h-3.5" />
                          <span>Upload Media</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSectionUrlOpenId((prev) => (prev === slotId ? null : slotId))
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium transition cursor-pointer whitespace-nowrap"
                        >
                          <LinkIcon className="w-3 h-3" />
                          <span>{sectionUrlOpenId === slotId ? 'Hide URL' : 'URL'}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        {hasMedia && (
                          <button
                            type="button"
                            onClick={() => removeSectionMedia(slotId)}
                            disabled={isCardProcessing}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 transition cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Revert</span>
                          </button>
                        )}
                        {isCustomSlot && (
                          <button
                            type="button"
                            onClick={() => void deleteCustomSectionSlot(slotId)}
                            disabled={isCardProcessing}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 transition cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Slot</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            };

            const lifecycleDefs = BUILTIN_LANDING_SECTION_SLOTS.filter(
              (s) => s.group === 'Lifecycle Showcase'
            );
            const decisionDefs = BUILTIN_LANDING_SECTION_SLOTS.filter(
              (s) => s.group === 'Dual-Path Decision Cards'
            );
            const customDefs: LandingSectionSlotDefinition[] = customSectionSlots.map((slotId) => ({
              slotId,
              title: sectionMedia[slotId]?.label || slotId,
              group: 'Custom Sections',
              description: 'Custom landing slot ready for image, transparent cutout, or looping video.',
              recommendedHint: 'Transparent PNG/SVG cutout, photo, or looping MP4/WebM',
              defaultAlt: sectionMedia[slotId]?.label || 'SokoPoS section visual',
            }));

            return (
              <>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Dual-Path Decision Cards (2 Slots)
                    </h5>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Expands a responsive side/top media box next to card copy
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {decisionDefs.map((def) => renderSectionSlotCard(def, false))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Lifecycle Showcase Cards (3 Slots)
                    </h5>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Replaces the interactive simulator stage when active
                    </span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                    {lifecycleDefs.map((def) => renderSectionSlotCard(def, false))}
                  </div>
                </div>

                {customDefs.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Custom &amp; Future Sections ({customDefs.length})
                      </h5>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pass the slot ID into AdaptiveMediaField in any new section
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {customDefs.map((def) => renderSectionSlotCard(def, true))}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      ) : /* Industry Solutions 4-Card Upload Studio */
      subTab === 'industries' ? (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Industry Solutions Gallery Imagery (4 Slots)
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Click any highlighted card preview or drop an image file from your computer to replace the landing page sector photography. Oversized images auto-optimize to 1200 × 900 px.
              </p>
            </div>
            <span className="font-mono tabular-nums text-[11px] font-semibold px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 whitespace-nowrap shrink-0">
              Recommended: 1200 × 900 px (4:3)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {RETAIL_INDUSTRIES.map((industry) => {
              const slotId = `industry_${industry.id}` as BrandingSlotId;
              const spec = BRANDING_SLOT_SPECS[slotId];
              const customEntry = industryImages[industry.id];
              const activeUrl = customEntry?.url || industry.image;
              const isCustom = Boolean(customEntry?.url);
              const isCardDragging = industryDraggingId === industry.id;
              const isCardProcessing = industryProcessingId === industry.id;
              const cardError = industryErrors[industry.id];
              const cardMetrics = industryMetrics[industry.id];
              const urlVal = industryUrlValues[industry.id] || '';
              const inlineIndUrlCheck = urlVal.trim() ? validateBrandingAssetUrl(urlVal) : null;
              const isPortraitWarning =
                isCustom && cardMetrics?.valid && cardMetrics.aspectRatio < 1.05;

              return (
                <div
                  key={industry.id}
                  className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col"
                >
                  {/* Top Spec Bar */}
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/40">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <span>{industry.name}</span>
                        <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                        <span
                          className={
                            isCustom
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400 font-normal'
                          }
                        >
                          {isCustom ? 'Custom upload' : 'Default photo'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {industry.sectorLabel}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 whitespace-nowrap shrink-0">
                      {spec.recommendedDimensions} · {spec.aspectRatioLabel}
                    </span>
                  </div>

                  {/* Hidden Per-Card File Input */}
                  <input
                    id={`industry-file-input-${industry.id}`}
                    ref={(el) => {
                      industryFileInputRefs.current[industry.id] = el;
                    }}
                    type="file"
                    accept={spec.accept}
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        handleProcessIndustryFile(industry.id, e.target.files[0]);
                        e.target.value = '';
                      }
                    }}
                    className="hidden"
                  />

                  {/* Clickable & Drag-Drop 4:3 Preview Upload Target */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`Upload custom image for ${industry.name} (${spec.recommendedDimensions})`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        industryFileInputRefs.current[industry.id]?.click();
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIndustryDraggingId(null);
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        handleProcessIndustryFile(industry.id, e.dataTransfer.files[0]);
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIndustryDraggingId(industry.id);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIndustryDraggingId(null);
                    }}
                    onClick={() => industryFileInputRefs.current[industry.id]?.click()}
                    className={`group relative aspect-[4/3] w-full bg-slate-100 dark:bg-slate-950 overflow-hidden cursor-pointer border-b transition focus-visible:outline-2 focus-visible:outline-blue-600 ${
                      isCardDragging
                        ? 'border-blue-500 ring-2 ring-inset ring-blue-500/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <img
                      src={activeUrl}
                      alt={industry.imageAlt}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== industry.image) {
                          e.currentTarget.src = industry.image;
                        }
                      }}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                    <div
                      className={`absolute inset-0 flex flex-col items-center justify-center p-4 text-center transition-opacity ${
                        isCardProcessing || isCardDragging
                          ? 'bg-slate-950/70 opacity-100'
                          : 'bg-slate-950/55 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                      }`}
                    >
                      {isCardProcessing ? (
                        <>
                          <Loader2 className="w-6 h-6 text-white animate-spin mb-1.5" />
                          <span className="text-xs font-semibold text-white">
                            {brandingUploadProgress?.slotId === slotId
                              ? `${brandingUploadProgress.stage} ${brandingUploadProgress.percent}%`
                              : `Optimizing for ${spec.recommendedDimensions}...`}
                          </span>
                        </>
                      ) : (
                        <>
                          <UploadCloud className="w-6 h-6 text-white mb-1.5" />
                          <span className="text-xs font-semibold text-white">
                            {isCardDragging ? 'Drop image to upload' : 'Click or drop image from computer'}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-blue-200 mt-0.5">
                            Recommended: {spec.recommendedDimensions} ({spec.aspectRatioLabel})
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Card Footer: Metadata, Advisories & Controls */}
                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span className="truncate font-sans font-medium text-slate-700 dark:text-slate-300">
                          {isCustom ? customEntry?.name || 'Custom Asset' : 'Bundled Kenyan Retail Asset'}
                        </span>
                        {isCustom && cardMetrics?.valid && (
                          <span>
                            {cardMetrics.width} × {cardMetrics.height} px · CDN URL
                          </span>
                        )}
                      </div>

                      {cardError && (
                        <div className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-lg px-2.5 py-2 flex items-start gap-2">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span className="flex-1">{cardError}</span>
                        </div>
                      )}

                      {!cardError && isPortraitWarning && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>
                            Portrait image ({cardMetrics?.width} × {cardMetrics?.height} px); landscape 4:3 fits best.
                          </span>
                        </div>
                      )}

                      {industryUrlOpenId === industry.id && (
                        <form
                          onSubmit={(e) => handleApplyIndustryUrl(e, industry.id)}
                          className="flex items-center gap-1.5 pt-1"
                        >
                          <input
                            type="url"
                            value={urlVal}
                            onChange={(e) =>
                              setIndustryUrlValues((prev) => ({
                                ...prev,
                                [industry.id]: e.target.value,
                              }))
                            }
                            placeholder="https://cdn.example.com/shop-photo.jpg"
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="submit"
                            disabled={
                              isCardProcessing ||
                              !urlVal.trim() ||
                              Boolean(inlineIndUrlCheck && !inlineIndUrlCheck.valid)
                            }
                            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
                          >
                            Apply
                          </button>
                        </form>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => industryFileInputRefs.current[industry.id]?.click()}
                          disabled={isCardProcessing}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition cursor-pointer whitespace-nowrap"
                        >
                          <UploadCloud className="w-3.5 h-3.5" />
                          <span>Upload Photo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setIndustryUrlOpenId((prev) =>
                              prev === industry.id ? null : industry.id
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium transition cursor-pointer whitespace-nowrap"
                        >
                          <LinkIcon className="w-3 h-3" />
                          <span>{industryUrlOpenId === industry.id ? 'Hide URL' : 'URL'}</span>
                        </button>
                      </div>

                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => removeIndustryImage(industry.id)}
                          disabled={isCardProcessing}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 transition cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Revert</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Two-Column Studio Workspace for Logo, Favicon & Hero Visual */
        <div
          ref={studioSplitRef}
          className="flex flex-col lg:flex-row lg:items-stretch gap-6 lg:gap-0"
        >
        {/* Left Column: Upload, URL Validation, Active Asset & Presets */}
        <div
          style={{ '--studio-left-w': `${studioLeftPct}%` } as React.CSSProperties}
          className="w-full lg:w-[var(--studio-left-w)] lg:shrink-0 lg:pr-5 space-y-5 min-w-0"
        >
          {/* Card 1: Upload & External URL */}
          <div className="bg-white dark:bg-slate-900 rounded-xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {tabMeta.title}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {tabMeta.subtitle}
                </p>
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {tabMeta.formatsLabel}
              </span>
            </div>

            <input
              id={tabMeta.inputId}
              ref={fileInputRef}
              type="file"
              accept={tabMeta.accept}
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleProcessFile(e.target.files[0]);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />

            <div
              id={tabMeta.dropzoneId}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  handleProcessFile(e.dataTransfer.files[0]);
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsDragging(false);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-6 text-center transition cursor-pointer flex flex-col items-center justify-center gap-2.5 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                  : isProcessingFile
                  ? 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pointer-events-none'
                  : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 bg-slate-50/40 dark:bg-slate-950/30'
              }`}
            >
              {isProcessingFile ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {brandingUploadProgress
                      ? `${brandingUploadProgress.stage} ${brandingUploadProgress.percent}%`
                      : 'Validating & optimizing asset for CDN...'}
                  </p>
                  {brandingUploadProgress && (
                    <div className="w-48 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all duration-150"
                        style={{ width: `${brandingUploadProgress.percent}%` }}
                      />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <UploadCloud className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {subTab === 'login-bg'
                        ? 'Drag & drop a transparent PNG/SVG, image, or MP4/WebM video here'
                        : 'Drag & drop an image file here, or click to upload from your computer'}
                    </p>
                    <p className="inline-block font-mono tabular-nums text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300">
                      {tabMeta.dimensionsHint}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition whitespace-nowrap">
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>{tabMeta.selectButtonLabel}</span>
                  </span>
                </>
              )}
            </div>

            {/* External Verified URL Input */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <label
                htmlFor={`branding-url-input-${subTab}`}
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {subTab === 'login-bg'
                  ? 'Or apply a verified image, video, or YouTube URL'
                  : 'Or apply a verified image URL'}
              </label>
              <form onSubmit={handleApplyUrl} className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <LinkIcon className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id={`branding-url-input-${subTab}`}
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (assetError) setAssetError(null);
                    }}
                    placeholder={tabMeta.urlPlaceholder}
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isApplyingUrl || !urlInput.trim() || Boolean(inlineUrlValidation && !inlineUrlValidation.valid)}
                  className="bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium px-4 py-2 rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {isApplyingUrl ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{isApplyingUrl ? 'Verifying...' : tabMeta.buttonLabel}</span>
                </button>
              </form>
              {inlineUrlValidation && !inlineUrlValidation.valid && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  {inlineUrlValidation.error}
                </p>
              )}
            </div>
          </div>

          {/* Card 2: Active Asset Status */}
          {currentAssetUrl ? (() => {
            const matchedPreset =
              subTab === 'logo'
                ? LOGO_PRESETS.find((p) => p.name === currentAssetName)
                : subTab === 'favicon'
                ? FAVICON_PRESETS.find((p) => p.name === currentAssetName)
                : LOGIN_BG_PRESETS.find((p) => p.name === currentAssetName);
            const activeSlotId: BrandingSlotId =
              subTab === 'logo' ? 'logo' : subTab === 'favicon' ? 'favicon' : 'hero';
            const slotDiag = brandingDiagnostics[activeSlotId];
            const needsRecovery =
              previewLoadError ||
              slotDiag?.status === 'broken_url' ||
              slotDiag?.status === 'expired_signed_url';

            return (
              <div
                className={`rounded-xl p-4 border flex flex-wrap items-center justify-between gap-3 ${
                  needsRecovery
                    ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-16 h-11 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 shrink-0 p-1 flex items-center justify-center">
                    {previewLoadError ? (
                      <AlertCircle className="w-4 h-4 text-rose-500" />
                    ) : subTab === 'login-bg' &&
                      currentAssetUrl &&
                      detectBrandingMediaKind(currentAssetUrl, currentAssetName, activeMetrics?.format) === 'youtube' ? (
                      <div className="relative w-full h-full">
                        <img
                          src={parseYouTubeUrl(currentAssetUrl)?.fallbackPosterUrl || ''}
                          alt={currentAssetName}
                          referrerPolicy="no-referrer"
                          onError={() => setPreviewLoadError(true)}
                          className="w-full h-full object-cover rounded-sm"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 flex items-center justify-center bg-black/30 rounded-sm"
                        >
                          <Play className="w-3.5 h-3.5 text-white fill-current" />
                        </span>
                      </div>
                    ) : subTab === 'login-bg' &&
                      currentAssetUrl &&
                      detectBrandingMediaKind(currentAssetUrl, currentAssetName, activeMetrics?.format) === 'video' ? (
                      <video
                        src={currentAssetUrl}
                        muted
                        playsInline
                        loop
                        autoPlay
                        onError={() => setPreviewLoadError(true)}
                        className="w-full h-full object-cover rounded-sm"
                      />
                    ) : (
                      <img
                        src={
                          subTab === 'logo'
                            ? resolvedLogoPreview.src
                            : subTab === 'favicon'
                            ? resolvedFaviconPreview.src
                            : resolvedHeroPreview.src
                        }
                        alt={currentAssetName}
                        referrerPolicy="no-referrer"
                        onError={() => setPreviewLoadError(true)}
                        className={
                          subTab === 'login-bg'
                            ? 'w-full h-full object-contain rounded-sm'
                            : 'max-h-full max-w-full object-contain'
                        }
                      />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {currentAssetName}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      {needsRecovery ? (
                        <span className="text-rose-600 dark:text-rose-400 font-sans font-medium">
                          {slotDiag?.status === 'expired_signed_url'
                            ? 'Signed URL expired — re-upload or click Verify & Repair'
                            : 'CDN link unreachable — re-upload or revert to static fallback'}
                        </span>
                      ) : (
                        <>
                          <span className="text-emerald-600 dark:text-emerald-400 font-sans font-medium">
                            Active
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{assetFormat}</span>
                          {activeMetrics?.valid && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {activeMetrics.width} × {activeMetrics.height} px
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{activeCachedOffline ? 'CDN + Offline Cache' : 'CDN URL'}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {needsRecovery && matchedPreset && r2StorageHealth?.ok && (
                    <button
                      type="button"
                      disabled={isProcessingFile}
                      onClick={() => void applyPresetAsset(matchedPreset)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>Re-upload Preset</span>
                    </button>
                  )}

                  <button
                    id={subTab === 'login-bg' ? 'remove-login-bg-card-btn' : undefined}
                    type="button"
                    onClick={revertAssetForTab}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 transition inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Revert</span>
                  </button>
                </div>
              </div>
            );
          })() : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
              <CheckCircle2 className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
              <span>
                {subTab === 'logo' && 'Default SokoPoS wordmark and badge lockup active.'}
                {subTab === 'favicon' && 'Default SokoPoS blue S mark active in browser tabs.'}
                {subTab === 'login-bg' && 'Default curated Kenyan retail POS showcase photograph active.'}
              </span>
            </div>
          )}

          {/* Card 3: Curated Presets */}
          <div className="bg-white dark:bg-slate-900 rounded-xl p-5 border border-slate-200 dark:border-slate-800 space-y-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {subTab === 'logo'
                  ? 'Curated Brand Logo Presets'
                  : subTab === 'favicon'
                  ? 'Curated Favicon Presets'
                  : 'Curated Terminal Background Presets'}
              </h4>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">1-click apply</span>
            </div>

            {subTab === 'logo' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {LOGO_PRESETS.map((preset) => {
                  const isSelected = platformLogoName === preset.name;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isProcessingFile}
                      onClick={() => applyPresetAsset(preset)}
                      className={`group rounded-lg border text-left transition cursor-pointer p-3 flex flex-col justify-between gap-2.5 disabled:opacity-60 ${
                        isSelected
                          ? 'border-blue-600 ring-1 ring-blue-600/30 bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/40'
                      }`}
                    >
                      <div className="h-10 bg-slate-50 rounded-md p-1.5 flex items-center justify-center border border-slate-200/80">
                        <img
                          src={preset.url}
                          alt={preset.name}
                          referrerPolicy="no-referrer"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 truncate">
                            {preset.name}
                          </span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />}
                        </div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 block truncate">
                          {preset.tag}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {subTab === 'favicon' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {FAVICON_PRESETS.map((preset) => {
                  const isSelected = platformFaviconName === preset.name;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isProcessingFile}
                      onClick={() => applyPresetAsset(preset)}
                      className={`group rounded-lg border text-center transition cursor-pointer p-3 flex flex-col items-center gap-2 disabled:opacity-60 ${
                        isSelected
                          ? 'border-blue-600 ring-1 ring-blue-600/30 bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/40'
                      }`}
                    >
                      <div className="w-10 h-10 bg-slate-100 dark:bg-slate-900 rounded-lg p-1.5 flex items-center justify-center border border-slate-200/80 dark:border-slate-800">
                        <img
                          src={preset.url}
                          alt={preset.name}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 object-contain"
                        />
                      </div>
                      <div className="min-w-0 w-full">
                        <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 truncate block">
                          {preset.name}
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 block truncate">
                          {preset.tag}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {subTab === 'login-bg' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {LOGIN_BG_PRESETS.map((preset) => {
                  const isSelected = loginBgGraphicName === preset.name;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isProcessingFile}
                      onClick={() => applyPresetAsset(preset)}
                      className={`group rounded-lg border text-left transition cursor-pointer p-2.5 flex items-center gap-3 disabled:opacity-60 ${
                        isSelected
                          ? 'border-blue-600 ring-1 ring-blue-600/30 bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/40'
                      }`}
                    >
                      <div className="w-16 h-10 rounded-md overflow-hidden shrink-0 border border-slate-200/80 dark:border-slate-700 bg-slate-900">
                        <img
                          src={preset.url}
                          alt={preset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 truncate">
                            {preset.name}
                          </span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />}
                        </div>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 block truncate">
                          {preset.tag}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <SectionResizer
          value={studioLeftPct}
          min={38}
          max={72}
          defaultValue={58}
          unit="%"
          containerRef={studioSplitRef}
          onChange={setStudioLeftPct}
          onReset={resetStudioLeftPct}
          label="Resize branding editor and preview canvas"
          className="hidden lg:block"
          stickyHandle
        />

        {/* Right Column: Real-Time Interactive Preview Canvas */}
        <div className="w-full lg:flex-1 lg:pl-5 lg:self-start lg:sticky lg:top-6 min-w-0">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {/* Canvas Toolbar */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/50">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>Real-Time Preview Canvas</span>
              </span>

              {subTab === 'login-bg' ? (
                <button
                  type="button"
                  onClick={() => setEnableBgScrim(!enableBgScrim)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer transition whitespace-nowrap"
                >
                  <span>{enableBgScrim ? 'Scrim: On' : 'Scrim: Off'}</span>
                </button>
              ) : (
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewSurface('light')}
                    className={`px-2 py-0.5 rounded-md inline-flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                      previewSurface === 'light'
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Sun className="w-3 h-3" />
                    <span>Light</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewSurface('dark')}
                    className={`px-2 py-0.5 rounded-md inline-flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                      previewSurface === 'dark'
                        ? 'bg-slate-900 text-white shadow-2xs font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Moon className="w-3 h-3" />
                    <span>Dark</span>
                  </button>
                </div>
              )}
            </div>

            {/* Canvas Body */}
            <div className="p-4 space-y-4">
              {subTab === 'logo' && (
                <>
                  {/* 1. POS Top Header Simulation */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">POS Header Bar</span>
                      <span>{previewSurface === 'light' ? 'Light surface' : 'Dark surface'}</span>
                    </div>
                    <div
                      className={`rounded-xl p-3 border transition flex items-center justify-between ${
                        previewSurface === 'light'
                          ? 'bg-white border-slate-200 text-slate-900'
                          : 'bg-slate-950 border-slate-800 text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <AppLogo theme={previewSurface} size="sm" />
                        <span
                          className={`text-[10px] font-medium border-l pl-2 truncate ${
                            previewSurface === 'light'
                              ? 'text-slate-500 border-slate-200'
                              : 'text-slate-400 border-slate-800'
                          }`}
                        >
                          Flagship Branch
                        </span>
                      </div>
                      <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                        Online
                      </span>
                    </div>
                  </div>

                  {/* 2. Mobile Drawer Simulation */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">Mobile Drawer Header</span>
                      <span>Compact width (280 px)</span>
                    </div>
                    <div className="flex justify-start">
                      <div
                        className={`w-[260px] rounded-xl p-3 border transition flex items-center justify-between ${
                          previewSurface === 'light'
                            ? 'bg-white border-slate-200 text-slate-900'
                            : 'bg-slate-950 border-slate-800 text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Menu
                            className={`w-4 h-4 shrink-0 ${
                              previewSurface === 'light' ? 'text-slate-600' : 'text-slate-300'
                            }`}
                          />
                          <AppLogo theme={previewSurface} size="sm" />
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">Close</span>
                      </div>
                    </div>
                  </div>

                  {/* 3. Sign-In Navigation Bar + Safe Frame */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">Sign-In &amp; Landing Bar</span>
                      <span>Light header</span>
                    </div>
                    <div className="rounded-xl p-3 border border-slate-200 dark:border-slate-800 bg-[#f4f7f6] flex items-center justify-between">
                      <AppLogo theme="light" size="sm" />
                      <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-600">
                        <span>Pricing</span>
                        <span className="px-2 py-0.5 rounded bg-blue-600 text-white">Launch POS</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 gap-2">
                      <span className="font-medium flex items-center gap-1">
                        <Crop className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                        <span>Safe Frame Alignment (4:1)</span>
                      </span>
                      <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 tabular-nums">
                        {activeMetrics?.valid
                          ? `${activeMetrics.width} × ${activeMetrics.height} px`
                          : '400 × 100 px'}
                      </span>
                    </div>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Upload platform logo from computer (Recommended 400 by 100 px)"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsPreviewDragging(false);
                        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                          handleProcessFile(e.dataTransfer.files[0]);
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsPreviewDragging(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        setIsPreviewDragging(false);
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      className={`group aspect-[4/1] rounded-xl border border-dashed flex items-center justify-center p-3 relative overflow-hidden cursor-pointer transition focus-visible:outline-2 focus-visible:outline-blue-600 ${
                        isPreviewDragging
                          ? 'border-blue-500 ring-2 ring-blue-500/30 bg-blue-50/70 dark:bg-blue-950/30'
                          : previewSurface === 'light'
                          ? 'bg-slate-50 border-slate-300 hover:border-blue-500'
                          : 'bg-slate-950 border-slate-700 hover:border-blue-500'
                      }`}
                    >
                      {platformLogo && !previewLoadError ? (
                        <>
                          <img
                            src={resolvedLogoPreview.src}
                            alt="Logo blueprint fit"
                            referrerPolicy="no-referrer"
                            onError={() => {
                              resolvedLogoPreview.handleImageError();
                              setPreviewLoadError(true);
                            }}
                            className="max-h-14 max-w-[240px] object-contain"
                          />
                          <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white text-xs font-medium">
                            <UploadCloud className="w-4 h-4" />
                            <span>Replace logo from computer (400 × 100 px)</span>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1 text-center">
                          <span className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-300">
                            400 × 100 px lockup area
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                            <UploadCloud className="w-3.5 h-3.5" />
                            <span>Click or drop to upload from computer</span>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {subTab === 'favicon' && (
                <>
                  {/* Browser Tab Simulation */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">Desktop Browser Tab</span>
                      <span className="tabular-nums">16 × 16 px rendering</span>
                    </div>
                    <div
                      className={`rounded-xl overflow-hidden border ${
                        previewSurface === 'light'
                          ? 'bg-slate-100 border-slate-200'
                          : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <div
                        className={`px-3 pt-2.5 flex items-center gap-3 border-b ${
                          previewSurface === 'light'
                            ? 'bg-slate-200/80 border-slate-200'
                            : 'bg-slate-900 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-1 pb-2" aria-hidden="true">
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                        </div>

                        <div
                          className={`px-3 py-1.5 rounded-t-lg text-xs font-medium flex items-center gap-2 max-w-[210px] border-t border-x ${
                            previewSurface === 'light'
                              ? 'bg-white text-slate-900 border-slate-200'
                              : 'bg-slate-950 text-slate-100 border-slate-800'
                          }`}
                        >
                          <img
                            src={!previewLoadError ? resolvedFaviconPreview.src : BUNDLED_STATIC_FAVICON_PATH}
                            alt="Tab Favicon"
                            referrerPolicy="no-referrer"
                            onError={() => {
                              resolvedFaviconPreview.handleImageError();
                              setPreviewLoadError(true);
                            }}
                            className="w-4 h-4 rounded-xs object-contain shrink-0"
                          />
                          <span className="truncate text-[11px] font-semibold">SokoPoS Point of Sale</span>
                        </div>
                      </div>

                      <div
                        className={`px-3 py-2 flex items-center gap-2 text-[11px] font-mono ${
                          previewSurface === 'light'
                            ? 'bg-white text-slate-500'
                            : 'bg-slate-950 text-slate-400'
                        }`}
                      >
                        <Lock className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span className="truncate">https://sokopos.co.ke/app</span>
                      </div>
                    </div>
                  </div>

                  {/* Mobile / Bookmark Tile Preview (Clickable Upload Target) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 gap-2">
                      <span className="font-medium">App Shortcut &amp; Bookmark Tile</span>
                      <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 tabular-nums">
                        64 × 64 px / 128 × 128 px
                      </span>
                    </div>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Upload favicon from computer (Recommended 64 by 64 px or 128 by 128 px)"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsPreviewDragging(false);
                        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                          handleProcessFile(e.dataTransfer.files[0]);
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsPreviewDragging(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        setIsPreviewDragging(false);
                      }}
                      onClick={() => fileInputRef.current?.click()}
                      className={`group p-5 rounded-xl border border-dashed flex flex-col items-center justify-center gap-2 cursor-pointer transition focus-visible:outline-2 focus-visible:outline-blue-600 ${
                        isPreviewDragging
                          ? 'border-blue-500 ring-2 ring-blue-500/30 bg-blue-50/70 dark:bg-blue-950/30'
                          : previewSurface === 'light'
                          ? 'bg-slate-50 border-slate-300 hover:border-blue-500'
                          : 'bg-slate-950 border-slate-700 hover:border-blue-500'
                      }`}
                    >
                      <div className="flex flex-col items-center gap-1.5">
                        <div
                          className={`w-14 h-14 rounded-2xl border flex items-center justify-center p-2 shadow-2xs ${
                            previewSurface === 'light'
                              ? 'bg-white border-slate-200'
                              : 'bg-slate-900 border-slate-800'
                          }`}
                        >
                          <img
                            src={!previewLoadError ? resolvedFaviconPreview.src : BUNDLED_STATIC_FAVICON_PATH}
                            alt="Shortcut Tile"
                            referrerPolicy="no-referrer"
                            onError={resolvedFaviconPreview.handleImageError}
                            className="w-9 h-9 object-contain"
                          />
                        </div>
                        <span
                          className={`text-[11px] font-medium ${
                            previewSurface === 'light' ? 'text-slate-700' : 'text-slate-300'
                          }`}
                        >
                          SokoPoS
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                        <UploadCloud className="w-3.5 h-3.5" />
                        <span>Click or drop icon to upload from computer</span>
                      </span>
                    </div>
                  </div>
                </>
              )}

              {subTab === 'login-bg' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 gap-2">
                    <span className="font-medium">Landing Hero Media Field Preview</span>
                    <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-300 tabular-nums">
                      {activeMetrics?.valid
                        ? `${activeMetrics.width} × ${activeMetrics.height} px · ${assetFormat}`
                        : 'Transparent PNG / Image / Video'}
                    </span>
                  </div>

                  {/* Clickable & Drag-Drop Hero Gradient Mesh Viewport */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Upload Hero Showcase image or video from computer"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsPreviewDragging(false);
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        handleProcessFile(e.dataTransfer.files[0]);
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsPreviewDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsPreviewDragging(false);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`group relative rounded-2xl border border-emerald-200/75 bg-gradient-to-br from-emerald-100/90 via-sky-100/80 to-amber-100/85 p-5 min-h-[240px] flex items-center justify-center overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                      isPreviewDragging ? 'ring-2 ring-inset ring-blue-500' : ''
                    }`}
                  >
                    <HeroMediaField
                      mediaUrl={loginBgGraphic}
                      mediaName={loginBgGraphicName}
                      mediaFormat={activeMetrics?.format}
                      maxHeightClass="max-h-[240px]"
                      showVideoControls={true}
                      onMediaError={() => setPreviewLoadError(true)}
                    />
                    {(isPreviewDragging ||
                      detectBrandingMediaKind(loginBgGraphic, loginBgGraphicName, activeMetrics?.format) !==
                        'youtube') && (
                      <div
                        className={`absolute inset-0 flex flex-col items-center justify-center p-4 text-center transition-opacity pointer-events-none ${
                          isPreviewDragging
                            ? 'bg-slate-950/70 opacity-100'
                            : 'bg-slate-950/50 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                        }`}
                      >
                        <UploadCloud className="w-6 h-6 text-white mb-1.5" />
                        <span className="text-xs font-semibold text-white">
                          Click or drop transparent PNG, image, or video
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-blue-200 mt-0.5">
                          PNG, SVG, WebP, JPG · MP4, WebM, MOV
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Asset Validation & Readiness Checklist */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Validation &amp; Readiness
                </div>
                <div className="space-y-1.5">
                  {readinessChecks.map((chk) => (
                    <div
                      key={chk.label}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                        {chk.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        )}
                        <span className="font-medium">{chk.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 text-right truncate">
                        {chk.detail}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
