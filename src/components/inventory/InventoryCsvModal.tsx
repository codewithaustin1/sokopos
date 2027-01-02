import React, { useMemo, useState, useEffect, useId } from 'react';
import {
  X,
  Upload,
  Download,
  FileSpreadsheet,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import {
  analyzeImportedProductsCsv,
  countCsvDataRows,
  downloadProductCsvTemplate,
  MAX_CSV_FILE_BYTES,
  MAX_CSV_ROWS,
  ParsedCsvProductRow,
} from '../../utils/inventoryCsv';
import { getRequiredTierForProductCount } from '../../utils/subscriptionEntitlements';
import { digitaxService } from '../../services/digitaxService';
import { resolvePreservedProductItemClassCode } from '../../utils/etimsFiscalMapper';
import { isDemoBusinessId } from '../../lib/firestoreService';
import { isEtimsRelayEnabled } from '../../utils/etimsDisplay';
import { auth } from '../../lib/firebase';
import { ModalOverlay } from '../common/MotionPrimitives';
import { Product } from '../../types';

const AUTO_CATEGORY_PALETTE = [
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#0891b2',
  '#4f46e5',
  '#65a30d',
];

type PreviewFilter = 'all' | 'needs_review' | 'errors' | 'warnings' | 'new' | 'duplicates';

interface PostImportSyncState {
  addedCount: number;
  updatedCount: number;
  resetDigitaxCount: number;
  awaitingServerSave: boolean;
  productsToSync: Product[];
  syncStatus: 'idle' | 'syncing' | 'done';
  syncTotal: number;
  syncProcessed: number;
  syncedOk: number;
  syncFailed: number;
  firstSyncError: string | null;
}

interface InventoryCsvModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const InventoryCsvModal: React.FC<InventoryCsvModalProps> = ({ isOpen, onClose }) => {
  const {
    products,
    categories,
    suppliers,
    locations,
    currentLocation,
    currentBusiness,
    isOnline,
    addCategory,
    bulkAddProducts,
    bulkUpdateProducts,
    showToast,
    entitlements,
    isSuperAdmin,
    openUpgradePrompt,
  } = usePos();

  const [fileName, setFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState('');
  const [pasteMode, setPasteMode] = useState(false);
  const [duplicatePolicy, setDuplicatePolicy] = useState<'skip' | 'update'>('skip');
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [showAllRows, setShowAllRows] = useState(false);
  const [postImport, setPostImport] = useState<PostImportSyncState | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const titleId = useId();
  const pasteAreaId = useId();
  const duplicatePolicyId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && postImport?.syncStatus !== 'syncing') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, postImport?.syncStatus]);

  const parsed = useMemo(() => {
    if (!csvText.trim() || uploadError) {
      return {
        headers: [] as string[],
        unrecognizedHeaders: [] as string[],
        missingRequiredColumns: [] as string[],
        detectedFormat: 'sokopos' as const,
        skippedNoteRows: 0,
        newCategories: [] as string[],
        rows: [] as ParsedCsvProductRow[],
      };
    }
    return analyzeImportedProductsCsv(
      csvText,
      products,
      suppliers,
      locations,
      currentLocation.id,
      categories
    );
  }, [csvText, uploadError, products, suppliers, locations, currentLocation.id, categories]);

  const counts = useMemo(() => {
    let validNew = 0;
    let duplicates = 0;
    let errors = 0;
    let warnings = 0;
    let needsReview = 0;
    let unverifiedKra = 0;
    let services = 0;
    let digitaxResetsOnUpdate = 0;

    parsed.rows.forEach((r) => {
      const hasErrors = r.errors.length > 0 || r.status === 'error';
      const hasWarnings = r.warnings.length > 0;
      if (hasErrors) errors += 1;
      if (hasWarnings) warnings += 1;
      if (hasErrors || hasWarnings) needsReview += 1;
      if (r.isUnverifiedKraCode) unverifiedKra += 1;

      if (r.status === 'new') {
        validNew += 1;
        if (r.draft.itemTypeCode === '3') services += 1;
      } else if (r.status === 'duplicate') {
        duplicates += 1;
        if (r.digitaxMetadataChanged) digitaxResetsOnUpdate += 1;
      }
    });

    return {
      validNew,
      duplicates,
      errors,
      warnings,
      needsReview,
      unverifiedKra,
      services,
      digitaxResetsOnUpdate,
    };
  }, [parsed.rows]);

  const filteredRows = useMemo(() => {
    switch (previewFilter) {
      case 'needs_review':
        return parsed.rows.filter((r) => r.errors.length > 0 || r.warnings.length > 0);
      case 'errors':
        return parsed.rows.filter((r) => r.errors.length > 0 || r.status === 'error');
      case 'warnings':
        return parsed.rows.filter((r) => r.warnings.length > 0);
      case 'new':
        return parsed.rows.filter((r) => r.status === 'new');
      case 'duplicates':
        return parsed.rows.filter((r) => r.status === 'duplicate');
      default:
        return parsed.rows;
    }
  }, [parsed.rows, previewFilter]);

  // Never hide errors or warnings past row 50
  const isReviewFilter =
    previewFilter === 'needs_review' ||
    previewFilter === 'errors' ||
    previewFilter === 'warnings';
  const visibleRows =
    isReviewFilter || showAllRows ? filteredRows : filteredRows.slice(0, 50);
  const hiddenCount = Math.max(0, filteredRows.length - visibleRows.length);

  const branchStockColumnExample = useMemo(() => {
    if (locations.length === 0) return 'Stock';
    if (locations.length === 1) return `Stock (${locations[0].name})`;
    return locations.map((loc) => `Stock (${loc.name})`).join(', ');
  }, [locations]);

  const canOfferDigitaxSync =
    isOnline &&
    Boolean(auth.currentUser) &&
    !isDemoBusinessId(currentBusiness?.id) &&
    isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness);

  const validateCsvContentLimits = (text: string): string | null => {
    const byteSize = new Blob([text]).size;
    if (byteSize > MAX_CSV_FILE_BYTES) {
      const sizeMb = (byteSize / (1024 * 1024)).toFixed(1);
      return `CSV content is ${sizeMb} MB, which exceeds the 5 MB limit per upload. Split the file into smaller batches and try again.`;
    }
    const rowCount = countCsvDataRows(text);
    if (rowCount > MAX_CSV_ROWS) {
      return `CSV contains ${rowCount.toLocaleString()} data rows, which exceeds the 5,000-row limit per upload. Split the spreadsheet into batches of 5,000 rows or fewer.`;
    }
    return null;
  };

  const handleFileChange = (file: File | undefined, inputEl?: HTMLInputElement | null) => {
    if (!file) return;
    setPreviewFilter('all');
    setShowAllRows(false);
    setPostImport(null);

    if (file.size > MAX_CSV_FILE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      const msg = `"${file.name}" is ${sizeMb} MB, which exceeds the 5 MB upload limit. Split the CSV into smaller files (max 5 MB / 5,000 rows) and try again.`;
      setFileName(null);
      setCsvText('');
      setUploadError(msg);
      if (inputEl) inputEl.value = '';
      showToast(msg, 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      const limitErr = validateCsvContentLimits(content);
      if (limitErr) {
        setFileName(null);
        setCsvText('');
        setUploadError(limitErr);
        if (inputEl) inputEl.value = '';
        showToast(limitErr, 'error');
        return;
      }
      setUploadError(null);
      setFileName(file.name);
      setCsvText(content);
    };
    reader.onerror = () => {
      const msg = `Could not read "${file.name}". Please verify it is a valid UTF-8 CSV file.`;
      setFileName(null);
      setCsvText('');
      setUploadError(msg);
      if (inputEl) inputEl.value = '';
      showToast(msg, 'error');
    };
    reader.readAsText(file);
  };

  const handlePastedCsvChange = (raw: string) => {
    setPreviewFilter('all');
    setShowAllRows(false);
    setFileName(null);
    if (!raw.trim()) {
      setUploadError(null);
      setCsvText(raw);
      return;
    }
    const limitErr = validateCsvContentLimits(raw);
    if (limitErr) {
      setUploadError(limitErr);
      setCsvText('');
      showToast(limitErr, 'error');
      return;
    }
    setUploadError(null);
    setCsvText(raw);
  };

  const handleClose = () => {
    setCsvText('');
    setFileName(null);
    setUploadError(null);
    setPasteMode(false);
    setPreviewFilter('all');
    setShowAllRows(false);
    setPostImport(null);
    onClose();
  };

  const handleImportCommit = async () => {
    if (parsed.missingRequiredColumns.length > 0) {
      showToast(
        `Missing required CSV columns: ${parsed.missingRequiredColumns.join(', ')}`,
        'error'
      );
      return;
    }

    const newDrafts = parsed.rows.filter((r) => r.status === 'new').map((r) => r.draft);
    const duplicateRowsToUpdate =
      duplicatePolicy === 'update'
        ? parsed.rows.filter((r) => r.status === 'duplicate' && r.matchedProductId)
        : [];

    const existingById = new Map(products.map((p) => [p.id, p]));
    const updatedProductsNeedingResync: Product[] = [];

    const dupUpdates = duplicateRowsToUpdate.map((r) => {
      const updates: Partial<Product> = {
        name: r.draft.name,
        category: r.draft.category,
        supplierId: r.draft.supplierId,
        supplierName: r.draft.supplierName,
        buyingPrice: r.draft.buyingPrice,
        sellingPrice: r.draft.sellingPrice,
        unit: r.draft.unit,
        reorderPoint: r.draft.reorderPoint,
        description: r.draft.description,
      };
      // Only overwrite optional KRA/DigiTax fields explicitly present in this CSV row
      for (const field of r.providedOptionalFields) {
        (updates as Record<string, unknown>)[field] = r.draft[field];
      }
      const existing = existingById.get(r.matchedProductId!);
      if (existing && (r.digitaxMetadataChanged || !existing.digitaxItemId)) {
        updatedProductsNeedingResync.push({
          ...existing,
          ...updates,
          digitaxItemId: r.digitaxMetadataChanged ? undefined : existing.digitaxItemId,
        });
      }
      return {
        id: r.matchedProductId!,
        updates,
      };
    });

    const resetDigitaxCount = duplicateRowsToUpdate.filter(
      (r) => r.digitaxMetadataChanged && Boolean(existingById.get(r.matchedProductId!)?.digitaxItemId)
    ).length;

    if (newDrafts.length === 0 && dupUpdates.length === 0) {
      showToast('No valid rows ready to import.', 'warning');
      return;
    }

    if (newDrafts.length > 0) {
      const maxProducts = isSuperAdmin ? -1 : entitlements.limits.maxProducts;
      if (maxProducts > 0 && products.length + newDrafts.length > maxProducts) {
        openUpgradePrompt({
          title: 'CSV Import Exceeds Product Limit',
          description: `Importing ${newDrafts.length} new SKUs would bring your catalog to ${
            products.length + newDrafts.length
          } products, exceeding the ${maxProducts}-SKU cap on ${entitlements.tierName}.`,
          requiredTier: getRequiredTierForProductCount(products.length + newDrafts.length),
          featureLabel: 'Unlimited Product Catalog',
          quotaMetric: {
            label: 'Inventory SKUs',
            used: products.length,
            limit: maxProducts,
          },
        });
        return;
      }
    }

    // Auto-create any categories referenced by rows that do not exist yet
    const categoriesToCreate = new Map<string, string>();
    const activeRows = [
      ...parsed.rows.filter((r) => r.status === 'new'),
      ...duplicateRowsToUpdate,
    ];
    const existingCatSet = new Set(categories.map((c) => c.trim().toLowerCase()));
    existingCatSet.add('all');
    for (const row of activeRows) {
      const cat = row.draft.category?.trim();
      if (!cat) continue;
      const key = cat.toLowerCase();
      if (!existingCatSet.has(key) && !categoriesToCreate.has(key)) {
        categoriesToCreate.set(key, cat);
      }
    }

    if (categoriesToCreate.size > 0) {
      const names = Array.from(categoriesToCreate.values());
      for (let i = 0; i < names.length; i += 1) {
        try {
          await addCategory({
            name: names[i],
            description: 'Created automatically during CSV import',
            color: AUTO_CATEGORY_PALETTE[i % AUTO_CATEGORY_PALETTE.length],
          });
        } catch {
          // Ignore duplicate race if category was added concurrently
        }
      }
    }

    const shouldShowSyncSummary =
      canOfferDigitaxSync && (newDrafts.length > 0 || updatedProductsNeedingResync.length > 0);

    if (shouldShowSyncSummary) {
      setPostImport({
        addedCount: newDrafts.length,
        updatedCount: dupUpdates.length,
        resetDigitaxCount,
        awaitingServerSave: newDrafts.length > 0,
        productsToSync: [...updatedProductsNeedingResync],
        syncStatus: 'idle',
        syncTotal: newDrafts.length + updatedProductsNeedingResync.length,
        syncProcessed: 0,
        syncedOk: 0,
        syncFailed: 0,
        firstSyncError: null,
      });
    }

    if (newDrafts.length > 0) {
      bulkAddProducts(
        newDrafts,
        shouldShowSyncSummary
          ? {
              onCreated: (created) => {
                setPostImport((prev) => {
                  if (!prev) return prev;
                  const seen = new Set(prev.productsToSync.map((p) => p.id));
                  const merged = [
                    ...created.filter((p) => !seen.has(p.id)),
                    ...prev.productsToSync,
                  ];
                  return {
                    ...prev,
                    awaitingServerSave: false,
                    productsToSync: merged,
                    syncTotal: merged.length,
                  };
                });
              },
              onRejected: () => {
                setPostImport((prev) => {
                  if (!prev) return null;
                  if (prev.updatedCount === 0) return null;
                  return {
                    ...prev,
                    addedCount: 0,
                    awaitingServerSave: false,
                    syncTotal: prev.productsToSync.length,
                  };
                });
              },
            }
          : undefined
      );
    }

    if (dupUpdates.length > 0) {
      bulkUpdateProducts(
        dupUpdates,
        `Updated ${dupUpdates.length} existing products from CSV`
      );
    }

    if (!shouldShowSyncSummary) {
      handleClose();
    }
  };

  const handleSyncNowToDigitax = async () => {
    if (!postImport || postImport.productsToSync.length === 0) return;
    const targets = postImport.productsToSync;
    const env =
      currentLocation?.digitaxOverrideEnabled && currentLocation?.digitaxEnvironment
        ? currentLocation.digitaxEnvironment
        : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
    const isBranchOverrideActive = Boolean(
      currentLocation?.digitaxOverrideEnabled && currentLocation?.digitaxHasApiKey
    );

    setPostImport((prev) =>
      prev
        ? {
            ...prev,
            syncStatus: 'syncing',
            syncTotal: targets.length,
            syncProcessed: 0,
            syncedOk: 0,
            syncFailed: 0,
            firstSyncError: null,
          }
        : prev
    );

    let syncedOk = 0;
    let syncFailed = 0;
    let firstSyncError: string | null = null;
    const successfulUpdates: Array<{ id: string; updates: Partial<Product> }> = [];

    for (let i = 0; i < targets.length; i += 1) {
      const prod = targets[i];
      try {
        const { registeredProducts } = await digitaxService.ensureProductsRegisteredForSale({
          items: [
            {
              productId: prod.id,
              productName: prod.name,
              sku: prod.sku,
              unitPrice: prod.sellingPrice,
              taxRate: prod.taxRate,
              taxTypeCode: prod.taxTypeCode,
              digitaxItemId: undefined,
            },
          ],
          productsCatalog: [{ ...prod, digitaxItemId: undefined }],
          locationId: currentLocation.id,
          businessId: currentBusiness.id,
          taxSettings: currentBusiness?.taxSettings,
          environment: env,
          isBranchOverrideActive,
        });
        const reg = registeredProducts[0];
        if (reg?.digitaxItemId) {
          syncedOk += 1;
          successfulUpdates.push({
            id: prod.id,
            updates: {
              digitaxItemId: reg.digitaxItemId,
              ...(reg.etimsItemCode ? { etimsItemCode: reg.etimsItemCode } : {}),
              taxTypeCode: reg.taxTypeCode,
              ...(resolvePreservedProductItemClassCode(prod.itemClassCode, reg.itemClassCode)
                ? {
                    itemClassCode: resolvePreservedProductItemClassCode(
                      prod.itemClassCode,
                      reg.itemClassCode
                    ),
                  }
                : {}),
              ...(reg.packageUnitCode ? { packageUnitCode: reg.packageUnitCode } : {}),
              ...(reg.quantityUnitCode ? { quantityUnitCode: reg.quantityUnitCode } : {}),
              digitaxSyncedAt: reg.digitaxSyncedAt,
              digitaxSyncedEnv: reg.digitaxSyncedEnv,
              digitaxSyncedBranchId: reg.digitaxSyncedBranchId,
            },
          });
        } else {
          syncFailed += 1;
          if (!firstSyncError) {
            firstSyncError = `No Digitax ID returned for "${prod.name}"`;
          }
        }
      } catch (err: any) {
        syncFailed += 1;
        if (!firstSyncError) {
          firstSyncError = String(err?.message || `Failed syncing "${prod.name}"`);
        }
      }

      setPostImport((prev) =>
        prev
          ? {
              ...prev,
              syncProcessed: i + 1,
              syncedOk,
              syncFailed,
              firstSyncError,
            }
          : prev
      );
    }

    if (successfulUpdates.length > 0) {
      bulkUpdateProducts(
        successfulUpdates,
        `Synced ${successfulUpdates.length} CSV products to Digitax`,
        { auditCategory: 'catalog' }
      );
    }

    setPostImport((prev) => (prev ? { ...prev, syncStatus: 'done' } : prev));
    if (syncFailed === 0 && syncedOk > 0) {
      showToast(`Synced ${syncedOk} product${syncedOk === 1 ? '' : 's'} to Digitax`, 'success');
    } else if (syncedOk > 0) {
      showToast(`Synced ${syncedOk} to Digitax (${syncFailed} deferred to first sale)`, 'warning');
    } else {
      showToast('Could not reach Digitax right now — items will sync on first sale.', 'warning');
    }
  };

  const actionCount =
    parsed.missingRequiredColumns.length > 0
      ? 0
      : counts.validNew + (duplicatePolicy === 'update' ? counts.duplicates : 0);

  const filterTabs: Array<{ id: PreviewFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: parsed.rows.length },
    { id: 'needs_review', label: 'Needs Review', count: counts.needsReview },
    { id: 'errors', label: 'Errors', count: counts.errors },
    { id: 'warnings', label: 'Warnings', count: counts.warnings },
    { id: 'new', label: 'New', count: counts.validNew },
    { id: 'duplicates', label: 'Duplicates', count: counts.duplicates },
  ];

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={postImport?.syncStatus === 'syncing' ? undefined : handleClose}
      id="inventory-csv-import-modal"
      ariaLabelledBy={titleId}
      containerClassName="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white w-full max-w-3xl rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200/80 flex items-center justify-center text-blue-700 shrink-0"
              aria-hidden="true"
            >
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id={titleId} className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {postImport ? 'Import Complete · Digitax Sync' : 'Import Catalog from CSV'}
              </h3>
              <p className="text-xs text-slate-600 truncate">
                {postImport
                  ? 'Register new or updated SKUs with Digitax now, or let them sync on first sale'
                  : 'Auto-detects SokoPoS & DigiTax headers, skips # note rows, and validates KRA codes'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={postImport?.syncStatus === 'syncing'}
            className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-blue-600 shrink-0"
            aria-label="Close product CSV import modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {postImport ? (
          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-slate-900">
                  Catalog changes saved
                  {postImport.awaitingServerSave ? ' (finalizing quota check…)' : ''}
                </p>
                <p className="text-xs text-slate-600 tabular-nums">
                  {postImport.addedCount} added
                  <span aria-hidden="true"> · </span>
                  {postImport.updatedCount} updated
                  {postImport.resetDigitaxCount > 0 && (
                    <>
                      <span aria-hidden="true"> · </span>
                      {postImport.resetDigitaxCount} Digitax ID
                      {postImport.resetDigitaxCount === 1 ? '' : 's'} cleared for re-sync
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Sync to Digitax / eTIMS
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                    {postImport.productsToSync.length} SKU
                    {postImport.productsToSync.length === 1 ? '' : 's'} ready for immediate
                    registration. Any skipped items remain saved and register automatically on first
                    sale.
                  </p>
                </div>
                {postImport.syncStatus !== 'done' && (
                  <button
                    type="button"
                    id="btn-csv-sync-digitax-now"
                    onClick={() => void handleSyncNowToDigitax()}
                    disabled={
                      postImport.awaitingServerSave ||
                      postImport.syncStatus === 'syncing' ||
                      postImport.productsToSync.length === 0
                    }
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-blue-600"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        postImport.syncStatus === 'syncing' ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      {postImport.syncStatus === 'syncing'
                        ? `Syncing ${postImport.syncProcessed} of ${postImport.syncTotal}`
                        : 'Sync Now to Digitax'}
                    </span>
                  </button>
                )}
              </div>

              {postImport.syncStatus === 'syncing' && (
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-150"
                      style={{
                        width: `${Math.round(
                          (postImport.syncProcessed / Math.max(1, postImport.syncTotal)) * 100
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-xs text-slate-600 tabular-nums">
                    {postImport.syncedOk} synced
                    <span aria-hidden="true"> · </span>
                    {postImport.syncFailed} deferred
                  </p>
                </div>
              )}

              {postImport.syncStatus === 'done' && (
                <div
                  className={`rounded-lg border p-3 text-xs space-y-1 ${
                    postImport.syncFailed > 0
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  }`}
                >
                  <p className="font-semibold tabular-nums">
                    {postImport.syncedOk} synced to Digitax
                    {postImport.syncFailed > 0
                      ? ` · ${postImport.syncFailed} deferred to first sale`
                      : ''}
                  </p>
                  {postImport.firstSyncError && (
                    <p className="text-amber-800">{postImport.firstSyncError}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
            {/* Template Banner */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div className="text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-slate-900">
                  Required:{' '}
                  <span className="font-mono text-blue-700">Name *</span> (or{' '}
                  <span className="font-mono text-blue-700">item_name</span>),{' '}
                  <span className="font-mono text-blue-700">Selling Price *</span> (or{' '}
                  <span className="font-mono text-blue-700">default_unit_price</span>)
                </div>
                <p className="text-slate-600 leading-relaxed">
                  Optional: Tax Code (A–E) or Tax Rate (16%, 8%, 0%), Item Class Code (8-digit KRA),
                  Item Type (1/2/3), SKU, Barcode, Category, Supplier, Buying Price, Units, Origin
                  Country, Insurable, Levies, {branchStockColumnExample}. Template # note rows are
                  skipped automatically on upload.
                </p>
              </div>
              <button
                type="button"
                id="btn-download-product-csv-template"
                onClick={() => downloadProductCsvTemplate(locations)}
                className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <Download className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                <span>Download Template</span>
              </button>
            </div>

            {/* Upload vs Paste Mode Switcher */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700">Input Method</span>
              <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPasteMode(false)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                    !pasteMode ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Upload CSV File
                </button>
                <button
                  type="button"
                  onClick={() => setPasteMode(true)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                    pasteMode ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Paste CSV Text
                </button>
              </div>
            </div>

            {!pasteMode ? (
              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 hover:border-blue-600 rounded-xl p-6 bg-slate-50/40 hover:bg-blue-50/20 cursor-pointer transition text-center">
                <Upload className="w-5 h-5 text-slate-500 mb-2" aria-hidden="true" />
                <span className="text-xs sm:text-sm font-semibold text-slate-900">
                  {fileName ? `Loaded: ${fileName}` : 'Choose a CSV file from your computer'}
                </span>
                <span className="text-xs text-slate-600 mt-0.5">
                  Supports annotated SokoPoS templates and DigiTax KRA item CSV exports (max 5 MB / 5,000 rows)
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => handleFileChange(e.target.files?.[0], e.target)}
                  className="sr-only"
                />
              </label>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor={pasteAreaId} className="block text-xs font-semibold text-slate-700">
                  Paste product CSV content (including header row · max 5 MB / 5,000 rows)
                </label>
                <textarea
                  id={pasteAreaId}
                  rows={6}
                  value={csvText}
                  onChange={(e) => handlePastedCsvChange(e.target.value)}
                  placeholder={`Name *,Selling Price *,Tax Code (optional),Tax Rate (optional),Item Class Code (optional),${branchStockColumnExample}\nJogoo Maize Meal 2kg,180.00,C,0%,99012022,25`}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>
            )}

            {/* Upload Limit / Read Error Banner */}
            {uploadError && (
              <div
                id="csv-upload-limit-error"
                role="alert"
                className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-red-900"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-bold">Upload rejected</p>
                  <p className="text-red-800">{uploadError}</p>
                </div>
              </div>
            )}

            {/* Missing Required Headers Warning */}
            {csvText.trim() && parsed.missingRequiredColumns.length > 0 && (
              <div
                role="alert"
                className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-red-900"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-bold">Required product columns missing from header row</p>
                  <p className="mt-0.5 text-red-800">
                    Could not detect: {parsed.missingRequiredColumns.join(', ')}. Download our
                    product CSV template above to ensure matching column names.
                  </p>
                </div>
              </div>
            )}

            {/* Unrecognized / Misspelled Headers Warning Banner */}
            {csvText.trim() && parsed.unrecognizedHeaders.length > 0 && (
              <div
                id="csv-unrecognized-headers-warning"
                role="alert"
                className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-900"
              >
                <AlertTriangle
                  className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {parsed.unrecognizedHeaders.length} unrecognized column header
                    {parsed.unrecognizedHeaders.length === 1 ? '' : 's'} will be ignored
                  </p>
                  <p className="text-amber-800 font-mono text-[11px] break-words">
                    {parsed.unrecognizedHeaders.join(', ')}
                  </p>
                  <p className="text-amber-800">
                    Check for typos (e.g. Tax Code, Tax Rate, Item Class Code) so data does not fall
                    back to defaults.
                  </p>
                </div>
              </div>
            )}

            {parsed.rows.length > 0 && parsed.missingRequiredColumns.length === 0 && (
              <div className="space-y-3">
                {/* Summary Strip (unboxed inline metadata) */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-emerald-700 tabular-nums">
                      {counts.validNew} new
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-amber-700 tabular-nums">
                      {counts.duplicates} matching SKU/barcode
                    </span>
                    {counts.errors > 0 && (
                      <>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-semibold text-rose-700 tabular-nums">
                          {counts.errors} error{counts.errors === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {counts.warnings > 0 && (
                      <>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-semibold text-amber-700 tabular-nums">
                          {counts.warnings} warning{counts.warnings === 1 ? '' : 's'}
                          {counts.unverifiedKra > 0 ? ` (${counts.unverifiedKra} unverified KRA)` : ''}
                        </span>
                      </>
                    )}
                    {counts.services > 0 && (
                      <>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-700 tabular-nums">
                          {counts.services} service{counts.services === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                    {parsed.newCategories.length > 0 && (
                      <>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-blue-700 tabular-nums">
                          {parsed.newCategories.length} new categor
                          {parsed.newCategories.length === 1 ? 'y' : 'ies'}
                        </span>
                      </>
                    )}
                    {parsed.skippedNoteRows > 0 && (
                      <>
                        <span className="text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {parsed.skippedNoteRows} note row{parsed.skippedNoteRows === 1 ? '' : 's'}{' '}
                          skipped
                        </span>
                      </>
                    )}
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500">
                      {parsed.detectedFormat === 'digitax'
                        ? 'DigiTax headers'
                        : parsed.detectedFormat === 'mixed'
                        ? 'Mixed headers'
                        : 'SokoPoS headers'}
                    </span>
                  </div>

                  {counts.duplicates > 0 && (
                    <div className="flex items-center gap-2">
                      <label htmlFor={duplicatePolicyId} className="text-xs text-slate-600">
                        Existing SKUs:
                      </label>
                      <select
                        id={duplicatePolicyId}
                        value={duplicatePolicy}
                        onChange={(e) => setDuplicatePolicy(e.target.value as 'skip' | 'update')}
                        className="min-h-[34px] px-2 py-1 border border-slate-300 rounded-md text-xs font-semibold text-slate-800 bg-white"
                      >
                        <option value="skip">Skip duplicates</option>
                        <option value="update">
                          Update existing
                          {counts.digitaxResetsOnUpdate > 0
                            ? ` (${counts.digitaxResetsOnUpdate} reset Digitax ID)`
                            : ''}
                        </option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Segmented Preview Filters */}
                <div
                  role="tablist"
                  aria-label="Filter CSV preview rows"
                  className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
                >
                  {filterTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={previewFilter === tab.id}
                      onClick={() => setPreviewFilter(tab.id)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition tabular-nums ${
                        previewFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label} · {tab.count}
                    </button>
                  ))}
                </div>

                {/* Preview Table */}
                <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700 sticky top-0">
                      <tr>
                        <th scope="col" className="py-2 px-3">
                          Row
                        </th>
                        <th scope="col" className="py-2 px-3">
                          Product
                        </th>
                        <th scope="col" className="py-2 px-3">
                          Tax / Kind
                        </th>
                        <th scope="col" className="py-2 px-3">
                          KRA Class
                        </th>
                        <th scope="col" className="py-2 px-3">
                          SKU
                        </th>
                        <th scope="col" className="py-2 px-3 text-right">
                          Selling
                        </th>
                        <th scope="col" className="py-2 px-3">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 px-3 text-center text-slate-500">
                            No rows match this filter.
                          </td>
                        </tr>
                      ) : (
                        visibleRows.map((row) => (
                          <tr key={row.rowNumber} className="hover:bg-slate-50 align-top">
                            <td className="py-2 px-3 font-mono tabular-nums text-slate-600">
                              {row.rowNumber}
                            </td>
                            <td className="py-2 px-3 font-medium text-slate-900">
                              <div>{row.draft.name}</div>
                              {row.draft.category && row.draft.category !== 'All' && (
                                <div className="text-[11px] text-slate-500 font-normal">
                                  {row.draft.category}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-slate-700 font-mono text-[11px] whitespace-nowrap">
                              {row.draft.taxTypeCode || 'Auto'} ·{' '}
                              {Math.round(Number(row.draft.taxRate ?? 0.16) * 100)}%
                              <div className="text-slate-500 font-sans">
                                {row.draft.itemTypeCode === '3'
                                  ? 'Service'
                                  : row.draft.itemTypeCode === '1'
                                  ? 'Raw Mat'
                                  : 'Goods'}
                              </div>
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                              {row.draft.itemClassCode ? (
                                <span
                                  className={
                                    row.isUnverifiedKraCode
                                      ? 'text-amber-700 font-semibold'
                                      : 'text-slate-700'
                                  }
                                >
                                  {row.draft.itemClassCode}
                                  {row.isUnverifiedKraCode ? ' ?' : ''}
                                </span>
                              ) : (
                                <span className="text-slate-400">Default</span>
                              )}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                              {row.draft.sku}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-900 whitespace-nowrap">
                              {currentLocation.currency} {row.draft.sellingPrice.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 space-y-1 min-w-[200px]">
                              {row.errors.length > 0 && (
                                <div className="space-y-0.5">
                                  {row.errors.map((errMsg, idx) => (
                                    <div
                                      key={idx}
                                      className="flex items-start gap-1 text-rose-700 font-medium"
                                    >
                                      <AlertCircle
                                        className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                        aria-hidden="true"
                                      />
                                      <span>{errMsg}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {row.warnings.length > 0 && (
                                <div className="space-y-0.5">
                                  {row.warnings.map((warnMsg, idx) => (
                                    <div
                                      key={idx}
                                      className="flex items-start gap-1 text-amber-800 font-medium"
                                    >
                                      <AlertTriangle
                                        className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600"
                                        aria-hidden="true"
                                      />
                                      <span>{warnMsg}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {row.errors.length === 0 && (
                                row.status === 'duplicate' ? (
                                  <div className="text-amber-800 font-medium">
                                    {duplicatePolicy === 'update'
                                      ? row.digitaxMetadataChanged
                                        ? 'Will update · clears Digitax ID'
                                        : 'Will update'
                                      : 'Skipped (exists)'}
                                  </div>
                                ) : row.warnings.length === 0 ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Ready</span>
                                  </span>
                                ) : null
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {hiddenCount > 0 && (
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span className="tabular-nums">
                      Showing first {visibleRows.length} of {filteredRows.length} rows
                      {counts.needsReview > 0 && previewFilter === 'all'
                        ? ` · use Needs Review tab to inspect all ${counts.needsReview} flagged rows`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAllRows(true)}
                      className="text-blue-700 hover:underline font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Show all {filteredRows.length} rows
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          {postImport ? (
            <button
              type="button"
              onClick={handleClose}
              disabled={postImport.syncStatus === 'syncing'}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 whitespace-nowrap"
            >
              Done
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleImportCommit()}
                disabled={actionCount === 0}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 whitespace-nowrap"
              >
                Import {actionCount > 0 ? `${actionCount} Products` : ''}
              </button>
            </>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};
