import { Product, Supplier, Transaction } from '../types';

export interface RestockItemPlan {
  product: Product;
  currentStock: number;
  reorderPoint: number;
  isOutOfStock: boolean;
  isLowStock: boolean;
  needsRestock: boolean;
  /** Units currently short of the reorder threshold (0 if stock >= reorderPoint). */
  deficitUnits: number;
  /** Recommended replenishment units (covers reorder buffer or 14 days of sales). */
  suggestedOrderQty: number;
  /** Average daily units sold at this branch based on recorded transactions. */
  avgDailyUnits: number;
  /** Estimated days of stock left at current pace, or null when no sales history exists. */
  daysOfStock: number | null;
  /** Estimated cost to order suggestedOrderQty at current buying price. */
  estimatedOrderCost: number;
  supplierKey: string;
  supplierName: string;
  supplierPhone?: string;
  supplierLeadTimeDays?: number;
}

export interface SupplierRestockGroup {
  supplierKey: string;
  supplierName: string;
  supplierPhone?: string;
  contactPerson?: string;
  leadTimeDays?: number;
  isUnlinked: boolean;
  items: RestockItemPlan[];
  totalUnits: number;
  totalEstimatedCost: number;
  outOfStockCount: number;
  lowStockCount: number;
}

export interface BranchVelocityMap {
  windowDays: number;
  dailyUnitsByProductId: Map<string, number>;
  hasSalesData: boolean;
}

/**
 * Compute per-SKU daily sales velocity for a single branch using recorded transactions.
 * Returns honest null/0 values when there is no recent sales history.
 */
export function computeBranchSalesVelocity(
  transactions: Transaction[],
  locationId: string,
  maxWindowDays = 30
): BranchVelocityMap {
  const dailyUnitsByProductId = new Map<string, number>();
  const now = Date.now();
  const windowMs = maxWindowDays * 24 * 60 * 60 * 1000;
  const cutoffMs = now - windowMs;

  const soldByProduct = new Map<string, number>();
  let earliestMs = Infinity;
  let validTxCount = 0;

  for (const tx of transactions || []) {
    if (!tx || tx.locationId !== locationId || tx.status === 'refunded') continue;
    const txTime = new Date(tx.timestamp).getTime();
    if (Number.isNaN(txTime) || txTime < cutoffMs || txTime > now + 60_000) continue;
    validTxCount += 1;
    if (txTime < earliestMs) earliestMs = txTime;
    for (const item of tx.items || []) {
      if (!item?.productId || !item.quantity) continue;
      soldByProduct.set(
        item.productId,
        (soldByProduct.get(item.productId) || 0) + item.quantity
      );
    }
  }

  if (validTxCount === 0 || !Number.isFinite(earliestMs)) {
    return { windowDays: maxWindowDays, dailyUnitsByProductId, hasSalesData: false };
  }

  const spanDays = Math.min(
    maxWindowDays,
    Math.max(1, Math.ceil((now - earliestMs) / (24 * 60 * 60 * 1000)))
  );

  soldByProduct.forEach((totalSold, productId) => {
    if (totalSold > 0) {
      dailyUnitsByProductId.set(productId, totalSold / spanDays);
    }
  });

  return {
    windowDays: spanDays,
    dailyUnitsByProductId,
    hasSalesData: soldByProduct.size > 0,
  };
}

export function buildRestockPlanForProduct(
  product: Product,
  locationId: string,
  velocity: BranchVelocityMap,
  supplierLookup: Map<string, Supplier>
): RestockItemPlan {
  const currentStock = Math.max(0, product.stockByLocation?.[locationId] ?? 0);
  const reorderPoint = Math.max(0, product.reorderPoint ?? 0);
  const isOutOfStock = currentStock === 0;
  const isLowStock = currentStock > 0 && currentStock <= reorderPoint;
  const needsRestock = currentStock <= reorderPoint;
  const deficitUnits = Math.max(0, reorderPoint - currentStock);

  const avgDailyUnits = velocity.dailyUnitsByProductId.get(product.id) ?? 0;
  const daysOfStock =
    isOutOfStock
      ? 0
      : avgDailyUnits > 0
      ? Math.max(0, Math.round((currentStock / avgDailyUnits) * 10) / 10)
      : null;

  // Target covers either 2x reorder buffer (+5 minimum) or 14 days of branch sales pace
  const velocityTarget = avgDailyUnits > 0 ? Math.ceil(avgDailyUnits * 14) : 0;
  const bufferTarget = Math.max(reorderPoint * 2, reorderPoint + 5);
  const targetStock = Math.max(bufferTarget, velocityTarget);
  const suggestedOrderQty = Math.max(1, targetStock - currentStock);
  const estimatedOrderCost = suggestedOrderQty * Math.max(0, product.buyingPrice || 0);

  const linkedSupplier = product.supplierId ? supplierLookup.get(product.supplierId) : undefined;
  const supplierKey = linkedSupplier?.id || product.supplierId || 'unlinked';
  const supplierName = linkedSupplier?.name || product.supplierName || 'Unlinked Supplier';

  return {
    product,
    currentStock,
    reorderPoint,
    isOutOfStock,
    isLowStock,
    needsRestock,
    deficitUnits,
    suggestedOrderQty,
    avgDailyUnits,
    daysOfStock,
    estimatedOrderCost,
    supplierKey,
    supplierName,
    supplierPhone: linkedSupplier?.phone,
    supplierLeadTimeDays: linkedSupplier?.leadTimeDays,
  };
}

export function buildSupplierRestockGroups(
  plans: RestockItemPlan[],
  supplierLookup: Map<string, Supplier>,
  qtyOverrides: Record<string, number> = {}
): SupplierRestockGroup[] {
  const groupMap = new Map<string, SupplierRestockGroup>();

  for (const plan of plans) {
    if (!plan.needsRestock) continue;
    const orderQty = Math.max(0, qtyOverrides[plan.product.id] ?? plan.suggestedOrderQty);
    const lineCost = orderQty * Math.max(0, plan.product.buyingPrice || 0);

    let group = groupMap.get(plan.supplierKey);
    if (!group) {
      const supplier = plan.supplierKey !== 'unlinked' ? supplierLookup.get(plan.supplierKey) : undefined;
      group = {
        supplierKey: plan.supplierKey,
        supplierName: plan.supplierName,
        supplierPhone: supplier?.phone || plan.supplierPhone,
        contactPerson: supplier?.contactPerson,
        leadTimeDays: supplier?.leadTimeDays ?? plan.supplierLeadTimeDays,
        isUnlinked: plan.supplierKey === 'unlinked',
        items: [],
        totalUnits: 0,
        totalEstimatedCost: 0,
        outOfStockCount: 0,
        lowStockCount: 0,
      };
      groupMap.set(plan.supplierKey, group);
    }

    group.items.push(plan);
    group.totalUnits += orderQty;
    group.totalEstimatedCost += lineCost;
    if (plan.isOutOfStock) group.outOfStockCount += 1;
    else if (plan.isLowStock) group.lowStockCount += 1;
  }

  const groups = Array.from(groupMap.values());
  groups.forEach((g) => {
    g.items.sort((a, b) => {
      if (a.isOutOfStock !== b.isOutOfStock) return a.isOutOfStock ? -1 : 1;
      const dA = a.daysOfStock ?? Number.POSITIVE_INFINITY;
      const dB = b.daysOfStock ?? Number.POSITIVE_INFINITY;
      if (dA !== dB) return dA - dB;
      if (b.deficitUnits !== a.deficitUnits) return b.deficitUnits - a.deficitUnits;
      return a.product.name.localeCompare(b.product.name);
    });
  });

  // Sort unlinked last, otherwise highest urgency / most items first
  groups.sort((a, b) => {
    if (a.isUnlinked !== b.isUnlinked) return a.isUnlinked ? 1 : -1;
    if (b.outOfStockCount !== a.outOfStockCount) return b.outOfStockCount - a.outOfStockCount;
    return b.items.length - a.items.length;
  });

  return groups;
}

export function formatDaysOfStockLabel(daysOfStock: number | null, isOutOfStock: boolean): string {
  if (isOutOfStock) return '0d left';
  if (daysOfStock === null) return 'No pace yet';
  if (daysOfStock < 1) return '<1d left';
  return `~${Math.round(daysOfStock)}d left`;
}

export function buildWhatsAppOrderUrl(phone: string | undefined, message: string): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  // Normalize Kenyan local 07XX/01XX numbers cleanly
  if (digits.startsWith('0') && digits.length === 10) {
    digits = `254${digits.slice(1)}`;
  } else if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('1'))) {
    digits = `254${digits}`;
  }
  if (digits.length < 9) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function formatSupplierRestockText(options: {
  group: SupplierRestockGroup;
  businessName: string;
  branchName: string;
  currency: string;
  includeCosts: boolean;
  qtyOverrides?: Record<string, number>;
}): string {
  const { group, businessName, branchName, currency, includeCosts, qtyOverrides = {} } = options;
  const dateLabel = new Date().toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const lines: string[] = [
    `RESTOCK ORDER — ${businessName}`,
    `Branch: ${branchName}`,
    `Supplier: ${group.supplierName}`,
    `Date: ${dateLabel}`,
    '',
  ];

  let totalUnits = 0;
  let totalCost = 0;

  group.items.forEach((plan, index) => {
    const qty = Math.max(0, qtyOverrides[plan.product.id] ?? plan.suggestedOrderQty);
    if (qty <= 0) return;
    totalUnits += qty;
    const cost = qty * Math.max(0, plan.product.buyingPrice || 0);
    totalCost += cost;
    const stockNote = plan.isOutOfStock ? 'OUT' : `${plan.currentStock} left`;
    const costNote = includeCosts ? ` · Est. ${currency} ${cost.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : '';
    lines.push(`${index + 1}. ${plan.product.name} (${plan.product.sku}) — Qty: ${qty} [Now: ${stockNote}]${costNote}`);
  });

  lines.push('');
  lines.push(`Total Units: ${totalUnits}`);
  if (includeCosts) {
    lines.push(`Estimated Order Total: ${currency} ${totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  }
  lines.push('Please confirm availability and delivery schedule. Thank you.');

  return lines.join('\n');
}

export function formatAllSuppliersRestockText(options: {
  groups: SupplierRestockGroup[];
  businessName: string;
  branchName: string;
  currency: string;
  includeCosts: boolean;
  qtyOverrides?: Record<string, number>;
}): string {
  const { groups, businessName, branchName, currency, includeCosts, qtyOverrides = {} } = options;
  if (groups.length === 0) return '';

  const sections = groups.map((group) =>
    formatSupplierRestockText({
      group,
      businessName,
      branchName,
      currency,
      includeCosts,
      qtyOverrides,
    })
  );

  return sections.join('\n\n────────────────────────\n\n');
}
