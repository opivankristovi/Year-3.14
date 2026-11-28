import { createWebSoundFiles } from '../sounds/webFiles';
import type { Platform, SecureStorage } from './types';

/** Browser fallback: localStorage (the session lives in the origin's storage, as supabase-js does by default). */
export function createWebSecureStorage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = safeLocalStorage()): SecureStorage {
  const memory = new Map<string, string>();
  return {
    async get(key) {
      try {
        return storage ? storage.getItem(key) : (memory.get(key) ?? null);
      } catch {
        return memory.get(key) ?? null;
      }
    },
    async set(key, value) {
      try {
        if (storage) storage.setItem(key, value);
        else memory.set(key, value);
      } catch {
        memory.set(key, value);
      }
    },
    async remove(key) {
      memory.delete(key);
      try {
        storage?.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const webPlatform: Platform = {
  isDesktop: false,
  // The browser's own picker hands back a handle, not a path, so the library keeps that flow itself.
  pickFolder: async () => null,
  listMidiFiles: async () => [],
  readFile: async () => {
    throw new Error('Reading files by path needs the desktop app.');
  },
  forgetFolder: async () => undefined,
  async openExternal(url) {
    window.open(url, '_blank', 'noopener,noreferrer');
  },
  secureStorage: createWebSecureStorage(),
  soundFiles: createWebSoundFiles(),
  fetchSongFile: async () => {
    throw new Error('unavailable: downloading songs from another address needs the desktop app.');
  },
  onOpenFile: () => () => undefined,
  onDeepLink: () => () => undefined,
};
