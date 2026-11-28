/**
 * Wires the OS to the app on desktop: files opened from Explorer, year314:// links, and the rescan on start.
 * Plain functions with injected dependencies, so the logic is tested with a fake platform and no window.
 */
import { deepLinkToRoute } from '../core/platform/deeplink';
import type { Platform } from '../core/platform';
import type { Core } from '../core/types';

export interface BridgeToast {
  kind: 'success' | 'warning' | 'danger';
  title: string;
  body?: string;
}

export interface BridgeDeps {
  platform: Pick<Platform, 'isDesktop' | 'onOpenFile' | 'onDeepLink'>;
  library: Pick<Core['library'], 'openPath' | 'rescan'>;
  navigate(to: string): void;
  toast(t: BridgeToast): void;
}

/** The route for a song the user just opened. */
export const setupRoute = (songId: string) => `/song/${encodeURIComponent(songId)}/setup`;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Summary for the toast after a start-up rescan, or null when nothing changed. */
export function rescanSummary(r: { added: number; updated: number; failed: number }): BridgeToast | null {
  if (!r.added && !r.updated && !r.failed) return null;
  const parts = [
    r.added ? `${plural(r.added, 'song')} added` : '',
    r.updated ? `${r.updated} updated` : '',
    r.failed ? `${r.failed} could not be read` : '',
  ].filter(Boolean);
  return { kind: r.failed ? 'warning' : 'success', title: 'Song folders rescanned', body: parts.join(', ') };
}

/** Starts everything and returns the undo. A no-op in the browser. */
export function startDesktopBridge(deps: BridgeDeps): () => void {
  const { platform, library, navigate, toast } = deps;
  if (!platform.isDesktop) return () => undefined;

  const offFile = platform.onOpenFile((path) => {
    library.openPath(path).then(
      (r) => navigate(setupRoute(r.songId)),
      (e: unknown) => toast({ kind: 'danger', title: 'Could not open that file', body: e instanceof Error ? e.message : undefined }),
    );
  });

  const offLink = platform.onDeepLink((url) => {
    const route = deepLinkToRoute(url);
    if (route) navigate(route);
  });

  // Not awaited: the app is usable while the folders are checked. Silent unless something changed.
  library.rescan().then(
    (r) => {
      const t = rescanSummary(r);
      if (t) toast(t);
    },
    () => undefined,
  );

  return () => {
    offFile();
    offLink();
  };
}
