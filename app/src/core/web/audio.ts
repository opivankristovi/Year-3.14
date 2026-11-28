/**
 * WebAudio engine:
 *  - Multi-velocity Salamander Grand Piano (Ogg Vorbis via pianoBank.ts) for piano programs (0-7) when available.
 *  - Distinct procedural WebAudio voices for all 16 General MIDI families (0-127) and as an instant fallback while
 *    samples decode.
 *  - Procedural room reverb send, master compressor, metronome click, drum synthesis, sustain-pedal hold, and clean
 *    micro-gap retriggering on repeated notes.
 */
import type { Core } from '../types';
import { gmSounds } from '../sounds/gm';
import { emitter } from './db';
import { disposeGm, gmReady, startGmNote, stopAllGm, warmGm } from './gmSynth';
import { ensurePianoBank, preloadPiano, resolvePianoBuffer } from './pianoBank';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let wetGain: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let volume = 0.8;
let reverb = 0.2;
let soundSetId = 'salamander';
const stateChanges = emitter<AudioContextState>();

/** Micro-gap (seconds) when retriggering the same pitch so repeated notes articulate cleanly instead of overlapping. */
export const RETRIGGER_GAP_SEC = 0.008;

function buildImpulse(c: AudioContext, seconds = 1.4, decay = 2.6): AudioBuffer {
  const len = Math.max(1, Math.floor(c.sampleRate * seconds));
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return buf;
}

export function getCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);

    // Subtle stereo room reverb parallel send.
    try {
      const conv = ctx.createConvolver();
      conv.buffer = buildImpulse(ctx);
      wetGain = ctx.createGain();
      wetGain.gain.value = reverb * 0.45;
      master.connect(wetGain).connect(conv).connect(comp);
    } catch {
      wetGain = null;
    }

    ctx.onstatechange = () => {
      if (ctx) stateChanges.emit(ctx.state);
    };
    void ensurePianoBank(ctx);
    syncGm();
  }
  return ctx;
}

/**
 * The General MIDI bank is loaded only while that set is chosen AND stored on this device; any other state frees it.
 * Never starts a download: it only uses what the player already downloaded.
 */
function syncGm() {
  if (!ctx || !master) return;
  if (soundSetId === 'gm' && gmSounds.isReady()) void warmGm(ctx, master);
  else disposeGm();
}
gmSounds.subscribe(() => syncGm());

/** Time between scheduling a sound and the player hearing it, in ms (0 before the context exists). */
export function outputLatencyMs(): number {
  if (!ctx) return 0;
  const out = ctx.outputLatency;
  return ((out && out > 0 ? out : 0) + (ctx.baseLatency || 0)) * 1000;
}

export function masterNode(): GainNode {
  getCtx();
  return master!;
}

export function setMasterVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
}

export function setReverbAmount(v: number) {
  reverb = Math.max(0, Math.min(1, v));
  if (wetGain && ctx) wetGain.gain.setTargetAtTime(reverb * 0.45, ctx.currentTime, 0.02);
}

export function setSoundSetId(id: string) {
  soundSetId = id || 'salamander';
  if (ctx && soundSetId !== 'synth') void ensurePianoBank(ctx);
  if (soundSetId === 'gm') void gmSounds.refresh();
  syncGm();
}

/** Silences General MIDI notes that are still scheduled or ringing (the song preview was stopped). */
export function stopScheduledVoices() {
  stopAllGm();
}

export interface Voice {
  /** Release the note at an AudioContext time (defaults to now). */
  release(at?: number, fast?: boolean): void;
}

const hz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

interface SynthPreset {
  waveA: OscillatorType;
  waveB: OscillatorType;
  detune: number;
  bMix: number;
  bOctave: number;
  attack: number;
  tau: number;
  cutoffMult: number;
  releaseTau: number;
}

/** Distinct synthesis parameters for the 16 GM instrument families (programs 0-127). */
export function gmSynthPreset(program: number, pitch: number): SynthPreset {
  const family = Math.max(0, Math.min(15, Math.floor(program / 8)));
  const pitchTau = Math.max(0.4, Math.min(2.2, 2.2 - (pitch - 21) / 50));
  switch (family) {
    case 0: // Piano (0-7)
      return {
        waveA: 'triangle',
        waveB: program >= 4 ? 'sine' : 'sawtooth',
        detune: program === 3 ? 16 : 6,
        bMix: program === 6 ? 0.45 : 0.22,
        bOctave: program === 6 ? 2 : 1,
        attack: 0.004,
        tau: program >= 6 ? 0.55 : pitchTau,
        cutoffMult: program === 1 || program === 6 ? 10 : 7,
        releaseTau: 0.09,
      };
    case 1: // Chromatic percussion (celesta, glockenspiel, vibes, marimba)
      return { waveA: 'sine', waveB: 'triangle', detune: 2, bMix: 0.35, bOctave: 2, attack: 0.002, tau: 0.45, cutoffMult: 12, releaseTau: 0.08 };
    case 2: // Organ
      return { waveA: 'triangle', waveB: 'sine', detune: 3, bMix: 0.45, bOctave: 2, attack: 0.015, tau: 8, cutoffMult: 6, releaseTau: 0.045 };
    case 3: // Guitar
      return { waveA: 'triangle', waveB: 'sawtooth', detune: 4, bMix: 0.3, bOctave: 1, attack: 0.003, tau: 0.65, cutoffMult: 6, releaseTau: 0.08 };
    case 4: // Bass
      return { waveA: 'triangle', waveB: 'sawtooth', detune: 4, bMix: 0.28, bOctave: 0.5, attack: 0.005, tau: 0.85, cutoffMult: 4.5, releaseTau: 0.07 };
    case 5: // Strings
    case 6: // Ensemble
      return { waveA: 'sawtooth', waveB: 'sawtooth', detune: 11, bMix: 0.65, bOctave: 1, attack: 0.055, tau: 6, cutoffMult: 5.5, releaseTau: 0.16 };
    case 7: // Brass
      return { waveA: 'sawtooth', waveB: 'square', detune: 7, bMix: 0.25, bOctave: 1, attack: 0.025, tau: 4.5, cutoffMult: 7.5, releaseTau: 0.08 };
    case 8: // Reed
    case 9: // Pipe
      return { waveA: family === 9 ? 'sine' : 'square', waveB: 'triangle', detune: 5, bMix: 0.4, bOctave: 1, attack: 0.03, tau: 5, cutoffMult: 5, releaseTau: 0.07 };
    case 10: // Synth lead
      return { waveA: 'square', waveB: 'sawtooth', detune: 9, bMix: 0.5, bOctave: 1, attack: 0.006, tau: 4, cutoffMult: 8, releaseTau: 0.07 };
    case 11: // Synth pad
      return { waveA: 'sawtooth', waveB: 'triangle', detune: 12, bMix: 0.6, bOctave: 1, attack: 0.09, tau: 7, cutoffMult: 4, releaseTau: 0.24 };
    default: // Synth fx, ethnic, percussive, sfx
      return { waveA: 'triangle', waveB: 'sawtooth', detune: 8, bMix: 0.38, bOctave: 1.5, attack: 0.004, tau: 0.7, cutoffMult: 8, releaseTau: 0.09 };
  }
}

function startSampledPianoVoice(
  c: AudioContext,
  dest: AudioNode,
  buffer: AudioBuffer,
  playbackRate: number,
  sampleGain: number,
  when: number,
  durSec: number | undefined,
  program: number,
): Voice {
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = playbackRate;

  const out = c.createGain();
  out.gain.setValueAtTime(0, when);
  out.gain.linearRampToValueAtTime(sampleGain, when + 0.003);

  let lastNode: AudioNode = src;
  // Bright acoustic / harpsichord / electric piano subtle tone shaping.
  if (program === 1 || program === 6 || program === 7) {
    const filt = c.createBiquadFilter();
    filt.type = 'highshelf';
    filt.frequency.value = 1800;
    filt.gain.value = program === 6 ? 6 : 3.5;
    src.connect(filt);
    lastNode = filt;
  } else if (program === 4 || program === 5) {
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = program === 4 ? 2400 : 3400;
    src.connect(filt);
    lastNode = filt;
  }
  lastNode.connect(out).connect(dest);

  const naturalEnd = when + buffer.duration / Math.max(0.2, playbackRate) + 0.05;
  src.start(when);
  try {
    src.stop(naturalEnd);
  } catch {
    /* ignored */
  }
  src.onended = () => {
    out.disconnect();
  };

  let released = false;
  const release = (at?: number, fast?: boolean) => {
    if (released) return;
    released = true;
    const t = Math.max(at ?? c.currentTime, when + 0.004);
    const tau = fast ? 0.006 : 0.11;
    out.gain.setTargetAtTime(0, t, tau);
    try {
      src.stop(t + (fast ? 0.03 : 0.65));
    } catch {
      /* already stopped */
    }
  };
  if (durSec !== undefined) release(when + Math.max(0.05, durSec));
  return { release };
}

/** Start a note using sampled Salamander piano (for GM 0-7 when ready) or per-family GM synthesis. */
export function startVoice(dest: AudioNode, pitch: number, velocity: number, when: number, durSec?: number, program = 0): Voice {
  const c = getCtx();
  // General MIDI set, downloaded and loaded: every program but the grand piano comes from the SoundFont.
  const gmOn = soundSetId === 'gm' && gmReady();
  const gmVoice = (): Voice | null => {
    const note = startGmNote(pitch, velocity, when, program);
    if (!note) return null;
    if (durSec !== undefined) note.release(when + Math.max(0.05, durSec));
    return { release: (at) => note.release(at) };
  };
  if (gmOn && program !== 0) {
    const v = gmVoice();
    if (v) return v;
  }
  const useSamples = soundSetId !== 'synth' && program >= 0 && program <= 7;
  if (useSamples) {
    const sampled = resolvePianoBuffer(c, pitch, velocity);
    if (sampled) {
      return startSampledPianoVoice(c, dest, sampled.buffer, sampled.playbackRate, sampled.gain, when, durSec, program);
    }
    if (gmOn) {
      const v = gmVoice();
      if (v) return v;
    }
  }

  const f = hz(pitch);
  const v = Math.max(1, Math.min(127, velocity)) / 127;
  const preset = gmSynthPreset(program, pitch);
  const peak = 0.07 + 0.26 * v ** 1.3;

  const out = c.createGain();
  out.gain.setValueAtTime(0, when);
  out.gain.linearRampToValueAtTime(peak, when + preset.attack);
  out.gain.setTargetAtTime(0, when + preset.attack, preset.tau);

  const filt = c.createBiquadFilter();
  filt.type = 'lowpass';
  filt.Q.value = 0.5;
  filt.frequency.setValueAtTime(Math.min(11000, f * preset.cutoffMult + 500 + v * 2500), when);
  filt.frequency.setTargetAtTime(Math.max(300, f * 2.2), when, 0.35);

  const a = c.createOscillator();
  a.type = preset.waveA;
  a.frequency.value = f;
  const b = c.createOscillator();
  b.type = preset.waveB;
  b.frequency.value = f * preset.bOctave;
  b.detune.value = preset.detune;
  const bGain = c.createGain();
  bGain.gain.value = preset.bMix;
  a.connect(filt);
  b.connect(bGain).connect(filt);
  filt.connect(out).connect(dest);

  const stopAt = (t: number) => {
    try {
      a.stop(t);
      b.stop(t);
    } catch {
      /* already stopped */
    }
  };
  a.start(when);
  b.start(when);
  stopAt(when + Math.min(10, preset.tau * 6) + 0.3);
  a.onended = () => {
    out.disconnect();
    filt.disconnect();
  };

  let released = false;
  const release = (at?: number, fast?: boolean) => {
    if (released) return;
    released = true;
    const t = Math.max(at ?? c.currentTime, when + 0.005);
    out.gain.setTargetAtTime(0, t, fast ? 0.005 : preset.releaseTau);
    stopAt(t + (fast ? 0.03 : preset.releaseTau * 6 + 0.1));
  };
  if (durSec !== undefined) release(when + Math.max(0.05, durSec));
  return { release };
}

function noise(): AudioBuffer {
  const c = getCtx();
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

/** Short noise-burst / sine-sweep drum hit (General MIDI drum numbers, roughly). */
export function drumHit(dest: AudioNode, pitch: number, velocity: number, when: number) {
  const c = getCtx();
  const amp = 0.1 + 0.4 * (velocity / 127);
  const env = c.createGain();
  env.connect(dest);
  const burst = (type: BiquadFilterType, freq: number, len: number) => {
    const src = c.createBufferSource();
    src.buffer = noise();
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    src.connect(f).connect(env);
    env.gain.setValueAtTime(amp, when);
    env.gain.exponentialRampToValueAtTime(0.001, when + len);
    src.start(when);
    src.stop(when + len + 0.02);
  };
  const sweep = (from: number, to: number, len: number) => {
    const o = c.createOscillator();
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(to, when + len * 0.6);
    o.connect(env);
    env.gain.setValueAtTime(amp * 1.2, when);
    env.gain.exponentialRampToValueAtTime(0.001, when + len);
    o.start(when);
    o.stop(when + len + 0.02);
  };
  if (pitch === 35 || pitch === 36) sweep(140, 45, 0.28);
  else if (pitch === 38 || pitch === 40) burst('bandpass', 1900, 0.16);
  else if (pitch === 42 || pitch === 44) burst('highpass', 7500, 0.045);
  else if (pitch === 46) burst('highpass', 7000, 0.28);
  else if (pitch === 49 || pitch === 51 || pitch === 52 || pitch === 55 || pitch === 57) burst('highpass', 5000, 0.9);
  else if (pitch >= 41 && pitch <= 50) sweep(80 + (pitch - 41) * 18, 55 + (pitch - 41) * 10, 0.3);
  else burst('bandpass', 3000, 0.08);
}

/** Metronome click at an AudioContext time. */
export function clickAt(accent: boolean, when: number) {
  const c = getCtx();
  const o = c.createOscillator();
  o.type = 'square';
  o.frequency.value = accent ? 1560 : 1040;
  const g = c.createGain();
  g.gain.setValueAtTime(accent ? 0.22 : 0.14, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.045);
  o.connect(g).connect(masterNode());
  o.start(when);
  o.stop(when + 0.06);
}

const live = new Map<number, Voice>();
const physicallyDown = new Set<number>();
const pedalHeld = new Map<number, Voice>();
let pedalDown = false;

export const audioApi: Core['audio'] = {
  outputLatencyMs,
  async soundSets() {
    return [
      { id: 'salamander', name: 'Salamander Grand Piano + GM Voices', builtin: true },
      // Downloaded on first use (see core/sounds/gm.ts); `builtin: false` tells the Sound screen it may need a download.
      { id: 'gm', name: 'General MIDI (FluidR3)', builtin: false },
      { id: 'synth', name: 'Lightweight Synth', builtin: true },
    ];
  },
  noteOn(pitch, velocity = 90, program = 0) {
    const c = getCtx();
    // Clean micro-gap before retriggering an identical pitch.
    const prev = live.get(pitch) ?? pedalHeld.get(pitch);
    if (prev) {
      prev.release(c.currentTime, true);
      live.delete(pitch);
      pedalHeld.delete(pitch);
    }
    physicallyDown.add(pitch);
    const startAt = prev ? c.currentTime + RETRIGGER_GAP_SEC : c.currentTime;
    live.set(pitch, startVoice(masterNode(), pitch, velocity, startAt, undefined, program));
  },
  noteOff(pitch) {
    physicallyDown.delete(pitch);
    const v = live.get(pitch);
    if (!v) return;
    live.delete(pitch);
    if (pedalDown) {
      pedalHeld.set(pitch, v);
    } else {
      v.release();
    }
  },
  setPedal(down) {
    pedalDown = down;
    if (!down) {
      pedalHeld.forEach((v, p) => {
        if (!physicallyDown.has(p)) v.release();
      });
      pedalHeld.clear();
    }
  },
  /** atTimeMs is on the performance.now() clock (the same base as MIDI event timestamps). */
  click(accent, atTimeMs) {
    const c = getCtx();
    const delay = atTimeMs === undefined ? 0 : Math.max(0, (atTimeMs - performance.now()) / 1000);
    clickAt(accent, c.currentTime + delay);
  },
  async resume() {
    const c = getCtx();
    if (c.state !== 'running') await c.resume();
    if (soundSetId !== 'synth') void preloadPiano(c);
    stateChanges.emit(c.state);
  },
  state() {
    return ctx ? ctx.state : 'suspended';
  },
  onStateChange(listener) {
    const off = stateChanges.subscribe(listener);
    if (ctx) listener(ctx.state);
    return off;
  },
};
