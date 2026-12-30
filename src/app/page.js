import Container from '@/components/ui/Container'
import { createClient } from '@/lib/supabase-client'
import Link from 'next/link'
import GhostCheck from '@/components/GhostCheck'
import CopyLine from '@/components/home/CopyLine'
import { latestAnchor } from '@/lib/anchorProof'
import { evidenceOf } from '@/lib/evidence'
import { activityOf, recordedActivity, summarizeActivity, ACTIVITY_COLUMNS } from '@/lib/activity'

// Homepage, redesigned 2026-12-26: the check itself is the first thing on the page, then how to give it
// to an AI, then how a check works. Everything reads without JavaScript. Brand rules: docs/BRAND.md

const SHOWCASE_HANDLE = 'crewai'

const HISTORY_DAYS = 60
const historyStart = () => new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10)
const MCP_URL = 'https://agentcrush.xyz/api/mcp/v1'

const CATEGORIES = [
  { label: 'Developer agents', href: '/rankings/developer' },
  { label: 'Model families (May 2026 data)', href: '/rankings/model-families' },
  { label: 'Tokenized agents', href: '/rankings/tokenized-agents' },
  { label: 'Service agents', href: '/rankings/service-agents' },
]

function fmtDay(iso) {
  if (!iso) return ''
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export const metadata = {
  title: 'AgentCrush — The background check for AI agents',
  description: 'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
  openGraph: {
    title: 'AgentCrush — The background check for AI agents',
    description: 'Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
    url: 'https://agentcrush.xyz',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'AgentCrush — The background check for AI agents' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush — The background check for AI agents',
    description: 'Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
    images: ['https://agentcrush.xyz/og-default.png'],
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

function HomepageJsonLd() {
  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': 'https://agentcrush.xyz#org',
      name: 'AgentCrush',
      alternateName: ['Agent Crush', 'agentcrush.xyz'],
      url: 'https://agentcrush.xyz',
      logo: 'https://agentcrush.xyz/agentcrush-logo.png',
      description: 'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record? It uses public evidence from HuggingFace, LMArena, GitHub, on-chain registries (ERC-8004), tokenized agent protocols (Virtuals), service registries (Agentverse / A2A), and machine-payable endpoints (x402 / CDP Bazaar). Open methodology, machine-callable API. Distinct from "Crush" (Charmbracelet\'s terminal AI coding assistant) and from "Agent Rush" (unrelated service).',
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

const link = 'text-[#eef0f5] underline decoration-white/30 underline-offset-4 hover:decoration-white'

function Section({ title, intro, children }) {
  return (
    <section className="border-t border-white/[0.08] py-16 md:py-24">
      <Container>
        <div className="grid gap-8 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
          <div>
            <h2 className="text-[30px] leading-[1.15] text-[#eef0f5] sm:text-[36px]" style={{ ...serif, letterSpacing: '-0.02em' }}>{title}</h2>
            {intro && <p className="mt-4 max-w-md text-[16px] leading-relaxed text-[#a3a9b8]">{intro}</p>}
          </div>
          <div className="min-w-0">{children}</div>
        </div>
      </Container>
    </section>
  )
}

/** Folded-paper planes behind the hero, in the logo's darkest tones. Decoration only. */
function Folds() {
  return (
    <svg className="absolute inset-y-0 right-0 h-full w-[900px] max-w-none" viewBox="0 0 900 760" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <path fill="#130f22" d="M900 0H560L250 300L520 540L900 210Z" />
      <path fill="#1b1030" d="M900 210L520 540L760 760H900Z" />
      <path fill="#100d1b" d="M250 300L520 540L270 760H60L0 540Z" />
    </svg>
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

/** The dated public facts behind the first two answers. A fact we could not read is left out. */
function factsOf(evidence) {
  const { packages = [], upkeep, security = [] } = evidence ?? {}
  const months = upkeep?.months_with_code_changes
  return {
    downloads: packages[0] ? `Downloaded ${packages[0].weekly_downloads.toLocaleString('en-US')} times in the week to ${fmtDay(packages[0].week_ending)}` : null,
    owner: upkeep?.owner_domain_verified_by_github ? 'GitHub has verified its owner’s web domain' : null,
    security: security.length
      ? security.some((s) => s.known_problems_in_version) ? 'Known security problems in its newest version, see the full report' : `No known security problem listed for its newest version, ${fmtDay(security[0].read_on)}`
      : null,
    upkeep: Number.isFinite(months) && upkeep.months_looked_at ? `Code changes in ${months} of the last ${upkeep.months_looked_at} months` : null,
  }
}

/** The hero's product moment: a real check result with the agent's daily record (one cell per day). */
function CheckPreview({ showcase }) {
  if (!showcase) return null
  const { name, handle, stars, ownerConfirmed, history } = showcase
  const facts = factsOf(showcase.evidence)
  const starred = stars ? `${stars.toLocaleString('en-US')} GitHub stars` : null
  const days = history.length
  const { observed: observedDays, active: activeDays } = summarizeActivity(history)
  const { active, last_signal_at: lastSignalAt } = showcase.activity
  // Older days can lack an activity reading. A row of empty bars would look like an inactive agent.
  const enoughReadings = observedDays >= 7
  // No rank and no verdict here until both come from the shared scoring and verdict rules that the
  // connector uses. A card that disagrees with the connector is worse than a card without them.
  const rows = [
    { q: 'Can it do the job?', a: facts.downloads || starred || 'No public evidence yet', notes: [facts.downloads && starred, 'We haven’t tested it'] },
    { q: 'Is it legit and still active?', a: active ? `Active, last signal ${fmtDay(lastSignalAt.slice(0, 10))}` : active === false ? `Not active, last signal ${fmtDay(lastSignalAt.slice(0, 10))}` : 'We hold no current signal', notes: [facts.owner, facts.security, ownerConfirmed ? 'Owner confirmed with us' : 'Owner not confirmed with us'] },
    { q: 'What is its track record?', ...(enoughReadings
      ? { a: `Active on ${activeDays} of ${observedDays} recorded days`, notes: [facts.upkeep] }
      : facts.upkeep
        ? { a: facts.upkeep, notes: [`Recorded on ${days} of the last ${HISTORY_DAYS} days`] }
        : { a: `Recorded on ${days} of the last ${HISTORY_DAYS} days`, notes: ['Few daily activity readings yet'] }) },
  ]
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#11141c]">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-6 py-5">
        <div className="min-w-0 truncate text-[20px] font-medium text-[#eef0f5]">{name}</div>
        <div className="shrink-0 text-[14px] text-[#a3a9b8]">Example check</div>
      </div>
      <dl className="divide-y divide-white/[0.08]">
        {rows.map(r => (
          <div key={r.q} className="px-6 py-4">
            <dt className="text-[14px] text-[#a3a9b8]">{r.q}</dt>
            <dd className="mt-1 text-[17px] text-[#eef0f5]">
              {r.a}
              {(r.notes || []).filter(Boolean).map((n) => <span key={n} className="block text-[14px] leading-relaxed text-[#a3a9b8]">{n}</span>)}
            </dd>
          </div>
        ))}
      </dl>
      {enoughReadings && (
        <div className="px-6 pb-5">
          <div className="flex gap-[2px]" role="img" aria-label={`Active on ${activeDays} of ${observedDays} days with an activity reading`}>
            {history.map(h => (
              <span key={h.snapshot_date} title={h.snapshot_date}
                className={`h-7 flex-1 rounded-[1px] ${recordedActivity(h) ? 'bg-[#4cc38a]/70' : 'bg-white/[0.1]'}`} />
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[13px] text-[#a3a9b8]">
            <span>{fmtDay(history[0].snapshot_date)}</span>
            <span>{fmtDay(history[days - 1].snapshot_date)}</span>
          </div>
        </div>
      )}
      <div className="border-t border-white/[0.08] px-6 py-4">
        <Link href={`/agent/${encodeURIComponent(handle)}`} className={`text-[14px] ${link}`}>Full report</Link>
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

  const { data: showcaseAgent } = await supabase.from('agents')
    .select(`id, handle, display_name, verified, claim_status, github_stars_live, ${ACTIVITY_COLUMNS}`).ilike('handle', SHOWCASE_HANDLE).maybeSingle()

  // Showcase: one real agent's last 60 days + today's on-chain anchor.
  let showcase = null
  let anchor = null
  try {
    anchor = await latestAnchor(supabaseService)
    if (showcaseAgent?.id) {
      const { data: hist } = await supabaseService.from('agent_snapshots')
        .select('snapshot_date, is_alive, activity_rule, activity_rebuilt').eq('agent_id', showcaseAgent.id)
        .gt('snapshot_date', historyStart()).order('snapshot_date', { ascending: true }).limit(100)
      if (hist?.length) {
        showcase = {
          name: showcaseAgent.display_name || showcaseAgent.handle,
          handle: showcaseAgent.handle,
          stars: showcaseAgent.github_stars_live ?? null,
          ownerConfirmed: showcaseAgent.verified === true,
          activity: activityOf(showcaseAgent),
          history: hist,
          evidence: await evidenceOf(showcaseAgent),
        }
      }
    }
  } catch { /* preview hides */ }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0b0d14] text-[#eef0f5]">
      <HomepageJsonLd />

      {/* ── The check ── */}
      <section id="check" className="relative scroll-mt-16 overflow-hidden">
        <Folds />
        <Container>
          <div className="relative pb-16 pt-12 md:pb-24 md:pt-20">
            <GhostCheck example={<CheckPreview showcase={showcase} />}>
              <h1 className="text-[42px] leading-[1.05] text-[#eef0f5] sm:text-[56px] lg:text-[64px]" style={{ ...serif, letterSpacing: '-0.03em' }}>
                The background check for AI agents
              </h1>
              <p className="mt-6 max-w-xl text-[18px] leading-[1.6] text-[#c3c8d4]">
                Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?
              </p>
            </GhostCheck>
          </div>
        </Container>
      </section>

      {/* ── Give it to an AI ── */}
      <Section title="Add it to your AI" intro="Your AI can then run the check before it uses, hires or pays another agent. Free and read-only, with no key.">
        <dl className="space-y-8">
          <div>
            <dt className="mb-2 text-[16px] text-[#eef0f5]">Claude, ChatGPT, Grok, Cursor and other apps that accept MCP connectors</dt>
            <dd><CopyLine text={MCP_URL} /></dd>
          </div>
          <div>
            <dt className="mb-2 text-[16px] text-[#eef0f5]">Claude Code</dt>
            <dd><CopyLine text={`claude mcp add --transport http agentcrush ${MCP_URL}`} /></dd>
          </div>
          <div>
            <dt className="mb-2 text-[16px] text-[#eef0f5]">Any agent that can open a web address</dt>
            <dd><CopyLine text="https://agentcrush.xyz/api/ghost-check?q=crewai" /></dd>
          </div>
        </dl>
        <p className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-[15px]">
          <Link href="/developers/integrations" className={link}>Steps for each app</Link>
          <Link href="/developers" className={link}>API docs</Link>
          <a href="/llms.txt" className={link}>llms.txt</a>
        </p>
      </Section>

      {/* ── How a check works ── */}
      <Section title="How a check works" intro="Anyone can list an agent. Listing isn’t working. We record public evidence about each agent we track, every day.">
        <dl className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {[
            { q: 'Can it do the job?', a: 'Where it ranks against agents of the same kind, based on public evidence such as code, usage and adoption. For some tool servers, whether they start and list their tools. We don’t run test jobs yet.' },
            { q: 'Is it legit and still active?', a: 'Active if we have a dated public signal, such as a code push, from the last 30 days. Unknown when we have no signal. We can rarely confirm who is behind an agent.' },
            { q: 'What is its track record?', a: 'Its record over time, not a launch-week snapshot. One good day is easy; a steady record over months is not.' },
          ].map(x => (
            <div key={x.q} className="grid gap-2 py-6 sm:grid-cols-[1fr_1.7fr] sm:gap-8">
              <dt className="text-[20px] leading-snug text-[#eef0f5]" style={serif}>{x.q}</dt>
              <dd className="text-[16px] leading-relaxed text-[#a3a9b8]">{x.a}</dd>
            </div>
          ))}
        </dl>
      </Section>

      {/* ── Rules ── */}
      <Section title="How we work">
        <div className="space-y-8">
          {[
            { t: 'No pay-to-rank, ever', d: 'No agent ranks higher because it paid us or because it is trending. If the data doesn’t move, the rank doesn’t move.' },
            { t: 'Open methodology', d: 'How each category is scored is public, with a log of changes to the method.', href: '/methodology', l: 'How we score' },
            { t: 'Locked on-chain every day', d: 'Each day’s results are fingerprinted on Base. Nobody can quietly rewrite them later, not even us.', href: '/oracle', l: 'Check a day yourself' },
          ].map(x => (
            <div key={x.t}>
              <h3 className="text-[18px] font-medium text-[#eef0f5]">{x.t}</h3>
              <p className="mt-1 max-w-xl text-[16px] leading-relaxed text-[#a3a9b8]">
                {x.d}{x.href && <>{' '}<Link href={x.href} className={link}>{x.l}</Link></>}
              </p>
            </div>
          ))}
          <Seal anchor={anchor} />
        </div>
      </Section>

      {/* ── Rankings ── */}
      <Section title="Browse the rankings">
        <ul className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {CATEGORIES.map(c => (
            <li key={c.href}>
              <Link href={c.href} className="flex items-center justify-between py-4 text-[17px] text-[#eef0f5] transition-colors hover:text-[#ff5ca3]">
                {c.label}<span aria-hidden="true" className="text-[#7a8296]">→</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-[15px] text-[#a3a9b8]">Built an agent? <Link href="/submit" className={link}>List it</Link></p>
      </Section>
    </div>
  )
}
