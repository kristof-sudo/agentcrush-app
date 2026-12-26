/**
 * GET /api/reliability/v1 — Agent Reliability Score
 *
 * Per-agent rolling uptime: what fraction of tracked days an agent was alive
 * (Ghost Index rule), collected forward from a real daily liveness signal.
 *
 * Two honest signals are available immediately:
 *   currently_alive   — is the agent alive right now (single-valued, live)
 *   days_since_active — days since its last public signal
 * The rolling reliability_30d / reliability_90d accrue over time. Every row
 * carries `coverage` (building | partial | full) so the number is never
 * presented as deeper than the data behind it.
 *
 * Query params:
 *   ?handle=X   — one agent's reliability detail
 *   (none)      — coverage status + most-reliable leaderboard (once data accrues)
 *
 * x402 pricing: FREE — open to maximize citation (same policy as Ghost Index/PCS).
 * Cache: 1h.
 */

import { createClient } from '@supabase/supabase-js'
import { trackHit } from '@/lib/telemetry'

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

const PAGE = 1000
const SELECT =
  'handle, display_name, primary_category, tier, currently_alive, days_since_active, ' +
  'days_tracked_30d, days_alive_30d, reliability_30d, days_tracked_90d, reliability_90d, ' +
  'last_alive_date, coverage'

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function GET(req) {
  trackHit('/api/reliability/v1', req, 'free_200')
  const { searchParams } = new URL(req.url)
  const handle = searchParams.get('handle')
  const supabase = db()

  try {
    if (handle) {
      const safe = handle.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
      const { data, error } = await supabase
        .from('agent_reliability_v1')
        .select(SELECT)
        .ilike('handle', safe)
        .maybeSingle()
      if (error) throw error
      if (!data) {
        return Response.json(
          { error: `Agent not found: ${handle}`, hint: 'Use /api/agents/find?q=<keyword> to search.' },
          { status: 404, headers: CORS }
        )
      }
      return Response.json(
        {
          ...data,
          methodology: 'reliability = days with public activity in the previous 30 days / days with an activity reading. Null = no reading. Readings before the December 2026 rule fix are rebuilt from code push dates stored at the time',
          methodology_url: 'https://agentcrush.xyz/methodology',
        },
        { headers: { ...CORS, 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200' } }
      )
    }

    // Index-wide view: shares and most-reliable leaderboard. The database returns at most
    // 1,000 rows per request, so read every page before working out a share.
    const rows = []
    for (;;) {
      const { data, error } = await supabase
        .from('agent_reliability_v1')
        .select(SELECT)
        .order('reliability_30d', { ascending: false, nullsFirst: false })
        .order('handle')
        .range(rows.length, rows.length + PAGE - 1)
      if (error) throw error
      rows.push(...(data || []))
      if (!data || data.length < PAGE) break
    }

    const withScore = rows.filter((r) => r.reliability_30d != null)
    const pct = (part) => (rows.length ? Math.round((part / rows.length) * 1000) / 10 : null)
    const coverage = {}
    for (const r of rows) coverage[r.coverage] = (coverage[r.coverage] || 0) + 1

    return Response.json(
      {
        as_of: new Date().toISOString(),
        currently_alive_pct: pct(rows.filter((r) => r.currently_alive).length),
        scored_pct: pct(withScore.length),
        coverage_pct: Object.fromEntries(Object.entries(coverage).map(([k, n]) => [k, pct(n)])),
        note: 'Percentages are shares of all agents we track. An agent without a current signal is not counted as alive, although it may be.',
        most_reliable: withScore.slice(0, 25).map((r) => ({
          handle: r.handle,
          display_name: r.display_name,
          reliability_30d: r.reliability_30d,
          days_tracked_30d: r.days_tracked_30d,
          coverage: r.coverage,
          currently_alive: r.currently_alive,
          profile_url: `https://agentcrush.xyz/agent/${r.handle}`,
        })),
        methodology_url: 'https://agentcrush.xyz/methodology',
      },
      { headers: { ...CORS, 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200' } }
    )
  } catch (e) {
    return Response.json({ error: 'reliability_unavailable', detail: e.message }, { status: 503, headers: CORS })
  }
}
