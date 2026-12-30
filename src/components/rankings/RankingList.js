'use client'
// Shared ranking table for the category ranking pages (Unslop pass 2026-12-11).
// rows: [{ handle, name, note, avatar, rank, score, delta, signals: { key: number|string|null } }]
// signals: [{ key, label }]
// note: what the columns are, with units and date. A bare number like 96 under "Market value" says nothing.
import { useMemo, useState } from 'react'
import Link from 'next/link'

const PAGE = 50

const show = (v) => (typeof v === 'string' ? v : v != null ? Math.round(v).toLocaleString('en-US') : '—')

function Avatar({ src, name }) {
  const [ok, setOk] = useState(Boolean(src))
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#1a1e28] text-[12px] text-[#a3a9b8]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {ok ? <img src={src} alt="" className="h-full w-full object-cover" onError={() => setOk(false)} /> : (name || '?')[0].toUpperCase()}
    </span>
  )
}

export default function RankingList({ rows = [], signals = [], note, initialQuery = '' }) {
  const [q, setQ] = useState(initialQuery)
  const [limit, setLimit] = useState(PAGE)
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? rows.filter((r) => `${r.name} ${r.handle}`.toLowerCase().includes(t)) : rows
  }, [rows, q])
  const shown = filtered.slice(0, limit)
  // A column of dashes says nothing, so the weekly change appears only once an agent has one.
  const hasDelta = rows.some((r) => r.delta)
  const cols = `40px minmax(0,1fr) repeat(${signals.length}, 96px) ${hasDelta ? '64px ' : ''}64px`

  return (
    <div>
      <input
        value={q}
        onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }}
        placeholder="Search this ranking"
        className="h-10 w-full max-w-sm rounded-lg border border-white/[0.1] bg-[#11141c] px-3 text-[15px] text-[#eef0f5] placeholder:text-[#7a8296] focus:border-white/25 focus:outline-none"
      />
      {note && <p className="mt-6 max-w-3xl text-[14px] leading-relaxed text-[#a3a9b8]">{note}</p>}
      <div className="mt-4 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141c]">
        <div className={`hidden gap-3 border-b border-white/[0.06] px-5 py-3 text-[13px] text-[#7a8296] md:grid`}
          style={{ gridTemplateColumns: cols }}>
          <span className="text-right">#</span>
          <span>Agent</span>
          {signals.map((s) => <span key={s.key} className="text-right">{s.label}</span>)}
          {hasDelta && <span className="text-right">7 days</span>}
          <span className="text-right">Score</span>
        </div>
        {shown.length === 0 && <div className="px-5 py-6 text-[15px] text-[#7a8296]">No agents match “{q}”</div>}
        <ul className="divide-y divide-white/[0.05]">
          {shown.map((r) => (
            <li key={r.handle}>
              <Link href={`/agent/${encodeURIComponent(r.handle)}`}
                className="grid grid-cols-[32px_minmax(0,1fr)_56px] items-center gap-3 px-5 py-3 transition-colors hover:bg-white/[0.03] md:[grid-template-columns:var(--cols)]"
                style={{ '--cols': cols }}>
                <span className="text-right font-mono text-[13px] tabular-nums text-[#7a8296]">{r.rank}</span>
                <span className="flex min-w-0 items-center gap-3">
                  <Avatar src={r.avatar} name={r.name} />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] text-[#eef0f5]">{r.name}</span>
                    {/* Phones have no room for the columns, so the first two figures go under the name. */}
                    <span className="flex flex-wrap gap-x-3 text-[13px] text-[#a3a9b8] md:hidden">
                      {signals.slice(0, 2).filter((s) => r.signals[s.key] != null).map((s) => <span key={s.key}>{s.label} {show(r.signals[s.key])}</span>)}
                    </span>
                    {r.note && <span className="block truncate text-[13px] text-[#a3a9b8]">{r.note}</span>}
                  </span>
                </span>
                {signals.map((s) => (
                  <span key={s.key} className="hidden text-right font-mono text-[13px] tabular-nums text-[#a3a9b8] md:block">
                    {show(r.signals[s.key])}
                  </span>
                ))}
                {hasDelta && <span className="hidden text-right font-mono text-[13px] tabular-nums md:block" style={{ color: r.delta > 0 ? '#4cc38a' : r.delta < 0 ? '#e5484d' : '#7a8296' }}>
                  {r.delta > 0 ? `+${r.delta}` : r.delta < 0 ? r.delta : '—'}
                </span>}
                <span className="text-right font-mono text-[15px] tabular-nums text-[#eef0f5]">{r.score != null ? Math.round(r.score) : '—'}</span>
              </Link>
            </li>
          ))}
        </ul>
        {filtered.length > limit && (
          <button onClick={() => setLimit(limit + PAGE)} className="w-full border-t border-white/[0.06] px-5 py-3 text-left text-[14px] text-[#a3a9b8] hover:text-[#eef0f5]">
            Show more
          </button>
        )}
      </div>
    </div>
  )
}
