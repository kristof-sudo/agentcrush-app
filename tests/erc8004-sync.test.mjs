/**
 * The ERC-8004 sync as a whole, against stand-in blockchain services and database.
 *
 *   node --test tests/erc8004-sync.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';

const SYNC = new URL('../runtime/erc8004-registry-sync.mjs', import.meta.url).pathname;
const hex = (n) => `0x${BigInt(n).toString(16)}`;
const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const abiString = (text) => {
  const b = Buffer.from(text).toString('hex');
  return `0x${word(32)}${word(b.length / 2)}${b.padEnd(Math.ceil(b.length / 64) * 64, '0')}`;
};

/** mints: [token, block]. `archive` answers old logs, 1,000 blocks at a time, and refuses every few calls as too fast. */
async function setup(t, { mints, head = 100_000, checkpoint = 1000, burned = [], uri = (id) => `data:application/json,${encodeURIComponent(JSON.stringify({ name: `Agent ${id}` }))}`, archiveDownFrom = Infinity }) {
  const db = { rows: new Map(), state: { last_scanned_block: checkpoint }, checkpoints: [], calls: { recent: 0, archive: 0, refused: 0 }, widest: 0 };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url, 'http://x');
    const reply = (code, value) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    const body = raw ? JSON.parse(raw) : null;
    if (url.pathname === '/recent' || url.pathname === '/archive') {
      const who = url.pathname.slice(1);
      db.calls[who] += 1;
      const { method, params } = body;
      const ok = (result) => reply(200, { jsonrpc: '2.0', id: 1, result });
      const no = (code, message) => reply(code, { error: { code: -32000, message } });
      if (who === 'archive' && db.calls.archive % 4 === 0) { db.calls.refused += 1; return no(429, 'too many requests'); }
      if (method === 'eth_blockNumber') return ok(hex(head));
      if (method === 'eth_getLogs') {
        const [from, to] = [Number(params[0].fromBlock), Number(params[0].toBlock)];
        if (who === 'recent') return no(403, 'Archive requests require a personal token');
        if (from >= archiveDownFrom) return no(500, 'down');
        if (to - from + 1 > 1000) return no(400, 'Block range too large: maximum 1000 blocks without an access key');
        db.widest = Math.max(db.widest, to - from + 1);
        return ok(mints.filter(([, b]) => b >= from && b <= to).map(([id, b]) => ({ topics: ['', '', '', hex(id)], blockNumber: hex(b) })));
      }
      const id = Number(BigInt(`0x${params[0].data.slice(10)}`));
      if (burned.includes(id)) return no(200, 'execution reverted: ERC721NonexistentToken');
      return ok(params[0].data.startsWith('0x6352211e') ? `0x${word(0xabc)}` : abiString(uri(id)));
    }
    if (url.pathname.endsWith('/erc8004_sync_state')) {
      if (req.method === 'GET') return reply(200, [db.state]);
      const row = Array.isArray(body) ? body[0] : body;
      db.state = row; db.checkpoints.push(row);
      return reply(201, null);
    }
    if (req.method === 'GET') return reply(200, [...db.rows.values()].map(({ token_id, registered_at }) => ({ token_id, registered_at })));
    for (const row of body) db.rows.set(row.token_id, row);
    return reply(201, null);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const run = (...args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [SYNC, '--chain', 'base', ...args], { env: {
      PATH: process.env.PATH, SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'x', ERC8004_RPCS: `${base}/recent,${base}/archive`,
      ERC8004_MIN_INTERVAL_MS: '0', ERC8004_RETRY_WAIT_MS: '5' } });
    let log = '';
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    child.on('close', (code) => resolve({ code, log }));
  });
  return { db, run };
}

test('catches up in steps, waits when refused as too fast, and saves every agent', async (t) => {
  const mints = Array.from({ length: 300 }, (_, i) => [i + 1, 1001 + i * 300]);
  const { db, run } = await setup(t, { mints, burned: [7] });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.equal(db.rows.size, 299);
  assert.equal(db.rows.get(12).agent_name, 'Agent 12');
  assert.equal(db.rows.get(12).mint_block, 1001 + 11 * 300);
  assert.ok(db.calls.refused > 5, 'the archive service did refuse');
  assert.equal(db.widest, 1000);
  assert.deepEqual(db.checkpoints.map((c) => c.last_scanned_block), [20994, 40994, 60994, 80994, 100000]);
  assert.match(log, /299 read, 299 new, 1 burned/);
});

test('a failure keeps the finished steps and exits with an error', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000], [2, 50_000]], archiveDownFrom: 45_000 });
  const { code, log } = await run('--write');
  assert.equal(code, 1, log);
  assert.equal(db.state.last_scanned_block, 40994);
  assert.equal(db.state.last_run_status, 'error');
  assert.equal(db.rows.size, 1);
});

test('known agents keep their first registration date; odd characters are repaired', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000]], uri: () => `data:application/json,${encodeURIComponent('{"name":"a\\u0000b"}')}` });
  db.rows.set(1, { token_id: 1, registered_at: '2026-05-13T00:00:00Z' });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.equal(db.rows.get(1).registered_at, '2026-05-13T00:00:00Z');
  assert.equal(db.rows.get(1).agent_name, 'a\uFFFDb');
});

test('a dry run starts at the checkpoint and writes nothing; a partial run does not move it', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000], [2, 6000]] });
  const dry = await run('--dry-run', '--max-blocks', '8000');
  assert.equal(dry.code, 0, dry.log);
  assert.match(dry.log, /scanning 995\.\.8994/);
  assert.equal(db.rows.size, 0);
  const partial = await run('--write', '--max', '1');
  assert.equal(partial.code, 0, partial.log);
  assert.equal(db.rows.size, 1);
  assert.equal(db.checkpoints.length, 0);
});

test('metadata on a private address is never requested', async (t) => {
  let asked = false;
  const trap = http.createServer((_req, res) => { asked = true; res.end('{"name":"inside"}'); });
  await new Promise((r) => trap.listen(0, '127.0.0.1', r));
  t.after(() => trap.close());
  const { db, run } = await setup(t, { mints: [[1, 5000]], uri: () => `http://127.0.0.1:${trap.address().port}/secret` });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.equal(asked, false);
  assert.equal(db.rows.get(1).agent_name, null);
});
