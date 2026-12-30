import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  ReactNode,
} from 'react';
import {
  Business,
  CartItem,
  Cashier,
  Customer,
  DarajaC2BReceipt,
  HeldOrder,
  InventoryBatch,
  Location,
  PaymentMethod,
  Product,
  ShiftSession,
  SplitPaymentTender,
  SupervisorOverrideAuditEntry,
  Transaction,
} from '../types';
import {
  resolveDynamicTaxRate,
  calculateCartTaxBreakdown,
  TaxBreakdownEntry,
} from '../utils/taxResolver';
import { getItemDiscountedUnitPrice } from '../utils/discountUtils';
import { getEarliestBatchAlertForProduct, getTodayDateKey } from '../utils/batchExpiryEngine';
import { soundFx } from '../utils/audio';
import { Haptics } from '../utils/haptics';
import { ToastItem } from '../components/common/ToastContainer';

export interface CheckoutBridgeHandle {
  getCart: () => CartItem[];
  getCartSubtotal: () => number;
  getCartTax: () => number;
  getCartTotal: () => number;
  getCartDiscount: () => number;
  getCartTaxBreakdown: () => TaxBreakdownEntry[];
  getSelectedCustomer: () => Customer | null;
  addToCart: (product: Product, quantity?: number) => void;
  resetCartWith: (nextCart?: CartItem[]) => void;
  setSelectedCustomer: (customer: Customer | null) => void;
  resetHeldOrders: () => void;
}

export type ProcessPaymentDetails = {
  mpesaPhone?: string;
  mpesaCode?: string;
  cashTendered?: number;
  cashChange?: number;
  cardLast4?: string;
  cardNetwork?: string;
  cardAuthCode?: string;
  roundingDifference?: number;
  storeCreditUsed?: number;
  loyaltyPointsRedeemed?: number;
  notes?: string;
  mpesaMode?: string;
  mpesaType?: string;
  mpesaTarget?: string;
  paymentProvider?: 'paystack' | 'daraja' | 'intasend';
  paymentReference?: string;
  splitBreakdown?: SplitPaymentTender[];
  c2bTransId?: string;
  deferReceiptModal?: boolean;
  buyerKraPin?: string;
  buyerLegalName?: string;
  saveBuyerKraPinToCustomer?: boolean;
};

export type SettleCartWithC2BOptions = {
  deferReceiptModal?: boolean;
  onStageChange?: (stage: 'claiming' | 'committing') => void;
  onCommitted?: (tx: Transaction) => void;
};

export interface CheckoutContextType {
  cart: CartItem[];
  canUndoCart: boolean;
  canRedoCart: boolean;
  undoCartAction: () => void;
  redoCartAction: () => void;
  addToCart: (product: Product, quantity?: number) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  applyItemDiscount: (
    productId: string,
    type: 'percentage' | 'flat',
    value: number,
    options?: {
      reason?: string;
      authorizedBy?: string;
      authorizingSupervisorId?: string;
      authorizingSupervisorName?: string;
      authorizingSupervisorRole?: string;
      isSupervisorOverride?: boolean;
    }
  ) => void;
  removeItemDiscount: (productId: string) => void;
  cartSubtotal: number;
  cartTax: number;
  cartTaxBreakdown: TaxBreakdownEntry[];
  cartDiscount: number;
  cartTotal: number;
  heldOrders: HeldOrder[];
  holdActiveCart: (note?: string) => boolean;
  resumeHeldOrder: (heldId: string) => void;
  discardHeldOrder: (heldId: string) => void;
  selectedCustomer: Customer | null;
  setSelectedCustomer: (customer: Customer | null) => void;
  processPayment: (paymentMethod: PaymentMethod, details: ProcessPaymentDetails) => Promise<Transaction>;
  settleExactCash: () => Promise<boolean>;
  settleCartWithC2BReceipt: (
    receipt: DarajaC2BReceipt,
    options?: SettleCartWithC2BOptions
  ) => Promise<boolean>;
}

const CheckoutContext = createContext<CheckoutContextType | undefined>(undefined);

interface CheckoutProviderProps {
  children: ReactNode;
  checkoutBridgeRef: React.MutableRefObject<CheckoutBridgeHandle | null>;
  activeBusinessId: string;
  currentBusiness: Business;
  currentLocation: Location;
  currentCashier: Cashier;
  allProducts: Product[];
  inventoryBatches?: InventoryBatch[];
  customers: Customer[];
  activeShift: ShiftSession | null;
  setIsShiftModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showToast: (message: string, type?: ToastItem['type']) => void;
  logSupervisorOverride: (
    params: Omit<SupervisorOverrideAuditEntry, 'id' | 'timestamp' | 'businessId'>
  ) => void;
  getTenantHeldOrdersKey: (businessId: string, locationId: string) => string;
  processPayment: (paymentMethod: PaymentMethod, details: ProcessPaymentDetails) => Promise<Transaction>;
  settleExactCash: () => Promise<boolean>;
  settleCartWithC2BReceipt: (
    receipt: DarajaC2BReceipt,
    options?: SettleCartWithC2BOptions
  ) => Promise<boolean>;
}

export const CheckoutProvider: React.FC<CheckoutProviderProps> = ({
  children,
  checkoutBridgeRef,
  activeBusinessId,
  currentBusiness,
  currentLocation,
  currentCashier,
  allProducts,
  inventoryBatches = [],
  customers,
  activeShift,
  setIsShiftModalOpen,
  showToast,
  logSupervisorOverride,
  getTenantHeldOrdersKey,
  processPayment,
  settleExactCash,
  settleCartWithC2BReceipt,
}) => {
  // Selected customer assigned to current cart / sale
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  useEffect(() => {
    setSelectedCustomer(null);
  }, [activeBusinessId]);

  // Cart State (with atomic Undo / Redo history stack)
  const [cartHistory, setCartHistory] = useState<{
    present: CartItem[];
    past: CartItem[][];
    future: CartItem[][];
  }>({ present: [], past: [], future: [] });
  const cart = cartHistory.present;
  const canUndoCart = cartHistory.past.length > 0;
  const canRedoCart = cartHistory.future.length > 0;

  const commitCart = useCallback((updater: (prev: CartItem[]) => CartItem[]) => {
    setCartHistory((prev) => {
      const next = updater(prev.present);
      if (next === prev.present) return prev;
      return {
        present: next,
        past: [...prev.past.slice(-29), prev.present],
        future: [],
      };
    });
  }, []);

  const resetCartWith = useCallback((nextCart: CartItem[] = []) => {
    setCartHistory({ present: nextCart, past: [], future: [] });
  }, []);

  // Clear cart when tenant switches
  useEffect(() => {
    resetCartWith([]);
  }, [activeBusinessId, resetCartWith]);

  const isTaxExclusive = currentBusiness?.taxSettings?.pricingType === 'exclusive';

  const cartSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const discountedPrice = getItemDiscountedUnitPrice(item);
      const prod = allProducts.find((p) => p.id === item.productId);
      const effectiveTaxRate = resolveDynamicTaxRate(
        { category: prod?.category || (item as any).category, taxRate: item.taxRate, id: item.productId },
        currentLocation.id,
        currentBusiness?.taxSettings
      ).rate;
      if (isTaxExclusive) {
        return sum + discountedPrice * item.quantity;
      }
      const netItemPrice = discountedPrice / (1 + effectiveTaxRate);
      return sum + netItemPrice * item.quantity;
    }, 0);
  }, [cart, currentLocation.id, currentBusiness?.taxSettings, allProducts, isTaxExclusive]);

  const cartTax = useMemo(() => {
    return cart.reduce((sum, item) => {
      const discountedPrice = getItemDiscountedUnitPrice(item);
      const prod = allProducts.find((p) => p.id === item.productId);
      const effectiveTaxRate = resolveDynamicTaxRate(
        { category: prod?.category || (item as any).category, taxRate: item.taxRate, id: item.productId },
        currentLocation.id,
        currentBusiness?.taxSettings
      ).rate;
      if (isTaxExclusive) {
        const itemTax = discountedPrice * effectiveTaxRate;
        return sum + itemTax * item.quantity;
      }
      const netItemPrice = discountedPrice / (1 + effectiveTaxRate);
      const itemTax = discountedPrice - netItemPrice;
      return sum + itemTax * item.quantity;
    }, 0);
  }, [cart, currentLocation.id, currentBusiness?.taxSettings, allProducts, isTaxExclusive]);

  const cartTotal = useMemo(() => {
    if (isTaxExclusive) {
      return cartSubtotal + cartTax;
    }
    return cart.reduce((sum, item) => {
      const discountedPrice = getItemDiscountedUnitPrice(item);
      return sum + discountedPrice * item.quantity;
    }, 0);
  }, [cart, isTaxExclusive, cartSubtotal, cartTax]);

  const cartDiscount = useMemo(() => {
    return cart.reduce((sum, item) => {
      const discountedPrice = getItemDiscountedUnitPrice(item);
      return sum + (item.unitPrice - discountedPrice) * item.quantity;
    }, 0);
  }, [cart]);

  const cartTaxBreakdown = useMemo(() => {
    return calculateCartTaxBreakdown(
      cart,
      currentLocation.id,
      currentBusiness?.taxSettings,
      allProducts
    );
  }, [cart, currentLocation.id, currentBusiness?.taxSettings, allProducts]);

  // Device-local Held Orders scoped to active business + branch
  const heldOrdersStorageKey = useMemo(
    () => getTenantHeldOrdersKey(activeBusinessId, currentLocation.id),
    [activeBusinessId, currentLocation.id, getTenantHeldOrdersKey]
  );

  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>(() => {
    try {
      const raw = localStorage.getItem(
        getTenantHeldOrdersKey(activeBusinessId, currentLocation.id)
      );
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(heldOrdersStorageKey);
      if (!raw) {
        setHeldOrders([]);
        return;
      }
      const parsed = JSON.parse(raw);
      setHeldOrders(Array.isArray(parsed) ? parsed : []);
    } catch {
      setHeldOrders([]);
    }
  }, [heldOrdersStorageKey]);

  const persistHeldOrders = useCallback(
    (nextOrders: HeldOrder[]) => {
      setHeldOrders(nextOrders);
      try {
        localStorage.setItem(heldOrdersStorageKey, JSON.stringify(nextOrders));
      } catch {}
    },
    [heldOrdersStorageKey]
  );

  const resetHeldOrders = useCallback(() => {
    setHeldOrders([]);
  }, []);

  const holdActiveCart = useCallback(
    (note?: string): boolean => {
      if (cart.length === 0) return false;
      const newHeld: HeldOrder = {
        id: `hold-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        heldAt: new Date().toISOString(),
        cashierName: currentCashier.name,
        customerId: selectedCustomer?.id || null,
        customerName: selectedCustomer?.name || null,
        customerPhone: selectedCustomer?.phone || null,
        note: note?.trim() || undefined,
        items: [...cart],
        total: Number(cartTotal.toFixed(2)),
      };
      persistHeldOrders([newHeld, ...heldOrders].slice(0, 20));
      resetCartWith([]);
      setSelectedCustomer(null);
      soundFx.playBeep(520, 0.08);
      showToast(
        selectedCustomer
          ? `Order for ${selectedCustomer.name} placed on hold`
          : 'Current basket placed on hold',
        'info'
      );
      return true;
    },
    [cart, cartTotal, currentCashier.name, heldOrders, persistHeldOrders, resetCartWith, selectedCustomer, showToast]
  );

  const resumeHeldOrder = useCallback(
    (heldId: string) => {
      const target = heldOrders.find((h) => h.id === heldId);
      if (!target) return;

      let nextHeld = heldOrders.filter((h) => h.id !== heldId);
      // If an active basket already has items, park it automatically so nothing is lost
      if (cart.length > 0) {
        const parkedCurrent: HeldOrder = {
          id: `hold-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          heldAt: new Date().toISOString(),
          cashierName: currentCashier.name,
          customerId: selectedCustomer?.id || null,
          customerName: selectedCustomer?.name || null,
          customerPhone: selectedCustomer?.phone || null,
          items: [...cart],
          total: Number(cartTotal.toFixed(2)),
        };
        nextHeld = [parkedCurrent, ...nextHeld].slice(0, 20);
      }

      persistHeldOrders(nextHeld);
      resetCartWith(target.items);

      if (target.customerId) {
        const matchedCustomer = customers.find((c) => c.id === target.customerId) || null;
        setSelectedCustomer(matchedCustomer);
      } else {
        setSelectedCustomer(null);
      }

      soundFx.playSuccess();
      showToast(
        cart.length > 0
          ? 'Current cart parked & held order resumed'
          : target.customerName
          ? `Resumed held order for ${target.customerName}`
          : 'Held order resumed to cart',
        'success'
      );
    },
    [
      cart,
      cartTotal,
      currentCashier.name,
      customers,
      heldOrders,
      persistHeldOrders,
      resetCartWith,
      selectedCustomer,
      showToast,
    ]
  );

  const discardHeldOrder = useCallback(
    (heldId: string) => {
      const nextHeld = heldOrders.filter((h) => h.id !== heldId);
      persistHeldOrders(nextHeld);
      showToast('Held order removed', 'info');
    },
    [heldOrders, persistHeldOrders, showToast]
  );

  const removeFromCart = useCallback(
    (productId: string) => {
      Haptics.warning();
      commitCart((prev) => prev.filter((item) => item.productId !== productId));
    },
    [commitCart]
  );

  const addToCart = useCallback(
    (product: Product, quantity = 1) => {
      // Strict Guardrail: Sales interface & cart actions require an open shift session
      if (!activeShift || activeShift.status !== 'open') {
        soundFx.playError();
        showToast(
          'Sales Blocked: An active shift session is required before initiating a sale or adding items to the cart. Please open a shift first.',
          'error'
        );
        setIsShiftModalOpen(true);
        return;
      }

      const currLocStock = product.stockByLocation[currentLocation.id] ?? 0;

      // Strict Rule: A product with Zero (0) stock size cannot be sold
      if (currLocStock <= 0) {
        soundFx.playError();
        showToast(
          `Cannot sell "${product.name}": Out of stock (0 units available at ${currentLocation.name}).`,
          'error'
        );
        return;
      }

      const existing = cart.find((item) => item.productId === product.id);
      const existingQty = existing ? existing.quantity : 0;

      // Prevent adding more than available physical inventory
      if (existingQty + quantity > currLocStock) {
        soundFx.playError();
        showToast(
          `Cannot add more units of "${product.name}". Available stock is ${currLocStock} (currently ${existingQty} in cart).`,
          'warning'
        );
        return;
      }

      soundFx.playBeep(650, 0.08);
      Haptics.light();

      // Non-blocking cashier warning if earliest active FEFO batch is expired or urgent
      if (product.trackExpiry || inventoryBatches.length > 0) {
        const todayKey = getTodayDateKey(
          currentBusiness?.lowStockDigestSettings?.timezone || 'Africa/Nairobi'
        );
        const warnDays = currentBusiness?.lowStockDigestSettings?.expiryWarningDays ?? 30;
        const urgentDays = currentBusiness?.lowStockDigestSettings?.expiryUrgentDays ?? 7;
        const earliestAlert = getEarliestBatchAlertForProduct({
          batches: inventoryBatches,
          productId: product.id,
          locationId: currentLocation.id,
          todayKey,
          warningDays: warnDays,
          urgentDays,
        });
        if (earliestAlert?.severity === 'expired') {
          showToast(
            `Expired Batch Warning: "${product.name}" Batch ${earliestAlert.batch.batchNumber} expired on ${earliestAlert.batch.expiryDate}. Check shelf before handing to customer.`,
            'warning'
          );
        }
      }

      const resolvedTax = resolveDynamicTaxRate(
        product,
        currentLocation.id,
        currentBusiness?.taxSettings
      );

      commitCart((prev) => {
        const itemIndex = prev.findIndex((item) => item.productId === product.id);
        if (itemIndex > -1) {
          return prev.map((item, idx) =>
            idx === itemIndex
              ? { ...item, quantity: item.quantity + quantity, taxRate: resolvedTax.rate }
              : item
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            barcode: product.barcode,
            unitPrice: product.sellingPrice,
            quantity,
            discountPercent: 0,
            taxRate: resolvedTax.rate,
          },
        ];
      });
    },
    [
      activeShift,
      cart,
      commitCart,
      currentBusiness?.lowStockDigestSettings,
      currentBusiness?.taxSettings,
      currentLocation.id,
      currentLocation.name,
      inventoryBatches,
      setIsShiftModalOpen,
      showToast,
    ]
  );

  const updateCartQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (quantity <= 0) {
        removeFromCart(productId);
        return;
      }

      const product = allProducts.find((p) => p.id === productId);
      const currLocStock = product ? (product.stockByLocation[currentLocation.id] ?? 0) : 0;

      // Strict zero stock enforcement
      if (currLocStock <= 0) {
        removeFromCart(productId);
        soundFx.playError();
        showToast(
          `"${product?.name || 'Item'}" has 0 stock at this location and was removed from the cart.`,
          'error'
        );
        return;
      }

      // Do not permit cart quantity to exceed location stock
      if (quantity > currLocStock) {
        soundFx.playError();
        showToast(
          `Cannot sell ${quantity} units: Only ${currLocStock} available for "${product?.name || 'Item'}".`,
          'warning'
        );
        commitCart((prev) =>
          prev.map((item) =>
            item.productId === productId ? { ...item, quantity: currLocStock } : item
          )
        );
        return;
      }

      Haptics.light();
      commitCart((prev) =>
        prev.map((item) => (item.productId === productId ? { ...item, quantity } : item))
      );
    },
    [allProducts, commitCart, currentLocation.id, removeFromCart, showToast]
  );

  const clearCart = useCallback(() => {
    commitCart(() => []);
  }, [commitCart]);

  const clampCartSnapshotToStock = useCallback(
    (snapshot: CartItem[]): CartItem[] => {
      return snapshot
        .map((item) => {
          const prod = allProducts.find((p) => p.id === item.productId);
          if (!prod) return item;
          const stock = prod.stockByLocation[currentLocation.id] ?? 0;
          if (stock <= 0) return null;
          return item.quantity > stock ? { ...item, quantity: stock } : item;
        })
        .filter((item): item is CartItem => item !== null);
    },
    [allProducts, currentLocation.id]
  );

  const undoCartAction = useCallback(() => {
    setCartHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previousCart = prev.past[prev.past.length - 1];
      const nextPast = prev.past.slice(0, -1);
      return {
        present: clampCartSnapshotToStock(previousCart),
        past: nextPast,
        future: [prev.present, ...prev.future].slice(0, 30),
      };
    });
    Haptics.light();
  }, [clampCartSnapshotToStock]);

  const redoCartAction = useCallback(() => {
    setCartHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const nextCart = prev.future[0];
      const nextFuture = prev.future.slice(1);
      return {
        present: clampCartSnapshotToStock(nextCart),
        past: [...prev.past.slice(-29), prev.present],
        future: nextFuture,
      };
    });
    Haptics.light();
  }, [clampCartSnapshotToStock]);

  const applyItemDiscount = useCallback(
    (
      productId: string,
      type: 'percentage' | 'flat',
      value: number,
      options?: {
        reason?: string;
        authorizedBy?: string;
        authorizingSupervisorId?: string;
        authorizingSupervisorName?: string;
        authorizingSupervisorRole?: string;
        isSupervisorOverride?: boolean;
      }
    ) => {
      const itemTarget = cart.find((i) => i.productId === productId);
      commitCart((prev) =>
        prev.map((item) => {
          if (item.productId !== productId) return item;
          if (value <= 0) {
            return {
              ...item,
              discountPercent: 0,
              discountAmount: 0,
              discountType: undefined,
              discountReason: undefined,
              discountAuthorizedBy: undefined,
              authorizingSupervisorId: undefined,
              authorizingSupervisorName: undefined,
              authorizingSupervisorRole: undefined,
              performingOperatorId: undefined,
              performingOperatorName: undefined,
            };
          }
          if (type === 'flat') {
            const boundedAmount = Math.min(item.unitPrice, Math.max(0, value));
            return {
              ...item,
              discountType: 'flat',
              discountAmount: boundedAmount,
              discountPercent: 0,
              discountReason: options?.reason,
              discountAuthorizedBy: options?.authorizingSupervisorName || options?.authorizedBy,
              authorizingSupervisorId: options?.authorizingSupervisorId,
              authorizingSupervisorName: options?.authorizingSupervisorName,
              authorizingSupervisorRole: options?.authorizingSupervisorRole,
              performingOperatorId: currentCashier.id,
              performingOperatorName: currentCashier.name,
            };
          } else {
            const boundedPercent = Math.min(100, Math.max(0, value));
            return {
              ...item,
              discountType: 'percentage',
              discountPercent: boundedPercent,
              discountAmount: 0,
              discountReason: options?.reason,
              discountAuthorizedBy: options?.authorizingSupervisorName || options?.authorizedBy,
              authorizingSupervisorId: options?.authorizingSupervisorId,
              authorizingSupervisorName: options?.authorizingSupervisorName,
              authorizingSupervisorRole: options?.authorizingSupervisorRole,
              performingOperatorId: currentCashier.id,
              performingOperatorName: currentCashier.name,
            };
          }
        })
      );

      // Edge Case 1: If supervisor override was performed, log to dedicated supervisor audit ledger
      if (itemTarget && value > 0 && (options?.isSupervisorOverride || options?.authorizingSupervisorId)) {
        logSupervisorOverride({
          locationId: currentLocation.id,
          locationName: currentLocation.name,
          shiftId: activeShift?.id,
          overrideType: 'discount',
          performingOperatorId: currentCashier.id,
          performingOperatorName: currentCashier.name,
          performingOperatorRole: currentCashier.role,
          authorizingSupervisorId: options.authorizingSupervisorId || 'Supervisor',
          authorizingSupervisorName: options.authorizingSupervisorName || options.authorizedBy || 'Authorized Supervisor',
          authorizingSupervisorRole: options.authorizingSupervisorRole || 'Supervisor',
          reason: options.reason || 'Manager discount override',
          details: {
            productId,
            productName: itemTarget.productName,
            discountPercent: type === 'percentage' ? value : undefined,
            amount: type === 'flat' ? value : undefined,
            discountType: type,
          },
        });
      }
    },
    [
      activeShift?.id,
      cart,
      commitCart,
      currentCashier.id,
      currentCashier.name,
      currentCashier.role,
      currentLocation.id,
      currentLocation.name,
      logSupervisorOverride,
    ]
  );

  const removeItemDiscount = useCallback(
    (productId: string) => {
      applyItemDiscount(productId, 'percentage', 0);
    },
    [applyItemDiscount]
  );

  // Register synchronous bridge so PosProvider actions (barcode scan, settlement, customer CRUD, session reset)
  // read/mutate latest checkout state without subscribing PosProvider to cart re-renders
  checkoutBridgeRef.current = {
    getCart: () => cart,
    getCartSubtotal: () => cartSubtotal,
    getCartTax: () => cartTax,
    getCartTotal: () => cartTotal,
    getCartDiscount: () => cartDiscount,
    getCartTaxBreakdown: () => cartTaxBreakdown,
    getSelectedCustomer: () => selectedCustomer,
    addToCart,
    resetCartWith,
    setSelectedCustomer,
    resetHeldOrders,
  };

  useEffect(() => {
    return () => {
      checkoutBridgeRef.current = null;
    };
  }, [checkoutBridgeRef]);

  const value = useMemo<CheckoutContextType>(
    () => ({
      cart,
      canUndoCart,
      canRedoCart,
      undoCartAction,
      redoCartAction,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      applyItemDiscount,
      removeItemDiscount,
      cartSubtotal,
      cartTax,
      cartTaxBreakdown,
      cartDiscount,
      cartTotal,
      heldOrders,
      holdActiveCart,
      resumeHeldOrder,
      discardHeldOrder,
      selectedCustomer,
      setSelectedCustomer,
      processPayment,
      settleExactCash,
      settleCartWithC2BReceipt,
    }),
    [
      cart,
      canUndoCart,
      canRedoCart,
      undoCartAction,
      redoCartAction,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      applyItemDiscount,
      removeItemDiscount,
      cartSubtotal,
      cartTax,
      cartTaxBreakdown,
      cartDiscount,
      cartTotal,
      heldOrders,
      holdActiveCart,
      resumeHeldOrder,
      discardHeldOrder,
      selectedCustomer,
      processPayment,
      settleExactCash,
      settleCartWithC2BReceipt,
    ]
  );

  return <CheckoutContext.Provider value={value}>{children}</CheckoutContext.Provider>;
};

export const useCheckout = (): CheckoutContextType => {
  const context = useContext(CheckoutContext);
  if (!context) {
    throw new Error('useCheckout must be used within a CheckoutProvider');
  }
  return context;
};
