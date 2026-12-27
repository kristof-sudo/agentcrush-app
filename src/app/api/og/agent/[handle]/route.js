import { createClient } from '@supabase/supabase-js'
import { linkCard } from '@/lib/linkCard'
import { activityOf, ACTIVITY_COLUMNS } from '@/lib/activity'

export const runtime = 'edge'

/**
 * The link picture of one agent. ?shape=wide gives 1200x630 for X and others; Farcaster needs 3:2 (1200x800).
 * The public key sees only listed agents.
 */
export async function GET(req, context) {
  const handle = String((await context.params)?.handle ?? '').trim()
  const height = new URL(req.url).searchParams.get('shape') === 'wide' ? 630 : 800
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const supabase = handle && url && key ? createClient(url, key) : null

  const { data: agent, error } = supabase
    ? await supabase.from('agents').select(`id, handle, display_name, tier, ${ACTIVITY_COLUMNS}`).ilike('handle', handle).maybeSingle()
    : { error: true }
  // Couldn't look it up: that says nothing about the agent.
  if (error) return new Response(null, { status: 302, headers: { location: 'https://agentcrush.xyz/og-default.png' } })
  if (!agent) return linkCard({ tag: 'BACKGROUND CHECK', title: 'We don’t track this agent', subtitle: 'That means unknown, not bad.', height })

  // Overall rank, as on the agent page. The table holds only the latest row per agent.
  const { data: ranking } = await supabase
    .from('rankings').select('global_rank').eq('agent_id', agent.id)
    .order('computed_at', { ascending: false }).limit(1).maybeSingle()

  const { active } = activityOf(agent)
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const response = await linkCard({
    tag: 'BACKGROUND CHECK',
    title: (agent.display_name || agent.handle).slice(0, 60),
    subtitle: `As of ${today}`,
    rows: [
      { text: 'Active in the last 30 days', value: active === null ? 'Unknown' : active ? 'Yes' : 'No' },
      { text: 'Enough measured evidence', value: agent.tier === 'evidence_ranked' ? 'Yes' : 'No' },
      ...(ranking?.global_rank ? [{ text: 'Overall rank', value: `#${ranking.global_rank}` }] : []),
    ],
    height,
  })
  response.headers.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600')
  return response
}
