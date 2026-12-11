import RankingShell from '@/components/rankings/RankingShell'
import RankingList from '@/components/rankings/RankingList'
import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Tokenized Agent Rankings · AgentCrush',
  description:
    'Ranking of tokenized AI agents by economic signals — market cap, liquidity, holder distribution, TVL, cross-protocol presence. Honeypot-aware methodology v1.1.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings/tokenized-agents' },
  openGraph: {
    title: 'Tokenized Agent Rankings · AgentCrush',
    description: 'Tokenized AI agents ranked by economic signals — market cap, liquidity, holders, cross-protocol presence.',
    url: 'https://agentcrush.xyz/rankings/tokenized-agents',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/api/og?title=Tokenized%20Agent%20Rankings&kicker=TOKENIZED&subtitle=Market%20cap%2C%20liquidity%2C%20holders%2C%20TVL%20-%20honeypot-aware', width: 1200, height: 630 }],
    type: 'website',
  },
  twitter: { card: 'summary_large_image', title: 'Tokenized Agent Rankings · AgentCrush', images: ['https://agentcrush.xyz/api/og?title=Tokenized%20Agent%20Rankings&kicker=TOKENIZED&subtitle=Market%20cap%2C%20liquidity%2C%20holders%2C%20TVL%20-%20honeypot-aware'] },
}

const CAT_COLOR = '#39ff14'
const CAT_COLOR_RGBA = 'rgba(57,255,20,'
const OTHER_CATS = [
  { href: '/rankings/developer',       label: 'Developer',       color: '#00d4ff' },
  { href: '/rankings/model-families',  label: 'Model Families',  color: '#a78bfa' },
  { href: '/rankings/service-agents',  label: 'Service',         color: '#f0a500' },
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
    live:      { label: 'LIVE',     cls: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
    'live-v0': { label: 'LIVE v0',  cls: 'border-violet-400/40 bg-violet-400/10 text-violet-300' },
    next:      { label: 'NEXT',     cls: 'border-amber-400/40 bg-amber-400/10 text-amber-300' },
    planned:   { label: 'PLANNED',  cls: 'border-white/15 bg-white/[0.04] text-white/40' },
  }
  const m = map[status] || map.planned
  return <span className={`text-[10px] font-mono font-bold tracking-wider rounded px-1.5 py-0.5 border ${m.cls}`}>{m.label}</span>
}

const SIGNAL_SOURCES = [
  { name: 'Market Cap',        weight: 25, status: 'live',    note: 'USD market cap, log-scaled. Primary economic signal.' },
  { name: 'Liquidity + Vol',   weight: 20, status: 'live',    note: 'On-chain liquidity (65%) + 24h volume (35%). Anti-honeypot weighting.' },
  { name: 'Holders',           weight: 15, status: 'live',    note: 'Holder count (55%) + inverse top-10 concentration (45%).' },
  { name: 'Price Momentum',    weight: 10, status: 'live',    note: 'Capped at ±50%. Extreme volatility treated neutral.' },
  { name: 'TVL',               weight: 15, status: 'live',    note: 'Total value locked — capital commitment beyond market cap.' },
  { name: 'Social Visibility', weight: 15, status: 'live-v0', note: 'v1.1: binary curated flag. v1.2 integrates X + Farcaster.' },
]

function formatUsd(n) {
  if (n == null) return '—'
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`
  return `$${n.toFixed(0)}`
}

async function fetchData() {
  const supabase = supabaseAnon()
  const { data, error } = await supabase
    .from('agent_score_tokenized_v1')
    .select('agent_id, handle, display_name, virtuals_name, virtuals_ticker, market_cap_usd, liquidity_usd, volume_24h_usd, tvl_usd, holders, top10_holder_pct, market_cap_score, liquidity_volume_score, holders_basket_score, price_momentum_score, tvl_score, social_score, tokenized_score, rank_in_tokenized, signals_available_count, evidence_ready_for_public_rank, methodology_version, primary_category, secondary_categories')
    .order('rank_in_tokenized', { ascending: true })
  if (error) {
    const { data: agents } = await supabase
      .from('agents').select('id, handle, display_name, primary_category, secondary_categories')
      .or('primary_category.eq.tokenized,secondary_categories.cs.{tokenized}')
    return {
      rows: (agents || []).map(a => ({
        agent_id: a.id, handle: a.handle, display_name: a.display_name,
        virtuals_name: null, virtuals_ticker: null,
        market_cap_usd: null, liquidity_usd: null, volume_24h_usd: null, holders: null, top10_holder_pct: null,
        market_cap_score: null, liquidity_volume_score: null, holders_basket_score: null,
        price_momentum_score: null, tvl_score: null, social_score: null,
        tokenized_score: 0, rank_in_tokenized: 0,
        signals_available_count: 0, evidence_ready_for_public_rank: false,
        methodology_version: 'v1.1-tokenized-tvl',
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
  const name = (leader.virtuals_name || leader.display_name || leader.handle)
  const ticker = leader.virtuals_ticker ? ` ($${leader.virtuals_ticker})` : ''
  sentences.push(`${name}${ticker} leads tokenized agents with a composite score of ${leader.tokenized_score}.`)
  const delta = leader.weekly_delta || 0
  if (delta > 0) sentences.push(`Up +${delta} positions this week.`)
  const gainer = rows.filter(r => (r.weekly_delta || 0) > 0 && r.handle !== leader.handle)
    .sort((a, b) => (b.weekly_delta || 0) - (a.weekly_delta || 0))[0]
  if (gainer) {
    const gName = gainer.virtuals_name || gainer.display_name || gainer.handle
    sentences.push(`${gName} climbed +${gainer.weekly_delta} to #${gainer.rank_in_tokenized}.`)
  }
  return sentences.join(' ') || null
}

export default async function TokenizedRankingsPage() {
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
    name: 'AgentCrush Tokenized Agent Rankings',
    description: 'Tokenized AI agents ranked economics-first: market cap, liquidity, holders, TVL, momentum, social. v1.1.',
    url: 'https://agentcrush.xyz/rankings/tokenized-agents',
    numberOfItems: evidenceReadyCount,
    isPartOf: { '@type': 'Dataset', '@id': 'https://agentcrush.xyz/methodology', name: 'AgentCrush Evidence-Ranked Index', license: 'https://agentcrush.xyz/terms', isAccessibleForFree: true },
    itemListElement: rows.filter(r => r.evidence_ready_for_public_rank).slice(0, 50).map(r => ({
      '@type': 'ListItem', position: r.rank_in_tokenized,
      item: { '@type': 'SoftwareApplication', name: r.display_name || r.handle, url: `https://agentcrush.xyz/agent/${encodeURIComponent(r.handle)}`, applicationCategory: 'Tokenized AI Agent' },
    })),
  }

  const listRows = rows.filter((r) => r.evidence_ready_for_public_rank).sort((a, b) => (a.rank_in_tokenized ?? 1e9) - (b.rank_in_tokenized ?? 1e9)).map((r) => ({ handle: r.handle, name: r.display_name || r.virtuals_name, avatar: null, rank: r.rank_in_tokenized, score: r.tokenized_score, delta: r.weekly_delta || 0, signals: { mc: r.market_cap_score, liq: r.liquidity_volume_score, hold: r.holders_basket_score, mom: r.price_momentum_score } }))
  return (
    <RankingShell
      active="/rankings/tokenized-agents"
      title="Tokenized agents"
      intro="Agents with an on-chain token, ranked on market data rather than marketing."
      signalsNote="Signals: market value, liquidity and trading volume, how widely the token is held, and price momentum. A rank is not investment advice."
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <RankingList rows={listRows} signals={[{ key: 'mc', label: 'Market value' }, { key: 'liq', label: 'Liquidity' }, { key: 'hold', label: 'Holders' }, { key: 'mom', label: 'Momentum' }]} initialQuery={''} />
    </RankingShell>
  )
}
