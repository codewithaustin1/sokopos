import React, { useState, useMemo, useEffect } from 'react';
import {
  ClipboardCheck,
  Plus,
  EyeOff,
  ChevronRight,
  Loader2,
  X,
  ShieldCheck,
} from 'lucide-react';
import { StocktakeAudit, StocktakeScope } from '../../types';
import { usePos } from '../../context/PosContext';
import { StocktakeCountWorkspace } from './StocktakeCountWorkspace';

export const StocktakeAuditsConsole: React.FC = () => {
  const {
    stocktakeAudits,
    locations,
    currentLocation,
    currentBusiness,
    categories,
    suppliers,
    can,
    refreshRetailOpsData,
    createStocktakeAudit,
  } = usePos();

  useEffect(() => {
    refreshRetailOpsData(false).catch(() => {});
  }, [refreshRetailOpsData]);

  const currency = currentBusiness?.currency || currentLocation?.currency || 'KES';
  const canConduct = can('conductStocktake') || can('manageInventory');
  const canApprove = can('approveStocktake');

  const [selectedAuditId, setSelectedAuditId] = useState<string | null>(null);
  const [isStartFormOpen, setIsStartFormOpen] = useState(false);

  const [locationId, setLocationId] = useState(currentLocation?.id || '');
  const [scope, setScope] = useState<StocktakeScope>('full_branch');
  const [categoryFilter, setCategoryFilter] = useState(categories[0] || '');
  const [supplierIdFilter, setSupplierIdFilter] = useState(suppliers[0]?.id || '');
  const [blindCount, setBlindCount] = useState(true);
  const [notes, setNotes] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const selectedAudit = useMemo(
    () => (selectedAuditId ? stocktakeAudits.find((a) => a.id === selectedAuditId) || null : null),
    [selectedAuditId, stocktakeAudits]
  );

  const kpis = useMemo(() => {
    let active = 0;
    let pending = 0;
    let approved = 0;
    let netVarianceVal = 0;
    stocktakeAudits.forEach((a) => {
      if (a.status === 'in_progress' || a.status === 'rejected') active += 1;
      if (a.status === 'pending_review') pending += 1;
      if (a.status === 'approved') {
        approved += 1;
        netVarianceVal += Number(a.totalVarianceValue || 0);
      }
    });
    return { active, pending, approved, netVarianceVal };
  }, [stocktakeAudits]);

  if (selectedAudit) {
    return (
      <StocktakeCountWorkspace
        audit={selectedAudit}
        currency={currency}
        onBack={() => setSelectedAuditId(null)}
      />
    );
  }

  const handleStartAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreating(true);
    try {
      const created = await createStocktakeAudit({
        locationId: locationId || currentLocation.id,
        scope,
        categoryFilter: scope === 'category' ? categoryFilter : undefined,
        supplierIdFilter: scope === 'supplier' ? supplierIdFilter : undefined,
        blindCount,
        notes: notes.trim() || undefined,
      });
      setIsStartFormOpen(false);
      setNotes('');
      setSelectedAuditId(created.id);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Active Counts
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {kpis.active}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Open shelf cycle-counts</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Pending Review
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {kpis.pending}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Awaiting manager approval</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Approved Audits
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {kpis.approved}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Posted stock adjustments</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Net Shrinkage / Overage
          </div>
          <div
            className={`text-xl font-extrabold font-mono tabular-nums mt-1 truncate ${
              kpis.netVarianceVal < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {kpis.netVarianceVal >= 0 ? '+' : ''}
            {currency} {kpis.netVarianceVal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Cumulative approved impact</div>
        </div>
      </div>

      {/* Action / Start Audit Form */}
      {isStartFormOpen ? (
        <form
          onSubmit={handleStartAudit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Start New Cycle-Count / Stocktake Audit
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setIsStartFormOpen(false)}
              aria-label="Cancel new audit"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Branch Location
              </label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Audit Scope
              </label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as StocktakeScope)}
                className="w-full min-h-[40px] px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="full_branch">Full Branch Catalog</option>
                <option value="category">By Category</option>
                <option value="supplier">By Supplier</option>
                <option value="low_stock">Low-Stock Watchlist</option>
              </select>
            </div>

            {scope === 'category' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Category
                </label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {scope === 'supplier' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Supplier
                </label>
                <select
                  value={supplierIdFilter}
                  onChange={(e) => setSupplierIdFilter(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Audit Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Monthly beverage aisle audit"
                className="w-full min-h-[40px] px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={blindCount}
                onChange={(e) => setBlindCount(e.target.checked)}
                className="w-4 h-4 accent-blue-600 rounded"
              />
              <EyeOff className="w-4 h-4 text-slate-500" />
              <span>Blind Count (hide system expected stock during physical counting)</span>
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsStartFormOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isCreating}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isCreating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Launch Audit Session</span>
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="flex items-center justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Guided Stocktake &amp; Cycle-Count Audits
            </h3>
            <p className="text-xs text-slate-500">
              Blind physical counts protect inventory accuracy until reviewed and approved by a Manager or Owner.
            </p>
          </div>
          {canConduct && (
            <button
              type="button"
              onClick={() => {
                setLocationId(currentLocation?.id || '');
                setIsStartFormOpen(true);
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Start Stocktake</span>
            </button>
          )}
        </div>
      )}

      {/* Audits List */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {stocktakeAudits.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center">
            <ClipboardCheck className="w-8 h-8 text-slate-400 mb-2.5" aria-hidden="true" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              No stocktake audits recorded yet
            </h4>
            <p className="text-xs text-slate-500 max-w-md mt-1">
              Start a full-branch or category cycle-count. Staff scan shelves blindly while managers review variances before committing adjustments.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {stocktakeAudits.map((audit: StocktakeAudit) => {
              const showVariance =
                audit.status === 'approved' ||
                (audit.status === 'pending_review' && canApprove);

              return (
                <button
                  key={audit.id}
                  type="button"
                  onClick={() => setSelectedAuditId(audit.id)}
                  className="w-full text-left p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold font-mono text-sm text-slate-900 dark:text-white">
                        #{audit.auditNumber}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          audit.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : audit.status === 'pending_review'
                            ? 'text-amber-700 dark:text-amber-400'
                            : audit.status === 'rejected'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-blue-700 dark:text-blue-400'
                        }`}
                      >
                        {audit.status === 'in_progress'
                          ? 'In Progress'
                          : audit.status === 'pending_review'
                          ? 'Pending Manager Approval'
                          : audit.status === 'approved'
                          ? 'Approved'
                          : 'Recount Requested'}
                      </span>
                      {audit.blindCount && (
                        <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                          <EyeOff className="w-3 h-3" /> Blind
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                      <span>{audit.locationName}</span>
                      <span>·</span>
                      <span className="capitalize">{audit.scope.replace('_', ' ')}</span>
                      <span>·</span>
                      <span className="font-mono tabular-nums">
                        {audit.countedSkus} / {audit.totalSkus} SKUs counted
                      </span>
                      <span>·</span>
                      <span>{new Date(audit.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    {showVariance && audit.totalVarianceValue !== undefined && (
                      <div className="text-left sm:text-right font-mono tabular-nums">
                        <div
                          className={`text-xs font-bold ${
                            Number(audit.totalVarianceValue) < 0
                              ? 'text-red-600 dark:text-red-400'
                              : Number(audit.totalVarianceValue) > 0
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {Number(audit.totalVarianceValue) >= 0 ? '+' : ''}
                          {currency}{' '}
                          {Number(audit.totalVarianceValue).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                          })}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {Number(audit.totalVarianceUnits || 0) >= 0 ? '+' : ''}
                          {audit.totalVarianceUnits || 0} units
                        </div>
                      </div>
                    )}

                    <span className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                      {audit.status === 'pending_review' && canApprove ? (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Review</span>
                        </>
                      ) : (
                        <span>Open</span>
                      )}
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
