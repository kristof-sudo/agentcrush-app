import Link from 'next/link'
import Image from 'next/image'
import Container from '@/components/ui/Container'
import SearchBox from '@/components/nav/SearchBox'
import MobileMenu from '@/components/nav/MobileMenu'
import WatchlistNavLink from '@/components/nav/WatchlistNavLink'

export default function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#0b0d14]/85 backdrop-blur-md">
      <Container>
        <div className="grid h-16 grid-cols-[auto_1fr_auto] items-center gap-6">

          {/* Logo */}
          <Link
            href="/"
            className="flex shrink-0 items-center"
          >
            <Image
              src="/agentcrush-logo.png"
              alt="AgentCrush"
              width={0}
              height={0}
              sizes="200px"
              className="h-8 w-auto"
              style={{ maxWidth: '200px' }}
              priority
            />
          </Link>

          {/* Desktop nav links + search */}
          <nav className="hidden items-center justify-end gap-7 md:flex">
            {[
              { href: '/rankings', label: 'Rankings' },
              { href: '/ghost-index', label: 'Ghost Index' },
              { href: '/methodology', label: 'Methodology' },
              { href: '/developers', label: 'Developers' },
              { href: '/blog', label: 'Research' },
            ].map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className="text-[14px] text-[#a3a9b8] transition-colors hover:text-[#eef0f5]"
              >
                {label}
              </Link>
            ))}
            <WatchlistNavLink />
            <SearchBox />
            <Link href="/developers/integrations"
              className="inline-flex h-9 items-center rounded-lg bg-[#eef0f5] px-4 text-[14px] font-medium text-[#0b0d14] transition-colors hover:bg-white">
              Add to your AI
            </Link>
          </nav>

          {/* Right side: hamburger (mobile) */}
          <div className="col-start-3 flex items-center justify-end gap-3 md:hidden">
            <MobileMenu />
          </div>

        </div>
      </Container>
    </header>
  )
}
