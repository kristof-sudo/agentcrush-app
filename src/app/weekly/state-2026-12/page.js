import Link from 'next/link'

const OG_IMAGE = 'https://agentcrush.xyz/api/og?title=State%20of%20the%20Index%20%E2%80%94%20December%202026&kicker=MONTHLY&kpi=369:evidence-ranked%20agents,51.8%25:liveness&theme=pink'

export const metadata = {
  title: 'State of the Index — December 2026 · AgentCrush',
  description: 'Monthly state of the AgentCrush index for December 2026. The Ghost Index stayed in a 50.9%–52.0% band all month and closed at 51.8%. Scoring rules changed on 27–28 December, so board and tier changes are not like-for-like with November.',
  alternates: {
    canonical: 'https://agentcrush.xyz/weekly/state-2026-12',
    types: { 'application/rss+xml': 'https://agentcrush.xyz/weekly.xml' },
  },
  openGraph: {
    title: 'State of the Index — December 2026 · AgentCrush',
    description: 'Ghost Index: 51.8% at month close, inside a 50.9%–52.0% band for the whole month. 369 agents evidence-ranked under the new scoring rules. Limitations stated on the page.',
    url: 'https://agentcrush.xyz/weekly/state-2026-12',
    siteName: 'AgentCrush',
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'AgentCrush — State of the Index, December 2026' }],
    type: 'article',
    publishedTime: '2027-01-01T05:00:00.000Z',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'State of the Index — December 2026 · AgentCrush',
    description: '51.8% alive at December close, in a 50.9%–52.0% band all month. 369 evidence-ranked.',
    images: [OG_IMAGE],
  },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'State of the Index — December 2026',
  description: 'Monthly report on the AgentCrush index for December 2026: Ghost Index trajectory, all four category boards at month close, and the limits of what the data shows.',
  url: 'https://agentcrush.xyz/weekly/state-2026-12',
  image: OG_IMAGE,
  datePublished: '2027-01-01T05:00:00.000Z',
  author: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  publisher: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  isPartOf: { '@type': 'WebPage', name: 'AgentCrush', url: 'https://agentcrush.xyz/weekly' },
}

// All four boards, top 5 — live from /api/rankings/<category>/llm-summary?limit=5 on 2027-01-01 05:04 UTC.
// "Was" values are the November report's figures (/weekly/state-2026-11).
const RANKINGS = [
  {
    category: 'Developer', color: '#00d4ff', methodology: 'v2.d-measured-only', href: '/rankings',
    note: 'GitHub · package usage · ecosystem signal',
    rows: [
      { rank: 1, name: 'OpenClaw Agents',       score: 75.31 },
      { rank: 2, name: 'openai-agents-python',  score: 74.38 },
      { rank: 3, name: 'DSPy Agents',           score: 72.71 },
      { rank: 4, name: 'CrewAI',                score: 70.69 },
      { rank: 5, name: 'adk-python',            score: 70.64 },
    ],
    kicker: 'OpenClaw Agents is #1 at 75.31; in the November report it was #3 at 70.96 and OpenAI Agents Python was #1 at 73.82. DSPy Agents is new in the top five. The method changed from v2.c-public to v2.d-measured-only on 27–28 December, so these moves are not a like-for-like month of change.',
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
    kicker: 'Identical to November in every rank and score. Do not read that as stability: the endpoint reports this board as last updated in 2026-05, so the scores are a stale reading, not a December measurement.',
  },
  {
    category: 'Tokenized', color: '#39ff14', methodology: 'v1.1-tokenized-tvl', href: '/rankings/tokenized-agents',
    note: 'market cap · liquidity · TVL',
    rows: [
      { rank: 1, name: 'Ribbita', score: 71 },
      { rank: 2, name: 'AIXBT',   score: 65 },
      { rank: 3, name: 'G.A.M.E', score: 63 },
      { rank: 4, name: 'Luna',    score: 62 },
      { rank: 5, name: 'Vader',   score: 59 },
    ],
    kicker: 'Ribbita took #1 (71, was 72 at #2) as AIXBT fell from 80 to 65, the largest single-agent score move on any board this month. We have not established the cause, so we do not offer one. G.A.M.E (63) and Luna (62) are unchanged; Vader 57 → 59.',
  },
  {
    category: 'Service', color: '#f0a500', methodology: 'v1.1-service-forks', href: '/rankings/service-agents',
    note: 'adoption · source quality · activity',
    rows: [
      { rank: 1, name: 'A2A',               score: 77 },
      { rank: 2, name: 'a2a-python',        score: 75 },
      { rank: 3, name: 'evolver',           score: 73 },
      { rank: 4, name: 'a2a-samples',       score: 72 },
      { rank: 5, name: 'solace-agent-mesh', score: 70 },
    ],
    kicker: 'Same five agents in the same order as November, for a fourth consecutive month at the top three. Scores moved by one point at most: a2a-python 74 → 75, solace-agent-mesh 71 → 70.',
  },
]

// Ghost Index category readings — live from /api/ghost-index/v1 (computed 2026-12-31T23:50:05 UTC).
// November values are from the November report. Alive / total counts are not published by the API, so none are shown.
const GHOST_BREAKDOWN = [
  { cat: 'MCP servers',    pct: '100%',  was: '100%',  tone: 'text-emerald-300/80', flag: true },
  { cat: 'Model families', pct: '100%',  was: '100%',  tone: 'text-emerald-300/80', flag: true },
  { cat: 'Service',        pct: '74.1%', was: '81.1%', tone: 'text-amber-300/80',   flag: false },
  { cat: 'Developer',      pct: '49.1%', was: '49.8%', tone: 'text-white/40',        flag: false },
  { cat: 'Tokenized',      pct: '0%',    was: '0%',    tone: 'text-white/40',        flag: true },
]

export default function StateDecember2026() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main className="mx-auto max-w-[720px] px-4 md:px-6 py-14">

        {/* Breadcrumb */}
        <p className="text-[13px] font-mono text-[#7a8296] mb-6">
          <Link href="/weekly" className="hover:text-[#a3a9b8] transition-colors">Archive</Link>
          <span className="mx-2 text-[#7a8296]">/</span>
          State of the Index — December 2026
        </p>

        {/* Header */}
        <p className="text-[13px] font-medium text-[#e91e80]/80 mb-2">
          Monthly Report
        </p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
          State of the Index — December 2026
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] font-mono text-[#7a8296]">
          <span>Published January 1, 2027</span>
          <span className="text-[#7a8296]">·</span>
          <a href="/weekly.xml" className="text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">RSS</a>
        </div>

        <hr className="my-8 border-white/[0.08]" />

        {/* Summary */}
        <div className="space-y-5 text-[15px] text-[#a3a9b8] leading-[1.75] mb-10">
          <p>
            The Ghost Index spent December in a narrow band. Across the 30 daily readings in the
            history window (December 2 to December 31) it ranged from{' '}
            <span className="text-[#eef0f5]">50.9%</span> (December 9) to{' '}
            <span className="text-[#eef0f5]">52.0%</span> (December 28 and 30). It started that window at{' '}
            <span className="text-[#eef0f5]">51.9%</span>, dipped to 50.9–51.1% between December 7 and 11,
            recovered to 51.5–52.0% from December 15, and closed December 31 at{' '}
            <span className="text-[#eef0f5]">51.8%</span>, up 0.2 points on a week earlier. The November report
            closed at 52.1%, so the month is about 0.3 points lower at the end. Daily readings move by up to
            0.4 points, so we do not call that a trend.
          </p>
          <p>
            Two things prevent a clean month-over-month reading. First, the scoring rules changed on 27–28
            December: every agent is now scored from measured signals only, and the number of agents ranked on
            enough evidence is <span className="text-[#eef0f5]">369</span> on the public endpoint today against
            261 in the November report. That rise comes mostly from the rule change, not from a month of
            growth. Second, on December 31 our daily job&apos;s duplicate entries were archived, so the last
            reading sits on a slightly different population from the first. Both are described under
            Limitations.
          </p>
          <p>
            On the boards, the Service top five is unchanged in order with one-point score moves, and the
            Model Families board is unchanged because its underlying reading is from May. The Developer board
            reshuffled under its new method. On Tokenized, AIXBT&apos;s score fell from 80 to 65 and Ribbita
            took #1; we have not established why. We report what the endpoints show and mark what we could not
            measure or explain.
          </p>
        </div>

        {/* Rankings */}
        <section className="mb-10">
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-1">All four boards, top five</h2>
          <p className="text-[13px] text-[#7a8296] mb-4 leading-relaxed">
            Live from <span className="font-mono">/api/rankings/*/llm-summary</span> on January 1, 2027, 05:04 UTC.
            &ldquo;November&rdquo; figures are taken from the{' '}
            <Link href="/weekly/state-2026-11" className="underline underline-offset-2">November report</Link>.
          </p>

          <div className="space-y-3">
            {RANKINGS.map(({ category, color, methodology, href, note, rows, kicker }) => (
              <div key={category}
                   className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-4"
                   style={{ borderLeftColor: color, borderLeftWidth: 2 }}>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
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
                      <span className="font-mono font-medium w-12 text-right" style={{ color }}>{score}</span>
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
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Ghost Index: 51.8% at December close</h2>
          <div className="rounded-lg border border-white/[0.08] px-4 md:px-5 py-5">
            <div className="flex flex-wrap items-end gap-4 mb-4">
              <div>
                <p className="text-4xl font-medium text-[#eef0f5] leading-none tracking-tight">51.8%</p>
                <p className="text-[12px] text-[#7a8296] mt-1 font-mono">computed 2026-12-31 23:50 UTC · +0.2 pts vs 7 days earlier</p>
              </div>
              <p className="text-[13px] text-[#a3a9b8] leading-relaxed flex-1 min-w-[220px]">
                Monthly range 50.9%–52.0%. November closed at 52.1%. Alive means an active status or an
                activity signal in the last 30 days; everything else is counted as a ghost.
              </p>
            </div>

            <div className="rounded border border-white/[0.08] overflow-hidden mb-4">
              <div className="flex items-center gap-3 px-3 py-2 text-[12px] font-mono text-[#7a8296] border-b border-white/[0.08]">
                <span className="flex-1">Category</span>
                <span className="w-16 text-right">Nov close</span>
                <span className="w-16 text-right">Dec 31</span>
              </div>
              {GHOST_BREAKDOWN.map(({ cat, pct, was, tone, flag }) => (
                <div key={cat} className="flex items-center gap-3 px-3 py-2 text-[15px] border-b border-white/[0.08] last:border-0">
                  <span className="text-[#a3a9b8] flex-1">{cat}{flag && <span className="text-[#7a8296]">*</span>}</span>
                  <span className="text-[#7a8296] font-mono text-[13px] w-16 text-right">{was}</span>
                  <span className={`font-mono font-medium w-16 text-right ${tone}`}>{pct}</span>
                </div>
              ))}
            </div>

            <p className="text-[12px] text-[#7a8296] leading-relaxed">
              <span className="text-[#a3a9b8]">* Read with care.</span>{' '}
              MCP servers and model families at 100% reflect selection: we track maintained entries. Tokenized
              at 0% is a measurement gap, not a finding — the ghost-index page now shows a dash for it while the
              JSON endpoint still returns 0. Service fell from 81.1% to 74.1%; we cannot say how much of that is
              agents going quiet and how much is the clean-up of duplicate entries and the new scoring rules.
              Alive and total counts per category are not exposed by the public endpoint, so they are not shown.
            </p>
          </div>
        </section>

        {/* Data bar */}
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 md:px-5 py-4 mb-8">
          <p className="text-[13px] font-medium text-[#7a8296] mb-3">December 2026 in data</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Ghost Index, Dec 31',               value: '51.8%' },
              { label: 'Monthly range',                     value: '50.9–52.0%' },
              { label: 'Evidence-ranked (new rules)',       value: '369' },
              { label: 'Daily readings in the window',      value: '30' },
            ].map(({ label, value }) => (
              <div key={label} className="rounded border border-white/[0.08] px-3 py-2.5">
                <p className="text-[16px] font-medium font-mono text-[#eef0f5]">{value}</p>
                <p className="text-[12px] text-[#7a8296] mt-0.5">{label}</p>
              </div>
            ))}
          </div>
          <p className="text-[12px] text-[#7a8296] mt-3 leading-relaxed">
            Total indexed agents, the archive&apos;s snapshot count and this month&apos;s tier promotions could not be
            read from a public endpoint at report time. We leave them out rather than estimate them.
          </p>
        </div>

        {/* Standing paragraph */}
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 md:px-5 py-4 mb-8">
          <p className="text-[14px] text-[#a3a9b8] leading-relaxed">
            Every day we save a snapshot of the index, check agent liveness each night at 23:50 UTC, and run
            scoring every Sunday. Each day&apos;s snapshot (agent ID, rank, score and liveness) is fingerprinted
            on Base and can be recomputed through{' '}
            <Link href="/oracle" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">/oracle</Link>.
            The anchor covers those four fields only. It does not cover any other figure on this page.
            Machine-readable data is at{' '}
            <span className="font-mono text-[#a3a9b8]">/api/ghost-index/v1</span>,{' '}
            <span className="font-mono text-[#a3a9b8]">/api/rankings/*/llm-summary</span> and{' '}
            <span className="font-mono text-[#a3a9b8]">/api/agent-economy/llm-summary</span>.
          </p>
        </div>

        {/* Limitations */}
        <section className="mb-10" id="limitations">
          <h2 className="text-[17px] font-medium text-[#eef0f5] mb-3">Limitations</h2>
          <ul className="space-y-3 text-[14px] text-[#a3a9b8] leading-relaxed list-disc pl-5">
            <li>
              <span className="text-[#eef0f5]">Coverage and gaps.</span> The daily archive began in April 2026;
              days before that are not archived, and there was a gap between 2026-05-16 and 2026-05-21. The
              ERC-8004 source was stale from about 2026-06-19 until backfilled. The liveness history used on this
              page covers December 2 to December 31 only; it has no December 1 reading, so the month-open figure
              is taken from the November report (52.1% at close).
            </li>
            <li>
              <span className="text-[#eef0f5]">Scoring rules changed mid-month.</span> On 27–28 December every
              agent moved to scoring from measured signals only, and the number of agents ranked on enough
              evidence rose as a result. The per-category counts on{' '}
              <span className="font-mono">/api/agent-economy/llm-summary</span> (6, 16, 133 and 385) do not sum
              to its 369 total; we have not yet found why, so treat 369 as the endpoint&apos;s headline figure, not a
              reconciled one. The Developer board changed method (v2.c-public to v2.d-measured-only), so its
              December ranks cannot be set against November as movement.
            </li>
            <li>
              <span className="text-[#eef0f5]">Duplicate entries.</span> Our own daily job had added copies of
              some entries in late December. On December 31 they were archived and one project was listed again.
              The closing Ghost Index reading follows that clean-up; earlier readings do not.
            </li>
            <li>
              <span className="text-[#eef0f5]">Sample selection.</span> The index is not a census of the agent
              economy. Agents enter from GitHub, Virtuals, Agentverse, ERC-8004 and direct submissions, so it
              reflects what those sources list and what people submit. The index grew over the months, and
              its composition changed with it; a change in a percentage can come from who was added.
            </li>
            <li>
              <span className="text-[#eef0f5]">Observed inactivity is not business failure.</span> A ghost is an
              agent with no public activity signal in 30 days. We observe signals, not businesses: an agent running
              privately, or one that simply does not publish, counts as inactive. Liveness is a lower bound.
            </li>
            <li>
              <span className="text-[#eef0f5]">Disappearance is not inactivity.</span> An entry delisted or removed
              from its source is a different event from an entry that is still listed but shows no signal. This
              page does not separate the two.
            </li>
            <li>
              <span className="text-[#eef0f5]">Stale or missing sources.</span> The Model Families board reports
              a last update of 2026-05, so its scores are not December measurements. Tokenized liveness is 0%
              because we do not yet collect an activity signal for on-chain tokenized agents.
            </li>
            <li>
              <span className="text-[#eef0f5]">Scope of the anchor.</span> The Base anchor proves what each day&apos;s
              snapshot contained (agent ID, rank, score, liveness). It does not prove that the underlying
              signals were right, and it does not cover the numbers in this report other than through those fields.
            </li>
          </ul>
        </section>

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
