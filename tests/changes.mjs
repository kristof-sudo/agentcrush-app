/** No changes surface may show a kind of change that src/lib/changes.js leaves out. No database.  node tests/changes.mjs */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { reportedOnly } from '../src/lib/changes.js'

let asked
const db = createClient('http://db.test', 'x', { global: { fetch: async (url) => { asked = new URL(url); return new Response('[]') } } })
const { error } = await reportedOnly(db.from('changes_today_v1').select('handle')).limit(5)
assert.equal(error, null)
assert.equal(asked.searchParams.get('change_type'), 'not.in.(resurrected)')
assert.equal(asked.searchParams.get('tier'), 'neq.archived')

// every file that reads the view goes through it
const readers = execSync("grep -rl \"from('changes_today_v1')\" src runtime", { encoding: 'utf8' }).trim().split('\n')
assert.ok(readers.length >= 5)
for (const file of readers) assert.match(readFileSync(file, 'utf8'), /reportedOnly\((db\(\)|supabase|client|sb)\s*\.from\('changes_today_v1'\)/, file)
console.log('changes: ok')
