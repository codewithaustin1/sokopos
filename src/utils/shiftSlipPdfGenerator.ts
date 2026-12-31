import { jsPDF } from 'jspdf';
import type { BusinessHardwareSettings, Location, ShiftSession } from '../types';
import { getReceiptLogoMmDimensions, resolveReceiptCustomization } from './receiptLayout';
import type { ReceiptPaperFormat } from './receiptPdfGenerator';

export interface GenerateShiftSlipPdfOptions {
  shift: ShiftSession;
  location: Location;
  businessName?: string;
  businessPhone?: string;
  businessTaxNumber?: string;
  hardwareSettings?: BusinessHardwareSettings | null;
  receiptFormat?: ReceiptPaperFormat;
  isMidShiftXReport?: boolean;
  logoImage?: { dataUrl: string; width: number; height: number } | null;
}

export interface GeneratedShiftSlipPdf {
  doc: jsPDF;
  blob: Blob;
  url: string;
  fileName: string;
  paperWidthMm: number;
  paperHeightMm: number;
}

interface SlipMetrics {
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
  logoScale: number;
}

function getSlipMetrics(format?: ReceiptPaperFormat): SlipMetrics {
  if (format === '58mm') {
    return {
      format: '58mm',
      pageWidth: 58,
      marginX: 3,
      contentWidth: 52,
      baseFont: 6.4,
      smallFont: 5.7,
      microFont: 5.1,
      titleFont: 8.8,
      totalFont: 7.4,
      lineFactor: 0.42,
      logoScale: 0.72,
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
      titleFont: 12.2,
      totalFont: 9.8,
      lineFactor: 0.43,
      logoScale: 1.12,
    };
  }
  return {
    format: '80mm',
    pageWidth: 80,
    marginX: 5,
    contentWidth: 70,
    baseFont: 7.6,
    smallFont: 6.8,
    microFont: 6.0,
    titleFont: 10.8,
    totalFont: 8.8,
    lineFactor: 0.43,
    logoScale: 1,
  };
}

function fmtMoney(currency: string, value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return `${currency} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function renderShiftSlipToDoc(doc: jsPDF, options: GenerateShiftSlipPdfOptions, metrics: SlipMetrics): number {
  const { shift, location, isMidShiftXReport = false } = options;
  const currency = location.currency || 'KES';
  const isClosed = shift.status === 'closed';
  const layout = resolveReceiptCustomization(options.hardwareSettings);

  const startMs = new Date(shift.openedAt).getTime();
  const endMs = shift.closedAt ? new Date(shift.closedAt).getTime() : Date.now();
  const diffMinutes = Math.max(1, Math.round((endMs - startMs) / 60000));
  const durationStr = `${Math.floor(diffMinutes / 60)}h ${diffMinutes % 60}m`;

  const totalDrops = Number(
    (shift.cashDrops || []).reduce((acc, d) => acc + d.amount, 0).toFixed(2)
  );
  const totalExpenses = Number(
    (shift.expenses || []).reduce((acc, e) => acc + e.amount, 0).toFixed(2)
  );
  const expectedCash =
    shift.expectedCash !== undefined
      ? shift.expectedCash
      : Number(
          (
            shift.openingFloat +
            shift.cashSales -
            shift.cashRefunds -
            totalDrops -
            totalExpenses
          ).toFixed(2)
        );
  const countedCash =
    shift.closingCountedCash !== undefined ? shift.closingCountedCash : expectedCash;
  const variance =
    shift.cashVariance !== undefined
      ? shift.cashVariance
      : Number((countedCash - expectedCash).toFixed(2));

  const xLeft = metrics.marginX;
  const xRight = metrics.pageWidth - metrics.marginX;
  const xCenter = metrics.pageWidth / 2;
  let y = 6;

  const setBlack = () => {
    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(0, 0, 0);
  };

  const dashedLine = (gapBefore = 1.5, gapAfter = 3) => {
    y += gapBefore;
    setBlack();
    doc.setLineDashPattern([1, 1], 0);
    doc.setLineWidth(0.25);
    doc.line(xLeft, y, xRight, y);
    doc.setLineDashPattern([], 0);
    y += gapAfter;
  };

  const writeCentered = (
    text: string,
    fontSize: number,
    style: 'normal' | 'bold' = 'normal',
    gap = 0.8
  ) => {
    doc.setFont('courier', style);
    doc.setFontSize(fontSize);
    setBlack();
    const lines = doc.splitTextToSize(String(text || ''), metrics.contentWidth) as string[];
    const step = fontSize * metrics.lineFactor;
    for (const line of lines) {
      doc.text(line, xCenter, y, { align: 'center' });
      y += step;
    }
    y += gap;
  };

  const writeRow = (
    label: string,
    value: string,
    fontSize = metrics.baseFont,
    style: 'normal' | 'bold' = 'normal',
    gap = 0.7
  ) => {
    doc.setFont('courier', style);
    doc.setFontSize(fontSize);
    setBlack();
    const valueWidth = doc.getTextWidth(value) + 2;
    const labelMaxWidth = Math.max(18, metrics.contentWidth - valueWidth);
    const labelLines = doc.splitTextToSize(String(label || ''), labelMaxWidth) as string[];
    const step = fontSize * metrics.lineFactor;
    doc.text(value, xRight, y, { align: 'right' });
    for (const line of labelLines) {
      doc.text(line, xLeft, y);
      y += step;
    }
    y += gap;
  };

  // Optional tenant logo (pure thermal friendly sizing)
  if (layout.logoPosition !== 'hidden' && options.logoImage?.dataUrl) {
    try {
      const bounds = getReceiptLogoMmDimensions(layout.logoSize);
      const maxW = bounds.maxWidthMm * metrics.logoScale;
      const maxH = bounds.maxHeightMm * metrics.logoScale;
      const natW = Math.max(1, options.logoImage.width || 1);
      const natH = Math.max(1, options.logoImage.height || 1);
      const ratio = Math.min(maxW / natW, maxH / natH);
      const widthMm = Math.max(6, natW * ratio);
      const heightMm = Math.max(4, natH * ratio);
      const logoX =
        layout.headerAlignment === 'left'
          ? xLeft
          : layout.headerAlignment === 'right'
          ? xRight - widthMm
          : xCenter - widthMm / 2;
      doc.addImage(options.logoImage.dataUrl, 'PNG', logoX, y, widthMm, heightMm);
      y += heightMm + 2.5;
    } catch {
      // non-fatal logo skip
    }
  }

  // Header
  writeCentered(options.businessName || 'SokoPoS Store', metrics.titleFont, 'bold', 0.8);
  writeCentered(location.name || 'Main Branch', metrics.smallFont, 'normal', 0.4);
  if (location.address || options.businessPhone) {
    writeCentered(
      [location.address, options.businessPhone ? `Tel: ${options.businessPhone}` : '']
        .filter(Boolean)
        .join(' · '),
      metrics.microFont,
      'normal',
      0.4
    );
  }
  if (options.businessTaxNumber) {
    writeCentered(`Tax PIN: ${options.businessTaxNumber}`, metrics.microFont, 'normal', 1.2);
  }

  const slipTitle = isMidShiftXReport
    ? 'MID-SHIFT AUDIT (X-SLIP)'
    : isClosed
    ? 'SHIFT RECONCILIATION (Z-SLIP)'
    : 'DRAWER STATUS AUDIT';
  writeCentered(slipTitle, metrics.smallFont, 'bold', 0.5);

  dashedLine(0.5, 3);

  // Metadata
  writeRow('Shift #:', shift.shiftNumber, metrics.smallFont, 'bold');
  writeRow('Terminal:', shift.terminalName, metrics.smallFont);
  writeRow('Cashier:', shift.cashierName, metrics.smallFont, 'bold');
  writeRow(
    'Opened:',
    `${new Date(shift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (${new Date(shift.openedAt).toLocaleDateString()})`,
    metrics.smallFont
  );
  if (shift.closedAt) {
    writeRow(
      'Closed:',
      `${new Date(shift.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (${new Date(shift.closedAt).toLocaleDateString()})`,
      metrics.smallFont
    );
  } else {
    writeRow('Status:', 'ACTIVE (OPEN)', metrics.smallFont, 'bold');
  }
  writeRow('Duration:', durationStr, metrics.smallFont);

  dashedLine(1, 3);

  // Cash Drawer Ledger
  doc.setFont('courier', 'bold');
  doc.setFontSize(metrics.smallFont);
  setBlack();
  doc.text('CASH DRAWER MOVEMENTS', xLeft, y);
  y += metrics.smallFont * metrics.lineFactor + 1.2;

  writeRow('(+) Opening Float', fmtMoney(currency, shift.openingFloat), metrics.smallFont);
  writeRow('(+) Cash Sales', `+${fmtMoney(currency, shift.cashSales)}`, metrics.smallFont);
  writeRow('(-) Cash Refunds', `-${fmtMoney(currency, shift.cashRefunds)}`, metrics.smallFont);
  writeRow('(-) Safe Drops', `-${fmtMoney(currency, totalDrops)}`, metrics.smallFont);
  writeRow('(-) Drawer Expenses', `-${fmtMoney(currency, totalExpenses)}`, metrics.smallFont);

  dashedLine(0.5, 2.8);

  writeRow('(=) Expected Cash', fmtMoney(currency, expectedCash), metrics.totalFont, 'bold', 1);
  writeRow('Actual Counted', fmtMoney(currency, countedCash), metrics.baseFont, 'bold', 0.8);

  const varianceLabel =
    Math.abs(variance) < 0.01
      ? 'Variance (Balanced)'
      : variance < 0
      ? 'Variance (Shortage)'
      : 'Variance (Overage)';
  writeRow(
    varianceLabel,
    `${variance >= 0 ? '+' : ''}${fmtMoney(currency, variance)}`,
    metrics.baseFont,
    'bold',
    0.5
  );

  // Itemized Expenses
  if (Array.isArray(shift.expenses) && shift.expenses.length > 0) {
    dashedLine(1, 2.8);
    doc.setFont('courier', 'bold');
    doc.setFontSize(metrics.smallFont);
    doc.text(`DRAWER EXPENSES (${shift.expenses.length})`, xLeft, y);
    y += metrics.smallFont * metrics.lineFactor + 1;
    for (const exp of shift.expenses) {
      writeRow(
        `[${exp.category}] ${exp.description}`,
        `-${fmtMoney(currency, exp.amount)}`,
        metrics.microFont,
        'normal',
        0.5
      );
    }
  }

  // Safe Cash Drops
  if (Array.isArray(shift.cashDrops) && shift.cashDrops.length > 0) {
    dashedLine(1, 2.8);
    doc.setFont('courier', 'bold');
    doc.setFontSize(metrics.smallFont);
    doc.text(`SAFE CASH DROPS (${shift.cashDrops.length})`, xLeft, y);
    y += metrics.smallFont * metrics.lineFactor + 1;
    for (const drop of shift.cashDrops) {
      const timeStr = new Date(drop.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      writeRow(
        `${timeStr} ${drop.reason}`,
        `-${fmtMoney(currency, drop.amount)}`,
        metrics.microFont,
        'normal',
        0.5
      );
    }
  }

  // Total Revenue Breakdown
  dashedLine(1, 2.8);
  doc.setFont('courier', 'bold');
  doc.setFontSize(metrics.smallFont);
  doc.text('TOTAL TRADING REVENUE', xLeft, y);
  y += metrics.smallFont * metrics.lineFactor + 1;

  writeRow('M-Pesa Mobile Money', fmtMoney(currency, shift.mpesaSales), metrics.smallFont);
  writeRow('Card Terminal', fmtMoney(currency, shift.cardSales), metrics.smallFont);
  writeRow('Cash Tendered', fmtMoney(currency, shift.cashSales), metrics.smallFont);
  writeRow('GROSS TURNOVER', fmtMoney(currency, shift.totalSales), metrics.totalFont, 'bold', 0.8);
  writeRow('Completed Orders', `${shift.transactionCount} orders`, metrics.smallFont);

  // Handover & Remarks
  if (shift.handoverToCashierName || shift.closingNotes) {
    dashedLine(1, 2.8);
    if (shift.handoverToCashierName) {
      writeRow('Handover To:', shift.handoverToCashierName, metrics.smallFont, 'bold');
    }
    if (shift.closingNotes) {
      doc.setFont('courier', 'bold');
      doc.setFontSize(metrics.microFont);
      doc.text('Closing Remarks:', xLeft, y);
      y += metrics.microFont * metrics.lineFactor + 0.5;
      doc.setFont('courier', 'normal');
      const noteLines = doc.splitTextToSize(shift.closingNotes, metrics.contentWidth) as string[];
      for (const line of noteLines) {
        doc.text(line, xLeft, y);
        y += metrics.microFont * metrics.lineFactor;
      }
      y += 0.6;
    }
  }

  // Signature lines
  dashedLine(1.2, 6);
  doc.setLineWidth(0.25);
  const sigGap = 6;
  const sigWidth = (metrics.contentWidth - sigGap) / 2;
  doc.line(xLeft, y, xLeft + sigWidth, y);
  doc.line(xLeft + sigWidth + sigGap, y, xRight, y);
  y += 3;
  doc.setFont('courier', 'normal');
  doc.setFontSize(metrics.microFont);
  doc.text(
    `Cashier: ${String(shift.cashierName || '').slice(0, 18)}`,
    xLeft + sigWidth / 2,
    y,
    { align: 'center' }
  );
  doc.text('Supervisor / Auditor', xLeft + sigWidth + sigGap + sigWidth / 2, y, {
    align: 'center',
  });
  y += 4.5;

  writeCentered('Certified audit slip generated by SokoPoS', metrics.microFont, 'normal', 0);
  y += 5;

  return Math.max(90, Math.ceil(y));
}

export async function generateShiftSlipPdfAsync(
  options: GenerateShiftSlipPdfOptions
): Promise<GeneratedShiftSlipPdf> {
  const metrics = getSlipMetrics(options.receiptFormat);

  // Pass 1: measure dynamic thermal roll height on scratch doc
  const measureDoc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [metrics.pageWidth, 600],
  });
  const finalHeightMm = renderShiftSlipToDoc(measureDoc, options, metrics);

  // Pass 2: render exact final thermal PDF dimensions
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [metrics.pageWidth, finalHeightMm],
  });
  renderShiftSlipToDoc(doc, options, metrics);

  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const cleanShiftNum = String(options.shift.shiftNumber || options.shift.id || 'shift')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 32);
  const slipKind = options.isMidShiftXReport ? 'x-slip' : 'z-slip';
  const fileName = `shift-${slipKind}-${cleanShiftNum}-${metrics.format}.pdf`;

  return {
    doc,
    blob,
    url,
    fileName,
    paperWidthMm: metrics.pageWidth,
    paperHeightMm: finalHeightMm,
  };
}
