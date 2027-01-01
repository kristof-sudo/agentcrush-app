/** The model family ranking has ended: nothing serves its old numbers.  node tests/model-family-ended.mjs */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { MODEL_FAMILY_RANKING_ENDED } from '../src/lib/modelFamilyData.js'
import { CORRECTIONS } from '../src/lib/corrections.js'

const root = new URL('../src/', import.meta.url).pathname
const readers = readdirSync(root, { recursive: true }).filter((f) => /\.js$/.test(f) && readFileSync(root + f, 'utf8').includes('agent_score_model_family'))
// The findings article of May 2026 shows that day's launch and says that the ranking has ended.
assert.deepEqual(readers, ['app/labs/findings/methodology-v1-launch/page.js'])
assert.ok(CORRECTIONS.some((c) => MODEL_FAMILY_RANKING_ENDED.correction_url.endsWith(`#${c.id}`)))
assert.equal(MODEL_FAMILY_RANKING_ENDED.status, 'ended')
console.log('model family ranking ended: ok')
