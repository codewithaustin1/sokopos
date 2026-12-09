import {
  BusinessHardwareSettings,
  ReceiptLogoPosition,
  ReceiptLogoSize,
  ReceiptTextAlignment,
} from '../types';

export interface ResolvedReceiptCustomization {
  headerNote: string;
  footerNote: string;
  headerAlignment: ReceiptTextAlignment;
  footerAlignment: ReceiptTextAlignment;
  logoPosition: ReceiptLogoPosition;
  logoSize: ReceiptLogoSize;
  showBranchAddress: boolean;
  showTaxPin: boolean;
  showBarcode: boolean;
}

export const DEFAULT_RECEIPT_CUSTOMIZATION: ResolvedReceiptCustomization = {
  headerNote: '',
  footerNote: '',
  headerAlignment: 'center',
  footerAlignment: 'center',
  logoPosition: 'top_center',
  logoSize: 'standard',
  showBranchAddress: true,
  showTaxPin: true,
  showBarcode: true,
};

const VALID_LOGO_POSITIONS = new Set<ReceiptLogoPosition>([
  'top_center',
  'top_left',
  'top_right',
  'below_header',
  'bottom_center',
  'hidden',
]);

const VALID_LOGO_SIZES = new Set<ReceiptLogoSize>(['compact', 'standard', 'large']);
const VALID_ALIGNMENTS = new Set<ReceiptTextAlignment>(['left', 'center', 'right']);

export function resolveReceiptCustomization(
  hardwareSettings?: BusinessHardwareSettings | null
): ResolvedReceiptCustomization {
  const rawPos = hardwareSettings?.receiptLogoPosition;
  const rawSize = hardwareSettings?.receiptLogoSize;
  const rawHeaderAlign = hardwareSettings?.receiptHeaderAlignment;
  const rawFooterAlign = hardwareSettings?.receiptFooterAlignment;

  return {
    headerNote: (hardwareSettings?.printerHeaderNote || '').trim(),
    footerNote: (hardwareSettings?.printerFooterNote || '').trim(),
    headerAlignment:
      rawHeaderAlign && VALID_ALIGNMENTS.has(rawHeaderAlign)
        ? rawHeaderAlign
        : DEFAULT_RECEIPT_CUSTOMIZATION.headerAlignment,
    footerAlignment:
      rawFooterAlign && VALID_ALIGNMENTS.has(rawFooterAlign)
        ? rawFooterAlign
        : DEFAULT_RECEIPT_CUSTOMIZATION.footerAlignment,
    logoPosition:
      rawPos && VALID_LOGO_POSITIONS.has(rawPos)
        ? rawPos
        : DEFAULT_RECEIPT_CUSTOMIZATION.logoPosition,
    logoSize:
      rawSize && VALID_LOGO_SIZES.has(rawSize)
        ? rawSize
        : DEFAULT_RECEIPT_CUSTOMIZATION.logoSize,
    showBranchAddress: hardwareSettings?.showReceiptBranchAddress !== false,
    showTaxPin: hardwareSettings?.showReceiptTaxPin !== false,
    showBarcode: hardwareSettings?.showReceiptBarcode !== false,
  };
}

export function getReceiptTextAlignmentClass(
  align: ReceiptTextAlignment
): 'text-left' | 'text-center' | 'text-right' {
  if (align === 'left') return 'text-left';
  if (align === 'right') return 'text-right';
  return 'text-center';
}

export function getReceiptFlexJustifyClass(
  align: ReceiptTextAlignment
): 'justify-start' | 'justify-center' | 'justify-end' {
  if (align === 'left') return 'justify-start';
  if (align === 'right') return 'justify-end';
  return 'justify-center';
}

export function getReceiptLogoSizeClass(
  size: ReceiptLogoSize,
  compactPaper = false
): string {
  if (compactPaper) {
    switch (size) {
      case 'compact':
        return 'h-5 max-w-[84px]';
      case 'large':
        return 'h-10 max-w-[152px]';
      case 'standard':
      default:
        return 'h-7 max-w-[116px]';
    }
  }
  switch (size) {
    case 'compact':
      return 'h-6 max-w-[110px]';
    case 'large':
      return 'h-12 max-w-[200px]';
    case 'standard':
    default:
      return 'h-9 max-w-[156px]';
  }
}

export function getReceiptLogoMmDimensions(size: ReceiptLogoSize): {
  maxWidthMm: number;
  maxHeightMm: number;
} {
  switch (size) {
    case 'compact':
      return { maxWidthMm: 24, maxHeightMm: 6.5 };
    case 'large':
      return { maxWidthMm: 46, maxHeightMm: 12.5 };
    case 'standard':
    default:
      return { maxWidthMm: 34, maxHeightMm: 9 };
  }
}

export function extractLogoDataUrlFromElement(
  imgEl?: HTMLImageElement | null
): { dataUrl: string; width: number; height: number } | null {
  if (!imgEl || !imgEl.complete || imgEl.naturalWidth <= 0 || imgEl.naturalHeight <= 0) {
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = imgEl.naturalWidth;
    canvas.height = imgEl.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(imgEl, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
    return {
      dataUrl,
      width: imgEl.naturalWidth,
      height: imgEl.naturalHeight,
    };
  } catch {
    return null;
  }
}

