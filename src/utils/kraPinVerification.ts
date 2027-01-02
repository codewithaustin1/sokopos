/**
 * Pure shared helpers for KRA PIN verification metadata & reset-on-edit finality.
 * Works identically on client and server.
 */

export type KraPinVerificationStatus =
  | 'verified'
  | 'invalid'
  | 'unverified'
  | 'unconfigured'
  | 'unavailable'
  | 'sandbox_placeholder';

export interface KraPinVerificationRecord {
  pin: string; // Normalized KRA PIN this verification result is bound to
  status: KraPinVerificationStatus;
  taxpayerName?: string | null;
  taxpayerType?: string | null;
  obligationStatus?: string | null;
  source?: 'gavaconnect' | 'digitax_cu' | 'local_format';
  environment?: 'sandbox' | 'production';
  verifiedAt?: string;
  checkedAt: string;
  message?: string;
}

export function normalizeKraPinKey(pin?: string | null): string {
  return String(pin || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

/**
 * Returns the verification record ONLY if it matches the currently entered PIN.
 * Editing a PIN automatically invalidates any previous verification badge.
 */
export function resolveKraPinVerificationForPin(
  currentPin?: string | null,
  record?: KraPinVerificationRecord | null
): KraPinVerificationRecord | null {
  const normCurrent = normalizeKraPinKey(currentPin);
  if (!normCurrent || !record || !record.pin) return null;
  return normalizeKraPinKey(record.pin) === normCurrent ? record : null;
}

/**
 * Enforces reset-on-edit finality: if the new PIN differs from the previous PIN
 * (or the record's bound PIN), clears the old record so it must be re-verified.
 */
export function applyKraPinResetOnEdit(
  nextPin: string | undefined | null,
  existingRecord?: KraPinVerificationRecord | null,
  incomingRecord?: KraPinVerificationRecord | null
): KraPinVerificationRecord | undefined {
  const normNext = normalizeKraPinKey(nextPin);
  if (!normNext) return undefined;

  if (incomingRecord && normalizeKraPinKey(incomingRecord.pin) === normNext) {
    return incomingRecord;
  }
  if (existingRecord && normalizeKraPinKey(existingRecord.pin) === normNext) {
    return existingRecord;
  }
  return undefined;
}

/**
 * True when KRA GavaConnect explicitly reported the PIN as invalid or inactive.
 */
export function isKraPinConfirmedInvalid(
  currentPin?: string | null,
  record?: KraPinVerificationRecord | null
): boolean {
  const matched = resolveKraPinVerificationForPin(currentPin, record);
  return matched?.status === 'invalid';
}

export function clampKraVerificationRecord(
  record?: KraPinVerificationRecord | null
): KraPinVerificationRecord | undefined {
  if (!record || !record.pin) return undefined;
  const pin = normalizeKraPinKey(record.pin).slice(0, 11);
  if (!pin) return undefined;
  const status: KraPinVerificationStatus = [
    'verified',
    'invalid',
    'unverified',
    'unconfigured',
    'unavailable',
    'sandbox_placeholder',
  ].includes(record.status)
    ? record.status
    : 'unverified';
  const out: KraPinVerificationRecord = {
    pin,
    status,
    checkedAt: String(record.checkedAt || new Date().toISOString()).slice(0, 64),
  };
  if (record.taxpayerName) out.taxpayerName = String(record.taxpayerName).trim().slice(0, 200);
  if (record.taxpayerType) out.taxpayerType = String(record.taxpayerType).trim().slice(0, 80);
  if (record.obligationStatus)
    out.obligationStatus = String(record.obligationStatus).trim().slice(0, 240);
  if (record.source) out.source = record.source;
  if (record.environment) out.environment = record.environment;
  if (record.verifiedAt) out.verifiedAt = String(record.verifiedAt).slice(0, 64);
  if (record.message) out.message = String(record.message).trim().slice(0, 300);
  return out;
}
