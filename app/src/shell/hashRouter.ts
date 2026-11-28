/**
 * Hash routing for wouter (works in the browser and in a Tauri WebView): the whole location lives after "#",
 * for example "#/play/ks-ode?mode=performance&hand=both".
 *
 * wouter's bundled hash hook keeps the query in the real URL search and never clears it between screens, which would leak
 * "?song=..." into unrelated routes. This hook keeps path and query together inside the hash instead.
 */
import { useSyncExternalStore } from 'react';

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
};

const rawHash = () => window.location.hash.replace(/^#/, '');

function currentPath(): string {
  const path = rawHash().split('?')[0] ?? '';
  return path.startsWith('/') ? path : `/${path}`;
}

function currentSearch(): string {
  const i = rawHash().indexOf('?');
  return i < 0 ? '' : rawHash().slice(i + 1);
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const target = to.startsWith('/') ? to : `/${to}`;
  const url = `${window.location.pathname}${window.location.search}#${target}`;
  const oldURL = window.location.href;
  window.history[opts.replace ? 'replaceState' : 'pushState'](null, '', url);
  window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }));
}

export function useHashLocation(): [string, typeof navigate] {
  return [useSyncExternalStore(subscribe, currentPath, () => '/'), navigate];
}
useHashLocation.hrefs = (href: string) => `#${href}`;

/** The query string without the leading "?". */
export function useHashSearch(): string {
  return useSyncExternalStore(subscribe, currentSearch, () => '');
}

/** wouter uses decodeURI, leaving %3A / %2F encoded in route params; decode safely. */
export function decodeParam(raw: string | undefined): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
