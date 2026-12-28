import Link from 'next/link'
import { createClient } from '@/lib/supabase-client'
import { supabaseAnon } from '@/lib/supabase'
import IndexFamilyStrip from '@/components/IndexFamilyStrip'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Agent Economy Index — AgentCrush',
  description:
    'Track AI agents, registries, protocols, and machine-readable credibility signals across the emerging agent economy.',
  openGraph: {
    title: 'Agent Economy Index — AgentCrush',
    description:
      'Track AI agents, registries, protocols, and machine-readable credibility signals across the emerging agent economy.',
    url: 'https://agentcrush.xyz/agent-economy-index',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630 }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Agent Economy Index — AgentCrush',
    description:
      'Track AI agents, registries, protocols, and machine-readable credibility signals across the emerging agent economy.',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

async function safeCount(supabase, table, filterFn) {
  try {
    const q = filterFn(supabase.from(table).select('id', { count: 'exact', head: true }))
    const { count, error } = await q
    return error ? null : (count ?? null)
  } catch {
    return null
  }
}

const TRACKED_SURFACES = [
  { name: 'Open-source / GitHub',                  status: 'Live',       note: 'commits, releases, stars, forks' },
  { name: 'npm / PyPI package usage',               status: 'Live',       note: 'download trends, weekly delta' },
  { name: 'Hacker News mentions',                   status: 'Live',       note: 'discourse signal, mention frequency' },
  { name: 'x402 endpoints / Bazaar',                status: 'Live',       note: '56,154 offers in the Coinbase Bazaar on 26 December 2026; collected daily' },
  { name: 'ERC-8004 on-chain registry',             status: 'Live',       note: 'daily multi-chain sync (Base + Ethereum); on-chain enumeration via mint logs' },
  { name: 'Machine-discoverability surfaces',       status: 'Live',       note: 'per-agent scan: .well-known/x402, agent-card, MCP manifest, OpenAPI, robots.txt' },
  { name: 'Dependency graph',                       status: 'Collecting', note: 'shadow signal — not yet in public scoring' },
  { name: 'Documentation quality',                  status: 'Collecting', note: 'shadow signal — not yet in public scoring' },
  { name: 'External A2A / MCP activity',             status: 'Live',       note: '409 A2A-supporting repos ingested daily via GitHub discovery (v0); live-endpoint ping deferred to v1' },
  { name: 'Agentverse / Fetch.ai',                  status: 'Live',       note: '10,000 agents ingested from agentverse.ai daily; AgentCrush listing registered' },
  { name: 'Virtuals Protocol',                      status: 'Live',       note: '40,598 agents from api.virtuals.io daily; market cap + holders + TVL (USD via VIRTUAL/USD feed)' },
  { name: 'Virtuals ACP / ERC-8183',               status: 'Monitoring', note: 'ACP layer monitoring; ERC-8183 contract not yet ingested' },
  { name: 'Daydreams / OpenServ / Giza',            status: 'Monitoring', note: 'monitoring; no structured data source yet' },
  { name: 'SURF / onchain sources',                 status: 'Monitoring', note: 'standard maturing; will build adapter once stable' },
]

const STATUS_STYLE = {
  Live:       'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  Collecting: 'bg-sky-500/10 text-sky-400 border-sky-500/20',
  Monitoring: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  Planned:    'bg-white/[0.04] text-white/30 border-white/[0.08]',
}

function SourceTag({ label }) {
  return (
    <span className="inline-block rounded border border-white/[0.08] bg-[#11141c] px-1.5 py-0.5 font-mono text-[12px] text-[#7a8296]">
      {label}
    </span>
  )
}

function MetricCard({ label, value, sub, source }) {
  const display = value === null || value === undefined ? '—' : value.toLocaleString()
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-white/[0.08] bg-[#11141c] p-4">
      <p className="text-[12px] font-medium text-[#7a8296]">{label}</p>
      <p className="text-3xl font-medium tracking-tight text-[#eef0f5]">{display}</p>
      {sub && <p className="text-[13px] text-[#7a8296]">{sub}</p>}
      <SourceTag label={source} />
    </div>
  )
}

// Paused 2026-12-11 (Kris: don't show the ~1,500 count publicly). Comes back when
// the 100k coverage expansion (brain G-28) is live. Temporary redirect, not permanent.
import { redirect } from 'next/navigation'
export default function AgentEconomyIndexPaused() {
  redirect('/ghost-index')
}
// To restore: git show de529dd:src/app/agent-economy-index/page.js
