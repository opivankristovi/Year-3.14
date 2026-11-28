/**
 * The play session (docs/engine.md): song-time clock, count-in, input matching, Practice waiting, Watch playback, audio
 * look-ahead, loop and seek, the replay log, and saving the result.
 *
 * `createSession` takes everything impure as an argument (clock, timers, audio, input, storage) so a test can drive it with a
 * fake clock; `startSession` wires the real ones. Judging and scoring live in scoring.ts and are shared with `scoreReplay`.
 */
import type { Grade, Judgment, PedalSpan, Session, SessionConfig, SessionEvent, SessionInfo, SessionResult, SessionState } from '../types';
import { barLines, buildChart, chartHash, estimateTonic, type BuiltChart } from './chart';
import { foldBuiltChart } from './fold';
import { db, emitter } from './db';
import { devicesApi } from './devices';
import { completedSongCount, getParts, getSongRec, hasProgress, recordPlay, recordProgress } from './library';
import { loadNotes, loadPedals, loadTonic } from './notes';
import { enqueueRun } from './online';
import { shouldQueue } from './outbox';
import { applyRun } from './player';
import {
  Judge,
  SCORING_VERSION,
  effectiveInputTime,
  round1,
  summarize,
  type JudgeEvent,
  type ReplayControl,
  type ReplayEvent,
  type ReplayLog,
  type ScoringNote,
} from './scoring';
import { createWebAudioPort, type EngineAudio } from './sessionAudio';
import { settingsApi } from './settings';
import { getClient } from './supabase';

export const SWEEP_INTERVAL_MS = 16;
export const SCHEDULER_INTERVAL_MS = 25;
export const SCHEDULER_HORIZON_MS = 100;
/** A press this much (real ms) later than the sweep could still belong to a note, so Misses trail the clock by this much. */
export const MISS_GRACE_MS = 40;
export const COUNT_IN_BEATS = 3;
export const MIN_LEAD_IN_MS = 2000;
export const END_PAD_MS = 1500;
export const MIN_SPEED = 25;
export const MAX_SPEED = 150;

export interface InputEvent {
  pitch: number;
  velocity: number;
  down: boolean;
  /** performance.now() time of the event. */
  t: number;
}

export interface PersistInput {
  base: Omit<SessionResult, 'newBest' | 'previousBest' | 'xpGained' | 'levelBefore' | 'levelAfter' | 'achievements' | 'xpProgressBefore' | 'xpProgressAfter'>;
  log: ReplayLog;
}
export type PersistOutput = Pick<SessionResult, 'newBest' | 'previousBest' | 'xpGained' | 'levelBefore' | 'levelAfter' | 'achievements' | 'xpProgressBefore' | 'xpProgressAfter'> & { uploadState?: SessionResult['uploadState'] };

export interface EngineDeps {
  /** Wall clock in ms (performance.now). */
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  audio: EngineAudio;
  /** MIDI input; returns the unsubscribe function. */
  onInput(listener: (e: InputEvent) => void): () => void;
  /** Sustain pedal (CC64) stream; returns the unsubscribe function. */
  onPedal?(listener: (e: { down: boolean; t: number }) => void): () => void;
  /** Saves a run and returns what the save changed (best, XP, achievements). */
  persist(run: PersistInput): Promise<PersistOutput>;
}

export interface EngineSetup {
  sessionId: string;
  cfg: SessionConfig;
  title: string;
  durationMs: number;
  bpm: number;
  beatsPerBar: number;
  chart: BuiltChart;
  chartHash: string;
  latencyOffsetMs: number;
  metronome: boolean;
  pedals?: PedalSpan[];
  tonic?: number;
}

/** The Session plus what tests and the server re-scorer need. */
export interface EngineSession extends Session {
  replayLog(): ReplayLog;
  scoringNotes(): ScoringNote[];
}

const clampSpeed = (pct: number) => Math.max(MIN_SPEED, Math.min(MAX_SPEED, Math.round(pct / 5) * 5));

interface AudibleNote {
  id: number;
  pitch: number;
  startMs: number;
  durMs: number;
  velocity: number;
  drum: boolean;
  program: number;
}

export function createSession(setup: EngineSetup, deps: EngineDeps): EngineSession {
  const { cfg, chart } = setup;
  const mode = cfg.mode;
  const watching = cfg.hand === 'watch';
  const beatMs = 60000 / setup.bpm;
  const initialSpeed = clampSpeed(cfg.speedPct);

  const scoring: ScoringNote[] = chart.playableNotes.map((n) => ({ id: n.id, pitch: n.pitch, startMs: n.startMs, durMs: n.durMs }));
  const judge = new Judge(scoring, mode, initialSpeed);
  const playableIds = new Set(chart.playableNotes.map((n) => n.id));
  const audible: AudibleNote[] = chart.notes
    .filter((n) => chart.sound[n.id]!.sounded && (watching || !playableIds.has(n.id)))
    .map((n) => ({
      id: n.id,
      pitch: n.pitch,
      startMs: n.startMs,
      durMs: n.durMs,
      velocity: n.velocity,
      drum: chart.sound[n.id]!.drum,
      program: chart.sound[n.id]!.program,
    }));

  // Program per playable hand/pitch so the player hears the GM instrument configured on S05.
  let defaultPlayerProgram = 0;
  const programByHand = new Map<'left' | 'right', number>();
  const programByPitch = new Map<number, number>();
  for (const n of chart.playableNotes) {
    const s = chart.sound[n.id]!;
    if (!s.drum) {
      if (n.hand !== 'background' && !programByHand.has(n.hand)) programByHand.set(n.hand, s.program);
      if (!programByPitch.has(n.pitch)) programByPitch.set(n.pitch, s.program);
      if (defaultPlayerProgram === 0) defaultPlayerProgram = s.program;
    }
  }
  const playerProgramFor = (pitch: number): number => {
    const exact = programByPitch.get(pitch);
    if (exact !== undefined) return exact;
    if (cfg.hand === 'left' || cfg.hand === 'right') return programByHand.get(cfg.hand) ?? defaultPlayerProgram;
    return pitch < 60 ? (programByHand.get('left') ?? defaultPlayerProgram) : (programByHand.get('right') ?? defaultPlayerProgram);
  };

  const lastEnd = chart.notes.reduce((m, n) => Math.max(m, n.startMs + n.durMs), setup.durationMs);
  const endAt = lastEnd + END_PAD_MS;
  const firstStart = chart.notes.find((n) => n.startMs >= (cfg.startAtMs ?? 0))?.startMs ?? 0;
  const startAt = cfg.startAtMs ?? 0;
  const tStart = Math.min(startAt - COUNT_IN_BEATS * beatMs, firstStart - MIN_LEAD_IN_MS);

  const info: SessionInfo = {
    sessionId: setup.sessionId,
    chartHash: setup.chartHash,
    songTitle: setup.title,
    notes: chart.notes,
    playable: chart.playableNotes.length,
    durationMs: setup.durationMs,
    bpm: setup.bpm,
    barsMs: barLines(setup.durationMs, setup.bpm, setup.beatsPerBar),
    ranked: (mode === 'rhythm' || mode === 'performance') && initialSpeed === 100 && !watching,
    folded: cfg.fold === true,
    pedals: setup.pedals ?? [],
    tonic: setup.tonic ?? estimateTonic(chart.notes),
  };

  const events = emitter<SessionEvent>();
  const log: ReplayEvent[] = [];
  const controls: ReplayControl[] = [];

  let state: SessionState = 'countdown';
  let resumeTo: 'countdown' | 'playing' | 'waiting' = 'countdown';
  let started = false;
  let ticking = false; // the song clock is advancing
  let speed = initialSpeed;
  let assisted = false; // a seek, loop or speed change happened: the run is not ranked
  let loop: { startMs: number; endMs: number } | null = cfg.loop ?? null;
  if (loop) assisted = true;
  let metronome = setup.metronome;
  let anchorSong = tStart;
  let anchorWall = deps.now();
  let sweptTo = -Infinity;
  let pendingStart: number | null = null; // Practice: start of the chord the transport will stop at
  let lastWaiting = '';
  let finished: Promise<SessionResult> | null = null;
  let tickTimer: unknown = null;
  let schedTimer: unknown = null;
  let ai = 0; // next audible note to schedule
  let pi = 0; // next audible note to light on the keyboard
  let nextBeat = 0;
  const active: { pitch: number; end: number }[] = [];

  const emit = (e: SessionEvent) => events.emit(e);
  const emitAll = (list: JudgeEvent[]) => {
    for (const e of list) emit(e);
  };
  const setState = (s: SessionState) => {
    if (state === s) return;
    state = s;
    emit({ type: 'state', state: s });
  };

  /* ------------------------------------------------------------ the clock */

  const songAt = (wall: number) => (ticking ? anchorSong + (Math.max(wall, anchorWall) - anchorWall) * (speed / 100) : anchorSong);
  /** Song time as the UI sees it: never past the Practice stop, the loop end or the end of the song. */
  const position = (wall: number) => {
    let t = songAt(wall);
    if (mode === 'melody' && state === 'playing' && pendingStart !== null && t > pendingStart) t = pendingStart;
    if (loop && t > loop.endMs) t = loop.endMs;
    return Math.min(t, endAt);
  };
  const reanchor = (song: number, wall: number) => {
    anchorSong = song;
    anchorWall = wall;
  };
  const refreshPending = () => {
    pendingStart = mode === 'melody' && !watching ? (judge.pendingChord()?.startMs ?? null) : null;
  };
  const wallOf = (tau: number, w: number, t: number) => w + ((tau - t) * 100) / speed;

  const lowerBound = <T extends { startMs: number }>(arr: T[], ms: number) => {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid]!.startMs < ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  /* ------------------------------------------------------------ audio scheduling and playback keys */

  const releasePlaybackKeys = () => {
    for (const a of active) emit({ type: 'key', pitch: a.pitch, down: false, byPlayer: false });
    active.length = 0;
  };
  const resetSchedulers = (t: number) => {
    deps.audio.cancelScheduled();
    ai = lowerBound(audible, t);
    pi = ai;
    nextBeat = Math.ceil(t / beatMs - 1e-9);
    releasePlaybackKeys();
  };

  const schedTick = () => {
    if (!ticking || state === 'ended' || !deps.audio.usable()) return;
    const w = deps.now();
    const t = songAt(w);
    let horizon = t + (SCHEDULER_HORIZON_MS * speed) / 100;
    if (loop) horizon = Math.min(horizon, loop.endMs);
    if (pendingStart !== null) horizon = Math.min(horizon, pendingStart);
    while (ai < audible.length && audible[ai]!.startMs < horizon) {
      const n = audible[ai++]!;
      if (n.startMs < t - 30) continue;
      deps.audio.schedule({ pitch: n.pitch, velocity: n.velocity, drum: n.drum, program: n.program, startWall: wallOf(n.startMs, w, t), durMs: (n.durMs * 100) / speed });
    }
    while (nextBeat * beatMs < horizon) {
      const k = nextBeat++;
      const tau = k * beatMs;
      if (tau < t - 30 || k < -COUNT_IN_BEATS || (k >= 0 && !metronome)) continue;
      const accent = k < 0 ? k === -COUNT_IN_BEATS : k % setup.beatsPerBar === 0;
      deps.audio.click(accent, wallOf(tau, w, t));
    }
  };

  const playbackKeys = (t: number) => {
    for (let k = active.length - 1; k >= 0; k--) {
      if (active[k]!.end <= t) {
        emit({ type: 'key', pitch: active[k]!.pitch, down: false, byPlayer: false });
        active.splice(k, 1);
      }
    }
    while (pi < audible.length && audible[pi]!.startMs <= t) {
      const n = audible[pi++]!;
      if (n.drum || t - n.startMs > 150) continue;
      // Cleanly close any lingering visual key-down on the same pitch before retriggering.
      for (let k = active.length - 1; k >= 0; k--) {
        if (active[k]!.pitch === n.pitch) {
          emit({ type: 'key', pitch: n.pitch, down: false, byPlayer: false });
          active.splice(k, 1);
        }
      }
      emit({ type: 'key', pitch: n.pitch, down: true, byPlayer: false });
      active.push({ pitch: n.pitch, end: n.startMs + n.durMs });
    }
  };

  /* ------------------------------------------------------------ transport */

  const graceSong = () => (MISS_GRACE_MS * speed) / 100;

  const announceWaiting = () => {
    const pc = judge.pendingChord();
    const key = pc ? pc.pitches.join(',') : '';
    if (pc && key !== lastWaiting) {
      lastWaiting = key;
      emit({ type: 'waiting', pitches: pc.pitches });
    }
  };

  const enterWait = (at: number, w: number) => {
    reanchor(at, w);
    ticking = false;
    lastWaiting = '';
    deps.audio.cancelScheduled();
    releasePlaybackKeys();
    setState('waiting');
    announceWaiting();
  };

  const leaveWait = (w: number) => {
    reanchor(anchorSong, w);
    ticking = true;
    resetSchedulers(anchorSong);
    setState('playing');
  };

  const sweepNow = (t: number) => {
    sweptTo = t - graceSong();
    emitAll(judge.advance(sweptTo));
  };

  /** Move the transport. Re-arms the notes at and after `ms` and records the move for the replay. */
  const doSeek = (ms: number, w: number) => {
    if (!watching && (state === 'playing' || state === 'waiting')) sweepNow(songAt(w));
    const to = Math.max(0, Math.min(endAt, ms));
    if (!watching) {
      judge.seek(to);
      controls.push({ atEvent: log.length, kind: 'seek', toMs: to, sweptTo: sweptTo === -Infinity ? undefined : sweptTo });
    }
    sweptTo = -Infinity;
    reanchor(to, w);
    refreshPending();
    lastWaiting = '';
    if (state === 'waiting') {
      ticking = true;
      setState('playing');
    }
    if (state === 'paused' && resumeTo === 'waiting') resumeTo = 'playing';
    if (state === 'paused') ticking = false;
    resetSchedulers(to);
  };

  const tick = () => {
    if (state === 'ended' || !ticking) return;
    const w = deps.now();
    const t = songAt(w);
    if (state === 'countdown') {
      if (t < 0) return;
      setState('playing');
    }
    if (state !== 'playing') return;
    if (loop && t >= loop.endMs) {
      doSeek(loop.startMs, w);
      return;
    }
    if (pendingStart !== null && t >= pendingStart) {
      enterWait(pendingStart, w);
      return;
    }
    if (t >= endAt) {
      void finish(true);
      return;
    }
    if (!watching) sweepNow(t);
    playbackKeys(t);
  };

  /* ------------------------------------------------------------ input */

  const judgeable = () => !watching && started && (state === 'countdown' || state === 'playing' || state === 'waiting');

  const press = (pitch: number, velocity: number, wall: number) => {
    if (state === 'ended') return;
    deps.audio.noteOn(pitch, velocity, playerProgramFor(pitch));
    emit({ type: 'key', pitch, down: true, byPlayer: true });
    if (!judgeable()) return;
    const raw = round1(songAt(wall));
    log.push({ t: raw, pitch, down: true, vel: velocity });
    const out = judge.press(pitch, effectiveInputTime(raw, setup.latencyOffsetMs, speed));
    emitAll(out.events);
    if (out.kind === 'wrong') emit({ type: 'wrong', pitch });
    if (mode === 'melody') {
      refreshPending();
      if (state === 'waiting') {
        const pc = judge.pendingChord();
        if (!pc || pc.startMs !== anchorSong) leaveWait(deps.now());
        else announceWaiting();
      }
    }
  };

  const release = (pitch: number, wall: number) => {
    if (state === 'ended') return;
    deps.audio.noteOff(pitch);
    emit({ type: 'key', pitch, down: false, byPlayer: true });
    if (!judgeable()) return;
    const raw = round1(songAt(wall));
    log.push({ t: raw, pitch, down: false, vel: 0 });
    emitAll(judge.release(pitch, effectiveInputTime(raw, setup.latencyOffsetMs, speed)));
  };

  const setPedal = (down: boolean) => {
    if (state === 'ended') return;
    deps.audio.setPedal?.(down);
    emit({ type: 'pedal', down });
  };

  const offInput = deps.onInput((e) => (e.down ? press(e.pitch, e.velocity, e.t) : release(e.pitch, e.t)));
  const offPedal = deps.onPedal ? deps.onPedal((e) => setPedal(e.down)) : () => {};

  /* ------------------------------------------------------------ finish */

  const replayLog = (): ReplayLog => ({
    chartHash: setup.chartHash,
    mode,
    hand: cfg.hand,
    speedPct: initialSpeed,
    latencyOffsetMs: setup.latencyOffsetMs,
    scoringVersion: SCORING_VERSION,
    events: log.slice(),
    controls: controls.slice(),
  });

  const finish = (completed: boolean): Promise<SessionResult> => {
    finished ??= (async () => {
      if (tickTimer !== null) deps.clearInterval(tickTimer);
      if (schedTimer !== null) deps.clearInterval(schedTimer);
      tickTimer = schedTimer = null;
      ticking = false;
      offInput();
      offPedal();
      deps.audio.stopAll();
      releasePlaybackKeys();
      setState('ended');

      judge.finalize();
      const sum = watching
        ? { score: 0, accuracy: 0, grade: 'D' as Grade, points: 0, maxCombo: 0, counts: { perfect: 0, great: 0, good: 0, miss: 0 } as Record<Judgment, number>, wrongNotes: 0 }
        : summarize(mode, judge.stats());
      const base: PersistInput['base'] = {
        sessionId: setup.sessionId,
        songId: cfg.songId,
        chartHash: setup.chartHash,
        mode,
        hand: cfg.hand,
        speedPct: speed,
        completed,
        score: sum.score,
        points: sum.points,
        accuracy: sum.accuracy,
        grade: sum.grade,
        maxCombo: sum.maxCombo,
        counts: sum.counts,
        wrongNotes: sum.wrongNotes,
        ranked: info.ranked && completed && !assisted,
        uploadState: 'local',
      };
      // Watch runs are never saved, and neither is an early quit before a single key was played.
      const save = !watching && (completed || log.length > 0);
      const saved: PersistOutput = save
        ? await deps.persist({ base, log: replayLog() })
        : { newBest: false, previousBest: null, xpGained: 0, levelBefore: 1, levelAfter: 1, achievements: [] };
      const result: SessionResult = { ...base, ...saved };
      emit({ type: 'ended', result });
      return result;
    })();
    return finished;
  };

  /* ------------------------------------------------------------ the Session */

  refreshPending();
  resetSchedulers(tStart);

  return {
    info,
    replayLog,
    scoringNotes: () => scoring,
    now() {
      if (state === 'ended') return Math.min(anchorSong, endAt);
      return ticking ? position(deps.now()) : anchorSong;
    },
    state: () => state,
    subscribe: (fn) => events.subscribe(fn),
    start() {
      if (started || state === 'ended') return;
      started = true;
      reanchor(tStart, deps.now());
      ticking = true;
      tickTimer = deps.setInterval(tick, SWEEP_INTERVAL_MS);
      schedTimer = deps.setInterval(schedTick, SCHEDULER_INTERVAL_MS);
      emit({ type: 'state', state: 'countdown' });
    },
    pause() {
      if (!started || (state !== 'playing' && state !== 'waiting' && state !== 'countdown')) return;
      const w = deps.now();
      if (ticking) reanchor(position(w), w);
      ticking = false;
      resumeTo = state;
      deps.audio.cancelScheduled();
      releasePlaybackKeys();
      setState('paused');
    },
    resume() {
      if (state !== 'paused') return;
      const w = deps.now();
      reanchor(anchorSong, w);
      ticking = resumeTo !== 'waiting';
      resetSchedulers(anchorSong);
      setState(resumeTo);
      if (resumeTo === 'waiting') {
        lastWaiting = '';
        announceWaiting();
      }
    },
    seek(ms) {
      if (state === 'ended' || !started) return;
      assisted = true;
      doSeek(ms, deps.now());
    },
    setSpeed(pct) {
      const next = clampSpeed(pct);
      if (next === speed || state === 'ended') return;
      const w = deps.now();
      if (ticking) reanchor(position(w), w);
      speed = next;
      assisted = true;
      judge.setSpeed(next);
      controls.push({ atEvent: log.length, kind: 'speed', pct: next });
      if (ticking) resetSchedulers(anchorSong);
    },
    setLoop(l) {
      loop = l && l.endMs > l.startMs ? { ...l } : null;
      if (loop) assisted = true;
    },
    setMetronome(on) {
      metronome = on;
    },
    noteOn: (pitch, velocity = 90) => press(pitch, velocity, deps.now()),
    noteOff: (pitch) => release(pitch, deps.now()),
    setPedal,
    end: (completed) => finish(completed),
  };
}

/* ------------------------------------------------------------------ the real wiring */

export async function startSession(cfg: SessionConfig): Promise<Session> {
  const song = await getSongRec(cfg.songId);
  if (!song) throw new Error('That song is not in your library');
  if (song.parseError) throw new Error(`This song could not be read: ${song.parseError}`);

  const [parts, rawNotes, pedals, tonic, profile, settings] = await Promise.all([
    getParts(cfg.songId),
    loadNotes(cfg.songId),
    loadPedals(cfg.songId),
    loadTonic(cfg.songId),
    devicesApi.profile(),
    settingsApi.get(),
  ]);
  let chart = buildChart(parts, rawNotes, cfg.hand);
  if (!chart.notes.length) throw new Error('This song has no notes to play with the current part settings');
  // "Fold into my range": octave-shift what the keyboard cannot reach. The hash below is of the folded chart, so it has its own board.
  if (cfg.fold) chart = foldBuiltChart(chart, cfg.hand, profile.lowKey, profile.highKey);
  const hash = await chartHash(chart.playableNotes, cfg.hand);
  const sessionId = crypto.randomUUID();
  const startedAt = Date.now();

  const persist = async ({ base, log }: PersistInput): Promise<PersistOutput> => {
    const firstClear = base.completed && !(await hasProgress(cfg.songId));
    await recordPlay(cfg.songId, startedAt);
    let newBest = false;
    let previousBest: number | null = null;
    if (base.completed) {
      ({ newBest, previousBest } = await recordProgress(cfg.songId, base.mode, base.hand as 'left' | 'right' | 'both', base.score, base.grade));
    }
    const gains = await applyRun({ ...base, newBest, previousBest }, { difficulty: song.difficulty, firstClear, completedSongs: await completedSongCount() });
    // A ranked run is queued for upload (only when this build has an online service; see outbox.ts).
    const queue = shouldQueue(base) && getClient() !== null;
    const result: SessionResult = { ...base, newBest, previousBest, ...gains, uploadState: queue ? 'queued' : base.uploadState };
    await (await db()).put('sessions', { sessionId, songId: cfg.songId, playedAt: startedAt, mode: base.mode, hand: base.hand, result, log });
    if (queue) await enqueueRun({ result, log, playable: chart.playableNotes, playedAt: startedAt });
    return { newBest, previousBest, ...gains, uploadState: result.uploadState };
  };

  return createSession(
    {
      sessionId,
      cfg,
      title: song.title,
      durationMs: song.durationMs,
      bpm: song.bpm,
      beatsPerBar: song.beatsPerBar,
      chart,
      chartHash: hash,
      latencyOffsetMs: profile.latencyOffsetMs,
      metronome: settings.audio.metronome,
      pedals,
      tonic: tonic ?? undefined,
    },
    {
      now: () => performance.now(),
      setInterval: (fn, ms) => window.setInterval(fn, ms),
      clearInterval: (h) => window.clearInterval(h as number),
      audio: createWebAudioPort(),
      onInput: (l) => devicesApi.onInput(l),
      onPedal: devicesApi.onPedal ? (l) => devicesApi.onPedal!(l) : undefined,
      persist,
    },
  );
}
