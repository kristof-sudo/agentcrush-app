'use client'

import { useState } from 'react'
import Link from 'next/link'
import SearchBox from '@/components/nav/SearchBox'
import { useWatchlist } from '@/components/agents/WatchlistButton'

const NAV_LINKS = [
  { href: '/rankings', label: 'Rankings' },
  { href: '/ghost-index', label: 'Ghost Index' },
  { href: '/methodology', label: 'Methodology' },
  { href: '/developers', label: 'Developers' },
  { href: '/developers/integrations', label: 'Add to your AI' },
  { href: '/blog', label: 'Research' },
  { href: '/pricing', label: 'Pricing' },
]

export default function MobileMenu() {
  const [open, setOpen] = useState(false)
  const { list: watchlist } = useWatchlist()

  return (
    <>
      {/* Hamburger button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close menu' : 'Open menu'}
        className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.08] text-[#a3a9b8] transition-colors hover:bg-white/[0.05] md:hidden"
      >
        {open ? (
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M1 1L13 13M13 1L1 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M1 3h12M1 7h12M1 11h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
        )}
      </button>

      {/* Dropdown panel */}
      {open && (
        <div className="absolute left-0 right-0 top-full z-40 border-b border-white/[0.08] bg-[#0b0d14] px-4 py-4 md:hidden"
          onClick={() => setOpen(false)}>
          <nav className="flex flex-col gap-1 mb-4">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-lg px-3 py-3 text-[16px] text-[#eef0f5] transition-colors hover:bg-white/[0.04]"
              >
                {link.label}
              </Link>
            ))}
            <Link
              href="/watchlist"
              className="rounded-lg px-3 py-3 text-[16px] text-[#a3a9b8] transition-colors hover:bg-white/[0.04]"
            >
              Watchlist{watchlist.length > 0 ? ` (${watchlist.length})` : ''}
            </Link>
          </nav>
          <div onClick={(e) => e.stopPropagation()}>
            <SearchBox mobile />
          </div>
        </div>
      )}
    </>
  )
}
