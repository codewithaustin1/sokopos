export type PosSoundEvent = 'scan' | 'sale' | 'tap' | 'error' | 'alert';

export type ScanPresetId = 'classic_laser' | 'soft_click' | 'dual_chirp' | 'warm_pluck';
export type SalePresetId = 'warm_harmony' | 'cash_register' | 'bright_marimba' | 'crisp_ding';
export type TapPresetId = 'wood_tick' | 'soft_pop' | 'typewriter_key' | 'silent';
export type ErrorPresetId = 'low_thud' | 'double_buzz' | 'muted_knock' | 'soft_descending';
export type AlertPresetId = 'dual_pulse' | 'radar_ping' | 'brass_bell' | 'soft_two_tone';

export type PosSoundPresetId =
  | ScanPresetId
  | SalePresetId
  | TapPresetId
  | ErrorPresetId
  | AlertPresetId;

export interface PosSoundPresetMeta {
  id: PosSoundPresetId;
  label: string;
  description: string;
  durationMs: number;
}

export interface PosSoundEventMeta {
  key: PosSoundEvent;
  label: string;
  description: string;
  defaultPresetId: PosSoundPresetId;
  tone: 'blue' | 'emerald' | 'slate' | 'rose' | 'amber';
  presets: PosSoundPresetMeta[];
}

export interface PosSoundPreferences {
  masterVolume: number; // 0..1
  presets: Record<PosSoundEvent, PosSoundPresetId>;
}

export const SOUND_PREFS_STORAGE_KEY = 'sokopos_sound_prefs_v1';

export const POS_SOUND_EVENTS: PosSoundEventMeta[] = [
  {
    key: 'scan',
    label: 'Barcode Scan',
    description: 'Plays when an item is scanned with a USB, Bluetooth, or camera barcode reader.',
    defaultPresetId: 'classic_laser',
    tone: 'blue',
    presets: [
      {
        id: 'classic_laser',
        label: 'Classic Laser',
        description: 'Authentic retail scanner tone',
        durationMs: 85,
      },
      {
        id: 'soft_click',
        label: 'Soft Click',
        description: 'Quiet tap for calm counters',
        durationMs: 45,
      },
      {
        id: 'dual_chirp',
        label: 'Dual Chirp',
        description: 'Quick ascending double pip',
        durationMs: 110,
      },
      {
        id: 'warm_pluck',
        label: 'Warm Pluck',
        description: 'Rounded tonal pluck',
        durationMs: 120,
      },
    ],
  },
  {
    key: 'sale',
    label: 'Sale Completed',
    description: 'Plays when checkout finishes, M-Pesa confirms, or a shift action succeeds.',
    defaultPresetId: 'warm_harmony',
    tone: 'emerald',
    presets: [
      {
        id: 'warm_harmony',
        label: 'Warm Harmony',
        description: 'Two-note major fifth chime',
        durationMs: 230,
      },
      {
        id: 'cash_register',
        label: 'Classic Cash Register',
        description: 'Bright mechanical ka-ching bell',
        durationMs: 420,
      },
      {
        id: 'bright_marimba',
        label: 'Bright Marimba',
        description: 'Upbeat three-note chord',
        durationMs: 290,
      },
      {
        id: 'crisp_ding',
        label: 'Crisp Ding',
        description: 'Clean single service bell',
        durationMs: 320,
      },
    ],
  },
  {
    key: 'tap',
    label: 'Button & Keypad Tap',
    description: 'Plays subtle tactile feedback on quick actions, QR prompts, and register controls.',
    defaultPresetId: 'wood_tick',
    tone: 'slate',
    presets: [
      {
        id: 'wood_tick',
        label: 'Wood Tick',
        description: 'Crisp percussive micro-tick',
        durationMs: 65,
      },
      {
        id: 'soft_pop',
        label: 'Soft Pop',
        description: 'Rounded bubble tap',
        durationMs: 55,
      },
      {
        id: 'typewriter_key',
        label: 'Typewriter Key',
        description: 'Short mechanical click',
        durationMs: 35,
      },
      {
        id: 'silent',
        label: 'Silent',
        description: 'Disable tap feedback only',
        durationMs: 0,
      },
    ],
  },
  {
    key: 'error',
    label: 'Error & Rejection',
    description: 'Plays on missed barcodes, invalid inputs, blocked tenders, or failed requests.',
    defaultPresetId: 'low_thud',
    tone: 'rose',
    presets: [
      {
        id: 'low_thud',
        label: 'Low Thud',
        description: 'Compact downward buzzer',
        durationMs: 130,
      },
      {
        id: 'double_buzz',
        label: 'Double Buzz',
        description: 'Two firm rejection pulses',
        durationMs: 210,
      },
      {
        id: 'muted_knock',
        label: 'Muted Knock',
        description: 'Discreet dull warning knock',
        durationMs: 110,
      },
      {
        id: 'soft_descending',
        label: 'Soft Descending',
        description: 'Gentle falling two-note cue',
        durationMs: 220,
      },
    ],
  },
  {
    key: 'alert',
    label: 'Low-Stock & Warning Alert',
    description: 'Plays for stock alerts, session notices, and supervisor attention cues.',
    defaultPresetId: 'dual_pulse',
    tone: 'amber',
    presets: [
      {
        id: 'dual_pulse',
        label: 'Gentle Dual Pulse',
        description: 'Two soft sine pulses',
        durationMs: 170,
      },
      {
        id: 'radar_ping',
        label: 'Radar Ping',
        description: 'Clear resonant ping',
        durationMs: 280,
      },
      {
        id: 'brass_bell',
        label: 'Brass Bell',
        description: 'Noticeable counter chime',
        durationMs: 340,
      },
      {
        id: 'soft_two_tone',
        label: 'Soft Two-Tone',
        description: 'Balanced alternating interval',
        durationMs: 240,
      },
    ],
  },
];

export const DEFAULT_SOUND_PREFERENCES: PosSoundPreferences = {
  masterVolume: 1,
  presets: {
    scan: 'classic_laser',
    sale: 'warm_harmony',
    tap: 'wood_tick',
    error: 'low_thud',
    alert: 'dual_pulse',
  },
};

export function isValidPresetForEvent(
  event: PosSoundEvent,
  presetId: unknown
): presetId is PosSoundPresetId {
  if (typeof presetId !== 'string') return false;
  const meta = POS_SOUND_EVENTS.find((e) => e.key === event);
  return Boolean(meta?.presets.some((p) => p.id === presetId));
}

export function sanitizeSoundPreferences(raw: unknown): PosSoundPreferences {
  const defaults = DEFAULT_SOUND_PREFERENCES;
  if (!raw || typeof raw !== 'object') {
    return {
      masterVolume: defaults.masterVolume,
      presets: { ...defaults.presets },
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawVol = typeof obj.masterVolume === 'number' && Number.isFinite(obj.masterVolume)
    ? obj.masterVolume
    : defaults.masterVolume;
  const masterVolume = Math.max(0, Math.min(1, rawVol));

  const rawPresets =
    obj.presets && typeof obj.presets === 'object' ? (obj.presets as Record<string, unknown>) : {};

  return {
    masterVolume,
    presets: {
      scan: isValidPresetForEvent('scan', rawPresets.scan)
        ? rawPresets.scan
        : defaults.presets.scan,
      sale: isValidPresetForEvent('sale', rawPresets.sale)
        ? rawPresets.sale
        : defaults.presets.sale,
      tap: isValidPresetForEvent('tap', rawPresets.tap)
        ? rawPresets.tap
        : defaults.presets.tap,
      error: isValidPresetForEvent('error', rawPresets.error)
        ? rawPresets.error
        : defaults.presets.error,
      alert: isValidPresetForEvent('alert', rawPresets.alert)
        ? rawPresets.alert
        : defaults.presets.alert,
    },
  };
}
