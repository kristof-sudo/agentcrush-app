// Quiet status line for agents we track but cannot rank yet. Unslop pass 2026-12-11.
export default function IndexedBadge({ size = 'md' }) {
  const fs = size === 'sm' ? 12 : 13
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" style={{ fontSize: fs, color: '#7a8296', lineHeight: 1 }}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full border border-[#7a8296]" />
      Tracked, not enough evidence to rank yet
    </span>
  )
}
