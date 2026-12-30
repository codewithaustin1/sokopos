import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  Scan,
  ArrowRight,
  ShoppingBag,
  AlertTriangle,
  RotateCcw,
  Banknote,
  Tag,
  Clock,
  User,
  Star,
  X,
  ShoppingCart,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Loader2,
  PackagePlus,
  MoreHorizontal,
  Keyboard,
  PauseCircle,
  Trash2,
  Target,
  LayoutGrid,
  Table2,
  Smartphone,
  Minus,
  Plus,
  CreditCard,
  GitFork,
  Wallet,
  Lock,
  Award,
  Inbox,
  Zap,
  Pin,
  SlidersHorizontal,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { CartItem, DarajaC2BReceipt, PaymentMethod, Product, Transaction } from '../types';
import { matchesProductSearchTokens, tokenizeSearchQuery } from '../utils/productSearchIndex';
import { ItemDiscountModal } from './ItemDiscountModal';
import { VoidModal } from './VoidModal';
import { CustomerSelectModal } from './CustomerSelectModal';
import { CartLineItem } from './CartLineItem';
import { ShiftInitializationCard } from './shift/ShiftInitializationCard';
import { SetupChecklistCard } from './common/SetupChecklistCard';
import { SectionResizer, useResizablePaneSize } from './common/SectionResizer';
import { LiveC2BBanner } from './pos/LiveC2BBanner';
import { SharedC2BInboxDrawer } from './pos/SharedC2BInboxDrawer';
import { C2BSettlementOverlay } from './pos/MpesaCheckoutTransition';
import { QuantityEditorPopover } from './pos/QuantityEditorPopover';
import { AnimatePresence, motion } from 'framer-motion';
import { Haptics } from '../utils/haptics';
import { roundCashHalfUp, hasCents } from '../utils/cashRounding';
import { calculateMonthlyTargetPacing, getPeriodKey } from '../utils/biEngine';
import { getItemLineTotal } from '../utils/discountUtils';
import {
  DropdownSurface,
  FlipList,
  FlipItem,
  FlipTableBody,
  FlipTableRow,
  SPRING_ENTER_TRANSITION,
  QUICK_EXIT_TRANSITION,
  SpringBounceBadge,
} from './common/MotionPrimitives';
import { ProductThumbnail } from './common/ProductThumbnail';
import { warmCatalogProductPhotoBatch } from '../lib/r2StorageService';

interface RegisterViewProps {
  onProceedToPayment: (method?: PaymentMethod) => void;
  openBarcodeScanner: () => void;
  onNavigateTab?: (tab: 'register' | 'inventory' | 'shifts' | 'settings') => void;
}

export const RegisterView: React.FC<RegisterViewProps> = ({
  onProceedToPayment,
  openBarcodeScanner,
  onNavigateTab,
}) => {
  const {
    products,
    categories,
    categoryList,
    currentLocation,
    currentBusiness,
    handleBarcodeScanned,
    lookupProductByCodeInCloud,
    searchCatalogPageOnServer,
    loadNextProductsPage,
    hasMoreCloudProducts,
    isLoadingMoreProducts,
    isSearchingCloudProducts,
    openUnknownBarcodeModal,
    can,
    openReturnsModal,
    activeShift,
    openShiftManagement,
    isSellingMode,
    transactions,
    analyticsRollups,
    analyticsTargets,
    shiftHistory,
    isSuperAdmin,
    entitlements,
    requireCapability,
    loyaltySettings,
    currentUser,
    isDemoSession,
    openBusinessSettings,
    c2bReceipts,
    c2bStreamStatus,
    dismissedC2BIds,
    dismissBannerC2BReceipt,
    refreshC2BInbox,
    setPendingCheckoutC2BReceipt,
    activeReceipt,
    setActiveReceipt,
    openReceiptAndPrint,
    showToast,
    t,
  } = usePos();
  const {
    cart,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    cartSubtotal,
    cartTax,
    cartTaxBreakdown,
    cartDiscount,
    cartTotal,
    settleExactCash,
    selectedCustomer,
    setSelectedCustomer,
    heldOrders,
    holdActiveCart,
    resumeHeldOrder,
    discardHeldOrder,
    settleCartWithC2BReceipt,
  } = useCheckout();

  const canManageInventory = can('manageInventory');
  const canUseStoreCredit = isSuperAdmin || entitlements.capabilities.loyaltyAndStoreCredit;
  const canRedeemLoyalty = can('manageLoyalty');

  const REGISTER_PAGE_SIZE = 24;
  const [selectedCategory, setSelectedCategory] = useState<string>('All Items');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [registerPage, setRegisterPage] = useState<number>(1);
  const [mobileActiveView, setMobileActiveView] = useState<'catalog' | 'cart'>('catalog');
  const [selectedDiscountItem, setSelectedDiscountItem] = useState<CartItem | null>(null);
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState<boolean>(false);
  const [isCustomerSelectOpen, setIsCustomerSelectOpen] = useState<boolean>(false);
  const [isC2BInboxOpen, setIsC2BInboxOpen] = useState<boolean>(false);

  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState<boolean>(false);
  const [isHeldOrdersOpen, setIsHeldOrdersOpen] = useState<boolean>(false);
  const [isBreakdownOpen, setIsBreakdownOpen] = useState<boolean>(false);
  const [isPaceBannerDismissed, setIsPaceBannerDismissed] = useState<boolean>(false);
  const [qtyEditorProductId, setQtyEditorProductId] = useState<string | null>(null);
  const [selectedCartProductId, setSelectedCartProductId] = useState<string | null>(null);
  const [isEditingQuickKeys, setIsEditingQuickKeys] = useState<boolean>(false);

  const quickKeysStorageScope = `${currentBusiness?.id || 'default'}_${currentLocation.id}`;
  const quickKeysOpenStorageKey = `sokopos_quick_keys_open_${quickKeysStorageScope}`;
  const quickKeysPinsStorageKey = `sokopos_quick_keys_pins_${quickKeysStorageScope}`;

  const [isQuickKeysOpen, setIsQuickKeysOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(quickKeysOpenStorageKey) === 'true';
    } catch {
      return false;
    }
  });

  const [pinnedQuickKeyIds, setPinnedQuickKeyIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(quickKeysPinsStorageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      setIsQuickKeysOpen(localStorage.getItem(quickKeysOpenStorageKey) === 'true');
      const raw = localStorage.getItem(quickKeysPinsStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setPinnedQuickKeyIds(
        Array.isArray(parsed)
          ? parsed.filter((id): id is string => typeof id === 'string')
          : []
      );
    } catch {
      setIsQuickKeysOpen(false);
      setPinnedQuickKeyIds([]);
    }
    setIsEditingQuickKeys(false);
  }, [quickKeysOpenStorageKey, quickKeysPinsStorageKey]);

  const toggleQuickKeysOpen = () => {
    setIsQuickKeysOpen((prev) => {
      const next = !prev;
      if (!next) setIsEditingQuickKeys(false);
      try {
        localStorage.setItem(quickKeysOpenStorageKey, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const togglePinQuickKey = (product: Product) => {
    Haptics.light();
    setPinnedQuickKeyIds((prev) => {
      const exists = prev.includes(product.id);
      const next = exists
        ? prev.filter((id) => id !== product.id)
        : [...prev, product.id].slice(0, 12);
      try {
        localStorage.setItem(quickKeysPinsStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      showToast(
        exists
          ? `Removed "${product.name}" from Quick Keys`
          : `Pinned "${product.name}" to Quick Keys`,
        'info'
      );
      return next;
    });
  };

  const resetQuickKeyPins = () => {
    Haptics.light();
    setPinnedQuickKeyIds([]);
    try {
      localStorage.removeItem(quickKeysPinsStorageKey);
    } catch {
      // Ignore storage errors
    }
    showToast('Quick Keys reset to top-selling staples', 'info');
  };

  const workspaceRef = useRef<HTMLDivElement>(null);
  const [catalogWidthPct, setCatalogWidthPct, resetCatalogWidthPct] = useResizablePaneSize({
    storageKey: 'sokopos_register_catalog_width_pct',
    defaultValue: 62,
    min: 44,
    max: 76,
  });

  const hasZeroStockInCart = useMemo(
    () =>
      (cart || []).some((ci) => {
        const prod = (products || []).find((p) => p.id === ci.productId);
        const stock = prod ? (prod.stockByLocation?.[currentLocation.id] ?? 0) : 0;
        return stock <= 0;
      }),
    [cart, products, currentLocation.id]
  );

  const effectiveDarajaConfig = useMemo(() => {
    const branchCfg =
      currentLocation?.darajaConfig && currentLocation.darajaConfig.overrideEnabled !== false
        ? currentLocation.darajaConfig
        : undefined;
    return branchCfg?.status === 'verified' ? branchCfg : currentBusiness?.darajaConfig;
  }, [currentLocation?.darajaConfig, currentBusiness?.darajaConfig]);

  const isDarajaVerified = effectiveDarajaConfig?.status === 'verified';
  const isC2BRegistered = Boolean(effectiveDarajaConfig?.c2bRegisteredAt);
  const canConfigureC2B =
    !isSellingMode &&
    Boolean(isSuperAdmin || currentUser?.role === 'business_owner' || currentUser?.role === 'manager');
  const availableC2BCount = useMemo(
    () => c2bReceipts.filter((r) => r.status === 'available').length,
    [c2bReceipts]
  );

  const [c2bSettlementState, setC2bSettlementState] = useState<{
    isOpen: boolean;
    receipt: DarajaC2BReceipt | null;
    phase: 'committing' | 'confirmed' | 'error';
    stageText: string;
    progress: number;
    errorMessage: string | null;
    confirmedTx: Transaction | null;
  }>({
    isOpen: false,
    receipt: null,
    phase: 'committing',
    stageText: 'Claiming M-Pesa Payment...',
    progress: 0.25,
    errorMessage: null,
    confirmedTx: null,
  });

  const handleAnimatedC2BSettle = async (receipt: DarajaC2BReceipt): Promise<boolean> => {
    if (!activeShift || activeShift.status !== 'open' || cart.length === 0 || hasZeroStockInCart) {
      return settleCartWithC2BReceipt(receipt);
    }

    setC2bSettlementState({
      isOpen: true,
      receipt,
      phase: 'committing',
      stageText: 'Locking C2B Receipt...',
      progress: 0.35,
      errorMessage: null,
      confirmedTx: null,
    });

    let committedTx: Transaction | null = null;
    const ok = await settleCartWithC2BReceipt(receipt, {
      deferReceiptModal: true,
      onStageChange: (stage) => {
        setC2bSettlementState((prev) => ({
          ...prev,
          stageText: stage === 'claiming' ? 'Locking C2B Receipt...' : 'Committing Live Stock...',
          progress: stage === 'claiming' ? 0.42 : 0.78,
        }));
      },
      onCommitted: (tx) => {
        committedTx = tx;
      },
    });

    if (ok && committedTx) {
      setIsC2BInboxOpen(false);
      setC2bSettlementState((prev) => ({
        ...prev,
        phase: 'confirmed',
        stageText: `M-Pesa Settled · ${receipt.transId}`,
        progress: 1,
        confirmedTx: committedTx,
      }));
      return true;
    }

    setC2bSettlementState((prev) => ({
      ...prev,
      phase: 'error',
      progress: 1,
      errorMessage: 'Unable to settle this M-Pesa receipt against the current cart or stock.',
    }));
    return false;
  };

  const handleApplyC2BToCheckout = (receipt: DarajaC2BReceipt) => {
    setPendingCheckoutC2BReceipt(receipt);
    const suggestedMethod: PaymentMethod = receipt.transAmount < cartTotal - 0.5 ? 'split' : 'mpesa';
    onProceedToPayment(suggestedMethod);
  };

  const REGISTER_VIEW_MODE_KEY = 'sokopos_register_view_mode';
  const [catalogViewMode, setCatalogViewMode] = useState<'cards' | 'table'>(() => {
    try {
      const saved = localStorage.getItem(REGISTER_VIEW_MODE_KEY);
      return saved === 'table' ? 'table' : 'cards';
    } catch {
      return 'cards';
    }
  });

  const handleSelectCatalogViewMode = (mode: 'cards' | 'table') => {
    setCatalogViewMode(mode);
    try {
      localStorage.setItem(REGISTER_VIEW_MODE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  };

  const activePeriodKey = getPeriodKey();
  const registerTargetPacing = useMemo(
    () =>
      calculateMonthlyTargetPacing({
        periodKey: activePeriodKey,
        selectedLocationId: currentLocation.id,
        targets: analyticsTargets,
        transactions: transactions || [],
        rollups: analyticsRollups || [],
        products: products || [],
        shifts: shiftHistory || [],
        allowStoreFallback: true,
      }),
    [
      activePeriodKey,
      currentLocation.id,
      analyticsTargets,
      transactions,
      analyticsRollups,
      products,
      shiftHistory,
    ]
  );

  const cartGrossBeforeDiscount = cartSubtotal + cartDiscount;
  const cartEffectiveDiscountPct =
    cartGrossBeforeDiscount > 0 ? (cartDiscount / cartGrossBeforeDiscount) * 100 : 0;
  const branchDiscountCeilingPct = registerTargetPacing.target?.maxDiscountPct ?? 0;
  const isCartOverDiscountCeiling =
    branchDiscountCeilingPct > 0 &&
    cartDiscount > 0 &&
    cartEffectiveDiscountPct > branchDiscountCeilingPct;

  // Void Management Modal State (Edge Case 1)
  const [voidModalState, setVoidModalState] = useState<{
    isOpen: boolean;
    voidType: 'line_item' | 'cart_void';
    item?: CartItem | null;
    itemsToVoid: CartItem[];
  }>({
    isOpen: false,
    voidType: 'line_item',
    item: null,
    itemsToVoid: [],
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const catalogScrollRef = useRef<HTMLDivElement>(null);
  const quickActionsRef = useRef<HTMLDivElement>(null);
  const heldOrdersRef = useRef<HTMLDivElement>(null);

  const RECENT_SEARCHES_STORAGE_KEY = 'sokopos_recent_searches';
  const MAX_RECENT_SEARCHES = 8;

  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item): item is string => typeof item === 'string' && item.trim().length > 0
          );
        }
      }
    } catch {
      // Ignore read errors
    }
    return [];
  });
  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);

  const saveRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;

    setRecentSearches((prev) => {
      const filtered = prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase());
      const updated = [trimmed, ...filtered].slice(0, MAX_RECENT_SEARCHES);
      try {
        localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore write errors
      }
      return updated;
    });
  };

  const removeRecentSearch = (termToRemove: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setRecentSearches((prev) => {
      const updated = prev.filter((item) => item !== termToRemove);
      try {
        localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore write errors
      }
      return updated;
    });
  };

  const clearAllRecentSearches = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } catch {
      // Ignore write errors
    }
  };

  const handleSelectRecentSearch = (term: string) => {
    setSearchQuery(term);
    saveRecentSearch(term);
    setIsSearchFocused(false);
    searchInputRef.current?.focus();
  };

  // Close popovers on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchFocused(false);
      }
      if (
        quickActionsRef.current &&
        !quickActionsRef.current.contains(event.target as Node)
      ) {
        setIsQuickActionsOpen(false);
      }
      if (
        heldOrdersRef.current &&
        !heldOrdersRef.current.contains(event.target as Node)
      ) {
        setIsHeldOrdersOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  // Global Ctrl+F / Cmd+F shortcut to focus product search while on the register tab
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        setMobileActiveView('catalog');
        setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
          setIsSearchFocused(true);
        }, 20);
      }
    };

    const handleFocusSearchEvent = () => {
      setMobileActiveView('catalog');
      setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        setIsSearchFocused(true);
      }, 20);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('focus-register-search', handleFocusSearchEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('focus-register-search', handleFocusSearchEvent);
    };
  }, []);

  const hasPendingPostSaleRefocusRef = useRef<boolean>(false);
  const prevCartQtyRef = useRef<Map<string, number>>(new Map());

  // Track active/selected line item for bottom Quick-Action Bar (auto-tracks newest/updated item)
  useEffect(() => {
    const nextMap = new Map<string, number>();
    let newlyFocusedId: string | null = null;

    for (const item of cart) {
      nextMap.set(item.productId, item.quantity);
      const prevQty = prevCartQtyRef.current.get(item.productId);
      if (prevQty === undefined || prevQty !== item.quantity) {
        newlyFocusedId = item.productId;
      }
    }

    prevCartQtyRef.current = nextMap;

    if (cart.length === 0) {
      setSelectedCartProductId(null);
      setQtyEditorProductId(null);
      return;
    }

    if (newlyFocusedId) {
      setSelectedCartProductId(newlyFocusedId);
      return;
    }

    setSelectedCartProductId((prev) =>
      prev && cart.some((item) => item.productId === prev)
        ? prev
        : cart[cart.length - 1].productId
    );
  }, [cart]);

  const activeOrderLineItem = useMemo(() => {
    if (cart.length === 0) return null;
    return cart.find((i) => i.productId === selectedCartProductId) ?? cart[cart.length - 1];
  }, [cart, selectedCartProductId]);

  const qtyEditorItem = useMemo(
    () => (qtyEditorProductId ? cart.find((i) => i.productId === qtyEditorProductId) ?? null : null),
    [cart, qtyEditorProductId]
  );

  const qtyEditorMaxStock = useMemo(() => {
    if (!qtyEditorItem) return 0;
    const prod = (products || []).find((p) => p.id === qtyEditorItem.productId);
    return prod ? (prod.stockByLocation?.[currentLocation.id] ?? 0) : 0;
  }, [qtyEditorItem, products, currentLocation.id]);

  // Listen for completed sales across Cash, Card, M-Pesa, Split, Credit & Live C2B
  useEffect(() => {
    const handleSaleCompleted = () => {
      hasPendingPostSaleRefocusRef.current = true;
      setSearchQuery('');
      setIsSearchFocused(false);
      setQtyEditorProductId(null);
      setSelectedCartProductId(null);
      setIsDiscountModalOpen(false);
      setVoidModalState((prev) => ({ ...prev, isOpen: false, item: null, itemsToVoid: [] }));
      setMobileActiveView('catalog');
    };

    window.addEventListener('sokopos-sale-completed', handleSaleCompleted);
    return () => window.removeEventListener('sokopos-sale-completed', handleSaleCompleted);
  }, []);

  // Once receipt/settlement overlays close after a sale, guarantee mobile catalog view & refocus desktop search
  useEffect(() => {
    if (!hasPendingPostSaleRefocusRef.current) return;
    if (
      activeReceipt ||
      c2bSettlementState.isOpen ||
      isDiscountModalOpen ||
      voidModalState.isOpen ||
      isCustomerSelectOpen ||
      isC2BInboxOpen ||
      qtyEditorProductId
    ) {
      return;
    }

    hasPendingPostSaleRefocusRef.current = false;
    setMobileActiveView('catalog');

    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 65);
      return () => window.clearTimeout(timer);
    }
  }, [
    activeReceipt,
    c2bSettlementState.isOpen,
    isDiscountModalOpen,
    voidModalState.isOpen,
    isCustomerSelectOpen,
    isC2BInboxOpen,
    qtyEditorProductId,
  ]);

  // Auto-seed top-selling in-stock staples for Quick Keys when no manual pins are saved
  const quickKeyProducts = useMemo(() => {
    const productList = products || [];
    if (pinnedQuickKeyIds.length > 0) {
      const byId = new Map(productList.map((p) => [p.id, p]));
      return pinnedQuickKeyIds
        .map((id) => byId.get(id))
        .filter((p): p is Product => Boolean(p));
    }

    const salesCount = new Map<string, number>();
    (transactions || []).forEach((tx) => {
      if (tx.locationId !== currentLocation.id || tx.status === 'refunded') return;
      (tx.items || []).forEach((it) => {
        salesCount.set(it.productId, (salesCount.get(it.productId) || 0) + it.quantity);
      });
    });

    const inStock = productList.filter((p) => (p.stockByLocation?.[currentLocation.id] ?? 0) > 0);
    inStock.sort((a, b) => (salesCount.get(b.id) || 0) - (salesCount.get(a.id) || 0));
    return inStock.slice(0, 6);
  }, [products, pinnedQuickKeyIds, transactions, currentLocation.id]);

  // Support bulk multiplier search syntax: e.g. "12*5449000000996" or "12*bread"
  const parsedSearchInput = useMemo(() => {
    const raw = searchQuery.trim();
    const match = raw.match(/^(\d{1,4})\s*\*\s*(.*)$/);
    if (!match) {
      return { bulkQty: null as number | null, term: raw };
    }
    const qty = Math.min(9999, Math.max(1, Number.parseInt(match[1], 10)));
    return { bulkQty: qty, term: match[2].trim() };
  }, [searchQuery]);

  // Filtered products:
  // - Browse Preview (empty search): strictly limit to in-stock items (stock > 0) at active branch.
  // - Active Search: surface all matching items including 0-stock so cashiers see an explicit Out of stock badge.
  const isSearchingCatalog = parsedSearchInput.term.length > 0;
  const isScopedServerQuery = parsedSearchInput.term.length >= 2 || selectedCategory !== 'All Items';
  const activeServerSearchKey = `${currentLocation.id}::${selectedCategory}::${parsedSearchInput.term.toLowerCase()}`;
  const [serverSearchCursorByKey, setServerSearchCursorByKey] = useState<{
    key: string;
    cursor: string | null;
    hasMore: boolean;
  } | null>(null);
  const [isLoadingServerSearchMore, setIsLoadingServerSearchMore] = useState(false);

  const filteredProducts = useMemo(() => {
    const trimmed = parsedSearchInput.term;
    const lowered = trimmed.toLowerCase();
    const queryTokens = trimmed ? tokenizeSearchQuery(trimmed) : [];
    return (products || []).filter((p) => {
      const matchCategory =
        selectedCategory === 'All Items' || p.category === selectedCategory;
      if (!matchCategory) return false;

      if (!trimmed) {
        const stock = p.stockByLocation?.[currentLocation.id] ?? 0;
        return stock > 0;
      }

      return (
        p.name.toLowerCase().includes(lowered) ||
        p.sku.toLowerCase().includes(lowered) ||
        p.barcode.includes(trimmed) ||
        matchesProductSearchTokens(p, queryTokens, trimmed)
      );
    });
  }, [products, selectedCategory, parsedSearchInput.term, currentLocation.id]);

  // Reset register page when category, search, view mode, or branch change
  useEffect(() => {
    setRegisterPage(1);
  }, [selectedCategory, searchQuery, catalogViewMode, currentLocation.id]);

  // Debounced server-side indexed & paginated lookup for both owners and PIN-only staff terminals
  useEffect(() => {
    if (!isScopedServerQuery) {
      setServerSearchCursorByKey(null);
      return;
    }
    const trimmed = parsedSearchInput.term;
    const categoryParam = selectedCategory !== 'All Items' ? selectedCategory : undefined;
    const controller = new AbortController();
    const delayMs = trimmed.length >= 2 ? 250 : 60;
    const timer = window.setTimeout(() => {
      void searchCatalogPageOnServer({
        query: trimmed || undefined,
        category: categoryParam,
        locationId: currentLocation.id,
        inStockOnly: trimmed.length === 0,
        pageSize: REGISTER_PAGE_SIZE,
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
    parsedSearchInput.term,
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

  const totalRegisterItems = filteredProducts.length;
  const totalRegisterPages = Math.max(1, Math.ceil(totalRegisterItems / REGISTER_PAGE_SIZE));
  const safeRegisterPage = Math.min(registerPage, totalRegisterPages);
  const registerPageStart = (safeRegisterPage - 1) * REGISTER_PAGE_SIZE;
  const registerPageEnd = Math.min(registerPageStart + REGISTER_PAGE_SIZE, totalRegisterItems);

  const paginatedRegisterProducts = useMemo(
    () => filteredProducts.slice(registerPageStart, registerPageStart + REGISTER_PAGE_SIZE),
    [filteredProducts, registerPageStart]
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
    const urls = paginatedRegisterProducts.map((p) => p.imageUrl);
    if (urls.some(Boolean)) {
      void warmCatalogProductPhotoBatch(urls);
    }
  }, [paginatedRegisterProducts]);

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
          category: selectedCategory !== 'All Items' ? selectedCategory : undefined,
          locationId: currentLocation.id,
          inStockOnly: trimmed.length === 0,
          pageSize: REGISTER_PAGE_SIZE,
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

  const handleGoToRegisterPage = async (targetPage: number) => {
    if (targetPage < 1) return;
    if (targetPage <= totalRegisterPages) {
      setRegisterPage(targetPage);
      catalogScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (effectiveHasMoreProducts && !effectiveIsLoadingMore) {
      const added = await handleLoadNextServerPage();
      if (added > 0) {
        setRegisterPage(totalRegisterPages + 1);
        catalogScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const totalCartCount = (cart || []).reduce((acc, item) => acc + item.quantity, 0);

  const handleOpenCartVoid = () => {
    if (cart.length === 0) return;
    setVoidModalState({
      isOpen: true,
      voidType: 'cart_void',
      item: null,
      itemsToVoid: cart,
    });
  };

  const handleOpenLineItemVoid = (targetItem: CartItem) => {
    setVoidModalState({
      isOpen: true,
      voidType: 'line_item',
      item: targetItem,
      itemsToVoid: [targetItem],
    });
  };

  const handleCatalogItemPress = (prod: Product) => {
    if (isEditingQuickKeys) {
      togglePinQuickKey(prod);
      return;
    }
    const qtyToAdd = parsedSearchInput.bulkQty ?? 1;
    if (parsedSearchInput.term) {
      saveRecentSearch(parsedSearchInput.term);
    }
    addToCart(prod, qtyToAdd);
    if (parsedSearchInput.bulkQty) {
      setSearchQuery('');
    }
  };

  const handleSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (searchQuery) {
        setSearchQuery('');
      } else {
        (e.target as HTMLInputElement).blur();
        setIsSearchFocused(false);
      }
      return;
    }
    if (e.key === 'Enter') {
      const term = parsedSearchInput.term;
      const bulkQty = parsedSearchInput.bulkQty;

      if (term) {
        e.preventDefault();
        saveRecentSearch(term);
        setIsSearchFocused(false);

        if (bulkQty && bulkQty > 1) {
          const cleanCode = term.replace(/\s+/g, '');
          const cleanLower = cleanCode.toLowerCase();
          let bulkMatch = (products || []).find(
            (p) =>
              p.barcode === cleanCode ||
              p.sku.toLowerCase() === cleanLower ||
              p.barcode.replace(/\s+/g, '') === cleanCode
          );
          if (!bulkMatch && filteredProducts.length === 0) {
            const cloudMatch = await lookupProductByCodeInCloud(term);
            if (cloudMatch) bulkMatch = cloudMatch;
          }
          if (!bulkMatch && filteredProducts.length === 1) {
            bulkMatch = filteredProducts[0];
          }
          if (bulkMatch) {
            addToCart(bulkMatch, bulkQty);
            setSearchQuery('');
            return;
          }
        }

        // 1. Direct barcode or SKU lookup (local cache first, then targeted Firestore lookup)
        let res = handleBarcodeScanned(term);
        if (res.success) {
          setSearchQuery('');
          return;
        }

        if (res.reason === 'not_found' && filteredProducts.length === 0) {
          const cloudMatch = await lookupProductByCodeInCloud(term);
          if (cloudMatch) {
            res = handleBarcodeScanned(term, cloudMatch);
            if (res.success) {
              setSearchQuery('');
              return;
            }
            if (res.reason === 'out_of_stock') {
              return;
            }
          }
        }

        // 2. If exactly one in-stock product matches the search query, add it directly to cart
        if (filteredProducts.length === 1) {
          const singleProd = filteredProducts[0];
          const singleStock = singleProd.stockByLocation?.[currentLocation.id] ?? 0;
          if (singleStock > 0) {
            addToCart(singleProd, bulkQty ?? 1);
            setSearchQuery('');
          } else {
            showToast(
              `Cannot sell "${singleProd.name}": Out of stock (0 units at ${currentLocation.name}).`,
              'error'
            );
          }
          return;
        }

        // 3. Unrecognized barcode/SKU with zero catalog matches -> open unified Quick-Add / Restricted notice
        if (res.reason === 'not_found' && filteredProducts.length === 0) {
          openUnknownBarcodeModal(term, { source: 'search' });
        }
      } else if (!searchQuery.trim() && cart.length > 0) {
        // Quick Settle on empty Enter
        e.preventDefault();
        onProceedToPayment();
      }
    }
  };

  // Strict Rule: The sales interface remains completely inaccessible until a shift session is active
  if (!activeShift || activeShift.status !== 'open') {
    return (
      <div
        id="register-session-locked-view"
        className="flex-1 h-full w-full flex items-center justify-center p-3 sm:p-4 md:p-6 bg-slate-100 dark:bg-slate-950 overflow-y-auto"
      >
        <div className="my-auto w-full flex flex-col items-center justify-center gap-4">
          <SetupChecklistCard
            onNavigateTab={onNavigateTab}
            className="max-w-3xl w-full"
          />
          <ShiftInitializationCard />
        </div>
      </div>
    );
  }

  const isTaxExclusive = currentBusiness?.taxSettings?.pricingType === 'exclusive';
  const summarySubtotalAmount = isTaxExclusive ? cartSubtotal : cartTotal + cartDiscount;

  return (
    <div
      ref={workspaceRef}
      id="register-pos-workspace"
      className="flex-1 flex flex-col md:flex-row overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 relative min-h-0 h-full w-full"
    >
      {/* Mobile Top Segmented View Switcher */}
      <div className="md:hidden bg-white dark:bg-slate-900 border-b border-slate-300 dark:border-slate-800 px-3 py-2 flex items-center gap-2 shrink-0 z-20">
        <button
          type="button"
          onClick={() => setMobileActiveView('catalog')}
          className={`flex-1 min-h-[44px] py-2 px-3 rounded-lg text-xs font-bold transition-colors duration-150 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
            mobileActiveView === 'catalog'
              ? 'bg-[#1d4ed8] text-white'
              : 'bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
          <span className="tabular-nums">Catalog ({filteredProducts.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileActiveView('cart')}
          className={`flex-1 min-h-[44px] py-2 px-3 rounded-lg text-xs font-bold transition-colors duration-150 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
            mobileActiveView === 'cart'
              ? 'bg-[#1d4ed8] text-white'
              : 'bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
          <SpringBounceBadge
            bounceKey={totalCartCount}
            peakScale={1.18}
            hopY={-1.5}
            className="inline-block tabular-nums"
          >
            Order ({totalCartCount})
          </SpringBounceBadge>
          {totalCartCount > 0 && (
            <SpringBounceBadge
              bounceKey={`${totalCartCount}-${cartTotal.toFixed(0)}`}
              peakScale={1.12}
              hopY={-1}
              className={`inline-block text-[11px] font-mono tabular-nums ${mobileActiveView === 'cart' ? 'text-blue-100' : 'text-slate-600 dark:text-slate-300'}`}
            >
              · {currentLocation.currency} {cartTotal.toFixed(0)}
            </SpringBounceBadge>
          )}
        </button>
      </div>

      {/* Products Workspace (Left / resizable on desktop, full screen on mobile catalog view) */}
      <div
        style={{ '--catalog-w': `${catalogWidthPct}%` } as React.CSSProperties}
        className={`flex-1 md:flex-none md:w-[var(--catalog-w)] p-3 sm:p-4 flex flex-col gap-2.5 sm:gap-3 bg-slate-50 dark:bg-slate-950 overflow-hidden relative min-h-0 min-w-0 ${
          mobileActiveView === 'catalog' ? 'flex' : 'hidden md:flex'
        }`}
      >
        <SetupChecklistCard onNavigateTab={onNavigateTab} className="shrink-0" />

        {!isDemoSession && (
          <LiveC2BBanner
            receipts={c2bReceipts}
            dismissedIds={dismissedC2BIds}
            currency={currentLocation.currency}
            cartTotal={cartTotal}
            cartItemCount={cart.length}
            hasZeroStock={hasZeroStockInCart}
            onSettleExact={handleAnimatedC2BSettle}
            onApplyToCheckout={handleApplyC2BToCheckout}
            onOpenInbox={() => setIsC2BInboxOpen(true)}
            onDismiss={dismissBannerC2BReceipt}
          />
        )}

        {/* Prominent Walk-in Customer Selector Bar */}
        <div className="shrink-0">
          {!selectedCustomer ? (
            <button
              id="register-customer-selector-btn"
              type="button"
              onClick={() => setIsCustomerSelectOpen(true)}
              className="w-full min-h-[44px] bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 flex items-center justify-between gap-2 transition-colors duration-150 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-[#1d4ed8]"
              title="Select customer for loyalty points or store credit"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[#1d4ed8] dark:text-blue-400 flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    Walk-in Customer
                  </span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#1d4ed8] dark:text-blue-400 shrink-0 whitespace-nowrap">
                <span>Assign</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </span>
            </button>
          ) : (
            <div className="w-full min-h-[44px] bg-white dark:bg-slate-900 border-2 border-[#1d4ed8] dark:border-blue-500 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#1d4ed8] text-white font-bold text-xs flex items-center justify-center shrink-0">
                  {selectedCustomer.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {selectedCustomer.name}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 truncate">
                      {selectedCustomer.phone}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] tabular-nums">
                    <span className="text-slate-700 dark:text-slate-300 font-semibold inline-flex items-center gap-1">
                      <Star className="w-3 h-3 fill-amber-500 text-amber-600 dark:text-amber-400" />
                      {selectedCustomer.loyaltyPoints || 0} pts
                    </span>
                    <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                    <span
                      className={`font-bold font-mono tabular-nums ${
                        (selectedCustomer.storeCreditBalance || 0) < 0
                          ? 'text-[#b91c1c] dark:text-red-400'
                          : (selectedCustomer.storeCreditBalance || 0) > 0
                          ? 'text-[#047857] dark:text-emerald-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {(selectedCustomer.storeCreditBalance || 0) < 0
                        ? `Tab: -${currentLocation.currency} ${Math.abs(selectedCustomer.storeCreditBalance).toFixed(0)}`
                        : (selectedCustomer.storeCreditBalance || 0) > 0
                        ? `Credit: +${currentLocation.currency} ${selectedCustomer.storeCreditBalance.toFixed(0)}`
                        : 'Tab: Clear'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCustomerSelectOpen(true)}
                  className="min-h-[40px] px-2.5 text-xs font-bold text-[#1d4ed8] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition cursor-pointer whitespace-nowrap"
                  title="Change customer"
                >
                  Change
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCustomer(null)}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-[#b91c1c] dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
                  title="Reset to Walk-in Customer"
                  aria-label="Reset to Walk-in Customer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Unified Single-Row Command Bar (Search + Scan + Cards/Express Table Toggle + More) */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Quick Search with Barcode Enter support & Ctrl+F shortcut */}
          <div ref={searchContainerRef} className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="register-search-input"
              ref={searchInputRef}
              type="text"
              aria-label={t('reg_search_placeholder', 'Search by product name, SKU, or barcode')}
              value={searchQuery}
              onFocus={() => setIsSearchFocused(true)}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 pl-9 pr-28 sm:pr-32 text-base sm:text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1d4ed8] focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 transition"
            />
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {parsedSearchInput.bulkQty && (
                <span className="px-1.5 text-[11px] font-mono font-bold text-[#1d4ed8] dark:text-blue-400 tabular-nums select-none">
                  {parsedSearchInput.bulkQty}×
                </span>
              )}
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                  title="Clear search"
                  className="min-w-[34px] min-h-[34px] flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={openBarcodeScanner}
                className="min-h-[34px] px-2.5 py-1 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
                title="Open Camera Scanner (F2)"
              >
                <Scan className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                <span>{t('action_scan', 'Scan')}</span>
              </button>
            </div>

            {/* Recent Searches Dropdown Popover */}
            <DropdownSurface
              isOpen={isSearchFocused}
              className="absolute top-full left-0 right-0 mt-1.5 z-40 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-slate-300 dark:border-slate-700 py-1.5 overflow-hidden"
            >
                <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 text-[11px]">
                  <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-300">
                    <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Recent Searches</span>
                  </div>
                  {recentSearches.length > 0 && (
                    <button
                      type="button"
                      onClick={clearAllRecentSearches}
                      className="min-h-[32px] px-2 text-[11px] font-bold text-slate-600 dark:text-slate-400 hover:text-[#b91c1c] dark:hover:text-red-400 rounded transition cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                {recentSearches.length > 0 ? (
                  <div className="max-h-56 overflow-y-auto py-1">
                    {recentSearches.map((term) => {
                      const matchCount = (products || []).filter(
                        (p) =>
                          p.name.toLowerCase().includes(term.toLowerCase()) ||
                          p.sku.toLowerCase().includes(term.toLowerCase()) ||
                          p.barcode.includes(term)
                      ).length;

                      return (
                        <div
                          key={term}
                          onClick={() => handleSelectRecentSearch(term)}
                          className="flex items-center justify-between pl-3 pr-1.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer group text-xs min-h-[44px]"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 group-hover:text-[#1d4ed8] dark:group-hover:text-blue-400 shrink-0" />
                            <span className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#1d4ed8] dark:group-hover:text-blue-400 truncate">
                              {term}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                              · {matchCount} {matchCount === 1 ? 'match' : 'matches'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => removeRecentSearch(term, e)}
                            title={`Remove "${term}" from history`}
                            aria-label={`Remove "${term}" from recent searches`}
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-[#b91c1c] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition shrink-0 ml-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-3 text-center text-slate-500 dark:text-slate-400 text-xs">
                    <p className="font-semibold text-slate-700 dark:text-slate-300">No recent searches yet</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Products searched by name, SKU or barcode will appear here.
                    </p>
                  </div>
                )}
            </DropdownSurface>
          </div>

          {/* Segmented View Switcher: Product Cards vs Express Table */}
          <div
            role="group"
            aria-label="Catalog display mode"
            className="inline-flex items-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-0.5 shrink-0"
          >
            <button
              id="register-cards-view-toggle"
              type="button"
              onClick={() => handleSelectCatalogViewMode('cards')}
              aria-pressed={catalogViewMode === 'cards'}
              aria-label="Visual Product Cards"
              title="Visual Product Cards (Best for loose & un-barcoded goods)"
              className={`min-w-[40px] min-h-[40px] px-2.5 rounded-lg text-xs font-bold flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 ${
                catalogViewMode === 'cards'
                  ? 'bg-[#1d4ed8] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
            <button
              id="register-express-table-toggle"
              type="button"
              onClick={() => handleSelectCatalogViewMode('table')}
              aria-pressed={catalogViewMode === 'table'}
              aria-label="Express Table"
              title="Express Table (High-density barcode & tabular entry)"
              className={`min-w-[40px] min-h-[40px] px-2.5 rounded-lg text-xs font-bold flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 ${
                catalogViewMode === 'table'
                  ? 'bg-[#1d4ed8] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Table2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* Progressive Register Quick Actions Popover */}
          <div ref={quickActionsRef} className="relative shrink-0">
            <button
              id="register-quick-actions-btn"
              type="button"
              aria-expanded={isQuickActionsOpen}
              onClick={() => setIsQuickActionsOpen((prev) => !prev)}
              className="min-h-[44px] px-3 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap"
              title="More Register Actions"
            >
              <MoreHorizontal className="w-4 h-4 text-slate-700 dark:text-slate-300 shrink-0" />
              <span className="hidden xl:inline">More</span>
            </button>

            <DropdownSurface
              isOpen={isQuickActionsOpen}
              className="absolute right-0 top-full mt-1.5 w-64 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-slate-300 dark:border-slate-700 p-1.5 z-40 text-xs"
            >
                <button
                  type="button"
                  onClick={() => {
                    setIsQuickActionsOpen(false);
                    setIsCustomerSelectOpen(true);
                  }}
                  className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  <User className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                  <span className="truncate">
                    {selectedCustomer ? `Customer: ${selectedCustomer.name}` : 'Assign Customer'}
                  </span>
                </button>
                {heldOrders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsQuickActionsOpen(false);
                      setMobileActiveView('cart');
                      setIsHeldOrdersOpen(true);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-left font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <PauseCircle className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                      <span>{t('reg_resume_cart', 'Held Orders')}</span>
                    </span>
                    <span className="text-[11px] font-mono font-bold text-[#1d4ed8] dark:text-blue-400 tabular-nums">
                      {heldOrders.length}
                    </span>
                  </button>
                )}
                {!isSellingMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setIsQuickActionsOpen(false);
                        openReturnsModal(null);
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                      <span>{t('nav_returns', 'Returns & Refunds')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsQuickActionsOpen(false);
                        openShiftManagement();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    >
                      <Clock className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                      <span>Shift &amp; Till Drawer</span>
                    </button>
                  </>
                )}

                <div className="mt-1 pt-1.5 px-3 pb-1 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                    <Keyboard className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                    <span>Shortcuts</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Search catalog</span>
                    <kbd className="font-mono font-semibold text-slate-900 dark:text-slate-100">Ctrl+F</kbd>
                  </div>
                  <div className="flex justify-between">
                    <span>Exact Cash</span>
                    <kbd className="font-mono font-semibold text-slate-900 dark:text-slate-100">F1</kbd>
                  </div>
                  <div className="flex justify-between">
                    <span>Pay / Checkout</span>
                    <kbd className="font-mono font-semibold text-slate-900 dark:text-slate-100">Enter / Space</kbd>
                  </div>
                </div>
            </DropdownSurface>
          </div>
        </div>

        {/* Non-Blocking Daily Target Pacing Strip */}
        {registerTargetPacing.hasRevenueTarget && !isPaceBannerDismissed && (
          <div className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 text-xs shrink-0 text-slate-900 dark:text-slate-100">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <Target
                className={`w-3.5 h-3.5 shrink-0 ${
                  registerTargetPacing.revenueStatus === 'behind'
                    ? 'text-[#b91c1c] dark:text-red-400'
                    : registerTargetPacing.revenueStatus === 'watch'
                    ? 'text-slate-700 dark:text-slate-300'
                    : 'text-[#047857] dark:text-emerald-400'
                }`}
              />
              <span className="font-mono font-semibold tabular-nums">
                {registerTargetPacing.revenueRemaining <= 0
                  ? `Month goal met (${registerTargetPacing.revenuePct.toFixed(0)}%)`
                  : `Today ${currentLocation.currency} ${registerTargetPacing.todayNetRevenue.toLocaleString(
                      undefined,
                      { maximumFractionDigits: 0 }
                    )} / ${currentLocation.currency} ${registerTargetPacing.requiredDailyRunRate.toLocaleString(
                      undefined,
                      { maximumFractionDigits: 0 }
                    )} daily target`}
              </span>
              <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
              <span className="font-bold hidden sm:inline whitespace-nowrap">
                {registerTargetPacing.revenueStatus === 'achieved'
                  ? 'Goal Achieved'
                  : registerTargetPacing.revenueStatus === 'on_track'
                  ? 'On Pace'
                  : registerTargetPacing.revenueStatus === 'watch'
                  ? 'Watch Pace'
                  : 'Behind Pace'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsPaceBannerDismissed(true)}
              aria-label="Dismiss daily pace indicator"
              className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Subtle Toggleable Quick-Sell Bar */}
        {quickKeyProducts.length > 0 && (
          <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <button
                id="register-quick-keys-toggle"
                type="button"
                aria-expanded={isQuickKeysOpen}
                onClick={toggleQuickKeysOpen}
                className="min-h-[34px] flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 hover:text-[#1d4ed8] dark:hover:text-blue-400 transition cursor-pointer whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-blue-400 shrink-0" />
                <span>Quick Keys</span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  · {pinnedQuickKeyIds.length > 0 ? `${quickKeyProducts.length} pinned` : `${quickKeyProducts.length} staples`}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform duration-150 ${
                    isQuickKeysOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isQuickKeysOpen && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {isEditingQuickKeys && pinnedQuickKeyIds.length > 0 && (
                    <button
                      type="button"
                      onClick={resetQuickKeyPins}
                      className="min-h-[32px] px-2 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
                    >
                      Auto
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsEditingQuickKeys((prev) => !prev)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                      isEditingQuickKeys
                        ? 'bg-[#1d4ed8] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Pin className="w-3 h-3 shrink-0" />
                    <span>{isEditingQuickKeys ? 'Done' : 'Edit Pins'}</span>
                  </button>
                </div>
              )}
            </div>

            {isQuickKeysOpen && (
              <div className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                {isEditingQuickKeys && (
                  <p className="text-[11px] text-[#1d4ed8] dark:text-blue-400 font-semibold">
                    Tap any product card or row below to pin or unpin it from Quick Keys.
                  </p>
                )}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none touch-pan-x">
                  {quickKeyProducts.map((prod) => {
                    const stock = prod.stockByLocation?.[currentLocation.id] ?? 0;
                    const isOut = stock <= 0;
                    const inCart = cart.find((ci) => ci.productId === prod.id);

                    return (
                      <button
                        key={prod.id}
                        type="button"
                        disabled={!isEditingQuickKeys && isOut}
                        onClick={() => {
                          if (isEditingQuickKeys) {
                            togglePinQuickKey(prod);
                          } else {
                            addToCart(prod, parsedSearchInput.bulkQty ?? 1);
                            if (parsedSearchInput.bulkQty) setSearchQuery('');
                          }
                        }}
                        className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed touch-manipulation ${
                          isEditingQuickKeys
                            ? 'bg-blue-50/70 dark:bg-blue-950/35 border-[#1d4ed8]/40 dark:border-blue-500/40 text-slate-900 dark:text-slate-100'
                            : inCart
                            ? 'bg-blue-50/70 dark:bg-blue-950/40 border-[#1d4ed8] dark:border-blue-500 text-[#1d4ed8] dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:border-[#1d4ed8] dark:hover:border-blue-500'
                        }`}
                        title={
                          isEditingQuickKeys
                            ? `Toggle pin for ${prod.name}`
                            : isOut
                            ? `${prod.name} is out of stock`
                            : `Quick add ${prod.name}`
                        }
                      >
                        <span className="max-w-[130px] truncate">{prod.name}</span>
                        <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          {prod.sellingPrice.toFixed(0)}
                        </span>
                        {inCart && !isEditingQuickKeys && (
                          <span className="font-mono text-[11px] font-bold text-[#1d4ed8] dark:text-blue-400 tabular-nums">
                            · {inCart.quantity}
                          </span>
                        )}
                        {isEditingQuickKeys && (
                          <X className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Category Filter Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-0.5 shrink-0 scrollbar-none touch-pan-x">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold transition-all duration-150 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1d4ed8] ${
                selectedCategory === cat
                  ? 'bg-[#1d4ed8] text-white border border-[#1d4ed8]'
                  : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Catalog Viewport: Product Cards Grid OR High-Density Express Table */}
        <div
          ref={catalogScrollRef}
          className="flex-1 overflow-y-auto pr-0.5 sm:pr-1 pb-4 md:pb-1 min-h-0"
        >
          {filteredProducts.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-slate-500 dark:text-slate-400 text-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl">
              <ShoppingBag className="w-12 h-12 mb-3 stroke-1 text-slate-400 dark:text-slate-500" />
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {searchQuery.trim()
                  ? isSearchingCloudProducts
                    ? `Searching catalog for "${searchQuery.trim()}"...`
                    : `No items match "${searchQuery.trim()}"`
                  : selectedCategory !== 'All Items'
                  ? `No in-stock items in "${selectedCategory}"`
                  : 'No in-stock items available in preview'}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-sm">
                {searchQuery.trim()
                  ? !isSellingMode && canManageInventory
                    ? 'You can add this barcode or SKU directly to your catalog, or clear the search.'
                    : isSellingMode
                    ? 'Try another category or clear the search query.'
                    : 'Try another category, clear the search query, or ask a manager to add missing stock.'
                  : 'Zero-stock products are hidden from browse preview. Search by name, SKU, or barcode to check out-of-stock items.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {searchQuery.trim() ? (
                  <>
                    {!isSellingMode && canManageInventory && (
                      <button
                        type="button"
                        onClick={() => openUnknownBarcodeModal(searchQuery.trim(), { source: 'search' })}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                      >
                        <PackagePlus className="w-4 h-4" />
                        <span>Add &quot;{searchQuery.trim()}&quot; to Inventory</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      Clear Search
                    </button>
                  </>
                ) : (
                  <>
                    {selectedCategory !== 'All Items' && (
                      <button
                        type="button"
                        onClick={() => setSelectedCategory('All Items')}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                      >
                        Show All Categories
                      </button>
                    )}
                    {effectiveHasMoreProducts && (
                      <button
                        type="button"
                        onClick={() => void handleLoadNextServerPage()}
                        disabled={effectiveIsLoadingMore}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                      >
                        {effectiveIsLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>Load Next Page from Server</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : catalogViewMode === 'cards' ? (
            <FlipList className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
              {paginatedRegisterProducts.map((prod) => {
                const stock = prod.stockByLocation[currentLocation.id] ?? 0;
                const isOutOfStock = stock <= 0;
                const isLowStock = stock > 0 && stock <= prod.reorderPoint;
                const inCart = cart.find((item) => item.productId === prod.id);
                const categoryColor = categoryColorMap.get(
                  String(prod.category || '').trim().toLowerCase()
                );

                return (
                  <FlipItem key={prod.id} className="h-full">
                    <button
                      type="button"
                      disabled={!isEditingQuickKeys && isOutOfStock}
                      onClick={() => handleCatalogItemPress(prod)}
                      title={
                        isEditingQuickKeys
                          ? `Pin or unpin ${prod.name}`
                          : isOutOfStock
                          ? `Cannot sell ${prod.name}: 0 stock available`
                          : `Add ${prod.name} to cart`
                      }
                      className={`w-full h-full rounded-xl p-2.5 sm:p-3 flex flex-col justify-between text-left transition-all duration-150 select-none relative touch-manipulation ${
                        !isEditingQuickKeys && isOutOfStock
                          ? 'bg-slate-100 dark:bg-slate-900/60 border border-slate-300 dark:border-slate-800 opacity-65 cursor-not-allowed'
                          : isEditingQuickKeys && pinnedQuickKeyIds.includes(prod.id)
                          ? 'bg-blue-50/70 dark:bg-blue-950/40 border-2 border-[#1d4ed8] dark:border-blue-500 cursor-pointer'
                          : inCart
                          ? 'bg-blue-50/70 dark:bg-blue-950/40 border-2 border-[#1d4ed8] dark:border-blue-500 cursor-pointer hover:bg-blue-50 dark:hover:bg-blue-950/60 active:scale-[0.98]'
                          : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 cursor-pointer hover:border-[#1d4ed8] dark:hover:border-blue-500 active:scale-[0.98] group'
                      }`}
                    >
                      {isEditingQuickKeys ? (
                        <div
                          className={`absolute top-3.5 right-3.5 z-10 w-6 h-6 rounded-md flex items-center justify-center ${
                            pinnedQuickKeyIds.includes(prod.id)
                              ? 'bg-[#1d4ed8] text-white'
                              : 'bg-white/90 dark:bg-slate-800/90 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </div>
                      ) : (
                        inCart && (
                          <div className="absolute top-3.5 right-3.5 z-10 bg-[#1d4ed8] text-white text-[11px] font-mono font-bold tabular-nums min-w-[24px] h-[24px] px-1.5 rounded-md flex items-center justify-center shadow-xs">
                            {inCart.quantity}
                          </div>
                        )
                      )}

                      <div className="w-full space-y-2">
                        <ProductThumbnail
                          name={prod.name}
                          category={prod.category}
                          categoryColor={categoryColor}
                          imageUrl={prod.imageUrl}
                          size="card"
                        />

                        <h4
                          className={`text-xs sm:text-[13px] font-bold leading-snug line-clamp-2 ${
                            isOutOfStock
                              ? 'text-slate-600 dark:text-slate-400'
                              : 'text-slate-900 dark:text-slate-100 group-hover:text-[#1d4ed8] dark:group-hover:text-blue-400 transition-colors'
                          }`}
                        >
                          {prod.name}
                        </h4>
                      </div>

                      <div className="mt-2.5 flex items-baseline justify-between gap-2 w-full">
                        <div className="min-w-0">
                          {isOutOfStock ? (
                            <span className="text-[11px] text-[#b91c1c] dark:text-red-400 font-bold inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>Out</span>
                            </span>
                          ) : isLowStock ? (
                            <span className="text-[11px] text-amber-700 dark:text-amber-400 font-bold tabular-nums">
                              {stock} left
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-600 dark:text-slate-400 font-medium tabular-nums">
                              {stock} stock
                            </span>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <div
                            className={`text-xs sm:text-sm font-bold font-mono tabular-nums tracking-tight ${
                              isOutOfStock
                                ? 'text-slate-500 dark:text-slate-500 line-through'
                                : 'text-[#1d4ed8] dark:text-blue-400'
                            }`}
                          >
                            {currentLocation.currency} {prod.sellingPrice.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    </button>
                  </FlipItem>
                );
              })}
            </FlipList>
          ) : (
            /* Express Table Mode: High-Density Supermarket Tabular Scan & Touch Entry */
            <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-950 border-b border-slate-300 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wide text-slate-800 dark:text-slate-300 sticky top-0 z-10">
                    <tr>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-2 text-center">Qty</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        Unit ({currentLocation.currency})
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        Subtotal ({currentLocation.currency})
                      </th>
                    </tr>
                  </thead>
                  <FlipTableBody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-[13px]">
                    {paginatedRegisterProducts.map((prod) => {
                      const stock = prod.stockByLocation[currentLocation.id] ?? 0;
                      const isOutOfStock = stock <= 0;
                      const isLowStock = stock > 0 && stock <= prod.reorderPoint;
                      const inCart = cart.find((item) => item.productId === prod.id);
                      const rowSubtotal = inCart ? getItemLineTotal(inCart) : 0;
                      const categoryColor = categoryColorMap.get(
                        String(prod.category || '').trim().toLowerCase()
                      );

                      return (
                        <FlipTableRow
                          key={prod.id}
                          className={`transition-colors ${
                            isOutOfStock
                              ? 'bg-slate-100/80 dark:bg-slate-900/50 opacity-65'
                              : inCart
                              ? 'bg-blue-50/70 dark:bg-blue-950/35'
                              : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <td className="py-2 px-3 align-middle">
                            <button
                              type="button"
                              disabled={!isEditingQuickKeys && isOutOfStock}
                              onClick={() => handleCatalogItemPress(prod)}
                              className="w-full text-left min-h-[44px] flex items-center gap-2.5 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ProductThumbnail
                                name={prod.name}
                                category={prod.category}
                                categoryColor={categoryColor}
                                imageUrl={prod.imageUrl}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-1">
                                  {prod.name}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums flex items-center gap-1.5 mt-0.5">
                                  <span>{prod.sku || prod.barcode}</span>
                                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                                  {isOutOfStock ? (
                                    <span className="font-sans font-bold text-[#b91c1c] dark:text-red-400">Out of stock</span>
                                  ) : isLowStock ? (
                                    <span className="font-sans font-bold text-amber-700 dark:text-amber-400">{stock} left</span>
                                  ) : (
                                    <span className="font-sans text-slate-600 dark:text-slate-400">{stock} in stock</span>
                                  )}
                                </div>
                              </div>
                            </button>
                          </td>

                          <td className="py-2 px-2 align-middle text-center">
                            {isOutOfStock ? (
                              <span className="text-[11px] font-bold text-[#b91c1c] dark:text-red-400">—</span>
                            ) : inCart ? (
                              <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => {
                                    Haptics.light();
                                    if (inCart.quantity <= 1) {
                                      handleOpenLineItemVoid(inCart);
                                    } else {
                                      updateCartQuantity(prod.id, inCart.quantity - 1);
                                    }
                                  }}
                                  className="w-11 h-11 flex items-center justify-center text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 active:bg-blue-100 dark:active:bg-blue-900/50 transition cursor-pointer touch-manipulation"
                                  aria-label={`Decrease quantity of ${prod.name}`}
                                  title="Decrease quantity"
                                >
                                  <Minus className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    Haptics.light();
                                    setQtyEditorProductId(prod.id);
                                  }}
                                  className="min-w-[38px] h-11 px-1.5 flex items-center justify-center font-mono font-bold tabular-nums text-[#1d4ed8] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 underline decoration-dotted underline-offset-4 transition cursor-pointer touch-manipulation"
                                  aria-label={`Edit exact quantity of ${prod.name}, currently ${inCart.quantity}`}
                                  title="Tap to enter exact count or bulk pack"
                                >
                                  {inCart.quantity}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    Haptics.light();
                                    addToCart(prod, 1);
                                  }}
                                  className="w-11 h-11 flex items-center justify-center text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 active:bg-blue-100 dark:active:bg-blue-900/50 transition cursor-pointer touch-manipulation"
                                  aria-label={`Increase quantity of ${prod.name}`}
                                  title="Increase quantity"
                                >
                                  <Plus className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCatalogItemPress(prod)}
                                className="min-h-[44px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#1d4ed8] dark:hover:border-blue-500 hover:text-[#1d4ed8] dark:hover:text-blue-400 text-slate-900 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer touch-manipulation whitespace-nowrap"
                                aria-label={isEditingQuickKeys ? `Pin ${prod.name}` : `Add ${prod.name} to order`}
                              >
                                {isEditingQuickKeys ? (
                                  <>
                                    <Pin className="w-3.5 h-3.5" />
                                    <span>{pinnedQuickKeyIds.includes(prod.id) ? 'Pinned' : 'Pin'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>{parsedSearchInput.bulkQty ? `Add ${parsedSearchInput.bulkQty}` : 'Add'}</span>
                                  </>
                                )}
                              </button>
                            )}
                          </td>

                          <td className="py-2 px-3 align-middle text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {prod.sellingPrice.toFixed(2)}
                          </td>

                          <td className="py-2 px-3 align-middle text-right font-mono font-bold tabular-nums whitespace-nowrap">
                            {inCart ? (
                              <span className="text-[#1d4ed8] dark:text-blue-400">{rowSubtotal.toFixed(2)}</span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">—</span>
                            )}
                          </td>
                        </FlipTableRow>
                      );
                    })}
                  </FlipTableBody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Register Catalog Pagination Bar (44px touch-friendly controls) */}
        {(totalRegisterItems > 0 || effectiveHasMoreProducts) && (
          <div
            className={`shrink-0 pt-2 border-t border-slate-300 dark:border-slate-800 flex items-center justify-between gap-2 ${
              cart.length > 0 && mobileActiveView === 'catalog' ? 'mb-16 md:mb-0' : ''
            }`}
          >
            <div className="text-xs text-slate-700 dark:text-slate-300 font-medium tabular-nums flex items-center gap-1.5 min-w-0 truncate">
              {isSearchingCloudProducts && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1d4ed8] dark:text-blue-400 shrink-0" />
              )}
              <span className="truncate">
                {totalRegisterItems === 0
                  ? '0 items'
                  : `${registerPageStart + 1}–${registerPageEnd} of ${totalRegisterItems}`}
              </span>
              {!isSearchingCatalog && (
                <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  · In-stock preview
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleGoToRegisterPage(safeRegisterPage - 1)}
                disabled={safeRegisterPage <= 1 || effectiveIsLoadingMore}
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Prev</span>
              </button>

              <span className="min-w-[68px] text-center text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {safeRegisterPage} / {totalRegisterPages}
                {effectiveHasMoreProducts ? '+' : ''}
              </span>

              <button
                type="button"
                onClick={() => void handleGoToRegisterPage(safeRegisterPage + 1)}
                disabled={(safeRegisterPage >= totalRegisterPages && !effectiveHasMoreProducts) || effectiveIsLoadingMore}
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {effectiveIsLoadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#1d4ed8] dark:text-blue-400" />
                    <span>Loading</span>
                  </>
                ) : (
                  <>
                    <span>{safeRegisterPage >= totalRegisterPages && effectiveHasMoreProducts ? 'More' : 'Next'}</span>
                    <ChevronRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      <SectionResizer
        value={catalogWidthPct}
        min={44}
        max={76}
        defaultValue={62}
        unit="%"
        containerRef={workspaceRef}
        onChange={setCatalogWidthPct}
        onReset={resetCatalogWidthPct}
        label="Resize catalog and order summary panes"
        className="hidden md:block"
        lineClassName="bg-slate-300 dark:bg-slate-800"
      />

      {/* Order Summary & Checkout Rail (Right / resizable on desktop, full screen on mobile cart view) */}
      <div
        className={`md:flex-1 bg-white dark:bg-slate-900 flex flex-col justify-between border-t md:border-t-0 border-slate-300 dark:border-slate-800 h-full min-h-0 min-w-0 overflow-hidden relative ${
          mobileActiveView === 'cart' ? 'flex flex-1' : 'hidden md:flex'
        }`}
      >
        {/* Rail Header */}
        <div className="px-3.5 py-2.5 sm:px-4 border-b border-slate-300 dark:border-slate-800 flex justify-between items-center bg-white dark:bg-slate-900 shrink-0 gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <ShoppingCart className="w-4 h-4 text-[#1d4ed8] dark:text-blue-400 shrink-0" />
            <h2 className="font-display font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base truncate py-0.5">
              Order Summary
              <span className="text-slate-300 dark:text-slate-600 font-normal"> · </span>
              <SpringBounceBadge
                bounceKey={totalCartCount}
                peakScale={1.16}
                hopY={-1}
                className="inline-block text-[#1d4ed8] dark:text-blue-400 font-mono font-bold tabular-nums"
              >
                {totalCartCount} {totalCartCount === 1 ? t('reg_item', 'item') : t('reg_items', 'items')}
              </SpringBounceBadge>
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setMobileActiveView('catalog')}
            className="md:hidden min-h-[40px] px-3 py-1.5 text-xs font-bold text-[#1d4ed8] dark:text-blue-400 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            + Add Items
          </button>
        </div>

        {/* Mobile Cart Customer Quick Strip (Desktop keeps Walk-in Customer bar visible on left) */}
        <div className="md:hidden px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-300 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setIsCustomerSelectOpen(true)}
            className="w-full min-h-[40px] flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <User className="w-4 h-4 text-[#1d4ed8] dark:text-blue-400 shrink-0" />
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {selectedCustomer ? selectedCustomer.name : 'Walk-in Customer'}
              </span>
              {selectedCustomer && (
                <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums shrink-0">
                  · {selectedCustomer.loyaltyPoints || 0} pts
                </span>
              )}
            </div>
            <span className="text-xs font-bold text-[#1d4ed8] dark:text-blue-400 shrink-0">
              {selectedCustomer ? 'Change' : 'Assign'}
            </span>
          </button>
        </div>

        {/* Separated Clean Secondary Utility Bar (Quiet neutral controls, Void isolated far right) */}
        <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-300 dark:border-slate-800 flex items-center justify-between gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              id="register-hold-cart-btn"
              type="button"
              disabled={cart.length === 0}
              onClick={() => holdActiveCart()}
              className="min-h-[40px] px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-45 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 border border-amber-600 disabled:border-slate-300 dark:disabled:border-slate-700 text-xs font-bold text-white rounded-lg transition-colors duration-150 flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              title="Place current basket on hold to serve next customer"
            >
              <PauseCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{t('reg_hold_cart', 'Hold')}</span>
            </button>

            {heldOrders.length > 0 && (
              <div ref={heldOrdersRef} className="relative">
                <button
                  id="register-held-orders-btn"
                  type="button"
                  aria-expanded={isHeldOrdersOpen}
                  onClick={() => setIsHeldOrdersOpen((prev) => !prev)}
                  className={`min-h-[40px] px-2.5 py-1.5 border text-xs font-bold rounded-lg transition-colors duration-150 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    isHeldOrdersOpen
                      ? 'bg-[#1e40af] border-[#1e40af] text-white'
                      : 'bg-[#1d4ed8] hover:bg-[#1e40af] border-[#1d4ed8] text-white'
                  }`}
                  title="Resume or manage held baskets"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="tabular-nums">Held ({heldOrders.length})</span>
                </button>

                <DropdownSurface
                  isOpen={isHeldOrdersOpen}
                  className="absolute left-0 top-full mt-1.5 w-72 sm:w-80 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-slate-300 dark:border-slate-700 p-2 z-40 text-xs"
                >
                    <div className="px-2 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-slate-100">Held Orders</span>
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                        {heldOrders.length} parked
                      </span>
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 mt-1">
                      {heldOrders.map((order) => {
                        const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
                        const heldTime = new Date(order.heldAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        return (
                          <div key={order.id} className="py-2 px-1.5 flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                {order.customerName || 'Walk-in Basket'}
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                                {heldTime} · {itemCount} item{itemCount !== 1 ? 's' : ''} ·{' '}
                                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                  {currentLocation.currency} {order.total.toFixed(2)}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  resumeHeldOrder(order.id);
                                  setIsHeldOrdersOpen(false);
                                }}
                                className="min-h-[40px] px-3 py-1 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap"
                              >
                                Resume
                              </button>
                              <button
                                type="button"
                                onClick={() => discardHeldOrder(order.id)}
                                aria-label="Discard held order"
                                title="Discard held order"
                                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-[#b91c1c] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                </DropdownSurface>
              </div>
            )}

            {!isSellingMode && (
              <button
                type="button"
                onClick={() => openReturnsModal(null)}
                className="min-h-[40px] px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-slate-100 rounded-lg transition-colors duration-150 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                title="Process returns or refunds"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                <span>Returns</span>
              </button>
            )}

            {!isDemoSession && (isDarajaVerified || c2bReceipts.length > 0) && (
              <motion.div
                animate={availableC2BCount > 0 ? { scale: [1, 1.03, 1] } : { scale: 1 }}
                transition={availableC2BCount > 0 ? { repeat: Infinity, duration: 2.5, ease: 'easeInOut' } : undefined}
              >
                <button
                  id="register-c2b-inbox-btn"
                  type="button"
                  onClick={() => setIsC2BInboxOpen(true)}
                  className={`min-h-[40px] px-2.5 py-1.5 border text-xs font-bold rounded-lg transition-colors duration-150 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    availableC2BCount > 0
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                      : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                  }`}
                  title="Shared Branch Live M-Pesa C2B Inbox"
                >
                  {c2bStreamStatus === 'connected' ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  ) : (
                    <Inbox className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
                  )}
                  <span className="font-mono tabular-nums">
                    {availableC2BCount > 0 ? `M-Pesa (${availableC2BCount})` : 'M-Pesa Inbox'}
                  </span>
                </button>
              </motion.div>
            )}
          </div>

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={handleOpenCartVoid}
            className="min-h-[40px] px-2.5 py-1.5 bg-red-600 hover:bg-red-700 border border-red-600 disabled:opacity-45 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:border-slate-300 dark:disabled:border-slate-700 disabled:text-slate-500 text-xs font-bold text-white rounded-lg transition-colors duration-150 flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            title="Cancel sale and record audited cart void"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>{t('reg_clear_cart', 'Void')}</span>
          </button>
        </div>

        {/* Cart Item List - Bounded scrolling container */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 divide-y divide-slate-200 dark:divide-slate-800 overscroll-contain bg-white dark:bg-slate-900">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center text-slate-500 dark:text-slate-400">
              <ShoppingBag className="w-10 h-10 mb-2 stroke-1 text-slate-400 dark:text-slate-500" />
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{t('reg_empty_cart', 'Your order is empty')}</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 max-w-[220px]">
                {t('reg_empty_cart_sub', 'Scan a barcode, search, or tap any product to start checkout.')}
              </p>
              <button
                type="button"
                onClick={() => setMobileActiveView('catalog')}
                className="mt-3 md:hidden min-h-[44px] text-xs font-bold text-white bg-[#1d4ed8] hover:bg-[#1e40af] px-4 py-2 rounded-xl transition-colors"
              >
                Browse Catalog
              </button>
            </div>
          ) : (
            <FlipList className="divide-y divide-slate-200 dark:divide-slate-800">
              {cart.map((item) => (
                <FlipItem key={item.productId}>
                  <CartLineItem
                    item={item}
                    currency={currentLocation.currency}
                    isSelected={activeOrderLineItem?.productId === item.productId}
                    onSelect={(it) => setSelectedCartProductId(it.productId)}
                    onOpenQtyEditor={(it) => setQtyEditorProductId(it.productId)}
                    onUpdateQuantity={updateCartQuantity}
                    onOpenDiscountModal={(it) => {
                      setSelectedDiscountItem(it);
                      setIsDiscountModalOpen(true);
                    }}
                    onOpenLineItemVoid={handleOpenLineItemVoid}
                  />
                </FlipItem>
              ))}
            </FlipList>
          )}
        </div>

        {/* Contextual Line-Item Quick-Action Bar (Ergonomic mobile & touch line editing) */}
        {cart.length > 0 && activeOrderLineItem && (
          <div className="shrink-0 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 px-3 py-1.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (cart.length <= 1) return;
                Haptics.light();
                const currentIdx = cart.findIndex((i) => i.productId === activeOrderLineItem.productId);
                const nextIdx = (currentIdx + 1) % cart.length;
                setSelectedCartProductId(cart[nextIdx].productId);
              }}
              className={`min-w-0 flex-1 min-h-[40px] flex items-center gap-1.5 text-left ${
                cart.length > 1 ? 'cursor-pointer hover:text-[#1d4ed8] dark:hover:text-blue-400' : 'cursor-default'
              }`}
              title={cart.length > 1 ? 'Tap to cycle selected order line' : activeOrderLineItem.productName}
            >
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {activeOrderLineItem.productName}
              </span>
              {cart.length > 1 && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  · {cart.findIndex((i) => i.productId === activeOrderLineItem.productId) + 1}/{cart.length}
                </span>
              )}
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  Haptics.light();
                  setQtyEditorProductId(activeOrderLineItem.productId);
                }}
                className="min-h-[44px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#1d4ed8] dark:hover:border-blue-500 text-xs font-bold text-[#1d4ed8] dark:text-blue-400 inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap touch-manipulation"
                title="Edit exact quantity or bulk pack"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono tabular-nums">Qty {activeOrderLineItem.quantity}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  Haptics.light();
                  setSelectedDiscountItem(activeOrderLineItem);
                  setIsDiscountModalOpen(true);
                }}
                className="min-h-[44px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap touch-manipulation"
                title="Apply or edit line item discount"
              >
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span>Disc</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  Haptics.warning();
                  handleOpenLineItemVoid(activeOrderLineItem);
                }}
                className="min-h-[44px] px-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/35 hover:bg-red-100 dark:hover:bg-red-900/50 text-xs font-bold text-[#b91c1c] dark:text-red-400 inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap touch-manipulation"
                title="Void selected line item"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Void</span>
              </button>
            </div>
          </div>
        )}

        {/* Totals & 2-Tier Tender Keys - Permanently Sticky at Bottom */}
        <div className="shrink-0 sticky bottom-0 z-20 bg-white dark:bg-slate-900 border-t border-slate-300 dark:border-slate-800 p-3 sm:p-4 space-y-2.5">
          {/* Structured Order Summary Metrics */}
          <div className="space-y-1 text-xs">
            <div className="flex justify-between items-center text-slate-700 dark:text-slate-300">
              <span className="font-semibold">Total Quantity</span>
              <SpringBounceBadge
                bounceKey={totalCartCount}
                peakScale={1.24}
                hopY={-1.5}
                className="inline-block font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100"
              >
                {totalCartCount}
              </SpringBounceBadge>
            </div>

            <div className="flex justify-between items-center text-slate-700 dark:text-slate-300">
              <span className="font-semibold">
                {isTaxExclusive ? t('reg_subtotal', 'Subtotal (Net)') : 'Subtotal'}
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {currentLocation.currency} {summarySubtotalAmount.toFixed(2)}
              </span>
            </div>

            {isTaxExclusive && (
              <div className="flex justify-between items-center text-slate-700 dark:text-slate-300">
                <span className="font-semibold">
                  {currentBusiness?.taxSettings?.taxLabel || 'VAT'} (Exclusive)
                </span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {currentLocation.currency} {cartTax.toFixed(2)}
                </span>
              </div>
            )}

            <div className="flex justify-between items-center">
              <span className={`font-semibold inline-flex items-center gap-1 ${cartDiscount > 0 ? 'text-[#047857] dark:text-emerald-400' : 'text-slate-700 dark:text-slate-300'}`}>
                {cartDiscount > 0 && <Tag className="w-3.5 h-3.5" />}
                <span>{t('reg_discount', 'Discount')}</span>
              </span>
              <span className={`font-mono font-bold tabular-nums ${cartDiscount > 0 ? 'text-[#047857] dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'}`}>
                {cartDiscount > 0 ? '- ' : ''}{currentLocation.currency} {cartDiscount.toFixed(2)}
              </span>
            </div>
          </div>

          {cartDiscount > 0 &&
            (isCartOverDiscountCeiling || registerTargetPacing.discountBreached) &&
            branchDiscountCeilingPct > 0 && (
              <div className="px-2.5 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-[#b91c1c] dark:text-red-400 text-[11px] font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-mono tabular-nums">
                  {isCartOverDiscountCeiling
                    ? `Order discount ${cartEffectiveDiscountPct.toFixed(1)}% exceeds ${branchDiscountCeilingPct.toFixed(1)}% branch ceiling`
                    : `Branch MTD discount rate ${registerTargetPacing.discountLeakagePct.toFixed(1)}% exceeds ${branchDiscountCeilingPct.toFixed(1)}% ceiling`}
                </span>
              </div>
            )}

          {/* Progressive Tax & Cash Rounding Breakdown */}
          {cart.length > 0 && (
            <div>
              <button
                id="register-breakdown-toggle-btn"
                type="button"
                aria-expanded={isBreakdownOpen}
                onClick={() => setIsBreakdownOpen((prev) => !prev)}
                className="text-[11px] font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1 py-0.5 rounded transition cursor-pointer whitespace-nowrap"
              >
                <span>{isBreakdownOpen ? 'Hide tax & rounding' : 'Tax & rounding details'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    isBreakdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence initial={false}>
                {isBreakdownOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0, transition: SPRING_ENTER_TRANSITION }}
                    exit={{ opacity: 0, y: -4, transition: QUICK_EXIT_TRANSITION }}
                    className="mt-1.5 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 space-y-1 text-[11px] text-slate-700 dark:text-slate-300"
                  >
                    <div className="flex justify-between">
                      <span>Net (Ex-Tax)</span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {currentLocation.currency} {cartSubtotal.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>
                        {currentBusiness?.taxSettings?.taxLabel || 'VAT'} ·{' '}
                        {isTaxExclusive ? 'Exclusive' : 'Inclusive'}
                        {cartTaxBreakdown && cartTaxBreakdown.length > 1 ? ` · ${cartTaxBreakdown.length} Rates` : ''}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {currentLocation.currency} {cartTax.toFixed(2)}
                      </span>
                    </div>
                    {hasCents(cartTotal) && (
                      <div className="pt-1 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center tabular-nums">
                        <span>
                          Cash: <strong className="font-mono text-slate-900 dark:text-slate-100">{currentLocation.currency} {roundCashHalfUp(cartTotal).toFixed(2)}</strong>
                        </span>
                        <span>
                          Electronic: <strong className="font-mono text-slate-900 dark:text-slate-100">{currentLocation.currency} {cartTotal.toFixed(2)}</strong>
                        </span>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Glare-Resistant High-Contrast Amount Due Hero Banner */}
          <div className="bg-slate-950 dark:bg-slate-800 border border-slate-950 dark:border-slate-700 text-white rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="font-display text-xs sm:text-sm font-bold uppercase tracking-wide text-slate-200">
              Amount Due
            </span>
            <SpringBounceBadge
              bounceKey={cartTotal.toFixed(2)}
              peakScale={1.075}
              hopY={-1.5}
              className="inline-block font-mono font-bold tabular-nums text-xl sm:text-2xl text-white tracking-tight"
            >
              {currentLocation.currency} {cartTotal.toFixed(2)}
            </SpringBounceBadge>
          </div>

          {/* 2-Tier Checkout Tender Bar (Zero inner scroll, 60-30-10 restraint) */}
          <div className="space-y-2" role="group" aria-label="Payment methods">
            {/* Tier 1: Top 4 Daily Tenders always visible at >= 44px touch targets */}
            <div className="grid grid-cols-2 gap-2">
              {/* 1. Exact Cash (1-Tap Instant Settlement) */}
              <button
                id="register-exact-cash-btn"
                type="button"
                disabled={cart.length === 0}
                onClick={() => void settleExactCash()}
                className="bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 active:scale-[0.98] border-2 border-[#059E39] dark:border-emerald-500 disabled:opacity-45 disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:border-slate-300 dark:disabled:border-slate-700 disabled:text-slate-500 text-[#059E39] dark:text-emerald-400 font-bold min-h-[44px] px-2.5 py-2 rounded-xl transition-all duration-150 text-xs flex items-center justify-between gap-1.5 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#059E39]"
                title="Instant single-tap exact cash checkout (Shortcut: F1)"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Banknote className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t('pay_exact_amount', 'Exact Cash')}</span>
                </span>
                <span className="text-[10px] font-mono opacity-85 shrink-0 hidden sm:inline">
                  1-Tap
                </span>
              </button>

              {/* 2. M-Pesa (Primary Mobile Money CTA) */}
              <button
                id="register-mpesa-btn"
                type="button"
                disabled={cart.length === 0}
                onClick={() => onProceedToPayment('mpesa')}
                className="bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold min-h-[44px] px-2.5 py-2 rounded-xl transition-all duration-150 text-xs flex items-center justify-between gap-1.5 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                title="Collect payment via M-Pesa Till QR or STK Push (F2)"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Smartphone className="w-4 h-4 shrink-0" />
                  <span className="truncate">M-Pesa</span>
                </span>
                <span className="text-[10px] font-mono opacity-90 shrink-0 hidden sm:inline">
                  QR/STK
                </span>
              </button>

              {/* 3. Cash (Drawer Tender & Change Calculator) */}
              <button
                id="register-settle-btn"
                type="button"
                disabled={cart.length === 0}
                onClick={() => onProceedToPayment('cash')}
                className="bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white active:scale-[0.98] disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white dark:text-slate-900 font-bold min-h-[44px] px-2.5 py-2 rounded-xl transition-all duration-150 text-xs flex items-center justify-between gap-1.5 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                title="Cash tender with note buttons & change calculator (F1 / Enter)"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Banknote className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t('pay_cash', 'Cash')}</span>
                </span>
                <span className="text-[10px] font-mono opacity-85 shrink-0 hidden sm:inline">
                  Change
                </span>
              </button>

              {/* 4. Card (External Bank PDQ Terminal) */}
              <button
                id="register-card-btn"
                type="button"
                disabled={cart.length === 0}
                onClick={() => onProceedToPayment('card')}
                className="bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-[0.98] border border-slate-300 dark:border-slate-700 disabled:opacity-45 disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-500 text-slate-900 dark:text-slate-100 font-bold min-h-[44px] px-2.5 py-2 rounded-xl transition-all duration-150 text-xs flex items-center justify-between gap-1.5 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]"
                title="Card checkout via External Bank PDQ Terminal (F3)"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <CreditCard className="w-4 h-4 text-[#1d4ed8] dark:text-blue-400 shrink-0" />
                  <span className="truncate">Card</span>
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 shrink-0 hidden sm:inline">
                  PDQ
                </span>
              </button>
            </div>

            {/* Tier 2: Secondary Tender Strip (Always accessible, zero scrolling) */}
            <div className="grid grid-cols-3 gap-1.5">
              {/* 5. Split Payment */}
              <button
                id="register-split-btn"
                type="button"
                disabled={cart.length === 0}
                onClick={() => onProceedToPayment('split')}
                className="bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] border border-slate-300 dark:border-slate-700 disabled:opacity-45 disabled:text-slate-500 text-slate-800 dark:text-slate-200 font-semibold min-h-[40px] px-2 py-1.5 rounded-lg transition-all duration-150 text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                title="Split payment across Cash, M-Pesa, Card or Credit (F5)"
              >
                <GitFork className="w-3.5 h-3.5 rotate-90 text-slate-600 dark:text-slate-400 shrink-0" />
                <span className="truncate">Split</span>
              </button>

              {/* 6. Store Credit / Daftari Tab */}
              <button
                id="register-credit-btn"
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  if (!requireCapability('loyaltyAndStoreCredit')) return;
                  onProceedToPayment('store_credit');
                }}
                className="bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] border border-slate-300 dark:border-slate-700 disabled:opacity-45 disabled:text-slate-500 text-slate-800 dark:text-slate-200 font-semibold min-h-[40px] px-2 py-1.5 rounded-lg transition-all duration-150 text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                title="Charge to customer Store Credit / Daftari tab (F4)"
              >
                <Wallet className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 shrink-0" />
                <span className="truncate">Credit</span>
                {!canUseStoreCredit && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
              </button>

              {/* 7. Loyalty Points Redemption */}
              <button
                id="register-loyalty-btn"
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  if (!requireCapability('loyaltyAndStoreCredit')) return;
                  if (!canRedeemLoyalty) {
                    showToast('Permission Denied: Your role cannot redeem loyalty points.', 'error');
                    return;
                  }
                  onProceedToPayment('loyalty_points');
                }}
                className="bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] border border-slate-300 dark:border-slate-700 disabled:opacity-45 disabled:text-slate-500 text-slate-800 dark:text-slate-200 font-semibold min-h-[40px] px-2 py-1.5 rounded-lg transition-all duration-150 text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                title={
                  !loyaltySettings.enabled
                    ? 'Loyalty points program is disabled in Store Settings'
                    : 'Redeem customer loyalty points toward this sale (F6)'
                }
              >
                <Award className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 shrink-0" />
                <span className="truncate">
                  {selectedCustomer && canUseStoreCredit && canRedeemLoyalty
                    ? `Pts (${selectedCustomer.loyaltyPoints || 0})`
                    : 'Loyalty'}
                </span>
                {(!canUseStoreCredit || !canRedeemLoyalty) && (
                  <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Exact Quantity & Bulk Multiplier Popover */}
      <QuantityEditorPopover
        item={qtyEditorItem}
        currency={currentLocation.currency}
        maxStock={qtyEditorMaxStock}
        onClose={() => setQtyEditorProductId(null)}
        onApplyQuantity={updateCartQuantity}
        onRequestVoid={handleOpenLineItemVoid}
      />

      {/* Line Item Discount Modal */}
      <ItemDiscountModal
        isOpen={isDiscountModalOpen}
        onClose={() => {
          setIsDiscountModalOpen(false);
          setSelectedDiscountItem(null);
        }}
        item={selectedDiscountItem}
      />

      {/* Audited Void Management Modal (Edge Case 1) */}
      <VoidModal
        isOpen={voidModalState.isOpen}
        voidType={voidModalState.voidType}
        item={voidModalState.item}
        itemsToVoid={voidModalState.itemsToVoid}
        onClose={() =>
          setVoidModalState((prev) => ({ ...prev, isOpen: false, item: null, itemsToVoid: [] }))
        }
        onConfirmVoid={() => {
          if (voidModalState.voidType === 'line_item' && voidModalState.item) {
            removeFromCart(voidModalState.item.productId);
          } else if (voidModalState.voidType === 'cart_void') {
            clearCart();
          }
        }}
      />

      {/* Customer Quick Selector Modal */}
      <CustomerSelectModal
        isOpen={isCustomerSelectOpen}
        onClose={() => setIsCustomerSelectOpen(false)}
        onSelectCustomer={(c) => setSelectedCustomer(c)}
      />

      {/* Shared Branch Live M-Pesa C2B Inbox Drawer */}
      <SharedC2BInboxDrawer
        isOpen={isC2BInboxOpen}
        onClose={() => setIsC2BInboxOpen(false)}
        receipts={c2bReceipts}
        streamStatus={c2bStreamStatus}
        currency={currentLocation.currency}
        cartTotal={cartTotal}
        cartItemCount={cart.length}
        hasZeroStock={hasZeroStockInCart}
        isDarajaVerified={isDarajaVerified}
        isC2BRegistered={isC2BRegistered}
        canConfigureSettings={canConfigureC2B}
        onRefresh={refreshC2BInbox}
        onSettleExact={handleAnimatedC2BSettle}
        onApplyToCheckout={handleApplyC2BToCheckout}
        onOpenSettings={() => openBusinessSettings('settlement')}
      />

      {/* Mobile Sticky Quick Checkout Strip (Flush above bottom nav, or flush to bottom in Selling Mode) */}
      <AnimatePresence>
        {cart.length > 0 && mobileActiveView === 'catalog' && (
          <motion.aside
            id="mobile-sticky-cart-pill"
            aria-label="Active order quick checkout bar"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, y: 16, transition: QUICK_EXIT_TRANSITION }}
            className={`md:hidden fixed inset-x-0 z-30 bg-white dark:bg-slate-900 border-t border-slate-300 dark:border-slate-800 px-3 py-1.5 flex items-center justify-between gap-2 ${
              isSellingMode
                ? 'bottom-0 pb-[max(0.375rem,env(safe-area-inset-bottom,0px))]'
                : 'bottom-[calc(54px+env(safe-area-inset-bottom,0px))]'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                Haptics.light();
                setMobileActiveView('cart');
              }}
              className="flex items-center gap-2 min-w-0 flex-1 min-h-[44px] text-left cursor-pointer active:opacity-80"
              title="Inspect Active Order"
            >
              <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-[#1d4ed8] dark:text-blue-400 flex items-center justify-center shrink-0">
                <ShoppingCart className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1 py-0.5 tabular-nums whitespace-nowrap">
                  <SpringBounceBadge
                    bounceKey={totalCartCount}
                    peakScale={1.26}
                    hopY={-1.5}
                    className="inline-block"
                  >
                    {totalCartCount}×
                  </SpringBounceBadge>
                  <SpringBounceBadge
                    bounceKey={cartTotal.toFixed(0)}
                    peakScale={1.1}
                    hopY={-1}
                    className="inline-block text-[#1d4ed8] dark:text-blue-400 font-mono"
                  >
                    {currentLocation.currency} {cartTotal.toFixed(0)}
                  </SpringBounceBadge>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate flex items-center gap-0.5">
                  <span>Order</span>
                  <ChevronRight className="w-3 h-3 text-slate-500 dark:text-slate-400 inline" />
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  Haptics.light();
                  void settleExactCash();
                }}
                className="bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border-2 border-[#059E39] dark:border-emerald-500 text-[#059E39] dark:text-emerald-400 font-bold text-xs min-h-[44px] px-3 rounded-xl flex items-center gap-1 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                title="1-Tap Exact Cash Checkout"
              >
                <Banknote className="w-3.5 h-3.5 shrink-0" />
                <span>Exact</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  Haptics.light();
                  onProceedToPayment('mpesa');
                }}
                className="bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-xs min-h-[44px] px-3.5 rounded-xl flex items-center gap-1 transition-colors duration-150 cursor-pointer shrink-0 whitespace-nowrap"
                title="Pay via M-Pesa QR or STK Push"
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>M-Pesa</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <C2BSettlementOverlay
        isOpen={c2bSettlementState.isOpen}
        phase={c2bSettlementState.phase}
        stageText={c2bSettlementState.stageText}
        progress={c2bSettlementState.progress}
        amount={c2bSettlementState.receipt?.transAmount ?? 0}
        currency={currentLocation.currency}
        transId={c2bSettlementState.receipt?.transId ?? ''}
        payerLabel={
          c2bSettlementState.receipt?.payerDisplayName ||
          c2bSettlementState.receipt?.payerPhoneMasked ||
          undefined
        }
        errorMessage={c2bSettlementState.errorMessage}
        confirmedTransaction={c2bSettlementState.confirmedTx}
        onOpenFullReceipt={() => {
          const tx = c2bSettlementState.confirmedTx;
          setC2bSettlementState((prev) => ({ ...prev, isOpen: false, confirmedTx: null }));
          if (tx) setActiveReceipt(tx);
        }}
        onPrintReceipt={() => {
          const tx = c2bSettlementState.confirmedTx;
          setC2bSettlementState((prev) => ({ ...prev, isOpen: false, confirmedTx: null }));
          if (tx) openReceiptAndPrint(tx);
        }}
        onDone={() => {
          setC2bSettlementState((prev) => ({ ...prev, isOpen: false, confirmedTx: null }));
        }}
      />
    </div>
  );
};
