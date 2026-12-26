/**
 * The Bazaar collector as a whole, against a stand-in marketplace and database.
 *
 *   node --test tests/bazaar-adapter.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const ADAPTER = new URL('../runtime/bazaar-resources-adapter.mjs', import.meta.url).pathname;
const offer = (i, description = `offer ${i}`) => ({
  resource: `https://f.test/${i}`, type: 'http', x402Version: 2, description, lastUpdated: '2026-12-01T00:00:00Z',
  accepts: [{ scheme: 'exact', network: 'base', amount: '1', payTo: '0x' }],
});

/** Like PostgreSQL, the stand-in database refuses NUL characters and unpaired surrogates. */
const unstorable = (body) => /\\u0000|\\ud[89a-f]/i.test(body);

async function setup(t, { offers, total = offers.length, archiveDown = () => false }) {
  const db = { ingested: [], upserted: [], finalized: [], gaps: [], patched: 0, biggest: 0 };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, 'http://x');
    const reply = (code, value) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (url.pathname === '/bazaar') {
      const from = Number(url.searchParams.get('offset'));
      return reply(200, { items: offers.slice(from, from + 1000), pagination: { total } });
    }
    if (unstorable(body)) return reply(400, { message: 'unsupported Unicode escape sequence' });
    const data = body ? JSON.parse(body) : null;
    if (url.pathname.endsWith('/offer_history_ingest_batch')) {
      if (archiveDown(db)) return reply(500, { message: 'boom' });
      db.biggest = Math.max(db.biggest, data.p_items.length);
      db.ingested.push(...data.p_items);
      return reply(200, { new_resources: data.p_items.length, new_versions: 0, new_observations: 0 });
    }
    if (url.pathname.endsWith('/offer_history_finalize_run')) { db.finalized.push(data); return reply(200, { disappeared_keys: ['https://f.test/gone'] }); }
    if (url.pathname.endsWith('/offer_history_record_gap')) { db.gaps.push(data.p_gap); return reply(200, 1); }
    if (req.method === 'GET') return reply(200, [{ id: 1, resource_url: 'https://f.test/gone', payload_hash: 'x', removed_at: null }]);
    if (req.method === 'PATCH') { db.patched += 1; return reply(200, []); }
    db.upserted.push(...data);
    return reply(201, null);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bazaar-test-'));
  t.after(async () => { server.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const run = (...args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [ADAPTER, ...args], { env: {
      PATH: process.env.PATH, BAZAAR_ENDPOINT: `${base}/bazaar`, SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'x',
      BAZAAR_SOFT_REMOVE: '0', OFFER_HISTORY_RETRY_DIR: dir } });
    let log = '';
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    child.on('close', (code) => resolve({ code, log }));
  });
  return { db, dir, run };
}

test('a complete collection is archived and published in small batches', async (t) => {
  const { db, dir, run } = await setup(t, { offers: Array.from({ length: 2300 }, (_, i) => offer(i)) });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.equal(db.ingested.length, 2300);
  assert.equal(db.upserted.length, 2300);
  assert.equal(db.biggest, 500);
  assert.equal(db.finalized[0].p_meta.completeness, 'complete');
  assert.match(log, /soft-removal DISABLED: would remove 1/);
  assert.equal(db.patched, 0);
  assert.deepEqual(await fs.readdir(dir), [], 'nothing left on disk');
});

test('offers with characters the database refuses are repaired, not fatal', async (t) => {
  const offers = [offer(0), offer(1, 'a\u0000b'), offer(2, 'half \ud83d emoji'), offer(3, 'line\u2028break \u{1F600}'), { ...offer(4), accepts: [{ 'k\u0000': 'v' }] }];
  const { db, run } = await setup(t, { offers });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.deepEqual(db.upserted.map((r) => r.description), ['offer 0', 'a\uFFFDb', 'half \uFFFD emoji', 'line\u2028break \u{1F600}', 'offer 4']);
  assert.equal(db.ingested[1].projection.description, 'a\uFFFDb');
  assert.match(log, /3 with characters/);
});

test('a repeated or malformed offer is counted once or skipped', async (t) => {
  const { db, run } = await setup(t, { offers: [offer(0), offer(0, 'again'), { type: 'http' }, null, offer(1)] });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.deepEqual(db.upserted.map((r) => r.description), ['offer 0', 'offer 1']);
  assert.match(log, /2 unique, 2 malformed/);
});

test('when the archive fails, the offers are kept and a replay finishes the same run', async (t) => {
  let down = true;
  const { db, dir, run } = await setup(t, { offers: Array.from({ length: 1200 }, (_, i) => offer(i)), archiveDown: (d) => down && d.ingested.length >= 500 });
  const first = await run('--write');
  assert.equal(first.code, 1, first.log);
  assert.equal(db.upserted.length, 1200, 'the public table is still updated');
  assert.equal(db.gaps.length, 1);
  const kept = db.gaps[0].retry_batch_ref;
  assert.deepEqual(await fs.readdir(dir), [path.basename(kept)]);
  assert.equal(gunzipSync(await fs.readFile(kept)).toString().trim().split('\n').length, 1201);

  down = false;
  db.ingested.length = 0;
  const replay = await run('--write', '--from-file', kept);
  assert.equal(replay.code, 0, replay.log);
  assert.equal(db.ingested.length, 1200);
  assert.equal(db.finalized[0].p_logical_run_key, db.gaps[0].logical_run_key);
  assert.equal(db.upserted.length, 1200, 'a replay leaves the public table alone');
});

test('a short collection is recorded as truncated and exits with an error', async (t) => {
  const { db, run } = await setup(t, { offers: [offer(0)], total: 400 });
  const { code } = await run('--write');
  assert.equal(code, 1);
  assert.equal(db.finalized[0].p_meta.completeness, 'truncated');
});

test('a dry run writes nothing', async (t) => {
  const { db, run } = await setup(t, { offers: [offer(0)] });
  const { code, log } = await run('--dry-run');
  assert.equal(code, 0, log);
  assert.equal(db.ingested.length + db.upserted.length, 0);
});
