import React from 'react';
import {
  ShoppingCart,
  Package,
  BarChart3,
  RefreshCw,
  Menu,
  Lock,
} from 'lucide-react';
import { usePos } from '../context/PosContext';

interface MobileBottomNavProps {
  currentTab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin';
  setCurrentTab: (tab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin') => void;
  openBarcodeScanner: () => void;
  onRequestSignOut: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  setCurrentTab,
}) => {
  const {
    cart,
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

  const totalCartItems = cart.reduce((acc, item) => acc + item.quantity, 0);

  const handleNavClick = (
    tab: 'register' | 'inventory' | 'suppliers' | 'analytics' | 'reports' | 'cloud-sync' | 'staff' | 'shifts' | 'customers' | 'settings' | 'super-admin'
  ) => {
    setCurrentTab(tab);
    setIsMobileMenuOpen(false);
  };

  return (
    <nav
      id="mobile-bottom-navigation"
      aria-label="Mobile Bottom Navigation"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 lg:hidden flex items-center justify-around px-2 py-1 safe-bottom"
    >
      {/* Register Tab */}
      <button
        type="button"
        onClick={() => handleNavClick('register')}
        className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer relative ${
          currentTab === 'register'
            ? 'text-blue-600 dark:text-blue-400 font-bold'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
        }`}
      >
        <div className="relative">
          <ShoppingCart className={`w-5 h-5 ${currentTab === 'register' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
          {totalCartItems > 0 && (
            <span className="absolute -top-1.5 -right-2.5 bg-blue-600 text-white text-[10px] font-mono font-bold tabular-nums rounded-full h-4 min-w-[16px] px-1 flex items-center justify-center">
              {totalCartItems}
            </span>
          )}
        </div>
        <span className="text-[10px] tracking-tight mt-0.5">{t('nav_sell', 'Register')}</span>
      </button>

      {/* Inventory Tab */}
      <button
        type="button"
        onClick={() => handleNavClick('inventory')}
        className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer ${
          currentTab === 'inventory'
            ? 'text-blue-600 dark:text-blue-400 font-bold'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
        }`}
      >
        <Package className={`w-5 h-5 ${currentTab === 'inventory' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
        <span className="text-[10px] tracking-tight mt-0.5">{t('nav_inventory', 'Inventory')}</span>
      </button>

      {/* Analytics Tab */}
      <button
        type="button"
        onClick={() => handleNavClick('analytics')}
        className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer relative ${
          currentTab === 'analytics'
            ? 'text-blue-600 dark:text-blue-400 font-bold'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
        }`}
      >
        <div className="relative">
          <BarChart3 className={`w-5 h-5 ${currentTab === 'analytics' ? 'stroke-[2.25]' : 'stroke-[1.75]'}`} />
          {!isSuperAdmin && !entitlements.capabilities.analytics && (
            <Lock className="w-2.5 h-2.5 text-slate-400 dark:text-slate-500 absolute -top-1 -right-2" aria-label="Requires plan upgrade" />
          )}
        </div>
        <span className="text-[10px] tracking-tight mt-0.5">{t('nav_analytics', 'Analytics')}</span>
      </button>

      {/* Cloud Sync Tab */}
      <button
        type="button"
        onClick={() => handleNavClick('cloud-sync')}
        className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer relative whitespace-nowrap ${
          currentTab === 'cloud-sync'
            ? 'text-blue-600 dark:text-blue-400 font-bold'
            : !isOnline
            ? 'text-amber-700 dark:text-amber-400 font-semibold'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
        }`}
      >
        <div className="relative">
          <RefreshCw
            className={`w-5 h-5 ${syncStatus === 'syncing' ? 'animate-spin text-blue-600 dark:text-blue-400' : ''} ${
              currentTab === 'cloud-sync' ? 'stroke-[2.25]' : 'stroke-[1.75]'
            }`}
          />
          {pendingOfflineCount > 0 && (
            <span className="absolute -top-1.5 -right-2.5 bg-amber-600 text-white text-[10px] font-mono font-bold tabular-nums rounded-md h-4 min-w-[16px] px-1 flex items-center justify-center">
              {pendingOfflineCount}
            </span>
          )}
        </div>
        <span className="text-[10px] tracking-tight mt-0.5 tabular-nums">
          {!isOnline ? t('action_offline', 'Offline') : t('action_sync', 'Sync')}
        </span>
      </button>

      {/* More Menu Drawer Trigger */}
      <button
        type="button"
        onClick={toggleMobileMenu}
        className={`flex-1 min-h-[44px] flex flex-col items-center justify-center py-1 px-1 rounded-lg transition-colors duration-150 cursor-pointer whitespace-nowrap ${
          isMobileMenuOpen
            ? 'text-blue-600 dark:text-blue-400 font-bold'
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-medium'
        }`}
      >
        <Menu className="w-5 h-5 stroke-[1.75]" />
        <span className="text-[10px] tracking-tight mt-0.5">{t('nav_settings', 'Menu')}</span>
      </button>
    </nav>
  );
};
