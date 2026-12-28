/**
 * agent-find.js — shared counterparty-discovery query for B11.
 *
 * One implementation, three consumers:
 *   /api/agents/find        (free: top 3 + total count)
 *   /api/agents/find/full   ($0.05 x402 / Pro key: up to 50, full enrichment)
 *   MCP tool find_agents    (free tier shape)
 *
 * "Counterparty-grade" result = ranked candidates with liveness, trust tier,
 * payment rails, and endpoints — the answer to "which agent can I safely pay
 * to do X". Strictly a read-out of existing index data.
 */

import { createClient } from './supabase-client.js'
import { activityOf, summarizeActivity, REBUILT_ACTIVITY_NOTE, SNAPSHOT_ACTIVITY_COLUMNS } from './activity.js'
import { snapshotDb } from './snapshot-db.js'
import { relevance, searchGroups } from './agent-relevance.js'

// Rows ranked in JS per query; nearly every search fits.
const RANK_WINDOW = 1000 // the most the database returns at once

// Active first, then unknown, then inactive: an agent known to be idle must not outrank the others.
// Then how well it fits the asked words, then evidence, then stars.
const LIVENESS_ORDER = ['alive', 'unknown', 'ghost']
function compareCandidates(a, b) {
  const live = (x) => LIVENESS_ORDER.indexOf(livenessOf(x))
  const tier = (x) => (x.tier === 'evidence_ranked' ? 0 : 1)
  return live(a) - live(b) || b.fit - a.fit || tier(a) - tier(b) || (b.github_stars_live ?? -1) - (a.github_stars_live ?? -1)
}

/** One project can be listed twice, for example after a move. The same long tagline is shown once. */
function withoutCopies(rows) {
  const seen = new Set()
  return rows.filter((a) => {
    const text = (a.tagline || '').trim().toLowerCase()
    if (text.length < 40) return true
    return !seen.has(text) && seen.add(text)
  })
}

export const FIND_RAILS = ['x402', 'mcp', 'erc8004', 'ap2', 'erc8183_acp', 'agentic_market_bazaar']

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

function livenessOf(agent) {
  const { active } = activityOf(agent)
  return active === null ? 'unknown' : active ? 'alive' : 'ghost'
}

function railsOf(agent) {
  return (agent.payment_rails_supported || [])
    .filter((r) => r && r.rail && r.status !== 'planned')
    .map((r) => ({ rail: r.rail, status: r.status, evidence_tier: r.evidence_tier }))
}

const SELECT_COLS =
  'id, handle, display_name, tagline, bio, primary_category, secondary_categories, tier, verified, claim_status, github_pushed_at, github_checked_at, last_event_at, github_stars_live, weekly_delta, payment_rails_supported, website_url, github_url, bot_fetch_friendliness_score'

/**
 * @param {object} opts
 * @param {string}  opts.q         a few words for the job (each must be in the name, handle, tagline or bio)
 * @param {string}  [opts.category]  primary_category filter
 * @param {string}  [opts.rails]     payment rail filter (e.g. "x402")
 * @param {boolean} [opts.alive]     only agents alive per the 30-day Ghost Index rule
 * @param {string}  [opts.minTier]   "evidence_ranked" to exclude indexed-only
 * @param {number}  [opts.limit]     max candidates to return (post-filter)
 * @param {boolean} [opts.withTrackRecord]  add each candidate's observed 30-day record (paid tier only)
 */
export async function findAgents({ q, category, rails, alive, minTier, limit = 25, withTrackRecord = false }) {
  const supabase = db()
  const needle = String(q || '').slice(0, 100).replace(/[%_,()]/g, ' ').trim()
  if (!needle) return { error: 'q (capability keyword) is required' }

  // The database narrows it down by the longest asked word; relevance() then checks all of them.
  const groups = searchGroups(needle)
  if (!groups.length) return { error: 'q (capability keyword) is required' }
  const terms = [...groups].sort((a, b) => Math.min(...b.map((t) => t.length)) - Math.min(...a.map((t) => t.length)))[0]

  let query = supabase
    .from('agents')
    .select(SELECT_COLS, { count: 'exact' })
    .eq('status', 'active')
    .neq('tier', 'archived') // old copies, see currentEntry() in agent-address.js
    .or(
      terms.flatMap((t) => ['handle', 'display_name', 'tagline', 'bio'].map((c) => `${c}.ilike.%${t}%`)).join(',')
    )

  if (category) query = query.eq('primary_category', category)
  if (minTier === 'evidence_ranked') query = query.eq('tier', 'evidence_ranked')
  if (rails) query = query.contains('payment_rails_supported', JSON.stringify([{ rail: rails }]))

  // PostgREST cannot AND a second or= param onto the text-match or= (returns
  // empty), so liveness is applied in JS over the top-ranked window below.
  const cappedLimit = Math.min(Math.max(limit, 1), 50)

  query = query
    .order('github_stars_live', { ascending: false, nullsFirst: false })
    .limit(RANK_WINDOW)

  const { data, count, error } = await query
  if (error) return { error: `find unavailable: ${error.message}` }

  const windowed = (count ?? 0) > RANK_WINDOW
  let matches = (data || []).map((a) => ({ ...a, fit: relevance(a, groups) })).filter((a) => a.fit > 0)
  if (alive) matches = matches.filter((a) => livenessOf(a) === 'alive')
  matches = withoutCopies(matches.sort(compareCandidates))
  const rows = matches.slice(0, cappedLimit)

  const records = withTrackRecord ? await trackRecords(rows.map((a) => a.id)) : null

  const candidates = rows.map((a, i) => ({
    rank: i + 1,
    handle: a.handle,
    name: a.display_name || a.handle,
    tagline: a.tagline || (a.bio ? a.bio.slice(0, 140) : null),
    primary_category: a.primary_category,
    tier: a.tier,
    verified: !!a.verified,
    claim_status: a.claim_status,
    liveness: livenessOf(a),
    payment_rails: railsOf(a),
    machine_readiness_score: a.bot_fetch_friendliness_score ?? null,
    scores: {
      github_stars: a.github_stars_live ?? null,
      weekly_delta: a.weekly_delta,
    },
    profile_url: `https://agentcrush.xyz/agent/${a.handle}`,
    trust_eval_url: `https://agentcrush.xyz/api/trust/evaluate?handle=${a.handle}`,
    website_url: a.website_url || null,
    github_url: a.github_url || null,
    ...(records && { track_record: records.get(a.id) ?? null }),
  }))

  return {
    query: needle,
    filters: { category: category || null, rails: rails || null, alive: !!alive, min_tier: minTier || null },
    total_matches: matches.length,
    ...(windowed && { note: `Counted and ranked within the ${RANK_WINDOW} entries with the most GitHub stars; there may be more matches.` }),
    candidates,
    ...(records && { track_record_note: TRACK_RECORD_NOTE }),
    ...(records?.rebuilt && { activity_note: REBUILT_ACTIVITY_NOTE }),
    methodology_url: 'https://agentcrush.xyz/methodology',
  }
}

export const TRACK_RECORD_DAYS = 30
const MIN_READINGS = 7 // below this, a percentage says too little
const CHUNK = 25 // 25 agents x 30 days stays under the 1,000 rows the database returns at once
const TRACK_RECORD_NOTE =
  'track_record: our own daily snapshots of each candidate over the last 30 days (the record fingerprinted and anchored on Base every day). ' +
  'alive_days_pct = share of observed days with a public activity signal; it says nothing about whether the business operates. ' +
  'null below 7 observed days. A missing day means we took no snapshot, not that the agent was down. track_record is null if the record could not be read.'

/**
 * Observed record per agent id over the last TRACK_RECORD_DAYS days. Fail-soft: on a read error
 * every candidate gets track_record: null and the search answer itself is unaffected.
 * @returns {Promise<Map<number, object> & {rebuilt?: boolean}>}
 */
async function trackRecords(ids) {
  const out = new Map()
  if (!ids.length) return out
  try {
    const sdb = snapshotDb()
    const since = new Date(Date.now() - TRACK_RECORD_DAYS * 86400000).toISOString().slice(0, 10)
    const chunks = []
    for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK))
    const results = await Promise.all(
      chunks.map((part) =>
        sdb.from('agent_snapshots')
          .select(`agent_id, snapshot_date, ${SNAPSHOT_ACTIVITY_COLUMNS}`)
          .in('agent_id', part)
          .gt('snapshot_date', since)
          .limit(1000)
      )
    )
    if (results.some((r) => r.error)) return out
    const byAgent = new Map()
    for (const { data } of results) for (const row of data || []) {
      if (!byAgent.has(row.agent_id)) byAgent.set(row.agent_id, [])
      byAgent.get(row.agent_id).push(row)
    }
    for (const id of ids) {
      const rows = byAgent.get(id) || []
      const activity = summarizeActivity(rows)
      if (activity.rebuilt) out.rebuilt = true
      out.set(id, {
        window_days: TRACK_RECORD_DAYS,
        days_recorded: rows.length,
        last_snapshot_date: rows.length ? rows.map((r) => r.snapshot_date).sort().at(-1) : null,
        activity_days_observed: activity.observed,
        alive_days_pct: activity.observed >= MIN_READINGS ? activity.pct : null,
      })
    }
  } catch {
    out.clear()
  }
  return out
}
