/**
 * /ghost-index: the share of the agents in our daily record that are active, inactive or unknown.
 * Words and reading rules: src/lib/ghost-index.js. Mobile-first, 390px primary.
 */

import Link from 'next/link'
import { createClient } from '@/lib/supabase-client'
import { DEFINITION, FIRST_DAY, GHOST_INDEX_COLUMNS, readDay, weekChange } from '@/lib/ghost-index'

export const dynamic = 'force-dynamic'
export const revalidate = 3600

export const metadata = {
  title: 'Ghost Index · AgentCrush',
  description: 'What share of the AI agents we track is still active? Measured every day, with inactive and unknown shown separately.',
  alternates: { canonical: 'https://agentcrush.xyz/ghost-index' },
  openGraph: {
    title: 'AgentCrush Ghost Index',
    description: 'The share of AI agents that are active, inactive or unknown. Updated daily.',
    url: 'https://agentcrush.xyz/ghost-index',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'AgentCrush Ghost Index' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush Ghost Index',
    description: 'The share of AI agents that are active, inactive or unknown.',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Dataset',
  name: 'AgentCrush Ghost Index',
  description: 'Daily share of the AI agents tracked by AgentCrush that are active, inactive or unknown, by dated public signals of the last 30 days.',
  url: 'https://agentcrush.xyz/ghost-index',
  creator: { '@type': 'Organization', name: 'AgentCrush', url: 'https://agentcrush.xyz' },
  distribution: {
    '@type': 'DataDownload',
    encodingFormat: 'application/json',
    contentUrl: 'https://agentcrush.xyz/api/ghost-index/v1',
  },
  measurementTechnique: 'Dated public signals of the last 30 days, mostly code pushes. Version 2.0, shares from 27 December 2026.',
}

function supabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

async function getGhostData() {
  const { data } = await supabase()
    .from('ghost_index_daily')
    .select(`${GHOST_INDEX_COLUMNS}, category_breakdown`)
    .order('snapshot_date', { ascending: false })
    .limit(90)
  // Shares by the corrected rule exist for a few days on which the old value was still the published one.
  const row = (data || []).find((r) => r.active_pct != null)
  return { current: row ? readDay(row) : null, categories: row?.methodology_version === 'v1.0' ? {} : row?.category_breakdown ?? {}, days: (data || []).map(readDay).reverse() }
}

const CATEGORY_LABELS = {
  developer:    'Developer',
  tokenized:    'Tokenized',
  service:      'Service',
  model_family: 'Model families',
  mcp_server:   'MCP servers',
}


const CAT_ORDER = ['developer', 'service', 'mcp_server', 'model_family', 'tokenized']
const PARTS = [
  { key: 'active', label: 'Active', color: '#4cc38a' },
  { key: 'inactive', label: 'Inactive', color: '#5b6275' },
  { key: 'unknown', label: 'Unknown', color: '#2b3040' },
]

function Bar({ shares, className }) {
  return (
    <div className={`flex gap-px overflow-hidden rounded-full ${className}`} role="img" aria-label={PARTS.map((p) => `${p.label} ${shares[p.key]}%`).join(', ')}>
      {PARTS.filter((p) => shares[p.key] > 0).map((p) => <span key={p.key} style={{ width: `${shares[p.key]}%`, background: p.color }} />)}
    </div>
  )
}

export default async function GhostIndexPage() {
  let ghostData = null
  try {
    ghostData = await getGhostData()
  } catch { /* the page says that it is updating */ }
  const { current = null, categories = {}, days = [] } = ghostData ?? {}
  const delta7d = weekChange(current, days)

  // Two lines that never join: what we published under v1.0, and the corrected rule.
  const W = 640, H = 160, P = 6
  const oldLine = days.map((d, i) => ({ i, v: d.methodology_version === 'v1.0' ? d.liveness_score : null })).filter((p) => p.v != null)
  const newLine = days.map((d, i) => ({ i, v: d.active_pct })).filter((p) => p.v != null)
  const vals = [...oldLine, ...newLine].map((p) => p.v)
  const lo = vals.length ? Math.max(0, Math.floor(Math.min(...vals) - 5)) : 0
  const hi = vals.length ? Math.min(100, Math.ceil(Math.max(...vals) + 5)) : 100
  const px = (i) => P + (i / Math.max(days.length - 1, 1)) * (W - 2 * P)
  const py = (v) => P + (1 - (v - lo) / Math.max(hi - lo, 1)) * (H - 2 * P)
  const path = (points) => points.map((p, n) => `${n ? 'L' : 'M'}${px(p.i).toFixed(1)},${py(p.v).toFixed(1)}`).join(' ')
  const fmt = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const now = current && { active: current.active_pct, inactive: current.inactive_pct, unknown: current.unknown_pct }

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
            Every day we record for each agent whether it showed public activity in the last 30 days. The Ghost Index is the share that did. Where we cannot tell, we say unknown.
          </p>

          <section className="mt-12 rounded-2xl border border-white/[0.08] bg-[#11141c] p-6 md:p-8">
            {current ? (
              <div className="grid gap-8 md:grid-cols-[auto_1fr] md:items-end">
                <div>
                  <div className="text-[13px] text-[#7a8296]">Active on {fmt(current.date)}</div>
                  <div className="mt-1 font-mono text-[72px] leading-none tabular-nums text-[#eef0f5] md:text-[88px]">{now.active}<span className="text-[36px] text-[#7a8296]">%</span></div>
                  <div className="mt-3 text-[15px] text-[#a3a9b8]">
                    {delta7d == null ? null : delta7d === 0 ? 'Unchanged vs a week ago'
                      : <><span style={{ color: delta7d > 0 ? '#4cc38a' : '#e5484d' }}>{delta7d > 0 ? '+' : ''}{delta7d} points</span> vs a week ago</>}
                  </div>
                </div>
                <div>
                  <Bar shares={now} className="h-3" />
                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-[#a3a9b8]">
                    {PARTS.map((p) => (
                      <span key={p.key} className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
                        {p.label} <span className="font-mono tabular-nums text-[#eef0f5]">{now[p.key]}%</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[15px] text-[#7a8296]">Updating. Check back shortly.</p>
            )}
            {days.length > 1 && newLine.length > 0 && (
              <div className="mt-10">
                <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Active share per day. The old and the corrected rule are separate lines.">
                  <path d={path(oldLine)} fill="none" stroke="#7a8296" strokeWidth="1.6" strokeDasharray="3 4" strokeLinejoin="round" />
                  <path d={path(newLine)} fill="none" stroke="#4cc38a" strokeWidth="2" strokeLinejoin="round" />
                </svg>
                <div className="mt-1 flex justify-between text-[12px] text-[#7a8296]">
                  <span>{fmt(days[0].date)}</span><span>{fmt(days[days.length - 1].date)}</span>
                </div>
                <p className="mt-3 text-[14px] text-[#7a8296]">
                  Green: the corrected rule, from {fmt(FIRST_DAY)}.{oldLine.length > 0 && ' Dashed: what we published under the old rule. The two are not comparable.'}
                </p>
              </div>
            )}
          </section>

          <section id="correction" className="mt-14 scroll-mt-24 border-t border-white/[0.06] pt-10">
            <h2 className="text-[17px] font-medium text-[#eef0f5]">Why the number fell from 52% to 38%</h2>
            <div className="mt-4 grid max-w-3xl gap-3 text-[15px] leading-relaxed text-[#a3a9b8]">
              <p>The agents did not stop. We had counted wrong. Until the end of December 2026 the index also counted agents that carried an “active” label nobody updated, and it did not show how many we could not judge.</p>
              <p>For 30 December the old rule gave 52%. The corrected rule gives 38% active, 44% inactive and 18% unknown for the same day. We keep the old values as we published them.</p>
            </div>
            <Link href="/corrections#ghost-index-old-rule-2026" className="mt-4 inline-block text-[14px] text-[#a3a9b8] underline decoration-white/20 underline-offset-4 hover:text-[#eef0f5]">The correction</Link>
          </section>

          {Object.keys(categories).length > 0 && (
            <section className="mt-14 border-t border-white/[0.06] pt-10">
              <h2 className="text-[17px] font-medium text-[#eef0f5]">By category</h2>
              <div className="mt-6 flex flex-col gap-5">
                {CAT_ORDER.filter((c) => categories[c]).map((cat) => {
                  const c = categories[cat]
                  const shares = { active: Number(c.liveness), inactive: Number(c.inactive), unknown: Number(c.unknown) }
                  return (
                    <div key={cat} className="grid gap-2 md:grid-cols-[160px_1fr_300px] md:items-center md:gap-4">
                      <span className="text-[15px] text-[#eef0f5]">{CATEGORY_LABELS[cat]}</span>
                      <Bar shares={shares} className="h-2" />
                      <span className="text-[13px] tabular-nums text-[#a3a9b8]">{PARTS.map((p) => `${shares[p.key]}% ${p.label.toLowerCase()}`).join(' · ')}</span>
                    </div>
                  )
                })}
              </div>
              <p className="mt-5 max-w-3xl text-[14px] text-[#7a8296]">Most signals are code pushes. Tokenized agents and model families usually have no code repository that we can watch, so they are mostly unknown. These two and MCP servers are small groups here.</p>
            </section>
          )}

          <section className="mt-14 border-t border-white/[0.06] pt-10">
            <h2 className="text-[17px] font-medium text-[#eef0f5]">How we measure it</h2>
            <div className="mt-4 grid max-w-3xl gap-3 text-[15px] leading-relaxed text-[#a3a9b8]">
              {PARTS.map((p) => <p key={p.key}><span className="text-[#eef0f5]">{p.label}.</span> {DEFINITION[p.key]}</p>)}
              <p>An agent that runs privately, without public signals, can be inactive or unknown here and still work.</p>
              <p>The shares come from our daily record of 02:00 UTC, which has its fingerprint on the Base blockchain. {current && <>You can <a href={`/api/verify/rows?date=${current.date}`} className="text-[#eef0f5] underline decoration-white/25 underline-offset-4">read that day’s rows</a> and count them yourself.</>}</p>
            </div>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
              <Link href="/ghost-report" className="text-[#eef0f5] underline decoration-white/25 underline-offset-4 hover:decoration-white/60">The Ghost Report: famous agents that went dark</Link>
              <Link href="/methodology#ghost-index" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-4 hover:text-[#eef0f5]">Methodology</Link>
              <a href="/api/ghost-index/v1" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-4 hover:text-[#eef0f5]">Free JSON API</a>
            </div>
          </section>
        </div>
      </main>
    </>
  )
}
