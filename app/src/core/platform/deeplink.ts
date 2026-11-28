/** The year314:// links the desktop app understands. Pure, so it is tested without a window. */

/** Where the sign-in providers send the user back to on desktop. Must be in the Supabase redirect allow-list. */
export const DESKTOP_REDIRECT = 'year314://auth/callback';

/**
 * The hash route a deep link maps to, or null for anything the app does not handle.
 * Only the sign-in callback is accepted; its query string (the PKCE code or the error) is carried over untouched, so the
 * existing callback screen can finish the exchange from `#/auth/callback?code=...`.
 */
export function deepLinkToRoute(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'year314:') return null;
  const target = `${url.hostname}${url.pathname}`.replace(/\/+$/, '');
  if (target !== 'auth/callback') return null;
  return `/auth/callback${url.search}`;
}
