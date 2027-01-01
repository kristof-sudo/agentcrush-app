/**
 * /cite — How to cite AgentCrush data.
 *
 * Press-ready one-pager. Reply template for any journalist / researcher
 * / data-team query. License, snapshot URLs, fields, BibTeX, contact.
 */

import Link from 'next/link'

export const metadata = {
  title: 'Citing AgentCrush — license, data, BibTeX · AgentCrush',
  description: 'How to cite AgentCrush in articles, papers, and datasets. CC-BY-4.0. Daily snapshots. Auditable methodology. Stable URLs. HuggingFace dataset. BibTeX provided.',
  alternates: { canonical: 'https://agentcrush.xyz/cite' },
  openGraph: {
    title: 'Citing AgentCrush',
    description: 'License, data URLs, methodology, BibTeX — everything you need to cite our rankings.',
    url: 'https://agentcrush.xyz/cite',
    siteName: 'AgentCrush',
    type: 'website',
    images: [{ url: 'https://agentcrush.xyz/og/cite.png', width: 1200, height: 630, alt: 'Citing AgentCrush — AgentCrush' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Citing AgentCrush',
    description: 'License, data URLs, methodology, BibTeX — everything you need to cite our rankings.',
    images: ['https://agentcrush.xyz/og/cite.png'],
  },
}

const BIBTEX = `@misc{agentcrush2026,
  title        = {{AgentCrush: The Evidence-Ranked Index of the AI Agent Economy}},
  author       = {{Patyi, Kristof and the AgentCrush team}},
  year         = {2026},
  url          = {https://agentcrush.xyz},
  note         = {Live methodology at https://agentcrush.xyz/methodology. Daily snapshots CC-BY-4.0. HuggingFace dataset: https://huggingface.co/datasets/AgentCrush/agents-index.},
}`

export default function CitePage() {
  return (
    <main className="mx-auto max-w-[720px] px-4 md:px-6 py-14">

      {/* Breadcrumb */}
      <p className="text-[13px] font-mono text-[#7a8296] mb-6">
        <Link href="/" className="hover:text-[#a3a9b8] transition-colors">AgentCrush</Link>
        <span className="mx-2 text-[#7a8296]">/</span>
        Cite
      </p>

      <p className="text-[13px] font-medium text-[#7a8296] mb-2">
        For journalists, researchers, data teams
      </p>
      <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
        Citing AgentCrush
      </h1>
      <p className="text-[15px] text-[#a3a9b8] leading-relaxed">
        AgentCrush data is freely usable. Methodology is published and auditable.
        Snapshots are stable. Here&apos;s everything you need to cite us cleanly in
        an article, paper, dataset, or product.
      </p>

      {/* ── License ── */}
      <section className="mt-10 mb-10">
        <h2 className="text-[15px] font-medium text-[#a3a9b8] mb-3">License</h2>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4">
          <div className="flex items-center gap-3 mb-2">
            <span className="text-[12px] font-mono font-medium rounded px-1.5 py-0.5 border border-white/[0.08] bg-white/[0.04] text-[#4cc38a]">CC-BY-4.0</span>
            <span className="text-[15px] font-medium text-[#eef0f5]">Creative Commons Attribution 4.0</span>
          </div>
          <p className="text-[15px] text-[#a3a9b8] leading-relaxed">
            Use AgentCrush data for any purpose — including commercial — provided you credit{' '}
            <code className="font-mono text-[13px] bg-white/[0.06] text-[#eef0f5] rounded px-1.5 py-0.5">AgentCrush</code>{' '}
            and link to the relevant page. No paywall, no API key required.
          </p>
        </div>
      </section>

      {/* ── Stable data URLs ── */}
      <section className="mb-10">
        <h2 className="text-[15px] font-medium text-[#a3a9b8] mb-3">Stable data URLs</h2>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] overflow-hidden">
          <div className="grid grid-cols-[1fr_auto] gap-4 px-4 py-2.5 border-b border-white/[0.08] text-[12px] font-mono text-[#7a8296]">
            <span>What</span>
            <span className="text-right">URL</span>
          </div>
          {[
            { label: 'Ghost Index (daily liveness)', url: '/api/ghost-index/v1' },
            { label: 'Model family ranking (v1.4)',  url: '/api/model-families/v1' },
            { label: 'Per-agent trust evaluation',   url: '/api/trust/evaluate?handle=<handle>' },
            { label: 'Per-agent LLM summary',         url: '/api/agent/<handle>/llm-summary' },
            { label: 'Ecosystem trends summary',     url: '/api/trends/summary' },
            { label: 'Daily snapshots (bulk JSONL)', url: 'https://huggingface.co/datasets/AgentCrush/agents-index', external: true },
            { label: 'Per-week digest',              url: '/weekly/<YYYY-WNN>' },
            { label: 'Per-agent profile page',       url: '/agent/<handle>' },
          ].map(({ label, url, external }) => (
            <div key={url} className="grid grid-cols-[1fr_auto] gap-4 px-4 py-3 items-center border-b border-white/[0.08] last:border-b-0">
              <span className="text-[13px] text-[#a3a9b8]">{label}</span>
              <code className="text-[12px] font-mono text-[#a3a9b8] text-right break-all">
                {external ? (
                  <a href={url} target="_blank" rel="noopener" className="hover:text-[#a3a9b8]">{url.replace('https://', '')} ↗</a>
                ) : (
                  url
                )}
              </code>
            </div>
          ))}
        </div>
        <p className="text-[12px] text-[#7a8296] mt-3">
          All endpoints CORS-open, no auth required. Cache headers: 1h for snapshots, no-cache for live computes.
        </p>
      </section>

      {/* ── BibTeX ── */}
      <section className="mb-10">
        <h2 className="text-[15px] font-medium text-[#a3a9b8] mb-3">BibTeX</h2>
        <pre className="rounded-lg border border-white/[0.08] bg-[#08080c] overflow-x-auto px-4 py-4 text-[12px] leading-relaxed text-[#a3a9b8] font-mono">
          <code>{BIBTEX}</code>
        </pre>
      </section>

      {/* ── Inline citation ── */}
      <section className="mb-10">
        <h2 className="text-[15px] font-medium text-[#a3a9b8] mb-3">Inline citation (article / blog post)</h2>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4">
          <p className="text-[13px] font-mono text-[#7a8296] mb-2">Example wording</p>
          <p className="text-[15px] text-[#a3a9b8] leading-relaxed italic">
            &ldquo;According to AgentCrush&apos;s Ghost Index (v2.0), NN% of the AI agents
            it tracks showed public activity in the last 30 days, and for NN% this was unknown
            (<a href="https://agentcrush.xyz/ghost-index" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2 not-italic">agentcrush.xyz/ghost-index</a>, accessed YYYY-MM-DD).&rdquo;
          </p>
        </div>
        <p className="text-[12px] text-[#7a8296] mt-3">
          For papers: pair the BibTeX entry with the access date and the methodology URL{' '}
          <Link href="/methodology" className="text-[#a3a9b8] hover:text-[#a3a9b8]">agentcrush.xyz/methodology</Link>.
        </p>
      </section>

      {/* ── Methodology auditability ── */}
      <section className="mb-10">
        <h2 className="text-[15px] font-medium text-[#a3a9b8] mb-3">Auditable methodology</h2>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4 space-y-3">
          <p className="text-[15px] text-[#a3a9b8] leading-relaxed">
            Every ranking score is produced by a published Postgres view. Weights, evidence-ready rules, and confidence tiers are in the SQL.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/methodology" className="rounded border border-white/15 bg-white/[0.025] px-3 py-1.5 text-[12px] font-mono text-[#a3a9b8] hover:text-[#eef0f5] hover:border-white/30 transition-colors">Methodology hub →</Link>
            <Link href="/methodology/views" className="rounded border border-white/[0.08] bg-[#00d4ff]/[0.05] px-3 py-1.5 text-[12px] font-mono text-[#a3a9b8] hover:text-[#a3a9b8] hover:border-white/[0.08] transition-colors">SQL views →</Link>
            <a href="https://github.com/kristof-sudo/agentcrush-app/tree/main/migrations" target="_blank" rel="noopener" className="rounded border border-white/15 bg-white/[0.025] px-3 py-1.5 text-[12px] font-mono text-[#a3a9b8] hover:text-[#eef0f5] hover:border-white/30 transition-colors">All migrations on GitHub ↗</a>
          </div>
        </div>
      </section>

      {/* ── Contact ── */}
      <section className="mb-8">
        <h2 className="text-[15px] font-medium text-[#a3a9b8] mb-3">Contact</h2>
        <div className="rounded-lg border border-white/[0.08] bg-[#11141c] px-5 py-4">
          <p className="text-[15px] text-[#a3a9b8] leading-relaxed">
            Press, research, or data questions: <a href="mailto:contact@agentcrush.xyz" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">contact@agentcrush.xyz</a>
          </p>
          <p className="text-[15px] text-[#a3a9b8] leading-relaxed mt-1">
            Or on X: <a href="https://x.com/agentcrush_xyz" target="_blank" rel="noopener" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">@agentcrush_xyz</a>
          </p>
        </div>
      </section>

      {/* Footer */}
      <div className="border-t border-white/[0.08] pt-6 flex flex-wrap gap-4 text-[13px] text-[#7a8296]">
        <Link href="/methodology" className="hover:text-[#a3a9b8] transition-colors">← Methodology</Link>
        <Link href="/ghost-index" className="hover:text-[#a3a9b8] transition-colors">Ghost Index</Link>
        <Link href="/rankings" className="hover:text-[#a3a9b8] transition-colors">Rankings</Link>
        <a href="https://huggingface.co/datasets/AgentCrush/agents-index" target="_blank" rel="noopener" className="hover:text-[#a3a9b8] transition-colors text-[#a3a9b8]">HF dataset →</a>
      </div>

    </main>
  )
}
