import type { jsPDF as JsPdfType } from 'jspdf';
import {
  HOW_IT_WORKS_CLOSING_CTA,
  HOW_IT_WORKS_HERO,
  HOW_IT_WORKS_MINI_FAQS,
  HOW_IT_WORKS_STEPS,
} from '../data/howItWorksContent';

export interface GeneratedHowItWorksPdf {
  blob: Blob;
  fileName: string;
}

/**
 * Draws a consistent warm flat-cartoon Kenyan shopkeeper figure inside
 * an illustration stage (all coordinates in mm relative to stage origin).
 */
function drawShopkeeper(
  doc: JsPdfType,
  x: number,
  y: number,
  pose: 'shelf' | 'scanner'
): void {
  // Floor shadow
  doc.setFillColor(226, 232, 240);
  doc.ellipse(x + 11, y + 32.5, 7.5, 1.3, 'F');

  // Shirt torso / sleeves
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(9, 13, 22);
  doc.setLineWidth(0.45);
  doc.roundedRect(x + 4, y + 17.5, 14, 14, 3.2, 3.2, 'FD');

  // Green shop apron
  doc.setFillColor(21, 128, 61);
  doc.roundedRect(x + 6.2, y + 19.5, 9.6, 12, 1.2, 1.2, 'FD');

  // Apron pocket
  doc.setFillColor(22, 101, 52);
  doc.roundedRect(x + 8.6, y + 24.5, 4.8, 3.4, 0.8, 0.8, 'FD');

  // Neck
  doc.setFillColor(154, 91, 50);
  doc.rect(x + 9.4, y + 15, 3.2, 3, 'F');

  // Curly afro crown
  doc.setFillColor(30, 41, 59);
  doc.circle(x + 11, y + 8.5, 5.5, 'F');
  doc.circle(x + 7.6, y + 7, 2.4, 'F');
  doc.circle(x + 14.4, y + 7, 2.4, 'F');
  doc.circle(x + 11, y + 4.8, 2.6, 'F');

  // Face
  doc.setFillColor(168, 100, 56);
  doc.setDrawColor(9, 13, 22);
  doc.setLineWidth(0.45);
  doc.roundedRect(x + 6.8, y + 6.5, 8.4, 9.2, 4, 4, 'FD');

  // Eyes & smile
  doc.setFillColor(9, 13, 22);
  doc.circle(x + 9.2, y + 10.6, 0.55, 'F');
  doc.circle(x + 12.8, y + 10.6, 0.55, 'F');
  doc.setDrawColor(9, 13, 22);
  doc.setLineWidth(0.45);
  doc.line(x + 9.6, y + 13.1, x + 12.4, y + 13.1);

  if (pose === 'shelf') {
    // Reaching arm + yellow stock box
    doc.setDrawColor(168, 100, 56);
    doc.setLineWidth(1.3);
    doc.line(x + 17.5, y + 21.5, x + 21.8, y + 17.5);
    doc.setFillColor(251, 191, 36);
    doc.setDrawColor(9, 13, 22);
    doc.setLineWidth(0.4);
    doc.roundedRect(x + 20, y + 13.8, 4.4, 4, 0.8, 0.8, 'FD');
  } else {
    // Scanner arm + handheld scanner
    doc.setDrawColor(168, 100, 56);
    doc.setLineWidth(1.3);
    doc.line(x + 17.5, y + 21.5, x + 21.2, y + 18.6);
    doc.setFillColor(9, 13, 22);
    doc.roundedRect(x + 20.5, y + 15.8, 3.6, 2.8, 0.6, 0.6, 'F');
  }
}

function drawStep1Illustration(doc: JsPdfType, sx: number, sy: number, sw: number, sh: number): void {
  // Stage background
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(sx, sy, sw, sh, 3, 3, 'FD');

  drawShopkeeper(doc, sx + 3, sy + 5, 'shelf');

  // Wooden shop shelf with colorful items
  const shX = sx + 28.5;
  const shY = sy + 10;
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(9, 13, 22);
  doc.setLineWidth(0.42);
  doc.roundedRect(shX, shY, 20, 24.5, 2, 2, 'FD');

  // Planks
  doc.setFillColor(217, 119, 6);
  doc.rect(shX, shY + 8.5, 20, 1.4, 'FD');
  doc.rect(shX, shY + 17, 20, 1.4, 'FD');

  // Stock boxes on shelf
  const items = [
    { x: shX + 2, y: shY + 2.4, w: 4.4, h: 6, rgb: [251, 191, 36] as const },
    { x: shX + 7.6, y: shY + 3.4, w: 4, h: 5, rgb: [56, 189, 248] as const },
    { x: shX + 13, y: shY + 1.8, w: 4.6, h: 6.6, rgb: [52, 211, 153] as const },
    { x: shX + 3.5, y: shY + 11.4, w: 5.5, h: 5.5, rgb: [251, 146, 60] as const },
  ];
  for (const item of items) {
    doc.setFillColor(item.rgb[0], item.rgb[1], item.rgb[2]);
    doc.setDrawColor(9, 13, 22);
    doc.setLineWidth(0.35);
    doc.roundedRect(item.x, item.y, item.w, item.h, 0.7, 0.7, 'FD');
  }

  // Phone UI list snippet on right
  const phX = sx + 52;
  const phY = sy + 6;
  const phW = sw - 55;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(phX, phY, phW, 29, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(9, 13, 22);
  doc.text('Products', phX + 2.5, phY + 4.8);
  doc.setTextColor(21, 128, 61);
  doc.text('CSV', phX + phW - 2.5, phY + 4.8, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.line(phX + 2, phY + 6.5, phX + phW - 2, phY + 6.5);

  const rows = [
    { name: 'Cooking Oil 1L', price: '340' },
    { name: 'Maize Flour 2kg', price: '185' },
    { name: 'Sugar 1kg', price: '170' },
  ];
  rows.forEach((row, idx) => {
    const ry = phY + 8.5 + idx * 6.4;
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(phX + 2, ry, phW - 4, 5.2, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(51, 65, 85);
    doc.text(row.name, phX + 3.2, ry + 3.5);
    doc.setTextColor(9, 13, 22);
    doc.text(row.price, phX + phW - 3.2, ry + 3.5, { align: 'right' });
  });
}

function drawStep2Illustration(doc: JsPdfType, sx: number, sy: number, sw: number, sh: number): void {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(sx, sy, sw, sh, 3, 3, 'FD');

  const center = sx + sw / 2;
  const topY = sy + 6;

  // M-Pesa plug card
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(21, 128, 61);
  doc.setLineWidth(0.35);
  doc.roundedRect(center - 30, topY, 21, 9, 2, 2, 'FD');
  doc.setFillColor(21, 128, 61);
  doc.rect(center - 27.5, topY + 3.4, 2.2, 2.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(21, 128, 61);
  doc.text('M-Pesa', center - 23.5, topY + 5.6);

  // Connected green circle
  doc.setFillColor(21, 128, 61);
  doc.circle(center, topY + 4.5, 4, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.55);
  doc.line(center - 1.5, topY + 4.5, center - 0.3, topY + 5.7);
  doc.line(center - 0.3, topY + 5.7, center + 1.8, topY + 3.3);

  // Digitax (Optional) plug card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(center + 9, topY, 23, 9, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(9, 13, 22);
  doc.text('Digitax', center + 11.5, topY + 4.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.3);
  doc.setTextColor(100, 116, 139);
  doc.text('Optional', center + 11.5, topY + 7.2);
  doc.setFillColor(148, 163, 184);
  doc.rect(center + 28, topY + 3.4, 2.2, 2.2, 'F');

  // Till / Paybill UI snippet box
  const boxX = sx + 10;
  const boxY = sy + 18.5;
  const boxW = sw - 20;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(boxX, boxY, boxW, 17, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 139);
  doc.text('Till / Paybill Number', boxX + 3, boxY + 4.8);
  doc.setTextColor(21, 128, 61);
  doc.text('Connected', boxX + boxW - 3, boxY + 4.8, { align: 'right' });

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(boxX + 3, boxY + 7, boxW - 6, 7.5, 1.5, 1.5, 'FD');
  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(9, 13, 22);
  doc.text('522533', boxX + 5.5, boxY + 12.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(21, 128, 61);
  doc.text('OK', boxX + boxW - 6, boxY + 12.1, { align: 'right' });
}

function drawStep3Illustration(doc: JsPdfType, sx: number, sy: number, sw: number, sh: number): void {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(sx, sy, sw, sh, 3, 3, 'FD');

  drawShopkeeper(doc, sx + 4, sy + 5, 'scanner');

  // Scan beam + product parcel
  doc.setDrawColor(21, 128, 61);
  doc.setLineWidth(0.5);
  doc.line(sx + 27.5, sy + 23, sx + 32, sy + 25.5);
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(9, 13, 22);
  doc.setLineWidth(0.4);
  doc.roundedRect(sx + 32, sy + 24, 10, 10, 1.4, 1.4, 'FD');

  // Barcode stripes inside box
  doc.setDrawColor(9, 13, 22);
  doc.setLineWidth(0.45);
  [34.2, 35.6, 37, 38.4, 39.8].forEach((bx) => {
    doc.line(sx + bx, sy + 26.8, sx + bx, sy + 31.2);
  });

  // Clean printed receipt UI snippet
  const rcX = sx + 47;
  const rcY = sy + 4.5;
  const rcW = sw - 51;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(rcX, rcY, rcW, 31.5, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(9, 13, 22);
  doc.text('RECEIPT', rcX + 2.5, rcY + 4.8);
  doc.setTextColor(100, 116, 139);
  doc.text('#0142', rcX + rcW - 2.5, rcY + 4.8, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(rcX + 2, rcY + 6.5, rcX + rcW - 2, rcY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(51, 65, 85);
  doc.text('Cooking Oil', rcX + 2.5, rcY + 10.5);
  doc.text('340', rcX + rcW - 2.5, rcY + 10.5, { align: 'right' });
  doc.text('Maize Flour', rcX + 2.5, rcY + 14.5);
  doc.text('185', rcX + rcW - 2.5, rcY + 14.5, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.line(rcX + 2, rcY + 16.5, rcX + rcW - 2, rcY + 16.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(9, 13, 22);
  doc.text('Total', rcX + 2.5, rcY + 20.5);
  doc.text('Ksh 525', rcX + rcW - 2.5, rcY + 20.5, { align: 'right' });

  // Paid + eTIMS Optional status bar
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(21, 128, 61);
  doc.setLineWidth(0.3);
  doc.roundedRect(rcX + 2.2, rcY + 23, rcW - 4.4, 6, 1.2, 1.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.5);
  doc.setTextColor(21, 128, 61);
  doc.text('PAID  ·  eTIMS Optional', rcX + rcW / 2, rcY + 27, { align: 'center' });
}

function drawStep4Illustration(doc: JsPdfType, sx: number, sy: number, sw: number, sh: number): void {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(sx, sy, sw, sh, 3, 3, 'FD');

  const nodeW = 28;
  const nodeH = 21;
  const nodeY = sy + (sh - nodeH) / 2;
  const leftX = sx + 6;
  const rightX = sx + sw - nodeW - 6;

  // Left node: Your Shop
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(leftX, nodeY, nodeW, nodeH, 2.2, 2.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(9, 13, 22);
  doc.text('Your Shop', leftX + nodeW / 2, nodeY + 9, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 139);
  doc.text('Sales & Stock', leftX + nodeW / 2, nodeY + 14.2, { align: 'center' });

  // Center calm sync arrow
  const arrowStart = leftX + nodeW + 3;
  const arrowEnd = rightX - 3;
  const midY = sy + sh / 2;
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.circle((arrowStart + arrowEnd) / 2, midY - 4.5, 4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(21, 128, 61);
  doc.text('SYNC', (arrowStart + arrowEnd) / 2, midY - 3.6, { align: 'center' });

  doc.setDrawColor(21, 128, 61);
  doc.setLineWidth(0.6);
  doc.line(arrowStart, midY + 4.5, arrowEnd, midY + 4.5);
  doc.line(arrowEnd - 2, midY + 2.7, arrowEnd, midY + 4.5);
  doc.line(arrowEnd - 2, midY + 6.3, arrowEnd, midY + 4.5);

  // Right node: Shop Cloud + eTIMS Ready Anytime
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(21, 128, 61);
  doc.setLineWidth(0.4);
  doc.roundedRect(rightX, nodeY, nodeW, nodeH, 2.2, 2.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(9, 13, 22);
  doc.text('Shop Cloud', rightX + nodeW / 2, nodeY + 6.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.4);
  doc.setTextColor(100, 116, 139);
  doc.text('eTIMS ready anytime', rightX + nodeW / 2, nodeY + 11.2, { align: 'center' });

  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(rightX + 5.5, nodeY + 13.8, nodeW - 11, 5, 1.2, 1.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.8);
  doc.setTextColor(21, 128, 61);
  doc.text('Synced', rightX + nodeW / 2, nodeY + 17.3, { align: 'center' });
}

/**
 * Generates an A4 printable PDF containing the 4 illustrated setup steps
 * (Page 1) and the shop owner FAQ guide + quick-start checklist (Page 2).
 */
export async function generateHowItWorksPdfAsync(): Promise<GeneratedHowItWorksPdf> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  // --- PAGE 1: Header + 4 Illustrated Setup Steps (2x2 Grid) ---
  let y = 16;

  // Brand top bar
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(21, 128, 61);
  doc.text('SOKOPOS  ·  PRINTABLE SHOP SETUP GUIDE', marginX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('sokopos.co.ke/how-it-works', pageWidth - marginX, y, { align: 'right' });
  y += 7;

  // Headline & Subhead card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.4);
  doc.roundedRect(marginX, y, contentWidth, 27, 4, 4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(9, 13, 22);
  doc.text(HOW_IT_WORKS_HERO.title, marginX + 6, y + 9.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const subLines = doc.splitTextToSize(HOW_IT_WORKS_HERO.subtitle, contentWidth - 12) as string[];
  doc.text(subLines, marginX + 6, y + 16.5);
  y += 33;

  // 2x2 Grid of the 4 Illustrated Steps
  const gap = 6;
  const cardW = (contentWidth - gap) / 2;
  const cardH = 88;
  const stagePad = 4;
  const stageW = cardW - stagePad * 2;
  const stageH = 40;

  const drawFns = [
    drawStep1Illustration,
    drawStep2Illustration,
    drawStep3Illustration,
    drawStep4Illustration,
  ];

  HOW_IT_WORKS_STEPS.forEach((step, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = marginX + col * (cardW + gap);
    const cy = y + row * (cardH + gap);

    // Outer step card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.4);
    doc.roundedRect(cx, cy, cardW, cardH, 4, 4, 'FD');

    // Step label
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(21, 128, 61);
    doc.text(step.label, cx + stagePad + 1, cy + 7);

    // Vector illustration stage
    drawFns[idx]?.(doc, cx + stagePad, cy + 10.5, stageW, stageH);

    // Step Copy (boldLead + shortLine + caption)
    let textY = cy + 57.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(9, 13, 22);
    const leadLines = doc.splitTextToSize(step.boldLead, cardW - 10) as string[];
    doc.text(leadLines, cx + 5, textY);
    textY += leadLines.length * 4.4;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(51, 65, 85);
    const lineParts = doc.splitTextToSize(step.shortLine, cardW - 10) as string[];
    doc.text(lineParts, cx + 5, textY);
    textY += lineParts.length * 4 + 2;

    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    const captionLines = doc.splitTextToSize(step.caption, cardW - 10) as string[];
    doc.text(captionLines, cx + 5, textY);
  });

  // Quick note strip at bottom of Page 1
  const p1NoteY = y + cardH * 2 + gap + 8;
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(marginX, p1NoteY, contentWidth, 24, 3.5, 3.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(21, 128, 61);
  doc.text('Tip for Day 1 at Your Counter', marginX + 6, p1NoteY + 8.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    'Start with your top 30–50 fast-moving items, let cashiers try Test Mode for 10 minutes, and keep Digitax eTIMS turned off until your shop is ready.',
    marginX + 6,
    p1NoteY + 14.5,
    { maxWidth: contentWidth - 12 }
  );

  // --- PAGE 2: Quick Answers FAQ Guide + Start Free Callout ---
  doc.addPage();
  let y2 = 18;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(21, 128, 61);
  doc.text('SOKOPOS  ·  SHOP OWNER FAQ GUIDE', marginX, y2);
  y2 += 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(9, 13, 22);
  doc.text('Quick answers for Kenyan shop owners', marginX, y2);
  y2 += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Common questions about switching mid-month, training cashiers, offline bundles, and keeping your records.',
    marginX,
    y2
  );
  y2 += 10;

  // FAQ cards
  HOW_IT_WORKS_MINI_FAQS.forEach((faq, idx) => {
    const ansLines = doc.splitTextToSize(faq.answer, contentWidth - 14) as string[];
    const qLines = doc.splitTextToSize(`${idx + 1}. ${faq.question}`, contentWidth - 14) as string[];
    const blockH = 10 + qLines.length * 5 + ansLines.length * 4.5 + 4;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y2, contentWidth, blockH, 3.5, 3.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(9, 13, 22);
    doc.text(qLines, marginX + 7, y2 + 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(71, 85, 105);
    doc.text(ansLines, marginX + 7, y2 + 7.5 + qLines.length * 5 + 1.5);

    y2 += blockH + 5;
  });

  y2 += 4;

  // Closing CTA box matching web page
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(21, 128, 61);
  doc.setLineWidth(0.55);
  doc.roundedRect(marginX, y2, contentWidth, 34, 4, 4, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(9, 13, 22);
  doc.text(HOW_IT_WORKS_CLOSING_CTA.lead, pageWidth / 2, y2 + 12.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(21, 128, 61);
  doc.text(
    'Create your free shop account at sokopos.co.ke  ·  Compare plans at sokopos.co.ke/pricing',
    pageWidth / 2,
    y2 + 20.5,
    { align: 'center' }
  );

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Need help setting up? Chat with us on WhatsApp: +254 740 463 021',
    pageWidth / 2,
    y2 + 27.5,
    { align: 'center' }
  );

  // Page footers
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `SokoPoS Shop Setup & FAQ Guide  ·  sokopos.co.ke  ·  Page ${p} of ${pageCount}`,
      pageWidth / 2,
      pageHeight - 9,
      { align: 'center' }
    );
  }

  const blob = doc.output('blob');
  return {
    blob,
    fileName: 'sokopos-how-it-works-guide.pdf',
  };
}
