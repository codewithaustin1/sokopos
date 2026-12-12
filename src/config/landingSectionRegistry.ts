import type { BrandingSlotId, SectionMediaSlotId } from '../types';

export interface LandingSectionSlotDefinition {
  slotId: SectionMediaSlotId;
  title: string;
  group: 'Lifecycle Showcase' | 'Dual-Path Decision Cards' | 'Custom Sections';
  description: string;
  recommendedHint: string;
  defaultAlt: string;
}

export const SECTION_SLOT_ID_REGEX = /^section_[a-z0-9_]{2,48}$/;

export const BUILTIN_LANDING_SECTION_SLOTS: readonly LandingSectionSlotDefinition[] = [
  {
    slotId: 'section_lifecycle_offline',
    title: 'Lifecycle 1 · Sell without stopping',
    group: 'Lifecycle Showcase',
    description:
      'Shown alongside the offline-first steps. Replaces the interactive Offline Outbox simulator when media is set.',
    recommendedHint: 'Transparent PNG/SVG cutout, 16:10 graphic, or looping MP4/WebM',
    defaultAlt: 'SokoPoS offline queue continuity showcase',
  },
  {
    slotId: 'section_lifecycle_mpesa',
    title: 'Lifecycle 2 · Match every shilling',
    group: 'Lifecycle Showcase',
    description:
      'Shown alongside the M-Pesa STK & Till steps. Replaces the interactive M-Pesa matcher simulator when media is set.',
    recommendedHint: 'Transparent PNG/SVG cutout, 16:10 graphic, or looping MP4/WebM',
    defaultAlt: 'SokoPoS M-Pesa STK and Till reconciliation showcase',
  },
  {
    slotId: 'section_lifecycle_etims',
    title: 'Lifecycle 3 · Stay KRA eTIMS ready',
    group: 'Lifecycle Showcase',
    description:
      'Shown alongside the Digitax fiscalization steps. Replaces the interactive eTIMS receipt simulator when media is set.',
    recommendedHint: 'Transparent PNG/SVG cutout, 16:10 graphic, or looping MP4/WebM',
    defaultAlt: 'SokoPoS KRA eTIMS fiscal receipt showcase',
  },
  {
    slotId: 'section_decision_counter',
    title: 'Decision Card · Already running a counter?',
    group: 'Dual-Path Decision Cards',
    description:
      'Expands an adaptive media box next to (or above on mobile) the single-counter card copy when active.',
    recommendedHint: 'Transparent PNG/SVG cutout, counter photo, or looping MP4/WebM clip',
    defaultAlt: 'SokoPoS single retail counter visual',
  },
  {
    slotId: 'section_decision_multibranch',
    title: 'Decision Card · Deciding for a multi-branch team?',
    group: 'Dual-Path Decision Cards',
    description:
      'Expands an adaptive media box next to (or above on mobile) the multi-branch team card copy when active.',
    recommendedHint: 'Transparent PNG/SVG cutout, multi-branch photo, or looping MP4/WebM clip',
    defaultAlt: 'SokoPoS multi-branch team showcase visual',
  },
] as const;

export const BUILTIN_SECTION_SLOT_IDS: readonly SectionMediaSlotId[] =
  BUILTIN_LANDING_SECTION_SLOTS.map((s) => s.slotId);

export function isValidSectionSlotId(value: unknown): value is SectionMediaSlotId {
  return typeof value === 'string' && SECTION_SLOT_ID_REGEX.test(value.trim());
}

export function normalizeCustomSectionSlug(raw: string): SectionMediaSlotId | null {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^section_+/i, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);

  if (cleaned.length < 2) return null;
  const candidate = `section_${cleaned}`;
  return SECTION_SLOT_ID_REGEX.test(candidate) ? (candidate as SectionMediaSlotId) : null;
}

export function getBuiltinSectionDefinition(
  slotId: string
): LandingSectionSlotDefinition | undefined {
  return BUILTIN_LANDING_SECTION_SLOTS.find((item) => item.slotId === slotId);
}

export function getBrandingSlotDocId(slotId: BrandingSlotId): string {
  const staticMap: Record<string, string> = {
    logo: 'branding_logo',
    favicon: 'branding_favicon',
    hero: 'branding_hero',
    industry_retail: 'branding_industry_retail',
    industry_bars: 'branding_industry_bars',
    industry_supermarkets: 'branding_industry_supermarkets',
    industry_pharmacies: 'branding_industry_pharmacies',
  };
  if (staticMap[slotId]) return staticMap[slotId];
  return `branding_${slotId}`;
}
