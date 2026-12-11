'use client'
import { useState, useEffect } from 'react'

const STORAGE_KEY = 'ac_watchlist'

function getWatchlist() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') }
  catch { return [] }
}

function setWatchlist(list) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)) } catch {}
}

export function useWatchlist() {
  const [list, setList] = useState([])
  useEffect(() => { setList(getWatchlist()) }, [])

  function toggle(handle) {
    const current = getWatchlist()
    const next = current.includes(handle)
      ? current.filter((h) => h !== handle)
      : [...current, handle]
    setWatchlist(next)
    setList(next)
  }

  return { list, toggle, isWatching: (handle) => list.includes(handle) }
}

export default function WatchlistButton({ handle, displayName }) {
  const { list, toggle, isWatching } = useWatchlist()
  const watching = isWatching(handle)

  // Avoid hydration mismatch — render null until mounted
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null

  return (
    <button
      onClick={() => toggle(handle)}
      title={watching ? 'Remove from watchlist' : 'Add to watchlist'}
      className={`inline-flex h-9 items-center rounded-lg border px-3.5 text-[14px] transition-colors ${
        watching
          ? 'border-white/[0.16] bg-white/[0.08] text-[#eef0f5] hover:bg-white/[0.1]'
          : 'border-white/[0.1] text-[#eef0f5] hover:bg-white/[0.06]'
      }`}
    >
      {watching ? 'Watching' : 'Watch'}
    </button>
  )
}
