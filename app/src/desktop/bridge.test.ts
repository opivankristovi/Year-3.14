import { describe, expect, it, vi } from 'vitest';
import { createFeed } from '../core/platform/feed';
import { rescanSummary, setupRoute, startDesktopBridge, type BridgeToast } from './bridge';

function setup(opts: { desktop?: boolean; openPath?: (p: string) => Promise<{ songId: string; added: boolean }>; rescan?: () => Promise<{ added: number; updated: number; failed: number }> } = {}) {
  const files = createFeed<string>();
  const links = createFeed<string>();
  const navigated: string[] = [];
  const toasts: BridgeToast[] = [];
  const openPath = vi.fn(opts.openPath ?? (async (p: string) => ({ songId: `u:${p}`, added: true })));
  const rescan = vi.fn(opts.rescan ?? (async () => ({ added: 0, updated: 0, failed: 0 })));
  const stop = startDesktopBridge({
    platform: { isDesktop: opts.desktop ?? true, onOpenFile: files.subscribe, onDeepLink: links.subscribe },
    library: { openPath, rescan },
    navigate: (to) => void navigated.push(to),
    toast: (t) => void toasts.push(t),
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { files, links, navigated, toasts, openPath, rescan, stop, settle };
}

describe('desktop bridge: opened files', () => {
  it('opens a file that arrived before anyone listened (cold start) in song setup', async () => {
    const files = createFeed<string>();
    files.push('C:\\Users\\me\\tune.mid'); // argv at first launch
    const navigated: string[] = [];
    startDesktopBridge({
      platform: { isDesktop: true, onOpenFile: files.subscribe, onDeepLink: createFeed<string>().subscribe },
      library: { openPath: async () => ({ songId: 'u:abc', added: true }), rescan: async () => ({ added: 0, updated: 0, failed: 0 }) },
      navigate: (to) => void navigated.push(to),
      toast: () => undefined,
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(navigated).toEqual(['/song/u%3Aabc/setup']);
  });

  it('opens files that arrive while running (a second launch), one after another', async () => {
    const t = setup();
    t.files.push('C:\\a.mid');
    await t.settle();
    t.files.push('C:\\b.mid');
    await t.settle();
    expect(t.openPath.mock.calls.map((c) => c[0])).toEqual(['C:\\a.mid', 'C:\\b.mid']);
    expect(t.navigated).toEqual([setupRoute('u:C:\\a.mid'), setupRoute('u:C:\\b.mid')]);
  });

  it('shows a toast and does not navigate when the file cannot be opened', async () => {
    const t = setup({ openPath: async () => Promise.reject(new Error('The notes could not be read')) });
    t.files.push('C:\\bad.mid');
    await t.settle();
    expect(t.navigated).toEqual([]);
    expect(t.toasts).toEqual([{ kind: 'danger', title: 'Could not open that file', body: 'The notes could not be read' }]);
  });

  it('stops listening when torn down', async () => {
    const t = setup();
    t.stop();
    t.files.push('C:\\later.mid');
    t.links.push('year314://auth/callback?code=x');
    await t.settle();
    expect(t.openPath).toHaveBeenCalledTimes(0);
    expect(t.navigated).toEqual([]);
  });
});

describe('desktop bridge: deep links', () => {
  it('routes the sign-in callback to the callback screen with its code', async () => {
    const t = setup();
    t.links.push('year314://auth/callback?code=abc123');
    expect(t.navigated).toEqual(['/auth/callback?code=abc123']);
  });

  it('ignores links it does not know', () => {
    const t = setup();
    t.links.push('year314://settings/devices');
    t.links.push('https://example.com');
    expect(t.navigated).toEqual([]);
  });
});

describe('desktop bridge: rescan on start', () => {
  it('rescans once at start without blocking, silently when nothing changed', async () => {
    const t = setup();
    expect(t.rescan).toHaveBeenCalledTimes(1);
    await t.settle();
    expect(t.toasts).toEqual([]);
  });

  it('summarises what changed', async () => {
    const t = setup({ rescan: async () => ({ added: 3, updated: 1, failed: 0 }) });
    await t.settle();
    expect(t.toasts).toEqual([{ kind: 'success', title: 'Song folders rescanned', body: '3 songs added, 1 updated' }]);
  });

  it('warns when files could not be read, and never throws when the rescan fails', async () => {
    const warn = setup({ rescan: async () => ({ added: 0, updated: 0, failed: 2 }) });
    await warn.settle();
    expect(warn.toasts[0]).toMatchObject({ kind: 'warning', body: '2 could not be read' });
    const boom = setup({ rescan: () => Promise.reject(new Error('db')) });
    await boom.settle();
    expect(boom.toasts).toEqual([]);
  });

  it('rescanSummary pluralises', () => {
    expect(rescanSummary({ added: 1, updated: 0, failed: 0 })?.body).toBe('1 song added');
    expect(rescanSummary({ added: 0, updated: 0, failed: 0 })).toBeNull();
  });
});

describe('desktop bridge in a browser', () => {
  it('does nothing', async () => {
    const t = setup({ desktop: false });
    t.files.push('C:\\a.mid');
    await t.settle();
    expect(t.rescan).not.toHaveBeenCalled();
    expect(t.openPath).not.toHaveBeenCalled();
    expect(t.navigated).toEqual([]);
  });
});
