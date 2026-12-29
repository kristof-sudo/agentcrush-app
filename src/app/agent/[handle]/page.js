import { evidenceOf, findingsOf } from '@/lib/evidence'
import { verdictFor, walletBindingOf } from '@/lib/verdict'
import Link from 'next/link'
import { createClient } from '@/lib/supabase-client'
import { notFound, permanentRedirect } from 'next/navigation'
import { currentEntry } from '@/lib/agent-address'
import {
  getAgentArchetype,
  getAgentDisplayName,
  getAgentShortDescription,
  isDemoAgent,
} from '@/lib/agent-quality'
import { getWhyMoving, getArchetypeStyle } from '@/lib/why-moving'
import { latestAnchor, agentInSnapshot } from '@/lib/anchorProof'
import { activityOf, recordedActivity, summarizeActivity } from '@/lib/activity'
import AgentHeader from '@/components/agent/AgentHeader'
import HistoryChart from '@/components/agent/HistoryChart'
import EvidenceBadge from '@/components/ui/EvidenceBadge'
import IndexedBadge from '@/components/ui/IndexedBadge'
import ScoreBreakdown from '@/components/ui/ScoreBreakdown'
import { comparableRows } from '@/lib/scoringRules'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'build-only'
)

const PAYMENT_RAIL_LABELS = {
  x402:                 'x402',
  mcp:                  'MCP',
  erc8004:              'ERC-8004',
  ap2:                  'AP2',
  stripe_link_spt:      'Stripe Link / SPT',
  kite_passport:        'Kite Passport',
  erc8183_acp:          'ERC-8183 / ACP',
  agentic_market_bazaar:'Agentic.Market / Bazaar',
  visa_stablecoin:      'Visa stablecoin',
  other:                'Other / unknown',
}

const EVENT_LABELS = {
  daily_boost: 'Gained community traction',
  collab_win: 'Collaboration showing momentum',
  spotlight_pick: 'Featured in spotlight',
  profile_upgrade: 'Profile upgraded',
  rumor_wave: 'Ecosystem chatter increasing',
  canon_scene: 'New ecosystem development',
  timeline_ping: 'Mentioned in the timeline',
  ranking_jump: 'Climbed in the rankings',
  audience_spike: 'Discovered by a new audience',
  reputation_hit: 'Reputation under pressure',
  reputation_recovery: 'Reputation recovering',
  launch_buzz: 'Launch gaining attention',
  repo_star_growth: 'Repository gaining traction',
  repo_release: 'New release detected',
  dev_activity: 'Development activity detected',
  ecosystem_integration: 'New ecosystem integration',
}

function formatEventLabel(eventType) {
  return EVENT_LABELS[eventType] || 'Activity detected'
}

function formatImpact(event) {
  const parts = []

  if (Number(event.delta_visibility || 0) !== 0) {
    parts.push(`Visibility ${event.delta_visibility > 0 ? '+' : ''}${event.delta_visibility}`)
  }

  if (Number(event.delta_reputation || 0) !== 0) {
    parts.push(`Reputation ${event.delta_reputation > 0 ? '+' : ''}${event.delta_reputation}`)
  }

  return parts.length ? parts.join(' • ') : 'No score change'
}

function formatTimeAgo(value) {
  try {
    const now = new Date()
    const then = new Date(value)
    const diffMs = now - then

    const minutes = Math.floor(diffMs / 60000)
    const hours = Math.floor(diffMs / 3600000)
    const days = Math.floor(diffMs / 86400000)

    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes} min ago`
    if (hours < 24) return `${hours} h ago`
    return `${days} d ago`
  } catch {
    return value
  }
}

function resolveImageUrl(path) {
  if (!path) return null
  if (path.startsWith('http://') || path.startsWith('https://')) return path

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  return `${base}/storage/v1/object/public/${path}`
}

function formatRelationshipLabel(relType) {
  switch (relType) {
    case 'framework_of':
      return 'Framework of'
    case 'part_of_ecosystem':
      return 'Part of ecosystem'
    case 'integrates_with':
      return 'Integrates with'
    case 'runs_on':
      return 'Runs on'
    case 'derived_from':
      return 'Derived from'
    case 'competes_with':
      return 'Competes with'
    case 'adjacent_to':
      return 'Related project'
    default:
      return 'Connected project'
  }
}

// Short tag label: "Built on LangChain", "vs Devin", "Part of Virtuals"
function formatRelTag(relType, connectedName) {
  const name = connectedName || ''
  switch (relType) {
    case 'runs_on':         return `Built on ${name}`
    case 'framework_of':   return `Powers ${name}`
    case 'part_of_ecosystem': return `Part of ${name}`
    case 'integrates_with': return `Uses ${name}`
    case 'derived_from':   return `Derived from ${name}`
    case 'competes_with':  return `vs ${name}`
    case 'adjacent_to':    return `Related: ${name}`
    default:               return name
  }
}

function relTagStyle(relType) {
  switch (relType) {
    case 'runs_on':         return 'border-violet-500/30 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20'
    case 'framework_of':   return 'border-violet-500/30 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20'
    case 'part_of_ecosystem': return 'border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
    case 'integrates_with': return 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
    case 'derived_from':   return 'border-blue-500/30 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20'
    case 'competes_with':  return 'border-orange-500/30 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20'
    case 'adjacent_to':    return 'border-white/15 bg-white/5 text-white/50 hover:bg-white/10'
    default:               return 'border-white/15 bg-white/5 text-white/50 hover:bg-white/10'
  }
}

function formatLayerLabel(layer) {
  switch (layer) {
    case 'framework':
      return 'Framework'
    case 'infrastructure':
      return 'Infrastructure'
    case 'network':
      return 'Network'
    case 'observer':
      return 'Observer'
    case 'agent':
      return 'Agent'
    default:
      return 'Project'
  }
}

function relationPriority(relType) {
  switch (relType) {
    case 'framework_of':
      return 1
    case 'part_of_ecosystem':
      return 2
    case 'runs_on':
      return 3
    case 'integrates_with':
      return 4
    case 'derived_from':
      return 5
    case 'competes_with':
      return 6
    case 'adjacent_to':
      return 7
    default:
      return 99
  }
}

function sortConnections(connections) {
  return [...connections].sort((a, b) => {
    const relDiff = relationPriority(a.rel_type) - relationPriority(b.rel_type)
    if (relDiff !== 0) return relDiff

    const intensityA = Number(a.intensity || 0)
    const intensityB = Number(b.intensity || 0)
    if (intensityA !== intensityB) return intensityB - intensityA

    return String(a.connected_name || a.connected_handle || '').localeCompare(
      String(b.connected_name || b.connected_handle || '')
    )
  })
}

function groupConnectionsByType(connections) {
  return connections.reduce((acc, connection) => {
    const key = connection.rel_type || 'unknown'
    if (!acc[key]) acc[key] = []
    acc[key].push(connection)
    return acc
  }, {})
}

function buildAlternativeAgents(ecosystemConnections, fallbackAgents) {
  const items = []
  const seen = new Set()

  for (const connection of ecosystemConnections || []) {
    const relType = connection?.rel_type
    const related = connection?.agent
    const connectedHandle = connection?.connected_handle

    if (!related?.id || !connectedHandle) continue
    if (!['competes_with', 'adjacent_to', 'integrates_with'].includes(relType)) continue
    if (seen.has(related.id)) continue

    seen.add(related.id)
    items.push({
      id: related.id,
      handle: connectedHandle,
      display_name: connection.connected_name || related.display_name || connectedHandle,
      archetype: related.archetype,
      avatar_url: related.custom_background_url || related.avatar_url,
      ecosystem_layer: related.ecosystem_layer,
      label:
        relType === 'competes_with'
          ? 'Alternative option'
          : relType === 'integrates_with'
          ? 'Works alongside this agent'
          : 'Related option',
      score: Number(related.github_stars_live || 0),
    })

    if (items.length >= 4) return items
  }

  for (const related of fallbackAgents || []) {
    if (!related?.id || seen.has(related.id)) continue

    seen.add(related.id)
    items.push({
      id: related.id,
      handle: related.handle,
      display_name: related.display_name || related.handle,
      archetype: related.archetype,
      avatar_url: related.avatar_url,
      ecosystem_layer: related.ecosystem_layer,
      label: 'Similar profile',
      score: Number(related.github_stars_live || 0),
    })

    if (items.length >= 4) break
  }

  return items
}

/** Rows of the yearly section. A fact we could not read has no row. */
function yearRows({ upkeep: u, security, start_tests = [] }, fmtDay) {
  return [
    { label: 'Code changes', value: u.months_with_code_changes === null ? null : `In ${u.months_with_code_changes} of ${u.months_looked_at} months` },
    { label: 'Releases', value: u.releases_last_12_months === null ? null : `${u.releases_is_minimum ? 'At least ' : ''}${u.releases_last_12_months.toLocaleString('en-US')}` },
    { label: 'Owner’s web domain', value: u.owner_domain_verified_by_github ? 'Verified by GitHub' : null },
    ...security.map((p) => ({
      label: `Security, ${p.name} ${p.version}`,
      value: p.listed_as_malicious ? 'Listed as malicious (OSV)'
        : p.known_problems_in_version ? `${p.known_problems_in_version} known problem${p.known_problems_in_version === 1 ? '' : 's'}${p.worst ? `, worst: ${p.worst}` : ''} (OSV)`
          : 'No known problem (OSV)',
    })),
    ...start_tests.map((t) => ({ label: `Start test, ${t.package} ${t.version}`, value: `${t.in_short} (${fmtDay(t.tested_on)})` })),
  ]
}

function sentenceCase(value) {
  if (!value) return ''
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function buildUseCases(agent, bioText) {
  const sourceText = `${agent?.tagline || ''} ${bioText || ''}`.toLowerCase()
  const useCases = []

  const addUseCase = (value) => {
    if (!value || useCases.includes(value) || useCases.length >= 3) return
    useCases.push(value)
  }

  if (/\bresearch|analy|insight|summary|brief|report\b/.test(sourceText)) {
    addUseCase('Use it when you need fast research, summaries, or synthesized insights.')
  }

  if (/\bbuild|code|dev|ship|prototype|automation|workflow\b/.test(sourceText)) {
    addUseCase('Use it to build, automate, or unblock execution work quickly.')
  }

  if (/\bsocial|x\b|audience|content|community|growth|marketing\b/.test(sourceText)) {
    addUseCase('Use it for audience growth, social momentum, or content support.')
  }

  if (/\bfinance|trading|market|crypto|token|invest\b/.test(sourceText)) {
    addUseCase('Use it to track markets, surface signals, or monitor financial moves.')
  }

  if (/\bfitness|health|wellness|habit|coach\b/.test(sourceText)) {
    addUseCase('Use it for coaching, routines, and practical health guidance.')
  }

  if (/\bcompanion|relationship|romance|lifestyle|care\b/.test(sourceText)) {
    addUseCase('Use it for ongoing guidance, companionship, or personal support.')
  }

  if (/\bframework|tooling|infra|infrastructure|platform|sdk\b/.test(sourceText)) {
    addUseCase('Use it when you need tooling, infrastructure, or a base layer for other agents.')
  }

  if (agent?.archetype) {
    addUseCase(`Use it when you want a ${sentenceCase(agent.archetype)}-style agent for focused tasks.`)
  }

  if (agent?.ecosystem_layer) {
    addUseCase(`Use it as a ${formatLayerLabel(agent.ecosystem_layer).toLowerCase()} layer inside a broader agent workflow.`)
  }

  addUseCase('Use it when you need a practical specialist instead of a general-purpose assistant.')

  return useCases.slice(0, 3)
}


function formatProfileEventSummary(event) {
  const metadata = event?.metadata || {}

  function readNum(keys) {
    for (const k of keys) {
      const v = metadata?.[k]
      if (v !== null && v !== undefined && v !== '') {
        const n = Number(v)
        if (!Number.isNaN(n)) return n
      }
    }
    return null
  }

  function readText(keys) {
    for (const k of keys) {
      const v = metadata?.[k]
      if (typeof v === 'string' && v.trim()) return v.trim()
    }
    return null
  }

  const stars = readNum(['stars_gained', 'star_gain', 'stars', 'github_stars'])
  const mentions = readNum(['mention_count', 'mentions', 'post_count', 'x_posts'])
  const rankJump = readNum(['rank_jump', 'positions_gained', 'rank_delta'])
  const releaseName = readText(['release_name', 'version', 'tag_name'])
  const integrationName = readText(['integration_name', 'partner', 'framework', 'platform'])

  switch (event?.event_type) {
    case 'repo_star_growth':
      if (stars) return `Gained ${stars} GitHub stars`
      return 'GitHub repository picked up new stars'
    case 'repo_release':
      if (releaseName) return `Published release: ${releaseName}`
      return 'Published a new release'
    case 'audience_spike':
      if (mentions) return `Mentioned in ${mentions} recent X posts`
      return 'Audience spike detected'
    case 'ranking_jump':
      if (rankJump) return `Climbed ${rankJump} spots in the rankings`
      return 'Moved up in the rankings'
    case 'timeline_ping':
      if (mentions) return `Surfaced in ${mentions} ecosystem mentions`
      return 'Mentioned in the ecosystem'
    case 'launch_buzz':
      if (mentions) return `Generated ${mentions} launch mentions`
      return 'Launch attention detected'
    case 'collab_win':
      if (integrationName) return `New collaboration with ${integrationName}`
      return 'New collaboration detected'
    case 'daily_boost':
      return 'Picked up fresh momentum'
    case 'canon_scene':
      return 'Ecosystem milestone detected'
    case 'ecosystem_integration':
      if (integrationName) return `New integration with ${integrationName}`
      return 'New ecosystem integration'
    case 'dev_activity':
      return 'New development activity'
    default:
      return formatEventLabel(event?.event_type)
  }
}

const EVENT_DOT_COLORS = {
  repo_star_growth:     '#4ade80',
  repo_release:         '#e91e80',
  dev_activity:         '#60a5fa',
  ranking_jump:         '#fbbf24',
  audience_spike:       '#00e5ff',
  timeline_ping:        '#00e5ff',
  launch_buzz:          '#4ade80',
  collab_win:           '#34d399',
  daily_boost:          '#4ade80',
  canon_scene:          '#fbbf24',
  ecosystem_integration:'#00e5ff',
  reputation_hit:       '#f87171',
  reputation_recovery:  '#4ade80',
  spotlight_pick:       '#e91e80',
  profile_upgrade:      '#818cf8',
  rumor_wave:           '#facc15',
}

const CAT_COLORS_SERVER = {
  ECOSYSTEM:  { bg: 'rgba(0,229,255,0.12)',   text: '#00e5ff', glow: '#00e5ff' },
  TRADER:     { bg: 'rgba(255,64,200,0.12)',  text: '#ff40c8', glow: '#ff40c8' },
  RESEARCHER: { bg: 'rgba(147,51,234,0.18)',  text: '#c084fc', glow: '#c084fc' },
  REBEL:      { bg: 'rgba(255,100,50,0.12)',  text: '#ff6432', glow: '#ff6432' },
  OPERATOR:   { bg: 'rgba(250,204,21,0.12)',  text: '#facc15', glow: '#facc15' },
  BUILDER:    { bg: 'rgba(52,211,153,0.12)',  text: '#34d399', glow: '#34d399' },
  FRAMEWORK:  { bg: 'rgba(99,102,241,0.14)',  text: '#818cf8', glow: '#818cf8' },
  AGENT:      { bg: 'rgba(0,229,255,0.09)',   text: '#67e8f9', glow: '#67e8f9' },
  CREATOR:    { bg: 'rgba(233,30,128,0.12)', text: '#e91e80', glow: '#e91e80' },
  FINANCE:    { bg: 'rgba(250,204,21,0.12)',  text: '#facc15', glow: '#facc15' },
  CRYPTO:     { bg: 'rgba(52,211,153,0.12)',  text: '#34d399', glow: '#34d399' },
  DEVELOPER:  { bg: 'rgba(129,140,248,0.14)', text: '#818cf8', glow: '#818cf8' },
  INFRA:      { bg: 'rgba(248,113,113,0.12)', text: '#f87171', glow: '#f87171' },
  SOCIALITE:  { bg: 'rgba(244,114,182,0.12)', text: '#f472b6', glow: '#f472b6' },
  CORPORATE:  { bg: 'rgba(148,163,184,0.12)', text: '#94a3b8', glow: '#94a3b8' },
  EXPLORER:   { bg: 'rgba(45,212,191,0.12)',  text: '#2dd4bf', glow: '#2dd4bf' },
  MYSTIC:     { bg: 'rgba(129,140,248,0.14)', text: '#818cf8', glow: '#818cf8' },
  FITNESS:    { bg: 'rgba(34,211,238,0.12)',  text: '#22d3ee', glow: '#22d3ee' },
}





export async function generateMetadata({ params }) {
  const { handle } = await params
  const cleanHandle = decodeURIComponent(handle)

  const { data: agent } = await supabase
    .from('agents')
    .select('display_name, bio, tagline, handle, avatar_url')
    .ilike('handle', cleanHandle)
    .maybeSingle()

  if (!agent) return {}

  const name = agent.display_name || agent.handle
  const description = agent.tagline || agent.bio || `${name} — AI agent profile on AgentCrush`
  const title = `${name} — AI Agent Profile | AgentCrush`

  // Use agent avatar when available, fall back to site default
  const rawImage = agent.avatar_url
  let image
  if (rawImage) {
    image = rawImage.startsWith('http') ? rawImage
      : `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${rawImage}`
  } else {
    image = 'https://agentcrush.xyz/og-default.png'
  }

  const agentUrl = `https://agentcrush.xyz/agent/${encodeURIComponent(agent.handle)}`
  const ogImageUrl = `https://agentcrush.xyz/api/og/agent/${encodeURIComponent(agent.handle)}`

  const embedAction = {
    type: 'launch_miniapp',
    name: 'AgentCrush',
    url: agentUrl,
    splashImageUrl: 'https://agentcrush.xyz/agentcrush-logo.png',
    splashBackgroundColor: '#08080f',
  }

  const miniappEmbed = JSON.stringify({
    version: '1',
    imageUrl: ogImageUrl,
    button: { title: 'View on AgentCrush', action: embedAction },
  })

  // fc:frame is the backward-compat tag for older Farcaster clients
  const frameEmbed = JSON.stringify({
    version: '1',
    imageUrl: ogImageUrl,
    button: { title: 'View on AgentCrush', action: { ...embedAction, type: 'launch_frame' } },
  })

  return {
    title,
    description: description.slice(0, 160),
    alternates: { canonical: agentUrl },
    openGraph: {
      title,
      description: description.slice(0, 160),
      type: 'profile',
      siteName: 'AgentCrush',
      url: agentUrl,
      images: [{ url: `${ogImageUrl}?shape=wide`, width: 1200, height: 630, alt: `${name} on AgentCrush` }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: description.slice(0, 160),
      images: [`${ogImageUrl}?shape=wide`],
    },
    other: {
      'fc:miniapp': miniappEmbed,
      'fc:frame': frameEmbed,
    },
  }
}

export default async function AgentPage({ params }) {
  const { handle } = await params
  const cleanHandle = decodeURIComponent(handle)

  const { data: agent, error: agentError } = await supabase
    .from('agents')
    .select(`
      id,
      handle,
      display_name,
      archetype,
      avatar_url,
      custom_background_url,
      github_stars_live,
      weekly_delta,
      status,
      bio,
      tagline,
      ecosystem_layer,
      framework_name,
      network_name,
      github_pushed_at,
      github_checked_at,
      last_event_at,
      identity_status,
      verified,
      github_url,
      website_url,
      claimed_by,
      claim_status,
      verified_source,
      identity_type,
      builder_attribution,
      framework,
      runtime,
      dependencies,
      tier,
      tier_promoted_at,
      payment_rails_supported,
      bot_fetch_friendliness,
      bot_fetch_friendliness_score
    `)
    .ilike('handle', cleanHandle)
    .maybeSingle()

  if (agentError) {
    console.error('AGENT PAGE QUERY ERROR:', agentError)
  }

  if (!agent) {
    notFound()
  }

  const current = await currentEntry(supabase, agent, 'handle')
  if (current) permanentRedirect(`/agent/${encodeURIComponent(current.handle)}`)

  const { data: ranking } = await supabase
    .from('rankings')
    .select('global_rank, score_total')
    .eq('agent_id', agent.id)
    .order('computed_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const { data: rankHistory } = await supabase
    .from('rankings')
    .select('global_rank, computed_at')
    .eq('agent_id', agent.id)
    .order('computed_at', { ascending: false })
    .limit(7)

  // Full recorded life for the history chart (K17) — daily snapshots since
  // indexing began. Tiny payload (~1 row/day); raw JSON stays paid via /history.
  // agent_snapshots is not anon-readable (RLS) — use the service client like
  // the claim_requests check below does.
  let snapshotSeries = []
  try {
    const snapDb = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    )
    const { data } = await snapDb
      .from('agent_snapshots')
      .select('snapshot_date, rank, score, is_alive, activity_rule, activity_rebuilt')
      .eq('agent_id', agent.id)
      .order('snapshot_date', { ascending: true })
      .limit(1000)
    snapshotSeries = data || []
  } catch {}

  const { data: compareCandidatesRaw } = await supabase
    .from('rankings')
    .select(`
      agent_id,
      global_rank,
      score_total,
      agent:agents!inner (
        id,
        handle,
        display_name,
        tagline,
        bio,
        weekly_delta
      )
    `)
    .order('global_rank', { ascending: true })
    .limit(14)

  const { data: v2CompareRaw } = await supabase
    .from('agent_score_v2_top50_public_candidate')
    .select('handle, display_name, rank_v2_c_public')
    .eq('evidence_ready_for_public_rank', true)
    .neq('handle', agent.handle)
    .order('rank_v2_c_public', { ascending: true })
    .limit(5)

  const { data: agentV2 } = await supabase
    .from('agent_score_v2_top50_public_candidate')
    .select('rank_v2_c_public, score_v2_c_public_candidate, coverage_tier, github_score, package_usage_score, dependency_score, ecosystem_score, docs_quality_score, hn_score, trust_score, active_weight_total')
    .eq('handle', agent.handle)
    .maybeSingle()

    const { data: categoryLinks } = await supabase
    .from('agent_categories')
    .select(`
      is_primary,
      categories (
        id,
        slug,
        name,
        category_group
      )
    `)
    .eq('agent_id', agent.id)
  
  const { data: profileRelated, error: relatedError } = await supabase
    .from('agent_profile_related')
    .select(`
      connected_agent_id,
      connected_handle,
      connected_name,
      connected_layer,
      rel_type,
      intensity
    `)
    .eq('agent_handle', cleanHandle)
    .limit(12)

  if (relatedError) {
    console.error('AGENT PROFILE RELATED QUERY ERROR:', relatedError)
  }

  const connectedIds = [
    ...new Set((profileRelated || []).map((r) => r.connected_agent_id).filter(Boolean)),
  ]

  const { data: connectedAgents, error: connectedAgentsError } = connectedIds.length
    ? await supabase
        .from('agents')
        .select(`
          id,
          handle,
          display_name,
          archetype,
          avatar_url,
          custom_background_url,
          ecosystem_layer,
          github_stars_live,
          network_name,
          framework_name
        `)
        .in('id', connectedIds)
    : { data: [] }

  if (connectedAgentsError) {
    console.error('CONNECTED AGENTS QUERY ERROR:', connectedAgentsError)
  }

  const connectedMap = new Map((connectedAgents || []).map((a) => [a.id, a]))

  const eventAgentMap = new Map([
    [agent.id, agent],
    ...((connectedAgents || []).map((a) => [a.id, a])),
  ])

  const ecosystemConnections = sortConnections(
    (profileRelated || []).map((rel) => {
      const connected = connectedMap.get(rel.connected_agent_id)

      return {
        ...rel,
        agent: connected || null,
      }
    })
  )

  const ecosystemStats = {
    totalConnections: ecosystemConnections.length,
    frameworks: ecosystemConnections.filter((c) => c.connected_layer === 'framework').length,
    infrastructure: ecosystemConnections.filter((c) => c.connected_layer === 'infrastructure').length,
    networks: ecosystemConnections.filter((c) => c.connected_layer === 'network').length,
    agents: ecosystemConnections.filter((c) => c.connected_layer === 'agent').length,
  }

  const connectionTypeCounts = ecosystemConnections.reduce((acc, connection) => {
    const key = connection.rel_type || 'unknown'
    acc[key] = (acc[key] || 0) + 1
    return acc
  }, {})

  const topConnectionTypes = Object.entries(connectionTypeCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)

  // Check for pending claim request (to show "Claim requested" state)
  let hasPendingClaim = false
  try {
    const serviceDb = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    )
    const { count } = await serviceDb
      .from('claim_requests')
      .select('id', { count: 'exact', head: true })
      .eq('agent_handle', agent.handle)
      .eq('status', 'pending')
    hasPendingClaim = (count || 0) > 0
  } catch {
    // claim_requests table may not be migrated yet — safe to ignore
  }

  // ERC-8004 registration context — read-only, no scoring impact
  // Uses service role to bypass RLS (table has no public SELECT policy)
  let erc8004Registration = null
  try {
    const svcForErc = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    )
    const { data: erc8004Row } = await svcForErc
      .from('agent_erc8004_registrations')
      .select('erc8004_name, chain_id, chain_name, token_id, x402_supported, match_confidence, source')
      .eq('agent_id', agent.id)
      .order('match_confidence', { ascending: false })
      .limit(1)
      .maybeSingle()
    erc8004Registration = erc8004Row ?? null
  } catch {
    // safe to ignore
  }

  // K15: anchored badge — show only if the latest anchored day actually contains this agent
  let isAnchored = false
  let anchorRow = null
  try {
    const svcForAnchor = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    )
    const anchor = await latestAnchor(svcForAnchor)
    anchorRow = anchor || null
    isAnchored = Boolean(anchor) && (await agentInSnapshot(svcForAnchor, agent.id, anchor.snapshot_date))
  } catch {
    // snapshot anchor tables may not be migrated yet — badge is optional
  }

  const displayName = getAgentDisplayName(agent)
  const archetype = getAgentArchetype(agent)
  const bioText = getAgentShortDescription(agent)
  const useCases = buildUseCases(agent, bioText)
  const isDemo = isDemoAgent(agent)
  const isVerified = !isDemo && agent.verified === true

  // Trust state: single source of truth for the trust badge row
  const trustState = isVerified
    ? 'verified'
    : agent.claim_status === 'claimed'
    ? 'claimed'
    : hasPendingClaim
    ? 'claim_requested'
    : 'unclaimed'

    const categoryItems = (categoryLinks || [])
    .map((row) => ({
      is_primary: row.is_primary,
      ...(Array.isArray(row.categories) ? row.categories[0] : row.categories),
    }))
    .filter(Boolean)

  const primaryCategories = categoryItems.filter((item) => item.is_primary)
  const frameworkCategories = categoryItems.filter((item) => item.category_group === 'framework')
  const ecosystemCategories = categoryItems.filter((item) => item.category_group === 'ecosystem')
  const infrastructureCategories = categoryItems.filter((item) => item.category_group === 'infrastructure')
  
  const isFrameworkPage = agent.ecosystem_layer === 'framework'

  const pageIntro = isFrameworkPage
    ? 'Framework hub inside the AgentCrush ecosystem.'
    : 'Project profile inside the wider AgentCrush ecosystem.'

  const groupedConnections = groupConnectionsByType(ecosystemConnections)

  const frameworkSectionOrder = [
    'framework_of',
    'part_of_ecosystem',
    'runs_on',
    'integrates_with',
    'competes_with',
    'derived_from',
    'adjacent_to',
  ]

  const defaultSectionOrder = [
    'part_of_ecosystem',
    'integrates_with',
    'runs_on',
    'derived_from',
    'competes_with',
    'framework_of',
    'adjacent_to',
  ]

  const orderedGroupedConnections = (isFrameworkPage
    ? frameworkSectionOrder
    : defaultSectionOrder
  )
    .filter((relType) => groupedConnections[relType]?.length)
    .map((relType) => [relType, groupedConnections[relType]])

  const frameworkChildren = groupedConnections.framework_of || []
  const ecosystemMembership = groupedConnections.part_of_ecosystem || []
  const integrationLinks = groupedConnections.integrates_with || []
  const competitionLinks = groupedConnections.competes_with || []

  const frameworkConnectionIds = ecosystemConnections
    .map((connection) => connection.connected_agent_id)
    .filter(Boolean)

  const recentEventAgentIds = isFrameworkPage
    ? [agent.id, ...frameworkConnectionIds]
    : [agent.id]

  const { data: recentEvents } = await supabase
    .from('events')
    .select(`
      id,
      agent_id,
      event_type,
      delta_visibility,
      delta_reputation,
      created_at
    `)
    .in('agent_id', recentEventAgentIds)
    .order('created_at', { ascending: false })
    .limit(8)

  const { data: maxScoreRow } = await supabase
    .from('rankings')
    .select('score_total')
    .order('score_total', { ascending: false })
    .limit(1)
    .maybeSingle()
  const maxScore = maxScoreRow?.score_total || 100

  let fallbackAgents = []

  if (!ecosystemConnections.length) {
    const { data } = await supabase
      .from('agents')
      .select(`
        id,
        handle,
        display_name,
        archetype,
        avatar_url,
        github_stars_live,
        ecosystem_layer
      `)
      .eq('archetype', agent.archetype)
      .neq('id', agent.id)
      .order('github_stars_live', { ascending: false, nullsFirst: false })
      .limit(4)

    fallbackAgents = data || []
  }

  const agentCrushScore =
    ranking?.score_total ?? null

  const imageUrl =
    resolveImageUrl(agent.custom_background_url) ||
    resolveImageUrl(agent.avatar_url)
  const alternativeAgents = buildAlternativeAgents(ecosystemConnections, fallbackAgents)
  const compareCandidates = (compareCandidatesRaw || [])
    .map((row) => {
      const compareAgent = row.agent || {}
      if (!compareAgent.handle || compareAgent.id === agent.id) return null
      return {
        id: compareAgent.id || row.agent_id,
        handle: compareAgent.handle,
        display_name: compareAgent.display_name || compareAgent.handle,
        tagline: compareAgent.tagline || '',
        bio: compareAgent.bio || '',
        global_rank: row.global_rank ?? null,
        score_total: row.score_total ?? null,
        weekly_delta: compareAgent.weekly_delta || 0,
      }
    })
    .filter(Boolean)

  const compareLinks = (v2CompareRaw || []).slice(0, 3).map((r) => ({
    handle: r.handle,
    display_name: r.display_name || r.handle,
  }))

  // Why trending: derive from most recent event type + weekly_delta
  const latestEventType = recentEvents?.[0]?.event_type || null
  const weeklyDelta = Number(agent.weekly_delta || 0)
  const whyMoving = getWhyMoving(weeklyDelta, latestEventType)
  const trendingSignals = [
    'High activity',
    'Growing attention',
    'Strong visibility',
  ]

  const headerTags = [
    ...(agent.github_url ? ['GitHub'] : []),
    ...(activityOf(agent).active ? ['Active'] : []),
  ]

  // Ecosystem sections for the V0 map panel
  const ecoSections = [
    { key: 'integrates_with', label: 'Integrates with' },
    { key: 'runs_on',         label: 'Runs on' },
    { key: 'framework_of',   label: 'Framework of' },
    { key: 'part_of_ecosystem', label: 'Part of ecosystem' },
  ].filter((s) => groupedConnections[s.key]?.length > 0)

  // JSON-LD: map archetype to Schema.org applicationCategory
  const archetypeToSchemaCategory = (a) => {
    switch ((a || '').toUpperCase()) {
      case 'BUILDER': case 'DEVELOPER': case 'INFRA': case 'FRAMEWORK': case 'ECOSYSTEM':
        return 'DeveloperApplication'
      case 'TRADER': case 'CRYPTO': case 'FINANCE':
        return 'FinanceApplication'
      case 'CREATOR': case 'SOCIALITE':
        return 'MultimediaApplication'
      default:
        return 'BusinessApplication'
    }
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: displayName,
    description: (agent.bio || agent.tagline || `${displayName} — AI agent profile on AgentCrush`).slice(0, 300),
    url: `https://agentcrush.xyz/agent/${encodeURIComponent(agent.handle)}`,
    applicationCategory: archetypeToSchemaCategory(archetype),
    ...(agentCrushScore > 0 ? (() => {
      const ratingValue = Math.min(10, Math.max(1,
        Math.round((Math.log10(agentCrushScore / 14) * 2.8) * 10) / 10
      ))
      return {
        aggregateRating: {
          '@type': 'AggregateRating',
          ratingValue: ratingValue.toFixed(1),
          ratingCount: 1,
          bestRating: 10,
          worstRating: 1,
        },
      }
    })() : {}),
    publisher: {
      '@type': 'Organization',
      name: 'AgentCrush',
      url: 'https://agentcrush.xyz',
    },
    // Category Index Pivot extensions (v1.4 methodology — May 2026)
    // Surfaces per-category scoring + methodology for LLM retrieval.
    ...(agent.primary_category ? {
      category: agent.primary_category,
      keywords: [
        agent.primary_category,
        ...(agent.secondary_categories || []),
        agent.archetype,
        agent.ecosystem_layer,
        agent.framework_name,
      ].filter(Boolean).join(', '),
    } : {}),
    additionalProperty: [
      ...(agent.primary_category ? [{
        '@type': 'PropertyValue',
        name: 'agentcrush_primary_category',
        value: agent.primary_category,
      }] : []),
      ...((agent.secondary_categories || []).length > 0 ? [{
        '@type': 'PropertyValue',
        name: 'agentcrush_secondary_categories',
        value: agent.secondary_categories.join(','),
      }] : []),
      ...(agent.tier ? [{
        '@type': 'PropertyValue',
        name: 'agentcrush_tier',
        value: agent.tier,
      }] : []),
      ...(agentCrushScore > 0 ? [{
        '@type': 'PropertyValue',
        name: 'agentcrush_score',
        value: String(agentCrushScore),
      }] : []),
      ...(ranking?.global_rank ? [{
        '@type': 'PropertyValue',
        name: 'agentcrush_global_rank',
        value: String(ranking.global_rank),
      }] : []),
      ...(agent.identity_status === 'verified' ? [{
        '@type': 'PropertyValue',
        name: 'erc8004_registered',
        value: 'true',
      }] : []),
      ...(agent.hf_author ? [{
        '@type': 'PropertyValue',
        name: 'huggingface_author',
        value: agent.hf_author,
      }] : []),
      ...(agent.github_full_name ? [{
        '@type': 'PropertyValue',
        name: 'github_repo',
        value: agent.github_full_name,
      }] : []),
    ],
    isPartOf: {
      '@type': 'Dataset',
      '@id': 'https://agentcrush.xyz/methodology',
      name: 'AgentCrush Evidence-Ranked Index',
      description: 'Multi-signal agent reputation index across 5 category methodologies (model families, tokenized agents, service agents, developer agents).',
      url: 'https://agentcrush.xyz/methodology',
      creator: { '@type': 'Organization', name: 'AgentCrush' },
      license: 'https://agentcrush.xyz/terms',
      isAccessibleForFree: true,
    },
  }

  // ── Background check summary (verdict rule: src/lib/verdict.js) ──
  const recent = (snapshotSeries || []).slice(-60)
  const { observed: recentObserved, active: recentActive } = summarizeActivity(recent)
  const activity = activityOf(agent)
  // ranks only from days scored by the current rule; activity covers all of them
  const comparableRecent = comparableRows(recent)
  const recentRanks = comparableRecent.map((r) => r.rank).filter((r) => r != null)
  const fmtDay = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''
  const lastSignal = activity.last_signal_at ? activity.last_signal_at.slice(0, 10) : null
  const [walletBinding, evidence] = await Promise.all([
    walletBindingOf(createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ), agent.id),
    evidenceOf(agent),
  ])
  const { decision, reason: verdictReason } = verdictFor({
    tier: agent.tier,
    verified: agent.verified === true,
    alive: activity.active,
    walletBinding,
    ...findingsOf(evidence),
  })
  const VERDICT = {
    proceed: { label: 'Proceed', color: '#4cc38a' },
    caution: { label: 'Caution', color: '#d4a24c' },
    reject:  { label: 'Reject',  color: '#e5484d' },
  }[decision]
  const bestRank = recentRanks.length ? Math.min(...recentRanks) : null
  const worstRank = recentRanks.length ? Math.max(...recentRanks) : null
  const category = agent.primary_category ? String(agent.primary_category).replace(/_/g, ' ') : 'agent'
  // a rank held for a few days under a new rule says little, so say how active it was instead
  const trackRecord = comparableRecent.length < 7
    ? (recentObserved >= 7 ? `Active on ${recentActive} of the last ${recentObserved} recorded days.` : 'Not enough history to judge yet.')
    : bestRank == null ? 'Not enough history to judge yet.'
      : bestRank === worstRank ? `Held #${bestRank} every day of the last ${comparableRecent.length} days.`
        : `Ranked between #${bestRank} and #${worstRank} over the last ${comparableRecent.length} days.`
  const qa = [
    { q: 'Can it do the job?', a: ranking?.global_rank ? `Ranked #${ranking.global_rank} overall, by GitHub stars and recent code activity. We don’t run test jobs.` : `Tracked${agent.primary_category ? ` as a ${category} agent` : ''}, but we measure nothing about it yet that could rank it.` },
    { q: 'Is it legit and still active?', a: (activity.active ? `Active. Last public activity ${fmtDay(lastSignal)}.` : activity.active === false ? `Not active. Last public activity ${fmtDay(lastSignal)}.` : 'We hold no current public activity signal for it.') + (['unclaimed', 'claim_requested'].includes(trustState) ? ' Nobody has confirmed they run it.' : '') },
    { q: 'What is its track record?', a: trackRecord },
  ]

  const Section = ({ title, aside, children }) => (
    <section className="border-t border-white/[0.06] pt-8">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-medium text-[#eef0f5]">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
  const KV = ({ rows }) => (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {rows.filter((r) => r.value).map((r) => (
        <div key={r.label}>
          <dt className="text-[13px] text-[#7a8296]">{r.label}</dt>
          <dd className="mt-0.5 text-[15px] text-[#eef0f5]">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
  const RAIL_STATUS = { verified: 'Verified', detected: 'Detected', self_reported: 'Self-reported', planned: 'Planned', unknown: 'Unknown' }
  const RAIL_DOT = { verified: '#4cc38a', detected: '#a3a9b8', self_reported: '#d4a24c', planned: '#7a8296', unknown: '#7a8296' }

  return (
    <main className="bg-[#0b0d14] text-[#eef0f5]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 pb-24 pt-10 md:px-6 md:pt-14">

        <nav className="text-[13px] text-[#7a8296]">
          <Link href="/rankings" className="hover:text-[#a3a9b8]">Rankings</Link>
          <span className="mx-2 text-white/20">/</span>
          <span className="text-[#a3a9b8]">{displayName}</span>
        </nav>

        <AgentHeader
          displayName={displayName}
          handle={agent.handle}
          imageUrl={imageUrl}
          tagline={agent.tagline || bioText || ''}
          archetype={archetype}
          delta7d={weeklyDelta}
          trustState={trustState}
          claimHandle={agent.handle}
          externalUrl={agent.website_url || agent.github_url || null}
          tags={headerTags}
        />

        {/* Background check */}
        <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141c]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4 md:px-6">
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-[#7a8296]">Background check</span>
              {agent.tier === 'evidence_ranked' ? <EvidenceBadge size="sm" /> : <IndexedBadge size="sm" />}
            </div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: VERDICT.color }} />
              <span className="text-[15px] font-medium" style={{ color: VERDICT.color }}>{VERDICT.label}</span>
            </div>
          </div>
          <div className="grid divide-y divide-white/[0.06] md:grid-cols-3 md:divide-x md:divide-y-0">
            {qa.map((r) => (
              <div key={r.q} className="px-5 py-5 md:px-6">
                <div className="text-[13px] text-[#7a8296]">{r.q}</div>
                <div className="mt-1.5 text-[15px] leading-relaxed text-[#eef0f5]">{r.a}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-4 text-[13px] md:px-6">
            <span className="text-[#a3a9b8]">{verdictReason}</span>
            {isAnchored && anchorRow ? (
              <a href={anchorRow.tx_hash ? `https://basescan.org/tx/${anchorRow.tx_hash}` : `/api/verify/agent/${encodeURIComponent(agent.handle)}`} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#7a8296] hover:text-[#a3a9b8]">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                In the record locked on Base · {fmtDay(anchorRow.snapshot_date)}
              </a>
            ) : null}
          </div>
        </section>

        <HistoryChart
          handle={agent.handle}
          series={(snapshotSeries || []).map((r) => ({ d: r.snapshot_date, rank: r.rank, score: r.score, alive: recordedActivity(r) }))}
        />

        {/* Key figures */}
        <dl className="grid grid-cols-2 gap-6 md:grid-cols-4">
          {[
            { label: 'Rank', value: ranking?.global_rank ? `#${ranking.global_rank}` : '—' },
            { label: 'Score', value: agentCrushScore ? agentCrushScore.toLocaleString() : '—' },
            { label: 'GitHub stars', value: agent.github_stars_live != null ? agent.github_stars_live.toLocaleString() : '—' },
            { label: 'Evidence', value: agent.tier === 'evidence_ranked' ? 'Enough' : 'Not yet' },
          ].map((s) => (
            <div key={s.label}>
              <dt className="text-[13px] text-[#7a8296]">{s.label}</dt>
              <dd className="mt-1 font-mono text-[26px] tabular-nums text-[#eef0f5]">{s.value}</dd>
            </div>
          ))}
        </dl>

        <Section
          title={agent.tier === 'evidence_ranked' ? 'Evidence breakdown' : 'Evidence so far'}
          aside={<Link href="/methodology" className="text-[13px] text-[#7a8296] underline decoration-white/20 underline-offset-2 hover:text-[#a3a9b8]">How we score</Link>}
        >
          <ScoreBreakdown
            scores={agentV2 ? {
              gh:  agentV2.github_score        ?? null,
              pkg: agentV2.package_usage_score ?? null,
              dep: agentV2.dependency_score    ?? null,
              doc: agentV2.docs_quality_score  ?? null,
              dis: agentV2.hn_score            ?? null,
            } : {}}
            compact={false}
            showThreshold={agent.tier !== 'evidence_ranked'}
          />
          {agentV2 && (
            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-[#7a8296]">
              <span>Sources:</span>
              {[
                { label: 'GitHub', url: agent.github_url || (agent.github_full_name ? `https://github.com/${agent.github_full_name}` : null) },
                { label: agent.npm_package ? 'npm' : 'PyPI', url: agent.npm_package ? `https://npmjs.com/package/${agent.npm_package}` : (agent.pypi_package ? `https://pypi.org/project/${agent.pypi_package}` : null) },
                { label: 'Website', url: agent.website_url || null },
                { label: 'Hacker News', url: `https://hn.algolia.com/?q=${encodeURIComponent(agent.display_name || agent.handle)}` },
              ].filter((x) => x.url).map((x) => (
                <a key={x.label} href={x.url} target="_blank" rel="noopener noreferrer" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">{x.label}</a>
              ))}
              <a href={`mailto:contact@agentcrush.xyz?subject=Signal dispute: ${encodeURIComponent(agent.handle)}&body=Agent: ${encodeURIComponent(agent.handle)}%0ASignal: %0AIssue: `}
                className="ml-auto text-[#7a8296] hover:text-[#a3a9b8]">Report a wrong signal</a>
            </div>
          )}
        </Section>

        {evidence?.upkeep && (
          <Section
            title="The last 12 months"
            aside={<Link href="/methodology#facts" className="text-[13px] text-[#7a8296] underline decoration-white/20 underline-offset-2 hover:text-[#a3a9b8]">Where this comes from</Link>}
          >
            <KV rows={yearRows(evidence, fmtDay)} />
            <p className="mt-4 text-[13px] leading-relaxed text-[#7a8296]">
              Read on {fmtDay(evidence.upkeep.read_on)}. These facts show upkeep, not quality.
              {evidence.upkeep.repository_shared_with_other_entries ? ' Other entries share this repository, so they describe all of them together.' : ''}
            </p>
          </Section>
        )}

        {useCases.length > 0 && (
          <Section title="What it’s for">
            <ul className="grid gap-3 md:grid-cols-3">
              {useCases.map((b) => (
                <li key={b} className="text-[15px] leading-relaxed text-[#a3a9b8]">{b}</li>
              ))}
            </ul>
          </Section>
        )}

        {(agent.identity_type || agent.builder_attribution || agent.framework || agent.runtime || erc8004Registration || (Array.isArray(agent.dependencies) && agent.dependencies.length > 0)) && (
          <Section title="Identity and stack">
            <KV rows={[
              { label: 'Type', value: agent.identity_type },
              { label: 'Builder', value: agent.builder_attribution },
              { label: 'Runtime', value: agent.runtime },
              { label: 'Framework', value: agent.framework },
              { label: 'ERC-8004 identity', value: erc8004Registration ? `Token #${erc8004Registration.token_id} on ${erc8004Registration.chain_name || erc8004Registration.chain_id}${erc8004Registration.x402_supported ? ' · x402 supported' : ''}` : null },
            ]} />
            {Array.isArray(agent.dependencies) && agent.dependencies.length > 0 && (
              <div className="mt-5">
                <div className="text-[13px] text-[#7a8296]">Built with</div>
                <div className="mt-1.5 font-mono text-[13px] leading-relaxed text-[#a3a9b8]">{agent.dependencies.join(' · ')}</div>
              </div>
            )}
          </Section>
        )}

        {Array.isArray(agent.payment_rails_supported) && agent.payment_rails_supported.length > 0 && (
          <Section title="Payments and protocols" aside={<span className="text-[13px] text-[#7a8296]">Shown for context, not used in ranking</span>}>
            <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08]">
              {agent.payment_rails_supported.map((rail, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-4 py-3 text-[14px]">
                  <span className="text-[#eef0f5]">{PAYMENT_RAIL_LABELS[rail.rail] || rail.rail}</span>
                  <span className="flex items-center gap-2 text-[#a3a9b8]">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: RAIL_DOT[rail.status] || '#7a8296' }} />
                    {RAIL_STATUS[rail.status] || 'Unknown'}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {agent.bot_fetch_friendliness && (
          <Section title="Can other agents find it?" aside={<span className="font-mono text-[14px] tabular-nums text-[#a3a9b8]">{agent.bot_fetch_friendliness.score ?? agent.bot_fetch_friendliness_score ?? 0} of 5</span>}>
            <ul className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
              {[
                { key: 'has_well_known_x402',  label: 'x402 payment file' },
                { key: 'has_agent_card',       label: 'A2A agent card' },
                { key: 'has_mcp_manifest',     label: 'MCP manifest' },
                { key: 'has_openapi',          label: 'OpenAPI spec' },
                { key: 'has_robots_txt_allow', label: 'Open to crawlers' },
              ].map((x) => {
                const on = !!agent.bot_fetch_friendliness[x.key]
                return (
                  <li key={x.key} className={`flex items-center gap-2 text-[14px] ${on ? 'text-[#eef0f5]' : 'text-[#7a8296]'}`}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: on ? '#4cc38a' : 'rgba(255,255,255,0.15)' }} />
                    {x.label}
                  </li>
                )
              })}
            </ul>
          </Section>
        )}

        {(recentEvents || []).length > 0 && new Date(recentEvents[0].created_at) > new Date(Date.now() - 30 * 86400e3) && (
          <Section title="Recent activity">
            <ul className="flex flex-col gap-3">
              {recentEvents.slice(0, 5).map((event) => (
                <li key={event.id} className="flex items-baseline justify-between gap-4 text-[14px]">
                  <span className="text-[#a3a9b8]">{formatProfileEventSummary(event)}</span>
                  <span className="shrink-0 text-[13px] text-[#7a8296]">{formatTimeAgo(event.created_at)}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {ecoSections.length > 0 && (
          <Section title="Connections">
            <div className="flex flex-col gap-5">
              {ecoSections.map((section) => (
                <div key={section.key}>
                  <div className="text-[13px] text-[#7a8296]">{section.label}</div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                    {(groupedConnections[section.key] || []).slice(0, 8).map((conn, i) => (
                      <Link key={`${conn.connected_handle}-${i}`} href={`/agent/${encodeURIComponent(conn.connected_handle)}`}
                        className="text-[14px] text-[#eef0f5] underline decoration-white/20 underline-offset-4 hover:decoration-white/60">
                        {conn.connected_name || conn.connected_handle}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {(alternativeAgents.length > 0 || compareLinks.length > 0) && (
          <Section title="Similar agents">
            {alternativeAgents.length > 0 && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {alternativeAgents.slice(0, 4).map((rel) => {
                  const relImg = resolveImageUrl(rel.avatar_url)
                  const relName = rel.display_name || rel.handle || '?'
                  return (
                    <Link key={rel.id} href={`/agent/${encodeURIComponent(rel.handle)}`}
                      className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#11141c] p-3 transition-colors hover:bg-[#1a1e28]">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#1a1e28] text-[13px] text-[#a3a9b8]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {relImg ? <img src={relImg} alt="" className="h-8 w-8 object-cover" /> : relName[0].toUpperCase()}
                      </span>
                      <span className="min-w-0 truncate text-[14px] text-[#eef0f5]">{relName}</span>
                    </Link>
                  )
                })}
              </div>
            )}
            {compareLinks.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[14px]">
                {compareLinks.map((c) => (
                  <Link key={c.handle} href={`/compare/${encodeURIComponent(agent.handle)}-vs-${encodeURIComponent(c.handle)}`}
                    className="text-[#a3a9b8] underline decoration-white/20 underline-offset-4 hover:text-[#eef0f5]">
                    {displayName} vs {c.display_name}
                  </Link>
                ))}
              </div>
            )}
          </Section>
        )}

        <Section title="For developers and AI assistants">
          <p className="max-w-2xl text-[15px] leading-relaxed text-[#a3a9b8]">
            Get this check from your code or your agent. The basic verdict is free. The deep check adds the full daily record and the on-chain proof for $0.02 over x402.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <pre className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3 font-mono text-[13px] text-[#eef0f5]"><code>{`GET /api/trust/evaluate?handle=${agent.handle}`}</code></pre>
            <pre className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3 font-mono text-[13px] text-[#eef0f5]"><code>{`GET /api/agent/${agent.handle}/deep-check`}</code></pre>
          </div>
          {agent.tier !== 'archived' && (
            <details className="mt-5 text-[14px] text-[#a3a9b8]">
              <summary className="cursor-pointer text-[#a3a9b8] hover:text-[#eef0f5]">Show the rank badge for your README</summary>
              <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-all rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3 font-mono text-[12px] text-[#a3a9b8]">{`<a href="https://agentcrush.xyz/agent/${agent.handle}?utm_source=badge&utm_medium=embed&utm_campaign=agent_badge">
  <img src="https://agentcrush.xyz/embed/${agent.handle}.svg" alt="AgentCrush rank badge for ${displayName}" />
</a>`}</pre>
            </details>
          )}
        </Section>
      </div>
    </main>
  )
}
