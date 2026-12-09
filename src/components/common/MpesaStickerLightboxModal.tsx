import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Maximize2,
  Minimize2,
  QrCode,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ManualMpesaMode } from '../../types';
import { useCachedBrandingAsset } from '../../hooks/useCachedBrandingAsset';
import { ModalOverlay } from './MotionPrimitives';

export interface MpesaStickerLightboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  stickerUrl: string | null | undefined;
  businessName: string;
  branchName?: string;
  mode: ManualMpesaMode;
  tillNumber?: string;
  paybillNumber?: string;
  accountNumber?: string;
  amount?: number;
  currency?: string;
  sourceLabel?: string;
}

export const MpesaStickerLightboxModal: React.FC<MpesaStickerLightboxModalProps> = ({
  isOpen,
  onClose,
  stickerUrl,
  businessName,
  branchName,
  mode,
  tillNumber = '',
  paybillNumber = '',
  accountNumber = '',
  amount,
  currency = 'KES',
  sourceLabel,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoomMode, setZoomMode] = useState<'fit' | 'actual'>('fit');
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'till' | 'paybill' | 'account' | null>(null);

  const stickerAsset = useCachedBrandingAsset(stickerUrl, '');

  useEffect(() => {
    if (!isOpen) {
      setZoomMode('fit');
      setCopiedKey(null);
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      }
    };
    const handleFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('fullscreenchange', handleFsChange);
    };
  }, [isOpen, onClose]);

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Fullscreen API may be restricted inside sandboxed iframes; lightbox remains full-viewport.
    }
  };

  const handleCopyValue = (key: 'till' | 'paybill' | 'account', value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const hasAmount = typeof amount === 'number' && Number.isFinite(amount) && amount > 0;
  const canRenderImage = Boolean(stickerAsset.src && !stickerAsset.cdnFailed);

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      id="mpesa-sticker-lightbox-backdrop"
      ariaLabelledBy="mpesa-sticker-lightbox-title"
      containerClassName="fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-5 overflow-hidden"
      backdropClassName="bg-slate-950/85 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-4xl h-[calc(100vh-1rem)] sm:h-[calc(100vh-2.5rem)] flex flex-col"
    >
      <div
        ref={containerRef}
        id="mpesa-sticker-lightbox-card"
        className="w-full h-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Top Header */}
        <div className="bg-emerald-700 dark:bg-emerald-900 text-white px-4 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-3 shrink-0 border-b border-emerald-600/40 dark:border-emerald-800">
          <div className="min-w-0">
            <h3
              id="mpesa-sticker-lightbox-title"
              className="text-sm sm:text-base font-semibold tracking-tight truncate"
            >
              Official Safaricom M-Pesa Payment Sticker
            </h3>
            <p className="text-xs text-emerald-100/90 truncate">
              {businessName}
              {branchName ? ` · ${branchName}` : ''}
              {sourceLabel ? ` · ${sourceLabel}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setZoomMode((prev) => (prev === 'fit' ? 'actual' : 'fit'))}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-800/70 hover:bg-emerald-800 text-white text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
              title={zoomMode === 'fit' ? 'Inspect at 100% size' : 'Fit sticker to screen'}
            >
              {zoomMode === 'fit' ? (
                <>
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>100% Zoom</span>
                </>
              ) : (
                <>
                  <ZoomOut className="w-3.5 h-3.5" />
                  <span>Fit Screen</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-800/70 hover:bg-emerald-800 text-white text-xs font-medium hidden sm:inline-flex items-center gap-1.5 transition cursor-pointer"
              title={isNativeFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isNativeFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Exit Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fullscreen</span>
                </>
              )}
            </button>

            <button
              type="button"
              id="mpesa-sticker-lightbox-close-btn"
              onClick={onClose}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white text-emerald-900 hover:bg-emerald-50 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Amount + Locked Credential Strip */}
        <div className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 px-4 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {hasAmount ? (
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Amount Due
              </div>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {currency} {Number(amount).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Owner-verified manual M-Pesa payment destination</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {mode === 'buy_goods' ? (
              <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5">
                <span className="text-slate-500 dark:text-slate-400 font-medium">Buy Goods Till</span>
                <span className="font-mono font-bold tabular-nums text-sm text-slate-900 dark:text-slate-100">
                  {tillNumber || 'Not set'}
                </span>
                {tillNumber && (
                  <button
                    type="button"
                    onClick={() => handleCopyValue('till', tillNumber)}
                    className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'till' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'till' ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Paybill</span>
                  <span className="font-mono font-bold tabular-nums text-sm text-slate-900 dark:text-slate-100">
                    {paybillNumber || 'Not set'}
                  </span>
                  {paybillNumber && (
                    <button
                      type="button"
                      onClick={() => handleCopyValue('paybill', paybillNumber)}
                      className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'paybill' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'paybill' ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                </div>
                {accountNumber && (
                  <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">Account</span>
                    <span className="font-mono font-bold tabular-nums text-sm text-slate-900 dark:text-slate-100">
                      {accountNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyValue('account', accountNumber)}
                      className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'account' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'account' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* High-Contrast White Sticker Stage */}
        <div
          className={`flex-1 min-h-0 bg-slate-100 dark:bg-slate-950 p-4 sm:p-6 flex ${
            zoomMode === 'actual' ? 'overflow-auto items-start justify-center' : 'overflow-hidden items-center justify-center'
          }`}
        >
          {canRenderImage ? (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-lg p-3 sm:p-5 flex items-center justify-center max-w-full">
              <img
                src={stickerAsset.src}
                alt={`${businessName} Safaricom M-Pesa Payment Sticker`}
                referrerPolicy="no-referrer"
                onError={stickerAsset.handleImageError}
                className={
                  zoomMode === 'fit'
                    ? 'max-h-[calc(100vh-19rem)] max-w-full w-auto h-auto object-contain rounded-lg select-none'
                    : 'w-auto h-auto max-w-none rounded-lg select-none'
                }
              />
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 max-w-md w-full text-center space-y-4 shadow-sm">
              <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto border border-emerald-200 dark:border-emerald-800">
                <QrCode className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {stickerAsset.cdnFailed
                    ? 'Safaricom sticker cached offline pending reconnect'
                    : 'No Safaricom sticker image available'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Customers can pay manually using the verified credentials below:
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 font-mono tabular-nums space-y-1">
                {mode === 'buy_goods' ? (
                  <>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      M-Pesa Buy Goods Till
                    </div>
                    <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                      {tillNumber || 'Not Configured'}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      M-Pesa Paybill
                    </div>
                    <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                      {paybillNumber || 'Not Configured'}
                    </div>
                    {accountNumber && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                        Account: <span className="font-semibold">{accountNumber}</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};
