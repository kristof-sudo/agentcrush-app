'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function SearchBox({ mobile = false }) {
  const [query, setQuery] = useState('')
  const router = useRouter()

  function handleSubmit(e) {
    e.preventDefault()
    const q = query.trim()
    if (q) router.push(`/rankings?q=${encodeURIComponent(q)}`)
  }

  return (
    <form action="/rankings" method="get" onSubmit={handleSubmit} className={`relative ${mobile ? 'block' : 'hidden md:block'}`}>
      <input
        type="text"
        name="q"
        aria-label="Search agents"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search agents"
        className={`h-9 rounded-lg border border-white/[0.08] bg-white/[0.03] pl-3 pr-8 text-[14px] text-[#eef0f5] placeholder:text-[#7a8296] outline-none transition-colors focus:border-white/[0.2] ${mobile ? 'w-full' : 'w-44'}`}
      />
      <button
        type="submit"
        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7a8296] hover:text-[#eef0f5] transition-colors"
        aria-label="Search"
      >
        <svg width="14" height="14" viewBox="0 0 12 12" fill="none">
          <circle cx="5" cy="5" r="4" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8.5 8.5L11 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </form>
  )
}
