import type { Product } from '../types';

export const MAX_PRODUCT_SEARCH_TOKENS = 40;

export function normalizeBarcodeValue(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\s+/g, '');
}

export function getBarcodeLookupCandidates(raw: unknown): string[] {
  const clean = normalizeBarcodeValue(raw);
  if (!clean) return [];
  const candidates = new Set<string>([clean]);
  if (/^\d{12}$/.test(clean)) {
    candidates.add(`0${clean}`);
  } else if (/^0\d{12}$/.test(clean)) {
    candidates.add(clean.slice(1));
  }
  return Array.from(candidates);
}

export function buildProductSearchTokens(input: {
  name?: unknown;
  sku?: unknown;
  barcode?: unknown;
  category?: unknown;
}): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();

  const pushToken = (raw: string) => {
    const clean = raw.trim().toLowerCase().slice(0, 48);
    if (!clean || seen.has(clean)) return;
    if (tokens.length >= MAX_PRODUCT_SEARCH_TOKENS) return;
    seen.add(clean);
    tokens.push(clean);
  };

  const barcode = normalizeBarcodeValue(input.barcode).toLowerCase();
  const sku = String(input.sku ?? '').trim().toLowerCase();
  const name = String(input.name ?? '').trim().toLowerCase();
  const category = String(input.category ?? '').trim().toLowerCase();

  // Exact barcode (plus 12/13 UPC-A <-> EAN-13 forms) & SKU first so codes are never truncated
  for (const bc of getBarcodeLookupCandidates(barcode)) {
    pushToken(bc.toLowerCase());
  }
  if (sku) {
    pushToken(sku);
    const skuCompact = sku.replace(/[^a-z0-9]/g, '');
    if (skuCompact && skuCompact !== sku) pushToken(skuCompact);
  }

  const nameWords = name
    .split(/[\s\-_/.,;:()&+]+/)
    .map((w) => w.trim())
    .filter(Boolean);
  const categoryWords =
    category && category !== 'all'
      ? category
          .split(/[\s\-_/.,;:()&+]+/)
          .map((w) => w.trim())
          .filter(Boolean)
      : [];
  const skuWords = sku
    .split(/[\s\-_/.,;:()&+]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  // Full words first (ensures every word in long product names is indexed before prefixes fill slots)
  for (const word of [...nameWords, ...skuWords, ...categoryWords]) {
    pushToken(word);
  }
  if (category && category !== 'all') {
    pushToken(category);
  }

  // Word prefixes (2..10 chars) for fast indexed partial/prefix matching
  for (const word of [...nameWords, ...skuWords, ...categoryWords]) {
    if (tokens.length >= MAX_PRODUCT_SEARCH_TOKENS) break;
    const maxLen = Math.min(word.length, 10);
    for (let len = 2; len <= maxLen; len += 1) {
      pushToken(word.slice(0, len));
      if (tokens.length >= MAX_PRODUCT_SEARCH_TOKENS) break;
    }
  }

  // Also add full name prefix slices (e.g. "coca cola" -> "coca ") if budget remains
  if (name && tokens.length < MAX_PRODUCT_SEARCH_TOKENS) {
    const cleanSpaced = name.replace(/\s+/g, ' ');
    for (let len = 3; len <= Math.min(cleanSpaced.length, 16); len += 1) {
      const slice = cleanSpaced.slice(0, len).trim();
      if (slice.length >= 3) pushToken(slice);
      if (tokens.length >= MAX_PRODUCT_SEARCH_TOKENS) break;
    }
  }

  return tokens;
}

export interface ProductSearchIndexFields {
  nameLower: string;
  skuLower: string;
  barcodeNormalized: string;
  searchTokens: string[];
  isDeleted: boolean;
}

export function buildProductSearchIndexFields(product: {
  name?: unknown;
  sku?: unknown;
  barcode?: unknown;
  category?: unknown;
  isDeleted?: unknown;
}): ProductSearchIndexFields {
  return {
    nameLower: String(product.name ?? '').trim().toLowerCase().slice(0, 240),
    skuLower: String(product.sku ?? '').trim().toLowerCase().slice(0, 120),
    barcodeNormalized: normalizeBarcodeValue(product.barcode).slice(0, 120),
    searchTokens: buildProductSearchTokens(product),
    isDeleted: Boolean(product.isDeleted),
  };
}

export function tokenizeSearchQuery(rawQuery: string): string[] {
  const lowered = String(rawQuery || '').trim().toLowerCase();
  if (!lowered) return [];
  const rawParts = lowered
    .split(/[\s\-_/.,;:()&+]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const unique = Array.from(new Set(rawParts));
  if (unique.length === 0 && lowered.length >= 1) {
    return [lowered.slice(0, 48)];
  }
  // Prefer longest tokens first so the primary Firestore array-contains filter is maximally selective
  return unique.sort((a, b) => b.length - a.length).slice(0, 6);
}

export function matchesProductSearchTokens(
  product: Partial<Product> & Record<string, any>,
  queryTokens: string[],
  rawQuery?: string
): boolean {
  if (product?.isDeleted) return false;
  const trimmed = String(rawQuery || '').trim();
  const lowered = trimmed.toLowerCase();
  const nameLower = String(product.nameLower ?? product.name ?? '').toLowerCase();
  const skuLower = String(product.skuLower ?? product.sku ?? '').toLowerCase();
  const barcode = normalizeBarcodeValue(product.barcodeNormalized ?? product.barcode).toLowerCase();
  const categoryLower = String(product.category ?? '').toLowerCase();
  const tokenSet = Array.isArray(product.searchTokens)
    ? new Set(product.searchTokens.map((t: any) => String(t).toLowerCase()))
    : null;

  if (trimmed) {
    const cleanCode = normalizeBarcodeValue(trimmed).toLowerCase();
    if (cleanCode && (barcode === cleanCode || skuLower === cleanCode)) {
      return true;
    }
    if (nameLower.includes(lowered) || skuLower.includes(lowered)) {
      return true;
    }
  }

  if (queryTokens.length === 0) return true;
  return queryTokens.every((tok) => {
    if (tokenSet && tokenSet.has(tok)) return true;
    return (
      nameLower.includes(tok) ||
      skuLower.includes(tok) ||
      barcode.includes(tok) ||
      categoryLower.includes(tok)
    );
  });
}

export function productNeedsSearchIndexBackfill(
  product: Partial<Product> & Record<string, any>
): boolean {
  if (!product || typeof product !== 'object') return false;
  if (typeof product.nameLower !== 'string') return true;
  if (typeof product.skuLower !== 'string') return true;
  if (typeof product.barcodeNormalized !== 'string') return true;
  if (typeof product.isDeleted !== 'boolean') return true;
  if (!Array.isArray(product.searchTokens) || product.searchTokens.length === 0) return true;
  return false;
}
