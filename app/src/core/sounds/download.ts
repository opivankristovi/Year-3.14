/**
 * Browser download of one sound file: stream it into a single pre-sized buffer (memory is the file size, not twice it),
 * report progress, and hand the bytes back only if their length and SHA-256 match the manifest. Nothing is kept on a
 * failure or a cancel, so "resume" is simply "start again": there is no half-written file to trust.
 */

export type SoundDownloadErrorCode =
  | 'offline' // no network, or the host could not be reached
  | 'http' // the host answered with an error, or with something that is not a sound file (for example an HTML page)
  | 'size' // more or fewer bytes than the manifest says
  | 'hash' // right size, wrong content
  | 'space' // the browser has less free storage than the file needs
  | 'cancelled'
  | 'unavailable'; // this build has no address to download from

export class SoundDownloadError extends Error {
  constructor(
    readonly code: SoundDownloadErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SoundDownloadError';
  }
}

/** Messages a player can read. Shown as they are. */
export const downloadErrorText: Record<SoundDownloadErrorCode, string> = {
  offline: 'You seem to be offline. Connect to the internet and try again. The built-in sounds keep working.',
  http: 'The sound server did not send the file. Try again later. The built-in sounds keep working.',
  size: 'The download came out the wrong size and was thrown away. Try again.',
  hash: 'The download did not match its checksum and was thrown away. Try again.',
  space: 'There is not enough free storage for this download.',
  cancelled: 'Download cancelled.',
  unavailable: 'This version of the app has no download address for these sounds.',
};

export function toDownloadError(e: unknown): SoundDownloadError {
  if (e instanceof SoundDownloadError) return e;
  const name = (e as { name?: string } | null)?.name;
  if (name === 'AbortError') return new SoundDownloadError('cancelled', downloadErrorText.cancelled);
  if (name === 'QuotaExceededError') return new SoundDownloadError('space', downloadErrorText.space);
  return new SoundDownloadError('offline', downloadErrorText.offline);
}

/** An error from the desktop shell (a string such as `hash: ...`) as a SoundDownloadError. */
export function fromShellError(e: unknown): SoundDownloadError {
  if (e instanceof SoundDownloadError) return e;
  const text = typeof e === 'string' ? e : ((e as { message?: string } | null)?.message ?? '');
  const code = /^(offline|http|size|hash|space|cancelled|unavailable)\b/.exec(text)?.[1] as SoundDownloadErrorCode | undefined;
  return new SoundDownloadError(code ?? 'offline', downloadErrorText[code ?? 'offline']);
}

export async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface DownloadRequest {
  url: string;
  bytes: number;
  sha256: string;
  signal?: AbortSignal;
  /** Bytes of this file received so far. */
  onProgress?: (received: number) => void;
  fetchImpl?: typeof fetch;
}

/** Returns the verified bytes, or throws a SoundDownloadError. */
export async function downloadVerified(req: DownloadRequest): Promise<Uint8Array<ArrayBuffer>> {
  const { url, bytes, sha256, signal, onProgress } = req;
  const doFetch = req.fetchImpl ?? fetch;
  if (signal?.aborted) throw new SoundDownloadError('cancelled', downloadErrorText.cancelled);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new SoundDownloadError('offline', downloadErrorText.offline);

  let res: Response;
  try {
    res = await doFetch(url, { signal, cache: 'no-store' });
  } catch (e) {
    throw toDownloadError(e);
  }
  if (!res.ok) throw new SoundDownloadError('http', downloadErrorText.http);
  // A single-page host answers a missing file with its index page and status 200; never mistake that for a sound.
  if (/text\/html/i.test(res.headers.get('content-type') ?? '')) throw new SoundDownloadError('http', downloadErrorText.http);
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > 0 && declared !== bytes) throw new SoundDownloadError('size', downloadErrorText.size);

  const out = new Uint8Array(new ArrayBuffer(bytes));
  let received = 0;
  try {
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (received + value.length > bytes) {
          void reader.cancel().catch(() => undefined);
          throw new SoundDownloadError('size', downloadErrorText.size);
        }
        out.set(value, received);
        received += value.length;
        onProgress?.(received);
      }
    } else {
      const all = new Uint8Array(await res.arrayBuffer());
      if (all.length > bytes) throw new SoundDownloadError('size', downloadErrorText.size);
      out.set(all);
      received = all.length;
      onProgress?.(received);
    }
  } catch (e) {
    throw toDownloadError(e);
  }
  if (received !== bytes) throw new SoundDownloadError('size', downloadErrorText.size);
  if (signal?.aborted) throw new SoundDownloadError('cancelled', downloadErrorText.cancelled);
  if ((await sha256Hex(out)) !== sha256) throw new SoundDownloadError('hash', downloadErrorText.hash);
  return out;
}
