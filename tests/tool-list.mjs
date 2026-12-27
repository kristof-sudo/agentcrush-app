/**
 * Many tools at once.   node tests/tool-list.mjs
 */
import assert from 'node:assert/strict'
import { STATES } from '../src/lib/serviceRecord.js'
import { checkList, MAX_TARGETS, readTargets } from '../src/lib/tool-list.js'

assert.ok(readTargets([]).error && readTargets(null).error && readTargets('https://a.example').error)
assert.ok(readTargets(Array(MAX_TARGETS + 1).fill('https://a.example/mcp')).error)
assert.match(readTargets(['https://a.example/mcp', 'Notion']).error, /Address 2/)
assert.deepEqual(readTargets(['https://a.example/mcp?key=secret', 'https://a.example/mcp']), { targets: ['https://a.example/mcp'] })

const row = (kind, key, state, more) => ({ id: `${kind}:${key}`, service_key: `${kind}:${key}`, kind, address: key.split('?')[0], state, last_checked_on: '2026-12-28', state_since: '2026-12-27', last_working_on: null, days_checked: 2, days_working: 0, ...more })
const rows = [
  row('mcp', 'good.example/mcp', STATES.working),
  row('mcp', 'login.example/mcp', STATES.login),
  row('mcp', 'gone.example/mcp', STATES.missing),
  row('mcp', 'busy.example/mcp', STATES.limited),
  row('mcp', 'new.example/mcp', null, { last_checked_on: null }),
  row('mcp', 'shared.example/mcp?a=1', STATES.working),
  row('mcp', 'shared.example/mcp?a=2', STATES.missing),
  row('x402', 'paid.example', STATES.working),
  row('x402', 'asked-wrong.example', STATES.missing, { last_checked_on: '2026-12-27', days_checked: 1 }),
]
const db = { from: () => { let column, values; const q = { select: () => q, is: () => q, in: (c, v) => { column = c; values = v; return q }, limit: async () => ({ data: rows.filter((r) => values.includes(r[column])), error: null }) }; return q } }

const names = ['good', 'login', 'gone', 'busy', 'new', 'shared', 'other']
const r = await checkList(db, [...names.map((n) => `https://${n}.example/mcp`), 'https://paid.example/api/price'])
assert.deepEqual(r.tools.map((t) => t.status), ['answered', 'answered', 'problem', 'no_result', 'no_result', 'no_result', 'no_result', 'answered'])
assert.deepEqual(r.count, { answered: 3, problem: 1, no_result: 4 })
assert.equal(r.tools[2].check_now, 'https://agentcrush.xyz/api/check/v1?target=https%3A%2F%2Fgone.example%2Fmcp')
assert.deepEqual([r.tools[0].covers, r.tools[7].covers], ['address', 'site'])
assert.match(r.summary, /^3 of 8 answered/)

const unclear = (await checkList(db, ['https://asked-wrong.example/api'])).tools[0]
assert.deepEqual([unclear.status, unclear.result], ['no_result', undefined], 'the night we asked paid services the wrong way stays hidden')

await assert.rejects(checkList({ from: () => { const q = { select: () => q, is: () => q, in: () => q, limit: async () => ({ data: null, error: { message: 'down' } }) }; return q } }, ['https://a.example']), /down/)
console.log('tool list: all checks passed')
