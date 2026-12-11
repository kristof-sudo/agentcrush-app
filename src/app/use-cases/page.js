import Link from 'next/link'
import { USE_CASES } from '@/lib/use-cases'
import { supabaseAnon } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'AI Agent Use Cases | AgentCrush',
  description: 'Discover the best AI agents for every use case — coding, research, trading, browser automation, and more. Curated picks per use case with live evidence-ranked status.',
}

const USE_CASE_ICONS = {
  'coding-automation':        '⚙️',
  'research-automation':      '🔬',
  'multi-agent-orchestration':'🕸️',
  'crypto-trading':           '📈',
  'browser-automation':       '🌐',
  'data-analysis':            '📊',
  'customer-support':         '💬',
  'code-review':              '🔍',
}

async function fetchAgentStatuses(allHandles) {
  if (!allHandles.length) return {}
  const supabase = supabaseAnon()
  const { data } = await supabase
    .from('agents')
    .select('handle, tier')
    .in('handle', allHandles)
  const byHandle = {}
  for (const a of data || []) {
    byHandle[a.handle.toLowerCase()] = a.tier || 'indexed'
  }
  return byHandle
}

export default async function UseCasesPage() {
  const entries = Object.entries(USE_CASES)

  // Collect all unique curated handles across all use cases, then look them
  // up in one query. Compute real indexed + evidence-ranked counts per card.
  const allHandles = Array.from(new Set(
    entries.flatMap(([, uc]) => (uc.handles || []).map(h => h.toLowerCase()))
  ))
  const statuses = await fetchAgentStatuses(allHandles)

  // Per-card counts
  const cardData = entries.map(([slug, uc]) => {
    const handles = (uc.handles || []).map(h => h.toLowerCase())
    const indexed = handles.filter(h => statuses[h]).length
    const evidenceRanked = handles.filter(h => statuses[h] === 'evidence_ranked').length
    return { slug, uc, indexed, evidenceRanked, total: handles.length }
  })

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 md:px-6">
      <div className="mb-6">
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Use Cases</h1>
        <p className="mt-1 font-mono text-[13px] text-[#7a8296]">
          Find the right agent for your workflow. {entries.length} use cases — each with a curated short list of agents picked for the job. Click through for live evidence signals.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cardData.map(({ slug, uc, indexed, evidenceRanked, total }) => (
          <Link
            key={slug}
            href={`/use-cases/${slug}`}
            className="relative rounded-lg border border-white/[0.08] bg-[#11141c] px-4 py-3 overflow-hidden transition-all hover:border-white/[0.08] group block"
          >
            {/* Corner accents */}
            <span className="pointer-events-none absolute top-0 left-0 w-2 h-2 border-t border-l border-white/[0.08]" />
            <span className="pointer-events-none absolute top-0 right-0 w-2 h-2 border-t border-r border-white/[0.08]" />
            <span className="pointer-events-none absolute bottom-0 left-0 w-2 h-2 border-b border-l border-white/[0.08]" />
            <span className="pointer-events-none absolute bottom-0 right-0 w-2 h-2 border-b border-r border-white/[0.08]" />

            <div className="flex items-center gap-2.5 mb-2">
              <span className="text-[17px]">{USE_CASE_ICONS[slug]}</span>
              <span className="font-mono font-medium text-[#eef0f5] text-[15px]">
                {uc.title}
              </span>
            </div>
            <p className="font-mono text-[13px] text-[#a3a9b8] leading-relaxed line-clamp-2 mb-2">
              {uc.description}
            </p>

            {/* Meta row: real counts */}
            <div className="flex items-center justify-between gap-2 mt-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-[12px] text-[#7a8296]">
                  {total} curated
                </span>
                {indexed > 0 && (
                  <>
                    <span className="text-[#7a8296] text-[12px]">·</span>
                    <span className="font-mono text-[12px] text-[#a3a9b8]">
                      {indexed} indexed
                    </span>
                  </>
                )}
                {evidenceRanked > 0 && (
                  <>
                    <span className="text-[#7a8296] text-[12px]">·</span>
                    <span className="font-mono text-[12px] font-medium text-[#4cc38a]">
                      {evidenceRanked} evidence-ranked
                    </span>
                  </>
                )}
              </div>
              <span className="font-mono text-[13px] text-[#e91e80] shrink-0">View →</span>
            </div>
          </Link>
        ))}
      </div>

      {/* Methodology + discovery */}
      <div className="mt-8 rounded-xl border border-white/[0.08] bg-[#11141c] px-5 py-4">
        <p className="font-mono text-[12px] text-[#7a8296] mb-2">How use cases work</p>
        <p className="text-[13px] text-[#a3a9b8] leading-relaxed">
          Each use case is a curated short list — agents that match the job in our view. The <span className="text-[#a3a9b8]">curated</span> count is the picks; <span className="text-[#a3a9b8]">indexed</span> is how many of those picks AgentCrush is actively tracking; <span className="text-[#4cc38a]">evidence-ranked</span> is how many have passed multi-signal corroboration. To browse by category instead, see <Link href="/categories" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">/categories</Link>. To explore the full index see <Link href="/explore" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">/explore</Link> or <Link href="/rankings" className="text-[#a3a9b8] hover:text-[#a3a9b8] underline underline-offset-2">/rankings</Link>.
        </p>
      </div>
    </main>
  )
}
