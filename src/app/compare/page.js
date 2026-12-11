import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'
import { getAgentArchetype, getAgentDisplayName } from '@/lib/agent-quality'
import ComparePicker from './ComparePicker'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Compare AI Agents · AgentCrush',
  description: 'Side-by-side comparisons of AI agents with live scoring, ecosystem depth, and weekly movement data.',
  openGraph: {
    title: 'Compare AI Agents · AgentCrush',
    description: 'Side-by-side comparisons of AI agents with live scoring, ecosystem depth, and weekly movement data.',
    url: 'https://agentcrush.xyz/compare',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'Compare AI Agents — AgentCrush' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Compare AI Agents · AgentCrush',
    description: 'Side-by-side comparisons of AI agents with live scoring, ecosystem depth, and weekly movement data.',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

function toPublicImageUrl(path) {
  if (!path) return null
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  return base ? `${base}/storage/v1/object/public/${path}` : null
}

function formatTimeAgo(value) {
  if (!value) return ''
  const diff = Math.floor((Date.now() - new Date(value).getTime()) / 1000)
  if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return `${Math.floor(diff / 86400)}d ago`
}

const EVENT_LABELS = {
  repo_star_growth: 'repo spike', audience_spike: 'X spike', launch_buzz: 'launch buzz',
  ranking_jump: 'ranking jump', repo_release: 'new release', timeline_ping: 'ecosystem mention',
  ecosystem_integration: 'integration', collab_win: 'collab', dev_activity: 'dev activity',
}

async function fetchAgent(supabase, handle) {
  const { data: agent } = await supabase
    .from('agents')
    .select('id, handle, display_name, archetype, avatar_url, custom_background_url, visibility_score, reputation_score, weekly_delta, bio, tagline, ecosystem_layer')
    .ilike('handle', handle)
    .maybeSingle()
  if (!agent) return null

  const [rankingRes, eventsRes] = await Promise.all([
    supabase.from('rankings').select('global_rank, score_visibility, score_reputation').eq('agent_id', agent.id).order('computed_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('events').select('event_type, created_at').eq('agent_id', agent.id).order('created_at', { ascending: false }).limit(5),
  ])

  const ranking = rankingRes.data
  return {
    ...agent,
    display_name: getAgentDisplayName(agent),
    archetype: getAgentArchetype(agent),
    avatar_url: toPublicImageUrl(agent.custom_background_url || agent.avatar_url),
    global_rank: ranking?.global_rank ?? null,
    score_total: ranking ? (ranking.score_visibility || 0) + (ranking.score_reputation || 0)
      : (Number(agent.visibility_score || 0) + Number(agent.reputation_score || 0)),
    recent_events: eventsRes.data || [],
  }
}

function ScoreBar({ label, value, max, color }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[12px] text-[#7a8296]">{label}</span>
        <span className="text-[13px] font-medium tabular-nums text-[#a3a9b8]">{value ?? '—'}</span>
      </div>
      <div className="h-1 rounded-full bg-white/[0.08]">
        <div className={`h-1 rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export default async function ComparePage({ searchParams }) {
  const { a, b } = await searchParams || {}

  if (!a || !b) {
    return <ComparePicker />
  }

  const supabase = supabaseAnon()
  const [agentA, agentB] = await Promise.all([
    fetchAgent(supabase, a),
    fetchAgent(supabase, b),
  ])

  if (!agentA || !agentB) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 text-[#eef0f5]">
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Compare Agents</h1>
        <p className="text-[15px] text-[#7a8296]">
          {!agentA && <span>Agent &quot;{a}&quot; not found. </span>}
          {!agentB && <span>Agent &quot;{b}&quot; not found.</span>}
        </p>
        <Link href="/rankings" className="mt-3 inline-block text-[13px] text-[#a3a9b8] underline">← Rankings</Link>
      </main>
    )
  }

  const maxScore = Math.max(agentA.score_total || 0, agentB.score_total || 0, 1)
  const maxVis = Math.max(agentA.visibility_score || 0, agentB.visibility_score || 0, 1)
  const maxRep = Math.max(agentA.reputation_score || 0, agentB.reputation_score || 0, 1)

  const agents = [agentA, agentB]

  return (
    <main className="mx-auto max-w-4xl px-4 py-8 md:px-6 text-[#eef0f5]">
      <div className="mb-5 flex items-center gap-3">
        <Link href="/rankings" className="text-[12px] text-[#7a8296] hover:text-[#a3a9b8] transition-colors">← Rankings</Link>
        <span className="text-[12px] text-[#7a8296]">/</span>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Compare</h1>
      </div>

      {/* Agent headers */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        {agents.map((agent) => (
          <Link key={agent.handle} href={`/agent/${encodeURIComponent(agent.handle)}`}
            className="rounded-lg border border-white/[0.08] bg-[#11141c] p-3 hover:bg-white/[0.04] transition-colors">
            <div className="flex items-center gap-2.5">
              <div className="h-10 w-10 shrink-0 rounded-lg overflow-hidden border border-white/[0.08] bg-white/[0.04] flex items-center justify-center">
                {agent.avatar_url
                  ? <img src={agent.avatar_url} alt={agent.display_name} className="h-full w-full object-cover" />
                  : <span className="text-[15px] font-medium text-[#a3a9b8]">{agent.display_name[0]}</span>}
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-[#eef0f5] truncate">{agent.display_name}</div>
                <div className="text-[12px] text-[#7a8296]">@{agent.handle}</div>
              </div>
            </div>
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <span className="text-[12px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#7a8296] border border-white/[0.08] leading-none">{agent.archetype}</span>
              {agent.global_rank && <span className="text-[12px] text-[#7a8296]">#{agent.global_rank}</span>}
            </div>
          </Link>
        ))}
      </div>

      {/* Score comparison */}
      <div className="rounded-lg border border-white/[0.08] bg-[#11141c] p-4 mb-3">
        <div className="text-[13px] font-medium text-[#a3a9b8] mb-4">Score Breakdown</div>
        <div className="grid grid-cols-2 gap-6">
          {agents.map((agent) => (
            <div key={agent.handle} className="space-y-3">
              <ScoreBar label="Total" value={agent.score_total} max={maxScore} color="bg-white/50" />
              <ScoreBar label="Visibility" value={agent.visibility_score} max={maxVis} color="bg-sky-400" />
              <ScoreBar label="Reputation" value={agent.reputation_score} max={maxRep} color="bg-violet-400" />
            </div>
          ))}
        </div>
      </div>

      {/* Movement + why */}
      <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden mb-3">
        <div className="px-3 py-2 border-b border-white/[0.08]">
          <span className="text-[13px] font-medium text-[#a3a9b8]">7d Movement</span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-white/[0.06]">
          {agents.map((agent) => {
            const delta = agent.weekly_delta || 0
            const latestEvent = agent.recent_events?.[0]?.event_type
            return (
              <div key={agent.handle} className="px-4 py-3">
                <div className={`text-2xl font-medium tabular-nums ${delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-red-400' : 'text-white/25'}`}>
                  {delta > 0 ? `+${delta}` : delta < 0 ? delta : '—'}
                </div>
                {latestEvent && EVENT_LABELS[latestEvent] ? (
                  <div className="mt-1 text-[12px] text-[#7a8296]">{EVENT_LABELS[latestEvent]}</div>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>

      {/* Recent events */}
      <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
        <div className="px-3 py-2 border-b border-white/[0.08]">
          <span className="text-[13px] font-medium text-[#a3a9b8]">Recent Signals</span>
        </div>
        <div className="grid grid-cols-2 divide-x divide-white/[0.06]">
          {agents.map((agent) => (
            <div key={agent.handle} className="divide-y divide-white/[0.04]">
              {agent.recent_events.length > 0 ? agent.recent_events.map((e, i) => (
                <div key={i} className="flex items-start justify-between gap-2 px-3 py-1.5">
                  <span className="text-[12px] text-[#a3a9b8]">{EVENT_LABELS[e.event_type] || e.event_type}</span>
                  <span className="text-[12px] text-[#7a8296] shrink-0 tabular-nums">{formatTimeAgo(e.created_at)}</span>
                </div>
              )) : (
                <div className="px-3 py-3 text-[12px] text-[#7a8296]">No recent signals</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </main>
  )
}
