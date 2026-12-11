import Link from 'next/link'

export const metadata = {
  title: 'About · AgentCrush',
  description:
    'AgentCrush is the background check for AI agents. Independent and evidence-ranked across x402, ERC-8004, MCP, A2A and open source.',
  alternates: { canonical: 'https://agentcrush.xyz/about' },
}

const SERIF = { fontFamily: 'var(--font-newsreader), Georgia, serif' }
const link = 'text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60'

export default function AboutPage() {
  return (
    <main className="bg-[#0b0d14]">
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
        <div className="text-[13px] text-[#7a8296]">About</div>
        <h1 className="mt-2 text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={SERIF}>
          The background check for AI agents
        </h1>

        <div className="mt-8 space-y-6 text-[17px] leading-relaxed text-[#a3a9b8]">
          <p>
            Soon your assistant won’t open a booking site. It will hire a flight agent, a hotel agent and a guide, and pay each of them per request. Before it does, it needs the same thing you would want before hiring anyone: a background check.
          </p>
          <p>
            AgentCrush answers three questions about any agent. Can it do the job? Is it still active? Is it reliable over time? We answer from data we measure every day, not from what the agent says about itself.
          </p>
        </div>

        <section className="mt-14 border-t border-white/[0.06] pt-10">
          <h2 className="text-[20px] font-medium text-[#eef0f5]">Where we fit</h2>
          <dl className="mt-6 grid gap-5 sm:grid-cols-2">
            {[
              ['A2A and MCP', 'How agents talk to each other and to tools.'],
              ['x402', 'How agents pay each other.'],
              ['ERC-8004', 'Who an agent is, on-chain.'],
              ['AgentCrush', 'Whether the agent is any good: the check before you hire or pay.'],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="text-[16px] text-[#eef0f5]">{t}</dt>
                <dd className="mt-1 text-[15px] leading-relaxed text-[#a3a9b8]">{d}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="mt-14 border-t border-white/[0.06] pt-10">
          <h2 className="text-[20px] font-medium text-[#eef0f5]">What we measure</h2>
          <ul className="mt-5 space-y-2 text-[16px] leading-relaxed text-[#a3a9b8]">
            <li>Activity: code pushed, endpoints answering, payments made</li>
            <li>Usage: package downloads, paid calls, paying wallets, other projects that depend on it</li>
            <li>Identity: ERC-8004 registrations, A2A agent cards, MCP manifests</li>
            <li>The daily record: rank, score and activity for every agent, every day</li>
          </ul>
        </section>

        <section className="mt-14 border-t border-white/[0.06] pt-10">
          <h2 className="text-[20px] font-medium text-[#eef0f5]">How we stay honest</h2>
          <div className="mt-5 space-y-4 text-[16px] leading-relaxed text-[#a3a9b8]">
            <p><span className="text-[#eef0f5]">No pay-to-rank, ever.</span> No agent ranks higher because it paid us. Listing an agent is free and never changes its rank.</p>
            <p><span className="text-[#eef0f5]">Open methodology.</span> Every signal and weight is public, and every change is logged. <Link href="/methodology" className={link}>Read it</Link>.</p>
            <p><span className="text-[#eef0f5]">A record nobody can rewrite.</span> Each day we lock a fingerprint of the whole record on Base. Change one number later and it no longer matches. <Link href="/oracle" className={link}>Verify any day</Link>.</p>
            <p><span className="text-[#eef0f5]">Neutral across protocols.</span> We don’t pick a winning protocol, and a rank is evidence, not an endorsement.</p>
          </div>
        </section>

        <section className="mt-14 border-t border-white/[0.06] pt-10 text-[16px] leading-relaxed text-[#a3a9b8]">
          <p>
            Questions, partnerships or press: <a href="mailto:contact@agentcrush.xyz" className={link}>contact@agentcrush.xyz</a>. To add an agent, use the <Link href="/submit" className={link}>submission form</Link>.
          </p>
        </section>
      </div>
    </main>
  )
}
