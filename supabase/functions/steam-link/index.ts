import { createDb } from '../_shared/db.ts';
import { admin, authPort, env, rpc, serve } from '../_shared/supabase.ts';
import { steamLinkHandler } from './handler.ts';

serve(steamLinkHandler({ auth: authPort(), db: createDb(rpc(admin())), fetch: (url, init) => fetch(url, init), env }));
