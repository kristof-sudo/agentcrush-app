'use client'

/**
 * HistoryChart — the agent's daily record: rank (inverted, lower = better) or
 * score, with a daily active/inactive strip underneath. Dependency-free SVG.
 * Unslop pass 2026-12-11: one neutral line, quiet controls, no start-date
 * caption (we never advertise how long the record is).
 */

import { useMemo, useState } from 'react'
import { comparableRows, SCORING_RULE_SINCE } from '@/lib/scoringRules'

const RANGES = [
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
]

const METRICS = [
  { key: 'rank', label: 'Rank' },
  { key: 'score', label: 'Score' },
]

function fmtDate(d) {
  return new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function Toggle({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-md px-2.5 py-1 text-[13px] transition-colors ${active ? 'bg-white/[0.08] text-[#eef0f5]' : 'text-[#7a8296] hover:text-[#a3a9b8]'}`}
    >
      {children}
    </button>
  )
}

export default function HistoryChart({ series = [] }) {
  const [metric, setMetric] = useState('rank')
  const [range, setRange] = useState('90')
  const [hover, setHover] = useState(null)

  const view = useMemo(() => {
    const days = RANGES.find((r) => r.key === range)?.days ?? 90
    return series.filter((p) => p[metric] != null).slice(-days)
  }, [series, metric, range])

  if (series.length < 2 || view.length < 2) return null

  const W = 640
  const H = 190
  const PAD = { t: 10, r: 4, b: 26, l: 4 }
  const iw = W - PAD.l - PAD.r
  const ih = H - PAD.t - PAD.b - 10

  const vals = view.map((p) => p[metric])
  let lo = Math.min(...vals)
  let hi = Math.max(...vals)
  if (lo === hi) { lo -= 1; hi += 1 }
  const inverted = metric === 'rank'

  const x = (i) => PAD.l + (i / Math.max(view.length - 1, 1)) * iw
  const y = (v) => {
    const t = (v - lo) / (hi - lo)
    return PAD.t + (inverted ? t : 1 - t) * ih
  }

  const path = view.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(' ')
  // the change figure stays inside one scoring rule
  const comparable = comparableRows(view, 'd')
  const sinceRule = comparable.length < view.length
  const first = comparable[0]
  const last = view[view.length - 1]
  // an agent can lose its rank; then the newest value in the line is an old one
  const unranked = series[series.length - 1][metric] == null
  const delta = metric === 'rank' ? first.rank - last.rank : last.score - first.score
  const activeDays = view.filter((p) => p.alive === true).length
  const observedDays = view.filter((p) => p.alive != null).length

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * W
    const i = Math.round(((px - PAD.l) / iw) * (view.length - 1))
    if (i >= 0 && i < view.length) setHover(i)
  }
  const h = hover != null ? view[hover] : null

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#11141c] p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[17px] font-medium text-[#eef0f5]">Daily record</h2>
        <div className="flex items-center gap-1">
          {METRICS.map((m) => <Toggle key={m.key} active={metric === m.key} onClick={() => setMetric(m.key)}>{m.label}</Toggle>)}
          <span className="mx-1 h-4 w-px bg-white/10" />
          {RANGES.map((r) => <Toggle key={r.key} active={range === r.key} onClick={() => setRange(r.key)}>{r.label}</Toggle>)}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-mono text-[28px] tabular-nums text-[#eef0f5]">
          {h ? (metric === 'rank' ? `#${h.rank}` : h.score?.toLocaleString()) : unranked ? '—' : (metric === 'rank' ? `#${last.rank}` : last.score?.toLocaleString())}
        </span>
        <span className="text-[14px] text-[#7a8296]">
          {h
            ? `${fmtDate(h.d)} · ${h.alive == null ? 'activity not observed' : h.alive ? 'active' : 'no activity'}`
            : unranked
              ? `${metric === 'rank' ? 'no rank' : 'no score'} now, the last one is from ${fmtDate(last.d)}`
            : delta === 0
              ? (sinceRule ? `unchanged since our scoring rule changed on ${fmtDate(SCORING_RULE_SINCE)}` : `unchanged over ${range} days`)
              : `${delta > 0 ? 'up' : 'down'} ${Math.abs(delta).toLocaleString()} ${metric === 'rank' ? (Math.abs(delta) === 1 ? 'place' : 'places') : 'points'} ${sinceRule ? `since our scoring rule changed on ${fmtDate(SCORING_RULE_SINCE)}` : `over ${range} days`}`}
        </span>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-auto w-full" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {sinceRule && (
          <line x1={x(view.length - comparable.length - 0.5)} x2={x(view.length - comparable.length - 0.5)} y1={PAD.t} y2={PAD.t + ih} stroke="rgba(255,255,255,0.25)" strokeWidth="1" strokeDasharray="3 3" />
        )}
        <path d={path} fill="none" stroke="#eef0f5" strokeWidth="1.6" strokeLinejoin="round" />
        {h && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ih} stroke="rgba(255,255,255,0.2)" strokeWidth="1" />
            <circle cx={x(hover)} cy={y(h[metric])} r="3.5" fill="#eef0f5" />
          </>
        )}
        {view.map((p, i) => (
          <rect key={i} x={x(i) - iw / view.length / 2 + 0.5} y={PAD.t + ih + 10} width={Math.max(iw / view.length - 1, 1)} height="6" rx="1"
            fill={p.alive ? '#4cc38a' : 'rgba(255,255,255,0.12)'} opacity={p.alive ? 0.8 : 1} />
        ))}
        <text x={PAD.l} y={H - 2} fontSize="11" fill="#7a8296">{fmtDate(view[0].d)}</text>
        <text x={W - PAD.r} y={H - 2} fontSize="11" fill="#7a8296" textAnchor="end">{fmtDate(last.d)}</text>
      </svg>

      <p className="mt-3 text-[13px] text-[#7a8296]">
        {observedDays ? `Active on ${activeDays} of ${observedDays} ${observedDays === 1 ? 'day' : 'days'} with an activity reading. ` : 'No activity readings in this period yet. '}Each day&apos;s rank and score are part of the record we lock on Base.{' '}
        <a href="/oracle" className="text-[#a3a9b8] underline decoration-white/20 underline-offset-2 hover:text-[#eef0f5]">How to verify</a>
      </p>
    </section>
  )
}
