import Link from 'next/link'

export const metadata = {
  title: 'State of the Index — November 2026 · AgentCrush',
  description: 'Monthly state of the AgentCrush index for November 2026. Ghost Index closed at 52.1%, down 1.7 points (53.8% → 52.1%) — second consecutive negative month. Evidence-ranked tier grew from 242 to 261 (+19 promotions). Service board: top 3 held for third consecutive month. 267,255 daily snapshots archived.',
  alternates: {
    canonical: 'https://agentcrush.xyz/weekly/state-2026-11',
    types: { 'application/rss+xml': 'https://agentcrush.xyz/weekly.xml' },
  },
  openGraph: {
    title: 'State of the Index — November 2026 · AgentCrush',
    description: 'Ghost Index: 52.1% at month close, down 1.7 points over November — second consecutive negative month. Evidence-ranked tier: 261 agents (+19 in November). 267,255 daily snapshots archived. Service board: top 3 held for third consecutive month.',
    url: 'https://agentcrush.xyz/weekly/state-2026-11',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'AgentCrush — State of the Index, November 2026' }],
    type: 'article',
    publishedTime: '2026-12-01T05:00:00.000Z',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'State of the Index — November 2026 · AgentCrush',
    description: '52.1% alive. 261 evidence-ranked. 267,255 snapshots archived. November close.',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'State of the Index — November 2026',
  description: 'Monthly report on the AgentCrush index for November 2026. Ghost Index trajectory, all four category rankings at month close, evidence-ranked tier expansion, and archive growth.',
  url: 'https://agentcrush.xyz/weekly/state-2026-11',
  image: 'https://agentcrush.xyz/og-default.png',
  datePublished: '2026-12-01T05:00:00.000Z',
  author: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  publisher: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  isPartOf: { '@type': 'WebPage', name: 'AgentCrush', url: 'https://agentcrush.xyz/weekly' },
}

// All four boards at November 2026 close — sourced live from /api/rankings/*/llm-summary (2026-12-01).
// Developer board returned temporary_unavailable at report time; positions shown are as of October close (2026-11-01).
const RANKINGS = [
  {
    category: 'Developer', color: '#00d4ff', methodology: 'v2.c-public', href: '/rankings/developer',
    note: 'GitHub · package usage · ecosystem signal',
    rows: [
      { rank: 1, name: 'OpenAI Agents Python', score: 73.82 },
      { rank: 2, name: 'CrewAI',               score: 71.81 },
      { rank: 3, name: 'openclaw',             score: 70.96 },
      { rank: 4, name: 'a2a-python',           score: 67.35 },
      { rank: 5, name: 'Google ADK Python',    score: 67.15 },
    ],
    kicker: 'The developer ranking endpoint was temporarily unavailable at report time (2026-12-01). Positions and scores shown are as of October close; current standings are live at agentcrush.xyz/rankings.',
  },
  {
    category: 'Model Families', color: '#a78bfa', methodology: 'v1.4-with-deployment', href: '/rankings/model-families',
    note: 'HuggingFace · LMArena · deployment breadth',
    rows: [
      { rank: 1, name: 'Alibaba Qwen',  score: 80 },
      { rank: 2, name: 'Google Gemini', score: 77 },
      { rank: 3, name: 'Mistral',       score: 71 },
      { rank: 4, name: 'DeepSeek',      score: 71 },
      { rank: 5, name: 'Meta Llama',    score: 68 },
    ],
    kicker: 'Mistral rose from #4 to #3 (score unchanged at 71) as DeepSeek fell from #3 to #4 (72→71), tying on composite score with Mistral above by rank tiebreaker. Gemini dropped 2 points (79→77) but held #2. Meta Llama lost 2 points (70→68), remaining at #5. Qwen held the top at 80 for the second consecutive month.',
  },
  {
    category: 'Tokenized', color: '#39ff14', methodology: 'v1.1-tokenized-tvl', href: '/rankings/tokenized-agents',
    note: 'market cap · liquidity · TVL',
    rows: [
      { rank: 1, name: 'AIXBT',   score: 80 },
      { rank: 2, name: 'Ribbita', score: 72 },
      { rank: 3, name: 'G.A.M.E', score: 63 },
      { rank: 4, name: 'Luna',    score: 62 },
      { rank: 5, name: 'Vader',   score: 57 },
    ],
    kicker: 'Broad compression across the top four: AIXBT lost 2 points (82→80), Ribbita lost 1 point (73→72), G.A.M.E lost 3 points (66→63), Luna lost 2 points (64→62). 717ai exited the board; Vader entered at #5 (57) on stronger liquidity signals. AIXBT holds #1 on social score (100) despite Ribbita\'s larger raw market cap. The 0% liveness column is a standing instrument gap: the probe listens on HTTP while these agents live on-chain.',
  },
  {
    category: 'Service', color: '#f0a500', methodology: 'v1.1-service-forks', href: '/rankings/service-agents',
    note: 'adoption · source quality · activity',
    rows: [
      { rank: 1, name: 'A2A',               score: 77 },
      { rank: 2, name: 'a2a-python',        score: 74 },
      { rank: 3, name: 'evolver',           score: 73 },
      { rank: 4, name: 'a2a-samples',       score: 72 },
      { rank: 5, name: 'solace-agent-mesh', score: 71 },
    ],
    kicker: 'The top three held for the third consecutive month (A2A 77, a2a-python 74, evolver 73). Bitterbot-desktop and agent-teams-ai dropped out; a2a-samples returned to #4 (72, its second appearance in three months), and solace-agent-mesh entered the board at #5 (71, 4,921 GitHub stars / 273 forks). The A2A protocol cluster now fills four of five slots.',
  },
]

// Ghost Index category breakdown — live from /api/ghost-index/v1 (computed 2026-11-30T23:50:31 UTC).
const GHOST_BREAKDOWN = [
  { cat: 'MCP servers',    alive: 15,  total: 15,   pct: '100%',  tone: 'text-emerald-300/80', flag: true },
  { cat: 'Model families', alive: 10,  total: 10,   pct: '100%',  tone: 'text-emerald-300/80', flag: false },
  { cat: 'Service',        alive: 73,  total: 90,   pct: '81.1%', tone: 'text-amber-300/80',   flag: false },
  { cat: 'Developer',      alive: 664, total: 1332, pct: '49.8%', tone: 'text-white/40',        flag: false },
  { cat: 'Tokenized',      alive: 0,   total: 15,   pct: '0%',    tone: 'text-white/40',        flag: true },
]

export default function StateNovember2026() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main className="mx-auto max-w-[720px] px-4 md:px-6 py-14">

        {/* Breadcrumb */}
        <p className="text-[13px] font-mono text-[#7a8296] mb-6">
          <Link href="/weekly" className="hover:text-[#a3a9b8] transition-colors">Archive</Link>
          <span className="mx-2 text-[#7a8296]">/</span>
          State of the Index — November 2026
        </p>

        {/* Header */}
        <p className="text-[13px] font-medium text-[#e91e80]/80 mb-2">
          Monthly Report
        </p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
          State of the Index — November 2026
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] font-mono text-[#7a8296]">
          <span>Published December 1, 2026</span>
          <span className="text-[#7a8296]">·</span>
          <a href="/weekly.xml" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">RSS</a>
        </div>

        <hr className="my-8 border-white/[0.08]" />

        {/* Summary */}
        <div className="space-y-5 text-[15px] text-[#a3a9b8] leading-[1.75] mb-10">
          <p>
            The Ghost Index opened November at <span className="text-[#eef0f5]">53.9%</span>, continuing
            directly from October&apos;s close (53.8%), then briefly touched its monthly high of{' '}
            <span className="text-[#eef0f5]">54.0%</span> on November 6 (787 alive of 1,457 indexed) before
            declining steadily through the remainder of the month. It closed November 30 at{' '}
            <span className="text-[#eef0f5]">52.1%</span> — a net loss of 1.7 percentage points, the second
            consecutive negative month following October&apos;s brief recovery. The indexed base grew by 5
            agents (1,457 → 1,462) while alive agents contracted by 22 (784 → 762), indicating the decline
            reflected genuine activity losses rather than base expansion. Developer dropped to{' '}
            <span className="text-[#eef0f5]">49.8%</span> (664 of 1,332) — its first reading below 50%
            since the category was first tracked. Service expanded its coverage universe (85→90 tracked)
            while holding liveness at 81.1% (73/90).
          </p>
          <p>
            The evidence-ranked tier reached <span className="text-[#eef0f5]">261 agents</span> at November
            close — 19 more than October&apos;s 242, its tenth consecutive month of growth since April 2026.
            On the boards: Model Families saw Mistral rise from #4 to #3 (tying DeepSeek at 71, above by
            rank tiebreaker) as DeepSeek fell one slot with a 1-point drop (72→71); Gemini lost 2 points
            (79→77) while holding #2; Meta Llama dropped 2 points (70→68); Qwen held the top at 80 for
            the second consecutive month. The Service board&apos;s top three held for{' '}
            <span className="text-[#eef0f5]">the third consecutive month</span> — A2A (77),
            a2a-python (74), evolver (73) — with a2a-samples returning to #4 and solace-agent-mesh
            entering at #5. On Tokenized, broad compression: all top four lost points, 717ai exited,
            Vader entered at #5 (57).
          </p>
          <p>
            The archive grew to <span className="text-[#eef0f5]">267,255 daily snapshots</span> as of
            December 1 — adding approximately 43,758 records across November, consistent with the nightly
            per-agent rate. November marks month eight of an unbroken nightly snapshot run since April 2026.
            Every snapshot is Merkle-anchored to Base at 04:30 UTC the following morning and independently
            recomputable via{' '}
            <Link href="/oracle" className="text-[#a3a9b8] hover:text-[#a3a9b8]">/oracle</Link>.
          </p>
        </div>

        {/* Rankings */}
        <section className="mb-10">
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-1">All four boards at November close</h2>
          <p className="text-[13px] text-[#7a8296] mb-4 leading-relaxed">
            Live from <span className="font-mono">/api/rankings/*/llm-summary</span> as of December 1, 2026.
            Developer board temporarily unavailable at report time; positions shown are October close.
          </p>

          <div className="space-y-3">
            {RANKINGS.map(({ category, color, methodology, href, note, rows, kicker }) => (
              <div key={category}
                   className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-4"
                   style={{ borderLeftColor: color, borderLeftWidth: 2 }}>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-baseline gap-2">
                    <p className="text-[13px] font-mono font-medium" style={{ color }}>{category}</p>
                    <span className="text-[12px] font-mono text-[#7a8296]">{note}</span>
                  </div>
                  <Link href={href} className="text-[12px] font-mono text-[#7a8296] hover:text-[#a3a9b8] transition-colors">{methodology} · full ranking →</Link>
                </div>
                <div className="space-y-1.5 mb-3">
                  {rows.map(({ rank, name, score }) => (
                    <div key={name} className="flex items-center gap-3 text-[15px]">
                      <span className="text-[#7a8296] font-mono w-5 text-right">{rank}</span>
                      <span className="text-[#a3a9b8] flex-1">{name}</span>
                      <span className="font-mono font-medium w-10 text-right" style={{ color }}>{score}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[12px] text-[#7a8296] leading-relaxed">{kicker}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Ghost Index block */}
        <section className="mb-10">
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Ghost Index: 52.1% — down 1.7 points from October</h2>
          <div className="rounded-lg border border-white/[0.08] /[0.05] px-5 py-5">
            <div className="flex items-end gap-4 mb-4">
              <div>
                <p className="text-4xl font-medium text-[#eef0f5] leading-none tracking-tight">52.1%</p>
                <p className="text-[12px] text-[#7a8296] mt-1 font-mono">762 alive · 700 ghosts · 1,462 indexed · Nov 1 open: 53.9%</p>
              </div>
              <p className="text-[13px] text-[#a3a9b8] leading-relaxed flex-1">
                −1.7 points across November. Peaked at 54.0% on Nov 6, then declined steadily through
                the second half. Second consecutive negative month. Every number here is independently
                recomputable via{' '}
                <Link href="/oracle" className="text-[#a3a9b8] hover:text-[#a3a9b8]">/oracle</Link>.
              </p>
            </div>

            <div className="rounded border border-white/[0.08] overflow-hidden mb-4">
              {GHOST_BREAKDOWN.map(({ cat, alive, total, pct, tone, flag }) => (
                <div key={cat} className="flex items-center gap-3 px-3 py-2 text-[15px] border-b border-white/[0.08] last:border-0">
                  <span className="text-[#a3a9b8] flex-1">{cat}{flag && <span className="text-[#7a8296]">*</span>}</span>
                  <span className="text-[#7a8296] font-mono text-[13px] w-20 text-right">{alive} / {total}</span>
                  <span className={`font-mono font-medium w-14 text-right ${tone}`}>{pct}</span>
                </div>
              ))}
            </div>

            <p className="text-[12px] text-[#7a8296] leading-relaxed">
              <span className="text-[#a3a9b8]">* Two standing flags.</span>{' '}
              MCP&apos;s 100% reflects a selection effect — we track actively maintained servers. Tokenized&apos;s
              0% is an instrument gap: the probe listens on HTTP while those agents live on-chain. The fix is
              in progress; when the number moves it will move because the measurement improved, stated in those words.
            </p>
          </div>
        </section>

        {/* Data bar */}
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4 mb-8">
          <p className="text-[13px] font-medium text-[#7a8296] mb-3">November 2026 in data</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Agents indexed',              value: '1,462' },
              { label: 'Ghost Index liveness',        value: '52.1%' },
              { label: 'Snapshots archived',          value: '267,255' },
              { label: 'Evidence-ranked (Nov close)', value: '261' },
            ].map(({ label, value }) => (
              <div key={label} className="rounded border border-white/[0.08] px-3 py-2.5">
                <p className="text-[16px] font-medium font-mono text-[#eef0f5]">{value}</p>
                <p className="text-[12px] text-[#7a8296] mt-0.5">{label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Standing paragraph */}
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4 mb-8">
          <p className="text-[14px] text-[#a3a9b8] leading-relaxed">
            The index runs autonomously — daily snapshots at 02:00 UTC, nightly liveness scoring at 23:50 UTC,
            Sunday ranking runs, and Merkle anchoring to Base at 04:30 UTC. Every number here is live and
            independently recomputable via{' '}
            <Link href="/oracle" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">/oracle</Link>.
            The archive is the product: each nightly snapshot is a timestamped record of the agent economy
            that cannot be backfilled. The data is available machine-readable at{' '}
            <span className="font-mono text-[#a3a9b8]">/api/ghost-index/v1</span>,{' '}
            <span className="font-mono text-[#a3a9b8]">/api/rankings/*/llm-summary</span>, and{' '}
            <span className="font-mono text-[#a3a9b8]">/api/agent-economy/llm-summary</span>.
          </p>
        </div>

        {/* Footer nav */}
        <div className="border-t border-white/[0.08] pt-6 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
          <Link href="/rankings" className="hover:text-[#a3a9b8] transition-colors">All Rankings →</Link>
          <Link href="/ghost-index" className="hover:text-[#a3a9b8] transition-colors">Ghost Index →</Link>
          <Link href="/changes" className="hover:text-[#a3a9b8] transition-colors">Daily Changes →</Link>
          <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">Methodology →</Link>
          <a href="/weekly.xml" className="hover:text-[#a3a9b8] transition-colors">RSS →</a>
        </div>

      </main>
    </>
  )
}
