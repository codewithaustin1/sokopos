import { KraItemTypeCode, KraTaxTypeCode, Location, Product, Supplier } from '../types';
import {
  getExpectedTaxRateForCode,
  isValidKraItemClassCode,
  KRA_ITEM_CLASSIFICATION_BY_CODE,
  LEGACY_INVALID_KRA_ITEM_CLASS_CODES,
  normalizeKraItemClassCode,
  normalizeKraItemTypeCode,
  normalizeKraPackageUnitCodeWithFallback,
  normalizeKraQuantityUnitCodeWithFallback,
  normalizeOriginNationCode,
  parseKraLeviesInput,
  VALID_KRA_TAX_CODES,
} from './etimsFiscalMapper';

/** Hard upload limits enforced before reading or fully parsing CSV input. */
export const MAX_CSV_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_CSV_ROWS = 5_000;

/**
 * Counts non-empty data rows (excluding comment/note lines and the header row)
 * without building full parsed row arrays or preview objects.
 */
export function countCsvDataRows(rawText: string): number {
  const text = rawText.replace(/^\uFEFF/, '');
  let inQuotes = false;
  let lineStart = 0;
  let nonNoteRows = 0;

  const inspectLine = (start: number, end: number) => {
    let i = start;
    while (i < end && (text[i] === ' ' || text[i] === '\t')) i += 1;
    if (i >= end) return;
    const ch = text[i];
    if (ch === '#') return;
    if (ch === '"') {
      let j = i + 1;
      while (j < end && (text[j] === ' ' || text[j] === '\t')) j += 1;
      if (j < end && text[j] === '#') return;
    }
    nonNoteRows += 1;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === '\r' || ch === '\n') {
      inspectLine(lineStart, i);
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      lineStart = i + 1;
    }
  }
  inspectLine(lineStart, text.length);

  return Math.max(0, nonNoteRows - 1);
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function triggerCsvDownload(csvContent: string, filename: string): void {
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportProductsToCsv(
  products: Product[],
  locations: Location[],
  includeCostPrice: boolean,
  filenamePrefix = 'sokopos-inventory'
): void {
  const headers: string[] = [
    'Name',
    'SKU',
    'Barcode',
    'Category',
    'Supplier',
    ...(includeCostPrice ? ['Buying Price'] : []),
    'Selling Price',
    'Unit',
    'Reorder Point',
    'Description',
    'Item Type',
    'Tax Code',
    'Tax Rate',
    'Item Class Code',
    'Package Unit',
    'Quantity Unit',
    'Origin Country',
    'Insurable',
    'Levies',
    ...locations.map((loc) => `Stock (${loc.name})`),
  ];

  const rows = products.map((p) => [
    p.name,
    p.sku,
    p.barcode,
    p.category || 'All',
    p.supplierName || '',
    ...(includeCostPrice ? [p.buyingPrice.toFixed(2)] : []),
    p.sellingPrice.toFixed(2),
    p.unit || 'piece',
    String(p.reorderPoint ?? 10),
    p.description || '',
    p.itemTypeCode || '2',
    p.taxTypeCode || '',
    Number.isFinite(Number(p.taxRate)) ? `${Math.round(Number(p.taxRate) * 100)}%` : '16%',
    p.itemClassCode || '',
    p.packageUnitCode || '',
    p.quantityUnitCode || '',
    p.originNationCode || '',
    typeof p.insurable === 'boolean' ? (p.insurable ? 'TRUE' : 'FALSE') : '',
    Array.isArray(p.levies) && p.levies.length > 0 ? p.levies.join(';') : '',
    ...locations.map((loc) => (p.itemTypeCode === '3' ? '0' : String(p.stockByLocation?.[loc.id] ?? 0))),
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  const dateTag = new Date().toISOString().split('T')[0];
  triggerCsvDownload(lines.join('\r\n'), `${filenamePrefix}-${dateTag}.csv`);
}

export function downloadProductCsvTemplate(locations: Location[]): void {
  const branchCols =
    locations.length > 0
      ? locations.map((loc) => `Stock (${loc.name}) (optional)`)
      : ['Stock (optional)'];
  const instructionRows: string[][] = [
    [
      '# INSTRUCTIONS: Required columns are marked with * (Name *, Selling Price *). All columns marked (optional) may be left blank. These # note rows are automatically skipped on upload.',
    ],
    [
      '# TAX FORMATS: Tax Code accepts A (Exempt 0%), B (VAT 16%), C (Zero-Rated 0%), D (Non-VAT 0%), or E (Other Rate/Fuel 8%). Tax Rate accepts 16%, 8%, or 0% (or decimals 0.16, 0.08, 0). If both are filled, they must match.',
    ],
    [
      '# KRA CODES: Item Class Code expects a verified 8-digit KRA/DigiTax code (e.g. 99012022 flour, 99011021 milk, 72100000 services; 8-10 digits accepted with warning if unverified). Item Type: 1 = Raw Material, 2 = Finished Product (default), 3 = Service (no stock).',
    ],
    [
      '# OPTIONAL EXTRAS: Origin Country = 2-letter ISO code (e.g. KE). Package Unit = NT, CT, PK, BG, BX, BQ, BV, BC. Quantity Unit = U, KG, G, L, ML, M. Unrecognized units warn and fall back to NT / U. Insurable = TRUE or FALSE. Levies = semicolon-separated codes.',
    ],
  ];
  const headers = [
    'Name *',
    'SKU (optional)',
    'Barcode (optional)',
    'Category (optional)',
    'Supplier (optional)',
    'Buying Price (optional)',
    'Selling Price *',
    'Unit (optional)',
    'Reorder Point (optional)',
    'Description (optional)',
    'Item Type (optional)',
    'Tax Code (optional)',
    'Tax Rate (optional)',
    'Item Class Code (optional)',
    'Package Unit (optional)',
    'Quantity Unit (optional)',
    'Origin Country (optional)',
    'Insurable (optional)',
    'Levies (optional)',
    ...branchCols,
  ];
  const sampleRows = [
    [
      'Jogoo Maize Meal 2kg',
      'SKU-1042',
      '6161100123456',
      'Flour & Grains',
      'Unga Mills East Africa Ltd',
      '145.00',
      '180.00',
      'packet',
      '15',
      'Fortified sifted maize meal',
      '2',
      'C',
      '0%',
      '99012022',
      'PK',
      'U',
      'KE',
      'FALSE',
      '',
      ...branchCols.map(() => '25'),
    ],
    [
      'Brookside Fresh Milk 500ml',
      'SKU-2085',
      '6161100654321',
      'Dairy & Eggs',
      'Brookside Dairy Ltd',
      '52.00',
      '65.00',
      'carton',
      '20',
      'Pasteurized whole milk pouch',
      '2',
      'A',
      '0%',
      '99011021',
      'PK',
      'U',
      'KE',
      'FALSE',
      '',
      ...branchCols.map(() => '40'),
    ],
    [
      'Screen Replacement Labour',
      'SRV-301',
      '',
      'Repair Services',
      '',
      '0.00',
      '1500.00',
      'service',
      '0',
      'Non-stock workshop service',
      '3',
      'B',
      '16%',
      '72100000',
      'NT',
      'U',
      'KE',
      'FALSE',
      '',
      ...branchCols.map(() => '0'),
    ],
  ];
  const csv = [...instructionRows, headers, ...sampleRows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
  triggerCsvDownload(csv, 'sokopos-products-template.csv');
}

interface CsvLineRow {
  lineNumber: number;
  cells: string[];
}

function parseCsvRowsWithLineNumbers(rawText: string): CsvLineRow[] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: CsvLineRow[] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let currentLine = 1;
  let rowStartLine = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\r') {
          if (text[i + 1] === '\n') i += 1;
          currentLine += 1;
          field += '\n';
        } else if (ch === '\n') {
          currentLine += 1;
          field += ch;
        } else {
          field += ch;
        }
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push({ lineNumber: rowStartLine, cells: row });
      }
      row = [];
      field = '';
      currentLine += 1;
      rowStartLine = currentLine;
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push({ lineNumber: rowStartLine, cells: row });
  }
  return rows;
}

export function parseCsvMatrix(rawText: string): string[][] {
  return parseCsvRowsWithLineNumbers(rawText).map((r) => r.cells);
}

export type CsvOptionalFieldKey =
  | 'taxTypeCode'
  | 'taxRate'
  | 'itemTypeCode'
  | 'itemClassCode'
  | 'packageUnitCode'
  | 'quantityUnitCode'
  | 'originNationCode'
  | 'insurable'
  | 'levies';

export interface ParsedCsvProductRow {
  rowNumber: number;
  status: 'new' | 'duplicate' | 'error';
  error?: string;
  errors: string[];
  warnings: string[];
  isDuplicateInFile?: boolean;
  isUnverifiedKraCode?: boolean;
  digitaxMetadataChanged?: boolean;
  matchedProductId?: string;
  providedOptionalFields: CsvOptionalFieldKey[];
  draft: Omit<Product, 'id' | 'businessId'>;
}

export interface AnalyzedCsvResult {
  headers: string[];
  unrecognizedHeaders: string[];
  missingRequiredColumns: string[];
  detectedFormat: 'sokopos' | 'digitax' | 'mixed';
  skippedNoteRows: number;
  newCategories: string[];
  rows: ParsedCsvProductRow[];
}

function isCommentNoteRow(cells: string[]): boolean {
  const firstNonEmpty = cells.find((c) => c.trim().length > 0) || '';
  return firstNonEmpty.trim().startsWith('#');
}

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/\(\s*(optional|required)\s*\)/g, ' ')
    .replace(/\*/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseOptionalBoolean(raw: string): boolean | undefined | 'INVALID' {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return undefined;
  if (['true', 'yes', 'y', '1'].includes(cleaned)) return true;
  if (['false', 'no', 'n', '0'].includes(cleaned)) return false;
  return 'INVALID';
}

function parseTaxRateInput(raw: string): number | null | 'INVALID' {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hadPercent = trimmed.includes('%');
  const numericStr = trimmed.replace(/[%\s,]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(numericStr)) return 'INVALID';
  const parsed = Number(numericStr);
  if (!Number.isFinite(parsed) || parsed < 0) return 'INVALID';
  const ratio = hadPercent || parsed > 1 ? parsed / 100 : parsed;
  if (Math.abs(ratio - 0.16) < 0.0005) return 0.16;
  if (Math.abs(ratio - 0.08) < 0.0005) return 0.08;
  if (Math.abs(ratio) < 0.0005) return 0;
  return 'INVALID';
}

function formatPctLabel(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function mapRateToDefaultKraTaxCode(rate: number, existingCode?: KraTaxTypeCode): KraTaxTypeCode {
  if (Math.abs(rate - 0.16) < 0.0005) return 'B';
  if (Math.abs(rate - 0.08) < 0.0005) return 'E';
  // Preserve Exempt (A) or Non-VAT (D) if already assigned on a 0% product
  if (existingCode === 'A' || existingCode === 'C' || existingCode === 'D') {
    return existingCode;
  }
  return 'C';
}

function normalizeUnitCode(val?: string | null): string {
  return String(val ?? '').trim().toUpperCase();
}

function normalizeLeviesKey(list?: string[] | null): string {
  if (!Array.isArray(list) || list.length === 0) return '';
  return list
    .map((x) => String(x).trim().toUpperCase())
    .filter(Boolean)
    .sort()
    .join(';');
}

function hasDigitaxMetadataDiff(
  existing: Product,
  draft: Omit<Product, 'id' | 'businessId'>,
  providedOptionalFields: CsvOptionalFieldKey[]
): boolean {
  const provided = new Set(providedOptionalFields);
  if (provided.has('taxTypeCode') && draft.taxTypeCode !== existing.taxTypeCode) {
    return true;
  }
  if (
    provided.has('itemClassCode') &&
    normalizeKraItemClassCode(draft.itemClassCode) !==
      normalizeKraItemClassCode(existing.itemClassCode)
  ) {
    return true;
  }
  if (
    provided.has('itemTypeCode') &&
    (normalizeKraItemTypeCode(draft.itemTypeCode) || '2') !==
      (normalizeKraItemTypeCode(existing.itemTypeCode) || '2')
  ) {
    return true;
  }
  if (
    provided.has('packageUnitCode') &&
    normalizeUnitCode(draft.packageUnitCode) !== normalizeUnitCode(existing.packageUnitCode)
  ) {
    return true;
  }
  if (
    provided.has('quantityUnitCode') &&
    normalizeUnitCode(draft.quantityUnitCode) !== normalizeUnitCode(existing.quantityUnitCode)
  ) {
    return true;
  }
  if (
    provided.has('originNationCode') &&
    (normalizeOriginNationCode(draft.originNationCode) || '') !==
      (normalizeOriginNationCode(existing.originNationCode) || '')
  ) {
    return true;
  }
  if (provided.has('insurable') && draft.insurable !== existing.insurable) {
    return true;
  }
  if (provided.has('levies') && normalizeLeviesKey(draft.levies) !== normalizeLeviesKey(existing.levies)) {
    return true;
  }
  return false;
}

export function analyzeImportedProductsCsv(
  csvText: string,
  existingProducts: Product[],
  suppliers: Supplier[],
  locations: Location[],
  activeLocationId: string,
  existingCategories: string[] = []
): AnalyzedCsvResult {
  const allLineRows = parseCsvRowsWithLineNumbers(csvText);
  let skippedNoteRows = 0;
  const nonNoteRows: CsvLineRow[] = [];
  for (const entry of allLineRows) {
    if (isCommentNoteRow(entry.cells)) {
      skippedNoteRows += 1;
    } else {
      nonNoteRows.push(entry);
    }
  }

  if (nonNoteRows.length === 0) {
    return {
      headers: [],
      unrecognizedHeaders: [],
      missingRequiredColumns: ['Name', 'Selling Price'],
      detectedFormat: 'sokopos',
      skippedNoteRows,
      newCategories: [],
      rows: [],
    };
  }

  const rawHeaders = nonNoteRows[0].cells;
  const normHeaders = rawHeaders.map(normalizeHeader);
  const recognizedColIndices = new Set<number>();

  const findExact = (candidates: string[]) =>
    normHeaders.findIndex((h) => candidates.includes(h));

  const findCol = (exactCandidates: string[], fallbackIncludes: string[] = []) => {
    const exactIdx = findExact(exactCandidates);
    if (exactIdx >= 0) {
      recognizedColIndices.add(exactIdx);
      return exactIdx;
    }
    if (fallbackIncludes.length === 0) return -1;
    const partialIdx = normHeaders.findIndex((h) => fallbackIncludes.some((c) => h.includes(c)));
    if (partialIdx >= 0) {
      recognizedColIndices.add(partialIdx);
    }
    return partialIdx;
  };

  // Detect whether CSV uses DigiTax snake_case headers, SokoPoS headers, or a mix
  const digitaxHeaderSignals = [
    'item name',
    'default unit price',
    'item type code',
    'item class code',
    'tax type code',
    'origin nation code',
    'package unit code',
    'quantity unit code',
    'stock quantity',
    'bar code',
  ];
  const sokoposHeaderSignals = ['name', 'selling price', 'buying price', 'reorder point'];
  const hasDigitaxHeaders = normHeaders.some((h) => digitaxHeaderSignals.includes(h));
  const hasSokoposHeaders = normHeaders.some((h) => sokoposHeaderSignals.includes(h));
  const detectedFormat: 'sokopos' | 'digitax' | 'mixed' =
    hasDigitaxHeaders && hasSokoposHeaders
      ? 'mixed'
      : hasDigitaxHeaders
      ? 'digitax'
      : 'sokopos';

  const nameIdx = findCol(
    ['item name', 'product name', 'name', 'title'],
    ['product name', 'item name']
  );
  const skuIdx = findCol(['sku', 'product code', 'item code']);
  const barcodeIdx = findCol(
    ['barcode', 'bar code', 'ean', 'upc', 'gtin'],
    ['barcode', 'bar code']
  );
  const categoryIdx = findCol(['category', 'dept', 'department'], ['category']);
  const supplierIdx = findCol(['supplier', 'vendor'], ['supplier']);
  const buyingIdx = findCol(
    ['buying price', 'cost price', 'buying', 'cost', 'unit cost'],
    ['buying price', 'cost price']
  );
  const sellingIdx = findCol(
    ['selling price', 'default unit price', 'unit price', 'retail price', 'selling', 'price'],
    ['selling price', 'default unit price', 'retail price']
  );
  const unitIdx = findCol(['unit', 'uom', 'unit of measure']);
  const reorderIdx = findCol(['reorder point', 'reorder', 'min stock'], ['reorder']);
  const descIdx = findCol(['description', 'notes'], ['description']);

  // KRA / DigiTax optional columns
  const itemTypeIdx = findCol(
    ['item type', 'item type code', 'kind', 'product kind'],
    ['item type code']
  );
  const taxCodeIdx = findCol(
    ['tax code', 'tax type code', 'kra tax code', 'tax class'],
    ['tax type code', 'kra tax code']
  );
  const taxRateIdx = findCol(
    ['tax rate', 'vat rate', 'vat', 'tax percent', 'tax percentage', 'vat percent', 'vat percentage'],
    ['tax rate', 'vat rate']
  );
  const itemClassIdx = findCol(
    ['item class code', 'item class', 'kra class code', 'unspsc'],
    ['item class code']
  );
  const packageUnitIdx = findCol(
    ['package unit', 'package unit code', 'packaging', 'package code'],
    ['package unit code']
  );
  const quantityUnitIdx = findCol(
    ['quantity unit', 'quantity unit code', 'qty unit'],
    ['quantity unit code']
  );
  const originNationIdx = findCol(
    ['origin country', 'origin nation code', 'country of origin', 'origin'],
    ['origin nation code']
  );
  const insurableIdx = findCol(['insurable'], ['insurable']);
  const leviesIdx = findCol(['levies', 'levy'], ['levies']);

  // Explicitly recognize ignored DigiTax export column callback_url so it doesn't trigger a typo warning
  normHeaders.forEach((h, idx) => {
    if (h === 'callback url') recognizedColIndices.add(idx);
  });

  // Map stock columns to locations (supports both "Stock (Branch) (optional)" and DigiTax "stock_quantity(optional)")
  const branchStockCols: Array<{ colIndex: number; locationId: string }> = [];
  rawHeaders.forEach((rawH, idx) => {
    const low = rawH.trim().toLowerCase();
    const norm = normHeaders[idx];
    const isGenericStockHeader =
      norm === 'stock' ||
      norm === 'qty' ||
      norm === 'quantity' ||
      norm === 'stock quantity';
    if (!low.startsWith('stock') && !isGenericStockHeader) return;
    if (norm === 'reorder' || norm === 'min stock') return;

    const matchedLoc = locations.find((loc) => {
      const n = loc.name.toLowerCase();
      const code = (loc.code || '').toLowerCase();
      return low.includes(n) || (code && low.includes(code)) || low.includes(loc.id.toLowerCase());
    });
    if (matchedLoc) {
      branchStockCols.push({ colIndex: idx, locationId: matchedLoc.id });
      recognizedColIndices.add(idx);
    } else if (isGenericStockHeader) {
      branchStockCols.push({ colIndex: idx, locationId: activeLocationId });
      recognizedColIndices.add(idx);
    }
  });

  // Any remaining non-empty header not matched above is reported so typos never fail silently
  const unrecognizedHeaders: string[] = [];
  rawHeaders.forEach((rawH, idx) => {
    const trimmed = rawH.trim();
    if (!trimmed) return;
    if (!recognizedColIndices.has(idx)) {
      unrecognizedHeaders.push(trimmed);
    }
  });

  const missingRequiredColumns: string[] = [];
  if (nameIdx < 0) missingRequiredColumns.push('Name (or item_name)');
  if (sellingIdx < 0) missingRequiredColumns.push('Selling Price (or default_unit_price)');

  if (nonNoteRows.length < 2) {
    return {
      headers: rawHeaders,
      unrecognizedHeaders,
      missingRequiredColumns,
      detectedFormat,
      skippedNoteRows,
      newCategories: [],
      rows: [],
    };
  }

  const skuLookup = new Map<string, Product>();
  const barcodeLookup = new Map<string, Product>();
  existingProducts.forEach((p) => {
    if (p.sku) skuLookup.set(p.sku.trim().toLowerCase(), p);
    if (p.barcode) barcodeLookup.set(p.barcode.trim().toLowerCase(), p);
  });

  const seenSkuRowMap = new Map<string, number>();
  const seenBarcodeRowMap = new Map<string, number>();

  const existingCategorySet = new Set(
    existingCategories.map((c) => c.trim().toLowerCase()).filter(Boolean)
  );
  existingCategorySet.add('all');
  const discoveredNewCategoryMap = new Map<string, string>();

  const rows: ParsedCsvProductRow[] = [];

  for (let r = 1; r < nonNoteRows.length; r++) {
    const { lineNumber, cells: cols } = nonNoteRows[r];
    const errors: string[] = [];
    const warnings: string[] = [];

    const name = nameIdx >= 0 ? (cols[nameIdx] || '').trim() : '';
    const rawSku = skuIdx >= 0 ? (cols[skuIdx] || '').trim() : '';
    const rawBarcode = barcodeIdx >= 0 ? (cols[barcodeIdx] || '').trim() : '';
    const category = categoryIdx >= 0 && cols[categoryIdx]?.trim() ? cols[categoryIdx].trim() : 'All';
    const rawSupplier = supplierIdx >= 0 ? (cols[supplierIdx] || '').trim() : '';
    const rawBuyingStr = buyingIdx >= 0 ? (cols[buyingIdx] || '').trim() : '';
    const rawBuyingCleaned = rawBuyingStr.replace(/[^0-9.-]/g, '');
    const rawBuying = buyingIdx >= 0 && rawBuyingStr ? Number(rawBuyingCleaned) : 0;
    const rawSellingStr = sellingIdx >= 0 ? (cols[sellingIdx] || '').trim() : '';
    const rawSellingCleaned = rawSellingStr.replace(/[^0-9.-]/g, '');
    const rawSelling = sellingIdx >= 0 && rawSellingStr ? Number(rawSellingCleaned) : NaN;
    const unitRaw = unitIdx >= 0 ? (cols[unitIdx] || '').trim() : '';
    const rawReorder =
      reorderIdx >= 0 ? parseInt((cols[reorderIdx] || '').replace(/[^0-9]/g, ''), 10) : 10;
    const description = descIdx >= 0 ? (cols[descIdx] || '').trim() : '';

    // Parse optional KRA / DigiTax columns
    const rawItemType = itemTypeIdx >= 0 ? (cols[itemTypeIdx] || '').trim() : '';
    const rawTaxCode = taxCodeIdx >= 0 ? (cols[taxCodeIdx] || '').trim().toUpperCase() : '';
    const rawTaxRate = taxRateIdx >= 0 ? (cols[taxRateIdx] || '').trim() : '';
    const rawItemClass = itemClassIdx >= 0 ? normalizeKraItemClassCode(cols[itemClassIdx]) : '';
    const rawPackageUnit = packageUnitIdx >= 0 ? (cols[packageUnitIdx] || '').trim().toUpperCase() : '';
    const rawQuantityUnit =
      quantityUnitIdx >= 0 ? (cols[quantityUnitIdx] || '').trim().toUpperCase() : '';
    const rawOriginNation = originNationIdx >= 0 ? (cols[originNationIdx] || '').trim() : '';
    const rawInsurable = insurableIdx >= 0 ? (cols[insurableIdx] || '').trim() : '';
    const rawLevies = leviesIdx >= 0 ? (cols[leviesIdx] || '').trim() : '';

    const providedOptionalFields: CsvOptionalFieldKey[] = [];

    if (!name) {
      errors.push('Missing product name');
    }
    if (!Number.isFinite(rawSelling) || rawSelling < 0) {
      errors.push('Invalid or missing selling price');
    }
    if (!Number.isFinite(rawBuying) || rawBuying < 0) {
      errors.push('Invalid buying price');
    }

    // Intra-file duplicate detection (only for explicitly provided SKU/barcode)
    let isDuplicateInFile = false;
    if (rawSku) {
      const skuKey = rawSku.toLowerCase();
      const firstRow = seenSkuRowMap.get(skuKey);
      if (firstRow !== undefined) {
        errors.push(`Duplicate SKU "${rawSku}" (already appears on row ${firstRow})`);
        isDuplicateInFile = true;
      } else {
        seenSkuRowMap.set(skuKey, lineNumber);
      }
    }
    if (rawBarcode) {
      const bcKey = rawBarcode.toLowerCase();
      const firstRow = seenBarcodeRowMap.get(bcKey);
      if (firstRow !== undefined) {
        errors.push(`Duplicate barcode "${rawBarcode}" (already appears on row ${firstRow})`);
        isDuplicateInFile = true;
      } else {
        seenBarcodeRowMap.set(bcKey, lineNumber);
      }
    }

    const existingMatch =
      (rawSku && skuLookup.get(rawSku.toLowerCase())) ||
      (rawBarcode && barcodeLookup.get(rawBarcode.toLowerCase())) ||
      undefined;

    let itemTypeCode: KraItemTypeCode | undefined;
    if (rawItemType) {
      const normalized = normalizeKraItemTypeCode(rawItemType);
      if (!normalized) {
        errors.push(`Invalid item type "${rawItemType}" (use 1, 2, or 3)`);
      } else {
        itemTypeCode = normalized;
        providedOptionalFields.push('itemTypeCode');
      }
    }

    // Parse Tax Code (A–E) and optional Tax Rate (16%, 8%, 0%) with strict conflict check
    let parsedTaxCode: KraTaxTypeCode | undefined;
    let parsedTaxRateFromCode: number | null = null;
    if (rawTaxCode) {
      if ((VALID_KRA_TAX_CODES as readonly string[]).includes(rawTaxCode)) {
        parsedTaxCode = rawTaxCode as KraTaxTypeCode;
        parsedTaxRateFromCode = getExpectedTaxRateForCode(parsedTaxCode);
      } else {
        errors.push(`Invalid tax code "${rawTaxCode}" (use A, B, C, D, or E)`);
      }
    }

    let parsedTaxRate: number | null = null;
    if (rawTaxRate) {
      const rateRes = parseTaxRateInput(rawTaxRate);
      if (rateRes === 'INVALID') {
        errors.push(`Invalid tax rate "${rawTaxRate}" (use 16%, 8%, or 0%)`);
      } else {
        parsedTaxRate = rateRes;
      }
    }

    let taxTypeCode: KraTaxTypeCode | undefined;
    let derivedTaxRate: number | undefined;
    if (
      parsedTaxCode &&
      parsedTaxRateFromCode !== null &&
      parsedTaxRate !== null &&
      Math.abs(parsedTaxRateFromCode - parsedTaxRate) > 0.0005
    ) {
      errors.push(
        `Tax mismatch: Tax Code ${parsedTaxCode} (${formatPctLabel(parsedTaxRateFromCode)}) conflicts with Tax Rate ${formatPctLabel(parsedTaxRate)}`
      );
    } else if (parsedTaxCode) {
      taxTypeCode = parsedTaxCode;
      providedOptionalFields.push('taxTypeCode');
      if (parsedTaxRateFromCode !== null) {
        derivedTaxRate = parsedTaxRateFromCode;
        providedOptionalFields.push('taxRate');
      }
    } else if (parsedTaxRate !== null) {
      derivedTaxRate = parsedTaxRate;
      taxTypeCode = mapRateToDefaultKraTaxCode(parsedTaxRate, existingMatch?.taxTypeCode);
      providedOptionalFields.push('taxRate', 'taxTypeCode');
    }

    // Validate item_class_code: regex errors are hard failures; valid-format codes outside the verified 8-digit catalog warn
    let itemClassCode: string | undefined;
    let isUnverifiedKraCode = false;
    if (rawItemClass) {
      if (LEGACY_INVALID_KRA_ITEM_CLASS_CODES.has(rawItemClass)) {
        itemClassCode = undefined;
        warnings.push(
          `Legacy sample code "${rawItemClass}" was ignored — assign an 8-digit KRA code in SKU Pre-Flight Audit`
        );
      } else if (!isValidKraItemClassCode(rawItemClass)) {
        errors.push(`Invalid item_class_code "${rawItemClass}" (expected 8-10 digits)`);
      } else {
        itemClassCode = rawItemClass;
        providedOptionalFields.push('itemClassCode');
        if (!KRA_ITEM_CLASSIFICATION_BY_CODE.has(rawItemClass)) {
          isUnverifiedKraCode = true;
          warnings.push(
            `Unverified KRA class code "${rawItemClass}" (not in verified 8-digit catalog)`
          );
        }
      }
    }

    let packageUnitCode: string | undefined;
    if (rawPackageUnit) {
      const normalizedPkg = normalizeKraPackageUnitCodeWithFallback(rawPackageUnit);
      packageUnitCode = normalizedPkg.code;
      providedOptionalFields.push('packageUnitCode');
      if (normalizedPkg.isLegacyInvalid) {
        warnings.push(
          `Legacy package unit "${normalizedPkg.original}" is rejected by eTIMS — automatically fell back to "NT" (None). Update to BQ, BV, BC, or NT if needed.`
        );
      } else if (normalizedPkg.isFallback) {
        warnings.push(
          `Unrecognized package unit "${normalizedPkg.original}" — automatically fell back to "NT" (None).`
        );
      }
    }

    let quantityUnitCode: string | undefined;
    if (rawQuantityUnit) {
      const normalizedQty = normalizeKraQuantityUnitCodeWithFallback(rawQuantityUnit);
      quantityUnitCode = normalizedQty.code;
      providedOptionalFields.push('quantityUnitCode');
      if (normalizedQty.isFallback) {
        warnings.push(
          `Unrecognized quantity unit "${normalizedQty.original}" — automatically fell back to "U" (Unit).`
        );
      }
    }

    let originNationCode: string | undefined;
    if (rawOriginNation) {
      const normalizedOrigin = normalizeOriginNationCode(rawOriginNation);
      if (!normalizedOrigin) {
        errors.push(`Invalid origin country "${rawOriginNation}" (use ISO code e.g. KE)`);
      } else {
        originNationCode = normalizedOrigin;
        providedOptionalFields.push('originNationCode');
      }
    }

    let insurable: boolean | undefined;
    if (rawInsurable) {
      const parsedBool = parseOptionalBoolean(rawInsurable);
      if (parsedBool === 'INVALID') {
        errors.push(`Invalid insurable value "${rawInsurable}" (use TRUE or FALSE)`);
      } else if (typeof parsedBool === 'boolean') {
        insurable = parsedBool;
        providedOptionalFields.push('insurable');
      }
    }

    const levies = rawLevies ? parseKraLeviesInput(rawLevies) : [];
    if (levies.length > 0) providedOptionalFields.push('levies');

    const isService = itemTypeCode === '3';
    const unit = unitRaw || (isService ? 'service' : 'piece');

    const stockByLocation: Record<string, number> = {};
    locations.forEach((loc) => {
      stockByLocation[loc.id] = 0;
    });
    if (!isService) {
      branchStockCols.forEach(({ colIndex, locationId }) => {
        const parsed = parseInt((cols[colIndex] || '').replace(/[^0-9-]/g, ''), 10);
        if (Number.isFinite(parsed) && parsed >= 0) {
          stockByLocation[locationId] = parsed;
        }
      });
    }

    const sku = rawSku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`;
    const barcode =
      rawBarcode || (isService ? '' : `616${Math.floor(100000000 + Math.random() * 900000000)}`);

    const matchedSupplier = rawSupplier
      ? suppliers.find((s) => s.name.trim().toLowerCase() === rawSupplier.toLowerCase())
      : undefined;

    if (errors.length === 0 && category && category.toLowerCase() !== 'all') {
      const catKey = category.toLowerCase();
      if (!existingCategorySet.has(catKey) && !discoveredNewCategoryMap.has(catKey)) {
        discoveredNewCategoryMap.set(catKey, category);
      }
    }

    const draft: Omit<Product, 'id' | 'businessId'> = {
      name: name || 'Unnamed Item',
      sku,
      barcode,
      category,
      supplierId: matchedSupplier ? matchedSupplier.id : existingMatch?.supplierId ?? null,
      supplierName: matchedSupplier
        ? matchedSupplier.name
        : rawSupplier || existingMatch?.supplierName || null,
      buyingPrice: Number.isFinite(rawBuying) ? Math.max(0, rawBuying) : 0,
      sellingPrice: Number.isFinite(rawSelling) ? Math.max(0, rawSelling) : 0,
      unit,
      taxRate: derivedTaxRate ?? existingMatch?.taxRate ?? 0.16,
      ...(taxTypeCode ? { taxTypeCode } : {}),
      ...(itemTypeCode ? { itemTypeCode } : {}),
      ...(itemClassCode ? { itemClassCode } : {}),
      ...(packageUnitCode ? { packageUnitCode } : isService ? { packageUnitCode: 'NT' } : {}),
      ...(quantityUnitCode ? { quantityUnitCode } : {}),
      ...(originNationCode ? { originNationCode } : {}),
      ...(typeof insurable === 'boolean' ? { insurable } : {}),
      ...(levies.length > 0 ? { levies } : {}),
      reorderPoint: isService ? 0 : Number.isFinite(rawReorder) ? Math.max(0, rawReorder) : 10,
      description,
      stockByLocation,
    };

    const digitaxMetadataChanged = existingMatch
      ? hasDigitaxMetadataDiff(existingMatch, draft, providedOptionalFields)
      : false;

    rows.push({
      rowNumber: lineNumber,
      status: errors.length > 0 ? 'error' : existingMatch ? 'duplicate' : 'new',
      error: errors[0],
      errors,
      warnings,
      ...(isDuplicateInFile ? { isDuplicateInFile: true } : {}),
      ...(isUnverifiedKraCode ? { isUnverifiedKraCode: true } : {}),
      ...(digitaxMetadataChanged ? { digitaxMetadataChanged: true } : {}),
      matchedProductId: existingMatch?.id,
      providedOptionalFields,
      draft,
    });
  }

  return {
    headers: rawHeaders,
    unrecognizedHeaders,
    missingRequiredColumns,
    detectedFormat,
    skippedNoteRows,
    newCategories: Array.from(discoveredNewCategoryMap.values()),
    rows,
  };
}

