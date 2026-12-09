import React, { useEffect, useState } from 'react';
import { BellRing, Clock, Mail, MessageSquare, Plus, Save, Trash2, X } from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { BusinessShiftSummarySettings } from '../../types';
import { ModalOverlay } from '../common/MotionPrimitives';

const COMMON_TIMEZONES = [
  'Africa/Nairobi',
  'Africa/Kampala',
  'Africa/Dar_es_Salaam',
  'Africa/Kigali',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'UTC',
];

interface ShiftSummarySettingsFormProps {
  onSaved?: () => void;
}

export const ShiftSummarySettingsForm: React.FC<ShiftSummarySettingsFormProps> = ({ onSaved }) => {
  const { currentBusiness, updateShiftSummarySettings, can, isSuperAdmin, showToast } = usePos();
  const canManage = can('manageStoreSettings') || isSuperAdmin;
  const savedCfg = currentBusiness?.shiftSummarySettings;

  const [autoEmailOnShiftClose, setAutoEmailOnShiftClose] = useState<boolean>(
    Boolean(savedCfg?.autoEmailOnShiftClose)
  );
  const [dailyAutoEmailEnabled, setDailyAutoEmailEnabled] = useState<boolean>(
    Boolean(savedCfg?.dailyAutoEmailEnabled)
  );
  const [dailyEmailHour, setDailyEmailHour] = useState<number>(
    Number.isFinite(savedCfg?.dailyEmailHour) ? Number(savedCfg?.dailyEmailHour) : 21
  );
  const [timezone, setTimezone] = useState<string>(savedCfg?.timezone || 'Africa/Nairobi');
  const [recipientEmails, setRecipientEmails] = useState<string[]>(
    savedCfg?.recipientEmails && savedCfg.recipientEmails.length > 0
      ? savedCfg.recipientEmails
      : currentBusiness?.ownerEmail
      ? [currentBusiness.ownerEmail]
      : []
  );
  const [emailInput, setEmailInput] = useState<string>('');
  const [whatsappPhone, setWhatsappPhone] = useState<string>(
    savedCfg?.whatsappPhone || currentBusiness?.phone || ''
  );
  const [includeTopItems, setIncludeTopItems] = useState<boolean>(
    savedCfg?.includeTopItems !== false
  );
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    const cfg = currentBusiness?.shiftSummarySettings;
    setAutoEmailOnShiftClose(Boolean(cfg?.autoEmailOnShiftClose));
    setDailyAutoEmailEnabled(Boolean(cfg?.dailyAutoEmailEnabled));
    setDailyEmailHour(Number.isFinite(cfg?.dailyEmailHour) ? Number(cfg?.dailyEmailHour) : 21);
    setTimezone(cfg?.timezone || 'Africa/Nairobi');
    setRecipientEmails(
      cfg?.recipientEmails && cfg.recipientEmails.length > 0
        ? cfg.recipientEmails
        : currentBusiness?.ownerEmail
        ? [currentBusiness.ownerEmail]
        : []
    );
    setWhatsappPhone(cfg?.whatsappPhone || currentBusiness?.phone || '');
    setIncludeTopItems(cfg?.includeTopItems !== false);
  }, [currentBusiness?.id, currentBusiness?.shiftSummarySettings, currentBusiness?.ownerEmail, currentBusiness?.phone]);

  const handleAddEmail = () => {
    const clean = emailInput.trim().toLowerCase();
    if (!clean) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      showToast('Enter a valid email address.', 'warning');
      return;
    }
    if (recipientEmails.length >= 10) {
      showToast('Maximum of 10 recipient email addresses supported.', 'warning');
      return;
    }
    if (!recipientEmails.includes(clean)) {
      setRecipientEmails((prev) => [...prev, clean]);
    }
    setEmailInput('');
  };

  const handleRemoveEmail = (email: string) => {
    setRecipientEmails((prev) => prev.filter((e) => e !== email));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) {
      showToast('Only store owners or managers can update alert rules.', 'warning');
      return;
    }
    setIsSaving(true);
    try {
      const pendingEmail = emailInput.trim().toLowerCase();
      let nextEmails = [...recipientEmails];
      if (pendingEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pendingEmail) && !nextEmails.includes(pendingEmail)) {
        nextEmails = [...nextEmails, pendingEmail].slice(0, 10);
        setRecipientEmails(nextEmails);
        setEmailInput('');
      }

      const payload: BusinessShiftSummarySettings = {
        autoEmailOnShiftClose,
        dailyAutoEmailEnabled,
        dailyEmailHour,
        timezone,
        recipientEmails: nextEmails,
        whatsappPhone: whatsappPhone.trim() || undefined,
        includeTopItems,
      };
      const ok = await updateShiftSummarySettings(payload);
      if (ok && onSaved) {
        onSaved();
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
          <input
            type="checkbox"
            checked={autoEmailOnShiftClose}
            onChange={(e) => setAutoEmailOnShiftClose(e.target.checked)}
            disabled={!canManage}
            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Auto-Email Z-Report on Shift Close
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Immediately email reconciled cash, tenders, and drawer variance whenever a cashier closes a register shift.
            </div>
          </div>
        </label>

        <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer">
          <input
            type="checkbox"
            checked={dailyAutoEmailEnabled}
            onChange={(e) => setDailyAutoEmailEnabled(e.target.checked)}
            disabled={!canManage}
            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Automated Daily End-of-Day Digest
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Server runs once per day after your selected closing hour covering sales, GRN receipts, and approved stocktakes.
            </div>
          </div>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>Daily EOD Dispatch Hour</span>
          </label>
          <select
            value={dailyEmailHour}
            onChange={(e) => setDailyEmailHour(Number(e.target.value))}
            disabled={!canManage}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
          >
            {Array.from({ length: 24 }, (_, hr) => (
              <option key={hr} value={hr}>
                {String(hr).padStart(2, '0')}:00 Local Time
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Store Timezone
          </label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            disabled={!canManage}
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100"
          >
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
          <Mail className="w-3.5 h-3.5 text-slate-400" />
          <span>Email Recipients ({recipientEmails.length}/10)</span>
        </label>
        <div className="flex gap-2">
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddEmail();
              }
            }}
            disabled={!canManage}
            placeholder="owner@yourstore.co.ke"
            className="flex-1 px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleAddEmail}
            disabled={!canManage}
            className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        {recipientEmails.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {recipientEmails.map((em) => (
              <div
                key={em}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-200"
              >
                <span>{em}</span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => handleRemoveEmail(em)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    aria-label={`Remove ${em}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
            <span>Default Manager WhatsApp Phone</span>
          </label>
          <input
            type="tel"
            value={whatsappPhone}
            onChange={(e) => setWhatsappPhone(e.target.value)}
            disabled={!canManage}
            placeholder="e.g. 254712345678"
            className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
          />
        </div>

        <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 cursor-pointer">
          <input
            type="checkbox"
            checked={includeTopItems}
            onChange={(e) => setIncludeTopItems(e.target.checked)}
            disabled={!canManage}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Include Top 5 Best-Selling Items in Digest
          </span>
        </label>
      </div>

      {canManage && (
        <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving Alerts...' : 'Save Summary Alert Rules'}</span>
          </button>
        </div>
      )}
    </form>
  );
};

interface ShiftSummarySettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShiftSummarySettingsModal: React.FC<ShiftSummarySettingsModalProps> = ({
  isOpen,
  onClose,
}) => {
  return (
    <ModalOverlay isOpen={isOpen} onBackdropClick={onClose}>
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full overflow-hidden my-4">
        <div className="flex items-center justify-between px-5 py-4 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center">
              <BellRing className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold tracking-tight">
                Automated Shift &amp; EOD Summary Alerts
              </h3>
              <p className="text-[11px] text-slate-400">
                Configure Resend email dispatches and manager WhatsApp deep-links
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 max-h-[80vh] overflow-y-auto">
          <ShiftSummarySettingsForm onSaved={onClose} />
        </div>
      </div>
    </ModalOverlay>
  );
};
