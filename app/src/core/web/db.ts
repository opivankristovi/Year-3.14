/**
 * IndexedDB persistence (via idb). Stores mirror supabase/migrations in spirit: one object store per table,
 * with the single-row tables (settings, player, deviceProfile) keyed by a fixed string.
 * Bump DB_VERSION and extend the upgrade switch when the shape changes.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Mode, Hand, ProgressEntry, SessionResult, SongPart, SongSource, PartHand, Bookmark } from '../types';
import type { ReplayLog } from './scoring';

export const DB_NAME = 'keystrike';
export const DB_VERSION = 3;

export interface SongRec {
  id: string;
  source: SongSource;
  groupId: string | null;
  title: string;
  composer: string | null;
  arranger: string | null;
  tags: string[];
  durationMs: number;
  noteCount: number;
  difficulty: number | null;
  parseError: string | null;
  bpm: number;
  beatsPerBar: number;
  addedAt: number;
  folderId?: string;
  path?: string;
  lastModified?: number;
  /** Desktop folder scans: byte size and SHA-256 of the file, to tell a real change from a touched timestamp. */
  size?: number;
  hash?: string;
}

export interface PartRec extends SongPart {
  songId: string;
  defaultHand: PartHand;
}

export interface MetaRec {
  songId: string;
  rating: number | null;
  hidden: boolean;
  playCount: number;
  lastPlayedAt: number | null;
}

export interface ProgressRec extends ProgressEntry {
  songId: string;
}

export interface SessionRec {
  sessionId: string;
  songId: string;
  playedAt: number;
  mode: Mode;
  hand: Hand | 'watch';
  result: SessionResult;
  /** The input log, so the run can be re-scored later (server verification). */
  log?: ReplayLog;
}

export interface FolderRec {
  id: string;
  name: string;
  handle: unknown; // FileSystemDirectoryHandle (structured-cloneable); null for a desktop folder
  /** Desktop: the absolute folder path (the browser build keeps a handle instead). */
  path?: string;
  lastScanAt: number | null;
  missing: boolean;
}

export interface AchievementRec {
  key: string;
  unlockedAt: number;
}

/** A ranked run waiting to be sent (see outbox.ts). `payload` is the submit-run body. */
export interface OutboxRec {
  clientRunId: string;
  payload: unknown;
  attempts: number;
  nextAttemptAt: number;
  createdAt: number;
  lastError: string | null;
}

export interface FileRec {
  songId: string;
  name: string;
  blob: Blob;
}

interface KeystrikeDB extends DBSchema {
  songs: { key: string; value: SongRec; indexes: { byGroup: string; bySource: string } };
  parts: { key: [string, number]; value: PartRec; indexes: { bySong: string } };
  meta: { key: string; value: MetaRec };
  progress: { key: [string, string, string]; value: ProgressRec; indexes: { bySong: string } };
  sessions: { key: string; value: SessionRec; indexes: { bySong: string; byPlayedAt: number } };
  bookmarks: { key: string; value: Bookmark; indexes: { bySong: string } };
  folders: { key: string; value: FolderRec };
  settings: { key: string; value: unknown };
  player: { key: string; value: unknown };
  achievements: { key: string; value: AchievementRec };
  deviceProfile: { key: string; value: unknown };
  files: { key: string; value: FileRec };
  outbox: { key: string; value: OutboxRec };
}

export type KeystrikeHandle = IDBPDatabase<KeystrikeDB>;

let dbPromise: Promise<KeystrikeHandle> | null = null;

export function db(): Promise<KeystrikeHandle> {
  dbPromise ??= openDB<KeystrikeDB>(DB_NAME, DB_VERSION, {
    upgrade(d, oldVersion, _newVersion, tx) {
      if (oldVersion < 1) {
        const songs = d.createObjectStore('songs', { keyPath: 'id' });
        songs.createIndex('byGroup', 'groupId');
        songs.createIndex('bySource', 'source');
        const parts = d.createObjectStore('parts', { keyPath: ['songId', 'index'] });
        parts.createIndex('bySong', 'songId');
        d.createObjectStore('meta', { keyPath: 'songId' });
        const prog = d.createObjectStore('progress', { keyPath: ['songId', 'mode', 'hand'] });
        prog.createIndex('bySong', 'songId');
        const sess = d.createObjectStore('sessions', { keyPath: 'sessionId' });
        sess.createIndex('bySong', 'songId');
        const bm = d.createObjectStore('bookmarks', { keyPath: 'id' });
        bm.createIndex('bySong', 'songId');
        d.createObjectStore('folders', { keyPath: 'id' });
        d.createObjectStore('settings');
        d.createObjectStore('player');
        d.createObjectStore('achievements', { keyPath: 'key' });
        d.createObjectStore('deviceProfile');
        d.createObjectStore('files', { keyPath: 'songId' });
      }
      if (oldVersion < 2) {
        // v2: the upload outbox, and an index so "recent runs" does not read every saved input log.
        d.createObjectStore('outbox', { keyPath: 'clientRunId' });
        tx.objectStore('sessions').createIndex('byPlayedAt', 'playedAt');
      }
      if (oldVersion >= 1 && oldVersion < 3) {
        // v3: the app is free; the old licence store is gone.
        (d as unknown as IDBDatabase).deleteObjectStore('entitlement');
      }
    },
  });
  return dbPromise;
}

/** Tiny typed emitter used by the web core modules. */
export function emitter<T>() {
  const ls = new Set<(v: T) => void>();
  return {
    subscribe(fn: (v: T) => void): () => void {
      ls.add(fn);
      return () => void ls.delete(fn);
    },
    emit(v: T) {
      ls.forEach((f) => {
        try {
          f(v);
        } catch (e) {
          console.error(e);
        }
      });
    },
    get size() {
      return ls.size;
    },
  };
}

export async function sha256Hex(data: BufferSource | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
