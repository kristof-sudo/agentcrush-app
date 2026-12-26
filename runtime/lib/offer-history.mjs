/**
 * Offer history — pure helpers (no I/O except the injected rpc in archiveRun).
 *
 * Turns one raw CDP Bazaar /discovery/resources item into:
 *   - a stable source key          (resource URL, credential-looking query values hashed)
 *   - a sanitized offer projection  (what was promised: description, schema, protocol,
 *                                    payment options in original units) + its hash
 *   - a raw hash                    (whole item, incl. rolling fields — change detector only)
 *   - observation fields            (source timestamp + marketplace-reported demand, null if absent)
 *
 * The projection hash deliberately excludes fetch times, lastUpdated, quality counters and
 * per-request ephemera (paymentId, expiresAt), so it changes only when the offer changes.
 * Arrays keep their order (accepts[] order is meaningful: it is the payer's preference list);
 * object keys are sorted for deterministic JSON.
 */
import crypto from 'node:crypto';

export const PROJECTION_VERSION = 1;

const SECRET_KEY_RE = /^(api[-_]?key|apikey|key|token|access[-_]?token|auth|authorization|secret|client[-_]?secret|password|passwd|pwd|sig|signature|session|jwt|bearer|x-api-key|private[-_]?key)$/i;
const EPHEMERAL_ACCEPT_KEYS = new Set(['paymentId', 'expiresAt']);

/**
 * PostgreSQL can't store NUL characters or unpaired surrogates in jsonb, and one such offer used to stop a whole
 * collection. Each is replaced by U+FFFD, so the text still shows that something was there.
 */
export function storableJson(value) {
  if (typeof value === 'string') return value.toWellFormed().replaceAll('\u0000', '\uFFFD');
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(storableJson);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [storableJson(k), storableJson(v)]));
}

/** Groups an iterable or async iterable into arrays of at most `size`, holding one group at a time. */
export async function* inChunks(items, size) {
  let chunk = [];
  for await (const item of items) {
    chunk.push(item);
    if (chunk.length === size) { yield chunk; chunk = []; }
  }
  if (chunk.length) yield chunk;
}

export function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

export function canonicalize(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const out = {};
  for (const k of Object.keys(value).sort()) {
    if (value[k] === undefined) continue;
    out[k] = canonicalize(value[k]);
  }
  return out;
}

export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

/** Replace credential-looking query values with a short hash (keeps keys distinct, stores no secret). */
export function sanitizeUrl(raw) {
  if (typeof raw !== 'string') return raw;
  let u;
  try { u = new URL(raw); } catch { return raw; }
  let changed = false;
  if (u.username || u.password) { u.username = ''; u.password = ''; changed = true; }
  for (const [k, v] of [...u.searchParams.entries()]) {
    if (SECRET_KEY_RE.test(k)) {
      u.searchParams.set(k, `redacted-${sha256(v).slice(0, 12)}`);
      changed = true;
    }
  }
  return changed ? u.toString() : raw;
}

/** Recursively drop secret-looking keys and sanitize URL-looking strings. */
export function stripSecrets(value) {
  if (typeof value === 'string') return /^https?:\/\//i.test(value) ? sanitizeUrl(value) : value;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(stripSecrets);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(k)) continue;
    out[k] = stripSecrets(v);
  }
  return out;
}

function projectAccept(a) {
  if (!a || typeof a !== 'object') return a;
  const out = {};
  for (const [k, v] of Object.entries(a)) {
    if (EPHEMERAL_ACCEPT_KEYS.has(k)) continue;
    out[k] = v;
  }
  return stripSecrets(out);
}

/**
 * The permitted, reconstructable offer. Payment amounts stay in original atomic units
 * (amount / maxAmountRequired as strings) with scheme, asset, network and the public
 * recipient (payTo) — no conversion, no rounding.
 */
export function projectBazaarOffer(item) {
  const info = item?.extensions?.bazaar?.info ?? null;
  return canonicalize({
    resource: sanitizeUrl(item.resource),
    type: item.type ?? null,
    x402_version: typeof item.x402Version === 'number' ? item.x402Version : null,
    description: item.description ?? null,
    service_name: item.serviceName ?? null,
    tags: Array.isArray(item.tags) ? item.tags : null,
    declared: info ? stripSecrets(info) : null,
    accepts: Array.isArray(item.accepts) ? item.accepts.map(projectAccept) : [],
  });
}

function intOrNull(v) {
  return Number.isFinite(v) ? Math.trunc(v) : null;
}
function tsOrNull(v) {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** One archive row for offer_history_ingest_batch. Returns null for malformed items. */
export function buildArchiveItem(item, observedAtIso) {
  if (!item || typeof item.resource !== 'string' || !item.resource) return null;
  const projection = projectBazaarOffer(item);
  const q = item.quality && typeof item.quality === 'object' ? item.quality : {};
  return {
    key: sanitizeUrl(item.resource),
    offer_hash: sha256(canonicalJson(projection)),
    projection,
    projection_version: PROJECTION_VERSION,
    raw_hash: sha256(canonicalJson(item)),
    observed_at: observedAtIso,
    source_updated_at: tsOrNull(item.lastUpdated),
    l30d_unique_payers: intOrNull(q.l30DaysUniquePayers),
    l30d_total_calls: intOrNull(q.l30DaysTotalCalls),
    last_called_at: tsOrNull(q.lastCalledAt),
  };
}

export function scopeHash(scope) {
  return sha256(canonicalJson(scope)).slice(0, 16);
}

/**
 * Archive one run: ingest in chunks, then finalize. Never throws — returns
 * {ok, ingest, finalize, error}. The caller decides what to do on !ok (record a gap,
 * keep a retry batch, skip destructive steps) without breaking the public table update.
 *
 * items may be an array or an async iterable; only one chunk is held at a time.
 * rpc(name, args) must return {data, error} (supabase-js shape).
 */
export async function archiveRun({ rpc, run, items, meta, chunkSize = 2000 }) {
  const ingest = { new_resources: 0, new_versions: 0, new_observations: 0, chunks: 0 };
  try {
    for await (const chunk of inChunks(items, chunkSize)) {
      const { data, error } = await rpc('offer_history_ingest_batch', { p_run: run, p_items: chunk });
      if (error) throw new Error(`ingest chunk ${ingest.chunks * chunkSize}: ${error.message || JSON.stringify(error)}`);
      ingest.new_resources += data.new_resources;
      ingest.new_versions += data.new_versions;
      ingest.new_observations += data.new_observations;
      ingest.chunks += 1;
    }
    if (ingest.chunks === 0) {
      // still register the run so an empty/failed enumeration is on record
      const { error } = await rpc('offer_history_ingest_batch', { p_run: run, p_items: [] });
      if (error) throw new Error(`register run: ${error.message || JSON.stringify(error)}`);
    }
    const { data: fin, error: finErr } = await rpc('offer_history_finalize_run', {
      p_logical_run_key: run.logical_run_key, p_meta: meta,
    });
    if (finErr) throw new Error(`finalize: ${finErr.message || JSON.stringify(finErr)}`);
    return { ok: true, ingest, finalize: fin };
  } catch (err) {
    return { ok: false, ingest, error: String(err.message || err) };
  }
}
