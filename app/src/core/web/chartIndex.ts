/** Chart-hash helpers that need the library: hash of a song + hand, hash -> local song, and the recent-runs list. */
import type { Core, Hand, RecentRun, SongRanges, SongSummary } from '../types';
import { buildChart, chartHash } from './chart';
import { db, type SessionRec } from './db';
import { playableRanges } from './fold';
import { getParts, libraryApi } from './library';
import { loadNotes } from './notes';

const HANDS: Hand[] = ['both', 'left', 'right'];

export async function chartHashFor(songId: string, hand: Hand): Promise<string | null> {
  try {
    const [parts, notes] = await Promise.all([getParts(songId), loadNotes(songId)]);
    const chart = buildChart(parts, notes, hand);
    if (!chart.playableNotes.length) return null;
    return await chartHash(chart.playableNotes, hand);
  } catch {
    return null; // a missing or unreadable file: the song just has no board
  }
}

let cache: { at: number; map: Map<string, { songId: string; hand: Hand }> } | null = null;
const TTL_MS = 30_000;

/** hash -> song for every song on this device and each hand. Rebuilt at most every 30 s. */
async function index(): Promise<Map<string, { songId: string; hand: Hand }>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.map;
  const songs = await libraryApi.list({ sort: 'title', dir: 'asc', includeHidden: true });
  const map = new Map<string, { songId: string; hand: Hand }>();
  for (const s of songs) {
    if (s.parseError) continue;
    for (const hand of HANDS) {
      const h = await chartHashFor(s.id, hand);
      if (h && !map.has(h)) map.set(h, { songId: s.id, hand });
    }
  }
  cache = { at: Date.now(), map };
  return map;
}

export async function songByChartHash(hash: string): Promise<{ song: SongSummary; hand: Hand } | null> {
  const hit = (await index()).get(hash);
  if (!hit) return null;
  const song = await libraryApi.get(hit.songId);
  return song ? { song, hand: hit.hand } : null;
}

export async function recentSessions(limit: number): Promise<RecentRun[]> {
  const d = await db();
  // Read the rows first, in one go: an IndexedDB cursor dies if anything else is awaited between steps.
  const rows: { songId: string; playedAt: number; result: SessionRec['result'] }[] = [];
  let cur = await d.transaction('sessions').store.index('byPlayedAt').openCursor(null, 'prev');
  while (cur && rows.length < limit) {
    rows.push({ songId: cur.value.songId, playedAt: cur.value.playedAt, result: cur.value.result });
    cur = await cur.continue();
  }
  const titles = new Map<string, string>();
  for (const id of new Set(rows.map((r) => r.songId))) titles.set(id, (await libraryApi.get(id))?.title ?? 'Removed song');
  return rows.map(({ songId, playedAt, result: r }) => ({
    sessionId: r.sessionId,
    songId,
    songTitle: titles.get(songId)!,
    chartHash: r.chartHash,
    playedAt,
    mode: r.mode,
    hand: r.hand,
    speedPct: r.speedPct,
    completed: r.completed,
    score: r.score,
    points: r.points,
    grade: r.grade,
    uploadState: r.uploadState,
  }));
}

/** The pitch range each hand plays, per song (for "Fits my keyboard"). Songs that cannot be read are left out. */
export async function songRanges(songIds: string[]): Promise<Record<string, SongRanges>> {
  const out: Record<string, SongRanges> = {};
  await Promise.all(
    songIds.map(async (id) => {
      try {
        const [parts, notes] = await Promise.all([getParts(id), loadNotes(id)]);
        out[id] = playableRanges(buildChart(parts, notes, 'both'));
      } catch {
        /* unreadable: no range */
      }
    }),
  );
  return out;
}

export const chartIndexApi: Pick<Core['library'], 'chartHash' | 'songByChartHash' | 'recentSessions' | 'songRanges'> = {
  songRanges,
  chartHash: chartHashFor,
  songByChartHash,
  recentSessions,
};
