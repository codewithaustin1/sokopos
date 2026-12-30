import {
  BatchExpirySeverity,
  ExpiryDigestBatchItem,
  ExpiryDigestBranchSummary,
  ExpiryDigestSummary,
  InventoryBatch,
  Product,
} from '../types';

export interface FefoAllocation {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  deductedQty: number;
  remainingQty: number;
  isExpired: boolean;
}

export interface FefoDeductionResult {
  allocations: FefoAllocation[];
  expiredQtyAllocated: number;
  unbatchedRemainder: number;
}

export interface ExpiryKpiSummary {
  expiredCount: number;
  urgentCount: number;
  warningCount: number;
  healthyCount: number;
  expiredUnits: number;
  urgentUnits: number;
  warningUnits: number;
  atRiskValue: number;
  expiredValue: number;
}

export function getTodayDateKey(timeZone = 'Africa/Nairobi', now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value || '';
    const m = parts.find((p) => p.type === 'month')?.value || '';
    const d = parts.find((p) => p.type === 'day')?.value || '';
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback below
  }
  return now.toISOString().slice(0, 10);
}

export function diffDaysFromDateKeys(targetDateKey: string, todayDateKey: string): number {
  const targetMs = Date.parse(`${String(targetDateKey || '').slice(0, 10)}T00:00:00.000Z`);
  const todayMs = Date.parse(`${String(todayDateKey || '').slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return 9999;
  return Math.round((targetMs - todayMs) / (24 * 60 * 60 * 1000));
}

export function classifyBatchExpiry(
  expiryDate: string,
  todayKey: string,
  warningDays = 30,
  urgentDays = 7
): { severity: BatchExpirySeverity; daysUntilExpiry: number } {
  const safeWarning = Math.max(1, Math.min(365, Math.floor(Number(warningDays) || 30)));
  const safeUrgent = Math.max(0, Math.min(safeWarning, Math.floor(Number(urgentDays) || 7)));
  const days = diffDaysFromDateKeys(expiryDate, todayKey);
  if (days < 0) return { severity: 'expired', daysUntilExpiry: days };
  if (days <= safeUrgent) return { severity: 'urgent', daysUntilExpiry: days };
  if (days <= safeWarning) return { severity: 'warning', daysUntilExpiry: days };
  return { severity: 'healthy', daysUntilExpiry: days };
}

export function sortBatchesFefo<T extends Pick<InventoryBatch, 'expiryDate' | 'createdAt'>>(
  batches: T[]
): T[] {
  return [...batches].sort((a, b) => {
    const expCmp = String(a.expiryDate || '').localeCompare(String(b.expiryDate || ''));
    if (expCmp !== 0) return expCmp;
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
}

export function getActiveProductBatchesForLocation(
  batches: InventoryBatch[],
  productId: string,
  locationId: string
): InventoryBatch[] {
  return sortBatchesFefo(
    (Array.isArray(batches) ? batches : []).filter(
      (b) =>
        b &&
        b.productId === productId &&
        b.locationId === locationId &&
        b.status === 'active' &&
        Number(b.quantity) > 0
    )
  );
}

export function computeFefoDeductions(params: {
  batches: InventoryBatch[];
  productId: string;
  locationId: string;
  qtyToDeduct: number;
  todayKey: string;
}): FefoDeductionResult {
  const { batches, productId, locationId, qtyToDeduct, todayKey } = params;
  const targetQty = Math.max(0, Number(qtyToDeduct) || 0);
  if (targetQty <= 0) {
    return { allocations: [], expiredQtyAllocated: 0, unbatchedRemainder: 0 };
  }

  const ordered = getActiveProductBatchesForLocation(batches, productId, locationId);
  const allocations: FefoAllocation[] = [];
  let remainingToAllocate = targetQty;
  let expiredQtyAllocated = 0;

  for (const batch of ordered) {
    if (remainingToAllocate <= 0) break;
    const avail = Math.max(0, Number(batch.quantity) || 0);
    if (avail <= 0) continue;

    const take = Math.min(avail, remainingToAllocate);
    const { severity } = classifyBatchExpiry(batch.expiryDate, todayKey);
    const isExpired = severity === 'expired';
    if (isExpired) {
      expiredQtyAllocated += take;
    }

    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      deductedQty: take,
      remainingQty: Math.max(0, Number((avail - take).toFixed(4))),
      isExpired,
    });
    remainingToAllocate = Math.max(0, Number((remainingToAllocate - take).toFixed(4)));
  }

  return {
    allocations,
    expiredQtyAllocated,
    unbatchedRemainder: remainingToAllocate,
  };
}

export function getEarliestBatchAlertForProduct(params: {
  batches: InventoryBatch[];
  productId: string;
  locationId: string;
  todayKey: string;
  warningDays?: number;
  urgentDays?: number;
}): {
  batch: InventoryBatch;
  severity: BatchExpirySeverity;
  daysUntilExpiry: number;
} | null {
  const ordered = getActiveProductBatchesForLocation(
    params.batches,
    params.productId,
    params.locationId
  );
  if (ordered.length === 0) return null;
  const earliest = ordered[0];
  const { severity, daysUntilExpiry } = classifyBatchExpiry(
    earliest.expiryDate,
    params.todayKey,
    params.warningDays ?? 30,
    params.urgentDays ?? 7
  );
  return { batch: earliest, severity, daysUntilExpiry };
}

export function buildExpirySummaryKpis(
  batches: InventoryBatch[],
  todayKey: string,
  warningDays = 30,
  urgentDays = 7
): ExpiryKpiSummary {
  const summary: ExpiryKpiSummary = {
    expiredCount: 0,
    urgentCount: 0,
    warningCount: 0,
    healthyCount: 0,
    expiredUnits: 0,
    urgentUnits: 0,
    warningUnits: 0,
    atRiskValue: 0,
    expiredValue: 0,
  };

  for (const batch of Array.isArray(batches) ? batches : []) {
    if (!batch || batch.status !== 'active' || Number(batch.quantity) <= 0) continue;
    const qty = Number(batch.quantity) || 0;
    const value = qty * (Number(batch.unitCost) || 0);
    const { severity } = classifyBatchExpiry(batch.expiryDate, todayKey, warningDays, urgentDays);
    if (severity === 'expired') {
      summary.expiredCount += 1;
      summary.expiredUnits += qty;
      summary.expiredValue += value;
      summary.atRiskValue += value;
    } else if (severity === 'urgent') {
      summary.urgentCount += 1;
      summary.urgentUnits += qty;
      summary.atRiskValue += value;
    } else if (severity === 'warning') {
      summary.warningCount += 1;
      summary.warningUnits += qty;
      summary.atRiskValue += value;
    } else {
      summary.healthyCount += 1;
    }
  }

  summary.atRiskValue = Number(summary.atRiskValue.toFixed(2));
  summary.expiredValue = Number(summary.expiredValue.toFixed(2));
  return summary;
}

export function evaluateExpiryAcrossBranches(params: {
  batches: InventoryBatch[];
  products?: Array<Pick<Product, 'id' | 'name' | 'sku' | 'buyingPrice' | 'isDeleted'>>;
  branches: Array<{ id: string; name: string; code?: string }>;
  todayKey: string;
  warningDays?: number;
  urgentDays?: number;
  maxItemsPerBranch?: number;
}): ExpiryDigestSummary {
  const warningDays = Math.max(7, Math.min(180, Math.floor(Number(params.warningDays) || 30)));
  const urgentDays = Math.max(1, Math.min(warningDays, Math.floor(Number(params.urgentDays) || 7)));
  const maxItemsPerBranch = Math.max(5, Math.min(100, Math.floor(Number(params.maxItemsPerBranch) || 25)));

  const productMap = new Map<string, Pick<Product, 'id' | 'name' | 'sku' | 'buyingPrice' | 'isDeleted'>>();
  for (const p of params.products || []) {
    if (p?.id) productMap.set(p.id, p);
  }

  const branchSummaries: ExpiryDigestBranchSummary[] = [];
  let totalExpiredCount = 0;
  let totalUrgentCount = 0;
  let totalWarningCount = 0;
  let totalAtRiskValue = 0;

  for (const branch of params.branches) {
    const flagged: ExpiryDigestBatchItem[] = [];
    let expiredCount = 0;
    let urgentCount = 0;
    let warningCount = 0;
    let branchAtRisk = 0;

    for (const batch of params.batches || []) {
      if (!batch || batch.locationId !== branch.id || batch.status !== 'active') continue;
      const qty = Number(batch.quantity) || 0;
      if (qty <= 0) continue;

      const prod = productMap.get(batch.productId);
      if (prod?.isDeleted) continue;

      const { severity, daysUntilExpiry } = classifyBatchExpiry(
        batch.expiryDate,
        params.todayKey,
        warningDays,
        urgentDays
      );
      if (severity === 'healthy') continue;

      const unitCost =
        Number.isFinite(Number(batch.unitCost)) && Number(batch.unitCost) >= 0
          ? Number(batch.unitCost)
          : Number(prod?.buyingPrice || 0);
      const atRiskValue = Number((qty * unitCost).toFixed(2));

      if (severity === 'expired') expiredCount += 1;
      else if (severity === 'urgent') urgentCount += 1;
      else warningCount += 1;
      branchAtRisk += atRiskValue;

      flagged.push({
        batchId: batch.id,
        productId: batch.productId,
        productName: String(batch.productName || prod?.name || 'Item').slice(0, 140),
        sku: String(batch.sku || prod?.sku || '').slice(0, 80),
        batchNumber: String(batch.batchNumber || '').slice(0, 64),
        expiryDate: String(batch.expiryDate || '').slice(0, 10),
        daysUntilExpiry,
        severity,
        quantity: qty,
        unitCost,
        atRiskValue,
        ...(batch.supplierName ? { supplierName: String(batch.supplierName).slice(0, 120) } : {}),
      });
    }

    flagged.sort((a, b) => {
      if (a.daysUntilExpiry !== b.daysUntilExpiry) return a.daysUntilExpiry - b.daysUntilExpiry;
      return a.productName.localeCompare(b.productName);
    });

    totalExpiredCount += expiredCount;
    totalUrgentCount += urgentCount;
    totalWarningCount += warningCount;
    totalAtRiskValue += branchAtRisk;

    const displayed = flagged.slice(0, maxItemsPerBranch);
    if (flagged.length > 0) {
      branchSummaries.push({
        locationId: branch.id,
        locationName: branch.name,
        ...(branch.code ? { locationCode: branch.code } : {}),
        expiredCount,
        urgentCount,
        warningCount,
        totalFlaggedCount: flagged.length,
        atRiskValue: Number(branchAtRisk.toFixed(2)),
        truncatedCount: Math.max(0, flagged.length - displayed.length),
        batches: displayed,
      });
    }
  }

  return {
    warningDays,
    urgentDays,
    totalExpiredCount,
    totalUrgentCount,
    totalWarningCount,
    totalFlaggedCount: totalExpiredCount + totalUrgentCount + totalWarningCount,
    totalAtRiskValue: Number(totalAtRiskValue.toFixed(2)),
    branches: branchSummaries,
  };
}
