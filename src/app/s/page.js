// Share page for social posts: each post links here with its own card params, so every post
// gets a distinct preview image (X caches cards per URL). Humans are sent on to `to`.
// Usage: /s?to=/x402-demand&title=...&kicker=...&subtitle=...&kpi=12:new%20endpoints,3:protocols&theme=cyan&v=<post-id>
// Optional &img=<slug>.png uses a purpose-made image (1200x630) from our storage instead of the text card.

const SITE = 'https://agentcrush.xyz'

// Only same-site relative paths; blocks open redirects (//evil.com, /\evil.com, schemes).
function safePath(raw) {
  if (typeof raw !== 'string' || !/^\/(?![\/\\])[A-Za-z0-9\-._~\/?=&%#:+,]*$/.test(raw)) return '/'
  return raw
}

function str(v, max) {
  return (Array.isArray(v) ? v[0] : v || '').toString().slice(0, max)
}

// Optional purpose-made post image, hosted by us: img=<slug>.png → /storage/v1/object/public/social/<slug>.png
function customImage(sp) {
  const img = str(sp.img, 100)
  return /^[a-z0-9][a-z0-9-]{0,90}\.(png|jpg|jpeg|webp)$/.test(img)
    ? `${SITE}/storage/v1/object/public/social/${img}` : null
}

function cardUrl(sp) {
  const custom = customImage(sp)
  if (custom) return custom
  const q = new URLSearchParams()
  for (const [k, max] of [['title', 80], ['kicker', 40], ['subtitle', 120], ['kpi', 200], ['theme', 12]]) {
    const v = str(sp[k], max)
    if (v) q.set(k, v)
  }
  return `${SITE}/api/og?${q.toString()}`
}

function selfUrl(sp) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(sp || {})) if (typeof v === 'string') q.set(k, v.slice(0, 300))
  return `${SITE}/s?${q.toString()}`
}

export async function generateMetadata({ searchParams }) {
  const sp = await searchParams
  const title = str(sp.title, 80) || 'AgentCrush'
  const description = str(sp.subtitle, 160) || 'Market intelligence for the agent economy.'
  const to = safePath(str(sp.to, 300))
  return {
    title: `${title} · AgentCrush`,
    description,
    // The share card is its own object: og:url is this /s URL (not the target page). X keys its card cache on
    // og:url/canonical, so pointing at the target would reuse a stale (e.g. image-less) card for that page.
    // No canonical: the page is noindex and only exists to carry the card and redirect.
    robots: { index: false, follow: true },
    openGraph: {
      title, description, url: selfUrl(sp), siteName: 'AgentCrush', type: 'article',
      images: [{ url: cardUrl(sp), width: 1200, height: 630, alt: title }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [cardUrl(sp)] },
  }
}

export default async function SharePage({ searchParams }) {
  const sp = await searchParams
  const to = safePath(str(sp.to, 300))
  return (
    <main style={{ padding: '48px 16px', textAlign: 'center' }}>
      <meta httpEquiv="refresh" content={`0;url=${to}`} />
      <p>
        Opening <a href={to}>{`agentcrush.xyz${to}`}</a>…
      </p>
    </main>
  )
}
