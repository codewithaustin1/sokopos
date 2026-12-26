import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, X, CheckCircle2, Copy, Check } from 'lucide-react';
import { BrowserInstallHint, usePWAInstall } from '../hooks/usePWAInstall';
import { ModalOverlay } from './common/MotionPrimitives';

interface PWAInstallButtonProps {
  className?: string;
  variant?: 'button' | 'compact' | 'badge' | 'menu-item';
}

interface IOSInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const IOSInstallGuideModal: React.FC<IOSInstallGuideModalProps> = ({ isOpen, onClose }) => {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      containerClassName="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl text-left border border-slate-100">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#1565d8] text-white font-black flex items-center justify-center text-sm shadow-2xs">
              S
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 leading-tight">Install on iPhone / iPad</h3>
              <p className="text-[11px] text-slate-500 font-medium">Enables 100% offline loading</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs text-slate-700">
          <div className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-blue-100 text-[#1565d8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
              1
            </span>
            <span>
              Tap the <strong>Share</strong> button (box with upward arrow) in the Safari toolbar.
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-blue-100 text-[#1565d8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
              2
            </span>
            <span>
              Scroll down and select <strong>Add to Home Screen</strong>.
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-blue-100 text-[#1565d8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
              3
            </span>
            <span>
              Tap <strong>Add</strong>. SokoPoS will launch like a native app even without internet!
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full py-2.5 rounded-xl bg-[#1565d8] hover:bg-[#1255b5] text-white font-bold text-xs transition cursor-pointer"
        >
          Got it
        </button>
      </div>
    </ModalOverlay>,
    document.body
  );
};

interface BrowserInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  browserHint: BrowserInstallHint;
  installUrl?: string;
}

export const BrowserInstallGuideModal: React.FC<BrowserInstallGuideModalProps> = ({
  isOpen,
  onClose,
  browserHint,
  installUrl,
}) => {
  const [linkCopied, setLinkCopied] = useState(false);

  const handleCopy = async () => {
    const targetUrl =
      installUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://sokopos.app');
    try {
      await navigator.clipboard.writeText(targetUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2600);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = targetUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setLinkCopied(true);
        window.setTimeout(() => setLinkCopied(false), 2600);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      containerClassName="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 text-left">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900 leading-tight">Install SokoPoS App</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Quick 2-step install for offline counter use
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick install guide"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs sm:text-sm text-slate-700 leading-relaxed">
          {browserHint === 'firefox' ? (
            <>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-[#0067b8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  Firefox on desktop does not support one-click app installs. Open this page in{' '}
                  <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-[#0067b8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  Click the <strong>Install</strong> icon on the right side of the address bar to add SokoPoS to your desktop or taskbar.
                </span>
              </div>
            </>
          ) : browserHint === 'safari' ? (
            <>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-[#0067b8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  In Safari&apos;s top menu bar, click <strong>File</strong> (or the <strong>Share</strong> icon).
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-[#0067b8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  Select <strong>Add to Dock</strong> (Mac) or <strong>Add to Home Screen</strong> (iPhone / iPad) to launch SokoPoS like a native app.
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-[#0067b8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  1
                </span>
                <span>
                  Open your browser menu (<strong>⋮</strong> or <strong>⋯</strong>) or look for the <strong>Install</strong> icon on the right side of the address bar.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-100 text-[#0067b8] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  2
                </span>
                <span>
                  Choose <strong>Install SokoPoS</strong> or <strong>Add to Home Screen</strong> to save it for instant offline access.
                </span>
              </div>
            </>
          )}
        </div>

        <div className="mt-5 pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0067b8] hover:underline cursor-pointer whitespace-nowrap"
          >
            {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{linkCopied ? 'Link copied' : 'Copy link'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[4px] bg-[#0067b8] hover:bg-[#005a9e] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
          >
            Got it
          </button>
        </div>
      </div>
    </ModalOverlay>,
    document.body
  );
};

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = '',
  variant = 'button',
}) => {
  const { isInstallable, isInstalled, isIOS, browserHint, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showBrowserGuide, setShowBrowserGuide] = useState(false);
  const [installSuccess, setInstallSuccess] = useState(false);

  // If already installed and running standalone, suppress prompt
  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const success = await install();
      if (success) {
        setInstallSuccess(true);
        setTimeout(() => setInstallSuccess(false), 4000);
      }
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }
    setShowBrowserGuide(true);
  };

  if (installSuccess) {
    return (
      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>Installed for offline use</span>
      </div>
    );
  }

  const buttonMarkup =
    variant === 'menu-item' ? (
      <button
        type="button"
        onClick={handleInstallClick}
        title="Install SokoPoS on device for 100% offline access"
        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors duration-150 cursor-pointer ${className}`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Download className="w-4 h-4 text-slate-500 shrink-0" />
          <span className="truncate">Get the App</span>
        </span>
        <span className="text-[11px] font-medium text-blue-600 whitespace-nowrap shrink-0">
          Offline Ready
        </span>
      </button>
    ) : variant === 'compact' ? (
      <button
        type="button"
        onClick={handleInstallClick}
        title="Install SokoPoS on device for 100% offline access"
        className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0067b8] ${className}`}
      >
        <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        <span>Get the App</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleInstallClick}
        title="Install SokoPoS on device for 100% offline access"
        className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#1565d8] hover:bg-[#1255b5] text-white text-xs sm:text-sm font-bold transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1565d8] ${className}`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Get the App</span>
      </button>
    );

  return (
    <>
      {buttonMarkup}
      <IOSInstallGuideModal isOpen={showIOSGuide} onClose={() => setShowIOSGuide(false)} />
      <BrowserInstallGuideModal
        isOpen={showBrowserGuide}
        onClose={() => setShowBrowserGuide(false)}
        browserHint={browserHint}
      />
    </>
  );
};
