import test from 'node:test'
import assert from 'node:assert/strict'
import { rankOperators } from '../src/lib/x402demand.js'

const DAY = 86400000
const readAt = Date.parse('2026-12-01T12:00:00Z')
const item = (host, lastCalledAt) => ({
  resource: `https://${host}/pay`,
  accepts: [{ network: 'eip155:8453' }],
  quality: { l30DaysUniquePayers: 3, l30DaysTotalCalls: 9, lastCalledAt: new Date(lastCalledAt).toISOString() },
})
const items = [item('inside.example', readAt - 14 * DAY + 60000), item('outside.example', readAt - 14 * DAY - 60000)]

test('the activity window ends when the index was read, not now', () => {
  for (const asOf of [readAt, new Date(readAt).toISOString()]) {
    const { operators, active_resources } = rankOperators(items, { days: 14, asOf })
    assert.deepEqual(operators.map((o) => o.host), ['inside.example'])
    assert.equal(active_resources, 1)
  }
})

test('without asOf the window ends now', () => {
  const fresh = [item('now.example', Date.now() - DAY), item('old.example', Date.now() - 15 * DAY)]
  assert.deepEqual(rankOperators(fresh).operators.map((o) => o.host), ['now.example'])
})
