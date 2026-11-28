import { createDb } from '../_shared/db.ts';
import { admin, authPort, replayStore, rpc, serve } from '../_shared/supabase.ts';
import { submitRunHandler } from './handler.ts';

serve(
  submitRunHandler({
    auth: authPort(),
    db: createDb(rpc(admin())),
    replays: replayStore(),
    now: () => new Date(),
    randomUUID: () => crypto.randomUUID(),
  }),
);
