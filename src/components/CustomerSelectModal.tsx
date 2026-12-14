import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Search,
  User,
  UserPlus,
  Phone,
  Star,
  Check,
} from 'lucide-react';
import { Customer } from '../types';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { CustomerFormModal } from './CustomerFormModal';
import { maskPhoneNumber, isCustomerAnonymized } from '../utils/privacyAndKraSecurity';
import { ModalOverlay, FlipList, FlipItem } from './common/MotionPrimitives';

interface CustomerSelectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer | null) => void;
}

export const CustomerSelectModal: React.FC<CustomerSelectModalProps> = ({
  isOpen,
  onClose,
  onSelectCustomer,
}) => {
  const { customers, refreshTenantCustomers, currentLocation, showToast } = usePos();
  const { selectedCustomer } = useCheckout();

  const [searchQuery, setSearchQuery] = useState('');
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);

  useEffect(() => {
    if (isOpen) {
      refreshTenantCustomers(false).catch(() => {});
    }
  }, [isOpen, refreshTenantCustomers]);

  const filteredCustomers = useMemo(() => {
    const activeCustomers = customers.filter((c) => !isCustomerAnonymized(c));
    if (!searchQuery.trim()) {
      return activeCustomers;
    }
    const q = searchQuery.toLowerCase().trim();
    return activeCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.tags && c.tags.some((t) => t.toLowerCase().includes(q)))
    );
  }, [customers, searchQuery]);

  return (
    <>
      <ModalOverlay
        isOpen={isOpen}
        onBackdropClick={onClose}
        id="customer-select-modal"
      >
        <div
          className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
        {/* Header */}
        <div className="bg-slate-900 dark:bg-slate-950 text-white px-5 py-4 flex items-center justify-between shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-400">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold tracking-tight">
                Assign Customer to Sale
              </h2>
              <p className="text-[11px] text-slate-400">
                Track client purchase history, reward loyalty & enable store credit
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Actions Bar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 space-y-3 shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name, phone (+254...), email..."
              className="w-full pl-9 pr-3 py-2 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            {selectedCustomer ? (
              <button
                type="button"
                onClick={() => {
                  onSelectCustomer(null);
                  showToast('Removed customer assignment (Walk-in)', 'info');
                  onClose();
                }}
                className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-bold px-2 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
              >
                Clear Customer (Walk-in Sale)
              </button>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                Currently ringing up as Walk-in Customer
              </span>
            )}

            <button
              type="button"
              onClick={() => setIsAddCustomerOpen(true)}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1 cursor-pointer ml-auto"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>+ New Customer</span>
            </button>
          </div>
        </div>

        {/* Customer List */}
        <div className="flex-1 overflow-y-auto p-3 divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredCustomers.length === 0 ? (
            <div className="text-center py-10 text-slate-400 dark:text-slate-500 space-y-2">
              <User className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
              <div className="text-xs font-bold text-slate-600 dark:text-slate-300">No Customers Found</div>
              <p className="text-[11px] max-w-xs mx-auto">
                No customer profiles matched "{searchQuery}". You can quickly register a new client profile below.
              </p>
              <button
                type="button"
                onClick={() => setIsAddCustomerOpen(true)}
                className="mt-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Register New Customer
              </button>
            </div>
          ) : (
            <FlipList className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredCustomers.map((c) => {
                const isAssigned = selectedCustomer?.id === c.id;
                const balance = c.storeCreditBalance || 0;
                const hasDebt = balance < 0;

                return (
                  <FlipItem key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCustomer(c);
                        showToast(`Assigned ${c.name} to checkout`, 'success');
                        onClose();
                      }}
                      className={`w-full text-left p-3 rounded-xl transition flex items-center justify-between gap-3 cursor-pointer group ${
                        isAssigned
                          ? 'bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-transparent'
                      }`}
                    >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl font-black text-xs flex items-center justify-center shrink-0 ${
                        isAssigned
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 group-hover:bg-slate-200 dark:group-hover:bg-slate-700'
                      }`}
                    >
                      {c.name
                        .split(' ')
                        .map((n) => n[0])
                        .join('')
                        .toUpperCase()
                        .slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {c.name}
                        </span>
                        {c.tags?.map((tag) => (
                          <span
                            key={tag}
                            className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          {maskPhoneNumber(c.phone)}
                        </span>
                        {c.loyaltyPoints !== undefined && (
                          <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400 font-bold">
                            <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                            {c.loyaltyPoints} pts
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full font-mono block ${
                          hasDebt
                            ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                            : balance > 0
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {hasDebt
                          ? `Tab: -${currentLocation.currency} ${Math.abs(balance).toFixed(0)}`
                          : balance > 0
                          ? `+${currentLocation.currency} ${balance.toFixed(0)} Credit`
                          : 'Clear'}
                      </span>
                      <span className="text-[9px] text-slate-400 dark:text-slate-500 mt-0.5 block">
                        Limit: {currentLocation.currency} {c.creditLimit || 0}
                      </span>
                    </div>

                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center border transition ${
                        isAssigned
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-700 text-transparent group-hover:border-slate-400 dark:group-hover:border-slate-500'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </div>
                    </div>
                  </button>
                  </FlipItem>
                );
              })}
            </FlipList>
          )}
        </div>
      </div>
      </ModalOverlay>

      {/* Quick Add Customer Modal */}
      <CustomerFormModal
        isOpen={isAddCustomerOpen}
        onClose={() => setIsAddCustomerOpen(false)}
        onSuccess={(newCust) => {
          setIsAddCustomerOpen(false);
          onSelectCustomer(newCust);
          showToast(`Created & assigned customer: ${newCust.name}`, 'success');
          onClose();
        }}
      />
    </>
  );
};
