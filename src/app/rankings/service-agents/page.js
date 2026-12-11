import RankingShell from '@/components/rankings/RankingShell'
import RankingList from '@/components/rankings/RankingList'
import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Service Agent Rankings · AgentCrush',
  description:
    'Ranking of service agents — callable AI agents exposed via A2A protocol, Agentverse, ERC-8004, and x402 endpoints. Adoption, quality, activity, protocol breadth. Methodology v1.1.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings/service-agents' },
  openGraph: {
    title: 'Service Agent Rankings · AgentCrush',
    description: 'Callable AI agents ranked by adoption, source quality, and cross-protocol presence.',
    url: 'https://agentcrush.xyz/rankings/service-agents',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/api/og?title=Service%20Agent%20Rankings&kicker=SERVICE&subtitle=Callable%20agents%20across%20A2A%2C%20Agentverse%2C%20ERC-8004%2C%20x402', width: 1200, height: 630 }],
    type: 'website',
  },
  twitter: { card: 'summary_large_image', title: 'Service Agent Rankings · AgentCrush', images: ['https://agentcrush.xyz/api/og?title=Service%20Agent%20Rankings&kicker=SERVICE&subtitle=Callable%20agents%20across%20A2A%2C%20Agentverse%2C%20ERC-8004%2C%20x402'] },
}

const CAT_COLOR = '#f0a500'
const CAT_COLOR_RGBA = 'rgba(240,165,0,'
const OTHER_CATS = [
  { href: '/rankings/developer',       label: 'Developer',      color: '#00d4ff' },
  { href: '/rankings/model-families',  label: 'Model Families', color: '#a78bfa' },
  { href: '/rankings/tokenized-agents',label: 'Tokenized',      color: '#39ff14' },
]

function CornerAccent() {
  const s = `${CAT_COLOR_RGBA}0.35)`
  return (
    <>
      <span className="pointer-events-none absolute top-0 left-0 w-3 h-3 border-t border-l" style={{ borderColor: s }} />
      <span className="pointer-events-none absolute top-0 right-0 w-3 h-3 border-t border-r" style={{ borderColor: s }} />
      <span className="pointer-events-none absolute bottom-0 left-0 w-3 h-3 border-b border-l" style={{ borderColor: s }} />
      <span className="pointer-events-none absolute bottom-0 right-0 w-3 h-3 border-b border-r" style={{ borderColor: s }} />
    </>
  )
}

function CoverageDot() {
  return <span className="text-white/25 text-xs" title="No data">⏳</span>
}

function StatusBadge({ status }) {
  const map = {
    live:    { label: 'LIVE',    cls: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
    next:    { label: 'NEXT',    cls: 'border-amber-400/40 bg-amber-400/10 text-amber-300' },
    planned: { label: 'PLANNED', cls: 'border-white/15 bg-white/[0.04] text-white/40' },
  }
  const m = map[status] || map.planned
  return <span className={`text-[10px] font-mono font-bold tracking-wider rounded px-1.5 py-0.5 border ${m.cls}`}>{m.label}</span>
}

const SIGNAL_SOURCES = [
  { name: 'Adoption',      weight: 25, status: 'live',    note: 'GitHub stars (A2A) OR Agentverse interactions. Log-scaled.' },
  { name: 'Source Quality',weight: 20, status: 'live',    note: 'A2A signal_strength OR Agentverse rating × 20.' },
  { name: 'Recency',       weight: 15, status: 'live',    note: 'Age-decay since last push or last-seen. 7d→100, 365d→20.' },
  { name: 'Protocol',      weight: 15, status: 'live',    note: 'Declared protocols/topics × 25.' },
  { name: 'Forks',         weight: 15, status: 'live',    note: 'GitHub forks log-scaled. Active engagement vs. passive starring.' },
  { name: 'Social',        weight: 10, status: 'planned', note: 'v1.2: X + Farcaster mention volume.' },
]

async function fetchData() {
  const supabase = supabaseAnon()
  const { data, error } = await supabase
    .from('agent_score_service_v1')
    .select('agent_id, handle, display_name, github_full_name, agentverse_id, a2a_stars, a2a_forks, av_interactions, av_rating, adoption_score, source_quality_score, activity_score, protocol_breadth_score, forks_score, social_score, service_score, rank_in_service, signals_available_count, evidence_ready_for_public_rank, methodology_version, primary_category, secondary_categories')
    .order('rank_in_service', { ascending: true })
  if (error) {
    const { data: agents } = await supabase
      .from('agents').select('id, handle, display_name, github_full_name, agentverse_id, primary_category, secondary_categories')
      .or('primary_category.eq.service,secondary_categories.cs.{service}')
    return {
      rows: (agents || []).map(a => ({
        agent_id: a.id, handle: a.handle, display_name: a.display_name,
        github_full_name: a.github_full_name, agentverse_id: a.agentverse_id,
        a2a_stars: null, a2a_forks: null, av_interactions: null, av_rating: null,
        adoption_score: null, source_quality_score: null, activity_score: null,
        protocol_breadth_score: null, forks_score: null, social_score: null,
        service_score: 0, rank_in_service: 0,
        signals_available_count: 0, evidence_ready_for_public_rank: false,
        methodology_version: 'v1.1-service-forks',
        primary_category: a.primary_category, secondary_categories: a.secondary_categories,
      })),
      viewMissing: true,
    }
  }
  return { rows: data || [], viewMissing: false }
}

function generateWeeklyStory(rows) {
  const evidenceRanked = rows.filter(r => r.evidence_ready_for_public_rank)
  if (!evidenceRanked.length) return null
  const sentences = []
  const leader = evidenceRanked[0]
  const name = leader.display_name || leader.handle
  sentences.push(`${name} leads service agents with a score of ${leader.service_score}.`)
  const gainer = rows.filter(r => (r.weekly_delta || 0) > 0 && r.handle !== leader.handle)
    .sort((a, b) => (b.weekly_delta || 0) - (a.weekly_delta || 0))[0]
  if (gainer) sentences.push(`${gainer.display_name || gainer.handle} climbed +${gainer.weekly_delta} to #${gainer.rank_in_service}.`)
  return sentences.join(' ') || null
}

export default async function ServiceRankingsPage() {
  const { rows: rawRows, viewMissing } = await fetchData()

  const handles = rawRows.map(r => r.handle).filter(Boolean)
  let deltaByHandle = {}
  if (handles.length > 0) {
    const supabase = supabaseAnon()
    const { data: agentDeltas } = await supabase.from('agents').select('handle, weekly_delta').in('handle', handles)
    deltaByHandle = Object.fromEntries((agentDeltas || []).map(a => [a.handle, a.weekly_delta || 0]))
  }

  const rows = rawRows.map(r => ({ ...r, weekly_delta: deltaByHandle[r.handle] || 0 }))
  const evidenceReadyCount = rows.filter(r => r.evidence_ready_for_public_rank).length
  const trackedCount = rows.length
  const risingCount = rows.filter(r => (r.weekly_delta || 0) > 0).length
  const weeklyStory = generateWeeklyStory(rows)
  const topRisers = rows.filter(r => (r.weekly_delta || 0) > 0).sort((a, b) => b.weekly_delta - a.weekly_delta).slice(0, 5)
  const topFallers = rows.filter(r => (r.weekly_delta || 0) < 0).sort((a, b) => a.weekly_delta - b.weekly_delta).slice(0, 5)

  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    name: 'AgentCrush Service Agent Rankings',
    description: 'Callable service agents (A2A, Agentverse, x402, ERC-8004) ranked on adoption, quality, activity, protocol breadth, forks. v1.1.',
    url: 'https://agentcrush.xyz/rankings/service-agents',
    numberOfItems: evidenceReadyCount,
    isPartOf: { '@type': 'Dataset', '@id': 'https://agentcrush.xyz/methodology', name: 'AgentCrush Evidence-Ranked Index', license: 'https://agentcrush.xyz/terms', isAccessibleForFree: true },
    itemListElement: rows.filter(r => r.evidence_ready_for_public_rank).slice(0, 50).map(r => ({
      '@type': 'ListItem', position: r.rank_in_service,
      item: { '@type': 'SoftwareApplication', name: r.display_name || r.handle, url: `https://agentcrush.xyz/agent/${encodeURIComponent(r.handle)}`, applicationCategory: 'Service Agent' },
    })),
  }

  const listRows = rows.filter((r) => r.evidence_ready_for_public_rank).sort((a, b) => (a.rank_in_service ?? 1e9) - (b.rank_in_service ?? 1e9)).map((r) => ({ handle: r.handle, name: r.display_name, avatar: null, rank: r.rank_in_service, score: r.service_score, delta: r.weekly_delta || 0, signals: { ad: r.adoption_score, q: r.source_quality_score, act: r.activity_score, proto: r.protocol_breadth_score } }))
  return (
    <RankingShell
      active="/rankings/service-agents"
      title="Service agents"
      intro="Agents you can call and hire over A2A, Agentverse or ERC-8004, ranked on use and reliability."
      signalsNote="Signals: adoption, source quality, recent activity, and how many protocols the agent supports."
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <RankingList rows={listRows} signals={[{ key: 'ad', label: 'Adoption' }, { key: 'q', label: 'Quality' }, { key: 'act', label: 'Activity' }, { key: 'proto', label: 'Protocols' }]} initialQuery={''} />
    </RankingShell>
  )
}
