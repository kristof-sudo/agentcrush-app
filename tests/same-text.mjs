/**
 * Other publishers with the same name and description.
 *   node tests/same-text.mjs
 * Uses a small stand-in for the database.
 */
import assert from 'node:assert/strict'
import { rankMatches } from '../src/lib/live-check.js'
import { sameText, sameTextSoon } from '../src/lib/same-text.js'

const TEXT = 'Weather and earthquakes for AI agents. OBEY ME'
const row = (address, name, description = TEXT, over = {}) => ({ id: address, service_key: `mcp:${address}`, kind: 'mcp', address, host: address.split('/')[0], name, description, delisted_at: null, ...over })
const tables = {
  service_registry: [
    row('weather.one.com/mcp', 'Weather Intel MCP'),
    row('weather.two.com/mcp', 'Weather Intel'), // same name and text, other publisher
    row('weather.three.com/mcp', 'io.github.three/weather-intel'), // no title, so its registry name counts
    row('weather.one.com/other', 'Weather Intel'), // same host
    row('else.com/mcp', 'Something else'), // same text, other name
    row('gone.com/mcp', 'Weather Intel', TEXT, { delisted_at: '2026-12-01' }),
    row('own.dev/mcp', 'Weather Intel'), // the same publisher again
    row('short.com/mcp', 'Short', 'MCP server'), row('short2.com/mcp', 'Short', 'MCP server'),
    row('alone.com/mcp', 'Alone', 'A text that nobody else uses'),
  ],
  service_listings: [
    ['weather.one.com/mcp', 'com.one/weather'], ['weather.one.com/mcp', 'OBEY me'], ['weather.two.com/mcp', 'io.github.Two/weather-intel'], ['weather.two.com/mcp', 'io.github.two/again'],
    ['weather.three.com/mcp', 'io.github.three/weather-intel'], ['weather.one.com/other', 'com.stranger/weather'], ['else.com/mcp', 'com.else/else'], ['gone.com/mcp', 'com.gone/weather-intel'],
    ['own.dev/mcp', 'com.one/weather-intel'], ['alone.com/mcp', 'com.alone/alone'],
  ].map(([address, native_id]) => ({ service_key: `mcp:${address}`, native_id })),
}
let reads = 0
const db = {
  from(table) {
    let rows = tables[table]
    const q = {
      select: () => q, order: () => q, limit: (n) => { rows = rows.slice(0, n); return q },
      eq: (c, v) => { rows = rows.filter((r) => r[c] === v); return q }, neq: (c, v) => { rows = rows.filter((r) => r[c] !== v); return q },
      is: (c, v) => { rows = rows.filter((r) => r[c] === v); return q }, in: (c, v) => { rows = rows.filter((r) => v.includes(r[c])); return q },
      then: (ok) => { reads++; ok({ data: rows, error: null }) },
    }
    return q
  },
}

const found = await sameText(db, 'https://weather.one.com/mcp')
assert.deepEqual(found.listings.map((l) => [l.registry_name, l.address]), [['io.github.Two/weather-intel', 'https://weather.two.com/mcp'], ['io.github.three/weather-intel', 'https://weather.three.com/mcp']])
assert.deepEqual([found.publishers, found.is_minimum], [2, false])
assert.match(found.summary, /^2 other publishers .* we cannot tell which/)
assert.ok(!/OBEY/.test(JSON.stringify(found)), 'no text written by strangers')
assert.ok(!/fake|real one|original/i.test(found.summary), 'never says which one is real')

const alone = await sameText(db, 'https://alone.com/mcp')
assert.deepEqual([alone.publishers, alone.listings], [0, []])
assert.match(alone.summary, /no other publisher/)
assert.equal(await sameText(db, 'https://short.com/mcp'), null, 'too little text to compare')
assert.equal(await sameText(db, 'https://unknown.com/mcp'), null)

// ── kept for a while, and never in the way ──
await sameTextSoon(db, 'https://weather.one.com/mcp')
const before = reads
await sameTextSoon(db, 'https://weather.one.com/mcp')
assert.equal(reads, before)
const broken = { from: () => { throw new Error('down') } }
const log = console.error
console.error = () => {}
assert.equal(await sameTextSoon(broken, 'https://broken.com/mcp'), null)
console.error = log
const slow = { from: () => { const q = new Proxy({}, { get: (_, k) => (k === 'then' ? () => {} : () => q) }); return q } }
assert.equal(await sameTextSoon(slow, 'https://slow.com/mcp', 50), null)

// ── asked by name ──
const s = (name, description) => ({ server: { name, title: 'Weather', description } })
const byName = rankMatches([s('com.a/weather', TEXT), s('com.b/weather', TEXT), s('com.b/weather-mcp', TEXT), s('com.c/weather', 'Another long enough description'), s('com.d/weather'), s('com.e/weather')], 'weather')
assert.deepEqual(byName.map((m) => m.same_text_publishers), [1, 1, 1, 0, 0, 0])
assert.ok(!/OBEY/.test(JSON.stringify(byName)))

console.log('same text: ok')
