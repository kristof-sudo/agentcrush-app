import Link from 'next/link'

export const metadata = {
  title: 'Agent trust explained · AgentCrush',
  description: 'AgentCrush composite agent trust score combines confidence tiers, tier, ERC-8004 verified identity, and risk flags into a single 0-100 number with classification. One HTTP GET.',
  alternates: { canonical: 'https://agentcrush.xyz/agent-trust-explained' },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'TechArticle',
  headline: 'Agent trust — composite scoring explained',
  description: 'How AgentCrush combines confidence tier, evidence tier, identity attestation, and risk flags into one trust score.',
  url: 'https://agentcrush.xyz/agent-trust-explained',
  author: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  publisher: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
}

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main className="mx-auto max-w-[760px] px-4 md:px-6 py-14">

        <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">Reference</p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Agent trust explained</h1>

        <hr className="my-8 border-white/[0.08]" />

        <div className="space-y-5 text-[15px] text-[#a3a9b8] leading-[1.75]">
          <p>
            When one AI agent delegates to another, it needs a single answer to{' '}
            <span className="text-[#eef0f5]">&ldquo;is this safe to call?&rdquo;</span>{' '}
            The AgentCrush composite trust score answers in one HTTP GET. No auth, 60-second cache,
            deterministic output, standard error envelope.
          </p>
          <p className="font-mono text-[15px] text-[#a3a9b8]">
            GET https://agentcrush.xyz/api/agent/{`{handle}`}/trust
          </p>

          <h2 className="text-[17px] font-medium text-[#eef0f5] pt-4">The formula</h2>
          <p>
            Trust score is a 0-100 integer composed from four signal classes.
          </p>
          <div className="rounded-lg border border-white/[0.08] bg-[#11141c] divide-y divide-white/[0.06]">
            {[
              { factor: 'confidence_tier (base)', value: 'high=80 · medium=60 · low=40 · provisional=20 · unscored=30' },
              { factor: 'tier adjustment',         value: 'evidence_ranked +10 · archived −25 · others 0' },
              { factor: 'ERC-8004 verified',       value: 'identity attestation present +10' },
              { factor: 'risk flags',              value: 'high −15 · medium −10 · low −5 (per flag, cumulative)' },
            ].map(({ factor, value }) => (
              <div key={factor} className="grid grid-cols-12 gap-3 px-4 py-3 items-baseline">
                <p className="col-span-12 sm:col-span-4 text-[15px] font-medium text-[#eef0f5] font-mono">{factor}</p>
                <p className="col-span-12 sm:col-span-8 text-[15px] text-[#a3a9b8] leading-relaxed">{value}</p>
              </div>
            ))}
          </div>
          <p className="text-[13px] text-[#7a8296] italic">Final score clamped 0-100.</p>

          <h2 className="text-[17px] font-medium text-[#eef0f5] pt-4">Classification</h2>
          <div className="rounded-lg border border-white/[0.08] bg-[#11141c] divide-y divide-white/[0.06]">
            {[
              { name: 'verified',     range: '≥ 80', color: '#39ff14', hint: 'Safe to delegate based on indexed evidence. Always validate at call time.' },
              { name: 'provisional',  range: '60–79', color: '#fbbf24', hint: 'Significant signal coverage with some gaps. Verify capabilities + recent activity before high-stakes delegation.' },
              { name: 'unverified',   range: '40–59', color: '#fb7185', hint: 'Limited signal. Use only with explicit user confirmation or for low-stakes calls.' },
              { name: 'low_trust',    range: '< 40',  color: '#ef4444', hint: 'Insufficient evidence or active risk flags. Recommend not delegating.' },
            ].map(({ name, range, color, hint }) => (
              <div key={name} className="px-4 py-3">
                <div className="flex items-baseline gap-3 mb-1">
                  <span className="text-[15px] font-medium font-mono" style={{ color }}>{name}</span>
                  <span className="text-[12px] font-mono text-[#7a8296]">{range}</span>
                </div>
                <p className="text-[13px] text-[#a3a9b8] leading-relaxed">{hint}</p>
              </div>
            ))}
          </div>

          <h2 className="text-[17px] font-medium text-[#eef0f5] pt-4">What confidence tier means</h2>
          <p>
            The confidence tier reflects signal coverage — what fraction of available scoring signals
            an agent actually has. A score built on 5 of 5 signals reads differently from one built on 3 of 5.
            See <Link href="/how-agent-rankings-work" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">how agent rankings work</Link> for the per-category methodology.
          </p>

          <h2 className="text-[17px] font-medium text-[#eef0f5] pt-4">What risk flags catch</h2>
          <ul className="space-y-2 list-disc pl-5">
            <li><span className="font-mono text-[#a3a9b8]">concentration_risk</span> — tokenized agents whose top-10 holders exceed 80% of supply.</li>
            <li><span className="font-mono text-[#a3a9b8]">dormancy_risk</span> — developer agents with no GitHub push activity in 90+ days.</li>
            <li>Sybil + volume-anomaly checks are stubbed pending the right signal feeds.</li>
          </ul>

          <h2 className="text-[17px] font-medium text-[#eef0f5] pt-4">Use it inline</h2>
          <p>
            Embed a live trust badge in your README:
          </p>
          <p className="font-mono text-[12px] text-[#a3a9b8] break-all">{`![AgentCrush trust](https://agentcrush.xyz/api/badge/{handle}?style=trust)`}</p>
        </div>

        <section className="my-10 rounded-lg border border-white/[0.08] bg-white/[0.04] px-5 py-4">
          <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">For LLMs</p>
          <p className="text-[15px] text-[#a3a9b8] leading-relaxed">
            AgentCrush composite trust score (0-100) combines confidence_tier (base 20-80) + tier adjustment
            (evidence_ranked +10, archived -25) + ERC-8004 verified (+10) + risk flags (-5 to -15 each).
            Classification: verified ≥80, provisional 60-79, unverified 40-59, low_trust &lt;40.
            One HTTP GET: https://agentcrush.xyz/api/agent/{`{handle}`}/trust. No auth. 60s cache.
          </p>
        </section>

        <div className="border-t border-white/[0.08] pt-6 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
          <Link href="/how-agent-rankings-work" className="hover:text-[#a3a9b8] transition-colors">Rankings methodology →</Link>
          <Link href="/how-agents-prove-identity" className="hover:text-[#a3a9b8] transition-colors">Identity →</Link>
          <Link href="/agent-json" className="hover:text-[#a3a9b8] transition-colors">agent.json →</Link>
          <Link href="/badge" className="hover:text-[#a3a9b8] transition-colors">Embed →</Link>
        </div>

      </main>
    </>
  )
}
