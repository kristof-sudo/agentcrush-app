import { comparableRows, RULE_CHANGE_NOTE } from './scoringRules.js'
import { snapshotDb } from './snapshot-db.js'

/** Fewer comparable days than this say nothing about a direction. The agent pages use the same number. */
export const MIN_TREND_DAYS = 7

/** rising / falling / flat over rows scored by one rule, oldest first. null = too few days to say. */
export function trendOf(first, last, days) {
  if (days < MIN_TREND_DAYS || !(first > 0) || last == null) return null
  if (last > first * 1.05) return 'rising'
  return last < first * 0.95 ? 'falling' : 'flat'
}

/** Turns daily snapshot rows (oldest first) into a history and a summary that never compares two scoring rules. */
export function summarizeHistory(rows) {
  const history = (rows || []).map((r) => ({ date: r.snapshot_date, rank: r.rank ?? null, score_total: r.score ?? null }))
  const scored = comparableRows(history, 'date')
  const first = scored.length >= MIN_TREND_DAYS ? scored[0] : null
  const last = history[history.length - 1] ?? null
  return {
    history,
    compared_days: scored.length,
    summary: {
      days_recorded: history.length,
      compared_from: first?.date ?? null,
      rank_start: first?.rank ?? null,
      rank_current: last?.rank ?? null,
      score_start: first?.score_total ?? null,
      score_current: last?.score_total ?? null,
      trend: trendOf(first?.score_total, last?.score_total, scored.length),
    },
    ...(scored.length < history.length ? { note: RULE_CHANGE_NOTE } : {}),
  }
}

/** The day before a window of `days` UTC days that ends today. Read with .gt(): .gte() would return one day too many. */
export const dayBeforeWindow = (days, now = Date.now()) => new Date(now - days * 86400000).toISOString().slice(0, 10)

/** The daily snapshots of one agent. The rankings table can't answer this: it holds only the latest row. */
export async function readSnapshots(agentId, days) {
  return snapshotDb()
    .from('agent_snapshots')
    .select('snapshot_date, rank, score')
    .eq('agent_id', agentId)
    .gt('snapshot_date', dayBeforeWindow(days))
    .order('snapshot_date', { ascending: true })
}
