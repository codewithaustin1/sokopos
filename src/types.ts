import type { PricingTier } from './types/pricing';
import type {
  KraPinVerificationRecord,
  KraPinVerificationStatus,
} from './utils/kraPinVerification';

export type { KraPinVerificationRecord, KraPinVerificationStatus };

export type PaymentMethod = 'mpesa' | 'cash' | 'card' | 'split' | 'store_credit' | 'loyalty_points';

export interface CustomerCreditLedgerEntry {
  id: string;
  businessId?: string;
  customerId?: string;
  timestamp: string;
  type: 'sale_credit' | 'payment_received' | 'adjustment' | 'refund_credit';
  amount: number; // positive = credit added / payment received; negative = charged to credit tab
  balanceAfter: number;
  referenceId?: string; // transactionId or receiptNumber
  notes?: string;
  recordedByCashierId?: string;
  recordedByCashierName?: string;
}

export interface Customer {
  id: string;
  businessId: string;
  name: string;
  phone: string; // primary unique identifier (+254 7XX...)
  nameLower?: string; // lowercase trimmed name for fast indexed Firestore prefix queries
  phoneNormalized?: string; // canonical normalized phone key (e.g. 07XXXXXXXX)
  email?: string;
  address?: string;
  notes?: string;
  tags?: string[]; // e.g. ["VIP", "Wholesale", "Regular", "Credit Account"]
  loyaltyPoints: number; // loyalty points earned (e.g. 1 pt per KES 100 spent)
  storeCreditBalance: number; // Current balance (positive = store credit in customer's favor; negative = debt owed by customer)
  creditLimit: number; // Max debt allowed (e.g. 15,000 KES)
  isCreditAllowed: boolean; // Flag if customer is authorized to buy on store credit / "daftari"
  totalSpent: number; // Lifetime total spend in KES
  visitCount: number; // Total transactions
  firstVisitAt: string;
  lastVisitAt: string;
  kraPin?: string; // KRA Tax PIN for eTIMS customer invoices
  kraPinVerification?: KraPinVerificationRecord;
  ledger?: CustomerCreditLedgerEntry[];
  isAnonymized?: boolean; // True when personal identifiers were scrubbed under Kenya DPA 2019
  anonymizedAt?: string;
  anonymizedBy?: string;
  createdAt: string;
  updatedAt?: string;
  isPendingCloudSync?: boolean;
}

export type UserRole =
  | 'super_admin'
  | 'business_owner'
  | 'manager'
  | 'supervisor'
  | 'cashier'
  | 'inventory_clerk'
  | 'partner';

export type ReceiptLogoPosition =
  | 'top_center'
  | 'top_left'
  | 'top_right'
  | 'below_header'
  | 'bottom_center'
  | 'hidden';

export type ReceiptLogoSize = 'compact' | 'standard' | 'large';
export type ReceiptTextAlignment = 'left' | 'center' | 'right';

export interface BusinessHardwareSettings {
  autoPrintReceipt?: boolean;
  receiptFormat?: '80mm' | '58mm' | 'standard';
  printerType?: 'system' | 'bluetooth';
  bluetoothPrinterId?: string;
  bluetoothPrinterName?: string;
  printerHeaderNote?: string;
  printerFooterNote?: string;
  receiptHeaderAlignment?: ReceiptTextAlignment;
  receiptFooterAlignment?: ReceiptTextAlignment;
  receiptLogoPosition?: ReceiptLogoPosition;
  receiptLogoSize?: ReceiptLogoSize;
  showReceiptBranchAddress?: boolean;
  showReceiptTaxPin?: boolean;
  showReceiptBarcode?: boolean;
  updatedAt?: string;
}

export interface BusinessBrandingSettings {
  logoUrl?: string | null;
  r2ObjectKey?: string | null;
  /** @deprecated Legacy pre-R2 field; read-only fallback for unmigrated tenants, never persisted on new writes. */
  logoBase64?: string | null;
  logoFileName?: string;
  aspectRatio?: string;
  width?: number;
  height?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export type IndustrySolutionId = 'retail' | 'bars' | 'supermarkets' | 'pharmacies';

export type SectionMediaSlotId = `section_${string}`;

export type BrandingSlotId =
  | 'logo'
  | 'favicon'
  | 'hero'
  | 'partner_logo'
  | 'industry_retail'
  | 'industry_bars'
  | 'industry_supermarkets'
  | 'industry_pharmacies'
  | SectionMediaSlotId;

export interface SectionMediaEntry {
  url: string | null;
  name?: string;
  label?: string;
  r2ObjectKey?: string | null;
  width?: number;
  height?: number;
  format?: string;
  updatedAt?: string;
}

export interface BrandingSlotAsset {
  slotId: BrandingSlotId;
  assetUrl: string | null;
  r2ObjectKey?: string | null;
  assetName?: string;
  slotLabel?: string;
  width?: number;
  height?: number;
  format?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PartnerLogoEntry {
  id: string;
  name: string;
  logoUrl?: string;
  r2ObjectKey?: string | null;
  title?: string;
  quote?: string;
}

export interface PlatformSettings {
  id?: string;
  loginBgGraphic?: string | null;
  loginBgGraphicName?: string;
  loginBgGraphicR2Key?: string | null;
  platformLogo?: string | null;
  platformLogoName?: string;
  platformLogoR2Key?: string | null;
  platformFavicon?: string | null;
  platformFaviconName?: string;
  platformFaviconR2Key?: string | null;
  industryImages?: Partial<Record<IndustrySolutionId, { url: string | null; name?: string; r2ObjectKey?: string | null }>>;
  sectionMedia?: Record<string, SectionMediaEntry>;
  tiers?: PricingTier[];
  partners?: PartnerLogoEntry[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface PlatformPricingConfig {
  id: 'pricing_tiers';
  tiers: PricingTier[];
  updatedAt: string;
  updatedBy?: string;
}

export type RetailTheme = 'classic' | 'emerald' | 'amber' | 'burgundy' | 'industrial';

export type TaxScope = 'all' | 'category' | 'region';

export interface TaxRule {
  id: string;
  name: string; // e.g. "Standard 16% VAT", "Zero-Rated Food Staples", "Coast Free Trade Zone"
  code: string; // e.g. "A", "B", "C", "VAT-16", "ZERO", "EXEMPT"
  rate: number; // e.g. 0.16 for 16%, 0 for zero-rated, 0.08 for 8%
  scope: TaxScope;
  targetCategory?: string; // e.g. "Flour & Grains", "Fresh Produce"
  targetLocationId?: string; // e.g. "loc-cbd", "loc-westlands"
  isDefault?: boolean;
  isActive: boolean;
  itemClassCode?: string; // Optional KRA/DigiTax UNSPSC item_class_code default for matching items
  description?: string;
}

export type KraTaxTypeCode = 'A' | 'B' | 'C' | 'D' | 'E';
export type KraItemTypeCode = '1' | '2' | '3';

export interface BusinessTaxSettings {
  taxLabel: string; // "VAT", "GST", "Sales Tax"
  defaultTaxRate: number; // e.g. 0.16
  taxNumber: string; // Tax PIN / VAT Reg #
  pricingType: 'inclusive' | 'exclusive'; // Tax included in shelf price vs added at register
  enableDynamicCategoryTax: boolean;
  enableDynamicRegionalTax: boolean;
  rules: TaxRule[];
  digitaxEnvironment?: 'sandbox' | 'production';
  autoTransmitEtims?: boolean;
  generateKraQr?: boolean;
  digitaxBranchId?: string; // Default DigiTax OSCU branch_id (e.g. "00")
  digitaxHasApiKey?: boolean; // Masked indicator only — raw keys never leave server
  digitaxKeyMasked?: string; // e.g. "••••••••a1b2"
  digitaxKeyUpdatedAt?: string;
  digitaxCredentialMode?: 'tenant_key' | 'platform_fallback' | 'unconfigured';
  taxPinVerificationStatus?: 'verified' | 'mismatch' | 'unverified' | 'sandbox_placeholder';
  taxPinVerifiedAt?: string;
  taxPinVerifiedCuPin?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface TaxBreakdownEntry {
  code: string;
  name: string;
  rate: number;
  ratePercent: number;
  taxableAmount: number;
  taxAmount: number;
  grossAmount: number;
  itemCount: number;
  items?: Array<{
    productName: string;
    quantity: number;
    subtotal: number;
  }>;
}

export interface BusinessLoyaltySettings {
  enabled: boolean;
  spendPerPoint: number; // Cash sales amount required to earn 1 point (e.g. 100 in cash sales = 1 point)
  pointsPerCurrencyUnit: number; // Points equal to 1 shilling / currency unit (e.g. 10 points = 1 shilling)
  updatedAt?: string;
  updatedBy?: string;
}

export type BusinessPlanTier = 'free' | 'starter' | 'professional' | 'enterprise' | 'business' | 'premium';

export interface BusinessLegalConsent {
  termsAccepted: boolean;
  asIsWarrantyAcknowledged: boolean;
  operationalRisksAccepted: boolean;
  termsVersion: string;
  privacyPolicyVersion?: string;
  entityName: 'Sokoplus Horizon';
  acceptedAt: string;
  acceptedByUid?: string;
  acceptedByEmail: string;
  acceptedByName?: string;
}

export type DarajaEnvironment = 'sandbox' | 'production';
export type DarajaTransactionType = 'CustomerBuyGoodsOnline' | 'CustomerPayBillOnline';
export type DarajaConfigStatus = 'unconfigured' | 'verified' | 'error';
export type DarajaC2BResponseType = 'Completed' | 'Cancelled';
export type DarajaC2BStatus = 'available' | 'claimed';

export interface DarajaC2BReceipt {
  id: string;
  businessId: string;
  locationId?: string;
  shortCode: string;
  transactionType: string;
  transId: string;
  transAmount: number;
  transTime: string;
  receivedAt: string;
  billRefNumber?: string;
  invoiceNumber?: string;
  payerDisplayName?: string;
  payerPhoneMasked?: string;
  isSimulated?: boolean;
  source: 'daraja_webhook' | 'sandbox_simulator';
  status: DarajaC2BStatus;
  claimedAt?: string;
  claimedByCashierId?: string;
  claimedByCashierName?: string;
  claimedByTerminal?: string;
  claimedLocationId?: string;
  claimedTransactionId?: string;
  claimedReceiptNumber?: string;
}

export type ManualMpesaMode = 'buy_goods' | 'paybill';

export interface ManualMpesaConfig {
  enabled?: boolean;
  useBranchOverride?: boolean;
  mode: ManualMpesaMode;
  tillNumber: string;
  paybillNumber: string;
  accountNumber: string;
  stickerUrl?: string | null;
  stickerR2Key?: string | null;
  stickerFileName?: string;
  stickerWidth?: number;
  stickerHeight?: number;
  stickerAspectRatio?: string;
  inheritStoreSticker?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface DarajaMerchantConfig {
  status: DarajaConfigStatus;
  environment: DarajaEnvironment;
  transactionType: DarajaTransactionType;
  shortCode: string;
  partyB?: string;
  accountReferencePrefix?: string;
  consumerKeyMasked?: string;
  consumerSecretMasked?: string;
  passkeyMasked?: string;
  hasCredentials: boolean;
  overrideEnabled?: boolean;
  verifiedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  lastError?: string;
  c2bRegisteredAt?: string;
  c2bResponseType?: DarajaC2BResponseType;
  c2bValidationUrl?: string;
  c2bConfirmationUrl?: string;
  c2bLastError?: string;
}

export type PosStkProvider = 'daraja' | 'intasend';

export interface IntaSendMerchantConfig {
  status: DarajaConfigStatus;
  environment: DarajaEnvironment;
  secretKeyMasked?: string;
  publicKeyMasked?: string;
  webhookChallengeMasked?: string;
  hasCredentials: boolean;
  overrideEnabled?: boolean;
  verifiedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  lastError?: string;
}

export interface PosStkRoutingSettings {
  defaultProvider: PosStkProvider;
  allowCashierSwitch: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Business {
  id: string;
  name: string;
  code: string;
  ownerEmail: string; // Google Account email
  ownerName: string;
  createdAt: string;
  lastLoginAt?: string; // ISO timestamp of most recent login session
  plan: BusinessPlanTier;
  status: 'active' | 'suspended';
  currency: string;
  taxNumber: string;
  kraPinVerification?: KraPinVerificationRecord;
  phone?: string;
  hardwareSettings?: BusinessHardwareSettings;
  brandingSettings?: BusinessBrandingSettings;
  retailTheme?: RetailTheme;
  taxSettings?: BusinessTaxSettings;
  loyaltySettings?: BusinessLoyaltySettings;
  securitySettings?: BusinessSecuritySettings;
  shiftSummarySettings?: BusinessShiftSummarySettings;
  lowStockDigestSettings?: BusinessLowStockDigestSettings;
  legalConsent?: BusinessLegalConsent;
  rolePermissions?: import('./types/permissions').RolePermissionsMap;
  appointedDemoCashierId?: string; // Appointed cashier profile for public try-demo routing
  referredByAffiliateId?: string; // Referring affiliate ID (UID/doc ID) captured on signup
  referredByCode?: string; // Affiliate referral code captured on signup
  referredAt?: string; // ISO timestamp of referral attribution
  darajaConfig?: DarajaMerchantConfig;
  intasendConfig?: IntaSendMerchantConfig;
  posStkSettings?: PosStkRoutingSettings;
  manualMpesaSettings?: ManualMpesaConfig;
  subscription?: {
    status?: 'active' | 'expired' | 'trial' | 'grace_period';
    expiresAt?: string;
    licenseKey?: string;
    activatedAt?: string;
    plan?: BusinessPlanTier;
    planId?: string;
    billingCycle?: string;
    licenseType?: 'subscription' | 'perpetual';
    licensePaidAmount?: number;
    purchasedAddOns?: string[];
    addOnPaidTotal?: number;
    maintenanceExpiresAt?: string;
    maintenanceRenewalAmount?: number;
    isSimulatedPayment?: boolean;
    [key: string]: any;
  };
}

export interface BusinessSecuritySettings {
  twoFactorEnabled?: boolean;
  twoFactorMethod?: 'email_otp' | 'totp' | 'both';
  totpSecret?: string;
  totpEnabled?: boolean;
  totpEnrolledAt?: string;
  enforceForStaff?: boolean;
  targetEmail?: string;
  updatedAt?: string;
}

export interface BusinessShiftSummarySettings {
  autoEmailOnShiftClose?: boolean;
  dailyAutoEmailEnabled?: boolean;
  dailyEmailHour?: number; // 0-23 local store hour (e.g. 21 for 9:00 PM)
  timezone?: string; // IANA timezone e.g. 'Africa/Nairobi'
  recipientEmails?: string[];
  whatsappPhone?: string;
  includeTopItems?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BusinessLowStockDigestSettings {
  enabled?: boolean;
  dailyEmailHour?: number; // 0-23 local store hour (default 7 for 7:00 AM)
  timezone?: string; // IANA timezone e.g. 'Africa/Nairobi'
  recipientEmails?: string[];
  useOverrideThreshold?: boolean; // false = use each product's reorderPoint
  defaultThreshold?: number; // Fallback or uniform threshold across all SKUs
  includeOutOfStockOnly?: boolean; // true = only <= 0, false = all <= threshold
  sendOnlyWhenAlertsExist?: boolean; // default true
  maxItemsPerBranch?: number; // 5-100, default 25
  includeExpiringBatches?: boolean; // default true
  expiryWarningDays?: number; // 7-180 days, default 30
  expiryUrgentDays?: number; // 1-90 days, default 7
  updatedAt?: string;
  updatedBy?: string;
}

export type InventoryBatchStatus = 'active' | 'depleted' | 'quarantined' | 'written_off';
export type BatchExpirySeverity = 'expired' | 'urgent' | 'warning' | 'healthy';

export interface InventoryBatch {
  id: string;
  businessId: string;
  locationId: string;
  productId: string;
  productName: string;
  sku: string;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD
  quantity: number;
  initialQuantity: number;
  unitCost: number;
  supplierId?: string;
  supplierName?: string;
  sourceType: 'manual' | 'grn' | 'opening';
  referenceCode?: string;
  notes?: string;
  status: InventoryBatchStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ExpiryDigestBatchItem {
  batchId: string;
  productId: string;
  productName: string;
  sku: string;
  batchNumber: string;
  expiryDate: string;
  daysUntilExpiry: number;
  severity: BatchExpirySeverity;
  quantity: number;
  unitCost: number;
  atRiskValue: number;
  supplierName?: string;
}

export interface ExpiryDigestBranchSummary {
  locationId: string;
  locationName: string;
  locationCode?: string;
  expiredCount: number;
  urgentCount: number;
  warningCount: number;
  totalFlaggedCount: number;
  atRiskValue: number;
  truncatedCount: number;
  batches: ExpiryDigestBatchItem[];
}

export interface ExpiryDigestSummary {
  warningDays: number;
  urgentDays: number;
  totalExpiredCount: number;
  totalUrgentCount: number;
  totalWarningCount: number;
  totalFlaggedCount: number;
  totalAtRiskValue: number;
  branches: ExpiryDigestBranchSummary[];
}

export interface LowStockDigestItem {
  productId: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  currentStock: number;
  threshold: number;
  severity: 'out_of_stock' | 'low_stock';
  suggestedReorderQty: number;
  buyingPrice: number;
  estimatedRestockCost: number;
  supplierName?: string;
}

export interface LowStockDigestBranchSummary {
  locationId: string;
  locationName: string;
  locationCode?: string;
  outOfStockCount: number;
  lowStockCount: number;
  totalFlaggedCount: number;
  estimatedRestockCost: number;
  truncatedCount: number;
  items: LowStockDigestItem[];
}

export interface LowStockDigestSnapshot {
  businessName: string;
  dateKey: string;
  currency: string;
  totalActiveBranches: number;
  branchesWithAlerts: number;
  totalOutOfStockCount: number;
  totalLowStockCount: number;
  totalFlaggedCount: number;
  totalEstimatedRestockCost: number;
  thresholdMode: 'per_product' | 'uniform_override';
  defaultThreshold: number;
  includeOutOfStockOnly: boolean;
  branches: LowStockDigestBranchSummary[];
  expirySummary?: ExpiryDigestSummary;
}

export interface LowStockDigestDispatch {
  id: string;
  businessId: string;
  dateKey: string;
  triggerType: 'scheduled' | 'manual';
  channel: 'email';
  recipients: string[];
  status: 'sent' | 'failed' | 'skipped';
  subject?: string;
  totalActiveBranches: number;
  branchesWithAlerts: number;
  totalOutOfStockCount: number;
  totalLowStockCount: number;
  totalFlaggedCount: number;
  totalEstimatedRestockCost: number;
  totalExpiredBatchCount?: number;
  totalExpiringBatchCount?: number;
  totalExpiryAtRiskValue?: number;
  providerMessageId?: string;
  errorMessage?: string;
  dispatchedAt: string;
  dispatchedByName?: string;
}

export * from './types/pricing';
export * from './types/permissions';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  displayName?: string;
  initials: string;
  avatarUrl?: string;
  avatarR2Key?: string;
  avatarColor?: string;
  authProvider: 'google' | 'credentials' | 'firebase';
  role: UserRole;
  businessId: string | null; // null for platform super-admin
  businessName?: string;
  username?: string;
  pin?: string;
  assignedLocationId?: string;
  createdAt: string;
  // Firebase Auth Token & Session Information
  idToken?: string;
  firebaseUid?: string;
  tokenExpiresAt?: number;
  sessionStatus?: 'verified' | 'cached' | 'guest';
  isDemoSession?: boolean; // Strictly sandboxed demo session isolated from production
  // Partner & Hybrid account capabilities
  isPartner?: boolean;
  isPartnerOnly?: boolean;
  isBusinessOwner?: boolean;
}

export interface Location {
  id: string;
  businessId: string;
  name: string;
  code: string;
  city: string;
  address: string;
  phone: string;
  taxId: string;
  currency: string;
  isOnline: boolean;
  lastSynced: string;
  terminalName: string;
  isPendingCloudSync?: boolean;
  mpesaType?: 'buy_goods' | 'paybill';
  mpesaTill?: string;
  mpesaPaybill?: string;
  mpesaAccount?: string;
  digitaxBranchId?: string;
  digitaxEnvironment?: 'sandbox' | 'production';
  digitaxKraPin?: string;
  digitaxHasApiKey?: boolean;
  digitaxKeyMasked?: string;
  digitaxKeyUpdatedAt?: string;
  digitaxOverrideEnabled?: boolean;
  darajaConfig?: DarajaMerchantConfig;
  intasendConfig?: IntaSendMerchantConfig;
  posStkSettings?: PosStkRoutingSettings;
  manualMpesaSettings?: ManualMpesaConfig;
}

export interface Category {
  id: string;
  businessId: string;
  name: string;
  description?: string;
  color?: string;
  createdAt: string;
  isPendingCloudSync?: boolean;
}

export type SupplierPaymentTerms = 'cod' | 'net_7' | 'net_14' | 'net_30' | 'consignment' | 'prepaid';

export interface SupplierOrderRecord {
  id: string;
  poNumber: string;
  date: string;
  amount: number;
  status: 'received' | 'pending' | 'invoiced' | 'paid';
  itemCount: number;
  deliveryNoteRef?: string;
}

export interface Supplier {
  id: string;
  businessId: string;
  name: string; // Company / Trade Name (e.g. Unga Mills East Africa Ltd)
  contactPerson?: string; // Sales rep or account manager
  phone: string; // Contact phone (+254 7XX...)
  email?: string;
  category?: string; // Primary trade category (e.g. "Flour & Grains")
  address?: string; // Physical warehouse / street
  city?: string;
  kraPin?: string; // KRA PIN (e.g. P051234567X)
  kraPinVerification?: KraPinVerificationRecord;
  paymentTerms: SupplierPaymentTerms; // 'cod' | 'net_7' | 'net_14' | 'net_30' | 'consignment' | 'prepaid'
  bankName?: string;
  bankAccount?: string;
  mpesaPaybillOrTill?: string;
  leadTimeDays?: number; // Order fulfillment lead time in days
  notes?: string;
  status: 'active' | 'inactive';
  totalInvoiced?: number; // Total purchases to date in KES
  ordersCount?: number;
  lastDeliveryDate?: string;
  createdAt: string;
  updatedAt?: string;
  isPendingCloudSync?: boolean;
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  buyingPrice: number;
  sellingPrice: number;
  unit: string;
  taxRate: number; // e.g. 0.16 for 16%
  stockByLocation: Record<string, number>; // locationId -> count
  reorderPoint: number;
  trackExpiry?: boolean; // Optional per-product FEFO batch expiry tracking
  defaultShelfLifeDays?: number;
  description?: string;
  supplierId?: string | null; // Linked supplier reference
  supplierName?: string | null; // Denormalized supplier company name
  digitaxItemId?: string;
  etimsItemCode?: string;
  taxTypeCode?: KraTaxTypeCode;
  itemTypeCode?: KraItemTypeCode;
  itemClassCode?: string;
  packageUnitCode?: string;
  quantityUnitCode?: string;
  originNationCode?: string;
  insurable?: boolean;
  levies?: string[];
  digitaxSyncedAt?: string;
  digitaxSyncedEnv?: 'sandbox' | 'production';
  digitaxSyncedBranchId?: string;
  imageUrl?: string | null;
  imageR2Key?: string | null;
  imageUpdatedAt?: string | null;
  updatedAt?: string;
  isDeleted?: boolean;
  isPendingCloudSync?: boolean;
  nameLower?: string;
  skuLower?: string;
  barcodeNormalized?: string;
  searchTokens?: string[];
}

export interface CartItem {
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  unitPrice: number;
  quantity: number;
  discountPercent: number;
  discountAmount?: number; // Flat discount amount in currency
  discountType?: 'percentage' | 'flat';
  discountReason?: string;
  discountAuthorizedBy?: string;
  authorizingSupervisorId?: string;
  authorizingSupervisorName?: string;
  authorizingSupervisorRole?: string;
  performingOperatorId?: string;
  performingOperatorName?: string;
  unitCost?: number; // Snapshot of product.buyingPrice at time of sale
  taxRate: number;
  taxTypeCode?: KraTaxTypeCode;
  digitaxItemId?: string;
}

export interface HeldOrder {
  id: string;
  heldAt: string;
  cashierName: string;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  note?: string;
  items: CartItem[];
  total: number;
}

export interface RefundItem {
  productId: string;
  productName: string;
  sku: string;
  barcode?: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  taxTypeCode?: KraTaxTypeCode;
  refundUnitAmount: number;
  refundTotalAmount: number;
  restockToInventory: boolean;
  restockLocationId: string;
  reason: string;
}

export interface RefundRecord {
  id: string;
  refundNumber: string;
  transactionId: string;
  receiptNumber: string;
  timestamp: string;
  shiftId?: string;
  cashierId: string; // Performing operator
  cashierName: string; // Performing operator
  authorizingSupervisorId?: string; // Distinct audit field
  authorizingSupervisorName?: string; // Distinct audit field
  authorizingSupervisorRole?: string;
  isSupervisorOverride?: boolean;
  supervisorOverrideReason?: string;
  locationId: string;
  locationName: string;
  refundMethod: 'original' | 'cash' | 'mpesa' | 'card' | 'store_credit';
  refundReason: string;
  refundNote?: string;
  items: RefundItem[];
  subtotalRefund: number;
  taxRefund: number;
  totalRefund: number;
  customerName?: string;
  customerPhone?: string;
  etimsCreditNote?: DigitaxCreditNoteData;
}

export interface SplitPaymentTender {
  id: string;
  method: 'cash' | 'mpesa' | 'card' | 'store_credit' | 'loyalty_points';
  amount: number;
  cashTendered?: number;
  cashChange?: number;
  mpesaCode?: string;
  mpesaPhone?: string;
  mpesaType?: 'buy_goods' | 'paybill';
  cardLast4?: string;
  cardNetwork?: string;
  cardAuthCode?: string;
  loyaltyPointsRedeemed?: number;
  notes?: string;
}

export interface Transaction {
  id: string;
  businessId: string;
  shiftId?: string;
  receiptNumber: string;
  timestamp: string;
  locationId: string;
  locationName: string;
  terminalName: string;
  cashierId: string; // Performing operator
  cashierName: string; // Performing operator
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  loyaltyPointsEarned?: number;
  loyaltyPointsRedeemed?: number;
  customerPreviousPoints?: number;
  customerCurrentPoints?: number;
  storeCreditUsed?: number;
  newStoreCreditBalance?: number;
  authorizingSupervisorId?: string; // Distinct audit field if override occurred
  authorizingSupervisorName?: string; // Distinct audit field if override occurred
  overrideType?: 'discount' | 'refund' | 'void';
  items: CartItem[];
  subtotal: number;
  taxAmount: number;
  taxLabel?: string;
  taxBreakdown?: TaxBreakdownEntry[];
  pricingType?: 'inclusive' | 'exclusive';
  discountAmount: number;
  total: number;
  rawTotal?: number;
  roundingAmount?: number;
  paymentMethod: PaymentMethod;
  paymentDetails: {
    mpesaPhone?: string;
    mpesaCode?: string;
    cashTendered?: number;
    cashChange?: number;
    cardLast4?: string;
    cardNetwork?: string;
    cardAuthCode?: string;
    roundingDifference?: number;
    notes?: string;
    storeCreditUsed?: number;
    loyaltyPointsRedeemed?: number;
    paymentProvider?: 'paystack' | 'daraja' | 'intasend';
    paymentReference?: string;
    splitBreakdown?: SplitPaymentTender[];
  };
  status: 'completed' | 'refunded' | 'partially_refunded';
  refunds?: RefundRecord[];
  totalRefunded?: number;
  syncedToCloud: boolean;
  syncTimestamp?: string;
  etimsData?: DigitaxEtimsData;
  isReprint?: boolean;
  reprintedAt?: string;
}

export interface DigitaxEtimsData {
  saleId?: string;
  traderInvoiceNumber?: string;
  cuSerialNumber?: string; // KRA Control Unit Serial (e.g. KRARVS000000005)
  cuInvoiceNumber?: number | string; // KRA CU Invoice # (e.g. 1181464)
  receiptNumber?: number | string; // Fiscal Receipt #
  internalData?: string; // KRA Internal Security Hash
  receiptSignature?: string; // Certified KRA Cryptographic Signature
  etimsUrl?: string; // Direct KRA QR verification link
  offlineUrl?: string; // Digitax fallback offline verification link
  status?: 'PENDING' | 'COMPLETED' | 'FAILED';
  taxPin?: string; // Business KRA PIN
  customerTin?: string; // Buyer KRA PIN
  customerName?: string; // Buyer Name
  verifiedAt?: string;
  attemptCount?: number;
  lastAttemptAt?: string;
  lastError?: string;
  isPartnerVerified?: boolean;
  overrideReason?: string;
  overriddenByEmail?: string;
  overriddenAt?: string;
}

export interface DigitaxCreditNoteData {
  creditNoteId?: string;
  saleId?: string;
  originalTraderInvoiceNumber?: string;
  traderInvoiceNumber?: string;
  cuSerialNumber?: string;
  cuInvoiceNumber?: number | string;
  receiptNumber?: number | string;
  receiptSignature?: string;
  internalData?: string;
  etimsUrl?: string;
  offlineUrl?: string;
  reasonCode?: '01' | '02' | '03' | '04' | '05' | '06';
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  verifiedAt?: string;
  attemptCount?: number;
  lastAttemptAt?: string;
  lastError?: string;
  overrideReason?: string;
  overriddenByEmail?: string;
  overriddenAt?: string;
}

export interface Cashier {
  id: string;
  businessId: string;
  name: string;
  displayName?: string;
  initials: string;
  code: string;
  pin: string; // Stores cryptographic Bcrypt hash ($2b$10$...)
  username?: string;
  role: 'super_admin' | 'business_owner' | 'manager' | 'cashier' | 'supervisor' | 'inventory_clerk';
  avatarColor: string;
  avatarUrl?: string;
  avatarR2Key?: string;
  shiftStartedAt: string;
  assignedLocationId?: string;
  isPendingCloudSync?: boolean;
  canApplyDiscount?: boolean; // Permission to apply discounts without manager override
  maxDiscountPercent?: number; // Optional limit (e.g. max 15%)
  maxDiscountAmount?: number; // Optional flat limit (e.g. max KES 100)
  isAppointedDemo?: boolean; // Flag if appointed by super admin for public demo prefill
}

export interface SyncLogEvent {
  id: string;
  businessId: string;
  timestamp: string;
  locationId: string;
  locationName: string;
  type: 'sale_sync' | 'stock_adjustment' | 'branch_transfer' | 'catalog_sync' | 'heartbeat' | 'refund_sync';
  recordsAffected: number;
  status: 'success' | 'queued' | 'syncing';
  details: string;
}

export interface StockTransfer {
  id: string;
  businessId: string;
  timestamp: string;
  productId: string;
  productName: string;
  fromLocationId: string;
  toLocationId: string;
  quantity: number;
  initiatedBy: string;
  status: 'in_transit' | 'completed';
}

export interface SuperAdminAuditEntry {
  id: string;
  timestamp: string;
  adminEmail: string;
  businessId: string;
  businessName: string;
  action: 'create' | 'update' | 'delete' | 'switch_tenant' | 'provision_business' | 'reconcile' | 'retry' | 'override';
  recordType: 'product' | 'transaction' | 'user' | 'location' | 'business' | 'stock' | 'payment' | 'etims' | 'security';
  recordId: string;
  description: string;
  beforeValue: unknown;
  afterValue: unknown;
}

export interface DestructiveActionRequest {
  id: string;
  title: string;
  description: string;
  warningNote: string;
  recordType: string;
  recordId: string;
  businessId: string;
  onConfirm: () => void;
}

export interface StoreSalesBackup {
  id: string;
  businessId: string;
  businessName: string;
  createdAt: string;
  purgedByEmail: string;
  purgedByName: string;
  purgedByRole: string;
  transactionCount: number;
  grossSales: number;
  totalRefunded: number;
  netSales: number;
  currency: string;
  transactions: Transaction[];
  metadata?: {
    systemVersion?: string;
    reason?: string;
    timestamp?: number;
  };
  r2ObjectKey?: string;
  storageBackend?: 'r2' | 'firestore' | 'local';
}

export type ExpenseCategory =
  | 'supplies'
  | 'logistics'
  | 'meals'
  | 'utilities'
  | 'repairs'
  | 'inventory_cod'
  | 'other';

export interface ShiftExpense {
  id: string;
  shiftId: string;
  businessId: string;
  locationId: string;
  timestamp: string;
  amount: number;
  category: ExpenseCategory;
  description: string;
  payee: string;
  approvedBy: string;
  cashierId: string;
  cashierName: string;
  receiptRef?: string;
}

export interface CashDrop {
  id: string;
  shiftId: string;
  businessId: string;
  locationId: string;
  timestamp: string;
  amount: number;
  reason: string;
  cashierId: string;
  cashierName: string;
  authorizedBy: string;
  envelopeNumber?: string;
}

export interface ShiftSession {
  id: string;
  shiftNumber: string;
  businessId: string;
  locationId: string;
  locationName: string;
  terminalName: string;
  cashierId: string;
  cashierName: string;
  openedAt: string;
  openingFloat: number;
  openingFloatDenominations?: Record<string, number>;
  openingNotes?: string;
  status: 'open' | 'closed' | 'interrupted';
  interruptedAt?: string;
  interruptionReason?: 'timeout' | 'admin_action' | 'system_restart';
  interruptedByAdminEmail?: string;
  interruptionNote?: string;
  closedAt?: string;
  closedByCashierId?: string;
  closedByCashierName?: string;
  closingCountedCash?: number;
  closingDenominations?: Record<string, number>;
  expectedCash?: number;
  cashVariance?: number; // closingCountedCash - expectedCash (negative = short, positive = over)
  closingNotes?: string;
  handoverToCashierId?: string;
  handoverToCashierName?: string;
  cashDrops: CashDrop[];
  expenses: ShiftExpense[];
  cashSales: number;
  cashRefunds: number;
  mpesaSales: number;
  cardSales: number;
  totalSales: number;
  transactionCount: number;
  updatedAt?: string;
  isPendingCloudSync?: boolean;
}

export interface VoidRecord {
  id: string;
  timestamp: string;
  businessId: string;
  locationId: string;
  locationName: string;
  shiftId?: string;
  voidType: 'line_item' | 'cart_void';
  performingOperatorId: string;
  performingOperatorName: string;
  performingOperatorRole: string;
  authorizingSupervisorId?: string;
  authorizingSupervisorName?: string;
  authorizingSupervisorRole?: string;
  reason: string;
  items: Array<{
    productId: string;
    productName: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }>;
  totalVoidAmount: number;
}

export interface SupervisorOverrideAuditEntry {
  id: string;
  businessId: string;
  timestamp: string;
  locationId: string;
  locationName: string;
  shiftId?: string;
  overrideType: 'discount' | 'refund' | 'void';
  performingOperatorId: string;
  performingOperatorName: string;
  performingOperatorRole: string;
  authorizingSupervisorId: string;
  authorizingSupervisorName: string;
  authorizingSupervisorRole: string;
  transactionId?: string;
  receiptNumber?: string;
  refundNumber?: string;
  reason: string;
  details: {
    amount?: number;
    originalAmount?: number;
    discountPercent?: number;
    discountType?: 'percentage' | 'flat';
    productId?: string;
    productName?: string;
    items?: Array<{
      productId: string;
      productName: string;
      quantity: number;
      unitPrice: number;
    }>;
    notes?: string;
  };
}

export type AdminActivityCategory =
  | 'catalog'
  | 'inventory'
  | 'staff'
  | 'business_settings'
  | 'branch'
  | 'security'
  | 'data_management'
  | 'customer'
  | 'tenant'
  | 'system'
  | 'business_profile';

export interface AdminActivityEntry {
  id: string;
  businessId: string;
  businessName: string;
  timestamp: string;
  category: AdminActivityCategory;
  action: string;
  description: string;
  adminId: string;
  adminEmail: string;
  adminName: string;
  adminRole: string;
  recordType: string;
  recordId: string;
  beforeValue?: unknown;
  afterValue?: unknown;
  isAdministrative: true;
}

export type AffiliateAccountType = 'owner' | 'partner' | 'public_partner' | 'hybrid';

export interface AffiliateProfile {
  id: string;
  uid: string;
  email: string;
  name: string;
  code: string;
  accountType: AffiliateAccountType;
  mpesaPhone: string;
  commissionRate: number; // e.g. 0.20 for 20%
  totalEarnedKes: number;
  availableBalanceKes: number;
  paidOutKes: number;
  referralCount: number;
  activeStoreCount: number;
  status: 'active' | 'suspended';
  hasBusiness?: boolean;
  businessId?: string;
  businessName?: string;
  referredByAffiliateId?: string;
  referredByCode?: string;
  referredAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AffiliateReferral {
  id: string;
  affiliateId: string;
  affiliateUid: string;
  affiliateCode: string;
  referredUid: string;
  referredEmailMasked?: string;
  referredName?: string;
  businessId?: string;
  businessName?: string;
  signupType: 'store' | 'partner' | 'hybrid';
  planId?: string;
  status: 'pending_payment' | 'active_paid';
  attributedBy?: 'auto' | 'admin';
  createdAt: string;
  convertedAt?: string;
  updatedAt?: string;
}

export interface AffiliateAdminBusinessSummary {
  id: string;
  name: string;
  ownerEmail: string;
  ownerName: string;
  plan: BusinessPlanTier | string;
  createdAt: string;
  referredByAffiliateId?: string;
  referredByCode?: string;
  referredAt?: string;
}

export interface AffiliateCommission {
  id: string;
  affiliateId: string;
  affiliateUid: string;
  affiliateCode: string;
  businessId: string;
  businessName: string;
  planId: string;
  paymentReference: string;
  grossAmountKes: number;
  commissionRate: number;
  commissionAmountKes: number;
  isRenewal: boolean;
  status: 'approved' | 'pending' | 'reversed';
  createdAt: string;
}

export interface AffiliatePayout {
  id: string;
  affiliateId: string;
  affiliateUid: string;
  affiliateCode: string;
  affiliateName: string;
  mpesaPhone: string;
  amountKes: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  mpesaReceiptNumber?: string;
  notes?: string;
  reviewedBy?: string;
  requestedAt: string;
  reviewedAt?: string;
}

// ---------------------------------------------------------------------------
// Deeper Retail Operations: Purchase Orders, GRNs, Guided Stocktakes, Summaries
// ---------------------------------------------------------------------------
export type PurchaseOrderStatus =
  | 'draft'
  | 'sent'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderLineItem {
  productId: string;
  productName: string;
  sku: string;
  barcode?: string;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
  taxRate?: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  businessId: string;
  locationId: string;
  locationName: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  status: PurchaseOrderStatus;
  items: PurchaseOrderLineItem[];
  subtotal: number;
  taxTotal: number;
  totalAmount: number;
  expectedDeliveryDate?: string;
  notes?: string;
  grnIds: string[];
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  isPendingCloudSync?: boolean;
}

export interface GoodsReceivedNoteLineItem {
  productId: string;
  productName: string;
  sku: string;
  barcode?: string;
  receivedQty: number;
  unitCost: number;
  previousStock: number;
  newStock: number;
  previousBuyingPrice: number;
  newWeightedBuyingPrice: number;
  lineTotal: number;
}

export interface GoodsReceivedNote {
  id: string;
  businessId: string;
  locationId: string;
  locationName: string;
  grnNumber: string;
  purchaseOrderId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceRef?: string;
  receivedAt: string;
  receivedById: string;
  receivedByName: string;
  notes?: string;
  items: GoodsReceivedNoteLineItem[];
  totalReceivedQty: number;
  totalReceivedValue: number;
  createdAt: string;
}

export type StocktakeScope = 'full_branch' | 'full' | 'category' | 'supplier' | 'low_stock';
export type StocktakeStatus =
  | 'in_progress'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface StocktakeLineItem {
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  category: string;
  buyingPrice: number;
  countedQty: number | null;
  countedAt?: string;
  countedByName?: string;
  expectedQtyAtSubmit?: number;
  expectedQtyAtApproval?: number;
  varianceQty?: number;
  varianceValue?: number;
  lineNote?: string;
}

export interface StocktakeAudit {
  id: string;
  businessId: string;
  locationId: string;
  locationName: string;
  auditNumber: string;
  scope: StocktakeScope;
  scopeLabel?: string;
  categoryFilter?: string;
  supplierIdFilter?: string;
  notes?: string;
  blindCount: boolean;
  status: StocktakeStatus;
  items: StocktakeLineItem[];
  totalSkus: number;
  countedSkus: number;
  totalVarianceUnits?: number;
  totalVarianceValue?: number;
  createdById: string;
  createdByName: string;
  createdAt: string;
  submittedAt?: string;
  submittedById?: string;
  submittedByName?: string;
  reviewedById?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  updatedAt: string;
  isPendingCloudSync?: boolean;
}

export interface ShiftSummarySnapshot {
  businessName: string;
  locationName: string;
  dateKey: string;
  shiftNumber?: string;
  cashierName?: string;
  openingFloat: number;
  cashSales: number;
  cashRefunds: number;
  mpesaSales: number;
  cardSales: number;
  storeCreditSales?: number;
  loyaltySales?: number;
  totalDrops: number;
  totalExpenses: number;
  expectedCash: number;
  countedCash?: number;
  cashVariance?: number;
  totalSales: number;
  transactionCount: number;
  grnCount?: number;
  grnTotalCost?: number;
  stocktakeCount?: number;
  stocktakeVarianceValue?: number;
  topItems?: Array<{ productName: string; quantity: number; revenue: number }>;
}

export interface ShiftSummaryDispatch {
  id: string;
  businessId: string;
  locationId: string;
  locationName: string;
  dispatchType: 'shift_close' | 'daily_eod';
  dateKey: string;
  shiftId?: string;
  shiftNumber?: string;
  channel: 'email' | 'whatsapp';
  recipients: string[];
  status: 'sent' | 'failed' | 'skipped';
  subject?: string;
  summarySnapshot: ShiftSummarySnapshot;
  providerMessageId?: string;
  errorMessage?: string;
  dispatchedAt: string;
  dispatchedByName?: string;
}


