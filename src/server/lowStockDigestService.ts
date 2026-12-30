import crypto from 'crypto';
import {
  Business,
  BusinessLowStockDigestSettings,
  ExpiryDigestSummary,
  InventoryBatch,
  LowStockDigestBranchSummary,
  LowStockDigestDispatch,
  LowStockDigestItem,
  LowStockDigestSnapshot,
} from '../types';
import { evaluateExpiryAcrossBranches } from '../utils/batchExpiryEngine';
import {
  commitCloudWrite,
  getCloudDocWithMeta,
  listCloudDocs,
  queryCloudDocs,
  runCloudStructuredQuery,
  toCloudFirestoreValue,
  tryAcquireOrRenewCloudLease,
} from './cloudStateStore';
import { readR2InventoryMirror } from './r2InventoryMirror';
import { getJsonFromR2, getR2ConfigStatus, putJsonToR2 } from './r2Storage';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_THRESHOLD = 5;
const DEFAULT_MAX_ITEMS_PER_BRANCH = 25;
const DEFAULT_DISPATCH_HOUR = 7; // 07:00 morning restock briefing
const ENABLED_BIZ_CACHE_TTL_MS = 30 * 60_000;
const BRANCH_CACHE_TTL_MS = 6 * 60 * 60_000;
const NO_ALERT_COOLDOWN_MS = 60 * 60_000;
const ENABLED_BIZ_R2_KEY = 'platform/low-stock-digest/enabled-businesses.json';
const DISPATCHED_SENTINEL_R2_KEY = 'platform/low-stock-digest/dispatched-cache.json';

export interface ActiveBranchRef {
  id: string;
  name: string;
  code?: string;
  currency?: string;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(currency: string, n: number): string {
  return `${currency} ${Number(n || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

export function sanitizeRecipientEmails(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => e.length <= 200 && EMAIL_PATTERN.test(e))
    )
  ).slice(0, 10);
}

export function normalizeLowStockDigestSettings(
  raw?: BusinessLowStockDigestSettings | null
): Required<
  Pick<
    BusinessLowStockDigestSettings,
    | 'enabled'
    | 'dailyEmailHour'
    | 'timezone'
    | 'useOverrideThreshold'
    | 'defaultThreshold'
    | 'includeOutOfStockOnly'
    | 'sendOnlyWhenAlertsExist'
    | 'maxItemsPerBranch'
    | 'includeExpiringBatches'
    | 'expiryWarningDays'
    | 'expiryUrgentDays'
  >
> & { recipientEmails: string[] } {
  const hourRaw = Number(raw?.dailyEmailHour);
  const thresholdRaw = Number(raw?.defaultThreshold);
  const maxItemsRaw = Number(raw?.maxItemsPerBranch);
  const warnRaw = Number(raw?.expiryWarningDays);
  const urgentRaw = Number(raw?.expiryUrgentDays);
  const expiryWarningDays = Number.isFinite(warnRaw)
    ? Math.max(7, Math.min(180, Math.floor(warnRaw)))
    : 30;
  const expiryUrgentDays = Number.isFinite(urgentRaw)
    ? Math.max(1, Math.min(expiryWarningDays, Math.floor(urgentRaw)))
    : Math.min(7, expiryWarningDays);

  return {
    enabled: Boolean(raw?.enabled),
    dailyEmailHour: Number.isFinite(hourRaw)
      ? Math.max(0, Math.min(23, Math.floor(hourRaw)))
      : DEFAULT_DISPATCH_HOUR,
    timezone:
      typeof raw?.timezone === 'string' && raw.timezone.trim()
        ? raw.timezone.trim().slice(0, 64)
        : 'Africa/Nairobi',
    recipientEmails: sanitizeRecipientEmails(raw?.recipientEmails),
    useOverrideThreshold: Boolean(raw?.useOverrideThreshold),
    defaultThreshold:
      Number.isFinite(thresholdRaw) && thresholdRaw >= 0
        ? Math.min(100000, Math.floor(thresholdRaw))
        : DEFAULT_THRESHOLD,
    includeOutOfStockOnly: Boolean(raw?.includeOutOfStockOnly),
    sendOnlyWhenAlertsExist: raw?.sendOnlyWhenAlertsExist !== false,
    maxItemsPerBranch: Number.isFinite(maxItemsRaw)
      ? Math.max(5, Math.min(100, Math.floor(maxItemsRaw)))
      : DEFAULT_MAX_ITEMS_PER_BRANCH,
    includeExpiringBatches: raw?.includeExpiringBatches !== false,
    expiryWarningDays,
    expiryUrgentDays,
  };
}

export function getLowStockLocalHourAndDateKey(
  now: Date,
  timeZone: string
): { hour: number; dateKey: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const y = get('year');
    const m = get('month');
    const d = get('day');
    const h = Number(get('hour') || '0') % 24;
    return { hour: h, dateKey: `${y}-${m}-${d}` };
  } catch {
    return {
      hour: now.getUTCHours(),
      dateKey: now.toISOString().slice(0, 10),
    };
  }
}

export function isActiveLocationDoc(loc: Record<string, any> | null | undefined): boolean {
  if (!loc || typeof loc !== 'object') return false;
  if (loc.isDeleted === true || loc.isArchived === true) return false;
  const status = String(loc.status || '').trim().toLowerCase();
  if (status === 'inactive' || status === 'suspended' || status === 'closed' || status === 'archived') {
    return false;
  }
  return Boolean(String(loc.id || '').trim());
}

export function evaluateLowStockAcrossBranches(params: {
  businessName: string;
  currency: string;
  dateKey: string;
  products: Record<string, any>[];
  batches?: InventoryBatch[];
  branches: ActiveBranchRef[];
  settings?: BusinessLowStockDigestSettings | null;
}): LowStockDigestSnapshot {
  const cfg = normalizeLowStockDigestSettings(params.settings);
  const activeBranches =
    params.branches.length > 0
      ? params.branches
      : [{ id: 'loc-main', name: 'Main Branch', currency: params.currency }];

  const liveProducts = (Array.isArray(params.products) ? params.products : []).filter(
    (p) => p && typeof p === 'object' && p.isDeleted !== true && String(p.name || '').trim().length > 0
  );

  const branchSummaries: LowStockDigestBranchSummary[] = [];
  let branchesWithAlerts = 0;
  let totalOutOfStockCount = 0;
  let totalLowStockCount = 0;
  let totalEstimatedRestockCost = 0;

  for (const branch of activeBranches) {
    const flagged: LowStockDigestItem[] = [];
    let outCount = 0;
    let lowCount = 0;
    let branchRestockCost = 0;

    for (const prod of liveProducts) {
      const productId = String(prod.id || '').trim();
      if (!productId) continue;

      const stockMap =
        prod.stockByLocation && typeof prod.stockByLocation === 'object' ? prod.stockByLocation : {};
      const rawQty = stockMap[branch.id];
      const currentStock = Number.isFinite(Number(rawQty)) ? Number(rawQty) : 0;

      const prodReorder = Number(prod.reorderPoint);
      const threshold = cfg.useOverrideThreshold
        ? cfg.defaultThreshold
        : Number.isFinite(prodReorder) && prodReorder >= 0
        ? prodReorder
        : cfg.defaultThreshold;

      const isOutOfStock = currentStock <= 0;
      const isLowStock = !isOutOfStock && currentStock <= threshold;

      if (cfg.includeOutOfStockOnly) {
        if (!isOutOfStock) continue;
      } else if (!isOutOfStock && !isLowStock) {
        continue;
      }

      const buyingPrice =
        Number.isFinite(Number(prod.buyingPrice)) && Number(prod.buyingPrice) > 0
          ? Number(prod.buyingPrice)
          : 0;
      const targetLevel = Math.max(threshold * 2, threshold + 1, 1);
      const suggestedReorderQty = Math.max(1, Math.ceil(targetLevel - Math.max(0, currentStock)));
      const estimatedRestockCost = Number((suggestedReorderQty * buyingPrice).toFixed(2));

      if (isOutOfStock) outCount += 1;
      else lowCount += 1;
      branchRestockCost += estimatedRestockCost;

      flagged.push({
        productId,
        name: String(prod.name || 'Item').slice(0, 140),
        sku: String(prod.sku || '').slice(0, 80),
        category: String(prod.category || 'All').slice(0, 80),
        unit: String(prod.unit || 'pc').slice(0, 32),
        currentStock,
        threshold,
        severity: isOutOfStock ? 'out_of_stock' : 'low_stock',
        suggestedReorderQty,
        buyingPrice,
        estimatedRestockCost,
        ...(prod.supplierName ? { supplierName: String(prod.supplierName).slice(0, 120) } : {}),
      });
    }

    flagged.sort((a, b) => {
      if (a.severity !== b.severity) {
        return a.severity === 'out_of_stock' ? -1 : 1;
      }
      const ratioA = a.threshold > 0 ? a.currentStock / a.threshold : a.currentStock;
      const ratioB = b.threshold > 0 ? b.currentStock / b.threshold : b.currentStock;
      if (ratioA !== ratioB) return ratioA - ratioB;
      return a.name.localeCompare(b.name);
    });

    const totalFlagged = outCount + lowCount;
    if (totalFlagged > 0) {
      branchesWithAlerts += 1;
    }
    totalOutOfStockCount += outCount;
    totalLowStockCount += lowCount;
    totalEstimatedRestockCost += branchRestockCost;

    const displayedItems = flagged.slice(0, cfg.maxItemsPerBranch);
    const truncatedCount = Math.max(0, flagged.length - displayedItems.length);

    branchSummaries.push({
      locationId: branch.id,
      locationName: branch.name,
      ...(branch.code ? { locationCode: branch.code } : {}),
      outOfStockCount: outCount,
      lowStockCount: lowCount,
      totalFlaggedCount: totalFlagged,
      estimatedRestockCost: Number(branchRestockCost.toFixed(2)),
      truncatedCount,
      items: displayedItems,
    });
  }

  let expirySummary: ExpiryDigestSummary | undefined;
  if (cfg.includeExpiringBatches && Array.isArray(params.batches) && params.batches.length > 0) {
    expirySummary = evaluateExpiryAcrossBranches({
      batches: params.batches,
      products: liveProducts.map((p) => ({
        id: String(p.id || ''),
        name: String(p.name || ''),
        sku: String(p.sku || ''),
        buyingPrice: Number(p.buyingPrice || 0),
        isDeleted: Boolean(p.isDeleted),
      })),
      branches: activeBranches,
      todayKey: params.dateKey,
      warningDays: cfg.expiryWarningDays,
      urgentDays: cfg.expiryUrgentDays,
      maxItemsPerBranch: cfg.maxItemsPerBranch,
    });
  }

  return {
    businessName: params.businessName || 'SokoPoS Store',
    dateKey: params.dateKey,
    currency: params.currency || 'KES',
    totalActiveBranches: activeBranches.length,
    branchesWithAlerts,
    totalOutOfStockCount,
    totalLowStockCount,
    totalFlaggedCount: totalOutOfStockCount + totalLowStockCount,
    totalEstimatedRestockCost: Number(totalEstimatedRestockCost.toFixed(2)),
    thresholdMode: cfg.useOverrideThreshold ? 'uniform_override' : 'per_product',
    defaultThreshold: cfg.defaultThreshold,
    includeOutOfStockOnly: cfg.includeOutOfStockOnly,
    branches: branchSummaries,
    ...(expirySummary ? { expirySummary } : {}),
  };
}

export function buildLowStockDigestEmailPayload(params: {
  snapshot: LowStockDigestSnapshot;
  triggerType: 'scheduled' | 'manual';
}): { subject: string; html: string; text: string } {
  const { snapshot, triggerType } = params;
  const currency = snapshot.currency || 'KES';

  const statusTag =
    snapshot.totalFlaggedCount === 0
      ? 'All Stock Healthy'
      : snapshot.totalOutOfStockCount > 0
      ? `${snapshot.totalOutOfStockCount} Out of Stock, ${snapshot.totalLowStockCount} Low`
      : `${snapshot.totalFlaggedCount} Low Stock`;

  const expirySummary = snapshot.expirySummary;
  const expiryTag =
    expirySummary && expirySummary.totalFlaggedCount > 0
      ? ` · ${expirySummary.totalFlaggedCount} Expiring/Expired`
      : '';
  const subject = `Daily Low-Stock Digest (${snapshot.dateKey}) — ${snapshot.businessName} · ${statusTag}${expiryTag}`;

  const thresholdDesc =
    snapshot.thresholdMode === 'uniform_override'
      ? `Uniform threshold (≤ ${snapshot.defaultThreshold} units)`
      : `Per-product reorder points (fallback ≤ ${snapshot.defaultThreshold})`;

  const branchBlocksHtml =
    snapshot.branches.length === 0
      ? `<p style="font-size:13px;color:#475569;margin:12px 0;">No active branches found.</p>`
      : snapshot.branches
          .map((branch) => {
            if (branch.totalFlaggedCount === 0) {
              return `
                <div style="margin:14px 0;padding:12px 14px;border:1px solid #d1fae5;background:#ecfdf5;border-radius:10px;">
                  <div style="font-size:13px;font-weight:700;color:#065f46;">
                    ${escapeHtml(branch.locationName)}${branch.locationCode ? ` (${escapeHtml(branch.locationCode)})` : ''}
                  </div>
                  <div style="font-size:12px;color:#047857;margin-top:2px;">
                    All tracked items are above threshold at this branch.
                  </div>
                </div>
              `;
            }

            const rowsHtml = branch.items
              .map((item) => {
                const isOut = item.severity === 'out_of_stock';
                const badgeBg = isOut ? '#fee2e2' : '#fef3c7';
                const badgeText = isOut ? '#b91c1c' : '#b45309';
                const badgeLabel = isOut ? 'OUT' : 'LOW';
                return `
                  <tr style="border-bottom:1px solid #f1f5f9;">
                    <td style="padding:8px 6px 8px 0;vertical-align:top;">
                      <div style="font-size:12.5px;font-weight:600;color:#0f172a;">${escapeHtml(item.name)}</div>
                      <div style="font-size:11px;color:#64748b;">
                        ${item.sku ? `SKU: ${escapeHtml(item.sku)} · ` : ''}${escapeHtml(item.category)}${item.supplierName ? ` · Supplier: ${escapeHtml(item.supplierName)}` : ''}
                      </div>
                    </td>
                    <td style="padding:8px 6px;vertical-align:top;text-align:center;white-space:nowrap;">
                      <span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;background:${badgeBg};color:${badgeText};">${badgeLabel}</span>
                    </td>
                    <td style="padding:8px 6px;vertical-align:top;text-align:right;font-family:monospace;font-size:12px;white-space:nowrap;color:${isOut ? '#b91c1c' : '#0f172a'};font-weight:${isOut ? '700' : '600'};">
                      ${escapeHtml(fmtQty(item.currentStock))} / ${escapeHtml(fmtQty(item.threshold))} ${escapeHtml(item.unit)}
                    </td>
                    <td style="padding:8px 0 8px 6px;vertical-align:top;text-align:right;font-family:monospace;font-size:12px;white-space:nowrap;color:#0f172a;">
                      +${escapeHtml(fmtQty(item.suggestedReorderQty))}
                      ${item.estimatedRestockCost > 0 ? `<div style="font-size:10px;color:#64748b;">${escapeHtml(fmtMoney(currency, item.estimatedRestockCost))}</div>` : ''}
                    </td>
                  </tr>
                `;
              })
              .join('');

            return `
              <div style="margin:18px 0 6px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
                <div style="padding:10px 14px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">
                  <table style="width:100%;border-collapse:collapse;">
                    <tr>
                      <td style="font-size:13px;font-weight:700;color:#0f172a;">
                        ${escapeHtml(branch.locationName)}${branch.locationCode ? ` <span style="font-weight:500;color:#64748b;">(${escapeHtml(branch.locationCode)})</span>` : ''}
                      </td>
                      <td style="text-align:right;font-size:11px;font-weight:600;color:#475569;white-space:nowrap;">
                        ${branch.outOfStockCount > 0 ? `<span style="color:#b91c1c;">${branch.outOfStockCount} out</span> · ` : ''}<span style="color:#b45309;">${branch.lowStockCount} low</span>
                        ${branch.estimatedRestockCost > 0 ? ` · Est. ${escapeHtml(fmtMoney(currency, branch.estimatedRestockCost))}` : ''}
                      </td>
                    </tr>
                  </table>
                </div>
                <div style="padding:0 14px 8px;">
                  <table style="width:100%;border-collapse:collapse;">
                    <thead>
                      <tr style="border-bottom:1px solid #e2e8f0;font-size:10.5px;text-transform:uppercase;letter-spacing:0.04em;color:#64748b;">
                        <th style="padding:8px 6px 6px 0;text-align:left;">Item &amp; SKU</th>
                        <th style="padding:8px 6px 6px;text-align:center;">Status</th>
                        <th style="padding:8px 6px 6px;text-align:right;">Stock / Min</th>
                        <th style="padding:8px 0 6px 6px;text-align:right;">Reorder</th>
                      </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                  </table>
                  ${
                    branch.truncatedCount > 0
                      ? `<div style="margin-top:8px;font-size:11px;color:#64748b;font-style:italic;">+ ${branch.truncatedCount} more flagged item${branch.truncatedCount === 1 ? '' : 's'} at this branch. Open Inventory in SokoPoS to view the full list.</div>`
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('');

  const expirySectionHtml =
    expirySummary && expirySummary.totalFlaggedCount > 0
      ? `
        <div style="margin-top:24px;padding-top:18px;border-top:2px solid #f1f5f9;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#b91c1c;">
            FEFO Batch Expiry Watchlist (≤ ${expirySummary.warningDays} Days)
          </div>
          <div style="font-size:12px;color:#475569;margin-top:3px;">
            <strong style="color:#b91c1c;">${expirySummary.totalExpiredCount} expired</strong> ·
            <strong style="color:#c2410c;">${expirySummary.totalUrgentCount} urgent (≤${expirySummary.urgentDays}d)</strong> ·
            <strong style="color:#b45309;">${expirySummary.totalWarningCount} expiring soon</strong> ·
            At-risk cost: <strong>${escapeHtml(fmtMoney(currency, expirySummary.totalAtRiskValue))}</strong>
          </div>
          ${expirySummary.branches
            .map((branch) => {
              const rows = branch.batches
                .map((b) => {
                  const badgeBg =
                    b.severity === 'expired'
                      ? '#fee2e2'
                      : b.severity === 'urgent'
                      ? '#ffedd5'
                      : '#fef3c7';
                  const badgeText =
                    b.severity === 'expired'
                      ? '#b91c1c'
                      : b.severity === 'urgent'
                      ? '#c2410c'
                      : '#b45309';
                  const label =
                    b.daysUntilExpiry < 0
                      ? `EXP ${Math.abs(b.daysUntilExpiry)}d ago`
                      : b.daysUntilExpiry === 0
                      ? 'TODAY'
                      : `${b.daysUntilExpiry}d left`;
                  return `
                    <tr style="border-bottom:1px solid #f1f5f9;">
                      <td style="padding:7px 6px 7px 0;vertical-align:top;">
                        <div style="font-size:12.5px;font-weight:600;color:#0f172a;">${escapeHtml(b.productName)}</div>
                        <div style="font-size:11px;color:#64748b;">Batch ${escapeHtml(b.batchNumber)}${b.sku ? ` · ${escapeHtml(b.sku)}` : ''}${b.supplierName ? ` · ${escapeHtml(b.supplierName)}` : ''}</div>
                      </td>
                      <td style="padding:7px 6px;vertical-align:top;text-align:center;white-space:nowrap;">
                        <span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;background:${badgeBg};color:${badgeText};">${escapeHtml(label)}</span>
                      </td>
                      <td style="padding:7px 6px;vertical-align:top;text-align:right;font-family:monospace;font-size:11.5px;white-space:nowrap;color:#0f172a;">${escapeHtml(b.expiryDate)}</td>
                      <td style="padding:7px 0 7px 6px;vertical-align:top;text-align:right;font-family:monospace;font-size:12px;white-space:nowrap;color:#0f172a;">
                        ${escapeHtml(fmtQty(b.quantity))}
                        ${b.atRiskValue > 0 ? `<div style="font-size:10px;color:#64748b;">${escapeHtml(fmtMoney(currency, b.atRiskValue))}</div>` : ''}
                      </td>
                    </tr>
                  `;
                })
                .join('');
              return `
                <div style="margin:12px 0 4px;border:1px solid #fed7aa;border-radius:10px;overflow:hidden;">
                  <div style="padding:8px 14px;background:#fff7ed;border-bottom:1px solid #fed7aa;font-size:12.5px;font-weight:700;color:#9a3412;">
                    ${escapeHtml(branch.locationName)}${branch.locationCode ? ` (${escapeHtml(branch.locationCode)})` : ''} — ${branch.totalFlaggedCount} batch${branch.totalFlaggedCount === 1 ? '' : 'es'}
                  </div>
                  <div style="padding:0 14px 8px;">
                    <table style="width:100%;border-collapse:collapse;">
                      <thead>
                        <tr style="border-bottom:1px solid #fed7aa;font-size:10px;text-transform:uppercase;color:#9a3412;">
                          <th style="padding:6px 6px 5px 0;text-align:left;">Product &amp; Batch</th>
                          <th style="padding:6px 6px 5px;text-align:center;">Urgency</th>
                          <th style="padding:6px 6px 5px;text-align:right;">Expiry</th>
                          <th style="padding:6px 0 5px 6px;text-align:right;">Qty / Risk</th>
                        </tr>
                      </thead>
                      <tbody>${rows}</tbody>
                    </table>
                    ${
                      branch.truncatedCount > 0
                        ? `<div style="margin-top:6px;font-size:11px;color:#9a3412;font-style:italic;">+ ${branch.truncatedCount} more expiring batch${branch.truncatedCount === 1 ? '' : 'es'} at this branch. Open Inventory → Batches &amp; Expiry.</div>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
      : '';

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;color:#0f172a;">
      <div style="border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:16px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#d97706;">
          ${triggerType === 'scheduled' ? 'Automated Daily Low-Stock Digest' : 'On-Demand Low-Stock Digest'}
        </div>
        <h1 style="margin:4px 0 2px;font-size:20px;font-weight:800;color:#0f172a;">
          ${escapeHtml(snapshot.businessName)}
        </h1>
        <div style="font-size:12.5px;color:#475569;">
          ${escapeHtml(snapshot.dateKey)} · ${snapshot.totalActiveBranches} active branch${snapshot.totalActiveBranches === 1 ? '' : 'es'} · ${escapeHtml(thresholdDesc)}${snapshot.includeOutOfStockOnly ? ' · Out-of-stock only' : ''}
        </div>
      </div>

      <table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 14px;">
        <tr>
          <td style="padding:10px 12px;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;width:25%;">
            <div style="font-size:10px;color:#991b1b;font-weight:700;text-transform:uppercase;">Out of Stock</div>
            <div style="font-size:20px;font-weight:800;font-family:monospace;color:#b91c1c;margin-top:2px;">${snapshot.totalOutOfStockCount}</div>
          </td>
          <td style="padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;width:25%;">
            <div style="font-size:10px;color:#92400e;font-weight:700;text-transform:uppercase;">Low Stock</div>
            <div style="font-size:20px;font-weight:800;font-family:monospace;color:#b45309;margin-top:2px;">${snapshot.totalLowStockCount}</div>
          </td>
          <td style="padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;width:25%;">
            <div style="font-size:10px;color:#475569;font-weight:700;text-transform:uppercase;">Branches Alerted</div>
            <div style="font-size:20px;font-weight:800;font-family:monospace;color:#0f172a;margin-top:2px;">${snapshot.branchesWithAlerts}/${snapshot.totalActiveBranches}</div>
          </td>
          <td style="padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;width:25%;">
            <div style="font-size:10px;color:#475569;font-weight:700;text-transform:uppercase;">Est. Restock</div>
            <div style="font-size:13px;font-weight:800;font-family:monospace;color:#0f172a;margin-top:6px;">${escapeHtml(fmtMoney(currency, snapshot.totalEstimatedRestockCost))}</div>
          </td>
        </tr>
      </table>

      ${branchBlocksHtml}
      ${expirySectionHtml}

      <p style="margin:20px 0 0;font-size:11px;color:#64748b;border-top:1px solid #f1f5f9;padding-top:12px;">
        Generated by SokoPoS Inventory Monitoring. To adjust alert hours, thresholds, expiry windows, or recipients, open Settings → Store Profile → Daily Low-Stock Digest.
      </p>
    </div>
  `;

  const lines: string[] = [
    `${snapshot.businessName} — Daily Low-Stock Digest (${snapshot.dateKey})`,
    `Active branches: ${snapshot.totalActiveBranches} | Branches with alerts: ${snapshot.branchesWithAlerts}`,
    `Out of stock: ${snapshot.totalOutOfStockCount} | Low stock: ${snapshot.totalLowStockCount} | Est. restock: ${fmtMoney(currency, snapshot.totalEstimatedRestockCost)}`,
    '',
  ];

  for (const branch of snapshot.branches) {
    lines.push(`=== ${branch.locationName}${branch.locationCode ? ` (${branch.locationCode})` : ''} ===`);
    if (branch.totalFlaggedCount === 0) {
      lines.push('  All tracked items are above threshold.');
    } else {
      for (const item of branch.items) {
        const tag = item.severity === 'out_of_stock' ? 'OUT' : 'LOW';
        lines.push(
          `  [${tag}] ${item.name}${item.sku ? ` (${item.sku})` : ''} — ${fmtQty(item.currentStock)}/${fmtQty(item.threshold)} ${item.unit} | Reorder +${fmtQty(item.suggestedReorderQty)}${item.supplierName ? ` (${item.supplierName})` : ''}`
        );
      }
      if (branch.truncatedCount > 0) {
        lines.push(`  ... +${branch.truncatedCount} more flagged items`);
      }
    }
    lines.push('');
  }

  if (expirySummary && expirySummary.totalFlaggedCount > 0) {
    lines.push(`=== FEFO EXPIRY WATCHLIST (<= ${expirySummary.warningDays} days) ===`);
    lines.push(
      `Expired: ${expirySummary.totalExpiredCount} | Urgent (<=${expirySummary.urgentDays}d): ${expirySummary.totalUrgentCount} | Expiring soon: ${expirySummary.totalWarningCount} | At-risk: ${fmtMoney(currency, expirySummary.totalAtRiskValue)}`
    );
    for (const branch of expirySummary.branches) {
      lines.push(`  -- ${branch.locationName} --`);
      for (const b of branch.batches) {
        const daysLabel = b.daysUntilExpiry < 0 ? `EXP ${Math.abs(b.daysUntilExpiry)}d ago` : `${b.daysUntilExpiry}d left`;
        lines.push(`    [${daysLabel}] ${b.productName} (Batch ${b.batchNumber}) — Exp ${b.expiryDate} | Qty ${fmtQty(b.quantity)}`);
      }
    }
    lines.push('');
  }

  return { subject, html, text: lines.join('\n') };
}

let cachedEnabledBusinesses: { items: Business[]; fetchedAtMs: number } | null = null;
const dispatchedSentinelSet = new Set<string>();
let dispatchedHydratedFromR2 = false;
const branchLocationCache = new Map<
  string,
  { locations: ActiveBranchRef[]; cachedAtMs: number }
>();
const noAlertCooldownMap = new Map<string, number>();

function markDigestDispatchDone(dispatchId: string): void {
  if (!dispatchId) return;
  dispatchedSentinelSet.add(dispatchId);
  if (dispatchedSentinelSet.size > 2000) {
    const excess = dispatchedSentinelSet.size - 2000;
    const iter = dispatchedSentinelSet.values();
    for (let i = 0; i < excess; i++) {
      const next = iter.next();
      if (next.done) break;
      dispatchedSentinelSet.delete(next.value);
    }
  }
}

async function hydrateDispatchedSentinelsFromR2(): Promise<void> {
  if (dispatchedHydratedFromR2 || !getR2ConfigStatus().configured) {
    dispatchedHydratedFromR2 = true;
    return;
  }
  dispatchedHydratedFromR2 = true;
  try {
    const cached = await getJsonFromR2<{ ids?: string[] }>(DISPATCHED_SENTINEL_R2_KEY);
    if (Array.isArray(cached?.ids)) {
      for (const id of cached.ids.slice(-2000)) {
        if (typeof id === 'string' && id.trim()) {
          dispatchedSentinelSet.add(id.trim());
        }
      }
    }
  } catch {
    // non-fatal
  }
}

async function persistDispatchedSentinelsToR2(): Promise<void> {
  if (!getR2ConfigStatus().configured) return;
  try {
    await putJsonToR2({
      objectKey: DISPATCHED_SENTINEL_R2_KEY,
      data: {
        updatedAt: new Date().toISOString(),
        ids: Array.from(dispatchedSentinelSet).slice(-1500),
      },
    });
  } catch {
    // non-fatal
  }
}

export function invalidateDailyLowStockDigestScheduleCache(businessId?: string): void {
  cachedEnabledBusinesses = null;
  if (businessId) {
    branchLocationCache.delete(businessId);
    for (const key of Array.from(noAlertCooldownMap.keys())) {
      if (key.includes(`__${businessId}__`)) {
        noAlertCooldownMap.delete(key);
      }
    }
  } else {
    branchLocationCache.clear();
    noAlertCooldownMap.clear();
  }
}

async function loadEnabledLowStockBusinesses(): Promise<Business[]> {
  const nowMs = Date.now();
  if (
    cachedEnabledBusinesses &&
    nowMs - cachedEnabledBusinesses.fetchedAtMs < ENABLED_BIZ_CACHE_TTL_MS
  ) {
    return cachedEnabledBusinesses.items;
  }

  if (getR2ConfigStatus().configured) {
    try {
      const r2Cached = await getJsonFromR2<{ fetchedAtMs?: number; items?: Business[] }>(
        ENABLED_BIZ_R2_KEY
      );
      if (
        r2Cached &&
        Array.isArray(r2Cached.items) &&
        Number.isFinite(Number(r2Cached.fetchedAtMs)) &&
        nowMs - Number(r2Cached.fetchedAtMs) < ENABLED_BIZ_CACHE_TTL_MS
      ) {
        cachedEnabledBusinesses = {
          items: r2Cached.items,
          fetchedAtMs: Number(r2Cached.fetchedAtMs),
        };
        return cachedEnabledBusinesses.items;
      }
    } catch {
      // fall through
    }
  }

  const queryRes = await runCloudStructuredQuery({
    from: [{ collectionId: 'businesses' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'lowStockDigestSettings.enabled' },
        op: 'EQUAL',
        value: toCloudFirestoreValue(true),
      },
    },
    limit: 200,
  }).catch(() => ({ ok: false, docs: [] as Array<{ data: Record<string, any> }>, indexMissing: false }));

  let items: Business[] = [];
  if (queryRes.ok) {
    items = queryRes.docs.map((d) => d.data as Business);
  } else if (queryRes.indexMissing) {
    const all = await listCloudDocs('businesses', 200).catch(() => []);
    items = all
      .map((b) => b as Business)
      .filter((b) => Boolean(b?.lowStockDigestSettings?.enabled));
  } else {
    return cachedEnabledBusinesses?.items || [];
  }

  cachedEnabledBusinesses = { items, fetchedAtMs: nowMs };
  if (getR2ConfigStatus().configured) {
    void putJsonToR2({
      objectKey: ENABLED_BIZ_R2_KEY,
      data: { fetchedAtMs: nowMs, items },
    }).catch(() => {});
  }
  return items;
}

export async function loadBusinessInventoryForLowStockDigest(params: {
  businessId: string;
  currency: string;
  includeBatches?: boolean;
  preferredBearerToken?: string;
  bypassCaches?: boolean;
}): Promise<{
  products: Record<string, any>[];
  batches: InventoryBatch[];
  branches: ActiveBranchRef[];
  source: 'r2_mirror' | 'firestore';
}> {
  const { businessId, currency, includeBatches = true, bypassCaches } = params;
  const nowMs = Date.now();

  const mirror = await readR2InventoryMirror(businessId, { bypassCache: bypassCaches }).catch(
    () => null
  );

  let branches: ActiveBranchRef[] = [];
  const cachedBranches = !bypassCaches ? branchLocationCache.get(businessId) : undefined;
  if (cachedBranches && nowMs - cachedBranches.cachedAtMs < BRANCH_CACHE_TTL_MS) {
    branches = cachedBranches.locations;
  } else {
    const locDocs = await queryCloudDocs('locations', 'businessId', businessId, 50).catch(
      () => []
    );
    const sourceLocs =
      locDocs.length > 0
        ? locDocs
        : Array.isArray(mirror?.locations) && mirror.locations.length > 0
        ? mirror.locations
        : [];
    const active = sourceLocs.filter((loc: any) => isActiveLocationDoc(loc));
    branches =
      active.length > 0
        ? active.map((loc: any) => ({
            id: String(loc.id),
            name: String(loc.name || 'Main Branch'),
            ...(loc.code ? { code: String(loc.code) } : {}),
            currency: loc.currency ? String(loc.currency) : currency || 'KES',
          }))
        : [{ id: 'loc-main', name: 'Main Branch', currency: currency || 'KES' }];
    branchLocationCache.set(businessId, { locations: branches, cachedAtMs: nowMs });
  }

  const batchDocs = includeBatches
    ? ((await queryCloudDocs('inventory_batches', 'businessId', businessId, 1000).catch(
        () => []
      )) as InventoryBatch[])
    : [];

  if (mirror && Array.isArray(mirror.products) && mirror.products.length > 0) {
    return {
      products: mirror.products,
      batches: Array.isArray(batchDocs) ? batchDocs : [],
      branches,
      source: 'r2_mirror',
    };
  }

  const fsProducts = await queryCloudDocs(
    'products',
    'businessId',
    businessId,
    1000
  ).catch(() => []);

  return {
    products: Array.isArray(fsProducts) ? fsProducts : [],
    batches: Array.isArray(batchDocs) ? batchDocs : [],
    branches,
    source: 'firestore',
  };
}

export async function dispatchLowStockDigestEmailServer(params: {
  businessId: string;
  dispatchId: string;
  triggerType: 'scheduled' | 'manual';
  dateKey: string;
  recipients: string[];
  snapshot: LowStockDigestSnapshot;
  dispatchedByName?: string;
  idempotentPreconditionExistsFalse?: boolean;
  fallbackBearerToken?: string;
}): Promise<{
  ok: boolean;
  status: number;
  dispatch: LowStockDigestDispatch;
  error?: string;
}> {
  const cleanRecipients = sanitizeRecipientEmails(params.recipients);
  const nowIso = new Date().toISOString();
  const { subject, html, text } = buildLowStockDigestEmailPayload({
    snapshot: params.snapshot,
    triggerType: params.triggerType,
  });

  if (cleanRecipients.length === 0) {
    const skippedDispatch: LowStockDigestDispatch = {
      id: params.dispatchId,
      businessId: params.businessId,
      dateKey: params.dateKey,
      triggerType: params.triggerType,
      channel: 'email',
      recipients: [],
      status: 'skipped',
      subject,
      totalActiveBranches: params.snapshot.totalActiveBranches,
      branchesWithAlerts: params.snapshot.branchesWithAlerts,
      totalOutOfStockCount: params.snapshot.totalOutOfStockCount,
      totalLowStockCount: params.snapshot.totalLowStockCount,
      totalFlaggedCount: params.snapshot.totalFlaggedCount,
      totalEstimatedRestockCost: params.snapshot.totalEstimatedRestockCost,
      errorMessage: 'No valid recipient email addresses configured.',
      dispatchedAt: nowIso,
      ...(params.dispatchedByName ? { dispatchedByName: params.dispatchedByName } : {}),
    };
    return {
      ok: false,
      status: 400,
      dispatch: skippedDispatch,
      error: 'No valid recipient email addresses configured for low-stock digest.',
    };
  }

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const isResendConfigured = Boolean(resendApiKey && resendApiKey !== 'MY_RESEND_API_KEY');
  let providerMessageId: string | undefined;
  let deliveryStatus: 'sent' | 'failed' = 'failed';
  let errorMessage: string | undefined;

  if (!isResendConfigured) {
    errorMessage = 'RESEND_API_KEY is not configured on the server.';
  } else {
    const fromEmail =
      (process.env.RESEND_FROM_EMAIL || '').trim() || 'SokoPoS <onboarding@resend.dev>';
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: cleanRecipients,
          subject,
          html,
          text,
          headers: {
            'X-Entity-Ref-ID': crypto.randomUUID(),
          },
        }),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (resp.ok) {
        deliveryStatus = 'sent';
        providerMessageId = json?.id ? String(json.id) : undefined;
      } else {
        errorMessage = json?.message || `Resend returned HTTP ${resp.status}`;
      }
    } catch (err: any) {
      errorMessage = err?.message || 'Resend network request failed.';
    }
  }

  const dispatchRecord: LowStockDigestDispatch = {
    id: params.dispatchId,
    businessId: params.businessId,
    dateKey: params.dateKey,
    triggerType: params.triggerType,
    channel: 'email',
    recipients: cleanRecipients,
    status: deliveryStatus,
    subject: subject.slice(0, 240),
    totalActiveBranches: params.snapshot.totalActiveBranches,
    branchesWithAlerts: params.snapshot.branchesWithAlerts,
    totalOutOfStockCount: params.snapshot.totalOutOfStockCount,
    totalLowStockCount: params.snapshot.totalLowStockCount,
    totalFlaggedCount: params.snapshot.totalFlaggedCount,
    totalEstimatedRestockCost: params.snapshot.totalEstimatedRestockCost,
    ...(params.snapshot.expirySummary
      ? {
          totalExpiredBatchCount: params.snapshot.expirySummary.totalExpiredCount,
          totalExpiringBatchCount:
            params.snapshot.expirySummary.totalUrgentCount +
            params.snapshot.expirySummary.totalWarningCount,
          totalExpiryAtRiskValue: params.snapshot.expirySummary.totalAtRiskValue,
        }
      : {}),
    ...(providerMessageId ? { providerMessageId: providerMessageId.slice(0, 160) } : {}),
    ...(errorMessage ? { errorMessage: String(errorMessage).slice(0, 500) } : {}),
    dispatchedAt: nowIso,
    ...(params.dispatchedByName ? { dispatchedByName: params.dispatchedByName.slice(0, 160) } : {}),
  };

  await commitCloudWrite(
    {
      collection: 'low_stock_digest_dispatches',
      docId: params.dispatchId,
      data: dispatchRecord,
      ...(params.idempotentPreconditionExistsFalse
        ? { precondition: { exists: false } }
        : {}),
    },
    params.fallbackBearerToken
  ).catch(() => {});

  if (deliveryStatus === 'sent' && params.triggerType === 'scheduled') {
    markDigestDispatchDone(params.dispatchId);
  }

  return {
    ok: deliveryStatus === 'sent',
    status: deliveryStatus === 'sent' ? 200 : isResendConfigured ? 502 : 503,
    dispatch: dispatchRecord,
    ...(errorMessage ? { error: errorMessage } : {}),
  };
}

export class DailyLowStockDigestScheduler {
  private readonly holderId = `lowstock-${crypto.randomUUID()}`;
  private timer: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 5 * 60 * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
      if (!resendApiKey || resendApiKey === 'MY_RESEND_API_KEY') {
        return;
      }

      const lease = await tryAcquireOrRenewCloudLease({
        leaseId: 'daily_low_stock_digest_dispatcher',
        holderId: this.holderId,
        ttlMs: 120_000,
      });
      if (!lease.acquired) return;

      await hydrateDispatchedSentinelsFromR2();

      const businesses = await loadEnabledLowStockBusinesses();
      if (businesses.length === 0) return;

      const now = new Date();
      const nowMs = now.getTime();
      let sentinelDirty = false;

      for (const biz of businesses) {
        if (!biz?.id || biz.id === 'biz-demo' || biz.status === 'suspended') continue;
        const rawCfg = biz.lowStockDigestSettings;
        if (!rawCfg?.enabled) continue;
        const cfg = normalizeLowStockDigestSettings(rawCfg);

        const recipients =
          cfg.recipientEmails.length > 0
            ? cfg.recipientEmails
            : biz.ownerEmail
            ? sanitizeRecipientEmails([biz.ownerEmail])
            : [];
        if (recipients.length === 0) continue;

        const { hour, dateKey } = getLowStockLocalHourAndDateKey(now, cfg.timezone);
        if (hour < cfg.dailyEmailHour) continue;

        const dispatchId = `lowstock__${biz.id}__${dateKey}`.replace(/[^a-zA-Z0-9_.-]/g, '_');
        if (dispatchedSentinelSet.has(dispatchId)) continue;

        const cooldownUntil = noAlertCooldownMap.get(dispatchId) || 0;
        if (nowMs < cooldownUntil) continue;

        const existingMeta = await getCloudDocWithMeta(
          'low_stock_digest_dispatches',
          dispatchId
        ).catch(() => null);
        if (existingMeta?.exists) {
          markDigestDispatchDone(dispatchId);
          sentinelDirty = true;
          continue;
        }

        const { products, batches, branches } = await loadBusinessInventoryForLowStockDigest({
          businessId: biz.id,
          currency: biz.currency || 'KES',
          includeBatches: cfg.includeExpiringBatches,
        });

        const snapshot = evaluateLowStockAcrossBranches({
          businessName: biz.name || 'SokoPoS Store',
          currency: biz.currency || 'KES',
          dateKey,
          products,
          batches,
          branches,
          settings: cfg,
        });

        const hasExpiryAlerts = Boolean(
          snapshot.expirySummary && snapshot.expirySummary.totalFlaggedCount > 0
        );
        if (cfg.sendOnlyWhenAlertsExist && snapshot.totalFlaggedCount === 0 && !hasExpiryAlerts) {
          noAlertCooldownMap.set(dispatchId, nowMs + NO_ALERT_COOLDOWN_MS);
          continue;
        }

        const dispatchRes = await dispatchLowStockDigestEmailServer({
          businessId: biz.id,
          dispatchId,
          triggerType: 'scheduled',
          dateKey,
          recipients,
          snapshot,
          dispatchedByName: 'Automated Low-Stock Scheduler',
          idempotentPreconditionExistsFalse: true,
        });

        if (dispatchRes.ok) {
          sentinelDirty = true;
        }
      }

      if (sentinelDirty) {
        await persistDispatchedSentinelsToR2();
      }
    } catch (err) {
      console.warn('[DailyLowStockDigestScheduler] tick notice:', err);
    } finally {
      this.isTicking = false;
    }
  }
}
