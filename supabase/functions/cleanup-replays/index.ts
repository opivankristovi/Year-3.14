import { createDb } from '../_shared/db.ts';
import { admin, env, replayBucket, rpc, serve } from '../_shared/supabase.ts';
import { cleanupReplaysHandler } from './handler.ts';

serve(cleanupReplaysHandler({ env, db: createDb(rpc(admin())), bucket: replayBucket(), now: () => new Date() }));
