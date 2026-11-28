/** Builds charts, replay logs and complete submit-run bodies for the handler tests. */
import { chartHash } from '../../functions/_shared/chart-hash.ts';
import { scoreReplay, type ReplayEvent, type ReplayLog, type ScoringNote } from '../../functions/_shared/scoring.ts';
import type { SubmitRunBody } from '../../functions/_shared/schemas.ts';

export interface Note {
  pitch: number;
  startMs: number;
  durMs: number;
}

/** A small deterministic generator, so a failing test fails the same way every time. */
export function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeNotes(count: number, seed = 1): Note[] {
  const rnd = prng(seed);
  return Array.from({ length: count }, (_, i) => ({ pitch: 48 + Math.floor(rnd() * 24), startMs: 2000 + i * 400, durMs: 250 + Math.floor(rnd() * 150) }));
}

export const toScoring = (notes: Note[]): ScoringNote[] =>
  [...notes].sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch).map((n, id) => ({ id, ...n }));

/** The player's input: every note pressed `spread`-ish ms off (uniform, seeded), held for its length. */
export function playLog(notes: Note[], opts: { spread?: number; seed?: number; skip?: (i: number) => boolean; mode?: 'rhythm' | 'performance'; hash: string; hand?: 'left' | 'right' | 'both' }): ReplayLog {
  const rnd = prng(opts.seed ?? 7);
  const spread = opts.spread ?? 40;
  const events: ReplayEvent[] = [];
  toScoring(notes).forEach((n, i) => {
    if (opts.skip?.(i)) return;
    const off = (rnd() * 2 - 1) * spread;
    events.push({ t: Math.round((n.startMs + off) * 10) / 10, pitch: n.pitch, down: true, vel: 80 });
    events.push({ t: Math.round((n.startMs + n.durMs) * 10) / 10, pitch: n.pitch, down: false, vel: 0 });
  });
  events.sort((a, b) => a.t - b.t);
  return { chartHash: opts.hash, mode: opts.mode ?? 'performance', hand: opts.hand ?? 'both', speedPct: 100, latencyOffsetMs: 0, scoringVersion: 1, events, controls: [] };
}

export interface Built {
  body: SubmitRunBody;
  notes: Note[];
  hash: string;
}

/** A complete, valid submission whose claim equals the server's own score (override pieces to break it). */
export async function buildRun(o: { notes?: Note[]; count?: number; spread?: number; seed?: number; skip?: (i: number) => boolean; mode?: 'rhythm' | 'performance'; hand?: 'left' | 'right' | 'both'; playedAt?: string; clientRunId?: string } = {}): Promise<Built> {
  const notes = o.notes ?? makeNotes(o.count ?? 40);
  const hand = o.hand ?? 'both';
  const hash = await chartHash(notes, hand);
  const log = playLog(notes, { ...o, hash });
  const s = scoreReplay({ playable: toScoring(notes) }, log);
  const body: SubmitRunBody = {
    clientRunId: o.clientRunId ?? crypto.randomUUID(),
    chartHash: hash,
    hand,
    mode: o.mode ?? 'performance',
    speedPct: 100,
    appVersion: '0.1.0',
    scoringVersion: 1,
    playedAt: o.playedAt ?? new Date().toISOString(),
    notes,
    log: { ...log, controls: log.controls ?? [] } as SubmitRunBody['log'],
    claimed: { score: s.score, points: s.points, accuracy: s.accuracy, grade: s.grade, maxCombo: s.maxCombo, counts: s.counts },
  };
  return { body, notes, hash };
}

export function post(url: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

export const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });
