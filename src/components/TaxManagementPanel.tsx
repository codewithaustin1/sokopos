import React, { useState } from 'react';
import {
  Plus,
  Trash2,
  Edit2,
  X,
  Save,
  CheckCircle2,
  Sliders,
  RotateCcw,
  FileCheck,
  Zap,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { GlidingIndicator } from './common/MotionPrimitives';
import { TaxRule, BusinessTaxSettings, TaxScope } from '../types';
import {
  DEFAULT_TAX_SETTINGS,
  DEFAULT_TAX_RULES,
  resolveDisplayKraTaxCode,
  resolveDynamicTaxRate,
} from '../utils/taxResolver';
import {
  DEFAULT_KRA_ITEM_CLASS_CODE,
  getKraItemClassLabel,
  isValidKraItemClassCode,
  LEGACY_INVALID_KRA_ITEM_CLASS_CODES,
  normalizeKraItemClassCode,
} from '../utils/etimsFiscalMapper';
import { safeExternalHttpUrl } from '../utils/urlSafety';
import {
  digitaxService,
  DigitaxApiError,
  DigitaxSaleResponse,
  DigitaxEtimsInfo,
} from '../services/digitaxService';
import { SettingsSectionHeader } from './common/SettingsSectionHeader';
import { TenantDigitaxCredentialsPanel } from './common/TenantDigitaxCredentialsPanel';
import { validateKraPinStrict } from '../utils/privacyAndKraSecurity';
import {
  KraPinVerificationRecord,
  applyKraPinResetOnEdit,
  normalizeKraPinKey,
  resolveKraPinVerificationForPin,
} from '../utils/kraPinVerification';
import { verifyKraPinWithKra } from '../services/kraPinVerificationService';
import { KraPinVerificationControl } from './common/KraPinVerificationControl';
import { ModalOverlay } from './common/MotionPrimitives';
import { KraClassificationSelector } from './common/KraClassificationSelector';
import { MerchantEtimsRetryQueue } from './etims/MerchantEtimsRetryQueue';
import { KraVat3FilingPack } from './etims/KraVat3FilingPack';
import { KraSkuPreflightAudit } from './etims/KraSkuPreflightAudit';
import { Lock } from 'lucide-react';
import { isTenantEtimsEligible } from '../utils/etimsDisplay';

type TaxPanelSubTab = 'setup' | 'queue' | 'vat3' | 'sku_audit';

export const TaxManagementPanel: React.FC = () => {
  const {
    currentBusiness,
    currentUser,
    isSuperAdmin,
    currentLocation,
    categories,
    locations,
    updateBusinessProfile,
    showToast,
    logAdminActivity,
    soundFx,
    requireCapability,
    pricingTiers,
    etimsAttentionStats,
    skuKraAuditStats,
    taxPanelDefaultTab,
  } = usePos();

  const isEtimsEligible = isTenantEtimsEligible(currentBusiness, pricingTiers);

  const [activeSubTab, setActiveSubTab] = useState<TaxPanelSubTab>(taxPanelDefaultTab || 'setup');

  React.useEffect(() => {
    if (taxPanelDefaultTab) {
      setActiveSubTab(taxPanelDefaultTab);
    }
  }, [taxPanelDefaultTab]);

  const isOwnerActing = Boolean(
    isSuperAdmin ||
      currentUser?.role === 'business_owner' ||
      (currentUser?.email &&
        currentBusiness?.ownerEmail &&
        currentUser.email.toLowerCase().trim() === currentBusiness.ownerEmail.toLowerCase().trim())
  );
  const [credRefreshTick, setCredRefreshTick] = useState(0);

  // Current settings with safe defaults
  const initialSettings: BusinessTaxSettings = currentBusiness?.taxSettings || {
    ...DEFAULT_TAX_SETTINGS,
    taxNumber: currentBusiness?.taxNumber || DEFAULT_TAX_SETTINGS.taxNumber,
  };

  const [taxSettings, setTaxSettings] = useState<BusinessTaxSettings>(initialSettings);
  const [storeKraVerification, setStoreKraVerification] = useState<
    KraPinVerificationRecord | undefined
  >(() =>
    resolveKraPinVerificationForPin(
      initialSettings.taxNumber,
      currentBusiness?.kraPinVerification
    ) || undefined
  );
  const [isVerifyingStoreKra, setIsVerifyingStoreKra] = useState(false);
  const [isEditingRule, setIsEditingRule] = useState<boolean>(false);
  const [ruleToEdit, setRuleToEdit] = useState<TaxRule | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Rule Form State
  const [ruleName, setRuleName] = useState('');
  const [ruleCode, setRuleCode] = useState('B');
  const [ruleRate, setRuleRate] = useState('16');
  const [ruleScope, setRuleScope] = useState<TaxScope>('category');
  const [ruleTargetCategory, setRuleTargetCategory] = useState(categories[0] || 'Flour & Grains');
  const [ruleTargetLocationId, setRuleTargetLocationId] = useState(locations[0]?.id || '');
  const [ruleItemClassCode, setRuleItemClassCode] = useState('');
  const [ruleDescription, setRuleDescription] = useState('');
  const [ruleIsActive, setRuleIsActive] = useState(true);

  // Simulator State
  const [simLocationId, setSimLocationId] = useState(locations[0]?.id || '');
  const [simCategory, setSimCategory] = useState(categories.find((c) => c !== 'All') || 'Flour & Grains');
  const [simAmount, setSimAmount] = useState('1000');

  // Digitax KRA eTIMS Fiscal Engine State
  const [digitaxEnv, setDigitaxEnv] = useState<'sandbox' | 'production'>(
    initialSettings.digitaxEnvironment || 'sandbox'
  );
  const [isTestingDigitax, setIsTestingDigitax] = useState(false);
  const [isTransmittingTestSale, setIsTransmittingTestSale] = useState(false);
  const [etimsInfo, setEtimsInfo] = useState<DigitaxEtimsInfo | null>(null);
  const [recentDigitaxSales, setRecentDigitaxSales] = useState<DigitaxSaleResponse[]>([]);
  const [digitaxStatus, setDigitaxStatus] = useState<
    'checking' | 'connected' | 'unconfigured' | 'error'
  >('checking');
  const [digitaxError, setDigitaxError] = useState<string | null>(null);

  const [digitaxTestResult, setDigitaxTestResult] = useState<{
    status: 'connected' | 'error';
    cuSerial?: string;
    sequenceNo?: string;
    timestamp: string;
    endpoint: string;
    taxPin?: string;
  } | null>(null);
  const [autoTransmitEtims, setAutoTransmitEtims] = useState(
    Boolean(isEtimsEligible && initialSettings.autoTransmitEtims === true)
  );
  const [generateKraQr, setGenerateKraQr] = useState(
    Boolean(isEtimsEligible && initialSettings.autoTransmitEtims === true && initialSettings.generateKraQr !== false)
  );

  // Sync local digitax/tax form defaults when active tenant switches or saved settings change
  React.useEffect(() => {
    const nextSettings: BusinessTaxSettings = currentBusiness?.taxSettings || {
      ...DEFAULT_TAX_SETTINGS,
      taxNumber: currentBusiness?.taxNumber || DEFAULT_TAX_SETTINGS.taxNumber,
    };
    setTaxSettings(nextSettings);
    setDigitaxEnv(nextSettings.digitaxEnvironment || 'sandbox');
    const nextEnabled = Boolean(isEtimsEligible && nextSettings.autoTransmitEtims === true);
    setAutoTransmitEtims(nextEnabled);
    setGenerateKraQr(Boolean(nextEnabled && nextSettings.generateKraQr !== false));
  }, [
    currentBusiness?.id,
    isEtimsEligible,
    currentBusiness?.taxSettings?.autoTransmitEtims,
    currentBusiness?.taxSettings?.generateKraQr,
    currentBusiness?.taxSettings?.digitaxEnvironment,
    currentBusiness?.taxSettings?.updatedAt,
  ]);

  // Auto-fetch honest eTIMS connection state only when eligible and enabled
  React.useEffect(() => {
    if (!isEtimsEligible || !autoTransmitEtims) {
      setEtimsInfo(null);
      setRecentDigitaxSales([]);
      setDigitaxTestResult(null);
      setDigitaxStatus('unconfigured');
      setDigitaxError(null);
      return;
    }

    let isMounted = true;
    setDigitaxStatus('checking');
    setDigitaxError(null);

    const scope = {
      environment: digitaxEnv,
      businessId: currentBusiness?.id,
      locationId: currentLocation?.id,
    };

    Promise.allSettled([
      digitaxService.getEtimsInfo(scope),
      digitaxService.getSales(scope),
    ]).then(([infoRes, salesRes]) => {
      if (!isMounted) return;

      if (infoRes.status === 'fulfilled' && infoRes.value) {
        const info = infoRes.value;
        const sales = salesRes.status === 'fulfilled' && Array.isArray(salesRes.value) ? salesRes.value : [];
        setEtimsInfo(info);
        setRecentDigitaxSales(sales.slice(0, 5));
        setDigitaxStatus('connected');
        setDigitaxError(null);
        setDigitaxTestResult({
          status: 'connected',
          cuSerial: sales[0]?.serial_number,
          sequenceNo: sales[0]?.invoice_number ? String(sales[0].invoice_number) : undefined,
          timestamp: new Date().toISOString(),
          endpoint: '/api/digitax/etims-info',
          taxPin: info.tax_pin,
        });
      } else {
        const reason = infoRes.status === 'rejected' ? infoRes.reason : null;
        const isNotConfigured =
          (reason instanceof DigitaxApiError &&
            (reason.code === 'DIGITAX_NOT_CONFIGURED' || reason.status === 503)) ||
          String(reason?.message || '').toLowerCase().includes('not configured');

        setEtimsInfo(null);
        setRecentDigitaxSales([]);
        setDigitaxTestResult(null);
        setDigitaxStatus(isNotConfigured ? 'unconfigured' : 'error');
        setDigitaxError(
          reason?.message || 'Unable to verify Digitax eTIMS connection with backend gateway.'
        );
      }
    });

    return () => {
      isMounted = false;
    };
  }, [isEtimsEligible, autoTransmitEtims, digitaxEnv, currentBusiness?.id, currentLocation?.id, credRefreshTick]);

  const handleTestDigitaxPing = async () => {
    if (!isEtimsEligible) {
      requireCapability('etimsTransmission');
      return;
    }
    setIsTestingDigitax(true);
    soundFx.playBarcodeBeep();
    const scope = {
      environment: digitaxEnv,
      businessId: currentBusiness?.id,
      locationId: currentLocation?.id,
    };
    try {
      const info = await digitaxService.getEtimsInfo(scope);
      setEtimsInfo(info);
      const sales = await digitaxService.getSales(scope);
      setRecentDigitaxSales(sales.slice(0, 5));

      const activeSeq = sales[0]?.invoice_number ? String(sales[0].invoice_number) : undefined;
      const activeSerial = sales[0]?.serial_number || undefined;

      setDigitaxStatus('connected');
      setDigitaxError(null);
      setDigitaxTestResult({
        status: 'connected',
        cuSerial: activeSerial,
        sequenceNo: activeSeq,
        timestamp: new Date().toISOString(),
        endpoint: '/api/digitax/etims-info',
        taxPin: info.tax_pin,
      });
      soundFx.playSuccess();
      showToast(
        `Digitax eTIMS Online (${digitaxEnv}): PIN ${info.tax_pin} · Branch ${info.branch_office_id}`,
        'success'
      );
    } catch (err: any) {
      soundFx.playError();
      const isNotConfigured =
        (err instanceof DigitaxApiError &&
          (err.code === 'DIGITAX_NOT_CONFIGURED' || err.status === 503)) ||
        String(err?.message || '').toLowerCase().includes('not configured');
      setDigitaxStatus(isNotConfigured ? 'unconfigured' : 'error');
      setDigitaxError(err?.message || 'Handshake error');
      setDigitaxTestResult(null);
      showToast(`Digitax eTIMS notice: ${err?.message || 'Handshake error'}`, 'error');
    } finally {
      setIsTestingDigitax(false);
    }
  };

  const handleTransmitTestSale = async () => {
    if (!isEtimsEligible) {
      requireCapability('etimsTransmission');
      return;
    }
    if (!autoTransmitEtims) {
      showToast('Enable eTIMS receipt transmission before running a test sale.', 'info');
      return;
    }
    setIsTransmittingTestSale(true);
    soundFx.playBarcodeBeep();
    const scope = {
      environment: digitaxEnv,
      businessId: currentBusiness?.id,
      locationId: currentLocation?.id,
      expectedTaxPin: taxSettings.taxNumber,
    };
    try {
      // Dynamically lookup or register a 16% VAT diagnostic item (never hardcode external IDs)
      const catalogItems = await digitaxService.getItems(scope);
      let diagItem = catalogItems.find(
        (it) =>
          it.tax_type_code === 'B' &&
          it.item_name.trim().toLowerCase() === 'diagnostic test item (16% vat)'
      );
      if (!diagItem) {
        diagItem = await digitaxService.registerItem(
          {
            item_name: 'Diagnostic Test Item (16% VAT)',
            tax_type_code: 'B',
            default_unit_price: 350,
            is_stock_item: false,
            package_unit_code: 'CT',
            quantity_unit_code: 'U',
            sku: 'DIAG-VAT-16',
          },
          scope
        );
      }

      const today = new Date().toISOString().split('T')[0];
      const invNum = `SOKO-TEST-${Date.now().toString().slice(-6)}`;
      const payload = {
        sale_date: today,
        trader_invoice_number: invNum,
        payment_type_code: '06' as const, // M-Pesa / Mobile Money
        invoice_status_code: '02',
        customer_name: 'Walk-in Diagnostic Verification',
        pricing_type: 'inclusive' as const,
        expected_total: 350,
        items: [
          {
            id: diagItem.id,
            sku: 'DIAG-VAT-16',
            name: 'Diagnostic Test Item (16% VAT)',
            quantity: 1,
            unit_price: 350,
            total_amount: 350,
            tax_type_code: 'B' as const,
            tax_rate: 0.16,
            taxable_amount: 301.72,
            tax_amount: 48.28,
            discount_rate: 0,
            discount_amount: 0,
          },
        ],
      };

      const sale = await digitaxService.createSale(payload, scope);
      showToast(`Sale transmitted (${sale.trader_invoice_number}). Awaiting KRA signature...`, 'info');

      const finalSale = await digitaxService.pollSaleCompletion(sale.id, 6, 1200, scope);
      soundFx.playSuccess();
      showToast(
        `KRA eTIMS Verified! CU Serial: ${finalSale.serial_number} • Invoice #${finalSale.invoice_number}`,
        'success'
      );

      // Refresh recent sales
      const sales = await digitaxService.getSales(scope);
      setRecentDigitaxSales(sales.slice(0, 5));
      if (sales[0]) {
        setDigitaxTestResult({
          status: 'connected',
          cuSerial: sales[0].serial_number,
          sequenceNo: sales[0].invoice_number ? String(sales[0].invoice_number) : undefined,
          timestamp: new Date().toISOString(),
          endpoint: '/api/digitax/sales',
          taxPin: etimsInfo?.tax_pin || taxSettings.taxNumber,
        });
      }
    } catch (err: any) {
      soundFx.playError();
      showToast(`Failed to transmit test sale: ${err?.message || 'Transmission error'}`, 'error');
    } finally {
      setIsTransmittingTestSale(false);
    }
  };

  const handleOpenAddRule = () => {
    if (!requireCapability('advancedTaxRules')) return;
    setRuleToEdit(null);
    setRuleName('');
    setRuleCode('C');
    setRuleRate('0');
    setRuleScope('category');
    setRuleTargetCategory(categories.find((c) => c !== 'All') || 'Flour & Grains');
    setRuleTargetLocationId(locations[0]?.id || '');
    setRuleItemClassCode('');
    setRuleDescription('');
    setRuleIsActive(true);
    setIsEditingRule(true);
  };

  const handleOpenEditRule = (rule: TaxRule) => {
    if (!requireCapability('advancedTaxRules')) return;
    setRuleToEdit(rule);
    setRuleName(rule.name);
    setRuleCode(
      resolveDisplayKraTaxCode({ code: rule.code, rate: rule.rate, name: rule.name })
    );
    setRuleRate((rule.rate * 100).toString());
    setRuleScope(rule.scope);
    setRuleTargetCategory(rule.targetCategory || categories[0] || 'Flour & Grains');
    setRuleTargetLocationId(rule.targetLocationId || locations[0]?.id || '');
    setRuleItemClassCode(
      rule.itemClassCode &&
        !LEGACY_INVALID_KRA_ITEM_CLASS_CODES.has(normalizeKraItemClassCode(rule.itemClassCode))
        ? normalizeKraItemClassCode(rule.itemClassCode)
        : ''
    );
    setRuleDescription(rule.description || '');
    setRuleIsActive(rule.isActive);
    setIsEditingRule(true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) {
      showToast('Rule name is required', 'error');
      return;
    }

    const cleanedItemClassCode = normalizeKraItemClassCode(ruleItemClassCode);
    if (cleanedItemClassCode && !isValidKraItemClassCode(cleanedItemClassCode)) {
      showToast(
        `Item Class Code must be an 8 to 10 digit KRA/DigiTax code (e.g. ${DEFAULT_KRA_ITEM_CLASS_CODE}).`,
        'error'
      );
      return;
    }

    const rateNum = (parseFloat(ruleRate) || 0) / 100;
    const newRule: TaxRule = {
      id: ruleToEdit ? ruleToEdit.id : `tax-rule-${Date.now()}`,
      name: ruleName.trim(),
      code: ruleCode.trim().toUpperCase(),
      rate: rateNum,
      scope: ruleScope,
      targetCategory: ruleScope === 'category' ? ruleTargetCategory : undefined,
      targetLocationId: ruleScope === 'region' ? ruleTargetLocationId : undefined,
      isDefault: ruleToEdit ? ruleToEdit.isDefault : false,
      isActive: ruleIsActive,
      itemClassCode: cleanedItemClassCode || undefined,
      description: ruleDescription.trim(),
    };

    let updatedRules: TaxRule[];
    if (ruleToEdit) {
      updatedRules = taxSettings.rules.map((r) => (r.id === ruleToEdit.id ? newRule : r));
    } else {
      updatedRules = [...taxSettings.rules, newRule];
    }

    setTaxSettings({
      ...taxSettings,
      rules: updatedRules,
    });

    setIsEditingRule(false);
    setRuleToEdit(null);
    soundFx?.playBeep?.(700, 0.08);
    showToast(`Tax rule "${newRule.name}" saved!`, 'success');
  };

  const handleDeleteRule = (ruleId: string) => {
    const rule = taxSettings.rules.find((r) => r.id === ruleId);
    if (rule?.isDefault) {
      showToast('Cannot delete the default standard tax rule', 'error');
      return;
    }

    setTaxSettings({
      ...taxSettings,
      rules: taxSettings.rules.filter((r) => r.id !== ruleId),
    });
    showToast('Tax rule removed', 'info');
  };

  const handleToggleRuleActive = (ruleId: string) => {
    setTaxSettings({
      ...taxSettings,
      rules: taxSettings.rules.map((r) => (r.id === ruleId ? { ...r, isActive: !r.isActive } : r)),
    });
  };

  const handleApplyPresetTemplate = (type: 'kra_standard' | 'flat_gst' | 'eac_standard') => {
    if (!requireCapability('advancedTaxRules')) return;
    if (type === 'kra_standard') {
      setTaxSettings({
        ...taxSettings,
        taxLabel: 'VAT',
        defaultTaxRate: 0.16,
        pricingType: 'inclusive',
        enableDynamicCategoryTax: true,
        enableDynamicRegionalTax: true,
        rules: DEFAULT_TAX_RULES,
      });
      showToast('Applied Kenya KRA Standard VAT Template (16% standard, 0% zero-rated food staples)', 'success');
    } else if (type === 'eac_standard') {
      setTaxSettings({
        ...taxSettings,
        taxLabel: 'VAT',
        defaultTaxRate: 0.18,
        pricingType: 'inclusive',
        enableDynamicCategoryTax: true,
        enableDynamicRegionalTax: true,
        rules: [
          {
            id: 'rule-eac-std',
            name: 'Standard VAT (18%)',
            code: 'A',
            rate: 0.18,
            scope: 'all',
            isDefault: true,
            isActive: true,
            description: 'East African Community Harmonized Standard VAT (18%)',
          },
          {
            id: 'rule-eac-grains',
            name: 'Zero-Rated Grains & Flour (0%)',
            code: 'B',
            rate: 0.0,
            scope: 'category',
            targetCategory: 'Flour & Grains',
            isDefault: false,
            isActive: true,
            description: 'Unprocessed grains, maize meal, wheat flour, basic cereals',
          },
          {
            id: 'rule-eac-produce',
            name: 'Zero-Rated Farm Produce (0%)',
            code: 'B',
            rate: 0.0,
            scope: 'category',
            targetCategory: 'Fresh Produce',
            isDefault: false,
            isActive: true,
            description: 'Unprocessed agricultural fresh vegetables and fruits',
          },
          {
            id: 'rule-eac-export',
            name: 'Free Trade Zone Export (0%)',
            code: 'E',
            rate: 0.0,
            scope: 'region',
            targetLocationId: locations[0]?.id || 'loc-msa',
            isDefault: false,
            isActive: false,
            description: 'Duty-free export processing zone and bonded warehouse supplies',
          },
        ],
      });
      showToast('Applied East Africa Harmonized 18% VAT Template', 'success');
    } else {
      setTaxSettings({
        ...taxSettings,
        taxLabel: 'GST',
        defaultTaxRate: 0.10,
        pricingType: 'inclusive',
        enableDynamicCategoryTax: true,
        enableDynamicRegionalTax: false,
        rules: [
          {
            id: 'rule-gst-std',
            name: 'Standard GST (10%)',
            code: 'GST-10',
            rate: 0.10,
            scope: 'all',
            isDefault: true,
            isActive: true,
            description: 'Flat 10% Goods and Services Tax',
          },
          {
            id: 'rule-gst-fresh',
            name: 'Fresh Food & Groceries (0% GST-Free)',
            code: 'FREE',
            rate: 0.0,
            scope: 'category',
            targetCategory: 'Fresh Produce',
            isDefault: false,
            isActive: true,
            description: 'Basic unprocessed human food exempt from GST',
          },
        ],
      });
      showToast('Applied 10% Flat GST Template', 'success');
    }
    soundFx?.playSuccess?.();
  };

  const handleSaveTaxSettings = async () => {
    const pinCheck = validateKraPinStrict(taxSettings.taxNumber, {
      required: digitaxEnv === 'production',
      allowPlaceholderInSandbox: digitaxEnv === 'sandbox',
    });
    if (!pinCheck.isValid) {
      showToast(pinCheck.reason || 'Invalid KRA Tax PIN format.', 'error');
      return;
    }

    const cleanPin = pinCheck.normalized || '';
    const remoteCuPin = etimsInfo?.tax_pin ? etimsInfo.tax_pin.trim().toUpperCase() : null;
    if (digitaxEnv === 'production' && remoteCuPin && cleanPin !== remoteCuPin) {
      showToast(
        `Entered KRA PIN (${cleanPin}) does not match active Digitax CU PIN (${remoteCuPin}). Click "Sync CU PIN" or update your PIN.`,
        'error'
      );
      return;
    }

    setIsSaving(true);
    try {
      let verifiedStatus: BusinessTaxSettings['taxPinVerificationStatus'] =
        pinCheck.isPlaceholder ? 'sandbox_placeholder' : 'unverified';
      let verifiedAt: string | undefined = taxSettings.taxPinVerifiedAt;
      let verifiedCuPin: string | undefined = taxSettings.taxPinVerifiedCuPin;
      let nextKraRecord: KraPinVerificationRecord | undefined = cleanPin
        ? applyKraPinResetOnEdit(
            cleanPin,
            currentBusiness?.kraPinVerification,
            storeKraVerification
          )
        : undefined;

      if (cleanPin && !pinCheck.isPlaceholder && !nextKraRecord) {
        try {
          const { response: kraRes, record: kraRec } = await verifyKraPinWithKra({
            taxPin: cleanPin,
            businessId: currentBusiness?.id,
            subjectType: 'store',
            allowPlaceholderInSandbox: digitaxEnv === 'sandbox',
          });
          if (kraRec) {
            nextKraRecord = kraRec;
            setStoreKraVerification(kraRec);
          }
          if (digitaxEnv === 'production' && kraRes.status === 'invalid') {
            showToast(
              kraRes.message || 'Store KRA PIN was flagged as invalid or inactive by KRA.',
              'error'
            );
            setIsSaving(false);
            return;
          }
        } catch {
          // Soft failure on unreachable check
        }
      } else if (
        digitaxEnv === 'production' &&
        cleanPin &&
        nextKraRecord?.status === 'invalid'
      ) {
        showToast(
          nextKraRecord.message || 'Store KRA PIN was flagged as invalid or inactive by KRA.',
          'error'
        );
        setIsSaving(false);
        return;
      }

      if (cleanPin && remoteCuPin) {
        if (cleanPin === remoteCuPin) {
          verifiedStatus = 'verified';
          verifiedAt = new Date().toISOString();
          verifiedCuPin = remoteCuPin;
        } else {
          verifiedStatus = 'mismatch';
        }
      } else if (isEtimsEligible && cleanPin && !pinCheck.isPlaceholder) {
        try {
          const checkRes = await digitaxService.verifyTaxPin({
            taxPin: cleanPin,
            businessId: currentBusiness?.id,
            locationId: currentLocation?.id,
            environment: digitaxEnv,
          });
          verifiedStatus = checkRes.status;
          if (checkRes.verifiedAt) verifiedAt = checkRes.verifiedAt;
          if (checkRes.remoteCuPin) verifiedCuPin = checkRes.remoteCuPin;
        } catch (verifyErr: any) {
          if (digitaxEnv === 'production' && verifyErr?.code === 'TAX_PIN_MISMATCH') {
            showToast(verifyErr.message || 'Store KRA PIN does not match Digitax CU PIN.', 'error');
            setIsSaving(false);
            return;
          }
        }
      }

      const effectiveAutoTransmit = Boolean(isEtimsEligible && autoTransmitEtims);
      const effectiveGenerateQr = Boolean(effectiveAutoTransmit && generateKraQr);
      const updatedTaxSettings: BusinessTaxSettings = {
        ...taxSettings,
        taxNumber: cleanPin,
        digitaxEnvironment: isEtimsEligible
          ? digitaxEnv
          : currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox',
        autoTransmitEtims: effectiveAutoTransmit,
        generateKraQr: effectiveGenerateQr,
        taxPinVerificationStatus: verifiedStatus,
        taxPinVerifiedAt: verifiedAt,
        taxPinVerifiedCuPin: verifiedCuPin,
        updatedAt: new Date().toISOString(),
      };

      setTaxSettings(updatedTaxSettings);
      await updateBusinessProfile({
        taxSettings: updatedTaxSettings,
        taxNumber: cleanPin,
        kraPinVerification: nextKraRecord,
      });

      logAdminActivity({
        category: 'business_profile',
        action: 'update_tax_settings',
        description: `Updated tax and fiscal configuration: ${taxSettings.taxLabel} standard rate ${(taxSettings.defaultTaxRate * 100).toFixed(0)}%, ${taxSettings.rules.filter((r) => r.isActive).length} active dynamic rules, eTIMS relaying ${autoTransmitEtims ? 'enabled' : 'disabled'}`,
        recordType: 'business',
        recordId: currentBusiness?.id || 'biz-1',
        beforeValue: currentBusiness?.taxSettings || null,
        afterValue: updatedTaxSettings,
      });

      soundFx?.playSuccess?.();
      showToast('Tax configuration and eTIMS relay settings updated successfully!', 'success');
    } catch (err: any) {
      console.error('Save tax settings error:', err);
      showToast(err.message || 'Failed to update tax configuration', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const activeRuleCount = taxSettings.rules.filter((r) => r.isActive).length;
  const savedRelayEnabled = Boolean(
    isEtimsEligible && currentBusiness?.taxSettings?.autoTransmitEtims === true
  );
  const savedQrEnabled = Boolean(
    savedRelayEnabled && currentBusiness?.taxSettings?.generateKraQr !== false
  );
  const savedDigitaxEnv = currentBusiness?.taxSettings?.digitaxEnvironment || 'sandbox';
  const hasUnsavedChanges =
    autoTransmitEtims !== savedRelayEnabled ||
    generateKraQr !== savedQrEnabled ||
    digitaxEnv !== savedDigitaxEnv ||
    taxSettings.taxLabel !== initialSettings.taxLabel ||
    taxSettings.defaultTaxRate !== initialSettings.defaultTaxRate ||
    taxSettings.taxNumber !== initialSettings.taxNumber ||
    taxSettings.pricingType !== initialSettings.pricingType ||
    taxSettings.enableDynamicCategoryTax !== initialSettings.enableDynamicCategoryTax ||
    taxSettings.enableDynamicRegionalTax !== initialSettings.enableDynamicRegionalTax ||
    JSON.stringify(taxSettings.rules) !== JSON.stringify(initialSettings.rules);

  return (
    <div
      id="tax-management-panel"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-6"
    >
      <SettingsSectionHeader
        title="Taxes, VAT & KRA eTIMS"
        description="Configure standard tax rates, category exemptions, regional overrides, and automated KRA eTIMS invoice signing via Digitax."
        meta={
          <span className="tabular-nums">
            {taxSettings.taxLabel} {(taxSettings.defaultTaxRate * 100).toFixed(1)}% · {activeRuleCount} active rules
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleApplyPresetTemplate('kra_standard')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-xs transition cursor-pointer whitespace-nowrap"
              title="Load standard KRA eTIMS Class B (16% VAT) and Class C (0% Zero-Rated Staples)"
            >
              KRA ETR (16%)
            </button>
            <button
              type="button"
              onClick={() => handleApplyPresetTemplate('eac_standard')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-xs transition cursor-pointer whitespace-nowrap"
              title="Load East African Community Harmonized 18% VAT Template"
            >
              18% EAC VAT
            </button>
            <button
              type="button"
              onClick={() => handleApplyPresetTemplate('flat_gst')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium text-xs transition cursor-pointer whitespace-nowrap"
              title="Load 10% GST Template"
            >
              10% GST
            </button>
          </div>
        }
      />

      {/* Segmented Back-Office Tabs */}
      <div
        role="tablist"
        aria-label="Tax and eTIMS workspace tabs"
        className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80"
      >
        {(
          [
            { id: 'setup', label: 'Setup & Rules', count: 0 },
            {
              id: 'queue',
              label: 'Retry Queue',
              count: etimsAttentionStats.totalAttention,
              alertTone: etimsAttentionStats.failedCount > 0 ? 'rose' : 'amber',
            },
            { id: 'vat3', label: 'VAT3 Filing Pack', count: 0 },
            {
              id: 'sku_audit',
              label: 'SKU Pre-Flight Audit',
              count: skuKraAuditStats.needsAttentionCount,
              alertTone: 'amber',
            },
          ] as Array<{
            id: TaxPanelSubTab;
            label: string;
            count: number;
            alertTone?: 'rose' | 'amber';
          }>
        ).map((tab) => {
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tax-subtab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveSubTab(tab.id)}
              className={`relative min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap tabular-nums ${
                isActive
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {isActive && (
                <GlidingIndicator
                  layoutId="tax-panel-subtab-pill"
                  className="absolute inset-0 rounded-lg bg-white dark:bg-slate-900 shadow-xs"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
              {tab.count > 0 && (
                <span
                  className={`relative z-10 font-mono text-[11px] font-bold ${
                    tab.alertTone === 'rose'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  · {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeSubTab === 'queue' && <MerchantEtimsRetryQueue />}
      {activeSubTab === 'vat3' && (
        <KraVat3FilingPack onOpenRetryQueue={() => setActiveSubTab('queue')} />
      )}
      {activeSubTab === 'sku_audit' && <KraSkuPreflightAudit />}

      {activeSubTab === 'setup' && (
        <>
      {/* Global Tax & Registration Settings */}
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-slate-500" />
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Global Tax & Registration
          </h4>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Tax Scheme
            </label>
            <select
              value={taxSettings.taxLabel}
              onChange={(e) => setTaxSettings({ ...taxSettings, taxLabel: e.target.value })}
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="VAT">VAT (Value Added Tax)</option>
              <option value="GST">GST (Goods and Services Tax)</option>
              <option value="Sales Tax">Sales Tax</option>
              <option value="Consumption Tax">Consumption Tax</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Default Rate (%)
            </label>
            <div className="relative">
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={(taxSettings.defaultTaxRate * 100).toString()}
                onChange={(e) =>
                  setTaxSettings({
                    ...taxSettings,
                    defaultTaxRate: (parseFloat(e.target.value) || 0) / 100,
                  })
                }
                className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="absolute right-3 top-2 text-xs text-slate-400 pointer-events-none">%</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                KRA Tax PIN / Fiscal Reg #
              </label>
              {etimsInfo?.tax_pin &&
                etimsInfo.tax_pin.trim().toUpperCase() !== (taxSettings.taxNumber || '').trim().toUpperCase() && (
                  <button
                    type="button"
                    onClick={() =>
                      setTaxSettings({
                        ...taxSettings,
                        taxNumber: etimsInfo.tax_pin.trim().toUpperCase(),
                      })
                    }
                    className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Sync CU PIN
                  </button>
                )}
            </div>
            <input
              type="text"
              maxLength={11}
              value={taxSettings.taxNumber}
              onChange={(e) => {
                const next = e.target.value.toUpperCase();
                setTaxSettings({ ...taxSettings, taxNumber: next });
                if (normalizeKraPinKey(next) !== normalizeKraPinKey(storeKraVerification?.pin)) {
                  setStoreKraVerification(undefined);
                }
              }}
              placeholder="e.g. A011001890C"
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-semibold uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <KraPinVerificationControl
              pin={taxSettings.taxNumber}
              record={storeKraVerification}
              isVerifying={isVerifyingStoreKra}
              allowPlaceholderInSandbox={digitaxEnv === 'sandbox'}
              compact
              onVerify={() => {
                const check = validateKraPinStrict(taxSettings.taxNumber, {
                  required: true,
                  allowPlaceholderInSandbox: digitaxEnv === 'sandbox',
                });
                if (!check.isValid || !check.normalized) return;
                setIsVerifyingStoreKra(true);
                void verifyKraPinWithKra({
                  taxPin: check.normalized,
                  businessId: currentBusiness?.id,
                  subjectType: 'store',
                  allowPlaceholderInSandbox: digitaxEnv === 'sandbox',
                })
                  .then(({ response, record }) => {
                    if (record) setStoreKraVerification(record);
                    showToast(
                      response.message,
                      response.status === 'verified'
                        ? 'success'
                        : response.status === 'invalid'
                        ? 'error'
                        : 'info'
                    );
                  })
                  .finally(() => setIsVerifyingStoreKra(false));
              }}
            />
            {(() => {
              const liveCheck = validateKraPinStrict(taxSettings.taxNumber, {
                required: digitaxEnv === 'production',
                allowPlaceholderInSandbox: digitaxEnv === 'sandbox',
              });
              const cuPin = etimsInfo?.tax_pin?.trim().toUpperCase();
              if (!liveCheck.isValid) {
                return (
                  <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                    {liveCheck.reason}
                  </p>
                );
              }
              if (cuPin && liveCheck.normalized && cuPin !== liveCheck.normalized) {
                return (
                  <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                    Differs from active Digitax CU PIN ({cuPin})
                  </p>
                );
              }
              if (cuPin && liveCheck.normalized === cuPin) {
                return (
                  <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>Matches Digitax CU PIN</span>
                  </p>
                );
              }
              if (liveCheck.isPlaceholder) {
                return (
                  <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                    Sandbox test PIN · Blocked in Live mode
                  </p>
                );
              }
              return null;
            })()}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Price Structure
            </label>
            <select
              value={taxSettings.pricingType}
              onChange={(e) => setTaxSettings({ ...taxSettings, pricingType: e.target.value as any })}
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="inclusive">Tax Inclusive (Shelf price includes tax)</option>
              <option value="exclusive">Tax Exclusive (Added at till)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition">
            <input
              type="checkbox"
              checked={taxSettings.enableDynamicCategoryTax}
              onChange={(e) => {
                if (e.target.checked && !requireCapability('advancedTaxRules')) return;
                setTaxSettings({ ...taxSettings, enableDynamicCategoryTax: e.target.checked });
              }}
              className="w-4 h-4 mt-0.5 text-blue-600 rounded cursor-pointer"
            />
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Category-Specific Dynamic Rules
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Apply special or zero-rated (0%) rates to entire product categories.
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition">
            <input
              type="checkbox"
              checked={taxSettings.enableDynamicRegionalTax}
              onChange={(e) => {
                if (e.target.checked && !requireCapability('advancedTaxRules')) return;
                setTaxSettings({ ...taxSettings, enableDynamicRegionalTax: e.target.checked });
              }}
              className="w-4 h-4 mt-0.5 text-blue-600 rounded cursor-pointer"
            />
            <div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Branch / Regional Overrides
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Apply branch-level rates for special economic or export zones.
              </div>
            </div>
          </label>
        </div>
      </div>

      {/* KRA eTIMS Integration Section */}
      <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <FileCheck
                className={`w-4 h-4 ${
                  autoTransmitEtims
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              />
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                KRA eTIMS Fiscal Engine
              </h4>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-600 dark:text-slate-400">Digitax Partner Integration</span>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
              {!autoTransmitEtims ? (
                <span className="text-slate-600 dark:text-slate-400 font-medium inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500" />
                  <span>Relaying Disabled</span>
                </span>
              ) : digitaxStatus === 'connected' ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Gateway Connected</span>
                </span>
              ) : digitaxStatus === 'checking' ? (
                <span className="text-slate-500 dark:text-slate-400 font-medium inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Checking Gateway...</span>
                </span>
              ) : digitaxStatus === 'unconfigured' ? (
                <span className="text-amber-700 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>API Key Not Configured</span>
                </span>
              ) : (
                <span className="text-rose-700 dark:text-rose-400 font-medium inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Gateway Offline</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {autoTransmitEtims
                ? 'Automated Control Unit (CU) invoice signing and KRA verification QR generation via Digitax.'
                : 'Receipt relaying to eTIMS is turned off. Unsubmitted receipts will omit eTIMS verification info.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              id="toggle-etims-relay-btn"
              role="switch"
              aria-checked={autoTransmitEtims}
              onClick={() => {
                if (!isEtimsEligible && !autoTransmitEtims) {
                  requireCapability('etimsTransmission');
                  return;
                }
                setAutoTransmitEtims((prev) => !prev);
              }}
              className={`px-3 py-1.5 rounded-lg border font-medium text-xs transition inline-flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                autoTransmitEtims
                  ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/60'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
              title={
                isEtimsEligible
                  ? 'Enable or disable relaying receipts to KRA eTIMS via Digitax'
                  : 'Requires an active Business (Pro) or Premium (Enterprise) subscription'
              }
            >
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  autoTransmitEtims ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                    autoTransmitEtims ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span>
                {!isEtimsEligible
                  ? 'eTIMS Relay: Locked'
                  : autoTransmitEtims
                    ? 'eTIMS Relay: On'
                    : 'eTIMS Relay: Off'}
              </span>
            </button>

            <button
              type="button"
              id="test-digitax-ping-btn"
              disabled={!isEtimsEligible || !autoTransmitEtims || isTestingDigitax}
              onClick={handleTestDigitaxPing}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 font-medium text-xs transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Ping Digitax eTIMS server to verify KRA gateway connection"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isTestingDigitax ? 'animate-spin' : ''}`} />
              <span>{isTestingDigitax ? 'Testing Ping...' : 'Test Digitax Ping'}</span>
            </button>

            <button
              type="button"
              id="transmit-digitax-test-sale-btn"
              disabled={!isEtimsEligible || !autoTransmitEtims || isTransmittingTestSale || digitaxStatus === 'unconfigured'}
              onClick={handleTransmitTestSale}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-xs transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Transmit a live compliant test sale to KRA eTIMS via Digitax"
            >
              <Zap className={`w-3.5 h-3.5 ${isTransmittingTestSale ? 'animate-spin' : ''}`} />
              <span>{isTransmittingTestSale ? 'Signing with KRA...' : 'Transmit Test Sale'}</span>
            </button>
          </div>
        </div>

        {!isEtimsEligible ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-3 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  Subscription Upgrade Required for eTIMS Transmission
                </div>
                <p className="text-[11px] leading-relaxed opacity-90">
                  KRA eTIMS receipt transmission is disabled by default and may only be enabled and configured on an active Business (Pro) or Premium (Enterprise) subscription. Existing receipts remain unaffected.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => requireCapability('etimsTransmission')}
              className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer transition"
            >
              Upgrade Plan
            </button>
          </div>
        ) : !autoTransmitEtims && (
          <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-700 dark:text-slate-300">
            <AlertTriangle className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                eTIMS Receipt Relaying Off (Default)
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                New sales and refunds will not be submitted to KRA eTIMS or queued in the Sync Outbox, and all receipt views, PDFs, Bluetooth prints, and shared text will omit eTIMS verification info on unsubmitted receipts. Previously KRA-verified receipts remain preserved. Enable the toggle above and click Save Tax Configuration to turn relaying on.
              </p>
            </div>
          </div>
        )}

        {/* Clean Key-Value Integration Grid */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-950/50 text-xs transition-opacity ${
            !autoTransmitEtims ? 'opacity-60' : ''
          }`}
        >
          <div className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Integration Partner</div>
            <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">Digitax Technologies</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">KRA Certified Integrator</div>
          </div>

          <div className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">Environment</div>
            <div className="inline-flex bg-slate-200/80 dark:bg-slate-800 p-0.5 rounded-md">
              <button
                type="button"
                disabled={!autoTransmitEtims}
                onClick={() => setDigitaxEnv('sandbox')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer disabled:cursor-not-allowed ${
                  digitaxEnv === 'sandbox'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Sandbox
              </button>
              <button
                type="button"
                disabled={!autoTransmitEtims}
                onClick={() => setDigitaxEnv('production')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer disabled:cursor-not-allowed ${
                  digitaxEnv === 'production'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Live
              </button>
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Virtual CU Serial</div>
            <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {digitaxTestResult?.cuSerial || 'Awaiting CU sync'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {digitaxTestResult?.cuSerial ? 'Certified Device Unit' : 'Run ping or sale to fetch'}
            </div>
          </div>

          <div className="p-3.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Registered Tax PIN</div>
            <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {etimsInfo?.tax_pin || taxSettings.taxNumber || 'Not configured'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {etimsInfo?.branch_office_id
                ? `Branch ${etimsInfo.branch_office_id}`
                : digitaxStatus === 'unconfigured'
                  ? 'Gateway offline'
                  : 'Tenant PIN profile'}
              {etimsInfo?.credentialSource
                ? ` · ${
                    etimsInfo.credentialSource === 'branch_override'
                      ? `Branch Key${etimsInfo.maskedApiKey ? ` (${etimsInfo.maskedApiKey})` : ''}`
                      : etimsInfo.credentialSource === 'tenant_default'
                        ? `Tenant Key${etimsInfo.maskedApiKey ? ` (${etimsInfo.maskedApiKey})` : ''}`
                        : etimsInfo.credentialSource === 'global_fallback'
                          ? 'Platform Fallback'
                          : 'Unconfigured'
                  }`
                : currentBusiness?.taxSettings?.digitaxHasApiKey &&
                    currentBusiness?.taxSettings?.digitaxKeyMasked
                  ? ` · Tenant Key (${currentBusiness.taxSettings.digitaxKeyMasked})`
                  : ''}
            </div>
          </div>
        </div>

        {currentBusiness && (
          <TenantDigitaxCredentialsPanel
            targetBusiness={currentBusiness}
            locations={locations}
            activeLocationId={currentLocation?.id}
            readOnly={!isOwnerActing || !isEtimsEligible}
            onUpgradeRequired={() => requireCapability('etimsTransmission')}
            onSaved={(res) => {
              if (res?.credential?.environment) {
                setDigitaxEnv(res.credential.environment);
              }
              setCredRefreshTick((t) => t + 1);
            }}
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label
            className={`flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 transition ${
              isEtimsEligible
                ? 'cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                : 'opacity-50 cursor-not-allowed'
            }`}
          >
            <input
              type="checkbox"
              checked={autoTransmitEtims}
              disabled={!isEtimsEligible}
              onChange={(e) => {
                if (!isEtimsEligible) {
                  requireCapability('etimsTransmission');
                  return;
                }
                setAutoTransmitEtims(e.target.checked);
              }}
              className="w-4 h-4 mt-0.5 text-blue-600 rounded cursor-pointer disabled:cursor-not-allowed"
            />
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Relay Receipts to KRA eTIMS via Digitax API
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEtimsEligible
                  ? 'Transmits fiscal invoices & Credit Notes upon completion and shows eTIMS verification details on receipts.'
                  : 'Requires an active Business (Pro) or Premium (Enterprise) subscription.'}
              </div>
            </div>
          </label>

          <label
            className={`flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 transition ${
              autoTransmitEtims
                ? 'cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                : 'opacity-50 cursor-not-allowed'
            }`}
          >
            <input
              type="checkbox"
              checked={generateKraQr}
              disabled={!autoTransmitEtims}
              onChange={(e) => setGenerateKraQr(e.target.checked)}
              className="w-4 h-4 mt-0.5 text-blue-600 rounded cursor-pointer disabled:cursor-not-allowed"
            />
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Embed KRA Verification QR Codes
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {autoTransmitEtims
                  ? 'Prints verifiable KRA QR code and CU sequence on receipts once signed.'
                  : 'Disabled while eTIMS receipt relaying is turned off.'}
              </div>
            </div>
          </label>
        </div>

        {digitaxStatus === 'connected' && digitaxTestResult && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 px-3 py-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Digitax Handshake 200 OK ·{' '}
              {digitaxTestResult.sequenceNo
                ? `Latest CU Invoice ${digitaxTestResult.sequenceNo}`
                : 'Ready to fiscalize sales'}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              {new Date(digitaxTestResult.timestamp).toLocaleTimeString()}
            </span>
          </div>
        )}

        {(digitaxStatus === 'unconfigured' || digitaxStatus === 'error') && digitaxError && (
          <div
            className={`flex items-start gap-2 text-xs px-3 py-2.5 rounded-lg border ${
              digitaxStatus === 'unconfigured'
                ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-300'
                : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                {digitaxStatus === 'unconfigured'
                  ? 'Digitax Server Credentials Required'
                  : 'Digitax Connection Notice'}
              </div>
              <p className="text-[11px] mt-0.5 opacity-90">{digitaxError}</p>
            </div>
          </div>
        )}

        {recentDigitaxSales.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                Recent Transmitted eTIMS Invoices ({recentDigitaxSales.length})
              </span>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                KRA Verified
              </span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-44 overflow-y-auto">
              {recentDigitaxSales.map((sale) => (
                <div
                  key={sale.id}
                  className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {sale.trader_invoice_number}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300">
                        CU #{sale.invoice_number}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                        {sale.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Serial {sale.serial_number} · {sale.date} {sale.time}
                      {sale.customer_tin ? ` · Buyer ${sale.customer_tin}` : ''}
                    </div>
                  </div>
                  {safeExternalHttpUrl(sale.etims_url) && (
                    <a
                      href={safeExternalHttpUrl(sale.etims_url) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0 whitespace-nowrap"
                    >
                      <span>Verify</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Dynamic Tax Rules Hierarchy Table */}
      <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              Tax Rules Hierarchy ({taxSettings.rules.length})
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Evaluated in order: Regional Overrides &rarr; Category Rules &rarr; Store Default.
            </p>
          </div>

          <button
            type="button"
            id="btn-add-tax-rule"
            onClick={handleOpenAddRule}
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs transition inline-flex items-center gap-1.5 cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Tax Rule</span>
          </button>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Code &amp; Rule</th>
                <th className="py-2.5 px-3">Scope / Target</th>
                <th className="py-2.5 px-3 text-right">Rate</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
              {taxSettings.rules.map((rule) => {
                const targetLocationName = locations.find((l) => l.id === rule.targetLocationId)?.name;

                return (
                  <tr key={rule.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                          {resolveDisplayKraTaxCode({
                            code: rule.code,
                            rate: rule.rate,
                            name: rule.name,
                          })}
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {rule.name}
                        </span>
                        {rule.isDefault && (
                          <span className="text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                            · Default
                          </span>
                        )}
                      </div>
                      {rule.description && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {rule.description}
                        </div>
                      )}
                      {rule.itemClassCode && (() => {
                        const classLabel = getKraItemClassLabel(rule.itemClassCode);
                        return (
                          <div className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                            eTIMS Class: {rule.itemClassCode}{classLabel ? ` · ${classLabel}` : ''}
                          </div>
                        );
                      })()}
                    </td>

                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {rule.scope === 'category'
                        ? `Category: ${rule.targetCategory}`
                        : rule.scope === 'region'
                        ? `Branch: ${targetLocationName || rule.targetLocationId}`
                        : 'All Catalog Items'}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {(rule.rate * 100).toFixed(1)}%
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleRuleActive(rule.id)}
                        className={`text-xs font-medium transition cursor-pointer ${
                          rule.isActive
                            ? 'text-emerald-700 dark:text-emerald-400 hover:underline'
                            : 'text-slate-400 dark:text-slate-500 hover:underline'
                        }`}
                      >
                        {rule.isActive ? 'Active' : 'Disabled'}
                      </button>
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditRule(rule)}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded transition cursor-pointer"
                          title="Edit rule"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {!rule.isDefault && (
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(rule.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded transition cursor-pointer"
                            title="Delete rule"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Tax Resolution Simulator */}
      {(() => {
        const simResolved = resolveDynamicTaxRate(
          { category: simCategory },
          simLocationId,
          taxSettings
        );
        const simAmountNum = Math.max(0, parseFloat(simAmount) || 0);
        const isSimExclusive = taxSettings.pricingType === 'exclusive';
        let simNet = 0;
        let simTax = 0;
        let simGross = 0;

        if (isSimExclusive) {
          simNet = simAmountNum;
          simTax = simNet * simResolved.rate;
          simGross = simNet + simTax;
        } else {
          simGross = simAmountNum;
          simNet = simGross / (1 + simResolved.rate);
          simTax = simGross - simNet;
        }

        return (
          <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tax Resolution Simulator
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preview how branch overrides and category exemptions calculate at checkout.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Branch / Location
                </label>
                <select
                  value={simLocationId}
                  onChange={(e) => setSimLocationId(e.target.value)}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.city})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Product Category
                </label>
                <select
                  value={simCategory}
                  onChange={(e) => setSimCategory(e.target.value)}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  {categories.filter((c) => c !== 'All').map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Sample Amount ({currentBusiness?.currency || 'KES'})
                </label>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={simAmount}
                  onChange={(e) => setSimAmount(e.target.value)}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/70 dark:bg-slate-950/50 text-xs">
              <div className="p-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Matched Rule</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                  {simResolved.code} · {simResolved.ruleName}
                </span>
              </div>
              <div className="p-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Effective Rate</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                  {(simResolved.rate * 100).toFixed(1)}%
                </span>
              </div>
              <div className="p-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Taxable Net Base</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                  {currentBusiness?.currency || 'KES'} {simNet.toFixed(2)}
                </span>
              </div>
              <div className="p-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Tax ({taxSettings.taxLabel}) · Total
                </span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 block">
                  {simTax.toFixed(2)} · {simGross.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Bottom Save Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
        <div className="text-xs">
          {hasUnsavedChanges ? (
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              <span>Unsaved changes — click Save Tax Configuration to apply across terminals.</span>
            </span>
          ) : (
            <p className="text-slate-500 dark:text-slate-400">
              Updates apply to all active POS terminals across your branches immediately upon save.
            </p>
          )}
        </div>

        <button
          type="button"
          id="btn-save-tax-settings"
          onClick={handleSaveTaxSettings}
          disabled={isSaving}
          className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium text-xs inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          {isSaving ? (
            <>
              <RotateCcw className="w-3.5 h-3.5 animate-spin" />
              <span>Saving...</span>
            </>
          ) : (
            <>
              <Save className="w-3.5 h-3.5" />
              <span>Save Tax Configuration</span>
            </>
          )}
        </button>
      </div>
        </>
      )}

      {/* Add / Edit Rule Modal */}
      <ModalOverlay
        isOpen={isEditingRule}
        onBackdropClick={() => setIsEditingRule(false)}
      >
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl max-w-lg w-full p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                {ruleToEdit ? 'Edit Tax Rule' : 'Create Tax Rule'}
              </h3>
              <button
                type="button"
                onClick={() => setIsEditingRule(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Rule Name *</label>
                <input
                  type="text"
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g. Zero-Rated Basic Food Staples"
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Fiscal / ETR Code</label>
                  <input
                    type="text"
                    required
                    value={ruleCode}
                    onChange={(e) => setRuleCode(e.target.value.toUpperCase())}
                    placeholder="e.g. A, B, C, D, E"
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Rate (%) *</label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      required
                      value={ruleRate}
                      onChange={(e) => setRuleRate(e.target.value)}
                      placeholder="e.g. 16 or 0"
                      className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="absolute right-3 top-2 text-slate-400">%</span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Application Scope *</label>
                <select
                  value={ruleScope}
                  onChange={(e) => setRuleScope(e.target.value as any)}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="category">Specific Product Category</option>
                  <option value="region">Specific Branch / Region Override</option>
                  <option value="all">All Products (Store-Wide Default)</option>
                </select>
              </div>

              {ruleScope === 'category' && (
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Target Product Category *</label>
                  <select
                    value={ruleTargetCategory}
                    onChange={(e) => setRuleTargetCategory(e.target.value)}
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  >
                    {categories
                      .filter((c) => c !== 'All')
                      .map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {ruleScope === 'region' && (
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Target Branch / Location *</label>
                  <select
                    value={ruleTargetLocationId}
                    onChange={(e) => setRuleTargetLocationId(e.target.value)}
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.city})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <KraClassificationSelector
                value={ruleItemClassCode}
                onChange={setRuleItemClassCode}
                autoLabel={`Default (${DEFAULT_KRA_ITEM_CLASS_CODE})`}
                searchLabel="eTIMS Item Classification (search all 1,000 KRA codes)"
                codeLabel="Item Class Code (Optional)"
                darkSupported
              />

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Legal / Fiscal Description</label>
                <input
                  type="text"
                  value={ruleDescription}
                  onChange={(e) => setRuleDescription(e.target.value)}
                  placeholder="e.g. Schedule 2 Zero-rated staple grains"
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="rule-active-checkbox"
                  checked={ruleIsActive}
                  onChange={(e) => setRuleIsActive(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                />
                <label htmlFor="rule-active-checkbox" className="font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  Activate this rule immediately at checkout
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsEditingRule(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium transition cursor-pointer"
                >
                  {ruleToEdit ? 'Save Changes' : 'Add Rule'}
                </button>
              </div>
            </form>
          </div>
      </ModalOverlay>
    </div>
  );
};

