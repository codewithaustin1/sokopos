import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Plus,
  Search,
  ArrowRightLeft,
  Barcode,
  AlertTriangle,
  Building2,
  Trash2,
  RefreshCw,
  Tag,
  Sparkles,
  Camera,
  Truck,
  Printer,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Wrench,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MoreHorizontal,
  Copy,
  Eye,
  Upload,
  Download,
  Minus,
  Check,
  X,
  Lock,
  SlidersHorizontal,
  ClipboardCheck,
  ClipboardList,
  PackagePlus,
} from 'lucide-react';
import {
  isQuotaAtOrAboveLimit,
  getRequiredTierForProductCount,
} from '../utils/subscriptionEntitlements';
import { Product } from '../types';
import { matchesProductSearchTokens, tokenizeSearchQuery } from '../utils/productSearchIndex';
import { isLegacyInvalidPackageUnitCode } from '../utils/etimsFiscalMapper';
import { usePos } from '../context/PosContext';
import { ProductFormModal } from './ProductFormModal';
import { StockTransferModal } from './StockTransferModal';
import { CategoryManagerModal } from './CategoryManagerModal';
import { SupplierInvoiceModal } from './SupplierInvoiceModal';
import { PackageScannerModal } from './PackageScannerModal';
import { ProductLabelPrintModal } from './ProductLabelPrintModal';
import { ProductInspectorDrawer } from './inventory/ProductInspectorDrawer';
import { BulkInventoryActionModal, BulkActionMode } from './inventory/BulkInventoryActionModal';
import { InventoryCsvModal } from './inventory/InventoryCsvModal';
import { StocktakeAuditsConsole } from './inventory/StocktakeAuditsConsole';
import { BatchesExpiryConsole } from './inventory/BatchesExpiryConsole';
import { GlidingIndicator, SubTabTransitionPanel } from './common/MotionPrimitives';
import { RestockListDrawer } from './inventory/RestockListDrawer';
import { buildExpirySummaryKpis, getTodayDateKey } from '../utils/batchExpiryEngine';
import {
  buildRestockPlanForProduct,
  computeBranchSalesVelocity,
  formatDaysOfStockLabel,
} from '../utils/restockPlanner';
import { exportProductsToCsv } from '../utils/inventoryCsv';
import { ParsedProductPackage } from '../types/aiVision';
import {
  DropdownSurface,
  FlipList,
  FlipItem,
  FlipTableBody,
  FlipTableRow,
} from './common/MotionPrimitives';
import { ProductThumbnail } from './common/ProductThumbnail';
import { warmCatalogProductPhotoBatch } from '../lib/r2StorageService';

type SortField = 'name' | 'sku' | 'buyingPrice' | 'sellingPrice' | 'margin' | 'stock';
type SortDirection = 'asc' | 'desc';

export const InventoryView: React.FC = () => {
  const {
    products,
    categories,
    categoryList,
    suppliers,
    locations,
    currentLocation,
    currentBusiness,
    transactions,
    adjustStock,
    deleteProduct,
    bulkDeleteProducts,
    showToast,
    fetchFreshInventoryFromServer,
    isInventoryLoading,
    inventoryLastFetchedAt,
    inventorySource,
    hasMoreCloudProducts,
    isLoadingMoreProducts,
    isSearchingCloudProducts,
    loadNextProductsPage,
    searchCatalogPageOnServer,
    can,
    refreshTenantSuppliers,
    stocktakeAudits,
    inventoryBatches,
    refreshInventoryBatches,
    refreshRetailOpsData,
    entitlements,
    isSuperAdmin,
    requireCapability,
    openUpgradePrompt,
  } = usePos();

  const canManage = can('manageInventory');
  const canViewCost = can('viewCostPrice');
  const canTransfer = can('stockTransfers');
  const canManageSuppliers = can('manageSuppliers');
  const maxProducts = isSuperAdmin ? -1 : entitlements.limits.maxProducts;
  const isAtProductLimit = isQuotaAtOrAboveLimit(products.length, maxProducts);
  const canUseTransfers = isSuperAdmin || entitlements.capabilities.stockTransfers;
  const [activeInventoryTab, setActiveInventoryTab] = useState<'catalog' | 'stocktakes' | 'batches'>('catalog');
  const pendingAuditCount = useMemo(
    () =>
      stocktakeAudits.filter(
        (a) => a.status === 'in_progress' || a.status === 'pending_review' || a.status === 'rejected'
      ).length,
    [stocktakeAudits]
  );
  const urgentExpiryCount = useMemo(() => {
    const todayKey = getTodayDateKey(
      currentBusiness?.lowStockDigestSettings?.timezone || 'Africa/Nairobi'
    );
    const kpis = buildExpirySummaryKpis(
      inventoryBatches,
      todayKey,
      currentBusiness?.lowStockDigestSettings?.expiryWarningDays ?? 30,
      currentBusiness?.lowStockDigestSettings?.expiryUrgentDays ?? 7
    );
    return kpis.expiredCount + kpis.urgentCount;
  }, [inventoryBatches, currentBusiness?.lowStockDigestSettings]);

  useEffect(() => {
    refreshTenantSuppliers(false).catch(() => {});
    refreshRetailOpsData(false).catch(() => {});
    refreshInventoryBatches(false).catch(() => {});
  }, [refreshTenantSuppliers, refreshRetailOpsData, refreshInventoryBatches]);

  // Search, Filter, Sort & Pagination State
  const INVENTORY_PAGE_SIZE = 25;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All Categories');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'needs_restock' | 'low_stock' | 'out_of_stock'>('all');
  const [showMultiLocationColumns, setShowMultiLocationColumns] = useState(false);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showLegacyUnitOnly, setShowLegacyUnitOnly] = useState(false);

  // Menus & Drawers
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [inspectedProductId, setInspectedProductId] = useState<string | null>(null);

  // Modals State
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [clonedDraftProduct, setClonedDraftProduct] = useState<Partial<Product> | null>(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferTargetProduct, setTransferTargetProduct] = useState<Product | null>(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [isPackageScannerOpen, setIsPackageScannerOpen] = useState(false);
  const [stagedAiProduct, setStagedAiProduct] = useState<ParsedProductPackage | null>(null);
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [bulkModalMode, setBulkModalMode] = useState<BulkActionMode | null>(null);

  // Inline Quick Adjust & Restock Drawer State
  const [quickAdjustProductId, setQuickAdjustProductId] = useState<string | null>(null);
  const [quickRestockPresetProductId, setQuickRestockPresetProductId] = useState<string | null>(null);
  const [isRestockDrawerOpen, setIsRestockDrawerOpen] = useState(false);
  const [adjustValue, setAdjustValue] = useState<string>('');
  const [adjustReason, setAdjustReason] = useState<string>('Cycle count');

  // Selection State
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [isLabelModalOpen, setIsLabelModalOpen] = useState(false);
  const [singlePrintProduct, setSinglePrintProduct] = useState<Product | null>(null);

  // Refs & Scroller
  const searchInputRef = useRef<HTMLInputElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const productsTableScrollRef = useRef<HTMLDivElement>(null);
  const [rowMenuPosition, setRowMenuPosition] = useState<{
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);

  // Global `/` shortcut to focus search & click-outside menu closing
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '/' && !isTyping) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setIsToolsMenuOpen(false);
        setOpenRowMenuId(null);
      }
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsMenuOpen(false);
      }
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && !targetEl.closest('[data-row-menu-root]')) {
        setOpenRowMenuId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleProductsScroll = () => {
    if (openRowMenuId) {
      setOpenRowMenuId(null);
    }
  };

  const inspectedProduct = useMemo(
    () => (inspectedProductId ? products.find((p) => p.id === inspectedProductId) || null : null),
    [inspectedProductId, products]
  );

  // Supplier lookup, branch sales velocity & restock planning
  const supplierLookup = useMemo(
    () => new Map((suppliers || []).map((s) => [s.id, s])),
    [suppliers]
  );

  const branchVelocity = useMemo(
    () => computeBranchSalesVelocity(transactions || [], currentLocation.id, 30),
    [transactions, currentLocation.id]
  );

  const restockPlans = useMemo(
    () =>
      (products || []).map((p) =>
        buildRestockPlanForProduct(p, currentLocation.id, branchVelocity, supplierLookup)
      ),
    [products, currentLocation.id, branchVelocity, supplierLookup]
  );

  const restockPlanByProductId = useMemo(
    () => new Map(restockPlans.map((plan) => [plan.product.id, plan])),
    [restockPlans]
  );

  // Low stock / needs restock counts (includes both out-of-stock and low-stock items)
  const lowStockItems = useMemo(
    () => restockPlans.filter((plan) => plan.needsRestock).map((plan) => plan.product),
    [restockPlans]
  );

  const restockSummary = useMemo(() => {
    let outCount = 0;
    let lowCount = 0;
    let urgentCount = 0;
    let totalCost = 0;

    for (const plan of restockPlans) {
      if (!plan.needsRestock) continue;
      if (plan.isOutOfStock) outCount += 1;
      else if (plan.isLowStock) lowCount += 1;
      if (plan.isOutOfStock || (plan.daysOfStock !== null && plan.daysOfStock <= 3)) {
        urgentCount += 1;
      }
      totalCost += plan.estimatedOrderCost;
    }

    return {
      totalCount: outCount + lowCount,
      outCount,
      lowCount,
      urgentCount,
      totalCost,
    };
  }, [restockPlans]);

  const legacyPackageUnitCount = useMemo(
    () => (products || []).filter((p) => isLegacyInvalidPackageUnitCode(p.packageUnitCode)).length,
    [products]
  );

  // Filtered & sorted products
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const queryTokens = q ? tokenizeSearchQuery(searchQuery) : [];
    const filtered = (products || []).filter((p) => {
      if (showLegacyUnitOnly && !isLegacyInvalidPackageUnitCode(p.packageUnitCode)) {
        return false;
      }
      const matchCategory =
        selectedCategory === 'All Categories' || p.category === selectedCategory;

      const matchSupplier =
        selectedSupplierFilter === 'all'
          ? true
          : selectedSupplierFilter === 'unlinked'
          ? !p.supplierId
          : p.supplierId === selectedSupplierFilter;

      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.supplierName && p.supplierName.toLowerCase().includes(q)) ||
        p.barcode.toLowerCase().includes(q) ||
        matchesProductSearchTokens(p, queryTokens, searchQuery);

      const currentStock = p.stockByLocation[currentLocation.id] ?? 0;
      let matchStock = true;
      if (stockFilter === 'in_stock') matchStock = currentStock > p.reorderPoint;
      if (stockFilter === 'needs_restock') matchStock = currentStock <= p.reorderPoint;
      if (stockFilter === 'low_stock') matchStock = currentStock > 0 && currentStock <= p.reorderPoint;
      if (stockFilter === 'out_of_stock') matchStock = currentStock === 0;

      return matchCategory && matchSupplier && matchSearch && matchStock;
    });

    const dir = sortDirection === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortField === 'name') {
        return a.name.localeCompare(b.name) * dir;
      }
      if (sortField === 'sku') {
        return a.sku.localeCompare(b.sku) * dir;
      }
      if (sortField === 'buyingPrice') {
        return (a.buyingPrice - b.buyingPrice) * dir;
      }
      if (sortField === 'sellingPrice') {
        return (a.sellingPrice - b.sellingPrice) * dir;
      }
      if (sortField === 'margin') {
        const mA = a.sellingPrice > 0 ? (a.sellingPrice - a.buyingPrice) / a.sellingPrice : 0;
        const mB = b.sellingPrice > 0 ? (b.sellingPrice - b.buyingPrice) / b.sellingPrice : 0;
        return (mA - mB) * dir;
      }
      const sA = a.stockByLocation[currentLocation.id] ?? 0;
      const sB = b.stockByLocation[currentLocation.id] ?? 0;
      return (sA - sB) * dir;
    });
  }, [
    products,
    selectedCategory,
    selectedSupplierFilter,
    searchQuery,
    stockFilter,
    currentLocation,
    sortField,
    sortDirection,
    showLegacyUnitOnly,
  ]);

  // Reset to page 1 when filters, sorting, or branch change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    selectedCategory,
    selectedSupplierFilter,
    stockFilter,
    sortField,
    sortDirection,
    currentLocation.id,
    showLegacyUnitOnly,
  ]);

  const isScopedServerQuery =
    searchQuery.trim().length >= 2 || selectedCategory !== 'All Categories';
  const activeServerSearchKey = `${currentLocation.id}::${selectedCategory}::${searchQuery.trim().toLowerCase()}`;
  const [serverSearchCursorByKey, setServerSearchCursorByKey] = useState<{
    key: string;
    cursor: string | null;
    hasMore: boolean;
  } | null>(null);
  const [isLoadingServerSearchMore, setIsLoadingServerSearchMore] = useState(false);

  // Debounced server-side indexed & paginated lookup for both owners and PIN-only staff terminals
  useEffect(() => {
    if (!isScopedServerQuery) {
      setServerSearchCursorByKey(null);
      return;
    }
    const trimmed = searchQuery.trim();
    const categoryParam = selectedCategory !== 'All Categories' ? selectedCategory : undefined;
    const controller = new AbortController();
    const delayMs = trimmed.length >= 2 ? 250 : 60;
    const timer = window.setTimeout(() => {
      void searchCatalogPageOnServer({
        query: trimmed || undefined,
        category: categoryParam,
        locationId: currentLocation.id,
        inStockOnly: false,
        pageSize: INVENTORY_PAGE_SIZE,
        cursor: null,
        signal: controller.signal,
      }).then((res) => {
        if (controller.signal.aborted || !res.ok) return;
        setServerSearchCursorByKey({
          key: activeServerSearchKey,
          cursor: res.nextCursor,
          hasMore: res.hasMore,
        });
      });
    }, delayMs);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    isScopedServerQuery,
    searchQuery,
    selectedCategory,
    currentLocation.id,
    activeServerSearchKey,
    searchCatalogPageOnServer,
  ]);

  const effectiveHasMoreProducts = isScopedServerQuery
    ? Boolean(
        serverSearchCursorByKey?.key === activeServerSearchKey &&
          serverSearchCursorByKey.hasMore
      )
    : hasMoreCloudProducts;
  const effectiveIsLoadingMore = isLoadingMoreProducts || isLoadingServerSearchMore;

  const totalFilteredCount = filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredCount / INVENTORY_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * INVENTORY_PAGE_SIZE;
  const pageEndIndex = Math.min(pageStartIndex + INVENTORY_PAGE_SIZE, totalFilteredCount);

  const paginatedProducts = useMemo(
    () => filteredProducts.slice(pageStartIndex, pageStartIndex + INVENTORY_PAGE_SIZE),
    [filteredProducts, pageStartIndex]
  );

  const categoryColorMap = useMemo(() => {
    const map = new Map<string, string | null>();
    categoryList.forEach((cat) => {
      if (cat?.name) {
        map.set(cat.name.trim().toLowerCase(), cat.color || null);
      }
    });
    return map;
  }, [categoryList]);

  useEffect(() => {
    const urls = paginatedProducts.map((p) => p.imageUrl);
    if (urls.some(Boolean)) {
      void warmCatalogProductPhotoBatch(urls);
    }
  }, [paginatedProducts]);

  const pageNumbers = useMemo(() => {
    const items: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i += 1) items.push(i);
      return items;
    }
    items.push(1);
    const windowStart = Math.max(2, safePage - 1);
    const windowEnd = Math.min(totalPages - 1, safePage + 1);
    if (windowStart > 2) items.push('ellipsis-left');
    for (let i = windowStart; i <= windowEnd; i += 1) items.push(i);
    if (windowEnd < totalPages - 1) items.push('ellipsis-right');
    items.push(totalPages);
    return items;
  }, [totalPages, safePage]);

  const scrollInventoryToTop = () => {
    productsTableScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    const mobileContainer = document.getElementById('inventory-scroll-container');
    mobileContainer?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoadNextServerPage = async (): Promise<number> => {
    if (isScopedServerQuery) {
      if (
        !serverSearchCursorByKey ||
        serverSearchCursorByKey.key !== activeServerSearchKey ||
        !serverSearchCursorByKey.hasMore ||
        !serverSearchCursorByKey.cursor ||
        isLoadingServerSearchMore
      ) {
        return 0;
      }
      setIsLoadingServerSearchMore(true);
      try {
        const trimmed = searchQuery.trim();
        const res = await searchCatalogPageOnServer({
          query: trimmed || undefined,
          category: selectedCategory !== 'All Categories' ? selectedCategory : undefined,
          locationId: currentLocation.id,
          inStockOnly: false,
          pageSize: INVENTORY_PAGE_SIZE,
          cursor: serverSearchCursorByKey.cursor,
        });
        if (res.ok) {
          setServerSearchCursorByKey({
            key: activeServerSearchKey,
            cursor: res.nextCursor,
            hasMore: res.hasMore,
          });
          return res.products.length;
        }
        return 0;
      } finally {
        setIsLoadingServerSearchMore(false);
      }
    }
    return loadNextProductsPage();
  };

  const handleGoToPage = async (targetPage: number) => {
    if (targetPage < 1) return;
    if (targetPage <= totalPages) {
      setCurrentPage(targetPage);
      scrollInventoryToTop();
      return;
    }
    if (effectiveHasMoreProducts && !effectiveIsLoadingMore) {
      const added = await handleLoadNextServerPage();
      if (added > 0) {
        setCurrentPage(totalPages + 1);
        scrollInventoryToTop();
      }
    }
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-300" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600" />
    );
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategory !== 'All Categories' ||
    selectedSupplierFilter !== 'all' ||
    stockFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All Categories');
    setSelectedSupplierFilter('all');
    setStockFilter('all');
  };

  // Product Modals & Drawer Handlers
  const checkProductQuotaBeforeAdd = (additionalCount = 1): boolean => {
    if (isSuperAdmin || maxProducts < 0) return true;
    if (products.length + additionalCount > maxProducts) {
      openUpgradePrompt({
        title: 'Product Catalog Limit Reached',
        description: `Your ${entitlements.tierName} plan supports up to ${maxProducts} SKUs. Existing products remain accessible, and upgrading to Starter unlocks unlimited products.`,
        requiredTier: getRequiredTierForProductCount(products.length + additionalCount),
        featureLabel: 'Unlimited Product Catalog',
        quotaMetric: {
          label: 'Inventory SKUs',
          used: products.length,
          limit: maxProducts,
        },
      });
      return false;
    }
    return true;
  };

  const handleOpenAddModal = () => {
    if (!checkProductQuotaBeforeAdd(1)) return;
    setEditingProduct(null);
    setClonedDraftProduct(null);
    setStagedAiProduct(null);
    setIsProductModalOpen(true);
  };

  const handleOpenEditModal = (p: Product) => {
    setEditingProduct(p);
    setClonedDraftProduct(null);
    setStagedAiProduct(null);
    setIsProductModalOpen(true);
  };

  const handleCloneProduct = (p: Product) => {
    if (!checkProductQuotaBeforeAdd(1)) return;
    setEditingProduct(null);
    setStagedAiProduct(null);
    setClonedDraftProduct(p);
    setIsProductModalOpen(true);
  };

  const handleOpenTransferModal = (p: Product | null) => {
    if (!requireCapability('stockTransfers')) return;
    setTransferTargetProduct(p);
    setIsTransferModalOpen(true);
  };

  const submitQuickAdjust = (p: Product) => {
    if (!canManage) return;
    const val = parseInt(adjustValue, 10);
    if (!isNaN(val) && val >= 0) {
      adjustStock(p.id, currentLocation.id, val, adjustReason || 'Manual register cycle count');
    }
    setQuickAdjustProductId(null);
  };

  const handleQuickRestockAdd = (
    productId: string,
    currentStock: number,
    addQty: number,
    productName: string
  ) => {
    if (!canManage || addQty <= 0) return;
    const nextStock = Math.max(0, currentStock + addQty);
    adjustStock(productId, currentLocation.id, nextStock, 'Quick restock');
    setQuickRestockPresetProductId(null);
    setQuickAdjustProductId(null);
    showToast(`Added +${addQty} to ${productName} (now ${nextStock})`, 'success');
  };

  const stepQuickAdjust = (delta: number) => {
    const curr = parseInt(adjustValue, 10);
    const next = Math.max(0, (isNaN(curr) ? 0 : curr) + delta);
    setAdjustValue(String(next));
  };

  // Selection Handlers
  const toggleSelectProduct = (id: string) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    const next = new Set(selectedProductIds);
    filteredProducts.forEach((p) => next.add(p.id));
    setSelectedProductIds(next);
  };

  const deselectAllFiltered = () => {
    const next = new Set(selectedProductIds);
    filteredProducts.forEach((p) => next.delete(p.id));
    setSelectedProductIds(next);
  };

  const selectLowStockOnly = () => {
    const next = new Set<string>();
    lowStockItems.forEach((p) => next.add(p.id));
    setSelectedProductIds(next);
    showToast(`Selected ${lowStockItems.length} items needing restock`, 'info');
  };

  const clearSelection = () => {
    setSelectedProductIds(new Set());
  };

  const selectedProducts = useMemo(
    () => products.filter((p) => selectedProductIds.has(p.id)),
    [products, selectedProductIds]
  );

  const isAllFilteredSelected =
    filteredProducts.length > 0 &&
    filteredProducts.every((p) => selectedProductIds.has(p.id));

  const isSomeFilteredSelected =
    filteredProducts.some((p) => selectedProductIds.has(p.id)) && !isAllFilteredSelected;

  const handleOpenLabelModalForSelected = () => {
    if (selectedProductIds.size === 0) {
      if (filteredProducts.length > 0) {
        selectAllFiltered();
        setSinglePrintProduct(null);
        setIsLabelModalOpen(true);
        return;
      }
      showToast('No products available to print labels', 'error');
      return;
    }
    setSinglePrintProduct(null);
    setIsLabelModalOpen(true);
  };

  const handleOpenLabelModalForSingle = (p: Product) => {
    setSinglePrintProduct(p);
    setIsLabelModalOpen(true);
  };

  const activeLabelModalProducts = useMemo(() => {
    if (singlePrintProduct) return [singlePrintProduct];
    return selectedProducts;
  }, [singlePrintProduct, selectedProducts]);

  const handleExportCsv = () => {
    const listToExport =
      selectedProducts.length > 0 ? selectedProducts : filteredProducts;
    if (listToExport.length === 0) {
      showToast('No products to export', 'warning');
      return;
    }
    exportProductsToCsv(listToExport, locations, canViewCost);
    showToast(`Exported ${listToExport.length} products to CSV`, 'success');
  };

  const dynamicColSpan = 9 + (showMultiLocationColumns ? locations.length : 0);

  return (
    <div
      onScroll={handleProductsScroll}
      className="flex-1 h-full flex flex-col bg-slate-100 overflow-y-scroll overflow-x-hidden min-h-0 relative inventory-vertical-scroller"
      id="inventory-scroll-container"
    >
      {/* Top Bar: Single-line Title + Unboxed Count Metadata · Icon Refresh · Tools Menu · 1 Primary CTA */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 whitespace-nowrap truncate">
            Inventory &amp; Stock Catalog
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 whitespace-nowrap truncate">
            <span className="font-medium text-slate-700 tabular-nums">
              {maxProducts > 0
                ? `${products.length} / ${maxProducts} SKUs`
                : `${products.length} ${products.length === 1 ? 'product' : 'products'}`}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>
              {isInventoryLoading
                ? 'Refreshing from cloud...'
                : inventorySource === 'r2_mirror'
                ? 'R2 Mirror active'
                : inventoryLastFetchedAt
                ? `Synced ${new Date(inventoryLastFetchedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : 'Cloud synchronized'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Segmented Catalog vs Stocktake Audits Switcher */}
          <div
            role="tablist"
            aria-label="Inventory module views"
            className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeInventoryTab === 'catalog'}
              onClick={() => setActiveInventoryTab('catalog')}
              className={`relative min-h-[32px] px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                activeInventoryTab === 'catalog'
                  ? 'text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {activeInventoryTab === 'catalog' && (
                <GlidingIndicator
                  layoutId="inventory-subtab-pill"
                  className="absolute inset-0 rounded-md bg-white shadow-xs"
                />
              )}
              <span className="relative z-10">Product Catalog</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeInventoryTab === 'stocktakes'}
              onClick={() => setActiveInventoryTab('stocktakes')}
              className={`relative min-h-[32px] px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeInventoryTab === 'stocktakes'
                  ? 'text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {activeInventoryTab === 'stocktakes' && (
                <GlidingIndicator
                  layoutId="inventory-subtab-pill"
                  className="absolute inset-0 rounded-md bg-white shadow-xs"
                />
              )}
              <span className="relative z-10">Stocktake Audits</span>
              {pendingAuditCount > 0 && (
                <span className="relative z-10 font-mono tabular-nums text-[11px] font-bold text-blue-700">
                  ({pendingAuditCount})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeInventoryTab === 'batches'}
              onClick={() => setActiveInventoryTab('batches')}
              className={`relative min-h-[32px] px-2.5 sm:px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeInventoryTab === 'batches'
                  ? 'text-slate-900'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {activeInventoryTab === 'batches' && (
                <GlidingIndicator
                  layoutId="inventory-subtab-pill"
                  className="absolute inset-0 rounded-md bg-white shadow-xs"
                />
              )}
              <span className="relative z-10">Batches & Expiry</span>
              {urgentExpiryCount > 0 && (
                <span className="relative z-10 font-mono tabular-nums text-[11px] font-bold text-rose-600">
                  ({urgentExpiryCount})
                </span>
              )}
            </button>
          </div>

          <button
            id="btn-refresh-inventory-fresh"
            type="button"
            onClick={() => {
              void fetchFreshInventoryFromServer(undefined, true);
              void refreshRetailOpsData(true);
              void refreshInventoryBatches(true);
            }}
            disabled={isInventoryLoading}
            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition cursor-pointer disabled:opacity-50 shrink-0"
            title="Refresh inventory from cloud server"
            aria-label="Refresh inventory from cloud"
          >
            <RefreshCw className={`w-4 h-4 ${isInventoryLoading ? 'animate-spin text-blue-600' : ''}`} />
          </button>

          {/* Grouped Tools Dropdown */}
          <div className="relative" ref={toolsMenuRef}>
            <button
              id="btn-inventory-tools-menu"
              type="button"
              onClick={() => setIsToolsMenuOpen((prev) => !prev)}
              aria-expanded={isToolsMenuOpen}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Wrench className="w-3.5 h-3.5 text-slate-500" />
              <span>Tools</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            <DropdownSurface
              isOpen={isToolsMenuOpen}
              className="absolute right-0 mt-1.5 w-60 bg-white rounded-xl border border-slate-200 shadow-md py-1.5 z-30"
            >
                <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                  Catalog &amp; Labels
                </div>
                <button
                  id="btn-print-labels-modal"
                  type="button"
                  onClick={() => {
                    setIsToolsMenuOpen(false);
                    handleOpenLabelModalForSelected();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="flex-1">Print Labels</span>
                  {selectedProductIds.size > 0 && (
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {selectedProductIds.size}
                    </span>
                  )}
                </button>
                <button
                  id="btn-inventory-categories"
                  type="button"
                  onClick={() => {
                    setIsToolsMenuOpen(false);
                    setIsCategoryModalOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <Tag className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Manage Categories</span>
                </button>
                {canManage && (
                  <button
                    id="btn-import-csv-modal"
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      if (isAtProductLimit) {
                        checkProductQuotaBeforeAdd(1);
                        return;
                      }
                      setIsCsvModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    <span className="flex-1">Import CSV Catalog</span>
                    {isAtProductLimit && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                  </button>
                )}
                <button
                  id="btn-export-csv"
                  type="button"
                  onClick={() => {
                    setIsToolsMenuOpen(false);
                    handleExportCsv();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  <span>
                    {selectedProductIds.size > 0
                      ? `Export Selected (${selectedProductIds.size}) CSV`
                      : 'Export Catalog CSV'}
                  </span>
                </button>

                <div className="my-1.5 border-t border-slate-100" />
                <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                  AI Capture &amp; Transfers
                </div>
                {(canManageSuppliers || canManage) && (
                  <button
                    id="btn-ai-invoice-onboarding"
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsInvoiceModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>AI Invoice Onboarding</span>
                  </button>
                )}
                {canManage && (
                  <button
                    id="btn-ai-package-scan"
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsPackageScannerOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>AI Package Scan</span>
                  </button>
                )}
                {canTransfer && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      handleOpenTransferModal(null);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="flex-1">Branch Transfer</span>
                    {!canUseTransfers && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsToolsMenuOpen(false);
                    setActiveInventoryTab('stocktakes');
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="flex-1">Stocktake &amp; Cycle Counts</span>
                </button>
            </DropdownSurface>
          </div>

          {canManage && (
            <button
              id="btn-add-product"
              type="button"
              onClick={handleOpenAddModal}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-3.5 py-2 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col gap-3 p-3 sm:p-5 pb-24 md:pb-8">
        {activeInventoryTab === 'stocktakes' ? (
          <SubTabTransitionPanel transitionKey="inventory-stocktakes">
            <StocktakeAuditsConsole />
          </SubTabTransitionPanel>
        ) : activeInventoryTab === 'batches' ? (
          <SubTabTransitionPanel transitionKey="inventory-batches">
            <BatchesExpiryConsole />
          </SubTabTransitionPanel>
        ) : (
          <>
        {/* Legacy BO Packaging Unit Warning Banner */}
        {legacyPackageUnitCount > 0 && (
          <div
            role="alert"
            className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl px-3.5 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0"
          >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs text-amber-950 dark:text-amber-100 min-w-0">
                <span className="font-semibold tabular-nums">
                  {legacyPackageUnitCount} {legacyPackageUnitCount === 1 ? 'item uses' : 'items use'} legacy packaging code BO
                </span>
                <span className="text-amber-800 dark:text-amber-300 ml-1.5">
                  Replace with BQ, BV, BC, or NT to avoid eTIMS receipt rejections.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowLegacyUnitOnly((prev) => !prev);
                setCurrentPage(1);
              }}
              className="min-h-[34px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              {showLegacyUnitOnly ? 'Show All Items' : `Filter Flagged (${legacyPackageUnitCount})`}
            </button>
          </div>
        )}

        {/* Needs Restock Decision Summary Banner */}
        {restockSummary.totalCount > 0 && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 rounded-xl px-3.5 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs text-amber-950 dark:text-amber-100 min-w-0">
                <span className="font-semibold tabular-nums">
                  {restockSummary.totalCount} {restockSummary.totalCount === 1 ? 'item needs' : 'items need'} restock in {currentLocation.name}
                </span>
                <span className="text-amber-800 dark:text-amber-300 tabular-nums ml-1.5">
                  ({restockSummary.outCount} out · {restockSummary.lowCount} low
                  {branchVelocity.hasSalesData && restockSummary.urgentCount > 0
                    ? ` · ${restockSummary.urgentCount} urgent ≤3d`
                    : ''}
                  {canViewCost
                    ? ` · Est. ${currentLocation.currency} ${restockSummary.totalCost.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                    : ''}
                  )
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setStockFilter('needs_restock')}
                className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition cursor-pointer whitespace-nowrap"
              >
                Show Needs Restock
              </button>
              <button
                type="button"
                onClick={() => setIsRestockDrawerOpen(true)}
                className="min-h-[34px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span>Restock List</span>
              </button>
            </div>
          </div>
        )}

        {/* Selected Products Bulk Actions Bar */}
        {selectedProductIds.size > 0 && (
          <div className="bg-slate-900 text-white px-4 py-2.5 rounded-xl border border-slate-700 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-mono font-bold text-emerald-400 tabular-nums">
                {selectedProductIds.size} selected
              </span>
              <span className="text-slate-500">·</span>
              <button
                type="button"
                onClick={selectLowStockOnly}
                className="text-slate-300 hover:text-white underline cursor-pointer"
              >
                Select needs restock ({lowStockItems.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {canManage && (
                <button
                  id="btn-bulk-edit-selected"
                  type="button"
                  onClick={() => setBulkModalMode('all')}
                  title="Bulk edit selling/buying prices, KRA tax, branch stock, reorder point, category & supplier"
                  className="bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs px-3.5 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Bulk Edit</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenLabelModalForSelected}
                className="bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 text-emerald-400" />
                <span>Labels</span>
              </button>

              {canManage && (
                <button
                  type="button"
                  onClick={() =>
                    bulkDeleteProducts(Array.from(selectedProductIds), () => {
                      clearSelection();
                      if (inspectedProductId && selectedProductIds.has(inspectedProductId)) {
                        setInspectedProductId(null);
                      }
                    })
                  }
                  className="bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}

              <button
                type="button"
                onClick={clearSelection}
                className="text-slate-400 hover:text-white text-xs font-semibold px-2.5 py-1.5 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Filter & Sort Controls Bar */}
        <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-slate-200 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-2.5 shrink-0">
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 flex-1">
            {/* Search with `/` shortcut */}
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search item, SKU or barcode... (/)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchQuery('');
                    e.currentTarget.blur();
                  }
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs pl-8 pr-7 py-2 sm:py-1.5 focus:outline-none focus:bg-white focus:border-blue-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Category Dropdown */}
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg text-xs px-3 py-2 sm:py-1.5 text-slate-700 font-medium"
            >
              <option value="All Categories">All Categories</option>
              {categories.filter((c) => c !== 'All Items').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            {/* Supplier Filter Dropdown */}
            <select
              value={selectedSupplierFilter}
              onChange={(e) => setSelectedSupplierFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg text-xs px-3 py-2 sm:py-1.5 text-slate-700 font-medium"
            >
              <option value="all">All Suppliers</option>
              <option value="unlinked">Unlinked (No Supplier)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            {/* Stock Level Filter */}
            <div className="flex bg-slate-100 rounded-lg p-0.5 border border-slate-200 text-xs font-medium overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All', activeClass: 'bg-white text-slate-900 border border-slate-200' },
                  { id: 'in_stock', label: 'In Stock', activeClass: 'bg-white text-emerald-700 border border-slate-200' },
                  {
                    id: 'needs_restock',
                    label: `Needs Restock (${restockSummary.totalCount})`,
                    activeClass: 'bg-white text-amber-800 border border-amber-200',
                  },
                  {
                    id: 'low_stock',
                    label: `Low (${restockSummary.lowCount})`,
                    activeClass: 'bg-white text-amber-700 border border-slate-200',
                  },
                  {
                    id: 'out_of_stock',
                    label: `Out (${restockSummary.outCount})`,
                    activeClass: 'bg-white text-rose-700 border border-slate-200',
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStockFilter(tab.id)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-md transition shrink-0 text-center whitespace-nowrap tabular-nums cursor-pointer ${
                    stockFilter === tab.id ? tab.activeClass : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 px-2 py-1 cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
            <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap flex items-center gap-1.5">
              {isSearchingCloudProducts && (
                <Loader2 className="w-3 h-3 animate-spin text-blue-600 shrink-0" />
              )}
              <span>
                {totalFilteredCount === 0
                  ? 'Showing 0 items'
                  : `Showing ${pageStartIndex + 1}–${pageEndIndex} of ${totalFilteredCount}`}
              </span>
              {effectiveHasMoreProducts && (
                <span className="text-slate-400">· Server paged</span>
              )}
            </span>
            {locations.length > 1 && (
              <button
                type="button"
                onClick={() => setShowMultiLocationColumns((prev) => !prev)}
                className={`hidden md:flex px-3 py-1.5 rounded-lg border text-xs font-semibold transition items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  showMultiLocationColumns
                    ? 'bg-blue-50 border-blue-300 text-blue-700'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Branch Matrix ({locations.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile View: Responsive Product Cards (< md) */}
        <div className="md:hidden space-y-2.5">
          {filteredProducts.length === 0 ? (
            <div className="p-8 text-center bg-white rounded-xl border border-slate-200 space-y-2">
              <p className="text-sm font-semibold text-slate-700">
                {products.length === 0 ? 'Your catalog is empty' : 'No matching products'}
              </p>
              <p className="text-xs text-slate-500">
                {products.length === 0
                  ? 'Add your first product or import an existing spreadsheet via Tools.'
                  : 'Try clearing search or filter criteria.'}
              </p>
              {products.length === 0 && canManage ? (
                <button
                  type="button"
                  onClick={handleOpenAddModal}
                  className="mt-2 min-h-[44px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Add First Product
                </button>
              ) : (
                hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-2 min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )
              )}
            </div>
          ) : (
            <FlipList className="space-y-2.5">
              {paginatedProducts.map((p) => {
                const currentStock = p.stockByLocation[currentLocation.id] ?? 0;
                const isOutOfStock = currentStock === 0;
                const isLowStock = currentStock > 0 && currentStock <= p.reorderPoint;
                const margin =
                  p.sellingPrice > 0
                    ? (((p.sellingPrice - p.buyingPrice) / p.sellingPrice) * 100).toFixed(1)
                    : '0.0';

                return (
                  <FlipItem key={p.id}>
                    <div
                      className={`bg-white rounded-xl border p-3.5 flex flex-col gap-2.5 transition ${
                        selectedProductIds.has(p.id)
                          ? 'border-blue-500 bg-blue-50/20'
                          : 'border-slate-200'
                      }`}
                    >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={selectedProductIds.has(p.id)}
                        onChange={() => toggleSelectProduct(p.id)}
                        className="mt-1 rounded text-blue-600 focus:ring-blue-500 h-4 w-4 shrink-0 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setInspectedProductId(p.id)}
                        className="flex items-start gap-2.5 min-w-0 text-left cursor-pointer flex-1"
                      >
                        <ProductThumbnail
                          name={p.name}
                          category={p.category}
                          categoryColor={categoryColorMap.get(
                            String(p.category || '').trim().toLowerCase()
                          )}
                          imageUrl={p.imageUrl}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                            {p.name}
                          </h4>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 mt-0.5">
                            <span className="font-mono tabular-nums">{p.sku}</span>
                            {isLegacyInvalidPackageUnitCode(p.packageUnitCode) && (
                              <span
                                title="Legacy BO packaging code is rejected by eTIMS — edit item to switch to BQ, BV, BC, or NT"
                                className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-mono text-[10px] font-semibold"
                              >
                                Legacy {String(p.packageUnitCode).toUpperCase()}
                              </span>
                            )}
                            <span>·</span>
                            <span>{p.category}</span>
                            {p.supplierName && (
                              <>
                                <span>·</span>
                                <span className="text-slate-600">{p.supplierName}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                        {currentLocation.currency} {p.sellingPrice.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {canViewCost ? `Cost ${p.buyingPrice.toFixed(2)} (${margin}%)` : 'Cost ••••'}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex flex-col gap-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] text-slate-500">
                          {currentLocation.name.split(' ')[0]}:
                        </span>
                        {quickAdjustProductId === p.id && canManage ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => stepQuickAdjust(-1)}
                              className="w-8 h-8 rounded-lg border border-slate-300 bg-white flex items-center justify-center text-slate-700 cursor-pointer"
                              aria-label="Decrease stock count"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              min="0"
                              value={adjustValue}
                              onChange={(e) => setAdjustValue(e.target.value)}
                              className="w-14 h-8 bg-white border border-blue-500 rounded-lg px-1.5 py-1 text-xs font-mono font-semibold text-center tabular-nums"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => stepQuickAdjust(1)}
                              className="w-8 h-8 rounded-lg border border-slate-300 bg-white flex items-center justify-center text-slate-700 cursor-pointer"
                              aria-label="Increase stock count"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => submitQuickAdjust(p)}
                              className="bg-blue-600 text-white px-2.5 h-8 rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (!canManage) return;
                              setQuickRestockPresetProductId(null);
                              setQuickAdjustProductId(p.id);
                              setAdjustValue(currentStock.toString());
                            }}
                            className={`min-h-[36px] px-1.5 rounded font-semibold tabular-nums cursor-pointer ${
                              isOutOfStock
                                ? 'text-rose-600'
                                : isLowStock
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {isOutOfStock ? 'Out of stock' : `${currentStock} in stock`}
                          </button>
                        )}
                      </div>

                      {canManage && (isOutOfStock || isLowStock) ? (
                        <button
                          type="button"
                          onClick={() => {
                            setQuickAdjustProductId(null);
                            setQuickRestockPresetProductId((prev) => (prev === p.id ? null : p.id));
                          }}
                          className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap ${
                            quickRestockPresetProductId === p.id
                              ? 'bg-blue-600 text-white'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}
                        >
                          <PackagePlus className="w-3.5 h-3.5 shrink-0" />
                          <span>+Restock</span>
                        </button>
                      ) : (
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                          {p.barcode}
                        </span>
                      )}
                    </div>

                    {(isOutOfStock || isLowStock) && (() => {
                      const plan = restockPlanByProductId.get(p.id);
                      if (!plan) return null;
                      const daysLabel = formatDaysOfStockLabel(plan.daysOfStock, plan.isOutOfStock);
                      return (
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] tabular-nums">
                          {plan.deficitUnits > 0 ? (
                            <span className="font-mono font-semibold text-rose-600">
                              -{plan.deficitUnits} short
                            </span>
                          ) : (
                            <span className="text-slate-500">Min {plan.reorderPoint}</span>
                          )}
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span
                            className={
                              plan.isOutOfStock || (plan.daysOfStock !== null && plan.daysOfStock <= 3)
                                ? 'font-semibold text-rose-600'
                                : 'text-slate-500'
                            }
                          >
                            {daysLabel}
                          </span>
                          {quickRestockPresetProductId === p.id && canManage && (
                            <div className="w-full pt-1.5 flex flex-wrap items-center gap-1.5">
                              {[5, 10, 12, 24].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    handleQuickRestockAdd(p.id, currentStock, preset, p.name)
                                  }
                                  className="min-h-[38px] px-3 rounded-lg bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-800 font-mono text-xs font-semibold tabular-nums transition cursor-pointer"
                                >
                                  +{preset}
                                </button>
                              ))}
                              {plan.deficitUnits > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleQuickRestockAdd(p.id, currentStock, plan.deficitUnits, p.name)
                                  }
                                  className="min-h-[38px] px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold tabular-nums transition cursor-pointer"
                                >
                                  Fill Min (+{plan.deficitUnits})
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-xs gap-2">
                    <button
                      type="button"
                      onClick={() => setInspectedProductId(p.id)}
                      className="min-h-[44px] px-2 -ml-2 text-slate-700 hover:text-slate-900 font-semibold inline-flex items-center gap-1.5 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="w-4 h-4 text-slate-500" />
                      <span>Details</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleOpenLabelModalForSingle(p)}
                        className="min-h-[44px] px-2.5 text-slate-600 hover:bg-slate-50 rounded-lg font-semibold cursor-pointer"
                      >
                        Label
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(p)}
                            className="min-h-[44px] px-2.5 text-blue-600 hover:bg-blue-50 rounded-lg font-semibold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteProduct(p.id)}
                            className="min-h-[44px] px-2.5 text-rose-600 hover:bg-rose-50 rounded-lg font-semibold cursor-pointer"
                          >
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                    </div>
                  </FlipItem>
                );
              })}
            </FlipList>
          )}

          {/* Mobile Classic Pagination Bar (< md) */}
          {(totalFilteredCount > 0 || effectiveHasMoreProducts) && (
            <div className="bg-white rounded-xl border border-slate-200 px-3 py-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleGoToPage(safePage - 1)}
                disabled={safePage <= 1 || effectiveIsLoadingMore}
                className="min-h-[44px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Prev</span>
              </button>

              <div className="text-xs text-slate-600 font-mono tabular-nums text-center">
                Page {safePage} of {totalPages}
                {effectiveHasMoreProducts ? '+' : ''}
              </div>

              <button
                type="button"
                onClick={() => void handleGoToPage(safePage + 1)}
                disabled={(safePage >= totalPages && !effectiveHasMoreProducts) || effectiveIsLoadingMore}
                className="min-h-[44px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {effectiveIsLoadingMore ? (
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                ) : (
                  <>
                    <span>{safePage >= totalPages && effectiveHasMoreProducts ? 'Next 25' : 'Next'}</span>
                    <ChevronRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Desktop View: Sortable Product Grid with Right-Side Tab Vertical Scroller (md and up) */}
        <div className="hidden md:flex md:flex-col bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div
            ref={productsTableScrollRef}
            onScroll={handleProductsScroll}
            className="overflow-x-auto"
          >
            <table
              className={`w-full text-left border-collapse ${
                showMultiLocationColumns ? 'min-w-max' : 'min-w-[820px]'
              }`}
            >
              <thead className="sticky top-0 z-20 bg-slate-50 shadow-[0_1px_0_0_#e2e8f0] text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 pl-3 pr-1.5 w-9 text-center">
                    <input
                      type="checkbox"
                      checked={isAllFilteredSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = isSomeFilteredSelected;
                      }}
                      onChange={(e) => {
                        if (e.target.checked) selectAllFiltered();
                        else deselectAllFiltered();
                      }}
                      className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer align-middle"
                      title={isAllFilteredSelected ? 'Deselect all filtered' : 'Select all filtered'}
                    />
                  </th>
                  <th className="py-2.5 px-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                    >
                      <span>Product</span>
                      {renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('sku')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                    >
                      <span>SKU</span>
                      {renderSortIcon('sku')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5">Category</th>
                  <th className="py-2.5 px-2.5">Supplier</th>
                  <th className="py-2.5 px-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('buyingPrice')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer ml-auto"
                    >
                      <span>Buying</span>
                      {renderSortIcon('buyingPrice')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('sellingPrice')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer ml-auto"
                    >
                      <span>Selling</span>
                      {renderSortIcon('sellingPrice')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('margin')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer ml-auto"
                    >
                      <span>Margin</span>
                      {renderSortIcon('margin')}
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('stock')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                    >
                      <span>{currentLocation.name.split(' ')[0]} Stock</span>
                      {renderSortIcon('stock')}
                    </button>
                  </th>

                  {showMultiLocationColumns &&
                    locations.map((loc) => (
                      <th
                        key={loc.id}
                        className="py-2.5 px-2.5 text-center whitespace-nowrap"
                        title={loc.name}
                      >
                        {loc.code || loc.name.split(' ')[0]}
                      </th>
                    ))}

                  <th className="py-2.5 pl-2.5 pr-4 text-right sticky right-0 z-30 bg-slate-50 border-l border-slate-200/70">
                    Actions
                  </th>
                </tr>
              </thead>

              <FlipTableBody className="text-xs divide-y divide-slate-100 text-slate-700">
                {filteredProducts.length === 0 ? (
                  <FlipTableRow key="empty-inventory-row">
                    <td colSpan={dynamicColSpan} className="p-10 text-center">
                      <div className="max-w-sm mx-auto space-y-2">
                        <p className="text-sm font-semibold text-slate-700">
                          {products.length === 0
                            ? 'No products in your catalog yet'
                            : 'No products match the active filters'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {products.length === 0
                            ? 'Create your first SKU or bulk import an existing CSV catalog from Tools.'
                            : 'Adjust your search term, category, supplier, or stock filter.'}
                        </p>
                        <div className="pt-2 flex items-center justify-center gap-2">
                          {products.length === 0 && canManage ? (
                            <>
                              <button
                                type="button"
                                onClick={handleOpenAddModal}
                                className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                Add First Product
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsCsvModalOpen(true)}
                                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                              >
                                Import CSV
                              </button>
                            </>
                          ) : (
                            hasActiveFilters && (
                              <button
                                type="button"
                                onClick={resetFilters}
                                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                              >
                                Clear All Filters
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </td>
                  </FlipTableRow>
                ) : (
                  paginatedProducts.map((p) => {
                    const currentStock = p.stockByLocation[currentLocation.id] ?? 0;
                    const isOutOfStock = currentStock === 0;
                    const isLowStock = currentStock > 0 && currentStock <= p.reorderPoint;
                    const margin =
                      p.sellingPrice > 0
                        ? (((p.sellingPrice - p.buyingPrice) / p.sellingPrice) * 100).toFixed(1)
                        : '0.0';
                    const isInspected = inspectedProductId === p.id;
                    const isSelected = selectedProductIds.has(p.id);

                    return (
                      <FlipTableRow
                        key={p.id}
                        className={`transition-colors group ${
                          isInspected
                            ? 'bg-blue-50/60'
                            : isSelected
                            ? 'bg-blue-50/30'
                            : 'hover:bg-slate-50/90'
                        }`}
                      >
                        {/* Selection Checkbox */}
                        <td className="py-2 pl-3 pr-1.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectProduct(p.id)}
                            className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer align-middle"
                            title="Select product"
                          />
                        </td>

                        {/* Name & Barcode (Click opens Slide-Over Drawer) */}
                        <td className="py-2 px-2.5">
                          <button
                            type="button"
                            onClick={() => setInspectedProductId(p.id)}
                            className="text-left group/name cursor-pointer flex items-center gap-2.5 max-w-[230px] xl:max-w-[280px]"
                          >
                            <ProductThumbnail
                              name={p.name}
                              category={p.category}
                              categoryColor={categoryColorMap.get(
                                String(p.category || '').trim().toLowerCase()
                              )}
                              imageUrl={p.imageUrl}
                              size="xs"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-slate-900 group-hover/name:text-blue-600 transition truncate">
                                {p.name}
                              </div>
                              <div className="flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-400">
                                <Barcode className="w-3 h-3 shrink-0" />
                                <span className="truncate">{p.barcode}</span>
                              </div>
                            </div>
                          </button>
                        </td>

                        {/* SKU */}
                        <td className="py-2 px-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{p.sku}</span>
                            {isLegacyInvalidPackageUnitCode(p.packageUnitCode) && (
                              <span
                                title="Legacy BO packaging code is rejected by eTIMS — edit item to switch to BQ, BV, BC, or NT"
                                className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold"
                              >
                                Legacy {String(p.packageUnitCode).toUpperCase()}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Category */}
                        <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap max-w-[140px] truncate">
                          {p.category}
                        </td>

                        {/* Supplier (Zero-Pill Clean Text) */}
                        <td className="py-2 px-2.5">
                          {p.supplierName ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-700 max-w-[130px]">
                              <Truck className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{p.supplierName}</span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">Unlinked</span>
                          )}
                        </td>

                        {/* Buying Price */}
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {canViewCost ? `${currentLocation.currency} ${p.buyingPrice.toFixed(2)}` : '••••'}
                        </td>

                        {/* Selling Price */}
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {currentLocation.currency} {p.sellingPrice.toFixed(2)}
                        </td>

                        {/* Margin */}
                        <td className="py-2 px-2.5 text-right font-mono tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                          {canViewCost ? `${margin}%` : '—'}
                        </td>

                        {/* Current Location Stock Level + Inline Stepper & Quick +Restock Presets */}
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          {quickAdjustProductId === p.id && canManage ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => stepQuickAdjust(-1)}
                                  className="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer"
                                  title="Decrease 1"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <input
                                  type="number"
                                  min="0"
                                  value={adjustValue}
                                  onChange={(e) => setAdjustValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') submitQuickAdjust(p);
                                    if (e.key === 'Escape') setQuickAdjustProductId(null);
                                  }}
                                  className="w-14 h-7 bg-white border border-blue-500 rounded-md px-1.5 text-xs font-mono font-semibold text-center tabular-nums"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => stepQuickAdjust(1)}
                                  className="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer"
                                  title="Increase 1"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                                <select
                                  value={adjustReason}
                                  onChange={(e) => setAdjustReason(e.target.value)}
                                  className="h-7 px-1.5 border border-slate-200 rounded-md bg-white text-[11px] text-slate-600"
                                >
                                  <option value="Cycle count">Count</option>
                                  <option value="Restock">Restock</option>
                                  <option value="Damaged">Damage</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => submitQuickAdjust(p)}
                                  className="w-7 h-7 rounded-md bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center cursor-pointer"
                                  title="Save stock count"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setQuickAdjustProductId(null)}
                                  className="w-7 h-7 rounded-md text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="flex items-center gap-1">
                                {[5, 10, 24].map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() =>
                                      handleQuickRestockAdd(p.id, currentStock, preset, p.name)
                                    }
                                    className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-700 font-mono text-[10px] font-semibold tabular-nums transition cursor-pointer"
                                    title={`Quick add +${preset} units`}
                                  >
                                    +{preset}
                                  </button>
                                ))}
                                {(restockPlanByProductId.get(p.id)?.deficitUnits ?? 0) > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const def =
                                        restockPlanByProductId.get(p.id)?.deficitUnits ?? 0;
                                      handleQuickRestockAdd(p.id, currentStock, def, p.name);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-600 hover:text-white text-blue-700 font-mono text-[10px] font-semibold tabular-nums transition cursor-pointer"
                                    title="Top up to reorder threshold"
                                  >
                                    Fill Min (+{restockPlanByProductId.get(p.id)?.deficitUnits})
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col items-start">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!canManage) {
                                      setInspectedProductId(p.id);
                                      return;
                                    }
                                    setQuickAdjustProductId(p.id);
                                    setAdjustValue(currentStock.toString());
                                    setAdjustReason(
                                      isOutOfStock || isLowStock ? 'Restock' : 'Cycle count'
                                    );
                                  }}
                                  className={`inline-flex items-center gap-1 font-mono tabular-nums font-semibold px-1.5 py-0.5 rounded-md transition cursor-pointer ${
                                    isOutOfStock
                                      ? 'text-rose-700 hover:bg-rose-50'
                                      : isLowStock
                                      ? 'text-amber-700 hover:bg-amber-50'
                                      : 'text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                  title={canManage ? 'Click to adjust stock inline' : 'View stock details'}
                                >
                                  {isOutOfStock
                                    ? 'Out (0)'
                                    : isLowStock
                                    ? `${currentStock} Low`
                                    : `${currentStock}`}
                                </button>
                                {canManage && (isOutOfStock || isLowStock) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setQuickAdjustProductId(p.id);
                                      setAdjustValue(currentStock.toString());
                                      setAdjustReason('Restock');
                                    }}
                                    className="px-1 py-0.5 rounded text-[10px] font-semibold text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                                    title="Quick restock presets"
                                  >
                                    +Restock
                                  </button>
                                )}
                              </div>
                              {(isOutOfStock || isLowStock) && (() => {
                                const plan = restockPlanByProductId.get(p.id);
                                if (!plan) return null;
                                const daysLabel = formatDaysOfStockLabel(
                                  plan.daysOfStock,
                                  plan.isOutOfStock
                                );
                                return (
                                  <div className="px-1.5 text-[10px] tabular-nums text-slate-500">
                                    {plan.deficitUnits > 0 ? (
                                      <span className="font-mono font-semibold text-rose-600">
                                        -{plan.deficitUnits} short
                                      </span>
                                    ) : (
                                      <span>Min {plan.reorderPoint}</span>
                                    )}
                                    <span className="mx-1 text-slate-300" aria-hidden="true">·</span>
                                    <span>{daysLabel}</span>
                                  </div>
                                );
                              })()}
                            </div>
                          )}
                        </td>

                        {/* Dynamic Multi-Location Stock Matrix */}
                        {showMultiLocationColumns &&
                          locations.map((loc) => {
                            const locQty = p.stockByLocation?.[loc.id] ?? 0;
                            return (
                              <td
                                key={loc.id}
                                className={`py-2 px-3 text-center font-mono tabular-nums font-medium ${
                                  locQty === 0
                                    ? 'text-rose-600'
                                    : locQty <= p.reorderPoint
                                    ? 'text-amber-700'
                                    : 'text-slate-700'
                                }`}
                              >
                                {locQty}
                              </td>
                            );
                          })}

                        {/* Actions: Primary Inspect/Edit + Compact Row Overflow Menu (Sticky Right) */}
                        <td
                          className={`py-2 pl-2.5 pr-4 text-right whitespace-nowrap sticky right-0 z-10 border-l border-slate-100 transition-colors ${
                            isInspected
                              ? 'bg-blue-50'
                              : isSelected
                              ? 'bg-blue-50'
                              : 'bg-white group-hover:bg-slate-50'
                          }`}
                        >
                          <div className="inline-flex items-center justify-end gap-1" data-row-menu-root>
                            <button
                              type="button"
                              onClick={() =>
                                canManage ? handleOpenEditModal(p) : setInspectedProductId(p.id)
                              }
                              className="min-h-[34px] px-2.5 py-1 rounded-md text-xs font-semibold text-blue-600 hover:bg-blue-50 transition cursor-pointer"
                            >
                              {canManage ? 'Edit' : 'View'}
                            </button>

                            <div className="relative">
                              <button
                                type="button"
                                onClick={(e) => {
                                  if (openRowMenuId === p.id) {
                                    setOpenRowMenuId(null);
                                    return;
                                  }
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const spaceBelow = window.innerHeight - rect.bottom;
                                  if (spaceBelow < 210) {
                                    setRowMenuPosition({
                                      bottom: window.innerHeight - rect.top + 4,
                                      right: Math.max(12, window.innerWidth - rect.right),
                                    });
                                  } else {
                                    setRowMenuPosition({
                                      top: rect.bottom + 4,
                                      right: Math.max(12, window.innerWidth - rect.right),
                                    });
                                  }
                                  setOpenRowMenuId(p.id);
                                }}
                                className="min-w-[36px] min-h-[36px] rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer inline-flex items-center justify-center"
                                aria-label={`More actions for ${p.name}`}
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </button>

                              <DropdownSurface
                                isOpen={Boolean(openRowMenuId === p.id && rowMenuPosition)}
                                style={
                                  rowMenuPosition
                                    ? {
                                        top: rowMenuPosition.top,
                                        bottom: rowMenuPosition.bottom,
                                        right: rowMenuPosition.right,
                                      }
                                    : undefined
                                }
                                className="fixed w-48 bg-white rounded-xl border border-slate-200 shadow-md py-1 z-50 text-left"
                              >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenRowMenuId(null);
                                      setInspectedProductId(p.id);
                                    }}
                                    className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                                    <span>Inspect Details</span>
                                  </button>
                                  {canManage && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenRowMenuId(null);
                                        handleCloneProduct(p);
                                      }}
                                      className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                                      <span>Clone SKU</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenRowMenuId(null);
                                      handleOpenLabelModalForSingle(p);
                                    }}
                                    className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                  >
                                    <Printer className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>Print Label</span>
                                  </button>
                                  {canTransfer && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenRowMenuId(null);
                                        handleOpenTransferModal(p);
                                      }}
                                      className="w-full px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                    >
                                      <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600" />
                                      <span className="flex-1 text-left">Transfer Stock</span>
                                      {!canUseTransfers && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                                    </button>
                                  )}
                                  {canManage && (
                                    <>
                                      <div className="my-1 border-t border-slate-100" />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenRowMenuId(null);
                                          deleteProduct(p.id);
                                        }}
                                        className="w-full px-3 py-1.5 text-xs text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Delete Product</span>
                                      </button>
                                    </>
                                  )}
                              </DropdownSurface>
                            </div>
                          </div>
                        </td>
                      </FlipTableRow>
                    );
                  })
                )}
              </FlipTableBody>
            </table>
          </div>

          {/* Desktop Classic Pagination Footer (25 items/page) */}
          {(totalFilteredCount > 0 || effectiveHasMoreProducts) && (
            <div className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-4 py-2.5 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-600 tabular-nums flex items-center gap-2 whitespace-nowrap">
                <span>
                  {totalFilteredCount === 0
                    ? '0 items'
                    : `Showing ${pageStartIndex + 1}–${pageEndIndex} of ${totalFilteredCount}`}
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-mono text-slate-700">
                  Page {safePage} of {totalPages}
                </span>
                {effectiveHasMoreProducts && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => void handleLoadNextServerPage()}
                      disabled={effectiveIsLoadingMore}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {effectiveIsLoadingMore && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>Load next 25 from server</span>
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleGoToPage(safePage - 1)}
                  disabled={safePage <= 1 || effectiveIsLoadingMore}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>

                <div className="flex items-center gap-1">
                  {pageNumbers.map((token) =>
                    typeof token === 'number' ? (
                      <button
                        key={token}
                        type="button"
                        onClick={() => void handleGoToPage(token)}
                        aria-current={token === safePage ? 'page' : undefined}
                        className={`min-w-[36px] h-9 px-2 rounded-lg text-xs font-mono font-semibold tabular-nums transition cursor-pointer ${
                          token === safePage
                            ? 'bg-blue-600 text-white border border-blue-600'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {token}
                      </button>
                    ) : (
                      <span
                        key={token}
                        className="px-1.5 text-xs text-slate-400 select-none"
                        aria-hidden="true"
                      >
                        …
                      </span>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleGoToPage(safePage + 1)}
                  disabled={(safePage >= totalPages && !effectiveHasMoreProducts) || effectiveIsLoadingMore}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                >
                  {effectiveIsLoadingMore ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                      <span>Loading...</span>
                    </>
                  ) : (
                    <>
                      <span>{safePage >= totalPages && effectiveHasMoreProducts ? 'Next 25' : 'Next'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
          </>
        )}
      </div>

      {/* Slide-Over Product Inspector Drawer */}
      <ProductInspectorDrawer
        product={inspectedProduct}
        onClose={() => setInspectedProductId(null)}
        onEditFull={(p) => {
          setInspectedProductId(null);
          handleOpenEditModal(p);
        }}
        onClone={(p) => {
          setInspectedProductId(null);
          handleCloneProduct(p);
        }}
        onPrintLabel={(p) => handleOpenLabelModalForSingle(p)}
        onTransfer={(p) => {
          setInspectedProductId(null);
          handleOpenTransferModal(p);
        }}
        onDelete={(p) => deleteProduct(p.id)}
      />

      {/* Bulk Update & CSV Import Modals */}
      <BulkInventoryActionModal
        isOpen={Boolean(bulkModalMode)}
        mode={bulkModalMode}
        selectedProducts={selectedProducts}
        onClose={() => setBulkModalMode(null)}
        onComplete={clearSelection}
      />

      <InventoryCsvModal
        isOpen={isCsvModalOpen}
        onClose={() => setIsCsvModalOpen(false)}
      />

      {/* Existing Modals */}
      <ProductLabelPrintModal
        isOpen={isLabelModalOpen}
        onClose={() => {
          setIsLabelModalOpen(false);
          setSinglePrintProduct(null);
        }}
        selectedProducts={activeLabelModalProducts}
        onRemoveProduct={(id) => {
          if (singlePrintProduct) {
            setIsLabelModalOpen(false);
            setSinglePrintProduct(null);
          } else {
            setSelectedProductIds((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }
        }}
      />

      <ProductFormModal
        isOpen={isProductModalOpen}
        onClose={() => {
          setIsProductModalOpen(false);
          setStagedAiProduct(null);
          setClonedDraftProduct(null);
        }}
        productToEdit={editingProduct}
        initialAiProduct={stagedAiProduct}
        initialDraftProduct={clonedDraftProduct}
      />

      <StockTransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        defaultProduct={transferTargetProduct}
      />

      <CategoryManagerModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
      />

      <SupplierInvoiceModal
        isOpen={isInvoiceModalOpen}
        onClose={() => setIsInvoiceModalOpen(false)}
      />

      <PackageScannerModal
        isOpen={isPackageScannerOpen}
        onClose={() => setIsPackageScannerOpen(false)}
        onApplyParsedProduct={(parsed) => {
          setStagedAiProduct(parsed);
          setClonedDraftProduct(null);
          setEditingProduct(null);
          setIsProductModalOpen(true);
          setIsPackageScannerOpen(false);
        }}
      />

      <RestockListDrawer
        isOpen={isRestockDrawerOpen}
        onClose={() => setIsRestockDrawerOpen(false)}
        plans={restockPlans}
        supplierLookup={supplierLookup}
        velocityWindowDays={branchVelocity.windowDays}
        hasSalesData={branchVelocity.hasSalesData}
        businessName={currentBusiness?.name || currentLocation.name}
        branchName={currentLocation.name}
        currency={currentLocation.currency}
        canViewCost={canViewCost}
        canManage={canManage}
        onQuickRestockItem={handleQuickRestockAdd}
        onShowToast={showToast}
      />
    </div>
  );
};
