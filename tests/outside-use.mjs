/**
 * Our own calls never count as use by others, and people who run our published packages do count.
 *   node tests/outside-use.mjs
 */
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { callerClass } from '../src/lib/caller-class.js'

for (const ua of ['agentcrush-test/1', 'agentcrush-health/1', 'agentcrush-a2a-internal', 'AgentCrush-Check/1.0 (+https://agentcrush.xyz/methodology)', 'AgentCrush/1.0']) assert.equal(callerClass(ua), 'internal', ua)
for (const ua of ['python-requests/2.32', 'node', 'claude-code/2.1', 'someagentcrush-fan/1']) assert.equal(callerClass(ua), 'agent', ua)
assert.equal(callerClass('Mozilla/5.0 (iPhone)'), 'browser')
for (const ua of ['', null, undefined, 'Foo/1']) assert.equal(callerClass(ua), 'unknown')

// Every User-Agent that a published package sends, read from its code: a new package has to be added to the rule.
const files = execFileSync('git', ['ls-files', 'packages'], { encoding: 'utf8' }).split('\n').filter((f) => /\.(py|mjs|js|ts|ya?ml)$/.test(f))
const published = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/user[-_]agent['"]?\s*[:=]\s*['"]?(agentcrush[^'"]*)/gi)].map((m) => m[1]))
assert.ok(published.length >= 5, 'the packages name themselves')
for (const ua of published) assert.equal(callerClass(ua), 'agent', ua)

// The daily usage file, made by the real worker from a stand-in database.
const row = (endpoint, ua_class, outcome, count) => ({ endpoint, ua_class, outcome, count })
const counted = [
  row('/api/price/v1', 'agent', 'free_200', 3), row('/api/price/v1', 'internal', 'free_200', 50),
  row('/api/agents/find/full', 'agent', 'gated_402', 4), row('/api/agents/find/full', 'internal', 'gated_402', 60),
  row('/api/agents/find/full', 'internal', 'paid_pass', 1),
  row('/api/mcp/v1#find_agents:self', 'agent', 'free_200', 7), row('/api/mcp/v1#find_agents:other', 'agent', 'free_200', 2),
  row('/api/mcp/v1/outcome#find_agents', 'internal', 'result_nonempty', 7),
]
const server = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json')
  res.setHeader('content-range', '*/0')
  res.end(JSON.stringify(req.url.includes('/api_telemetry_daily') ? counted : []))
}).listen(0, '127.0.0.1')
await new Promise((ok) => server.once('listening', ok))
const dir = mkdtempSync(path.join(os.tmpdir(), 'usage-'))
await new Promise((ok, fail) => execFile(process.execPath, ['runtime/telemetry/telemetry-export-worker.mjs', '2027-01-03'], {
  env: { PATH: process.env.PATH, BRAIN_DIR: dir, SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_SERVICE_ROLE_KEY: 'test' },
}, (e, out, err) => (e ? fail(new Error(err || e.message)) : ok())))
server.close()
const day = JSON.parse(readFileSync(path.join(dir, 'Fetchers/telemetry/output/telemetry-2027-01-03.json'), 'utf8'))
const { all_calls, machine_calls, gated_402, paid_pass, own_calls } = day.totals
assert.deepEqual({ all_calls, machine_calls, gated_402, paid_pass, own_calls }, { all_calls: 9, machine_calls: 9, gated_402: 4, paid_pass: 0, own_calls: 118 })
assert.equal(day.by_endpoint['/api/price/v1'].total, 3)
assert.equal(day.by_endpoint['/api/mcp/v1#find_agents:self'], undefined)
assert.equal(day.mcp_outcomes.find_agents.internal.result_nonempty, 7)
console.log('outside use: our own calls are counted apart, published packages count')
