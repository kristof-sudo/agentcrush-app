import { MODEL_FAMILY_DATA_NOTE } from '@/lib/modelFamilyData'
import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'
import { getMovementReason, formatRelativeTime } from '@/lib/why-moving'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'AI Agent Rankings — 5 Category Rankings · AgentCrush',
  description: 'Developer, model family, tokenized, service and MCP server rankings, all ranked on measured evidence. AgentCrush is the background check for AI agents.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings' },
  openGraph: {
    title: 'AI Agent Rankings · AgentCrush',
    description: '5 category rankings: Developer · Model Families · Tokenized · Service · MCP Servers. Evidence-ranked, open methodology.',
    url: 'https://agentcrush.xyz/rankings',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/api/og?title=AI%20Agent%20Rankings&kicker=5%20CATEGORY%20RANKINGS&subtitle=Developer%20-%20Model%20Families%20-%20Tokenized%20-%20Service%20-%20MCP%20Servers', width: 1200, height: 630 }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AI Agent Rankings · AgentCrush',
    description: '5 category rankings: Developer · Model Families · Tokenized · Service · MCP Servers.',
    images: ['https://agentcrush.xyz/api/og?title=AI%20Agent%20Rankings&kicker=5%20CATEGORY%20RANKINGS&subtitle=Developer%20-%20Model%20Families%20-%20Tokenized%20-%20Service%20-%20MCP%20Servers'],
  },
}

// ── Helpers ────────────────────────────────────────────────────────────────

function toPublicImageUrl(path) {
  if (!path) return null
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  return base ? `${base}/storage/v1/object/public/${path}` : null
}

// ── Category config ────────────────────────────────────────────────────────

const CATEGORIES = [
  {
    id: 'developer',
    label: 'Developer',
    href: '/rankings/developer',
    methodology: 'v2.d-measured-only',
    color: '#00d4ff',
    colorDim: 'rgba(0,212,255,0.08)',
    colorBorder: 'rgba(0,212,255,0.25)',
    signals: [
      { key: 'github_score',        label: 'GitHub',    color: '#00d4ff' },
      { key: 'package_usage_score', label: 'Packages',  color: '#a78bfa' },
      { key: 'dependency_score',    label: 'Used by',   color: '#e91e80' },
    ],
    scoreKey: 'score_v2_c_public_candidate',
    rankKey:  'rank_v2_c_public',
    description: 'Open-source agents and frameworks, ranked on GitHub activity, package downloads and how many projects depend on them.',
  },
  {
    id: 'model-families',
    label: 'Model families',
    href: '/rankings/model-families',
    methodology: 'v1.4-with-deployment',
    color: '#a78bfa',
    colorDim: 'rgba(167,139,250,0.08)',
    colorBorder: 'rgba(167,139,250,0.25)',
    signals: [
      { key: 'hf_score',          label: 'HuggingFace', color: '#a78bfa' },
      { key: 'lmarena_score',     label: 'LMArena',     color: '#00d4ff' },
      { key: 'deployment_score',  label: 'Deployment',  color: '#e91e80' },
    ],
    scoreKey: 'model_family_score',
    rankKey:  'rank_in_model_family',
    description: `The model families agents run on, ranked on Hugging Face adoption, LMArena results and deployment. ${MODEL_FAMILY_DATA_NOTE}`,
  },
  {
    id: 'tokenized',
    label: 'Tokenized',
    href: '/rankings/tokenized-agents',
    methodology: 'v1.1-tokenized-tvl',
    color: '#39ff14',
    colorDim: 'rgba(57,255,20,0.06)',
    colorBorder: 'rgba(57,255,20,0.2)',
    signals: [
      { key: 'market_cap_score',         label: 'Market Cap', color: '#39ff14' },
      { key: 'liquidity_volume_score',   label: 'Liquidity',  color: '#00d4ff' },
      { key: 'holders_basket_score',     label: 'Holders',    color: '#a78bfa' },
    ],
    scoreKey: 'tokenized_score',
    rankKey:  'rank_in_tokenized',
    description: 'Agents with an on-chain token, ranked on market value, liquidity and how widely the token is held.',
  },
  {
    id: 'service',
    label: 'Service',
    href: '/rankings/service-agents',
    methodology: 'v1.1-service-forks',
    color: '#f0a500',
    colorDim: 'rgba(240,165,0,0.06)',
    colorBorder: 'rgba(240,165,0,0.2)',
    signals: [
      { key: 'adoption_score',        label: 'Adoption', color: '#f0a500' },
      { key: 'source_quality_score',  label: 'Quality',  color: '#a78bfa' },
      { key: 'activity_score',        label: 'Activity', color: '#39ff14' },
    ],
    scoreKey: 'service_score',
    rankKey:  'rank_in_service',
    description: 'Agents you can call over A2A, Agentverse or ERC-8004, ranked on adoption, quality and activity.',
  },
]

// ── Row + tile (Unslop pass 2026-12-11) ────────────────────────────────────

function HubAgentRow({ agent, rank, scoreKey }) {
  const avatarUrl = toPublicImageUrl(agent.custom_background_url || agent.avatar_url)
  const displayName = agent.display_name || agent.handle || '?'
  const score = Math.round(agent[scoreKey] ?? 0)
  const delta = agent.weekly_delta || 0
  return (
    <Link href={`/agent/${encodeURIComponent(agent.handle)}`}
      className="grid grid-cols-[24px_28px_1fr_auto] items-center gap-3 px-5 py-3 transition-colors hover:bg-white/[0.03]">
      <span className="text-right font-mono text-[13px] tabular-nums text-[#7a8296]">{rank}</span>
      <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-md bg-[#1a1e28] text-[12px] text-[#a3a9b8]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : displayName[0].toUpperCase()}
      </span>
      <span className="min-w-0 truncate text-[15px] text-[#eef0f5]">{displayName}</span>
      <span className="flex items-baseline gap-2">
        {delta !== 0 && <span className="font-mono text-[12px] tabular-nums" style={{ color: delta > 0 ? '#4cc38a' : '#e5484d' }}>{delta > 0 ? '+' : ''}{delta}</span>}
        <span className="w-8 text-right font-mono text-[14px] tabular-nums text-[#eef0f5]">{score}</span>
      </span>
    </Link>
  )
}

function CategoryTile({ cat, rows }) {
  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141c]">
      <div className="px-5 pb-3 pt-5">
        <h2 className="text-[17px] font-medium text-[#eef0f5]">{cat.label}</h2>
        <p className="mt-1 text-[14px] leading-relaxed text-[#7a8296]">{cat.description}</p>
      </div>
      <div className="flex-1 divide-y divide-white/[0.05] border-t border-white/[0.06]">
        {rows.length === 0
          ? <div className="px-5 py-4 text-[14px] text-[#7a8296]">Updating</div>
          : rows.map((agent, i) => <HubAgentRow key={agent.handle} agent={agent} rank={i + 1} scoreKey={cat.scoreKey} />)}
      </div>
      <Link href={cat.href} className="border-t border-white/[0.06] px-5 py-3 text-[14px] text-[#a3a9b8] transition-colors hover:text-[#eef0f5]">
        Full {cat.label.toLowerCase()} ranking
      </Link>
    </section>
  )
}

const MORE = [
  { href: '/rankings/mcp-servers', title: 'MCP servers', d: 'Model Context Protocol servers ranked by tools, adoption and registry presence, including the official ones.' },
  { href: '/rankings/x402-merchants', title: 'x402 merchants', d: 'Machine-payable endpoints ranked by what agents actually pay for: paid calls and paying wallets over 30 days.' },
  { href: '/rankings/agent-payments-stack', title: 'Agent payments stack', d: 'Who covers which layer of agent payments, from settlement and wallets to protocols and apps.' },
]

// ── Page ───────────────────────────────────────────────────────────────────

export default async function RankingsHub() {
  const supabase = supabaseAnon()

  // Fetch top 5 evidence-ranked from each category view + counts
  const [
    { data: devRows },
    { data: mfRows },
    { data: tokRows },
    { data: svcRows },
    { count: devCount },
    { count: mfCount },
    { count: tokCount },
    { count: svcCount },
    { data: biggestMovers },
  ] = await Promise.all([
    supabase.from('agent_score_v2_top50_public_candidate')
      .select('handle, display_name, rank_v2_c_public, score_v2_c_public_candidate, github_score, package_usage_score, dependency_score')
      .eq('evidence_ready_for_public_rank', true)
      .order('rank_v2_c_public', { ascending: true })
      .limit(5),

    supabase.from('agent_score_model_family_v1')
      .select('agent_id, handle, display_name, model_family_score, rank_in_model_family, hf_score, lmarena_score, deployment_score')
      .eq('evidence_ready_for_public_rank', true)
      .order('rank_in_model_family', { ascending: true })
      .limit(5),

    supabase.from('agent_score_tokenized_v1')
      .select('agent_id, handle, display_name, tokenized_score, rank_in_tokenized, market_cap_score, liquidity_volume_score, holders_basket_score')
      .eq('evidence_ready_for_public_rank', true)
      .order('rank_in_tokenized', { ascending: true })
      .limit(5),

    supabase.from('agent_score_service_v1')
      .select('agent_id, handle, display_name, service_score, rank_in_service, adoption_score, source_quality_score, activity_score')
      .eq('evidence_ready_for_public_rank', true)
      .order('rank_in_service', { ascending: true })
      .limit(5),

    supabase.from('agent_score_v2_top50_public_candidate')
      .select('handle', { count: 'exact', head: true })
      .eq('evidence_ready_for_public_rank', true),

    supabase.from('agent_score_model_family_v1')
      .select('agent_id', { count: 'exact', head: true })
      .eq('evidence_ready_for_public_rank', true),

    supabase.from('agent_score_tokenized_v1')
      .select('agent_id', { count: 'exact', head: true })
      .eq('evidence_ready_for_public_rank', true),

    supabase.from('agent_score_service_v1')
      .select('agent_id', { count: 'exact', head: true })
      .eq('evidence_ready_for_public_rank', true),

    supabase.from('agents')
      .select('id, handle, display_name, avatar_url, custom_background_url, weekly_delta, archetype')
      .gt('weekly_delta', 0)
      .order('weekly_delta', { ascending: false })
      .limit(8),
  ])

  // Enrich the 4 category view rows with avatar/delta from agents table
  const allHandles = [
    ...(devRows || []).map(r => r.handle),
    ...(mfRows || []).map(r => r.handle),
    ...(tokRows || []).map(r => r.handle),
    ...(svcRows || []).map(r => r.handle),
  ].filter(Boolean)

  const { data: agentsData } = allHandles.length > 0
    ? await supabase.from('agents')
        .select('id, handle, display_name, avatar_url, custom_background_url, weekly_delta, archetype')
        .in('handle', allHandles)
    : { data: [] }

  const byHandle = {}
  for (const a of agentsData || []) byHandle[a.handle] = a

  function enrichRows(rows, scoreKey, rankKey) {
    return (rows || []).map(row => ({
      ...row,
      ...(byHandle[row.handle] || {}),
      [scoreKey]: row[scoreKey],
      [rankKey]: row[rankKey],
    }))
  }

  const devEnriched  = enrichRows(devRows,  'score_v2_c_public_candidate', 'rank_v2_c_public')
  const mfEnriched   = enrichRows(mfRows,   'model_family_score', 'rank_in_model_family')
  const tokEnriched  = enrichRows(tokRows,  'tokenized_score', 'rank_in_tokenized')
  const svcEnriched  = enrichRows(svcRows,  'service_score', 'rank_in_service')

  const categoryData = [
    { cat: CATEGORIES[0], rows: devEnriched },
    { cat: CATEGORIES[1], rows: mfEnriched },
    { cat: CATEGORIES[2], rows: tokEnriched },
    { cat: CATEGORIES[3], rows: svcEnriched },
  ]


  return (
    <main className="bg-[#0b0d14]">
      <div className="mx-auto max-w-7xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
        <header className="max-w-3xl">
          <div className="text-[13px] text-[#7a8296]">Rankings</div>
          <h1 className="mt-2 text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
            Ranked on evidence, not hype
          </h1>
          <p className="mt-4 text-[17px] leading-relaxed text-[#a3a9b8]">
            Agents are ranked inside their own category, on signals we measure every day: usage, payments, code and activity. Nobody can pay to rank higher.{' '}
            <Link href="/methodology" className="text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60">How we score</Link>
          </p>
        </header>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2">
          {categoryData.map(({ cat, rows }) => <CategoryTile key={cat.id} cat={cat} rows={rows} />)}
        </div>

        <section className="mt-16 border-t border-white/[0.06] pt-10">
          <h2 className="text-[17px] font-medium text-[#eef0f5]">More rankings</h2>
          <div className="mt-6 grid gap-8 md:grid-cols-3">
            {MORE.map((m) => (
              <Link key={m.href} href={m.href} className="group block">
                <div className="text-[16px] text-[#eef0f5] underline decoration-white/20 underline-offset-4 group-hover:decoration-white/60">{m.title}</div>
                <p className="mt-2 text-[14px] leading-relaxed text-[#7a8296]">{m.d}</p>
              </Link>
            ))}
          </div>
        </section>

        {(biggestMovers || []).length > 0 && (
          <section className="mt-16 border-t border-white/[0.06] pt-10">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[17px] font-medium text-[#eef0f5]">Biggest movers this week</h2>
              <Link href="/changes" className="text-[13px] text-[#7a8296] hover:text-[#a3a9b8]">All daily changes</Link>
            </div>
            <div className="mt-5 grid gap-x-8 sm:grid-cols-2">
              {(biggestMovers || []).map((agent) => (
                <Link key={agent.id} href={`/agent/${encodeURIComponent(agent.handle)}`}
                  className="flex items-center justify-between gap-3 border-b border-white/[0.05] py-3 text-[15px] transition-colors hover:text-white">
                  <span className="min-w-0 truncate text-[#eef0f5]">{agent.display_name || agent.handle}</span>
                  <span className="font-mono text-[13px] tabular-nums text-[#4cc38a]">+{agent.weekly_delta}</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
