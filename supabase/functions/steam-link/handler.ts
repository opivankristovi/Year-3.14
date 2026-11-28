/**
 * POST steam-link: prove that the signed-in player owns a Steam account and attach its Steam ID to their profile.
 * The ticket goes to Valve's ISteamUserAuth/AuthenticateUserTicket with the publisher key (server only, never logged:
 * Steam takes the key as a query parameter, so the request URL is never put in an error either).
 */
import { requireUser, type AuthPort } from '../_shared/auth.ts';
import type { SteamPort } from '../_shared/db.ts';
import { endpoint, HttpError, json, readJson } from '../_shared/http.ts';
import { enforce, userKey, type RateLimitPort } from '../_shared/ratelimit.ts';
import { parseBody, steamLinkSchema } from '../_shared/schemas.ts';

export const STEAM_AUTH_URL = 'https://api.steampowered.com/ISteamUserAuth/AuthenticateUserTicket/v1/';

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface SteamLinkDeps {
  auth: AuthPort;
  db: RateLimitPort & SteamPort;
  fetch: Fetch;
  env: (name: string) => string | undefined;
}

export function steamLinkHandler(deps: SteamLinkDeps) {
  return endpoint(async (req) => {
    const userId = await requireUser(req, deps.auth);
    await enforce(deps.db, userKey('steam-link', userId), 10, 60);
    const body = parseBody(steamLinkSchema, await readJson(req, 16 * 1024));

    const key = deps.env('STEAM_WEB_API_KEY');
    const appId = deps.env('STEAM_APP_ID');
    if (!key || !appId) throw new HttpError(503, 'not_configured', 'Steam sign-in is not set up on this server.');

    let res: Response;
    try {
      res = await deps.fetch(`${STEAM_AUTH_URL}?${new URLSearchParams({ key, appid: appId, ticket: body.ticket })}`, { headers: { Accept: 'application/json' } });
    } catch {
      throw new HttpError(502, 'upstream_unavailable', 'Steam did not answer. Try again later.');
    }
    if (res.status >= 500 || res.status === 429) throw new HttpError(502, 'upstream_unavailable', 'Steam is busy. Try again later.');

    let steamId: string | undefined;
    try {
      const data = (await res.json()) as { response?: { params?: { result?: string; steamid?: string } } };
      if (data.response?.params?.result === 'OK') steamId = data.response.params.steamid;
    } catch {
      // unreadable = not accepted
    }
    if (!steamId || !/^\d{17}$/.test(steamId)) throw new HttpError(400, 'invalid_ticket', 'Steam did not accept that ticket.');

    if ((await deps.db.link(userId, steamId)) === 'conflict') {
      throw new HttpError(409, 'steam_already_linked', 'That Steam account is already linked to another player.');
    }
    return json({ steamId });
  });
}
