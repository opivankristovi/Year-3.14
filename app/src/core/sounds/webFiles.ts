/**
 * Browser storage for downloaded sound sets: the Cache Storage API, one entry per file keyed by its SHA-256, so an entry
 * can only ever hold content that matched its key. The keys are made-up same-origin paths that are never fetched.
 */
import type { SoundFiles } from '../platform/types';
import { downloadErrorText, downloadVerified, SoundDownloadError, toDownloadError } from './download';
import { fileUrl, findSet, loadSoundsManifest, type SoundFileSpec, type SoundSetSpec, type SoundsManifest } from './manifest';

const CACHE_NAME = 'year314-sounds-v1';

export interface WebSoundFilesDeps {
  manifest(): Promise<SoundsManifest | null>;
  caches(): CacheStorage | null;
  fetchImpl?: typeof fetch;
  /** Free storage in bytes when the browser can say; null when it cannot. */
  freeSpace?(): Promise<number | null>;
}

type DownloadableSet = SoundSetSpec & { files: SoundFileSpec[] };

const keyFor = (f: SoundFileSpec) => `/__sounds/${f.sha256}`;

async function defaultFreeSpace(): Promise<number | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e?.quota != null && e.usage != null ? e.quota - e.usage : null;
  } catch {
    return null;
  }
}

export function createWebSoundFiles(deps?: Partial<WebSoundFilesDeps>): SoundFiles {
  const manifest = deps?.manifest ?? (() => loadSoundsManifest());
  const getCaches = deps?.caches ?? (() => (typeof caches === 'undefined' ? null : caches));
  const freeSpace = deps?.freeSpace ?? defaultFreeSpace;

  async function setOf(id: string): Promise<DownloadableSet> {
    const m = await manifest();
    const set = m && findSet(m, id);
    if (!set || set.bundled || !set.files) throw new SoundDownloadError('unavailable', downloadErrorText.unavailable);
    return set as DownloadableSet;
  }
  async function open(): Promise<Cache> {
    const c = getCaches();
    if (!c) throw new SoundDownloadError('space', 'This browser cannot store downloaded sounds here (a private window, or storage turned off).');
    return c.open(CACHE_NAME);
  }

  const api: SoundFiles = {
    async stored(setId) {
      try {
        const set = await setOf(setId);
        const cache = await open();
        let total = 0;
        for (const f of set.files) {
          const hit = await cache.match(keyFor(f));
          if (!hit || Number(hit.headers.get('content-length')) !== f.bytes) return null;
          total += f.bytes;
        }
        return total;
      } catch {
        return null;
      }
    },

    async download(setId, base, onProgress, signal) {
      const set = await setOf(setId);
      const cache = await open();
      const total = set.files.reduce((n, f) => n + f.bytes, 0);
      const free = await freeSpace();
      if (free !== null && free < total * 1.05) throw new SoundDownloadError('space', downloadErrorText.space);

      // Start clean: whatever an earlier attempt left behind is dropped, never trusted.
      await api.remove(setId);
      let before = 0;
      const written: SoundFileSpec[] = [];
      try {
        for (const f of set.files) {
          const data = await downloadVerified({
            url: fileUrl(base, f),
            bytes: f.bytes,
            sha256: f.sha256,
            signal,
            fetchImpl: deps?.fetchImpl,
            onProgress: (got) => onProgress({ done: before + got, total }),
          });
          await cache.put(
            keyFor(f),
            new Response(data, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(f.bytes) } }),
          );
          written.push(f);
          before += f.bytes;
        }
      } catch (e) {
        for (const f of written) await cache.delete(keyFor(f)).catch(() => undefined);
        throw toDownloadError(e);
      }
    },

    async read(setId, fileName) {
      const set = await setOf(setId);
      const f = set.files.find((x) => x.name === fileName);
      if (!f) throw new Error(`${fileName} is not part of ${setId}`);
      const hit = await (await open()).match(keyFor(f));
      if (!hit) throw new Error(`${setId} is not downloaded`);
      return hit.arrayBuffer();
    },

    async remove(setId) {
      try {
        const set = await setOf(setId);
        const cache = await open();
        for (const f of set.files) await cache.delete(keyFor(f));
      } catch {
        /* nothing stored, or no storage: nothing to remove */
      }
    },
  };
  return api;
}
