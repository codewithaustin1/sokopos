import { Transaction, Location } from '../types';
import { isTransactionEtimsVerified, isCreditNoteEtimsVerified } from './etimsDisplay';
import { maskPhoneNumber } from './privacyAndKraSecurity';
import { formatTaxBreakdownLabel, resolveDisplayKraTaxCode } from './taxResolver';

export function formatTransactionReceiptText(
  transaction: Transaction,
  location: Location,
  businessName?: string,
  businessTaxNumber?: string,
  options?: { etimsRelayEnabled?: boolean; headerNote?: string; footerNote?: string }
): string {
  const store = businessName || 'SokoPoS Retail';
  const currency = location.currency || 'KES';
  const dateStr = new Date(transaction.timestamp).toLocaleString();
  const taxId = businessTaxNumber || location.taxId;
  const headerLines = (options?.headerNote || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const buyerKraPin = transaction.etimsData?.customerTin?.trim() || '';
  const buyerLegalName =
    transaction.etimsData?.customerName?.trim() || transaction.customerName?.trim() || '';
  const isB2BTaxInvoice = Boolean(buyerKraPin);

  const lines: string[] = [
    `🧾 ${store.toUpperCase()}`,
    `${location.name}`,
    `${location.address}`,
    `Tel: ${location.phone} | PIN: ${taxId}`,
    ...headerLines,
    ...(isB2BTaxInvoice ? ['TAX INVOICE (B2B)'] : []),
    '----------------------------------------',
    `Receipt: ${transaction.receiptNumber}`,
    `Date: ${dateStr}`,
    `Cashier: ${transaction.cashierName}`,
    `Payment: ${
      transaction.paymentMethod === 'loyalty_points'
        ? 'LOYALTY POINTS'
        : transaction.paymentMethod === 'store_credit'
        ? 'STORE CREDIT'
        : transaction.paymentMethod.toUpperCase()
    }${
      transaction.paymentDetails.mpesaCode ? ` (${transaction.paymentDetails.mpesaCode})` : ''
    }${(() => {
      const cardParts = [
        transaction.paymentMethod === 'card' ||
        transaction.paymentDetails.cardLast4 ||
        transaction.paymentDetails.cardAuthCode
          ? transaction.paymentDetails.cardNetwork
          : undefined,
        transaction.paymentDetails.cardLast4 ? `*${transaction.paymentDetails.cardLast4}` : undefined,
        transaction.paymentDetails.cardAuthCode,
      ].filter(Boolean);
      return cardParts.length > 0 ? ` (${cardParts.join(' · ')})` : '';
    })()}`,
    ...(transaction.customerName || buyerLegalName || buyerKraPin
      ? [
          ...(buyerLegalName || transaction.customerName
            ? [`${isB2BTaxInvoice ? 'Buyer' : 'Customer'}: ${buyerLegalName || transaction.customerName}`]
            : []),
          ...(buyerKraPin ? [`Buyer KRA PIN: ${buyerKraPin}`] : []),
          ...(transaction.customerPhone
            ? [`Phone: ${maskPhoneNumber(transaction.customerPhone)}`]
            : []),
          ...(transaction.customerPreviousPoints !== undefined ||
          transaction.customerCurrentPoints !== undefined ||
          (transaction.loyaltyPointsEarned !== undefined && transaction.loyaltyPointsEarned > 0) ||
          (transaction.loyaltyPointsRedeemed !== undefined && transaction.loyaltyPointsRedeemed > 0)
            ? [
                `Previous Points: ${transaction.customerPreviousPoints ?? 0} pts`,
                ...(transaction.loyaltyPointsEarned && transaction.loyaltyPointsEarned > 0
                  ? [`Points Earned: +${transaction.loyaltyPointsEarned} pts`]
                  : []),
                ...(transaction.loyaltyPointsRedeemed && transaction.loyaltyPointsRedeemed > 0
                  ? [`Points Redeemed: -${transaction.loyaltyPointsRedeemed} pts`]
                  : []),
                `Current Points: ${
                  transaction.customerCurrentPoints !== undefined
                    ? transaction.customerCurrentPoints
                    : (transaction.customerPreviousPoints ?? 0) +
                      (transaction.loyaltyPointsEarned || 0) -
                      (transaction.loyaltyPointsRedeemed || 0)
                } pts`,
              ]
            : []),
        ]
      : []),
    '----------------------------------------',
    'ITEMS:',
  ];

  transaction.items.forEach((item) => {
    const discountedPrice =
      item.discountPercent > 0
        ? item.unitPrice * (1 - item.discountPercent / 100)
        : item.discountAmount
        ? Math.max(0, item.unitPrice - item.discountAmount / item.quantity)
        : item.unitPrice;
    const lineTotal = (discountedPrice * item.quantity).toFixed(2);
    lines.push(`• ${item.quantity}x ${item.productName} = ${currency} ${lineTotal}`);
  });

  lines.push('----------------------------------------');
  lines.push(`Subtotal: ${currency} ${transaction.subtotal.toFixed(2)}`);
  const taxMode = transaction.pricingType === 'exclusive' ? 'Exclusive' : 'Inclusive';
  const taxTitle = transaction.taxLabel || 'Tax';
  lines.push(`${taxTitle} (${taxMode}): ${currency} ${transaction.taxAmount.toFixed(2)}`);
  if (transaction.taxBreakdown && transaction.taxBreakdown.length > 0) {
    transaction.taxBreakdown.forEach((tb) => {
      const displayCode = resolveDisplayKraTaxCode({
        code: tb.code,
        rate: tb.rate,
        name: tb.name,
      });
      lines.push(` - [${displayCode}] ${formatTaxBreakdownLabel(tb.name, tb.ratePercent)}: ${currency} ${tb.taxAmount.toFixed(2)}`);
    });
  }

  if (transaction.roundingAmount && transaction.roundingAmount !== 0) {
    const sign = transaction.roundingAmount >= 0 ? '+' : '';
    lines.push(`Cash Rounding (Half-up): ${sign}${currency} ${transaction.roundingAmount.toFixed(2)}`);
  }

  lines.push(`TOTAL PAID: ${currency} ${transaction.total.toFixed(2)}`);

  if (transaction.paymentMethod === 'cash' && transaction.paymentDetails.cashTendered !== undefined) {
    lines.push(`Cash Tendered: ${currency} ${transaction.paymentDetails.cashTendered.toFixed(2)}`);
    lines.push(`Change: ${currency} ${(transaction.paymentDetails.cashChange ?? 0).toFixed(2)}`);
  }

  if (transaction.paymentMethod === 'split') {
    lines.push('SPLIT TENDER BREAKDOWN:');
    if (transaction.paymentDetails.splitBreakdown && transaction.paymentDetails.splitBreakdown.length > 0) {
      transaction.paymentDetails.splitBreakdown.forEach((b) => {
        const methodLabel =
          b.method === 'mpesa'
            ? 'M-Pesa'
            : b.method === 'store_credit'
            ? 'Store Credit'
            : b.method === 'loyalty_points'
            ? 'Loyalty Points'
            : b.method.toUpperCase();
        const cardParts =
          b.method === 'card' || b.cardLast4 || b.cardAuthCode
            ? [b.cardNetwork, b.cardLast4 ? `*${b.cardLast4}` : undefined, b.cardAuthCode].filter(Boolean)
            : [];
        const ref = b.mpesaCode
          ? ` (${b.mpesaCode})`
          : cardParts.length > 0
          ? ` (${cardParts.join(' · ')})`
          : b.loyaltyPointsRedeemed
          ? ` (-${b.loyaltyPointsRedeemed} pts)`
          : '';
        lines.push(` - ${methodLabel}${ref}: ${currency} ${b.amount.toFixed(2)}`);
      });
    }
    if ((transaction.paymentDetails.cashChange ?? 0) > 0) {
      lines.push(` - Cash Change Returned: ${currency} ${(transaction.paymentDetails.cashChange ?? 0).toFixed(2)}`);
    }
  }

  if (transaction.totalRefunded && transaction.totalRefunded > 0) {
    lines.push(`Refunded Amount: -${currency} ${transaction.totalRefunded.toFixed(2)}`);
  }

  lines.push('----------------------------------------');
  const etimsRelayEnabled = options?.etimsRelayEnabled !== false;
  const etims = transaction.etimsData;
  const isEtimsVerified = isTransactionEtimsVerified(etims);

  if (isEtimsVerified) {
    lines.push('KRA eTIMS FISCAL RECEIPT (VERIFIED)');
    if (etims?.cuSerialNumber) lines.push(`CU Serial: ${etims.cuSerialNumber}`);
    if (etims?.cuInvoiceNumber !== undefined) lines.push(`CU Invoice: ${etims.cuInvoiceNumber}`);
    if (etims?.receiptNumber !== undefined) lines.push(`Fiscal Receipt: ${etims.receiptNumber}`);
    if (etims?.receiptSignature) lines.push(`KRA Signature: ${etims.receiptSignature}`);
    if (etims?.etimsUrl || etims?.offlineUrl) {
      lines.push(`KRA Verify: ${etims.etimsUrl || etims.offlineUrl}`);
    }
    lines.push('Verified via Digitax Technologies (KRA Partner)');
  } else if (etimsRelayEnabled) {
    if (etims?.status === 'FAILED') {
      lines.push('KRA eTIMS: SYNC ATTENTION REQUIRED');
      lines.push(`Trader Invoice: ${etims?.traderInvoiceNumber || transaction.receiptNumber}`);
    } else {
      lines.push('KRA eTIMS: PENDING FISCALIZATION (Queued)');
      lines.push(`Trader Invoice: ${etims?.traderInvoiceNumber || transaction.receiptNumber}`);
    }
  }
  const footerLines = (options?.footerNote || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  footerLines.forEach((line) => lines.push(line));
  lines.push('Thank you for shopping with us! • Asante!');
  lines.push(
    isEtimsVerified || etimsRelayEnabled
      ? 'Powered by SokoPoS in partnership with Digitax'
      : 'Powered by SokoPoS'
  );

  return lines.join('\n');
}

export function formatRefundVoucherText(
  refund: {
    refundNumber: string;
    receiptNumber: string;
    timestamp: string;
    cashierName: string;
    refundMethod: string;
    refundReason: string;
    totalRefund: number;
    customerName?: string;
    customerPhone?: string;
    etimsCreditNote?: {
      status?: 'PENDING' | 'COMPLETED' | 'FAILED';
      cuSerialNumber?: string;
      cuInvoiceNumber?: number | string;
      receiptSignature?: string;
      etimsUrl?: string;
      offlineUrl?: string;
      reasonCode?: string;
    };
    items: Array<{
      productName: string;
      quantity: number;
      refundTotalAmount: number;
      restockToInventory: boolean;
      sku: string;
    }>;
  },
  location: Location,
  businessName?: string,
  businessTaxNumber?: string,
  options?: { etimsRelayEnabled?: boolean; headerNote?: string; footerNote?: string }
): string {
  const store = businessName || 'SokoPoS Retail';
  const currency = location.currency || 'KES';
  const dateStr = new Date(refund.timestamp).toLocaleString();
  const taxId = businessTaxNumber || location.taxId;
  const headerLines = (options?.headerNote || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const lines: string[] = [
    `🔄 ${store.toUpperCase()} - OFFICIAL CREDIT NOTE`,
    `${location.name}`,
    `${location.address}`,
    `Tel: ${location.phone} | PIN: ${taxId}`,
    ...headerLines,
    '----------------------------------------',
    `Credit Note: ${refund.refundNumber}`,
    `Original Sale: #${refund.receiptNumber}`,
    `Date: ${dateStr}`,
    `Cashier: ${refund.cashierName}`,
    `Refund Mode: ${refund.refundMethod.toUpperCase().replace('_', ' ')}`,
    `Reason: ${refund.refundReason}`,
  ];

  if (refund.customerName) {
    lines.push(
      `Customer: ${refund.customerName} ${
        refund.customerPhone ? `(${maskPhoneNumber(refund.customerPhone)})` : ''
      }`
    );
  }

  lines.push('----------------------------------------');
  lines.push('RETURNED ITEMS:');

  refund.items.forEach((it) => {
    lines.push(`• ${it.quantity}x ${it.productName} = -${currency} ${it.refundTotalAmount.toFixed(2)}`);
  });

  lines.push('----------------------------------------');
  lines.push(`TOTAL REFUNDED: -${currency} ${refund.totalRefund.toFixed(2)}`);
  lines.push('----------------------------------------');
  const etimsRelayEnabled = options?.etimsRelayEnabled !== false;
  const cn = refund.etimsCreditNote;
  const isCnVerified = isCreditNoteEtimsVerified(cn);
  if (isCnVerified && cn) {
    lines.push('KRA eTIMS CREDIT NOTE (VERIFIED)');
    if (cn.cuSerialNumber) lines.push(`CU Serial: ${cn.cuSerialNumber}`);
    if (cn.cuInvoiceNumber !== undefined) lines.push(`CU Credit Note: ${cn.cuInvoiceNumber}`);
    if (cn.reasonCode) lines.push(`KRA Reason Code: ${cn.reasonCode}`);
    if (cn.receiptSignature) lines.push(`KRA Signature: ${cn.receiptSignature}`);
    if (cn.etimsUrl || cn.offlineUrl) lines.push(`KRA Verify: ${cn.etimsUrl || cn.offlineUrl}`);
  } else if (etimsRelayEnabled) {
    if (cn?.status === 'FAILED') {
      lines.push('KRA CREDIT NOTE: SYNC ATTENTION REQUIRED');
    } else if (cn?.status === 'PENDING') {
      lines.push('KRA CREDIT NOTE: PENDING FISCALIZATION');
    }
  }
  const footerLines = (options?.footerNote || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  footerLines.forEach((line) => lines.push(line));
  lines.push('Customer copy');
  lines.push('Powered by Sokoplus Horizon');

  return lines.join('\n');
}

export function normalizePhoneNumber(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[^\d+]/g, '');
  if (!cleaned) return '';

  // If starts with 07 or 01, transform to 2547... or 2541...
  if (/^0[17]\d{8}$/.test(cleaned)) {
    return `254${cleaned.slice(1)}`;
  }
  // Strip leading +
  if (cleaned.startsWith('+')) {
    return cleaned.slice(1);
  }
  return cleaned;
}
