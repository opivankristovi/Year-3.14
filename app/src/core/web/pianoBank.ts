/**
 * Multi-velocity Salamander Grand Piano sample bank.
 *
 * Reads `/sounds/piano/manifest.json` lazily on first audio use and decodes Ogg Vorbis samples on demand with
 * `AudioContext.decodeAudioData`. Pure selection helpers (`pickPianoSample`) are separated so unit tests can
 * verify pitch-shift and velocity-layer math without a browser AudioContext.
 */

export interface PianoLayerSpec {
  maxVelocity: number;
  refVelocity: number;
}

export interface PianoSampleSpec {
  key: number;
  layer: number;
  file: string;
}

export interface PianoManifest {
  schema: number;
  name: string;
  layers: PianoLayerSpec[];
  samples: PianoSampleSpec[];
}

export interface PickedSample {
  rootKey: number;
  layer: number;
  playbackRate: number;
  gain: number;
}

const BASE_URL = '/sounds/piano/';
const keyOf = (rootKey: number, layer: number) => `${rootKey}:${layer}`;

/**
 * Picks the nearest sampled root key and velocity layer for a MIDI pitch + velocity, plus the playback rate and
 * smooth velocity gain scaling.
 */
export function pickPianoSample(
  pitch: number,
  velocity: number,
  rootKeys: readonly number[],
  layers: readonly PianoLayerSpec[],
): PickedSample | null {
  if (!rootKeys.length || !layers.length) return null;
  let rootKey = rootKeys[0]!;
  let bestDist = Math.abs(pitch - rootKey);
  for (let i = 1; i < rootKeys.length; i++) {
    const k = rootKeys[i]!;
    const d = Math.abs(pitch - k);
    if (d < bestDist || (d === bestDist && k < rootKey)) {
      rootKey = k;
      bestDist = d;
    }
  }

  const vel = Math.max(1, Math.min(127, velocity));
  let layer = layers.length - 1;
  for (let i = 0; i < layers.length; i++) {
    if (vel <= layers[i]!.maxVelocity) {
      layer = i;
      break;
    }
  }
  const ref = Math.max(1, layers[layer]!.refVelocity);
  // Smooth loudness curve within and across velocity layers while compensating for the layer's recorded level.
  const targetAmp = 0.08 + 0.82 * (vel / 127) ** 1.15;
  const refAmp = 0.08 + 0.82 * (ref / 127) ** 1.15;
  const gain = Math.max(0.15, Math.min(1.35, targetAmp / refAmp)) * (0.28 + 0.72 * (vel / 127));

  return {
    rootKey,
    layer,
    playbackRate: 2 ** ((pitch - rootKey) / 12),
    gain,
  };
}

let manifestPromise: Promise<PianoManifest | null> | null = null;
let loadedManifest: PianoManifest | null = null;
let rootKeys: number[] = [];
const sampleFiles = new Map<string, string>();
const buffers = new Map<string, AudioBuffer>();
const pending = new Map<string, Promise<AudioBuffer | null>>();

export function hasSampledPiano(): boolean {
  return loadedManifest !== null && buffers.size > 0;
}

export function isManifestAvailable(): boolean {
  return loadedManifest !== null;
}

async function fetchManifest(): Promise<PianoManifest | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`${BASE_URL}manifest.json`);
    if (!res.ok) return null;
    const data = (await res.json()) as PianoManifest;
    if (!data?.samples?.length || !data?.layers?.length) return null;
    loadedManifest = data;
    rootKeys = Array.from(new Set(data.samples.map((s) => s.key))).sort((a, b) => a - b);
    sampleFiles.clear();
    for (const s of data.samples) sampleFiles.set(keyOf(s.key, s.layer), s.file);
    return data;
  } catch {
    return null;
  }
}

function loadSample(ctx: AudioContext, rootKey: number, layer: number): Promise<AudioBuffer | null> {
  const k = keyOf(rootKey, layer);
  const cached = buffers.get(k);
  if (cached) return Promise.resolve(cached);
  let p = pending.get(k);
  if (!p) {
    const file = sampleFiles.get(k);
    if (!file) return Promise.resolve(null);
    p = (async () => {
      try {
        const res = await fetch(`${BASE_URL}${file}`);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const buf = await ctx.decodeAudioData(arr);
        buffers.set(k, buf);
        return buf;
      } catch {
        return null;
      } finally {
        pending.delete(k);
      }
    })();
    pending.set(k, p);
  }
  return p;
}

/** Ensures the manifest is loaded and warms the middle-octave piano samples in the background. */
export async function ensurePianoBank(ctx: AudioContext): Promise<boolean> {
  manifestPromise ??= fetchManifest();
  const manifest = await manifestPromise;
  if (!manifest) return false;
  // Warm layers 1 and 2 around middle register first so immediate keystrokes hit decoded buffers quickly.
  const warmKeys = rootKeys.filter((k) => k >= 39 && k <= 87);
  void Promise.all(
    warmKeys.flatMap((k) => [1, 2].filter((l) => l < manifest.layers.length).map((l) => loadSample(ctx, k, l))),
  );
  return true;
}

/** Preloads all layers (called on play start or sound test so fast passages never fall back mid-phrase). */
export async function preloadPiano(ctx: AudioContext): Promise<boolean> {
  manifestPromise ??= fetchManifest();
  const manifest = await manifestPromise;
  if (!manifest) return false;
  await Promise.all(manifest.samples.map((s) => loadSample(ctx, s.key, s.layer)));
  return buffers.size > 0;
}

/**
 * Returns a decoded AudioBuffer + playbackRate + gain if ready; otherwise triggers background decode for this
 * sample and returns null so the caller can seamlessly fall back to synthesis for this note.
 */
export function resolvePianoBuffer(
  ctx: AudioContext,
  pitch: number,
  velocity: number,
): { buffer: AudioBuffer; playbackRate: number; gain: number } | null {
  if (!loadedManifest) {
    void ensurePianoBank(ctx);
    return null;
  }
  const picked = pickPianoSample(pitch, velocity, rootKeys, loadedManifest.layers);
  if (!picked) return null;
  const k = keyOf(picked.rootKey, picked.layer);
  const exact = buffers.get(k);
  if (exact) return { buffer: exact, playbackRate: picked.playbackRate, gain: picked.gain };
  void loadSample(ctx, picked.rootKey, picked.layer);
  // Fall back to any already-decoded layer for the same root key before dropping to synth.
  for (let l = 0; l < loadedManifest.layers.length; l++) {
    const alt = buffers.get(keyOf(picked.rootKey, l));
    if (alt) return { buffer: alt, playbackRate: picked.playbackRate, gain: picked.gain };
  }
  return null;
}
