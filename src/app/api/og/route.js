import { linkCard } from '@/lib/linkCard'

export const runtime = 'edge'

// Accent colours, so that share cards of different posts can differ in a feed.
const THEMES = { pink: '#ff5a9d', cyan: '#22d3ee', amber: '#f59e0b', violet: '#a78bfa', green: '#34d399', red: '#f87171' }

/** "value:label,value:label" */
function parseKpis(raw) {
  return (raw || '')
    .split(',')
    .map((pair) => {
      const idx = pair.indexOf(':')
      return idx < 0 ? null : { value: pair.slice(0, idx).trim().slice(0, 12), label: pair.slice(idx + 1).trim().slice(0, 40) }
    })
    .filter((k) => k && k.value && k.label)
    .slice(0, 3)
}

/** row=text, row=text|value or row=text|value|detail, up to three times */
function parseRows(all) {
  return all.slice(0, 3).map((raw) => {
    const [text, value, detail] = raw.split('|')
    return { text: text.trim().slice(0, 60), value: (value || '').trim().slice(0, 24), detail: (detail || '').trim().slice(0, 40) }
  }).filter((r) => r.text)
}

export async function GET(req) {
  const { searchParams } = new URL(req.url)
  const response = await linkCard({
    tag: (searchParams.get('kicker') || '').slice(0, 40).toUpperCase(),
    title: (searchParams.get('title') || 'AgentCrush').slice(0, 80),
    subtitle: (searchParams.get('subtitle') || '').slice(0, 120),
    rows: parseRows(searchParams.getAll('row')),
    kpis: parseKpis(searchParams.get('kpi')),
    accent: THEMES[searchParams.get('theme')],
  })
  response.headers.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400')
  return response
}
