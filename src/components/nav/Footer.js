import Link from 'next/link'

const COLUMNS = [
  {
    title: 'Data',
    links: [
      { href: '/rankings', label: 'Rankings' },
      { href: '/ghost-index', label: 'Ghost Index' },
      { href: '/new', label: 'New agents' },
      { href: '/changes', label: 'Daily changes' },
      { href: '/dataset', label: 'Dataset' },
    ],
  },
  {
    title: 'Developers',
    links: [
      { href: '/developers/integrations', label: 'Add to your AI' },
      { href: '/developers/mcp', label: 'MCP server' },
      { href: '/developers', label: 'API' },
      { href: '/pricing', label: 'Pricing' },
      { href: '/submit', label: 'List your agent' },
    ],
  },
  {
    title: 'Trust',
    links: [
      { href: '/methodology', label: 'Methodology' },
      { href: '/oracle', label: 'On-chain record' },
      { href: '/corrections', label: 'Corrections' },
      { href: '/glossary', label: 'Glossary' },
      { href: '/cite', label: 'Cite us' },
    ],
  },
  {
    title: 'Company',
    links: [
      { href: '/about', label: 'About' },
      { href: '/blog', label: 'Research' },
      { href: '/use-cases', label: 'Use cases' },
      { href: '/terms', label: 'Terms' },
      { href: '/privacy', label: 'Privacy' },
      { href: 'https://x.com/agentcrush_xyz', label: 'X' },
    ],
  },
]

export default function Footer() {
  return (
    <footer className="border-t border-white/[0.06] bg-[#0b0d14]">
      <div className="mx-auto max-w-6xl px-4 py-16 md:px-6">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(4,1fr)]">
          <div className="max-w-xs">
            {/* eslint-disable-next-line @next/next/no-img-element -- vector file, nothing to optimize */}
            <img src="/brand/logo-on-dark.svg" alt="AgentCrush" width={155} height={26} loading="lazy" />
            <p className="mt-4 text-[14px] leading-relaxed text-[#7a8296]">
              The background check for AI agents. No pay-to-rank. Each day’s record is locked on-chain.
            </p>
            <a href="mailto:contact@agentcrush.xyz" className="mt-4 inline-block text-[14px] text-[#a3a9b8] transition-colors hover:text-[#eef0f5]">
              contact@agentcrush.xyz
            </a>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title}>
              <div className="mb-3 text-[13px] text-[#7a8296]">{col.title}</div>
              <ul className="space-y-2">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="text-[14px] text-[#a3a9b8] transition-colors hover:text-[#eef0f5]">{l.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 border-t border-white/[0.06] pt-6 text-[13px] text-[#7a8296]">
          © {new Date().getFullYear()} AgentCrush
        </div>
      </div>
    </footer>
  )
}
