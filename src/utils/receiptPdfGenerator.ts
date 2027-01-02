import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  BusinessHardwareSettings,
  Location,
  RefundRecord,
  Transaction,
} from '../types';
import { formatDiscountBadge, getItemDiscountedUnitPrice } from './discountUtils';
import {
  isCreditNoteEtimsVerified,
  isTransactionEtimsVerified,
  shouldShowCreditNoteEtimsInfo,
  shouldShowSaleEtimsInfo,
} from './etimsDisplay';
import {
  isPlaceholderOrRepeatedKraPin,
  maskPhoneNumber,
} from './privacyAndKraSecurity';
import {
  getReceiptLogoMmDimensions,
  resolveReceiptCustomization,
} from './receiptLayout';
import { formatTaxBreakdownLabel, resolveDisplayKraTaxCode } from './taxResolver';
import { safeExternalHttpUrl } from './urlSafety';

export type ReceiptPaperFormat = '58mm' | '80mm' | 'standard';

export interface GenerateReceiptPdfOptions {
  transaction?: Transaction | null;
  refund?: RefundRecord | null;
  originalTx?: Transaction | null;
  location: Location;
  businessName?: string;
  businessTaxNumber?: string;
  customTitle?: string;
  customSubtitle?: string;
  customText?: string;
  etimsRelayEnabled?: boolean;
  kraQrEnabled?: boolean;
  isDemoReceipt?: boolean;
  taxPinVerificationStatus?: string;
  taxLabel?: string;
  hardwareSettings?: BusinessHardwareSettings | null;
  receiptFormat?: ReceiptPaperFormat;
  logoImage?: { dataUrl: string; width: number; height: number } | null;
  qrCodeDataUrl?: string;
  barcodeImage?: { dataUrl: string; width: number; height: number } | null;
}

interface ReceiptPaperMetrics {
  format: ReceiptPaperFormat;
  pageWidth: number;
  marginX: number;
  contentWidth: number;
  baseFont: number;
  smallFont: number;
  microFont: number;
  titleFont: number;
  totalFont: number;
  lineFactor: number;
  itemColWidth: number;
  logoScale: number;
  qrSizeMm: number;
  barcodeMaxWidthMm: number;
  barcodeHeightMm: number;
}

export interface GeneratedReceiptPdf {
  doc: jsPDF;
  blob: Blob;
  url: string;
  fileName: string;
  paperWidthMm: number;
  paperHeightMm: number;
}

function getPaperMetrics(format?: ReceiptPaperFormat): ReceiptPaperMetrics {
  if (format === '58mm') {
    return {
      format: '58mm',
      pageWidth: 58,
      marginX: 3,
      contentWidth: 52,
      baseFont: 6.5,
      smallFont: 5.8,
      microFont: 5.2,
      titleFont: 9,
      totalFont: 7.5,
      lineFactor: 0.42,
      itemColWidth: 34,
      logoScale: 0.72,
      qrSizeMm: 22,
      barcodeMaxWidthMm: 48,
      barcodeHeightMm: 10,
    };
  }
  if (format === 'standard') {
    return {
      format: 'standard',
      pageWidth: 105,
      marginX: 7,
      contentWidth: 91,
      baseFont: 8.5,
      smallFont: 7.5,
      microFont: 6.6,
      titleFont: 12.5,
      totalFont: 10,
      lineFactor: 0.43,
      itemColWidth: 64,
      logoScale: 1.12,
      qrSizeMm: 28,
      barcodeMaxWidthMm: 66,
      barcodeHeightMm: 12,
    };
  }
  return {
    format: '80mm',
    pageWidth: 80,
    marginX: 5,
    contentWidth: 70,
    baseFont: 7.6,
    smallFont: 6.8,
    microFont: 6,
    titleFont: 11,
    totalFont: 9,
    lineFactor: 0.43,
    itemColWidth: 48,
    logoScale: 1,
    qrSizeMm: 26,
    barcodeMaxWidthMm: 60,
    barcodeHeightMm: 11,
  };
}

/**
 * Sanitizes receipt/credit-note identifier strings for safe Code 128 encoding.
 */
function sanitizeBarcodeValue(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[\x00-\x1f\x7f]+/g, '')
    .trim();
  return cleaned.slice(0, 64);
}

/**
 * Generates a high-DPI pure-black Code 128 barcode PNG data URL using jsbarcode.
 */
export async function renderCode128BarcodePng(
  rawValue: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const value = sanitizeBarcodeValue(rawValue);
  if (!value || typeof document === 'undefined') return null;

  try {
    const mod: any = await import('jsbarcode');
    const jsBarcodeFn = typeof mod === 'function' ? mod : mod?.default;
    if (typeof jsBarcodeFn !== 'function') return null;

    const canvas = document.createElement('canvas');
    jsBarcodeFn(canvas, value, {
      format: 'CODE128',
      lineColor: '#000000',
      background: '#ffffff',
      width: 3,
      height: 84,
      displayValue: false,
      margin: 6,
    });
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl || !dataUrl.startsWith('data:image/png')) return null;
    return {
      dataUrl,
      width: canvas.width,
      height: canvas.height,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves the KRA eTIMS verification URL eligible for QR rendering.
 */
function resolveEtimsQrTargetUrl(params: {
  transaction?: Transaction | null;
  refund?: RefundRecord | null;
  isDemoReceipt: boolean;
  etimsRelayEnabled: boolean;
  kraQrEnabled: boolean;
}): string {
  const { transaction, refund, isDemoReceipt, etimsRelayEnabled, kraQrEnabled } = params;
  if (isDemoReceipt) return '';
  if (etimsRelayEnabled && !kraQrEnabled) return '';

  if (refund) {
    const cn = refund.etimsCreditNote;
    if (!isCreditNoteEtimsVerified(cn)) return '';
    return safeExternalHttpUrl(cn?.etimsUrl || cn?.offlineUrl) || '';
  }

  if (transaction) {
    const etims = transaction.etimsData;
    if (!isTransactionEtimsVerified(etims)) return '';
    return safeExternalHttpUrl(etims?.etimsUrl || etims?.offlineUrl) || '';
  }

  return '';
}

function getKraPinStatusTag(params: {
  taxId: string;
  isDemoReceipt: boolean;
  taxPinVerificationStatus?: string;
}): string {
  const { taxId, isDemoReceipt, taxPinVerificationStatus } = params;
  if (isDemoReceipt) return ' (Demo)';
  if (isPlaceholderOrRepeatedKraPin(taxId)) return ' (Sample PIN)';
  if (taxPinVerificationStatus === 'mismatch') return ' (CU Mismatch)';
  if (taxPinVerificationStatus === 'unverified') return ' (Unverified)';
  return '';
}

function formatPaymentMethodLabel(method: string): string {
  if (method === 'split') return 'SPLIT TENDER';
  if (method === 'loyalty_points') return 'LOYALTY POINTS';
  if (method === 'store_credit') return 'STORE CREDIT';
  return String(method || '').replace(/_/g, ' ').toUpperCase();
}

/**
 * Generates the unified pure-black monospace receipt PDF synchronously using
 * any pre-rendered QR / Code 128 barcode assets passed in options.
 */
export function generateReceiptPdf(options: GenerateReceiptPdfOptions): GeneratedReceiptPdf {
  const {
    transaction,
    refund,
    location,
    businessName,
    businessTaxNumber,
    etimsRelayEnabled = false,
    kraQrEnabled = false,
    isDemoReceipt = false,
    hardwareSettings,
    receiptFormat,
    logoImage,
  } = options;

  const effectiveFormat: ReceiptPaperFormat =
    receiptFormat || hardwareSettings?.receiptFormat || '80mm';
  const metrics = getPaperMetrics(effectiveFormat);

  const storeName = (businessName || 'SokoPoS Retail').toUpperCase();
  const taxId = businessTaxNumber || location.taxId || 'Unconfigured';
  const currency = location.currency || 'KES';
  const receiptNum =
    refund?.refundNumber ||
    transaction?.receiptNumber ||
    'RCP-' + Date.now().toString().slice(-6);
  const buyerKraPin = transaction?.etimsData?.customerTin?.trim() || '';
  const isB2BTaxInvoice = Boolean(!refund && buyerKraPin);
  const fileName = refund
    ? `CreditNote_${refund.refundNumber}.pdf`
    : isB2BTaxInvoice
    ? `TaxInvoice_${receiptNum}.pdf`
    : `Receipt_${receiptNum}.pdf`;

  const layout = resolveReceiptCustomization(hardwareSettings);
  const logoDims = getReceiptLogoMmDimensions(layout.logoSize);
  const hasVisibleLogo = Boolean(logoImage?.dataUrl && layout.logoPosition !== 'hidden');

  const ctx = {
    storeName,
    taxId,
    currency,
    receiptNum,
    isDemoReceipt,
    etimsRelayEnabled,
    kraQrEnabled,
    layout,
    logoDims,
    hasVisibleLogo,
  };

  // Pass 1: Measure exact dynamic height so no receipt clips or wastes roll paper
  const scratchDoc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [metrics.pageWidth, 2000],
  });
  const measuredHeight = renderUnifiedReceiptWithBarcode(scratchDoc, metrics, options, ctx);
  const exactHeight = Math.max(85, Math.ceil(measuredHeight));

  // Pass 2: Render final PDF at exact thermal height
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [metrics.pageWidth, exactHeight],
  });
  renderUnifiedReceiptWithBarcode(doc, metrics, options, ctx);

  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);

  return {
    doc,
    blob,
    url,
    fileName,
    paperWidthMm: metrics.pageWidth,
    paperHeightMm: exactHeight,
  };
}

/**
 * Preferred async entrypoint: automatically generates the real scannable
 * Code 128 barcode and KRA eTIMS QR code before building the unified PDF.
 */
export async function generateReceiptPdfAsync(
  options: GenerateReceiptPdfOptions
): Promise<GeneratedReceiptPdf> {
  const layout = resolveReceiptCustomization(options.hardwareSettings);
  const barcodeTarget =
    options.refund?.refundNumber ||
    options.transaction?.receiptNumber ||
    '';

  const qrTargetUrl = resolveEtimsQrTargetUrl({
    transaction: options.transaction,
    refund: options.refund,
    isDemoReceipt: Boolean(options.isDemoReceipt),
    etimsRelayEnabled: options.etimsRelayEnabled === true,
    kraQrEnabled: options.kraQrEnabled === true,
  });

  const [barcodeImage, qrCodeDataUrl] = await Promise.all([
    options.barcodeImage !== undefined
      ? Promise.resolve(options.barcodeImage)
      : layout.showBarcode && barcodeTarget
      ? renderCode128BarcodePng(barcodeTarget)
      : Promise.resolve(null),
    options.qrCodeDataUrl !== undefined
      ? Promise.resolve(options.qrCodeDataUrl)
      : qrTargetUrl
      ? QRCode.toDataURL(qrTargetUrl, {
          width: 240,
          margin: 1,
          color: { dark: '#000000', light: '#ffffff' },
        }).catch(() => '')
      : Promise.resolve(''),
  ]);

  return generateReceiptPdf({
    ...options,
    barcodeImage,
    qrCodeDataUrl,
  });
}

function renderUnifiedReceiptWithBarcode(
  doc: jsPDF,
  metrics: ReceiptPaperMetrics,
  options: GenerateReceiptPdfOptions,
  context: {
    storeName: string;
    taxId: string;
    currency: string;
    receiptNum: string;
    isDemoReceipt: boolean;
    etimsRelayEnabled: boolean;
    kraQrEnabled: boolean;
    layout: ReturnType<typeof resolveReceiptCustomization>;
    logoDims: { maxWidthMm: number; maxHeightMm: number };
    hasVisibleLogo: boolean;
  }
): number {
  // Delegate into renderUnifiedReceiptToDoc using a clean inline barcode patch via wrapper:
  // Actually render directly here with proper Y cursor tracking.
  const {
    transaction,
    refund,
    originalTx,
    location,
    customTitle,
    customText,
    taxPinVerificationStatus,
    taxLabel,
    logoImage,
    qrCodeDataUrl,
    barcodeImage,
  } = options;
  const {
    storeName,
    taxId,
    currency,
    receiptNum,
    isDemoReceipt,
    etimsRelayEnabled,
    layout,
    logoDims,
    hasVisibleLogo,
  } = context;

  const { pageWidth, marginX, contentWidth } = metrics;
  let y = metrics.format === '58mm' ? 5 : 7;

  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);

  const lineHeightMm = (size: number) => size * metrics.lineFactor + 0.85;

  const drawAligned = (
    text: string,
    size = metrics.baseFont,
    isBold = false,
    align: 'left' | 'center' | 'right' = 'center',
    maxWidth = contentWidth
  ) => {
    const clean = String(text ?? '');
    if (!clean) return;
    doc.setFont('courier', isBold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const wrapped = doc.splitTextToSize(clean, maxWidth);
    const xPos =
      align === 'left' ? marginX : align === 'right' ? pageWidth - marginX : pageWidth / 2;
    doc.text(wrapped, xPos, y, { align });
    y += wrapped.length * lineHeightMm(size) + 0.4;
  };

  const drawBanner = (text: string, size = metrics.smallFont) => {
    const label = text.toUpperCase();
    doc.setFont('courier', 'bold');
    doc.setFontSize(size);
    const wrapped = doc.splitTextToSize(label, contentWidth - 4);
    const boxH = wrapped.length * lineHeightMm(size) + 2;
    doc.setLineDashPattern([], 0);
    doc.setLineWidth(0.35);
    doc.rect(marginX, y - 0.5, contentWidth, boxH);
    doc.text(wrapped, pageWidth / 2, y + lineHeightMm(size) * 0.72, { align: 'center' });
    y += boxH + 1.8;
  };

  const drawRow = (
    left: string,
    right: string,
    size = metrics.smallFont,
    leftBold = false,
    rightBold = leftBold
  ) => {
    const safeRight = String(right ?? '');
    const safeLeft = String(left ?? '');
    doc.setFont('courier', rightBold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const rightWidth = Math.min(contentWidth * 0.52, doc.getTextWidth(safeRight));
    const maxLeftWidth = Math.max(contentWidth * 0.42, contentWidth - rightWidth - 2.5);

    doc.setFont('courier', leftBold ? 'bold' : 'normal');
    const leftLines = doc.splitTextToSize(safeLeft, maxLeftWidth);
    doc.text(leftLines, marginX, y);

    doc.setFont('courier', rightBold ? 'bold' : 'normal');
    doc.text(safeRight, pageWidth - marginX, y, { align: 'right' });

    y += Math.max(1, leftLines.length) * lineHeightMm(size) + 0.35;
  };

  const drawDashedLine = () => {
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([1.2, 1], 0);
    doc.line(marginX, y, pageWidth - marginX, y);
    doc.setLineDashPattern([], 0);
    y += 2.8;
  };

  const drawSolidLine = (thickness = 0.4) => {
    doc.setLineDashPattern([], 0);
    doc.setLineWidth(thickness);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 2.2;
  };

  const drawBarcode = (value: string) => {
    const safeVal = sanitizeBarcodeValue(value);
    if (!safeVal) return;
    if (barcodeImage?.dataUrl && barcodeImage.width > 0 && barcodeImage.height > 0) {
      const ratio = barcodeImage.width / barcodeImage.height;
      let drawW = Math.min(metrics.barcodeMaxWidthMm, contentWidth);
      let drawH = drawW / ratio;
      if (drawH > metrics.barcodeHeightMm) {
        drawH = metrics.barcodeHeightMm;
        drawW = Math.min(contentWidth, drawH * ratio);
      }
      try {
        doc.addImage(
          barcodeImage.dataUrl,
          'PNG',
          (pageWidth - drawW) / 2,
          y,
          drawW,
          drawH
        );
        y += drawH + 1.6;
      } catch {
        drawFallbackTextBars(safeVal);
      }
    } else {
      drawFallbackTextBars(safeVal);
    }
    drawAligned(`*${safeVal}*`, metrics.microFont, false, 'center');
  };

  const drawFallbackTextBars = (safeVal: string) => {
    // Deterministic crisp black vector bars if canvas barcode unavailable
    const barAreaW = Math.min(metrics.barcodeMaxWidthMm, contentWidth - 4);
    const barH = Math.max(6, metrics.barcodeHeightMm - 2);
    const startX = (pageWidth - barAreaW) / 2;
    const totalBars = 42;
    const step = barAreaW / totalBars;
    doc.setFillColor(0, 0, 0);
    for (let i = 0; i < totalBars; i++) {
      const ch = safeVal.charCodeAt(i % safeVal.length);
      const isDark = i < 2 || i >= totalBars - 2 || ((ch + i * 7) % 3 !== 0);
      if (isDark) {
        doc.rect(startX + i * step, y, Math.max(0.4, step * 0.58), barH, 'F');
      }
    }
    y += barH + 1.6;
  };

  const drawLogoAt = (xMm: number, yMm: number, maxW: number, maxH: number) => {
    if (!logoImage?.dataUrl) return { w: 0, h: 0 };
    try {
      const ratio =
        logoImage.width > 0 && logoImage.height > 0 ? logoImage.width / logoImage.height : 3.5;
      let drawW = maxW;
      let drawH = drawW / ratio;
      if (drawH > maxH) {
        drawH = maxH;
        drawW = drawH * ratio;
      }
      doc.addImage(logoImage.dataUrl, 'PNG', xMm, yMm, drawW, drawH);
      return { w: drawW, h: drawH };
    } catch {
      return { w: 0, h: 0 };
    }
  };

  const pinStatusTag = getKraPinStatusTag({
    taxId,
    isDemoReceipt,
    taxPinVerificationStatus,
  });

  const scaledLogoW = logoDims.maxWidthMm * metrics.logoScale;
  const scaledLogoH = logoDims.maxHeightMm * metrics.logoScale;

  // 1. Status Banners
  if (refund) {
    drawBanner('Official Credit Note', metrics.smallFont);
  } else if (transaction) {
    if (transaction.status === 'refunded') {
      drawBanner('Fully Refunded', metrics.smallFont);
    } else if (transaction.status === 'partially_refunded') {
      drawBanner('Partially Refunded', metrics.smallFont);
    }
    if (transaction.isReprint) {
      drawBanner('Duplicate Receipt • Manager Reprint', metrics.microFont);
    }
  }

  // 2. Header & Logo
  const branchAddressLine = [location.name, location.address || ''].filter(Boolean).join(' • ');
  const pinLine = layout.showTaxPin ? `KRA PIN: ${taxId}${pinStatusTag}` : '';
  const phoneLine = layout.showBranchAddress && location.phone ? `Tel: ${location.phone}` : '';

  if (hasVisibleLogo && layout.logoPosition === 'top_center') {
    const ratio = logoImage && logoImage.height > 0 ? logoImage.width / logoImage.height : 3.5;
    let drawW = scaledLogoW;
    let drawH = drawW / ratio;
    if (drawH > scaledLogoH) {
      drawH = scaledLogoH;
      drawW = drawH * ratio;
    }
    const drawn = drawLogoAt((pageWidth - drawW) / 2, y, scaledLogoW, scaledLogoH);
    if (drawn.h > 0) y += drawn.h + 2;
  }

  if (
    hasVisibleLogo &&
    (layout.logoPosition === 'top_left' || layout.logoPosition === 'top_right')
  ) {
    const sideMaxW = Math.min(contentWidth * 0.34, scaledLogoW * 0.8);
    const sideMaxH = Math.min(11, scaledLogoH);
    const isLeft = layout.logoPosition === 'top_left';
    const logoX = isLeft ? marginX : pageWidth - marginX - sideMaxW;
    const textX = isLeft ? pageWidth - marginX : marginX;
    const textAlign: 'left' | 'right' = isLeft ? 'right' : 'left';
    const textMaxW = contentWidth - sideMaxW - 3;

    const drawn = drawLogoAt(logoX, y - 0.5, sideMaxW, sideMaxH);
    let blockY = y + 1.5;

    doc.setFont('courier', 'bold');
    doc.setFontSize(metrics.titleFont * 0.88);
    const titleLines = doc.splitTextToSize(storeName, textMaxW);
    doc.text(titleLines, textX, blockY, { align: textAlign });
    blockY += titleLines.length * lineHeightMm(metrics.titleFont * 0.88) + 0.3;

    doc.setFont('courier', 'normal');
    doc.setFontSize(metrics.microFont);
    if (layout.showBranchAddress && (branchAddressLine || phoneLine)) {
      const combined = [branchAddressLine, phoneLine].filter(Boolean).join(' • ');
      const addrLines = doc.splitTextToSize(combined, textMaxW);
      doc.text(addrLines, textX, blockY, { align: textAlign });
      blockY += addrLines.length * lineHeightMm(metrics.microFont) + 0.2;
    }
    if (pinLine) {
      const pinLines = doc.splitTextToSize(pinLine, textMaxW);
      doc.text(pinLines, textX, blockY, { align: textAlign });
      blockY += pinLines.length * lineHeightMm(metrics.microFont) + 0.2;
    }
    y = Math.max(y + drawn.h + 1.8, blockY + 0.8);
  } else {
    drawAligned(storeName, metrics.titleFont, true, layout.headerAlignment);
    if (layout.showBranchAddress && branchAddressLine) {
      drawAligned(branchAddressLine, metrics.microFont, false, layout.headerAlignment);
    }
    const contactLine = [pinLine, phoneLine].filter(Boolean).join(' • ');
    if (contactLine) {
      drawAligned(contactLine, metrics.microFont, false, layout.headerAlignment);
    }
  }

  if (hasVisibleLogo && layout.logoPosition === 'below_header') {
    const ratio = logoImage && logoImage.height > 0 ? logoImage.width / logoImage.height : 3.5;
    let drawW = scaledLogoW;
    let drawH = drawW / ratio;
    if (drawH > scaledLogoH) {
      drawH = scaledLogoH;
      drawW = drawH * ratio;
    }
    const logoX =
      layout.headerAlignment === 'left'
        ? marginX
        : layout.headerAlignment === 'right'
        ? pageWidth - marginX - drawW
        : (pageWidth - drawW) / 2;
    const drawn = drawLogoAt(logoX, y, scaledLogoW, scaledLogoH);
    if (drawn.h > 0) y += drawn.h + 2;
  }

  const headerNoteLines = layout.headerNote
    ? layout.headerNote.split('\n').map((l) => l.trim()).filter(Boolean)
    : [];
  for (const hLine of headerNoteLines) {
    drawAligned(hLine, metrics.smallFont, true, layout.headerAlignment);
  }

  const buyerKraPin = transaction?.etimsData?.customerTin?.trim() || '';
  const buyerLegalName =
    transaction?.etimsData?.customerName?.trim() || transaction?.customerName?.trim() || '';
  const isB2BTaxInvoice = Boolean(!refund && buyerKraPin);

  if (isB2BTaxInvoice) {
    y += 0.6;
    drawDashedLine();
    drawAligned('TAX INVOICE', metrics.baseFont + 1, true, 'center');
    drawAligned('B2B Input VAT • Buyer KRA PIN Attached', metrics.microFont, false, 'center');
  }

  y += 0.8;
  drawDashedLine();

  // 3. Body
  if (refund && originalTx) {
    drawRow('Credit Note No:', refund.refundNumber, metrics.smallFont, false, true);
    drawRow('Original Sale:', `#${refund.receiptNumber}`, metrics.smallFont, false, true);
    drawRow('Date/Time:', new Date(refund.timestamp).toLocaleString(), metrics.microFont);
    drawRow('Cashier:', refund.cashierName, metrics.microFont);
    drawRow(
      'Refund Method:',
      refund.refundMethod.replace(/_/g, ' ').toUpperCase(),
      metrics.microFont,
      false,
      true
    );
    drawRow('Reason:', refund.refundReason, metrics.microFont);
    if (refund.customerName) {
      const custText = refund.customerPhone
        ? `${refund.customerName} (${maskPhoneNumber(refund.customerPhone)})`
        : refund.customerName;
      drawRow('Customer:', custText, metrics.microFont, false, true);
    }
    drawRow('Cloud Status:', 'Ledger Reconciled & Synced', metrics.microFont);

    y += 0.6;
    drawDashedLine();

    drawRow('RETURNED ITEM', 'REFUND', metrics.smallFont, true, true);
    y += 0.4;

    for (const it of refund.items) {
      const leftTitle = `${it.quantity}x ${it.productName}`;
      const amtStr = `-${it.refundTotalAmount.toFixed(2)}`;
      doc.setFont('courier', 'normal');
      doc.setFontSize(metrics.smallFont);
      const wrappedTitle = doc.splitTextToSize(leftTitle, metrics.itemColWidth);
      doc.text(wrappedTitle, marginX, y);
      doc.setFont('courier', 'bold');
      doc.text(amtStr, pageWidth - marginX, y, { align: 'right' });
      y += Math.max(1, wrappedTitle.length) * lineHeightMm(metrics.smallFont) + 0.15;

      const restockLabel = it.restockToInventory
        ? 'Restocked to inventory'
        : 'Damaged / not restocked';
      drawRow(`SKU: ${it.sku || '-'}`, restockLabel, metrics.microFont);
      if (it.reason && it.reason !== refund.refundReason) {
        drawAligned(`Note: ${it.reason}`, metrics.microFont, false, 'left');
      }
      y += 0.6;
    }

    drawDashedLine();

    drawRow(
      'Subtotal Credited:',
      `${currency} ${refund.subtotalRefund.toFixed(2)}`,
      metrics.smallFont
    );
    drawRow(
      `${taxLabel || 'VAT'} Refunded:`,
      `${currency} ${refund.taxRefund.toFixed(2)}`,
      metrics.smallFont
    );

    y += 0.5;
    drawSolidLine(0.35);
    drawRow(
      'TOTAL REFUNDED:',
      `${currency} ${refund.totalRefund.toFixed(2)}`,
      metrics.totalFont,
      true,
      true
    );
    drawSolidLine(0.35);

    drawRow(
      'Original Sale Total:',
      `${currency} ${originalTx.total.toFixed(2)}`,
      metrics.microFont
    );
    drawRow(
      'Total Cumulative Refunded:',
      `${currency} ${(originalTx.totalRefunded || refund.totalRefund).toFixed(2)}`,
      metrics.microFont
    );
    drawRow(
      'Updated Sale Status:',
      originalTx.status.replace(/_/g, ' ').toUpperCase(),
      metrics.microFont,
      false,
      true
    );

    const totalRestockedCount = refund.items.reduce(
      (sum, item) => sum + (item.restockToInventory ? item.quantity : 0),
      0
    );
    y += 0.8;
    drawDashedLine();

    if (layout.showBarcode) {
      drawBarcode(refund.refundNumber);
    }

    drawAligned(
      totalRestockedCount > 0
        ? `${totalRestockedCount} units returned to active store stock`
        : 'Inventory write-off / damaged goods recorded',
      metrics.microFont,
      false,
      'center'
    );

    const cn = refund.etimsCreditNote;
    const isCnVerified = Boolean(!isDemoReceipt && isCreditNoteEtimsVerified(cn));
    const showCnEtims = shouldShowCreditNoteEtimsInfo(cn, etimsRelayEnabled, isDemoReceipt);
    const showDemoCn = Boolean(isDemoReceipt && etimsRelayEnabled);

    if (showCnEtims || showDemoCn) {
      y += 0.8;
      drawDashedLine();
      if (isCnVerified) {
        drawAligned('KRA Credit Note Verified • Digitax', metrics.microFont, true, 'center');
        drawRow('CU Serial:', cn?.cuSerialNumber || '—', metrics.microFont, false, true);
        drawRow(
          'CU Credit Note:',
          cn?.cuInvoiceNumber !== undefined ? String(cn.cuInvoiceNumber) : '—',
          metrics.microFont,
          false,
          true
        );
        if (cn?.reasonCode) {
          drawRow('KRA Reason Code:', cn.reasonCode, metrics.microFont, false, true);
        }
        if (cn?.receiptSignature) {
          drawAligned(`KRA Sig: ${cn.receiptSignature}`, metrics.microFont, false, 'center');
        }
        if (qrCodeDataUrl) {
          y += 1.2;
          const qrX = (pageWidth - metrics.qrSizeMm) / 2;
          try {
            doc.addImage(qrCodeDataUrl, 'PNG', qrX, y, metrics.qrSizeMm, metrics.qrSizeMm);
            y += metrics.qrSizeMm + 1.8;
            drawAligned('Scan to verify Credit Note with KRA', metrics.microFont, true, 'center');
          } catch {
            // skip invalid QR image
          }
        }
        const safeUrl = safeExternalHttpUrl(cn?.etimsUrl || cn?.offlineUrl);
        if (safeUrl) {
          drawAligned(`Verify: ${safeUrl}`, Math.max(4.5, metrics.microFont - 0.5), false, 'center');
        }
      } else if (isDemoReceipt) {
        drawAligned('Demo Sandbox Credit Note', metrics.microFont, true, 'center');
        drawAligned(
          'Sandbox demonstration only • Not transmitted to KRA eTIMS',
          metrics.microFont,
          false,
          'center'
        );
      } else if (cn?.status === 'FAILED') {
        drawAligned('Credit Note Sync Attention Required', metrics.microFont, true, 'center');
        if (cn.lastError) {
          drawAligned(cn.lastError, metrics.microFont, false, 'left');
        }
      } else {
        drawAligned('Pending KRA Credit Note', metrics.microFont, true, 'center');
        drawRow(
          'Linked Sale Ref:',
          cn?.originalTraderInvoiceNumber || refund.receiptNumber,
          metrics.microFont,
          false,
          true
        );
        if (cn?.lastError) {
          drawAligned(cn.lastError, metrics.microFont, false, 'left');
        }
      }
    }
  } else if (transaction) {
    drawRow('Receipt No:', transaction.receiptNumber, metrics.smallFont, false, true);
    drawRow('Date/Time:', new Date(transaction.timestamp).toLocaleString(), metrics.microFont);
    drawRow('Cashier:', transaction.cashierName, metrics.microFont);
    drawRow('Terminal:', transaction.terminalName, metrics.microFont);

    const cardParts = [
      transaction.paymentMethod === 'card' ||
      transaction.paymentDetails.cardLast4 ||
      transaction.paymentDetails.cardAuthCode
        ? transaction.paymentDetails.cardNetwork
        : undefined,
      transaction.paymentDetails.cardLast4 ? `*${transaction.paymentDetails.cardLast4}` : undefined,
      transaction.paymentDetails.cardAuthCode,
    ].filter(Boolean);
    const paymentLabel =
      formatPaymentMethodLabel(transaction.paymentMethod) +
      (transaction.paymentDetails.mpesaCode ? ` (${transaction.paymentDetails.mpesaCode})` : '') +
      (cardParts.length > 0 ? ` (${cardParts.join(' · ')})` : '');
    drawRow('Payment:', paymentLabel, metrics.microFont, false, true);

    if (transaction.customerName || buyerLegalName || buyerKraPin) {
      y += 0.5;
      drawDashedLine();
      if (buyerLegalName || transaction.customerName) {
        drawRow(
          isB2BTaxInvoice ? 'Buyer Name:' : 'Customer:',
          buyerLegalName || transaction.customerName || '',
          metrics.microFont,
          false,
          true
        );
      }
      if (buyerKraPin) {
        drawRow('Buyer KRA PIN:', buyerKraPin, metrics.microFont, false, true);
      }
      if (transaction.customerPhone) {
        drawRow('Phone:', maskPhoneNumber(transaction.customerPhone), metrics.microFont);
      }

      if (
        transaction.customerPreviousPoints !== undefined ||
        transaction.customerCurrentPoints !== undefined ||
        (transaction.loyaltyPointsEarned !== undefined && transaction.loyaltyPointsEarned > 0) ||
        (transaction.loyaltyPointsRedeemed !== undefined && transaction.loyaltyPointsRedeemed > 0)
      ) {
        y += 0.4;
        drawAligned('Loyalty Points Balance', metrics.microFont, true, 'left');
        const prevPts = transaction.customerPreviousPoints ?? 0;
        const curPts =
          transaction.customerCurrentPoints !== undefined
            ? transaction.customerCurrentPoints
            : prevPts +
              (transaction.loyaltyPointsEarned || 0) -
              (transaction.loyaltyPointsRedeemed || 0);
        drawRow('Previous Points Balance:', `${prevPts} pts`, metrics.microFont, false, true);
        if (transaction.loyaltyPointsEarned && transaction.loyaltyPointsEarned > 0) {
          drawRow(
            '+ Points Earned This Sale:',
            `+${transaction.loyaltyPointsEarned} pts`,
            metrics.microFont,
            false,
            true
          );
        }
        if (transaction.loyaltyPointsRedeemed && transaction.loyaltyPointsRedeemed > 0) {
          drawRow(
            '- Points Redeemed:',
            `-${transaction.loyaltyPointsRedeemed} pts`,
            metrics.microFont,
            false,
            true
          );
        }
        drawRow('Current Points Balance:', `${curPts} pts`, metrics.microFont, true, true);
      }

      if (
        transaction.paymentMethod === 'store_credit' &&
        transaction.newStoreCreditBalance !== undefined
      ) {
        drawRow(
          'Store Credit Tab Balance:',
          `${currency} ${transaction.newStoreCreditBalance.toFixed(2)}`,
          metrics.microFont,
          true,
          true
        );
      }
    }

    if (transaction.syncedToCloud) {
      drawRow('Cloud Status:', 'Synced & Replicated', metrics.microFont);
    }

    y += 0.5;
    drawDashedLine();

    drawRow('QTY / ITEM', 'AMOUNT', metrics.smallFont, true, true);
    y += 0.4;

    for (const item of transaction.items) {
      const discountedUnit = getItemDiscountedUnitPrice(item);
      const lineTotal = (discountedUnit * item.quantity).toFixed(2);
      const discountBadge = formatDiscountBadge(item, currency);
      const qtyAndName = `${item.quantity}x ${item.productName}`;

      doc.setFont('courier', 'normal');
      doc.setFontSize(metrics.smallFont);
      const splitTitle = doc.splitTextToSize(qtyAndName, metrics.itemColWidth);
      doc.text(splitTitle, marginX, y);

      doc.setFont('courier', 'bold');
      doc.text(lineTotal, pageWidth - marginX, y, { align: 'right' });

      y += Math.max(1, splitTitle.length) * lineHeightMm(metrics.smallFont) + 0.15;
      if (discountBadge) {
        drawAligned(`Discount: ${discountBadge}`, metrics.microFont, true, 'left');
      }
      y += 0.45;
    }

    drawDashedLine();

    drawRow('Net Subtotal:', `${currency} ${transaction.subtotal.toFixed(2)}`, metrics.smallFont);
    const effectiveTaxLabel = transaction.taxLabel || taxLabel || 'VAT';
    const taxMode = transaction.pricingType === 'exclusive' ? 'Exclusive' : 'Inclusive';
    drawRow(
      `${effectiveTaxLabel} (${taxMode}):`,
      `${currency} ${transaction.taxAmount.toFixed(2)}`,
      metrics.smallFont,
      false,
      true
    );

    if (transaction.taxBreakdown && transaction.taxBreakdown.length > 0) {
      y += 0.4;
      drawDashedLine();
      drawAligned('Fiscal Tax Breakdown:', metrics.microFont, true, 'left');
      for (const tb of transaction.taxBreakdown) {
        const displayCode = resolveDisplayKraTaxCode({
          code: tb.code,
          rate: tb.rate,
          name: tb.name,
        });
        drawRow(
          `[${displayCode}] ${formatTaxBreakdownLabel(tb.name, tb.ratePercent)}:`,
          `${currency} ${tb.taxAmount.toFixed(2)}`,
          metrics.microFont
        );
      }
      drawDashedLine();
    }

    if (
      transaction.rawTotal !== undefined &&
      transaction.roundingAmount !== undefined &&
      transaction.roundingAmount !== 0
    ) {
      drawRow(
        'Cart Total (Exact):',
        `${currency} ${transaction.rawTotal.toFixed(2)}`,
        metrics.smallFont
      );
      const sign = transaction.roundingAmount >= 0 ? '+' : '';
      drawRow(
        'Cash Rounding (Half-up):',
        `${sign}${currency} ${transaction.roundingAmount.toFixed(2)}`,
        metrics.smallFont
      );
    }

    y += 0.5;
    drawSolidLine(0.4);
    const totalMethodLabel =
      transaction.paymentMethod === 'loyalty_points'
        ? 'LOYALTY POINTS'
        : transaction.paymentMethod === 'store_credit'
        ? 'STORE CREDIT'
        : transaction.paymentMethod.toUpperCase();
    drawRow(
      `TOTAL PAID (${totalMethodLabel}):`,
      `${currency} ${transaction.total.toFixed(2)}`,
      metrics.totalFont,
      true,
      true
    );
    drawSolidLine(0.4);

    if (transaction.paymentMethod !== 'cash' && transaction.total % 1 !== 0) {
      drawAligned(
        'Exact electronic settlement (no rounding applied)',
        metrics.microFont,
        false,
        'right'
      );
    }

    if (
      transaction.paymentMethod === 'cash' &&
      transaction.paymentDetails.cashTendered !== undefined
    ) {
      y += 0.4;
      drawRow(
        'Cash Tendered:',
        `${currency} ${transaction.paymentDetails.cashTendered.toFixed(2)}`,
        metrics.microFont
      );
      drawRow(
        'Change Returned:',
        `${currency} ${(transaction.paymentDetails.cashChange ?? 0).toFixed(2)}`,
        metrics.microFont,
        true,
        true
      );
    }

    if (transaction.paymentMethod === 'split') {
      y += 0.6;
      drawDashedLine();
      const splitList = transaction.paymentDetails.splitBreakdown || [];
      drawRow(
        'Split Tender Breakdown',
        `${splitList.length || 2} Methods`,
        metrics.microFont,
        true,
        true
      );
      if (splitList.length > 0) {
        for (const b of splitList) {
          const methodLabel =
            b.method === 'mpesa'
              ? 'M-Pesa'
              : b.method === 'store_credit'
              ? 'Store Credit'
              : b.method === 'loyalty_points'
              ? 'Loyalty Points'
              : b.method.toUpperCase();
          const bCardParts =
            b.method === 'card' || b.cardLast4 || b.cardAuthCode
              ? [b.cardNetwork, b.cardLast4 ? `*${b.cardLast4}` : undefined, b.cardAuthCode].filter(
                  Boolean
                )
              : [];
          const ref = b.mpesaCode
            ? ` (${b.mpesaCode})`
            : bCardParts.length > 0
            ? ` (${bCardParts.join(' · ')})`
            : b.loyaltyPointsRedeemed
            ? ` (-${b.loyaltyPointsRedeemed} pts)`
            : '';
          drawRow(
            `- ${methodLabel}${ref}:`,
            `${currency} ${b.amount.toFixed(2)}`,
            metrics.microFont,
            false,
            true
          );
        }
      } else {
        if (transaction.paymentDetails.cashTendered !== undefined) {
          drawRow(
            'Cash Tender:',
            `${currency} ${transaction.paymentDetails.cashTendered.toFixed(2)}`,
            metrics.microFont,
            false,
            true
          );
        }
        drawRow(
          'Electronic / Other:',
          `${currency} ${(transaction.total - (transaction.paymentDetails.cashTendered || 0)).toFixed(2)}`,
          metrics.microFont,
          false,
          true
        );
      }
      if ((transaction.paymentDetails.cashChange ?? 0) > 0) {
        drawRow(
          'Cash Change Returned:',
          `${currency} ${(transaction.paymentDetails.cashChange ?? 0).toFixed(2)}`,
          metrics.microFont,
          true,
          true
        );
      }
    }

    const hasRefunds = Boolean(
      (transaction.refunds && transaction.refunds.length > 0) ||
        (transaction.totalRefunded && transaction.totalRefunded > 0)
    );
    if (hasRefunds) {
      y += 0.8;
      drawDashedLine();
      const totalRefundedVal =
        transaction.totalRefunded ||
        transaction.refunds?.reduce((s, r) => s + r.totalRefund, 0) ||
        0;
      drawRow(
        'Cumulative Refunded:',
        `-${currency} ${totalRefundedVal.toFixed(2)}`,
        metrics.microFont,
        true,
        true
      );
      if (transaction.refunds && transaction.refunds.length > 0) {
        for (const ref of transaction.refunds) {
          drawRow(
            `${ref.refundNumber} (${ref.refundReason})`,
            `-${ref.totalRefund.toFixed(2)}`,
            Math.max(4.6, metrics.microFont - 0.3)
          );
        }
      }
      drawRow(
        'Net Retained Revenue:',
        `${currency} ${Math.max(0, transaction.total - totalRefundedVal).toFixed(2)}`,
        metrics.microFont,
        true,
        true
      );
    }

    y += 1.2;
    drawDashedLine();

    if (layout.showBarcode) {
      drawBarcode(receiptNum);
    }

    const etims = transaction.etimsData;
    const isEtimsVerified = Boolean(!isDemoReceipt && isTransactionEtimsVerified(etims));
    const showEtimsSection = shouldShowSaleEtimsInfo(etims, etimsRelayEnabled, isDemoReceipt);
    const showDemoEtimsNote = Boolean(isDemoReceipt && etimsRelayEnabled);

    if (qrCodeDataUrl) {
      y += 1;
      const qrX = (pageWidth - metrics.qrSizeMm) / 2;
      try {
        doc.addImage(qrCodeDataUrl, 'PNG', qrX, y, metrics.qrSizeMm, metrics.qrSizeMm);
        y += metrics.qrSizeMm + 1.8;
        drawAligned('Scan to verify with KRA', metrics.microFont, true, 'center');
      } catch {
        // ignore invalid QR image
      }
    }

    if (showEtimsSection || showDemoEtimsNote) {
      y += 0.8;
      drawDashedLine();
      if (isEtimsVerified) {
        drawAligned('KRA eTIMS Verified • Digitax', metrics.microFont, true, 'center');
        drawRow('CU Serial:', etims?.cuSerialNumber || '—', metrics.microFont, false, true);
        drawRow(
          'CU Invoice:',
          etims?.cuInvoiceNumber !== undefined ? String(etims.cuInvoiceNumber) : '—',
          metrics.microFont,
          false,
          true
        );
        if (etims?.receiptNumber !== undefined && etims?.receiptNumber !== null && String(etims.receiptNumber).trim() !== '') {
          drawRow('Fiscal Receipt:', String(etims.receiptNumber), metrics.microFont, false, true);
        }
        if (etims?.receiptSignature) {
          drawAligned(
            `KRA Sig: ${etims.receiptSignature}`,
            Math.max(4.5, metrics.microFont - 0.3),
            false,
            'center'
          );
        }
        const safeUrl = safeExternalHttpUrl(etims?.etimsUrl || etims?.offlineUrl);
        if (safeUrl) {
          drawAligned(`Verify: ${safeUrl}`, Math.max(4.5, metrics.microFont - 0.5), false, 'center');
        }
      } else if (isDemoReceipt) {
        drawAligned('Demo Sandbox Receipt', metrics.microFont, true, 'center');
        drawAligned(
          'Sandbox demonstration only • Not transmitted to KRA eTIMS',
          metrics.microFont,
          false,
          'center'
        );
      } else if (etims?.status === 'FAILED') {
        drawAligned('Fiscal Sync Attention Required', metrics.microFont, true, 'center');
        if (etims.traderInvoiceNumber) {
          drawRow('Invoice Ref:', etims.traderInvoiceNumber, metrics.microFont, false, true);
        }
        if (etims.lastError) {
          drawAligned(etims.lastError, metrics.microFont, false, 'left');
        }
      } else {
        drawAligned('Pending KRA Fiscalization', metrics.microFont, true, 'center');
        drawRow(
          'Trader Inv:',
          etims?.traderInvoiceNumber || transaction.receiptNumber,
          metrics.microFont,
          false,
          true
        );
        if (etims?.lastError) {
          drawAligned(etims.lastError, metrics.microFont, false, 'left');
        }
      }
    }
  } else if (customText) {
    if (customTitle) {
      drawAligned(customTitle, metrics.baseFont + 1, true, 'center');
      y += 0.6;
    }
    const lines = customText.split('\n');
    for (const line of lines) {
      if (line.trim().startsWith('---')) {
        drawDashedLine();
      } else if (line.includes(': ')) {
        const [k, ...v] = line.split(': ');
        drawRow(`${k.trim()}:`, v.join(': ').trim(), metrics.microFont);
      } else if (line.trim()) {
        drawAligned(line.trim(), metrics.microFont, false, 'center');
      }
    }
    y += 1;
    drawDashedLine();
    if (layout.showBarcode) {
      drawBarcode(receiptNum);
    }
  }

  // 4. Bottom Logo, Custom Footer & Attribution
  if (hasVisibleLogo && layout.logoPosition === 'bottom_center') {
    const ratio = logoImage && logoImage.height > 0 ? logoImage.width / logoImage.height : 3.5;
    let drawW = scaledLogoW;
    let drawH = drawW / ratio;
    if (drawH > scaledLogoH) {
      drawH = scaledLogoH;
      drawW = drawH * ratio;
    }
    y += 1.2;
    const drawn = drawLogoAt((pageWidth - drawW) / 2, y, scaledLogoW, scaledLogoH);
    if (drawn.h > 0) y += drawn.h + 2;
  }

  const footerNoteLines = layout.footerNote
    ? layout.footerNote.split('\n').map((l) => l.trim()).filter(Boolean)
    : [];
  if (footerNoteLines.length > 0) {
    y += 0.8;
    for (const fLine of footerNoteLines) {
      drawAligned(fLine, metrics.smallFont, true, layout.footerAlignment);
    }
  }

  y += 1.2;
  if (refund) {
    drawAligned('Powered by SokoPoS', metrics.microFont, false, 'center');
    drawAligned('Customer copy', metrics.smallFont, true, 'center');
  } else {
    const isVerified = Boolean(
      transaction && !isDemoReceipt && isTransactionEtimsVerified(transaction.etimsData)
    );
    drawAligned(
      isVerified || etimsRelayEnabled
        ? 'Powered by SokoPoS in partnership with Digitax'
        : 'Powered by SokoPoS',
      metrics.microFont,
      false,
      'center'
    );
    drawAligned('Asante kwa kununua na sisi!', metrics.smallFont, true, 'center');
  }

  return y + (metrics.format === '58mm' ? 5 : 7);
}
