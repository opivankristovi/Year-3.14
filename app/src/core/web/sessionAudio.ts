/**
 * The audio side of a play session: immediate sound for the player's keys, look-ahead scheduling for background parts and
 * the metronome, sustain pedal hold, clean repeated-note micro-gap, and wall-clock to AudioContext time mapping.
 */
import { clickAt, drumHit, getCtx, masterNode, RETRIGGER_GAP_SEC, startVoice, type Voice } from './audio';
import { preloadPiano } from './pianoBank';

export interface ScheduledNote {
  pitch: number;
  velocity: number;
  drum: boolean;
  program?: number;
  /** performance.now() time the note should sound. */
  startWall: number;
  /** Length in real ms. */
  durMs: number;
}

/** What the engine needs from audio. A fake in tests; `createWebAudioPort` in the app. */
export interface EngineAudio {
  /** The AudioContext is running. Scheduling is skipped otherwise (a suspended context would burst when resumed). */
  usable(): boolean;
  noteOn(pitch: number, velocity: number, program?: number): void;
  noteOff(pitch: number): void;
  setPedal?(down: boolean): void;
  schedule(n: ScheduledNote): void;
  click(accent: boolean, atWall: number): void;
  /** Silence everything scheduled but not yet finished (pause, seek, speed change, wait). Player notes keep ringing. */
  cancelScheduled(): void;
  stopAll(): void;
}

export function createWebAudioPort(): EngineAudio {
  const ctx = getCtx();
  void preloadPiano(ctx);
  const player = new Map<number, Voice>();
  const pedalHeld = new Map<number, Voice>();
  const downKeys = new Set<number>();
  // Track the end AudioContext time of the last scheduled note per pitch so consecutive identical notes never collide.
  const schedEnd = new Map<number, { voice: Voice; endTime: number }>();
  let pedalDown = false;
  let bus = ctx.createGain();
  bus.connect(masterNode());

  // audio time of wall time w = w / 1000 + offset. getOutputTimestamp() reports what is leaving the speakers now.
  let offset = ctx.currentTime - performance.now() / 1000;
  const measure = () => {
    const ts = ctx.getOutputTimestamp?.();
    if (ts && ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0) {
      offset = ts.contextTime - ts.performanceTime / 1000;
    } else {
      offset = ctx.currentTime - performance.now() / 1000;
    }
  };
  measure();
  const atTime = (wall: number) => Math.max(ctx.currentTime, wall / 1000 + offset);

  return {
    usable: () => ctx.state === 'running',
    noteOn(pitch, velocity, program = 0) {
      if (ctx.state !== 'running') return;
      const prev = player.get(pitch) ?? pedalHeld.get(pitch);
      if (prev) {
        prev.release(ctx.currentTime, true);
        player.delete(pitch);
        pedalHeld.delete(pitch);
      }
      downKeys.add(pitch);
      const startAt = prev ? ctx.currentTime + RETRIGGER_GAP_SEC : ctx.currentTime;
      player.set(pitch, startVoice(masterNode(), pitch, velocity, startAt, undefined, program));
    },
    noteOff(pitch) {
      downKeys.delete(pitch);
      const v = player.get(pitch);
      if (!v) return;
      player.delete(pitch);
      if (pedalDown) pedalHeld.set(pitch, v);
      else v.release();
    },
    setPedal(down) {
      pedalDown = down;
      if (!down) {
        pedalHeld.forEach((v, p) => {
          if (!downKeys.has(p)) v.release();
        });
        pedalHeld.clear();
      }
    },
    schedule(n) {
      const when = atTime(n.startWall);
      if (n.drum) {
        drumHit(bus, n.pitch, n.velocity, when);
        return;
      }
      const prev = schedEnd.get(n.pitch);
      let startAt = when;
      if (prev && prev.endTime > when - RETRIGGER_GAP_SEC) {
        prev.voice.release(Math.max(ctx.currentTime, when - RETRIGGER_GAP_SEC), true);
        startAt = Math.max(when, ctx.currentTime);
      }
      const dur = Math.max(0.05, n.durMs / 1000);
      const voice = startVoice(bus, n.pitch, n.velocity, startAt, dur, n.program ?? 0);
      schedEnd.set(n.pitch, { voice, endTime: startAt + dur });
    },
    click(accent, atWall) {
      clickAt(accent, atTime(atWall));
    },
    cancelScheduled() {
      schedEnd.clear();
      const old = bus;
      old.gain.cancelScheduledValues(ctx.currentTime);
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.012);
      window.setTimeout(() => old.disconnect(), 250);
      bus = ctx.createGain();
      bus.connect(masterNode());
    },
    stopAll() {
      schedEnd.clear();
      downKeys.clear();
      pedalDown = false;
      player.forEach((v) => v.release());
      player.clear();
      pedalHeld.forEach((v) => v.release());
      pedalHeld.clear();
      const old = bus;
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      window.setTimeout(() => old.disconnect(), 600);
    },
  };
}
