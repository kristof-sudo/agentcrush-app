// The card of our public dataset may only describe what is in its files.
import assert from 'node:assert/strict'
import { agentToRecord, buildDatasetCard } from '../runtime/hf-dataset-exporter.mjs'

const now = Date.parse('2027-01-02T03:00:00Z')
const agent = { handle: 'a', display_name: 'A', tier: 'indexed', weekly_delta: 0, github_stars_live: 5, github_url: 'https://github.com/a/a', github_checked_at: '2027-01-01T00:00:00Z', activity_status: 'active' }
const record = (more, options) => agentToRecord({ ...agent, ...more }, { score: 3000, rank: 7, snapshot_date: '2027-01-02' }, { now, ...options })

const card = buildDatasetCard('2027-01-02')
const table = card.split('## Fields of')[1].split('## Usage')[0].split('\n').filter((l) => l.startsWith('| `'))
const described = table.flatMap((l) => [...l.split('|')[1].matchAll(/`(\w+)`/g)].map((m) => m[1]))
assert.deepEqual(described.sort(), Object.keys(record()).sort())
for (const [, field] of card.split('```python')[1].split('```')[0].matchAll(/df\["(\w+)"\]/g)) assert(described.includes(field), field)
assert(!card.includes('undefined'))
assert.match(card, /daily record of \*\*2027-01-02\*\*/)
// how many agents we track, and for how long, is not public
assert.doesNotMatch(card, /[\d,]+ (\w+ )?agents|size_categories|days of/i)

// the old label "active" is never passed on
assert.equal(record({ github_pushed_at: '2027-01-01T00:00:00Z' }).activity_status, 'active')
assert.equal(record({ github_pushed_at: '2026-10-01T00:00:00Z' }).activity_status, 'inactive')
assert.equal(record().activity_status, 'unknown')
assert.deepEqual([record().weekly_delta, record({}, { deltas: false }).weekly_delta], [0, null])
assert.equal(record({ claim_status: 'verification_requested' }).claim_status, 'unclaimed')
console.log('hf dataset: all passed')
