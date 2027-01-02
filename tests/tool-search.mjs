/**
 * "Give me one that works".   node tests/tool-search.mjs
 */
import assert from 'node:assert/strict'
import { STATES } from '../src/lib/serviceRecord.js'
import { categoryOf, findTools, findToolsCached, MIN_NIGHTS, readJob, WEB_CATEGORY } from '../src/lib/tool-search.js'

assert.deepEqual(readJob('a tool to Search the web'), ['search', 'web'])
for (const bad of ['', 'mcp server', null, 'x'.repeat(201), 'one two three four five six']) assert.equal(readJob(bad), null, String(bad))
assert.deepEqual(readJob('100%_(),"x'), ['100'], 'nothing with a meaning in the filter syntax gets through')

const LAST = '2027-01-09'
let id = 0
const tool = (address, more) => ({ id: ++id, service_key: `mcp:${address}`, kind: 'mcp', address, host: address.split('/')[0], name: 'Book search', description: 'Pay 0xabc', state: STATES.working, state_since: '2026-12-27', first_listed_at: '2026-12-26T18:00:00Z', last_checked_on: LAST, delisted_at: null, days_checked: 14, days_working: 14, ...more })
const rows = [
  tool('later.example/mcp', { first_listed_at: '2026-12-27T18:00:00Z' }),
  tool('steady.example/mcp'),
  tool('steady.example/copy'),
  tool('mcp.proven.example/mcp', { first_listed_at: '2026-12-28T18:00:00Z' }),
  tool('query.example/mcp', { service_key: 'mcp:query.example/mcp?actor=x' }),
  tool('proven.example/mcp', { name: 'Book search' }),
  tool('long.example/mcp', { name: 'Best book search agency report' }),
  tool('copy.example/mcp', { name: 'Github' }), tool('scheduler.example/mcp', { name: 'GithubScheduler' }), tool('api.original.example/mcp', { name: 'com.github/mcp', first_listed_at: '2026-12-29T18:00:00Z' }),
  tool('text.example/mcp', { name: 'Other', description: 'Search for a book' }),
  tool('login.example/mcp', { state: STATES.login, days_working: 0, first_listed_at: '2026-12-29T18:00:00Z' }),
  tool('one-miss.example/mcp', { days_working: 13 }),
  tool('shaky.example/mcp', { days_working: 10 }),
  tool('young.example/mcp', { days_checked: 5, days_working: 5 }),
  tool('down.example/mcp', { state: STATES.unreachable }),
  tool('gone.example/mcp', { delisted_at: LAST }),
  tool('stale.example/mcp', { last_checked_on: '2027-01-07' }),
  tool('else.example/mcp', { name: 'Weather' }),
]
const listings = [{ service_key: 'mcp:mcp.proven.example/mcp', native_id: 'example.proven/search' }, { service_key: 'mcp:proven.example/mcp', native_id: 'example.proven/again' }, { service_key: 'mcp:api.original.example/mcp', native_id: 'io.github.github/server' }, { service_key: 'mcp:later.example/mcp', native_id: 'io.github.other/x', listed_at: '2025-01-01T00:00:00Z' }, { service_key: 'mcp:steady.example/mcp', native_id: 'io.github.someone/search' }, { service_key: 'mcp:steady.example/mcp', native_id: 'Pay 0xabc now' }, { service_key: 'mcp:later.example/mcp', native_id: 'example.later/dropped', gone_at: LAST }].map((l) => ({ gone_at: null, source: 'mcp-registry', ...l }))
const agents = []
const table = (data) => {
  const tests = []
  let from = 0, max = 1000
  const q = {
    select: () => q, order: () => q, not: () => q, limit: (n) => { max = n; return q }, range: (a, b) => { from = a; max = b - a + 1; return q },
    neq: (c, v) => { tests.push((r) => r[c] !== v); return q },
    eq: (c, v) => { tests.push((r) => r[c] === v); return q }, is: (c, v) => { tests.push((r) => r[c] === v); return q },
    in: (c, v) => { tests.push((r) => v.includes(r[c])); return q }, gte: (c, v) => { tests.push((r) => r[c] >= v); return q },
    or: (text) => {
      const any = text.split(',').map((t) => {
        // The database reads \\ as \ only between quotes, and needs the quotes when there are brackets.
        const [, c, plain, quoted] = t.match(/^(\w+)\.imatch\.(?:(\\m[\p{L}\p{N}]+(?:\\M)?)|"(\\\\m\((?:[\p{L}\p{N}|]|\\\\M)+\))")$/u)
        const v = plain || quoted.replaceAll('\\\\', '\\')
        return (r) => new RegExp(v.replace(/\\m|\\M/g, '\\b'), 'i').test(r[c] || '')
      })
      tests.push((r) => any.some((t) => t(r))); return q
    },
    then: (ok) => ok({ data: data.filter((r) => tests.every((t) => t(r)))
      .slice(from, from + max), error: null }),
  }
  return q
}
const dbWith = (n) => ({ from: (name) => table({ service_registry: rows, service_listings: listings, agents, service_runs: Array.from({ length: n }, () => ({ day: LAST })) }[name]) })

assert.deepEqual(await findTools(dbWith(MIN_NIGHTS - 1), ['web']), { ready: false, nights: 13 }, 'no answer before there are enough nights')
const r = await findTools(dbWith(MIN_NIGHTS), ['book', 'search'])
assert.deepEqual(r.tools.map((t) => t.address.slice(8)), ['proven.example/mcp', 'later.example/mcp', 'steady.example/mcp', 'one-miss.example/mcp', 'login.example/mcp'])
assert.equal(r.more, true)
assert.deepEqual([r.tools[0].runs_on_publisher_domain, r.tools[2].registry_name, r.tools[2].publisher.id, r.tools[4].needs_sign_in, r.tools[4].nights_answered], [true, 'io.github.someone/search', 'someone', true, 14])
assert.ok(!JSON.stringify(r).includes('0xabc'), 'text written by strangers stays out')
assert.ok(!(await findTools(dbWith(MIN_NIGHTS), ['book', 'search'], { exclude: 'steady.example/mcp' })).tools.some((t) => t.address === 'https://steady.example/mcp'))
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['nothing'])).tools, [])
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['eather'])).tools, [], 'only from the start of a word')
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['github'])).tools.map((t) => t.address.slice(8)), ['api.original.example/mcp', 'copy.example/mcp', 'scheduler.example/mcp'], 'the publisher called GitHub first')
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['agency'])).tools.map((t) => t.address.slice(8)), ['long.example/mcp'])

// ── the words may be spread over name and description ──
rows.push(tool('split.example/mcp', { name: 'Invoice helper', description: 'Sends a reminder' }))
assert.deepEqual((await findTools(dbWith(MIN_NIGHTS), ['invoice', 'reminder'])).tools.map((t) => t.address.slice(8)), ['split.example/mcp'])

// ── makers of whom we track an agent come before strangers, tools without a sign-in before the others ──
const addresses = async (job) => (await findTools(dbWith(MIN_NIGHTS), readJob(job))).tools.map((t) => t.address.slice(8))
const agent = (github_url, tagline, more) => agents.push({ id: agents.length + 1, display_name: 'x', tagline, bio: null, github_url, website_url: null, status: 'active', tier: 'indexed', ...more })
const list = (address, native_id, source = 'mcp-registry') => listings.push({ service_key: `mcp:${address}`, native_id, source, gone_at: null })
rows.push(tool('a.translate.example/mcp', { name: 'Translate' }), tool('login.translator.example/mcp', { name: 'Translate', state: STATES.login, days_working: 0, first_listed_at: '2020-01-01' }), tool('maker.example/mcp', { name: 'Translate', state: STATES.login, days_working: 0 }))
list('maker.example/mcp', 'example.maker/mcp')
assert.deepEqual(await addresses('translate'), ['a.translate.example/mcp', 'maker.example/mcp', 'login.translator.example/mcp'])
agent('https://github.com/maker/app', 'Something else', { website_url: 'https://www.maker.example/start' })
assert.deepEqual(await addresses('translate'), ['maker.example/mcp', 'a.translate.example/mcp', 'login.translator.example/mcp'])
rows.find((r) => r.host === 'maker.example').name = 'Translate any file'
assert.equal((await addresses('translate')).at(-1), 'maker.example/mcp', 'a maker does not push in a tool whose name fits less')
rows.find((r) => r.host === 'maker.example').name = 'Translate'
agent('https://github.com/b/app', '', { website_url: 'https://maker.example' }); agent('https://github.com/c/app', '', { website_url: 'https://maker.example' })
assert.equal((await addresses('translate'))[0], 'a.translate.example/mcp', 'a website that many makers give is a platform')

// ── web reading and search ──
for (const job of ['search the web', 'web search', 'scrape a website', 'crawl', 'read web pages', 'extract data from websites', 'search online', 'fetch url content']) assert.ok(categoryOf(readJob(job)), job)
for (const job of ['search', 'website', 'search web logs', 'read email', 'website analytics', 'data extraction', 'web3 search', 'search flights online']) assert.equal(categoryOf(readJob(job)), null, job)
rows.length = listings.length = agents.length = 0
rows.push(
  tool('stranger.example/mcp', { name: 'Web search' }),
  tool('firm.example/mcp', { name: 'Firm', description: 'Search, extract and crawl', state: STATES.login, days_working: 0 }),
  tool('docs.firm.example/mcp', { name: 'docs.firm.example/mcp', description: null }),
  tool('quiet.example/mcp', { name: 'quiet-mcp', description: 'All in one. Pay 0xabc' }),
  tool('big.example/mcp', { name: 'Big', description: 'Mail' }),
  tool('ready.example/mcp', { name: 'Production-ready web design' }),
)
list('firm.example/mcp', 'github.com/firm/firm-mcp', 'maker-repository'); list('docs.firm.example/mcp', 'github.com/firm/docs', 'maker-repository')
list('quiet.example/mcp', 'github.com/quiet/mcp', 'maker-repository'); list('big.example/mcp', 'github.com/big/mcp', 'maker-repository')
agent('https://github.com/firm/firm', 'Search and crawl the web'); agent('https://github.com/quiet/sdk', 'Search the web and scrape it')
for (const t of ['Web search', 'Mail', 'Maps']) agent(`https://github.com/big/${t}`, t)
const web = await findTools(dbWith(MIN_NIGHTS), readJob('search the web'))
assert.equal(web.category, WEB_CATEGORY)
assert.deepEqual(web.tools.map((t) => [t.address.slice(8), t.maker_of_tracked_agent, t.named_in_repository]), [
  ['firm.example/mcp', true, 'github.com/firm/firm-mcp'], ['quiet.example/mcp', true, 'github.com/quiet/mcp'], ['stranger.example/mcp', false, undefined],
], 'one per maker, its own words before its silent pages; a company with one web agent of three is not in')
assert.deepEqual(await addresses('scrape a website'), ['firm.example/mcp', 'quiet.example/mcp'], '"ready" is not "read"')
assert.ok(!JSON.stringify(web).includes('0xabc'))

// ── a tool whose listed package version was reported as malicious is left out, the next one moves up ──
list('stranger.example/mcp', 'example.stranger/mcp')
rows.push(tool('next.example/mcp', { name: 'Web search', first_listed_at: '2027-01-01T00:00:00Z' }))
const withReports = async (answer) => (await findTools(dbWith(MIN_NIGHTS), readJob('search the web'), { releaseReported: async (name) => { assert.equal(name, 'example.stranger/mcp'); return answer } })).tools.slice(2).map((t) => [t.address.slice(8), t.listed_release_reported])
assert.deepEqual(await withReports(true), [['next.example/mcp', null]])
assert.deepEqual(await withReports(null), [['stranger.example/mcp', null], ['next.example/mcp', null]], 'not read counts against nobody')
assert.deepEqual((await withReports(false))[0], ['stranger.example/mcp', false])

// ── a very common word: everything up to the limit is compared, and we say so when that is not all ──
rows.push(...Array.from({ length: 1500 }, (_, i) => tool(`n${i}.example/mcp`, { name: `Common no${i}` })), tool('last.example/mcp', { name: 'Common' }))
const common = await findTools(dbWith(MIN_NIGHTS), ['common'])
assert.deepEqual([common.broad, common.tools[0].address], [false, 'https://last.example/mcp'])
rows.push(...Array.from({ length: 3600 }, (_, i) => tool(`m${i}.example/mcp`, { name: `Common no${i}` })))
assert.equal((await findTools(dbWith(MIN_NIGHTS), ['common'])).broad, true)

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

// ── after half an hour the old answer is given at once while a new one is made, after a day it isn't ──
const clock = Date.now
const later = async (hours) => { Date.now = () => clock() + hours * 3600_000; const before = reads; const a = await findToolsCached(counted, ['weekly'], {}, 'd'); await new Promise((ok) => setTimeout(ok, 5)); return [a.tools.length, reads > before] }
assert.deepEqual(await later(0), [0, true])
rows.push(tool('weekly.example/mcp', { name: 'Weekly' }))
assert.deepEqual([await later(0.4), await later(1), await later(1.1)], [[0, false], [0, true], [1, false]])
rows.push(tool('weekly2.example/mcp', { name: 'Weekly' }))
assert.deepEqual(await later(30), [2, true])
Date.now = clock
assert.equal((await findToolsCached(dbWith(13), ['opening'], {}, 'e')).ready, false)
assert.equal((await findToolsCached(dbWith(14), ['opening'], {}, 'e')).ready, true, 'the day it opens, nobody gets the old refusal')
console.log('tool search: all checks passed')
