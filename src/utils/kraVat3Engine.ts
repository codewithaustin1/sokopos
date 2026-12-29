import type {
  Business,
  BusinessTaxSettings,
  KraTaxTypeCode,
  Location,
  Product,
  PurchaseOrder,
  Supplier,
  Transaction,
} from '../types';
import {
  KRA_ITEM_CLASSIFICATIONS,
  KRA_ITEM_CLASSIFICATION_BY_CODE,
  LEGACY_INVALID_KRA_ITEM_CLASS_CODES,
  normalizeKraItemClassCode,
  resolveKraTaxTypeCode,
} from './etimsFiscalMapper';
import { resolveDynamicTaxRate } from './taxResolver';
import { isTransactionEtimsVerified, isCreditNoteEtimsVerified } from './etimsDisplay';
import { validateKraPinStrict } from './privacyAndKraSecurity';

// ---------------------------------------------------------------------------
// Helpers: CSV & HTML escaping + safe browser download
// ---------------------------------------------------------------------------

function round2(n: number): number {
  const safe = Number.isFinite(n) ? n : 0;
  return Math.round((safe + Number.EPSILON) * 100) / 100;
}

export function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  // Neutralize spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function downloadCsvFile(filename: string, rows: unknown[][]): void {
  const csvContent =
    '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatKes(value: number): string {
  return round2(value).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function extractMonthKey(isoOrDate?: string | null): string | null {
  if (!isoOrDate) return null;
  const s = String(isoOrDate).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  const day = String(d.getDate()).padStart(2, '0');
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${mon}/${d.getFullYear()}`;
}

export function getMonthLabel(monthKey: string): string {
  const match = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  return d.toLocaleDateString('en-KE', { month: 'long', year: 'numeric' });
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, 1)
    : new Date();
  base.setMonth(base.getMonth() + deltaMonths);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// 1. 8-Digit KRA SKU Pre-Flight Audit Engine
// ---------------------------------------------------------------------------

export type KraSkuAuditStatus =
  | 'valid_8digit'
  | 'legacy_10digit'
  | 'invalid'
  | 'missing';

export interface KraSkuAuditEntry {
  productId: string;
  sku: string;
  name: string;
  category: string;
  sellingPrice: number;
  currentCode: string;
  currentCodeLabel: string;
  status: KraSkuAuditStatus;
  reason: string;
  resolvedTaxBand: KraTaxTypeCode;
  resolvedTaxRate: number;
  suggestedCode: string;
  suggestedLabel: string;
  suggestionSource: 'rule' | 'keyword' | 'fallback';
  confidence: 'high' | 'medium' | 'low';
  digitaxSynced: boolean;
}

export interface KraSkuAuditReport {
  items: KraSkuAuditEntry[];
  totalSkus: number;
  validCount: number;
  missingCount: number;
  invalidCount: number;
  legacyCount: number;
  needsAttentionCount: number;
  readinessPct: number;
  categories: string[];
}

const KEYWORD_SUGGESTION_RULES: Array<{
  pattern: RegExp;
  code: string;
  taxBandHint?: KraTaxTypeCode;
}> = [
  { pattern: /\b(maize|unga|posho|wheat|cassava|meslin)\s*(flour|meal)?\b/i, code: '99012022', taxBandHint: 'C' },
  { pattern: /\b(ordinary\s+)?bread|loaf|boflo\b/i, code: '99012013', taxBandHint: 'C' },
  { pattern: /\b(fresh\s+)?milk|maziwa|cream\b/i, code: '99011021', taxBandHint: 'A' },
  { pattern: /\b(eggs?|mayai)\b/i, code: '99011022', taxBandHint: 'A' },
  { pattern: /\b(petrol|diesel|kerosene|fuel|gasoline|super|lpg)\b/i, code: '99013001', taxBandHint: 'E' },
  { pattern: /\b(fertilizer|urea|dap|can)\b/i, code: '99012024', taxBandHint: 'C' },
  { pattern: /\b(rice|cereal|oats|grain|sorghum|millet)\b/i, code: '50221100' },
  { pattern: /\b(beans|lentils?|peas|ndengu|pulses?)\b/i, code: '50221000' },
  { pattern: /\b(cooking\s*oil|vegetable\s*oil|fat|margarine|ghee|kimbo)\b/i, code: '50150000' },
  { pattern: /\b(sugar|chocolate|sweet|candy|honey|confection)/i, code: '50160000' },
  { pattern: /\b(water|soda|juice|beverage|tea|coffee|drink|cola)\b/i, code: '50200000' },
  { pattern: /\b(beef|chicken|meat|poultry|sausage|pork)\b/i, code: '50110000' },
  { pattern: /\b(fish|tilapia|omena|seafood|salmon)\b/i, code: '50120000' },
  { pattern: /\b(vegetable|tomato|onion|sukuma|cabbage|carrot|potato|kale)\b/i, code: '50400000' },
  { pattern: /\b(fruit|banana|apple|mango|orange|avocado)\b/i, code: '50300000' },
  { pattern: /\b(spice|salt|pepper|sauce|seasoning|curry|royco)\b/i, code: '50170000' },
  { pattern: /\b(soap|detergent|bleach|cleaner|mop|broom|sanitize|disinfect)/i, code: '47130000' },
  { pattern: /\b(tissue|toilet\s*paper|serviette|napkin|paper\s*towel)\b/i, code: '14121600' },
  { pattern: /\b(shoe|boot|sneaker|sandal|footwear)\b/i, code: '53111600' },
  { pattern: /\b(shirt|blouse|t-shirt|tshirt|trouser|dress|jacket|apparel|clothing)\b/i, code: '53100000' },
  { pattern: /\b(shampoo|lotion|toothpaste|cosmetic|deodorant|perfume|bath|beauty)\b/i, code: '53130000' },
  { pattern: /\b(phone|smartphone|charger|cable|earphone|airpod|telecom|sim)\b/i, code: '43191600' },
  { pattern: /\b(laptop|computer|keyboard|mouse|monitor|printer|usb|router)\b/i, code: '43210000' },
  { pattern: /\b(software|license|subscription|app|saas)\b/i, code: '43230000' },
  { pattern: /\b(tyre|tire|inflator|automotive|car|battery|motor|wiper|bumper)\b/i, code: '25170000' },
  { pattern: /\b(cement|lime|plaster)\b/i, code: '30111600' },
  { pattern: /\b(brick|block|stone)\b/i, code: '30131600' },
  { pattern: /\b(paint|primer|varnish|enamel)\b/i, code: '31210000' },
  { pattern: /\b(screw|bolt|nut|nail|hinge|padlock|hardware)\b/i, code: '31160000' },
  { pattern: /\b(bulb|lamp|led|lighting|floodlight)\b/i, code: '39101600' },
  { pattern: /\b(medicine|tablet|syrup|capsule|drug|paracetamol|antibiotic|pharmacy)\b/i, code: '51280000' },
  { pattern: /\b(pen|pencil|notebook|book|stationery|paper|envelope|marker)\b/i, code: '44120000' },
  { pattern: /\b(pan|pot|plate|cup|mug|spoon|fork|kettle|kitchenware)\b/i, code: '52150000' },
  { pattern: /\b(chair|table|desk|sofa|bed|cabinet|furniture)\b/i, code: '56100000' },
  { pattern: /\b(repair|maintenance|service|labor|installation|consulting)\b/i, code: '72100000' },
  { pattern: /\b(delivery|transport|courier|shipping|freight)\b/i, code: '78140000' },
  { pattern: /\b(oil|lubricant|grease|engine\s*oil)\b/i, code: '15120000' },
  { pattern: /\b(hammer|wrench|drill|plier|spanner|tool)\b/i, code: '27110000' },
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'pack', 'pcs', 'piece', 'pieces',
  'unit', 'units', 'new', 'pro', 'plus', 'size', 'mini', 'large', 'small',
  'all', 'general', 'item', 'goods', 'product', 'products', 'ltd', 'std',
]);

function suggestKra8DigitCode(
  product: Product,
  taxSettings?: BusinessTaxSettings,
  taxBand?: KraTaxTypeCode
): { code: string; label: string; source: 'rule' | 'keyword' | 'fallback'; confidence: 'high' | 'medium' | 'low' } {
  // 1. Check active matching tax rule with an official 8-digit code
  const matchingRule = (taxSettings?.rules || []).find(
    (r) =>
      r.isActive &&
      r.scope === 'category' &&
      r.targetCategory?.toLowerCase().trim() === (product.category || '').toLowerCase().trim() &&
      r.itemClassCode &&
      KRA_ITEM_CLASSIFICATION_BY_CODE.has(normalizeKraItemClassCode(r.itemClassCode))
  );
  if (matchingRule?.itemClassCode) {
    const code = normalizeKraItemClassCode(matchingRule.itemClassCode);
    const entry = KRA_ITEM_CLASSIFICATION_BY_CODE.get(code);
    return {
      code,
      label: entry?.name || code,
      source: 'rule',
      confidence: 'high',
    };
  }

  // 2. Check curated retail keyword rules
  const haystack = `${product.name || ''} ${product.category || ''} ${product.description || ''}`;
  for (const rule of KEYWORD_SUGGESTION_RULES) {
    if (rule.pattern.test(haystack)) {
      const entry = KRA_ITEM_CLASSIFICATION_BY_CODE.get(rule.code);
      if (entry) {
        return {
          code: entry.code,
          label: entry.name,
          source: 'keyword',
          confidence: 'high',
        };
      }
    }
  }

  // 3. Token overlap scoring against the 1,000-entry KRA CSV
  const tokens = haystack
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOP_WORDS.has(t));

  if (tokens.length > 0) {
    let bestScore = 0;
    let bestEntry: (typeof KRA_ITEM_CLASSIFICATIONS)[number] | null = null;
    for (const entry of KRA_ITEM_CLASSIFICATIONS) {
      const entryText = `${entry.name} ${entry.mainCategory}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (entry.name.toLowerCase().includes(tok)) score += 3;
        else if (entryText.includes(tok)) score += 1;
      }
      // Prefer level 3/4 specificity when tied
      if (score > 0 && entry.level >= 3) score += 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestEntry = entry;
      }
    }
    if (bestEntry && bestScore >= 3) {
      return {
        code: bestEntry.code,
        label: bestEntry.name,
        source: 'keyword',
        confidence: bestScore >= 5 ? 'medium' : 'low',
      };
    }
  }

  // 4. Safe fallback by tax band / item type
  const fallbackCode =
    taxBand === 'E'
      ? '99013001'
      : taxBand === 'C'
      ? '99012000'
      : taxBand === 'A'
      ? '99011000'
      : product.itemTypeCode === '3'
      ? '72100000'
      : '50190000';
  const entry = KRA_ITEM_CLASSIFICATION_BY_CODE.get(fallbackCode);
  return {
    code: entry?.code || '99010000',
    label: entry?.name || 'Goods',
    source: 'fallback',
    confidence: 'low',
  };
}

export function auditCatalogKraCodes(
  products: Product[],
  taxSettings?: BusinessTaxSettings,
  locationId?: string
): KraSkuAuditReport {
  const categorySet = new Set<string>();
  const items: KraSkuAuditEntry[] = [];

  for (const p of products) {
    if (!p || !p.id) continue;
    const cat = String(p.category || 'Uncategorized').trim() || 'Uncategorized';
    categorySet.add(cat);

    const resolvedTax = resolveDynamicTaxRate(
      { category: p.category, taxRate: p.taxRate, id: p.id },
      locationId || '',
      taxSettings
    );
    const resolvedTaxBand = resolveKraTaxTypeCode({
      taxRate: resolvedTax.rate,
      ruleCode: resolvedTax.code,
      ruleName: resolvedTax.ruleName,
      explicitTaxTypeCode: p.taxTypeCode,
    });

    const cleaned = normalizeKraItemClassCode(p.itemClassCode);
    const verifiedEntry = cleaned ? KRA_ITEM_CLASSIFICATION_BY_CODE.get(cleaned) : undefined;

    let status: KraSkuAuditStatus;
    let reason: string;
    if (!cleaned) {
      status = 'missing';
      reason = 'No 8-digit KRA classification code assigned yet.';
    } else if (LEGACY_INVALID_KRA_ITEM_CLASS_CODES.has(cleaned)) {
      status = 'invalid';
      reason = `Rejected legacy header code (${cleaned}) — DigiTax/KRA refuses this code.`;
    } else if (/^\d{8}$/.test(cleaned) && verifiedEntry) {
      status = 'valid_8digit';
      reason = `Verified 8-digit code · ${verifiedEntry.name}`;
    } else if (/^\d{10}$/.test(cleaned)) {
      status = 'legacy_10digit';
      reason = `Legacy 10-digit code (${cleaned}) — migrate to verified 8-digit string.`;
    } else if (/^\d{8}$/.test(cleaned)) {
      status = 'invalid';
      reason = `8-digit code (${cleaned}) not found in the verified 1,000-code DigiTax CSV.`;
    } else {
      status = 'invalid';
      reason = `Malformed code (${cleaned}) — must be an exact 8-digit numeric string.`;
    }

    const suggestion = suggestKra8DigitCode(p, taxSettings, resolvedTaxBand);

    items.push({
      productId: p.id,
      sku: String(p.sku || ''),
      name: String(p.name || 'Unnamed Product'),
      category: cat,
      sellingPrice: Number(p.sellingPrice || 0),
      currentCode: cleaned,
      currentCodeLabel: verifiedEntry?.name || '',
      status,
      reason,
      resolvedTaxBand,
      resolvedTaxRate: resolvedTax.rate,
      suggestedCode: suggestion.code,
      suggestedLabel: suggestion.label,
      suggestionSource: suggestion.source,
      confidence: suggestion.confidence,
      digitaxSynced: Boolean(p.digitaxItemId),
    });
  }

  const orderWeight: Record<KraSkuAuditStatus, number> = {
    invalid: 0,
    missing: 1,
    legacy_10digit: 2,
    valid_8digit: 3,
  };
  items.sort((a, b) => {
    const wa = orderWeight[a.status];
    const wb = orderWeight[b.status];
    if (wa !== wb) return wa - wb;
    return a.name.localeCompare(b.name);
  });

  const validCount = items.filter((i) => i.status === 'valid_8digit').length;
  const missingCount = items.filter((i) => i.status === 'missing').length;
  const invalidCount = items.filter((i) => i.status === 'invalid').length;
  const legacyCount = items.filter((i) => i.status === 'legacy_10digit').length;
  const totalSkus = items.length;
  const needsAttentionCount = missingCount + invalidCount + legacyCount;
  const readinessPct = totalSkus === 0 ? 100 : Math.round((validCount / totalSkus) * 100);

  return {
    items,
    totalSkus,
    validCount,
    missingCount,
    invalidCount,
    legacyCount,
    needsAttentionCount,
    readinessPct,
    categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
  };
}

export function downloadSkuPreflightCsv(
  report: KraSkuAuditReport,
  businessName: string
): void {
  const headers = [
    'SKU',
    'Product Name',
    'Category',
    'Status',
    'Current Code',
    'Verified Name',
    'Tax Band',
    'Tax Rate (%)',
    'Suggested 8-Digit Code',
    'Suggested Description',
    'Suggestion Confidence',
    'DigiTax Synced',
    'Notes',
  ];
  const rows = report.items.map((it) => [
    it.sku,
    it.name,
    it.category,
    it.status === 'valid_8digit'
      ? 'VERIFIED'
      : it.status === 'legacy_10digit'
      ? 'LEGACY_10_DIGIT'
      : it.status.toUpperCase(),
    it.currentCode,
    it.currentCodeLabel,
    it.resolvedTaxBand,
    round2(it.resolvedTaxRate * 100),
    it.suggestedCode,
    it.suggestedLabel,
    it.confidence.toUpperCase(),
    it.digitaxSynced ? 'YES' : 'NO',
    it.reason,
  ]);
  const slug = (businessName || 'store').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  downloadCsvFile(`kra-sku-preflight-${slug}-${new Date().toISOString().slice(0, 10)}.csv`, [
    headers,
    ...rows,
  ]);
}

// ---------------------------------------------------------------------------
// 2. KRA iTax VAT3 Filing Pack Engine
// ---------------------------------------------------------------------------

export interface VatBandBucket {
  band: KraTaxTypeCode;
  label: string;
  ratePct: number;
  b2bTaxable: number;
  b2bVat: number;
  b2cTaxable: number;
  b2cVat: number;
  creditNoteTaxable: number;
  creditNoteVat: number;
  netTaxable: number;
  netVat: number;
}

export interface Vat3OutputInvoiceRow {
  transactionId: string;
  receiptNumber: string;
  cuInvoiceNumber: string;
  cuSerialNumber: string;
  date: string;
  isoTimestamp: string;
  locationName: string;
  buyerPin: string;
  buyerName: string;
  isB2b: boolean;
  taxBandLabel: string;
  taxableValue: number;
  vatAmount: number;
  grossTotal: number;
  etimsVerified: boolean;
  etimsStatus: 'COMPLETED' | 'PENDING' | 'FAILED' | 'UNSUBMITTED';
}

export interface Vat3CreditNoteRow {
  transactionId: string;
  refundId: string;
  refundNumber: string;
  originalReceiptNumber: string;
  originalCuInvoiceNumber: string;
  creditNoteCuNumber: string;
  date: string;
  isoTimestamp: string;
  buyerPin: string;
  buyerName: string;
  reasonCode: string;
  reasonText: string;
  taxableRefund: number;
  vatRefund: number;
  grossRefund: number;
  etimsVerified: boolean;
  etimsStatus: 'COMPLETED' | 'PENDING' | 'FAILED' | 'UNSUBMITTED';
}

export interface Vat3InputPurchaseRow {
  purchaseOrderId: string;
  poNumber: string;
  date: string;
  isoTimestamp: string;
  locationName: string;
  supplierName: string;
  supplierKraPin: string;
  hasValidSupplierPin: boolean;
  status: string;
  taxableValue: number;
  vatAmount: number;
  grossTotal: number;
  claimable: boolean;
}

export interface KraVat3Pack {
  businessName: string;
  sellerKraPin: string;
  hasValidSellerPin: boolean;
  periodMonth: string;
  periodLabel: string;
  locationLabel: string;
  generatedAt: string;
  includeUnverifiedSales: boolean;
  includeSentPos: boolean;

  bands: VatBandBucket[];
  outputB2bRows: Vat3OutputInvoiceRow[];
  outputB2cRows: Vat3OutputInvoiceRow[];
  creditNoteRows: Vat3CreditNoteRow[];
  inputPurchaseRows: Vat3InputPurchaseRow[];

  totals: {
    grossOutputTaxable: number;
    grossOutputVat: number;
    b2bTaxable: number;
    b2bVat: number;
    b2cTaxable: number;
    b2cVat: number;
    creditNoteTaxable: number;
    creditNoteVat: number;
    netOutputTaxable: number;
    netOutputVat: number;
    totalInputTaxable: number;
    totalInputVat: number;
    claimableInputTaxable: number;
    claimableInputVat: number;
    blockedInputVat: number;
    netVatPayable: number; // positive = pay KRA, negative = carry-forward credit
  };

  readiness: {
    unverifiedSalesCount: number;
    unverifiedSalesValueKes: number;
    unverifiedCreditNotesCount: number;
    posMissingSupplierPinCount: number;
    posMissingSupplierPinVatKes: number;
    excludedUnverifiedSalesCount: number;
  };
}

const BAND_META: Record<KraTaxTypeCode, { label: string; ratePct: number }> = {
  B: { label: 'B · Standard Rate (16%)', ratePct: 16 },
  E: { label: 'E · Other Rate / Fuel (8%)', ratePct: 8 },
  C: { label: 'C · Zero-Rated (0%)', ratePct: 0 },
  A: { label: 'A · Exempt (0%)', ratePct: 0 },
  D: { label: 'D · Non-VAT (0%)', ratePct: 0 },
};

function distributeTransactionByBand(
  tx: Transaction,
  taxSettings?: BusinessTaxSettings
): Array<{ band: KraTaxTypeCode; taxable: number; vat: number }> {
  const buckets = new Map<KraTaxTypeCode, { taxable: number; vat: number }>();
  const add = (band: KraTaxTypeCode, taxable: number, vat: number) => {
    const cur = buckets.get(band) || { taxable: 0, vat: 0 };
    cur.taxable += taxable;
    cur.vat += vat;
    buckets.set(band, cur);
  };

  const items = Array.isArray(tx.items) ? tx.items : [];
  if (items.length === 0) {
    const band: KraTaxTypeCode =
      tx.taxAmount > 0
        ? Math.abs(tx.taxAmount / Math.max(1, tx.subtotal || tx.total - tx.taxAmount) - 0.08) < 0.025
          ? 'E'
          : 'B'
        : 'C';
    const taxable = Math.max(0, Number(tx.subtotal || tx.total - tx.taxAmount));
    add(band, taxable, Math.max(0, Number(tx.taxAmount || 0)));
  } else {
    let rawTaxSum = 0;
    let rawTaxableSum = 0;
    const lineEntries: Array<{ band: KraTaxTypeCode; taxable: number; vat: number }> = [];
    const pricingType = tx.pricingType || taxSettings?.pricingType || 'inclusive';

    for (const item of items) {
      const qty = Math.max(0, Number(item.quantity || 0));
      const baseLine = Number(item.unitPrice || 0) * qty;
      const discount = Math.max(0, Number(item.discountAmount || 0));
      const netLine = Math.max(0, baseLine - discount);
      const resolved = resolveDynamicTaxRate(
        { taxRate: item.taxRate, id: item.productId },
        tx.locationId,
        taxSettings
      );
      const rate = Number.isFinite(Number(item.taxRate)) ? Number(item.taxRate) : resolved.rate;
      const band = resolveKraTaxTypeCode({
        taxRate: rate,
        ruleCode: item.taxTypeCode || resolved.code,
        ruleName: resolved.ruleName,
        explicitTaxTypeCode: item.taxTypeCode,
      });

      let taxable = netLine;
      let vat = 0;
      if (rate > 0) {
        if (pricingType === 'inclusive') {
          taxable = netLine / (1 + rate);
          vat = netLine - taxable;
        } else {
          taxable = netLine;
          vat = netLine * rate;
        }
      }
      rawTaxableSum += taxable;
      rawTaxSum += vat;
      lineEntries.push({ band, taxable, vat });
    }

    // Reconcile tiny rounding drift against authoritative transaction totals
    const targetTax = Math.max(0, Number(tx.taxAmount || 0));
    const targetTaxable = Math.max(0, Number(tx.subtotal || tx.total - targetTax));
    const taxScale = rawTaxSum > 0.01 && targetTax > 0 ? targetTax / rawTaxSum : 1;
    const taxableScale =
      rawTaxableSum > 0.01 && targetTaxable > 0 ? targetTaxable / rawTaxableSum : 1;

    for (const entry of lineEntries) {
      add(entry.band, entry.taxable * taxableScale, entry.vat * taxScale);
    }
  }

  return Array.from(buckets.entries()).map(([band, v]) => ({
    band,
    taxable: round2(v.taxable),
    vat: round2(v.vat),
  }));
}

export function buildKraVat3Pack(params: {
  business: Business;
  locations: Location[];
  transactions: Transaction[];
  purchaseOrders: PurchaseOrder[];
  suppliers: Supplier[];
  periodMonth: string;
  selectedLocationId?: string;
  includeUnverifiedSales?: boolean;
  includeSentPos?: boolean;
}): KraVat3Pack {
  const {
    business,
    locations,
    transactions,
    purchaseOrders,
    suppliers,
    periodMonth,
    selectedLocationId = 'all',
    includeUnverifiedSales = true,
    includeSentPos = false,
  } = params;

  const sellerKraPin = String(business.taxSettings?.taxNumber || business.taxNumber || '')
    .trim()
    .toUpperCase();
  const sellerPinCheck = validateKraPinStrict(sellerKraPin, {
    required: true,
    allowPlaceholderInSandbox: business.taxSettings?.digitaxEnvironment !== 'production',
  });

  const locNameMap = new Map<string, string>(locations.map((l) => [l.id, l.name]));
  const supplierMap = new Map<string, Supplier>(suppliers.map((s) => [s.id, s]));

  const bandMap = new Map<KraTaxTypeCode, VatBandBucket>();
  (['B', 'E', 'C', 'A', 'D'] as KraTaxTypeCode[]).forEach((band) => {
    bandMap.set(band, {
      band,
      label: BAND_META[band].label,
      ratePct: BAND_META[band].ratePct,
      b2bTaxable: 0,
      b2bVat: 0,
      b2cTaxable: 0,
      b2cVat: 0,
      creditNoteTaxable: 0,
      creditNoteVat: 0,
      netTaxable: 0,
      netVat: 0,
    });
  });

  const outputB2bRows: Vat3OutputInvoiceRow[] = [];
  const outputB2cRows: Vat3OutputInvoiceRow[] = [];
  const creditNoteRows: Vat3CreditNoteRow[] = [];
  const inputPurchaseRows: Vat3InputPurchaseRow[] = [];

  let unverifiedSalesCount = 0;
  let unverifiedSalesValueKes = 0;
  let unverifiedCreditNotesCount = 0;
  let excludedUnverifiedSalesCount = 0;

  for (const tx of transactions) {
    if (!tx || tx.businessId !== business.id) continue;
    if (selectedLocationId !== 'all' && tx.locationId !== selectedLocationId) continue;

    // 1. Output sales dated inside selected month
    if (extractMonthKey(tx.timestamp) === periodMonth) {
      const verified = isTransactionEtimsVerified(tx.etimsData);
      const etimsStatus: Vat3OutputInvoiceRow['etimsStatus'] = verified
        ? 'COMPLETED'
        : tx.etimsData?.status === 'FAILED'
        ? 'FAILED'
        : tx.etimsData?.status === 'PENDING'
        ? 'PENDING'
        : 'UNSUBMITTED';

      if (!verified) {
        unverifiedSalesCount += 1;
        unverifiedSalesValueKes += Number(tx.total || 0);
      }

      if (!verified && !includeUnverifiedSales) {
        excludedUnverifiedSalesCount += 1;
      } else {
        const buyerPin = String(tx.etimsData?.customerTin || '').trim().toUpperCase();
        const isB2b =
          buyerPin.length > 0 &&
          validateKraPinStrict(buyerPin, {
            required: true,
            allowPlaceholderInSandbox: business.taxSettings?.digitaxEnvironment !== 'production',
          }).isValid;

        const bandsForTx = distributeTransactionByBand(tx, business.taxSettings);
        const primaryBand =
          bandsForTx.length > 1
            ? 'Mixed'
            : bandsForTx[0]
            ? BAND_META[bandsForTx[0].band].label
            : 'B · Standard Rate (16%)';

        const taxableSum = round2(bandsForTx.reduce((s, b) => s + b.taxable, 0));
        const vatSum = round2(bandsForTx.reduce((s, b) => s + b.vat, 0));

        for (const b of bandsForTx) {
          const bucket = bandMap.get(b.band)!;
          if (isB2b) {
            bucket.b2bTaxable += b.taxable;
            bucket.b2bVat += b.vat;
          } else {
            bucket.b2cTaxable += b.taxable;
            bucket.b2cVat += b.vat;
          }
        }

        const row: Vat3OutputInvoiceRow = {
          transactionId: tx.id,
          receiptNumber: tx.receiptNumber,
          cuInvoiceNumber:
            tx.etimsData?.cuInvoiceNumber !== undefined
              ? String(tx.etimsData.cuInvoiceNumber)
              : '',
          cuSerialNumber: tx.etimsData?.cuSerialNumber || '',
          date: formatShortDate(tx.timestamp),
          isoTimestamp: tx.timestamp,
          locationName: tx.locationName || locNameMap.get(tx.locationId) || 'Branch',
          buyerPin: isB2b ? buyerPin : '',
          buyerName: String(tx.etimsData?.customerName || tx.customerName || ''),
          isB2b,
          taxBandLabel: primaryBand,
          taxableValue: taxableSum,
          vatAmount: vatSum,
          grossTotal: round2(Number(tx.total || 0)),
          etimsVerified: verified,
          etimsStatus,
        };
        if (isB2b) outputB2bRows.push(row);
        else outputB2cRows.push(row);
      }
    }

    // 2. Credit notes / refunds dated inside selected month
    if (Array.isArray(tx.refunds)) {
      for (const refund of tx.refunds) {
        if (extractMonthKey(refund.timestamp) !== periodMonth) continue;
        const cnVerified = isCreditNoteEtimsVerified(refund.etimsCreditNote);
        if (!cnVerified) unverifiedCreditNotesCount += 1;

        const cnStatus: Vat3CreditNoteRow['etimsStatus'] = cnVerified
          ? 'COMPLETED'
          : refund.etimsCreditNote?.status === 'FAILED'
          ? 'FAILED'
          : refund.etimsCreditNote?.status === 'PENDING'
          ? 'PENDING'
          : 'UNSUBMITTED';

        if (!cnVerified && !includeUnverifiedSales) continue;

        const taxableRefund = round2(Math.max(0, Number(refund.subtotalRefund || 0)));
        const vatRefund = round2(Math.max(0, Number(refund.taxRefund || 0)));
        const grossRefund = round2(Math.max(0, Number(refund.totalRefund || 0)));

        // Attribute credit note tax band from proportional effective rate
        const effRate = taxableRefund > 0 ? vatRefund / taxableRefund : 0;
        const band: KraTaxTypeCode =
          vatRefund <= 0.005 ? 'C' : Math.abs(effRate - 0.08) < 0.03 ? 'E' : 'B';
        const bucket = bandMap.get(band)!;
        bucket.creditNoteTaxable += taxableRefund;
        bucket.creditNoteVat += vatRefund;

        creditNoteRows.push({
          transactionId: tx.id,
          refundId: refund.id,
          refundNumber: refund.refundNumber,
          originalReceiptNumber: tx.receiptNumber,
          originalCuInvoiceNumber:
            tx.etimsData?.cuInvoiceNumber !== undefined
              ? String(tx.etimsData.cuInvoiceNumber)
              : '',
          creditNoteCuNumber:
            refund.etimsCreditNote?.cuInvoiceNumber !== undefined
              ? String(refund.etimsCreditNote.cuInvoiceNumber)
              : '',
          date: formatShortDate(refund.timestamp),
          isoTimestamp: refund.timestamp,
          buyerPin: String(tx.etimsData?.customerTin || '').trim().toUpperCase(),
          buyerName: String(tx.etimsData?.customerName || tx.customerName || ''),
          reasonCode: refund.etimsCreditNote?.reasonCode || '06',
          reasonText: refund.refundReason || 'Customer Return',
          taxableRefund,
          vatRefund,
          grossRefund,
          etimsVerified: cnVerified,
          etimsStatus: cnStatus,
        });
      }
    }
  }

  // 3. Input VAT from Purchase Orders dated in selected month
  let posMissingSupplierPinCount = 0;
  let posMissingSupplierPinVatKes = 0;

  for (const po of purchaseOrders) {
    if (!po || po.businessId !== business.id) continue;
    if (selectedLocationId !== 'all' && po.locationId !== selectedLocationId) continue;
    if (po.status === 'cancelled' || po.status === 'draft') continue;
    if (!includeSentPos && po.status === 'sent') continue;

    const poDate = po.updatedAt || po.createdAt;
    if (extractMonthKey(poDate) !== periodMonth) continue;

    const supplier = supplierMap.get(po.supplierId);
    const supPin = String(supplier?.kraPin || '').trim().toUpperCase();
    const supPinValid =
      supPin.length > 0 &&
      validateKraPinStrict(supPin, {
        required: true,
        allowPlaceholderInSandbox: business.taxSettings?.digitaxEnvironment !== 'production',
      }).isValid;

    const taxableValue = round2(Math.max(0, Number(po.subtotal || 0)));
    const vatAmount = round2(Math.max(0, Number(po.taxTotal || 0)));
    const grossTotal = round2(Math.max(0, Number(po.totalAmount || 0)));

    if (!supPinValid && vatAmount > 0) {
      posMissingSupplierPinCount += 1;
      posMissingSupplierPinVatKes += vatAmount;
    }

    inputPurchaseRows.push({
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      date: formatShortDate(poDate),
      isoTimestamp: poDate,
      locationName: po.locationName || locNameMap.get(po.locationId) || 'Branch',
      supplierName: po.supplierName || supplier?.name || 'Supplier',
      supplierKraPin: supPin,
      hasValidSupplierPin: supPinValid,
      status: po.status,
      taxableValue,
      vatAmount,
      grossTotal,
      claimable: supPinValid && vatAmount > 0,
    });
  }

  // Sort rows newest first
  const byDateDesc = (a: { isoTimestamp: string }, b: { isoTimestamp: string }) =>
    new Date(b.isoTimestamp || 0).getTime() - new Date(a.isoTimestamp || 0).getTime();
  outputB2bRows.sort(byDateDesc);
  outputB2cRows.sort(byDateDesc);
  creditNoteRows.sort(byDateDesc);
  inputPurchaseRows.sort(byDateDesc);

  const bands: VatBandBucket[] = [];
  let b2bTaxable = 0;
  let b2bVat = 0;
  let b2cTaxable = 0;
  let b2cVat = 0;
  let creditNoteTaxable = 0;
  let creditNoteVat = 0;

  for (const b of bandMap.values()) {
    b.b2bTaxable = round2(b.b2bTaxable);
    b.b2bVat = round2(b.b2bVat);
    b.b2cTaxable = round2(b.b2cTaxable);
    b.b2cVat = round2(b.b2cVat);
    b.creditNoteTaxable = round2(b.creditNoteTaxable);
    b.creditNoteVat = round2(b.creditNoteVat);
    b.netTaxable = round2(b.b2bTaxable + b.b2cTaxable - b.creditNoteTaxable);
    b.netVat = round2(b.b2bVat + b.b2cVat - b.creditNoteVat);

    b2bTaxable += b.b2bTaxable;
    b2bVat += b.b2bVat;
    b2cTaxable += b.b2cTaxable;
    b2cVat += b.b2cVat;
    creditNoteTaxable += b.creditNoteTaxable;
    creditNoteVat += b.creditNoteVat;
    bands.push(b);
  }

  const grossOutputTaxable = round2(b2bTaxable + b2cTaxable);
  const grossOutputVat = round2(b2bVat + b2cVat);
  const netOutputTaxable = round2(grossOutputTaxable - creditNoteTaxable);
  const netOutputVat = round2(grossOutputVat - creditNoteVat);

  const totalInputTaxable = round2(inputPurchaseRows.reduce((s, r) => s + r.taxableValue, 0));
  const totalInputVat = round2(inputPurchaseRows.reduce((s, r) => s + r.vatAmount, 0));
  const claimableInputTaxable = round2(
    inputPurchaseRows.filter((r) => r.claimable).reduce((s, r) => s + r.taxableValue, 0)
  );
  const claimableInputVat = round2(
    inputPurchaseRows.filter((r) => r.claimable).reduce((s, r) => s + r.vatAmount, 0)
  );
  const blockedInputVat = round2(totalInputVat - claimableInputVat);
  const netVatPayable = round2(netOutputVat - claimableInputVat);

  const locationLabel =
    selectedLocationId === 'all'
      ? 'All Branches'
      : locNameMap.get(selectedLocationId) || 'Selected Branch';

  return {
    businessName: business.name,
    sellerKraPin,
    hasValidSellerPin: sellerPinCheck.isValid,
    periodMonth,
    periodLabel: getMonthLabel(periodMonth),
    locationLabel,
    generatedAt: new Date().toISOString(),
    includeUnverifiedSales,
    includeSentPos,
    bands,
    outputB2bRows,
    outputB2cRows,
    creditNoteRows,
    inputPurchaseRows,
    totals: {
      grossOutputTaxable,
      grossOutputVat,
      b2bTaxable: round2(b2bTaxable),
      b2bVat: round2(b2bVat),
      b2cTaxable: round2(b2cTaxable),
      b2cVat: round2(b2cVat),
      creditNoteTaxable: round2(creditNoteTaxable),
      creditNoteVat: round2(creditNoteVat),
      netOutputTaxable,
      netOutputVat,
      totalInputTaxable,
      totalInputVat,
      claimableInputTaxable,
      claimableInputVat,
      blockedInputVat,
      netVatPayable,
    },
    readiness: {
      unverifiedSalesCount,
      unverifiedSalesValueKes: round2(unverifiedSalesValueKes),
      unverifiedCreditNotesCount,
      posMissingSupplierPinCount,
      posMissingSupplierPinVatKes: round2(posMissingSupplierPinVatKes),
      excludedUnverifiedSalesCount,
    },
  };
}

// ---------------------------------------------------------------------------
// 3. VAT3 CSV Exports (iTax-Aligned Schedules)
// ---------------------------------------------------------------------------

function makePackSlug(pack: KraVat3Pack): string {
  const biz = (pack.businessName || 'store').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `${biz}-${pack.periodMonth}`;
}

export function downloadVat3OutputB2BCsv(pack: KraVat3Pack): void {
  const headers = [
    'Buyer KRA PIN',
    'Name of Purchaser',
    'Invoice Date',
    'CU Invoice Number',
    'Receipt Number',
    'CU Serial Number',
    'Tax Band',
    'Taxable Value (KES)',
    'VAT Amount (KES)',
    'Gross Total (KES)',
    'eTIMS Status',
  ];
  const rows = pack.outputB2bRows.map((r) => [
    r.buyerPin,
    r.buyerName,
    r.date,
    r.cuInvoiceNumber,
    r.receiptNumber,
    r.cuSerialNumber,
    r.taxBandLabel,
    r.taxableValue,
    r.vatAmount,
    r.grossTotal,
    r.etimsStatus,
  ]);
  downloadCsvFile(`itax-vat3-b2b-sales-${makePackSlug(pack)}.csv`, [headers, ...rows]);
}

export function downloadVat3OutputB2CCsv(pack: KraVat3Pack): void {
  const headers = [
    'Invoice Date',
    'Receipt Number',
    'CU Invoice Number',
    'CU Serial Number',
    'Branch',
    'Customer Name',
    'Tax Band',
    'Taxable Value (KES)',
    'VAT Amount (KES)',
    'Gross Total (KES)',
    'eTIMS Status',
  ];
  const rows = pack.outputB2cRows.map((r) => [
    r.date,
    r.receiptNumber,
    r.cuInvoiceNumber,
    r.cuSerialNumber,
    r.locationName,
    r.buyerName || 'Walk-in Customer',
    r.taxBandLabel,
    r.taxableValue,
    r.vatAmount,
    r.grossTotal,
    r.etimsStatus,
  ]);
  downloadCsvFile(`itax-vat3-b2c-sales-${makePackSlug(pack)}.csv`, [headers, ...rows]);
}

export function downloadVat3CreditNotesCsv(pack: KraVat3Pack): void {
  const headers = [
    'Credit Note Date',
    'Credit Note Number',
    'Credit Note CU Invoice #',
    'Original Receipt #',
    'Original CU Invoice #',
    'Buyer KRA PIN',
    'Buyer Name',
    'KRA Reason Code',
    'Reason',
    'Taxable Adjustment (KES)',
    'VAT Adjustment (KES)',
    'Gross Refund (KES)',
    'eTIMS Status',
  ];
  const rows = pack.creditNoteRows.map((r) => [
    r.date,
    r.refundNumber,
    r.creditNoteCuNumber,
    r.originalReceiptNumber,
    r.originalCuInvoiceNumber,
    r.buyerPin,
    r.buyerName,
    r.reasonCode,
    r.reasonText,
    -r.taxableRefund,
    -r.vatRefund,
    -r.grossRefund,
    r.etimsStatus,
  ]);
  downloadCsvFile(`itax-vat3-credit-notes-${makePackSlug(pack)}.csv`, [headers, ...rows]);
}

export function downloadVat3InputPurchasesCsv(pack: KraVat3Pack): void {
  const headers = [
    'Supplier KRA PIN',
    'Name of Supplier',
    'PO Date',
    'PO Number',
    'Branch',
    'Status',
    'Taxable Value (KES)',
    'Input VAT (KES)',
    'Gross Total (KES)',
    'Claimable in VAT3',
  ];
  const rows = pack.inputPurchaseRows.map((r) => [
    r.supplierKraPin,
    r.supplierName,
    r.date,
    r.poNumber,
    r.locationName,
    r.status,
    r.taxableValue,
    r.vatAmount,
    r.grossTotal,
    r.claimable ? 'YES' : r.hasValidSupplierPin ? 'NO_VAT' : 'MISSING_PIN',
  ]);
  downloadCsvFile(`itax-vat3-input-purchases-${makePackSlug(pack)}.csv`, [headers, ...rows]);
}

export function downloadVat3FullBundleCsv(pack: KraVat3Pack): void {
  const rows: unknown[][] = [
    ['KRA iTax VAT3 Filing Pack'],
    ['Business Name', pack.businessName],
    ['Seller KRA PIN', pack.sellerKraPin || 'MISSING'],
    ['Filing Period', pack.periodLabel],
    ['Scope', pack.locationLabel],
    ['Generated At', formatShortDate(pack.generatedAt)],
    ['Include Unverified Sales', pack.includeUnverifiedSales ? 'YES' : 'NO'],
    [],
    ['SECTION 1: VAT3 SUMMARY BY TAX BAND'],
    ['Tax Band', 'Rate (%)', 'B2B Taxable (KES)', 'B2B VAT (KES)', 'B2C Taxable (KES)', 'B2C VAT (KES)', 'Credit Notes Taxable (KES)', 'Credit Notes VAT (KES)', 'Net Taxable (KES)', 'Net Output VAT (KES)'],
    ...pack.bands.map((b) => [
      b.label,
      b.ratePct,
      b.b2bTaxable,
      b.b2bVat,
      b.b2cTaxable,
      b.b2cVat,
      -b.creditNoteTaxable,
      -b.creditNoteVat,
      b.netTaxable,
      b.netVat,
    ]),
    [],
    ['SECTION 2: NET VAT POSITION (KES)'],
    ['Gross Output VAT (B2B + B2C)', pack.totals.grossOutputVat],
    ['Less: Credit Note VAT Adjustments', -pack.totals.creditNoteVat],
    ['Net Output VAT', pack.totals.netOutputVat],
    ['Less: Claimable Input VAT (Valid Supplier PIN)', -pack.totals.claimableInputVat],
    ['Blocked Input VAT (Missing Supplier PIN)', pack.totals.blockedInputVat],
    [pack.totals.netVatPayable >= 0 ? 'NET VAT PAYABLE TO KRA' : 'NET VAT CREDIT CARRY-FORWARD', pack.totals.netVatPayable],
    [],
    ['SECTION 3: B2B REGISTERED BUYER SALES (PIN SCHEDULE)'],
    ['Buyer PIN', 'Buyer Name', 'Date', 'CU Invoice #', 'Receipt #', 'Taxable (KES)', 'VAT (KES)', 'Gross (KES)', 'eTIMS Status'],
    ...pack.outputB2bRows.map((r) => [r.buyerPin, r.buyerName, r.date, r.cuInvoiceNumber, r.receiptNumber, r.taxableValue, r.vatAmount, r.grossTotal, r.etimsStatus]),
    [],
    ['SECTION 4: CREDIT NOTES / RETURNS'],
    ['Date', 'CN #', 'CN CU #', 'Original Receipt #', 'Buyer PIN', 'Reason Code', 'Taxable Adj (KES)', 'VAT Adj (KES)', 'eTIMS Status'],
    ...pack.creditNoteRows.map((r) => [r.date, r.refundNumber, r.creditNoteCuNumber, r.originalReceiptNumber, r.buyerPin, r.reasonCode, -r.taxableRefund, -r.vatRefund, r.etimsStatus]),
    [],
    ['SECTION 5: INPUT VAT FROM PURCHASE ORDERS'],
    ['Supplier PIN', 'Supplier', 'Date', 'PO #', 'Status', 'Taxable (KES)', 'Input VAT (KES)', 'Gross (KES)', 'Claimable'],
    ...pack.inputPurchaseRows.map((r) => [r.supplierKraPin, r.supplierName, r.date, r.poNumber, r.status, r.taxableValue, r.vatAmount, r.grossTotal, r.claimable ? 'YES' : 'NO']),
  ];
  downloadCsvFile(`kra-itax-vat3-pack-${makePackSlug(pack)}.csv`, rows);
}

// ---------------------------------------------------------------------------
// 4. Printable A4 / Save-as-PDF Generator (safe iframe printing, no popup block)
// ---------------------------------------------------------------------------

export function printVat3PackPdf(pack: KraVat3Pack): void {
  const bandRowsHtml = pack.bands
    .map(
      (b) => `
      <tr>
        <td>${escapeHtml(b.label)}</td>
        <td class="num">${formatKes(b.b2bTaxable)}</td>
        <td class="num">${formatKes(b.b2bVat)}</td>
        <td class="num">${formatKes(b.b2cTaxable)}</td>
        <td class="num">${formatKes(b.b2cVat)}</td>
        <td class="num">${formatKes(b.creditNoteVat > 0 ? -b.creditNoteVat : 0)}</td>
        <td class="num bold">${formatKes(b.netVat)}</td>
      </tr>`
    )
    .join('');

  const b2bRowsHtml = pack.outputB2bRows.length
    ? pack.outputB2bRows
        .map(
          (r) => `
        <tr>
          <td class="mono">${escapeHtml(r.buyerPin)}</td>
          <td>${escapeHtml(r.buyerName || '—')}</td>
          <td>${escapeHtml(r.date)}</td>
          <td class="mono">${escapeHtml(r.cuInvoiceNumber || 'PENDING')}</td>
          <td class="mono">${escapeHtml(r.receiptNumber)}</td>
          <td class="num">${formatKes(r.taxableValue)}</td>
          <td class="num">${formatKes(r.vatAmount)}</td>
          <td class="num">${formatKes(r.grossTotal)}</td>
        </tr>`
        )
        .join('')
    : `<tr><td colspan="8" class="empty">No B2B Buyer PIN invoices recorded for this period.</td></tr>`;

  const inputRowsHtml = pack.inputPurchaseRows.length
    ? pack.inputPurchaseRows
        .map(
          (r) => `
        <tr>
          <td class="mono">${escapeHtml(r.supplierKraPin || 'MISSING PIN')}</td>
          <td>${escapeHtml(r.supplierName)}</td>
          <td>${escapeHtml(r.date)}</td>
          <td class="mono">${escapeHtml(r.poNumber)}</td>
          <td class="num">${formatKes(r.taxableValue)}</td>
          <td class="num">${formatKes(r.vatAmount)}</td>
          <td>${r.claimable ? 'Claimable' : r.hasValidSupplierPin ? 'Zero VAT' : 'Blocked (No PIN)'}</td>
        </tr>`
        )
        .join('')
    : `<tr><td colspan="7" class="empty">No qualifying Purchase Orders recorded for this period.</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>KRA iTax VAT3 Filing Pack - ${escapeHtml(pack.businessName)} (${escapeHtml(pack.periodLabel)})</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; font-size: 10.5px; line-height: 1.4; }
    header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    h1 { font-size: 16px; margin: 0 0 2px 0; }
    h2 { font-size: 11.5px; margin: 14px 0 6px 0; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
    .meta { color: #475569; font-size: 10px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi-label { font-size: 9px; color: #64748b; text-transform: uppercase; }
    .kpi-val { font-size: 13px; font-weight: 700; font-family: ui-monospace, monospace; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 600; font-size: 9.5px; color: #334155; }
    .num { text-align: right; font-family: ui-monospace, monospace; white-space: nowrap; }
    .mono { font-family: ui-monospace, monospace; font-size: 9.5px; }
    .bold { font-weight: 700; }
    .empty { text-align: center; color: #64748b; padding: 10px; font-style: italic; }
    .warn { border: 1px solid #f59e0b; background: #fffbeb; padding: 7px 10px; border-radius: 6px; margin-bottom: 12px; font-size: 10px; color: #78350f; }
    footer { margin-top: 18px; border-top: 1px solid #e2e8f0; padding-top: 6px; font-size: 9px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>KRA iTax VAT3 Filing Pack</h1>
      <div class="meta">${escapeHtml(pack.businessName)} · Seller KRA PIN: <strong>${escapeHtml(pack.sellerKraPin || 'NOT SET')}</strong></div>
      <div class="meta">Period: <strong>${escapeHtml(pack.periodLabel)}</strong> · Scope: ${escapeHtml(pack.locationLabel)}</div>
    </div>
    <div class="meta" style="text-align:right">
      <div>Generated ${escapeHtml(formatShortDate(pack.generatedAt))}</div>
      <div>Currency: KES</div>
    </div>
  </header>

  ${
    pack.readiness.unverifiedSalesCount > 0 || pack.readiness.posMissingSupplierPinCount > 0
      ? `<div class="warn">
          <strong>Pre-Filing Exceptions:</strong>
          ${pack.readiness.unverifiedSalesCount > 0 ? `${pack.readiness.unverifiedSalesCount} unverified eTIMS receipt(s) (KES ${formatKes(pack.readiness.unverifiedSalesValueKes)}). ` : ''}
          ${pack.readiness.posMissingSupplierPinCount > 0 ? `${pack.readiness.posMissingSupplierPinCount} Purchase Order(s) missing valid Supplier KRA PIN (KES ${formatKes(pack.readiness.posMissingSupplierPinVatKes)} input VAT held).` : ''}
        </div>`
      : ''
  }

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Net Output VAT</div>
      <div class="kpi-val">KES ${formatKes(pack.totals.netOutputVat)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Credit Notes Adj.</div>
      <div class="kpi-val">-KES ${formatKes(pack.totals.creditNoteVat)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Claimable Input VAT</div>
      <div class="kpi-val">KES ${formatKes(pack.totals.claimableInputVat)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">${pack.totals.netVatPayable >= 0 ? 'Net VAT Payable' : 'VAT Credit Carry-Fwd'}</div>
      <div class="kpi-val">KES ${formatKes(Math.abs(pack.totals.netVatPayable))}</div>
    </div>
  </div>

  <h2>1. Output VAT Summary by Tax Band</h2>
  <table>
    <thead>
      <tr>
        <th>KRA Tax Band</th>
        <th class="num">B2B Taxable</th>
        <th class="num">B2B VAT</th>
        <th class="num">B2C Taxable</th>
        <th class="num">B2C VAT</th>
        <th class="num">CN VAT Adj.</th>
        <th class="num">Net Output VAT</th>
      </tr>
    </thead>
    <tbody>${bandRowsHtml}</tbody>
  </table>

  <h2>2. B2B Registered Buyer Sales Schedule (${pack.outputB2bRows.length})</h2>
  <table>
    <thead>
      <tr>
        <th>Buyer PIN</th>
        <th>Buyer Name</th>
        <th>Date</th>
        <th>CU Inv #</th>
        <th>Receipt #</th>
        <th class="num">Taxable</th>
        <th class="num">VAT</th>
        <th class="num">Gross</th>
      </tr>
    </thead>
    <tbody>${b2bRowsHtml}</tbody>
  </table>

  <h2>3. Input VAT from Purchase Orders (${pack.inputPurchaseRows.length})</h2>
  <table>
    <thead>
      <tr>
        <th>Supplier PIN</th>
        <th>Supplier Name</th>
        <th>Date</th>
        <th>PO #</th>
        <th class="num">Taxable</th>
        <th class="num">Input VAT</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>${inputRowsHtml}</tbody>
  </table>

  <footer>
    <span>SokoPoS Accounting Pack · Reconcile against KRA iTax portal before filing by the 20th of the following month.</span>
    <span>Prepared for ${escapeHtml(pack.businessName)}</span>
  </footer>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        window.setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 2000);
      }
    }, 250);
  }
}
