/**
 * POST cleanup-replays: remove replay objects that no run references (a failed upload, a run that lost a race, a deleted
 * run). Called by pg_cron at 03:30 UTC with the service role key. verify_jwt cannot protect it (the public anon key is also a
 * valid JWT), so the bearer token is compared with the service role key here, in constant time.
 * Objects younger than an hour are left alone: a submit-run may have uploaded one and not yet inserted its run.
 */
import { bearer, timingSafeEqual } from '../_shared/auth.ts';
import type { ReplayRefsPort } from '../_shared/db.ts';
import { endpoint, HttpError, json } from '../_shared/http.ts';

export const MIN_AGE_MS = 3600 * 1000;

export interface ReplayObject {
  path: string;
  createdAt: Date;
}

export interface ReplayBucket {
  /** All objects in the bucket, in batches. */
  list(): AsyncIterable<ReplayObject[]>;
  remove(paths: string[]): Promise<void>;
}

export interface CleanupDeps {
  env: (name: string) => string | undefined;
  db: ReplayRefsPort;
  bucket: ReplayBucket;
  now: () => Date;
}

export function cleanupReplaysHandler(deps: CleanupDeps) {
  return endpoint(async (req) => {
    const serviceKey = deps.env('SUPABASE_SERVICE_ROLE_KEY');
    const token = bearer(req);
    if (!serviceKey || !token || !timingSafeEqual(token, serviceKey)) throw new HttpError(401, 'unauthenticated', 'Service role only.');

    const cutoff = deps.now().getTime() - MIN_AGE_MS;
    let removed = 0;
    for await (const batch of deps.bucket.list()) {
      const old = batch.filter((o) => o.createdAt.getTime() <= cutoff).map((o) => o.path);
      if (!old.length) continue;
      const used = new Set(await deps.db.inUse(old));
      const orphans = old.filter((p) => !used.has(p));
      if (orphans.length) {
        await deps.bucket.remove(orphans);
        removed += orphans.length;
      }
    }
    return json({ removed });
  });
}
