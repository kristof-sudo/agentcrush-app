import Link from 'next/link'
import AgentCard from '@/components/agents/AgentCard'
import { supabaseAnon } from '@/lib/supabase'
import { getTrendDirection, formatRelativeTime, getSignalLong } from '@/lib/why-moving'

export const dynamic = 'force-dynamic'

function formatEcosystemDescription(ecosystemName, categoryDescription) {
  if (categoryDescription) return categoryDescription
  return `${ecosystemName} ecosystem agents, frameworks, and infrastructure tracked on AgentCrush.`
}

function uniqueSorted(values = []) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))
}


export default async function EcosystemPage({ params }) {
  const { name } = await params
  const ecosystemName = decodeURIComponent(name)
  const supabase = supabaseAnon()

  const { data: category } = await supabase
    .from('categories')
    .select('id, name, description, category_group')
    .eq('category_group', 'ecosystem')
    .ilike('name', ecosystemName)
    .maybeSingle()

  let agentList = []

  if (category?.id) {
    const { data: rows, error } = await supabase
      .from('agent_categories')
      .select(`
        agent_id,
        agents!inner (
          id,
          handle,
          display_name,
          avatar_url,
          custom_background_url,
          identity_status,
          premium_frame_enabled,
          tagline,
          archetype,
          framework_name,
          network_name,
          entity_type,
          rankings (
            global_rank,
            score_visibility,
            score_reputation,
            score_total
          )
        )
      `)
      .eq('category_id', category.id)

    if (error) {
      throw new Error(error.message)
    }

    agentList = (rows || [])
      .map((row) => {
        const agent = row.agents
        const ranking = agent?.rankings?.[0]

        if (!agent) return null

        return {
          ...agent,
          global_rank: ranking?.global_rank ?? null,
          score_visibility: ranking?.score_visibility ?? null,
          score_reputation: ranking?.score_reputation ?? null,
          score_total: ranking
            ? (ranking.score_visibility || 0) + (ranking.score_reputation || 0)
            : null,
        }
      })
      .filter(Boolean)
  }

  agentList.sort((a, b) => (b.score_total ?? -1) - (a.score_total ?? -1))

  const frameworks = uniqueSorted(agentList.map((agent) => agent.framework_name))
  const infrastructure = uniqueSorted(agentList.map((agent) => agent.network_name))

  const agentIds = agentList.map((a) => a.id).filter(Boolean)
  let recentEvents = []
  if (agentIds.length > 0) {
    const { data: eventsData } = await supabase
      .from('events')
      .select('id, agent_id, event_type, created_at, metadata')
      .in('agent_id', agentIds)
      .order('created_at', { ascending: false })
      .limit(20)

    recentEvents = eventsData || []
  }

  const agentMap = new Map(agentList.map((a) => [a.id, a]))
  const trendDirection = getTrendDirection(recentEvents)
  const avgScore =
    agentList.length > 0
      ? Math.round(agentList.reduce((sum, a) => sum + (a.score_total || 0), 0) / agentList.length)
      : 0

  const topAgents = agentList.slice(0, 3)
  const trendLabel =
    trendDirection === 'rising'
      ? '↑ Rising'
      : trendDirection === 'active'
      ? '◆ Active'
      : '— Stable'
  const trendStyle =
    trendDirection === 'rising'
      ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/20'
      : trendDirection === 'active'
      ? 'text-violet-300 bg-violet-500/10 border-violet-400/20'
      : 'text-white/50 bg-white/5 border-white/10'

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 md:px-6 text-[#eef0f5]">
      <Link href="/categories" className="text-[15px] text-[#a3a9b8] hover:text-[#eef0f5]">
        ← Back to discovery
      </Link>

      <div className="mt-3 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>{ecosystemName}</h1>
          <p className="mt-2 max-w-2xl text-[#a3a9b8]">
            {formatEcosystemDescription(ecosystemName, category?.description)}
          </p>
        </div>
        <span className={`mt-1 inline-flex items-center rounded-xl border px-3 py-1.5 text-sm font-medium ${trendStyle}`}>
          {trendLabel}
        </span>
      </div>

      {/* Stats row */}
      <div className="mt-6 grid grid-cols-3 gap-3 max-w-lg">
        <div className="rounded-xl border border-white/10 bg-[#11141c] p-3 text-center">
          <div className="text-2xl font-medium text-[#eef0f5]">{agentList.length}</div>
          <div className="text-[13px] text-[#7a8296] mt-0.5">agents</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#11141c] p-3 text-center">
          <div className="text-2xl font-medium text-[#eef0f5]">{avgScore}</div>
          <div className="text-[13px] text-[#7a8296] mt-0.5">avg score</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#11141c] p-3 text-center">
          <div className="text-2xl font-medium text-[#eef0f5]">{recentEvents.length}</div>
          <div className="text-[13px] text-[#7a8296] mt-0.5">recent signals</div>
        </div>
      </div>

      {/* Frameworks and infrastructure tags */}
      {frameworks.length > 0 || infrastructure.length > 0 ? (
        <div className="mt-6 space-y-3">
          {frameworks.length > 0 ? (
            <div>
              <div className="mb-2 text-[13px] font-medium text-[#a3a9b8]">Frameworks</div>
              <div className="flex flex-wrap gap-2">
                {frameworks.map((framework) => (
                  <Link
                    key={framework}
                    href={`/framework/${encodeURIComponent(framework)}`}
                    className="rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[15px] text-[#a3a9b8] hover:bg-white/[0.04] transition"
                  >
                    {framework}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {infrastructure.length > 0 ? (
            <div>
              <div className="mb-2 text-[13px] font-medium text-[#a3a9b8]">Infrastructure</div>
              <div className="flex flex-wrap gap-2">
                {infrastructure.map((item) => (
                  <Link
                    key={item}
                    href={`/infra/${encodeURIComponent(item)}`}
                    className="rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[15px] text-[#a3a9b8] hover:bg-white/[0.04] transition"
                  >
                    {item}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Top agents mini-ranking */}
      {topAgents.length > 0 ? (
        <div className="mt-8">
          <div className="mb-3 text-[15px] font-medium text-[#eef0f5]">Top agents in {ecosystemName}</div>
          <div className="space-y-2">
            {topAgents.map((agent, i) => (
              <Link
                key={agent.id}
                href={`/agent/${encodeURIComponent(agent.handle)}`}
                className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#11141c] px-4 py-3 hover:bg-white/[0.06] transition"
              >
                <span className="text-[15px] font-medium text-[#7a8296] w-5">#{i + 1}</span>
                <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-white/5">
                  {agent.avatar_url || agent.custom_background_url ? (
                    <img
                      src={agent.avatar_url || agent.custom_background_url}
                      alt={agent.display_name || agent.handle}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[13px] text-[#7a8296]">?</div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-[#eef0f5] text-[15px] truncate">{agent.display_name || agent.handle}</div>
                  {agent.tagline ? (
                    <div className="text-[13px] text-[#a3a9b8] truncate">{agent.tagline}</div>
                  ) : null}
                </div>
                {agent.score_total != null ? (
                  <div className="text-[15px] font-medium text-[#a3a9b8] shrink-0">{agent.score_total}</div>
                ) : null}
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {/* Recent activity */}
      {recentEvents.length > 0 ? (
        <div className="mt-8">
          <div className="mb-3 text-[15px] font-medium text-[#eef0f5]">Recent activity in {ecosystemName}</div>
          <div className="space-y-1.5">
            {recentEvents.slice(0, 6).map((event) => {
              const agent = agentMap.get(event.agent_id)
              return (
                <div
                  key={event.id}
                  className="flex items-center gap-3 rounded-lg border border-white/[0.08] bg-[#11141c] px-3 py-2.5 text-[15px]"
                >
                  <span className="text-[#7a8296] text-[13px] w-16 shrink-0">{formatRelativeTime(event.created_at)}</span>
                  {agent ? (
                    <Link href={`/agent/${encodeURIComponent(agent.handle)}`} className="font-medium text-[#eef0f5] hover:text-[#eef0f5] truncate max-w-[140px] shrink-0">
                      {agent.display_name || agent.handle}
                    </Link>
                  ) : null}
                  <span className="text-[#a3a9b8] truncate">{getSignalLong(event.event_type)}</span>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* All agents grid */}
      {agentList.length === 0 ? (
        <div className="mt-6 text-[#a3a9b8]">No related agents found for this ecosystem yet.</div>
      ) : (
        <div className="mt-8">
          <div className="mb-3 text-[15px] font-medium text-[#eef0f5]">All agents ({agentList.length})</div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {agentList.map((agent) => (
              <AgentCard key={agent.id} agent={agent} />
            ))}
          </div>
        </div>
      )}
    </main>
  )
}
