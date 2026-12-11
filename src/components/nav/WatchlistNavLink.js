'use client'

import Link from 'next/link'
import { useWatchlist } from '@/components/agents/WatchlistButton'

export default function WatchlistNavLink() {
  const { list } = useWatchlist()
  if (list.length === 0) return null

  return (
    <Link
      href="/watchlist"
      className="text-[14px] text-[#a3a9b8] transition-colors hover:text-[#eef0f5]"
    >
      Watchlist <span className="font-mono tabular-nums text-[#7a8296]">{list.length}</span>
    </Link>
  )
}
