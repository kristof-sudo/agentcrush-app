import WatchlistPage from '@/components/watchlist/WatchlistPage'

export const metadata = {
  title: 'My Watchlist · AgentCrush',
  description:
    'Track AI agents you depend on. No account needed — saved in your browser. Get personalized change alerts via RSS or JSON feed.',
  alternates: {
    canonical: 'https://agentcrush.xyz/watchlist',
  },
  openGraph: {
    title: 'My Watchlist — AgentCrush',
    description: 'Track AI agents you depend on. Get rank moves, ghost alerts, and resurrections as a personalized feed.',
    url: 'https://agentcrush.xyz/watchlist',
    siteName: 'AgentCrush',
    type: 'website',
    images: [{ url: 'https://agentcrush.xyz/og/watchlist.png', width: 1200, height: 630, alt: 'My Watchlist — AgentCrush' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'My Watchlist',
    description: 'Track AI agents you depend on. Get rank moves, ghost alerts, and resurrections as a personalized feed.',
    images: ['https://agentcrush.xyz/og/watchlist.png'],
  },
}

export default function Page() {
  return <WatchlistPage />
}
