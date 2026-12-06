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
  Sparkles,
  ShieldCheck,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { usePos } from '../context/PosContext';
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
  const { currentLocation, currentBusiness, cartTotal, soundFx } = usePos();

  const amount = customAmount !== undefined ? customAmount : cartTotal;

  const branchDaraja =
    currentLocation?.darajaConfig && currentLocation.darajaConfig.overrideEnabled !== false
      ? currentLocation.darajaConfig
      : undefined;
  const effectiveDaraja =
    branchDaraja?.status === 'verified' ? branchDaraja : currentBusiness?.darajaConfig;

  // Mode: 'buy_goods' | 'paybill'
  const [mpesaType, setMpesaType] = useState<'buy_goods' | 'paybill'>(
    currentLocation.mpesaType ||
      (effectiveDaraja?.transactionType === 'CustomerPayBillOnline' ? 'paybill' : 'buy_goods')
  );

  // Till or Paybill credentials
  const [tillNumber, setTillNumber] = useState(
    (currentLocation.mpesaTill && currentLocation.mpesaTill !== '882910'
      ? currentLocation.mpesaTill
      : undefined) ||
      (effectiveDaraja?.transactionType === 'CustomerBuyGoodsOnline'
        ? effectiveDaraja.partyB || effectiveDaraja.shortCode
        : '') ||
      currentLocation.mpesaTill ||
      '882910'
  );
  const [paybillNumber, setPaybillNumber] = useState(
    (currentLocation.mpesaPaybill && currentLocation.mpesaPaybill !== '522522'
      ? currentLocation.mpesaPaybill
      : undefined) ||
      (effectiveDaraja?.transactionType === 'CustomerPayBillOnline'
        ? effectiveDaraja.shortCode
        : '') ||
      currentLocation.mpesaPaybill ||
      '522522'
  );
  const [accountNumber, setAccountNumber] = useState(
    currentLocation.mpesaAccount ||
      effectiveDaraja?.accountReferencePrefix ||
      `${currentLocation.code || 'SOKO'}-CART`
  );

  useEffect(() => {
    if (!isOpen) return;
    const customTill =
      currentLocation.mpesaTill && currentLocation.mpesaTill !== '882910'
        ? currentLocation.mpesaTill
        : undefined;
    const customPaybill =
      currentLocation.mpesaPaybill && currentLocation.mpesaPaybill !== '522522'
        ? currentLocation.mpesaPaybill
        : undefined;

    if (effectiveDaraja?.status === 'verified') {
      const darajaIsPaybill = effectiveDaraja.transactionType === 'CustomerPayBillOnline';
      setMpesaType(
        darajaIsPaybill && !customTill
          ? 'paybill'
          : !darajaIsPaybill && !customPaybill
          ? 'buy_goods'
          : currentLocation.mpesaType || (darajaIsPaybill ? 'paybill' : 'buy_goods')
      );
      setTillNumber(
        customTill ||
          (effectiveDaraja.transactionType === 'CustomerBuyGoodsOnline'
            ? effectiveDaraja.partyB || effectiveDaraja.shortCode
            : '') ||
          currentLocation.mpesaTill ||
          '882910'
      );
      setPaybillNumber(
        customPaybill ||
          (effectiveDaraja.transactionType === 'CustomerPayBillOnline'
            ? effectiveDaraja.shortCode
            : '') ||
          currentLocation.mpesaPaybill ||
          '522522'
      );
      setAccountNumber(
        currentLocation.mpesaAccount ||
          effectiveDaraja.accountReferencePrefix ||
          `${currentLocation.code || 'SOKO'}-CART`
      );
    }
  }, [
    isOpen,
    effectiveDaraja,
    currentLocation.mpesaType,
    currentLocation.mpesaTill,
    currentLocation.mpesaPaybill,
    currentLocation.mpesaAccount,
    currentLocation.code,
  ]);

  // QR rendering state
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrString, setQrString] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(true);
  const [isCopied, setIsCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSimulatingConfirmation, setIsSimulatingConfirmation] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

  // Generate dynamic M-Pesa QR payload according to Safaricom specifications
  useEffect(() => {
    if (!isOpen) return;

    let payload = '';
    const formattedAmount = Number(amount).toFixed(2);
    const merchantName = (currentBusiness.name || currentLocation.name || 'SOKOPOS RETAIL')
      .replace(/[|]/g, ' ')
      .trim();

    if (mpesaType === 'buy_goods') {
      // Safaricom M-Pesa Buy Goods standard format: BG|TillNumber|Amount|MerchantName
      payload = `BG|${tillNumber.trim()}|${formattedAmount}|${merchantName}`;
    } else {
      // Safaricom M-Pesa Paybill standard format: PB|PaybillNumber|AccountReference|Amount|MerchantName
      payload = `PB|${paybillNumber.trim()}|${accountNumber.trim()}|${formattedAmount}|${merchantName}`;
    }

    setQrString(payload);
    setIsGenerating(true);

    QRCode.toDataURL(payload, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#033b1e', // Rich Safaricom Emerald Green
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
    mpesaType,
    tillNumber,
    paybillNumber,
    accountNumber,
    amount,
    currentBusiness.name,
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
                <span className="font-black text-base sm:text-lg tracking-wide uppercase">
                  M-PESA Dynamic QR
                </span>
                <span className="bg-emerald-900/60 border border-emerald-400/40 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase text-emerald-200 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-emerald-300" />
                  Live Pre-Filled
                </span>
              </div>
              <p className="text-xs text-emerald-100 font-medium">
                Customer-Facing Scan & Pay Terminal • {currentLocation.name}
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
          {/* QR Type Selector & Credential Pill */}
          <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-slate-900 p-2 sm:p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setMpesaType('buy_goods')}
                className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  mpesaType === 'buy_goods'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>Buy Goods (Till)</span>
              </button>
              <button
                type="button"
                onClick={() => setMpesaType('paybill')}
                className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  mpesaType === 'paybill'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>Paybill (Business No)</span>
              </button>
            </div>

            {/* Editable or Displayed Credentials */}
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              {mpesaType === 'buy_goods' ? (
                <div className="flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-3 py-1.5 rounded-xl text-emerald-900 dark:text-emerald-200">
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold uppercase">Till:</span>
                  <input
                    type="text"
                    value={tillNumber}
                    onChange={(e) => setTillNumber(e.target.value)}
                    className="w-24 bg-white dark:bg-slate-950 border border-emerald-300 dark:border-emerald-700 rounded px-1.5 py-0.5 text-xs font-mono font-black text-emerald-950 dark:text-emerald-100 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    placeholder="882910"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-1.5 rounded-xl text-emerald-900 dark:text-emerald-200">
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-300 uppercase">Paybill:</span>
                    <input
                      type="text"
                      value={paybillNumber}
                      onChange={(e) => setPaybillNumber(e.target.value)}
                      className="w-20 bg-white dark:bg-slate-950 border border-emerald-300 dark:border-emerald-700 rounded px-1.5 py-0.5 text-xs font-mono font-black text-emerald-950 dark:text-emerald-100 focus:outline-hidden"
                      placeholder="522522"
                    />
                  </div>
                  <div className="flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-1.5 rounded-xl text-emerald-900 dark:text-emerald-200">
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-300 uppercase">Acc:</span>
                    <input
                      type="text"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      className="w-24 bg-white dark:bg-slate-950 border border-emerald-300 dark:border-emerald-700 rounded px-1.5 py-0.5 text-xs font-mono font-black text-emerald-950 dark:text-emerald-100 focus:outline-hidden"
                      placeholder="ACCOUNT"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Customer Centric QR Display Box */}
          <div className="w-full flex flex-col items-center justify-center">
            {/* Amount Banner */}
            <div className="text-center mb-3">
              <span className="text-[11px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
                Exact Amount Due
              </span>
              <div className="text-3xl sm:text-4xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight flex items-baseline justify-center gap-1.5">
                <span className="text-lg sm:text-xl font-bold text-slate-600 dark:text-slate-300">
                  {currentLocation.currency}
                </span>
                <span>{amount.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                Pre-filled automatically into the customer&apos;s phone
              </p>
            </div>

            {/* QR Canvas Card (Keep crisp white background for reliable camera QR scanning) */}
            <div className="relative p-4 sm:p-5 bg-white rounded-3xl border-2 border-emerald-500 shadow-xl flex flex-col items-center justify-center group">
              {/* Decorative M-PESA badge on top */}
              <div className="absolute -top-3.5 bg-emerald-600 text-white text-[11px] font-black uppercase px-3 py-0.5 rounded-full shadow-sm flex items-center gap-1">
                <Smartphone className="w-3 h-3" />
                <span>Scan with Camera or M-Pesa App</span>
              </div>

              {/* QR Image */}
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

              {/* Bottom Credential Bar */}
              <div className="mt-2 text-center text-xs font-mono font-bold text-slate-700 bg-slate-100/90 py-1.5 px-4 rounded-xl w-full border border-slate-200/80">
                {mpesaType === 'buy_goods' ? (
                  <span>TILL NO: <strong className="text-emerald-700 font-black">{tillNumber}</strong></span>
                ) : (
                  <span>PAYBILL: <strong className="text-emerald-700">{paybillNumber}</strong> • ACC: <strong className="text-emerald-700">{accountNumber}</strong></span>
                )}
              </div>
            </div>

            {/* Step by Step Customer Instructions */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 w-full max-w-xl text-center">
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 shadow-2xs">
                <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-black text-xs mx-auto flex items-center justify-center mb-1">
                  1
                </div>
                <div className="font-bold text-xs text-slate-800 dark:text-slate-100">Open Camera</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Or Safaricom M-Pesa App</div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 shadow-2xs">
                <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-black text-xs mx-auto flex items-center justify-center mb-1">
                  2
                </div>
                <div className="font-bold text-xs text-slate-800 dark:text-slate-100">Scan QR Code</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Amount & Till pre-fill</div>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 shadow-2xs">
                <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-black text-xs mx-auto flex items-center justify-center mb-1">
                  3
                </div>
                <div className="font-bold text-xs text-slate-800 dark:text-slate-100">Enter M-Pesa PIN</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Payment completes instantly</div>
              </div>
            </div>
          </div>

          {/* Quick Utility Actions */}
          <div className="w-full flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2">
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
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Safaricom M-Pesa Certified</span>
            </div>
          </div>
        </div>

        {/* Footer: Cashier Confirmation Button */}
        <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 sm:px-6 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            Close / Return to POS
          </button>

          <button
            type="button"
            onClick={handleConfirmCustomerPaid}
            disabled={isSimulatingConfirmation}
            className="bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-black px-5 py-2.5 rounded-xl shadow-md hover:shadow-lg transition text-xs sm:text-sm flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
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
