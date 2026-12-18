import React from 'react';
import { LogOut, AlertTriangle, X, ShieldAlert, ShoppingBag } from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { isSuperAdminEmail } from '../data/initialData';
import { ModalOverlay } from './common/MotionPrimitives';
import { UserAvatar } from './common/UserAvatar';

interface SignOutConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SignOutConfirmModal: React.FC<SignOutConfirmModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    currentUser,
    currentBusiness,
    currentLocation,
    logout,
    activeShift,
    isDemoSession,
    isAuthTransitioning,
  } = usePos();
  const { cart, cartTotal } = useCheckout();

  const isShiftOpen = !!activeShift && activeShift.status === 'open';

  const handleConfirmSignOut = () => {
    if (isAuthTransitioning) return;
    const success = logout();
    if (success) {
      onClose();
    }
  };

  return (
    <ModalOverlay
      isOpen={Boolean(isOpen && currentUser)}
      onBackdropClick={onClose}
      containerClassName="fixed inset-0 z-[110] flex items-center justify-center p-4"
      backdropClassName="bg-slate-950/65 dark:bg-slate-950/80 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-md"
    >
      {currentUser && (
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
        {/* Header */}
        <div className="bg-slate-900 dark:bg-slate-950 px-6 py-4 text-white flex items-center justify-between transition-colors border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl border bg-red-500/20 text-red-400 border-red-500/30">
              <LogOut className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">
                Sign out of your till?
              </h3>
              <p className="text-[11px] text-slate-300 dark:text-slate-400">
                Check your open shift and unfinished basket before leaving
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {/* Active User Card */}
          <div className="bg-slate-50 dark:bg-slate-950/70 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 flex items-center gap-3">
            <UserAvatar
              name={currentUser.name}
              displayName={currentUser.displayName}
              initials={currentUser.initials}
              avatarUrl={currentUser.avatarUrl}
              avatarColor={
                currentUser.avatarColor ||
                (currentUser.role === 'super_admin' && !isDemoSession
                  ? 'bg-slate-800'
                  : 'bg-blue-600')
              }
              size="lg"
              roundedClassName="rounded-lg"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs text-slate-800 dark:text-slate-100 truncate">
                  {currentUser.displayName || currentUser.name}
                </span>
                <span className="text-[11px] capitalize font-medium text-slate-500 dark:text-slate-400">
                  ·{' '}
                  {currentUser.role === 'super_admin'
                    ? isDemoSession
                      ? 'Store Manager'
                      : 'Platform Support'
                    : currentUser.role.replace('_', ' ')}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isSuperAdminEmail(currentUser.email) ? 'support@sokopos.co.ke' : currentUser.email}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {currentBusiness.name} · {currentLocation.name}
              </div>
            </div>
          </div>

          {/* Active Shift Notice */}
          {isShiftOpen && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl p-3.5 space-y-2">
              <div className="flex items-start gap-2.5">
                <div className="p-1.5 bg-amber-100 dark:bg-amber-900/60 rounded-lg text-amber-700 dark:text-amber-300 shrink-0 mt-0.5">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div className="text-xs text-amber-900 dark:text-amber-200 flex-1">
                  <div className="font-bold text-xs text-amber-950 dark:text-amber-100 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono tabular-nums">Shift #{activeShift.shiftNumber} is still open</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300/90 mt-1">
                    Signing out will close this shift automatically and save all cash, M-Pesa, and sales totals under <span className="font-bold">{activeShift.cashierName}</span>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {cart.length > 0 ? (
            /* Cart Warning if active items exist */
            <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/70 rounded-xl p-3.5 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 dark:text-amber-200">
                <div className="font-bold mb-1 flex items-center gap-1.5 tabular-nums">
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>Unfinished customer basket ({cart.length} item{cart.length > 1 ? 's' : ''})</span>
                </div>
                <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300/90">
                  You still have <span className="font-bold tabular-nums">{cart.length} item{cart.length > 1 ? 's' : ''}</span> totaling{' '}
                  <span className="font-bold font-mono tabular-nums">{currentLocation.currency} {cartTotal.toLocaleString()}</span> in
                  the basket. Signing out now will clear this unfinished sale.
                </p>
              </div>
            </div>
          ) : !isShiftOpen ? (
            <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Your shift is closed and no customer items are waiting in the basket. You can sign out safely now.
            </div>
          ) : null}

          {/* Action Buttons */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer whitespace-nowrap"
            >
              Stay on till
            </button>

            <button
              type="button"
              id="confirm-signout-btn"
              disabled={isAuthTransitioning}
              onClick={handleConfirmSignOut}
              className="min-h-[44px] bg-red-600 hover:bg-red-700 active:bg-red-800 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold px-5 py-2 rounded-xl transition shadow-xs flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{isAuthTransitioning ? 'Signing out...' : 'Sign out now'}</span>
            </button>
          </div>
        </div>
      </div>
      )}
    </ModalOverlay>
  );
};
