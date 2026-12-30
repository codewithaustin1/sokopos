/**
 * Background Idle & Intent-Based Chunk Prefetcher for SokoPoS
 *
 * Pre-warms essential POS counter chunks cleanly during browser idle time
 * and on navigation hover/focus/press without blocking initial landing TTI
 * or wasting data-saver bandwidth.
 */

export type PrefetchableTab =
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
  | 'super-admin';

const TAB_CHUNK_LOADERS: Record<PrefetchableTab, () => Promise<unknown>> = {
  register: () => import('../components/RegisterView'),
  inventory: () => import('../components/InventoryView'),
  suppliers: () => import('../components/SupplierManagementView'),
  analytics: () => import('../components/AnalyticsView'),
  reports: () => import('../components/ReportsView'),
  'activity-history': () => import('../components/ActivityHistoryView'),
  'cloud-sync': () => import('../components/CloudSyncView'),
  staff: () => import('../components/StaffManagementView'),
  shifts: () => import('../components/ShiftManagementView'),
  customers: () => import('../components/CustomerManagementView'),
  settings: () => import('../components/BusinessProfileSettingsModal'),
  'super-admin': () => import('../components/SuperAdminDashboardModal'),
};

const prefetchedTabs = new Set<PrefetchableTab>();
let posPrefetchStarted = false;

function isConstrainedConnection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const navConnection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  return Boolean(navConnection?.saveData || navConnection?.effectiveType === '2g');
}

/**
 * Triggers a single silent dynamic import for a workspace tab chunk on user intent
 * (pointer hover, pointer down, or keyboard focus) so clicks often render with zero skeleton.
 */
export const prefetchTabChunk = (tab: PrefetchableTab): void => {
  if (prefetchedTabs.has(tab)) return;
  const loader = TAB_CHUNK_LOADERS[tab];
  if (!loader) return;
  prefetchedTabs.add(tab);
  void loader().catch(() => {
    // Allow retry later if transient network failure occurred
    prefetchedTabs.delete(tab);
  });
};

export const prefetchEssentialPosChunks = (): void => {
  if (posPrefetchStarted) return;
  posPrefetchStarted = true;

  const chromeLoaders: Array<() => Promise<unknown>> = [
    () => import('../components/Header'),
    () => import('../components/SidebarNav'),
    () => import('../components/MobileBottomNav'),
    () => import('../components/PaymentModal'),
    () => import('../components/ReceiptModal'),
    () => import('../components/PinLockModal'),
  ];

  const tabOrder: PrefetchableTab[] = [
    'register',
    'shifts',
    'customers',
    'inventory',
    'suppliers',
    'analytics',
    'reports',
    'activity-history',
    'cloud-sync',
    'staff',
    'settings',
    'super-admin',
  ];

  // Stagger slightly so we don't spike main-thread contention all at once
  chromeLoaders.forEach((loadChunk, idx) => {
    setTimeout(() => {
      void loadChunk().catch(() => {});
    }, idx * 120);
  });

  const baseDelay = chromeLoaders.length * 120;
  tabOrder.forEach((tab, idx) => {
    setTimeout(() => {
      prefetchTabChunk(tab);
    }, baseDelay + idx * 130);
  });
};

export const schedulePosBackgroundPrefetch = (): (() => void) => {
  if (typeof window === 'undefined' || posPrefetchStarted || isConstrainedConnection()) {
    return () => {};
  }

  let idleHandle: number | null = null;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  const startPrefetch = () => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleHandle = win.requestIdleCallback(() => prefetchEssentialPosChunks(), { timeout: 6000 });
    } else {
      prefetchEssentialPosChunks();
    }
  };

  // Defer until after hero/first-paint settles (3.5s)
  timeoutHandle = setTimeout(startPrefetch, 3500);

  return () => {
    if (timeoutHandle !== null) clearTimeout(timeoutHandle);
    const win = window as Window & { cancelIdleCallback?: (id: number) => void };
    if (idleHandle !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleHandle);
    }
  };
};
