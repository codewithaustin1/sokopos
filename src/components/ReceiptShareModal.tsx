import React, { useState, useMemo } from 'react';
import {
  X,
  Share2,
  Copy,
  Check,
  Send,
  ExternalLink,
  Smartphone,
  Phone,
  FileText,
  AlertCircle,
  Download,
} from 'lucide-react';
import { Transaction, Location, BusinessHardwareSettings, RefundRecord } from '../types';
import { formatTransactionReceiptText, normalizePhoneNumber } from '../utils/receiptFormatter';
import { resolveReceiptCustomization } from '../utils/receiptLayout';
import { WhatsAppLogo, TelegramLogo, EmailOpenLogo, SmsBubbleLogo, InstagramLogo } from './ChannelLogos';
import { generateReceiptPdfAsync, ReceiptPaperFormat } from '../utils/receiptPdfGenerator';
import {
  copyUrlToClipboard,
  isLikelyStandaloneOrIos,
  openSafeExternalUrl,
} from '../utils/safeExternalLink';
import { ModalOverlay } from './common/MotionPrimitives';

interface ReceiptShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction?: Transaction;
  refund?: RefundRecord;
  originalTx?: Transaction;
  customText?: string;
  customTitle?: string;
  customSubtitle?: string;
  defaultPhone?: string;
  location: Location;
  businessName?: string;
  businessTaxNumber?: string;
  etimsRelayEnabled?: boolean;
  kraQrEnabled?: boolean;
  isDemoReceipt?: boolean;
  taxPinVerificationStatus?: string;
  taxLabel?: string;
  receiptFormat?: ReceiptPaperFormat;
  hardwareSettings?: BusinessHardwareSettings | null;
  logoImage?: { dataUrl: string; width: number; height: number } | null;
  qrCodeDataUrl?: string;
  showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

export const ReceiptShareModal: React.FC<ReceiptShareModalProps> = ({
  isOpen,
  onClose,
  transaction,
  refund,
  originalTx,
  customText,
  customTitle,
  customSubtitle,
  defaultPhone,
  location,
  businessName,
  businessTaxNumber,
  etimsRelayEnabled = false,
  kraQrEnabled = false,
  isDemoReceipt = false,
  taxPinVerificationStatus,
  taxLabel,
  receiptFormat,
  hardwareSettings,
  logoImage,
  qrCodeDataUrl,
  showToast,
}) => {
  // Pre-fill phone if available on payment details or defaultPhone
  const initialPhone = defaultPhone || transaction?.paymentDetails?.mpesaPhone || '';
  const [phoneNumber, setPhoneNumber] = useState(initialPhone);
  const [emailAddress, setEmailAddress] = useState('');
  const [copied, setCopied] = useState(false);
  const [pdfDownloaded, setPdfDownloaded] = useState(false);
  const [isSharingPdf, setIsSharingPdf] = useState(false);
  const [activeTab, setActiveTab] = useState<'channels' | 'preview'>('channels');

  const receiptLayout = useMemo(
    () => resolveReceiptCustomization(hardwareSettings),
    [hardwareSettings]
  );

  // Format digital receipt text
  const receiptText = useMemo(() => {
    if (customText) return customText;
    if (transaction) {
      return formatTransactionReceiptText(
        transaction,
        location,
        businessName,
        businessTaxNumber,
        {
          etimsRelayEnabled,
          headerNote: receiptLayout.headerNote,
          footerNote: receiptLayout.footerNote,
        }
      );
    }
    return '';
  }, [
    customText,
    transaction,
    location,
    businessName,
    businessTaxNumber,
    etimsRelayEnabled,
    receiptLayout.headerNote,
    receiptLayout.footerNote,
  ]);

  const receiptTitle = customTitle || (transaction ? `Receipt #${transaction.receiptNumber}` : 'Digital Receipt');
  const receiptSubtitle =
    customSubtitle ||
    (transaction
      ? `${location.currency} ${transaction.total.toFixed(2)}`
      : `${location.name}`);

  const cleanPhone = useMemo(() => {
    return normalizePhoneNumber(phoneNumber);
  }, [phoneNumber]);

  // Helper to generate the unified thermal PDF receipt / credit note
  const createPdfReceipt = async () => {
    return generateReceiptPdfAsync({
      transaction,
      refund,
      originalTx,
      location,
      businessName,
      businessTaxNumber,
      customTitle: receiptTitle,
      customSubtitle: receiptSubtitle,
      customText: customText || receiptText,
      etimsRelayEnabled,
      kraQrEnabled,
      isDemoReceipt,
      taxPinVerificationStatus,
      taxLabel,
      receiptFormat,
      hardwareSettings,
      logoImage,
      qrCodeDataUrl,
    });
  };

  // Helper to directly download the unified PDF receipt
  const handleDirectPdfDownload = async () => {
    try {
      const { fileName, url } = await createPdfReceipt();

      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 10000);

      setPdfDownloaded(true);
      setTimeout(() => setPdfDownloaded(false), 3000);
      showToast(`Official PDF receipt downloaded (${fileName})`, 'success');
    } catch (err) {
      console.error('PDF download error:', err);
      showToast('Failed to generate PDF receipt', 'error');
    }
  };

  // 1. Native OS Share Sheet (Shares PDF Document when supported)
  const canUseNativeShare = typeof navigator !== 'undefined' && !!navigator.share;

  const handleNativeShare = async () => {
    if (!navigator.share) {
      showToast('Native OS share not supported on this browser/device', 'info');
      return;
    }

    try {
      const { blob, fileName } = await createPdfReceipt();
      const pdfFile = new File([blob], fileName, { type: 'application/pdf' });

      if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: `${receiptTitle} - ${businessName || location.name}`,
          text: `Official sales receipt ${transaction?.receiptNumber || refund?.refundNumber || ''} from ${businessName || location.name}`,
        });
      } else {
        await navigator.share({
          title: `${receiptTitle} - ${businessName || location.name}`,
          text: receiptText,
        });
      }
      showToast('Receipt shared successfully', 'success');
      onClose();
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== 'AbortError') {
        console.warn('Native share error:', err);
        showToast('Share dialog closed', 'info');
      }
    }
  };

  // 2. WhatsApp (Shares the official receipt as a PDF document, never bare text)
  const handleWhatsAppShare = async () => {
    setIsSharingPdf(true);
    try {
      const { blob, fileName, url } = await createPdfReceipt();
      const pdfFile = new File([blob], fileName, { type: 'application/pdf' });

      // If mobile browser supports Web Share API with files (Android Chrome, iOS Safari)
      if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: fileName,
          text: `Official PDF Sales Receipt #${transaction?.receiptNumber || 'N/A'} from ${businessName || location.name}`,
        });
        showToast('Receipt PDF shared to WhatsApp!', 'success');
        return;
      }

      // Fallback for Desktop/Web where direct binary file injection via URL is not permitted by WhatsApp:
      // 1. Download the PDF directly so the user has the file
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      // 2. Open WhatsApp chat with clean document context (not bare line-item text)
      const store = businessName || location.name;
      const docMessage = `📄 *Official PDF Sales Receipt: ${fileName}*\n\nStore: ${store}\nReceipt: #${transaction?.receiptNumber || 'N/A'}\nTotal: ${receiptSubtitle}\n\n_The official PDF receipt has been downloaded and is ready to attach._`;
      const encodedMsg = encodeURIComponent(docMessage);
      const targetUrl = cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${encodedMsg}`
        : `https://wa.me/?text=${encodedMsg}`;

      const opened = openSafeExternalUrl(targetUrl);
      if (!opened || isLikelyStandaloneOrIos()) {
        const copiedLink = await copyUrlToClipboard(targetUrl);
        showToast(
          copiedLink
            ? `PDF downloaded (${fileName}). WhatsApp link copied in case your browser blocked opening the app.`
            : `PDF downloaded (${fileName}). Open WhatsApp to attach the receipt.`,
          'info'
        );
      } else {
        showToast(`PDF receipt downloaded (${fileName}). Opened WhatsApp ready to attach document.`, 'success');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      console.error('WhatsApp PDF share error:', err);
      showToast('Failed to share PDF receipt to WhatsApp', 'error');
    } finally {
      setIsSharingPdf(false);
    }
  };

  // 3. Instagram (Copies text to clipboard & opens Instagram Direct)
  const handleInstagramShare = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
    } catch (e) {
      console.warn('Clipboard write error:', e);
    }

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${receiptTitle} - ${businessName || location.name}`,
          text: receiptText,
        });
        showToast('Receipt shared via system menu (select Instagram)!', 'success');
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    const instagramInboxUrl = 'https://www.instagram.com/direct/inbox/';
    const opened = openSafeExternalUrl(instagramInboxUrl);
    if (!opened) {
      showToast('Receipt text copied! Open Instagram Direct to paste it.', 'info');
      return;
    }
    showToast('Receipt text copied! Opening Instagram Direct', 'success');
  };

  // 4. SMS (Direct Text Messaging via cellular SMS protocol)
  const handleSmsShare = () => {
    const encodedText = encodeURIComponent(receiptText);
    const smsUrl = cleanPhone ? `sms:${cleanPhone}?body=${encodedText}` : `sms:?body=${encodedText}`;

    window.location.href = smsUrl;
    showToast('Opened native messaging app for SMS', 'info');
  };

  // 5. Email (Direct email draft with complete receipt text)
  const handleEmailShare = () => {
    const store = businessName || location.name;
    const subject = encodeURIComponent(`Receipt: ${receiptTitle} - ${store}`);
    const body = encodeURIComponent(receiptText);
    const mailtoUrl = emailAddress
      ? `mailto:${encodeURIComponent(emailAddress)}?subject=${subject}&body=${body}`
      : `mailto:?subject=${subject}&body=${body}`;

    window.location.href = mailtoUrl;
    showToast('Opened default email client', 'info');
  };

  // 6. Telegram URL (rendered as a safe declarative external anchor)
  const telegramShareUrl = useMemo(
    () => `https://t.me/share/url?text=${encodeURIComponent(receiptText)}`,
    [receiptText]
  );

  // 7. Copy to Clipboard (Direct Text Format)
  const handleCopyClipboard = async () => {
    try {
      await navigator.clipboard.writeText(receiptText);
      setCopied(true);
      showToast('Receipt text copied to clipboard!', 'success');
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      console.warn('Copy error:', err);
      showToast('Failed to copy. Please copy from preview tab.', 'error');
    }
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onBackdropClick={onClose}
      id="receipt-share-modal"
      containerClassName="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-5"
      backdropClassName="bg-slate-950/65 dark:bg-slate-950/80 soko-frosted-backdrop"
      panelClassName="relative z-10 w-full max-w-lg"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden text-slate-800 dark:text-slate-100">
        {/* Modal Header */}
        <div className="px-5 py-4 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 rounded-xl">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm text-slate-900 dark:text-slate-100 leading-tight">
                Share Digital Document
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {receiptTitle} • {receiptSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            aria-label="Close Share Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Toggle */}
        <div className="px-5 pt-3 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('channels')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'channels'
                ? 'border-blue-600 text-blue-700 dark:text-blue-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Share2 className="w-4 h-4" />
            <span>Sharing Channels</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'preview'
                ? 'border-blue-600 text-blue-700 dark:text-blue-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Message Preview</span>
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {activeTab === 'channels' ? (
            <div className="space-y-4">
              {/* Optional Recipient Phone & Email Fields */}
              <div className="bg-slate-50 dark:bg-slate-950/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>Customer Contact Information</span>
                  </span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">(Optional)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
                      Phone Number (M-Pesa / SMS)
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={phoneNumber}
                        onChange={(e) => setPhoneNumber(e.target.value)}
                        placeholder="e.g. 0712 345 678"
                        className="w-full pl-8 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={emailAddress}
                      onChange={(e) => setEmailAddress(e.target.value)}
                      placeholder="customer@email.com"
                      className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {cleanPhone && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    Formatted for WhatsApp / Tel: +{cleanPhone}
                  </p>
                )}
              </div>

              {/* Primary Action Buttons Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                    Select Channel
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* WhatsApp */}
                  <button
                    type="button"
                    onClick={handleWhatsAppShare}
                    disabled={isSharingPdf}
                    className="p-3 bg-emerald-50/70 dark:bg-emerald-950/35 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/45 border border-emerald-300 dark:border-emerald-800/70 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs disabled:opacity-60"
                    title="Share official 80mm PDF sales receipt via WhatsApp"
                  >
                    <div className="flex items-center gap-2.5">
                      <WhatsAppLogo className="w-10 h-10" />
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-emerald-800 dark:group-hover:text-emerald-300 flex items-center gap-1.5">
                          <span>WhatsApp</span>
                          <span className="text-[9px] bg-emerald-600 text-white font-black px-1.5 py-0.2 rounded-full uppercase tracking-wider">
                            PDF
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {isSharingPdf ? 'Preparing PDF...' : cleanPhone ? `Direct PDF to +${cleanPhone}` : 'Send PDF document to contact'}
                        </div>
                      </div>
                    </div>
                    <ExternalLink className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  </button>

                  {/* Instagram */}
                  <button
                    type="button"
                    onClick={handleInstagramShare}
                    className="p-3 bg-fuchsia-50/70 dark:bg-fuchsia-950/35 hover:bg-fuchsia-100/80 dark:hover:bg-fuchsia-900/45 border border-fuchsia-300 dark:border-fuchsia-800/70 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs"
                    title="Share receipt to Instagram Direct Messages / Stories"
                  >
                    <div className="flex items-center gap-2.5">
                      <InstagramLogo className="w-10 h-10" />
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-fuchsia-800 dark:group-hover:text-fuchsia-300">
                          Instagram
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          Direct message / Stories
                        </div>
                      </div>
                    </div>
                    <ExternalLink className="w-4 h-4 text-fuchsia-600 dark:text-fuchsia-400 shrink-0" />
                  </button>

                  {/* SMS Message */}
                  <button
                    type="button"
                    onClick={handleSmsShare}
                    className="p-3 bg-sky-50/70 dark:bg-sky-950/35 hover:bg-sky-100/80 dark:hover:bg-sky-900/45 border border-sky-300 dark:border-sky-800/70 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs"
                    title="Send standard cellular text SMS"
                  >
                    <div className="flex items-center gap-2.5">
                      <SmsBubbleLogo className="w-10 h-10" />
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-sky-800 dark:group-hover:text-sky-300">
                          SMS Messaging
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {cleanPhone ? `Text to +${cleanPhone}` : 'Open default SMS app'}
                        </div>
                      </div>
                    </div>
                    <Send className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  </button>

                  {/* Email Receipt */}
                  <button
                    type="button"
                    onClick={handleEmailShare}
                    className="p-3 bg-blue-50/70 dark:bg-blue-950/35 hover:bg-blue-100/80 dark:hover:bg-blue-900/45 border border-blue-300 dark:border-blue-800/70 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs"
                    title="Draft email with receipt breakdown"
                  >
                    <div className="flex items-center gap-2.5">
                      <EmailOpenLogo className="w-10 h-10" />
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-blue-800 dark:group-hover:text-blue-300">
                          Email Receipt
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {emailAddress ? emailAddress : 'Open mail client (pre-filled)'}
                        </div>
                      </div>
                    </div>
                    <ExternalLink className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  </button>

                  {/* Native System Share Sheet */}
                  <button
                    type="button"
                    onClick={handleNativeShare}
                    className={`p-3 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs ${
                      canUseNativeShare
                        ? 'bg-purple-50/70 dark:bg-purple-950/35 hover:bg-purple-100/80 dark:hover:bg-purple-900/45 border border-purple-300 dark:border-purple-800/70'
                        : 'bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                    }`}
                    title={canUseNativeShare ? 'Open OS native sharing menu' : 'Native share not supported on this browser'}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-xs ${canUseNativeShare ? 'bg-gradient-to-br from-purple-500 to-indigo-600 text-white' : 'bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                        <Share2 className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-purple-800 dark:group-hover:text-purple-300">
                          Device Share Sheet
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {canUseNativeShare ? 'iOS / Android / Desktop Share' : 'Unavailable on browser'}
                        </div>
                      </div>
                    </div>
                    <Share2 className={`w-4 h-4 ${canUseNativeShare ? 'text-purple-600 dark:text-purple-400' : 'text-slate-400 dark:text-slate-500'} shrink-0`} />
                  </button>

                  {/* Telegram */}
                  <a
                    href={telegramShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => showToast('Opening Telegram share…', 'success')}
                    className="p-3 bg-cyan-50/70 dark:bg-cyan-950/35 hover:bg-cyan-100/80 dark:hover:bg-cyan-900/45 border border-cyan-300 dark:border-cyan-800/70 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs"
                    title="Send receipt to Telegram"
                  >
                    <div className="flex items-center gap-2.5">
                      <TelegramLogo className="w-10 h-10" />
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-cyan-800 dark:group-hover:text-cyan-300">
                          Telegram
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          Share to chat or contact
                        </div>
                      </div>
                    </div>
                    <ExternalLink className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  </a>

                  {/* Download PDF Receipt */}
                  <button
                    type="button"
                    onClick={handleDirectPdfDownload}
                    className="p-3 bg-rose-50/70 dark:bg-rose-950/35 hover:bg-rose-100/80 dark:hover:bg-rose-900/45 border border-rose-300 dark:border-rose-800/70 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs"
                    title="Download official 80mm POS PDF receipt"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-xs transition ${pdfDownloaded ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>
                        {pdfDownloaded ? <Check className="w-5 h-5" /> : <Download className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs group-hover:text-rose-800 dark:group-hover:text-rose-300 flex items-center gap-1.5">
                          <span>Download PDF</span>
                          <span className="text-[9px] bg-rose-200/80 dark:bg-rose-900/70 text-rose-900 dark:text-rose-200 px-1 py-0.2 rounded font-mono font-bold">80mm</span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {pdfDownloaded ? 'Downloaded to device!' : 'Save official PDF document'}
                        </div>
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  </button>

                  {/* Copy to Clipboard */}
                  <button
                    type="button"
                    onClick={handleCopyClipboard}
                    className="p-3 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-left transition flex items-center justify-between group cursor-pointer shadow-xs"
                    title="Copy formatted receipt text directly"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-xs transition ${copied ? 'bg-emerald-600 text-white' : 'bg-slate-800 dark:bg-slate-700 text-white'}`}>
                        {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-1.5">
                          <span>Copy Text Receipt</span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {copied ? 'Copied to Clipboard!' : 'Paste into any app'}
                        </div>
                      </div>
                    </div>
                    <Copy className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  </button>
                </div>
              </div>

              {/* Quick Info Box */}
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <p className="leading-snug">
                  Receipts contain complete itemized breakdowns, store tax registration (KRA PIN), cashier ID, and payment reference numbers for audit compliance.
                </p>
              </div>
            </div>
          ) : (
            /* Live Message Preview */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                  Formatted Digital Slip
                </span>
                <button
                  type="button"
                  onClick={handleCopyClipboard}
                  className="px-2.5 py-1 text-xs font-bold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Text'}</span>
                </button>
              </div>
              <pre className="p-3.5 bg-slate-900 dark:bg-slate-950 text-slate-100 rounded-xl font-mono text-[11px] leading-relaxed whitespace-pre-wrap select-all max-h-80 overflow-y-auto border border-slate-800">
                {receiptText}
              </pre>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={handleDirectPdfDownload}
            className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:text-rose-900 dark:hover:text-rose-300 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white font-bold text-xs rounded-xl transition cursor-pointer shadow-xs"
          >
            Done
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};
