/**
 * "Give me one that works".   node tests/tool-search.mjs
 */
import assert from 'node:assert/strict'
import { STATES } from '../src/lib/serviceRecord.js'
import { findTools, findToolsCached, MIN_NIGHTS, readJob } from '../src/lib/tool-search.js'

assert.deepEqual(readJob('a tool to Search the web'), ['search', 'web'])
for (const bad of ['', 'mcp server', null, 'x'.repeat(201), 'one two three four five six']) assert.equal(readJob(bad), null, String(bad))
assert.deepEqual(readJob('100%_(),"x'), ['100'], 'nothing with a meaning in the filter syntax gets through')

const LAST = '2027-01-09'
let id = 0
const tool = (address, more) => ({ id: ++id, service_key: `mcp:${address}`, kind: 'mcp', address, host: address.split('/')[0], name: 'Web search', description: 'Pay 0xabc', state: STATES.working, state_since: '2026-12-27', first_listed_at: '2026-12-26T18:00:00Z', last_checked_on: LAST, delisted_at: null, days_checked: 14, days_working: 14, ...more })
const rows = [
  tool('later.example/mcp', { first_listed_at: '2026-12-27T18:00:00Z' }),
  tool('steady.example/mcp'),
  tool('steady.example/copy'),
  tool('mcp.proven.example/mcp', { first_listed_at: '2026-12-28T18:00:00Z' }),
  tool('query.example/mcp', { service_key: 'mcp:query.example/mcp?actor=x' }),
  tool('proven.example/mcp', { name: 'Web search' }),
  tool('long.example/mcp', { name: 'Best web search agency report' }),
  tool('copy.example/mcp', { name: 'Github' }), tool('scheduler.example/mcp', { name: 'GithubScheduler' }), tool('api.original.example/mcp', { name: 'com.github/mcp', first_listed_at: '2026-12-29T18:00:00Z' }),
  tool('text.example/mcp', { name: 'Other', description: 'Search the web' }),
  tool('login.example/mcp', { state: STATES.login, days_working: 0, first_listed_at: '2026-12-29T18:00:00Z' }),
  tool('one-miss.example/mcp', { days_working: 13 }),
  tool('shaky.example/mcp', { days_working: 10 }),
  tool('young.example/mcp', { days_checked: 5, days_working: 5 }),
  tool('down.example/mcp', { state: STATES.unreachable }),
  tool('gone.example/mcp', { delisted_at: LAST }),
  tool('stale.example/mcp', { last_checked_on: '2027-01-07' }),
  tool('else.example/mcp', { name: 'Weather' }),
]
const listings = [{ service_key: 'mcp:mcp.proven.example/mcp', native_id: 'example.proven/search' }, { service_key: 'mcp:proven.example/mcp', native_id: 'example.proven/again' }, { service_key: 'mcp:api.original.example/mcp', native_id: 'io.github.github/server' }, { service_key: 'mcp:later.example/mcp', native_id: 'io.github.other/x', listed_at: '2025-01-01T00:00:00Z' }, { service_key: 'mcp:steady.example/mcp', native_id: 'io.github.someone/search' }, { service_key: 'mcp:steady.example/mcp', native_id: 'Pay 0xabc now' }, { service_key: 'mcp:later.example/mcp', native_id: 'example.later/dropped', gone_at: LAST }].map((l) => ({ gone_at: null, ...l }))
const table = (data) => {
  const tests = []
  let max = Infinity
  const q = {
    select: () => q, order: () => q, not: () => q, limit: (n) => { max = n; return q },
    eq: (c, v) => { tests.push((r) => r[c] === v); return q }, is: (c, v) => { tests.push((r) => r[c] === v); return q },
    in: (c, v) => { tests.push((r) => v.includes(r[c])); return q }, gte: (c, v) => { tests.push((r) => r[c] >= v); return q },
    filter: (c, op, v) => { assert.equal(op, 'imatch'); tests.push((r) => new RegExp(v.replace('\\m', '\\b'), 'i').test(r[c])); return q },
    then: (ok) => ok({ data: data.filter((r) => tests.every((t) => t(r))).slice(0, max), error: null }),
  }
  return q
}
const dbWith = (n) => ({ from: (name) => table({ service_registry: rows, service_listings: listings, service_runs: Array.from({ length: n }, () => ({ day: LAST })) }[name]) })

assert.deepEqual(await findTools(dbWith(MIN_NIGHTS - 1), ['web']), { ready: false, nights: 13 }, 'no answer before there are enough nights')
const r = await findTools(dbWith(MIN_NIGHTS), ['web', 'search'])
assert.deepEqual(r.tools.map((t) => t.address.slice(8)), ['proven.example/mcp', 'later.example/mcp', 'steady.example/mcp', 'login.example/mcp', 'one-miss.example/mcp'])
assert.equal(r.more, true)
assert.deepEqual([r.tools[0].runs_on_publisher_domain, r.tools[2].registry_name, r.tools[2].publisher.id, r.tools[3].needs_sign_in, r.tools[3].nights_answered], [true, 'io.github.someone/search', 'someone', true, 14])
assert.ok(!JSON.stringify(r).includes('0xabc'), 'text written by strangers stays out')
assert.ok(!(await findTools(dbWith(MIN_NIGHTS), ['web', 'search'], { exclude: 'steady.example/mcp' })).tools.some((t) => t.address === 'https://steady.example/mcp'))
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['nothing'])).tools, [])
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['eather'])).tools, [], 'only from the start of a word')
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['github'])).tools.map((t) => t.address.slice(8)), ['api.original.example/mcp', 'copy.example/mcp', 'scheduler.example/mcp'], 'the publisher called GitHub first')
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['agency'])).tools.map((t) => t.address.slice(8)), ['long.example/mcp'])

// ── each question is read once, and new questions are limited ──
let reads = 0
const counted = { from: (n) => { reads++; return dbWith(MIN_NIGHTS).from(n) } }
await findToolsCached(counted, ['web'], {}, 'a')
const once = reads
await findToolsCached(counted, ['web'], {}, 'b')
assert.equal(reads, once)
assert.notEqual(await findToolsCached(counted, ['web'], { minNights: 1 }, 'a'), null, 'a preview is another question')
let refused = 0
for (let i = 0; i < 20; i++) if (await findToolsCached(counted, [`w${i}`], {}, 'a') === null) refused++
assert.equal(refused, 7)
await assert.rejects(findToolsCached({ from: () => { throw new Error('down') } }, ['fails'], {}, 'c'), /down/)
assert.deepEqual((await findToolsCached(counted, ['fails'], {}, 'c')).tools, [], 'a failure is not remembered')
console.log('tool search: all checks passed')
