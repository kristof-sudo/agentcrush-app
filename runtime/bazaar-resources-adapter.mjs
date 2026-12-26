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
 * If archiving fails, a gap is recorded, the fetched offers are kept on disk for
 * retry, an ALERT line is printed, and the public table update still proceeds.
 *
 * Memory: the index is about 56,000 offers and growing, so it is never held in memory.
 * Pages go to a file on disk (one offer per line), which the archive and the public
 * update then read in small batches.
 *
 *   --from-file PATH     replay a kept retry file instead of fetching. It carries its own run key,
 *                        times and completeness, so the archive continues the same run.
 *                        Archive only: the public table is not touched
 *   --run-key KEY        logical run key (default bazaar:<UTC start, minute>)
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
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { buildArchiveItem, archiveRun, inChunks, scopeHash, storableJson, sanitizeUrl as archiveKeyOf } from './lib/offer-history.mjs';

// ── Args ──────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const isWrite = args.includes('--write');
const maxIdx = args.indexOf('--max');
const MAX_ITEMS = maxIdx !== -1 ? (parseInt(args[maxIdx + 1], 10) || Infinity) : Infinity;
const PAGE_LIMIT = 1000;
const ENDPOINT = process.env.BAZAAR_ENDPOINT || 'https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources';
const WORKER_VERSION = 'bazaar-resources-adapter@2026-12-26.offer-history-v2';
const fromFileIdx = args.indexOf('--from-file');
const FROM_FILE = fromFileIdx !== -1 ? args[fromFileIdx + 1] : null;
const runKeyIdx = args.indexOf('--run-key');
const RUN_KEY_ARG = runKeyIdx !== -1 ? args[runKeyIdx + 1] : null;
const BATCH = 500;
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
  '/opt/agentcrush/fetchers/.env',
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

/**
 * Pages through the index and writes each usable offer to `file` as {seen_at, item}, one per line.
 * Returns the manifest even on failure, so a failed or truncated enumeration is on record.
 */
async function fetchToFile(file) {
  const m = { started_at: new Date().toISOString(), rows: 0, unique: 0, malformed: 0, repaired: 0, reported_total: null,
              pages_read: 0, last_cursor: '0', truncated: false, error: null };
  const seen = new Set();
  let offset = 0;
  const out = await fs.open(file, 'w', 0o600);
  try {
    while (true) {
      let body;
      try {
        const res = await fetch(`${ENDPOINT}?limit=${PAGE_LIMIT}&offset=${offset}`, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status} at offset ${offset}`);
        body = await res.json();
        if (!Array.isArray(body.items)) throw new Error(`Unexpected response shape at offset ${offset} — missing items[]`);
      } catch (err) {
        m.error = String(err.message || err);
        break;
      }
      m.reported_total = body.pagination?.total ?? m.reported_total;
      m.pages_read += 1;
      if (body.items.length === 0) break;
      const seenAt = new Date().toISOString();
      const lines = [];
      for (const raw of body.items) {
        if (m.rows >= MAX_ITEMS) break;
        m.rows += 1;
        if (!raw || typeof raw.resource !== 'string' || !raw.resource) { m.malformed += 1; continue; }
        const item = storableJson(raw);
        if (JSON.stringify(item) !== JSON.stringify(raw)) m.repaired += 1;
        if (seen.has(item.resource)) continue; // paging can repeat an offer; keep the first
        seen.add(item.resource);
        // readline also splits on U+2028 and U+2029, so they have to be escaped inside a line
        lines.push(`${JSON.stringify({ seen_at: seenAt, item }).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`)}\n`);
      }
      await out.appendFile(lines.join(''));
      offset += body.items.length;
      m.last_cursor = String(offset);
      if (m.rows >= MAX_ITEMS) {
        console.log(`[bazaar-adapter] Hit --max ${MAX_ITEMS} cap, stopping pagination`);
        m.truncated = true;
        break;
      }
      if (m.reported_total != null && offset >= m.reported_total) break;
    }
    m.unique = seen.size;
    m.ended_at = new Date().toISOString();
    m.run_key = RUN_KEY_ARG || `bazaar:${m.started_at.slice(0, 16)}Z`;
    await out.appendFile(`${JSON.stringify({ manifest: m })}\n`);
  } finally {
    await out.close();
  }
  return m;
}

async function* linesOf(file) {
  const input = createReadStream(file);
  yield* readline.createInterface({ input, crlfDelay: Infinity });
}

async function* offersIn(file) {
  for await (const line of linesOf(file)) {
    const row = JSON.parse(line);
    if (row.item) yield row;
  }
}

async function manifestIn(file) {
  let last = '';
  for await (const line of linesOf(file)) last = line;
  const { manifest } = JSON.parse(last || '{}');
  if (!manifest) throw new Error(`${file} is not a complete retry file (no manifest in its last line)`);
  return manifest;
}

function completenessOf(m) {
  if (m.error) return 'failed';
  if (m.truncated) return 'truncated';
  if (m.reported_total != null && m.rows < m.reported_total * 0.98) return 'truncated';
  return 'complete';
}

async function keepRetryFile(runKey, file) {
  try {
    await fs.mkdir(RETRY_DIR, { recursive: true, mode: 0o700 });
    const kept = path.join(RETRY_DIR, `${runKey.replace(/[^A-Za-z0-9_.-]/g, '_')}.ndjson.gz`);
    await pipeline(createReadStream(file), zlib.createGzip(), createWriteStream(kept, { mode: 0o600 }));
    return kept;
  } catch (err) {
    console.error(`[bazaar-adapter] could not write retry file: ${err.message}`);
    return null;
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  // On disk next to the retry files, not in /tmp, which can be memory-backed.
  if (isWrite) await fs.mkdir(RETRY_DIR, { recursive: true, mode: 0o700 });
  const work = await fs.mkdtemp(path.join(isWrite ? RETRY_DIR : os.tmpdir(), 'collect-'));
  try {
    await collect(path.join(work, 'offers.ndjson'));
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

async function collect(file) {
  let m;
  if (FROM_FILE) {
    await pipeline(createReadStream(FROM_FILE), zlib.createGunzip(), createWriteStream(file, { mode: 0o600 }));
    m = await manifestIn(file);
    console.log(`[bazaar-adapter] Replaying ${m.run_key} from ${FROM_FILE}`);
  } else {
    console.log(`[bazaar-adapter] Fetching…`);
    m = await fetchToFile(file);
  }
  const elapsed = ((new Date(m.ended_at) - new Date(m.started_at)) / 1000).toFixed(1);
  if (m.error) console.error(`[bazaar-adapter] fetch error after ${m.pages_read} pages: ${m.error}`);
  console.log(`[bazaar-adapter] Fetched ${m.rows} items (Bazaar reports total=${m.reported_total}) in ${elapsed}s: ${m.unique} unique, ${m.malformed} malformed, ${m.repaired} with characters the database can't store (replaced)`);
  if (m.reported_total != null && m.reported_total < 100) {
    console.warn(`[bazaar-adapter] WARNING: reported total < 100 — Bazaar may be degraded.`);
  }

  // Quick sanity: AgentCrush endpoints, and a small preview for dry runs
  let ours = 0;
  const sample = [];
  for await (const { item } of offersIn(file)) {
    if (item.resource.includes('agentcrush')) { ours += 1; console.log(`  - ${item.resource}`); }
    if (isDryRun && sample.length < 3) sample.push(item);
  }
  console.log(`[bazaar-adapter] AgentCrush endpoints in Bazaar: ${ours}`);

  const completeness = completenessOf(m);
  const pagesExpected = m.reported_total != null ? Math.ceil(m.reported_total / PAGE_LIMIT) : null;
  console.log(`[bazaar-adapter] Enumeration: ${completeness} (pages ${m.pages_read}/${pagesExpected ?? '?'}, cursor ${m.last_cursor})`);

  if (isDryRun) {
    console.log(`[bazaar-adapter] Sample (first 3):`);
    console.log(JSON.stringify(sample.map(normalize).map((r) => ({
      resource_url: r.resource_url,
      type: r.type,
      x402_version: r.x402_version,
      description: r.description?.slice(0, 80) ?? null,
      accept_count: r.accepts.length,
      payload_hash: r.payload_hash.slice(0, 12) + '…',
      last_updated_at: r.last_updated_at,
    })), null, 2));
    console.log(`[bazaar-adapter] DRY-RUN complete. No DB writes.`);
    return;
  }

  // WRITE path
  // 0. Archive the offers BEFORE the destructive upsert.
  const runKey = m.run_key;
  const scope = { endpoint: ENDPOINT, page_limit: PAGE_LIMIT, filters: {} };
  const run = { logical_run_key: runKey, source: 'cdp_bazaar', started_at: m.started_at,
                worker_version: WORKER_VERSION, scope, scope_hash: scopeHash(scope) };
  const meta = { ended_at: m.ended_at, completeness,
                 pages_expected: pagesExpected, pages_read: m.pages_read,
                 rows_parsed: m.unique, failures: m.error ? 1 : 0,
                 reported_total: m.reported_total, last_cursor: m.last_cursor,
                 notes: m.error ? `fetch error: ${m.error}`.slice(0, 500) : null };
  let archive = { ok: false, skipped: true };
  if (!NO_ARCHIVE) {
    const archiveItems = (async function* () {
      for await (const { seen_at, item } of offersIn(file)) yield buildArchiveItem(item, seen_at);
    })();
    const rpc = (fn, a) => supabase.rpc(fn, a);
    const ta = Date.now();
    archive = await archiveRun({ rpc, run, items: archiveItems, meta, chunkSize: BATCH });
    console.log(`[bazaar-adapter] offer-history archive: ${archive.ok ? 'ok' : 'FAILED'} in ${((Date.now() - ta) / 1000).toFixed(1)}s ${JSON.stringify(archive.ok ? { ...archive.ingest, ...archive.finalize, disappeared_keys: undefined } : { error: archive.error })}`);
    if (!archive.ok) {
      const ref = await keepRetryFile(runKey, file);
      const { error: gapErr } = await supabase.rpc('offer_history_record_gap', {
        p_gap: { source: 'cdp_bazaar', logical_run_key: runKey, reason: archive.error.slice(0, 500), retry_batch_ref: ref },
      });
      console.error(`[bazaar-adapter] ALERT offer-history gap for ${runKey}: ${archive.error}${gapErr ? ` (gap not recorded: ${gapErr.message || JSON.stringify(gapErr)})` : ''}; retry file: ${ref || 'none'}`);
    }
  }
  if (completeness === 'failed') {
    // Same as before: a failed enumeration does not touch the public table.
    console.error('[bazaar-adapter] FATAL: enumeration failed; public table left unchanged.');
    process.exitCode = 1;
    return;
  }

  if (FROM_FILE) {
    // The run that kept this file already updated the public table; a newer run may have since.
    console.log('[bazaar-adapter] Replay: archive only, public table left alone.');
    if (!archive.ok) process.exitCode = 1;
    return;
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

  // 2. Upsert
  const now = new Date().toISOString();
  let newCount = 0;
  let changedCount = 0;
  let unchangedCount = 0;
  let revivedCount = 0;
  const seenUrls = new Set();
  for await (const batch of inChunks(offersIn(file), BATCH)) {
    const upserts = batch.map(({ item }) => {
      const r = normalize(item);
      const prev = existing.get(r.resource_url);
      if (!prev) newCount += 1;
      else if (prev.payload_hash !== r.payload_hash) changedCount += 1;
      else unchangedCount += 1;
      if (prev?.removed_at) revivedCount += 1;
      seenUrls.add(r.resource_url);
      return { ...r, last_seen_at: now, removed_at: null };
    });
    const { error } = await supabase
      .from('bazaar_resources')
      .upsert(upserts, { onConflict: 'resource_url' });
    if (error) throw new Error(`[bazaar-adapter] Upsert after ${seenUrls.size - batch.length} rows failed: ${error.message}`);
  }

  // Soft-remove. With the archive: only resources it confirmed as disappeared
  // (absent from two complete, comparable enumerations). Without it (--no-archive
  // rollback): the old rule, but never on a truncated run.
  const toRemove = [];
  if (NO_ARCHIVE) {
    if (completeness === 'complete') {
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
    for (let i = 0; i < toRemove.length; i += BATCH) {
      const batch = toRemove.slice(i, i + BATCH);
      const { error } = await supabase
        .from('bazaar_resources')
        .update({ removed_at: now })
        .in('resource_url', batch);
      if (error) throw new Error(`[bazaar-adapter] Soft-remove batch failed: ${error.message}`);
    }
  }

  console.log(`[bazaar-adapter] Summary:`);
  console.log(`  fetched (unique):  ${m.unique}`);
  console.log(`  new:               ${newCount}`);
  console.log(`  changed:           ${changedCount}`);
  console.log(`  unchanged:         ${unchangedCount}`);
  console.log(`  revived:           ${revivedCount}`);
  console.log(`  soft-removed:      ${NO_SOFT_REMOVE ? 0 : toRemove.length}${NO_SOFT_REMOVE ? ` (disabled; ${toRemove.length} pending)` : ''}`);
  console.log(`  agentcrush rows:   ${ours}`);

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
