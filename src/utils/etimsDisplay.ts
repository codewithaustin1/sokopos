import {
  Business,
  BusinessTaxSettings,
  DigitaxCreditNoteData,
  DigitaxEtimsData,
  PricingTier,
} from '../types';
import { resolveBusinessEntitlements } from './subscriptionEntitlements';

/**
 * Returns whether the tenant's subscription type is eligible to enable and configure
 * KRA eTIMS receipt transmission (active Business or Premium plan, not suspended/expired).
 */
export function isTenantEtimsEligible(
  business?: Business | null,
  pricingTiers?: PricingTier[]
): boolean {
  if (!business) return false;
  return resolveBusinessEntitlements(business, pricingTiers).capabilities.etimsTransmission;
}

/**
 * Returns whether automated KRA eTIMS receipt relaying is enabled for a business.
 * Disabled by default (`autoTransmitEtims === true` required) and, when `business`
 * is provided, allowed only for eligible subscription types.
 */
export function isEtimsRelayEnabled(
  taxSettings?: BusinessTaxSettings | null,
  business?: Business | null,
  pricingTiers?: PricingTier[]
): boolean {
  const effectiveSettings = taxSettings ?? business?.taxSettings;
  if (effectiveSettings?.autoTransmitEtims !== true) return false;
  if (business !== undefined && !isTenantEtimsEligible(business, pricingTiers)) return false;
  return true;
}

/**
 * Returns whether KRA verification QR embedding is enabled for a business.
 */
export function isKraQrEnabled(
  taxSettings?: BusinessTaxSettings | null,
  business?: Business | null,
  pricingTiers?: PricingTier[]
): boolean {
  const effectiveSettings = taxSettings ?? business?.taxSettings;
  return (
    isEtimsRelayEnabled(effectiveSettings, business, pricingTiers) &&
    effectiveSettings?.generateKraQr !== false
  );
}

/**
 * True only when a sale receipt carries genuine KRA Control Unit verification proof.
 */
export function isTransactionEtimsVerified(etims?: DigitaxEtimsData | null): boolean {
  return Boolean(
    etims?.status === 'COMPLETED' &&
      (etims.isPartnerVerified ||
        etims.receiptSignature ||
        etims.cuInvoiceNumber !== undefined ||
        etims.etimsUrl)
  );
}

/**
 * True only when a refund credit note carries genuine KRA Control Unit verification proof.
 */
export function isCreditNoteEtimsVerified(
  cn?: Partial<
    Pick<
      DigitaxCreditNoteData,
      'status' | 'cuInvoiceNumber' | 'receiptSignature' | 'etimsUrl'
    >
  > | null
): boolean {
  return Boolean(
    cn?.status === 'COMPLETED' &&
      (cn.cuInvoiceNumber !== undefined || cn.receiptSignature || cn.etimsUrl)
  );
}

/**
 * Determines whether eTIMS verification/status UI should be shown on a sale receipt.
 * - Past genuinely KRA-verified receipts keep their verification info even when relaying is off.
 * - Unsubmitted, pending, failed, or new receipts omit eTIMS info when relaying is disabled.
 */
export function shouldShowSaleEtimsInfo(
  etims: DigitaxEtimsData | undefined | null,
  etimsRelayEnabled: boolean,
  isDemo = false
): boolean {
  if (isDemo) return false;
  if (isTransactionEtimsVerified(etims)) return true;
  return etimsRelayEnabled;
}

/**
 * Determines whether eTIMS verification/status UI should be shown on a refund credit note.
 * - Past genuinely KRA-verified credit notes keep their verification info even when relaying is off.
 * - Unsubmitted, pending, failed, or new credit notes omit eTIMS info when relaying is disabled.
 */
export function shouldShowCreditNoteEtimsInfo(
  cn: DigitaxCreditNoteData | undefined | null,
  etimsRelayEnabled: boolean,
  isDemo = false
): boolean {
  if (isDemo) return false;
  if (isCreditNoteEtimsVerified(cn)) return true;
  return etimsRelayEnabled;
}
