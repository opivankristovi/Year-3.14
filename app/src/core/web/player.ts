/** Player profile: XP, level curve and achievements. Achievements are defined here in code and unlocked into IndexedDB. */
import type { Core, PlayerState, SessionResult } from '../types';
import { db, emitter } from './db';

/** XP needed to go from level n to level n+1. */
export const xpForLevel = (n: number) => 100 + 50 * (n - 1);

export function levelForXp(xp: number): { level: number; xpIntoLevel: number; xpForLevel: number } {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (left >= xpForLevel(level)) {
    left -= xpForLevel(level);
    level++;
  }
  return { level, xpIntoLevel: left, xpForLevel: xpForLevel(level) };
}

interface AchievementDef {
  key: string;
  title: string;
  description: string;
  hidden?: boolean;
}

export const achievementDefs: AchievementDef[] = [
  { key: 'first_song', title: 'First notes', description: 'Finish your first song.' },
  { key: 'ten_songs', title: 'Warmed up', description: 'Finish 10 songs.' },
  { key: 'full_combo', title: 'Unbroken', description: 'Finish a song without missing a single note.' },
  { key: 's_rank', title: 'Top of the class', description: 'Earn an S grade.' },
  { key: 'combo_100', title: 'Hundred in a row', description: 'Reach a combo of 100.' },
  { key: 'perfect_50', title: 'Pinpoint', description: 'Land 50 Perfect hits in a single song.', hidden: true },
  { key: 'both_hands', title: 'Two hands, one tune', description: 'Finish a song with both hands.' },
  { key: 'daily_first', title: 'Daily habit', description: 'Finish a daily challenge.' },
  { key: 'calibrated', title: 'In sync', description: 'Run latency calibration.' },
  { key: 'importer', title: 'Bring your own', description: 'Add a MIDI file of your own.', hidden: true },
];

interface PlayerRec {
  displayName: string | null;
  xp: number;
  completedSongs: number;
}

const ME = 'me';
const changes = emitter<PlayerState>();

/** Set by the online layer: who is signed in right now (null = nobody). XP and level stay local either way. */
let identity: { displayName: string } | null = null;
export function setOnlineIdentity(next: { displayName: string } | null) {
  identity = next;
  void notify();
}

async function rec(): Promise<PlayerRec> {
  const r = (await (await db()).get('player', ME)) as PlayerRec | undefined;
  return r ?? { displayName: null, xp: 0, completedSongs: 0 };
}

export async function getPlayer(): Promise<PlayerState> {
  const [r, unlocked] = await Promise.all([rec(), db().then((d) => d.getAll('achievements'))]);
  const when = new Map(unlocked.map((a) => [a.key, a.unlockedAt]));
  return {
    displayName: identity?.displayName ?? r.displayName,
    xp: r.xp,
    ...levelForXp(r.xp),
    achievements: achievementDefs.map((a) => ({
      key: a.key,
      title: a.title,
      description: a.description,
      hidden: !!a.hidden && !when.has(a.key),
      unlockedAt: when.get(a.key) ?? null,
    })),
    signedIn: identity !== null,
  };
}

async function notify() {
  if (changes.size) changes.emit(await getPlayer());
}

/** Returns true if the achievement was newly unlocked. */
export async function unlockAchievement(key: string): Promise<boolean> {
  const d = await db();
  if (await d.get('achievements', key)) return false;
  await d.put('achievements', { key, unlockedAt: Date.now() });
  await notify();
  return true;
}

const MODE_FACTOR: Record<SessionResult['mode'], number> = { melody: 0.5, rhythm: 1.0, performance: 1.2 };
export const NEW_BEST_XP = 25;
export const FIRST_CLEAR_XP = 50;

/** engine.md: xp = round(score x (0.5 + difficulty / 10) x modeFactor), plus 25 for a new best and 50 for a song's first clear. */
export function xpFor(r: { mode: SessionResult['mode']; score: number; newBest: boolean }, difficulty: number | null, firstClear: boolean): number {
  const base = Math.round(r.score * (0.5 + (difficulty ?? 1) / 10) * MODE_FACTOR[r.mode]);
  return base + (r.newBest ? NEW_BEST_XP : 0) + (firstClear ? FIRST_CLEAR_XP : 0);
}

export interface RunContext {
  difficulty: number | null;
  /** The song had no saved result before this run. */
  firstClear: boolean;
  /** Distinct songs with a completed run, including this one. */
  completedSongs: number;
}

type RunGains = Pick<SessionResult, 'xpGained' | 'levelBefore' | 'levelAfter' | 'achievements' | 'xpProgressBefore' | 'xpProgressAfter'>;

/** Applies a finished run: XP and achievements. Only completed runs of a played hand earn anything. */
export async function applyRun(r: Omit<SessionResult, keyof RunGains>, ctx: RunContext): Promise<RunGains> {
  const d = await db();
  const before = await rec();
  const played = r.completed && r.hand !== 'watch';
  const xpGained = played ? xpFor(r, ctx.difficulty, ctx.firstClear) : 0;
  await d.put('player', { ...before, xp: before.xp + xpGained, completedSongs: ctx.completedSongs }, ME);

  const earned: string[] = [];
  const grant = async (key: string, cond: boolean) => {
    if (cond && (await unlockAchievement(key))) earned.push(key);
  };
  await grant('first_song', played);
  await grant('ten_songs', played && ctx.completedSongs >= 10);
  await grant('full_combo', played && r.mode !== 'melody' && r.counts.miss === 0);
  await grant('s_rank', played && r.grade === 'S');
  await grant('combo_100', played && r.maxCombo >= 100);
  await grant('perfect_50', played && r.counts.perfect >= 50);
  await grant('both_hands', played && r.hand === 'both');

  await notify();
  const b = levelForXp(before.xp);
  const a = levelForXp(before.xp + xpGained);
  return {
    xpGained,
    levelBefore: b.level,
    levelAfter: a.level,
    xpProgressBefore: b.xpIntoLevel / b.xpForLevel,
    xpProgressAfter: a.xpIntoLevel / a.xpForLevel,
    achievements: earned,
  };
}

export const playerApi: Core['player'] = {
  get: getPlayer,
  subscribe(listener) {
    const off = changes.subscribe(listener);
    void getPlayer().then(listener);
    return off;
  },
};
