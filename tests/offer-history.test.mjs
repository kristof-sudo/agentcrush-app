/**
 * Offer history tests.
 *
 *   node --test tests/offer-history.test.mjs
 *
 * Unit tests always run. The integration suite runs only when OH_TEST_REST_URL and
 * OH_TEST_JWT_SECRET point at a DISPOSABLE PostgREST + Postgres with the migration
 * applied (never production). All integration rows use a source 'fixture:bazaar:<nonce>' and
 * run keys prefixed 'FIXTURE:' so they can never be mistaken for observed history.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildArchiveItem, projectBazaarOffer, sanitizeUrl, canonicalJson, sha256, archiveRun, scopeHash,
} from '../runtime/lib/offer-history.mjs';

// ── fixture items ─────────────────────────────────────────────────────────────
function item({ url, amount = '1000', payTo = '0xRecipientA', calls = 10, payers = 2, lastUpdated = '2026-12-01T00:00:00Z', extra = {} }) {
  return {
    resource: url, type: 'http', x402Version: 2, description: 'FIXTURE weather lookup',
    lastUpdated,
    quality: { l30DaysTotalCalls: calls, l30DaysUniquePayers: payers, lastCalledAt: '2026-12-01T00:00:00Z' },
    extensions: { bazaar: { info: { schema: { input: { city: 'string' } } } } },
    accepts: [{ scheme: 'exact', network: 'eip155:8453', asset: '0xUSDC', amount, payTo, maxTimeoutSeconds: 60, ...extra }],
  };
}

// ── unit ──────────────────────────────────────────────────────────────────────
test('projection hash ignores rolling counters, lastUpdated and per-request ephemera', () => {
  const a = buildArchiveItem(item({ url: 'https://x.test/a', calls: 10 }), '2026-12-01T00:00:00Z');
  const b = buildArchiveItem(item({ url: 'https://x.test/a', calls: 999, payers: 50, lastUpdated: '2026-12-09T00:00:00Z',
    extra: { paymentId: 'p-123', expiresAt: '2026-12-09T00:05:00Z' } }), '2026-12-09T00:00:00Z');
  assert.equal(a.offer_hash, b.offer_hash);
  assert.notEqual(a.raw_hash, b.raw_hash);
  assert.equal(b.l30d_total_calls, 999);
});

test('price and recipient changes change the offer hash; amounts stay in original units', () => {
  const base = buildArchiveItem(item({ url: 'https://x.test/a' }), 't');
  const price = buildArchiveItem(item({ url: 'https://x.test/a', amount: '2000' }), 't');
  const recip = buildArchiveItem(item({ url: 'https://x.test/a', payTo: '0xRecipientB' }), 't');
  assert.notEqual(base.offer_hash, price.offer_hash);
  assert.notEqual(base.offer_hash, recip.offer_hash);
  assert.equal(price.projection.accepts[0].amount, '2000');
});

test('accepts[] order is meaningful; object key order is not', () => {
  const two = (first, second) => ({ ...item({ url: 'https://x.test/a' }), accepts: [first, second] });
  const p1 = { scheme: 'exact', network: 'base', amount: '1' };
  const p2 = { network: 'solana', scheme: 'exact', amount: '1' };
  const p2reordered = { amount: '1', scheme: 'exact', network: 'solana' };
  assert.equal(canonicalJson(projectBazaarOffer(two(p1, p2))), canonicalJson(projectBazaarOffer(two(p1, p2reordered))));
  assert.notEqual(canonicalJson(projectBazaarOffer(two(p1, p2))), canonicalJson(projectBazaarOffer(two(p2, p1))));
});

test('credentials in URLs and secret-looking keys are removed', () => {
  const u = sanitizeUrl('https://user:pw@api.test/x?api_key=SECRET123&city=paris');
  assert.ok(!u.includes('SECRET123') && !u.includes('pw@'));
  assert.ok(u.includes('city=paris') && u.includes('api_key=redacted-'));
  assert.equal(u, sanitizeUrl('https://user:pw@api.test/x?api_key=SECRET123&city=paris'), 'stable');
  const it = item({ url: 'https://api.test/x?token=abc', extra: { extra: { apiKey: 'zzz', name: 'USD Coin' } } });
  const a = buildArchiveItem(it, 't');
  const json = JSON.stringify(a.projection) + a.key;
  assert.ok(!json.includes('zzz') && !json.includes('token=abc'));
  assert.ok(json.includes('USD Coin'));
});

test('missing marketplace metrics stay null (never zero)', () => {
  const it = item({ url: 'https://x.test/a' });
  delete it.quality;
  const a = buildArchiveItem(it, 't');
  assert.equal(a.l30d_total_calls, null);
  assert.equal(a.l30d_unique_payers, null);
  assert.equal(a.last_called_at, null);
});

// ── integration (disposable DB only) ──────────────────────────────────────────
const REST = process.env.OH_TEST_REST_URL;
const SECRET = process.env.OH_TEST_JWT_SECRET;

function jwt(role) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}
function makeRpc(role) {
  return async (fn, args) => {
    const res = await fetch(`${REST}/rpc/${fn}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(role ? { authorization: `Bearer ${jwt(role)}` } : {}) },
      body: JSON.stringify(args),
    });
    const text = await res.text();
    if (!res.ok) return { data: null, error: { message: `HTTP ${res.status} ${text.slice(0, 200)}` } };
    return { data: JSON.parse(text), error: null };
  };
}

const scope = { endpoint: 'fixture://bazaar', page_limit: 1000, filters: {} };
const NONCE = Date.now().toString(36);
// One source per test run: the disappearance count is per source, so runs left by an
// earlier invocation on the same disposable database must not be counted here.
const SRC = `fixture:bazaar:${NONCE}`;
const A = `https://fixture.test/${NONCE}/a`, B = `https://fixture.test/${NONCE}/b`, C = `https://fixture.test/${NONCE}/c`;

async function runFixture(rpc, label, at, items, completeness = 'complete') {
  const run = { logical_run_key: `FIXTURE:${NONCE}:${label}`, source: SRC, started_at: at,
                worker_version: 'test', scope, scope_hash: scopeHash(scope) };
  const meta = { ended_at: at, completeness, pages_expected: 1, pages_read: completeness === 'truncated' ? 0 : 1,
                 rows_parsed: items.length, reported_total: 3, last_cursor: String(items.length) };
  return archiveRun({ rpc, run, items: items.map((i) => buildArchiveItem(i, at)), meta });
}

test('integration: offer history fixtures on a disposable database', { skip: !(REST && SECRET) && 'set OH_TEST_REST_URL + OH_TEST_JWT_SECRET (disposable only)' }, async (t) => {
  const rpc = makeRpc('service_role');

  await t.test('anon cannot call the private RPCs', async () => {
    const r = await makeRpc(null)('offer_history_as_of', { p_source: SRC, p_key: A, p_at: '2026-12-01T00:00:00Z' });
    assert.ok(r.error, 'anon must be refused');
  });

  // Same calendar day, UTC
  const T = (h) => `2026-12-01T${String(h).padStart(2, '0')}:00:00Z`;

  await t.test('first observation', async () => {
    const r = await runFixture(rpc, 'R1', T(1), [item({ url: A }), item({ url: B }), item({ url: C })]);
    assert.ok(r.ok, r.error);
    assert.equal(r.ingest.new_resources, 3);
    assert.equal(r.finalize.first_seen, 3);
  });

  await t.test('unchanged retry of the same logical run is idempotent', async () => {
    const r = await runFixture(rpc, 'R1', T(1), [item({ url: A }), item({ url: B }), item({ url: C })]);
    assert.ok(r.ok, r.error);
    assert.deepEqual([r.ingest.new_resources, r.ingest.new_versions, r.ingest.new_observations], [0, 0, 0]);
    assert.equal(r.finalize.first_seen, 0);
  });

  await t.test('price change and recipient change create new versions', async () => {
    const r = await runFixture(rpc, 'R2', T(3), [item({ url: A, amount: '2000' }), item({ url: B, payTo: '0xRecipientB' }), item({ url: C })]);
    assert.ok(r.ok, r.error);
    assert.equal(r.ingest.new_versions, 2);
    assert.equal(r.finalize.disappeared, 0);
  });

  await t.test('missing page (truncated run) infers no disappearance', async () => {
    const r = await runFixture(rpc, 'R3', T(5), [item({ url: A, amount: '2000' })], 'truncated');
    assert.ok(r.ok, r.error);
    assert.equal(r.finalize.disappeared, 0);
  });

  await t.test('one complete absence is not a disappearance', async () => {
    const r = await runFixture(rpc, 'R4', T(7), [item({ url: A, amount: '2000' }), item({ url: B, payTo: '0xRecipientB' })]);
    assert.ok(r.ok, r.error);
    assert.equal(r.finalize.disappeared, 0);
  });

  await t.test('second complete absence confirms disappearance', async () => {
    const r = await runFixture(rpc, 'R5', T(9), [item({ url: A, amount: '2000' }), item({ url: B, payTo: '0xRecipientB' })]);
    assert.ok(r.ok, r.error);
    assert.equal(r.finalize.disappeared, 1);
    assert.deepEqual(r.finalize.disappeared_keys, [C]);
  });

  await t.test('return after disappearance is recorded as reappearance', async () => {
    const r = await runFixture(rpc, 'R6', T(11), [item({ url: A, amount: '2000' }), item({ url: B, payTo: '0xRecipientB' }), item({ url: C })]);
    assert.ok(r.ok, r.error);
    assert.equal(r.finalize.reappeared, 1);
  });

  await t.test('same-day A → B → A keeps the sequence and reuses version A', async () => {
    const r = await runFixture(rpc, 'R7', T(13), [item({ url: A, amount: '1000' }), item({ url: B, payTo: '0xRecipientB' }), item({ url: C })]);
    assert.ok(r.ok, r.error);
    assert.equal(r.ingest.new_versions, 0, 'price 1000 offer already known');
    const seq = [];
    for (const h of [1, 3, 5, 7, 9, 11, 13]) {
      const { data } = await rpc('offer_history_as_of', { p_source: SRC, p_key: A, p_at: T(h) });
      seq.push(data.offer.accepts[0].amount);
    }
    assert.deepEqual(seq, ['1000', '2000', '2000', '2000', '2000', '2000', '1000']);
  });

  await t.test('as-of query returns the exact known offer and evidence age', async () => {
    const { data } = await rpc('offer_history_as_of', { p_source: SRC, p_key: B, p_at: '2026-12-01T04:30:00Z' });
    assert.equal(data.status, 'last_known');
    assert.equal(data.offer.accepts[0].payTo, '0xRecipientB');
    assert.equal(data.evidence_age_seconds, 5400);  // observed 03:00, asked 04:30
    assert.equal(data.evidence_run, `FIXTURE:${NONCE}:R2`);
    const before = await rpc('offer_history_as_of', { p_source: SRC, p_key: B, p_at: '2026-11-30T23:00:00Z' });
    assert.equal(before.data.status, 'no_record', 'never manufacture earlier history');
    const gone = await rpc('offer_history_as_of', { p_source: SRC, p_key: C, p_at: '2026-12-01T10:00:00Z' });
    assert.equal(gone.data.status, 'disappeared');
    assert.equal(gone.data.complete_runs_since_without_it, 2);
  });

  await t.test('archive failure → ok:false (caller records a gap), nothing thrown', async () => {
    const broken = async () => ({ data: null, error: { message: 'simulated outage' } });
    const r = await runFixture(broken, 'R8', T(15), [item({ url: A })]);
    assert.equal(r.ok, false);
    assert.match(r.error, /simulated outage/);
    const g = await rpc('offer_history_record_gap', { p_gap: { source: SRC, logical_run_key: `FIXTURE:${NONCE}:R8`, reason: r.error, retry_batch_ref: '/tmp/fixture-retry.json.gz' } });
    assert.ok(Number(g.data) > 0);
  });
});

test('scopeHash is stable', () => {
  assert.equal(scopeHash({ a: 1, b: 2 }), scopeHash({ b: 2, a: 1 }));
  assert.equal(sha256('x').length, 64);
});
