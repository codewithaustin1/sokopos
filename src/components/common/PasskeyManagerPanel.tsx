import React, { useCallback, useEffect, useState } from 'react';
import {
  Fingerprint,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Smartphone,
  KeyRound,
} from 'lucide-react';
import {
  deleteUserPasskey,
  formatPasskeyTransportHint,
  inferPasskeyAttachment,
  isPasskeySupported,
  listUserPasskeys,
  registerDevicePasskey,
  suggestDevicePasskeyLabel,
  suggestSecurityKeyLabel,
  type PasskeySummary,
  type WebAuthnAttachment,
} from '../../lib/webauthnService';

interface PasskeyManagerPanelProps {
  compact?: boolean;
  isDemoMode?: boolean;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const PasskeyManagerPanel: React.FC<PasskeyManagerPanelProps> = ({
  compact = false,
  isDemoMode = false,
}) => {
  const [supported] = useState<boolean>(() => isPasskeySupported());
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [customTokenConfigured, setCustomTokenConfigured] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deviceLabel, setDeviceLabel] = useState<string>(() => suggestDevicePasskeyLabel());
  const [selectedAttachment, setSelectedAttachment] = useState<WebAuthnAttachment>('platform');
  const [showAddInput, setShowAddInput] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadPasskeys = useCallback(async () => {
    if (!supported || isDemoMode) return;
    setIsLoading(true);
    setErrorMsg(null);
    const res = await listUserPasskeys();
    if (res.success) {
      setPasskeys(res.credentials);
      if (typeof res.customTokenConfigured === 'boolean') {
        setCustomTokenConfigured(res.customTokenConfigured);
      }
    } else if (res.error) {
      setErrorMsg(res.error);
    }
    setIsLoading(false);
  }, [supported, isDemoMode]);

  useEffect(() => {
    void loadPasskeys();
  }, [loadPasskeys]);

  if (!supported || isDemoMode) return null;

  const handleRegister = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isAdding) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsAdding(true);

    const res = await registerDevicePasskey(deviceLabel, selectedAttachment);
    if (res.success) {
      if (res.credentials) {
        setPasskeys(res.credentials);
      } else if (res.credential) {
        setPasskeys((prev) => [res.credential!, ...prev]);
      }
      setShowAddInput(false);
      setSuccessMsg(
        selectedAttachment === 'cross-platform'
          ? 'Security key saved. You can now use it to sign in or reset your personal PIN.'
          : 'Passkey saved. You can now sign in with biometrics on this device.'
      );
    } else {
      setErrorMsg(res.error || 'Could not save passkey.');
    }
    setIsAdding(false);
  };

  const handleDelete = async (credentialId: string) => {
    if (deletingId) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setDeletingId(credentialId);

    const res = await deleteUserPasskey(credentialId);
    if (res.success) {
      if (res.credentials) {
        setPasskeys(res.credentials);
      } else {
        setPasskeys((prev) => prev.filter((item) => item.credentialId !== credentialId));
      }
      setConfirmDeleteId(null);
      setSuccessMsg('Passkey removed from your account.');
    } else {
      setErrorMsg(res.error || 'Could not remove passkey.');
    }
    setDeletingId(null);
  };

  return (
    <div
      id="passkey-manager-panel"
      className={
        compact
          ? 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-3'
          : 'bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 space-y-4'
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`${
              compact ? 'w-8 h-8' : 'w-9 h-9'
            } rounded-lg bg-[#132c54]/10 dark:bg-blue-500/15 text-[#132c54] dark:text-blue-400 flex items-center justify-center shrink-0`}
          >
            <Fingerprint className={compact ? 'w-4 h-4' : 'w-4.5 h-4.5'} />
          </div>
          <div className="min-w-0">
            <h4 className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-slate-900 dark:text-slate-100 leading-tight`}>
              Biometric Passkeys
            </h4>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
              Use built-in biometrics (Face ID, Touch ID, fingerprint, Windows Hello) or an external FIDO2 USB/NFC security key.
            </p>
          </div>
        </div>

        {!showAddInput && (
          <button
            type="button"
            id="btn-open-add-passkey"
            onClick={() => {
              setErrorMsg(null);
              setSuccessMsg(null);
              setSelectedAttachment('platform');
              setDeviceLabel(suggestDevicePasskeyLabel());
              setShowAddInput(true);
            }}
            disabled={isAdding || isLoading}
            className="shrink-0 min-h-[36px] px-3 rounded-lg bg-[#132c54] hover:bg-[#0e2140] text-white text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Passkey</span>
          </button>
        )}
      </div>

      {!customTokenConfigured && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300 leading-snug"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Server sign-in token key (<code className="font-mono">FIREBASE_SERVICE_ACCOUNT_JSON</code>) is not configured yet, so biometric sign-in will stay unavailable until it is added.
          </span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {showAddInput && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-3">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              Passkey Type
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                id="btn-passkey-type-platform"
                disabled={isAdding}
                onClick={() => {
                  setSelectedAttachment('platform');
                  setErrorMsg(null);
                  setDeviceLabel((prev) =>
                    !prev.trim() || prev === suggestSecurityKeyLabel()
                      ? suggestDevicePasskeyLabel()
                      : prev
                  );
                }}
                className={`min-h-[36px] px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 ${
                  selectedAttachment === 'platform'
                    ? 'bg-[#132c54] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>This Device</span>
              </button>
              <button
                type="button"
                id="btn-passkey-type-security-key"
                disabled={isAdding}
                onClick={() => {
                  setSelectedAttachment('cross-platform');
                  setErrorMsg(null);
                  setDeviceLabel((prev) =>
                    !prev.trim() || prev === suggestDevicePasskeyLabel()
                      ? suggestSecurityKeyLabel()
                      : prev
                  );
                }}
                className={`min-h-[36px] px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 ${
                  selectedAttachment === 'cross-platform'
                    ? 'bg-[#132c54] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Security Key</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              {selectedAttachment === 'cross-platform'
                ? 'Plug in or hold your FIDO2 USB, NFC, or Bluetooth fingerprint key nearby (e.g. YubiKey Bio). A PIN or fingerprint must already be configured on the key.'
                : 'Uses this device’s built-in fingerprint reader, Face ID, Touch ID, or Windows Hello.'}
            </p>
          </div>

          <div>
            <label
              htmlFor="input-passkey-device-label"
              className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              {selectedAttachment === 'cross-platform' ? 'Security Key Name' : 'Device Name'}
            </label>
            <input
              id="input-passkey-device-label"
              type="text"
              maxLength={64}
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
              placeholder={
                selectedAttachment === 'cross-platform'
                  ? 'e.g. YubiKey Bio (Backup)'
                  : 'e.g. Shop Tablet or iPhone'
              }
              disabled={isAdding}
              className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#132c54] focus:ring-2 focus:ring-[#132c54]/15"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddInput(false)}
              disabled={isAdding}
              className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              id="btn-confirm-register-passkey"
              onClick={() => void handleRegister()}
              disabled={isAdding}
              className="min-h-[34px] px-3.5 rounded-lg bg-[#132c54] hover:bg-[#0e2140] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isAdding ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : selectedAttachment === 'cross-platform' ? (
                <KeyRound className="w-3.5 h-3.5" />
              ) : (
                <Fingerprint className="w-3.5 h-3.5" />
              )}
              <span>
                {isAdding
                  ? selectedAttachment === 'cross-platform'
                    ? 'Touch Your Security Key...'
                    : 'Waiting for Biometrics...'
                  : selectedAttachment === 'cross-platform'
                  ? 'Save Security Key'
                  : 'Save Passkey'}
              </span>
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center gap-2 py-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Loading saved passkeys...</span>
        </div>
      ) : passkeys.length === 0 ? (
        <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 py-1">
          No passkeys or security keys saved on this account yet.
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
          {passkeys.map((item) => {
            const isSecurityKey = inferPasskeyAttachment(item) === 'cross-platform';
            const transportHint = formatPasskeyTransportHint(item);
            return (
            <div
              key={item.credentialId}
              className="flex items-center justify-between gap-3 py-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    isSecurityKey
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/80'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/80 dark:border-slate-700/80'
                  }`}
                >
                  {isSecurityKey ? <KeyRound className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.label}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                        isSecurityKey
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {isSecurityKey ? 'Security Key' : 'Device Passkey'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    Added {formatShortDate(item.createdAt)}
                    {item.lastUsedAt ? ` · Last used ${formatShortDate(item.lastUsedAt)}` : ''}
                    {transportHint ? ` · ${transportHint}` : ''}
                    {item.backedUp ? ' · Synced' : ''}
                  </div>
                </div>
              </div>

              {confirmDeleteId === item.credentialId ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.credentialId)}
                    disabled={deletingId === item.credentialId}
                    className="min-h-[30px] px-2.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1"
                  >
                    {deletingId === item.credentialId && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Remove</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    disabled={deletingId === item.credentialId}
                    className="min-h-[30px] px-2 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(item.credentialId)}
                  aria-label={`Remove passkey ${item.label}`}
                  className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
