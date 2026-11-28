/** The desktop implementation. Only this file talks to Tauri; everything else goes through `platform`. */
import { Channel, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';
import { downloadErrorText, fromShellError, SoundDownloadError } from '../sounds/download';
import { createFeed } from './feed';
import type { Platform, PickedFolder, PlatformMidiFile, SoundFiles, SoundProgress } from './types';

const openFiles = createFeed<string>();
const deepLinks = createFeed<string>();
let openFilesStarted = false;
let deepLinksStarted = false;

/** Starts listening once, however many components subscribe. The listener goes up before the backlog is asked for. */
function startOpenFiles() {
  if (openFilesStarted) return;
  openFilesStarted = true;
  void listen<string>('open-file', (e) => openFiles.push(e.payload))
    .then(() => invoke<string[]>('take_pending_open_files'))
    .then((early) => early.forEach((p) => openFiles.push(p)))
    .catch((e) => console.error('open-file feed failed', e));
}

function startDeepLinks() {
  if (deepLinksStarted) return;
  deepLinksStarted = true;
  void onOpenUrl((urls) => urls.forEach((u) => deepLinks.push(u)))
    .then(() => getCurrent())
    .then((urls) => urls?.forEach((u) => deepLinks.push(u)))
    .catch((e) => console.error('deep-link feed failed', e));
}

/**
 * Sound sets are downloaded by the shell, not by the page: the file streams to disk (never into memory), is hashed as it
 * arrives, and is renamed into place only after the hash matches the manifest the shell embeds. That also keeps the
 * sound host out of the page's `connect-src`.
 */
const soundFiles: SoundFiles = {
  stored: (setId) => invoke<number | null>('sounds_stored', { setId }),
  async download(setId, base, onProgress, signal) {
    if (signal.aborted) throw new SoundDownloadError('cancelled', downloadErrorText.cancelled);
    const channel = new Channel<SoundProgress>();
    channel.onmessage = onProgress;
    // Cancel answers at once; the shell finishes stopping (and deletes its partial file) in the background.
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => {
        void invoke('sounds_cancel', { setId }).catch(() => undefined);
        reject(new SoundDownloadError('cancelled', downloadErrorText.cancelled));
      };
    });
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      await Promise.race([invoke('sounds_download', { setId, base, onProgress: channel }), aborted]);
    } catch (e) {
      throw fromShellError(e);
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  },
  read: (setId, fileName) => invoke<ArrayBuffer>('sounds_read', { setId, fileName }),
  remove: (setId) => invoke<void>('sounds_remove', { setId }),
};

export const tauriPlatform: Platform = {
  isDesktop: true,
  pickFolder: () => invoke<PickedFolder | null>('pick_folder'),
  listMidiFiles: (path) => invoke<PlatformMidiFile[]>('scan_midi_folder', { path }),
  async readFile(path) {
    return new Uint8Array(await invoke<ArrayBuffer>('read_midi_file', { path }));
  },
  forgetFolder: (path) => invoke<void>('forget_folder', { path }),
  async openExternal(url) {
    if (!/^https:\/\//i.test(url)) throw new Error('Only https links can be opened.');
    await openUrl(url);
  },
  soundFiles,
  async fetchSongFile(base, name) {
    return new Uint8Array(await invoke<ArrayBuffer>('song_fetch', { base, name }));
  },
  secureStorage: {
    get: (key) => invoke<string | null>('secret_get', { key }),
    set: (key, value) => invoke<void>('secret_set', { key, value }),
    remove: (key) => invoke<void>('secret_delete', { key }),
  },
  onOpenFile(cb) {
    startOpenFiles();
    return openFiles.subscribe(cb);
  },
  onDeepLink(cb) {
    startDeepLinks();
    return deepLinks.subscribe(cb);
  },
};
