/**
 * `public/sounds/manifest.json`: which sound sets exist, which ship inside the app and which are downloaded on first
 * use. The browser reads it from the app's own origin; the desktop shell embeds the same file at build time and checks
 * downloads against it in Rust. The helpers here are pure so they can be tested without a network.
 */

export interface SoundFileSpec {
  name: string;
  /** Path under the sounds base, for example `gm/FluidR3_GM.sf2`. */
  path: string;
  bytes: number;
  sha256: string;
}

export interface SoundSetSpec {
  id: string;
  name: string;
  /** True for a set that ships inside the app and needs no download. */
  bundled: boolean;
  licence?: string;
  /** Download size of every file together. Only for sets that are downloaded. */
  bytes?: number;
  files?: SoundFileSpec[];
}

export interface SoundsManifest {
  schema: 1;
  sets: SoundSetSpec[];
}

const SHA256 = /^[0-9a-f]{64}$/;
const SAFE_PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

/** Validates untrusted JSON (a file served by a host, which may be an HTML fallback page) as a manifest. */
export function parseSoundsManifest(data: unknown): SoundsManifest | null {
  const m = data as Partial<SoundsManifest> | null;
  if (!m || m.schema !== 1 || !Array.isArray(m.sets)) return null;
  const sets: SoundSetSpec[] = [];
  for (const raw of m.sets as unknown[]) {
    const s = raw as Partial<SoundSetSpec> | null;
    if (!s || typeof s.id !== 'string' || !/^[a-z0-9_-]+$/.test(s.id) || typeof s.name !== 'string') return null;
    if (s.bundled === true) {
      sets.push({ id: s.id, name: s.name, bundled: true, licence: s.licence });
      continue;
    }
    if (!Array.isArray(s.files) || s.files.length === 0) return null;
    let total = 0;
    const files: SoundFileSpec[] = [];
    for (const f of s.files as Partial<SoundFileSpec>[]) {
      if (!f || typeof f.name !== 'string' || !/^[A-Za-z0-9._-]+$/.test(f.name)) return null;
      if (typeof f.path !== 'string' || !SAFE_PATH.test(f.path) || f.path.includes('..')) return null;
      if (typeof f.bytes !== 'number' || !Number.isInteger(f.bytes) || f.bytes <= 0) return null;
      if (typeof f.sha256 !== 'string' || !SHA256.test(f.sha256)) return null;
      total += f.bytes;
      files.push({ name: f.name, path: f.path, bytes: f.bytes, sha256: f.sha256 });
    }
    sets.push({ id: s.id, name: s.name, bundled: false, licence: s.licence, bytes: total, files });
  }
  return { schema: 1, sets };
}

export function findSet(manifest: SoundsManifest, id: string): SoundSetSpec | undefined {
  return manifest.sets.find((s) => s.id === id);
}

/**
 * Where downloadable sounds are served from. `VITE_SOUNDS_URL` (https, no trailing slash) in a production build; the
 * dev server's own `/sounds` folder in development; null when a production build has no address (the set then reads
 * "not available in this build" instead of fetching a missing file). `origin` makes the dev address absolute, which the
 * desktop shell needs.
 */
export function soundsBase(env: { VITE_SOUNDS_URL?: string; DEV?: boolean }, origin = ''): string | null {
  const raw = (env.VITE_SOUNDS_URL ?? '').trim().replace(/\/+$/, '');
  if (raw) return /^https:\/\//i.test(raw) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(raw) ? raw : null;
  return env.DEV ? `${origin.replace(/\/+$/, '')}/sounds` : null;
}

/** The address of one file of a set. */
export function fileUrl(base: string, file: SoundFileSpec): string {
  return `${base.replace(/\/+$/, '')}/${file.path}`;
}

let manifestPromise: Promise<SoundsManifest | null> | null = null;

/** Reads the bundled manifest once. Null when it cannot be read; a failed read is retried on the next call. */
export function loadSoundsManifest(fetchImpl: typeof fetch = fetch): Promise<SoundsManifest | null> {
  manifestPromise ??= (async () => {
    try {
      const res = await fetchImpl('/sounds/manifest.json');
      return res.ok ? parseSoundsManifest(await res.json()) : null;
    } catch {
      return null;
    }
  })().then((m) => {
    if (!m) manifestPromise = null;
    return m;
  });
  return manifestPromise;
}

/** Test hook: forget the cached manifest. */
export function resetSoundsManifestCache() {
  manifestPromise = null;
}

/** Size as a file manager shows it (1 MB = 1,048,576 bytes), rounded up so it is never smaller than the real download. */
export const formatMb = (bytes: number): string => `${Math.ceil(bytes / 1_048_576)} MB`;
