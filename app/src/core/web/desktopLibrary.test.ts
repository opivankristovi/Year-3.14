import { describe, expect, it } from 'vitest';
import type { PlatformMidiFile } from '../platform';
import type { FolderRec, SongRec } from './db';
import { openFileByPath, relativeTo, scanDesktopFolder, type DesktopStore, type ImportOpts } from './desktopLibrary';
import { sha256Hex } from './db';

const bytesOf = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

/** A fake disk: path -> {content, mtime}. */
class FakeDisk {
  files = new Map<string, { content: string; mtime: number; skipped?: string; unreadable?: boolean }>();
  reads: string[] = [];
  missing = false;
  list = async (_root: string): Promise<PlatformMidiFile[]> => {
    if (this.missing) throw new Error('folder not found');
    return [...this.files].map(([path, f]) => ({ path, name: path.split(/[\\/]/).pop()!, size: f.content.length, mtime: f.mtime, ...(f.skipped ? { skipped: f.skipped } : {}) }));
  };
  readFile = async (path: string) => {
    this.reads.push(path);
    const f = this.files.get(path);
    if (!f || f.unreadable) throw new Error('cannot read');
    return new Uint8Array(bytesOf(f.content)) as Uint8Array<ArrayBuffer>;
  };
}

/** An in-memory song store whose importFile mimics importOne (hash, size, mtime). */
class FakeStore implements DesktopStore {
  songs = new Map<string, SongRec>();
  folder: FolderRec | null = null;
  imports: { name: string; o: ImportOpts }[] = [];
  failNames = new Set<string>();
  getSong = async (id: string) => this.songs.get(id);
  putSong = async (r: SongRec) => void this.songs.set(r.id, r);
  allSongs = async () => [...this.songs.values()];
  removeSong = async (id: string) => void this.songs.delete(id);
  putFolder = async (r: FolderRec) => void (this.folder = r);
  importFile = async (file: File, o: ImportOpts) => {
    this.imports.push({ name: file.name, o });
    const bytes = await file.arrayBuffer();
    const hash = await sha256Hex(bytes);
    const id = o.id ?? `u:${hash.slice(0, 20)}`;
    if (this.failNames.has(file.name)) return { ok: false as const, id, error: 'bad midi' };
    this.songs.set(id, { id, source: o.source, groupId: null, title: file.name, composer: null, arranger: null, tags: [], durationMs: 0, noteCount: 0, difficulty: null, parseError: null, bpm: 120, beatsPerBar: 4, addedAt: 1, folderId: o.folderId, path: o.path, lastModified: file.lastModified, size: file.size, hash });
    return { ok: true as const, id };
  };
}

const ROOT = 'C:\\Songs';
const rec = (): FolderRec => ({ id: 'F1', name: 'Songs', handle: null, path: ROOT, lastScanAt: null, missing: false });

function setup() {
  const disk = new FakeDisk();
  const store = new FakeStore();
  const run = () => scanDesktopFolder(rec(), { listMidiFiles: disk.list, readFile: disk.readFile }, store, () => 1234);
  return { disk, store, run };
}

describe('relativeTo', () => {
  it('strips the root and normalises slashes', () => {
    expect(relativeTo('C:\\Songs', 'C:\\Songs\\rock\\a.mid')).toBe('rock/a.mid');
    expect(relativeTo('C:\\Songs\\', 'c:\\songs\\a.mid')).toBe('a.mid');
    expect(relativeTo('/home/me/Songs', '/home/me/Songs/x/y.mid')).toBe('x/y.mid');
    expect(relativeTo('C:\\Songs', 'D:\\other\\a.mid')).toBe('D:/other/a.mid');
  });
});

describe('scanDesktopFolder', () => {
  it('adds new files with a stable id, size, mtime and hash', async () => {
    const { disk, store, run } = setup();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 100 });
    disk.files.set('C:\\Songs\\rock\\b.mid', { content: 'BBBBBB', mtime: 200 });
    expect(await run()).toEqual({ added: 2, updated: 0, failed: 0 });
    const a = store.songs.get('f:F1:a.mid')!;
    expect(a).toMatchObject({ source: 'folder', folderId: 'F1', path: 'a.mid', lastModified: 100, size: 4 });
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(store.songs.has('f:F1:rock/b.mid')).toBe(true);
    expect(store.folder).toMatchObject({ lastScanAt: 1234, missing: false });
  });

  it('does not read files whose size and mtime are unchanged', async () => {
    const { disk, run } = setup();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 100 });
    await run();
    disk.reads.length = 0;
    expect(await run()).toEqual({ added: 0, updated: 0, failed: 0 });
    expect(disk.reads).toEqual([]);
  });

  it('a touched timestamp with the same bytes is not an update (hash check)', async () => {
    const { disk, store, run } = setup();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 100 });
    await run();
    store.imports.length = 0;
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 999 });
    expect(await run()).toEqual({ added: 0, updated: 0, failed: 0 });
    expect(store.imports).toEqual([]);
    expect(store.songs.get('f:F1:a.mid')!.lastModified).toBe(999); // remembered, so the next scan skips the read
  });

  it('re-imports a file whose content changed, also when only the size changed', async () => {
    const { disk, run } = setup();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 100 });
    await run();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAAA', mtime: 100 });
    expect(await run()).toEqual({ added: 0, updated: 1, failed: 0 });
    disk.files.set('C:\\Songs\\a.mid', { content: 'ZZZZA', mtime: 150 });
    expect(await run()).toEqual({ added: 0, updated: 1, failed: 0 });
  });

  it('removes songs whose file is gone', async () => {
    const { disk, store, run } = setup();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 100 });
    disk.files.set('C:\\Songs\\b.mid', { content: 'BBBB', mtime: 100 });
    await run();
    disk.files.delete('C:\\Songs\\b.mid');
    await run();
    expect([...store.songs.keys()]).toEqual(['f:F1:a.mid']);
  });

  it('counts skipped (too large) and unreadable files as failed, and keeps what was already there', async () => {
    const { disk, store, run } = setup();
    disk.files.set('C:\\Songs\\big.mid', { content: 'BIG', mtime: 1, skipped: 'File is larger than 5 MB' });
    disk.files.set('C:\\Songs\\ok.mid', { content: 'OK', mtime: 1 });
    expect(await run()).toEqual({ added: 1, updated: 0, failed: 1 });
    expect(store.songs.has('f:F1:big.mid')).toBe(false);
    disk.files.set('C:\\Songs\\ok.mid', { content: 'OK2', mtime: 2, unreadable: true });
    expect(await run()).toEqual({ added: 0, updated: 0, failed: 2 });
    expect(store.songs.has('f:F1:ok.mid')).toBe(true);
  });

  it('counts a file the importer rejects as failed', async () => {
    const { disk, store, run } = setup();
    store.failNames.add('bad.mid');
    disk.files.set('C:\\Songs\\bad.mid', { content: 'xx', mtime: 1 });
    expect(await run()).toEqual({ added: 0, updated: 0, failed: 1 });
  });

  it('marks an unlistable folder missing and removes nothing', async () => {
    const { disk, store, run } = setup();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 100 });
    await run();
    disk.missing = true;
    expect(await run()).toEqual({ added: 0, updated: 0, failed: 0 });
    expect(store.folder?.missing).toBe(true);
    expect(store.songs.size).toBe(1);
  });
});

describe('openFileByPath', () => {
  it('imports a new file as an opened file', async () => {
    const disk = new FakeDisk();
    const store = new FakeStore();
    disk.files.set('C:\\Downloads\\tune.mid', { content: 'TUNE', mtime: 1 });
    const r = await openFileByPath('C:\\Downloads\\tune.mid', disk, store);
    expect(r.added).toBe(true);
    expect(store.imports[0]).toMatchObject({ name: 'tune.mid', o: { source: 'opened_file' } });
    expect(store.songs.get(r.songId)?.source).toBe('opened_file');
  });

  it('opening the same file again reuses the song (dedupe by hash)', async () => {
    const disk = new FakeDisk();
    const store = new FakeStore();
    disk.files.set('C:\\Downloads\\tune.mid', { content: 'TUNE', mtime: 1 });
    const first = await openFileByPath('C:\\Downloads\\tune.mid', disk, store);
    disk.files.set('C:\\Elsewhere\\copy-of-tune.mid', { content: 'TUNE', mtime: 9 });
    const second = await openFileByPath('C:\\Elsewhere\\copy-of-tune.mid', disk, store);
    expect(second).toEqual({ songId: first.songId, added: false });
    expect(store.imports).toHaveLength(1);
  });

  it('reuses a song that came from a scanned folder', async () => {
    const disk = new FakeDisk();
    const store = new FakeStore();
    disk.files.set('C:\\Songs\\a.mid', { content: 'AAAA', mtime: 5 });
    await scanDesktopFolder(rec(), { listMidiFiles: disk.list, readFile: disk.readFile }, store);
    const r = await openFileByPath('C:\\Songs\\a.mid', disk, store);
    expect(r).toEqual({ songId: 'f:F1:a.mid', added: false });
  });

  it('throws a readable error when the file is unreadable or not valid MIDI', async () => {
    const disk = new FakeDisk();
    const store = new FakeStore();
    await expect(openFileByPath('C:\\nope.mid', disk, store)).rejects.toThrow('cannot read');
    store.failNames.add('bad.mid');
    disk.files.set('C:\\bad.mid', { content: 'xx', mtime: 1 });
    await expect(openFileByPath('C:\\bad.mid', disk, store)).rejects.toThrow('bad midi');
  });
});
