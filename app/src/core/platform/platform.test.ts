import { describe, expect, it, vi, afterEach } from 'vitest';
import { isDesktop, platform, selectPlatform, setPlatform } from './index';
import type { Platform } from './types';
import { createFeed } from './feed';
import { DESKTOP_REDIRECT, deepLinkToRoute } from './deeplink';
import { createWebSecureStorage, webPlatform } from './web';
import { tauriPlatform } from './tauri';

afterEach(() => setPlatform(null));

describe('selectPlatform', () => {
  it('uses the web platform without Tauri globals', () => {
    expect(selectPlatform({})).toBe(webPlatform);
    expect(selectPlatform(undefined)).toBe(webPlatform);
    expect(webPlatform.isDesktop).toBe(false);
  });

  it('uses the desktop platform when Tauri injected its internals', () => {
    expect(selectPlatform({ __TAURI_INTERNALS__: {} })).toBe(tauriPlatform);
    expect(tauriPlatform.isDesktop).toBe(true);
  });

  it('is the web platform in this test environment', () => {
    expect(platform.isDesktop).toBe(false);
    expect(isDesktop()).toBe(false);
  });

  it('forwards to whatever setPlatform installed', async () => {
    const fake: Platform = {
      ...webPlatform,
      isDesktop: true,
      pickFolder: async () => ({ path: 'C:\\Songs', name: 'Songs' }),
      readFile: async () => new Uint8Array([1, 2, 3]),
    };
    setPlatform(fake);
    expect(platform.isDesktop).toBe(true);
    expect(isDesktop()).toBe(true);
    expect(await platform.pickFolder()).toEqual({ path: 'C:\\Songs', name: 'Songs' });
    expect([...(await platform.readFile('x.mid'))]).toEqual([1, 2, 3]);
    setPlatform(null);
    expect(platform.isDesktop).toBe(false);
  });
});

describe('web platform', () => {
  it('has no native folder picker or listing, and refuses path reads', async () => {
    expect(await webPlatform.pickFolder()).toBeNull();
    expect(await webPlatform.listMidiFiles('x')).toEqual([]);
    await expect(webPlatform.readFile('x.mid')).rejects.toThrow(/desktop/i);
    expect(webPlatform.onOpenFile(() => undefined)).toBeTypeOf('function');
  });

  it('secure storage round-trips, and survives a storage that throws', async () => {
    const mem = new Map<string, string>();
    const s = createWebSecureStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });
    expect(await s.get('a')).toBeNull();
    await s.set('a', '1');
    expect(await s.get('a')).toBe('1');
    await s.remove('a');
    expect(await s.get('a')).toBeNull();

    const boom = () => {
      throw new Error('blocked');
    };
    const blocked = createWebSecureStorage({ getItem: boom, setItem: boom, removeItem: boom });
    await blocked.set('k', 'v');
    expect(await blocked.get('k')).toBe('v'); // falls back to memory
    await blocked.remove('k');
    expect(await blocked.get('k')).toBeNull();
  });

  it('opens external links in a new tab', async () => {
    const open = vi.fn();
    vi.stubGlobal('window', { open });
    await webPlatform.openExternal('https://example.com/buy');
    expect(open).toHaveBeenCalledWith('https://example.com/buy', '_blank', 'noopener,noreferrer');
    vi.unstubAllGlobals();
  });
});

describe('createFeed', () => {
  it('holds early items for the first listener only', () => {
    const feed = createFeed<string>();
    feed.push('a');
    feed.push('b');
    const first: string[] = [];
    const off = feed.subscribe((v) => first.push(v));
    expect(first).toEqual(['a', 'b']);
    feed.push('c');
    expect(first).toEqual(['a', 'b', 'c']);
    off();
    const second: string[] = [];
    feed.subscribe((v) => second.push(v));
    expect(second).toEqual([]); // the backlog was delivered once
  });

  it('keeps items that arrive while nobody listens (strict-mode remount)', () => {
    const feed = createFeed<number>();
    const off = feed.subscribe(() => undefined);
    off();
    feed.push(1);
    const got: number[] = [];
    feed.subscribe((v) => got.push(v));
    expect(got).toEqual([1]);
  });
});

describe('deepLinkToRoute', () => {
  it('maps the sign-in callback and keeps its query', () => {
    expect(DESKTOP_REDIRECT).toBe('year314://auth/callback');
    expect(deepLinkToRoute('year314://auth/callback?code=abc123')).toBe('/auth/callback?code=abc123');
    expect(deepLinkToRoute('year314://auth/callback/?error=access_denied&error_description=No')).toBe('/auth/callback?error=access_denied&error_description=No');
    expect(deepLinkToRoute('year314://auth/callback')).toBe('/auth/callback');
  });

  it('ignores everything else', () => {
    expect(deepLinkToRoute('year314://song/ks-ode')).toBeNull();
    expect(deepLinkToRoute('year314://auth/callback/../admin')).toBeNull();
    expect(deepLinkToRoute('https://evil.example/auth/callback?code=x')).toBeNull();
    expect(deepLinkToRoute('not a url')).toBeNull();
    expect(deepLinkToRoute('')).toBeNull();
  });
});
