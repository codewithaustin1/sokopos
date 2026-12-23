import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  QrCode,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { IOSInstallGuideModal } from '../PWAInstallButton';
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
    a: 'Yes. Scan the QR code under "Install on another device" from any shop phone or tablet, or open the link in Chrome, Edge, or Safari and install directly.',
  },
];

const DeviceShowcasePreview: React.FC = () => (
  <div
    className="w-full max-w-[460px] mx-auto lg:ml-auto lg:mr-0 select-none"
    aria-label="SokoPoS running on a laptop and tablet"
  >
    <div className="relative flex items-end justify-center pt-3 pb-4">
      {/* Sleek Aluminum Laptop Frame */}
      <div className="relative w-[84%] z-10">
        <div className="rounded-t-[14px] bg-[#16191f] p-[7px] sm:p-[9px] shadow-[0_18px_40px_-20px_rgba(15,23,42,0.45)] ring-1 ring-slate-900/10">
          {/* Webcam dot */}
          <div className="w-1.5 h-1.5 rounded-full bg-slate-700 mx-auto mb-[5px]" aria-hidden="true" />
          {/* Crisp POS Screen */}
          <div className="rounded-[5px] bg-[#f8fafc] overflow-hidden border border-slate-800/40 aspect-[16/10] grid grid-cols-12 text-left">
            {/* Compact Top App Bar */}
            <div className="col-span-12 bg-[#0067b8] text-white px-2.5 py-1.5 flex items-center justify-between">
              <span className="text-[9px] sm:text-[10px] font-bold tracking-tight">SokoPoS Register</span>
              <span className="text-[8px] opacity-85">Till 01</span>
            </div>

            {/* Product Grid */}
            <div className="col-span-7 p-2 grid grid-cols-2 gap-1.5 content-start bg-[#f1f5f9]">
              {[
                { name: 'Cooking Oil 1L', price: 'KSh 340', tone: 'bg-sky-100 text-sky-900' },
                { name: 'Maize Flour 2kg', price: 'KSh 185', tone: 'bg-emerald-100 text-emerald-900' },
                { name: 'Sugar 1kg', price: 'KSh 170', tone: 'bg-amber-100 text-amber-900' },
                { name: 'Fresh Milk 500ml', price: 'KSh 65', tone: 'bg-blue-100 text-blue-900' },
              ].map((item) => (
                <div
                  key={item.name}
                  className="rounded-md bg-white border border-slate-200/80 p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className={`h-6 sm:h-7 rounded-[4px] mb-1 ${item.tone} flex items-center justify-center`}>
                    <span className="text-[7px] sm:text-[8px] font-semibold opacity-80">In stock</span>
                  </div>
                  <div className="text-[7.5px] sm:text-[8.5px] font-semibold text-slate-800 truncate leading-tight">
                    {item.name}
                  </div>
                  <div className="text-[7.5px] sm:text-[8.5px] font-bold text-[#0067b8] tabular-nums leading-tight mt-0.5">
                    {item.price}
                  </div>
                </div>
              ))}
            </div>

            {/* Receipt Summary Column */}
            <div className="col-span-5 bg-white border-l border-slate-200 p-2 flex flex-col justify-between">
              <div>
                <div className="text-[8px] sm:text-[9px] font-bold text-slate-900 pb-1 border-b border-slate-100">
                  Receipt Summary
                </div>
                <div className="mt-1.5 space-y-1 text-[7.5px] sm:text-[8px] text-slate-600">
                  <div className="flex justify-between gap-1">
                    <span className="truncate">Cooking Oil</span>
                    <span className="font-mono tabular-nums text-slate-800">340</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="truncate">Maize Flour</span>
                    <span className="font-mono tabular-nums text-slate-800">185</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="truncate">Fresh Milk ×2</span>
                    <span className="font-mono tabular-nums text-slate-800">130</span>
                  </div>
                </div>
              </div>

              <div className="pt-1.5 border-t border-slate-200">
                <div className="flex justify-between items-baseline text-[8.5px] sm:text-[9.5px] font-extrabold text-slate-900 mb-1.5">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">KSh 655</span>
                </div>
                <div className="rounded-[4px] bg-[#0067b8] text-white text-center py-1 text-[8px] font-bold">
                  Charge · M-Pesa
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* Laptop Base Hinge */}
        <div className="relative h-2.5 sm:h-3 -mx-[7%] rounded-b-lg bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 shadow-[0_10px_22px_-12px_rgba(15,23,42,0.55)]">
          <div className="w-16 h-1 rounded-b bg-slate-500/45 mx-auto" />
        </div>
      </div>

      {/* Compact Counter Tablet */}
      <div className="relative w-[27%] -ml-[11%] z-20 mb-0.5 rounded-[12px] bg-white p-[5px] sm:p-[6px] shadow-[0_20px_38px_-14px_rgba(15,23,42,0.38)] ring-1 ring-slate-300/90">
        <div className="rounded-[7px] bg-[#f8fafc] border border-slate-200 overflow-hidden aspect-[3/4.3] flex flex-col">
          <div className="bg-[#0067b8] text-white px-2 py-1 text-[7.5px] font-bold flex items-center justify-between">
            <span>SokoPoS</span>
            <span className="opacity-85">KSh</span>
          </div>
          <div className="p-1.5 space-y-1.5 flex-1">
            <div className="rounded bg-white border border-slate-200/80 p-1.5">
              <div className="text-[7px] text-slate-500">Today&apos;s Sales</div>
              <div className="text-[9.5px] font-extrabold text-slate-900 font-mono tabular-nums mt-0.5">
                42,850
              </div>
            </div>
            <div className="space-y-1">
              {[
                { label: 'M-Pesa', val: '28,400' },
                { label: 'Cash', val: '14,450' },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between rounded bg-slate-100/90 px-1.5 py-1 text-[7px]"
                >
                  <span className="font-medium text-slate-600">{row.label}</span>
                  <span className="font-mono tabular-nums font-bold text-slate-800">{row.val}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="p-1.5 pt-0">
            <div className="rounded bg-emerald-600 text-white text-center py-1 text-[7px] font-bold">
              Synced Offline
            </div>
          </div>
        </div>
      </div>
    </div>
    {/* Grounded subtle floor shadow */}
    <div
      className="h-3 w-[88%] mx-auto rounded-full bg-slate-900/[0.08] blur-md -mt-2"
      aria-hidden="true"
    />
  </div>
);

export const AppDownloadStrip: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showBrowserGuide, setShowBrowserGuide] = useState(false);
  const [showFaqModal, setShowFaqModal] = useState(false);
  const [isChecklistOpen, setIsChecklistOpen] = useState(false);
  const [showQrPanel, setShowQrPanel] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const checklistRef = useRef<HTMLDivElement>(null);

  const installUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://sokopos.app';
    return window.location.origin;
  }, []);

  const browserHint = useMemo(() => {
    if (typeof navigator === 'undefined') return 'desktop';
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('edg/')) return 'edge';
    if (ua.includes('firefox/')) return 'firefox';
    if (ua.includes('chrome/') || ua.includes('crios/')) return 'chrome';
    if (ua.includes('safari/')) return 'safari';
    return 'desktop';
  }, []);

  const handleOpenRequirements = () => {
    setIsChecklistOpen(true);
    window.setTimeout(() => {
      checklistRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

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

  const primaryLabel = isInstalled || justInstalled ? 'Installed on This Device' : 'Download Now';

  const compatibilityNote = isInstalled || justInstalled
    ? 'You are already running SokoPoS as an installed app on this device.'
    : isInstallable
    ? 'Works on Chrome, Edge, Android, Windows, and Mac with automatic offline updates.'
    : isIOS
    ? 'On iPhone and iPad, install directly through Safari using Share → Add to Home Screen.'
    : 'Works on Android, Windows, Mac, iPhone, and iPad via Chrome, Edge, or Safari.';

  return (
    <section
      id="download-app"
      aria-labelledby="download-sokopos-heading"
      className="w-full bg-white border-t border-slate-200/80 scroll-mt-20"
    >
      {/* Top Full-Bleed Brand-Blue Header Band (Windows 11 Strip Pattern) */}
      <div className="w-full bg-[#0067b8] text-white">
        <div className="sp-wrap py-9 sm:py-11">
          <h2
            id="download-sokopos-heading"
            className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight text-balance"
          >
            Download SokoPoS
          </h2>
          <p className="mt-1.5 text-sm sm:text-[15px] text-white/90 font-normal">
            Offline-Ready Web App · Automatic Updates · No App Store Wait
          </p>
          <p className="mt-4 text-sm sm:text-[15px] text-white/95 max-w-3xl leading-relaxed">
            Run your counter from an installed app on Windows, Android, Mac, iPhone, or iPad for faster full-screen checkout that keeps ringing up sales when internet drops.
          </p>
          <p className="mt-3 text-sm sm:text-[15px] text-white/90 max-w-3xl leading-relaxed">
            Before installing, check the{' '}
            <button
              type="button"
              onClick={handleOpenRequirements}
              className="font-semibold underline underline-offset-4 decoration-white/80 hover:decoration-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              system requirements
            </button>{' '}
            for your device. For questions about offline sync or printers, see the{' '}
            <button
              type="button"
              onClick={() => setShowFaqModal(true)}
              className="font-semibold underline underline-offset-4 decoration-white/80 hover:decoration-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Install FAQ
            </button>{' '}
            for additional information.
          </p>
        </div>
      </div>

      {/* White Two-Column Installation Panel */}
      <div className="w-full bg-white">
        <div className="sp-wrap py-10 sm:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Column: Title, Note, Accordion & Primary Action */}
            <div className="lg:col-span-7 text-left">
              <h3 className="text-2xl sm:text-[32px] font-bold tracking-tight text-slate-900 leading-tight text-balance">
                SokoPoS App for Counter &amp; Mobile
              </h3>

              <p className="mt-4 text-[15px] text-slate-700 leading-relaxed max-w-[60ch]">
                This is the best option for installing SokoPoS on the device you are currently using. Click{' '}
                <strong className="font-semibold text-slate-900">Download Now</strong> to get started.
              </p>

              <p className="mt-3 text-[14px] text-slate-600 leading-relaxed max-w-[60ch]">
                {compatibilityNote}
              </p>

              {/* Expandable Before You Begin Accordion */}
              <div
                ref={checklistRef}
                className="mt-6 border-y border-slate-300/80 max-w-[600px]"
              >
                <button
                  type="button"
                  onClick={() => setIsChecklistOpen((prev) => !prev)}
                  aria-expanded={isChecklistOpen}
                  aria-controls="sokopos-install-checklist"
                  className="w-full py-3.5 flex items-center gap-2.5 text-left text-[15px] font-semibold text-slate-900 hover:text-[#0067b8] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0067b8]"
                >
                  <ChevronRight
                    className={`w-4 h-4 shrink-0 text-slate-700 transition-transform duration-200 ${
                      isChecklistOpen ? 'rotate-90 text-[#0067b8]' : ''
                    }`}
                  />
                  <span>Before you begin installing SokoPoS</span>
                </button>

                {isChecklistOpen && (
                  <div
                    id="sokopos-install-checklist"
                    className="pb-4 pl-6 pr-2 space-y-2.5 text-sm text-slate-700 leading-relaxed"
                  >
                    <p>
                      Connect to the internet once after installing so your shop catalog, prices, and receipt template cache locally for offline checkout.
                    </p>
                    <p>
                      Keep your owner login or 4-digit staff PIN ready—once installed, SokoPoS opens straight to your register without browser address bars.
                    </p>
                    <p className="text-[13px] text-slate-500">
                      Under 5 MB download · Chrome, Edge &amp; Safari · USB/Bluetooth scanners &amp; 58mm/80mm thermal printers supported
                    </p>
                  </div>
                )}
              </div>

              {/* Single Primary CTA + Secondary Device QR Toggle */}
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={handlePrimaryAction}
                  disabled={isInstalled || justInstalled}
                  className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-[4px] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0067b8] ${
                    isInstalled || justInstalled
                      ? 'bg-emerald-700 text-white cursor-default'
                      : 'bg-[#0067b8] hover:bg-[#005a9e] text-white cursor-pointer'
                  }`}
                >
                  {isInstalled || justInstalled ? (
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
                  onClick={() => setShowQrPanel((prev) => !prev)}
                  aria-expanded={showQrPanel}
                  className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-[#0067b8] hover:text-[#004e8c] underline-offset-4 hover:underline transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0067b8]"
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>{showQrPanel ? 'Hide QR code' : 'Install on another device'}</span>
                </button>
              </div>

              <p className="mt-3 text-xs text-slate-500">
                Free with your SokoPoS account · Works offline · Instant updates
              </p>

              {/* Inline QR Code Drawer for Installing on a Shop Phone/Tablet */}
              {showQrPanel && (
                <div className="mt-5 pt-5 border-t border-slate-200 max-w-[460px] flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div className="p-2 bg-white border border-slate-200 rounded-lg shrink-0">
                    <QrCodeRenderer
                      value={installUrl}
                      size={104}
                      margin={1}
                      altText="QR code to open SokoPoS on another device"
                    />
                  </div>
                  <div className="space-y-1.5 text-sm text-slate-700">
                    <p className="font-semibold text-slate-900">
                      Scan with your counter phone or tablet
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Point your camera at the code to open SokoPoS and add it straight to that device&apos;s home screen.
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyInstallLink}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0067b8] hover:underline cursor-pointer pt-0.5"
                    >
                      {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{linkCopied ? 'Copied to clipboard' : 'Copy direct link'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Clean Laptop & Tablet Visual */}
            <div className="lg:col-span-5 flex items-center justify-center">
              <DeviceShowcasePreview />
            </div>
          </div>
        </div>
      </div>

      {/* Shared iOS Safari Add-to-Home-Screen Guide Modal */}
      <IOSInstallGuideModal isOpen={showIOSGuide} onClose={() => setShowIOSGuide(false)} />

      {/* Browser Quick-Install Guide Modal (Fallback when native prompt is unavailable) */}
      <ModalOverlay isOpen={showBrowserGuide} onBackdropClick={() => setShowBrowserGuide(false)}>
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
              onClick={() => setShowBrowserGuide(false)}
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
                    Firefox on desktop does not support one-click app installs. Open this page in <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.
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
              onClick={handleCopyInstallLink}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0067b8] hover:underline cursor-pointer whitespace-nowrap"
            >
              {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{linkCopied ? 'Link copied' : 'Copy link'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowBrowserGuide(false)}
              className="px-4 py-2 rounded-[4px] bg-[#0067b8] hover:bg-[#005a9e] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              Got it
            </button>
          </div>
        </div>
      </ModalOverlay>

      {/* Install FAQ Modal */}
      <ModalOverlay isOpen={showFaqModal} onBackdropClick={() => setShowFaqModal(false)}>
        <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 text-left">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-lg font-bold text-slate-900">SokoPoS Install FAQ</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Quick answers about installing on phones, tablets, and laptops
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFaqModal(false)}
              aria-label="Close install FAQ"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {FAQ_ITEMS.map((item) => (
              <div key={item.q} className="py-3.5 first:pt-1 last:pb-1">
                <h4 className="text-sm font-semibold text-slate-900">{item.q}</h4>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => setShowFaqModal(false)}
              className="px-5 py-2 rounded-[4px] bg-[#0067b8] hover:bg-[#005a9e] text-white text-sm font-semibold transition cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </ModalOverlay>
    </section>
  );
};
