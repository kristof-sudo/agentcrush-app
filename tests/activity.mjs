/** Rules for src/lib/activity.js. No database.  node tests/activity.mjs */
import assert from 'node:assert/strict'
import { activityOf, recordedActivity, summarizeActivity, ACTIVITY_RULE } from '../src/lib/activity.js'
import { decide, reasonCodes, decisionReason } from '../src/lib/verifyCounterparty.js'

const now = Date.parse('2026-12-26T12:00:00Z')
const ago = (days) => new Date(now - days * 86400000).toISOString()
const repo = { github_url: 'https://github.com/a/b', github_checked_at: ago(0.4) }

// recent push, whatever the old label says
assert.equal(activityOf({ ...repo, github_pushed_at: ago(3), activity_status: null }, now).active, true)
// the frozen label alone proves nothing
assert.equal(activityOf({ activity_status: 'active' }, now).active, null)
assert.equal(activityOf({ ...repo, github_pushed_at: ago(200), activity_status: 'active' }, now).active, false)
// 30-day edge
assert.equal(activityOf({ ...repo, github_pushed_at: ago(29.9) }, now).active, true)
assert.equal(activityOf({ ...repo, github_pushed_at: ago(30.1) }, now).active, false)
// we stopped looking: unknown, not inactive
assert.equal(activityOf({ ...repo, github_checked_at: ago(20), github_pushed_at: ago(60) }, now).active, null)
assert.equal(activityOf({ last_event_at: ago(160) }, now).active, null)
assert.equal(activityOf({ last_event_at: ago(2) }, now).active, true)
// bad input
assert.equal(activityOf({ ...repo, github_pushed_at: 'soon' }, now).state, 'unknown')
assert.equal(activityOf({ ...repo, github_pushed_at: ago(-400) }, now).state, 'unknown')
assert.equal(activityOf(null, now).state, 'unknown')

// stored rows
assert.equal(recordedActivity({ is_alive: true, activity_rule: null }), null)
assert.equal(recordedActivity({ is_alive: true, activity_rule: null, activity_rebuilt: false }), false)
assert.equal(recordedActivity({ is_alive: false, activity_rule: ACTIVITY_RULE, activity_rebuilt: true }), false)
assert.equal(recordedActivity({ is_alive: null, activity_rule: ACTIVITY_RULE }), null)
assert.deepEqual(summarizeActivity([
  { is_alive: true, activity_rule: null }, { is_alive: false, activity_rebuilt: true },
  { is_alive: false, activity_rule: 2 }, { is_alive: true, activity_rule: 2 },
]), { observed: 3, active: 2, pct: 67, rebuilt: true })
assert.equal(summarizeActivity([]).pct, null)

// unknown is a caution with its own reason, never "not alive"
const unknown = { tier: 'evidence_ranked', verified: false, alive: null }
assert.equal(decide(unknown), 'caution')
assert.deepEqual(reasonCodes(unknown), ['activity_unknown', 'unverified'])
assert.match(decisionReason({ decision: 'caution', ...unknown }), /cannot say whether it is active/)
assert.deepEqual(reasonCodes({ ...unknown, alive: false }), ['not_alive', 'unverified'])
console.log('activity: all checks passed')
