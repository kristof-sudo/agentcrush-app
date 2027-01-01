/** The published scoring rules match the database, and nothing brings hand-set values back.  node tests/scoring-rules.mjs */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  SCORING_RULE_SINCE, OVERALL_RULE, EVIDENCE_SOURCES, EVIDENCE_MIN, RULES_TEXT, comparableRows, crossesRuleChange, categoryRank,
} from '../src/lib/scoringRules.js'

const root = new URL('..', import.meta.url).pathname
const sql = readFileSync(join(root, 'migrations/20261227_0100_same_scoring_rules.sql'), 'utf8')
const categorySql = readFileSync(join(root, 'migrations/20270101_1500_category_ranks_without_archived.sql'), 'utf8')
const has = (text) => assert.ok(sql.includes(text), `not in the migration: ${text}`)

// numbers and date
assert.equal(sql.split(`DATE '${SCORING_RULE_SINCE}'`).length - 1, 2)
has(`round(${OVERALL_RULE.starsFactor} * log(`)
has(`interval '30 days' THEN ${OVERALL_RULE.active30}`)
has(`interval '90 days' THEN ${OVERALL_RULE.active90}`)
has(`github_pushed_at IS NULL THEN ${OVERALL_RULE.unknown}`)
const columns = { github: 'github_available OR a.github_stars_live IS NOT NULL', package_usage: 'package_usage_available', dependency: 'dependency_available', docs_quality: 'docs_quality_available', hn: 'hn_available' }
for (const [key, weight] of Object.entries(EVIDENCE_SOURCES)) has(`WHEN p.${columns[key]} THEN ${weight.toFixed(2)}`)
has(`) >= ${EVIDENCE_MIN.toFixed(2)}`)
// the category views in force have the same formulas as the files they replace; only archived entries are left out
const view = (text, name) => {
  const start = text.search(new RegExp(`CREATE (OR REPLACE )?VIEW (public\\.)?${name} AS`))
  assert.ok(start >= 0, `${name} not found`)
  return text.slice(text.indexOf(' AS', start), text.indexOf(';', start))
}
const plain = (text) => text.replace(/\s+AND (a\.)?status = 'active' AND (a\.)?tier IS DISTINCT FROM 'archived'/, '')
  .replace(/\s+WHERE a\.status = 'active' AND a\.tier IS DISTINCT FROM 'archived'/, '')
  .replace(/WHERE \((primary_category = .*)\)$/m, 'WHERE $1')
for (const [name, file] of Object.entries({
  agent_score_service_v1: '20260516_2210_service_v11_forks_replaces_xp.sql',
  agent_score_tokenized_v1: '20260516_2200_tokenized_v11_tvl_replaces_xp.sql',
  agent_score_v2_rank_comparison: '20261227_0100_same_scoring_rules.sql',
  agent_score_mcp_server_v1: '20261227_0100_same_scoring_rules.sql',
})) {
  const now = view(categorySql, name)
  assert.ok(now.includes("tier IS DISTINCT FROM 'archived'"), `${name} ranks archived entries`)
  assert.equal(plain(now), view(readFileSync(join(root, 'migrations', file), 'utf8'), name), `${name} changed more than the filter`)
}
for (const weight of Object.values(EVIDENCE_SOURCES)) assert.ok(RULES_TEXT.evidence.includes(weight.toFixed(2)))
for (const points of ['active30', 'active90', 'unknown']) assert.ok(RULES_TEXT.rank.includes(OVERALL_RULE[points].toLocaleString('en-US')))

// no agent, company or model family is named in the rules
const code = sql.replace(/--.*$/gm, '')
for (const name of ['openai', 'anthropic', 'claude', 'gemini', 'google', 'model_family']) assert.ok(!code.toLowerCase().includes(name), `${name} is named in the scoring rules`)

// nothing compares across a rule change
const day = (snapshot_date) => ({ snapshot_date })
assert.equal(comparableRows([day('2026-12-25'), day('2026-12-26')]).length, 2)
assert.deepEqual(comparableRows([day('2026-12-26'), day('2026-12-27'), day('2026-12-28')]), [day('2026-12-27'), day('2026-12-28')])
assert.deepEqual(comparableRows(null), [])
assert.equal(crossesRuleChange('2026-12-26', '2026-12-27'), true)
assert.equal(crossesRuleChange('2026-12-27', '2027-01-03'), false)
assert.equal(crossesRuleChange('2026-12-20', '2026-12-26'), false)

// the retired columns are read nowhere, and "verified" has one source
const files = (dir) => readdirSync(join(root, dir), { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => join(dir, f))
for (const file of [...files('src'), ...files('runtime'), ...files('tools')]) {
  const text = readFileSync(join(root, file), 'utf8').replace(/\b(visibility|reputation)_score: 0,/g, '')
  assert.doesNotMatch(text, /visibility_score|reputation_score|score_visibility|score_reputation|socially_visible/, `${file} uses a retired hand-set value`)
  assert.doesNotMatch(text, /premium_frame_enabled/, `${file}: a paid feature must not affect how an agent is shown`)
  assert.doesNotMatch(text, /verified \|\| \w+\.identity_status/, `${file}: verified has one rule`)
}


// An agent without enough evidence has a position in its category view, but no rank
assert.equal(categoryRank({ rank_v2_c_public: 1201, evidence_ready_for_public_rank: false }, 'rank_v2_c_public'), null)
assert.equal(categoryRank({ rank_v2_c_public: 3, evidence_ready_for_public_rank: true }, 'rank_v2_c_public'), 3)
assert.equal(categoryRank(null, 'rank_v2_c_public'), null)

console.log('scoring rules: ok')
