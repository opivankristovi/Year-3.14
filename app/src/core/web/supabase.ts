/**
 * The Supabase client, created only when the build has VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
 * Everything else talks to the narrow `SupabaseLike` interface below, so tests pass a fake and the rest of the app never
 * imports supabase-js directly.
 */
import { createClient, type SupportedStorage } from '@supabase/supabase-js';
import { platform, type SecureStorage } from '../platform';

/** The slice of supabase-js the app uses. `SupabaseClient` satisfies it structurally. */
export interface SupabaseLike {
  auth: {
    getSession(): Promise<{ data: { session: AuthSession | null }; error?: unknown }>;
    onAuthStateChange(cb: (event: string, session: AuthSession | null) => void): { data: { subscription: { unsubscribe(): void } } };
    signInWithOAuth(args: { provider: 'discord'; options?: { redirectTo?: string; scopes?: string; skipBrowserRedirect?: boolean } }): Promise<{ data?: { url?: string | null }; error: ApiError | null }>;
    signInWithOtp(args: { email: string; options?: { emailRedirectTo?: string } }): Promise<{ error: ApiError | null }>;
    exchangeCodeForSession(code: string): Promise<{ data: { session: AuthSession | null }; error: ApiError | null }>;
    signOut(opts?: { scope?: 'global' | 'local' | 'others' }): Promise<{ error: ApiError | null }>;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from(table: string): any; // PostgREST query builder, used through a few typed helpers in online.ts
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: any; error: ApiError | null }>;
  functions: {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    invoke(name: string, opts?: { body?: unknown }): Promise<{ data: any; error: (ApiError & { context?: unknown }) | null }>;
  };
}

export interface AuthSession {
  user: { id: string; email?: string | null };
}

/** What both PostgREST and supabase-js auth errors have in common. */
export interface ApiError {
  message: string;
  name?: string;
  code?: string;
  status?: number;
}

export interface SupabaseEnv {
  url: string;
  anonKey: string;
}

/** The env the build was made with, or null (online features are then off, not broken). */
export function readEnv(env: Record<string, string | undefined> = import.meta.env): SupabaseEnv | null {
  const url = env.VITE_SUPABASE_URL?.trim();
  const anonKey = env.VITE_SUPABASE_ANON_KEY?.trim();
  return url && anonKey ? { url, anonKey } : null;
}

/**
 * Where supabase-js keeps the session (access + refresh token and the PKCE code verifier).
 * Web and dev: localStorage. In the desktop build: the OS keychain (createPlatformAuthStorage).
 */
export function createAuthStorage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = safeLocalStorage()): SupportedStorage {
  const memory = new Map<string, string>(); // when storage is blocked the session lives until the page closes
  return {
    getItem(key) {
      try {
        return storage ? storage.getItem(key) : (memory.get(key) ?? null);
      } catch {
        return memory.get(key) ?? null;
      }
    },
    setItem(key, value) {
      try {
        if (storage) storage.setItem(key, value);
        else memory.set(key, value);
      } catch {
        memory.set(key, value);
      }
    },
    removeItem(key) {
      memory.delete(key);
      try {
        storage?.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

/**
 * The desktop session store: supabase-js reads and writes through the OS keychain (via the platform), with a
 * write-through memory copy so a keychain hiccup costs the session its persistence, not its life.
 */
export function createPlatformAuthStorage(secure: SecureStorage): SupportedStorage {
  const memory = new Map<string, string>();
  return {
    async getItem(key) {
      try {
        const v = await secure.get(key);
        if (v !== null) memory.set(key, v);
        return v ?? memory.get(key) ?? null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    async setItem(key, value) {
      memory.set(key, value);
      try {
        await secure.set(key, value);
      } catch {
        /* kept in memory until the app closes */
      }
    },
    async removeItem(key) {
      memory.delete(key);
      try {
        await secure.remove(key);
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

let shared: SupabaseLike | null | undefined;

/** The one real client (null when not configured). */
export function getClient(): SupabaseLike | null {
  if (shared !== undefined) return shared;
  const env = readEnv();
  shared = env
    ? (createClient(env.url, env.anonKey, {
        auth: {
          flowType: 'pkce',
          persistSession: true,
          autoRefreshToken: true,
          // The callback route finishes the exchange itself (the redirect lands on a hash route).
          detectSessionInUrl: false,
          storage: platform.isDesktop ? createPlatformAuthStorage(platform.secureStorage) : createAuthStorage(),
        },
      }) as unknown as SupabaseLike)
    : null;
  return shared;
}
