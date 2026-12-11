'use client'

import { useState } from 'react'

const LIVENESS = {
  alive:   { label: 'Active',   dot: '#4cc38a' },
  dormant: { label: 'Dormant',  dot: '#d4a24c' },
  ghost:   { label: 'Inactive', dot: '#7a8296' },
  unknown: { label: 'Unknown',  dot: '#7a8296' },
}
const TRUST = {
  trusted:    { label: 'Trusted' },
  unverified: { label: 'Unverified' },
  caution:    { label: 'Caution' },
  ghost:      { label: 'Inactive' },
}

function fmtStars(n) {
  if (n == null) return null
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`
  return String(n)
}
function ago(days) {
  if (days == null) return 'unknown'
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 60) return `${days}d ago`
  return `${Math.round(days / 30)}mo ago`
}
function rankLabel(res) {
  if (res.rank) return `#${res.rank}`
  if (res.tier === 'evidence_ranked') return 'Ranked'
  if (res.tier === 'indexed') return 'Indexed'
  return '—'
}

export default function GhostCheck({ alivePct, totalAgents }) {
  const [q, setQ] = useState('')
  const [state, setState] = useState('idle')
  const [res, setRes] = useState(null)

  async function run(e) {
    e?.preventDefault()
    const input = q.trim()
    if (!input) return
    setState('loading'); setRes(null)
    try {
      const r = await fetch(`/api/ghost-check?q=${encodeURIComponent(input)}`)
      setRes(await r.json()); setState('done')
    } catch { setState('error') }
  }

  const L = res?.found ? (LIVENESS[res.liveness] || LIVENESS.unknown) : null
  const T = res?.found ? (TRUST[res.trust] || TRUST.unverified) : null
  const stars = res?.found ? fmtStars(res.stars) : null

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#11141c] p-5 md:p-6">
      <form onSubmit={run} className="flex flex-col sm:flex-row gap-2">
        <label htmlFor="agent-check" className="sr-only">Agent to check</label>
        <input
          id="agent-check"
          value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Agent name, GitHub link, @handle or website"
          className="h-12 flex-1 rounded-lg border border-white/[0.1] bg-[#0b0d14] px-4 text-[15px] text-[#eef0f5] placeholder:text-[#7a8296] outline-none transition-colors focus:border-white/[0.3]"
          autoCapitalize="off" autoCorrect="off" spellCheck="false"
        />
        <button type="submit" disabled={state === 'loading' || !q.trim()}
          className="h-12 rounded-lg bg-[#eef0f5] px-6 text-[15px] font-medium text-[#0b0d14] transition-colors hover:bg-white active:scale-[0.98] disabled:opacity-40">
          {state === 'loading' ? 'Checking' : 'Check'}
        </button>
      </form>
      <p className="mt-3 text-[13px] text-[#7a8296]">
        Try <button type="button" onClick={() => setQ('crewai')} className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">crewai</button>
        {alivePct != null && totalAgents != null && (
          <> · {Number(totalAgents).toLocaleString()} agents tracked, {alivePct}% still active</>
        )}
      </p>

      {state === 'error' && <p className="mt-4 text-[14px] text-[#e5484d]">Something went wrong. Try again</p>}

      {state === 'done' && res && !res.found && (
        <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#0b0d14] px-4 py-4">
          <div className="text-[15px] text-[#eef0f5]">Not in the AgentCrush index yet</div>
          <div className="mt-1 text-[14px] text-[#a3a9b8]">
            We track {totalAgents != null ? Number(totalAgents).toLocaleString() : 'thousands of'} agents and this one isn&apos;t among them.{' '}
            <a href="/submit" className="text-[#eef0f5] underline decoration-white/25 underline-offset-2">Submit it</a>
          </div>
        </div>
      )}

      {state === 'done' && res && res.found && (
        <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0d14]">
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
            <div className="min-w-0">
              <div className="truncate text-[15px] font-medium text-[#eef0f5]">{res.display_name || res.handle}</div>
              <div className="truncate font-mono text-[12px] text-[#7a8296]">@{res.handle}{res.category ? ` · ${res.category.replace(/_/g, ' ')}` : ''}</div>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-[13px]">
              <span className="flex items-center gap-1.5 text-[#a3a9b8]"><span className="h-1.5 w-1.5 rounded-full" style={{ background: L.dot }} />{L.label}</span>
              <span className="text-[#7a8296]">{T.label}</span>
            </div>
          </div>
          <div className="grid grid-cols-3 divide-x divide-white/[0.06]">
            <Receipt label={res.liveness_source !== 'none' ? 'Last commit' : 'Last signal'} value={ago(res.days_since_active)} />
            <Receipt label="GitHub stars" value={stars ?? '—'} />
            <Receipt label="AgentCrush rank" value={rankLabel(res)} />
          </div>
          <div className="flex flex-wrap items-center gap-4 border-t border-white/[0.06] px-4 py-3 text-[13px]">
            <a href={res.profile_url || `/agent/${res.handle}`} className="text-[#eef0f5] underline decoration-white/25 underline-offset-2">Full report</a>
            <a href="/find" className="text-[#a3a9b8] hover:text-[#eef0f5]">Find an alternative</a>
            {res.liveness === 'ghost' && <span className="ml-auto text-[#7a8296]">No code activity in 90+ days</span>}
          </div>
        </div>
      )}
    </div>
  )
}

function Receipt({ label, value }) {
  return (
    <div className="px-4 py-3">
      <div className="truncate font-mono text-[15px] tabular-nums text-[#eef0f5]">{value}</div>
      <div className="mt-0.5 text-[12px] text-[#7a8296]">{label}</div>
    </div>
  )
}
