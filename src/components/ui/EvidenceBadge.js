// Quiet status line: "Ranked on evidence". Unslop pass 2026-12-11.
export default function EvidenceBadge({ size = 'md', muted = false }) {
  const fs = size === 'sm' ? 12 : size === 'lg' ? 14 : 13
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" style={{ fontSize: fs, color: muted ? '#7a8296' : '#a3a9b8', lineHeight: 1 }}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: muted ? '#7a8296' : '#4cc38a' }} />
      Ranked on evidence
    </span>
  )
}
