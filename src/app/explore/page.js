export const metadata = {
  title: 'Explore AI Agents · AgentCrush',
  description: 'Browse every AI agent AgentCrush tracks, across developer, model family, tokenized, service and MCP categories. Agents ranked on evidence appear first.',
  openGraph: {
    title: 'Explore AI Agents · AgentCrush',
    description: 'Browse every AI agent AgentCrush tracks. Agents ranked on evidence appear first.',
    url: 'https://agentcrush.xyz/explore',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'Explore AI Agents — AgentCrush' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Explore AI Agents · AgentCrush',
    description: 'Browse every AI agent AgentCrush tracks.',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

import { createClient } from '@/lib/supabase-client'
import ExploreSearch from '@/components/explore/ExploreSearch'
import Link from 'next/link'

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

// ISR: the index changes daily, not per-request. Re-fetching all ~1,400 agents
// on every page view was the /explore perf bottleneck.
export const revalidate = 3600

async function fetchAllAgents(supabase) {
  const PAGE = 1000
  const all = []
  let offset = 0
  while (true) {
    const { data, error } = await supabase
      .from('agents')
      .select('id, handle, display_name, archetype, tagline, tier, avatar_url, website_url, github_url')
      .eq('status', 'active')
      .neq('tier', 'archived')
      .range(offset, offset + PAGE - 1)
    if (error) throw new Error(error.message)
    if (!data || data.length === 0) break
    all.push(...data)
    if (data.length < PAGE) break
    offset += PAGE
  }
  return all
}

export default async function ExplorePage() {
  // Degrade gracefully (same pattern as /glossary and /ghost-report): a
  // build/revalidate must not hard-fail on a DB hiccup or missing env
  // (createClient throws inside the try). With no data we render a refresh
  // notice, never a wrong list.
  let agents = []
  let v2Rows = []
  try {
    const supabase = db()
    const [allAgents, v2] = await Promise.all([
      fetchAllAgents(supabase),
      supabase
        .from('agent_score_v2_top50_public_candidate')
        .select('handle, rank_v2_c_public, score_v2_c_public_candidate')
        .eq('evidence_ready_for_public_rank', true),
    ])
    agents = allAgents
    v2Rows = v2.data || []
  } catch (_) {
    // fall through to the empty-state render
  }

  if (agents.length === 0) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 md:px-6">
        <h1 className="text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[44px] font-normal mb-4" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Explore the agent index</h1>
        <p className="text-[15px] text-[#7a8296] mb-5">The index is refreshing — check back in a minute.</p>
      </main>
    )
  }

  const v2ByHandle = {}
  for (const row of v2Rows || []) {
    v2ByHandle[row.handle] = row
  }

  const sorted = [...agents].sort((a, b) => {
    const ae = a.tier === 'evidence_ranked'
    const be = b.tier === 'evidence_ranked'
    if (ae && !be) return -1
    if (!ae && be) return 1
    if (ae && be) {
      const aRank = v2ByHandle[a.handle]?.rank_v2_c_public ?? 9999
      const bRank = v2ByHandle[b.handle]?.rank_v2_c_public ?? 9999
      return aRank - bRank
    }
    return (a.display_name || a.handle || '').localeCompare(b.display_name || b.handle || '')
  })

  const agentsWithV2 = sorted.map((agent) => ({
    ...agent,
    v2_rank: v2ByHandle[agent.handle]?.rank_v2_c_public ?? null,
    v2_score: v2ByHandle[agent.handle]?.score_v2_c_public_candidate ?? null,
  }))

  const evidenceCount = agentsWithV2.filter((a) => a.tier === 'evidence_ranked').length

  const top4 = agentsWithV2.filter((a) => a.tier === 'evidence_ranked' && a.v2_rank != null).slice(0, 4)

  return (
    <main className="bg-[#0b0d14]">
      <div className="mx-auto max-w-7xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
        <div className="text-[13px] text-[#7a8296]">Explore</div>
        <h1 className="mt-2 text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>Every agent we track</h1>
        <p className="mt-4 max-w-3xl text-[17px] leading-relaxed text-[#a3a9b8]">Search the full index. Agents with enough evidence to rank come first; the rest are tracked every day until they do.</p>

        {top4.length > 0 && (
          <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {top4.map((a) => (
              <Link key={a.handle} href={`/agent/${encodeURIComponent(a.handle)}`}
                className="block rounded-xl border border-white/[0.08] bg-[#11141c] px-4 py-3 transition-colors hover:bg-[#1a1e28]">
                <div className="font-mono text-[13px] tabular-nums text-[#7a8296]">#{a.v2_rank}</div>
                <div className="mt-1 truncate text-[15px] text-[#eef0f5]">{a.display_name || a.handle}</div>
              </Link>
            ))}
          </div>
        )}

        <div className="mt-10">
          <ExploreSearch agents={agentsWithV2} />
        </div>
      </div>
    </main>
  )
}
