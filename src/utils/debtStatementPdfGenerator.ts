import { jsPDF } from 'jspdf';
import type { CustomerDebtPlan } from './debtReminderPlanner';
import { formatDebtAlertLabel } from './debtReminderPlanner';
import { isCustomerAnonymized, maskPhoneNumber } from './privacyAndKraSecurity';

export interface GenerateDebtStatementPdfOptions {
  plans: CustomerDebtPlan[];
  businessName: string;
  branchName: string;
  currency: string;
  filterLabel: string;
  paymentInstructions: string;
  isPiiRevealed: boolean;
}

export interface GeneratedDebtStatementPdf {
  doc: jsPDF;
  blob: Blob;
  url: string;
  fileName: string;
}

function fmtMoney(currency: string, amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `${currency} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function generateDebtStatementPdfAsync(
  options: GenerateDebtStatementPdfOptions
): Promise<GeneratedDebtStatementPdf> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 16;

  let y = 16;

  const totalDebt = options.plans.reduce((sum, p) => sum + p.debtAmount, 0);
  const overLimitCount = options.plans.filter((p) => p.isOverLimit).length;
  const idle14Count = options.plans.filter((p) => p.isIdle14Plus).length;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text('Debt Collection Statement', marginX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(new Date().toLocaleString(), pageWidth - marginX, y, { align: 'right' });
  y += 6;

  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const branchText =
    options.branchName &&
    options.branchName.trim().toLowerCase() !== options.businessName.trim().toLowerCase()
      ? `${options.businessName}  ·  ${options.branchName}`
      : options.businessName;
  doc.text(`${branchText}  ·  ${options.filterLabel}`, marginX, y);
  y += 5;

  if (options.paymentInstructions) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    const instrLines = doc.splitTextToSize(
      `Payment Instructions: ${options.paymentInstructions}`,
      contentWidth
    ) as string[];
    doc.text(instrLines, marginX, y);
    y += instrLines.length * 3.8 + 1.5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  // Summary KPI Strip
  const kpiW = (contentWidth - 6) / 3;
  const kpis = [
    { label: 'Total Owed', value: fmtMoney(options.currency, totalDebt) },
    { label: 'Open Tabs / Over Limit', value: `${options.plans.length}  (${overLimitCount} over)` },
    { label: 'Idle 14d+ Follow-up', value: String(idle14Count) },
  ];
  kpis.forEach((kpi, idx) => {
    const bx = marginX + idx * (kpiW + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(bx, y, kpiW, 14, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, bx + 3.5, y + 4.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(idx === 0 ? 185 : 15, idx === 0 ? 28 : 23, idx === 0 ? 28 : 42);
    doc.text(kpi.value, bx + 3.5, y + 10.8);
  });
  y += 20;

  // Table Columns
  const colX = {
    customer: marginX + 2,
    phone: marginX + 58,
    lastVisit: marginX + 94,
    status: marginX + 122,
    balance: pageWidth - marginX - 2,
  };

  const drawTableHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, y, contentWidth, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text('Customer', colX.customer, y + 4.7);
    doc.text('Phone', colX.phone, y + 4.7);
    doc.text('Last Visit', colX.lastVisit, y + 4.7);
    doc.text('Priority / Limit', colX.status, y + 4.7);
    doc.text('Balance Owed', colX.balance, y + 4.7, { align: 'right' });
    y += 7.5;
  };

  drawTableHeader();

  for (const plan of options.plans) {
    const { customer } = plan;
    const anonymized = isCustomerAnonymized(customer);
    const displayPhone =
      anonymized || options.isPiiRevealed ? customer.phone : maskPhoneNumber(customer.phone);
    const alertLabel = formatDebtAlertLabel(plan) || (plan.creditLimit > 0 ? `${plan.utilizationPct ?? 0}% of limit` : 'Open tab');

    const nameLines = doc.splitTextToSize(
      anonymized ? `${customer.name} [Anonymized]` : customer.name,
      52
    ) as string[];
    const rowHeight = Math.max(8, nameLines.length * 3.8 + 3.5);

    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      y = 16;
      drawTableHeader();
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(nameLines, colX.customer, y + 4.4);

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105);
    doc.text(String(displayPhone || '—').slice(0, 18), colX.phone, y + 4.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(plan.isIdle14Plus ? 180 : 71, plan.isIdle14Plus ? 83 : 85, plan.isIdle14Plus ? 9 : 105);
    doc.text(String(plan.lastVisitLabel || '—').slice(0, 16), colX.lastVisit, y + 4.4);

    doc.setFont('helvetica', plan.isOverLimit ? 'bold' : 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(
      plan.isOverLimit ? 185 : plan.isNearLimit ? 180 : 71,
      plan.isOverLimit ? 28 : plan.isNearLimit ? 83 : 85,
      plan.isOverLimit ? 28 : plan.isNearLimit ? 9 : 105
    );
    doc.text(alertLabel.slice(0, 22), colX.status, y + 4.4);

    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(185, 28, 28);
    doc.text(fmtMoney(options.currency, plan.debtAmount), colX.balance, y + 4.4, {
      align: 'right',
    });

    y += rowHeight;
    doc.setDrawColor(241, 245, 249);
    doc.line(marginX, y, pageWidth - marginX, y);
  }

  // Footer with page numbers & privacy note
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    const privacySuffix = options.isPiiRevealed ? '' : '  ·  Phone numbers masked';
    doc.text(
      `Generated by SokoPoS${privacySuffix}  ·  Page ${i} of ${pageCount}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const slug = String(options.businessName || 'store')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  const datePart = new Date().toISOString().slice(0, 10);
  const fileName = `debt-statement-${slug || 'store'}-${datePart}.pdf`;

  return { doc, blob, url, fileName };
}
