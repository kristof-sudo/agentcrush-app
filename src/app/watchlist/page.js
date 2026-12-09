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
    images: [{ url: 'https://agentcrush.xyz/api/og?title=My%20Watchlist&kicker=AGENTCRUSH&subtitle=Rank%20moves%2C%20ghost%20alerts%20and%20resurrections%20for%20the%20agents%20you%20depend%20on.', width: 1200, height: 630, alt: 'My Watchlist — AgentCrush' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'My Watchlist',
    description: 'Track AI agents you depend on. Get rank moves, ghost alerts, and resurrections as a personalized feed.',
    images: ['https://agentcrush.xyz/api/og?title=My%20Watchlist&kicker=AGENTCRUSH&subtitle=Rank%20moves%2C%20ghost%20alerts%20and%20resurrections%20for%20the%20agents%20you%20depend%20on.'],
  },
}

export default function Page() {
  return <WatchlistPage />
}
