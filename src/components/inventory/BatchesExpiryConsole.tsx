import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  PackagePlus,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { InventoryBatch, InventoryBatchStatus } from '../../types';
import {
  buildExpirySummaryKpis,
  classifyBatchExpiry,
  getTodayDateKey,
  sortBatchesFefo,
} from '../../utils/batchExpiryEngine';

type ExpiryFilterMode =
  | 'all_active'
  | 'expired'
  | 'urgent'
  | 'warning'
  | 'healthy'
  | 'quarantined'
  | 'written_off'
  | 'depleted';

const WARNING_WINDOW_OPTIONS = [14, 30, 60, 90] as const;

function addDaysToDateKey(dateKey: string, days: number): string {
  const baseMs = Date.parse(`${dateKey}T00:00:00.000Z`);
  if (!Number.isFinite(baseMs)) return dateKey;
  return new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function fmtMoney(currency: string, n: number): string {
  return `${currency} ${Number(n || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const BatchesExpiryConsole: React.FC = () => {
  const {
    inventoryBatches,
    isBatchesLoading,
    products,
    locations,
    suppliers,
    currentLocation,
    currentBusiness,
    addInventoryBatch,
    updateInventoryBatchStatus,
    writeOffInventoryBatch,
    deleteInventoryBatch,
    can,
    isSuperAdmin,
  } = usePos();

  const canManage = can('manageInventory') || isSuperAdmin;
  const canViewCost = can('viewCostPrice') || isSuperAdmin;
  const currency = currentBusiness?.currency || currentLocation?.currency || 'KES';
  const timezone = currentBusiness?.lowStockDigestSettings?.timezone || 'Africa/Nairobi';
  const defaultWarningDays = currentBusiness?.lowStockDigestSettings?.expiryWarningDays ?? 30;
  const defaultUrgentDays = currentBusiness?.lowStockDigestSettings?.expiryUrgentDays ?? 7;

  const todayKey = useMemo(() => getTodayDateKey(timezone), [timezone]);

  const [warningDays, setWarningDays] = useState<number>(defaultWarningDays);
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<ExpiryFilterMode>('all_active');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Log Batch modal
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formLocationId, setFormLocationId] = useState<string>(currentLocation.id);
  const [formProductId, setFormProductId] = useState<string>('');
  const [formBatchNumber, setFormBatchNumber] = useState<string>('');
  const [formExpiryDate, setFormExpiryDate] = useState<string>(addDaysToDateKey(todayKey, 30));
  const [formQuantity, setFormQuantity] = useState<string>('1');
  const [formUnitCost, setFormUnitCost] = useState<string>('');
  const [formSupplierId, setFormSupplierId] = useState<string>('');
  const [formReferenceCode, setFormReferenceCode] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');

  // Write-off confirmation modal
  const [writeOffTarget, setWriteOffTarget] = useState<InventoryBatch | null>(null);
  const [deductOnWriteOff, setDeductOnWriteOff] = useState<boolean>(true);
  const [writeOffReason, setWriteOffReason] = useState<string>('Expired stock write-off');
  const [isWritingOff, setIsWritingOff] = useState(false);

  const urgentDays = Math.max(1, Math.min(warningDays, defaultUrgentDays));

  const locationMap = useMemo(
    () => new Map(locations.map((loc) => [loc.id, loc])),
    [locations]
  );

  const activeProducts = useMemo(
    () =>
      products
        .filter((p) => !p.isDeleted && p.itemTypeCode !== '3')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [products]
  );

  const branchScopedBatches = useMemo(() => {
    if (branchFilter === 'all') return inventoryBatches;
    return inventoryBatches.filter((b) => b.locationId === branchFilter);
  }, [inventoryBatches, branchFilter]);

  const kpis = useMemo(
    () => buildExpirySummaryKpis(branchScopedBatches, todayKey, warningDays, urgentDays),
    [branchScopedBatches, todayKey, warningDays, urgentDays]
  );

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = branchScopedBatches.filter((batch) => {
      if (q) {
        const locName = locationMap.get(batch.locationId)?.name || '';
        const haystack = [
          batch.productName,
          batch.sku,
          batch.batchNumber,
          batch.supplierName || '',
          batch.referenceCode || '',
          locName,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (statusFilter === 'quarantined') return batch.status === 'quarantined';
      if (statusFilter === 'written_off') return batch.status === 'written_off';
      if (statusFilter === 'depleted') return batch.status === 'depleted';

      if (batch.status !== 'active' || Number(batch.quantity) <= 0) return false;
      if (statusFilter === 'all_active') return true;

      const { severity } = classifyBatchExpiry(batch.expiryDate, todayKey, warningDays, urgentDays);
      return severity === statusFilter;
    });

    return sortBatchesFefo(list);
  }, [branchScopedBatches, searchQuery, statusFilter, locationMap, todayKey, warningDays, urgentDays]);

  const openLogModal = () => {
    setFormLocationId(branchFilter !== 'all' ? branchFilter : currentLocation.id);
    setFormProductId('');
    setFormBatchNumber('');
    setFormExpiryDate(addDaysToDateKey(todayKey, 30));
    setFormQuantity('1');
    setFormUnitCost('');
    setFormSupplierId('');
    setFormReferenceCode('');
    setFormNotes('');
    setIsLogModalOpen(true);
  };

  const handleProductPick = (prodId: string) => {
    setFormProductId(prodId);
    const prod = activeProducts.find((p) => p.id === prodId);
    if (!prod) return;
    if (canViewCost && Number.isFinite(prod.buyingPrice)) {
      setFormUnitCost(String(prod.buyingPrice || 0));
    }
    if (prod.supplierId) {
      setFormSupplierId(prod.supplierId);
    }
    if (prod.defaultShelfLifeDays && prod.defaultShelfLifeDays > 0) {
      setFormExpiryDate(addDaysToDateKey(todayKey, prod.defaultShelfLifeDays));
    }
  };

  const handleLogBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !formProductId) return;
    setIsSubmitting(true);
    try {
      const selectedSupplier = suppliers.find((s) => s.id === formSupplierId);
      const parsedQty = Math.max(0, Number(formQuantity) || 0);
      const parsedCost =
        formUnitCost.trim() !== '' && Number.isFinite(Number(formUnitCost))
          ? Math.max(0, Number(formUnitCost))
          : undefined;
      const created = await addInventoryBatch({
        locationId: formLocationId || currentLocation.id,
        productId: formProductId,
        batchNumber: formBatchNumber.trim(),
        expiryDate: formExpiryDate.trim(),
        quantity: parsedQty,
        unitCost: parsedCost,
        supplierId: selectedSupplier?.id,
        supplierName: selectedSupplier?.name,
        sourceType: 'manual',
        referenceCode: formReferenceCode.trim() || undefined,
        notes: formNotes.trim() || undefined,
      });
      if (created) {
        setIsLogModalOpen(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (batch: InventoryBatch, nextStatus: InventoryBatchStatus) => {
    if (!canManage) return;
    await updateInventoryBatchStatus(batch.id, nextStatus);
  };

  const handleConfirmWriteOff = async () => {
    if (!writeOffTarget || !canManage) return;
    setIsWritingOff(true);
    try {
      const ok = await writeOffInventoryBatch({
        batchId: writeOffTarget.id,
        deductFromProductStock: deductOnWriteOff,
        reason: writeOffReason.trim() || 'Expired stock write-off',
      });
      if (ok) {
        setWriteOffTarget(null);
      }
    } finally {
      setIsWritingOff(false);
    }
  };

  const handleDelete = async (batch: InventoryBatch) => {
    if (!canManage) return;
    await deleteInventoryBatch(batch.id);
  };

  const renderSeverityBadge = (batch: InventoryBatch) => {
    if (batch.status === 'quarantined') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          Quarantined
        </span>
      );
    }
    if (batch.status === 'written_off') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Written Off
        </span>
      );
    }
    if (batch.status === 'depleted') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
          Depleted
        </span>
      );
    }
    const { severity, daysUntilExpiry } = classifyBatchExpiry(
      batch.expiryDate,
      todayKey,
      warningDays,
      urgentDays
    );
    if (severity === 'expired') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          Expired ({Math.abs(daysUntilExpiry)}d ago)
        </span>
      );
    }
    if (severity === 'urgent') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">
          Urgent ({daysUntilExpiry}d left)
        </span>
      );
    }
    if (severity === 'warning') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          Expiring ({daysUntilExpiry}d left)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
        Healthy ({daysUntilExpiry}d left)
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('expired')}
          className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
            statusFilter === 'expired'
              ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/40'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-rose-700 dark:text-rose-400 uppercase tracking-wide">
            <span>Expired Batches</span>
            <ShieldAlert className="w-3.5 h-3.5" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.expiredCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {kpis.expiredUnits} units active on shelf
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('urgent')}
          className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
            statusFilter === 'urgent'
              ? 'border-orange-400 bg-orange-50 dark:bg-orange-950/40'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-orange-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-orange-700 dark:text-orange-400 uppercase tracking-wide">
            <span>Urgent (≤ {urgentDays}d)</span>
            <AlertTriangle className="w-3.5 h-3.5" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.urgentCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {kpis.urgentUnits} units · markdown priority
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('warning')}
          className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
            statusFilter === 'warning'
              ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide">
            <span>Expiring Soon (≤ {warningDays}d)</span>
            <CalendarClock className="w-3.5 h-3.5" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {kpis.warningCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {kpis.warningUnits} units inside window
          </div>
        </button>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wide">
            <span>{canViewCost ? 'At-Risk Cost Value' : 'Healthy Batches'}</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
            {canViewCost ? fmtMoney(currency, kpis.atRiskValue) : kpis.healthyCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {canViewCost
              ? `Expired: ${fmtMoney(currency, kpis.expiredValue)}`
              : `Outside ${warningDays}-day window`}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search product, SKU, batch #, supplier..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            aria-label="Filter by branch"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Branches</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ExpiryFilterMode)}
            aria-label="Filter by batch status"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            <option value="all_active">Active Batches (FEFO)</option>
            <option value="expired">Expired Only</option>
            <option value="urgent">Urgent (≤ {urgentDays}d)</option>
            <option value="warning">Expiring Soon (≤ {warningDays}d)</option>
            <option value="healthy">Healthy (&gt; {warningDays}d)</option>
            <option value="quarantined">Quarantined</option>
            <option value="written_off">Written Off</option>
            <option value="depleted">Depleted (0 qty)</option>
          </select>

          <select
            value={warningDays}
            onChange={(e) => setWarningDays(Number(e.target.value))}
            aria-label="Warning window days"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-mono tabular-nums"
          >
            {WARNING_WINDOW_OPTIONS.map((days) => (
              <option key={days} value={days}>
                Window: {days}d
              </option>
            ))}
          </select>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openLogModal}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Batch</span>
          </button>
        )}
      </div>

      {/* FEFO Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {isBatchesLoading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
            <span>Loading FEFO inventory batches...</span>
          </div>
        ) : filteredBatches.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <PackagePlus className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No matching batches
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Batch expiry tracking is optional per product. Log a batch for perishable items like
              dairy, bread, or pharmaceuticals to enable automatic FEFO checkout deduction and daily
              digest alerts.
            </p>
            {canManage && inventoryBatches.length === 0 && (
              <button
                type="button"
                onClick={openLogModal}
                className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Log First Batch</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3.5">Product</th>
                  <th className="py-2.5 px-3">Batch #</th>
                  <th className="py-2.5 px-3">Branch</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Qty Left</th>
                  {canViewCost && <th className="py-2.5 px-3 text-right">Cost Value</th>}
                  <th className="py-2.5 px-3">Supplier</th>
                  {canManage && <th className="py-2.5 px-3.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredBatches.map((batch) => {
                  const qty = Number(batch.quantity) || 0;
                  const val = qty * (Number(batch.unitCost) || 0);
                  const branchName = locationMap.get(batch.locationId)?.name || batch.locationId;
                  return (
                    <tr
                      key={batch.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="py-2.5 px-3.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {batch.productName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {batch.sku || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {batch.batchNumber}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {branchName}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {batch.expiryDate}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{renderSeverityBadge(batch)}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {qty}
                        <span className="text-[10px] font-normal text-slate-400 ml-1">
                          / {batch.initialQuantity}
                        </span>
                      </td>
                      {canViewCost && (
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {fmtMoney(currency, val)}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-[160px] truncate">
                        {batch.supplierName || '—'}
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {batch.status === 'active' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleStatusChange(batch, 'quarantined')}
                                  className="px-2 py-1 rounded-md border border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/50 text-[11px] font-semibold cursor-pointer"
                                >
                                  Quarantine
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWriteOffTarget(batch);
                                    setDeductOnWriteOff(true);
                                    setWriteOffReason('Expired stock write-off');
                                  }}
                                  className="px-2 py-1 rounded-md border border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-[11px] font-semibold cursor-pointer"
                                >
                                  Write Off
                                </button>
                              </>
                            )}
                            {batch.status === 'quarantined' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleStatusChange(batch, 'active')}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-[11px] font-semibold cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Restore</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWriteOffTarget(batch);
                                    setDeductOnWriteOff(true);
                                    setWriteOffReason('Quarantined batch write-off');
                                  }}
                                  className="px-2 py-1 rounded-md border border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-[11px] font-semibold cursor-pointer"
                                >
                                  Write Off
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDelete(batch)}
                              aria-label={`Delete batch ${batch.batchNumber}`}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Log Batch Modal */}
      {isLogModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Log Inventory Batch
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Automatically enables FEFO expiry tracking on the selected product.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsLogModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleLogBatchSubmit} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Branch *
                  </label>
                  <select
                    required
                    value={formLocationId}
                    onChange={(e) => setFormLocationId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Supplier
                  </label>
                  <select
                    value={formSupplierId}
                    onChange={(e) => setFormSupplierId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">None / Unassigned</option>
                    {suppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Product *
                </label>
                <select
                  required
                  value={formProductId}
                  onChange={(e) => handleProductPick(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Select product...</option>
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku || 'No SKU'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Batch / Lot # *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={64}
                    value={formBatchNumber}
                    onChange={(e) => setFormBatchNumber(e.target.value)}
                    placeholder="e.g. LOT-2026-04A"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Expiry Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formExpiryDate}
                    onChange={(e) => setFormExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Quantity *
                  </label>
                  <input
                    type="number"
                    required
                    min={0.01}
                    step="any"
                    value={formQuantity}
                    onChange={(e) => setFormQuantity(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>

                {canViewCost && (
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Unit Cost ({currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={formUnitCost}
                      onChange={(e) => setFormUnitCost(e.target.value)}
                      placeholder="Auto"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Invoice / GRN Ref
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={formReferenceCode}
                    onChange={(e) => setFormReferenceCode(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Storage bay, shelf location, or supplier notice..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsLogModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Batch</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Write-off Confirmation Modal */}
      {writeOffTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Write Off Batch {writeOffTarget.batchNumber}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {writeOffTarget.productName} · {writeOffTarget.quantity} unit
                  {writeOffTarget.quantity === 1 ? '' : 's'} remaining (Exp {writeOffTarget.expiryDate})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWriteOffTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close write-off modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={deductOnWriteOff}
                onChange={(e) => setDeductOnWriteOff(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  Deduct {writeOffTarget.quantity} units from branch product stock
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Logs a stock adjustment so POS availability matches the shelf immediately.
                </div>
              </div>
            </label>

            <div className="text-xs">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Reason
              </label>
              <input
                type="text"
                maxLength={200}
                value={writeOffReason}
                onChange={(e) => setWriteOffReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setWriteOffTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmWriteOff()}
                disabled={isWritingOff}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {isWritingOff && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Write-Off</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
