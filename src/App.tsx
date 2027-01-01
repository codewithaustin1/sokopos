/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, useState, useEffect, useCallback, useRef, useTransition } from 'react';
import { MotionConfig, AnimatePresence, motion } from 'framer-motion';
import { PosProvider, usePos, STORAGE_KEYS } from './context/PosContext';
import { Lock, AlertTriangle, RefreshCw, X } from 'lucide-react';
import {
  useLazyMount,
  SPRING_ENTER_TRANSITION,
  QUICK_EXIT_TRANSITION,
  ViewTransitionStage,
} from './components/common/MotionPrimitives';
import { WorkspaceSkeletonDispatcher } from './components/common/WorkspaceSkeletons';
import { PaymentMethod, BusinessPlanTier } from './types';
import { useBackgroundScanner } from './hooks/useBackgroundScanner';
import { getSystemPaths, generateSitemapJson } from './utils/sitemapManifest';
import {
  isPublicSeoPath,
  normalizePathname,
  resolveLegacyHashToPath,
  syncDocumentHeadSeo,
} from './utils/seoConfig';
import { isSuperAdminEmail } from './data/initialData';
import { ToastContainer } from './components/common/ToastContainer';
import {
  verifyServerPayment,
  loadPendingSubscriptionCheckout,
  clearPendingSubscriptionCheckout,
} from './lib/paymentService';
import { trackPlatformEvent } from './lib/telemetryService';
import { auth } from './lib/firebase';
import { prefetchEssentialPosChunks, schedulePosBackgroundPrefetch } from './utils/chunkPrefetch';
import { lazyWithRetry, SilentLazyBoundary } from './utils/lazyWithRetry';
import { WorkspaceTabErrorBoundary } from './components/common/WorkspaceTabErrorBoundary';
import { isInstalledAppLaunch } from './utils/appLaunchMode';
import { AppLaunchExperience } from './components/app/AppLaunchExperience';

// Lazy-loaded Public Landing & POS Workspace Chrome / Feature Modules (split out of initial entry bundle)
const SignInView = lazyWithRetry(() => import('./components/SignInView').then((m) => ({ default: m.SignInView })));
const Header = lazyWithRetry(() => import('./components/Header').then((m) => ({ default: m.Header })));
const SidebarNav = lazyWithRetry(() => import('./components/SidebarNav').then((m) => ({ default: m.SidebarNav })));
const MobileBottomNav = lazyWithRetry(() => import('./components/MobileBottomNav').then((m) => ({ default: m.MobileBottomNav })));
const PendingSubscriptionBanner = lazyWithRetry(() => import('./components/common/PendingSubscriptionBanner').then((m) => ({ default: m.PendingSubscriptionBanner })));
const ForeignOutboxWarningBanner = lazyWithRetry(() => import('./components/common/ForeignOutboxWarningBanner').then((m) => ({ default: m.ForeignOutboxWarningBanner })));
const ShiftStatusBanner = lazyWithRetry(() => import('./components/shift/ShiftStatusBanner').then((m) => ({ default: m.ShiftStatusBanner })));

const RegisterView = lazyWithRetry(() => import('./components/RegisterView').then((m) => ({ default: m.RegisterView })));
const InventoryView = lazyWithRetry(() => import('./components/InventoryView').then((m) => ({ default: m.InventoryView })));
const AnalyticsView = lazyWithRetry(() => import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView })));
const ReportsView = lazyWithRetry(() => import('./components/ReportsView').then((m) => ({ default: m.ReportsView })));
const CloudSyncView = lazyWithRetry(() => import('./components/CloudSyncView').then((m) => ({ default: m.CloudSyncView })));
const StaffManagementView = lazyWithRetry(() => import('./components/StaffManagementView').then((m) => ({ default: m.StaffManagementView })));
const ShiftManagementView = lazyWithRetry(() => import('./components/ShiftManagementView').then((m) => ({ default: m.ShiftManagementView })));
const CustomerManagementView = lazyWithRetry(() => import('./components/CustomerManagementView').then((m) => ({ default: m.CustomerManagementView })));
const SupplierManagementView = lazyWithRetry(() => import('./components/SupplierManagementView').then((m) => ({ default: m.SupplierManagementView })));
const ActivityHistoryView = lazyWithRetry(() => import('./components/ActivityHistoryView').then((m) => ({ default: m.ActivityHistoryView })));

const BarcodeScannerModal = lazyWithRetry(() => import('./components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal })));
const PaymentModal = lazyWithRetry(() => import('./components/PaymentModal').then((m) => ({ default: m.PaymentModal })));
const ReceiptModal = lazyWithRetry(() => import('./components/ReceiptModal').then((m) => ({ default: m.ReceiptModal })));
const RefundReceiptModal = lazyWithRetry(() => import('./components/RefundReceiptModal').then((m) => ({ default: m.RefundReceiptModal })));
const ReturnsModal = lazyWithRetry(() => import('./components/ReturnsModal').then((m) => ({ default: m.ReturnsModal })));
const PinLockModal = lazyWithRetry(() => import('./components/PinLockModal').then((m) => ({ default: m.PinLockModal })));
const SuperAdminDashboardModal = lazyWithRetry(() => import('./components/SuperAdminDashboardModal').then((m) => ({ default: m.SuperAdminDashboardModal })));
const DestructiveConfirmModal = lazyWithRetry(() => import('./components/DestructiveConfirmModal').then((m) => ({ default: m.DestructiveConfirmModal })));
const SignOutConfirmModal = lazyWithRetry(() => import('./components/SignOutConfirmModal').then((m) => ({ default: m.SignOutConfirmModal })));
const BusinessProfileSettingsModal = lazyWithRetry(() => import('./components/BusinessProfileSettingsModal').then((m) => ({ default: m.BusinessProfileSettingsModal })));
const SubscriptionActivationModal = lazyWithRetry(() => import('./components/SubscriptionActivationModal').then((m) => ({ default: m.SubscriptionActivationModal })));
const InventoryQuickCheckHUD = lazyWithRetry(() => import('./components/InventoryQuickCheckHUD').then((m) => ({ default: m.InventoryQuickCheckHUD })));
const ScannerInterceptHUD = lazyWithRetry(() => import('./components/ScannerInterceptHUD').then((m) => ({ default: m.ScannerInterceptHUD })));
const DynamicSitemapModal = lazyWithRetry(() => import('./components/DynamicSitemapModal').then((m) => ({ default: m.DynamicSitemapModal })));
const PricingPageView = lazyWithRetry(() => import('./components/PricingPageView').then((m) => ({ default: m.PricingPageView })));
const MobileBentoMenuOverlay = lazyWithRetry(() => import('./components/common/MobileBentoMenuOverlay').then((m) => ({ default: m.MobileBentoMenuOverlay })));
const AffiliatePortalModal = lazyWithRetry(() => import('./components/AffiliatePortalModal').then((m) => ({ default: m.AffiliatePortalModal })));
const UpgradePromptModal = lazyWithRetry(() => import('./components/common/UpgradePromptModal').then((m) => ({ default: m.UpgradePromptModal })));
const LegalConsentModal = lazyWithRetry(() => import('./components/LegalConsentModal').then((m) => ({ default: m.LegalConsentModal })));
const OwnerPinModal = lazyWithRetry(() => import('./components/settings/OwnerPinModal').then((m) => ({ default: m.OwnerPinModal })));



function PosAppContent() {
  const {
    toasts,
    dismissToast,
    currentUser,
    isFirebaseAuthLoading,
    isSuperAdmin,
    currentBusiness,
    updateBusinessStatus,
    handleBarcodeScanned,
    lookupProductByCodeInCloud,
    unknownBarcodePrompt,
    openUnknownBarcodeModal,
    closeUnknownBarcodeModal,
    isDarkMode,
    products,
    activeReceipt,
    setActiveReceipt,
    activeRefundReceipt,
    setActiveRefundReceipt,
    isReturnsModalOpen,
    closeReturnsModal,
    soundFx,
    isShiftModalOpen,
    setIsShiftModalOpen,
    activeShift,
    showToast,
    isBusinessSettingsOpen,
    setIsBusinessSettingsOpen,
    businessSettingsDefaultTab,
    isSubscriptionActive,
    isSubscriptionModalOpen,
    setIsSubscriptionModalOpen,
    selectCheckoutPackage,
    pendingCheckoutIntent,
    clearPendingCheckoutIntent,
    isDemoSession,
    activateBusinessSubscription,
    trackPendingSubscription,
    isPricingPageOpen,
    closePricingPage,
    isAffiliateModalOpen,
    setIsAffiliateModalOpen,
    isMobileMenuOpen,
    setIsMobileMenuOpen,
    requireCapability,
    requiresLegalConsent,
    isSellingMode,
    sessionEpoch,
    upgradePrompt,
    isOwnerPinEligible,
    hasOwnerPin,
    isOwnerPinLoading,
    ownerPinHasPasskey,
    markOwnerPinConfigured,
  } = usePos();

  const [pwaUpdateReady, setPwaUpdateReady] = useState(false);
  const [ownerPinSetupDismissedEpoch, setOwnerPinSetupDismissedEpoch] = useState<number | null>(null);
  const [isInstalledApp] = useState<boolean>(() => isInstalledAppLaunch());

  useEffect(() => {
    const onPwaUpdateReady = () => setPwaUpdateReady(true);
    window.addEventListener('sokopos-pwa-update-ready', onPwaUpdateReady);
    return () => window.removeEventListener('sokopos-pwa-update-ready', onPwaUpdateReady);
  }, []);

  // URL Path Routing: Keep clean public paths indexable while protecting private /pos routes
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const legacyTarget = resolveLegacyHashToPath(window.location.hash);
      if (legacyTarget) {
        window.history.replaceState(null, '', legacyTarget);
        return legacyTarget;
      }
      return normalizePathname(window.location.pathname || '/');
    }
    return '/';
  });

  // Path-based routing: Public SEO routes render public views on web; authenticated installed-app launches go straight to /pos
  const isAtLandingPage = (!isInstalledApp && isPublicSeoPath(currentPath)) || !currentUser;

  useEffect(() => {
    const syncPath = () => {
      const legacyTarget = resolveLegacyHashToPath(window.location.hash);
      if (legacyTarget) {
        window.history.replaceState(null, '', legacyTarget);
        setCurrentPath(legacyTarget);
        return;
      }
      setCurrentPath(normalizePathname(window.location.pathname || '/'));
    };
    window.addEventListener('popstate', syncPath);
    window.addEventListener('hashchange', syncPath);
    window.addEventListener('sokopos-route-change', syncPath);
    return () => {
      window.removeEventListener('popstate', syncPath);
      window.removeEventListener('hashchange', syncPath);
      window.removeEventListener('sokopos-route-change', syncPath);
    };
  }, []);

  const isExplicitlyLoggedOut =
    typeof window !== 'undefined' &&
    localStorage.getItem(STORAGE_KEYS.IS_LOGGED_OUT) === 'true';
  const intendedPrivatePathRef = useRef<string | null>(
    !isPublicSeoPath(currentPath) && !isExplicitlyLoggedOut ? currentPath : null
  );
  const isRestoringPrivateSession =
    !currentUser &&
    isFirebaseAuthLoading &&
    !isPublicSeoPath(currentPath) &&
    !isExplicitlyLoggedOut;

  // When unauthenticated and Firebase auth finished checking, allow public SEO paths and redirect private /pos routes to '/'
  useEffect(() => {
    if (isExplicitlyLoggedOut) {
      intendedPrivatePathRef.current = null;
    }
    if (currentUser && intendedPrivatePathRef.current && currentPath === '/') {
      const targetPath = intendedPrivatePathRef.current;
      intendedPrivatePathRef.current = null;
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', targetPath);
      }
      setCurrentPath(targetPath);
      return;
    }
    if (currentUser && isInstalledApp && isPublicSeoPath(currentPath)) {
      intendedPrivatePathRef.current = null;
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/pos');
      }
      setCurrentPath('/pos');
      return;
    }
    if (currentUser && !isPublicSeoPath(currentPath)) {
      intendedPrivatePathRef.current = null;
    }
    if (!currentUser && !isPublicSeoPath(currentPath)) {
      if (isFirebaseAuthLoading && !isExplicitlyLoggedOut) {
        return;
      }
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/');
      }
      setCurrentPath('/');
    }
  }, [currentUser, currentPath, isFirebaseAuthLoading, isExplicitlyLoggedOut, isInstalledApp]);

  // Synchronize <title>, <meta description>, canonical, robots, and JSON-LD on route transitions
  useEffect(() => {
    if (isPricingPageOpen) {
      syncDocumentHeadSeo('/pricing');
    } else if (!isAtLandingPage) {
      syncDocumentHeadSeo('/pos');
    } else {
      syncDocumentHeadSeo(currentPath);
    }
  }, [currentPath, isPricingPageOpen, isAtLandingPage]);

  // Background-cache essential POS terminal chunks cleanly during idle time on public pages
  // or immediately when entering the active POS session so offline checkouts stay 100% resilient
  useEffect(() => {
    if (currentUser && !isAtLandingPage) {
      prefetchEssentialPosChunks();
      return;
    }
    if (isAtLandingPage && !isPricingPageOpen) {
      return schedulePosBackgroundPrefetch();
    }
  }, [currentUser, isAtLandingPage, isPricingPageOpen]);

  // Automatic transition to terminal upon returning from Google OAuth redirect
  useEffect(() => {
    if (currentUser && typeof window !== 'undefined') {
      const wasRedirectLogin = sessionStorage.getItem('sokopos_redirect_in_progress') === 'true';
      if (wasRedirectLogin) {
        sessionStorage.removeItem('sokopos_redirect_in_progress');
        window.history.pushState(null, '', '/pos');
        setCurrentPath('/pos');
      }
    }
  }, [currentUser]);

  // Auto-resume pending paid checkout immediately once owner signs in or registers a shop (after legal consent)
  useEffect(() => {
    if (!currentUser || isAtLandingPage || isDemoSession || requiresLegalConsent || !pendingCheckoutIntent) return;
    if (pendingCheckoutIntent.planId === 'free') {
      clearPendingCheckoutIntent();
      return;
    }

    const intent = pendingCheckoutIntent;
    selectCheckoutPackage(intent.planId, intent.billingCycle);
    closePricingPage();
    setIsSubscriptionModalOpen(true);
    clearPendingCheckoutIntent();

    showToast(
      `${intent.planName} Plan (${intent.billingCycle === 'annual' ? 'Annual' : 'Monthly'}) ready — complete M-Pesa activation below.`,
      'success'
    );
  }, [
    currentUser,
    isAtLandingPage,
    isDemoSession,
    requiresLegalConsent,
    pendingCheckoutIntent,
    currentBusiness?.id,
    currentBusiness?.name,
    selectCheckoutPackage,
    closePricingPage,
    setIsSubscriptionModalOpen,
    clearPendingCheckoutIntent,
    showToast,
  ]);

  // Verify subscription payment when returning from a checkout deep link (?payment_ref=SOKO-SUB-...)
  useEffect(() => {
    if (!currentUser || typeof window === 'undefined') return;

    const urlParams = new URLSearchParams(window.location.search);
    const paymentRef = urlParams.get('payment_ref') || urlParams.get('reference') || urlParams.get('trxref');
    if (!paymentRef || !paymentRef.startsWith('SOKO-SUB-')) return;

    const handledKey = `sokopos_handled_${paymentRef}`;
    if (sessionStorage.getItem(handledKey)) return;
    sessionStorage.setItem(handledKey, '1');

    // Clean query params from URL immediately
    urlParams.delete('payment_ref');
    urlParams.delete('reference');
    urlParams.delete('trxref');
    const remainingQuery = urlParams.toString();
    const cleanUrl = `${window.location.pathname}${remainingQuery ? `?${remainingQuery}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', cleanUrl);

    const pendingMeta = loadPendingSubscriptionCheckout();

    let cancelled = false;
    const verifyAndProvision = async (attempt = 1) => {
      if (attempt === 1) {
        showToast('Verifying your subscription payment...', 'info');
      }
      const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
      const result = await verifyServerPayment(paymentRef, idToken);
      if (cancelled) return;

      if (result.verified && result.status === 'success') {
        const targetBusinessId =
          result.businessId ||
          (result.metadata?.businessId as string | undefined) ||
          pendingMeta?.businessId ||
          currentBusiness?.id ||
          'biz-default';
        const targetPlanId = (result.planId ||
          (result.metadata?.planId as string | undefined) ||
          pendingMeta?.planId ||
          'business') as BusinessPlanTier;

        trackPendingSubscription({
          reference: paymentRef,
          businessId: targetBusinessId,
          businessName: currentBusiness?.name,
          planId: (targetPlanId as any) || 'business',
          billingCycle: result.billingCycle || pendingMeta?.billingCycle || 'monthly',
          amountKes: Number(result.amountKes || pendingMeta?.amountKes || 0),
          provider: result.provider || pendingMeta?.provider || 'daraja',
          channel: result.channel === 'card' ? 'card' : pendingMeta?.channel || 'mpesa_stk',
          authorizationUrl: pendingMeta?.authorizationUrl,
          initiatedAt: pendingMeta?.initiatedAt || new Date().toISOString(),
        });

        const activation = await activateBusinessSubscription(targetBusinessId, targetPlanId, paymentRef, result);
        if (activation.success) {
          setIsSubscriptionModalOpen(true);
        } else {
          showToast(
            activation.message || 'Payment verified, but plan activation failed. Please contact support.',
            'error'
          );
        }
        return;
      }

      if (result.status === 'pending' && attempt < 4) {
        setTimeout(() => {
          if (!cancelled) verifyAndProvision(attempt + 1);
        }, 3000);
        return;
      }

      if (result.status === 'failed' || result.status === 'abandoned') {
        clearPendingSubscriptionCheckout();
        showToast(result.error || result.gatewayResponse || 'Subscription payment was not completed.', 'error');
      } else {
        if (!pendingMeta && result.businessId) {
          trackPendingSubscription({
            reference: paymentRef,
            businessId: result.businessId,
            businessName: currentBusiness?.name,
            planId: (result.planId as any) || 'business',
            billingCycle: result.billingCycle || 'monthly',
            amountKes: Number(result.amountKes || 0),
            provider: result.provider || 'intasend',
            channel: result.channel === 'card' ? 'card' : 'mpesa_stk',
            initiatedAt: new Date().toISOString(),
          });
        }
        showToast('Payment is still confirming. Use the banner above to resume status anytime.', 'info');
      }
    };

    verifyAndProvision(1);
    return () => {
      cancelled = true;
    };
  }, [
    currentUser,
    currentBusiness?.id,
    currentBusiness?.name,
    activateBusinessSubscription,
    trackPendingSubscription,
    setIsSubscriptionModalOpen,
    showToast,
  ]);

  // Hidden Dynamic Sitemap View Triggered by Console Command (sitemap() / window.sitemap())
  const [isSitemapOpen, setIsSitemapOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.location.pathname === '/sitemap';
    }
    return false;
  });

  useEffect(() => {
    const triggerSitemap = () => {
      setIsSitemapOpen(true);
      const manifest = generateSitemapJson();
      const entries = getSystemPaths();

      console.group('%c🗺️ SokoPoS Search Engine Sitemap & Crawler Pathways', 'color: #0284c7; font-weight: bold; font-size: 13px;');
      console.log(`Active Domain: ${window.location.origin}`);
      console.log(`Total System Routes: ${entries.length} (${entries.filter(e => !e.authRequired).length} public crawlable, ${entries.filter(e => e.authRequired).length} operational session routes)`);
      console.table(
        entries.map((e) => ({
          Path: e.path,
          Title: e.title,
          Category: e.category,
          Priority: e.priority,
          Frequency: e.changeFreq,
          Robots: e.robotsDirective,
          Protected: e.authRequired ? 'Yes (Auth)' : 'No (Public)',
        }))
      );
      console.log('%c💡 Tip: The Dynamic Sitemap HUD is now open on your screen with instant XML/JSON export and direct path inspection.', 'color: #10b981; font-style: italic;');
      console.groupEnd();

      return manifest;
    };

    // Attach to global window scope so developers/crawlers can invoke it anytime in console
    (window as any).sitemap = triggerSitemap;
    (window as any).showSitemap = triggerSitemap;
    (window as any).__SOKOPOS_SITEMAP__ = triggerSitemap;

    // Log helpful discovery hint in DevTools console
    if (!(window as any).__sitemap_hint_shown__) {
      (window as any).__sitemap_hint_shown__ = true;
      console.info(
        '%c🗺️ SokoPoS SEO Engine:%c Type %csitemap()%c or %cwindow.sitemap()%c in this console to inspect the dynamic search crawler sitemap.',
        'color: #0284c7; font-weight: bold;',
        'color: inherit;',
        'background: #0f172a; color: #38bdf8; font-family: monospace; padding: 2px 4px; border-radius: 4px;',
        'color: inherit;',
        'background: #0f172a; color: #38bdf8; font-family: monospace; padding: 2px 4px; border-radius: 4px;',
        'color: inherit;'
      );
    }

    const handleEvent = () => setIsSitemapOpen(true);
    window.addEventListener('sokopos-open-sitemap', handleEvent);
    return () => {
      window.removeEventListener('sokopos-open-sitemap', handleEvent);
    };
  }, []);

  const navigateToTerminal = () => {
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/pos');
    }
    setCurrentPath('/pos');
  };

  type AppTab = 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin';
  const [currentTab, setCurrentTab] = useState<AppTab>('register');
  const [pendingTab, setPendingTab] = useState<AppTab | null>(null);
  const [isTabPending, startTabTransition] = useTransition();

  useEffect(() => {
    if (!isTabPending && pendingTab !== null) {
      setPendingTab(null);
    }
  }, [isTabPending, pendingTab]);

  const visualActiveTab: AppTab = isSellingMode ? 'register' : (isTabPending && pendingTab ? pendingTab : currentTab);

  const handleSetCurrentTab = (tab: AppTab) => {
    if (requiresLegalConsent) return;
    if (isSellingMode && tab !== 'register') return;
    if (tab === 'super-admin' && (!isSuperAdmin || isDemoSession)) return;
    if (tab === 'activity-history' && currentUser?.role !== 'business_owner' && !isSuperAdmin) return;
    if (tab === 'cloud-sync' && currentUser?.role !== 'business_owner' && !isSuperAdmin) return;
    if (tab === 'suppliers' && !requireCapability('suppliers')) return;
    if (tab === 'analytics' && !requireCapability('analytics')) return;
    if (tab === currentTab && !pendingTab) return;
    setPendingTab(tab);
    startTabTransition(() => {
      setCurrentTab(tab);
    });
  };

  const handleCloseSettings = useCallback(() => {
    setPendingTab('register');
    startTabTransition(() => {
      setCurrentTab('register');
    });
  }, [startTabTransition]);

  useEffect(() => {
    if (isDemoSession && currentTab === 'super-admin') {
      setCurrentTab('register');
    }
    if (currentTab === 'activity-history' && currentUser?.role !== 'business_owner' && !isSuperAdmin) {
      setCurrentTab('register');
    }
    if (currentTab === 'cloud-sync' && currentUser?.role !== 'business_owner' && !isSuperAdmin) {
      setCurrentTab('register');
    }
  }, [isDemoSession, currentTab, currentUser?.role, isSuperAdmin]);

  useEffect(() => {
    if (isSellingMode) {
      if (currentTab !== 'register') {
        setCurrentTab('register');
      }
      if (isMobileMenuOpen) {
        setIsMobileMenuOpen(false);
      }
    }
  }, [isSellingMode, currentTab, isMobileMenuOpen, setIsMobileMenuOpen]);

  useEffect(() => {
    if (isShiftModalOpen) {
      if (!isSellingMode) {
        setCurrentTab('shifts');
      }
      setIsShiftModalOpen(false);
    }
  }, [isShiftModalOpen, isSellingMode, setIsShiftModalOpen]);

  useEffect(() => {
    if (isBusinessSettingsOpen) {
      if (!isSellingMode) {
        setCurrentTab('settings');
      }
      setIsBusinessSettingsOpen(false);
    }
  }, [isBusinessSettingsOpen, isSellingMode, setIsBusinessSettingsOpen]);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [paymentInitialMethod, setPaymentInitialMethod] = useState<PaymentMethod>('mpesa');
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);
  const [superAdminModalDefaultTab, setSuperAdminModalDefaultTab] = useState<'tenants' | 'subscriptions' | 'pricing' | 'audit' | 'provision' | 'branding' | 'security' | 'traffic'>('tenants');
  const lastHandledSessionEpochRef = useRef<number>(0);

  // Retain lazy modal chunks after first open so paired AnimatePresence exit animations complete cleanly
  const mountScannerModal = useLazyMount(isScannerOpen);
  const mountPaymentModal = useLazyMount(isPaymentOpen);
  const mountSubscriptionModal = useLazyMount(isSubscriptionModalOpen);
  const mountReceiptModal = useLazyMount(Boolean(activeReceipt));
  const mountRefundReceiptModal = useLazyMount(Boolean(activeRefundReceipt));
  const mountReturnsModal = useLazyMount(isReturnsModalOpen);
  const mountSignOutModal = useLazyMount(isSignOutModalOpen);
  const mountSitemapModal = useLazyMount(isSitemapOpen);
  const mountMobileMenu = useLazyMount(isMobileMenuOpen && !isSellingMode);
  const mountAffiliateModal = useLazyMount(isAffiliateModalOpen);
  const mountUpgradePrompt = useLazyMount(Boolean(upgradePrompt));
  const mountLegalConsent = useLazyMount(requiresLegalConsent);

  // Strict session isolation: reset workspace & modal overlays on logout or fresh login epoch,
  // and open the Super Admin Portal cleanly for super-admin fresh logins.
  useEffect(() => {
    if (!currentUser) {
      setIsPaymentOpen(false);
      setIsScannerOpen(false);
      setIsSignOutModalOpen(false);
      setSuperAdminModalDefaultTab('tenants');
      setCurrentTab('register');
      return;
    }

    if (sessionEpoch > 0 && lastHandledSessionEpochRef.current !== sessionEpoch) {
      lastHandledSessionEpochRef.current = sessionEpoch;
      setIsPaymentOpen(false);
      setIsScannerOpen(false);
      setIsSignOutModalOpen(false);
      setSuperAdminModalDefaultTab('tenants');

      if (currentUser.role === 'super_admin' && !isDemoSession) {
        setCurrentTab('super-admin');
      } else {
        setCurrentTab('register');
      }
    }
  }, [currentUser, sessionEpoch, isDemoSession]);

  const handleOpenSuperAdmin = (tab?: 'tenants' | 'subscriptions' | 'pricing' | 'audit' | 'provision' | 'branding' | 'security' | 'traffic') => {
    if (isSellingMode || isDemoSession || !isSuperAdmin) return;
    const targetTab = (tab === 'subscriptions' || tab === 'traffic') && !isSuperAdminEmail(currentUser?.email) ? 'tenants' : (tab || 'tenants');
    setSuperAdminModalDefaultTab(targetTab);
    setCurrentTab('super-admin');
  };

  // First-party cookie-free traffic & POS session telemetry
  useEffect(() => {
    if (isAtLandingPage && !isPricingPageOpen) {
      trackPlatformEvent('page_view', {
        path: '/',
        pageName: 'landing',
        dedupeKey: 'landing-view',
        dedupeTtlMs: 60_000,
      });
    }
  }, [isAtLandingPage, isPricingPageOpen]);

  useEffect(() => {
    if (currentUser && !isAtLandingPage && currentBusiness?.id) {
      trackPlatformEvent('pos_session_start', {
        path: '/pos',
        businessId: currentBusiness.id,
        businessName: currentBusiness.name,
        planId: currentBusiness.plan,
        isDemo: currentBusiness.id === 'biz-demo',
        dedupeKey: `pos-sess-${currentBusiness.id}`,
        dedupeTtlMs: 30 * 60_000,
      });
    }
  }, [currentUser?.id, isAtLandingPage, currentBusiness?.id, currentBusiness?.name, currentBusiness?.plan]);

  useEffect(() => {
    if (currentUser && !isAtLandingPage && currentBusiness?.id) {
      trackPlatformEvent('pos_tab_view', {
        path: `/pos/${currentTab}`,
        tabName: currentTab,
        businessId: currentBusiness.id,
        businessName: currentBusiness.name,
        isDemo: currentBusiness.id === 'biz-demo',
        dedupeKey: `pos-tab-${currentBusiness.id}-${currentTab}`,
        dedupeTtlMs: 30_000,
      });
    }
  }, [currentTab, currentUser?.id, isAtLandingPage, currentBusiness?.id, currentBusiness?.name]);

  const handleOpenPayment = (method: PaymentMethod = 'cash') => {
    if (requiresLegalConsent) return;
    // Strict Guardrail: No transaction may be tendered or completed without an open session
    if (!activeShift || activeShift.status !== 'open') {
      soundFx.playErrorTone();
      showToast(
        'Tendering Blocked: An active shift session is required before initiating or tendering payment.',
        'error'
      );
      if (!isSellingMode) {
        setCurrentTab('shifts');
      }
      return;
    }

    // Option 2 Guardrail: Setup and inventory remain unblocked, but tendering sales requires active subscription
    if (!isSubscriptionActive) {
      soundFx.playErrorTone();
      showToast(
        'Subscription Required: Activate your package to process and tender live customer sales.',
        'info'
      );
      setIsSubscriptionModalOpen(true);
      return;
    }

    setPaymentInitialMethod(method);
    setIsPaymentOpen(true);
  };

  // Persistent Background Barcode Scanner Listener:
  // Operates in the capture phase to capture high-speed keyboard wedge barcode bursts (< 55ms inter-key latency)
  // regardless of which input or modal element is currently focused, with automatic input restoration.
  // Optionally triggers an 'Inventory Quick-Check' HUD when an unrecognized barcode is scanned.
  const {
    isQuickCheckOpen,
    quickCheckBarcode,
    quickCheckMetadata,
    closeQuickCheck,
  } = useBackgroundScanner({
    onBarcodeScanned: (barcode, meta) => {
      // Strict Guardrail: No barcode transaction may be initiated without an active session
      if (!activeShift || activeShift.status !== 'open') {
        soundFx.playErrorTone();
        showToast(
          'Scan Blocked: An active shift session is required before scanning items or initiating transactions.',
          'error'
        );
        if (!isSellingMode) {
          setCurrentTab('shifts');
        }
        return;
      }
      // If currently in another view, switch to register so the scanned item is visible in the cart
      if (currentTab !== 'register') {
        setCurrentTab('register');
      }
      const res = handleBarcodeScanned(barcode);
      if (!res.success && res.reason === 'not_found') {
        void lookupProductByCodeInCloud(barcode).then((cloudMatch) => {
          if (cloudMatch) {
            handleBarcodeScanned(barcode, cloudMatch);
          } else {
            openUnknownBarcodeModal(barcode, { metadata: meta, source: 'hardware' });
          }
        });
      }
    },
    // Only enable background scanner listener when logged into POS terminal and initial legal consent is recorded
    enabled: Boolean(currentUser) && !isAtLandingPage && !requiresLegalConsent,
    enableQuickCheckHUD: !isSellingMode,
    products,
    onUnrecognizedBarcode: (barcode, meta) => {
      void lookupProductByCodeInCloud(barcode).then((cloudMatch) => {
        if (cloudMatch) {
          closeQuickCheck();
          if (activeShift && activeShift.status === 'open') {
            if (currentTab !== 'register') {
              setCurrentTab('register');
            }
            handleBarcodeScanned(barcode, cloudMatch);
          }
        } else {
          openUnknownBarcodeModal(barcode, { metadata: meta, source: 'hardware' });
        }
      });
    },
    maxInterKeyLatencyMs: 55,
    enableInputRestoration: true,
  });

  const mountQuickCheckHUD = useLazyMount((unknownBarcodePrompt.isOpen || isQuickCheckOpen) && !isSellingMode);

  // Global Esc Handler for Modals & Overlays
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputActive =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape') {
        if (isInputActive) {
          (target as HTMLElement).blur();
        }
        if (activeReceipt) {
          e.preventDefault();
          setActiveReceipt(null);
          return;
        }
        if (activeRefundReceipt) {
          e.preventDefault();
          setActiveRefundReceipt(null);
          return;
        }
        if (isPaymentOpen) {
          e.preventDefault();
          setIsPaymentOpen(false);
          return;
        }
        if (isScannerOpen) {
          e.preventDefault();
          setIsScannerOpen(false);
          return;
        }
        if (isReturnsModalOpen) {
          e.preventDefault();
          closeReturnsModal();
          return;
        }
        if (isSignOutModalOpen) {
          e.preventDefault();
          setIsSignOutModalOpen(false);
          return;
        }
        if (currentTab === 'settings' || currentTab === 'super-admin') {
          e.preventDefault();
          setCurrentTab('register');
          return;
        }
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    currentTab,
    isPaymentOpen,
    isScannerOpen,
    activeReceipt,
    activeRefundReceipt,
    isReturnsModalOpen,
    isSignOutModalOpen,
    setActiveReceipt,
    setActiveRefundReceipt,
    closeReturnsModal,
  ]);

  // Dedicated Full-Page Pricing View:
  // Directly accessible in both logged-in and public state (seamless return back to active POS session)
  if (isPricingPageOpen) {
    return (
      <div
        id="pos-pricing-page-container"
        className="h-screen w-screen overflow-y-auto scroll-smooth font-sans relative"
      >
        {/* CSS-Animated Toast Notification Stack */}
        <ToastContainer toasts={toasts} onDismiss={dismissToast} topOffsetClass="top-6" />

        <Suspense
          fallback={
            <div className="min-h-screen w-full flex items-center justify-center bg-[#f8fafc] text-slate-600 text-sm font-medium">
              <div className="w-7 h-7 rounded-full border-2 border-[#28a745] border-t-transparent animate-spin" />
            </div>
          }
        >
          <PricingPageView
            onBackToLogin={() => {
              closePricingPage();
            }}
            onSelectPlan={(planId) => {
              if (currentUser) {
                if (planId !== 'free') {
                  setIsSubscriptionModalOpen(true);
                }
              } else if (planId !== 'free') {
                closePricingPage();
              }
            }}
          />
        </Suspense>

        {/* Global Subscription Activation Modal */}
        {mountSubscriptionModal && (
          <Suspense fallback={null}>
            <SubscriptionActivationModal
              isOpen={isSubscriptionModalOpen}
              onClose={() => setIsSubscriptionModalOpen(false)}
              onSuccess={() => {
                setIsSubscriptionModalOpen(false);
                closePricingPage();
              }}
            />
          </Suspense>
        )}

        {/* Hidden Dynamic Sitemap View triggered by console command */}
        {mountSitemapModal && (
          <Suspense fallback={null}>
            <DynamicSitemapModal
              isOpen={isSitemapOpen}
              onClose={() => setIsSitemapOpen(false)}
            />
          </Suspense>
        )}

        {mountUpgradePrompt && (
          <SilentLazyBoundary>
            <Suspense fallback={null}>
              <UpgradePromptModal />
            </Suspense>
          </SilentLazyBoundary>
        )}
      </div>
    );
  }

  // Installed app experience (standalone PWA / iOS Home Screen / Android TWA / ?source=pwa):
  // Signed-out launches play the deep-navy logo reveal once per cold launch, then show the clean light login card.
  // Signed-in cold launches hold the navy frame briefly while auth resolves, then skip straight to POS.
  if (isInstalledApp && !currentUser) {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} topOffsetClass="top-6" />
        <AppLaunchExperience
          isAuthLoading={isFirebaseAuthLoading}
          onLoginSuccess={navigateToTerminal}
        />
      </>
    );
  }

  if (isRestoringPrivateSession) {
    return (
      <div
        id="pos-session-restoring"
        className="h-screen w-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans p-6"
      >
        <div className="w-9 h-9 rounded-full border-2 border-blue-600 border-t-transparent animate-spin mb-3" />
        <p className="text-sm font-semibold">Restoring your shop session...</p>
      </div>
    );
  }

  if (isAtLandingPage) {
    return (
      <div
        id="pos-landing-viewport"
        className="h-screen w-screen overflow-y-auto scroll-smooth dark-scrollbar font-sans bg-[#f8fafc] relative"
      >
        {/* CSS-Animated Toast Notification Stack */}
        <ToastContainer toasts={toasts} onDismiss={dismissToast} topOffsetClass="top-6" />
        <Suspense
          fallback={
            <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#f8fafc] text-slate-600">
              <div className="w-8 h-8 rounded-full border-2 border-[#28a745] border-t-transparent animate-spin mb-3" />
              <span className="text-xs font-medium">Loading SokoPoS...</span>
            </div>
          }
        >
          <SignInView onLoginSuccess={navigateToTerminal} />
        </Suspense>

        {/* Hidden Dynamic Sitemap View triggered by console command */}
        {mountSitemapModal && (
          <Suspense fallback={null}>
            <DynamicSitemapModal
              isOpen={isSitemapOpen}
              onClose={() => setIsSitemapOpen(false)}
            />
          </Suspense>
        )}
      </div>
    );
  }

  return (
    <div
      id="pos-app-root"
      className={`h-screen w-screen flex flex-col overflow-hidden font-sans select-none transition-colors duration-200 ${
        isDarkMode ? 'dark bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Framer Motion Toast Notification Stack */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} topOffsetClass="top-20" />

      {/* Main Top Header */}
      <Suspense fallback={<div className="h-14 border-b border-slate-200 dark:border-slate-800 shrink-0" />}>
        <Header
          currentTab={currentTab}
          setCurrentTab={handleSetCurrentTab}
          openBarcodeScanner={() => setIsScannerOpen(true)}
          openSignOutModal={() => setIsSignOutModalOpen(true)}
          openSuperAdminModal={handleOpenSuperAdmin}
        />
      </Suspense>

      {/* Recoverable Pending / Verified Subscription Banner */}
      <SilentLazyBoundary>
        <Suspense fallback={null}>
          <PendingSubscriptionBanner />
        </Suspense>
      </SilentLazyBoundary>

      {/* Cross-account Preserved Offline Outbox Warning Banner */}
      <SilentLazyBoundary>
        <Suspense fallback={null}>
          <ForeignOutboxWarningBanner />
        </Suspense>
      </SilentLazyBoundary>

      {/* Concise Shift Sync & Variance Status Banner (outside Shifts tab and Focused Selling Mode) */}
      {!isSellingMode && currentTab !== 'shifts' && !isDemoSession && (
        <SilentLazyBoundary>
          <Suspense fallback={null}>
            <div className="px-3 sm:px-4 pt-2 shrink-0 empty:hidden">
              <ShiftStatusBanner
                compact
                onViewHistory={() => handleSetCurrentTab('shifts')}
              />
            </div>
          </Suspense>
        </SilentLazyBoundary>
      )}

      {/* Alert Banner if current tenant is suspended (Authenticated Sessions Only) */}
      {!isDemoSession && currentBusiness?.status === 'suspended' && isSuperAdmin && (
        <div className="bg-rose-900 text-white px-4 py-2 text-xs flex items-center justify-between border-b border-rose-800 shrink-0 z-30">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
            <span>
              <strong>TENANT POS ACCESS IS SUSPENDED:</strong> Access is toggled OFF for <em>{currentBusiness.name}</em> ({currentBusiness.code}) due to missed subscription payment. Store cashiers &amp; staff cannot trade.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => updateBusinessStatus(currentBusiness.id, 'active')}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1 rounded-lg text-xs transition cursor-pointer shadow-xs"
            >
              Toggle Access ON
            </button>
            {isSuperAdmin && !isDemoSession && isSuperAdminEmail(currentUser?.email) && (
              <button
                onClick={() => handleOpenSuperAdmin('subscriptions')}
                className="bg-rose-950 hover:bg-black/40 text-rose-200 font-semibold px-2.5 py-1 rounded-lg text-xs transition border border-rose-700 cursor-pointer"
              >
                Subscriptions Tab
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Workspace: Left Vertical Navigation Tabs (hidden in Selling Mode) + Primary Viewport */}
      <div className="flex-1 flex overflow-hidden relative min-h-0 min-w-0">
        {/* Left Vertical Navigation (Hidden across all roles when Selling Mode is ON) */}
        {!isSellingMode && (
          <Suspense fallback={<div className="hidden lg:block w-20 shrink-0 border-r border-slate-200 dark:border-slate-800" />}>
            <SidebarNav
              currentTab={visualActiveTab}
              setCurrentTab={handleSetCurrentTab}
              openBarcodeScanner={() => setIsScannerOpen(true)}
              openSuperAdminModal={handleOpenSuperAdmin}
            />
          </Suspense>
        )}

        {/* Primary Tab Viewport OR Initial Legal Consent Gate OR Suspended Subscription Screen */}
        {requiresLegalConsent ? (
          <main className="flex-1 flex items-center justify-center p-6 bg-slate-900 text-white min-w-0">
            <div className="max-w-md w-full bg-slate-850 border border-slate-700 rounded-2xl p-6 text-center shadow-xl">
              <div className="w-12 h-12 rounded-xl bg-[#28a745]/15 border border-[#28a745]/30 text-[#28a745] flex items-center justify-center mx-auto mb-3">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-white">POS Setup Pending Legal Acknowledgement</h2>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                Complete the Sokoplus Horizon merchant terms &amp; operational risk consent dialog to activate register and inventory access for{' '}
                <strong className="text-white">{currentBusiness?.name}</strong>.
              </p>
            </div>
          </main>
        ) : currentBusiness?.status === 'suspended' && !isSuperAdmin ? (
          <main className="flex-1 flex items-center justify-center p-6 bg-slate-900 text-white min-w-0">
            <div className="max-w-md w-full bg-slate-850 border border-slate-700 rounded-2xl p-6 sm:p-8 text-center shadow-2xl animate-in fade-in zoom-in-95 duration-200">
              <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center mx-auto mb-4">
                <Lock className="w-8 h-8" />
              </div>
              <div className="text-[11px] font-mono font-semibold text-rose-400 tracking-wide">
                POS Access Suspended · Account Hold
              </div>
              <h2 className="text-xl font-bold text-white mt-2 font-display">
                Subscription Payment Required
              </h2>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                Terminal and trading access for <strong className="text-white font-semibold">{currentBusiness.name}</strong> ({currentBusiness.code}) has been temporarily deactivated due to a missed subscription payment or administrative hold.
              </p>

              <div className="border-t border-b border-slate-800 py-3.5 mt-5 text-left text-xs space-y-2 font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-sans">Business:</span>
                  <span className="text-slate-200 font-semibold">{currentBusiness.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-sans">Plan Tier:</span>
                  <span className="text-amber-400 font-semibold capitalize">{currentBusiness.plan}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-sans">Account Email:</span>
                  <span className="text-slate-300 truncate max-w-[180px]">{currentBusiness.ownerEmail}</span>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2.5">
                <p className="text-[11px] text-slate-400">
                  Please complete your subscription payment or contact Platform Support to reactivate your store POS terminal access.
                </p>
                <button
                  onClick={() => setIsSignOutModalOpen(true)}
                  className="w-full min-h-[44px] bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs py-2.5 rounded-xl transition cursor-pointer"
                >
                  Sign Out / Switch Account
                </button>
              </div>
            </div>
          </main>
        ) : (
          <main
            className={`flex-1 flex overflow-hidden relative ${
              isSellingMode ? 'pb-0' : 'pb-14 lg:pb-0'
            } min-w-0 min-h-0`}
          >
            <WorkspaceTabErrorBoundary
              resetKey={isSellingMode ? 'register' : currentTab}
              onReturnToRegister={() => handleSetCurrentTab('register')}
            >
              <Suspense fallback={<WorkspaceSkeletonDispatcher tab={visualActiveTab} />}>
                <ViewTransitionStage
                  transitionKey={isSellingMode ? 'register' : currentTab}
                  className="flex-1 flex min-w-0 min-h-0 overflow-hidden"
                >
                  {(isSellingMode || currentTab === 'register') && (
                    <RegisterView
                      onProceedToPayment={handleOpenPayment}
                      openBarcodeScanner={() => setIsScannerOpen(true)}
                      onNavigateTab={handleSetCurrentTab}
                    />
                  )}
                  {!isSellingMode && currentTab === 'inventory' && <InventoryView />}
                  {!isSellingMode && currentTab === 'suppliers' && <SupplierManagementView />}
                  {!isSellingMode && currentTab === 'analytics' && (
                    <AnalyticsView
                      onNavigateToReports={() => handleSetCurrentTab('reports')}
                      onNavigateToInventory={() => handleSetCurrentTab('inventory')}
                      onNavigateToRegister={() => handleSetCurrentTab('register')}
                    />
                  )}
                  {!isSellingMode && currentTab === 'reports' && <ReportsView />}
                  {!isSellingMode && currentTab === 'activity-history' && <ActivityHistoryView />}
                  {!isSellingMode && currentTab === 'cloud-sync' && <CloudSyncView />}
                  {!isSellingMode && currentTab === 'staff' && <StaffManagementView />}
                  {!isSellingMode && currentTab === 'shifts' && <ShiftManagementView />}
                  {!isSellingMode && currentTab === 'customers' && (
                    <CustomerManagementView
                      onAssignCustomerToCart={() => {
                        handleSetCurrentTab('register');
                      }}
                    />
                  )}
                  {!isSellingMode && currentTab === 'settings' && (
                    <BusinessProfileSettingsModal
                      initialTab={businessSettingsDefaultTab}
                      onClose={handleCloseSettings}
                    />
                  )}
                  {!isSellingMode && !isDemoSession && currentTab === 'super-admin' && isSuperAdmin && (
                    <SuperAdminDashboardModal
                      defaultTab={superAdminModalDefaultTab}
                      onClose={() => handleSetCurrentTab('register')}
                    />
                  )}
                </ViewTransitionStage>
              </Suspense>
            </WorkspaceTabErrorBoundary>
          </main>
        )}
      </div>

      {/* Mobile Bottom Navigation Bar (< lg screens, hidden across all roles in Selling Mode) */}
      {!isSellingMode && (
        <Suspense fallback={null}>
          <MobileBottomNav
            currentTab={visualActiveTab}
            setCurrentTab={handleSetCurrentTab}
            openBarcodeScanner={() => setIsScannerOpen(true)}
            onRequestSignOut={() => setIsSignOutModalOpen(true)}
          />
        </Suspense>
      )}

      {/* Global Modals & Safeguards */}
      {mountScannerModal && (
        <SilentLazyBoundary>
          <Suspense fallback={null}>
            <BarcodeScannerModal
              isOpen={isScannerOpen}
              onClose={() => setIsScannerOpen(false)}
            />
          </Suspense>
        </SilentLazyBoundary>
      )}

      {mountPaymentModal && (
        <Suspense fallback={null}>
          <PaymentModal
            isOpen={isPaymentOpen}
            onClose={() => setIsPaymentOpen(false)}
            initialMethod={paymentInitialMethod}
          />
        </Suspense>
      )}

      {mountSubscriptionModal && (
        <Suspense fallback={null}>
          <SubscriptionActivationModal
            isOpen={isSubscriptionModalOpen}
            onClose={() => setIsSubscriptionModalOpen(false)}
            onSuccess={() => {
              setIsSubscriptionModalOpen(false);
            }}
          />
        </Suspense>
      )}

      {mountReceiptModal && (
        <Suspense fallback={null}>
          <ReceiptModal />
        </Suspense>
      )}
      {mountRefundReceiptModal && (
        <Suspense fallback={null}>
          <RefundReceiptModal />
        </Suspense>
      )}
      {mountReturnsModal && (
        <Suspense fallback={null}>
          <ReturnsModal />
        </Suspense>
      )}

      <SilentLazyBoundary>
        <Suspense fallback={null}>
          <PinLockModal />
        </Suspense>
      </SilentLazyBoundary>

      {mountSignOutModal && (
        <Suspense fallback={null}>
          <SignOutConfirmModal
            isOpen={isSignOutModalOpen}
            onClose={() => setIsSignOutModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Destructive Action Confirmation Safeguard Modal */}
      <SilentLazyBoundary>
        <Suspense fallback={null}>
          <DestructiveConfirmModal />
        </Suspense>
      </SilentLazyBoundary>

      {/* Inventory Quick-Check / Quick-Add Modal for Unified Unrecognized Barcode Onboarding */}
      {mountQuickCheckHUD && (
        <SilentLazyBoundary>
          <Suspense fallback={null}>
            <InventoryQuickCheckHUD
              isOpen={(unknownBarcodePrompt.isOpen || isQuickCheckOpen) && !isSellingMode}
              barcode={unknownBarcodePrompt.barcode || quickCheckBarcode}
              metadata={unknownBarcodePrompt.metadata || quickCheckMetadata}
              source={unknownBarcodePrompt.source || 'hardware'}
              onClose={() => {
                closeQuickCheck();
                closeUnknownBarcodeModal();
              }}
            />
          </Suspense>
        </SilentLazyBoundary>
      )}

      {/* Persistent Background Hardware Scanner Interception Telemetry HUD */}
      <SilentLazyBoundary>
        <Suspense fallback={null}>
          <ScannerInterceptHUD />
        </Suspense>
      </SilentLazyBoundary>

      {/* Hidden Dynamic Sitemap View triggered by console command */}
      {mountSitemapModal && (
        <SilentLazyBoundary>
          <Suspense fallback={null}>
            <DynamicSitemapModal
              isOpen={isSitemapOpen}
              onClose={() => setIsSitemapOpen(false)}
            />
          </Suspense>
        </SilentLazyBoundary>
      )}

      {/* Single Immersive Bento Overlay (Managed globally, hidden in Selling Mode) */}
      {mountMobileMenu && (
        <Suspense fallback={null}>
          <MobileBentoMenuOverlay
            isOpen={isMobileMenuOpen && !isSellingMode}
            onClose={() => setIsMobileMenuOpen(false)}
            onNavigateTab={(tab) => {
              handleSetCurrentTab(tab);
              setIsMobileMenuOpen(false);
            }}
            isLoggedIn={true}
          />
        </Suspense>
      )}

      {mountAffiliateModal && (
        <SilentLazyBoundary>
          <Suspense fallback={null}>
            <AffiliatePortalModal
              isOpen={isAffiliateModalOpen}
              onClose={() => setIsAffiliateModalOpen(false)}
              onSwitchToPos={() => setIsAffiliateModalOpen(false)}
            />
          </Suspense>
        </SilentLazyBoundary>
      )}

      {mountUpgradePrompt && (
        <SilentLazyBoundary>
          <Suspense fallback={null}>
            <UpgradePromptModal />
          </Suspense>
        </SilentLazyBoundary>
      )}

      {/* Mandatory Initial Merchant Legal Consent Gate (Blocks POS until recorded in Firestore) */}
      {mountLegalConsent && (
        <SilentLazyBoundary>
          <Suspense fallback={null}>
            <LegalConsentModal
              isOpen={requiresLegalConsent}
              onRequestSignOut={() => setIsSignOutModalOpen(true)}
            />
          </Suspense>
        </SilentLazyBoundary>
      )}

      {/* Post-Login Personal 4-Digit PIN Setup Prompt for Unset Owners & Super Admins */}
      {isOwnerPinEligible &&
        !requiresLegalConsent &&
        !isOwnerPinLoading &&
        hasOwnerPin === false &&
        ownerPinSetupDismissedEpoch !== sessionEpoch && (
          <SilentLazyBoundary>
            <Suspense fallback={null}>
              <OwnerPinModal
                isOpen={true}
                mode="setup"
                businessId={currentBusiness?.id}
                userEmail={currentUser?.email}
                roleLabel={currentUser?.role === 'super_admin' ? 'Super Admin' : 'Store Owner'}
                hasPasskeyHint={ownerPinHasPasskey}
                onClose={() => setOwnerPinSetupDismissedEpoch(sessionEpoch)}
                onSuccess={({ updatedAt, emailWarning }) => {
                  markOwnerPinConfigured(updatedAt);
                  showToast(
                    emailWarning || 'Personal 4-digit PIN created and confirmed by email.',
                    emailWarning ? 'warning' : 'success'
                  );
                }}
              />
            </Suspense>
          </SilentLazyBoundary>
        )}

      {/* Controlled PWA Service Worker Update Banner */}
      <AnimatePresence>
        {pwaUpdateReady && (
          <motion.div
            key="sokopos-pwa-banner"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, y: 12, scale: 0.96, transition: QUICK_EXIT_TRANSITION }}
            className="fixed bottom-4 right-4 z-[90] max-w-sm rounded-xl border border-emerald-200 bg-white/95 dark:bg-slate-900/95 dark:border-emerald-800 soko-frosted-backdrop shadow-lg p-3.5 flex items-center gap-3"
          >
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 shrink-0">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                SokoPoS update available
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Reload when your cart is clear to activate the latest version.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPwaUpdateReady(false);
                window.__sokoposApplyUpdate?.();
              }}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Update &amp; Reload
            </button>
            <button
              type="button"
              aria-label="Dismiss update notification"
              onClick={() => setPwaUpdateReady(false)}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <PosProvider>
        <PosAppContent />
      </PosProvider>
    </MotionConfig>
  );
}
