/**
 * GET /api/ghost-index/v1
 *
 * Returns the AgentCrush Ghost Index: the share of the agents in our daily record
 * that are active, inactive or unknown. Rule: src/lib/activity.js.
 *
 * Query params:
 *   ?history=N   — include last N days of daily snapshots (default 30, max 365)
 *   ?live=true   — work it out from the newest daily record instead of the last stored day
 *
 * x402 pricing: FREE — this endpoint is intentionally open to maximize citation.
 * See /api/trust/evaluate for premium endpoints.
 *
 * Cache: 1h (snapshot is computed nightly; real-time option bypasses cache).
 */

import { createClient } from '@/lib/supabase-client'
import { trackHit } from '@/lib/telemetry'
import { DEFINITION, GHOST_INDEX_COLUMNS, VERSION_NOTE, readDay, weekChange } from '@/lib/ghost-index'

export const runtime = 'nodejs'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

// Shares only: this endpoint does not publish how many agents are tracked.
const pct = (part, whole) => (whole > 0 && part != null ? Math.round((part / whole) * 1000) / 10 : null)
const shares = (breakdown) => Object.fromEntries(
  Object.entries(breakdown ?? {}).map(([category, c]) => [category, { liveness: c.liveness, inactive: c.inactive ?? null, unknown: c.unknown ?? null }])
)

export async function GET(req) {
  trackHit('/api/ghost-index/v1', req, 'free_200')
  const { searchParams } = new URL(req.url)
  const historyDays = Math.min(Math.max(parseInt(searchParams.get('history'), 10) || 30, 1), 365)
  const live = searchParams.get('live') === 'true'

  const supabase = db()

  try {
    let current

    if (live) {
      // Real-time computation from ghost_index_live view
      const { data, error } = await supabase
        .from('ghost_index_live')
        .select('*')
        .single()
      if (error) throw error
      current = data
    } else {
      // Latest stored snapshot
      const { data, error } = await supabase
        .from('ghost_index_daily')
        .select('*')
        .order('snapshot_date', { ascending: false })
        .limit(1)
        .single()
      if (error) throw error
      current = data
    }

    // History. At least 8 days, so that the change against a week ago can be worked out.
    const { data: rows } = await supabase
      .from('ghost_index_daily')
      .select(GHOST_INDEX_COLUMNS)
      .order('snapshot_date', { ascending: false })
      .limit(Math.max(historyDays, 8))
    const history = (rows || []).map(readDay)
    const today = readDay(current)

    const payload = {
      ghost_index: {
        date:                 today.date,
        liveness_score:       today.liveness_score,
        active_pct:           today.active_pct,
        inactive_pct:         today.inactive_pct,
        unknown_pct:          today.unknown_pct,
        delta_7d:             weekChange(today, history),
        category_breakdown:   shares(current.category_breakdown),
        evidence_ranked_pct:  pct(current.evidence_ranked, current.total_agents),
        computed_at:          current.computed_at ?? current.snapshot_date,
        methodology_version:  today.methodology_version,
      },
      definition: {
        ...DEFINITION,
        liveness_score: 'The same as active_pct since v2.0.',
        note: VERSION_NOTE,
        verify: today.methodology_version === 'v1.0' ? null : `The shares can be recomputed from https://agentcrush.xyz/api/verify/rows?date=${today.date} (is_alive: true = active, false = inactive, null = unknown).`,
      },
      history: history.slice(0, historyDays),
      methodology_url: 'https://agentcrush.xyz/methodology#ghost-index',
      source_url:      'https://agentcrush.xyz/ghost-index',
      _attribution: {
        index:      'AgentCrush Ghost Index',
        version:    today.methodology_version,
        produced_by:'https://agentcrush.xyz',
        license:    'CC-BY-4.0',
        cite_as:    `AgentCrush Ghost Index ${today.methodology_version}: ${today.liveness_score}% active on ${today.date}`,
      },
    }

    const cacheHeader = live ? 'no-store' : 'public, max-age=3600, s-maxage=3600'

    return Response.json(payload, {
      status: 200,
      headers: { ...CORS, 'Cache-Control': cacheHeader },
    })
  } catch (err) {
    return Response.json(
      { error: err.message },
      { status: 500, headers: CORS }
    )
  }
}
