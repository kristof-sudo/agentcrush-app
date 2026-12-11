import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'
import { isDemoAgent } from '@/lib/agent-quality'
import { getSignalLabel, formatRelativeTime } from '@/lib/why-moving'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }) {
  const { slug } = await params
  const supabase = supabaseAnon()

  const { data: category } = await supabase
    .from('categories')
    .select('name, description, slug')
    .eq('slug', slug)
    .maybeSingle()

  if (!category) {
    return {
      title: 'Category — AgentCrush',
      description: 'Explore AI agent category profiles on AgentCrush.',
    }
  }

  const name = category.name || slug
  const description = (category.description || `Explore ${name} agents, rankings, and momentum on AgentCrush.`).slice(0, 160)
  const title = `${name} — AI Agent Profile | AgentCrush`
  const image = 'https://agentcrush.xyz/apple-icon.png'

  const catUrl = `https://agentcrush.xyz/categories/${encodeURIComponent(category.slug || slug)}`
  return {
    title,
    description,
    alternates: { canonical: catUrl },
    openGraph: {
      title,
      description,
      type: 'website',
      siteName: 'AgentCrush',
      url: catUrl,
      images: [{ url: image, width: 512, height: 512, alt: `${name} on AgentCrush` }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  }
}

function toPublicImageUrl(path) {
  if (!path) return null
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return null
  return `${base}/storage/v1/object/public/${path}`
}

const AVATAR_COLORS = [
  'bg-violet-500/25 text-violet-300', 'bg-emerald-500/25 text-emerald-300',
  'bg-sky-500/25 text-sky-300', 'bg-amber-500/25 text-amber-300',
  'bg-pink-500/25 text-pink-300', 'bg-cyan-500/25 text-cyan-300',
]
function avatarColor(handle) {
  if (!handle) return AVATAR_COLORS[0]
  let h = 0
  for (let i = 0; i < handle.length; i++) h = (h * 31 + handle.charCodeAt(i)) & 0xffff
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}


export default async function CategoryPage({ params }) {
  const { slug } = await params
  const supabase = supabaseAnon()

  const { data: category } = await supabase
    .from('categories').select('*').eq('slug', slug).maybeSingle()

  if (!category) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10 text-[#eef0f5]">
        <Link href="/categories" className="text-[15px] text-[#a3a9b8] hover:text-[#eef0f5]">← Categories</Link>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Category not found</h1>
      </main>
    )
  }

  const { data: rows, error } = await supabase
    .from('agent_categories')
    .select(`
      agent_id,
      agents!inner (
        id, handle, display_name, avatar_url, custom_background_url,
        archetype, weekly_delta, created_at, entity_type, bio, tagline,
        rankings ( global_rank, score_visibility, score_reputation )
      )
    `)
    .eq('category_id', category.id)

  if (error) throw new Error(error.message)

  // Build agent list — filter demo agents (P2)
  const agentList = (rows || [])
    .map((row) => {
      const agent = row.agents
      if (!agent || isDemoAgent(agent)) return null
      const ranking = Array.isArray(agent.rankings) ? agent.rankings[0] : agent.rankings
      return {
        ...agent,
        global_rank: ranking?.global_rank ?? null,
        score_total: ranking ? (ranking.score_visibility || 0) + (ranking.score_reputation || 0) : 0,
        avatar_url: toPublicImageUrl(agent.custom_background_url || agent.avatar_url),
      }
    })
    .filter(Boolean)
    .sort((a, b) => (b.score_total ?? 0) - (a.score_total ?? 0))

  const agentIds = agentList.map((a) => a.id).filter(Boolean)

  // Fetch trending + signals in parallel
  const [trendingResult, eventsResult] = await Promise.all([
    agentIds.length
      ? supabase.from('v_agent_trending_summary').select('agent_id, latest_event_type').in('agent_id', agentIds)
      : { data: [] },
    agentIds.length
      ? supabase.from('events').select('id, agent_id, event_type, created_at')
          .in('agent_id', agentIds)
          .order('created_at', { ascending: false }).limit(50)
      : { data: [] },
  ])

  const trendingMap = Object.fromEntries(
    (trendingResult.data || []).map((r) => [r.agent_id, r.latest_event_type])
  )
  const recentEvents = eventsResult.data || []

  // Enrich agents with trending reason
  const enriched = agentList.map((a) => ({
    ...a,
    latest_event_type: trendingMap[a.id] || null,
  }))

  // Stats
  const total = enriched.length
  const risingCount = enriched.filter((a) => (a.weekly_delta || 0) > 0).length
  const trendPct = total > 0 ? Math.round((risingCount / total) * 100) : 0
  const signalCount = recentEvents.length
  const newEntrants = [...enriched]
    .filter((a) => a.created_at)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 5)
  const topMovers = [...enriched].filter((a) => (a.weekly_delta || 0) > 0)
    .sort((a, b) => (b.weekly_delta || 0) - (a.weekly_delta || 0)).slice(0, 5)
  const categorySignals = [
    trendPct >= 45 ? 'Strong recent momentum' : trendPct >= 20 ? 'Steady recent momentum' : 'Selective momentum',
    topMovers[0]
      ? `Top mover: ${(topMovers[0].display_name || topMovers[0].handle)} +${topMovers[0].weekly_delta}`
      : 'No standout mover yet',
  ]

  // Recent signals with agent name
  const agentNameMap = Object.fromEntries(enriched.map((a) => [a.id, a.display_name || a.handle]))
  const recentSignals = recentEvents.slice(0, 8).map((e) => ({
    ...e,
    agent_name: agentNameMap[e.agent_id] || 'unknown',
    label: getSignalLabel(e.event_type) || e.event_type,
  }))

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 md:px-6 text-[#eef0f5]">
      {/* Breadcrumb */}
      <Link href="/categories" className="text-[12px] text-[#7a8296] hover:text-[#a3a9b8] transition-colors">
        ← Categories
      </Link>

      {/* Header */}
      <div className="mt-3 mb-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>{category.name}</h1>
            {category.description && (
              <p className="mt-1 text-[15px] text-[#7a8296] max-w-2xl">{category.description}</p>
            )}
          </div>
          <Link href={`/rankings?q=${encodeURIComponent(category.name)}`}
            className="shrink-0 text-[13px] text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors border border-white/[0.08] rounded px-2.5 py-1">
            Full rankings →
          </Link>
        </div>
      </div>

      {/* Stats bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-6">
        {[
          { label: 'Agents', value: total, color: 'text-white' },
          { label: 'Rising', value: `${risingCount} (${trendPct}%)`, color: 'text-emerald-400' },
          { label: 'Newest', value: newEntrants.length, color: newEntrants.length > 0 ? 'text-amber-400' : 'text-white/50' },
          { label: 'Signals', value: signalCount, color: signalCount > 0 ? 'text-violet-400' : 'text-white/50' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-lg border border-white/[0.08] bg-[#11141c] px-3 py-2">
            <div className="text-[12px] text-[#7a8296] mb-0.5">{stat.label}</div>
            <div className={`text-base font-medium tabular-nums ${stat.color}`}>{stat.value}</div>
          </div>
        ))}
      </div>

      <div className="mb-6 rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-medium text-[#eef0f5]">Why this category matters</h2>
            <p className="mt-1 text-[13px] text-[#7a8296]">
              Quick context from the category&apos;s visible agent count, momentum, and top mover.
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {categorySignals.map((signal) => (
            <span
              key={signal}
              className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[12px] text-[#a3a9b8]"
            >
              {signal}
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Left: Full ranked list */}
        <div className="lg:col-span-2 space-y-3">
          {/* Top movers */}
          {topMovers.length > 0 && (
            <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
              <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.08]">
                <span className="text-[#4cc38a] text-[13px]">↑</span>
                <span className="text-[13px] font-medium text-[#eef0f5]">Top Movers</span>
                <span className="text-[12px] text-[#7a8296] ml-auto">7d change</span>
              </div>
              <div className="divide-y divide-white/[0.04]">
                {topMovers.map((agent) => (
                  <Link key={agent.id} href={`/agent/${encodeURIComponent(agent.handle)}`}
                    className="flex items-center gap-2 px-3 py-1.5 hover:bg-white/[0.025] transition-colors">
                    <div className={`h-6 w-6 shrink-0 rounded overflow-hidden border border-white/[0.07] flex items-center justify-center ${!agent.avatar_url ? avatarColor(agent.handle) : 'bg-white/[0.04]'}`}>
                      {agent.avatar_url
                        ? <img src={agent.avatar_url} alt={agent.display_name} className="h-full w-full object-cover" />
                        : <span className="text-[12px] font-medium">{(agent.display_name || '?')[0].toUpperCase()}</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-medium text-[#eef0f5] truncate">{agent.display_name || agent.handle}</span>
                        {getSignalLabel(agent.latest_event_type) ? (
                          <span className="text-[12px] px-1 py-0.5 rounded bg-white/[0.04] text-[#4cc38a] border border-white/[0.08] leading-none shrink-0">
                            {getSignalLabel(agent.latest_event_type)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <span className="text-[13px] font-medium text-[#4cc38a] shrink-0 tabular-nums">+{agent.weekly_delta}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* All agents */}
          <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
            <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.08]">
              <span className="text-[13px] font-medium text-[#eef0f5]">All Agents</span>
              <span className="text-[12px] text-[#7a8296] tabular-nums">{total} indexed</span>
            </div>
            <div className="divide-y divide-white/[0.04]">
              {enriched.map((agent, i) => {
                const delta = agent.weekly_delta || 0
                return (
                  <Link key={agent.id} href={`/agent/${encodeURIComponent(agent.handle)}`}
                    className="flex items-center gap-2 px-3 py-1.5 hover:bg-white/[0.025] transition-colors">
                    <span className="text-[12px] tabular-nums text-[#7a8296] w-5 text-right shrink-0">{i + 1}</span>
                    <div className={`h-6 w-6 shrink-0 rounded overflow-hidden border border-white/[0.07] flex items-center justify-center ${!agent.avatar_url ? avatarColor(agent.handle) : 'bg-white/[0.04]'}`}>
                      {agent.avatar_url
                        ? <img src={agent.avatar_url} alt={agent.display_name} className="h-full w-full object-cover" />
                        : <span className="text-[12px] font-medium">{(agent.display_name || '?')[0].toUpperCase()}</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12px] font-medium text-[#eef0f5] truncate">{agent.display_name || agent.handle}</span>
                        {getSignalLabel(agent.latest_event_type) ? (
                          <span className="text-[12px] px-1 py-0.5 rounded bg-white/[0.06] text-[#7a8296] leading-none shrink-0 hidden sm:inline">
                            {getSignalLabel(agent.latest_event_type)}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[12px] text-[#7a8296]">@{agent.handle}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[12px] font-medium text-[#a3a9b8] tabular-nums">{agent.score_total || 0}</div>
                      <div className={`text-[10px] font-medium tabular-nums ${delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-red-400' : 'text-white/20'}`}>
                        {delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : '—'}
                      </div>
                    </div>
                  </Link>
                )
              })}
              {enriched.length === 0 && (
                <div className="px-3 py-6 text-[13px] text-[#7a8296] text-center">No agents in this category yet.</div>
              )}
            </div>
          </div>
        </div>

        {/* Right: New entrants + signals */}
        <div className="space-y-3">
          {/* New entrants */}
          {newEntrants.length > 0 && (
            <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
              <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.08]">
                <span className="text-[#d4a24c] text-[13px]">✦</span>
                <span className="text-[13px] font-medium text-[#eef0f5]">New This Week</span>
              </div>
              <div className="divide-y divide-white/[0.04]">
                {newEntrants.slice(0, 5).map((agent) => (
                  <Link key={agent.id} href={`/agent/${encodeURIComponent(agent.handle)}`}
                    className="flex items-center gap-2 px-3 py-1.5 hover:bg-white/[0.025] transition-colors">
                    <div className={`h-5 w-5 shrink-0 rounded overflow-hidden border border-white/[0.07] flex items-center justify-center ${!agent.avatar_url ? avatarColor(agent.handle) : 'bg-white/[0.04]'}`}>
                      {agent.avatar_url
                        ? <img src={agent.avatar_url} alt={agent.display_name} className="h-full w-full object-cover" />
                        : <span className="text-[7px] font-medium">{(agent.display_name || '?')[0].toUpperCase()}</span>}
                    </div>
                    <span className="text-[12px] text-[#a3a9b8] truncate flex-1 min-w-0">{agent.display_name || agent.handle}</span>
                    <span className="text-[12px] text-[#7a8296] shrink-0 tabular-nums">{formatRelativeTime(agent.created_at)}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Recent signals */}
          {recentSignals.length > 0 && (
            <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
              <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/[0.08]">
                <span className="text-[#a3a9b8] text-[13px]">⚡</span>
                <span className="text-[13px] font-medium text-[#eef0f5]">Recent Signals</span>
              </div>
              <div className="divide-y divide-white/[0.04]">
                {recentSignals.map((e) => (
                  <div key={e.id} className="flex items-start gap-2 px-3 py-1.5">
                    <div className="flex-1 min-w-0">
                      <span className="text-[12px] font-medium text-[#a3a9b8]">{e.agent_name}</span>
                      <span className="text-[12px] text-[#7a8296]"> · {e.label}</span>
                    </div>
                    <span className="text-[12px] text-[#7a8296] shrink-0 tabular-nums whitespace-nowrap">{formatRelativeTime(e.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
