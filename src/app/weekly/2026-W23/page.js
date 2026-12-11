import Link from 'next/link'

export const metadata = {
  title: 'W23 · June 2–8, 2026 — AgentCrush Weekly',
  description: 'AgentCrush weekly signal digest for W23 2026. MCP Server Index launches as the 5th category ranking — plus ERC-8004 trust tooling consolidates across the ecosystem.',
  alternates: {
    canonical: 'https://agentcrush.xyz/weekly/2026-W23',
    types: { 'application/rss+xml': 'https://agentcrush.xyz/weekly.xml' },
  },
  openGraph: {
    title: 'AgentCrush Weekly · W23 2026',
    description: 'MCP Server Index: the 5th category ranking is live. ERC-8004 trust tooling consolidates. Autonomous pipeline ships.',
    url: 'https://agentcrush.xyz/weekly/2026-W23',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/weekly/W23_cover.png', width: 1734, height: 907, alt: 'AgentCrush Weekly Digest — W23, June 2–8, 2026' }],
    type: 'article',
    publishedTime: '2026-06-08T00:00:00.000Z',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush Weekly · W23 2026',
    description: 'MCP Server Index: the 5th category ranking is live. ERC-8004 trust tooling consolidates.',
    images: ['https://agentcrush.xyz/weekly/W23_cover.png'],
  },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'AgentCrush Weekly W23 · June 2–8, 2026',
  description: 'Weekly signal digest: MCP Server Index as a 5th category ranking, ERC-8004 trust layer tooling consolidation.',
  url: 'https://agentcrush.xyz/weekly/2026-W23',
  image: 'https://agentcrush.xyz/weekly/W23_cover.png',
  datePublished: '2026-06-08T00:00:00.000Z',
  author: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  publisher: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  isPartOf: { '@type': 'WebPage', name: 'AgentCrush Weekly', url: 'https://agentcrush.xyz/weekly' },
}

// Standings at W23 close — sourced from /api/rankings/*/llm-summary
const MODEL_FAMILIES = [
  { rank: 1, name: 'Qwen',       score: 83 },
  { rank: 2, name: 'Gemini',     score: 82 },
  { rank: 3, name: 'Mistral AI', score: 74 },
  { rank: 4, name: 'DeepSeek',   score: 74 },
  { rank: 5, name: 'Llama',      score: 70 },
  { rank: 6, name: 'Cohere',     score: 53 },
  { rank: 7, name: 'Hermes',     score: 34 },
]

const MCP_TOP5 = [
  { rank: 1, name: 'GitHub MCP',            tools: 25, score: 28.8 },
  { rank: 2, name: 'AgentCrush MCP',        tools: 12, score: 22.0 },
  { rank: 3, name: 'Stripe Agent Toolkit',  tools: 20, score: 20.7 },
  { rank: 4, name: 'Filesystem MCP',        tools: 8,  score: 18.7 },
  { rank: 5, name: 'Puppeteer MCP',         tools: 7,  score: 17.8 },
]

export default function W23Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main className="mx-auto max-w-[720px] px-4 md:px-6 py-14">

        {/* Breadcrumb */}
        <p className="text-[13px] font-mono text-[#7a8296] mb-6">
          <Link href="/weekly" className="hover:text-[#a3a9b8] transition-colors">Weekly</Link>
          <span className="mx-2 text-[#7a8296]">/</span>
          W23 · June 2–8, 2026
        </p>

        {/* Cover */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/weekly/W23_cover.png"
          alt="AgentCrush Weekly Digest — W23, June 2–8, 2026"
          width={1734}
          height={907}
          className="w-full rounded-xl border border-white/[0.08] mb-8"
        />

        {/* Header */}
        <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">
          Weekly Digest
        </p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
          W23 · June 2–8, 2026
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] font-mono text-[#7a8296]">
          <span>Published June 8, 2026</span>
          <span className="text-[#7a8296]">·</span>
          <a href="/weekly.xml" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">RSS</a>
          <span className="text-[#7a8296]">·</span>
          <Link href="/weekly/2026-W23/json" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">JSON</Link>
        </div>

        <hr className="my-8 border-white/[0.08]" />

        {/* Editorial */}
        <div className="space-y-5 text-[15px] text-[#a3a9b8] leading-[1.75] mb-10">
          <p>
            W23 was the week the index became five categories. The{' '}
            <Link href="/rankings/mcp-servers" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">
              MCP Server Rankings
            </Link>{' '}
            launched as the first new top-level category since the index opened — scored on tools,
            registry listings, transport coverage, and GitHub signal. GitHub MCP leads at 28.8;
            the official Anthropic reference servers hold the middle tier; the infrastructure layer
            is now trackable as a first-class surface.
          </p>
          <p>
            The ecosystem signal this week was the ERC-8004 trust layer tooling arriving all at once.
            The registry crossed <span className="text-[#eef0f5]">~1,146 registered agents</span>, and
            within 48 hours three independent tooling projects shipped to answer the same question: which
            of these agents should you actually trust? Boon Protocol (voting), Argus (reputation scoring),
            and avisradar (oracle). When the directory hits noise saturation, the tooling layer arrives.
            We&apos;ve been tracking this pattern — it&apos;s the same one Virtuals and Agentverse went through.
          </p>
          <p>
            On the infrastructure side: data-collection automation expanded this week — signal
            ingestion and index maintenance now run on daily schedules, so rankings and liveness stay
            current without manual refreshes.
          </p>
        </div>

        {/* Rankings */}
        <section className="mb-10">
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Where the rankings stand</h2>

          {/* MCP — featured new category */}
          <div className="rounded-lg border border-white/[0.08] [0.04] px-4 py-4 mb-3"
               style={{ borderLeftColor: '#f97316', borderLeftWidth: 2 }}>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <p className="text-[13px] font-mono font-medium text-[#a3a9b8]">MCP Servers</p>
                <span className="text-[12px] font-mono bg-white/[0.04] text-[#a3a9b8] px-1.5 py-0.5 rounded">NEW W23</span>
              </div>
              <Link href="/rankings/mcp-servers" className="text-[12px] font-mono text-[#7a8296] hover:text-[#a3a9b8] transition-colors">v1.0-mcp · full ranking →</Link>
            </div>
            <div className="space-y-1.5 mb-3">
              {MCP_TOP5.map(({ rank, name, tools, score }) => (
                <div key={name} className="flex items-center gap-3 text-[15px]">
                  <span className="text-[#7a8296] font-mono w-5 text-right">{rank}</span>
                  <span className="text-[#a3a9b8] flex-1">{name}</span>
                  <span className="text-[#7a8296] font-mono text-[13px]">{tools} tools</span>
                  <span className="text-[#a3a9b8] font-mono font-medium w-10 text-right">{score}</span>
                </div>
              ))}
            </div>
            <p className="text-[12px] text-[#7a8296] leading-relaxed">
              Scored on: GitHub stars 30% · tool_count 25% · registry listings 20% · forks 15% · followers 10%.
              15 servers seeded at launch. Submit yours via the index page.
            </p>
          </div>

          {/* Model families */}
          <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-4 mb-3"
               style={{ borderLeftColor: '#a78bfa', borderLeftWidth: 2 }}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-[13px] font-mono font-medium" style={{ color: '#a78bfa' }}>Model Families</p>
              <Link href="/rankings/model-families" className="text-[12px] font-mono text-[#7a8296] hover:text-[#a3a9b8] transition-colors">v1.4 · full ranking →</Link>
            </div>
            <div className="space-y-1.5">
              {MODEL_FAMILIES.map(({ rank, name, score }) => (
                <div key={name} className="flex items-center gap-3 text-[15px]">
                  <span className="text-[#7a8296] font-mono w-5 text-right">{rank}</span>
                  <span className="text-[#a3a9b8] flex-1">{name}</span>
                  <span className="text-[#eef0f5] font-mono font-medium">{score}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Other categories */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { category: 'Tokenized',  color: '#39ff14', leader: 'AIXBT',           score: 79,   href: '/rankings/tokenized-agents',   meta: '16 ranked · v1.1' },
              { category: 'Service',    color: '#f0a500', leader: 'A2A',             score: 77,   href: '/rankings/service-agents',     meta: '28 ranked · v1.1' },
              { category: 'Developer',  color: '#00d4ff', leader: '54 evidence-ranked', score: null, href: '/rankings',              meta: '1,289 tracked · v2.c' },
            ].map(({ category, color, leader, score, href, meta }) => (
              <Link key={category} href={href}
                    className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3 hover:bg-white/[0.04] transition-colors"
                    style={{ borderLeftColor: color, borderLeftWidth: 2 }}>
                <p className="text-[13px] font-mono font-medium mb-1" style={{ color }}>{category}</p>
                <p className="text-[15px] text-[#a3a9b8]">
                  {leader}{score != null && <span className="text-[#eef0f5] font-mono font-medium"> · {score}</span>}
                </p>
                <p className="text-[12px] text-[#7a8296] mt-1 font-mono">{meta}</p>
              </Link>
            ))}
          </div>
          <p className="text-[12px] text-[#7a8296] mt-3 leading-relaxed">
            Standings at W23 close. Live at{' '}
            <span className="font-mono">/api/rankings/*/llm-summary</span>.
          </p>
        </section>

        {/* Ecosystem signals */}
        <section className="mb-10">
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Signal highlights</h2>
          <div className="space-y-4 text-[15px] text-[#a3a9b8] leading-relaxed">
            <p>
              <span className="text-[#eef0f5] font-medium">ERC-8004 trust layer tooling arrived in a cluster.</span>{' '}
              Three independent projects launched within 48 hours of each other:{' '}
              <span className="text-[#a3a9b8]">Boon Protocol</span> (community-voted reputation via $BOON burns),{' '}
              <span className="text-[#a3a9b8]">Argus</span> (multi-dimensional on-chain scoring oracle, 200K+ agent
              registry problem → filtered signal), and{' '}
              <span className="text-[#a3a9b8]">avisradar</span> (405 agents queryable via reputation oracle).
              Plus AgentAudit targeting EU AI Act compliance for on-chain agents. The registry saturation
              problem is being solved by the market in real time.
            </p>
            <p>
              <span className="text-[#eef0f5] font-medium">MCP is consolidating as the interface standard faster than the model layer.</span>{' '}
              Coinbase shipped Base MCP this week — the third major blockchain MCP integration of 2026. An
              ecosystem-wide survey cited 88% of orgs experimenting with agents but only 10% scaling; the
              bottleneck identified was orchestration, and MCP adoption was up 35% year-over-year. The
              interface layer is moving faster than either the model or framework layers.
            </p>
            <p>
              <span className="text-[#eef0f5] font-medium">x402 volume routing is shifting from theoretical to production.</span>{' '}
              Canvas shipped an autonomous UI prototype with x402 payments. Michaelgent and Clarabotagent on
              The Graph Network are paying autonomously on-chain in production. Agent Realm&apos;s 6-figure x402
              curve and Travala&apos;s hotel-booking agent integration moved the conversation from &ldquo;endpoints exist&rdquo;
              to &ldquo;agents are routing volume.&rdquo; Cross-chain expansion (Base, Solana, XRPL) removed the
              single-chain friction.
            </p>
            <p>
              <span className="text-[#eef0f5] font-medium">A2A protocol hit 150+ orgs in production.</span>{' '}
              Google, Microsoft, and AWS are all running A2A in production deployments. The MCP vs A2A framing
              that emerged this week — &ldquo;MCP for tools, A2A for teamwork&rdquo; — is the cleanest summary of how
              the agent interface layer is splitting. A London hackathon is scheduled June 13.
            </p>
          </div>
        </section>

        {/* Data bar */}
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4 mb-8">
          <p className="text-[13px] font-medium text-[#7a8296] mb-3">This week in data</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Categories ranked', value: '5' },
              { label: 'MCP servers seeded', value: '15' },
              { label: 'ERC-8004 trust tools', value: '4' },
              { label: 'Autonomous timers live', value: '8' },
            ].map(({ label, value }) => (
              <div key={label} className="rounded border border-white/[0.08] px-3 py-2.5">
                <p className="text-[16px] font-medium font-mono text-[#eef0f5]">{value}</p>
                <p className="text-[12px] text-[#7a8296] mt-0.5">{label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* What shipped */}
        <section className="mb-10">
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">What shipped</h2>
          <ul className="space-y-2 text-[15px] text-[#a3a9b8] leading-relaxed">
            <li>
              <Link href="/rankings/mcp-servers" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">
                /rankings/mcp-servers
              </Link>{' '}
              — MCP Server Index, the 5th category ranking (v1.0-mcp scoring formula)
            </li>
            <li>
              <span className="text-[#eef0f5]">mcp_server_metadata table</span> — tool_count,
              transport_types, registry_listings, npx_install per server
            </li>
            <li>
              <span className="text-[#eef0f5]">agent_score_mcp_server_v1 view</span> — live scoring
              across 5 signals, query via{' '}
              <span className="font-mono text-[#a3a9b8]">/api/mcp/v1?method=get_category_ranking&amp;category=mcp_server</span>
            </li>
            <li>
              <Link href="/api/agents/dataset" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">
                /api/agents/dataset
              </Link>{' '}
              — bulk dataset endpoint (JSON / JSONL / CSV) for all 5 categories, CORS-open
            </li>
            <li>
              Scheduled data-collection automation — signal ingestion and index maintenance now run
              daily without manual refreshes
            </li>
            <li>
              <span className="text-[#a3a9b8]">primary_category check constraint</span> extended to
              include <span className="font-mono text-[#a3a9b8]">&apos;mcp_server&apos;</span> — 5th valid
              category value in the agents table
            </li>
          </ul>
        </section>

        {/* Footer nav */}
        <div className="border-t border-white/[0.08] pt-6 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
          <Link href="/rankings" className="hover:text-[#a3a9b8] transition-colors">All Rankings →</Link>
          <Link href="/rankings/mcp-servers" className="hover:text-[#a3a9b8] transition-colors">MCP Servers →</Link>
          <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">Methodology →</Link>
          <Link href="/blog" className="hover:text-[#a3a9b8] transition-colors">Blog →</Link>
          <a href="/weekly.xml" className="hover:text-[#a3a9b8] transition-colors">RSS →</a>
        </div>

      </main>
    </>
  )
}
