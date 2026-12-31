/**
 * GET /api/trends/summary
 *
 * LLM-readable summary of the AgentCrush ecosystem dashboard at /trends.
 * Free, no auth, 10-minute cache.
 *
 * Strategy: brain Decisions/2026-06-06-agent-native-strategy.md (R-4.4)
 */

import { createClient } from '@/lib/supabase-client'
import { snapshotDb } from '@/lib/snapshot-db'
import { apiOk, apiError, corsPreflight } from '@/lib/api-response'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const ENDPOINT_URL = 'https://agentcrush.xyz/api/trends/summary'
const SOURCE_URL = 'https://agentcrush.xyz/trends'

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('Supabase not configured')
  return createClient(url, key)
}

export async function OPTIONS() { return corsPreflight() }

export async function GET() {
  try {
    const supabase = db()

    // Counts
    const { count: total }           = await supabase.from('agents').select('id', { count: 'exact', head: true })
    const { count: evidenceRanked }  = await supabase.from('agents').select('id', { count: 'exact', head: true }).eq('tier', 'evidence_ranked')
    if (!total) throw new Error('agent count lookup failed')
    // Shares only: this endpoint does not publish how many agents are tracked.
    const pct = (n) => Math.round(((n || 0) / total) * 1000) / 10

    // Category mix
    const cats = ['model_family', 'tokenized', 'service', 'developer', 'mcp_server']
    const categoryMixPct = {}
    for (const c of cats) {
      const { count } = await supabase.from('agents').select('id', { count: 'exact', head: true }).eq('primary_category', c)
      categoryMixPct[c] = pct(count)
    }

    // Days in the last 30 with a sealed daily record: one anchor row per day. Today's may still be missing.
    const { count: daysCovered, error: daysError } = await snapshotDb()
      .from('snapshot_anchors')
      .select('snapshot_date', { count: 'exact', head: true })
      .gt('snapshot_date', new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10))
    if (daysError || daysCovered == null) throw new Error('daily record lookup failed')

    // Movers
    const { data: topUp } = await supabase
      .from('agents')
      .select('handle, display_name, weekly_delta, tier, primary_category')
      .not('weekly_delta', 'is', null)
      .gt('weekly_delta', 0)
      .order('weekly_delta', { ascending: false })
      .limit(10)
    const { data: topDown } = await supabase
      .from('agents')
      .select('handle, display_name, weekly_delta, tier, primary_category')
      .not('weekly_delta', 'is', null)
      .lt('weekly_delta', 0)
      .order('weekly_delta', { ascending: true })
      .limit(10)

    const summaryLine = `${pct(evidenceRanked)}% of the agents AgentCrush tracks are evidence-ranked. The daily record covers ${daysCovered} of the last 30 days. ${topUp?.length ? `Top mover this week: ${topUp[0].display_name || topUp[0].handle} (+${topUp[0].weekly_delta}).` : 'No agent has a recorded weekly rank change right now.'}`

    return apiOk({
      type: 'ecosystem_trends_summary',
      url: SOURCE_URL,
      summary: summaryLine,
      evidence_ranked_pct: pct(evidenceRanked),
      category_mix_pct: categoryMixPct,
      daily_snapshots: {
        window: '30d',
        days_covered: daysCovered,
      },
      top_weekly_movers: {
        up: (topUp || []).map(a => ({
          handle: a.handle, name: a.display_name || a.handle,
          weekly_delta: a.weekly_delta, tier: a.tier, primary_category: a.primary_category,
          profile_url: `https://agentcrush.xyz/agent/${encodeURIComponent(a.handle)}`,
        })),
        down: (topDown || []).map(a => ({
          handle: a.handle, name: a.display_name || a.handle,
          weekly_delta: a.weekly_delta, tier: a.tier, primary_category: a.primary_category,
          profile_url: `https://agentcrush.xyz/agent/${encodeURIComponent(a.handle)}`,
        })),
      },
      limitations: [
        'weekly_delta started populating 2026-06-02; full-week data lands ~2026-06-09.',
        'weekly_delta was reset to 0 for every agent on 2026-12-27, when one set of scoring rules was applied to all agents. Agents without a recorded change are not listed as movers.',
        'Tier transitions are gated by methodology rules — not all rank changes flip tier.',
      ],
      methodology_url: 'https://agentcrush.xyz/methodology',
      last_updated: new Date().toISOString(),
    }, {
      sourceUrl: SOURCE_URL,
      methodologyUrl: 'https://agentcrush.xyz/methodology',
      endpointUrl: ENDPOINT_URL,
      headers: { 'Cache-Control': 'public, max-age=600, s-maxage=600, stale-while-revalidate=300' },
    })

  } catch (e) {
    return apiError({
      status: 503,
      code: 'temporary_unavailable',
      message: 'Trends summary temporarily unavailable.',
      hint: 'Retry after 30 seconds.',
      suggest: { docs_url: SOURCE_URL, example_request: ENDPOINT_URL },
      sourceUrl: SOURCE_URL,
      endpointUrl: ENDPOINT_URL,
    })
  }
}
