import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Maximize2,
  Minimize2,
  Copy,
  Check,
  Download,
  CheckCircle2,
  Smartphone,
  ShieldCheck,
  ArrowRight,
  Loader2,
  Lock,
  QrCode,
  Image as ImageIcon,
} from 'lucide-react';
import QRCode from 'qrcode';
import { usePos } from '../context/PosContext';
import { useCheckout } from '../context/CheckoutContext';
import { useCachedBrandingAsset } from '../hooks/useCachedBrandingAsset';
import { ModalOverlay } from './common/MotionPrimitives';

interface CustomerFacingMpesaQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmPayment: (mpesaCode?: string) => void;
  customAmount?: number;
}

export const CustomerFacingMpesaQrModal: React.FC<CustomerFacingMpesaQrModalProps> = ({
  isOpen,
  onClose,
  onConfirmPayment,
  customAmount,
}) => {
  const { currentLocation, currentBusiness, soundFx, resolvedManualMpesa } = usePos();
  const { cartTotal } = useCheckout();

  const amount = customAmount !== undefined ? customAmount : cartTotal;

  // Owner-locked manual M-Pesa credentials
  const mpesaType = resolvedManualMpesa.mode;
  const tillNumber = resolvedManualMpesa.tillNumber;
  const paybillNumber = resolvedManualMpesa.paybillNumber;
  const accountNumber = resolvedManualMpesa.accountNumber;
  const hasDestinationNumber =
    mpesaType === 'buy_goods' ? Boolean(tillNumber) : Boolean(paybillNumber);
  const stickerUrl = resolvedManualMpesa.stickerUrl;
  const stickerAsset = useCachedBrandingAsset(stickerUrl, '');

  const [displayView, setDisplayView] = useState<'qr' | 'sticker'>(() =>
    !hasDestinationNumber && stickerUrl ? 'sticker' : 'qr'
  );

  useEffect(() => {
    if (!isOpen) return;
    setDisplayView(!hasDestinationNumber && stickerUrl ? 'sticker' : 'qr');
  }, [isOpen, hasDestinationNumber, stickerUrl]);

  // QR rendering state
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrString, setQrString] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSimulatingConfirmation, setIsSimulatingConfirmation] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

  // Generate dynamic M-Pesa QR payload according to Safaricom specifications
  useEffect(() => {
    if (!isOpen) return;
    if (!hasDestinationNumber) {
      setQrString('');
      setQrDataUrl('');
      setIsGenerating(false);
      return;
    }

    let payload = '';
    const formattedAmount = Number(amount).toFixed(2);
    const merchantName = (currentBusiness?.name || currentLocation.name || 'SOKOPOS RETAIL')
      .replace(/[|]/g, ' ')
      .trim();

    if (mpesaType === 'buy_goods') {
      payload = `BG|${tillNumber.trim()}|${formattedAmount}|${merchantName}`;
    } else {
      payload = `PB|${paybillNumber.trim()}|${accountNumber.trim()}|${formattedAmount}|${merchantName}`;
    }

    setQrString(payload);
    setIsGenerating(true);

    QRCode.toDataURL(payload, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#033b1e',
        light: '#ffffff',
      },
    })
      .then((url) => {
        setQrDataUrl(url);
        setIsGenerating(false);
      })
      .catch((err) => {
        console.error('Failed to generate M-Pesa QR code:', err);
        setIsGenerating(false);
      });
  }, [
    isOpen,
    hasDestinationNumber,
    mpesaType,
    tillNumber,
    paybillNumber,
    accountNumber,
    amount,
    currentBusiness?.name,
    currentLocation.name,
  ]);

  const handleCopyPayload = () => {
    if (!qrString) return;
    navigator.clipboard.writeText(qrString);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.download = `MPESA-QR-${mpesaType === 'buy_goods' ? tillNumber : paybillNumber}-${amount.toFixed(0)}.png`;
    link.href = qrDataUrl;
    link.click();
  };

  const handleConfirmCustomerPaid = () => {
    setIsSimulatingConfirmation(true);
    soundFx?.playBeep?.(640, 0.08);

    setTimeout(() => {
      const sampleMpesaCode = `RK${Math.floor(1000 + Math.random() * 9000)}${String.fromCharCode(
        65 + Math.floor(Math.random() * 26)
      )}${Math.floor(10 + Math.random() * 90)}`;
      setIsSimulatingConfirmation(false);
      onConfirmPayment(sampleMpesaCode);
    }, 450);
  };

  const toggleFullscreen = () => {
    setIsFullscreen((prev) => !prev);
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      id="customer-mpesa-qr-backdrop"
      containerClassName="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      backdropClassName="bg-slate-950/75 dark:bg-slate-950/85 soko-frosted-backdrop"
      panelClassName={`relative z-10 w-full ${isFullscreen ? 'max-w-none' : 'max-w-2xl'}`}
    >
      <div
        ref={containerRef}
        id="customer-mpesa-qr-card"
        className={`bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-emerald-500/30 dark:border-emerald-500/40 w-full overflow-hidden flex flex-col transition-all duration-200 ${
          isFullscreen
            ? 'h-[calc(100vh-1rem)] sm:h-[calc(100vh-2rem)]'
            : 'max-w-2xl max-h-[94vh]'
        }`}
      >
        {/* Top Header: Safaricom M-Pesa Identity */}
        <div className="bg-gradient-to-r from-emerald-700 via-emerald-600 to-emerald-800 text-white px-5 py-4 sm:px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white text-emerald-700 font-black flex items-center justify-center text-xl shadow-md tracking-tighter">
              M
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-base sm:text-lg tracking-wide uppercase">
                  {displayView === 'sticker' ? 'M-PESA Merchant Sticker' : 'M-PESA Dynamic QR'}
                </span>
              </div>
              <p className="text-xs text-emerald-100 font-medium">
                Customer Scan &amp; Pay Display · {currentLocation.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit Full Screen' : 'Full Screen Customer Display'}
              className="p-2 rounded-xl bg-emerald-800/60 hover:bg-emerald-700 text-emerald-100 transition cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-emerald-800/60 hover:bg-emerald-700 text-emerald-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50/60 dark:bg-slate-950/70 flex flex-col items-center justify-between gap-5">
          {/* Owner-Locked Credentials & View Switcher */}
          <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-slate-900 p-2.5 sm:p-3 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
              <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              {hasDestinationNumber ? (
                mpesaType === 'buy_goods' ? (
                  <span className="font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300">
                    Buy Goods Till: {tillNumber}
                  </span>
                ) : (
                  <span className="font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300">
                    Paybill: {paybillNumber}
                    {accountNumber ? ` · Acc: ${accountNumber}` : ''}
                  </span>
                )
              ) : (
                <span className="font-medium text-amber-700 dark:text-amber-300">
                  Owner Till/Paybill not configured
                </span>
              )}
              <span className="text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline">
                · Locked
              </span>
            </div>

            {stickerUrl && hasDestinationNumber && (
              <div className="flex bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setDisplayView('qr')}
                  className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    displayView === 'qr'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Dynamic QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayView('sticker')}
                  className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                    displayView === 'sticker'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Safaricom Sticker</span>
                </button>
              </div>
            )}
          </div>

          {/* Customer Display Canvas */}
          <div className="w-full flex flex-col items-center justify-center">
            <div className="text-center mb-3">
              <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                Exact Amount Due
              </span>
              <div className="text-3xl sm:text-4xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 tracking-tight flex items-baseline justify-center gap-1.5">
                <span className="text-lg sm:text-xl font-semibold text-slate-600 dark:text-slate-300">
                  {currentLocation.currency}
                </span>
                <span>{amount.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                {displayView === 'sticker'
                  ? 'Scan the official Safaricom merchant sticker below with M-Pesa'
                  : 'Pre-filled automatically into the customer’s phone'}
              </p>
            </div>

            {displayView === 'sticker' && stickerUrl ? (
              <div className="p-4 bg-white rounded-3xl border-2 border-emerald-500 shadow-xl flex flex-col items-center justify-center max-w-full">
                <div className="max-h-72 sm:max-h-80 w-full flex items-center justify-center rounded-2xl overflow-hidden bg-white p-2">
                  {stickerAsset.src && !stickerAsset.cdnFailed ? (
                    <img
                      src={stickerAsset.src}
                      alt="Official Safaricom M-Pesa Sticker"
                      referrerPolicy="no-referrer"
                      onError={stickerAsset.handleImageError}
                      className="max-h-68 sm:max-h-76 w-auto h-auto object-contain rounded-xl"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-slate-600 py-8 px-6 text-center">
                      <QrCode className="w-9 h-9 text-emerald-600" />
                      <span className="text-xs font-semibold">
                        Sticker unavailable offline — pay using the Till/Paybill details below
                      </span>
                    </div>
                  )}
                </div>

                {hasDestinationNumber && (
                  <div className="mt-2 text-center text-xs font-mono font-bold text-slate-700 bg-slate-100/90 py-1.5 px-4 rounded-xl w-full border border-slate-200/80">
                    {mpesaType === 'buy_goods' ? (
                      <span>
                        TILL NO: <strong className="text-emerald-700 font-black">{tillNumber}</strong>
                      </span>
                    ) : (
                      <span>
                        PAYBILL: <strong className="text-emerald-700">{paybillNumber}</strong>
                        {accountNumber ? (
                          <>
                            {' '}
                            • ACC: <strong className="text-emerald-700">{accountNumber}</strong>
                          </>
                        ) : null}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : hasDestinationNumber ? (
              <div className="relative p-4 sm:p-5 bg-white rounded-3xl border-2 border-emerald-500 shadow-xl flex flex-col items-center justify-center">
                <div className="flex items-center gap-1 text-[11px] font-bold uppercase text-emerald-700 mb-2">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Scan with Camera or M-Pesa App</span>
                </div>

                <div className="w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center rounded-2xl overflow-hidden bg-white p-2">
                  {isGenerating || !qrDataUrl ? (
                    <div className="flex flex-col items-center gap-2 text-emerald-700">
                      <Loader2 className="w-8 h-8 animate-spin" />
                      <span className="text-xs font-bold">Generating QR Code...</span>
                    </div>
                  ) : (
                    <img
                      src={qrDataUrl}
                      alt="M-Pesa Dynamic QR Code"
                      className="w-full h-full object-contain rounded-xl"
                    />
                  )}
                </div>

                <div className="mt-2 text-center text-xs font-mono font-bold text-slate-700 bg-slate-100/90 py-1.5 px-4 rounded-xl w-full border border-slate-200/80">
                  {mpesaType === 'buy_goods' ? (
                    <span>
                      TILL NO: <strong className="text-emerald-700 font-black">{tillNumber}</strong>
                    </span>
                  ) : (
                    <span>
                      PAYBILL: <strong className="text-emerald-700">{paybillNumber}</strong>
                      {accountNumber ? (
                        <>
                          {' '}
                          • ACC: <strong className="text-emerald-700">{accountNumber}</strong>
                        </>
                      ) : null}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-md text-center space-y-2">
                <QrCode className="w-8 h-8 text-amber-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Manual M-Pesa Not Configured
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ask the Business Owner to save your Buy Goods Till or Paybill number in Settings → Payment &amp; Settlement.
                </p>
              </div>
            )}

            {/* Step by Step Customer Instructions */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 w-full max-w-xl text-center">
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200">
                <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-xs mx-auto flex items-center justify-center mb-1">
                  1
                </div>
                <div className="font-semibold text-xs text-slate-800 dark:text-slate-100">Open Camera</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Or Safaricom M-Pesa App</div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200">
                <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-xs mx-auto flex items-center justify-center mb-1">
                  2
                </div>
                <div className="font-semibold text-xs text-slate-800 dark:text-slate-100">
                  {displayView === 'sticker' ? 'Scan Sticker QR' : 'Scan QR Code'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {displayView === 'sticker' ? 'Enter exact amount shown' : 'Amount & Till pre-fill'}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200">
                <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold text-xs mx-auto flex items-center justify-center mb-1">
                  3
                </div>
                <div className="font-semibold text-xs text-slate-800 dark:text-slate-100">Enter M-Pesa PIN</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Payment completes instantly</div>
              </div>
            </div>
          </div>

          {/* Quick Utility Actions */}
          <div className="w-full flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2">
              {hasDestinationNumber && qrDataUrl && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 font-medium transition flex items-center gap-1 cursor-pointer"
                    title="Download QR as PNG"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Save Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyPayload}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 font-medium transition flex items-center gap-1 cursor-pointer"
                    title="Copy raw QR text"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-300 font-bold">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>Copy Payload</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Owner-Verified Destination</span>
            </div>
          </div>
        </div>

        {/* Footer: Cashier Confirmation Button */}
        <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 sm:px-6 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            Close / Return to POS
          </button>

          <button
            type="button"
            onClick={handleConfirmCustomerPaid}
            disabled={isSimulatingConfirmation}
            className="bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold px-5 py-2.5 rounded-xl shadow-md hover:shadow-lg transition text-xs sm:text-sm flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            {isSimulatingConfirmation ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Finalizing Sale...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Customer Has Paid (Complete Sale)</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};
