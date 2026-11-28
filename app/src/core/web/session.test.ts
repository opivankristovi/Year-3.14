import { describe, expect, it } from 'vitest';
import type { SessionConfig, SessionEvent } from '../types';
import { catalogueById } from './catalogue';
import { buildChart } from './chart';
import { pieceNotes, pieceParts } from './notes';
import { scoreReplay } from './scoring';
import { createSession, type EngineDeps, type EngineSession, type InputEvent, type PersistOutput } from './session';
import type { EngineAudio, ScheduledNote } from './sessionAudio';

/** A deterministic clock: timers fire in order as time is advanced, 1 ms at a time. */
class FakeClock {
  time = 5000;
  private timers: { fn: () => void; ms: number; next: number; id: number }[] = [];
  private seq = 0;
  now = () => this.time;
  setInterval = (fn: () => void, ms: number) => {
    const id = ++this.seq;
    this.timers.push({ fn, ms, next: this.time + ms, id });
    return id;
  };
  clearInterval = (h: unknown) => {
    this.timers = this.timers.filter((t) => t.id !== h);
  };
  step(ms = 1) {
    this.time += ms;
    for (const t of [...this.timers]) {
      while (this.timers.includes(t) && t.next <= this.time) {
        t.next += t.ms;
        t.fn();
      }
    }
  }
}

class FakeAudio implements EngineAudio {
  scheduled: ScheduledNote[] = [];
  clicks: { accent: boolean; at: number }[] = [];
  usable = () => true;
  noteOn = () => {};
  noteOff = () => {};
  schedule = (n: ScheduledNote) => void this.scheduled.push(n);
  click = (accent: boolean, at: number) => void this.clicks.push({ accent, at });
  cancelScheduled = () => {};
  stopAll = () => {};
}

const noSave = async (): Promise<PersistOutput> => ({ newBest: false, previousBest: null, xpGained: 0, levelBefore: 1, levelAfter: 1, achievements: [] });

function make(cfg: Partial<SessionConfig>, opts: { offset?: number; metronome?: boolean } = {}) {
  const piece = catalogueById.get('ks-ode')!;
  const full: SessionConfig = { songId: 'ks-ode', mode: 'rhythm', hand: 'both', speedPct: 100, ...cfg };
  const chart = buildChart(pieceParts(piece), pieceNotes(piece), full.hand);
  const clock = new FakeClock();
  const audio = new FakeAudio();
  const listeners = new Set<(e: InputEvent) => void>();
  const deps: EngineDeps = {
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    audio,
    onInput: (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    persist: noSave,
  };
  const session = createSession(
    {
      sessionId: 's1',
      cfg: full,
      title: piece.title,
      durationMs: Math.round(piece.bars * piece.beatsPerBar * (60000 / piece.bpm)),
      bpm: piece.bpm,
      beatsPerBar: piece.beatsPerBar,
      chart,
      chartHash: 'hash',
      latencyOffsetMs: opts.offset ?? 0,
      metronome: opts.metronome ?? false,
    },
    deps,
  );
  const events: SessionEvent[] = [];
  session.subscribe((e) => events.push(e));
  return { session, clock, audio, chart, events, emitMidi: (e: InputEvent) => listeners.forEach((l) => l(e)) };
}

type Harness = ReturnType<typeof make>;

/** Small seeded generator so the "player" is reproducible. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Plays the chart with jitter, dropped notes, wrong notes and early releases, then runs to the end. */
function playScripted(h: Harness, jitter: number, seed: number, midi = false) {
  const { session, clock } = h;
  const rand = rng(seed);
  const actions: { at: number; run: () => void }[] = [];
  const press = (p: number) => (midi ? h.emitMidi({ pitch: p, velocity: 90, down: true, t: clock.time }) : session.noteOn(p, 90));
  const lift = (p: number) => (midi ? h.emitMidi({ pitch: p, velocity: 0, down: false, t: clock.time }) : session.noteOff(p));
  for (const n of session.scoringNotes()) {
    if (rand() < 0.06) continue; // never played
    const at = n.startMs + (rand() * 2 - 1) * jitter;
    actions.push({ at, run: () => press(n.pitch) });
    const hold = rand() < 0.3 ? 0.5 : 0.9;
    actions.push({ at: at + Math.max(40, n.durMs * hold), run: () => lift(n.pitch) });
    if (rand() < 0.05) actions.push({ at: at + 7, run: () => press(n.pitch + 1) }); // a wrong note
  }
  actions.sort((a, b) => a.at - b.at);
  session.start();
  let i = 0;
  let guard = 0;
  while (session.state() !== 'ended' && guard++ < 200000) {
    clock.step(1);
    const t = session.now();
    while (i < actions.length && actions[i]!.at <= t) actions[i++]!.run();
  }
  return session.end(true);
}

function expectSameAsReplay(h: Harness, result: Awaited<ReturnType<EngineSession['end']>>) {
  const replay = scoreReplay({ playable: h.session.scoringNotes() }, h.session.replayLog());
  expect(result.score).toBe(replay.score);
  expect(result.points).toBe(replay.points);
  expect(result.accuracy).toBe(replay.accuracy);
  expect(result.grade).toBe(replay.grade);
  expect(result.maxCombo).toBe(replay.maxCombo);
  expect(result.counts).toEqual(replay.counts);
  expect(result.wrongNotes).toBe(replay.wrongNotes);
}

describe('determinism: the live result equals scoreReplay on the session own log', () => {
  it.each([
    ['rhythm', 100, 0, 1],
    ['rhythm', 100, 0, 2],
    ['performance', 100, 0, 3],
    ['performance', 100, 25, 4],
    ['rhythm', 75, 0, 5],
    ['performance', 50, 12, 6],
    ['rhythm', 150, 0, 7],
  ] as const)('%s at %d%% speed, latency %d ms (seed %d)', async (mode, speed, offset, seed) => {
    const h = make({ mode, speedPct: speed }, { offset });
    const result = await playScripted(h, 90, seed);
    expect(result.completed).toBe(true);
    expect(result.counts.miss).toBeGreaterThan(0);
    expect(result.counts.perfect + result.counts.great + result.counts.good).toBeGreaterThan(20);
    expectSameAsReplay(h, result);
  });

  it('also holds for MIDI-timestamped input', async () => {
    const h = make({ mode: 'performance' });
    expectSameAsReplay(h, await playScripted(h, 80, 11, true));
  });

  it('holds across a seek', async () => {
    const h = make({ mode: 'rhythm' });
    h.session.start();
    const notes = h.session.scoringNotes();
    const rand = rng(9);
    let guard = 0;
    let seeked = false;
    let i = 0;
    while (h.session.state() !== 'ended' && guard++ < 200000) {
      h.clock.step(1);
      const t = h.session.now();
      if (!seeked && t > 9000) {
        seeked = true;
        h.session.seek(4000);
        i = notes.findIndex((n) => n.startMs >= 4000);
      }
      while (i < notes.length && notes[i]!.startMs + (rand() * 60 - 30) <= t) h.session.noteOn(notes[i++]!.pitch, 90);
    }
    const result = await h.session.end(true);
    expect(result.ranked).toBe(false); // a seek makes the run unranked
    expectSameAsReplay(h, result);
  });

  it('holds when the speed changes mid-run', async () => {
    const h = make({ mode: 'rhythm' });
    h.session.start();
    const notes = h.session.scoringNotes();
    let guard = 0;
    let i = 0;
    let changed = false;
    while (h.session.state() !== 'ended' && guard++ < 400000) {
      h.clock.step(1);
      const t = h.session.now();
      if (!changed && t > 5000) {
        changed = true;
        h.session.setSpeed(70);
      }
      while (i < notes.length && notes[i]!.startMs <= t) h.session.noteOn(notes[i++]!.pitch, 90);
    }
    const result = await h.session.end(true);
    expect(result.speedPct).toBe(70);
    expectSameAsReplay(h, result);
  });
});

describe('perfect play', () => {
  it.each(['rhythm', 'performance'] as const)('%s with exact timing scores 100 and S', async (mode) => {
    const h = make({ mode });
    h.session.start();
    const notes = h.chart.playableNotes;
    let i = 0;
    const offs = notes.map((n) => ({ t: n.startMs + n.durMs * 0.95, p: n.pitch })).sort((a, b) => a.t - b.t);
    let o = 0;
    while (h.session.state() !== 'ended') {
      h.clock.step(1);
      const t = h.session.now();
      while (i < notes.length && notes[i]!.startMs <= t) h.session.noteOn(notes[i++]!.pitch, 90);
      while (o < offs.length && offs[o]!.t <= t) h.session.noteOff(offs[o++]!.p);
    }
    const r = await h.session.end(true);
    expect(r).toMatchObject({ score: 100, grade: 'S', accuracy: 100, ranked: true, completed: true });
    expect(r.counts.miss).toBe(0);
    expect(r.maxCombo).toBe(new Set(notes.map((n) => Math.round(n.startMs / 10))).size); // chords count once
  });
});

describe('Practice', () => {
  it('stops at each chord, resumes when it is played, and completes', async () => {
    const h = make({ mode: 'melody', hand: 'right' });
    h.session.start();
    let guard = 0;
    let waits = 0;
    let pending: number[] = [];
    h.session.subscribe((e) => {
      if (e.type === 'waiting') {
        waits++;
        pending = e.pitches;
      }
    });
    while (h.session.state() !== 'ended' && guard++ < 400000) {
      h.clock.step(1);
      if (h.session.state() === 'waiting') {
        const frozen = h.session.now();
        for (let k = 0; k < 300; k++) h.clock.step(1); // the player thinks for 300 ms
        expect(h.session.now()).toBe(frozen); // the clock is frozen while waiting
        for (const p of pending) h.session.noteOn(p, 90);
      }
    }
    const r = await h.session.end(true);
    expect(waits).toBeGreaterThan(20);
    expect(r).toMatchObject({ completed: true, score: 100, grade: 'A', wrongNotes: 0, ranked: false });
    expectSameAsReplay(h, r);
  });
});

describe('transport, events and audio', () => {
  it('counts in with three clicks, starts the song clock negative and plays at 0', () => {
    const h = make({ mode: 'rhythm' }, { metronome: false });
    h.session.start();
    expect(h.session.state()).toBe('countdown');
    expect(h.session.now()).toBeLessThanOrEqual(-1800);
    let guard = 0;
    while (h.session.state() === 'countdown' && guard++ < 10000) h.clock.step(1);
    expect(h.session.state()).toBe('playing');
    expect(h.audio.clicks.length).toBe(3);
    expect(h.audio.clicks[0]!.accent).toBe(true);
    expect(h.session.now()).toBeGreaterThanOrEqual(0);
  });

  it('keeps the first note at least 2 s from the start of the count-in', () => {
    const h = make({ mode: 'rhythm' });
    h.session.start();
    expect(h.session.now()).toBeLessThanOrEqual(-2000);
  });

  it('clicks on every beat while playing only when the metronome is on', () => {
    const h = make({ mode: 'rhythm' }, { metronome: true });
    h.session.start();
    for (let i = 0; i < 4200; i++) h.clock.step(1);
    expect(h.audio.clicks.length).toBeGreaterThanOrEqual(3 + 3);
    const off = make({ mode: 'rhythm' });
    off.session.start();
    for (let i = 0; i < 4200; i++) off.clock.step(1);
    expect(off.audio.clicks.length).toBe(3);
  });

  it('pauses and resumes without losing or gaining song time', () => {
    const h = make({ mode: 'rhythm' });
    h.session.start();
    for (let i = 0; i < 3000; i++) h.clock.step(1);
    h.session.pause();
    const t = h.session.now();
    for (let i = 0; i < 1000; i++) h.clock.step(1);
    expect(h.session.now()).toBe(t);
    h.session.resume();
    for (let i = 0; i < 100; i++) h.clock.step(1);
    expect(h.session.now()).toBeCloseTo(t + 100, 0);
  });

  it('song time follows speed', () => {
    const h = make({ mode: 'rhythm', speedPct: 50 });
    h.session.start();
    const t0 = h.session.now();
    for (let i = 0; i < 1000; i++) h.clock.step(1);
    expect(h.session.now() - t0).toBeCloseTo(500, 0);
  });

  it('schedules background notes within a 100 ms horizon only, and every part in Watch', () => {
    const watch = make({ mode: 'rhythm', hand: 'watch' });
    watch.session.start();
    for (let i = 0; i < 4000; i++) watch.clock.step(1);
    expect(watch.audio.scheduled.length).toBeGreaterThan(3);
    for (const n of watch.audio.scheduled) expect(n.startWall).toBeLessThanOrEqual(watch.clock.time + 100);
    const play = make({ mode: 'rhythm', hand: 'right' }); // the left hand is background
    play.session.start();
    for (let i = 0; i < 4000; i++) play.clock.step(1);
    expect(play.audio.scheduled.length).toBeGreaterThan(0);
    expect(play.audio.scheduled.every((n) => n.pitch < 60)).toBe(true);
  });

  it('a loop wraps; clearing it lets the song go on', async () => {
    const h = make({ mode: 'rhythm', hand: 'right', loop: { startMs: 0, endMs: 2400 } });
    h.session.start();
    let wraps = 0;
    let last = -Infinity;
    for (let i = 0; i < 12000; i++) {
      h.clock.step(1);
      const t = h.session.now();
      if (t < last - 500) wraps++;
      last = t;
      expect(t).toBeLessThanOrEqual(2400);
    }
    expect(wraps).toBeGreaterThanOrEqual(2);
    h.session.setLoop(null);
    for (let i = 0; i < 3000; i++) h.clock.step(1);
    expect(h.session.now()).toBeGreaterThan(2400);
    const r = await h.session.end(false);
    expect(r.completed).toBe(false);
  });

  it('seek moves song time and a paused seek stays paused', () => {
    const h = make({ mode: 'rhythm' });
    h.session.start();
    for (let i = 0; i < 3000; i++) h.clock.step(1);
    h.session.pause();
    h.session.seek(10000);
    expect(h.session.now()).toBe(10000);
    expect(h.session.state()).toBe('paused');
  });

  it('emits judged, wrong, key and state events', () => {
    const h = make({ mode: 'rhythm', hand: 'right' });
    h.session.start();
    const first = h.chart.playableNotes[0]!;
    while (h.session.now() < first.startMs + 50) h.clock.step(1);
    h.session.noteOn(first.pitch, 90);
    h.session.noteOn(first.pitch + 1, 90);
    expect(h.events.find((e) => e.type === 'judged')).toMatchObject({ type: 'judged', judgment: 'great', multiplier: 1 });
    expect(h.events.some((e) => e.type === 'wrong')).toBe(true);
    expect(h.events.filter((e) => e.type === 'key' && e.byPlayer).length).toBe(2);
    expect(h.events.some((e) => e.type === 'state')).toBe(true);
  });

  it('quitting early with no input saves nothing and reports an incomplete run', async () => {
    const h = make({ mode: 'rhythm' });
    h.session.start();
    for (let i = 0; i < 500; i++) h.clock.step(1);
    const r = await h.session.end(false);
    expect(r).toMatchObject({ completed: false, xpGained: 0, newBest: false });
  });

  it('Watch scores nothing', async () => {
    const h = make({ mode: 'rhythm', hand: 'watch' });
    h.session.start();
    let guard = 0;
    while (h.session.state() !== 'ended' && guard++ < 200000) h.clock.step(1);
    const r = await h.session.end(true);
    expect(r).toMatchObject({ hand: 'watch', score: 0, points: 0, ranked: false });
  });
});
