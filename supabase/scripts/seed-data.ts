/**
 * Development seed data: invented players (no real people) with believable verified runs on the catalogue charts, a few
 * achievements and today's daily challenge. Pure and deterministic: the same call gives the same data, so re-running the seed
 * updates rows instead of piling up new ones. `applySeed` writes it through a small target interface (supabase-js in
 * seed.ts, PGlite in the tests).
 */
import { gradeFor, multiplierFor, CREDIT, WEIGHT, SCORING_VERSION } from '../functions/_shared/scoring.ts';
import type { Grade, Judgment } from '../functions/_shared/types.ts';
import { achievementsFor, levelForXp, xpForRun, type RankedMode } from '../functions/_shared/xp.ts';

export interface CatalogueChart {
  chart_hash: string;
  note_count: number;
  duration_ms: number;
  difficulty: number | null;
  catalogue_title: string;
}

export interface SeedRun {
  clientRunId: string;
  chartHash: string;
  mode: RankedMode;
  score: number;
  points: number;
  accuracy: number;
  grade: Grade;
  maxCombo: number;
  counts: { perfect: number; great: number; good: number; miss: number };
  xpGained: number;
  achievements: string[];
  playedAt: string;
}

export interface SeedPlayer {
  email: string;
  displayName: string;
  country: string;
  xp: number;
  level: number;
  runs: SeedRun[];
  achievements: string[];
}

export interface SeedData {
  players: SeedPlayer[];
  daily: { day: string; chartHash: string; mode: 'performance' };
}

/** Invented handles. Any resemblance to a real account is accidental. */
export const PLAYERS: { name: string; country: string; skill: number }[] = [
  { name: 'NeonKeys', country: 'NL', skill: 0.97 },
  { name: 'ArpeggioAnt', country: 'DE', skill: 0.93 },
  { name: 'Octave_Owl', country: 'GB', skill: 0.9 },
  { name: 'SostenutoSam', country: 'US', skill: 0.86 },
  { name: 'GhostNote', country: 'SE', skill: 0.83 },
  { name: 'TrebleTrouble', country: 'CA', skill: 0.79 },
  { name: 'FortissimoFox', country: 'FR', skill: 0.75 },
  { name: 'LegatoLynx', country: 'JP', skill: 0.7 },
  { name: 'Pedal2Metal', country: 'BR', skill: 0.66 },
  { name: 'BassDropBea', country: 'AU', skill: 0.6 },
  { name: 'StaccatoSnail', country: 'NO', skill: 0.55 },
  { name: 'CadenzaKid', country: 'ES', skill: 0.5 },
];

function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable UUID-shaped id from a seed number (the seed's run ids must not change between runs). */
function uuidFrom(n: number, rnd: () => number = prng(n)): string {
  const hex = (len: number) => Array.from({ length: len }, () => Math.floor(rnd() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`;
}

/** Plays a chart of `notes` notes at `skill`: judgments from skill, combo and points as in engine.md (no holds or wrong notes). */
function simulate(notes: number, skill: number, mode: 'rhythm' | 'performance', rnd: () => number) {
  const counts: Record<Judgment, number> = { perfect: 0, great: 0, good: 0, miss: 0 };
  let combo = 0;
  let maxCombo = 0;
  let points = 0;
  let credit = 0;
  for (let i = 0; i < notes; i++) {
    const r = rnd();
    const missP = (1 - skill) * 0.45;
    const goodP = (1 - skill) * 0.9;
    const greatP = (1 - skill) * 1.6 + 0.04;
    const j: Judgment = r < missP ? 'miss' : r < missP + goodP ? 'good' : r < missP + goodP + greatP ? 'great' : 'perfect';
    counts[j]++;
    points += WEIGHT[j] * multiplierFor(combo);
    credit += CREDIT[j];
    if (j === 'miss') combo = 0;
    else maxCombo = Math.max(maxCombo, ++combo);
  }
  const accuracy = credit / notes;
  const score = Math.max(0, Math.min(100, Math.round(accuracy)));
  return { counts, maxCombo, points, accuracy: Math.round(accuracy * 10) / 10, score, grade: gradeFor(mode, score, counts.miss) };
}

export function buildSeed(catalogue: CatalogueChart[], today: Date = new Date()): SeedData {
  if (catalogue.length === 0) throw new Error('seed: the catalogue is empty; run `npm run gen:catalogue` and load it first');
  const sorted = [...catalogue].sort((a, b) => a.chart_hash.localeCompare(b.chart_hash));
  const day0 = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const dayStr = (offset: number) => new Date(day0 + offset * 86_400_000).toISOString().slice(0, 10);

  const players = PLAYERS.map((p, pi): SeedPlayer => {
    const rnd = prng(1000 + pi);
    const runs: SeedRun[] = [];
    const played = new Set<string>();
    let xp = 0;
    const ach = new Set<string>();
    const bestPerChart = new Map<string, number>();
    const charts = sorted.filter((_, ci) => (ci + pi) % 3 !== 0 || pi < 4); // stronger players have played more of the catalogue
    for (const chart of charts) {
      const attempts = 1 + Math.floor(rnd() * 3);
      for (let a = 0; a < attempts; a++) {
        const mode: RankedMode = rnd() < 0.7 ? 'performance' : 'rhythm';
        const sim = simulate(chart.note_count, Math.min(0.99, p.skill + (rnd() - 0.5) * 0.06), mode, rnd);
        const when = new Date(day0 - (2 + Math.floor(rnd() * 20)) * 86_400_000 + Math.floor(rnd() * 80_000_000));
        const key = `${chart.chart_hash}:${mode}`;
        const ctx = { best_score: bestPerChart.get(key) ?? null, prior_clear: played.has(chart.chart_hash), distinct_charts: played.size - (played.has(chart.chart_hash) ? 1 : 0), is_daily: false };
        const facts = { mode, hand: 'both' as const, score: sim.score, grade: sim.grade, maxCombo: sim.maxCombo, counts: sim.counts };
        const runXp = xpForRun(facts, ctx, chart.difficulty);
        const runAch = achievementsFor(facts, ctx).filter((k) => !ach.has(k));
        const run: SeedRun = {
          clientRunId: uuidFrom(pi * 1000 + runs.length, prng(pi * 7919 + runs.length)),
          chartHash: chart.chart_hash,
          mode,
          score: sim.score,
          points: sim.points,
          accuracy: sim.accuracy,
          grade: sim.grade,
          maxCombo: sim.maxCombo,
          counts: sim.counts,
          xpGained: runXp,
          achievements: runAch,
          playedAt: when.toISOString(),
        };
        runs.push(run);
        xp += runXp;
        bestPerChart.set(key, Math.max(bestPerChart.get(key) ?? 0, sim.score));
        played.add(chart.chart_hash);
        for (const k of runAch) ach.add(k);
      }
    }
    return {
      email: `seed-${p.name.toLowerCase()}@seed.keystrike.invalid`,
      displayName: p.name,
      country: p.country,
      xp,
      level: levelForXp(xp).level,
      runs,
      achievements: [...ach].sort(),
    };
  });

  const daily = sorted[Math.floor(prng(day0 / 86_400_000)() * sorted.length)]!;
  return { players, daily: { day: dayStr(0), chartHash: daily.chart_hash, mode: 'performance' } };
}

/** What `applySeed` needs from a database. Production: supabase-js with the service role. */
export interface SeedTarget {
  /** Creates (or finds) an auth user and returns its id; the profile row is created by the signup trigger. */
  ensureUser(email: string): Promise<string>;
  chartIds(hashes: string[]): Promise<Map<string, string>>;
  setProfile(userId: string, p: { display_name: string; country: string; xp: number; level: number }): Promise<void>;
  upsertRuns(rows: Record<string, unknown>[]): Promise<void>;
  upsertAchievements(rows: { user_id: string; achievement_key: string }[]): Promise<void>;
  upsertDaily(day: string, chartId: string, mode: string): Promise<void>;
}

export async function applySeed(seed: SeedData, target: SeedTarget): Promise<{ players: number; runs: number }> {
  const hashes = [...new Set([seed.daily.chartHash, ...seed.players.flatMap((p) => p.runs.map((r) => r.chartHash))])];
  const ids = await target.chartIds(hashes);
  const chart = (h: string) => {
    const id = ids.get(h);
    if (!id) throw new Error('seed: a catalogue chart is missing in the database; load supabase/seed/catalogue.sql first');
    return id;
  };
  let runs = 0;
  for (const p of seed.players) {
    const userId = await target.ensureUser(p.email);
    await target.setProfile(userId, { display_name: p.displayName, country: p.country, xp: p.xp, level: p.level });
    await target.upsertRuns(
      p.runs.map((r) => ({
        user_id: userId,
        chart_id: chart(r.chartHash),
        client_run_id: r.clientRunId,
        mode: r.mode,
        speed_pct: 100,
        score: r.score,
        points: r.points,
        accuracy_pct: r.accuracy,
        grade: r.grade,
        max_combo: r.maxCombo,
        perfect: r.counts.perfect,
        great: r.counts.great,
        good: r.counts.good,
        miss: r.counts.miss,
        status: 'verified',
        xp_gained: r.xpGained,
        achievements: r.achievements,
        app_version: 'seed',
        scoring_version: SCORING_VERSION,
        played_at: r.playedAt,
      })),
    );
    runs += p.runs.length;
    await target.upsertAchievements(p.achievements.map((k) => ({ user_id: userId, achievement_key: k })));
  }
  await target.upsertDaily(seed.daily.day, chart(seed.daily.chartHash), seed.daily.mode);
  return { players: seed.players.length, runs };
}
