/** Settings. */
import { applyDocumentLanguage } from '../i18n';
import type { Core, Settings } from '../types';
import { setMasterVolume, setReverbAmount, setSoundSetId } from './audio';
import { db } from './db';

export const defaultSettings: Settings = {
  labels: { keyLabels: 'none', noteLabels: 'finger', onlyMyNotes: false },
  display: { theme: 'default', uiScale: 100, showSheet: false, sheetSize: 2, fallingNotes: true, zoom: 'song', hitEffect: 'sparks' },
  audio: { soundSetId: 'salamander', reverb: 0.2, volume: 0.8, metronome: false, lowLatency: true },
  shortcuts: { pause: 'Space', back: 'Escape', help: 'F1', restart: 'R', speedUp: ']', speedDown: '[' },
  language: 'en',
};

let cache: Settings | null = null;

function applySideEffects(s: Settings) {
  setMasterVolume(s.audio.volume);
  setReverbAmount(s.audio.reverb);
  setSoundSetId(s.audio.soundSetId);
  applyDocumentLanguage(s.language);
  if (typeof document !== 'undefined') {
    document.documentElement.style.fontSize = s.display.uiScale === 100 ? '' : `${s.display.uiScale}%`;
  }
}

async function load(): Promise<Settings> {
  if (cache) return cache;
  const stored = (await (await db()).get('settings', 'main')) as Partial<Settings> | undefined;
  cache = {
    ...defaultSettings,
    ...stored,
    labels: { ...defaultSettings.labels, ...stored?.labels },
    display: { ...defaultSettings.display, ...stored?.display },
    audio: { ...defaultSettings.audio, ...stored?.audio },
    shortcuts: { ...defaultSettings.shortcuts, ...stored?.shortcuts },
  };
  applySideEffects(cache);
  return cache;
}

export const settingsApi: Core['settings'] = {
  get: load,
  async set(patch) {
    const cur = await load();
    const next: Settings = {
      ...cur,
      ...patch,
      labels: { ...cur.labels, ...patch.labels },
      display: { ...cur.display, ...patch.display },
      audio: { ...cur.audio, ...patch.audio },
      shortcuts: patch.shortcuts ?? cur.shortcuts,
    };
    cache = next;
    await (await db()).put('settings', next, 'main');
    applySideEffects(next);
    return next;
  },
};
