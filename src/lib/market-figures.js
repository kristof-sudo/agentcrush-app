import { snapshotDb } from './snapshot-db.js'

/**
 * Rows of agent_score_tokenized_v1 with the time we read their market figures.
 *
 * The view holds the figures without a date, and a token that leaves the Virtuals list keeps its last ones, so
 * each row needs its own. token_price_usd stays out: Virtuals sends that price in units of 10^-18, and the daily
 * copy (runtime/virtuals-agents-adapter.mjs) stores it unconverted. Every other figure is in whole US dollars.
 *
 * @param rows need virtuals_id
 */
export async function datedMarketRows(rows, db) {
  const ids = rows.map((r) => r.virtuals_id).filter((id) => id != null)
  let readAt = new Map()
  try {
    const { data } = ids.length
      ? await (db || snapshotDb()).from('virtuals_agents').select('virtuals_id, last_seen_at').in('virtuals_id', ids)
      : { data: [] }
    readAt = new Map((data || []).map((d) => [String(d.virtuals_id), d.last_seen_at]))
  } catch { /* the figures are still right, only their date is unknown */ }
  return rows.map(({ token_price_usd: _, ...r }) => ({ ...r, figures_read_at: readAt.get(String(r.virtuals_id)) ?? null }))
}

/** The day of the newest reading, or null. */
export const newestReading = (rows) => rows.map((r) => r.figures_read_at).filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).pop() ?? null

/** 103844877.58 -> "$103.8M". Null stays unknown. */
export function shortUsd(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return null
  return Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: Math.abs(n) < 1000 ? 0 : 1 })
}
