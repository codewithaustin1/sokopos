import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  MousePointerClick,
  Play,
  RotateCcw,
  ScanBarcode,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  POS_SOUND_EVENTS,
  PosSoundEvent,
  PosSoundEventMeta,
  PosSoundPreferences,
  PosSoundPresetId,
} from '../../data/posSoundLibrary';
import { soundFx } from '../../utils/audio';
import { SettingsSectionHeader } from '../common/SettingsSectionHeader';
import { usePos } from '../../context/PosContext';

const EVENT_ICON_MAP: Record<PosSoundEvent, React.FC<{ className?: string }>> = {
  scan: ScanBarcode,
  sale: CheckCircle2,
  tap: MousePointerClick,
  error: AlertTriangle,
  alert: Bell,
};

const TONE_BADGE_MAP: Record<PosSoundEventMeta['tone'], string> = {
  blue: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
  slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  rose: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
};

export const PosSoundLibraryPanel: React.FC = () => {
  const { showToast } = usePos();
  const [prefs, setPrefs] = useState<PosSoundPreferences>(() => soundFx.getSoundPreferences());
  const [isMuted, setIsMuted] = useState<boolean>(() => soundFx.isMuted);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [sequenceEvent, setSequenceEvent] = useState<PosSoundEvent | null>(null);

  useEffect(() => {
    const syncFromEngine = () => {
      setPrefs(soundFx.getSoundPreferences());
      setIsMuted(soundFx.isMuted);
    };
    const unsubscribe = soundFx.subscribe(syncFromEngine);
    return () => {
      unsubscribe();
      soundFx.stopPreviewSequence();
    };
  }, []);

  const flashPlaying = (key: string, durationMs = 280) => {
    setPlayingKey(key);
    window.setTimeout(() => {
      setPlayingKey((prev) => (prev === key ? null : prev));
    }, Math.max(220, durationMs));
  };

  const handleToggleMute = () => {
    const nextMuted = soundFx.toggleMute();
    setIsMuted(nextMuted);
    if (!nextMuted) {
      soundFx.previewPreset('tap', prefs.presets.tap);
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value);
    const clamped = Math.max(0, Math.min(1, pct / 100));
    soundFx.setMasterVolume(clamped);
    setPrefs(soundFx.getSoundPreferences());
  };

  const handleVolumeCommit = () => {
    const current = soundFx.getSoundPreferences();
    if (current.masterVolume > 0) {
      soundFx.previewPreset('tap', current.presets.tap === 'silent' ? 'wood_tick' : current.presets.tap);
    }
  };

  const handleSelectPreset = (event: PosSoundEvent, presetId: PosSoundPresetId, durationMs: number) => {
    soundFx.stopPreviewSequence();
    setSequenceEvent(null);
    soundFx.setEventPreset(event, presetId);
    setPrefs(soundFx.getSoundPreferences());
    if (presetId !== 'silent') {
      soundFx.previewPreset(event, presetId);
      flashPlaying(`${event}:${presetId}`, durationMs);
    }
  };

  const handlePreviewPreset = (
    e: React.MouseEvent,
    event: PosSoundEvent,
    presetId: PosSoundPresetId,
    durationMs: number
  ) => {
    e.stopPropagation();
    soundFx.stopPreviewSequence();
    setSequenceEvent(null);
    if (presetId !== 'silent') {
      soundFx.previewPreset(event, presetId);
      flashPlaying(`${event}:${presetId}`, durationMs);
    }
  };

  const handleTestAll = () => {
    if (sequenceEvent) {
      soundFx.stopPreviewSequence();
      setSequenceEvent(null);
      return;
    }
    soundFx.previewAllSelected((active) => {
      setSequenceEvent(active);
    });
  };

  const handleResetDefaults = () => {
    soundFx.stopPreviewSequence();
    setSequenceEvent(null);
    const next = soundFx.resetSoundPreferences();
    setPrefs(next);
    showToast('POS sound presets and volume reset to defaults.', 'info');
  };

  const volumePercent = Math.round(prefs.masterVolume * 100);

  return (
    <div
      id="settings-sound-library-panel"
      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 space-y-6"
    >
      <SettingsSectionHeader
        title="POS Sound Library"
        description="Preview and choose distinct audio cues for scanning, checkout, taps, errors, and alerts on this device."
        meta={
          <span className="tabular-nums font-mono text-xs text-slate-600 dark:text-slate-300">
            {isMuted ? 'Muted' : `Volume ${volumePercent}%`} · Local device
          </span>
        }
      />

      {/* Master Audio Control Bar */}
      <div className="flex flex-col md:flex-row md:items-center gap-4 py-4 px-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
        <button
          id="settings-sound-mute-toggle"
          type="button"
          onClick={handleToggleMute}
          aria-pressed={!isMuted}
          className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
            isMuted
              ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700'
              : 'bg-blue-600 hover:bg-blue-700 text-white'
          }`}
        >
          {isMuted ? <VolumeX className="w-4 h-4 shrink-0" /> : <Volume2 className="w-4 h-4 shrink-0" />}
          <span>{isMuted ? 'Muted' : 'Sound On'}</span>
        </button>

        <div className="flex-1 flex items-center gap-3 min-w-0">
          <label
            htmlFor="settings-sound-volume-slider"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
          >
            Master Volume
          </label>
          <input
            id="settings-sound-volume-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volumePercent}
            onChange={handleVolumeChange}
            onPointerUp={handleVolumeCommit}
            onKeyUp={handleVolumeCommit}
            className="w-full h-2 rounded-lg appearance-none bg-slate-200 dark:bg-slate-700 accent-blue-600 cursor-pointer"
          />
          <span className="w-11 text-right font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
            {volumePercent}%
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            id="settings-sound-test-all-btn"
            type="button"
            onClick={handleTestAll}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-lg text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              sequenceEvent
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-500 text-blue-700 dark:text-blue-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {sequenceEvent ? (
              <Square className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Play className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{sequenceEvent ? 'Stop' : 'Test All'}</span>
          </button>

          <button
            id="settings-sound-reset-btn"
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {isMuted && (
        <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-lg px-3.5 py-2.5 leading-relaxed">
          Live POS sounds are muted on this device. Clicking any Play button still auditions that preset so you can choose sounds before unmuting.
        </p>
      )}

      {/* Per-Event Sound Picker Rows */}
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {POS_SOUND_EVENTS.map((eventMeta) => {
          const Icon = EVENT_ICON_MAP[eventMeta.key];
          const activePresetId = prefs.presets[eventMeta.key];
          const activePresetMeta = eventMeta.presets.find((p) => p.id === activePresetId);
          const isSequenceActive = sequenceEvent === eventMeta.key;

          return (
            <section
              key={eventMeta.key}
              aria-labelledby={`sound-event-${eventMeta.key}`}
              className={`py-5 first:pt-1 last:pb-1 space-y-3 transition-colors ${
                isSequenceActive ? 'bg-blue-50/40 dark:bg-blue-950/20 -mx-3 px-3 rounded-lg' : ''
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      TONE_BADGE_MAP[eventMeta.tone]
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4
                      id={`sound-event-${eventMeta.key}`}
                      className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                    >
                      {eventMeta.label}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {eventMeta.description}
                    </p>
                  </div>
                </div>

                {activePresetMeta && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 sm:text-right shrink-0 pl-12 sm:pl-0">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {activePresetMeta.label}
                    </span>
                    {activePresetMeta.durationMs > 0 && (
                      <span className="font-mono tabular-nums text-[11px] ml-1.5">
                        · {activePresetMeta.durationMs} ms
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:pl-12">
                {eventMeta.presets.map((preset) => {
                  const isSelected = activePresetId === preset.id;
                  const isPlaying = playingKey === `${eventMeta.key}:${preset.id}`;

                  return (
                    <div
                      key={preset.id}
                      className={`flex items-center rounded-lg border transition-colors ${
                        isSelected
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50/60 dark:bg-blue-950/35'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectPreset(eventMeta.key, preset.id, preset.durationMs)}
                        aria-pressed={isSelected}
                        className="flex-1 min-w-0 min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600 rounded-l-lg"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-semibold truncate ${
                                isSelected
                                  ? 'text-blue-700 dark:text-blue-300'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {preset.label}
                            </span>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {preset.description}
                            {preset.durationMs > 0 && (
                              <span className="font-mono tabular-nums ml-1">
                                · {preset.durationMs} ms
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {preset.id !== 'silent' && (
                        <button
                          type="button"
                          onClick={(e) =>
                            handlePreviewPreset(e, eventMeta.key, preset.id, preset.durationMs)
                          }
                          aria-label={`Preview ${preset.label} for ${eventMeta.label}`}
                          title={`Preview ${preset.label}`}
                          className={`min-w-[42px] min-h-[44px] flex items-center justify-center border-l transition-colors cursor-pointer shrink-0 rounded-r-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600 ${
                            isSelected
                              ? 'border-blue-200 dark:border-blue-800/80 text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-900/40'
                              : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Play
                            className={`w-3.5 h-3.5 transition-transform duration-150 ${
                              isPlaying ? 'scale-110 fill-current' : ''
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
        All sound presets are generated locally using Web Audio synthesis—zero downloads required, instant offline playback, and synchronized with the Barcode Scanner mute toggle.
      </p>
    </div>
  );
};
