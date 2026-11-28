/**
 * The General MIDI (FluidR3) sound set: the one set that is not inside the app. This is its life cycle (not
 * downloaded, downloading, ready, or a failure to show) and the only code that starts a download, and it does so only
 * when `download()` is called, which the UI does after the player agrees. Nothing here runs by itself.
 */
import { platform } from '../platform';
import type { SoundFiles } from '../platform/types';
import { downloadErrorText, SoundDownloadError, toDownloadError, type SoundDownloadErrorCode } from './download';
import { findSet, loadSoundsManifest, soundsBase, type SoundSetSpec, type SoundsManifest } from './manifest';

export const GM_SET_ID = 'gm';

export type GmStatus =
  | { kind: 'checking' }
  /** No manifest, or this build has no address to fetch from. */
  | { kind: 'unavailable' }
  /** On the web or in the app, not on this device. `error` is the reason the last attempt failed, if it did. */
  | { kind: 'absent'; bytes: number; error?: { code: SoundDownloadErrorCode; message: string } }
  | { kind: 'downloading'; done: number; total: number }
  | { kind: 'ready'; bytes: number };

export type GmDownloadResult = 'ready' | 'cancelled' | 'failed';

export interface GmSounds {
  status(): GmStatus;
  subscribe(listener: (s: GmStatus) => void): () => void;
  /** Looks again at what is on this device. */
  refresh(): Promise<void>;
  /** Downloads and verifies the set. Call only after the player said yes. Joins a download that is already running. */
  download(): Promise<GmDownloadResult>;
  /** Stops a running download and discards what it fetched. */
  cancel(): void;
  /** Deletes the stored set. */
  remove(): Promise<void>;
  isReady(): boolean;
  /** The SoundFont bytes, or null when the set is not ready. */
  loadBank(): Promise<ArrayBuffer | null>;
}

export interface GmDeps {
  files: SoundFiles;
  /** Where files are served from; null when this build has no address. Read at download time. */
  base: () => string | null;
  manifest: () => Promise<SoundsManifest | null>;
  /** Minimum time between progress updates, ms. */
  progressEveryMs?: number;
  now?: () => number;
}

export function createGmSounds(deps: GmDeps): GmSounds {
  const listeners = new Set<(s: GmStatus) => void>();
  const now = deps.now ?? (() => Date.now());
  const every = deps.progressEveryMs ?? 120;
  let state: GmStatus = { kind: 'checking' };
  let running: { promise: Promise<GmDownloadResult>; abort: AbortController } | null = null;
  let spec: SoundSetSpec | null = null;

  const set = (next: GmStatus) => {
    state = next;
    listeners.forEach((l) => l(next));
  };

  async function specOf(): Promise<SoundSetSpec | null> {
    if (spec) return spec;
    const m = await deps.manifest();
    const s = m && findSet(m, GM_SET_ID);
    spec = s && !s.bundled && s.files?.length ? s : null;
    return spec;
  }

  const api: GmSounds = {
    status: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    isReady: () => state.kind === 'ready',

    async refresh() {
      if (running) return;
      const s = await specOf();
      if (!s || !deps.base()) return set({ kind: 'unavailable' });
      const bytes = await deps.files.stored(GM_SET_ID);
      if (running) return;
      set(bytes === null ? { kind: 'absent', bytes: s.bytes ?? 0 } : { kind: 'ready', bytes });
    },

    download() {
      if (running) return running.promise;
      const abort = new AbortController();
      // The screen shows "downloading" the instant the player agrees, before anything is fetched.
      set({ kind: 'downloading', done: 0, total: spec?.bytes ?? 0 });
      const promise = (async (): Promise<GmDownloadResult> => {
        const s = await specOf();
        const base = deps.base();
        const total = s?.bytes ?? 0;
        let last = 0;
        try {
          if (!s || !base) throw new SoundDownloadError('unavailable', downloadErrorText.unavailable);
          if (abort.signal.aborted) throw new SoundDownloadError('cancelled', downloadErrorText.cancelled);
          set({ kind: 'downloading', done: 0, total });
          await deps.files.download(
            GM_SET_ID,
            base,
            (p) => {
              const t = now();
              if (t - last >= every || p.done >= p.total) {
                last = t;
                set({ kind: 'downloading', done: p.done, total: p.total });
              }
            },
            abort.signal,
          );
          const bytes = await deps.files.stored(GM_SET_ID);
          if (bytes === null) throw new SoundDownloadError('http', downloadErrorText.http);
          set({ kind: 'ready', bytes });
          return 'ready';
        } catch (e) {
          const err = toDownloadError(e);
          // Whatever the cause, nothing half-fetched stays: the next attempt starts from zero.
          await deps.files.remove(GM_SET_ID).catch(() => undefined);
          if (!s || !base) {
            set({ kind: 'unavailable' });
            return 'failed';
          }
          set(err.code === 'cancelled' ? { kind: 'absent', bytes: total } : { kind: 'absent', bytes: total, error: { code: err.code, message: err.message } });
          return err.code === 'cancelled' ? 'cancelled' : 'failed';
        } finally {
          running = null;
        }
      })();
      running = { promise, abort };
      return promise;
    },

    cancel() {
      running?.abort.abort();
    },

    async remove() {
      running?.abort.abort();
      await running?.promise;
      await deps.files.remove(GM_SET_ID);
      await api.refresh();
    },

    async loadBank() {
      if (state.kind !== 'ready') return null;
      const s = await specOf();
      const file = s?.files?.[0];
      if (!file) return null;
      try {
        return await deps.files.read(GM_SET_ID, file.name);
      } catch {
        // The files vanished (storage cleared by the browser): say so rather than keep claiming it is installed.
        void api.refresh();
        return null;
      }
    },
  };
  return api;
}

/** The app's one instance. */
export const gmSounds: GmSounds = createGmSounds({
  files: platform.soundFiles,
  base: () => soundsBase(import.meta.env, typeof location === 'undefined' ? '' : location.origin),
  manifest: () => loadSoundsManifest(),
});
