/**
 * Getting the free song packs into the library. Written against small injected pieces (where bytes come from, what is
 * already in the library, how a file is imported) so it is tested without a browser, a network or IndexedDB.
 *
 * Where the bytes come from:
 *  - Desktop: GitHub release assets at `songsBaseUrl()`, fetched by the Rust shell (a browser page cannot read them: the
 *    redirect to GitHub's storage host sends no CORS headers). If GitHub cannot be reached, the copies bundled inside the
 *    app are used, so a pack still installs offline or before the first release exists.
 *  - Browser: only the bundled copies (`/songs/<name>.mid`, built into the web app), same origin, so no CORS and no CSP change.
 */
import type { FreeSong } from './registry';

/** Release assets of the latest GitHub release. `VITE_SONGS_BASE_URL` overrides it. */
export const DEFAULT_SONGS_BASE_URL = 'https://github.com/opivankristovi/Year-3.14/releases/latest/download/';

/** Largest song file taken from anywhere (the importer's own cap is 5 MB; free songs are a few KB). */
export const MAX_SONG_BYTES = 2 * 1024 * 1024;

/** The base address songs are downloaded from: the override if it is https (or http on this machine), else GitHub. Always ends in "/". */
export function songsBaseUrl(raw: string | undefined | null): string {
  const v = (raw ?? '').trim();
  const ok = /^https:\/\/[^/\s]+/i.test(v) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(v);
  if (!v || !ok) return DEFAULT_SONGS_BASE_URL;
  return v.endsWith('/') ? v : `${v}/`;
}

export type PackErrorCode = 'offline' | 'http' | 'unavailable' | 'invalid' | 'cancelled';

export class PackError extends Error {
  constructor(
    readonly code: PackErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PackError';
  }
}

/** Messages a player can read. Shown as they are. */
export const packErrorText: Record<PackErrorCode, string> = {
  offline: 'You seem to be offline. Connect to the internet and try again. The songs already in the app keep working.',
  http: 'The song server did not send the file. It may not be published yet. Try again later.',
  unavailable: 'This version of the app has no address to download these songs from.',
  invalid: 'The download was not a MIDI file and was thrown away.',
  cancelled: 'Download cancelled.',
};

/** Whatever a fetch threw (the shell's `offline: ...` strings, a TypeError from fetch) as a PackError. */
export function toPackError(e: unknown): PackError {
  if (e instanceof PackError) return e;
  if ((e as { name?: string } | null)?.name === 'AbortError') return new PackError('cancelled', packErrorText.cancelled);
  const text = typeof e === 'string' ? e : ((e as { message?: string } | null)?.message ?? '');
  const code = /^(offline|http|unavailable|invalid|cancelled)\b/.exec(text)?.[1] as PackErrorCode | undefined;
  if (code === 'http') {
    // The shell adds the detail after "http: ". A 404 gets its own words.
    return new PackError('http', /\b404\b|not found/i.test(text) ? 'This song is not published yet. Try again after the next release.' : packErrorText.http);
  }
  return new PackError(code ?? 'offline', packErrorText[code ?? 'offline']);
}

/** Standard MIDI files start with "MThd". Also catches a dev server answering a missing file with its HTML page. */
export function looksLikeMidi(bytes: Uint8Array): boolean {
  return bytes.length > 14 && bytes[0] === 0x4d && bytes[1] === 0x54 && bytes[2] === 0x68 && bytes[3] === 0x64;
}

export type SongVia = 'github' | 'bundled';

export interface SongSource {
  via: SongVia;
  fetch(asset: string, signal?: AbortSignal): Promise<Uint8Array>;
}

/** Tries each source in order and returns the first good MIDI file. Throws the first error if none works. */
export async function fetchSong(asset: string, sources: SongSource[], signal?: AbortSignal): Promise<{ bytes: Uint8Array; via: SongVia }> {
  let first: PackError | null = null;
  for (const s of sources) {
    if (signal?.aborted) throw new PackError('cancelled', packErrorText.cancelled);
    try {
      const bytes = await s.fetch(asset, signal);
      if (bytes.length > MAX_SONG_BYTES || !looksLikeMidi(bytes)) throw new PackError('invalid', packErrorText.invalid);
      return { bytes, via: s.via };
    } catch (e) {
      const err = toPackError(e);
      if (err.code === 'cancelled') throw err;
      first ??= err;
    }
  }
  throw first ?? new PackError('unavailable', packErrorText.unavailable);
}

/** The copies shipped inside the app, same origin. */
export function bundledSource(base: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): SongSource {
  return {
    via: 'bundled',
    async fetch(asset, signal) {
      let res: Response;
      try {
        res = await fetchImpl(`${base}${asset}`, { signal });
      } catch (e) {
        throw toPackError(e);
      }
      if (!res.ok) throw new PackError('http', res.status === 404 ? 'This song is not included in this version of the app.' : packErrorText.http);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

/** GitHub (or the override address), fetched by the desktop shell. */
export function remoteSource(base: string, fetchRemote: (base: string, name: string) => Promise<Uint8Array>): SongSource {
  return {
    via: 'github',
    async fetch(asset) {
      try {
        return await fetchRemote(base, asset);
      } catch (e) {
        throw toPackError(e);
      }
    },
  };
}

export interface PackProgress {
  done: number;
  total: number;
  title: string | null;
}

export interface PackFailure {
  id: string;
  title: string;
  message: string;
}

export interface PackResult {
  /** Songs written to the library by this run. */
  added: number;
  /** Songs whose file was already in the library (same SHA-256), left alone. */
  already: number;
  /** Songs that are part of the app itself, so there was nothing to download. */
  included: number;
  /** Of `added`, how many came from the copy inside the app because the download address could not be reached. */
  bundledCopies: number;
  cancelled: boolean;
  failed: PackFailure[];
  /** Library ids of the songs added or already there, in pack order. */
  songIds: string[];
}

export interface InstallDeps {
  sources: SongSource[];
  /** SHA-256 (hex) of every file already in the library. */
  knownHashes(): Promise<Set<string>>;
  sha256(bytes: Uint8Array): Promise<string>;
  importBytes(song: FreeSong, bytes: Uint8Array): Promise<{ songId: string }>;
  /** The library id of a song whose bytes are already stored, when the caller can tell. */
  idForHash?(hash: string): Promise<string | null>;
}

/**
 * Installs songs one by one. A song the app already contains is skipped; a file whose hash is already in the library is
 * not imported again; one failure does not stop the others, except "offline", which stops the run (the rest would fail too).
 */
export async function installSongs(
  songs: FreeSong[],
  deps: InstallDeps,
  opts: { onProgress?: (p: PackProgress) => void; signal?: AbortSignal } = {},
): Promise<PackResult> {
  const result: PackResult = { added: 0, already: 0, included: 0, bundledCopies: 0, cancelled: false, failed: [], songIds: [] };
  const todo = songs.filter((s) => {
    if (s.builtIn) result.included++;
    return !s.builtIn;
  });
  const known = await deps.knownHashes();
  let done = 0;
  const report = (title: string | null) => opts.onProgress?.({ done, total: todo.length, title });
  report(null);
  for (let i = 0; i < todo.length; i++) {
    const song = todo[i]!;
    if (opts.signal?.aborted) {
      result.cancelled = true;
      break;
    }
    report(song.title);
    try {
      const { bytes, via } = await fetchSong(song.asset, deps.sources, opts.signal);
      const hash = await deps.sha256(bytes);
      if (known.has(hash)) {
        result.already++;
        const id = await deps.idForHash?.(hash);
        if (id) result.songIds.push(id);
      } else {
        const { songId } = await deps.importBytes(song, bytes);
        known.add(hash);
        result.added++;
        if (via === 'bundled' && deps.sources.length > 1) result.bundledCopies++;
        result.songIds.push(songId);
      }
    } catch (e) {
      const err = toPackError(e);
      if (err.code === 'cancelled') {
        result.cancelled = true;
        break;
      }
      result.failed.push({ id: song.id, title: song.title, message: err.message });
      if (err.code === 'offline') {
        for (const rest of todo.slice(i + 1)) result.failed.push({ id: rest.id, title: rest.title, message: err.message });
        break;
      }
    }
    done++;
    report(song.title);
  }
  return result;
}
