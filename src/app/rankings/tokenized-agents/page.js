import RankingShell from '@/components/rankings/RankingShell'
import RankingList from '@/components/rankings/RankingList'
import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'
import { datedMarketRows, newestReading, shortUsd } from '@/lib/market-figures'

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
    images: [{ url: 'https://agentcrush.xyz/og/rankings-tokenized-agents.png', width: 1200, height: 630 }],
    type: 'website',
  },
  twitter: { card: 'summary_large_image', title: 'Tokenized Agent Rankings · AgentCrush', images: ['https://agentcrush.xyz/og/rankings-tokenized-agents.png'] },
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
  { name: 'Social Visibility', weight: 15, status: 'planned', note: 'Not measured yet, so it adds nothing for any agent.' },
]

const longDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const percent = (n) => (n === null || n === undefined ? null : `${n > 0 ? '+' : ''}${Number(n).toFixed(1)}%`)

async function fetchData() {
  const supabase = supabaseAnon()
  const { data, error } = await supabase
    .from('agent_score_tokenized_v1')
    .select('agent_id, handle, display_name, virtuals_id, virtuals_name, virtuals_ticker, market_cap_usd, liquidity_usd, volume_24h_usd, tvl_usd, holders, top10_holder_pct, price_change_pct_24h, market_cap_score, liquidity_volume_score, holders_basket_score, price_momentum_score, tvl_score, social_score, tokenized_score, rank_in_tokenized, signals_available_count, evidence_ready_for_public_rank, methodology_version, primary_category, secondary_categories')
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

  const listed = await datedMarketRows(rows.filter((r) => r.evidence_ready_for_public_rank).sort((a, b) => (a.rank_in_tokenized ?? 1e9) - (b.rank_in_tokenized ?? 1e9)))
  const readAt = newestReading(listed)
  const listRows = listed.map((r) => ({
    handle: r.handle, name: r.display_name || r.virtuals_name, avatar: null, rank: r.rank_in_tokenized, score: r.tokenized_score, delta: r.weekly_delta || 0,
    // A token that left the list keeps its last figures, so it gets its own date.
    note: readAt && r.figures_read_at && Date.parse(readAt) - Date.parse(r.figures_read_at) > 2 * 86400000 ? `Figures from ${longDay(r.figures_read_at)}` : null,
    signals: { mc: shortUsd(r.market_cap_usd), liq: shortUsd(r.liquidity_usd), vol: shortUsd(r.volume_24h_usd), hold: r.holders, mom: percent(r.price_change_pct_24h) },
  }))
  return (
    <RankingShell
      active="/rankings/tokenized-agents"
      title="Tokenized agents"
      intro="Agents with an on-chain token, ranked on market data rather than marketing."
      signalsNote="Signals: market value, liquidity and trading volume, how widely the token is held, value locked, and price momentum. A rank is not investment advice."
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <RankingList rows={listRows} signals={[{ key: 'mc', label: 'Market value' }, { key: 'liq', label: 'Liquidity' }, { key: 'vol', label: 'Traded, 24 h' }, { key: 'hold', label: 'Holders' }, { key: 'mom', label: 'Price, 24 h' }]} initialQuery={''}
        note={`Market figures in US dollars, from Virtuals Protocol${readAt ? `, read on ${longDay(readAt)}` : ''}. The score goes from 0 to 100.`} />
    </RankingShell>
  )
}
