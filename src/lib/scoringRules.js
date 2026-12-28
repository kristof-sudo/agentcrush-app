/**
 * scoringRules.js: the public scoring rules, in one place for the site, the APIs and the workers.
 *
 * The rules themselves run in the database (migrations/20261227_0100_same_scoring_rules.sql).
 * tests/scoring-rules.mjs checks that the numbers and the date here match that file.
 *
 * No imports, so runtime/ and tools/ can load it as well.
 */

/** First daily record scored by the current rule. Ranks and scores before it are not comparable. */
export const SCORING_RULE_SINCE = '2026-12-27'

export const OVERALL_RULE = {
  starsFactor: 500,
  active30: 3000,
  active90: 1200,
  unknown: 300,
  formula: '500 × log10(GitHub stars + 1) + activity',
}

/** Weight of each measured source in the evidence rule. */
export const EVIDENCE_SOURCES = { github: 0.2, package_usage: 0.2, dependency: 0.15, docs_quality: 0.1, hn: 0.1 }
export const EVIDENCE_MIN = 0.5

export const RULES_TEXT = {
  rank: 'Overall rank: 500 × log10(GitHub stars + 1), plus 3,000 for a code push in the last 30 days, 1,200 for one in the last 90 days, 0 if older, or 300 if we cannot tell. If several entries share one repository, its stars are split between them.',
  unranked: 'If we measure neither stars nor a code push, there is no rank and no score. That means unknown, not bad.',
  active: 'Active: a dated public signal, such as a code push, in the last 30 days. Unknown if we hold no current signal.',
  evidence: 'Evidence-ranked: we hold measured data worth at least 0.50 from five sources: GitHub 0.20, package downloads 0.20, dependent projects 0.15, documentation 0.10, Hacker News 0.10. Or: a GitHub or package score of 90 or more, with at least two of the five scores above 50. Checked every week, in both directions.',
  verified: 'Verified: only when the owner has proven control of the profile. It adds no points.',
}

export const DEVELOPER_LIMITATIONS = [
  'Fixed weights: GitHub 20, package usage 20, dependency adoption 15, docs 10, Hacker News 10, and 15 for two retired inputs. Score = weighted sum ÷ 0.90. A missing signal counts as 20 of 100. Agents without enough evidence get 75% of their score.',
  'We don’t read every source for every agent every week: documentation, package and Hacker News data come in turns. A source we haven’t read yet counts as missing, not as bad.',
  'The two retired inputs (hand-linked ecosystem relationships, claim status) were not measurements. Since 27 December 2026 they count as 20 of 100 for every agent, so they can’t change the order.',
]

export const RULE_CHANGE_NOTE =
  `The scoring rule changed on ${SCORING_RULE_SINCE}: values typed in by hand were removed. Ranks and scores before and after that date are not comparable. See https://agentcrush.xyz/methodology#rule-change`

/** Rows scored by the current rule. Falls back to all rows while none exist yet. */
export function comparableRows(rows, dateKey = 'snapshot_date') {
  const list = rows || []
  const latest = list.reduce((m, r) => (r[dateKey] > m ? r[dateKey] : m), '')
  return latest >= SCORING_RULE_SINCE ? list.filter((r) => r[dateKey] >= SCORING_RULE_SINCE) : list
}

/** True when the two dates (YYYY-MM-DD) were scored by different rules. */
export function crossesRuleChange(a, b) {
  const [from, to] = a < b ? [a, b] : [b, a]
  return from < SCORING_RULE_SINCE && to >= SCORING_RULE_SINCE
}

/** Every agent has a position in its category view, measured or not. Only the ones with enough evidence are ranked. */
export function categoryRank(row, column) {
  return row?.evidence_ready_for_public_rank ? row[column] ?? null : null
}
