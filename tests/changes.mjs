/** No changes surface may show a kind of change that src/lib/changes.js leaves out. No database.  node tests/changes.mjs */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { changesByType, reportedOnly } from '../src/lib/changes.js'
import { isDay } from '../src/lib/day.js'

let asked
const db = createClient('http://db.test', 'x', { global: { fetch: async (url) => { asked = new URL(url); return new Response('[]') } } })
const { error } = await reportedOnly(db.from('changes_today_v1').select('handle')).limit(5)
assert.equal(error, null)
assert.equal(asked.searchParams.get('change_type'), 'not.in.(resurrected)')
assert.equal(asked.searchParams.get('tier'), 'neq.archived')

// each kind has its own limit: many rank moves must not hide the new agents
const many = { rank_up: 900, new_agent: 2 }
const asks = []
const full = createClient('http://db.test', 'x', { global: { fetch: async (url) => {
  const q = new URL(url).searchParams
  const type = q.getAll('change_type').find((v) => v.startsWith('eq.')).slice(3)
  asks.push({ type, order: q.get('order'), hidden: q.getAll('change_type').includes('not.in.(resurrected)') })
  return new Response(JSON.stringify(Array.from({ length: Math.min(many[type] || 0, Number(q.get('limit'))) }, (_, i) => ({ change_type: type, handle: `a${i}` }))))
} } })
const read = await changesByType(() => full.from('changes_today_v1').select('change_type, handle'), ['rank_up', 'rank_down', 'new_agent', 'resurrected'], { limit: 25 })
assert.deepEqual(Object.fromEntries(Object.entries(read.rows).map(([t, r]) => [t, r.length])), { rank_up: 25, rank_down: 0, new_agent: 2 })
assert.deepEqual(read.cut, ['rank_up'])
assert.ok(asks.every((a) => a.hidden) && !asks.some((a) => a.type === 'resurrected'))
assert.equal(asks.find((a) => a.type === 'rank_up').order, 'detail->delta.desc,happened_at.desc')
assert.equal(asks.find((a) => a.type === 'rank_down').order, 'detail->delta.asc,happened_at.desc')

// every file that reads the view goes through it
const readers = execSync("grep -rl \"from('changes_today_v1')\" src runtime", { encoding: 'utf8' }).trim().split('\n')
assert.ok(readers.length >= 5)
for (const file of readers) assert.match(readFileSync(file, 'utf8'), /(reportedOnly\((db\(\)|supabase|client|sb)|changesByType\(\(\) => supabase|const query = \(\) => (supabase|client))\s*\.from\('changes_today_v1'\)/, file)
for (const file of readers) if (/const query = /.test(readFileSync(file, 'utf8'))) assert.match(readFileSync(file, 'utf8'), /changesByType\(query/, file)
// a day asked for by date must exist, otherwise the database error reached the caller as a 500
for (const day of ['2026-12-31', '2028-02-29']) assert.ok(isDay(day), day)
for (const day of ['YYYY-MM-DD', '2026-13-45', '2026-02-30', '0000-01-01', '2026-1-1', '', null]) assert.ok(!isDay(day), String(day))
console.log('changes: ok')
