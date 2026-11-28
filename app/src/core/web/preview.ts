/** Song preview: the first ~20 s of a song through the synth. One at a time. */
import type { Core } from '../types';
import { drumHit, getCtx, masterNode, startVoice, stopScheduledVoices } from './audio';
import { emitter } from './db';
import { getParts } from './library';
import { loadNotes } from './notes';

const PREVIEW_MS = 20_000;
const changes = emitter<string | null>();

let current: string | null = null;
let bus: GainNode | null = null;
let timer: number | undefined;

function stop() {
  window.clearTimeout(timer);
  stopScheduledVoices();
  if (bus) {
    const c = getCtx();
    bus.gain.cancelScheduledValues(c.currentTime);
    bus.gain.setTargetAtTime(0, c.currentTime, 0.03);
    const old = bus;
    window.setTimeout(() => old.disconnect(), 400);
    bus = null;
  }
  if (current !== null) {
    current = null;
    changes.emit(null);
  }
}

export const previewApi: Core['preview'] = {
  async start(songId) {
    stop();
    const c = getCtx();
    if (c.state !== 'running') await c.resume().catch(() => undefined);
    const [parts, notes] = await Promise.all([getParts(songId), loadNotes(songId)]);
    // Re-check: another preview may have started while the notes loaded.
    stop();
    current = songId;
    bus = c.createGain();
    bus.gain.value = 0.9;
    bus.connect(masterNode());
    const t0 = c.currentTime + 0.08;
    for (const part of parts) {
      if (!part.sounded) continue;
      for (const n of notes[part.index] ?? []) {
        if (n.startMs >= PREVIEW_MS) break;
        const when = t0 + n.startMs / 1000;
        if (part.isDrums) drumHit(bus, n.pitch, n.velocity, when);
        else startVoice(bus, n.pitch, n.velocity, when, Math.min(n.durMs, PREVIEW_MS - n.startMs) / 1000, part.program);
      }
    }
    // Fade the tail out at the end of the window.
    bus.gain.setValueAtTime(0.9, t0 + PREVIEW_MS / 1000 - 1);
    bus.gain.linearRampToValueAtTime(0, t0 + PREVIEW_MS / 1000);
    timer = window.setTimeout(stop, PREVIEW_MS + 200);
    changes.emit(songId);
  },
  stop,
  playing: () => current,
  subscribe(listener) {
    return changes.subscribe(listener);
  },
};
