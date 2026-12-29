import React, { useEffect, useState } from 'react';
import {
  Scan,
  Lock,
  ChevronDown,
  Building2,
  Check,
  Shield,
  LogOut,
  Store,
  Settings,
  Moon,
  Sun,
  CreditCard,
  Wifi,
  WifiOff,
  ShoppingBag,
  Undo2,
  Redo2,
  UserCog,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { ScannerStatusBadge } from './ScannerStatusBadge';
import { AppLogo } from './common/AppLogo';
import { UserAvatar } from './common/UserAvatar';
import { PWAInstallButton } from './PWAInstallButton';
import { GoogleTranslateWidget } from './common/GoogleTranslateWidget';
import { SellingModeExitModal } from './SellingModeExitModal';
import { EditProfileModal } from './settings/EditProfileModal';
import {
  DropdownSurface,
  DROPDOWN_ENTER_TRANSITION,
  QUICK_EXIT_TRANSITION,
} from './common/MotionPrimitives';
import { isSuperAdminEmail } from '../data/initialData';

interface HeaderProps {
  currentTab?: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin';
  setCurrentTab?: (tab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin') => void;
  openBarcodeScanner: () => void;
  openSuperAdminModal: (tab?: 'tenants' | 'subscriptions' | 'pricing' | 'audit' | 'provision' | 'branding') => void;
  openSignOutModal?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  setCurrentTab,
  openBarcodeScanner,
  openSuperAdminModal,
  openSignOutModal,
}) => {
  const {
    locations,
    currentLocation,
    setCurrentLocationId,
    setIsPinLocked,
    isOnline,
    setIsOnline,
    pendingOfflineCount,
    syncStatus,
    currentUser,
    currentBusiness,
    activeShift,
    openShiftManagement,
    isSuperAdmin,
    logout,
    isAuthTransitioning,
    openBusinessSettings,
    isDarkMode,
    toggleDarkMode,
    showToast,
    isSubscriptionActive,
    openPricingPage,
    isSellingMode,
    isDemoSession,
    enterSellingMode,
    etimsAttentionStats,
    skuKraAuditStats,
    openTaxAndEtimsTab,
    openEtimsRetryQueue,
    t,
  } = usePos();
  const {
    canUndoCart,
    canRedoCart,
    undoCartAction,
    redoCartAction,
  } = useCheckout();

  const [isLocationMenuOpen, setIsLocationMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isUtilitiesExpanded, setIsUtilitiesExpanded] = useState(false);
  const [isScannerDiagOpen, setIsScannerDiagOpen] = useState(false);
  const [isExitSellingModalOpen, setIsExitSellingModalOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [undoIconError, setUndoIconError] = useState(false);

  const handleOpenScanner = () => {
    setIsUserMenuOpen(false);
    if (!activeShift || activeShift.status !== 'open') {
      showToast(
        'Scan Blocked: An active shift session is required before scanning items. Please open a shift first.',
        'error'
      );
      if (!isSellingMode) {
        openShiftManagement();
      }
      return;
    }
    openBarcodeScanner();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndoCart) {
          e.preventDefault();
          undoCartAction();
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (canRedoCart) {
          e.preventDefault();
          redoCartAction();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUndoCart, canRedoCart, undoCartAction, redoCartAction]);

  return (
    <header
      id="main-pos-header"
      className={`border-b h-14 sm:h-16 px-3 sm:px-4 md:px-6 flex items-center justify-between gap-3 shrink-0 z-50 sticky top-0 shadow-xs transition-colors ${
        isDarkMode ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
      }`}
    >
      {/* Zone 1: Brand & Active Branch Switcher */}
      <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
        <AppLogo
          theme={isDarkMode ? 'dark' : 'light'}
          size="md"
          onClick={() => {
            if (isSellingMode) return;
            if (typeof window !== 'undefined') {
              window.history.pushState(null, '', '/');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }
          }}
          className={`${isSellingMode ? 'cursor-default' : 'cursor-pointer hover:opacity-85'} transition-opacity shrink-0`}
        />

        {/* Branch Switcher (Desktop) */}
        <div className="hidden lg:block relative min-w-0">
          <button
            id="header-location-picker-btn"
            type="button"
            onClick={() => setIsLocationMenuOpen(!isLocationMenuOpen)}
            aria-expanded={isLocationMenuOpen}
            className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 min-h-[40px] rounded-lg border border-slate-200/80 dark:border-slate-700/80 transition-colors duration-150 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600"
            title={`Active Branch: ${currentLocation.name}`}
          >
            <Building2 className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            <span className="font-semibold truncate max-w-[160px]">
              {currentLocation.name}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0 transition-transform duration-150 ${
                isLocationMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          <DropdownSurface
            isOpen={isLocationMenuOpen}
            showBackdrop
            onClose={() => setIsLocationMenuOpen(false)}
            className="origin-top-left absolute top-full left-0 mt-1.5 w-72 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-slate-200 dark:border-slate-800 p-1.5 z-50"
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              Branches · {currentBusiness.name}
            </div>
            <div className="space-y-0.5">
              {locations.map((loc) => {
                const isSelected = loc.id === currentLocation.id;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => {
                      setCurrentLocationId(loc.id);
                      setIsLocationMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-xs transition-colors duration-150 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-medium'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate">{loc.name}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">
                        {loc.city} · {loc.code}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                        loc.isOnline ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {loc.isOnline ? 'Online' : 'Offline'}
                    </span>
                  </button>
                );
              })}
            </div>
            {!isSellingMode && (
              <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-800">
                <button
                  id="header-manage-branches-btn"
                  type="button"
                  onClick={() => {
                    setIsLocationMenuOpen(false);
                    openBusinessSettings('branches');
                  }}
                  className="w-full flex items-center gap-2 py-2 px-2.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition-colors duration-150 cursor-pointer"
                >
                  <Store className="w-3.5 h-3.5 shrink-0" />
                  <span>Manage Branches &amp; Terminals</span>
                </button>
              </div>
            )}
          </DropdownSurface>
        </div>
      </div>

      {/* Zone 2 & 3: Live Status Pill + Selling Mode Toggle + Direct Scan + Undo/Redo + User Menu */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Persistent Plain-Language Online / Offline / Queued Status Pill */}
        {(() => {
          const isSyncingNow = isOnline && syncStatus === 'syncing';
          const hasQueued = pendingOfflineCount > 0;
          const canOpenSync = Boolean(setCurrentTab && !isSellingMode);
          const pillLabel = !isOnline
            ? hasQueued
              ? `Offline · ${pendingOfflineCount}`
              : 'Offline'
            : isSyncingNow
            ? 'Syncing…'
            : hasQueued
            ? `${pendingOfflineCount} queued`
            : 'Online';
          const pillTitle = !isOnline
            ? hasQueued
              ? `Offline — ${pendingOfflineCount} sale${pendingOfflineCount === 1 ? '' : 's'} saved on this device waiting to sync`
              : 'Offline — new sales will save safely on this device'
            : isSyncingNow
            ? 'Syncing saved records with the cloud'
            : hasQueued
            ? `${pendingOfflineCount} saved record${pendingOfflineCount === 1 ? '' : 's'} waiting to sync`
            : 'Connected — sales sync automatically';
          const toneClass = !isOnline || hasQueued
            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60'
            : isSyncingNow
            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/60'
            : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50';
          return (
            <button
              id="header-connection-status-btn"
              type="button"
              onClick={() => {
                if (canOpenSync && setCurrentTab) setCurrentTab('cloud-sync');
              }}
              disabled={!canOpenSync}
              role="status"
              aria-live="polite"
              aria-label={pillTitle}
              title={pillTitle}
              className={`inline-flex items-center gap-1.5 px-2.5 min-h-[36px] sm:min-h-[40px] rounded-full border text-[11px] sm:text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums ${toneClass} ${
                canOpenSync ? 'cursor-pointer' : 'cursor-default'
              } focus-visible:outline-2 focus-visible:outline-blue-600`}
            >
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : isSyncingNow || hasQueued ? (
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncingNow ? 'animate-spin' : ''}`} aria-hidden="true" />
              ) : (
                <Wifi className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{pillLabel}</span>
              {(!isOnline || hasQueued) && (
                <span className="sm:hidden">{hasQueued ? pendingOfflineCount : 'Off'}</span>
              )}
            </button>
          );
        })()}

        {/* Clickable eTIMS Alert Badge (Manager/Owner only, hidden in Selling Mode & Demo) */}
        {!isSellingMode &&
          !isDemoSession &&
          etimsAttentionStats.totalAttention > 0 &&
          (isSuperAdmin ||
            ['business_owner', 'manager', 'accountant', 'supervisor', 'super_admin'].includes(
              currentUser?.role || ''
            )) && (() => {
            const hasFailed = etimsAttentionStats.failedCount > 0;
            const alertTitle = `${etimsAttentionStats.failedCount} failed, ${etimsAttentionStats.pendingCount} pending CU, ${etimsAttentionStats.waitingSaleCount} blocked credit notes — click to open eTIMS Retry Queue`;
            return (
              <button
                id="header-etims-alert-btn"
                type="button"
                onClick={openEtimsRetryQueue}
                title={alertTitle}
                aria-label={alertTitle}
                className={`inline-flex items-center gap-1.5 px-2.5 min-h-[36px] sm:min-h-[40px] rounded-lg border text-[11px] sm:text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  hasFailed
                    ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/60'
                    : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="font-mono">
                  eTIMS · {etimsAttentionStats.totalAttention}
                </span>
              </button>
            );
          })()}

        {/* Clickable 8-Digit KRA SKU Audit Alert (Owner/Manager/Accountant only, hidden in Selling Mode & Demo) */}
        {!isSellingMode &&
          !isDemoSession &&
          skuKraAuditStats.needsAttentionCount > 0 &&
          (isSuperAdmin ||
            ['business_owner', 'manager', 'accountant', 'supervisor', 'super_admin'].includes(
              currentUser?.role || ''
            )) && (
            <button
              id="header-kra-sku-alert-btn"
              type="button"
              onClick={() => openTaxAndEtimsTab('sku_audit')}
              title={`${skuKraAuditStats.needsAttentionCount} product(s) missing or using non-8-digit KRA classification codes — click to open SKU Pre-Flight Audit`}
              aria-label={`${skuKraAuditStats.needsAttentionCount} SKUs need 8-digit KRA classification codes`}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 min-h-[36px] sm:min-h-[40px] rounded-lg border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 text-[11px] sm:text-xs font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono">
                SKU Codes · {skuKraAuditStats.needsAttentionCount}
              </span>
            </button>
          )}

        {/* Promoted 1-Tap Barcode Scanner Button (F2) hidden on Register/Selling Mode where inline Scan already lives */}
        {!isSellingMode && currentTab !== 'register' && (() => {
          const shiftReady = Boolean(activeShift && activeShift.status === 'open');
          return (
            <button
              id="header-top-scan-btn"
              type="button"
              onClick={handleOpenScanner}
              aria-label={shiftReady ? 'Open barcode scanner (F2)' : 'Open a shift to scan barcodes'}
              title={shiftReady ? 'Scan barcode (F2)' : 'Open a shift first to scan barcodes'}
              className={`inline-flex items-center gap-1.5 px-2.5 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                shiftReady
                  ? 'bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200/90 dark:border-slate-700/80'
                  : 'bg-slate-50/70 dark:bg-slate-800/40 text-slate-400 dark:text-slate-500 border-dashed border-slate-300 dark:border-slate-700 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              <Scan className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">Scan</span>
            </button>
          );
        })()}

        {/* Top Header Selling Mode Toggle (1-click ON; PIN required to exit) */}
        <button
          id="header-selling-mode-btn"
          type="button"
          aria-pressed={isSellingMode}
          onClick={() => {
            if (isSellingMode) {
              setIsExitSellingModalOpen(true);
            } else {
              enterSellingMode();
            }
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[40px] rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-600 ${
            isSellingMode
              ? 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-600'
              : 'bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/90 dark:border-slate-700/80'
          }`}
          title={
            isSellingMode
              ? 'Selling Mode active (All tabs hidden) — Click to enter PIN and exit'
              : 'Turn on Selling Mode to hide all tabs and lock to checkout'
          }
        >
          {isSellingMode ? (
            <>
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Exit Selling Mode</span>
            </>
          ) : (
            <>
              <ShoppingBag className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>Selling Mode</span>
            </>
          )}
        </button>

        {/* Register Undo / Redo Action Cluster */}
        <div
          className="flex items-center bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 rounded-lg p-0.5"
          role="group"
          aria-label="Cart undo and redo controls"
        >
          <button
            id="header-undo-btn"
            type="button"
            onClick={undoCartAction}
            disabled={!canUndoCart}
            aria-label="Undo last cart action"
            title={canUndoCart ? 'Undo last cart action (Ctrl+Z)' : 'Nothing to undo'}
            className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-md text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-900 active:scale-[0.97] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            {undoIconError ? (
              <Undo2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <img
                src="/assets/aistudio/undo_00256355.png"
                alt="Undo"
                onError={() => setUndoIconError(true)}
                className="w-3.5 h-3.5 object-contain shrink-0 dark:invert"
              />
            )}
            <span className="hidden md:inline">Undo</span>
          </button>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />

          <button
            id="header-redo-btn"
            type="button"
            onClick={redoCartAction}
            disabled={!canRedoCart}
            aria-label="Redo cart action"
            title={canRedoCart ? 'Redo cart action (Ctrl+Y)' : 'Nothing to redo'}
            className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-md text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-900 active:scale-[0.97] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            {undoIconError ? (
              <Redo2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <img
                src="/assets/aistudio/undo_00256355.png"
                alt="Redo"
                onError={() => setUndoIconError(true)}
                className="w-3.5 h-3.5 object-contain shrink-0 -scale-x-100 dark:invert"
              />
            )}
            <span className="hidden md:inline">Redo</span>
          </button>
        </div>

        {/* Consolidated User & Progressive Terminal Utilities Menu */}
        <div className="relative pl-1 sm:pl-2">
          <button
            id="header-user-menu-btn"
            type="button"
            onClick={() => {
              setIsUserMenuOpen((prev) => {
                if (prev) setIsUtilitiesExpanded(false);
                return !prev;
              });
            }}
            aria-expanded={isUserMenuOpen}
            className="flex items-center gap-2 min-h-[44px] px-2 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
            title="Account & Terminal Utilities"
          >
            <div className="hidden md:block text-right min-w-0">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-tight truncate max-w-[140px]">
                {currentUser?.displayName || currentUser?.name || 'Authorized User'}
              </div>
              <div className="text-[11px] text-slate-400 dark:text-slate-400 font-normal truncate max-w-[140px]">
                {isSuperAdmin
                  ? isDemoSession
                    ? 'Store Manager'
                    : 'Platform Support'
                  : (currentBusiness?.id === currentUser?.businessId
                      ? currentBusiness?.name
                      : currentUser?.businessName) || 'Authorized Staff'}
              </div>
            </div>
            <UserAvatar
              name={currentUser?.name || 'Authorized User'}
              displayName={currentUser?.displayName}
              initials={currentUser?.initials}
              avatarUrl={currentUser?.avatarUrl}
              avatarColor={
                currentUser?.avatarColor ||
                (isSuperAdmin && !isDemoSession ? 'bg-slate-800' : 'bg-blue-600')
              }
              size="sm"
              roundedClassName="rounded-lg"
            />
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hidden sm:block shrink-0 transition-transform duration-150 ${
                isUserMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          <DropdownSurface
            isOpen={Boolean(isUserMenuOpen && currentUser)}
            showBackdrop
            onClose={() => {
              setIsUserMenuOpen(false);
              setIsUtilitiesExpanded(false);
            }}
            className="origin-top-right absolute top-full right-0 mt-1.5 w-72 sm:w-80 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800 p-2 z-50 text-xs max-h-[min(560px,calc(100vh-4.5rem))] overflow-y-auto modal-scrollbar overscroll-contain"
          >
            {currentUser && (
              <>
                {/* User Summary */}
                <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-950/70 rounded-lg mb-1.5 border border-transparent dark:border-slate-800/80 flex items-center gap-2.5">
                  <UserAvatar
                    name={currentUser.name}
                    displayName={currentUser.displayName}
                    initials={currentUser.initials}
                    avatarUrl={currentUser.avatarUrl}
                    avatarColor={
                      currentUser.avatarColor ||
                      (isSuperAdmin && !isDemoSession ? 'bg-slate-800' : 'bg-blue-600')
                    }
                    size="md"
                    roundedClassName="rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                      {currentUser.displayName || currentUser.name}
                    </div>
                    {currentUser.displayName &&
                      currentUser.displayName.trim() !== currentUser.name && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Official: {currentUser.name}
                        </div>
                      )}
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                      {isSuperAdminEmail(currentUser.email) ? 'support@sokopos.co.ke' : currentUser.email}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 capitalize truncate">
                      {currentUser.role === 'super_admin'
                        ? isDemoSession
                          ? 'Store Manager'
                          : 'Platform Support'
                        : currentUser.role.replace('_', ' ')}{' '}
                      ·{' '}
                      {(isSuperAdmin || currentBusiness?.id === currentUser.businessId
                        ? currentBusiness?.name
                        : currentUser.businessName) || 'Business Account'}
                      {currentUser.firebaseUid ? ' · Verified' : ''}
                    </div>
                  </div>
                </div>

                {/* Essential Account Actions */}
                <div className="space-y-0.5 mb-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <button
                    id="user-menu-edit-profile-btn"
                    type="button"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      setIsEditProfileOpen(true);
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                  >
                    <UserCog className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="leading-tight">Edit Profile</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">
                        Photo, badge color &amp; display name
                      </div>
                    </div>
                  </button>

                  {!isSellingMode && (
                    <button
                      id="user-menu-business-settings-btn"
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        openBusinessSettings('profile');
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                    >
                      <Settings className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="leading-tight">Store Settings</div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 font-normal">
                          Profile, Taxes, Hardware &amp; PINs
                        </div>
                      </div>
                    </button>
                  )}

                  {!isSellingMode && isSuperAdmin && !isDemoSession && (
                    <button
                      id="user-menu-superadmin-console-btn"
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        openSuperAdminModal('tenants');
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                    >
                      <Shield className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      <span>Platform Console</span>
                    </button>
                  )}

                  <button
                    id="user-menu-lock-register-btn"
                    type="button"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      setIsPinLocked(true);
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                  >
                    <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span>{t('action_lock_terminal', 'Lock Register (Enter PIN)')}</span>
                  </button>
                </div>

                {/* Progressive Disclosure: Terminal Utilities Accordion */}
                <div className="mb-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <button
                    id="user-menu-utilities-toggle-btn"
                    type="button"
                    aria-expanded={isUtilitiesExpanded}
                    onClick={() => setIsUtilitiesExpanded((prev) => !prev)}
                    className="w-full min-h-[40px] flex items-center justify-between px-3 py-2 rounded-lg text-left font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <span>Terminal Utilities</span>
                      {!isOnline && (
                        <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">· Offline</span>
                      )}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${
                        isUtilitiesExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <AnimatePresence initial={false}>
                    {isUtilitiesExpanded && (
                      <motion.div
                        key="header-utilities-panel"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0, transition: DROPDOWN_ENTER_TRANSITION }}
                        exit={{ opacity: 0, y: -4, transition: QUICK_EXIT_TRANSITION }}
                        className="mt-1 space-y-0.5 pl-1"
                      >
                      {!isSellingMode && (
                        <button
                          id="user-menu-pricing-plans-btn"
                          type="button"
                          onClick={() => {
                            setIsUserMenuOpen(false);
                            openPricingPage();
                          }}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <CreditCard className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                            <span className="truncate">POS Packages &amp; Plan</span>
                          </span>
                          <span
                            className={`text-[11px] font-semibold capitalize whitespace-nowrap shrink-0 ${
                              !isSubscriptionActive && !isSuperAdmin ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {!isSubscriptionActive && !isSuperAdmin
                              ? 'Activate'
                              : currentBusiness?.plan || 'Plans'}
                          </span>
                        </button>
                      )}

                      <button
                        id="header-barcode-scanner-btn"
                        type="button"
                        onClick={handleOpenScanner}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Scan className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                          <span>{t('action_scan', 'Optical Barcode Scanner')}</span>
                        </span>
                        <kbd className="text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded">
                          F2
                        </kbd>
                      </button>

                      <button
                        id="header-scanner-status-pill"
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          setIsScannerDiagOpen(true);
                        }}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Scan className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                          <span>Scanner Diagnostics</span>
                        </span>
                        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Ready</span>
                      </button>

                      <button
                        id="header-theme-toggle-btn"
                        type="button"
                        onClick={toggleDarkMode}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          {isDarkMode ? (
                            <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                          ) : (
                            <Moon className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <span>Appearance</span>
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                          {isDarkMode ? 'Dim Dark' : 'Light'}
                        </span>
                      </button>

                      {(isDemoSession || isSuperAdmin) && (
                        <button
                          id="header-toggle-offline-btn"
                          type="button"
                          onClick={() => setIsOnline(!isOnline)}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors duration-150 cursor-pointer"
                          title="Toggle Network Simulation (Online/Offline Mode)"
                        >
                          <span className="flex items-center gap-2.5">
                            {isOnline ? (
                              <Wifi className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                            ) : (
                              <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            )}
                            <span>Simulate Network</span>
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              isOnline ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {isOnline ? 'Online' : 'Simulated Offline'}
                          </span>
                        </button>
                      )}

                      <div className="px-3 py-1.5">
                        <GoogleTranslateWidget />
                      </div>

                      <PWAInstallButton variant="menu-item" />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Sign Out */}
                <button
                  id="user-menu-signout-btn"
                  type="button"
                  disabled={isAuthTransitioning}
                  onClick={() => {
                    if (isAuthTransitioning) return;
                    setIsUserMenuOpen(false);
                    if (openSignOutModal) {
                      openSignOutModal();
                    } else {
                      logout();
                    }
                  }}
                  className="w-full min-h-[40px] flex items-center justify-between px-3 py-2 rounded-lg text-left font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <LogOut className="w-4 h-4 text-red-500 dark:text-red-400 shrink-0" />
                    <span>{t('action_logout', 'Sign Out of POS')}</span>
                  </span>
                  {activeShift && (
                    <span className="text-[11px] font-medium text-red-600 dark:text-red-400">
                      Shift Open
                    </span>
                  )}
                </button>
              </>
            )}
          </DropdownSurface>
        </div>
      </div>

      {/* Scanner Diagnostics Modal (Controlled so closing dropdown never unmounts modal) */}
      <ScannerStatusBadge
        hideTrigger
        open={isScannerDiagOpen}
        onOpenChange={setIsScannerDiagOpen}
      />

      {/* PIN-Protected Exit Selling Mode Modal */}
      <SellingModeExitModal
        isOpen={isExitSellingModalOpen}
        onClose={() => setIsExitSellingModalOpen(false)}
      />

      {/* Self-Service Profile Personalization Modal */}
      <EditProfileModal
        isOpen={isEditProfileOpen}
        onClose={() => setIsEditProfileOpen(false)}
      />
    </header>
  );
};
