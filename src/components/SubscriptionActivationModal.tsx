import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Check,
  ShieldCheck,
  AlertCircle,
  Phone,
  ArrowRight,
  Loader2,
  X,
  Lock,
  CheckCircle2,
  RefreshCw,
  Copy,
  Printer,
  Receipt,
  CreditCard,
  ExternalLink,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import {
  DEFAULT_PRICING_TIERS,
  BillingCycle,
  AddOnCapabilityKey,
  ONE_TIME_ADD_ON_MAP,
  calculatePerpetualUpgradeQuote,
  calculatePerpetualMaintenanceKes,
} from '../types/pricing';
import { safeExternalHttpUrl } from '../utils/urlSafety';
import {
  getPaymentGatewayConfig,
  initiateServerPayment,
  pollSubscriptionPaymentStatus,
  validateKenyanMpesaPhone,
  verifyServerPayment,
  VerifyPaymentResponse,
  PaymentConfigResponse,
  PendingSubscriptionCheckout,
} from '../lib/paymentService';
import { trackPlatformEvent } from '../lib/telemetryService';
import { auth } from '../lib/firebase';
import { formatTierDisplayName, normalizePlanTier } from '../utils/subscriptionEntitlements';
import { printSubscriptionReceipt } from '../utils/subscriptionReceiptPrint';
import { HardenedKenyanPhoneInput } from './common/HardenedKenyanPhoneInput';
import { ModalOverlay } from './common/MotionPrimitives';

interface SubscriptionActivationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

function formatReadableDate(iso?: string): string {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-KE', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export const SubscriptionActivationModal: React.FC<SubscriptionActivationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const {
    currentBusiness,
    updateBusinessPlan,
    activateBusinessSubscription,
    ensureBusinessSyncedForCheckout,
    loginWithFirebaseGoogle,
    currentUser,
    currentLocation,
    pricingTiers,
    refreshPricingTiers,
    selectedCheckoutPlan,
    selectedCheckoutBilling,
    selectedCheckoutAddOnKey,
    entitlements,
    openPricingPage,
    pendingSubscriptionCheckout,
    trackPendingSubscription,
    clearPendingSubscription,
    livePaymentRecordSnapshot,
    openBusinessSettings,
  } = usePos();

  useEffect(() => {
    if (isOpen) {
      refreshPricingTiers(false).catch(() => {});
    }
  }, [isOpen, refreshPricingTiers]);

  const [selectedPlanId, setSelectedPlanId] = useState<'free' | 'starter' | 'business' | 'premium'>(
    selectedCheckoutPlan || 'business'
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    selectedCheckoutBilling || 'monthly'
  );
  const [selectedAddOnKey, setSelectedAddOnKey] = useState<AddOnCapabilityKey | null>(
    selectedCheckoutAddOnKey || null
  );

  const [gatewayConfig, setGatewayConfig] = useState<PaymentConfigResponse | null>(null);
  const pollAbortControllerRef = useRef<AbortController | null>(null);
  const forceNewNextAttemptRef = useRef<boolean>(false);

  const [selectedProvider, setSelectedProvider] = useState<'daraja' | 'intasend'>('daraja');
  const [selectedChannel, setSelectedChannel] = useState<'mpesa_stk' | 'card'>('mpesa_stk');
  const [billingEmail, setBillingEmail] = useState(
    () => currentUser?.email || currentBusiness?.ownerEmail || ''
  );
  const [pendingAuthorizationUrl, setPendingAuthorizationUrl] = useState<string>('');
  const [confirmedProvider, setConfirmedProvider] = useState<'daraja' | 'intasend' | 'paystack'>(
    'daraja'
  );
  const [confirmedChannel, setConfirmedChannel] = useState<'mpesa_stk' | 'card'>('mpesa_stk');

  const [phoneNumber, setPhoneNumber] = useState(() => currentLocation?.phone || '');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentStep, setPaymentStep] = useState<'select' | 'pending' | 'success'>('select');
  const [paymentRef, setPaymentRef] = useState<string>('');
  const [mpesaReceiptNumber, setMpesaReceiptNumber] = useState<string>('');
  const [paidAtIso, setPaidAtIso] = useState<string>('');
  const [expiresAtIso, setExpiresAtIso] = useState<string>('');
  const [paidAmountKes, setPaidAmountKes] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  const [authRecoveryCode, setAuthRecoveryCode] = useState<string | null>(null);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const phoneValidation = validateKenyanMpesaPhone(phoneNumber);
  const cleanBillingEmail = billingEmail.trim();
  const billingEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanBillingEmail);

  const darajaAvailable = Boolean(gatewayConfig?.darajaConfigured);
  const intasendAvailable = Boolean(gatewayConfig?.intasendConfigured);
  const bothProvidersConfigured = darajaAvailable && intasendAvailable;
  const intasendCardAvailable = Boolean(gatewayConfig?.intasendCheckoutConfigured);

  const activeTierList = pricingTiers && pricingTiers.length > 0 ? pricingTiers : DEFAULT_PRICING_TIERS;
  const selectedTier =
    activeTierList.find((t) => t.id === selectedPlanId) ||
    DEFAULT_PRICING_TIERS.find((t) => t.id === selectedPlanId) ||
    DEFAULT_PRICING_TIERS[2];
  const isFree = selectedPlanId === 'free';
  const activeAddOn =
    billingCycle === 'addon' && selectedAddOnKey ? ONE_TIME_ADD_ON_MAP[selectedAddOnKey] : null;
  const tierRankMap: Record<string, number> = { free: 0, starter: 1, business: 2, premium: 3 };
  const isPerpetualUpgrade =
    billingCycle === 'one_time' &&
    entitlements.licenseType === 'perpetual' &&
    (tierRankMap[selectedPlanId] ?? 0) > (tierRankMap[entitlements.tierId] ?? 0);
  const upgradeQuote = isPerpetualUpgrade
    ? calculatePerpetualUpgradeQuote({
        currentTierId: entitlements.tierId,
        targetTierId: selectedPlanId,
        currentLicensePaidKes:
          Number(currentBusiness?.subscription?.licensePaidAmount || 0) || undefined,
        purchasedAddOns: entitlements.purchasedAddOns,
        pricingTiers: activeTierList,
      })
    : null;
  const maintenanceQuote =
    billingCycle === 'maintenance'
      ? calculatePerpetualMaintenanceKes({
          tierId: entitlements.tierId,
          purchasedAddOns: entitlements.purchasedAddOns,
          pricingTiers: activeTierList,
        })
      : null;

  const payableAmount =
    billingCycle === 'addon' && activeAddOn
      ? activeAddOn.oneTimePrice
      : billingCycle === 'maintenance' && maintenanceQuote
      ? maintenanceQuote.totalMaintenanceKes
      : billingCycle === 'one_time'
      ? upgradeQuote
        ? upgradeQuote.netUpgradeAmountKes
        : selectedTier.oneTimeLicensePrice ?? selectedTier.annualPrice
      : isFree
      ? selectedTier.consultationFee ?? 1999
      : billingCycle === 'annual'
      ? selectedTier.annualPrice
      : selectedTier.monthlyPrice;

  const durationDays =
    isFree && billingCycle !== 'addon' && billingCycle !== 'maintenance'
      ? 3650
      : billingCycle === 'annual' ||
        billingCycle === 'one_time' ||
        billingCycle === 'maintenance' ||
        billingCycle === 'addon'
      ? 365
      : 30;
  const cycleDisplayName =
    billingCycle === 'addon'
      ? 'Add-On'
      : billingCycle === 'maintenance'
      ? 'Maintenance'
      : billingCycle === 'one_time'
      ? upgradeQuote
        ? 'License Upgrade'
        : 'One-Time License'
      : billingCycle === 'annual'
      ? 'Annual'
      : 'Monthly';
  const durationLabel =
    billingCycle === 'addon'
      ? `One-Time Unlock · +KES ${(activeAddOn?.annualMaintenancePrice ?? 1000).toLocaleString()}/yr`
      : billingCycle === 'maintenance'
      ? '365 Days Cloud Sync & Updates'
      : billingCycle === 'one_time'
      ? upgradeQuote
        ? `Pay-the-Difference Upgrade (Year 2+ KES ${upgradeQuote.nextAnnualMaintenanceKes.toLocaleString()}/yr)`
        : `Perpetual License · Year 1 Maintenance Included`
      : isFree
      ? 'Lifetime Free Software'
      : billingCycle === 'annual'
      ? '365 Days (1 Year)'
      : '30 Days';
  const checkoutItemTitle =
    billingCycle === 'addon' && activeAddOn
      ? activeAddOn.title
      : billingCycle === 'maintenance'
      ? `${entitlements.tierAlias} Cloud Maintenance`
      : selectedTier.name;

  const completeActivation = useCallback(
    async (
      verifiedRef: string,
      receiptNo?: string,
      options?: {
        planOverride?: 'free' | 'starter' | 'business' | 'premium';
        expiresAtOverride?: string;
        paidAtOverride?: string;
        amountOverride?: number;
        providerOverride?: 'daraja' | 'intasend' | 'paystack';
        channelOverride?: 'mpesa_stk' | 'card';
        preVerified?: VerifyPaymentResponse;
      }
    ) => {
      pollAbortControllerRef.current?.abort();
      pollAbortControllerRef.current = null;
      forceNewNextAttemptRef.current = false;

      const resolvedPlan = options?.planOverride || selectedPlanId;
      if (receiptNo) {
        setMpesaReceiptNumber(receiptNo);
      }
      if (options?.paidAtOverride) {
        setPaidAtIso(options.paidAtOverride);
      } else {
        setPaidAtIso((prev) => prev || new Date().toISOString());
      }
      if (options?.amountOverride) {
        setPaidAmountKes(options.amountOverride);
      }
      if (options?.expiresAtOverride) {
        setExpiresAtIso(options.expiresAtOverride);
      }

      if (activateBusinessSubscription) {
        await activateBusinessSubscription(
          currentBusiness?.id || 'biz-default',
          resolvedPlan as any,
          verifiedRef,
          options?.preVerified
        );
      } else {
        await updateBusinessPlan(currentBusiness?.id || 'biz-default', resolvedPlan as any);
      }

      const resolvedProvider =
        options?.providerOverride ||
        options?.preVerified?.provider ||
        selectedProvider;
      const resolvedChannel: 'mpesa_stk' | 'card' =
        options?.channelOverride ||
        (options?.preVerified?.channel === 'card' ? 'card' : selectedChannel);
      setConfirmedProvider(resolvedProvider);
      setConfirmedChannel(resolvedChannel);

      setPaymentRef(verifiedRef);
      setPendingAuthorizationUrl('');
      setIsProcessingPayment(false);
      setPaymentError(null);
      setResumeNotice(null);
      setPaymentStep('success');
    },
    [
      activateBusinessSubscription,
      updateBusinessPlan,
      currentBusiness?.id,
      selectedPlanId,
      selectedProvider,
      selectedChannel,
    ]
  );

  const pollUntilVerified = useCallback(
    async (ref: string) => {
      pollAbortControllerRef.current?.abort();
      const controller = new AbortController();
      pollAbortControllerRef.current = controller;

      const finalCheck = await pollSubscriptionPaymentStatus(ref, {
        getIdToken: () => auth.currentUser?.getIdToken().catch(() => undefined) ?? Promise.resolve(undefined),
        intervalMs: 3000,
        maxAttempts: 45,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (finalCheck.verified && finalCheck.status === 'success') {
        await completeActivation(finalCheck.reference || ref, finalCheck.mpesaReceiptNumber, {
          planOverride: normalizePlanTier(finalCheck.planId || selectedPlanId) as any,
          expiresAtOverride: finalCheck.activatedSubscription?.expiresAt,
          paidAtOverride: finalCheck.paidAt,
          amountOverride: finalCheck.amountKes,
          preVerified: finalCheck,
        });
        return;
      }
      if (finalCheck.status === 'failed' || finalCheck.status === 'abandoned') {
        forceNewNextAttemptRef.current = true;
        clearPendingSubscription();
        setPaymentError(
          finalCheck.error || finalCheck.gatewayResponse || 'Payment was declined or cancelled.'
        );
        setIsProcessingPayment(false);
        setPaymentStep('select');
        return;
      }
      setStatusMessage(
        selectedChannel === 'card'
          ? 'Still awaiting IntaSend checkout completion. Click "Verify Payment Status" once payment finishes.'
          : 'Still awaiting M-Pesa PIN confirmation. Click "Verify Payment Status" once you have entered your PIN.'
      );
    },
    [completeActivation, clearPendingSubscription, selectedPlanId, selectedChannel]
  );

  // Initialize modal state on open, restoring any active pending/confirmed checkout for this store
  useEffect(() => {
    if (isOpen) {
      setPhoneTouched(false);
      setPaymentError(null);
      setAuthRecoveryCode(null);
      setCopiedReceipt(false);
      forceNewNextAttemptRef.current = false;
      if (currentLocation?.phone) {
        setPhoneNumber((prev) => prev || currentLocation.phone || '');
      }
      if (currentUser?.email || currentBusiness?.ownerEmail) {
        setBillingEmail((prev) => prev || currentUser?.email || currentBusiness?.ownerEmail || '');
      }
      const matchingPending =
        pendingSubscriptionCheckout &&
        (!currentBusiness?.id || pendingSubscriptionCheckout.businessId === currentBusiness.id)
          ? pendingSubscriptionCheckout
          : null;

      getPaymentGatewayConfig()
        .then((cfg) => {
          setGatewayConfig(cfg);
          if (!matchingPending) {
            const hasDaraja = Boolean(cfg.darajaConfigured);
            const hasIntasend = Boolean(cfg.intasendConfigured);
            if (!hasDaraja && hasIntasend) {
              setSelectedProvider('intasend');
            } else if (hasDaraja && !hasIntasend) {
              setSelectedProvider('daraja');
              setSelectedChannel('mpesa_stk');
            }
          }
        })
        .catch(() => {});
      trackPlatformEvent('subscription_modal_open', {
        businessId: currentBusiness?.id,
        businessName: currentBusiness?.name,
        planId: selectedCheckoutPlan || 'business',
        dedupeKey: `sub-modal-${currentBusiness?.id || 'anon'}`,
        dedupeTtlMs: 30_000,
      });

      if (matchingPending) {
        const restoredPlan = normalizePlanTier(matchingPending.planId) as 'free' | 'starter' | 'business' | 'premium';
        const restoredBilling: BillingCycle = matchingPending.billingCycle || 'monthly';
        const restoredProvider: 'daraja' | 'intasend' =
          matchingPending.provider === 'intasend' ? 'intasend' : 'daraja';
        const restoredChannel: 'mpesa_stk' | 'card' =
          matchingPending.channel === 'card' ? 'card' : 'mpesa_stk';
        setSelectedPlanId(restoredPlan);
        setBillingCycle(restoredBilling);
        setSelectedAddOnKey(matchingPending.addOnKey || null);
        setSelectedProvider(restoredProvider);
        setSelectedChannel(restoredChannel);
        setConfirmedProvider(restoredProvider);
        setConfirmedChannel(restoredChannel);
        if (matchingPending.phone) setPhoneNumber(matchingPending.phone);
        if (matchingPending.payerEmail) setBillingEmail(matchingPending.payerEmail);
        setPendingAuthorizationUrl(matchingPending.authorizationUrl || '');
        setPaymentRef(matchingPending.reference);
        setPaidAmountKes(matchingPending.amountKes);

        const bizConfirmed =
          currentBusiness?.subscription?.lastPaymentReference === matchingPending.reference &&
          currentBusiness?.subscription?.status === 'active';
        const liveConfirmed =
          livePaymentRecordSnapshot?.reference === matchingPending.reference &&
          livePaymentRecordSnapshot.status === 'success';
        const liveFailed =
          livePaymentRecordSnapshot?.reference === matchingPending.reference &&
          (livePaymentRecordSnapshot.status === 'failed' ||
            livePaymentRecordSnapshot.status === 'abandoned');

        if (liveConfirmed || bizConfirmed) {
          const receipt =
            livePaymentRecordSnapshot?.mpesaReceiptNumber ||
            currentBusiness?.subscription?.lastMpesaReceipt ||
            currentBusiness?.subscription?.mpesaReceiptNumber ||
            '';
          if (receipt) setMpesaReceiptNumber(receipt);
          setPaidAtIso(
            livePaymentRecordSnapshot?.paidAt ||
              currentBusiness?.subscription?.activatedAt ||
              new Date().toISOString()
          );
          if (currentBusiness?.subscription?.expiresAt) {
            setExpiresAtIso(currentBusiness.subscription.expiresAt);
          }
          setPaymentStep('success');
          setIsProcessingPayment(false);
        } else if (liveFailed) {
          clearPendingSubscription();
          setPaymentStep('select');
          setIsProcessingPayment(false);
          setPaymentError(
            livePaymentRecordSnapshot?.gatewayResponse ||
              'Your previous checkout attempt was declined or cancelled. You can retry below.'
          );
        } else {
          setResumeNotice(
            `Resumed pending checkout (${matchingPending.reference}) from your active session.`
          );
          setStatusMessage(
            restoredChannel === 'card'
              ? 'Complete payment on IntaSend Hosted Checkout or click "Verify Payment Status" once finished.'
              : `M-Pesa prompt was sent${
                  matchingPending.phone ? ` to ${matchingPending.phone}` : ''
                }. Enter your M-Pesa PIN or verify status below.`
          );
          setPaymentStep('pending');
          setIsProcessingPayment(true);
          pollUntilVerified(matchingPending.reference);
        }
      } else {
        setSelectedPlanId(selectedCheckoutPlan || 'business');
        setBillingCycle(selectedCheckoutBilling || 'monthly');
        setSelectedAddOnKey(selectedCheckoutAddOnKey || null);
        setSelectedChannel('mpesa_stk');
        setPendingAuthorizationUrl('');
        setPaymentStep('select');
        setPaymentRef('');
        setMpesaReceiptNumber('');
        setResumeNotice(null);
        setPaidAtIso('');
        setExpiresAtIso('');
        setPaidAmountKes(null);
        setIsProcessingPayment(false);
      }
    } else {
      pollAbortControllerRef.current?.abort();
      pollAbortControllerRef.current = null;
    }
    return () => {
      pollAbortControllerRef.current?.abort();
      pollAbortControllerRef.current = null;
    };
    // Only re-initialize when modal visibility changes or active store changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentBusiness?.id]);

  // Real-time Firestore reaction while awaiting PIN or viewing confirmation receipt
  useEffect(() => {
    if (!isOpen || !paymentRef) return;

    const bizSub = currentBusiness?.subscription;
    const bizMatchesRef =
      bizSub?.lastPaymentReference === paymentRef && bizSub?.status === 'active';
    const recordMatchesRef = livePaymentRecordSnapshot?.reference === paymentRef;

    const liveReceipt =
      (recordMatchesRef ? livePaymentRecordSnapshot?.mpesaReceiptNumber : '') ||
      (bizMatchesRef ? bizSub?.lastMpesaReceipt || bizSub?.mpesaReceiptNumber : '') ||
      '';

    if (liveReceipt && liveReceipt !== mpesaReceiptNumber) {
      setMpesaReceiptNumber(liveReceipt);
    }
    if (bizMatchesRef && bizSub?.expiresAt && bizSub.expiresAt !== expiresAtIso) {
      setExpiresAtIso(bizSub.expiresAt);
    }

    if (paymentStep === 'pending') {
      if (
        (recordMatchesRef && livePaymentRecordSnapshot?.status === 'success') ||
        bizMatchesRef
      ) {
        completeActivation(paymentRef, liveReceipt || undefined, {
          planOverride: normalizePlanTier(
            livePaymentRecordSnapshot?.planId || bizSub?.planId || selectedPlanId
          ) as any,
          expiresAtOverride: bizSub?.expiresAt,
          paidAtOverride: livePaymentRecordSnapshot?.paidAt || bizSub?.activatedAt,
          amountOverride: livePaymentRecordSnapshot?.amountKes || bizSub?.amountKes,
        });
      } else if (
        recordMatchesRef &&
        (livePaymentRecordSnapshot?.status === 'failed' ||
          livePaymentRecordSnapshot?.status === 'abandoned')
      ) {
        pollAbortControllerRef.current?.abort();
        clearPendingSubscription();
        setPaymentError(
          livePaymentRecordSnapshot.gatewayResponse || 'Payment was declined or cancelled.'
        );
        setIsProcessingPayment(false);
        setPaymentStep('select');
      }
    }
  }, [
    isOpen,
    paymentStep,
    paymentRef,
    livePaymentRecordSnapshot,
    currentBusiness?.subscription,
    mpesaReceiptNumber,
    expiresAtIso,
    selectedPlanId,
    completeActivation,
    clearPendingSubscription,
  ]);

  if (!isOpen) return null;

  const handleCloseModal = () => {
    if (paymentStep === 'success') {
      clearPendingSubscription();
      setPaymentStep('select');
      setPaymentRef('');
      setMpesaReceiptNumber('');
    }
    onClose();
  };

  const handleContinueToPos = () => {
    clearPendingSubscription();
    setPaymentStep('select');
    setPaymentRef('');
    setMpesaReceiptNumber('');
    setIsProcessingPayment(false);
    onClose();
    onSuccess?.();
  };

  const handleManualVerify = async () => {
    if (!paymentRef) return;
    setIsCheckingStatus(true);
    setPaymentError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
      const check = await verifyServerPayment(paymentRef, idToken);
      if (check.verified && check.status === 'success') {
        await completeActivation(check.reference || paymentRef, check.mpesaReceiptNumber, {
          planOverride: normalizePlanTier(check.planId || selectedPlanId) as any,
          expiresAtOverride: check.activatedSubscription?.expiresAt,
          paidAtOverride: check.paidAt,
          amountOverride: check.amountKes,
          preVerified: check,
        });
      } else if (check.status === 'failed' || check.status === 'abandoned') {
        pollAbortControllerRef.current?.abort();
        forceNewNextAttemptRef.current = true;
        clearPendingSubscription();
        setPaymentError(check.error || check.gatewayResponse || 'Payment was not completed.');
        setIsProcessingPayment(false);
        setPaymentStep('select');
      } else {
        setStatusMessage(
          selectedChannel === 'card'
            ? 'Payment is still awaiting completion on IntaSend Hosted Checkout.'
            : 'Payment is still pending PIN authorization on your phone. Please complete it and retry.'
        );
      }
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const handleStartPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessingPayment) return;
    setPaymentError(null);
    setResumeNotice(null);
    setAuthRecoveryCode(null);
    setMpesaReceiptNumber('');
    setPendingAuthorizationUrl('');

    const effectiveProvider: 'daraja' | 'intasend' =
      selectedProvider === 'intasend' && (intasendAvailable || !gatewayConfig)
        ? 'intasend'
        : 'daraja';
    const effectiveChannel: 'mpesa_stk' | 'card' =
      effectiveProvider === 'intasend' && selectedChannel === 'card' ? 'card' : 'mpesa_stk';

    if (effectiveChannel === 'mpesa_stk') {
      setPhoneTouched(true);
      if (!phoneValidation.valid) {
        setPaymentError(
          phoneValidation.error ||
            'Enter a valid Kenyan M-Pesa number (07XXXXXXXX, 01XXXXXXXX, or +2547XXXXXXXX).'
        );
        return;
      }
    } else if (!billingEmailValid) {
      setPaymentError('Enter a valid billing email address for IntaSend card checkout.');
      return;
    }

    const normalizedMpesaPhone = phoneValidation.valid ? phoneValidation.msisdn : '';
    const displayMpesaPhone = phoneValidation.valid ? phoneValidation.formattedDisplay : phoneNumber;
    const receiptEmail =
      cleanBillingEmail ||
      currentUser?.email ||
      currentBusiness?.ownerEmail ||
      'billing@sokopos.co.ke';

    pollAbortControllerRef.current?.abort();
    setIsProcessingPayment(true);

    try {
      const syncResult = await ensureBusinessSyncedForCheckout();
      if (!syncResult.ok || !syncResult.idToken) {
        setPaymentError(
          syncResult.error || 'Please verify your Business Owner sign-in before initiating checkout.'
        );
        setAuthRecoveryCode(syncResult.code || null);
        setIsProcessingPayment(false);
        return;
      }

      setPaymentStep('pending');
      setStatusMessage(
        effectiveChannel === 'card'
          ? 'Creating secure IntaSend Hosted Checkout session...'
          : `Sending ${
              effectiveProvider === 'intasend' ? 'IntaSend' : 'Safaricom'
            } M-Pesa Express STK prompt to ${displayMpesaPhone}...`
      );

      trackPlatformEvent('subscription_checkout_start', {
        businessId: currentBusiness?.id,
        businessName: currentBusiness?.name,
        planId: selectedPlanId,
        channel: effectiveChannel,
        amountKes: payableAmount,
        dedupeKey: `sub-checkout-${currentBusiness?.id || 'anon'}-${selectedPlanId}`,
        dedupeTtlMs: 10_000,
      });

      const shouldForceNew = forceNewNextAttemptRef.current;
      const initRes = await initiateServerPayment(
        {
          flowType: 'subscription',
          provider: effectiveProvider,
          channel: effectiveChannel,
          amountKes: payableAmount,
          ...(normalizedMpesaPhone ? { phone: normalizedMpesaPhone } : {}),
          email: receiptEmail,
          businessId: currentBusiness?.id,
          planId: selectedPlanId,
          metadata: {
            billingCycle,
            durationDays,
            businessName: currentBusiness?.name,
            ...(selectedAddOnKey && billingCycle === 'addon' ? { addOnKey: selectedAddOnKey } : {}),
            ...(shouldForceNew ? { forceNew: true } : {}),
          },
        },
        syncResult.idToken
      );

      if (!initRes.success || !initRes.reference) {
        // Duplicate pending payment guard: seamlessly resume existing checkout
        if (initRes.code === 'DUPLICATE_PENDING_PAYMENT' && initRes.existingIntent?.reference) {
          forceNewNextAttemptRef.current = false;
          const existing = initRes.existingIntent;
          const existingProvider = existing.provider || effectiveProvider;
          const existingChannel = existing.channel === 'card' ? 'card' : 'mpesa_stk';
          const resumedCheckout: PendingSubscriptionCheckout = {
            reference: existing.reference,
            businessId: currentBusiness?.id || 'biz-default',
            businessName: currentBusiness?.name,
            planId: normalizePlanTier(existing.planId || selectedPlanId) as any,
            billingCycle: (existing.billingCycle || 'monthly') as BillingCycle,
            ...(existing.addOnKey ? { addOnKey: existing.addOnKey } : {}),
            amountKes: existing.amountKes || payableAmount,
            provider: existingProvider,
            channel: existingChannel,
            phone: existing.phone || displayMpesaPhone || undefined,
            payerEmail: receiptEmail,
            authorizationUrl: existing.authorizationUrl,
            initiatedAt: existing.createdAt || new Date().toISOString(),
          };
          if (existingProvider === 'intasend' || existingProvider === 'daraja') {
            setSelectedProvider(existingProvider);
          }
          setSelectedChannel(existingChannel);
          setPendingAuthorizationUrl(existing.authorizationUrl || '');
          trackPendingSubscription(resumedCheckout);
          setPaymentRef(existing.reference);
          setPaidAmountKes(existing.amountKes || payableAmount);
          setResumeNotice(
            `Active payment (${existing.reference}) already awaiting confirmation. Resumed live tracking to prevent duplicate payment.`
          );
          setStatusMessage(
            existingChannel === 'card'
              ? 'Continue to IntaSend Hosted Checkout or click Verify Payment Status once done.'
              : `Awaiting M-Pesa PIN authorization${
                  existing.phone ? ` on ${existing.phone}` : ''
                }. Enter your M-Pesa PIN or click Verify Payment Status.`
          );
          pollUntilVerified(existing.reference);
          return;
        }

        if (initRes.code === 'PRICE_MISMATCH') {
          await refreshPricingTiers(true).catch(() => {});
          setPaymentError(
            initRes.expectedAmountKes
              ? `Package pricing was updated to KES ${initRes.expectedAmountKes.toLocaleString()}. The latest rate is now loaded—click Pay below to continue.`
              : initRes.error || 'Package pricing changed on the server. The latest tariff has been loaded—please try again.'
          );
          setIsProcessingPayment(false);
          setPaymentStep('select');
          return;
        }

        setPaymentError(
          initRes.error || 'Could not initialize subscription payment.'
        );
        if (
          initRes.code === 'TENANT_ACCESS_DENIED' ||
          initRes.code === 'AUTH_REQUIRED' ||
          initRes.code === 'INVALID_SESSION'
        ) {
          setAuthRecoveryCode(initRes.code);
        }
        setIsProcessingPayment(false);
        setPaymentStep('select');
        return;
      }

      forceNewNextAttemptRef.current = false;
      const activeProvider = initRes.provider || effectiveProvider;
      const pendingPayload: PendingSubscriptionCheckout = {
        reference: initRes.reference,
        businessId: currentBusiness?.id || 'biz-default',
        businessName: currentBusiness?.name,
        planId: selectedPlanId,
        billingCycle,
        ...(selectedAddOnKey && billingCycle === 'addon' ? { addOnKey: selectedAddOnKey } : {}),
        amountKes: payableAmount,
        provider: activeProvider,
        channel: effectiveChannel,
        phone: normalizedMpesaPhone || phoneNumber || undefined,
        payerEmail: receiptEmail,
        authorizationUrl: initRes.authorizationUrl,
        initiatedAt: new Date().toISOString(),
      };
      trackPendingSubscription(pendingPayload);
      setPaymentRef(initRes.reference);
      setPaidAmountKes(payableAmount);

      if (initRes.status === 'success') {
        await completeActivation(initRes.reference, undefined, {
          providerOverride: activeProvider,
          channelOverride: effectiveChannel,
        });
        return;
      }

      if (initRes.mode === 'redirect' && initRes.authorizationUrl) {
        setPendingAuthorizationUrl(initRes.authorizationUrl);
        setStatusMessage(
          initRes.displayText ||
            'Redirecting to IntaSend Hosted Checkout for Card or M-Pesa payment...'
        );
        pollUntilVerified(initRes.reference);
        if (typeof window !== 'undefined') {
          window.location.assign(initRes.authorizationUrl);
        }
        return;
      }

      setStatusMessage(
        initRes.displayText ||
          `M-Pesa STK prompt sent to ${displayMpesaPhone}. Enter your M-Pesa PIN to authorize Ksh ${payableAmount.toLocaleString()}.`
      );
      pollUntilVerified(initRes.reference);
    } catch (err: any) {
      console.error('Subscription payment error:', err);
      setPaymentError(err?.message || 'Unexpected payment error.');
      setIsProcessingPayment(false);
      setPaymentStep('select');
    }
  };

  const handleCopyReceiptCode = async () => {
    const code = mpesaReceiptNumber || paymentRef;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePrintConfirmation = () => {
    printSubscriptionReceipt({
      businessName: currentBusiness?.name || 'Store',
      businessCode: currentBusiness?.code,
      ownerEmail: currentBusiness?.ownerEmail || currentUser?.email,
      planName: `${selectedTier.name} Plan`,
      billingCycle,
      durationLabel,
      amountKes: paidAmountKes ?? payableAmount,
      channel: confirmedChannel,
      provider: confirmedProvider,
      reference: paymentRef,
      mpesaReceiptNumber: mpesaReceiptNumber || undefined,
      phoneOrEmail:
        (confirmedChannel === 'card' ? cleanBillingEmail : phoneNumber) ||
        currentBusiness?.ownerEmail ||
        currentUser?.email,
      paidAt: paidAtIso || new Date().toISOString(),
      expiresAt: expiresAtIso || currentBusiness?.subscription?.expiresAt,
      status: 'Paid & Verified',
    });
  };

  const effectiveExpiry = expiresAtIso || currentBusiness?.subscription?.expiresAt;
  const effectiveAmount = paidAmountKes ?? payableAmount;

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={handleCloseModal}
      id="subscription-activation-modal"
      containerClassName="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      backdropClassName="bg-slate-950/65 dark:bg-slate-950/85 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-2xl my-auto"
    >
      <div className="relative bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[94vh] overflow-hidden text-slate-800">
        {/* Close Button */}
        <button
          type="button"
          onClick={handleCloseModal}
          aria-label="Close modal"
          className="absolute top-3.5 right-3.5 z-10 p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition cursor-pointer"
          title={
            paymentStep === 'pending'
              ? 'Minimize to banner (payment verification continues live)'
              : 'Close modal'
          }
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Body */}
        <div className="px-5 pb-5 pt-12 sm:px-6 sm:pb-6 sm:pt-12 overflow-y-auto space-y-5 flex-1 text-xs">
          {paymentStep === 'pending' ? (
            <div className="py-8 px-4 text-center space-y-4">
              <div className="relative inline-flex items-center justify-center">
                <div className="w-16 h-16 rounded-full bg-emerald-500/10 border-2 border-emerald-500 flex items-center justify-center">
                  {selectedChannel === 'card' ? (
                    <CreditCard className="w-8 h-8 text-emerald-600" />
                  ) : (
                    <Phone className="w-8 h-8 text-emerald-600" />
                  )}
                </div>
                <div className="absolute -top-1 -right-1">
                  <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-black text-slate-900">
                  {selectedChannel === 'card'
                    ? 'Awaiting IntaSend Hosted Checkout'
                    : 'Awaiting M-Pesa PIN Authorization'}
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                  {statusMessage}
                </p>
                {paymentRef && (
                  <p className="text-[11px] font-mono tabular-nums text-slate-500">
                    Reference: <span className="font-bold text-slate-800">{paymentRef}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{selectedProvider === 'intasend' ? 'IntaSend' : 'Safaricom Daraja'}</span>
                  </p>
                )}
              </div>

              {resumeNotice && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium max-w-md mx-auto">
                  {resumeNotice}
                </div>
              )}

              {paymentError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium max-w-md mx-auto">
                  {paymentError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                {selectedChannel === 'card' && safeExternalHttpUrl(pendingAuthorizationUrl) && (
                  <a
                    href={safeExternalHttpUrl(pendingAuthorizationUrl) || '#'}
                    rel="noopener noreferrer"
                    id="btn-modal-open-intasend-checkout"
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <span>Open IntaSend Checkout</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  id="btn-modal-manual-verify"
                  onClick={handleManualVerify}
                  disabled={isCheckingStatus}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCheckingStatus ? 'animate-spin' : ''}`} />
                  <span>{isCheckingStatus ? 'Verifying...' : 'Verify Payment Status'}</span>
                </button>
                <button
                  type="button"
                  id="btn-modal-cancel-pending"
                  onClick={() => {
                    pollAbortControllerRef.current?.abort();
                    forceNewNextAttemptRef.current = true;
                    clearPendingSubscription();
                    setPendingAuthorizationUrl('');
                    setIsProcessingPayment(false);
                    setPaymentStep('select');
                    setResumeNotice(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs cursor-pointer"
                >
                  Start Different Payment
                </button>
              </div>
            </div>
          ) : paymentStep === 'success' ? (
            <div id="subscription-confirmation-summary" className="space-y-5 py-2">
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Payment Verified &amp; Subscription Active
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {currentBusiness?.name || 'Your store'} · {checkoutItemTitle} ({cycleDisplayName})
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[11px] text-slate-500">Amount Paid</div>
                  <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                    KES {Number(effectiveAmount || 0).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Clean Receipt Summary Grid */}
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-xs">
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-slate-500">Transaction Reference</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {paymentRef}
                  </span>
                </div>

                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-slate-500">Payment Gateway</span>
                  <span className="font-semibold text-slate-900">
                    {confirmedProvider === 'intasend'
                      ? `IntaSend · ${confirmedChannel === 'card' ? 'Card / Checkout' : 'M-Pesa STK'}`
                      : 'Safaricom Daraja · M-Pesa Express'}
                  </span>
                </div>

                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-slate-500">
                    {confirmedChannel === 'card' ? 'Gateway Reference Code' : 'M-Pesa Receipt Code'}
                  </span>
                  {mpesaReceiptNumber ? (
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums font-bold text-emerald-700">
                        {mpesaReceiptNumber}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyReceiptCode}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                      >
                        {copiedReceipt ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <span className="text-slate-500 inline-flex items-center gap-1.5">
                      <Loader2 className="w-3 h-3 animate-spin text-slate-400" />
                      <span>
                        {confirmedChannel === 'card'
                          ? 'Confirmed via IntaSend checkout'
                          : 'Syncing M-Pesa receipt code...'}
                      </span>
                    </span>
                  )}
                </div>

                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-slate-500">Plan Validity</span>
                  <span className="font-semibold text-slate-900 font-mono tabular-nums">
                    {durationLabel}
                    {effectiveExpiry ? ` · Active until ${formatReadableDate(effectiveExpiry)}` : ''}
                  </span>
                </div>

                {(confirmedChannel === 'card' ? cleanBillingEmail : phoneNumber) && (
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-slate-500">
                      {confirmedChannel === 'card' ? 'Billing Email' : 'M-Pesa Number'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-800">
                      {confirmedChannel === 'card' ? cleanBillingEmail : phoneNumber}
                    </span>
                  </div>
                )}
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    id="btn-receipt-copy-ref"
                    onClick={handleCopyReceiptCode}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition cursor-pointer whitespace-nowrap"
                  >
                    {copiedReceipt ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedReceipt ? 'Copied' : 'Copy Code'}</span>
                  </button>
                  <button
                    type="button"
                    id="btn-receipt-print"
                    onClick={handlePrintConfirmation}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Receipt</span>
                  </button>
                  <button
                    type="button"
                    id="btn-receipt-billing-history"
                    onClick={() => {
                      clearPendingSubscription();
                      setPaymentStep('select');
                      onClose();
                      openBusinessSettings('billing');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition cursor-pointer whitespace-nowrap"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Billing History</span>
                  </button>
                </div>

                <button
                  type="button"
                  id="btn-receipt-continue-pos"
                  onClick={handleContinueToPos}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition cursor-pointer whitespace-nowrap"
                >
                  <span>Continue to POS</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleStartPayment} className="space-y-4">
              {/* Compact Selected Package Summary */}
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                      Selected Package
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-indigo-600 text-white">
                      {checkoutItemTitle}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 tabular-nums">
                    Ksh {payableAmount.toLocaleString()}{' '}
                    <span className="text-slate-500 font-medium">({durationLabel})</span>
                  </p>
                  {upgradeQuote && (
                    <p className="text-[11px] text-emerald-700 font-medium tabular-nums">
                      Includes credit: −Ksh {(upgradeQuote.currentLicenseCreditKes + upgradeQuote.addOnCreditKes).toLocaleString()}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openPricingPage();
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-indigo-200 text-indigo-700 font-bold text-[11px] shrink-0 transition cursor-pointer"
                >
                  Change Plan
                </button>
              </div>

              {/* Gateway & Channel Checkout Section */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
                {bothProvidersConfigured ? (
                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                      Payment Gateway
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Subscription payment gateway"
                      className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/75 border border-slate-200"
                    >
                      <button
                        type="button"
                        id="btn-gateway-daraja"
                        onClick={() => {
                          setSelectedProvider('daraja');
                          setSelectedChannel('mpesa_stk');
                          setPaymentError(null);
                        }}
                        className={`px-3 py-2 rounded-lg text-left transition cursor-pointer ${
                          selectedProvider === 'daraja'
                            ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <div className="text-xs font-bold leading-tight">Safaricom Daraja</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          M-Pesa STK{gatewayConfig?.darajaEnv === 'sandbox' ? ' · Sandbox' : ''}
                        </div>
                      </button>

                      <button
                        type="button"
                        id="btn-gateway-intasend"
                        onClick={() => {
                          setSelectedProvider('intasend');
                          setPaymentError(null);
                        }}
                        className={`px-3 py-2 rounded-lg text-left transition cursor-pointer ${
                          selectedProvider === 'intasend'
                            ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <div className="text-xs font-bold leading-tight">IntaSend</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          M-Pesa STK &amp; Card{gatewayConfig?.intasendEnv === 'sandbox' ? ' · Sandbox' : ''}
                        </div>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-200/80">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      {selectedChannel === 'card' ? (
                        <CreditCard className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Phone className="w-3.5 h-3.5 text-emerald-700" />
                      )}
                      <span>
                        {selectedProvider === 'intasend'
                          ? 'IntaSend Gateway'
                          : 'M-Pesa Express STK Push'}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {selectedProvider === 'intasend'
                        ? `IntaSend${gatewayConfig?.intasendEnv === 'sandbox' ? ' (Sandbox)' : ''}`
                        : `Safaricom Daraja${gatewayConfig?.darajaEnv === 'sandbox' ? ' (Sandbox)' : ''}`}
                    </span>
                  </div>
                )}

                {selectedProvider === 'intasend' && intasendCardAvailable && (
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white border border-slate-200">
                    <button
                      type="button"
                      id="btn-intasend-channel-stk"
                      onClick={() => {
                        setSelectedChannel('mpesa_stk');
                        setPaymentError(null);
                      }}
                      className={`px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        selectedChannel === 'mpesa_stk'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>M-Pesa STK Push</span>
                    </button>

                    <button
                      type="button"
                      id="btn-intasend-channel-card"
                      onClick={() => {
                        setSelectedChannel('card');
                        setPaymentError(null);
                      }}
                      className={`px-3 py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        selectedChannel === 'card'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Card / Hosted Checkout</span>
                    </button>
                  </div>
                )}

                {selectedProvider === 'intasend' && selectedChannel === 'card' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                    <div>
                      <label
                        htmlFor="sub-billing-email-input"
                        className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                      >
                        Billing Receipt Email
                      </label>
                      <input
                        id="sub-billing-email-input"
                        type="email"
                        required
                        value={billingEmail}
                        onChange={(e) => {
                          setBillingEmail(e.target.value);
                          if (paymentError) setPaymentError(null);
                        }}
                        placeholder="owner@business.co.ke"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-500"
                      />
                      <p className="text-[10px] text-slate-500 mt-1">
                        Accepts Visa, Mastercard, and M-Pesa via IntaSend secure checkout.
                      </p>
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-slate-200 flex flex-col justify-center">
                      <div className="text-[10px] text-slate-500 font-medium">Activation Amount:</div>
                      <div className="text-base font-black text-slate-900 tabular-nums">
                        Ksh {payableAmount.toLocaleString()}
                        <span className="text-[11px] font-semibold text-slate-500 ml-1">
                          ({durationLabel})
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <div>
                      <label
                        htmlFor="sub-mpesa-phone-input"
                        className="block text-[10px] font-bold text-slate-600 uppercase mb-1"
                      >
                        M-Pesa Phone Number
                      </label>
                      <HardenedKenyanPhoneInput
                        id="sub-mpesa-phone-input"
                        value={phoneNumber}
                        onChange={(formatted) => {
                          setPhoneNumber(formatted);
                          if (paymentError) setPaymentError(null);
                        }}
                        showValidationBanner={true}
                      />
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-slate-200 flex flex-col justify-center">
                      <div className="text-[10px] text-slate-500 font-medium">Activation Amount:</div>
                      <div className="text-base font-black text-slate-900 tabular-nums">
                        Ksh {payableAmount.toLocaleString()}
                        <span className="text-[11px] font-semibold text-slate-500 ml-1">
                          ({durationLabel})
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {paymentError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[11px] flex flex-col gap-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>{paymentError}</span>
                    </div>
                    {(authRecoveryCode === 'FIREBASE_AUTH_REQUIRED' ||
                      authRecoveryCode === 'OWNER_MISMATCH' ||
                      authRecoveryCode === 'TENANT_ACCESS_DENIED' ||
                      authRecoveryCode === 'AUTH_REQUIRED' ||
                      authRecoveryCode === 'INVALID_SESSION') && (
                      <div className="pl-6">
                        <button
                          type="button"
                          onClick={async () => {
                            setPaymentError(null);
                            setAuthRecoveryCode(null);
                            await loginWithFirebaseGoogle(currentBusiness?.name);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-100 font-bold text-[11px] transition cursor-pointer"
                        >
                          Sign in with Business Owner Google Account
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Submit CTA */}
              <div className="space-y-2 pt-1">
                {gatewayConfig && !gatewayConfig.configured && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Subscription payment gateway credentials are not configured on the billing server yet. Please contact Platform Support.
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isProcessingPayment || gatewayConfig?.configured === false}
                  className="w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-black text-sm transition shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    {selectedProvider === 'intasend' && selectedChannel === 'card'
                      ? `Continue to IntaSend · Ksh ${payableAmount.toLocaleString()} (${durationDays} Days)`
                      : `Pay Ksh ${payableAmount.toLocaleString()} & Activate Store (${durationDays} Days)`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="text-[10px] text-center text-slate-500 flex items-center justify-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Instant Database Activation · Zero Downtime · Continuous Cloud Sync</span>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};
