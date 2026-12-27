import {
  getServerFirestoreQuotaStatus,
  runCloudStructuredQuery,
  toCloudFirestoreValue,
} from './cloudStateStore';
import {
  buildCustomerPhoneSearchVariants,
  compareCustomersRecentThenAlpha,
  normalizeCustomerNameLower,
  normalizeCustomerPhone,
  withNormalizedCustomerSearchFields,
} from '../lib/customerSearchUtils';
import type { Customer } from '../types';

export interface ServerCustomerSearchParams {
  businessId: string;
  query?: string;
  limit?: number;
  fallbackBearerToken?: string;
}

export interface ServerCustomerSearchResult {
  ok: boolean;
  customers: Customer[];
  hasMore: boolean;
  source: 'firestore';
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  error?: string;
}

function buildNamePrefixCandidates(rawQuery: string): {
  lowerPrefix: string;
  legacyPrefixes: string[];
} {
  const trimmed = String(rawQuery || '').trim().replace(/\s+/g, ' ');
  const lowerPrefix = normalizeCustomerNameLower(trimmed);
  if (!trimmed) return { lowerPrefix: '', legacyPrefixes: [] };

  const titleCase = trimmed
    .split(' ')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : ''))
    .join(' ');
  const firstCap = trimmed[0].toUpperCase() + trimmed.slice(1).toLowerCase();

  const legacySet = new Set<string>([trimmed, titleCase, firstCap, trimmed.toUpperCase()]);
  return {
    lowerPrefix,
    legacyPrefixes: Array.from(legacySet).filter(Boolean).slice(0, 3),
  };
}

function extractCustomerData(docItem: { data: Record<string, any>; name?: string }): Record<string, any> | null {
  if (!docItem || !docItem.data || typeof docItem.data !== 'object') return null;
  const fallbackId = typeof docItem.name === 'string' ? docItem.name.split('/').pop() || '' : '';
  return {
    ...docItem.data,
    ...(docItem.data.id ? {} : fallbackId ? { id: fallbackId } : {}),
  };
}

function sanitizeServerCustomerDoc(raw: Record<string, any>): Customer {
  const normalized = withNormalizedCustomerSearchFields({
    ...raw,
    isPendingCloudSync: false,
  });
  delete (normalized as any).ledger;
  return normalized as Customer;
}

function customerMatchesSearchQuery(customer: Customer, rawQuery: string): boolean {
  if (!customer || customer.isAnonymized === true) return false;
  const qLower = normalizeCustomerNameLower(rawQuery);
  const { digits, normalizedPrefixes } = buildCustomerPhoneSearchVariants(rawQuery);

  const nameLower = normalizeCustomerNameLower(customer.nameLower || customer.name);
  const emailLower = String(customer.email || '').trim().toLowerCase();
  const phoneNormalized = normalizeCustomerPhone(customer.phoneNormalized || customer.phone);
  const rawPhoneDigits = String(customer.phone || '').replace(/\D/g, '');
  const tags = Array.isArray(customer.tags) ? customer.tags : [];

  if (qLower) {
    if (nameLower.includes(qLower) || emailLower.includes(qLower)) return true;
    if (tags.some((t) => String(t || '').toLowerCase().includes(qLower))) return true;
  }

  if (digits.length >= 2) {
    if (rawPhoneDigits.includes(digits) || phoneNormalized.includes(digits)) return true;
    for (const prefix of normalizedPrefixes) {
      if (phoneNormalized.startsWith(prefix) || phoneNormalized.includes(prefix)) return true;
    }
  }

  return false;
}

function scoreCustomerMatch(customer: Customer, rawQuery: string): number {
  const qLower = normalizeCustomerNameLower(rawQuery);
  const { normalizedPrefixes, digits } = buildCustomerPhoneSearchVariants(rawQuery);
  const nameLower = normalizeCustomerNameLower(customer.nameLower || customer.name);
  const phoneNormalized = normalizeCustomerPhone(customer.phoneNormalized || customer.phone);

  if (digits && (phoneNormalized === normalizedPrefixes[0] || phoneNormalized === digits)) {
    return 100;
  }
  if (normalizedPrefixes.some((p) => phoneNormalized.startsWith(p))) {
    return 85;
  }
  if (qLower && nameLower === qLower) {
    return 95;
  }
  if (qLower && nameLower.startsWith(qLower)) {
    return 75;
  }
  if (qLower && nameLower.includes(qLower)) {
    return 50;
  }
  return 25;
}

async function runPrefixStructuredQuery(
  businessId: string,
  fieldPath: string,
  prefix: string,
  queryLimit: number,
  fallbackBearerToken?: string
): Promise<{
  docs: Record<string, any>[];
  quotaExhausted?: boolean;
  retryAfterSeconds?: number;
  indexMissing?: boolean;
  error?: string;
}> {
  const cleanPrefix = String(prefix || '').trim();
  if (!cleanPrefix) return { docs: [] };

  const res = await runCloudStructuredQuery(
    {
      from: [{ collectionId: 'customers' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: 'businessId' },
                op: 'EQUAL',
                value: toCloudFirestoreValue(businessId),
              },
            },
            {
              fieldFilter: {
                field: { fieldPath },
                op: 'GREATER_THAN_OR_EQUAL',
                value: toCloudFirestoreValue(cleanPrefix),
              },
            },
            {
              fieldFilter: {
                field: { fieldPath },
                op: 'LESS_THAN_OR_EQUAL',
                value: toCloudFirestoreValue(`${cleanPrefix}\uf8ff`),
              },
            },
          ],
        },
      },
      orderBy: [{ field: { fieldPath }, direction: 'ASCENDING' }],
      limit: queryLimit,
    },
    fallbackBearerToken
  );

  if (res.quotaExhausted || getServerFirestoreQuotaStatus().active) {
    const q = getServerFirestoreQuotaStatus();
    return {
      docs: [],
      quotaExhausted: true,
      retryAfterSeconds: res.retryAfterSeconds ?? q.retryAfterSeconds,
      error: res.error,
    };
  }

  if (!res.ok || res.error) {
    const errLower = String(res.error || '').toLowerCase();
    return {
      docs: [],
      indexMissing: errLower.includes('index') || errLower.includes('failed_precondition'),
      error: res.error,
    };
  }

  const docs = (res.docs || [])
    .map(extractCustomerData)
    .filter((d): d is Record<string, any> => Boolean(d));
  return { docs };
}

/**
 * Bounded, tenant-scoped customer search across Firestore for stores whose directory
 * exceeds the client's 2,000-customer local directory cache.
 */
export async function searchTenantCustomersServer(
  params: ServerCustomerSearchParams
): Promise<ServerCustomerSearchResult> {
  const businessId = String(params.businessId || '').trim();
  const cleanQuery = String(params.query || '').trim();
  const requestedLimit = Math.min(25, Math.max(1, Number(params.limit || 25) || 25));

  if (!businessId || cleanQuery.length < 2) {
    return { ok: true, customers: [], hasMore: false, source: 'firestore' };
  }

  const preQuota = getServerFirestoreQuotaStatus();
  if (preQuota.active) {
    return {
      ok: false,
      customers: [],
      hasMore: false,
      source: 'firestore',
      quotaExhausted: true,
      retryAfterSeconds: preQuota.retryAfterSeconds,
      error: 'Firestore daily quota cooldown active during customer search.',
    };
  }

  const { lowerPrefix, legacyPrefixes } = buildNamePrefixCandidates(cleanQuery);
  const { normalizedPrefixes, rawPrefixes, digits } = buildCustomerPhoneSearchVariants(cleanQuery);
  const looksNumericQuery = digits.length >= 3 && /^[0-9+\-\s().]+$/.test(cleanQuery);

  const tasks: Promise<{
    docs: Record<string, any>[];
    quotaExhausted?: boolean;
    retryAfterSeconds?: number;
    indexMissing?: boolean;
    error?: string;
  }>[] = [];

  if (!looksNumericQuery && lowerPrefix) {
    tasks.push(
      runPrefixStructuredQuery(
        businessId,
        'nameLower',
        lowerPrefix,
        requestedLimit + 1,
        params.fallbackBearerToken
      )
    );
    legacyPrefixes.slice(0, 2).forEach((prefix) => {
      tasks.push(
        runPrefixStructuredQuery(
          businessId,
          'name',
          prefix,
          requestedLimit + 1,
          params.fallbackBearerToken
        )
      );
    });
  }

  normalizedPrefixes.slice(0, 2).forEach((prefix) => {
    tasks.push(
      runPrefixStructuredQuery(
        businessId,
        'phoneNormalized',
        prefix,
        requestedLimit + 1,
        params.fallbackBearerToken
      )
    );
  });

  rawPrefixes.slice(0, 2).forEach((prefix) => {
    tasks.push(
      runPrefixStructuredQuery(
        businessId,
        'phone',
        prefix,
        requestedLimit + 1,
        params.fallbackBearerToken
      )
    );
  });

  const results = await Promise.all(tasks);
  const quotaFailure = results.find((r) => r.quotaExhausted);
  if (quotaFailure) {
    return {
      ok: false,
      customers: [],
      hasMore: false,
      source: 'firestore',
      quotaExhausted: true,
      retryAfterSeconds: quotaFailure.retryAfterSeconds,
      error: quotaFailure.error || 'Firestore quota exceeded.',
    };
  }

  const deduped = new Map<string, Customer>();
  for (const res of results) {
    for (const raw of res.docs) {
      if (!raw || typeof raw !== 'object') continue;
      const docId = String(raw.id || '').trim();
      if (!docId || raw.businessId !== businessId || raw.isAnonymized === true) continue;
      const cleanCust = sanitizeServerCustomerDoc(raw);
      if (customerMatchesSearchQuery(cleanCust, cleanQuery)) {
        deduped.set(docId, cleanCust);
      }
    }
  }

  // If new composite indexes (nameLower / phoneNormalized) are not deployed yet and returned 0 docs,
  // execute a single bounded fallback scan (<= 500) using the already-indexed (businessId, name) index.
  const hadMissingIndex = results.some((r) => r.indexMissing);
  if (deduped.size === 0 && hadMissingIndex) {
    const fallbackRes = await runCloudStructuredQuery(
      {
        from: [{ collectionId: 'customers' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'businessId' },
            op: 'EQUAL',
            value: toCloudFirestoreValue(businessId),
          },
        },
        limit: 500,
      },
      params.fallbackBearerToken
    );

    if (fallbackRes.quotaExhausted || getServerFirestoreQuotaStatus().active) {
      const q = getServerFirestoreQuotaStatus();
      return {
        ok: false,
        customers: [],
        hasMore: false,
        source: 'firestore',
        quotaExhausted: true,
        retryAfterSeconds: fallbackRes.retryAfterSeconds ?? q.retryAfterSeconds,
        error: fallbackRes.error || 'Firestore quota exceeded.',
      };
    }

    for (const docItem of fallbackRes.docs || []) {
      const raw = extractCustomerData(docItem);
      if (!raw) continue;
      const docId = String(raw.id || '').trim();
      if (!docId || raw.businessId !== businessId || raw.isAnonymized === true) continue;
      const cleanCust = sanitizeServerCustomerDoc(raw);
      if (customerMatchesSearchQuery(cleanCust, cleanQuery)) {
        deduped.set(docId, cleanCust);
      }
    }
  }

  const ranked = Array.from(deduped.values()).sort((a, b) => {
    const scoreDiff = scoreCustomerMatch(b, cleanQuery) - scoreCustomerMatch(a, cleanQuery);
    if (scoreDiff !== 0) return scoreDiff;
    return compareCustomersRecentThenAlpha(a, b);
  });

  const hasMore = ranked.length > requestedLimit;
  return {
    ok: true,
    customers: ranked.slice(0, requestedLimit),
    hasMore,
    source: 'firestore',
  };
}
