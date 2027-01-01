/** Market figures need a date and the right unit, and ranking columns need a label.  node tests/market-figures.mjs */
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { datedMarketRows, newestReading, shortUsd } from '../src/lib/market-figures.js'

const db = (data) => ({ from: () => ({ select: () => ({ in: async () => { if (data instanceof Error) throw data; return { data } } }) }) })
const rows = [{ virtuals_id: 1, market_cap_usd: 5, token_price_usd: 1e16 }, { virtuals_id: 2, market_cap_usd: 6 }, { virtuals_id: null }]
const dated = await datedMarketRows(rows, db([{ virtuals_id: 1, last_seen_at: '2026-12-29T04:00:00Z' }, { virtuals_id: 2, last_seen_at: '2026-11-01T04:00:00Z' }]))
assert.deepEqual(dated.map((r) => r.figures_read_at), ['2026-12-29T04:00:00Z', '2026-11-01T04:00:00Z', null])
assert.ok(dated.every((r) => !('token_price_usd' in r)), 'the stored price is in the wrong unit')
assert.equal(newestReading(dated), '2026-12-29T04:00:00Z')
assert.deepEqual((await datedMarketRows(rows, db(new Error('down')))).map((r) => r.figures_read_at), [null, null, null], 'an unknown date never hides the figures')
assert.deepEqual([103844877.58, 780.4, 0, null].map(shortUsd), ['$103.8M', '$780', '$0', null])

// every ranking says what its columns are
const pages = execSync("grep -rl '<RankingList' src/app", { encoding: 'utf8' }).trim().split('\n')
assert.ok(pages.length >= 4) // five until the model family ranking ended
for (const file of pages) assert.match(readFileSync(file, 'utf8'), /<RankingList[\s\S]*?\snote=/, `${file}: say what the columns are, with units and date`)
console.log('market figures: ok')
