import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  X,
  Smartphone,
  Banknote,
  CreditCard,
  CheckCircle,
  Loader2,
  AlertCircle,
  ArrowLeft,
  Zap,
  Printer,
  QrCode,
  Maximize2,
  Copy,
  Check,
  Sparkles,
  Lock,
  Wallet,
  User,
  Star,
  GitFork,
  Plus,
  Trash2,
  RefreshCw,
  Award,
  Radio,
  Building2,
} from 'lucide-react';
import { safeConfetti } from '../utils/confetti';
import { formatTaxBreakdownLabel, resolveDisplayKraTaxCode } from '../utils/taxResolver';
import { AnimatePresence, useReducedMotion } from 'framer-motion';
import QRCode from 'qrcode';
import {
  DarajaC2BReceipt,
  PaymentMethod,
  PosStkProvider,
  SplitPaymentTender,
  Transaction,
} from '../types';
import { SaleStockConflictError, usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import type { SaleStockConflict } from '../lib/posServerApi';
import { maskPhoneNumber, validateKraPinStrict } from '../utils/privacyAndKraSecurity';
import {
  KraPinVerificationRecord,
  normalizeKraPinKey,
  resolveKraPinVerificationForPin,
} from '../utils/kraPinVerification';
import { verifyKraPinWithKra } from '../services/kraPinVerificationService';
import { KraPinVerificationControl } from './common/KraPinVerificationControl';
import { auth } from '../lib/firebase';
import { calculatePaymentGuardrails, roundCashHalfUp } from '../utils/cashRounding';
import { CustomerFacingMpesaQrModal } from './CustomerFacingMpesaQrModal';
import { CustomerSelectModal } from './CustomerSelectModal';
import { initiateServerPayment, verifyServerPayment } from '../lib/paymentService';
import { HardenedKenyanPhoneInput } from './common/HardenedKenyanPhoneInput';
import {
  MODAL_SPRING_ENTER,
  MODAL_SPRING_EXIT,
  ModalOverlay,
  QUICK_EXIT_TRANSITION,
  SPRING_ENTER_TRANSITION,
} from './common/MotionPrimitives';
import { MpesaStickerLightboxModal } from './common/MpesaStickerLightboxModal';
import { useCachedBrandingAsset } from '../hooks/useCachedBrandingAsset';
import {
  CompactReceiptPreviewSheet,
  MpesaCheckoutPhase,
  MpesaProgressMorphRing,
} from './pos/MpesaCheckoutTransition';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMethod?: PaymentMethod;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({ isOpen, onClose, initialMethod }) => {
  const prefersReducedMotion = useReducedMotion();
  const {
    currentBusiness,
    currentLocation,
    products,
    autoPrintReceipt,
    setAutoPrintReceipt,
    activeShift,
    showToast,
    soundFx,
    currentUser,
    activeBusinessId,
    openBusinessSettings,
    isSuperAdmin,
    entitlements,
    requireCapability,
    loyaltySettings,
    can,
    isSellingMode,
    c2bReceipts,
    c2bStreamStatus,
    refreshC2BInbox,
    pendingCheckoutC2BReceipt,
    setPendingCheckoutC2BReceipt,
    claimC2BReceiptForCheckout,
    attachSaleToC2BReceipt,
    releaseClaimedC2BReceipt,
    resolvedManualMpesa,
    setActiveReceipt,
    openReceiptAndPrint,
  } = usePos();
  const {
    cart,
    cartSubtotal,
    cartTax,
    cartDiscount,
    cartTotal,
    cartTaxBreakdown,
    processPayment,
    updateCartQuantity,
    removeFromCart,
    selectedCustomer,
    setSelectedCustomer,
  } = useCheckout();

  const canUseStoreCredit = isSuperAdmin || entitlements.capabilities.loyaltyAndStoreCredit;
  const canRedeemLoyalty = can('manageLoyalty');

  const isDemoMode = Boolean(
    currentUser?.isDemoSession ||
    activeBusinessId === 'biz-demo' ||
    currentBusiness?.id === 'biz-demo'
  );

  const branchDarajaOverride =
    currentLocation?.darajaConfig && currentLocation.darajaConfig.overrideEnabled !== false
      ? currentLocation.darajaConfig
      : undefined;
  const effectiveDarajaConfig =
    branchDarajaOverride?.status === 'verified'
      ? branchDarajaOverride
      : currentBusiness?.darajaConfig;
  const isDarajaVerified = effectiveDarajaConfig?.status === 'verified';
  const isUsingBranchDarajaOverride = Boolean(
    branchDarajaOverride?.status === 'verified' && effectiveDarajaConfig === branchDarajaOverride
  );

  const branchIntaSendOverride =
    currentLocation?.intasendConfig && currentLocation.intasendConfig.overrideEnabled !== false
      ? currentLocation.intasendConfig
      : undefined;
  const effectiveIntaSendConfig =
    branchIntaSendOverride?.status === 'verified'
      ? branchIntaSendOverride
      : currentBusiness?.intasendConfig;
  const isIntaSendVerified = effectiveIntaSendConfig?.status === 'verified';
  const isUsingBranchIntaSendOverride = Boolean(
    branchIntaSendOverride?.status === 'verified' &&
      effectiveIntaSendConfig === branchIntaSendOverride
  );

  const isAnyStkGatewayVerified = isDarajaVerified || isIntaSendVerified;
  const effectiveStkRouting =
    currentLocation?.posStkSettings || currentBusiness?.posStkSettings;
  const canCashierSwitchGateway = Boolean(
    !isDemoMode &&
      isDarajaVerified &&
      isIntaSendVerified &&
      effectiveStkRouting?.allowCashierSwitch !== false
  );
  const ownerDefaultStkProvider: PosStkProvider = useMemo(() => {
    const preferred = effectiveStkRouting?.defaultProvider || 'daraja';
    if (preferred === 'intasend') {
      return isIntaSendVerified ? 'intasend' : 'daraja';
    }
    return isDarajaVerified ? 'daraja' : isIntaSendVerified ? 'intasend' : 'daraja';
  }, [effectiveStkRouting?.defaultProvider, isDarajaVerified, isIntaSendVerified]);

  const canConfigureSettlement =
    !isSellingMode &&
    Boolean(
      isSuperAdmin ||
      currentUser?.role === 'business_owner' ||
      currentUser?.role === 'manager'
    );

  const canManageManualMpesa =
    !isSellingMode &&
    Boolean(
      isSuperAdmin ||
        (currentUser?.authProvider !== 'credentials' &&
          (currentUser?.role === 'business_owner' ||
            currentUser?.isBusinessOwner ||
            (Boolean(currentUser?.email) &&
              Boolean(currentBusiness?.ownerEmail) &&
              currentUser?.email?.toLowerCase() === currentBusiness?.ownerEmail?.toLowerCase())))
    );

  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>(initialMethod || 'cash');
  const [isCustomerSelectOpen, setIsCustomerSelectOpen] = useState(false);
  const [selectedC2BReceipt, setSelectedC2BReceipt] = useState<DarajaC2BReceipt | null>(null);
  const appliedC2BOnOpenRef = useRef(false);

  // Inline B2B Buyer KRA PIN Tax Invoice state
  const [isB2BTaxInvoice, setIsB2BTaxInvoice] = useState(false);
  const [buyerKraPin, setBuyerKraPin] = useState('');
  const [buyerLegalName, setBuyerLegalName] = useState('');
  const [buyerKraVerification, setBuyerKraVerification] = useState<
    KraPinVerificationRecord | undefined
  >(undefined);
  const [isVerifyingBuyerPin, setIsVerifyingBuyerPin] = useState(false);
  const [saveBuyerPinToCustomer, setSaveBuyerPinToCustomer] = useState(true);
  const [b2bPinError, setB2BPinError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setIsB2BTaxInvoice(false);
      setBuyerKraPin('');
      setBuyerLegalName('');
      setBuyerKraVerification(undefined);
      setIsVerifyingBuyerPin(false);
      setSaveBuyerPinToCustomer(true);
      setB2BPinError(null);
      return;
    }
    if (selectedCustomer?.kraPin) {
      setIsB2BTaxInvoice(true);
      setBuyerKraPin(selectedCustomer.kraPin.toUpperCase());
      setBuyerKraVerification(
        resolveKraPinVerificationForPin(
          selectedCustomer.kraPin,
          selectedCustomer.kraPinVerification
        ) || undefined
      );
      setBuyerLegalName(selectedCustomer.name || '');
    } else if (selectedCustomer) {
      setBuyerLegalName((prev) => prev || selectedCustomer.name || '');
    }
  }, [isOpen, selectedCustomer]);

  const validateB2BFields = useCallback(() => {
    const trimmedPin = buyerKraPin.trim();
    if (!trimmedPin) {
      setB2BPinError(null);
      return {
        ok: true,
        fields: {} as {
          buyerKraPin?: string;
          buyerLegalName?: string;
          saveBuyerKraPinToCustomer?: boolean;
        },
      };
    }
    const pinCheck = validateKraPinStrict(trimmedPin, {
      required: false,
      allowPlaceholderInSandbox: isDemoMode,
    });
    if (!pinCheck.isValid) {
      const msg =
        pinCheck.reason ||
        'Buyer KRA PIN must be 11 characters (letter A/P + 9 digits + letter, e.g. P051234567X).';
      setB2BPinError(msg);
      return { ok: false, error: msg, fields: {} };
    }
    setB2BPinError(null);
    return {
      ok: true,
      fields: {
        buyerKraPin: pinCheck.normalized,
        buyerLegalName: buyerLegalName.trim() || undefined,
        saveBuyerKraPinToCustomer: Boolean(
          selectedCustomer && pinCheck.normalized && saveBuyerPinToCustomer
        ),
      },
    };
  }, [buyerKraPin, buyerLegalName, isDemoMode, selectedCustomer, saveBuyerPinToCustomer]);

  const availableC2BReceipts = useMemo(
    () => (c2bReceipts || []).filter((r) => r.status === 'available'),
    [c2bReceipts]
  );

  // Split payment state
  interface SplitRowState {
    id: string;
    method: 'cash' | 'mpesa' | 'card' | 'store_credit' | 'loyalty_points';
    amount: string;
    cashTendered?: string;
    mpesaCode?: string;
    cardLast4?: string;
    cardNetwork?: string;
    cardAuthCode?: string;
    notes?: string;
  }

  const [splitRows, setSplitRows] = useState<SplitRowState[]>([
    {
      id: 'split-1',
      method: 'cash',
      amount: '',
      cashTendered: '',
    },
    {
      id: 'split-2',
      method: 'mpesa',
      amount: '',
      mpesaCode: '',
    },
  ]);

  const initializeSplitRows = useCallback((total: number) => {
    const half = Math.floor(total / 2);
    const rest = Number((total - half).toFixed(2));
    const randomCode = `QX${Math.floor(1000 + Math.random() * 9000)}${String.fromCharCode(
      65 + Math.floor(Math.random() * 26)
    )}${Math.floor(10 + Math.random() * 90)}`;
    setSplitRows([
      {
        id: 'split-1',
        method: 'cash',
        amount: half.toString(),
        cashTendered: half.toString(),
      },
      {
        id: 'split-2',
        method: 'mpesa',
        amount: rest.toString(),
        mpesaCode: randomCode,
      },
    ]);
  }, []);

  // Guardrail computation for current selection and cash
  const currentGuardrail = useMemo(
    () => calculatePaymentGuardrails(cartTotal, selectedMethod),
    [cartTotal, selectedMethod]
  );
  const cashPayable = useMemo(() => roundCashHalfUp(cartTotal), [cartTotal]);

  const loyaltyRate =
    loyaltySettings.pointsPerCurrencyUnit > 0 ? loyaltySettings.pointsPerCurrencyUnit : 10;
  const requiredLoyaltyPoints = useMemo(
    () => Math.ceil(currentGuardrail.payableAmount * loyaltyRate),
    [currentGuardrail.payableAmount, loyaltyRate]
  );
  const availableLoyaltyPoints = selectedCustomer?.loyaltyPoints || 0;
  const customerLoyaltyValue = useMemo(
    () => Number((availableLoyaltyPoints / loyaltyRate).toFixed(2)),
    [availableLoyaltyPoints, loyaltyRate]
  );
  const hasEnoughLoyaltyPoints = Boolean(
    selectedCustomer && loyaltySettings.enabled && availableLoyaltyPoints >= requiredLoyaltyPoints
  );
  const maxRedeemableLoyaltyCurrency = useMemo(
    () => Number(Math.min(cartTotal, Math.floor(customerLoyaltyValue * 100) / 100).toFixed(2)),
    [cartTotal, customerLoyaltyValue]
  );

  // Cash state initialized to cash payable
  const [cashTendered, setCashTendered] = useState<string>(roundCashHalfUp(cartTotal).toString());

  // Split totals & balance calculations
  const splitAllocatedTotal = useMemo(() => {
    return Number(
      splitRows
        .reduce((sum, row) => {
          const val = parseFloat(row.amount);
          return sum + (isNaN(val) ? 0 : val);
        }, 0)
        .toFixed(2)
    );
  }, [splitRows]);

  const splitRemaining = useMemo(() => {
    return Number((cartTotal - splitAllocatedTotal).toFixed(2));
  }, [cartTotal, splitAllocatedTotal]);

  const isSplitBalanced = useMemo(() => {
    return Math.abs(splitRemaining) < 0.01 && splitAllocatedTotal > 0;
  }, [splitRemaining, splitAllocatedTotal]);

  const splitCashRow = useMemo(() => {
    return splitRows.find((r) => r.method === 'cash');
  }, [splitRows]);

  const splitCashAmount = splitCashRow ? parseFloat(splitCashRow.amount) || 0 : 0;
  const splitCashTendered = splitCashRow
    ? parseFloat(splitCashRow.cashTendered || splitCashRow.amount) || splitCashAmount
    : 0;
  const splitCashChange = Math.max(0, splitCashTendered - splitCashAmount);

  const isSplitValid = useMemo(() => {
    if (selectedMethod !== 'split') return true;
    if (!isSplitBalanced) return false;
    const activeRows = splitRows.filter((r) => (parseFloat(r.amount) || 0) > 0);
    if (activeRows.length < 2) return false;

    for (const row of splitRows) {
      const amt = parseFloat(row.amount);
      if (isNaN(amt) || amt <= 0) return false;
      if (row.method === 'cash') {
        const tendered = parseFloat(row.cashTendered || row.amount);
        if (isNaN(tendered) || tendered < amt) return false;
      }
      if (row.method === 'store_credit') {
        if (!selectedCustomer || !selectedCustomer.isCreditAllowed) return false;
        const potentialDebt = Math.max(0, -((selectedCustomer.storeCreditBalance || 0) - amt));
        if (potentialDebt > (selectedCustomer.creditLimit || 0)) return false;
      }
      if (row.method === 'loyalty_points') {
        if (!canUseStoreCredit || !canRedeemLoyalty || !loyaltySettings.enabled || !selectedCustomer) {
          return false;
        }
      }
    }
    const splitLoyaltyCurrency = splitRows
      .filter((r) => r.method === 'loyalty_points')
      .reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
    if (splitLoyaltyCurrency > 0 && Math.ceil(splitLoyaltyCurrency * loyaltyRate) > availableLoyaltyPoints) {
      return false;
    }
    return true;
  }, [
    selectedMethod,
    isSplitBalanced,
    splitRows,
    selectedCustomer,
    canUseStoreCredit,
    canRedeemLoyalty,
    loyaltySettings.enabled,
    loyaltyRate,
    availableLoyaltyPoints,
  ]);

  // Synchronize initialMethod, default cash tendered, pending C2B receipt, and assigned customer M-Pesa phone on open
  useEffect(() => {
    if (isOpen) {
      if (pendingCheckoutC2BReceipt) {
        appliedC2BOnOpenRef.current = true;
        const rec = pendingCheckoutC2BReceipt;
        setSelectedC2BReceipt(rec);
        if (rec.transAmount < cartTotal - 0.5) {
          const mpesaAmt = Number(rec.transAmount.toFixed(2));
          const remAmt = Number(Math.max(0, cartTotal - mpesaAmt).toFixed(2));
          setSelectedMethod('split');
          setSplitRows([
            {
              id: 'split-c2b-1',
              method: 'mpesa',
              amount: mpesaAmt.toString(),
              mpesaCode: rec.transId,
            },
            {
              id: 'split-cash-2',
              method: 'cash',
              amount: remAmt.toString(),
              cashTendered: remAmt.toString(),
            },
          ]);
        } else {
          setSelectedMethod('mpesa');
          setMpesaSubMode('qr');
          setManualMpesaCode(rec.transId);
        }
        setPendingCheckoutC2BReceipt(null);
      } else if (!appliedC2BOnOpenRef.current) {
        setSelectedMethod(initialMethod || 'cash');
        setCashTendered(cashPayable.toString());
        if (initialMethod === 'split') {
          initializeSplitRows(cartTotal);
        }
      }

      if (selectedCustomer?.phone) {
        let digits = selectedCustomer.phone.replace(/\D/g, '');
        if (digits.startsWith('254') && digits.length >= 12) {
          digits = digits.slice(3, 12);
        } else if (digits.startsWith('0') && digits.length >= 10) {
          digits = digits.slice(1, 10);
        }
        if (/^[71]\d{8}$/.test(digits)) {
          setMpesaPhone(`${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`);
        }
      } else {
        setMpesaPhone('');
      }
    }
  }, [
    isOpen,
    initialMethod,
    cartTotal,
    cashPayable,
    initializeSplitRows,
    pendingCheckoutC2BReceipt,
    setPendingCheckoutC2BReceipt,
    selectedCustomer?.phone,
  ]);

  const handleSelectMethod = (method: PaymentMethod) => {
    if (stkConfirmedTx) return;
    if (method === 'store_credit' && !requireCapability('loyaltyAndStoreCredit')) {
      return;
    }
    if (method === 'loyalty_points') {
      if (!requireCapability('loyaltyAndStoreCredit')) return;
      if (!canRedeemLoyalty) {
        soundFx?.playError?.();
        showToast('Permission Denied: Your role cannot redeem loyalty points.', 'error');
        return;
      }
    }
    setSelectedMethod(method);
    if (method === 'cash') {
      setCashTendered(cashPayable.toString());
    } else if (method === 'split') {
      const sum = splitRows.reduce((acc, r) => acc + (parseFloat(r.amount) || 0), 0);
      if (Math.abs(sum - cartTotal) > 0.01) {
        initializeSplitRows(cartTotal);
      }
    }
  };

  // Check for items with 0 stock
  const zeroStockItems = (cart || []).filter((ci) => {
    const p = (products || []).find((prod) => prod.id === ci.productId);
    const stock = p ? (p.stockByLocation[currentLocation.id] ?? 0) : 0;
    return stock <= 0;
  });
  const hasZeroStock = zeroStockItems.length > 0;

  // M-Pesa state (Manual M-Pesa credentials are strictly locked to owner-saved settings)
  const [mpesaSubMode, setMpesaSubMode] = useState<'qr' | 'stk'>('qr');
  const [isCustomerQrModalOpen, setIsCustomerQrModalOpen] = useState(false);
  const [isStickerLightboxOpen, setIsStickerLightboxOpen] = useState(false);
  const [copiedCredKey, setCopiedCredKey] = useState<'till' | 'paybill' | null>(null);

  const mpesaQrType = resolvedManualMpesa.mode;
  const tillNumber = resolvedManualMpesa.tillNumber;
  const paybillNumber = resolvedManualMpesa.paybillNumber;
  const accountNumber = resolvedManualMpesa.accountNumber;
  const hasManualDestinationNumber =
    mpesaQrType === 'buy_goods' ? Boolean(tillNumber) : Boolean(paybillNumber);
  const manualStickerUrl = resolvedManualMpesa.stickerUrl;
  const manualStickerAsset = useCachedBrandingAsset(manualStickerUrl, '');

  const [manualMpesaCode, setManualMpesaCode] = useState('');
  const [inlineQrUrl, setInlineQrUrl] = useState('');
  const [isGeneratingInlineQr, setIsGeneratingInlineQr] = useState(false);
  const [isCopiedQrPayload, setIsCopiedQrPayload] = useState(false);

  // STK state
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [isSendingMpesaPrompt, setIsSendingMpesaPrompt] = useState(false);
  const [mpesaPromptSent, setMpesaPromptSent] = useState(false);

  // Generate dynamic M-Pesa QR data URL when owner-saved Till/Paybill exists
  useEffect(() => {
    if (!isOpen || selectedMethod !== 'mpesa') return;

    if (!hasManualDestinationNumber) {
      setInlineQrUrl('');
      setIsGeneratingInlineQr(false);
      return;
    }

    const formattedAmount = Number(cartTotal).toFixed(2);
    const merchantName = (currentBusiness?.name || currentLocation.name || 'SOKOPOS RETAIL')
      .replace(/[|]/g, ' ')
      .trim();
    let payload = '';

    if (mpesaQrType === 'buy_goods') {
      payload = `BG|${tillNumber.trim()}|${formattedAmount}|${merchantName}`;
    } else {
      payload = `PB|${paybillNumber.trim()}|${accountNumber.trim()}|${formattedAmount}|${merchantName}`;
    }

    setIsGeneratingInlineQr(true);
    QRCode.toDataURL(payload, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#033b1e',
        light: '#ffffff',
      },
    })
      .then((url) => {
        setInlineQrUrl(url);
        setIsGeneratingInlineQr(false);
      })
      .catch((err) => {
        console.error('Failed to generate inline M-Pesa QR code:', err);
        setIsGeneratingInlineQr(false);
      });
  }, [
    isOpen,
    selectedMethod,
    hasManualDestinationNumber,
    mpesaQrType,
    tillNumber,
    paybillNumber,
    accountNumber,
    cartTotal,
    currentBusiness?.name,
    currentLocation.name,
  ]);

  // External Bank PDQ Card state
  const [cardLast4, setCardLast4] = useState('');
  const [cardNetwork, setCardNetwork] = useState('Visa');
  const [cardAuthCode, setCardAuthCode] = useState('');

  // Live M-Pesa STK Gateway & Countdown Ring state (30 poll attempts x 3s = 90s)
  const STK_POLL_WINDOW_MS = 90_000;
  const [selectedStkProvider, setSelectedStkProvider] =
    useState<PosStkProvider>(ownerDefaultStkProvider);
  const [gatewayStkRef, setGatewayStkRef] = useState<string | null>(null);
  const [gatewayStkProvider, setGatewayStkProvider] = useState<PosStkProvider | null>(null);
  const [gatewayStkReceipt, setGatewayStkReceipt] = useState<string | null>(null);
  const [gatewayStkStatus, setGatewayStkStatus] = useState<'idle' | 'pending' | 'verified' | 'failed'>('idle');
  const [gatewayStkError, setGatewayStkError] = useState<string | null>(null);
  const [isVerifyingStk, setIsVerifyingStk] = useState(false);
  const [stkStartedAtMs, setStkStartedAtMs] = useState<number | null>(null);
  const [stkElapsedMs, setStkElapsedMs] = useState<number>(0);
  const [stkConfirmedTx, setStkConfirmedTx] = useState<Transaction | null>(null);
  const stkFinalizedRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      stkFinalizedRef.current = false;
      appliedC2BOnOpenRef.current = false;
      setSelectedC2BReceipt(null);
      setSelectedStkProvider(ownerDefaultStkProvider);
      setGatewayStkRef(null);
      setGatewayStkProvider(null);
      setGatewayStkReceipt(null);
      setGatewayStkStatus('idle');
      setGatewayStkError(null);
      setMpesaPromptSent(false);
      setStkStartedAtMs(null);
      setStkElapsedMs(0);
      setStkConfirmedTx(null);
      setManualMpesaCode('');
      setCardLast4('');
      setCardAuthCode('');
    } else if (!mpesaPromptSent && gatewayStkStatus === 'idle') {
      setSelectedStkProvider(ownerDefaultStkProvider);
    }
  }, [isOpen, ownerDefaultStkProvider, mpesaPromptSent, gatewayStkStatus]);

  // Smoothly update STK countdown ring across the 90-second Daraja polling window
  useEffect(() => {
    if (!isOpen || !mpesaPromptSent || !stkStartedAtMs) return;
    if (gatewayStkStatus === 'verified' || gatewayStkStatus === 'failed' || stkConfirmedTx) return;

    const updateTimer = () => {
      const elapsed = Math.min(STK_POLL_WINDOW_MS, Date.now() - stkStartedAtMs);
      setStkElapsedMs(elapsed);
    };
    updateTimer();
    const intervalId = window.setInterval(updateTimer, 100);
    return () => window.clearInterval(intervalId);
  }, [isOpen, mpesaPromptSent, stkStartedAtMs, gatewayStkStatus, stkConfirmedTx]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [stockConflictState, setStockConflictState] = useState<{
    message: string;
    conflicts: SaleStockConflict[];
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setStockConflictState(null);
    }
  }, [isOpen]);

  const handleAdjustCartToServerStock = useCallback(() => {
    if (!stockConflictState?.conflicts?.length) {
      setStockConflictState(null);
      return;
    }
    for (const conflict of stockConflictState.conflicts) {
      if (conflict.availableStock <= 0) {
        removeFromCart(conflict.productId);
      } else {
        updateCartQuantity(conflict.productId, conflict.availableStock);
      }
    }
    setStockConflictState(null);
    showToast('Cart quantities adjusted to match live server inventory.', 'info');
  }, [stockConflictState, removeFromCart, updateCartQuantity, showToast]);

  const tenderedAmount = parseFloat(cashTendered) || 0;
  const cashChange = Math.max(0, tenderedAmount - cashPayable);

  // Quick cash amounts suggestions (based on standard half-up rounded cash payable)
  const roundedUp100 = Math.ceil(cashPayable / 100) * 100;
  const roundedUp500 = Math.ceil(cashPayable / 500) * 500;
  const roundedUp1000 = Math.ceil(cashPayable / 1000) * 1000;
  const quickCashOptions = useMemo(() => {
    return Array.from(
      new Set([cashPayable, roundedUp100, roundedUp500, roundedUp1000].filter((v) => v >= cashPayable))
    );
  }, [cashPayable, roundedUp100, roundedUp500, roundedUp1000]);

  const finalizeConfirmedStkTransaction = useCallback(
    async (confirmedRef: string, mpesaReceipt?: string, provider?: PosStkProvider) => {
      if (stkFinalizedRef.current) return;
      stkFinalizedRef.current = true;

      setGatewayStkStatus('verified');
      if (provider) setGatewayStkProvider(provider);
      if (mpesaReceipt) setGatewayStkReceipt(mpesaReceipt);

      soundFx?.playSuccess?.();
      const receiptNote = mpesaReceipt ? ` · Receipt ${mpesaReceipt}` : '';
      showToast(
        `M-Pesa payment confirmed (${confirmedRef}${receiptNote}). Committing inventory...`,
        'success'
      );

      if (!hasZeroStock && activeShift?.status === 'open' && cart.length > 0) {
        try {
          const b2bCheck = validateB2BFields();
          const committedTx = await processPayment('mpesa', {
            mpesaPhone: mpesaSubMode === 'stk' ? `+254 ${mpesaPhone}` : 'Customer QR Scan',
            mpesaCode: mpesaReceipt || confirmedRef,
            mpesaMode: 'stk',
            mpesaType: mpesaQrType,
            mpesaTarget:
              mpesaQrType === 'buy_goods'
                ? `Till ${tillNumber}`
                : `Paybill ${paybillNumber} / Acc ${accountNumber}`,
            paymentProvider: provider || gatewayStkProvider || ownerDefaultStkProvider,
            paymentReference: confirmedRef,
            roundingDifference: 0,
            deferReceiptModal: true,
            ...(b2bCheck.ok ? b2bCheck.fields : {}),
          });

          setStkConfirmedTx(committedTx);
          safeConfetti({
            particleCount: 50,
            spread: 60,
            origin: { y: 0.7 },
          });
        } catch (err: any) {
          stkFinalizedRef.current = false;
          setGatewayStkStatus('failed');
          if (err instanceof SaleStockConflictError) {
            setStockConflictState({
              message: err.message,
              conflicts: err.conflicts,
            });
          } else {
            setStockConflictState({
              message: err?.message || 'Unable to finalize sale against live server stock.',
              conflicts: [],
            });
          }
          return;
        }
      } else {
        onClose();
      }
    },
    [
      soundFx,
      showToast,
      hasZeroStock,
      activeShift,
      cart.length,
      processPayment,
      validateB2BFields,
      mpesaSubMode,
      mpesaPhone,
      mpesaQrType,
      tillNumber,
      paybillNumber,
      accountNumber,
      gatewayStkProvider,
      ownerDefaultStkProvider,
      onClose,
    ]
  );

  const handleVerifyStkStatus = useCallback(
    async (refOverride?: string, silent = false) => {
      const ref = refOverride || gatewayStkRef;
      if (!ref || stkFinalizedRef.current) return;
      if (!silent) setIsVerifyingStk(true);
      if (!silent) setGatewayStkError(null);
      try {
        const idToken = auth.currentUser
          ? await auth.currentUser.getIdToken().catch(() => undefined)
          : undefined;
        const check = await verifyServerPayment(ref, idToken);
        if (check.verified && check.status === 'success') {
          const resolvedProvider: PosStkProvider | undefined =
            check.provider === 'intasend'
              ? 'intasend'
              : check.provider === 'daraja'
              ? 'daraja'
              : undefined;
          finalizeConfirmedStkTransaction(
            check.reference || ref,
            check.mpesaReceiptNumber,
            resolvedProvider
          );
        } else if (check.status === 'failed' || check.status === 'abandoned') {
          setGatewayStkStatus('failed');
          setGatewayStkError(check.error || check.gatewayResponse || 'M-Pesa payment declined or cancelled.');
        } else if (!silent) {
          showToast('Awaiting customer M-Pesa PIN authorization...', 'info');
        }
      } finally {
        if (!silent) setIsVerifyingStk(false);
      }
    },
    [gatewayStkRef, finalizeConfirmedStkTransaction, showToast]
  );

  const effectiveActiveStkProvider: PosStkProvider = useMemo(() => {
    if (canCashierSwitchGateway) {
      if (selectedStkProvider === 'intasend' && isIntaSendVerified) return 'intasend';
      if (selectedStkProvider === 'daraja' && isDarajaVerified) return 'daraja';
    }
    return ownerDefaultStkProvider;
  }, [
    canCashierSwitchGateway,
    selectedStkProvider,
    isIntaSendVerified,
    isDarajaVerified,
    ownerDefaultStkProvider,
  ]);

  const handleMpesaStkPush = async () => {
    setGatewayStkError(null);
    stkFinalizedRef.current = false;
    setGatewayStkReceipt(null);
    setStkConfirmedTx(null);
    if (isDemoMode) {
      setIsSendingMpesaPrompt(true);
      setGatewayStkStatus('pending');
      await new Promise((res) => setTimeout(res, 650));
      setIsSendingMpesaPrompt(false);
      setGatewayStkRef(`SIM-${Date.now().toString().slice(-6)}`);
      setGatewayStkProvider('daraja');
      setStkStartedAtMs(Date.now());
      setStkElapsedMs(0);
      setMpesaPromptSent(true);
      showToast('Sandbox M-Pesa Simulator: Test prompt dispatched. No actual Safaricom billing occurred.', 'info');
      return;
    }

    if (!isAnyStkGatewayVerified) {
      setGatewayStkStatus('failed');
      setGatewayStkError(
        'Live M-Pesa STK Push requires verified Safaricom Daraja or IntaSend credentials. Configure them in Store Settings → M-Pesa STK Push.'
      );
      return;
    }

    const dispatchProvider = effectiveActiveStkProvider;
    setIsSendingMpesaPrompt(true);
    setGatewayStkStatus('pending');
    setGatewayStkProvider(dispatchProvider);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => undefined) : undefined;
      const res = await initiateServerPayment(
        {
          flowType: 'pos_sale',
          channel: 'mpesa_stk',
          provider: dispatchProvider,
          amountKes: cartTotal,
          phone: mpesaPhone.startsWith('+') || mpesaPhone.startsWith('254') ? mpesaPhone : `+254 ${mpesaPhone}`,
          email: selectedCustomer?.email || currentUser?.email || `receipts+${currentBusiness?.id || 'pos'}@sokopos.co.ke`,
          businessId: currentBusiness?.id,
          locationId: currentLocation.id,
          metadata: {
            locationId: currentLocation.id,
            storeName: currentBusiness?.name || currentLocation.name,
            tillNumber,
          },
        },
        idToken
      );

      if (!res.success || !res.reference) {
        setGatewayStkStatus('failed');
        setGatewayStkError(res.error || 'Failed to dispatch M-Pesa STK Push.');
        soundFx?.playError?.();
        return;
      }

      const confirmedProvider: PosStkProvider =
        res.provider === 'intasend' ? 'intasend' : 'daraja';
      setGatewayStkRef(res.reference);
      setGatewayStkProvider(confirmedProvider);
      setStkStartedAtMs(Date.now());
      setStkElapsedMs(0);
      setMpesaPromptSent(true);

      if (res.status === 'success') {
        finalizeConfirmedStkTransaction(res.reference, undefined, confirmedProvider);
      } else {
        showToast(res.displayText || `STK prompt sent to +254 ${mpesaPhone}`, 'info');
      }
    } finally {
      setIsSendingMpesaPrompt(false);
    }
  };

  // Automatic verification polling every 3s for active M-Pesa STK Push (30 attempts = 90s)
  useEffect(() => {
    if (!isOpen || isDemoMode || !gatewayStkRef || gatewayStkStatus !== 'pending') return;
    let attempts = 0;
    let inFlight = false;
    const timer = window.setInterval(async () => {
      if (inFlight) return;
      attempts += 1;
      if (attempts > 30) {
        window.clearInterval(timer);
        if (!stkFinalizedRef.current) {
          setGatewayStkStatus('failed');
          setGatewayStkError('90-second STK Push window timed out. Tap Resend STK Prompt or verify manually.');
        }
        return;
      }
      inFlight = true;
      try {
        await handleVerifyStkStatus(gatewayStkRef, true);
      } finally {
        inFlight = false;
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isOpen, isDemoMode, gatewayStkRef, gatewayStkStatus, handleVerifyStkStatus]);

  const handleCompletePayment = useCallback(async () => {
    if (isProcessing || stkConfirmedTx) return;
    if (
      isDemoMode &&
      selectedMethod === 'mpesa' &&
      mpesaSubMode === 'stk' &&
      mpesaPromptSent &&
      !stkFinalizedRef.current
    ) {
      const simCode = `UA${Math.floor(10 + Math.random() * 89)}SIM${Math.floor(100 + Math.random() * 899)}K`;
      await finalizeConfirmedStkTransaction(gatewayStkRef || `SIM-${Date.now().toString().slice(-6)}`, simCode, 'daraja');
      return;
    }
    if (hasZeroStock) return;
    if (!activeShift || activeShift.status !== 'open') {
      soundFx?.playError?.();
      showToast(
        'Payment Prohibited: No active shift session is open. Please open a shift session before tendering transactions.',
        'error'
      );
      return;
    }
    if (selectedMethod === 'cash' && tenderedAmount < currentGuardrail.payableAmount) return;

    if (selectedMethod === 'loyalty_points') {
      if (!loyaltySettings.enabled) {
        soundFx?.playError?.();
        showToast('Loyalty points program is currently disabled in Store Settings.', 'error');
        return;
      }
      if (!canRedeemLoyalty) {
        soundFx?.playError?.();
        showToast('Permission Denied: Your role cannot redeem loyalty points.', 'error');
        return;
      }
      if (!selectedCustomer) {
        soundFx?.playError?.();
        showToast('Please assign a customer profile to redeem loyalty points.', 'error');
        return;
      }
      if (!hasEnoughLoyaltyPoints) {
        soundFx?.playError?.();
        showToast(
          `Insufficient points: ${selectedCustomer.name} has ${availableLoyaltyPoints} pts, needs ${requiredLoyaltyPoints} pts.`,
          'error'
        );
        return;
      }
    }

    if (selectedMethod === 'split') {
      if (!isSplitValid) {
        soundFx?.playError?.();
        if (!isSplitBalanced) {
          if (splitRemaining > 0) {
            showToast(
              `Split Payment Incomplete: Please allocate remaining ${currentLocation.currency} ${splitRemaining.toFixed(2)}.`,
              'error'
            );
          } else {
            showToast(
              `Split Payment Over-allocated: Total exceeds transaction amount by ${currentLocation.currency} ${Math.abs(splitRemaining).toFixed(2)}.`,
              'error'
            );
          }
        } else {
          showToast('Please check split tender amounts, points balance, and cash tendered.', 'error');
        }
        return;
      }
    }

    const b2bCheck = validateB2BFields();
    if (!b2bCheck.ok) {
      soundFx?.playError?.();
      showToast(b2bCheck.error || 'Please verify Buyer KRA PIN before completing sale.', 'error');
      return;
    }

    const matchedMpesaCode =
      selectedMethod === 'mpesa'
        ? manualMpesaCode.trim().toUpperCase()
        : selectedMethod === 'split'
        ? (
            splitRows.find((r) => {
              if (r.method !== 'mpesa') return false;
              const code = (r.mpesaCode || '').trim().toUpperCase();
              if (!code) return false;
              return (
                selectedC2BReceipt?.transId === code ||
                availableC2BReceipts.some((avail) => avail.transId === code)
              );
            })?.mpesaCode || ''
          )
            .trim()
            .toUpperCase()
        : '';

    const c2bReceiptToClaim =
      !isDemoMode && matchedMpesaCode
        ? (selectedC2BReceipt?.transId === matchedMpesaCode
            ? selectedC2BReceipt
            : availableC2BReceipts.find((r) => r.transId === matchedMpesaCode)) || null
        : null;

    setStockConflictState(null);
    setIsProcessing(true);

    if (c2bReceiptToClaim) {
      const claimRes = await claimC2BReceiptForCheckout(c2bReceiptToClaim);
      if (!claimRes.success) {
        soundFx?.playError?.();
        showToast(
          claimRes.error || 'This M-Pesa payment was already claimed by another counter.',
          'error'
        );
        setSelectedC2BReceipt(null);
        setIsProcessing(false);
        return;
      }
    } else {
      await new Promise((res) => setTimeout(res, 150));
    }

    let details: any = {};

    if (selectedMethod === 'mpesa') {
      const manualReceipt = mpesaSubMode === 'qr' ? manualMpesaCode.trim().toUpperCase() : '';
      const generatedCode =
        manualReceipt ||
        gatewayStkReceipt ||
        gatewayStkRef ||
        `QX${Math.floor(1000 + Math.random() * 9000)}${String.fromCharCode(
          65 + Math.floor(Math.random() * 26)
        )}${Math.floor(10 + Math.random() * 90)}`;
      details = {
        mpesaPhone: c2bReceiptToClaim
          ? c2bReceiptToClaim.payerPhoneMasked || c2bReceiptToClaim.payerDisplayName || 'M-Pesa C2B'
          : mpesaSubMode === 'stk'
          ? `+254 ${mpesaPhone}`
          : 'Customer QR Scan',
        mpesaCode: generatedCode,
        mpesaMode: c2bReceiptToClaim ? 'c2b_live' : mpesaSubMode,
        mpesaType: mpesaQrType,
        mpesaTarget: mpesaQrType === 'buy_goods' ? `Till ${tillNumber}` : `Paybill ${paybillNumber} / Acc ${accountNumber}`,
        paymentReference: c2bReceiptToClaim ? c2bReceiptToClaim.id : gatewayStkRef || undefined,
        paymentProvider: c2bReceiptToClaim
          ? 'daraja'
          : gatewayStkProvider || (gatewayStkRef ? 'daraja' : undefined),
        roundingDifference: 0,
        ...(c2bReceiptToClaim ? { c2bTransId: c2bReceiptToClaim.transId } : {}),
      };
    } else if (selectedMethod === 'cash') {
      details = {
        cashTendered: tenderedAmount,
        cashChange: Number(cashChange.toFixed(2)),
        roundingDifference: currentGuardrail.roundingDifference,
      };
    } else if (selectedMethod === 'card') {
      details = {
        cardLast4: cardLast4.trim() || undefined,
        cardNetwork,
        cardAuthCode: cardAuthCode.trim() ? cardAuthCode.trim().toUpperCase() : undefined,
        roundingDifference: 0,
      };
    } else if (selectedMethod === 'store_credit') {
      details = {
        storeCreditUsed: currentGuardrail.payableAmount,
        notes: `Charged to ${selectedCustomer?.name || 'Customer'}'s store credit tab`,
        roundingDifference: 0,
      };
    } else if (selectedMethod === 'loyalty_points') {
      details = {
        loyaltyPointsRedeemed: requiredLoyaltyPoints,
        notes: `Redeemed ${requiredLoyaltyPoints} loyalty points (${currentLocation.currency} ${currentGuardrail.payableAmount.toFixed(2)})`,
        roundingDifference: 0,
      };
    } else if (selectedMethod === 'split') {
      const activeRows = splitRows.filter((r) => (parseFloat(r.amount) || 0) > 0);
      const cashRow = activeRows.find((r) => r.method === 'cash');
      const mpesaRow = activeRows.find((r) => r.method === 'mpesa');
      const cardRow = activeRows.find((r) => r.method === 'card');
      const creditRow = activeRows.find((r) => r.method === 'store_credit');

      const cAmt = cashRow ? parseFloat(cashRow.amount) || 0 : 0;
      const cTendered = cashRow ? parseFloat(cashRow.cashTendered || cashRow.amount) || cAmt : 0;
      const cChange = Math.max(0, cTendered - cAmt);

      const generatedMpesaCode =
        mpesaRow?.mpesaCode ||
        `QX${Math.floor(1000 + Math.random() * 9000)}${String.fromCharCode(
          65 + Math.floor(Math.random() * 26)
        )}${Math.floor(10 + Math.random() * 90)}`;

      const splitBreakdown: SplitPaymentTender[] = activeRows.map((r) => {
        const amt = parseFloat(r.amount) || 0;
        if (r.method === 'cash') {
          return {
            id: r.id,
            method: 'cash',
            amount: amt,
            cashTendered: cTendered,
            cashChange: Number(cChange.toFixed(2)),
          };
        }
        if (r.method === 'mpesa') {
          return {
            id: r.id,
            method: 'mpesa',
            amount: amt,
            mpesaCode: r.mpesaCode || generatedMpesaCode,
            mpesaPhone:
              c2bReceiptToClaim &&
              (r.mpesaCode || '').trim().toUpperCase() === c2bReceiptToClaim.transId
                ? c2bReceiptToClaim.payerPhoneMasked ||
                  c2bReceiptToClaim.payerDisplayName ||
                  'M-Pesa C2B'
                : `+254 ${mpesaPhone}`,
          };
        }
        if (r.method === 'card') {
          const cleanLast4 = (r.cardLast4 || '').trim();
          return {
            id: r.id,
            method: 'card',
            amount: amt,
            cardLast4: cleanLast4 || undefined,
            cardNetwork: r.cardNetwork || cardNetwork,
            cardAuthCode: r.cardAuthCode?.trim() ? r.cardAuthCode.trim().toUpperCase() : undefined,
          };
        }
        if (r.method === 'loyalty_points') {
          const pts = Math.ceil(amt * loyaltyRate);
          return {
            id: r.id,
            method: 'loyalty_points',
            amount: amt,
            loyaltyPointsRedeemed: pts,
            notes: `Redeemed ${pts} loyalty points (${currentLocation.currency} ${amt.toFixed(2)})`,
          };
        }
        return {
          id: r.id,
          method: 'store_credit',
          amount: amt,
          notes: `Split charged to ${selectedCustomer?.name || 'Customer'}'s store credit tab`,
        };
      });

      const totalSplitLoyaltyCurrency = activeRows
        .filter((r) => r.method === 'loyalty_points')
        .reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
      const totalSplitLoyaltyPts =
        totalSplitLoyaltyCurrency > 0 ? Math.ceil(totalSplitLoyaltyCurrency * loyaltyRate) : undefined;

      details = {
        splitBreakdown,
        cashTendered: cashRow ? cTendered : undefined,
        cashChange: cashRow ? Number(cChange.toFixed(2)) : undefined,
        mpesaCode: mpesaRow ? (mpesaRow.mpesaCode || generatedMpesaCode) : undefined,
        cardLast4: cardRow?.cardLast4?.trim() ? cardRow.cardLast4.trim() : undefined,
        cardNetwork: cardRow?.cardNetwork || (cardRow ? cardNetwork : undefined),
        cardAuthCode: cardRow?.cardAuthCode?.trim() ? cardRow.cardAuthCode.trim().toUpperCase() : undefined,
        storeCreditUsed: creditRow ? parseFloat(creditRow.amount) || 0 : undefined,
        loyaltyPointsRedeemed: totalSplitLoyaltyPts,
        paymentReference: c2bReceiptToClaim ? c2bReceiptToClaim.id : undefined,
        paymentProvider: c2bReceiptToClaim ? 'daraja' : undefined,
        roundingDifference: 0,
        ...(c2bReceiptToClaim ? { c2bTransId: c2bReceiptToClaim.transId } : {}),
      };
    }

    let completedTx;
    try {
      completedTx = await processPayment(selectedMethod, {
        ...details,
        ...b2bCheck.fields,
      });
    } catch (err: any) {
      if (c2bReceiptToClaim) {
        void releaseClaimedC2BReceipt(c2bReceiptToClaim.transId);
      }
      setIsProcessing(false);
      if (err instanceof SaleStockConflictError) {
        setStockConflictState({
          message: err.message,
          conflicts: err.conflicts,
        });
      } else {
        setStockConflictState({
          message: err?.message || 'Checkout blocked due to server validation or stock lock conflict.',
          conflicts: [],
        });
      }
      return;
    }

    if (c2bReceiptToClaim && completedTx) {
      void attachSaleToC2BReceipt(c2bReceiptToClaim.transId, completedTx);
    }

    // Fire subtle celebratory confetti
    safeConfetti({
      particleCount: 50,
      spread: 60,
      origin: { y: 0.7 },
    });

    setIsProcessing(false);
    onClose();
  }, [
    isProcessing,
    stkConfirmedTx,
    hasZeroStock,
    isDemoMode,
    selectedMethod,
    tenderedAmount,
    currentGuardrail.payableAmount,
    currentGuardrail.roundingDifference,
    mpesaPhone,
    mpesaSubMode,
    mpesaQrType,
    tillNumber,
    paybillNumber,
    accountNumber,
    manualMpesaCode,
    cashChange,
    cardLast4,
    cardNetwork,
    cardAuthCode,
    processPayment,
    validateB2BFields,
    onClose,
    activeShift,
    showToast,
    soundFx,
    isSplitValid,
    isSplitBalanced,
    splitRemaining,
    splitRows,
    currentLocation.currency,
    selectedCustomer,
    loyaltySettings.enabled,
    canRedeemLoyalty,
    hasEnoughLoyaltyPoints,
    availableLoyaltyPoints,
    requiredLoyaltyPoints,
    loyaltyRate,
    gatewayStkReceipt,
    gatewayStkRef,
    gatewayStkProvider,
    selectedC2BReceipt,
    availableC2BReceipts,
    claimC2BReceiptForCheckout,
    attachSaleToC2BReceipt,
    releaseClaimedC2BReceipt,
  ]);

  // Modal keyboard shortcuts: Esc to close, F1 Cash, F2 M-Pesa, F3 Card, F4 Store Credit, F5 Split, F6 Loyalty Points, Enter to Complete
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        handleSelectMethod('cash');
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        handleSelectMethod('mpesa');
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        handleSelectMethod('card');
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        handleSelectMethod('store_credit');
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        handleSelectMethod('split');
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        handleSelectMethod('loyalty_points');
        return;
      }
      if (e.key === 'Enter') {
        const isCreditLimitExceeded =
          selectedMethod === 'store_credit' &&
          selectedCustomer &&
          Math.max(0, -((selectedCustomer.storeCreditBalance || 0) - currentGuardrail.payableAmount)) >
            (selectedCustomer.creditLimit || 0);

        const canComplete =
          !isProcessing &&
          !stkConfirmedTx &&
          !hasZeroStock &&
          !!activeShift &&
          activeShift.status === 'open' &&
          (selectedMethod === 'split'
            ? isSplitValid
            : !(selectedMethod === 'cash' && tenderedAmount < currentGuardrail.payableAmount) &&
              !(selectedMethod === 'store_credit' && (!selectedCustomer || !selectedCustomer.isCreditAllowed || isCreditLimitExceeded)) &&
              !(selectedMethod === 'loyalty_points' && (!loyaltySettings.enabled || !canRedeemLoyalty || !selectedCustomer || !hasEnoughLoyaltyPoints)));
        if (canComplete) {
          e.preventDefault();
          handleCompletePayment();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, isProcessing, stkConfirmedTx, hasZeroStock, selectedMethod, tenderedAmount, currentGuardrail.payableAmount, handleCompletePayment, cashPayable, selectedCustomer, isSplitValid, activeShift, loyaltySettings.enabled, canRedeemLoyalty, hasEnoughLoyaltyPoints]);

  return (
    <>
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      id="payment-checkout-modal"
      containerClassName="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      backdropClassName="bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full sm:max-w-3xl"
      backdropInitial={{ opacity: 0 }}
      backdropAnimate={{ opacity: 1, transition: SPRING_ENTER_TRANSITION }}
      backdropExit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
      panelInitial={
        prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 24 }
      }
      panelAnimate={
        prefersReducedMotion
          ? { opacity: 1, transition: { duration: 0.12 } }
          : { opacity: 1, scale: 1, y: 0, transition: MODAL_SPRING_ENTER }
      }
      panelExit={
        prefersReducedMotion
          ? { opacity: 0, transition: { duration: 0.08 } }
          : { opacity: 0, scale: 0.97, y: 18, transition: MODAL_SPRING_EXIT }
      }
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-3xl rounded-t-3xl sm:rounded-2xl shadow-lg overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[94dvh] sm:max-h-[92vh]">
        {/* Mobile Sheet Drag Handle */}
        <div
          className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 mb-0.5 shrink-0"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={onClose}
              className="bg-slate-100 dark:bg-slate-800 min-w-[44px] min-h-[44px] rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors flex items-center justify-center cursor-pointer shrink-0"
              title="Return to Cart"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">Checkout &amp; Payment</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Terminal: {currentLocation.terminalName}</p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium block">
              {currentGuardrail.isCash ? 'Cash Payable (Half-Up)' : 'Total Amount (Exact)'}
            </span>
            <div className="flex items-baseline justify-end gap-1.5">
              <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {currentLocation.currency} {(stkConfirmedTx ? stkConfirmedTx.total : currentGuardrail.payableAmount).toFixed(2)}
              </span>
              {!stkConfirmedTx && currentGuardrail.isCash && currentGuardrail.roundingDifference !== 0 && (
                <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 line-through">
                  {currentLocation.currency} {cartTotal.toFixed(2)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row p-4 sm:p-6 gap-4 sm:gap-6 overflow-y-auto overscroll-contain">
          {/* Payment Method Selector & Inputs (60%) */}
          <div className="flex-1 md:w-[60%] flex flex-col gap-4">
            {(!activeShift || activeShift.status !== 'open') && (
              <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="text-xs text-red-900 dark:text-red-200">
                  <div className="font-bold mb-0.5">Tendering Prohibited · No Active Shift</div>
                  <p className="text-[11px] leading-relaxed text-red-800 dark:text-red-300">
                    Transactions cannot be settled or tendered without an active till shift. Please open a shift session with an opening float declaration to trade.
                  </p>
                </div>
              </div>
            )}

            {isDemoMode && (
              <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 rounded-xl p-3.5 flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 dark:text-amber-100">
                  <div className="font-semibold text-amber-900 dark:text-amber-200 mb-0.5">
                    Demo Sandbox Simulator <span className="text-amber-700 dark:text-amber-400 font-normal">· Isolated Mode</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                    Operating strictly in sandbox mode for both M-Pesa payments and KRA eTIMS. Transactions simulate instant approval without billing live accounts or altering production inventory.
                  </p>
                </div>
              </div>
            )}

            {/* Customer Assignment Strip */}
            <div className="py-2.5 px-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                    selectedCustomer ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {selectedCustomer ? (
                    selectedCustomer.name.slice(0, 2).toUpperCase()
                  ) : (
                    <User className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {selectedCustomer ? selectedCustomer.name : 'Walk-in Customer'}
                    </span>
                    {selectedCustomer?.phone && (
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        · {maskPhoneNumber(selectedCustomer.phone)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {selectedCustomer ? (
                      <>
                        <span className="text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1">
                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                          {selectedCustomer.loyaltyPoints || 0} pts
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono font-semibold ${
                            (selectedCustomer.storeCreditBalance || 0) < 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {(selectedCustomer.storeCreditBalance || 0) < 0
                            ? `Tab: -${currentLocation.currency} ${Math.abs(selectedCustomer.storeCreditBalance || 0).toFixed(0)}`
                            : `Credit: +${currentLocation.currency} ${(selectedCustomer.storeCreditBalance || 0).toFixed(0)}`}
                        </span>
                      </>
                    ) : (
                      <span>Unassigned sale (no points or store credit)</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCustomerSelectOpen(true)}
                  className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg transition cursor-pointer whitespace-nowrap"
                >
                  {selectedCustomer ? 'Change' : '+ Assign'}
                </button>
                {selectedCustomer && (
                  <button
                    type="button"
                    onClick={() => setSelectedCustomer(null)}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
                    title="Remove customer assignment"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Inline B2B Buyer KRA PIN Toggle (for Tax Invoice & Input VAT) */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
              <button
                id="checkout-b2b-toggle-btn"
                type="button"
                aria-expanded={isB2BTaxInvoice}
                onClick={() => {
                  setIsB2BTaxInvoice((prev) => !prev);
                  setB2BPinError(null);
                }}
                className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Building2
                    className={`w-4 h-4 shrink-0 ${
                      buyerKraPin.trim()
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    B2B Tax Invoice (Buyer KRA PIN)
                  </span>
                </span>
                <span
                  className={`text-[11px] font-mono tabular-nums shrink-0 ${
                    b2bPinError
                      ? 'text-rose-600 dark:text-rose-400 font-semibold'
                      : buyerKraPin.trim()
                      ? 'text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {b2bPinError
                    ? 'Invalid PIN'
                    : buyerKraPin.trim()
                    ? buyerKraPin.trim().toUpperCase()
                    : isB2BTaxInvoice
                    ? 'Hide'
                    : 'Optional'}
                </span>
              </button>

              {isB2BTaxInvoice && (
                <div className="px-3 pb-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/50">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="checkout-buyer-kra-pin-input"
                        className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        Buyer KRA PIN
                      </label>
                      <input
                        id="checkout-buyer-kra-pin-input"
                        type="text"
                        maxLength={11}
                        value={buyerKraPin}
                        onChange={(e) => {
                          const next = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                          setBuyerKraPin(next);
                          setB2BPinError(null);
                          if (
                            normalizeKraPinKey(next) !==
                            normalizeKraPinKey(buyerKraVerification?.pin)
                          ) {
                            setBuyerKraVerification(undefined);
                          }
                        }}
                        placeholder="e.g. P051234567X"
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono uppercase tabular-nums text-base sm:text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="checkout-buyer-legal-name-input"
                        className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        Business / Legal Name (Optional)
                      </label>
                      <input
                        id="checkout-buyer-legal-name-input"
                        type="text"
                        maxLength={120}
                        value={buyerLegalName}
                        onChange={(e) => setBuyerLegalName(e.target.value)}
                        placeholder="e.g. Savanna Retailers Ltd"
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <KraPinVerificationControl
                    pin={buyerKraPin}
                    record={buyerKraVerification}
                    isVerifying={isVerifyingBuyerPin}
                    compact
                    onVerify={() => {
                      const check = validateKraPinStrict(buyerKraPin, {
                        required: true,
                        allowPlaceholderInSandbox: false,
                      });
                      if (!check.isValid || !check.normalized) return;
                      setIsVerifyingBuyerPin(true);
                      void verifyKraPinWithKra({
                        taxPin: check.normalized,
                        businessId: currentBusiness?.id,
                        subjectType: 'customer',
                        allowPlaceholderInSandbox: false,
                      })
                        .then(({ response, record }) => {
                          if (record) setBuyerKraVerification(record);
                          if (response.status === 'verified' && response.taxpayerName && !buyerLegalName.trim()) {
                            setBuyerLegalName(response.taxpayerName);
                          }
                          showToast(
                            response.message,
                            response.status === 'verified'
                              ? 'success'
                              : response.status === 'invalid'
                              ? 'error'
                              : 'info'
                          );
                        })
                        .finally(() => setIsVerifyingBuyerPin(false));
                    }}
                  />

                  {b2bPinError && (
                    <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                      {b2bPinError}
                    </p>
                  )}

                  {selectedCustomer &&
                    buyerKraPin.trim() &&
                    buyerKraPin.trim().toUpperCase() !== (selectedCustomer.kraPin || '').toUpperCase() && (
                      <label className="flex items-center gap-2 min-h-[36px] text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={saveBuyerPinToCustomer}
                          onChange={(e) => setSaveBuyerPinToCustomer(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Save Buyer KRA PIN to {selectedCustomer.name}'s profile</span>
                      </label>
                    )}
                </div>
              )}
            </div>

            {/* Disciplined 60-30-10 Tender Switcher Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
              <button
                type="button"
                onClick={() => handleSelectMethod('mpesa')}
                title="M-Pesa (F2)"
                className={`min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  selectedMethod === 'mpesa'
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>M-PESA</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMethod('cash')}
                title="Cash (F1)"
                className={`min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  selectedMethod === 'cash'
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Banknote className="w-3.5 h-3.5 shrink-0" />
                <span>Cash</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMethod('card')}
                title="Card (F3)"
                className={`min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  selectedMethod === 'card'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                <span>Card</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMethod('split')}
                title="Split Payment (F5)"
                className={`min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  selectedMethod === 'split'
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <GitFork className="w-3.5 h-3.5 rotate-90 shrink-0" />
                <span>Split</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMethod('store_credit')}
                title="Store Credit / Daftari Tab (F4)"
                className={`min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  selectedMethod === 'store_credit'
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Wallet className="w-3.5 h-3.5 shrink-0" />
                <span>Store Credit</span>
                {!canUseStoreCredit && <Lock className="w-3 h-3 opacity-75 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => handleSelectMethod('loyalty_points')}
                title="Redeem Loyalty Points (F6)"
                className={`min-h-[44px] px-3.5 py-2 rounded-lg border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  selectedMethod === 'loyalty_points'
                    ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Award className="w-3.5 h-3.5 shrink-0" />
                <span>Loyalty Pts</span>
                {(!canUseStoreCredit || !canRedeemLoyalty) && <Lock className="w-3 h-3 opacity-75 shrink-0" />}
              </button>
            </div>

            {/* Sub-panels according to selected method */}
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex-1 flex flex-col justify-between">
              {/* M-PESA Panel */}
              {selectedMethod === 'mpesa' && (
                <div className="space-y-3.5">
                  {/* Sub-mode Switcher & Customer Display Button */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div className="flex bg-slate-200/80 dark:bg-slate-800 p-1 rounded-lg">
                      <button
                        type="button"
                        disabled={Boolean(stkConfirmedTx)}
                        onClick={() => {
                          if (!stkConfirmedTx) setMpesaSubMode('qr');
                        }}
                        className={`min-h-[44px] px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${
                          mpesaSubMode === 'qr'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <QrCode className="w-3.5 h-3.5 shrink-0" />
                        <span>Dynamic QR Scan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMpesaSubMode('stk')}
                        className={`min-h-[44px] px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                          mpesaSubMode === 'stk'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5 shrink-0" />
                        <span>STK Express Push</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsCustomerQrModalOpen(true)}
                      className="min-h-[44px] px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      title="Open dedicated customer-facing display"
                    >
                      <Maximize2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>Customer Screen</span>
                    </button>
                  </div>

                  {/* Live Incoming Branch Till/Paybill Receipts */}
                  {!isDemoMode && availableC2BReceipts.length > 0 && (
                    <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Radio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            Incoming Till &amp; Paybill Payments ({availableC2BReceipts.length})
                          </span>
                          {c2bStreamStatus === 'connected' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              Live
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void refreshC2BInbox()}
                          className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Refresh</span>
                        </button>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {availableC2BReceipts.slice(0, 4).map((rec) => {
                          const isSelected = selectedC2BReceipt?.transId === rec.transId;
                          const isPartial = rec.transAmount < cartTotal - 0.5;
                          const diff = Math.abs(rec.transAmount - cartTotal);
                          return (
                            <div
                              key={rec.transId}
                              className="py-2 first:pt-0.5 last:pb-0.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                                    {currentLocation.currency} {rec.transAmount.toFixed(2)}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                  <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                                    {rec.transId}
                                  </span>
                                  {rec.payerDisplayName && (
                                    <>
                                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                      <span className="text-slate-700 dark:text-slate-300 truncate max-w-[140px]">
                                        {rec.payerDisplayName}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                                  {rec.payerPhoneMasked && (
                                    <span className="font-mono tabular-nums">{rec.payerPhoneMasked}</span>
                                  )}
                                  {rec.billRefNumber && (
                                    <>
                                      {rec.payerPhoneMasked && <span aria-hidden="true">·</span>}
                                      <span className="font-mono">{rec.billRefNumber}</span>
                                    </>
                                  )}
                                  {isPartial && (
                                    <span className="text-amber-700 dark:text-amber-400 font-medium">
                                      · Short by {currentLocation.currency} {diff.toFixed(2)}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {isSelected ? (
                                  <>
                                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                      Selected ✓
                                    </span>
                                    {isPartial && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const mpesaAmt = Number(rec.transAmount.toFixed(2));
                                          const remAmt = Number(Math.max(0, cartTotal - mpesaAmt).toFixed(2));
                                          setSelectedMethod('split');
                                          setSplitRows([
                                            {
                                              id: 'split-c2b-1',
                                              method: 'mpesa',
                                              amount: mpesaAmt.toString(),
                                              mpesaCode: rec.transId,
                                            },
                                            {
                                              id: 'split-cash-2',
                                              method: 'cash',
                                              amount: remAmt.toString(),
                                              cashTendered: remAmt.toString(),
                                            },
                                          ]);
                                        }}
                                        className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                                      >
                                        Split Remaining
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedC2BReceipt(null);
                                        if (manualMpesaCode.trim().toUpperCase() === rec.transId) {
                                          setManualMpesaCode('');
                                        }
                                      }}
                                      className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                                    >
                                      Clear
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    {isPartial && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedC2BReceipt(rec);
                                          const mpesaAmt = Number(rec.transAmount.toFixed(2));
                                          const remAmt = Number(Math.max(0, cartTotal - mpesaAmt).toFixed(2));
                                          setSelectedMethod('split');
                                          setSplitRows([
                                            {
                                              id: 'split-c2b-1',
                                              method: 'mpesa',
                                              amount: mpesaAmt.toString(),
                                              mpesaCode: rec.transId,
                                            },
                                            {
                                              id: 'split-cash-2',
                                              method: 'cash',
                                              amount: remAmt.toString(),
                                              cashTendered: remAmt.toString(),
                                            },
                                          ]);
                                        }}
                                        className="px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                                      >
                                        Split
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedC2BReceipt(rec);
                                        setMpesaSubMode('qr');
                                        setManualMpesaCode(rec.transId);
                                      }}
                                      className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition cursor-pointer whitespace-nowrap"
                                    >
                                      Apply Code
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* SUB-VIEW 1: MANUAL M-PESA & DYNAMIC QR / STICKER */}
                  {mpesaSubMode === 'qr' ? (
                    <div className="space-y-3">
                      {/* Owner-Locked Manual M-Pesa Credentials */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-semibold">
                            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span>
                              {resolvedManualMpesa.source === 'branch_override'
                                ? `${currentLocation.name} Override`
                                : resolvedManualMpesa.source === 'store_default'
                                ? 'Store Default'
                                : 'Manual M-Pesa'}
                            </span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              Locked by Business Owner
                            </span>
                          </div>

                          {canManageManualMpesa && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                openBusinessSettings('settlement');
                              }}
                              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              Manage in Settings
                            </button>
                          )}
                        </div>

                        {hasManualDestinationNumber ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                            {mpesaQrType === 'buy_goods' ? (
                              <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-500 dark:text-slate-400 font-medium">
                                  Buy Goods Till
                                </span>
                                <span className="font-mono tabular-nums font-bold text-sm text-emerald-700 dark:text-emerald-400">
                                  {tillNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(tillNumber);
                                    setCopiedCredKey('till');
                                    setTimeout(() => setCopiedCredKey(null), 1800);
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                  {copiedCredKey === 'till' ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedCredKey === 'till' ? 'Copied' : 'Copy'}</span>
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-3 text-xs">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-slate-500 dark:text-slate-400 font-medium">Paybill</span>
                                  <span className="font-mono tabular-nums font-bold text-sm text-emerald-700 dark:text-emerald-400">
                                    {paybillNumber}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(paybillNumber);
                                      setCopiedCredKey('paybill');
                                      setTimeout(() => setCopiedCredKey(null), 1800);
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                  >
                                    {copiedCredKey === 'paybill' ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>{copiedCredKey === 'paybill' ? 'Copied' : 'Copy'}</span>
                                  </button>
                                </div>
                                {accountNumber && (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-slate-500 dark:text-slate-400 font-medium">Account</span>
                                    <span className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100">
                                      {accountNumber}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                              {currentLocation.currency} {cartTotal.toFixed(2)}
                            </span>
                          </div>
                        ) : (
                          <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                            <span>
                              No manual Till or Paybill number configured yet. Ask the Business Owner to save details in Settings → Payment &amp; Settlement.
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Dynamic QR Card (when owner-saved Till/Paybill number exists) */}
                      {hasManualDestinationNumber && (
                        <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-xl p-3.5 flex flex-col sm:flex-row items-center gap-4">
                          {/* Dynamic QR Code Canvas */}
                          <div className="relative shrink-0 w-36 h-36 bg-white rounded-xl border border-emerald-200 dark:border-emerald-800 flex items-center justify-center p-1 overflow-hidden">
                            {isGeneratingInlineQr || !inlineQrUrl ? (
                              <div className="flex flex-col items-center gap-1 text-emerald-700">
                                <Loader2 className="w-6 h-6 animate-spin" />
                                <span className="text-[10px] font-bold">Creating QR...</span>
                              </div>
                            ) : (
                              <img
                                src={inlineQrUrl}
                                alt="M-Pesa QR Code"
                                className="w-full h-full object-contain rounded-lg"
                              />
                            )}
                          </div>

                          {/* QR Details and Scan Prompt */}
                          <div className="flex-1 text-left space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                Dynamic Pre-Filled QR
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                {mpesaQrType === 'buy_goods' ? `Till ${tillNumber}` : `PB ${paybillNumber}`}
                              </span>
                            </div>

                            <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 tracking-tight">
                              {currentLocation.currency} {cartTotal.toFixed(2)}
                            </div>

                            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                              Customer scans with phone camera or M-Pesa App. Amount and destination pre-fill automatically.
                            </p>

                            <div className="pt-1 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setIsCustomerQrModalOpen(true)}
                                className="min-h-[38px] text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Expand Customer Display</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const payload = mpesaQrType === 'buy_goods'
                                    ? `BG|${tillNumber.trim()}|${cartTotal.toFixed(2)}|${currentBusiness?.name || currentLocation.name}`
                                    : `PB|${paybillNumber.trim()}|${accountNumber.trim()}|${cartTotal.toFixed(2)}|${currentBusiness?.name || currentLocation.name}`;
                                  navigator.clipboard.writeText(payload);
                                  setIsCopiedQrPayload(true);
                                  setTimeout(() => setIsCopiedQrPayload(false), 2000);
                                }}
                                className="min-h-[38px] text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                title="Copy raw QR payload text"
                              >
                                {isCopiedQrPayload ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                                    <span>Copy Payload</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Official Safaricom Sticker Inline Card + Enlarge Trigger */}
                      {manualStickerUrl && (
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-center gap-3.5">
                          <button
                            type="button"
                            onClick={() => setIsStickerLightboxOpen(true)}
                            className="shrink-0 w-28 h-24 bg-white rounded-lg border border-slate-200 p-1.5 flex items-center justify-center overflow-hidden hover:border-emerald-500 transition cursor-pointer"
                            title="Click to enlarge Safaricom payment sticker"
                          >
                            {manualStickerAsset.src && !manualStickerAsset.cdnFailed ? (
                              <img
                                src={manualStickerAsset.src}
                                alt="Safaricom Payment Sticker"
                                referrerPolicy="no-referrer"
                                onError={manualStickerAsset.handleImageError}
                                className="max-w-full max-h-full object-contain rounded"
                              />
                            ) : (
                              <QrCode className="w-7 h-7 text-emerald-600" />
                            )}
                          </button>

                          <div className="flex-1 min-w-0 text-left space-y-1">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Official Safaricom Payment Sticker
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                              {manualStickerAsset.cdnFailed
                                ? 'Sticker image queued offline · Till/Paybill details shown inside enlarged view.'
                                : 'Show the enlarged merchant sticker at the counter so customers can scan directly with M-Pesa.'}
                            </p>
                            <div className="pt-1">
                              <button
                                type="button"
                                id="checkout-enlarge-mpesa-sticker-btn"
                                onClick={() => setIsStickerLightboxOpen(true)}
                                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition cursor-pointer"
                              >
                                <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Enlarge Safaricom Sticker</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Optional Manual M-Pesa SMS Receipt Entry */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="text-left">
                          <label
                            htmlFor="manual-mpesa-code-input"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                          >
                            M-Pesa Confirmation Code (Optional)
                          </label>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Enter SMS receipt code after customer pays by QR/Till/Sticker, or leave blank.
                          </p>
                        </div>
                        <input
                          id="manual-mpesa-code-input"
                          type="text"
                          value={manualMpesaCode}
                          onChange={(e) => setManualMpesaCode(e.target.value.toUpperCase())}
                          placeholder="e.g. UA91X04Q2Z"
                          maxLength={16}
                          className="w-full sm:w-44 min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono uppercase tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-base sm:text-xs focus:outline-hidden focus:border-emerald-500"
                        />
                      </div>
                    </div>
                  ) : (
                    /* SUB-VIEW 2: STK PUSH */
                    <div className="space-y-3">
                      <div className="flex justify-between items-center gap-2">
                        <div className="flex items-center gap-2">
                          <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">
                            M-Pesa Express · STK Push
                          </h4>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {isDemoMode
                            ? `Sandbox${tillNumber ? ` · Till ${tillNumber}` : ''}`
                            : (gatewayStkProvider || effectiveActiveStkProvider) === 'intasend' &&
                              effectiveIntaSendConfig
                            ? `IntaSend ${
                                effectiveIntaSendConfig.environment === 'production' ? 'Live' : 'Sandbox'
                              }`
                            : effectiveDarajaConfig
                            ? `${effectiveDarajaConfig.environment === 'production' ? 'Daraja Live' : 'Daraja Sandbox'} · ${
                                effectiveDarajaConfig.transactionType === 'CustomerPayBillOnline' ? 'Paybill' : 'Till'
                              } ${effectiveDarajaConfig.partyB || effectiveDarajaConfig.shortCode}`
                            : tillNumber
                            ? `Till ${tillNumber}`
                            : paybillNumber
                            ? `Paybill ${paybillNumber}`
                            : 'Gateway Required'}
                        </div>
                      </div>

                      {canCashierSwitchGateway && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2">
                          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Prompt Gateway
                          </span>
                          <div className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 w-full sm:w-auto sm:min-w-[240px]">
                            <button
                              type="button"
                              disabled={
                                isSendingMpesaPrompt ||
                                mpesaPromptSent ||
                                Boolean(stkConfirmedTx)
                              }
                              onClick={() => setSelectedStkProvider('daraja')}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed ${
                                effectiveActiveStkProvider === 'daraja'
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              Safaricom Daraja
                            </button>
                            <button
                              type="button"
                              disabled={
                                isSendingMpesaPrompt ||
                                mpesaPromptSent ||
                                Boolean(stkConfirmedTx)
                              }
                              onClick={() => setSelectedStkProvider('intasend')}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed ${
                                effectiveActiveStkProvider === 'intasend'
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              IntaSend
                            </button>
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Customer Mobile Number
                        </label>
                        <HardenedKenyanPhoneInput
                          id="pos-mpesa-phone-input"
                          value={mpesaPhone}
                          onChange={(formatted) => {
                            const localDisplay = formatted.replace(/^\+254\s*/, '');
                            setMpesaPhone(localDisplay);
                            if (!stkConfirmedTx) {
                              setMpesaPromptSent(false);
                              setGatewayStkStatus('idle');
                              setGatewayStkError(null);
                              setStkStartedAtMs(null);
                              setStkElapsedMs(0);
                            }
                          }}
                          showValidationBanner={true}
                        />
                      </div>

                      {!isDemoMode && !isAnyStkGatewayVerified && (
                        <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 rounded-lg space-y-2 text-xs text-amber-950 dark:text-amber-100">
                          <div className="flex items-start gap-2">
                            <Smartphone className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <div className="font-bold">M-Pesa STK Gateway Not Configured</div>
                              <p className="text-[11px] text-amber-800 dark:text-amber-200 leading-snug">
                                Direct M-Pesa STK Push is disabled until this store or branch links verified Safaricom Daraja or IntaSend API credentials. Dynamic QR Scan and Cash remain active.
                              </p>
                            </div>
                          </div>
                          {canConfigureSettlement && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                openBusinessSettings('settlement');
                              }}
                              className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/50 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 font-semibold text-[11px] transition cursor-pointer"
                            >
                              Configure M-Pesa Gateway
                            </button>
                          )}
                        </div>
                      )}

                      {!isDemoMode && isAnyStkGatewayVerified && (() => {
                        const displayProvider = gatewayStkProvider || effectiveActiveStkProvider;
                        if (displayProvider === 'intasend' && effectiveIntaSendConfig) {
                          return (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
                              <span className="flex items-center gap-1.5">
                                <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span>
                                  IntaSend STK{' '}
                                  <strong className="text-slate-900 dark:text-slate-100">
                                    {effectiveIntaSendConfig.environment === 'production' ? 'Live' : 'Sandbox'}
                                  </strong>
                                  {' · '}
                                  <span className="font-mono text-slate-500 dark:text-slate-400">
                                    Merchant Wallet
                                  </span>
                                </span>
                              </span>
                              <span className="text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                                {isUsingBranchIntaSendOverride ? 'Branch Override' : 'Store Default'}
                              </span>
                            </div>
                          );
                        }
                        if (effectiveDarajaConfig) {
                          return (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
                              <span className="flex items-center gap-1.5">
                                <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span>
                                  Safaricom Daraja{' '}
                                  <strong className="text-slate-900 dark:text-slate-100">
                                    {effectiveDarajaConfig.environment === 'production' ? 'Live' : 'Sandbox'}
                                  </strong>
                                  {' · '}
                                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                    {effectiveDarajaConfig.transactionType === 'CustomerPayBillOnline' ? 'Paybill' : 'Till'}{' '}
                                    {effectiveDarajaConfig.partyB || effectiveDarajaConfig.shortCode}
                                  </span>
                                </span>
                              </span>
                              <span className="text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                                {isUsingBranchDarajaOverride ? 'Branch Override' : 'Store Default'}
                              </span>
                            </div>
                          );
                        }
                        return null;
                      })()}

                      {/* Animated STK Dispatch -> 90s Countdown Ring -> Morph Check -> Slide-Up Receipt Preview */}
                      {(() => {
                        const showStkTransition =
                          isSendingMpesaPrompt ||
                          mpesaPromptSent ||
                          Boolean(stkConfirmedTx) ||
                          gatewayStkStatus === 'failed';

                        const activeGatewayLabel =
                          (gatewayStkProvider || effectiveActiveStkProvider) === 'intasend'
                            ? 'IntaSend'
                            : 'Safaricom Daraja';

                        if (!showStkTransition) {
                          return (
                            <button
                              type="button"
                              onClick={handleMpesaStkPush}
                              disabled={isSendingMpesaPrompt || (!isDemoMode && !isAnyStkGatewayVerified)}
                              className="w-full min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 rounded-lg text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Zap className="w-3.5 h-3.5" />
                              <span>
                                {isDemoMode
                                  ? 'Trigger Sandbox STK Push'
                                  : `Send STK Push via ${activeGatewayLabel}`}{' '}
                                ({currentLocation.currency} {cartTotal.toFixed(2)})
                              </span>
                            </button>
                          );
                        }

                        const remainingSeconds = Math.max(
                          0,
                          Math.ceil((STK_POLL_WINDOW_MS - stkElapsedMs) / 1000)
                        );
                        const countdownProgress = Math.max(
                          0,
                          Math.min(1, 1 - stkElapsedMs / STK_POLL_WINDOW_MS)
                        );

                        const ringPhase: MpesaCheckoutPhase = stkConfirmedTx
                          ? 'confirmed'
                          : isSendingMpesaPrompt
                          ? 'dispatching'
                          : gatewayStkStatus === 'failed'
                          ? 'error'
                          : gatewayStkStatus === 'verified'
                          ? 'committing'
                          : 'awaiting_pin';

                        const displayAmount = stkConfirmedTx ? stkConfirmedTx.total : cartTotal;
                        const confirmedCode =
                          stkConfirmedTx?.paymentDetails?.mpesaCode ||
                          gatewayStkReceipt ||
                          gatewayStkRef ||
                          undefined;

                        return (
                          <div className="space-y-3">
                            <MpesaProgressMorphRing
                              phase={ringPhase}
                              progress={
                                ringPhase === 'confirmed'
                                  ? 1
                                  : ringPhase === 'awaiting_pin'
                                  ? countdownProgress
                                  : 0.65
                              }
                              remainingSeconds={ringPhase === 'awaiting_pin' ? remainingSeconds : undefined}
                              title={
                                ringPhase === 'confirmed'
                                  ? `M-Pesa Confirmed${confirmedCode ? ` · ${confirmedCode}` : ''}`
                                  : ringPhase === 'dispatching'
                                  ? isDemoMode
                                    ? 'Dispatching Sandbox STK Prompt...'
                                    : `Sending STK Push via ${activeGatewayLabel}...`
                                  : ringPhase === 'committing'
                                  ? 'Payment Verified · Committing Sale...'
                                  : ringPhase === 'error'
                                  ? 'STK Push Not Completed'
                                  : isDemoMode
                                  ? `Sandbox STK Prompt Active (+254 ${mpesaPhone})`
                                  : `Awaiting Customer M-Pesa PIN (+254 ${mpesaPhone})`
                              }
                              subtitle={
                                ringPhase === 'confirmed'
                                  ? 'Payment verified and inventory updated atomically.'
                                  : ringPhase === 'dispatching'
                                  ? `Sending prompt for ${currentLocation.currency} ${cartTotal.toFixed(2)} to +254 ${mpesaPhone}`
                                  : ringPhase === 'error'
                                  ? gatewayStkError || 'The customer declined, cancelled, or the 90s prompt window elapsed.'
                                  : isDemoMode
                                  ? 'Tap Simulate PIN Confirmed or Complete Sale below to preview the confirmation receipt.'
                                  : `Auto-checking ${activeGatewayLabel} STK status every 3s while customer enters their PIN.`
                              }
                              amountLabel={`${currentLocation.currency} ${displayAmount.toFixed(2)}`}
                              receiptCode={ringPhase === 'confirmed' ? confirmedCode : undefined}
                              referenceLabel={
                                ringPhase === 'confirmed'
                                  ? `+254 ${mpesaPhone}`
                                  : gatewayStkRef
                                  ? `Ref ${gatewayStkRef}`
                                  : undefined
                              }
                              primaryAction={
                                ringPhase === 'awaiting_pin'
                                  ? isDemoMode
                                    ? {
                                        label: 'Simulate PIN Confirmed',
                                        onClick: () => {
                                          const simCode = `UA${Math.floor(10 + Math.random() * 89)}SIM${Math.floor(100 + Math.random() * 899)}K`;
                                          void finalizeConfirmedStkTransaction(
                                            gatewayStkRef || `SIM-${Date.now().toString().slice(-6)}`,
                                            simCode,
                                            'daraja'
                                          );
                                        },
                                      }
                                    : gatewayStkRef
                                    ? {
                                        label: isVerifyingStk ? 'Checking...' : 'Verify Now',
                                        onClick: () => {
                                          void handleVerifyStkStatus();
                                        },
                                        disabled: isVerifyingStk,
                                        loading: isVerifyingStk,
                                      }
                                    : undefined
                                  : ringPhase === 'error'
                                  ? {
                                      label: 'Resend STK Prompt',
                                      onClick: () => {
                                        void handleMpesaStkPush();
                                      },
                                      disabled: !isDemoMode && !isAnyStkGatewayVerified,
                                    }
                                  : undefined
                              }
                              secondaryAction={
                                ringPhase === 'error' && !isDemoMode && gatewayStkRef
                                  ? {
                                      label: isVerifyingStk ? 'Checking...' : 'Check Status',
                                      onClick: () => {
                                        void handleVerifyStkStatus();
                                      },
                                      disabled: isVerifyingStk,
                                    }
                                  : ringPhase === 'awaiting_pin'
                                  ? {
                                      label: 'Reset',
                                      onClick: () => {
                                        setMpesaPromptSent(false);
                                        setGatewayStkStatus('idle');
                                        setGatewayStkError(null);
                                        setStkStartedAtMs(null);
                                        setStkElapsedMs(0);
                                      },
                                    }
                                  : undefined
                              }
                            />

                            <AnimatePresence>
                              {ringPhase === 'confirmed' && stkConfirmedTx && (
                                <CompactReceiptPreviewSheet
                                  key={stkConfirmedTx.id}
                                  transaction={stkConfirmedTx}
                                  currency={currentLocation.currency}
                                  mpesaCode={confirmedCode}
                                  payerLabel={`+254 ${mpesaPhone}`}
                                  onOpenFullReceipt={() => {
                                    const tx = stkConfirmedTx;
                                    onClose();
                                    setActiveReceipt(tx);
                                  }}
                                  onPrintReceipt={() => {
                                    const tx = stkConfirmedTx;
                                    onClose();
                                    openReceiptAndPrint(tx);
                                  }}
                                  onDone={onClose}
                                />
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })()}

                      {!stkConfirmedTx && (
                        <div className="p-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 rounded-lg flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            {isDemoMode
                              ? 'Sandbox Mode Active: No actual M-Pesa deduction will occur on Safaricom lines.'
                              : 'The customer will enter their 4-digit secret M-Pesa PIN on their phone.'}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Cash Panel */}
              {selectedMethod === 'cash' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h4 className="font-bold text-xs text-slate-800">Cash Received at Register</h4>
                    <span className="text-[10px] text-slate-400">Open Drawer on Complete</span>
                  </div>

                  {/* Cash Cents Guardrail Banner */}
                  {currentGuardrail.hasCents && (
                    <div className="p-3 bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 rounded-xl text-left space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-black text-amber-900 dark:text-amber-200">
                        <span className="flex items-center gap-1.5">
                          <Banknote className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                          <span>Cash Cents Guardrail: Standard Half-Up</span>
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-200/70 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                          {currentGuardrail.roundingDifference >= 0 ? '+' : ''}
                          {currentGuardrail.roundingDifference.toFixed(2)} {currentLocation.currency}
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
                        Where the total involves cents and cash is paid, Standard Half-Up Rounding applies: <strong>0.50 and above goes up to KES 1</strong>, below 0.50 goes down to KES 0.
                      </p>
                      <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex justify-between pt-1 border-t border-amber-200/80 dark:border-amber-900/60">
                        <span>Exact Cart Total:</span>
                        <span className="font-mono text-slate-600 dark:text-slate-400">{currentLocation.currency} {cartTotal.toFixed(2)}</span>
                      </div>
                      <div className="text-[11px] font-black text-amber-950 dark:text-amber-100 flex justify-between">
                        <span>Adjusted Cash Payable:</span>
                        <span className="font-mono text-sm text-emerald-800 dark:text-emerald-400">{currentLocation.currency} {currentGuardrail.payableAmount.toFixed(2)}</span>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Amount Tendered ({currentLocation.currency})
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={cashTendered}
                      onChange={(e) => setCashTendered(e.target.value)}
                      className="w-full min-h-[48px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono tabular-nums font-black text-slate-800 dark:text-slate-100 rounded-xl px-3.5 py-2.5 text-xl sm:text-lg focus:outline-hidden focus:border-blue-600"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1.5">
                        Exact &amp; Round-Up Targets
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {quickCashOptions.map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setCashTendered(amt.toString())}
                            className={`min-h-[44px] px-3.5 py-2 rounded-lg font-mono tabular-nums font-bold text-xs transition-all duration-150 active:scale-[0.98] border cursor-pointer whitespace-nowrap ${
                              tenderedAmount === amt
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {amt === currentGuardrail.payableAmount ? `Exact (${amt})` : `${currentLocation.currency} ${amt}`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1.5">
                        Quick {currentLocation.currency} Note Keys (Tap to Add)
                      </span>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {[50, 100, 200, 500, 1000].map((note) => (
                          <button
                            key={note}
                            type="button"
                            onClick={() => {
                              const current = parseFloat(cashTendered) || 0;
                              const base = current === cashPayable ? 0 : current;
                              setCashTendered((base + note).toString());
                            }}
                            className="min-h-[44px] px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono tabular-nums font-bold text-xs transition active:scale-[0.97] cursor-pointer whitespace-nowrap"
                          >
                            +{note}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setCashTendered(cashPayable.toString())}
                          className="min-h-[44px] px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs transition cursor-pointer whitespace-nowrap"
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Change Output */}
                  <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg flex justify-between items-center">
                    <span className="text-xs font-bold text-blue-900 dark:text-blue-200">Change Due Customer:</span>
                    <span className="text-base font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400">
                      {currentLocation.currency} {cashChange.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              {/* External Bank PDQ Card Panel */}
              {selectedMethod === 'card' && (
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h4 className="font-bold text-xs text-slate-800 dark:text-slate-100">External Bank PDQ Terminal</h4>
                    <span className="text-[11px] text-purple-700 dark:text-purple-400 font-medium">
                      Contactless · EMV · Chip &amp; PIN
                    </span>
                  </div>

                  {/* Electronic Guardrail for Card */}
                  {currentGuardrail.hasCents && (
                    <div className="p-2.5 bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/70 rounded-lg flex items-center justify-between text-xs text-purple-900 dark:text-purple-200">
                      <div className="flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                        <span>Electronic Payment Guardrail: Exact amount charged.</span>
                      </div>
                      <span className="font-mono font-black text-purple-800 dark:text-purple-300 tabular-nums">
                        {currentLocation.currency} {cartTotal.toFixed(2)}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Card Network
                      </label>
                      <select
                        value={cardNetwork}
                        onChange={(e) => setCardNetwork(e.target.value)}
                        className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-100 rounded-lg px-3 py-2 text-base sm:text-xs focus:outline-hidden focus:border-blue-600"
                      >
                        <option value="Visa">Visa</option>
                        <option value="Mastercard">Mastercard</option>
                        <option value="Amex">American Express</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Card Last 4 Digits (Optional)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={cardLast4}
                        onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="e.g. 4821"
                        className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono tabular-nums font-bold text-slate-800 dark:text-slate-100 rounded-lg px-3 py-2 text-base sm:text-xs focus:outline-hidden focus:border-blue-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        PDQ Auth / RRN Code (Optional)
                      </label>
                      <input
                        type="text"
                        maxLength={24}
                        value={cardAuthCode}
                        onChange={(e) => setCardAuthCode(e.target.value.toUpperCase())}
                        placeholder="e.g. APP123456"
                        className="w-full min-h-[44px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono uppercase tabular-nums font-bold text-slate-800 dark:text-slate-100 rounded-lg px-3 py-2 text-base sm:text-xs focus:outline-hidden focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <CreditCard className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        Standalone PDQ Terminal Reconciliation
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                        Process <span className="font-mono font-semibold tabular-nums">{currentLocation.currency} {cartTotal.toFixed(2)}</span> on your physical bank PDQ machine (KCB, Equity, Absa, DPO, etc.), then click Complete Sale — optionally enter the last 4 digits or approval code above for slip reconciliation.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Store Credit / Daftari Tab Panel */}
              {selectedMethod === 'store_credit' && (
                <div className="space-y-3.5">
                  <div className="flex justify-between items-center">
                    <h4 className="font-bold text-xs text-slate-800">Store Credit · Daftari Tab</h4>
                    <span className="text-[11px] text-indigo-700 font-medium">
                      Customer Ledger Account
                    </span>
                  </div>

                  {!selectedCustomer ? (
                    <div className="text-center py-6 bg-white border border-dashed border-slate-300 rounded-xl space-y-2 p-4">
                      <User className="w-8 h-8 text-slate-300 mx-auto" />
                      <div className="text-xs font-bold text-slate-700">No Customer Assigned</div>
                      <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
                        Sales charged to store credit require an active customer profile. Please assign or register a customer.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsCustomerSelectOpen(true)}
                        className="min-h-[44px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-xl transition cursor-pointer"
                      >
                        + Assign Customer Profile
                      </button>
                    </div>
                  ) : !selectedCustomer.isCreditAllowed ? (
                    <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-1.5 text-xs text-red-900">
                      <div className="flex items-center gap-2 font-bold text-red-700">
                        <AlertCircle className="w-4 h-4" />
                        <span>Store Credit Not Authorized</span>
                      </div>
                      <p className="text-[11px] text-red-700">
                        "{selectedCustomer.name}" is currently set to Cash / Digital Only. Enable credit authorization in their customer profile to tender tab sales.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3 py-2.5 border-y border-slate-200 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-500 block font-medium">
                            Approved Credit Limit
                          </span>
                          <span className="font-bold text-slate-900 font-mono tabular-nums">
                            {currentLocation.currency} {(selectedCustomer.creditLimit || 0).toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block font-medium">
                            Current Tab Balance
                          </span>
                          <span
                            className={`font-bold font-mono tabular-nums ${
                              (selectedCustomer.storeCreditBalance || 0) < 0
                                ? 'text-red-600'
                                : 'text-emerald-700'
                            }`}
                          >
                            {(selectedCustomer.storeCreditBalance || 0) < 0
                              ? `-${currentLocation.currency} ${Math.abs(selectedCustomer.storeCreditBalance || 0).toFixed(2)}`
                              : `+${currentLocation.currency} ${(selectedCustomer.storeCreditBalance || 0).toFixed(2)}`}
                          </span>
                        </div>
                      </div>

                      <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-3 space-y-1.5 text-xs">
                        <div className="flex justify-between font-semibold text-slate-700">
                          <span>Sale Charge to Tab:</span>
                          <span className="font-mono tabular-nums text-indigo-700 font-bold">
                            {currentLocation.currency} {currentGuardrail.payableAmount.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[11px] text-slate-600 pt-1.5 border-t border-indigo-100">
                          <span>Projected Balance After Sale:</span>
                          <span
                            className={`font-mono tabular-nums font-bold ${
                              (selectedCustomer.storeCreditBalance || 0) - currentGuardrail.payableAmount < 0
                                ? 'text-red-600'
                                : 'text-emerald-700'
                            }`}
                          >
                            {currentLocation.currency}{' '}
                            {((selectedCustomer.storeCreditBalance || 0) - currentGuardrail.payableAmount).toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {Math.max(0, -((selectedCustomer.storeCreditBalance || 0) - currentGuardrail.payableAmount)) >
                        (selectedCustomer.creditLimit || 0) && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs font-bold text-red-700">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>
                            Sale exceeds customer credit limit of {currentLocation.currency}{' '}
                            {(selectedCustomer.creditLimit || 0).toFixed(2)}. Please choose another payment method or reduce cart quantity.
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Loyalty Points Redemption Panel */}
              {selectedMethod === 'loyalty_points' && (
                <div className="space-y-3.5">
                  <div className="flex justify-between items-center gap-2">
                    <h4 className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-[#FA148B] shrink-0" />
                      <span>Loyalty Points Redemption</span>
                    </h4>
                    <span className="text-[11px] text-[#FA148B] font-mono font-semibold tabular-nums">
                      {loyaltyRate} pts = {currentLocation.currency} 1.00
                    </span>
                  </div>

                  {!loyaltySettings.enabled ? (
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2 text-xs text-amber-900">
                      <div className="flex items-center gap-2 font-bold">
                        <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>Loyalty Program Disabled</span>
                      </div>
                      <p className="text-[11px] text-amber-800">
                        Loyalty points earning and redemption are currently turned off in Store Settings.
                      </p>
                      {canConfigureSettlement && (
                        <button
                          type="button"
                          onClick={() => openBusinessSettings('loyalty')}
                          className="min-h-[38px] px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white font-semibold rounded-lg text-xs cursor-pointer transition"
                        >
                          Enable in Store Settings
                        </button>
                      )}
                    </div>
                  ) : !selectedCustomer ? (
                    <div className="text-center py-6 bg-white border border-dashed border-slate-300 rounded-xl space-y-2 p-4">
                      <Award className="w-8 h-8 text-pink-300 mx-auto" />
                      <div className="text-xs font-bold text-slate-700">No Customer Assigned</div>
                      <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
                        Redeeming loyalty points requires an active customer profile. Please assign or select a customer.
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsCustomerSelectOpen(true)}
                        className="min-h-[44px] px-4 py-2 bg-[#FA148B] hover:bg-[#d90f77] text-white font-semibold text-xs rounded-xl transition cursor-pointer"
                      >
                        + Assign Customer Profile
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3 py-2.5 border-y border-slate-200 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-500 block font-medium">
                            Available Balance
                          </span>
                          <span className="font-bold text-slate-900 font-mono tabular-nums">
                            {availableLoyaltyPoints} pts
                          </span>
                          <span className="block text-[11px] text-slate-500 font-mono tabular-nums">
                            Value: {currentLocation.currency} {customerLoyaltyValue.toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block font-medium">
                            Points Required
                          </span>
                          <span className="font-bold text-[#FA148B] font-mono tabular-nums">
                            {requiredLoyaltyPoints} pts
                          </span>
                          <span className="block text-[11px] text-slate-500 font-mono tabular-nums">
                            Covers: {currentLocation.currency} {currentGuardrail.payableAmount.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <div className="bg-pink-50/70 border border-pink-200 rounded-xl p-3 space-y-1.5 text-xs">
                        <div className="flex justify-between font-semibold text-slate-700">
                          <span>Points Redeemed This Sale:</span>
                          <span className="font-mono tabular-nums text-[#FA148B] font-bold">
                            -{requiredLoyaltyPoints} pts
                          </span>
                        </div>
                        <div className="flex justify-between text-[11px] text-slate-600 pt-1.5 border-t border-pink-100">
                          <span>Projected Points Balance After Sale:</span>
                          <span
                            className={`font-mono tabular-nums font-bold ${
                              hasEnoughLoyaltyPoints ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {availableLoyaltyPoints - requiredLoyaltyPoints} pts
                          </span>
                        </div>
                      </div>

                      {!hasEnoughLoyaltyPoints && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-xl space-y-2.5 text-xs text-red-800">
                          <div className="flex items-start gap-2 font-bold">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                            <span>
                              Insufficient Points: {selectedCustomer.name} needs{' '}
                              {requiredLoyaltyPoints - availableLoyaltyPoints} more pts to pay the full{' '}
                              {currentLocation.currency} {currentGuardrail.payableAmount.toFixed(2)}.
                            </span>
                          </div>
                          {maxRedeemableLoyaltyCurrency >= 1 && cartTotal > maxRedeemableLoyaltyCurrency && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const ptsAmt = maxRedeemableLoyaltyCurrency;
                                  const rest = Number((cartTotal - ptsAmt).toFixed(2));
                                  setSplitRows([
                                    {
                                      id: 'split-loyalty-1',
                                      method: 'loyalty_points',
                                      amount: ptsAmt.toString(),
                                    },
                                    {
                                      id: 'split-mpesa-2',
                                      method: 'mpesa',
                                      amount: rest.toString(),
                                      mpesaCode: `QX${Math.floor(1000 + Math.random() * 9000)}K`,
                                    },
                                  ]);
                                  setSelectedMethod('split');
                                }}
                                className="min-h-[40px] px-3 py-1.5 bg-[#FA148B] hover:bg-[#d90f77] text-white font-bold rounded-lg text-xs cursor-pointer transition"
                              >
                                Split: {currentLocation.currency} {maxRedeemableLoyaltyCurrency.toFixed(2)} Pts + M-Pesa
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const ptsAmt = maxRedeemableLoyaltyCurrency;
                                  const rest = Number((cartTotal - ptsAmt).toFixed(2));
                                  setSplitRows([
                                    {
                                      id: 'split-loyalty-1',
                                      method: 'loyalty_points',
                                      amount: ptsAmt.toString(),
                                    },
                                    {
                                      id: 'split-cash-2',
                                      method: 'cash',
                                      amount: rest.toString(),
                                      cashTendered: rest.toString(),
                                    },
                                  ]);
                                  setSelectedMethod('split');
                                }}
                                className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold rounded-lg text-xs cursor-pointer transition"
                              >
                                Split: Pts + Cash
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Split Tender Panel */}
              {selectedMethod === 'split' && (
                <div className="space-y-3.5">
                  {/* Allocation Status & Progress Header */}
                  <div className="pb-3 border-b border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                          <GitFork className="w-4 h-4 rotate-90" />
                        </div>
                        <div>
                          <h4 className="font-bold text-xs text-slate-900">Split Payment Allocation</h4>
                          <p className="text-[11px] text-slate-500">
                            Total Due:{' '}
                            <strong className="text-slate-800 font-mono tabular-nums">
                              {currentLocation.currency} {cartTotal.toFixed(2)}
                            </strong>
                          </p>
                        </div>
                      </div>

                      {/* Live Balance Status Text (Unboxed, Zero-Pill) */}
                      <div>
                        {isSplitBalanced ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 font-mono tabular-nums">
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Balanced · {currentLocation.currency} {splitAllocatedTotal.toFixed(2)}</span>
                          </span>
                        ) : splitRemaining > 0 ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 font-mono tabular-nums">
                            <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>Remaining: {currentLocation.currency} {splitRemaining.toFixed(2)}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 font-mono tabular-nums">
                            <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            <span>Over by {currentLocation.currency} {Math.abs(splitRemaining).toFixed(2)}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Segmented Visual Progress Bar */}
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex border border-slate-200">
                      {splitRows.map((row) => {
                        const amt = parseFloat(row.amount) || 0;
                        const pct = cartTotal > 0 ? Math.min(100, Math.max(0, (amt / cartTotal) * 100)) : 0;
                        if (pct <= 0) return null;
                        const colorClass =
                          row.method === 'cash'
                            ? 'bg-blue-500'
                            : row.method === 'mpesa'
                            ? 'bg-emerald-500'
                            : row.method === 'card'
                            ? 'bg-purple-500'
                            : row.method === 'loyalty_points'
                            ? 'bg-[#FA148B]'
                            : 'bg-indigo-500';
                        return (
                          <div
                            key={row.id}
                            style={{ width: `${pct}%` }}
                            className={`${colorClass} h-full transition-all duration-200`}
                            title={`${row.method.toUpperCase()}: ${pct.toFixed(1)}%`}
                          />
                        );
                      })}
                    </div>

                    {/* Quick Split Presets Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                      <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">Quick presets</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const half = Math.floor(cartTotal / 2);
                            const rest = Number((cartTotal - half).toFixed(2));
                            setSplitRows([
                              { id: 'split-1', method: 'cash', amount: half.toString(), cashTendered: half.toString() },
                              { id: 'split-2', method: 'mpesa', amount: rest.toString(), mpesaCode: `QX${Math.floor(1000 + Math.random() * 9000)}K` },
                            ]);
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] transition cursor-pointer whitespace-nowrap"
                        >
                          50/50 Cash &amp; M-Pesa
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const half = Math.floor(cartTotal / 2);
                            const rest = Number((cartTotal - half).toFixed(2));
                            setSplitRows([
                              { id: 'split-1', method: 'cash', amount: half.toString(), cashTendered: half.toString() },
                              { id: 'split-2', method: 'card', amount: rest.toString(), cardLast4: '', cardNetwork: 'Visa' },
                            ]);
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] transition cursor-pointer whitespace-nowrap"
                        >
                          50/50 Cash &amp; Card
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const n = splitRows.length;
                            if (n === 0) return;
                            const perRow = Math.floor(cartTotal / n);
                            setSplitRows((prev) =>
                              prev.map((r, i) => {
                                const amt = i === n - 1 ? Number((cartTotal - perRow * (n - 1)).toFixed(2)) : perRow;
                                return {
                                  ...r,
                                  amount: amt.toString(),
                                  cashTendered: r.method === 'cash' ? amt.toString() : r.cashTendered,
                                };
                              })
                            );
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] transition cursor-pointer whitespace-nowrap"
                        >
                          Equal Split
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSplitRows((prev) =>
                              prev.map((r) => ({
                                ...r,
                                amount: '',
                                cashTendered: '',
                              }))
                            );
                          }}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-700 font-semibold text-[11px] transition cursor-pointer whitespace-nowrap"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Tender Rows List */}
                  <div className="space-y-2.5 max-h-[36vh] overflow-y-auto pr-1">
                    {splitRows.map((row, index) => {
                      const rowAmount = parseFloat(row.amount) || 0;
                      return (
                        <div
                          key={row.id}
                          className={`p-3 rounded-xl border bg-white transition space-y-2 ${
                            row.method === 'cash'
                              ? 'border-blue-200'
                              : row.method === 'mpesa'
                              ? 'border-emerald-200'
                              : row.method === 'card'
                              ? 'border-purple-200'
                              : row.method === 'loyalty_points'
                              ? 'border-pink-200'
                              : 'border-indigo-200'
                          }`}
                        >
                          {/* Row Header: Method selector and delete */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-400 font-mono tabular-nums w-5">
                                #{index + 1}
                              </span>
                              <select
                                value={row.method}
                                onChange={(e) => {
                                  const newMethod = e.target.value as any;
                                  if (newMethod === 'store_credit' && !requireCapability('loyaltyAndStoreCredit')) {
                                    return;
                                  }
                                  if (newMethod === 'loyalty_points') {
                                    if (!requireCapability('loyaltyAndStoreCredit')) return;
                                    if (!canRedeemLoyalty) {
                                      showToast('Permission Denied: Your role cannot redeem loyalty points.', 'error');
                                      return;
                                    }
                                  }
                                  setSplitRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? {
                                            ...r,
                                            method: newMethod,
                                            mpesaCode:
                                              newMethod === 'mpesa'
                                                ? r.mpesaCode ||
                                                  `QX${Math.floor(1000 + Math.random() * 9000)}K`
                                                : undefined,
                                            cardLast4: newMethod === 'card' ? r.cardLast4 || '' : undefined,
                                            cardNetwork: newMethod === 'card' ? r.cardNetwork || 'Visa' : undefined,
                                          }
                                        : r
                                    )
                                  );
                                }}
                                className="min-h-[38px] bg-slate-50 border border-slate-300 font-bold text-slate-800 rounded-lg px-2.5 py-1.5 text-xs focus:outline-hidden"
                              >
                                <option value="cash">Cash Register</option>
                                <option value="mpesa">M-Pesa STK / Till</option>
                                <option value="card">Card Terminal</option>
                                <option value="store_credit">
                                  Store Credit / Tab{!canUseStoreCredit ? ' (Business+)' : ''}
                                </option>
                                <option value="loyalty_points">
                                  Loyalty Points{!canUseStoreCredit ? ' (Business+)' : ''}
                                </option>
                              </select>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {/* Fill Remaining button */}
                              {splitRemaining > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const cur = parseFloat(row.amount) || 0;
                                    const next = Number((cur + splitRemaining).toFixed(2));
                                    setSplitRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? {
                                              ...r,
                                              amount: next.toString(),
                                              cashTendered: r.method === 'cash' ? next.toString() : r.cashTendered,
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  className="min-h-[36px] text-[11px] font-bold font-mono tabular-nums text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg px-2.5 py-1 transition cursor-pointer whitespace-nowrap"
                                  title="Fill remaining unallocated balance into this tender"
                                >
                                  + Remainder ({currentLocation.currency} {splitRemaining.toFixed(2)})
                                </button>
                              )}

                              {splitRows.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSplitRows((prev) => prev.filter((r) => r.id !== row.id));
                                  }}
                                  className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition cursor-pointer shrink-0"
                                  title="Remove tender line"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Amount input row */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Portion amount ({currentLocation.currency})
                              </label>
                              <div className="relative">
                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 font-mono">
                                  {currentLocation.currency}
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="any"
                                  min="0"
                                  value={row.amount}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSplitRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? {
                                              ...r,
                                              amount: val,
                                              cashTendered: r.method === 'cash' ? val : r.cashTendered,
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  placeholder="0.00"
                                  className="w-full min-h-[44px] bg-slate-50 border border-slate-300 font-mono tabular-nums font-bold text-slate-900 rounded-lg pl-12 pr-3 py-2 text-base sm:text-sm focus:outline-hidden focus:bg-white focus:border-amber-500"
                                />
                              </div>
                            </div>

                            {/* Method-specific tender fields */}
                            <div>
                              {row.method === 'cash' && (
                                <div>
                                  <div className="flex justify-between items-center mb-1">
                                    <label className="block text-[11px] font-medium text-slate-600">
                                      Cash tendered
                                    </label>
                                    {parseFloat(row.cashTendered || row.amount) > rowAmount && (
                                      <span className="text-[11px] font-semibold text-blue-700 font-mono tabular-nums">
                                        Change {currentLocation.currency}{' '}
                                        {(parseFloat(row.cashTendered || '0') - rowAmount).toFixed(2)}
                                      </span>
                                    )}
                                  </div>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    step="any"
                                    min={rowAmount}
                                    value={row.cashTendered ?? row.amount}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setSplitRows((prev) =>
                                        prev.map((r) => (r.id === row.id ? { ...r, cashTendered: val } : r))
                                      );
                                    }}
                                    placeholder={row.amount || '0'}
                                    className="w-full min-h-[44px] bg-slate-50 border border-slate-300 font-mono tabular-nums font-bold text-slate-800 rounded-lg px-2.5 py-2 text-base sm:text-xs focus:outline-hidden focus:bg-white"
                                  />
                                </div>
                              )}

                              {row.method === 'mpesa' && (
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    M-Pesa reference code
                                  </label>
                                  <div className="flex gap-1.5">
                                    <input
                                      type="text"
                                      value={row.mpesaCode || ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setSplitRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, mpesaCode: val } : r))
                                        );
                                      }}
                                      placeholder="e.g. QX9102K8"
                                      className="flex-1 min-h-[44px] bg-slate-50 border border-slate-300 font-mono tabular-nums font-bold text-slate-800 rounded-lg px-2.5 py-2 text-base sm:text-xs focus:outline-hidden focus:bg-white"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const code = `QX${Math.floor(1000 + Math.random() * 9000)}${String.fromCharCode(
                                          65 + Math.floor(Math.random() * 26)
                                        )}${Math.floor(10 + Math.random() * 90)}`;
                                        setSplitRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, mpesaCode: code } : r))
                                        );
                                      }}
                                      className="min-h-[44px] px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
                                      title="Generate reference code"
                                    >
                                      Auto-Gen
                                    </button>
                                  </div>
                                  {!isDemoMode && availableC2BReceipts.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                      <span className="text-[10px] font-medium text-slate-500">
                                        Live C2B:
                                      </span>
                                      {availableC2BReceipts.slice(0, 3).map((rec) => {
                                        const isAttached =
                                          (row.mpesaCode || '').trim().toUpperCase() === rec.transId;
                                        return (
                                          <button
                                            key={rec.transId}
                                            type="button"
                                            onClick={() => {
                                              setSelectedC2BReceipt(rec);
                                              const applyAmt =
                                                cartTotal > 0
                                                  ? Number(Math.min(rec.transAmount, cartTotal).toFixed(2))
                                                  : rec.transAmount;
                                              setSplitRows((prev) =>
                                                prev.map((r) =>
                                                  r.id === row.id
                                                    ? {
                                                        ...r,
                                                        mpesaCode: rec.transId,
                                                        amount: applyAmt.toString(),
                                                      }
                                                    : r
                                                )
                                              );
                                            }}
                                            className={`px-2 py-1 rounded-md border text-[10px] font-mono tabular-nums font-semibold transition cursor-pointer whitespace-nowrap ${
                                              isAttached
                                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                            }`}
                                          >
                                            {rec.transId} · {currentLocation.currency} {rec.transAmount.toFixed(0)}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}

                              {row.method === 'card' && (
                                <div className="grid grid-cols-3 gap-1.5">
                                  <div>
                                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                      Network
                                    </label>
                                    <select
                                      value={row.cardNetwork || 'Visa'}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setSplitRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, cardNetwork: val } : r))
                                        );
                                      }}
                                      className="w-full min-h-[44px] bg-slate-50 border border-slate-300 font-semibold text-slate-800 rounded-lg px-2 py-2 text-base sm:text-xs focus:outline-hidden"
                                    >
                                      <option value="Visa">Visa</option>
                                      <option value="Mastercard">Mastercard</option>
                                      <option value="Amex">Amex</option>
                                      <option value="Other">Other</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                      Last 4 (Opt.)
                                    </label>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      maxLength={4}
                                      value={row.cardLast4 || ''}
                                      onChange={(e) => {
                                        const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                                        setSplitRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, cardLast4: val } : r))
                                        );
                                      }}
                                      placeholder="Optional"
                                      className="w-full min-h-[44px] bg-slate-50 border border-slate-300 font-mono tabular-nums font-bold text-slate-800 rounded-lg px-2 py-2 text-base sm:text-xs focus:outline-hidden"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                      PDQ Auth (Opt.)
                                    </label>
                                    <input
                                      type="text"
                                      maxLength={24}
                                      value={row.cardAuthCode || ''}
                                      onChange={(e) => {
                                        const val = e.target.value.toUpperCase();
                                        setSplitRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, cardAuthCode: val } : r))
                                        );
                                      }}
                                      placeholder="Optional"
                                      className="w-full min-h-[44px] bg-slate-50 border border-slate-300 font-mono uppercase tabular-nums font-bold text-slate-800 rounded-lg px-2 py-2 text-base sm:text-xs focus:outline-hidden"
                                    />
                                  </div>
                                </div>
                              )}

                              {row.method === 'store_credit' && (
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Customer tab
                                  </label>
                                  {!selectedCustomer ? (
                                    <button
                                      type="button"
                                      onClick={() => setIsCustomerSelectOpen(true)}
                                      className="w-full px-2 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                      <User className="w-3 h-3" />
                                      <span>+ Assign Customer</span>
                                    </button>
                                  ) : (
                                    <div className="text-[11px] font-mono text-slate-700 bg-indigo-50/60 p-1.5 rounded-lg border border-indigo-100 flex justify-between">
                                      <span className="truncate">{selectedCustomer.name}:</span>
                                      <span className="font-bold text-indigo-800">
                                        Limit {currentLocation.currency} {(selectedCustomer.creditLimit || 0).toFixed(0)}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {row.method === 'loyalty_points' && (
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Points redemption ({loyaltyRate} pts = {currentLocation.currency} 1)
                                  </label>
                                  {!loyaltySettings.enabled ? (
                                    <div className="text-[11px] font-semibold text-amber-800 bg-amber-50 p-1.5 rounded-lg border border-amber-200">
                                      Loyalty program disabled
                                    </div>
                                  ) : !selectedCustomer ? (
                                    <button
                                      type="button"
                                      onClick={() => setIsCustomerSelectOpen(true)}
                                      className="w-full px-2 py-1.5 bg-pink-50 hover:bg-pink-100 text-[#FA148B] border border-pink-200 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                      <User className="w-3 h-3" />
                                      <span>+ Assign Customer</span>
                                    </button>
                                  ) : (
                                    (() => {
                                      const rowPts = Math.ceil(rowAmount * loyaltyRate);
                                      const isRowPtsOk = availableLoyaltyPoints >= rowPts;
                                      return (
                                        <div
                                          className={`text-[11px] font-mono p-1.5 rounded-lg border flex justify-between items-center gap-1 ${
                                            isRowPtsOk
                                              ? 'bg-pink-50/70 border-pink-200 text-slate-700'
                                              : 'bg-red-50 border-red-200 text-red-700'
                                          }`}
                                        >
                                          <span className="truncate">-{rowPts} pts</span>
                                          <span className="font-bold shrink-0">
                                            Avail: {availableLoyaltyPoints}
                                          </span>
                                        </div>
                                      );
                                    })()
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Add Tender Button */}
                  {splitRows.length < 5 && (
                    <button
                      type="button"
                      onClick={() => {
                        const usedMethods = new Set(splitRows.map((r) => r.method));
                        const allMethods: ('cash' | 'mpesa' | 'card' | 'store_credit' | 'loyalty_points')[] =
                          canUseStoreCredit
                            ? canRedeemLoyalty && loyaltySettings.enabled
                              ? ['cash', 'mpesa', 'card', 'store_credit', 'loyalty_points']
                              : ['cash', 'mpesa', 'card', 'store_credit']
                            : ['cash', 'mpesa', 'card'];
                        const nextMethod = allMethods.find((m) => !usedMethods.has(m)) || 'cash';
                        const rem = Math.max(0, splitRemaining);
                        setSplitRows((prev) => [
                          ...prev,
                          {
                            id: `split-${Date.now()}`,
                            method: nextMethod,
                            amount: rem > 0 ? rem.toString() : '',
                            cashTendered: nextMethod === 'cash' && rem > 0 ? rem.toString() : undefined,
                            mpesaCode: nextMethod === 'mpesa' ? `QX${Math.floor(1000 + Math.random() * 9000)}K` : undefined,
                            cardLast4: nextMethod === 'card' ? '' : undefined,
                            cardNetwork: nextMethod === 'card' ? 'Visa' : undefined,
                          },
                        ]);
                      }}
                      className="w-full py-2 border-2 border-dashed border-slate-300 hover:border-amber-400 bg-slate-50 hover:bg-amber-50/50 rounded-xl text-xs font-bold text-slate-600 hover:text-amber-900 transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-600" />
                      <span>Add Another Payment Method ({splitRows.length}/5)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Order Summary Breakdown (40%) */}
          <div className="md:w-[40%] bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between">
            <div>
              <h3 className="font-display font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2.5 text-sm">
                Order Summary
              </h3>

              <div className="py-3 space-y-2.5 text-xs">
                <div className="flex justify-between text-slate-500">
                  <span>Items count</span>
                  <span className="font-semibold font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {(stkConfirmedTx ? stkConfirmedTx.items : cart).reduce((a, b) => a + b.quantity, 0)} items ({(stkConfirmedTx ? stkConfirmedTx.items : cart).length} distinct)
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Subtotal (Net)</span>
                  <span className="font-semibold font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {currentLocation.currency} {(stkConfirmedTx ? stkConfirmedTx.subtotal : cartSubtotal).toFixed(2)}
                  </span>
                </div>

                {/* Hairline Tax Section (No Nested Card Borders) */}
                <div className="space-y-1.5 py-2.5 border-y border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between items-center text-slate-700 dark:text-slate-200">
                    <span className="font-semibold">
                      {currentBusiness?.taxSettings?.taxLabel || 'VAT'}{' '}
                      <span className="text-[11px] font-normal text-slate-500">
                        · {currentBusiness?.taxSettings?.pricingType === 'exclusive' ? 'Exclusive' : 'Inclusive'}
                      </span>
                    </span>
                    <span className="font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {currentLocation.currency} {(stkConfirmedTx ? stkConfirmedTx.taxAmount : cartTax).toFixed(2)}
                    </span>
                  </div>

                  {/* Dynamic Category & Regional Tax Breakdown */}
                  {!stkConfirmedTx && cartTaxBreakdown && cartTaxBreakdown.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {cartTaxBreakdown.map((tb) => {
                        const displayCode = resolveDisplayKraTaxCode({
                          code: tb.code,
                          rate: tb.rate,
                          name: tb.name,
                        });
                        return (
                        <div key={`${displayCode}-${tb.rate}`} className="flex justify-between items-center text-[11px]">
                          <span className="text-slate-600 flex items-center gap-1 min-w-0">
                            <span className="font-mono font-semibold text-slate-700">{displayCode}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[165px]">
                              {formatTaxBreakdownLabel(tb.name, tb.ratePercent)}
                            </span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-700 font-semibold shrink-0">
                            {currentLocation.currency} {tb.taxAmount.toFixed(2)}
                          </span>
                        </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="text-[11px] text-slate-400 flex justify-between items-center pt-0.5">
                    <span>Tax PIN: <strong className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">{currentBusiness?.taxSettings?.taxNumber || currentBusiness?.taxNumber || currentLocation.taxId}</strong></span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">eTIMS Ready</span>
                  </div>
                </div>

                {(stkConfirmedTx ? stkConfirmedTx.discountAmount : cartDiscount) > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>Discounts</span>
                    <span className="font-semibold font-mono tabular-nums text-emerald-600">
                      - {currentLocation.currency} {(stkConfirmedTx ? stkConfirmedTx.discountAmount : cartDiscount).toFixed(2)}
                    </span>
                  </div>
                )}

                <div className="pt-1 space-y-1.5">
                  <div className="flex justify-between items-baseline">
                    <span className="text-xs text-slate-500 font-semibold">Exact Total</span>
                    <span className="text-xs font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200">
                      {currentLocation.currency} {(stkConfirmedTx ? stkConfirmedTx.total : cartTotal).toFixed(2)}
                    </span>
                  </div>

                  {!stkConfirmedTx && currentGuardrail.isCash && currentGuardrail.roundingDifference !== 0 && (
                    <div className="flex justify-between items-baseline text-xs text-blue-700">
                      <span className="font-semibold">Cash Rounding (Half-up):</span>
                      <span className="font-mono tabular-nums font-bold">
                        {currentGuardrail.roundingDifference >= 0 ? '+' : ''}
                        {currentLocation.currency} {currentGuardrail.roundingDifference.toFixed(2)}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 dark:border-slate-800">
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      {stkConfirmedTx ? 'Paid via M-Pesa' : currentGuardrail.isCash ? 'Cash Payable' : 'Amount Due (Exact)'}
                    </span>
                    <span className="text-xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                      {currentLocation.currency} {(stkConfirmedTx ? stkConfirmedTx.total : currentGuardrail.payableAmount).toFixed(2)}
                    </span>
                  </div>

                  {currentGuardrail.hasCents && (
                    <p className="text-[11px] text-slate-500 text-right">
                      {currentGuardrail.isCash
                        ? 'Standard half-up rounding applied'
                        : 'Exact electronic charge (no rounding)'}
                    </p>
                  )}

                  {selectedCustomer && loyaltySettings.enabled && (() => {
                    const loyaltyCurrencyUsed =
                      selectedMethod === 'loyalty_points'
                        ? currentGuardrail.payableAmount
                        : selectedMethod === 'split'
                        ? splitRows
                            .filter((r) => r.method === 'loyalty_points')
                            .reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0)
                        : 0;
                    const spendPerPt =
                      loyaltySettings.spendPerPoint > 0 ? loyaltySettings.spendPerPoint : 100;
                    const eligibleEarn = Math.max(
                      0,
                      currentGuardrail.payableAmount - loyaltyCurrencyUsed
                    );
                    const ptsToEarn = Math.floor(eligibleEarn / spendPerPt);
                    const ptsToRedeem =
                      loyaltyCurrencyUsed > 0 ? Math.ceil(loyaltyCurrencyUsed * loyaltyRate) : 0;

                    return (
                      <div className="pt-2.5 mt-1 border-t border-slate-200 space-y-1">
                        {ptsToRedeem > 0 && (
                          <div className="flex items-center justify-between text-xs text-[#FA148B]">
                            <span className="flex items-center gap-1 font-semibold">
                              <Award className="w-3.5 h-3.5 shrink-0" />
                              <span>Loyalty Points to Redeem</span>
                            </span>
                            <span className="font-bold font-mono tabular-nums">
                              -{ptsToRedeem} pts
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-xs text-amber-800">
                          <span className="flex items-center gap-1 font-semibold">
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            <span>Loyalty Points to Earn</span>
                          </span>
                          <span className="font-bold font-mono tabular-nums">
                            +{ptsToEarn} pts
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Split Allocation breakdown in Order Summary */}
                  {selectedMethod === 'split' && (
                    <div className="pt-2.5 mt-1 border-t border-slate-200 space-y-1.5">
                      <div className="flex justify-between items-center text-xs font-semibold text-amber-900 pb-1">
                        <span className="flex items-center gap-1.5">
                          <GitFork className="w-3.5 h-3.5 text-amber-700 rotate-90" />
                          <span>Split Breakdown</span>
                        </span>
                        <span className={`font-mono tabular-nums ${isSplitBalanced ? 'text-emerald-700 font-bold' : 'text-amber-800 font-bold'}`}>
                          {isSplitBalanced ? 'Balanced' : `${splitAllocatedTotal.toFixed(2)} / ${cartTotal.toFixed(2)}`}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {splitRows.map((r) => {
                          const amt = parseFloat(r.amount) || 0;
                          return (
                            <div key={r.id} className="flex justify-between text-xs text-slate-700">
                              <span className="capitalize font-medium text-slate-600">
                                {r.method === 'mpesa'
                                  ? 'M-Pesa'
                                  : r.method === 'store_credit'
                                  ? 'Store Credit'
                                  : r.method === 'loyalty_points'
                                  ? 'Loyalty Points'
                                  : r.method}:
                              </span>
                              <span className="font-mono tabular-nums font-bold">
                                {currentLocation.currency} {amt.toFixed(2)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      {splitCashChange > 0 && (
                        <div className="flex justify-between text-xs text-blue-700 font-bold pt-1 border-t border-slate-200">
                          <span>Cash Change:</span>
                          <span className="font-mono tabular-nums">{currentLocation.currency} {splitCashChange.toFixed(2)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Zero Stock Alert Banner */}
            {hasZeroStock && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-left">
                <div className="flex items-center gap-1.5 text-xs font-black text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span>Cannot Complete Sale: Zero Stock Rule</span>
                </div>
                <p className="text-[11px] text-red-600 dark:text-red-300 mt-1">
                  The following item(s) have 0 stock at {currentLocation.name} and cannot be sold:{' '}
                  <span className="font-bold">{zeroStockItems.map((i) => i.productName).join(', ')}</span>. Please return to cart and remove them.
                </p>
              </div>
            )}

            {/* Auto-Print on Checkout Preference Toggle */}
            <div className="pt-3 pb-1 flex items-center justify-between text-xs">
              <label
                htmlFor="checkout-auto-print-switch"
                className="flex items-center gap-1.5 cursor-pointer select-none text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                <Printer className={`w-3.5 h-3.5 ${autoPrintReceipt ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                <span className="font-semibold text-[11px] sm:text-xs">Auto-Print Receipt on Checkout</span>
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                  {autoPrintReceipt ? 'Enabled' : 'Manual'}
                </span>
                <button
                  id="checkout-auto-print-switch"
                  type="button"
                  role="switch"
                  aria-checked={autoPrintReceipt}
                  onClick={() => setAutoPrintReceipt(!autoPrintReceipt)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                    autoPrintReceipt ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                  title={autoPrintReceipt ? 'Receipt print dialog triggers automatically on sale' : 'Receipt must be printed manually'}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${
                      autoPrintReceipt ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Live Stock / Concurrency Conflict Alert */}
            {stockConflictState && (
              <div className="mb-3 p-3 rounded-xl border border-rose-300 bg-rose-50 text-rose-900 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-rose-900">
                      Checkout Rejected — Live Inventory Conflict
                    </p>
                    <p className="text-[11px] text-rose-800 mt-0.5 leading-snug">
                      {stockConflictState.message}
                    </p>
                  </div>
                </div>
                {stockConflictState.conflicts.length > 0 && (
                  <div className="space-y-1 pl-6">
                    {stockConflictState.conflicts.map((c) => (
                      <div
                        key={c.productId}
                        className="text-[11px] font-mono bg-white/80 border border-rose-200 rounded-lg px-2 py-1 flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-sans font-semibold text-slate-900">
                          {c.productName}
                        </span>
                        <span className="text-rose-700 shrink-0 tabular-nums">
                          Req {c.requestedQty} · Live {c.availableStock}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 pl-6 pt-1">
                  {stockConflictState.conflicts.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAdjustCartToServerStock}
                      className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold cursor-pointer transition"
                    >
                      Adjust Cart to Available Stock
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setStockConflictState(null)}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-rose-800 text-[11px] font-semibold cursor-pointer transition"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {/* Complete Sale Action Button - Desktop Right Column */}
            {!stkConfirmedTx && (
            <div className="hidden md:block pt-2 sm:pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleCompletePayment}
                disabled={
                  isProcessing ||
                  hasZeroStock ||
                  Boolean(b2bPinError) ||
                  !activeShift ||
                  activeShift.status !== 'open' ||
                  (selectedMethod === 'cash' && tenderedAmount < currentGuardrail.payableAmount) ||
                  (selectedMethod === 'split' && !isSplitValid) ||
                  (selectedMethod === 'store_credit' &&
                    (!selectedCustomer ||
                      !selectedCustomer.isCreditAllowed ||
                      Math.max(0, -((selectedCustomer.storeCreditBalance || 0) - currentGuardrail.payableAmount)) >
                        (selectedCustomer.creditLimit || 0))) ||
                  (selectedMethod === 'loyalty_points' &&
                    (!loyaltySettings.enabled ||
                      !canRedeemLoyalty ||
                      !selectedCustomer ||
                      !hasEnoughLoyaltyPoints))
                }
                className="w-full min-h-[48px] bg-emerald-600 hover:bg-emerald-700 active:scale-[0.985] disabled:bg-slate-300 text-white font-bold py-3.5 px-4 rounded-xl transition-all duration-150 text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Committing Stock &amp; Sale...</span>
                  </>
                ) : hasZeroStock ? (
                  <>
                    <AlertCircle className="w-4 h-4" />
                    <span>Cannot Sell: Zero Stock in Cart</span>
                  </>
                ) : !activeShift || activeShift.status !== 'open' ? (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Tendering Blocked (No Active Shift)</span>
                  </>
                ) : selectedMethod === 'split' && !isSplitBalanced ? (
                  <>
                    <AlertCircle className="w-4 h-4" />
                    <span>
                      {splitRemaining > 0
                        ? `Allocate Remaining ${currentLocation.currency} ${splitRemaining.toFixed(2)}`
                        : `Over-allocated by ${currentLocation.currency} ${Math.abs(splitRemaining).toFixed(2)}`}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    <span>
                      {selectedMethod === 'split'
                        ? 'Complete Split Sale'
                        : selectedMethod === 'loyalty_points'
                        ? `Redeem ${requiredLoyaltyPoints} Pts`
                        : 'Complete Sale'}{' '}
                      ({currentLocation.currency} {currentGuardrail.payableAmount.toFixed(2)})
                    </span>
                    <kbd className="hidden sm:inline-block text-[10px] bg-emerald-800/60 border border-emerald-400/40 text-emerald-100 px-1.5 py-0.5 rounded font-mono font-bold ml-1.5">
                      Enter ↵
                    </kbd>
                  </>
                )}
              </button>

              {b2bPinError ? (
                <p className="text-[10px] text-rose-600 font-bold text-center mt-1.5">
                  {b2bPinError}
                </p>
              ) : hasZeroStock ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  Products with 0 stock cannot be sold. Please remove them to proceed.
                </p>
              ) : !activeShift || activeShift.status !== 'open' ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  Drawer is closed. Declare an opening float and start a shift to tender sales.
                </p>
              ) : selectedMethod === 'cash' && tenderedAmount < currentGuardrail.payableAmount ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  Tendered amount must be at least {currentLocation.currency} {currentGuardrail.payableAmount.toFixed(2)}
                </p>
              ) : selectedMethod === 'split' && !isSplitBalanced && splitRemaining > 0 ? (
                <p className="text-[10px] text-amber-700 font-bold text-center mt-1.5">
                  Total split tenders must equal {currentLocation.currency} {cartTotal.toFixed(2)}. Unallocated balance: {currentLocation.currency} {splitRemaining.toFixed(2)}.
                </p>
              ) : selectedMethod === 'split' && !isSplitBalanced && splitRemaining < 0 ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  Total split tenders exceed transaction amount by {currentLocation.currency} {Math.abs(splitRemaining).toFixed(2)}.
                </p>
              ) : selectedMethod === 'split' && isSplitBalanced && !isSplitValid ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  Please verify tender amounts, customer assignment, loyalty points balance, and cash tendered.
                </p>
              ) : selectedMethod === 'store_credit' && !selectedCustomer ? (
                <p className="text-[10px] text-indigo-700 font-bold text-center mt-1.5">
                  Please assign a customer profile to charge this sale to store credit tab.
                </p>
              ) : selectedMethod === 'store_credit' && selectedCustomer && !selectedCustomer.isCreditAllowed ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  Store credit is not authorized for {selectedCustomer.name}.
                </p>
              ) : selectedMethod === 'store_credit' &&
                selectedCustomer &&
                Math.max(0, -((selectedCustomer.storeCreditBalance || 0) - currentGuardrail.payableAmount)) >
                  (selectedCustomer.creditLimit || 0) ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  Sale exceeds {selectedCustomer.name}'s approved credit limit of {currentLocation.currency}{' '}
                  {(selectedCustomer.creditLimit || 0).toFixed(2)}.
                </p>
              ) : selectedMethod === 'loyalty_points' && !loyaltySettings.enabled ? (
                <p className="text-[10px] text-amber-700 font-bold text-center mt-1.5">
                  Loyalty points program is disabled in Store Settings.
                </p>
              ) : selectedMethod === 'loyalty_points' && !selectedCustomer ? (
                <p className="text-[10px] text-[#FA148B] font-bold text-center mt-1.5">
                  Please assign a customer profile to redeem loyalty points.
                </p>
              ) : selectedMethod === 'loyalty_points' && selectedCustomer && !hasEnoughLoyaltyPoints ? (
                <p className="text-[10px] text-red-600 font-bold text-center mt-1.5">
                  {selectedCustomer.name} has {availableLoyaltyPoints} pts (needs {requiredLoyaltyPoints} pts). Use Split Pay to combine points + M-Pesa/Cash.
                </p>
              ) : null}
            </div>
            )}
          </div>
        </div>

        {/* Sticky Bottom Mobile/Tablet Pay CTA */}
        {!stkConfirmedTx && (
          <div className="md:hidden shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {selectedMethod === 'cash' && cashChange > 0
                  ? `Change: ${currentLocation.currency} ${cashChange.toFixed(2)}`
                  : buyerKraPin.trim()
                  ? `B2B · ${buyerKraPin.trim().toUpperCase()}`
                  : currentGuardrail.isCash
                  ? 'Cash Payable'
                  : 'Total Due'}
              </span>
              <span className="font-mono tabular-nums font-bold text-sm text-blue-600 dark:text-blue-400">
                {currentLocation.currency} {currentGuardrail.payableAmount.toFixed(2)}
              </span>
            </div>
            <button
              id="mobile-sticky-complete-sale-btn"
              type="button"
              onClick={handleCompletePayment}
              disabled={
                isProcessing ||
                hasZeroStock ||
                Boolean(b2bPinError) ||
                !activeShift ||
                activeShift.status !== 'open' ||
                (selectedMethod === 'cash' && tenderedAmount < currentGuardrail.payableAmount) ||
                (selectedMethod === 'split' && !isSplitValid) ||
                (selectedMethod === 'store_credit' &&
                  (!selectedCustomer ||
                    !selectedCustomer.isCreditAllowed ||
                    Math.max(0, -((selectedCustomer.storeCreditBalance || 0) - currentGuardrail.payableAmount)) >
                      (selectedCustomer.creditLimit || 0))) ||
                (selectedMethod === 'loyalty_points' &&
                  (!loyaltySettings.enabled ||
                    !canRedeemLoyalty ||
                    !selectedCustomer ||
                    !hasEnoughLoyaltyPoints))
              }
              className="w-full min-h-[48px] bg-emerald-600 hover:bg-emerald-700 active:scale-[0.985] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-bold py-3 px-4 rounded-xl transition-all duration-150 text-sm flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Completing Sale...</span>
                </>
              ) : hasZeroStock ? (
                <span>Cannot Sell: Zero Stock in Cart</span>
              ) : !activeShift || activeShift.status !== 'open' ? (
                <span>Open Shift Required to Pay</span>
              ) : b2bPinError ? (
                <span>Fix Buyer KRA PIN Above</span>
              ) : selectedMethod === 'split' && !isSplitBalanced ? (
                <span>
                  {splitRemaining > 0
                    ? `Allocate ${currentLocation.currency} ${splitRemaining.toFixed(2)}`
                    : `Over by ${currentLocation.currency} ${Math.abs(splitRemaining).toFixed(2)}`}
                </span>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {selectedMethod === 'split'
                      ? 'Complete Split Sale'
                      : selectedMethod === 'loyalty_points'
                      ? `Redeem ${requiredLoyaltyPoints} Pts`
                      : `Complete Sale · ${currentLocation.currency} ${currentGuardrail.payableAmount.toFixed(2)}`}
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </ModalOverlay>

      {/* Dedicated Full-Screen Safaricom Sticker Lightbox Modal */}
      <MpesaStickerLightboxModal
        isOpen={isStickerLightboxOpen}
        onClose={() => setIsStickerLightboxOpen(false)}
        stickerUrl={manualStickerUrl}
        businessName={currentBusiness?.name || currentLocation.name}
        branchName={currentLocation.name}
        mode={mpesaQrType}
        tillNumber={tillNumber}
        paybillNumber={paybillNumber}
        accountNumber={accountNumber}
        amount={cartTotal}
        currency={currentLocation.currency}
        sourceLabel={
          resolvedManualMpesa.source === 'branch_override'
            ? 'Branch Override'
            : resolvedManualMpesa.source === 'store_default'
            ? 'Store Default'
            : undefined
        }
      />

      {/* Dedicated Customer Facing M-Pesa QR Modal */}
      <CustomerFacingMpesaQrModal
        isOpen={isCustomerQrModalOpen}
        onClose={() => setIsCustomerQrModalOpen(false)}
        onConfirmPayment={async (code) => {
          setIsCustomerQrModalOpen(false);
          const generatedCode =
            code ||
            `QX${Math.floor(1000 + Math.random() * 9000)}${String.fromCharCode(
              65 + Math.floor(Math.random() * 26)
            )}${Math.floor(10 + Math.random() * 90)}`;

          setStockConflictState(null);
          setIsProcessing(true);
          try {
            const b2bCheck = validateB2BFields();
            await processPayment('mpesa', {
              mpesaPhone: 'Customer QR Scan',
              mpesaCode: generatedCode,
              mpesaMode: 'qr',
              mpesaType: mpesaQrType,
              mpesaTarget:
                mpesaQrType === 'buy_goods'
                  ? `Till ${tillNumber}`
                  : `Paybill ${paybillNumber} / Acc ${accountNumber}`,
              ...(b2bCheck.ok ? b2bCheck.fields : {}),
            });

            safeConfetti({
              particleCount: 50,
              spread: 60,
              origin: { y: 0.7 },
            });

            setIsProcessing(false);
            onClose();
          } catch (err: any) {
            setIsProcessing(false);
            if (err instanceof SaleStockConflictError) {
              setStockConflictState({
                message: err.message,
                conflicts: err.conflicts,
              });
            } else {
              setStockConflictState({
                message: err?.message || 'Unable to finalize sale against live server stock.',
                conflicts: [],
              });
            }
          }
        }}
        customAmount={cartTotal}
      />

      {/* Customer Quick Selector Modal */}
      <CustomerSelectModal
        isOpen={isCustomerSelectOpen}
        onClose={() => setIsCustomerSelectOpen(false)}
        onSelectCustomer={(c) => setSelectedCustomer(c)}
      />
    </>
  );
};
