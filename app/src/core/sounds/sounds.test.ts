import { describe, expect, it, vi } from 'vitest';
import manifestFile from '../../../public/sounds/manifest.json?raw';
import sourcesFile from '../../../scripts/sounds.sources.json?raw';
import { downloadVerified, fromShellError, sha256Hex, SoundDownloadError } from './download';
import { createGmSounds, GM_SET_ID, type GmStatus } from './gm';
import { fileUrl, findSet, formatMb, parseSoundsManifest, soundsBase, type SoundsManifest } from './manifest';
import { createWebSoundFiles } from './webFiles';
import type { SoundFiles } from '../platform/types';

/** A small synchronous SHA-256 so test manifests can be built inline; the first test checks it against WebCrypto. */
const K: Uint32Array = (() => {
  const primes: number[] = [];
  for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p !== 0)) primes.push(n);
  return Uint32Array.from(primes, (p) => Math.floor((Math.cbrt(p) % 1) * 2 ** 32));
})();
function sha(msg: Uint8Array): string {
  return sha256With(msg, K);
}
function sha256With(msg: Uint8Array, K: Uint32Array): string {
  const H = Uint32Array.from([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const len = msg.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(msg);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor((len * 8) / 2 ** 32));
  dv.setUint32(padded.length - 4, (len * 8) >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < padded.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H as unknown as number[];
    for (let i = 0; i < 64; i++) {
      const t1 = (h! + (rotr(e!, 6) ^ rotr(e!, 11) ^ rotr(e!, 25)) + ((e! & f!) ^ (~e! & g!)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a!, 2) ^ rotr(a!, 13) ^ rotr(a!, 22)) + ((a! & b!) ^ (a! & c!) ^ (b! & c!))) >>> 0;
      h = g; g = f; f = e; e = (d! + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => (H[i] = (H[i]! + v!) >>> 0));
  }
  return Array.from(H, (v) => v.toString(16).padStart(8, '0')).join('');
}
const bytesOf = (n: number, seed = 7) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);

/** A response whose body arrives in `chunk`-sized pieces, so progress and cancel have something to act on. */
function streamed(data: Uint8Array, opts: { chunk?: number; status?: number; type?: string; length?: number | null; onChunk?: (i: number) => void } = {}): Response {
  const chunk = opts.chunk ?? 1000;
  let at = 0;
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= data.length) return c.close();
      opts.onChunk?.(i++);
      c.enqueue(data.slice(at, at + chunk));
      at += chunk;
    },
  });
  const headers: Record<string, string> = { 'content-type': opts.type ?? 'application/octet-stream' };
  if (opts.length !== null) headers['content-length'] = String(opts.length ?? data.length);
  return new Response(body, { status: opts.status ?? 200, headers });
}

const manifestOf = (files: { name: string; data: Uint8Array }[]): SoundsManifest => ({
  schema: 1,
  sets: [
    { id: 'salamander', name: 'Piano', bundled: true },
    {
      id: GM_SET_ID,
      name: 'General MIDI',
      bundled: false,
      bytes: files.reduce((n, f) => n + f.data.length, 0),
      files: files.map((f) => ({ name: f.name, path: `gm/${f.name}`, bytes: f.data.length, sha256: sha(f.data) })),
    },
  ],
});

describe('test helper', () => {
  it('sha agrees with WebCrypto', async () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 1000]) {
      const d = bytesOf(n);
      expect(sha(d)).toBe(await sha256Hex(d));
    }
  });
});

describe('manifest', () => {
  it('the shipped manifest parses, names the grand piano as bundled and General MIDI as a download, and matches sounds.sources.json', () => {
    const m = parseSoundsManifest(JSON.parse(manifestFile));
    expect(m).not.toBeNull();
    expect(findSet(m!, 'salamander')?.bundled).toBe(true);
    const gm = findSet(m!, 'gm')!;
    expect(gm.bundled).toBe(false);
    const pinned = JSON.parse(sourcesFile).sources.fluidr3.members['fluid-soundfont-3.1/FluidR3_GM.sf2'];
    expect(gm.files).toHaveLength(1);
    expect(gm.files![0]!.sha256).toBe(pinned.sha256);
    expect(gm.files![0]!.bytes).toBe(pinned.bytes);
    expect(gm.bytes).toBe(pinned.bytes);
  });

  it('refuses anything that is not a manifest (an HTML fallback page, bad hashes, paths that climb out)', () => {
    expect(parseSoundsManifest(null)).toBeNull();
    expect(parseSoundsManifest('<!doctype html>')).toBeNull();
    expect(parseSoundsManifest({ schema: 2, sets: [] })).toBeNull();
    const file = { name: 'a.sf2', path: 'gm/a.sf2', bytes: 10, sha256: 'a'.repeat(64) };
    const mk = (over: object) => ({ schema: 1, sets: [{ id: 'gm', name: 'x', bundled: false, files: [{ ...file, ...over }] }] });
    expect(parseSoundsManifest(mk({}))).not.toBeNull();
    expect(parseSoundsManifest(mk({ sha256: 'xyz' }))).toBeNull();
    expect(parseSoundsManifest(mk({ sha256: 'A'.repeat(64) }))).toBeNull();
    expect(parseSoundsManifest(mk({ path: '../etc/passwd' }))).toBeNull();
    expect(parseSoundsManifest(mk({ path: '/abs/a.sf2' }))).toBeNull();
    expect(parseSoundsManifest(mk({ name: '../a.sf2' }))).toBeNull();
    expect(parseSoundsManifest(mk({ bytes: 0 }))).toBeNull();
    expect(parseSoundsManifest({ schema: 1, sets: [{ id: 'gm', name: 'x', bundled: false, files: [] }] })).toBeNull();
  });

  it('resolves where files come from: the sound host in production, /sounds in development, nowhere otherwise', () => {
    expect(soundsBase({ VITE_SOUNDS_URL: 'https://sounds.example.com/' })).toBe('https://sounds.example.com');
    expect(soundsBase({ VITE_SOUNDS_URL: 'https://sounds.example.com', DEV: true })).toBe('https://sounds.example.com');
    expect(soundsBase({ DEV: true })).toBe('/sounds');
    expect(soundsBase({ DEV: true }, 'http://localhost:5173')).toBe('http://localhost:5173/sounds');
    expect(soundsBase({})).toBeNull();
    expect(soundsBase({ VITE_SOUNDS_URL: '   ' })).toBeNull();
    expect(soundsBase({ VITE_SOUNDS_URL: 'http://sounds.example.com' })).toBeNull();
    expect(soundsBase({ VITE_SOUNDS_URL: 'http://127.0.0.1:8080/s' })).toBe('http://127.0.0.1:8080/s');
    const f = { name: 'a.sf2', path: 'gm/a.sf2', bytes: 1, sha256: 'a'.repeat(64) };
    expect(fileUrl('https://h.example/', f)).toBe('https://h.example/gm/a.sf2');
  });

  it('shows sizes as a file manager does, never smaller than the real download', () => {
    expect(formatMb(148_398_306)).toBe('142 MB');
    expect(formatMb(1)).toBe('1 MB');
  });
});

describe('downloadVerified', () => {
  const data = bytesOf(20_000);
  const base = { url: 'https://h.example/gm/a.sf2', bytes: data.length, sha256: sha(data) };

  it('returns the bytes and reports progress when size and SHA-256 match', async () => {
    const seen: number[] = [];
    const out = await downloadVerified({ ...base, fetchImpl: async () => streamed(data), onProgress: (n) => seen.push(n) });
    expect(sha(out)).toBe(base.sha256);
    expect(seen.at(-1)).toBe(data.length);
    expect(seen.length).toBeGreaterThan(5);
    expect(await sha256Hex(out)).toBe(base.sha256);
  });

  it('refuses a download whose content does not match its hash (verification failure)', async () => {
    const bad = data.slice();
    bad[5] ^= 1;
    await expect(downloadVerified({ ...base, fetchImpl: async () => streamed(bad) })).rejects.toMatchObject({ code: 'hash' });
  });

  it('refuses too many or too few bytes, and a length the server announces wrongly', async () => {
    const more = new Uint8Array(data.length + 1);
    more.set(data);
    await expect(downloadVerified({ ...base, fetchImpl: async () => streamed(more, { length: null }) })).rejects.toMatchObject({ code: 'size' });
    await expect(downloadVerified({ ...base, fetchImpl: async () => streamed(data.slice(0, 19_000), { length: null }) })).rejects.toMatchObject({ code: 'size' });
    await expect(downloadVerified({ ...base, fetchImpl: async () => streamed(data, { length: 5 }) })).rejects.toMatchObject({ code: 'size' });
  });

  it('does not mistake a single-page host\'s HTML answer, or an error status, for a sound file', async () => {
    await expect(downloadVerified({ ...base, fetchImpl: async () => streamed(data, { type: 'text/html; charset=utf-8' }) })).rejects.toMatchObject({ code: 'http' });
    await expect(downloadVerified({ ...base, fetchImpl: async () => streamed(data, { status: 404 }) })).rejects.toMatchObject({ code: 'http' });
  });

  it('says offline when the network fails, without trying when the browser already knows it is offline', async () => {
    await expect(
      downloadVerified({
        ...base,
        fetchImpl: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    ).rejects.toMatchObject({ code: 'offline' });
    vi.stubGlobal('navigator', { onLine: false });
    try {
      const spy = vi.fn();
      await expect(downloadVerified({ ...base, fetchImpl: spy })).rejects.toMatchObject({ code: 'offline' });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cancels mid-stream: rejects with cancelled and stops reading', async () => {
    const ctl = new AbortController();
    let chunks = 0;
    const fetchImpl = async (_u: unknown, init?: RequestInit) => {
      const r = streamed(data, {
        chunk: 500,
        onChunk: (i) => {
          chunks = i + 1;
          if (i === 3) ctl.abort();
        },
      });
      // A real fetch errors its body stream when the signal aborts.
      init?.signal?.addEventListener('abort', () => undefined);
      return r;
    };
    const failing = async (u: unknown, init?: RequestInit) => {
      const r = await fetchImpl(u, init);
      const reader = r.body!.getReader();
      return new Response(
        new ReadableStream<Uint8Array>({
          async pull(c) {
            if (init?.signal?.aborted) return c.error(new DOMException('aborted', 'AbortError'));
            const { done, value } = await reader.read();
            if (done) c.close();
            else c.enqueue(value);
          },
        }),
        { headers: { 'content-length': String(data.length) } },
      );
    };
    await expect(downloadVerified({ ...base, signal: ctl.signal, fetchImpl: failing as typeof fetch })).rejects.toMatchObject({ code: 'cancelled' });
    expect(chunks).toBeLessThan(40);
    await expect(downloadVerified({ ...base, signal: ctl.signal, fetchImpl: async () => streamed(data) })).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('reads a failure message from the desktop shell', () => {
    expect(fromShellError('hash: the file does not match its SHA-256').code).toBe('hash');
    expect(fromShellError('offline: dns error').code).toBe('offline');
    expect(fromShellError(new Error('boom')).code).toBe('offline');
    const c = new SoundDownloadError('cancelled', 'x');
    expect(fromShellError(c)).toBe(c);
  });
});

/** A Cache Storage stand-in: Map-backed, keyed by URL string. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const api = {
    open: async (name: string) => {
      const m = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, m);
      return {
        match: async (k: string) => m.get(k)?.clone(),
        put: async (k: string, r: Response) => void m.set(k, r.clone()),
        delete: async (k: string) => m.delete(k),
      } as unknown as Cache;
    },
  } as unknown as CacheStorage;
  return { api, size: () => [...stores.values()].reduce((n, m) => n + m.size, 0) };
}

describe('web sound files (Cache Storage)', () => {
  const a = bytesOf(30_000, 1);
  const b = bytesOf(10_000, 2);
  const manifest = manifestOf([
    { name: 'a.sf2', data: a },
    { name: 'b.sf2', data: b },
  ]);
  const make = (routes: Record<string, () => Response>, caches = fakeCaches(), extra: Partial<Parameters<typeof createWebSoundFiles>[0]> = {}) => {
    const files = createWebSoundFiles({
      manifest: async () => manifest,
      caches: () => caches.api,
      fetchImpl: (async (u: string) => (routes[u] ?? (() => new Response('', { status: 404 })))()) as unknown as typeof fetch,
      freeSpace: async () => null,
      ...extra,
    });
    return { files, caches };
  };
  const ok = { 'https://h.example/gm/a.sf2': () => streamed(a), 'https://h.example/gm/b.sf2': () => streamed(b) };

  it('stores a verified set, reports its size and reads it back', async () => {
    const { files } = make(ok);
    expect(await files.stored('gm')).toBeNull();
    const progress: number[] = [];
    await files.download('gm', 'https://h.example', (p) => progress.push(p.done), new AbortController().signal);
    expect(progress.at(-1)).toBe(40_000);
    expect(await files.stored('gm')).toBe(40_000);
    expect(sha(new Uint8Array(await files.read('gm', 'a.sf2')))).toBe(sha(a));
    await files.remove('gm');
    expect(await files.stored('gm')).toBeNull();
    await expect(files.read('gm', 'a.sf2')).rejects.toThrow();
  });

  it('a hash failure on the second file leaves nothing stored, including the first file', async () => {
    const bad = b.slice();
    bad[0] ^= 1;
    const { files, caches } = make({ ...ok, 'https://h.example/gm/b.sf2': () => streamed(bad) });
    await expect(files.download('gm', 'https://h.example', () => undefined, new AbortController().signal)).rejects.toMatchObject({ code: 'hash' });
    expect(caches.size()).toBe(0);
    expect(await files.stored('gm')).toBeNull();
  });

  it('cancel leaves nothing, and the next download starts from zero even if an earlier run left one file behind', async () => {
    const ctl = new AbortController();
    const { files, caches } = make({
      ...ok,
      'https://h.example/gm/b.sf2': () => {
        ctl.abort();
        return streamed(b);
      },
    });
    await expect(files.download('gm', 'https://h.example', () => undefined, ctl.signal)).rejects.toMatchObject({ code: 'cancelled' });
    expect(caches.size()).toBe(0);

    // Simulate a crash that left only the first file: not a complete set, so it is "not downloaded".
    const cache = await caches.api.open('year314-sounds-v1');
    await cache.put(`/__sounds/${sha(a)}`, new Response(a, { headers: { 'content-length': String(a.length) } }));
    expect(await files.stored('gm')).toBeNull();
    const again = make(ok, caches);
    await again.files.download('gm', 'https://h.example', () => undefined, new AbortController().signal);
    expect(await again.files.stored('gm')).toBe(40_000);
  });

  it('refuses early when the browser has too little free storage, and when it has no storage at all', async () => {
    const low = make(ok, fakeCaches(), { freeSpace: async () => 1000 });
    await expect(low.files.download('gm', 'https://h.example', () => undefined, new AbortController().signal)).rejects.toMatchObject({ code: 'space' });
    const none = make(ok, fakeCaches(), { caches: () => null });
    await expect(none.files.download('gm', 'https://h.example', () => undefined, new AbortController().signal)).rejects.toMatchObject({ code: 'space' });
    expect(await none.files.stored('gm')).toBeNull();
  });

  it('knows nothing about sets the manifest lacks or ships inside the app', async () => {
    const { files } = make(ok);
    await expect(files.download('salamander', 'https://h.example', () => undefined, new AbortController().signal)).rejects.toMatchObject({ code: 'unavailable' });
    await expect(files.download('nope', 'https://h.example', () => undefined, new AbortController().signal)).rejects.toMatchObject({ code: 'unavailable' });
  });
});

/** An in-memory SoundFiles whose download behaviour each test scripts. */
function fakeFiles(run: (onProgress: (p: { done: number; total: number }) => void, signal: AbortSignal) => Promise<void>) {
  let stored: number | null = null;
  const calls = { download: 0, remove: 0 };
  const files: SoundFiles = {
    stored: async () => stored,
    download: async (_id, _base, onProgress, signal) => {
      calls.download++;
      await run(onProgress, signal);
      stored = 1000;
    },
    read: async () => new ArrayBuffer(8),
    remove: async () => {
      calls.remove++;
      stored = null;
    },
  };
  return { files, calls, setStored: (n: number | null) => (stored = n) };
}

describe('General MIDI sounds state', () => {
  const m = manifestOf([{ name: 'a.sf2', data: bytesOf(1000) }]);
  const make = (run: Parameters<typeof fakeFiles>[0], base: string | null = 'https://h.example') => {
    const f = fakeFiles(run);
    const gm = createGmSounds({ files: f.files, base: () => base, manifest: async () => m, progressEveryMs: 0 });
    const seen: GmStatus[] = [];
    gm.subscribe((s) => seen.push(s));
    return { gm, seen, ...f };
  };

  it('starts as "checking", then "not downloaded" (and never downloads by itself)', async () => {
    const { gm, calls } = make(async () => undefined);
    expect(gm.status().kind).toBe('checking');
    await gm.refresh();
    expect(gm.status()).toEqual({ kind: 'absent', bytes: 1000 });
    expect(calls.download).toBe(0);
    expect(await gm.loadBank()).toBeNull();
  });

  it('is "unavailable" when the build has no download address, or the manifest has no such set', async () => {
    const none = make(async () => undefined, null);
    await none.gm.refresh();
    expect(none.gm.status().kind).toBe('unavailable');
    expect(await none.gm.download()).toBe('failed');
    expect(none.calls.download).toBe(0);
  });

  it('downloads with progress, then reads as ready and hands out the bank', async () => {
    const { gm, seen } = make(async (onProgress) => {
      onProgress({ done: 400, total: 1000 });
      onProgress({ done: 1000, total: 1000 });
    });
    await gm.refresh();
    expect(await gm.download()).toBe('ready');
    expect(gm.isReady()).toBe(true);
    expect(gm.status()).toEqual({ kind: 'ready', bytes: 1000 });
    expect(seen.some((s) => s.kind === 'downloading' && s.done === 400)).toBe(true);
    expect((await gm.loadBank())!.byteLength).toBe(8);
  });

  it('a failed download (hash mismatch) is cleaned up, reported, and falls back to "not downloaded"', async () => {
    const { gm, calls } = make(async () => {
      throw new SoundDownloadError('hash', 'bad');
    });
    await gm.refresh();
    expect(await gm.download()).toBe('failed');
    const s = gm.status();
    expect(s.kind).toBe('absent');
    expect(s.kind === 'absent' && s.error?.code).toBe('hash');
    expect(calls.remove).toBeGreaterThan(0);
    expect(gm.isReady()).toBe(false);
    expect(await gm.loadBank()).toBeNull(); // so playback keeps using the piano and the built-in synth
  });

  it('offline: says so plainly and can be tried again', async () => {
    let online = false;
    const { gm } = make(async () => {
      if (!online) throw new TypeError('Failed to fetch');
    });
    await gm.refresh();
    expect(await gm.download()).toBe('failed');
    const s = gm.status();
    expect(s.kind === 'absent' && s.error?.code).toBe('offline');
    expect(s.kind === 'absent' && s.error?.message).toMatch(/offline/i);
    online = true;
    expect(await gm.download()).toBe('ready');
  });

  it('cancel stops the download and leaves it "not downloaded" without an error; resuming means starting again', async () => {
    let first = true;
    const { gm, calls } = make(
      (onProgress, signal) =>
        new Promise<void>((resolve, reject) => {
          if (!first) return resolve();
          first = false;
          onProgress({ done: 100, total: 1000 });
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    await gm.refresh();
    const running = gm.download();
    expect(gm.status().kind).toBe('downloading');
    await vi.waitFor(() => expect(calls.download).toBe(1)); // let it get going: cancel must stop a download in flight
    gm.cancel();
    expect(await running).toBe('cancelled');
    expect(gm.status()).toEqual({ kind: 'absent', bytes: 1000 });
    expect(calls.remove).toBeGreaterThan(0);
    expect(await gm.download()).toBe('ready');
    expect(calls.download).toBe(2);
  });

  it('a second request while one is running joins it instead of starting another', async () => {
    let release: (() => void) | undefined;
    const { gm, calls } = make(() => new Promise<void>((r) => (release = r)));
    await gm.refresh();
    const a = gm.download();
    const b = gm.download();
    expect(a).toBe(b);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release!();
    expect(await a).toBe('ready');
    expect(calls.download).toBe(1);
  });

  it('remove frees the set and goes back to "not downloaded"', async () => {
    const { gm } = make(async () => undefined);
    await gm.refresh();
    await gm.download();
    await gm.remove();
    expect(gm.status()).toEqual({ kind: 'absent', bytes: 1000 });
  });

  it('notices files that vanished (browser cleared storage) when the bank is read', async () => {
    const { gm, setStored } = make(async () => undefined);
    await gm.refresh();
    await gm.download();
    setStored(null);
    // The files are gone but the read still "succeeds" in the fake; a real store rejects, so simulate that.
    const f = fakeFiles(async () => undefined);
    f.files.read = async () => {
      throw new Error('gone');
    };
    const gm2 = createGmSounds({ files: f.files, base: () => 'https://h.example', manifest: async () => m });
    await gm2.refresh();
    await gm2.download();
    expect(gm2.isReady()).toBe(true);
    f.setStored(null);
    expect(await gm2.loadBank()).toBeNull();
    await vi.waitFor(() => expect(gm2.status().kind).toBe('absent'));
  });
});
