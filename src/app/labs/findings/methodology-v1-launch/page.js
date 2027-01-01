import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Methodology v1 Launch — Findings · AgentCrush Labs',
  description:
    'Structured findings from the AgentCrush 4-category methodology launch (May 2026). Multi-signal inversions, evidence-ready admissions, and what the data reveals that single-source rankings hide.',
  alternates: { canonical: 'https://agentcrush.xyz/labs/findings/methodology-v1-launch' },
  openGraph: {
    title: 'AgentCrush Methodology v1 Launch — Findings',
    description: 'What the agent economy looks like when measured across 5+ signals per category.',
    url: 'https://agentcrush.xyz/labs/findings/methodology-v1-launch',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'AgentCrush Methodology Findings' }],
    type: 'article',
    publishedTime: '2026-05-16T12:00:00Z',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush Methodology v1 — Findings',
    description: 'What the agent economy looks like when measured across 5+ signals per category.',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

async function fetchData() {
  const supabase = supabaseAnon()
  const out = {}

  // Model families
  const { data: mf } = await supabase
    .from('agent_score_model_family_v1')
    .select('handle, display_name, hf_score, lmarena_score, derivatives_score, citations_score, deployment_score, model_family_score, rank_in_model_family, total_derivatives, total_citations, total_deployments, lmarena_top_arena_score, evidence_ready_for_public_rank, signals_available_count')
    .order('rank_in_model_family', { ascending: true })
  out.model_family = mf || []

  // Tokenized
  const { data: tk } = await supabase
    .from('agent_score_tokenized_v1')
    .select('handle, display_name, virtuals_ticker, market_cap_usd, liquidity_usd, tvl_usd, market_cap_score, liquidity_volume_score, tvl_score, tokenized_score, rank_in_tokenized')
    .order('rank_in_tokenized', { ascending: true })
    .limit(10)
  out.tokenized = tk || []

  // Service
  const { data: svc } = await supabase
    .from('agent_score_service_v1')
    .select('handle, display_name, a2a_stars, a2a_forks, adoption_score, forks_score, service_score, rank_in_service')
    .order('rank_in_service', { ascending: true })
    .limit(10)
  out.service = svc || []

  return out
}

function Stat({ label, value, sub, accent = 'white' }) {
  const accentMap = {
    pink: 'text-pink-400',
    violet: 'text-violet-400',
    emerald: 'text-emerald-400',
    cyan: 'text-cyan-400',
    amber: 'text-amber-400',
    white: 'text-white',
  }
  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3">
      <p className="text-[12px] font-mono text-[#7a8296] mb-1">{label}</p>
      <p className={`text-2xl font-medium tabular-nums ${accentMap[accent]}`}>{value}</p>
      {sub && <p className="text-[13px] text-[#7a8296] mt-1">{sub}</p>}
    </div>
  )
}

export default async function MethodologyLaunchFindingsPage() {
  const data = await fetchData()
  const mf = data.model_family
  const tk = data.tokenized
  const svc = data.service

  const erCount = mf.filter(r => r.evidence_ready_for_public_rank).length
    + tk.length + svc.length

  // Compute headline findings
  const topHF        = [...mf].sort((a, b) => (b.hf_score || 0) - (a.hf_score || 0))[0]
  const topLM        = [...mf].filter(r => r.lmarena_score != null).sort((a, b) => (b.lmarena_score || 0) - (a.lmarena_score || 0))[0]
  const topDer       = [...mf].sort((a, b) => (b.total_derivatives || 0) - (a.total_derivatives || 0))[0]
  const topCit       = [...mf].sort((a, b) => (b.total_citations || 0) - (a.total_citations || 0))[0]
  const topDep       = [...mf].sort((a, b) => (b.total_deployments || 0) - (a.total_deployments || 0))[0]
  const topComposite = mf[0]
  const hermes       = mf.find(r => r.handle === 'nousresearch_hermes_agent')
  const topTokenized = tk[0]
  const tibbir       = tk.find(r => r.virtuals_ticker === 'TIBBIR')
  const topService   = svc[0]

  return (
    <main className="mx-auto max-w-3xl px-4 py-12 md:px-6 text-[#eef0f5]">

      <p className="text-[13px] font-mono text-[#7a8296] mb-6">
        <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">Methodology</Link>
        <span className="mx-2 text-[#7a8296]">/</span>
        Methodology v1 Launch
      </p>

      <div className="mb-10">
        <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">
          AgentCrush Labs · Findings · 2026-05-16
        </p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
          What the agent economy looks like across 5+ signals
        </h1>
        <p className="text-[16px] text-[#a3a9b8] max-w-2xl leading-relaxed">
          On May 16, 2026, AgentCrush shipped four category-specific scoring methodologies. Different agent categories leave different evidence trails, so we measure them differently. This page collects the most striking findings from that launch — the cases where multi-signal scoring produced a different answer than any single source would have given.
        </p>
        <p className="mt-3 text-[14px] text-[#7a8296]">The model family ranking described here ended on 1 January 2027. <Link href="/rankings/model-families" className="text-[#a3a9b8] underline underline-offset-2">Why it ended</Link></p>
      </div>

      {/* Top-line stats */}
      <section className="mb-12">
        <h2 className="text-[20px] font-medium mb-4">By the numbers</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
          <Stat label="Total tracked" value="1,338" sub="agents indexed" />
          <Stat label="Evidence-ranked" value={String(erCount)} sub="across 4 categories" accent="emerald" />
          <Stat label="Categories live" value="4" sub="model_family · tokenized · service · developer" accent="violet" />
          <Stat label="MCP tools" value="7" sub="machine-readable methodology" accent="cyan" />
        </div>
      </section>

      {/* THE BIG FINDING */}
      <section className="mb-12 rounded-xl border border-white/[0.08] bg-white/[0.04] px-5 py-5">
        <p className="text-[13px] font-mono text-[#a3a9b8] mb-2">Finding #1 — headline</p>
        <h2 className="text-2xl font-medium mb-3">Single-source rankings invert under multi-signal scoring</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-4">
          The HuggingFace leader isn&apos;t the LMArena leader. The LMArena leader isn&apos;t the citation leader. The citation leader isn&apos;t the deployment leader. Each signal answers a different question — and when we combine them with documented weights, the resulting ranking is different from any of them taken alone.
        </p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-[15px]">
          <div className="rounded-lg bg-black/40 px-3 py-2">
            <p className="text-[12px] font-mono text-[#7a8296]">HuggingFace #1</p>
            <p className="text-[16px] font-medium text-[#eef0f5] mt-1">{topHF?.display_name || '—'}</p>
            <p className="text-[12px] text-[#7a8296] mt-0.5">score {topHF?.hf_score}</p>
          </div>
          <div className="rounded-lg bg-black/40 px-3 py-2">
            <p className="text-[12px] font-mono text-[#7a8296]">LMArena #1</p>
            <p className="text-[16px] font-medium text-[#eef0f5] mt-1">{topLM?.display_name || '—'}</p>
            <p className="text-[12px] text-[#7a8296] mt-0.5">BT {topLM?.lmarena_top_arena_score?.toFixed(0) || '—'}</p>
          </div>
          <div className="rounded-lg bg-black/40 px-3 py-2">
            <p className="text-[12px] font-mono text-[#7a8296]">Derivatives #1</p>
            <p className="text-[16px] font-medium text-[#eef0f5] mt-1">{topDer?.display_name || '—'}</p>
            <p className="text-[12px] text-[#7a8296] mt-0.5">{topDer?.total_derivatives?.toLocaleString() || 0}</p>
          </div>
          <div className="rounded-lg bg-black/40 px-3 py-2">
            <p className="text-[12px] font-mono text-[#7a8296]">Citations #1</p>
            <p className="text-[16px] font-medium text-[#eef0f5] mt-1">{topCit?.display_name || '—'}</p>
            <p className="text-[12px] text-[#7a8296] mt-0.5">{topCit?.total_citations?.toLocaleString() || 0}</p>
          </div>
          <div className="rounded-lg bg-black/40 px-3 py-2">
            <p className="text-[12px] font-mono text-[#7a8296]">Deployments #1</p>
            <p className="text-[16px] font-medium text-[#eef0f5] mt-1">{topDep?.display_name || '—'}</p>
            <p className="text-[12px] text-[#7a8296] mt-0.5">{topDep?.total_deployments?.toLocaleString() || 0}</p>
          </div>
        </div>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mt-4">
          Composite #1 (the agent that maximizes across all 5 weighted signals): <span className="font-medium text-[#a3a9b8]">{topComposite?.display_name}</span> at score {topComposite?.model_family_score}.
        </p>
      </section>

      {/* Hermes case */}
      <section className="mb-12">
        <p className="text-[13px] font-mono text-[#a3a9b8] mb-2">Finding #2 — the admission test</p>
        <h2 className="text-2xl font-medium mb-3">Hermes admitted at #{hermes?.rank_in_model_family || '—'}, ranks last — by design</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-4">
          NousResearch Hermes is a beloved community model. It would top a vibe-based ranking. Our methodology admitted it — and ranked it last among model families.
        </p>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-3">
          The rule is: <span className="text-[#eef0f5]">3 of 5 signals must be present, AND at least one must be a capability signal</span> (derivatives, LMArena, citations, or cross-protocol deployment). For weeks Hermes had only 2 signals (HuggingFace + a thin derivatives footprint) — not evidence-ready. When we added paper citations and deployment scanning to the methodology, Hermes earned its third signal:
        </p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-[13px] mb-4">
          {[
            { l: 'HuggingFace', v: hermes?.hf_score, ok: true },
            { l: 'LMArena',     v: hermes?.lmarena_score, ok: hermes?.lmarena_score != null },
            { l: 'Derivatives', v: hermes?.derivatives_score, ok: hermes?.derivatives_score != null },
            { l: 'Citations',   v: hermes?.citations_score, ok: hermes?.citations_score != null },
            { l: 'Deployment',  v: hermes?.deployment_score, ok: hermes?.deployment_score != null },
          ].map((s) => (
            <div key={s.l} className={`rounded-lg px-2.5 py-2 ${s.ok ? 'bg-emerald-400/[0.06] border border-emerald-400/15' : 'bg-white/[0.02] border border-white/[0.05]'}`}>
              <p className="text-[12px] font-mono text-[#7a8296]">{s.l}</p>
              <p className={`text-base font-medium ${s.ok ? 'text-emerald-300' : 'text-white/25'}`}>{s.v ?? '—'}</p>
            </div>
          ))}
        </div>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed">
          Composite: <span className="font-mono text-[#eef0f5]">{hermes?.model_family_score}</span>. Hermes earned admission to the ranking via citations + deployment, but its raw footprint (HF downloads, no LMArena coverage, modest derivatives) keeps it at the back. <span className="text-[#eef0f5]">This is the methodology working as designed: admit on evidence, rank on weight. No manual override.</span>
        </p>
      </section>

      {/* Tokenized */}
      <section className="mb-12">
        <p className="text-[13px] font-mono text-[#a3a9b8] mb-2">Finding #3 — the honeypot test</p>
        <h2 className="text-2xl font-medium mb-3">Market cap alone is not a ranking</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-3">
          {tibbir && (<>
            <span className="font-medium text-[#a3a9b8]">${tibbir.virtuals_ticker}</span> has the largest USD market cap in the tokenized index (${(tibbir.market_cap_usd / 1_000_000).toFixed(1)}M). It does not rank #1.
          </>)}
        </p>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-3">
          {topTokenized && (<>
            <span className="font-medium text-[#a3a9b8]">{topTokenized.display_name === 'aixbt' ? 'aixbt' : topTokenized.virtuals_ticker}</span> does, at composite {topTokenized.tokenized_score}. Why: the methodology weights on-chain liquidity (anti-honeypot), capital locked in token contracts (TVL = real commitment), and holder distribution. A high market cap with thin liquidity gets penalized, not rewarded. AgentCrush surfaced one Virtuals token at $380M market cap with $5K liquidity — exactly the pattern we built the methodology to demote.
          </>)}
        </p>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
          <div className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-3 px-4 py-2 border-b border-white/[0.08] text-[12px] font-mono text-[#7a8296]">
            <span>Agent</span><span className="text-right">MC</span><span className="text-right">Liq</span><span className="text-right">TVL</span><span className="text-right">Score</span>
          </div>
          {tk.slice(0, 5).map(r => (
            <div key={r.handle} className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-3 px-4 py-2 items-center border-b border-white/[0.03] last:border-b-0">
              <span className="text-[15px] font-medium text-[#eef0f5]">{r.display_name || r.handle} {r.virtuals_ticker && <span className="font-mono text-[12px] text-[#a3a9b8]">${r.virtuals_ticker}</span>}</span>
              <span className="text-[13px] font-mono tabular-nums text-[#a3a9b8]">${(r.market_cap_usd / 1_000_000).toFixed(1)}M</span>
              <span className="text-[13px] font-mono tabular-nums text-[#a3a9b8]">${r.liquidity_usd != null ? (r.liquidity_usd / 1_000).toFixed(0) + 'K' : '—'}</span>
              <span className="text-[13px] font-mono tabular-nums text-[#a3a9b8]">${r.tvl_usd != null ? (r.tvl_usd / 1_000).toFixed(0) + 'K' : '—'}</span>
              <span className="text-[15px] font-mono font-medium tabular-nums text-[#a3a9b8]">{r.tokenized_score}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Service */}
      <section className="mb-12">
        <p className="text-[13px] font-mono text-[#a3a9b8] mb-2">Finding #4 — forks beat stars</p>
        <h2 className="text-2xl font-medium mb-3">Active engagement beats passive interest</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-3">
          For service agents (callable endpoints — A2A protocol, Agentverse, x402, ERC-8004), we use forks as a stronger adoption signal than stars. Anyone can star a repo. Forking means you&apos;re going to <em>use</em> or <em>modify</em> it.
        </p>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-3">
          {topService && (<>
            <span className="font-medium text-[#a3a9b8]">{topService.github_full_name || topService.display_name}</span> leads at composite {topService.service_score} on {topService.a2a_stars?.toLocaleString()} stars and <span className="text-[#eef0f5]">{topService.a2a_forks?.toLocaleString()} forks</span> — a fork ratio that signals real-world deployment, not just bookmarking.
          </>)}
        </p>
      </section>

      {/* Why this matters */}
      <section className="mb-12 rounded-xl border border-white/[0.08] bg-[#11141c] px-5 py-5">
        <h2 className="text-[20px] font-medium mb-3">Why this matters</h2>
        <ul className="space-y-3 text-[15px] text-[#a3a9b8] leading-relaxed list-disc list-outside pl-5">
          <li>
            <span className="text-[#eef0f5]">For users:</span> if you&apos;re choosing an agent to deploy, &quot;most-downloaded&quot; tells you what&apos;s popular, not what works. Multi-signal scoring is closer to what works.
          </li>
          <li>
            <span className="text-[#eef0f5]">For LLMs:</span> when Claude or any model retrieves AgentCrush data via our <Link href="/api/mcp/v1" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">MCP server</Link>, the methodology travels with the answer. The model can call <code className="bg-white/[0.05] px-1.5 py-0.5 rounded text-[#a3a9b8]">get_methodology(category)</code> and explain ranking decisions accurately to the end user.
          </li>
          <li>
            <span className="text-[#eef0f5]">For protocols:</span> ERC-8004, x402, A2A, Virtuals, Agentverse — each leaves a different trail. A single universal ranking averages those trails into a meaningless number. Per-category methodology preserves the information.
          </li>
        </ul>
      </section>

      {/* CTA */}
      <section className="mb-10">
        <h2 className="text-[20px] font-medium mb-3">Read the full methodology</h2>
        <p className="text-[15px] text-[#a3a9b8] leading-relaxed mb-4">
          Every weight, every formula, every limitation is published.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/methodology" className="inline-flex items-center px-4 py-2 rounded-lg bg-violet-400 text-[#a3a9b8] font-medium text-[15px] hover:bg-violet-300 transition-colors">
            Methodology hub →
          </Link>
          <Link href="/rankings/model-families" className="inline-flex items-center px-4 py-2 rounded-lg border border-white/15 hover:bg-white/[0.05] text-[15px] font-medium transition-colors">
            Why the model ranking ended →
          </Link>
          <Link href="/developers/mcp" className="inline-flex items-center px-4 py-2 rounded-lg border border-white/15 hover:bg-white/[0.05] text-[15px] font-medium transition-colors">
            MCP API →
          </Link>
        </div>
      </section>

      <div className="border-t border-white/[0.08] pt-6 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
        <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">Methodology →</Link>
        <Link href="/blog" className="hover:text-[#a3a9b8] transition-colors">Blog →</Link>
      </div>

    </main>
  )
}
