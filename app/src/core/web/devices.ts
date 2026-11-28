/** Web MIDI: ports, hot-plug, input stream, device profile and the calibration maths. */
import type { CalibrationResult, Core, DeviceProfile, MidiPort } from '../types';
import { db, emitter } from './db';
import { unlockAchievement } from './player';

const defaultProfile: DeviceProfile = {
  inputName: null,
  outputName: null,
  latencyOffsetMs: 0,
  lowKey: 21,
  highKey: 108,
  keyLights: 'off',
  calibratedAt: null,
};

type InputEvent = { pitch: number; velocity: number; down: boolean; t: number };
type PedalEvent = { down: boolean; t: number };

const portChanges = emitter<MidiPort[]>();
const inputs = emitter<InputEvent>();
const pedals = emitter<PedalEvent>();

let access: MIDIAccess | null = null;
let accessPromise: Promise<MIDIAccess | null> | null = null;
let profileCache: DeviceProfile | null = null;

const midiAvailable = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

function listPorts(): MidiPort[] {
  if (!access) return [];
  const out: MidiPort[] = [];
  access.inputs.forEach((p) => out.push({ id: p.id, name: p.name ?? p.id, kind: 'input', connected: p.state === 'connected' }));
  access.outputs.forEach((p) => out.push({ id: p.id, name: p.name ?? p.id, kind: 'output', connected: p.state === 'connected' }));
  return out;
}

function onMessage(port: MIDIInput, e: MIDIMessageEvent) {
  const d = e.data;
  if (!d || d.length < 3) return;
  const status = d[0]! & 0xf0;
  // Only the selected input feeds the app; the default (no input) means computer keyboard and mouse only.
  if (!profileCache?.inputName || port.name !== profileCache.inputName) return;
  if (status === 0xb0 && d[1] === 64) {
    pedals.emit({ down: d[2]! >= 64, t: e.timeStamp });
    return;
  }
  if (status !== 0x90 && status !== 0x80) return;
  const velocity = d[2]!;
  inputs.emit({ pitch: d[1]!, velocity, down: status === 0x90 && velocity > 0, t: e.timeStamp });
}

function attach() {
  access?.inputs.forEach((p) => {
    p.onmidimessage = (e) => onMessage(p, e);
  });
}

function ensureAccess(): Promise<MIDIAccess | null> {
  if (!midiAvailable()) return Promise.resolve(null);
  accessPromise ??= navigator
    .requestMIDIAccess({ sysex: false })
    .then(async (a) => {
      access = a;
      await loadProfile();
      attach();
      a.onstatechange = () => {
        attach();
        portChanges.emit(listPorts());
      };
      return a;
    })
    .catch(() => null);
  return accessPromise;
}

async function loadProfile(): Promise<DeviceProfile> {
  if (profileCache) return profileCache;
  const stored = (await (await db()).get('deviceProfile', 'default')) as Partial<DeviceProfile> | undefined;
  profileCache = { ...defaultProfile, ...stored };
  return profileCache;
}

/** Pairs each tap with the nearest beat (within 250 ms); offset = median(tap - beat), jitter = mean absolute deviation from it. */
export function calibrateTaps(taps: number[], beats: number[]): CalibrationResult {
  const diffs: number[] = [];
  for (const tap of taps) {
    let best: number | null = null;
    for (const b of beats) if (best === null || Math.abs(tap - b) < Math.abs(tap - best)) best = b;
    if (best !== null && Math.abs(tap - best) <= 250) diffs.push(tap - best);
  }
  if (!diffs.length) return { offsetMs: 0, jitterMs: 0, taps: 0 };
  const sorted = [...diffs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const offset = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const jitter = diffs.reduce((s, d) => s + Math.abs(d - offset), 0) / diffs.length;
  return { offsetMs: Math.round(offset * 10) / 10, jitterMs: Math.round(jitter * 10) / 10, taps: diffs.length };
}

export const devicesApi: Core['devices'] = {
  async ports() {
    await ensureAccess();
    return listPorts();
  },
  midiAvailable,
  profile: loadProfile,
  async saveProfile(p) {
    const next = { ...(await loadProfile()), ...p };
    profileCache = next;
    await (await db()).put('deviceProfile', next, 'default');
    if (p.calibratedAt) void unlockAchievement('calibrated');
    return next;
  },
  subscribe(listener) {
    const off = portChanges.subscribe(listener);
    void ensureAccess().then(() => listener(listPorts()));
    return off;
  },
  onInput(listener) {
    void ensureAccess();
    void loadProfile();
    return inputs.subscribe(listener);
  },
  onPedal(listener) {
    void ensureAccess();
    void loadProfile();
    return pedals.subscribe(listener);
  },
  /** Pure: taps and beats in the same time base (the caller adds core.audio.outputLatencyMs() to scheduled click times). */
  calibrate: (taps, beats) => calibrateTaps(taps, beats),
};
