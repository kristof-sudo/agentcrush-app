// Evidence breakdown: one neutral bar per signal, mono figures. Unslop pass 2026-12-11.
export const DIMS = [
  { key: 'gh',  label: 'GitHub activity', short: 'GitHub' },
  { key: 'pkg', label: 'Package usage',   short: 'Packages' },
  { key: 'dep', label: 'Used by other projects', short: 'Deps' },
  { key: 'doc', label: 'Docs quality',    short: 'Docs' },
  { key: 'dis', label: 'Discussion',      short: 'Discussion' },
  { key: 'eco', label: 'Ecosystem',       short: 'Ecosystem' },
]

// scores: { gh, pkg, dep, doc, dis, eco } — values 0-100, null = no data
export default function ScoreBreakdown({ scores = {}, compact = false, showThreshold = false }) {
  if (compact) {
    return (
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {DIMS.map((d) => {
          const val = scores[d.key] ?? null
          return (
            <span key={d.key} className="text-[12px] text-[#7a8296]">
              {d.short} <span className="font-mono tabular-nums text-[#a3a9b8]">{val ?? '—'}</span>
            </span>
          )
        })}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      {DIMS.map((d) => {
        const val = scores[d.key] ?? null
        const pct = val != null ? Math.min(100, Math.max(0, val)) : 0
        return (
          <div key={d.key} className="grid grid-cols-[140px_1fr_40px] items-center gap-3 md:grid-cols-[180px_1fr_44px]">
            <span className="text-[14px] text-[#a3a9b8]">{d.label}</span>
            <div className="relative h-1.5 rounded-full bg-white/[0.06]">
              {val != null && <div className="h-1.5 rounded-full bg-[#a3a9b8]" style={{ width: `${pct}%` }} />}
              {showThreshold && <div className="absolute top-[-3px] h-3 w-px bg-white/40" style={{ left: '70%' }} />}
            </div>
            <span className="text-right font-mono text-[14px] tabular-nums text-[#eef0f5]">{val != null ? Math.round(val) : '—'}</span>
          </div>
        )
      })}
    </div>
  )
}
