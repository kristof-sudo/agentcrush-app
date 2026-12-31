'use client'

import { useRef, useState } from 'react'

const ACTIVITY = {
  alive:   { text: 'Active', color: '#4cc38a' },
  dormant: { text: 'Not active', color: '#d4a24c' },
  ghost:   { text: 'Not active', color: '#e5484d' },
  unknown: { text: 'We hold no current signal', color: '#a3a9b8' },
}

function ago(days) {
  if (days == null) return null
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 60) return `${days} days ago`
  return `${Math.round(days / 30)} months ago`
}

/**
 * The check box in the hero. `children` is the text above it, `example` the card shown until a check runs.
 * The form is a plain GET to /rankings?q=, so it also works before (or without) JavaScript.
 */
export default function GhostCheck({ children, example }) {
  const [q, setQ] = useState('')
  const [state, setState] = useState('idle')
  const [res, setRes] = useState(null)
  const latest = useRef(0)

  async function check(value) {
    const input = value.trim()
    if (!input) return
    const run = ++latest.current
    setState('loading')
    try {
      const r = await fetch(`/api/ghost-check?q=${encodeURIComponent(input)}`)
      if (!r.ok) throw new Error(String(r.status))
      const answer = await r.json()
      // Not in our index: our live check may still know it, for example a tool we tried to start.
      const live = answer.found ? null : await liveFacts(input)
      if (run !== latest.current) return
      setRes({ ...answer, live }); setState('done')
    } catch { if (run === latest.current) setState('error') }
  }

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-16">
      <div className="min-w-0">
        {children}
        <form action="/rankings" method="get" onSubmit={(e) => { e.preventDefault(); check(q) }}
          className="mt-8 flex max-w-xl gap-2 rounded-xl border border-white/[0.14] bg-[#11141c] p-1.5 transition-colors focus-within:border-white/[0.35]">
          <label htmlFor="agent-check" className="sr-only">Agent to check</label>
          <input id="agent-check" name="q" required value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Agent name, link or @handle"
            className="h-12 min-w-0 flex-1 bg-transparent px-3 text-[16px] text-[#eef0f5] outline-none placeholder:text-[#7a8296]"
            autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck="false" />
          <button type="submit" aria-busy={state === 'loading'}
            className="h-12 shrink-0 rounded-lg bg-[#e91e80] px-6 text-[15px] font-medium text-white transition-colors hover:bg-[#d61a74]">
            {state === 'loading' ? 'Checking' : 'Check'}
          </button>
        </form>
        <p className="mt-3 text-[14px] text-[#a3a9b8]">
          Try{' '}
          <button type="button" onClick={() => { setQ('crewai'); check('crewai') }}
            className="py-1 text-[#eef0f5] underline decoration-white/30 underline-offset-4 hover:decoration-white">crewai</button>
          . Free, no account.
        </p>
      </div>

      <div aria-live="polite" className={`min-w-0 transition-opacity ${state === 'loading' ? 'opacity-60' : ''}`}>
        {state === 'error' && <p className="mb-4 text-[15px] text-[#e5484d]">The check didn&rsquo;t go through. Please try again.</p>}
        {state !== 'error' && res ? (res.found ? <Result res={res} /> : <NotFound input={res.input} live={res.live} />) : example}
      </div>
    </div>
  )
}

/** The answer of our free live check, or null when it made no check. */
async function liveFacts(input) {
  try {
    const r = await fetch(`/api/check/v1?target=${encodeURIComponent(input)}`)
    return r.ok ? await r.json() : null
  } catch { return null }
}

function NotFound({ input, live }) {
  return (
    <div className="rounded-2xl border border-white/[0.1] bg-[#11141c] p-6">
      <div className="break-words text-[20px] font-medium text-[#eef0f5]">{live ? input : `No record for ${input}`}</div>
      <p className="mt-2 text-[15px] leading-relaxed text-[#a3a9b8]">
        {live ? 'It has no profile in our rankings yet.' : 'We don’t track this one yet.'} That says nothing good or bad about it.
      </p>
      {live?.summary && (
        <div className="mt-4 border-t border-white/[0.08] pt-4">
          <div className="text-[14px] text-[#a3a9b8]">What we could find just now</div>
          <p className="mt-1 break-words text-[15px] leading-relaxed text-[#eef0f5]">{live.summary}</p>
          {live.same_name?.length > 0 && (
            <ul className="mt-3 space-y-1 text-[14px] text-[#a3a9b8]">
              {live.same_name.slice(0, 3).map((s) => (
                <li key={s.registry_name} className="break-words">{s.registry_name}, published by {s.publisher?.type === 'github_account' ? 'the GitHub account ' : ''}{s.publisher?.id ?? 'an unknown publisher'}</li>
              ))}
              {live.same_name_total > 3 && <li>and {live.same_name_total_is_minimum ? 'at least ' : ''}{live.same_name_total - 3} more</li>}
            </ul>
          )}
        </div>
      )}
      <a href="/submit" className="mt-4 inline-block text-[15px] text-[#eef0f5] underline decoration-white/30 underline-offset-4 hover:decoration-white">Send it to us</a>
    </div>
  )
}

function Result({ res }) {
  const activity = ACTIVITY[res.liveness] || ACTIVITY.unknown
  const last = ago(res.days_since_active)
  const stars = res.stars == null ? null : Number(res.stars).toLocaleString('en-US')
  const rows = [
    { q: 'Can it do the job?', a: stars ? `${stars} GitHub stars` : 'No public evidence yet', note: 'We haven’t tested it' },
    { q: 'Is it legit and still active?', a: last ? `${activity.text}, last code push ${last}` : activity.text, color: activity.color,
      note: res.verified && res.claimed ? 'Owner confirmed' : 'Owner not confirmed' },
    { q: 'What is its track record?', a: 'See its daily record', href: res.profile_url || `/agent/${encodeURIComponent(res.handle)}` },
  ]
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#11141c]">
      <div className="truncate border-b border-white/[0.08] px-6 py-5 text-[20px] font-medium text-[#eef0f5]">{res.display_name || res.handle}</div>
      <dl className="divide-y divide-white/[0.08]">
        {rows.map((r) => (
          <div key={r.q} className="px-6 py-4">
            <dt className="text-[14px] text-[#a3a9b8]">{r.q}</dt>
            <dd className="mt-1 text-[17px] text-[#eef0f5]" style={r.color ? { color: r.color } : undefined}>
              {r.href ? <a href={r.href} className="underline decoration-white/30 underline-offset-4 hover:decoration-white">{r.a}</a> : r.a}
              {r.note && <span className="block text-[14px] text-[#a3a9b8]">{r.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
