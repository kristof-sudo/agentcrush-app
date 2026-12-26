/**
 * activity.js: the one rule for "is this agent active?".
 *
 * Active   = we hold a dated public signal (a code push or a recorded event) from the last 30 days.
 * Inactive = we watch its repository, checked it in the last 7 days, and the newest signal is older than 30 days.
 * Unknown  = anything else. An old `last_event_at` alone never means "inactive": no job has written
 *            that column since July 2026, so silence there is our gap and not the agent's.
 *
 * Why it exists: until December 2026 most of the site and the daily record trusted
 * `agents.activity_status = 'active'`. That column was set once by seed migrations and no job
 * ever turned it off, so the recorded flag never changed for any agent. It is deliberately not
 * an input here. Use this module everywhere instead of testing the columns directly.
 *
 * No imports, so the workers in runtime/ and tools/ can load it as well as the site.
 */

export const ACTIVITY_WINDOW_DAYS = 30
/** Written to agent_snapshots.activity_rule. Rows without it hold the old, frozen flag. */
export const ACTIVITY_RULE = 2
/** Columns to select from `agents` before calling activityOf(). */
export const ACTIVITY_COLUMNS = 'github_url, github_pushed_at, github_checked_at, last_event_at'

const DAY = 86400000
// If we have not managed to read the repository for this long, an old push date may be our gap.
const STALE_CHECK_DAYS = 7

const time = (v) => {
  const t = v ? Date.parse(v) : NaN
  return Number.isFinite(t) ? t : null
}

/**
 * @param {object} agent  row with ACTIVITY_COLUMNS
 * @param {number} [now]  ms timestamp
 * @returns {{active: boolean|null, state: 'active'|'inactive'|'unknown', last_signal_at: string|null, source: 'github_push'|'event'|null, days: number|null}}
 */
export function activityOf(agent, now = Date.now()) {
  const signals = [
    { source: 'github_push', t: time(agent?.github_pushed_at) },
    { source: 'event', t: time(agent?.last_event_at) },
  ].filter((s) => s.t !== null && s.t <= now + DAY).sort((a, b) => b.t - a.t)

  const latest = signals[0]
  if (!latest) return { active: null, state: 'unknown', last_signal_at: null, source: null, days: null }

  const age = now - latest.t
  const base = { last_signal_at: new Date(latest.t).toISOString(), source: latest.source, days: Math.max(0, Math.floor(age / DAY)) }
  if (age <= ACTIVITY_WINDOW_DAYS * DAY) return { active: true, state: 'active', ...base }

  const checked = time(agent.github_checked_at)
  const watched = Boolean(agent.github_url) && time(agent.github_pushed_at) !== null && checked !== null && now - checked <= STALE_CHECK_DAYS * DAY
  return watched ? { active: false, state: 'inactive', ...base } : { active: null, state: 'unknown', ...base }
}

/** Columns to select from `agent_snapshots` before calling recordedActivity(). */
export const SNAPSHOT_ACTIVITY_COLUMNS = 'is_alive, activity_rule, activity_rebuilt'

/**
 * The activity reading of one agent_snapshots row: true, false, or null for "not observed".
 *
 * Rows written before this rule hold a flag that never updated. Their is_alive stays as it is,
 * because it is part of that day's published fingerprint, but it is not a reading. For those days
 * activity_rebuilt holds the answer worked out from the push dates we stored at the time.
 */
export function recordedActivity(row) {
  if (row?.activity_rule === ACTIVITY_RULE) return row.is_alive ?? null
  return row?.activity_rebuilt ?? null
}

/** { observed, active, pct, rebuilt } over a list of agent_snapshots rows. */
export function summarizeActivity(rows) {
  const readings = (rows || []).map(recordedActivity).filter((v) => v !== null)
  const active = readings.filter(Boolean).length
  return {
    observed: readings.length,
    active,
    pct: readings.length ? Math.round((active / readings.length) * 100) : null,
    rebuilt: (rows || []).some((r) => r.activity_rule !== ACTIVITY_RULE),
  }
}

export const REBUILT_ACTIVITY_NOTE =
  'Activity for days before AgentCrush corrected its rule (December 2026) is rebuilt from code push dates stored at the time, or null where none were stored. It is not part of those days\' blockchain fingerprint, which holds an older flag that never updated. Ranks and scores are unaffected.'
