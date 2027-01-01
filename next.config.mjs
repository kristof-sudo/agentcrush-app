/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      { source: '/claim', destination: '/submit', permanent: false },
      { source: '/claim/:handle', destination: '/submit', permanent: false },
      { source: '/trends', destination: '/agent-economy-index', permanent: true },
      { source: '/agent-economy-explained', destination: '/agent-economy', permanent: true },
      { source: '/shop', destination: '/pricing', permanent: true },
      { source: '/shop/success', destination: '/pricing', permanent: true },
      { source: '/surfaces/agentverse', destination: '/explore', permanent: true },
      { source: '/how-we-rank', destination: '/methodology', permanent: true },
      { source: '/for-agents', destination: '/developers#for-agents', permanent: true },
      { source: '/api-docs', destination: '/developers#api', permanent: true },
      { source: '/docs', destination: '/developers', permanent: false },
      // Named as our terms in every API answer until January 2027, and in the published command line tool.
      { source: '/terms-for-agents', destination: '/terms', permanent: true },
      { source: '/labs', destination: '/developers', permanent: false },
      { source: '/leaderboard', destination: '/rankings', permanent: true },
      { source: '/llm-summary', destination: '/methodology', permanent: true },
    ]
  },
  async rewrites() {
    return [
      { source: '/.well-known/x402.json', destination: '/.well-known/x402' },
      // Where agents look for an API description first. Served in place, because not every client follows a redirect.
      { source: '/openapi.json', destination: '/api/openapi.json' },
      { source: '/.well-known/openapi.json', destination: '/api/openapi.json' },
      {
        source: '/embed/:handle.svg',
        destination: '/embed/:handle',
      },
    ]
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**.artificialintelligence-news.com' },
      { protocol: 'https', hostname: '**.venturebeat.com' },
      { protocol: 'https', hostname: '**.huggingface.co' },
      { protocol: 'https', hostname: '**.substack.com' },
      { protocol: 'https', hostname: '**.therundown.ai' },
      { protocol: 'https', hostname: '**.techcrunch.com' },
    ],
  },
  async headers() {
    return [
      // The server's page cache can hand one visitor's compressed copy to an agent that
      // can't unpack it. no-transform keeps the files agents read first uncompressed.
      ...['/llms.txt', '/llms-full.txt', '/robots.txt', '/sitemap.xml'].map((source) => ({
        source,
        headers: [{ key: 'Cache-Control', value: 'public, max-age=0, no-transform' }],
      })),
      {
        source: '/',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, proxy-revalidate',
          },
          {
            key: 'Surrogate-Control',
            value: 'no-store',
          },
        ],
      },
    ]
  },
}

export default nextConfig
