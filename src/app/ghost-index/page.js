/**
 * /ghost-index — AgentCrush Ghost Index
 *
 * The % of indexed AI agents showing signs of life.
 * Updated daily. Only AgentCrush can produce this number.
 *
 * Mobile-first, 390px primary.
 */

import Link from 'next/link'
import { createClient } from '@supabase/supabase-js'

export const dynamic = 'force-dynamic'
export const revalidate = 3600

export const metadata = {
  title: 'Ghost Index · AgentCrush',
  description: 'What share of AI agents are actually still running? The AgentCrush Ghost Index measures it every day across x402, ERC-8004, MCP, A2A and open source.',
  alternates: { canonical: 'https://agentcrush.xyz/ghost-index' },
  openGraph: {
    title: 'AgentCrush Ghost Index',
    description: 'The % of indexed AI agents showing signs of life. Updated daily.',
    url: 'https://agentcrush.xyz/ghost-index',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'AgentCrush Ghost Index' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush Ghost Index',
    description: 'What % of the agent economy is actually alive?',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Dataset',
  name: 'AgentCrush Ghost Index',
  description: 'Daily liveness measurement of the AI agent ecosystem. Measures what % of indexed agents show observable activity signals.',
  url: 'https://agentcrush.xyz/ghost-index',
  creator: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  distribution: {
    '@type': 'DataDownload',
    encodingFormat: 'application/json',
    contentUrl: 'https://agentcrush.xyz/api/ghost-index/v1',
  },
  measurementTechnique: 'activity_status field + last_event_at timestamp from AgentCrush index pipeline',
}

function supabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

async function getGhostData() {
  const sb = supabase()

  // Latest snapshot
  const { data: latest } = await sb
    .from('ghost_index_daily')
    .select('*')
    .order('snapshot_date', { ascending: false })
    .limit(1)
    .single()

  // 30-day history for sparkline
  const { data: history } = await sb
    .from('ghost_index_daily')
    .select('snapshot_date, liveness_score')
    .order('snapshot_date', { ascending: false })
    .limit(90)

  // Fallback: compute live from view
  if (!latest) {
    const { data: live } = await sb.from('ghost_index_live').select('*').single()
    return { current: live, history: [], fromLive: true }
  }

  return { current: latest, history: (history || []).slice().reverse(), fromLive: false }
}


const CATEGORY_LABELS = {
  developer:    'Developer',
  tokenized:    'Tokenized',
  service:      'Service',
  model_family: 'Model families',
  mcp_server:   'MCP servers',
}


// Categories with no liveness signal yet (no GitHub repo / activity feed) — showing
// '0% alive' would be a measurement artifact, not real signal, so we mark them pending.
// Service now has GitHub liveness from the refresh worker; only tokenized remains.
const INGESTION_PENDING_CATEGORIES = new Set(['tokenized'])

export default async function GhostIndexPage() {
  let ghostData
  try {
    ghostData = await getGhostData()
  } catch (_) {
    ghostData = null
  }

  const current = ghostData?.current
  const history = ghostData?.history ?? []

  const score = current ? Number(current.liveness_score) : null
  const categories = current?.category_breakdown ?? {}

  // 7-day delta from history (needs 8+ daily snapshots)
  const delta7d = (score != null && history.length >= 8)
    ? Number((score - Number(history[history.length - 8].liveness_score)).toFixed(1))
    : null

  // 90-day line (latest 90 days, oldest first)
  const W = 640, H = 160, P = 6
  const vals = history.map((h) => Number(h.liveness_score))
  const lo = vals.length ? Math.max(0, Math.floor(Math.min(...vals) - 5)) : 0
  const hi = vals.length ? Math.min(100, Math.ceil(Math.max(...vals) + 5)) : 100
  const px = (i) => P + (i / Math.max(vals.length - 1, 1)) * (W - 2 * P)
  const py = (v) => P + (1 - (v - lo) / Math.max(hi - lo, 1)) * (H - 2 * P)
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(' ')
  const fmt = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const CAT_ORDER = ['developer', 'service', 'mcp_server', 'model_family', 'tokenized']

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main className="bg-[#0b0d14]">
        <div className="mx-auto max-w-5xl px-4 pb-24 pt-12 md:px-6 md:pt-16">
          <div className="text-[13px] text-[#7a8296]">Ghost Index</div>
          <h1 className="mt-2 max-w-3xl text-[36px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[48px]" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
            How many AI agents are still running?
          </h1>
          <p className="mt-4 max-w-3xl text-[17px] leading-relaxed text-[#a3a9b8]">
            Every day we check every agent we follow for signs of life: code pushed, payments made, endpoints answering. The Ghost Index is the share that is still active.
          </p>

          <section className="mt-12 rounded-2xl border border-white/[0.08] bg-[#11141c] p-6 md:p-8">
            {score != null ? (
              <div className="grid gap-8 md:grid-cols-[auto_1fr] md:items-end">
                <div>
                  <div className="text-[13px] text-[#7a8296]">Active today</div>
                  <div className="mt-1 font-mono text-[72px] leading-none tabular-nums text-[#eef0f5] md:text-[88px]">{score}<span className="text-[36px] text-[#7a8296]">%</span></div>
                  <div className="mt-3 text-[15px] text-[#a3a9b8]">
                    {delta7d != null && delta7d !== 0
                      ? <><span style={{ color: delta7d > 0 ? '#4cc38a' : '#e5484d' }}>{delta7d > 0 ? '+' : ''}{delta7d} points</span> vs a week ago</>
                      : 'Unchanged vs a week ago'}
                  </div>
                </div>
                {vals.length > 1 && (
                  <div>
                    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full">
                      <path d={line} fill="none" stroke="#eef0f5" strokeWidth="1.6" strokeLinejoin="round" />
                    </svg>
                    <div className="mt-1 flex justify-between text-[12px] text-[#7a8296]">
                      <span>{fmt(history[0].snapshot_date)}</span><span>Last {vals.length} days</span><span>{fmt(history[history.length - 1].snapshot_date)}</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[15px] text-[#7a8296]">Updating. Check back shortly.</p>
            )}
          </section>

          {Object.keys(categories).length > 0 && (
            <section className="mt-14 border-t border-white/[0.06] pt-10">
              <h2 className="text-[17px] font-medium text-[#eef0f5]">By category</h2>
              <div className="mt-6 flex flex-col gap-4">
                {CAT_ORDER.filter((c) => categories[c]).map((cat) => {
                  const pct = Number(categories[cat].liveness)
                  const pending = INGESTION_PENDING_CATEGORIES.has(cat)
                  return (
                    <div key={cat} className="grid grid-cols-[120px_1fr_56px] items-center gap-4 md:grid-cols-[180px_1fr_64px]">
                      <span className="text-[15px] text-[#a3a9b8]">{CATEGORY_LABELS[cat] || cat}</span>
                      <div className="h-1.5 rounded-full bg-white/[0.06]">
                        {!pending && <div className="h-1.5 rounded-full bg-[#a3a9b8]" style={{ width: `${Math.max(pct, 1)}%` }} />}
                      </div>
                      <span className="text-right font-mono text-[15px] tabular-nums text-[#eef0f5]">{pending ? '—' : `${pct}%`}</span>
                    </div>
                  )
                })}
              </div>
              {Object.keys(categories).some((c) => INGESTION_PENDING_CATEGORIES.has(c)) && (
                <p className="mt-5 text-[14px] text-[#7a8296]">A dash means we don’t collect an activity signal for that category yet, so we don’t guess.</p>
              )}
            </section>
          )}

          <section className="mt-14 grid gap-10 border-t border-white/[0.06] pt-10 md:grid-cols-3">
            {[
              { t: 'A low number is the finding', d: 'Agents get announced much faster than they get shipped and kept running. Many are prototypes or projects that went quiet. The index measures that gap against the same bar every day.' },
              { t: 'A gauge of a maturing market', d: 'As agents start earning money and running all the time, the number rises. When it passes 50%, the agent economy has arrived.' },
              { t: 'Why we keep the ghosts', d: 'Tracking the dead is what makes the living count. It lets us show when agents stop and when they come back, instead of a flattering snapshot.' },
            ].map((x) => (
              <div key={x.t}>
                <h3 className="text-[16px] font-medium text-[#eef0f5]">{x.t}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-[#a3a9b8]">{x.d}</p>
              </div>
            ))}
          </section>

          <section className="mt-14 border-t border-white/[0.06] pt-10">
            <h2 className="text-[17px] font-medium text-[#eef0f5]">How we measure it</h2>
            <div className="mt-4 grid max-w-3xl gap-3 text-[15px] leading-relaxed text-[#a3a9b8]">
              <p><span className="text-[#eef0f5]">Active</span> means we saw a public sign of activity in the last 30 days: a code push, an on-chain transaction, a post, or an endpoint that answered.</p>
              <p><span className="text-[#eef0f5]">Inactive</span> means we saw none. It’s a lower bound: an agent running privately, with no public signal, counts as inactive.</p>
              <p>Updated every day at 23:50 UTC.</p>
            </div>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
              <Link href="/ghost-report" className="text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60">The Ghost Report: famous agents that went dark</Link>
              <Link href="/methodology" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-4 hover:text-[#eef0f5]">Methodology</Link>
              <a href="/api/ghost-index/v1" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-4 hover:text-[#eef0f5]">Free JSON API</a>
            </div>
          </section>
        </div>
      </main>
    </>
  )
}
