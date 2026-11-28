/** Test doubles for the online layer: a Supabase-like client, an in-memory outbox store and a recording run sink. Not used by the app. */
import type { SessionResult } from '../types';
import type { OutboxRec } from './db';
import type { OutboxStore, RunSink } from './outbox';
import type { ApiError, AuthSession, SupabaseLike } from './supabase';

export type InvokeReply = { data: unknown } | { status: number; code?: string; message?: string } | 'network';

/** What supabase-js gives back for an Edge Function that answered with an error status. */
export function httpError(status: number, code = 'error', message = 'failed') {
  return {
    name: 'FunctionsHttpError',
    message: 'Edge Function returned a non-2xx status code',
    context: { status, json: async () => ({ error: { code, message } }) },
  };
}

export class FakeClient implements SupabaseLike {
  session: AuthSession | null = null;
  invokes: { name: string; body: unknown }[] = [];
  /** Per function name: a reply, or a function producing one per call. */
  replies = new Map<string, InvokeReply | ((body: unknown, n: number) => InvokeReply)>();
  rpcReplies = new Map<string, (args: Record<string, unknown>) => { data: unknown; error: ApiError | null }>();
  tables = new Map<string, { select?: { data: unknown; error: ApiError | null }; update?: { data: unknown; error: ApiError | null }; insert?: { data: unknown; error: ApiError | null } }>();
  signOutScopes: string[] = [];
  signOutError: ApiError | null = null;
  otpError: ApiError | null = null;
  exchangeError: ApiError | null = null;
  exchanged: string[] = [];
  oauthCalls: unknown[] = [];
  /** The URL signInWithOAuth reports back (supabase-js does this when it is told not to redirect). */
  oauthUrl: string | null = null;
  updates: { table: string; values: unknown }[] = [];
  inserts: { table: string; values: unknown }[] = [];
  private authListeners = new Set<(event: string, s: AuthSession | null) => void>();
  private counts = new Map<string, number>();

  auth: SupabaseLike['auth'] = {
    getSession: async () => ({ data: { session: this.session } }),
    onAuthStateChange: (cb) => {
      this.authListeners.add(cb);
      return { data: { subscription: { unsubscribe: () => void this.authListeners.delete(cb) } } };
    },
    signInWithOAuth: async (args) => {
      this.oauthCalls.push(args);
      return { data: { url: this.oauthUrl }, error: null };
    },
    signInWithOtp: async () => ({ error: this.otpError }),
    exchangeCodeForSession: async (code) => {
      this.exchanged.push(code);
      if (this.exchangeError) return { data: { session: null }, error: this.exchangeError };
      this.session = { user: { id: 'u1', email: 'a@example.com' } };
      return { data: { session: this.session }, error: null };
    },
    signOut: async (opts) => {
      this.signOutScopes.push(opts?.scope ?? 'global');
      if (this.signOutError && opts?.scope === 'global') return { error: this.signOutError };
      this.session = null;
      return { error: null };
    },
  };

  emitAuth(event: string) {
    this.authListeners.forEach((l) => l(event, this.session));
  }

  functions: SupabaseLike['functions'] = {
    invoke: async (name, opts) => {
      this.invokes.push({ name, body: opts?.body });
      const n = (this.counts.get(name) ?? 0) + 1;
      this.counts.set(name, n);
      const r = this.replies.get(name);
      const reply = typeof r === 'function' ? r(opts?.body, n) : r;
      if (!reply) return { data: null, error: null };
      if (reply === 'network') return { data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function' } };
      if ('status' in reply) return { data: null, error: httpError(reply.status, reply.code, reply.message) };
      return { data: reply.data, error: null };
    },
  };

  rpc: SupabaseLike['rpc'] = async (fn, args = {}) => {
    const h = this.rpcReplies.get(fn);
    return h ? h(args) : { data: null, error: { message: 'no such function' } };
  };

  from(table: string) {
    const t = this.tables.get(table) ?? {};
    const chain = {
      select: () => chain,
      eq: () => chain,
      update: (values: unknown) => {
        this.updates.push({ table, values });
        mode = 'update';
        return chain;
      },
      insert: (values: unknown) => {
        this.inserts.push({ table, values });
        return Promise.resolve(t.insert ?? { data: null, error: null });
      },
      maybeSingle: async () => t.select ?? { data: null, error: null },
      single: async () => (mode === 'update' ? (t.update ?? { data: null, error: null }) : (t.select ?? { data: null, error: null })),
    };
    let mode: 'select' | 'update' = 'select';
    return chain;
  }
}

export class MemoryStore implements OutboxStore {
  rows = new Map<string, OutboxRec>();
  metaValue: { lastSyncAt: number | null; lastError: string | null } = { lastSyncAt: null, lastError: null };
  async put(rec: OutboxRec) {
    this.rows.set(rec.clientRunId, rec);
  }
  async all() {
    return [...this.rows.values()].map((r) => ({ ...r }));
  }
  async delete(id: string) {
    this.rows.delete(id);
  }
  async clear() {
    this.rows.clear();
  }
  async meta() {
    return { ...this.metaValue };
  }
  async setMeta(m: { lastSyncAt: number | null; lastError: string | null }) {
    this.metaValue = m;
  }
}

export class RecordingSink implements RunSink {
  marks: { id: string; state: SessionResult['uploadState']; detail?: { rank?: number; reason?: string } }[] = [];
  async mark(id: string, state: SessionResult['uploadState'], detail?: { rank?: number; reason?: string }) {
    this.marks.push({ id, state, detail });
  }
  last(id: string) {
    return [...this.marks].reverse().find((m) => m.id === id);
  }
}
