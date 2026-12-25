import { KraItemTypeCode, KraTaxTypeCode, Location, Product, Supplier } from '../types';
import {
  getExpectedTaxRateForCode,
  isValidKraItemClassCode,
  LEGACY_INVALID_KRA_ITEM_CLASS_CODES,
  normalizeKraItemClassCode,
  normalizeKraItemTypeCode,
  normalizeOriginNationCode,
  parseKraLeviesInput,
  VALID_KRA_TAX_CODES,
} from './etimsFiscalMapper';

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
  const branchCols = locations.length > 0 ? locations.map((loc) => `Stock (${loc.name})`) : ['Stock'];
  const headers = [
    'Name',
    'SKU',
    'Barcode',
    'Category',
    'Supplier',
    'Buying Price',
    'Selling Price',
    'Unit',
    'Reorder Point',
    'Description',
    'Item Type',
    'Tax Code',
    'Item Class Code',
    'Package Unit',
    'Quantity Unit',
    'Origin Country',
    'Insurable',
    'Levies',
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
      '5018190000',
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
      '5013170000',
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
      '7210000000',
      'NT',
      'U',
      'KE',
      'FALSE',
      '',
      ...branchCols.map(() => '0'),
    ],
  ];
  const csv = [headers, ...sampleRows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
  triggerCsvDownload(csv, 'sokopos-products-template.csv');
}

export function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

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
        field += ch;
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
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

export interface ParsedCsvProductRow {
  rowNumber: number;
  status: 'new' | 'duplicate' | 'error';
  error?: string;
  matchedProductId?: string;
  providedOptionalFields: Array<
    | 'taxTypeCode'
    | 'taxRate'
    | 'itemTypeCode'
    | 'itemClassCode'
    | 'packageUnitCode'
    | 'quantityUnitCode'
    | 'originNationCode'
    | 'insurable'
    | 'levies'
  >;
  draft: Omit<Product, 'id' | 'businessId'>;
}

export interface AnalyzedCsvResult {
  headers: string[];
  missingRequiredColumns: string[];
  detectedFormat: 'sokopos' | 'digitax' | 'mixed';
  newCategories: string[];
  rows: ParsedCsvProductRow[];
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseOptionalBoolean(raw: string): boolean | undefined | 'INVALID' {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return undefined;
  if (['true', 'yes', 'y', '1'].includes(cleaned)) return true;
  if (['false', 'no', 'n', '0'].includes(cleaned)) return false;
  return 'INVALID';
}

export function analyzeImportedProductsCsv(
  csvText: string,
  existingProducts: Product[],
  suppliers: Supplier[],
  locations: Location[],
  activeLocationId: string,
  existingCategories: string[] = []
): AnalyzedCsvResult {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return {
      headers: [],
      missingRequiredColumns: ['Name', 'Selling Price'],
      detectedFormat: 'sokopos',
      newCategories: [],
      rows: [],
    };
  }

  const rawHeaders = matrix[0];
  const normHeaders = rawHeaders.map(normalizeHeader);

  const findExact = (candidates: string[]) =>
    normHeaders.findIndex((h) => candidates.includes(h));

  const findCol = (exactCandidates: string[], fallbackIncludes: string[] = []) => {
    const exactIdx = findExact(exactCandidates);
    if (exactIdx >= 0) return exactIdx;
    if (fallbackIncludes.length === 0) return -1;
    return normHeaders.findIndex((h) => fallbackIncludes.some((c) => h.includes(c)));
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
    'stock quantity optional',
    'bar code optional',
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
    ['barcode', 'bar code', 'bar code optional', 'ean', 'upc', 'gtin'],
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

  // KRA / DigiTax optional columns (callback_url is intentionally ignored)
  const itemTypeIdx = findCol(
    ['item type', 'item type code', 'kind', 'product kind'],
    ['item type code']
  );
  const taxCodeIdx = findCol(
    ['tax code', 'tax type code', 'kra tax code', 'tax class'],
    ['tax type code', 'kra tax code']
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
  const insurableIdx = findCol(
    ['insurable', 'insurable optional'],
    ['insurable']
  );
  const leviesIdx = findCol(
    ['levies', 'levies optional', 'levy'],
    ['levies']
  );

  const missingRequiredColumns: string[] = [];
  if (nameIdx < 0) missingRequiredColumns.push('Name (or item_name)');
  if (sellingIdx < 0) missingRequiredColumns.push('Selling Price (or default_unit_price)');

  if (matrix.length < 2) {
    return {
      headers: rawHeaders,
      missingRequiredColumns,
      detectedFormat,
      newCategories: [],
      rows: [],
    };
  }

  // Map stock columns to locations (supports both "Stock (Branch)" and DigiTax "stock_quantity(optional)")
  const branchStockCols: Array<{ colIndex: number; locationId: string }> = [];
  rawHeaders.forEach((rawH, idx) => {
    const low = rawH.trim().toLowerCase();
    const norm = normHeaders[idx];
    const isGenericStockHeader =
      norm === 'stock' ||
      norm === 'qty' ||
      norm === 'quantity' ||
      norm === 'stock quantity' ||
      norm === 'stock quantity optional';
    if (!low.startsWith('stock') && !isGenericStockHeader) return;
    if (norm === 'reorder' || norm === 'min stock') return;

    const matchedLoc = locations.find((loc) => {
      const n = loc.name.toLowerCase();
      const code = (loc.code || '').toLowerCase();
      return low.includes(n) || (code && low.includes(code)) || low.includes(loc.id.toLowerCase());
    });
    if (matchedLoc) {
      branchStockCols.push({ colIndex: idx, locationId: matchedLoc.id });
    } else if (isGenericStockHeader) {
      branchStockCols.push({ colIndex: idx, locationId: activeLocationId });
    }
  });

  const skuLookup = new Map<string, Product>();
  const barcodeLookup = new Map<string, Product>();
  existingProducts.forEach((p) => {
    if (p.sku) skuLookup.set(p.sku.trim().toLowerCase(), p);
    if (p.barcode) barcodeLookup.set(p.barcode.trim().toLowerCase(), p);
  });

  const existingCategorySet = new Set(
    existingCategories.map((c) => c.trim().toLowerCase()).filter(Boolean)
  );
  existingCategorySet.add('all');
  const discoveredNewCategoryMap = new Map<string, string>();

  const rows: ParsedCsvProductRow[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const cols = matrix[r];
    const name = nameIdx >= 0 ? (cols[nameIdx] || '').trim() : '';
    const rawSku = skuIdx >= 0 ? (cols[skuIdx] || '').trim() : '';
    const rawBarcode = barcodeIdx >= 0 ? (cols[barcodeIdx] || '').trim() : '';
    const category = categoryIdx >= 0 && cols[categoryIdx]?.trim() ? cols[categoryIdx].trim() : 'All';
    const rawSupplier = supplierIdx >= 0 ? (cols[supplierIdx] || '').trim() : '';
    const rawBuying = buyingIdx >= 0 ? Number((cols[buyingIdx] || '').replace(/[^0-9.-]/g, '')) : 0;
    const rawSelling = sellingIdx >= 0 ? Number((cols[sellingIdx] || '').replace(/[^0-9.-]/g, '')) : NaN;
    const unitRaw = unitIdx >= 0 ? (cols[unitIdx] || '').trim() : '';
    const rawReorder = reorderIdx >= 0 ? parseInt((cols[reorderIdx] || '').replace(/[^0-9]/g, ''), 10) : 10;
    const description = descIdx >= 0 ? (cols[descIdx] || '').trim() : '';

    // Parse optional KRA / DigiTax columns
    const rawItemType = itemTypeIdx >= 0 ? (cols[itemTypeIdx] || '').trim() : '';
    const rawTaxCode = taxCodeIdx >= 0 ? (cols[taxCodeIdx] || '').trim().toUpperCase() : '';
    const rawItemClass = itemClassIdx >= 0 ? normalizeKraItemClassCode(cols[itemClassIdx]) : '';
    const rawPackageUnit = packageUnitIdx >= 0 ? (cols[packageUnitIdx] || '').trim().toUpperCase() : '';
    const rawQuantityUnit = quantityUnitIdx >= 0 ? (cols[quantityUnitIdx] || '').trim().toUpperCase() : '';
    const rawOriginNation = originNationIdx >= 0 ? (cols[originNationIdx] || '').trim() : '';
    const rawInsurable = insurableIdx >= 0 ? (cols[insurableIdx] || '').trim() : '';
    const rawLevies = leviesIdx >= 0 ? (cols[leviesIdx] || '').trim() : '';

    const providedOptionalFields: ParsedCsvProductRow['providedOptionalFields'] = [];

    let itemTypeCode: KraItemTypeCode | undefined;
    let itemTypeError: string | undefined;
    if (rawItemType) {
      const normalized = normalizeKraItemTypeCode(rawItemType);
      if (!normalized) {
        itemTypeError = `Invalid item type "${rawItemType}" (use 1, 2, or 3)`;
      } else {
        itemTypeCode = normalized;
        providedOptionalFields.push('itemTypeCode');
      }
    }

    let taxTypeCode: KraTaxTypeCode | undefined;
    let taxCodeError: string | undefined;
    let derivedTaxRate: number | undefined;
    if (rawTaxCode) {
      if ((VALID_KRA_TAX_CODES as readonly string[]).includes(rawTaxCode)) {
        taxTypeCode = rawTaxCode as KraTaxTypeCode;
        providedOptionalFields.push('taxTypeCode');
        const expectedRate = getExpectedTaxRateForCode(taxTypeCode);
        if (expectedRate !== null) {
          derivedTaxRate = expectedRate;
          providedOptionalFields.push('taxRate');
        }
      } else {
        taxCodeError = `Invalid tax code "${rawTaxCode}" (use A, B, C, D, or E)`;
      }
    }

    let itemClassCode: string | undefined;
    let itemClassError: string | undefined;
    if (rawItemClass) {
      if (LEGACY_INVALID_KRA_ITEM_CLASS_CODES.has(rawItemClass)) {
        // Ignore legacy DigiTax sample header code gracefully
        itemClassCode = undefined;
      } else if (isValidKraItemClassCode(rawItemClass)) {
        itemClassCode = rawItemClass;
        providedOptionalFields.push('itemClassCode');
      } else {
        itemClassError = `Invalid item_class_code "${rawItemClass}" (expected 8-10 digits)`;
      }
    }

    const packageUnitCode = rawPackageUnit ? rawPackageUnit.slice(0, 8) : undefined;
    if (packageUnitCode) providedOptionalFields.push('packageUnitCode');

    const quantityUnitCode = rawQuantityUnit ? rawQuantityUnit.slice(0, 8) : undefined;
    if (quantityUnitCode) providedOptionalFields.push('quantityUnitCode');

    let originNationCode: string | undefined;
    let originError: string | undefined;
    if (rawOriginNation) {
      const normalizedOrigin = normalizeOriginNationCode(rawOriginNation);
      if (!normalizedOrigin) {
        originError = `Invalid origin country "${rawOriginNation}" (use ISO code e.g. KE)`;
      } else {
        originNationCode = normalizedOrigin;
        providedOptionalFields.push('originNationCode');
      }
    }

    let insurable: boolean | undefined;
    let insurableError: string | undefined;
    if (rawInsurable) {
      const parsedBool = parseOptionalBoolean(rawInsurable);
      if (parsedBool === 'INVALID') {
        insurableError = `Invalid insurable value "${rawInsurable}" (use TRUE or FALSE)`;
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
    const barcode = rawBarcode || (isService ? '' : `616${Math.floor(100000000 + Math.random() * 900000000)}`);

    const matchedSupplier = rawSupplier
      ? suppliers.find((s) => s.name.trim().toLowerCase() === rawSupplier.toLowerCase())
      : undefined;

    const existingMatch =
      (rawSku && skuLookup.get(rawSku.toLowerCase())) ||
      (rawBarcode && barcodeLookup.get(rawBarcode.toLowerCase())) ||
      undefined;

    let error: string | undefined;
    if (!name) {
      error = 'Missing product name';
    } else if (!Number.isFinite(rawSelling) || rawSelling < 0) {
      error = 'Invalid or missing selling price';
    } else if (!Number.isFinite(rawBuying) || rawBuying < 0) {
      error = 'Invalid buying price';
    } else if (itemTypeError) {
      error = itemTypeError;
    } else if (taxCodeError) {
      error = taxCodeError;
    } else if (itemClassError) {
      error = itemClassError;
    } else if (originError) {
      error = originError;
    } else if (insurableError) {
      error = insurableError;
    }

    if (!error && category && category.toLowerCase() !== 'all') {
      const catKey = category.toLowerCase();
      if (!existingCategorySet.has(catKey) && !discoveredNewCategoryMap.has(catKey)) {
        discoveredNewCategoryMap.set(catKey, category);
      }
    }

    rows.push({
      rowNumber: r + 1,
      status: error ? 'error' : existingMatch ? 'duplicate' : 'new',
      error,
      matchedProductId: existingMatch?.id,
      providedOptionalFields,
      draft: {
        name: name || 'Unnamed Item',
        sku,
        barcode,
        category,
        supplierId: matchedSupplier ? matchedSupplier.id : existingMatch?.supplierId ?? null,
        supplierName: matchedSupplier ? matchedSupplier.name : rawSupplier || existingMatch?.supplierName || null,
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
      },
    });
  }

  return {
    headers: rawHeaders,
    missingRequiredColumns,
    detectedFormat,
    newCategories: Array.from(discoveredNewCategoryMap.values()),
    rows,
  };
}
