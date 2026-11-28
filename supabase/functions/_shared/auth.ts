/** Reading the signed-in user from `Authorization: Bearer <jwt>`, and constant-time comparison. */
import { HttpError } from './http.ts';

/** Resolves a JWT to a user id, or null when it is not a valid user session (production: supabase.auth.getUser). */
export interface AuthPort {
  getUserId(jwt: string): Promise<string | null>;
}

export function bearer(req: Request): string | null {
  const h = req.headers.get('authorization');
  const m = h ? /^Bearer\s+(\S+)$/i.exec(h) : null;
  return m ? m[1]! : null;
}

/** The signed-in user's id, or a 401. */
export async function requireUser(req: Request, auth: AuthPort): Promise<string> {
  const token = bearer(req);
  if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in to do this.');
  const id = await auth.getUserId(token);
  if (!id) throw new HttpError(401, 'unauthenticated', 'Your session is not valid. Sign in again.');
  return id;
}

/** The user's id when a valid session is attached. The app's anon key is also sent as a bearer token: that is just "nobody". */
export async function optionalUser(req: Request, auth: AuthPort): Promise<string | null> {
  const token = bearer(req);
  if (!token) return null;
  try {
    return await auth.getUserId(token);
  } catch {
    return null;
  }
}

/** Compares two strings without returning early on the first differing byte. */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
