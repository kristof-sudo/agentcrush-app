/**
 * One-time: preserve the offers already stored in bazaar_resources as history.
 *
 * Each row's raw_payload is what we saw at last_seen_at, so it is archived with
 * observed_at = last_seen_at (never "now", never earlier). One logical run per
 * distinct last_seen_at minute, completeness 'imported' — imported runs are never
 * used to infer disappearance. Earlier states that the upsert already overwrote
 * are gone; this does not reconstruct them.
 *
 *   node runtime/offer-history-import-existing.mjs --dry-run
 *   node runtime/offer-history-import-existing.mjs --write
 *
 * Idempotent (logical run keys are deterministic). Env as bazaar-resources-adapter.
 */
import { createClient } from '@supabase/supabase-js';
import { buildArchiveItem, archiveRun, scopeHash } from './lib/offer-history.mjs';

const WRITE = process.argv.includes('--write');
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('[oh-import] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY required');
  process.exit(1);
}
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const groups = new Map(); // minute -> items
for (let from = 0; ; from += 1000) {
  const { data, error } = await sb.from('bazaar_resources')
    .select('id,raw_payload,last_seen_at').order('id', { ascending: true }).range(from, from + 999);
  if (error) throw new Error(error.message);
  if (!data.length) break;
  for (const row of data) {
    const seen = new Date(row.last_seen_at).toISOString();
    const minute = seen.slice(0, 16);
    if (!groups.has(minute)) groups.set(minute, []);
    const it = buildArchiveItem(row.raw_payload, seen);
    if (it) groups.get(minute).push(it);
  }
  if (data.length < 1000) break;
}

const scope = { endpoint: 'import:bazaar_resources.raw_payload', page_limit: null, filters: {} };
for (const [minute, items] of [...groups.entries()].sort()) {
  const startedAt = items.reduce((m, i) => (i.observed_at < m ? i.observed_at : m), items[0].observed_at);
  console.log(`[oh-import] ${minute}Z: ${items.length} offers`);
  if (!WRITE) continue;
  const run = { logical_run_key: `bazaar:import:${minute}Z`, source: 'cdp_bazaar', started_at: startedAt,
                worker_version: 'offer-history-import-existing@2026-12-13', scope, scope_hash: scopeHash(scope) };
  const meta = { ended_at: startedAt, completeness: 'imported', rows_parsed: items.length,
                 notes: 'imported from bazaar_resources.raw_payload; observed_at = last_seen_at; earlier overwritten states unrecoverable' };
  const r = await archiveRun({ rpc: (fn, a) => sb.rpc(fn, a), run, items, meta });
  console.log(`[oh-import]   ${r.ok ? 'ok' : 'FAILED'} ${JSON.stringify(r.ok ? r.ingest : r.error)}`);
  if (!r.ok) process.exitCode = 1;
}
