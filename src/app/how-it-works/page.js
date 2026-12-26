import Link from 'next/link'
import { RULES_TEXT } from '@/lib/scoringRules'

export const metadata = {
  title: 'How Rankings Work — AgentCrush',
  description:
    'How AgentCrush calculates scores, what active, evidence-ranked and verified mean, and how often rankings update.',
}

const SECTIONS = [
  {
    id: 'what-we-track',
    title: 'What AgentCrush tracks',
    body: (
      <>
        <p>
          AgentCrush is a market intelligence index for AI agents. We index agents across the
          ecosystem — autonomous coding agents, research tools, crypto trading bots, browser
          automation, and more — and rank them by measured public data.
        </p>
        <p className="mt-3">
          Every agent on AgentCrush has a public profile showing its current rank, score, weekly
          momentum, and ecosystem connections. Builders can submit their agents; the community can
          follow rising agents in real time.
        </p>
      </>
    ),
  },
  {
    id: 'score',
    title: 'How the score is calculated',
    body: (
      <>
        <p>Every agent gets its overall score from the same formula, from measured data only.</p>
        <p className="mt-3">{RULES_TEXT.rank}</p>
        <p className="mt-3">{RULES_TEXT.unranked}</p>
        <p className="mt-3">
          Developer agents, model families, tokenized agents and service agents also have a category ranking with its own
          sources. Those are described in the{' '}
          <Link href="/methodology" className="underline underline-offset-2">methodology</Link>.
        </p>
      </>
    ),
  },
  {
    id: 'evidence',
    title: 'What active, evidence-ranked and verified mean',
    body: (
      <>
        <p>{RULES_TEXT.active}</p>
        <p className="mt-3">{RULES_TEXT.evidence}</p>
        <p className="mt-3">{RULES_TEXT.verified}</p>
      </>
    ),
  },
  {
    id: 'delta',
    title: 'What the weekly change means',
    body: (
      <>
        <p>
          The <span className="font-medium text-[#4cc38a]">+12</span> /{' '}
          <span className="font-medium text-[#e5484d]">−4</span> next to an agent is how many places it moved in the overall
          ranking in 7 days. A plus means it moved up.
        </p>
        <p className="mt-3">
          We don&apos;t show a change across a day on which we changed the scoring rule, because that move would be ours and
          not the agent&apos;s. The last such day was 27 December 2026:{' '}
          <Link href="/methodology#rule-change" className="underline underline-offset-2">what we corrected</Link>.
        </p>
      </>
    ),
  },
  {
    id: 'updates',
    title: 'How often rankings update',
    body: (
      <p>
        The overall ranking is recalculated every hour. Stars and code activity are read every day, and the evidence level is
        checked every week. Each day&apos;s ranks are saved and fingerprinted on the blockchain.
      </p>
    ),
  },
]

export default function HowItWorksPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 md:px-6">
      <div className="mb-10">
        <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">Methodology</p>
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>How rankings work</h1>
        <p className="mt-3 text-[15px] text-[#a3a9b8] max-w-xl">
          How AgentCrush scores and ranks AI agents, by the same rules for everyone.
        </p>
      </div>

      {/* TOC */}
      <nav className="mb-10 rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3">
        <p className="text-[12px] text-[#7a8296] mb-2">On this page</p>
        <ol className="space-y-1">
          {SECTIONS.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="text-[13px] text-[#a3a9b8] hover:text-[#eef0f5] transition-colors">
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
        <Link href="/rankings" className="text-[13px] font-medium text-[#a3a9b8] hover:text-[#a3a9b8] transition-colors">
          ← View rankings
        </Link>
        <Link href="/submit" className="text-[13px] font-medium text-[#7a8296] hover:text-[#a3a9b8] transition-colors">
          Submit your agent →
        </Link>
      </div>
    </main>
  )
}
