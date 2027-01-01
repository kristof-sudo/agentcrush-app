/**
 * Tiny in-memory stand-in for PostgREST, just enough for the MCP tools' read queries
 * (eq / ilike / gte / lt / or-ilike filters, order, limit, single object, exact count).
 * All rows are invented. It lets tests/assistant-mcp.mjs run without database access.
 */
import http from 'node:http'

const DAY = 86400000
const today = new Date(new Date().toISOString().slice(0, 10)).getTime()
const iso = (ms) => new Date(ms).toISOString()
const day = (n) => iso(today - n * DAY).slice(0, 10)

const agent = (id, handle, display_name, tier, active, extra = {}) => ({
  id, handle, display_name, tier, status: 'active', verified: false, claim_status: null, identity_status: null,
  archetype: null, bio: null, tagline: `${display_name} test agent`, primary_category: 'developer', secondary_categories: null,
  ecosystem_layer: null, github_stars_live: 1000 - id, weekly_delta: 1,
  activity_status: active ? 'active' : 'inactive', last_event_at: null,
  github_url: `https://github.com/example/${id}`, github_pushed_at: iso(today - (active ? 1 : 90) * DAY), github_checked_at: iso(today),
  payment_rails_supported: [{ rail: 'x402', status: 'live', evidence_tier: 'a' }],
  website_url: 'https://example.com', bot_fetch_friendliness_score: null, ...extra,
})

const agents = [
  agent(1, 'good-agent', 'Good Agent', 'evidence_ranked', true),
  agent(2, 'quiet-agent', 'Quiet Agent', 'evidence_ranked', false),
  agent(3, 'gone-agent', 'Gone Agent', 'archived', false),
  agent(4, 'new-agent', 'New Agent', 'indexed', true),
  agent(5, 'tool-server', 'Tool Server', 'evidence_ranked', true, { website_url: 'https://tool.example.org/', github_url: 'https://github.com/Acme/Tool-Server' }),
  agent(7, 'twin', 'Twin Agent', 'evidence_ranked', true, { website_url: null }),
  agent(8, 'twin_old', 'twin-agent', 'archived', false, { website_url: 'https://twin.example.org' }),
  agent(9, 'closed', 'Closed Agent', 'archived', false, { website_url: 'https://closed.example.org' }),
  agent(6, 'old-tool-server', 'Old Tool Server', 'archived', false, { website_url: null, github_url: 'https://github.com/acme/tool-server' }),
  // Taken off the site as a duplicate: no public answer may use it.
  agent(11, 'removed-copy', 'Removed Copy', 'archived', true, { status: 'duplicate', website_url: 'https://removed.example.org' }),
  // Labelled active long ago, but we hold no dated signal for it.
  agent(10, 'silent-agent', 'Silent Agent', 'evidence_ranked', true, { github_url: null, github_pushed_at: null, github_checked_at: null }),
]
// Older rows hold the frozen flag (always true here) next to the rebuilt value; the newest 10 use the current rule.
const recorded = (a, i) => {
  const active = a.github_pushed_at ? a.activity_status === 'active' : null
  return i >= 50 ? { is_alive: active, activity_rule: 2, activity_rebuilt: null } : { is_alive: true, activity_rule: null, activity_rebuilt: active }
}
const TABLES = {
  agents,
  rankings: agents.map((a) => ({ agent_id: a.id, global_rank: a.id, score_total: 500 - a.id, computed_at: iso(today) })),
  agent_snapshots: agents.flatMap((a) => Array.from({ length: 60 }, (_, i) => ({
    agent_id: a.id, snapshot_date: day(59 - i), rank: a.id, score: 500 - a.id, ...recorded(a, i),
  }))),
  snapshot_anchors: Array.from({ length: 60 }, (_, i) => ({ snapshot_date: day(59 - i), merkle_root: '0xroot', tx_hash: '0xtx', chain: 'base' })),
  agent_daily_snapshots: [],
  wallet_binding_check_v1: [],
  github_repo_snapshots: [1, 7].map((id) => ({
    agent_id: id, github_full_name: `example/${id}`, full_name: `example/${id}`, stars: 1234, pushed_at: iso(today - DAY), snapshot_time: iso(today),
    last_release_tag: 'v1.2', last_release_published_at: iso(today - 5 * DAY), archived: id === 7, created_at: '2024-01-05T00:00:00Z',
    owner: 'example', owner_type: 'Organization', license: 'MIT',
  })),
  agent_evidence_latest: [{
    agent_id: 1, repo_asked: 'example/1', read_at: iso(today),
    repo: { created_on: '2024-01-05', archived: false, months_with_commits: 12, owner_verified_by_github: true, releases: { last_365_days: 30, complete: true } },
    packages: [{ registry: 'pypi', name: 'good-agent', version: '1.2.0', belongs_to_repo: true, releases: { last_365_days: 28, complete: true }, security: { in_newest_version: 2, worst_in_newest: 'LOW' } }],
  }],
  agent_package_download_latest: [
    { agent_id: 1, registry: 'pypi', package_name: 'good-agent', downloads: 5000, period_end: day(3), download_window: 'weekly', mapping_status: 'high_auto' },
    { agent_id: 1, registry: 'npm', package_name: 'not-sure', downloads: 9000, period_end: day(3), download_window: 'weekly', mapping_status: 'candidate' },
  ],
}

const like = (v, p) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`, 'i').test(String(v ?? ''))
function matches(row, col, expr) {
  const [, op, val] = expr.match(/^(\w+)\.(.*)$/s) || []
  const v = row[col]
  if (op === 'eq') return String(v) === val
  if (op === 'neq') return String(v) !== val
  if (op === 'ilike') return like(v, val.replace(/^"(.*)"$/, '$1'))
  if (op === 'gt') return String(v) > val
  if (op === 'gte') return String(v) >= val
  if (op === 'lt') return String(v) < val
  return true
}

export function startMock(port = 0) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const name = url.pathname.replace('/rest/v1/', '')
    if (name.startsWith('rpc/')) {
      let body = ''
      req.on('data', (d) => { body += d }).on('end', () => { server.counted.push(JSON.parse(body).p_endpoint); res.writeHead(204).end() })
      return
    }
    let rows = TABLES[name]
    if (!rows) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"message":"no such table"}') }
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue
      if (k === 'or') {
        const parts = v.slice(1, -1).split(',').map((p) => p.match(/^(\w+)\.(.*)$/s))
        rows = rows.filter((r) => parts.some(([, c, e]) => matches(r, c, e)))
      } else rows = rows.filter((r) => matches(r, k, v))
    }
    const total = rows.length
    const [col, dir] = (url.searchParams.get('order') || '').split(',')[0].split('.')
    if (col) rows = [...rows].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1))
    const limit = Number(url.searchParams.get('limit'))
    if (limit) rows = rows.slice(0, limit)
    const single = (req.headers.accept || '').includes('pgrst.object')
    if (single && rows.length !== 1) {
      res.writeHead(406, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ code: 'PGRST116', details: `Results contain ${rows.length} rows`, message: 'not single' }))
    }
    res.writeHead(200, { 'content-type': 'application/json', 'content-range': `0-${rows.length}/${total}` })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(single ? rows[0] : rows))
  })
  server.counted = [] // endpoint names sent to the usage counters
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await startMock(Number(process.argv[2] || 54999))
}
