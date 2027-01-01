import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { SPRING_ENTER_TRANSITION, QUICK_EXIT_TRANSITION } from './MotionPrimitives';
import {
  X,
  ArrowRight,
  Home,
  Layers,
  Smartphone,
  Cpu,
  CreditCard,
  ShoppingCart,
  Package,
  BarChart3,
  Clock,
  FileText,
  History,
  Truck,
  Users,
  RefreshCw,
  Settings,
  ShieldCheck,
  Monitor,
  Gift,
  Lock,
  Download,
  BookOpen,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { scrollToTop } from '../../utils/scrollUtils';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { BrowserInstallGuideModal, IOSInstallGuideModal } from '../PWAInstallButton';

export interface MobileSlideDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateSection?: (sectionId: string) => void;
  onNavigateHowItWorks?: () => void;
  onNavigatePricing?: () => void;
  onAuthAction?: () => void;
  onNavigateTab?: (
    tab:
      | 'register'
      | 'inventory'
      | 'suppliers'
      | 'analytics'
      | 'reports'
      | 'activity-history'
      | 'cloud-sync'
      | 'staff'
      | 'shifts'
      | 'customers'
      | 'settings'
      | 'super-admin'
  ) => void;
  isLoggedIn?: boolean;
  currentPage?: 'landing' | 'pricing' | 'how-it-works';
  triggerButtonRef?: React.RefObject<HTMLButtonElement | null>;
}

export const MobileSlideDrawer: React.FC<MobileSlideDrawerProps> = ({
  isOpen,
  onClose,
  onNavigateSection,
  onNavigateHowItWorks,
  onNavigatePricing,
  onAuthAction,
  onNavigateTab,
  isLoggedIn = false,
  currentPage = 'landing',
  triggerButtonRef,
}) => {
  const slideMenuRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Safe POS context extraction
  let posContext: ReturnType<typeof usePos> | null = null;
  try {
    posContext = usePos();
  } catch {
    posContext = null;
  }
  const isSuperAdmin = posContext?.isSuperAdmin ?? false;
  const isDemoSession = posContext?.isDemoSession ?? false;
  const isOwnerOrAdmin = posContext?.currentUser?.role === 'business_owner' || isSuperAdmin;
  const entitlements = posContext?.entitlements;
  const isCurrentlyPricing = currentPage === 'pricing' || Boolean(posContext?.isPricingPageOpen);
  const { isInstallable, isInstalled, isIOS, browserHint, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showBrowserGuide, setShowBrowserGuide] = useState(false);

  // Manage accessibility, focus trap, escape key, and body scroll locking
  useEffect(() => {
    if (!isOpen) return;

    // Save previous active element for restoration on close
    previousFocusRef.current = (document.activeElement as HTMLElement) || triggerButtonRef?.current || null;

    // Prevent background body scroll
    const originalBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Set focus to the first focusable element inside drawer (close button)
    const focusTimer = setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 50);

    // Keyboard handlers: Escape key and Focus Trap (Tab / Shift+Tab)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && slideMenuRef.current) {
        const focusableElements = slideMenuRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement || !slideMenuRef.current.contains(document.activeElement)) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement || !slideMenuRef.current.contains(document.activeElement)) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    // Close drawer automatically if viewport is resized to desktop breakpoint (>= 768px / md)
    const handleResize = () => {
      if (window.innerWidth >= 768) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);

    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = originalBodyOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);

      // Return focus to trigger button or previous active element
      if (triggerButtonRef?.current) {
        triggerButtonRef.current.focus();
      } else if (previousFocusRef.current) {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, onClose, triggerButtonRef]);

  // Navigation handlers
  const handleItemClick = (action: () => void) => {
    onClose();
    // Allow drawer exit transition to start smoothly before executing navigation
    setTimeout(() => {
      action();
    }, 50);
  };

  const handleScrollHome = () => {
    handleItemClick(() => {
      if (isCurrentlyPricing) {
        if (onNavigateSection) {
          onNavigateSection('home');
        } else if (onAuthAction) {
          onAuthAction();
        }
        posContext?.closePricingPage();
        scrollToTop(true);
      } else {
        if (onNavigateSection) {
          onNavigateSection('home');
        } else {
          scrollToTop(true);
        }
      }
    });
  };

  const handleSectionNav = (sectionId: string) => {
    handleItemClick(() => {
      if (onNavigateSection) {
        onNavigateSection(sectionId);
      } else {
        if (isCurrentlyPricing) {
          posContext?.closePricingPage();
        }
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        } else {
          window.location.hash = `#${sectionId}`;
        }
      }
    });
  };

  const handleHowItWorksNav = () => {
    handleItemClick(() => {
      if (currentPage === 'how-it-works') {
        scrollToTop(true);
      } else if (onNavigateHowItWorks) {
        onNavigateHowItWorks();
      } else {
        if (isCurrentlyPricing) {
          posContext?.closePricingPage();
        }
        if (typeof window !== 'undefined') {
          window.history.pushState(null, '', '/how-it-works');
          window.dispatchEvent(new Event('sokopos-route-change'));
        }
      }
    });
  };

  const handlePricingNav = () => {
    handleItemClick(() => {
      if (isCurrentlyPricing) {
        scrollToTop(true);
      } else if (onNavigatePricing) {
        onNavigatePricing();
      } else if (posContext?.openPricingPage) {
        posContext.openPricingPage();
      } else if (typeof window !== 'undefined') {
        window.history.pushState(null, '', '/pricing');
        window.dispatchEvent(new Event('sokopos-route-change'));
      }
    });
  };

  const handleFooterCta = () => {
    handleItemClick(() => {
      if (isLoggedIn) {
        if (onNavigateTab) {
          onNavigateTab('register');
        } else if (onAuthAction) {
          onAuthAction();
        }
      } else {
        if (isCurrentlyPricing) {
          posContext?.closePricingPage();
        }
        if (onAuthAction) {
          onAuthAction();
        } else {
          window.location.hash = '#register';
        }
      }
    });
  };

  const handleGetAppClick = () => {
    handleItemClick(() => {
      if (isInstallable) {
        void install();
        return;
      }
      if (isIOS) {
        setShowIOSGuide(true);
        return;
      }
      setShowBrowserGuide(true);
    });
  };

  // Determine if we should show the operational POS tabs (authenticated user or onNavigateTab provided)
  const isPosOperational = Boolean(isLoggedIn && onNavigateTab);

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <>
      <AnimatePresence>
      {isOpen && (
        <>
          {/* Semi-Transparent Frosted Backdrop */}
          <motion.div
            key="mobile-drawer-backdrop"
            id="menu-backdrop"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, transition: QUICK_EXIT_TRANSITION }}
            className="soko-overlay-backdrop no-print fixed inset-0 z-40 bg-slate-950/55 dark:bg-slate-950/75 soko-frosted-backdrop"
            aria-hidden="true"
          />

          {/* Slide-In Drawer Navigation Menu */}
          <motion.aside
            key="mobile-drawer-panel"
            id="slide-menu"
            ref={slideMenuRef}
            tabIndex={-1}
            aria-label="Mobile Navigation Drawer"
            initial={{ opacity: 0.85, x: 40 }}
            animate={{ opacity: 1, x: 0, transition: SPRING_ENTER_TRANSITION }}
            exit={{ opacity: 0, x: 32, transition: QUICK_EXIT_TRANSITION }}
            className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-xs bg-white shadow-2xl flex flex-col"
          >
        {/* Drawer Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50 shrink-0">
          <div className="flex items-center gap-2.5 text-slate-900 font-bold text-lg min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#28a745] flex items-center justify-center text-white text-xs shadow-sm shadow-emerald-500/20 shrink-0">
              <Layers className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-lg text-slate-900 tracking-tight">Navigation</span>
          </div>

          {/* Close Button inside drawer */}
          <button
            id="menu-close"
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 focus:outline-none transition-all cursor-pointer shrink-0"
            aria-label="Close menu"
          >
            <X className="w-5 h-5 text-slate-600" />
          </button>
        </div>

        {/* Scrollable Navigation Items */}
        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
          {isPosOperational ? (
            /* Authenticated POS Terminal Navigation Items */
            <>
              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('register'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <ShoppingCart className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Register / Sell</span>
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('inventory'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <Package className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Inventory Catalog</span>
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('analytics'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <BarChart3 className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Sales Analytics</span>
                {!isSuperAdmin && entitlements && !entitlements.capabilities.analytics && (
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('shifts'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <Clock className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Shifts & Till Sessions</span>
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('reports'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <FileText className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Thermal Z-Reports</span>
              </button>

              {isOwnerOrAdmin && (
                <button
                  type="button"
                  onClick={() => handleItemClick(() => onNavigateTab!('activity-history'))}
                  className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
                >
                  <History className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                  <span className="truncate flex-1">Activity &amp; History</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('suppliers'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <Truck className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Suppliers & Invoices</span>
                {!isSuperAdmin && entitlements && !entitlements.capabilities.suppliers && (
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('customers'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <Users className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Customers & Daftari</span>
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('cloud-sync'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <RefreshCw className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Cloud Sync Vault</span>
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => onNavigateTab!('settings'))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
              >
                <Settings className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Store Settings</span>
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => posContext?.setIsAffiliateModalOpen(true))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-emerald-700 transition-all cursor-pointer group text-sm w-full text-left"
              >
                <Gift className="w-5 h-5 text-emerald-600 group-hover:text-emerald-700 transition-colors shrink-0" />
                <span className="truncate flex-1">Refer &amp; Earn (20%)</span>
              </button>

              {isSuperAdmin && !isDemoSession && (
                <button
                  type="button"
                  onClick={() => handleItemClick(() => onNavigateTab!('super-admin'))}
                  className="drawer-item flex items-center gap-3 px-3.5 py-3 rounded-xl text-slate-700 font-medium hover:bg-emerald-50 hover:text-[#28a745] transition-all cursor-pointer group text-sm w-full text-left"
                >
                  <ShieldCheck className="w-5 h-5 text-amber-500 group-hover:text-[#28a745] transition-colors shrink-0" />
                  <span className="truncate flex-1">Platform Console</span>
                </button>
              )}
            </>
          ) : (
            /* Public Landing & Showcase SokoPoS Content */
            <>
              <button
                type="button"
                onClick={handleScrollHome}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-[#090d16] font-bold hover:bg-emerald-50 hover:text-[#28a745] transition-colors cursor-pointer group text-sm w-full text-left"
              >
                <Home className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Home</span>
              </button>

              <button
                type="button"
                onClick={() => handleSectionNav('solutions')}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-[#090d16] font-bold hover:bg-emerald-50 hover:text-[#28a745] transition-colors cursor-pointer group text-sm w-full text-left"
              >
                <Layers className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Solutions</span>
              </button>

              <button
                type="button"
                onClick={() => handleSectionNav('payments')}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-[#090d16] font-bold hover:bg-emerald-50 hover:text-[#28a745] transition-colors cursor-pointer group text-sm w-full text-left"
              >
                <Smartphone className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Platform</span>
              </button>

              <button
                type="button"
                onClick={() => handleSectionNav('hardware')}
                className="hidden md:flex drawer-item items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-[#090d16] font-bold hover:bg-emerald-50 hover:text-[#28a745] transition-colors cursor-pointer group text-sm w-full text-left"
              >
                <Cpu className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Hardware</span>
              </button>

              <button
                type="button"
                onClick={handleHowItWorksNav}
                className={`drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl font-bold hover:bg-emerald-50 hover:text-[#28a745] transition-colors cursor-pointer group text-sm w-full text-left ${
                  currentPage === 'how-it-works' ? 'bg-emerald-50 text-[#15803d]' : 'text-[#090d16]'
                }`}
              >
                <BookOpen
                  className={`w-5 h-5 transition-colors shrink-0 ${
                    currentPage === 'how-it-works'
                      ? 'text-[#15803d]'
                      : 'text-slate-400 group-hover:text-[#28a745]'
                  }`}
                />
                <span className="truncate flex-1">How It Works</span>
              </button>

              <button
                type="button"
                onClick={handlePricingNav}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-[#090d16] font-bold hover:bg-emerald-50 hover:text-[#28a745] transition-colors cursor-pointer group text-sm w-full text-left"
              >
                <CreditCard className="w-5 h-5 text-slate-400 group-hover:text-[#28a745] transition-colors shrink-0" />
                <span className="truncate flex-1">Pricing</span>
              </button>

              <button
                type="button"
                onClick={() => handleItemClick(() => posContext?.setIsAffiliateModalOpen(true))}
                className="drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-[#090d16] font-bold hover:bg-emerald-50 hover:text-emerald-700 transition-colors cursor-pointer group text-sm w-full text-left"
              >
                <Gift className="w-5 h-5 text-emerald-600 group-hover:text-emerald-700 transition-colors shrink-0" />
                <span className="truncate flex-1">Partners</span>
              </button>

              {!isInstalled && (
                <button
                  type="button"
                  onClick={handleGetAppClick}
                  className="drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-[#090d16] font-bold hover:bg-blue-50 hover:text-[#0067b8] transition-colors cursor-pointer group text-sm w-full text-left"
                >
                  <Download className="w-5 h-5 text-[#0067b8] transition-colors shrink-0" />
                  <span className="truncate flex-1">Get the App</span>
                </button>
              )}
            </>
          )}
          {isPosOperational && !isInstalled && (
            <button
              type="button"
              onClick={handleGetAppClick}
              className="drawer-item flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-slate-700 font-medium hover:bg-blue-50 hover:text-[#0067b8] transition-all cursor-pointer group text-sm w-full text-left"
            >
              <Download className="w-5 h-5 text-[#0067b8] transition-colors shrink-0" />
              <span className="truncate flex-1">Get the App</span>
            </button>
          )}
        </nav>

        {/* Drawer Footer Call to Action */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-2 shrink-0">
          <button
            type="button"
            onClick={handleFooterCta}
            className="drawer-item flex items-center justify-center gap-2 w-full py-3 px-4 rounded-xl text-sm font-semibold text-white bg-[#28a745] hover:bg-[#218838] shadow-sm shadow-emerald-600/25 transition-all hover:shadow-md cursor-pointer whitespace-nowrap"
          >
            {isPosOperational ? (
              <>
                <Monitor className="w-4 h-4 shrink-0" />
                <span>Open Till</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </>
            ) : (
              <>
                <span>Sign in or set up shop</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </>
            )}
          </button>
          <div className="text-center text-[11px] text-slate-400 pt-1 leading-snug">
            &copy; 2026 Sokoplus Horizon &middot; SokoPoS&trade; &middot; All rights reserved
          </div>
        </div>
      </motion.aside>
        </>
      )}
      </AnimatePresence>
      <IOSInstallGuideModal isOpen={showIOSGuide} onClose={() => setShowIOSGuide(false)} />
      <BrowserInstallGuideModal
        isOpen={showBrowserGuide}
        onClose={() => setShowBrowserGuide(false)}
        browserHint={browserHint}
      />
    </>,
    document.body
  );
};
