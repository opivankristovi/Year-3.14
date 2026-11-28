/**
 * `platform` is the host the app runs in: the Tauri shell on desktop, the browser otherwise. Chosen once at startup by
 * looking for Tauri's injected global. Tests swap it with `setPlatform`.
 */
import { tauriPlatform } from './tauri';
import type { Platform } from './types';
import { webPlatform } from './web';

export type { PickedFolder, Platform, PlatformMidiFile, SecureStorage, SoundFiles, SoundProgress } from './types';

/** Picks the implementation for a window-like object. Exported so the choice itself can be tested. */
export function selectPlatform(host: object | undefined = typeof window === 'undefined' ? undefined : window): Platform {
  return host && '__TAURI_INTERNALS__' in host ? tauriPlatform : webPlatform;
}

let current: Platform = selectPlatform();

/** Replaces the platform (tests, or a future host). Pass null to go back to the detected one. */
export function setPlatform(p: Platform | null) {
  current = p ?? selectPlatform();
}

/** A forwarding object, so importers keep one stable reference while tests swap what is behind it. */
export const platform: Platform = {
  get isDesktop() {
    return current.isDesktop;
  },
  pickFolder: () => current.pickFolder(),
  listMidiFiles: (p) => current.listMidiFiles(p),
  readFile: (p) => current.readFile(p),
  forgetFolder: (p) => current.forgetFolder(p),
  openExternal: (u) => current.openExternal(u),
  secureStorage: {
    get: (k) => current.secureStorage.get(k),
    set: (k, v) => current.secureStorage.set(k, v),
    remove: (k) => current.secureStorage.remove(k),
  },
  soundFiles: {
    stored: (id) => current.soundFiles.stored(id),
    download: (id, base, onProgress, signal) => current.soundFiles.download(id, base, onProgress, signal),
    read: (id, f) => current.soundFiles.read(id, f),
    remove: (id) => current.soundFiles.remove(id),
  },
  fetchSongFile: (b, n) => current.fetchSongFile(b, n),
  onOpenFile: (cb) => current.onOpenFile(cb),
  onDeepLink: (cb) => current.onDeepLink(cb),
};

export const isDesktop = (): boolean => current.isDesktop;
