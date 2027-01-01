import { MODEL_FAMILY_DATA_NOTE } from '@/lib/modelFamilyData'
import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'
import { RULES_TEXT, DEVELOPER_LIMITATIONS } from '@/lib/scoringRules'
import { VERDICT_RULE } from '@/lib/verdict'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Methodology · AgentCrush',
  description:
    'How AgentCrush ranks AI agents across 5 category rankings: model families, tokenized agents, service agents, developer agents. Per-category methodologies with full signal disclosure, weights, formulas, and scope notes.',
  alternates: { canonical: 'https://agentcrush.xyz/methodology' },
  openGraph: {
    title: 'AgentCrush Methodology',
    description: 'Per-category scoring methodologies for the agent economy. Transparent signals, weights, and evidence-ready rules.',
    url: 'https://agentcrush.xyz/methodology',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og/methodology.png', width: 1200, height: 630, alt: 'AgentCrush Methodology' }],
    type: 'article',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush Methodology',
    description: 'Per-category scoring methodologies for the agent economy.',
    images: ['https://agentcrush.xyz/og/methodology.png'],
  },
}

// ─── Canonical methodology spec (mirrors MCP server's METHODOLOGY constant) ──

const METHODOLOGY = [
  {
    slug: 'model_family',
    name: 'Model Families',
    page: '/rankings/model-families',
    accent: 'violet',
    version: 'v1.4-with-deployment',
    description:
      'Scores model families (Hermes, Llama, Mistral, Qwen, DeepSeek, etc.) on adoption, capability, downstream usage, research impact, and cross-protocol agent-economy deployment.',
    signals: [
      { label: 'HuggingFace',     weight: 30, note: 'Downloads, likes, recency, breadth, top-model — aggregated by author.', formula: 'Weighted basket of 5 sub-scores' },
      { label: 'LMArena',         weight: 25, note: 'Bradley-Terry capability score from chat.lmarena.ai.', formula: 'LEAST(100, ROUND((MAX(arena_score) − 700) / 8))' },
      { label: 'HF Derivatives',  weight: 20, note: 'Fine-tunes / downstream models per base, counted from tags.', formula: 'LEAST(100, ROUND(LOG10(SUM(derivatives_count)) × 25))' },
      { label: 'Paper Citations', weight: 15, note: 'Semantic Scholar citation counts on canonical lab papers.', formula: 'LEAST(100, ROUND(LOG10(SUM(citation_count)) × 16))' },
      { label: 'Deployment',      weight: 10, note: 'Cross-protocol agent-economy mentions across 6 source tables.', formula: 'LEAST(100, ROUND(LOG10(SUM(deployment_count)) × 30))' },
    ],
    rule: '3 of 5 signals AND ≥1 capability signal (derivatives, LMArena, citations, or deployment).',
    limitations: [
      `${MODEL_FAMILY_DATA_NOTE} The sources stopped updating.`,
      'Covers the big-10 model families (OpenAI, Claude, Gemini, Llama, Qwen, DeepSeek, Mistral, Grok, Cohere, Hermes). New families enter the view as soon as they leave public signals.',
      'Paper citations follow Semantic Scholar indexing — recently published papers can take weeks to register.',
      'Deployment counts measure family-level adoption breadth, not deployment of one specific variant. Read them as reach, not precision.',
    ],
    changelog: [
      { version: 'v1.4-with-deployment', date: 'May 2026', summary: 'Added deployment signal (10%) sourcing 6 agent-economy tables. HuggingFace 35% → 30%, LMArena 30% → 25%.' },
      { version: 'v1.3-with-citations',  date: 'Apr 2026', summary: 'Added paper citations via Semantic Scholar (15%). HF Derivatives 25% → 20%.' },
      { version: 'v1.2',                 date: 'Apr 2026', summary: 'Added HuggingFace derivatives signal (downstream model count by base). Full 5-signal structure established.' },
      { version: 'v1.1',                 date: 'Mar 2026', summary: 'Added LMArena Bradley-Terry capability scores. First external quality signal.' },
      { version: 'v1.0',                 date: 'Feb 2026', summary: 'Initial model-family methodology. HuggingFace adoption only. Established log-scaled scoring pattern.' },
    ],
  },
  {
    slug: 'tokenized',
    name: 'Tokenized Agents',
    page: '/rankings/tokenized-agents',
    accent: 'pink',
    version: 'v1.1-tokenized-tvl',
    description:
      'Scores tokenized AI agents (Virtuals Protocol, etc.) economics-first: market cap, on-chain liquidity, holder distribution, capital locked, plus social visibility.',
    signals: [
      { label: 'Market Cap',           weight: 25, note: 'USD market cap, log-scaled.', formula: 'LEAST(100, ROUND(LOG10(market_cap_usd) × 12))' },
      { label: 'Liquidity + Volume',   weight: 20, note: 'On-chain liquidity (65%) + 24h volume (35%). Anti-honeypot weighting.', formula: 'liquidity_score × 0.65 + volume_score × 0.35' },
      { label: 'Holders',              weight: 15, note: 'Holder count (55%) + inverse top-10 concentration (45%).', formula: 'holders_count_score × 0.55 + (100 − top10_pct) × 0.45' },
      { label: 'Price Momentum 24h',   weight: 10, note: 'Bounded around neutral 50. Extreme volatility (>±100%) treated neutral.', formula: 'GREATEST(0, LEAST(100, 50 + price_change_pct))' },
      { label: 'TVL',                  weight: 15, note: 'Total value locked in token contracts. Capital commitment beyond market cap.', formula: 'LEAST(100, ROUND(LOG10(tvl_usd) × 14))' },
      { label: 'Social Visibility',    weight: 15, note: 'Not measured yet, so it adds nothing. It was a hand-set flag on one agent until 27 December 2026.', formula: 'currently NULL' },
    ],
    rule: '3 of 6 signals AND ≥1 economic signal (mc, liquidity, holders, or TVL > 0).',
    limitations: [
      'Coverage today: Virtuals Protocol (16 evidence-ranked). Additional tokenized ecosystems are on the integration roadmap.',
      'The social signal is not measured yet and is empty for every agent.',
      'Cross-protocol presence is tracked but unweighted until the signal has enough ecosystem coverage to be meaningful.',
    ],
    changelog: [
      { version: 'v1.1-tokenized-tvl', date: 'May 2026', summary: 'Added TVL signal (15%). Liquidity + Volume weight 25% → 20%. Agents with capital locked beyond market cap gained.' },
      { version: 'v1.0-tokenized-v0',  date: 'May 2026', summary: 'Initial tokenized methodology. 6-signal economics-first scoring. Social placeholder binary flag.' },
    ],
  },
  {
    slug: 'service',
    name: 'Service Agents',
    page: '/rankings/service-agents',
    accent: 'cyan',
    version: 'v1.1-service-forks',
    description:
      'Scores service agents (A2A protocol, Agentverse, x402, ERC-8004) on adoption, source quality, activity recency, protocol breadth, fork engagement.',
    signals: [
      { label: 'Adoption',           weight: 25, note: 'GitHub stars (A2A) OR Agentverse interactions. Log-scaled. Higher of the two wins.', formula: 'GREATEST(stars_log×18, interactions_log×22)' },
      { label: 'Source Quality',     weight: 20, note: 'A2A signal_strength (0-100) OR Agentverse rating × 20.', formula: 'GREATEST(a2a_signal_strength, ROUND(av_rating × 20))' },
      { label: 'Activity Recency',   weight: 15, note: 'Age-decay since most recent push or last-seen. Recent = high score.', formula: 'Time-bucketed: 7d→100, 30d→80, 90d→60, 180d→40, 365d→20' },
      { label: 'Protocol Breadth',   weight: 15, note: 'Count of declared protocols/topics × 25.', formula: 'LEAST(100, COUNT(protocols) × 25)' },
      { label: 'Forks',              weight: 15, note: 'GitHub forks, log-scaled. Forks measure active engagement vs passive starring.', formula: 'LEAST(100, ROUND(LOG10(forks) × 22))' },
      { label: 'Discourse / Social', weight: 10, note: 'v1.2 will integrate X + Farcaster mention volume for service agents.', formula: 'currently NULL (placeholder)' },
    ],
    rule: '3 of 6 signals AND ≥1 adoption signal (stars > 0, interactions > 0, or forks > 0).',
    limitations: [
      'Sources today: A2A protocol crawl (28 agents). Agentverse is paused since 27 December 2026 (Fetch.ai\'s terms do not allow automated access) and adds nothing to the scores.',
      'Roadmap v1.2: ERC-8004 registry (29K agents) and Bazaar x402 endpoints (46K) join as additional service surfaces.',
      'Cross-protocol presence is tracked but unweighted in the v1.1 composite.',
      'ERC-8004 registry population counts (e.g. "325K agents registered") are self-reported by protocol operators. AgentCrush indexes individual agents against ERC-8004 via 8004scan, but has not independently audited the on-chain registry size. The /api/trust/evaluate endpoint notes this via erc8004_count_unverified (informational, not a risk flag) for agents with a confirmed ERC-8004 registration.',
    ],
    changelog: [
      { version: 'v1.1-service-forks', date: 'Jan 2027', summary: 'Archived copies of a project (old duplicates, copies of renamed repositories) no longer take a place in this ranking. Formula and weights unchanged; past days keep the ranks they had.' },
      { version: 'v1.1-service-forks', date: 'May 2026', summary: 'Added Forks signal (15%). Measures active engagement vs passive starring. Adoption signal recalibrated.' },
      { version: 'v1.0-service-v0',    date: 'May 2026', summary: 'Initial service-agent methodology. 6-signal composite. Discourse signal placeholder.' },
    ],
  },
  {
    slug: 'developer',
    name: 'Developer Agents',
    page: '/rankings',
    accent: 'green',
    version: 'v2.d-measured-only',
    description:
      'Scores developer agents (frameworks, runtimes, dev tools) on five measured sources: GitHub activity, package usage, dependency adoption, docs quality and Hacker News discussion.',
    signals: [
      { label: 'GitHub Activity',     weight: 20, note: 'Stars, forks, how recent the last push is, and whether there are releases.', formula: 'log-scaled stars (60) + forks (20) + recency (15) + release (5)' },
      { label: 'Package Usage',       weight: 20, note: 'npm / PyPI download volume.', formula: 'log-scaled per ecosystem' },
      { label: 'Dependency Adoption', weight: 15, note: 'How many other projects depend on this.', formula: 'log-scaled count' },
      { label: 'Docs Quality',        weight: 10, note: 'README depth, API docs, examples coverage.', formula: 'composite 0-100' },
      { label: 'Discourse (HN)',      weight: 10, note: 'Hacker News story / comment activity.', formula: 'log-scaled' },
      { label: 'Retired inputs',      weight: 15, note: 'Hand-linked relationships and claim status. Not measurements, so the same for every agent.', formula: '20 of 100 for everyone' },
    ],
    rule: RULES_TEXT.evidence,
    limitations: DEVELOPER_LIMITATIONS,
    changelog: [
      { version: 'v2.d-measured-only', date: 'Jan 2027', summary: 'Archived copies of a project (old duplicates, copies of renamed repositories) no longer take a place in this ranking. Formula and weights unchanged; past days keep the ranks they had.' },
      { version: 'v2.d-measured-only', date: 'Dec 2026', summary: 'Hand-linked relationships and claim status no longer count. One evidence rule for every agent, applied in both directions. Weights published: they were fixed, not set per agent as this page used to say.' },
      { version: 'v2.c-public', date: 'May 2026', summary: 'Public-rank normalization via active_weight_total. evidence gate on weight coverage.' },
      { version: 'v2.b',        date: 'Apr 2026', summary: 'Added docs_quality signal. HN discourse signal. Trust signals from registry context.' },
      { version: 'v2.a',        date: 'Apr 2026', summary: 'GitHub + package + dependency basket. Dependency-weighted strength scoring.' },
    ],
  },
  {
    slug: 'agent_payments_stack',
    name: 'Agent Payments Stack',
    page: '/rankings/agent-payments-stack',
    accent: 'amber',
    version: 'v1.0-aps',
    description:
      'A 6-layer map of the agent payments infrastructure — settlement, wallets, routing, protocol, governance, application. Scores projects (companies, protocols, standards) by stack depth. Inspired by Keyrock "Who Pays the Agent?" (May 2026), kept live and methodology-disclosed.',
    signals: [
      { label: 'L0 Settlement',  weight: 4, note: 'Settlement chain or network (Base, Solana, XRPL, Tempo, VisaNet).', formula: 'presence × 4' },
      { label: 'L1 Wallets',     weight: 3, note: 'Agent key management + policy-gated signing (AgentKit, Safe, Privy).', formula: 'presence × 3' },
      { label: 'L2 Routing',     weight: 2, note: 'Cross-chain bridging + abstraction (CCTP, deBridge, LayerZero).', formula: 'presence × 2' },
      { label: 'L3 Protocol',    weight: 4, note: 'Payment protocol definition (x402, MPP, AP2, ACP, Nanopayments).', formula: 'presence × 4' },
      { label: 'L4 Governance',  weight: 5, note: 'Authorisation, compliance, identity. Highest weight — hardest to replicate.', formula: 'presence × 5' },
      { label: 'L5 Application', weight: 3, note: 'Frameworks, marketplaces, autonomous services (Virtuals, ElizaOS, Olas).', formula: 'presence × 3' },
    ],
    rule: 'All tracked projects are displayed. No evidence-ready gate — layer coverage is the qualification.',
    limitations: [
      'This is a project taxonomy, not an agent ranking — entries are companies, protocols, and standards.',
      'Layer coverage is determined by documented public evidence only; self-reporting is not accepted.',
      'Scores here are not comparable across categories — the maximum is 21 (all 6 layers covered).',
      'Source: Keyrock "Who Pays the Agent?" (May 2026), extended and kept live by AgentCrush.',
    ],
    changelog: [
      { version: 'v1.0-aps', date: 'May 2026', summary: 'Initial Agent Payments Stack methodology. 6-layer map, 38 projects. Layer weights: L4 Governance highest (5) as hardest to replicate.' },
    ],
  },
]

// ─── Server-side counts for accurate display ────────────────────────────────

async function fetchCounts() {
  const supabase = supabaseAnon()
  const out = {}

  // model_family
  const { count: mfTotal } = await supabase.from('agent_score_model_family_v1').select('agent_id', { count: 'exact', head: true })
  const { count: mfER } = await supabase.from('agent_score_model_family_v1').select('agent_id', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true)
  out.model_family = { total: mfTotal ?? 0, evidence_ranked: mfER ?? 0 }

  const { count: tkTotal } = await supabase.from('agent_score_tokenized_v1').select('agent_id', { count: 'exact', head: true })
  const { count: tkER } = await supabase.from('agent_score_tokenized_v1').select('agent_id', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true)
  out.tokenized = { total: tkTotal ?? 0, evidence_ranked: tkER ?? 0 }

  const { count: svcTotal } = await supabase.from('agent_score_service_v1').select('agent_id', { count: 'exact', head: true })
  const { count: svcER } = await supabase.from('agent_score_service_v1').select('agent_id', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true)
  out.service = { total: svcTotal ?? 0, evidence_ranked: svcER ?? 0 }

  const { count: devTotal } = await supabase.from('agents').select('id', { count: 'exact', head: true }).eq('primary_category', 'developer')
  const { count: devER } = await supabase.from('agent_score_v2_top50_public_candidate').select('handle', { count: 'exact', head: true }).eq('evidence_ready_for_public_rank', true)
  out.developer = { total: devTotal ?? 0, evidence_ranked: devER ?? 0 }

  return out
}

function AccentDot({ accent }) {
  const map = {
    violet: 'bg-violet-400',
    pink: 'bg-pink-400',
    cyan: 'bg-cyan-400',
    green: 'bg-emerald-400',
    amber: 'bg-amber-400',
  }
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${map[accent] || 'bg-white/50'}`} />
}

async function fetchLatestProof() {
  try {
    const { data } = await supabaseAnon()
      .from('proof_of_index')
      .select('snapshot_date, digest_sha256, record_count, tx_hash, status')
      .order('snapshot_date', { ascending: false })
      .limit(1)
      .maybeSingle()
    return data ?? null
  } catch {
    return null
  }
}

export default async function MethodologyHubPage() {
  const proof = await fetchLatestProof()

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': 'https://agentcrush.xyz/methodology',
    name: 'AgentCrush Evidence-Ranked Index',
    description: 'Multi-signal agent reputation methodologies across 5 categories: model families (v1.4), tokenized agents (v1.1), service agents (v1.1), developer agents (v2.d). It covers the signals, formulas, evidence-ready rules and scope notes of each category.',
    url: 'https://agentcrush.xyz/methodology',
    keywords: ['AI agents', 'agent ranking', 'agent economy', 'multi-signal scoring', 'evidence-ranked', 'methodology', 'model families', 'tokenized agents', 'service agents'],
    creator: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
    publisher: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
    dateModified: '2026-12-28',
    license: 'https://agentcrush.xyz/terms',
    isAccessibleForFree: true,
    distribution: [
      { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: 'https://agentcrush.xyz/api/agent-economy/llm-summary', description: 'Market-level summary across all 5 categories' },
      { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: 'https://agentcrush.xyz/api/methodology/model_family/llm-summary', description: 'Model-family methodology breakdown' },
      { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: 'https://agentcrush.xyz/.well-known/mcp.json', description: 'MCP server discovery manifest' },
    ],
    measurementTechnique: 'Multi-signal scoring with category-specific weights. Per-category methodology versions (v1.4 / v1.1 / v2.d). Evidence-ready rule: 3+ of N signals AND ≥1 capability signal.',
    variableMeasured: [
      'HuggingFace adoption signals (downloads, likes, recency, breadth, top-model)',
      'LMArena Bradley-Terry capability scores',
      'HuggingFace derivatives (downstream model count)',
      'Paper citations (Semantic Scholar)',
      'Cross-protocol deployment mentions',
      'Token market cap, liquidity, TVL, holders, momentum',
      'GitHub activity, package usage, dependency adoption, docs quality, discourse',
    ],
  }

  return (
    <main className="mx-auto max-w-[720px] px-4 md:px-6 py-14">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <p className="text-[13px] font-mono text-[#7a8296] mb-6">
        <Link href="/" className="hover:text-[#a3a9b8] transition-colors">Home</Link>
        <span className="mx-2 text-[#7a8296]">/</span>
        Methodology
      </p>

      <div className="mb-10">
        <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">
          The methodology
        </p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
          How AgentCrush ranks the agent economy
        </h1>
        <p className="text-[15px] text-[#a3a9b8] max-w-2xl leading-relaxed">
          AgentCrush is the background check for AI agents. We don&apos;t pick winners: we publish the evidence and explain the signals behind each ranking. Different agent categories leave different evidence trails, so we run <span className="text-[#eef0f5]">four category-specific methodologies</span>, each with its own signal sources, weights, and evidence-ready rule.
        </p>
      </div>

      {/* Key principles */}
      <section className="mb-10">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Principles</h2>
        <div className="space-y-4 text-[15px] text-[#a3a9b8] leading-relaxed">
          <p>
            <span className="text-[#eef0f5] font-medium">Multi-signal corroboration.</span> No agent is evidence-ranked on a single signal. Every category requires at least 3 of N signals available, AND at least one of those signals must be a <em>capability</em> signal — not just popularity. Downloads and stars are vanity metrics on their own.
          </p>
          <p>
            <span className="text-[#eef0f5] font-medium">Per-category methodology.</span> A model family leaves HuggingFace downloads and LMArena scores; a tokenized agent leaves on-chain liquidity and holder distribution; a service agent leaves GitHub forks and Agentverse interactions. Running one universal scoring function across all of them would average away the truth.
          </p>
          <p>
            <span className="text-[#eef0f5] font-medium">Methodology travels with data.</span> Every category page publishes its full signal set, weights, formulas, evidence-ready rule, and scope notes. The same methodology is exposed via our <Link href="/api/mcp/v1" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">MCP server</Link> so LLMs querying AgentCrush can correctly explain HOW a ranking was computed — not just what it is.
          </p>
          <p>
            <span className="text-[#eef0f5] font-medium">Honest gaps.</span> Where a signal isn&apos;t yet populated for an agent (no LMArena coverage, no citations indexed, etc.), the methodology returns NULL — not 0. That distinction matters: NULL means &quot;unmeasured,&quot; 0 means &quot;measured at zero.&quot; The composite weights unmeasured signals as missing rather than failing.
          </p>
        </div>
      </section>

      {/* The rules every agent is held to */}
      <section id="rules" className="mb-10 scroll-mt-24">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-2">The same rules for every agent</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-4">
          These rules use measured data only. There are no exceptions, for small projects or for OpenAI, Google and Anthropic, and nobody can pay for a better result.
        </p>
        <div className="rounded-xl border border-white/[0.08] bg-[#11141c] overflow-hidden divide-y divide-white/[0.06]">
          {['rank', 'unranked', 'active', 'evidence', 'verified'].map((key) => {
            const [term, ...rest] = RULES_TEXT[key].split(': ')
            const label = rest.length ? term : 'Unranked'
            const text = rest.length ? rest.join(': ') : term
            return (
              <div key={key} className="px-4 py-3 md:grid md:grid-cols-[150px_1fr] md:gap-4">
                <p className="text-[15px] font-medium text-[#eef0f5]">{label}</p>
                <p className="mt-1 text-[15px] leading-relaxed text-[#a3a9b8] md:mt-0">{text.charAt(0).toUpperCase() + text.slice(1)}</p>
              </div>
            )
          })}
        </div>
        <p className="mt-4 text-[15px] text-[#a3a9b8] leading-relaxed">
          Much of the work on AgentCrush is done by Claude, an AI model made by Anthropic, and Anthropic&apos;s products are ranked here. That is a conflict of interest. So a rank only ever comes from the formula above, and no AI model&apos;s opinion goes into it. The code is public, and you can recalculate any score yourself.
        </p>
      </section>

      <section id="verdict" className="mb-10 scroll-mt-24">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-2">Proceed, caution or reject</h2>
        <p className="mb-3 text-[15px] text-[#a3a9b8] leading-relaxed">Every time we answer proceed, caution or reject, we use this one rule.</p>
        <ul className="list-disc space-y-2 pl-5 text-[15px] text-[#a3a9b8] leading-relaxed">
          {Object.entries(VERDICT_RULE).map(([key, text]) => <li key={key}>{text}</li>)}
        </ul>
        {/* Set the date to the day this goes live. */}
        <p className="mt-3 text-[15px] text-[#a3a9b8] leading-relaxed">
          Changed on 28 December 2026: before that day, only agents with the evidence level could get a proceed, and that level mostly depends on whether we find a package. Now steady upkeep counts too, a serious known security problem means caution, and a malicious package means reject. On that day 214 agents gained a proceed, 1 lost it and none got a reject. We could not check the 214 for known security problems, because we don&apos;t know their packages, and their answers say so. No entry tied to Anthropic changed. Claude Code had a proceed before and still has it.
        </p>
      </section>

      <section id="facts" className="mb-10 scroll-mt-24">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-2">Facts about the last 12 months</h2>
        <p className="mb-3 text-[15px] text-[#a3a9b8] leading-relaxed">For every agent with a public GitHub repository, we read the same facts in turn. They don&apos;t change the rank.</p>
        <ul className="list-disc space-y-2 pl-5 text-[15px] text-[#a3a9b8] leading-relaxed">
          <li>Code changes: the number of 30-day periods with at least one change on the main branch. The dates come from the project itself.</li>
          <li>Releases: finished releases, without test versions, on GitHub or in the package registry (PyPI, npm), whichever lists more.</li>
          <li>Owner: whether GitHub has verified the web domain of the organization that owns the code.</li>
          <li>Security: known problems in the newest version of its package, from the public OSV database. We only use a package if its registry page or its signed build record points to the repository. No known problem doesn&apos;t prove that it is safe.</li>
          <li>Start test: on 29 December 2026 we tried to start 100 tool servers, each in a closed sandbox without internet or keys, and asked for their list of tools. They were the most downloaded npm packages we found that name an entry in the official MCP registry. We used none of the tools, so this doesn&apos;t show that they work. If a server first needs a key, extra input or the internet, we say so, and that is not a fault. If it stopped and we could not tell why, or our own test got in the way, we call it not tested.</li>
        </ul>
        <p className="mt-3 text-[15px] text-[#a3a9b8] leading-relaxed">If a fact is missing, we could not read it. That means unknown, not bad.</p>
      </section>

      {/* Our own mistake, in the open */}
      <section id="rule-change" className="mb-10 scroll-mt-24">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-2">What we corrected on 27 December 2026</h2>
        <div className="space-y-3 text-[15px] text-[#a3a9b8] leading-relaxed">
          <p>Part of our ranking had been typed in by hand. That was wrong, and we removed it.</p>
          <ul className="list-disc space-y-2 pl-5">
            <li>142 agents had visibility and reputation points that were typed in or handed out by an old script. For nine of them, including OpenAI, Claude, Claude Code, Llama and Mistral, we hold no record of where the points came from.</li>
            <li>OpenAI, Claude, Claude Code and Grok were marked as verified without proof.</li>
            <li>The evidence level was never taken away again. Under one rule for everyone, 60 agents lost it and 6 gained it.</li>
            <li>Every model family got the activity bonus, although we don&apos;t measure their activity.</li>
          </ul>
          <p>As a result, many ranks moved at once. Claude Code went from 1st to about 6th and LangGraph from 5th to about 41st. OpenAI, Claude and Gemini as model families have no overall rank now, because we measure neither stars nor code activity for them. They are still in the model family ranking.</p>
          <p>Ranks before and after that day are not comparable. The daily record on the blockchain keeps the old days exactly as they were.</p>
          <p>On 28 December we also made the measuring equal: every agent is now read in turn, on the right repository. 163 agents gained the evidence level and 5 lost it. Details are in our <Link href="/corrections#unequal-measuring-2026" className="text-[#eef0f5] underline underline-offset-2">list of corrections</Link>.</p>
        </div>
      </section>

      {/* Categories */}
      <section className="mb-10">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">The categories</h2>
        <div className="rounded-xl border border-white/[0.08] bg-[#11141c] overflow-hidden divide-y divide-white/[0.06]">
          {METHODOLOGY.map((m) => (
            <Link key={m.slug} href={m.page}
              className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-white/[0.03] transition-colors">
              <span className="text-[15px] text-[#eef0f5]">{m.name}</span>
              <span className="text-[13px] font-mono text-[#7a8296]">{m.version}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Open-source views callout */}
      <section className="mb-10">
        <Link href="/methodology/views"
              className="block rounded-xl border border-white/[0.08] bg-[#00d4ff]/[0.04] px-5 py-4 hover:bg-[#00d4ff]/[0.08] transition-colors">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[12px] font-mono font-medium text-[#a3a9b8] mb-1">Open source</p>
              <p className="text-[15px] font-medium text-[#eef0f5] mb-1">Scoring views — read the SQL</p>
              <p className="text-[13px] text-[#a3a9b8]">Every ranking comes from a Postgres view. Each one is published verbatim with weights, evidence-ready rules, and a GitHub link.</p>
            </div>
            <span className="text-[#a3a9b8] font-mono text-[15px] shrink-0">→</span>
          </div>
        </Link>
      </section>

      {/* Proof of Index */}
      <section id="proof-of-index" className="mb-10 scroll-mt-24">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-3">Proof of Index — on-chain data integrity</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-4">
          Every night, AgentCrush computes a SHA-256 digest over that day&apos;s full snapshot export
          and notarizes it on Base. Once a digest is on-chain, the historical archive behind every
          ranking and every Ghost Index reading is tamper-evident — you don&apos;t have to trust that
          we didn&apos;t rewrite history, you can check. Oracle attestations from{' '}
          <code className="font-mono text-[#a3a9b8] text-[13px]">/api/oracle/attest</code> reference the
          latest digest.
        </p>
        <div className="rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3 mb-3">
          {proof ? (
            <div className="space-y-1.5 text-[13px]">
              <p><span className="font-mono text-[#7a8296]">latest digest</span>{' '}
                <code className="font-mono text-[#a3a9b8] break-all">{proof.digest_sha256}</code></p>
              <p><span className="font-mono text-[#7a8296]">covers</span>{' '}
                <span className="text-[#a3a9b8]">{proof.snapshot_date}</span></p>
              {proof.tx_hash ? (
                <p><span className="font-mono text-[#7a8296]">notarized</span>{' '}
                  <a href={`https://basescan.org/tx/${proof.tx_hash}`} target="_blank" rel="noopener noreferrer"
                     className="text-[#a3a9b8] hover:text-[#a3a9b8] font-mono break-all underline underline-offset-2">{proof.tx_hash}</a></p>
              ) : (
                <p><span className="font-mono text-[#7a8296]">notarized</span>{' '}
                  <span className="text-[#d4a24c]">queued — digest computed, on-chain posting pending</span></p>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-[#7a8296]">Initializing — the first daily digest posts after the next snapshot run.</p>
          )}
        </div>
        <p className="text-[13px] text-[#7a8296] leading-relaxed">
          Verify: recompute the SHA-256 over the canonical JSON of the day&apos;s snapshot rows
          (recursively key-sorted, rows ordered by id) and compare with the tx calldata. Full history:{' '}
          <Link href="/api/proof-of-index/v1?history=30" className="text-[#a3a9b8] hover:text-[#a3a9b8] font-mono">/api/proof-of-index/v1</Link>
        </p>
      </section>

      {/* Ghost Index ingestion coverage */}
      <section id="ingestion-coverage" className="mb-10 scroll-mt-24">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-3">Ghost Index ingestion coverage</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-4">
          The <Link href="/ghost-index" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">Ghost Index</Link> counts an agent as &ldquo;alive&rdquo; when{' '}
          <span className="font-mono text-[#a3a9b8]">activity_status = &lsquo;active&rsquo;</span> or{' '}
          <span className="font-mono text-[#a3a9b8]">last_event_at</span> is within 30 days. Whether that signal exists depends on whether a worker writes to it for that category. v1.0 wires activity ingestion for some categories, not others — and we surface that gap honestly instead of reporting 0% for categories we&apos;re not actually measuring.
        </p>
        <div className="rounded-xl border border-white/[0.08] bg-[#11141c] overflow-hidden">
          <div className="grid grid-cols-[1fr_auto_auto] gap-4 px-4 py-2.5 border-b border-white/[0.08] text-[12px] font-mono text-[#7a8296]">
            <span>Category</span>
            <span className="text-right">Ingestion source</span>
            <span className="text-right">Status</span>
          </div>
          {[
            { cat: 'Developer',      src: 'GitHub push events, repo snapshots',  status: 'live'    },
            { cat: 'Model Families', src: 'Big-10 seed (manual) + nightly snapshots', status: 'live'    },
            { cat: 'MCP Servers',    src: 'Seed + registry crawl (planned weekly)',  status: 'live'    },
            { cat: 'Service',        src: 'A2A ecosystem crawl — worker pending',     status: 'pending' },
            { cat: 'Tokenized',      src: 'Virtuals on-chain — worker pending',       status: 'pending' },
          ].map(({ cat, src, status }) => (
            <div key={cat} className="grid grid-cols-[1fr_auto_auto] gap-4 px-4 py-3 items-center border-b border-white/[0.08] last:border-b-0">
              <span className="text-[15px] font-medium text-[#eef0f5]">{cat}</span>
              <span className="text-[13px] text-[#7a8296] text-right">{src}</span>
              <span className={`text-[10px] font-mono font-medium tracking-wider rounded px-1.5 py-0.5 border ${ status === 'live' ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-amber-400/40 bg-amber-400/10 text-amber-300' }`}>{status.toUpperCase()}</span>
            </div>
          ))}
        </div>
        <p className="text-[13px] text-[#7a8296] mt-3 leading-relaxed">
          For pending categories the index correctly shows the agents as indexed-but-no-activity-signal — surfaced on <Link href="/ghost-index" className="text-[#a3a9b8] hover:text-[#a3a9b8]">/ghost-index</Link> as <span className="font-mono text-[#a3a9b8]">pending</span> rather than 0%. The aggregate headline liveness number includes all categories: it&apos;s a lower bound, and will rise as ingestion coverage grows.
        </p>
      </section>

      {/* Per-category methodology cards */}
      {METHODOLOGY.map((m) => (
        <section key={m.slug} id={m.slug} className="mb-12 scroll-mt-24">
          <div className="flex items-baseline gap-3 mb-2">
            <AccentDot accent={m.accent} />
            <h2 className="text-[20px] font-medium text-[#eef0f5]">{m.name}</h2>
            <span className="text-[12px] font-mono text-[#a3a9b8]">{m.version}</span>
          </div>
          <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-5 max-w-2xl">{m.description}</p>

          <div className="mb-5">
            <p className="text-[13px] font-mono text-[#7a8296] mb-3">Signals</p>
            <div className="space-y-2">
              {m.signals.map((s) => (
                <div key={s.label} className="grid grid-cols-[auto_1fr] md:grid-cols-[200px_64px_1fr] gap-3 rounded-lg border border-white/[0.08] bg-white/[0.015] px-4 py-3">
                  <span className="text-[15px] font-medium text-[#eef0f5]">{s.label}</span>
                  <span className="text-[13px] font-mono tabular-nums text-[#a3a9b8] hidden md:inline">{s.weight != null ? `${s.weight}%` : 'dynamic'}</span>
                  <div className="min-w-0 break-words text-[13px] text-[#a3a9b8] leading-relaxed">
                    <span className="block md:hidden text-[12px] font-mono text-[#a3a9b8] mb-1">{s.weight != null ? `${s.weight}% weight` : 'dynamic weight'}</span>
                    <span>{s.note}</span>
                    <code className="block mt-1.5 px-2 py-1 bg-[#11141c] text-[#7a8296] rounded font-mono text-[12px] overflow-x-auto">{s.formula}</code>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mb-5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-4 py-3">
            <p className="text-[13px] font-medium text-[#4cc38a] mb-1">Evidence-ready rule</p>
            <p className="text-[13px] text-[#a3a9b8] leading-relaxed">{m.rule}</p>
          </div>

          <div className="mb-3 rounded-lg border border-white/[0.08] bg-white/[0.015] px-4 py-3">
            <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">Scope &amp; coverage <span className="font-normal text-[#7a8296]">— what this version measures, and what&apos;s next</span></p>
            <ul className="space-y-1.5 text-[13px] text-[#a3a9b8] leading-relaxed list-disc list-inside">
              {m.limitations.map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          </div>

          {m.changelog && m.changelog.length > 0 && (
            <div className="mb-5 rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
              <p className="text-[12px] font-mono text-[#7a8296] px-4 pt-3 pb-2 border-b border-white/[0.08]">
                Changelog
              </p>
              <div className="divide-y divide-white/[0.04]">
                {m.changelog.map((entry) => (
                  <div key={`${entry.version}-${entry.date}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
                    <span className="text-[12px] font-mono font-medium text-[#a3a9b8] shrink-0">{entry.version}</span>
                    <span className="text-[12px] font-mono text-[#7a8296] shrink-0">{entry.date}</span>
                    <span className="text-[13px] text-[#7a8296] leading-relaxed">{entry.summary}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Link href={m.page} className="inline-flex items-center gap-1 text-[13px] font-mono text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">
            See the {m.name.toLowerCase()} ranking →
          </Link>
        </section>
      ))}

      {/* For LLMs / developers */}
      <section className="mb-10">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-3">For machine consumers</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-4">
          The same methodology is exposed via our MCP server. LLMs (Claude Desktop, Cursor, custom agents) can query AgentCrush as a live data layer and explain ranking decisions accurately.
        </p>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3 mb-4">
          <p className="text-[13px] font-mono text-[#7a8296] mb-2">Endpoint</p>
          <code className="text-[13px] text-[#a3a9b8] font-mono">POST https://agentcrush.xyz/api/mcp/v1</code>
        </div>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3 mb-4">
          <p className="text-[13px] font-mono text-[#7a8296] mb-2">Discovery</p>
          <code className="text-[13px] text-[#a3a9b8] font-mono">GET https://agentcrush.xyz/.well-known/mcp.json</code>
        </div>
        <Link href="/developers/mcp" className="inline-flex items-center gap-1 text-[13px] font-mono text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">
          Full MCP docs →
        </Link>
      </section>

      {/* Version diff archive */}
      <section className="mb-10">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Version history</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-5">
          Each version bump changes signal weights, adds new signals, or adjusts the evidence-ready rule. Agents that were borderline evidence-ranked may move when a methodology version changes.
        </p>
        <div className="space-y-4">
          {[
            {
              version: 'v1.4-with-deployment',
              category: 'Model Families',
              date: 'May 2026',
              color: '#a78bfa',
              changes: [
                { type: 'added', text: 'Deployment signal (10%) — cross-protocol agent-economy mentions across 6 source tables.' },
                { type: 'adjusted', text: 'HuggingFace weight reduced from 35% → 30% to accommodate deployment signal.' },
                { type: 'adjusted', text: 'LMArena weight reduced from 30% → 25%.' },
                { type: 'impact', text: 'Agents with broad agent-economy integrations moved up; pure-capability models without deployment footprint held or dipped.' },
              ],
            },
            {
              version: 'v1.3-with-citations',
              category: 'Model Families',
              date: 'April 2026',
              color: '#a78bfa',
              changes: [
                { type: 'added', text: 'Paper Citations signal (15%) — Semantic Scholar citation counts on canonical lab papers.' },
                { type: 'adjusted', text: 'HF Derivatives weight reduced from 25% → 20%.' },
                { type: 'impact', text: 'Research-heavy model families (DeepSeek, Llama) gained; models without academic papers were unaffected.' },
              ],
            },
            {
              version: 'v1.1-tokenized-tvl',
              category: 'Tokenized Agents',
              date: 'May 2026',
              color: '#39ff14',
              changes: [
                { type: 'added', text: 'TVL signal (15%) — total value locked in token contracts.' },
                { type: 'adjusted', text: 'Liquidity + Volume weight reduced from 25% → 20%.' },
                { type: 'impact', text: 'Agents with capital locked beyond market cap moved up. Pure market-cap agents lost relative position.' },
              ],
            },
            {
              version: 'v1.1-service-forks',
              category: 'Service Agents',
              date: 'May 2026',
              color: '#f0a500',
              changes: [
                { type: 'added', text: 'Forks signal (15%) — GitHub forks log-scaled. Measures active engagement vs. passive starring.' },
                { type: 'adjusted', text: 'Protocol Breadth weight unchanged. Adoption signal recalibrated.' },
                { type: 'impact', text: 'Agents with high fork engagement moved up relative to starred-but-unforked repos.' },
              ],
            },
          ].map((ver) => (
            <div key={ver.version} className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
              <div className="flex flex-wrap items-baseline gap-3 px-4 py-3 border-b border-white/[0.08]"
                style={{ borderLeftColor: ver.color, borderLeftWidth: 2 }}>
                <span className="font-mono text-[15px] font-medium" style={{ color: ver.color }}>{ver.version}</span>
                <span className="text-[13px] text-[#7a8296]">{ver.category}</span>
                <span className="text-[13px] font-mono text-[#7a8296] ml-auto">{ver.date}</span>
              </div>
              <div className="px-4 py-3 space-y-2">
                {ver.changes.map((c, i) => (
                  <div key={i} className="flex gap-3 text-[13px] leading-relaxed">
                    <span className={`shrink-0 font-mono font-medium mt-0.5 ${ c.type === 'added' ? 'text-emerald-400' : c.type === 'adjusted' ? 'text-amber-400' : 'text-violet-400' }`}>
                      {c.type === 'added' ? '+ added' : c.type === 'adjusted' ? '~ adjusted' : '→ impact'}
                    </span>
                    <span className="text-[#a3a9b8]">{c.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="border-t border-white/[0.08] pt-6 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
        <Link href="/rankings" className="hover:text-[#a3a9b8] transition-colors">All Rankings →</Link>
        <Link href="/developers" className="hover:text-[#a3a9b8] transition-colors">Developer docs →</Link>
      </div>

    </main>
  )
}
