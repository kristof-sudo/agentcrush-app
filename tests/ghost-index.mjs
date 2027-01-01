/** Reading the Ghost Index never mixes the old and the corrected rule.  node tests/ghost-index.mjs */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readDay, weekChange } from '../src/lib/ghost-index.js'
import { ACTIVITY_RULE } from '../src/lib/activity.js'

const day = (snapshot_date, active_pct, liveness_score = active_pct) => readDay({ snapshot_date, active_pct, liveness_score })

// numbers arrive as text or null, and an old row stays what it was
assert.deepEqual(readDay({ snapshot_date: '2026-12-01', liveness_score: '52.1', active_pct: null }),
  { date: '2026-12-01', liveness_score: 52.1, methodology_version: 'v1.0', active_pct: null, inactive_pct: null, unknown_pct: null })

// compares the corrected shares only, and exactly seven days apart
const days = [day('2027-01-03', 38.4), day('2026-12-28', 37.8, 52), day('2026-12-27', 37.7, 51.8), day('2026-12-26', null, 51.8)]
assert.equal(weekChange(days[0], days), 0.7)
assert.equal(weekChange(day('2027-01-02', 38.1), days), null, 'no corrected share seven days earlier')
assert.equal(weekChange(day('2027-01-05', 38.1), days), null, 'a missing day is not replaced by another one')
assert.equal(weekChange(null, days), null)

// the view reads what the one rule recorded, and has no rule of its own
const sql = readFileSync(new URL('../migrations/20270101_1400_ghost_index_from_record.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '')
assert.equal(sql.split(`activity_rule = ${ACTIVITY_RULE}`).length - 1, 2)
for (const column of ['activity_status', 'last_event_at', 'github_pushed_at']) assert.ok(!sql.includes(column), column)
console.log('ghost-index: all checks passed')
