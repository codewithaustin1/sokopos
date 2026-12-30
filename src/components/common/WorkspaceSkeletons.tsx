import React from 'react';
import { motion } from 'framer-motion';
import { SPRING_EASE } from './MotionPrimitives';

export type WorkspaceSkeletonTab =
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

const RegisterGridSkeleton: React.FC = () => (
  <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950">
    {/* Product catalog column */}
    <div className="flex-1 flex flex-col min-w-0 p-3 sm:p-4 gap-3 overflow-hidden">
      <div className="flex items-center gap-2 shrink-0">
        <div className="h-11 flex-1 rounded-xl border border-slate-200 dark:border-slate-800 skeleton-shimmer" />
        <div className="h-11 w-24 rounded-xl border border-slate-200 dark:border-slate-800 skeleton-shimmer hidden sm:block" />
        <div className="h-11 w-11 rounded-xl border border-slate-200 dark:border-slate-800 skeleton-shimmer" />
      </div>
      <div className="flex items-center gap-2 shrink-0 overflow-hidden">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 skeleton-shimmer shrink-0"
            style={{ width: idx === 0 ? 72 : 84 + (idx % 3) * 16 }}
          />
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2.5 sm:gap-3 flex-1 overflow-hidden content-start">
        {Array.from({ length: 12 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 flex flex-col gap-2"
          >
            <div className="aspect-[4/3] w-full rounded-lg skeleton-shimmer" />
            <div className="h-3.5 w-4/5 rounded skeleton-shimmer" />
            <div className="flex items-center justify-between pt-0.5">
              <div className="h-3.5 w-16 rounded skeleton-shimmer" />
              <div className="h-3 w-10 rounded skeleton-shimmer" />
            </div>
          </div>
        ))}
      </div>
    </div>

    {/* Cart rail placeholder on desktop */}
    <div className="hidden lg:flex w-[340px] xl:w-[376px] shrink-0 flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 gap-3">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="h-5 w-28 rounded skeleton-shimmer" />
        <div className="h-7 w-20 rounded-lg skeleton-shimmer" />
      </div>
      <div className="flex-1 space-y-2.5 overflow-hidden">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="h-16 rounded-xl border border-slate-100 dark:border-slate-800 skeleton-shimmer"
          />
        ))}
      </div>
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
        <div className="flex justify-between">
          <div className="h-3.5 w-16 rounded skeleton-shimmer" />
          <div className="h-3.5 w-24 rounded skeleton-shimmer" />
        </div>
        <div className="flex justify-between">
          <div className="h-5 w-14 rounded skeleton-shimmer" />
          <div className="h-5 w-28 rounded skeleton-shimmer" />
        </div>
        <div className="h-12 w-full rounded-xl skeleton-shimmer" />
      </div>
    </div>
  </div>
);

const DataTableSkeleton: React.FC<{ kpiCount?: number }> = ({ kpiCount = 4 }) => (
  <div className="flex-1 flex flex-col min-w-0 min-h-0 p-3 sm:p-5 gap-4 overflow-hidden bg-slate-50 dark:bg-slate-950">
    {/* Header + primary action row */}
    <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div className="space-y-1.5">
        <div className="h-6 w-48 rounded-lg skeleton-shimmer" />
        <div className="h-3.5 w-64 rounded skeleton-shimmer" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-10 w-24 rounded-xl skeleton-shimmer" />
        <div className="h-10 w-32 rounded-xl skeleton-shimmer" />
      </div>
    </div>

    {/* Sub-tab bar + KPI strip */}
    <div className="flex items-center gap-2 shrink-0">
      <div className="h-9 w-28 rounded-lg skeleton-shimmer" />
      <div className="h-9 w-28 rounded-lg skeleton-shimmer" />
      <div className="h-9 w-32 rounded-lg skeleton-shimmer" />
    </div>

    <div
      className={`grid grid-cols-2 ${
        kpiCount >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
      } gap-3 shrink-0`}
    >
      {Array.from({ length: kpiCount }).map((_, idx) => (
        <div
          key={idx}
          className="h-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col justify-between"
        >
          <div className="h-3 w-24 rounded skeleton-shimmer" />
          <div className="h-5 w-20 rounded skeleton-shimmer" />
        </div>
      ))}
    </div>

    {/* Filter bar + Table rows */}
    <div className="flex-1 min-h-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
      <div className="p-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 shrink-0">
        <div className="h-9 flex-1 max-w-sm rounded-lg skeleton-shimmer" />
        <div className="h-9 w-28 rounded-lg skeleton-shimmer hidden sm:block" />
        <div className="h-9 w-24 rounded-lg skeleton-shimmer ml-auto" />
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="px-4 h-12 flex items-center gap-4">
            <div className="h-3.5 w-2/5 rounded skeleton-shimmer" />
            <div className="h-3.5 w-20 rounded skeleton-shimmer hidden sm:block" />
            <div className="h-3.5 w-16 rounded skeleton-shimmer hidden md:block" />
            <div className="h-3.5 w-20 rounded skeleton-shimmer ml-auto" />
          </div>
        ))}
      </div>
    </div>
  </div>
);

const AnalyticsDashboardSkeleton: React.FC = () => (
  <div className="flex-1 flex flex-col min-w-0 min-h-0 p-3 sm:p-5 gap-4 overflow-hidden bg-slate-50 dark:bg-slate-950">
    <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
      <div className="space-y-1.5">
        <div className="h-6 w-52 rounded-lg skeleton-shimmer" />
        <div className="h-3.5 w-72 rounded skeleton-shimmer" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-9 w-36 rounded-lg skeleton-shimmer" />
        <div className="h-9 w-28 rounded-lg skeleton-shimmer" />
      </div>
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={idx}
          className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between"
        >
          <div className="h-3 w-24 rounded skeleton-shimmer" />
          <div className="h-6 w-28 rounded skeleton-shimmer" />
          <div className="h-2.5 w-16 rounded skeleton-shimmer" />
        </div>
      ))}
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 flex-1 min-h-0 overflow-hidden">
      <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 min-h-[240px]">
        <div className="flex items-center justify-between">
          <div className="h-4 w-36 rounded skeleton-shimmer" />
          <div className="h-7 w-40 rounded-lg skeleton-shimmer" />
        </div>
        <div className="flex-1 rounded-lg skeleton-shimmer" />
      </div>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3 min-h-[240px]">
        <div className="h-4 w-32 rounded skeleton-shimmer" />
        <div className="flex-1 rounded-lg skeleton-shimmer" />
      </div>
    </div>
  </div>
);

const SettingsPanelSkeleton: React.FC = () => (
  <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 p-3 sm:p-5">
    <div className="flex-1 flex rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-h-0">
      {/* Inner settings rail */}
      <div className="hidden md:flex w-60 shrink-0 flex-col border-r border-slate-100 dark:border-slate-800 p-3 gap-1.5">
        <div className="h-5 w-32 rounded skeleton-shimmer mb-2" />
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="h-9 w-full rounded-lg skeleton-shimmer" />
        ))}
      </div>
      {/* Main settings form canvas */}
      <div className="flex-1 p-5 sm:p-6 space-y-5 overflow-hidden">
        <div className="space-y-1.5 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="h-6 w-48 rounded-lg skeleton-shimmer" />
          <div className="h-3.5 w-80 max-w-full rounded skeleton-shimmer" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="h-3 w-28 rounded skeleton-shimmer" />
              <div className="h-10 w-full rounded-lg skeleton-shimmer" />
            </div>
          ))}
        </div>
        <div className="pt-2 flex justify-end">
          <div className="h-10 w-36 rounded-xl skeleton-shimmer" />
        </div>
      </div>
    </div>
  </div>
);

interface WorkspaceSkeletonDispatcherProps {
  tab: WorkspaceSkeletonTab;
}

/**
 * Renders a shape-matched shimmer skeleton for the active lazy-loaded POS workspace tab
 * so cold chunk switches stay visually anchored with zero spinner flash or layout jump.
 */
export const WorkspaceSkeletonDispatcher: React.FC<WorkspaceSkeletonDispatcherProps> = ({
  tab,
}) => {
  const content = (() => {
    switch (tab) {
      case 'register':
        return <RegisterGridSkeleton />;
      case 'analytics':
      case 'reports':
        return <AnalyticsDashboardSkeleton />;
      case 'settings':
      case 'super-admin':
        return <SettingsPanelSkeleton />;
      case 'cloud-sync':
      case 'shifts':
      case 'staff':
        return <DataTableSkeleton kpiCount={3} />;
      default:
        return <DataTableSkeleton kpiCount={4} />;
    }
  })();

  return (
    <motion.div
      role="status"
      aria-busy="true"
      aria-label={`Loading ${tab} view`}
      initial={{ opacity: 0.45 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.14, ease: SPRING_EASE }}
      className="flex-1 flex min-w-0 min-h-0 overflow-hidden"
    >
      {content}
    </motion.div>
  );
};
