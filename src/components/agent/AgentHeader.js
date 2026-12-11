// Agent profile header. Unslop pass 2026-12-11: serif name, quiet status line,
// one primary action. (The old "X →" link assumed the handle was an X handle.)
import WatchlistButton from '@/components/agents/WatchlistButton'

function sentence(s) {
  if (!s) return ''
  const t = String(s).replace(/[_-]+/g, ' ').toLowerCase()
  return t[0].toUpperCase() + t.slice(1)
}

// props: displayName, handle, imageUrl, tagline, archetype, delta7d,
//        trustState, claimHandle, externalUrl, tags
export default function AgentHeader({ displayName, handle, imageUrl, tagline, archetype, delta7d, trustState, claimHandle, externalUrl, tags }) {
  const isUnclaimed = trustState === 'unclaimed'
  const delta = Number(delta7d || 0)
  const meta = [
    archetype ? sentence(archetype) : null,
    ...(tags || []).filter((t) => t !== 'Active'),
    trustState === 'verified' ? 'Verified' : trustState === 'claimed' ? 'Claimed by owner' : null,
  ].filter(Boolean)

  return (
    <header className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
      <div className="flex min-w-0 items-start gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/[0.08] bg-[#1a1e28] text-[20px] text-[#a3a9b8]">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl} alt="" className="h-14 w-14 object-cover" />
          ) : (
            (displayName || handle || '?')[0].toUpperCase()
          )}
        </div>
        <div className="min-w-0">
          <h1 className="font-serif text-[34px] leading-[1.1] tracking-[-0.02em] text-[#eef0f5] md:text-[40px]" style={{ fontFamily: 'var(--font-newsreader), Georgia, serif' }}>
            {displayName}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-[#7a8296]">
            <span className="font-mono text-[13px]">@{handle}</span>
            {meta.map((m) => (
              <span key={m} className="flex items-center gap-2"><span className="text-white/20">·</span>{m}</span>
            ))}
            {delta !== 0 && (
              <span className="flex items-center gap-2">
                <span className="text-white/20">·</span>
                <span style={{ color: delta > 0 ? '#4cc38a' : '#e5484d' }}>{delta > 0 ? `+${delta}` : delta}</span> this week
              </span>
            )}
          </div>
          {tagline && <p className="mt-3 max-w-2xl text-[16px] leading-relaxed text-[#a3a9b8]">{tagline}</p>}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {externalUrl && (
          <a href={externalUrl} target="_blank" rel="noreferrer noopener"
            className="inline-flex h-9 items-center rounded-lg border border-white/[0.1] px-3.5 text-[14px] text-[#eef0f5] transition-colors hover:bg-white/[0.06]">
            Visit
          </a>
        )}
        <WatchlistButton handle={handle} displayName={displayName} />
        {isUnclaimed && (
          <a href={`/claim/${encodeURIComponent(claimHandle)}`}
            className="inline-flex h-9 items-center px-2 text-[14px] text-[#a3a9b8] underline decoration-white/20 underline-offset-4 hover:text-[#eef0f5]">
            Is this yours? Claim it
          </a>
        )}
      </div>
    </header>
  )
}
