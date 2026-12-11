export const metadata = {
  title: 'Developer Agent Rankings · AgentCrush',
  description: 'Evidence-ranked developer / open-source AI agents with verified GitHub activity, ecosystem signals, and real adoption data.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings/developer' },
  openGraph: {
    title: 'Developer Agent Rankings · AgentCrush',
    description: 'Evidence-ranked developer AI agents — GitHub activity, package adoption, ecosystem signals.',
    url: 'https://agentcrush.xyz/rankings/developer',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/api/og?title=Developer%20Agent%20Rankings&kicker=DEVELOPER&subtitle=GitHub%20activity%2C%20package%20adoption%2C%20ecosystem%20signals', width: 1200, height: 630, alt: 'Developer Agent Rankings — AgentCrush' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Developer Agent Rankings · AgentCrush',
    description: 'Evidence-ranked developer AI agents — GitHub activity, package adoption, ecosystem signals.',
    images: ['https://agentcrush.xyz/api/og?title=Developer%20Agent%20Rankings&kicker=DEVELOPER&subtitle=GitHub%20activity%2C%20package%20adoption%2C%20ecosystem%20signals'],
  },
}

import RankingShell from '@/components/rankings/RankingShell'
import RankingList from '@/components/rankings/RankingList'
import SearchableRankings from '@/components/rankings/SearchableRankings'
import HowCalculatedBar from '@/components/rankings/HowCalculatedBar'
import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'
import { getMovementReason, formatRelativeTime } from '@/lib/why-moving'

function toPublicImageUrl(path) {
  if (!path) return '/placeholder.png'
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return '/placeholder.png'
  return `${base}/storage/v1/object/public/${path}`
}

function generateWeeklyStory(rows) {
  if (!rows.length) return null
  const sentences = []

  const leader = rows.find((r) => r.global_rank === 1)
  if (leader) {
    const delta = leader.weekly_delta || 0
    const name = leader.display_name || leader.handle
    if (delta > 0) sentences.push(`${name} extended its lead at #1, gaining +${delta} spot${delta !== 1 ? 's' : ''} this week.`)
    else if (delta < 0) sentences.push(`${name} holds #1 despite slipping ${Math.abs(delta)} spot${Math.abs(delta) !== 1 ? 's' : ''} from last week.`)
    else sentences.push(`${name} holds firm at #1.`)
  }

  const top5 = rows.filter((r) => r.global_rank <= 5)
  if (top5.length >= 3) {
    const counts = {}
    for (const r of top5) if (r.archetype) counts[r.archetype] = (counts[r.archetype] || 0) + 1
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
    if (top && top[1] >= 2) sentences.push(`${top[0]}-class agents hold ${top[1]} of the top 5 spots.`)
  }

  const biggestGainer = rows
    .filter((r) => (r.weekly_delta || 0) > 0 && r.global_rank !== 1)
    .sort((a, b) => b.weekly_delta - a.weekly_delta)[0]
  if (biggestGainer) {
    const reason = biggestGainer.rank_move_reason
    const base = `${biggestGainer.display_name || biggestGainer.handle} climbed +${biggestGainer.weekly_delta} to #${biggestGainer.global_rank}`
    sentences.push(reason ? `${base} — ${reason.replace(/^Rose \d+ spots? — /, '')}.` : `${base}.`)
  }

  return sentences.slice(0, 3).join(' ') || null
}

function CornerAccent() {
  return (
    <>
      <span className="pointer-events-none absolute top-0 left-0 w-3 h-3 border-t border-l border-[rgba(233,30,128,0.35)]" />
      <span className="pointer-events-none absolute top-0 right-0 w-3 h-3 border-t border-r border-[rgba(233,30,128,0.35)]" />
      <span className="pointer-events-none absolute bottom-0 left-0 w-3 h-3 border-b border-l border-[rgba(233,30,128,0.35)]" />
      <span className="pointer-events-none absolute bottom-0 right-0 w-3 h-3 border-b border-r border-[rgba(233,30,128,0.35)]" />
    </>
  )
}

export const dynamic = 'force-dynamic'

export default async function RankingsPage({ searchParams }) {
  const initialQuery = (await searchParams)?.q || ''
  const supabase = supabaseAnon()

  // Note: view name "top50" is misleading — it has no LIMIT. Filtered by
  // evidence_ready_for_public_rank=true this returns ALL evidence-ranked agents.
  // Promotion rule now lives in the view itself (migration 20260514_2100_update_evidence_ready_rule.sql).
  // The view's evidence_ready_for_public_rank includes:
  //   (a) active_weight_total >= 0.55 (multi-signal coverage), OR
  //   (b) current_rank <= 100 AND active_weight_total >= 0.45, OR
  //   (c) (primary signal >= 90) AND (count of signals > 50) >= 2
  //       (top-tier single signal with corroboration)
  const { data: v2Rows, error: v2Error } = await supabase
    .from('agent_score_v2_top50_public_candidate')
    .select('handle, display_name, rank_v2_c_public, score_v2_c_public_candidate, active_weight_total, coverage_tier, github_score, package_usage_score, dependency_score, ecosystem_score, docs_quality_score, hn_score, trust_score')
    .eq('evidence_ready_for_public_rank', true)
    .order('rank_v2_c_public', { ascending: true })

  if (v2Error) throw new Error(v2Error.message)

  const handles = (v2Rows || []).map((r) => r.handle).filter(Boolean)

  const [
    { data: agentsData },
    { data: latestRanking },
    { count: totalIndexed },
    { data: allAgentArchetypes },
  ] = await Promise.all([
    handles.length > 0
      ? supabase
          .from('agents')
          .select('id, handle, display_name, bio, archetype, avatar_url, custom_background_url, tagline, weekly_delta, verified, identity_status, website_url, github_url')
          .in('handle', handles)
      : { data: [] },
    supabase
      .from('rankings')
      .select('computed_at')
      .order('computed_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('agents')
      .select('id', { count: 'exact', head: true }),
    supabase
      .from('agents')
      .select('archetype')
      .not('archetype', 'is', null),
  ])

  // Per-category agent counts — mirrors src/app/categories/page.js
  const totalByArchetype = {}
  for (const row of allAgentArchetypes || []) {
    const key = row.archetype || 'Other'
    totalByArchetype[key] = (totalByArchetype[key] || 0) + 1
  }
  const categoryCounts = Object.entries(totalByArchetype)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)

  const agentsByHandle = {}
  for (const a of agentsData || []) {
    agentsByHandle[a.handle] = a
  }

  // Fetch trending for agent IDs
  const agentIds = (agentsData || []).map((a) => a.id).filter(Boolean)
  let trendingByAgentId = {}
  if (agentIds.length > 0) {
    const { data: trendingRows } = await supabase
      .from('v_agent_trending_summary')
      .select('*')
      .in('agent_id', agentIds)
    trendingByAgentId = Object.fromEntries((trendingRows || []).map((row) => [row.agent_id, row]))
  }

  const rows = (v2Rows || []).map((v2, idx) => {
    const agent = agentsByHandle[v2.handle] || {}
    const trending = trendingByAgentId[agent.id] || null
    return {
      id: agent.id || v2.handle,
      global_rank: v2.rank_v2_c_public ?? idx + 1,
      handle: v2.handle,
      display_name: agent.display_name || v2.display_name || v2.handle,
      bio: agent.bio || '',
      archetype: agent.archetype || '',
      avatar_url: toPublicImageUrl(agent.custom_background_url || agent.avatar_url),
      weekly_delta: agent.weekly_delta || 0,
      tagline: agent.tagline || '',
      trending,
      rank_move_reason: getMovementReason(agent.weekly_delta, trending?.latest_event_type),
      verified: agent.verified || agent.identity_status === 'verified',
      external_url: agent.website_url || agent.github_url || null,
      score_total: v2.score_v2_c_public_candidate ?? 0,
      visibility_score: 0,
      reputation_score: 0,
      // v2 signal scores — null when signal has no data for this agent
      github_score:        v2.github_score        ?? null,
      package_usage_score: v2.package_usage_score ?? null,
      dependency_score:    v2.dependency_score    ?? null,
      ecosystem_score:     v2.ecosystem_score     ?? null,
      docs_quality_score:  v2.docs_quality_score  ?? null,
      hn_score:            v2.hn_score            ?? null,
      trust_score:         v2.trust_score         ?? null,
      coverage_tier:       v2.coverage_tier       ?? null,
      active_weight_total: v2.active_weight_total ?? null,
    }
  })

  const risingCount = rows.filter((r) => (r.weekly_delta || 0) > 0).length
  const weeklyStory = generateWeeklyStory(rows)
  const topRisers = rows.filter((r) => (r.weekly_delta || 0) > 0).sort((a, b) => b.weekly_delta - a.weekly_delta).slice(0, 5)
  const topFallers = rows.filter((r) => (r.weekly_delta || 0) < 0).sort((a, b) => a.weekly_delta - b.weekly_delta).slice(0, 5)

  const listRows = rows.map((r) => ({ handle: r.handle, name: r.display_name, avatar: r.avatar_url, rank: r.global_rank, score: r.score_total, delta: r.weekly_delta || 0, signals: { gh: r.github_score, pkg: r.package_usage_score, dep: r.dependency_score, doc: r.docs_quality_score } }))
  return (
    <RankingShell
      active="/rankings/developer"
      title="Developer agents"
      intro="Open-source agents and frameworks you can build with, ranked on how much they are really used."
      signalsNote="Signals: GitHub activity, package downloads, how many other projects depend on it, and docs quality. Each is scored 0 to 100."
    >
      
      <RankingList rows={listRows} signals={[{ key: 'gh', label: 'GitHub' }, { key: 'pkg', label: 'Packages' }, { key: 'dep', label: 'Used by' }, { key: 'doc', label: 'Docs' }]} initialQuery={initialQuery} />
    </RankingShell>
  )
}
