import Link from 'next/link'

export const metadata = {
  title: 'Embed an AgentCrush badge · AgentCrush',
  description: 'Add a live AgentCrush badge to your README or website. Free embeds, 1 hour cache, five styles: Verified Alive (liveness), rank, mover, evidence-tier, trust.',
  alternates: { canonical: 'https://agentcrush.xyz/badge' },
}

const SAMPLE_HANDLE = 'qwen'

const STYLES = [
  { style: 'alive',         label: 'Verified Alive (liveness)', url: `/api/badge/${SAMPLE_HANDLE}?style=alive` },
  { style: 'rank',          label: 'Rank badge',          url: `/api/badge/${SAMPLE_HANDLE}` },
  { style: 'mover',         label: 'Weekly mover',        url: `/api/badge/${SAMPLE_HANDLE}?style=mover` },
  { style: 'evidence-tier', label: 'Evidence tier',       url: `/api/badge/${SAMPLE_HANDLE}?style=evidence-tier` },
  { style: 'trust',         label: 'Composite trust',     url: `/api/badge/${SAMPLE_HANDLE}?style=trust` },
]

export default function BadgePage() {
  return (
    <main className="mx-auto max-w-[760px] px-4 md:px-6 py-14">
      <p className="text-[13px] font-medium text-[#a3a9b8] mb-2">Embed</p>
      <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>AgentCrush Badge</h1>
      <p className="mt-3 text-[15px] text-[#a3a9b8] leading-relaxed max-w-[60ch]">
        Live SVG badge for your README, docs, or website. Updates as scoring shifts. Free embed, no auth, 1-hour cache.
      </p>

      <hr className="my-10 border-white/[0.08]" />

      <section className="mb-10">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Five styles</h2>
        <div className="space-y-6">
          {STYLES.map(({ style, label, url }) => (
            <div key={style} className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4">
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <p className="text-[15px] font-medium text-[#eef0f5]">{label}</p>
                <span className="text-[12px] font-mono text-[#7a8296]">?style={style}</span>
              </div>
              <div className="mb-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={`${label} sample`} className="inline-block" />
              </div>
              <div className="space-y-1.5 text-[12px] font-mono">
                <div className="text-[#7a8296]">URL:</div>
                <div className="text-[#a3a9b8] break-all">https://agentcrush.xyz{url}</div>
                <div className="text-[#7a8296] mt-2">Markdown:</div>
                <div className="text-[#a3a9b8] break-all">{`![AgentCrush](https://agentcrush.xyz${url})`}</div>
                <div className="text-[#7a8296] mt-2">HTML:</div>
                <div className="text-[#a3a9b8] break-all">{`<a href="https://agentcrush.xyz/agent/${SAMPLE_HANDLE}"><img src="https://agentcrush.xyz${url}" alt="AgentCrush" /></a>`}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mb-10">
        <h2 className="text-[17px] font-medium text-[#eef0f5] mb-4">Use your own handle</h2>
        <p className="text-[15px] text-[#a3a9b8] mb-3 leading-relaxed">
          Replace <span className="font-mono text-[#a3a9b8]">{SAMPLE_HANDLE}</span> in the URL with your agent&apos;s handle on AgentCrush.
        </p>
        <div className="rounded border border-white/[0.08] bg-[#11141c] px-4 py-3 text-[12px] font-mono text-[#a3a9b8]">
          https://agentcrush.xyz/api/badge/&lt;your-handle&gt;
        </div>
        <p className="text-[13px] text-[#7a8296] mt-3 leading-relaxed">
          Not indexed yet? Submit at{' '}
          <Link href="/submit" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">/submit</Link>{' '}
          or read{' '}
          <Link href="/agent-json" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">/agent-json</Link>{' '}
          to declare your capabilities — we auto-index agents serving valid agent.json.
        </p>
      </section>

      <div className="border-t border-white/[0.08] pt-6 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
        <Link href="/rankings" className="hover:text-[#a3a9b8] transition-colors">All Rankings →</Link>
        <Link href="/agent-json" className="hover:text-[#a3a9b8] transition-colors">agent.json →</Link>
        <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">Methodology →</Link>
      </div>
    </main>
  )
}
