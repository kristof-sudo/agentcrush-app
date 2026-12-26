/**
 * CDP Bazaar /discovery/resources adapter v0
 *
 * Read-only fetcher. Pulls the full Coinbase CDP Bazaar resources index
 * (https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources),
 * normalizes each item, and upserts into the `bazaar_resources` table.
 *
 * No scoring impact. No agent-facing surface. Just a normalized source table.
 *
 * Usage:
 *   node runtime/bazaar-resources-adapter.mjs --dry-run            # fetch + print summary, no DB writes
 *   node runtime/bazaar-resources-adapter.mjs --write              # upsert into Supabase
 *   node runtime/bazaar-resources-adapter.mjs --dry-run --max 500  # cap pages fetched
 *
 * Idempotent: unique on resource_url. Re-runs bump last_seen_at and
 * overwrite the normalized columns; reappearance clears `removed_at`.
 *
 * Offer history (2026-12-13): BEFORE the destructive upsert,
 * the normalized batch is archived to the private offer_history schema
 * (collection_runs / offer_versions / offer_observations / presence_events) via
 * service_role-only RPCs. `removed_at` is now set only for resources the archive
 * confirms as disappeared (absent from two complete, comparable enumerations).
 * Truncated (--max), failed or un-archived runs never soft-remove anything.
 * If archiving fails, a gap is recorded, the normalized batch is kept on disk for
 * retry, an ALERT line is printed, and the public table update still proceeds.
 *
 *   --from-file PATH     use an already-downloaded items array (JSON) instead of fetching
 *   --run-key KEY        logical run key (default bazaar:<UTC start, minute>); reuse to retry
 *   --no-archive         rollback switch: skip the archive and restore the old removal rule
 *   --no-soft-remove     compute removals but do not write them (also env BAZAAR_SOFT_REMOVE=0);
 *                        used until the first live collection has been validated by hand
 *
 * Env:
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  (write mode only)
 *   Same .env loading conventions as runtime/ajsa/ajsa-ingest-worker.mjs.
 */

import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildArchiveItem, archiveRun, scopeHash, sanitizeUrl as archiveKeyOf } from './lib/offer-history.mjs';

// ── Args ──────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const isWrite = args.includes('--write');
const maxIdx = args.indexOf('--max');
const MAX_ITEMS = maxIdx !== -1 ? (parseInt(args[maxIdx + 1], 10) || Infinity) : Infinity;
const PAGE_LIMIT = 1000;
const ENDPOINT = process.env.BAZAAR_ENDPOINT || 'https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources';
const WORKER_VERSION = 'bazaar-resources-adapter@2026-12-13.offer-history-v1';
const fromFileIdx = args.indexOf('--from-file');
const FROM_FILE = fromFileIdx !== -1 ? args[fromFileIdx + 1] : null;
const runKeyIdx = args.indexOf('--run-key');
const RUN_KEY_ARG = runKeyIdx !== -1 ? args[runKeyIdx + 1] : null;
const NO_ARCHIVE = args.includes('--no-archive');
const NO_SOFT_REMOVE = args.includes('--no-soft-remove') || process.env.BAZAAR_SOFT_REMOVE === '0';
const RETRY_DIR = process.env.OFFER_HISTORY_RETRY_DIR || '/var/lib/agentcrush/offer-history-retry';

if (!isDryRun && !isWrite) {
  console.error('[bazaar-adapter] ERROR: Must specify --dry-run or --write.');
  process.exit(1);
}
if (isDryRun && isWrite) {
  console.error('[bazaar-adapter] ERROR: Cannot combine --dry-run and --write.');
  process.exit(1);
}

const MODE = isDryRun ? 'DRY-RUN' : 'WRITE';
console.log(`[bazaar-adapter] Mode: ${MODE}  Endpoint: ${ENDPOINT}`);
if (MAX_ITEMS !== Infinity) console.log(`[bazaar-adapter] Capping at ${MAX_ITEMS} items`);

// ── Env loading (write mode only) ─────────────────────────────────────────────

const ENV_CANDIDATES = [
  '/opt/agentcrush/scanner/.env',
  '/opt/agentcrush/selector/.env',
  '/opt/agentcrush/briefing/.env',
  '/opt/agentcrush/copydesk/.env',
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '.env'),
];

function parseEnv(text) {
  const out = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

async function loadSupabaseEnv() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  for (const envPath of ENV_CANDIDATES) {
    let text;
    try { text = await fs.readFile(envPath, 'utf8'); } catch { continue; }
    const parsed = parseEnv(text);
    if (parsed.SUPABASE_URL && parsed.SUPABASE_SERVICE_ROLE_KEY) {
      for (const [k, v] of Object.entries(parsed)) {
        if (!process.env[k]) process.env[k] = v;
      }
      console.log(`[bazaar-adapter] Loaded env from ${envPath}`);
      return;
    }
  }
  throw new Error(
    `[bazaar-adapter] Could not find SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in:\n  ${ENV_CANDIDATES.join('\n  ')}`
  );
}

let supabase = null;
if (isWrite) {
  await loadSupabaseEnv();
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('[bazaar-adapter] ERROR: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing.');
    process.exit(1);
  }
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Canonical JSON for stable hashing — recursively sort object keys.
function canonicalize(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const out = {};
  for (const k of Object.keys(value).sort()) out[k] = canonicalize(value[k]);
  return out;
}

function hashPayload(obj) {
  const canonical = JSON.stringify(canonicalize(obj));
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function normalize(item) {
  const bazaarInfo = item?.extensions?.bazaar?.info ?? null;
  const declaredSchema = bazaarInfo?.schema ?? null;
  return {
    resource_url: item.resource,
    type: item.type ?? null,
    x402_version: typeof item.x402Version === 'number' ? item.x402Version : null,
    description: item.description ?? null,
    accepts: Array.isArray(item.accepts) ? item.accepts : [],
    declared_schema: declaredSchema,
    bazaar_info: bazaarInfo,
    quality: item.quality ?? null,
    last_updated_at: item.lastUpdated ?? null,
    raw_payload: item,
    payload_hash: hashPayload(item),
  };
}

async function fetchAllResources() {
  // Returns a manifest even on failure, so a failed or truncated enumeration is on record.
  let offset = 0;
  let total = null;
  let pagesRead = 0;
  let error = null;
  let truncated = false;
  const all = [];
  const pageTimes = [];
  if (FROM_FILE) {
    const items = JSON.parse(await fs.readFile(FROM_FILE, 'utf8'));
    const list = Array.isArray(items) ? items : items.items;
    return { items: list.slice(0, MAX_ITEMS), reportedTotal: list.length, pagesRead: 1,
             pagesExpected: 1, lastCursor: String(list.length), truncated: MAX_ITEMS < list.length,
             error: null, pageTimes: [new Date().toISOString()] };
  }
  while (true) {
    const url = `${ENDPOINT}?limit=${PAGE_LIMIT}&offset=${offset}`;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} at offset ${offset}`);
      const body = await res.json();
      if (!Array.isArray(body.items)) throw new Error(`Unexpected response shape at offset ${offset} — missing items[]`);
      total = body.pagination?.total ?? total;
      const seenAt = new Date().toISOString();
      for (const it of body.items) { all.push(it); pageTimes.push(seenAt); }
      pagesRead += 1;
      if (body.items.length === 0) break;
      offset += body.items.length;
    } catch (err) {
      error = String(err.message || err);
      break;
    }
    if (total != null && offset >= total) break;
    if (all.length >= MAX_ITEMS) {
      console.log(`[bazaar-adapter] Hit --max ${MAX_ITEMS} cap, stopping pagination`);
      truncated = true;
      break;
    }
  }
  return {
    items: all.slice(0, MAX_ITEMS), pageTimes: pageTimes.slice(0, MAX_ITEMS), reportedTotal: total,
    pagesRead, pagesExpected: total != null ? Math.ceil(total / PAGE_LIMIT) : null,
    lastCursor: String(offset), truncated, error,
  };
}

function completenessOf(f, rowCount) {
  if (f.error) return 'failed';
  if (f.truncated) return 'truncated';
  if (f.reportedTotal != null && rowCount < f.reportedTotal * 0.98) return 'truncated';
  return 'complete';
}

async function keepRetryBatch(runKey, payload) {
  try {
    await fs.mkdir(RETRY_DIR, { recursive: true, mode: 0o700 });
    const file = path.join(RETRY_DIR, `${runKey.replace(/[^A-Za-z0-9_.-]/g, '_')}.json.gz`);
    await fs.writeFile(file, zlib.gzipSync(JSON.stringify(payload)), { mode: 0o600 });
    return file;
  } catch (err) {
    console.error(`[bazaar-adapter] could not write retry batch: ${err.message}`);
    return null;
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`[bazaar-adapter] Fetching…`);
  const t0 = Date.now();
  const startedAt = new Date(t0).toISOString();
  const fetched = await fetchAllResources();
  const { items, reportedTotal } = fetched;
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  if (fetched.error) console.error(`[bazaar-adapter] fetch error after ${fetched.pagesRead} pages: ${fetched.error}`);
  console.log(`[bazaar-adapter] Fetched ${items.length} items (Bazaar reports total=${reportedTotal}) in ${elapsed}s`);

  if (reportedTotal != null && reportedTotal < 100) {
    console.warn(`[bazaar-adapter] WARNING: reported total < 100 — Bazaar may be degraded.`);
  }

  // Normalize
  const records = [];
  const skipped = [];
  const archiveByUrl = new Map();
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    if (!item || typeof item.resource !== 'string' || !item.resource) {
      skipped.push(item);
      continue;
    }
    records.push(normalize(item));
    archiveByUrl.set(item.resource, buildArchiveItem(item, fetched.pageTimes?.[idx] || startedAt));
  }
  // Dedupe on resource_url within this fetch (keep last occurrence)
  const byUrl = new Map();
  for (const r of records) byUrl.set(r.resource_url, r);
  const unique = Array.from(byUrl.values());

  // Quick sanity: AgentCrush endpoints
  const ourEndpoints = unique.filter((r) => r.resource_url.includes('agentcrush'));
  console.log(`[bazaar-adapter] AgentCrush endpoints in Bazaar: ${ourEndpoints.length}`);
  for (const r of ourEndpoints) console.log(`  - ${r.resource_url}`);

  console.log(`[bazaar-adapter] Normalized: ${unique.length} unique (skipped ${skipped.length} malformed)`);

  const completeness = completenessOf(fetched, items.length);
  console.log(`[bazaar-adapter] Enumeration: ${completeness} (pages ${fetched.pagesRead}/${fetched.pagesExpected ?? '?'}, cursor ${fetched.lastCursor})`);

  if (isDryRun) {
    // Print a small preview
    const sample = unique.slice(0, 3).map((r) => ({
      resource_url: r.resource_url,
      type: r.type,
      x402_version: r.x402_version,
      description: r.description?.slice(0, 80) ?? null,
      accept_count: r.accepts.length,
      payload_hash: r.payload_hash.slice(0, 12) + '…',
      last_updated_at: r.last_updated_at,
    }));
    console.log(`[bazaar-adapter] Sample (first 3):`);
    console.log(JSON.stringify(sample, null, 2));
    console.log(`[bazaar-adapter] DRY-RUN complete. No DB writes.`);
    return;
  }

  // WRITE path
  // 0. Archive the normalized batch BEFORE the destructive upsert.
  const runKey = RUN_KEY_ARG || `bazaar:${startedAt.slice(0, 16)}Z`;
  const scope = { endpoint: ENDPOINT, page_limit: PAGE_LIMIT, filters: {} };
  const run = { logical_run_key: runKey, source: 'cdp_bazaar', started_at: startedAt,
                worker_version: WORKER_VERSION, scope, scope_hash: scopeHash(scope) };
  const meta = { ended_at: new Date().toISOString(), completeness,
                 pages_expected: fetched.pagesExpected, pages_read: fetched.pagesRead,
                 rows_parsed: unique.length, failures: fetched.error ? 1 : 0,
                 reported_total: reportedTotal, last_cursor: fetched.lastCursor,
                 notes: fetched.error ? `fetch error: ${fetched.error}`.slice(0, 500) : null };
  let archive = { ok: false, skipped: true };
  if (!NO_ARCHIVE) {
    const archiveItems = Array.from(archiveByUrl.values()).filter(Boolean);
    const rpc = (fn, a) => supabase.rpc(fn, a);
    const ta = Date.now();
    archive = await archiveRun({ rpc, run, items: archiveItems, meta });
    console.log(`[bazaar-adapter] offer-history archive: ${archive.ok ? 'ok' : 'FAILED'} in ${((Date.now() - ta) / 1000).toFixed(1)}s ${JSON.stringify(archive.ok ? { ...archive.ingest, ...archive.finalize, disappeared_keys: undefined } : { error: archive.error })}`);
    if (!archive.ok) {
      const ref = await keepRetryBatch(runKey, { run, meta, items: archiveItems });
      const { error: gapErr } = await supabase.rpc('offer_history_record_gap', {
        p_gap: { source: 'cdp_bazaar', logical_run_key: runKey, reason: archive.error.slice(0, 500), retry_batch_ref: ref },
      });
      console.error(`[bazaar-adapter] ALERT offer-history gap for ${runKey}: ${archive.error}${gapErr ? ` (gap not recorded: ${gapErr.message || JSON.stringify(gapErr)})` : ''}; retry batch: ${ref || 'none'}`);
    }
  }
  if (completeness === 'failed') {
    // Same as before: a failed enumeration does not touch the public table.
    console.error('[bazaar-adapter] FATAL: enumeration failed; public table left unchanged.');
    process.exit(1);
  }

  // 1. Load existing rows (resource_url, payload_hash, removed_at) to compute diff.
  const existing = new Map();
  {
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('bazaar_resources')
        .select('id,resource_url,payload_hash,removed_at')
        .order('id', { ascending: true })   // stable paging: without ORDER BY pages overlap/skip rows
        .range(from, from + pageSize - 1);
      if (error) throw new Error(`[bazaar-adapter] Supabase select failed: ${error.message}`);
      if (!data || data.length === 0) break;
      for (const row of data) existing.set(row.resource_url, row);
      if (data.length < pageSize) break;
      from += pageSize;
    }
  }

  const now = new Date().toISOString();
  let newCount = 0;
  let changedCount = 0;
  let unchangedCount = 0;
  let revivedCount = 0;
  const upserts = [];
  for (const r of unique) {
    const prev = existing.get(r.resource_url);
    if (!prev) {
      newCount += 1;
    } else if (prev.payload_hash !== r.payload_hash) {
      changedCount += 1;
    } else {
      unchangedCount += 1;
    }
    if (prev?.removed_at) revivedCount += 1;
    upserts.push({
      resource_url: r.resource_url,
      type: r.type,
      x402_version: r.x402_version,
      description: r.description,
      accepts: r.accepts,
      declared_schema: r.declared_schema,
      bazaar_info: r.bazaar_info,
      quality: r.quality,
      last_updated_at: r.last_updated_at,
      raw_payload: r.raw_payload,
      payload_hash: r.payload_hash,
      last_seen_at: now,
      removed_at: null,
    });
  }

  // Upsert in batches
  const batchSize = 500;
  for (let i = 0; i < upserts.length; i += batchSize) {
    const batch = upserts.slice(i, i + batchSize);
    const { error } = await supabase
      .from('bazaar_resources')
      .upsert(batch, { onConflict: 'resource_url' });
    if (error) throw new Error(`[bazaar-adapter] Upsert batch ${i} failed: ${error.message}`);
  }

  // Soft-remove. With the archive: only resources it confirmed as disappeared
  // (absent from two complete, comparable enumerations). Without it (--no-archive
  // rollback): the old rule, but never on a truncated run.
  const toRemove = [];
  if (NO_ARCHIVE) {
    if (completeness === 'complete') {
      const seenUrls = new Set(unique.map((r) => r.resource_url));
      for (const [url, row] of existing.entries()) {
        if (!seenUrls.has(url) && !row.removed_at) toRemove.push(url);
      }
    }
  } else if (archive.ok) {
    const keyToUrl = new Map();
    for (const url of existing.keys()) keyToUrl.set(archiveKeyOf(url), url);
    for (const key of archive.finalize?.disappeared_keys || []) {
      const url = keyToUrl.get(key);
      if (url && !existing.get(url)?.removed_at) toRemove.push(url);
    }
  } else {
    console.warn('[bazaar-adapter] archive unavailable — skipping soft-removal this run (unknown presence).');
  }
  if (toRemove.length > 0 && NO_SOFT_REMOVE) {
    console.log(`[bazaar-adapter] soft-removal DISABLED: would remove ${toRemove.length} (sample: ${toRemove.slice(0, 3).join(', ')})`);
  } else if (toRemove.length > 0) {
    for (let i = 0; i < toRemove.length; i += batchSize) {
      const batch = toRemove.slice(i, i + batchSize);
      const { error } = await supabase
        .from('bazaar_resources')
        .update({ removed_at: now })
        .in('resource_url', batch);
      if (error) throw new Error(`[bazaar-adapter] Soft-remove batch failed: ${error.message}`);
    }
  }

  console.log(`[bazaar-adapter] Summary:`);
  console.log(`  fetched (unique):  ${unique.length}`);
  console.log(`  new:               ${newCount}`);
  console.log(`  changed:           ${changedCount}`);
  console.log(`  unchanged:         ${unchangedCount}`);
  console.log(`  revived:           ${revivedCount}`);
  console.log(`  soft-removed:      ${NO_SOFT_REMOVE ? 0 : toRemove.length}${NO_SOFT_REMOVE ? ` (disabled; ${toRemove.length} pending)` : ''}`);
  console.log(`  agentcrush rows:   ${ourEndpoints.length}`);

  // Exit non-zero so the server's failed-job alert catches a day without a full archive.
  // A deliberate --max or --no-archive run is not a failure.
  if ((!NO_ARCHIVE && !archive.ok) || (completeness !== 'complete' && MAX_ITEMS === Infinity)) {
    console.error(`[bazaar-adapter] FAILED: no complete archived collection this run (enumeration ${completeness}, archive ${archive.ok ? 'ok' : 'not ok'}).`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[bazaar-adapter] FATAL:', err.message);
  process.exit(1);
});
