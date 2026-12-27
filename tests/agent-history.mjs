import assert from 'node:assert/strict'
import { summarizeHistory, trendOf } from '../src/lib/agentHistory.js'

const day = (date, rank, score) => ({ snapshot_date: date, rank, score })
const december = Array.from({ length: 10 }, (_, i) => day(`2026-12-${17 + i}`, 1, 9000))
const january = Array.from({ length: 7 }, (_, i) => day(`2027-01-0${i + 1}`, 40 - i, 100 + i * 2))

// one day under the current rule: the history is whole, but there is nothing to compare
let r = summarizeHistory([...december, day('2026-12-27', 36, 5397)])
assert.equal(r.history.length, 11)
assert.equal(r.summary.trend, null)
assert.equal(r.summary.rank_start, null)
assert.equal(r.summary.rank_current, 36)
assert.match(r.note, /not comparable/)

// seven days: compared from the first of them, never from the older rule
r = summarizeHistory([...december, ...january])
assert.equal(r.summary.compared_from, '2027-01-01')
assert.equal(r.summary.trend, 'rising')
assert.equal(summarizeHistory(january).note, undefined)

assert.equal(summarizeHistory(null).summary.rank_current, null)
assert.equal(trendOf(100, 90, 7), 'falling')
assert.equal(trendOf(100, 102, 7), 'flat')
assert.equal(trendOf(100, 200, 6), null)
assert.equal(trendOf(0, 200, 30), null)
console.log('agent history: ok')
