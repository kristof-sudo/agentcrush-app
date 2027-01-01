/**
 * GET /api/changes/v1
 *
 * "What changed today" — the daily diff of the AgentCrush index.
 * Rank movers (day-over-day), new agents indexed, tier promotions,
 * and deaths (30-day liveness window expired).
 *
 * Query params:
 *   ?days=N   — window in days, 1–7 (default 1)
 *
 * x402 pricing: FREE — open to maximize citation, same policy as /api/ghost-index/v1.
 *
 * Cache: 15 min.
 */

import { createClient } from '@/lib/supabase-client'
import { NOT_REPORTED, changesByType } from '@/lib/changes'
import { trackHit } from '@/lib/telemetry'

export const runtime = 'nodejs'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

const TYPES = ['rank_up', 'rank_down', 'new_agent', 'tier_promotion', 'died', 'resurrected']

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function GET(req) {
  trackHit('/api/changes/v1', req, 'free_200')
  const { searchParams } = new URL(req.url)
  const days = Math.min(Math.max(parseInt(searchParams.get('days') || '1', 10) || 1, 1), 7)
  const since = new Date(Date.now() - days * 86400000).toISOString()

  try {
    const client = db()
    const query = () => client
      .from('changes_today_v1')
      .select('change_type, handle, display_name, primary_category, tier, detail, happened_at')
    const [moves, rest] = await Promise.all([
      changesByType(query, ['rank_up', 'rank_down'], { since, limit: 25 }),
      changesByType(query, TYPES.filter((t) => !t.startsWith('rank_')), { since, limit: 200 }),
    ])
    const changes = { ...Object.fromEntries(TYPES.map((t) => [t, []])), ...moves.rows, ...rest.rows }
    const cut = [...moves.cut, ...rest.cut]

    return Response.json(
      {
        window_days: days,
        as_of: new Date().toISOString(),
        counts: Object.fromEntries(TYPES.map((t) => [t, t in NOT_REPORTED ? null : changes[t].length])),
        // counts are the rows listed here; these kinds had more in the window than we list
        more_than_listed: cut,
        changes,
        not_reported: NOT_REPORTED,
        methodology: 'https://agentcrush.xyz/methodology',
        source: 'https://agentcrush.xyz/changes',
      },
      { headers: { ...CORS, 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=3600' } }
    )
  } catch (e) {
    return Response.json(
      { error: 'changes_unavailable', detail: e.message },
      { status: 503, headers: CORS }
    )
  }
}
