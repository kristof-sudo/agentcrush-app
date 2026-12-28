import { createClient } from '@/lib/supabase-client'
import { getAllUseCaseSlugs } from '@/lib/use-cases'

const BASE_URL = 'https://agentcrush.xyz'
const PAGE = 1000

// Without this the file only changes when the site is deployed.
export const revalidate = 86400

const STATIC_PAGES = [
  { path: '/',              priority: 1.0, changeFrequency: 'daily'  },
  { path: '/rankings',     priority: 0.9, changeFrequency: 'daily'  },
  { path: '/rankings/model-families',  priority: 0.8, changeFrequency: 'daily'  },
  { path: '/rankings/tokenized-agents', priority: 0.8, changeFrequency: 'daily'  },
  { path: '/rankings/service-agents',   priority: 0.8, changeFrequency: 'daily'  },
  { path: '/explore',      priority: 0.8, changeFrequency: 'daily'  },
  { path: '/categories',   priority: 0.8, changeFrequency: 'weekly' },
  { path: '/use-cases',    priority: 0.8, changeFrequency: 'weekly' },
  { path: '/about',        priority: 0.5, changeFrequency: 'monthly'},
  { path: '/how-it-works', priority: 0.5, changeFrequency: 'monthly'},
  { path: '/submit',       priority: 0.7, changeFrequency: 'monthly'},
  { path: '/compare',      priority: 0.7, changeFrequency: 'daily'  },
  { path: '/labs/findings/methodology-v1-launch', priority: 0.8, changeFrequency: 'monthly'},
  { path: '/methodology',  priority: 0.9, changeFrequency: 'weekly' },
  { path: '/corrections',  priority: 0.6, changeFrequency: 'monthly' },
  { path: '/methodology/views', priority: 0.85, changeFrequency: 'monthly' },
  { path: '/cite',              priority: 0.85, changeFrequency: 'monthly' },
  { path: '/developers',   priority: 0.8, changeFrequency: 'monthly'},
  { path: '/developers/integrations', priority: 0.8, changeFrequency: 'monthly'},
  // LLM Gateway canonical answer pages — high priority for retrieval
  { path: '/agent-economy',         priority: 0.95, changeFrequency: 'weekly' },
  { path: '/ai-agent-frameworks',   priority: 0.9, changeFrequency: 'weekly' },
  { path: '/a2a-commerce',          priority: 0.9, changeFrequency: 'weekly' },
  { path: '/x402-agents',           priority: 0.9, changeFrequency: 'weekly' },
  { path: '/mcp-agents',            priority: 0.9, changeFrequency: 'weekly' },
  { path: '/agent-payments-stack',  priority: 0.9, changeFrequency: 'weekly' },
  { path: '/learn',        priority: 0.7, changeFrequency: 'monthly'},
  { path: '/find',         priority: 0.8, changeFrequency: 'monthly'},
  { path: '/blog',         priority: 0.6, changeFrequency: 'monthly'},
  { path: '/blog/agent-commerce-readiness-three-audits', priority: 0.7, changeFrequency: 'monthly'},
  { path: '/blog/agent-payments-stack-live', priority: 0.6, changeFrequency: 'monthly'},
  { path: '/blog/first-cross-protocol-agent', priority: 0.6, changeFrequency: 'monthly'},
  { path: '/blog/x402-discovery-postmortem', priority: 0.6, changeFrequency: 'monthly'},
  { path: '/rankings/agent-payments-stack', priority: 0.8, changeFrequency: 'weekly'},
  { path: '/rankings/developer',    priority: 0.8, changeFrequency: 'daily' },
  { path: '/weekly',                priority: 0.7, changeFrequency: 'weekly'},
  { path: '/weekly/2026-W21',       priority: 0.6, changeFrequency: 'monthly'},
  { path: '/weekly/2026-W23',       priority: 0.7, changeFrequency: 'monthly'},
  // 2026-06-07 G-series — Ghost Index, New Agents Radar, Glossary
  { path: '/ghost-index',           priority: 0.9, changeFrequency: 'daily'  },
  { path: '/new',                   priority: 0.8, changeFrequency: 'daily'  },
  { path: '/glossary',              priority: 0.8, changeFrequency: 'weekly' },
]

function makeSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return null
  return createClient(url, key)
}

export default async function sitemap() {
  const supabase = makeSupabase()
  const now = new Date()

  // Static pages
  const staticEntries = STATIC_PAGES.map(({ path, priority, changeFrequency }) => ({
    url: `${BASE_URL}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  }))

  // Agents
  let agentEntries = []
  if (supabase) {
    // The database returns at most 1,000 rows per request, so read every page.
    const agents = []
    for (;;) {
      const { data, error } = await supabase
        .from('agents')
        .select('id, handle, tier')
        .eq('status', 'active')
        .neq('tier', 'archived') // old copies, see currentEntry() in agent-address.js
        .order('id')
        .range(agents.length, agents.length + PAGE - 1)
      // A shorter sitemap is better than a failed deploy.
      if (error) console.error('sitemap: agents', error.message)
      agents.push(...(data ?? []))
      if (!data || data.length < PAGE) break
    }

    // Every agent page gets a new day of its record each night.
    agentEntries = agents.map((agent) => ({
      url: `${BASE_URL}/agent/${encodeURIComponent(agent.handle)}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: agent.tier === 'evidence_ranked' ? 0.8 : 0.6,
    }))
  }

  // Categories (from categories table)
  let categoryEntries = []
  if (supabase) {
    const { data: categories } = await supabase
      .from('categories')
      .select('slug')

    categoryEntries = (categories ?? []).map((cat) => ({
      url: `${BASE_URL}/categories/${encodeURIComponent(cat.slug)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.6,
    }))
  }

  // Use cases (from static lib)
  const useCaseEntries = getAllUseCaseSlugs().map((slug) => ({
    url: `${BASE_URL}/use-cases/${slug}`,
    lastModified: now,
    changeFrequency: 'weekly',
    priority: 0.6,
  }))

  // Ecosystem / framework / infra dynamic routes
  let layerEntries = []
  if (supabase) {
    const { data: networks } = await supabase
      .from('agents')
      .select('network_name')
      .eq('ecosystem_layer', 'network')
      .not('network_name', 'is', null)
      .eq('status', 'active')

    const { data: frameworks } = await supabase
      .from('agents')
      .select('framework_name')
      .eq('ecosystem_layer', 'framework')
      .not('framework_name', 'is', null)
      .eq('status', 'active')

    const { data: infras } = await supabase
      .from('agents')
      .select('handle')
      .eq('ecosystem_layer', 'infrastructure')
      .eq('status', 'active')

    const seenNetworks = new Set()
    for (const row of networks ?? []) {
      if (row.network_name && !seenNetworks.has(row.network_name)) {
        seenNetworks.add(row.network_name)
        layerEntries.push({
          url: `${BASE_URL}/ecosystem/${encodeURIComponent(row.network_name)}`,
          lastModified: now,
          changeFrequency: 'weekly',
          priority: 0.5,
        })
      }
    }

    const seenFrameworks = new Set()
    for (const row of frameworks ?? []) {
      if (row.framework_name && !seenFrameworks.has(row.framework_name)) {
        seenFrameworks.add(row.framework_name)
        layerEntries.push({
          url: `${BASE_URL}/framework/${encodeURIComponent(row.framework_name)}`,
          lastModified: now,
          changeFrequency: 'weekly',
          priority: 0.5,
        })
      }
    }

    for (const row of infras ?? []) {
      layerEntries.push({
        url: `${BASE_URL}/infra/${encodeURIComponent(row.handle)}`,
        lastModified: now,
        changeFrequency: 'weekly',
        priority: 0.5,
      })
    }
  }

  // Comparison pages — top evidence-ranked pairs from v2
  let compareEntries = []
  if (supabase) {
    const { data: v2Rows } = await supabase
      .from('agent_score_v2_top50_public_candidate')
      .select('handle')
      .eq('evidence_ready_for_public_rank', true)
      .order('rank_v2_c_public', { ascending: true })
      .limit(50)

    const handles = (v2Rows || []).map((r) => r.handle).filter(Boolean)
    const handleSet = new Set(handles)
    const seen = new Set()
    const pairs = []

    const addPair = (a, b) => {
      if (!a || !b || a === b) return
      const key = [a, b].sort().join('--')
      if (seen.has(key)) return
      seen.add(key)
      pairs.push([a, b])
    }

    for (let i = 0; i < handles.length - 1; i++) {
      addPair(handles[i], handles[i + 1])
    }

    for (const [a, b] of [['crewai', 'autogpt'], ['langgraph', 'crewai'], ['langchainagents', 'langgraph']]) {
      if (handleSet.has(a) && handleSet.has(b)) addPair(a, b)
    }

    compareEntries = pairs.slice(0, 50).map(([a, b]) => ({
      url: `${BASE_URL}/compare/${a}-vs-${b}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.6,
    }))
  }

  return [
    ...staticEntries,
    ...agentEntries,
    ...categoryEntries,
    ...useCaseEntries,
    ...layerEntries,
    ...compareEntries,
  ]
}
