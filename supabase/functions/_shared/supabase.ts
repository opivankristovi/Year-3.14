/**
 * Production wiring: the ports the handlers need, backed by supabase-js with the service role.
 * This is the only file (with the index.ts entry points) that touches Deno or Supabase. It has no logic worth testing
 * beyond what the handlers' tests cover through the same port interfaces; it is exercised for real after `functions deploy`.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthPort } from './auth.ts';
import type { Rpc } from './db.ts';
import type { AccountStore } from '../delete-account/handler.ts';
import type { ReplayBucket, ReplayObject } from '../cleanup-replays/handler.ts';
import type { ReplayStore } from '../submit-run/handler.ts';

export const BUCKET = 'replays';

// Deno is the runtime of Edge Functions; tsc only needs to know the two members used here.
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Response | Promise<Response>): unknown };

export const env = (name: string): string | undefined => Deno.env.get(name);
export const serve = (handler: (req: Request) => Response | Promise<Response>) => Deno.serve(handler);

let client: SupabaseClient | undefined;
/** One service-role client per isolate. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform. */
export function admin(): SupabaseClient {
  client ??= createClient(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export function rpc(c: SupabaseClient = admin()): Rpc {
  return async (name, args) => {
    const { data, error } = await c.rpc(name, args ?? {});
    if (error) throw Object.assign(new Error('rpc_failed'), { name: 'RpcError', code: error.code });
    return data;
  };
}

export function authPort(c: SupabaseClient = admin()): AuthPort {
  return {
    async getUserId(jwt) {
      const { data, error } = await c.auth.getUser(jwt);
      return error || !data.user ? null : data.user.id;
    },
  };
}

export function replayStore(c: SupabaseClient = admin()): ReplayStore {
  return {
    async put(path, bytes) {
      const { error } = await c.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/gzip', upsert: false });
      if (error) throw Object.assign(new Error('storage_failed'), { name: 'StorageError' });
    },
  };
}

const PAGE = 100;

/** Object names under one folder, paging until the folder is exhausted. */
async function listFolder(c: SupabaseClient, folder: string): Promise<{ name: string; id: string | null; created_at: string | null }[]> {
  const out: { name: string; id: string | null; created_at: string | null }[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await c.storage.from(BUCKET).list(folder, { limit: PAGE, offset });
    if (error) throw Object.assign(new Error('storage_failed'), { name: 'StorageError' });
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

export function accountStore(c: SupabaseClient = admin()): AccountStore {
  return {
    async removeReplays(userId) {
      const files = (await listFolder(c, userId)).filter((f) => f.id !== null).map((f) => `${userId}/${f.name}`);
      for (let i = 0; i < files.length; i += PAGE) {
        const { error } = await c.storage.from(BUCKET).remove(files.slice(i, i + PAGE));
        if (error) throw Object.assign(new Error('storage_failed'), { name: 'StorageError' });
      }
      return files.length;
    },
    async deleteUser(userId) {
      const { error } = await c.auth.admin.deleteUser(userId);
      if (error) throw Object.assign(new Error('auth_failed'), { name: 'AuthAdminError' });
    },
  };
}

export function replayBucket(c: SupabaseClient = admin()): ReplayBucket {
  return {
    async *list() {
      // Objects live one level down: <user_id>/<run_id>.json.gz. Top-level entries without an id are folders.
      const folders = (await listFolder(c, '')).filter((f) => f.id === null);
      for (const folder of folders) {
        const batch: ReplayObject[] = (await listFolder(c, folder.name))
          .filter((f) => f.id !== null)
          .map((f) => ({ path: `${folder.name}/${f.name}`, createdAt: new Date(f.created_at ?? Date.now()) }));
        if (batch.length) yield batch;
      }
    },
    async remove(paths) {
      for (let i = 0; i < paths.length; i += PAGE) {
        const { error } = await c.storage.from(BUCKET).remove(paths.slice(i, i + PAGE));
        if (error) throw Object.assign(new Error('storage_failed'), { name: 'StorageError' });
      }
    },
  };
}
