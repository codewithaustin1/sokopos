import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode, useMemo, useRef } from 'react';
import { PartnerItem, DEFAULT_PARTNERS } from '../components/common/InfiniteMovingCards';
import {
  captureReferralCodeFromUrl,
  captureAndValidateReferralFromUrl,
  getCapturedReferralAttribution,
  getCapturedReferralCode,
  clearCapturedReferralCode,
  claimPendingReferral,
  recordReferralAttribution,
  fetchEmailOtpCapabilities,
  verifyPasswordOtpGrant,
} from '../lib/affiliateService';

const PWD_OTP_SESSION_PREFIX = 'sokopos_pwd_otp_verified:';

interface PasswordOtpSessionRecord {
  verified: true;
  uid?: string;
  authTime?: string;
  verifiedAt: number;
}

function normalizeAuthTimeKey(authTime?: string | number | null): string {
  if (authTime === undefined || authTime === null || authTime === '') return '';
  if (typeof authTime === 'number' && Number.isFinite(authTime)) {
    return String(authTime > 1e12 ? Math.floor(authTime / 1000) : Math.floor(authTime));
  }
  const str = String(authTime).trim();
  if (!str) return '';
  const parsed = Date.parse(str);
  if (Number.isFinite(parsed)) {
    return String(Math.floor(parsed / 1000));
  }
  return str;
}

function markPasswordOtpSessionVerified(
  email: string,
  session?: { uid?: string; authTime?: string | number | null }
): void {
  try {
    if (typeof window === 'undefined' || !email) return;
    const key = `${PWD_OTP_SESSION_PREFIX}${email.trim().toLowerCase()}`;
    const record: PasswordOtpSessionRecord = {
      verified: true,
      uid: session?.uid ? String(session.uid) : undefined,
      authTime: normalizeAuthTimeKey(session?.authTime) || undefined,
      verifiedAt: Date.now(),
    };
    localStorage.setItem(key, JSON.stringify(record));
    // Remove legacy sessionStorage entry so authTime-bound localStorage is authoritative
    try {
      sessionStorage.removeItem(key);
    } catch {
      // ignore storage errors
    }
  } catch {
    // ignore storage errors
  }
}

function hasPasswordOtpSessionVerified(
  email: string,
  session?: { uid?: string; authTime?: string | number | null }
): boolean {
  try {
    if (typeof window === 'undefined' || !email) return false;
    const key = `${PWD_OTP_SESSION_PREFIX}${email.trim().toLowerCase()}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      if (raw === 'true') {
        return true;
      }
      const parsed = JSON.parse(raw) as Partial<PasswordOtpSessionRecord> | null;
      if (!parsed || parsed.verified !== true) return false;
      if (session?.uid && parsed.uid && session.uid !== parsed.uid) {
        return false;
      }
      const incomingAuthTime = normalizeAuthTimeKey(session?.authTime);
      const storedAuthTime = normalizeAuthTimeKey(parsed.authTime);
      if (storedAuthTime && incomingAuthTime && storedAuthTime !== incomingAuthTime) {
        return false;
      }
      return true;
    }
    // Backward-compatibility check for mid-session tabs created before localStorage persistence
    return sessionStorage.getItem(key) === 'true';
  } catch {
    // ignore storage errors
  }
  return false;
}

function clearAllPasswordOtpSessionMarkers(preserveEmail?: string): void {
  try {
    if (typeof window === 'undefined') return;
    const preserveKey = preserveEmail
      ? `${PWD_OTP_SESSION_PREFIX}${preserveEmail.trim().toLowerCase()}`
      : null;

    const lsKeysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PWD_OTP_SESSION_PREFIX) && k !== preserveKey) {
        lsKeysToRemove.push(k);
      }
    }
    lsKeysToRemove.forEach((k) => localStorage.removeItem(k));

    const ssKeysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(PWD_OTP_SESSION_PREFIX) && k !== preserveKey) {
        ssKeysToRemove.push(k);
      }
    }
    ssKeysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}
import { trackPlatformEvent } from '../lib/telemetryService';
import { resolveApiUrl } from '../lib/apiConfig';
import {
  AuthUser,
  Business,
  BusinessBrandingSettings,
  BusinessLegalConsent,
  CartItem,
  HeldOrder,
  Cashier,
  Category,
  DestructiveActionRequest,
  Location,
  PaymentMethod,
  Product,
  RefundItem,
  RefundRecord,
  SuperAdminAuditEntry,
  SyncLogEvent,
  Transaction,
  UserRole,
  StoreSalesBackup,
  RetailTheme,
  ShiftSession,
  ShiftExpense,
  CashDrop,
  ExpenseCategory,
  VoidRecord,
  SupervisorOverrideAuditEntry,
  AdminActivityEntry,
  AdminActivityCategory,
  BusinessLoyaltySettings,
  Customer,
  CustomerCreditLedgerEntry,
  SplitPaymentTender,
  Supplier,
  PricingTier,
  BusinessPlanTier,
  DEFAULT_PRICING_TIERS,
  PendingCheckoutIntent,
  BillingCycle,
  AddOnCapabilityKey,
  DigitaxEtimsData,
  DigitaxCreditNoteData,
  PermissionKey,
  RolePermissionsMap,
  ConfigurableStaffRole,
  DEFAULT_ROLE_PERMISSIONS,
  IndustrySolutionId,
  BrandingSlotId,
  SectionMediaSlotId,
  SectionMediaEntry,
  DarajaC2BReceipt,
  BusinessShiftSummarySettings,
  BusinessLowStockDigestSettings,
  InventoryBatch,
  InventoryBatchStatus,
  PurchaseOrder,
  PurchaseOrderLineItem,
  PurchaseOrderStatus,
  GoodsReceivedNote,
  GoodsReceivedNoteLineItem,
  StocktakeAudit,
  StocktakeLineItem,
  StocktakeScope,
  ShiftSummaryDispatch,
  ShiftSummarySnapshot,
  ManualMpesaConfig,
} from '../types';
import {
  resolveEffectiveManualMpesa,
  ResolvedManualMpesaConfig,
  sanitizeManualMpesaForFirestore,
} from '../utils/manualMpesaConfig';
import { normalizePricingTiersArray } from '../types/pricing';
import { digitaxService, DigitaxApiError } from '../services/digitaxService';
import { bluetoothPrinterService } from '../services/bluetoothPrinterService';
import type { ScannerBurstMetadata } from '../utils/backgroundScanner';
import {
  resolveDynamicTaxRate,
  calculateCartTaxBreakdown,
  TaxBreakdownEntry,
} from '../utils/taxResolver';
import {
  formatTraderInvoiceNumber,
  deriveKraCreditNoteReasonCode,
  normalizeKraItemClassCode,
  normalizeKraItemTypeCode,
  normalizeOriginNationCode,
  resolveKraTaxTypeCode,
  resolvePreservedProductItemClassCode,
  roundCurrency2,
  sanitizeKraPinForFirestore,
} from '../utils/etimsFiscalMapper';
import { isEtimsRelayEnabled, isTenantEtimsEligible } from '../utils/etimsDisplay';
import { buildShiftSummarySnapshotFromShift } from '../utils/shiftSummaryFormatter';
import {
  receiveGrnOnServer,
  reviewStocktakeAuditOnServer,
  sendShiftSummaryEmailOnServer,
  fetchShiftSummaryHistoryFromServer,
  notifyLowStockDigestSettingsUpdated,
} from '../lib/retailOpsService';
import {
  fetchInventoryBatchesFromFirestore,
  upsertInventoryBatchInFirestore,
  updateInventoryBatchInFirestore,
  commitBatchQuantityUpdatesInFirestore,
  deleteInventoryBatchFromFirestore,
} from '../lib/inventoryBatchService';
import {
  computeFefoDeductions,
  getTodayDateKey,
} from '../utils/batchExpiryEngine';
import {
  ANONYMIZED_CUSTOMER_NAME,
  buildAnonymizedPhoneToken,
  clampStringField,
  isCustomerAnonymized,
  maskPhoneNumber,
  redactPiiForLogs,
  redactPiiInText,
  validateKraPinStrict,
} from '../utils/privacyAndKraSecurity';
import { applyKraPinResetOnEdit } from '../utils/kraPinVerification';
import { withNormalizedCustomerSearchFields } from '../lib/customerSearchUtils';
import {
  searchCustomersOnServer,
  type ServerCustomerSearchResponse,
} from '../lib/posServerApi';
import { normalizePathname, resolveLegacyHashToPath } from '../utils/seoConfig';
import {
  BUILTIN_SECTION_SLOT_IDS,
  isValidSectionSlotId,
  normalizeCustomSectionSlug,
} from '../config/landingSectionRegistry';
import {
  INITIAL_BUSINESSES,
  INITIAL_DEMO_BUSINESS,
  INITIAL_CATEGORIES,
  INITIAL_LOCATIONS,
  INITIAL_PRODUCTS,
  INITIAL_SUPER_ADMIN_AUDIT_LOGS,
  INITIAL_SUPER_ADMIN_USER,
  INITIAL_SYNC_LOGS,
  INITIAL_SYSTEM_USERS,
  INITIAL_TRANSACTIONS,
  INITIAL_SHIFTS,
  INITIAL_CUSTOMERS,
  INITIAL_SUPPLIERS,
  DEFAULT_LOYALTY_SETTINGS,
  PLATFORM_SUPPORT_EMAIL,
  DEFAULT_APPOINTED_DEMO_CASHIER_ID,
} from '../data/initialData';
import {
  clearCachedSuperAdminSession,
  isVerifiedSuperAdminEmail,
  isVerifiedSuperAdminForUid,
  verifySuperAdminSessionWithServer,
} from '../lib/superAdminSession';
import { LEGAL_ENTITY, hasValidBusinessLegalConsent } from '../data/legalContent';
import { soundFx } from '../utils/audio';
import { Haptics } from '../utils/haptics';
import { calculatePaymentGuardrails } from '../utils/cashRounding';
import { safeConfetti } from '../utils/confetti';
import { ToastItem } from '../components/common/ToastContainer';
import {
  auth,
  googleProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  signInWithCustomToken,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  testFirebaseConnection,
  FirebaseUser,
} from '../lib/firebase';
import {
  saveProductToFirestore,
  batchSaveProductsToFirestore,
  batchUpdateProductsInFirestore,
  batchDeleteProductsFromFirestore,
  getTenantCategoriesFromFirestore,
  saveLocationToFirestore,
  saveCashierToFirestore,
  getTenantCashiersFromFirestore,
  savePurgedSalesBackupToFirestore,
  purgeTenantTransactionsFromFirestore,
  saveBusinessToFirestore,
  updateBusinessInFirestore,
  saveBusinessLegalConsentToFirestore,
  ensureBusinessDocInFirestore,
  deleteBusinessFromFirestore,
  purgeTenantAllDataFromFirestore,
  getBusinessesDirectoryFromFirestore,
  getBusinessByIdFromFirestore,
  getBusinessesByOwnerEmailFromFirestore,
  resolveBusinessUniquenessConflicts,
  deleteBusinessConflictsFromFirestore,
  getUserProfileFromFirestore,
  saveUserProfileToFirestore,
  UserProfileDoc,
  getFreshTenantProductsFromFirestore,
  getTenantProductsPageFromFirestore,
  lookupTenantProductByCodeFromFirestore,
  searchTenantProductsFromFirestore,
  ProductPageResult,
  getTenantTransactionsRangeFromFirestore,
  getTenantTransactionsPageFromFirestore,
  streamTenantTransactionsForExport,
  findTenantTransactionInCloud,
  TransactionPageQueryOptions,
  TransactionPageResult,
  flushPendingDocsBatch,
  isDemoBusinessId,
  isCurrentUserSuperAdmin,
  seedInitialTenantDataToFirestore,
  getPlatformSettingsFromFirestore,
  normalizePartnerLogosArray,
  saveBrandingSlotToFirestore,
  savePartnerLogosToFirestore,
  clearAllBrandingSlotsInFirestore,
  deleteSectionSlotInCloud,
  getPricingTiersFromFirestore,
  savePricingTiersToFirestore,
  getTenantCustomersFromFirestore,
  getTenantSuppliersFromFirestore,
  subscribeToPaymentRecord,
  PaymentRecordSnapshot,
  getTenantAnalyticsRollupsFromFirestore,
  upsertAnalyticsDailyRollupsBatch,
  deleteAnalyticsDailyRollupsBatch,
  getTenantAnalyticsTargetsFromFirestore,
  getTenantAnalyticsSavedViewsFromFirestore,
  flushOutboxMutationToFirestore,
  isFirestoreQuotaCooldownActive,
  getFirestoreQuotaCooldownUntilMs,
  clearFirestoreQuotaCooldown,
  subscribeFirestoreQuotaState,
  OutboxDispatchResult,
  registerTenantPermissionSelfHeal,
  getPurchaseOrdersFromFirestore,
  savePurchaseOrderToFirestore,
  deletePurchaseOrderFromFirestore,
  getGoodsReceivedNotesFromFirestore,
  getStocktakeAuditsFromFirestore,
  saveStocktakeAuditToFirestore,
  getShiftSummaryDispatchesFromFirestore,
} from '../lib/firestoreService';
import {
  buildTenantAuditEntryFromAdmin,
  buildTenantAuditEntryFromOverride,
  enqueueTenantAuditLog,
} from '../lib/tenantAuditService';
import {
  buildStockMovementEntry,
  enqueueStockMovements,
} from '../lib/stockMovementService';
import {
  BUNDLED_STATIC_FAVICON_PATH,
  BrandingSlotDiagnosticResult,
  R2StorageHealthResult,
  checkR2StorageHealth,
  clearAllBrandingAssetCaches,
  compactTenantBiRollupsToR2,
  deleteR2Object,
  evictBrandingAssetCache,
  evictProductPhotoCache,
  extractR2KeyFromUrl,
  fetchSingleSalesBackupFromR2,
  fetchTenantBiArchiveFromR2,
  fetchTenantSalesBackupIndexFromR2,
  industryIdToSlotId,
  isCdnHttpsUrl,
  isLegacyDataUri,
  isValidProductR2Key,
  readCachedBrandingUrlMap,
  readCachedMpesaSticker,
  readCachedTenantLogo,
  resolveBrandingAssetForDisplay,
  sanitizeBrandingUrlForRead,
  uploadManualMpesaStickerToR2,
  uploadPlatformSlotToR2,
  uploadSalesBackupToR2,
  uploadTenantLogoToR2,
  verifyBrandingSlotHealth,
  warmBrandingAssetCache,
  writeCachedBrandingSlot,
  writeCachedMpesaSticker,
  writeCachedTenantLogo,
} from '../lib/r2StorageService';
import {
  AnalyticsDailyRollup,
  AnalyticsTarget,
  AnalyticsSavedView,
  BiChartMetric,
  BiFocusTab,
  TimeRangePreset,
} from '../types/reporting';
import {
  OutboxMutationEntry,
  OutboxCollectionName,
  OutboxOperation,
  OpfsSnapshotManifest,
  StorageQuotaTelemetry,
} from '../types/storage';
import {
  hydrateTerminalDatabase,
  syncNormalizedStoreRecords,
  getPersistedShiftsForBusiness,
  syncShiftsForBusiness,
  saveCollectionRecords,
  saveLargeKvAsset,
  clearAllLargeBrandingKv,
  clearTenantTerminalCacheKeepOutbox,
  putEntityAndEnqueueOutbox,
  enqueueOutboxMutations,
  removeOutboxEntries,
  getAllOutboxEntries,
  buildOutboxEntry,
  createOutboxMutationId,
  estimateBrowserStorageQuota,
  pruneExpiredLocalTransactions,
  getLocalTransactionCacheStats,
  LOCAL_TX_RETENTION_DAYS,
  getTerminalMeta,
  setTerminalMeta,
} from '../lib/localTerminalDb';
import {
  mergeShiftLists,
  saveShiftToFirestore,
  saveShiftToFirestoreDetailed,
  subscribeToTenantShifts,
} from '../lib/shiftSyncService';
import {
  flushSyncOutbox,
  resetOutboxEntriesForImmediateRetry,
  isEtimsOutboxCollection,
} from '../lib/syncOutboxWorker';
import { auditCatalogKraCodes } from '../utils/kraVat3Engine';
import {
  AtomicSaleCommitRequest,
  BufferedRollupDelta,
  commitAtomicSaleOnServer,
  CustomerCheckoutDelta,
  fetchLiveBiRollupsOnServer,
  fetchR2InventoryMirrorFromServer,
  fetchTenantBootstrapFromServer,
  fetchTenantSyncPullFromServer,
  SaleStockConflict,
  searchProductsOnServer,
  ServerProductSearchRequest,
  ServerProductSearchResponse,
  syncR2InventoryMirrorOnServer,
} from '../lib/posServerApi';
import { scheduleOwnerTenantDirtyPing } from '../lib/tenantSyncPing';
import {
  createOpfsBinarySnapshot,
  verifyOpfsSnapshot,
  downloadOpfsSnapshotFile,
  exportFullStoreArchive,
  isOpfsSupported,
} from '../lib/opfsArchive';
import {
  buildTenantSnapshotPayload,
  createTenantR2Snapshot,
} from '../lib/tenantSnapshotService';
import type {
  TenantR2SnapshotArchive,
  TenantR2SnapshotData,
  TenantR2SnapshotSummary,
  TenantR2SnapshotTrigger,
  TenantSnapshotMergeDiff,
} from '../types/storage';
import { buildDailyRollupsFromData, makeTargetDocId } from '../utils/biEngine';
import {
  hashPinOnServer,
  verifyPinOnServer,
  verifyStaffPinViaServer,
  verifyManagerOverrideViaServer,
  saveStaffCredentialOnServer,
  deleteStaffCredentialOnServer,
  checkStaffIdentityAvailabilityOnServer,
  fetchStaffTerminalBootstrap,
  setStaffTerminalToken,
  clearStaffTerminalToken,
  getStaffTerminalToken,
  syncStaffOutboxViaServer,
  pullStaffSyncViaServer,
  updateStaffSelfProfileViaServer,
  VerifyPinResult,
  PROTECTED_PIN_MASK,
  isProtectedPin,
  isBcryptHash,
} from '../lib/pinSecurityService';
import {
  fetchOwnerPinStatus,
  verifyOwnerPinViaServer,
} from '../lib/ownerPinService';
import {
  DEFAULT_AVATAR_COLOR,
  deriveInitials,
  normalizeAvatarColorClass,
  sanitizeDisplayName,
} from '../utils/avatarConfig';
import {
  getItemDiscountedUnitPrice,
} from '../utils/discountUtils';
import {
  CanonicalTierId,
  SubscriptionCapabilityKey,
  SubscriptionEntitlements,
  UpgradePromptRequest,
  CAPABILITY_MIN_TIER,
  CAPABILITY_LABELS,
  normalizePlanTier,
  getRequiredTierForBranchCount,
  getRequiredTierForStaffCount,
  getRequiredTierForProductCount,
  resolveBusinessEntitlements,
  isQuotaAtOrAboveLimit,
  formatTierDisplayName,
} from '../utils/subscriptionEntitlements';
import {
  fetchServerSubscriptionStatus,
  verifyServerPayment,
  VerifyPaymentResponse,
  PendingSubscriptionCheckout,
  savePendingSubscriptionCheckout,
  loadPendingSubscriptionCheckout,
  clearPendingSubscriptionCheckout,
  C2BStreamConnectionStatus,
  fetchDarajaC2BInbox,
  subscribeToDarajaC2BStream,
  claimDarajaC2BReceipt,
  attachSaleToDarajaC2BReceipt,
  releaseDarajaC2BReceipt,
} from '../lib/paymentService';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  CheckoutBridgeHandle,
  CheckoutProvider,
  ProcessPaymentDetails,
  SettleCartWithC2BOptions,
} from './CheckoutContext';

export class SaleStockConflictError extends Error {
  code: string;
  status: number;
  conflicts: SaleStockConflict[];
  updatedProducts?: Product[];

  constructor(
    message: string,
    code: string,
    conflicts: SaleStockConflict[] = [],
    updatedProducts?: Product[],
    status = 409
  ) {
    super(message);
    this.name = 'SaleStockConflictError';
    this.code = code;
    this.status = status;
    this.conflicts = conflicts;
    this.updatedProducts = updatedProducts;
  }
}

export interface ForeignOutboxSummary {
  count: number;
  businessIds: string[];
  dismissed: boolean;
}

interface PosContextType {
  // Authentication & Multi-tenancy
  currentUser: AuthUser | null;
  firebaseUid: string | null;
  isFirebaseAuthLoading: boolean;
  isAuthTransitioning: boolean;
  lastStaffLoginError: string | null;
  activateTerminalSession: () => void;
  sessionEpoch: number;
  foreignOutboxSummary: ForeignOutboxSummary;
  dismissForeignOutboxWarning: () => void;
  pendingVerificationEmail: string | null;
  loginWithFirebaseGoogle: (customStoreName?: string) => Promise<boolean>;
  loginWithFirebaseEmailPassword: (
    emailInput: string,
    passwordInput: string,
    isSignUpMode?: boolean,
    customStoreName?: string,
    verifiedOtpGrantToken?: string
  ) => Promise<{ success: boolean; requiresVerification?: boolean; email?: string; error?: string }>;
  loginWithFirebaseEmailOtp: (
    customToken: string
  ) => Promise<{ success: boolean; error?: string }>;
  sendPasswordResetEmailAction: (emailInput: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  resendVerificationEmail: () => Promise<{ success: boolean; message?: string; error?: string }>;
  checkEmailVerificationStatus: () => Promise<{ verified: boolean; error?: string }>;
  cancelEmailVerification: () => Promise<void>;
  businesses: Business[];
  currentBusiness: Business;
  activeBusinessId: string;
  setActiveBusinessId: (bizId: string) => void;
  isSuperAdmin: boolean;
  appointedDemoCashierId: string;
  appointedDemoCashier: Cashier | null;
  appointDemoCashier: (cashierId: string) => void;
  isDemoSession: boolean;
  loginWithGoogle: (
    email: string,
    name?: string,
    newBusinessName?: string,
    options?: { cachedBusinesses?: Business[] }
  ) => boolean;
  loginWithCredentials: (username: string, pin: string, isDemo?: boolean) => Promise<boolean>;
  logout: () => boolean;
  provisionBusiness: (name: string, ownerEmail: string, ownerName: string, plan: BusinessPlanTier) => Business;
  updateBusinessProfile: (updates: Partial<Business>) => void;
  saveBusinessBrandingLogo: (branding: BusinessBrandingSettings | null) => Promise<void>;
  uploadBusinessBrandingLogoBlob: (params: {
    blob: Blob;
    fileName: string;
    contentType: string;
    width: number;
    height: number;
    aspectRatio: string;
  }) => Promise<BusinessBrandingSettings>;
  resolvedManualMpesa: ResolvedManualMpesaConfig;
  saveBusinessManualMpesaSettings: (config: ManualMpesaConfig) => Promise<ManualMpesaConfig>;
  saveLocationManualMpesaSettings: (locationId: string, config: ManualMpesaConfig) => Promise<ManualMpesaConfig>;
  uploadManualMpesaStickerBlob: (params: {
    locationId?: string | null;
    blob: Blob;
    fileName: string;
    contentType: string;
    width: number;
    height: number;
    aspectRatio: string;
    previousObjectKey?: string | null;
    onProgress?: (pct: number) => void;
  }) => Promise<{
    stickerUrl: string;
    stickerR2Key: string;
    stickerFileName: string;
    stickerWidth: number;
    stickerHeight: number;
    stickerAspectRatio: string;
  }>;
  applyBusinessLocalUpdate: (businessId: string, updates: Partial<Business>, syncToFirestore?: boolean) => void;
  applyLocationLocalUpdate: (locationId: string, updates: Partial<Location>) => void;
  updateBusinessStatus: (businessId: string, status: 'active' | 'suspended') => Promise<void>;
  performSystemCleanup: () => Promise<{ removedCount: number; removedBusinesses: string[] }>;
  refreshAllBusinessesForSuperAdmin: (force?: boolean) => Promise<Business[]>;
  isTenantsLoading: boolean;
  tenantsLoadError: string | null;
  isValidBusinessOwnerEmail: (email?: string | null) => boolean;
  isGoogleEmailAccount: (email?: string | null) => boolean;
  isRealGoogleAccount: (email?: string | null) => boolean;
  requiresLegalConsent: boolean;
  recordMerchantLegalConsent: () => Promise<BusinessLegalConsent>;

  // Business Profile Settings & Branch Management
  isBusinessSettingsOpen: boolean;
  setIsBusinessSettingsOpen: (open: boolean) => void;
  businessSettingsDefaultTab: 'profile' | 'branches' | 'billing' | 'settlement' | 'tax' | 'loyalty' | 'pricing' | 'accounts' | 'credentials' | 'appearance' | 'hardware' | 'reset';
  openBusinessSettings: (initialTab?: 'profile' | 'branches' | 'billing' | 'settlement' | 'tax' | 'loyalty' | 'pricing' | 'accounts' | 'credentials' | 'appearance' | 'hardware' | 'reset') => void;
  shouldFocusEtimsQueue: boolean;
  taxPanelDefaultTab: 'setup' | 'queue' | 'vat3' | 'sku_audit';
  openTaxAndEtimsTab: (tab: 'setup' | 'queue' | 'vat3' | 'sku_audit') => void;
  openEtimsRetryQueue: () => void;
  clearFocusEtimsQueue: () => void;
  updateActiveUserCredentials: (newPin?: string, newUsername?: string) => Promise<boolean>;

  // Pricing Architecture, Package Tiers & Entitlement Enforcement
  pricingTiers: PricingTier[];
  pricingSyncStatus: 'idle' | 'saving' | 'synced' | 'error';
  pricingSyncError: string | null;
  refreshPricingTiers: (forceRefresh?: boolean) => Promise<PricingTier[]>;
  updatePricingTier: (tierId: string, updates: Partial<PricingTier>) => void;
  resetPricingTiersToDefault: () => void;
  updateBusinessPlan: (businessId: string, plan: BusinessPlanTier, reason?: string) => Promise<void>;
  entitlements: SubscriptionEntitlements;
  upgradePrompt: UpgradePromptRequest | null;
  openUpgradePrompt: (req: UpgradePromptRequest) => void;
  closeUpgradePrompt: () => void;
  requireCapability: (cap: SubscriptionCapabilityKey, customContext?: Partial<UpgradePromptRequest>) => boolean;
  isSubscriptionActive: boolean;
  isSubscriptionModalOpen: boolean;
  setIsSubscriptionModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  selectedCheckoutPlan: 'free' | 'starter' | 'business' | 'premium';
  selectedCheckoutBilling: BillingCycle;
  selectedCheckoutAddOnKey: AddOnCapabilityKey | null;
  selectCheckoutPackage: (
    plan: 'free' | 'starter' | 'business' | 'premium',
    billing?: BillingCycle,
    addOnKey?: AddOnCapabilityKey | null
  ) => void;
  pendingCheckoutIntent: PendingCheckoutIntent | null;
  setPendingCheckoutIntent: (intent: PendingCheckoutIntent | null) => void;
  clearPendingCheckoutIntent: () => void;
  checkoutAuthRequested: boolean;
  setCheckoutAuthRequested: React.Dispatch<React.SetStateAction<boolean>>;
  requestCheckoutAuth: (
    plan: 'starter' | 'business' | 'premium',
    billing: BillingCycle,
    planName: string,
    amountKes: number,
    addOnKey?: AddOnCapabilityKey
  ) => void;
  activateBusinessSubscription: (
    businessId: string,
    plan: BusinessPlanTier,
    paymentReference?: string,
    preVerified?: VerifyPaymentResponse
  ) => Promise<{ success: boolean; message: string }>;
  pendingSubscriptionCheckout: PendingSubscriptionCheckout | null;
  trackPendingSubscription: (pending: PendingSubscriptionCheckout) => void;
  clearPendingSubscription: () => void;
  livePaymentRecordSnapshot: PaymentRecordSnapshot | null;
  ensureBusinessSyncedForCheckout: () => Promise<{
    ok: boolean;
    idToken?: string;
    code?: 'FIREBASE_AUTH_REQUIRED' | 'EMAIL_VERIFICATION_REQUIRED' | 'DEMO_STORE' | 'OWNER_MISMATCH' | 'SYNC_FAILED';
    error?: string;
  }>;
  isPricingPageOpen: boolean;
  openPricingPage: () => void;
  closePricingPage: () => void;
  isAffiliateModalOpen: boolean;
  setIsAffiliateModalOpen: React.Dispatch<React.SetStateAction<boolean>>;

  // Loyalty Program Settings
  loyaltySettings: BusinessLoyaltySettings;
  updateLoyaltySettings: (settings: Partial<BusinessLoyaltySettings>) => Promise<boolean>;

  // Hardware & Printing User Preferences
  autoPrintReceipt: boolean;
  setAutoPrintReceipt: (enabled: boolean) => void;
  toggleAutoPrintReceipt: () => void;
  receiptFormat: '80mm' | '58mm' | 'standard';
  setReceiptFormat: (format: '80mm' | '58mm' | 'standard') => void;
  printerType: 'system' | 'bluetooth';
  setPrinterType: (type: 'system' | 'bluetooth') => void;
  bluetoothPrinterId: string | null;
  bluetoothPrinterName: string | null;
  connectBluetoothPrinter: () => Promise<boolean>;
  setBluetoothPrinter: (id: string | null, name: string | null) => void;

  // Mobile Navigation & Bento Menu State
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: (open: boolean) => void;
  toggleMobileMenu: () => void;

  // Store Clean Zero & Sales Purge
  storeSalesBackups: StoreSalesBackup[];
  resetStoreSalesToZero: (businessId: string, reason?: string) => Promise<{ success: boolean; backup?: StoreSalesBackup; purgedCount: number; error?: string }>;
  downloadSalesBackup: (backupId: string) => Promise<void>;
  refreshTenantSalesBackups: (force?: boolean) => Promise<void>;
  canResetStore: (businessId: string) => { allowed: boolean; reason?: string };

  // Display & Dark Theme for Dim Retail Environments
  isDarkMode: boolean;
  toggleDarkMode: () => void;

  // Retail Domain Accent Palettes
  retailTheme: RetailTheme;
  setRetailTheme: (theme: RetailTheme) => Promise<void>;

  // System Users Management (Business Owner & Super Admin only)
  systemUsers: Cashier[];
  allSystemUsers: Cashier[];
  createSystemUser: (user: Omit<Cashier, 'id' | 'businessId'>) => Promise<boolean>;
  updateSystemUser: (id: string, updates: Partial<Cashier>) => Promise<boolean>;
  updateOwnProfile: (profile: {
    displayName: string;
    avatarColor: string;
    avatarUrl: string;
    avatarR2Key: string;
  }) => Promise<boolean>;
  deleteSystemUser: (id: string) => void;
  refreshTenantStaff: (force?: boolean) => Promise<void>;
  isStaffLoading: boolean;

  // Live Role Privileges & Access Control (RBAC)
  rolePermissions: RolePermissionsMap;
  updateRolePermissions: (newPermissions: RolePermissionsMap) => Promise<boolean>;
  can: (permission: PermissionKey, roleOverride?: UserRole | Cashier['role']) => boolean;

  // Super-Admin Audit & Safeguards
  superAdminAuditLogs: SuperAdminAuditEntry[];
  logSuperAdminAction: (
    businessId: string,
    recordType: SuperAdminAuditEntry['recordType'],
    recordId: string,
    action: SuperAdminAuditEntry['action'],
    description: string,
    beforeValue: unknown,
    afterValue: unknown
  ) => void;
  pendingDestructiveAction: DestructiveActionRequest | null;
  confirmDestructiveAction: () => void;
  cancelDestructiveAction: () => void;

  // Platform & Super Admin Custom Branding (Cloudflare R2 CDN URLs cached locally + IndexedDB + Cache API offline)
  loginBgGraphic: string | null;
  loginBgGraphicName: string | null;
  setLoginBgGraphic: (
    graphic: string | null,
    name?: string,
    meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
  ) => Promise<void>;
  removeLoginBgGraphic: () => Promise<void>;
  platformLogo: string | null;
  platformLogoName: string | null;
  setPlatformLogo: (
    logo: string | null,
    name?: string,
    meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
  ) => Promise<void>;
  removePlatformLogo: () => Promise<void>;
  platformFavicon: string | null;
  platformFaviconName: string | null;
  setPlatformFavicon: (
    favicon: string | null,
    name?: string,
    meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
  ) => Promise<void>;
  removePlatformFavicon: () => Promise<void>;
  industryImages: Partial<Record<IndustrySolutionId, { url: string; name?: string; r2ObjectKey?: string | null }>>;
  setIndustryImage: (
    industryId: IndustrySolutionId,
    url: string | null,
    name?: string,
    meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
  ) => Promise<void>;
  removeIndustryImage: (industryId: IndustrySolutionId) => Promise<void>;
  sectionMedia: Record<string, SectionMediaEntry>;
  setSectionMedia: (
    slotId: SectionMediaSlotId,
    url: string | null,
    name?: string,
    meta?: {
      width?: number;
      height?: number;
      format?: string;
      r2ObjectKey?: string | null;
      label?: string;
    }
  ) => Promise<void>;
  removeSectionMedia: (slotId: SectionMediaSlotId, preserveSlotLabel?: string) => Promise<void>;
  registerCustomSectionSlot: (
    labelOrSlug: string
  ) => Promise<{ ok: boolean; slotId?: SectionMediaSlotId; error?: string }>;
  deleteCustomSectionSlot: (slotId: SectionMediaSlotId) => Promise<void>;
  brandingUploadProgress: { slotId: BrandingSlotId; percent: number; stage: string } | null;
  uploadBrandingSlotFile: (
    slotId: BrandingSlotId,
    blob: Blob,
    fileName: string,
    contentType: string,
    meta?: { width?: number; height?: number; format?: string }
  ) => Promise<string>;
  refreshPlatformSettings: () => Promise<boolean>;
  resetAllPlatformBranding: () => Promise<void>;
  partnerLogos: PartnerItem[];
  updatePartnerLogos: (items: PartnerItem[]) => Promise<void>;
  uploadPartnerLogoFile: (
    blob: Blob,
    fileName: string,
    contentType: string,
    previousObjectKey?: string | null
  ) => Promise<{ publicUrl: string; objectKey: string; bytes: number }>;
  r2StorageHealth: R2StorageHealthResult | null;
  brandingDiagnostics: Partial<Record<BrandingSlotId, BrandingSlotDiagnosticResult>>;
  isCheckingBrandingHealth: boolean;
  verifyAndRepairBrandingLinks: () => Promise<{
    repairedCount: number;
    brokenCount: number;
    r2Unconfigured: boolean;
  }>;

  // Locations (Scoped to Current Business)
  locations: Location[];
  currentLocation: Location;
  setCurrentLocationId: (id: string) => void;
  addLocation: (loc: Omit<Location, 'id' | 'businessId' | 'isOnline' | 'lastSynced'>) => void;
  updateLocation: (id: string, updates: Partial<Location>) => void;
  deleteLocation: (id: string) => void;

  // Cashier Lock & Shift (Register PIN)
  currentCashier: Cashier;
  setCurrentCashier: (cashier: Cashier) => void;
  isPinLocked: boolean;
  pinLockReason: 'manual' | 'inactivity';
  setIsPinLocked: (locked: boolean, reason?: 'manual' | 'inactivity') => void;
  verifyPin: (pin: string) => Promise<boolean>;
  verifyOperatorPin: (pin: string) => Promise<{ success: boolean; error?: string }>;
  isOwnerPinEligible: boolean;
  hasOwnerPin: boolean | null;
  ownerPinUpdatedAt: string | null;
  ownerPinHasPasskey: boolean;
  isOwnerPinLoading: boolean;
  refreshOwnerPinStatus: () => Promise<void>;
  markOwnerPinConfigured: (updatedAt?: string) => void;

  // Focused Selling Mode (Hides all tabs across all roles; PIN required to exit)
  isSellingMode: boolean;
  enterSellingMode: () => void;
  verifyAndExitSellingMode: (
    pin: string
  ) => Promise<{ success: boolean; verifiedBy?: string; error?: string }>;

  // Products & Inventory (Scoped to Current Business)
  products: Product[];
  categories: string[];
  categoryList: Category[];
  addCategory: (category: Omit<Category, 'id' | 'businessId' | 'createdAt'>) => Promise<Category>;
  updateCategory: (id: string, updates: Partial<Category>) => Promise<void>;
  deleteCategory: (id: string) => Promise<boolean>;
  addProduct: (product: Omit<Product, 'id' | 'businessId'> & { id?: string }) => Product | null;
  updateProduct: (id: string, updates: Partial<Product>) => void;
  deleteProduct: (id: string) => void;
  bulkAddProducts: (
    items: Array<Omit<Product, 'id' | 'businessId'> & { id?: string }>,
    options?: { onCreated?: (created: Product[]) => void; onRejected?: () => void }
  ) => number;
  bulkUpdateProducts: (
    items: Array<{ id: string; updates: Partial<Product> }>,
    summaryLabel?: string,
    options?: {
      auditCategory?: 'catalog' | 'inventory';
      stockAdjustmentReason?: string;
    }
  ) => void;
  bulkDeleteProducts: (ids: string[], onSuccess?: () => void) => void;
  adjustStock: (productId: string, locationId: string, newStock: number, reason: string) => void;
  transferStock: (productId: string, fromLocId: string, toLocId: string, quantity: number) => boolean;
  linkProductToSupplier: (productId: string, supplierId: string | null) => Promise<void>;

  // Supplier Management & Supply Chain Oversight
  suppliers: Supplier[];
  addSupplier: (supplier: Omit<Supplier, 'id' | 'businessId' | 'createdAt'>) => Promise<Supplier>;
  bulkAddSuppliers: (suppliers: Array<Omit<Supplier, 'id' | 'businessId' | 'createdAt'>>) => Promise<number>;
  bulkUpdateSuppliers: (
    items: Array<{ id: string; updates: Partial<Supplier> }>,
    summaryLabel?: string
  ) => Promise<number>;
  updateSupplier: (id: string, updates: Partial<Supplier>) => Promise<void>;
  deleteSupplier: (id: string) => Promise<boolean>;
  refreshTenantSuppliers: (force?: boolean) => Promise<void>;
  isSuppliersLoading: boolean;

  // Deeper Retail Operations: Purchase Orders, GRNs, Stocktake Audits & Shift Summaries
  purchaseOrders: PurchaseOrder[];
  goodsReceivedNotes: GoodsReceivedNote[];
  stocktakeAudits: StocktakeAudit[];
  shiftSummaryDispatches: ShiftSummaryDispatch[];
  isRetailOpsLoading: boolean;
  refreshRetailOpsData: (force?: boolean) => Promise<void>;
  savePurchaseOrder: (params: {
    id?: string;
    poNumber?: string;
    supplierId: string;
    locationId: string;
    status?: PurchaseOrderStatus;
    expectedDeliveryDate?: string;
    notes?: string;
    items: PurchaseOrderLineItem[];
  }) => Promise<PurchaseOrder>;
  updatePurchaseOrderStatus: (poId: string, status: PurchaseOrderStatus) => Promise<boolean>;
  deleteDraftPurchaseOrder: (poId: string) => Promise<boolean>;
  receiveGrnForPo: (params: {
    purchaseOrderId: string;
    locationId?: string;
    supplierInvoiceRef?: string;
    notes?: string;
    allowOverReceive?: boolean;
    items: Array<{ productId: string; receivedQty: number; unitCost: number }>;
  }) => Promise<{ ok: boolean; grn?: GoodsReceivedNote; updatedPo?: PurchaseOrder; error?: string }>;
  createStocktakeAudit: (params: {
    locationId?: string;
    scope: StocktakeScope;
    categoryFilter?: string;
    supplierIdFilter?: string;
    blindCount?: boolean;
    notes?: string;
  }) => Promise<StocktakeAudit>;
  updateStocktakeCount: (auditId: string, productId: string, countedQty: number | null) => Promise<void>;
  submitStocktakeAuditForReview: (auditId: string) => Promise<StocktakeAudit | null>;
  reviewStocktakeAudit: (params: {
    auditId: string;
    action: 'approve' | 'reject';
    reviewNotes?: string;
  }) => Promise<{ ok: boolean; audit?: StocktakeAudit; error?: string }>;
  sendShiftSummaryEmail: (params: {
    shift?: ShiftSession;
    snapshot?: ShiftSummarySnapshot;
    dispatchType?: 'shift_close' | 'daily_eod';
    recipients?: string[];
    locationId?: string;
    locationName?: string;
    dateKey?: string;
    silent?: boolean;
  }) => Promise<{
    ok: boolean;
    dispatch?: ShiftSummaryDispatch;
    whatsappText?: string;
    error?: string;
  }>;
  updateShiftSummarySettings: (settings: BusinessShiftSummarySettings) => Promise<boolean>;
  updateLowStockDigestSettings: (settings: BusinessLowStockDigestSettings) => Promise<boolean>;

  // Optional Per-Product FEFO Batch & Expiry Tracking
  inventoryBatches: InventoryBatch[];
  isBatchesLoading: boolean;
  refreshInventoryBatches: (force?: boolean) => Promise<void>;
  addInventoryBatch: (params: {
    locationId: string;
    productId: string;
    batchNumber: string;
    expiryDate: string;
    quantity: number;
    unitCost?: number;
    supplierId?: string;
    supplierName?: string;
    sourceType?: 'manual' | 'grn' | 'opening';
    referenceCode?: string;
    notes?: string;
  }) => Promise<InventoryBatch | null>;
  updateInventoryBatchStatus: (
    batchId: string,
    status: InventoryBatchStatus,
    notes?: string
  ) => Promise<boolean>;
  writeOffInventoryBatch: (params: {
    batchId: string;
    deductFromProductStock: boolean;
    reason?: string;
  }) => Promise<boolean>;
  deleteInventoryBatch: (batchId: string) => Promise<boolean>;

  // Paginated Inventory & Bounded Cloud Lookup
  fetchFreshInventoryFromServer: (businessIdOverride?: string, showFeedback?: boolean) => Promise<Product[]>;
  isInventoryLoading: boolean;
  inventoryLastFetchedAt: string | null;
  inventorySource: 'firestore' | 'r2_mirror' | 'local_cache';
  r2MirrorLastSyncedAt: string | null;
  hasMoreCloudProducts: boolean;
  isLoadingMoreProducts: boolean;
  isSearchingCloudProducts: boolean;
  loadNextProductsPage: () => Promise<number>;
  searchProductsInCloud: (term: string) => Promise<Product[]>;
  lookupProductByCodeInCloud: (code: string) => Promise<Product | null>;
  searchCatalogPageOnServer: (
    params: Omit<ServerProductSearchRequest, 'businessId'>
  ) => Promise<ServerProductSearchResponse>;
  syncR2InventoryMirrorNow: (source?: 'catalog_mutation' | 'csv_import' | 'periodic_sync') => Promise<boolean>;

  // Discount Permissions & Manager Override
  hasDiscountPermission: (cashier?: Cashier) => boolean;
  verifyManagerOverridePin: (
    pin: string,
    managerId?: string
  ) => Promise<{ success: boolean; managerName?: string; managerId?: string; managerRole?: string; error?: string }>;

  // Customer & Store Credit Directory (CRM)
  customers: Customer[];
  addCustomer: (customer: Omit<Customer, 'id' | 'businessId' | 'totalSpent' | 'visitCount' | 'firstVisitAt' | 'lastVisitAt' | 'createdAt'>) => Promise<Customer>;
  updateCustomer: (id: string, updates: Partial<Customer>) => Promise<void>;
  deleteCustomer: (id: string) => Promise<boolean>;
  anonymizeCustomer: (id: string) => Promise<boolean>;
  adjustCustomerCredit: (customerId: string, amountChange: number, reason: string, referenceId?: string) => Promise<void>;
  redeemCustomerLoyaltyPoints: (customerId: string, pointsToRedeem: number) => Promise<boolean>;
  refreshTenantCustomers: (force?: boolean) => Promise<void>;
  mergeCustomersIntoDirectory: (incoming: Customer[]) => void;
  searchCustomersInCloud: (query: string, signal?: AbortSignal) => Promise<ServerCustomerSearchResponse>;
  isCustomersLoading: boolean;

  // Barcode Scanning & Unified Unknown-Barcode Workflow
  handleBarcodeScanned: (barcode: string, productOverride?: Product) => {
    success: boolean;
    message: string;
    product?: Product;
    reason?: 'found' | 'not_found' | 'out_of_stock' | 'max_stock' | 'no_shift' | 'empty';
  };
  unknownBarcodePrompt: {
    isOpen: boolean;
    barcode: string | null;
    metadata: ScannerBurstMetadata | null;
    source: 'hardware' | 'camera' | 'search' | 'manual' | null;
  };
  openUnknownBarcodeModal: (
    barcode: string,
    options?: {
      metadata?: ScannerBurstMetadata | null;
      source?: 'hardware' | 'camera' | 'search' | 'manual';
      silent?: boolean;
    }
  ) => void;
  closeUnknownBarcodeModal: () => void;

  // Transactions & Checkout (Scoped to Current Business)
  transactions: Transaction[];
  loadHistoricalTransactions: (startIso: string, endIso: string) => Promise<number>;
  fetchTransactionsPage: (
    options: Omit<TransactionPageQueryOptions, 'businessId'>
  ) => Promise<TransactionPageResult>;
  lookupCloudTransaction: (queryText: string) => Promise<Transaction[]>;
  streamTransactionsExport: (params: {
    startIso?: string;
    endIso?: string;
    locationId?: string;
    maxExportDocs?: number;
    signal?: AbortSignal;
    onProgress?: (fetchedCount: number) => void;
  }) => Promise<Transaction[]>;
  localTxCacheStats: {
    totalCount: number;
    unsyncedCount: number;
    oldestTimestamp: string | null;
    newestTimestamp: string | null;
    retentionDays: number;
  };
  isLoadingOlderTransactions: boolean;
  olderTransactionsLoadedFrom: string | null;

  // Business Intelligence Suite (Daily Rollups, Period Targets, Saved Views)
  analyticsRollups: AnalyticsDailyRollup[];
  analyticsTargets: AnalyticsTarget[];
  analyticsSavedViews: AnalyticsSavedView[];
  canEditAnalyticsTargets: boolean;
  lockedAnalyticsLocationId: string | null;
  isBiSyncing: boolean;
  isBiDataLoading: boolean;
  biLastSyncedAt: string | null;
  biArchiveStats: {
    liveCount: number;
    archivedCount: number;
    years: string[];
    r2Configured: boolean;
  };
  refreshTenantBiData: (force?: boolean) => Promise<void>;
  syncAnalyticsRollups: (silent?: boolean) => Promise<number>;
  compactBiArchivesNow: () => Promise<{
    compactedCount: number;
    deletedFromFirestore: number;
    yearsUpdated: string[];
    error?: string;
  }>;
  saveAnalyticsTarget: (params: {
    locationId: string;
    periodKey: string;
    revenueTarget: number;
    grossMarginTargetPct: number;
    maxDiscountPct: number;
  }) => Promise<AnalyticsTarget>;
  saveAnalyticsSavedView: (params: {
    id?: string;
    name: string;
    locationId: string;
    preset: TimeRangePreset;
    customStartIso?: string;
    customEndIso?: string;
    focusTab: BiFocusTab;
    chartMetric: BiChartMetric;
    isPinned?: boolean;
  }) => Promise<AnalyticsSavedView>;
  deleteAnalyticsSavedView: (viewId: string) => Promise<void>;

  activeReceipt: Transaction | null;
  setActiveReceipt: (tx: Transaction | null) => void;
  oneShotPrintReceiptId: string | null;
  clearOneShotPrintReceiptId: () => void;
  openReceiptAndPrint: (tx: Transaction) => void;
  activeRefundReceipt: { refund: RefundRecord; originalTx: Transaction } | null;
  setActiveRefundReceipt: (data: { refund: RefundRecord; originalTx: Transaction } | null) => void;
  c2bReceipts: DarajaC2BReceipt[];
  c2bStreamStatus: C2BStreamConnectionStatus;
  dismissedC2BIds: string[];
  pendingCheckoutC2BReceipt: DarajaC2BReceipt | null;
  setPendingCheckoutC2BReceipt: (receipt: DarajaC2BReceipt | null) => void;
  dismissBannerC2BReceipt: (transId: string) => void;
  refreshC2BInbox: () => Promise<void>;
  claimC2BReceiptForCheckout: (
    receipt: DarajaC2BReceipt
  ) => Promise<{ success: boolean; conflict?: boolean; receipt?: DarajaC2BReceipt; error?: string }>;
  attachSaleToC2BReceipt: (transId: string, tx: Transaction) => Promise<boolean>;
  releaseClaimedC2BReceipt: (transId: string) => Promise<boolean>;
  processRefund: (params: {
    transactionId: string;
    refundMethod: 'original' | 'cash' | 'mpesa' | 'card' | 'store_credit';
    refundReason: string;
    refundNote?: string;
    customerName?: string;
    customerPhone?: string;
    items: Array<{
      productId: string;
      quantity: number;
      restockToInventory: boolean;
      reason?: string;
    }>;
    authorizingSupervisorId?: string;
    authorizingSupervisorName?: string;
    authorizingSupervisorRole?: string;
    isSupervisorOverride?: boolean;
    supervisorOverrideReason?: string;
    transactionOverride?: Transaction;
  }) => Promise<{ success: boolean; refundRecord?: RefundRecord; error?: string }>;
  etimsAttentionStats: {
    failedCount: number;
    pendingCount: number;
    waitingSaleCount: number;
    totalAttention: number;
  };
  skuKraAuditStats: {
    totalSkus: number;
    validCount: number;
    missingCount: number;
    invalidCount: number;
    legacyCount: number;
    needsAttentionCount: number;
    readinessPct: number;
  };
  patchTransactionEtimsInState: (
    txId: string,
    patch: {
      etimsData?: DigitaxEtimsData;
      refundId?: string;
      refundCreditNote?: DigitaxCreditNoteData;
    }
  ) => void;
  retryTransactionEtims: (
    txId: string,
    options?: { customerTin?: string; customerName?: string }
  ) => Promise<boolean>;
  retryRefundCreditNote: (txId: string, refundId: string) => Promise<boolean>;
  isReturnsModalOpen: boolean;
  selectedReturnTx: Transaction | null;
  openReturnsModal: (tx?: Transaction | null) => void;
  closeReturnsModal: () => void;

  // Supervisor Overrides & Attributions (Edge Case 1)
  supervisorOverrideLogs: SupervisorOverrideAuditEntry[];
  voidRecords: VoidRecord[];
  recordVoid: (params: {
    voidType: 'line_item' | 'cart_void';
    items: Array<{
      productId: string;
      productName: string;
      sku: string;
      quantity: number;
      unitPrice: number;
      total: number;
    }>;
    reason: string;
    authorizingSupervisorId?: string;
    authorizingSupervisorName?: string;
    authorizingSupervisorRole?: string;
  }) => VoidRecord;

  // Back-office & Administrative Activity (Edge Case 5)
  adminActivityLogs: AdminActivityEntry[];
  logAdminActivity: (params: {
    category: AdminActivityCategory;
    action: string;
    description: string;
    recordType?: string;
    recordId?: string;
    adminId?: string;
    adminEmail?: string;
    adminName?: string;
    adminRole?: string;
    beforeValue?: unknown;
    afterValue?: unknown;
  }) => void;

  // Cloud Sync, IndexedDB Outbox & OPFS Snapshots
  isOnline: boolean;
  setIsOnline: (online: boolean) => void;
  syncStatus: 'synced' | 'syncing' | 'offline' | 'error';
  lastSyncTime: string;
  syncLogs: SyncLogEvent[];
  pendingOfflineCount: number;
  triggerCloudSync: (isSilent?: boolean | unknown) => Promise<void>;
  outboxItems: OutboxMutationEntry[];
  pendingOutboxCount: number;
  deadLetterCount: number;
  isFirestoreQuotaPaused: boolean;
  firestoreQuotaCooldownUntilMs: number;
  pausedAtomicSalesCount: number;
  retryPausedSyncNow: () => Promise<void>;
  storageTelemetry: StorageQuotaTelemetry;
  opfsSnapshots: OpfsSnapshotManifest[];
  retryOutboxItem: (entryId: string) => Promise<void>;
  retryAllDeadLetterItems: () => Promise<void>;
  discardOutboxItem: (entryId: string) => Promise<void>;
  createManualOpfsSnapshot: () => Promise<OpfsSnapshotManifest | null>;
  verifyOpfsSnapshotIntegrity: (fileName: string) => Promise<{
    ok: boolean;
    computedSha256: string;
    expectedSha256: string;
    byteSize: number;
  }>;
  downloadOpfsArchive: (fileName: string) => Promise<boolean>;
  exportFullLocalStore: () => Promise<void>;
  getCurrentTenantSnapshotData: () => TenantR2SnapshotData;
  createTenantCloudSnapshot: (
    trigger?: TenantR2SnapshotTrigger,
    options?: { silent?: boolean; shiftsOverride?: ShiftSession[] }
  ) => Promise<{ ok: boolean; summary?: TenantR2SnapshotSummary; error?: string }>;
  restoreTenantCloudSnapshotMerge: (
    archive: TenantR2SnapshotArchive
  ) => Promise<{ ok: boolean; diff?: TenantSnapshotMergeDiff; preRestoreSnapshotId?: string; error?: string }>;

  // Firestore Row-Level Security Scoped Database
  firestoreDbId: string;
  seedTenantDataToFirestoreAction: () => Promise<void>;

  // Shift Management & Cash Drawer Reconciliation
  activeShift: ShiftSession | null;
  interruptedSession: ShiftSession | null;
  shiftHistory: ShiftSession[];
  openShift: (openingFloat: number, notes?: string, denominations?: Record<string, number>, resolveInterrupted?: boolean) => ShiftSession;
  recordCashDrop: (amount: number, reason: string, authorizedBy?: string, envelopeNumber?: string) => void;
  recordShiftExpense: (params: {
    amount: number;
    category: ExpenseCategory;
    description: string;
    payee: string;
    approvedBy: string;
    receiptRef?: string;
  }) => void;
  closeShift: (params: {
    closingCountedCash: number;
    notes?: string;
    denominations?: Record<string, number>;
    handoverToCashierId?: string;
  }) => ShiftSession;
  forceLogoutSession: (reason: 'timeout' | 'admin_action' | 'system_restart', adminEmail?: string, note?: string) => void;
  resumeInterruptedShift: (shiftId: string) => boolean;
  syncPendingShiftsNow: () => Promise<number>;
  isShiftModalOpen: boolean;
  setIsShiftModalOpen: (open: boolean) => void;
  openShiftManagement: () => void;

  // Toast
  toasts: ToastItem[];
  showToast: (text: string, type?: 'success' | 'error' | 'info' | 'warning', duration?: number) => void;
  dismissToast: (id: string) => void;

  // Audio Sound FX
  soundFx: typeof soundFx;

  // Internationalization / Localization
  t: (key: string, fallback?: string) => string;
}

const PosContext = createContext<PosContextType | undefined>(undefined);

// Lightweight synchronous boot/UI preference keys retained in localStorage.
// Heavy operational POS entities, logs, branding assets, and the sync outbox reside in IndexedDB + OPFS.
export const STORAGE_KEYS = {
  CURRENT_USER: 'sokopos_auth_user_v2',
  IS_LOGGED_OUT: 'sokopos_is_logged_out_v2',
  ACTIVE_BIZ_ID: 'sokopos_active_biz_v2',
  SESSION_CLEAN_EXIT: 'sokopos_session_clean_exit_v1',
  CURRENT_LOC: 'sokopos_curr_loc_v2',
  DARK_MODE: 'sokopos_dark_mode_v2',
  AUTO_PRINT_RECEIPT: 'sokopos_auto_print_receipt_v2',
  RECEIPT_FORMAT: 'sokopos_receipt_format_v2',
  PRINTER_TYPE: 'sokopos_printer_type_v1',
  BLUETOOTH_PRINTER_ID: 'sokopos_bt_printer_id_v1',
  BLUETOOTH_PRINTER_NAME: 'sokopos_bt_printer_name_v1',
  RETAIL_THEME: 'sokopos_retail_theme_v2',
  APPOINTED_DEMO_CASHIER_ID: 'sokopos_appointed_demo_cashier_id_v1',
  IS_DEMO_SESSION: 'sokopos_is_demo_session_v1',
  getTenantAutoPrintKey: (bizId: string) => `sokopos_auto_print_receipt_${bizId || 'default'}_v2`,
  getTenantReceiptFormatKey: (bizId: string) => `sokopos_receipt_format_${bizId || 'default'}_v2`,
  getTenantPrinterTypeKey: (bizId: string) => `sokopos_printer_type_${bizId || 'default'}_v1`,
  getTenantBluetoothPrinterIdKey: (bizId: string) => `sokopos_bt_printer_id_${bizId || 'default'}_v1`,
  getTenantBluetoothPrinterNameKey: (bizId: string) => `sokopos_bt_printer_name_${bizId || 'default'}_v1`,
  getTenantRetailThemeKey: (bizId: string) => `sokopos_retail_theme_${bizId || 'default'}_v2`,
  SELLING_MODE: 'sokopos_selling_mode_v1',
  getTenantHeldOrdersKey: (bizId: string, locId: string) =>
    `sokopos_held_orders_${bizId || 'default'}_${locId || 'default'}_v1`,
};


const BANNED_MOCK_EMAIL_DOMAINS = new Set([
  'sokopos.co.ke',
  'quickchoice.co.ke',
  'example.com',
  'example.org',
  'test.com',
  'demo.com',
  'dummy.com',
]);

export function isValidBusinessOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)) return false;
  const domain = normalized.split('@')[1] || '';
  if (BANNED_MOCK_EMAIL_DOMAINS.has(domain)) {
    return false;
  }
  return true;
}

export function isGoogleEmailAccount(email?: string | null): boolean {
  if (!isValidBusinessOwnerEmail(email)) return false;
  const normalized = (email || '').toLowerCase().trim();

  if (
    normalized.endsWith('@gmail.com') ||
    normalized.endsWith('@googlemail.com') ||
    isVerifiedSuperAdminEmail(normalized)
  ) {
    return true;
  }

  if (auth.currentUser?.email && auth.currentUser.email.toLowerCase().trim() === normalized) {
    const isGoogleProvider = auth.currentUser.providerData?.some(
      (p) => p.providerId === 'google.com'
    );
    if (isGoogleProvider) return true;
  }

  return false;
}

// Backward-compatible export: validates any real owner email (including custom business domains & non-Gmail providers)
export function isRealGoogleAccount(email?: string | null): boolean {
  return isValidBusinessOwnerEmail(email);
}

export function getStableBusinessIdForEmail(email: string): string {
  const normalized = email.toLowerCase().trim();
  if (isVerifiedSuperAdminEmail(normalized)) {
    return 'biz-upfront';
  }
  const cleanPrefix = normalized.replace(/[^a-z0-9]/g, '').substring(0, 12);
  return `biz-${cleanPrefix || 'retail'}`;
}

const OFFLINE_OWNER_VERIFIER_KEY = 'sokopos_offline_owner_verifier_v1';
const OFFLINE_OWNER_ATTEMPTS_KEY = 'sokopos_offline_owner_attempts_v1';
const OFFLINE_OWNER_MAX_ATTEMPTS = 5;
const OFFLINE_OWNER_LOCKOUT_MS = 15 * 60 * 1000;

function withTimeout<T>(promise: Promise<T>, ms: number, fallbackValue: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallbackValue);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallbackValue);
        }
      });
  });
}

function toHexBytes(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

async function deriveOfflineOwnerDigest(password: string, saltBytes: Uint8Array): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes as BufferSource, iterations: 120_000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return toHexBytes(new Uint8Array(bits));
}

function resetOfflineOwnerAttempts(email?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!email) {
      localStorage.removeItem(OFFLINE_OWNER_ATTEMPTS_KEY);
      return;
    }
    const raw = localStorage.getItem(OFFLINE_OWNER_ATTEMPTS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { count: number; lockedUntil: number }>;
    const normalized = email.trim().toLowerCase();
    if (parsed && typeof parsed === 'object' && normalized in parsed) {
      delete parsed[normalized];
      localStorage.setItem(OFFLINE_OWNER_ATTEMPTS_KEY, JSON.stringify(parsed));
    }
  } catch {
    // Ignore storage unavailability
  }
}

async function saveOfflineOwnerVerifier(email: string, password: string): Promise<void> {
  try {
    if (typeof window === 'undefined' || !window.crypto?.subtle) return;
    const normalized = email.trim().toLowerCase();
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const hashHex = await deriveOfflineOwnerDigest(password, salt);
    localStorage.setItem(
      OFFLINE_OWNER_VERIFIER_KEY,
      JSON.stringify({
        email: normalized,
        saltHex: toHexBytes(salt),
        hashHex,
        updatedAt: new Date().toISOString(),
      })
    );
    resetOfflineOwnerAttempts(normalized);
  } catch {
    // Ignore storage/WebCrypto unavailability
  }
}

async function verifyOfflineOwnerPassword(
  email: string,
  password: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (typeof window === 'undefined' || !window.crypto?.subtle) {
      return { ok: false };
    }
    const normalized = email.trim().toLowerCase();
    const now = Date.now();
    let attemptsMap: Record<string, { count: number; lockedUntil: number }> = {};
    try {
      const rawAttempts = localStorage.getItem(OFFLINE_OWNER_ATTEMPTS_KEY);
      if (rawAttempts) {
        const parsedAttempts = JSON.parse(rawAttempts);
        if (parsedAttempts && typeof parsedAttempts === 'object') {
          attemptsMap = parsedAttempts;
        }
      }
    } catch {
      attemptsMap = {};
    }

    const currentRecord = attemptsMap[normalized] || { count: 0, lockedUntil: 0 };
    if (currentRecord.lockedUntil > now) {
      const minsLeft = Math.max(1, Math.ceil((currentRecord.lockedUntil - now) / 60_000));
      return {
        ok: false,
        error: `Too many offline sign-in attempts. Try again in ${minsLeft} minute${minsLeft === 1 ? '' : 's'} or reconnect to the internet.`,
      };
    }

    const raw = localStorage.getItem(OFFLINE_OWNER_VERIFIER_KEY);
    if (!raw) return { ok: false };
    const parsed = JSON.parse(raw) as { email?: string; saltHex?: string; hashHex?: string };
    if (
      !parsed?.email ||
      !parsed?.saltHex ||
      !parsed?.hashHex ||
      parsed.email !== normalized
    ) {
      return { ok: false };
    }
    const computed = await deriveOfflineOwnerDigest(password, fromHexBytes(parsed.saltHex));
    if (computed.length !== parsed.hashHex.length) return { ok: false };
    let diff = 0;
    for (let i = 0; i < computed.length; i++) {
      diff |= computed.charCodeAt(i) ^ parsed.hashHex.charCodeAt(i);
    }
    if (diff === 0) {
      resetOfflineOwnerAttempts(normalized);
      return { ok: true };
    }

    const nextCount = (currentRecord.lockedUntil > 0 && currentRecord.lockedUntil <= now ? 0 : currentRecord.count) + 1;
    const nextLockedUntil = nextCount >= OFFLINE_OWNER_MAX_ATTEMPTS ? now + OFFLINE_OWNER_LOCKOUT_MS : 0;
    attemptsMap[normalized] = { count: nextCount, lockedUntil: nextLockedUntil };
    try {
      localStorage.setItem(OFFLINE_OWNER_ATTEMPTS_KEY, JSON.stringify(attemptsMap));
    } catch {
      // ignore storage quota
    }
    if (nextLockedUntil > now) {
      return {
        ok: false,
        error: 'Too many offline sign-in attempts. Terminal offline unlock is paused for 15 minutes.',
      };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

function applyCustomerCheckoutDeltaList(
  prev: Customer[],
  delta?: CustomerCheckoutDelta | null
): Customer[] {
  if (!delta?.id) return prev;
  return prev.map((c) => {
    if (c.id !== delta.id) return c;
    return {
      ...c,
      totalSpent: Number(((c.totalSpent || 0) + (delta.totalSpentDelta || 0)).toFixed(2)),
      visitCount: (c.visitCount || 0) + (delta.visitCountDelta || 0),
      loyaltyPoints: Math.max(0, (c.loyaltyPoints || 0) + (delta.loyaltyPointsDelta || 0)),
      lastVisitAt: delta.lastVisitAt || c.lastVisitAt,
      updatedAt: delta.updatedAt || c.updatedAt,
    };
  });
}

function applyRollupDeltaList(
  prev: AnalyticsDailyRollup[],
  delta?: BufferedRollupDelta | null
): AnalyticsDailyRollup[] {
  if (!delta?.id) return prev;
  const idx = prev.findIndex((r) => r.id === delta.id);
  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  if (idx === -1) {
    const fresh: AnalyticsDailyRollup = {
      id: delta.id,
      businessId: delta.businessId,
      locationId: delta.locationId,
      locationName: delta.locationName || 'Branch',
      dateKey: delta.dateKey,
      grossSales: round2(delta.grossSales || 0),
      refundsTotal: round2(delta.refundsTotal || 0),
      discountsTotal: round2(delta.discountsTotal || 0),
      netSales: round2(delta.netSales || 0),
      taxTotal: round2(delta.taxTotal || 0),
      cogsTotal: round2(delta.cogsTotal || 0),
      grossProfit: round2(delta.grossProfit || 0),
      operatingExpenses: round2(delta.operatingExpenses || 0),
      transactionCount: Math.round(delta.transactionCount || 0),
      unitsSold: round2(delta.unitsSold || 0),
      mpesaTotal: round2(delta.mpesaTotal || 0),
      cashTotal: round2(delta.cashTotal || 0),
      cardTotal: round2(delta.cardTotal || 0),
      storeCreditTotal: round2(delta.storeCreditTotal || 0),
      loyaltyPointsTotal: Math.round(delta.loyaltyPointsTotal || 0),
      uncostedRevenue: round2(delta.uncostedRevenue || 0),
      updatedAt: delta.updatedAt || new Date().toISOString(),
    };
    return [fresh, ...prev];
  }
  const existing = prev[idx];
  const updated: AnalyticsDailyRollup = {
    ...existing,
    locationName: delta.locationName || existing.locationName,
    grossSales: round2((existing.grossSales || 0) + (delta.grossSales || 0)),
    refundsTotal: round2((existing.refundsTotal || 0) + (delta.refundsTotal || 0)),
    discountsTotal: round2((existing.discountsTotal || 0) + (delta.discountsTotal || 0)),
    netSales: round2((existing.netSales || 0) + (delta.netSales || 0)),
    taxTotal: round2((existing.taxTotal || 0) + (delta.taxTotal || 0)),
    cogsTotal: round2((existing.cogsTotal || 0) + (delta.cogsTotal || 0)),
    grossProfit: round2((existing.grossProfit || 0) + (delta.grossProfit || 0)),
    operatingExpenses: round2((existing.operatingExpenses || 0) + (delta.operatingExpenses || 0)),
    transactionCount: Math.round((existing.transactionCount || 0) + (delta.transactionCount || 0)),
    unitsSold: round2((existing.unitsSold || 0) + (delta.unitsSold || 0)),
    mpesaTotal: round2((existing.mpesaTotal || 0) + (delta.mpesaTotal || 0)),
    cashTotal: round2((existing.cashTotal || 0) + (delta.cashTotal || 0)),
    cardTotal: round2((existing.cardTotal || 0) + (delta.cardTotal || 0)),
    storeCreditTotal: round2((existing.storeCreditTotal || 0) + (delta.storeCreditTotal || 0)),
    loyaltyPointsTotal: Math.round((existing.loyaltyPointsTotal || 0) + (delta.loyaltyPointsTotal || 0)),
    uncostedRevenue: round2((existing.uncostedRevenue || 0) + (delta.uncostedRevenue || 0)),
    updatedAt: delta.updatedAt || new Date().toISOString(),
  };
  const copy = [...prev];
  copy[idx] = updated;
  return copy;
}

export const PosProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Localization
  const t = useCallback((key: string, fallback?: string) => {
    return fallback || key;
  }, []);

  // Guard prevents default INITIAL_* state from overwriting IndexedDB before boot hydration completes
  const isIdbHydratedRef = useRef<boolean>(false);
  // Tracks which business tenant's shift records have been hydrated into memory before allowing shift writes
  const hydratedShiftsBizIdRef = useRef<string | null>(null);
  const authTransitionEpochRef = useRef<number>(0);
  const isTearingDownSessionRef = useRef<boolean>(false);
  const activeManualLoginRef = useRef<boolean>(false);
  const hasInitialAuthSettledRef = useRef<boolean>(false);
  const activeListenersRef = useRef<Set<() => void>>(new Set());
  const authMutexRef = useRef<Promise<void>>(Promise.resolve());

  const registerActiveListener = useCallback((unsub: () => void): (() => void) => {
    activeListenersRef.current.add(unsub);
    return () => {
      activeListenersRef.current.delete(unsub);
      try {
        unsub();
      } catch {
        // Ignore teardown noise
      }
    };
  }, []);

  const runSerializedAuthOp = useCallback(async <T,>(operation: () => Promise<T>): Promise<T> => {
    const previous = authMutexRef.current;
    let release!: () => void;
    authMutexRef.current = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous.catch(() => {});
    try {
      return await operation();
    } finally {
      release();
    }
  }, []);

  const resetClientSessionStateRef = useRef<
    (options?: {
      preserveDemoIntent?: boolean;
      signOutFirebase?: boolean;
      markLoggedOut?: boolean;
      preservePendingCheckout?: boolean;
      preserveOtpSessionForEmail?: string;
    }) => Promise<void>
  >(async () => {});
  const checkoutBridgeRef = useRef<CheckoutBridgeHandle | null>(null);
  const flushR2MirrorSyncRef = useRef<
    | ((
        targetBizId: string,
        options?: {
          products?: Product[];
          deletedIds?: string[];
          categories?: Category[];
          locations?: Location[];
          cashiers?: Cashier[];
          replaceCatalog?: boolean;
          bumpStamp?: boolean;
          source?: 'catalog_mutation' | 'csv_import' | 'periodic_sync';
        }
      ) => Promise<boolean>)
    | null
  >(null);
  const [isAuthTransitioning, setIsAuthTransitioning] = useState<boolean>(false);
  const [lastStaffLoginError, setLastStaffLoginError] = useState<string | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState<number>(0);
  const sessionEpochRef = useRef<number>(sessionEpoch);
  sessionEpochRef.current = sessionEpoch;
  const explicitCashierHandoverRef = useRef<{
    businessId: string;
    cashierId: string;
    sessionEpoch: number;
  } | null>(null);
  const persistedOwnerBackfillRef = useRef<Set<string>>(new Set());
  const [isForeignOutboxDismissed, setIsForeignOutboxDismissed] = useState<boolean>(false);
  const [isStorageHydrated, setIsStorageHydrated] = useState<boolean>(false);
  const [outboxItems, setOutboxItems] = useState<OutboxMutationEntry[]>([]);
  const outboxItemsRef = useRef<OutboxMutationEntry[]>(outboxItems);
  outboxItemsRef.current = outboxItems;
  const [opfsSnapshots, setOpfsSnapshots] = useState<OpfsSnapshotManifest[]>([]);
  const [storageTelemetry, setStorageTelemetry] = useState<StorageQuotaTelemetry>(() => {
    const opfsSupported = isOpfsSupported();
    return {
      engine: opfsSupported ? 'IndexedDB + OPFS' : 'IndexedDB (OPFS Restricted)',
      usageBytes: 0,
      quotaBytes: 0,
      usagePct: 0,
      opfsSupported,
      migratedFromLocalStorageAt: null,
      migratedKeysCount: 0,
      lastSnapshot: null,
    };
  });

  // 1. Multi-Tenant Business Registry (persisted in IndexedDB; starts scoped to sandbox until authenticated)
  const [businesses, setBusinesses] = useState<Business[]>([INITIAL_DEMO_BUSINESS]);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('businesses', businesses).catch((err) =>
      console.warn('IndexedDB businesses persist notice:', err)
    );
  }, [businesses]);

  const isOnlineRef = useRef<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);

  const [localTxCacheStats, setLocalTxCacheStats] = useState<{
    totalCount: number;
    unsyncedCount: number;
    oldestTimestamp: string | null;
    newestTimestamp: string | null;
    retentionDays: number;
  }>({
    totalCount: 0,
    unsyncedCount: 0,
    oldestTimestamp: null,
    newestTimestamp: null,
    retentionDays: LOCAL_TX_RETENTION_DAYS,
  });

  const refreshStorageQuotaTelemetry = useCallback(async (overrideLastSnap?: OpfsSnapshotManifest | null) => {
    const [quota, txStats] = await Promise.all([
      estimateBrowserStorageQuota(),
      getLocalTransactionCacheStats(),
    ]);
    setLocalTxCacheStats(txStats);
    setStorageTelemetry((prev) => ({
      ...prev,
      usageBytes: quota.usageBytes,
      quotaBytes: quota.quotaBytes,
      usagePct: quota.usagePct,
      lastSnapshot: overrideLastSnap !== undefined ? overrideLastSnap : prev.lastSnapshot,
    }));
  }, []);

  const applyAckedOutboxState = useCallback((entry: OutboxMutationEntry) => {
    if (entry.collectionName === 'transactions' && entry.operation === 'upsert') {
      setAllTransactions((prev) =>
        prev.map((t) =>
          t.id === entry.docId
            ? { ...t, syncedToCloud: true, syncTimestamp: t.syncTimestamp || new Date().toISOString() }
            : t
        )
      );
    } else if (entry.collectionName === 'products' && entry.operation === 'upsert') {
      setAllProducts((prev) =>
        prev.map((p) => (p.id === entry.docId ? { ...p, isPendingCloudSync: false } : p))
      );
    } else if (entry.collectionName === 'locations' && entry.operation === 'upsert') {
      setAllLocations((prev) =>
        prev.map((l) => (l.id === entry.docId ? { ...l, isPendingCloudSync: false } : l))
      );
    } else if (entry.collectionName === 'cashiers' && entry.operation === 'upsert') {
      setAllSystemUsers((prev) =>
        prev.map((u) => (u.id === entry.docId ? { ...u, isPendingCloudSync: false } : u))
      );
    }
  }, []);

  const dispatchOutboxEntryImmediately = useCallback(
    async (entry: OutboxMutationEntry) => {
      const isEtimsTask = isEtimsOutboxCollection(entry.collectionName);
      if (isEtimsTask || !isOnlineRef.current) return;

      const staffToken = getStaffTerminalToken();
      const canUseFirebase = Boolean(auth.currentUser) && !isFirestoreQuotaCooldownActive();
      const canUseStaffRelay = !auth.currentUser && Boolean(staffToken);

      if (!canUseFirebase && !canUseStaffRelay) return;

      if (entry.collectionName === 'atomic_sales') {
        const reqPayload = {
          ...(entry.payload as AtomicSaleCommitRequest),
          isOfflineReplay: true,
        };
        const commitRes = await commitAtomicSaleOnServer(reqPayload);
        if (commitRes.ok) {
          await removeOutboxEntries([entry.id]);
          setOutboxItems((prev) => prev.filter((o) => o.id !== entry.id));
          setAllTransactions((prev) => [
            commitRes.transaction,
            ...prev.filter((t) => t.id !== commitRes.transaction.id),
          ]);
          if (commitRes.updatedProducts.length > 0) {
            setAllProducts((prev) => {
              const map = new Map(commitRes.updatedProducts.map((p) => [p.id, p]));
              return prev.map((p) => (map.has(p.id) ? { ...p, ...map.get(p.id)!, isPendingCloudSync: false } : p));
            });
          }
          if (commitRes.updatedCustomer) {
            const cust = commitRes.updatedCustomer;
            setAllCustomers((prev) => prev.map((c) => (c.id === cust.id ? cust : c)));
          } else if (commitRes.customerDelta) {
            setAllCustomers((prev) => applyCustomerCheckoutDeltaList(prev, commitRes.customerDelta));
          }
          if (commitRes.updatedRollup) {
            const rollup = commitRes.updatedRollup as AnalyticsDailyRollup;
            setAllAnalyticsRollups((prev) => {
              const idx = prev.findIndex((r) => r.id === rollup.id);
              if (idx === -1) return [rollup, ...prev];
              const copy = [...prev];
              copy[idx] = rollup;
              return copy;
            });
          } else if (commitRes.rollupDelta) {
            setAllAnalyticsRollups((prev) => applyRollupDeltaList(prev, commitRes.rollupDelta));
          }
        } else if (!commitRes.networkError) {
          if (commitRes.updatedProducts && commitRes.updatedProducts.length > 0) {
            setAllProducts((prev) => {
              const map = new Map(commitRes.updatedProducts!.map((p) => [p.id, p]));
              return prev.map((p) => (map.has(p.id) ? { ...p, ...map.get(p.id)!, isPendingCloudSync: false } : p));
            });
          }
          const isBusinessConflict =
            commitRes.status === 409 &&
            (commitRes.code === 'INSUFFICIENT_STOCK' ||
              commitRes.code === 'INSUFFICIENT_LOYALTY_POINTS' ||
              commitRes.code === 'CREDIT_LIMIT_EXCEEDED' ||
              commitRes.code === 'C2B_ALREADY_CLAIMED');
          const retryable = !(isBusinessConflict || commitRes.status === 400 || commitRes.status === 401 || commitRes.status === 403);
          const nextAttempts = (entry.attempts || 0) + 1;
          const shouldDeadLetter = !retryable || nextAttempts >= entry.maxAttempts;
          const failedEntry: OutboxMutationEntry = {
            ...entry,
            attempts: nextAttempts,
            status: shouldDeadLetter ? 'dead_letter' : 'retry_scheduled',
            nextRetryAt: Date.now() + 5000,
            updatedAt: new Date().toISOString(),
            lastError: commitRes.error,
            errorCode: commitRes.code,
            ...(commitRes.conflicts ? { conflictDetails: commitRes.conflicts } : {}),
          };
          await enqueueOutboxMutations([failedEntry]);
          setOutboxItems((prev) => [failedEntry, ...prev.filter((o) => o.id !== failedEntry.id)]);
        }
        return;
      }

      if (canUseFirebase) {
        const res = await flushOutboxMutationToFirestore(entry);
        if (res.status === 'acked') {
          await removeOutboxEntries([entry.id]);
          setOutboxItems((prev) => prev.filter((o) => o.id !== entry.id));
          applyAckedOutboxState(entry);
        } else if (res.status === 'failed') {
          const nextAttempts = 1;
          const shouldDeadLetter = !res.retryable || nextAttempts >= entry.maxAttempts;
          const failedEntry: OutboxMutationEntry = {
            ...entry,
            attempts: nextAttempts,
            status: shouldDeadLetter ? 'dead_letter' : 'retry_scheduled',
            nextRetryAt: Date.now() + 5000,
            updatedAt: new Date().toISOString(),
            lastError: res.error,
            errorCode: res.errorCode,
          };
          await enqueueOutboxMutations([failedEntry]);
          setOutboxItems((prev) => [failedEntry, ...prev.filter((o) => o.id !== failedEntry.id)]);
          if (entry.collectionName === 'transactions') {
            setAllTransactions((prev) =>
              prev.map((t) => (t.id === entry.docId ? { ...t, syncedToCloud: false } : t))
            );
          }
        } else if (res.status === 'skipped_offline_or_quota') {
          const deferredEntry: OutboxMutationEntry = {
            ...entry,
            status: 'retry_scheduled',
            nextRetryAt: Date.now() + 5 * 60 * 1000,
            updatedAt: new Date().toISOString(),
            lastError: res.reason,
            errorCode: 'quota-cooldown',
          };
          await enqueueOutboxMutations([deferredEntry]);
          setOutboxItems((prev) => [deferredEntry, ...prev.filter((o) => o.id !== deferredEntry.id)]);
          if (entry.collectionName === 'transactions') {
            setAllTransactions((prev) =>
              prev.map((t) => (t.id === entry.docId ? { ...t, syncedToCloud: false } : t))
            );
          }
        }
        return;
      }

      if (canUseStaffRelay) {
        const relayRes = await syncStaffOutboxViaServer(
          [
            {
              id: entry.id,
              collectionName: entry.collectionName,
              docId: entry.docId,
              operation: entry.operation,
              payload: entry.payload,
              ...(entry.scopedFields ? { scopedFields: entry.scopedFields } : {}),
            },
          ],
          staffToken
        );
        if (relayRes.ackedIds.includes(entry.id)) {
          await removeOutboxEntries([entry.id]);
          setOutboxItems((prev) => prev.filter((o) => o.id !== entry.id));
          applyAckedOutboxState(entry);
        } else if (relayRes.unavailable) {
          const deferredEntry: OutboxMutationEntry = {
            ...entry,
            status: 'retry_scheduled',
            nextRetryAt: Date.now() + 60_000,
            updatedAt: new Date().toISOString(),
            lastError: relayRes.error || 'Staff sync relay unavailable; queued for retry.',
            errorCode: relayRes.code || 'staff-relay-unavailable',
          };
          await enqueueOutboxMutations([deferredEntry]);
          setOutboxItems((prev) => [deferredEntry, ...prev.filter((o) => o.id !== deferredEntry.id)]);
        } else {
          const failInfo = relayRes.failed.find((f) => f.id === entry.id);
          const retryable = failInfo ? failInfo.retryable : true;
          const nextAttempts = 1;
          const shouldDeadLetter = !retryable || nextAttempts >= entry.maxAttempts;
          const failedEntry: OutboxMutationEntry = {
            ...entry,
            attempts: nextAttempts,
            status: shouldDeadLetter ? 'dead_letter' : 'retry_scheduled',
            nextRetryAt: Date.now() + 5000,
            updatedAt: new Date().toISOString(),
            lastError: failInfo?.error || relayRes.error || 'Staff sync relay error',
            errorCode: relayRes.code || 'staff-relay-error',
          };
          await enqueueOutboxMutations([failedEntry]);
          setOutboxItems((prev) => [failedEntry, ...prev.filter((o) => o.id !== failedEntry.id)]);
          if (entry.collectionName === 'transactions') {
            setAllTransactions((prev) =>
              prev.map((t) => (t.id === entry.docId ? { ...t, syncedToCloud: false } : t))
            );
          }
        }
      }
    },
    [applyAckedOutboxState]
  );

  const queueMutationToOutbox = useCallback(
    async (params: {
      businessId: string;
      collectionName: OutboxCollectionName;
      docId: string;
      operation: OutboxOperation;
      payload: Record<string, any>;
      scopedFields?: Record<string, any>;
      label?: string;
      immediateDispatch?: boolean;
    }) => {
      if (!params.businessId || isDemoBusinessId(params.businessId)) return;
      const entry = buildOutboxEntry(params);
      setOutboxItems((prev) => [entry, ...prev.filter((o) => o.id !== entry.id)]);
      await enqueueOutboxMutations([entry]);

      if (!isEtimsOutboxCollection(params.collectionName) && params.immediateDispatch !== false) {
        await dispatchOutboxEntryImmediately(entry);
      }
    },
    [dispatchOutboxEntryImmediately]
  );

  // 2. Authentication State
  const [isTerminalDbActivated, setIsTerminalDbActivated] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const isExplicitlyLoggedOut = localStorage.getItem(STORAGE_KEYS.IS_LOGGED_OUT) === 'true';
    const hasLocalSession =
      !isExplicitlyLoggedOut &&
      Boolean(
        localStorage.getItem(STORAGE_KEYS.CURRENT_USER) ||
          localStorage.getItem(STORAGE_KEYS.ACTIVE_BIZ_ID)
      );
    const pathname = (window.location.pathname || '/').toLowerCase();
    const isPrivatePath = pathname.startsWith('/pos');
    const isOAuthRedirect = sessionStorage.getItem('sokopos_redirect_in_progress') === 'true';
    const search = window.location.search || '';
    const hasPaymentCallback =
      search.includes('payment_ref=') || search.includes('reference=') || search.includes('trxref=');
    return hasLocalSession || isPrivatePath || isOAuthRedirect || hasPaymentCallback;
  });
  const activateTerminalSession = useCallback(() => {
    setIsTerminalDbActivated(true);
  }, []);

  const [isFirebaseAuthLoading, setIsFirebaseAuthLoading] = useState<boolean>(true);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firebaseEmailVerifiedState, setFirebaseEmailVerifiedState] = useState<boolean>(false);

  // When logged out or visiting clean, currentUser is null.
  // Never optimistically trust a cached Firebase AuthUser in localStorage before onAuthStateChanged verifies live auth.
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    const isExplicitlyLoggedOut = localStorage.getItem(STORAGE_KEYS.IS_LOGGED_OUT) === 'true';
    if (isExplicitlyLoggedOut) {
      return null;
    }
    const saved = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as AuthUser;
        if (parsed?.authProvider === 'firebase') {
          return null;
        }
        return parsed;
      } catch {
        // fallback
      }
    }
    return null;
  });
  const currentUserRef = useRef<AuthUser | null>(currentUser);
  currentUserRef.current = currentUser;

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(currentUser));
      localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
    } else {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    }
  }, [currentUser]);

  // Enforce uniqueness of businesses at both Google email and tenant ID levels.
  // Prioritizes the account last logged into while deleting any conflicts at Firestore level.
  const prioritizeAccountAndPurgeConflicts = async (
    userEmail: string,
    displayName?: string,
    customStoreName?: string,
    options?: { ignoreCachedBusinesses?: boolean; cachedBusinesses?: Business[] }
  ): Promise<{ winner: Business; purgedCount: number; isExistingAccount: boolean }> => {
    const normalizedEmail = userEmail.toLowerCase().trim();
    const isSuperAdminEmail =
      isVerifiedSuperAdminForUid(auth.currentUser?.uid) ||
      isVerifiedSuperAdminEmail(normalizedEmail);
    const now = new Date().toISOString();

    const fallbackCached = Array.isArray(options?.cachedBusinesses)
      ? options.cachedBusinesses
      : businesses;

    // Verify strictly against owner's businesses in Firestore (falling back cleanly to cached matches when offline)
    let candidateBusinesses = options?.ignoreCachedBusinesses
      ? [...fallbackCached.filter((b) => b.ownerEmail && b.ownerEmail.toLowerCase().trim() === normalizedEmail)]
      : [...fallbackCached];
    const remoteBusinessIds = new Set<string>();
    if (isOnlineRef.current) {
      try {
        const [ownerMatches, superAdminBiz] = await withTimeout(
          Promise.all([
            getBusinessesByOwnerEmailFromFirestore(normalizedEmail),
            isSuperAdminEmail ? getBusinessByIdFromFirestore('biz-upfront') : Promise.resolve(null),
          ]),
          4500,
          [[], null] as [Business[], Business | null]
        );
        const remoteBizs = [...ownerMatches, ...(superAdminBiz ? [superAdminBiz] : [])];
        if (remoteBizs.length > 0) {
          const map = new Map<string, Business>();
          candidateBusinesses.forEach((b) => map.set(b.id, b));
          remoteBizs.forEach((b) => {
            if (b?.id) remoteBusinessIds.add(b.id);
            map.set(b.id, b);
          });
          candidateBusinesses = Array.from(map.values());
        }
      } catch (err) {
        console.warn('Could not fetch remote businesses for uniqueness check:', err);
      }
    }

    // 1. Find all businesses associated with this email in database or local state
    const emailMatches = candidateBusinesses.filter(
      (b) => b.ownerEmail && b.ownerEmail.toLowerCase().trim() === normalizedEmail
    );

    let winner: Business;
    let conflicts: Business[] = [];
    let isExistingAccount = false;

    if (emailMatches.length > 0) {
      isExistingAccount = true;
      // Sort: prioritize the account last logged into (most recent lastLoginAt, fallback to createdAt)
      const sorted = [...emailMatches].sort((a, b) => {
        const aScore = Math.max(
          a.lastLoginAt ? new Date(a.lastLoginAt).getTime() : 0,
          a.createdAt ? new Date(a.createdAt).getTime() : 0
        );
        const bScore = Math.max(
          b.lastLoginAt ? new Date(b.lastLoginAt).getTime() : 0,
          b.createdAt ? new Date(b.createdAt).getTime() : 0
        );
        return bScore - aScore;
      });

      // Maintain existing store identity — each Google account can create only one user account, no duplicates
      winner = { ...sorted[0], lastLoginAt: now };
      conflicts = sorted.slice(1);
    } else if (isSuperAdminEmail) {
      const upfrontBiz = fallbackCached.find((b) => b.id === 'biz-upfront') || INITIAL_BUSINESSES[0];
      winner = { ...upfrontBiz, lastLoginAt: now };
      isExistingAccount = true;
    } else {
      isExistingAccount = false;
      // Self-provision stable business
      const stableBizId = getStableBusinessIdForEmail(normalizedEmail);
      const bizName = customStoreName?.trim() || `${displayName || normalizedEmail.split('@')[0]}'s Store`;
      const capturedAttr = getCapturedReferralAttribution();
      winner = {
        id: stableBizId,
        name: bizName,
        code: bizName.substring(0, 4).toUpperCase().replace(/\s+/g, ''),
        ownerEmail: normalizedEmail,
        ownerName: displayName || 'Business Owner',
        createdAt: now,
        lastLoginAt: now,
        plan: 'free',
        status: 'active',
        currency: 'KES',
        taxNumber: '',
        ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
        ...(capturedAttr?.code ? { referredByCode: capturedAttr.code } : {}),
        ...(capturedAttr ? { referredAt: now } : {}),
      };
    }

    // 2. Also check if any business conflicts on tenant ID (id)
    const idConflicts = candidateBusinesses.filter(
      (b) => b.id === winner.id && b.ownerEmail && b.ownerEmail.toLowerCase() !== normalizedEmail
    );
    if (idConflicts.length > 0) {
      conflicts.push(...idConflicts);
    }

    // Deduplicate conflicts
    const conflictMap = new Map<string, Business>();
    conflicts.forEach((c) => {
      if (c.id !== winner.id) conflictMap.set(c.id, c);
    });
    const uniqueConflicts = Array.from(conflictMap.values());
    const conflictIds = new Set(uniqueConflicts.map((c) => c.id));

    // 3. Update React state: preserve winner (with updated lastLoginAt), remove all conflicts
    // Non-super-admin sessions must NEVER retain biz-upfront or foreign tenants in memory
    setBusinesses((prev) => {
      if (!isSuperAdminEmail) {
        return [winner];
      }
      if (hasAuthoritativeTenantsSyncRef.current && prev.some((b) => b.id === winner.id)) {
        return prev;
      }
      const filtered = prev.filter(
        (b) => !conflictIds.has(b.id) && (b.ownerEmail || '').toLowerCase() !== normalizedEmail
      );
      const nextBizs = [...filtered, winner];
      return nextBizs;
    });

    // 4. Sync winner business document to Firestore cleanly with bounded timeout (skip blocking when offline)
    if (isOnlineRef.current && auth.currentUser && (auth.currentUser.emailVerified || isSuperAdminEmail)) {
      try {
        if (remoteBusinessIds.has(winner.id) && !isSuperAdminEmail) {
          await withTimeout(updateBusinessInFirestore(winner.id, { lastLoginAt: winner.lastLoginAt }), 6500, undefined);
        } else if (isSuperAdminEmail) {
          await withTimeout(saveBusinessToFirestore(winner), 6500, undefined);
        } else {
          const firstEnsure = await withTimeout(
            ensureBusinessDocInFirestore(winner, normalizedEmail, {
              skipInitialGet: !isExistingAccount,
            }),
            6500,
            { ok: false, error: 'Timed out syncing business profile' }
          );
          if (!firstEnsure.ok) {
            await withTimeout(
              ensureBusinessDocInFirestore(winner, normalizedEmail, {
                skipInitialGet: false,
              }),
              6500,
              { ok: false, error: 'Timed out retrying business profile sync' }
            );
          }
        }
      } catch (e) {
        console.warn('Firestore sync winner note:', e);
      }
      if (uniqueConflicts.length > 0) {
        deleteBusinessConflictsFromFirestore(uniqueConflicts).catch((e) => {
          console.warn('Firestore delete conflicts note:', e);
        });
      }
    }

    // Safely invoke ensureTenantDefaults if initialized (runs after winner business doc exists in Firestore)
    try {
      if (typeof ensureTenantDefaults === 'function') {
        ensureTenantDefaults(winner);
      }
    } catch (e) {
      console.warn('Tenant defaults bootstrap notice:', e);
    }

    return { winner, purgedCount: uniqueConflicts.length, isExistingAccount };
  };

  const finalizeReferralAttribution = async (params: {
    uid: string;
    email: string;
    name?: string;
    businessId?: string;
    businessName?: string;
    planId?: string;
    idToken?: string;
    isSuperAdminEmail?: boolean;
  }): Promise<void> => {
    if (params.isSuperAdminEmail || !isOnlineRef.current) return;
    const attr = getCapturedReferralAttribution();
    const isPartnerPending = Boolean(
      typeof sessionStorage !== 'undefined' &&
        sessionStorage.getItem('sokopos_pending_partner_registration')
    );
    try {
      const res = await recordReferralAttribution(
        {
          referralIdentifier: attr?.identifier,
          referredByCode: attr?.code,
          referredByAffiliateId: attr?.affiliateId,
          businessId: params.businessId && params.businessId !== 'biz-upfront' ? params.businessId : undefined,
          businessName: params.businessName,
          signupType: isPartnerPending ? 'partner' : 'store',
          planId: params.planId || 'free',
          name: params.name,
        },
        params.idToken
      );
      if (
        res.status === 'attributed' ||
        res.status === 'already_attributed' ||
        res.status === 'self_referral'
      ) {
        clearCapturedReferralCode();
      }
    } catch {
      // keep captured attribution in browser storage for retry
    }
  };

  // Firebase Real Connection Validation & Auth State Synchronizer
  useEffect(() => {
    // Safety watchdog: resolves initial loading state if Firebase Auth persistence takes longer than 4.5s
    const watchdogTimer = setTimeout(() => {
      if (!hasInitialAuthSettledRef.current) {
        setIsFirebaseAuthLoading(false);
      }
    }, 4500);

    const unsubscribe = onAuthStateChanged(auth, async (fbUser: FirebaseUser | null) => {
      hasInitialAuthSettledRef.current = true;
      clearTimeout(watchdogTimer);
      if (isTearingDownSessionRef.current || activeManualLoginRef.current) {
        if (!activeManualLoginRef.current && !isTearingDownSessionRef.current) {
          setIsFirebaseAuthLoading(false);
        }
        return;
      }
      const eventEpoch = authTransitionEpochRef.current;

      setFirebaseUser(fbUser);
      setFirebaseEmailVerifiedState(Boolean(fbUser?.emailVerified));
      if (!fbUser || !fbUser.email) {
        clearCachedSuperAdminSession();
        const isStaffCustomToken = Boolean(fbUser && fbUser.uid.startsWith('staff:'));
        if (!isStaffCustomToken && currentUserRef.current?.authProvider === 'firebase') {
          setCurrentUser(null);
        }
        setIsFirebaseAuthLoading(false);
        return;
      }

      // If user explicitly signed out, do not auto-login
      const isExplicitlyLoggedOut = localStorage.getItem(STORAGE_KEYS.IS_LOGGED_OUT) === 'true';
      if (isExplicitlyLoggedOut) {
        setIsFirebaseAuthLoading(false);
        return;
      }
      // Clear logged out flag since an authentic Firebase user is active
      localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
      setIsTerminalDbActivated(true);

      setIsFirebaseAuthLoading(true);
      try {
        const normalizedEmail = fbUser.email.toLowerCase().trim();
        const serverRole = await verifySuperAdminSessionWithServer(fbUser);
        if (authTransitionEpochRef.current !== eventEpoch || isTearingDownSessionRef.current || activeManualLoginRef.current) {
          return;
        }
        const isSuperAdminEmail = serverRole.isSuperAdmin;

        // Enforce email verification gate before granting tenant/super-admin access or querying Firestore
        if (!fbUser.emailVerified && !isSuperAdminEmail) {
          setPendingVerificationEmail(fbUser.email);
          return;
        }

        setPendingVerificationEmail(null);

        let tokenResult = await fbUser.getIdTokenResult().catch(() => null);
        if (authTransitionEpochRef.current !== eventEpoch || isTearingDownSessionRef.current || activeManualLoginRef.current) {
          return;
        }
        let idToken = tokenResult?.token || '';
        if (isOnlineRef.current && fbUser.emailVerified && tokenResult?.claims?.email_verified !== true) {
          try {
            idToken = await withTimeout(fbUser.getIdToken(true), 4000, idToken);
            tokenResult = (await fbUser.getIdTokenResult().catch(() => tokenResult)) || tokenResult;
          } catch {
            // Retain cached token offline/on transient network stall
          }
          if (authTransitionEpochRef.current !== eventEpoch || isTearingDownSessionRef.current || activeManualLoginRef.current) {
            return;
          }
        }
        const expirationTime = tokenResult?.expirationTime
          ? new Date(tokenResult.expirationTime).getTime()
          : Date.now() + 3600 * 1000;

        const signInProvider =
          tokenResult?.signInProvider || (tokenResult?.claims as any)?.firebase?.sign_in_provider;
        if (
          isOnlineRef.current &&
          signInProvider === 'password' &&
          !hasPasswordOtpSessionVerified(normalizedEmail, {
            uid: fbUser.uid,
            authTime: tokenResult?.authTime,
          })
        ) {
          const otpCaps = await fetchEmailOtpCapabilities().catch(() => null);
          if (authTransitionEpochRef.current !== eventEpoch || isTearingDownSessionRef.current || activeManualLoginRef.current) {
            return;
          }
          if (otpCaps?.mandatoryEmailPasswordOtp) {
            await firebaseSignOut(auth).catch(() => {});
            clearAllPasswordOtpSessionMarkers();
            localStorage.setItem(STORAGE_KEYS.IS_LOGGED_OUT, 'true');
            setPendingVerificationEmail(null);
            setFirebaseUser(null);
            setFirebaseEmailVerifiedState(false);
            setCurrentUser(null);
            setIsFirebaseAuthLoading(false);
            showToast(
              'Mandatory 6-digit email verification is required for every password sign-in. Please sign in again.',
              'info'
            );
            return;
          }
        }

        const pendingStoreName = sessionStorage.getItem('sokopos_pending_store_name') || undefined;
        if (pendingStoreName) {
          sessionStorage.removeItem('sokopos_pending_store_name');
        }

        // Prioritize account last logged into & ensure business doc exists in Firestore before subscribing
        const { winner: matchedBiz } = await prioritizeAccountAndPurgeConflicts(
          normalizedEmail,
          fbUser.displayName || undefined,
          pendingStoreName,
          { ignoreCachedBusinesses: true, cachedBusinesses: businesses }
        );
        if (authTransitionEpochRef.current !== eventEpoch || isTearingDownSessionRef.current || activeManualLoginRef.current) {
          return;
        }

        const targetBizId = isSuperAdminEmail ? 'biz-upfront' : matchedBiz.id;

        const role: UserRole = isSuperAdminEmail
          ? 'super_admin'
          : matchedBiz
          ? 'business_owner'
          : 'manager';

        const authUser: AuthUser = {
          id: fbUser.uid,
          firebaseUid: fbUser.uid,
          email: fbUser.email,
          name: fbUser.displayName || (isSuperAdminEmail ? 'Platform Support' : 'Google User'),
          initials: (fbUser.displayName || (isSuperAdminEmail ? 'PS' : fbUser.email.substring(0, 2))).substring(0, 2).toUpperCase(),
          avatarUrl: fbUser.photoURL || undefined,
          authProvider: 'firebase',
          role,
          businessId: targetBizId,
          businessName: matchedBiz?.name || (isSuperAdminEmail ? 'Upfront Retail Solutions' : 'Business Account'),
          createdAt: fbUser.metadata.creationTime || new Date().toISOString(),
          idToken,
          tokenExpiresAt: expirationTime,
          sessionStatus: 'verified',
        };

        const capturedAttr = isSuperAdminEmail ? null : getCapturedReferralAttribution();
        let cloudUserProfile: UserProfileDoc | null = null;
        if (isOnlineRef.current) {
          const profilePayload = {
            uid: fbUser.uid,
            email: fbUser.email,
            role,
            businessId: targetBizId,
            displayName: fbUser.displayName || '',
            ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
            ...(capturedAttr?.code ? { referredByCode: capturedAttr.code } : {}),
            ...(capturedAttr ? { referredAt: new Date().toISOString() } : {}),
          };
          const [savedProfile, fetchedProfile] = await Promise.all([
            withTimeout(saveUserProfileToFirestore(profilePayload), 6500, false),
            withTimeout(getUserProfileFromFirestore(fbUser.uid), 3500, null),
          ]);
          cloudUserProfile = fetchedProfile;
          if (!savedProfile) {
            await withTimeout(saveUserProfileToFirestore(profilePayload), 6500, false);
          }
        }
        if (authTransitionEpochRef.current !== eventEpoch || isTearingDownSessionRef.current || activeManualLoginRef.current) {
          return;
        }
        const hydratedCustomUrl =
          cloudUserProfile?.avatarUrl && isCdnHttpsUrl(cloudUserProfile.avatarUrl)
            ? cloudUserProfile.avatarUrl
            : '';
        const hydratedDisplayName = cloudUserProfile?.displayName
          ? sanitizeDisplayName(cloudUserProfile.displayName)
          : undefined;
        const hydratedAuthUser: AuthUser = {
          ...authUser,
          ...(hydratedDisplayName ? { displayName: hydratedDisplayName } : {}),
          ...(cloudUserProfile?.avatarColor
            ? { avatarColor: normalizeAvatarColorClass(cloudUserProfile.avatarColor) }
            : { avatarColor: isSuperAdminEmail ? 'bg-slate-800' : DEFAULT_AVATAR_COLOR }),
          avatarUrl: hydratedCustomUrl || fbUser.photoURL || undefined,
          ...(hydratedCustomUrl && cloudUserProfile?.avatarR2Key
            ? { avatarR2Key: cloudUserProfile.avatarR2Key }
            : {}),
          initials: deriveInitials(hydratedDisplayName || authUser.name, authUser.initials),
        };
        void finalizeReferralAttribution({
          uid: fbUser.uid,
          email: fbUser.email,
          name: fbUser.displayName || undefined,
          businessId: targetBizId,
          businessName: matchedBiz?.name,
          planId: matchedBiz?.plan,
          idToken,
          isSuperAdminEmail,
        });

        const prevUid = currentUserRef.current?.firebaseUid || currentUserRef.current?.id || null;
        isIdbHydratedRef.current = true;
        setIsForeignOutboxDismissed(false);
        setCurrentUser(hydratedAuthUser);
        setActiveBusinessIdState(targetBizId);
        localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, targetBizId);
        if (prevUid !== fbUser.uid) {
          explicitCashierHandoverRef.current = null;
          setSessionEpoch((prev) => prev + 1);
        }
      } catch (tokenErr) {
        console.error('Error obtaining Firebase ID token:', tokenErr);
      } finally {
        setIsFirebaseAuthLoading(false);
      }
    });

    return () => {
      clearTimeout(watchdogTimer);
      unsubscribe();
    };
  }, []);

  const isSuperAdmin = currentUser?.role === 'super_admin';

  // 3. Active Business Scoping
  const [activeBusinessIdState, setActiveBusinessIdState] = useState<string>(() => {
    const isExplicitlyLoggedOut = localStorage.getItem(STORAGE_KEYS.IS_LOGGED_OUT) === 'true';
    if (isExplicitlyLoggedOut) {
      return INITIAL_DEMO_BUSINESS.id;
    }
    const saved = localStorage.getItem(STORAGE_KEYS.ACTIVE_BIZ_ID);
    if (saved && saved !== 'biz-soko' && saved !== 'biz-quickmart') {
      if (saved === 'biz-upfront' && currentUser?.role !== 'super_admin') {
        return currentUser?.businessId || INITIAL_DEMO_BUSINESS.id;
      }
      return saved;
    }
    return currentUser?.businessId || INITIAL_DEMO_BUSINESS.id;
  });

  // Automatic System Cleanup: Purge all accounts and data lacking a real Google account once IndexedDB finishes hydrating
  useEffect(() => {
    if (!isStorageHydrated) return;

    const latestBusinesses = businessesRef.current;
    const activeUser = currentUserRef.current;
    const isSA = activeUser?.role === 'super_admin';
    const unverifiedIds = new Set<string>();
    const activeCredBizId =
      activeUser?.authProvider === 'credentials' ? activeUser.businessId : null;
    latestBusinesses.forEach((b) => {
      if (
        !isSA &&
        b.id !== 'biz-demo' &&
        b.id !== activeCredBizId &&
        (!isValidBusinessOwnerEmail(b.ownerEmail) || b.id === 'biz-soko' || b.id === 'biz-quickmart')
      ) {
        unverifiedIds.add(b.id);
      }
    });
    unverifiedIds.add('biz-soko');
    unverifiedIds.add('biz-quickmart');
    unverifiedIds.delete('biz-demo');
    unverifiedIds.delete('biz-upfront');

    const hasForbiddenUpfront =
      Boolean(activeUser) && !isSA && latestBusinesses.some((b) => b.id === 'biz-upfront');
    const validBusinesses = latestBusinesses.filter(
      (b) => !unverifiedIds.has(b.id) && (isSA || !activeUser || b.id !== 'biz-upfront')
    );

    if (
      latestBusinesses.length !== validBusinesses.length ||
      hasForbiddenUpfront ||
      unverifiedIds.has(activeBusinessIdState) ||
      (Boolean(activeUser) && !isSA && activeBusinessIdState === 'biz-upfront')
    ) {
      setBusinesses((prev) => {
        const filtered = prev.filter(
          (b) => !unverifiedIds.has(b.id) && (isSA || !activeUser || b.id !== 'biz-upfront')
        );
        if (filtered.length > 0) return filtered;
        return isSA ? INITIAL_BUSINESSES : [INITIAL_DEMO_BUSINESS];
      });

      if (
        unverifiedIds.has(activeBusinessIdState) ||
        (Boolean(activeUser) && !isSA && activeBusinessIdState === 'biz-upfront')
      ) {
        const safeFallbackBizId =
          activeUser?.businessId && activeUser.businessId !== 'biz-upfront'
            ? activeUser.businessId
            : isSA
            ? 'biz-upfront'
            : INITIAL_DEMO_BUSINESS.id;
        setActiveBusinessIdState(safeFallbackBizId);
        localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, safeFallbackBizId);
      }

      setAllSystemUsers((prev) => prev.filter((u) => !unverifiedIds.has(u.businessId)));
      setAllLocations((prev) => prev.filter((l) => !unverifiedIds.has(l.businessId)));
      setAllProducts((prev) => prev.filter((p) => !unverifiedIds.has(p.businessId)));
      setAllCategories((prev) => prev.filter((c) => !unverifiedIds.has(c.businessId)));
      setAllTransactions((prev) => prev.filter((t) => !unverifiedIds.has(t.businessId)));
      setAllCustomers((prev) => prev.filter((c) => !unverifiedIds.has(c.businessId)));
      setAllShifts((prev) => prev.filter((s) => !unverifiedIds.has(s.businessId)));

      if (auth.currentUser && isCurrentUserSuperAdmin()) {
        for (const bId of unverifiedIds) {
          deleteBusinessFromFirestore(bId).catch((e) => console.warn('Clean startup biz from firestore:', e));
          purgeTenantAllDataFromFirestore(bId).catch((e) => console.warn('Clean startup tenant data from firestore:', e));
        }
      }
    }
  }, [isStorageHydrated]);

  // Strict Data-Access Isolation Enforcement:
  // Non-super-admin users CANNOT view or query any business other than their assigned tenant.
  const activeBusinessId = useMemo(() => {
    if (!isSuperAdmin && currentUser?.businessId) {
      return currentUser.businessId;
    }
    if (!isSuperAdmin && activeBusinessIdState === 'biz-upfront') {
      return INITIAL_DEMO_BUSINESS.id;
    }
    return activeBusinessIdState;
  }, [isSuperAdmin, currentUser?.businessId, activeBusinessIdState]);

  const currentBusiness = useMemo(() => {
    const list = Array.isArray(businesses) ? businesses : [];
    const matched = list.find((b) => b.id === activeBusinessId);
    if (matched && (matched.id !== 'biz-upfront' || isSuperAdmin)) {
      return matched;
    }
    if (Boolean(currentUser?.isDemoSession) || activeBusinessId === 'biz-demo') {
      return list.find((b) => b.id === 'biz-demo') || INITIAL_DEMO_BUSINESS;
    }
    if (isSuperAdmin) {
      return list.find((b) => b.id === 'biz-upfront') || list[0] || INITIAL_BUSINESSES[0];
    }
    if (currentUser && currentUser.businessId && currentUser.businessId !== 'biz-upfront') {
      const emailPrefix = (currentUser.email || '').split('@')[0] || 'My Store';
      const platformBizName = (
        list.find((b) => b.id === 'biz-upfront') || INITIAL_BUSINESSES[0]
      )?.name;
      const isStalePlatformLabel =
        Boolean(platformBizName) &&
        currentUser.businessName?.trim().toLowerCase() === platformBizName.trim().toLowerCase();
      const fallbackName =
        currentUser.businessName && !isStalePlatformLabel
          ? currentUser.businessName
          : `${currentUser.name || emailPrefix}'s Store`;
      return {
        id: currentUser.businessId,
        name: fallbackName,
        code: fallbackName.substring(0, 4).toUpperCase().replace(/\s+/g, '') || 'SHOP',
        ownerEmail: currentUser.email,
        ownerName: currentUser.name || 'Business Owner',
        createdAt: currentUser.createdAt || new Date().toISOString(),
        plan: 'free',
        status: 'active',
        currency: 'KES',
        taxNumber: '',
      } as Business;
    }
    return list.find((b) => b.id !== 'biz-upfront') || INITIAL_DEMO_BUSINESS;
  }, [businesses, activeBusinessId, isSuperAdmin, currentUser]);

  // Primitive identity & memoized tenant authorization keys (prevents listener teardown on array/object updates)
  const businessesRef = useRef<Business[]>(businesses);
  businessesRef.current = businesses;
  const currentBusinessRef = useRef<Business>(currentBusiness);
  currentBusinessRef.current = currentBusiness;

  useEffect(() => {
    registerTenantPermissionSelfHeal(async (bizId: string) => {
      const fbUser = auth.currentUser;
      if (!fbUser || !fbUser.email || isDemoBusinessId(bizId)) return false;
      try {
        const tokenRes = await fbUser.getIdTokenResult().catch(() => null);
        if (fbUser.emailVerified && tokenRes?.claims?.email_verified !== true) {
          await fbUser.getIdToken(true).catch(() => {});
        }
        const normalizedEmail = fbUser.email.trim().toLowerCase();
        const isSuperAdminEmail = isVerifiedSuperAdminForUid(fbUser.uid);
        if (!fbUser.emailVerified && !isSuperAdminEmail) {
          return false;
        }
        const activeBiz =
          currentBusinessRef.current?.id === bizId
            ? currentBusinessRef.current
            : businessesRef.current.find((b) => b.id === bizId);
        if (
          !isSuperAdminEmail &&
          activeBiz &&
          activeBiz.ownerEmail?.toLowerCase().trim() === normalizedEmail
        ) {
          await withTimeout(
            ensureBusinessDocInFirestore(activeBiz, normalizedEmail, { skipInitialGet: false }),
            6500,
            { ok: false, error: 'Timed out healing business record' }
          );
        }
        const role: UserRole = isSuperAdminEmail
          ? 'super_admin'
          : currentUserRef.current?.role || 'business_owner';
        const targetBizId = isSuperAdminEmail ? 'biz-upfront' : bizId;
        const saved = await withTimeout(
          saveUserProfileToFirestore({
            uid: fbUser.uid,
            email: fbUser.email,
            role,
            businessId: targetBizId,
            displayName: fbUser.displayName || '',
          }),
          6500,
          false
        );
        return Boolean(saved);
      } catch {
        return false;
      }
    });
    return () => registerTenantPermissionSelfHeal(null);
  }, []);

  const firebaseUid = firebaseUser?.uid || null;
  const firebaseEmail = (firebaseUser?.email || '').toLowerCase().trim();
  const firebaseEmailVerified = firebaseUser
    ? Boolean(firebaseUser.emailVerified) || firebaseEmailVerifiedState
    : false;

  const hasAuthenticatedUser = Boolean(currentUser);
  const currentUserFirebaseUid = currentUser?.firebaseUid || null;
  const currentUserProvider = currentUser?.authProvider || null;
  const currentUserRole = currentUser?.role || null;
  const currentUserBusinessId = currentUser?.businessId || null;

  const isStaffPinFirebaseSession = Boolean(
    firebaseUid &&
      firebaseUid.startsWith('staff:') &&
      currentUserProvider === 'credentials' &&
      currentUserFirebaseUid === firebaseUid &&
      currentUserBusinessId &&
      currentUserBusinessId === activeBusinessId &&
      !isDemoBusinessId(activeBusinessId)
  );

  const hasStaffRelaySession = Boolean(
    currentUserProvider === 'credentials' &&
      currentUserBusinessId &&
      currentUserBusinessId === activeBusinessId &&
      !isDemoBusinessId(activeBusinessId) &&
      getStaffTerminalToken()
  );

  const hasActiveCloudSession = Boolean(
    currentUser && !isDemoBusinessId(activeBusinessId) && (firebaseUid || hasStaffRelaySession)
  );

  const activeTargetBusiness = useMemo(
    () => (Array.isArray(businesses) ? businesses.find((b) => b.id === activeBusinessId) || null : null),
    [businesses, activeBusinessId]
  );
  const activeTargetOwnerEmail = (activeTargetBusiness?.ownerEmail || '').toLowerCase().trim();
  const hasActiveTargetBusiness = Boolean(activeTargetBusiness) && currentBusiness?.id === activeBusinessId;

  const isActiveTenantSubscriptionAuthorized = useMemo(() => {
    if (!hasAuthenticatedUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
      return false;
    }
    if (isStaffPinFirebaseSession) {
      return true;
    }
    if (!firebaseUid) {
      return false;
    }
    const isSA =
      isVerifiedSuperAdminForUid(firebaseUid) || currentUserRole === 'super_admin';
    if (isSA) return true;
    if (!firebaseEmailVerified) return false;
    if (activeBusinessId === 'biz-upfront') return false;
    if (currentUserProvider !== 'firebase' || currentUserFirebaseUid !== firebaseUid) {
      return false;
    }
    const ownsActiveBiz = Boolean(activeTargetOwnerEmail && activeTargetOwnerEmail === firebaseEmail);
    if (currentUserBusinessId !== activeBusinessId && !ownsActiveBiz) return false;
    if (activeTargetOwnerEmail && !ownsActiveBiz) return false;
    return true;
  }, [
    firebaseUid,
    firebaseEmail,
    firebaseEmailVerified,
    hasAuthenticatedUser,
    activeBusinessId,
    currentUserRole,
    currentUserProvider,
    currentUserFirebaseUid,
    currentUserBusinessId,
    activeTargetOwnerEmail,
    isStaffPinFirebaseSession,
  ]);

  const setActiveBusinessId = (bizId: string) => {
    if (!isSuperAdmin && currentUser && currentUser.businessId !== bizId) {
      showToast('Access denied: You cannot switch to another business tenant.', 'error');
      return;
    }
    explicitCashierHandoverRef.current = null;
    setActiveBusinessIdState(bizId);
    localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, bizId);
    if (isSuperAdmin) {
      logSuperAdminAction(
        bizId,
        'business',
        bizId,
        'switch_tenant',
        `Switched active management tenant to ${businesses.find((b) => b.id === bizId)?.name || bizId}`,
        null,
        { targetBusinessId: bizId }
      );
    }
  };

  // 4. Toast notifications (Framer Motion stack)
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const existingTimer = toastTimersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (
      text: string,
      type: 'success' | 'error' | 'info' | 'warning' = 'success',
      duration: number = 3600
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const now = Date.now();

      setToasts((prev) => {
        // Deduplicate identical message triggered within 600ms
        const recentDup = prev.find((item) => item.text === text && now - item.createdAt < 600);
        if (recentDup) return prev;
        const next = [...prev, { id, text, type, duration, createdAt: now }];
        // Keep at most 4 stacked toasts
        return next.slice(-4);
      });

      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, duration);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  // 4b. Appointed Public Demo Cashier State (Configured by Super Admin)
  const [appointedDemoCashierId, setAppointedDemoCashierId] = useState<string>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.APPOINTED_DEMO_CASHIER_ID);
    if (saved) return saved;
    return currentBusiness?.appointedDemoCashierId || DEFAULT_APPOINTED_DEMO_CASHIER_ID;
  });

  const isDemoSession = Boolean(currentUser?.isDemoSession || activeBusinessId === 'biz-demo');

  const requiresLegalConsent = useMemo(() => {
    if (!currentUser || !isStorageHydrated || isFirebaseAuthLoading) return false;
    if (isSuperAdmin || isDemoSession) return false;
    if (!currentBusiness?.id || currentBusiness.id === 'biz-demo' || currentBusiness.id === 'biz-upfront') {
      return false;
    }
    return !hasValidBusinessLegalConsent(currentBusiness.legalConsent);
  }, [
    currentUser,
    isStorageHydrated,
    isFirebaseAuthLoading,
    isSuperAdmin,
    isDemoSession,
    currentBusiness?.id,
    currentBusiness?.legalConsent,
  ]);

  // 4c. Pricing Architecture & Subscription Entitlement Engine (persisted in IndexedDB)
  const [pricingTiers, setPricingTiers] = useState<PricingTier[]>(DEFAULT_PRICING_TIERS);
  const [pricingSyncStatus, setPricingSyncStatus] = useState<'idle' | 'saving' | 'synced' | 'error'>('idle');
  const [pricingSyncError, setPricingSyncError] = useState<string | null>(null);
  const pricingTiersRef = useRef<PricingTier[]>(pricingTiers);
  const pricingSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPricingToastAtRef = useRef<number>(0);

  useEffect(() => {
    pricingTiersRef.current = pricingTiers;
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('pricing_tiers', pricingTiers).catch((err) =>
      console.warn('IndexedDB pricing tiers persist notice:', err)
    );
  }, [pricingTiers]);

  // On-demand pricing tiers fetcher (respects 24h client cache; avoids continuous idle Firestore listeners)
  const refreshPricingTiers = useCallback(
    async (forceRefresh = false): Promise<PricingTier[]> => {
      try {
        const remote = await getPricingTiersFromFirestore(forceRefresh);
        if (remote?.tiers && remote.tiers.length > 0) {
          if (!pricingSaveTimerRef.current) {
            pricingTiersRef.current = remote.tiers;
            setPricingTiers(remote.tiers);
            setPricingSyncStatus('synced');
            setPricingSyncError(null);
          }
          return remote.tiers;
        }
      } catch (err: any) {
        console.warn('On-demand pricing tiers fetch notice:', err);
      }
      return pricingTiersRef.current;
    },
    []
  );

  useEffect(() => {
    return () => {
      if (pricingSaveTimerRef.current) {
        clearTimeout(pricingSaveTimerRef.current);
        pricingSaveTimerRef.current = null;
      }
    };
  }, []);

  const persistPricingTiersSnapshot = useCallback(
    async (tiersToSave: PricingTier[], toastMessageText?: string) => {
      setPricingSyncStatus('saving');
      setPricingSyncError(null);
      const res = await savePricingTiersToFirestore(
        tiersToSave,
        auth.currentUser?.email || currentUser?.email || PLATFORM_SUPPORT_EMAIL
      );
      if (res.ok) {
        setPricingSyncStatus('synced');
        setPricingSyncError(null);
        void (async () => {
          try {
            const token = await auth.currentUser?.getIdToken();
            if (!token) return;
            await fetch(resolveApiUrl('/api/admin/pricing-tiers/invalidate-cache'), {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
              },
            });
          } catch {
            // Non-blocking server cache invalidation
          }
        })();
        const now = Date.now();
        if (toastMessageText && now - lastPricingToastAtRef.current > 2000) {
          lastPricingToastAtRef.current = now;
          showToast(toastMessageText, 'success');
        }
      } else {
        setPricingSyncStatus('error');
        setPricingSyncError(res.error || 'Cloud sync requires verified Platform Support Google sign-in.');
        const now = Date.now();
        if (now - lastPricingToastAtRef.current > 4000) {
          lastPricingToastAtRef.current = now;
          showToast(
            `Saved locally, but cloud pricing sync failed: ${res.error || 'Verify Platform Support sign-in.'}`,
            'warning'
          );
        }
      }
    },
    [currentUser?.email, showToast]
  );

  const updatePricingTier = useCallback(
    (tierId: string, updates: Partial<PricingTier>) => {
      const nextTiers = pricingTiersRef.current.map((t) =>
        t.id === tierId ? { ...t, ...updates } : t
      );
      pricingTiersRef.current = nextTiers;
      setPricingTiers(nextTiers);
      setPricingSyncStatus('saving');
      setPricingSyncError(null);

      if (pricingSaveTimerRef.current) {
        clearTimeout(pricingSaveTimerRef.current);
      }
      pricingSaveTimerRef.current = setTimeout(() => {
        pricingSaveTimerRef.current = null;
        void persistPricingTiersSnapshot(
          pricingTiersRef.current,
          'Pricing updated and synced live to all devices'
        );
      }, 500);
    },
    [persistPricingTiersSnapshot]
  );

  const resetPricingTiersToDefault = useCallback(() => {
    if (pricingSaveTimerRef.current) {
      clearTimeout(pricingSaveTimerRef.current);
      pricingSaveTimerRef.current = null;
    }
    pricingTiersRef.current = DEFAULT_PRICING_TIERS;
    setPricingTiers(DEFAULT_PRICING_TIERS);
    void persistPricingTiersSnapshot(
      DEFAULT_PRICING_TIERS,
      'Pricing tiers reset to defaults and synced globally'
    );
  }, [persistPricingTiersSnapshot]);

  const entitlements = useMemo<SubscriptionEntitlements>(
    () => resolveBusinessEntitlements(currentBusiness, pricingTiers),
    [currentBusiness, pricingTiers]
  );

  const [upgradePrompt, setUpgradePrompt] = useState<UpgradePromptRequest | null>(null);

  const openUpgradePrompt = useCallback((req: UpgradePromptRequest) => {
    setUpgradePrompt(req);
  }, []);

  const closeUpgradePrompt = useCallback(() => {
    setUpgradePrompt(null);
  }, []);

  const requireCapability = useCallback(
    (cap: SubscriptionCapabilityKey, customContext?: Partial<UpgradePromptRequest>): boolean => {
      if (isSuperAdmin || entitlements.capabilities[cap]) {
        return true;
      }
      const meta = CAPABILITY_LABELS[cap];
      const requiredTier = customContext?.requiredTier || CAPABILITY_MIN_TIER[cap];
      soundFx.playError();
      setUpgradePrompt({
        title: customContext?.title || meta.title,
        description: customContext?.description || meta.description,
        requiredTier,
        featureLabel: customContext?.featureLabel || meta.title,
        capabilityKey: customContext?.capabilityKey || cap,
        quotaMetric: customContext?.quotaMetric,
      });
      return false;
    },
    [isSuperAdmin, entitlements.capabilities]
  );

  const verifyTenantQuotaOnServer = useCallback(
    async (
      resource: 'branch' | 'product',
      additionalCount: number = 1,
      docId?: string
    ): Promise<{
      allowed: boolean;
      offlineFallback?: boolean;
      code?: string;
      error?: string;
      used?: number;
      limit?: number;
      requiredTier?: CanonicalTierId;
    }> => {
      if (
        !isOnlineRef.current ||
        !auth.currentUser ||
        isSuperAdmin ||
        isDemoBusinessId(activeBusinessId)
      ) {
        return { allowed: true, offlineFallback: true };
      }
      try {
        const idToken = await auth.currentUser.getIdToken();
        if (!idToken) return { allowed: true, offlineFallback: true };
        const resp = await fetch(resolveApiUrl('/api/entitlements/check-quota'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            businessId: activeBusinessId,
            resource,
            additionalCount,
            docId,
          }),
        });
        if (resp.status === 403) {
          const data = await resp.json().catch(() => ({}));
          return {
            allowed: false,
            code: typeof data?.code === 'string' ? data.code : 'QUOTA_EXCEEDED',
            error: typeof data?.error === 'string' ? data.error : undefined,
            used: typeof data?.used === 'number' ? data.used : undefined,
            limit: typeof data?.limit === 'number' ? data.limit : undefined,
            requiredTier: data?.requiredTier ? normalizePlanTier(data.requiredTier) : undefined,
          };
        }
        return { allowed: true };
      } catch {
        // Preserve offline-first resilience when network or server is unreachable
        return { allowed: true, offlineFallback: true };
      }
    },
    [activeBusinessId, isSuperAdmin]
  );

  // Tenant Loyalty Points Configuration (Controlled by Store Owner)
  const loyaltySettings: BusinessLoyaltySettings = useMemo(() => {
    return {
      ...DEFAULT_LOYALTY_SETTINGS,
      ...(currentBusiness?.loyaltySettings || {}),
    };
  }, [currentBusiness?.loyaltySettings]);

  const updateLoyaltySettings = async (settings: Partial<BusinessLoyaltySettings>): Promise<boolean> => {
    if (!currentBusiness) return false;
    if (!isSuperAdmin && !requireCapability('loyaltyAndStoreCredit')) {
      return false;
    }
    const nextLoyalty: BusinessLoyaltySettings = {
      ...loyaltySettings,
      ...settings,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email || currentUser?.name,
    };
    updateBusinessProfile({ loyaltySettings: nextLoyalty });
    return true;
  };

  // 5. Super-Admin Audit Log (persisted in IndexedDB)
  const [superAdminAuditLogs, setSuperAdminAuditLogs] = useState<SuperAdminAuditEntry[]>(
    INITIAL_SUPER_ADMIN_AUDIT_LOGS
  );

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('super_admin_audit', superAdminAuditLogs.slice(0, 500)).catch((err) =>
      console.warn('IndexedDB super admin audit persist notice:', err)
    );
  }, [superAdminAuditLogs]);

  const logSuperAdminAction = useCallback(
    (
      businessId: string,
      recordType: SuperAdminAuditEntry['recordType'],
      recordId: string,
      action: SuperAdminAuditEntry['action'],
      description: string,
      beforeValue: unknown,
      afterValue: unknown
    ) => {
      const targetBiz = businesses.find((b) => b.id === businessId);
      const newEntry: SuperAdminAuditEntry = {
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        adminEmail: currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'owner@sokopos.co.ke'),
        businessId,
        businessName: targetBiz?.name || businessId,
        action,
        recordType,
        recordId,
        description: redactPiiInText(description),
        beforeValue: beforeValue ? redactPiiForLogs(JSON.parse(JSON.stringify(beforeValue))) : null,
        afterValue: afterValue ? redactPiiForLogs(JSON.parse(JSON.stringify(afterValue))) : null,
      };
      setSuperAdminAuditLogs((prev) => [newEntry, ...prev]);
    },
    [businesses, currentUser?.email, isSuperAdmin]
  );

  // 5.5 Back-office & Administrative Activity Logging (Edge Case 5, persisted in IndexedDB)
  const [adminActivityLogs, setAdminActivityLogs] = useState<AdminActivityEntry[]>([]);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('admin_activity_logs', adminActivityLogs.slice(0, 500)).catch((err) =>
      console.warn('IndexedDB admin activity persist notice:', err)
    );
  }, [adminActivityLogs]);

  const logAdminActivity = useCallback(
    (params: {
      category: AdminActivityCategory;
      action: string;
      description: string;
      recordType?: string;
      recordId?: string;
      adminId?: string;
      adminEmail?: string;
      adminName?: string;
      adminRole?: string;
      beforeValue?: unknown;
      afterValue?: unknown;
    }) => {
      const targetBiz = businesses.find((b) => b.id === activeBusinessId);
      const newEntry: AdminActivityEntry = {
        id: `admin-act-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        businessId: activeBusinessId,
        businessName: targetBiz?.name || activeBusinessId,
        category: params.category,
        action: params.action,
        description: redactPiiInText(params.description),
        adminId: params.adminId || currentUser?.id || 'admin-system',
        adminEmail: params.adminEmail || currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'admin@sokopos.co.ke'),
        adminName: params.adminName || currentUser?.name || 'Administrator',
        adminRole: params.adminRole || currentUser?.role || 'business_owner',
        recordType: params.recordType || 'general',
        recordId: params.recordId || 'general',
        beforeValue: params.beforeValue ? redactPiiForLogs(JSON.parse(JSON.stringify(params.beforeValue))) : null,
        afterValue: params.afterValue ? redactPiiForLogs(JSON.parse(JSON.stringify(params.afterValue))) : null,
        isAdministrative: true,
      };
      setAdminActivityLogs((prev) => [newEntry, ...prev]);
      if (!isDemoSession && activeBusinessId && activeBusinessId !== 'biz-demo') {
        void enqueueTenantAuditLog(buildTenantAuditEntryFromAdmin(newEntry));
      }
    },
    [activeBusinessId, businesses, currentUser, isSuperAdmin, isDemoSession]
  );

  // 5.6 Supervisor Overrides Logging (Edge Case 1, persisted in IndexedDB + cloud-synced immutable audit trail)
  const [supervisorOverrideLogs, setSupervisorOverrideLogs] = useState<SupervisorOverrideAuditEntry[]>([]);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('supervisor_overrides', supervisorOverrideLogs.slice(0, 500)).catch((err) =>
      console.warn('IndexedDB overrides persist notice:', err)
    );
  }, [supervisorOverrideLogs]);

  const logSupervisorOverride = useCallback(
    (params: Omit<SupervisorOverrideAuditEntry, 'id' | 'timestamp' | 'businessId'>) => {
      const newEntry: SupervisorOverrideAuditEntry = {
        id: `ovr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        businessId: activeBusinessId,
        ...params,
      };
      setSupervisorOverrideLogs((prev) => [newEntry, ...prev]);
      if (!isDemoSession && activeBusinessId && activeBusinessId !== 'biz-demo') {
        void enqueueTenantAuditLog(buildTenantAuditEntryFromOverride(newEntry));
      }
    },
    [activeBusinessId, isDemoSession]
  );

  // 5.7 Voids Management & Attribution (Edge Case 1, persisted in IndexedDB)
  const [voidRecords, setVoidRecords] = useState<VoidRecord[]>([]);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('void_records', voidRecords.slice(0, 500)).catch((err) =>
      console.warn('IndexedDB void records persist notice:', err)
    );
  }, [voidRecords]);

  // Record Void forward declaration - implemented after currentCashier is initialized

  // 6. Destructive Actions Safeguard
  const [pendingDestructiveAction, setPendingDestructiveAction] = useState<DestructiveActionRequest | null>(null);

  const requestDestructiveAction = useCallback((req: Omit<DestructiveActionRequest, 'id'>) => {
    setPendingDestructiveAction({
      ...req,
      id: `destruct-${Date.now()}`,
    });
  }, []);

  const confirmDestructiveAction = useCallback(() => {
    if (pendingDestructiveAction) {
      pendingDestructiveAction.onConfirm();
      setPendingDestructiveAction(null);
    }
  }, [pendingDestructiveAction]);

  const cancelDestructiveAction = useCallback(() => {
    setPendingDestructiveAction(null);
  }, []);

  // Platform & Super Admin Custom Branding (HTTPS CDN URLs cached synchronously in localStorage + offline Cache API)
  const initialCachedBranding = useMemo(() => readCachedBrandingUrlMap(), []);

  const [loginBgGraphic, setLoginBgGraphicState] = useState<string | null>(
    () => initialCachedBranding.hero?.url || null
  );
  const [loginBgGraphicName, setLoginBgGraphicName] = useState<string | null>(
    () => initialCachedBranding.hero?.name || null
  );

  const [platformLogo, setPlatformLogoState] = useState<string | null>(
    () => initialCachedBranding.logo?.url || null
  );
  const [platformLogoName, setPlatformLogoName] = useState<string | null>(
    () => initialCachedBranding.logo?.name || null
  );

  const [platformFavicon, setPlatformFaviconState] = useState<string | null>(
    () => initialCachedBranding.favicon?.url || null
  );
  const [platformFaviconName, setPlatformFaviconName] = useState<string | null>(
    () => initialCachedBranding.favicon?.name || null
  );

  const [industryImages, setIndustryImagesState] = useState<
    Partial<Record<IndustrySolutionId, { url: string; name?: string; r2ObjectKey?: string | null }>>
  >(() => {
    const next: Partial<
      Record<IndustrySolutionId, { url: string; name?: string; r2ObjectKey?: string | null }>
    > = {};
    const pairs: Array<[IndustrySolutionId, BrandingSlotId]> = [
      ['retail', 'industry_retail'],
      ['bars', 'industry_bars'],
      ['supermarkets', 'industry_supermarkets'],
      ['pharmacies', 'industry_pharmacies'],
    ];
    for (const [indId, slotId] of pairs) {
      const entry = initialCachedBranding[slotId];
      if (entry?.url) {
        next[indId] = {
          url: entry.url,
          name: entry.name,
          r2ObjectKey: entry.r2ObjectKey ?? null,
        };
      }
    }
    return next;
  });

  const [partnerLogos, setPartnerLogosState] = useState<PartnerItem[]>(() => {
    if (typeof window !== 'undefined') {
      const cached = localStorage.getItem('sokopos_partner_logos');
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch {}
      }
    }
    return DEFAULT_PARTNERS;
  });

  const updatePartnerLogos = useCallback(
    async (items: PartnerItem[]): Promise<void> => {
      const sanitized = normalizePartnerLogosArray(items) || [];
      const prev = partnerLogos;
      setPartnerLogosState(sanitized);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('sokopos_partner_logos', JSON.stringify(sanitized));
        } catch {
          // ignore storage quota errors
        }
      }

      const actor = currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin');
      const cloudResult = await savePartnerLogosToFirestore(sanitized, actor);

      logSuperAdminAction(
        'platform',
        'business',
        'platform-branding-partners',
        'update',
        `Updated partner marquee showcase (${sanitized.length} partner${sanitized.length === 1 ? '' : 's'})`,
        { count: prev.length },
        { count: sanitized.length }
      );

      if (!cloudResult.ok) {
        showToast(
          `Saved locally, but cloud partner sync could not complete: ${cloudResult.error || 'Verify Platform Support Google sign-in.'}`,
          'warning'
        );
        return;
      }

      showToast('Partner logos synced globally across public landing pages', 'success');
    },
    [currentUser?.email, isSuperAdmin, logSuperAdminAction, partnerLogos, showToast]
  );

  const [sectionMedia, setSectionMediaState] = useState<Record<string, SectionMediaEntry>>(() => {
    const next: Record<string, SectionMediaEntry> = {};
    Object.entries(initialCachedBranding).forEach(([slotId, entry]) => {
      if (!isValidSectionSlotId(slotId) || !entry) return;
      if (entry.url || entry.label) {
        next[slotId] = {
          url: entry.url || null,
          name: entry.url ? entry.name : undefined,
          label: entry.label,
          format: entry.format,
          r2ObjectKey: entry.url ? (entry.r2ObjectKey ?? null) : null,
          updatedAt: entry.updatedAt,
        };
      }
    });
    return next;
  });

  const brandingR2KeysRef = useRef<Partial<Record<string, string | null>>>(
    (() => {
      const keys: Partial<Record<string, string | null>> = {
        logo: initialCachedBranding.logo?.r2ObjectKey ?? null,
        favicon: initialCachedBranding.favicon?.r2ObjectKey ?? null,
        hero: initialCachedBranding.hero?.r2ObjectKey ?? null,
        industry_retail: initialCachedBranding.industry_retail?.r2ObjectKey ?? null,
        industry_bars: initialCachedBranding.industry_bars?.r2ObjectKey ?? null,
        industry_supermarkets: initialCachedBranding.industry_supermarkets?.r2ObjectKey ?? null,
        industry_pharmacies: initialCachedBranding.industry_pharmacies?.r2ObjectKey ?? null,
      };
      Object.entries(initialCachedBranding).forEach(([slotId, entry]) => {
        if (isValidSectionSlotId(slotId) && entry?.r2ObjectKey) {
          keys[slotId] = entry.r2ObjectKey;
        }
      });
      return keys;
    })()
  );

  const [brandingUploadProgress, setBrandingUploadProgress] = useState<{
    slotId: BrandingSlotId;
    percent: number;
    stage: string;
  } | null>(null);
  const [r2StorageHealth, setR2StorageHealth] = useState<R2StorageHealthResult | null>(null);
  const [brandingDiagnostics, setBrandingDiagnostics] = useState<
    Partial<Record<BrandingSlotId, BrandingSlotDiagnosticResult>>
  >({});
  const [isCheckingBrandingHealth, setIsCheckingBrandingHealth] = useState(false);

  // Warm Cache API in the background for any pre-cached CDN image branding URLs on boot
  useEffect(() => {
    const isVideoLikeUrl = (u?: string | null, fmt?: string) =>
      Boolean(
        u &&
          (/\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(u) ||
            /^https:\/\/(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(u) ||
            /^(mp4|webm|mov|youtube)/i.test(fmt || ''))
      );
    const urls = [
      platformLogo,
      platformFavicon,
      isVideoLikeUrl(loginBgGraphic) ? null : loginBgGraphic,
      ...Object.values(industryImages).map((v) => v?.url),
      ...Object.values(sectionMedia).map((v) =>
        isVideoLikeUrl(v?.url, v?.format) ? null : v?.url
      ),
    ].filter((u): u is string => isCdnHttpsUrl(u));
    urls.forEach((url) => {
      void warmBrandingAssetCache(url);
    });
  }, []);

  // Automatically update the document favicon in HTML head with offline Cache API / static fallback
  useEffect(() => {
    let cancelled = false;
    let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    if (!platformFavicon) {
      link.href = BUNDLED_STATIC_FAVICON_PATH;
      return;
    }
    resolveBrandingAssetForDisplay(platformFavicon, BUNDLED_STATIC_FAVICON_PATH).then((resolved) => {
      if (cancelled || !link) return;
      link.href = resolved.src;
    });
    return () => {
      cancelled = true;
    };
  }, [platformFavicon]);

  const applyFetchedPlatformSettings = useCallback(
    (settings: NonNullable<Awaited<ReturnType<typeof getPlatformSettingsFromFirestore>>>) => {
      if (settings.loginBgGraphic !== undefined) {
        const cleanUrl = sanitizeBrandingUrlForRead(settings.loginBgGraphic);
        const cleanName = cleanUrl ? settings.loginBgGraphicName || null : null;
        const r2ObjectKey = cleanUrl ? (settings.loginBgGraphicR2Key ?? extractR2KeyFromUrl(cleanUrl)) : null;
        setLoginBgGraphicState(cleanUrl);
        setLoginBgGraphicName(cleanName);
        brandingR2KeysRef.current.hero = r2ObjectKey;
        writeCachedBrandingSlot(
          'hero',
          cleanUrl ? { url: cleanUrl, name: cleanName || undefined, r2ObjectKey, updatedAt: settings.updatedAt } : null
        );
        saveLargeKvAsset('login_bg_graphic', cleanUrl, cleanName).catch(() => {});
        if (cleanUrl) void warmBrandingAssetCache(cleanUrl);
      }

      if (settings.platformLogo !== undefined) {
        const cleanUrl = sanitizeBrandingUrlForRead(settings.platformLogo);
        const cleanName = cleanUrl ? settings.platformLogoName || null : null;
        const r2ObjectKey = cleanUrl ? (settings.platformLogoR2Key ?? extractR2KeyFromUrl(cleanUrl)) : null;
        setPlatformLogoState(cleanUrl);
        setPlatformLogoName(cleanName);
        brandingR2KeysRef.current.logo = r2ObjectKey;
        writeCachedBrandingSlot(
          'logo',
          cleanUrl ? { url: cleanUrl, name: cleanName || undefined, r2ObjectKey, updatedAt: settings.updatedAt } : null
        );
        saveLargeKvAsset('platform_logo', cleanUrl, cleanName).catch(() => {});
        if (cleanUrl) void warmBrandingAssetCache(cleanUrl);
      }

      if (settings.platformFavicon !== undefined) {
        const cleanUrl = sanitizeBrandingUrlForRead(settings.platformFavicon);
        const cleanName = cleanUrl ? settings.platformFaviconName || null : null;
        const r2ObjectKey = cleanUrl ? (settings.platformFaviconR2Key ?? extractR2KeyFromUrl(cleanUrl)) : null;
        setPlatformFaviconState(cleanUrl);
        setPlatformFaviconName(cleanName);
        brandingR2KeysRef.current.favicon = r2ObjectKey;
        writeCachedBrandingSlot(
          'favicon',
          cleanUrl ? { url: cleanUrl, name: cleanName || undefined, r2ObjectKey, updatedAt: settings.updatedAt } : null
        );
        saveLargeKvAsset('platform_favicon', cleanUrl, cleanName).catch(() => {});
        if (cleanUrl) void warmBrandingAssetCache(cleanUrl);
      }

      if (settings.industryImages) {
        setIndustryImagesState((prev) => {
          const next = { ...prev };
          const ids: IndustrySolutionId[] = ['retail', 'bars', 'supermarkets', 'pharmacies'];
          for (const id of ids) {
            const entry = settings.industryImages?.[id];
            if (entry !== undefined) {
              const slotId = industryIdToSlotId(id);
              const cleanUrl = sanitizeBrandingUrlForRead(entry?.url);
              const r2ObjectKey = cleanUrl ? (entry?.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null;
              brandingR2KeysRef.current[slotId] = r2ObjectKey;
              if (cleanUrl) {
                next[id] = { url: cleanUrl, name: entry?.name, r2ObjectKey };
                writeCachedBrandingSlot(slotId, {
                  url: cleanUrl,
                  name: entry?.name,
                  r2ObjectKey,
                  updatedAt: settings.updatedAt,
                });
                saveLargeKvAsset(`industry_img_${id}`, cleanUrl, entry?.name || null).catch(() => {});
                void warmBrandingAssetCache(cleanUrl);
              } else {
                delete next[id];
                writeCachedBrandingSlot(slotId, null);
                saveLargeKvAsset(`industry_img_${id}`, null).catch(() => {});
              }
            }
          }
          return next;
        });
      }

      if (settings.sectionMedia && typeof settings.sectionMedia === 'object') {
        const nextSections: Record<string, SectionMediaEntry> = {};
        Object.entries(settings.sectionMedia).forEach(([slotId, entry]) => {
          if (!isValidSectionSlotId(slotId) || !entry || typeof entry !== 'object') return;
          const cleanUrl = sanitizeBrandingUrlForRead(entry.url);
          const cleanLabel = typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : undefined;
          if (!cleanUrl && !cleanLabel) {
            brandingR2KeysRef.current[slotId] = null;
            writeCachedBrandingSlot(slotId as BrandingSlotId, null);
            saveLargeKvAsset(`section_media_${slotId}`, null).catch(() => {});
            return;
          }
          const r2ObjectKey = cleanUrl ? (entry.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null;
          brandingR2KeysRef.current[slotId] = r2ObjectKey;
          nextSections[slotId] = {
            url: cleanUrl || null,
            name: cleanUrl ? entry.name : undefined,
            label: cleanLabel,
            r2ObjectKey,
            width: cleanUrl && typeof entry.width === 'number' ? entry.width : undefined,
            height: cleanUrl && typeof entry.height === 'number' ? entry.height : undefined,
            format: cleanUrl && typeof entry.format === 'string' ? entry.format : undefined,
            updatedAt: entry.updatedAt || settings.updatedAt,
          };
          writeCachedBrandingSlot(slotId as BrandingSlotId, {
            url: cleanUrl || null,
            name: cleanUrl ? entry.name : undefined,
            label: cleanLabel,
            format: cleanUrl ? entry.format : undefined,
            r2ObjectKey,
            updatedAt: entry.updatedAt || settings.updatedAt,
          });
          saveLargeKvAsset(`section_media_${slotId}`, cleanUrl, cleanUrl ? entry.name || null : null).catch(() => {});
          const isVid = Boolean(
            cleanUrl &&
              (/\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(cleanUrl) ||
                /^(mp4|webm|mov)/i.test(entry.format || ''))
          );
          if (cleanUrl && !isVid) void warmBrandingAssetCache(cleanUrl);
        });
        setSectionMediaState(nextSections);
      }

      if (Array.isArray(settings.partners) && settings.partners.length > 0) {
        const cleanPartners = normalizePartnerLogosArray(settings.partners);
        if (cleanPartners && cleanPartners.length > 0) {
          setPartnerLogosState(cleanPartners);
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem('sokopos_partner_logos', JSON.stringify(cleanPartners));
            } catch {
              // ignore storage errors
            }
          }
        }
      }
    },
    []
  );

  // Automatically load and sync global & per-slot platform settings from Firestore on boot
  useEffect(() => {
    let isMounted = true;
    getPlatformSettingsFromFirestore()
      .then((settings) => {
        if (!isMounted || !settings) return;
        applyFetchedPlatformSettings(settings);
      })
      .catch((err) => console.warn('Could not fetch platform branding settings:', err));

    return () => {
      isMounted = false;
    };
  }, [applyFetchedPlatformSettings]);

  const setLoginBgGraphic = useCallback(
    async (
      graphic: string | null,
      name?: string,
      meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
    ) => {
      if (graphic && isLegacyDataUri(graphic)) {
        showToast('Base64 data URLs cannot be synced. Upload the image file to Cloudflare R2 CDN instead.', 'warning');
        return;
      }
      const cleanUrl = sanitizeBrandingUrlForRead(graphic);
      const prev = loginBgGraphic;
      const prevR2Key = brandingR2KeysRef.current.hero;
      const nextR2Key = cleanUrl ? (meta?.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null;
      const nowIso = new Date().toISOString();

      setLoginBgGraphicState(cleanUrl);
      setLoginBgGraphicName(cleanUrl ? name || null : null);
      brandingR2KeysRef.current.hero = nextR2Key;

      writeCachedBrandingSlot(
        'hero',
        cleanUrl ? { url: cleanUrl, name: name || undefined, r2ObjectKey: nextR2Key, updatedAt: nowIso } : null
      );
      if (cleanUrl) void warmBrandingAssetCache(cleanUrl);

      await saveLargeKvAsset('login_bg_graphic', cleanUrl, cleanUrl ? name || null : null).catch((err) =>
        console.warn('IndexedDB hero URL save notice:', err)
      );

      const cloudResult = await saveBrandingSlotToFirestore({
        slotId: 'hero',
        assetUrl: cleanUrl,
        r2ObjectKey: nextR2Key,
        assetName: cleanUrl ? name || '' : '',
        width: cleanUrl ? meta?.width : undefined,
        height: cleanUrl ? meta?.height : undefined,
        format: cleanUrl ? meta?.format : undefined,
        updatedAt: nowIso,
        updatedBy: currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin'),
      });

      logSuperAdminAction(
        'platform',
        'business',
        'platform-branding-login-bg',
        'update',
        cleanUrl
          ? `Configured custom hero showcase visual (${name || 'custom'})`
          : 'Removed custom hero showcase visual; reverted to default Kenyan POS image',
        { loginBgGraphic: prev || null },
        { loginBgGraphic: cleanUrl || null, name }
      );

      if (!cloudResult.ok) {
        showToast(
          `Applied locally, but cloud sync could not complete: ${cloudResult.error || 'Verify Platform Support Google sign-in.'}`,
          'warning'
        );
        return;
      }

      if (prevR2Key && prevR2Key !== nextR2Key) {
        void deleteR2Object({ scope: 'platform', objectKey: prevR2Key });
      }
      if (prev && prev !== cleanUrl) {
        void evictBrandingAssetCache(prev, [cleanUrl]);
      }

      showToast(
        cleanUrl
          ? 'Hero showcase image hosted on Cloudflare R2 & synced across public pages'
          : 'Hero showcase visual reverted to curated default.',
        'success'
      );
    },
    [currentUser?.email, isSuperAdmin, logSuperAdminAction, loginBgGraphic, showToast]
  );

  const removeLoginBgGraphic = useCallback(async () => {
    await setLoginBgGraphic(null);
  }, [setLoginBgGraphic]);

  const setPlatformLogo = useCallback(
    async (
      logo: string | null,
      name?: string,
      meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
    ) => {
      if (logo && isLegacyDataUri(logo)) {
        showToast('Base64 data URLs cannot be synced. Upload the logo file to Cloudflare R2 CDN instead.', 'warning');
        return;
      }
      const cleanUrl = sanitizeBrandingUrlForRead(logo);
      const prev = platformLogo;
      const prevR2Key = brandingR2KeysRef.current.logo;
      const nextR2Key = cleanUrl ? (meta?.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null;
      const nowIso = new Date().toISOString();

      setPlatformLogoState(cleanUrl);
      setPlatformLogoName(cleanUrl ? name || null : null);
      brandingR2KeysRef.current.logo = nextR2Key;

      writeCachedBrandingSlot(
        'logo',
        cleanUrl ? { url: cleanUrl, name: name || undefined, r2ObjectKey: nextR2Key, updatedAt: nowIso } : null
      );
      if (cleanUrl) void warmBrandingAssetCache(cleanUrl);

      await saveLargeKvAsset('platform_logo', cleanUrl, cleanUrl ? name || null : null).catch((err) =>
        console.warn('IndexedDB platform logo URL save notice:', err)
      );

      const cloudResult = await saveBrandingSlotToFirestore({
        slotId: 'logo',
        assetUrl: cleanUrl,
        r2ObjectKey: nextR2Key,
        assetName: cleanUrl ? name || '' : '',
        width: cleanUrl ? meta?.width : undefined,
        height: cleanUrl ? meta?.height : undefined,
        format: cleanUrl ? meta?.format : undefined,
        updatedAt: nowIso,
        updatedBy: currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin'),
      });

      logSuperAdminAction(
        'platform',
        'business',
        'platform-branding-logo',
        'update',
        cleanUrl
          ? `Configured custom platform logo CDN URL (${name || 'custom logo'})`
          : 'Removed custom platform logo; reverted to default SokoPoS static logo',
        { platformLogo: prev || null },
        { platformLogo: cleanUrl || null, name }
      );

      if (!cloudResult.ok) {
        showToast(
          `Logo applied locally, but cloud sync could not complete: ${cloudResult.error || 'Verify Platform Support Google sign-in.'}`,
          'warning'
        );
        return;
      }

      if (prevR2Key && prevR2Key !== nextR2Key) {
        void deleteR2Object({ scope: 'platform', objectKey: prevR2Key });
      }
      if (prev && prev !== cleanUrl) {
        void evictBrandingAssetCache(prev, [cleanUrl]);
      }

      showToast(
        cleanUrl
          ? 'Platform brand logo hosted on Cloudflare R2 & synced across POS headers'
          : 'Platform logo removed. Reverted to bundled SokoPoS logo.',
        'success'
      );
    },
    [currentUser?.email, isSuperAdmin, logSuperAdminAction, platformLogo, showToast]
  );

  const removePlatformLogo = useCallback(async () => {
    await setPlatformLogo(null);
  }, [setPlatformLogo]);

  const setPlatformFavicon = useCallback(
    async (
      favicon: string | null,
      name?: string,
      meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
    ) => {
      if (favicon && isLegacyDataUri(favicon)) {
        showToast('Base64 data URLs cannot be synced. Upload the favicon file to Cloudflare R2 CDN instead.', 'warning');
        return;
      }
      const cleanUrl = sanitizeBrandingUrlForRead(favicon);
      const prev = platformFavicon;
      const prevR2Key = brandingR2KeysRef.current.favicon;
      const nextR2Key = cleanUrl ? (meta?.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null;
      const nowIso = new Date().toISOString();

      setPlatformFaviconState(cleanUrl);
      setPlatformFaviconName(cleanUrl ? name || null : null);
      brandingR2KeysRef.current.favicon = nextR2Key;

      writeCachedBrandingSlot(
        'favicon',
        cleanUrl ? { url: cleanUrl, name: name || undefined, r2ObjectKey: nextR2Key, updatedAt: nowIso } : null
      );
      if (cleanUrl) void warmBrandingAssetCache(cleanUrl);

      await saveLargeKvAsset('platform_favicon', cleanUrl, cleanUrl ? name || null : null).catch((err) =>
        console.warn('IndexedDB platform favicon URL save notice:', err)
      );

      const cloudResult = await saveBrandingSlotToFirestore({
        slotId: 'favicon',
        assetUrl: cleanUrl,
        r2ObjectKey: nextR2Key,
        assetName: cleanUrl ? name || '' : '',
        width: cleanUrl ? meta?.width : undefined,
        height: cleanUrl ? meta?.height : undefined,
        format: cleanUrl ? meta?.format : undefined,
        updatedAt: nowIso,
        updatedBy: currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin'),
      });

      logSuperAdminAction(
        'platform',
        'business',
        'platform-branding-favicon',
        'update',
        cleanUrl
          ? `Configured custom platform favicon CDN URL (${name || 'custom favicon'})`
          : 'Removed custom platform favicon; reverted to default SokoPoS icon',
        { platformFavicon: prev || null },
        { platformFavicon: cleanUrl || null, name }
      );

      if (!cloudResult.ok) {
        showToast(
          `Favicon applied locally, but cloud sync could not complete: ${cloudResult.error || 'Verify Platform Support Google sign-in.'}`,
          'warning'
        );
        return;
      }

      if (prevR2Key && prevR2Key !== nextR2Key) {
        void deleteR2Object({ scope: 'platform', objectKey: prevR2Key });
      }
      if (prev && prev !== cleanUrl) {
        void evictBrandingAssetCache(prev, [cleanUrl]);
      }

      showToast(
        cleanUrl
          ? 'Platform favicon hosted on Cloudflare R2 & synced to browser tabs'
          : 'Platform favicon removed. Reverted to default SokoPoS icon.',
        'success'
      );
    },
    [currentUser?.email, isSuperAdmin, logSuperAdminAction, platformFavicon, showToast]
  );

  const removePlatformFavicon = useCallback(async () => {
    await setPlatformFavicon(null);
  }, [setPlatformFavicon]);

  const setIndustryImage = useCallback(
    async (
      industryId: IndustrySolutionId,
      url: string | null,
      name?: string,
      meta?: { width?: number; height?: number; format?: string; r2ObjectKey?: string | null }
    ) => {
      if (url && isLegacyDataUri(url)) {
        showToast('Base64 data URLs cannot be synced. Upload the image file to Cloudflare R2 CDN instead.', 'warning');
        return;
      }
      const slotId = industryIdToSlotId(industryId);
      const cleanUrl = sanitizeBrandingUrlForRead(url);
      const prevUrl = industryImages[industryId]?.url || null;
      const prevR2Key = brandingR2KeysRef.current[slotId];
      const nextR2Key = cleanUrl ? (meta?.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null;
      const nowIso = new Date().toISOString();

      setIndustryImagesState((prev) => {
        const next = { ...prev };
        if (cleanUrl) {
          next[industryId] = { url: cleanUrl, name, r2ObjectKey: nextR2Key };
        } else {
          delete next[industryId];
        }
        return next;
      });
      brandingR2KeysRef.current[slotId] = nextR2Key;

      writeCachedBrandingSlot(
        slotId,
        cleanUrl ? { url: cleanUrl, name, r2ObjectKey: nextR2Key, updatedAt: nowIso } : null
      );
      if (cleanUrl) void warmBrandingAssetCache(cleanUrl);

      await saveLargeKvAsset(`industry_img_${industryId}`, cleanUrl, cleanUrl ? name || null : null).catch((err) =>
        console.warn(`IndexedDB industry URL save (${industryId}) notice:`, err)
      );

      const cloudResult = await saveBrandingSlotToFirestore({
        slotId,
        assetUrl: cleanUrl,
        r2ObjectKey: nextR2Key,
        assetName: cleanUrl ? name || '' : '',
        width: cleanUrl ? meta?.width : undefined,
        height: cleanUrl ? meta?.height : undefined,
        format: cleanUrl ? meta?.format : undefined,
        updatedAt: nowIso,
        updatedBy: currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin'),
      });

      logSuperAdminAction(
        'platform',
        'business',
        `platform-branding-${slotId}`,
        'update',
        cleanUrl
          ? `Configured custom ${industryId} industry photo CDN URL (${name || 'custom'})`
          : `Reverted ${industryId} industry photo to default curated visual`,
        { [slotId]: prevUrl || null },
        { [slotId]: cleanUrl || null, name }
      );

      if (!cloudResult.ok) {
        showToast(
          `Applied locally, but cloud sync could not complete: ${cloudResult.error || 'Verify Platform Support Google sign-in.'}`,
          'warning'
        );
        return;
      }

      if (prevR2Key && prevR2Key !== nextR2Key) {
        void deleteR2Object({ scope: 'platform', objectKey: prevR2Key });
      }
      if (prevUrl && prevUrl !== cleanUrl) {
        void evictBrandingAssetCache(prevUrl, [cleanUrl]);
      }

      showToast(
        cleanUrl
          ? `Custom ${industryId} card photo hosted on Cloudflare R2 & synced`
          : `Reverted ${industryId} card photo to Kenyan default`,
        'success'
      );
    },
    [currentUser?.email, industryImages, isSuperAdmin, logSuperAdminAction, showToast]
  );

  const removeIndustryImage = useCallback(
    async (industryId: IndustrySolutionId) => {
      await setIndustryImage(industryId, null);
    },
    [setIndustryImage]
  );

  const setSectionMedia = useCallback(
    async (
      slotId: SectionMediaSlotId,
      url: string | null,
      name?: string,
      meta?: {
        width?: number;
        height?: number;
        format?: string;
        r2ObjectKey?: string | null;
        label?: string;
      }
    ) => {
      if (!isValidSectionSlotId(slotId)) {
        showToast('Invalid landing section slot identifier.', 'warning');
        return;
      }
      if (url && isLegacyDataUri(url)) {
        showToast('Base64 data URLs cannot be synced. Upload the media file to Cloudflare R2 CDN instead.', 'warning');
        return;
      }

      const cleanUrl = sanitizeBrandingUrlForRead(url);
      const prevEntry = sectionMedia[slotId];
      const prevUrl = prevEntry?.url || null;
      const prevR2Key = brandingR2KeysRef.current[slotId];
      const nextR2Key = cleanUrl ? (meta?.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl)) : null;
      const resolvedLabel =
        (typeof meta?.label === 'string' && meta.label.trim()) ||
        prevEntry?.label ||
        undefined;
      const nowIso = new Date().toISOString();

      setSectionMediaState((prev) => {
        const next = { ...prev };
        if (cleanUrl || resolvedLabel) {
          next[slotId] = {
            url: cleanUrl || null,
            name: cleanUrl ? name : undefined,
            label: resolvedLabel,
            r2ObjectKey: nextR2Key,
            width: cleanUrl ? meta?.width : undefined,
            height: cleanUrl ? meta?.height : undefined,
            format: cleanUrl ? meta?.format : undefined,
            updatedAt: nowIso,
          };
        } else {
          delete next[slotId];
        }
        return next;
      });
      brandingR2KeysRef.current[slotId] = nextR2Key;

      writeCachedBrandingSlot(
        slotId,
        cleanUrl || resolvedLabel
          ? {
              url: cleanUrl || null,
              name: cleanUrl ? name : undefined,
              label: resolvedLabel,
              format: cleanUrl ? meta?.format : undefined,
              r2ObjectKey: nextR2Key,
              updatedAt: nowIso,
            }
          : null
      );

      const isVid = Boolean(
        cleanUrl &&
          (/\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(cleanUrl) ||
            /^(mp4|webm|mov)/i.test(meta?.format || ''))
      );
      if (cleanUrl && !isVid) void warmBrandingAssetCache(cleanUrl);

      await saveLargeKvAsset(`section_media_${slotId}`, cleanUrl, cleanUrl ? name || null : null).catch((err) =>
        console.warn(`IndexedDB section media save (${slotId}) notice:`, err)
      );

      const cloudResult = await saveBrandingSlotToFirestore({
        slotId,
        slotLabel: resolvedLabel,
        assetUrl: cleanUrl,
        r2ObjectKey: nextR2Key,
        assetName: cleanUrl ? name || '' : '',
        width: cleanUrl ? meta?.width : undefined,
        height: cleanUrl ? meta?.height : undefined,
        format: cleanUrl ? meta?.format : undefined,
        updatedAt: nowIso,
        updatedBy: currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin'),
      });

      logSuperAdminAction(
        'platform',
        'business',
        `platform-branding-${slotId}`,
        'update',
        cleanUrl
          ? `Configured custom landing media for ${resolvedLabel || slotId} (${name || 'custom'})`
          : `Reverted landing section media for ${resolvedLabel || slotId} to built-in default`,
        { [slotId]: prevUrl || null },
        { [slotId]: cleanUrl || null, name }
      );

      if (!cloudResult.ok) {
        showToast(
          `Applied locally, but cloud sync could not complete: ${cloudResult.error || 'Verify Platform Support Google sign-in.'}`,
          'warning'
        );
        return;
      }

      if (prevR2Key && prevR2Key !== nextR2Key) {
        void deleteR2Object({ scope: 'platform', objectKey: prevR2Key });
      }
      if (prevUrl && prevUrl !== cleanUrl) {
        void evictBrandingAssetCache(prevUrl, [cleanUrl]);
      }

      showToast(
        cleanUrl
          ? 'Landing section media synced to Cloudflare R2'
          : 'Reverted section visual to built-in default',
        'success'
      );
    },
    [currentUser?.email, isSuperAdmin, logSuperAdminAction, sectionMedia, showToast]
  );

  const removeSectionMedia = useCallback(
    async (slotId: SectionMediaSlotId, preserveSlotLabel?: string) => {
      const resolvedLabel =
        preserveSlotLabel ??
        (!BUILTIN_SECTION_SLOT_IDS.includes(slotId) ? sectionMedia[slotId]?.label : undefined);
      await setSectionMedia(slotId, null, undefined, resolvedLabel ? { label: resolvedLabel } : undefined);
    },
    [sectionMedia, setSectionMedia]
  );

  const registerCustomSectionSlot = useCallback(
    async (
      labelOrSlug: string
    ): Promise<{ ok: boolean; slotId?: SectionMediaSlotId; error?: string }> => {
      const cleanLabel = labelOrSlug.trim().slice(0, 80);
      const slotId = normalizeCustomSectionSlug(cleanLabel);
      if (!slotId) {
        return {
          ok: false,
          error: 'Enter at least 2 letters or numbers for the section slot name.',
        };
      }
      if (BUILTIN_SECTION_SLOT_IDS.includes(slotId) || sectionMedia[slotId]) {
        return {
          ok: false,
          error: `Section slot "${slotId}" already exists.`,
        };
      }

      const nowIso = new Date().toISOString();
      setSectionMediaState((prev) => ({
        ...prev,
        [slotId]: { url: null, label: cleanLabel || slotId, updatedAt: nowIso },
      }));
      writeCachedBrandingSlot(slotId, {
        url: null,
        label: cleanLabel || slotId,
        r2ObjectKey: null,
        updatedAt: nowIso,
      });

      const cloudResult = await saveBrandingSlotToFirestore({
        slotId,
        slotLabel: cleanLabel || slotId,
        assetUrl: null,
        r2ObjectKey: null,
        assetName: '',
        updatedAt: nowIso,
        updatedBy: currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin'),
      });

      if (!cloudResult.ok) {
        showToast(
          `Created slot "${slotId}" locally, but cloud sync could not complete: ${cloudResult.error || 'Check sign-in.'}`,
          'warning'
        );
      } else {
        showToast(`Registered section slot "${slotId}"`, 'success');
      }
      return { ok: true, slotId };
    },
    [currentUser?.email, isSuperAdmin, sectionMedia, showToast]
  );

  const deleteCustomSectionSlot = useCallback(
    async (slotId: SectionMediaSlotId) => {
      if (!isValidSectionSlotId(slotId) || BUILTIN_SECTION_SLOT_IDS.includes(slotId)) {
        showToast('Built-in landing section slots can only be reverted, not deleted.', 'warning');
        return;
      }

      const prevEntry = sectionMedia[slotId];
      const prevUrl = prevEntry?.url || null;
      const oldR2Key = prevEntry?.r2ObjectKey ?? brandingR2KeysRef.current[slotId] ?? null;

      setSectionMediaState((prev) => {
        const next = { ...prev };
        delete next[slotId];
        return next;
      });
      delete brandingR2KeysRef.current[slotId];
      writeCachedBrandingSlot(slotId, null);
      await saveLargeKvAsset(`section_media_${slotId}`, null).catch(() => {});

      const actor = currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin');
      const cloudResult = await deleteSectionSlotInCloud(slotId, actor);

      logSuperAdminAction(
        'platform',
        'business',
        `platform-branding-${slotId}`,
        'delete',
        `Deleted custom landing section slot ${slotId}`,
        { [slotId]: prevUrl || null },
        null
      );

      if (!cloudResult.ok) {
        showToast(
          `Removed locally, but cloud delete could not complete: ${cloudResult.error || 'Check sign-in.'}`,
          'warning'
        );
        return;
      }

      if (oldR2Key) {
        void deleteR2Object({ scope: 'platform', objectKey: oldR2Key });
      }
      if (prevUrl) {
        void evictBrandingAssetCache(prevUrl, []);
      }
      showToast(`Deleted custom section slot ${slotId}`, 'success');
    },
    [currentUser?.email, isSuperAdmin, logSuperAdminAction, sectionMedia, showToast]
  );

  const uploadBrandingSlotFile = useCallback(
    async (
      slotId: BrandingSlotId,
      blob: Blob,
      fileName: string,
      contentType: string,
      meta?: { width?: number; height?: number; format?: string }
    ): Promise<string> => {
      setBrandingUploadProgress({ slotId, percent: 5, stage: 'Uploading to Cloudflare R2...' });
      try {
        const { publicUrl, objectKey } = await uploadPlatformSlotToR2({
          slotId,
          blob,
          fileName,
          contentType,
          previousObjectKey: brandingR2KeysRef.current[slotId] ?? null,
          onProgress: (pct) => {
            setBrandingUploadProgress({
              slotId,
              percent: pct,
              stage: pct >= 99 ? 'Publishing R2 config manifest...' : 'Uploading to Cloudflare R2...',
            });
          },
        });

        const assetMeta = { ...meta, r2ObjectKey: objectKey };
        if (slotId === 'logo') {
          await setPlatformLogo(publicUrl, fileName, assetMeta);
        } else if (slotId === 'favicon') {
          await setPlatformFavicon(publicUrl, fileName, assetMeta);
        } else if (slotId === 'hero') {
          await setLoginBgGraphic(publicUrl, fileName, assetMeta);
        } else if (isValidSectionSlotId(slotId)) {
          await setSectionMedia(slotId, publicUrl, fileName, {
            ...assetMeta,
            label: sectionMedia[slotId]?.label,
          });
        } else {
          const industryMap: Partial<Record<BrandingSlotId, IndustrySolutionId>> = {
            industry_retail: 'retail',
            industry_bars: 'bars',
            industry_supermarkets: 'supermarkets',
            industry_pharmacies: 'pharmacies',
          };
          const industryId = industryMap[slotId];
          if (industryId) {
            await setIndustryImage(industryId, publicUrl, fileName, assetMeta);
          }
        }
        return publicUrl;
      } finally {
        setBrandingUploadProgress(null);
      }
    },
    [sectionMedia, setIndustryImage, setLoginBgGraphic, setPlatformFavicon, setPlatformLogo, setSectionMedia]
  );

  const uploadPartnerLogoFile = useCallback(
    async (
      blob: Blob,
      fileName: string,
      contentType: string,
      previousObjectKey?: string | null
    ): Promise<{ publicUrl: string; objectKey: string; bytes: number }> => {
      const safePrevKey =
        previousObjectKey && /^platform\/partner_logo\/[a-zA-Z0-9_.-]+$/.test(previousObjectKey)
          ? previousObjectKey
          : null;
      const uploaded = await uploadPlatformSlotToR2({
        slotId: 'partner_logo',
        blob,
        fileName,
        contentType,
        previousObjectKey: safePrevKey,
      });
      if (safePrevKey && safePrevKey !== uploaded.objectKey) {
        void deleteR2Object({ scope: 'platform', objectKey: safePrevKey });
      }
      return {
        publicUrl: uploaded.publicUrl,
        objectKey: uploaded.objectKey,
        bytes: uploaded.bytes,
      };
    },
    []
  );

  const refreshPlatformSettings = useCallback(async (): Promise<boolean> => {
    try {
      const settings = await getPlatformSettingsFromFirestore(true);
      if (!settings) {
        if (isFirestoreQuotaCooldownActive()) {
          showToast(
            'Firestore daily read quota reached; continuing with cached branding URLs.',
            'warning'
          );
        }
        return false;
      }

      applyFetchedPlatformSettings(settings);
      showToast('Platform branding synced from R2 manifest', 'success');
      return true;
    } catch {
      showToast('Could not refresh platform branding.', 'warning');
      return false;
    }
  }, [applyFetchedPlatformSettings, showToast]);

  const verifyAndRepairBrandingLinks = useCallback(async (): Promise<{
    repairedCount: number;
    brokenCount: number;
    r2Unconfigured: boolean;
  }> => {
    setIsCheckingBrandingHealth(true);
    try {
      const slots: Array<{
        slotId: BrandingSlotId;
        url: string | null;
        name: string;
        r2ObjectKey: string | null;
      }> = [
        {
          slotId: 'logo',
          url: platformLogo,
          name: platformLogoName || '',
          r2ObjectKey: brandingR2KeysRef.current.logo ?? extractR2KeyFromUrl(platformLogo),
        },
        {
          slotId: 'favicon',
          url: platformFavicon,
          name: platformFaviconName || '',
          r2ObjectKey: brandingR2KeysRef.current.favicon ?? extractR2KeyFromUrl(platformFavicon),
        },
        {
          slotId: 'hero',
          url: loginBgGraphic,
          name: loginBgGraphicName || '',
          r2ObjectKey: brandingR2KeysRef.current.hero ?? extractR2KeyFromUrl(loginBgGraphic),
        },
        {
          slotId: 'industry_retail',
          url: industryImages.retail?.url || null,
          name: industryImages.retail?.name || '',
          r2ObjectKey:
            industryImages.retail?.r2ObjectKey ??
            brandingR2KeysRef.current.industry_retail ??
            extractR2KeyFromUrl(industryImages.retail?.url),
        },
        {
          slotId: 'industry_bars',
          url: industryImages.bars?.url || null,
          name: industryImages.bars?.name || '',
          r2ObjectKey:
            industryImages.bars?.r2ObjectKey ??
            brandingR2KeysRef.current.industry_bars ??
            extractR2KeyFromUrl(industryImages.bars?.url),
        },
        {
          slotId: 'industry_supermarkets',
          url: industryImages.supermarkets?.url || null,
          name: industryImages.supermarkets?.name || '',
          r2ObjectKey:
            industryImages.supermarkets?.r2ObjectKey ??
            brandingR2KeysRef.current.industry_supermarkets ??
            extractR2KeyFromUrl(industryImages.supermarkets?.url),
        },
        {
          slotId: 'industry_pharmacies',
          url: industryImages.pharmacies?.url || null,
          name: industryImages.pharmacies?.name || '',
          r2ObjectKey:
            industryImages.pharmacies?.r2ObjectKey ??
            brandingR2KeysRef.current.industry_pharmacies ??
            extractR2KeyFromUrl(industryImages.pharmacies?.url),
        },
        ...Array.from(
          new Set<SectionMediaSlotId>([
            ...BUILTIN_SECTION_SLOT_IDS,
            ...Object.keys(sectionMedia).filter((k): k is SectionMediaSlotId => isValidSectionSlotId(k)),
          ])
        ).map((secSlotId) => {
          const entry = sectionMedia[secSlotId];
          return {
            slotId: secSlotId as BrandingSlotId,
            url: entry?.url || null,
            name: entry?.name || '',
            r2ObjectKey:
              entry?.r2ObjectKey ??
              brandingR2KeysRef.current[secSlotId] ??
              extractR2KeyFromUrl(entry?.url),
          };
        }),
      ];

      const bucketHealth = await checkR2StorageHealth({
        scope: 'platform',
        objectKeys: slots.map((s) => s.r2ObjectKey).filter((k): k is string => Boolean(k)),
      });
      setR2StorageHealth(bucketHealth);

      const results = await Promise.all(
        slots.map((s) =>
          verifyBrandingSlotHealth({
            slotId: s.slotId,
            assetUrl: s.url,
            r2ObjectKey: s.r2ObjectKey,
            bucketHealth,
          })
        )
      );

      const nextDiagnostics: Partial<Record<BrandingSlotId, BrandingSlotDiagnosticResult>> = {};
      let repairedCount = 0;
      let brokenCount = 0;
      const actor = currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin');
      const nowIso = new Date().toISOString();

      for (const res of results) {
        nextDiagnostics[res.slotId] = res;
        if (res.status === 'repaired' && res.url) {
          repairedCount++;
          const slotMeta = slots.find((s) => s.slotId === res.slotId);
          const repairedName = slotMeta?.name || '';
          const repairedKey = res.r2ObjectKey ?? extractR2KeyFromUrl(res.url);
          brandingR2KeysRef.current[res.slotId] = repairedKey;
          const existingSecEntry = isValidSectionSlotId(res.slotId)
            ? sectionMedia[res.slotId]
            : undefined;

          writeCachedBrandingSlot(res.slotId, {
            url: res.url,
            name: repairedName || undefined,
            label: existingSecEntry?.label,
            format: existingSecEntry?.format,
            r2ObjectKey: repairedKey,
            updatedAt: nowIso,
          });

          if (res.slotId === 'logo') {
            setPlatformLogoState(res.url);
            setPlatformLogoName(repairedName || null);
            void saveLargeKvAsset('platform_logo', res.url, repairedName || null).catch(() => {});
          } else if (res.slotId === 'favicon') {
            setPlatformFaviconState(res.url);
            setPlatformFaviconName(repairedName || null);
            void saveLargeKvAsset('platform_favicon', res.url, repairedName || null).catch(() => {});
          } else if (res.slotId === 'hero') {
            setLoginBgGraphicState(res.url);
            setLoginBgGraphicName(repairedName || null);
            void saveLargeKvAsset('login_bg_graphic', res.url, repairedName || null).catch(() => {});
          } else if (isValidSectionSlotId(res.slotId)) {
            const secId = res.slotId;
            setSectionMediaState((prev) => ({
              ...prev,
              [secId]: {
                ...prev[secId],
                url: res.url!,
                name: repairedName || undefined,
                r2ObjectKey: repairedKey,
                updatedAt: nowIso,
              },
            }));
            void saveLargeKvAsset(`section_media_${secId}`, res.url, repairedName || null).catch(() => {});
          } else {
            const indMap: Partial<Record<BrandingSlotId, IndustrySolutionId>> = {
              industry_retail: 'retail',
              industry_bars: 'bars',
              industry_supermarkets: 'supermarkets',
              industry_pharmacies: 'pharmacies',
            };
            const indId = indMap[res.slotId];
            if (indId) {
              setIndustryImagesState((prev) => ({
                ...prev,
                [indId]: { url: res.url!, name: repairedName || undefined, r2ObjectKey: repairedKey },
              }));
              void saveLargeKvAsset(`industry_img_${indId}`, res.url, repairedName || null).catch(() => {});
            }
          }

          await saveBrandingSlotToFirestore({
            slotId: res.slotId,
            slotLabel: existingSecEntry?.label,
            assetUrl: res.url,
            r2ObjectKey: repairedKey,
            assetName: repairedName,
            updatedAt: nowIso,
            updatedBy: actor,
          }).catch(() => {});
        } else if (
          res.status === 'broken_url' ||
          res.status === 'expired_signed_url' ||
          res.status === 'r2_unconfigured'
        ) {
          brokenCount++;
        }
      }

      setBrandingDiagnostics(nextDiagnostics);
      return {
        repairedCount,
        brokenCount,
        r2Unconfigured: bucketHealth.status === 'r2_unconfigured',
      };
    } finally {
      setIsCheckingBrandingHealth(false);
    }
  }, [
    currentUser?.email,
    industryImages,
    isSuperAdmin,
    loginBgGraphic,
    loginBgGraphicName,
    platformFavicon,
    platformFaviconName,
    platformLogo,
    platformLogoName,
    sectionMedia,
  ]);

  const resetAllPlatformBranding = useCallback(async () => {
    const hadAny = Boolean(
      platformLogo ||
        platformFavicon ||
        loginBgGraphic ||
        Object.keys(industryImages).length > 0 ||
        Object.keys(sectionMedia).length > 0
    );
    const oldR2Keys = Object.values(brandingR2KeysRef.current).filter(
      (k): k is string => Boolean(k)
    );

    setLoginBgGraphicState(null);
    setLoginBgGraphicName(null);
    setPlatformLogoState(null);
    setPlatformLogoName(null);
    setPlatformFaviconState(null);
    setPlatformFaviconName(null);
    setIndustryImagesState({});
    setSectionMediaState({});
    brandingR2KeysRef.current = {};

    await Promise.all([
      clearAllBrandingAssetCaches().catch(() => {}),
      clearAllLargeBrandingKv().catch(() => {}),
    ]);

    const cloudResult = await clearAllBrandingSlotsInFirestore(
      currentUser?.email || (isSuperAdmin ? PLATFORM_SUPPORT_EMAIL : 'super_admin')
    );

    if (hadAny) {
      logSuperAdminAction(
        'platform',
        'business',
        'platform-branding-reset-all',
        'update',
        'Reset all custom platform branding assets (logo, favicon, hero visual, industry cards, and landing sections) to static defaults',
        { hadCustomAssets: true },
        {
          loginBgGraphic: null,
          platformLogo: null,
          platformFavicon: null,
          industryImages: {},
          sectionMedia: {},
        }
      );
    }

    if (!cloudResult.ok) {
      showToast(
        `Defaults restored locally, but cloud sync could not complete: ${cloudResult.error || 'Verify Platform Support Google sign-in.'}`,
        'warning'
      );
      return;
    }

    oldR2Keys.forEach((key) => {
      void deleteR2Object({ scope: 'platform', objectKey: key });
    });

    showToast('All platform branding assets reset to bundled SokoPoS defaults', 'success');
  }, [
    currentUser?.email,
    industryImages,
    isSuperAdmin,
    logSuperAdminAction,
    loginBgGraphic,
    platformFavicon,
    platformLogo,
    sectionMedia,
    showToast,
  ]);

  // 7. Multi-Tenant Locations Store (persisted in IndexedDB)
  const [allLocations, setAllLocations] = useState<Location[]>(INITIAL_LOCATIONS);
  const allLocationsRef = useRef<Location[]>(allLocations);
  allLocationsRef.current = allLocations;

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    syncNormalizedStoreRecords('locations', allLocations).catch((err) =>
      console.warn('IndexedDB locations persist notice:', err)
    );
  }, [allLocations]);

  // Scoped Locations for active tenant
  const locations = useMemo(() => {
    return allLocations.filter((loc) => loc.businessId === activeBusinessId);
  }, [allLocations, activeBusinessId]);

  const [currentLocationId, setCurrentLocationIdState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEYS.CURRENT_LOC) || (INITIAL_LOCATIONS[0].id);
  });

  const currentLocation = useMemo(() => {
    const found = locations.find((l) => l.id === currentLocationId);
    if (found) return found;
    return locations[0] || {
      id: 'loc-default',
      businessId: activeBusinessId,
      name: 'Default Terminal',
      code: 'DFT-01',
      city: 'Nairobi',
      address: 'Main Store',
      phone: '+254 700 000 000',
      taxId: currentBusiness?.taxNumber || 'P000000000X',
      currency: currentBusiness?.currency || 'KES',
      isOnline: true,
      lastSynced: new Date().toISOString(),
      terminalName: 'Main Terminal',
    };
  }, [locations, currentLocationId, activeBusinessId, currentBusiness]);

  const setCurrentLocationId = (id: string) => {
    setCurrentLocationIdState(id);
    localStorage.setItem(STORAGE_KEYS.CURRENT_LOC, id);
    showToast(`Active register set to ${locations.find((l) => l.id === id)?.name || id}`, 'info');
  };

  const addLocation = (loc: Omit<Location, 'id' | 'businessId' | 'isOnline' | 'lastSynced'>) => {
    if (!isSuperAdmin && isQuotaAtOrAboveLimit(locations.length, entitlements.limits.maxBranches)) {
      soundFx.playError();
      const nextRequiredTier = getRequiredTierForBranchCount(locations.length + 1);
      openUpgradePrompt({
        title: 'Store Branch Limit Reached',
        description: `Your ${entitlements.tierName} plan supports up to ${entitlements.limits.maxBranches} store branch${entitlements.limits.maxBranches === 1 ? '' : 'es'}. Upgrade to ${formatTierDisplayName(nextRequiredTier)} to add another branch.`,
        requiredTier: nextRequiredTier,
        featureLabel: 'Multi-Branch Store Locations',
        quotaMetric: {
          label: 'Store Branches',
          used: locations.length,
          limit: entitlements.limits.maxBranches,
        },
      });
      return;
    }

    const newLoc: Location = {
      ...loc,
      id: `loc-${Date.now()}`,
      businessId: activeBusinessId,
      isOnline: true,
      lastSynced: new Date().toISOString(),
      isPendingCloudSync: !isOnline,
    };
    const shouldVerifyServerQuota =
      isOnline && Boolean(auth.currentUser) && !isSuperAdmin && !isDemoBusinessId(activeBusinessId);

    setAllLocations((prev) => [...prev, newLoc]);
    void queueMutationToOutbox({
      businessId: activeBusinessId,
      collectionName: 'locations',
      docId: newLoc.id,
      operation: 'upsert',
      payload: newLoc,
      label: `Branch ${newLoc.name}`,
      immediateDispatch: !shouldVerifyServerQuota,
    });

    const finalizeCreatedBranch = () => {
      if (isSuperAdmin) {
        logSuperAdminAction(
          activeBusinessId,
          'location',
          newLoc.id,
          'create',
          `Created branch ${newLoc.name}`,
          null,
          newLoc
        );
      }
      logAdminActivity({
        category: 'branch',
        action: 'create_branch',
        description: `Created branch store ${newLoc.name} (${newLoc.city}, Code: ${newLoc.code})`,
        recordType: 'location',
        recordId: newLoc.id,
        beforeValue: null,
        afterValue: newLoc,
      });
      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        const nextLocs = [
          ...allLocations.filter((l) => l.businessId === activeBusinessId && l.id !== newLoc.id),
          newLoc,
        ];
        void flushR2MirrorSyncRef.current?.(activeBusinessId, {
          products: [],
          locations: nextLocs,
          bumpStamp: true,
          source: 'catalog_mutation',
        });
      }
      showToast(`Branch ${newLoc.name} registered`, 'success');
    };

    if (!shouldVerifyServerQuota) {
      finalizeCreatedBranch();
      return;
    }

    void (async () => {
      const quotaCheck = await verifyTenantQuotaOnServer('branch', 1, newLoc.id);
      if (!quotaCheck.allowed) {
        setAllLocations((prev) => prev.filter((l) => l.id !== newLoc.id));
        const outboxId = createOutboxMutationId('locations', newLoc.id);
        void removeOutboxEntries([outboxId]);
        setOutboxItems((prev) => prev.filter((o) => o.id !== outboxId));
        soundFx.playError();
        if (quotaCheck.code === 'SUBSCRIPTION_SUSPENDED') {
          showToast(
            quotaCheck.error ||
              'Store access is currently suspended. Complete subscription payment to add branches.',
            'error'
          );
        } else {
          const usedCount = quotaCheck.used ?? locations.length;
          const limitCount =
            typeof quotaCheck.limit === 'number' && quotaCheck.limit > 0
              ? quotaCheck.limit
              : entitlements.limits.maxBranches;
          const nextRequiredTier =
            quotaCheck.requiredTier || getRequiredTierForBranchCount(usedCount + 1);
          openUpgradePrompt({
            title: 'Store Branch Limit Reached',
            description:
              quotaCheck.error ||
              `Your ${entitlements.tierName} plan supports up to ${limitCount} store branch${limitCount === 1 ? '' : 'es'}. Upgrade to ${formatTierDisplayName(nextRequiredTier)} to add another branch.`,
            requiredTier: nextRequiredTier,
            featureLabel: 'Multi-Branch Store Locations',
            quotaMetric:
              limitCount > 0
                ? {
                    label: 'Store Branches',
                    used: usedCount,
                    limit: limitCount,
                  }
                : undefined,
          });
        }
        return;
      }

      void queueMutationToOutbox({
        businessId: activeBusinessId,
        collectionName: 'locations',
        docId: newLoc.id,
        operation: 'upsert',
        payload: newLoc,
        label: `Branch ${newLoc.name}`,
        immediateDispatch: true,
      });
      finalizeCreatedBranch();
    })();
  };

  const updateLocation = (id: string, updates: Partial<Location>) => {
    const oldLoc = allLocations.find((l) => l.id === id);
    if (!oldLoc) return;

    const isOwnerActing =
      isSuperAdmin ||
      (currentUser?.authProvider !== 'credentials' &&
        (currentUser?.role === 'business_owner' ||
          currentUser?.isBusinessOwner ||
          (Boolean(currentUser?.email) &&
            Boolean(currentBusiness?.ownerEmail) &&
            currentUser?.email?.toLowerCase() === currentBusiness?.ownerEmail?.toLowerCase())));

    const safeUpdates: Partial<Location> = isOwnerActing
      ? updates
      : (() => {
          const {
            manualMpesaSettings: _omitManual,
            mpesaType: _omitType,
            mpesaTill: _omitTill,
            mpesaPaybill: _omitPaybill,
            mpesaAccount: _omitAccount,
            darajaConfig: _omitDaraja,
            intasendConfig: _omitIntaSend,
            posStkSettings: _omitPosStk,
            digitaxBranchId: _omitDigitaxBranch,
            digitaxEnvironment: _omitDigitaxEnv,
            digitaxKraPin: _omitDigitaxPin,
            digitaxHasApiKey: _omitDigitaxHasKey,
            digitaxKeyMasked: _omitDigitaxMask,
            digitaxKeyUpdatedAt: _omitDigitaxAt,
            digitaxOverrideEnabled: _omitDigitaxOverride,
            ...rest
          } = updates;
          return rest;
        })();

    const updatedLoc: Location = {
      ...oldLoc,
      ...safeUpdates,
      isPendingCloudSync: !isOnline,
    };
    setAllLocations((prev) =>
      prev.map((l) => (l.id === id ? updatedLoc : l))
    );
    void queueMutationToOutbox({
      businessId: oldLoc.businessId || activeBusinessId,
      collectionName: 'locations',
      docId: id,
      operation: 'upsert',
      payload: updatedLoc,
      label: `Branch ${updatedLoc.name}`,
    });
    if (isSuperAdmin) {
      logSuperAdminAction(
        oldLoc.businessId,
        'location',
        id,
        'update',
        `Updated branch ${updates.name || oldLoc.name}`,
        oldLoc,
        { ...oldLoc, ...updates }
      );
    }
    logAdminActivity({
      category: 'branch',
      action: 'update_branch',
      description: `Updated branch ${updates.name || oldLoc.name} settings`,
      recordType: 'location',
      recordId: id,
      beforeValue: oldLoc,
      afterValue: updatedLoc,
    });
    showToast(`Branch ${updates.name || oldLoc.name} updated`, 'success');
    if (isOnline && !isDemoBusinessId(oldLoc.businessId || activeBusinessId)) {
      const targetBiz = oldLoc.businessId || activeBusinessId;
      const nextLocs = allLocations
        .filter((l) => l.businessId === targetBiz)
        .map((l) => (l.id === id ? updatedLoc : l));
      void flushR2MirrorSyncRef.current?.(targetBiz, {
        products: [],
        locations: nextLocs,
        bumpStamp: true,
        source: 'catalog_mutation',
      });
    }
  };

  const deleteLocation = (id: string) => {
    const targetLoc = allLocations.find((l) => l.id === id);
    if (!targetLoc) return;

    // Strict validation: At least one branch must remain
    const bizLocations = allLocations.filter((l) => l.businessId === targetLoc.businessId);
    if (bizLocations.length <= 1) {
      showToast('Cannot remove branch: At least one active branch is required for this business profile.', 'error');
      return;
    }

    requestDestructiveAction({
      title: `Remove Store Branch: ${targetLoc.name}`,
      description: `You are about to permanently delete the branch "${targetLoc.name}" (${targetLoc.city}, Code: ${targetLoc.code}) from ${currentBusiness.name}. Active terminal bindings will be released.`,
      warningNote: 'This action cannot be undone. Terminal sales history remains preserved under the business ledger.',
      recordType: 'location',
      recordId: id,
      businessId: targetLoc.businessId,
      onConfirm: () => {
        // Switch active location if deleting current location
        if (currentLocationId === id) {
          const remaining = bizLocations.filter((l) => l.id !== id);
          if (remaining.length > 0) {
            setCurrentLocationIdState(remaining[0].id);
            localStorage.setItem(STORAGE_KEYS.CURRENT_LOC, remaining[0].id);
          }
        }

        setAllLocations((prev) => prev.filter((l) => l.id !== id));
        void queueMutationToOutbox({
          businessId: targetLoc.businessId || activeBusinessId,
          collectionName: 'locations',
          docId: id,
          operation: 'delete',
          payload: { id, businessId: targetLoc.businessId || activeBusinessId },
          label: `Delete branch ${targetLoc.name}`,
        });
        if (isSuperAdmin) {
          logSuperAdminAction(
            targetLoc.businessId,
            'location',
            id,
            'delete',
            `Deleted store branch ${targetLoc.name} (${targetLoc.city})`,
            targetLoc,
            null
          );
        }
        logAdminActivity({
          category: 'branch',
          action: 'delete_branch',
          description: `Deleted store branch ${targetLoc.name} (${targetLoc.city})`,
          recordType: 'location',
          recordId: id,
          beforeValue: targetLoc,
          afterValue: null,
        });
        showToast(`Store branch ${targetLoc.name} removed successfully`, 'success');
        if (isOnline && !isDemoBusinessId(targetLoc.businessId || activeBusinessId)) {
          const targetBiz = targetLoc.businessId || activeBusinessId;
          void flushR2MirrorSyncRef.current?.(targetBiz, {
            products: [],
            locations: bizLocations.filter((l) => l.id !== id),
            bumpStamp: true,
            source: 'catalog_mutation',
          });
        }
      },
    });
  };

  // 8. Multi-Tenant System Users Store (Staff, persisted in IndexedDB)
  const [allSystemUsers, setAllSystemUsers] = useState<Cashier[]>(INITIAL_SYSTEM_USERS);
  const allSystemUsersRef = useRef<Cashier[]>(INITIAL_SYSTEM_USERS);
  allSystemUsersRef.current = allSystemUsers;

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    syncNormalizedStoreRecords('system_users', allSystemUsers).catch((err) =>
      console.warn('IndexedDB system users persist notice:', err)
    );
  }, [allSystemUsers]);

  const DEFAULT_DEMO_OWNER_PIN_HASH = '$2b$10$g925CNtpaFfvsV/TNlwblucRcqdLXBHj5NsDDYiXvKkgByQUBVoGq';

  const sortTenantCashiersOwnerFirst = useCallback((users: Cashier[]): Cashier[] => {
    if (users.length <= 1) return users;
    const rankOf = (u: Cashier): number => {
      if (u.id.startsWith('user-owner-')) return 0;
      if (u.role === 'business_owner') return 1;
      if (u.role === 'super_admin') return 2;
      return 3;
    };
    return [...users].sort((a, b) => rankOf(a) - rankOf(b));
  }, []);

  const buildOwnerCashierRecord = useCallback(
    (biz: Business, authUser?: AuthUser | null): Cashier => {
      const bizOwnerName =
        biz.ownerName &&
        biz.ownerName !== 'New Business' &&
        biz.ownerName !== 'Business Account'
          ? biz.ownerName.trim()
          : '';
      const resolvedName = bizOwnerName || authUser?.name?.trim() || 'Business Owner';
      const resolvedEmail = biz.ownerEmail || authUser?.email || 'owner@sokopos.local';
      const derivedInitials = resolvedName
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase();
      return {
        id: `user-owner-${biz.id}`,
        businessId: biz.id,
        name: resolvedName,
        ...(authUser?.displayName ? { displayName: authUser.displayName } : {}),
        initials: derivedInitials || authUser?.initials || 'BO',
        code: '#1001',
        username: resolvedEmail.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '.') || 'owner',
        pin: biz.id === 'biz-demo' ? DEFAULT_DEMO_OWNER_PIN_HASH : PROTECTED_PIN_MASK,
        role: 'business_owner',
        avatarColor: normalizeAvatarColorClass(authUser?.avatarColor, 'bg-indigo-600'),
        ...(authUser?.avatarUrl && isCdnHttpsUrl(authUser.avatarUrl) && authUser.avatarR2Key
          ? { avatarUrl: authUser.avatarUrl, avatarR2Key: authUser.avatarR2Key }
          : {}),
        shiftStartedAt: biz.createdAt || new Date().toISOString(),
        assignedLocationId: `loc-main-${biz.id}`,
      };
    },
    []
  );

  const buildSuperAdminOperatorCashier = useCallback(
    (authUser: AuthUser, businessId: string, assignedLocationId?: string): Cashier => {
      const resolvedName = authUser.name?.trim() || 'Platform Support';
      const derivedInitials = resolvedName
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase();
      return {
        id: `super-admin-${authUser.firebaseUid || authUser.id || 'platform'}`,
        businessId,
        name: resolvedName,
        ...(authUser.displayName ? { displayName: authUser.displayName } : {}),
        initials: authUser.initials || derivedInitials || 'PS',
        code: '#0001',
        username: (authUser.email || 'platform.support').split('@')[0].toLowerCase(),
        pin: businessId === 'biz-demo' ? DEFAULT_DEMO_OWNER_PIN_HASH : PROTECTED_PIN_MASK,
        role: 'super_admin',
        avatarColor: normalizeAvatarColorClass(authUser.avatarColor, 'bg-purple-600'),
        ...(authUser.avatarUrl ? { avatarUrl: authUser.avatarUrl } : {}),
        ...(authUser.avatarR2Key ? { avatarR2Key: authUser.avatarR2Key } : {}),
        shiftStartedAt: authUser.createdAt || new Date().toISOString(),
        assignedLocationId: assignedLocationId || `loc-main-${businessId}`,
      };
    },
    []
  );

  // Scoped System Users for active tenant (owner record always prioritized first)
  const systemUsers = useMemo(() => {
    return sortTenantCashiersOwnerFirst(
      allSystemUsers.filter((u) => u.businessId === activeBusinessId)
    );
  }, [allSystemUsers, activeBusinessId, sortTenantCashiersOwnerFirst]);

  // Appointed Public Demo Cashier Profile (resolved from system users)
  const appointedDemoCashier = useMemo<Cashier | null>(() => {
    return (
      allSystemUsers.find((u) => u.id === appointedDemoCashierId) ||
      allSystemUsers.find((u) => u.code === '#7000') ||
      allSystemUsers.find((u) => u.role === 'cashier') ||
      INITIAL_SYSTEM_USERS[0] ||
      null
    );
  }, [allSystemUsers, appointedDemoCashierId]);

  const appointDemoCashier = useCallback(
    (cashierId: string) => {
      const target = allSystemUsers.find((u) => u.id === cashierId);
      if (!target) return;
      setAppointedDemoCashierId(cashierId);
      localStorage.setItem(STORAGE_KEYS.APPOINTED_DEMO_CASHIER_ID, cashierId);

      // Save to current business profile
      setBusinesses((prev) =>
        prev.map((b) => (b.id === activeBusinessId ? { ...b, appointedDemoCashierId: cashierId } : b))
      );

      // Tag in-memory system users
      setAllSystemUsers((prev) =>
        prev.map((u) => ({
          ...u,
          isAppointedDemo: u.id === cashierId,
        }))
      );

      soundFx.playBarcodeBeep();
      showToast(`"${target.name}" (${target.code}) appointed as the public demo cashier profile.`, 'success');
    },
    [allSystemUsers, activeBusinessId, showToast, soundFx]
  );

  // Auto-upgrade any legacy unhashed staff PINs stored in localStorage to server Bcrypt hashes
  useEffect(() => {
    const unhashedUsers = allSystemUsers.filter(
      (u) => u.pin && !isProtectedPin(u.pin) && !isBcryptHash(u.pin)
    );
    if (unhashedUsers.length > 0 && auth.currentUser) {
      auth.currentUser
        .getIdToken()
        .then((idToken) =>
          fetch(resolveApiUrl('/api/auth/bulk-hash-pins'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              items: unhashedUsers.map((u) => ({ id: u.id, pin: u.pin })),
            }),
          })
        )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.results && Array.isArray(data.results)) {
            const hashMap = new Map<string, string>(data.results.map((r: any) => [String(r.id), String(r.hash)]));
            setAllSystemUsers((prev) =>
              prev.map((u) => {
                const newHash = hashMap.get(u.id);
                if (newHash) {
                  return { ...u, pin: String(newHash) };
                }
                return u;
              })
            );
          }
        })
        .catch((err) => console.warn('Legacy PIN auto-hash note:', err));
    }
  }, []);

  // Ensure default flagship location and primary owner cashier for any tenant
  const ensureTenantDefaults = useCallback((biz: Business) => {
    if (!biz || !biz.id) return;

    // 1. Ensure at least one flagship branch location exists
    setAllLocations((prevLocs) => {
      const existing = prevLocs.filter((l) => l.businessId === biz.id);
      if (existing.length > 0) return prevLocs;
      const defaultLoc: Location = {
        id: `loc-main-${biz.id}`,
        businessId: biz.id,
        name: `${biz.name} Main Branch`,
        code: 'MAIN-01',
        city: 'Nairobi',
        address: 'Central Retail District',
        phone: '+254 700 000 000',
        taxId: biz.taxNumber || 'P011223344A',
        currency: biz.currency || 'KES',
        isOnline: true,
        lastSynced: new Date().toISOString(),
        terminalName: 'Terminal #01 (Main)',
      };
      const isCurrentSA = isVerifiedSuperAdminForUid(auth.currentUser?.uid);
      const canWriteTenantDefaults = Boolean(
        isOnline &&
          auth.currentUser &&
          (auth.currentUser.emailVerified || isCurrentSA) &&
          (isCurrentSA ||
            biz.ownerEmail?.toLowerCase() === auth.currentUser.email?.toLowerCase())
      );
      if (canWriteTenantDefaults) {
        saveLocationToFirestore(defaultLoc).catch((e) => console.warn('Sync default loc:', e));
      }
      return [...prevLocs, defaultLoc];
    });

    // 2. Ensure business owner primary account exists in allSystemUsers (even when staff cashiers already exist)
    if (!isDemoBusinessId(biz.id) && biz.id !== 'biz-upfront') {
      setAllSystemUsers((prevUsers) => {
        const existingTenantUsers = prevUsers.filter((u) => u.businessId === biz.id);
        const ownerRecordId = `user-owner-${biz.id}`;
        const hasOwnerRecord = existingTenantUsers.some(
          (u) => u.id === ownerRecordId || u.role === 'business_owner'
        );
        if (hasOwnerRecord) return prevUsers;

        const ownerStaff = buildOwnerCashierRecord(biz, currentUserRef.current);
        const fbEmail = auth.currentUser?.email?.toLowerCase().trim() || '';
        const isSA = isVerifiedSuperAdminForUid(auth.currentUser?.uid);
        const canWriteCashier = Boolean(
          isOnlineRef.current &&
            auth.currentUser &&
            (auth.currentUser.emailVerified || isSA) &&
            (isSA ||
              (biz.ownerEmail && biz.ownerEmail.toLowerCase().trim() === fbEmail))
        );
        if (canWriteCashier && !persistedOwnerBackfillRef.current.has(biz.id)) {
          persistedOwnerBackfillRef.current.add(biz.id);
          saveCashierToFirestore(ownerStaff).catch((e) => {
            persistedOwnerBackfillRef.current.delete(biz.id);
            console.warn('Sync default owner user:', e);
          });
          if (existingTenantUsers.length > 0) {
            void flushR2MirrorSyncRef.current?.(biz.id, {
              products: [],
              cashiers: [ownerStaff, ...existingTenantUsers],
              bumpStamp: true,
              source: 'catalog_mutation',
            });
          }
        }
        return [ownerStaff, ...prevUsers];
      });
    }
  }, [buildOwnerCashierRecord]);

  const healedTenantsRef = useRef<Set<string>>(new Set());

  // Auto-heal active business defaults on initial load, tenant switches, and after remote staff hydration
  useEffect(() => {
    if (
      currentBusiness &&
      currentBusiness.id &&
      currentBusiness.id !== 'biz-upfront' &&
      !isDemoBusinessId(currentBusiness.id)
    ) {
      const hasOwnerRecord = systemUsers.some(
        (u) => u.id === `user-owner-${currentBusiness.id}` || u.role === 'business_owner'
      );
      if (!healedTenantsRef.current.has(currentBusiness.id) || !hasOwnerRecord) {
        healedTenantsRef.current.add(currentBusiness.id);
        ensureTenantDefaults(currentBusiness);
      }
    }
  }, [currentBusiness?.id, systemUsers, ensureTenantDefaults]);

  const createSystemUser = async (user: Omit<Cashier, 'id' | 'businessId'>): Promise<boolean> => {
    // Only authenticated business owners or super-admin can create system users
    if (!currentUser || (currentUser.role !== 'business_owner' && currentUser.role !== 'super_admin')) {
      showToast('Unauthorized: Only a business owner or administrator can create system users.', 'error');
      return false;
    }

    if (!isSuperAdmin && isQuotaAtOrAboveLimit(systemUsers.length, entitlements.limits.maxStaffUsers)) {
      soundFx.playError();
      const nextRequiredTier = getRequiredTierForStaffCount(systemUsers.length + 1);
      openUpgradePrompt({
        title: 'Staff Account Limit Reached',
        description: `Your ${entitlements.tierName} plan supports up to ${entitlements.limits.maxStaffUsers} staff seat${entitlements.limits.maxStaffUsers === 1 ? '' : 's'}. Upgrade to ${formatTierDisplayName(nextRequiredTier)} to add more team members.`,
        requiredTier: nextRequiredTier,
        featureLabel: 'Additional Staff Seats',
        quotaMetric: {
          label: 'Staff Accounts',
          used: systemUsers.length,
          limit: entitlements.limits.maxStaffUsers,
        },
      });
      return false;
    }

    // Edge Case 3: Shared logins are prohibited, as they render attribution meaningless
    const rawUsername = (user.username || user.name.toLowerCase().replace(/\s+/g, '.')).trim().toLowerCase();
    const GENERIC_PROHIBITED = ['cashier', 'shared', 'pos', 'terminal', 'till', 'store', 'user', 'staff', 'counter', 'operator', 'guest', 'general'];
    if (!rawUsername || GENERIC_PROHIBITED.includes(rawUsername)) {
      showToast(
        `Shared logins prohibited: Generic or empty account identity "${rawUsername}" is forbidden. Each operator must have an individual personal account.`,
        'error'
      );
      return false;
    }

    const rawCode = (user.code || '').trim();
    const cleanCode = rawCode.toLowerCase().replace(/^#/, '');
    if (!cleanCode) {
      showToast('Staff ID / Code is required and must be unique across SokoPoS.', 'error');
      return false;
    }

    // Refresh current tenant cashiers from Firestore + verify global identity availability via server endpoint
    let globalUsers: Cashier[] = [...allSystemUsers];
    if (isOnline && auth.currentUser) {
      try {
        const [tenantRemoteCashiers, serverAvailability] = await Promise.all([
          getTenantCashiersFromFirestore(activeBusinessId),
          checkStaffIdentityAvailabilityOnServer({ username: rawUsername, code: rawCode }),
        ]);
        if (tenantRemoteCashiers && tenantRemoteCashiers.length > 0) {
          const map = new Map<string, Cashier>();
          globalUsers.forEach((u) => map.set(u.id, u));
          tenantRemoteCashiers.forEach((r) => map.set(r.id, r));
          globalUsers = Array.from(map.values());
        }
        if (serverAvailability && !serverAvailability.usernameAvailable) {
          showToast(
            `Username "${rawUsername}" is already assigned in SokoPoS. No two staff members can share a username.`,
            'error'
          );
          return false;
        }
        if (serverAvailability && !serverAvailability.codeAvailable) {
          showToast(
            `Staff ID "${rawCode}" is already assigned in SokoPoS. No two staff members can share a Staff ID.`,
            'error'
          );
          return false;
        }
      } catch (err) {
        console.warn('Targeted staff uniqueness check fallback to local state:', err);
      }
    }

    // Enforce tenant/local uniqueness as immediate guard
    const existingSameUsername = globalUsers.find(
      (u) => u.username?.trim().toLowerCase() === rawUsername
    );
    if (existingSameUsername) {
      showToast(
        `Username "${rawUsername}" is already assigned to ${existingSameUsername.name}. No two staff members in SokoPoS can share a username.`,
        'error'
      );
      return false;
    }

    const existingSameCode = globalUsers.find(
      (u) => u.code?.trim().toLowerCase().replace(/^#/, '') === cleanCode
    );
    if (existingSameCode) {
      showToast(
        `Staff ID "${rawCode}" is already assigned to ${existingSameCode.name}. No two staff members in SokoPoS can share a Staff ID.`,
        'error'
      );
      return false;
    }

    let hashedPin = user.pin;
    if (!isBcryptHash(user.pin)) {
      hashedPin = await hashPinOnServer(user.pin);
    }

    let newUserId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    while (globalUsers.some((u) => u.id === newUserId)) {
      newUserId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }

    if (user.role !== 'business_owner' && user.role !== 'super_admin') {
      // Isolate staff PIN hash into server-only credentials vault (also enforces global uniqueness on server)
      const credRes = await saveStaffCredentialOnServer({
        cashierId: newUserId,
        businessId: activeBusinessId,
        hash: hashedPin,
        role: user.role,
        name: user.name,
        code: rawCode,
        username: rawUsername,
      });

      if (!credRes.success && credRes.status === 409) {
        showToast(credRes.error || 'Staff ID or Username is already in use in SokoPoS.', 'error');
        return false;
      }
      if (!credRes.success && credRes.status === 403) {
        if (credRes.code === 'DISALLOWED_STAFF_ROLE' || credRes.code === 'SUBSCRIPTION_SUSPENDED') {
          showToast(credRes.error || 'Cannot create staff credential.', 'error');
          return false;
        }
        const nextRequiredTier = getRequiredTierForStaffCount(systemUsers.length + 1);
        openUpgradePrompt({
          title: 'Staff Account Limit Reached',
          description: credRes.error || `Your ${entitlements.tierName} plan has reached its staff seat limit.`,
          requiredTier: nextRequiredTier,
          featureLabel: 'Additional Staff Seats',
          quotaMetric:
            entitlements.limits.maxStaffUsers > 0
              ? { label: 'Staff Accounts', used: systemUsers.length, limit: entitlements.limits.maxStaffUsers }
              : undefined,
        });
        return false;
      }
      if (!credRes.success && credRes.status && credRes.status >= 400 && credRes.status < 500) {
        showToast(credRes.error || 'Could not save staff credentials.', 'error');
        return false;
      }
    }

    const normalizedLocationId =
      typeof user.assignedLocationId === 'string' ? user.assignedLocationId.trim() : '';

    const newUser: Cashier = {
      ...user,
      ...(user.displayName !== undefined ? { displayName: sanitizeDisplayName(user.displayName) } : {}),
      avatarColor: normalizeAvatarColorClass(user.avatarColor, DEFAULT_AVATAR_COLOR),
      ...(user.avatarUrl !== undefined
        ? { avatarUrl: isCdnHttpsUrl(user.avatarUrl) ? user.avatarUrl.trim() : '' }
        : {}),
      ...(user.avatarR2Key !== undefined
        ? { avatarR2Key: String(user.avatarR2Key || '').trim() }
        : {}),
      code: rawCode,
      username: rawUsername,
      pin: PROTECTED_PIN_MASK,
      assignedLocationId: normalizedLocationId,
      id: newUserId,
      businessId: activeBusinessId,
      isPendingCloudSync: true,
    };

    const nextUsersSnapshot = [...allSystemUsersRef.current.filter((u) => u.id !== newUser.id), newUser];
    allSystemUsersRef.current = nextUsersSnapshot;
    setAllSystemUsers(nextUsersSnapshot);

    await queueMutationToOutbox({
      businessId: activeBusinessId,
      collectionName: 'cashiers',
      docId: newUser.id,
      operation: 'upsert',
      payload: newUser,
      label: `Staff ${newUser.name}`,
    });

    if (isSuperAdmin) {
      logSuperAdminAction(
        activeBusinessId,
        'user',
        newUser.id,
        'create',
        `Super-admin provisioned system user ${newUser.name} (${newUser.role}) with server-isolated Bcrypt PIN`,
        null,
        newUser
      );
    }

    // Edge Case 5: Classified as administrative activity, attributed to performing admin
    logAdminActivity({
      category: 'staff',
      action: 'create_staff',
      description: `Created operator account for ${newUser.name} (Role: ${newUser.role}, Code: ${newUser.code}, Username: ${newUser.username}) with server-isolated PIN`,
      recordType: 'user',
      recordId: newUser.id,
      beforeValue: null,
      afterValue: { name: newUser.name, role: newUser.role, username: newUser.username },
    });

    showToast(`System user ${newUser.name} created (individual account attribution enforced)`, 'success');
    if (isOnline && !isDemoBusinessId(activeBusinessId)) {
      const nextStaff = allSystemUsersRef.current.filter((u) => u.businessId === activeBusinessId);
      void flushR2MirrorSyncRef.current?.(activeBusinessId, {
        products: [],
        cashiers: nextStaff,
        bumpStamp: true,
        source: 'catalog_mutation',
      });
    }
    return true;
  };

  const updateSystemUser = async (id: string, updates: Partial<Cashier>): Promise<boolean> => {
    const oldUser = allSystemUsersRef.current.find((u) => u.id === id);
    if (!oldUser) return false;
    const targetBusinessId = oldUser.businessId || activeBusinessId;

    const GENERIC_PROHIBITED = ['cashier', 'shared', 'pos', 'terminal', 'till', 'store', 'user', 'staff', 'counter', 'operator', 'guest', 'general'];
    const normalizedUsername = updates.username !== undefined ? updates.username.trim().toLowerCase() : undefined;
    const normalizedCode = updates.code !== undefined ? updates.code.trim() : undefined;
    const cleanCode = normalizedCode !== undefined ? normalizedCode.toLowerCase().replace(/^#/, '') : undefined;

    if (normalizedUsername !== undefined) {
      if (!normalizedUsername || GENERIC_PROHIBITED.includes(normalizedUsername)) {
        showToast(
          `Shared logins prohibited: Generic or empty account identity "${normalizedUsername || ''}" is forbidden. Each operator must have an individual personal account.`,
          'error'
        );
        return false;
      }
    }

    if (normalizedCode !== undefined && !cleanCode) {
      showToast('Staff ID / Code cannot be empty.', 'error');
      return false;
    }

    // Refresh current tenant cashiers from Firestore + verify global identity availability via server endpoint
    let globalUsers: Cashier[] = [...allSystemUsersRef.current];
    if (isOnline && auth.currentUser && (normalizedUsername !== undefined || cleanCode !== undefined)) {
      try {
        const [tenantRemoteCashiers, serverAvailability] = await Promise.all([
          getTenantCashiersFromFirestore(targetBusinessId),
          checkStaffIdentityAvailabilityOnServer({
            username: normalizedUsername,
            code: normalizedCode,
            excludeCashierId: id,
          }),
        ]);
        if (tenantRemoteCashiers && tenantRemoteCashiers.length > 0) {
          const map = new Map<string, Cashier>();
          globalUsers.forEach((u) => map.set(u.id, u));
          tenantRemoteCashiers.forEach((r) => map.set(r.id, r));
          globalUsers = Array.from(map.values());
        }
        if (normalizedUsername !== undefined && serverAvailability && !serverAvailability.usernameAvailable) {
          showToast(
            `Username "${normalizedUsername}" is already assigned in SokoPoS. No two staff members can share a username.`,
            'error'
          );
          return false;
        }
        if (cleanCode !== undefined && serverAvailability && !serverAvailability.codeAvailable) {
          showToast(
            `Staff ID "${normalizedCode}" is already assigned in SokoPoS. No two staff members can share a Staff ID.`,
            'error'
          );
          return false;
        }
      } catch (err) {
        console.warn('Targeted staff uniqueness check fallback on update:', err);
      }
    }

    if (normalizedUsername !== undefined) {
      const existingUsername = globalUsers.find(
        (u) => u.id !== id && u.username?.trim().toLowerCase() === normalizedUsername
      );
      if (existingUsername) {
        showToast(
          `Username "${normalizedUsername}" is already assigned to ${existingUsername.name}. No two staff members in SokoPoS can share a username.`,
          'error'
        );
        return false;
      }
    }

    if (cleanCode !== undefined) {
      const existingCode = globalUsers.find(
        (u) => u.id !== id && u.code?.trim().toLowerCase().replace(/^#/, '') === cleanCode
      );
      if (existingCode) {
        showToast(
          `Staff ID "${normalizedCode}" is already assigned to ${existingCode.name}. No two staff members in SokoPoS can share a Staff ID.`,
          'error'
        );
        return false;
      }
    }

    const finalUpdates: Partial<Cashier> = {
      ...updates,
      ...(normalizedUsername !== undefined ? { username: normalizedUsername } : {}),
      ...(normalizedCode !== undefined ? { code: normalizedCode } : {}),
      ...(updates.displayName !== undefined ? { displayName: sanitizeDisplayName(updates.displayName) } : {}),
      ...(updates.avatarColor !== undefined
        ? { avatarColor: normalizeAvatarColorClass(updates.avatarColor, oldUser.avatarColor) }
        : {}),
      ...(updates.avatarUrl !== undefined
        ? { avatarUrl: isCdnHttpsUrl(updates.avatarUrl) ? updates.avatarUrl.trim() : '' }
        : {}),
      ...(updates.avatarR2Key !== undefined
        ? { avatarR2Key: String(updates.avatarR2Key || '').trim() }
        : {}),
    };
    delete finalUpdates.businessId;
    if ('assignedLocationId' in updates) {
      finalUpdates.assignedLocationId =
        typeof updates.assignedLocationId === 'string' ? updates.assignedLocationId.trim() : '';
    }
    if (oldUser.id.startsWith('user-owner-') && updates.role && updates.role !== 'business_owner') {
      finalUpdates.role = 'business_owner';
    }

    const effectiveRole = finalUpdates.role || oldUser.role;

    const hasNewPin = Boolean(updates.pin && updates.pin.trim() && updates.pin !== PROTECTED_PIN_MASK);
    let hashedPin: string | undefined;
    if (hasNewPin && updates.pin) {
      hashedPin = isBcryptHash(updates.pin) ? updates.pin : await hashPinOnServer(updates.pin);
      finalUpdates.pin = PROTECTED_PIN_MASK;
    }

    // Keep server-only vault in sync for staff PIN roles (business_owner & super_admin authenticate via Firebase Auth)
    if (
      effectiveRole !== 'business_owner' &&
      effectiveRole !== 'super_admin' &&
      (hasNewPin ||
        normalizedUsername !== undefined ||
        normalizedCode !== undefined ||
        updates.role !== undefined ||
        updates.name !== undefined)
    ) {
      const credRes = await saveStaffCredentialOnServer({
        cashierId: id,
        businessId: targetBusinessId,
        ...(hashedPin ? { hash: hashedPin } : {}),
        role: effectiveRole,
        name: updates.name || oldUser.name,
        code: normalizedCode ?? oldUser.code,
        username: normalizedUsername ?? oldUser.username,
      });

      if (!credRes.success && credRes.status === 409) {
        showToast(credRes.error || 'Staff ID or Username is already in use in SokoPoS.', 'error');
        return false;
      }
      if (!credRes.success && credRes.status && credRes.status >= 400 && credRes.status < 500) {
        showToast(credRes.error || 'Could not update staff credentials on server.', 'error');
        return false;
      }
    }

    const updatedUser: Cashier = {
      ...oldUser,
      ...finalUpdates,
      businessId: targetBusinessId,
      isPendingCloudSync: true,
    };

    const nextUsersSnapshot = allSystemUsersRef.current.map((u) => (u.id === id ? updatedUser : u));
    allSystemUsersRef.current = nextUsersSnapshot;
    setAllSystemUsers(nextUsersSnapshot);

    await queueMutationToOutbox({
      businessId: targetBusinessId,
      collectionName: 'cashiers',
      docId: id,
      operation: 'upsert',
      payload: updatedUser,
      label: `Staff ${updatedUser.name}`,
    });

    if (isSuperAdmin) {
      logSuperAdminAction(
        targetBusinessId,
        'user',
        id,
        'update',
        `Updated system user ${oldUser.name}`,
        oldUser,
        updatedUser
      );
    }

    // Edge Case 5: Classified as administrative activity, attributed to performing admin
    logAdminActivity({
      category: 'staff',
      action: 'update_staff',
      description: `Updated staff account for ${oldUser.name} (${Object.keys(updates).join(', ')})`,
      recordType: 'user',
      recordId: id,
      beforeValue: oldUser,
      afterValue: updatedUser,
    });

    showToast(`User ${updatedUser.name} updated`, 'success');
    if (isOnline && !isDemoBusinessId(targetBusinessId)) {
      const nextStaff = allSystemUsersRef.current.filter((u) => u.businessId === targetBusinessId);
      void flushR2MirrorSyncRef.current?.(targetBusinessId, {
        products: [],
        cashiers: nextStaff,
        bumpStamp: true,
        source: 'catalog_mutation',
      });
    }
    return true;
  };

  const deleteSystemUser = (id: string) => {
    const targetUser = allSystemUsersRef.current.find((u) => u.id === id);
    if (!targetUser) return;

    requestDestructiveAction({
      title: `Delete System User: ${targetUser.name}`,
      description: `This will permanently remove ${targetUser.name} (${targetUser.role}) from ${currentBusiness.name}. They will immediately lose access to all terminals.`,
      warningNote: 'This action is irreversible.',
      recordType: 'user',
      recordId: id,
      businessId: targetUser.businessId,
      onConfirm: () => {
        const targetBiz = targetUser.businessId || activeBusinessId;
        const nextUsersSnapshot = allSystemUsersRef.current.filter((u) => u.id !== id);
        allSystemUsersRef.current = nextUsersSnapshot;
        setAllSystemUsers(nextUsersSnapshot);

        void queueMutationToOutbox({
          businessId: targetBiz,
          collectionName: 'cashiers',
          docId: id,
          operation: 'delete',
          payload: { id, businessId: targetBiz },
          label: `Delete staff ${targetUser.name}`,
        });
        if (targetUser.avatarR2Key && !isDemoBusinessId(targetBiz)) {
          void deleteR2Object({
            scope: 'avatar',
            businessId: targetBiz,
            subjectId: targetUser.id,
            objectKey: targetUser.avatarR2Key,
          });
        }
        if (!isDemoBusinessId(targetBiz)) {
          void deleteStaffCredentialOnServer({
            cashierId: id,
            businessId: targetBiz,
          });
        }
        if (isSuperAdmin) {
          logSuperAdminAction(
            targetUser.businessId,
            'user',
            id,
            'delete',
            `Deleted system user ${targetUser.name}`,
            targetUser,
            null
          );
        }
        logAdminActivity({
          category: 'staff',
          action: 'delete_staff',
          description: `Deleted operator account for ${targetUser.name} (${targetUser.role})`,
          recordType: 'user',
          recordId: id,
          beforeValue: targetUser,
          afterValue: null,
        });
        showToast(`User ${targetUser.name} deleted`, 'info');
        if (isOnline && !isDemoBusinessId(targetBiz)) {
          const nextStaff = allSystemUsersRef.current.filter(
            (u) => u.businessId === targetBiz && u.id !== id
          );
          void flushR2MirrorSyncRef.current?.(targetBiz, {
            products: [],
            cashiers: nextStaff,
            bumpStamp: true,
            source: 'catalog_mutation',
          });
        }
      },
    });
  };

  const updateOwnProfile = async (profile: {
    displayName: string;
    avatarColor: string;
    avatarUrl: string;
    avatarR2Key: string;
  }): Promise<boolean> => {
    const activeUser = currentUserRef.current;
    if (!activeUser) return false;

    const targetBizId = activeUser.businessId || activeBusinessId;
    const isDemo = Boolean(activeUser.isDemoSession) || isDemoBusinessId(targetBizId);
    const cleanDisplay = sanitizeDisplayName(profile.displayName);
    const cleanColor = normalizeAvatarColorClass(
      profile.avatarColor,
      activeUser.role === 'super_admin' && !isDemo ? 'bg-slate-800' : DEFAULT_AVATAR_COLOR
    );
    const cleanCustomUrl =
      profile.avatarUrl && isCdnHttpsUrl(profile.avatarUrl) ? profile.avatarUrl.trim() : '';
    const cleanCustomKey =
      cleanCustomUrl && profile.avatarR2Key ? profile.avatarR2Key.trim() : '';
    const googleFallbackUrl =
      auth.currentUser?.photoURL && auth.currentUser.photoURL.startsWith('https://')
        ? auth.currentUser.photoURL
        : undefined;
    const effectiveUserAvatarUrl = cleanCustomUrl || googleFallbackUrl || undefined;
    const nextInitials = deriveInitials(cleanDisplay || activeUser.name, activeUser.initials);

    setCurrentUser((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        displayName: cleanDisplay || undefined,
        avatarColor: cleanColor,
        avatarUrl: effectiveUserAvatarUrl,
        avatarR2Key: cleanCustomKey || undefined,
        initials: nextInitials,
      };
    });

    // Update matching Cashier record in tenant roster (preserves official name for receipts/logs)
    const matchedCashier =
      activeUser.role === 'super_admin'
        ? undefined
        : activeUser.authProvider === 'credentials'
        ? allSystemUsersRef.current.find(
            (u) =>
              u.businessId === targetBizId &&
              (u.id === activeUser.id ||
                (activeUser.username && u.username?.toLowerCase() === activeUser.username.toLowerCase()))
          )
        : allSystemUsersRef.current.find(
            (u) => u.businessId === targetBizId && u.id === `user-owner-${targetBizId}`
          ) ||
          allSystemUsersRef.current.find(
            (u) => u.businessId === targetBizId && u.role === 'business_owner'
          );

    let updatedCashierRecord: Cashier | null = null;
    if (matchedCashier) {
      updatedCashierRecord = {
        ...matchedCashier,
        displayName: cleanDisplay,
        avatarColor: cleanColor,
        avatarUrl: cleanCustomUrl,
        avatarR2Key: cleanCustomKey,
        isPendingCloudSync: !isDemo,
      };
      const nextUsersSnapshot = allSystemUsersRef.current.map((u) =>
        u.id === matchedCashier.id ? updatedCashierRecord! : u
      );
      allSystemUsersRef.current = nextUsersSnapshot;
      setAllSystemUsers(nextUsersSnapshot);

      if (currentCashier.id === matchedCashier.id) {
        setCurrentCashierState(updatedCashierRecord);
      }
    } else if (activeUser.role === 'super_admin' && currentCashier.id.startsWith('super-admin-')) {
      setCurrentCashierState((prev) => ({
        ...prev,
        displayName: cleanDisplay || undefined,
        avatarColor: cleanColor,
        avatarUrl: effectiveUserAvatarUrl,
        avatarR2Key: cleanCustomKey || undefined,
      }));
    }

    if (!isDemo && targetBizId && isOnlineRef.current) {
      if (
        activeUser.firebaseUid &&
        auth.currentUser &&
        !auth.currentUser.uid.startsWith('staff:')
      ) {
        await saveUserProfileToFirestore({
          uid: activeUser.firebaseUid,
          email: activeUser.email,
          role: activeUser.role,
          businessId: targetBizId,
          displayName: cleanDisplay,
          avatarColor: cleanColor,
          avatarUrl: cleanCustomUrl,
          avatarR2Key: cleanCustomKey,
          isExplicitProfileUpdate: true,
        });
        if (updatedCashierRecord && activeUser.role !== 'super_admin') {
          await queueMutationToOutbox({
            businessId: targetBizId,
            collectionName: 'cashiers',
            docId: updatedCashierRecord.id,
            operation: 'upsert',
            payload: updatedCashierRecord,
            label: `Profile ${updatedCashierRecord.name}`,
          });
          const nextStaff = allSystemUsersRef.current.filter((u) => u.businessId === targetBizId);
          void flushR2MirrorSyncRef.current?.(targetBizId, {
            products: [],
            cashiers: nextStaff,
            bumpStamp: true,
            source: 'catalog_mutation',
          });
        }
      } else if (activeUser.authProvider === 'credentials') {
        const res = await updateStaffSelfProfileViaServer({
          businessId: targetBizId,
          cashierId: matchedCashier?.id || activeUser.id,
          displayName: cleanDisplay,
          avatarColor: cleanColor,
          avatarUrl: cleanCustomUrl,
          avatarR2Key: cleanCustomKey,
        });
        if (!res.success && updatedCashierRecord) {
          console.warn('Self-profile server sync note:', res.error);
        }
      }
    }

    showToast('Profile updated', 'success');
    return true;
  };

  // Active Cashier / Operator for the current shift & Register actions
  const [currentCashier, setCurrentCashierState] = useState<Cashier>(() => {
    return systemUsers[0] || INITIAL_SYSTEM_USERS[0];
  });

  // Public setter used by explicit shift handovers and staff selection
  const setCurrentCashier = useCallback((cashier: Cashier) => {
    explicitCashierHandoverRef.current = {
      businessId: cashier.businessId,
      cashierId: cashier.id,
      sessionEpoch: sessionEpochRef.current,
    };
    setCurrentCashierState(cashier);
  }, []);

  // Keep currentCashier aligned with authenticated Business Owner / Super Admin or explicit handover
  useEffect(() => {
    const activeUser = currentUser;
    const isDemo = isDemoBusinessId(activeBusinessId);

    // 1. Logged-out or demo mode: keep first owner-prioritized profile in tenant
    if (!activeUser || isDemo) {
      if (systemUsers.length > 0 && !systemUsers.some((u) => u.id === currentCashier.id)) {
        setCurrentCashierState(systemUsers[0]);
      }
      return;
    }

    // 2. Preserve an active explicit shift handover for this tenant & session while staff member still exists
    const handover = explicitCashierHandoverRef.current;
    if (
      handover &&
      handover.businessId === activeBusinessId &&
      handover.sessionEpoch === sessionEpoch
    ) {
      const handedOverCashier = systemUsers.find((u) => u.id === handover.cashierId);
      if (handedOverCashier) {
        if (
          currentCashier.id !== handedOverCashier.id ||
          currentCashier.name !== handedOverCashier.name ||
          currentCashier.displayName !== handedOverCashier.displayName ||
          currentCashier.avatarColor !== handedOverCashier.avatarColor ||
          currentCashier.avatarUrl !== handedOverCashier.avatarUrl ||
          currentCashier.avatarR2Key !== handedOverCashier.avatarR2Key ||
          currentCashier.role !== handedOverCashier.role ||
          currentCashier.businessId !== handedOverCashier.businessId
        ) {
          setCurrentCashierState(handedOverCashier);
        }
        return;
      }
      explicitCashierHandoverRef.current = null;
    }

    // 3. Platform Support / Super Admin always acts as Super Admin operator across all tenants
    if (activeUser.role === 'super_admin') {
      const saOperator = buildSuperAdminOperatorCashier(
        activeUser,
        activeBusinessId,
        currentCashier.businessId === activeBusinessId ? currentCashier.assignedLocationId : undefined
      );
      if (
        currentCashier.id !== saOperator.id ||
        currentCashier.businessId !== saOperator.businessId ||
        currentCashier.name !== saOperator.name ||
        currentCashier.displayName !== saOperator.displayName ||
        currentCashier.avatarColor !== saOperator.avatarColor ||
        currentCashier.avatarUrl !== saOperator.avatarUrl ||
        currentCashier.role !== 'super_admin'
      ) {
        setCurrentCashierState(saOperator);
      }
      return;
    }

    // 4. Staff PIN / credentials login stays bound to that staff member
    if (activeUser.authProvider === 'credentials') {
      const matchedStaff = systemUsers.find(
        (u) =>
          u.id === activeUser.id ||
          (activeUser.username && u.username?.toLowerCase() === activeUser.username.toLowerCase())
      );
      if (
        matchedStaff &&
        (currentCashier.id !== matchedStaff.id ||
          currentCashier.name !== matchedStaff.name ||
          currentCashier.displayName !== matchedStaff.displayName ||
          currentCashier.avatarColor !== matchedStaff.avatarColor ||
          currentCashier.avatarUrl !== matchedStaff.avatarUrl ||
          currentCashier.avatarR2Key !== matchedStaff.avatarR2Key ||
          currentCashier.businessId !== matchedStaff.businessId)
      ) {
        setCurrentCashierState(matchedStaff);
      }
      return;
    }

    // 5. Authenticated Business Owner / Partner / Firebase user: bind to user-owner-* (never arbitrary cashier)
    const ownerRecordId = `user-owner-${activeBusinessId}`;
    const ownerEmailUsername = (activeUser.email || '')
      .split('@')[0]
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '.');
    const matchedOwner =
      systemUsers.find((u) => u.id === ownerRecordId) ||
      systemUsers.find((u) => u.role === 'business_owner') ||
      (ownerEmailUsername
        ? systemUsers.find((u) => u.username?.toLowerCase() === ownerEmailUsername)
        : undefined);

    const fallbackBiz: Business =
      currentBusiness && currentBusiness.id === activeBusinessId
        ? currentBusiness
        : ({
            id: activeBusinessId,
            name: activeUser.businessName || 'Business Account',
            code: 'POS',
            ownerEmail: activeUser.email || '',
            ownerName: activeUser.name || 'Business Owner',
            createdAt: activeUser.createdAt || new Date().toISOString(),
            plan: 'free',
            status: 'active',
            currency: 'KES',
          } as Business);

    const baseOwnerOperator = matchedOwner || buildOwnerCashierRecord(fallbackBiz, activeUser);
    const resolvedOwnerName =
      baseOwnerOperator.name &&
      baseOwnerOperator.name !== 'Business Owner' &&
      baseOwnerOperator.name !== 'New Business'
        ? baseOwnerOperator.name
        : activeUser.name || baseOwnerOperator.name;

    const targetOwnerOperator: Cashier = {
      ...baseOwnerOperator,
      name: resolvedOwnerName,
      ...(baseOwnerOperator.displayName !== undefined
        ? { displayName: baseOwnerOperator.displayName }
        : activeUser.displayName
        ? { displayName: activeUser.displayName }
        : {}),
      avatarColor: baseOwnerOperator.avatarColor || activeUser.avatarColor || 'bg-indigo-600',
      ...(baseOwnerOperator.avatarUrl
        ? { avatarUrl: baseOwnerOperator.avatarUrl }
        : activeUser.avatarUrl && activeUser.avatarR2Key
        ? { avatarUrl: activeUser.avatarUrl, avatarR2Key: activeUser.avatarR2Key }
        : {}),
    };

    if (
      currentCashier.id !== targetOwnerOperator.id ||
      currentCashier.businessId !== targetOwnerOperator.businessId ||
      currentCashier.name !== targetOwnerOperator.name ||
      currentCashier.displayName !== targetOwnerOperator.displayName ||
      currentCashier.avatarColor !== targetOwnerOperator.avatarColor ||
      currentCashier.avatarUrl !== targetOwnerOperator.avatarUrl ||
      currentCashier.avatarR2Key !== targetOwnerOperator.avatarR2Key ||
      currentCashier.role !== targetOwnerOperator.role
    ) {
      setCurrentCashierState(targetOwnerOperator);
    }
  }, [
    currentUser,
    activeBusinessId,
    currentBusiness,
    systemUsers,
    sessionEpoch,
    currentCashier.id,
    currentCashier.businessId,
    currentCashier.name,
    currentCashier.displayName,
    currentCashier.avatarColor,
    currentCashier.avatarUrl,
    currentCashier.avatarR2Key,
    currentCashier.role,
    currentCashier.assignedLocationId,
    buildOwnerCashierRecord,
    buildSuperAdminOperatorCashier,
  ]);

  // Keep currentUser personalization aligned with synced Cashier doc (for Staff PIN & Owner updates across terminals)
  useEffect(() => {
    const activeUser = currentUser;
    if (!activeUser || activeUser.role === 'super_admin' || isDemoBusinessId(activeBusinessId)) {
      return;
    }
    const matchedRecord =
      activeUser.authProvider === 'credentials'
        ? systemUsers.find(
            (u) =>
              u.id === activeUser.id ||
              (activeUser.username && u.username?.toLowerCase() === activeUser.username.toLowerCase())
          )
        : activeUser.role === 'business_owner'
        ? systemUsers.find((u) => u.id === `user-owner-${activeBusinessId}`) ||
          systemUsers.find((u) => u.role === 'business_owner')
        : undefined;
    if (!matchedRecord) return;

    const nextDisplayName = matchedRecord.displayName
      ? sanitizeDisplayName(matchedRecord.displayName)
      : activeUser.displayName;
    const nextColor = matchedRecord.avatarColor
      ? normalizeAvatarColorClass(matchedRecord.avatarColor)
      : activeUser.avatarColor;
    const recordCustomUrl =
      matchedRecord.avatarUrl && isCdnHttpsUrl(matchedRecord.avatarUrl)
        ? matchedRecord.avatarUrl
        : '';
    const googleFallbackUrl =
      auth.currentUser?.photoURL && auth.currentUser.photoURL.startsWith('https://')
        ? auth.currentUser.photoURL
        : undefined;
    const nextAvatarUrl =
      recordCustomUrl ||
      (matchedRecord.avatarUrl === '' ? googleFallbackUrl : activeUser.avatarUrl);
    const nextR2Key = recordCustomUrl ? matchedRecord.avatarR2Key : undefined;
    const nextInitials = deriveInitials(nextDisplayName || activeUser.name, activeUser.initials);

    if (
      activeUser.displayName !== nextDisplayName ||
      activeUser.avatarColor !== nextColor ||
      activeUser.avatarUrl !== nextAvatarUrl ||
      activeUser.avatarR2Key !== nextR2Key ||
      activeUser.initials !== nextInitials
    ) {
      setCurrentUser((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          displayName: nextDisplayName,
          avatarColor: nextColor,
          avatarUrl: nextAvatarUrl,
          avatarR2Key: nextR2Key,
          initials: nextInitials,
        };
      });
    }
  }, [currentUser, systemUsers, activeBusinessId]);

  const [isPinLocked, setIsPinLockedState] = useState<boolean>(false);
  const [pinLockReason, setPinLockReason] = useState<'manual' | 'inactivity'>('manual');
  const [hasOwnerPin, setHasOwnerPin] = useState<boolean | null>(null);
  const [ownerPinUpdatedAt, setOwnerPinUpdatedAt] = useState<string | null>(null);
  const [ownerPinHasPasskey, setOwnerPinHasPasskey] = useState<boolean>(false);
  const [isOwnerPinLoading, setIsOwnerPinLoading] = useState<boolean>(false);

  const isOwnerPinEligible = Boolean(
    !isDemoSession &&
      firebaseUser &&
      currentUser &&
      currentUser.authProvider !== 'credentials' &&
      (currentUser.role === 'business_owner' || currentUser.role === 'super_admin')
  );

  const refreshOwnerPinStatus = useCallback(async () => {
    if (!isOwnerPinEligible) {
      setHasOwnerPin(null);
      setOwnerPinUpdatedAt(null);
      setOwnerPinHasPasskey(false);
      setIsOwnerPinLoading(false);
      return;
    }
    setIsOwnerPinLoading(true);
    try {
      const status = await fetchOwnerPinStatus(activeBusinessId);
      if (status) {
        setHasOwnerPin(status.configured);
        setOwnerPinUpdatedAt(status.updatedAt || null);
        setOwnerPinHasPasskey(status.hasPasskey);
      }
    } finally {
      setIsOwnerPinLoading(false);
    }
  }, [isOwnerPinEligible, activeBusinessId]);

  const markOwnerPinConfigured = useCallback((updatedAt?: string) => {
    setHasOwnerPin(true);
    setOwnerPinUpdatedAt(updatedAt || new Date().toISOString());
    setIsOwnerPinLoading(false);
  }, []);

  useEffect(() => {
    if (!isOwnerPinEligible) {
      setHasOwnerPin(null);
      setOwnerPinUpdatedAt(null);
      setOwnerPinHasPasskey(false);
      setIsOwnerPinLoading(false);
      return;
    }
    void refreshOwnerPinStatus();
  }, [isOwnerPinEligible, firebaseUser?.uid, currentUser?.role, refreshOwnerPinStatus]);

  const setIsPinLocked = useCallback((locked: boolean, reason: 'manual' | 'inactivity' = 'manual') => {
    setIsPinLockedState(locked);
    setPinLockReason(locked ? reason : 'manual');
  }, []);

  const isCurrentCashierOwnerOrAdminAccount =
    !isDemoSession &&
    Boolean(firebaseUser) &&
    currentUser?.authProvider !== 'credentials' &&
    (currentCashier.id.startsWith('user-owner-') ||
      currentCashier.id.startsWith('super-admin-') ||
      currentCashier.role === 'business_owner' ||
      currentCashier.role === 'super_admin');

  const verifyPin = async (pin: string): Promise<boolean> => {
    try {
      if (isCurrentCashierOwnerOrAdminAccount) {
        const ownerRes = await verifyOwnerPinViaServer(pin, currentCashier.businessId);
        if (ownerRes.valid) {
          setIsPinLocked(false);
          soundFx.playSuccess();
          showToast(`Welcome, ${currentCashier.name}`, 'success');
          return true;
        }
        soundFx.playError();
        if (ownerRes.code === 'PIN_NOT_CONFIGURED') {
          setHasOwnerPin(false);
          showToast('Set your personal 4-digit PIN using "Forgot PIN?" below.', 'error');
        } else if (ownerRes.error) {
          showToast(ownerRes.error, 'error');
        }
        return false;
      }

      const effectiveFallbackHash =
        currentCashier.pin && !isProtectedPin(currentCashier.pin)
          ? currentCashier.pin
          : currentCashier.businessId === 'biz-demo' &&
              (currentCashier.id.startsWith('user-owner-') ||
                currentCashier.id.startsWith('super-admin-') ||
                currentCashier.role === 'super_admin')
            ? DEFAULT_DEMO_OWNER_PIN_HASH
            : currentCashier.pin;

      const result = await verifyStaffPinViaServer({
        pin,
        cashierId: currentCashier.id,
        businessId: currentCashier.businessId,
        fallbackHash: effectiveFallbackHash,
      });

      if (result.isValid) {
        setIsPinLocked(false);
        soundFx.playSuccess();
        showToast(`Welcome, ${currentCashier.name}`, 'success');
        return true;
      }
      soundFx.playError();
      if (result.error) {
        showToast(result.error, 'error');
      }
      return false;
    } catch (err: any) {
      soundFx.playError();
      const msg = err?.message || 'Verification error. Please retry.';
      showToast(msg, 'error');
      throw err;
    }
  };

  const verifyOperatorPin = async (
    pin: string
  ): Promise<{ success: boolean; error?: string }> => {
    const trimmed = pin.trim();
    if (!trimmed) {
      return { success: false, error: 'Operator login PIN is required.' };
    }

    if (currentCashier.businessId === 'biz-demo' && trimmed === '1234') {
      return { success: true };
    }

    if (isCurrentCashierOwnerOrAdminAccount) {
      try {
        const ownerRes = await verifyOwnerPinViaServer(trimmed, currentCashier.businessId);
        if (ownerRes.valid) {
          return { success: true };
        }
        if (ownerRes.code === 'PIN_NOT_CONFIGURED') {
          setHasOwnerPin(false);
        }
        soundFx.playError();
        return {
          success: false,
          error: ownerRes.error || 'Incorrect personal PIN. Please try again.',
        };
      } catch (err: any) {
        soundFx.playError();
        return {
          success: false,
          error: err?.message || 'Verification error. Please retry.',
        };
      }
    }

    const effectiveFallbackHash =
      currentCashier.pin && !isProtectedPin(currentCashier.pin)
        ? currentCashier.pin
        : currentCashier.businessId === 'biz-demo' &&
            (currentCashier.id.startsWith('user-owner-') ||
              currentCashier.id.startsWith('super-admin-') ||
              currentCashier.role === 'super_admin')
          ? DEFAULT_DEMO_OWNER_PIN_HASH
          : undefined;

    try {
      const result = await verifyStaffPinViaServer({
        pin: trimmed,
        cashierId: currentCashier.id,
        businessId: currentCashier.businessId,
        usernameOrCode: currentCashier.username || currentCashier.code,
        fallbackHash: effectiveFallbackHash,
      });

      if (result.isValid) {
        return { success: true };
      }

      soundFx.playError();
      return {
        success: false,
        error: result.error || 'Incorrect login PIN. Please try again.',
      };
    } catch (err: any) {
      soundFx.playError();
      return {
        success: false,
        error: err?.message || 'Verification error. Please retry.',
      };
    }
  };

  // Terminal-device Selling Mode (persisted locally across refreshes; applies across all roles)
  const [isSellingMode, setIsSellingMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.SELLING_MODE) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SELLING_MODE, String(isSellingMode));
    } catch {}
  }, [isSellingMode]);

  const enterSellingMode = useCallback(() => {
    setIsSellingMode(true);
    soundFx.playSuccess();
    showToast('Selling Mode ON — navigation tabs hidden. Enter PIN to exit.', 'info');
  }, [showToast]);

  // 9. Multi-Tenant Products & Categories Stores (persisted in IndexedDB)
  const [allProducts, setAllProducts] = useState<Product[]>(() => {
    const seenIds = new Set<string>();
    return INITIAL_PRODUCTS.filter((p) => {
      if (seenIds.has(p.id)) return false;
      seenIds.add(p.id);
      return true;
    });
  });
  const allProductsRef = useRef<Product[]>(allProducts);
  allProductsRef.current = allProducts;

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    syncNormalizedStoreRecords('products', allProducts).catch((err) =>
      console.warn('IndexedDB products persist notice:', err)
    );
  }, [allProducts]);

  // Strict Data-Access Layer Scoping:
  // Products returned are ONLY those belonging to the active business tenant.
  // Where product category is lacking, assign category to "All".
  const products = useMemo(() => {
    const seen = new Set<string>();
    return allProducts
      .filter((p) => p.businessId === activeBusinessId)
      .filter((p) => {
        if (!p || !p.id) return false;
        if (seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
      })
      .map((p) => ({
        ...p,
        category: !p.category || !p.category.trim() ? 'All' : p.category.trim(),
      }));
  }, [allProducts, activeBusinessId]);

  // Multi-Tenant Categories Store (Scoped & Unique to Each Shop, persisted in IndexedDB)
  const [allCategories, setAllCategories] = useState<Category[]>(INITIAL_CATEGORIES);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    syncNormalizedStoreRecords('categories', allCategories).catch((err) =>
      console.warn('IndexedDB categories persist notice:', err)
    );
  }, [allCategories]);

  // Scoped Categories for Active Tenant with Guaranteed "All" Default
  const categoryList = useMemo(() => {
    const list = allCategories.filter((c) => c.businessId === activeBusinessId);
    const hasAll = list.some((c) => c.name.toLowerCase() === 'all');
    if (!hasAll) {
      const defaultAllCat: Category = {
        id: `cat-${activeBusinessId}-all`,
        businessId: activeBusinessId,
        name: 'All',
        description: 'All items and uncategorized products',
        color: '#3b82f6',
        createdAt: new Date().toISOString(),
      };
      return [defaultAllCat, ...list];
    }
    return list;
  }, [allCategories, activeBusinessId]);

  // Distinct category names for UI filters & dropdowns (unique to shop, no placeholder categories)
  const categories = useMemo(() => {
    const names = new Set<string>();
    names.add('All');
    categoryList.forEach((c) => {
      if (c.name && c.name.toLowerCase() !== 'all items' && c.name.toLowerCase() !== 'all') {
        names.add(c.name);
      }
    });
    // Include any existing product category for this shop
    products.forEach((p) => {
      const cat = p.category ? p.category.trim() : 'All';
      if (cat && cat.toLowerCase() !== 'all items') {
        names.add(cat);
      }
    });
    return Array.from(names);
  }, [categoryList, products]);

  const addCategory = async (categoryData: Omit<Category, 'id' | 'businessId' | 'createdAt'>): Promise<Category> => {
    const trimmedName = categoryData.name.trim();
    if (!trimmedName) {
      throw new Error('Category name cannot be empty');
    }
    const existing = categoryList.find(
      (c) => c.name.toLowerCase() === trimmedName.toLowerCase()
    );
    if (existing) {
      throw new Error(`A category named "${trimmedName}" already exists in this shop.`);
    }

    const newCat: Category = {
      ...categoryData,
      name: trimmedName,
      id: `cat-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      businessId: activeBusinessId,
      createdAt: new Date().toISOString(),
      isPendingCloudSync: !isOnline,
    };

    setAllCategories((prev) => [newCat, ...prev]);
    void queueMutationToOutbox({
      businessId: activeBusinessId,
      collectionName: 'categories',
      docId: newCat.id,
      operation: 'upsert',
      payload: newCat,
      label: `Category ${newCat.name}`,
    });

    logAdminActivity({
      category: 'catalog',
      action: 'create_category',
      description: `Created product category "${newCat.name}"`,
      recordType: 'category',
      recordId: newCat.id,
      beforeValue: null,
      afterValue: newCat,
    });

    showToast(`Category "${newCat.name}" created`, 'success');
    if (isOnline && !isDemoBusinessId(activeBusinessId)) {
      const nextCats = [
        newCat,
        ...allCategories.filter((c) => c.businessId === activeBusinessId && c.id !== newCat.id),
      ];
      void flushR2MirrorSyncRef.current?.(activeBusinessId, {
        products: [],
        categories: nextCats,
        bumpStamp: true,
        source: 'catalog_mutation',
      });
    }
    return newCat;
  };

  const updateCategory = async (id: string, updates: Partial<Category>) => {
    const oldCat = allCategories.find((c) => c.id === id);
    if (!oldCat) return;

    const trimmedName = updates.name ? updates.name.trim() : oldCat.name;
    const updated: Category = {
      ...oldCat,
      ...updates,
      name: trimmedName,
      isPendingCloudSync: !isOnline,
    };

    setAllCategories((prev) => prev.map((c) => (c.id === id ? updated : c)));

    // If category name was renamed, update all products in this business that had the old category
    if (oldCat.name !== trimmedName) {
      const affectedProducts = allProducts
        .filter((p) => p.businessId === activeBusinessId && p.category === oldCat.name)
        .map((p) => ({ ...p, category: trimmedName, isPendingCloudSync: !isOnline }));

      setAllProducts((prev) =>
        prev.map((p) =>
          p.businessId === activeBusinessId && p.category === oldCat.name
            ? { ...p, category: trimmedName, isPendingCloudSync: !isOnline }
            : p
        )
      );

      affectedProducts.forEach((updatedProd) => {
        void queueMutationToOutbox({
          businessId: activeBusinessId,
          collectionName: 'products',
          docId: updatedProd.id,
          operation: 'upsert',
          payload: updatedProd,
          label: `Recategorize ${updatedProd.name}`,
        });
      });
    }

    void queueMutationToOutbox({
      businessId: oldCat.businessId || activeBusinessId,
      collectionName: 'categories',
      docId: id,
      operation: 'upsert',
      payload: updated,
      label: `Category ${updated.name}`,
    });

    logAdminActivity({
      category: 'catalog',
      action: 'update_category',
      description: `Updated product category "${oldCat.name}" -> "${trimmedName}"`,
      recordType: 'category',
      recordId: id,
      beforeValue: oldCat,
      afterValue: updated,
    });

    showToast(`Category "${trimmedName}" updated`, 'success');
    if (isOnline && !isDemoBusinessId(oldCat.businessId || activeBusinessId)) {
      const targetBiz = oldCat.businessId || activeBusinessId;
      const nextCats = allCategories
        .filter((c) => c.businessId === targetBiz)
        .map((c) => (c.id === id ? updated : c));
      const renamedProds =
        oldCat.name !== trimmedName
          ? allProducts
              .filter((p) => p.businessId === targetBiz && p.category === oldCat.name)
              .map((p) => ({ ...p, category: trimmedName }))
          : [];
      void flushR2MirrorSyncRef.current?.(targetBiz, {
        products: renamedProds,
        categories: nextCats,
        bumpStamp: true,
        source: 'catalog_mutation',
      });
    }
  };

  const deleteCategory = async (id: string): Promise<boolean> => {
    const target = allCategories.find((c) => c.id === id);
    if (!target) return false;
    if (target.name.toLowerCase() === 'all') {
      showToast('The "All" category is a default system category and cannot be deleted.', 'warning');
      return false;
    }

    setAllCategories((prev) => prev.filter((c) => c.id !== id));

    // "Where product category is lacking, assign category to 'All'."
    const affectedProducts = allProducts
      .filter((p) => p.businessId === activeBusinessId && p.category === target.name)
      .map((p) => ({ ...p, category: 'All', isPendingCloudSync: !isOnline }));

    setAllProducts((prev) =>
      prev.map((p) =>
        p.businessId === activeBusinessId && p.category === target.name
          ? { ...p, category: 'All', isPendingCloudSync: !isOnline }
          : p
      )
    );

    affectedProducts.forEach((updatedProd) => {
      void queueMutationToOutbox({
        businessId: activeBusinessId,
        collectionName: 'products',
        docId: updatedProd.id,
        operation: 'upsert',
        payload: updatedProd,
        label: `Assign ${updatedProd.name} to All`,
      });
    });

    void queueMutationToOutbox({
      businessId: target.businessId || activeBusinessId,
      collectionName: 'categories',
      docId: id,
      operation: 'delete',
      payload: { id, businessId: target.businessId || activeBusinessId },
      label: `Delete category ${target.name}`,
    });

    logAdminActivity({
      category: 'catalog',
      action: 'delete_category',
      description: `Deleted product category "${target.name}"`,
      recordType: 'category',
      recordId: id,
      beforeValue: target,
      afterValue: null,
    });

    showToast(`Category "${target.name}" removed. Assigned affected products to "All".`, 'info');
    if (isOnline && !isDemoBusinessId(target.businessId || activeBusinessId)) {
      const targetBiz = target.businessId || activeBusinessId;
      const nextCats = allCategories.filter((c) => c.businessId === targetBiz && c.id !== id);
      void flushR2MirrorSyncRef.current?.(targetBiz, {
        products: affectedProducts,
        categories: nextCats,
        bumpStamp: true,
        source: 'catalog_mutation',
      });
    }
    return true;
  };

  // Direct Firestore Server Inventory & Cursor Pagination States + R2 Mirror Fallback State
  const PRODUCT_PAGE_SIZE = 25;
  const [isInventoryLoading, setIsInventoryLoading] = useState<boolean>(false);
  const [inventoryLastFetchedAt, setInventoryLastFetchedAt] = useState<string | null>(null);
  const [inventorySource, setInventorySource] = useState<'firestore' | 'r2_mirror' | 'local_cache'>('firestore');
  const [r2MirrorLastSyncedAt, setR2MirrorLastSyncedAt] = useState<string | null>(null);
  const [firestoreQuotaCooldownUntilMs, setFirestoreQuotaCooldownUntilMs] = useState<number>(() =>
    getFirestoreQuotaCooldownUntilMs()
  );
  const [hasMoreCloudProductsByBiz, setHasMoreCloudProductsByBiz] = useState<Record<string, boolean>>({});
  const [isLoadingMoreProducts, setIsLoadingMoreProducts] = useState<boolean>(false);
  const [isSearchingCloudProducts, setIsSearchingCloudProducts] = useState<boolean>(false);

  useEffect(() => {
    const syncQuotaState = (untilMs: number) => {
      setFirestoreQuotaCooldownUntilMs(untilMs > Date.now() ? untilMs : 0);
    };
    const unsub = subscribeFirestoreQuotaState(syncQuotaState);
    return unsub;
  }, []);

  useEffect(() => {
    if (!firestoreQuotaCooldownUntilMs) return;
    const msLeft = Math.max(0, firestoreQuotaCooldownUntilMs - Date.now());
    const timer = setTimeout(() => {
      setFirestoreQuotaCooldownUntilMs(getFirestoreQuotaCooldownUntilMs());
    }, msLeft + 250);
    return () => clearTimeout(timer);
  }, [firestoreQuotaCooldownUntilMs]);

  const isFirestoreQuotaPaused = firestoreQuotaCooldownUntilMs > Date.now();
  const r2MirrorDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const r2PendingPatchProductsRef = useRef<Map<string, Product>>(new Map());
  const r2PendingDeletedIdsRef = useRef<Set<string>>(new Set());
  const lastR2PeriodicSyncRef = useRef<Record<string, number>>({});

  const productsPageCursorRef = useRef<
    Record<
      string,
      {
        lastDoc: ProductPageResult['lastDoc'];
        hasMore: boolean;
        initialized: boolean;
      }
    >
  >({});
  const serverProductsCursorRef = useRef<
    Record<
      string,
      {
        cursor: string | null;
        hasMore: boolean;
        initialized: boolean;
      }
    >
  >({});
  const searchedCloudTermsRef = useRef<Record<string, number>>({});

  const hasMoreCloudProducts = Boolean(
    activeBusinessId &&
      !isDemoBusinessId(activeBusinessId) &&
      hasMoreCloudProductsByBiz[activeBusinessId]
  );

  const mergeCloudProductsIntoTenantCache = useCallback(
    (targetBizId: string, incoming: Product[]) => {
      if (!targetBizId || incoming.length === 0) return;
      setAllProducts((prev) => {
        const currentTenant = prev.filter((p) => p.businessId === targetBizId);
        const otherTenants = prev.filter((p) => p.businessId !== targetBizId);
        const map = new Map<string, Product>();
        currentTenant.forEach((p) => map.set(p.id, p));
        incoming.forEach((p) => {
          const existing = map.get(p.id);
          if (existing?.isPendingCloudSync) {
            return;
          }
          map.set(p.id, { ...p, isPendingCloudSync: false });
        });
        return [...Array.from(map.values()), ...otherTenants];
      });
    },
    []
  );

  const flushR2MirrorSync = useCallback(
    async (
      targetBizId: string,
      options: {
        products?: Product[];
        deletedIds?: string[];
        categories?: Category[];
        locations?: Location[];
        cashiers?: Cashier[];
        replaceCatalog?: boolean;
        bumpStamp?: boolean;
        source?: 'catalog_mutation' | 'csv_import' | 'periodic_sync';
      } = {}
    ): Promise<boolean> => {
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (!targetBizId || isDemoBusinessId(targetBizId) || !hasSession || !isOnlineRef.current) {
        return false;
      }
      const tenantProducts =
        options.products ??
        allProducts.filter((p) => p.businessId === targetBizId && !p.isDeleted);
      const tenantCategories =
        options.categories ?? allCategories.filter((c) => c.businessId === targetBizId);
      const tenantLocations =
        options.locations ?? allLocations.filter((l) => l.businessId === targetBizId);
      const tenantCashiers = (
        options.cashiers ?? allSystemUsers.filter((u) => u.businessId === targetBizId)
      ).map((u) => ({
        ...u,
        pin: PROTECTED_PIN_MASK,
      }));

      const res = await syncR2InventoryMirrorOnServer({
        businessId: targetBizId,
        products: tenantProducts,
        deletedIds: options.deletedIds,
        categories: tenantCategories,
        locations: tenantLocations,
        cashiers: tenantCashiers,
        replaceCatalog: Boolean(options.replaceCatalog),
        bumpStamp: Boolean(options.bumpStamp),
        source: options.source || 'periodic_sync',
      });
      if (res.ok && res.updatedAt) {
        setR2MirrorLastSyncedAt(res.updatedAt);
        lastR2PeriodicSyncRef.current[targetBizId] = Date.now();
        return true;
      }
      return false;
    },
    [allProducts, allCategories, allLocations, allSystemUsers]
  );

  flushR2MirrorSyncRef.current = flushR2MirrorSync;

  const scheduleR2MirrorPatch = useCallback(
    (
      targetBizId: string,
      options: {
        upserts?: Product[];
        deletedIds?: string[];
        source?: 'catalog_mutation' | 'csv_import' | 'periodic_sync';
        immediate?: boolean;
      }
    ) => {
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (!targetBizId || isDemoBusinessId(targetBizId) || !hasSession || !isOnlineRef.current) {
        return;
      }
      options.upserts?.forEach((p) => {
        if (p?.id) {
          r2PendingDeletedIdsRef.current.delete(p.id);
          r2PendingPatchProductsRef.current.set(p.id, p);
        }
      });
      options.deletedIds?.forEach((id) => {
        if (id) {
          r2PendingPatchProductsRef.current.delete(id);
          r2PendingDeletedIdsRef.current.add(id);
        }
      });

      const runFlush = () => {
        const upserts = Array.from(r2PendingPatchProductsRef.current.values()).filter(
          (p) => !p.businessId || p.businessId === targetBizId
        );
        const delIds = Array.from(r2PendingDeletedIdsRef.current.values());
        r2PendingPatchProductsRef.current.clear();
        r2PendingDeletedIdsRef.current.clear();
        if (upserts.length === 0 && delIds.length === 0) return;
        void flushR2MirrorSync(targetBizId, {
          products: upserts,
          deletedIds: delIds,
          source: options.source || 'catalog_mutation',
        });
      };

      if (r2MirrorDebounceRef.current) {
        clearTimeout(r2MirrorDebounceRef.current);
        r2MirrorDebounceRef.current = null;
      }
      if (options.immediate) {
        runFlush();
      } else {
        r2MirrorDebounceRef.current = setTimeout(runFlush, 1400);
      }
    },
    [flushR2MirrorSync]
  );

  const syncR2InventoryMirrorNow = useCallback(
    async (source: 'catalog_mutation' | 'csv_import' | 'periodic_sync' = 'periodic_sync') => {
      return flushR2MirrorSync(activeBusinessId, {
        replaceCatalog: false,
        source,
      });
    },
    [activeBusinessId, flushR2MirrorSync]
  );

  const hydrateFromR2MirrorFallback = useCallback(
    async (targetBizId: string): Promise<Product[]> => {
      const mirror = await fetchR2InventoryMirrorFromServer(targetBizId);
      if (!mirror.ok || !mirror.found) return [];
      if (mirror.updatedAt) setR2MirrorLastSyncedAt(mirror.updatedAt);
      setInventorySource('r2_mirror');
      if (mirror.products.length > 0) {
        mergeCloudProductsIntoTenantCache(targetBizId, mirror.products);
        setInventoryLastFetchedAt(mirror.updatedAt || new Date().toISOString());
      }
      if (mirror.categories && mirror.categories.length > 0) {
        setAllCategories((prev) => {
          const hasTenantCats = prev.some((c) => c.businessId === targetBizId);
          if (hasTenantCats) return prev;
          return [...mirror.categories, ...prev];
        });
      }
      if (mirror.locations && mirror.locations.length > 0) {
        setAllLocations((prev) => {
          const hasTenantLocs = prev.some((l) => l.businessId === targetBizId);
          if (hasTenantLocs) return prev;
          return [...mirror.locations, ...prev];
        });
      }
      if (mirror.cashiers && mirror.cashiers.length > 0) {
        const scopedMirrorCashiers = mirror.cashiers
          .filter((u) => u && u.id && (!u.businessId || u.businessId === targetBizId))
          .map((u) => ({ ...u, businessId: targetBizId, pin: PROTECTED_PIN_MASK }));
        if (scopedMirrorCashiers.length > 0) {
          setAllSystemUsers((prev) => {
            const hasTenantUsers = prev.some((u) => u.businessId === targetBizId);
            if (hasTenantUsers) return prev;
            return [...scopedMirrorCashiers, ...prev];
          });
        }
      }
      return mirror.products;
    },
    [mergeCloudProductsIntoTenantCache]
  );

  const searchCatalogPageOnServer = useCallback(
    async (params: Omit<ServerProductSearchRequest, 'businessId'>): Promise<ServerProductSearchResponse> => {
      const targetBizId = activeBusinessId;
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (!targetBizId || isDemoBusinessId(targetBizId) || !hasSession || !isOnlineRef.current) {
        setInventorySource('local_cache');
        return {
          ok: false,
          products: [],
          nextCursor: null,
          hasMore: false,
          error: 'Offline or sandbox session',
        };
      }

      const isGlobalBrowse = !params.query?.trim() && (!params.category || params.category === 'All Items' || params.category === 'All Categories');
      if (params.query?.trim() || params.codeOnly) {
        setIsSearchingCloudProducts(true);
      }

      try {
        const res = await searchProductsOnServer({
          ...params,
          businessId: targetBizId,
          locationId: params.locationId ?? currentLocation.id,
        });
        if (res.ok) {
          setInventorySource(res.source === 'r2_mirror' || res.mode === 'r2_mirror' ? 'r2_mirror' : 'firestore');
          if (res.mirrorUpdatedAt) setR2MirrorLastSyncedAt(res.mirrorUpdatedAt);
          if (res.products.length > 0) {
            mergeCloudProductsIntoTenantCache(targetBizId, res.products);
          }
        }
        if (res.ok && isGlobalBrowse && !params.inStockOnly) {
          serverProductsCursorRef.current[targetBizId] = {
            cursor: res.nextCursor,
            hasMore: res.hasMore,
            initialized: true,
          };
          setHasMoreCloudProductsByBiz((prev) => ({
            ...prev,
            [targetBizId]: res.hasMore,
          }));
        }
        return res;
      } finally {
        if (params.query?.trim() || params.codeOnly) {
          setIsSearchingCloudProducts(false);
        }
      }
    },
    [activeBusinessId, currentLocation.id, mergeCloudProductsIntoTenantCache]
  );

  const loadNextProductsPage = useCallback(async (): Promise<number> => {
    const targetBizId = activeBusinessId;
    const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
    if (!targetBizId || isDemoBusinessId(targetBizId) || !hasSession || !isOnlineRef.current) {
      return 0;
    }

    const serverMeta = serverProductsCursorRef.current[targetBizId];
    const firestoreMeta = productsPageCursorRef.current[targetBizId];
    if (serverMeta?.initialized && !serverMeta.hasMore) {
      return 0;
    }
    if (!serverMeta?.initialized && firestoreMeta?.initialized && !firestoreMeta.hasMore) {
      return 0;
    }

    setIsLoadingMoreProducts(true);
    try {
      const serverRes = await searchProductsOnServer({
        businessId: targetBizId,
        pageSize: PRODUCT_PAGE_SIZE,
        cursor: serverMeta?.cursor || null,
      });

      if (serverRes.ok) {
        setInventorySource(serverRes.source === 'r2_mirror' || serverRes.mode === 'r2_mirror' ? 'r2_mirror' : 'firestore');
        if (serverRes.mirrorUpdatedAt) setR2MirrorLastSyncedAt(serverRes.mirrorUpdatedAt);
        serverProductsCursorRef.current[targetBizId] = {
          cursor: serverRes.nextCursor,
          hasMore: serverRes.hasMore,
          initialized: true,
        };
        setHasMoreCloudProductsByBiz((prev) => ({
          ...prev,
          [targetBizId]: serverRes.hasMore,
        }));
        if (serverRes.products.length > 0) {
          mergeCloudProductsIntoTenantCache(targetBizId, serverRes.products);
          setInventoryLastFetchedAt(new Date().toISOString());
        }
        return serverRes.products.length;
      }

      if (auth.currentUser && !isFirestoreQuotaCooldownActive()) {
        const pageRes = await getTenantProductsPageFromFirestore(targetBizId, {
          pageSize: PRODUCT_PAGE_SIZE,
          cursorDoc: firestoreMeta?.lastDoc || null,
        });
        productsPageCursorRef.current[targetBizId] = {
          lastDoc: pageRes.lastDoc,
          hasMore: pageRes.hasMore,
          initialized: true,
        };
        setHasMoreCloudProductsByBiz((prev) => ({
          ...prev,
          [targetBizId]: pageRes.hasMore,
        }));
        if (pageRes.products.length > 0) {
          setInventorySource('firestore');
          mergeCloudProductsIntoTenantCache(targetBizId, pageRes.products);
          setInventoryLastFetchedAt(new Date().toISOString());
        }
        return pageRes.products.length;
      }

      const r2Products = await hydrateFromR2MirrorFallback(targetBizId);
      return r2Products.length;
    } catch (err) {
      console.warn('Failed to load next products page from server:', err);
      return 0;
    } finally {
      setIsLoadingMoreProducts(false);
    }
  }, [activeBusinessId, hydrateFromR2MirrorFallback, mergeCloudProductsIntoTenantCache]);

  const searchProductsInCloud = useCallback(
    async (term: string): Promise<Product[]> => {
      const targetBizId = activeBusinessId;
      const normalized = term.trim().toLowerCase();
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (
        !targetBizId ||
        isDemoBusinessId(targetBizId) ||
        !hasSession ||
        !isOnlineRef.current ||
        normalized.length < 2
      ) {
        return [];
      }

      const cacheKey = `${targetBizId}:${normalized}`;
      const lastSearchedAt = searchedCloudTermsRef.current[cacheKey];
      if (lastSearchedAt && Date.now() - lastSearchedAt < 45_000) {
        return [];
      }

      setIsSearchingCloudProducts(true);
      try {
        const serverRes = await searchProductsOnServer({
          businessId: targetBizId,
          query: term,
          locationId: currentLocation.id,
          pageSize: PRODUCT_PAGE_SIZE,
        });

        if (serverRes.ok) {
          setInventorySource(serverRes.source === 'r2_mirror' || serverRes.mode === 'r2_mirror' ? 'r2_mirror' : 'firestore');
          if (serverRes.mirrorUpdatedAt) setR2MirrorLastSyncedAt(serverRes.mirrorUpdatedAt);
          searchedCloudTermsRef.current[cacheKey] = Date.now();
          if (serverRes.products.length > 0) {
            mergeCloudProductsIntoTenantCache(targetBizId, serverRes.products);
          }
          return serverRes.products;
        }

        if (auth.currentUser && !isFirestoreQuotaCooldownActive()) {
          const matches = await searchTenantProductsFromFirestore(
            targetBizId,
            term,
            PRODUCT_PAGE_SIZE
          );
          searchedCloudTermsRef.current[cacheKey] = Date.now();
          if (matches.length > 0) {
            setInventorySource('firestore');
            mergeCloudProductsIntoTenantCache(targetBizId, matches);
          }
          return matches;
        }
        return [];
      } catch (err) {
        console.warn('Cloud product search failed:', err);
        return [];
      } finally {
        setIsSearchingCloudProducts(false);
      }
    },
    [activeBusinessId, currentLocation.id, mergeCloudProductsIntoTenantCache]
  );

  const lookupProductByCodeInCloud = useCallback(
    async (code: string): Promise<Product | null> => {
      const targetBizId = activeBusinessId;
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (
        !targetBizId ||
        isDemoBusinessId(targetBizId) ||
        !hasSession ||
        !isOnlineRef.current ||
        !code.trim()
      ) {
        return null;
      }
      try {
        const serverRes = await searchProductsOnServer({
          businessId: targetBizId,
          query: code,
          codeOnly: true,
          pageSize: 5,
        });
        if (serverRes.ok) {
          setInventorySource(serverRes.source === 'r2_mirror' || serverRes.mode === 'r2_mirror' ? 'r2_mirror' : 'firestore');
          if (serverRes.mirrorUpdatedAt) setR2MirrorLastSyncedAt(serverRes.mirrorUpdatedAt);
        }
        if (serverRes.ok && serverRes.products.length > 0) {
          const found = serverRes.products[0];
          mergeCloudProductsIntoTenantCache(targetBizId, serverRes.products);
          return found;
        }

        if (auth.currentUser && !serverRes.ok && !isFirestoreQuotaCooldownActive()) {
          const found = await lookupTenantProductByCodeFromFirestore(targetBizId, code);
          if (found) {
            setInventorySource('firestore');
            mergeCloudProductsIntoTenantCache(targetBizId, [found]);
          }
          return found;
        }
        return null;
      } catch (err) {
        console.warn('Cloud barcode/SKU lookup failed:', err);
        return null;
      }
    },
    [activeBusinessId, mergeCloudProductsIntoTenantCache]
  );

  /**
   * Fetches the first page (25 items) of the current tenant's inventory directly from the
   * server / Firestore (with automatic Cloudflare R2 mirror fallback), resetting pagination cursors.
   */
  const fetchFreshInventoryFromServer = useCallback(
    async (businessIdOverride?: string, showFeedback = false): Promise<Product[]> => {
      const targetBizId = businessIdOverride || activeBusinessId;
      if (!targetBizId) return [];

      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (!hasSession || isDemoBusinessId(targetBizId) || !isOnlineRef.current) {
        setInventorySource('local_cache');
        return allProducts.filter((p) => p.businessId === targetBizId);
      }

      setIsInventoryLoading(true);
      try {
        const serverRes = await searchProductsOnServer({
          businessId: targetBizId,
          pageSize: PRODUCT_PAGE_SIZE,
          cursor: null,
        });

        if (serverRes.ok) {
          const isFromMirror = serverRes.source === 'r2_mirror' || serverRes.mode === 'r2_mirror';
          setInventorySource(isFromMirror ? 'r2_mirror' : 'firestore');
          if (serverRes.mirrorUpdatedAt) setR2MirrorLastSyncedAt(serverRes.mirrorUpdatedAt);
          serverProductsCursorRef.current[targetBizId] = {
            cursor: serverRes.nextCursor,
            hasMore: serverRes.hasMore,
            initialized: true,
          };
          setHasMoreCloudProductsByBiz((prev) => ({
            ...prev,
            [targetBizId]: serverRes.hasMore,
          }));
          searchedCloudTermsRef.current = {};

          if (serverRes.products.length > 0) {
            setAllProducts((prev) => {
              const pendingOffline = prev.filter(
                (p) => p.businessId === targetBizId && p.isPendingCloudSync
              );
              const otherTenants = prev.filter((p) => p.businessId !== targetBizId);
              const map = new Map<string, Product>();
              serverRes.products.forEach((p) => map.set(p.id, { ...p, isPendingCloudSync: false }));
              pendingOffline.forEach((p) => map.set(p.id, p));
              return [...Array.from(map.values()), ...otherTenants];
            });
            const nowIso = new Date().toISOString();
            setInventoryLastFetchedAt(nowIso);
            void setTerminalMeta(`productDeltaCursor:${targetBizId}`, nowIso);
            if (!isFromMirror) {
              void flushR2MirrorSync(targetBizId, {
                products: serverRes.products,
                source: 'periodic_sync',
              });
            }
            if (showFeedback) {
              showToast(
                isFromMirror
                  ? 'Loaded inventory from Cloudflare R2 backup mirror while Firestore sync recovers.'
                  : 'Inventory catalog updated live from server index.',
                isFromMirror ? 'info' : 'success'
              );
            }
            return serverRes.products;
          }
        }

        if (auth.currentUser && !isFirestoreQuotaCooldownActive()) {
          const pageRes = await getTenantProductsPageFromFirestore(targetBizId, {
            pageSize: PRODUCT_PAGE_SIZE,
            cursorDoc: null,
            useServer: true,
          });
          productsPageCursorRef.current[targetBizId] = {
            lastDoc: pageRes.lastDoc,
            hasMore: pageRes.hasMore,
            initialized: true,
          };
          setHasMoreCloudProductsByBiz((prev) => ({
            ...prev,
            [targetBizId]: pageRes.hasMore,
          }));
          searchedCloudTermsRef.current = {};

          const freshDocs = pageRes.products;
          if (freshDocs.length > 0) {
            setInventorySource('firestore');
            setAllProducts((prev) => {
              const pendingOffline = prev.filter(
                (p) => p.businessId === targetBizId && p.isPendingCloudSync
              );
              const otherTenants = prev.filter((p) => p.businessId !== targetBizId);
              const map = new Map<string, Product>();
              freshDocs.forEach((p) => map.set(p.id, { ...p, isPendingCloudSync: false }));
              pendingOffline.forEach((p) => map.set(p.id, p));
              return [...Array.from(map.values()), ...otherTenants];
            });
            const nowIso = new Date().toISOString();
            setInventoryLastFetchedAt(nowIso);
            void setTerminalMeta(`productDeltaCursor:${targetBizId}`, nowIso);
            void flushR2MirrorSync(targetBizId, {
              products: freshDocs,
              source: 'periodic_sync',
            });
            if (showFeedback) {
              showToast('Inventory catalog updated live from Firestore server.', 'success');
            }
            return freshDocs;
          } else {
            const defaultTemplate = INITIAL_PRODUCTS.filter((p) => p.businessId === targetBizId);
            if (defaultTemplate.length > 0) {
              await batchSaveProductsToFirestore(
                defaultTemplate.map((prod) => ({ ...prod, isPendingCloudSync: false }))
              ).catch(() => 0);
              const reFresh = await getFreshTenantProductsFromFirestore(targetBizId, PRODUCT_PAGE_SIZE);
              if (reFresh && reFresh.length > 0) {
                setInventorySource('firestore');
                setAllProducts((prev) => {
                  const otherTenants = prev.filter((p) => p.businessId !== targetBizId);
                  return [...reFresh.map((p) => ({ ...p, isPendingCloudSync: false })), ...otherTenants];
                });
                setInventoryLastFetchedAt(new Date().toISOString());
                return reFresh;
              }
            }
          }
        }

        const r2FallbackProducts = await hydrateFromR2MirrorFallback(targetBizId);
        if (r2FallbackProducts.length > 0) {
          if (showFeedback) {
            showToast('Loaded catalog from Cloudflare R2 backup mirror.', 'info');
          }
          return r2FallbackProducts;
        }
      } catch (err) {
        console.warn('Direct server inventory fetch failed:', err);
        const r2FallbackProducts = await hydrateFromR2MirrorFallback(targetBizId).catch(() => []);
        if (r2FallbackProducts.length > 0) return r2FallbackProducts;
      } finally {
        setIsInventoryLoading(false);
      }
      return [];
    },
    [activeBusinessId, allProducts, flushR2MirrorSync, hydrateFromR2MirrorFallback, showToast]
  );

  // Manual server inventory refresh & cursor pagination (live delta stream handles subsequent updates)

  const addProduct = (product: Omit<Product, 'id' | 'businessId'> & { id?: string }): Product | null => {
    if (!isSuperAdmin && !can('manageInventory')) {
      soundFx.playError();
      showToast('Permission denied: Inventory management access is required to add products.', 'error');
      return null;
    }

    if (!isSuperAdmin && isQuotaAtOrAboveLimit(products.length, entitlements.limits.maxProducts)) {
      soundFx.playError();
      const nextRequiredTier = getRequiredTierForProductCount(products.length + 1);
      openUpgradePrompt({
        title: 'SKU Catalog Limit Reached',
        description: `Free Advisory accounts allow up to ${entitlements.limits.maxProducts} inventory SKUs (existing items remain readable). Upgrade to ${formatTierDisplayName(nextRequiredTier)} for an unlimited product catalog.`,
        requiredTier: nextRequiredTier,
        featureLabel: 'Unlimited Product Catalog',
        quotaMetric: {
          label: 'Inventory SKUs',
          used: products.length,
          limit: entitlements.limits.maxProducts,
        },
      });
      return null;
    }

    const finalCategory = (!product.category || !product.category.trim()) ? 'All' : product.category.trim();
    const uniqueId = product.id || `prod-${Date.now()}-${Math.random().toString(36).substring(2, 8)}-${Math.floor(1000 + Math.random() * 9000)}`;
    const newProduct: Product = {
      ...product,
      category: finalCategory,
      id: uniqueId,
      businessId: activeBusinessId,
      supplierId: product.supplierId ?? null,
      supplierName: product.supplierName ?? null,
      isPendingCloudSync: !isOnline,
    };

    const shouldVerifyServerQuota =
      isOnline && Boolean(auth.currentUser) && !isSuperAdmin && !isDemoBusinessId(activeBusinessId);

    setAllProducts((prev) => [newProduct, ...prev.filter((p) => p.id !== newProduct.id)]);
    void queueMutationToOutbox({
      businessId: activeBusinessId,
      collectionName: 'products',
      docId: newProduct.id,
      operation: 'upsert',
      payload: newProduct,
      label: `Product ${newProduct.name}`,
      immediateDispatch: !shouldVerifyServerQuota,
    });

    const finalizeCreatedProduct = () => {
      if (isSuperAdmin) {
        logSuperAdminAction(
          activeBusinessId,
          'product',
          newProduct.id,
          'create',
          `Created product ${newProduct.name}`,
          null,
          newProduct
        );
      }
      logAdminActivity({
        category: 'catalog',
        action: 'create_product',
        description: `Added catalog product "${newProduct.name}" (SKU: ${newProduct.sku}, Selling Price: ${newProduct.sellingPrice})`,
        recordType: 'product',
        recordId: newProduct.id,
        beforeValue: null,
        afterValue: newProduct,
      });

      if (
        isOnline &&
        !isDemoBusinessId(activeBusinessId) &&
        auth.currentUser &&
        !newProduct.digitaxItemId &&
        isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness, pricingTiersRef.current)
      ) {
        const env =
          currentLocation?.digitaxOverrideEnabled && currentLocation?.digitaxEnvironment
            ? currentLocation.digitaxEnvironment
            : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
        void digitaxService
          .ensureProductsRegisteredForSale({
            items: [
              {
                productId: newProduct.id,
                productName: newProduct.name,
                sku: newProduct.sku,
                unitPrice: newProduct.sellingPrice,
                taxRate: newProduct.taxRate,
                taxTypeCode: newProduct.taxTypeCode,
                digitaxItemId: newProduct.digitaxItemId,
              },
            ],
            productsCatalog: [newProduct],
            locationId: currentLocation.id,
            businessId: activeBusinessId,
            taxSettings: currentBusiness?.taxSettings,
            environment: env,
            isBranchOverrideActive: Boolean(
              currentLocation?.digitaxOverrideEnabled && currentLocation?.digitaxHasApiKey
            ),
          })
          .then(({ registeredProducts }) => {
            const reg = registeredProducts[0];
            if (!reg) return;
            const syncedProd: Product = {
              ...newProduct,
              digitaxItemId: reg.digitaxItemId,
              etimsItemCode: reg.etimsItemCode ?? newProduct.etimsItemCode,
              taxTypeCode: reg.taxTypeCode,
              itemClassCode: resolvePreservedProductItemClassCode(
                newProduct.itemClassCode,
                reg.itemClassCode
              ),
              packageUnitCode: reg.packageUnitCode ?? newProduct.packageUnitCode,
              quantityUnitCode: reg.quantityUnitCode ?? newProduct.quantityUnitCode,
              digitaxSyncedAt: reg.digitaxSyncedAt,
              digitaxSyncedEnv: reg.digitaxSyncedEnv,
              digitaxSyncedBranchId: reg.digitaxSyncedBranchId,
              updatedAt: new Date().toISOString(),
            };
            setAllProducts((prev) =>
              prev.map((p) =>
                p.id === syncedProd.id
                  ? {
                      ...p,
                      digitaxItemId: reg.digitaxItemId,
                      etimsItemCode: reg.etimsItemCode ?? p.etimsItemCode,
                      taxTypeCode: reg.taxTypeCode ?? p.taxTypeCode,
                      itemClassCode: resolvePreservedProductItemClassCode(
                        p.itemClassCode,
                        reg.itemClassCode
                      ),
                      packageUnitCode: reg.packageUnitCode ?? p.packageUnitCode,
                      quantityUnitCode: reg.quantityUnitCode ?? p.quantityUnitCode,
                      digitaxSyncedAt: reg.digitaxSyncedAt,
                      digitaxSyncedEnv: reg.digitaxSyncedEnv,
                      digitaxSyncedBranchId: reg.digitaxSyncedBranchId,
                    }
                  : p
              )
            );
            void scheduleR2MirrorPatch(activeBusinessId, {
              upserts: [syncedProd],
              source: 'catalog_mutation',
            });
            void queueMutationToOutbox({
              businessId: activeBusinessId,
              collectionName: 'products',
              docId: syncedProd.id,
              operation: 'upsert',
              payload: syncedProd,
              label: `Digitax SKU ${syncedProd.name}`,
            });
          })
          .catch(() => {
            // Silently defer to just-in-time sale registration if Digitax key/network unavailable
          });
      }

      void scheduleR2MirrorPatch(activeBusinessId, {
        upserts: [newProduct],
        source: 'catalog_mutation',
      });
      showToast(`Product "${newProduct.name}" added`, 'success');
    };

    if (!shouldVerifyServerQuota) {
      finalizeCreatedProduct();
      return newProduct;
    }

    void (async () => {
      const quotaCheck = await verifyTenantQuotaOnServer('product', 1, newProduct.id);
      if (!quotaCheck.allowed) {
        setAllProducts((prev) => prev.filter((p) => p.id !== newProduct.id));
        const outboxId = createOutboxMutationId('products', newProduct.id);
        void removeOutboxEntries([outboxId]);
        setOutboxItems((prev) => prev.filter((o) => o.id !== outboxId));
        soundFx.playError();
        if (quotaCheck.code === 'SUBSCRIPTION_SUSPENDED') {
          showToast(
            quotaCheck.error ||
              'Store access is currently suspended. Complete subscription payment to add products.',
            'error'
          );
        } else {
          const usedCount = quotaCheck.used ?? products.length;
          const limitCount =
            typeof quotaCheck.limit === 'number' && quotaCheck.limit > 0
              ? quotaCheck.limit
              : entitlements.limits.maxProducts;
          const nextRequiredTier =
            quotaCheck.requiredTier || getRequiredTierForProductCount(usedCount + 1);
          openUpgradePrompt({
            title: 'SKU Catalog Limit Reached',
            description:
              quotaCheck.error ||
              `Free Advisory accounts allow up to ${limitCount} inventory SKUs (existing items remain readable). Upgrade to ${formatTierDisplayName(nextRequiredTier)} for an unlimited product catalog.`,
            requiredTier: nextRequiredTier,
            featureLabel: 'Unlimited Product Catalog',
            quotaMetric:
              limitCount > 0
                ? {
                    label: 'Inventory SKUs',
                    used: usedCount,
                    limit: limitCount,
                  }
                : undefined,
          });
        }
        return;
      }

      void queueMutationToOutbox({
        businessId: activeBusinessId,
        collectionName: 'products',
        docId: newProduct.id,
        operation: 'upsert',
        payload: newProduct,
        label: `Product ${newProduct.name}`,
        immediateDispatch: true,
      });
      finalizeCreatedProduct();
    })();

    return newProduct;
  };

  const updateProduct = (id: string, updates: Partial<Product>) => {
    const oldProduct = allProducts.find((p) => p.id === id);
    if (!oldProduct) return;

    const finalCategory = updates.category !== undefined
      ? (!updates.category || !updates.category.trim() ? 'All' : updates.category.trim())
      : oldProduct.category;

    const prevResolvedTax = resolveDynamicTaxRate(
      { category: oldProduct.category, taxRate: oldProduct.taxRate, id: oldProduct.id },
      currentLocation.id,
      currentBusiness?.taxSettings
    );
    const prevTaxCode = resolveKraTaxTypeCode({
      taxRate: prevResolvedTax.rate,
      ruleCode: prevResolvedTax.code,
      ruleName: prevResolvedTax.ruleName,
      explicitTaxTypeCode: oldProduct.taxTypeCode,
    });

    const nextResolvedTax = resolveDynamicTaxRate(
      {
        category: finalCategory,
        taxRate: updates.taxRate ?? oldProduct.taxRate,
        id: oldProduct.id,
      },
      currentLocation.id,
      currentBusiness?.taxSettings
    );
    const nextTaxCode = resolveKraTaxTypeCode({
      taxRate: nextResolvedTax.rate,
      ruleCode: nextResolvedTax.code,
      ruleName: nextResolvedTax.ruleName,
      explicitTaxTypeCode:
        updates.taxTypeCode !== undefined ? updates.taxTypeCode : oldProduct.taxTypeCode,
    });

    const taxClassificationChanged = prevTaxCode !== nextTaxCode;
    const prevLevySig = Array.isArray(oldProduct.levies)
      ? oldProduct.levies.map((l) => String(l).trim().toUpperCase()).filter(Boolean).sort().join(';')
      : '';
    const nextLevySig =
      updates.levies !== undefined
        ? Array.isArray(updates.levies)
          ? updates.levies.map((l) => String(l).trim().toUpperCase()).filter(Boolean).sort().join(';')
          : ''
        : prevLevySig;
    const digitaxMetadataChanged =
      taxClassificationChanged ||
      (updates.itemClassCode !== undefined &&
        normalizeKraItemClassCode(updates.itemClassCode) !==
          normalizeKraItemClassCode(oldProduct.itemClassCode)) ||
      (updates.itemTypeCode !== undefined &&
        (normalizeKraItemTypeCode(updates.itemTypeCode) || '2') !==
          (normalizeKraItemTypeCode(oldProduct.itemTypeCode) || '2')) ||
      (updates.packageUnitCode !== undefined &&
        String(updates.packageUnitCode ?? '').trim().toUpperCase() !==
          String(oldProduct.packageUnitCode ?? '').trim().toUpperCase()) ||
      (updates.quantityUnitCode !== undefined &&
        String(updates.quantityUnitCode ?? '').trim().toUpperCase() !==
          String(oldProduct.quantityUnitCode ?? '').trim().toUpperCase()) ||
      (updates.originNationCode !== undefined &&
        (normalizeOriginNationCode(updates.originNationCode) || '') !==
          (normalizeOriginNationCode(oldProduct.originNationCode) || '')) ||
      (updates.insurable !== undefined && updates.insurable !== oldProduct.insurable) ||
      nextLevySig !== prevLevySig;
    const updated: Product = {
      ...oldProduct,
      ...updates,
      category: finalCategory,
      ...(digitaxMetadataChanged && updates.digitaxItemId === undefined
        ? {
            digitaxItemId: undefined,
            digitaxSyncedAt: undefined,
            digitaxSyncedEnv: undefined,
            digitaxSyncedBranchId: undefined,
          }
        : {}),
      updatedAt: new Date().toISOString(),
      isPendingCloudSync: !isOnline,
    };
    setAllProducts((prev) => prev.map((p) => (p.id === id ? updated : p)));
    void queueMutationToOutbox({
      businessId: oldProduct.businessId || activeBusinessId,
      collectionName: 'products',
      docId: id,
      operation: 'upsert',
      payload: updated,
      label: `Product ${updated.name}`,
    });
    void scheduleR2MirrorPatch(oldProduct.businessId || activeBusinessId, {
      upserts: [updated],
      source: 'catalog_mutation',
    });

    if (
      isOnline &&
      !isDemoBusinessId(oldProduct.businessId || activeBusinessId) &&
      auth.currentUser &&
      !updated.digitaxItemId &&
      isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness, pricingTiersRef.current)
    ) {
      const targetBizId = oldProduct.businessId || activeBusinessId;
      const env =
        currentLocation?.digitaxOverrideEnabled && currentLocation?.digitaxEnvironment
          ? currentLocation.digitaxEnvironment
          : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
      void digitaxService
        .ensureProductsRegisteredForSale({
          items: [
            {
              productId: updated.id,
              productName: updated.name,
              sku: updated.sku,
              unitPrice: updated.sellingPrice,
              taxRate: updated.taxRate,
              taxTypeCode: updated.taxTypeCode,
              digitaxItemId: updated.digitaxItemId,
            },
          ],
          productsCatalog: [updated],
          locationId: currentLocation.id,
          businessId: targetBizId,
          taxSettings: currentBusiness?.taxSettings,
          environment: env,
          isBranchOverrideActive: Boolean(
            currentLocation?.digitaxOverrideEnabled && currentLocation?.digitaxHasApiKey
          ),
        })
        .then(({ registeredProducts }) => {
          const reg = registeredProducts[0];
          if (!reg) return;
          const preservedCode = resolvePreservedProductItemClassCode(
            updated.itemClassCode,
            reg.itemClassCode
          );
          const syncedProd: Product = {
            ...updated,
            digitaxItemId: reg.digitaxItemId,
            etimsItemCode: reg.etimsItemCode ?? updated.etimsItemCode,
            taxTypeCode: reg.taxTypeCode,
            itemClassCode: preservedCode,
            packageUnitCode: reg.packageUnitCode ?? updated.packageUnitCode,
            quantityUnitCode: reg.quantityUnitCode ?? updated.quantityUnitCode,
            digitaxSyncedAt: reg.digitaxSyncedAt,
            digitaxSyncedEnv: reg.digitaxSyncedEnv,
            digitaxSyncedBranchId: reg.digitaxSyncedBranchId,
            updatedAt: new Date().toISOString(),
          };
          setAllProducts((prev) =>
            prev.map((p) =>
              p.id === syncedProd.id
                ? {
                    ...p,
                    digitaxItemId: reg.digitaxItemId,
                    etimsItemCode: reg.etimsItemCode ?? p.etimsItemCode,
                    taxTypeCode: reg.taxTypeCode ?? p.taxTypeCode,
                    itemClassCode: resolvePreservedProductItemClassCode(
                      p.itemClassCode,
                      reg.itemClassCode
                    ),
                    packageUnitCode: reg.packageUnitCode ?? p.packageUnitCode,
                    quantityUnitCode: reg.quantityUnitCode ?? p.quantityUnitCode,
                    digitaxSyncedAt: reg.digitaxSyncedAt,
                    digitaxSyncedEnv: reg.digitaxSyncedEnv,
                    digitaxSyncedBranchId: reg.digitaxSyncedBranchId,
                  }
                : p
            )
          );
          void queueMutationToOutbox({
            businessId: oldProduct.businessId || activeBusinessId,
            collectionName: 'products',
            docId: syncedProd.id,
            operation: 'upsert',
            payload: syncedProd,
            label: `Digitax SKU ${syncedProd.name}`,
          });
          void scheduleR2MirrorPatch(oldProduct.businessId || activeBusinessId, {
            upserts: [syncedProd],
            source: 'catalog_mutation',
          });
        })
        .catch(() => {});
    } else if (
      isOnline &&
      !isDemoBusinessId(oldProduct.businessId || activeBusinessId) &&
      auth.currentUser &&
      updated.digitaxItemId &&
      updates.stockByLocation &&
      isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness, pricingTiersRef.current)
    ) {
      const targetBizId = oldProduct.businessId || activeBusinessId;
      const prevQty = Number(oldProduct.stockByLocation?.[currentLocation.id] ?? 0);
      const nextQty = Number(updated.stockByLocation?.[currentLocation.id] ?? prevQty);
      const delta = roundCurrency2(nextQty - prevQty);
      if (Math.abs(delta) > 0.0001) {
        const env =
          currentLocation?.digitaxOverrideEnabled && currentLocation?.digitaxEnvironment
            ? currentLocation.digitaxEnvironment
            : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
        void digitaxService
          .adjustItemStock(
            {
              item_id: updated.digitaxItemId,
              quantity: Math.abs(delta),
              action: delta > 0 ? 'ADD' : 'DEDUCT',
              movement_type: delta > 0 ? '06' : '16',
            },
            {
              businessId: targetBizId,
              locationId: currentLocation.id,
              environment: env,
            }
          )
          .catch(() => {});
      }
    }

    if (isSuperAdmin) {
      logSuperAdminAction(
        oldProduct.businessId,
        'product',
        id,
        'update',
        `Updated product "${oldProduct.name}"`,
        oldProduct,
        updated
      );
    }
    logAdminActivity({
      category: 'catalog',
      action: 'update_product',
      description: `Updated catalog product "${oldProduct.name}" (${Object.keys(updates).join(', ')})`,
      recordType: 'product',
      recordId: id,
      beforeValue: oldProduct,
      afterValue: updated,
    });
    showToast(`Product "${oldProduct.name}" updated`, 'success');
  };

  const deleteProduct = (id: string) => {
    const target = allProducts.find((p) => p.id === id);
    if (!target) return;

    requestDestructiveAction({
      title: `Delete Product: ${target.name}`,
      description: `This will permanently delete ${target.name} (SKU: ${target.sku}) from ${currentBusiness.name}'s inventory. All branches will lose tracking for this item.`,
      warningNote: 'Historical transaction records will keep the product name, but inventory will be deleted.',
      recordType: 'product',
      recordId: id,
      businessId: target.businessId,
      onConfirm: () => {
        const remainingProducts = allProducts.filter((p) => p.id !== id);
        setAllProducts(remainingProducts);
        const targetBizId = target.businessId || activeBusinessId;
        const targetR2Key = target.imageR2Key || extractR2KeyFromUrl(target.imageUrl);
        if (target.imageUrl) {
          const activeUrls = remainingProducts.map((p) => p.imageUrl);
          void evictProductPhotoCache(target.imageUrl, activeUrls);
        }
        if (
          targetR2Key &&
          isOnline &&
          !isDemoBusinessId(targetBizId) &&
          isValidProductR2Key(targetR2Key, targetBizId) &&
          !remainingProducts.some((p) => p.imageR2Key === targetR2Key || p.imageUrl === target.imageUrl)
        ) {
          void deleteR2Object({
            scope: 'product',
            businessId: targetBizId,
            objectKey: targetR2Key,
          });
        }

        void queueMutationToOutbox({
          businessId: targetBizId,
          collectionName: 'products',
          docId: id,
          operation: 'delete',
          payload: { id, businessId: targetBizId },
          label: `Delete product ${target.name}`,
        });
        void scheduleR2MirrorPatch(targetBizId, {
          deletedIds: [id],
          source: 'catalog_mutation',
          immediate: true,
        });
        if (isSuperAdmin) {
          logSuperAdminAction(
            target.businessId,
            'product',
            id,
            'delete',
            `Deleted product "${target.name}"`,
            target,
            null
          );
        }
        logAdminActivity({
          category: 'catalog',
          action: 'delete_product',
          description: `Deleted catalog product "${target.name}" (SKU: ${target.sku})`,
          recordType: 'product',
          recordId: id,
          beforeValue: target,
          afterValue: null,
        });
        showToast(`Product "${target.name}" deleted`, 'info');
      },
    });
  };

  const bulkAddProducts = (
    items: Array<Omit<Product, 'id' | 'businessId'> & { id?: string }>,
    options?: { onCreated?: (created: Product[]) => void; onRejected?: () => void }
  ): number => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    if (
      !isSuperAdmin &&
      entitlements.limits.maxProducts > 0 &&
      products.length + items.length > entitlements.limits.maxProducts
    ) {
      soundFx.playError();
      const remaining = Math.max(0, entitlements.limits.maxProducts - products.length);
      openUpgradePrompt({
        title: 'Bulk Import Exceeds SKU Quota',
        description: `Importing ${items.length} products would bring your catalog to ${products.length + items.length} SKUs, exceeding the ${entitlements.limits.maxProducts}-SKU Free Advisory cap (${remaining} slot${remaining === 1 ? '' : 's'} remaining).`,
        requiredTier: 'starter',
        featureLabel: 'Unlimited Product Catalog',
        quotaMetric: {
          label: 'Inventory SKUs',
          used: products.length,
          limit: entitlements.limits.maxProducts,
        },
      });
      return 0;
    }
    const now = Date.now();
    const createdProducts: Product[] = items.map((product, idx) => {
      const finalCategory = !product.category || !product.category.trim() ? 'All' : product.category.trim();
      const uniqueId =
        product.id ||
        `prod-${now}-${idx}-${Math.random().toString(36).substring(2, 7)}-${Math.floor(100 + Math.random() * 900)}`;
      return {
        ...product,
        category: finalCategory,
        id: uniqueId,
        businessId: activeBusinessId,
        supplierId: product.supplierId ?? null,
        supplierName: product.supplierName ?? null,
        isPendingCloudSync: !isOnline,
      };
    });

    const createdIds = new Set(createdProducts.map((p) => p.id));
    setAllProducts((prev) => [...createdProducts, ...prev.filter((p) => !createdIds.has(p.id))]);

    const enqueueBulkCreatedProducts = () => {
      const entries = createdProducts.map((p) =>
        buildOutboxEntry({
          businessId: activeBusinessId,
          collectionName: 'products',
          docId: p.id,
          operation: 'upsert',
          payload: p,
          label: `Import ${p.name}`,
        })
      );
      setOutboxItems((prev) => {
        const entryIds = new Set(entries.map((e) => e.id));
        return [...entries, ...prev.filter((o) => !entryIds.has(o.id))];
      });
      void enqueueOutboxMutations(entries);
    };

    const finalizeBulkImportLogsAndToast = () => {
      logAdminActivity({
        category: 'catalog',
        action: 'bulk_create_products',
        description: `Imported ${createdProducts.length} catalog products via CSV`,
        recordType: 'product',
        recordId: activeBusinessId,
      });
      void flushR2MirrorSync(activeBusinessId, {
        products: createdProducts,
        source: 'csv_import',
      });
      showToast(
        `Imported ${createdProducts.length} product${createdProducts.length === 1 ? '' : 's'}`,
        'success'
      );
      options?.onCreated?.(createdProducts);
    };

    if (isOnline && auth.currentUser && !isFirestoreQuotaCooldownActive() && !isDemoBusinessId(activeBusinessId)) {
      void (async () => {
        if (!isSuperAdmin) {
          const quotaCheck = await verifyTenantQuotaOnServer('product', createdProducts.length);
          if (!quotaCheck.allowed) {
            setAllProducts((prev) => prev.filter((p) => !createdIds.has(p.id)));
            soundFx.playError();
            if (quotaCheck.code === 'SUBSCRIPTION_SUSPENDED') {
              showToast(
                quotaCheck.error ||
                  'Store access is currently suspended. Complete subscription payment to import products.',
                'error'
              );
            } else {
              const usedCount = quotaCheck.used ?? products.length;
              const limitCount =
                typeof quotaCheck.limit === 'number' && quotaCheck.limit > 0
                  ? quotaCheck.limit
                  : entitlements.limits.maxProducts;
              openUpgradePrompt({
                title: 'Bulk Import Exceeds SKU Quota',
                description:
                  quotaCheck.error ||
                  `Importing ${createdProducts.length} products exceeds your ${limitCount}-SKU catalog cap.`,
                requiredTier: quotaCheck.requiredTier || 'starter',
                featureLabel: 'Unlimited Product Catalog',
                quotaMetric:
                  limitCount > 0
                    ? {
                        label: 'Inventory SKUs',
                        used: usedCount,
                        limit: limitCount,
                      }
                    : undefined,
              });
            }
            options?.onRejected?.();
            return;
          }
        }

        finalizeBulkImportLogsAndToast();
        batchSaveProductsToFirestore(createdProducts)
          .then(() => {
            setAllProducts((prev) =>
              prev.map((p) => (createdIds.has(p.id) ? { ...p, isPendingCloudSync: false } : p))
            );
          })
          .catch((err) => {
            console.warn('Firestore bulk product save failed, queuing in outbox:', err);
            enqueueBulkCreatedProducts();
          });
      })();
    } else {
      enqueueBulkCreatedProducts();
      finalizeBulkImportLogsAndToast();
    }

    return createdProducts.length;
  };

  const bulkUpdateProducts = (
    items: Array<{ id: string; updates: Partial<Product> }>,
    summaryLabel?: string,
    options?: {
      auditCategory?: 'catalog' | 'inventory';
      stockAdjustmentReason?: string;
    }
  ) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const nowIso = new Date().toISOString();
    const updateMap = new Map(items.map((i) => [i.id, i.updates]));

    const buildResolvedUpdate = (p: Product, up: Partial<Product>) => {
      const finalCategory =
        up.category !== undefined
          ? !up.category || !up.category.trim()
            ? 'All'
            : up.category.trim()
          : p.category;

      const mergedStockByLocation = up.stockByLocation
        ? { ...(p.stockByLocation || {}), ...up.stockByLocation }
        : p.stockByLocation;

      const prevResolvedTax = resolveDynamicTaxRate(
        { category: p.category, taxRate: p.taxRate, id: p.id },
        currentLocation.id,
        currentBusiness?.taxSettings
      );
      const prevTaxCode = resolveKraTaxTypeCode({
        taxRate: prevResolvedTax.rate,
        ruleCode: prevResolvedTax.code,
        ruleName: prevResolvedTax.ruleName,
        explicitTaxTypeCode: p.taxTypeCode,
      });

      const hasExplicitTaxCodeProp = Object.prototype.hasOwnProperty.call(up, 'taxTypeCode');
      const nextExplicitTaxCode = hasExplicitTaxCodeProp ? up.taxTypeCode : p.taxTypeCode;
      const nextResolvedTax = resolveDynamicTaxRate(
        { category: finalCategory, taxRate: up.taxRate ?? p.taxRate, id: p.id },
        currentLocation.id,
        currentBusiness?.taxSettings
      );
      const nextTaxCode = resolveKraTaxTypeCode({
        taxRate: nextResolvedTax.rate,
        ruleCode: nextResolvedTax.code,
        ruleName: nextResolvedTax.ruleName,
        explicitTaxTypeCode: nextExplicitTaxCode,
      });

      const taxClassificationChanged = prevTaxCode !== nextTaxCode;
      const prevLevySig = Array.isArray(p.levies)
        ? p.levies.map((l) => String(l).trim().toUpperCase()).filter(Boolean).sort().join(';')
        : '';
      const nextLevySig = Object.prototype.hasOwnProperty.call(up, 'levies')
        ? Array.isArray(up.levies)
          ? up.levies.map((l) => String(l).trim().toUpperCase()).filter(Boolean).sort().join(';')
          : ''
        : prevLevySig;
      const digitaxMetadataChanged =
        taxClassificationChanged ||
        (Object.prototype.hasOwnProperty.call(up, 'itemClassCode') &&
          normalizeKraItemClassCode(up.itemClassCode) !==
            normalizeKraItemClassCode(p.itemClassCode)) ||
        (Object.prototype.hasOwnProperty.call(up, 'itemTypeCode') &&
          (normalizeKraItemTypeCode(up.itemTypeCode) || '2') !==
            (normalizeKraItemTypeCode(p.itemTypeCode) || '2')) ||
        (Object.prototype.hasOwnProperty.call(up, 'packageUnitCode') &&
          String(up.packageUnitCode ?? '').trim().toUpperCase() !==
            String(p.packageUnitCode ?? '').trim().toUpperCase()) ||
        (Object.prototype.hasOwnProperty.call(up, 'quantityUnitCode') &&
          String(up.quantityUnitCode ?? '').trim().toUpperCase() !==
            String(p.quantityUnitCode ?? '').trim().toUpperCase()) ||
        (Object.prototype.hasOwnProperty.call(up, 'originNationCode') &&
          (normalizeOriginNationCode(up.originNationCode) || '') !==
            (normalizeOriginNationCode(p.originNationCode) || '')) ||
        (Object.prototype.hasOwnProperty.call(up, 'insurable') && up.insurable !== p.insurable) ||
        nextLevySig !== prevLevySig;

      const clearedTaxCode = hasExplicitTaxCodeProp && up.taxTypeCode === undefined;
      const clearedDigitax = digitaxMetadataChanged && up.digitaxItemId === undefined;

      const nextProduct: Product = {
        ...p,
        ...up,
        category: finalCategory,
        ...(mergedStockByLocation ? { stockByLocation: mergedStockByLocation } : {}),
        ...(clearedTaxCode ? { taxTypeCode: undefined } : {}),
        ...(clearedDigitax
          ? {
              digitaxItemId: undefined,
              digitaxSyncedAt: undefined,
              digitaxSyncedEnv: undefined,
              digitaxSyncedBranchId: undefined,
            }
          : {}),
        updatedAt: nowIso,
        isPendingCloudSync: !isOnline,
      };

      const firestoreUpdates: Record<string, any> = {
        ...up,
        ...(up.category !== undefined ? { category: finalCategory } : {}),
        updatedAt: nowIso,
      };
      if (clearedTaxCode) {
        firestoreUpdates.taxTypeCode = null;
      }
      if (clearedDigitax) {
        firestoreUpdates.digitaxItemId = null;
        firestoreUpdates.digitaxSyncedAt = null;
        firestoreUpdates.digitaxSyncedEnv = null;
        firestoreUpdates.digitaxSyncedBranchId = null;
      }

      const scopedFields: Record<string, any> = {
        updatedAt: nowIso,
        isPendingCloudSync: false,
      };
      Object.entries(up).forEach(([key, value]) => {
        if (key === 'stockByLocation') return;
        if (value !== undefined) {
          scopedFields[key] = key === 'category' ? finalCategory : value;
        }
      });
      if (up.stockByLocation) {
        Object.entries(up.stockByLocation).forEach(([locId, qty]) => {
          if (typeof qty === 'number' && Number.isFinite(qty)) {
            scopedFields[`stockByLocation.${locId}`] = Math.max(0, qty);
          }
        });
      }
      if (clearedTaxCode) {
        scopedFields.taxTypeCode = null;
      }
      if (clearedDigitax) {
        scopedFields.digitaxItemId = null;
        scopedFields.digitaxSyncedAt = null;
        scopedFields.digitaxSyncedEnv = null;
        scopedFields.digitaxSyncedBranchId = null;
      }

      return { nextProduct, firestoreUpdates, scopedFields };
    };

    const resolvedTargets = allProducts
      .filter((p) => updateMap.has(p.id))
      .map((p) => ({
        id: p.id,
        before: p,
        ...buildResolvedUpdate(p, updateMap.get(p.id)!),
      }));

    if (resolvedTargets.length === 0) return;
    const resolvedIds = new Set(resolvedTargets.map((t) => t.id));

    setAllProducts((prev) =>
      prev.map((p) => {
        const up = updateMap.get(p.id);
        if (!up) return p;
        return buildResolvedUpdate(p, up).nextProduct;
      })
    );

    const buildOutboxEntriesForTargets = () =>
      resolvedTargets.map(({ id, nextProduct, scopedFields }) =>
        buildOutboxEntry({
          businessId: nextProduct.businessId || activeBusinessId,
          collectionName: 'products',
          docId: id,
          operation: 'upsert',
          payload: { ...nextProduct, isPendingCloudSync: true },
          scopedFields,
          label: `Bulk edit ${nextProduct.name}`,
        })
      );

    const enqueueBulkUpdatedProducts = async (relayIfStaff: boolean) => {
      const entries = buildOutboxEntriesForTargets();
      if (entries.length === 0) return;
      setOutboxItems((prev) => {
        const entryIds = new Set(entries.map((e) => e.id));
        return [...entries, ...prev.filter((o) => !entryIds.has(o.id))];
      });
      await enqueueOutboxMutations(entries);

      const staffToken = getStaffTerminalToken();
      if (
        relayIfStaff &&
        isOnline &&
        !auth.currentUser &&
        staffToken &&
        !isDemoBusinessId(activeBusinessId)
      ) {
        const ackedDocIds = new Set<string>();
        const ackedEntryIds: string[] = [];
        const entryDocMap = new Map(entries.map((e) => [e.id, e.docId]));

        for (let i = 0; i < entries.length; i += 100) {
          const chunk = entries.slice(i, i + 100);
          const relayRes = await syncStaffOutboxViaServer(
            chunk.map((entry) => ({
              id: entry.id,
              collectionName: entry.collectionName,
              docId: entry.docId,
              operation: entry.operation,
              payload: entry.payload,
              ...(entry.scopedFields ? { scopedFields: entry.scopedFields } : {}),
            })),
            staffToken
          );
          if (relayRes.ackedIds.length > 0) {
            relayRes.ackedIds.forEach((eid) => {
              ackedEntryIds.push(eid);
              const did = entryDocMap.get(eid);
              if (did) ackedDocIds.add(did);
            });
          }
          if (relayRes.unavailable) break;
        }

        if (ackedEntryIds.length > 0) {
          const ackSet = new Set(ackedEntryIds);
          await removeOutboxEntries(ackedEntryIds);
          setOutboxItems((prev) => prev.filter((o) => !ackSet.has(o.id)));
          setAllProducts((prev) =>
            prev.map((p) => (ackedDocIds.has(p.id) ? { ...p, isPendingCloudSync: false } : p))
          );
        }
      }
    };

    if (isOnline && auth.currentUser && !isFirestoreQuotaCooldownActive() && !isDemoBusinessId(activeBusinessId)) {
      batchUpdateProductsInFirestore(
        resolvedTargets.map((t) => ({ id: t.id, updates: t.firestoreUpdates }))
      )
        .then(() => {
          setAllProducts((prev) =>
            prev.map((p) => (resolvedIds.has(p.id) ? { ...p, isPendingCloudSync: false } : p))
          );
        })
        .catch((err) => {
          console.warn('Firestore bulk product update failed, queuing in outbox:', err);
          void enqueueBulkUpdatedProducts(false);
        });
    } else {
      void enqueueBulkUpdatedProducts(true);
    }

    const reasonSuffix = options?.stockAdjustmentReason
      ? ` · Reason: ${options.stockAdjustmentReason}`
      : '';
    const auditDescription = `${summaryLabel || `Bulk updated ${resolvedTargets.length} products`}${reasonSuffix}`;

    if (isSuperAdmin) {
      logSuperAdminAction(
        activeBusinessId,
        'product',
        resolvedTargets[0]?.id || activeBusinessId,
        'update',
        auditDescription,
        null,
        { count: resolvedTargets.length, reason: options?.stockAdjustmentReason }
      );
    }
    logAdminActivity({
      category: options?.auditCategory || 'catalog',
      action: 'bulk_update_products',
      description: auditDescription,
      recordType: 'product',
      recordId: activeBusinessId,
    });
    void scheduleR2MirrorPatch(activeBusinessId, {
      upserts: resolvedTargets.map((t) => t.nextProduct),
      source: options?.auditCategory === 'catalog' ? 'csv_import' : 'catalog_mutation',
      immediate: resolvedTargets.length >= 10,
    });
    showToast(
      summaryLabel || `Updated ${resolvedTargets.length} product${resolvedTargets.length === 1 ? '' : 's'}`,
      'success'
    );
  };

  const bulkDeleteProducts = (ids: string[], onSuccess?: () => void) => {
    const cleanIds = Array.from(new Set(ids.filter(Boolean)));
    if (cleanIds.length === 0) return;
    const targets = allProducts.filter((p) => cleanIds.includes(p.id));
    if (targets.length === 0) return;

    const previewNames = targets
      .slice(0, 3)
      .map((t) => t.name)
      .join(', ');
    const moreSuffix = targets.length > 3 ? ` +${targets.length - 3} more` : '';

    requestDestructiveAction({
      title: `Delete ${targets.length} Selected Product${targets.length === 1 ? '' : 's'}`,
      description: `This will permanently remove ${targets.length} item${targets.length === 1 ? '' : 's'} (${previewNames}${moreSuffix}) from ${currentBusiness.name}'s inventory across all branches.`,
      warningNote: 'Past sales receipts will retain historical item names, but active inventory tracking will be removed.',
      recordType: 'product',
      recordId: cleanIds[0],
      businessId: currentBusiness.id,
      onConfirm: () => {
        const idSet = new Set(cleanIds);
        const remainingProducts = allProducts.filter((p) => !idSet.has(p.id));
        const activeUrls = remainingProducts.map((p) => p.imageUrl);
        setAllProducts(remainingProducts);

        targets.forEach((t) => {
          const targetBizId = t.businessId || activeBusinessId;
          const targetR2Key = t.imageR2Key || extractR2KeyFromUrl(t.imageUrl);
          if (t.imageUrl) {
            void evictProductPhotoCache(t.imageUrl, activeUrls);
          }
          if (
            targetR2Key &&
            isOnline &&
            !isDemoBusinessId(targetBizId) &&
            isValidProductR2Key(targetR2Key, targetBizId) &&
            !remainingProducts.some((p) => p.imageR2Key === targetR2Key || p.imageUrl === t.imageUrl)
          ) {
            void deleteR2Object({
              scope: 'product',
              businessId: targetBizId,
              objectKey: targetR2Key,
            });
          }
        });

        const enqueueBulkDeletedProducts = () => {
          const entries = targets.map((t) =>
            buildOutboxEntry({
              businessId: t.businessId || activeBusinessId,
              collectionName: 'products',
              docId: t.id,
              operation: 'delete',
              payload: { id: t.id, businessId: t.businessId || activeBusinessId },
              label: `Delete ${t.name}`,
            })
          );
          setOutboxItems((prev) => {
            const entryIds = new Set(entries.map((e) => e.id));
            return [...entries, ...prev.filter((o) => !entryIds.has(o.id))];
          });
          void enqueueOutboxMutations(entries);
        };

        if (isOnline && auth.currentUser && !isFirestoreQuotaCooldownActive() && !isDemoBusinessId(activeBusinessId)) {
          batchDeleteProductsFromFirestore(cleanIds).catch((err) => {
            console.warn('Firestore bulk product delete failed, queuing in outbox:', err);
            enqueueBulkDeletedProducts();
          });
        } else {
          enqueueBulkDeletedProducts();
        }
        logAdminActivity({
          category: 'catalog',
          action: 'bulk_delete_products',
          description: `Bulk deleted ${targets.length} products from catalog`,
          recordType: 'product',
          recordId: activeBusinessId,
        });
        void scheduleR2MirrorPatch(activeBusinessId, {
          deletedIds: cleanIds,
          source: 'catalog_mutation',
          immediate: true,
        });
        showToast(`Deleted ${targets.length} product${targets.length === 1 ? '' : 's'}`, 'info');
        onSuccess?.();
      },
    });
  };

  const adjustStock = (productId: string, locationId: string, newStock: number, reason: string) => {
    const target = allProducts.find((p) => p.id === productId);
    if (!target) return;

    const oldStock = target.stockByLocation[locationId] || 0;
    const updatedStockMap = {
      ...target.stockByLocation,
      [locationId]: Math.max(0, newStock),
    };

    const updatedStockProd: Product = {
      ...target,
      stockByLocation: updatedStockMap,
      isPendingCloudSync: !isOnline,
    };
    setAllProducts((prev) =>
      prev.map((p) => (p.id === productId ? updatedStockProd : p))
    );
    void queueMutationToOutbox({
      businessId: target.businessId || activeBusinessId,
      collectionName: 'products',
      docId: productId,
      operation: 'upsert',
      payload: updatedStockProd,
      label: `Stock adjust ${target.name}`,
    });

    const delta = roundCurrency2(Math.max(0, newStock) - oldStock);
    if (Math.abs(delta) > 0.0001) {
      const targetLoc = locations.find((l) => l.id === locationId);
      const isWriteOff =
        delta < 0 && /write.?off|damage|expired|spoil|theft|loss|shrink/i.test(reason || '');
      const adjId = `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      void enqueueStockMovements([
        buildStockMovementEntry({
          businessId: target.businessId || activeBusinessId,
          productId: target.id,
          productName: target.name,
          sku: target.sku,
          locationId,
          locationName: targetLoc?.name || locationId,
          movementType: isWriteOff ? 'write_off' : 'manual_adjustment',
          previousQty: oldStock,
          deltaQty: delta,
          newQty: Math.max(0, newStock),
          unitCost: target.buyingPrice ?? null,
          referenceType: 'manual',
          referenceId: adjId,
          referenceCode: adjId.slice(-8).toUpperCase(),
          reason: reason || 'Manual stock adjustment',
          actorId: currentCashier?.id || currentUser?.id || 'staff',
          actorName: currentCashier?.name || currentUser?.name || 'Staff',
          actorRole: currentCashier?.role || currentUser?.role || 'staff',
        }),
      ]);
    }
    if (
      Math.abs(delta) > 0.0001 &&
      isOnline &&
      !isDemoBusinessId(target.businessId || activeBusinessId) &&
      auth.currentUser &&
      target.digitaxItemId &&
      isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness, pricingTiersRef.current)
    ) {
      const targetLoc = locations.find((l) => l.id === locationId);
      const env =
        targetLoc?.digitaxOverrideEnabled && targetLoc?.digitaxEnvironment
          ? targetLoc.digitaxEnvironment
          : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
      void digitaxService
        .adjustItemStock(
          {
            item_id: target.digitaxItemId,
            quantity: Math.abs(delta),
            action: delta > 0 ? 'ADD' : 'DEDUCT',
            movement_type: delta > 0 ? '06' : '16',
          },
          {
            businessId: target.businessId || activeBusinessId,
            locationId,
            environment: env,
          }
        )
        .catch(() => {});
    }

    if (isSuperAdmin) {
      logSuperAdminAction(
        target.businessId,
        'stock',
        productId,
        'update',
        `Stock cycle adjustment for "${target.name}" at location ${locationId}: ${oldStock} -> ${newStock} (${reason})`,
        { locationId, stock: oldStock },
        { locationId, stock: newStock, reason }
      );
    }
    logAdminActivity({
      category: 'inventory',
      action: 'adjust_stock',
      description: `Stock count adjustment for "${target.name}" at branch ${locationId}: ${oldStock} -> ${newStock} units (${reason})`,
      recordType: 'stock',
      recordId: productId,
      beforeValue: { locationId, stock: oldStock },
      afterValue: { locationId, stock: newStock, reason },
    });
    showToast(`Stock updated: ${target.name} (${newStock} units)`, 'success');
  };

  const transferStock = (productId: string, fromLocId: string, toLocId: string, quantity: number): boolean => {
    if (!isSuperAdmin && !requireCapability('stockTransfers')) {
      return false;
    }
    const target = allProducts.find((p) => p.id === productId);
    if (!target) return false;

    const fromStock = target.stockByLocation[fromLocId] || 0;
    if (fromStock < quantity) {
      showToast(`Transfer failed: Source location only has ${fromStock} units available.`, 'error');
      return false;
    }

    const toStock = target.stockByLocation[toLocId] || 0;
    const updatedMap = {
      ...target.stockByLocation,
      [fromLocId]: fromStock - quantity,
      [toLocId]: toStock + quantity,
    };

    const updatedTransferProd: Product = {
      ...target,
      stockByLocation: updatedMap,
      isPendingCloudSync: !isOnline,
    };
    const transferRecord = {
      id: `xfer-${Date.now()}`,
      businessId: activeBusinessId,
      timestamp: new Date().toISOString(),
      productId,
      productName: target.name,
      fromLocationId: fromLocId,
      toLocationId: toLocId,
      quantity,
      initiatedBy: currentUser?.name || 'Staff',
      status: 'completed',
    };

    setAllProducts((prev) =>
      prev.map((p) => (p.id === productId ? updatedTransferProd : p))
    );
    void queueMutationToOutbox({
      businessId: target.businessId || activeBusinessId,
      collectionName: 'products',
      docId: productId,
      operation: 'upsert',
      payload: updatedTransferProd,
      label: `Stock transfer ${target.name}`,
    });
    void queueMutationToOutbox({
      businessId: activeBusinessId,
      collectionName: 'stock_transfers',
      docId: transferRecord.id,
      operation: 'upsert',
      payload: transferRecord,
      label: `Transfer ${quantity} × ${target.name}`,
    });

    if (quantity > 0) {
      const fromLoc = locations.find((l) => l.id === fromLocId);
      const toLoc = locations.find((l) => l.id === toLocId);
      const fromName = fromLoc?.name || fromLocId;
      const toName = toLoc?.name || toLocId;
      const xferActorId = currentCashier?.id || currentUser?.id || 'staff';
      const xferActorName = currentCashier?.name || currentUser?.name || 'Staff';
      const xferActorRole = currentCashier?.role || currentUser?.role || 'staff';
      const xferRefCode = transferRecord.id.slice(-8).toUpperCase();
      void enqueueStockMovements([
        buildStockMovementEntry({
          id: `mov-${transferRecord.id}-out`,
          businessId: target.businessId || activeBusinessId,
          productId: target.id,
          productName: target.name,
          sku: target.sku,
          locationId: fromLocId,
          locationName: fromName,
          movementType: 'transfer_out',
          previousQty: fromStock,
          deltaQty: -quantity,
          newQty: fromStock - quantity,
          unitCost: target.buyingPrice ?? null,
          referenceType: 'stock_transfer',
          referenceId: transferRecord.id,
          referenceCode: xferRefCode,
          counterpartyLocationId: toLocId,
          counterpartyLocationName: toName,
          reason: `Transferred to ${toName}`,
          actorId: xferActorId,
          actorName: xferActorName,
          actorRole: xferActorRole,
          occurredAt: transferRecord.timestamp,
        }),
        buildStockMovementEntry({
          id: `mov-${transferRecord.id}-in`,
          businessId: target.businessId || activeBusinessId,
          productId: target.id,
          productName: target.name,
          sku: target.sku,
          locationId: toLocId,
          locationName: toName,
          movementType: 'transfer_in',
          previousQty: toStock,
          deltaQty: quantity,
          newQty: toStock + quantity,
          unitCost: target.buyingPrice ?? null,
          referenceType: 'stock_transfer',
          referenceId: transferRecord.id,
          referenceCode: xferRefCode,
          counterpartyLocationId: fromLocId,
          counterpartyLocationName: fromName,
          reason: `Received from ${fromName}`,
          actorId: xferActorId,
          actorName: xferActorName,
          actorRole: xferActorRole,
          occurredAt: transferRecord.timestamp,
        }),
      ]);
    }

    if (isSuperAdmin) {
      logSuperAdminAction(
        target.businessId,
        'stock',
        productId,
        'update',
        `Inter-branch transfer of ${quantity} units of "${target.name}" from ${fromLocId} to ${toLocId}`,
        { fromLocId, fromStock, toLocId, toStock },
        { fromLocId, fromStock: fromStock - quantity, toLocId, toStock: toStock + quantity }
      );
    }
    showToast(`Transferred ${quantity} units of ${target.name}`, 'success');
    return true;
  };

  const linkProductToSupplier = async (productId: string, supplierId: string | null): Promise<void> => {
    const targetProd = allProducts.find((p) => p.id === productId);
    if (!targetProd) return;

    let suppName: string | undefined = undefined;
    if (supplierId) {
      const supp = allSuppliers.find((s) => s.id === supplierId);
      suppName = supp?.name;
    }

    const updatedProd: Product = {
      ...targetProd,
      supplierId: supplierId || undefined,
      supplierName: suppName,
      isPendingCloudSync: !isOnline,
    };

    setAllProducts((prev) => prev.map((p) => (p.id === productId ? updatedProd : p)));
    void queueMutationToOutbox({
      businessId: targetProd.businessId || activeBusinessId,
      collectionName: 'products',
      docId: productId,
      operation: 'upsert',
      payload: {
        ...updatedProd,
        supplierId: supplierId || null,
        supplierName: suppName || null,
      },
      label: `Link supplier ${targetProd.name}`,
    });

    logAdminActivity({
      category: 'inventory',
      action: 'link_supplier_item',
      description: supplierId
        ? `Linked inventory item "${targetProd.name}" to supplier "${suppName}"`
        : `Unlinked supplier from inventory item "${targetProd.name}"`,
      recordType: 'product',
      recordId: productId,
    });

    soundFx.playSuccess();
    showToast(
      supplierId ? `Linked to ${suppName}` : `Unlinked from supplier`,
      'success'
    );
  };

  // Online / Offline Network Connectivity State
  const [isOnline, setIsOnlineState] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });

  // 10. Multi-Tenant Customers & Store Credit Directory Store (persisted in IndexedDB)
  const [allCustomers, setAllCustomers] = useState<Customer[]>(INITIAL_CUSTOMERS);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    syncNormalizedStoreRecords('customers', allCustomers).catch((err) =>
      console.warn('IndexedDB customers persist notice:', err)
    );
  }, [allCustomers]);

  // Scoped to active business tenant
  const customers = useMemo(() => {
    return allCustomers.filter((c) => c.businessId === activeBusinessId);
  }, [allCustomers, activeBusinessId]);

  // On-demand, session-cached (15-min TTL) customer directory fetcher
  const ON_DEMAND_CACHE_TTL_MS = 15 * 60 * 1000;
  const lastCustomersFetchRef = useRef<Record<string, number>>({});
  const [isCustomersLoading, setIsCustomersLoading] = useState(false);

  const refreshTenantCustomers = useCallback(
    async (force = false) => {
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (!isOnline || !hasSession || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return;
      }
      const lastFetched = lastCustomersFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - lastFetched < ON_DEMAND_CACHE_TTL_MS) {
        return;
      }
      if (!force) {
        const persistedFetchedAt = await getTerminalMeta<number>(
          `customersLastFetched:${activeBusinessId}`
        ).catch(() => null);
        if (
          typeof persistedFetchedAt === 'number' &&
          Date.now() - persistedFetchedAt < ON_DEMAND_CACHE_TTL_MS
        ) {
          lastCustomersFetchRef.current[activeBusinessId] = persistedFetchedAt;
          return;
        }
      }
      setIsCustomersLoading(true);
      try {
        let remoteCustomers: Customer[] = [];
        if (auth.currentUser) {
          remoteCustomers = await getTenantCustomersFromFirestore(activeBusinessId);
        } else if (getStaffTerminalToken()) {
          const pull = await pullStaffSyncViaServer({ includeCustomers: true });
          if (pull.success && pull.businessId === activeBusinessId && Array.isArray(pull.customers)) {
            remoteCustomers = pull.customers;
          }
        }
        const fetchedAt = Date.now();
        lastCustomersFetchRef.current[activeBusinessId] = fetchedAt;
        void setTerminalMeta(`customersLastFetched:${activeBusinessId}`, fetchedAt).catch(() => {});
        if (remoteCustomers && remoteCustomers.length > 0) {
          setAllCustomers((prev) => {
            const others = prev.filter((c) => c.businessId !== activeBusinessId);
            const map = new Map<string, Customer>();
            prev.filter((c) => c.businessId === activeBusinessId).forEach((c) => map.set(c.id, c));
            remoteCustomers.forEach((rc) => map.set(rc.id, rc));
            return [...others, ...Array.from(map.values())];
          });
        }
      } catch (err) {
        console.warn('On-demand customer fetch notice:', err);
      } finally {
        setIsCustomersLoading(false);
      }
    },
    [activeBusinessId, isOnline]
  );

  const mergeCustomersIntoDirectory = useCallback(
    (incoming: Customer[]) => {
      if (!Array.isArray(incoming) || incoming.length === 0 || !activeBusinessId) return;
      const scopedIncoming = incoming.filter(
        (c) => c && c.id && c.businessId === activeBusinessId && !isCustomerAnonymized(c)
      );
      if (scopedIncoming.length === 0) return;

      setAllCustomers((prev) => {
        const others = prev.filter((c) => c.businessId !== activeBusinessId);
        const map = new Map<string, Customer>();
        prev.filter((c) => c.businessId === activeBusinessId).forEach((c) => map.set(c.id, c));
        scopedIncoming.forEach((rc) => {
          const existing = map.get(rc.id);
          map.set(rc.id, {
            ...existing,
            ...rc,
            ...(existing?.ledger && existing.ledger.length > 0 && !rc.ledger ? { ledger: existing.ledger } : {}),
          });
        });
        return [...others, ...Array.from(map.values())];
      });
    },
    [activeBusinessId]
  );

  const searchCustomersInCloud = useCallback(
    async (query: string, signal?: AbortSignal): Promise<ServerCustomerSearchResponse> => {
      const cleanQuery = String(query || '').trim();
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId) || cleanQuery.length < 2) {
        return { ok: true, customers: [], hasMore: false, source: 'firestore' };
      }
      if (!isOnline) {
        return {
          ok: false,
          customers: [],
          hasMore: false,
          networkError: true,
          error: 'Offline — searching saved customers only.',
        };
      }
      if (isFirestoreQuotaCooldownActive()) {
        return {
          ok: false,
          customers: [],
          hasMore: false,
          quotaExhausted: true,
          error: 'Cloud search temporarily paused due to daily quota.',
        };
      }

      const res = await searchCustomersOnServer({
        businessId: activeBusinessId,
        query: cleanQuery,
        limit: 25,
        signal,
      });

      if (res.ok && res.customers.length > 0) {
        mergeCustomersIntoDirectory(res.customers);
      }

      return res;
    },
    [activeBusinessId, isOnline, mergeCustomersIntoDirectory]
  );

  const addCustomer = async (
    data: Omit<Customer, 'id' | 'businessId' | 'totalSpent' | 'visitCount' | 'firstVisitAt' | 'lastVisitAt' | 'createdAt'>
  ): Promise<Customer> => {
    const trimmedName = clampStringField(data.name, 120);
    const trimmedPhone = clampStringField(data.phone, 32);
    if (!trimmedName || !trimmedPhone) {
      throw new Error('Customer name and phone number are required');
    }

    const pinCheck = validateKraPinStrict(data.kraPin, {
      required: false,
      allowPlaceholderInSandbox: false,
    });
    if (!pinCheck.isValid) {
      throw new Error(pinCheck.reason || 'Invalid buyer KRA PIN.');
    }
    if (pinCheck.normalized) {
      const duplicatePin = allCustomers.find(
        (c) =>
          c.businessId === activeBusinessId &&
          !isCustomerAnonymized(c) &&
          c.kraPin?.trim().toUpperCase() === pinCheck.normalized
      );
      if (duplicatePin) {
        throw new Error(`KRA PIN ${pinCheck.normalized} is already linked to customer "${duplicatePin.name}".`);
      }
    }

    const openingBalance = data.storeCreditBalance || 0;
    const nowIso = new Date().toISOString();
    const custId = `cust-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const openingLedgerEntry: CustomerCreditLedgerEntry | null =
      openingBalance !== 0
        ? {
            id: `ledg-${Date.now()}`,
            businessId: activeBusinessId,
            customerId: custId,
            timestamp: nowIso,
            type: openingBalance > 0 ? 'payment_received' : 'sale_credit',
            amount: openingBalance,
            balanceAfter: openingBalance,
            notes: 'Opening store credit balance',
            recordedByCashierId: currentCashier?.id,
            recordedByCashierName: currentCashier?.name,
          }
        : null;
    const newCust: Customer = withNormalizedCustomerSearchFields({
      ...data,
      name: trimmedName,
      phone: trimmedPhone,
      email: clampStringField(data.email, 160),
      address: clampStringField(data.address, 250),
      notes: clampStringField(data.notes, 500),
      kraPin: pinCheck.normalized,
      id: custId,
      businessId: activeBusinessId,
      totalSpent: 0,
      visitCount: 0,
      loyaltyPoints: data.loyaltyPoints || 0,
      storeCreditBalance: openingBalance,
      creditLimit: data.creditLimit || 0,
      isCreditAllowed: data.isCreditAllowed ?? true,
      firstVisitAt: nowIso,
      lastVisitAt: nowIso,
      createdAt: nowIso,
    }) as Customer;
    if (openingLedgerEntry) {
      newCust.ledger = [openingLedgerEntry];
    }

    setAllCustomers((prev) => [newCust, ...prev]);
    void queueMutationToOutbox({
      businessId: activeBusinessId,
      collectionName: 'customers',
      docId: newCust.id,
      operation: 'upsert',
      payload: newCust,
      label: `Customer ${newCust.name}`,
    });
    if (openingLedgerEntry) {
      void queueMutationToOutbox({
        businessId: activeBusinessId,
        collectionName: 'customer_ledger',
        docId: openingLedgerEntry.id,
        operation: 'upsert',
        payload: openingLedgerEntry,
        label: `Opening ledger ${newCust.name}`,
      });
    }

    logAdminActivity({
      category: 'customer',
      action: 'create_customer',
      description: `Created customer profile: ${newCust.name} (${maskPhoneNumber(newCust.phone)})`,
      recordType: 'customer',
      recordId: newCust.id,
      afterValue: newCust,
    });

    soundFx.playSuccess();
    showToast(`Customer "${newCust.name}" added successfully!`, 'success');
    return newCust;
  };

  const updateCustomer = async (id: string, updates: Partial<Customer>): Promise<void> => {
    const target = allCustomers.find((c) => c.id === id);
    if (!target) return;

    if (isCustomerAnonymized(target) && !updates.isAnonymized && (updates.name || updates.phone || updates.email || updates.kraPin)) {
      throw new Error('Anonymized customer records cannot have personal identifiers re-attached under Kenya DPA 2019.');
    }

    let resolvedKraPin = target.kraPin;
    if (updates.kraPin !== undefined) {
      const pinCheck = validateKraPinStrict(updates.kraPin, {
        required: false,
        allowPlaceholderInSandbox: false,
      });
      if (!pinCheck.isValid) {
        throw new Error(pinCheck.reason || 'Invalid buyer KRA PIN.');
      }
      if (pinCheck.normalized) {
        const duplicatePin = allCustomers.find(
          (c) =>
            c.id !== id &&
            c.businessId === (target.businessId || activeBusinessId) &&
            !isCustomerAnonymized(c) &&
            c.kraPin?.trim().toUpperCase() === pinCheck.normalized
        );
        if (duplicatePin) {
          throw new Error(`KRA PIN ${pinCheck.normalized} is already linked to customer "${duplicatePin.name}".`);
        }
      }
      resolvedKraPin = pinCheck.normalized;
    }

    const updatedCust: Customer = {
      ...withNormalizedCustomerSearchFields({
        ...target,
        ...updates,
        name: updates.name !== undefined ? clampStringField(updates.name, 120) || target.name : target.name,
        phone: updates.phone !== undefined ? clampStringField(updates.phone, 32) || target.phone : target.phone,
        email: updates.email !== undefined ? clampStringField(updates.email, 160) : target.email,
        address: updates.address !== undefined ? clampStringField(updates.address, 250) : target.address,
        notes: updates.notes !== undefined ? clampStringField(updates.notes, 500) : target.notes,
        kraPin: resolvedKraPin,
        updatedAt: new Date().toISOString(),
      }),
      ...(target.ledger ? { ledger: target.ledger } : {}),
    } as Customer;

    setAllCustomers((prev) => prev.map((c) => (c.id === id ? updatedCust : c)));

    if (checkoutBridgeRef.current?.getSelectedCustomer()?.id === id) {
      checkoutBridgeRef.current.setSelectedCustomer(updatedCust);
    }

    void queueMutationToOutbox({
      businessId: target.businessId || activeBusinessId,
      collectionName: 'customers',
      docId: id,
      operation: 'upsert',
      payload: updatedCust,
      label: `Customer ${updatedCust.name}`,
    });

    logAdminActivity({
      category: 'customer',
      action: 'update_customer',
      description: `Updated customer profile: ${updatedCust.name}`,
      recordType: 'customer',
      recordId: id,
      beforeValue: target,
      afterValue: updatedCust,
    });

    showToast(`Customer "${updatedCust.name}" updated`, 'success');
  };

  const anonymizeCustomer = async (id: string): Promise<boolean> => {
    const target = allCustomers.find((c) => c.id === id);
    if (!target) return false;
    const targetBizId = target.businessId || activeBusinessId;
    const nowIso = new Date().toISOString();
    const anonymizedPhone = buildAnonymizedPhoneToken(id);

    const anonymizedCust: Customer = {
      ...withNormalizedCustomerSearchFields({
        ...target,
        name: ANONYMIZED_CUSTOMER_NAME,
        phone: anonymizedPhone,
        email: undefined,
        address: undefined,
        notes: 'Personal identifiers scrubbed under Kenya DPA 2019.',
        kraPin: undefined,
        isAnonymized: true,
        anonymizedAt: nowIso,
        anonymizedBy: currentUser?.email || currentUser?.name || 'System Admin',
        updatedAt: nowIso,
      }),
      ...(target.ledger ? { ledger: target.ledger } : {}),
    } as Customer;

    setAllCustomers((prev) => prev.map((c) => (c.id === id ? anonymizedCust : c)));
    if (checkoutBridgeRef.current?.getSelectedCustomer()?.id === id) {
      checkoutBridgeRef.current.setSelectedCustomer(anonymizedCust);
    }

    // Scrub customer personal fields on historical receipts while keeping totals & eTIMS fiscal signatures intact
    const affectedTxs: Transaction[] = [];
    setAllTransactions((prev) =>
      prev.map((tx) => {
        if (tx.businessId === targetBizId && tx.customerId === id) {
          const scrubbedTx: Transaction = {
            ...tx,
            customerName: ANONYMIZED_CUSTOMER_NAME,
            customerPhone: anonymizedPhone,
            refunds: tx.refunds?.map((ref) => ({
              ...ref,
              customerName: ref.customerName ? ANONYMIZED_CUSTOMER_NAME : ref.customerName,
              customerPhone: ref.customerPhone ? anonymizedPhone : ref.customerPhone,
            })),
          };
          affectedTxs.push(scrubbedTx);
          return scrubbedTx;
        }
        return tx;
      })
    );

    void queueMutationToOutbox({
      businessId: targetBizId,
      collectionName: 'customers',
      docId: id,
      operation: 'upsert',
      payload: anonymizedCust,
      label: `Anonymize customer ${id}`,
    });

    affectedTxs.forEach((scrubbedTx) => {
      void queueMutationToOutbox({
        businessId: targetBizId,
        collectionName: 'transactions',
        docId: scrubbedTx.id,
        operation: 'upsert',
        payload: scrubbedTx,
        label: `Scrub PII on receipt ${scrubbedTx.receiptNumber}`,
      });
    });

    if (isOnline && auth.currentUser && targetBizId !== 'biz-demo') {
      auth.currentUser
        .getIdToken()
        .then((idToken) =>
          fetch(resolveApiUrl('/api/privacy/anonymize-customer'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ businessId: targetBizId, customerId: id }),
          })
        )
        .catch(() => {});
    }

    logAdminActivity({
      category: 'customer',
      action: 'anonymize_customer',
      description: `Anonymized customer record ${id} under Kenya DPA 2019 (scrubbed PII across ${affectedTxs.length} historical receipts)`,
      recordType: 'customer',
      recordId: id,
      beforeValue: target,
      afterValue: anonymizedCust,
    });

    showToast('Customer personal data anonymized under Kenya DPA 2019; ledger & tax history preserved.', 'success');
    return true;
  };

  const deleteCustomer = async (id: string): Promise<boolean> => {
    const target = allCustomers.find((c) => c.id === id);
    if (!target) return false;

    const targetBizId = target.businessId || activeBusinessId;
    const hasFinancialHistory =
      (target.visitCount || 0) > 0 ||
      (target.totalSpent || 0) > 0 ||
      (target.ledger?.length || 0) > 0 ||
      allTransactionsRef.current.some((t) => t.businessId === targetBizId && t.customerId === id);

    if (hasFinancialHistory) {
      return anonymizeCustomer(id);
    }

    setAllCustomers((prev) => prev.filter((c) => c.id !== id));

    if (checkoutBridgeRef.current?.getSelectedCustomer()?.id === id) {
      checkoutBridgeRef.current.setSelectedCustomer(null);
    }

    void queueMutationToOutbox({
      businessId: targetBizId,
      collectionName: 'customers',
      docId: id,
      operation: 'delete',
      payload: { id, businessId: targetBizId },
      label: `Delete customer ${target.name}`,
    });

    logAdminActivity({
      category: 'customer',
      action: 'delete_customer',
      description: `Deleted unused customer profile: ${target.name} (${maskPhoneNumber(target.phone)})`,
      recordType: 'customer',
      recordId: id,
      beforeValue: target,
    });

    showToast(`Customer "${target.name}" removed`, 'info');
    return true;
  };

  const adjustCustomerCredit = async (
    customerId: string,
    amountChange: number,
    reason: string,
    referenceId?: string
  ): Promise<void> => {
    if (!isSuperAdmin && !requireCapability('loyaltyAndStoreCredit')) {
      return;
    }
    const cust = allCustomers.find((c) => c.id === customerId);
    if (!cust) return;

    const nowIso = new Date().toISOString();
    const targetBizId = cust.businessId || activeBusinessId;
    const newBalance = Number(((cust.storeCreditBalance || 0) + amountChange).toFixed(2));
    const ledgerEntry: CustomerCreditLedgerEntry = {
      id: `ledg-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      businessId: targetBizId,
      customerId,
      timestamp: nowIso,
      type: amountChange >= 0 ? 'payment_received' : 'adjustment',
      amount: amountChange,
      balanceAfter: newBalance,
      referenceId,
      notes: reason,
      recordedByCashierId: currentCashier?.id,
      recordedByCashierName: currentCashier?.name,
    };

    const updatedCust: Customer = {
      ...cust,
      storeCreditBalance: newBalance,
      ledger: [ledgerEntry, ...(cust.ledger || [])],
      updatedAt: nowIso,
    };

    setAllCustomers((prev) => prev.map((c) => (c.id === customerId ? updatedCust : c)));

    if (checkoutBridgeRef.current?.getSelectedCustomer()?.id === customerId) {
      checkoutBridgeRef.current.setSelectedCustomer(updatedCust);
    }

    void queueMutationToOutbox({
      businessId: targetBizId,
      collectionName: 'customers',
      docId: customerId,
      operation: 'upsert',
      payload: updatedCust,
      scopedFields: {
        storeCreditBalance: newBalance,
        updatedAt: nowIso,
      },
      label: `Credit adjust ${cust.name}`,
    });
    void queueMutationToOutbox({
      businessId: targetBizId,
      collectionName: 'customer_ledger',
      docId: ledgerEntry.id,
      operation: 'upsert',
      payload: ledgerEntry,
      label: `Ledger entry ${cust.name}`,
    });

    logAdminActivity({
      category: 'customer',
      action: 'adjust_credit',
      description: `Adjusted store credit for ${cust.name}: ${amountChange >= 0 ? '+' : ''}${amountChange} (New balance: ${newBalance}) - ${reason}`,
      recordType: 'customer',
      recordId: customerId,
    });

    soundFx.playSuccess();
    showToast(`Updated store credit for ${cust.name}. New balance: ${currentLocation.currency} ${newBalance.toFixed(2)}`, 'success');
  };

  const redeemCustomerLoyaltyPoints = async (customerId: string, pointsToRedeem: number): Promise<boolean> => {
    if (!isSuperAdmin && !requireCapability('loyaltyAndStoreCredit')) {
      return false;
    }
    const cust = allCustomers.find((c) => c.id === customerId);
    if (!cust || (cust.loyaltyPoints || 0) < pointsToRedeem) {
      soundFx.playError();
      showToast('Insufficient loyalty points balance', 'error');
      return false;
    }

    const rate = loyaltySettings.pointsPerCurrencyUnit > 0 ? loyaltySettings.pointsPerCurrencyUnit : 10;
    const cashValue = (pointsToRedeem / rate).toFixed(2);

    const updatedCust: Customer = {
      ...cust,
      loyaltyPoints: (cust.loyaltyPoints || 0) - pointsToRedeem,
      updatedAt: new Date().toISOString(),
    };

    setAllCustomers((prev) => prev.map((c) => (c.id === customerId ? updatedCust : c)));
    if (checkoutBridgeRef.current?.getSelectedCustomer()?.id === customerId) {
      checkoutBridgeRef.current.setSelectedCustomer(updatedCust);
    }

    void queueMutationToOutbox({
      businessId: cust.businessId || activeBusinessId,
      collectionName: 'customers',
      docId: customerId,
      operation: 'upsert',
      payload: updatedCust,
      label: `Loyalty redeem ${cust.name}`,
    });

    soundFx.playSuccess();
    showToast(`Redeemed ${pointsToRedeem} points for ${cust.name} (${currentLocation.currency} ${cashValue} value)`, 'success');
    return true;
  };

  // 10.5 Multi-Tenant Suppliers Management Store (persisted in IndexedDB)
  const [allSuppliers, setAllSuppliers] = useState<Supplier[]>(INITIAL_SUPPLIERS);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    syncNormalizedStoreRecords('suppliers', allSuppliers).catch((err) =>
      console.warn('IndexedDB suppliers persist notice:', err)
    );
  }, [allSuppliers]);

  // Scoped to active business tenant
  const suppliers = useMemo(() => {
    return allSuppliers.filter((s) => s.businessId === activeBusinessId);
  }, [allSuppliers, activeBusinessId]);

  // On-demand, session-cached (15-min TTL) supplier directory fetcher
  const lastSuppliersFetchRef = useRef<Record<string, number>>({});
  const [isSuppliersLoading, setIsSuppliersLoading] = useState(false);

  const refreshTenantSuppliers = useCallback(
    async (force = false) => {
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (!isOnline || !hasSession || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return;
      }
      const lastFetched = lastSuppliersFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - lastFetched < ON_DEMAND_CACHE_TTL_MS) {
        return;
      }
      if (!force) {
        const persistedFetchedAt = await getTerminalMeta<number>(
          `suppliersLastFetched:${activeBusinessId}`
        ).catch(() => null);
        if (
          typeof persistedFetchedAt === 'number' &&
          Date.now() - persistedFetchedAt < ON_DEMAND_CACHE_TTL_MS
        ) {
          lastSuppliersFetchRef.current[activeBusinessId] = persistedFetchedAt;
          return;
        }
      }
      setIsSuppliersLoading(true);
      try {
        let remoteSuppliers: Supplier[] = [];
        if (auth.currentUser) {
          remoteSuppliers = await getTenantSuppliersFromFirestore(activeBusinessId);
        } else if (getStaffTerminalToken()) {
          const pull = await pullStaffSyncViaServer({ includeSuppliers: true });
          if (pull.success && pull.businessId === activeBusinessId && Array.isArray(pull.suppliers)) {
            remoteSuppliers = pull.suppliers;
          }
        }
        const fetchedAt = Date.now();
        lastSuppliersFetchRef.current[activeBusinessId] = fetchedAt;
        void setTerminalMeta(`suppliersLastFetched:${activeBusinessId}`, fetchedAt).catch(() => {});
        if (remoteSuppliers && remoteSuppliers.length > 0) {
          setAllSuppliers((prev) => {
            const others = prev.filter((s) => s.businessId !== activeBusinessId);
            const map = new Map<string, Supplier>();
            prev.filter((s) => s.businessId === activeBusinessId).forEach((s) => map.set(s.id, s));
            remoteSuppliers.forEach((rs) => map.set(rs.id, rs));
            return [...others, ...Array.from(map.values())];
          });
        }
      } catch (err) {
        console.warn('On-demand supplier fetch notice:', err);
      } finally {
        setIsSuppliersLoading(false);
      }
    },
    [activeBusinessId, isOnline]
  );

  const addSupplier = async (
    data: Omit<Supplier, 'id' | 'businessId' | 'createdAt'>
  ): Promise<Supplier> => {
    if (!isSuperAdmin && !requireCapability('suppliers')) {
      throw new Error('Upgrade to Business or Premium to add suppliers and purchase orders.');
    }
    const trimmedName = clampStringField(data.name, 140);
    const trimmedPhone = clampStringField(data.phone, 32);
    if (!trimmedName || !trimmedPhone) {
      throw new Error('Supplier company name and phone number are required');
    }

    const pinCheck = validateKraPinStrict(data.kraPin, {
      required: false,
      allowPlaceholderInSandbox: false,
    });
    if (!pinCheck.isValid) {
      throw new Error(pinCheck.reason || 'Invalid supplier KRA PIN.');
    }

    const newSupp: Supplier = {
      ...data,
      name: trimmedName,
      phone: trimmedPhone,
      contactPerson: clampStringField(data.contactPerson, 120),
      email: clampStringField(data.email, 160),
      address: clampStringField(data.address, 250),
      city: clampStringField(data.city, 80),
      notes: clampStringField(data.notes, 500),
      kraPin: pinCheck.normalized,
      id: `supp-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      businessId: activeBusinessId,
      status: data.status || 'active',
      paymentTerms: data.paymentTerms || 'net_14',
      totalInvoiced: data.totalInvoiced || 0,
      ordersCount: data.ordersCount || 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setAllSuppliers((prev) => [newSupp, ...prev]);
    void queueMutationToOutbox({
      businessId: activeBusinessId,
      collectionName: 'suppliers',
      docId: newSupp.id,
      operation: 'upsert',
      payload: newSupp,
      label: `Supplier ${newSupp.name}`,
    });

    logAdminActivity({
      category: 'inventory',
      action: 'create_supplier',
      description: `Added vendor profile: ${newSupp.name} (${newSupp.category || 'General Supplies'}, Terms: ${newSupp.paymentTerms})`,
      recordType: 'supplier',
      recordId: newSupp.id,
      afterValue: newSupp,
    });

    soundFx.playSuccess();
    showToast(`Supplier "${newSupp.name}" added successfully!`, 'success');
    return newSupp;
  };

  const updateSupplier = async (id: string, updates: Partial<Supplier>): Promise<void> => {
    const target = allSuppliers.find((s) => s.id === id);
    if (!target) return;

    let resolvedKraPin = target.kraPin;
    if (updates.kraPin !== undefined) {
      const pinCheck = validateKraPinStrict(updates.kraPin, {
        required: false,
        allowPlaceholderInSandbox: false,
      });
      if (!pinCheck.isValid) {
        throw new Error(pinCheck.reason || 'Invalid supplier KRA PIN.');
      }
      resolvedKraPin = pinCheck.normalized;
    }

    const updatedSupp: Supplier = {
      ...target,
      ...updates,
      name: updates.name !== undefined ? clampStringField(updates.name, 140) || target.name : target.name,
      phone: updates.phone !== undefined ? clampStringField(updates.phone, 32) || target.phone : target.phone,
      contactPerson: updates.contactPerson !== undefined ? clampStringField(updates.contactPerson, 120) : target.contactPerson,
      email: updates.email !== undefined ? clampStringField(updates.email, 160) : target.email,
      address: updates.address !== undefined ? clampStringField(updates.address, 250) : target.address,
      city: updates.city !== undefined ? clampStringField(updates.city, 80) : target.city,
      notes: updates.notes !== undefined ? clampStringField(updates.notes, 500) : target.notes,
      kraPin: resolvedKraPin,
      updatedAt: new Date().toISOString(),
    };

    setAllSuppliers((prev) => prev.map((s) => (s.id === id ? updatedSupp : s)));

    // If name changed, synchronize supplierName on all linked products
    if (updates.name && updates.name !== target.name) {
      const newName = updates.name;
      const renamedLinked = allProducts
        .filter((p) => p.supplierId === id)
        .map((p) => ({ ...p, supplierName: newName, isPendingCloudSync: !isOnline }));
      setAllProducts((prev) =>
        prev.map((p) => (p.supplierId === id ? { ...p, supplierName: newName, isPendingCloudSync: !isOnline } : p))
      );
      renamedLinked.forEach((p) => {
        void queueMutationToOutbox({
          businessId: p.businessId || activeBusinessId,
          collectionName: 'products',
          docId: p.id,
          operation: 'upsert',
          payload: p,
          label: `Supplier rename ${p.name}`,
        });
      });
    }

    void queueMutationToOutbox({
      businessId: target.businessId || activeBusinessId,
      collectionName: 'suppliers',
      docId: id,
      operation: 'upsert',
      payload: updatedSupp,
      label: `Supplier ${updatedSupp.name}`,
    });

    logAdminActivity({
      category: 'inventory',
      action: 'update_supplier',
      description: `Updated supplier profile: ${updatedSupp.name}`,
      recordType: 'supplier',
      recordId: id,
      beforeValue: target,
      afterValue: updatedSupp,
    });

    showToast(`Supplier "${updatedSupp.name}" updated`, 'success');
  };

  const bulkAddSuppliers = async (
    items: Array<Omit<Supplier, 'id' | 'businessId' | 'createdAt'>>
  ): Promise<number> => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    if (!isSuperAdmin && !requireCapability('suppliers')) {
      throw new Error('Upgrade to Business or Premium to import suppliers.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const createdSuppliers: Supplier[] = items
      .filter((item) => item.name?.trim() && item.phone?.trim())
      .map((item, idx) => ({
        ...item,
        name: item.name.trim(),
        phone: item.phone.trim(),
        id: `supp-${nowMs}-${idx}-${Math.floor(100 + Math.random() * 900)}`,
        businessId: activeBusinessId,
        status: item.status || 'active',
        paymentTerms: item.paymentTerms || 'net_14',
        totalInvoiced: item.totalInvoiced || 0,
        ordersCount: item.ordersCount || 0,
        createdAt: nowIso,
        updatedAt: nowIso,
        isPendingCloudSync: !isOnline,
      }));

    if (createdSuppliers.length === 0) return 0;

    setAllSuppliers((prev) => [...createdSuppliers, ...prev]);

    const entries = createdSuppliers.map((s) =>
      buildOutboxEntry({
        businessId: activeBusinessId,
        collectionName: 'suppliers',
        docId: s.id,
        operation: 'upsert',
        payload: s,
        label: `Import supplier ${s.name}`,
      })
    );
    setOutboxItems((prev) => {
      const entryIds = new Set(entries.map((e) => e.id));
      return [...entries, ...prev.filter((o) => !entryIds.has(o.id))];
    });
    void enqueueOutboxMutations(entries);

    logAdminActivity({
      category: 'inventory',
      action: 'bulk_create_suppliers',
      description: `Imported ${createdSuppliers.length} supplier${createdSuppliers.length === 1 ? '' : 's'} via CSV`,
      recordType: 'supplier',
      recordId: activeBusinessId,
    });

    soundFx.playSuccess();
    showToast(
      `Imported ${createdSuppliers.length} supplier${createdSuppliers.length === 1 ? '' : 's'}`,
      'success'
    );
    return createdSuppliers.length;
  };

  const bulkUpdateSuppliers = async (
    items: Array<{ id: string; updates: Partial<Supplier> }>,
    summaryLabel?: string
  ): Promise<number> => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const updateMap = new Map(items.map((item) => [item.id, item.updates]));
    const nowIso = new Date().toISOString();
    const updatedRecords: Supplier[] = [];

    setAllSuppliers((prev) =>
      prev.map((s) => {
        const patch = updateMap.get(s.id);
        if (!patch) return s;
        const merged: Supplier = {
          ...s,
          ...patch,
          updatedAt: nowIso,
          isPendingCloudSync: !isOnline,
        };
        updatedRecords.push(merged);
        return merged;
      })
    );

    if (updatedRecords.length === 0) return 0;

    const entries = updatedRecords.map((s) =>
      buildOutboxEntry({
        businessId: s.businessId || activeBusinessId,
        collectionName: 'suppliers',
        docId: s.id,
        operation: 'upsert',
        payload: s,
        label: `Update supplier ${s.name}`,
      })
    );
    setOutboxItems((prev) => {
      const entryIds = new Set(entries.map((e) => e.id));
      return [...entries, ...prev.filter((o) => !entryIds.has(o.id))];
    });
    void enqueueOutboxMutations(entries);

    logAdminActivity({
      category: 'inventory',
      action: 'bulk_update_suppliers',
      description:
        summaryLabel ||
        `Updated ${updatedRecords.length} supplier${updatedRecords.length === 1 ? '' : 's'} via CSV`,
      recordType: 'supplier',
      recordId: activeBusinessId,
    });

    showToast(
      summaryLabel ||
        `Updated ${updatedRecords.length} supplier${updatedRecords.length === 1 ? '' : 's'}`,
      'success'
    );
    return updatedRecords.length;
  };

  const deleteSupplier = async (id: string): Promise<boolean> => {
    const target = allSuppliers.find((s) => s.id === id);
    if (!target) return false;

    // Check if products are linked
    const linkedCount = allProducts.filter((p) => p.supplierId === id && p.businessId === activeBusinessId).length;

    setAllSuppliers((prev) => prev.filter((s) => s.id !== id));

    // Unlink products
    if (linkedCount > 0) {
      const unlinkedProds = allProducts
        .filter((p) => p.supplierId === id && p.businessId === activeBusinessId)
        .map((p) => ({ ...p, supplierId: null as any, supplierName: null as any, isPendingCloudSync: !isOnline }));
      setAllProducts((prev) =>
        prev.map((p) => (p.supplierId === id ? { ...p, supplierId: undefined, supplierName: undefined } : p))
      );
      unlinkedProds.forEach((p) => {
        void queueMutationToOutbox({
          businessId: p.businessId || activeBusinessId,
          collectionName: 'products',
          docId: p.id,
          operation: 'upsert',
          payload: p,
          label: `Unlink supplier ${p.name}`,
        });
      });
    }

    void queueMutationToOutbox({
      businessId: target.businessId || activeBusinessId,
      collectionName: 'suppliers',
      docId: id,
      operation: 'delete',
      payload: { id, businessId: target.businessId || activeBusinessId },
      label: `Delete supplier ${target.name}`,
    });

    logAdminActivity({
      category: 'inventory',
      action: 'delete_supplier',
      description: `Deleted supplier profile: ${target.name} (${linkedCount} linked products unlinked)`,
      recordType: 'supplier',
      recordId: id,
      beforeValue: target,
    });

    showToast(`Supplier "${target.name}" removed`, 'info');
    return true;
  };

  // 10.6 Deeper Retail Operations Store (POs, GRNs, Stocktake Audits, Shift Summary Dispatches)
  const DEMO_RETAIL_OPS_KEY = 'sokopos_demo_retail_ops_v1';
  const loadDemoRetailOps = () => {
    try {
      const raw = localStorage.getItem(DEMO_RETAIL_OPS_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as {
        purchaseOrders?: PurchaseOrder[];
        goodsReceivedNotes?: GoodsReceivedNote[];
        stocktakeAudits?: StocktakeAudit[];
        shiftSummaryDispatches?: ShiftSummaryDispatch[];
      };
    } catch {
      return null;
    }
  };
  const initialDemoOps = useMemo(() => loadDemoRetailOps(), []);
  const [allPurchaseOrders, setAllPurchaseOrders] = useState<PurchaseOrder[]>(
    () => (Array.isArray(initialDemoOps?.purchaseOrders) ? initialDemoOps!.purchaseOrders : [])
  );
  const [allGoodsReceivedNotes, setAllGoodsReceivedNotes] = useState<GoodsReceivedNote[]>(
    () => (Array.isArray(initialDemoOps?.goodsReceivedNotes) ? initialDemoOps!.goodsReceivedNotes : [])
  );
  const [allStocktakeAudits, setAllStocktakeAudits] = useState<StocktakeAudit[]>(
    () => (Array.isArray(initialDemoOps?.stocktakeAudits) ? initialDemoOps!.stocktakeAudits : [])
  );
  const [allShiftSummaryDispatches, setAllShiftSummaryDispatches] = useState<ShiftSummaryDispatch[]>(
    () => (Array.isArray(initialDemoOps?.shiftSummaryDispatches) ? initialDemoOps!.shiftSummaryDispatches : [])
  );
  const DEMO_BATCHES_KEY = 'sokopos_demo_inventory_batches_v1';
  const [allInventoryBatches, setAllInventoryBatches] = useState<InventoryBatch[]>(() => {
    try {
      const raw = localStorage.getItem(DEMO_BATCHES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as InventoryBatch[];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [isBatchesLoading, setIsBatchesLoading] = useState(false);
  const lastBatchesFetchRef = useRef<Record<string, number>>({});
  const [isRetailOpsLoading, setIsRetailOpsLoading] = useState(false);

  useEffect(() => {
    try {
      const demoBatches = allInventoryBatches.filter((x) => isDemoBusinessId(x.businessId));
      localStorage.setItem(DEMO_BATCHES_KEY, JSON.stringify(demoBatches));
    } catch {
      // ignore
    }
  }, [allInventoryBatches]);

  useEffect(() => {
    try {
      const demoPayload = {
        purchaseOrders: allPurchaseOrders.filter((x) => isDemoBusinessId(x.businessId)),
        goodsReceivedNotes: allGoodsReceivedNotes.filter((x) => isDemoBusinessId(x.businessId)),
        stocktakeAudits: allStocktakeAudits.filter((x) => isDemoBusinessId(x.businessId)),
        shiftSummaryDispatches: allShiftSummaryDispatches.filter((x) => isDemoBusinessId(x.businessId)),
      };
      localStorage.setItem(DEMO_RETAIL_OPS_KEY, JSON.stringify(demoPayload));
    } catch {
      // Ignore storage quota errors in demo mode
    }
  }, [allPurchaseOrders, allGoodsReceivedNotes, allStocktakeAudits, allShiftSummaryDispatches]);

  const purchaseOrders = useMemo(
    () =>
      allPurchaseOrders
        .filter((po) => po.businessId === activeBusinessId)
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))),
    [allPurchaseOrders, activeBusinessId]
  );
  const goodsReceivedNotes = useMemo(
    () =>
      allGoodsReceivedNotes
        .filter((grn) => grn.businessId === activeBusinessId)
        .sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || ''))),
    [allGoodsReceivedNotes, activeBusinessId]
  );
  const stocktakeAudits = useMemo(
    () =>
      allStocktakeAudits
        .filter((a) => a.businessId === activeBusinessId)
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))),
    [allStocktakeAudits, activeBusinessId]
  );
  const shiftSummaryDispatches = useMemo(
    () =>
      allShiftSummaryDispatches
        .filter((d) => d.businessId === activeBusinessId)
        .sort((a, b) => String(b.dispatchedAt || '').localeCompare(String(a.dispatchedAt || ''))),
    [allShiftSummaryDispatches, activeBusinessId]
  );
  const inventoryBatches = useMemo(
    () =>
      allInventoryBatches
        .filter((b) => b.businessId === activeBusinessId)
        .sort((a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || ''))),
    [allInventoryBatches, activeBusinessId]
  );

  // 11. Multi-Tenant Transactions Store (persisted in IndexedDB)
  const [allTransactions, setAllTransactions] = useState<Transaction[]>(INITIAL_TRANSACTIONS);
  const allTransactionsRef = useRef<Transaction[]>(allTransactions);
  allTransactionsRef.current = allTransactions;

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    syncNormalizedStoreRecords('transactions', allTransactions).catch((err) =>
      console.warn('IndexedDB transactions persist notice:', err)
    );
  }, [allTransactions]);

  // Strict Data-Access Layer Scoping:
  // Transactions are scoped strictly to the active business tenant.
  const transactions = useMemo(() => {
    return allTransactions.filter((tx) => tx.businessId === activeBusinessId);
  }, [allTransactions, activeBusinessId]);

  const etimsAttentionStats = useMemo(() => {
    const isDemo = Boolean(currentUser?.isDemoSession || isDemoBusinessId(activeBusinessId));
    const relayEnabled = isEtimsRelayEnabled(
      currentBusiness?.taxSettings,
      currentBusiness,
      pricingTiers
    );
    if (isDemo || !relayEnabled) {
      return { failedCount: 0, pendingCount: 0, waitingSaleCount: 0, totalAttention: 0 };
    }
    let failedCount = 0;
    let pendingCount = 0;
    let waitingSaleCount = 0;
    for (const tx of transactions) {
      const saleStatus = tx.etimsData?.status;
      if (saleStatus === 'FAILED') {
        failedCount += 1;
      } else if (saleStatus === 'PENDING') {
        pendingCount += 1;
      }
      const parentSaleReady = Boolean(
        tx.etimsData?.saleId || tx.etimsData?.cuInvoiceNumber !== undefined || saleStatus === 'COMPLETED'
      );
      if (Array.isArray(tx.refunds)) {
        for (const refund of tx.refunds) {
          const cnStatus = refund.etimsCreditNote?.status;
          if (!cnStatus || cnStatus === 'COMPLETED') continue;
          if (!parentSaleReady) {
            waitingSaleCount += 1;
          } else if (cnStatus === 'FAILED') {
            failedCount += 1;
          } else if (cnStatus === 'PENDING') {
            pendingCount += 1;
          }
        }
      }
    }
    return {
      failedCount,
      pendingCount,
      waitingSaleCount,
      totalAttention: failedCount + pendingCount + waitingSaleCount,
    };
  }, [transactions, activeBusinessId, currentUser?.isDemoSession, currentBusiness?.taxSettings]);

  const skuKraAuditStats = useMemo(() => {
    const isDemo = Boolean(currentUser?.isDemoSession || isDemoBusinessId(activeBusinessId));
    const relayEnabled = isEtimsRelayEnabled(
      currentBusiness?.taxSettings,
      currentBusiness,
      pricingTiers
    );
    if (isDemo || !relayEnabled) {
      return {
        totalSkus: 0,
        validCount: 0,
        missingCount: 0,
        invalidCount: 0,
        legacyCount: 0,
        needsAttentionCount: 0,
        readinessPct: 100,
      };
    }
    const r = auditCatalogKraCodes(products, currentBusiness?.taxSettings, currentLocation?.id);
    return {
      totalSkus: r.totalSkus,
      validCount: r.validCount,
      missingCount: r.missingCount,
      invalidCount: r.invalidCount,
      legacyCount: r.legacyCount,
      needsAttentionCount: r.needsAttentionCount,
      readinessPct: r.readinessPct,
    };
  }, [products, activeBusinessId, currentUser?.isDemoSession, currentBusiness?.taxSettings, currentLocation?.id]);

  // 11. Multi-Tenant Sync Logs Store (persisted in IndexedDB)
  const [allSyncLogs, setAllSyncLogs] = useState<SyncLogEvent[]>(INITIAL_SYNC_LOGS);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('sync_logs', allSyncLogs.slice(0, 400)).catch((err) =>
      console.warn('IndexedDB sync logs persist notice:', err)
    );
  }, [allSyncLogs]);

  const syncLogs = useMemo(() => {
    return allSyncLogs.filter((l) => l.businessId === activeBusinessId);
  }, [allSyncLogs, activeBusinessId]);

  // 11.5 Multi-Tenant Shift Sessions Store (persisted in IndexedDB)
  const [allShifts, setAllShifts] = useState<ShiftSession[]>(INITIAL_SHIFTS);

  useEffect(() => {
    if (!isIdbHydratedRef.current || !currentUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
      return;
    }
    if (hydratedShiftsBizIdRef.current !== activeBusinessId) {
      return;
    }
    syncShiftsForBusiness(
      activeBusinessId,
      allShifts.filter((s) => s.businessId === activeBusinessId)
    ).catch((err) => console.warn('IndexedDB shifts persist notice:', err));
  }, [allShifts, activeBusinessId, currentUser]);

  // Restore persisted shifts whenever an authenticated tenant session becomes active
  useEffect(() => {
    if (!hasAuthenticatedUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
      return;
    }
    if (hydratedShiftsBizIdRef.current === activeBusinessId) {
      return;
    }
    let cancelled = false;
    getPersistedShiftsForBusiness<ShiftSession>(activeBusinessId)
      .then((saved) => {
        if (cancelled) return;
        if (saved.length > 0) {
          setAllShifts((prev) => {
            const existingOther = prev.filter((s) => s.businessId !== activeBusinessId);
            const currentBizMap = new Map<string, ShiftSession>();
            saved.forEach((s) => currentBizMap.set(s.id, s));
            prev
              .filter((s) => s.businessId === activeBusinessId)
              .forEach((s) => {
                if (!currentBizMap.has(s.id)) currentBizMap.set(s.id, s);
              });
            return [...Array.from(currentBizMap.values()), ...existingOther];
          });
        }
        hydratedShiftsBizIdRef.current = activeBusinessId;
      })
      .catch((err) => {
        console.warn('IndexedDB shifts hydrate notice:', err);
        if (!cancelled) {
          hydratedShiftsBizIdRef.current = activeBusinessId;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasAuthenticatedUser, activeBusinessId]);

  const flushingShiftIdsRef = useRef<Set<string>>(new Set());
  const failedShiftSyncKeysRef = useRef<Map<string, string>>(new Map());
  const [remoteShiftsReadyBizId, setRemoteShiftsReadyBizId] = useState<string | null>(null);

  const pushShiftToCloud = useCallback((shift: ShiftSession) => {
    if (!shift?.id || !shift.businessId || isDemoBusinessId(shift.businessId)) return;
    const versionKey = String(shift.updatedAt || '');
    failedShiftSyncKeysRef.current.delete(shift.id);
    void saveShiftToFirestoreDetailed(shift).then((result) => {
      if (result.remoteShift) {
        setAllShifts((prev) =>
          prev.map((s) => (s.id === shift.id ? result.remoteShift! : s))
        );
        return;
      }
      if (result.synced) {
        if (!shift.isPendingCloudSync) return;
        setAllShifts((prev) =>
          prev.map((s) =>
            s.id === shift.id && s.updatedAt === shift.updatedAt && s.isPendingCloudSync
              ? { ...s, isPendingCloudSync: false }
              : s
          )
        );
        return;
      }
      if (result.reason === 'permission_denied') {
        failedShiftSyncKeysRef.current.set(shift.id, versionKey);
      }
    });
  }, []);

  // Real-time Firestore subscription to sync live, interrupted, and closed shifts across devices
  useEffect(() => {
    if (
      !hasAuthenticatedUser ||
      !firebaseUser ||
      !activeBusinessId ||
      isDemoBusinessId(activeBusinessId) ||
      !isOnline
    ) {
      setRemoteShiftsReadyBizId(null);
      return;
    }

    setRemoteShiftsReadyBizId(null);
    failedShiftSyncKeysRef.current.clear();

    const unsubscribe = subscribeToTenantShifts(activeBusinessId, (remoteShifts) => {
      setAllShifts((prev) => {
        const otherBiz = prev.filter((s) => s.businessId !== activeBusinessId);
        const localBiz = prev.filter((s) => s.businessId === activeBusinessId);
        const merged = mergeShiftLists(localBiz, remoteShifts);
        return [...merged, ...otherBiz];
      });
      setRemoteShiftsReadyBizId(activeBusinessId);
    });

    return () => {
      unsubscribe();
    };
  }, [hasAuthenticatedUser, firebaseUser, activeBusinessId, isOnline]);

  // Flush locally pending shifts (opened, dropped, expensed, interrupted, or closed offline) once online
  useEffect(() => {
    if (
      !hasAuthenticatedUser ||
      !firebaseUser ||
      !activeBusinessId ||
      isDemoBusinessId(activeBusinessId) ||
      !isOnline ||
      hydratedShiftsBizIdRef.current !== activeBusinessId ||
      remoteShiftsReadyBizId !== activeBusinessId
    ) {
      return;
    }

    const pending = allShifts.filter((s) => {
      if (s.businessId !== activeBusinessId || !s.isPendingCloudSync) return false;
      if (flushingShiftIdsRef.current.has(s.id)) return false;
      const failedVersion = failedShiftSyncKeysRef.current.get(s.id);
      if (failedVersion !== undefined && failedVersion === String(s.updatedAt || '')) {
        return false;
      }
      return true;
    });
    if (pending.length === 0) return;

    pending.forEach((shift) => {
      const versionKey = String(shift.updatedAt || '');
      flushingShiftIdsRef.current.add(shift.id);
      void saveShiftToFirestoreDetailed(shift)
        .then((result) => {
          if (result.remoteShift) {
            failedShiftSyncKeysRef.current.delete(shift.id);
            setAllShifts((prev) =>
              prev.map((s) => (s.id === shift.id ? result.remoteShift! : s))
            );
          } else if (result.synced) {
            failedShiftSyncKeysRef.current.delete(shift.id);
            setAllShifts((prev) =>
              prev.map((s) =>
                s.id === shift.id && s.updatedAt === shift.updatedAt
                  ? { ...s, isPendingCloudSync: false }
                  : s
              )
            );
          } else if (result.reason === 'permission_denied') {
            failedShiftSyncKeysRef.current.set(shift.id, versionKey);
          }
        })
        .finally(() => {
          flushingShiftIdsRef.current.delete(shift.id);
        });
    });
  }, [hasAuthenticatedUser, firebaseUser, activeBusinessId, isOnline, allShifts, remoteShiftsReadyBizId]);

  const syncPendingShiftsNow = useCallback(async (): Promise<number> => {
    if (!hasAuthenticatedUser || !firebaseUser || !activeBusinessId || isDemoBusinessId(activeBusinessId) || !isOnline) {
      return 0;
    }
    const pending = allShifts.filter(
      (s) => s.businessId === activeBusinessId && Boolean(s.isPendingCloudSync)
    );
    if (pending.length === 0) return 0;

    let syncedCount = 0;
    const syncedMap = new Map<string, string | undefined>();
    const remoteOverrides = new Map<string, ShiftSession>();
    await Promise.all(
      pending.map(async (shift) => {
        failedShiftSyncKeysRef.current.delete(shift.id);
        const result = await saveShiftToFirestoreDetailed(shift);
        if (result.remoteShift) {
          syncedCount += 1;
          remoteOverrides.set(shift.id, result.remoteShift);
        } else if (result.synced) {
          syncedCount += 1;
          syncedMap.set(shift.id, shift.updatedAt);
        } else if (result.reason === 'permission_denied') {
          failedShiftSyncKeysRef.current.set(shift.id, String(shift.updatedAt || ''));
        }
      })
    );

    if (syncedMap.size > 0 || remoteOverrides.size > 0) {
      setAllShifts((prev) =>
        prev.map((s) => {
          const override = remoteOverrides.get(s.id);
          if (override) return override;
          if (syncedMap.has(s.id) && s.updatedAt === syncedMap.get(s.id)) {
            return { ...s, isPendingCloudSync: false };
          }
          return s;
        })
      );
    }
    return syncedCount;
  }, [hasAuthenticatedUser, firebaseUser, activeBusinessId, isOnline, allShifts]);

  // Scoped strictly to current business tenant
  const shiftHistory = useMemo(() => {
    return allShifts.filter((s) => s.businessId === activeBusinessId);
  }, [allShifts, activeBusinessId]);

  // 11.75 Executive Business Intelligence Suite (30d live Firestore + >30d R2 Annual Archives)
  const getBiLiveCutoffDateKey = () =>
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [allAnalyticsRollups, setAllAnalyticsRollups] = useState<AnalyticsDailyRollup[]>([]);
  const [allAnalyticsTargets, setAllAnalyticsTargets] = useState<AnalyticsTarget[]>([]);
  const [allAnalyticsSavedViews, setAllAnalyticsSavedViews] = useState<AnalyticsSavedView[]>([]);
  const [isBiSyncing, setIsBiSyncing] = useState(false);
  const [isBiDataLoading, setIsBiDataLoading] = useState(false);
  const [biLastSyncedAt, setBiLastSyncedAt] = useState<string | null>(null);
  const [biR2ConfiguredByBiz, setBiR2ConfiguredByBiz] = useState<Record<string, boolean>>({});
  const lastBiFetchRef = useRef<Record<string, number>>({});
  const firestoreKnownRollupIdsRef = useRef<Record<string, Map<string, string>>>({});

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('bi_rollups', allAnalyticsRollups.slice(0, 6000)).catch((err) =>
      console.warn('IndexedDB BI rollups persist notice:', err)
    );
  }, [allAnalyticsRollups]);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('bi_targets', allAnalyticsTargets).catch((err) =>
      console.warn('IndexedDB BI targets persist notice:', err)
    );
  }, [allAnalyticsTargets]);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('bi_saved_views', allAnalyticsSavedViews).catch((err) =>
      console.warn('IndexedDB BI views persist notice:', err)
    );
  }, [allAnalyticsSavedViews]);

  const analyticsRollups = useMemo(
    () => allAnalyticsRollups.filter((r) => r.businessId === activeBusinessId),
    [allAnalyticsRollups, activeBusinessId]
  );

  const biArchiveStats = useMemo(() => {
    const cutoff30d = getBiLiveCutoffDateKey();
    let liveCount = 0;
    let archivedCount = 0;
    const yearsSet = new Set<string>();
    for (const r of analyticsRollups) {
      if (!r?.dateKey) continue;
      if (r.dateKey >= cutoff30d) {
        liveCount += 1;
      } else {
        archivedCount += 1;
        if (/^\d{4}/.test(r.dateKey)) {
          yearsSet.add(r.dateKey.slice(0, 4));
        }
      }
    }
    return {
      liveCount,
      archivedCount,
      years: Array.from(yearsSet).sort((a, b) => b.localeCompare(a)),
      r2Configured: biR2ConfiguredByBiz[activeBusinessId] ?? true,
    };
  }, [analyticsRollups, biR2ConfiguredByBiz, activeBusinessId]);

  const analyticsTargets = useMemo(
    () => allAnalyticsTargets.filter((t) => t.businessId === activeBusinessId),
    [allAnalyticsTargets, activeBusinessId]
  );
  const analyticsSavedViews = useMemo(
    () =>
      allAnalyticsSavedViews
        .filter((v) => v.businessId === activeBusinessId)
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || (b.updatedAt || '').localeCompare(a.updatedAt || '')),
    [allAnalyticsSavedViews, activeBusinessId]
  );

  const compactHistoricalRollupsAndPruneFirestore = useCallback(
    async (
      businessId: string,
      olderRollups: AnalyticsDailyRollup[],
      options?: { deleteAllCompactedIds?: boolean }
    ): Promise<{
      ok: boolean;
      compactedCount: number;
      deletedFromFirestore: number;
      yearsUpdated: string[];
      error?: string;
    }> => {
      if (
        !businessId ||
        isDemoBusinessId(businessId) ||
        olderRollups.length === 0 ||
        !isOnline ||
        !auth.currentUser
      ) {
        return { ok: false, compactedCount: 0, deletedFromFirestore: 0, yearsUpdated: [] };
      }

      const res = await compactTenantBiRollupsToR2(businessId, olderRollups);
      if (!res.ok) {
        return {
          ok: false,
          compactedCount: 0,
          deletedFromFirestore: 0,
          yearsUpdated: [],
          error: res.error,
        };
      }

      setBiR2ConfiguredByBiz((prev) => ({ ...prev, [businessId]: true }));

      const knownMap = firestoreKnownRollupIdsRef.current[businessId];
      const idsToDelete = options?.deleteAllCompactedIds
        ? res.compactedIds
        : res.compactedIds.filter((id) => knownMap?.has(id));

      let deletedFromFirestore = 0;
      if (idsToDelete.length > 0 && !isFirestoreQuotaCooldownActive()) {
        deletedFromFirestore = await deleteAnalyticsDailyRollupsBatch(businessId, idsToDelete).catch(
          () => 0
        );
        if (knownMap && deletedFromFirestore > 0) {
          idsToDelete.forEach((id) => knownMap.delete(id));
        }
      }

      return {
        ok: true,
        compactedCount: res.compactedIds.length,
        deletedFromFirestore,
        yearsUpdated: res.yearsUpdated,
      };
    },
    [isOnline]
  );

  const syncAnalyticsRollups = useCallback(
    async (silent = false): Promise<number> => {
      if (!activeBusinessId) return 0;
      setIsBiSyncing(true);
      try {
        const computed = buildDailyRollupsFromData({
          businessId: activeBusinessId,
          transactions: allTransactions.filter((t) => t.businessId === activeBusinessId),
          products: allProducts.filter((p) => p.businessId === activeBusinessId),
          shifts: allShifts.filter((s) => s.businessId === activeBusinessId),
          locations: allLocations.filter((l) => l.businessId === activeBusinessId),
        });

        setAllAnalyticsRollups((prev) => {
          const otherTenants = prev.filter((r) => r.businessId !== activeBusinessId);
          const map = new Map<string, AnalyticsDailyRollup>();
          prev
            .filter((r) => r.businessId === activeBusinessId)
            .forEach((r) => map.set(r.id, r));
          computed.forEach((r) => map.set(r.id, r));
          return [...Array.from(map.values()), ...otherTenants];
        });

        const nowIso = new Date().toISOString();
        setBiLastSyncedAt(nowIso);

        const cutoff30d = getBiLiveCutoffDateKey();
        const liveComputed = computed.filter((r) => r.dateKey >= cutoff30d);
        const olderComputed = computed.filter((r) => r.dateKey < cutoff30d);

        const enqueueRollupOutbox = (rows: AnalyticsDailyRollup[]) => {
          if (isDemoBusinessId(activeBusinessId) || rows.length === 0) return;
          const entries = rows.map((r) =>
            buildOutboxEntry({
              businessId: activeBusinessId,
              collectionName: 'analytics_daily_rollups',
              docId: r.id,
              operation: 'upsert',
              payload: r,
              label: `BI rollup ${r.dateKey}`,
            })
          );
          setOutboxItems((prev) => {
            const ids = new Set(entries.map((e) => e.id));
            return [...entries, ...prev.filter((o) => !ids.has(o.id))];
          });
          void enqueueOutboxMutations(entries);
        };

        let r2Compacted = 0;
        if (
          olderComputed.length > 0 &&
          isOnline &&
          auth.currentUser &&
          !isDemoBusinessId(activeBusinessId)
        ) {
          const compactRes = await compactHistoricalRollupsAndPruneFirestore(
            activeBusinessId,
            olderComputed
          );
          r2Compacted = compactRes.compactedCount;
        }

        if (
          isOnline &&
          auth.currentUser &&
          !isFirestoreQuotaCooldownActive() &&
          !isDemoBusinessId(activeBusinessId) &&
          liveComputed.length > 0
        ) {
          try {
            const committed = await upsertAnalyticsDailyRollupsBatch(liveComputed);
            if (!firestoreKnownRollupIdsRef.current[activeBusinessId]) {
              firestoreKnownRollupIdsRef.current[activeBusinessId] = new Map();
            }
            liveComputed.forEach((r) =>
              firestoreKnownRollupIdsRef.current[activeBusinessId].set(r.id, r.dateKey)
            );
            if (!silent) {
              showToast(
                r2Compacted > 0
                  ? `Synced ${committed} recent BI day(s) & archived ${r2Compacted} historical day(s) to R2.`
                  : `Synced ${committed} daily BI rollup snapshot${committed === 1 ? '' : 's'} (30d live window).`,
                'success'
              );
            }
            return committed + r2Compacted;
          } catch (batchErr) {
            enqueueRollupOutbox(liveComputed);
            throw batchErr;
          }
        }

        enqueueRollupOutbox(liveComputed);
        if (!silent) {
          showToast(
            `Computed ${liveComputed.length} recent BI snapshot${liveComputed.length === 1 ? '' : 's'} locally${r2Compacted > 0 ? ` & archived ${r2Compacted} historical day(s) to R2` : ''}.`,
            'info'
          );
        }
        return liveComputed.length + r2Compacted;
      } catch (err) {
        console.warn('BI rollup synchronization notice:', err);
        if (!silent) {
          showToast('Queued daily BI rollups locally; will sync when ready.', 'warning');
        }
        return 0;
      } finally {
        setIsBiSyncing(false);
      }
    },
    [
      activeBusinessId,
      allTransactions,
      allProducts,
      allShifts,
      allLocations,
      isOnline,
      showToast,
      compactHistoricalRollupsAndPruneFirestore,
    ]
  );

  const compactBiArchivesNow = useCallback(async (): Promise<{
    compactedCount: number;
    deletedFromFirestore: number;
    yearsUpdated: string[];
    error?: string;
  }> => {
    if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) {
      return { compactedCount: 0, deletedFromFirestore: 0, yearsUpdated: [] };
    }
    if (!isOnline || !auth.currentUser) {
      const msg = 'Online authenticated session required to compact BI archives to R2.';
      showToast(msg, 'warning');
      return { compactedCount: 0, deletedFromFirestore: 0, yearsUpdated: [], error: msg };
    }

    setIsBiSyncing(true);
    try {
      const cutoff30d = getBiLiveCutoffDateKey();
      const localOlder = allAnalyticsRollups.filter(
        (r) => r.businessId === activeBusinessId && r.dateKey < cutoff30d
      );

      let legacyCloudOlder: AnalyticsDailyRollup[] = [];
      if (!isFirestoreQuotaCooldownActive()) {
        const fetched = await getTenantAnalyticsRollupsFromFirestore(activeBusinessId, {
          endDateKey: cutoff30d,
          maxDocs: 2000,
        }).catch(() => []);
        legacyCloudOlder = fetched.filter((r) => r.dateKey < cutoff30d);
      }

      const mergedMap = new Map<string, AnalyticsDailyRollup>();
      localOlder.forEach((r) => mergedMap.set(r.id, r));
      legacyCloudOlder.forEach((r) => {
        const existing = mergedMap.get(r.id);
        if (!existing || (r.updatedAt || '') >= (existing.updatedAt || '')) {
          mergedMap.set(r.id, r);
        }
      });

      const toCompact = Array.from(mergedMap.values());
      if (toCompact.length === 0) {
        showToast('All historical BI rollups (>30d) are already compacted in R2.', 'info');
        return { compactedCount: 0, deletedFromFirestore: 0, yearsUpdated: [] };
      }

      const res = await compactHistoricalRollupsAndPruneFirestore(activeBusinessId, toCompact, {
        deleteAllCompactedIds: legacyCloudOlder.length > 0,
      });

      if (!res.ok) {
        showToast(res.error || 'Could not compact BI archives to R2.', 'warning');
        return {
          compactedCount: 0,
          deletedFromFirestore: 0,
          yearsUpdated: [],
          error: res.error,
        };
      }

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(
            `sokopos_bi_legacy_compacted_v1:${activeBusinessId}`,
            new Date().toISOString()
          );
        } catch {
          // ignore storage errors
        }
      }

      setAllAnalyticsRollups((prev) => {
        const other = prev.filter((r) => r.businessId !== activeBusinessId);
        const map = new Map<string, AnalyticsDailyRollup>();
        prev
          .filter((r) => r.businessId === activeBusinessId)
          .forEach((r) => map.set(r.id, r));
        toCompact.forEach((r) => map.set(r.id, r));
        return [...Array.from(map.values()), ...other];
      });
      setBiLastSyncedAt(new Date().toISOString());

      showToast(
        `Compacted ${res.compactedCount} historical BI day(s) into R2 (${res.yearsUpdated.join(', ')})${
          res.deletedFromFirestore > 0 ? ` and freed ${res.deletedFromFirestore} Firestore docs` : ''
        }.`,
        'success'
      );
      return {
        compactedCount: res.compactedCount,
        deletedFromFirestore: res.deletedFromFirestore,
        yearsUpdated: res.yearsUpdated,
      };
    } finally {
      setIsBiSyncing(false);
    }
  }, [
    activeBusinessId,
    allAnalyticsRollups,
    compactHistoricalRollupsAndPruneFirestore,
    isOnline,
    showToast,
  ]);

  const syncRollupForTransactions = useCallback(
    (nextTxs: Transaction[], nextShifts?: ShiftSession[], affectedDateKeys?: string[]) => {
      if (!activeBusinessId) return;
      const tenantTxs = nextTxs.filter((t) => t.businessId === activeBusinessId);
      const tenantProds = allProducts.filter((p) => p.businessId === activeBusinessId);
      const tenantShifts = (nextShifts || allShifts).filter((s) => s.businessId === activeBusinessId);
      const tenantLocs = allLocations.filter((l) => l.businessId === activeBusinessId);

      const computed = buildDailyRollupsFromData({
        businessId: activeBusinessId,
        transactions: tenantTxs,
        products: tenantProds,
        shifts: tenantShifts,
        locations: tenantLocs,
      });
      if (computed.length === 0) return;

      setAllAnalyticsRollups((prev) => {
        const other = prev.filter((r) => r.businessId !== activeBusinessId);
        const map = new Map<string, AnalyticsDailyRollup>();
        prev
          .filter((r) => r.businessId === activeBusinessId)
          .forEach((r) => map.set(r.id, r));
        computed.forEach((r) => map.set(r.id, r));
        return [...Array.from(map.values()), ...other];
      });
      setBiLastSyncedAt(new Date().toISOString());

      const cutoff30d = getBiLiveCutoffDateKey();
      const targetDateKeys = new Set(
        affectedDateKeys && affectedDateKeys.length > 0
          ? affectedDateKeys.map((d) => String(d).slice(0, 10)).filter(Boolean)
          : [new Date().toISOString().slice(0, 10)]
      );
      const latestSlice = computed.filter(
        (r) => r.dateKey >= cutoff30d && targetDateKeys.has(r.dateKey)
      );
      if (isDemoBusinessId(activeBusinessId) || latestSlice.length === 0) return;

      const queueLatestRollups = () => {
        const entries = latestSlice.map((r) =>
          buildOutboxEntry({
            businessId: activeBusinessId,
            collectionName: 'analytics_daily_rollups',
            docId: r.id,
            operation: 'upsert',
            payload: r,
            label: `BI rollup ${r.dateKey}`,
          })
        );
        setOutboxItems((prev) => {
          const ids = new Set(entries.map((e) => e.id));
          return [...entries, ...prev.filter((o) => !ids.has(o.id))];
        });
        void enqueueOutboxMutations(entries);
      };

      if (isOnline && auth.currentUser && !isFirestoreQuotaCooldownActive()) {
        // Persist only the affected active daily rollup document(s) silently in background
        upsertAnalyticsDailyRollupsBatch(latestSlice).catch(() => {
          queueLatestRollups();
        });
      } else {
        queueLatestRollups();
      }
    },
    [activeBusinessId, allProducts, allShifts, allLocations, isOnline]
  );

  const canEditAnalyticsTargets = useMemo(
    () =>
      Boolean(
        isSuperAdmin ||
          currentUser?.role === 'business_owner' ||
          currentUser?.role === 'super_admin'
      ),
    [isSuperAdmin, currentUser?.role]
  );

  const lockedAnalyticsLocationId = useMemo(() => {
    if (isSuperAdmin || !currentUser || currentUser.role !== 'manager') {
      return null;
    }
    if (
      currentUser.assignedLocationId &&
      locations.some((loc) => loc.id === currentUser.assignedLocationId)
    ) {
      return currentUser.assignedLocationId;
    }
    return currentLocation.id;
  }, [isSuperAdmin, currentUser, locations, currentLocation.id]);

  const saveAnalyticsTarget = useCallback(
    async (params: {
      locationId: string;
      periodKey: string;
      revenueTarget: number;
      grossMarginTargetPct: number;
      maxDiscountPct: number;
    }): Promise<AnalyticsTarget> => {
      if (!canEditAnalyticsTargets) {
        showToast('Only store owners can configure or update monthly branch targets.', 'error');
        throw new Error('Only store owners can configure or update monthly branch targets.');
      }
      const nowIso = new Date().toISOString();
      const target: AnalyticsTarget = {
        id: makeTargetDocId(activeBusinessId, params.locationId, params.periodKey),
        businessId: activeBusinessId,
        locationId: params.locationId,
        periodKey: params.periodKey,
        revenueTarget: Math.max(0, Number(params.revenueTarget) || 0),
        grossMarginTargetPct: Math.min(100, Math.max(0, Number(params.grossMarginTargetPct) || 0)),
        maxDiscountPct: Math.min(100, Math.max(0, Number(params.maxDiscountPct) || 0)),
        updatedAt: nowIso,
        updatedByUid: auth.currentUser?.uid || currentUser?.id,
        updatedByEmail: auth.currentUser?.email || currentUser?.email,
      };

      setAllAnalyticsTargets((prev) => {
        const filtered = prev.filter((t) => t.id !== target.id);
        return [target, ...filtered];
      });

      await queueMutationToOutbox({
        businessId: activeBusinessId,
        collectionName: 'analytics_targets',
        docId: target.id,
        operation: 'upsert',
        payload: target,
        label: `BI target ${params.periodKey}`,
      });
      showToast(`Saved ${params.periodKey} branch target.`, 'success');
      return target;
    },
    [activeBusinessId, canEditAnalyticsTargets, currentUser, queueMutationToOutbox, showToast]
  );

  const saveAnalyticsSavedView = useCallback(
    async (params: {
      id?: string;
      name: string;
      locationId: string;
      preset: TimeRangePreset;
      customStartIso?: string;
      customEndIso?: string;
      focusTab: BiFocusTab;
      chartMetric: BiChartMetric;
      isPinned?: boolean;
    }): Promise<AnalyticsSavedView> => {
      const nowIso = new Date().toISOString();
      const existing = params.id
        ? allAnalyticsSavedViews.find((v) => v.id === params.id)
        : undefined;
      const view: AnalyticsSavedView = {
        id: existing?.id || `bi-view-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        businessId: activeBusinessId,
        name: params.name.trim().slice(0, 80) || 'Untitled View',
        locationId: params.locationId || 'all',
        preset: params.preset,
        customStartIso: params.customStartIso,
        customEndIso: params.customEndIso,
        focusTab: params.focusTab,
        chartMetric: params.chartMetric,
        createdByUid: existing?.createdByUid || auth.currentUser?.uid || currentUser?.id,
        isPinned: params.isPinned ?? existing?.isPinned ?? true,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      setAllAnalyticsSavedViews((prev) => {
        const filtered = prev.filter((v) => v.id !== view.id);
        return [view, ...filtered];
      });

      await queueMutationToOutbox({
        businessId: activeBusinessId,
        collectionName: 'analytics_saved_views',
        docId: view.id,
        operation: 'upsert',
        payload: view,
        label: `BI view ${view.name}`,
      });
      showToast(`Saved BI view "${view.name}".`, 'success');
      return view;
    },
    [activeBusinessId, allAnalyticsSavedViews, currentUser, queueMutationToOutbox, showToast]
  );

  const deleteAnalyticsSavedView = useCallback(
    async (viewId: string): Promise<void> => {
      const targetView = allAnalyticsSavedViews.find((v) => v.id === viewId);
      setAllAnalyticsSavedViews((prev) => prev.filter((v) => v.id !== viewId));
      await queueMutationToOutbox({
        businessId: targetView?.businessId || activeBusinessId,
        collectionName: 'analytics_saved_views',
        docId: viewId,
        operation: 'delete',
        payload: { id: viewId, businessId: targetView?.businessId || activeBusinessId },
        label: `Delete BI view ${targetView?.name || viewId}`,
      });
      showToast('Removed saved BI view.', 'info');
    },
    [activeBusinessId, allAnalyticsSavedViews, queueMutationToOutbox, showToast]
  );

  // Active open shift for current location (or fallback to open shift in tenant)
  const activeShift = useMemo(() => {
    return (
      shiftHistory.find((s) => s.status === 'open' && s.locationId === currentLocation.id) ||
      shiftHistory.find((s) => s.status === 'open') ||
      null
    );
  }, [shiftHistory, currentLocation.id]);

  // Interrupted shift session for this location or operator (Edge Case 4)
  const interruptedSession = useMemo(() => {
    return (
      shiftHistory.find(
        (s) =>
          s.status === 'interrupted' &&
          (s.locationId === currentLocation.id || s.cashierId === currentCashier.id)
      ) ||
      shiftHistory.find((s) => s.status === 'interrupted') ||
      null
    );
  }, [shiftHistory, currentLocation.id, currentCashier.id]);

  // 8.5 Void Recording & Attribution (Edge Case 1)
  const recordVoid = useCallback(
    (params: {
      voidType: 'line_item' | 'cart_void';
      items: Array<{
        productId: string;
        productName: string;
        sku: string;
        quantity: number;
        unitPrice: number;
        total: number;
      }>;
      reason: string;
      authorizingSupervisorId?: string;
      authorizingSupervisorName?: string;
      authorizingSupervisorRole?: string;
    }): VoidRecord => {
      const totalVoidAmount = params.items.reduce((sum, item) => sum + item.total, 0);
      const newVoid: VoidRecord = {
        id: `void-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        businessId: activeBusinessId,
        locationId: currentLocation.id,
        locationName: currentLocation.name,
        shiftId: activeShift ? activeShift.id : undefined,
        voidType: params.voidType,
        performingOperatorId: currentCashier.id,
        performingOperatorName: currentCashier.name,
        performingOperatorRole: currentCashier.role,
        authorizingSupervisorId: params.authorizingSupervisorId,
        authorizingSupervisorName: params.authorizingSupervisorName,
        authorizingSupervisorRole: params.authorizingSupervisorRole,
        reason: params.reason,
        items: params.items,
        totalVoidAmount: Number(totalVoidAmount.toFixed(2)),
      };

      setVoidRecords((prev) => [newVoid, ...prev]);

      if (params.authorizingSupervisorId && params.authorizingSupervisorName) {
        logSupervisorOverride({
          locationId: currentLocation.id,
          locationName: currentLocation.name,
          shiftId: activeShift?.id,
          overrideType: 'void',
          performingOperatorId: currentCashier.id,
          performingOperatorName: currentCashier.name,
          performingOperatorRole: currentCashier.role,
          authorizingSupervisorId: params.authorizingSupervisorId,
          authorizingSupervisorName: params.authorizingSupervisorName,
          authorizingSupervisorRole: params.authorizingSupervisorRole || 'Supervisor',
          reason: params.reason,
          details: {
            amount: Number(totalVoidAmount.toFixed(2)),
            notes: `${params.voidType === 'cart_void' ? 'Cart Void (Full Sale)' : 'Line Item Void'} of ${params.items.length} item(s)`,
            items: params.items.map((i) => ({
              productId: i.productId,
              productName: i.productName,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
            })),
          },
        });
      }

      return newVoid;
    },
    [activeBusinessId, currentLocation, activeShift, currentCashier, logSupervisorOverride]
  );

  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const openShiftManagement = useCallback(() => {
    setIsShiftModalOpen(true);
  }, []);

  // 12. Active Receipts & Returns State (Cart state isolated inside CheckoutProvider)
  const [activeReceipt, setActiveReceipt] = useState<Transaction | null>(null);
  const [oneShotPrintReceiptId, setOneShotPrintReceiptId] = useState<string | null>(null);
  const clearOneShotPrintReceiptId = useCallback(() => {
    setOneShotPrintReceiptId(null);
  }, []);
  const openReceiptAndPrint = useCallback((tx: Transaction) => {
    setOneShotPrintReceiptId(tx.id);
    setActiveReceipt(tx);
  }, []);
  const [activeRefundReceipt, setActiveRefundReceipt] = useState<{
    refund: RefundRecord;
    originalTx: Transaction;
  } | null>(null);
  const [isReturnsModalOpen, setIsReturnsModalOpen] = useState(false);
  const [selectedReturnTx, setSelectedReturnTx] = useState<Transaction | null>(null);

  // 12b. Pre-Purge Store Sales Backups & Clean Zero Reset (persisted in IndexedDB)
  const [storeSalesBackups, setStoreSalesBackups] = useState<StoreSalesBackup[]>([]);

  useEffect(() => {
    if (!isIdbHydratedRef.current) return;
    saveCollectionRecords('sales_backups', storeSalesBackups).catch((err) =>
      console.warn('IndexedDB sales backups persist notice:', err)
    );
  }, [storeSalesBackups]);

  // Authorization check for Store Sales Zero-Reset
  const canResetStore = useCallback(
    (businessId: string): { allowed: boolean; reason?: string } => {
      if (!currentUser) {
        return { allowed: false, reason: 'Authentication required. Please log in.' };
      }
      if (isSuperAdmin) {
        return { allowed: true };
      }
      if (currentUser.role === 'business_owner') {
        const targetBiz = businesses.find((b) => b.id === businessId);
        const ownsBiz =
          (currentUser.businessId && currentUser.businessId === businessId) ||
          (targetBiz?.ownerEmail && currentUser.email?.toLowerCase() === targetBiz.ownerEmail.toLowerCase());
        if (ownsBiz) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `Restricted: Business owners can only reset their own store (${currentUser.businessId || 'assigned account'}). You cannot reset another business account.`,
        };
      }
      return {
        allowed: false,
        reason: `Restricted: Store sales reset is reserved exclusively for the verified Business Owner or Authorized Platform Support. Your current role is '${currentUser.role === 'super_admin' ? 'Platform Support' : currentUser.role}'.`,
      };
    },
    [currentUser, isSuperAdmin, businesses]
  );

  const resetStoreSalesToZero = useCallback(
    async (
      businessId: string,
      reason: string = 'Pre-production test sales reset to clean zero'
    ): Promise<{ success: boolean; backup?: StoreSalesBackup; purgedCount: number; error?: string }> => {
      const authCheck = canResetStore(businessId);
      if (!authCheck.allowed) {
        showToast(authCheck.reason || 'Unauthorized operation', 'error');
        return { success: false, purgedCount: 0, error: authCheck.reason };
      }

      const targetBiz = businesses.find((b) => b.id === businessId) || currentBusiness;
      const targetTxs = allTransactions.filter((tx) => tx.businessId === businessId);
      const purgedCount = targetTxs.length;

      // Calculate totals for backup & audit
      const grossSales = targetTxs.reduce((sum, tx) => sum + (tx.total || 0), 0);
      const totalRefunded = targetTxs.reduce((sum, tx) => sum + (tx.totalRefunded || 0), 0);
      const netSales = grossSales - totalRefunded;

      // 1. Compile immutable backup archive
      const backupId = `backup-${businessId}-${Date.now()}`;
      const backupPayload: StoreSalesBackup = {
        id: backupId,
        businessId,
        businessName: targetBiz?.name || businessId,
        createdAt: new Date().toISOString(),
        purgedByEmail: currentUser?.email || 'unknown',
        purgedByName: currentUser?.name || currentUser?.displayName || 'User',
        purgedByRole: currentUser?.role || (isSuperAdmin ? 'super_admin' : 'business_owner'),
        transactionCount: purgedCount,
        grossSales,
        totalRefunded,
        netSales,
        currency: targetBiz?.currency || 'KES',
        transactions: targetTxs,
        metadata: {
          systemVersion: '2.4.0',
          reason,
          timestamp: Date.now(),
        },
      };

      // 2. Persist backup & purge: R2 primary archive with Firestore fallback
      let persistedBackup: StoreSalesBackup = {
        ...backupPayload,
        storageBackend: 'local',
      };

      if (isOnline && auth.currentUser && !isDemoBusinessId(businessId)) {
        const r2Res = await uploadSalesBackupToR2(businessId, backupPayload).catch(() => ({
          ok: false as const,
          error: 'R2 upload unavailable.',
        }));
        if (r2Res.ok) {
          persistedBackup = {
            ...backupPayload,
            storageBackend: 'r2',
            ...('objectKey' in r2Res && r2Res.objectKey ? { r2ObjectKey: r2Res.objectKey } : {}),
          };
        } else {
          try {
            await savePurgedSalesBackupToFirestore(backupPayload);
            persistedBackup = { ...backupPayload, storageBackend: 'firestore' };
          } catch (err) {
            console.warn('Firestore backup fallback notice:', err);
          }
        }

        try {
          await purgeTenantTransactionsFromFirestore(businessId);
        } catch (err) {
          console.warn('Firestore transaction purge notice:', err);
        }
      }

      setStoreSalesBackups((prev) => [
        persistedBackup,
        ...prev.filter((b) => b.id !== persistedBackup.id),
      ]);

      // 4. Update in-memory state: strip all transactions for this tenant
      setAllTransactions((prev) => prev.filter((tx) => tx.businessId !== businessId));

      // 5. Clear active receipt or refund receipt if it was for this business
      if (activeReceipt && activeReceipt.businessId === businessId) {
        setActiveReceipt(null);
      }
      if (activeRefundReceipt && activeRefundReceipt.originalTx.businessId === businessId) {
        setActiveRefundReceipt(null);
      }

      // 6. Record in Audit Trail (SuperAdmin / Security audit log)
      logSuperAdminAction(
        businessId,
        'transaction',
        backupId,
        'delete',
        `Reset Store to Clean Zero: Purged ${purgedCount} test sales (${targetBiz?.currency || 'KES'} ${grossSales.toLocaleString()}) for tenant "${targetBiz?.name}". Automated backup archive saved [${backupId}] (${persistedBackup.storageBackend?.toUpperCase() || 'LOCAL'}). Performed by ${currentUser?.name} (${currentUser?.email}).`,
        {
          transactionCount: purgedCount,
          grossSales,
          netSales,
          totalRefunded,
          backupId,
        },
        {
          transactionCount: 0,
          grossSales: 0,
          netSales: 0,
          status: 'clean_zero_production_ready',
          resetAt: new Date().toISOString(),
        }
      );

      // 7. Record strictly local Sync Log (zero Firestore writes)
      const syncLogEvent: SyncLogEvent = {
        id: `sync-reset-${Date.now()}`,
        businessId,
        timestamp: new Date().toISOString(),
        locationId: currentLocation.id,
        locationName: currentLocation.name,
        type: 'sale_sync',
        recordsAffected: purgedCount,
        status: 'success',
        details: `Store reset to clean zero. ${purgedCount} test sales archived to ${backupId} (${persistedBackup.storageBackend || 'local'}) by ${currentUser?.name}.`,
      };
      setAllSyncLogs((prev) => [syncLogEvent, ...prev].slice(0, 400));

      soundFx.playBeep(440, 0.15);
      showToast(`Store reset to clean zero. ${purgedCount} test sales archived.`, 'success');

      return {
        success: true,
        backup: persistedBackup,
        purgedCount,
      };
    },
    [
      canResetStore,
      businesses,
      currentBusiness,
      allTransactions,
      currentUser,
      isSuperAdmin,
      isOnline,
      activeReceipt,
      activeRefundReceipt,
      logSuperAdminAction,
      currentLocation,
      showToast,
    ]
  );

  const lastBackupsFetchRef = useRef<Record<string, number>>({});

  const refreshTenantSalesBackups = useCallback(
    async (force = false) => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId) || !isOnline || !auth.currentUser) {
        return;
      }
      const lastFetched = lastBackupsFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - lastFetched < ON_DEMAND_CACHE_TTL_MS) {
        return;
      }
      const res = await fetchTenantSalesBackupIndexFromR2(activeBusinessId);
      lastBackupsFetchRef.current[activeBusinessId] = Date.now();
      if (!res.ok || res.backups.length === 0) return;

      setStoreSalesBackups((prev) => {
        const map = new Map<string, StoreSalesBackup>();
        prev.forEach((b) => map.set(b.id, b));
        res.backups.forEach((summary) => {
          if (!summary.id) return;
          const existing = map.get(summary.id);
          const merged: StoreSalesBackup = {
            id: summary.id,
            businessId: summary.businessId || activeBusinessId,
            businessName: summary.businessName || existing?.businessName || activeBusinessId,
            createdAt: summary.createdAt || existing?.createdAt || new Date().toISOString(),
            purgedByEmail: summary.purgedByEmail || existing?.purgedByEmail || '',
            purgedByName: summary.purgedByName || existing?.purgedByName || '',
            purgedByRole: summary.purgedByRole || existing?.purgedByRole || 'business_owner',
            transactionCount: Number(summary.transactionCount ?? existing?.transactionCount ?? 0),
            grossSales: Number(summary.grossSales ?? existing?.grossSales ?? 0),
            totalRefunded: Number(summary.totalRefunded ?? existing?.totalRefunded ?? 0),
            netSales: Number(summary.netSales ?? existing?.netSales ?? 0),
            currency: summary.currency || existing?.currency || 'KES',
            transactions: Array.isArray(existing?.transactions) ? existing.transactions : [],
            metadata: summary.metadata || existing?.metadata,
            r2ObjectKey: summary.r2ObjectKey || existing?.r2ObjectKey,
            storageBackend: (summary.storageBackend as StoreSalesBackup['storageBackend']) || existing?.storageBackend || 'r2',
          };
          map.set(summary.id, merged);
        });
        return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      });
    },
    [activeBusinessId, isOnline]
  );

  useEffect(() => {
    if (!isIdbHydratedRef.current || !isOnline || !auth.currentUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
      return;
    }
    void refreshTenantSalesBackups(false);
  }, [activeBusinessId, isOnline, firebaseUid, refreshTenantSalesBackups]);

  const downloadSalesBackup = useCallback(
    async (backupId: string) => {
      let backup = storeSalesBackups.find((b) => b.id === backupId);
      if (!backup) {
        showToast('Backup archive not found', 'error');
        return;
      }

      const needsR2Hydration =
        backup.transactionCount > 0 &&
        (!Array.isArray(backup.transactions) || backup.transactions.length === 0);

      if (needsR2Hydration) {
        const fetched = await fetchSingleSalesBackupFromR2(
          backup.businessId || activeBusinessId,
          backupId
        );
        if (fetched) {
          backup = { ...fetched, storageBackend: 'r2' };
          setStoreSalesBackups((prev) =>
            prev.map((item) => (item.id === backupId ? backup! : item))
          );
        } else {
          showToast('Could not retrieve full backup archive from Cloudflare R2.', 'warning');
          return;
        }
      }

      const jsonStr = JSON.stringify(backup, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SokoPOS-Sales-Backup-${(backup.businessName || 'Store').replace(/\s+/g, '_')}-${backup.id}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Downloaded backup (${backup.transactionCount} transactions)`, 'success');
    },
    [storeSalesBackups, activeBusinessId, showToast]
  );

  // Cart calculations, held orders, and line-item discount mutations live in CheckoutProvider.
  // Live Role Privileges & Access Control (RBAC)
  const rolePermissions: RolePermissionsMap = useMemo(() => {
    if (currentBusiness?.rolePermissions) {
      return {
        manager: { ...DEFAULT_ROLE_PERMISSIONS.manager, ...(currentBusiness.rolePermissions.manager || {}) },
        supervisor: { ...DEFAULT_ROLE_PERMISSIONS.supervisor, ...(currentBusiness.rolePermissions.supervisor || {}) },
        cashier: { ...DEFAULT_ROLE_PERMISSIONS.cashier, ...(currentBusiness.rolePermissions.cashier || {}) },
        inventory_clerk: { ...DEFAULT_ROLE_PERMISSIONS.inventory_clerk, ...(currentBusiness.rolePermissions.inventory_clerk || {}) },
      };
    }
    return DEFAULT_ROLE_PERMISSIONS;
  }, [currentBusiness?.rolePermissions]);

  const can = useCallback(
    (permission: PermissionKey, roleOverride?: UserRole | Cashier['role']): boolean => {
      const activeRole = roleOverride || currentUser?.role || currentCashier?.role;
      // Super Admin and Business Owner have unconstrained master authority across all operations
      if (activeRole === 'super_admin' || activeRole === 'business_owner' || isSuperAdmin) {
        return true;
      }
      if (!activeRole) return false;

      const roleKey = activeRole as ConfigurableStaffRole;
      const currentRoleMap = rolePermissions[roleKey];
      if (!currentRoleMap) return false;
      const val = currentRoleMap[permission];
      if (val === undefined) {
        return Boolean(DEFAULT_ROLE_PERMISSIONS[roleKey]?.[permission]);
      }
      return Boolean(val);
    },
    [currentUser?.role, currentCashier?.role, isSuperAdmin, rolePermissions]
  );

  const updateRolePermissions = useCallback(
    async (newPermissions: RolePermissionsMap): Promise<boolean> => {
      if (!currentBusiness) return false;
      if (!isSuperAdmin && !requireCapability('granularRbac')) {
        return false;
      }
      try {
        const updatedBiz: Business = { ...currentBusiness, rolePermissions: newPermissions };
        setBusinesses((prev) =>
          prev.map((b) => (b.id === activeBusinessId ? updatedBiz : b))
        );
        if (isOnline) {
          updateBusinessInFirestore(activeBusinessId, {
            rolePermissions: newPermissions,
          }).catch((err) => console.warn('Firestore role permissions update:', err));
        }
        showToast('Role privileges updated! Immediate effect applied to all staff roles.', 'success');
        return true;
      } catch (err) {
        console.error('Failed to update role permissions:', err);
        showToast('Failed to save role privileges', 'error');
        return false;
      }
    },
    [currentBusiness, activeBusinessId, isOnline, showToast, isSuperAdmin, requireCapability]
  );

  // Deeper Retail Operations Actions (POs, GRNs, Stocktake Audits & Shift Summaries)
  const RETAIL_OPS_CACHE_TTL_MS = 15 * 60 * 1000;
  const lastRetailOpsFetchRef = useRef<Record<string, number>>({});
  const retailOpsCacheHydratedRef = useRef<Record<string, boolean>>({});

  interface PersistedRetailOpsCache {
    fetchedAt: number;
    purchaseOrders: PurchaseOrder[];
    goodsReceivedNotes: GoodsReceivedNote[];
    stocktakeAudits: StocktakeAudit[];
    shiftSummaryDispatches: ShiftSummaryDispatch[];
  }

  const mergeRetailOpsTenantLists = useCallback(
    (
      bizId: string,
      payload: {
        purchaseOrders?: PurchaseOrder[];
        goodsReceivedNotes?: GoodsReceivedNote[];
        stocktakeAudits?: StocktakeAudit[];
        shiftSummaryDispatches?: ShiftSummaryDispatch[];
      }
    ) => {
      if (Array.isArray(payload.purchaseOrders)) {
        setAllPurchaseOrders((prev) => {
          const map = new Map<string, PurchaseOrder>();
          prev.filter((x) => x.businessId === bizId).forEach((x) => map.set(x.id, x));
          payload.purchaseOrders!.forEach((x) => map.set(x.id, x));
          return [...prev.filter((x) => x.businessId !== bizId), ...Array.from(map.values())];
        });
      }
      if (Array.isArray(payload.goodsReceivedNotes)) {
        setAllGoodsReceivedNotes((prev) => {
          const map = new Map<string, GoodsReceivedNote>();
          prev.filter((x) => x.businessId === bizId).forEach((x) => map.set(x.id, x));
          payload.goodsReceivedNotes!.forEach((x) => map.set(x.id, x));
          return [...prev.filter((x) => x.businessId !== bizId), ...Array.from(map.values())];
        });
      }
      if (Array.isArray(payload.stocktakeAudits)) {
        setAllStocktakeAudits((prev) => {
          const map = new Map<string, StocktakeAudit>();
          prev.filter((x) => x.businessId === bizId).forEach((x) => map.set(x.id, x));
          payload.stocktakeAudits!.forEach((x) => map.set(x.id, x));
          return [...prev.filter((x) => x.businessId !== bizId), ...Array.from(map.values())];
        });
      }
      if (Array.isArray(payload.shiftSummaryDispatches)) {
        setAllShiftSummaryDispatches((prev) => {
          const map = new Map<string, ShiftSummaryDispatch>();
          prev.filter((x) => x.businessId === bizId).forEach((x) => map.set(x.id, x));
          payload.shiftSummaryDispatches!.forEach((x) => map.set(x.id, x));
          return [...prev.filter((x) => x.businessId !== bizId), ...Array.from(map.values())];
        });
      }
    },
    []
  );

  const refreshRetailOpsData = useCallback(
    async (force = false) => {
      const hasSession = Boolean(auth.currentUser || getStaffTerminalToken());
      if (!isOnline || !hasSession || !activeBusinessId || isDemoBusinessId(activeBusinessId)) return;

      const lastFetched = lastRetailOpsFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - lastFetched < RETAIL_OPS_CACHE_TTL_MS) return;

      if (!force) {
        const cached = await getTerminalMeta<PersistedRetailOpsCache>(
          `retailOpsCache:${activeBusinessId}`
        ).catch(() => null);
        if (cached && typeof cached.fetchedAt === 'number') {
          mergeRetailOpsTenantLists(activeBusinessId, cached);
          retailOpsCacheHydratedRef.current[activeBusinessId] = true;
          if (Date.now() - cached.fetchedAt < RETAIL_OPS_CACHE_TTL_MS) {
            lastRetailOpsFetchRef.current[activeBusinessId] = cached.fetchedAt;
            return;
          }
        }
      }

      setIsRetailOpsLoading(true);
      try {
        if (auth.currentUser) {
          const [remotePos, remoteGrns, remoteAudits, remoteDispatches] = await Promise.all([
            getPurchaseOrdersFromFirestore(activeBusinessId),
            getGoodsReceivedNotesFromFirestore(activeBusinessId),
            getStocktakeAuditsFromFirestore(activeBusinessId),
            getShiftSummaryDispatchesFromFirestore(activeBusinessId).then((rows) =>
              rows.length > 0 ? rows : fetchShiftSummaryHistoryFromServer(activeBusinessId)
            ),
          ]);
          const fetchedAt = Date.now();
          lastRetailOpsFetchRef.current[activeBusinessId] = fetchedAt;
          retailOpsCacheHydratedRef.current[activeBusinessId] = true;
          setAllPurchaseOrders((prev) => [
            ...prev.filter((x) => x.businessId !== activeBusinessId),
            ...remotePos,
          ]);
          setAllGoodsReceivedNotes((prev) => [
            ...prev.filter((x) => x.businessId !== activeBusinessId),
            ...remoteGrns,
          ]);
          setAllStocktakeAudits((prev) => [
            ...prev.filter((x) => x.businessId !== activeBusinessId),
            ...remoteAudits,
          ]);
          setAllShiftSummaryDispatches((prev) => [
            ...prev.filter((x) => x.businessId !== activeBusinessId),
            ...remoteDispatches,
          ]);
          void setTerminalMeta(`retailOpsCache:${activeBusinessId}`, {
            fetchedAt,
            purchaseOrders: remotePos,
            goodsReceivedNotes: remoteGrns,
            stocktakeAudits: remoteAudits,
            shiftSummaryDispatches: remoteDispatches,
          } satisfies PersistedRetailOpsCache).catch(() => {});
        } else if (getStaffTerminalToken()) {
          const pull = await pullStaffSyncViaServer({ includeOps: true });
          if (pull.success && pull.businessId === activeBusinessId) {
            const fetchedAt = Date.now();
            lastRetailOpsFetchRef.current[activeBusinessId] = fetchedAt;
            retailOpsCacheHydratedRef.current[activeBusinessId] = true;
            const nextPos = Array.isArray(pull.purchaseOrders) ? pull.purchaseOrders : [];
            const nextGrns = Array.isArray(pull.goodsReceivedNotes) ? pull.goodsReceivedNotes : [];
            const nextAudits = Array.isArray(pull.stocktakeAudits) ? pull.stocktakeAudits : [];
            const nextDispatches = Array.isArray(pull.shiftSummaryDispatches)
              ? pull.shiftSummaryDispatches
              : [];
            if (Array.isArray(pull.purchaseOrders)) {
              setAllPurchaseOrders((prev) => [
                ...prev.filter((x) => x.businessId !== activeBusinessId),
                ...nextPos,
              ]);
            }
            if (Array.isArray(pull.goodsReceivedNotes)) {
              setAllGoodsReceivedNotes((prev) => [
                ...prev.filter((x) => x.businessId !== activeBusinessId),
                ...nextGrns,
              ]);
            }
            if (Array.isArray(pull.stocktakeAudits)) {
              setAllStocktakeAudits((prev) => [
                ...prev.filter((x) => x.businessId !== activeBusinessId),
                ...nextAudits,
              ]);
            }
            if (Array.isArray(pull.shiftSummaryDispatches)) {
              setAllShiftSummaryDispatches((prev) => [
                ...prev.filter((x) => x.businessId !== activeBusinessId),
                ...nextDispatches,
              ]);
            }
            void setTerminalMeta(`retailOpsCache:${activeBusinessId}`, {
              fetchedAt,
              purchaseOrders: nextPos,
              goodsReceivedNotes: nextGrns,
              stocktakeAudits: nextAudits,
              shiftSummaryDispatches: nextDispatches,
            } satisfies PersistedRetailOpsCache).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('Retail operations hydration notice:', err);
      } finally {
        setIsRetailOpsLoading(false);
      }
    },
    [activeBusinessId, isOnline, mergeRetailOpsTenantLists]
  );

  // Keep persisted 15-min retail ops snapshot updated after local PO/GRN/Stocktake/Dispatch mutations
  useEffect(() => {
    if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) return;
    if (!retailOpsCacheHydratedRef.current[activeBusinessId]) return;
    const fetchedAt = lastRetailOpsFetchRef.current[activeBusinessId];
    if (!fetchedAt) return;
    const payload: PersistedRetailOpsCache = {
      fetchedAt,
      purchaseOrders: allPurchaseOrders.filter((x) => x.businessId === activeBusinessId),
      goodsReceivedNotes: allGoodsReceivedNotes.filter((x) => x.businessId === activeBusinessId),
      stocktakeAudits: allStocktakeAudits.filter((x) => x.businessId === activeBusinessId),
      shiftSummaryDispatches: allShiftSummaryDispatches.filter(
        (x) => x.businessId === activeBusinessId
      ),
    };
    void setTerminalMeta(`retailOpsCache:${activeBusinessId}`, payload).catch(() => {});
  }, [
    activeBusinessId,
    allPurchaseOrders,
    allGoodsReceivedNotes,
    allStocktakeAudits,
    allShiftSummaryDispatches,
  ]);

  const savePurchaseOrder = useCallback(
    async (params: {
      id?: string;
      poNumber?: string;
      supplierId: string;
      locationId: string;
      status?: PurchaseOrderStatus;
      expectedDeliveryDate?: string;
      notes?: string;
      items: PurchaseOrderLineItem[];
    }): Promise<PurchaseOrder> => {
      if (!can('createPurchaseOrders') && !can('manageSuppliers')) {
        throw new Error('You do not have permission to create or edit purchase orders.');
      }
      const supp = suppliers.find((s) => s.id === params.supplierId);
      if (!supp) throw new Error('Selected supplier not found.');
      const loc = locations.find((l) => l.id === params.locationId) || currentLocation;
      const nowIso = new Date().toISOString();
      const existing = params.id ? purchaseOrders.find((p) => p.id === params.id) : undefined;
      const poId =
        existing?.id || `po-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const dateTag = nowIso.slice(2, 10).replace(/-/g, '');
      const poNumber =
        existing?.poNumber ||
        params.poNumber ||
        `PO-${dateTag}-${Math.floor(1000 + Math.random() * 9000)}`;

      const cleanItems: PurchaseOrderLineItem[] = (params.items || [])
        .filter((it) => it.productId && Number(it.orderedQty) > 0)
        .map((it) => {
          const orderedQty = Math.max(0.001, Number(it.orderedQty));
          const unitCost = roundCurrency2(Math.max(0, Number(it.unitCost || 0)));
          const taxRate = Number(it.taxRate || 0);
          return {
            ...it,
            orderedQty,
            receivedQty: Number(it.receivedQty || 0),
            unitCost,
            lineTotal: roundCurrency2(orderedQty * unitCost),
            taxRate,
          };
        });

      const subtotal = roundCurrency2(cleanItems.reduce((s, i) => s + i.lineTotal, 0));
      const taxTotal = roundCurrency2(
        cleanItems.reduce((s, i) => s + i.lineTotal * Number(i.taxRate || 0), 0)
      );
      const poRecord: PurchaseOrder = {
        id: poId,
        businessId: activeBusinessId,
        locationId: loc.id,
        locationName: loc.name,
        poNumber,
        supplierId: supp.id,
        supplierName: supp.name,
        status: params.status || existing?.status || 'draft',
        items: cleanItems,
        subtotal,
        taxTotal,
        totalAmount: roundCurrency2(subtotal + taxTotal),
        ...(params.expectedDeliveryDate ? { expectedDeliveryDate: params.expectedDeliveryDate } : {}),
        ...(params.notes ? { notes: params.notes.trim() } : {}),
        createdById: existing?.createdById || currentCashier.id,
        createdByName: existing?.createdByName || currentCashier.name,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
        grnIds: existing?.grnIds || [],
        isPendingCloudSync: !isDemoBusinessId(activeBusinessId) && !isOnline,
      };

      setAllPurchaseOrders((prev) => {
        const exists = prev.some((p) => p.id === poId);
        return exists ? prev.map((p) => (p.id === poId ? poRecord : p)) : [poRecord, ...prev];
      });

      if (!isDemoBusinessId(activeBusinessId)) {
        if (isOnline && auth.currentUser) {
          savePurchaseOrderToFirestore(poRecord).catch((err) => {
            console.warn('Direct PO save fallback to outbox:', err);
            void queueMutationToOutbox({
              businessId: activeBusinessId,
              collectionName: 'purchase_orders',
              docId: poId,
              operation: 'upsert',
              payload: poRecord,
              label: `Save PO ${poNumber}`,
            });
          });
        } else {
          void queueMutationToOutbox({
            businessId: activeBusinessId,
            collectionName: 'purchase_orders',
            docId: poId,
            operation: 'upsert',
            payload: poRecord,
            label: `Save PO ${poNumber}`,
          });
        }
      }

      logAdminActivity({
        category: 'inventory',
        action: existing ? 'update_purchase_order' : 'create_purchase_order',
        description: `${existing ? 'Updated' : 'Created'} Purchase Order #${poNumber} for ${supp.name} (${cleanItems.length} SKUs, ${loc.currency} ${poRecord.totalAmount.toFixed(2)})`,
        recordType: 'purchase_order',
        recordId: poId,
      });

      showToast(
        `Purchase Order #${poNumber} ${poRecord.status === 'sent' ? 'sent to supplier' : 'saved'}`,
        'success'
      );
      return poRecord;
    },
    [
      can,
      suppliers,
      locations,
      currentLocation,
      purchaseOrders,
      activeBusinessId,
      currentCashier,
      isOnline,
      queueMutationToOutbox,
      logAdminActivity,
      showToast,
    ]
  );

  const updatePurchaseOrderStatus = useCallback(
    async (poId: string, status: PurchaseOrderStatus): Promise<boolean> => {
      const target = purchaseOrders.find((p) => p.id === poId);
      if (!target) return false;
      const updated: PurchaseOrder = {
        ...target,
        status,
        updatedAt: new Date().toISOString(),
        isPendingCloudSync: !isDemoBusinessId(activeBusinessId) && !isOnline,
      };
      setAllPurchaseOrders((prev) => prev.map((p) => (p.id === poId ? updated : p)));
      if (!isDemoBusinessId(activeBusinessId)) {
        if (isOnline && auth.currentUser) {
          savePurchaseOrderToFirestore(updated).catch(() =>
            queueMutationToOutbox({
              businessId: activeBusinessId,
              collectionName: 'purchase_orders',
              docId: poId,
              operation: 'upsert',
              payload: updated,
              label: `PO ${target.poNumber} status -> ${status}`,
            })
          );
        } else {
          void queueMutationToOutbox({
            businessId: activeBusinessId,
            collectionName: 'purchase_orders',
            docId: poId,
            operation: 'upsert',
            payload: updated,
            label: `PO ${target.poNumber} status -> ${status}`,
          });
        }
      }
      showToast(`PO #${target.poNumber} marked as ${status.replace('_', ' ')}`, 'info');
      return true;
    },
    [purchaseOrders, activeBusinessId, isOnline, queueMutationToOutbox, showToast]
  );

  const deleteDraftPurchaseOrder = useCallback(
    async (poId: string): Promise<boolean> => {
      const target = purchaseOrders.find((p) => p.id === poId);
      if (!target || target.status !== 'draft') {
        showToast('Only draft purchase orders can be deleted.', 'warning');
        return false;
      }
      setAllPurchaseOrders((prev) => prev.filter((p) => p.id !== poId));
      if (!isDemoBusinessId(activeBusinessId)) {
        if (isOnline && auth.currentUser) {
          deletePurchaseOrderFromFirestore(poId).catch(() =>
            queueMutationToOutbox({
              businessId: activeBusinessId,
              collectionName: 'purchase_orders',
              docId: poId,
              operation: 'delete',
              payload: { id: poId, businessId: activeBusinessId },
              label: `Delete draft PO ${target.poNumber}`,
            })
          );
        } else {
          void queueMutationToOutbox({
            businessId: activeBusinessId,
            collectionName: 'purchase_orders',
            docId: poId,
            operation: 'delete',
            payload: { id: poId, businessId: activeBusinessId },
            label: `Delete draft PO ${target.poNumber}`,
          });
        }
      }
      showToast(`Draft PO #${target.poNumber} deleted`, 'info');
      return true;
    },
    [purchaseOrders, activeBusinessId, isOnline, queueMutationToOutbox, showToast]
  );

  const receiveGrnForPo = useCallback(
    async (params: {
      purchaseOrderId: string;
      locationId?: string;
      supplierInvoiceRef?: string;
      notes?: string;
      allowOverReceive?: boolean;
      items: Array<{ productId: string; receivedQty: number; unitCost: number }>;
    }): Promise<{ ok: boolean; grn?: GoodsReceivedNote; updatedPo?: PurchaseOrder; error?: string }> => {
      if (!can('receiveGoods') && !can('manageSuppliers')) {
        const msg = 'You do not have permission to receive goods against purchase orders.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }

      const po = purchaseOrders.find((p) => p.id === params.purchaseOrderId);
      if (!po) return { ok: false, error: 'Purchase order not found.' };

      const targetLocId = params.locationId || po.locationId || currentLocation.id;
      const targetLoc = locations.find((l) => l.id === targetLocId) || currentLocation;
      const nowIso = new Date().toISOString();
      const grnId = `grn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const grnNumber = `GRN-${nowIso.slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

      if (isDemoBusinessId(activeBusinessId)) {
        const validLines = params.items.filter((i) => Number(i.receivedQty) > 0);
        if (validLines.length === 0) {
          return { ok: false, error: 'Enter a received quantity greater than 0 for at least one line.' };
        }
        const grnLines: GoodsReceivedNoteLineItem[] = [];
        const prodUpdates = new Map<string, Product>();
        let totalReceivedQty = 0;
        let totalReceivedValue = 0;

        for (const reqLine of validLines) {
          const prod = allProducts.find((p) => p.id === reqLine.productId && p.businessId === activeBusinessId);
          if (!prod) continue;
          const prevBranchStock = Number(prod.stockByLocation?.[targetLocId] ?? 0);
          const totalExisting = Object.values(prod.stockByLocation || {}).reduce(
            (s, v) => s + Math.max(0, Number(v) || 0),
            0
          );
          const prevCost = Math.max(0, Number(prod.buyingPrice || 0));
          const recvQty = Number(reqLine.receivedQty);
          const unitCost = roundCurrency2(Math.max(0, Number(reqLine.unitCost)));
          const newWeightedCost =
            totalExisting <= 0
              ? unitCost
              : roundCurrency2((totalExisting * prevCost + recvQty * unitCost) / (totalExisting + recvQty));
          const newBranchStock = Math.round((Math.max(0, prevBranchStock) + recvQty) * 1000) / 1000;
          const lineTotal = roundCurrency2(recvQty * unitCost);

          prodUpdates.set(prod.id, {
            ...prod,
            buyingPrice: newWeightedCost,
            stockByLocation: { ...(prod.stockByLocation || {}), [targetLocId]: newBranchStock },
            updatedAt: nowIso,
          });
          grnLines.push({
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            barcode: prod.barcode,
            receivedQty: recvQty,
            unitCost,
            previousStock: prevBranchStock,
            newStock: newBranchStock,
            previousBuyingPrice: prevCost,
            newWeightedBuyingPrice: newWeightedCost,
            lineTotal,
          });
          totalReceivedQty += recvQty;
          totalReceivedValue = roundCurrency2(totalReceivedValue + lineTotal);
        }

        const updatedPoItems = po.items.map((line) => {
          const match = validLines.find((v) => v.productId === line.productId);
          if (!match) return line;
          const nextCost = roundCurrency2(Number(match.unitCost));
          return {
            ...line,
            receivedQty: Number(line.receivedQty || 0) + Number(match.receivedQty),
            unitCost: nextCost,
            lineTotal: roundCurrency2(line.orderedQty * nextCost),
          };
        });
        const allComplete = updatedPoItems.every((l) => l.receivedQty >= l.orderedQty - 0.0001);
        const updatedPo: PurchaseOrder = {
          ...po,
          status: allComplete ? 'received' : 'partially_received',
          items: updatedPoItems,
          grnIds: [...(po.grnIds || []), grnId],
          updatedAt: nowIso,
        };
        const newGrn: GoodsReceivedNote = {
          id: grnId,
          businessId: activeBusinessId,
          locationId: targetLocId,
          locationName: targetLoc.name,
          grnNumber,
          purchaseOrderId: po.id,
          poNumber: po.poNumber,
          supplierId: po.supplierId,
          supplierName: po.supplierName,
          supplierInvoiceRef: params.supplierInvoiceRef,
          receivedAt: nowIso,
          receivedById: currentCashier.id,
          receivedByName: currentCashier.name,
          notes: params.notes,
          items: grnLines,
          totalReceivedQty,
          totalReceivedValue,
          createdAt: nowIso,
        };
        setAllProducts((prev) => prev.map((p) => prodUpdates.get(p.id) || p));
        setAllPurchaseOrders((prev) => prev.map((p) => (p.id === po.id ? updatedPo : p)));
        setAllGoodsReceivedNotes((prev) => [newGrn, ...prev]);
        void enqueueStockMovements(
          grnLines.map((line, idx) =>
            buildStockMovementEntry({
              id: `mov-${newGrn.id}-${idx}`,
              businessId: activeBusinessId,
              productId: line.productId,
              productName: line.productName,
              sku: line.sku,
              locationId: targetLocId,
              locationName: targetLoc.name,
              movementType: 'grn_receipt',
              previousQty: line.previousStock,
              deltaQty: line.receivedQty,
              newQty: line.newStock,
              unitCost: line.unitCost,
              referenceType: 'grn',
              referenceId: newGrn.id,
              referenceCode: newGrn.grnNumber,
              reason: `GRN received from ${po.supplierName} (PO #${po.poNumber})`,
              actorId: currentCashier.id,
              actorName: currentCashier.name,
              actorRole: currentCashier.role,
              occurredAt: nowIso,
            })
          )
        );
        setAllSuppliers((prev) =>
          prev.map((s) =>
            s.id === po.supplierId
              ? {
                  ...s,
                  totalInvoiced: roundCurrency2(Number(s.totalInvoiced || 0) + totalReceivedValue),
                  ordersCount: Number(s.ordersCount || 0) + 1,
                  lastDeliveryDate: nowIso,
                }
              : s
          )
        );
        soundFx.playSuccess();
        showToast(
          `GRN #${grnNumber} posted (${grnLines.length} SKUs received & weighted COGS updated)`,
          'success'
        );
        return { ok: true, grn: newGrn, updatedPo };
      }

      if (!isOnline) {
        const msg = 'Internet connection required to commit GRN stock and weighted-average cost atomically.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }

      const apiRes = await receiveGrnOnServer({
        businessId: activeBusinessId,
        locationId: targetLocId,
        locationName: targetLoc.name,
        purchaseOrderId: po.id,
        grnId,
        grnNumber,
        supplierInvoiceRef: params.supplierInvoiceRef,
        notes: params.notes,
        receivedById: currentCashier.id,
        receivedByName: currentCashier.name,
        allowOverReceive: params.allowOverReceive,
        items: params.items,
      });

      if (!apiRes.ok || !apiRes.grn || !apiRes.updatedPurchaseOrder) {
        showToast(apiRes.error || 'Failed to receive GRN delivery.', 'error');
        return { ok: false, error: apiRes.error || 'GRN commit failed.' };
      }

      if (apiRes.updatedProducts && apiRes.updatedProducts.length > 0) {
        const prodMap = new Map(apiRes.updatedProducts.map((p) => [p.id, p]));
        setAllProducts((prev) => prev.map((p) => prodMap.get(p.id) || p));
      }
      if (
        isOnline &&
        !isDemoBusinessId(activeBusinessId) &&
        auth.currentUser &&
        isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness, pricingTiersRef.current)
      ) {
        const env =
          targetLoc?.digitaxOverrideEnabled && targetLoc?.digitaxEnvironment
            ? targetLoc.digitaxEnvironment
            : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
        for (const line of apiRes.grn.items || []) {
          const recvQty = Number(line.receivedQty || 0);
          if (recvQty <= 0) continue;
          const syncedProd =
            apiRes.updatedProducts?.find((p) => p.id === line.productId) ||
            allProducts.find((p) => p.id === line.productId);
          if (!syncedProd?.digitaxItemId) continue;
          void digitaxService
            .adjustItemStock(
              {
                item_id: syncedProd.digitaxItemId,
                quantity: recvQty,
                action: 'ADD',
                movement_type: '02',
              },
              {
                businessId: activeBusinessId,
                locationId: targetLocId,
                environment: env,
              }
            )
            .catch(() => {});
        }
      }
      if (apiRes.updatedSupplier) {
        const updSup = apiRes.updatedSupplier;
        setAllSuppliers((prev) => prev.map((s) => (s.id === updSup.id ? updSup : s)));
      }
      setAllPurchaseOrders((prev) =>
        prev.map((p) => (p.id === apiRes.updatedPurchaseOrder!.id ? apiRes.updatedPurchaseOrder! : p))
      );
      setAllGoodsReceivedNotes((prev) =>
        prev.some((g) => g.id === apiRes.grn!.id) ? prev : [apiRes.grn!, ...prev]
      );

      if (apiRes.grn.items && apiRes.grn.items.length > 0) {
        void enqueueStockMovements(
          apiRes.grn.items
            .filter((line) => Number(line.receivedQty || 0) > 0)
            .map((line, idx) =>
              buildStockMovementEntry({
                id: `mov-${apiRes.grn!.id}-${idx}`,
                businessId: activeBusinessId,
                productId: line.productId,
                productName: line.productName,
                sku: line.sku,
                locationId: targetLocId,
                locationName: targetLoc.name,
                movementType: 'grn_receipt',
                previousQty: Number(line.previousStock ?? 0),
                deltaQty: Number(line.receivedQty || 0),
                newQty: Number(line.newStock ?? Number(line.previousStock ?? 0) + Number(line.receivedQty || 0)),
                unitCost: Number(line.unitCost ?? 0),
                referenceType: 'grn',
                referenceId: apiRes.grn!.id,
                referenceCode: apiRes.grn!.grnNumber,
                reason: `GRN received from ${po.supplierName} (PO #${po.poNumber})`,
                actorId: currentCashier.id,
                actorName: currentCashier.name,
                actorRole: currentCashier.role,
                occurredAt: apiRes.grn!.receivedAt || nowIso,
              })
            )
        );
      }

      logAdminActivity({
        category: 'inventory',
        action: 'receive_grn',
        description: `Received GRN #${apiRes.grn.grnNumber} against PO #${po.poNumber} (${apiRes.grn.totalReceivedQty} units, ${targetLoc.currency} ${apiRes.grn.totalReceivedValue.toFixed(2)})`,
        recordType: 'goods_received_note',
        recordId: apiRes.grn.id,
      });
      soundFx.playSuccess();
      showToast(
        `GRN #${apiRes.grn.grnNumber} received & weighted-average COGS updated!`,
        'success'
      );
      return { ok: true, grn: apiRes.grn, updatedPo: apiRes.updatedPurchaseOrder };
    },
    [
      can,
      purchaseOrders,
      locations,
      currentLocation,
      activeBusinessId,
      allProducts,
      currentCashier,
      isOnline,
      logAdminActivity,
      showToast,
    ]
  );

  const createStocktakeAudit = useCallback(
    async (params: {
      locationId?: string;
      scope: StocktakeScope;
      categoryFilter?: string;
      supplierIdFilter?: string;
      blindCount?: boolean;
      notes?: string;
    }): Promise<StocktakeAudit> => {
      if (!can('conductStocktake') && !can('manageInventory')) {
        throw new Error('You do not have permission to start a stocktake audit.');
      }
      const loc = locations.find((l) => l.id === (params.locationId || currentLocation.id)) || currentLocation;
      const nowIso = new Date().toISOString();
      const auditId = `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const auditNumber = `ST-${nowIso.slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;

      const scopedProducts = products.filter((p) => {
        if (p.isDeleted) return false;
        if (params.scope === 'category' && params.categoryFilter) {
          return p.category === params.categoryFilter;
        }
        if (params.scope === 'supplier' && params.supplierIdFilter) {
          return p.supplierId === params.supplierIdFilter;
        }
        if (params.scope === 'low_stock') {
          const qty = Number(p.stockByLocation?.[loc.id] ?? 0);
          return qty <= Number(p.reorderPoint ?? 5);
        }
        return true;
      });

      const lineItems: StocktakeLineItem[] = scopedProducts.map((p) => ({
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        barcode: p.barcode,
        category: p.category,
        buyingPrice: roundCurrency2(Number(p.buyingPrice || 0)),
        countedQty: null,
      }));

      const scopeLabel =
        params.scope === 'category'
          ? params.categoryFilter || 'Category'
          : params.scope === 'supplier'
          ? suppliers.find((s) => s.id === params.supplierIdFilter)?.name || 'Supplier'
          : params.scope === 'low_stock'
          ? 'Low Stock Watchlist'
          : 'Full Branch Catalog';

      const newAudit: StocktakeAudit = {
        id: auditId,
        businessId: activeBusinessId,
        locationId: loc.id,
        locationName: loc.name,
        auditNumber,
        scope: params.scope,
        scopeLabel,
        ...(params.categoryFilter ? { categoryFilter: params.categoryFilter } : {}),
        ...(params.supplierIdFilter ? { supplierIdFilter: params.supplierIdFilter } : {}),
        blindCount: params.blindCount !== false,
        status: 'in_progress',
        items: lineItems,
        totalSkus: lineItems.length,
        countedSkus: 0,
        totalVarianceUnits: 0,
        totalVarianceValue: 0,
        createdById: currentCashier.id,
        createdByName: currentCashier.name,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...(params.notes ? { notes: params.notes.trim() } : {}),
        isPendingCloudSync: !isDemoBusinessId(activeBusinessId) && !isOnline,
      };

      setAllStocktakeAudits((prev) => [newAudit, ...prev]);

      if (!isDemoBusinessId(activeBusinessId)) {
        if (isOnline && auth.currentUser) {
          saveStocktakeAuditToFirestore(newAudit).catch(() =>
            queueMutationToOutbox({
              businessId: activeBusinessId,
              collectionName: 'stocktake_audits',
              docId: auditId,
              operation: 'upsert',
              payload: newAudit,
              label: `Create Stocktake #${auditNumber}`,
            })
          );
        } else {
          void queueMutationToOutbox({
            businessId: activeBusinessId,
            collectionName: 'stocktake_audits',
            docId: auditId,
            operation: 'upsert',
            payload: newAudit,
            label: `Create Stocktake #${auditNumber}`,
          });
        }
      }

      showToast(
        `Stocktake #${auditNumber} started (${lineItems.length} SKUs · ${newAudit.blindCount ? 'Blind Mode' : 'Open Count'})`,
        'success'
      );
      return newAudit;
    },
    [
      can,
      locations,
      currentLocation,
      products,
      suppliers,
      activeBusinessId,
      currentCashier,
      isOnline,
      queueMutationToOutbox,
      showToast,
    ]
  );

  const updateStocktakeCount = useCallback(
    async (auditId: string, productId: string, countedQty: number | null): Promise<void> => {
      const target = stocktakeAudits.find((a) => a.id === auditId);
      if (!target || (target.status !== 'in_progress' && target.status !== 'rejected')) return;
      const nowIso = new Date().toISOString();
      const cleanQty =
        countedQty === null || countedQty === undefined || Number.isNaN(Number(countedQty))
          ? null
          : Math.max(0, Math.round(Number(countedQty) * 1000) / 1000);

      const updatedItems = target.items.map((line) =>
        line.productId === productId ? { ...line, countedQty: cleanQty } : line
      );
      const countedSkus = updatedItems.filter((l) => l.countedQty !== null && l.countedQty !== undefined).length;
      const updatedAudit: StocktakeAudit = {
        ...target,
        items: updatedItems,
        countedSkus,
        updatedAt: nowIso,
      };

      setAllStocktakeAudits((prev) => prev.map((a) => (a.id === auditId ? updatedAudit : a)));

      if (!isDemoBusinessId(activeBusinessId)) {
        if (isOnline && auth.currentUser) {
          saveStocktakeAuditToFirestore(updatedAudit).catch(() => {});
        } else {
          void queueMutationToOutbox({
            businessId: activeBusinessId,
            collectionName: 'stocktake_audits',
            docId: auditId,
            operation: 'upsert',
            payload: updatedAudit,
            label: `Update count on Stocktake #${target.auditNumber}`,
          });
        }
      }
    },
    [stocktakeAudits, activeBusinessId, isOnline, queueMutationToOutbox]
  );

  const submitStocktakeAuditForReview = useCallback(
    async (auditId: string): Promise<StocktakeAudit | null> => {
      const target = stocktakeAudits.find((a) => a.id === auditId);
      if (!target) return null;
      const countedCount = target.items.filter((l) => l.countedQty !== null && l.countedQty !== undefined).length;
      if (countedCount === 0) {
        showToast('Count at least one item before submitting for manager approval.', 'warning');
        return null;
      }

      const nowIso = new Date().toISOString();
      let totalVarianceUnits = 0;
      let totalVarianceValue = 0;

      const updatedItems: StocktakeLineItem[] = target.items.map((line) => {
        if (line.countedQty === null || line.countedQty === undefined) return line;
        const prod = products.find((p) => p.id === line.productId);
        const expected = Number(prod?.stockByLocation?.[target.locationId] ?? 0);
        const unitCost = Number(prod?.buyingPrice ?? line.buyingPrice ?? 0);
        const varianceQty = Math.round((Number(line.countedQty) - expected) * 1000) / 1000;
        const varianceValue = roundCurrency2(varianceQty * unitCost);
        totalVarianceUnits += varianceQty;
        totalVarianceValue = roundCurrency2(totalVarianceValue + varianceValue);
        return {
          ...line,
          buyingPrice: roundCurrency2(unitCost),
          expectedQtyAtSubmit: expected,
          varianceQty,
          varianceValue,
        };
      });

      const submittedAudit: StocktakeAudit = {
        ...target,
        status: 'pending_review',
        items: updatedItems,
        countedSkus: countedCount,
        totalVarianceUnits: Math.round(totalVarianceUnits * 1000) / 1000,
        totalVarianceValue,
        submittedById: currentCashier.id,
        submittedByName: currentCashier.name,
        submittedAt: nowIso,
        updatedAt: nowIso,
      };

      setAllStocktakeAudits((prev) => prev.map((a) => (a.id === auditId ? submittedAudit : a)));

      if (!isDemoBusinessId(activeBusinessId)) {
        if (isOnline && auth.currentUser) {
          saveStocktakeAuditToFirestore(submittedAudit).catch(() =>
            queueMutationToOutbox({
              businessId: activeBusinessId,
              collectionName: 'stocktake_audits',
              docId: auditId,
              operation: 'upsert',
              payload: submittedAudit,
              label: `Submit Stocktake #${target.auditNumber}`,
            })
          );
        } else {
          void queueMutationToOutbox({
            businessId: activeBusinessId,
            collectionName: 'stocktake_audits',
            docId: auditId,
            operation: 'upsert',
            payload: submittedAudit,
            label: `Submit Stocktake #${target.auditNumber}`,
          });
        }
      }

      soundFx.playPaymentSuccess();
      showToast(
        `Stocktake #${target.auditNumber} submitted for Manager variance approval`,
        'success'
      );
      return submittedAudit;
    },
    [
      stocktakeAudits,
      products,
      currentCashier,
      activeBusinessId,
      isOnline,
      queueMutationToOutbox,
      showToast,
    ]
  );

  const reviewStocktakeAudit = useCallback(
    async (params: {
      auditId: string;
      action: 'approve' | 'reject';
      reviewNotes?: string;
    }): Promise<{ ok: boolean; audit?: StocktakeAudit; error?: string }> => {
      if (!can('approveStocktake')) {
        const msg = 'Manager or Owner privileges are required to approve or return stocktakes.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }

      const target = stocktakeAudits.find((a) => a.id === params.auditId);
      if (!target) return { ok: false, error: 'Stocktake audit not found.' };

      if (isDemoBusinessId(activeBusinessId)) {
        const nowIso = new Date().toISOString();
        if (params.action === 'reject') {
          const rejected: StocktakeAudit = {
            ...target,
            status: 'rejected',
            reviewedById: currentCashier.id,
            reviewedByName: currentCashier.name,
            reviewedAt: nowIso,
            reviewNotes: params.reviewNotes,
            updatedAt: nowIso,
          };
          setAllStocktakeAudits((prev) => prev.map((a) => (a.id === target.id ? rejected : a)));
          showToast(`Stocktake #${target.auditNumber} returned for recount`, 'info');
          return { ok: true, audit: rejected };
        }

        const prodUpdates = new Map<string, Product>();
        let totalVarianceUnits = 0;
        let totalVarianceValue = 0;
        const updatedItems = target.items.map((line) => {
          if (line.countedQty === null || line.countedQty === undefined) return line;
          const prod = allProducts.find((p) => p.id === line.productId && p.businessId === activeBusinessId);
          const liveStock = Number(prod?.stockByLocation?.[target.locationId] ?? line.expectedQtyAtSubmit ?? 0);
          const unitCost = Number(prod?.buyingPrice ?? line.buyingPrice ?? 0);
          const varianceQty = Math.round((Number(line.countedQty) - liveStock) * 1000) / 1000;
          const varianceValue = roundCurrency2(varianceQty * unitCost);
          totalVarianceUnits += varianceQty;
          totalVarianceValue = roundCurrency2(totalVarianceValue + varianceValue);

          if (prod && Math.abs(varianceQty) > 0.0001) {
            prodUpdates.set(prod.id, {
              ...prod,
              stockByLocation: { ...(prod.stockByLocation || {}), [target.locationId]: Number(line.countedQty) },
              updatedAt: nowIso,
            });
          }
          return {
            ...line,
            expectedQtyAtApproval: liveStock,
            varianceQty,
            varianceValue,
          };
        });

        const approved: StocktakeAudit = {
          ...target,
          status: 'approved',
          items: updatedItems,
          totalVarianceUnits: Math.round(totalVarianceUnits * 1000) / 1000,
          totalVarianceValue,
          reviewedById: currentCashier.id,
          reviewedByName: currentCashier.name,
          reviewedAt: nowIso,
          reviewNotes: params.reviewNotes,
          updatedAt: nowIso,
        };
        if (prodUpdates.size > 0) {
          setAllProducts((prev) => prev.map((p) => prodUpdates.get(p.id) || p));
          void enqueueStockMovements(
            updatedItems
              .filter((line) => Math.abs(Number(line.varianceQty || 0)) > 0.0001)
              .map((line, idx) =>
                buildStockMovementEntry({
                  id: `mov-${target.id}-${idx}`,
                  businessId: activeBusinessId,
                  productId: line.productId,
                  productName: line.productName,
                  sku: line.sku,
                  locationId: target.locationId,
                  locationName: target.locationName,
                  movementType: 'stocktake_adjustment',
                  previousQty: Number(line.expectedQtyAtApproval ?? line.expectedQtyAtSubmit ?? 0),
                  deltaQty: Number(line.varianceQty || 0),
                  newQty: Number(line.countedQty ?? 0),
                  unitCost: Number(line.buyingPrice ?? 0),
                  referenceType: 'stocktake_audit',
                  referenceId: target.id,
                  referenceCode: target.auditNumber,
                  reason: params.reviewNotes || `Stocktake #${target.auditNumber} approved`,
                  actorId: currentCashier.id,
                  actorName: currentCashier.name,
                  actorRole: currentCashier.role,
                  authorizingSupervisorName: currentCashier.name,
                  occurredAt: nowIso,
                })
              )
          );
        }
        setAllStocktakeAudits((prev) => prev.map((a) => (a.id === target.id ? approved : a)));
        soundFx.playSuccess();
        showToast(
          `Stocktake #${target.auditNumber} approved (${prodUpdates.size} SKU stock levels updated)`,
          'success'
        );
        return { ok: true, audit: approved };
      }

      if (!isOnline) {
        const msg = 'Internet connection required to atomically approve and commit stocktake adjustments.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }

      const apiRes = await reviewStocktakeAuditOnServer({
        businessId: activeBusinessId,
        auditId: target.id,
        action: params.action,
        reviewerId: currentCashier.id,
        reviewerName: currentCashier.name,
        reviewNotes: params.reviewNotes,
      });

      if (!apiRes.ok || !apiRes.updatedAudit) {
        showToast(apiRes.error || 'Failed to review stocktake audit.', 'error');
        return { ok: false, error: apiRes.error };
      }

      if (apiRes.updatedProducts && apiRes.updatedProducts.length > 0) {
        const prodMap = new Map(apiRes.updatedProducts.map((p) => [p.id, p]));
        setAllProducts((prev) => prev.map((p) => prodMap.get(p.id) || p));
      }
      if (
        params.action === 'approve' &&
        isOnline &&
        !isDemoBusinessId(activeBusinessId) &&
        auth.currentUser &&
        isEtimsRelayEnabled(currentBusiness?.taxSettings, currentBusiness, pricingTiersRef.current)
      ) {
        const targetLoc = locations.find((l) => l.id === target.locationId);
        const env =
          targetLoc?.digitaxOverrideEnabled && targetLoc?.digitaxEnvironment
            ? targetLoc.digitaxEnvironment
            : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
        for (const line of apiRes.updatedAudit.items || []) {
          const varianceQty = roundCurrency2(Number(line.varianceQty || 0));
          if (Math.abs(varianceQty) <= 0.0001) continue;
          const syncedProd =
            apiRes.updatedProducts?.find((p) => p.id === line.productId) ||
            allProducts.find((p) => p.id === line.productId);
          if (!syncedProd?.digitaxItemId) continue;
          void digitaxService
            .adjustItemStock(
              {
                item_id: syncedProd.digitaxItemId,
                quantity: Math.abs(varianceQty),
                action: varianceQty > 0 ? 'ADD' : 'DEDUCT',
                movement_type: varianceQty > 0 ? '06' : '16',
              },
              {
                businessId: activeBusinessId,
                locationId: target.locationId,
                environment: env,
              }
            )
            .catch(() => {});
        }
      }
      setAllStocktakeAudits((prev) =>
        prev.map((a) => (a.id === apiRes.updatedAudit!.id ? apiRes.updatedAudit! : a))
      );

      if (params.action === 'approve' && apiRes.updatedAudit.items?.length) {
        const approvalMovements = apiRes.updatedAudit.items
          .filter((line) => Math.abs(Number(line.varianceQty || 0)) > 0.0001)
          .map((line, idx) =>
            buildStockMovementEntry({
              id: `mov-${target.id}-${idx}`,
              businessId: activeBusinessId,
              productId: line.productId,
              productName: line.productName,
              sku: line.sku,
              locationId: target.locationId,
              locationName: target.locationName,
              movementType: 'stocktake_adjustment',
              previousQty: Number(line.expectedQtyAtApproval ?? line.expectedQtyAtSubmit ?? 0),
              deltaQty: Number(line.varianceQty || 0),
              newQty: Number(line.countedQty ?? 0),
              unitCost: Number(line.buyingPrice ?? 0),
              referenceType: 'stocktake_audit',
              referenceId: target.id,
              referenceCode: target.auditNumber,
              reason: params.reviewNotes || `Stocktake #${target.auditNumber} approved`,
              actorId: currentCashier.id,
              actorName: currentCashier.name,
              actorRole: currentCashier.role,
              authorizingSupervisorName: currentCashier.name,
              occurredAt: apiRes.updatedAudit!.reviewedAt || new Date().toISOString(),
            })
          );
        if (approvalMovements.length > 0) {
          void enqueueStockMovements(approvalMovements);
        }
      }

      logAdminActivity({
        category: 'inventory',
        action: params.action === 'approve' ? 'approve_stocktake' : 'reject_stocktake',
        description: `${params.action === 'approve' ? 'Approved' : 'Returned'} Stocktake #${target.auditNumber} (${apiRes.updatedProducts?.length || 0} stock adjustments)`,
        recordType: 'stocktake_audit',
        recordId: target.id,
      });
      soundFx.playSuccess();
      showToast(
        params.action === 'approve'
          ? `Stocktake #${target.auditNumber} approved & branch stock updated!`
          : `Stocktake #${target.auditNumber} returned for recount.`,
        params.action === 'approve' ? 'success' : 'info'
      );
      return { ok: true, audit: apiRes.updatedAudit };
    },
    [can, stocktakeAudits, activeBusinessId, allProducts, currentCashier, isOnline, logAdminActivity, showToast]
  );

  const updateShiftSummarySettings = useCallback(
    async (settings: BusinessShiftSummarySettings): Promise<boolean> => {
      if (!currentBusiness) return false;
      const cleanEmails = Array.from(
        new Set(
          (settings.recipientEmails || [])
            .map((e) => String(e || '').trim().toLowerCase())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
        )
      ).slice(0, 10);
      const cleanSettings: BusinessShiftSummarySettings = {
        ...settings,
        recipientEmails: cleanEmails,
        whatsappPhone: settings.whatsappPhone ? settings.whatsappPhone.trim() : undefined,
        dailyEmailHour: Math.max(0, Math.min(23, Number(settings.dailyEmailHour ?? 21))),
        timezone: settings.timezone || 'Africa/Nairobi',
        updatedAt: new Date().toISOString(),
      };

      setBusinesses((prev) =>
        prev.map((b) =>
          b.id === activeBusinessId ? { ...b, shiftSummarySettings: cleanSettings } : b
        )
      );
      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        await updateBusinessInFirestore(activeBusinessId, {
          shiftSummarySettings: cleanSettings,
        }).catch((err) => console.warn('Shift summary settings Firestore sync:', err));
      }
      showToast('Shift & EOD Summary settings saved', 'success');
      return true;
    },
    [currentBusiness, activeBusinessId, isOnline, showToast]
  );

  const updateLowStockDigestSettings = useCallback(
    async (settings: BusinessLowStockDigestSettings): Promise<boolean> => {
      if (!currentBusiness) return false;
      const cleanEmails = Array.from(
        new Set(
          (settings.recipientEmails || [])
            .map((e) => String(e || '').trim().toLowerCase())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
        )
      ).slice(0, 10);
      const hourNum = Number(settings.dailyEmailHour);
      const thresholdNum = Number(settings.defaultThreshold);
      const maxItemsNum = Number(settings.maxItemsPerBranch);

      const cleanSettings: BusinessLowStockDigestSettings = {
        enabled: Boolean(settings.enabled),
        dailyEmailHour: Number.isFinite(hourNum)
          ? Math.max(0, Math.min(23, Math.floor(hourNum)))
          : 7,
        timezone: (settings.timezone || 'Africa/Nairobi').trim().slice(0, 64),
        recipientEmails: cleanEmails,
        useOverrideThreshold: Boolean(settings.useOverrideThreshold),
        defaultThreshold:
          Number.isFinite(thresholdNum) && thresholdNum >= 0
            ? Math.min(100000, Math.floor(thresholdNum))
            : 5,
        includeOutOfStockOnly: Boolean(settings.includeOutOfStockOnly),
        sendOnlyWhenAlertsExist: settings.sendOnlyWhenAlertsExist !== false,
        maxItemsPerBranch: Number.isFinite(maxItemsNum)
          ? Math.max(5, Math.min(100, Math.floor(maxItemsNum)))
          : 25,
        updatedAt: new Date().toISOString(),
        ...(currentUser?.name ? { updatedBy: currentUser.name.slice(0, 160) } : {}),
      };

      setBusinesses((prev) =>
        prev.map((b) =>
          b.id === activeBusinessId ? { ...b, lowStockDigestSettings: cleanSettings } : b
        )
      );
      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        await updateBusinessInFirestore(activeBusinessId, {
          lowStockDigestSettings: cleanSettings,
        }).catch((err) => console.warn('Low-stock digest settings Firestore sync:', err));
        void notifyLowStockDigestSettingsUpdated(activeBusinessId);
      }
      showToast('Daily low-stock digest settings saved', 'success');
      return true;
    },
    [currentBusiness, activeBusinessId, isOnline, currentUser?.name, showToast]
  );

  const refreshInventoryBatches = useCallback(
    async (force = false) => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId) || !isOnline || !auth.currentUser) {
        return;
      }
      const last = lastBatchesFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - last < 5 * 60_000) return;

      setIsBatchesLoading(true);
      try {
        const remote = await fetchInventoryBatchesFromFirestore(activeBusinessId, 1000);
        lastBatchesFetchRef.current[activeBusinessId] = Date.now();
        setAllInventoryBatches((prev) => [
          ...prev.filter((b) => b.businessId !== activeBusinessId),
          ...remote,
        ]);
      } finally {
        setIsBatchesLoading(false);
      }
    },
    [activeBusinessId, isOnline]
  );

  const addInventoryBatch = useCallback(
    async (params: {
      locationId: string;
      productId: string;
      batchNumber: string;
      expiryDate: string;
      quantity: number;
      unitCost?: number;
      supplierId?: string;
      supplierName?: string;
      sourceType?: 'manual' | 'grn' | 'opening';
      referenceCode?: string;
      notes?: string;
    }): Promise<InventoryBatch | null> => {
      const prod = allProducts.find((p) => p.id === params.productId);
      if (!prod) {
        showToast('Select a valid product for this batch.', 'warning');
        return null;
      }
      const cleanBatchNum = String(params.batchNumber || '').trim().slice(0, 64);
      const cleanExpiry = String(params.expiryDate || '').trim().slice(0, 10);
      const qty = Math.max(0, Number(params.quantity) || 0);
      if (!cleanBatchNum || !/^\d{4}-\d{2}-\d{2}$/.test(cleanExpiry) || qty <= 0) {
        showToast('Batch number, valid expiry date (YYYY-MM-DD), and quantity > 0 are required.', 'warning');
        return null;
      }

      const nowIso = new Date().toISOString();
      const batchId = `bat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const unitCost =
        params.unitCost !== undefined && Number.isFinite(Number(params.unitCost))
          ? Math.max(0, Number(params.unitCost))
          : Math.max(0, Number(prod.buyingPrice || 0));

      const record: InventoryBatch = {
        id: batchId,
        businessId: activeBusinessId,
        locationId: params.locationId || currentLocation.id,
        productId: prod.id,
        productName: prod.name.slice(0, 240),
        sku: String(prod.sku || '').slice(0, 120),
        batchNumber: cleanBatchNum,
        expiryDate: cleanExpiry,
        quantity: qty,
        initialQuantity: qty,
        unitCost,
        ...(params.supplierId ? { supplierId: params.supplierId } : prod.supplierId ? { supplierId: prod.supplierId } : {}),
        ...(params.supplierName ? { supplierName: params.supplierName.slice(0, 180) } : prod.supplierName ? { supplierName: prod.supplierName.slice(0, 180) } : {}),
        sourceType: params.sourceType || 'manual',
        ...(params.referenceCode ? { referenceCode: params.referenceCode.slice(0, 120) } : {}),
        ...(params.notes ? { notes: params.notes.slice(0, 500) } : {}),
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      setAllInventoryBatches((prev) => [record, ...prev]);

      // Auto-enable expiry tracking on the product when its first batch is logged
      if (!prod.trackExpiry) {
        updateProduct(prod.id, { trackExpiry: true });
      }

      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        await upsertInventoryBatchInFirestore(record);
      }
      showToast(`Batch ${cleanBatchNum} logged (Exp ${cleanExpiry}).`, 'success');
      return record;
    },
    [allProducts, activeBusinessId, currentLocation.id, isOnline, updateProduct, showToast]
  );

  const updateInventoryBatchStatus = useCallback(
    async (batchId: string, status: InventoryBatchStatus, notes?: string): Promise<boolean> => {
      const target = allInventoryBatches.find((b) => b.id === batchId && b.businessId === activeBusinessId);
      if (!target) return false;
      const nowIso = new Date().toISOString();
      const patch: Partial<InventoryBatch> = {
        status,
        updatedAt: nowIso,
        ...(notes !== undefined ? { notes: notes.slice(0, 500) } : {}),
      };
      setAllInventoryBatches((prev) =>
        prev.map((b) => (b.id === batchId ? { ...b, ...patch } : b))
      );
      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        await updateInventoryBatchInFirestore(batchId, patch);
      }
      showToast(`Batch ${target.batchNumber} marked as ${status.replace('_', ' ')}.`, 'info');
      return true;
    },
    [allInventoryBatches, activeBusinessId, isOnline, showToast]
  );

  const writeOffInventoryBatch = useCallback(
    async (params: {
      batchId: string;
      deductFromProductStock: boolean;
      reason?: string;
    }): Promise<boolean> => {
      const target = allInventoryBatches.find(
        (b) => b.id === params.batchId && b.businessId === activeBusinessId
      );
      if (!target) return false;

      const qtyToWriteOff = Math.max(0, Number(target.quantity) || 0);
      const nowIso = new Date().toISOString();
      const patch: Partial<InventoryBatch> = {
        status: 'written_off',
        quantity: 0,
        updatedAt: nowIso,
        notes: (params.reason || target.notes || 'Expired/damaged batch write-off').slice(0, 500),
      };

      setAllInventoryBatches((prev) =>
        prev.map((b) => (b.id === params.batchId ? { ...b, ...patch } : b))
      );

      if (params.deductFromProductStock && qtyToWriteOff > 0) {
        adjustStock(
          target.productId,
          target.locationId,
          -qtyToWriteOff,
          `Batch ${target.batchNumber} write-off${params.reason ? `: ${params.reason}` : ''}`
        );
      }

      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        await updateInventoryBatchInFirestore(params.batchId, patch);
      }
      showToast(
        `Batch ${target.batchNumber} written off (${qtyToWriteOff} units).`,
        'success'
      );
      return true;
    },
    [allInventoryBatches, activeBusinessId, adjustStock, isOnline, showToast]
  );

  const deleteInventoryBatch = useCallback(
    async (batchId: string): Promise<boolean> => {
      const target = allInventoryBatches.find((b) => b.id === batchId && b.businessId === activeBusinessId);
      if (!target) return false;
      setAllInventoryBatches((prev) => prev.filter((b) => b.id !== batchId));
      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        await deleteInventoryBatchFromFirestore(batchId);
      }
      showToast(`Batch ${target.batchNumber} removed.`, 'info');
      return true;
    },
    [allInventoryBatches, activeBusinessId, isOnline, showToast]
  );

  const sendShiftSummaryEmail = useCallback(
    async (params: {
      shift?: ShiftSession;
      snapshot?: ShiftSummarySnapshot;
      dispatchType?: 'shift_close' | 'daily_eod';
      recipients?: string[];
      locationId?: string;
      locationName?: string;
      dateKey?: string;
      silent?: boolean;
    }): Promise<{
      ok: boolean;
      dispatch?: ShiftSummaryDispatch;
      whatsappText?: string;
      error?: string;
    }> => {
      const dispatchType = params.dispatchType || 'shift_close';
      const targetLoc =
        locations.find((l) => l.id === (params.shift?.locationId || params.locationId)) ||
        currentLocation;
      const dateKey =
        params.dateKey ||
        params.shift?.closedAt?.slice(0, 10) ||
        new Date().toISOString().slice(0, 10);

      const snapshot: ShiftSummarySnapshot =
        params.snapshot ||
        (params.shift
          ? buildShiftSummarySnapshotFromShift({
              businessName: currentBusiness?.name || 'SokoPoS Store',
              locationName: targetLoc.name,
              shift: params.shift,
              transactions,
              grns: goodsReceivedNotes,
              audits: stocktakeAudits,
            })
          : {
              businessName: currentBusiness?.name || 'SokoPoS Store',
              locationName: params.locationName || targetLoc.name,
              dateKey,
              openingFloat: 0,
              cashSales: 0,
              cashRefunds: 0,
              mpesaSales: 0,
              cardSales: 0,
              storeCreditSales: 0,
              totalDrops: 0,
              totalExpenses: 0,
              expectedCash: 0,
              totalSales: 0,
              transactionCount: 0,
            });

      const cfgRecipients = currentBusiness?.shiftSummarySettings?.recipientEmails || [];
      const recipients =
        params.recipients && params.recipients.length > 0
          ? params.recipients
          : cfgRecipients.length > 0
          ? cfgRecipients
          : currentBusiness?.ownerEmail
          ? [currentBusiness.ownerEmail]
          : [];

      if (isDemoBusinessId(activeBusinessId)) {
        const previewDispatch: ShiftSummaryDispatch = {
          id: `disp-demo-${Date.now()}`,
          businessId: activeBusinessId,
          locationId: targetLoc.id,
          locationName: targetLoc.name,
          dispatchType,
          dateKey,
          ...(params.shift ? { shiftId: params.shift.id, shiftNumber: params.shift.shiftNumber } : {}),
          channel: 'email',
          recipients: recipients.length > 0 ? recipients : ['owner@demo-store.local'],
          status: 'sent',
          subject: `Demo Preview — ${snapshot.businessName} (${dateKey})`,
          summarySnapshot: snapshot,
          dispatchedAt: new Date().toISOString(),
          dispatchedByName: currentCashier.name,
        };
        setAllShiftSummaryDispatches((prev) => [previewDispatch, ...prev]);
        if (!params.silent) {
          showToast('Demo email preview logged in dispatch history.', 'success');
        }
        return { ok: true, dispatch: previewDispatch };
      }

      if (!isOnline) {
        const msg = 'Cannot send shift summary email while offline.';
        if (!params.silent) showToast(msg, 'warning');
        return { ok: false, error: msg };
      }

      const apiRes = await sendShiftSummaryEmailOnServer({
        businessId: activeBusinessId,
        locationId: targetLoc.id,
        locationName: targetLoc.name,
        dispatchType,
        dateKey,
        shiftId: params.shift?.id,
        shiftNumber: params.shift?.shiftNumber,
        recipients,
        currency: targetLoc.currency || currentBusiness?.currency || 'KES',
        snapshot,
        dispatchedByName: currentCashier.name,
      });

      if (apiRes.dispatch) {
        setAllShiftSummaryDispatches((prev) => [
          apiRes.dispatch!,
          ...prev.filter((d) => d.id !== apiRes.dispatch!.id),
        ]);
      }
      if (!params.silent) {
        if (apiRes.ok) {
          showToast(
            `Summary email sent to ${apiRes.dispatch?.recipients.join(', ') || 'configured recipients'}`,
            'success'
          );
        } else {
          showToast(apiRes.error || 'Email delivery failed (check Resend / recipients)', 'warning');
        }
      }
      return apiRes;
    },
    [
      locations,
      currentLocation,
      currentBusiness,
      transactions,
      goodsReceivedNotes,
      stocktakeAudits,
      activeBusinessId,
      currentCashier,
      isOnline,
      showToast,
    ]
  );

  const hasDiscountPermission = (cashier?: Cashier): boolean => {
    if (isSuperAdmin || currentUser?.role === 'business_owner' || currentUser?.role === 'super_admin') {
      return true;
    }
    const role = cashier?.role || currentCashier?.role;
    if (cashier?.canApplyDiscount === true) {
      return true;
    }
    return can('applyDiscounts', role);
  };

  const verifyManagerOverridePin = async (
    pin: string,
    managerId?: string
  ): Promise<{ success: boolean; managerName?: string; managerId?: string; managerRole?: string; error?: string }> => {
    const trimmed = pin.trim();
    if (!trimmed) {
      return { success: false, error: 'PIN is required' };
    }

    try {
      // Route manager override validation strictly through protected /api/auth/verify-pin route
      const serverResult = await verifyManagerOverrideViaServer({
        pin: trimmed,
        businessId: activeBusinessId,
        managerId,
      });

      if (serverResult.success) {
        return {
          success: true,
          managerName: serverResult.managerName,
          managerId: serverResult.managerId,
          managerRole: serverResult.managerRole,
        };
      }

      // If server returned specific error (e.g. rate limit lockout)
      if (serverResult.error) {
        return { success: false, error: serverResult.error };
      }
    } catch (err: any) {
      if (err?.message?.includes('locked') || err?.message?.includes('Too many')) {
        return { success: false, error: err.message };
      }
      console.warn('Server manager override validation notice:', err);
    }

    // Direct match against eligible managers with fallback hash if offline
    const eligibleManagers = allSystemUsers.filter(
      (u) =>
        u.businessId === activeBusinessId &&
        (u.role === 'manager' ||
          u.role === 'supervisor' ||
          u.role === 'business_owner' ||
          u.canApplyDiscount === true)
    );

    if (managerId) {
      const target = eligibleManagers.find((m) => m.id === managerId);
      if (!target) {
        return { success: false, error: 'Designated manager was not found' };
      }
      const isValid = await verifyPinOnServer(trimmed, target.pin);
      if (isValid) {
        return {
          success: true,
          managerName: target.name,
          managerId: target.id,
          managerRole: target.role,
        };
      }
      return { success: false, error: `Incorrect PIN for ${target.name}` };
    }

    for (const mgr of eligibleManagers) {
      try {
        const isValid = await verifyPinOnServer(trimmed, mgr.pin);
        if (isValid) {
          return {
            success: true,
            managerName: mgr.name,
            managerId: mgr.id,
            managerRole: mgr.role,
          };
        }
      } catch {
        // continue
      }
    }

    // Demo sandbox PIN fallback only (real tenants must verify against server bcrypt hashes)
    if (activeBusinessId === 'biz-demo' && trimmed === '1234') {
      return {
        success: true,
        managerName: 'Demo Manager',
        managerId: 'admin-demo',
        managerRole: 'business_owner',
      };
    }

    return { success: false, error: 'Invalid Manager or Supervisor PIN' };
  };

  const verifyAndExitSellingMode = async (
    pin: string
  ): Promise<{ success: boolean; verifiedBy?: string; error?: string }> => {
    const trimmed = pin.trim();
    if (!trimmed) {
      return { success: false, error: 'PIN is required to exit Selling Mode.' };
    }

    try {
      if (isCurrentCashierOwnerOrAdminAccount) {
        const ownerRes = await verifyOwnerPinViaServer(trimmed, currentCashier.businessId);
        if (ownerRes.valid) {
          setIsSellingMode(false);
          soundFx.playSuccess();
          showToast('Selling Mode exited — all tabs restored.', 'success');
          return { success: true, verifiedBy: currentCashier.name };
        }
        if (ownerRes.code === 'PIN_NOT_CONFIGURED') {
          setHasOwnerPin(false);
        }
      } else {
        const effectiveFallbackHash =
          currentCashier.pin && !isProtectedPin(currentCashier.pin)
            ? currentCashier.pin
            : currentCashier.businessId === 'biz-demo' &&
                (currentCashier.id.startsWith('user-owner-') ||
                  currentCashier.id.startsWith('super-admin-') ||
                  currentCashier.role === 'super_admin')
              ? DEFAULT_DEMO_OWNER_PIN_HASH
              : currentCashier.pin;

        const staffRes = await verifyStaffPinViaServer({
          pin: trimmed,
          cashierId: currentCashier.id,
          businessId: currentCashier.businessId,
          fallbackHash: effectiveFallbackHash,
        });

        if (staffRes.isValid) {
          setIsSellingMode(false);
          soundFx.playSuccess();
          showToast('Selling Mode exited — all tabs restored.', 'success');
          return { success: true, verifiedBy: currentCashier.name };
        }

        if (staffRes.error && (staffRes.error.includes('locked') || staffRes.error.includes('Too many'))) {
          soundFx.playError();
          return { success: false, error: staffRes.error };
        }
      }
    } catch (err: any) {
      if (err?.message?.includes('locked') || err?.message?.includes('Too many')) {
        soundFx.playError();
        return { success: false, error: err.message };
      }
    }

    const mgrRes = await verifyManagerOverridePin(trimmed);
    if (mgrRes.success) {
      setIsSellingMode(false);
      soundFx.playSuccess();
      showToast('Selling Mode exited — all tabs restored.', 'success');
      return { success: true, verifiedBy: mgrRes.managerName || 'Authorized Manager' };
    }

    soundFx.playError();
    return {
      success: false,
      error: 'Incorrect PIN. Enter your operator or manager PIN to exit Selling Mode.',
    };
  };

  // Unified Unknown-Barcode Quick-Add / Restricted Notice State
  const [unknownBarcodePrompt, setUnknownBarcodePrompt] = useState<{
    isOpen: boolean;
    barcode: string | null;
    metadata: ScannerBurstMetadata | null;
    source: 'hardware' | 'camera' | 'search' | 'manual' | null;
  }>({
    isOpen: false,
    barcode: null,
    metadata: null,
    source: null,
  });

  const openUnknownBarcodeModal = useCallback(
    (
      rawBarcode: string,
      options?: {
        metadata?: ScannerBurstMetadata | null;
        source?: 'hardware' | 'camera' | 'search' | 'manual';
        silent?: boolean;
      }
    ) => {
      const clean = rawBarcode.trim().replace(/^['"]+|['"]+$/g, '');
      if (!clean) return;
      if (isSellingMode) {
        soundFx.playError();
        showToast(
          `Barcode "${clean}" is not in catalog. Exit Selling Mode to add new products.`,
          'error'
        );
        return;
      }
      const canManage = isSuperAdmin || can('manageInventory');
      if (!options?.silent) {
        if (canManage) {
          soundFx.playBeep(340, 0.14);
          showToast(
            `Barcode "${clean}" is not in ${currentBusiness?.name || 'store'} catalog. Quick-Add opened.`,
            'info'
          );
        } else {
          soundFx.playError();
          showToast(
            `Barcode "${clean}" is not in catalog. Ask a manager or inventory clerk to add it.`,
            'error'
          );
        }
      }
      setUnknownBarcodePrompt({
        isOpen: true,
        barcode: clean,
        metadata: options?.metadata || null,
        source: options?.source || 'manual',
      });
    },
    [can, currentBusiness?.name, isSellingMode, isSuperAdmin, showToast]
  );

  const closeUnknownBarcodeModal = useCallback(() => {
    setUnknownBarcodePrompt({
      isOpen: false,
      barcode: null,
      metadata: null,
      source: null,
    });
  }, []);

  // Barcode Handler
  const handleBarcodeScanned = (barcode: string, productOverride?: Product): {
    success: boolean;
    message: string;
    product?: Product;
    reason?: 'found' | 'not_found' | 'out_of_stock' | 'max_stock' | 'no_shift' | 'empty';
  } => {
    // Strict Guardrail: Barcode scanning & item entry require an open shift session
    if (!activeShift || activeShift.status !== 'open') {
      soundFx.playError();
      showToast(
        'Scan Blocked: An active shift session is required before scanning items or initiating sales. Please open a shift first.',
        'error'
      );
      setIsShiftModalOpen(true);
      return { success: false, message: 'No active shift session open', reason: 'no_shift' };
    }

    const trimmed = barcode.trim().replace(/^['"]+|['"]+$/g, '');
    if (!trimmed) {
      return { success: false, message: 'Empty barcode entered', reason: 'empty' };
    }

    const cleanCode = trimmed.replace(/\s+/g, '');
    const cleanLower = cleanCode.toLowerCase();

    // 1. Direct match on barcode or SKU (or freshly fetched cloud match)
    let match = productOverride || products.find(
      (p) =>
        p.barcode === cleanCode ||
        p.sku.toLowerCase() === cleanLower ||
        p.barcode.replace(/\s+/g, '') === cleanCode
    );

    // 2. Flexible match for UPC-A (12-digit) vs EAN-13 (13-digit with leading zero)
    if (!match) {
      if (cleanCode.length === 12) {
        const withLeadingZero = '0' + cleanCode;
        match = products.find((p) => p.barcode === withLeadingZero);
      } else if (cleanCode.length === 13 && cleanCode.startsWith('0')) {
        const withoutLeadingZero = cleanCode.substring(1);
        match = products.find((p) => p.barcode === withoutLeadingZero);
      }
    }

    if (match) {
      const currLocStock = match.stockByLocation[currentLocation.id] ?? 0;

      // Strict Rule: A product with zero (0) stock size cannot be sold
      if (currLocStock <= 0) {
        soundFx.playError();
        showToast(
          `Cannot sell "${match.name}": Out of stock (0 units at ${currentLocation.name}).`,
          'error'
        );
        return {
          success: false,
          message: `Out of stock: "${match.name}" has 0 stock and cannot be sold.`,
          product: match,
          reason: 'out_of_stock',
        };
      }

      const currentCart = checkoutBridgeRef.current?.getCart() ?? [];
      const inCart = currentCart.find((c) => c.productId === match.id);
      if (inCart && inCart.quantity + 1 > currLocStock) {
        soundFx.playError();
        showToast(
          `Cannot add more units of "${match.name}". Max available stock (${currLocStock}) reached.`,
          'warning'
        );
        return {
          success: false,
          message: `Max stock reached for "${match.name}".`,
          product: match,
          reason: 'max_stock',
        };
      }

      soundFx.playBarcodeBeep();
      Haptics.scanSuccess();
      checkoutBridgeRef.current?.addToCart(match, 1);
      showToast(`+1 ${match.name} added to cart (${currentLocation.currency} ${match.sellingPrice})`, 'success');
      return { success: true, message: `Scanned: ${match.name}`, product: match, reason: 'found' };
    }

    return {
      success: false,
      message: `Barcode "${trimmed}" not found in ${currentBusiness.name} catalog`,
      reason: 'not_found',
    };
  };

  const persistRegisteredDigitaxProducts = useCallback(
    (
      registeredProducts: Array<{
        productId: string;
        digitaxItemId: string;
        etimsItemCode?: string;
        taxTypeCode: Product['taxTypeCode'];
        itemClassCode?: string;
        packageUnitCode?: string;
        quantityUnitCode?: string;
        digitaxSyncedAt: string;
        digitaxSyncedEnv?: Product['digitaxSyncedEnv'];
        digitaxSyncedBranchId?: string;
      }>
    ) => {
      if (!registeredProducts || registeredProducts.length === 0) return;
      const byId = new Map(registeredProducts.map((r) => [r.productId, r]));
      const updatedForOutbox: Product[] = [];

      setAllProducts((prev) =>
        prev.map((prod) => {
          const reg = byId.get(prod.id);
          if (!reg) return prod;
          const nextProd: Product = {
            ...prod,
            digitaxItemId: reg.digitaxItemId,
            etimsItemCode: reg.etimsItemCode ?? prod.etimsItemCode,
            taxTypeCode: reg.taxTypeCode ?? prod.taxTypeCode,
            itemClassCode: resolvePreservedProductItemClassCode(
              prod.itemClassCode,
              reg.itemClassCode
            ),
            packageUnitCode: reg.packageUnitCode ?? prod.packageUnitCode,
            quantityUnitCode: reg.quantityUnitCode ?? prod.quantityUnitCode,
            digitaxSyncedAt: reg.digitaxSyncedAt,
            digitaxSyncedEnv: reg.digitaxSyncedEnv ?? prod.digitaxSyncedEnv,
            digitaxSyncedBranchId: reg.digitaxSyncedBranchId ?? prod.digitaxSyncedBranchId,
            updatedAt: new Date().toISOString(),
          };
          updatedForOutbox.push(nextProd);
          return nextProd;
        })
      );
      if (updatedForOutbox.length > 0 && updatedForOutbox[0]?.businessId && !isDemoBusinessId(updatedForOutbox[0].businessId)) {
        void scheduleR2MirrorPatch(updatedForOutbox[0].businessId, {
          upserts: updatedForOutbox,
          source: 'catalog_mutation',
        });
      }

      updatedForOutbox.forEach((p) => {
        if (!isDemoBusinessId(p.businessId)) {
          void queueMutationToOutbox({
            businessId: p.businessId,
            collectionName: 'products',
            docId: p.id,
            operation: 'upsert',
            payload: p,
            label: `Digitax SKU ${p.name}`,
          });
        }
      });
    },
    [queueMutationToOutbox]
  );

  const transmitSaleToDigitax = useCallback(
    async (
      tx: Transaction,
      options: { buyerPin?: string; buyerName?: string; fromOutbox?: boolean } = {}
    ): Promise<OutboxDispatchResult> => {
      const latestTx = allTransactionsRef.current.find((t) => t.id === tx.id) || tx;
      if (isDemoBusinessId(latestTx.businessId)) {
        return { status: 'acked' };
      }

      const biz = currentBusinessRef.current;
      if (!isEtimsRelayEnabled(biz?.taxSettings, biz, pricingTiersRef.current)) {
        return { status: 'acked' };
      }
      const txLoc = allLocationsRef.current.find((l) => l.id === latestTx.locationId);
      const env =
        txLoc?.digitaxOverrideEnabled && txLoc?.digitaxEnvironment
          ? txLoc.digitaxEnvironment
          : biz?.taxSettings?.digitaxEnvironment || 'sandbox';
      const configuredTaxPin =
        (txLoc?.digitaxOverrideEnabled && txLoc?.digitaxKraPin) ||
        biz?.taxSettings?.taxNumber ||
        biz?.taxNumber ||
        undefined;
      const isBranchOverrideActive = Boolean(
        txLoc?.digitaxOverrideEnabled && txLoc?.digitaxHasApiKey
      );
      const digitaxScope = {
        environment: env,
        businessId: latestTx.businessId,
        locationId: latestTx.locationId,
      };
      const attemptCount = (latestTx.etimsData?.attemptCount || 0) + 1;
      const attemptIso = new Date().toISOString();

      const applyEtimsPatchToTx = (updatedEtims: DigitaxEtimsData, persistCloud: boolean) => {
        const patchedTx: Transaction = { ...latestTx, etimsData: updatedEtims };
        setAllTransactions((prev) =>
          prev.map((t) => (t.id === latestTx.id ? { ...t, etimsData: updatedEtims } : t))
        );
        setActiveReceipt((prev) =>
          prev?.id === latestTx.id ? { ...prev, etimsData: updatedEtims } : prev
        );
        if (persistCloud && auth.currentUser) {
          void queueMutationToOutbox({
            businessId: latestTx.businessId,
            collectionName: 'transactions',
            docId: latestTx.id,
            operation: 'upsert',
            payload: patchedTx,
            label: `Sale eTIMS ${latestTx.receiptNumber}`,
          });
        }
      };

      const enqueueSaleEtimsOutbox = (reason?: string) => {
        void queueMutationToOutbox({
          businessId: latestTx.businessId,
          collectionName: 'etims_sales',
          docId: latestTx.id,
          operation: 'upsert',
          payload: {
            transactionId: latestTx.id,
            receiptNumber: latestTx.receiptNumber,
            buyerPin: options.buyerPin || latestTx.etimsData?.customerTin,
            reason,
            tx: latestTx,
          },
          label: `eTIMS Sale ${latestTx.receiptNumber}`,
          immediateDispatch: false,
        });
      };

      if (!isOnlineRef.current || !auth.currentUser) {
        if (!options.fromOutbox) {
          enqueueSaleEtimsOutbox('Offline terminal');
        }
        return {
          status: 'skipped_offline_or_quota',
          reason: 'Terminal offline or unauthenticated for Digitax transmission',
        };
      }

      try {
        let finalSale;
        if (latestTx.etimsData?.saleId && latestTx.etimsData.status !== 'COMPLETED') {
          finalSale = await digitaxService.pollSaleCompletion(
            latestTx.etimsData.saleId,
            4,
            1000,
            digitaxScope
          );
        } else {
          const catalog = allProductsRef.current;
          const { resolvedItemIdsByProductId, registeredProducts } =
            await digitaxService.ensureProductsRegisteredForSale({
              items: latestTx.items,
              productsCatalog: catalog,
              locationId: latestTx.locationId,
              businessId: latestTx.businessId,
              taxSettings: biz?.taxSettings,
              environment: env,
              isBranchOverrideActive,
            });

          persistRegisteredDigitaxProducts(registeredProducts);

          const effectiveBuyerPin = options.buyerPin || latestTx.etimsData?.customerTin;
          const effectiveBuyerName =
            options.buyerName?.trim() ||
            latestTx.etimsData?.customerName?.trim() ||
            latestTx.customerName?.trim() ||
            undefined;
          const payload = digitaxService.mapTransactionToEtims({
            tx: {
              ...latestTx,
              ...(effectiveBuyerName ? { customerName: effectiveBuyerName } : {}),
            },
            productsCatalog: catalog,
            resolvedItemIdsByProductId,
            taxSettings: biz?.taxSettings,
            buyerPin: effectiveBuyerPin,
          });

          let saleResp;
          try {
            saleResp = await digitaxService.createSale(payload, {
              environment: env,
              expectedTaxPin: configuredTaxPin,
              businessId: latestTx.businessId,
              locationId: latestTx.locationId,
            });
          } catch (saleErr: any) {
            const errMsg = String(saleErr?.message || '');
            if (!/not enough stock/i.test(errMsg)) throw saleErr;
            const adjustedCount = await digitaxService.reconcileProductsStockForSale({
              saleItems: payload.items.map((it) => ({ id: it.id, quantity: it.quantity })),
              productsCatalog: allProductsRef.current,
              resolvedItemIdsByProductId,
              locationId: latestTx.locationId,
              businessId: latestTx.businessId,
              environment: env,
            });
            if (adjustedCount === 0) throw saleErr;
            saleResp = await digitaxService.createSale(payload, {
              environment: env,
              expectedTaxPin: configuredTaxPin,
              businessId: latestTx.businessId,
              locationId: latestTx.locationId,
            });
          }

          finalSale = saleResp?.id
            ? await digitaxService.pollSaleCompletion(saleResp.id, 6, 1200, digitaxScope)
            : saleResp;
        }

        const isSigned = Boolean(
          finalSale &&
            (finalSale.receipt_signature ||
              finalSale.status === 'COMPLETED' ||
              (finalSale.invoice_number !== undefined &&
                finalSale.invoice_number !== null &&
                finalSale.etims_url))
        );
        const resolvedStatus: DigitaxEtimsData['status'] = isSigned
          ? 'COMPLETED'
          : finalSale?.status === 'FAILED'
          ? 'FAILED'
          : 'PENDING';

        const updatedEtims: DigitaxEtimsData = {
          ...latestTx.etimsData,
          saleId: finalSale?.id || latestTx.etimsData?.saleId,
          traderInvoiceNumber:
            finalSale?.trader_invoice_number ||
            latestTx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestTx.receiptNumber),
          cuSerialNumber: finalSale?.serial_number || latestTx.etimsData?.cuSerialNumber,
          cuInvoiceNumber: finalSale?.invoice_number ?? latestTx.etimsData?.cuInvoiceNumber,
          receiptNumber: finalSale?.receipt_number ?? latestTx.etimsData?.receiptNumber,
          internalData: finalSale?.internal_data || latestTx.etimsData?.internalData,
          receiptSignature: finalSale?.receipt_signature || latestTx.etimsData?.receiptSignature,
          etimsUrl: finalSale?.etims_url || latestTx.etimsData?.etimsUrl,
          offlineUrl: finalSale?.offline_url || latestTx.etimsData?.offlineUrl,
          status: resolvedStatus,
          taxPin: sanitizeKraPinForFirestore(
            configuredTaxPin || latestTx.etimsData?.taxPin,
            { clearInvalidWithEmptyString: true }
          ),
          customerTin: sanitizeKraPinForFirestore(
            finalSale?.customer_pin ||
              finalSale?.customer_tin ||
              options.buyerPin ||
              latestTx.etimsData?.customerTin,
            { clearInvalidWithEmptyString: true }
          ),
          customerName:
            finalSale?.customer_name ||
            options.buyerName?.trim() ||
            latestTx.etimsData?.customerName ||
            latestTx.customerName ||
            undefined,
          verifiedAt: isSigned ? new Date().toISOString() : undefined,
          attemptCount,
          lastAttemptAt: attemptIso,
          lastError:
            resolvedStatus === 'FAILED'
              ? 'KRA Control Unit rejected invoice during signing'
              : undefined,
          isPartnerVerified: isSigned,
        };

        applyEtimsPatchToTx(updatedEtims, true);

        if (resolvedStatus === 'COMPLETED') {
          const outboxKey = `etims_sales:${latestTx.id}`;
          if (!options.fromOutbox) {
            await removeOutboxEntries([outboxKey]).catch(() => {});
            setOutboxItems((prev) => prev.filter((o) => o.id !== outboxKey));
          }
          return { status: 'acked' };
        }

        if (resolvedStatus === 'FAILED') {
          return {
            status: 'failed',
            retryable: false,
            error: updatedEtims.lastError || 'Rejected by KRA Control Unit',
            errorCode: 'ETIMS_REJECTED',
          };
        }

        if (!options.fromOutbox) {
          enqueueSaleEtimsOutbox('Awaiting KRA Control Unit signature');
        }
        return {
          status: 'failed',
          retryable: true,
          error: 'Invoice queued; awaiting KRA Control Unit signature completion',
          errorCode: 'ETIMS_PENDING_SIGNATURE',
        };
      } catch (err: any) {
        const retryable = err instanceof DigitaxApiError ? err.retryable : true;
        const errCode = err instanceof DigitaxApiError ? err.code : 'DIGITAX_ERROR';
        const errMsg = err?.message || 'Failed to transmit sale to Digitax eTIMS';

        const updatedEtims: DigitaxEtimsData = {
          ...latestTx.etimsData,
          traderInvoiceNumber:
            latestTx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestTx.receiptNumber),
          taxPin: sanitizeKraPinForFirestore(
            configuredTaxPin || latestTx.etimsData?.taxPin,
            { clearInvalidWithEmptyString: true }
          ),
          ...(latestTx.etimsData?.customerTin !== undefined
            ? {
                customerTin: sanitizeKraPinForFirestore(latestTx.etimsData.customerTin, {
                  clearInvalidWithEmptyString: true,
                }),
              }
            : {}),
          status: retryable ? 'PENDING' : 'FAILED',
          attemptCount,
          lastAttemptAt: attemptIso,
          lastError: errMsg,
          isPartnerVerified: false,
        };

        applyEtimsPatchToTx(updatedEtims, true);

        if (!options.fromOutbox && retryable) {
          enqueueSaleEtimsOutbox(errMsg);
        }

        return {
          status: 'failed',
          retryable,
          error: errMsg,
          errorCode: errCode,
        };
      }
    },
    [persistRegisteredDigitaxProducts, queueMutationToOutbox]
  );

  const transmitCreditNoteToDigitax = useCallback(
    async (
      tx: Transaction,
      refund: RefundRecord,
      options: { fromOutbox?: boolean } = {}
    ): Promise<OutboxDispatchResult> => {
      const latestTx = allTransactionsRef.current.find((t) => t.id === tx.id) || tx;
      const latestRefund = latestTx.refunds?.find((r) => r.id === refund.id) || refund;
      if (isDemoBusinessId(latestTx.businessId)) {
        return { status: 'acked' };
      }

      const biz = currentBusinessRef.current;
      if (!isEtimsRelayEnabled(biz?.taxSettings, biz, pricingTiersRef.current)) {
        return { status: 'acked' };
      }
      const txLoc = allLocationsRef.current.find((l) => l.id === latestTx.locationId);
      const env =
        txLoc?.digitaxOverrideEnabled && txLoc?.digitaxEnvironment
          ? txLoc.digitaxEnvironment
          : biz?.taxSettings?.digitaxEnvironment || 'sandbox';
      const configuredTaxPin =
        (txLoc?.digitaxOverrideEnabled && txLoc?.digitaxKraPin) ||
        biz?.taxSettings?.taxNumber ||
        biz?.taxNumber ||
        undefined;
      const isBranchOverrideActive = Boolean(
        txLoc?.digitaxOverrideEnabled && txLoc?.digitaxHasApiKey
      );
      const digitaxScope = {
        environment: env,
        businessId: latestTx.businessId,
        locationId: latestTx.locationId,
      };
      const attemptCount = (latestRefund.etimsCreditNote?.attemptCount || 0) + 1;
      const attemptIso = new Date().toISOString();
      const outboxDocId = `${latestTx.id}::${latestRefund.id}`;

      const applyCreditNotePatch = (cn: DigitaxCreditNoteData, persistCloud: boolean) => {
        const updatedTx: Transaction = {
          ...latestTx,
          refunds: (latestTx.refunds || []).map((r) =>
            r.id === latestRefund.id ? { ...r, etimsCreditNote: cn } : r
          ),
        };
        const updatedRefund: RefundRecord = { ...latestRefund, etimsCreditNote: cn };

        setAllTransactions((prev) =>
          prev.map((t) => (t.id === latestTx.id ? updatedTx : t))
        );
        setActiveReceipt((prev) =>
          prev?.id === latestTx.id ? updatedTx : prev
        );
        setActiveRefundReceipt((prev) =>
          prev && prev.refund.id === latestRefund.id
            ? { refund: updatedRefund, originalTx: updatedTx }
            : prev
        );
        if (persistCloud && auth.currentUser) {
          void queueMutationToOutbox({
            businessId: latestTx.businessId,
            collectionName: 'transactions',
            docId: latestTx.id,
            operation: 'upsert',
            payload: updatedTx,
            label: `Credit Note ${latestRefund.refundNumber}`,
          });
        }
      };

      const enqueueCreditNoteOutbox = (reason?: string) => {
        void queueMutationToOutbox({
          businessId: latestTx.businessId,
          collectionName: 'etims_credit_notes',
          docId: outboxDocId,
          operation: 'upsert',
          payload: {
            transactionId: latestTx.id,
            refundId: latestRefund.id,
            refundNumber: latestRefund.refundNumber,
            reason,
            refund: latestRefund,
            originalTx: latestTx,
          },
          label: `eTIMS Credit Note ${latestRefund.refundNumber}`,
          immediateDispatch: false,
        });
      };

      const saleQueuedInOutbox = outboxItemsRef.current.some(
        (e) => e.id === `etims_sales:${latestTx.id}`
      );
      const originalSaleMissingFiscalLink =
        saleQueuedInOutbox ||
        (!latestTx.etimsData?.saleId &&
          !latestTx.etimsData?.cuInvoiceNumber &&
          latestTx.etimsData?.status !== 'COMPLETED');

      if (originalSaleMissingFiscalLink) {
        const waitingCn: DigitaxCreditNoteData = {
          ...latestRefund.etimsCreditNote,
          status: 'PENDING',
          traderInvoiceNumber:
            latestRefund.etimsCreditNote?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestRefund.refundNumber),
          originalTraderInvoiceNumber:
            latestTx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestTx.receiptNumber),
          lastAttemptAt: attemptIso,
          lastError: 'Waiting for original sale KRA fiscalization before issuing Credit Note',
        };
        applyCreditNotePatch(waitingCn, false);
        if (!options.fromOutbox) {
          enqueueCreditNoteOutbox(waitingCn.lastError);
        }
        return {
          status: 'skipped_offline_or_quota',
          reason: waitingCn.lastError || 'Waiting for original sale KRA fiscalization',
        };
      }

      if (!isOnlineRef.current || !auth.currentUser) {
        if (!options.fromOutbox) {
          enqueueCreditNoteOutbox('Offline terminal');
        }
        return {
          status: 'skipped_offline_or_quota',
          reason: 'Terminal offline or unauthenticated for Digitax Credit Note',
        };
      }

      try {
        let finalCn;
        if (
          latestRefund.etimsCreditNote?.creditNoteId &&
          latestRefund.etimsCreditNote.status !== 'COMPLETED'
        ) {
          finalCn = await digitaxService.pollCreditNoteCompletion(
            latestRefund.etimsCreditNote.creditNoteId,
            5,
            1000,
            digitaxScope
          );
        } else {
          const catalog = allProductsRef.current;
          const refundSkuItems = latestRefund.items.map((ri) => ({
            productId: ri.productId,
            productName: ri.productName,
            sku: ri.sku,
            unitPrice: ri.unitPrice,
            taxRate: ri.taxRate,
            taxTypeCode: ri.taxTypeCode,
          }));

          const { resolvedItemIdsByProductId, registeredProducts } =
            await digitaxService.ensureProductsRegisteredForSale({
              items: refundSkuItems,
              productsCatalog: catalog,
              locationId: latestTx.locationId,
              businessId: latestTx.businessId,
              taxSettings: biz?.taxSettings,
              environment: env,
              isBranchOverrideActive,
            });

          persistRegisteredDigitaxProducts(registeredProducts);

          const payload = digitaxService.mapRefundToCreditNote({
            refund: latestRefund,
            originalTx: latestTx,
            productsCatalog: catalog,
            resolvedItemIdsByProductId,
            taxSettings: biz?.taxSettings,
          });

          const cnResp = await digitaxService.createCreditNote(payload, {
            environment: env,
            expectedTaxPin: configuredTaxPin,
            businessId: latestTx.businessId,
            locationId: latestTx.locationId,
          });

          finalCn = cnResp?.id
            ? await digitaxService.pollCreditNoteCompletion(cnResp.id, 5, 1200, digitaxScope)
            : cnResp;
        }

        const isSigned = Boolean(
          finalCn &&
            (finalCn.receipt_signature ||
              finalCn.status === 'COMPLETED' ||
              (finalCn.invoice_number !== undefined &&
                finalCn.invoice_number !== null &&
                finalCn.etims_url))
        );
        const resolvedStatus: DigitaxCreditNoteData['status'] = isSigned
          ? 'COMPLETED'
          : finalCn?.status === 'FAILED'
          ? 'FAILED'
          : 'PENDING';

        const updatedCn: DigitaxCreditNoteData = {
          ...latestRefund.etimsCreditNote,
          creditNoteId: finalCn?.id || latestRefund.etimsCreditNote?.creditNoteId,
          saleId: latestTx.etimsData?.saleId || latestRefund.etimsCreditNote?.saleId,
          originalTraderInvoiceNumber:
            latestTx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestTx.receiptNumber),
          traderInvoiceNumber:
            finalCn?.trader_invoice_number ||
            latestRefund.etimsCreditNote?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestRefund.refundNumber),
          cuSerialNumber: finalCn?.serial_number || latestRefund.etimsCreditNote?.cuSerialNumber,
          cuInvoiceNumber: finalCn?.invoice_number ?? latestRefund.etimsCreditNote?.cuInvoiceNumber,
          receiptNumber: finalCn?.receipt_number ?? latestRefund.etimsCreditNote?.receiptNumber,
          receiptSignature: finalCn?.receipt_signature || latestRefund.etimsCreditNote?.receiptSignature,
          internalData: finalCn?.internal_data || latestRefund.etimsCreditNote?.internalData,
          etimsUrl: finalCn?.etims_url || latestRefund.etimsCreditNote?.etimsUrl,
          offlineUrl: finalCn?.offline_url || latestRefund.etimsCreditNote?.offlineUrl,
          reasonCode:
            latestRefund.etimsCreditNote?.reasonCode ||
            deriveKraCreditNoteReasonCode(
              latestRefund.refundReason,
              latestRefund.items.some((ri) => !ri.restockToInventory)
            ),
          status: resolvedStatus,
          verifiedAt: isSigned ? new Date().toISOString() : undefined,
          attemptCount,
          lastAttemptAt: attemptIso,
          lastError:
            resolvedStatus === 'FAILED'
              ? 'KRA Control Unit rejected credit note'
              : undefined,
        };

        applyCreditNotePatch(updatedCn, true);

        if (resolvedStatus === 'COMPLETED') {
          const key = `etims_credit_notes:${outboxDocId}`;
          if (!options.fromOutbox) {
            await removeOutboxEntries([key]).catch(() => {});
            setOutboxItems((prev) => prev.filter((o) => o.id !== key));
          }
          return { status: 'acked' };
        }

        if (resolvedStatus === 'FAILED') {
          return {
            status: 'failed',
            retryable: false,
            error: updatedCn.lastError || 'Rejected by KRA Credit Note API',
            errorCode: 'ETIMS_CREDIT_NOTE_REJECTED',
          };
        }

        if (!options.fromOutbox) {
          enqueueCreditNoteOutbox('Awaiting KRA Credit Note signature');
        }
        return {
          status: 'failed',
          retryable: true,
          error: 'Credit note queued; awaiting KRA signature',
          errorCode: 'ETIMS_PENDING_SIGNATURE',
        };
      } catch (err: any) {
        const retryable = err instanceof DigitaxApiError ? err.retryable : true;
        const errCode = err instanceof DigitaxApiError ? err.code : 'DIGITAX_ERROR';
        const errMsg = err?.message || 'Failed to transmit KRA Credit Note to Digitax';

        const updatedCn: DigitaxCreditNoteData = {
          ...latestRefund.etimsCreditNote,
          traderInvoiceNumber:
            latestRefund.etimsCreditNote?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestRefund.refundNumber),
          originalTraderInvoiceNumber:
            latestTx.etimsData?.traderInvoiceNumber ||
            formatTraderInvoiceNumber(latestTx.receiptNumber),
          status: retryable ? 'PENDING' : 'FAILED',
          attemptCount,
          lastAttemptAt: attemptIso,
          lastError: errMsg,
        };

        applyCreditNotePatch(updatedCn, true);

        if (!options.fromOutbox && retryable) {
          enqueueCreditNoteOutbox(errMsg);
        }

        return {
          status: 'failed',
          retryable,
          error: errMsg,
          errorCode: errCode,
        };
      }
    },
    [persistRegisteredDigitaxProducts, queueMutationToOutbox]
  );

  const dispatchEtimsOutboxEntry = useCallback(
    async (entry: OutboxMutationEntry): Promise<OutboxDispatchResult> => {
      if (entry.collectionName === 'etims_sales') {
        const tx =
          allTransactionsRef.current.find((t) => t.id === entry.docId) ||
          (entry.payload?.tx as Transaction | undefined);
        if (!tx) {
          return {
            status: 'failed',
            retryable: false,
            error: 'Original sale transaction is no longer present locally.',
            errorCode: 'TX_NOT_FOUND',
          };
        }
        return transmitSaleToDigitax(tx, {
          buyerPin: entry.payload?.buyerPin || tx.etimsData?.customerTin,
          fromOutbox: true,
        });
      }

      if (entry.collectionName === 'etims_credit_notes') {
        const [docTxId, docRefId] = entry.docId.split('::');
        const txId = entry.payload?.transactionId || docTxId;
        const refundId = entry.payload?.refundId || docRefId;
        const tx =
          allTransactionsRef.current.find((t) => t.id === txId) ||
          (entry.payload?.originalTx as Transaction | undefined);
        const refund =
          tx?.refunds?.find((r) => r.id === refundId) ||
          (entry.payload?.refund as RefundRecord | undefined);
        if (!tx || !refund) {
          return {
            status: 'failed',
            retryable: false,
            error: 'Linked transaction or refund record could not be located.',
            errorCode: 'REFUND_NOT_FOUND',
          };
        }
        return transmitCreditNoteToDigitax(tx, refund, { fromOutbox: true });
      }

      return {
        status: 'failed',
        retryable: false,
        error: `Unsupported eTIMS outbox collection ${entry.collectionName}`,
        errorCode: 'UNSUPPORTED_ETIMS_COLLECTION',
      };
    },
    [transmitSaleToDigitax, transmitCreditNoteToDigitax]
  );

  const patchTransactionEtimsInState = useCallback(
    (
      txId: string,
      patch: {
        etimsData?: DigitaxEtimsData;
        refundId?: string;
        refundCreditNote?: DigitaxCreditNoteData;
      }
    ) => {
      const applyUpdate = (tx: Transaction): Transaction => {
        if (tx.id !== txId) return tx;
        const nextTx = { ...tx };
        if (patch.etimsData) {
          nextTx.etimsData = patch.etimsData;
          if (patch.etimsData.customerName && !nextTx.customerName) {
            nextTx.customerName = patch.etimsData.customerName;
          }
        }
        if (patch.refundId && patch.refundCreditNote && Array.isArray(nextTx.refunds)) {
          nextTx.refunds = nextTx.refunds.map((r) =>
            r.id === patch.refundId ? { ...r, etimsCreditNote: patch.refundCreditNote } : r
          );
        }
        return nextTx;
      };
      setAllTransactions((prev) => prev.map(applyUpdate));
      setActiveReceipt((prev) => (prev && prev.id === txId ? applyUpdate(prev) : prev));

      const outboxKeysToRemove: string[] = [];
      if (patch.etimsData?.status === 'COMPLETED') {
        outboxKeysToRemove.push(`etims_sales:${txId}`);
      }
      if (patch.refundId && patch.refundCreditNote?.status === 'COMPLETED') {
        outboxKeysToRemove.push(`etims_credit_notes:${txId}::${patch.refundId}`);
      }
      if (outboxKeysToRemove.length > 0) {
        void removeOutboxEntries(outboxKeysToRemove).catch(() => {});
        setOutboxItems((prev) => prev.filter((o) => !outboxKeysToRemove.includes(o.id)));
      }
    },
    []
  );

  const retryTransactionEtims = useCallback(
    async (
      txId: string,
      options?: { customerTin?: string; customerName?: string }
    ): Promise<boolean> => {
      if (!isOnlineRef.current) {
        showToast('Terminal is offline. Sale will fiscalize automatically when back online.', 'error');
        return false;
      }
      const tx = allTransactionsRef.current.find((t) => t.id === txId);
      if (!tx) {
        showToast('Receipt record not found.', 'error');
        return false;
      }
      if (isDemoBusinessId(tx.businessId)) {
        showToast('Demo sandbox receipts do not transmit to live KRA servers.', 'info');
        return false;
      }
      let targetTx = tx;
      let buyerPinOverride = tx.etimsData?.customerTin;
      let buyerNameOverride = tx.etimsData?.customerName || tx.customerName || undefined;

      if (options?.customerTin !== undefined || options?.customerName !== undefined) {
        const cleanTin =
          options.customerTin !== undefined
            ? sanitizeKraPinForFirestore(options.customerTin, { clearInvalidWithEmptyString: true })
            : buyerPinOverride;
        const cleanName =
          options.customerName !== undefined
            ? options.customerName.trim() || undefined
            : buyerNameOverride;

        buyerPinOverride = cleanTin || undefined;
        buyerNameOverride = cleanName;
        const patchedEtims: DigitaxEtimsData = {
          ...(tx.etimsData || {
            traderInvoiceNumber: formatTraderInvoiceNumber(tx.receiptNumber),
            status: 'PENDING',
            attemptCount: 0,
            isPartnerVerified: false,
          }),
          customerTin: cleanTin || undefined,
          customerName: cleanName,
        };
        targetTx = {
          ...tx,
          customerName: tx.customerName || cleanName || null,
          etimsData: patchedEtims,
        };
        patchTransactionEtimsInState(tx.id, { etimsData: patchedEtims });
      }

      const res = await transmitSaleToDigitax(targetTx, {
        buyerPin: buyerPinOverride,
        buyerName: buyerNameOverride,
      });
      if (res.status === 'acked') {
        soundFx.playSuccess();
        showToast(`Receipt ${tx.receiptNumber} verified & signed with KRA eTIMS!`, 'success');
        return true;
      }
      showToast(
        res.status === 'failed'
          ? res.error
          : res.reason || 'KRA fiscalization still pending; retained in Sync Outbox.',
        'warning'
      );
      return false;
    },
    [transmitSaleToDigitax, patchTransactionEtimsInState, showToast, soundFx]
  );

  const retryRefundCreditNote = useCallback(
    async (txId: string, refundId: string): Promise<boolean> => {
      if (!isOnlineRef.current) {
        showToast('Terminal is offline. Credit Note will transmit when back online.', 'error');
        return false;
      }
      const tx = allTransactionsRef.current.find((t) => t.id === txId);
      const refund = tx?.refunds?.find((r) => r.id === refundId);
      if (!tx || !refund) {
        showToast('Refund record not found.', 'error');
        return false;
      }
      if (isDemoBusinessId(tx.businessId)) {
        showToast('Demo sandbox credit notes do not transmit to live KRA servers.', 'info');
        return false;
      }
      if (tx.etimsData?.status !== 'COMPLETED' && !tx.etimsData?.saleId) {
        const saleRes = await transmitSaleToDigitax(tx, { buyerPin: tx.etimsData?.customerTin });
        if (saleRes.status !== 'acked') {
          showToast(
            'Original sale must finish KRA fiscalization before issuing its Credit Note.',
            'warning'
          );
          return false;
        }
      }
      const freshTx = allTransactionsRef.current.find((t) => t.id === txId) || tx;
      const freshRefund = freshTx.refunds?.find((r) => r.id === refundId) || refund;
      const cnRes = await transmitCreditNoteToDigitax(freshTx, freshRefund);
      if (cnRes.status === 'acked') {
        soundFx.playSuccess();
        showToast(`KRA Credit Note ${freshRefund.refundNumber} verified!`, 'success');
        return true;
      }
      showToast(
        cnRes.status === 'failed'
          ? cnRes.error
          : cnRes.reason || 'Credit Note queued in Sync Outbox.',
        'warning'
      );
      return false;
    },
    [transmitSaleToDigitax, transmitCreditNoteToDigitax, showToast, soundFx]
  );

  // Process Payment (Server-Atomic Commit online + IndexedDB atomic_sales queue offline)
  const processPayment = async (
    paymentMethod: PaymentMethod,
    details: ProcessPaymentDetails
  ): Promise<Transaction> => {
    const bridge = checkoutBridgeRef.current;
    const currentCart = bridge ? bridge.getCart() : [];
    const currentCartSubtotal = bridge ? bridge.getCartSubtotal() : 0;
    const currentCartTax = bridge ? bridge.getCartTax() : 0;
    const currentCartDiscount = bridge ? bridge.getCartDiscount() : 0;
    const currentCartTotal = bridge ? bridge.getCartTotal() : 0;
    const currentCartTaxBreakdown = bridge ? bridge.getCartTaxBreakdown() : [];

    // Strict Guardrail: No transaction may be tendered or completed without an open shift session
    if (!activeShift || activeShift.status !== 'open') {
      soundFx.playError();
      showToast(
        'Transaction Prohibited: An active shift session is strictly required to tender or complete sales transactions.',
        'error'
      );
      setIsShiftModalOpen(true);
      throw new Error('Transaction prohibited: No active shift session is open.');
    }

    const hasCloudSession = Boolean(auth.currentUser || getStaffTerminalToken());
    const shouldAttemptServerAtomic =
      !isDemoBusinessId(activeBusinessId) && isOnlineRef.current && hasCloudSession;

    // When offline or in demo sandbox, enforce local stock bounds immediately.
    // When online against live cloud, still block obvious 0-stock items in local cache unless server overrides,
    // and let commitAtomicSaleOnServer enforce authoritative concurrent stock locks.
    if (!shouldAttemptServerAtomic) {
      for (const cartItem of currentCart) {
        const prod = allProducts.find((p) => p.id === cartItem.productId);
        const stock = prod ? (prod.stockByLocation[currentLocation.id] ?? 0) : 0;
        if (stock <= 0) {
          soundFx.playError();
          showToast(
            `Sale Blocked: "${cartItem.productName}" has 0 stock at ${currentLocation.name} and cannot be sold.`,
            'error'
          );
          throw new Error(
            `Sale prohibited: Product "${cartItem.productName}" has zero stock and cannot be sold.`
          );
        }
        if (cartItem.quantity > stock) {
          soundFx.playError();
          showToast(
            `Sale Blocked: Cart quantity (${cartItem.quantity}) exceeds available stock (${stock}) for "${cartItem.productName}".`,
            'error'
          );
          throw new Error(
            `Sale prohibited: Cart quantity exceeds available stock for "${cartItem.productName}".`
          );
        }
      }
    }

    const randBytes = new Uint8Array(4);
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(randBytes);
    } else {
      for (let i = 0; i < randBytes.length; i++) {
        randBytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const randSuffix = Array.from(randBytes, (b) => b.toString(36).padStart(2, '0'))
      .join('')
      .toUpperCase()
      .slice(0, 5);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const yymmdd = `${String(nowDate.getFullYear()).slice(-2)}${String(nowDate.getMonth() + 1).padStart(2, '0')}${String(
      nowDate.getDate()
    ).padStart(2, '0')}`;
    const locTag = (currentLocation.code || currentLocation.id || 'STR')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 3)
      .padEnd(3, 'X');
    const receiptNum = `RCP-${yymmdd}-${locTag}-${randSuffix}`;

    const guardrail = calculatePaymentGuardrails(currentCartTotal, paymentMethod);

    const itemWithOverride = currentCart.find((i) => i.authorizingSupervisorId || i.discountAuthorizedBy);
    const authorizingSupervisorId = itemWithOverride?.authorizingSupervisorId;
    const authorizingSupervisorName = itemWithOverride?.authorizingSupervisorName || itemWithOverride?.discountAuthorizedBy;
    const overrideType: 'discount' | 'refund' | 'void' | undefined = itemWithOverride ? 'discount' : undefined;

    // Customer, Loyalty, and Store Credit handling
    const customer = bridge ? bridge.getSelectedCustomer() : null;
    let loyaltyPointsEarned = 0;
    const loyaltyRate =
      loyaltySettings.pointsPerCurrencyUnit > 0 ? loyaltySettings.pointsPerCurrencyUnit : 10;
    const loyaltyCurrencyAmount =
      paymentMethod === 'loyalty_points'
        ? guardrail.payableAmount
        : paymentMethod === 'split'
        ? (details.splitBreakdown
            ?.filter((b) => b.method === 'loyalty_points')
            .reduce((sum, b) => sum + (b.amount || 0), 0) || 0)
        : 0;
    let loyaltyPointsRedeemed = details.loyaltyPointsRedeemed || 0;

    if (loyaltyCurrencyAmount > 0) {
      if (!isSuperAdmin && !requireCapability('loyaltyAndStoreCredit')) {
        throw new Error('Loyalty points payment requires a Business plan or higher.');
      }
      if (!can('manageLoyalty')) {
        soundFx.playError();
        showToast('Permission Denied: Your role is not authorized to redeem loyalty points.', 'error');
        throw new Error('Permission denied for loyalty points redemption.');
      }
      if (!loyaltySettings.enabled) {
        soundFx.playError();
        showToast('Loyalty points program is currently disabled in Store Settings.', 'error');
        throw new Error('Loyalty points program is disabled.');
      }
      if (!customer) {
        soundFx.playError();
        showToast('Loyalty Points payment requires an assigned customer profile.', 'error');
        throw new Error('Loyalty points payment requires an assigned customer profile.');
      }
      const requiredPoints = Math.ceil(loyaltyCurrencyAmount * loyaltyRate);
      loyaltyPointsRedeemed = Math.max(requiredPoints, loyaltyPointsRedeemed);
      if ((customer.loyaltyPoints || 0) < loyaltyPointsRedeemed) {
        soundFx.playError();
        showToast(
          `Insufficient Loyalty Points: ${customer.name} has ${customer.loyaltyPoints || 0} pts, needs ${loyaltyPointsRedeemed} pts.`,
          'error'
        );
        throw new Error('Insufficient customer loyalty points balance.');
      }
    }

    const isStoreCreditPayment = paymentMethod === 'store_credit';
    const splitStoreCreditAmount = paymentMethod === 'split'
      ? (details.splitBreakdown?.find((b) => b.method === 'store_credit')?.amount || details.storeCreditUsed || 0)
      : 0;
    let storeCreditUsed = isStoreCreditPayment ? guardrail.payableAmount : splitStoreCreditAmount;
    let newStoreCreditBalance = customer ? customer.storeCreditBalance : undefined;

    if (storeCreditUsed > 0) {
      if (!customer) {
        soundFx.playError();
        showToast('Store Credit payment requires an assigned customer profile.', 'error');
        throw new Error('Store credit payment requires an assigned customer profile.');
      }
      if (!customer.isCreditAllowed) {
        soundFx.playError();
        showToast(`Store credit is not authorized for ${customer.name}.`, 'error');
        throw new Error('Store credit not authorized for this customer.');
      }
      const potentialDebt = Math.max(0, -((customer.storeCreditBalance || 0) - storeCreditUsed));
      if (potentialDebt > (customer.creditLimit || 0)) {
        soundFx.playError();
        showToast(
          `Credit Limit Exceeded: This sale exceeds ${customer.name}'s credit limit of ${currentLocation.currency} ${(customer.creditLimit || 0).toFixed(2)}.`,
          'error'
        );
        throw new Error('Customer credit limit exceeded.');
      }
      newStoreCreditBalance = Number(((customer.storeCreditBalance || 0) - storeCreditUsed).toFixed(2));
    }

    const previousPoints = customer ? (customer.loyaltyPoints || 0) : undefined;
    const eligibleEarnAmount = Math.max(0, guardrail.payableAmount - loyaltyCurrencyAmount);
    if (customer && loyaltySettings.enabled && eligibleEarnAmount > 0) {
      const spendPerPt = loyaltySettings.spendPerPoint > 0 ? loyaltySettings.spendPerPoint : 100;
      loyaltyPointsEarned = Math.floor(eligibleEarnAmount / spendPerPt);
    }
    const currentPoints = customer && previousPoints !== undefined
      ? Math.max(0, previousPoints + loyaltyPointsEarned - loyaltyPointsRedeemed)
      : undefined;

    const mappedItems: CartItem[] = currentCart.map((item) => {
      const prod = allProducts.find((p) => p.id === item.productId);
      const resolved = resolveDynamicTaxRate(
        { category: prod?.category || (item as any).category, taxRate: item.taxRate, id: item.productId },
        currentLocation.id,
        currentBusiness?.taxSettings
      );
      const taxTypeCode = resolveKraTaxTypeCode({
        taxRate: resolved.rate,
        ruleCode: resolved.code,
        ruleName: resolved.ruleName,
        explicitTaxTypeCode: item.taxTypeCode || prod?.taxTypeCode,
      });
      return {
        ...item,
        unitCost: typeof item.unitCost === 'number' ? item.unitCost : (prod?.buyingPrice ?? 0),
        taxRate: resolved.rate,
        taxTypeCode,
        digitaxItemId: item.digitaxItemId || prod?.digitaxItemId,
      };
    });

    const traderInvNum = formatTraderInvoiceNumber(receiptNum);
    const isSandboxEtims = Boolean(currentUser?.isDemoSession || isDemoBusinessId(activeBusinessId));
    const shouldAutoTransmitEtims = isEtimsRelayEnabled(
      currentBusiness?.taxSettings,
      currentBusiness,
      pricingTiersRef.current
    );
    const configuredTaxPin = sanitizeKraPinForFirestore(
      currentBusiness?.taxSettings?.taxNumber || currentBusiness?.taxNumber
    );
    const rawBuyerKraPin =
      details.buyerKraPin !== undefined ? details.buyerKraPin : customer?.kraPin;
    const sanitizedCustomerTin = sanitizeKraPinForFirestore(rawBuyerKraPin);
    const resolvedBuyerLegalName =
      (details.buyerLegalName && details.buyerLegalName.trim()) ||
      customer?.name ||
      undefined;
    const effectiveReceiptCustomerName =
      customer?.name || (details.buyerLegalName && details.buyerLegalName.trim()) || null;

    const initialEtimsData: DigitaxEtimsData | undefined = shouldAutoTransmitEtims
      ? {
          traderInvoiceNumber: traderInvNum,
          taxPin: configuredTaxPin,
          customerTin: sanitizedCustomerTin,
          customerName: resolvedBuyerLegalName,
          status: isSandboxEtims ? 'COMPLETED' : 'PENDING',
          attemptCount: 0,
          ...(isSandboxEtims ? { verifiedAt: new Date().toISOString() } : {}),
          isPartnerVerified: false,
        }
      : sanitizedCustomerTin
      ? {
          traderInvoiceNumber: traderInvNum,
          taxPin: configuredTaxPin,
          customerTin: sanitizedCustomerTin,
          customerName: resolvedBuyerLegalName,
          attemptCount: 0,
          isPartnerVerified: false,
        }
      : undefined;

    if (
      details.saveBuyerKraPinToCustomer &&
      customer &&
      sanitizedCustomerTin &&
      sanitizedCustomerTin !== customer.kraPin
    ) {
      void updateCustomer(customer.id, { kraPin: sanitizedCustomerTin });
    }

    const clientTransactionId = `tx-${Date.now()}-${randSuffix.toLowerCase()}`;
    const paymentDetailsCleaned: Record<string, any> = {
      ...details,
      ...(loyaltyPointsRedeemed > 0 ? { loyaltyPointsRedeemed } : {}),
      roundingDifference: guardrail.roundingDifference,
    };
    delete paymentDetailsCleaned.c2bTransId;
    delete paymentDetailsCleaned.buyerKraPin;
    delete paymentDetailsCleaned.buyerLegalName;
    delete paymentDetailsCleaned.saveBuyerKraPinToCustomer;

    const atomicPayload: AtomicSaleCommitRequest = {
      businessId: activeBusinessId,
      locationId: currentLocation.id,
      locationName: currentLocation.name,
      terminalName: currentLocation.terminalName,
      cashierId: currentCashier.id,
      cashierName: currentCashier.name,
      shiftId: activeShift ? activeShift.id : undefined,
      customerId: customer?.id || null,
      customerName: effectiveReceiptCustomerName,
      customerPhone: customer?.phone || null,
      paymentMethod,
      paymentDetails: paymentDetailsCleaned,
      items: mappedItems,
      clientTransactionId,
      receiptNumber: receiptNum,
      clientTimestamp: nowIso,
      subtotal: Number(currentCartSubtotal.toFixed(2)),
      taxAmount: Number(currentCartTax.toFixed(2)),
      taxLabel: currentBusiness?.taxSettings?.taxLabel || 'VAT',
      taxBreakdown: currentCartTaxBreakdown,
      pricingType: currentBusiness?.taxSettings?.pricingType || 'inclusive',
      discountAmount: currentCartDiscount,
      rawTotal: guardrail.rawTotal,
      roundingAmount: guardrail.roundingDifference,
      total: guardrail.payableAmount,
      authorizingSupervisorId,
      authorizingSupervisorName,
      overrideType,
      ...(initialEtimsData ? { etimsData: initialEtimsData } : {}),
      ...(details.c2bTransId ? { c2bTransId: details.c2bTransId } : {}),
      loyaltySettings: {
        enabled: loyaltySettings.enabled,
        spendPerPoint: loyaltySettings.spendPerPoint,
        pointsPerCurrencyUnit: loyaltySettings.pointsPerCurrencyUnit,
      },
    };

    if (shouldAttemptServerAtomic && !isFirestoreQuotaCooldownActive()) {
      const commitRes = await commitAtomicSaleOnServer(atomicPayload);
      if (commitRes.ok) {
        setInventorySource('firestore');
        const committedTx = commitRes.transaction;
        if (commitRes.updatedProducts.length > 0) {
          setAllProducts((prev) => {
            const map = new Map(commitRes.updatedProducts.map((p) => [p.id, p]));
            return prev.map((p) =>
              map.has(p.id) ? { ...p, ...map.get(p.id)!, isPendingCloudSync: false } : p
            );
          });
        }
        setAllTransactions((prev) => [
          committedTx,
          ...prev.filter((t) => t.id !== committedTx.id),
        ]);
        if (commitRes.updatedRollup) {
          const rollup = commitRes.updatedRollup as AnalyticsDailyRollup;
          setAllAnalyticsRollups((prev) => {
            const idx = prev.findIndex((r) => r.id === rollup.id);
            if (idx === -1) return [rollup, ...prev];
            const copy = [...prev];
            copy[idx] = rollup;
            return copy;
          });
        } else if (commitRes.rollupDelta) {
          setAllAnalyticsRollups((prev) => applyRollupDeltaList(prev, commitRes.rollupDelta));
        } else {
          syncRollupForTransactions(
            [committedTx, ...allTransactions],
            undefined,
            [String(committedTx.timestamp || nowIso).slice(0, 10)]
          );
        }
        if (commitRes.updatedCustomer) {
          const committedCust = commitRes.updatedCustomer;
          setAllCustomers((prev) =>
            prev.map((c) => {
              if (c.id !== committedCust.id) return c;
              const baseLedger = Array.isArray(committedCust.ledger)
                ? committedCust.ledger
                : Array.isArray(c.ledger)
                ? c.ledger
                : [];
              const mergedLocalLedger =
                commitRes.createdLedgerEntry &&
                !baseLedger.some((entry) => entry.id === commitRes.createdLedgerEntry!.id)
                  ? [commitRes.createdLedgerEntry, ...baseLedger]
                  : baseLedger;
              return {
                ...committedCust,
                ...(mergedLocalLedger.length > 0 ? { ledger: mergedLocalLedger } : {}),
              };
            })
          );
          checkoutBridgeRef.current?.setSelectedCustomer(null);
        } else if (commitRes.customerDelta) {
          setAllCustomers((prev) => applyCustomerCheckoutDeltaList(prev, commitRes.customerDelta));
          checkoutBridgeRef.current?.setSelectedCustomer(null);
        } else if (customer) {
          checkoutBridgeRef.current?.setSelectedCustomer(null);
        }
        if (commitRes.updatedC2BReceipt) {
          setC2bReceipts((prev) => {
            const incoming = commitRes.updatedC2BReceipt as DarajaC2BReceipt;
            const idx = prev.findIndex((r) => r.transId === incoming.transId);
            if (idx === -1) return [incoming, ...prev];
            const copy = [...prev];
            copy[idx] = incoming;
            return copy;
          });
        }

        if (!isSandboxEtims && shouldAutoTransmitEtims) {
          if (auth.currentUser) {
            void transmitSaleToDigitax(committedTx, {
              buyerPin: sanitizedCustomerTin,
              buyerName: resolvedBuyerLegalName,
            });
          } else {
            void queueMutationToOutbox({
              businessId: activeBusinessId,
              collectionName: 'etims_sales',
              docId: committedTx.id,
              operation: 'upsert',
              payload: {
                transactionId: committedTx.id,
                receiptNumber: committedTx.receiptNumber,
                buyerPin: sanitizedCustomerTin,
                buyerName: resolvedBuyerLegalName,
                reason: 'PIN terminal queued KRA fiscalization',
                tx: committedTx,
              },
              label: `eTIMS Sale ${committedTx.receiptNumber}`,
              immediateDispatch: false,
            });
          }
        }

        if (isSuperAdmin) {
          logSuperAdminAction(
            activeBusinessId,
            'transaction',
            committedTx.id,
            'create',
            `Processed atomic transaction ${committedTx.receiptNumber} (${paymentMethod.toUpperCase()} ${currentLocation.currency} ${committedTx.total})`,
            null,
            committedTx
          );
        }

        trackPlatformEvent('pos_checkout', {
          businessId: activeBusinessId,
          businessName: currentBusiness?.name,
          isDemo: false,
          channel: paymentMethod,
          amountKes: committedTx.total,
        });

        setAllSyncLogs((prev) => [
          {
            id: `log-${Date.now()}`,
            businessId: activeBusinessId,
            timestamp: new Date().toISOString(),
            locationId: currentLocation.id,
            locationName: currentLocation.name,
            type: 'sale_sync',
            recordsAffected: 1,
            status: 'success',
            details: `Sale #${committedTx.receiptNumber} atomically committed to Firestore stock & ledger`,
          },
          ...prev,
        ]);

        checkoutBridgeRef.current?.resetCartWith([]);
        if (!details.deferReceiptModal) {
          setActiveReceipt(committedTx);
        }
        soundFx.playSuccess();
        const roundingNote =
          guardrail.roundingDifference !== 0
            ? ` (Half-up rounded from ${currentLocation.currency} ${currentCartTotal.toFixed(2)})`
            : '';
        showToast(
          `Sale #${committedTx.receiptNumber} completed — ${currentLocation.currency} ${guardrail.payableAmount.toFixed(2)}${roundingNote}`,
          'success'
        );
        return committedTx;
      }

      // Heal local product cache immediately if the server returned fresher stock levels
      if (!commitRes.networkError) {
        if (commitRes.updatedProducts && commitRes.updatedProducts.length > 0) {
          setAllProducts((prev) => {
            const map = new Map(commitRes.updatedProducts!.map((p) => [p.id, p]));
            return prev.map((p) =>
              map.has(p.id) ? { ...p, ...map.get(p.id)!, isPendingCloudSync: false } : p
            );
          });
        }

        // Strict business / stock conflict rejection (never decrement locally, never complete cart)
        if (commitRes.status === 409 || commitRes.status === 403 || commitRes.status === 400) {
          soundFx.playError();
          showToast(commitRes.error, 'error');
          throw new SaleStockConflictError(
            commitRes.error,
            commitRes.code,
            commitRes.conflicts || [],
            commitRes.updatedProducts,
            commitRes.status
          );
        }
      }
      // Transient network / 5xx server issue -> fall through cleanly to IndexedDB offline atomic_sales outbox
    }

    // Offline / Sandbox / Transient Network-Fallback Path
    const newTx: Transaction = {
      id: clientTransactionId,
      businessId: activeBusinessId,
      shiftId: activeShift ? activeShift.id : undefined,
      receiptNumber: receiptNum,
      timestamp: nowIso,
      locationId: currentLocation.id,
      locationName: currentLocation.name,
      terminalName: currentLocation.terminalName,
      cashierId: currentCashier.id,
      cashierName: currentCashier.name,
      customerId: customer?.id || null,
      customerName: effectiveReceiptCustomerName,
      customerPhone: customer?.phone || null,
      loyaltyPointsEarned: customer ? loyaltyPointsEarned : undefined,
      loyaltyPointsRedeemed: customer && loyaltyPointsRedeemed > 0 ? loyaltyPointsRedeemed : undefined,
      customerPreviousPoints: previousPoints,
      customerCurrentPoints: currentPoints,
      storeCreditUsed: storeCreditUsed > 0 ? storeCreditUsed : undefined,
      newStoreCreditBalance,
      authorizingSupervisorId,
      authorizingSupervisorName,
      overrideType,
      items: mappedItems,
      subtotal: Number(currentCartSubtotal.toFixed(2)),
      taxAmount: Number(currentCartTax.toFixed(2)),
      taxLabel: currentBusiness?.taxSettings?.taxLabel || 'VAT',
      taxBreakdown: currentCartTaxBreakdown,
      pricingType: currentBusiness?.taxSettings?.pricingType || 'inclusive',
      discountAmount: currentCartDiscount,
      rawTotal: guardrail.rawTotal,
      roundingAmount: guardrail.roundingDifference,
      total: guardrail.payableAmount,
      paymentMethod,
      paymentDetails: paymentDetailsCleaned,
      status: 'completed',
      syncedToCloud: isDemoBusinessId(activeBusinessId),
      syncTimestamp: isDemoBusinessId(activeBusinessId) ? nowIso : undefined,
      ...(initialEtimsData ? { etimsData: initialEtimsData } : {}),
    };

    const cartDeductions = new Map<string, number>();
    for (const ci of currentCart) {
      cartDeductions.set(ci.productId, (cartDeductions.get(ci.productId) || 0) + ci.quantity);
    }

    const saleMovements: ReturnType<typeof buildStockMovementEntry>[] = [];
    allProducts.forEach((prod) => {
      const qtyToDeduct = cartDeductions.get(prod.id);
      if (!qtyToDeduct || prod.itemTypeCode === '3') return;
      const currentStock = prod.stockByLocation[currentLocation.id] || 0;
      const nextStock = Math.max(0, currentStock - qtyToDeduct);
      saleMovements.push(
        buildStockMovementEntry({
          id: `mov-${newTx.id}-${saleMovements.length}`,
          businessId: activeBusinessId,
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          locationId: currentLocation.id,
          locationName: currentLocation.name,
          movementType: 'sale',
          previousQty: currentStock,
          deltaQty: nextStock - currentStock,
          newQty: nextStock,
          unitCost: prod.buyingPrice ?? null,
          referenceType: 'transaction',
          referenceId: newTx.id,
          referenceCode: newTx.receiptNumber,
          reason: `POS Sale #${newTx.receiptNumber}`,
          actorId: currentCashier.id,
          actorName: currentCashier.name,
          actorRole: currentCashier.role,
          occurredAt: nowIso,
        })
      );
    });
    setAllProducts((prev) =>
      prev.map((prod) => {
        const qtyToDeduct = cartDeductions.get(prod.id);
        if (!qtyToDeduct || prod.itemTypeCode === '3') return prod;
        const currentStock = prod.stockByLocation[currentLocation.id] || 0;
        return {
          ...prod,
          stockByLocation: {
            ...prod.stockByLocation,
            [currentLocation.id]: Math.max(0, currentStock - qtyToDeduct),
          },
          updatedAt: nowIso,
        };
      })
    );
    if (saleMovements.length > 0) {
      void enqueueStockMovements(saleMovements);
    }

    // FEFO (First-Expired-First-Out) auto-deduction for expiry-tracked batches at this branch
    const todayKeyForFefo = getTodayDateKey(currentBusiness?.lowStockDigestSettings?.timezone || 'Africa/Nairobi');
    const fefoUpdatesMap = new Map<string, { id: string; quantity: number; status: InventoryBatchStatus; updatedAt: string }>();
    const expiredBatchWarnings: string[] = [];
    cartDeductions.forEach((qtyToDeduct, productId) => {
      if (qtyToDeduct <= 0) return;
      const hasBatchesHere = allInventoryBatches.some(
        (b) =>
          b.businessId === activeBusinessId &&
          b.locationId === currentLocation.id &&
          b.productId === productId &&
          b.status === 'active' &&
          Number(b.quantity) > 0
      );
      if (!hasBatchesHere) return;
      const res = computeFefoDeductions({
        batches: allInventoryBatches.filter((b) => b.businessId === activeBusinessId),
        productId,
        locationId: currentLocation.id,
        qtyToDeduct,
        todayKey: todayKeyForFefo,
      });
      res.allocations.forEach((alloc) => {
        const nextStatus: InventoryBatchStatus = alloc.remainingQty <= 0 ? 'depleted' : 'active';
        fefoUpdatesMap.set(alloc.batchId, {
          id: alloc.batchId,
          quantity: alloc.remainingQty,
          status: nextStatus,
          updatedAt: nowIso,
        });
        if (alloc.isExpired) {
          const pName = allProducts.find((p) => p.id === productId)?.name || 'Item';
          expiredBatchWarnings.push(`${pName} (Batch ${alloc.batchNumber})`);
        }
      });
    });
    if (fefoUpdatesMap.size > 0) {
      setAllInventoryBatches((prev) =>
        prev.map((b) => {
          const upd = fefoUpdatesMap.get(b.id);
          return upd ? { ...b, quantity: upd.quantity, status: upd.status, updatedAt: upd.updatedAt } : b;
        })
      );
      if (isOnline && !isDemoBusinessId(activeBusinessId)) {
        void commitBatchQuantityUpdatesInFirestore(Array.from(fefoUpdatesMap.values()));
      }
      if (expiredBatchWarnings.length > 0) {
        showToast(
          `Warning: Sold from expired batch — ${expiredBatchWarnings.slice(0, 2).join(', ')}. Review Inventory → Batches & Expiry.`,
          'warning'
        );
      }
    }

    const nextTxsAfterSale = [newTx, ...allTransactions];
    setAllTransactions((prev) => [newTx, ...prev]);
    syncRollupForTransactions(nextTxsAfterSale, undefined, [nowIso.slice(0, 10)]);

    // Enqueue single atomic_sales outbox job + persist local receipt in one IndexedDB transaction
    if (!isDemoBusinessId(activeBusinessId)) {
      const baseEntry = buildOutboxEntry({
        businessId: activeBusinessId,
        collectionName: 'atomic_sales',
        docId: newTx.id,
        operation: 'upsert',
        payload: atomicPayload,
        label: `Sale ${newTx.receiptNumber}`,
      });
      const quotaActiveNow = isFirestoreQuotaCooldownActive();
      const atomicOutboxEntry: OutboxMutationEntry = quotaActiveNow
        ? {
            ...baseEntry,
            status: 'retry_scheduled',
            nextRetryAt:
              getFirestoreQuotaCooldownUntilMs() || Date.now() + 5 * 60 * 1000,
            errorCode: 'FIRESTORE_QUOTA_EXCEEDED',
            lastError:
              'Paused during Firestore quota cooldown (sale preserved safely; auto-resumes)',
          }
        : baseEntry;
      setOutboxItems((prev) => [atomicOutboxEntry, ...prev.filter((o) => o.id !== atomicOutboxEntry.id)]);
      putEntityAndEnqueueOutbox('transactions', newTx, atomicOutboxEntry).catch((err) =>
        console.warn('Atomic IndexedDB offline sale + outbox persist notice:', err)
      );
    }

    if (!isSandboxEtims && shouldAutoTransmitEtims) {
      void queueMutationToOutbox({
        businessId: activeBusinessId,
        collectionName: 'etims_sales',
        docId: newTx.id,
        operation: 'upsert',
        payload: {
          transactionId: newTx.id,
          receiptNumber: newTx.receiptNumber,
          buyerPin: sanitizedCustomerTin,
          buyerName: resolvedBuyerLegalName,
          reason: 'Terminal offline at checkout',
          tx: newTx,
        },
        label: `eTIMS Sale ${newTx.receiptNumber}`,
        immediateDispatch: false,
      });
    }

    if (isSuperAdmin) {
      logSuperAdminAction(
        activeBusinessId,
        'transaction',
        newTx.id,
        'create',
        `Queued offline transaction ${newTx.receiptNumber} (${paymentMethod.toUpperCase()} ${currentLocation.currency} ${newTx.total})`,
        null,
        newTx
      );
    }

    trackPlatformEvent('pos_checkout', {
      businessId: activeBusinessId,
      businessName: currentBusiness?.name,
      isDemo: activeBusinessId === 'biz-demo',
      channel: paymentMethod,
      amountKes: newTx.total,
    });

    if (customer) {
      const updatedLedger = [...(customer.ledger || [])];
      if (storeCreditUsed > 0) {
        const ledgerEntry: CustomerCreditLedgerEntry = {
          id: `ledg-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
          timestamp: new Date().toISOString(),
          type: 'sale_credit',
          amount: -storeCreditUsed,
          balanceAfter: newStoreCreditBalance ?? ((customer.storeCreditBalance || 0) - storeCreditUsed),
          referenceId: receiptNum,
          notes: `Sale #${receiptNum} (${paymentMethod === 'split' ? 'Split payment (Store Credit tab)' : 'Charged to credit tab'}, ${currentCart.length} item${currentCart.length > 1 ? 's' : ''})`,
          recordedByCashierId: currentCashier?.id,
          recordedByCashierName: currentCashier?.name,
        };
        updatedLedger.unshift(ledgerEntry);
      }

      const updatedCustomer: Customer = {
        ...customer,
        totalSpent: Number((customer.totalSpent + guardrail.payableAmount).toFixed(2)),
        visitCount: customer.visitCount + 1,
        lastVisitAt: new Date().toISOString(),
        loyaltyPoints: currentPoints !== undefined ? currentPoints : Math.max(0, (customer.loyaltyPoints || 0) + loyaltyPointsEarned - loyaltyPointsRedeemed),
        storeCreditBalance: newStoreCreditBalance ?? customer.storeCreditBalance,
        ledger: updatedLedger,
        updatedAt: new Date().toISOString(),
      };

      setAllCustomers((prev) => prev.map((c) => (c.id === customer.id ? updatedCustomer : c)));
      checkoutBridgeRef.current?.setSelectedCustomer(null);
    }

    const logEvent: SyncLogEvent = {
      id: `log-${Date.now()}`,
      businessId: activeBusinessId,
      timestamp: new Date().toISOString(),
      locationId: currentLocation.id,
      locationName: currentLocation.name,
      type: 'sale_sync',
      recordsAffected: 1,
      status: isDemoBusinessId(activeBusinessId) ? 'success' : 'queued',
      details: isDemoBusinessId(activeBusinessId)
        ? `Demo Sale #${receiptNum} recorded locally`
        : `Sale #${receiptNum} queued offline — will atomically reconcile stock on reconnect`,
    };
    setAllSyncLogs((prev) => [logEvent, ...prev]);

    checkoutBridgeRef.current?.resetCartWith([]);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('sokopos-sale-completed', { detail: { transactionId: newTx.id } })
      );
    }
    if (!details.deferReceiptModal) {
      setActiveReceipt(newTx);
    }
    soundFx.playSuccess();
    const roundingNote =
      guardrail.roundingDifference !== 0
        ? ` (Half-up rounded from ${currentLocation.currency} ${currentCartTotal.toFixed(2)})`
        : '';
    showToast(
      isDemoBusinessId(activeBusinessId)
        ? `Sale #${receiptNum} completed — ${currentLocation.currency} ${guardrail.payableAmount.toFixed(2)}${roundingNote}`
        : `Sale #${receiptNum} queued offline — ${currentLocation.currency} ${guardrail.payableAmount.toFixed(2)}${roundingNote}`,
      isDemoBusinessId(activeBusinessId) ? 'success' : 'info'
    );
    return newTx;
  };

  // 1-Tap Immediate Exact Cash Settlement
  const settleExactCash = useCallback(async (): Promise<boolean> => {
    // Strict Guardrail: Exact cash settlement requires an open shift session
    if (!activeShift || activeShift.status !== 'open') {
      soundFx.playError();
      showToast(
        'Checkout Blocked: No active shift session is open. Open a shift before tendering cash payments.',
        'error'
      );
      setIsShiftModalOpen(true);
      return false;
    }

    const currentCart = checkoutBridgeRef.current?.getCart() ?? [];
    const currentCartTotal = checkoutBridgeRef.current?.getCartTotal() ?? 0;

    if (currentCart.length === 0) {
      soundFx.playError();
      showToast('Cart is empty. Add items before settling.', 'warning');
      return false;
    }

    if (!isOnlineRef.current || isDemoBusinessId(activeBusinessId)) {
      for (const cartItem of currentCart) {
        const prod = allProducts.find((p) => p.id === cartItem.productId);
        const stock = prod ? (prod.stockByLocation[currentLocation.id] ?? 0) : 0;
        if (stock <= 0) {
          soundFx.playError();
          showToast(`Cannot settle: "${cartItem.productName}" is out of stock at ${currentLocation.name}.`, 'error');
          return false;
        }
        if (cartItem.quantity > stock) {
          soundFx.playError();
          showToast(`Cannot settle: Cart quantity (${cartItem.quantity}) exceeds stock (${stock}) for "${cartItem.productName}".`, 'error');
          return false;
        }
      }
    }

    try {
      const guardrail = calculatePaymentGuardrails(currentCartTotal, 'cash');
      await processPayment('cash', {
        cashTendered: guardrail.payableAmount,
        cashChange: 0,
        roundingDifference: guardrail.roundingDifference,
      });
      safeConfetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.7 },
      });
      return true;
    } catch (err) {
      console.error('Exact cash checkout error:', err);
      return false;
    }
  }, [allProducts, currentLocation, processPayment, showToast, activeShift, setIsShiftModalOpen, activeBusinessId]);

  // Live Daraja C2B v2 Shared Branch Inbox & SSE Stream
  const [c2bReceipts, setC2bReceipts] = useState<DarajaC2BReceipt[]>([]);
  const [c2bStreamStatus, setC2bStreamStatus] = useState<C2BStreamConnectionStatus>('idle');
  const [dismissedC2BIds, setDismissedC2BIds] = useState<string[]>([]);
  const [pendingCheckoutC2BReceipt, setPendingCheckoutC2BReceipt] = useState<DarajaC2BReceipt | null>(null);

  const hasVerifiedDarajaForTenant = useMemo(() => {
    if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) return false;
    if (currentBusiness?.darajaConfig?.status === 'verified') return true;
    if (currentLocation?.darajaConfig?.status === 'verified') return true;
    return locations.some((loc) => loc.darajaConfig?.status === 'verified');
  }, [activeBusinessId, currentBusiness?.darajaConfig?.status, currentLocation?.darajaConfig?.status, locations]);

  const getC2BAuthToken = useCallback(async (): Promise<string | null> => {
    if (auth.currentUser) {
      try {
        const tk = await auth.currentUser.getIdToken();
        if (tk) return tk;
      } catch {
        // fallback below
      }
    }
    return getStaffTerminalToken() || currentUser?.idToken || null;
  }, [currentUser?.idToken]);

  const mergeC2BReceiptUpdate = useCallback((incoming: DarajaC2BReceipt) => {
    setC2bReceipts((prev) => {
      const idx = prev.findIndex((r) => r.transId === incoming.transId);
      if (idx === -1) {
        return [incoming, ...prev].slice(0, 120);
      }
      const next = [...prev];
      next[idx] = incoming;
      return next;
    });
  }, []);

  const refreshC2BInbox = useCallback(async () => {
    if (!activeBusinessId || isDemoBusinessId(activeBusinessId) || !currentUser) {
      setC2bReceipts([]);
      return;
    }
    const token = await getC2BAuthToken();
    if (!token) return;
    const res = await fetchDarajaC2BInbox(activeBusinessId, token, currentLocation.id);
    if (res.success) {
      setC2bReceipts(res.receipts);
    }
  }, [activeBusinessId, currentLocation.id, currentUser, getC2BAuthToken]);

  const initialC2BLoadedRef = useRef<boolean>(false);
  const seenC2BTransIdsRef = useRef<Set<string>>(new Set());
  const staffDirtyVersionRef = useRef<Record<string, number>>({});
  const tenantLastChangeAtRef = useRef<Record<string, string>>({});
  const ownerR2BootstrappedRef = useRef<Set<string>>(new Set());
  const triggerStaffPullRef = useRef<((forceBypass?: boolean, scopes?: string[]) => void) | null>(null);

  useEffect(() => {
    initialC2BLoadedRef.current = false;
    seenC2BTransIdsRef.current.clear();

    const isStaffRelaySession = Boolean(
      !auth.currentUser &&
        currentUserProvider === 'credentials' &&
        getStaffTerminalToken() &&
        currentUserBusinessId === activeBusinessId
    );
    const isOwnerAuthorizedSession = Boolean(
      auth.currentUser && firebaseUid && isActiveTenantSubscriptionAuthorized
    );

    if (
      !isOnline ||
      !currentUser ||
      !activeBusinessId ||
      isDemoBusinessId(activeBusinessId) ||
      (!isOwnerAuthorizedSession && !isStaffRelaySession)
    ) {
      setC2bReceipts([]);
      setC2bStreamStatus('idle');
      setDismissedC2BIds([]);
      setPendingCheckoutC2BReceipt(null);
      return;
    }

    if (!hasVerifiedDarajaForTenant) {
      setC2bReceipts([]);
      setC2bStreamStatus('idle');
      setDismissedC2BIds([]);
      setPendingCheckoutC2BReceipt(null);
    }

    let cancelled = false;
    let unsubAuth: (() => void) | undefined;
    let unsubSse: (() => void) | undefined;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let sseDirtyDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const pendingSseScopes = new Set<string>();

    const scheduleSseDirtyPull = (scopes?: string[]) => {
      if (cancelled) return;
      if (Array.isArray(scopes)) {
        for (const sc of scopes) {
          if (typeof sc === 'string' && sc.trim()) {
            pendingSseScopes.add(sc.trim());
          }
        }
      }
      if (sseDirtyDebounceTimer) clearTimeout(sseDirtyDebounceTimer);
      sseDirtyDebounceTimer = setTimeout(() => {
        sseDirtyDebounceTimer = null;
        if (!cancelled) {
          const drainedScopes = Array.from(pendingSseScopes);
          pendingSseScopes.clear();
          triggerStaffPullRef.current?.(false, drainedScopes.length > 0 ? drainedScopes : undefined);
        }
      }, 320);
    };

    const handleIncomingReceiptsSnapshot = (incoming: DarajaC2BReceipt[]) => {
      if (cancelled || !hasVerifiedDarajaForTenant) return;
      const list = Array.isArray(incoming) ? incoming.slice(0, 120) : [];
      const seen = seenC2BTransIdsRef.current;

      if (!initialC2BLoadedRef.current) {
        list.forEach((r) => {
          if (r?.transId) seen.add(r.transId);
        });
        initialC2BLoadedRef.current = true;
      } else {
        const newlyAvailableIds: string[] = [];
        for (const r of list) {
          if (!r?.transId) continue;
          if (!seen.has(r.transId) && r.status === 'available') {
            newlyAvailableIds.push(r.transId);
          }
          seen.add(r.transId);
        }
        if (newlyAvailableIds.length > 0) {
          soundFx.playSuccess();
          setDismissedC2BIds((prev) => prev.filter((id) => !newlyAvailableIds.includes(id)));
        }
      }

      setC2bReceipts(list);
    };

    const stopPolling = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const stopSse = () => {
      if (unsubSse) {
        unsubSse();
        unsubSse = undefined;
      }
    };

    const pollInboxOnce = async () => {
      if (cancelled || !hasVerifiedDarajaForTenant) return;
      const token = await getC2BAuthToken();
      if (cancelled) return;
      if (!token) {
        setC2bStreamStatus('offline');
        return;
      }
      const res = await fetchDarajaC2BInbox(activeBusinessId, token, currentLocation.id);
      if (cancelled) return;
      if (res.success) {
        setC2bStreamStatus('connected');
        handleIncomingReceiptsSnapshot(res.receipts);
      } else if (/unauthorized|access denied|401|403/i.test(res.error || '')) {
        setC2bStreamStatus('offline');
      } else {
        setC2bStreamStatus('reconnecting');
      }
    };

    const startSlowPollingFallback = () => {
      if (cancelled || pollTimer || !hasVerifiedDarajaForTenant) return;
      setC2bStreamStatus('connecting');
      void pollInboxOnce();
      pollTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void pollInboxOnce();
      }, 30_000);
    };

    const startAuthenticatedSse = () => {
      if (cancelled || unsubSse) return;
      stopPolling();
      unsubSse = subscribeToDarajaC2BStream({
        businessId: activeBusinessId,
        locationId: currentLocation.id,
        includeC2B: hasVerifiedDarajaForTenant,
        getToken: getC2BAuthToken,
        onStatusChange: (status) => {
          if (!cancelled && hasVerifiedDarajaForTenant) setC2bStreamStatus(status);
        },
        onSnapshot: (receipts) => {
          handleIncomingReceiptsSnapshot(receipts);
        },
        onSnapshotMeta: (meta) => {
          if (cancelled) return;
          if (meta?.lastChangeAt) {
            const prevChangeAt = tenantLastChangeAtRef.current[activeBusinessId] || '';
            if (!prevChangeAt || meta.lastChangeAt > prevChangeAt) {
              tenantLastChangeAtRef.current[activeBusinessId] = meta.lastChangeAt;
            }
          }
          if (typeof meta?.dirtyVersion === 'number' && meta.dirtyVersion > 0) {
            const knownVer = staffDirtyVersionRef.current[activeBusinessId] || 0;
            if (knownVer === 0) {
              staffDirtyVersionRef.current[activeBusinessId] = meta.dirtyVersion;
              void setTerminalMeta(`staffDirtyVersion:${activeBusinessId}`, meta.dirtyVersion).catch(() => {});
            } else if (meta.dirtyVersion > knownVer) {
              scheduleSseDirtyPull();
            }
          }
        },
        onTenantDirty: (event) => {
          if (cancelled) return;
          if (event?.businessId && event.businessId !== activeBusinessId) return;
          const knownVer = staffDirtyVersionRef.current[activeBusinessId] || 0;
          if (typeof event?.dirtyVersion === 'number' && event.dirtyVersion > knownVer) {
            scheduleSseDirtyPull(event.scopes);
          }
        },
        onEvent: (_event, receipt) => {
          if (cancelled || !hasVerifiedDarajaForTenant || !receipt?.transId) return;
          const seen = seenC2BTransIdsRef.current;
          const isNewAvailable = !seen.has(receipt.transId) && receipt.status === 'available';
          seen.add(receipt.transId);
          if (isNewAvailable) {
            soundFx.playSuccess();
            setDismissedC2BIds((prev) => prev.filter((id) => id !== receipt.transId));
          }
          mergeC2BReceiptUpdate(receipt);
        },
        onFatalFallback: (reason) => {
          if (cancelled) return;
          stopSse();
          if (reason === 'unsupported' && hasVerifiedDarajaForTenant) {
            startSlowPollingFallback();
          }
        },
      });
    };

    startAuthenticatedSse();
    unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (cancelled) return;
      if (fbUser && !unsubSse) {
        startAuthenticatedSse();
      }
    });

    return () => {
      cancelled = true;
      if (sseDirtyDebounceTimer) {
        clearTimeout(sseDirtyDebounceTimer);
        sseDirtyDebounceTimer = null;
      }
      stopPolling();
      stopSse();
      if (unsubAuth) unsubAuth();
    };
  }, [
    isOnline,
    firebaseUid,
    isActiveTenantSubscriptionAuthorized,
    currentUser?.id,
    currentUserProvider,
    currentUserBusinessId,
    activeBusinessId,
    currentLocation.id,
    hasVerifiedDarajaForTenant,
    getC2BAuthToken,
    mergeC2BReceiptUpdate,
  ]);

  const dismissBannerC2BReceipt = useCallback((transId: string) => {
    setDismissedC2BIds((prev) => (prev.includes(transId) ? prev : [...prev, transId]));
  }, []);

  const claimC2BReceiptForCheckout = useCallback(
    async (
      receipt: DarajaC2BReceipt
    ): Promise<{ success: boolean; conflict?: boolean; receipt?: DarajaC2BReceipt; error?: string }> => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return { success: false, error: 'Live C2B claims are unavailable in Demo mode.' };
      }
      const token = await getC2BAuthToken();
      if (!token) {
        return { success: false, error: 'Authentication token required to claim M-Pesa receipt.' };
      }
      const res = await claimDarajaC2BReceipt(
        {
          businessId: activeBusinessId,
          transId: receipt.transId,
          cashierId: currentCashier.id,
          cashierName: currentCashier.name,
          terminalName: currentLocation.terminalName || currentLocation.name || 'POS Terminal',
          locationId: currentLocation.id,
        },
        token
      );
      if (res.receipt) {
        mergeC2BReceiptUpdate(res.receipt);
      }
      return res;
    },
    [
      activeBusinessId,
      currentCashier.id,
      currentCashier.name,
      currentLocation.id,
      currentLocation.name,
      currentLocation.terminalName,
      getC2BAuthToken,
      mergeC2BReceiptUpdate,
    ]
  );

  const attachSaleToC2BReceipt = useCallback(
    async (transId: string, tx: Transaction): Promise<boolean> => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) return false;
      const token = await getC2BAuthToken();
      if (!token) return false;
      const ok = await attachSaleToDarajaC2BReceipt(
        {
          businessId: activeBusinessId,
          transId,
          transactionId: tx.id,
          receiptNumber: tx.receiptNumber,
        },
        token
      );
      if (ok) {
        setC2bReceipts((prev) =>
          prev.map((r) =>
            r.transId === transId
              ? { ...r, claimedTransactionId: tx.id, claimedReceiptNumber: tx.receiptNumber }
              : r
          )
        );
      }
      return ok;
    },
    [activeBusinessId, getC2BAuthToken]
  );

  const releaseClaimedC2BReceipt = useCallback(
    async (transId: string): Promise<boolean> => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) return false;
      const token = await getC2BAuthToken();
      if (!token) return false;
      const ok = await releaseDarajaC2BReceipt(
        {
          businessId: activeBusinessId,
          transId,
          cashierId: currentCashier.id,
        },
        token
      );
      if (ok) {
        setC2bReceipts((prev) =>
          prev.map((r) =>
            r.transId === transId
              ? {
                  ...r,
                  status: 'available',
                  claimedAt: undefined,
                  claimedByCashierId: undefined,
                  claimedByCashierName: undefined,
                  claimedByTerminal: undefined,
                  claimedLocationId: undefined,
                  claimedTransactionId: undefined,
                  claimedReceiptNumber: undefined,
                }
              : r
          )
        );
      }
      return ok;
    },
    [activeBusinessId, currentCashier.id, getC2BAuthToken]
  );

  const settleCartWithC2BReceipt = useCallback(
    async (
      receipt: DarajaC2BReceipt,
      options?: SettleCartWithC2BOptions
    ): Promise<boolean> => {
      if (!activeShift || activeShift.status !== 'open') {
        soundFx.playError();
        showToast(
          'Checkout Blocked: Open an active shift session before settling M-Pesa payments.',
          'error'
        );
        setIsShiftModalOpen(true);
        return false;
      }

      const currentCart = checkoutBridgeRef.current?.getCart() ?? [];
      const currentCartTotal = checkoutBridgeRef.current?.getCartTotal() ?? 0;

      if (currentCart.length === 0) {
        soundFx.playError();
        showToast('Cart is empty. Add items or use Apply / Split in checkout.', 'warning');
        return false;
      }

      for (const cartItem of currentCart) {
        const prod = allProducts.find((p) => p.id === cartItem.productId);
        const stock = prod ? (prod.stockByLocation[currentLocation.id] ?? 0) : 0;
        if (stock <= 0) {
          soundFx.playError();
          showToast(
            `Cannot settle: "${cartItem.productName}" is out of stock at ${currentLocation.name}.`,
            'error'
          );
          return false;
        }
        if (cartItem.quantity > stock) {
          soundFx.playError();
          showToast(
            `Cannot settle: Cart quantity (${cartItem.quantity}) exceeds stock (${stock}) for "${cartItem.productName}".`,
            'error'
          );
          return false;
        }
      }

      if (Math.abs(receipt.transAmount - currentCartTotal) > 0.5) {
        soundFx.playError();
        showToast(
          `M-Pesa amount (${currentLocation.currency} ${receipt.transAmount.toFixed(2)}) differs from cart (${currentLocation.currency} ${currentCartTotal.toFixed(2)}). Use Apply / Split instead.`,
          'warning'
        );
        return false;
      }

      options?.onStageChange?.('claiming');
      const claimRes = await claimC2BReceiptForCheckout(receipt);
      if (!claimRes.success) {
        soundFx.playError();
        showToast(
          claimRes.error || 'This M-Pesa payment was already claimed by another counter.',
          'error'
        );
        return false;
      }

      try {
        options?.onStageChange?.('committing');
        const tx = await processPayment('mpesa', {
          mpesaPhone: receipt.payerPhoneMasked || receipt.payerDisplayName || 'M-Pesa C2B',
          mpesaCode: receipt.transId,
          mpesaMode: 'c2b_live',
          mpesaType: receipt.transactionType.toLowerCase().includes('pay') ? 'paybill' : 'buy_goods',
          mpesaTarget: `${receipt.transactionType} ${receipt.shortCode}`,
          paymentProvider: 'daraja',
          paymentReference: receipt.id,
          roundingDifference: 0,
          c2bTransId: receipt.transId,
          deferReceiptModal: options?.deferReceiptModal,
        });
        void attachSaleToC2BReceipt(receipt.transId, tx);
        setPendingCheckoutC2BReceipt((prev) => (prev?.transId === receipt.transId ? null : prev));
        options?.onCommitted?.(tx);
        safeConfetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.7 },
        });
        return true;
      } catch (err) {
        console.error('1-tap C2B settlement failed:', err);
        void releaseClaimedC2BReceipt(receipt.transId);
        return false;
      }
    },
    [
      activeShift,
      allProducts,
      attachSaleToC2BReceipt,
      claimC2BReceiptForCheckout,
      currentLocation,
      processPayment,
      releaseClaimedC2BReceipt,
      setIsShiftModalOpen,
      showToast,
    ]
  );

  // 12.5 Returns & Refunds Processing
  const processRefund = useCallback(
    async (params: {
      transactionId: string;
      refundMethod: 'original' | 'cash' | 'mpesa' | 'card' | 'store_credit';
      refundReason: string;
      refundNote?: string;
      customerName?: string;
      customerPhone?: string;
      items: Array<{
        productId: string;
        quantity: number;
        restockToInventory: boolean;
        reason?: string;
      }>;
      authorizingSupervisorId?: string;
      authorizingSupervisorName?: string;
      authorizingSupervisorRole?: string;
      isSupervisorOverride?: boolean;
      supervisorOverrideReason?: string;
      transactionOverride?: Transaction;
    }): Promise<{ success: boolean; refundRecord?: RefundRecord; error?: string }> => {
      if (!isSuperAdmin && !requireCapability('returnsAndRefunds')) {
        return { success: false, error: 'Returns & Refunds require a Business or Premium subscription.' };
      }
      // Strict Guardrail: Refund tendering requires an open shift session
      if (!activeShift || activeShift.status !== 'open') {
        soundFx.playError();
        showToast(
          'Refund Blocked: An active shift session is required before tendering refunds or processing returns.',
          'error'
        );
        setIsShiftModalOpen(true);
        return { success: false, error: 'No active shift session open' };
      }

      const {
        transactionId,
        refundMethod,
        refundReason,
        refundNote,
        customerName,
        customerPhone,
        items,
        authorizingSupervisorId,
        authorizingSupervisorName,
        authorizingSupervisorRole,
        isSupervisorOverride,
        supervisorOverrideReason,
        transactionOverride,
      } = params;

      // Find target transaction in hot 7-day memory or supplied 5-year cloud lookup override
      const targetTx = transactionOverride || allTransactions.find((t) => t.id === transactionId);
      if (!targetTx) {
        showToast('Original transaction could not be located.', 'error');
        return { success: false, error: 'Transaction not found' };
      }

      if (targetTx.status === 'refunded') {
        showToast('This transaction has already been fully refunded.', 'error');
        return { success: false, error: 'Transaction already fully refunded' };
      }

      // Calculate previously refunded quantities for each line item
      const previouslyRefundedQtyMap: Record<string, number> = {};
      (targetTx.refunds || []).forEach((prevRef) => {
        prevRef.items.forEach((it) => {
          previouslyRefundedQtyMap[it.productId] =
            (previouslyRefundedQtyMap[it.productId] || 0) + it.quantity;
        });
      });

      // Filter to items with quantity > 0
      const itemsToRefund = items.filter((it) => it.quantity > 0);
      if (itemsToRefund.length === 0) {
        showToast('Please select at least one item to return.', 'error');
        return { success: false, error: 'No items selected for refund' };
      }

      // Validate quantities against original purchase
      const refundItemsRecord: RefundItem[] = [];
      let calculatedSubtotalRefund = 0;
      let calculatedTaxRefund = 0;
      let calculatedTotalRefund = 0;

      for (const reqItem of itemsToRefund) {
        const origItem = targetTx.items.find((ci) => ci.productId === reqItem.productId);
        if (!origItem) {
          return { success: false, error: `Item ${reqItem.productId} was not part of original sale.` };
        }
        const alreadyRefunded = previouslyRefundedQtyMap[reqItem.productId] || 0;
        const availableToReturn = origItem.quantity - alreadyRefunded;
        if (reqItem.quantity > availableToReturn) {
          return {
            success: false,
            error: `Cannot return ${reqItem.quantity} of ${origItem.productName}. Only ${availableToReturn} eligible for refund.`,
          };
        }

        // Calculate proportional unit prices taking both percentage & flat discounts and inclusive/exclusive tax into account
        const discountedUnitPrice = getItemDiscountedUnitPrice(origItem);
        const isTxExclusive = targetTx.pricingType === 'exclusive';
        const lineItemSubtotal = isTxExclusive
          ? Number((discountedUnitPrice * reqItem.quantity).toFixed(2))
          : Number(((discountedUnitPrice / (1 + origItem.taxRate)) * reqItem.quantity).toFixed(2));
        const lineItemTotal = isTxExclusive
          ? Number((lineItemSubtotal * (1 + origItem.taxRate)).toFixed(2))
          : Number((discountedUnitPrice * reqItem.quantity).toFixed(2));
        const lineItemTax = Number((lineItemTotal - lineItemSubtotal).toFixed(2));
        const refundUnitGross = Number((lineItemTotal / reqItem.quantity).toFixed(2));

        calculatedSubtotalRefund += lineItemSubtotal;
        calculatedTaxRefund += lineItemTax;
        calculatedTotalRefund += lineItemTotal;

        refundItemsRecord.push({
          productId: origItem.productId,
          productName: origItem.productName,
          sku: origItem.sku,
          barcode: origItem.barcode,
          quantity: reqItem.quantity,
          unitPrice: origItem.unitPrice,
          taxRate: origItem.taxRate,
          taxTypeCode: origItem.taxTypeCode,
          refundUnitAmount: refundUnitGross,
          refundTotalAmount: lineItemTotal,
          restockToInventory: reqItem.restockToInventory,
          restockLocationId: targetTx.locationId,
          reason: reqItem.reason || refundReason,
        });
      }

      // Generate refund reference and timestamp
      const refundRefNumber = `REF-${Date.now().toString().slice(-6)}`;
      const timestamp = new Date().toISOString();
      const isSandboxRefund = Boolean(currentUser?.isDemoSession || isDemoBusinessId(activeBusinessId));
      const shouldAutoTransmitCn = isEtimsRelayEnabled(
        currentBusiness?.taxSettings,
        currentBusiness,
        pricingTiersRef.current
      );
      const anyNonRestocked = refundItemsRecord.some((ri) => !ri.restockToInventory);
      const initialCreditNote: DigitaxCreditNoteData | undefined =
        !isSandboxRefund && shouldAutoTransmitCn
          ? {
              status: 'PENDING',
              saleId: targetTx.etimsData?.saleId,
              originalTraderInvoiceNumber:
                targetTx.etimsData?.traderInvoiceNumber ||
                formatTraderInvoiceNumber(targetTx.receiptNumber),
              traderInvoiceNumber: formatTraderInvoiceNumber(refundRefNumber),
              reasonCode: deriveKraCreditNoteReasonCode(refundReason, anyNonRestocked),
              attemptCount: 0,
            }
          : undefined;

      const newRefundRecord: RefundRecord = {
        id: `ref-${Date.now()}`,
        refundNumber: refundRefNumber,
        transactionId: targetTx.id,
        receiptNumber: targetTx.receiptNumber,
        timestamp,
        shiftId: activeShift ? activeShift.id : undefined,
        cashierId: currentCashier.id, // Performing operator
        cashierName: currentCashier.name, // Performing operator
        authorizingSupervisorId,
        authorizingSupervisorName,
        authorizingSupervisorRole,
        isSupervisorOverride,
        supervisorOverrideReason,
        locationId: currentLocation.id,
        locationName: currentLocation.name,
        refundMethod,
        refundReason,
        refundNote: refundNote?.trim() || undefined,
        items: refundItemsRecord,
        subtotalRefund: Number(calculatedSubtotalRefund.toFixed(2)),
        taxRefund: Number(calculatedTaxRefund.toFixed(2)),
        totalRefund: Number(calculatedTotalRefund.toFixed(2)),
        customerName: customerName?.trim() || undefined,
        customerPhone: customerPhone?.trim() || undefined,
        etimsCreditNote: initialCreditNote,
      };

      // Edge Case 1: If supervisor override was performed, log to dedicated supervisor audit ledger
      if (authorizingSupervisorId && authorizingSupervisorName) {
        logSupervisorOverride({
          locationId: currentLocation.id,
          locationName: currentLocation.name,
          shiftId: activeShift?.id,
          overrideType: 'refund',
          performingOperatorId: currentCashier.id,
          performingOperatorName: currentCashier.name,
          performingOperatorRole: currentCashier.role,
          authorizingSupervisorId,
          authorizingSupervisorName,
          authorizingSupervisorRole: authorizingSupervisorRole || 'Supervisor',
          transactionId: targetTx.id,
          receiptNumber: targetTx.receiptNumber,
          refundNumber: refundRefNumber,
          reason: supervisorOverrideReason || refundReason,
          details: {
            amount: Number(calculatedTotalRefund.toFixed(2)),
            notes: refundNote,
            items: refundItemsRecord.map((i) => ({
              productId: i.productId,
              productName: i.productName,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
            })),
          },
        });
      }

      // Determine updated status of the transaction
      const existingRefunds = targetTx.refunds || [];
      const updatedRefunds = [...existingRefunds, newRefundRecord];
      const newTotalRefunded = Number(((targetTx.totalRefunded || 0) + newRefundRecord.totalRefund).toFixed(2));

      // Calculate total original quantities vs total refunded quantities across all items
      let isFullyRefunded = true;
      for (const origItem of targetTx.items) {
        const totalRefundedForThisItem = updatedRefunds.reduce((sum, r) => {
          const matching = r.items.find((ri) => ri.productId === origItem.productId);
          return sum + (matching ? matching.quantity : 0);
        }, 0);
        if (totalRefundedForThisItem < origItem.quantity) {
          isFullyRefunded = false;
          break;
        }
      }

      const updatedStatus: 'refunded' | 'partially_refunded' = isFullyRefunded
        ? 'refunded'
        : 'partially_refunded';

      const updatedTx: Transaction = {
        ...targetTx,
        status: updatedStatus,
        refunds: updatedRefunds,
        totalRefunded: newTotalRefunded,
        syncedToCloud: isOnline,
        syncTimestamp: isOnline ? timestamp : undefined,
      };

      // Update in local transactions state (only keep in hot memory if already present) & refresh BI daily rollup
      const wasInHotMemory = allTransactions.some((t) => t.id === targetTx.id);
      const nextTxsAfterRefund = wasInHotMemory
        ? allTransactions.map((t) => (t.id === targetTx.id ? updatedTx : t))
        : [updatedTx, ...allTransactions];
      if (wasInHotMemory) {
        setAllTransactions((prev) =>
          prev.map((t) => (t.id === targetTx.id ? updatedTx : t))
        );
      }
      syncRollupForTransactions(nextTxsAfterRefund, undefined, [
        String(targetTx.timestamp || timestamp).slice(0, 10),
        timestamp.slice(0, 10),
      ]);

      // Restock products to inventory if restockToInventory is enabled
      const restockedProducts: { name: string; qty: number }[] = [];
      const refundMovements: ReturnType<typeof buildStockMovementEntry>[] = [];
      const updatedProductsState = allProducts.map((prod) => {
        const returnItem = refundItemsRecord.find(
          (ri) => ri.productId === prod.id && ri.restockToInventory
        );
        if (!returnItem) return prod;
        const targetLocId = returnItem.restockLocationId || currentLocation.id;
        const targetLoc = locations.find((l) => l.id === targetLocId);
        const currentLocStock = prod.stockByLocation[targetLocId] || 0;
        const newStock = currentLocStock + returnItem.quantity;
        restockedProducts.push({ name: prod.name, qty: returnItem.quantity });
        refundMovements.push(
          buildStockMovementEntry({
            id: `mov-${refundRefNumber || targetTx.id}-ref-${refundMovements.length}`,
            businessId: prod.businessId || activeBusinessId,
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            locationId: targetLocId,
            locationName: targetLoc?.name || currentLocation.name,
            movementType: 'refund_restock',
            previousQty: currentLocStock,
            deltaQty: returnItem.quantity,
            newQty: newStock,
            unitCost: prod.buyingPrice ?? null,
            referenceType: 'refund',
            referenceId: refundRefNumber || targetTx.id,
            referenceCode: refundRefNumber || targetTx.receiptNumber,
            reason: `Refund restock for #${targetTx.receiptNumber}`,
            actorId: currentCashier.id,
            actorName: currentCashier.name,
            actorRole: currentCashier.role,
            occurredAt: timestamp,
          })
        );
        return {
          ...prod,
          stockByLocation: {
            ...prod.stockByLocation,
            [targetLocId]: newStock,
          },
        };
      });
      setAllProducts(updatedProductsState);
      if (refundMovements.length > 0) {
        void enqueueStockMovements(refundMovements);
      }

      // Transactional Outbox + Cloud Firestore synchronization
      void queueMutationToOutbox({
        businessId: updatedTx.businessId || activeBusinessId,
        collectionName: 'transactions',
        docId: updatedTx.id,
        operation: 'upsert',
        payload: updatedTx,
        label: `Refund ${refundRefNumber}`,
      });

      refundItemsRecord.forEach((ri) => {
        if (ri.restockToInventory) {
          const prod = updatedProductsState.find((p) => p.id === ri.productId);
          if (prod) {
            void queueMutationToOutbox({
              businessId: prod.businessId || activeBusinessId,
              collectionName: 'products',
              docId: prod.id,
              operation: 'upsert',
              payload: prod,
              label: `Restock ${prod.name}`,
            });
          }
        }
      });

      // If refund was tendered as store credit, credit the customer profile ledger
      if (refundMethod === 'store_credit') {
        const custId = targetTx.customerId;
        const matchingCust = allCustomers.find((c) => (custId && c.id === custId) || (customerPhone && c.phone === customerPhone));
        if (matchingCust) {
          const targetCustBizId = matchingCust.businessId || activeBusinessId;
          const newCreditBalance = Number(((matchingCust.storeCreditBalance || 0) + newRefundRecord.totalRefund).toFixed(2));
          const ledgerEntry: CustomerCreditLedgerEntry = {
            id: `ledg-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
            businessId: targetCustBizId,
            customerId: matchingCust.id,
            timestamp,
            type: 'refund_credit',
            amount: newRefundRecord.totalRefund,
            balanceAfter: newCreditBalance,
            referenceId: refundRefNumber,
            notes: `Refund #${refundRefNumber} credited to store credit tab (${refundItemsRecord.length} item${refundItemsRecord.length > 1 ? 's' : ''})`,
            recordedByCashierId: currentCashier?.id,
            recordedByCashierName: currentCashier?.name,
          };
          const updatedCust: Customer = {
            ...matchingCust,
            storeCreditBalance: newCreditBalance,
            ledger: [ledgerEntry, ...(matchingCust.ledger || [])],
            updatedAt: timestamp,
          };
          setAllCustomers((prev) => prev.map((c) => (c.id === matchingCust.id ? updatedCust : c)));
          if (checkoutBridgeRef.current?.getSelectedCustomer()?.id === matchingCust.id) {
            checkoutBridgeRef.current.setSelectedCustomer(updatedCust);
          }
          void queueMutationToOutbox({
            businessId: targetCustBizId,
            collectionName: 'customers',
            docId: matchingCust.id,
            operation: 'upsert',
            payload: updatedCust,
            scopedFields: {
              storeCreditBalance: newCreditBalance,
              updatedAt: timestamp,
            },
            label: `Refund store credit ${matchingCust.name}`,
          });
          void queueMutationToOutbox({
            businessId: targetCustBizId,
            collectionName: 'customer_ledger',
            docId: ledgerEntry.id,
            operation: 'upsert',
            payload: ledgerEntry,
            label: `Refund ledger ${matchingCust.name}`,
          });
        }
      }

      // Log action for super admin / audit trail
      if (isSuperAdmin) {
        logSuperAdminAction(
          activeBusinessId,
          'transaction',
          targetTx.id,
          'update',
          `Processed ${updatedStatus === 'refunded' ? 'Full' : 'Partial'} Refund ${refundRefNumber} on receipt ${targetTx.receiptNumber} (${currentLocation.currency} ${newRefundRecord.totalRefund.toFixed(2)})`,
          targetTx,
          updatedTx
        );
      }

      // Add sync log
      const restockSummary = restockedProducts.length > 0
        ? ` (${restockedProducts.map((p) => `+${p.qty} ${p.name}`).join(', ')} restocked)`
        : '';
      const logEvent: SyncLogEvent = {
        id: `log-${Date.now()}`,
        businessId: activeBusinessId,
        timestamp,
        locationId: currentLocation.id,
        locationName: currentLocation.name,
        type: 'refund_sync',
        recordsAffected: 1 + restockedProducts.length,
        status: isOnline ? 'success' : 'queued',
        details: `Refund #${refundRefNumber} issued for Receipt #${targetTx.receiptNumber} (${currentLocation.currency} ${newRefundRecord.totalRefund.toFixed(2)})${restockSummary}`,
      };
      setAllSyncLogs((prev) => [logEvent, ...prev]);

      soundFx.playSuccess();
      showToast(
        `Refund ${refundRefNumber} of ${currentLocation.currency} ${newRefundRecord.totalRefund.toFixed(2)} processed successfully!`,
        'success'
      );

      // Auto-issue KRA eTIMS Credit Note (or enqueue into Sync Outbox if offline / awaiting sale signing)
      if (!isSandboxRefund && shouldAutoTransmitCn) {
        if (isOnline && auth.currentUser) {
          void transmitCreditNoteToDigitax(updatedTx, newRefundRecord);
        } else {
          void queueMutationToOutbox({
            businessId: activeBusinessId,
            collectionName: 'etims_credit_notes',
            docId: `${updatedTx.id}::${newRefundRecord.id}`,
            operation: 'upsert',
            payload: {
              transactionId: updatedTx.id,
              refundId: newRefundRecord.id,
              refundNumber: newRefundRecord.refundNumber,
              reason: 'Terminal offline during refund',
              refund: newRefundRecord,
              originalTx: updatedTx,
            },
            label: `eTIMS Credit Note ${newRefundRecord.refundNumber}`,
            immediateDispatch: false,
          });
        }
      }

      // Set active refund receipt for instant display & printing
      setActiveRefundReceipt({
        refund: newRefundRecord,
        originalTx: updatedTx,
      });

      return { success: true, refundRecord: newRefundRecord };
    },
    [
      allTransactions,
      allProducts,
      currentCashier,
      currentLocation,
      activeBusinessId,
      isOnline,
      isSuperAdmin,
      logSuperAdminAction,
      showToast,
      currentUser,
      currentBusiness?.taxSettings?.autoTransmitEtims,
      currentBusiness?.plan,
      currentBusiness?.status,
      currentBusiness?.subscription,
      transmitCreditNoteToDigitax,
      queueMutationToOutbox,
    ]
  );

  const openReturnsModal = useCallback(
    (tx?: Transaction | null) => {
      if (!isSuperAdmin && !requireCapability('returnsAndRefunds')) {
        return;
      }
      setSelectedReturnTx(tx || null);
      setIsReturnsModalOpen(true);
    },
    [isSuperAdmin, requireCapability]
  );

  const closeReturnsModal = useCallback(() => {
    setIsReturnsModalOpen(false);
    setSelectedReturnTx(null);
  }, []);

  // 12.5 Shift Management Operations
  const openShift = useCallback(
    (openingFloat: number, notes?: string, denominations?: Record<string, number>, resolveInterrupted = false): ShiftSession => {
      // Edge Case 2: Shift handovers must require the outgoing session to be closed and attributed before the incoming session opens, with no cross-session activity sharing
      if (activeShift && activeShift.status === 'open') {
        soundFx.playError();
        const msg = `Shift Handover Required: Shift #${activeShift.shiftNumber} for ${activeShift.cashierName} is currently open. The outgoing session must be balanced, closed, and attributed before an incoming session can open.`;
        showToast(msg, 'error');
        throw new Error(msg);
      }

      // Check for unresolved interrupted session at this location or business
      const interruptedSessions = shiftHistory.filter(
        (s) => s.status === 'interrupted' && (s.locationId === currentLocation.id || s.businessId === activeBusinessId)
      );
      if (interruptedSessions.length > 0) {
        if (resolveInterrupted) {
          // Cleanly auto-close and reconcile the interrupted session so opening the new session proceeds smoothly
          const closedAt = new Date().toISOString();
          const interruptedIds = new Set(interruptedSessions.map((s) => s.id));
          const autoClosedShifts: ShiftSession[] = interruptedSessions.map((s) => ({
            ...s,
            status: 'closed',
            closedAt,
            updatedAt: closedAt,
            closingCountedCash: s.openingFloat,
            expectedCash: s.openingFloat,
            cashVariance: 0,
            closingNotes:
              (s.interruptionNote ? s.interruptionNote + ' | ' : '') +
              `Auto-reconciled & closed upon initializing new shift by ${currentCashier.name}`,
            isPendingCloudSync: !isOnline,
          }));
          const autoClosedMap = new Map(autoClosedShifts.map((s) => [s.id, s]));
          setAllShifts((prev) =>
            prev.map((s) => (interruptedIds.has(s.id) ? autoClosedMap.get(s.id) || s : s))
          );
          autoClosedShifts.forEach((s) => pushShiftToCloud(s));
        } else {
          const first = interruptedSessions[0];
          soundFx.playError();
          const msg = `Unresolved Interrupted Session: Shift #${first.shiftNumber} (Operator: ${first.cashierName}) was interrupted. It must be resumed or reconciled/closed before opening a new session.`;
          showToast(msg, 'error');
          throw new Error(msg);
        }
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = nowIso.slice(0, 10).replace(/-/g, '');
      const tenantShifts = allShifts.filter((s) => s.businessId === activeBusinessId);
      const shiftNumber = `SH-${dateStr}-${String(tenantShifts.length + 1).padStart(3, '0')}`;
      const newShift: ShiftSession = {
        id: `shift-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        shiftNumber,
        businessId: activeBusinessId,
        locationId: currentLocation.id,
        locationName: currentLocation.name,
        terminalName: currentLocation.terminalName || 'Terminal #01',
        cashierId: currentCashier.id,
        cashierName: currentCashier.name,
        openedAt: nowIso,
        updatedAt: nowIso,
        openingFloat: Number(openingFloat) || 0,
        openingFloatDenominations: denominations,
        openingNotes: notes || '',
        status: 'open',
        cashDrops: [],
        expenses: [],
        cashSales: 0,
        cashRefunds: 0,
        mpesaSales: 0,
        cardSales: 0,
        totalSales: 0,
        transactionCount: 0,
        isPendingCloudSync: !isOnline,
      };

      setAllShifts((prev) => [newShift, ...prev]);
      pushShiftToCloud(newShift);
      soundFx.playChime();
      showToast(
        `Shift #${shiftNumber} opened with ${currentLocation.currency} ${Number(openingFloat).toLocaleString()} float`,
        'success'
      );
      return newShift;
    },
    [allShifts, activeShift, shiftHistory, activeBusinessId, currentLocation, currentCashier, isOnline, showToast, pushShiftToCloud]
  );

  const recordCashDrop = useCallback(
    (amount: number, reason: string, authorizedBy?: string, envelopeNumber?: string) => {
      if (!activeShift) {
        showToast('No active shift is open to record a cash drop.', 'error');
        return;
      }
      const drop: CashDrop = {
        id: `drop-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        shiftId: activeShift.id,
        businessId: activeBusinessId,
        locationId: currentLocation.id,
        timestamp: new Date().toISOString(),
        amount: Number(amount) || 0,
        reason: reason.trim() || 'Safe drop',
        cashierId: currentCashier.id,
        cashierName: currentCashier.name,
        authorizedBy: authorizedBy?.trim() || 'Supervisor',
        envelopeNumber: envelopeNumber?.trim() || undefined,
      };

      const updatedAt = new Date().toISOString();
      const updatedShift: ShiftSession = {
        ...activeShift,
        cashDrops: [drop, ...activeShift.cashDrops],
        updatedAt,
        isPendingCloudSync: !isOnline,
      };
      setAllShifts((prev) =>
        prev.map((s) => (s.id === activeShift.id ? updatedShift : s))
      );
      pushShiftToCloud(updatedShift);
      soundFx.playBarcodeBeep();
      showToast(
        `Safe drop of ${currentLocation.currency} ${drop.amount.toLocaleString()} recorded`,
        'success'
      );
    },
    [activeShift, activeBusinessId, currentLocation, currentCashier, isOnline, showToast, pushShiftToCloud]
  );

  const recordShiftExpense = useCallback(
    (params: {
      amount: number;
      category: ExpenseCategory;
      description: string;
      payee: string;
      approvedBy: string;
      receiptRef?: string;
    }) => {
      if (!activeShift) {
        showToast('No active shift is open to record petty cash paid from drawer.', 'error');
        return;
      }
      const expense: ShiftExpense = {
        id: `exp-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        shiftId: activeShift.id,
        businessId: activeBusinessId,
        locationId: currentLocation.id,
        timestamp: new Date().toISOString(),
        amount: Number(params.amount) || 0,
        category: params.category,
        description: params.description.trim(),
        payee: params.payee.trim(),
        approvedBy: params.approvedBy.trim() || 'Manager',
        cashierId: currentCashier.id,
        cashierName: currentCashier.name,
        receiptRef: params.receiptRef?.trim() || undefined,
      };

      const updatedAt = new Date().toISOString();
      const updatedShiftWithExpense: ShiftSession = {
        ...activeShift,
        expenses: [expense, ...activeShift.expenses],
        updatedAt,
        isPendingCloudSync: !isOnline,
      };
      const nextShiftsWithExpense = allShifts.map((s) =>
        s.id === activeShift.id ? updatedShiftWithExpense : s
      );
      setAllShifts((prev) =>
        prev.map((s) => (s.id === activeShift.id ? updatedShiftWithExpense : s))
      );
      pushShiftToCloud(updatedShiftWithExpense);
      syncRollupForTransactions(allTransactions, nextShiftsWithExpense, [
        expense.timestamp.slice(0, 10),
      ]);
      soundFx.playBarcodeBeep();
      showToast(
        `Petty cash expense of ${currentLocation.currency} ${expense.amount.toLocaleString()} recorded`,
        'success'
      );
    },
    [activeShift, activeBusinessId, currentLocation, currentCashier, isOnline, showToast, allShifts, allTransactions, syncRollupForTransactions, pushShiftToCloud]
  );

  const closeShift = useCallback(
    (params: {
      closingCountedCash: number;
      notes?: string;
      denominations?: Record<string, number>;
      handoverToCashierId?: string;
    }): ShiftSession => {
      const targetShift = activeShift || interruptedSession;
      if (!targetShift) {
        throw new Error('No active or interrupted shift to close');
      }

      // Live calculate transactions and refunds completed during this shift (strictly partitioned by shift)
      const sOpen = new Date(targetShift.openedAt).getTime();
      const sClose = targetShift.closedAt ? new Date(targetShift.closedAt).getTime() : Infinity;

      const shiftTxs = transactions.filter((t) => {
        // Tenant match guardrail
        if (t.businessId && t.businessId !== targetShift.businessId) return false;
        // Location match guardrail (if both specified)
        if (t.locationId && targetShift.locationId && t.locationId !== targetShift.locationId) return false;

        // Strict Edge Case 2: Session isolation - transactions with shiftId MUST match this shift
        if (t.shiftId) {
          return t.shiftId === targetShift.id;
        }

        // Fallback for legacy unassigned transactions strictly bounded by this shift's session window
        const tTime = new Date(t.timestamp).getTime();
        return !isNaN(tTime) && tTime >= sOpen - 2000 && tTime <= sClose;
      });

      let cashSales = 0;
      let cashRefunds = 0;
      let mpesaSales = 0;
      let cardSales = 0;

      // 1. Inflow: Counter sales tendered during this shift window
      shiftTxs.forEach((t) => {
        if (t.paymentMethod === 'cash') {
          cashSales += t.total;
        } else if (t.paymentMethod === 'split') {
          if (t.paymentDetails?.splitBreakdown && t.paymentDetails.splitBreakdown.length > 0) {
            t.paymentDetails.splitBreakdown.forEach((entry) => {
              if (entry.method === 'cash') cashSales += entry.amount;
              else if (entry.method === 'mpesa') mpesaSales += entry.amount;
              else if (entry.method === 'card') cardSales += entry.amount;
            });
          } else {
            const cashPortion = t.paymentDetails?.cashTendered || 0;
            cashSales += cashPortion;
            const nonCashPortion = Math.max(0, t.total - cashPortion);
            mpesaSales += nonCashPortion;
          }
        } else if (t.paymentMethod === 'mpesa') {
          mpesaSales += t.total;
        } else if (t.paymentMethod === 'card') {
          cardSales += t.total;
        }
      });

      // 2. Outflow: Cash refunds tendered during this shift (strictly partitioned by shiftId or session window)
      transactions.forEach((t) => {
        if (t.locationId !== targetShift.locationId) return;
        if (t.refunds && t.refunds.length > 0) {
          t.refunds.forEach((r) => {
            // Strict session isolation: if refund has shiftId, it must belong to this shift
            if (r.shiftId) {
              if (r.shiftId !== targetShift.id) return;
            } else {
              const rTime = new Date(r.timestamp).getTime();
              if (isNaN(rTime) || rTime < sOpen || rTime > sClose) return;
            }

            const isCashRefund =
              r.refundMethod === 'cash' ||
              (r.refundMethod === 'original' && t.paymentMethod === 'cash');
            if (isCashRefund) {
              cashRefunds += r.totalRefund;
            }
          });
        }
      });

      const totalExpenses = Number(
        targetShift.expenses.reduce((sum, e) => sum + e.amount, 0).toFixed(2)
      );
      const totalDrops = Number(
        targetShift.cashDrops.reduce((sum, d) => sum + d.amount, 0).toFixed(2)
      );
      cashSales = Number(cashSales.toFixed(2));
      cashRefunds = Number(cashRefunds.toFixed(2));

      // Strictly Enforced Formula:
      // Theoretical Expected Cash = Opening Float + Cash Sales - Cash Refunds - Cash Drops - Petty Cash Expenses
      const expectedCash = Number(
        (targetShift.openingFloat + cashSales - cashRefunds - totalDrops - totalExpenses).toFixed(2)
      );
      const counted = Number(Number(params.closingCountedCash || 0).toFixed(2));
      const variance = Number((counted - expectedCash).toFixed(2));

      const handoverCashier = params.handoverToCashierId
        ? systemUsers.find((u) => u.id === params.handoverToCashierId)
        : undefined;

      const closedAtIso = new Date().toISOString();
      const closedShift: ShiftSession = {
        ...targetShift,
        status: 'closed',
        closedAt: closedAtIso,
        updatedAt: closedAtIso,
        closedByCashierId: currentCashier.id,
        closedByCashierName: currentCashier.name,
        closingCountedCash: counted,
        closingDenominations: params.denominations,
        expectedCash,
        cashVariance: variance,
        closingNotes: params.notes || '',
        handoverToCashierId: handoverCashier?.id,
        handoverToCashierName: handoverCashier?.name,
        cashSales,
        cashRefunds,
        mpesaSales,
        cardSales,
        totalSales: cashSales + mpesaSales + cardSales,
        transactionCount: shiftTxs.length,
        isPendingCloudSync: !isOnline,
      };

      const updatedShiftsSnapshot = allShifts.map((s) =>
        s.id === targetShift.id ? closedShift : s
      );
      setAllShifts(updatedShiftsSnapshot);
      pushShiftToCloud(closedShift);

      // Clear any pending register cart items and receipts on shift close
      checkoutBridgeRef.current?.resetCartWith([]);
      setActiveReceipt(null);

      // Automatic OPFS binary checkpoint on every Shift Close
      void createOpfsBinarySnapshot({
        businessId: activeBusinessId,
        businessName: currentBusiness?.name || activeBusinessId,
        trigger: 'shift_close',
        data: {
          businesses: businesses.filter((b) => b.id === activeBusinessId),
          products: allProducts.filter((p) => p.businessId === activeBusinessId),
          categories: allCategories.filter((c) => c.businessId === activeBusinessId),
          locations: allLocations.filter((l) => l.businessId === activeBusinessId),
          systemUsers: allSystemUsers.filter((u) => u.businessId === activeBusinessId),
          customers: allCustomers.filter((c) => c.businessId === activeBusinessId),
          suppliers: allSuppliers.filter((s) => s.businessId === activeBusinessId),
          transactions: allTransactions.filter((t) => t.businessId === activeBusinessId),
          shifts: updatedShiftsSnapshot.filter((s) => s.businessId === activeBusinessId),
          biRollups: allAnalyticsRollups.filter((r) => r.businessId === activeBusinessId),
          biTargets: allAnalyticsTargets.filter((t) => t.businessId === activeBusinessId),
          biSavedViews: allAnalyticsSavedViews.filter((v) => v.businessId === activeBusinessId),
          outbox: outboxItems.filter((o) => o.businessId === activeBusinessId),
        },
      }).then((manifest) => {
        if (manifest) {
          setOpfsSnapshots((prev) => [manifest, ...prev.filter((m) => m.fileName !== manifest.fileName)].slice(0, 12));
          void refreshStorageQuotaTelemetry(manifest);
        }
      });

      soundFx.playPaymentSuccess();
      showToast(
        `Shift #${targetShift.shiftNumber} closed & OPFS archive snapshot recorded. Variance: ${currentLocation.currency} ${variance.toFixed(2)}`,
        variance === 0 ? 'success' : 'info'
      );

      if (
        currentBusiness?.shiftSummarySettings?.autoEmailOnShiftClose &&
        !isDemoBusinessId(activeBusinessId)
      ) {
        void sendShiftSummaryEmail({
          shift: closedShift,
          dispatchType: 'shift_close',
          silent: true,
        });
      }

      // Automatic non-blocking off-Google Cloudflare R2 snapshot on Shift Close
      if (isOnline && auth.currentUser && !isDemoBusinessId(activeBusinessId)) {
        const shiftClosePayload = buildTenantSnapshotPayload({
          businessId: activeBusinessId,
          business: (businesses.find((b) => b.id === activeBusinessId) || null) as Record<string, any> | null,
          products: allProducts as Record<string, any>[],
          categories: allCategories as Record<string, any>[],
          locations: allLocations as Record<string, any>[],
          systemUsers: allSystemUsers as Record<string, any>[],
          customers: allCustomers as Record<string, any>[],
          suppliers: allSuppliers as Record<string, any>[],
          transactions: allTransactions as Record<string, any>[],
          shifts: updatedShiftsSnapshot as Record<string, any>[],
          biRollups: allAnalyticsRollups as Record<string, any>[],
          biTargets: allAnalyticsTargets as Record<string, any>[],
          biSavedViews: allAnalyticsSavedViews as Record<string, any>[],
        });
        void createTenantR2Snapshot({
          businessId: activeBusinessId,
          businessName: currentBusiness?.name || activeBusinessId,
          createdByName: currentUser?.name || currentCashier?.name || 'Cashier',
          trigger: 'shift_close',
          data: shiftClosePayload,
        }).catch(() => {});
      }

      return closedShift;
    },
    [
      activeShift,
      interruptedSession,
      transactions,
      systemUsers,
      currentCashier,
      currentLocation,
      isOnline,
      showToast,
      activeBusinessId,
      currentBusiness?.name,
      businesses,
      allProducts,
      allCategories,
      allLocations,
      allSystemUsers,
      allCustomers,
      allSuppliers,
      allTransactions,
      allShifts,
      allAnalyticsRollups,
      allAnalyticsTargets,
      allAnalyticsSavedViews,
      outboxItems,
      refreshStorageQuotaTelemetry,
      currentBusiness?.shiftSummarySettings?.autoEmailOnShiftClose,
      sendShiftSummaryEmail,
      pushShiftToCloud,
    ]
  );

  const preserveShiftBeforeTeardown = useCallback(
    async (
      updatedShift: ShiftSession,
      updatedShiftsSnapshot: ShiftSession[],
      eventType: 'shift_closed_logout' | 'shift_interrupted_logout',
      details: string
    ) => {
      const targetBizId = updatedShift.businessId || activeBusinessId;
      if (!targetBizId || isDemoBusinessId(targetBizId)) return;

      // Commit shift snapshot (including opening float, cash drops, expenses, and interrupted/closed status)
      // directly to IndexedDB and Firestore before session teardown clears React state.
      await syncShiftsForBusiness(
        targetBizId,
        updatedShiftsSnapshot.filter((s) => s.businessId === targetBizId)
      ).catch((err) => console.warn('Shift pre-teardown persist notice:', err));

      // Attempt bounded Firestore write before auth teardown signs the user out
      await withTimeout(saveShiftToFirestore(updatedShift), 1800, false).catch(() => false);

      const opfsPromise = createOpfsBinarySnapshot({
        businessId: targetBizId,
        businessName: currentBusiness?.name || targetBizId,
        trigger: 'shift_close',
        data: {
          businesses: businesses.filter((b) => b.id === targetBizId),
          products: allProducts.filter((p) => p.businessId === targetBizId),
          categories: allCategories.filter((c) => c.businessId === targetBizId),
          locations: allLocations.filter((l) => l.businessId === targetBizId),
          systemUsers: allSystemUsers.filter((u) => u.businessId === targetBizId),
          customers: allCustomers.filter((c) => c.businessId === targetBizId),
          suppliers: allSuppliers.filter((s) => s.businessId === targetBizId),
          transactions: allTransactions.filter((t) => t.businessId === targetBizId),
          shifts: updatedShiftsSnapshot.filter((s) => s.businessId === targetBizId),
          biRollups: allAnalyticsRollups.filter((r) => r.businessId === targetBizId),
          biTargets: allAnalyticsTargets.filter((t) => t.businessId === targetBizId),
          biSavedViews: allAnalyticsSavedViews.filter((v) => v.businessId === targetBizId),
          outbox: outboxItems.filter((o) => o.businessId === targetBizId),
        },
      }).catch(() => null);

      const logId = `${eventType}-${updatedShift.id}-${Date.now()}`;
      const logPayload: SyncLogEvent = {
        id: logId,
        businessId: targetBizId,
        timestamp: new Date().toISOString(),
        locationId: updatedShift.locationId || currentLocation.id,
        locationName: currentLocation.name || 'Main Branch',
        type: 'heartbeat',
        recordsAffected: 1,
        status: isOnlineRef.current ? 'success' : 'queued',
        details,
      };
      setAllSyncLogs((prev) => [logPayload, ...prev].slice(0, 400));

      await withTimeout(opfsPromise, 1200, null);
    },
    [
      activeBusinessId,
      allAnalyticsRollups,
      allAnalyticsSavedViews,
      allAnalyticsTargets,
      allCategories,
      allCustomers,
      allLocations,
      allProducts,
      allSuppliers,
      allSystemUsers,
      allTransactions,
      businesses,
      currentBusiness?.name,
      currentLocation.id,
      currentLocation.name,
      outboxItems,
    ]
  );

  // 12.6 Forced Logout & Interrupted Sessions (Edge Case 4)
  // Forced logout (timeout, admin action, or system restart) must preserve attribution to the affected user
  // and flag the session as interrupted, not closed.
  const forceLogoutSession = useCallback(
    (reason: 'timeout' | 'admin_action' | 'system_restart', adminEmail?: string, note?: string) => {
      if (isTearingDownSessionRef.current) return;
      isTearingDownSessionRef.current = true;
      setIsAuthTransitioning(true);

      let interruptedShift: ShiftSession | null = null;
      let updatedShiftsSnapshot: ShiftSession[] = allShifts;

      if (activeShift && activeShift.status === 'open') {
        const shiftTxs = transactions.filter(
          (t) =>
            t.timestamp >= activeShift.openedAt &&
            (!t.shiftId || t.shiftId === activeShift.id)
        );
        const cashSales = shiftTxs
          .filter((t) => t.status === 'completed' && t.paymentMethod === 'cash')
          .reduce((s, t) => s + t.total, 0);
        const cashRefunds = shiftTxs
          .filter((t) => (t.status === 'refunded' || t.status === 'partially_refunded') && t.paymentMethod === 'cash')
          .reduce((s, t) => s + (t.totalRefunded || t.total), 0);
        const mpesaSales = shiftTxs
          .filter((t) => t.status === 'completed' && t.paymentMethod === 'mpesa')
          .reduce((s, t) => s + t.total, 0);
        const cardSales = shiftTxs
          .filter((t) => t.status === 'completed' && t.paymentMethod === 'card')
          .reduce((s, t) => s + t.total, 0);

        const interruptedAtIso = new Date().toISOString();
        interruptedShift = {
          ...activeShift,
          status: 'interrupted',
          interruptedAt: interruptedAtIso,
          updatedAt: interruptedAtIso,
          interruptionReason: reason,
          interruptedByAdminEmail: adminEmail,
          interruptionNote: note || `Session interrupted due to ${reason}`,
          cashSales,
          cashRefunds,
          mpesaSales,
          cardSales,
          totalSales: cashSales + mpesaSales + cardSales,
          transactionCount: shiftTxs.length,
          isPendingCloudSync: !isOnlineRef.current,
        };

        updatedShiftsSnapshot = allShifts.map((s) =>
          s.id === activeShift.id ? interruptedShift! : s
        );
        setAllShifts(updatedShiftsSnapshot);

        if (reason === 'admin_action') {
          logAdminActivity({
            category: 'security',
            action: 'force_logout_operator',
            description: `Administrator (${adminEmail || 'admin'}) forced logout for operator ${activeShift.cashierName}. Shift #${activeShift.shiftNumber} flagged as interrupted (attribution preserved).`,
            recordType: 'shift_session',
            recordId: activeShift.id,
            beforeValue: { status: 'open', cashier: activeShift.cashierName },
            afterValue: { status: 'interrupted', reason: 'admin_action' },
          });
        }
      }

      if (reason === 'admin_action') {
        try {
          localStorage.removeItem(OFFLINE_OWNER_VERIFIER_KEY);
          resetOfflineOwnerAttempts();
        } catch {
          // ignore
        }
      }

      localStorage.setItem(STORAGE_KEYS.IS_LOGGED_OUT, 'true');
      localStorage.setItem(STORAGE_KEYS.SESSION_CLEAN_EXIT, 'true');

      void runSerializedAuthOp(async () => {
        if (interruptedShift) {
          await preserveShiftBeforeTeardown(
            interruptedShift,
            updatedShiftsSnapshot,
            'shift_interrupted_logout',
            `Shift #${interruptedShift.shiftNumber} interrupted (${reason}) for ${interruptedShift.cashierName}. Total sales: ${interruptedShift.totalSales || 0}.`
          );
        }
        await resetClientSessionStateRef.current({
          signOutFirebase: true,
          markLoggedOut: true,
          preservePendingCheckout: false,
        });
      });

      const reasonLabels = {
        timeout: 'Inactivity Timeout',
        admin_action: 'Administrator Sign-Out Action',
        system_restart: 'POS System Restart',
      };

      showToast(
        `Forced Sign-Out (${reasonLabels[reason]}): Attribution preserved. Shift session flagged as interrupted (not closed).`,
        'info'
      );
    },
    [
      activeShift,
      allShifts,
      logAdminActivity,
      preserveShiftBeforeTeardown,
      runSerializedAuthOp,
      showToast,
      transactions,
    ]
  );

  const resumeInterruptedShift = useCallback(
    (shiftId: string): boolean => {
      const target = allShifts.find((s) => s.id === shiftId);
      if (!target) {
        showToast('Shift session not found', 'error');
        return false;
      }
      if (target.status !== 'interrupted') {
        showToast('Shift is not in interrupted status', 'error');
        return false;
      }

      const nowIso = new Date().toISOString();
      const resumedShift: ShiftSession = {
        ...target,
        status: 'open',
        updatedAt: nowIso,
        interruptionNote: (target.interruptionNote ? target.interruptionNote + ' | ' : '') + `Resumed on ${nowIso} by ${currentCashier.name}`,
        isPendingCloudSync: !isOnline,
      };

      setAllShifts((prev) =>
        prev.map((s) => (s.id === shiftId ? resumedShift : s))
      );
      pushShiftToCloud(resumedShift);

      soundFx.playChime();
      showToast(`Shift #${target.shiftNumber} resumed. Operator attribution restored for ${target.cashierName}.`, 'success');
      return true;
    },
    [allShifts, currentCashier.name, isOnline, showToast, pushShiftToCloud]
  );

  // Inactivity handler (15 minutes): lock terminal with PIN while preserving session, cart, and live shift
  useEffect(() => {
    if (!hasAuthenticatedUser || isPinLocked) return;

    let timeoutId: NodeJS.Timeout;
    const INACTIVITY_LIMIT_MS = 15 * 60 * 1000; // 15 minutes
    let lastReset = 0;

    // Throttle activity event execution (especially rapid scroll & mousemove) to keep main-thread 60fps
    const throttledResetTimer = () => {
      const now = Date.now();
      if (now - lastReset < 3000) return;
      lastReset = now;
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        setIsPinLocked(true, 'inactivity');
        showToast(
          'Terminal locked after 15 minutes of inactivity. Enter your PIN to resume.',
          'info'
        );
      }, INACTIVITY_LIMIT_MS);
    };

    const events = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll'];
    events.forEach((evt) => window.addEventListener(evt, throttledResetTimer, { passive: true }));
    throttledResetTimer();

    return () => {
      clearTimeout(timeoutId);
      events.forEach((evt) => window.removeEventListener(evt, throttledResetTimer));
    };
  }, [hasAuthenticatedUser, isPinLocked, setIsPinLocked, showToast]);

  // Keep open shifts active seamlessly across browser refreshes and StrictMode re-mounts.
  // Shifts are only marked 'interrupted' on explicit forceLogoutSession() actions.
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SESSION_CLEAN_EXIT, 'true');
  }, []);

  // 13. Cloud Sync, Transactional IndexedDB Outbox & OPFS Snapshots
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'error'>('synced');
  const [lastSyncTime, setLastSyncTime] = useState<string>(new Date().toISOString());

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  // Boot-time IndexedDB hydration + idempotent legacy localStorage migration (deferred on clean public landing visits)
  useEffect(() => {
    if (!isTerminalDbActivated) {
      return;
    }
    let cancelled = false;
    const bootEpoch = authTransitionEpochRef.current;
    const isExplicitlyLoggedOutOnBoot = localStorage.getItem(STORAGE_KEYS.IS_LOGGED_OUT) === 'true';

    hydrateTerminalDatabase()
      .then(async (hydrated) => {
        if (cancelled || authTransitionEpochRef.current !== bootEpoch || isTearingDownSessionRef.current) return;

        // If signed out on boot, clear stale tenant stores while preserving sync_outbox and branding/pricing
        if (isExplicitlyLoggedOutOnBoot) {
          await clearTenantTerminalCacheKeepOutbox().catch(() => {});
          if (cancelled || authTransitionEpochRef.current !== bootEpoch || isTearingDownSessionRef.current) return;

          const normalizedBootPricing = normalizePricingTiersArray(hydrated.pricingTiers);
          if (normalizedBootPricing && normalizedBootPricing.length > 0) {
            setPricingTiers(normalizedBootPricing);
            saveCollectionRecords('pricing_tiers', normalizedBootPricing).catch(() => {});
          }
          const cleanHero = sanitizeBrandingUrlForRead(hydrated.branding.loginBgGraphic);
          if (cleanHero) {
            setLoginBgGraphicState((prev) => prev || cleanHero);
            setLoginBgGraphicName((prev) => prev || hydrated.branding.loginBgGraphicName || null);
          }
          const cleanLogo = sanitizeBrandingUrlForRead(hydrated.branding.platformLogo);
          if (cleanLogo) {
            setPlatformLogoState((prev) => prev || cleanLogo);
            setPlatformLogoName((prev) => prev || hydrated.branding.platformLogoName || null);
          }
          const cleanFavicon = sanitizeBrandingUrlForRead(hydrated.branding.platformFavicon);
          if (cleanFavicon) {
            setPlatformFaviconState((prev) => prev || cleanFavicon);
            setPlatformFaviconName((prev) => prev || hydrated.branding.platformFaviconName || null);
          }
          if (hydrated.branding.industryImages && Object.keys(hydrated.branding.industryImages).length > 0) {
            const cleanedInd: Partial<Record<IndustrySolutionId, { url: string; name?: string; r2ObjectKey?: string | null }>> = {};
            (Object.keys(hydrated.branding.industryImages) as IndustrySolutionId[]).forEach((indId) => {
              const entry = hydrated.branding.industryImages?.[indId];
              const cleanUrl = sanitizeBrandingUrlForRead(entry?.url);
              if (cleanUrl) {
                cleanedInd[indId] = { url: cleanUrl, name: entry?.name, r2ObjectKey: entry?.r2ObjectKey ?? null };
              }
            });
            if (Object.keys(cleanedInd).length > 0) {
              setIndustryImagesState((prev) => ({ ...cleanedInd, ...prev }));
            }
          }
          if (hydrated.branding.sectionMedia && Object.keys(hydrated.branding.sectionMedia).length > 0) {
            const cleanedSec: Record<string, SectionMediaEntry> = {};
            Object.entries(hydrated.branding.sectionMedia).forEach(([slotId, entry]) => {
              if (!isValidSectionSlotId(slotId) || !entry) return;
              const cleanUrl = sanitizeBrandingUrlForRead(entry.url);
              if (cleanUrl || entry.label) {
                cleanedSec[slotId] = {
                  ...entry,
                  url: cleanUrl || null,
                  name: cleanUrl ? entry.name : undefined,
                  r2ObjectKey: cleanUrl ? (entry.r2ObjectKey ?? null) : null,
                };
              }
            });
            if (Object.keys(cleanedSec).length > 0) {
              setSectionMediaState((prev) => ({ ...cleanedSec, ...prev }));
            }
          }
          setOutboxItems(hydrated.outbox || []);
          setOpfsSnapshots(hydrated.opfsManifests || []);
          const quota = await estimateBrowserStorageQuota();
          if (cancelled || authTransitionEpochRef.current !== bootEpoch) return;
          isIdbHydratedRef.current = false;
          setIsStorageHydrated(true);
          const opfsSupported = isOpfsSupported();
          setStorageTelemetry({
            engine: opfsSupported ? 'IndexedDB + OPFS' : 'IndexedDB (OPFS Restricted)',
            usageBytes: quota.usageBytes,
            quotaBytes: quota.quotaBytes,
            usagePct: quota.usagePct,
            opfsSupported,
            migratedFromLocalStorageAt: hydrated.migrationReceipt?.migratedAt || null,
            migratedKeysCount: hydrated.migrationReceipt?.migratedKeys.length || 0,
            lastSnapshot: hydrated.opfsManifests[0] || null,
          });
          return;
        }

        if (hydrated.businesses && hydrated.businesses.length > 0) {
          setBusinesses((prev) => {
            const activeUser = currentUserRef.current;
            const isSA = activeUser?.role === 'super_admin';
            if (isSA && hasAuthoritativeTenantsSyncRef.current) {
              return prev;
            }
            const cleaned = hydrated.businesses.filter((b) => {
              if (!b || !b.id || b.id === 'biz-soko' || b.id === 'biz-quickmart') return false;
              if (isSA) return b.id !== 'biz-demo';
              return isValidBusinessOwnerEmail(b.ownerEmail);
            });
            if (cleaned.length === 0) return prev;
            if (activeUser && !isSA && activeUser.businessId) {
              const ownPrev = prev.find((b) => b.id === activeUser.businessId);
              const ownHydrated = cleaned.find((b) => b.id === activeUser.businessId);
              const resolvedOwn = ownPrev || ownHydrated;
              if (resolvedOwn) return [resolvedOwn];
              const nonUpfrontPrev = prev.filter((b) => b.id !== 'biz-upfront');
              return nonUpfrontPrev.length > 0 ? nonUpfrontPrev : [INITIAL_DEMO_BUSINESS];
            }
            if (isSA) {
              const byId = new Map<string, Business>();
              cleaned.forEach((b) => byId.set(b.id, b));
              prev.forEach((b) => {
                if (b && b.id && b.id !== 'biz-soko' && b.id !== 'biz-quickmart' && b.id !== 'biz-demo') {
                  byId.set(b.id, b);
                }
              });
              const mergedList = Array.from(byId.values());
              return mergedList.length > 0 ? mergedList : prev;
            }
            const merged = [...cleaned, ...prev].filter((b) => b.id !== 'biz-upfront');
            const { uniqueBusinesses } = resolveBusinessUniquenessConflicts(merged);
            if (uniqueBusinesses.length > 0) return uniqueBusinesses;
            const nonUpfrontCleaned = cleaned.filter((b) => b.id !== 'biz-upfront');
            return nonUpfrontCleaned.length > 0 ? nonUpfrontCleaned : [INITIAL_DEMO_BUSINESS];
          });
        }
        if (hydrated.products && hydrated.products.length > 0) {
          const hasUpfront = hydrated.products.some((p) => p.businessId === 'biz-upfront');
          const baseList = hasUpfront
            ? hydrated.products
            : [...hydrated.products, ...INITIAL_PRODUCTS.filter((p) => p.businessId === 'biz-upfront')];
          const seen = new Set<string>();
          setAllProducts(
            baseList.filter((p) => {
              if (!p?.id || seen.has(p.id)) return false;
              seen.add(p.id);
              return true;
            })
          );
        }
        if (hydrated.categories && hydrated.categories.length > 0) setAllCategories(hydrated.categories);
        if (hydrated.locations && hydrated.locations.length > 0) setAllLocations(hydrated.locations);
        if (hydrated.systemUsers && hydrated.systemUsers.length > 0) setAllSystemUsers(hydrated.systemUsers);
        if (hydrated.customers && hydrated.customers.length > 0) setAllCustomers(hydrated.customers);
        if (hydrated.suppliers && hydrated.suppliers.length > 0) setAllSuppliers(hydrated.suppliers);
        if (hydrated.transactions && hydrated.transactions.length > 0) setAllTransactions(hydrated.transactions);
        if (hydrated.shifts && hydrated.shifts.length > 0) {
          setAllShifts(hydrated.shifts);
        }
        if (activeBusinessId && !isDemoBusinessId(activeBusinessId)) {
          hydratedShiftsBizIdRef.current = activeBusinessId;
        }
        if (hydrated.syncLogs && hydrated.syncLogs.length > 0) setAllSyncLogs(hydrated.syncLogs);
        if (hydrated.salesBackups) setStoreSalesBackups(hydrated.salesBackups);
        if (hydrated.superAdminAuditLogs && hydrated.superAdminAuditLogs.length > 0) {
          setSuperAdminAuditLogs(hydrated.superAdminAuditLogs);
        }
        if (hydrated.adminActivityLogs) setAdminActivityLogs(hydrated.adminActivityLogs);
        if (hydrated.supervisorOverrideLogs) setSupervisorOverrideLogs(hydrated.supervisorOverrideLogs);
        if (hydrated.voidRecords) setVoidRecords(hydrated.voidRecords);
        const normalizedPricing = normalizePricingTiersArray(hydrated.pricingTiers);
        if (normalizedPricing && normalizedPricing.length > 0) {
          setPricingTiers(normalizedPricing);
          saveCollectionRecords('pricing_tiers', normalizedPricing).catch(() => {});
        }
        if (hydrated.biRollups) setAllAnalyticsRollups(hydrated.biRollups);
        if (hydrated.biTargets) setAllAnalyticsTargets(hydrated.biTargets);
        if (hydrated.biSavedViews) setAllAnalyticsSavedViews(hydrated.biSavedViews);

        const cleanHero = sanitizeBrandingUrlForRead(hydrated.branding.loginBgGraphic);
        if (cleanHero) {
          setLoginBgGraphicState((prev) => prev || cleanHero);
          setLoginBgGraphicName((prev) => prev || hydrated.branding.loginBgGraphicName || null);
        }
        const cleanLogo = sanitizeBrandingUrlForRead(hydrated.branding.platformLogo);
        if (cleanLogo) {
          setPlatformLogoState((prev) => prev || cleanLogo);
          setPlatformLogoName((prev) => prev || hydrated.branding.platformLogoName || null);
        }
        const cleanFavicon = sanitizeBrandingUrlForRead(hydrated.branding.platformFavicon);
        if (cleanFavicon) {
          setPlatformFaviconState((prev) => prev || cleanFavicon);
          setPlatformFaviconName((prev) => prev || hydrated.branding.platformFaviconName || null);
        }
        if (hydrated.branding.industryImages && Object.keys(hydrated.branding.industryImages).length > 0) {
          const cleanedInd: Partial<Record<IndustrySolutionId, { url: string; name?: string; r2ObjectKey?: string | null }>> = {};
          (Object.keys(hydrated.branding.industryImages) as IndustrySolutionId[]).forEach((indId) => {
            const entry = hydrated.branding.industryImages?.[indId];
            const cleanUrl = sanitizeBrandingUrlForRead(entry?.url);
            if (cleanUrl) {
              cleanedInd[indId] = { url: cleanUrl, name: entry?.name, r2ObjectKey: entry?.r2ObjectKey ?? null };
            }
          });
          if (Object.keys(cleanedInd).length > 0) {
            setIndustryImagesState((prev) => ({ ...cleanedInd, ...prev }));
          }
        }
        if (hydrated.branding.sectionMedia && Object.keys(hydrated.branding.sectionMedia).length > 0) {
          const cleanedSec: Record<string, SectionMediaEntry> = {};
          Object.entries(hydrated.branding.sectionMedia).forEach(([slotId, entry]) => {
            if (!isValidSectionSlotId(slotId) || !entry) return;
            const cleanUrl = sanitizeBrandingUrlForRead(entry.url);
            if (cleanUrl || entry.label) {
              cleanedSec[slotId] = {
                ...entry,
                url: cleanUrl || null,
                name: cleanUrl ? entry.name : undefined,
                r2ObjectKey: cleanUrl ? (entry.r2ObjectKey ?? null) : null,
              };
            }
          });
          if (Object.keys(cleanedSec).length > 0) {
            setSectionMediaState((prev) => ({ ...cleanedSec, ...prev }));
          }
        }
        if (hydrated.branding.tenantLogos) {
          Object.values(hydrated.branding.tenantLogos).forEach((entry) => {
            if (entry?.url && isCdnHttpsUrl(entry.url)) {
              void warmBrandingAssetCache(entry.url);
            }
          });
        }

        setOutboxItems(hydrated.outbox || []);
        setOpfsSnapshots(hydrated.opfsManifests || []);

        const [quota, txStats] = await Promise.all([
          estimateBrowserStorageQuota(),
          getLocalTransactionCacheStats(),
        ]);
        if (cancelled || authTransitionEpochRef.current !== bootEpoch) return;

        setLocalTxCacheStats(txStats);
        isIdbHydratedRef.current = true;
        setIsStorageHydrated(true);

        // Background rolling 14-day cleanup of already-synced IndexedDB receipts
        void pruneExpiredLocalTransactions(LOCAL_TX_RETENTION_DAYS).then((prunedCount) => {
          if (prunedCount > 0 && !cancelled) {
            void getLocalTransactionCacheStats().then((nextStats) => {
              if (!cancelled) setLocalTxCacheStats(nextStats);
            });
          }
        });

        const opfsSupported = isOpfsSupported();
        setStorageTelemetry({
          engine: opfsSupported ? 'IndexedDB + OPFS' : 'IndexedDB (OPFS Restricted)',
          usageBytes: quota.usageBytes,
          quotaBytes: quota.quotaBytes,
          usagePct: quota.usagePct,
          opfsSupported,
          migratedFromLocalStorageAt: hydrated.migrationReceipt?.migratedAt || null,
          migratedKeysCount: hydrated.migrationReceipt?.migratedKeys.length || 0,
          lastSnapshot: hydrated.opfsManifests[0] || null,
        });

        // Create initial OPFS baseline snapshot after first-ever localStorage migration
        if (
          opfsSupported &&
          hydrated.migrationReceipt &&
          hydrated.migrationReceipt.migratedKeys.length > 0 &&
          hydrated.opfsManifests.length === 0
        ) {
          const snap = await createOpfsBinarySnapshot({
            businessId: activeBusinessIdState,
            businessName:
              (hydrated.businesses || INITIAL_BUSINESSES).find((b) => b.id === activeBusinessIdState)?.name ||
              'SokoPoS Store',
            trigger: 'migration',
            data: {
              businesses: hydrated.businesses || INITIAL_BUSINESSES,
              products: hydrated.products || INITIAL_PRODUCTS,
              categories: hydrated.categories || INITIAL_CATEGORIES,
              locations: hydrated.locations || INITIAL_LOCATIONS,
              systemUsers: hydrated.systemUsers || INITIAL_SYSTEM_USERS,
              customers: hydrated.customers || INITIAL_CUSTOMERS,
              suppliers: hydrated.suppliers || INITIAL_SUPPLIERS,
              transactions: hydrated.transactions || INITIAL_TRANSACTIONS,
              shifts: hydrated.shifts || INITIAL_SHIFTS,
              biRollups: hydrated.biRollups || [],
              biTargets: hydrated.biTargets || [],
              biSavedViews: hydrated.biSavedViews || [],
              outbox: hydrated.outbox || [],
            },
          });
          if (snap && !cancelled) {
            setOpfsSnapshots((prev) => [snap, ...prev]);
            void refreshStorageQuotaTelemetry(snap);
          }
        }
      })
      .catch((err) => {
        console.warn('[TerminalDB] Hydration notice, continuing with in-memory defaults:', err);
        isIdbHydratedRef.current = true;
        setIsStorageHydrated(true);
      });

    return () => {
      cancelled = true;
    };
  }, [isTerminalDbActivated, refreshStorageQuotaTelemetry]);

  const tenantOutboxItems = useMemo(
    () => outboxItems.filter((item) => item.businessId === activeBusinessId),
    [outboxItems, activeBusinessId]
  );

  const pendingOutboxCount = useMemo(
    () => tenantOutboxItems.filter((item) => item.status !== 'dead_letter').length,
    [tenantOutboxItems]
  );

  const deadLetterCount = useMemo(
    () => tenantOutboxItems.filter((item) => item.status === 'dead_letter').length,
    [tenantOutboxItems]
  );

  const pausedAtomicSalesCount = useMemo(
    () =>
      tenantOutboxItems.filter(
        (item) =>
          item.collectionName === 'atomic_sales' &&
          item.status !== 'dead_letter' &&
          (isFirestoreQuotaPaused || item.errorCode === 'FIRESTORE_QUOTA_EXCEEDED')
      ).length,
    [tenantOutboxItems, isFirestoreQuotaPaused]
  );

  const pendingOfflineCount = useMemo(() => {
    const unsyncedTxCount = transactions.filter((t) => !t.syncedToCloud).length;
    return Math.max(pendingOutboxCount, unsyncedTxCount);
  }, [pendingOutboxCount, transactions]);

  const triggerCloudSync = useCallback(
    async (isSilentArg?: boolean | unknown) => {
      const isSilent = typeof isSilentArg === 'boolean' ? isSilentArg : false;

      if (!isOnline) {
        if (!isSilent) showToast('Cannot sync while terminal is in Offline Mode.', 'error');
        return;
      }

      if (isDemoBusinessId(activeBusinessId)) {
        setSyncStatus('synced');
        if (!isSilent) {
          showToast('Demo sandbox runs locally without cloud writes.', 'info');
        }
        return;
      }

      const canUseStaffRelay =
        !auth.currentUser &&
        currentUserProvider === 'credentials' &&
        currentUserBusinessId === activeBusinessId &&
        Boolean(getStaffTerminalToken());

      if ((!auth.currentUser || !isActiveTenantSubscriptionAuthorized) && !canUseStaffRelay) {
        if (!isSilent) {
          showToast('Cloud sync paused until the active store session is authenticated.', 'info');
        }
        return;
      }

      // Sweep any entity still flagged as pending into IndexedDB sync_outbox before flushing
      const existingOutbox = await getAllOutboxEntries();
      const existingIds = new Set(existingOutbox.map((e) => e.id));
      const sweepAdditions: OutboxMutationEntry[] = [];

      allTransactions
        .filter((tx) => tx.businessId === activeBusinessId && !tx.syncedToCloud)
        .forEach((t) => {
          const id = `transactions:${t.id}`;
          const atomicId = `atomic_sales:${t.id}`;
          if (!existingIds.has(id) && !existingIds.has(atomicId)) {
            sweepAdditions.push(
              buildOutboxEntry({
                businessId: activeBusinessId,
                collectionName: 'transactions',
                docId: t.id,
                operation: 'upsert',
                payload: t,
                label: `Sale ${t.receiptNumber || t.id}`,
              })
            );
          }
        });

      allProducts
        .filter((p) => p.businessId === activeBusinessId && p.isPendingCloudSync)
        .forEach((p) => {
          const id = `products:${p.id}`;
          if (!existingIds.has(id)) {
            sweepAdditions.push(
              buildOutboxEntry({
                businessId: activeBusinessId,
                collectionName: 'products',
                docId: p.id,
                operation: 'upsert',
                payload: p,
                label: `Product ${p.name}`,
              })
            );
          }
        });

      allLocations
        .filter((l) => l.businessId === activeBusinessId && l.isPendingCloudSync)
        .forEach((l) => {
          const id = `locations:${l.id}`;
          if (!existingIds.has(id)) {
            sweepAdditions.push(
              buildOutboxEntry({
                businessId: activeBusinessId,
                collectionName: 'locations',
                docId: l.id,
                operation: 'upsert',
                payload: l,
                label: `Branch ${l.name}`,
              })
            );
          }
        });

      allSystemUsers
        .filter((u) => u.businessId === activeBusinessId && u.isPendingCloudSync)
        .forEach((u) => {
          const id = `cashiers:${u.id}`;
          if (!existingIds.has(id)) {
            sweepAdditions.push(
              buildOutboxEntry({
                businessId: activeBusinessId,
                collectionName: 'cashiers',
                docId: u.id,
                operation: 'upsert',
                payload: u,
                label: `Staff ${u.name}`,
              })
            );
          }
        });

      if (sweepAdditions.length > 0) {
        await enqueueOutboxMutations(sweepAdditions);
      }

      const preQueue = await getAllOutboxEntries();
      const now = Date.now();
      const hasDueWork = preQueue.some(
        (e) =>
          e.businessId === activeBusinessId &&
          (e.status === 'pending' ||
            (e.status === 'retry_scheduled' && (isSilent ? e.nextRetryAt <= now : true)))
      );

      if (!hasDueWork) {
        setOutboxItems(preQueue);
        if (!isSilent) {
          soundFx.playSuccess();
          setLastSyncTime(new Date().toISOString());
          const hasDead = preQueue.some((e) => e.businessId === activeBusinessId && e.status === 'dead_letter');
          setSyncStatus(hasDead ? 'error' : 'synced');
          showToast(
            hasDead
              ? 'Pending queue clear, but Dead-Letter items need inspection in Cloud Sync Hub.'
              : 'All IndexedDB outbox records are synchronized with Firestore.',
            hasDead ? 'warning' : 'success'
          );
        }
        return;
      }

      setSyncStatus('syncing');

      const report = await flushSyncOutbox({
        businessId: activeBusinessId,
        isOnline,
        includeScheduledOrDeadLetter: !isSilent,
        dispatchEtimsOutboxEntry,
      });

      setOutboxItems(report.remainingQueue);
      const stillPendingDocIds = new Set(
        report.remainingQueue
          .filter((e) => e.businessId === activeBusinessId)
          .map((e) => `${e.collectionName}:${e.docId}`)
      );

      if (report.reconciledSales.length > 0) {
        const reconciledTxMap = new Map(
          report.reconciledSales.map((s) => [s.transaction.id, s.transaction])
        );
        setAllTransactions((prev) =>
          prev.map((t) => reconciledTxMap.get(t.id) || t)
        );
        const reconciledProdMap = new Map<string, Product>();
        const reconciledCustMap = new Map<string, Customer>();
        const reconciledCustDeltas: CustomerCheckoutDelta[] = [];
        const reconciledRollupMap = new Map<string, AnalyticsDailyRollup>();
        const reconciledRollupDeltas: BufferedRollupDelta[] = [];
        for (const s of report.reconciledSales) {
          s.updatedProducts.forEach((p) => reconciledProdMap.set(p.id, p));
          if (s.updatedCustomer) {
            reconciledCustMap.set(s.updatedCustomer.id, s.updatedCustomer);
          } else if (s.customerDelta) {
            reconciledCustDeltas.push(s.customerDelta);
          }
          if (s.updatedRollup) {
            const r = s.updatedRollup as AnalyticsDailyRollup;
            reconciledRollupMap.set(r.id, r);
          } else if (s.rollupDelta) {
            reconciledRollupDeltas.push(s.rollupDelta);
          }
        }
        if (reconciledProdMap.size > 0) {
          setAllProducts((prev) =>
            prev.map((p) =>
              reconciledProdMap.has(p.id)
                ? { ...p, ...reconciledProdMap.get(p.id)!, isPendingCloudSync: false }
                : p
            )
          );
        }
        if (reconciledCustMap.size > 0 || reconciledCustDeltas.length > 0) {
          setAllCustomers((prev) => {
            let next =
              reconciledCustMap.size > 0
                ? prev.map((c) => reconciledCustMap.get(c.id) || c)
                : prev;
            for (const cd of reconciledCustDeltas) {
              next = applyCustomerCheckoutDeltaList(next, cd);
            }
            return next;
          });
        }
        if (reconciledRollupMap.size > 0 || reconciledRollupDeltas.length > 0) {
          setAllAnalyticsRollups((prev) => {
            let next = prev;
            if (reconciledRollupMap.size > 0) {
              const map = new Map(next.map((r) => [r.id, r]));
              reconciledRollupMap.forEach((r, id) => map.set(id, r));
              next = Array.from(map.values());
            }
            for (const rd of reconciledRollupDeltas) {
              next = applyRollupDeltaList(next, rd);
            }
            return next;
          });
        }
      }

      if (report.saleConflicts.length > 0) {
        const conflictProdMap = new Map<string, Product>();
        for (const c of report.saleConflicts) {
          c.updatedProducts?.forEach((p) => conflictProdMap.set(p.id, p));
        }
        if (conflictProdMap.size > 0) {
          setAllProducts((prev) =>
            prev.map((p) =>
              conflictProdMap.has(p.id)
                ? { ...p, ...conflictProdMap.get(p.id)!, isPendingCloudSync: false }
                : p
            )
          );
        }
      }

      const nowIso = new Date().toISOString();
      if (report.ackedCount > 0) {
        if (auth.currentUser) {
          scheduleOwnerTenantDirtyPing({
            businessId: activeBusinessId,
            scopes: ['catalog', 'transactions', 'ops'],
            reason: 'owner_outbox_flush',
          });
        }
        setAllTransactions((prev) =>
          prev.map((t) =>
            t.businessId === activeBusinessId && !t.syncedToCloud && !stillPendingDocIds.has(`transactions:${t.id}`) && !stillPendingDocIds.has(`atomic_sales:${t.id}`)
              ? { ...t, syncedToCloud: true, syncTimestamp: t.syncTimestamp || nowIso }
              : t
          )
        );
        setAllProducts((prev) =>
          prev.map((p) =>
            p.businessId === activeBusinessId && p.isPendingCloudSync && !stillPendingDocIds.has(`products:${p.id}`)
              ? { ...p, isPendingCloudSync: false }
              : p
          )
        );
        setAllLocations((prev) =>
          prev.map((l) =>
            l.businessId === activeBusinessId && l.isPendingCloudSync && !stillPendingDocIds.has(`locations:${l.id}`)
              ? { ...l, isPendingCloudSync: false }
              : l
          )
        );
        setAllSystemUsers((prev) =>
          prev.map((u) =>
            u.businessId === activeBusinessId && u.isPendingCloudSync && !stillPendingDocIds.has(`cashiers:${u.id}`)
              ? { ...u, isPendingCloudSync: false }
              : u
          )
        );
      }

      const tenantDeadCount = report.remainingQueue.filter(
        (e) => e.businessId === activeBusinessId && e.status === 'dead_letter'
      ).length;

      setLastSyncTime(nowIso);
      setSyncStatus(tenantDeadCount > 0 ? 'error' : 'synced');
      void refreshStorageQuotaTelemetry();

      if (report.conflictCount > 0) {
        soundFx.playError();
        showToast(
          `Offline Sync Conflict: ${report.conflictCount} queued sale(s) exceeded remaining live server stock and were flagged in Sync Hub Dead-Letter Queue for manager review.`,
          'error'
        );
      } else if (!isSilent) {
        if (report.deadLetteredCount > 0 || tenantDeadCount > 0) {
          showToast(
            `Flushed ${report.ackedCount} queued mutations. ${tenantDeadCount} moved to Dead-Letter Queue for review.`,
            'warning'
          );
        } else if (report.skippedQuotaOrOffline) {
          showToast('Firestore cooldown or offline guard active; outbox safely preserved in IndexedDB.', 'info');
        } else {
          soundFx.playSuccess();
          showToast(
            `Outbox flushed (${report.ackedCount} committed). All store records synchronized.`,
            'success'
          );
        }
      }
    },
    [
      isOnline,
      showToast,
      allTransactions,
      allProducts,
      allLocations,
      allSystemUsers,
      activeBusinessId,
      currentUserProvider,
      currentUserBusinessId,
      isActiveTenantSubscriptionAuthorized,
      refreshStorageQuotaTelemetry,
      dispatchEtimsOutboxEntry,
    ]
  );

  const retryOutboxItem = useCallback(
    async (entryId: string) => {
      const updated = await resetOutboxEntriesForImmediateRetry([entryId]);
      setOutboxItems(updated);
      await triggerCloudSync(false);
    },
    [triggerCloudSync]
  );

  const retryAllDeadLetterItems = useCallback(async () => {
    const deadIds = outboxItems
      .filter((e) => e.businessId === activeBusinessId && e.status === 'dead_letter')
      .map((e) => e.id);
    if (deadIds.length === 0) {
      showToast('No Dead-Letter entries to retry.', 'info');
      return;
    }
    const updated = await resetOutboxEntriesForImmediateRetry(deadIds);
    setOutboxItems(updated);
    await triggerCloudSync(false);
  }, [outboxItems, activeBusinessId, showToast, triggerCloudSync]);

  const retryPausedSyncNow = useCallback(async () => {
    clearFirestoreQuotaCooldown();
    setFirestoreQuotaCooldownUntilMs(0);
    const pausedIds = outboxItems
      .filter(
        (e) =>
          e.businessId === activeBusinessId &&
          e.status === 'retry_scheduled' &&
          (e.collectionName === 'atomic_sales' || e.errorCode === 'FIRESTORE_QUOTA_EXCEEDED')
      )
      .map((e) => e.id);
    if (pausedIds.length > 0) {
      const updated = await resetOutboxEntriesForImmediateRetry(pausedIds);
      setOutboxItems(updated);
    }
    await triggerCloudSync(false);
  }, [outboxItems, activeBusinessId, triggerCloudSync]);

  const discardOutboxItem = useCallback(
    async (entryId: string) => {
      await removeOutboxEntries([entryId]);
      setOutboxItems((prev) => prev.filter((e) => e.id !== entryId));
      void refreshStorageQuotaTelemetry();
      showToast('Removed mutation entry from local Sync Outbox.', 'info');
    },
    [refreshStorageQuotaTelemetry, showToast]
  );

  const createManualOpfsSnapshot = useCallback(async (): Promise<OpfsSnapshotManifest | null> => {
    const manifest = await createOpfsBinarySnapshot({
      businessId: activeBusinessId,
      businessName: currentBusiness?.name || activeBusinessId,
      trigger: 'manual',
      data: {
        businesses: businesses.filter((b) => b.id === activeBusinessId),
        products: allProducts.filter((p) => p.businessId === activeBusinessId),
        categories: allCategories.filter((c) => c.businessId === activeBusinessId),
        locations: allLocations.filter((l) => l.businessId === activeBusinessId),
        systemUsers: allSystemUsers.filter((u) => u.businessId === activeBusinessId),
        customers: allCustomers.filter((c) => c.businessId === activeBusinessId),
        suppliers: allSuppliers.filter((s) => s.businessId === activeBusinessId),
        transactions: allTransactions.filter((t) => t.businessId === activeBusinessId),
        shifts: allShifts.filter((s) => s.businessId === activeBusinessId),
        biRollups: allAnalyticsRollups.filter((r) => r.businessId === activeBusinessId),
        biTargets: allAnalyticsTargets.filter((t) => t.businessId === activeBusinessId),
        biSavedViews: allAnalyticsSavedViews.filter((v) => v.businessId === activeBusinessId),
        outbox: outboxItems.filter((o) => o.businessId === activeBusinessId),
      },
    });
    if (manifest) {
      setOpfsSnapshots((prev) => [manifest, ...prev.filter((m) => m.fileName !== manifest.fileName)].slice(0, 12));
      await refreshStorageQuotaTelemetry(manifest);
      soundFx.playSuccess();
      showToast(
        `OPFS binary snapshot archived (${(manifest.byteSize / 1024).toFixed(1)} KB, SHA-256 verified).`,
        'success'
      );
      return manifest;
    }
    showToast('OPFS binary snapshots are unavailable in this browser window; use JSON Store Export instead.', 'warning');
    return null;
  }, [
    activeBusinessId,
    currentBusiness?.name,
    businesses,
    allProducts,
    allCategories,
    allLocations,
    allSystemUsers,
    allCustomers,
    allSuppliers,
    allTransactions,
    allShifts,
    allAnalyticsRollups,
    allAnalyticsTargets,
    allAnalyticsSavedViews,
    outboxItems,
    refreshStorageQuotaTelemetry,
    showToast,
  ]);

  const verifyOpfsSnapshotIntegrity = useCallback(
    async (fileName: string) => {
      const result = await verifyOpfsSnapshot(fileName);
      if (result.ok) {
        soundFx.playSuccess();
        showToast(`SHA-256 integrity verified for ${fileName}`, 'success');
      } else {
        showToast(`Checksum mismatch or missing archive file for ${fileName}`, 'error');
      }
      return result;
    },
    [showToast]
  );

  const downloadOpfsArchive = useCallback(
    async (fileName: string): Promise<boolean> => {
      const ok = await downloadOpfsSnapshotFile(fileName);
      if (ok) {
        showToast(`Downloaded OPFS archive: ${fileName}`, 'success');
      } else {
        showToast('Could not read OPFS snapshot file from browser storage.', 'error');
      }
      return ok;
    },
    [showToast]
  );

  const getCurrentTenantSnapshotData = useCallback((): TenantR2SnapshotData => {
    return buildTenantSnapshotPayload({
      businessId: activeBusinessId,
      business: (businesses.find((b) => b.id === activeBusinessId) || null) as Record<string, any> | null,
      products: allProducts as Record<string, any>[],
      categories: allCategories as Record<string, any>[],
      locations: allLocations as Record<string, any>[],
      systemUsers: allSystemUsers as Record<string, any>[],
      customers: allCustomers as Record<string, any>[],
      suppliers: allSuppliers as Record<string, any>[],
      transactions: allTransactions as Record<string, any>[],
      shifts: allShifts as Record<string, any>[],
      biRollups: allAnalyticsRollups as Record<string, any>[],
      biTargets: allAnalyticsTargets as Record<string, any>[],
      biSavedViews: allAnalyticsSavedViews as Record<string, any>[],
    });
  }, [
    activeBusinessId,
    businesses,
    allProducts,
    allCategories,
    allLocations,
    allSystemUsers,
    allCustomers,
    allSuppliers,
    allTransactions,
    allShifts,
    allAnalyticsRollups,
    allAnalyticsTargets,
    allAnalyticsSavedViews,
  ]);

  const createTenantCloudSnapshot = useCallback(
    async (
      trigger: TenantR2SnapshotTrigger = 'manual',
      options?: { silent?: boolean; shiftsOverride?: ShiftSession[] }
    ): Promise<{ ok: boolean; summary?: TenantR2SnapshotSummary; error?: string }> => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return { ok: false, error: 'Cloud R2 backups are disabled in demo mode.' };
      }
      if (!isOnline) {
        const msg = 'Connect to the internet to save a cloud backup to Cloudflare R2.';
        if (!options?.silent) showToast(msg, 'warning');
        return { ok: false, error: msg };
      }
      if (!auth.currentUser) {
        const msg = 'Sign in with your verified owner account to save cloud backups.';
        if (!options?.silent) showToast(msg, 'warning');
        return { ok: false, error: msg };
      }

      const payload = buildTenantSnapshotPayload({
        businessId: activeBusinessId,
        business: (businesses.find((b) => b.id === activeBusinessId) || null) as Record<string, any> | null,
        products: allProducts as Record<string, any>[],
        categories: allCategories as Record<string, any>[],
        locations: allLocations as Record<string, any>[],
        systemUsers: allSystemUsers as Record<string, any>[],
        customers: allCustomers as Record<string, any>[],
        suppliers: allSuppliers as Record<string, any>[],
        transactions: allTransactions as Record<string, any>[],
        shifts: (options?.shiftsOverride || allShifts) as Record<string, any>[],
        biRollups: allAnalyticsRollups as Record<string, any>[],
        biTargets: allAnalyticsTargets as Record<string, any>[],
        biSavedViews: allAnalyticsSavedViews as Record<string, any>[],
      });

      const res = await createTenantR2Snapshot({
        businessId: activeBusinessId,
        businessName: currentBusiness?.name || activeBusinessId,
        createdByName: currentUser?.name || currentCashier?.name || 'Store Owner',
        trigger,
        data: payload,
      });

      if (res.ok && res.summary) {
        if (!options?.silent) {
          soundFx.playSuccess();
          showToast(
            `Cloud backup saved to R2 (${res.summary.counts.products} SKUs, ${res.summary.counts.transactions} sales).`,
            'success'
          );
        }
      } else if (!options?.silent) {
        showToast(res.error || 'Could not save cloud backup to R2.', 'error');
      }
      return res;
    },
    [
      activeBusinessId,
      isOnline,
      businesses,
      allProducts,
      allCategories,
      allLocations,
      allSystemUsers,
      allCustomers,
      allSuppliers,
      allTransactions,
      allShifts,
      allAnalyticsRollups,
      allAnalyticsTargets,
      allAnalyticsSavedViews,
      currentBusiness?.name,
      currentUser?.name,
      currentCashier?.name,
      showToast,
    ]
  );

  const restoreTenantCloudSnapshotMerge = useCallback(
    async (
      archive: TenantR2SnapshotArchive
    ): Promise<{ ok: boolean; diff?: TenantSnapshotMergeDiff; preRestoreSnapshotId?: string; error?: string }> => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return { ok: false, error: 'Snapshot restore is unavailable in demo mode.' };
      }
      if (!archive || archive.businessId !== activeBusinessId) {
        return { ok: false, error: 'Snapshot belongs to a different store and cannot be restored here.' };
      }

      // 1. Automatic pre-restore safety snapshot to R2 before merging any records
      const safetyRes = await createTenantCloudSnapshot('pre_restore', { silent: true });
      if (!safetyRes.ok) {
        return {
          ok: false,
          error: `Could not create pre-restore safety backup: ${safetyRes.error || 'R2 unavailable'}. Restore aborted safely.`,
        };
      }

      const incoming = archive.data;
      const mergeMissing = <T extends { id: string; businessId?: string }>(
        currentList: T[],
        incomingList: Record<string, any>[]
      ): { next: T[]; added: T[]; keptExisting: number } => {
        const existingIds = new Set(currentList.map((r) => String(r.id)));
        const added: T[] = [];
        let keptExisting = 0;
        for (const raw of Array.isArray(incomingList) ? incomingList : []) {
          const id = String(raw?.id || '').trim();
          if (!id) continue;
          if (raw.businessId && raw.businessId !== activeBusinessId) continue;
          if (existingIds.has(id)) {
            keptExisting += 1;
            continue;
          }
          added.push({ ...(raw as any), id, businessId: activeBusinessId } as T);
          existingIds.add(id);
        }
        return { next: added.length > 0 ? [...currentList, ...added] : currentList, added, keptExisting };
      };

      const mProducts = mergeMissing(allProducts, incoming.products);
      const mCategories = mergeMissing(allCategories, incoming.categories);
      const mLocations = mergeMissing(allLocations, incoming.locations);
      const mUsers = mergeMissing(allSystemUsers, incoming.systemUsers);
      const mCustomers = mergeMissing(allCustomers, incoming.customers);
      const mSuppliers = mergeMissing(allSuppliers, incoming.suppliers);
      const mTransactions = mergeMissing(allTransactions, incoming.transactions);
      const mShifts = mergeMissing(allShifts, incoming.shifts);
      const mRollups = mergeMissing(allAnalyticsRollups, incoming.biRollups);
      const mTargets = mergeMissing(allAnalyticsTargets, incoming.biTargets);
      const mSavedViews = mergeMissing(allAnalyticsSavedViews, incoming.biSavedViews);

      // Ensure restored missing staff accounts never carry legacy/blank plaintext PINs
      const sanitizedUsersAdded = mUsers.added.map((u) => ({
        ...u,
        pin: PROTECTED_PIN_MASK,
      }));
      const nextUsersList =
        sanitizedUsersAdded.length > 0
          ? [...allSystemUsers, ...sanitizedUsersAdded]
          : allSystemUsers;

      if (mProducts.added.length > 0) setAllProducts(mProducts.next);
      if (mCategories.added.length > 0) setAllCategories(mCategories.next);
      if (mLocations.added.length > 0) setAllLocations(mLocations.next);
      if (sanitizedUsersAdded.length > 0) setAllSystemUsers(nextUsersList);
      if (mCustomers.added.length > 0) setAllCustomers(mCustomers.next);
      if (mSuppliers.added.length > 0) setAllSuppliers(mSuppliers.next);
      if (mTransactions.added.length > 0) setAllTransactions(mTransactions.next);
      if (mShifts.added.length > 0) setAllShifts(mShifts.next);
      if (mRollups.added.length > 0) setAllAnalyticsRollups(mRollups.next);
      if (mTargets.added.length > 0) setAllAnalyticsTargets(mTargets.next);
      if (mSavedViews.added.length > 0) setAllAnalyticsSavedViews(mSavedViews.next);

      // Enqueue missing records to durable sync outbox so they propagate back to Firestore safely
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const outboxEntries: any[] = [];
      const pushOutbox = (collectionName: string, items: any[], labelPrefix: string) => {
        for (const rec of items) {
          outboxEntries.push({
            id: `restore_${collectionName}_${rec.id}_${nowMs}`,
            businessId: activeBusinessId,
            collectionName,
            docId: String(rec.id),
            operation: 'upsert',
            payload: { ...rec, businessId: activeBusinessId, updatedAt: rec.updatedAt || nowIso },
            status: 'pending',
            attempts: 0,
            maxAttempts: 5,
            createdAt: nowIso,
            updatedAt: nowIso,
            nextRetryAt: nowMs,
            label: `${labelPrefix}: ${rec.name || rec.receiptNumber || rec.id}`,
          });
        }
      };

      pushOutbox('categories', mCategories.added, 'Restore Category');
      pushOutbox('locations', mLocations.added, 'Restore Branch');
      pushOutbox('products', mProducts.added, 'Restore Product');
      pushOutbox('customers', mCustomers.added, 'Restore Customer');
      pushOutbox('suppliers', mSuppliers.added, 'Restore Supplier');
      pushOutbox('transactions', mTransactions.added, 'Restore Sale');
      pushOutbox('analytics_daily_rollups', mRollups.added, 'Restore BI Rollup');
      pushOutbox('analytics_targets', mTargets.added, 'Restore BI Target');
      pushOutbox('analytics_saved_views', mSavedViews.added, 'Restore BI View');

      if (outboxEntries.length > 0) {
        await enqueueOutboxMutations(outboxEntries).catch(() => {});
        if (isOnline) {
          void triggerCloudSync(true).catch(() => {});
        }
      }
      for (const s of mShifts.added) {
        pushShiftToCloud(s);
      }

      // Refresh R2 inventory catalog mirror if catalog/branch/staff metadata changed
      if (
        isOnline &&
        (mProducts.added.length > 0 ||
          mCategories.added.length > 0 ||
          mLocations.added.length > 0 ||
          sanitizedUsersAdded.length > 0)
      ) {
        void syncR2InventoryMirrorOnServer({
          businessId: activeBusinessId,
          products: mProducts.next.filter((p) => p.businessId === activeBusinessId),
          categories: mCategories.next.filter((c) => c.businessId === activeBusinessId),
          locations: mLocations.next.filter((l) => l.businessId === activeBusinessId),
          cashiers: nextUsersList
            .filter((u) => u.businessId === activeBusinessId)
            .map((u) => ({ ...u, pin: PROTECTED_PIN_MASK })),
          replaceCatalog: false,
          bumpStamp: true,
          source: 'periodic_sync',
        }).catch(() => {});
      }

      const makeDiff = <T extends { id: string }>(m: { added: T[]; keptExisting: number }, raw: any[]) => ({
        toAdd: m.added.length,
        keptExisting: m.keptExisting,
        incomingTotal: Array.isArray(raw) ? raw.length : 0,
      });

      const diff: TenantSnapshotMergeDiff = {
        products: makeDiff(mProducts, incoming.products),
        categories: makeDiff(mCategories, incoming.categories),
        locations: makeDiff(mLocations, incoming.locations),
        systemUsers: makeDiff(mUsers, incoming.systemUsers),
        customers: makeDiff(mCustomers, incoming.customers),
        suppliers: makeDiff(mSuppliers, incoming.suppliers),
        transactions: makeDiff(mTransactions, incoming.transactions),
        shifts: makeDiff(mShifts, incoming.shifts),
        biRollups: makeDiff(mRollups, incoming.biRollups),
        biTargets: makeDiff(mTargets, incoming.biTargets),
        biSavedViews: makeDiff(mSavedViews, incoming.biSavedViews),
        totalToAdd:
          mProducts.added.length +
          mCategories.added.length +
          mLocations.added.length +
          sanitizedUsersAdded.length +
          mCustomers.added.length +
          mSuppliers.added.length +
          mTransactions.added.length +
          mShifts.added.length +
          mRollups.added.length +
          mTargets.added.length +
          mSavedViews.added.length,
        totalKeptExisting:
          mProducts.keptExisting +
          mCategories.keptExisting +
          mLocations.keptExisting +
          mUsers.keptExisting +
          mCustomers.keptExisting +
          mSuppliers.keptExisting +
          mTransactions.keptExisting +
          mShifts.keptExisting +
          mRollups.keptExisting +
          mTargets.keptExisting +
          mSavedViews.keptExisting,
      };

      logAdminActivity({
        category: 'data_management',
        action: 'R2 Snapshot Restored (Safe Merge)',
        description: `Restored ${diff.totalToAdd} missing record(s) from ${archive.id} (${diff.totalKeptExisting} existing kept untouched). Pre-restore safety backup: ${safetyRes.summary?.id || 'saved'}.`,
        recordType: 'tenant_snapshot',
        recordId: archive.id,
        afterValue: {
          sourceSnapshotId: archive.id,
          preRestoreSnapshotId: safetyRes.summary?.id || null,
          totalToAdd: diff.totalToAdd,
          totalKeptExisting: diff.totalKeptExisting,
          productsAdded: diff.products.toAdd,
          transactionsAdded: diff.transactions.toAdd,
          customersAdded: diff.customers.toAdd,
          shiftsAdded: diff.shifts.toAdd,
        },
      });

      soundFx.playSuccess();
      showToast(
        diff.totalToAdd > 0
          ? `Restored ${diff.totalToAdd.toLocaleString()} missing records (safety backup saved first).`
          : 'All records in this snapshot already exist — nothing overwritten.',
        'success'
      );
      return {
        ok: true,
        diff,
        preRestoreSnapshotId: safetyRes.summary?.id,
      };
    },
    [
      activeBusinessId,
      isOnline,
      createTenantCloudSnapshot,
      allProducts,
      allCategories,
      allLocations,
      allSystemUsers,
      allCustomers,
      allSuppliers,
      allTransactions,
      allShifts,
      allAnalyticsRollups,
      allAnalyticsTargets,
      allAnalyticsSavedViews,
      pushShiftToCloud,
      triggerCloudSync,
      logAdminActivity,
      showToast,
    ]
  );

  const exportFullLocalStore = useCallback(async () => {
    const res = await exportFullStoreArchive({
      businessId: activeBusinessId,
      businessName: currentBusiness?.name || activeBusinessId,
      fallbackSnapshot: {
        businesses,
        products: allProducts,
        categories: allCategories,
        locations: allLocations,
        systemUsers: allSystemUsers,
        customers: allCustomers,
        suppliers: allSuppliers,
        transactions: allTransactions,
        shifts: allShifts,
        biRollups: allAnalyticsRollups,
        biTargets: allAnalyticsTargets,
        biSavedViews: allAnalyticsSavedViews,
        outbox: outboxItems,
      },
    });
    soundFx.playSuccess();
    showToast(
      `Exported ${res.recordTotal.toLocaleString()} store records to ${res.fileName}`,
      'success'
    );
  }, [
    activeBusinessId,
    currentBusiness?.name,
    businesses,
    allProducts,
    allCategories,
    allLocations,
    allSystemUsers,
    allCustomers,
    allSuppliers,
    allTransactions,
    allShifts,
    allAnalyticsRollups,
    allAnalyticsTargets,
    allAnalyticsSavedViews,
    outboxItems,
    showToast,
  ]);

  const setIsOnline = (online: boolean) => {
    setIsOnlineState(online);
    isOnlineRef.current = online;
    if (!online) {
      setSyncStatus('offline');
      showToast('Offline Mode active. Transactions queue atomically in IndexedDB Sync Outbox.', 'info');
    } else {
      setSyncStatus('syncing');
      showToast('Network restored. Flushing IndexedDB Sync Outbox with Cloud...', 'info');
      setTimeout(() => {
        triggerCloudSync(false);
      }, 500);
    }
  };

  const canRunBackgroundOutboxLoop = Boolean(
    isOnline &&
      isStorageHydrated &&
      activeBusinessId &&
      !isDemoBusinessId(activeBusinessId) &&
      (isSuperAdmin || entitlements.cloudSyncAllowed) &&
      ((auth.currentUser && isActiveTenantSubscriptionAuthorized) ||
        (!auth.currentUser &&
          currentUserProvider === 'credentials' &&
          currentUserBusinessId === activeBusinessId &&
          Boolean(getStaffTerminalToken())))
  );

  // Automated outbox retry loop: checks every 10 seconds for pending or due exponential-backoff mutations,
  // and periodically refreshes the Cloudflare R2 inventory fallback mirror every 3 minutes when healthy.
  useEffect(() => {
    if (!canRunBackgroundOutboxLoop) {
      return;
    }

    const maybePeriodicR2Mirror = () => {
      if (isFirestoreQuotaCooldownActive()) return;
      const lastSyncAt = lastR2PeriodicSyncRef.current[activeBusinessId] || 0;
      if (Date.now() - lastSyncAt >= 3 * 60 * 1000) {
        void syncR2InventoryMirrorNow('periodic_sync');
      }
    };

    maybePeriodicR2Mirror();
    const intervalId = setInterval(() => {
      triggerCloudSync(true).catch((err) =>
        console.warn('Background outbox flush tick:', err)
      );
      maybePeriodicR2Mirror();
    }, 10000);

    return () => clearInterval(intervalId);
  }, [canRunBackgroundOutboxLoop, triggerCloudSync, activeBusinessId, syncR2InventoryMirrorNow]);

  const txDeltaCursorRef = useRef<Record<string, string>>({});
  const staffSyncCursorRef = useRef<
    Record<string, { txSince?: string; productSince?: string; mirrorUpdatedAt?: string }>
  >({});
  const lastStaffPullAtRef = useRef<number>(0);

  // Scoped SSE + dirtyVersion delta pull loop for both Staff PIN terminals and Firebase owners/managers
  useEffect(() => {
    const isStaffRelaySession = Boolean(
      !auth.currentUser &&
        currentUserProvider === 'credentials' &&
        currentUserBusinessId === activeBusinessId &&
        getStaffTerminalToken()
    );
    const isOwnerAuthorized = Boolean(
      !isFirebaseAuthLoading &&
        firebaseUid &&
        auth.currentUser &&
        isActiveTenantSubscriptionAuthorized
    );

    if (
      !isOnline ||
      !isStorageHydrated ||
      !activeBusinessId ||
      isDemoBusinessId(activeBusinessId) ||
      (!isStaffRelaySession && !isOwnerAuthorized)
    ) {
      return;
    }

    let cancelled = false;
    let pullInFlight = false;
    let pullQueued = false;
    const queuedScopes = new Set<string>();

    const runTenantSyncPull = async (forceBypassDirtyCheck = false, scopes?: string[]) => {
      if (cancelled) return;
      if (pullInFlight) {
        pullQueued = true;
        if (Array.isArray(scopes)) {
          scopes.forEach((sc) => {
            if (typeof sc === 'string' && sc.trim()) queuedScopes.add(sc.trim());
          });
        }
        return;
      }
      pullInFlight = true;
      lastStaffPullAtRef.current = Date.now();
      try {
        const prevCursor = staffSyncCursorRef.current[activeBusinessId] || {};
        const knownDirtyVersion = !forceBypassDirtyCheck
          ? staffDirtyVersionRef.current[activeBusinessId] || null
          : null;
        const knownLastChangeAt = !forceBypassDirtyCheck
          ? tenantLastChangeAtRef.current[activeBusinessId] || null
          : null;

        const reqPayload = {
          txSince: prevCursor.txSince || txDeltaCursorRef.current[activeBusinessId] || null,
          productSince: prevCursor.productSince || null,
          mirrorUpdatedAt: prevCursor.mirrorUpdatedAt || r2MirrorLastSyncedAt,
          dirtyVersion: knownDirtyVersion,
          lastChangeAt: knownLastChangeAt,
          ...(Array.isArray(scopes) && scopes.length > 0 ? { scopes } : {}),
        };

        const pull = isStaffRelaySession
          ? await pullStaffSyncViaServer(reqPayload)
          : await fetchTenantSyncPullFromServer({
              businessId: activeBusinessId,
              ...reqPayload,
            });

        if (cancelled || !pull.success || (pull.businessId && pull.businessId !== activeBusinessId)) {
          return;
        }

        if (typeof pull.dirtyVersion === 'number' && pull.dirtyVersion > 0) {
          staffDirtyVersionRef.current[activeBusinessId] = pull.dirtyVersion;
          void setTerminalMeta(`staffDirtyVersion:${activeBusinessId}`, pull.dirtyVersion).catch(() => {});
        }
        if (pull.lastChangeAt) {
          const prevAt = tenantLastChangeAtRef.current[activeBusinessId] || '';
          if (!prevAt || pull.lastChangeAt > prevAt) {
            tenantLastChangeAtRef.current[activeBusinessId] = pull.lastChangeAt;
          }
        }

        if (pull.unchanged) {
          return;
        }

        let nextTxSince = prevCursor.txSince || txDeltaCursorRef.current[activeBusinessId];
        if (!pull.transactionsUnchanged && Array.isArray(pull.transactions) && pull.transactions.length > 0) {
          for (const rt of pull.transactions) {
            if (rt?.timestamp && (!nextTxSince || rt.timestamp > nextTxSince)) {
              nextTxSince = rt.timestamp;
            }
          }
        } else if (!nextTxSince && pull.syncedAt) {
          nextTxSince = pull.syncedAt;
        }
        if (nextTxSince && (!txDeltaCursorRef.current[activeBusinessId] || nextTxSince > txDeltaCursorRef.current[activeBusinessId])) {
          txDeltaCursorRef.current[activeBusinessId] = nextTxSince;
          void setTerminalMeta(`txDeltaCursor:${activeBusinessId}`, nextTxSince).catch(() => {});
        }

        let nextProductSince = prevCursor.productSince;
        if (!pull.productsUnchanged) {
          if (pull.mirrorUpdatedAt && (!nextProductSince || pull.mirrorUpdatedAt > nextProductSince)) {
            nextProductSince = pull.mirrorUpdatedAt;
          }
          if (Array.isArray(pull.products) && pull.products.length > 0) {
            for (const rp of pull.products) {
              if (rp?.updatedAt && (!nextProductSince || rp.updatedAt > nextProductSince)) {
                nextProductSince = rp.updatedAt;
              }
            }
          } else if (!nextProductSince && pull.syncedAt) {
            nextProductSince = pull.syncedAt;
          }
        }

        const nextMirrorAt = pull.mirrorUpdatedAt ?? prevCursor.mirrorUpdatedAt;
        staffSyncCursorRef.current[activeBusinessId] = {
          txSince: nextTxSince,
          productSince: nextProductSince,
          mirrorUpdatedAt: nextMirrorAt,
        };
        if (nextMirrorAt) {
          setR2MirrorLastSyncedAt(nextMirrorAt);
        }

        if (!pull.businessUnchanged && pull.business && pull.business.id === activeBusinessId) {
          const remoteBiz = pull.business;
          setBusinesses((prev) =>
            prev.map((b) =>
              b.id === activeBusinessId
                ? {
                    ...b,
                    ...remoteBiz,
                    subscription: {
                      ...(b.subscription || {}),
                      ...(remoteBiz.subscription || {}),
                    },
                  }
                : b
            )
          );
        }

        if (!pull.locationsUnchanged && pull.locations && pull.locations.length > 0) {
          setAllLocations((prev) => {
            const otherTenants = prev.filter((l) => l.businessId !== activeBusinessId);
            const localPending = prev.filter((l) => l.businessId === activeBusinessId && l.isPendingCloudSync);
            const map = new Map<string, Location>();
            pull.locations!.forEach((l) => map.set(l.id, { ...l, isPendingCloudSync: false }));
            localPending.forEach((l) => map.set(l.id, l));
            return [...Array.from(map.values()), ...otherTenants];
          });
        }

        if (pull.categories && pull.categories.length > 0) {
          lastCategoriesFetchRef.current[activeBusinessId] = Date.now();
          setAllCategories((prev) => {
            const otherTenants = prev.filter((c) => c.businessId !== activeBusinessId);
            const localPending = prev.filter((c) => c.businessId === activeBusinessId && c.isPendingCloudSync);
            const map = new Map<string, Category>();
            pull.categories!.forEach((c) => map.set(c.id, { ...c, isPendingCloudSync: false }));
            localPending.forEach((c) => map.set(c.id, c));
            return [...Array.from(map.values()), ...otherTenants];
          });
        }

        if (!pull.cashiersUnchanged && pull.cashiers && pull.cashiers.length > 0) {
          lastStaffFetchRef.current[activeBusinessId] = Date.now();
          const pendingDeletedIds = new Set(
            outboxItemsRef.current
              .filter(
                (e) =>
                  e.businessId === activeBusinessId &&
                  e.collectionName === 'cashiers' &&
                  e.operation === 'delete'
              )
              .map((e) => e.docId)
          );
          setAllSystemUsers((prev) => {
            const otherTenants = prev.filter((u) => u.businessId !== activeBusinessId);
            const localPending = prev.filter(
              (u) =>
                u.businessId === activeBusinessId &&
                u.isPendingCloudSync &&
                !pendingDeletedIds.has(u.id)
            );
            const map = new Map<string, Cashier>();
            pull.cashiers!.forEach((u) => {
              if (!u?.id || u.businessId !== activeBusinessId || pendingDeletedIds.has(u.id)) return;
              map.set(u.id, { ...u, pin: PROTECTED_PIN_MASK, isPendingCloudSync: false });
            });
            localPending.forEach((u) => map.set(u.id, u));
            return [...Array.from(map.values()), ...otherTenants];
          });
        }

        if (
          !pull.productsUnchanged &&
          ((pull.products && pull.products.length > 0) ||
            (pull.deletedProductIds && pull.deletedProductIds.length > 0))
        ) {
          if (pull.productsMode === 'r2_mirror') {
            setInventorySource('r2_mirror');
          }
          setInventoryLastFetchedAt(nextMirrorAt || new Date().toISOString());
          setAllProducts((prev) => {
            const otherTenants = prev.filter((p) => p.businessId !== activeBusinessId);
            const localTenant = prev.filter((p) => p.businessId === activeBusinessId);
            const map = new Map<string, Product>();
            localTenant.forEach((p) => map.set(p.id, p));
            (pull.deletedProductIds || []).forEach((deletedId) => {
              const existing = map.get(deletedId);
              if (existing?.isPendingCloudSync) return;
              map.delete(deletedId);
            });
            (pull.products || []).forEach((remoteProd) => {
              const existing = map.get(remoteProd.id);
              if (existing?.isPendingCloudSync) return;
              if (remoteProd.isDeleted) {
                map.delete(remoteProd.id);
              } else {
                const remoteHasItemClassKey = Object.prototype.hasOwnProperty.call(
                  remoteProd,
                  'itemClassCode'
                );
                const mergedProd: Product =
                  !remoteHasItemClassKey && existing?.itemClassCode
                    ? {
                        ...remoteProd,
                        itemClassCode: existing.itemClassCode,
                        ...(remoteProd.itemTypeCode === undefined && existing.itemTypeCode
                          ? { itemTypeCode: existing.itemTypeCode }
                          : {}),
                        ...(remoteProd.etimsItemCode === undefined && existing.etimsItemCode
                          ? { etimsItemCode: existing.etimsItemCode }
                          : {}),
                        ...(remoteProd.packageUnitCode === undefined && existing.packageUnitCode
                          ? { packageUnitCode: existing.packageUnitCode }
                          : {}),
                        ...(remoteProd.quantityUnitCode === undefined && existing.quantityUnitCode
                          ? { quantityUnitCode: existing.quantityUnitCode }
                          : {}),
                        ...(remoteProd.originNationCode === undefined && existing.originNationCode
                          ? { originNationCode: existing.originNationCode }
                          : {}),
                        isPendingCloudSync: false,
                      }
                    : { ...remoteProd, isPendingCloudSync: false };
                map.set(remoteProd.id, mergedProd);
              }
            });
            return [...Array.from(map.values()), ...otherTenants];
          });
        }

        if (!pull.transactionsUnchanged && pull.transactions && pull.transactions.length > 0) {
          setAllTransactions((prev) => {
            const otherTenants = prev.filter((t) => t.businessId !== activeBusinessId);
            const map = new Map<string, Transaction>();
            prev
              .filter((t) => t.businessId === activeBusinessId)
              .forEach((t) => map.set(t.id, t));
            pull.transactions!.forEach((rt) => map.set(rt.id, { ...rt, syncedToCloud: true }));
            const merged = Array.from(map.values()).sort(
              (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );
            return [...merged, ...otherTenants];
          });
        }
      } finally {
        pullInFlight = false;
        if (pullQueued && !cancelled) {
          pullQueued = false;
          const nextScopes = Array.from(queuedScopes);
          queuedScopes.clear();
          void runTenantSyncPull(false, nextScopes.length > 0 ? nextScopes : undefined);
        }
      }
    };

    triggerStaffPullRef.current = (forceBypass = false, scopes?: string[]) => {
      void runTenantSyncPull(forceBypass, scopes);
    };

    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void runTenantSyncPull(false);
    }, isOwnerAuthorized ? 45_000 : 30_000);

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      if (Date.now() - lastStaffPullAtRef.current >= 15_000) {
        void runTenantSyncPull(false);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      cancelled = true;
      triggerStaffPullRef.current = null;
      clearInterval(intervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [
    isOnline,
    isStorageHydrated,
    isFirebaseAuthLoading,
    firebaseUid,
    isActiveTenantSubscriptionAuthorized,
    activeBusinessId,
    currentUserProvider,
    currentUserBusinessId,
    sessionEpoch,
    r2MirrorLastSyncedAt,
  ]);

  // Automated sync on network reconnect (online/offline) and tab focus/visibility
  useEffect(() => {
    const handleOnline = () => {
      setIsOnlineState(true);
      isOnlineRef.current = true;
      setSyncStatus('syncing');
      showToast('Network connection detected. Flushing IndexedDB Sync Outbox...', 'info');
      triggerCloudSync(true).catch((err) =>
        console.warn('Auto-sync on network reconnect error:', err)
      );
    };

    const handleOffline = () => {
      setIsOnlineState(false);
      isOnlineRef.current = false;
      setSyncStatus('offline');
      showToast('Offline Mode active. Transactions queue atomically in IndexedDB Sync Outbox.', 'info');
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && hasActiveCloudSession && activeBusinessId) {
        triggerCloudSync(true).catch((err) =>
          console.warn('Auto-sync on visibility/focus error:', err)
        );
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [triggerCloudSync, showToast, activeBusinessId, hasActiveCloudSession]);

  // 13.b Firestore Row-Level Security State & Tenant Data Synchronization
  const firestoreDbId = (firebaseConfig as any).firestoreDatabaseId || 'ai-studio-sokopospointofsa-5314257a-dae6-432a-bde0-81ab935cc7ad';

  const hasVerifiedConnectionRef = useRef<boolean>(false);
  const lastBusinessesFetchRef = useRef<number>(0);
  const hasAuthoritativeTenantsSyncRef = useRef<boolean>(false);
  const businessesRefreshInFlightRef = useRef<Promise<Business[]> | null>(null);
  const lastCategoriesFetchRef = useRef<Record<string, number>>({});
  const lastStaffFetchRef = useRef<Record<string, number>>({});
  const [isTenantsLoading, setIsTenantsLoading] = useState<boolean>(false);
  const [tenantsLoadError, setTenantsLoadError] = useState<string | null>(null);
  const [isStaffLoading, setIsStaffLoading] = useState<boolean>(false);
  const [isLoadingOlderTransactions, setIsLoadingOlderTransactions] = useState<boolean>(false);
  const [olderTransactionsLoadedFrom, setOlderTransactionsLoadedFrom] = useState<string | null>(null);

  useEffect(() => {
    setOlderTransactionsLoadedFrom(null);
  }, [activeBusinessId]);

  const refreshAllBusinessesForSuperAdmin = useCallback(
    async (force = false): Promise<Business[]> => {
      if (!auth.currentUser || isTearingDownSessionRef.current) {
        return businessesRef.current;
      }
      const isSuperAdminCaller = isVerifiedSuperAdminForUid(auth.currentUser.uid);
      if (!isSuperAdminCaller) {
        return businessesRef.current;
      }

      if (!isOnline) {
        if (force && !hasAuthoritativeTenantsSyncRef.current) {
          setTenantsLoadError('Offline: reconnect to load the full cloud business directory.');
        }
        return businessesRef.current;
      }

      if (
        !force &&
        hasAuthoritativeTenantsSyncRef.current &&
        businessesRef.current.length > 1 &&
        Date.now() - lastBusinessesFetchRef.current < ON_DEMAND_CACHE_TTL_MS
      ) {
        return businessesRef.current;
      }

      if (businessesRefreshInFlightRef.current) {
        return businessesRefreshInFlightRef.current;
      }

      const normalizeAuthoritativeDirectory = (rows: Business[]): Business[] => {
        const byId = new Map<string, Business>();
        for (const row of rows || []) {
          if (!row || !row.id) continue;
          if (row.id === 'biz-soko' || row.id === 'biz-quickmart' || row.id === 'biz-demo') continue;
          byId.set(row.id, row);
        }
        return Array.from(byId.values());
      };

      const fetchPromise = (async (): Promise<Business[]> => {
        setIsTenantsLoading(true);
        setTenantsLoadError(null);
        try {
          let remoteBizs: Business[] = [];
          let primarySucceeded = false;
          let primaryComplete = false;
          let primaryError: string | null = null;

          if (isCurrentUserSuperAdmin()) {
            try {
              const primaryRes = await getBusinessesDirectoryFromFirestore(5000);
              remoteBizs = primaryRes.businesses || [];
              primarySucceeded = true;
              primaryComplete = Boolean(primaryRes.complete);
              if (!primaryComplete) {
                primaryError =
                  primaryRes.truncatedReason === 'quota_cooldown'
                    ? 'Client Firestore read quota cooldown is active; verifying via server fallback.'
                    : 'Client Firestore tenant query returned partial results.';
              }
            } catch (err: any) {
              primaryError = err?.message || 'Firestore tenant query failed.';
              console.warn('Super Admin Firestore tenant list notice:', err);
            }
          } else {
            primaryError = 'Client session claims missing email_verified for Super Admin.';
          }

          // Authenticated server fallback when client query failed, was skipped, returned partial data, or looks incomplete
          let fallbackError: string | null = null;
          let fallbackSucceeded = false;
          let fallbackComplete = false;

          if (!primarySucceeded || !primaryComplete || remoteBizs.length <= 1) {
            try {
              const fbUser = auth.currentUser;
              let idToken = fbUser
                ? await withTimeout(fbUser.getIdToken(false).catch(() => ''), 3000, '')
                : '';
              if (!idToken && fbUser) {
                idToken = await withTimeout(fbUser.getIdToken(true).catch(() => ''), 4500, '');
              }

              const callAdminBusinessesApi = async (token: string) => {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 18_000);
                try {
                  const resp = await fetch(resolveApiUrl('/api/admin/businesses'), {
                    method: 'GET',
                    headers: {
                      Authorization: `Bearer ${token}`,
                      Accept: 'application/json',
                    },
                    signal: controller.signal,
                  });
                  const payload = await resp.json().catch(() => null);
                  return { resp, payload };
                } finally {
                  clearTimeout(timeoutId);
                }
              };

              if (idToken) {
                let { resp, payload } = await callAdminBusinessesApi(idToken);
                if (resp.status === 401 && fbUser) {
                  const refreshedToken = await withTimeout(
                    fbUser.getIdToken(true).catch(() => ''),
                    4500,
                    ''
                  );
                  if (refreshedToken && refreshedToken !== idToken) {
                    ({ resp, payload } = await callAdminBusinessesApi(refreshedToken));
                  }
                }
                if (resp.ok && payload?.success && Array.isArray(payload.businesses)) {
                  const serverList = payload.businesses as Business[];
                  const serverComplete = payload.complete !== false;
                  if (serverComplete || serverList.length >= remoteBizs.length) {
                    remoteBizs = serverList;
                  }
                  fallbackSucceeded = true;
                  fallbackComplete = serverComplete;
                } else {
                  fallbackError =
                    payload?.error || `Server tenant endpoint returned HTTP ${resp.status}.`;
                }
              } else {
                fallbackError = 'Could not obtain Firebase ID token for server fallback.';
              }
            } catch (err: any) {
              fallbackError =
                err?.name === 'AbortError'
                  ? 'Timed out waiting for server tenant fallback.'
                  : err?.message || 'Network error calling server tenant fallback.';
            }
          }

          const isAuthoritativeComplete =
            (primarySucceeded && primaryComplete) || (fallbackSucceeded && fallbackComplete);

          if (!primarySucceeded && !fallbackSucceeded) {
            const message =
              fallbackError ||
              primaryError ||
              'Unable to fetch the full tenant directory from Firestore or the server.';
            setTenantsLoadError(message);
            return businessesRef.current;
          }

          const normalizedRemote = normalizeAuthoritativeDirectory(remoteBizs);
          const withUpfrontFallback = (() => {
            if (normalizedRemote.some((b) => b.id === 'biz-upfront')) {
              return normalizedRemote;
            }
            const localUpfront =
              businessesRef.current.find((b) => b.id === 'biz-upfront') || INITIAL_BUSINESSES[0];
            return localUpfront ? [localUpfront, ...normalizedRemote] : normalizedRemote;
          })();

          if (isAuthoritativeComplete) {
            lastBusinessesFetchRef.current = Date.now();
            hasAuthoritativeTenantsSyncRef.current = true;
            setBusinesses(withUpfrontFallback);
            setTenantsLoadError(null);
            return withUpfrontFallback;
          }

          // Partial result only: surface warning and keep fuller snapshot without stamping cache as authoritative
          setTenantsLoadError(
            fallbackError ||
              primaryError ||
              'Cloud refresh returned a partial tenant directory. Click Retry to load all accounts.'
          );
          if (withUpfrontFallback.length > businessesRef.current.length) {
            setBusinesses(withUpfrontFallback);
            return withUpfrontFallback;
          }
          return businessesRef.current;
        } catch (err: any) {
          const message = err?.message || 'Unexpected error refreshing tenant directory.';
          setTenantsLoadError(message);
          console.warn('Super Admin businesses refresh notice:', err);
          return businessesRef.current;
        } finally {
          setIsTenantsLoading(false);
          businessesRefreshInFlightRef.current = null;
        }
      })();

      businessesRefreshInFlightRef.current = fetchPromise;
      return fetchPromise;
    },
    [isOnline]
  );

  const refreshTenantCategories = useCallback(
    async (force = false) => {
      if (!isOnline || !auth.currentUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) return;
      const lastFetched = lastCategoriesFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - lastFetched < ON_DEMAND_CACHE_TTL_MS) return;
      try {
        const remoteCats = await getTenantCategoriesFromFirestore(activeBusinessId);
        lastCategoriesFetchRef.current[activeBusinessId] = Date.now();
        if (Array.isArray(remoteCats) && remoteCats.length > 0) {
          setAllCategories((prev) => {
            const currentTenantLocal = prev.filter((c) => c.businessId === activeBusinessId);
            const otherTenants = prev.filter((c) => c.businessId !== activeBusinessId);
            const pendingOffline = currentTenantLocal.filter((c) => c.isPendingCloudSync);
            const map = new Map<string, Category>();
            remoteCats.forEach((r) => map.set(r.id, { ...r, isPendingCloudSync: false }));
            pendingOffline.forEach((c) => {
              if (!map.has(c.id)) map.set(c.id, c);
            });
            return [...Array.from(map.values()), ...otherTenants];
          });
        }
      } catch (err) {
        console.warn('On-demand categories fetch notice:', err);
      }
    },
    [activeBusinessId, isOnline]
  );

  const refreshTenantStaff = useCallback(
    async (force = false) => {
      if (!isOnline || !auth.currentUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) return;
      const lastFetched = lastStaffFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - lastFetched < ON_DEMAND_CACHE_TTL_MS) return;
      setIsStaffLoading(true);
      try {
        const remoteCashiers = await getTenantCashiersFromFirestore(activeBusinessId);
        lastStaffFetchRef.current[activeBusinessId] = Date.now();
        if (Array.isArray(remoteCashiers)) {
          const pendingDeletedIds = new Set(
            outboxItemsRef.current
              .filter(
                (e) =>
                  e.businessId === activeBusinessId &&
                  e.collectionName === 'cashiers' &&
                  e.operation === 'delete'
              )
              .map((e) => e.docId)
          );
          setAllSystemUsers((prev) => {
            const currentTenantLocal = prev.filter((u) => u.businessId === activeBusinessId);
            const otherTenants = prev.filter((u) => u.businessId !== activeBusinessId);
            const pendingOffline = currentTenantLocal.filter(
              (u) => u.isPendingCloudSync && !pendingDeletedIds.has(u.id)
            );
            const map = new Map<string, Cashier>();
            remoteCashiers.forEach((r) => {
              if (!r?.id || r.businessId !== activeBusinessId || pendingDeletedIds.has(r.id)) return;
              map.set(r.id, { ...r, pin: PROTECTED_PIN_MASK, isPendingCloudSync: false });
            });
            // Preserve un-acked local creates AND local edits over remote until outbox flushes
            pendingOffline.forEach((u) => {
              map.set(u.id, u);
            });
            const tenantResult =
              remoteCashiers.length > 0 || pendingOffline.length > 0
                ? Array.from(map.values())
                : currentTenantLocal.filter((u) => !pendingDeletedIds.has(u.id));
            return [...tenantResult, ...otherTenants];
          });
        }
      } catch (err) {
        console.warn('On-demand staff fetch notice:', err);
      } finally {
        setIsStaffLoading(false);
      }
    },
    [activeBusinessId, isOnline]
  );

  const loadHistoricalTransactions = useCallback(
    async (startIso: string, endIso: string): Promise<number> => {
      if (!isOnline || !auth.currentUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return 0;
      }
      setIsLoadingOlderTransactions(true);
      try {
        const olderTxs = await getTenantTransactionsRangeFromFirestore(
          activeBusinessId,
          startIso,
          endIso,
          1000
        );
        if (olderTxs.length > 0) {
          setAllTransactions((prev) => {
            const currentTenantLocal = prev.filter((t) => t.businessId === activeBusinessId);
            const otherTenants = prev.filter((t) => t.businessId !== activeBusinessId);
            const map = new Map<string, Transaction>();
            currentTenantLocal.forEach((t) => map.set(t.id, t));
            olderTxs.forEach((r) => map.set(r.id, { ...r, syncedToCloud: true }));
            const merged = Array.from(map.values()).sort(
              (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );
            return [...merged, ...otherTenants];
          });
        }
        setOlderTransactionsLoadedFrom((prev) => (!prev || startIso < prev ? startIso : prev));
        return olderTxs.length;
      } catch (err) {
        console.warn('Historical transaction query notice:', err);
        return 0;
      } finally {
        setIsLoadingOlderTransactions(false);
      }
    },
    [activeBusinessId, isOnline]
  );

  const fetchTransactionsPage = useCallback(
    async (
      options: Omit<TransactionPageQueryOptions, 'businessId'>
    ): Promise<TransactionPageResult> => {
      if (!activeBusinessId || isDemoBusinessId(activeBusinessId) || !isOnline || !auth.currentUser) {
        // Offline or demo mode: paginate filtered hot transactions cleanly
        const pageSize = options.pageSize || 50;
        const filtered = allTransactionsRef.current
          .filter((tx) => {
            if (tx.businessId !== activeBusinessId) return false;
            if (options.locationId && options.locationId !== 'all' && tx.locationId !== options.locationId) return false;
            if (options.startIso && tx.timestamp < options.startIso) return false;
            if (options.endIso && tx.timestamp > options.endIso) return false;
            return true;
          })
          .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
        return {
          items: filtered.slice(0, pageSize),
          firstDoc: null,
          lastDoc: null,
          hasMore: false,
        };
      }
      return getTenantTransactionsPageFromFirestore({
        ...options,
        businessId: activeBusinessId,
      });
    },
    [activeBusinessId, isOnline]
  );

  const lookupCloudTransaction = useCallback(
    async (queryText: string): Promise<Transaction[]> => {
      const clean = (queryText || '').trim().replace(/^#/, '').toLowerCase();
      if (!clean) return [];

      // 1. Check local hot window first
      const localMatches = allTransactionsRef.current.filter(
        (tx) =>
          tx.businessId === activeBusinessId &&
          (tx.id.toLowerCase() === clean ||
            tx.receiptNumber.replace(/^#/, '').toLowerCase() === clean ||
            tx.paymentDetails?.mpesaCode?.toLowerCase() === clean)
      );
      if (localMatches.length > 0) return localMatches;

      // 2. Fallback to 5-year indexed Firestore lookup
      if (!isOnline || !auth.currentUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return [];
      }
      return findTenantTransactionInCloud(activeBusinessId, queryText);
    },
    [activeBusinessId, isOnline]
  );

  const streamTransactionsExport = useCallback(
    async (params: {
      startIso?: string;
      endIso?: string;
      locationId?: string;
      maxExportDocs?: number;
      signal?: AbortSignal;
      onProgress?: (fetchedCount: number) => void;
    }): Promise<Transaction[]> => {
      if (!isOnline || !auth.currentUser || !activeBusinessId || isDemoBusinessId(activeBusinessId)) {
        return allTransactionsRef.current.filter((tx) => {
          if (tx.businessId !== activeBusinessId) return false;
          if (params.locationId && params.locationId !== 'all' && tx.locationId !== params.locationId) return false;
          if (params.startIso && tx.timestamp < params.startIso) return false;
          if (params.endIso && tx.timestamp > params.endIso) return false;
          return true;
        });
      }
      return streamTenantTransactionsForExport({
        ...params,
        businessId: activeBusinessId,
      });
    },
    [activeBusinessId, isOnline]
  );

  const refreshTenantBiData = useCallback(
    async (force = false) => {
      if (
        !isOnline ||
        !auth.currentUser ||
        !activeBusinessId ||
        isDemoBusinessId(activeBusinessId)
      ) {
        return;
      }
      const lastFetched = lastBiFetchRef.current[activeBusinessId] || 0;
      if (!force && Date.now() - lastFetched < ON_DEMAND_CACHE_TTL_MS) {
        return;
      }
      setIsBiDataLoading(true);
      try {
        const cutoff30d = getBiLiveCutoffDateKey();
        const quotaPaused = isFirestoreQuotaCooldownActive();

        const [liveRes, r2ArchiveRes, remoteTargets, remoteViews] = await Promise.all([
          quotaPaused
            ? Promise.resolve({ ok: false as const, rollups: [] as AnalyticsDailyRollup[] })
            : fetchLiveBiRollupsOnServer(activeBusinessId, cutoff30d),
          fetchTenantBiArchiveFromR2(activeBusinessId),
          quotaPaused
            ? Promise.resolve([] as AnalyticsTarget[])
            : getTenantAnalyticsTargetsFromFirestore(activeBusinessId),
          quotaPaused
            ? Promise.resolve([] as AnalyticsSavedView[])
            : getTenantAnalyticsSavedViewsFromFirestore(activeBusinessId),
        ]);

        const remoteLiveRollups = liveRes.ok
          ? liveRes.rollups
          : quotaPaused
          ? []
          : await getTenantAnalyticsRollupsFromFirestore(activeBusinessId, {
              startDateKey: cutoff30d,
              maxDocs: 500,
            });

        lastBiFetchRef.current[activeBusinessId] = Date.now();
        setBiR2ConfiguredByBiz((prev) => ({
          ...prev,
          [activeBusinessId]: Boolean(r2ArchiveRes.configured),
        }));

        if (!firestoreKnownRollupIdsRef.current[activeBusinessId]) {
          firestoreKnownRollupIdsRef.current[activeBusinessId] = new Map();
        }
        remoteLiveRollups.forEach((r) =>
          firestoreKnownRollupIdsRef.current[activeBusinessId].set(r.id, r.dateKey)
        );

        const upsertRollupMap = (
          map: Map<string, AnalyticsDailyRollup>,
          rows: AnalyticsDailyRollup[]
        ) => {
          rows.forEach((r) => {
            const existing = map.get(r.id);
            if (
              !existing ||
              (r.updatedAt || '') >= (existing.updatedAt || '') ||
              Number(r.transactionCount || 0) > Number(existing.transactionCount || 0)
            ) {
              map.set(r.id, r);
            }
          });
        };

        setAllAnalyticsRollups((prev) => {
          const other = prev.filter((r) => r.businessId !== activeBusinessId);
          const map = new Map<string, AnalyticsDailyRollup>();
          prev
            .filter((r) => r.businessId === activeBusinessId)
            .forEach((r) => map.set(r.id, r));
          upsertRollupMap(map, r2ArchiveRes.rollups || []);
          upsertRollupMap(map, remoteLiveRollups);
          return [...Array.from(map.values()), ...other];
        });

        setAllAnalyticsTargets((prev) => {
          const other = prev.filter((t) => t.businessId !== activeBusinessId);
          const map = new Map<string, AnalyticsTarget>();
          prev
            .filter((t) => t.businessId === activeBusinessId)
            .forEach((t) => map.set(t.id, t));
          remoteTargets.forEach((t) => map.set(t.id, t));
          return [...Array.from(map.values()), ...other];
        });

        setAllAnalyticsSavedViews((prev) => {
          const other = prev.filter((v) => v.businessId !== activeBusinessId);
          const map = new Map<string, AnalyticsSavedView>();
          prev
            .filter((v) => v.businessId === activeBusinessId)
            .forEach((v) => map.set(v.id, v));
          remoteViews.forEach((v) => map.set(v.id, v));
          return [...Array.from(map.values()), ...other];
        });

        setBiLastSyncedAt(new Date().toISOString());

        // One-time background compaction of legacy >30d Firestore rollups into R2 annual bundles
        const legacyMarkerKey = `sokopos_bi_legacy_compacted_v1:${activeBusinessId}`;
        const alreadyCompacted =
          typeof window !== 'undefined' && Boolean(localStorage.getItem(legacyMarkerKey));
        if (r2ArchiveRes.configured && !alreadyCompacted && !quotaPaused) {
          void (async () => {
            try {
              const legacyRows = await getTenantAnalyticsRollupsFromFirestore(activeBusinessId, {
                endDateKey: cutoff30d,
                maxDocs: 2000,
              });
              const olderRows = legacyRows.filter((r) => r.dateKey < cutoff30d);
              if (olderRows.length > 0) {
                const compactRes = await compactHistoricalRollupsAndPruneFirestore(
                  activeBusinessId,
                  olderRows,
                  { deleteAllCompactedIds: true }
                );
                if (compactRes.ok) {
                  setAllAnalyticsRollups((prev) => {
                    const other = prev.filter((r) => r.businessId !== activeBusinessId);
                    const map = new Map<string, AnalyticsDailyRollup>();
                    prev
                      .filter((r) => r.businessId === activeBusinessId)
                      .forEach((r) => map.set(r.id, r));
                    upsertRollupMap(map, olderRows);
                    return [...Array.from(map.values()), ...other];
                  });
                }
              }
              if (typeof window !== 'undefined') {
                localStorage.setItem(legacyMarkerKey, new Date().toISOString());
              }
            } catch {
              // Non-blocking background migration
            }
          })();
        }
      } catch (err) {
        console.warn('On-demand BI fetch notice:', err);
      } finally {
        setIsBiDataLoading(false);
      }
    },
    [activeBusinessId, isOnline, compactHistoricalRollupsAndPruneFirestore]
  );

  // Test Firestore Connection once per signed-in user identity and load scoped business profile (no full-collection scan)
  useEffect(() => {
    const isSA = isVerifiedSuperAdminForUid(firebaseUid || auth.currentUser?.uid);
    if (
      !firebaseUid ||
      !auth.currentUser ||
      isTearingDownSessionRef.current ||
      isAuthTransitioning ||
      (!firebaseEmailVerified && !isSA)
    ) {
      return;
    }
    let cancelled = false;

    const runInitialBootSync = async () => {
      if (!hasVerifiedConnectionRef.current) {
        void testFirebaseConnection()
          .then((ok) => {
            if (!cancelled) {
              hasVerifiedConnectionRef.current = ok;
            }
          })
          .catch(() => {});
      }

      if (cancelled || !auth.currentUser || isTearingDownSessionRef.current) return;
      const userEmail = firebaseEmail || (auth.currentUser.email || '').toLowerCase().trim();
      if (!userEmail) return;

      const isSuperAdminAccount = isVerifiedSuperAdminForUid(auth.currentUser.uid);
      if (!isSuperAdminAccount && !auth.currentUser.emailVerified) {
        return;
      }

      try {
        if (isSuperAdminAccount) {
          const allBizs = await refreshAllBusinessesForSuperAdmin(true);
          if (cancelled) return;
          if (!allBizs.some((b) => b.id === 'biz-upfront')) {
            const upfront = await getBusinessByIdFromFirestore('biz-upfront');
            if (!cancelled && upfront) {
              setBusinesses((prev) => {
                if (prev.some((b) => b.id === upfront.id)) {
                  return prev.map((b) => (b.id === upfront.id ? upfront : b));
                }
                return [upfront, ...prev];
              });
            }
          }
          setActiveBusinessIdState('biz-upfront');
          localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, 'biz-upfront');
          return;
        }

        const remoteBizs = await getBusinessesByOwnerEmailFromFirestore(userEmail);

        if (cancelled) return;
        if (remoteBizs.length > 0) {
          const validRemote = remoteBizs.filter(
            (b) => isValidBusinessOwnerEmail(b.ownerEmail) && b.id !== 'biz-soko' && b.id !== 'biz-quickmart'
          );
          if (validRemote.length > 0) {
            setBusinesses((prev) => {
              const combined = [
                ...prev.filter(
                  (b) =>
                    b.id !== 'biz-upfront' &&
                    isValidBusinessOwnerEmail(b.ownerEmail) &&
                    b.id !== 'biz-soko' &&
                    b.id !== 'biz-quickmart' &&
                    b.ownerEmail.toLowerCase().trim() === userEmail
                ),
                ...validRemote,
              ];
              const { uniqueBusinesses } = resolveBusinessUniquenessConflicts(combined);
              return uniqueBusinesses.length > 0 ? uniqueBusinesses : validRemote;
            });

            const targetBiz = validRemote[0];
            const validRemoteIds = new Set(validRemote.map((b) => b.id));
            setActiveBusinessIdState((prev) => {
              if (!prev || prev === 'biz-upfront' || prev === 'biz-soko' || prev === 'biz-quickmart' || !validRemoteIds.has(prev)) {
                if (targetBiz) {
                  localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, targetBiz.id);
                  return targetBiz.id;
                }
              }
              return prev;
            });
          }
        }
      } catch (err) {
        console.warn('Scoped remote business load note:', err);
      }
    };

    runInitialBootSync();
    return () => {
      cancelled = true;
    };
  }, [firebaseUid, firebaseEmail, firebaseEmailVerified, isAuthTransitioning, isSuperAdmin]);

  // R2-First Web Owner Bootstrap + Strict Zero-Overlap Cursors (replaces persistent Firestore onSnapshot streams)
  // Subsequent live updates arrive via unified SSE dirtyVersion invalidation + /api/tenant/sync-pull.
  useEffect(() => {
    if (
      !isOnline ||
      isFirebaseAuthLoading ||
      !firebaseUid ||
      !auth.currentUser ||
      !activeBusinessId ||
      isDemoBusinessId(activeBusinessId) ||
      !isActiveTenantSubscriptionAuthorized
    ) {
      return;
    }

    const bootKey = `${activeBusinessId}:${sessionEpoch}`;
    if (ownerR2BootstrappedRef.current.has(bootKey)) {
      return;
    }

    let isDisposed = false;

    const runOwnerR2Bootstrap = async () => {
      try {
        const bootRes = await fetchTenantBootstrapFromServer(activeBusinessId);
        if (isDisposed || !auth.currentUser) return;

        if (bootRes.success) {
          ownerR2BootstrappedRef.current.add(bootKey);

          if (bootRes.business && bootRes.business.id === activeBusinessId) {
            const remoteBiz = bootRes.business;
            setBusinesses((prev) =>
              prev.map((b) =>
                b.id === activeBusinessId
                  ? {
                      ...b,
                      ...remoteBiz,
                      subscription: {
                        ...(b.subscription || {}),
                        ...(remoteBiz.subscription || {}),
                      },
                    }
                  : b
              )
            );
          }

          if (Array.isArray(bootRes.locations) && bootRes.locations.length > 0) {
            setAllLocations((prev) => {
              const currentTenantLocal = prev.filter((l) => l.businessId === activeBusinessId);
              const otherTenants = prev.filter((l) => l.businessId !== activeBusinessId);
              const pendingOffline = currentTenantLocal.filter((l) => l.isPendingCloudSync);
              if (pendingOffline.length > 0) {
                flushPendingDocsBatch(
                  pendingOffline.map((l) => ({
                    collectionName: 'locations' as const,
                    id: l.id,
                    data: { ...l, isPendingCloudSync: false },
                  }))
                ).catch((err) => console.warn('Auto-sync offline locations batch:', err));
              }
              const map = new Map<string, Location>();
              bootRes.locations!.forEach((r) => map.set(r.id, { ...r, isPendingCloudSync: false }));
              pendingOffline.forEach((l) => map.set(l.id, l));
              return [...Array.from(map.values()), ...otherTenants];
            });
          }

          if (Array.isArray(bootRes.categories) && bootRes.categories.length > 0) {
            lastCategoriesFetchRef.current[activeBusinessId] = Date.now();
            setAllCategories((prev) => {
              const currentTenantLocal = prev.filter((c) => c.businessId === activeBusinessId);
              const otherTenants = prev.filter((c) => c.businessId !== activeBusinessId);
              const pendingOffline = currentTenantLocal.filter((c) => c.isPendingCloudSync);
              const map = new Map<string, Category>();
              bootRes.categories!.forEach((r) => map.set(r.id, { ...r, isPendingCloudSync: false }));
              pendingOffline.forEach((c) => map.set(c.id, c));
              return [...Array.from(map.values()), ...otherTenants];
            });
          }

          if (Array.isArray(bootRes.cashiers) && bootRes.cashiers.length > 0) {
            lastStaffFetchRef.current[activeBusinessId] = Date.now();
            const pendingDeletedIds = new Set(
              outboxItemsRef.current
                .filter(
                  (e) =>
                    e.businessId === activeBusinessId &&
                    e.collectionName === 'cashiers' &&
                    e.operation === 'delete'
                )
                .map((e) => e.docId)
            );
            setAllSystemUsers((prev) => {
              const currentTenantLocal = prev.filter((u) => u.businessId === activeBusinessId);
              const otherTenants = prev.filter((u) => u.businessId !== activeBusinessId);
              const pendingOffline = currentTenantLocal.filter(
                (u) => u.isPendingCloudSync && !pendingDeletedIds.has(u.id)
              );
              const map = new Map<string, Cashier>();
              bootRes.cashiers!.forEach((r) => {
                if (!r?.id || r.businessId !== activeBusinessId || pendingDeletedIds.has(r.id)) return;
                map.set(r.id, { ...r, pin: PROTECTED_PIN_MASK, isPendingCloudSync: false });
              });
              pendingOffline.forEach((u) => map.set(u.id, u));
              return [...Array.from(map.values()), ...otherTenants];
            });
          }

          const bootProducts = Array.isArray(bootRes.products) ? bootRes.products : [];
          setInventorySource(bootRes.productsMode === 'r2_mirror' ? 'r2_mirror' : 'firestore');
          if (bootRes.mirrorUpdatedAt) {
            setR2MirrorLastSyncedAt(bootRes.mirrorUpdatedAt);
          }
          setInventoryLastFetchedAt(bootRes.mirrorUpdatedAt || new Date().toISOString());
          productsPageCursorRef.current[activeBusinessId] = {
            lastDoc: null,
            hasMore: false,
            initialized: true,
          };
          setHasMoreCloudProductsByBiz((prev) => ({
            ...prev,
            [activeBusinessId]: false,
          }));

          setAllProducts((prev) => {
            const currentTenantLocal = prev.filter((p) => p.businessId === activeBusinessId);
            const otherTenants = prev.filter((p) => p.businessId !== activeBusinessId);
            const pendingOffline = currentTenantLocal.filter((p) => p.isPendingCloudSync);
            if (pendingOffline.length > 0) {
              flushPendingDocsBatch(
                pendingOffline.map((p) => ({
                  collectionName: 'products' as const,
                  id: p.id,
                  data: { ...p, isPendingCloudSync: false },
                }))
              ).catch((err) => console.warn('Auto-sync offline products batch:', err));
            }
            const map = new Map<string, Product>();
            bootProducts.forEach((r) => map.set(r.id, { ...r, isPendingCloudSync: false }));
            pendingOffline.forEach((p) => map.set(p.id, p));
            const tenantResult =
              map.size > 0 || pendingOffline.length > 0 ? Array.from(map.values()) : currentTenantLocal;
            return [...tenantResult, ...otherTenants];
          });

          const bootTxs = Array.isArray(bootRes.transactions) ? bootRes.transactions : [];
          setAllTransactions((prev) => {
            const currentTenantLocal = prev.filter((t) => t.businessId === activeBusinessId);
            const otherTenants = prev.filter((t) => t.businessId !== activeBusinessId);
            const map = new Map<string, Transaction>();
            currentTenantLocal.forEach((t) => map.set(t.id, t));
            bootTxs.forEach((r) => map.set(r.id, { ...r, syncedToCloud: true }));

            const queuedTxOrAtomicIds = new Set(
              outboxItemsRef.current
                .filter((e) => e.collectionName === 'atomic_sales' || e.collectionName === 'transactions')
                .map((e) => e.docId)
            );
            const pendingOffline = Array.from(map.values()).filter(
              (t) => !t.syncedToCloud && !queuedTxOrAtomicIds.has(t.id)
            );
            if (pendingOffline.length > 0) {
              flushPendingDocsBatch(
                pendingOffline.map((tx) => ({
                  collectionName: 'transactions' as const,
                  id: tx.id,
                  data: { ...tx, syncedToCloud: true },
                }))
              ).catch((err) => console.warn('Auto-sync offline transactions batch:', err));
            }

            const localCutoffMs = Date.now() - LOCAL_TX_RETENTION_DAYS * 24 * 60 * 60 * 1000;
            const mergedTenantTxs = Array.from(map.values())
              .filter((tx) => {
                if (!tx.syncedToCloud) return true;
                const ts = tx.timestamp ? new Date(tx.timestamp).getTime() : NaN;
                return Number.isNaN(ts) || ts >= localCutoffMs;
              })
              .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

            return [...mergedTenantTxs, ...otherTenants];
          });

          // Strict zero-overlap cursors seeded directly from R2 snapshot & max synced timestamps
          let maxTxTs = '';
          for (const bt of bootTxs) {
            if (bt?.timestamp && bt.timestamp > maxTxTs) {
              maxTxTs = bt.timestamp;
            }
          }
          if (!maxTxTs) {
            maxTxTs = bootRes.lastChangeAt || new Date().toISOString();
          }

          let maxProdUpdatedAt = '';
          for (const bp of bootProducts) {
            if (bp?.updatedAt && bp.updatedAt > maxProdUpdatedAt) {
              maxProdUpdatedAt = bp.updatedAt;
            }
          }
          const productSince =
            bootRes.mirrorUpdatedAt || maxProdUpdatedAt || bootRes.lastChangeAt || new Date().toISOString();

          staffSyncCursorRef.current[activeBusinessId] = {
            txSince: maxTxTs,
            productSince,
            ...(bootRes.mirrorUpdatedAt ? { mirrorUpdatedAt: bootRes.mirrorUpdatedAt } : {}),
          };
          txDeltaCursorRef.current[activeBusinessId] = maxTxTs;
          void setTerminalMeta(`txDeltaCursor:${activeBusinessId}`, maxTxTs).catch(() => {});

          if (typeof bootRes.dirtyVersion === 'number' && bootRes.dirtyVersion > 0) {
            staffDirtyVersionRef.current[activeBusinessId] = bootRes.dirtyVersion;
            void setTerminalMeta(`staffDirtyVersion:${activeBusinessId}`, bootRes.dirtyVersion).catch(() => {});
          }
          if (bootRes.lastChangeAt) {
            tenantLastChangeAtRef.current[activeBusinessId] = bootRes.lastChangeAt;
          }
          return;
        }

        // Fallback if server bootstrap failed (offline / transient error)
        ownerR2BootstrappedRef.current.add(bootKey);
        void refreshTenantCategories(false).catch(() => {});
        void refreshTenantStaff(false).catch(() => {});
        const r2Products = await hydrateFromR2MirrorFallback(activeBusinessId);
        if (isDisposed || !auth.currentUser) return;
        if (r2Products.length === 0 && !isFirestoreQuotaCooldownActive()) {
          const pageRes = await getTenantProductsPageFromFirestore(activeBusinessId, {
            pageSize: PRODUCT_PAGE_SIZE,
          }).catch(() => null);
          if (!isDisposed && pageRes) {
            productsPageCursorRef.current[activeBusinessId] = {
              lastDoc: pageRes.lastDoc,
              hasMore: pageRes.hasMore,
              initialized: true,
            };
            setHasMoreCloudProductsByBiz((prev) => ({
              ...prev,
              [activeBusinessId]: pageRes.hasMore,
            }));
            if (pageRes.products.length > 0) {
              setInventorySource('firestore');
              mergeCloudProductsIntoTenantCache(activeBusinessId, pageRes.products);
              setInventoryLastFetchedAt(new Date().toISOString());
            }
          }
        }
      } catch (bootErr) {
        console.warn('Owner R2 bootstrap fallback notice:', bootErr);
      }
    };

    void runOwnerR2Bootstrap();

    return () => {
      isDisposed = true;
    };
  }, [
    activeBusinessId,
    sessionEpoch,
    isOnline,
    isFirebaseAuthLoading,
    firebaseUid,
    isActiveTenantSubscriptionAuthorized,
    refreshTenantCategories,
    refreshTenantStaff,
    hydrateFromR2MirrorFallback,
    mergeCloudProductsIntoTenantCache,
  ]);

  const seedTenantDataToFirestoreAction = async () => {
    if (!auth.currentUser) {
      showToast('Authentication required: Sign in with Google to sync Firestore collections.', 'info');
      return;
    }
    try {
      const res = await seedInitialTenantDataToFirestore({
        businesses,
        products: allProducts,
        categories: allCategories,
        locations: allLocations,
        cashiers: allSystemUsers,
        transactions: allTransactions,
      });
      if (res.seeded) {
        showToast('Initial tenant datasets committed to Firestore with Row-Level Security!', 'success');
      } else {
        showToast('Firestore collections already established and synced.', 'info');
      }
    } catch (err: any) {
      console.warn('Manual seed failed:', err);
      showToast('Firestore seeding failed: check permissions or network.', 'error');
    }
  };

  // 14. Authentication Operations (Google OAuth & Credentials)
  const loginWithFirebaseGoogle = (customStoreName?: string): Promise<boolean> =>
    runSerializedAuthOp(async () => {
      const hadPriorUser = Boolean(currentUserRef.current);
      const cachedBusinessesSnapshot = [...businesses];
      activeManualLoginRef.current = true;
      setIsTerminalDbActivated(true);
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        setIsFirebaseAuthLoading(true);
        const loginEpoch = authTransitionEpochRef.current;

        // Open Google account selector BEFORE wiping the existing session so popup cancellation preserves active state
        const popupPromise = signInWithPopup(auth, googleProvider);
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () =>
              reject(
                new Error(
                  'Google authorization popup timed out. Please allow popups or use Email & Password.'
                )
              ),
            20000
          );
        });
        const userCredential = await Promise.race([popupPromise, timeoutPromise]);
        if (timeoutId) clearTimeout(timeoutId);
        const firebaseUser = userCredential.user;

        if (!firebaseUser || !firebaseUser.email) {
          throw new Error('No user data returned from Google Authentication.');
        }
        if (authTransitionEpochRef.current !== loginEpoch) {
          return false;
        }

        // Now reset any stale tenant/staff state without signing out the newly authorized Firebase session
        await resetClientSessionStateRef.current({
          signOutFirebase: false,
          markLoggedOut: false,
          preservePendingCheckout: !hadPriorUser,
        });
        localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
        const postResetEpoch = authTransitionEpochRef.current;

        const idToken = await firebaseUser.getIdToken().catch(() => '');
        const tokenResult = await firebaseUser.getIdTokenResult().catch(() => null);
        const expirationTime = tokenResult?.expirationTime
          ? new Date(tokenResult.expirationTime).getTime()
          : Date.now() + 3600 * 1000;

        const normalizedEmail = firebaseUser.email.toLowerCase().trim();
        const serverRole = await verifySuperAdminSessionWithServer(firebaseUser, true);
        const isSuperAdminEmail = serverRole.isSuperAdmin;

        const { winner: matchedBiz, isExistingAccount } = await prioritizeAccountAndPurgeConflicts(
          normalizedEmail,
          firebaseUser.displayName || undefined,
          customStoreName,
          { ignoreCachedBusinesses: true, cachedBusinesses: cachedBusinessesSnapshot }
        );
        if (authTransitionEpochRef.current !== postResetEpoch) {
          return false;
        }

        const targetBizId = isSuperAdminEmail ? 'biz-upfront' : matchedBiz.id;
        const role: UserRole = isSuperAdminEmail
          ? 'super_admin'
          : matchedBiz
          ? 'business_owner'
          : 'manager';

        const authUser: AuthUser = {
          id: firebaseUser.uid,
          firebaseUid: firebaseUser.uid,
          email: firebaseUser.email,
          name: firebaseUser.displayName || (isSuperAdminEmail ? 'Platform Support' : 'Google User'),
          initials: (
            firebaseUser.displayName || (isSuperAdminEmail ? 'PS' : firebaseUser.email.substring(0, 2))
          )
            .substring(0, 2)
            .toUpperCase(),
          avatarUrl: firebaseUser.photoURL || undefined,
          authProvider: 'firebase',
          role,
          businessId: targetBizId,
          businessName:
            matchedBiz?.name || (isSuperAdminEmail ? 'Upfront Retail Solutions' : 'Business Account'),
          createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
          idToken,
          tokenExpiresAt: expirationTime,
          sessionStatus: 'verified',
        };

        const capturedAttr = isSuperAdminEmail ? null : getCapturedReferralAttribution();
        let cloudUserProfile: UserProfileDoc | null = null;
        if (isOnlineRef.current) {
          const profilePayload = {
            uid: firebaseUser.uid,
            email: firebaseUser.email,
            role,
            businessId: targetBizId,
            displayName: firebaseUser.displayName || '',
            ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
            ...(capturedAttr?.code ? { referredByCode: capturedAttr.code } : {}),
            ...(capturedAttr ? { referredAt: new Date().toISOString() } : {}),
          };
          const [savedProfile, fetchedProfile] = await Promise.all([
            withTimeout(saveUserProfileToFirestore(profilePayload), 6500, false),
            withTimeout(getUserProfileFromFirestore(firebaseUser.uid), 3500, null),
          ]);
          cloudUserProfile = fetchedProfile;
          if (!savedProfile) {
            await withTimeout(saveUserProfileToFirestore(profilePayload), 6500, false);
          }
        }
        const hydratedCustomUrl =
          cloudUserProfile?.avatarUrl && isCdnHttpsUrl(cloudUserProfile.avatarUrl)
            ? cloudUserProfile.avatarUrl
            : '';
        const hydratedDisplayName = cloudUserProfile?.displayName
          ? sanitizeDisplayName(cloudUserProfile.displayName)
          : undefined;
        const hydratedAuthUser: AuthUser = {
          ...authUser,
          ...(hydratedDisplayName ? { displayName: hydratedDisplayName } : {}),
          ...(cloudUserProfile?.avatarColor
            ? { avatarColor: normalizeAvatarColorClass(cloudUserProfile.avatarColor) }
            : { avatarColor: isSuperAdminEmail ? 'bg-slate-800' : DEFAULT_AVATAR_COLOR }),
          avatarUrl: hydratedCustomUrl || firebaseUser.photoURL || undefined,
          ...(hydratedCustomUrl && cloudUserProfile?.avatarR2Key
            ? { avatarR2Key: cloudUserProfile.avatarR2Key }
            : {}),
          initials: deriveInitials(hydratedDisplayName || authUser.name, authUser.initials),
        };
        void finalizeReferralAttribution({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          name: firebaseUser.displayName || undefined,
          businessId: targetBizId,
          businessName: matchedBiz?.name,
          planId: matchedBiz?.plan,
          idToken,
          isSuperAdminEmail,
        });

        if (!isDemoBusinessId(targetBizId)) {
          const persistedShifts = await getPersistedShiftsForBusiness<ShiftSession>(targetBizId).catch(() => []);
          if (persistedShifts.length > 0) {
            setAllShifts(persistedShifts);
          }
          hydratedShiftsBizIdRef.current = targetBizId;
        } else {
          hydratedShiftsBizIdRef.current = null;
        }
        isIdbHydratedRef.current = true;
        setIsForeignOutboxDismissed(false);
        setFirebaseUser(firebaseUser);
        setFirebaseEmailVerifiedState(Boolean(firebaseUser.emailVerified));
        setCurrentUser(hydratedAuthUser);
        setActiveBusinessIdState(targetBizId);
        localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, targetBizId);
        setSessionEpoch((prev) => prev + 1);
        setIsFirebaseAuthLoading(false);

        soundFx.playSuccess();
        if (customStoreName && isExistingAccount) {
          showToast(
            `Account already exists: This Google account is already registered to "${matchedBiz.name}". You have been logged into your shop.`,
            'info'
          );
        } else if (isExistingAccount) {
          showToast(
            `Welcome back, ${authUser.name}! Logged into ${matchedBiz.name}`,
            'success'
          );
        } else {
          if (!isSuperAdminEmail) {
            trackPlatformEvent('signup_complete', {
              businessId: matchedBiz.id,
              businessName: matchedBiz.name,
              planId: matchedBiz.plan,
              dedupeKey: `signup-${matchedBiz.id}`,
              dedupeTtlMs: 3600_000,
            });
          }
          showToast(
            `Welcome to SokoPoS! Your shop "${matchedBiz.name}" has been created.`,
            'success'
          );
        }
        return true;
      } catch (error: any) {
        if (timeoutId) clearTimeout(timeoutId);
        setIsFirebaseAuthLoading(false);
        const errorCode = error?.code || '';

        if (errorCode === 'auth/popup-closed-by-user') {
          console.info('Google sign-in popup closed by user.');
          showToast('Sign-in cancelled. Click Continue with Google to try again.', 'info');
          return false;
        }

        soundFx.playError();
        console.warn('Firebase Google popup sign-in notice:', error?.message || error);

        if (errorCode === 'auth/unauthorized-domain') {
          showToast(
            'Preview Domain Restricted: This Cloud Run domain is not on Firebase Authorized Domains. Use Email & Password login.',
            'info'
          );
        } else if (errorCode === 'auth/popup-blocked' || errorCode === 'auth/cancelled-popup-request') {
          showToast(
            'Popup was blocked by your browser. Please allow popups or sign in with Email & Password.',
            'info'
          );
        } else {
          showToast(
            error?.message ? `Firebase OAuth Error: ${error.message}` : 'Google OAuth Sign-In failed.',
            'error'
          );
        }
        return false;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
        activeManualLoginRef.current = false;
      }
    });

  const loginWithFirebaseEmailPassword = (
    emailInput: string,
    passwordInput: string,
    isSignUpMode: boolean = false,
    customStoreName?: string,
    verifiedOtpGrantToken?: string
  ): Promise<{ success: boolean; requiresVerification?: boolean; email?: string; error?: string }> =>
    runSerializedAuthOp(async () => {
      const email = emailInput.trim().toLowerCase();
      const password = passwordInput.trim();

      if (!email || !password) {
        return { success: false, error: 'Please enter both an email address and a password.' };
      }

      if (password.length < 6) {
        return { success: false, error: 'Password must be at least 6 characters long.' };
      }

      let otpGrantVerified = false;
      if (!isSignUpMode && isOnlineRef.current) {
        const otpCaps = await fetchEmailOtpCapabilities().catch(() => null);
        if (otpCaps?.mandatoryEmailPasswordOtp) {
          if (!otpCaps.emailProviderConfigured) {
            return {
              success: false,
              error:
                'Mandatory 6-digit email verification is required for password logins, but email delivery is not configured on this server. Sign-in is blocked until Platform Support configures email delivery.',
            };
          }
          if (!verifiedOtpGrantToken) {
            return {
              success: false,
              error: '6-digit email verification is required before completing sign-in.',
            };
          }
          const grantCheck = await verifyPasswordOtpGrant(email, verifiedOtpGrantToken);
          if (!grantCheck.valid) {
            return {
              success: false,
              error:
                grantCheck.error ||
                'Your 6-digit verification session expired. Please request a fresh code.',
            };
          }
          otpGrantVerified = true;
        }
      }

      const hadPriorUser = Boolean(currentUserRef.current);
      const cachedBusinessesSnapshot = [...businesses];
      const cachedProductsSnapshot = [...allProducts];
      const cachedCategoriesSnapshot = [...allCategories];
      const cachedLocationsSnapshot = [...allLocations];
      const cachedUsersSnapshot = [...allSystemUsers];
      const cachedCustomersSnapshot = [...allCustomers];
      const cachedSuppliersSnapshot = [...allSuppliers];
      const cachedTransactionsSnapshot = [...allTransactions];
      const cachedShiftsSnapshot = [...allShifts];

      activeManualLoginRef.current = true;
      setIsTerminalDbActivated(true);
      try {
        setIsFirebaseAuthLoading(true);
        const initialEpoch = authTransitionEpochRef.current;

        let userCredential;
        let isNewlyCreated = false;

        if (isSignUpMode) {
          try {
            userCredential = await createUserWithEmailAndPassword(auth, email, password);
            isNewlyCreated = true;
          } catch (err: any) {
            if (err?.code === 'auth/email-already-in-use') {
              userCredential = await signInWithEmailAndPassword(auth, email, password);
            } else {
              throw err;
            }
          }
        } else {
          userCredential = await signInWithEmailAndPassword(auth, email, password);
        }

        const firebaseUser = userCredential.user;
        if (!firebaseUser || !firebaseUser.email) {
          throw new Error('No user account data returned from Firebase.');
        }
        if (authTransitionEpochRef.current !== initialEpoch) {
          return { success: false, error: 'Authentication was superseded by a newer login request.' };
        }

        const preTokenResult = await firebaseUser.getIdTokenResult().catch(() => null);
        const normalizedEmail = firebaseUser.email.toLowerCase().trim();

        // Now clear stale tenant/staff state without signing out the newly verified Firebase user
        await resetClientSessionStateRef.current({
          signOutFirebase: false,
          markLoggedOut: false,
          preservePendingCheckout: !hadPriorUser,
          preserveOtpSessionForEmail: otpGrantVerified ? normalizedEmail : undefined,
        });
        if (otpGrantVerified) {
          markPasswordOtpSessionVerified(normalizedEmail, {
            uid: firebaseUser.uid,
            authTime: preTokenResult?.authTime,
          });
        }
        localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
        const loginEpoch = authTransitionEpochRef.current;

        const serverRole = await verifySuperAdminSessionWithServer(firebaseUser, true);
        const isSuperAdminEmail = serverRole.isSuperAdmin;

        // Enforce Email Verification Gate for Email/Password accounts (including super-admin unless canonical UID)
        if (!firebaseUser.emailVerified && !isSuperAdminEmail) {
          if (customStoreName) {
            sessionStorage.setItem('sokopos_pending_store_name', customStoreName);
          }
          const pendingAttr = isSuperAdminEmail ? null : getCapturedReferralAttribution();
          if (pendingAttr) {
            const unverifiedToken = await firebaseUser.getIdToken().catch(() => undefined);
            void claimPendingReferral(
              {
                identifier: pendingAttr.identifier,
                code: pendingAttr.code,
                affiliateId: pendingAttr.affiliateId,
                capturedAt: pendingAttr.capturedAt,
              },
              unverifiedToken
            );
          }
          if (isNewlyCreated) {
            try {
              await sendEmailVerification(firebaseUser);
            } catch (verifyErr) {
              console.warn('Initial sendEmailVerification notice:', verifyErr);
            }
          }
          setPendingVerificationEmail(firebaseUser.email);
          setIsFirebaseAuthLoading(false);
          return {
            success: false,
            requiresVerification: true,
            email: firebaseUser.email,
          };
        }

        setPendingVerificationEmail(null);
        if (sessionStorage.getItem('sokopos_pending_store_name')) {
          sessionStorage.removeItem('sokopos_pending_store_name');
        }

        let tokenResult = await firebaseUser.getIdTokenResult().catch(() => null);
        let idToken = tokenResult?.token || '';
        if (
          isOnlineRef.current &&
          firebaseUser.emailVerified &&
          tokenResult?.claims?.email_verified !== true
        ) {
          try {
            idToken = await withTimeout(firebaseUser.getIdToken(true), 4500, idToken);
            tokenResult =
              (await firebaseUser.getIdTokenResult().catch(() => tokenResult)) || tokenResult;
          } catch {
            // Retain cached token on transient stall
          }
        }
        if (otpGrantVerified && tokenResult?.authTime) {
          markPasswordOtpSessionVerified(normalizedEmail, {
            uid: firebaseUser.uid,
            authTime: tokenResult.authTime,
          });
        }

        const { winner: matchedBiz, isExistingAccount } = await prioritizeAccountAndPurgeConflicts(
          normalizedEmail,
          firebaseUser.displayName || undefined,
          customStoreName,
          { ignoreCachedBusinesses: true, cachedBusinesses: cachedBusinessesSnapshot }
        );
        if (authTransitionEpochRef.current !== loginEpoch) {
          return { success: false, error: 'Authentication was superseded by a newer login request.' };
        }

        const targetBizId = isSuperAdminEmail ? 'biz-upfront' : matchedBiz.id;
        const role: UserRole = isSuperAdminEmail
          ? 'super_admin'
          : matchedBiz
          ? 'business_owner'
          : 'manager';

        if (!idToken) {
          idToken = await firebaseUser.getIdToken().catch(() => '');
        }
        const expirationTime = tokenResult?.expirationTime
          ? new Date(tokenResult.expirationTime).getTime()
          : Date.now() + 3600 * 1000;

        const authUser: AuthUser = {
          id: firebaseUser.uid,
          firebaseUid: firebaseUser.uid,
          email: firebaseUser.email,
          name:
            firebaseUser.displayName ||
            (isSuperAdminEmail ? 'Platform Support' : firebaseUser.email.split('@')[0]),
          initials: (
            firebaseUser.displayName ||
            (isSuperAdminEmail ? 'PS' : firebaseUser.email.substring(0, 2))
          )
            .substring(0, 2)
            .toUpperCase(),
          avatarUrl: firebaseUser.photoURL || undefined,
          authProvider: 'firebase',
          role,
          businessId: targetBizId,
          businessName:
            matchedBiz?.name || (isSuperAdminEmail ? 'Upfront Retail Solutions' : 'Business Account'),
          createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
          idToken,
          tokenExpiresAt: expirationTime,
          sessionStatus: 'verified',
        };

        const capturedAttr = isSuperAdminEmail ? null : getCapturedReferralAttribution();
        let cloudUserProfile: UserProfileDoc | null = null;
        if (isOnlineRef.current) {
          const profilePayload = {
            uid: firebaseUser.uid,
            email: firebaseUser.email,
            role,
            businessId: targetBizId,
            displayName: firebaseUser.displayName || '',
            ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
            ...(capturedAttr?.code ? { referredByCode: capturedAttr.code } : {}),
            ...(capturedAttr ? { referredAt: new Date().toISOString() } : {}),
          };
          const [savedProfile, fetchedProfile] = await Promise.all([
            withTimeout(saveUserProfileToFirestore(profilePayload), 6500, false),
            withTimeout(getUserProfileFromFirestore(firebaseUser.uid), 3500, null),
          ]);
          cloudUserProfile = fetchedProfile;
          if (!savedProfile) {
            await withTimeout(saveUserProfileToFirestore(profilePayload), 6500, false);
          }
        }
        const hydratedCustomUrl =
          cloudUserProfile?.avatarUrl && isCdnHttpsUrl(cloudUserProfile.avatarUrl)
            ? cloudUserProfile.avatarUrl
            : '';
        const hydratedDisplayName = cloudUserProfile?.displayName
          ? sanitizeDisplayName(cloudUserProfile.displayName)
          : undefined;
        const hydratedAuthUser: AuthUser = {
          ...authUser,
          ...(hydratedDisplayName ? { displayName: hydratedDisplayName } : {}),
          ...(cloudUserProfile?.avatarColor
            ? { avatarColor: normalizeAvatarColorClass(cloudUserProfile.avatarColor) }
            : { avatarColor: isSuperAdminEmail ? 'bg-slate-800' : DEFAULT_AVATAR_COLOR }),
          avatarUrl: hydratedCustomUrl || firebaseUser.photoURL || undefined,
          ...(hydratedCustomUrl && cloudUserProfile?.avatarR2Key
            ? { avatarR2Key: cloudUserProfile.avatarR2Key }
            : {}),
          initials: deriveInitials(hydratedDisplayName || authUser.name, authUser.initials),
        };
        void finalizeReferralAttribution({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          name: firebaseUser.displayName || undefined,
          businessId: targetBizId,
          businessName: matchedBiz?.name,
          planId: matchedBiz?.plan,
          idToken,
          isSuperAdminEmail,
        });

        if (!isDemoBusinessId(targetBizId)) {
          const persistedShifts = await getPersistedShiftsForBusiness<ShiftSession>(targetBizId).catch(() => []);
          if (persistedShifts.length > 0) {
            setAllShifts(persistedShifts);
          }
          hydratedShiftsBizIdRef.current = targetBizId;
        } else {
          hydratedShiftsBizIdRef.current = null;
        }
        isIdbHydratedRef.current = true;
        setIsForeignOutboxDismissed(false);
        setFirebaseUser(firebaseUser);
        setFirebaseEmailVerifiedState(Boolean(firebaseUser.emailVerified));
        setCurrentUser(hydratedAuthUser);
        setActiveBusinessIdState(targetBizId);
        localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, targetBizId);
        setSessionEpoch((prev) => prev + 1);
        setIsFirebaseAuthLoading(false);

        // Store salted PBKDF2 offline password verifier after verified online authentication
        void saveOfflineOwnerVerifier(normalizedEmail, password);

        soundFx.playSuccess();
        if (customStoreName && isExistingAccount) {
          showToast(`Account found: Logged into "${matchedBiz.name}".`, 'info');
        } else if (isExistingAccount) {
          showToast(`Welcome back! Logged into ${matchedBiz.name}`, 'success');
        } else {
          if (!isSuperAdminEmail) {
            trackPlatformEvent('signup_complete', {
              businessId: matchedBiz.id,
              businessName: matchedBiz.name,
              planId: matchedBiz.plan,
              dedupeKey: `signup-${matchedBiz.id}`,
              dedupeTtlMs: 3600_000,
            });
          }
          showToast(`Welcome to SokoPoS! Shop "${matchedBiz.name}" is ready.`, 'success');
        }

        return { success: true };
      } catch (err: any) {
        setIsFirebaseAuthLoading(false);
        console.warn('Email/Password Auth notice:', err);

        let errorMessage = 'Authentication failed. Please check your email and password.';
        if (err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential') {
          errorMessage = 'Incorrect password or email. Please check your credentials and try again.';
        } else if (err?.code === 'auth/user-not-found') {
          errorMessage =
            'No user account found. Create an account under "Add new shop" or check your email.';
        } else if (err?.code === 'auth/invalid-email') {
          errorMessage = 'Please enter a valid email address.';
        } else if (err?.code === 'auth/weak-password') {
          errorMessage = 'Password must be at least 6 characters long.';
        } else if (err?.code === 'auth/email-already-in-use') {
          errorMessage =
            'An account with this email already exists. Please sign in with your password.';
        } else if (err?.code === 'auth/too-many-requests') {
          errorMessage =
            'Too many failed attempts. Please wait a moment or reset your password.';
        } else if (err?.message) {
          errorMessage = err.message;
        }

        // Offline-only fallback verified against locally stored PBKDF2 owner digest without destroying cached shop data
        if (err?.code === 'auth/network-request-failed' && !isSignUpMode) {
          const offlineCheck = await verifyOfflineOwnerPassword(email, password);
          if (offlineCheck.ok) {
            const matchedOfflineBiz = cachedBusinessesSnapshot.find(
              (b) => b.ownerEmail && b.ownerEmail.toLowerCase().trim() === email
            );
            const targetOfflineBizId =
              isVerifiedSuperAdminEmail(email)
                ? 'biz-upfront'
                : matchedOfflineBiz?.id || getStableBusinessIdForEmail(email);

            const localOk = loginWithGoogle(email, email.split('@')[0], customStoreName, {
              cachedBusinesses: cachedBusinessesSnapshot,
            });
            if (localOk) {
              // Restore tenant-scoped offline data from pre-login snapshot so shop inventory/transactions/shifts remain available offline
              const scopedProd = cachedProductsSnapshot.filter((p) => p.businessId === targetOfflineBizId);
              const scopedCat = cachedCategoriesSnapshot.filter((c) => c.businessId === targetOfflineBizId);
              const scopedLoc = cachedLocationsSnapshot.filter((l) => l.businessId === targetOfflineBizId);
              const scopedUsr = cachedUsersSnapshot.filter((u) => u.businessId === targetOfflineBizId);
              const scopedCus = cachedCustomersSnapshot.filter((c) => c.businessId === targetOfflineBizId);
              const scopedSup = cachedSuppliersSnapshot.filter((s) => s.businessId === targetOfflineBizId);
              const scopedTxs = cachedTransactionsSnapshot.filter((t) => t.businessId === targetOfflineBizId);
              const scopedShifts = cachedShiftsSnapshot.filter((s) => s.businessId === targetOfflineBizId);
              if (scopedProd.length > 0) setAllProducts(scopedProd);
              if (scopedCat.length > 0) setAllCategories(scopedCat);
              if (scopedLoc.length > 0) setAllLocations(scopedLoc);
              if (scopedUsr.length > 0) setAllSystemUsers(scopedUsr);
              if (scopedCus.length > 0) setAllCustomers(scopedCus);
              if (scopedSup.length > 0) setAllSuppliers(scopedSup);
              if (scopedTxs.length > 0) setAllTransactions(scopedTxs);
              if (scopedShifts.length > 0) setAllShifts(scopedShifts);

              soundFx.playSuccess();
              return { success: true };
            }
          } else {
            return {
              success: false,
              error:
                offlineCheck.error ||
                'Offline login unavailable: connect to the internet once to verify your owner password on this terminal.',
            };
          }
        }

        return { success: false, error: errorMessage };
      } finally {
        activeManualLoginRef.current = false;
      }
    });

  const loginWithFirebaseEmailOtp = (
    customToken: string
  ): Promise<{ success: boolean; error?: string }> =>
    runSerializedAuthOp(async () => {
      const cleanToken = String(customToken || '').trim();
      if (!cleanToken) {
        return { success: false, error: 'Missing Firebase custom session token.' };
      }

      const hadPriorUser = Boolean(currentUserRef.current);
      const cachedBusinessesSnapshot = [...businesses];
      activeManualLoginRef.current = true;
      setIsTerminalDbActivated(true);
      try {
        setIsFirebaseAuthLoading(true);
        const initialEpoch = authTransitionEpochRef.current;

        const userCredential = await signInWithCustomToken(auth, cleanToken);
        let firebaseUser = userCredential.user;
        if (firebaseUser) {
          await firebaseUser.reload().catch(() => {});
          firebaseUser = auth.currentUser || firebaseUser;
        }
        if (!firebaseUser || !firebaseUser.email) {
          throw new Error('No email profile returned from Firebase Custom Token session.');
        }
        if (authTransitionEpochRef.current !== initialEpoch) {
          return { success: false, error: 'Authentication was superseded by a newer login request.' };
        }

        await resetClientSessionStateRef.current({
          signOutFirebase: false,
          markLoggedOut: false,
          preservePendingCheckout: !hadPriorUser,
        });
        localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
        const loginEpoch = authTransitionEpochRef.current;

        const normalizedEmail = firebaseUser.email.toLowerCase().trim();
        const serverRole = await verifySuperAdminSessionWithServer(firebaseUser, true);
        const isSuperAdminEmail = serverRole.isSuperAdmin;

        setPendingVerificationEmail(null);
        if (sessionStorage.getItem('sokopos_pending_store_name')) {
          sessionStorage.removeItem('sokopos_pending_store_name');
        }

        const { winner: matchedBiz, isExistingAccount } = await prioritizeAccountAndPurgeConflicts(
          normalizedEmail,
          firebaseUser.displayName || undefined,
          undefined,
          { ignoreCachedBusinesses: true, cachedBusinesses: cachedBusinessesSnapshot }
        );
        if (authTransitionEpochRef.current !== loginEpoch) {
          return { success: false, error: 'Authentication was superseded by a newer login request.' };
        }

        const targetBizId = isSuperAdminEmail ? 'biz-upfront' : matchedBiz.id;
        const role: UserRole = isSuperAdminEmail
          ? 'super_admin'
          : matchedBiz
          ? 'business_owner'
          : 'manager';

        const idToken = isOnlineRef.current
          ? await withTimeout(firebaseUser.getIdToken(true), 4000, '')
          : await firebaseUser.getIdToken().catch(() => '');
        const tokenResult = await firebaseUser.getIdTokenResult().catch(() => null);
        const expirationTime = tokenResult?.expirationTime
          ? new Date(tokenResult.expirationTime).getTime()
          : Date.now() + 3600 * 1000;

        const authUser: AuthUser = {
          id: firebaseUser.uid,
          firebaseUid: firebaseUser.uid,
          email: firebaseUser.email,
          name:
            firebaseUser.displayName ||
            (isSuperAdminEmail ? 'Platform Support' : firebaseUser.email.split('@')[0]),
          initials: (
            firebaseUser.displayName || (isSuperAdminEmail ? 'PS' : firebaseUser.email.substring(0, 2))
          )
            .substring(0, 2)
            .toUpperCase(),
          avatarUrl: firebaseUser.photoURL || undefined,
          authProvider: 'firebase',
          role,
          businessId: targetBizId,
          businessName:
            matchedBiz?.name || (isSuperAdminEmail ? 'Upfront Retail Solutions' : 'Business Account'),
          createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
          idToken,
          tokenExpiresAt: expirationTime,
          sessionStatus: 'verified',
        };

        const capturedAttr = isSuperAdminEmail ? null : getCapturedReferralAttribution();
        let cloudUserProfile: UserProfileDoc | null = null;
        if (isOnlineRef.current) {
          const [, fetchedProfile] = await Promise.all([
            withTimeout(
              saveUserProfileToFirestore({
                uid: firebaseUser.uid,
                email: firebaseUser.email,
                role,
                businessId: targetBizId,
                displayName: firebaseUser.displayName || '',
                ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
                ...(capturedAttr?.code ? { referredByCode: capturedAttr.code } : {}),
                ...(capturedAttr ? { referredAt: new Date().toISOString() } : {}),
              }),
              3500,
              false
            ),
            withTimeout(getUserProfileFromFirestore(firebaseUser.uid), 3500, null),
          ]);
          cloudUserProfile = fetchedProfile;
        }
        const hydratedCustomUrl =
          cloudUserProfile?.avatarUrl && isCdnHttpsUrl(cloudUserProfile.avatarUrl)
            ? cloudUserProfile.avatarUrl
            : '';
        const hydratedDisplayName = cloudUserProfile?.displayName
          ? sanitizeDisplayName(cloudUserProfile.displayName)
          : undefined;
        const hydratedAuthUser: AuthUser = {
          ...authUser,
          ...(hydratedDisplayName ? { displayName: hydratedDisplayName } : {}),
          ...(cloudUserProfile?.avatarColor
            ? { avatarColor: normalizeAvatarColorClass(cloudUserProfile.avatarColor) }
            : { avatarColor: isSuperAdminEmail ? 'bg-slate-800' : DEFAULT_AVATAR_COLOR }),
          avatarUrl: hydratedCustomUrl || firebaseUser.photoURL || undefined,
          ...(hydratedCustomUrl && cloudUserProfile?.avatarR2Key
            ? { avatarR2Key: cloudUserProfile.avatarR2Key }
            : {}),
          initials: deriveInitials(hydratedDisplayName || authUser.name, authUser.initials),
        };
        void finalizeReferralAttribution({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          name: firebaseUser.displayName || undefined,
          businessId: targetBizId,
          businessName: matchedBiz?.name,
          planId: matchedBiz?.plan,
          idToken,
          isSuperAdminEmail,
        });

        if (!isDemoBusinessId(targetBizId)) {
          const persistedShifts = await getPersistedShiftsForBusiness<ShiftSession>(targetBizId).catch(() => []);
          if (persistedShifts.length > 0) {
            setAllShifts(persistedShifts);
          }
          hydratedShiftsBizIdRef.current = targetBizId;
        } else {
          hydratedShiftsBizIdRef.current = null;
        }
        isIdbHydratedRef.current = true;
        setIsForeignOutboxDismissed(false);
        setFirebaseUser(firebaseUser);
        setFirebaseEmailVerifiedState(Boolean(firebaseUser.emailVerified));
        setCurrentUser(hydratedAuthUser);
        setActiveBusinessIdState(targetBizId);
        localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, targetBizId);
        setSessionEpoch((prev) => prev + 1);
        setIsFirebaseAuthLoading(false);

        soundFx.playSuccess();
        if (isExistingAccount) {
          showToast(`Welcome back! Logged into ${matchedBiz.name}`, 'success');
        } else {
          if (!isSuperAdminEmail) {
            trackPlatformEvent('signup_complete', {
              businessId: matchedBiz.id,
              businessName: matchedBiz.name,
              planId: matchedBiz.plan,
              dedupeKey: `signup-${matchedBiz.id}`,
              dedupeTtlMs: 3600_000,
            });
          }
          showToast(`Welcome to SokoPoS! Shop "${matchedBiz.name}" is ready.`, 'success');
        }

        return { success: true };
      } catch (err: any) {
        setIsFirebaseAuthLoading(false);
        console.warn('Passwordless Email OTP session error:', err);
        let errorMessage = 'Failed to establish Firebase session from verified OTP.';
        if (err?.code === 'auth/invalid-custom-token' || err?.code === 'auth/custom-token-mismatch') {
          errorMessage =
            'Session token mismatch or invalid signature. Please verify service account configuration.';
        } else if (err?.message) {
          errorMessage = err.message;
        }
        return { success: false, error: errorMessage };
      } finally {
        activeManualLoginRef.current = false;
      }
    });

  const sendPasswordResetEmailAction = async (
    emailInput: string
  ): Promise<{ success: boolean; message?: string; error?: string }> => {
    const email = emailInput.trim().toLowerCase();
    if (!email) {
      return { success: false, error: 'Please enter your account email address.' };
    }
    try {
      await sendPasswordResetEmail(auth, email);
      return {
        success: true,
        message: `Password reset instructions have been dispatched to ${email}. Please check your inbox or spam folder.`,
      };
    } catch (err: any) {
      console.warn('Password reset note:', err);
      let errorMessage = 'Failed to send password reset email. Please verify the email address.';
      if (err?.code === 'auth/user-not-found') {
        errorMessage = 'No SokoPoS account found with this email address.';
      } else if (err?.code === 'auth/invalid-email') {
        errorMessage = 'Please enter a valid email address.';
      } else if (err?.message) {
        errorMessage = err.message;
      }
      return { success: false, error: errorMessage };
    }
  };

  const resendVerificationEmail = async (): Promise<{ success: boolean; message?: string; error?: string }> => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      return { success: false, error: 'No active sign-up session found. Please sign in again.' };
    }
    try {
      await sendEmailVerification(fbUser);
      return {
        success: true,
        message: `Verification link sent to ${fbUser.email}. Please check your inbox and spam folder.`,
      };
    } catch (err: any) {
      console.warn('Resend verification email error:', err);
      if (err?.code === 'auth/too-many-requests') {
        return {
          success: false,
          error: 'A verification email was recently sent. Please wait a minute before requesting another.',
        };
      }
      return {
        success: false,
        error: err?.message || 'Failed to resend verification email.',
      };
    }
  };

  const checkEmailVerificationStatus = async (): Promise<{ verified: boolean; error?: string }> => {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.email) {
      return { verified: false, error: 'Session expired. Please sign in again.' };
    }
    try {
      await fbUser.reload();
      const refreshedUser = auth.currentUser;
      if (!refreshedUser || !refreshedUser.emailVerified) {
        return {
          verified: false,
          error: 'Email not verified yet. Please click the verification link in your inbox first.',
        };
      }

      // Force token refresh so request.auth.token.email_verified == true in Firestore rules
      const idToken = await refreshedUser.getIdToken(true);
      const tokenResult = await refreshedUser.getIdTokenResult();
      const expirationTime = new Date(tokenResult.expirationTime).getTime();

      setFirebaseUser(refreshedUser);
      setFirebaseEmailVerifiedState(true);

      const normalizedEmail = refreshedUser.email!.toLowerCase().trim();
      markPasswordOtpSessionVerified(normalizedEmail, {
        uid: refreshedUser.uid,
        authTime: tokenResult?.authTime,
      });
      const serverRole = await verifySuperAdminSessionWithServer(refreshedUser, true);
      const isSuperAdminEmail = serverRole.isSuperAdmin;
      const pendingStoreName = sessionStorage.getItem('sokopos_pending_store_name') || undefined;
      if (pendingStoreName) {
        sessionStorage.removeItem('sokopos_pending_store_name');
      }

      const { winner: matchedBiz, isExistingAccount } = await prioritizeAccountAndPurgeConflicts(
        normalizedEmail,
        refreshedUser.displayName || undefined,
        pendingStoreName,
        { ignoreCachedBusinesses: true }
      );

      const targetBizId = isSuperAdminEmail ? 'biz-upfront' : matchedBiz.id;
      const role: UserRole = isSuperAdminEmail
        ? 'super_admin'
        : matchedBiz
        ? 'business_owner'
        : 'manager';

      const authUser: AuthUser = {
        id: refreshedUser.uid,
        firebaseUid: refreshedUser.uid,
        email: refreshedUser.email!,
        name: refreshedUser.displayName || (isSuperAdminEmail ? 'Platform Support' : refreshedUser.email!.split('@')[0]),
        initials: (refreshedUser.displayName || (isSuperAdminEmail ? 'PS' : refreshedUser.email!.substring(0, 2))).substring(0, 2).toUpperCase(),
        avatarUrl: refreshedUser.photoURL || undefined,
        authProvider: 'firebase',
        role,
        businessId: targetBizId,
        businessName: matchedBiz?.name || (isSuperAdminEmail ? 'Upfront Retail Solutions' : 'Business Account'),
        createdAt: refreshedUser.metadata.creationTime || new Date().toISOString(),
        idToken,
        tokenExpiresAt: expirationTime,
        sessionStatus: 'verified',
      };

      const capturedAttr = isSuperAdminEmail ? null : getCapturedReferralAttribution();
      let cloudUserProfile: UserProfileDoc | null = null;
      if (isOnlineRef.current) {
        const profilePayload = {
          uid: refreshedUser.uid,
          email: refreshedUser.email!,
          role,
          businessId: targetBizId,
          displayName: refreshedUser.displayName || '',
          ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
          ...(capturedAttr?.code ? { referredByCode: capturedAttr.code } : {}),
          ...(capturedAttr ? { referredAt: new Date().toISOString() } : {}),
        };
        const [savedProfile, fetchedProfile] = await Promise.all([
          withTimeout(
            saveUserProfileToFirestore(profilePayload),
            6500,
            false
          ),
          withTimeout(getUserProfileFromFirestore(refreshedUser.uid), 3500, null),
        ]);
        cloudUserProfile = fetchedProfile;
        if (!savedProfile) {
          await withTimeout(saveUserProfileToFirestore(profilePayload), 6500, false);
        }
      }
      const hydratedCustomUrl =
        cloudUserProfile?.avatarUrl && isCdnHttpsUrl(cloudUserProfile.avatarUrl)
          ? cloudUserProfile.avatarUrl
          : '';
      const hydratedDisplayName = cloudUserProfile?.displayName
        ? sanitizeDisplayName(cloudUserProfile.displayName)
        : undefined;
      const hydratedAuthUser: AuthUser = {
        ...authUser,
        ...(hydratedDisplayName ? { displayName: hydratedDisplayName } : {}),
        ...(cloudUserProfile?.avatarColor
          ? { avatarColor: normalizeAvatarColorClass(cloudUserProfile.avatarColor) }
          : { avatarColor: isSuperAdminEmail ? 'bg-slate-800' : DEFAULT_AVATAR_COLOR }),
        avatarUrl: hydratedCustomUrl || refreshedUser.photoURL || undefined,
        ...(hydratedCustomUrl && cloudUserProfile?.avatarR2Key
          ? { avatarR2Key: cloudUserProfile.avatarR2Key }
          : {}),
        initials: deriveInitials(hydratedDisplayName || authUser.name, authUser.initials),
      };
      void finalizeReferralAttribution({
        uid: refreshedUser.uid,
        email: refreshedUser.email!,
        name: refreshedUser.displayName || undefined,
        businessId: targetBizId,
        businessName: matchedBiz?.name,
        planId: matchedBiz?.plan,
        idToken,
        isSuperAdminEmail,
      });

      isIdbHydratedRef.current = true;
      setIsForeignOutboxDismissed(false);
      setPendingVerificationEmail(null);
      setCurrentUser(hydratedAuthUser);
      setActiveBusinessIdState(targetBizId);
      localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, targetBizId);
      setSessionEpoch((prev) => prev + 1);

      soundFx.playSuccess();
      showToast(
        isExistingAccount
          ? `Email verified! Logged into ${matchedBiz.name}.`
          : `Email verified! Shop "${matchedBiz.name}" is now active.`,
        'success'
      );
      return { verified: true };
    } catch (err: any) {
      console.warn('Check verification status error:', err);
      return {
        verified: false,
        error: err?.message || 'Unable to verify status right now. Please try again.',
      };
    }
  };

  const cancelEmailVerification = (): Promise<void> =>
    runSerializedAuthOp(async () => {
      setPendingVerificationEmail(null);
      sessionStorage.removeItem('sokopos_pending_store_name');
      await resetClientSessionStateRef.current({
        signOutFirebase: true,
        markLoggedOut: true,
        preservePendingCheckout: false,
      });
    });

  const loginWithGoogle = (
    email: string,
    name?: string,
    newBusinessName?: string,
    options?: { cachedBusinesses?: Business[] }
  ): boolean => {
    localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
    const normalizedEmail = email.trim().toLowerCase();

    if (!isValidBusinessOwnerEmail(normalizedEmail)) {
      showToast('Validation Error: A valid business owner email address is required.', 'error');
      return false;
    }

    // Check 1: Is this a server-verified Platform Super-Admin session?
    if (isVerifiedSuperAdminEmail(normalizedEmail)) {
      const superAdminUser: AuthUser = {
        ...INITIAL_SUPER_ADMIN_USER,
        email: normalizedEmail,
        name: name || 'Platform Support',
        businessId: 'biz-upfront',
        businessName: 'Upfront Retail Solutions',
      };
      isIdbHydratedRef.current = true;
      explicitCashierHandoverRef.current = null;
      setIsForeignOutboxDismissed(false);
      setCurrentUser(superAdminUser);
      setActiveBusinessIdState('biz-upfront');
      localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, 'biz-upfront');
      setSessionEpoch((prev) => prev + 1);
      showToast('Authenticated as Platform Support', 'success');
      return true;
    }

    const candidateBusinesses =
      options?.cachedBusinesses && options.cachedBusinesses.length > 0
        ? options.cachedBusinesses
        : businesses;

    // Enforce uniqueness: prioritize account last logged into & delete conflicts at Firestore level
    const now = new Date().toISOString();
    const emailMatches = candidateBusinesses.filter(
      (b) => b.ownerEmail && b.ownerEmail.toLowerCase() === normalizedEmail
    );

    let matchedBiz: Business;
    let conflicts: Business[] = [];

    if (emailMatches.length > 0) {
      const sorted = [...emailMatches].sort((a, b) => {
        const aScore = Math.max(
          a.lastLoginAt ? new Date(a.lastLoginAt).getTime() : 0,
          a.createdAt ? new Date(a.createdAt).getTime() : 0
        );
        const bScore = Math.max(
          b.lastLoginAt ? new Date(b.lastLoginAt).getTime() : 0,
          b.createdAt ? new Date(b.createdAt).getTime() : 0
        );
        return bScore - aScore;
      });
      matchedBiz = {
        ...sorted[0],
        lastLoginAt: now,
      };
      conflicts = sorted.slice(1);
    } else {
      const newBizId = getStableBusinessIdForEmail(normalizedEmail);
      const businessName = newBusinessName || `${name || 'Retail'}'s Store`;
      const capturedAttr = getCapturedReferralAttribution();
      const capturedRefCode = capturedAttr?.code || getCapturedReferralCode();
      matchedBiz = {
        id: newBizId,
        name: businessName,
        code: businessName.substring(0, 4).toUpperCase().replace(/\s+/g, ''),
        ownerEmail: normalizedEmail,
        ownerName: name || 'Business Owner',
        createdAt: now,
        lastLoginAt: now,
        plan: 'free',
        status: 'active',
        currency: 'KES',
        taxNumber: '',
        ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
        ...(capturedRefCode ? { referredByCode: capturedRefCode, referredAt: now } : {}),
      };
      if (capturedRefCode || capturedAttr) {
        clearCapturedReferralCode();
      }
    }

    // Check for tenant ID conflicts across other emails
    const idConflicts = candidateBusinesses.filter(
      (b) => b.id === matchedBiz.id && b.ownerEmail && b.ownerEmail.toLowerCase() !== normalizedEmail
    );
    if (idConflicts.length > 0) {
      conflicts.push(...idConflicts);
    }

    const conflictMap = new Map<string, Business>();
    conflicts.forEach((c) => {
      if (c.id !== matchedBiz.id) conflictMap.set(c.id, c);
    });
    const uniqueConflicts = Array.from(conflictMap.values());
    const conflictIds = new Set(uniqueConflicts.map((c) => c.id));

    setBusinesses((prev) => {
      if (!isVerifiedSuperAdminEmail(normalizedEmail)) {
        return [matchedBiz];
      }
      const base = options?.cachedBusinesses && options.cachedBusinesses.length > 0 ? options.cachedBusinesses : prev;
      const filtered = base.filter(
        (b) => !conflictIds.has(b.id) && b.ownerEmail.toLowerCase() !== normalizedEmail
      );
      const nextBizs = [...filtered, matchedBiz];
      return nextBizs;
    });

    ensureTenantDefaults(matchedBiz);

    if (isOnlineRef.current && auth.currentUser && (auth.currentUser.emailVerified || isCurrentUserSuperAdmin())) {
      if (emailMatches.length > 0) {
        updateBusinessInFirestore(matchedBiz.id, { lastLoginAt: matchedBiz.lastLoginAt }).catch((e) =>
          console.warn('Sync matched biz lastLoginAt note:', e)
        );
      } else {
        ensureBusinessDocInFirestore(matchedBiz, normalizedEmail, { skipInitialGet: true }).catch((e) =>
          console.warn('Sync matched biz note:', e)
        );
      }
      if (uniqueConflicts.length > 0) {
        deleteBusinessConflictsFromFirestore(uniqueConflicts).catch((e) =>
          console.warn('Purge conflicts note:', e)
        );
      }
    }

    const bizOwnerUser: AuthUser = {
      id: `usr-${Date.now()}`,
      email: matchedBiz.ownerEmail,
      name: name || matchedBiz.ownerName,
      initials: (name || matchedBiz.ownerName).substring(0, 2).toUpperCase(),
      authProvider: 'google',
      role: 'business_owner',
      businessId: matchedBiz.id,
      businessName: matchedBiz.name,
      createdAt: matchedBiz.createdAt,
    };

    isIdbHydratedRef.current = true;
    explicitCashierHandoverRef.current = null;
    setIsForeignOutboxDismissed(false);
    setCurrentUser(bizOwnerUser);
    setActiveBusinessIdState(matchedBiz.id);
    localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, matchedBiz.id);
    setSessionEpoch((prev) => prev + 1);
    if (newBusinessName && emailMatches.length > 0) {
      showToast(
        `Account already exists: This Google account is already registered to "${matchedBiz.name}". You have been logged into your shop.`,
        'info'
      );
    } else {
      showToast(`Welcome back, ${bizOwnerUser.name}! Logged into ${matchedBiz.name}`, 'success');
    }
    return true;
  };

  const loginWithCredentials = (
    usernameOrId: string,
    pin: string,
    isDemo?: boolean
  ): Promise<boolean> =>
    runSerializedAuthOp(async () => {
      setLastStaffLoginError(null);
      const trimmedInput = usernameOrId.trim().toLowerCase();
      const cleanCode = trimmedInput.replace(/^#/, '');

      if (!trimmedInput) {
        const msg = 'Please enter your Staff Username or Staff ID.';
        setLastStaffLoginError(msg);
        soundFx.playError();
        showToast(msg, 'error');
        return false;
      }

      // Snapshot cached records BEFORE verifying so invalid attempts never destroy an existing session/cache
      const preResetUsers = [...allSystemUsers];
      const preResetLocations = [...allLocations];
      const preResetBusinesses = [...businesses];
      const preResetProducts = [...allProducts];
      const preResetCategories = [...allCategories];
      const preResetCustomers = [...allCustomers];
      const preResetSuppliers = [...allSuppliers];
      const preResetTransactions = [...allTransactions];
      const preResetShifts = [...allShifts];

      activeManualLoginRef.current = true;
      setIsTerminalDbActivated(true);
      try {
        // Search candidates strictly by unique ID, Username, or Staff Code (#7000/7000)
        const matchesIdentity = (u: Cashier) =>
          u.id.toLowerCase() === trimmedInput ||
          u.username?.trim().toLowerCase() === trimmedInput ||
          u.code?.trim().toLowerCase() === trimmedInput ||
          u.code?.trim().toLowerCase().replace(/^#/, '') === cleanCode;

        let candidateUsers = isDemo
          ? INITIAL_SYSTEM_USERS.filter(matchesIdentity)
          : !isOnline
          ? preResetUsers.filter(matchesIdentity)
          : [];
        let serverVerifiedLookup: Awaited<ReturnType<typeof verifyStaffPinViaServer>> | null = null;

        // Online staff terminal: verify directly via server credential vault first (without prior session wipe)
        if (candidateUsers.length === 0 && isOnline) {
          try {
            const directVerify = await verifyStaffPinViaServer({
              pin,
              usernameOrCode: trimmedInput,
            });
            if (directVerify.isValid && directVerify.cashierId && directVerify.businessId) {
              serverVerifiedLookup = directVerify;
              const resolvedName = directVerify.name || usernameOrId;
              const synthesizedUser: Cashier = {
                id: directVerify.cashierId,
                businessId: directVerify.businessId,
                name: resolvedName,
                initials:
                  resolvedName
                    .split(' ')
                    .map((p) => p[0])
                    .join('')
                    .substring(0, 2)
                    .toUpperCase() || 'ST',
                role: (directVerify.role as Cashier['role']) || 'cashier',
                code: directVerify.code || usernameOrId,
                username: directVerify.username || trimmedInput,
                pin: PROTECTED_PIN_MASK,
                assignedLocationId: directVerify.assignedLocationId || '',
                avatarColor: 'bg-blue-600',
                shiftStartedAt: new Date().toISOString(),
              };
              candidateUsers = [synthesizedUser];
            } else if (
              directVerify.error &&
              (directVerify.error.includes('Access Blocked') ||
                directVerify.error.includes('locked') ||
                directVerify.error.includes('Invalid PIN') ||
                directVerify.error.includes('Incorrect PIN'))
            ) {
              setLastStaffLoginError(directVerify.error);
              soundFx.playError();
              showToast(directVerify.error, 'error');
              return false;
            } else if (candidateUsers.length === 0) {
              candidateUsers = preResetUsers.filter(matchesIdentity);
            }
          } catch (err: any) {
            if (err?.message?.includes('locked') || err?.message?.includes('Too many')) {
              setLastStaffLoginError(err.message);
              soundFx.playError();
              showToast(err.message, 'error');
              return false;
            }
            console.warn('Targeted remote cashiers check on login:', err);
            candidateUsers = preResetUsers.filter(matchesIdentity);
          }
        }

        if (candidateUsers.length === 0) {
          const msg = `Staff ID or Username "${usernameOrId}" not found in system.`;
          setLastStaffLoginError(msg);
          soundFx.playError();
          showToast(msg, 'error');
          return false;
        }

        for (const matchedUser of candidateUsers) {
          const isExplicitDemoUser = Boolean(isDemo) || matchedUser.businessId === 'biz-demo';

          let isValid = false;
          let activeVerifyResult: VerifyPinResult | null =
            serverVerifiedLookup && serverVerifiedLookup.cashierId === matchedUser.id
              ? serverVerifiedLookup
              : null;
          let verifiedBusinessName = activeVerifyResult?.businessName;
          let verifiedBusinessStatus = activeVerifyResult?.businessStatus;
          try {
            if (activeVerifyResult) {
              isValid = activeVerifyResult.isValid;
            } else {
              const verifyRes = await verifyStaffPinViaServer({
                pin,
                cashierId: matchedUser.id,
                businessId: matchedUser.businessId,
                usernameOrCode: matchedUser.username || matchedUser.code,
                fallbackHash: matchedUser.pin,
              });
              activeVerifyResult = verifyRes;
              verifiedBusinessName = verifiedBusinessName || verifyRes.businessName;
              verifiedBusinessStatus = verifiedBusinessStatus || verifyRes.businessStatus;

              const isDemoMatch =
                isExplicitDemoUser &&
                pin === '1234' &&
                (matchedUser.businessId === 'biz-demo' ||
                  matchedUser.code === '#7000' ||
                  matchedUser.id === appointedDemoCashierId ||
                  matchedUser.isAppointedDemo);

              isValid = verifyRes.isValid || isDemoMatch;

              if (!isValid && verifyRes.error) {
                if (verifyRes.error.includes('Access Blocked') || verifyRes.error.includes('locked')) {
                  setLastStaffLoginError(verifyRes.error);
                  soundFx.playError();
                  showToast(verifyRes.error, 'error');
                  return false;
                }
              }
            }
          } catch (err: any) {
            if (err?.message?.includes('locked') || err?.message?.includes('Too many')) {
              setLastStaffLoginError(err.message);
              soundFx.playError();
              showToast(err.message, 'error');
              return false;
            }
            console.warn('Server PIN verification fallback attempt:', err);
            const isDemoMatch =
              isExplicitDemoUser &&
              pin === '1234' &&
              (matchedUser.businessId === 'biz-demo' ||
                matchedUser.code === '#7000' ||
                matchedUser.id === appointedDemoCashierId ||
                matchedUser.isAppointedDemo);
            isValid = isDemoMatch || (await verifyPinOnServer(pin, matchedUser.pin));
          }

          if (isValid) {
            const isDemoSessionActive = Boolean(isDemo) || matchedUser.businessId === 'biz-demo';
            const targetBizId = isDemoSessionActive ? 'biz-demo' : matchedUser.businessId;

            if (!targetBizId) {
              const msg = 'Access Blocked: Staff member has no assigned business tenant.';
              setLastStaffLoginError(msg);
              soundFx.playError();
              showToast(msg, 'error');
              return false;
            }

            const cachedBiz = preResetBusinesses.find((b) => b.id === targetBizId);
            const serverBiz =
              activeVerifyResult?.business && activeVerifyResult.business.id === targetBizId
                ? activeVerifyResult.business
                : undefined;

            if ((cachedBiz && cachedBiz.status === 'suspended') || verifiedBusinessStatus === 'suspended' || serverBiz?.status === 'suspended') {
              const msg = `Access Blocked: The business account "${cachedBiz?.name || serverBiz?.name || verifiedBusinessName || targetBizId}" is currently suspended. Please contact the business owner.`;
              setLastStaffLoginError(msg);
              soundFx.playError();
              showToast(msg, 'error');
              return false;
            }

            // Preserve any new staffToken granted during verification before tearing down old session state
            const preservedStaffToken = activeVerifyResult?.staffToken || getStaffTerminalToken();

            // Credential verified and tenant active: tear down prior session cleanly before hydrating verified target tenant
            await resetClientSessionStateRef.current({
              preserveDemoIntent: Boolean(isDemo),
              signOutFirebase: true,
              markLoggedOut: false,
              preservePendingCheckout: false,
            });
            localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
            if (preservedStaffToken) {
              setStaffTerminalToken(preservedStaffToken);
            }

            let hydratedBiz: Business | undefined;
            let hydratedLocations: Location[] = [];

            let resolvedMatchedUser: Cashier = matchedUser;
            if (isDemoSessionActive) {
              hydratedBiz = INITIAL_BUSINESSES.find((b) => b.id === 'biz-demo');
              hydratedLocations = INITIAL_LOCATIONS;
              setBusinesses(INITIAL_BUSINESSES);
              setAllProducts(INITIAL_PRODUCTS);
              setAllCategories(INITIAL_CATEGORIES);
              setAllLocations(INITIAL_LOCATIONS);
              setAllSystemUsers(INITIAL_SYSTEM_USERS);
              setAllCustomers(INITIAL_CUSTOMERS);
              setAllSuppliers(INITIAL_SUPPLIERS);
              setAllTransactions(INITIAL_TRANSACTIONS);
              setAllShifts(INITIAL_SHIFTS);
            } else {
              const serverLocations = Array.isArray(activeVerifyResult?.locations)
                ? activeVerifyResult.locations.filter((l) => l && l.businessId === targetBizId)
                : [];
              const cachedLocations = preResetLocations.filter((l) => l.businessId === targetBizId);

              const bootstrapRes = preservedStaffToken
                ? await fetchStaffTerminalBootstrap(preservedStaffToken)
                : null;

              const resolvedServerBiz =
                bootstrapRes?.success && bootstrapRes.business?.id === targetBizId
                  ? bootstrapRes.business
                  : serverBiz;

              hydratedBiz =
                resolvedServerBiz ||
                cachedBiz ||
                ({
                  id: targetBizId,
                  name: verifiedBusinessName || 'SokoPoS Terminal Store',
                  code: targetBizId.replace(/^biz-/, '').substring(0, 4).toUpperCase() || 'SHOP',
                  ownerEmail: '',
                  ownerName: 'Store Owner',
                  createdAt: matchedUser.shiftStartedAt || new Date().toISOString(),
                  plan: 'starter',
                  status: verifiedBusinessStatus === 'suspended' ? 'suspended' : 'active',
                  currency: 'KES',
                  taxNumber: '',
                } as Business);

              if (hydratedBiz.status === 'suspended') {
                const msg = `Access Blocked: The business account "${hydratedBiz.name}" is currently suspended. Please contact the business owner.`;
                setLastStaffLoginError(msg);
                soundFx.playError();
                showToast(msg, 'error');
                return false;
              }

              hydratedLocations =
                bootstrapRes?.success && bootstrapRes.locations && bootstrapRes.locations.length > 0
                  ? bootstrapRes.locations.filter((l) => l.businessId === targetBizId)
                  : serverLocations.length > 0
                  ? serverLocations
                  : cachedLocations;

              setBusinesses([hydratedBiz]);
              setAllLocations(hydratedLocations);

              if (bootstrapRes?.success) {
                if (bootstrapRes.productsMode === 'r2_mirror') {
                  setInventorySource('r2_mirror');
                }
                if (bootstrapRes.mirrorUpdatedAt) {
                  setR2MirrorLastSyncedAt(bootstrapRes.mirrorUpdatedAt);
                }

                const scopedCachedProducts = preResetProducts.filter((p) => p.businessId === targetBizId);
                const cachedById = new Map(scopedCachedProducts.map((p) => [p.id, p]));
                setAllProducts(
                  bootstrapRes.products && bootstrapRes.products.length > 0
                    ? bootstrapRes.products
                        .filter((p) => p.businessId === targetBizId)
                        .map((remoteProd) => {
                          const cached = cachedById.get(remoteProd.id);
                          const hasItemClassKey = Object.prototype.hasOwnProperty.call(
                            remoteProd,
                            'itemClassCode'
                          );
                          if (!hasItemClassKey && cached?.itemClassCode) {
                            return {
                              ...remoteProd,
                              itemClassCode: cached.itemClassCode,
                              ...(remoteProd.itemTypeCode === undefined && cached.itemTypeCode
                                ? { itemTypeCode: cached.itemTypeCode }
                                : {}),
                              ...(remoteProd.etimsItemCode === undefined && cached.etimsItemCode
                                ? { etimsItemCode: cached.etimsItemCode }
                                : {}),
                              ...(remoteProd.packageUnitCode === undefined && cached.packageUnitCode
                                ? { packageUnitCode: cached.packageUnitCode }
                                : {}),
                              ...(remoteProd.quantityUnitCode === undefined && cached.quantityUnitCode
                                ? { quantityUnitCode: cached.quantityUnitCode }
                                : {}),
                              ...(remoteProd.originNationCode === undefined && cached.originNationCode
                                ? { originNationCode: cached.originNationCode }
                                : {}),
                            };
                          }
                          return remoteProd;
                        })
                    : scopedCachedProducts
                );
                const scopedCachedCats = preResetCategories.filter((c) => c.businessId === targetBizId);
                setAllCategories(
                  bootstrapRes.categories && bootstrapRes.categories.length > 0
                    ? bootstrapRes.categories.filter((c) => c.businessId === targetBizId)
                    : scopedCachedCats
                );
                const scopedCachedCustomers = preResetCustomers.filter((c) => c.businessId === targetBizId);
                setAllCustomers(
                  !bootstrapRes.crmDeferred &&
                    bootstrapRes.customers &&
                    bootstrapRes.customers.length > 0
                    ? bootstrapRes.customers.filter((c) => c.businessId === targetBizId)
                    : scopedCachedCustomers
                );
                const scopedCachedSuppliers = preResetSuppliers.filter((s) => s.businessId === targetBizId);
                setAllSuppliers(
                  !bootstrapRes.crmDeferred &&
                    bootstrapRes.suppliers &&
                    bootstrapRes.suppliers.length > 0
                    ? bootstrapRes.suppliers.filter((s) => s.businessId === targetBizId)
                    : scopedCachedSuppliers
                );
                const scopedCachedTxs = preResetTransactions.filter((t) => t.businessId === targetBizId);
                const hydratedTxs =
                  bootstrapRes.transactions && bootstrapRes.transactions.length > 0
                    ? bootstrapRes.transactions.filter((t) => t.businessId === targetBizId)
                    : scopedCachedTxs;
                setAllTransactions(hydratedTxs);

                let maxBootstrapTxTs = '';
                for (const bt of hydratedTxs) {
                  if (bt?.timestamp && bt.timestamp > maxBootstrapTxTs) {
                    maxBootstrapTxTs = bt.timestamp;
                  }
                }
                let maxBootstrapProdAt = '';
                for (const bp of bootstrapRes.products || []) {
                  if (bp?.updatedAt && bp.updatedAt > maxBootstrapProdAt) {
                    maxBootstrapProdAt = bp.updatedAt;
                  }
                }
                const strictProductCursor = bootstrapRes.mirrorUpdatedAt || maxBootstrapProdAt;
                staffSyncCursorRef.current[targetBizId] = {
                  ...(maxBootstrapTxTs ? { txSince: maxBootstrapTxTs } : {}),
                  ...(strictProductCursor ? { productSince: strictProductCursor } : {}),
                  ...(bootstrapRes.mirrorUpdatedAt ? { mirrorUpdatedAt: bootstrapRes.mirrorUpdatedAt } : {}),
                };
                if (maxBootstrapTxTs) {
                  txDeltaCursorRef.current[targetBizId] = maxBootstrapTxTs;
                  void setTerminalMeta(`txDeltaCursor:${targetBizId}`, maxBootstrapTxTs).catch(() => {});
                }
                if (typeof bootstrapRes.dirtyVersion === 'number' && bootstrapRes.dirtyVersion > 0) {
                  staffDirtyVersionRef.current[targetBizId] = bootstrapRes.dirtyVersion;
                  void setTerminalMeta(`staffDirtyVersion:${targetBizId}`, bootstrapRes.dirtyVersion).catch(() => {});
                }
                if (bootstrapRes.lastChangeAt) {
                  tenantLastChangeAtRef.current[targetBizId] = bootstrapRes.lastChangeAt;
                }
                if (bootstrapRes.categories && bootstrapRes.categories.length > 0) {
                  lastCategoriesFetchRef.current[targetBizId] = Date.now();
                }

                const bootstrapStaff = (bootstrapRes.cashiers || [])
                  .filter((u) => u.businessId === targetBizId)
                  .map((u) => ({ ...u, pin: PROTECTED_PIN_MASK }));
                if (bootstrapStaff.length > 0) {
                  lastStaffFetchRef.current[targetBizId] = Date.now();
                }
                const scopedCachedStaff = preResetUsers.filter((u) => u.businessId === targetBizId);
                const mergedStaff = bootstrapStaff.length > 0 ? bootstrapStaff : scopedCachedStaff;
                resolvedMatchedUser = mergedStaff.find((u) => u.id === matchedUser.id) || matchedUser;
                setAllSystemUsers(mergedStaff.some((u) => u.id === matchedUser.id) ? mergedStaff : [resolvedMatchedUser, ...mergedStaff]);
              } else {
                setAllProducts(preResetProducts.filter((p) => p.businessId === targetBizId));
                setAllCategories(preResetCategories.filter((c) => c.businessId === targetBizId));
                setAllCustomers(preResetCustomers.filter((c) => c.businessId === targetBizId));
                setAllSuppliers(preResetSuppliers.filter((s) => s.businessId === targetBizId));
                setAllTransactions(preResetTransactions.filter((t) => t.businessId === targetBizId));
                const scopedStaff = preResetUsers.filter((u) => u.businessId === targetBizId);
                resolvedMatchedUser = scopedStaff.find((u) => u.id === matchedUser.id) || matchedUser;
                setAllSystemUsers(scopedStaff.some((u) => u.id === matchedUser.id) ? scopedStaff : [resolvedMatchedUser]);
              }
              const persistedStaffShifts = await getPersistedShiftsForBusiness<ShiftSession>(targetBizId).catch(() => []);
              const mergedStaffShifts =
                persistedStaffShifts.length > 0
                  ? persistedStaffShifts
                  : preResetShifts.filter((s) => s.businessId === targetBizId);
              setAllShifts(mergedStaffShifts);
              hydratedShiftsBizIdRef.current = targetBizId;
            }

            const targetBizLocations = (isDemoSessionActive ? INITIAL_LOCATIONS : hydratedLocations).filter(
              (l) => l.businessId === targetBizId
            );
            const resolvedAssignedLocId = resolvedMatchedUser.assignedLocationId || activeVerifyResult?.assignedLocationId || '';
            const targetLocationId = isDemoSessionActive
              ? 'loc-demo-01'
              : resolvedAssignedLocId && targetBizLocations.some((l) => l.id === resolvedAssignedLocId)
              ? resolvedAssignedLocId
              : targetBizLocations[0]?.id || resolvedAssignedLocId;

            const biz = hydratedBiz;
            const resolvedBizName = isDemoSessionActive
              ? 'SokoPoS Demo Mart (Sandbox)'
              : biz?.name || verifiedBusinessName || 'SokoPoS Terminal Store';

            let staffFirebaseUid: string | undefined;
            if (!isDemoSessionActive && activeVerifyResult?.firebaseCustomToken) {
              try {
                const staffCred = await signInWithCustomToken(auth, activeVerifyResult.firebaseCustomToken);
                if (staffCred.user) {
                  staffFirebaseUid = staffCred.user.uid;
                  setFirebaseUser(staffCred.user);
                  setFirebaseEmailVerifiedState(false);
                }
              } catch (staffTokenErr) {
                console.warn('Staff Firebase custom token sign-in skipped (using staff relay):', staffTokenErr);
              }
            }

            const staffDisplayName = resolvedMatchedUser.displayName
              ? sanitizeDisplayName(resolvedMatchedUser.displayName)
              : undefined;
            const staffAvatarUrl =
              resolvedMatchedUser.avatarUrl && isCdnHttpsUrl(resolvedMatchedUser.avatarUrl)
                ? resolvedMatchedUser.avatarUrl
                : undefined;

            const authUser: AuthUser = {
              id: resolvedMatchedUser.id,
              ...(staffFirebaseUid ? { firebaseUid: staffFirebaseUid } : {}),
              email: `${resolvedMatchedUser.username || resolvedMatchedUser.code.replace(/^#/, '')}@${isDemoSessionActive ? 'demo' : biz?.code?.toLowerCase() || 'pos'}.internal`,
              name: resolvedMatchedUser.name,
              ...(staffDisplayName ? { displayName: staffDisplayName } : {}),
              initials: deriveInitials(staffDisplayName || resolvedMatchedUser.name, resolvedMatchedUser.initials),
              avatarColor: normalizeAvatarColorClass(resolvedMatchedUser.avatarColor, DEFAULT_AVATAR_COLOR),
              ...(staffAvatarUrl ? { avatarUrl: staffAvatarUrl } : {}),
              ...(staffAvatarUrl && resolvedMatchedUser.avatarR2Key
                ? { avatarR2Key: resolvedMatchedUser.avatarR2Key }
                : {}),
              authProvider: 'credentials',
              role: resolvedMatchedUser.role as UserRole,
              businessId: targetBizId,
              businessName: resolvedBizName,
              username: resolvedMatchedUser.username,
              pin: PROTECTED_PIN_MASK,
              assignedLocationId: targetLocationId,
              createdAt: resolvedMatchedUser.shiftStartedAt,
              isDemoSession: isDemoSessionActive,
            };

            isIdbHydratedRef.current = !isDemoSessionActive;
            setIsForeignOutboxDismissed(false);
            setCurrentUser(authUser);
            setActiveBusinessIdState(targetBizId);
            localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, targetBizId);

            if (isDemoSessionActive) {
              localStorage.setItem(STORAGE_KEYS.IS_DEMO_SESSION, 'true');
              localStorage.removeItem('sokopos_demo_intent');
            } else {
              localStorage.removeItem(STORAGE_KEYS.IS_DEMO_SESSION);
              localStorage.removeItem('sokopos_demo_intent');
            }

            const assignedStaff =
              targetLocationId && !resolvedMatchedUser.assignedLocationId
                ? { ...resolvedMatchedUser, assignedLocationId: targetLocationId }
                : resolvedMatchedUser;
            explicitCashierHandoverRef.current = {
              businessId: targetBizId,
              cashierId: assignedStaff.id,
              sessionEpoch: sessionEpochRef.current,
            };
            setCurrentCashierState(assignedStaff);

            if (targetLocationId) {
              setCurrentLocationIdState(targetLocationId);
              localStorage.setItem(STORAGE_KEYS.CURRENT_LOC, targetLocationId);
            }

            checkoutBridgeRef.current?.resetCartWith([]);
            setActiveReceipt(null);
            setActiveRefundReceipt(null);
            setLastStaffLoginError(null);
            setSessionEpoch((prev) => prev + 1);

            soundFx.playSuccess();
            showToast(
              `Shift started for ${matchedUser.name} (${matchedUser.role}) at ${resolvedBizName}.`,
              'success'
            );
            return true;
          }
        }

        const mismatchMsg = 'Incorrect 4-digit PIN for this staff account. Try again.';
        setLastStaffLoginError(mismatchMsg);
        soundFx.playError();
        showToast(mismatchMsg, 'error');
        return false;
      } finally {
        activeManualLoginRef.current = false;
      }
    });

  const logout = (): boolean => {
    if (isTearingDownSessionRef.current) {
      return false;
    }
    isTearingDownSessionRef.current = true;
    setIsAuthTransitioning(true);

    let interruptedShift: ShiftSession | null = null;
    let updatedShiftsSnapshot: ShiftSession[] = allShifts;

    // 1. If an active shift session is still open during a direct logout(), preserve it as interrupted
    // (never silently auto-close with zero variance without a physical cash count).
    if (activeShift && activeShift.status === 'open') {
      const shiftTxs = transactions.filter(
        (t) =>
          t.timestamp >= activeShift.openedAt &&
          (!t.shiftId || t.shiftId === activeShift.id)
      );
      const cashSales = shiftTxs
        .filter((t) => t.status === 'completed' && t.paymentMethod === 'cash')
        .reduce((s, t) => s + t.total, 0);
      const cashRefunds = shiftTxs
        .filter((t) => (t.status === 'refunded' || t.status === 'partially_refunded') && t.paymentMethod === 'cash')
        .reduce((s, t) => s + (t.totalRefunded || t.total), 0);
      const mpesaSales = shiftTxs
        .filter((t) => t.status === 'completed' && t.paymentMethod === 'mpesa')
        .reduce((s, t) => s + t.total, 0);
      const cardSales = shiftTxs
        .filter((t) => t.status === 'completed' && t.paymentMethod === 'card')
        .reduce((s, t) => s + t.total, 0);
      const nowIso = new Date().toISOString();

      interruptedShift = {
        ...activeShift,
        status: 'interrupted',
        interruptedAt: nowIso,
        updatedAt: nowIso,
        interruptionReason: 'admin_action',
        interruptedByAdminEmail: currentUser?.email,
        interruptionNote: 'Manual sign-out before shift cash count. Attribution and cash entries preserved.',
        cashSales,
        cashRefunds,
        mpesaSales,
        cardSales,
        totalSales: cashSales + mpesaSales + cardSales,
        transactionCount: shiftTxs.length,
        isPendingCloudSync: !isOnlineRef.current,
      };

      updatedShiftsSnapshot = allShifts.map((s) =>
        s.id === activeShift.id ? interruptedShift! : s
      );
      setAllShifts(updatedShiftsSnapshot);
    }

    localStorage.setItem(STORAGE_KEYS.IS_LOGGED_OUT, 'true');
    localStorage.setItem(STORAGE_KEYS.SESSION_CLEAN_EXIT, 'true');

    // 2. Preserve interrupted shift snapshot + OPFS/outbox entry first, then perform serialized listener/auth teardown
    void runSerializedAuthOp(async () => {
      if (interruptedShift) {
        await preserveShiftBeforeTeardown(
          interruptedShift,
          updatedShiftsSnapshot,
          'shift_interrupted_logout',
          `Shift #${interruptedShift.shiftNumber} left interrupted on manual sign-out by ${currentCashier?.name || interruptedShift.cashierName}. Total sales: ${interruptedShift.totalSales || 0}.`
        );
      }
      await resetClientSessionStateRef.current({
        signOutFirebase: true,
        markLoggedOut: true,
        preservePendingCheckout: false,
      });
    });

    soundFx.playBeep(440, 0.15);
    showToast('Signed out of POS terminal. Session cleared securely.', 'info');

    // 3. Navigate to root landing page
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }

    return true;
  };

  // Super-Admin Business Provisioning
  const provisionBusiness = (
    name: string,
    ownerEmail: string,
    ownerName: string,
    plan: BusinessPlanTier
  ): Business => {
    if (!isSuperAdmin) {
      throw new Error('Unauthorized: Only Authorized Platform Support can provision business tenants.');
    }

    const canonicalPlan = normalizePlanTier(plan);

    const trimmedEmail = ownerEmail.trim().toLowerCase();
    if (!isValidBusinessOwnerEmail(trimmedEmail)) {
      showToast('Validation Error: Please enter a valid business owner email address (mock/test domains are excluded).', 'error');
      throw new Error('Please enter a valid business owner email address (mock/test domains are excluded).');
    }

    // Enforce uniqueness at email level: No two businesses may share the same owner email
    const existingWithEmail = businesses.find(
      (b) => b.ownerEmail.toLowerCase() === trimmedEmail
    );
    if (existingWithEmail) {
      const errMsg = `Conflict Error: A business tenant ("${existingWithEmail.name}", ID: ${existingWithEmail.id}) is already registered with owner email ${trimmedEmail}. No two businesses may share the same owner email.`;
      showToast(errMsg, 'error');
      throw new Error(errMsg);
    }

    const newBizId = `biz-${Date.now().toString(36)}`;
    // Enforce uniqueness at tenant ID level
    if (businesses.some((b) => b.id === newBizId)) {
      const errMsg = `Conflict Error: Tenant ID "${newBizId}" is already taken. Tenant IDs must be strictly unique.`;
      showToast(errMsg, 'error');
      throw new Error(errMsg);
    }

    const capturedAttr = getCapturedReferralAttribution();
    const capturedRefCode = capturedAttr?.code || getCapturedReferralCode();
    const newBusiness: Business = {
      id: newBizId,
      name,
      code: name.substring(0, 4).toUpperCase().replace(/\s+/g, ''),
      ownerEmail: trimmedEmail,
      ownerName,
      createdAt: new Date().toISOString(),
      plan: canonicalPlan,
      status: 'active',
      currency: 'KES',
      taxNumber: '',
      ...(capturedAttr?.affiliateId ? { referredByAffiliateId: capturedAttr.affiliateId } : {}),
      ...(capturedRefCode ? { referredByCode: capturedRefCode, referredAt: new Date().toISOString() } : {}),
    };
    if (capturedRefCode || capturedAttr) {
      clearCapturedReferralCode();
    }

    // Default location
    const defaultLocation: Location = {
      id: `loc-${Date.now()}`,
      businessId: newBizId,
      name: `${name} Main Branch`,
      code: 'MAIN-01',
      city: 'Nairobi',
      address: 'Central Retail District',
      phone: '+254 700 000 000',
      taxId: newBusiness.taxNumber,
      currency: 'KES',
      isOnline: true,
      lastSynced: new Date().toISOString(),
      terminalName: 'Terminal #01 (Main)',
    };

    // Default staff
    const defaultStaff: Cashier = {
      id: `user-${Date.now()}`,
      businessId: newBizId,
      name: ownerName,
      initials: ownerName.substring(0, 2).toUpperCase(),
      code: '#1001',
      username: ownerEmail.split('@')[0],
      pin: '1234',
      role: 'manager',
      avatarColor: 'bg-emerald-600',
      shiftStartedAt: new Date().toISOString(),
      assignedLocationId: defaultLocation.id,
    };

    setBusinesses((prev) => [...prev, newBusiness]);
    setAllLocations((prev) => [...prev, defaultLocation]);
    setAllSystemUsers((prev) => [...prev, defaultStaff]);
    if (isOnline) {
      saveBusinessToFirestore(newBusiness).catch((err) => console.warn('Firestore business save:', err));
      saveLocationToFirestore(defaultLocation).catch((err) => console.warn('Firestore location save:', err));
      saveCashierToFirestore(defaultStaff).catch((err) => console.warn('Firestore staff save:', err));
    }

    logSuperAdminAction(
      newBizId,
      'business',
      newBizId,
      'provision_business',
      `Super-admin provisioned business tenant "${name}" associated with owner account ${ownerEmail}`,
      null,
      newBusiness
    );

    showToast(`Business tenant "${name}" provisioned for ${ownerEmail}`, 'success');
    return newBusiness;
  };

  // System Cleanup: Purge mock/placeholder domains and enforce strict uniqueness across owner emails and tenant IDs
  const performSystemCleanup = async (): Promise<{
    removedCount: number;
    removedBusinesses: string[];
  }> => {
    // 1. Identify businesses using invalid or mock/placeholder domains
    const fakeToRemove = businesses.filter(
      (b) => !isValidBusinessOwnerEmail(b.ownerEmail) || b.id === 'biz-soko' || b.id === 'biz-quickmart'
    );

    // 2. Enforce uniqueness on remaining businesses (email & tenant ID levels)
    // Prioritizing the account last logged into
    const verifiedCandidates = businesses.filter(
      (b) => isValidBusinessOwnerEmail(b.ownerEmail) && b.id !== 'biz-soko' && b.id !== 'biz-quickmart'
    );
    const { uniqueBusinesses, conflictsToDelete } = resolveBusinessUniquenessConflicts(verifiedCandidates);

    const toRemove = [...fakeToRemove, ...conflictsToDelete];
    const unverifiedIds = new Set<string>(toRemove.map((b) => b.id));
    unverifiedIds.add('biz-soko');
    unverifiedIds.add('biz-quickmart');
    const removedNames = toRemove.map((b) => `${b.name} (${b.ownerEmail})`);

    const validBusinesses = uniqueBusinesses.filter(
      (b) => !unverifiedIds.has(b.id) && (isSuperAdmin || b.id !== 'biz-upfront')
    );
    const nextBizs =
      validBusinesses.length > 0
        ? validBusinesses
        : isSuperAdmin
        ? INITIAL_BUSINESSES
        : [INITIAL_DEMO_BUSINESS];

    setBusinesses(nextBizs);

    if (unverifiedIds.has(activeBusinessIdState) || (!isSuperAdmin && activeBusinessIdState === 'biz-upfront')) {
      const safeBizId = isSuperAdmin
        ? 'biz-upfront'
        : currentUser?.businessId && currentUser.businessId !== 'biz-upfront'
        ? currentUser.businessId
        : INITIAL_DEMO_BUSINESS.id;
      setActiveBusinessIdState(safeBizId);
      localStorage.setItem(STORAGE_KEYS.ACTIVE_BIZ_ID, safeBizId);
    }

    setAllSystemUsers((prev) => prev.filter((u) => !unverifiedIds.has(u.businessId)));
    setAllLocations((prev) => prev.filter((l) => !unverifiedIds.has(l.businessId)));
    setAllProducts((prev) => prev.filter((p) => !unverifiedIds.has(p.businessId)));
    setAllCategories((prev) => prev.filter((c) => !unverifiedIds.has(c.businessId)));
    setAllTransactions((prev) => prev.filter((t) => !unverifiedIds.has(t.businessId)));
    setAllCustomers((prev) => prev.filter((c) => !unverifiedIds.has(c.businessId)));
    setAllShifts((prev) => prev.filter((s) => !unverifiedIds.has(s.businessId)));

    if (auth.currentUser) {
      for (const bId of unverifiedIds) {
        deleteBusinessFromFirestore(bId).catch((e) => console.warn('Firestore purge biz:', e));
        purgeTenantAllDataFromFirestore(bId).catch((e) => console.warn('Firestore purge tenant data:', e));
      }
    }

    const auditEntry: SuperAdminAuditEntry = {
      id: `audit-cleanup-${Date.now()}`,
      timestamp: new Date().toISOString(),
      adminEmail: currentUser?.email || PLATFORM_SUPPORT_EMAIL,
      businessId: 'biz-upfront',
      businessName: 'Upfront Retail Solutions',
      action: 'system_cleanup' as any,
      recordType: 'business',
      recordId: 'all',
      description: `System Cleanup: Removed ${toRemove.length} mock or duplicate tenant accounts. (${removedNames.join(', ') || 'Clean state verified'})`,
      beforeValue: { removedIds: Array.from(unverifiedIds) },
      afterValue: { remainingBusinessesCount: nextBizs.length },
    };
    setSuperAdminAuditLogs((prev) => [auditEntry, ...prev]);

    soundFx.playSuccess();
    if (toRemove.length > 0) {
      showToast(`System cleanup complete: Removed ${toRemove.length} mock or duplicate tenant accounts.`, 'success');
    } else {
      showToast('System cleanup complete: All existing tenant accounts use valid owner emails.', 'success');
    }

    return {
      removedCount: toRemove.length,
      removedBusinesses: removedNames,
    };
  };

  // Business Profile Settings & Credential Management
  const [isBusinessSettingsOpen, setIsBusinessSettingsOpen] = useState<boolean>(false);
  const [businessSettingsDefaultTab, setBusinessSettingsDefaultTab] = useState<'profile' | 'branches' | 'billing' | 'settlement' | 'tax' | 'loyalty' | 'pricing' | 'accounts' | 'credentials' | 'appearance' | 'hardware' | 'reset'>('profile');
  const [shouldFocusEtimsQueue, setShouldFocusEtimsQueue] = useState<boolean>(false);
  const [taxPanelDefaultTab, setTaxPanelDefaultTab] = useState<'setup' | 'queue' | 'vat3' | 'sku_audit'>('setup');

  // Hardware & Auto-Print Preferences (Browser Print Dialog on Checkout) - Scoped Strictly per Tenant
  const [autoPrintReceipt, setAutoPrintReceiptState] = useState<boolean>(() => {
    // 1. First check tenant-specific storage key
    const tenantKey = STORAGE_KEYS.getTenantAutoPrintKey(activeBusinessId);
    const saved = localStorage.getItem(tenantKey);
    if (saved !== null) {
      return saved === 'true';
    }
    // 2. Check if business profile has cloud hardware settings
    if (currentBusiness?.hardwareSettings?.autoPrintReceipt !== undefined) {
      return Boolean(currentBusiness.hardwareSettings.autoPrintReceipt);
    }
    return false;
  });

  const [receiptFormat, setReceiptFormatState] = useState<'80mm' | '58mm' | 'standard'>(() => {
    // 1. First check tenant-specific storage key
    const tenantKey = STORAGE_KEYS.getTenantReceiptFormatKey(activeBusinessId);
    const saved = localStorage.getItem(tenantKey);
    if (saved === '58mm' || saved === 'standard' || saved === '80mm') return saved;
    // 2. Check if business profile has cloud hardware settings
    if (currentBusiness?.hardwareSettings?.receiptFormat) {
      return currentBusiness.hardwareSettings.receiptFormat;
    }
    return '80mm';
  });

  const [printerType, setPrinterTypeState] = useState<'system' | 'bluetooth'>(() => {
    const tenantKey = STORAGE_KEYS.getTenantPrinterTypeKey(activeBusinessId);
    const saved = localStorage.getItem(tenantKey);
    if (saved === 'system' || saved === 'bluetooth') return saved;
    if (currentBusiness?.hardwareSettings?.printerType) {
      return currentBusiness.hardwareSettings.printerType;
    }
    return 'system';
  });

  const [bluetoothPrinterId, setBluetoothPrinterIdState] = useState<string | null>(() => {
    const tenantKey = STORAGE_KEYS.getTenantBluetoothPrinterIdKey(activeBusinessId);
    const saved = localStorage.getItem(tenantKey);
    if (saved) return saved;
    if (currentBusiness?.hardwareSettings?.bluetoothPrinterId) {
      return currentBusiness.hardwareSettings.bluetoothPrinterId;
    }
    return null;
  });

  const [bluetoothPrinterName, setBluetoothPrinterNameState] = useState<string | null>(() => {
    const tenantKey = STORAGE_KEYS.getTenantBluetoothPrinterNameKey(activeBusinessId);
    const saved = localStorage.getItem(tenantKey);
    if (saved) return saved;
    if (currentBusiness?.hardwareSettings?.bluetoothPrinterName) {
      return currentBusiness.hardwareSettings.bluetoothPrinterName;
    }
    return null;
  });

  // Mobile Navigation & Bento Menu State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const toggleMobileMenu = useCallback(() => {
    setIsMobileMenuOpen((prev) => !prev);
  }, []);

  // Whenever activeBusinessId changes (e.g. switching tenants or logging in as another shop),
  // automatically synchronize hardware state to the active tenant's isolated settings
  useEffect(() => {
    const tenantPrintKey = STORAGE_KEYS.getTenantAutoPrintKey(activeBusinessId);
    const savedPrint = localStorage.getItem(tenantPrintKey);
    if (savedPrint !== null) {
      setAutoPrintReceiptState(savedPrint === 'true');
    } else if (currentBusiness?.hardwareSettings?.autoPrintReceipt !== undefined) {
      setAutoPrintReceiptState(Boolean(currentBusiness.hardwareSettings.autoPrintReceipt));
    } else {
      setAutoPrintReceiptState(false);
    }

    const tenantFormatKey = STORAGE_KEYS.getTenantReceiptFormatKey(activeBusinessId);
    const savedFormat = localStorage.getItem(tenantFormatKey);
    if (savedFormat === '58mm' || savedFormat === 'standard' || savedFormat === '80mm') {
      setReceiptFormatState(savedFormat);
    } else if (currentBusiness?.hardwareSettings?.receiptFormat) {
      setReceiptFormatState(currentBusiness.hardwareSettings.receiptFormat);
    } else {
      setReceiptFormatState('80mm');
    }

    const tenantPrinterTypeKey = STORAGE_KEYS.getTenantPrinterTypeKey(activeBusinessId);
    const savedPrinterType = localStorage.getItem(tenantPrinterTypeKey);
    if (savedPrinterType === 'system' || savedPrinterType === 'bluetooth') {
      setPrinterTypeState(savedPrinterType);
    } else if (currentBusiness?.hardwareSettings?.printerType) {
      setPrinterTypeState(currentBusiness.hardwareSettings.printerType);
    } else {
      setPrinterTypeState('system');
    }

    const tenantBtIdKey = STORAGE_KEYS.getTenantBluetoothPrinterIdKey(activeBusinessId);
    const savedBtId = localStorage.getItem(tenantBtIdKey);
    if (savedBtId) {
      setBluetoothPrinterIdState(savedBtId);
    } else {
      setBluetoothPrinterIdState(currentBusiness?.hardwareSettings?.bluetoothPrinterId || null);
    }

    const tenantBtNameKey = STORAGE_KEYS.getTenantBluetoothPrinterNameKey(activeBusinessId);
    const savedBtName = localStorage.getItem(tenantBtNameKey);
    if (savedBtName) {
      setBluetoothPrinterNameState(savedBtName);
    } else {
      setBluetoothPrinterNameState(currentBusiness?.hardwareSettings?.bluetoothPrinterName || null);
    }
  }, [
    activeBusinessId,
    currentBusiness?.id,
    currentBusiness?.hardwareSettings?.autoPrintReceipt,
    currentBusiness?.hardwareSettings?.receiptFormat,
    currentBusiness?.hardwareSettings?.printerType,
    currentBusiness?.hardwareSettings?.bluetoothPrinterId,
    currentBusiness?.hardwareSettings?.bluetoothPrinterName,
  ]);

  const setAutoPrintReceipt = useCallback((enabled: boolean) => {
    setAutoPrintReceiptState(enabled);
    const tenantKey = STORAGE_KEYS.getTenantAutoPrintKey(activeBusinessId);
    localStorage.setItem(tenantKey, String(enabled));
    
    // Also update business profile hardwareSettings and persist across devices / sessions
    if (currentBusiness) {
      const updatedHardwareSettings = {
        ...(currentBusiness.hardwareSettings || {}),
        autoPrintReceipt: enabled,
        updatedAt: new Date().toISOString(),
      };
      setBusinesses((prev) =>
        prev.map((b) => (b.id === activeBusinessId ? { ...b, hardwareSettings: updatedHardwareSettings } : b))
      );
      if (isOnline) {
        updateBusinessInFirestore(activeBusinessId, { hardwareSettings: updatedHardwareSettings }).catch((err) =>
          console.warn('Firestore hardware settings sync error:', err)
        );
      }
    }

    soundFx.playBeep(enabled ? 640 : 480, 0.06);
    showToast(
      enabled
        ? `Auto-Print on Checkout enabled for ${currentBusiness?.name || 'this shop'}`
        : `Auto-Print on Checkout disabled for ${currentBusiness?.name || 'this shop'}`,
      'info'
    );
  }, [activeBusinessId, currentBusiness, isOnline, showToast]);

  const toggleAutoPrintReceipt = useCallback(() => {
    setAutoPrintReceipt(!autoPrintReceipt);
  }, [autoPrintReceipt, setAutoPrintReceipt]);

  const setReceiptFormat = useCallback((format: '80mm' | '58mm' | 'standard') => {
    setReceiptFormatState(format);
    const tenantKey = STORAGE_KEYS.getTenantReceiptFormatKey(activeBusinessId);
    localStorage.setItem(tenantKey, format);

    // Also update business profile hardwareSettings and persist across devices / sessions
    if (currentBusiness) {
      const updatedHardwareSettings = {
        ...(currentBusiness.hardwareSettings || {}),
        receiptFormat: format,
        updatedAt: new Date().toISOString(),
      };
      setBusinesses((prev) =>
        prev.map((b) => (b.id === activeBusinessId ? { ...b, hardwareSettings: updatedHardwareSettings } : b))
      );
      if (isOnline) {
        updateBusinessInFirestore(activeBusinessId, { hardwareSettings: updatedHardwareSettings }).catch((err) =>
          console.warn('Firestore hardware format sync error:', err)
        );
      }
    }

    showToast(
      `Receipt format for ${currentBusiness?.name || 'this shop'} set to ${
        format === '80mm'
          ? '80mm Standard POS Thermal'
          : format === '58mm'
          ? '58mm Mini Mobile Thermal'
          : 'Standard Full-Width Document'
      }`,
      'info'
    );
  }, [activeBusinessId, currentBusiness, isOnline, showToast]);

  const setPrinterType = useCallback((type: 'system' | 'bluetooth') => {
    setPrinterTypeState(type);
    const tenantKey = STORAGE_KEYS.getTenantPrinterTypeKey(activeBusinessId);
    localStorage.setItem(tenantKey, type);

    if (currentBusiness) {
      const updatedHardwareSettings = {
        ...(currentBusiness.hardwareSettings || {}),
        printerType: type,
        updatedAt: new Date().toISOString(),
      };
      setBusinesses((prev) =>
        prev.map((b) => (b.id === activeBusinessId ? { ...b, hardwareSettings: updatedHardwareSettings } : b))
      );
      if (isOnline) {
        updateBusinessInFirestore(activeBusinessId, { hardwareSettings: updatedHardwareSettings }).catch((err) =>
          console.warn('Firestore hardware settings sync error:', err)
        );
      }
    }

    showToast(`Printer type set to ${type === 'bluetooth' ? 'Direct Bluetooth Thermal' : 'System Print Dialog'}`, 'info');
  }, [activeBusinessId, currentBusiness, isOnline, showToast]);

  const setBluetoothPrinter = useCallback((id: string | null, name: string | null) => {
    setBluetoothPrinterIdState(id);
    setBluetoothPrinterNameState(name);
    
    const idKey = STORAGE_KEYS.getTenantBluetoothPrinterIdKey(activeBusinessId);
    const nameKey = STORAGE_KEYS.getTenantBluetoothPrinterNameKey(activeBusinessId);
    
    if (id) localStorage.setItem(idKey, id); else localStorage.removeItem(idKey);
    if (name) localStorage.setItem(nameKey, name); else localStorage.removeItem(nameKey);

    if (currentBusiness) {
      const updatedHardwareSettings = {
        ...(currentBusiness.hardwareSettings || {}),
        bluetoothPrinterId: id || undefined,
        bluetoothPrinterName: name || undefined,
        updatedAt: new Date().toISOString(),
      };
      setBusinesses((prev) =>
        prev.map((b) => (b.id === activeBusinessId ? { ...b, hardwareSettings: updatedHardwareSettings } : b))
      );
      if (isOnline) {
        updateBusinessInFirestore(activeBusinessId, { hardwareSettings: updatedHardwareSettings }).catch((err) =>
          console.warn('Firestore hardware settings sync error:', err)
        );
      }
    }
  }, [activeBusinessId, currentBusiness, isOnline]);

  const connectBluetoothPrinter = useCallback(async (): Promise<boolean> => {
    try {
      const printer = await bluetoothPrinterService.connect();
      if (printer) {
        setBluetoothPrinter(printer.device.id, printer.device.name || 'BT Printer');
        showToast(`Connected to Bluetooth printer: ${printer.device.name || 'BT Printer'}`, 'success');
        
        // Also switch printer type to bluetooth automatically if not already
        if (printerType !== 'bluetooth') {
          setPrinterType('bluetooth');
        }
        return true;
      }
      return false;
    } catch (err) {
      console.error('Bluetooth Connect Error:', err);
      showToast(err instanceof Error ? err.message : 'Failed to connect to Bluetooth printer', 'error');
      return false;
    }
  }, [printerType, setPrinterType, setBluetoothPrinter, showToast]);

  // Display & Dark Theme State: SokoPoS defaults primarily to High-Contrast Light Mode
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.DARK_MODE);
    if (saved !== null) {
      return saved === 'true';
    }
    // SokoPoS is primarily availed in Light mode by default
    return false;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DARK_MODE, String(isDarkMode));
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.setAttribute('data-theme', 'light');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      soundFx.playBeep(next ? 520 : 680, 0.05);
      showToast(
        next
          ? 'Switched to Low-Glare Dark Mode (Dim Retail)'
          : 'Switched to High-Contrast Light Mode',
        'info'
      );
      return next;
    });
  };

  const openBusinessSettings = (initialTab: 'profile' | 'branches' | 'billing' | 'settlement' | 'tax' | 'loyalty' | 'pricing' | 'accounts' | 'credentials' | 'appearance' | 'hardware' | 'reset' = 'profile') => {
    if (initialTab === 'pricing') {
      openPricingPage();
      return;
    }
    setBusinessSettingsDefaultTab(initialTab);
    setIsBusinessSettingsOpen(true);
  };

  const openTaxAndEtimsTab = useCallback((tab: 'setup' | 'queue' | 'vat3' | 'sku_audit') => {
    setTaxPanelDefaultTab(tab);
    setShouldFocusEtimsQueue(tab === 'queue');
    setBusinessSettingsDefaultTab('tax');
    setIsBusinessSettingsOpen(true);
  }, []);

  const openEtimsRetryQueue = useCallback(() => {
    openTaxAndEtimsTab('queue');
  }, [openTaxAndEtimsTab]);

  const clearFocusEtimsQueue = useCallback(() => {
    setShouldFocusEtimsQueue(false);
  }, []);

  const applyBusinessLocalUpdate = (
    businessId: string,
    updates: Partial<Business>,
    syncToFirestore = false
  ) => {
    if (!businessId) return;
    setBusinesses((prev) =>
      prev.map((b) => (b.id === businessId ? { ...b, ...updates } : b))
    );
    if (syncToFirestore && isOnline) {
      updateBusinessInFirestore(businessId, updates).catch((err) =>
        console.warn('Firestore business fallback sync:', err)
      );
    }
  };

  const applyLocationLocalUpdate = (locationId: string, updates: Partial<Location>) => {
    if (!locationId) return;
    setAllLocations((prev) =>
      prev.map((loc) => (loc.id === locationId ? { ...loc, ...updates } : loc))
    );
  };

  const updateBusinessProfile = (updates: Partial<Business>) => {
    if (!currentBusiness) return;

    const isOwnerActing =
      isSuperAdmin ||
      currentUser?.role === 'business_owner' ||
      (Boolean(currentUser?.email) &&
        currentUser?.email?.toLowerCase() === currentBusiness.ownerEmail?.toLowerCase());

    if (!isSuperAdmin) {
      if (
        updates.currency !== undefined &&
        updates.currency !== currentBusiness.currency &&
        !requireCapability('multiCurrency')
      ) {
        return;
      }
      if (updates.taxSettings !== undefined) {
        const hasDynamicRules =
          Boolean(updates.taxSettings.enableDynamicCategoryTax) ||
          Boolean(updates.taxSettings.enableDynamicRegionalTax) ||
          (updates.taxSettings.rules?.some((r) => !r.isDefault && r.isActive) ?? false);
        if (hasDynamicRules && !requireCapability('advancedTaxRules')) {
          return;
        }
        const wantsEtimsEnabled = updates.taxSettings.autoTransmitEtims === true;
        const prevTs = currentBusiness.taxSettings;
        const changesDigitaxConfig =
          (updates.taxSettings.digitaxEnvironment !== undefined &&
            updates.taxSettings.digitaxEnvironment !== (prevTs?.digitaxEnvironment || 'sandbox')) ||
          (updates.taxSettings.digitaxBranchId !== undefined &&
            updates.taxSettings.digitaxBranchId !== (prevTs?.digitaxBranchId || '')) ||
          (updates.taxSettings.generateKraQr === true && prevTs?.generateKraQr !== true);
        if (
          (wantsEtimsEnabled || changesDigitaxConfig) &&
          !isTenantEtimsEligible(currentBusiness, pricingTiersRef.current)
        ) {
          requireCapability('etimsTransmission');
          return;
        }
      }
      if (updates.hardwareSettings !== undefined) {
        const prevHw = currentBusiness.hardwareSettings || {};
        const nextHw = updates.hardwareSettings;
        const customizationChanged =
          (nextHw.printerHeaderNote !== undefined && nextHw.printerHeaderNote !== (prevHw.printerHeaderNote || '')) ||
          (nextHw.printerFooterNote !== undefined && nextHw.printerFooterNote !== (prevHw.printerFooterNote || '')) ||
          (nextHw.receiptHeaderAlignment !== undefined && nextHw.receiptHeaderAlignment !== prevHw.receiptHeaderAlignment) ||
          (nextHw.receiptFooterAlignment !== undefined && nextHw.receiptFooterAlignment !== prevHw.receiptFooterAlignment) ||
          (nextHw.receiptLogoPosition !== undefined && nextHw.receiptLogoPosition !== prevHw.receiptLogoPosition) ||
          (nextHw.receiptLogoSize !== undefined && nextHw.receiptLogoSize !== prevHw.receiptLogoSize) ||
          (nextHw.showReceiptBranchAddress !== undefined && nextHw.showReceiptBranchAddress !== prevHw.showReceiptBranchAddress) ||
          (nextHw.showReceiptTaxPin !== undefined && nextHw.showReceiptTaxPin !== prevHw.showReceiptTaxPin) ||
          (nextHw.showReceiptBarcode !== undefined && nextHw.showReceiptBarcode !== prevHw.showReceiptBarcode);
        if (customizationChanged && !isOwnerActing) {
          showToast('Only the store owner can customize receipt headers, footers, and logo positioning.', 'error');
          return;
        }
      }

      const taxNumberChanged =
        (updates.taxNumber !== undefined && updates.taxNumber !== currentBusiness.taxNumber) ||
        (updates.taxSettings?.taxNumber !== undefined &&
          updates.taxSettings.taxNumber !== currentBusiness.taxSettings?.taxNumber);
      if (taxNumberChanged && !isOwnerActing) {
        showToast('Only the store owner or Super Admin can modify the registered KRA PIN.', 'error');
        return;
      }
    }

    // Validate store KRA PIN updates (anti-forgery format + production anti-placeholder guard)
    const effectiveEnv =
      updates.taxSettings?.digitaxEnvironment ||
      currentBusiness.taxSettings?.digitaxEnvironment ||
      'sandbox';

    let normalizedTopPin: string | undefined;
    if (updates.taxNumber !== undefined) {
      const check = validateKraPinStrict(updates.taxNumber, {
        required: false,
        allowPlaceholderInSandbox: effectiveEnv === 'sandbox',
      });
      if (!check.isValid) {
        showToast(check.reason || 'Invalid Store KRA PIN format.', 'error');
        return;
      }
      normalizedTopPin = check.normalized || '';
    }

    let normalizedTaxSettings = updates.taxSettings;
    if (updates.taxSettings !== undefined) {
      const settingsPin = updates.taxSettings.taxNumber;
      const check = validateKraPinStrict(settingsPin, {
        required: false,
        allowPlaceholderInSandbox: effectiveEnv === 'sandbox',
      });
      if (!check.isValid) {
        showToast(check.reason || 'Invalid KRA Tax PIN format.', 'error');
        return;
      }
      const nextPin = check.normalized || '';
      const pinChanged = nextPin !== (currentBusiness.taxSettings?.taxNumber || '').trim().toUpperCase();
      normalizedTaxSettings = {
        ...updates.taxSettings,
        taxNumber: nextPin,
        taxPinVerificationStatus:
          updates.taxSettings.taxPinVerificationStatus ||
          (pinChanged
            ? check.isPlaceholder
              ? 'sandbox_placeholder'
              : 'unverified'
            : currentBusiness.taxSettings?.taxPinVerificationStatus),
      };
      if (normalizedTopPin === undefined && settingsPin !== undefined) {
        normalizedTopPin = nextPin;
      }
    }

    // Never allow non-super-admins to tamper with protected billing/plan fields via profile updates
    const baseSafeUpdates: Partial<Business> = isSuperAdmin
      ? updates
      : (() => {
          const { plan: _p, status: _s, subscription: _sub, ...rest } = updates;
          return rest;
        })();

    const effectiveNextPin =
      normalizedTopPin !== undefined
        ? normalizedTopPin
        : normalizedTaxSettings?.taxNumber !== undefined
        ? normalizedTaxSettings.taxNumber
        : currentBusiness.taxNumber;
    const pinOrVerificationTouched =
      normalizedTopPin !== undefined ||
      normalizedTaxSettings?.taxNumber !== undefined ||
      'kraPinVerification' in updates;
    const nextKraVerification = pinOrVerificationTouched
      ? applyKraPinResetOnEdit(
          effectiveNextPin,
          currentBusiness.kraPinVerification,
          updates.kraPinVerification
        )
      : undefined;

    const safeUpdates: Partial<Business> = {
      ...baseSafeUpdates,
      ...(normalizedTopPin !== undefined ? { taxNumber: normalizedTopPin } : {}),
      ...(normalizedTaxSettings !== undefined ? { taxSettings: normalizedTaxSettings } : {}),
      ...(pinOrVerificationTouched ? { kraPinVerification: nextKraVerification } : {}),
    };

    if (Object.keys(safeUpdates).length === 0) return;

    const oldBiz = currentBusiness;
    const updatedBiz: Business = { ...oldBiz, ...safeUpdates };

    setBusinesses((prev) =>
      prev.map((b) => (b.id === activeBusinessId ? updatedBiz : b))
    );
    if (safeUpdates.taxNumber !== undefined) {
      setAllLocations((prev) =>
        prev.map((loc) =>
          loc.businessId === activeBusinessId ? { ...loc, taxId: safeUpdates.taxNumber || '' } : loc
        )
      );
    }
    if (isOnline) {
      updateBusinessInFirestore(activeBusinessId, safeUpdates).catch((err) =>
        console.warn('Firestore business update:', err)
      );
    }
    if (isSuperAdmin) {
      logSuperAdminAction(
        activeBusinessId,
        'business',
        activeBusinessId,
        'update',
        `Updated business profile for ${updatedBiz.name}`,
        oldBiz,
        updatedBiz
      );
    }
    showToast(`Business profile updated for ${updatedBiz.name}`, 'success');
  };

  const saveBusinessBrandingLogo = async (branding: BusinessBrandingSettings | null): Promise<void> => {
    if (!currentBusiness) return;
    const oldBiz = currentBusiness;
    const prevUrl = oldBiz.brandingSettings?.logoUrl || null;
    const prevR2Key =
      oldBiz.brandingSettings?.r2ObjectKey ||
      extractR2KeyFromUrl(prevUrl) ||
      readCachedTenantLogo(activeBusinessId)?.r2ObjectKey ||
      null;

    const cleanLogoUrl = branding ? sanitizeBrandingUrlForRead(branding.logoUrl) : null;
    const nextR2Key = cleanLogoUrl
      ? (branding?.r2ObjectKey ?? extractR2KeyFromUrl(cleanLogoUrl))
      : null;

    const nextBranding: BusinessBrandingSettings = branding
      ? {
          logoUrl: cleanLogoUrl,
          r2ObjectKey: nextR2Key,
          logoFileName: branding.logoFileName,
          aspectRatio: branding.aspectRatio || '4:1',
          width: branding.width || 400,
          height: branding.height || 100,
          updatedAt: branding.updatedAt || new Date().toISOString(),
          updatedBy: branding.updatedBy || currentUser?.email || currentBusiness.ownerEmail,
        }
      : {
          logoUrl: null,
          r2ObjectKey: null,
          logoFileName: undefined,
          aspectRatio: '4:1',
          width: 400,
          height: 100,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUser?.email || currentBusiness.ownerEmail,
        };

    const updatedBiz: Business = {
      ...oldBiz,
      brandingSettings: nextBranding,
    };

    setBusinesses((prev) =>
      prev.map((b) => (b.id === activeBusinessId ? updatedBiz : b))
    );

    if (cleanLogoUrl && activeBusinessId !== 'biz-demo') {
      writeCachedTenantLogo(activeBusinessId, {
        url: cleanLogoUrl,
        r2ObjectKey: nextR2Key,
        logoFileName: nextBranding.logoFileName,
        width: nextBranding.width,
        height: nextBranding.height,
        aspectRatio: nextBranding.aspectRatio,
        updatedAt: nextBranding.updatedAt,
      });
    } else if (activeBusinessId !== 'biz-demo') {
      writeCachedTenantLogo(activeBusinessId, null);
    }

    if (isOnline && activeBusinessId !== 'biz-demo') {
      try {
        await updateBusinessInFirestore(activeBusinessId, {
          brandingSettings: nextBranding,
        });
      } catch (err) {
        setBusinesses((prev) =>
          prev.map((b) => (b.id === activeBusinessId ? oldBiz : b))
        );
        throw err;
      }

      if (prevR2Key && prevR2Key !== nextR2Key) {
        void deleteR2Object({
          scope: 'tenant',
          businessId: activeBusinessId,
          objectKey: prevR2Key,
        });
      }
      if (prevUrl && prevUrl !== cleanLogoUrl) {
        void evictBrandingAssetCache(prevUrl, [cleanLogoUrl]);
      }
    }
  };

  const uploadBusinessBrandingLogoBlob = async (params: {
    blob: Blob;
    fileName: string;
    contentType: string;
    width: number;
    height: number;
    aspectRatio: string;
  }): Promise<BusinessBrandingSettings> => {
    if (!currentBusiness) {
      throw new Error('No active business selected.');
    }
    if (activeBusinessId === 'biz-demo' || isDemoSession) {
      throw new Error('Demo store logos cannot be uploaded to Cloudflare R2.');
    }
    const previousKey =
      currentBusiness.brandingSettings?.r2ObjectKey ||
      extractR2KeyFromUrl(currentBusiness.brandingSettings?.logoUrl) ||
      null;

    const uploaded = await uploadTenantLogoToR2({
      businessId: activeBusinessId,
      blob: params.blob,
      fileName: params.fileName,
      contentType: params.contentType,
      previousObjectKey: previousKey,
    });

    const nextBranding: BusinessBrandingSettings = {
      logoUrl: uploaded.publicUrl,
      r2ObjectKey: uploaded.objectKey,
      logoFileName: params.fileName.slice(0, 160),
      aspectRatio: params.aspectRatio,
      width: params.width,
      height: params.height,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email || currentBusiness.ownerEmail,
    };

    await saveBusinessBrandingLogo(nextBranding);
    return nextBranding;
  };

  const resolvedManualMpesa = useMemo<ResolvedManualMpesaConfig>(() => {
    const storeCached = readCachedMpesaSticker(currentBusiness?.id, null);
    const branchCached = readCachedMpesaSticker(currentBusiness?.id, currentLocation?.id);
    return resolveEffectiveManualMpesa(currentBusiness, currentLocation, {
      storeStickerUrl: storeCached?.url || null,
      branchStickerUrl: branchCached?.url || null,
    });
  }, [currentBusiness, currentLocation]);

  const assertOwnerForManualMpesa = useCallback((): void => {
    if (!currentBusiness) {
      throw new Error('No active business selected.');
    }
    const isVerifiedOwner =
      isSuperAdmin ||
      (currentUser?.authProvider !== 'credentials' &&
        (currentUser?.role === 'business_owner' ||
          currentUser?.isBusinessOwner ||
          (Boolean(currentUser?.email) &&
            Boolean(currentBusiness.ownerEmail) &&
            currentUser?.email?.toLowerCase() === currentBusiness.ownerEmail?.toLowerCase())));
    if (!isVerifiedOwner) {
      throw new Error('Only the Business Owner can modify Manual M-Pesa payment details or Safaricom stickers.');
    }
  }, [currentBusiness, currentUser, isSuperAdmin]);

  const saveBusinessManualMpesaSettings = async (
    config: ManualMpesaConfig
  ): Promise<ManualMpesaConfig> => {
    assertOwnerForManualMpesa();
    if (!currentBusiness) {
      throw new Error('No active business selected.');
    }

    const oldBiz = currentBusiness;
    const prevUrl = oldBiz.manualMpesaSettings?.stickerUrl || null;
    const prevR2Key =
      oldBiz.manualMpesaSettings?.stickerR2Key ||
      extractR2KeyFromUrl(prevUrl) ||
      readCachedMpesaSticker(activeBusinessId, null)?.r2ObjectKey ||
      null;

    const cleanConfig: ManualMpesaConfig = sanitizeManualMpesaForFirestore(
      {
        ...config,
        enabled: true,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser?.email || currentBusiness.ownerEmail,
      },
      activeBusinessId,
      { isBranch: false }
    ) || {
      enabled: true,
      mode: 'buy_goods',
      tillNumber: '',
      paybillNumber: '',
      accountNumber: '',
      stickerUrl: null,
      stickerR2Key: null,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email || currentBusiness.ownerEmail,
    };

    const updatedBiz: Business = {
      ...oldBiz,
      manualMpesaSettings: cleanConfig,
    };

    setBusinesses((prev) =>
      prev.map((b) => (b.id === activeBusinessId ? updatedBiz : b))
    );

    if (cleanConfig.stickerUrl && activeBusinessId !== 'biz-demo') {
      writeCachedMpesaSticker(activeBusinessId, null, {
        url: cleanConfig.stickerUrl,
        r2ObjectKey: cleanConfig.stickerR2Key,
        fileName: cleanConfig.stickerFileName,
        width: cleanConfig.stickerWidth,
        height: cleanConfig.stickerHeight,
        aspectRatio: cleanConfig.stickerAspectRatio,
        updatedAt: cleanConfig.updatedAt,
      });
    } else if (activeBusinessId !== 'biz-demo') {
      writeCachedMpesaSticker(activeBusinessId, null, null);
    }

    if (isOnline && activeBusinessId !== 'biz-demo') {
      try {
        await updateBusinessInFirestore(activeBusinessId, {
          manualMpesaSettings: cleanConfig,
        });
      } catch (err) {
        setBusinesses((prev) =>
          prev.map((b) => (b.id === activeBusinessId ? oldBiz : b))
        );
        throw err;
      }

      if (prevR2Key && prevR2Key !== cleanConfig.stickerR2Key) {
        void deleteR2Object({
          scope: 'tenant',
          assetSlot: 'mpesa_sticker',
          businessId: activeBusinessId,
          objectKey: prevR2Key,
        });
      }
      if (prevUrl && prevUrl !== cleanConfig.stickerUrl) {
        void evictBrandingAssetCache(prevUrl, cleanConfig.stickerUrl ? [cleanConfig.stickerUrl] : []);
      }
    }

    if (isSuperAdmin) {
      logSuperAdminAction(
        activeBusinessId,
        'business',
        activeBusinessId,
        'update',
        `Updated store default manual M-Pesa settings for ${updatedBiz.name}`,
        oldBiz.manualMpesaSettings,
        cleanConfig
      );
    }
    logAdminActivity({
      category: 'security',
      action: 'update_manual_mpesa_store_default',
      description: `Saved store default Manual M-Pesa (${cleanConfig.mode === 'buy_goods' ? `Till ${cleanConfig.tillNumber || 'unset'}` : `Paybill ${cleanConfig.paybillNumber || 'unset'}`})`,
      recordType: 'business',
      recordId: activeBusinessId,
      beforeValue: oldBiz.manualMpesaSettings,
      afterValue: cleanConfig,
    });

    return cleanConfig;
  };

  const saveLocationManualMpesaSettings = async (
    locationId: string,
    config: ManualMpesaConfig
  ): Promise<ManualMpesaConfig> => {
    assertOwnerForManualMpesa();
    const oldLoc = allLocations.find((l) => l.id === locationId);
    if (!oldLoc) {
      throw new Error('Selected store branch was not found.');
    }

    const bizId = oldLoc.businessId || activeBusinessId;
    const prevUrl = oldLoc.manualMpesaSettings?.stickerUrl || null;
    const prevR2Key =
      oldLoc.manualMpesaSettings?.stickerR2Key ||
      extractR2KeyFromUrl(prevUrl) ||
      readCachedMpesaSticker(bizId, locationId)?.r2ObjectKey ||
      null;

    const cleanConfig: ManualMpesaConfig = sanitizeManualMpesaForFirestore(
      {
        ...config,
        enabled: Boolean(config.useBranchOverride),
        useBranchOverride: Boolean(config.useBranchOverride),
        updatedAt: new Date().toISOString(),
        updatedBy: currentUser?.email || currentBusiness?.ownerEmail,
      },
      bizId,
      { isBranch: true }
    ) || {
      enabled: false,
      useBranchOverride: false,
      inheritStoreSticker: true,
      mode: 'buy_goods',
      tillNumber: '',
      paybillNumber: '',
      accountNumber: '',
      stickerUrl: null,
      stickerR2Key: null,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email || currentBusiness?.ownerEmail,
    };

    const updatedLoc: Location = {
      ...oldLoc,
      manualMpesaSettings: cleanConfig,
      mpesaType: cleanConfig.useBranchOverride ? cleanConfig.mode : currentBusiness?.manualMpesaSettings?.mode || 'buy_goods',
      mpesaTill: cleanConfig.useBranchOverride ? cleanConfig.tillNumber : '',
      mpesaPaybill: cleanConfig.useBranchOverride ? cleanConfig.paybillNumber : '',
      mpesaAccount: cleanConfig.useBranchOverride ? cleanConfig.accountNumber : '',
      isPendingCloudSync: !isOnline,
    };

    setAllLocations((prev) =>
      prev.map((l) => (l.id === locationId ? updatedLoc : l))
    );

    if (cleanConfig.stickerUrl && bizId !== 'biz-demo') {
      writeCachedMpesaSticker(bizId, locationId, {
        url: cleanConfig.stickerUrl,
        r2ObjectKey: cleanConfig.stickerR2Key,
        fileName: cleanConfig.stickerFileName,
        width: cleanConfig.stickerWidth,
        height: cleanConfig.stickerHeight,
        aspectRatio: cleanConfig.stickerAspectRatio,
        updatedAt: cleanConfig.updatedAt,
      });
    } else if (bizId !== 'biz-demo') {
      writeCachedMpesaSticker(bizId, locationId, null);
    }

    if (isOnline && bizId !== 'biz-demo') {
      try {
        await saveLocationToFirestore(updatedLoc);
      } catch (err) {
        setAllLocations((prev) =>
          prev.map((l) => (l.id === locationId ? oldLoc : l))
        );
        throw err;
      }

      if (prevR2Key && prevR2Key !== cleanConfig.stickerR2Key) {
        void deleteR2Object({
          scope: 'tenant',
          assetSlot: 'mpesa_sticker',
          businessId: bizId,
          objectKey: prevR2Key,
        });
      }
      if (prevUrl && prevUrl !== cleanConfig.stickerUrl) {
        void evictBrandingAssetCache(prevUrl, cleanConfig.stickerUrl ? [cleanConfig.stickerUrl] : []);
      }
    } else if (bizId !== 'biz-demo') {
      void queueMutationToOutbox({
        businessId: bizId,
        collectionName: 'locations',
        docId: locationId,
        operation: 'upsert',
        payload: updatedLoc,
        label: `Branch Manual M-Pesa (${updatedLoc.name})`,
      });
    }

    logAdminActivity({
      category: 'branch',
      action: 'update_manual_mpesa_branch',
      description: cleanConfig.useBranchOverride
        ? `Updated branch Manual M-Pesa override for ${updatedLoc.name}`
        : `Reset ${updatedLoc.name} to inherit store default Manual M-Pesa`,
      recordType: 'location',
      recordId: locationId,
      beforeValue: oldLoc.manualMpesaSettings,
      afterValue: cleanConfig,
    });

    return cleanConfig;
  };

  const uploadManualMpesaStickerBlob = async (params: {
    locationId?: string | null;
    blob: Blob;
    fileName: string;
    contentType: string;
    width: number;
    height: number;
    aspectRatio: string;
    previousObjectKey?: string | null;
    onProgress?: (pct: number) => void;
  }) => {
    assertOwnerForManualMpesa();
    if (!currentBusiness) {
      throw new Error('No active business selected.');
    }
    if (activeBusinessId === 'biz-demo' || isDemoSession) {
      throw new Error('Demo store stickers cannot be uploaded to Cloudflare R2.');
    }

    const uploaded = await uploadManualMpesaStickerToR2({
      businessId: activeBusinessId,
      locationId: params.locationId,
      blob: params.blob,
      fileName: params.fileName,
      contentType: params.contentType,
      width: params.width,
      height: params.height,
      aspectRatio: params.aspectRatio,
      previousObjectKey: params.previousObjectKey,
      onProgress: params.onProgress,
    });

    return {
      stickerUrl: uploaded.publicUrl,
      stickerR2Key: uploaded.objectKey,
      stickerFileName: params.fileName.slice(0, 160),
      stickerWidth: params.width,
      stickerHeight: params.height,
      stickerAspectRatio: params.aspectRatio,
    };
  };

  // Sync active business logo URL and Safaricom M-Pesa stickers from Firestore into persistent local/offline caches
  useEffect(() => {
    if (!currentBusiness || currentBusiness.id === 'biz-demo' || isDemoSession) return;
    const branding = currentBusiness.brandingSettings;
    if (branding) {
      const cleanUrl = sanitizeBrandingUrlForRead(branding.logoUrl);
      if (cleanUrl) {
        writeCachedTenantLogo(currentBusiness.id, {
          url: cleanUrl,
          r2ObjectKey: branding.r2ObjectKey ?? extractR2KeyFromUrl(cleanUrl),
          logoFileName: branding.logoFileName,
          width: branding.width,
          height: branding.height,
          aspectRatio: branding.aspectRatio,
          updatedAt: branding.updatedAt,
        });
        void warmBrandingAssetCache(cleanUrl);
      } else if (branding.logoUrl === null) {
        writeCachedTenantLogo(currentBusiness.id, null);
      }
    }

    const storeManual = currentBusiness.manualMpesaSettings;
    if (storeManual) {
      const cleanStickerUrl = sanitizeBrandingUrlForRead(storeManual.stickerUrl);
      if (cleanStickerUrl) {
        writeCachedMpesaSticker(currentBusiness.id, null, {
          url: cleanStickerUrl,
          r2ObjectKey: storeManual.stickerR2Key ?? extractR2KeyFromUrl(cleanStickerUrl),
          fileName: storeManual.stickerFileName,
          width: storeManual.stickerWidth,
          height: storeManual.stickerHeight,
          aspectRatio: storeManual.stickerAspectRatio,
          updatedAt: storeManual.updatedAt,
        });
        void warmBrandingAssetCache(cleanStickerUrl);
      } else if (storeManual.stickerUrl === null) {
        writeCachedMpesaSticker(currentBusiness.id, null, null);
      }
    }

    allLocations
      .filter((loc) => loc.businessId === currentBusiness.id)
      .forEach((loc) => {
        const branchManual = loc.manualMpesaSettings;
        if (!branchManual) return;
        const cleanBranchSticker = sanitizeBrandingUrlForRead(branchManual.stickerUrl);
        if (cleanBranchSticker) {
          writeCachedMpesaSticker(currentBusiness.id, loc.id, {
            url: cleanBranchSticker,
            r2ObjectKey: branchManual.stickerR2Key ?? extractR2KeyFromUrl(cleanBranchSticker),
            fileName: branchManual.stickerFileName,
            width: branchManual.stickerWidth,
            height: branchManual.stickerHeight,
            aspectRatio: branchManual.stickerAspectRatio,
            updatedAt: branchManual.updatedAt,
          });
          void warmBrandingAssetCache(cleanBranchSticker);
        } else if (branchManual.stickerUrl === null) {
          writeCachedMpesaSticker(currentBusiness.id, loc.id, null);
        }
      });
  }, [
    currentBusiness,
    allLocations,
    isDemoSession,
  ]);

  const recordMerchantLegalConsent = async (): Promise<BusinessLegalConsent> => {
    if (!currentUser || !currentBusiness) {
      throw new Error('Active merchant session and business setup are required.');
    }
    if (isDemoSession || currentBusiness.id === 'biz-demo') {
      throw new Error('Legal onboarding consent is only required for live merchant accounts.');
    }
    if (!isOnline) {
      throw new Error('You appear to be offline. Reconnect to the internet so your consent can be recorded in Firestore.');
    }
    if (!auth.currentUser) {
      throw new Error('Verified cloud authentication is required before recording legal consent. Please sign in with your merchant Google or email account.');
    }
    const isAdminEmail = isVerifiedSuperAdminForUid(auth.currentUser.uid);
    if (!auth.currentUser.emailVerified && !isAdminEmail) {
      throw new Error('Please verify your email address before completing initial legal setup.');
    }

    const consentRecord: BusinessLegalConsent = {
      termsAccepted: true,
      asIsWarrantyAcknowledged: true,
      operationalRisksAccepted: true,
      termsVersion: LEGAL_ENTITY.lastRevised,
      privacyPolicyVersion: LEGAL_ENTITY.lastRevised,
      entityName: LEGAL_ENTITY.companyName,
      acceptedAt: new Date().toISOString(),
      acceptedByUid: auth.currentUser.uid,
      acceptedByEmail: (auth.currentUser.email || currentUser.email || currentBusiness.ownerEmail).trim().toLowerCase(),
      acceptedByName: currentUser.name || currentBusiness.ownerName || auth.currentUser.displayName || 'Merchant Owner',
    };

    await saveBusinessLegalConsentToFirestore(currentBusiness, consentRecord);

    setBusinesses((prev) =>
      prev.map((b) =>
        b.id === currentBusiness.id ? { ...b, legalConsent: consentRecord } : b
      )
    );

    logAdminActivity({
      category: 'security',
      action: 'merchant_legal_consent_recorded',
      description: `Recorded Sokoplus Horizon Terms of Service (${LEGAL_ENTITY.lastRevised}), AS-IS disclaimer, and operational risk acknowledgements in Firestore for "${currentBusiness.name}"`,
      recordType: 'business',
      recordId: currentBusiness.id,
      afterValue: consentRecord,
    });

    soundFx.playSuccess();
    showToast(`Legal agreement recorded in cloud. POS access unlocked for ${currentBusiness.name}.`, 'success');
    return consentRecord;
  };

  const updateBusinessStatus = async (businessId: string, status: 'active' | 'suspended'): Promise<void> => {
    const targetBiz = businesses.find((b) => b.id === businessId);
    if (!targetBiz) return;

    const oldStatus = targetBiz.status;
    const updatedBiz: Business = { ...targetBiz, status };

    setBusinesses((prev) =>
      prev.map((b) => (b.id === businessId ? updatedBiz : b))
    );

    if (isOnline) {
      updateBusinessInFirestore(businessId, { status }).catch((err) =>
        console.warn('Firestore business status update:', err)
      );
    }

    if (isSuperAdmin) {
      logSuperAdminAction(
        businessId,
        'business',
        businessId,
        'update',
        status === 'active'
          ? `Super-admin activated POS access subscription for "${targetBiz.name}"`
          : `Super-admin suspended POS access for "${targetBiz.name}" (manual subscription suspension)`,
        { status: oldStatus },
        { status }
      );
    }

    logAdminActivity({
      category: 'system',
      action: status === 'active' ? 'activate_subscription' : 'suspend_subscription',
      description: status === 'active'
        ? `Activated POS access for business "${targetBiz.name}" (${targetBiz.code})`
        : `Deactivated POS access for business "${targetBiz.name}" (${targetBiz.code})`,
      recordType: 'business',
      recordId: businessId,
      beforeValue: { status: oldStatus },
      afterValue: { status },
    });

    soundFx.playSuccess();
    showToast(
      status === 'active'
        ? `POS access enabled for ${targetBiz.name}`
        : `POS access suspended for ${targetBiz.name}`,
      status === 'active' ? 'success' : 'warning'
    );
  };

  const updateBusinessPlan = async (
    businessId: string,
    plan: BusinessPlanTier,
    reason?: string
  ): Promise<void> => {
    if (!isSuperAdmin) {
      showToast('Access denied: Only verified M-Pesa subscription checkout or Authorized Platform Support can change subscription tiers.', 'error');
      return;
    }
    const targetBiz = businesses.find((b) => b.id === businessId);
    if (!targetBiz) return;

    const cleanReason = (reason || '').trim();
    const oldPlan = targetBiz.plan;
    const oldSubscription = targetBiz.subscription ? { ...targetBiz.subscription } : null;
    const nowIso = new Date().toISOString();
    const existingExpiryMs = targetBiz.subscription?.expiresAt
      ? new Date(targetBiz.subscription.expiresAt).getTime()
      : 0;
    const preservedOrExtendedExpiry =
      Number.isFinite(existingExpiryMs) && existingExpiryMs > Date.now()
        ? targetBiz.subscription!.expiresAt
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const updatedSubscription =
      plan === 'free'
        ? targetBiz.subscription
          ? {
              status: targetBiz.subscription.status === 'expired' ? ('expired' as const) : ('active' as const),
              plan: 'free' as const,
              planId: 'free',
              ...(targetBiz.subscription.activatedAt ? { activatedAt: targetBiz.subscription.activatedAt } : {}),
              ...(targetBiz.subscription.expiresAt ? { expiresAt: targetBiz.subscription.expiresAt } : {}),
              ...(targetBiz.subscription.lastPaymentReference
                ? { lastPaymentReference: targetBiz.subscription.lastPaymentReference }
                : {}),
              paymentProvider: 'super_admin_override',
            }
          : undefined
        : (() => {
            const canonicalTier: 'starter' | 'business' | 'premium' =
              plan === 'professional'
                ? 'business'
                : plan === 'enterprise'
                ? 'premium'
                : plan;
            return {
              status: 'active' as const,
              plan: canonicalTier,
              planId: canonicalTier,
              activatedAt: nowIso,
              expiresAt: preservedOrExtendedExpiry,
              lastPaymentReference:
                targetBiz.subscription?.lastPaymentReference || `ADMIN-OVERRIDE-${Date.now()}`,
              paymentProvider: 'super_admin_override',
            };
          })();

    const updatedBiz: Business = {
      ...targetBiz,
      plan,
      ...(updatedSubscription ? { subscription: updatedSubscription } : {}),
    };

    setBusinesses((prev) =>
      prev.map((b) => (b.id === businessId ? updatedBiz : b))
    );

    if (isOnline) {
      updateBusinessInFirestore(businessId, {
        plan,
        ...(updatedSubscription ? { subscription: updatedSubscription } : {}),
      }).catch((err) =>
        console.warn('Firestore business plan update error:', err)
      );
    }

    const auditSummary = `Changed subscription tier for "${targetBiz.name}" from ${oldPlan} to ${plan}${
      cleanReason ? ` (Reason: ${cleanReason})` : ''
    }`;

    if (isSuperAdmin) {
      logSuperAdminAction(
        businessId,
        'business',
        businessId,
        'update',
        auditSummary,
        {
          plan: oldPlan,
          subscription: oldSubscription,
        },
        {
          plan,
          subscription: updatedSubscription || null,
          reason: cleanReason || 'Super Admin manual plan tier override',
          overriddenBy: currentUser?.email || PLATFORM_SUPPORT_EMAIL,
        }
      );
    }

    logAdminActivity({
      category: 'system',
      action: 'change_plan',
      description: `Updated plan from ${oldPlan?.toUpperCase()} to ${plan.toUpperCase()} for "${targetBiz.name}"${
        cleanReason ? ` — ${cleanReason}` : ''
      }`,
      recordType: 'business',
      recordId: businessId,
      beforeValue: { plan: oldPlan, subscription: oldSubscription },
      afterValue: {
        plan,
        subscription: updatedSubscription || null,
        reason: cleanReason || 'Super Admin manual plan tier override',
      },
    });

    soundFx.playSuccess();
    showToast(`Subscription plan updated to ${plan.toUpperCase()} for ${targetBiz.name}`, 'success');
  };

  // Retail Domain Accent Palette System
  const [retailTheme, setRetailThemeState] = useState<RetailTheme>(() => {
    const tenantSaved = localStorage.getItem(STORAGE_KEYS.getTenantRetailThemeKey(activeBusinessId));
    if (tenantSaved && ['classic', 'emerald', 'amber', 'burgundy', 'industrial'].includes(tenantSaved)) {
      return tenantSaved as RetailTheme;
    }
    return currentBusiness?.retailTheme || 'classic';
  });

  // Keep retailTheme synchronized with active tenant and currentBusiness profile
  useEffect(() => {
    const businessTheme = currentBusiness?.retailTheme;
    const tenantSaved = localStorage.getItem(STORAGE_KEYS.getTenantRetailThemeKey(activeBusinessId));
    const effectiveTheme: RetailTheme = businessTheme ||
      ((tenantSaved && ['classic', 'emerald', 'amber', 'burgundy', 'industrial'].includes(tenantSaved))
        ? (tenantSaved as RetailTheme)
        : 'classic');

    setRetailThemeState(effectiveTheme);
    document.documentElement.setAttribute('data-retail-theme', effectiveTheme);
  }, [currentBusiness?.retailTheme, activeBusinessId]);

  const setRetailTheme = async (theme: RetailTheme): Promise<void> => {
    if (!isSuperAdmin && theme !== 'classic' && !requireCapability('customReceiptBranding')) {
      return;
    }
    setRetailThemeState(theme);
    localStorage.setItem(STORAGE_KEYS.getTenantRetailThemeKey(activeBusinessId), theme);
    document.documentElement.setAttribute('data-retail-theme', theme);
    soundFx.playBeep(640, 0.05);

    if (currentBusiness) {
      updateBusinessProfile({ retailTheme: theme });
    }
  };

  const updateActiveUserCredentials = async (newPin?: string, newUsername?: string): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      let hashedPin: string | undefined;
      if (newPin && newPin.trim()) {
        hashedPin = await hashPinOnServer(newPin.trim());
      }

      // Update matching staff record scoped strictly to currentUser's business
      const matchedCashier = allSystemUsers.find(
        (u) =>
          u.businessId === currentUser.businessId &&
          (u.id === currentUser.id || u.username === currentUser.username)
      );
      if (matchedCashier) {
        const updates: Partial<Cashier> = {};
        if (hashedPin) updates.pin = hashedPin;
        if (newUsername && newUsername.trim()) updates.username = newUsername.trim().toLowerCase();
        await updateSystemUser(matchedCashier.id, updates);
      }

      // Update current user state
      setCurrentUser((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          ...(newUsername ? { username: newUsername.trim().toLowerCase() } : {}),
          ...(hashedPin ? { pin: hashedPin } : {}),
        };
      });

      showToast('Credentials updated successfully', 'success');
      return true;
    } catch (err) {
      console.error('Failed to update credentials:', err);
      showToast('Failed to update credentials', 'error');
      return false;
    }
  };
  // Package Subscription & Activation State
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState<boolean>(false);
  const [isAffiliateModalOpen, setIsAffiliateModalOpen] = useState<boolean>(false);

  useEffect(() => {
    captureReferralCodeFromUrl();
    void captureAndValidateReferralFromUrl();
    const handleRouteSync = () => {
      captureReferralCodeFromUrl();
      void captureAndValidateReferralFromUrl();
    };
    window.addEventListener('popstate', handleRouteSync);
    window.addEventListener('hashchange', handleRouteSync);
    window.addEventListener('sokopos-route-change', handleRouteSync);
    return () => {
      window.removeEventListener('popstate', handleRouteSync);
      window.removeEventListener('hashchange', handleRouteSync);
      window.removeEventListener('sokopos-route-change', handleRouteSync);
    };
  }, []);
  const [selectedCheckoutPlan, setSelectedCheckoutPlan] = useState<'free' | 'starter' | 'business' | 'premium'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem('sokopos_selected_checkout_pkg');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.plan && ['free', 'starter', 'business', 'premium'].includes(parsed.plan)) {
            return parsed.plan;
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    return 'business';
  });
  const [selectedCheckoutBilling, setSelectedCheckoutBilling] = useState<BillingCycle>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem('sokopos_selected_checkout_pkg');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (
            parsed?.billing === 'annual' ||
            parsed?.billing === 'monthly' ||
            parsed?.billing === 'one_time' ||
            parsed?.billing === 'maintenance' ||
            parsed?.billing === 'addon'
          ) {
            return parsed.billing;
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    return 'monthly';
  });
  const [selectedCheckoutAddOnKey, setSelectedCheckoutAddOnKey] = useState<AddOnCapabilityKey | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem('sokopos_selected_checkout_pkg');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (
            parsed?.addOnKey === 'loyaltyAndStoreCredit' ||
            parsed?.addOnKey === 'suppliers' ||
            parsed?.addOnKey === 'advancedReportsAndExport'
          ) {
            return parsed.addOnKey;
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    return null;
  });

  const selectCheckoutPackage = useCallback(
    (
      plan: 'free' | 'starter' | 'business' | 'premium',
      billing: BillingCycle = 'monthly',
      addOnKey: AddOnCapabilityKey | null = null
    ) => {
      setSelectedCheckoutPlan(plan);
      setSelectedCheckoutBilling(billing);
      setSelectedCheckoutAddOnKey(billing === 'addon' ? addOnKey : null);
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem(
            'sokopos_selected_checkout_pkg',
            JSON.stringify({ plan, billing, addOnKey: billing === 'addon' ? addOnKey : null })
          );
        } catch {
          // ignore storage errors
        }
      }
    },
    []
  );

  const [pendingCheckoutIntent, setPendingCheckoutIntentState] = useState<PendingCheckoutIntent | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem('sokopos_pending_checkout_intent');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.planId && Date.now() - (parsed.timestamp || 0) < 2 * 3600 * 1000) {
            return parsed;
          }
        }
      } catch {
        // ignore storage errors
      }
    }
    return null;
  });

  const setPendingCheckoutIntent = useCallback((intent: PendingCheckoutIntent | null) => {
    setPendingCheckoutIntentState(intent);
    if (typeof window !== 'undefined') {
      try {
        if (intent) {
          sessionStorage.setItem('sokopos_pending_checkout_intent', JSON.stringify(intent));
        } else {
          sessionStorage.removeItem('sokopos_pending_checkout_intent');
        }
      } catch {
        // ignore storage errors
      }
    }
  }, []);

  const clearPendingCheckoutIntent = useCallback(() => {
    setPendingCheckoutIntent(null);
  }, [setPendingCheckoutIntent]);

  const [checkoutAuthRequested, setCheckoutAuthRequested] = useState<boolean>(false);

  const requestCheckoutAuth = useCallback(
    (
      plan: 'starter' | 'business' | 'premium',
      billing: BillingCycle,
      planName: string,
      amountKes: number,
      addOnKey?: AddOnCapabilityKey
    ) => {
      selectCheckoutPackage(plan, billing, addOnKey || null);
      setPendingCheckoutIntent({
        planId: plan,
        billingCycle: billing,
        planName,
        amountKes,
        timestamp: Date.now(),
        ...(addOnKey ? { addOnKey } : {}),
      });
      setCheckoutAuthRequested(true);
    },
    [selectCheckoutPackage, setPendingCheckoutIntent]
  );

  // Keep any open unauthenticated checkout intent synchronized if live prices update
  useEffect(() => {
    if (!pendingCheckoutIntent) return;
    if (
      pendingCheckoutIntent.billingCycle === 'addon' ||
      pendingCheckoutIntent.billingCycle === 'maintenance'
    ) {
      return;
    }
    const liveTier = pricingTiers.find((t) => t.id === pendingCheckoutIntent.planId);
    if (!liveTier) return;
    const liveAmount =
      pendingCheckoutIntent.planId === 'free'
        ? (liveTier.consultationFee ?? 1999)
        : pendingCheckoutIntent.billingCycle === 'one_time'
        ? (liveTier.oneTimeLicensePrice ?? liveTier.annualPrice)
        : pendingCheckoutIntent.billingCycle === 'annual'
        ? liveTier.annualPrice
        : liveTier.monthlyPrice;
    if (
      liveAmount !== pendingCheckoutIntent.amountKes ||
      liveTier.name !== pendingCheckoutIntent.planName
    ) {
      setPendingCheckoutIntent({
        ...pendingCheckoutIntent,
        planName: liveTier.name,
        amountKes: liveAmount,
      });
    }
  }, [pricingTiers, pendingCheckoutIntent, setPendingCheckoutIntent]);

  // Dedicated Full-Page Pricing State (Seamless clean /pricing URL + legacy #pricing support)
  const [isPricingPageOpen, setIsPricingPageOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const path = normalizePathname(window.location.pathname);
      if (path === '/pricing') return true;
      return resolveLegacyHashToPath(window.location.hash) === '/pricing';
    }
    return false;
  });

  const openPricingPage = useCallback(() => {
    setIsBusinessSettingsOpen(false);
    setIsPricingPageOpen(true);
    if (typeof window !== 'undefined') {
      if (normalizePathname(window.location.pathname) !== '/pricing' || window.location.hash) {
        window.history.pushState(null, '', '/pricing');
        window.dispatchEvent(new Event('sokopos-route-change'));
      }
    }
  }, []);

  const closePricingPage = useCallback(() => {
    setIsPricingPageOpen(false);
    if (typeof window !== 'undefined') {
      const path = normalizePathname(window.location.pathname);
      const isPricingHash = resolveLegacyHashToPath(window.location.hash) === '/pricing';
      if (path === '/pricing' || isPricingHash) {
        const target = currentUser ? '/pos' : '/';
        window.history.pushState(null, '', target);
        window.dispatchEvent(new Event('sokopos-route-change'));
      }
    }
  }, [currentUser]);

  useEffect(() => {
    const syncPricingRoute = () => {
      if (typeof window === 'undefined') return;
      const path = normalizePathname(window.location.pathname);
      const legacyTarget = resolveLegacyHashToPath(window.location.hash);
      if (legacyTarget === '/pricing') {
        window.history.replaceState(null, '', '/pricing');
        setIsPricingPageOpen(true);
        window.dispatchEvent(new Event('sokopos-route-change'));
      } else {
        setIsPricingPageOpen(path === '/pricing');
      }
    };
    syncPricingRoute();
    window.addEventListener('popstate', syncPricingRoute);
    window.addEventListener('hashchange', syncPricingRoute);
    window.addEventListener('sokopos-route-change', syncPricingRoute);
    return () => {
      window.removeEventListener('popstate', syncPricingRoute);
      window.removeEventListener('hashchange', syncPricingRoute);
      window.removeEventListener('sokopos-route-change', syncPricingRoute);
    };
  }, []);

  const isSubscriptionActive = useMemo(() => {
    if (isSuperAdmin) return true;
    return entitlements.isActive;
  }, [isSuperAdmin, entitlements.isActive]);

  const activateBusinessSubscription = useCallback(
    async (
      businessId: string,
      plan: BusinessPlanTier,
      paymentReference?: string,
      preVerified?: VerifyPaymentResponse
    ): Promise<{ success: boolean; message: string }> => {
      const targetId = businessId || currentBusiness?.id;
      if (!targetId) return { success: false, message: 'No target business tenant found' };

      const normalizedTier = normalizePlanTier(plan);
      const now = new Date().toISOString();

      // Super-Admin override: direct administrative provisioning without payment gateway checkout
      if (isSuperAdmin && (!paymentReference || !paymentReference.startsWith('SOKO-'))) {
        const nextSubscription = {
          status: 'active' as const,
          plan: normalizedTier,
          planId: normalizedTier,
          activatedAt: now,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        };
        updateBusinessProfile({
          plan: normalizedTier,
          status: 'active',
          subscription: nextSubscription,
        });
        showToast(`Package "${formatTierDisplayName(normalizedTier)}" activated by Platform Support.`, 'success');
        return { success: true, message: `ADMIN-${Date.now()}` };
      }

      if (!paymentReference || !paymentReference.trim()) {
        showToast('A verified M-Pesa payment reference is required to activate a subscription.', 'error');
        return { success: false, message: 'Verified M-Pesa payment reference is required.' };
      }

      const cleanRef = paymentReference.trim();
      let verifyRes: VerifyPaymentResponse;
      if (
        preVerified &&
        preVerified.verified &&
        preVerified.status === 'success' &&
        (!preVerified.reference || preVerified.reference === cleanRef)
      ) {
        verifyRes = preVerified;
      } else {
        const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
        verifyRes = await verifyServerPayment(cleanRef, idToken);
      }

      if (!verifyRes.verified || verifyRes.status !== 'success') {
        const errMsg = verifyRes.error || verifyRes.gatewayResponse || 'Server payment verification failed.';
        showToast(errMsg, 'error');
        return { success: false, message: errMsg };
      }

      const verifiedTier = normalizePlanTier(verifyRes.planId || normalizedTier);
      const fallbackDays = verifyRes.billingCycle === 'annual' ? 365 : 30;
      const verifiedSubscription = verifyRes.activatedSubscription || {
        status: 'active' as const,
        plan: verifiedTier,
        planId: verifiedTier,
        billingCycle: verifyRes.billingCycle || 'monthly',
        activatedAt: verifyRes.paidAt || now,
        expiresAt: new Date(Date.now() + fallbackDays * 24 * 60 * 60 * 1000).toISOString(),
        lastPaymentReference: verifyRes.reference || cleanRef,
        paymentProvider: verifyRes.provider || 'daraja',
        ...(verifyRes.mpesaReceiptNumber
          ? {
              mpesaReceiptNumber: verifyRes.mpesaReceiptNumber,
              lastMpesaReceipt: verifyRes.mpesaReceiptNumber,
            }
          : {}),
      };

      // Update local state authoritatively; server /api/payments/verify handles Firestore & vault persistence
      applyBusinessLocalUpdate(
        targetId,
        {
          plan: verifiedTier,
          status: 'active',
          subscription: verifiedSubscription as any,
        },
        false
      );

      trackPlatformEvent('subscription_activated', {
        businessId: targetId,
        businessName: currentBusiness?.name,
        planId: verifiedTier,
        dedupeKey: `sub-act-${targetId}-${verifyRes.reference || cleanRef}`,
        dedupeTtlMs: 600_000,
      });

      showToast(`Package "${formatTierDisplayName(verifiedTier)}" verified and activated!`, 'success');
      return { success: true, message: verifyRes.reference || cleanRef };
    },
    [currentBusiness?.id, currentBusiness?.name, isSuperAdmin, applyBusinessLocalUpdate, updateBusinessProfile, showToast]
  );

  // Unified Pending Subscription Checkout Persistence & Real-Time Firestore Push Sync
  const [pendingSubscriptionCheckout, setPendingSubscriptionCheckoutState] =
    useState<PendingSubscriptionCheckout | null>(() => loadPendingSubscriptionCheckout());
  const [livePaymentRecordSnapshot, setLivePaymentRecordSnapshot] =
    useState<PaymentRecordSnapshot | null>(null);
  const notifiedPaymentRefsRef = useRef<Set<string>>(new Set());

  const trackPendingSubscription = useCallback((pending: PendingSubscriptionCheckout) => {
    savePendingSubscriptionCheckout(pending);
    setPendingSubscriptionCheckoutState(pending);
  }, []);

  const clearPendingSubscription = useCallback(() => {
    clearPendingSubscriptionCheckout();
    setPendingSubscriptionCheckoutState(null);
    setLivePaymentRecordSnapshot(null);
  }, []);

  const isSubscriptionModalOpenRef = useRef<boolean>(isSubscriptionModalOpen);
  isSubscriptionModalOpenRef.current = isSubscriptionModalOpen;

  const pendingCheckoutRef = pendingSubscriptionCheckout?.reference || null;
  const pendingCheckoutBizId = pendingSubscriptionCheckout?.businessId || null;
  const pendingCheckoutPlanId = pendingSubscriptionCheckout?.planId || null;
  const pendingTargetOwnerEmail = useMemo(() => {
    const targetId = pendingCheckoutBizId || activeBusinessId;
    const target = Array.isArray(businesses) ? businesses.find((b) => b.id === targetId) : null;
    return (target?.ownerEmail || '').toLowerCase().trim();
  }, [businesses, pendingCheckoutBizId, activeBusinessId]);

  const isPendingPaymentAuthorized = useMemo(() => {
    if (!firebaseUid || !hasAuthenticatedUser || !pendingCheckoutRef) return false;
    const isSA =
      isVerifiedSuperAdminForUid(firebaseUid) || currentUserRole === 'super_admin';
    if (isSA) return true;
    if (!firebaseEmailVerified) return false;
    if (currentUserProvider !== 'firebase' || currentUserFirebaseUid !== firebaseUid) {
      return false;
    }
    if (pendingCheckoutBizId && pendingCheckoutBizId !== activeBusinessId) return false;
    if (!pendingTargetOwnerEmail || pendingTargetOwnerEmail !== firebaseEmail) return false;
    return true;
  }, [
    firebaseUid,
    firebaseEmail,
    firebaseEmailVerified,
    hasAuthenticatedUser,
    pendingCheckoutRef,
    currentUserRole,
    currentUserProvider,
    currentUserFirebaseUid,
    pendingCheckoutBizId,
    activeBusinessId,
    pendingTargetOwnerEmail,
  ]);

  // Reconcile verified subscription state from server vault once per store session
  // so verified M-Pesa upgrades remain intact across refreshes even if Firestore Admin IAM is absent.
  const reconciledServerSubBizRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (
      !isOnline ||
      isFirebaseAuthLoading ||
      !firebaseUid ||
      !auth.currentUser ||
      !activeBusinessId ||
      isDemoBusinessId(activeBusinessId) ||
      !hasActiveTargetBusiness ||
      !isActiveTenantSubscriptionAuthorized
    ) {
      return;
    }

    const bizId = activeBusinessId;
    if (reconciledServerSubBizRef.current.has(bizId)) return;
    reconciledServerSubBizRef.current.add(bizId);

    let cancelled = false;
    (async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
        if (!idToken || cancelled) return;
        const statusRes = await fetchServerSubscriptionStatus(bizId, idToken);
        const vaultRecord = statusRes.verifiedSubscription;
        if (!statusRes.success || !vaultRecord?.subscription || cancelled) return;

        const vaultSub = vaultRecord.subscription;
        const vaultPlan = normalizePlanTier(vaultRecord.plan || vaultSub.planId || vaultSub.plan);

        setBusinesses((prev) => {
          let changed = false;
          const next = prev.map((b) => {
            if (b.id !== bizId) return b;
            const prevSub = b.subscription || {};
            const vaultExpMs = vaultSub.expiresAt ? new Date(String(vaultSub.expiresAt)).getTime() : 0;
            const localExpMs = prevSub.expiresAt ? new Date(String(prevSub.expiresAt)).getTime() : 0;
            const hasNewerExpiry = Number.isFinite(vaultExpMs) && vaultExpMs > (Number.isFinite(localExpMs) ? localExpMs : 0);
            const hasNewerRef =
              Boolean(vaultSub.lastPaymentReference) &&
              prevSub.lastPaymentReference !== vaultSub.lastPaymentReference &&
              vaultExpMs >= (Number.isFinite(localExpMs) ? localExpMs : 0);
            const needsReceiptBackfill =
              Boolean(vaultSub.mpesaReceiptNumber) &&
              prevSub.mpesaReceiptNumber !== vaultSub.mpesaReceiptNumber &&
              prevSub.lastPaymentReference === vaultSub.lastPaymentReference;
            const localNotActive = prevSub.status !== 'active' && vaultSub.status === 'active';

            if (!hasNewerExpiry && !hasNewerRef && !needsReceiptBackfill && !localNotActive) {
              return b;
            }
            changed = true;
            return {
              ...b,
              plan: vaultPlan,
              status: 'active' as const,
              subscription: {
                ...prevSub,
                ...vaultSub,
                plan: vaultPlan,
                planId: vaultPlan,
              },
            };
          });
          return changed ? next : prev;
        });
      } catch {
        // non-blocking background reconciliation
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isOnline,
    isFirebaseAuthLoading,
    firebaseUid,
    activeBusinessId,
    hasActiveTargetBusiness,
    isActiveTenantSubscriptionAuthorized,
  ]);

  // Real-time Firestore listener on the active pending payment_records/{reference}
  // so modal-closed, cross-reload, or late M-Pesa receipt updates sync live without polling delay.
  useEffect(() => {
    if (
      !isOnline ||
      isFirebaseAuthLoading ||
      !firebaseUid ||
      !auth.currentUser ||
      !pendingCheckoutRef ||
      !isPendingPaymentAuthorized
    ) {
      setLivePaymentRecordSnapshot(null);
      return;
    }

    const rawUnsub = subscribeToPaymentRecord(pendingCheckoutRef, (record) => {
      setLivePaymentRecordSnapshot(record);

      if (record.status === 'success') {
        const targetId = record.businessId || pendingCheckoutBizId;
        const resolvedTier = normalizePlanTier(record.planId || pendingCheckoutPlanId || 'free');
        if (targetId && !isDemoBusinessId(targetId)) {
          setBusinesses((prev) =>
            prev.map((b) => {
              if (b.id !== targetId) return b;
              const prevSub = b.subscription || {};
              const needsUpdate =
                b.plan !== resolvedTier ||
                b.status !== 'active' ||
                prevSub.lastPaymentReference !== record.reference ||
                (record.mpesaReceiptNumber && prevSub.mpesaReceiptNumber !== record.mpesaReceiptNumber);
              if (!needsUpdate) return b;
              return {
                ...b,
                plan: resolvedTier,
                status: 'active',
                subscription: {
                  ...prevSub,
                  status: 'active',
                  plan: resolvedTier,
                  planId: resolvedTier,
                  activatedAt: prevSub.activatedAt || record.paidAt || new Date().toISOString(),
                  lastPaymentReference: record.reference,
                  paymentProvider: record.provider,
                  ...(record.mpesaReceiptNumber
                    ? {
                        mpesaReceiptNumber: record.mpesaReceiptNumber,
                        lastMpesaReceipt: record.mpesaReceiptNumber,
                      }
                    : {}),
                },
              };
            })
          );
        }

        if (!isSubscriptionModalOpenRef.current && !notifiedPaymentRefsRef.current.has(record.reference)) {
          notifiedPaymentRefsRef.current.add(record.reference);
          showToast(
            record.mpesaReceiptNumber
              ? `Payment verified (${record.mpesaReceiptNumber})! ${formatTierDisplayName(resolvedTier)} plan is now active.`
              : `Payment verified! ${formatTierDisplayName(resolvedTier)} plan is now active.`,
            'success'
          );
        }
      } else if (
        (record.status === 'failed' || record.status === 'abandoned') &&
        !isSubscriptionModalOpenRef.current &&
        !notifiedPaymentRefsRef.current.has(`${record.reference}-fail`)
      ) {
        notifiedPaymentRefsRef.current.add(`${record.reference}-fail`);
        showToast(
          record.gatewayResponse || 'Pending subscription payment was declined or cancelled.',
          'error'
        );
      }
    });

    const release = registerActiveListener(rawUnsub);
    return () => release();
  }, [
    isOnline,
    isFirebaseAuthLoading,
    firebaseUid,
    pendingCheckoutRef,
    pendingCheckoutBizId,
    pendingCheckoutPlanId,
    isPendingPaymentAuthorized,
    showToast,
    registerActiveListener,
  ]);

  const ensureBusinessSyncedForCheckout = useCallback(async (): Promise<{
    ok: boolean;
    idToken?: string;
    code?: 'FIREBASE_AUTH_REQUIRED' | 'EMAIL_VERIFICATION_REQUIRED' | 'DEMO_STORE' | 'OWNER_MISMATCH' | 'SYNC_FAILED';
    error?: string;
  }> => {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.email) {
      return {
        ok: false,
        code: 'FIREBASE_AUTH_REQUIRED',
        error: 'Please sign in with your verified Business Owner Google or email account to pay for this subscription.',
      };
    }

    try {
      await fbUser.reload().catch(() => {});
      const fbEmail = String(fbUser.email || '').trim().toLowerCase();
      const isSuperAdminFb = isVerifiedSuperAdminForUid(fbUser.uid);

      if (!fbUser.emailVerified && !isSuperAdminFb) {
        return {
          ok: false,
          code: 'EMAIL_VERIFICATION_REQUIRED',
          error: `Please verify your email (${fbEmail}) before starting subscription checkout.`,
        };
      }

      if (!currentBusiness || currentBusiness.id === 'biz-demo') {
        return {
          ok: false,
          code: 'DEMO_STORE',
          error: 'Demo sandbox stores cannot be billed. Please sign in with your own business account.',
        };
      }

      const bizOwnerEmail = String(currentBusiness.ownerEmail || '').trim().toLowerCase();
      if (!isSuperAdminFb && bizOwnerEmail && bizOwnerEmail !== fbEmail) {
        return {
          ok: false,
          code: 'OWNER_MISMATCH',
          error: `Signed-in account (${fbEmail}) does not match "${currentBusiness.name}" owner (${bizOwnerEmail}). Sign in with the store owner account to activate billing.`,
        };
      }

      const syncRes = await ensureBusinessDocInFirestore(currentBusiness, fbEmail);
      if (!syncRes.ok) {
        return {
          ok: false,
          code: 'SYNC_FAILED',
          error: syncRes.error || 'Could not sync your store profile for billing. Please refresh and try again.',
        };
      }

      await saveUserProfileToFirestore({
        uid: fbUser.uid,
        email: fbEmail,
        role: isSuperAdminFb ? 'super_admin' : 'business_owner',
        businessId: currentBusiness.id,
        displayName: fbUser.displayName || currentUser?.name || '',
      });

      const idToken = await fbUser.getIdToken(true);
      return { ok: true, idToken };
    } catch (err: any) {
      return {
        ok: false,
        code: 'SYNC_FAILED',
        error: err?.message || 'Unable to verify checkout session. Please refresh and try again.',
      };
    }
  }, [currentBusiness, currentUser?.name]);

  const resetClientSessionState = useCallback(
    async (options?: {
      preserveDemoIntent?: boolean;
      signOutFirebase?: boolean;
      markLoggedOut?: boolean;
      preservePendingCheckout?: boolean;
      preserveOtpSessionForEmail?: string;
    }) => {
      authTransitionEpochRef.current += 1;
      isTearingDownSessionRef.current = true;
      setIsAuthTransitioning(true);
      isIdbHydratedRef.current = false;
      hydratedShiftsBizIdRef.current = null;

      try {
        // 1. Synchronously unsubscribe all active Firestore snapshot listeners BEFORE revoking Firebase credentials
        activeListenersRef.current.forEach((unsub) => {
          try {
            unsub();
          } catch {
            // ignore
          }
        });
        activeListenersRef.current.clear();

        // 2. Clear auth identity, staff token, and pagination/search caches prior to Firebase sign-out
        clearStaffTerminalToken();
        clearCachedSuperAdminSession();
        clearAllPasswordOtpSessionMarkers(options?.preserveOtpSessionForEmail);
        setFirebaseUser(null);
        setFirebaseEmailVerifiedState(false);
        setPendingVerificationEmail(null);
        setCurrentUser(null);
        setHasOwnerPin(null);
        setOwnerPinUpdatedAt(null);
        setOwnerPinHasPasskey(false);
        setIsOwnerPinLoading(false);
        productsPageCursorRef.current = {};
        searchedCloudTermsRef.current = {};
        setHasMoreCloudProductsByBiz({});

        // Clear all in-memory fetch TTL refs
        hasVerifiedConnectionRef.current = false;
        lastBusinessesFetchRef.current = 0;
        hasAuthoritativeTenantsSyncRef.current = false;
        businessesRefreshInFlightRef.current = null;
        lastCategoriesFetchRef.current = {};
        lastStaffFetchRef.current = {};
        lastCustomersFetchRef.current = {};
        lastSuppliersFetchRef.current = {};
        lastBiFetchRef.current = {};
        healedTenantsRef.current.clear();
        notifiedPaymentRefsRef.current.clear();
        reconciledServerSubBizRef.current.clear();

        if (options?.signOutFirebase !== false) {
          await Promise.resolve();
          try {
            await firebaseSignOut(auth);
          } catch (err) {
            console.warn('Firebase signout during session reset:', err);
          }
        }

        // Reset business selection & defaults (never seed biz-upfront as the active default business)
        explicitCashierHandoverRef.current = null;
        persistedOwnerBackfillRef.current.clear();
        setActiveBusinessIdState(INITIAL_DEMO_BUSINESS.id);
        setBusinesses([INITIAL_DEMO_BUSINESS]);
        setCurrentLocationIdState(INITIAL_LOCATIONS[0].id);
        setCurrentCashierState(INITIAL_SYSTEM_USERS[0]);
        setIsForeignOutboxDismissed(false);
        setIsTenantsLoading(false);
        setTenantsLoadError(null);

        // Reset tenant operational stores to clean defaults
        setAllProducts(INITIAL_PRODUCTS);
        setAllCategories(INITIAL_CATEGORIES);
        setAllLocations(INITIAL_LOCATIONS);
        setAllSystemUsers(INITIAL_SYSTEM_USERS);
        setAllCustomers(INITIAL_CUSTOMERS);
        setAllSuppliers(INITIAL_SUPPLIERS);
        setAllTransactions(INITIAL_TRANSACTIONS);
        setAllShifts(INITIAL_SHIFTS);
        setAllSyncLogs(INITIAL_SYNC_LOGS);
        setStoreSalesBackups([]);
        setSuperAdminAuditLogs(INITIAL_SUPER_ADMIN_AUDIT_LOGS);
        setAdminActivityLogs([]);
        setSupervisorOverrideLogs([]);
        setVoidRecords([]);
        setAllAnalyticsRollups([]);
        setAllAnalyticsTargets([]);
        setAllAnalyticsSavedViews([]);
        setBiLastSyncedAt(null);
        setInventoryLastFetchedAt(null);
        setOlderTransactionsLoadedFrom(null);

        // Reset register, receipts, modals, and transient UI state
        checkoutBridgeRef.current?.resetCartWith([]);
        checkoutBridgeRef.current?.resetHeldOrders();
        checkoutBridgeRef.current?.setSelectedCustomer(null);
        setActiveReceipt(null);
        setActiveRefundReceipt(null);
        setIsReturnsModalOpen(false);
        setSelectedReturnTx(null);
        setIsPinLocked(false);
        setIsSellingMode(false);
        setIsBusinessSettingsOpen(false);
        setBusinessSettingsDefaultTab('profile');
        setIsShiftModalOpen(false);
        setIsSubscriptionModalOpen(false);
        setIsAffiliateModalOpen(false);
        setIsMobileMenuOpen(false);
        setUpgradePrompt(null);
        setPendingDestructiveAction(null);
        setLivePaymentRecordSnapshot(null);
        setUnknownBarcodePrompt({ isOpen: false, barcode: null, metadata: null, source: null });
        if (!options?.preservePendingCheckout) {
          clearPendingSubscription();
          clearPendingCheckoutIntent();
        }

        // Clear session & tenant localStorage/sessionStorage keys while preserving hardware/theme prefs
        try {
          if (options?.markLoggedOut) {
            localStorage.setItem(STORAGE_KEYS.IS_LOGGED_OUT, 'true');
          } else {
            localStorage.removeItem(STORAGE_KEYS.IS_LOGGED_OUT);
          }
          localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
          localStorage.removeItem(STORAGE_KEYS.ACTIVE_BIZ_ID);
          localStorage.removeItem(STORAGE_KEYS.CURRENT_LOC);
          localStorage.removeItem(STORAGE_KEYS.SELLING_MODE);
          if (!options?.preserveDemoIntent) {
            localStorage.removeItem(STORAGE_KEYS.IS_DEMO_SESSION);
            localStorage.removeItem('sokopos_demo_intent');
          }
          const lsKeysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith('sokopos_held_orders_')) {
              lsKeysToRemove.push(k);
            }
          }
          lsKeysToRemove.forEach((k) => localStorage.removeItem(k));
        } catch {}

        try {
          sessionStorage.removeItem('sokopos_pending_store_name');
          sessionStorage.removeItem('sokopos_pending_partner_registration');
          sessionStorage.removeItem('sokopos_redirect_in_progress');
          if (!options?.preservePendingCheckout) {
            sessionStorage.removeItem('sokopos_pending_checkout_intent');
            sessionStorage.removeItem('sokopos_selected_checkout_pkg');
          }
          const ssKeysToRemove: string[] = [];
          for (let i = 0; i < sessionStorage.length; i++) {
            const k = sessionStorage.key(i);
            if (k && k.startsWith('sokopos_handled_')) {
              ssKeysToRemove.push(k);
            }
          }
          ssKeysToRemove.forEach((k) => sessionStorage.removeItem(k));
        } catch {}

        // Clear cached IndexedDB tenant stores while preserving business-scoped sync_outbox
        staffDirtyVersionRef.current = {};
        tenantLastChangeAtRef.current = {};
        staffSyncCursorRef.current = {};
        txDeltaCursorRef.current = {};
        ownerR2BootstrappedRef.current.clear();
        await clearTenantTerminalCacheKeepOutbox().catch((err) => {
          console.warn('IndexedDB tenant cache teardown notice:', err);
        });
        const preservedOutbox = await getAllOutboxEntries().catch(() => []);
        setOutboxItems(preservedOutbox);
      } finally {
        isTearingDownSessionRef.current = false;
        setIsAuthTransitioning(false);
      }
    },
    [clearPendingCheckoutIntent, clearPendingSubscription]
  );

  resetClientSessionStateRef.current = resetClientSessionState;

  const foreignOutboxSummary = useMemo<ForeignOutboxSummary>(() => {
    if (!currentUser || isDemoSession) {
      return { count: 0, businessIds: [], dismissed: isForeignOutboxDismissed };
    }
    const foreignEntries = outboxItems.filter(
      (item) =>
        item &&
        item.businessId &&
        item.businessId !== activeBusinessId &&
        !isDemoBusinessId(item.businessId)
    );
    const uniqueBizIds = Array.from(new Set(foreignEntries.map((e) => e.businessId)));
    return {
      count: foreignEntries.length,
      businessIds: uniqueBizIds,
      dismissed: isForeignOutboxDismissed,
    };
  }, [currentUser, isDemoSession, outboxItems, activeBusinessId, isForeignOutboxDismissed]);

  const dismissForeignOutboxWarning = useCallback(() => {
    setIsForeignOutboxDismissed(true);
  }, []);

  return (
    <PosContext.Provider
      value={{
        currentUser,
        firebaseUid,
        isFirebaseAuthLoading,
        isAuthTransitioning,
        lastStaffLoginError,
        activateTerminalSession,
        sessionEpoch,
        foreignOutboxSummary,
        dismissForeignOutboxWarning,
        pendingVerificationEmail,
        loginWithFirebaseGoogle,
        loginWithFirebaseEmailPassword,
        loginWithFirebaseEmailOtp,
        sendPasswordResetEmailAction,
        resendVerificationEmail,
        checkEmailVerificationStatus,
        cancelEmailVerification,
        businesses,
        currentBusiness,
        activeBusinessId,
        setActiveBusinessId,
        isSuperAdmin,
        appointedDemoCashierId,
        appointedDemoCashier,
        appointDemoCashier,
        isDemoSession,
        logSuperAdminAction,
        loginWithGoogle,
        loginWithCredentials,
        logout,
        provisionBusiness,
        updateBusinessProfile,
        saveBusinessBrandingLogo,
        uploadBusinessBrandingLogoBlob,
        resolvedManualMpesa,
        saveBusinessManualMpesaSettings,
        saveLocationManualMpesaSettings,
        uploadManualMpesaStickerBlob,
        applyBusinessLocalUpdate,
        applyLocationLocalUpdate,
        updateBusinessStatus,
        performSystemCleanup,
        refreshAllBusinessesForSuperAdmin,
        isTenantsLoading,
        tenantsLoadError,
        isValidBusinessOwnerEmail,
        isGoogleEmailAccount,
        isRealGoogleAccount,
        requiresLegalConsent,
        recordMerchantLegalConsent,

        isBusinessSettingsOpen,
        setIsBusinessSettingsOpen,
        businessSettingsDefaultTab,
        openBusinessSettings,
        shouldFocusEtimsQueue,
        taxPanelDefaultTab,
        openTaxAndEtimsTab,
        openEtimsRetryQueue,
        clearFocusEtimsQueue,
        updateActiveUserCredentials,

        pricingTiers,
        pricingSyncStatus,
        pricingSyncError,
        refreshPricingTiers,
        updatePricingTier,
        resetPricingTiersToDefault,
        updateBusinessPlan,
        entitlements,
        upgradePrompt,
        openUpgradePrompt,
        closeUpgradePrompt,
        requireCapability,
        isSubscriptionActive,
        isSubscriptionModalOpen,
        setIsSubscriptionModalOpen,
        selectedCheckoutPlan,
        selectedCheckoutBilling,
        selectedCheckoutAddOnKey,
        selectCheckoutPackage,
        pendingCheckoutIntent,
        setPendingCheckoutIntent,
        clearPendingCheckoutIntent,
        checkoutAuthRequested,
        setCheckoutAuthRequested,
        requestCheckoutAuth,
        activateBusinessSubscription,
        pendingSubscriptionCheckout,
        trackPendingSubscription,
        clearPendingSubscription,
        livePaymentRecordSnapshot,
        ensureBusinessSyncedForCheckout,
        isPricingPageOpen,
        openPricingPage,
        closePricingPage,
        isAffiliateModalOpen,
        setIsAffiliateModalOpen,

        loyaltySettings,
        updateLoyaltySettings,

        isDarkMode,
        toggleDarkMode,

        retailTheme,
        setRetailTheme,

        autoPrintReceipt,
        setAutoPrintReceipt,
        toggleAutoPrintReceipt,
        receiptFormat,
        setReceiptFormat,
        printerType,
        setPrinterType,
        bluetoothPrinterId,
        bluetoothPrinterName,
        connectBluetoothPrinter,
        setBluetoothPrinter,
        isMobileMenuOpen,
        setIsMobileMenuOpen,
        toggleMobileMenu,

        systemUsers,
        allSystemUsers,
        createSystemUser,
        updateSystemUser,
        updateOwnProfile,
        deleteSystemUser,
        refreshTenantStaff,
        isStaffLoading,

        rolePermissions,
        updateRolePermissions,
        can,

        superAdminAuditLogs,
        pendingDestructiveAction,
        confirmDestructiveAction,
        cancelDestructiveAction,

        loginBgGraphic,
        loginBgGraphicName,
        setLoginBgGraphic,
        removeLoginBgGraphic,

        platformLogo,
        platformLogoName,
        setPlatformLogo,
        removePlatformLogo,

        platformFavicon,
        platformFaviconName,
        setPlatformFavicon,
        removePlatformFavicon,
        industryImages,
        setIndustryImage,
        removeIndustryImage,
        sectionMedia,
        setSectionMedia,
        removeSectionMedia,
        registerCustomSectionSlot,
        deleteCustomSectionSlot,
        brandingUploadProgress,
        uploadBrandingSlotFile,
        refreshPlatformSettings,
        resetAllPlatformBranding,
        partnerLogos,
        updatePartnerLogos,
        uploadPartnerLogoFile,
        r2StorageHealth,
        brandingDiagnostics,
        isCheckingBrandingHealth,
        verifyAndRepairBrandingLinks,

        locations,
        currentLocation,
        setCurrentLocationId,
        addLocation,
        updateLocation,
        deleteLocation,

        currentCashier,
        setCurrentCashier,
        isPinLocked,
        pinLockReason,
        setIsPinLocked,
        verifyPin,
        verifyOperatorPin,
        isOwnerPinEligible,
        hasOwnerPin,
        ownerPinUpdatedAt,
        ownerPinHasPasskey,
        isOwnerPinLoading,
        refreshOwnerPinStatus,
        markOwnerPinConfigured,

        products,
        categories,
        categoryList,
        addCategory,
        updateCategory,
        deleteCategory,
        addProduct,
        updateProduct,
        deleteProduct,
        bulkAddProducts,
        bulkUpdateProducts,
        bulkDeleteProducts,
        adjustStock,
        transferStock,
        linkProductToSupplier,

        // Supplier Management & Supply Chain Oversight
        suppliers,
        addSupplier,
        bulkAddSuppliers,
        bulkUpdateSuppliers,
        updateSupplier,
        deleteSupplier,
        refreshTenantSuppliers,
        isSuppliersLoading,

        // Deeper Retail Operations
        purchaseOrders,
        goodsReceivedNotes,
        stocktakeAudits,
        shiftSummaryDispatches,
        isRetailOpsLoading,
        refreshRetailOpsData,
        savePurchaseOrder,
        updatePurchaseOrderStatus,
        deleteDraftPurchaseOrder,
        receiveGrnForPo,
        createStocktakeAudit,
        updateStocktakeCount,
        submitStocktakeAuditForReview,
        reviewStocktakeAudit,
        sendShiftSummaryEmail,
        updateShiftSummarySettings,
        updateLowStockDigestSettings,
        inventoryBatches,
        isBatchesLoading,
        refreshInventoryBatches,
        addInventoryBatch,
        updateInventoryBatchStatus,
        writeOffInventoryBatch,
        deleteInventoryBatch,

        fetchFreshInventoryFromServer,
        isInventoryLoading,
        inventoryLastFetchedAt,
        inventorySource,
        r2MirrorLastSyncedAt,
        hasMoreCloudProducts,
        isLoadingMoreProducts,
        isSearchingCloudProducts,
        loadNextProductsPage,
        searchProductsInCloud,
        lookupProductByCodeInCloud,
        searchCatalogPageOnServer,
        syncR2InventoryMirrorNow,

        hasDiscountPermission,
        verifyManagerOverridePin,
        isSellingMode,
        enterSellingMode,
        verifyAndExitSellingMode,

        // Customer & Store Credit Directory (CRM)
        customers,
        addCustomer,
        updateCustomer,
        deleteCustomer,
        anonymizeCustomer,
        adjustCustomerCredit,
        redeemCustomerLoyaltyPoints,
        refreshTenantCustomers,
        mergeCustomersIntoDirectory,
        searchCustomersInCloud,
        isCustomersLoading,

        handleBarcodeScanned,
        unknownBarcodePrompt,
        openUnknownBarcodeModal,
        closeUnknownBarcodeModal,

        transactions,
        loadHistoricalTransactions,
        fetchTransactionsPage,
        lookupCloudTransaction,
        streamTransactionsExport,
        localTxCacheStats,
        isLoadingOlderTransactions,
        olderTransactionsLoadedFrom,
        analyticsRollups,
        analyticsTargets,
        analyticsSavedViews,
        canEditAnalyticsTargets,
        lockedAnalyticsLocationId,
        isBiSyncing,
        isBiDataLoading,
        biLastSyncedAt,
        biArchiveStats,
        refreshTenantBiData,
        syncAnalyticsRollups,
        compactBiArchivesNow,
        saveAnalyticsTarget,
        saveAnalyticsSavedView,
        deleteAnalyticsSavedView,
        storeSalesBackups,
        resetStoreSalesToZero,
        downloadSalesBackup,
        refreshTenantSalesBackups,
        canResetStore,
        activeReceipt,
        setActiveReceipt,
        oneShotPrintReceiptId,
        clearOneShotPrintReceiptId,
        openReceiptAndPrint,
        activeRefundReceipt,
        setActiveRefundReceipt,
        c2bReceipts,
        c2bStreamStatus,
        dismissedC2BIds,
        pendingCheckoutC2BReceipt,
        setPendingCheckoutC2BReceipt,
        dismissBannerC2BReceipt,
        refreshC2BInbox,
        claimC2BReceiptForCheckout,
        attachSaleToC2BReceipt,
        releaseClaimedC2BReceipt,
        processRefund,
        etimsAttentionStats,
        skuKraAuditStats,
        patchTransactionEtimsInState,
        retryTransactionEtims,
        retryRefundCreditNote,
        isReturnsModalOpen,
        selectedReturnTx,
        openReturnsModal,
        closeReturnsModal,

        // Shift Management & Cash Drawer Reconciliation
        activeShift,
        interruptedSession,
        shiftHistory,
        openShift,
        recordCashDrop,
        recordShiftExpense,
        closeShift,
        forceLogoutSession,
        resumeInterruptedShift,
        syncPendingShiftsNow,
        isShiftModalOpen,
        setIsShiftModalOpen,
        openShiftManagement,

        // Supervisor Overrides & Attributions (Edge Case 1)
        supervisorOverrideLogs,
        voidRecords,
        recordVoid,

        isOnline,
        setIsOnline,
        syncStatus,
        lastSyncTime,
        syncLogs,
        pendingOfflineCount,
        triggerCloudSync,
        outboxItems: tenantOutboxItems,
        pendingOutboxCount,
        deadLetterCount,
        isFirestoreQuotaPaused,
        firestoreQuotaCooldownUntilMs,
        pausedAtomicSalesCount,
        retryPausedSyncNow,
        storageTelemetry,
        opfsSnapshots,
        retryOutboxItem,
        retryAllDeadLetterItems,
        discardOutboxItem,
        createManualOpfsSnapshot,
        verifyOpfsSnapshotIntegrity,
        downloadOpfsArchive,
        exportFullLocalStore,
        getCurrentTenantSnapshotData,
        createTenantCloudSnapshot,
        restoreTenantCloudSnapshotMerge,

        firestoreDbId,
        seedTenantDataToFirestoreAction,

        toasts,
        showToast,
        dismissToast,
        soundFx,

        t,

        adminActivityLogs,
        logAdminActivity,
      }}
    >
      <CheckoutProvider
        checkoutBridgeRef={checkoutBridgeRef}
        activeBusinessId={activeBusinessId}
        currentBusiness={currentBusiness}
        currentLocation={currentLocation}
        currentCashier={currentCashier}
        allProducts={allProducts}
        inventoryBatches={inventoryBatches}
        customers={customers}
        activeShift={activeShift}
        setIsShiftModalOpen={setIsShiftModalOpen}
        showToast={showToast}
        logSupervisorOverride={logSupervisorOverride}
        getTenantHeldOrdersKey={STORAGE_KEYS.getTenantHeldOrdersKey}
        processPayment={processPayment}
        settleExactCash={settleExactCash}
        settleCartWithC2BReceipt={settleCartWithC2BReceipt}
      >
        {children}
      </CheckoutProvider>
    </PosContext.Provider>
  );
};

export const usePos = () => {
  const context = useContext(PosContext);
  if (!context) {
    throw new Error('usePos must be used within a PosProvider');
  }
  return context;
};
