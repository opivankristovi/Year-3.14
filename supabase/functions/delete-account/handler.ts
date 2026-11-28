/**
 * POST delete-account: GDPR erasure. Storage objects first, then the auth user, whose deletion cascades through profiles,
 * runs, user_achievements and reports.
 * If a step fails the user still exists and the same call can be repeated.
 */
import { requireUser, type AuthPort } from '../_shared/auth.ts';
import { endpoint, noContent, readJson } from '../_shared/http.ts';
import { enforce, userKey, type RateLimitPort } from '../_shared/ratelimit.ts';
import { deleteAccountSchema, parseBody } from '../_shared/schemas.ts';

export interface AccountStore {
  /** Removes every object under `replays/<userId>/`. Returns how many. */
  removeReplays(userId: string): Promise<number>;
  deleteUser(userId: string): Promise<void>;
}

export interface DeleteAccountDeps {
  auth: AuthPort;
  db: RateLimitPort;
  account: AccountStore;
}

export function deleteAccountHandler(deps: DeleteAccountDeps) {
  return endpoint(async (req) => {
    const userId = await requireUser(req, deps.auth);
    await enforce(deps.db, userKey('delete-account', userId), 3, 3600);
    parseBody(deleteAccountSchema, await readJson(req, 1024));
    await deps.account.removeReplays(userId);
    await deps.account.deleteUser(userId);
    return noContent();
  });
}

