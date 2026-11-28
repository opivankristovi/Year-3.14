import { createDb } from '../_shared/db.ts';
import { accountStore, admin, authPort, rpc, serve } from '../_shared/supabase.ts';
import { deleteAccountHandler } from './handler.ts';

serve(deleteAccountHandler({ auth: authPort(), db: createDb(rpc(admin())), account: accountStore() }));
