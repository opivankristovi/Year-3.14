/** Screens import the core from here, and types from here or ./types. Swap the implementation below when the Rust core lands. */
import { webCore } from './web';
import type { Core, OnlineErrorCode } from './types';

export const core: Core = webCore;
export type * from './types';
export * from './split';
/** The downloadable General MIDI sound set (see sounds/gm.ts) and what its Sound screen shows. */
export { gmSounds, type GmStatus } from './sounds/gm';
export { formatMb } from './sounds/manifest';
/** True inside the desktop app. Screens use it to choose between native and browser wording; they never import Tauri. */
export { isDesktop } from './platform';

const codes: ReadonlySet<string> = new Set<OnlineErrorCode>([
  'not_configured', 'offline', 'signed_out', 'rate_limited', 'invalid_email', 'invalid_name', 'name_taken',
  'auth_failed', 'sign_out_partial', 'invalid_report', 'unknown',
]);

/** The OnlineErrorCode an error from `core.online` carries, or null for anything else. */
export function onlineErrorCode(e: unknown): OnlineErrorCode | null {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' && codes.has(c) ? (c as OnlineErrorCode) : null;
}
