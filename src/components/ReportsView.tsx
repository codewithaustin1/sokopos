import React, { useState, useEffect, useMemo } from 'react';
import { FileText, Building2, History, Loader2, FileSpreadsheet, X } from 'lucide-react';
import { usePos } from '../context/PosContext';
import { DateRange } from '../types/reporting';
import { calculateDateRange } from '../utils/dateRangeUtils';
import { GlobalTimeRangeSelector } from './reports/GlobalTimeRangeSelector';
import { ReportViewContainer } from './reports/ReportViewContainer';
import { isSuperAdminEmail } from '../data/initialData';
import { useCloudTransactionArchive } from '../hooks/useCloudTransactionArchive';
import { CloudPaginationControls } from './reports/ReportDataDisplay';

export const ReportsView: React.FC = () => {
  const {
    transactions,
    products,
    locations,
    currentLocation,
    currentBusiness,
    systemUsers,
    currentUser,
    superAdminAuditLogs,
    refreshTenantCustomers,
    refreshTenantSuppliers,
    refreshTenantStaff,
    isDemoSession,
    requireCapability,
    openTaxAndEtimsTab,
    skuKraAuditStats,
  } = usePos();

  const [selectedLocationId, setSelectedLocationId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRange>(() => calculateDateRange('last_7d'));

  useEffect(() => {
    refreshTenantCustomers(false).catch(() => {});
    refreshTenantSuppliers(false).catch(() => {});
    refreshTenantStaff(false).catch(() => {});
  }, [refreshTenantCustomers, refreshTenantSuppliers, refreshTenantStaff]);

  const archive = useCloudTransactionArchive({
    dateRange,
    selectedLocationId,
    initialPageSize: 50,
  });

  const cloudPagination = useMemo<CloudPaginationControls | undefined>(() => {
    if (!archive.isCloudArchiveMode) return undefined;
    return {
      enabled: true,
      pageNumber: archive.pageNumber,
      hasPrev: archive.hasPrev,
      hasNext: archive.hasNext,
      isLoading: archive.isLoading,
      error: archive.error,
      onPrev: archive.goPrev,
      onNext: archive.goNext,
      onFirst: archive.goFirst,
      onRetry: archive.retry,
    };
  }, [
    archive.isCloudArchiveMode,
    archive.pageNumber,
    archive.hasPrev,
    archive.hasNext,
    archive.isLoading,
    archive.error,
    archive.goPrev,
    archive.goNext,
    archive.goFirst,
    archive.retry,
  ]);

  const effectiveTransactions = archive.isCloudArchiveMode ? archive.items : transactions;

  return (
    <div
      id="pos-reports-view"
      className="flex-1 h-full overflow-y-auto bg-slate-50 font-sans selection:bg-blue-600 selection:text-white"
    >
      {/* Sticky Top Header Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200/80 flex items-center justify-center text-blue-700 shrink-0">
            <FileText className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Operations &amp; Financial Reports
              </h1>
              <span className="text-xs font-medium text-slate-600 font-mono tabular-nums">
                {currentBusiness.name} ·{' '}
                {archive.isCloudArchiveMode
                  ? `Page ${archive.pageNumber} (${archive.items.length} receipts)`
                  : `${transactions.length} live receipts`}
              </span>
            </div>
            <p className="text-xs text-slate-600 truncate">
              Audited retail ledger, tax/ETR compliance, margins &amp; inventory valuation
            </p>
          </div>
        </div>

        {/* Global Filters: Branch Selector & Date Range Picker */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <div className="min-h-[40px] flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20">
            <Building2 className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
            <label htmlFor="reports-location-filter-select" className="sr-only">
              Filter reports by branch location
            </label>
            <select
              id="reports-location-filter-select"
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              className="bg-transparent focus:outline-none cursor-pointer font-semibold text-xs text-slate-900 pr-1"
            >
              <option value="all">All Locations</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.city})
                </option>
              ))}
            </select>
          </div>

          <GlobalTimeRangeSelector
            currentRange={dateRange}
            onChange={setDateRange}
            align="right"
          />

          {!isDemoSession &&
            ['business_owner', 'manager', 'accountant', 'super_admin'].includes(
              currentUser?.role || ''
            ) && (
              <button
                type="button"
                id="reports-open-kra-vat3-pack-btn"
                onClick={() => openTaxAndEtimsTab('vat3')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                title={
                  skuKraAuditStats.needsAttentionCount > 0
                    ? `Open KRA iTax VAT3 Pack (${skuKraAuditStats.needsAttentionCount} SKUs need 8-digit codes)`
                    : 'Open KRA iTax VAT3 Filing Pack & SKU Pre-Flight Audit'
                }
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  VAT3 Pack
                  {skuKraAuditStats.needsAttentionCount > 0
                    ? ` · ${skuKraAuditStats.needsAttentionCount} SKU`
                    : ''}
                </span>
              </button>
            )}
        </div>
      </header>

      {/* Main Content: Interactive Report Suite */}
      <main className="p-3 sm:p-6 pb-24 md:pb-12 max-w-7xl mx-auto space-y-4">
        {!isDemoSession && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs"
          >
            <div className="flex items-center gap-2 text-slate-700 tabular-nums">
              <History className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <span>
                {archive.isCloudArchiveMode
                  ? `Paginated 5-year cloud archive · Page ${archive.pageNumber} (${archive.items.length} receipts loaded)`
                  : 'Live 7-day register window (up to 4,000 receipts) · 5-year KRA cloud archive active'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!archive.isCloudArchiveMode && (
                <button
                  type="button"
                  id="reports-open-5y-archive-btn"
                  onClick={() => setDateRange(calculateDateRange('last_5y'))}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs transition cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <History className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                  <span>Browse 5-Year Archive</span>
                </button>
              )}

              {archive.isCloudArchiveMode && (
                archive.isExporting ? (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-800 font-semibold font-mono tabular-nums text-xs">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" aria-hidden="true" />
                      <span>
                        Exporting {(archive.exportProgressCount ?? 0).toLocaleString()} receipts...
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={archive.cancelFullRangeExport}
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 font-semibold text-xs cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Cancel</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    id="reports-export-full-range-csv-btn"
                    onClick={() => {
                      if (!requireCapability('advancedReportsAndExport')) return;
                      archive.exportFullRangeCsv();
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs transition cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>Export Full Range CSV</span>
                  </button>
                )
              )}
            </div>
          </div>
        )}

        <ReportViewContainer
          transactions={effectiveTransactions}
          products={products}
          locations={locations}
          cashiers={systemUsers}
          currentBusiness={currentBusiness}
          currentLocation={currentLocation}
          currentUserEmail={
            !currentUser?.email || isSuperAdminEmail(currentUser.email)
              ? 'support@sokopos.co.ke'
              : currentUser.email
          }
          auditLogs={superAdminAuditLogs}
          dateRange={dateRange}
          selectedLocationId={selectedLocationId}
          cloudPagination={cloudPagination}
          cloudPageSize={archive.pageSize}
          onCloudPageSizeChange={archive.setPageSize}
          onExportFullRangeCsv={archive.exportFullRangeCsv}
          onCancelFullRangeExport={archive.cancelFullRangeExport}
          isExportingFullRange={archive.isExporting}
          exportProgressCount={archive.exportProgressCount}
        />
      </main>
    </div>
  );
};
