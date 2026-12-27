import { Customer } from '../types';

/**
 * Normalizes customer names for case-insensitive Firestore prefix lookups and local search.
 */
export function normalizeCustomerNameLower(name?: string | null): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 120);
}

/**
 * Normalizes Kenyan and international phone numbers to a consistent searchable key.
 * Kenyan numbers (+2547..., 2547..., 07..., 7..., +2541..., 2541..., 01..., 1...)
 * normalize to canonical local format (07XXXXXXXX / 01XXXXXXXX) so partial typing
 * like "0712", "7123", or "+254712" shares the exact same prefix.
 */
export function normalizeCustomerPhone(phone?: string | null): string {
  const raw = String(phone || '').trim();
  if (!raw) return '';

  const hasPlus = raw.startsWith('+');
  const digitsOnly = raw.replace(/\D/g, '');
  if (!digitsOnly) return '';

  if (digitsOnly.startsWith('254') && (digitsOnly[3] === '7' || digitsOnly[3] === '1') && digitsOnly.length <= 12) {
    return `0${digitsOnly.slice(3)}`.slice(0, 32);
  }
  if ((digitsOnly.startsWith('7') || digitsOnly.startsWith('1')) && digitsOnly.length === 9) {
    return `0${digitsOnly}`.slice(0, 32);
  }
  if (digitsOnly.startsWith('0')) {
    return digitsOnly.slice(0, 32);
  }

  return `${hasPlus ? '+' : ''}${digitsOnly}`.slice(0, 32);
}

/**
 * Given a user search input, returns possible prefix candidates for `phoneNormalized`
 * and legacy raw `phone` matching.
 */
export function buildCustomerPhoneSearchVariants(rawQuery: string): {
  normalizedPrefixes: string[];
  rawPrefixes: string[];
  digits: string;
} {
  const trimmed = String(rawQuery || '').trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits || digits.length < 2) {
    return { normalizedPrefixes: [], rawPrefixes: [], digits };
  }

  const normalizedSet = new Set<string>();
  const rawSet = new Set<string>();

  if (digits.startsWith('254') && digits.length >= 4) {
    normalizedSet.add(`0${digits.slice(3)}`);
  } else if (digits.startsWith('0')) {
    normalizedSet.add(digits);
    if (digits.length >= 2 && (digits[1] === '7' || digits[1] === '1')) {
      rawSet.add(`+254${digits.slice(1)}`);
      rawSet.add(`254${digits.slice(1)}`);
      rawSet.add(`+254 ${digits.slice(1)}`);
    }
  } else if (digits.startsWith('7') || digits.startsWith('1')) {
    normalizedSet.add(`0${digits}`);
    rawSet.add(`+254${digits}`);
    rawSet.add(`254${digits}`);
    rawSet.add(`0${digits}`);
  } else {
    normalizedSet.add(trimmed.startsWith('+') ? `+${digits}` : digits);
  }

  rawSet.add(digits);
  if (trimmed.startsWith('+')) {
    rawSet.add(`+${digits}`);
  }

  return {
    normalizedPrefixes: Array.from(normalizedSet).slice(0, 4),
    rawPrefixes: Array.from(rawSet).slice(0, 4),
    digits,
  };
}

/**
 * Populates canonical `nameLower` and `phoneNormalized` search keys on customer payloads
 * before syncing to Firestore / IndexedDB, while preserving clean field lengths.
 */
export function withNormalizedCustomerSearchFields<T extends Record<string, any>>(
  customer: T,
  options?: { partial?: boolean; defaultUpdatedAt?: string }
): T {
  const clone: Record<string, any> = { ...customer };
  delete clone.ledger;
  const partial = Boolean(options?.partial);

  if (!partial || typeof clone.name === 'string') {
    clone.nameLower = normalizeCustomerNameLower(clone.name);
  }
  if (!partial || typeof clone.phone === 'string') {
    clone.phoneNormalized = normalizeCustomerPhone(clone.phone);
  }
  if (!partial || !clone.updatedAt) {
    clone.updatedAt = clone.updatedAt || options?.defaultUpdatedAt || new Date().toISOString();
  }
  return clone as T;
}

export function getCustomerActivityTimestampMs(customer: Partial<Customer>): number {
  const raw = customer.lastVisitAt || customer.updatedAt || customer.createdAt;
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function compareCustomersRecentThenAlpha(a: Customer, b: Customer): number {
  const tsDiff = getCustomerActivityTimestampMs(b) - getCustomerActivityTimestampMs(a);
  if (tsDiff !== 0) return tsDiff;
  const nameDiff = (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;
  return (a.id || '').localeCompare(b.id || '');
}
