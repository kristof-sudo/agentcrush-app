// Page shell for category ranking pages (Unslop pass 2026-12-11).
import Link from 'next/link'

const TABS = [
  { href: '/rankings/developer', label: 'Developer' },
  { href: '/rankings/model-families', label: 'Model families' },
  { href: '/rankings/tokenized-agents', label: 'Tokenized' },
  { href: '/rankings/service-agents', label: 'Service' },
  { href: '/rankings/mcp-servers', label: 'MCP servers' },
  { href: '/rankings/x402-merchants', label: 'x402 merchants' },
]

export default function RankingShell({ active, title, intro, signalsNote, children }) {
  return (
    <main className="bg-[#0b0d14]">
      <div className="mx-auto max-w-7xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
        <nav className="text-[13px] text-[#7a8296]">
          <Link href="/rankings" className="hover:text-[#a3a9b8]">Rankings</Link>
        </nav>
        <h1 className="mt-2 text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
          {title}
        </h1>
        <p className="mt-4 max-w-3xl text-[17px] leading-relaxed text-[#a3a9b8]">{intro}</p>
        {signalsNote && (
          <p className="mt-3 max-w-3xl text-[14px] leading-relaxed text-[#7a8296]">
            {signalsNote}{' '}
            <Link href="/methodology" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">How we score</Link>
          </p>
        )}
        <div className="mt-8 flex gap-1 overflow-x-auto border-b border-white/[0.06]">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href}
              className={`shrink-0 border-b-2 px-3 pb-3 text-[14px] transition-colors ${active === t.href ? 'border-[#eef0f5] text-[#eef0f5]' : 'border-transparent text-[#7a8296] hover:text-[#a3a9b8]'}`}>
              {t.label}
            </Link>
          ))}
        </div>
        <div className="mt-8">{children}</div>
      </div>
    </main>
  )
}
