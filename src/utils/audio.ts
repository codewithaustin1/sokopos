import { SCANNER_BEEP_DATA_URL } from './scannerSoundData';
import {
  DEFAULT_SOUND_PREFERENCES,
  isValidPresetForEvent,
  PosSoundEvent,
  PosSoundPreferences,
  PosSoundPresetId,
  sanitizeSoundPreferences,
  SOUND_PREFS_STORAGE_KEY,
} from '../data/posSoundLibrary';

type SoundListener = () => void;

// High-performance Web Audio synthesizer & POS sound library engine
class SoundFx {
  private ctx: AudioContext | null = null;
  private scannerBuffer: AudioBuffer | null = null;
  private isDecodingScannerBuffer = false;
  private scannerHtmlAudio: HTMLAudioElement | null = null;
  private listeners = new Set<SoundListener>();
  private previewTimers: number[] = [];

  public isMuted = false;
  private preferences: PosSoundPreferences = {
    masterVolume: DEFAULT_SOUND_PREFERENCES.masterVolume,
    presets: { ...DEFAULT_SOUND_PREFERENCES.presets },
  };

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const savedMute = localStorage.getItem('sokopos_sound_muted');
        if (savedMute === 'true') {
          this.isMuted = true;
        }
        const savedPrefs = localStorage.getItem(SOUND_PREFS_STORAGE_KEY);
        if (savedPrefs) {
          this.preferences = sanitizeSoundPreferences(JSON.parse(savedPrefs));
        }
        this.scannerHtmlAudio = new Audio(SCANNER_BEEP_DATA_URL);
        this.scannerHtmlAudio.preload = 'auto';
      } catch {
        // Storage or Audio element not permitted yet
      }
    }
  }

  public subscribe(listener: SoundListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch {
        // Ignore subscriber error
      }
    });
  }

  private persistPreferences() {
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(SOUND_PREFS_STORAGE_KEY, JSON.stringify(this.preferences));
      }
    } catch {
      // ignore storage error
    }
  }

  public getSoundPreferences(): PosSoundPreferences {
    return {
      masterVolume: this.preferences.masterVolume,
      presets: { ...this.preferences.presets },
    };
  }

  public getMasterVolume(): number {
    return this.preferences.masterVolume;
  }

  public setMasterVolume(volume: number) {
    const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
    this.preferences = {
      ...this.preferences,
      masterVolume: clamped,
    };
    this.persistPreferences();
    this.emitChange();
  }

  public setEventPreset(event: PosSoundEvent, presetId: PosSoundPresetId) {
    if (!isValidPresetForEvent(event, presetId)) return;
    this.preferences = {
      ...this.preferences,
      presets: {
        ...this.preferences.presets,
        [event]: presetId,
      },
    };
    this.persistPreferences();
    this.emitChange();
  }

  public resetSoundPreferences(): PosSoundPreferences {
    this.preferences = {
      masterVolume: DEFAULT_SOUND_PREFERENCES.masterVolume,
      presets: { ...DEFAULT_SOUND_PREFERENCES.presets },
    };
    this.persistPreferences();
    this.emitChange();
    return this.getSoundPreferences();
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('sokopos_sound_muted', muted ? 'true' : 'false');
      }
    } catch {
      // ignore storage error
    }
    this.emitChange();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.initScannerBuffer(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private scaledGain(baseGain: number, volumeOverride?: number): number {
    const vol = volumeOverride !== undefined ? volumeOverride : this.preferences.masterVolume;
    return Math.max(0.0001, baseGain * Math.max(0, Math.min(1, vol)));
  }

  private shouldSkipLive(volumeOverride?: number): boolean {
    const vol = volumeOverride !== undefined ? volumeOverride : this.preferences.masterVolume;
    return this.isMuted || vol <= 0;
  }

  // Pre-decode scanner sound into Web Audio RAM for zero-latency instant playback
  private async initScannerBuffer(ctx: AudioContext) {
    if (this.scannerBuffer || this.isDecodingScannerBuffer) return;
    this.isDecodingScannerBuffer = true;

    try {
      const base64Data = SCANNER_BEEP_DATA_URL.split(',')[1];
      const binaryString = window.atob(base64Data);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      this.scannerBuffer = await ctx.decodeAudioData(bytes.buffer);
    } catch {
      try {
        const sampleRate = ctx.sampleRate || 44100;
        const duration = 0.085;
        const numSamples = Math.floor(sampleRate * duration);
        const buffer = ctx.createBuffer(1, numSamples, sampleRate);
        const data = buffer.getChannelData(0);

        const freq1 = 2850;
        const freq2 = 5700;
        const freq3 = 8550;
        const attackSamples = Math.floor(sampleRate * 0.003);
        const decaySamples = Math.floor(sampleRate * 0.015);
        const sustainSamples = numSamples - attackSamples - decaySamples;

        for (let i = 0; i < numSamples; i++) {
          const t = i / sampleRate;
          let envelope = 1.0;
          if (i < attackSamples) {
            envelope = i / attackSamples;
          } else if (i >= attackSamples + sustainSamples) {
            const decayIdx = i - (attackSamples + sustainSamples);
            envelope = Math.max(0, 1.0 - decayIdx / decaySamples);
            envelope = Math.pow(envelope, 1.5);
          }
          const val1 = Math.sin(2 * Math.PI * freq1 * t);
          const val2 = Math.sin(2 * Math.PI * freq2 * t);
          const val3 = Math.sin(2 * Math.PI * freq3 * t);
          data[i] = (val1 * 0.82 + val2 * 0.14 + val3 * 0.04) * envelope * 0.7;
        }
        this.scannerBuffer = buffer;
      } catch {
        // Ignore fallback errors
      }
    } finally {
      this.isDecodingScannerBuffer = false;
    }
  }

  private scheduleTone(
    ctx: AudioContext,
    opts: {
      type: OscillatorType;
      freq: number;
      endFreq?: number;
      startOffset?: number;
      duration: number;
      gain: number;
      volumeOverride?: number;
    }
  ) {
    const startTime = ctx.currentTime + (opts.startOffset ?? 0);
    const stopTime = startTime + opts.duration;
    const peak = this.scaledGain(opts.gain, opts.volumeOverride);
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.freq, startTime);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), stopTime);
    }
    gainNode.gain.setValueAtTime(peak, startTime);
    gainNode.gain.exponentialRampToValueAtTime(0.0008, stopTime);
    osc.connect(gainNode);
    gainNode.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(stopTime + 0.01);
  }

  private playSynthesizedScannerBeep(ctx: AudioContext | null, volumeOverride?: number) {
    if (!ctx) return;
    try {
      this.scheduleTone(ctx, {
        type: 'sine',
        freq: 2850,
        duration: 0.085,
        gain: 0.28,
        volumeOverride,
      });
      this.scheduleTone(ctx, {
        type: 'sine',
        freq: 5700,
        duration: 0.085,
        gain: 0.06,
        volumeOverride,
      });
    } catch {
      // Ignore
    }
  }

  private playScanPreset(presetId: PosSoundPresetId, volumeOverride?: number) {
    const ctx = this.getContext();
    const vol = volumeOverride !== undefined ? volumeOverride : this.preferences.masterVolume;

    if (presetId === 'classic_laser') {
      if (ctx && this.scannerBuffer) {
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = this.scannerBuffer;
        gain.gain.setValueAtTime(this.scaledGain(0.4, vol), ctx.currentTime);
        source.connect(gain);
        gain.connect(ctx.destination);
        source.start(0);
        return;
      }

      if (this.scannerHtmlAudio) {
        try {
          this.scannerHtmlAudio.currentTime = 0;
          this.scannerHtmlAudio.volume = Math.max(0, Math.min(1, vol));
          const playPromise = this.scannerHtmlAudio.play();
          if (playPromise !== undefined) {
            playPromise.catch(() => {
              this.playSynthesizedScannerBeep(ctx, vol);
            });
          }
          return;
        } catch {
          // Fall through to synthesized beep
        }
      }

      this.playSynthesizedScannerBeep(ctx, vol);
      return;
    }

    if (!ctx) return;

    switch (presetId) {
      case 'soft_click':
        this.scheduleTone(ctx, {
          type: 'triangle',
          freq: 1450,
          endFreq: 720,
          duration: 0.045,
          gain: 0.14,
          volumeOverride: vol,
        });
        break;
      case 'dual_chirp':
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 1560,
          duration: 0.045,
          gain: 0.15,
          volumeOverride: vol,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 2120,
          startOffset: 0.055,
          duration: 0.055,
          gain: 0.17,
          volumeOverride: vol,
        });
        break;
      case 'warm_pluck':
        this.scheduleTone(ctx, {
          type: 'triangle',
          freq: 980,
          endFreq: 660,
          duration: 0.12,
          gain: 0.19,
          volumeOverride: vol,
        });
        break;
      default:
        this.playSynthesizedScannerBeep(ctx, vol);
        break;
    }
  }

  private playSalePreset(presetId: PosSoundPresetId, volumeOverride?: number) {
    const ctx = this.getContext();
    if (!ctx) return;

    switch (presetId) {
      case 'cash_register':
        // Quick metallic drawer click followed by classic bright cash bell shimmer
        this.scheduleTone(ctx, {
          type: 'square',
          freq: 160,
          endFreq: 95,
          duration: 0.045,
          gain: 0.09,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 1318.5,
          startOffset: 0.045,
          duration: 0.34,
          gain: 0.22,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'triangle',
          freq: 2637,
          startOffset: 0.045,
          duration: 0.28,
          gain: 0.1,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 1975.5,
          startOffset: 0.06,
          duration: 0.36,
          gain: 0.12,
          volumeOverride,
        });
        break;
      case 'bright_marimba':
        [523.25, 659.25, 783.99].forEach((freq, idx) => {
          this.scheduleTone(ctx, {
            type: 'sine',
            freq,
            startOffset: idx * 0.065,
            duration: 0.16,
            gain: 0.17,
            volumeOverride,
          });
        });
        break;
      case 'crisp_ding':
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 1046.5,
          duration: 0.3,
          gain: 0.2,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 2093,
          duration: 0.22,
          gain: 0.07,
          volumeOverride,
        });
        break;
      case 'warm_harmony':
      default:
        [520, 784].forEach((freq, idx) => {
          this.scheduleTone(ctx, {
            type: 'triangle',
            freq,
            startOffset: idx * 0.07,
            duration: 0.16,
            gain: 0.14,
            volumeOverride,
          });
        });
        break;
    }
  }

  private playTapPreset(
    presetId: PosSoundPresetId,
    frequency = 680,
    duration = 0.065,
    volumeOverride?: number
  ) {
    if (presetId === 'silent') return;
    const ctx = this.getContext();
    if (!ctx) return;

    switch (presetId) {
      case 'soft_pop':
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 460,
          endFreq: 760,
          duration: 0.055,
          gain: 0.12,
          volumeOverride,
        });
        break;
      case 'typewriter_key':
        this.scheduleTone(ctx, {
          type: 'square',
          freq: 1200,
          endFreq: 380,
          duration: 0.035,
          gain: 0.07,
          volumeOverride,
        });
        break;
      case 'wood_tick':
      default:
        this.scheduleTone(ctx, {
          type: 'triangle',
          freq: frequency,
          duration,
          gain: 0.12,
          volumeOverride,
        });
        break;
    }
  }

  private playErrorPreset(presetId: PosSoundPresetId, volumeOverride?: number) {
    const ctx = this.getContext();
    if (!ctx) return;

    switch (presetId) {
      case 'double_buzz':
        this.scheduleTone(ctx, {
          type: 'sawtooth',
          freq: 190,
          duration: 0.08,
          gain: 0.1,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'sawtooth',
          freq: 170,
          startOffset: 0.11,
          duration: 0.1,
          gain: 0.1,
          volumeOverride,
        });
        break;
      case 'muted_knock':
        this.scheduleTone(ctx, {
          type: 'triangle',
          freq: 185,
          endFreq: 85,
          duration: 0.11,
          gain: 0.2,
          volumeOverride,
        });
        break;
      case 'soft_descending':
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 392,
          duration: 0.095,
          gain: 0.15,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 293.66,
          startOffset: 0.1,
          duration: 0.12,
          gain: 0.15,
          volumeOverride,
        });
        break;
      case 'low_thud':
      default:
        this.scheduleTone(ctx, {
          type: 'sawtooth',
          freq: 220,
          endFreq: 165,
          duration: 0.13,
          gain: 0.1,
          volumeOverride,
        });
        break;
    }
  }

  private playAlertPreset(presetId: PosSoundPresetId, volumeOverride?: number) {
    const ctx = this.getContext();
    if (!ctx) return;

    switch (presetId) {
      case 'radar_ping':
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 880,
          duration: 0.28,
          gain: 0.17,
          volumeOverride,
        });
        break;
      case 'brass_bell':
        this.scheduleTone(ctx, {
          type: 'triangle',
          freq: 740,
          duration: 0.34,
          gain: 0.16,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 1480,
          duration: 0.25,
          gain: 0.07,
          volumeOverride,
        });
        break;
      case 'soft_two_tone':
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 587.33,
          duration: 0.1,
          gain: 0.14,
          volumeOverride,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freq: 440,
          startOffset: 0.12,
          duration: 0.12,
          gain: 0.14,
          volumeOverride,
        });
        break;
      case 'dual_pulse':
      default:
        [0, 0.1].forEach((delay) => {
          this.scheduleTone(ctx, {
            type: 'sine',
            freq: 440,
            startOffset: delay,
            duration: 0.07,
            gain: 0.12,
            volumeOverride,
          });
        });
        break;
    }
  }

  // Explicitly audition any preset even while global mute is active so users can choose sounds before unmuting
  public previewPreset(event: PosSoundEvent, presetId: PosSoundPresetId) {
    if (!isValidPresetForEvent(event, presetId)) return;
    const previewVol = this.preferences.masterVolume > 0 ? this.preferences.masterVolume : 0.7;
    try {
      switch (event) {
        case 'scan':
          this.playScanPreset(presetId, previewVol);
          break;
        case 'sale':
          this.playSalePreset(presetId, previewVol);
          break;
        case 'tap':
          this.playTapPreset(presetId, 680, 0.065, previewVol);
          break;
        case 'error':
          this.playErrorPreset(presetId, previewVol);
          break;
        case 'alert':
          this.playAlertPreset(presetId, previewVol);
          break;
      }
    } catch {
      // Audio playback restrictions handled gracefully
    }
  }

  public stopPreviewSequence() {
    this.previewTimers.forEach((id) => window.clearTimeout(id));
    this.previewTimers = [];
  }

  public previewAllSelected(onActiveEvent?: (event: PosSoundEvent | null) => void) {
    if (typeof window === 'undefined') return;
    this.stopPreviewSequence();
    const order: PosSoundEvent[] = ['scan', 'tap', 'sale', 'alert', 'error'];
    const stepMs = 460;

    order.forEach((event, idx) => {
      const timerId = window.setTimeout(() => {
        onActiveEvent?.(event);
        this.previewPreset(event, this.preferences.presets[event]);
      }, idx * stepMs);
      this.previewTimers.push(timerId);
    });

    const endTimer = window.setTimeout(() => {
      onActiveEvent?.(null);
      this.previewTimers = [];
    }, order.length * stepMs + 260);
    this.previewTimers.push(endTimer);
  }

  // Live barcode scanner sound
  playBarcodeBeep() {
    if (this.shouldSkipLive()) return;
    try {
      this.playScanPreset(this.preferences.presets.scan);
    } catch {
      // Audio playback restrictions handled gracefully
    }
  }

  playScannerSound() {
    this.playBarcodeBeep();
  }

  // Neutral UI Feedback (Barcode scan / button tap)
  playBeep(frequency = 680, duration = 0.065) {
    if (this.shouldSkipLive()) return;
    try {
      this.playTapPreset(this.preferences.presets.tap, frequency, duration);
    } catch {
      // Ignore audio restriction errors
    }
  }

  // Transaction Success Chime
  playSuccessChime() {
    if (this.shouldSkipLive()) return;
    try {
      this.playSalePreset(this.preferences.presets.sale);
    } catch {
      // Ignore
    }
  }

  // Error / Rejection Tone
  playErrorTone() {
    if (this.shouldSkipLive()) return;
    try {
      this.playErrorPreset(this.preferences.presets.error);
    } catch {
      // Ignore
    }
  }

  // Attention / Alert Tone
  playAlertTone() {
    if (this.shouldSkipLive()) return;
    try {
      this.playAlertPreset(this.preferences.presets.alert);
    } catch {
      // Ignore
    }
  }

  playSuccess() {
    this.playSuccessChime();
  }

  playChime() {
    this.playSuccessChime();
  }

  playPaymentSuccess() {
    this.playSuccessChime();
  }

  playError() {
    this.playErrorTone();
  }
}

export const soundFx = new SoundFx();
