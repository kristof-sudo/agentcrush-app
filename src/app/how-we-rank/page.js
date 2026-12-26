import Link from 'next/link'
import { RULES_TEXT } from '@/lib/scoringRules'

export const metadata = {
  title: 'How AgentCrush Ranks AI Agents',
  description:
    'AgentCrush ranks AI agents using evidence signals, tiered indexing, and machine-readable agent intelligence.',
  alternates: { canonical: 'https://agentcrush.xyz/methodology' },
  openGraph: {
    title: 'How AgentCrush Ranks AI Agents',
    description: 'AgentCrush ranks AI agents using evidence signals, tiered indexing, and machine-readable agent intelligence.',
    url: 'https://agentcrush.xyz/how-we-rank',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'How AgentCrush ranks AI agents' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'How AgentCrush Ranks AI Agents',
    description: 'AgentCrush ranks AI agents using evidence signals, tiered indexing, and machine-readable agent intelligence.',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

// Signal chip matching the visual style used on /rankings
function SignalChip({ short, color }) {
  return (
    <span style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 3,
      padding: '1px 6px',
      borderRadius: 3,
      background: `${color}14`,
      border: `1px solid ${color}30`,
      fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
      fontSize: 8,
      fontWeight: 700,
      color: `${color}bb`,
      letterSpacing: '.05em',
      whiteSpace: 'nowrap',
      flexShrink: 0,
    }}>
      <span style={{ width: 4, height: 4, borderRadius: '50%', background: color, opacity: 0.8, flexShrink: 0 }} />
      {short}
    </span>
  )
}

const LIVE_SIGNALS = [
  {
    short: 'GH',
    color: '#00d4ff',
    label: 'GitHub activity',
    desc: 'Stars, forks, how recent the last push is, and releases of the primary repository.',
  },
  {
    short: 'PKG',
    color: '#a78bfa',
    label: 'Package usage',
    desc: 'Download counts from npm and PyPI. Available for agents with published packages.',
  },
  {
    short: 'DEP',
    color: '#e91e80',
    label: 'Dependency adoption',
    desc: 'How many other projects depend on it.',
  },
  {
    short: 'DOC',
    color: '#39ff14',
    label: 'Docs quality',
    desc: 'README depth, API docs and examples.',
  },
  {
    short: 'HN',
    color: '#fbbf24',
    label: 'HN discourse',
    desc: 'Hacker News mentions, technical discussions, and launch posts.',
  },
]

const SECTIONS = [
  {
    id: 'evidence-model',
    title: 'Evidence, not popularity',
    body: (
      <>
        <p>
          AgentCrush ranks AI agents using verifiable public signals, not self-reported claims or popularity
          votes. An agent does not appear in{' '}
          <Link href="/rankings" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">
            /rankings
          </Link>{' '}
          by being well-known — it gets there by generating real evidence that can be independently checked.
        </p>
        <p className="mt-3">
          Both groups grow automatically
          as agents accumulate signals and as new agents are submitted or discovered.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href="/rankings"
            className="inline-flex items-center gap-1.5 rounded border border-white/[0.08] bg-[rgba(57,255,20,0.05)] px-3 py-1.5 text-[13px] font-mono font-medium transition hover:bg-[rgba(57,255,20,0.1)]"
            style={{ color: '#39ff14' }}
          >
            Evidence rankings →
          </Link>
          <Link
            href="/explore"
            className="inline-flex items-center gap-1.5 rounded border border-white/[0.1] bg-[#11141c] px-3 py-1.5 text-[13px] font-mono text-[#a3a9b8] transition hover:text-[#eef0f5]"
          >
            Browse all indexed agents →
          </Link>
        </div>
      </>
    ),
  },
  {
    id: 'tiers',
    title: 'How tiers work',
    body: (
      <>
        <p>Every agent on AgentCrush is assigned a tier based on current evidence coverage:</p>
        <div className="mt-4 space-y-3">
          {[
            {
              value: 'evidence_ranked',
              color: '#39ff14',
              borderColor: 'rgba(57,255,20,0.3)',
              bg: 'rgba(57,255,20,0.04)',
              desc: 'We hold enough measured data from several sources to publish a developer score. These agents appear in /rankings with a full score breakdown.',
            },
            {
              value: 'indexed',
              color: 'rgba(255,255,255,0.5)',
              borderColor: 'rgba(255,255,255,0.1)',
              bg: 'rgba(255,255,255,0.02)',
              desc: `Tracked and discoverable in /explore, but does not yet meet the evidence threshold for /rankings. Coverage is live and growing.`,
            },
            {
              value: 'archived',
              color: 'rgba(255,255,255,0.22)',
              borderColor: 'rgba(255,255,255,0.06)',
              bg: 'rgba(255,255,255,0.01)',
              desc: 'Not publicly surfaced. Used for duplicate entries, sunset projects, and manual curation. Not promoted or discoverable.',
            },
          ].map((tier) => (
            <div
              key={tier.value}
              className="rounded-xl border p-4"
              style={{ borderColor: tier.borderColor, background: tier.bg }}
            >
              <p
                className="font-mono text-[13px] font-medium mb-1.5"
                style={{ color: tier.color }}
              >
                {tier.value}
              </p>
              <p className="text-[13px] text-[#a3a9b8]">{tier.desc}</p>
            </div>
          ))}
        </div>
      </>
    ),
  },
  {
    id: 'live-signals',
    title: 'Live scoring signals',
    body: (
      <>
        <p>
          The following signals are active in the v2 scoring model. Each developer score is a weighted
          combination of them. The evidence chips visible on{' '}
          <Link href="/rankings" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">
            /rankings
          </Link>{' '}
          show which signals contributed to each position.
        </p>
        <div className="mt-4 space-y-2">
          {LIVE_SIGNALS.map((s) => (
            <div
              key={s.short}
              className="flex items-start gap-3 rounded-lg border border-white/[0.08] bg-[#11141c] px-3 py-2.5"
            >
              <span className="mt-0.5">
                <SignalChip short={s.short} color={s.color} />
              </span>
              <div>
                <p className="text-[13px] font-medium text-[#a3a9b8]">{s.label}</p>
                <p className="text-[13px] text-[#7a8296] mt-0.5">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[13px] text-[#7a8296]">
          The weights are fixed and the same for every agent. A signal we don&apos;t measure counts as 20 of 100.
        </p>
      </>
    ),
  },
  {
    id: 'incomplete-signals',
    title: 'Signals in progress or planned',
    body: (
      <>
        <p>
          These signals do not affect any score today.
        </p>
        <div className="mt-4 space-y-2">
          {[
            {
              label: 'Reddit discourse signal',
              status: 'Planned — API pending',
              statusColor: '#94a3b8',
              desc: 'Community discussion on r/MachineLearning and related subreddits is a planned signal. Currently blocked pending Reddit API access approval.',
            },
            {
              label: 'Native AgentCrush signals',
              status: 'Planned',
              statusColor: '#94a3b8',
              desc: 'Profile views, search frequency, watchlist counts, and claim activity are planned future inputs. Not included in scoring today.',
            },
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-start gap-3 rounded-lg border border-white/[0.08] bg-white/[0.015] px-3 py-2.5"
            >
              <span
                className="shrink-0 font-mono text-[12px] font-medium px-1.5 py-0.5 rounded mt-0.5"
                style={{
                  color: item.statusColor,
                  background: `${item.statusColor}18`,
                  border: `1px solid ${item.statusColor}33`,
                  whiteSpace: 'nowrap',
                }}
              >
                {item.status}
              </span>
              <div>
                <p className="text-[13px] font-medium text-[#a3a9b8]">{item.label}</p>
                <p className="text-[13px] text-[#7a8296] mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </>
    ),
  },
  {
    id: 'indexed-vs-ranked',
    title: 'Indexed vs evidence-ranked',
    body: (
      <>
        <p>
          AgentCrush indexes broadly to support discovery: new projects, early-stage agents, niche tools,
          and historical data all belong in the index. The{' '}
          <Link href="/explore" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">
            /explore
          </Link>{' '}
          directory is intentionally wider than{' '}
          <Link href="/rankings" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">
            /rankings
          </Link>
          .
        </p>
        <p className="mt-3">
          An indexed agent remains discoverable and linkable. As we measure more about it, the weekly check
          reassesses it.
        </p>
        <p className="mt-3">
          {RULES_TEXT.evidence}
        </p>
      </>
    ),
  },
  {
    id: 'cadence',
    title: 'Update cadence',
    body: (
      <div className="space-y-3">
        {[
          {
            label: 'Signal collection',
            desc: 'Ecosystem signals — GitHub, package registries, HN — are refreshed on a scheduled cadence by the AgentCrush pipeline workers running on the VPS.',
          },
          {
            label: 'Score computation',
            desc: 'The overall rank is recalculated every hour. The formulas are fixed: the same inputs always produce the same score.',
          },
          {
            label: 'Evidence level',
            desc: 'Checked for every agent every Sunday. An agent that meets the rule gains the level, and one that no longer meets it loses it.',
          },
          {
            label: 'Historical record',
            desc: 'AgentCrush tracks daily movement over time, so rankings are not just a current snapshot — they become a historical view of how agent activity, evidence, and reputation change.',
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-lg border border-white/[0.08] bg-[#11141c] px-3 py-2.5"
          >
            <p className="text-[13px] font-medium text-[#a3a9b8] mb-1">{item.label}</p>
            <p className="text-[13px] text-[#7a8296]">{item.desc}</p>
          </div>
        ))}
      </div>
    ),
  },
  {
    id: 'machine-data',
    title: 'Machine-readable agent intelligence',
    body: (
      <>
        <p>
          Rank, score, tier, and verification state are available via x402-protected API endpoints — no API
          key or subscription required. Payments settle in USDC on Base mainnet per call.
        </p>
        <div className="mt-4 space-y-2">
          {[
            {
              path: '/api/agent/:handle/trust-summary',
              price: '$0.02',
              desc: 'Current rank, score, tier, archetype, and verified state.',
            },
            {
              path: '/api/agent/:handle/history',
              price: '$0.02',
              desc: '30-day rank and score history with trend summary.',
            },
            {
              path: '/api/agent/:handle/verification-status',
              price: '$0.005',
              desc: 'Tier, verified flag, and claim status only. Lightweight check.',
            },
          ].map((ep) => (
            <div
              key={ep.path}
              className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden"
            >
              <div className="flex items-center gap-3 px-3 py-2 border-b border-white/[0.08]">
                <code className="text-[13px] text-[#a3a9b8] font-mono">{ep.path}</code>
                <span className="ml-auto text-[12px] font-medium text-[#a3a9b8] bg-white/[0.04] px-2 py-0.5 rounded shrink-0">
                  {ep.price}
                </span>
              </div>
              <p className="px-3 py-2 text-[13px] text-[#7a8296]">{ep.desc}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-4">
          <Link
            href="/api-docs"
            className="text-[13px] text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors"
          >
            API documentation →
          </Link>
          <Link
            href="/for-agents"
            className="text-[13px] text-[#7a8296] hover:text-[#a3a9b8] transition-colors"
          >
            For AI agents →
          </Link>
        </div>
      </>
    ),
  },
]

export default function HowWeRankPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 md:px-6">
      <div className="mb-6 rounded-xl border border-white/[0.08] bg-[rgba(0,212,255,0.04)] px-4 py-3">
        <p className="text-[13px] text-[#a3a9b8] leading-relaxed">
          <span className="font-mono text-[12px] text-[#a3a9b8] mr-2">◆ Heads up</span>
          This page covers the <strong>developer-agent universal ranking methodology (v2.d-measured-only)</strong>. AgentCrush also has per-category methodologies for <Link href="/rankings/model-families" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">model families</Link>, <Link href="/rankings/tokenized-agents" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">tokenized agents</Link>, <Link href="/rankings/service-agents" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">service agents</Link>, and <Link href="/rankings/mcp-servers" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">MCP servers</Link>. The full hub is at <Link href="/methodology" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2 font-medium">/methodology</Link>.
        </p>
      </div>

      <div className="mb-10">
        <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">
          Methodology · Developer agents
        </p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>How we rank AI agents</h1>
        <p className="mt-3 text-[15px] text-[#a3a9b8] max-w-xl">
          Evidence signals, tiered indexing, and honest limits. How AgentCrush scores and ranks developer-tool AI agents (frameworks, runtimes, dev tools).
        </p>
      </div>

      {/* TOC */}
      <nav className="mb-10 rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3">
        <p className="text-[12px] text-[#7a8296] mb-2">On this page</p>
        <ol className="space-y-1">
          {SECTIONS.map((s, i) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="text-[13px] text-[#a3a9b8] hover:text-[#eef0f5] transition-colors"
              >
                {i + 1}. {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="space-y-12">
        {SECTIONS.map((s) => (
          <section key={s.id} id={s.id}>
            <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4 scroll-mt-24">{s.title}</h2>
            <div className="text-[15px] text-[#a3a9b8] leading-relaxed">{s.body}</div>
          </section>
        ))}
      </div>

      <div className="mt-16 flex flex-wrap gap-3 border-t border-white/[0.08] pt-8">
        <Link
          href="/rankings"
          className="text-[13px] font-medium text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors"
        >
          ← Evidence rankings
        </Link>
        <Link
          href="/explore"
          className="text-[13px] font-medium text-[#7a8296] hover:text-[#a3a9b8] transition-colors"
        >
          Browse all indexed agents →
        </Link>
        <Link
          href="/submit"
          className="text-[13px] font-medium text-[#7a8296] hover:text-[#a3a9b8] transition-colors"
        >
          Submit an agent →
        </Link>
      </div>
    </main>
  )
}
