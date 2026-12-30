import React from 'react';
import { motion } from 'framer-motion';
import {
  ShoppingCart,
  Package,
  BarChart3,
  RefreshCw,
  Menu,
  Lock,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import {
  GlidingIndicator,
  ELASTIC_SUBTAB_SPRING,
  SpringBounceBadge,
} from './common/MotionPrimitives';
import { prefetchTabChunk } from '../utils/chunkPrefetch';

interface MobileBottomNavProps {
  currentTab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin';
  setCurrentTab: (tab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin') => void;
  openBarcodeScanner: () => void;
  onRequestSignOut: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  setCurrentTab,
}) => {
  const {
    pendingOfflineCount,
    isOnline,
    syncStatus,
    isMobileMenuOpen,
    setIsMobileMenuOpen,
    toggleMobileMenu,
    isSuperAdmin,
    entitlements,
    t,
  } = usePos();
  const { cart } = useCheckout();

  const totalCartItems = cart.reduce((acc, item) => acc + item.quantity, 0);

  const handleNavClick = (
    tab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'activity-history' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin'
  ) => {
    setCurrentTab(tab);
    setIsMobileMenuOpen(false);
  };

  const registerLabel = t('nav_sell', 'Sell');
  const inventoryLabel = t('nav_inventory', 'Stock');
  const analyticsLabel = t('nav_analytics', 'Stats');
  const syncLabel = !isOnline ? t('action_offline', 'Offline') : t('action_sync', 'Sync');
  const menuLabel = t('nav_settings', 'Menu');

  return (
    <nav
      id="mobile-bottom-navigation"
      aria-label="Mobile Bottom Navigation"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 lg:hidden flex items-center justify-around px-1.5 py-1 safe-bottom"
    >
      {/* Register Tab */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.93 }}
        transition={ELASTIC_SUBTAB_SPRING}
        onPointerEnter={() => prefetchTabChunk('register')}
        onPointerDown={() => prefetchTabChunk('register')}
        onFocus={() => prefetchTabChunk('register')}
        onClick={() => handleNavClick('register')}
        aria-label={registerLabel}
        aria-current={currentTab === 'register' ? 'page' : undefined}
        title={registerLabel}
        className={`flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer relative ${
          currentTab === 'register'
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
        }`}
      >
        {currentTab === 'register' && (
          <GlidingIndicator
            layoutId="mobile-bottom-nav-indicator"
            className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400"
          />
        )}
        <div className="relative">
          <ShoppingCart className={`w-5 h-5 ${currentTab === 'register' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} aria-hidden="true" />
          {totalCartItems > 0 && (
            <SpringBounceBadge
              bounceKey={totalCartItems}
              peakScale={1.36}
              hopY={-3}
              className="absolute -top-1.5 -right-2.5 bg-blue-600 text-white text-[10px] font-mono font-bold tabular-nums rounded-full h-4 min-w-[16px] px-1 flex items-center justify-center shadow-xs"
            >
              {totalCartItems}
            </SpringBounceBadge>
          )}
        </div>
        <span className="text-[10px] font-semibold leading-tight tracking-tight truncate max-w-full">
          {registerLabel}
        </span>
      </motion.button>

      {/* Inventory Tab */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.93 }}
        transition={ELASTIC_SUBTAB_SPRING}
        onPointerEnter={() => prefetchTabChunk('inventory')}
        onPointerDown={() => prefetchTabChunk('inventory')}
        onFocus={() => prefetchTabChunk('inventory')}
        onClick={() => handleNavClick('inventory')}
        aria-label={inventoryLabel}
        aria-current={currentTab === 'inventory' ? 'page' : undefined}
        title={inventoryLabel}
        className={`relative flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer ${
          currentTab === 'inventory'
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
        }`}
      >
        {currentTab === 'inventory' && (
          <GlidingIndicator
            layoutId="mobile-bottom-nav-indicator"
            className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400"
          />
        )}
        <Package className={`w-5 h-5 ${currentTab === 'inventory' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} aria-hidden="true" />
        <span className="text-[10px] font-semibold leading-tight tracking-tight truncate max-w-full">
          {inventoryLabel}
        </span>
      </motion.button>

      {/* Analytics Tab */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.93 }}
        transition={ELASTIC_SUBTAB_SPRING}
        onPointerEnter={() => prefetchTabChunk('analytics')}
        onPointerDown={() => prefetchTabChunk('analytics')}
        onFocus={() => prefetchTabChunk('analytics')}
        onClick={() => handleNavClick('analytics')}
        aria-label={analyticsLabel}
        aria-current={currentTab === 'analytics' ? 'page' : undefined}
        title={analyticsLabel}
        className={`flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer relative ${
          currentTab === 'analytics'
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
        }`}
      >
        {currentTab === 'analytics' && (
          <GlidingIndicator
            layoutId="mobile-bottom-nav-indicator"
            className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400"
          />
        )}
        <div className="relative">
          <BarChart3 className={`w-5 h-5 ${currentTab === 'analytics' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} aria-hidden="true" />
          {!isSuperAdmin && !entitlements.capabilities.analytics && (
            <Lock className="w-2.5 h-2.5 text-slate-400 dark:text-slate-500 absolute -top-1 -right-2" aria-label="Requires plan upgrade" />
          )}
        </div>
        <span className="text-[10px] font-semibold leading-tight tracking-tight truncate max-w-full">
          {analyticsLabel}
        </span>
      </motion.button>

      {/* Cloud Sync Tab */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.93 }}
        transition={ELASTIC_SUBTAB_SPRING}
        onPointerEnter={() => prefetchTabChunk('cloud-sync')}
        onPointerDown={() => prefetchTabChunk('cloud-sync')}
        onFocus={() => prefetchTabChunk('cloud-sync')}
        onClick={() => handleNavClick('cloud-sync')}
        aria-label={syncLabel}
        aria-current={currentTab === 'cloud-sync' ? 'page' : undefined}
        title={syncLabel}
        className={`flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer relative ${
          currentTab === 'cloud-sync'
            ? 'text-blue-600 dark:text-blue-400'
            : !isOnline
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
        }`}
      >
        {currentTab === 'cloud-sync' && (
          <GlidingIndicator
            layoutId="mobile-bottom-nav-indicator"
            className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400"
          />
        )}
        <div className="relative">
          <motion.div
            animate={syncStatus === 'syncing' ? { opacity: [0.4, 1, 0.4] } : { opacity: 1 }}
            transition={syncStatus === 'syncing' ? { repeat: Infinity, duration: 1.8, ease: 'easeInOut' } : undefined}
          >
            <RefreshCw
              className={`w-5 h-5 ${syncStatus === 'syncing' ? 'animate-spin text-blue-600 dark:text-blue-400' : ''} ${
                currentTab === 'cloud-sync' ? 'stroke-[2.25]' : 'stroke-[1.75]'
              }`}
              aria-hidden="true"
            />
          </motion.div>
          {pendingOfflineCount > 0 && (
            <span className="absolute -top-1.5 -right-2.5 bg-amber-600 text-white text-[10px] font-mono font-bold tabular-nums rounded-md h-4 min-w-[16px] px-1 flex items-center justify-center">
              {pendingOfflineCount}
            </span>
          )}
        </div>
        <span className="text-[10px] font-semibold leading-tight tracking-tight truncate max-w-full">
          {syncLabel}
        </span>
      </motion.button>

      {/* More Menu Drawer Trigger */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.93 }}
        transition={ELASTIC_SUBTAB_SPRING}
        onClick={toggleMobileMenu}
        aria-label={menuLabel}
        aria-expanded={isMobileMenuOpen}
        title={menuLabel}
        className={`relative flex-1 min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer ${
          isMobileMenuOpen
            ? 'text-blue-600 dark:text-blue-400'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
        }`}
      >
        {isMobileMenuOpen && (
          <GlidingIndicator
            layoutId="mobile-bottom-nav-indicator"
            className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-blue-600 dark:bg-blue-400"
          />
        )}
        <Menu className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
        <span className="text-[10px] font-semibold leading-tight tracking-tight truncate max-w-full">
          {menuLabel}
        </span>
      </motion.button>
    </nav>
  );
};
