import { jsPDF } from 'jspdf';
import type { SupplierRestockGroup } from './restockPlanner';
import { formatDaysOfStockLabel } from './restockPlanner';

export interface GenerateRestockPdfOptions {
  groups: SupplierRestockGroup[];
  businessName: string;
  branchName: string;
  currency: string;
  canViewCost: boolean;
  filterLabel: string;
  velocityWindowDays: number;
  hasSalesData: boolean;
  qtyOverrides: Record<string, number>;
}

export interface GeneratedRestockPdf {
  doc: jsPDF;
  blob: Blob;
  url: string;
  fileName: string;
}

function fmtMoney(currency: string, amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `${currency} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export async function generateRestockListPdfAsync(
  options: GenerateRestockPdfOptions
): Promise<GeneratedRestockPdf> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 16;

  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 16;
    }
  };

  // Compute summary metrics across groups using overrides
  let totalItems = 0;
  let totalUnits = 0;
  let totalCost = 0;
  for (const g of options.groups) {
    for (const item of g.items) {
      const qty = options.qtyOverrides[item.product.id] ?? item.suggestedOrderQty;
      totalItems += 1;
      totalUnits += qty;
      totalCost += qty * Math.max(0, item.product.buyingPrice || 0);
    }
  }

  // Document Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text('Supplier Restock List', marginX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(new Date().toLocaleString(), pageWidth - marginX, y, { align: 'right' });
  y += 6;

  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${options.businessName}  ·  ${options.branchName}  ·  ${options.filterLabel}`,
    marginX,
    y
  );
  y += 4.5;

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    options.hasSalesData
      ? `Suggested quantities based on ${options.velocityWindowDays}-day sales pace and reorder thresholds`
      : 'Suggested quantities based on reorder thresholds',
    marginX,
    y
  );
  y += 5;

  // Hairline divider
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  // Summary KPI Strip
  const kpiBoxWidth = (contentWidth - 6) / 3;
  const kpis = [
    { label: 'Items to Order', value: String(totalItems) },
    { label: 'Total Units', value: totalUnits.toLocaleString() },
    {
      label: options.canViewCost ? 'Est. Restock Cost' : 'Suppliers',
      value: options.canViewCost ? fmtMoney(options.currency, totalCost) : String(options.groups.length),
    },
  ];
  kpis.forEach((kpi, idx) => {
    const bx = marginX + idx * (kpiBoxWidth + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(bx, y, kpiBoxWidth, 14, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, bx + 3.5, y + 4.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.value, bx + 3.5, y + 10.8);
  });
  y += 20;

  // Supplier Sections
  const colX = {
    name: marginX + 2,
    stock: options.canViewCost ? marginX + 94 : marginX + 114,
    pace: options.canViewCost ? marginX + 117 : marginX + 141,
    qty: options.canViewCost ? marginX + 144 : pageWidth - marginX - 2,
    cost: pageWidth - marginX - 2,
  };

  for (const group of options.groups) {
    ensureSpace(22);

    let groupUnits = 0;
    let groupCost = 0;
    for (const item of group.items) {
      const q = options.qtyOverrides[item.product.id] ?? item.suggestedOrderQty;
      groupUnits += q;
      groupCost += q * Math.max(0, item.product.buyingPrice || 0);
    }

    // Supplier Header Bar
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, y, contentWidth, 8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    const titleText = group.supplierPhone
      ? `${group.supplierName}  (${group.supplierPhone})`
      : group.supplierName;
    doc.text(titleText.slice(0, 62), marginX + 2.5, y + 5.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    const groupSummary = options.canViewCost
      ? `${group.items.length} items · ${groupUnits} units · ${fmtMoney(options.currency, groupCost)}`
      : `${group.items.length} items · ${groupUnits} units`;
    doc.text(groupSummary, pageWidth - marginX - 2.5, y + 5.3, { align: 'right' });
    y += 8;

    // Table Header
    const drawTableHeader = () => {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + 6, pageWidth - marginX, y + 6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Product / SKU', colX.name, y + 4.3);
      doc.text('On Hand', colX.stock, y + 4.3);
      doc.text('Cover', colX.pace, y + 4.3);
      doc.text('Order Qty', colX.qty, y + 4.3, { align: options.canViewCost ? 'left' : 'right' });
      if (options.canViewCost) {
        doc.text('Est. Cost', colX.cost, y + 4.3, { align: 'right' });
      }
      y += 6.5;
    };

    drawTableHeader();

    for (const plan of group.items) {
      const orderQty = options.qtyOverrides[plan.product.id] ?? plan.suggestedOrderQty;
      const lineCost = orderQty * Math.max(0, plan.product.buyingPrice || 0);
      const maxNameW = options.canViewCost ? 86 : 106;
      const nameLines = doc.splitTextToSize(
        plan.product.sku ? `${plan.product.name} (${plan.product.sku})` : plan.product.name,
        maxNameW
      ) as string[];
      const rowHeight = Math.max(7.5, nameLines.length * 3.8 + 3.2);

      if (y + rowHeight > bottomLimit) {
        doc.addPage();
        y = 16;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(51, 65, 85);
        doc.text(`${group.supplierName} (continued)`, marginX, y);
        y += 4;
        drawTableHeader();
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(nameLines, colX.name, y + 4.2);

      doc.setFont('courier', 'normal');
      doc.setFontSize(7.8);
      doc.text(`${plan.currentStock}/${plan.reorderPoint}`, colX.stock, y + 4.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(plan.isOutOfStock ? 185 : 71, plan.isOutOfStock ? 28 : 85, plan.isOutOfStock ? 28 : 105);
      doc.text(formatDaysOfStockLabel(plan.daysOfStock, plan.isOutOfStock).slice(0, 14), colX.pace, y + 4.2);

      doc.setFont('courier', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(String(orderQty), colX.qty, y + 4.2, { align: options.canViewCost ? 'left' : 'right' });

      if (options.canViewCost) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(7.8);
        doc.text(fmtMoney(options.currency, lineCost), colX.cost, y + 4.2, { align: 'right' });
      }

      y += rowHeight;
      doc.setDrawColor(241, 245, 249);
      doc.line(marginX, y, pageWidth - marginX, y);
    }

    y += 6;
  }

  // Footer with page numbers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Generated by SokoPoS  ·  Page ${i} of ${pageCount}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const slug = String(options.branchName || options.businessName || 'store')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  const datePart = new Date().toISOString().slice(0, 10);
  const fileName = `restock-list-${slug || 'store'}-${datePart}.pdf`;

  return { doc, blob, url, fileName };
}
