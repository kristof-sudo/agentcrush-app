/**
 * ghost-index.js: how to read ghost_index_daily, and the public words about it.
 *
 * Since v2.0 the index is the share of the daily record that is active, by the one rule in activity.js.
 * active_pct, inactive_pct and unknown_pct exist for every day since FIRST_DAY. liveness_score holds the value
 * as it was published that day: until the change it followed v1.0, which counted a label that never updated.
 * Never compare liveness_score across versions; compare active_pct.
 */

export const FIRST_DAY = '2026-12-27'

export const GHOST_INDEX_COLUMNS = 'snapshot_date, liveness_score, methodology_version, active_pct, inactive_pct, unknown_pct'

export const DEFINITION = {
  active: 'We hold a dated public signal from the last 30 days, such as a code push.',
  inactive: 'We checked its code repository in the last 7 days, and its newest signal is older than 30 days.',
  unknown: 'We have no current signal, so we cannot say. Unknown does not mean inactive.',
}

export const VERSION_NOTE =
  'Until v2.0 the index also counted agents that carried an "active" label which was never updated, and it left unknown out. On 30 December 2026 that rule gave 52%. The corrected rule gives 38% active, 44% inactive and 18% unknown for the same day. Values published under v1.0 are unchanged and not comparable with v2.0. Shares by the corrected rule start on 27 December 2026.'

const num = (v) => (v == null ? null : Number(v))

/** One stored day as public numbers. */
export const readDay = (row) => ({
  date: row.snapshot_date,
  liveness_score: num(row.liveness_score),
  methodology_version: row.methodology_version ?? 'v1.0',
  active_pct: num(row.active_pct),
  inactive_pct: num(row.inactive_pct),
  unknown_pct: num(row.unknown_pct),
})

/** Change of the active share against exactly 7 days earlier, in points. Null if either day has none. */
export function weekChange(current, days) {
  if (current?.active_pct == null || !current.date) return null
  const before = new Date(Date.parse(`${current.date}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10)
  const then = days.find((d) => d.date === before)?.active_pct
  return then == null ? null : Math.round((current.active_pct - then) * 10) / 10
}
