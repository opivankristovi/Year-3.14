/**
 * General MIDI playback from the downloaded FluidR3 SoundFont, through SpessaSynth in an AudioWorklet. Nothing here is
 * loaded until the player chose the General MIDI set AND the set is stored and verified on this device; until the bank
 * is in the synth, `gmReady()` is false and callers keep using the grand piano and the built-in synth.
 */
import { gmSounds } from '../sounds/gm';

interface GmSynth {
  noteOn(channel: number, note: number, velocity: number, options?: { time: number }): void;
  noteOff(channel: number, note: number, options?: { time: number }): void;
  programChange(channel: number, program: number, options?: { time: number }): void;
  stopAll(force?: boolean): void;
  connect(node: AudioNode): AudioNode;
  disconnect(node: AudioNode): AudioNode;
  currentTime: number;
}

/** Channel 9 (index) is the drum channel in General MIDI; melodic programs rotate through the other fifteen. */
const MELODIC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

let synth: GmSynth | null = null;
let loading: Promise<boolean> | null = null;
let generation = 0;
const channelOfProgram = new Map<number, number>(); // insertion order = least recently used first

export function gmReady(): boolean {
  return synth !== null;
}

/** Loads the worklet and the bank once. Resolves false when anything is missing or fails, so callers fall back. */
export function warmGm(ctx: AudioContext, dest: AudioNode): Promise<boolean> {
  if (synth) return Promise.resolve(true);
  if (loading) return loading;
  const mine = ++generation;
  loading = (async () => {
    try {
      if (!gmSounds.isReady()) return false;
      const [lib, worklet] = await Promise.all([
        import('spessasynth_lib'),
        import('spessasynth_lib/dist/spessasynth_processor.min.js?url'),
      ]);
      await ctx.audioWorklet.addModule(worklet.default);
      const s = new lib.WorkletSynthesizer(ctx);
      await s.isReady;
      const bank = await gmSounds.loadBank();
      if (!bank) return false;
      await s.soundBankManager.addSoundBank(bank, 'gm');
      if (mine !== generation) return false; // the set was switched off or removed while loading
      s.connect(dest);
      channelOfProgram.clear();
      synth = s as unknown as GmSynth;
      return true;
    } catch {
      return false;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** Drops the synthesizer and its bank (the set was removed or another set was chosen), freeing the memory. */
export function disposeGm() {
  generation++;
  const s = synth;
  synth = null;
  channelOfProgram.clear();
  if (s) {
    try {
      s.stopAll(true);
      (s as unknown as { destroy?: () => void }).destroy?.();
    } catch {
      /* already gone */
    }
  }
}

/** Silences every General MIDI note, including ones scheduled for later (a song preview was stopped). */
export function stopAllGm() {
  try {
    synth?.stopAll(true);
  } catch {
    /* ignore */
  }
}

function channelFor(program: number, at: number): number {
  const known = channelOfProgram.get(program);
  if (known !== undefined) {
    channelOfProgram.delete(program);
    channelOfProgram.set(program, known);
    return known;
  }
  const free = MELODIC_CHANNELS.find((c) => ![...channelOfProgram.values()].includes(c));
  let ch = free;
  if (ch === undefined) {
    const oldest = channelOfProgram.keys().next().value as number;
    ch = channelOfProgram.get(oldest)!;
    channelOfProgram.delete(oldest);
  }
  channelOfProgram.set(program, ch);
  synth?.programChange(ch, program, { time: at });
  return ch;
}

/** Starts one note on the GM synth at an AudioContext time. Returns a handle that releases it. */
export function startGmNote(pitch: number, velocity: number, when: number, program: number): { release(at?: number): void } | null {
  const s = synth;
  if (!s) return null;
  const at = Math.max(when, s.currentTime);
  const ch = channelFor(Math.max(0, Math.min(127, program)), at);
  s.noteOn(ch, pitch, Math.max(1, Math.min(127, Math.round(velocity))), { time: at });
  let released = false;
  return {
    release(releaseAt) {
      if (released) return;
      released = true;
      s.noteOff(ch, pitch, { time: Math.max(releaseAt ?? s.currentTime, at + 0.005) });
    },
  };
}
