import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { BrowserInstallGuideModal, IOSInstallGuideModal } from '../PWAInstallButton';
import { QrCodeRenderer } from '../QrCodeRenderer';
import { ModalOverlay } from '../common/MotionPrimitives';

const FAQ_ITEMS = [
  {
    q: 'Does the installed app work when my shop loses internet?',
    a: 'Yes. Once you sign in online once, your catalog and checkout screen are cached locally so cashiers can keep ringing up sales and sync automatically when the connection returns.',
  },
  {
    q: 'How do updates work after I install?',
    a: 'SokoPoS updates quietly in the background without visiting an app store or reinstalling. You will see a short prompt whenever a new version is ready.',
  },
  {
    q: 'Will my USB barcode scanner and thermal printer still work?',
    a: 'Yes. Standard USB and Bluetooth scanners and everyday 58mm or 80mm thermal printers work the same way inside the installed desktop or tablet app.',
  },
  {
    q: 'Can I install SokoPoS on more than one counter device?',
    a: 'Yes. Scan the QR code from any shop phone or tablet, or copy the direct link to open SokoPoS in Chrome, Edge, or Safari and add it to the home screen.',
  },
];

export const AppDownloadStrip: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, browserHint, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showBrowserGuide, setShowBrowserGuide] = useState(false);
  const [showFaqModal, setShowFaqModal] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  const installUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://sokopos.app';
    return window.location.origin;
  }, []);

  const handleCopyInstallLink = async () => {
    try {
      await navigator.clipboard.writeText(installUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2600);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = installUrl;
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

  const handlePrimaryAction = async () => {
    if (isInstalled || justInstalled) return;
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setJustInstalled(true);
      }
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
      return;
    }
    setShowBrowserGuide(true);
  };

  const isAlreadyInstalled = isInstalled || justInstalled;

  const primaryLabel = isAlreadyInstalled
    ? 'Installed on This Device'
    : isIOS
    ? 'Add to Home Screen'
    : 'Install App';

  const statusNote = isAlreadyInstalled
    ? 'You are already running SokoPoS as an installed app on this device.'
    : isIOS
    ? 'On iPhone and iPad, install through Safari using Share → Add to Home Screen.'
    : 'Open full-screen, keep ringing up sales offline, and receive automatic updates—no app store required.';

  return (
    <section
      id="download-app"
      aria-labelledby="download-sokopos-heading"
      className="w-full py-8 sm:py-12 sp-reveal scroll-mt-20"
    >
      <div className="sp-wrap">
        <div className="rounded-3xl bg-white border border-[#e2e8f0] shadow-xs p-6 sm:p-8 lg:p-10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-7 md:gap-8 lg:gap-10 items-center">
            {/* Left Column: Core Install Action & Clean Metadata */}
            <div className="md:col-span-7 text-left space-y-4">
              <div className="space-y-2.5">
                <h2
                  id="download-sokopos-heading"
                  className="text-2xl sm:text-[28px] font-extrabold tracking-[-0.025em] text-[#090d16] leading-tight text-balance"
                >
                  Install SokoPoS on any counter device
                </h2>
                <p className="text-sm sm:text-[15px] text-[#475569] leading-relaxed max-w-[54ch]">
                  {statusNote}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handlePrimaryAction}
                  disabled={isAlreadyInstalled}
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-full text-sm font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803d] ${
                    isAlreadyInstalled
                      ? 'bg-[#ecfdf5] text-[#15803d] border border-[#a7f3d0] cursor-default'
                      : 'bg-[#15803d] hover:bg-[#166534] text-white shadow-sm cursor-pointer'
                  }`}
                >
                  {isAlreadyInstalled ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : isIOS ? (
                    <Smartphone className="w-4 h-4 shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span>{primaryLabel}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowFaqModal(true)}
                  className="inline-flex items-center justify-center min-h-[44px] px-3 text-sm font-semibold text-[#475569] hover:text-[#090d16] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803d]"
                >
                  Install FAQ
                </button>
              </div>

              <p className="text-xs text-[#64748b] leading-relaxed">
                Chrome, Edge &amp; Safari · USB/Bluetooth scanners · 58mm/80mm thermal printers · Under 5 MB
              </p>
            </div>

            {/* Right Column: Direct QR Handoff for Counter Phone or Tablet */}
            <div className="md:col-span-5 border-t border-[#e2e8f0] pt-6 md:border-t-0 md:border-l md:pt-0 md:pl-8 lg:pl-10 flex flex-col sm:flex-row md:flex-col lg:flex-row items-start sm:items-center md:items-start lg:items-center gap-5">
              <div className="p-2.5 bg-[#f8fafc] rounded-2xl shrink-0">
                <QrCodeRenderer
                  value={installUrl}
                  size={108}
                  margin={1}
                  altText="QR code to install SokoPoS on another device"
                />
              </div>

              <div className="min-w-0 space-y-1.5 text-left">
                <h3 className="text-[15px] font-bold text-[#090d16] leading-snug">
                  Scan for another device
                </h3>
                <p className="text-xs sm:text-[13px] text-[#475569] leading-relaxed max-w-[30ch]">
                  Point a shop phone or tablet camera here to open SokoPoS and add it to the home screen.
                </p>
                <button
                  type="button"
                  onClick={handleCopyInstallLink}
                  className="inline-flex items-center gap-1.5 min-h-[40px] -ml-1 px-1 text-xs font-bold text-[#15803d] hover:text-[#166534] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803d]"
                >
                  {linkCopied ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{linkCopied ? 'Link copied' : 'Copy direct link'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Shared iOS Safari Add-to-Home-Screen Guide Modal */}
      <IOSInstallGuideModal isOpen={showIOSGuide} onClose={() => setShowIOSGuide(false)} />

      {/* Browser Quick-Install Guide Modal (Fallback when native prompt is unavailable) */}
      <BrowserInstallGuideModal
        isOpen={showBrowserGuide}
        onClose={() => setShowBrowserGuide(false)}
        browserHint={browserHint}
        installUrl={installUrl}
      />

      {/* Install FAQ Modal */}
      <ModalOverlay isOpen={showFaqModal} onBackdropClick={() => setShowFaqModal(false)}>
        <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-[#e2e8f0] text-left">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#e2e8f0]">
            <div>
              <h3 className="text-lg font-extrabold text-[#090d16]">SokoPoS Install FAQ</h3>
              <p className="text-xs text-[#64748b] mt-0.5">
                Quick answers about installing on phones, tablets, and laptops
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFaqModal(false)}
              aria-label="Close install FAQ"
              className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mt-2 -mr-2 rounded-full text-[#64748b] hover:text-[#090d16] hover:bg-[#f1f5f9] transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803d]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="mt-4 divide-y divide-[#e2e8f0]">
            {FAQ_ITEMS.map((item) => (
              <div key={item.q} className="py-3.5 first:pt-1 last:pb-1">
                <h4 className="text-sm font-bold text-[#090d16]">{item.q}</h4>
                <p className="mt-1 text-xs sm:text-sm text-[#475569] leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-[#e2e8f0] flex justify-end">
            <button
              type="button"
              onClick={() => setShowFaqModal(false)}
              className="min-h-[44px] px-6 py-2 rounded-full bg-[#15803d] hover:bg-[#166534] text-white text-sm font-bold transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#15803d]"
            >
              Done
            </button>
          </div>
        </div>
      </ModalOverlay>
    </section>
  );
};
