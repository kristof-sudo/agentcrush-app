export const metadata = {
  title: 'MCP Server Rankings · AgentCrush',
  description: 'Evidence-ranked Model Context Protocol servers. Tool count, registry listings, install popularity, and real-world adoption across Smithery, mcp.so, and the official MCP registry.',
  alternates: { canonical: 'https://agentcrush.xyz/rankings/mcp-servers' },
  openGraph: {
    title: 'MCP Server Rankings · AgentCrush',
    description: 'Top MCP servers ranked by tool count, GitHub stars, registry listings, and install popularity.',
    url: 'https://agentcrush.xyz/rankings/mcp-servers',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/api/og?title=MCP%20Server%20Rankings&kicker=MCP&subtitle=Tool%20count%2C%20registry%20listings%2C%20install%20popularity', width: 1200, height: 630, alt: 'MCP Server Rankings — AgentCrush' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MCP Server Rankings · AgentCrush',
    description: 'Top MCP servers ranked by tool count, GitHub stars, registry listings, and install popularity.',
    images: ['https://agentcrush.xyz/api/og?title=MCP%20Server%20Rankings&kicker=MCP&subtitle=Tool%20count%2C%20registry%20listings%2C%20install%20popularity'],
  },
}

import RankingShell from '@/components/rankings/RankingShell'
import RankingList from '@/components/rankings/RankingList'
import Link from 'next/link'
import { supabaseAnon } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

/** Colour accent for MCP category — orange/amber */
const MCP_COLOR = '#f97316'
const MCP_GLOW  = 'rgba(249,115,22,0.5)'
const MCP_DIM   = 'rgba(249,115,22,0.25)'

function CornerAccent() {
  return (
    <>
      <span className="pointer-events-none absolute top-0 left-0 w-3 h-3 border-t border-l" style={{ borderColor: MCP_DIM }} />
      <span className="pointer-events-none absolute top-0 right-0 w-3 h-3 border-t border-r" style={{ borderColor: MCP_DIM }} />
      <span className="pointer-events-none absolute bottom-0 left-0 w-3 h-3 border-b border-l" style={{ borderColor: MCP_DIM }} />
      <span className="pointer-events-none absolute bottom-0 right-0 w-3 h-3 border-b border-r" style={{ borderColor: MCP_DIM }} />
    </>
  )
}

/** Registry pill */
function RegistryPill({ name }) {
  const labels = {
    official:  { label: 'Official', color: '#00d4ff' },
    smithery:  { label: 'Smithery', color: '#a78bfa' },
    mcp_so:    { label: 'mcp.so',   color: '#4ade80' },
    glama:     { label: 'Glama',    color: '#fb923c' },
    continue:  { label: 'Continue', color: '#60a5fa' },
  }
  const cfg = labels[name] || { label: name, color: '#ffffff60' }
  return (
    <span
      className="inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider border"
      style={{ color: cfg.color, borderColor: cfg.color + '40', background: cfg.color + '10' }}
    >
      {cfg.label}
    </span>
  )
}

/** Transport badge */
function TransportBadge({ type }) {
  const colors = { http: '#00d4ff', stdio: '#a78bfa', sse: '#4ade80' }
  const c = colors[type] || '#ffffff60'
  return (
    <span
      className="inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[9px] border"
      style={{ color: c, borderColor: c + '40', background: c + '10' }}
    >
      {type}
    </span>
  )
}

/** Single MCP server row */
function MCPServerRow({ rank, server }) {
  const isOfficialAnthropicRepo =
    server.github_url?.includes('modelcontextprotocol/servers') ||
    server.github_url?.includes('modelcontextprotocol/server')
  const isAgentCrush = server.handle === 'agentcrush-mcp'

  return (
    <div
      className="relative flex flex-col sm:flex-row sm:items-start gap-3 rounded-lg border border-white/[0.06] bg-[#0a0a14] px-4 py-3 overflow-hidden transition-colors hover:border-white/[0.12]"
      style={isAgentCrush ? { borderColor: MCP_DIM } : {}}
    >
      <CornerAccent />

      {/* Rank */}
      <div className="flex items-center gap-3 sm:gap-4 sm:w-10 shrink-0">
        <span className="font-mono text-xl font-bold tabular-nums" style={{ color: rank <= 3 ? MCP_COLOR : 'rgba(255,255,255,0.25)' }}>
          {rank}
        </span>
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {/* Name row */}
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <span className="font-bold text-white/90 text-sm leading-snug">
            {server.name || server.handle}
          </span>
          {isAgentCrush && (
            <span className="inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider border"
              style={{ color: MCP_COLOR, borderColor: MCP_DIM, background: 'rgba(249,115,22,0.08)' }}>
              ★ THIS INDEX
            </span>
          )}
          {isOfficialAnthropicRepo && !isAgentCrush && (
            <span className="inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider border border-[rgba(0,212,255,0.3)] text-[#00d4ff] bg-[rgba(0,212,255,0.06)]">
              Anthropic Official
            </span>
          )}
        </div>

        {/* Description */}
        {server.description && (
          <p className="font-mono text-[11px] text-white/45 leading-relaxed mb-2 line-clamp-2">
            {server.description}
          </p>
        )}

        {/* Signals row */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Tool count */}
          {server.tool_count != null && (
            <span className="font-mono text-[11px] text-white/50">
              <span className="text-white/70 font-bold">{server.tool_count}</span> tools
            </span>
          )}

          {/* Stars */}
          {server.github_stars != null && (
            <span className="font-mono text-[11px] text-white/50">
              <span className="text-white/70">★</span> {server.github_stars.toLocaleString()}
            </span>
          )}

          {/* Transport types */}
          {server.transport_types?.length > 0 && (
            <div className="flex gap-1">
              {server.transport_types.map(t => <TransportBadge key={t} type={t} />)}
            </div>
          )}

          {/* Registry listings */}
          {server.registry_listings?.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {server.registry_listings.map(r => <RegistryPill key={r} name={r} />)}
            </div>
          )}
        </div>
      </div>

      {/* Score + links */}
      <div className="flex sm:flex-col items-center sm:items-end gap-3 sm:gap-1.5 shrink-0">
        {server.score != null && (
          <div className="text-right">
            <div className="font-mono text-lg font-bold tabular-nums" style={{ color: MCP_COLOR, textShadow: `0 0 12px ${MCP_GLOW}` }}>
              {Number(server.score).toFixed(1)}
            </div>
            <div className="font-mono text-[9px] text-white/25 uppercase tracking-widest">score</div>
          </div>
        )}
        <div className="flex gap-2">
          {server.github_url && (
            <a
              href={server.github_url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[10px] text-white/30 hover:text-white/60 transition-colors"
            >
              GH →
            </a>
          )}
          {server.npx_install && (
            <span
              className="font-mono text-[10px] text-white/25"
              title={`npx ${server.npx_install}`}
            >
              npx
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export default async function MCPServersPage() {
  const supabase = supabaseAnon()

  // Fetch MCP servers from the scoring view (includes metadata join + score calc)
  // Falls back to raw agents query if the view doesn't exist yet (pre-migration)
  let rows = []
  let usingFallback = false

  // Primary: query the scoring view (populated after migration)
  const { data: scoreViewData } = await supabase
    .from('agent_score_mcp_server_v1')
    .select('*')
    .limit(50)

  if (scoreViewData?.length) {
    rows = scoreViewData.map((r, i) => ({ ...r, rank: i + 1 }))
  } else {
    // Fallback: raw agents query with correct column names (display_name/bio/primary_category)
    usingFallback = true
    const { data: fallbackData } = await supabase
      .from('agents')
      .select('handle, display_name, bio, tier, website_url, github_url')
      .eq('primary_category', 'mcp_server')
      .order('created_at', { ascending: false })
      .limit(50)

    rows = (fallbackData || []).map((a, i) => ({
      handle: a.handle,
      name: a.display_name,
      description: a.bio,
      tier: a.tier,
      homepage_url: a.website_url,
      github_url: a.github_url,
      github_stars: null,
      github_forks: null,
      follower_count: null,
      rank: i + 1,
      score: null,
      tool_count: null,
      transport_types: null,
      registry_listings: null,
      npx_install: null,
    }))
  }

  // For each row, fetch mcp_server_metadata if not already joined
  if (rows.length > 0 && !rows[0].tool_count && !rows[0].transport_types) {
    const handles = rows.map(r => r.handle)
    const { data: metaData } = await supabase
      .from('mcp_server_metadata')
      .select('handle, tool_count, transport_types, registry_listings, npx_install')
      .in('handle', handles)

    if (metaData?.length) {
      const metaByHandle = Object.fromEntries(metaData.map(m => [m.handle, m]))
      rows = rows.map(r => ({
        ...r,
        ...(metaByHandle[r.handle] || {}),
      }))
    }
  }

  const evidenceRanked = rows.filter(r => r.tier === 'evidence_ranked')
  const indexed = rows.filter(r => r.tier !== 'evidence_ranked')
  const totalRegistryListings = rows.reduce((acc, r) => acc + (r.registry_listings?.length || 0), 0)

  // We never rank ourselves.
  const ordered = [...evidenceRanked, ...indexed].filter((r) => !/agentcrush/i.test(`${r.handle} ${r.name || ''}`))
  const hasStars = ordered.some((r) => Number(r.github_stars) > 0)
  const listRows = ordered.map((r, i) => ({
    handle: r.handle, name: r.name || r.display_name || r.handle, avatar: null, rank: i + 1,
    score: r.score, delta: 0,
    signals: { tools: r.tool_count, stars: r.github_stars, reg: Array.isArray(r.registry_listings) ? r.registry_listings.length : null },
  }))
  return (
    <RankingShell
      active="/rankings/mcp-servers"
      title="MCP servers"
      intro="The Model Context Protocol servers your assistant can plug into, ranked on what they offer and how widely they are used."
      signalsNote="Signals: number of tools, adoption, and how many registries list the server (official registry, Smithery, mcp.so). Our own server is never ranked."
    >
      <RankingList rows={listRows} signals={[{ key: 'tools', label: 'Tools' }, ...(hasStars ? [{ key: 'stars', label: 'Stars' }] : []), { key: 'reg', label: 'Registries' }]} />
    </RankingShell>
  )
}
