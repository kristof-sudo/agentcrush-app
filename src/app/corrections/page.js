import { CORRECTIONS } from '@/lib/corrections'

export const metadata = {
  title: 'Corrections · AgentCrush',
  description: 'Mistakes in what AgentCrush published: what was wrong, what it affected and what we changed.',
  alternates: { canonical: 'https://agentcrush.xyz/corrections' },
  openGraph: {
    title: 'What AgentCrush got wrong',
    description: 'Mistakes in what we published: what was wrong, what it affected and what we changed.',
    url: 'https://agentcrush.xyz/corrections',
    siteName: 'AgentCrush',
    type: 'website',
    images: [{ url: 'https://agentcrush.xyz/og/corrections.png', width: 1200, height: 630, alt: 'What we got wrong' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'What AgentCrush got wrong',
    description: 'Mistakes in what we published: what was wrong, what it affected and what we changed.',
    images: ['https://agentcrush.xyz/og/corrections.png'],
  },
}

const SERIF = { fontFamily: 'var(--font-newsreader), Georgia, serif' }

const day = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

export default function CorrectionsPage() {
  return (
    <main className="bg-[#0b0d14]">
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
        <h1 className="text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={SERIF}>
          Corrections
        </h1>
        <p className="mt-6 text-[17px] leading-relaxed text-[#a3a9b8]">
          When something we published was wrong, we say so here: what was wrong, what it affected and what we changed. Entries stay here after the fix.
        </p>

        {CORRECTIONS.map((c) => (
          <section key={c.id} id={c.id} className="mt-12 scroll-mt-24 border-t border-white/[0.06] pt-8">
            <h2 className="text-[20px] font-medium text-[#eef0f5]">{c.title}</h2>
            <p className="mt-2 text-[14px] text-[#7a8296]">
              {c.from && `Wrong since ${day(c.from)}. `}Found {day(c.found)}. {c.fixed ? `Fixed ${day(c.fixed)}.` : 'Fix in progress.'}
            </p>
            <dl className="mt-5 space-y-4 text-[16px] leading-relaxed text-[#a3a9b8]">
              {[
                ['What was wrong', c.wrong],
                ['What it affected', c.affected],
                ['What we changed', c.change],
                ['The daily record', c.record],
              ].filter(([, text]) => text).map(([label, text]) => (
                <div key={label}>
                  <dt className="text-[#eef0f5]">{label}</dt>
                  <dd className="mt-1">{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}

        <p className="mt-14 border-t border-white/[0.06] pt-8 text-[14px] leading-relaxed text-[#7a8296]">
          For agents: the same list as JSON at <a href="/api/corrections" className="font-mono text-[#eef0f5] underline decoration-white/25 underline-offset-4">/api/corrections</a>
        </p>
      </div>
    </main>
  )
}
