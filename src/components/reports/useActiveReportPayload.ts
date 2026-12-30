import { useMemo } from 'react';
import {
  Transaction,
  Product,
  Location,
  Cashier,
  Business,
  SuperAdminAuditEntry,
  ShiftSession,
  Supplier,
  AdminActivityEntry,
  SupervisorOverrideAuditEntry,
  Customer,
  InventoryBatch,
} from '../../types';
import {
  AnalyticsDailyRollup,
  DateRange,
  ReportChartFilter,
  ReportChartSpec,
  ReportMeta,
  ReportType,
} from '../../types/reporting';
import {
  calculateSalesReport,
  calculateStockReport,
  calculatePaymentMethodReport,
  calculateTaxVatReport,
  calculateProfitMarginReport,
  calculateShiftTillReport,
  calculateRefundVoidReport,
} from '../../utils/reportCalculations';
import {
  calculateExecutivePLSummary,
  calcTransactionDiscountsTotal,
  toLocalDateKey,
} from '../../utils/biEngine';
import { isTimestampInRange } from '../../utils/dateRangeUtils';
import { ReportPrintData } from './ReportPrintModal';
import { isSuperAdminEmail } from '../../data/initialData';
import {
  redactPiiInText,
  maskEmailAddress,
  maskPhoneNumber,
} from '../../utils/privacyAndKraSecurity';
import { CHART_COLORS, SERIES_PALETTE } from '../charts/MicroCharts';
import {
  applyAuditStructuredFilters,
  buildStructuredAuditRecords,
  DEFAULT_AUDIT_REPORT_FILTERS,
  type AuditReportFilters,
  type StructuredAuditRecord,
} from './AuditLogReportSection';
import type { TenantAuditLogEntry } from '../../types/activity';
import {
  buildExpirySummaryKpis,
  classifyBatchExpiry,
  getTodayDateKey,
  sortBatchesFefo,
} from '../../utils/batchExpiryEngine';

interface UseActiveReportPayloadParams {
  activeReportId: ReportType;
  activeMeta: ReportMeta;
  transactions: Transaction[];
  products: Product[];
  locations: Location[];
  cashiers: Cashier[];
  customers?: Customer[];
  rollups?: AnalyticsDailyRollup[];
  shiftHistory: ShiftSession[];
  suppliers: Supplier[];
  adminActivityLogs: AdminActivityEntry[];
  supervisorOverrideLogs: SupervisorOverrideAuditEntry[];
  auditLogs: SuperAdminAuditEntry[];
  dateRange: DateRange;
  selectedLocationId: string;
  activeBusinessObj: Business;
  activeLocationObj: Location;
  currentUserEmail: string;
  currency: string;
  searchQuery: string;
  activeChartFilter?: ReportChartFilter | null;
  canViewCost?: boolean;
  tenantCloudAuditLogs?: TenantAuditLogEntry[];
  pendingTenantAuditLogs?: TenantAuditLogEntry[];
  auditStructuredFilters?: AuditReportFilters;
  isDemoSession?: boolean;
  inventoryBatches?: InventoryBatch[];
}

export interface ActiveReportResult extends ReportPrintData {
  charts: ReportChartSpec[];
  totalBeforeFilters: number;
}

type RowTagMap = Record<string, string>;

interface InternalReportPayload extends ReportPrintData {
  charts: ReportChartSpec[];
  rowTags: RowTagMap[];
}

function matchesChartFilter(tagMap: RowTagMap | undefined, filter: ReportChartFilter | null | undefined): boolean {
  if (!filter || !tagMap) return true;
  const cellVal = tagMap[filter.key];
  if (cellVal === undefined) return true;
  if (cellVal.includes('|')) {
    return cellVal.split('|').includes(filter.value);
  }
  return cellVal === filter.value;
}

function filterRowsBySearch(
  rows: (string | number | boolean)[][],
  query: string
): (string | number | boolean)[][] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) =>
    row.some((cell) => String(cell).toLowerCase().includes(q))
  );
}

function truncLabel(str: string, max = 16): string {
  const clean = String(str || '').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Lazily computes ONLY the active report payload + interactive charts so changing filters,
 * timeframes, or live transactions does not recompute inactive reports.
 */
export function useActiveReportPayload({
  activeReportId,
  activeMeta,
  transactions,
  products,
  locations,
  cashiers,
  customers = [],
  rollups = [],
  shiftHistory,
  suppliers,
  adminActivityLogs,
  supervisorOverrideLogs,
  auditLogs,
  dateRange,
  selectedLocationId,
  activeBusinessObj,
  activeLocationObj,
  currentUserEmail,
  currency,
  searchQuery,
  activeChartFilter = null,
  canViewCost = true,
  tenantCloudAuditLogs = [],
  pendingTenantAuditLogs = [],
  auditStructuredFilters,
  isDemoSession = false,
  inventoryBatches = [],
}: UseActiveReportPayloadParams): ActiveReportResult {
  const fullReportPayload = useMemo<InternalReportPayload>(() => {
    const generatedBy =
      !currentUserEmail || isSuperAdminEmail(currentUserEmail)
        ? 'support@sokopos.co.ke'
        : currentUserEmail;

    const productMap = new Map<string, Product>();
    for (const p of products) productMap.set(p.id, p);

    switch (activeReportId) {
      case 'sales': {
        const salesData = calculateSalesReport(transactions, dateRange, selectedLocationId);
        const isShortRange =
          dateRange.end.getTime() - dateRange.start.getTime() <= 48 * 60 * 60 * 1000;

        const bucketMap = new Map<string, { label: string; fullLabel: string; revenue: number; orders: number }>();
        const channelMap = new Map<string, { label: string; revenue: number; count: number }>();

        const headers = [
          'Receipt #',
          'Date / Time',
          'Location',
          'Cashier',
          'Items',
          'Payment',
          `Total (${currency})`,
          'Status',
          'Action',
        ];
        const rowTags: RowTagMap[] = [];
        const rows = salesData.transactions.map((tx) => {
          const d = new Date(tx.timestamp);
          const dk = toLocalDateKey(tx.timestamp) || 'unknown';
          const hourStr = `${String(d.getHours()).padStart(2, '0')}:00`;
          const bucketKey = isShortRange ? `${dk}_${hourStr}` : dk;
          const bucketLabel = isShortRange
            ? hourStr
            : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
          const bucketFull = isShortRange ? `${dk} ${hourStr}` : dk;

          const curBucket = bucketMap.get(bucketKey) || {
            label: bucketLabel,
            fullLabel: bucketFull,
            revenue: 0,
            orders: 0,
          };
          curBucket.revenue += tx.total;
          curBucket.orders += 1;
          bucketMap.set(bucketKey, curBucket);

          const payKey = (tx.paymentMethod || 'cash').toLowerCase();
          const payLabel = payKey.replace('_', ' ').toUpperCase();
          const curChan = channelMap.get(payKey) || { label: payLabel, revenue: 0, count: 0 };
          curChan.revenue += tx.total;
          curChan.count += 1;
          channelMap.set(payKey, curChan);

          rowTags.push({ dateBucket: bucketKey, payment: payKey });

          return [
            `#${tx.receiptNumber}`,
            d.toLocaleString(),
            tx.locationName,
            tx.cashierName,
            tx.items.map((i) => `${i.quantity}x ${i.productName}`).join(', '),
            payLabel,
            tx.total.toFixed(2),
            tx.status.toUpperCase(),
            'REPRINT',
          ];
        });

        const trendChartData = Array.from(bucketMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .slice(-24)
          .map(([key, b]) => ({
            id: key,
            label: b.label,
            fullLabel: b.fullLabel,
            primary: Math.round(b.revenue * 100) / 100,
            secondary: b.orders,
            filterValue: key,
            filterLabel: b.fullLabel,
          }));

        const channelChartData = Array.from(channelMap.entries())
          .sort((a, b) => b[1].revenue - a[1].revenue)
          .map(([key, c], idx) => ({
            id: key,
            label: c.label,
            fullLabel: `${c.label} (${c.count} receipts)`,
            primary: Math.round(c.revenue * 100) / 100,
            secondary: c.count,
            color: SERIES_PALETTE[idx % SERIES_PALETTE.length],
            filterValue: key,
            filterLabel: c.label,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Gross Sales',
              value: `${currency} ${salesData.grossSales.toLocaleString()}`,
              sub: `${salesData.orderCount} total orders`,
            },
            {
              label: 'Total Refunds',
              value: `${currency} ${salesData.totalRefunded.toLocaleString()}`,
              sub: 'Returned receipts',
            },
            {
              label: 'Net Realized',
              value: `${currency} ${salesData.netSales.toLocaleString()}`,
              sub: 'Gross minus returns',
            },
            {
              label: 'Avg Order Value',
              value: `${currency} ${salesData.avgOrderValue.toFixed(2)}`,
              sub: `${salesData.totalItemsSold} items sold`,
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'sales-trend',
              title: isShortRange ? 'Hourly Revenue & Orders' : 'Daily Revenue & Orders',
              subtitle: 'Click a bar to filter receipts from that period',
              type: 'composed',
              valueKind: 'currency',
              secondaryKind: 'count',
              primaryLabel: 'Gross Sales',
              secondaryLabel: 'Orders',
              filterKey: 'dateBucket',
              data: trendChartData,
            },
            {
              id: 'sales-payment-mix',
              title: 'Sales by Tender Channel',
              subtitle: 'Click a bar to filter receipts by tender',
              type: 'horizontal_bar',
              valueKind: 'currency',
              secondaryKind: 'count',
              primaryLabel: 'Sales Volume',
              secondaryLabel: 'Orders',
              filterKey: 'payment',
              data: channelChartData,
            },
          ],
        };
      }

      case 'stock': {
        const stockData = calculateStockReport(products, selectedLocationId);
        const headers = [
          'SKU',
          'Product Name',
          'Category',
          'Stock Qty',
          `Cost (${currency})`,
          `Retail (${currency})`,
          `Valuation (${currency})`,
          'Status',
        ];

        const statusCounts: Record<string, { label: string; count: number; color: string }> = {
          'IN STOCK': { label: 'In Stock', count: 0, color: CHART_COLORS.emerald },
          'LOW STOCK': { label: 'Low Stock', count: 0, color: CHART_COLORS.amber },
          'OUT OF STOCK': { label: 'Out of Stock', count: 0, color: CHART_COLORS.rose },
        };
        const catValMap = new Map<string, { cost: number; retail: number; units: number }>();

        const rowTags: RowTagMap[] = [];
        const rows = stockData.items.map((item) => {
          const statusText =
            item.status === 'in_stock'
              ? 'IN STOCK'
              : item.status === 'low_stock'
              ? 'LOW STOCK'
              : 'OUT OF STOCK';
          statusCounts[statusText].count += 1;

          const cat = item.category || 'Uncategorized';
          const curCat = catValMap.get(cat) || { cost: 0, retail: 0, units: 0 };
          curCat.cost += item.valuationCost;
          curCat.retail += item.valuationRetail;
          curCat.units += item.stock;
          catValMap.set(cat, curCat);

          rowTags.push({ status: statusText, category: cat });

          return [
            item.sku,
            item.name,
            cat,
            item.stock,
            canViewCost ? item.buyingPrice.toFixed(2) : '••••',
            item.sellingPrice.toFixed(2),
            item.valuationRetail.toFixed(2),
            statusText,
          ];
        });

        const statusChartData = Object.entries(statusCounts)
          .filter(([, s]) => s.count > 0)
          .map(([key, s]) => ({
            id: key,
            label: s.label,
            fullLabel: `${s.label} SKUs`,
            primary: s.count,
            pct: stockData.totalSkus > 0 ? (s.count / stockData.totalSkus) * 100 : 0,
            color: s.color,
            filterValue: key,
            filterLabel: s.label,
          }));

        const catChartData = Array.from(catValMap.entries())
          .sort((a, b) => b[1].retail - a[1].retail)
          .slice(0, 8)
          .map(([cat, v]) => ({
            id: cat,
            label: truncLabel(cat),
            fullLabel: `${cat} (${v.units.toLocaleString()} units)`,
            primary: canViewCost ? Math.round(v.cost * 100) / 100 : Math.round(v.retail * 100) / 100,
            secondary: canViewCost
              ? Math.round(Math.max(0, v.retail - v.cost) * 100) / 100
              : undefined,
            filterValue: cat,
            filterLabel: cat,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Total Catalog SKUs',
              value: stockData.totalSkus,
              sub: `${stockData.totalUnits.toLocaleString()} units on hand`,
            },
            {
              label: 'Valuation (Cost)',
              value: canViewCost
                ? `${currency} ${stockData.totalValuationCost.toLocaleString()}`
                : 'Restricted',
              sub: 'Acquisition inventory value',
            },
            {
              label: 'Valuation (Retail)',
              value: `${currency} ${stockData.totalValuationRetail.toLocaleString()}`,
              sub: 'Potential retail realization',
            },
            {
              label: 'Reorder Needed',
              value: stockData.totalLowStockCount + stockData.totalOutOfStockCount,
              sub: `${stockData.totalOutOfStockCount} depleted out of stock`,
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'stock-status-donut',
              title: 'Catalog Stock Health',
              subtitle: 'Click a status slice to filter inventory items',
              type: 'donut',
              valueKind: 'count',
              primaryLabel: 'SKUs',
              filterKey: 'status',
              data: statusChartData,
            },
            {
              id: 'stock-category-valuation',
              title: canViewCost
                ? 'Top Categories: Cost vs. Potential Margin'
                : 'Top Categories by Retail Valuation',
              subtitle: 'Click a category bar to filter matching SKUs',
              type: canViewCost ? 'stacked_bar' : 'horizontal_bar',
              valueKind: 'currency',
              primaryLabel: canViewCost ? 'Cost Valuation' : 'Retail Valuation',
              secondaryLabel: canViewCost ? 'Potential Margin' : undefined,
              filterKey: 'category',
              data: catChartData,
            },
          ],
        };
      }

      case 'payment_methods': {
        const paymentData = calculatePaymentMethodReport(transactions, dateRange, selectedLocationId);
        const headers = [
          'Payment Channel',
          'Transaction Count',
          'Share of Volume',
          `Gross Volume (${currency})`,
          `Refunds (${currency})`,
          `Net Volume (${currency})`,
          `Avg Ticket (${currency})`,
        ];
        const rowTags: RowTagMap[] = [];
        const rows = paymentData.methods.map((m) => {
          rowTags.push({ method: m.method });
          return [
            m.name,
            m.transactionCount,
            `${m.percentageOfVolume.toFixed(1)}%`,
            m.volume.toFixed(2),
            m.refundVolume.toFixed(2),
            m.netVolume.toFixed(2),
            m.avgTicket.toFixed(2),
          ];
        });

        const methodColors: Record<string, string> = {
          mpesa: CHART_COLORS.emerald,
          cash: CHART_COLORS.blue,
          card: CHART_COLORS.slate,
          split: CHART_COLORS.amber,
          store_credit: CHART_COLORS.indigo,
          loyalty_points: CHART_COLORS.teal,
        };

        const donutData = paymentData.methods
          .filter((m) => m.volume > 0)
          .map((m) => ({
            id: m.method,
            label: truncLabel(m.name, 18),
            fullLabel: m.name,
            primary: Math.round(m.volume * 100) / 100,
            pct: m.percentageOfVolume,
            color: methodColors[m.method] || CHART_COLORS.slateMuted,
            filterValue: m.method,
            filterLabel: m.name,
          }));

        const avgTicketData = paymentData.methods.map((m) => ({
          id: m.method,
          label: m.method.replace('_', ' ').toUpperCase(),
          fullLabel: m.name,
          primary: Math.round(m.avgTicket * 100) / 100,
          secondary: m.transactionCount,
          filterValue: m.method,
          filterLabel: m.name,
        }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Gross Volume',
              value: `${currency} ${paymentData.totalGrossVolume.toLocaleString()}`,
              sub: `${paymentData.totalTransactions} transactions`,
            },
            {
              label: 'M-Pesa Share',
              value: `${paymentData.methods.find((m) => m.method === 'mpesa')?.percentageOfVolume.toFixed(1) || 0}%`,
              sub: 'Direct mobile money',
            },
            {
              label: 'Cash Drawer',
              value: `${currency} ${(paymentData.methods.find((m) => m.method === 'cash')?.volume || 0).toLocaleString()}`,
              sub: 'Physical counter tender',
            },
            {
              label: 'Card Terminals',
              value: `${currency} ${(paymentData.methods.find((m) => m.method === 'card')?.volume || 0).toLocaleString()}`,
              sub: 'POS card transactions',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'payment-share-donut',
              title: 'Tender Volume Distribution',
              subtitle: 'Click a channel slice to isolate its reconciliation row',
              type: 'donut',
              valueKind: 'currency',
              primaryLabel: 'Gross Volume',
              filterKey: 'method',
              data: donutData,
            },
            {
              id: 'payment-avg-ticket',
              title: 'Average Ticket & Order Count by Tender',
              subtitle: 'Compare basket sizes across payment methods',
              type: 'composed',
              valueKind: 'currency',
              secondaryKind: 'count',
              primaryLabel: 'Avg Ticket',
              secondaryLabel: 'Tx Count',
              filterKey: 'method',
              data: avgTicketData,
            },
          ],
        };
      }

      case 'tax_vat': {
        const taxData = calculateTaxVatReport(transactions, products, dateRange, selectedLocationId);
        const headers = [
          'Category',
          'VAT Rate',
          `Taxable Sales (${currency})`,
          `VAT Collected (${currency})`,
        ];
        const rowTags: RowTagMap[] = [];
        const rows = taxData.categoryTaxBreakdown.map((cat) => {
          const bracket = cat.taxRatePercent > 0 ? 'standard' : 'zero';
          rowTags.push({ taxBracket: bracket, category: cat.category });
          return [
            cat.category,
            `${cat.taxRatePercent.toFixed(0)}%`,
            cat.salesVolume.toFixed(2),
            cat.taxCollected.toFixed(2),
          ];
        });

        const taxMixData = [
          {
            id: 'standard',
            label: 'Standard VAT (16%)',
            fullLabel: 'Standard Taxable Sales',
            primary: Math.round(taxData.totalTaxableSales * 100) / 100,
            color: CHART_COLORS.blue,
            filterValue: 'standard',
            filterLabel: 'Standard VAT Bracket',
          },
          {
            id: 'zero',
            label: 'Zero-Rated / Exempt',
            fullLabel: 'Zero-Rated & Exempt Sales',
            primary: Math.round(taxData.totalZeroRatedSales * 100) / 100,
            color: CHART_COLORS.emerald,
            filterValue: 'zero',
            filterLabel: 'Zero-Rated / Exempt',
          },
        ].filter((d) => d.primary > 0);

        const catVatData = [...taxData.categoryTaxBreakdown]
          .sort((a, b) => b.taxCollected - a.taxCollected)
          .slice(0, 8)
          .map((cat) => ({
            id: cat.category,
            label: truncLabel(cat.category),
            fullLabel: `${cat.category} (${cat.taxRatePercent.toFixed(0)}% VAT)`,
            primary: Math.round(cat.taxCollected * 100) / 100,
            secondary: Math.round(cat.salesVolume * 100) / 100,
            filterValue: cat.category,
            filterLabel: cat.category,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Total VAT Collected',
              value: `${currency} ${taxData.totalVatCollected.toLocaleString()}`,
              sub: `Effective: ${taxData.effectiveTaxRate.toFixed(1)}%`,
            },
            {
              label: 'Taxable Sales (16%)',
              value: `${currency} ${taxData.totalTaxableSales.toLocaleString()}`,
              sub: 'Standard VAT bracket',
            },
            {
              label: 'Zero-Rated / Exempt',
              value: `${currency} ${taxData.totalZeroRatedSales.toLocaleString()}`,
              sub: '0% tax produce/exempt',
            },
            {
              label: 'Net Sales Excl. Tax',
              value: `${currency} ${taxData.totalNetExclusive.toLocaleString()}`,
              sub: 'KRA net remittance base',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'tax-bracket-donut',
              title: 'Taxable vs. Zero-Rated Split',
              subtitle: 'Click bracket to filter categories by tax rate',
              type: 'donut',
              valueKind: 'currency',
              primaryLabel: 'Sales Volume',
              filterKey: 'taxBracket',
              data: taxMixData,
            },
            {
              id: 'tax-by-category',
              title: 'VAT Collected by Category',
              subtitle: 'Click a category bar to filter KRA tax breakdown',
              type: 'horizontal_bar',
              valueKind: 'currency',
              primaryLabel: 'VAT Collected',
              filterKey: 'category',
              data: catVatData,
            },
          ],
        };
      }

      case 'profit_margin': {
        const profitData = calculateProfitMarginReport(transactions, products, dateRange, selectedLocationId);
        const headers = [
          'Product / Category',
          'Units Sold',
          `Revenue (${currency})`,
          `COGS (${currency})`,
          `Gross Profit (${currency})`,
          'Gross Margin %',
        ];
        const rowTags: RowTagMap[] = [];
        const rows = profitData.productMargins.map((p) => {
          rowTags.push({ product: p.productId, category: p.category });
          return [
            p.name,
            p.unitsSold,
            p.revenue.toFixed(2),
            canViewCost ? p.cogs.toFixed(2) : '••••',
            canViewCost ? p.grossProfit.toFixed(2) : '••••',
            canViewCost ? `${p.marginPercent.toFixed(1)}%` : 'Restricted',
          ];
        });

        const topProductsChart = profitData.productMargins.slice(0, 8).map((p) => ({
          id: p.productId,
          label: truncLabel(p.name, 14),
          fullLabel: `${p.name} (${p.category})`,
          primary: Math.round(p.cogs * 100) / 100,
          secondary: Math.round(Math.max(0, p.grossProfit) * 100) / 100,
          filterValue: p.productId,
          filterLabel: p.name,
        }));

        const catMarginsChart = [...profitData.categoryMargins]
          .sort((a, b) => b.grossProfit - a.grossProfit)
          .slice(0, 8)
          .map((c) => ({
            id: c.category,
            label: truncLabel(c.category),
            fullLabel: `${c.category} · GP ${currency} ${c.grossProfit.toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
            primary: Math.round(c.marginPercent * 10) / 10,
            color:
              c.marginPercent >= 25
                ? CHART_COLORS.emerald
                : c.marginPercent >= 12
                ? CHART_COLORS.amber
                : CHART_COLORS.rose,
            filterValue: c.category,
            filterLabel: c.category,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Total Gross Profit',
              value: canViewCost
                ? `${currency} ${profitData.totalGrossProfit.toLocaleString()}`
                : 'Restricted',
              sub: 'Revenue minus COGS',
            },
            {
              label: 'Overall Gross Margin',
              value: canViewCost ? `${profitData.overallGrossMargin.toFixed(1)}%` : 'Restricted',
              sub: 'Weighted average margin',
            },
            {
              label: 'Gross Revenue',
              value: `${currency} ${profitData.totalRevenue.toLocaleString()}`,
              sub: 'Total item sales',
            },
            {
              label: 'Total COGS',
              value: canViewCost ? `${currency} ${profitData.totalCogs.toLocaleString()}` : 'Restricted',
              sub: 'Product acquisition costs',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'profit-top-cogs-gp',
              title: 'Top Products: COGS vs. Gross Profit',
              subtitle: 'Click a bar to isolate that SKU in the table',
              type: 'stacked_bar',
              valueKind: 'currency',
              primaryLabel: 'COGS',
              secondaryLabel: 'Gross Profit',
              filterKey: 'product',
              costRestricted: !canViewCost,
              data: topProductsChart,
            },
            {
              id: 'profit-category-margin',
              title: 'Category Gross Margin %',
              subtitle: 'Click a category bar to filter its products below',
              type: 'horizontal_bar',
              valueKind: 'percent',
              primaryLabel: 'Gross Margin %',
              filterKey: 'category',
              costRestricted: !canViewCost,
              referenceLineValue: Math.round(profitData.overallGrossMargin * 10) / 10,
              referenceLineLabel: 'Avg',
              data: catMarginsChart,
            },
          ],
        };
      }

      case 'shift_till': {
        const shiftData = calculateShiftTillReport(
          transactions,
          cashiers,
          dateRange,
          selectedLocationId,
          shiftHistory
        );
        const headers = [
          'Shift / Operator',
          'Shift Opened',
          'Orders',
          `Drawer Expenses (${currency})`,
          `Safe Drops (${currency})`,
          `Total Sales (${currency})`,
        ];
        const rowTags: RowTagMap[] = [];
        const operatorTotals = new Map<string, { sales: number; orders: number }>();

        const rows =
          shiftData.recentShifts && shiftData.recentShifts.length > 0
            ? shiftData.recentShifts.map((s) => {
                const op = s.cashierName || 'Operator';
                const cur = operatorTotals.get(op) || { sales: 0, orders: 0 };
                cur.sales += s.totalSales;
                cur.orders += s.transactionCount;
                operatorTotals.set(op, cur);
                rowTags.push({ operator: op });
                return [
                  `${s.shiftNumber} • ${op}`,
                  new Date(s.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  s.transactionCount,
                  s.expenses.reduce((sum, e) => sum + e.amount, 0).toFixed(2),
                  s.cashDrops.reduce((sum, d) => sum + d.amount, 0).toFixed(2),
                  s.totalSales.toFixed(2),
                ];
              })
            : shiftData.cashierShifts.map((c) => {
                const op = c.cashierName || 'Operator';
                const cur = operatorTotals.get(op) || { sales: 0, orders: 0 };
                cur.sales += c.totalHandled;
                cur.orders += c.transactionCount;
                operatorTotals.set(op, cur);
                rowTags.push({ operator: op });
                return [
                  op,
                  new Date(c.shiftStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  c.transactionCount,
                  '0.00',
                  '0.00',
                  c.totalHandled.toFixed(2),
                ];
              });

        const drawerReconData = [
          {
            id: 'float',
            label: 'Opening Float',
            primary: Math.round(shiftData.openingFloat * 100) / 100,
            color: CHART_COLORS.slate,
          },
          {
            id: 'cash_in',
            label: 'Cash Sales',
            primary: Math.round(shiftData.cashSalesTendered * 100) / 100,
            color: CHART_COLORS.emerald,
          },
          {
            id: 'outflows',
            label: 'Exp & Drops',
            primary:
              Math.round((shiftData.drawerExpensesTotal + shiftData.cashDropsTotal + shiftData.cashRefundsGiven) * 100) /
              100,
            color: CHART_COLORS.amber,
          },
          {
            id: 'expected',
            label: 'Expected Cash',
            primary: Math.round(shiftData.expectedCashInDrawer * 100) / 100,
            color: CHART_COLORS.blue,
          },
        ];

        const operatorChartData = Array.from(operatorTotals.entries())
          .sort((a, b) => b[1].sales - a[1].sales)
          .map(([op, d]) => ({
            id: op,
            label: truncLabel(op, 15),
            fullLabel: `${op} (${d.orders} orders)`,
            primary: Math.round(d.sales * 100) / 100,
            secondary: d.orders,
            filterValue: op,
            filterLabel: op,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Expected Drawer Cash',
              value: `${currency} ${shiftData.expectedCashInDrawer.toLocaleString()}`,
              sub: `Opening float: ${currency} ${shiftData.openingFloat.toLocaleString()}`,
            },
            {
              label: 'Cash Tendered',
              value: `${currency} ${shiftData.cashSalesTendered.toLocaleString()}`,
              sub: `Cash refunds: -${currency} ${shiftData.cashRefundsGiven.toLocaleString()}`,
            },
            {
              label: 'Petty Cash & Safe Drops',
              value: `${currency} ${(shiftData.drawerExpensesTotal + shiftData.cashDropsTotal).toLocaleString()}`,
              sub: `Exp: -${currency} ${shiftData.drawerExpensesTotal.toLocaleString()} | Drops: -${currency} ${shiftData.cashDropsTotal.toLocaleString()}`,
            },
            {
              label: 'Audited Drawer Variance',
              value: `${currency} ${shiftData.variance.toFixed(2)}`,
              sub:
                Math.abs(shiftData.variance) < 0.01
                  ? 'Audit verified balanced'
                  : 'Variance discrepancy detected',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'shift-drawer-reconciliation',
              title: 'Cash Drawer Reconciliation Bridge',
              subtitle: 'Opening float, cash inflows, deductions, and expected closing balance',
              type: 'bar',
              valueKind: 'currency',
              primaryLabel: 'Amount',
              filterKey: 'drawerStep',
              data: drawerReconData,
            },
            {
              id: 'shift-operator-sales',
              title: 'Shift Sales by Operator',
              subtitle: 'Click an operator bar to filter their shifts',
              type: 'horizontal_bar',
              valueKind: 'currency',
              secondaryKind: 'count',
              primaryLabel: 'Shift Sales',
              secondaryLabel: 'Orders',
              filterKey: 'operator',
              data: operatorChartData,
            },
          ],
        };
      }

      case 'refund_void': {
        const refundData = calculateRefundVoidReport(transactions, dateRange, selectedLocationId);
        const headers = [
          'Receipt #',
          'Timestamp',
          'Cashier',
          'Returned Items',
          `Refund Amount (${currency})`,
          'Return Reason',
          'Action',
        ];
        const rowTags: RowTagMap[] = [];
        const dateBucketMap = new Map<string, { label: string; amount: number; count: number }>();

        const rows = refundData.itemizedRefunds.map((r) => {
          const dk = toLocalDateKey(r.timestamp) || 'unknown';
          const dLabel = new Date(r.timestamp).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
          });
          const curDay = dateBucketMap.get(dk) || { label: dLabel, amount: 0, count: 0 };
          curDay.amount += r.amount;
          curDay.count += 1;
          dateBucketMap.set(dk, curDay);

          rowTags.push({ reason: r.reason, dateBucket: dk });
          return [
            `#${r.receiptNumber}`,
            new Date(r.timestamp).toLocaleString(),
            r.cashierName,
            r.productName,
            r.amount.toFixed(2),
            r.reason,
            'REPRINT',
          ];
        });

        const reasonChartData = [...refundData.reasonBreakdown]
          .sort((a, b) => b.amount - a.amount)
          .map((rb, idx) => ({
            id: rb.reason,
            label: truncLabel(rb.reason, 18),
            fullLabel: `${rb.reason} (${rb.count} returns)`,
            primary: Math.round(rb.amount * 100) / 100,
            secondary: rb.count,
            color: idx === 0 ? CHART_COLORS.rose : CHART_COLORS.amber,
            filterValue: rb.reason,
            filterLabel: rb.reason,
          }));

        const trendData = Array.from(dateBucketMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([dk, v]) => ({
            id: dk,
            label: v.label,
            fullLabel: `${dk} (${v.count} returns)`,
            primary: Math.round(v.amount * 100) / 100,
            secondary: v.count,
            color: CHART_COLORS.rose,
            filterValue: dk,
            filterLabel: dk,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Total Refunded',
              value: `${currency} ${refundData.totalRefundAmount.toLocaleString()}`,
              sub: `${refundData.totalRefundTransactions} refunded orders`,
            },
            {
              label: 'Return Rate',
              value: `${refundData.refundRatePercent.toFixed(1)}%`,
              sub: '% of gross sales revenue',
            },
            {
              label: 'Primary Return Reason',
              value: refundData.reasonBreakdown[0]?.reason || 'None Recorded',
              sub: `${refundData.reasonBreakdown[0]?.count || 0} occurrences`,
            },
            {
              label: 'Inventory Restocked',
              value: 'Restocked',
              sub: 'Audited back into catalog',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'refund-reason-breakdown',
              title: 'Refund Value by Return Reason',
              subtitle: 'Click a reason bar to isolate matching return receipts',
              type: 'horizontal_bar',
              valueKind: 'currency',
              primaryLabel: 'Refunded Amount',
              filterKey: 'reason',
              emptyMessage: 'Zero refunds or voids recorded in this window.',
              data: reasonChartData,
            },
            {
              id: 'refund-daily-trend',
              title: 'Daily Return Volume',
              subtitle: 'Click a day bar to inspect itemized returns from that day',
              type: 'bar',
              valueKind: 'currency',
              primaryLabel: 'Refund Amount',
              filterKey: 'dateBucket',
              emptyMessage: 'No refund dates in selected range.',
              data: trendData,
            },
          ],
        };
      }

      case 'customer': {
        const headers = [
          'Customer Name / Identifier',
          'Total Visits',
          `Spend (${currency})`,
          'Favorite Category',
          'Last Visit',
        ];

        const inRangeTxs = transactions.filter((tx) => {
          if (selectedLocationId !== 'all' && tx.locationId !== selectedLocationId) return false;
          return isTimestampInRange(tx.timestamp, dateRange);
        });

        type CustStat = {
          id: string;
          displayName: string;
          visits: number;
          spend: number;
          catSpend: Map<string, number>;
          lastVisitMs: number;
          favCategory: string;
        };

        const custMap = new Map<string, CustStat>();
        for (const tx of inRangeTxs) {
          if (!tx.customerId && !tx.customerPhone && !tx.customerName) continue;
          const key = tx.customerId || tx.customerPhone || tx.customerName || 'walk-in';
          const linkedCust = customers.find(
            (c) => c.id === tx.customerId || (tx.customerPhone && c.phone === tx.customerPhone)
          );
          const phoneLabel = tx.customerPhone || linkedCust?.phone || '';
          const nameLabel = tx.customerName || linkedCust?.name || 'Customer';
          const display = phoneLabel ? `${maskPhoneNumber(phoneLabel)} (${nameLabel})` : nameLabel;

          const cur = custMap.get(key) || {
            id: key,
            displayName: display,
            visits: 0,
            spend: 0,
            catSpend: new Map<string, number>(),
            lastVisitMs: 0,
            favCategory: 'General Retail',
          };
          cur.visits += 1;
          cur.spend += Math.max(0, tx.total - (tx.totalRefunded || 0));
          const tsMs = new Date(tx.timestamp).getTime();
          if (tsMs > cur.lastVisitMs) cur.lastVisitMs = tsMs;

          for (const it of tx.items || []) {
            const cat = productMap.get(it.productId)?.category || 'General Retail';
            cur.catSpend.set(cat, (cur.catSpend.get(cat) || 0) + it.unitPrice * it.quantity);
          }
          custMap.set(key, cur);
        }

        // Fall back to CRM customer directory records when no range receipts carry customer tags
        if (custMap.size === 0 && customers.length > 0) {
          for (const c of customers) {
            if (c.isAnonymized) continue;
            const favCat = c.tags?.[0] || 'Loyalty Member';
            custMap.set(c.id, {
              id: c.id,
              displayName: c.phone ? `${maskPhoneNumber(c.phone)} (${c.name})` : c.name,
              visits: c.visitCount || 0,
              spend: c.totalSpent || 0,
              catSpend: new Map([[favCat, c.totalSpent || 0]]),
              lastVisitMs: new Date(c.lastVisitAt || c.createdAt).getTime(),
              favCategory: favCat,
            });
          }
        }

        const custList = Array.from(custMap.values())
          .map((c) => {
            let bestCat = c.favCategory;
            let bestVal = -1;
            for (const [cat, amt] of c.catSpend.entries()) {
              if (amt > bestVal) {
                bestVal = amt;
                bestCat = cat;
              }
            }
            return { ...c, favCategory: bestCat };
          })
          .sort((a, b) => b.spend - a.spend);

        const rowTags: RowTagMap[] = [];
        const catBreakdown = new Map<string, number>();

        const rows = custList.map((c) => {
          catBreakdown.set(c.favCategory, (catBreakdown.get(c.favCategory) || 0) + c.spend);
          rowTags.push({ customer: c.id, category: c.favCategory });
          return [
            c.displayName,
            c.visits,
            c.spend.toFixed(2),
            c.favCategory,
            c.lastVisitMs > 0 ? new Date(c.lastVisitMs).toLocaleDateString() : '—',
          ];
        });

        const totalCustSpend = custList.reduce((s, c) => s + c.spend, 0);
        const repeatCount = custList.filter((c) => c.visits >= 2).length;
        const repeatRate = custList.length > 0 ? (repeatCount / custList.length) * 100 : 0;
        const avgLtv = custList.length > 0 ? totalCustSpend / custList.length : 0;
        const topCust = custList[0];

        const topCustChart = custList.slice(0, 8).map((c) => ({
          id: c.id,
          label: truncLabel(c.displayName.replace(/^\+?\d+\s*/, ''), 16),
          fullLabel: `${c.displayName} (${c.visits} visits)`,
          primary: Math.round(c.spend * 100) / 100,
          secondary: c.visits,
          filterValue: c.id,
          filterLabel: c.displayName,
        }));

        const catDonutData = Array.from(catBreakdown.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([cat, amt], idx) => ({
            id: cat,
            label: truncLabel(cat, 16),
            fullLabel: cat,
            primary: Math.round(amt * 100) / 100,
            color: SERIES_PALETTE[idx % SERIES_PALETTE.length],
            filterValue: cat,
            filterLabel: cat,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Identified Customers',
              value: custList.length,
              sub: `${repeatCount} repeat buyers (2+ visits)`,
            },
            {
              label: 'Repeat Purchase Rate',
              value: `${repeatRate.toFixed(1)}%`,
              sub: 'Customers with 2+ orders',
            },
            {
              label: 'Avg Customer Spend',
              value: `${currency} ${avgLtv.toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
              sub: 'Tracked customer average',
            },
            {
              label: 'Top Customer Spend',
              value: `${currency} ${(topCust?.spend || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
              sub: topCust ? `${topCust.visits} total store orders` : 'No attached customer yet',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'customer-top-spend',
              title: 'Top Customers by Spend',
              subtitle: 'Click a bar to focus that customer record',
              type: 'horizontal_bar',
              valueKind: 'currency',
              primaryLabel: 'Customer Spend',
              filterKey: 'customer',
              emptyMessage: 'Attach customers at checkout to populate customer spend charts.',
              data: topCustChart,
            },
            {
              id: 'customer-category-affinity',
              title: 'Spend by Favorite Category',
              subtitle: 'Click a category slice to filter matching buyers',
              type: 'donut',
              valueKind: 'currency',
              primaryLabel: 'Customer Spend',
              filterKey: 'category',
              emptyMessage: 'No customer category affinity data yet.',
              data: catDonutData,
            },
          ],
        };
      }

      case 'staff_performance': {
        const headers = [
          'Cashier Name',
          'Employee Code',
          'Role',
          'Orders Completed',
          `Total Sales (${currency})`,
          `Avg Ticket (${currency})`,
          'Voids / Refunds',
        ];
        const inRangeTxs = transactions.filter((tx) => {
          if (selectedLocationId !== 'all' && tx.locationId !== selectedLocationId) return false;
          return isTimestampInRange(tx.timestamp, dateRange);
        });

        const rowTags: RowTagMap[] = [];
        const computedStaff = cashiers.map((c) => {
          const cashTxs = inRangeTxs.filter((t) => t.cashierId === c.id);
          const totalRev = cashTxs.reduce((s, t) => s + t.total, 0);
          const count = cashTxs.length;
          const voidsCount = cashTxs.filter(
            (t) => t.status === 'refunded' || t.status === 'partially_refunded'
          ).length;
          return {
            id: c.id,
            name: c.name,
            code: c.code,
            role: c.role.toUpperCase(),
            count,
            rev: totalRev,
            avgTicket: count > 0 ? totalRev / count : 0,
            voidsCount,
          };
        });
        computedStaff.sort((a, b) => b.rev - a.rev);

        const rows = computedStaff.map((s) => {
          rowTags.push({ cashier: s.id });
          return [
            s.name,
            s.code,
            s.role,
            s.count,
            s.rev.toFixed(2),
            s.avgTicket.toFixed(2),
            s.voidsCount,
          ];
        });

        const topStaff = computedStaff[0];
        const totalStaffVoids = computedStaff.reduce((sum, s) => sum + s.voidsCount, 0);
        const totalOrders = computedStaff.reduce((sum, s) => sum + s.count, 0);

        const throughputChart = computedStaff.slice(0, 8).map((s) => ({
          id: s.id,
          label: truncLabel(s.name, 14),
          fullLabel: `${s.name} (${s.role})`,
          primary: Math.round(s.rev * 100) / 100,
          secondary: s.count,
          filterValue: s.id,
          filterLabel: s.name,
        }));

        const ticketVoidChart = computedStaff.slice(0, 8).map((s) => ({
          id: s.id,
          label: truncLabel(s.name, 14),
          fullLabel: `${s.name} · Avg Ticket ${currency} ${s.avgTicket.toFixed(0)}`,
          primary: Math.round(s.avgTicket * 100) / 100,
          secondary: s.voidsCount,
          filterValue: s.id,
          filterLabel: s.name,
        }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            { label: 'Active Staff', value: cashiers.length, sub: `${totalOrders} orders processed` },
            {
              label: 'Top Producer',
              value: topStaff?.name || 'Staff',
              sub: `${currency} ${(topStaff?.rev || 0).toLocaleString()} throughput`,
            },
            {
              label: 'Team Avg Ticket',
              value: `${currency} ${
                totalOrders > 0
                  ? (computedStaff.reduce((s, r) => s + r.rev, 0) / totalOrders).toFixed(2)
                  : '0.00'
              }`,
              sub: 'Per completed checkout',
            },
            {
              label: 'Refunded / Voided Orders',
              value: totalStaffVoids,
              sub: 'Supervisor-audited returns',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'staff-sales-throughput',
              title: 'Sales Volume & Orders by Cashier',
              subtitle: 'Click a cashier bar to isolate their performance row',
              type: 'composed',
              valueKind: 'currency',
              secondaryKind: 'count',
              primaryLabel: 'Sales Volume',
              secondaryLabel: 'Orders',
              filterKey: 'cashier',
              data: throughputChart,
            },
            {
              id: 'staff-ticket-voids',
              title: 'Average Ticket vs. Refunds by Cashier',
              subtitle: 'Click a bar to filter that staff member',
              type: 'composed',
              valueKind: 'currency',
              secondaryKind: 'count',
              primaryLabel: 'Avg Ticket',
              secondaryLabel: 'Returns/Voids',
              filterKey: 'cashier',
              data: ticketVoidChart,
            },
          ],
        };
      }

      case 'discount_promo': {
        const headers = [
          'Discount Type / Reason',
          'Times Applied',
          `Total Discount Given (${currency})`,
          `Associated Sales (${currency})`,
          'Effective Discount Rate',
        ];
        const inRangeTxs = transactions.filter((tx) => {
          if (selectedLocationId !== 'all' && tx.locationId !== selectedLocationId) return false;
          return isTimestampInRange(tx.timestamp, dateRange);
        });

        const discBuckets = new Map<
          string,
          { count: number; discountGiven: number; associatedSales: number }
        >();

        let totalGrossInScope = 0;
        let discountedOrdersCount = 0;

        for (const tx of inRangeTxs) {
          totalGrossInScope += tx.total + calcTransactionDiscountsTotal(tx);
          const txDisc = calcTransactionDiscountsTotal(tx);
          if (txDisc <= 0) continue;
          discountedOrdersCount += 1;

          const reasonFromItems = (tx.items || []).find((i) => i.discountReason)?.discountReason;
          const hasFlat = (tx.items || []).some((i) => i.discountType === 'flat' && (i.discountAmount || 0) > 0);
          const label =
            reasonFromItems ||
            (tx.overrideType === 'discount'
              ? 'Supervisor Discount Override'
              : (tx.loyaltyPointsRedeemed || 0) > 0
              ? 'Loyalty Points Redemption'
              : hasFlat
              ? 'Flat Register Markdown'
              : 'Percentage Line Discount');

          const cur = discBuckets.get(label) || { count: 0, discountGiven: 0, associatedSales: 0 };
          cur.count += 1;
          cur.discountGiven += txDisc;
          cur.associatedSales += tx.total;
          discBuckets.set(label, cur);
        }

        const bucketEntries = Array.from(discBuckets.entries()).sort(
          (a, b) => b[1].discountGiven - a[1].discountGiven
        );

        const rowTags: RowTagMap[] = [];
        const rows = bucketEntries.map(([label, d]) => {
          const base = d.associatedSales + d.discountGiven;
          const effRate = base > 0 ? (d.discountGiven / base) * 100 : 0;
          rowTags.push({ discountType: label });
          return [
            label,
            d.count,
            d.discountGiven.toFixed(2),
            d.associatedSales.toFixed(2),
            `${effRate.toFixed(1)}%`,
          ];
        });

        const totalDiscountsGiven = bucketEntries.reduce((s, [, d]) => s + d.discountGiven, 0);
        const marginImpactPct =
          totalGrossInScope > 0 ? (totalDiscountsGiven / totalGrossInScope) * 100 : 0;
        const discountedSharePct =
          inRangeTxs.length > 0 ? (discountedOrdersCount / inRangeTxs.length) * 100 : 0;

        const discChartData = bucketEntries.map(([label, d], idx) => ({
          id: label,
          label: truncLabel(label, 18),
          fullLabel: `${label} (${d.count}x)`,
          primary: Math.round(d.discountGiven * 100) / 100,
          secondary: Math.round(d.associatedSales * 100) / 100,
          color: SERIES_PALETTE[idx % SERIES_PALETTE.length],
          filterValue: label,
          filterLabel: label,
        }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Total Markdowns Given',
              value: `${currency} ${totalDiscountsGiven.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
              sub: 'Discounts applied across sales',
            },
            {
              label: 'Impact on Gross Revenue',
              value: `-${marginImpactPct.toFixed(2)}%`,
              sub: 'Share of gross basket value',
            },
            {
              label: 'Sales with Discount',
              value: `${discountedOrdersCount} orders`,
              sub: `${discountedSharePct.toFixed(1)}% of total volume`,
            },
            {
              label: 'Primary Discount Driver',
              value: bucketEntries[0]?.[0] || 'None',
              sub: bucketEntries[0] ? `${bucketEntries[0][1].count} applications` : '0 discounts recorded',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'discount-by-type',
              title: 'Markdown Value by Discount Type',
              subtitle: 'Click a bar to isolate matching discount category',
              type: 'horizontal_bar',
              valueKind: 'currency',
              primaryLabel: 'Discount Given',
              filterKey: 'discountType',
              emptyMessage: 'Zero register discounts granted in this period.',
              data: discChartData,
            },
            {
              id: 'discount-vs-associated',
              title: 'Discount Cost vs. Associated Revenue',
              subtitle: 'Compare markdown spend against checkout value',
              type: 'stacked_bar',
              valueKind: 'currency',
              primaryLabel: 'Discount Given',
              secondaryLabel: 'Associated Sales',
              filterKey: 'discountType',
              emptyMessage: 'No discounted checkouts in selected range.',
              data: discChartData,
            },
          ],
        };
      }

      case 'low_stock_reorder': {
        const stockData = calculateStockReport(products, selectedLocationId);
        const headers = [
          'SKU',
          'Product Name',
          'Category',
          'Current Stock',
          'Reorder Point',
          'Suggested PO Qty',
          'Depletion Urgency',
        ];
        const lowItems = stockData.items
          .filter((i) => i.stock <= i.reorderPoint)
          .sort((a, b) => a.stock - b.stock);

        const catReplenishCost = new Map<string, number>();
        const rowTags: RowTagMap[] = [];
        let totalPoCost = 0;

        const rows = lowItems.map((i) => {
          const suggestedQty = Math.max(10, i.reorderPoint * 2 - i.stock);
          const estCost = suggestedQty * (i.buyingPrice || 0);
          totalPoCost += estCost;
          const cat = i.category || 'Uncategorized';
          catReplenishCost.set(cat, (catReplenishCost.get(cat) || 0) + estCost);
          rowTags.push({ sku: i.sku, category: cat });

          const urgency = i.stock <= 0 ? 'Depleted (Out of Stock)' : 'Below Reorder Point';
          return [
            i.sku,
            i.name,
            cat,
            i.stock,
            i.reorderPoint,
            suggestedQty,
            urgency,
          ];
        });

        const gapChartData = lowItems.slice(0, 8).map((i) => ({
          id: i.sku,
          label: truncLabel(i.name, 14),
          fullLabel: `${i.name} (${i.sku})`,
          primary: i.stock,
          secondary: i.reorderPoint,
          filterValue: i.sku,
          filterLabel: i.name,
        }));

        const catCostChartData = Array.from(catReplenishCost.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([cat, cost]) => ({
            id: cat,
            label: truncLabel(cat),
            fullLabel: cat,
            primary: Math.round(cost * 100) / 100,
            filterValue: cat,
            filterLabel: cat,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            { label: 'SKUs Below Reorder', value: lowItems.length, sub: 'Immediate stock-out risk' },
            {
              label: 'Out of Stock Now',
              value: lowItems.filter((i) => i.stock <= 0).length,
              sub: 'Zero units available',
            },
            {
              label: 'Est. Replenishment Cost',
              value: canViewCost
                ? `${currency} ${totalPoCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                : 'Restricted',
              sub: 'Recommended PO total',
            },
            {
              label: 'Catalog Coverage',
              value: `${stockData.totalSkus > 0 ? (((stockData.totalSkus - lowItems.length) / stockData.totalSkus) * 100).toFixed(0) : 100}%`,
              sub: 'SKUs adequately stocked',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'low-stock-gap',
              title: 'Current Stock vs. Reorder Threshold',
              subtitle: 'Click a SKU bar to isolate that item in the reorder list',
              type: 'bar',
              valueKind: 'count',
              primaryLabel: 'Current Stock',
              secondaryLabel: 'Reorder Point',
              filterKey: 'sku',
              emptyMessage: 'All catalog SKUs are above their reorder points.',
              data: gapChartData,
            },
            {
              id: 'low-stock-po-cost',
              title: 'Est. Replenishment Cost by Category',
              subtitle: 'Click a category bar to filter urgent PO items',
              type: 'horizontal_bar',
              valueKind: 'currency',
              primaryLabel: 'Est. PO Cost',
              filterKey: 'category',
              costRestricted: !canViewCost,
              emptyMessage: 'No replenishment spend required.',
              data: catCostChartData,
            },
          ],
        };
      }

      case 'product_performance': {
        const profitData = calculateProfitMarginReport(transactions, products, dateRange, selectedLocationId);
        const headers = [
          'Product Name',
          'SKU',
          'Category',
          'Units Sold',
          `Gross Revenue (${currency})`,
          `Gross Profit (${currency})`,
          'Velocity Tier',
        ];
        const tierCounts: Record<string, { label: string; revenue: number; count: number; color: string }> = {
          'A (Fast Mover)': { label: 'Tier A · Fast Mover', revenue: 0, count: 0, color: CHART_COLORS.emerald },
          'B (Consistent)': { label: 'Tier B · Consistent', revenue: 0, count: 0, color: CHART_COLORS.blue },
          'C (Slow Mover)': { label: 'Tier C · Slow Mover', revenue: 0, count: 0, color: CHART_COLORS.amber },
        };
        const rowTags: RowTagMap[] = [];

        const rows = profitData.productMargins.map((p, idx) => {
          const tier = idx < 3 ? 'A (Fast Mover)' : idx < 8 ? 'B (Consistent)' : 'C (Slow Mover)';
          tierCounts[tier].revenue += p.revenue;
          tierCounts[tier].count += 1;
          rowTags.push({ tier, sku: p.productId, category: p.category });

          return [
            p.name,
            p.productId.slice(-8),
            p.category,
            p.unitsSold,
            p.revenue.toFixed(2),
            canViewCost ? p.grossProfit.toFixed(2) : '••••',
            tier,
          ];
        });

        const topUnitProd = [...profitData.productMargins].sort((a, b) => b.unitsSold - a.unitsSold)[0];
        const highestMarginProd = [...profitData.productMargins].sort(
          (a, b) => b.marginPercent - a.marginPercent
        )[0];

        const abcDonutData = Object.entries(tierCounts)
          .filter(([, t]) => t.count > 0)
          .map(([key, t]) => ({
            id: key,
            label: t.label,
            fullLabel: `${t.label} (${t.count} SKUs)`,
            primary: Math.round(t.revenue * 100) / 100,
            color: t.color,
            filterValue: key,
            filterLabel: t.label,
          }));

        const topSkusChart = profitData.productMargins.slice(0, 8).map((p) => ({
          id: p.productId,
          label: truncLabel(p.name, 14),
          fullLabel: `${p.name} (${p.unitsSold} units)`,
          primary: Math.round(p.revenue * 100) / 100,
          secondary: canViewCost ? Math.round(p.grossProfit * 100) / 100 : undefined,
          filterValue: p.productId,
          filterLabel: p.name,
        }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Top Grosser',
              value: profitData.productMargins[0]?.name || 'No Sales Yet',
              sub: `${currency} ${(profitData.productMargins[0]?.revenue || 0).toLocaleString()} revenue`,
            },
            {
              label: 'Top Unit Volume',
              value: topUnitProd?.name || '—',
              sub: topUnitProd ? `${topUnitProd.unitsSold} units sold` : '0 units sold',
            },
            {
              label: 'Highest Margin Item',
              value: canViewCost && highestMarginProd ? highestMarginProd.name : 'Restricted',
              sub:
                canViewCost && highestMarginProd
                  ? `${highestMarginProd.marginPercent.toFixed(1)}% margin`
                  : 'Cost visibility restricted',
            },
            {
              label: 'Active Catalog Velocity',
              value: `${products.length > 0 ? ((profitData.productMargins.length / products.length) * 100).toFixed(1) : 0}%`,
              sub: `${profitData.productMargins.length} of ${products.length} SKUs sold`,
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'product-abc-donut',
              title: 'ABC Revenue Velocity Mix',
              subtitle: 'Click a velocity tier to filter matching SKUs',
              type: 'donut',
              valueKind: 'currency',
              primaryLabel: 'Tier Revenue',
              filterKey: 'tier',
              data: abcDonutData,
            },
            {
              id: 'product-top-rev-profit',
              title: canViewCost ? 'Top SKUs: Revenue vs. Gross Profit' : 'Top SKUs by Gross Revenue',
              subtitle: 'Click a SKU bar to isolate its velocity row',
              type: 'bar',
              valueKind: 'currency',
              primaryLabel: 'Gross Revenue',
              secondaryLabel: canViewCost ? 'Gross Profit' : undefined,
              filterKey: 'sku',
              data: topSkusChart,
            },
          ],
        };
      }

      case 'supplier_po': {
        const headers = [
          'Supplier Name',
          'Category',
          'Total POs Received',
          `Total Invoiced (${currency})`,
          'Payment Terms',
          'Lead Time',
        ];
        const activeSuppList = suppliers && suppliers.length > 0 ? suppliers : [];
        const rowTags: RowTagMap[] = [];
        const rows = activeSuppList.map((s) => {
          rowTags.push({ supplier: s.id, category: s.category || 'General Supplies' });
          return [
            s.name,
            s.category || 'General Supplies',
            s.ordersCount || 0,
            (s.totalInvoiced || 0).toFixed(2),
            s.paymentTerms.replace('_', ' ').toUpperCase(),
            `${s.leadTimeDays || 2} Days`,
          ];
        });

        const totalProcurement = activeSuppList.reduce((sum, s) => sum + (s.totalInvoiced || 0), 0);
        const totalShipments = activeSuppList.reduce((sum, s) => sum + (s.ordersCount || 0), 0);

        const spendChartData = [...activeSuppList]
          .sort((a, b) => (b.totalInvoiced || 0) - (a.totalInvoiced || 0))
          .slice(0, 8)
          .map((s) => ({
            id: s.id,
            label: truncLabel(s.name, 16),
            fullLabel: `${s.name} (${s.paymentTerms.replace('_', ' ').toUpperCase()})`,
            primary: Math.round((s.totalInvoiced || 0) * 100) / 100,
            secondary: s.ordersCount || 0,
            filterValue: s.id,
            filterLabel: s.name,
          }));

        const leadTimeChartData = activeSuppList.slice(0, 8).map((s) => ({
          id: s.id,
          label: truncLabel(s.name, 14),
          fullLabel: s.name,
          primary: s.ordersCount || 0,
          secondary: s.leadTimeDays || 2,
          filterValue: s.id,
          filterLabel: s.name,
        }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            { label: 'Total POs Received', value: totalShipments, sub: 'Replenishment shipments' },
            {
              label: 'Total Procurement Spend',
              value: `${currency} ${totalProcurement.toLocaleString()}`,
              sub: 'Wholesale COGS intake',
            },
            {
              label: 'Active Suppliers',
              value: activeSuppList.filter((s) => s.status === 'active').length,
              sub: 'Direct distribution contracts',
            },
            {
              label: 'Total Supplier Accounts',
              value: activeSuppList.length,
              sub: 'Registered trade accounts',
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'supplier-spend',
              title: 'Procurement Spend by Supplier',
              subtitle: 'Click a supplier bar to filter their trade ledger row',
              type: 'horizontal_bar',
              valueKind: 'currency',
              primaryLabel: 'Total Invoiced',
              filterKey: 'supplier',
              emptyMessage: 'No suppliers recorded yet.',
              data: spendChartData,
            },
            {
              id: 'supplier-orders-lead',
              title: 'PO Count & Lead Time (Days)',
              subtitle: 'Click a bar to focus that supplier',
              type: 'composed',
              valueKind: 'count',
              secondaryKind: 'count',
              primaryLabel: 'POs Received',
              secondaryLabel: 'Lead Time (d)',
              filterKey: 'supplier',
              emptyMessage: 'No supplier orders recorded yet.',
              data: leadTimeChartData,
            },
          ],
        };
      }

      case 'audit_log': {
        const headers = [
          'Timestamp',
          'Classification',
          'Severity',
          'Performing Operator / Admin',
          'Authorizing Supervisor',
          'Action',
          'Audit Description & Details',
        ];

        const scopedRecords = buildStructuredAuditRecords({
          businessId: activeBusinessObj.id,
          dateRange,
          selectedLocationId,
          currency,
          cloudLogs: tenantCloudAuditLogs || [],
          pendingCloudLogs: pendingTenantAuditLogs || [],
          adminActivityLogs,
          supervisorOverrideLogs,
          auditLogs,
          isDemoSession: Boolean(isDemoSession),
        });

        const combinedList: StructuredAuditRecord[] = applyAuditStructuredFilters(
          scopedRecords,
          auditStructuredFilters || DEFAULT_AUDIT_REPORT_FILTERS,
          ''
        );

        const classCounts = new Map<string, number>();
        const dayCounts = new Map<string, { label: string; count: number }>();
        const rowTags: RowTagMap[] = [];
        let adminCount = 0;
        let overrideCount = 0;
        let inventoryAdjustCount = 0;
        let criticalCount = 0;

        const rows = combinedList.map((entry) => {
          classCounts.set(entry.classGroup, (classCounts.get(entry.classGroup) || 0) + 1);
          if (entry.classGroup === 'Administrative') adminCount += 1;
          if (entry.classGroup === 'Supervisor Override') overrideCount += 1;
          if (entry.classGroup === 'Inventory Adjustment') inventoryAdjustCount += 1;
          if (entry.severity === 'critical') criticalCount += 1;

          const dk = toLocalDateKey(entry.timestamp) || 'unknown';
          const dLabel = new Date(entry.timestamp).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
          });
          const curDay = dayCounts.get(dk) || { label: dLabel, count: 0 };
          curDay.count += 1;
          dayCounts.set(dk, curDay);

          rowTags.push({
            classification: entry.classGroup,
            severity: entry.severity,
            dateBucket: dk,
          });

          const diffSummary =
            entry.diffRows && entry.diffRows.length > 0
              ? ` | Diff: ${entry.diffRows
                  .filter((d) => d.changed)
                  .slice(0, 3)
                  .map((d) => `${d.field} ${d.before} -> ${d.after}`)
                  .join('; ')}`
              : '';

          return [
            new Date(entry.timestamp).toLocaleString(),
            entry.classification,
            entry.severity.toUpperCase(),
            entry.actor,
            entry.supervisor,
            entry.action,
            `${entry.description}${diffSummary}`,
          ];
        });

        const classColorMap: Record<string, string> = {
          Administrative: CHART_COLORS.blue,
          'Supervisor Override': CHART_COLORS.amber,
          'Inventory Adjustment': CHART_COLORS.emerald,
          'Security Ledger': CHART_COLORS.slate,
        };

        const classDonutData = Array.from(classCounts.entries()).map(([grp, count]) => ({
          id: grp,
          label: grp,
          fullLabel: `${grp} (${count} events)`,
          primary: count,
          color: classColorMap[grp] || CHART_COLORS.indigo,
          filterValue: grp,
          filterLabel: grp,
        }));

        const timelineData = Array.from(dayCounts.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .slice(-14)
          .map(([dk, v]) => ({
            id: dk,
            label: v.label,
            fullLabel: `${dk} (${v.count} events)`,
            primary: v.count,
            filterValue: dk,
            filterLabel: dk,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Administrative Actions',
              value: adminCount,
              sub: 'Tenant-scoped back-office changes',
            },
            {
              label: 'Supervisor Overrides',
              value: overrideCount,
              sub: 'Voids, refunds, discounts',
            },
            {
              label: 'Stock Adjustments',
              value: inventoryAdjustCount,
              sub: 'Counts & manual corrections',
            },
            {
              label: 'Critical Events',
              value: criticalCount,
              sub: `${combinedList.length} total in range`,
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'audit-classification-donut',
              title: 'Audit Events by Classification',
              subtitle: 'Click a slice to filter events by audit source',
              type: 'donut',
              valueKind: 'count',
              primaryLabel: 'Events',
              filterKey: 'classification',
              data: classDonutData,
            },
            {
              id: 'audit-daily-timeline',
              title: 'Daily Audit Event Frequency',
              subtitle: 'Click a day bar to inspect events from that date',
              type: 'bar',
              valueKind: 'count',
              primaryLabel: 'Events',
              filterKey: 'dateBucket',
              data: timelineData,
            },
          ],
        };
      }

      case 'comparative': {
        const biSummary = calculateExecutivePLSummary({
          dateRange,
          selectedLocationId,
          transactions,
          rollups,
          products,
          shifts: shiftHistory,
        });
        const headers = [
          'Metric',
          `Current Period (${currency})`,
          `Prior Period (${currency})`,
          'Absolute Change',
          '% Growth',
        ];

        const curNet = biSummary.netRevenue;
        const prevNet = biSummary.priorNetRevenue;
        const netDelta = curNet - prevNet;

        const curGp = biSummary.grossProfit;
        const prevGp = biSummary.priorGrossProfit;
        const gpDelta = curGp - prevGp;

        const curOrders = biSummary.ordersCount;
        const prevOrders = biSummary.priorOrdersCount;
        const ordersDelta = curOrders - prevOrders;

        const curBasket = biSummary.avgBasket;
        const prevBasket = biSummary.priorAvgBasket;
        const basketDelta = curBasket - prevBasket;

        const fmtPct = (v: number | null) =>
          v === null ? 'N/A' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;

        const rows: (string | number | boolean)[][] = [
          [
            'Net Realized Revenue',
            curNet.toFixed(2),
            prevNet.toFixed(2),
            `${netDelta >= 0 ? '+' : ''}${netDelta.toFixed(2)}`,
            fmtPct(biSummary.netRevenueDeltaPct),
          ],
          [
            'Gross Profit',
            canViewCost ? curGp.toFixed(2) : '••••',
            canViewCost ? prevGp.toFixed(2) : '••••',
            canViewCost ? `${gpDelta >= 0 ? '+' : ''}${gpDelta.toFixed(2)}` : '••••',
            canViewCost ? fmtPct(biSummary.grossProfitDeltaPct) : 'Restricted',
          ],
          [
            'Order Count',
            curOrders,
            prevOrders,
            `${ordersDelta >= 0 ? '+' : ''}${ordersDelta}`,
            fmtPct(biSummary.ordersDeltaPct),
          ],
          [
            'Average Basket',
            curBasket.toFixed(2),
            prevBasket.toFixed(2),
            `${basketDelta >= 0 ? '+' : ''}${basketDelta.toFixed(2)}`,
            fmtPct(biSummary.avgBasketDeltaPct),
          ],
        ];

        const rowTags: RowTagMap[] = [
          { metric: 'net_revenue' },
          { metric: 'gross_profit' },
          { metric: 'orders' },
          { metric: 'avg_basket' },
        ];

        const periodCompChart = [
          {
            id: 'net_revenue',
            label: 'Net Revenue',
            fullLabel: 'Net Realized Revenue',
            primary: Math.round(curNet * 100) / 100,
            secondary: Math.round(prevNet * 100) / 100,
            filterValue: 'net_revenue',
            filterLabel: 'Net Realized Revenue',
          },
          ...(canViewCost
            ? [
                {
                  id: 'gross_profit',
                  label: 'Gross Profit',
                  fullLabel: 'Gross Profit',
                  primary: Math.round(curGp * 100) / 100,
                  secondary: Math.round(prevGp * 100) / 100,
                  filterValue: 'gross_profit',
                  filterLabel: 'Gross Profit',
                },
              ]
            : []),
          {
            id: 'avg_basket',
            label: 'Avg Basket',
            fullLabel: 'Average Basket Size',
            primary: Math.round(curBasket * 100) / 100,
            secondary: Math.round(prevBasket * 100) / 100,
            filterValue: 'avg_basket',
            filterLabel: 'Average Basket',
          },
        ];

        const growthDivergingChart = [
          {
            id: 'net_revenue',
            label: 'Revenue %',
            fullLabel: 'Net Revenue Growth',
            primary: biSummary.netRevenueDeltaPct ?? 0,
            filterValue: 'net_revenue',
            filterLabel: 'Net Realized Revenue',
          },
          ...(canViewCost
            ? [
                {
                  id: 'gross_profit',
                  label: 'Profit %',
                  fullLabel: 'Gross Profit Growth',
                  primary: biSummary.grossProfitDeltaPct ?? 0,
                  filterValue: 'gross_profit',
                  filterLabel: 'Gross Profit',
                },
              ]
            : []),
          {
            id: 'orders',
            label: 'Orders %',
            fullLabel: 'Order Volume Growth',
            primary: biSummary.ordersDeltaPct ?? 0,
            filterValue: 'orders',
            filterLabel: 'Order Count',
          },
          {
            id: 'avg_basket',
            label: 'Basket %',
            fullLabel: 'Avg Basket Growth',
            primary: biSummary.avgBasketDeltaPct ?? 0,
            filterValue: 'avg_basket',
            filterLabel: 'Average Basket',
          },
        ];

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Revenue Growth',
              value: fmtPct(biSummary.netRevenueDeltaPct),
              sub: 'Vs prior equivalent period',
            },
            {
              label: 'Transaction Growth',
              value: fmtPct(biSummary.ordersDeltaPct),
              sub: `${curOrders} vs ${prevOrders} orders`,
            },
            {
              label: 'Margin Shift',
              value: canViewCost
                ? biSummary.marginDeltaPts !== null
                  ? `${biSummary.marginDeltaPts >= 0 ? '+' : ''}${biSummary.marginDeltaPts.toFixed(1)} pts`
                  : `${biSummary.grossMarginPct.toFixed(1)}%`
                : 'Restricted',
              sub: 'Gross margin point change',
            },
            {
              label: 'Avg Basket Shift',
              value: fmtPct(biSummary.avgBasketDeltaPct),
              sub: `${currency} ${curBasket.toFixed(0)} current avg`,
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'comparative-current-prior',
              title: 'Current vs. Prior Equivalent Period',
              subtitle: 'Click a metric bar to highlight its variance row',
              type: 'bar',
              valueKind: 'currency',
              primaryLabel: 'Current Period',
              secondaryLabel: 'Prior Period',
              filterKey: 'metric',
              data: periodCompChart,
            },
            {
              id: 'comparative-growth-diverging',
              title: 'Period-over-Period Growth Variance %',
              subtitle: 'Positive vs. negative shifts relative to prior baseline',
              type: 'diverging_bar',
              valueKind: 'percent',
              primaryLabel: '% Change',
              filterKey: 'metric',
              data: growthDivergingChart,
            },
          ],
        };
      }

      case 'expiry_batches': {
        const tz = activeBusinessObj.lowStockDigestSettings?.timezone || 'Africa/Nairobi';
        const warnDays = activeBusinessObj.lowStockDigestSettings?.expiryWarningDays ?? 30;
        const urgentDays = activeBusinessObj.lowStockDigestSettings?.expiryUrgentDays ?? 7;
        const todayKey = getTodayDateKey(tz);
        const locMap = new Map(locations.map((l) => [l.id, l.name]));

        const scopedBatches = sortBatchesFefo(
          inventoryBatches.filter(
            (b) =>
              b &&
              b.status === 'active' &&
              Number(b.quantity) > 0 &&
              (selectedLocationId === 'all' || b.locationId === selectedLocationId)
          )
        );
        const kpis = buildExpirySummaryKpis(scopedBatches, todayKey, warnDays, urgentDays);

        const headers = [
          'Location',
          'Product',
          'SKU',
          'Batch #',
          'Expiry Date',
          'Days Left',
          'Status',
          'Qty',
          ...(canViewCost ? [`Unit Cost (${currency})`, `At-Risk Value (${currency})`] : []),
          'Supplier',
        ];

        const severityBuckets: Record<string, { label: string; value: number; count: number; color: string }> = {
          expired: { label: 'Expired', value: 0, count: 0, color: '#e11d48' },
          urgent: { label: `Urgent (≤${urgentDays}d)`, value: 0, count: 0, color: '#ea580c' },
          warning: { label: `Expiring (≤${warnDays}d)`, value: 0, count: 0, color: '#d97706' },
          healthy: { label: 'Healthy', value: 0, count: 0, color: '#059669' },
        };
        const branchAtRisk = new Map<string, { label: string; value: number; count: number }>();
        const rowTags: RowTagMap[] = [];

        const rows = scopedBatches.map((b) => {
          const { severity, daysUntilExpiry } = classifyBatchExpiry(
            b.expiryDate,
            todayKey,
            warnDays,
            urgentDays
          );
          const qty = Number(b.quantity) || 0;
          const unitCost = Number(b.unitCost) || 0;
          const value = Number((qty * unitCost).toFixed(2));
          const locName = locMap.get(b.locationId) || b.locationId;

          severityBuckets[severity].value += canViewCost ? value : qty;
          severityBuckets[severity].count += 1;

          if (severity !== 'healthy') {
            const cur = branchAtRisk.get(b.locationId) || { label: locName, value: 0, count: 0 };
            cur.value += canViewCost ? value : qty;
            cur.count += 1;
            branchAtRisk.set(b.locationId, cur);
          }

          rowTags.push({ severity, location: b.locationId });

          const statusLabel =
            severity === 'expired'
              ? 'EXPIRED'
              : severity === 'urgent'
              ? 'URGENT'
              : severity === 'warning'
              ? 'EXPIRING SOON'
              : 'HEALTHY';

          return [
            locName,
            b.productName,
            b.sku || '—',
            b.batchNumber,
            b.expiryDate,
            daysUntilExpiry,
            statusLabel,
            qty,
            ...(canViewCost ? [unitCost.toFixed(2), value.toFixed(2)] : []),
            b.supplierName || '—',
          ];
        });

        const severityChartData = Object.entries(severityBuckets)
          .filter(([, s]) => s.count > 0)
          .map(([key, s]) => ({
            id: key,
            label: s.label,
            fullLabel: `${s.label} (${s.count} batch${s.count === 1 ? '' : 'es'})`,
            primary: Math.round(s.value * 100) / 100,
            secondary: s.count,
            color: s.color,
            filterValue: key,
            filterLabel: s.label,
          }));

        const branchChartData = Array.from(branchAtRisk.entries())
          .sort((a, b) => b[1].value - a[1].value)
          .map(([locId, b]) => ({
            id: locId,
            label: truncLabel(b.label, 14),
            fullLabel: `${b.label} (${b.count} flagged batch${b.count === 1 ? '' : 'es'})`,
            primary: Math.round(b.value * 100) / 100,
            secondary: b.count,
            filterValue: locId,
            filterLabel: b.label,
          }));

        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [
            {
              label: 'Expired Batches',
              value: kpis.expiredCount,
              sub: `${kpis.expiredUnits} active units past expiry`,
            },
            {
              label: `Urgent (≤ ${urgentDays}d)`,
              value: kpis.urgentCount,
              sub: `${kpis.urgentUnits} units needing markdown`,
            },
            {
              label: `Expiring Soon (≤ ${warnDays}d)`,
              value: kpis.warningCount,
              sub: `${kpis.warningUnits} units inside window`,
            },
            {
              label: canViewCost ? 'At-Risk Cost Value' : 'Healthy Batches',
              value: canViewCost
                ? `${currency} ${kpis.atRiskValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                : kpis.healthyCount,
              sub: canViewCost
                ? `Expired value: ${currency} ${kpis.expiredValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                : `Beyond ${warnDays}-day alert window`,
            },
          ],
          tableHeaders: headers,
          tableRows: rows,
          rowTags,
          charts: [
            {
              id: 'expiry-severity-breakdown',
              title: canViewCost ? 'Batch Value by Expiry Severity' : 'Batch Units by Expiry Severity',
              subtitle: 'Click a slice to filter batches by urgency',
              type: 'donut',
              valueKind: canViewCost ? 'currency' : 'count',
              primaryLabel: canViewCost ? 'Cost Value' : 'Units',
              filterKey: 'severity',
              emptyMessage: 'No active batches logged yet.',
              data: severityChartData,
            },
            {
              id: 'expiry-branch-exposure',
              title: canViewCost ? 'At-Risk Cost by Branch' : 'Flagged Units by Branch',
              subtitle: 'Click a bar to isolate a branch',
              type: 'horizontal_bar',
              valueKind: canViewCost ? 'currency' : 'count',
              primaryLabel: canViewCost ? 'At-Risk Value' : 'Flagged Units',
              filterKey: 'location',
              emptyMessage: 'Zero expired or near-expiry batches across selected branches.',
              data: branchChartData,
            },
          ],
        };
      }

      default:
        return {
          meta: activeMeta,
          dateRange,
          business: activeBusinessObj,
          location: activeLocationObj,
          generatedBy,
          summaryCards: [],
          tableHeaders: [],
          tableRows: [],
          rowTags: [],
          charts: [],
        };
    }
  }, [
    activeReportId,
    activeMeta,
    transactions,
    products,
    locations,
    cashiers,
    customers,
    rollups,
    shiftHistory,
    suppliers,
    adminActivityLogs,
    supervisorOverrideLogs,
    auditLogs,
    dateRange,
    selectedLocationId,
    activeBusinessObj,
    activeLocationObj,
    currentUserEmail,
    currency,
    canViewCost,
    tenantCloudAuditLogs,
    pendingTenantAuditLogs,
    auditStructuredFilters,
    isDemoSession,
    inventoryBatches,
  ]);

  // Step 2: Apply active chart cross-filter + deferred text search without recomputing report metrics/charts
  return useMemo<ActiveReportResult>(() => {
    const totalBeforeFilters = fullReportPayload.tableRows.length;
    let filteredRows = fullReportPayload.tableRows;

    if (activeChartFilter) {
      filteredRows = fullReportPayload.tableRows.filter((_, idx) =>
        matchesChartFilter(fullReportPayload.rowTags[idx], activeChartFilter)
      );
    }

    if (searchQuery.trim()) {
      filteredRows = filterRowsBySearch(filteredRows, searchQuery);
    }

    const { rowTags: _ignoredTags, ...rest } = fullReportPayload;
    return {
      ...rest,
      tableRows: filteredRows,
      totalBeforeFilters,
      footerNotes: activeChartFilter
        ? [
            ...(rest.footerNotes || []),
            `Chart cross-filter active: ${activeChartFilter.label}`,
          ]
        : rest.footerNotes,
    };
  }, [fullReportPayload, activeChartFilter, searchQuery]);
}
