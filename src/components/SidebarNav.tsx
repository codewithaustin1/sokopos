import React, { useState, useEffect } from 'react';
import {
  ShoppingCart,
  Package,
  Radio,
  Users,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  RotateCcw,
  Clock,
  FileText,
  History,
  Truck,
  Settings,
  ShieldAlert,
  Share2,
  Lock,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { AnalyticsIcon } from './icons/AnalyticsIcon';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { SectionResizer, useResizablePaneSize } from './common/SectionResizer';
import {
  GlidingIndicator,
  INDICATOR_GLIDE_SPRING,
  ELASTIC_SUBTAB_SPRING,
  SpringBounceBadge,
} from './common/MotionPrimitives';
import { prefetchTabChunk } from '../utils/chunkPrefetch';

interface SidebarNavProps {
  currentTab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin';
  setCurrentTab: (tab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin') => void;
  openBarcodeScanner?: () => void;
  openSuperAdminModal?: (tab?: 'tenants' | 'subscriptions' | 'pricing' | 'audit' | 'provision' | 'branding') => void;
}

const BACK_OFFICE_STORAGE_KEY = 'sokopos_sidebar_backoffice_expanded';
const BACK_OFFICE_TABS = new Set(['suppliers', 'reports', 'activity-history', 'cloud-sync', 'staff', 'settings', 'super-admin']);

export const SidebarNav: React.FC<SidebarNavProps> = ({
  currentTab,
  setCurrentTab,
}) => {
  const {
    pendingOfflineCount,
    currentUser,
    isSuperAdmin,
    isDemoSession,
    openReturnsModal,
    setIsAffiliateModalOpen,
    can,
    entitlements,
    t,
  } = usePos();
  const { cart } = useCheckout();

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isResizingWidth, setIsResizingWidth] = useState(false);
  const [sidebarWidth, setSidebarWidth, resetSidebarWidth] = useResizablePaneSize({
    storageKey: 'sokopos_main_sidebar_width_px',
    defaultValue: 232,
    min: 184,
    max: 360,
  });
  const [isBackOfficeExpanded, setIsBackOfficeExpanded] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(BACK_OFFICE_STORAGE_KEY);
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {}
    return false;
  });

  useEffect(() => {
    if (BACK_OFFICE_TABS.has(currentTab) && !isBackOfficeExpanded) {
      setIsBackOfficeExpanded(true);
    }
  }, [currentTab, isBackOfficeExpanded]);

  const toggleBackOffice = () => {
    setIsBackOfficeExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(BACK_OFFICE_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const cartItemCount = cart.reduce((acc, item) => acc + item.quantity, 0);
  const isOwnerOrAdmin = currentUser?.role === 'business_owner' || isSuperAdmin;

  const primaryNavItems = [
    {
      id: 'register',
      tab: 'register' as const,
      label: t('nav_sell', 'Register'),
      icon: ShoppingCart,
      badge: cartItemCount > 0 ? `${cartItemCount}` : null,
      allowed: can('sell'),
      tierLocked: false,
    },
    {
      id: 'customers',
      tab: 'customers' as const,
      label: t('nav_customers', 'Customers'),
      icon: Users,
      badge: null,
      allowed: can('viewCustomers') || can('manageCustomers'),
      tierLocked: false,
    },
    {
      id: 'inventory',
      tab: 'inventory' as const,
      label: t('nav_inventory', 'Inventory'),
      icon: Package,
      badge: null,
      allowed: can('viewInventory'),
      tierLocked: false,
    },
    {
      id: 'shifts',
      tab: 'shifts' as const,
      label: t('nav_shifts', 'Shifts'),
      icon: Clock,
      badge: null,
      allowed: can('openShift') || can('viewShiftTotals'),
      tierLocked: false,
    },
    {
      id: 'analytics',
      tab: 'analytics' as const,
      label: t('nav_analytics', 'Analytics'),
      icon: AnalyticsIcon,
      badge: null,
      allowed: can('viewAnalytics'),
      tierLocked: !isSuperAdmin && !entitlements.capabilities.analytics,
    },
  ].filter((it) => it.allowed);

  const backOfficeTabItems = [
    {
      id: 'suppliers',
      tab: 'suppliers' as const,
      label: t('nav_suppliers', 'Suppliers'),
      icon: Truck,
      badge: null,
      badgeTone: 'neutral' as const,
      allowed: can('manageSuppliers'),
      tierLocked: !isSuperAdmin && !entitlements.capabilities.suppliers,
    },
    {
      id: 'reports',
      tab: 'reports' as const,
      label: t('nav_reports', 'Reports'),
      icon: FileText,
      badge: null,
      badgeTone: 'neutral' as const,
      allowed: can('viewReports'),
      tierLocked: false,
    },
    {
      id: 'activity-history',
      tab: 'activity-history' as const,
      label: t('nav_activity_history', 'Activity & History'),
      icon: History,
      badge: null,
      badgeTone: 'neutral' as const,
      allowed: isOwnerOrAdmin,
      tierLocked: false,
    },
    {
      id: 'cloud-sync',
      tab: 'cloud-sync' as const,
      label: t('nav_cloud_sync', 'Sync & Backups'),
      icon: Radio,
      badge: pendingOfflineCount > 0 ? `${pendingOfflineCount}` : null,
      badgeTone: 'warning' as const,
      allowed: isOwnerOrAdmin,
      tierLocked: false,
    },
    {
      id: 'staff',
      tab: 'staff' as const,
      label: t('auth_staff_tab', 'Staff Users'),
      icon: Users,
      badge: null,
      badgeTone: 'neutral' as const,
      allowed: isOwnerOrAdmin,
      tierLocked: false,
    },
    {
      id: 'settings',
      tab: 'settings' as const,
      label: t('nav_settings', 'Store Settings'),
      icon: Settings,
      badge: null,
      badgeTone: 'neutral' as const,
      allowed: isOwnerOrAdmin,
      tierLocked: false,
    },
    {
      id: 'superadmin',
      tab: 'super-admin' as const,
      label: t('nav_platform_support', 'Platform Support'),
      icon: ShieldAlert,
      badge: null,
      badgeTone: 'neutral' as const,
      allowed: isSuperAdmin && !isDemoSession,
      tierLocked: false,
    },
  ].filter((it) => it.allowed);

  const hasBackOfficeActive = BACK_OFFICE_TABS.has(currentTab);

  return (
    <>
    <aside
      id="left-vertical-sidebar-nav"
      style={
        isCollapsed
          ? undefined
          : ({ '--sidebar-w': `${sidebarWidth}px` } as React.CSSProperties)
      }
      className={`hidden lg:flex flex-col h-full bg-white ${
        isCollapsed ? 'border-r border-slate-200 w-16' : 'lg:w-[var(--sidebar-w)]'
      } ${
        isResizingWidth ? 'transition-none' : 'transition-[width] duration-200 ease-in-out'
      } select-none shrink-0 z-20`}
      aria-label="Vertical Navigation"
    >
      {/* Navigation Items Area */}
      <div className="flex-1 py-3.5 px-2.5 space-y-4 overflow-y-auto">
        {/* Core Daily Operations */}
        <nav className="space-y-1">
          {primaryNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.tab;
            return (
              <motion.button
                key={item.id}
                type="button"
                id={`sidebar-nav-${item.id}`}
                whileTap={{ scale: 0.975 }}
                transition={ELASTIC_SUBTAB_SPRING}
                onPointerEnter={() => prefetchTabChunk(item.tab)}
                onPointerDown={() => prefetchTabChunk(item.tab)}
                onFocus={() => prefetchTabChunk(item.tab)}
                onClick={() => setCurrentTab(item.tab)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer group whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-1 ${
                  isActive
                    ? 'text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                } ${isCollapsed ? 'justify-center px-2' : ''}`}
                title={item.label}
              >
                {isActive && (
                  <GlidingIndicator
                    layoutId={isCollapsed ? 'sidebar-active-collapsed' : 'sidebar-active-expanded'}
                    className="absolute inset-0 rounded-lg bg-blue-600"
                    transition={INDICATOR_GLIDE_SPRING}
                  />
                )}
                <Icon
                  className={`relative z-10 w-4 h-4 shrink-0 transition-colors duration-150 ${
                    isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700'
                  }`}
                />
                {!isCollapsed && (
                  <span className="relative z-10 flex-1 text-left truncate">{item.label}</span>
                )}
                {!isCollapsed && item.tierLocked && (
                  <Lock
                    className={`relative z-10 w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-white/80' : 'text-slate-400'
                    }`}
                    aria-label="Requires plan upgrade"
                  />
                )}
                {!isCollapsed && item.badge && (
                  item.id === 'register' ? (
                    <SpringBounceBadge
                      bounceKey={item.badge}
                      peakScale={1.34}
                      hopY={-2.5}
                      className={`relative z-10 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-mono tabular-nums font-bold leading-none shrink-0 ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {item.badge}
                    </SpringBounceBadge>
                  ) : (
                    <span
                      className={`relative z-10 text-[11px] font-mono tabular-nums font-bold leading-none shrink-0 ${
                        isActive ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )
                )}
              </motion.button>
            );
          })}
        </nav>

        {/* Progressive Back Office & Tools Group */}
        <div className="pt-3 border-t border-slate-100">
          {!isCollapsed && (
            <button
              id="sidebar-backoffice-toggle-btn"
              type="button"
              aria-expanded={isBackOfficeExpanded}
              onClick={toggleBackOffice}
              className={`w-full min-h-[36px] flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors duration-150 cursor-pointer ${
                hasBackOfficeActive && !isBackOfficeExpanded
                  ? 'text-blue-700 bg-blue-50/70'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <span>Back Office</span>
                {!isBackOfficeExpanded && pendingOfflineCount > 0 && (
                  <span className="font-mono tabular-nums text-[10px] font-bold text-amber-700">
                    · {pendingOfflineCount} pending
                  </span>
                )}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                  isBackOfficeExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}

          <AnimatePresence initial={false}>
            {(isBackOfficeExpanded || isCollapsed) && (
              <motion.nav
                key="sidebar-backoffice-nav"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-1 mt-1"
              >
                {/* Returns & Refunds Modal Action */}
                <motion.button
                  type="button"
                  id="sidebar-nav-returns"
                  whileTap={{ scale: 0.975 }}
                  transition={ELASTIC_SUBTAB_SPRING}
                  onClick={() => openReturnsModal(null)}
                  className={`w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer text-slate-600 hover:text-slate-900 hover:bg-slate-100 group whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-1 ${
                    isCollapsed ? 'justify-center px-2' : ''
                  }`}
                  title="Returns"
                >
                  <RotateCcw className="w-4 h-4 shrink-0 text-slate-400 group-hover:text-slate-700 transition-colors duration-150" />
                  {!isCollapsed && (
                    <span className="flex-1 text-left truncate">
                      {t('nav_returns', 'Returns')}
                    </span>
                  )}
                  {!isCollapsed && !isSuperAdmin && !entitlements.capabilities.returnsAndRefunds && (
                    <Lock className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-label="Requires plan upgrade" />
                  )}
                </motion.button>

                {backOfficeTabItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentTab === item.tab;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      id={`sidebar-nav-${item.id}`}
                      whileTap={{ scale: 0.975 }}
                      transition={ELASTIC_SUBTAB_SPRING}
                      onPointerEnter={() => prefetchTabChunk(item.tab)}
                      onPointerDown={() => prefetchTabChunk(item.tab)}
                      onFocus={() => prefetchTabChunk(item.tab)}
                      onClick={() => setCurrentTab(item.tab)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer group whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-1 ${
                        isActive
                          ? 'text-white font-semibold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      } ${isCollapsed ? 'justify-center px-2' : ''}`}
                      title={item.label}
                    >
                      {isActive && (
                        <GlidingIndicator
                          layoutId={isCollapsed ? 'sidebar-active-collapsed' : 'sidebar-active-expanded'}
                          className="absolute inset-0 rounded-lg bg-blue-600"
                          transition={INDICATOR_GLIDE_SPRING}
                        />
                      )}
                      <Icon
                        className={`relative z-10 w-4 h-4 shrink-0 transition-colors duration-150 ${
                          isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-700'
                        }`}
                      />
                      {!isCollapsed && (
                        <span className="relative z-10 flex-1 text-left truncate">{item.label}</span>
                      )}
                      {!isCollapsed && item.tierLocked && (
                        <Lock
                          className={`relative z-10 w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-white/80' : 'text-slate-400'
                          }`}
                          aria-label="Requires plan upgrade"
                        />
                      )}
                      {!isCollapsed && item.badge && (
                        <span
                          className={`relative z-10 text-[11px] font-mono tabular-nums font-bold leading-none shrink-0 ${
                            isActive
                              ? 'text-blue-100'
                              : item.badgeTone === 'warning'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </motion.button>
                  );
                })}

                {isOwnerOrAdmin && (
                  <motion.button
                    type="button"
                    id="sidebar-nav-affiliates"
                    whileTap={{ scale: 0.975 }}
                    transition={ELASTIC_SUBTAB_SPRING}
                    onClick={() => setIsAffiliateModalOpen(true)}
                    className={`w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer group text-slate-600 hover:text-slate-900 hover:bg-slate-100 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-1 ${
                      isCollapsed ? 'justify-center px-2' : ''
                    }`}
                    title="Refer & Earn (20% Recurring)"
                  >
                    <Share2 className="w-4 h-4 shrink-0 text-slate-400 group-hover:text-slate-700 transition-colors duration-150" />
                    {!isCollapsed && (
                      <span className="flex-1 text-left truncate">Refer &amp; Earn</span>
                    )}
                  </motion.button>
                )}
              </motion.nav>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Sidebar Footer Controls */}
      <div className="p-2 border-t border-slate-200 bg-slate-50/60">
        {/* Collapse / Expand Toggle Button */}
        <button
          type="button"
          id="sidebar-collapse-toggle-btn"
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="w-full min-h-[44px] flex items-center justify-center gap-1.5 py-1.5 px-2 text-slate-500 hover:text-slate-800 text-xs font-medium transition-colors duration-150 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {isCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <>
              <ChevronLeft className="w-4 h-4" />
              <span>Collapse Menu</span>
            </>
          )}
        </button>
      </div>
    </aside>
    {!isCollapsed && (
      <SectionResizer
        value={sidebarWidth}
        min={184}
        max={360}
        defaultValue={232}
        onChange={setSidebarWidth}
        onReset={resetSidebarWidth}
        onDraggingChange={setIsResizingWidth}
        label="Resize main navigation sidebar"
        className="hidden lg:block"
      />
    )}
    </>
  );
};
