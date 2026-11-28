import { describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../web/db';
import {
  bundledSource,
  DEFAULT_SONGS_BASE_URL,
  fetchSong,
  installSongs,
  looksLikeMidi,
  MAX_SONG_BYTES,
  PackError,
  remoteSource,
  songsBaseUrl,
  toPackError,
  type InstallDeps,
  type PackProgress,
  type SongSource,
} from './packs';
import { songToMidiBytes } from './midiFile';
import { FREE_SONGS, PACKS, songsOfPack } from './registry';

const bytesOf = (id: string) => songToMidiBytes(FREE_SONGS.find((s) => s.id === id)!);
const html = new TextEncoder().encode('<!doctype html><html><body>Sign in to GitHub</body></html>');

/** A source that serves the real exported files, by asset name. `calls` records what was asked for. */
function serving(via: 'github' | 'bundled', calls: string[] = []): SongSource {
  return {
    via,
    async fetch(asset) {
      calls.push(asset);
      const song = FREE_SONGS.find((s) => s.asset === asset);
      if (!song) throw new PackError('http', 'not found');
      return songToMidiBytes(song);
    },
  };
}
const failing = (via: 'github' | 'bundled', code: PackError['code'], msg: string = code): SongSource => ({
  via,
  fetch: async () => {
    throw new PackError(code, msg);
  },
});

/** An in-memory library: the hashes it holds and the songs imported into it. */
function library(initial: string[] = []) {
  const hashes = new Set(initial);
  const imported: string[] = [];
  const deps = (sources: SongSource[]): InstallDeps => ({
    sources,
    knownHashes: async () => new Set(hashes),
    sha256: (b) => sha256Hex(b as BufferSource),
    importBytes: async (song, bytes) => {
      hashes.add(await sha256Hex(bytes as BufferSource));
      imported.push(song.id);
      return { songId: `lib:${song.id}` };
    },
    idForHash: async () => 'lib:existing',
  });
  return { hashes, imported, deps };
}

describe('pack manifest', () => {
  it('has three packs, each with songs, and every song ships as a MIDI file', () => {
    expect(PACKS.map((p) => p.name)).toEqual(['Warm-ups', 'Classics', 'Arcade-ready']);
    for (const p of PACKS) {
      const songs = songsOfPack(p.id);
      expect(songs.length).toBeGreaterThan(0);
      for (const s of songs) expect(looksLikeMidi(songToMidiBytes(s))).toBe(true);
    }
  });

  it('marks exactly the songs the app already contains as built in', () => {
    const builtIn = FREE_SONGS.filter((s) => s.builtIn).map((s) => s.id);
    expect(builtIn.every((id) => id.startsWith('ks-'))).toBe(true);
    expect(FREE_SONGS.filter((s) => !s.builtIn).every((s) => s.id.startsWith('store-'))).toBe(true);
    expect(builtIn).toHaveLength(8);
  });
});

describe('songsBaseUrl', () => {
  it('defaults to the latest GitHub release and accepts an https override or a local http one', () => {
    expect(DEFAULT_SONGS_BASE_URL).toBe('https://github.com/opivankristovi/Year-3.14/releases/latest/download/');
    expect(songsBaseUrl(undefined)).toBe(DEFAULT_SONGS_BASE_URL);
    expect(songsBaseUrl('  ')).toBe(DEFAULT_SONGS_BASE_URL);
    expect(songsBaseUrl('https://songs.example.com/free')).toBe('https://songs.example.com/free/');
    expect(songsBaseUrl('https://songs.example.com/free/')).toBe('https://songs.example.com/free/');
    expect(songsBaseUrl('http://localhost:5174/songs/')).toBe('http://localhost:5174/songs/');
    expect(songsBaseUrl('http://127.0.0.1:9000')).toBe('http://127.0.0.1:9000/');
  });

  it('ignores an address that is not https (or local http)', () => {
    for (const bad of ['http://songs.example.com/', 'ftp://x/', 'javascript:alert(1)', '/songs/', 'songs.example.com', 'http://localhost.evil.com/']) {
      expect(songsBaseUrl(bad), bad).toBe(DEFAULT_SONGS_BASE_URL);
    }
  });
});

describe('errors', () => {
  it('reads the shell codes and words them for a player', () => {
    expect(toPackError('offline: dns error').code).toBe('offline');
    expect(toPackError(new Error('unavailable: the songs address must be https')).code).toBe('unavailable');
    expect(toPackError('http: not found: this song is not published yet (404)').message).toMatch(/not published yet/);
    expect(toPackError('http: the server answered 500').message).toMatch(/did not send the file/);
    expect(toPackError(new TypeError('Failed to fetch')).code).toBe('offline');
    expect(toPackError({ name: 'AbortError' }).code).toBe('cancelled');
  });

  it('bundledSource maps a missing file, a server error and no network', async () => {
    const ok = bundledSource('/songs/', async () => new Response(bytesOf('ks-ode').slice().buffer as ArrayBuffer));
    expect(looksLikeMidi(await ok.fetch('ode-to-joy.mid'))).toBe(true);
    const missing = bundledSource('/songs/', async () => new Response('nope', { status: 404 }));
    await expect(missing.fetch('x.mid')).rejects.toMatchObject({ code: 'http' });
    const offline = bundledSource('/songs/', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(offline.fetch('x.mid')).rejects.toMatchObject({ code: 'offline' });
  });

  it('remoteSource passes base and name to the shell and words its errors', async () => {
    const shell = vi.fn(async () => bytesOf('ks-ode'));
    await remoteSource('https://example.com/dl/', shell).fetch('ode-to-joy.mid');
    expect(shell).toHaveBeenCalledWith('https://example.com/dl/', 'ode-to-joy.mid');
    const down = remoteSource('https://example.com/dl/', async () => {
      throw 'offline: connection refused';
    });
    await expect(down.fetch('x.mid')).rejects.toMatchObject({ code: 'offline' });
  });
});

describe('fetchSong', () => {
  it('uses the first source that works and says which one it was', async () => {
    const calls: string[] = [];
    const r = await fetchSong('ode-to-joy.mid', [serving('github', calls), serving('bundled', calls)]);
    expect(r.via).toBe('github');
    expect(calls).toEqual(['ode-to-joy.mid']);
  });

  it('falls back to the copy inside the app when GitHub fails, and throws the first error when everything fails', async () => {
    expect((await fetchSong('ode-to-joy.mid', [failing('github', 'http'), serving('bundled')])).via).toBe('bundled');
    await expect(fetchSong('x.mid', [failing('github', 'offline'), failing('bundled', 'http')])).rejects.toMatchObject({ code: 'offline' });
    await expect(fetchSong('x.mid', [])).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('refuses an HTML page and an oversized answer from any source', async () => {
    const page: SongSource = { via: 'github', fetch: async () => html };
    await expect(fetchSong('x.mid', [page])).rejects.toMatchObject({ code: 'invalid' });
    const huge = new Uint8Array(MAX_SONG_BYTES + 1);
    huge.set([0x4d, 0x54, 0x68, 0x64]);
    await expect(fetchSong('x.mid', [{ via: 'github', fetch: async () => huge }])).rejects.toMatchObject({ code: 'invalid' });
    // A bad answer from GitHub still lets the bundled copy win.
    expect((await fetchSong('ode-to-joy.mid', [page, serving('bundled')])).via).toBe('bundled');
  });

  it('stops at once when cancelled', async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(fetchSong('ode-to-joy.mid', [serving('github')], ctl.signal)).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('installSongs', () => {
  const classics = songsOfPack('classics');

  it('imports every song that is not built in and counts the ones the app already has', async () => {
    const lib = library();
    const r = await installSongs(classics, lib.deps([serving('github')]));
    const wantNew = classics.filter((s) => !s.builtIn);
    expect(lib.imported.sort()).toEqual(wantNew.map((s) => s.id).sort());
    expect(r).toMatchObject({ added: wantNew.length, already: 0, included: classics.length - wantNew.length, failed: [], cancelled: false, bundledCopies: 0 });
    expect(r.songIds).toHaveLength(wantNew.length);
  });

  it('does not import a file twice: the same bytes (same SHA-256) are skipped, on a second run and inside one run', async () => {
    const lib = library();
    await installSongs(classics, lib.deps([serving('github')]));
    const before = lib.imported.length;
    const again = await installSongs(classics, lib.deps([serving('github')]));
    expect(lib.imported).toHaveLength(before);
    expect(again.added).toBe(0);
    expect(again.already).toBe(before);
    expect(again.songIds.every((id) => id === 'lib:existing')).toBe(true);

    // The same bytes under two names in one run: the second is recognised.
    const twin = FREE_SONGS.find((s) => s.id === 'store-moonlight')!;
    const lib2 = library();
    const r = await installSongs([twin, { ...twin, id: 'store-moonlight-2' }], lib2.deps([serving('github')]));
    expect(r).toMatchObject({ added: 1, already: 1 });
  });

  it('skips a file the library already holds even when it arrives from the bundled copy', async () => {
    const moon = FREE_SONGS.find((s) => s.id === 'store-moonlight')!;
    const lib = library([await sha256Hex(songToMidiBytes(moon) as BufferSource)]);
    const r = await installSongs([moon], lib.deps([failing('github', 'offline'), serving('bundled')]));
    expect(r).toMatchObject({ added: 0, already: 1, failed: [] });
    expect(lib.imported).toEqual([]);
  });

  it('one failing song does not stop the rest', async () => {
    const lib = library();
    const flaky: SongSource = {
      via: 'github',
      async fetch(asset) {
        if (asset === 'moonlight-sonata-op-27-no-2.mid') throw new PackError('http', 'This song is not published yet.');
        return serving('github').fetch(asset);
      },
    };
    const r = await installSongs(classics, lib.deps([flaky]));
    const wantNew = classics.filter((s) => !s.builtIn);
    expect(r.added).toBe(wantNew.length - 1);
    expect(r.failed).toEqual([{ id: 'store-moonlight', title: 'Moonlight Sonata (Op. 27 No. 2)', message: 'This song is not published yet.' }]);
  });

  it('offline stops the run and lists the songs that were not reached', async () => {
    const lib = library();
    const r = await installSongs(classics, lib.deps([failing('github', 'offline', 'You seem to be offline.')]));
    const wantNew = classics.filter((s) => !s.builtIn);
    expect(r.added).toBe(0);
    expect(r.failed).toHaveLength(wantNew.length);
    expect(new Set(r.failed.map((f) => f.message))).toEqual(new Set(['You seem to be offline.']));
  });

  it('counts songs that came from the bundled copy because GitHub failed, and nothing when there is only one source', async () => {
    const lib = library();
    const r = await installSongs(songsOfPack('arcade'), lib.deps([failing('github', 'http'), serving('bundled')]));
    expect(r.bundledCopies).toBe(r.added);
    expect(r.added).toBeGreaterThan(0);
    const web = await installSongs(songsOfPack('warmups'), library().deps([serving('bundled')]));
    expect(web.bundledCopies).toBe(0);
    expect(web.added).toBeGreaterThan(0);
  });

  it('keeps what was added when the player cancels part-way', async () => {
    const lib = library();
    const ctl = new AbortController();
    const seen: PackProgress[] = [];
    const r = await installSongs(classics, lib.deps([serving('github')]), {
      signal: ctl.signal,
      onProgress: (p) => {
        seen.push(p);
        if (p.done === 1) ctl.abort();
      },
    });
    expect(r.cancelled).toBe(true);
    expect(r.added).toBe(1);
    expect(lib.imported).toHaveLength(1);
  });

  it('reports progress from 0 to the number of downloads', async () => {
    const seen: PackProgress[] = [];
    const r = await installSongs(classics, library().deps([serving('github')]), { onProgress: (p) => seen.push(p) });
    const total = classics.filter((s) => !s.builtIn).length;
    expect(seen[0]).toEqual({ done: 0, total, title: null });
    expect(seen.at(-1)).toMatchObject({ done: total, total });
    expect(seen.map((p) => p.done)).toEqual([...seen.map((p) => p.done)].sort((a, b) => a - b));
    expect(r.added).toBe(total);
  });

  it('a pack made only of built-in songs downloads nothing', async () => {
    const calls: string[] = [];
    const r = await installSongs(FREE_SONGS.filter((s) => s.builtIn).slice(0, 3), library().deps([serving('github', calls)]));
    expect(calls).toEqual([]);
    expect(r).toMatchObject({ added: 0, already: 0, included: 3, failed: [] });
  });
});
