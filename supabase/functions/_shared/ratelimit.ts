/** Rate limiting on top of the Postgres function hit_rate_limit (migration 2). */
import { HttpError } from './http.ts';

export interface RateLimitPort {
  /** Counts a hit; true when it is within `max` for the current window. */
  hit(key: string, max: number, windowSeconds: number): Promise<boolean>;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Counts a hit for `key` and throws 429 when the limit is exceeded. */
export async function enforce(port: RateLimitPort, key: string, max: number, windowSeconds: number): Promise<void> {
  if (!(await port.hit(key, max, windowSeconds))) {
    throw new HttpError(429, 'rate_limited', 'Too many requests. Wait a moment and try again.', { 'Retry-After': String(windowSeconds) });
  }
}

/** Per-address keys are hashed so the table never holds an IP address. */
export async function ipKey(scope: string, ip: string): Promise<string> {
  return `${scope}:ip:${(await sha256Hex(ip)).slice(0, 32)}`;
}

export const userKey = (scope: string, userId: string) => `${scope}:user:${userId}`;
