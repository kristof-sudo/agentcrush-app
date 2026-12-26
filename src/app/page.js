import Container from '@/components/ui/Container'
import { createClient } from '@supabase/supabase-js'
import Link from 'next/link'
import Image from 'next/image'
import GhostCheck from '@/components/GhostCheck'
import { latestAnchor } from '@/lib/anchorProof'
import { activityOf, recordedActivity, summarizeActivity, ACTIVITY_COLUMNS } from '@/lib/activity'
import { comparableRows } from '@/lib/scoringRules'

// Homepage design: "unslop" pass (2026-12-11). Ink ramp, one accent (#e91e80), serif display headlines,
// one rich moment per screen (archive scene + a real check result). Method: unslop by Damir Sokolovsky
// (@heydamir), CC BY 4.0.

const SHOWCASE_HANDLE = 'crewai'

const CATEGORIES = [
  { id: 'developer', label: 'Developer agents', href: '/rankings/developer', scoreKey: 'score_v2_c_public_candidate', rankKey: 'rank_v2_c_public' },
  { id: 'model-families', label: 'Model families', href: '/rankings/model-families', scoreKey: 'model_family_score', rankKey: 'rank_in_model_family' },
  { id: 'tokenized', label: 'Tokenized agents', href: '/rankings/tokenized-agents', scoreKey: 'tokenized_score', rankKey: 'rank_in_tokenized' },
  { id: 'service', label: 'Service agents', href: '/rankings/service-agents', scoreKey: 'service_score', rankKey: 'rank_in_service' },
]

function fmtDay(iso) {
  if (!iso) return ''
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export const metadata = {
  title: 'AgentCrush — The background check for AI agents',
  description: 'AgentCrush is the background check for AI agents. Before your assistant hires or pays another agent, check whether it can do the job, is still active and is reliable. Independent and evidence-ranked across x402, ERC-8004, MCP, A2A and open source.',
  openGraph: {
    title: 'AgentCrush — The background check for AI agents',
    description: 'Independent. Cross-protocol. Open methodology. Machine-callable from your code or your agent.',
    url: 'https://agentcrush.xyz',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/api/og?title=The%20background%20check%20for%20AI%20agents&kicker=AGENTCRUSH&subtitle=Independent.%20Cross-protocol.%20Open%20methodology.', width: 1200, height: 630, alt: 'AgentCrush — The background check for AI agents' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush — The background check for AI agents',
    description: 'Independent. Cross-protocol. Open methodology. Machine-callable from your code or your agent.',
    images: ['https://agentcrush.xyz/api/og?title=The%20background%20check%20for%20AI%20agents&kicker=AGENTCRUSH&subtitle=Independent.%20Cross-protocol.%20Open%20methodology.'],
  },
  other: {
    'fc:miniapp': JSON.stringify({
      version: '1',
      imageUrl: 'https://agentcrush.xyz/og-default.png',
      button: {
        title: 'Open AgentCrush',
        action: {
          type: 'launch_miniapp',
          name: 'AgentCrush',
          url: 'https://agentcrush.xyz',
          splashImageUrl: 'https://agentcrush.xyz/agentcrush-logo.png',
          splashBackgroundColor: '#08080f',
        },
      },
    }),
    'fc:frame': JSON.stringify({
      version: '1',
      imageUrl: 'https://agentcrush.xyz/og-default.png',
      button: {
        title: 'Open AgentCrush',
        action: {
          type: 'launch_frame',
          name: 'AgentCrush',
          url: 'https://agentcrush.xyz',
          splashImageUrl: 'https://agentcrush.xyz/agentcrush-logo.png',
          splashBackgroundColor: '#08080f',
        },
      },
    }),
  },
}

export const dynamic = 'force-dynamic'

// ── JSON-LD (updated in Phase 1) ───────────────────────────────────────────

function HomepageJsonLd({ evidenceRankedCount }) {
  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': 'https://agentcrush.xyz#org',
      name: 'AgentCrush',
      alternateName: ['Agent Crush', 'agentcrush.xyz'],
      url: 'https://agentcrush.xyz',
      logo: 'https://agentcrush.xyz/agentcrush-logo.png',
      description: 'AgentCrush is the background check for AI agents: an independent, cross-protocol index tracking AI agents across HuggingFace, LMArena, GitHub, on-chain registries (ERC-8004), tokenized agent protocols (Virtuals), service registries (Agentverse / A2A), and machine-payable endpoints (x402 / CDP Bazaar). Open methodology, machine-callable API. Distinct from "Crush" (Charmbracelet\'s terminal AI coding assistant) and from "Agent Rush" (unrelated service).',
      slogan: 'The background check for AI agents.',
      sameAs: ['https://x.com/agentcrush_xyz', 'https://warpcast.com/agentcrush'],
      contactPoint: { '@type': 'ContactPoint', email: 'contact@agentcrush.xyz', contactType: 'customer service' },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      '@id': 'https://agentcrush.xyz#site',
      url: 'https://agentcrush.xyz',
      name: 'AgentCrush',
      description: `Evidence-ranked index of AI agents across 5 category methodologies (model families, tokenized, service, developer). Live MCP server + free JSON endpoints for LLM retrieval.`,
      publisher: { '@id': 'https://agentcrush.xyz#org' },
      potentialAction: {
        '@type': 'SearchAction',
        target: 'https://agentcrush.xyz/rankings?q={search_term_string}',
        'query-input': 'required name=search_term_string',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Dataset',
      '@id': 'https://agentcrush.xyz/methodology',
      name: 'AgentCrush Evidence-Ranked Index',
      description: 'Multi-signal AI agent reputation index. 5 category methodologies with documented weights, formulas, evidence-ready rules, and limitations.',
      url: 'https://agentcrush.xyz/methodology',
      creator: { '@id': 'https://agentcrush.xyz#org' },
      keywords: ['AI agents', 'agent economy', 'agent ranking', 'multi-signal scoring', 'MCP', 'x402', 'ERC-8004'],
      isAccessibleForFree: true,
      license: 'https://agentcrush.xyz/terms',
      distribution: [
        { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: 'https://agentcrush.xyz/api/agent-economy/llm-summary' },
        { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: 'https://agentcrush.xyz/.well-known/mcp.json' },
      ],
    },
  ]
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schemas) }} />
}

// ── Page ───────────────────────────────────────────────────────────────────

const serif = { fontFamily: "var(--font-newsreader), Georgia, serif" }

function SectionTitle({ kicker, title, children }) {
  return (
    <div className="mb-8 max-w-3xl">
      {kicker && <div className="mb-3 text-[13px] text-[#7a8296]">{kicker}</div>}
      <h2 className="text-[30px] leading-[1.15] sm:text-[40px] text-[#eef0f5]" style={{ ...serif, letterSpacing: '-0.02em' }}>{title}</h2>
      {children && <p className="mt-4 text-[16px] leading-relaxed text-[#a3a9b8]">{children}</p>}
    </div>
  )
}

function Seal({ anchor }) {
  if (!anchor?.snapshot_date) return null
  const tx = anchor.tx_hash
  const label = `Locked on Base · ${fmtDay(anchor.snapshot_date)}`
  return tx ? (
    <a href={`https://basescan.org/tx/${tx}`} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-2 font-mono text-[12px] text-[#a3a9b8] hover:text-[#eef0f5] transition-colors">
      <LockIcon />{label}<span className="text-[#7a8296]">{tx.slice(0, 6)}…{tx.slice(-4)}</span>
    </a>
  ) : (
    <span className="inline-flex items-center gap-2 font-mono text-[12px] text-[#a3a9b8]"><LockIcon />{label}</span>
  )
}

function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

/** The hero's product moment: a real check result with the agent's daily record (one cell per day). */
function CheckPreview({ showcase, anchor }) {
  if (!showcase) return null
  const { name, handle, rank, history } = showcase
  const days = history.length
  const { observed: observedDays, active: activeDays, pct: activePct } = summarizeActivity(history)
  const { active, last_signal_at: lastSignalAt } = showcase.activity
  const scored = comparableRows(history)
  const ranks = scored.map(h => h.rank).filter(r => r != null)
  const best = ranks.length ? Math.min(...ranks) : null
  const worst = ranks.length ? Math.max(...ranks) : null
  const verdict = active === false ? 'No-go' : active && (activePct === null || activePct >= 80) ? 'Go' : 'Caution'
  const rows = [
    { q: 'Can it do the job?', a: rank ? `Ranked #${rank} on evidence` : 'Tracked' },
    { q: 'Is it still active?', a: active ? `Yes, last seen active ${lastSignalAt.slice(0, 10)}` : active === false ? `No, last seen active ${lastSignalAt.slice(0, 10)}` : 'Unknown' },
    { q: 'Is it reliable?', a: best == null ? 'Not enough history yet' : best === worst ? `Held #${best} for the last ${scored.length} days` : `Ranked #${best}–#${worst} over the last ${scored.length} days` },
  ]
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#11141c]/95 shadow-[0_24px_64px_rgba(0,0,0,0.5)] backdrop-blur">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="min-w-0">
          <div className="text-[12px] text-[#7a8296]">Check result</div>
          <div className="truncate text-[17px] font-medium text-[#eef0f5]">{name}</div>
        </div>
        <div className={`rounded-md px-3 py-1.5 text-[14px] font-medium ${verdict === 'Go' ? 'bg-[#4cc38a]/12 text-[#4cc38a]' : verdict === 'Caution' ? 'bg-[#d4a24c]/12 text-[#d4a24c]' : 'bg-[#e5484d]/12 text-[#e5484d]'}`}>
          {verdict}
        </div>
      </div>
      <dl className="divide-y divide-white/[0.06]">
        {rows.map(r => (
          <div key={r.q} className="grid grid-cols-1 gap-1 px-5 py-3 sm:grid-cols-[180px_1fr] sm:gap-4">
            <dt className="text-[14px] text-[#7a8296]">{r.q}</dt>
            <dd className="text-[14px] text-[#eef0f5]">{r.a}</dd>
          </div>
        ))}
      </dl>
      <div className="border-t border-white/[0.06] px-5 py-4">
        <div className="mb-2 flex items-center justify-between text-[12px] text-[#7a8296]">
          <span>Daily record, last {days} days</span>
          {activePct !== null && <span className="font-mono tabular-nums">{activePct}% active</span>}
        </div>
        <div className="flex gap-[3px]" aria-label={`Active on ${activeDays} of ${observedDays} days with an activity reading`}>
          {history.map(h => (
            <span key={h.snapshot_date} title={h.snapshot_date}
              className={`h-6 flex-1 rounded-[2px] ${recordedActivity(h) ? 'bg-[#4cc38a]/70' : 'bg-white/[0.08]'}`} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3">
        <Seal anchor={anchor} />
        <Link href={`/agent/${encodeURIComponent(handle)}`} className="text-[13px] text-[#a3a9b8] hover:text-[#eef0f5] transition-colors">Full report →</Link>
      </div>
    </div>
  )
}

export default async function Home() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { global: { fetch: (url, opts = {}) => fetch(url, { ...opts, cache: 'no-store' }) } }
  )
  // Service-role client (server-only) for RLS-protected reads: agent_snapshots (fixed columns, read-only).
  const supabaseService = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { global: { fetch: (url, opts = {}) => fetch(url, { ...opts, cache: 'no-store' }) } }
  )

  const [
    { count: agentCount },
    { count: erDeveloper },
    { data: devRows },
    { data: mfRows },
    { data: tokRows },
    { data: svcRows },
    { data: showcaseAgent },
  ] = await Promise.all([
    supabase.from('agents').select('id', { count: 'exact', head: true }),
    supabase.from('agent_score_v2_top50_public_candidate').select('handle', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true),
    supabase.from('agent_score_v2_top50_public_candidate').select('handle, display_name, score_v2_c_public_candidate, rank_v2_c_public')
      .eq('evidence_ready_for_public_rank', true).order('rank_v2_c_public', { ascending: true }).limit(3),
    supabase.from('agent_score_model_family_v1').select('handle, display_name, model_family_score, rank_in_model_family')
      .eq('evidence_ready_for_public_rank', true).order('rank_in_model_family', { ascending: true }).limit(3),
    supabase.from('agent_score_tokenized_v1').select('handle, display_name, tokenized_score, rank_in_tokenized')
      .eq('evidence_ready_for_public_rank', true).order('rank_in_tokenized', { ascending: true }).limit(3),
    supabase.from('agent_score_service_v1').select('handle, display_name, service_score, rank_in_service')
      .eq('evidence_ready_for_public_rank', true).order('rank_in_service', { ascending: true }).limit(3),
    supabase.from('agents').select(`id, handle, display_name, ${ACTIVITY_COLUMNS}`).ilike('handle', SHOWCASE_HANDLE).maybeSingle(),
  ])

  let ghost = null
  try {
    const { data } = await supabase.from('ghost_index_daily').select('liveness_score').order('snapshot_date', { ascending: false }).limit(1).maybeSingle()
    ghost = data
  } catch { /* chip hides */ }

  const [erModelFamilies, erTokenized, erService] = await Promise.all([
    supabase.from('agent_score_model_family_v1').select('agent_id', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true).then(({ count, error }) => error ? 0 : (count || 0)),
    supabase.from('agent_score_tokenized_v1').select('agent_id', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true).then(({ count, error }) => error ? 0 : (count || 0)),
    supabase.from('agent_score_service_v1').select('agent_id', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true).then(({ count, error }) => error ? 0 : (count || 0)),
  ])
  const evidenceRankedCount = (erDeveloper ?? 0) + erModelFamilies + erTokenized + erService

  // Showcase: one real agent's last 60 days + today's on-chain anchor.
  let showcase = null
  let anchor = null
  try {
    anchor = await latestAnchor(supabaseService)
    if (showcaseAgent?.id) {
      const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10)
      const { data: hist } = await supabaseService.from('agent_snapshots')
        .select('snapshot_date, rank, is_alive, activity_rule, activity_rebuilt').eq('agent_id', showcaseAgent.id)
        .gt('snapshot_date', since).order('snapshot_date', { ascending: true }).limit(100)
      if (hist?.length) {
        showcase = {
          name: showcaseAgent.display_name || showcaseAgent.handle,
          handle: showcaseAgent.handle,
          rank: hist[hist.length - 1]?.rank ?? null,
          activity: activityOf(showcaseAgent),
          history: hist,
        }
      }
    }
  } catch { /* preview hides */ }

  const catRows = [
    { cat: CATEGORIES[0], rows: devRows || [] },
    { cat: CATEGORIES[1], rows: mfRows || [] },
    { cat: CATEGORIES[2], rows: tokRows || [] },
    { cat: CATEGORIES[3], rows: svcRows || [] },
  ]
  const alivePct = ghost?.liveness_score != null ? Number(ghost.liveness_score) : null

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0b0d14] text-[#eef0f5]">
      <HomepageJsonLd evidenceRankedCount={evidenceRankedCount} />

      {/* ── Hero: archive scene, headline on the calm side, a real check result rising from the bottom ── */}
      <section className="relative">
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <Image src="/home/archive-hero.webp" alt="" fill priority sizes="100vw"
            className="object-cover object-[70%_center] opacity-90" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0b0d14] via-[#0b0d14]/80 to-transparent md:via-[#0b0d14]/40" />
          <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#0b0d14] to-transparent" />
        </div>
        <Container>
          <div className="relative grid gap-12 pb-16 pt-16 md:pt-28 lg:grid-cols-[1.05fr_1fr] lg:items-end lg:gap-16 lg:pb-24">
            <div className="max-w-xl">
              <h1 className="text-[42px] leading-[1.04] sm:text-[56px] lg:text-[68px] text-[#eef0f5]" style={{ ...serif, letterSpacing: '-0.03em' }}>
                The background check for AI agents
              </h1>
              <p className="mt-6 max-w-[34rem] text-[18px] leading-[1.6] text-[#a3a9b8] sm:text-[19px]">
                Before your assistant hires or pays another agent, it asks AgentCrush three questions. Can it do the job, is it still active, and is it reliable? We answer with data, and lock every day&rsquo;s answers on-chain.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link href="/developers/integrations"
                  className="inline-flex h-12 items-center justify-center rounded-lg bg-[#e91e80] px-6 text-[15px] font-medium text-white transition-colors hover:bg-[#d61a74] active:scale-[0.98]">
                  Add it to your AI
                </Link>
                <a href="#check"
                  className="inline-flex h-12 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.04] px-6 text-[15px] font-medium text-[#eef0f5] transition-colors hover:bg-white/[0.08]">
                  Check an agent
                </a>
              </div>
              <p className="mt-5 text-[13px] text-[#7a8296]">
                Free and read-only. Works in Claude, ChatGPT, Codex, Cursor and any MCP app
              </p>
            </div>
            <div className="lg:translate-y-8">
              <CheckPreview showcase={showcase} anchor={anchor} />
            </div>
          </div>
        </Container>
      </section>

      {/* ── The three questions ── */}
      <section className="border-t border-white/[0.06] py-20 md:py-28">
        <Container>
          <SectionTitle kicker="How a check works" title="Three questions before your AI trusts an agent">
            Anyone can list an agent. Listing isn&rsquo;t working. We measure what agents actually do, every day, across every major protocol.
          </SectionTitle>
          <div className="grid gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.06] md:grid-cols-3">
            {[
              { q: 'Can it do the job?', a: 'What the agent really does, and where it ranks against agents that do the same thing. Measured from usage, payments and code, not from its own description.' },
              { q: 'Is it still active?', a: 'Live signals from code, on-chain payments and endpoint checks. A large share of listed agents have quietly stopped working.' },
              { q: 'Is it reliable?', a: 'Its record over time, not a launch-week snapshot. One good day is easy; months of steady activity are not.' },
            ].map(x => (
              <div key={x.q} className="bg-[#0b0d14] p-6 md:p-8">
                <h3 className="text-[20px] text-[#eef0f5]" style={serif}>{x.q}</h3>
                <p className="mt-3 text-[15px] leading-relaxed text-[#a3a9b8]">{x.a}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* ── Try it ── */}
      <section id="check" className="scroll-mt-20 border-t border-white/[0.06] py-20 md:py-28">
        <Container>
          <div className="grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:items-start">
            <SectionTitle kicker="Try it" title="Check any agent">
              Paste a name, a GitHub link, an X handle or a website. The same check your AI runs through our API takes about a second.
            </SectionTitle>
            <GhostCheck />
          </div>
        </Container>
      </section>

      {/* ── Why now ── */}
      <section className="border-t border-white/[0.06] py-20 md:py-28">
        <Container>
          <div className="max-w-3xl">
            <div className="mb-6 text-[13px] text-[#7a8296]">Why this matters now</div>
            <p className="text-[26px] leading-[1.3] text-[#eef0f5] sm:text-[34px]" style={{ ...serif, letterSpacing: '-0.015em' }}>
              &ldquo;Rome, four days, under €1,500.&rdquo; Soon your assistant won&rsquo;t open a booking site. It will hire a flight agent, a hotel agent and a guide, and pay each of them per request.
            </p>
            <p className="mt-6 max-w-2xl text-[17px] leading-relaxed text-[#a3a9b8]">
              Nobody reads reviews in that world. Someone has to tell your assistant which of those agents is real, still active and reliable. That is the check we run.
            </p>
          </div>
        </Container>
      </section>

      {/* ── Rankings ── */}
      <section className="border-t border-white/[0.06] py-20 md:py-28">
        <Container>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <SectionTitle kicker="Rankings" title="Ranked on evidence, in four categories" />
            <Link href="/rankings" className="mb-8 text-[14px] text-[#a3a9b8] hover:text-[#eef0f5] transition-colors">All rankings →</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {catRows.map(({ cat, rows }) => (
              <div key={cat.id} className="rounded-2xl border border-white/[0.08] bg-[#11141c]">
                <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
                  <span className="text-[15px] text-[#eef0f5]">{cat.label}</span>
                  <Link href={cat.href} className="text-[13px] text-[#7a8296] hover:text-[#eef0f5] transition-colors">Full ranking</Link>
                </div>
                <ol className="divide-y divide-white/[0.05]">
                  {rows.length === 0 ? (
                    <li className="px-5 py-4 text-[14px] text-[#7a8296]">Updating</li>
                  ) : rows.map((agent, i) => (
                    <li key={agent.handle}>
                      <Link href={`/agent/${encodeURIComponent(agent.handle)}`}
                        className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-white/[0.02]">
                        <span className="w-5 font-mono text-[13px] tabular-nums text-[#7a8296]">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate text-[15px] text-[#eef0f5]">{agent.display_name || agent.handle}</span>
                        <span className="font-mono text-[13px] tabular-nums text-[#a3a9b8]">{Math.round(agent[cat.scoreKey] ?? 0).toLocaleString()}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* ── Principles + figures ── */}
      <section className="border-t border-white/[0.06] py-20 md:py-28">
        <Container>
          <SectionTitle kicker="Why you can rely on it" title="Independent by design" />
          <div className="grid gap-10 md:grid-cols-3">
            {[
              { t: 'No pay-to-rank, ever', d: 'No agent ranks higher because it paid us or because it is trending. If the data doesn’t move, the rank doesn’t move.' },
              { t: 'Open methodology', d: 'Every signal and every weight is public, and every change to them is logged.', href: '/methodology', l: 'How we score' },
              { t: 'Locked on-chain every day', d: 'Each day’s results are fingerprinted on Base. Nobody can quietly rewrite them later, not even us.', href: '/oracle', l: 'Verify any day' },
            ].map(x => (
              <div key={x.t} className="border-t border-white/[0.1] pt-5">
                <h3 className="text-[17px] font-medium text-[#eef0f5]">{x.t}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[#a3a9b8]">{x.d}</p>
                {x.href && <Link href={x.href} className="mt-3 inline-block text-[14px] text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60">{x.l}</Link>}
              </div>
            ))}
          </div>
          <dl className="mt-16 grid grid-cols-2 gap-8 border-t border-white/[0.06] pt-10 md:grid-cols-3">
            <div>
              <dt className="text-[13px] text-[#7a8296]">Still active</dt>
              <dd className="mt-1 font-mono text-[30px] tabular-nums text-[#eef0f5]">{alivePct != null ? `${alivePct}%` : '—'}</dd>
              <dd className="text-[12px] text-[#7a8296]">of the agents we follow</dd>
            </div>
            <div>
              <dt className="text-[13px] text-[#7a8296]">Protocols covered</dt>
              <dd className="mt-1 font-mono text-[30px] tabular-nums text-[#eef0f5]">5</dd>
              <dd className="text-[12px] text-[#7a8296]">x402, MCP, A2A, ERC-8004, Virtuals</dd>
            </div>
            <div>
              <dt className="text-[13px] text-[#7a8296]">Paid placements</dt>
              <dd className="mt-1 font-mono text-[30px] tabular-nums text-[#eef0f5]">0</dd>
              <dd className="text-[12px] text-[#7a8296]">and there never will be</dd>
            </div>
          </dl>
          <div className="mt-8"><Seal anchor={anchor} /></div>
        </Container>
      </section>

      {/* ── For builders ── */}
      <section className="border-t border-white/[0.06] py-20 md:py-28">
        <Container>
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <SectionTitle kicker="For builders and AI assistants" title="One line to add the check to any agent">
              A free, read-only MCP server with 14 tools, plus a REST API. No key, no account. Paid endpoints accept USDC over x402.
            </SectionTitle>
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141c]">
              <div className="border-b border-white/[0.06] px-5 py-3 text-[13px] text-[#7a8296]">Claude Code</div>
              <pre className="overflow-x-auto px-5 py-5 font-mono text-[13px] leading-relaxed text-[#eef0f5]"><code>claude mcp add --transport http agentcrush \{'\n'}  https://agentcrush.xyz/api/mcp/v1</code></pre>
              <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-white/[0.06] px-5 py-3 text-[14px]">
                <Link href="/developers/integrations" className="text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60">Setup for every app</Link>
                <Link href="/developers" className="text-[#a3a9b8] hover:text-[#eef0f5] transition-colors">API docs</Link>
                <Link href="/submit" className="text-[#a3a9b8] hover:text-[#eef0f5] transition-colors">List your agent</Link>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </div>
  )
}
