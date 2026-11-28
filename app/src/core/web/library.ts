/** Song library: catalogue seed, imports, folders, parts, progress and bookmarks. */
import type {
  Bookmark,
  Core,
  Grade,
  Hand,
  LibraryQuery,
  Mode,
  ProgressEntry,
  ScannedFolder,
  SongGroup,
  SongPart,
  SongSource,
  SongSummary,
} from '../types';
import { CATALOGUE_VERSION, catalogue, catalogueGroups, pieceDurationMs, type CatPiece } from './catalogue';
import { difficultyOf } from './chart';
import { db, sha256Hex, type FolderRec, type MetaRec, type PartRec, type SongRec } from './db';
import { invalidateNotes, loadNotes, pieceNotes, pieceParts } from './notes';
import { MAX_FILE_BYTES, parseMidi } from './midiimport';
import { isMusicXmlFilename, parseMusicXmlBuffer } from './musicxml';
import { platform } from '../platform';
import { norm, scanDesktopFolder, openFileByPath, type DesktopStore, type ImportOpts, type ImportOutcome } from './desktopLibrary';
import { unlockAchievement } from './player';

const defaultMeta = (songId: string): MetaRec => ({ songId, rating: null, hidden: false, playCount: 0, lastPlayedAt: null });
const toPartRec = (songId: string, p: SongPart): PartRec => ({ ...p, songId, defaultHand: p.hand });

/* ------------------------------------------------------------------ seed */

let seeded: Promise<void> | null = null;

/** Writes the catalogue into IndexedDB on first run and whenever CATALOGUE_VERSION changes. User edits to parts survive otherwise. */
export function ready(): Promise<void> {
  seeded ??= (async () => {
    const d = await db();
    const stored = (await d.get('settings', 'catalogueVersion')) as number | undefined;
    if (stored === CATALOGUE_VERSION && (await d.count('songs', undefined)) > 0) return;
    const tx = d.transaction(['songs', 'parts', 'meta', 'settings'], 'readwrite');
    for (const p of catalogue) {
      const parts = pieceParts(p);
      await tx.objectStore('songs').put(seedRec(p, parts));
      for (const part of parts) await tx.objectStore('parts').put(toPartRec(p.id, part));
      if (!(await tx.objectStore('meta').get(p.id))) await tx.objectStore('meta').put(defaultMeta(p.id));
    }
    await tx.objectStore('settings').put(CATALOGUE_VERSION, 'catalogueVersion');
    await tx.done;
  })();
  return seeded;
}

function seedRec(p: CatPiece, parts: SongPart[]): SongRec {
  return {
    id: p.id,
    source: 'built_in',
    groupId: p.groupId,
    title: p.title,
    composer: p.composer,
    arranger: p.arranger,
    tags: p.tags,
    durationMs: pieceDurationMs(p),
    noteCount: p.notes.length,
    difficulty: difficultyOf(parts, pieceNotes(p)),
    parseError: null,
    bpm: p.bpm,
    beatsPerBar: p.beatsPerBar,
    addedAt: 0,
  };
}

/* ------------------------------------------------------------------ summaries & queries */

const gradeRank: Record<Grade, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 };

async function summaries(): Promise<SongSummary[]> {
  await ready();
  const d = await db();
  const [songs, metas, progress] = await Promise.all([
    d.getAll('songs'),
    d.getAll('meta'),
    d.getAll('progress'),
  ]);
  const meta = new Map(metas.map((m) => [m.songId, m]));
  const best = new Map<string, { score: number; grade: Grade | null }>();
  for (const p of progress) {
    const cur = best.get(p.songId);
    if (!cur || p.bestScore > cur.score) best.set(p.songId, { score: p.bestScore, grade: p.bestGrade });
    else if (p.bestScore === cur.score && p.bestGrade && (!cur.grade || gradeRank[p.bestGrade] > gradeRank[cur.grade]))
      cur.grade = p.bestGrade;
  }
  return songs.map((s) => {
    const m = meta.get(s.id) ?? defaultMeta(s.id);
    const b = best.get(s.id);
    return {
      id: s.id,
      source: s.source,
      groupId: s.groupId,
      title: s.title,
      composer: s.composer,
      arranger: s.arranger,
      tags: s.tags,
      durationMs: s.durationMs,
      noteCount: s.noteCount,
      difficulty: s.difficulty,
      hidden: m.hidden,
      parseError: s.parseError,
      rating: m.rating,
      playCount: m.playCount,
      lastPlayedAt: m.lastPlayedAt,
      bestScore: b?.score ?? null,
      bestGrade: b?.grade ?? null,
    };
  });
}

/** Free text plus composer: / arranger: / tag: prefixes. Quoted values are not supported; words are ANDed. */
function matches(s: SongSummary, text: string): boolean {
  const has = (v: string | null, q: string) => (v ?? '').toLowerCase().includes(q);
  for (const raw of text.toLowerCase().split(/\s+/).filter(Boolean)) {
    const m = /^(composer|arranger|tag):(.*)$/.exec(raw);
    if (m) {
      const q = m[2]!;
      if (!q) continue;
      const ok =
        m[1] === 'composer' ? has(s.composer, q) : m[1] === 'arranger' ? has(s.arranger, q) : s.tags.some((t) => t.toLowerCase().includes(q));
      if (!ok) return false;
    } else if (!(has(s.title, raw) || has(s.composer, raw) || has(s.arranger, raw) || s.tags.some((t) => t.toLowerCase().includes(raw)))) {
      return false;
    }
  }
  return true;
}

function listSongs(all: SongSummary[], q: LibraryQuery): SongSummary[] {
  let rows = all.filter((s) => (q.includeHidden ? true : !s.hidden));
  if (q.groupId && q.groupId !== 'all') rows = rows.filter((s) => s.groupId === q.groupId);
  if (q.text?.trim()) rows = rows.filter((s) => matches(s, q.text!));
  const dir = q.dir === 'asc' ? 1 : -1;
  const num = (s: SongSummary): number | null => {
    switch (q.sort) {
      case 'points':
        return s.bestScore;
      case 'last_played':
        return s.lastPlayedAt;
      case 'play_count':
        return s.playCount;
      case 'rating':
        return s.rating;
      case 'difficulty':
        return s.difficulty;
      default:
        return null;
    }
  };
  rows.sort((a, b) => {
    if (q.sort === 'title') return dir * a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
    const x = num(a);
    const y = num(b);
    if (x === null && y === null) return a.title.localeCompare(b.title);
    if (x === null) return 1; // songs without a value always sort last
    if (y === null) return -1;
    return dir * (x - y) || a.title.localeCompare(b.title);
  });
  return rows;
}

/* ------------------------------------------------------------------ import */

async function importOne(file: File, o: Omit<ImportOpts, 'source'> & { source: SongSource }): Promise<ImportOutcome> {
  if (file.size > MAX_FILE_BYTES) return { ok: false, id: null, error: 'File is larger than 5 MB' };
  const bytes = await file.arrayBuffer();
  const hash = await sha256Hex(bytes);
  const id = o.id ?? `u:${hash.slice(0, 20)}`;
  const d = await db();
  const base: SongRec = {
    id,
    source: o.source,
    groupId: null,
    title: file.name.replace(/\.(mid|midi|musicxml|xml|mxl)$/i, ''),
    composer: null,
    arranger: null,
    tags: [],
    durationMs: 0,
    noteCount: 0,
    difficulty: null,
    parseError: null,
    bpm: 120,
    beatsPerBar: 4,
    addedAt: Date.now(),
    folderId: o.folderId,
    path: o.path,
    lastModified: file.lastModified,
    size: file.size,
    hash,
  };
  let error: string | null = null;
  let parts: SongPart[] = [];
  let blobBytes: ArrayBuffer = bytes;
  try {
    if (isMusicXmlFilename(file.name)) {
      const mxml = await parseMusicXmlBuffer(bytes, file.name);
      const parsed = mxml.parsed;
      blobBytes = mxml.midiBytes.slice().buffer;
      base.title = parsed.title && parsed.title.length > 1 ? parsed.title : base.title;
      base.durationMs = parsed.durationMs;
      base.noteCount = parsed.noteCount;
      base.bpm = parsed.bpm;
      base.beatsPerBar = parsed.beatsPerBar;
      base.difficulty = difficultyOf(parsed.parts, parsed.notes);
      parts = parsed.parts;
    } else {
      const parsed = parseMidi(bytes);
      base.title = parsed.title && parsed.title.length > 1 ? parsed.title : base.title;
      base.durationMs = parsed.durationMs;
      base.noteCount = parsed.noteCount;
      base.bpm = parsed.bpm;
      base.beatsPerBar = parsed.beatsPerBar;
      base.difficulty = difficultyOf(parsed.parts, parsed.notes);
      parts = parsed.parts;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : 'The file could not be read';
    base.parseError = error;
  }
  const existing = await d.get('songs', id);
  if (existing) base.addedAt = existing.addedAt;
  const tx = d.transaction(['songs', 'parts', 'meta', 'files'], 'readwrite');
  await tx.objectStore('songs').put(base);
  const oldParts = await tx.objectStore('parts').index('bySong').getAllKeys(id);
  for (const k of oldParts) await tx.objectStore('parts').delete(k);
  for (const p of parts) await tx.objectStore('parts').put(toPartRec(id, p));
  if (!(await tx.objectStore('meta').get(id))) await tx.objectStore('meta').put(defaultMeta(id));
  await tx.objectStore('files').put({ songId: id, name: file.name, blob: new Blob([blobBytes], { type: 'audio/midi' }) });
  await tx.done;
  invalidateNotes(id);
  return error ? { ok: false, id, error } : { ok: true, id };
}

export async function importGeneratedMidi(file: File, source: SongSource): Promise<{ songId: string }> {
  await ready();
  const r = await importOne(file, { source });
  if (!r.ok) throw new Error(r.error || 'Could not save song');
  if (!r.id) throw new Error('Could not save song');
  return { songId: r.id };
}

/* ------------------------------------------------------------------ folders */

interface DirHandle {
  kind: 'directory';
  name: string;
  entries(): AsyncIterable<[string, DirHandle | FileHandle]>;
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
}
interface FileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
}

async function* walk(dir: DirHandle, prefix = ''): AsyncGenerator<{ path: string; handle: FileHandle }> {
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'directory') yield* walk(h, `${prefix}${name}/`);
    else if (/\.(midi?|musicxml|xml|mxl)$/i.test(name)) yield { path: `${prefix}${name}`, handle: h };
  }
}

const desktopStore = (): DesktopStore => ({
  getSong: async (id) => (await db()).get('songs', id),
  putSong: async (rec) => void (await (await db()).put('songs', rec)),
  allSongs: async () => (await db()).getAll('songs'),
  removeSong,
  putFolder: async (rec) => void (await (await db()).put('folders', rec)),
  importFile: importOne,
});

async function scanFolder(rec: FolderRec): Promise<{ added: number; updated: number; failed: number }> {
  if (rec.path) return scanDesktopFolder(rec, platform, desktopStore());
  const out = { added: 0, updated: 0, failed: 0 };
  const dir = rec.handle as DirHandle;
  const d = await db();
  try {
    let perm = (await dir.queryPermission?.({ mode: 'read' })) ?? 'granted';
    if (perm !== 'granted') perm = (await dir.requestPermission?.({ mode: 'read' })) ?? 'denied';
    if (perm !== 'granted') throw new Error('Permission to read the folder was not granted');
    const seen = new Set<string>();
    for await (const { path, handle } of walk(dir)) {
      const id = `f:${rec.id}:${path}`;
      seen.add(id);
      const file = await handle.getFile();
      const existing = await d.get('songs', id);
      if (existing && existing.lastModified === file.lastModified) continue;
      const r = await importOne(file, { source: 'folder', folderId: rec.id, path, id });
      if (!r.ok) out.failed++;
      else if (existing) out.updated++;
      else out.added++;
    }
    for (const s of await d.getAll('songs')) if (s.folderId === rec.id && !seen.has(s.id)) await removeSong(s.id);
    await d.put('folders', { ...rec, lastScanAt: Date.now(), missing: false });
  } catch {
    await d.put('folders', { ...rec, missing: true });
  }
  return out;
}

async function removeSong(songId: string) {
  const d = await db();
  const tx = d.transaction(['songs', 'parts', 'meta', 'progress', 'bookmarks', 'files'], 'readwrite');
  await tx.objectStore('songs').delete(songId);
  for (const k of await tx.objectStore('parts').index('bySong').getAllKeys(songId)) await tx.objectStore('parts').delete(k);
  await tx.objectStore('meta').delete(songId);
  for (const k of await tx.objectStore('progress').index('bySong').getAllKeys(songId)) await tx.objectStore('progress').delete(k);
  for (const k of await tx.objectStore('bookmarks').index('bySong').getAllKeys(songId)) await tx.objectStore('bookmarks').delete(k);
  await tx.objectStore('files').delete(songId);
  await tx.done;
  invalidateNotes(songId);
}

async function folderView(r: FolderRec, songs: SongRec[]): Promise<ScannedFolder> {
  return { id: r.id, path: r.path ?? r.name, songCount: songs.filter((s) => s.folderId === r.id).length, lastScanAt: r.lastScanAt, missing: r.missing };
}

/* ------------------------------------------------------------------ the API */

export async function getParts(songId: string): Promise<SongPart[]> {
  await ready();
  const rows = await (await db()).getAllFromIndex('parts', 'bySong', songId);
  return rows
    .sort((a, b) => a.index - b.index)
    .map(({ songId: _s, ...p }) => p); // keeps defaultHand (an extra field the Parts screen reads for "reset")
}

export async function getSongRec(songId: string): Promise<SongRec | undefined> {
  await ready();
  return (await db()).get('songs', songId);
}

export async function recordPlay(songId: string, at: number) {
  const d = await db();
  const m = (await d.get('meta', songId)) ?? defaultMeta(songId);
  await d.put('meta', { ...m, playCount: m.playCount + 1, lastPlayedAt: at });
}

export async function recordProgress(songId: string, mode: Mode, hand: Hand, score: number, grade: Grade): Promise<{ newBest: boolean; previousBest: number | null }> {
  const d = await db();
  const prev = await d.get('progress', [songId, mode, hand]);
  const newBest = !prev || score > prev.bestScore;
  if (newBest) await d.put('progress', { songId, mode, hand, bestScore: score, bestGrade: grade, updatedAt: Date.now() });
  return { newBest, previousBest: prev?.bestScore ?? null };
}

/** Number of distinct songs with a saved best (progress is only written by completed runs). */
export async function completedSongCount(): Promise<number> {
  const rows = await (await db()).getAll('progress');
  return new Set(rows.map((r) => r.songId)).size;
}

export async function hasProgress(songId: string): Promise<boolean> {
  return (await (await db()).countFromIndex('progress', 'bySong', songId)) > 0;
}

/** The library calls that need only the library itself; chartHash, songByChartHash and recentSessions live in chartIndex.ts (they need charts). */
export const libraryApi: Omit<Core['library'], 'chartHash' | 'songByChartHash' | 'recentSessions' | 'songRanges'> = {
  async groups() {
    const all = (await summaries()).filter((s) => !s.hidden);
    const make = (id: string, name: string, tone: SongGroup['tone'], rows: SongSummary[]): SongGroup => {
      const played = rows.filter((r) => r.bestScore !== null);
      return {
        id,
        name,
        tone,
        songCount: rows.length,
        avgBest: played.length ? Math.round(played.reduce((a, r) => a + r.bestScore!, 0) / played.length) : null,
      };
    };
    const groups = [make('all', 'All songs', 'all', all)];
    for (const g of catalogueGroups) groups.push(make(g.id, g.name, g.tone, all.filter((s) => s.groupId === g.id)));
    const mine = all.filter((s) => s.source !== 'built_in');
    if (mine.length) groups.push(make('user', 'Your songs', 'four', mine));
    return groups;
  },

  async list(q) {
    const all = await summaries();
    if (q.groupId === 'user') return listSongs(all.filter((s) => s.source !== 'built_in'), { ...q, groupId: null });
    return listSongs(all, q);
  },

  async get(songId) {
    return (await summaries()).find((s) => s.id === songId) ?? null;
  },

  async importFiles(files) {
    await ready();
    let added = 0;
    const failed: { name: string; error: string }[] = [];
    for (const f of files) {
      if (!/\.(midi?|musicxml|xml|mxl)$/i.test(f.name)) {
        failed.push({ name: f.name, error: 'Only .mid, .midi, .musicxml, .xml, and .mxl files can be added' });
        continue;
      }
      const r = await importOne(f, { source: 'opened_file' });
      if (r.ok) added++;
      else failed.push({ name: f.name, error: r.error });
    }
    if (added) void unlockAchievement('importer');
    return { added, failed };
  },

  async openPath(path) {
    await ready();
    if (!platform.isDesktop) throw new Error('Opening a file by path needs the desktop app.');
    const r = await openFileByPath(path, platform, desktopStore());
    if (r.added) void unlockAchievement('importer');
    return r;
  },

  async folders() {
    const d = await db();
    const [recs, songs] = await Promise.all([d.getAll('folders'), d.getAll('songs')]);
    return Promise.all(recs.map((r) => folderView(r, songs)));
  },

  async addFolder() {
    if (platform.isDesktop) {
      const picked = await platform.pickFolder();
      if (!picked) return null; // cancelled
      const d = await db();
      const same = (a: string, b: string) => norm(a).toLowerCase() === norm(b).toLowerCase();
      const known = (await d.getAll('folders')).find((r) => r.path && same(r.path, picked.path));
      const rec: FolderRec = known ?? { id: crypto.randomUUID(), name: picked.name, handle: null, path: picked.path, lastScanAt: null, missing: false };
      if (!known) await d.put('folders', rec);
      await scanFolder(rec);
      const fresh = (await d.get('folders', rec.id))!;
      return folderView(fresh, await d.getAll('songs'));
    }
    const pick = (window as unknown as { showDirectoryPicker?: (o?: { mode: 'read' }) => Promise<DirHandle> }).showDirectoryPicker;
    if (!pick) return null; // the UI falls back to a file input
    let handle: DirHandle;
    try {
      handle = await pick.call(window, { mode: 'read' });
    } catch {
      return null; // cancelled
    }
    const d = await db();
    const rec: FolderRec = { id: crypto.randomUUID(), name: handle.name, handle, lastScanAt: null, missing: false };
    await d.put('folders', rec);
    await scanFolder(rec);
    const fresh = (await d.get('folders', rec.id))!;
    return folderView(fresh, await d.getAll('songs'));
  },

  async removeFolder(folderId) {
    const d = await db();
    const rec = await d.get('folders', folderId);
    for (const s of await d.getAll('songs')) if (s.folderId === folderId) await removeSong(s.id);
    await d.delete('folders', folderId);
    if (rec?.path) await platform.forgetFolder(rec.path).catch(() => undefined);
  },

  async rescan() {
    const total = { added: 0, updated: 0, failed: 0 };
    for (const r of await (await db()).getAll('folders')) {
      const o = await scanFolder(r);
      total.added += o.added;
      total.updated += o.updated;
      total.failed += o.failed;
    }
    return total;
  },

  async setMeta(songId, meta) {
    await ready();
    const d = await db();
    const m = (await d.get('meta', songId)) ?? defaultMeta(songId);
    await d.put('meta', {
      ...m,
      rating: meta.rating === undefined ? m.rating : meta.rating,
      hidden: meta.hidden ?? m.hidden,
    });
  },

  async remove(songId) {
    await ready();
    const rec = await (await db()).get('songs', songId);
    if (!rec) return;
    if (rec.source === 'built_in') await libraryApi.setMeta(songId, { hidden: true });
    else await removeSong(songId);
  },

  parts: getParts,

  async partNotes(songId, partIndex) {
    await ready();
    const [rec, notes] = await Promise.all([getSongRec(songId), loadNotes(songId)]);
    if (!rec) throw new Error('That song is not in your library');
    const list = (notes[partIndex] ?? []).map((n) => ({ pitch: n.pitch, startMs: n.startMs, durMs: n.durMs, velocity: n.velocity }));
    return { notes: list, durationMs: rec.durationMs, bpm: rec.bpm, beatsPerBar: rec.beatsPerBar };
  },

  async saveParts(songId, parts) {
    const d = await db();
    const tx = d.transaction('parts', 'readwrite');
    const old = await tx.store.index('bySong').getAll(songId);
    for (const p of parts) {
      const was = old.find((o) => o.index === p.index);
      await tx.store.put({ ...p, songId, defaultHand: was?.defaultHand ?? p.hand });
    }
    await tx.done;
    const rec = await d.get('songs', songId);
    if (rec && !rec.parseError) {
      rec.difficulty = difficultyOf(parts, await loadNotes(songId));
      await d.put('songs', rec);
    }
  },

  async progress(songId) {
    const rows = await (await db()).getAllFromIndex('progress', 'bySong', songId);
    return rows.map(({ songId: _s, ...p }): ProgressEntry => p);
  },

  async session(sessionId) {
    return (await (await db()).get('sessions', sessionId))?.result ?? null;
  },

  async bookmarks(songId) {
    return (await (await db()).getAllFromIndex('bookmarks', 'bySong', songId)).sort((a, b) => a.startMs - b.startMs);
  },

  async saveBookmark(b) {
    const saved: Bookmark = { ...b, id: b.id ?? crypto.randomUUID() };
    await (await db()).put('bookmarks', saved);
    return saved;
  },

  async deleteBookmark(id) {
    await (await db()).delete('bookmarks', id);
  },
};
