/**
 * ghost-index-worker.mjs: stores the day's Ghost Index. Runs at 23:50 UTC.
 *
 * Reads the view ghost_index_live (the shares of the newest daily record) and saves them in ghost_index_daily
 * under the day of that record. Saving the same day twice gives the same row. It posts and sends nothing.
 */

import { createClient } from '@supabase/supabase-js';

const SB_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const sb = createClient(SB_URL, SB_KEY);

const fail = (text) => { console.error(`[ghost-index-worker] ${text}`); process.exit(1); };

const { data: live, error } = await sb.from('ghost_index_live').select('*').single();
if (error) fail(`could not read the index: ${error.message}`);
if (!live.methodology_version) fail('the view is older than this worker: apply 20270101_1400_ghost_index_from_record.sql');

const { error: saveError } = await sb.from('ghost_index_daily').upsert(live, { onConflict: 'snapshot_date' });
if (saveError) fail(`could not save: ${saveError.message}`);

// A missing record would otherwise go unnoticed here: the view then shows the day before.
const today = new Date().toISOString().slice(0, 10);
if (live.snapshot_date !== today) fail(`there is no daily record for ${today}, saved ${live.snapshot_date} again`);
console.log(`[ghost-index-worker] ${live.snapshot_date}: ${live.active_pct}% active, ${live.inactive_pct}% inactive, ${live.unknown_pct}% unknown`);
