/**
 * The one place the app asks "what can this host do natively?". Two implementations: web.ts (a browser) and tauri.ts
 * (the desktop shell). Screens and the core never import Tauri; they import `platform` from here.
 */

export interface PickedFolder {
  /** Absolute path on the user's disk. */
  path: string;
  name: string;
}

export interface PlatformMidiFile {
  path: string;
  name: string;
  size: number;
  /** Modified time, unix ms. */
  mtime: number;
  /** Set when the file will not be imported (for example over the 5 MB cap): the reason, shown as a failure. */
  skipped?: string;
}

export interface SecureStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface SoundProgress {
  /** Bytes received so far, over every file of the set. */
  done: number;
  total: number;
}

/**
 * Where a downloadable sound set lives on this device (the browser's Cache Storage, or the app data folder on
 * desktop). A set is only ever stored whole and only after every file matched its SHA-256 from the bundled
 * `sounds/manifest.json`, so "stored" always means "complete and verified".
 */
export interface SoundFiles {
  /** Total bytes of the verified set on this device, or null when it is not there. */
  stored(setId: string): Promise<number | null>;
  /**
   * Downloads every file of the set from `base` (an absolute https address, or an http one on this machine), checks
   * size and SHA-256, and keeps the files only if all of them match. Rejects with a `SoundDownloadError`; aborting
   * `signal` rejects with code `cancelled` and leaves nothing behind.
   */
  download(setId: string, base: string, onProgress: (p: SoundProgress) => void, signal: AbortSignal): Promise<void>;
  /** The bytes of one stored file. Rejects when the set is not stored. */
  read(setId: string, fileName: string): Promise<ArrayBuffer>;
  /** Deletes the set and anything left of an unfinished download. */
  remove(setId: string): Promise<void>;
}

export interface Platform {
  /** True inside the Tauri shell. */
  readonly isDesktop: boolean;
  /** Native folder picker. Null when cancelled or when the host has none (the browser uses its own handle flow). */
  pickFolder(): Promise<PickedFolder | null>;
  /** Recursive .mid/.midi listing. Rejects when the folder is gone or not one the user added. */
  listMidiFiles(folderPath: string): Promise<PlatformMidiFile[]>;
  readFile(path: string): Promise<Uint8Array<ArrayBuffer>>;
  /** Tells the host it may stop reading a folder the user removed. */
  forgetFolder(folderPath: string): Promise<void>;
  /** Opens an https link in the system browser (a new tab on the web). */
  openExternal(url: string): Promise<void>;
  /** Credentials and tokens. The OS keychain on desktop; browser storage on the web. */
  readonly secureStorage: SecureStorage;
  /** Downloaded sound sets (the General MIDI bank). */
  readonly soundFiles: SoundFiles;
  /**
   * One free-song `.mid` file from `base` + `name`, fetched by the host. Desktop only: the shell downloads it because GitHub
   * release assets carry no CORS headers, so a browser page cannot read them. Rejects with a message that starts with
   * `offline`, `http` or `unavailable` and a colon. The browser build rejects (it reads its bundled copies instead).
   */
  fetchSongFile(base: string, name: string): Promise<Uint8Array<ArrayBuffer>>;
  /** Files handed over by the OS: first launch argv, a double-click while running, a second launch. Files that arrived before anyone listened are delivered to the first listener. */
  onOpenFile(cb: (path: string) => void): () => void;
  /** year314:// links, with the same early-arrival rule. */
  onDeepLink(cb: (url: string) => void): () => void;
}
