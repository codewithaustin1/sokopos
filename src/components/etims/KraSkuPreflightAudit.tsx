import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Search,
  Sparkles,
  Check,
  X,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import {
  auditCatalogKraCodes,
  downloadSkuPreflightCsv,
  type KraSkuAuditEntry,
  type KraSkuAuditStatus,
} from '../../utils/kraVat3Engine';
import { getKraItemClassification } from '../../utils/etimsFiscalMapper';
import { KraClassificationSelector } from '../common/KraClassificationSelector';

type AuditFilter = 'attention' | KraSkuAuditStatus | 'all';

function getStatusLabel(status: KraSkuAuditStatus): { text: string; className: string } {
  switch (status) {
    case 'valid_8digit':
      return {
        text: 'Verified 8-digit',
        className: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'legacy_10digit':
      return {
        text: 'Legacy 10-digit',
        className: 'text-amber-700 dark:text-amber-400',
      };
    case 'invalid':
      return {
        text: 'Invalid code',
        className: 'text-rose-700 dark:text-rose-400',
      };
    case 'missing':
    default:
      return {
        text: 'Missing code',
        className: 'text-rose-700 dark:text-rose-400',
      };
  }
}

export const KraSkuPreflightAudit: React.FC = () => {
  const {
    products,
    currentBusiness,
    currentLocation,
    updateProduct,
    bulkUpdateProducts,
    showToast,
    soundFx,
  } = usePos();

  const [filter, setFilter] = useState<AuditFilter>('attention');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCode, setBulkCode] = useState('');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [rowDraftCode, setRowDraftCode] = useState('');

  const report = useMemo(
    () => auditCatalogKraCodes(products, currentBusiness?.taxSettings, currentLocation?.id),
    [products, currentBusiness?.taxSettings, currentLocation?.id]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return report.items.filter((item) => {
      if (filter === 'attention' && item.status === 'valid_8digit') return false;
      if (filter !== 'attention' && filter !== 'all' && item.status !== filter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.currentCode.toLowerCase().includes(q) ||
        item.suggestedCode.toLowerCase().includes(q) ||
        item.suggestedLabel.toLowerCase().includes(q)
      );
    });
  }, [report.items, filter, categoryFilter, searchTerm]);

  const highConfidenceUnmapped = useMemo(
    () =>
      report.items.filter(
        (i) => i.status !== 'valid_8digit' && i.confidence === 'high' && Boolean(i.suggestedCode)
      ),
    [report.items]
  );

  const visibleIds = useMemo(() => filteredItems.map((i) => i.productId), [filteredItems]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleRowSelection = (productId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const handleSaveSingleRow = (entry: KraSkuAuditEntry, codeToApply: string) => {
    const cleaned = codeToApply.trim();
    const verified = getKraItemClassification(cleaned);
    if (!verified) {
      showToast(
        'Select a verified 8-digit KRA classification code from the catalog.',
        'error'
      );
      return;
    }
    updateProduct(entry.productId, { itemClassCode: verified.code });
    setEditingProductId(null);
    setRowDraftCode('');
    soundFx.playSuccess();
    showToast(`Assigned ${verified.code} to ${entry.name}.`, 'success');
  };

  const handleApplyBulkCode = () => {
    const verified = getKraItemClassification(bulkCode);
    if (!verified) {
      showToast(
        'Choose a valid 8-digit KRA classification code before applying in bulk.',
        'error'
      );
      return;
    }
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      showToast('Select at least one SKU row first.', 'info');
      return;
    }
    bulkUpdateProducts(
      ids.map((id) => ({ id, updates: { itemClassCode: verified.code } })),
      `Assigned KRA 8-digit code ${verified.code} (${verified.name}) to ${ids.length} SKU(s)`,
      { auditCategory: 'catalog' }
    );
    setSelectedIds(new Set());
    setBulkCode('');
    soundFx.playSuccess();
    showToast(`Updated ${ids.length} SKU(s) to ${verified.code}.`, 'success');
  };

  const handleApplyHighConfidenceSuggestions = () => {
    if (highConfidenceUnmapped.length === 0) {
      showToast('No high-confidence auto-suggestions remain for unmapped SKUs.', 'info');
      return;
    }
    bulkUpdateProducts(
      highConfidenceUnmapped.map((entry) => ({
        id: entry.productId,
        updates: { itemClassCode: entry.suggestedCode },
      })),
      `Auto-mapped ${highConfidenceUnmapped.length} SKU(s) to verified 8-digit KRA codes`,
      { auditCategory: 'catalog' }
    );
    setSelectedIds(new Set());
    soundFx.playSuccess();
    showToast(
      `Mapped ${highConfidenceUnmapped.length} SKU(s) using high-confidence KRA matches.`,
      'success'
    );
  };

  const handleExportCsv = () => {
    downloadSkuPreflightCsv(report, currentBusiness?.name || 'Store');
    showToast(`Exported ${report.totalSkus} SKU audit rows to CSV.`, 'success');
  };

  return (
    <div id="kra-sku-preflight-audit" className="space-y-5">
      {/* Header & Top Actions */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            8-Digit KRA SKU Pre-Flight Audit
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
            Verify every product carries an official 8-digit DigiTax/KRA classification code before checkout so live receipts transmit cleanly without control unit rejections.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {highConfidenceUnmapped.length > 0 && (
            <button
              type="button"
              id="btn-auto-map-high-confidence-skus"
              onClick={handleApplyHighConfidenceSuggestions}
              className="min-h-[38px] px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Auto-Fill Matched ({highConfidenceUnmapped.length})</span>
            </button>
          )}
          <button
            type="button"
            id="btn-export-sku-preflight-csv"
            onClick={handleExportCsv}
            disabled={report.totalSkus === 0}
            className="min-h-[38px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Catalog Readiness
          </div>
          <div
            className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
              report.needsAttentionCount === 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : report.readinessPct >= 75
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {report.readinessPct}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {report.validCount} of {report.totalSkus} SKUs verified
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Needs Attention
          </div>
          <div
            className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
              report.needsAttentionCount > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {report.needsAttentionCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Unverified before checkout
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Missing / Invalid
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {report.missingCount + report.invalidCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {report.missingCount} missing · {report.invalidCount} invalid
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Legacy 10-Digit
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {report.legacyCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Ready to migrate to 8-digit
          </div>
        </div>
      </div>

      {/* Bulk Assignment Toolbar (active when rows selected) */}
      {selectedIds.size > 0 && (
        <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/60 dark:bg-blue-950/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              Bulk assign 8-digit KRA code to {selectedIds.size} selected SKU(s)
            </div>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear selection</span>
            </button>
          </div>
          <div className="flex flex-col lg:flex-row lg:items-end gap-3">
            <div className="flex-1 min-w-0">
              <KraClassificationSelector
                value={bulkCode}
                onChange={setBulkCode}
                autoLabel="Choose a verified 8-digit code..."
                searchLabel="Search verified 1,000-code KRA catalog"
                codeLabel="Target 8-Digit Code"
                darkSupported
              />
            </div>
            <button
              type="button"
              id="btn-apply-bulk-kra-code"
              onClick={handleApplyBulkCode}
              disabled={!bulkCode}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply to {selectedIds.size} SKUs</span>
            </button>
          </div>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'attention', label: 'Needs Attention', count: report.needsAttentionCount },
              { id: 'missing', label: 'Missing', count: report.missingCount },
              { id: 'invalid', label: 'Invalid', count: report.invalidCount },
              { id: 'legacy_10digit', label: 'Legacy 10-Digit', count: report.legacyCount },
              { id: 'valid_8digit', label: 'Verified', count: report.validCount },
              { id: 'all', label: 'All', count: report.totalSkus },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] opacity-80">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter SKUs by category"
            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Categories</option>
            {report.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search SKU, name, code..."
              className="w-full min-h-[38px] pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-blue-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Audit Table */}
      {filteredItems.length === 0 ? (
        <div className="py-10 px-4 text-center border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 space-y-1.5">
          {filter === 'attention' && !searchTerm && categoryFilter === 'all' ? (
            <>
              <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                All SKUs Verified for 8-Digit KRA eTIMS
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Every product in your catalog carries an official 8-digit classification code from the verified DigiTax CSV.
              </p>
            </>
          ) : (
            <>
              <AlertTriangle className="w-6 h-6 text-slate-400 mx-auto" />
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                No Matching SKUs
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Try switching status filters, changing category, or clearing your search query.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
          <table className="w-full text-left text-xs border-collapse min-w-[760px]">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 w-10">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    aria-label="Select all visible SKUs"
                    className="w-4 h-4 rounded cursor-pointer"
                  />
                </th>
                <th className="py-2.5 px-3">Product &amp; SKU</th>
                <th className="py-2.5 px-3">Status &amp; Tax Band</th>
                <th className="py-2.5 px-3">Current Code</th>
                <th className="py-2.5 px-3">Suggested 8-Digit Match</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredItems.map((entry) => {
                const st = getStatusLabel(entry.status);
                const isEditing = editingProductId === entry.productId;
                const isSelected = selectedIds.has(entry.productId);

                return (
                  <React.Fragment key={entry.productId}>
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-3 align-top">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRowSelection(entry.productId)}
                          aria-label={`Select ${entry.name}`}
                          className="w-4 h-4 rounded cursor-pointer mt-0.5"
                        />
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {entry.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          {entry.sku || 'No SKU'} · {entry.category}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className={`font-semibold text-[11px] ${st.className}`}>
                          {st.text}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          Band {entry.resolvedTaxBand} ({Math.round(entry.resolvedTaxRate * 100)}%)
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top">
                        {entry.currentCode ? (
                          <div>
                            <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {entry.currentCode}
                            </div>
                            {entry.currentCodeLabel && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[200px] truncate">
                                {entry.currentCodeLabel}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">Not assigned</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top">
                        {entry.status === 'valid_8digit' ? (
                          <span className="text-[11px] text-slate-400">—</span>
                        ) : (
                          <div>
                            <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {entry.suggestedCode}{' '}
                              <span className="font-sans font-normal text-[11px] text-slate-500 dark:text-slate-400">
                                · {entry.confidence} match
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[230px] truncate">
                              {entry.suggestedLabel}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {entry.status !== 'valid_8digit' && (
                            <button
                              type="button"
                              onClick={() => handleSaveSingleRow(entry, entry.suggestedCode)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-[11px] font-semibold transition cursor-pointer"
                            >
                              Apply {entry.suggestedCode}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingProductId(null);
                                setRowDraftCode('');
                              } else {
                                setEditingProductId(entry.productId);
                                setRowDraftCode(
                                  entry.status === 'valid_8digit'
                                    ? entry.currentCode
                                    : entry.suggestedCode
                                );
                              }
                            }}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition cursor-pointer"
                          >
                            {isEditing ? 'Cancel' : 'Change'}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isEditing && (
                      <tr className="bg-blue-50/40 dark:bg-blue-950/20">
                        <td colSpan={6} className="p-3.5">
                          <div className="flex flex-col lg:flex-row lg:items-end gap-3">
                            <div className="flex-1 min-w-0">
                              <KraClassificationSelector
                                value={rowDraftCode}
                                onChange={setRowDraftCode}
                                autoLabel="Choose verified 8-digit code..."
                                searchLabel={`Assign KRA classification for ${entry.name}`}
                                codeLabel="Verified 8-Digit Code"
                                darkSupported
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => handleSaveSingleRow(entry, rowDraftCode)}
                              className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Save Code</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
