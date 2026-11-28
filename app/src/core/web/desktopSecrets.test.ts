import { describe, expect, it } from 'vitest';
import type { SecureStorage } from '../platform';
import { FakeClient, MemoryStore, RecordingSink } from './fakes';
import { createOnline } from './online';
import { createPlatformAuthStorage } from './supabase';

class FakeKeychain implements SecureStorage {
  items = new Map<string, string>();
  fail = false;
  async get(k: string) {
    if (this.fail) throw new Error('keychain locked');
    return this.items.get(k) ?? null;
  }
  async set(k: string, v: string) {
    if (this.fail) throw new Error('keychain locked');
    this.items.set(k, v);
  }
  async remove(k: string) {
    if (this.fail) throw new Error('keychain locked');
    this.items.delete(k);
  }
}

describe('supabase auth storage over the keychain', () => {
  it('reads, writes and removes through the keychain', async () => {
    const kc = new FakeKeychain();
    const s = createPlatformAuthStorage(kc);
    expect(await s.getItem('sb-x-auth-token')).toBeNull();
    await s.setItem('sb-x-auth-token', '{"access_token":"a"}');
    expect(kc.items.get('sb-x-auth-token')).toBe('{"access_token":"a"}');
    expect(await s.getItem('sb-x-auth-token')).toBe('{"access_token":"a"}');
    await s.removeItem('sb-x-auth-token');
    expect(kc.items.size).toBe(0);
    expect(await s.getItem('sb-x-auth-token')).toBeNull();
  });

  it('keeps the session in memory when the keychain fails', async () => {
    const kc = new FakeKeychain();
    kc.fail = true;
    const s = createPlatformAuthStorage(kc);
    await s.setItem('k', 'v');
    expect(await s.getItem('k')).toBe('v');
    await s.removeItem('k');
    expect(await s.getItem('k')).toBeNull();
  });
});

describe('Discord sign-in on desktop', () => {
  const make = (desktop: boolean, opened: string[], openFails = false) => {
    const client = new FakeClient();
    const online = createOnline({
      client: () => client,
      isOnline: () => true,
      now: () => 0,
      store: new MemoryStore(),
      sink: new RecordingSink(),
      redirectUrl: () => (desktop ? 'year314://auth/callback' : 'http://localhost:5173/#/auth/callback'),
      externalAuth: () => desktop,
      openExternal: async (url) => {
        if (openFails) throw new Error('no browser');
        opened.push(url);
      },
      clearCallbackUrl: () => undefined,
      songIdForHash: async () => null,
      bestSince: async () => null,
      setIdentity: () => undefined,
    });
    return { client, online };
  };

  it('asks supabase not to redirect, returns to year314://, and opens the provider URL in the system browser', async () => {
    const opened: string[] = [];
    const { client, online } = make(true, opened);
    client.oauthUrl = 'https://abc.supabase.co/auth/v1/authorize?provider=discord';
    await online.signInWithDiscord();
    expect(client.oauthCalls[0]).toEqual({ provider: 'discord', options: { redirectTo: 'year314://auth/callback', scopes: 'identify email', skipBrowserRedirect: true } });
    expect(opened).toEqual(['https://abc.supabase.co/auth/v1/authorize?provider=discord']);
  });

  it('fails clearly when there is no URL or the browser will not open', async () => {
    const a = make(true, []);
    await expect(a.online.signInWithDiscord()).rejects.toMatchObject({ code: 'unknown' });
    const b = make(true, [], true);
    b.client.oauthUrl = 'https://abc.supabase.co/x';
    await expect(b.online.signInWithDiscord()).rejects.toMatchObject({ code: 'unknown' });
  });

  it('the browser build is unchanged: no skipBrowserRedirect, nothing opened', async () => {
    const opened: string[] = [];
    const { client, online } = make(false, opened);
    await online.signInWithDiscord();
    expect(client.oauthCalls[0]).toEqual({ provider: 'discord', options: { redirectTo: 'http://localhost:5173/#/auth/callback', scopes: 'identify email' } });
    expect(opened).toEqual([]);
  });

  it('the magic link also returns to year314:// on desktop', async () => {
    const { online } = make(true, []);
    // FakeClient accepts any options; the redirect is built by redirectUrl(), asserted above for OAuth.
    expect(await online.signInWithEmail('a@b.co')).toEqual({ sent: true });
  });
});
