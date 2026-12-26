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
async function setup(t, { mints, head = 100_000, checkpoint = 1000, burned = [], uri = (id) => `data:application/json,${encodeURIComponent(JSON.stringify({ name: `Agent ${id}` }))}`, archiveDownFrom = Infinity, stateDown = false, lag = 0, badRow = null, registryDown = false, limitText = null, owner = `0x${word(0xabc)}` }) {
  const db = { rows: new Map(), state: { last_scanned_block: checkpoint }, checkpoints: [], calls: { recent: 0, archive: 0, refused: 0 }, widest: 0, detailReads: 0 };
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
        if (limitText) return no(200, limitText);
        if (from >= archiveDownFrom) return no(500, 'down');
        if (to - from + 1 > 1000) return no(400, 'Block range too large: maximum 1000 blocks without an access key');
        db.widest = Math.max(db.widest, to - from + 1);
        return ok(mints.filter(([, b]) => b >= from && b <= to).map(([id, b]) => ({ topics: ['', '', `0x${word(0xf00)}`, hex(id)], blockNumber: hex(b) })));
      }
      db.detailReads += 1;
      const id = Number(BigInt(`0x${params[0].data.slice(10)}`));
      const mintedAt = mints.find(([m]) => m === id)?.[1];
      if (burned.includes(id) || mintedAt > head - lag) return no(200, 'execution reverted: ERC721NonexistentToken');
      return ok(params[0].data.startsWith('0x6352211e') ? owner : abiString(uri(id)));
    }
    if (url.pathname.endsWith('/erc8004_sync_state')) {
      if (req.method === 'GET') return stateDown ? reply(500, { message: 'down' }) : reply(200, [db.state]);
      const row = Array.isArray(body) ? body[0] : body;
      db.state = row; db.checkpoints.push(row);
      return reply(201, null);
    }
    if (registryDown) return reply(500, { code: '57P03', message: 'down' });
    // The registry: the queue of unread agents, plain inserts that skip known ones, and updates.
    if (req.method === 'GET') {
      const retry = url.searchParams.has('metadata_hash');
      const unread = [...db.rows.values()].filter((r) => (retry
        ? r.metadata_uri && !r.metadata_hash && r.last_seen_at < url.searchParams.get('last_seen_at').slice(3)
        : r.metadata_uri == null)).sort((a, b) => b.mint_block - a.mint_block);
      return reply(200, unread.slice(0, Number(url.searchParams.get('limit'))));
    }
    if (req.method === 'PATCH') { Object.assign(db.rows.get(Number(url.searchParams.get('token_id').slice(3))), body); return reply(200, null); }
    if (badRow && body.some((row) => row.token_id === badRow.id && 'metadata_uri' in row)) return reply(badRow.code[0] === '2' ? 400 : 500, { code: badRow.code, message: 'refused' });
    if (req.headers.prefer.includes('ignore-duplicates')) {
      const added = body.filter((row) => !db.rows.has(row.token_id));
      for (const row of added) db.rows.set(row.token_id, row);
      return reply(201, added.map(({ token_id }) => ({ token_id })));
    }
    for (const row of body) db.rows.set(row.token_id, { ...db.rows.get(row.token_id), ...row });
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
  const { code, log } = await run('--write', '--step', '20000');
  assert.equal(code, 0, log);
  assert.equal(db.rows.size, 300);
  assert.equal(db.rows.get(7).owner_address, `0x${'0'.repeat(40)}`, 'burned');
  assert.equal(db.rows.get(12).owner_address, `0x${'0'.repeat(37)}abc`, 'the owner today, not the first one');
  assert.equal(db.rows.get(12).agent_name, 'Agent 12');
  assert.equal(db.rows.get(12).mint_block, 1001 + 11 * 300);
  assert.ok(db.calls.refused > 5, 'the archive service did refuse');
  assert.equal(db.widest, 1000);
  assert.deepEqual(db.checkpoints.map((c) => c.last_scanned_block), [20994, 40994, 60994, 80994, 99700]);
  assert.match(log, /300 registrations, 300 new; details of 300 read, 1 burned/);
});

test('a failure keeps the finished steps and exits with an error', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000], [2, 50_000]], archiveDownFrom: 45_000 });
  const { code, log } = await run('--write');
  assert.equal(code, 1, log);
  assert.equal(db.state.last_scanned_block, 45_994);
  assert.equal(db.state.last_run_status, 'error');
  assert.equal(db.rows.size, 1);
});

test('agents we already have are left as they are, also in a repeated scan', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000], [2, 5001]], uri: () => `data:application/json,${encodeURIComponent('{"name":"a\\u0000b"}')}` });
  const known = { token_id: 1, mint_block: 5000, registered_at: '2026-05-13T00:00:00Z', metadata_uri: 'https://agent.invalid/card.json', agent_name: 'Known' };
  db.rows.set(1, { ...known });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.deepEqual(db.rows.get(1), known);
  assert.equal(db.rows.get(2).agent_name, 'a\uFFFDb', 'odd characters are repaired');
});

test('a dry run starts at the checkpoint and writes nothing; a partial run does not move it', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000], [2, 6000]] });
  const dry = await run('--dry-run', '--max-blocks', '8000');
  assert.equal(dry.code, 0, dry.log);
  assert.match(dry.log, /scanning 995\.\.8994/);
  assert.equal(db.rows.size, 0);
  assert.equal(db.checkpoints.length, 0);
  const partial = await run('--write', '--from-block', '5500');
  assert.equal(partial.code, 0, partial.log);
  assert.deepEqual([...db.rows.keys()], [2]);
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
  assert.match(db.rows.get(1).metadata_uri, /secret/);
});

test('an unreadable checkpoint stops the chain and moves nothing', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000]], stateDown: true });
  const { code, log } = await run('--write');
  assert.equal(code, 1, log);
  assert.equal(db.checkpoints.length, 0);
  assert.equal(db.rows.size, 0);
});

test('agents close to the chain head wait for the next run', async (t) => {
  // The service doesn't know the newest 100 blocks yet: agent 2 looks burned to it.
  const { db, run } = await setup(t, { mints: [[1, 99_000], [2, 99_950]], lag: 100 });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.deepEqual([...db.rows.keys()], [1]);
  assert.equal(db.state.last_scanned_block, 99_700);
});

test('reads the current ERC-8004 fields: services and x402Support', async (t) => {
  const services = [{ name: 'MCP', endpoint: 'https://example.com/mcp' }];
  const { db, run } = await setup(t, { mints: [[1, 5000]], uri: () => `data:application/json,${encodeURIComponent(JSON.stringify({ name: 'A', services, x402Support: true }))}` });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.deepEqual(db.rows.get(1).endpoints, services);
  assert.equal(db.rows.get(1).x402_supported, true);
});

test('a mass registration is saved without reading each agent; details follow, newest first', async (t) => {
  const mints = Array.from({ length: 2500 }, (_, i) => [i + 1, 2000 + Math.floor(i / 10)]);
  const { db, run } = await setup(t, { mints });
  const plain = await run('--write', '--skip-metadata');
  assert.equal(plain.code, 0, plain.log);
  assert.equal(db.rows.size, 2500);
  assert.equal(db.detailReads, 0);
  assert.equal(db.rows.get(1).owner_address, `0x${'0'.repeat(37)}f00`);
  assert.equal(db.state.last_scanned_block, 99_700);
  const next = await run('--write', '--max', '250');
  assert.equal(next.code, 0, next.log);
  const read = [...db.rows.values()].filter((r) => r.metadata_uri != null);
  assert.equal(read.length, 250);
  assert.equal(Math.min(...read.map((r) => r.mint_block)), 2225);
});

test('unstorable details are skipped, but a database failure stops the chain', async (t) => {
  const mints = [[1, 5000], [2, 5001], [3, 5002]];
  const data = await setup(t, { mints, badRow: { id: 2, code: '22001' } });
  const skipped = await data.run('--write');
  assert.equal(skipped.code, 0, skipped.log);
  assert.deepEqual([1, 2, 3].map((id) => data.db.rows.get(id).agent_name), ['Agent 1', undefined, 'Agent 3']);
  assert.equal(data.db.rows.get(2).metadata_uri, '', 'not tried again');
  const outage = await setup(t, { mints, badRow: { id: 2, code: '57014' } });
  const stopped = await outage.run('--write');
  assert.equal(stopped.code, 1, stopped.log);
  assert.equal(outage.db.state.last_run_status, 'error');
});

test('"rate limit exceeded" changes the service instead of narrowing the range', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000]], limitText: 'rate limit exceeded' });
  const { code, log } = await run('--write');
  assert.equal(code, 1, log);
  assert.match(log, /stopped: .*rate limit exceeded/);
  assert.ok(db.calls.archive < 20, `${db.calls.archive} calls`);
});

test('an empty ownerOf answer stops the chain instead of storing the zero address', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000]], owner: '0x' });
  const { code, log } = await run('--write');
  assert.equal(code, 1, log);
  assert.equal(db.rows.get(1).owner_address, `0x${'0'.repeat(37)}f00`);
});

test('registrations that cannot be saved stop the chain before the checkpoint moves', async (t) => {
  const { db, run } = await setup(t, { mints: [[1, 5000]], registryDown: true });
  const { code, log } = await run('--write');
  assert.equal(code, 1, log);
  assert.equal(db.state.last_scanned_block, 1000);
});

test('strange metadata does not stop the chain, and long names are cut', async (t) => {
  const odd = {
    1: `{"name":"deep","x":${'['.repeat(20_000)}${']'.repeat(20_000)}}`,
    2: '{"name":"objects","services":[{"name":{"toString":1,"valueOf":1}}]}',
    3: `{"name":"${'n'.repeat(12_800)}"}`,
    4: '{"name":{"a":1}}',
    5: 'null',
  };
  const { db, run } = await setup(t, { mints: [1, 2, 3, 4, 5, 6].map((id) => [id, 5000 + id]), uri: (id) => `data:application/json,${encodeURIComponent(odd[id] || '{"name":"fine"}')}` });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.equal(db.rows.get(6).agent_name, 'fine');
  assert.equal(db.rows.get(3).agent_name.length, 200);
  for (const id of [1, 2, 3, 4, 5]) assert.equal(db.rows.get(id).owner_address, `0x${'0'.repeat(37)}abc`);
});

test('metadata that could not be read is tried again on a later day', async (t) => {
  const { db, run } = await setup(t, { mints: [], checkpoint: 99_000 });
  const row = { chain: 'base', owner_address: '0x1', mint_block: 5, metadata_uri: 'https://agent.invalid/', registered_at: '2026-05-13T00:00:00Z' };
  db.rows.set(1, { ...row, token_id: 1, last_seen_at: '2026-05-13T00:00:00Z' });
  db.rows.set(2, { ...row, token_id: 2, last_seen_at: new Date().toISOString() });
  const { code, log } = await run('--write');
  assert.equal(code, 0, log);
  assert.equal(db.rows.get(1).agent_name, 'Agent 1');
  assert.equal(db.rows.get(2).agent_name, undefined);
});
