import React, { useMemo, useState } from 'react';
import { CheckCircle2, Circle, ArrowRight, X, Package, Smartphone, Clock, ShoppingCart } from 'lucide-react';
import { usePos } from '../../context/PosContext';

interface SetupChecklistCardProps {
  onNavigateTab?: (tab: 'register' | 'inventory' | 'shifts' | 'settings') => void;
  className?: string;
}

export const SetupChecklistCard: React.FC<SetupChecklistCardProps> = ({
  onNavigateTab,
  className = '',
}) => {
  const {
    products,
    currentBusiness,
    currentLocation,
    activeShift,
    shiftHistory,
    transactions,
    isSellingMode,
    isDemoSession,
    can,
    openBusinessSettings,
    openShiftManagement,
  } = usePos();

  const storageKey = `sokopos_setup_checklist_dismissed_${currentBusiness?.id || 'default'}`;
  const [isDismissed, setIsDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === 'true';
    } catch {
      return false;
    }
  });

  const canSeeChecklist =
    !isSellingMode && !isDemoSession && (can('manageInventory') || can('manageStoreSettings'));

  const steps = useMemo(() => {
    const hasProducts = (products || []).length > 0;
    const hasPaymentOrTill = Boolean(
      currentLocation?.mpesaTill?.trim() ||
        currentLocation?.mpesaPaybill?.trim() ||
        currentLocation?.darajaConfig?.status === 'verified' ||
        currentBusiness?.darajaConfig?.status === 'verified' ||
        currentLocation?.intasendConfig?.status === 'verified' ||
        currentBusiness?.intasendConfig?.status === 'verified'
    );
    const hasShift = Boolean(activeShift || (shiftHistory && shiftHistory.length > 0));
    const hasSale = (transactions || []).length > 0;

    return [
      {
        id: 'products',
        title: 'Add catalog items',
        detail: 'Create products or import CSV',
        done: hasProducts,
        icon: Package,
        onAction: () => onNavigateTab?.('inventory'),
      },
      {
        id: 'payments',
        title: 'Configure M-Pesa & till',
        detail: 'Set Till, Paybill, or settlement',
        done: hasPaymentOrTill,
        icon: Smartphone,
        onAction: () => openBusinessSettings('settlement'),
      },
      {
        id: 'shift',
        title: 'Open first shift',
        detail: 'Record opening till float',
        done: hasShift,
        icon: Clock,
        onAction: () => openShiftManagement(),
      },
      {
        id: 'sale',
        title: 'Complete first sale',
        detail: 'Ring up a test or live receipt',
        done: hasSale,
        icon: ShoppingCart,
        onAction: () => onNavigateTab?.('register'),
      },
    ];
  }, [
    products,
    currentLocation?.mpesaTill,
    currentLocation?.mpesaPaybill,
    currentLocation?.darajaConfig?.status,
    currentBusiness?.darajaConfig?.status,
    currentLocation?.intasendConfig?.status,
    currentBusiness?.intasendConfig?.status,
    activeShift,
    shiftHistory,
    transactions,
    onNavigateTab,
    openBusinessSettings,
    openShiftManagement,
  ]);

  const completedCount = steps.filter((s) => s.done).length;
  const allComplete = completedCount === steps.length;

  if (!canSeeChecklist || isDismissed || allComplete) {
    return null;
  }

  const handleDismiss = () => {
    setIsDismissed(true);
    try {
      localStorage.setItem(storageKey, 'true');
    } catch {
      // Ignore storage failures
    }
  };

  return (
    <section
      aria-label="Store setup checklist"
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 text-slate-900 dark:text-slate-100 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
              Store Setup Checklist
            </h3>
            <span className="text-[11px] font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {completedCount}/{steps.length} complete
            </span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
            Finish these quick steps to accept live sales smoothly across every counter.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss setup checklist"
          title="Dismiss checklist"
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <button
              key={step.id}
              type="button"
              onClick={step.onAction}
              disabled={step.done}
              className={`min-h-[44px] px-3 py-2.5 rounded-lg border text-left flex items-center justify-between gap-2 transition ${
                step.done
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-300 cursor-default'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 hover:border-blue-500 dark:hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-slate-800 cursor-pointer'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {step.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className={`text-xs font-bold truncate ${step.done ? 'line-through opacity-80' : ''}`}>
                    {step.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {step.detail}
                  </div>
                </div>
              </div>
              {!step.done && (
                <span className="text-blue-600 dark:text-blue-400 shrink-0 flex items-center gap-0.5">
                  <Icon className="w-3.5 h-3.5 hidden sm:inline" />
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};
