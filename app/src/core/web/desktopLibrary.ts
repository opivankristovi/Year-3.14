/**
 * The desktop half of the library: scanning a folder by path and opening a single file by path. Written against small
 * injected interfaces (the platform and a song store) so it is tested with fakes; library.ts wires in IndexedDB.
 */
import type { Platform, PlatformMidiFile } from '../platform';
import { sha256Hex, type FolderRec, type SongRec } from './db';

export interface ImportOpts {
  source: 'opened_file' | 'folder';
  folderId?: string;
  path?: string;
  id?: string;
}

export type ImportOutcome = { ok: true; id: string } | { ok: false; id: string | null; error: string };

export interface ScanResult {
  added: number;
  updated: number;
  failed: number;
}

export interface DesktopStore {
  getSong(id: string): Promise<SongRec | undefined>;
  putSong(rec: SongRec): Promise<void>;
  allSongs(): Promise<SongRec[]>;
  removeSong(id: string): Promise<void>;
  putFolder(rec: FolderRec): Promise<void>;
  importFile(file: File, o: ImportOpts): Promise<ImportOutcome>;
}

type Host = Pick<Platform, 'listMidiFiles' | 'readFile'>;

export const norm = (p: string) => p.split('\\').join('/');
export const basename = (p: string) => norm(p).split('/').pop() ?? p;

/** The part of `file` below `root`, with forward slashes (the stable half of a desktop song id). */
export function relativeTo(root: string, file: string): string {
  const r = norm(root).replace(/\/+$/, '');
  const f = norm(file);
  return f.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? f.slice(r.length + 1) : f;
}

/**
 * Rescans one desktop folder. The host lists the files with size and mtime; only files that look new or changed are read.
 * A changed timestamp with an identical hash is not a change. A file that cannot be read this time keeps its old entry;
 * a file that is gone leaves the library. A folder the host cannot list is marked missing (and nothing is removed).
 */
export async function scanDesktopFolder(rec: FolderRec, host: Host, store: DesktopStore, now: () => number = Date.now): Promise<ScanResult> {
  const out: ScanResult = { added: 0, updated: 0, failed: 0 };
  const root = rec.path!;
  let files: PlatformMidiFile[];
  try {
    files = await host.listMidiFiles(root);
  } catch {
    await store.putFolder({ ...rec, missing: true });
    return out;
  }
  const seen = new Set<string>();
  for (const f of files) {
    const id = `f:${rec.id}:${relativeTo(root, f.path)}`;
    seen.add(id);
    if (f.skipped) {
      out.failed++;
      continue;
    }
    const existing = await store.getSong(id);
    if (existing && existing.size === f.size && existing.lastModified === f.mtime) continue;
    try {
      const bytes = await host.readFile(f.path);
      if (existing?.hash && existing.hash === (await sha256Hex(bytes))) {
        await store.putSong({ ...existing, size: f.size, lastModified: f.mtime });
        continue;
      }
      const file = new File([bytes], f.name, { lastModified: f.mtime });
      const r = await store.importFile(file, { source: 'folder', folderId: rec.id, path: relativeTo(root, f.path), id });
      if (!r.ok) out.failed++;
      else if (existing) out.updated++;
      else out.added++;
    } catch {
      out.failed++;
    }
  }
  for (const s of await store.allSongs()) if (s.folderId === rec.id && !seen.has(s.id)) await store.removeSong(s.id);
  await store.putFolder({ ...rec, lastScanAt: now(), missing: false });
  return out;
}

/**
 * Imports one file the OS handed to the app. A song with the same content already in the library (from a folder, an
 * earlier open or an import) is reused, never duplicated. Throws with a readable message when it cannot be read or parsed.
 */
export async function openFileByPath(path: string, host: Pick<Platform, 'readFile'>, store: DesktopStore): Promise<{ songId: string; added: boolean }> {
  const bytes = await host.readFile(path);
  const hash = await sha256Hex(bytes);
  const songs = await store.allSongs();
  const dup = songs.find((s) => s.hash === hash) ?? songs.find((s) => s.id === `u:${hash.slice(0, 20)}`);
  if (dup) return { songId: dup.id, added: false };
  const r = await store.importFile(new File([bytes], basename(path), { type: 'audio/midi' }), { source: 'opened_file' });
  if (!r.ok) throw new Error(r.error);
  return { songId: r.id, added: true };
}
