import React, { useState, useRef } from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';
import { usePos } from '../context/PosContext';
import { ModalOverlay } from './common/MotionPrimitives';

export const DestructiveConfirmModal: React.FC = () => {
  const { pendingDestructiveAction, confirmDestructiveAction, cancelDestructiveAction, isSuperAdmin } = usePos();
  const [confirmInput, setConfirmInput] = useState('');
  const lastActionRef = useRef(pendingDestructiveAction);
  if (pendingDestructiveAction) {
    lastActionRef.current = pendingDestructiveAction;
  }
  const activeAction = pendingDestructiveAction ?? lastActionRef.current;

  const requiresTyping = isSuperAdmin;
  const isEnabled = !requiresTyping || confirmInput.trim().toUpperCase() === 'CONFIRM';

  const handleExecute = () => {
    if (!isEnabled) return;
    confirmDestructiveAction();
    setConfirmInput('');
  };

  const handleClose = () => {
    cancelDestructiveAction();
    setConfirmInput('');
  };

  return (
    <ModalOverlay
      isOpen={Boolean(pendingDestructiveAction)}
      onBackdropClick={handleClose}
      role="alertdialog"
      containerClassName="fixed inset-0 z-[120] flex items-center justify-center p-4"
      backdropClassName="bg-slate-950/70 dark:bg-slate-950/85 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-lg"
    >
      {activeAction && (
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border-2 border-red-500 dark:border-red-600">
        {/* Red Header Bar */}
        <div className="bg-red-600 dark:bg-red-700 px-6 py-4 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-red-700 dark:bg-red-800 rounded-lg">
              <AlertTriangle className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="font-black text-base leading-none">
                {isSuperAdmin ? 'Destructive Action Confirmation' : 'Confirm Account Removal'}
              </h3>
              <p className="text-[11px] text-red-100 mt-0.5">
                {isSuperAdmin ? 'Platform Support Safeguard Protocol' : 'Tenant Account Management Safeguard'}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="text-red-200 hover:text-white transition p-1 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-4 text-slate-800 dark:text-slate-100">
          <div>
            <span className="text-xs font-bold text-red-600 dark:text-red-400 uppercase tracking-wider block mb-1">
              {activeAction.title}
            </span>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
              {activeAction.description}
            </p>
          </div>

          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Permanent Impact: </span>
              <span>{activeAction.warningNote}</span>
            </div>
          </div>

          {/* Record Metadata Box */}
          <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs font-mono space-y-1 text-slate-600 dark:text-slate-300">
            <div className="flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">Target Record Type:</span>
              <span className="font-bold text-slate-800 dark:text-slate-100">{activeAction.recordType}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">Record ID:</span>
              <span className="text-slate-700 dark:text-slate-200">{activeAction.recordId}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-sans text-slate-500 dark:text-slate-400">Target Business Tenant:</span>
              <span className="text-blue-600 dark:text-blue-400 font-bold">{activeAction.businessId}</span>
            </div>
          </div>

          {/* Super-admin explicit typing requirement */}
          {requiresTyping && (
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Type <span className="text-red-600 dark:text-red-400 font-black">CONFIRM</span> to authenticate this destructive deletion:
              </label>
              <input
                type="text"
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="Type CONFIRM"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 border-2 border-slate-300 dark:border-slate-700 rounded-xl focus:border-red-500 focus:outline-none font-bold uppercase tracking-wider"
                autoFocus
              />
            </div>
          )}
        </div>

        {/* Modal Actions */}
        <div className="bg-slate-50 dark:bg-slate-950/70 px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!isEnabled}
            onClick={handleExecute}
            className="bg-red-600 hover:bg-red-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-500 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition shadow-sm cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{isSuperAdmin ? 'Confirm & Execute Deletion' : 'Remove Account'}</span>
          </button>
        </div>
      </div>
      )}
    </ModalOverlay>
  );
};
