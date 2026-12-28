/**
 * GET /api/agents/dataset
 *
 * Full agent index export — designed for AI crawlers, training data pipelines,
 * and agents that need the whole dataset rather than one agent at a time.
 *
 * This endpoint is the "give me everything" complement to:
 *   /api/agent/{handle}/llm-summary  — single agent
 *   /api/agents/bulk?handles=a,b     — specific list
 *   /api/mcp/v1                      — tool interface
 *
 * Query params:
 *   format=json (default)  → paginated JSON with metadata envelope + _attribution
 *   format=jsonl           → newline-delimited JSON stream, one agent per line
 *   format=csv             → CSV with header row
 *                            Both give every agent, unless page or limit is set.
 *   page=N                 → page number (1-indexed, default 1)
 *   limit=N                → agents per page (default 500, max 1000)
 *   category=developer|tokenized|service|model_family  → filter
 *   tier=evidence_ranked|indexed|archived              → filter (archived entries, mostly old copies, only on request)
 *   min_score=N            → only agents with score >= N
 *
 * Headers (all formats):
 *   Access-Control-Allow-Origin: *
 *   Link: <...?page=2>; rel="next", <...?page=1>; rel="prev"
 *   Last-Modified: <timestamp>
 *   Cache-Control: public, max-age=3600, s-maxage=3600, stale-while-revalidate=300
 *
 * Attribution:
 *   Every response carries _attribution with cite_as, license (CC-BY-4.0), terms_url.
 *   For JSONL format: first line is the attribution block, subsequent lines are agents.
 *
 * Rate limit: 60 req/min per IP (same as /api/mcp/v1).
 *
 * HuggingFace dataset: huggingface.co/datasets/agentcrush/agents-index (daily export)
 */

import { createClient } from '@/lib/supabase-client'
import { attributionBlock, CORS_HEADERS } from '@/lib/api-response'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const LONG_CACHE = {
  'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=300',
}
const HEADERS_JSON = {
  'Content-Type': 'application/json; charset=utf-8',
  ...CORS_HEADERS,
  ...LONG_CACHE,
}
const HEADERS_JSONL = {
  'Content-Type': 'application/x-ndjson; charset=utf-8',
  ...CORS_HEADERS,
  ...LONG_CACHE,
}
const HEADERS_CSV = {
  'Content-Type': 'text/csv; charset=utf-8',
  'Content-Disposition': 'attachment; filename="agentcrush-agents.csv"',
  ...CORS_HEADERS,
  ...LONG_CACHE,
}

const VALID_CATEGORIES = ['developer', 'tokenized', 'service', 'model_family', 'mcp_server']
const VALID_TIERS = ['evidence_ranked', 'indexed', 'archived', 'virtuals_economic', 'agentverse_service']

const MAX_ROWS = 1000 // the most the database returns at once

const CSV_FIELDS = [
  'handle', 'name', 'category', 'tier', 'score', 'rank',
  'github_stars', 'github_forks', 'follower_count', 'weekly_delta',
  'identity_type', 'claim_status', 'homepage_url', 'github_url',
]

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('Supabase not configured')
  return createClient(url, key)
}

function agentToRecord(agent) {
  const category = agent.primary_category || null
  const ranking = Array.isArray(agent.rankings) ? agent.rankings[0] : agent.rankings
  return {
    handle: agent.handle,
    name: agent.display_name || null,
    description: (agent.bio || '').slice(0, 400) || null,
    category,
    tier: agent.tier || null,
    score: ranking?.score_total ?? null,
    rank: ranking?.global_rank ?? null,
    github_stars: agent.github_stars_live ?? null,
    // not collected at the moment, kept so that readers of these columns don't break
    github_forks: null,
    follower_count: null,
    weekly_delta: agent.weekly_delta != null ? Number(agent.weekly_delta) : null,
    identity_type: agent.identity_type || null,
    claim_status: agent.claim_status || null,
    homepage_url: agent.website_url || null,
    github_url: agent.github_url || null,
    profile_url: `https://agentcrush.xyz/agent/${encodeURIComponent(agent.handle)}`,
  }
}

function escapeCSV(val) {
  if (val == null) return ''
  const s = String(val)
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

function toCSVRow(agent) {
  return CSV_FIELDS.map(f => escapeCSV(agent[f])).join(',')
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const format  = (searchParams.get('format') || 'json').toLowerCase()
    const page    = Math.max(1, parseInt(searchParams.get('page'), 10) || 1)
    const limit   = Math.min(MAX_ROWS, Math.max(1, parseInt(searchParams.get('limit'), 10) || 500))
    const category = searchParams.get('category')
    const tier     = searchParams.get('tier')
    const minScore = parseFloat(searchParams.get('min_score') ?? '')
    const hasMinScore = Number.isFinite(minScore)

    // Validate params
    if (category && !VALID_CATEGORIES.includes(category)) {
      return new Response(JSON.stringify({
        error: { code: 'invalid_category', message: `Unknown category: ${category}`, suggest: { valid_values: VALID_CATEGORIES } },
        _attribution: attributionBlock({ sourceUrl: 'https://agentcrush.xyz/rankings' }),
      }), { status: 400, headers: HEADERS_JSON })
    }
    if (tier && !VALID_TIERS.includes(tier)) {
      return new Response(JSON.stringify({
        error: { code: 'invalid_tier', message: `Unknown tier: ${tier}`, suggest: { valid_values: VALID_TIERS } },
        _attribution: attributionBlock({ sourceUrl: 'https://agentcrush.xyz/methodology' }),
      }), { status: 400, headers: HEADERS_JSON })
    }

    const supabase = db()
    const select = (from, to) => {
      let query = supabase
        .from('agents')
        .select(`
          handle, display_name, bio, primary_category, tier, weekly_delta, github_stars_live,
          identity_type, claim_status, website_url, github_url, rankings${hasMinScore ? '!inner' : ''} ( global_rank, score_total )
        `, { count: 'exact' })
        .eq('status', 'active')
        .order('handle', { ascending: true })
        .range(from, to)
      if (category) query = query.eq('primary_category', category)
      query = tier ? query.eq('tier', tier) : query.neq('tier', 'archived')
      if (hasMinScore) query = query.gte('rankings.score_total', minScore)
      return query
    }

    const isJsonl = format === 'jsonl' || format === 'ndjson'
    const everything = (isJsonl || format === 'csv') && !searchParams.has('page') && !searchParams.has('limit')
    const rows = []
    let totalCount = 0
    for (let from = everything ? 0 : (page - 1) * limit; ; from += MAX_ROWS) {
      const { data, error, count } = await select(from, from + (everything ? MAX_ROWS : limit) - 1)
      if (error?.code === 'PGRST103') { // past the last page
        if (everything) break
        return new Response(JSON.stringify({
          error: { code: 'page_not_found', message: `There is no page ${page} with ${limit} agents per page.` },
          _attribution: attributionBlock({ sourceUrl: 'https://agentcrush.xyz/rankings' }),
        }), { status: 404, headers: { ...HEADERS_JSON, 'Cache-Control': 'no-store' } })
      }
      if (error) throw new Error(`Supabase: ${error.message}`)
      rows.push(...data)
      totalCount = count ?? rows.length
      if (!everything || data.length < MAX_ROWS) break
    }

    const agents = rows.map(agentToRecord)

    // ── JSONL format ──────────────────────────────────────────────────────────
    if (isJsonl) {
      const attribution = attributionBlock({
        sourceUrl: 'https://agentcrush.xyz/rankings',
        methodologyUrl: 'https://agentcrush.xyz/methodology',
        endpointUrl: 'https://agentcrush.xyz/api/agents/dataset?format=jsonl',
        lastUpdated: new Date().toISOString(),
      })
      // First line: metadata header
      const header = JSON.stringify({
        _type: 'agentcrush_dataset_header',
        exported_at: new Date().toISOString(),
        filters: { category: category || null, tier: tier || null, min_score: hasMinScore ? minScore : null },
        _attribution: attribution,
      })
      const lines = [header, ...agents.map(a => JSON.stringify(a))]
      return new Response(lines.join('\n') + '\n', {
        status: 200,
        headers: HEADERS_JSONL,
      })
    }

    // ── CSV format ────────────────────────────────────────────────────────────
    if (format === 'csv') {
      const headerRow = CSV_FIELDS.join(',')
      return new Response([headerRow, ...agents.map(toCSVRow)].join('\n') + '\n', {
        status: 200,
        headers: HEADERS_CSV,
      })
    }

    // ── JSON format (default, paginated) ─────────────────────────────────────
    const totalPages = Math.ceil(totalCount / limit)
    const base = `https://agentcrush.xyz/api/agents/dataset`
    const qs = (p) => {
      const parts = [`page=${p}`, `limit=${limit}`]
      if (category) parts.push(`category=${category}`)
      if (tier) parts.push(`tier=${tier}`)
      if (hasMinScore) parts.push(`min_score=${minScore}`)
      return parts.join('&')
    }

    const linkParts = []
    if (page < totalPages) linkParts.push(`<${base}?${qs(page + 1)}>; rel="next"`)
    if (page > 1)          linkParts.push(`<${base}?${qs(page - 1)}>; rel="prev"`)
    linkParts.push(`<${base}?${qs(1)}>; rel="first"`)

    const body = {
      meta: {
        page,
        limit,
        has_next: page < totalPages,
        has_prev: page > 1,
        filters: {
          category: category || null,
          tier: tier || null,
          min_score: hasMinScore ? minScore : null,
        },
        formats: {
          json: `${base}?format=json`,
          jsonl: `${base}?format=jsonl`,
          csv: `${base}?format=csv`,
          huggingface: 'https://huggingface.co/datasets/agentcrush/agents-index',
        },
      },
      agents,
      _attribution: attributionBlock({
        sourceUrl: 'https://agentcrush.xyz/rankings',
        methodologyUrl: 'https://agentcrush.xyz/methodology',
        endpointUrl: `${base}?${qs(page)}`,
        lastUpdated: new Date().toISOString(),
      }),
    }

    const extraHeaders = {
      'X-Page': String(page),
    }
    if (linkParts.length) extraHeaders.Link = linkParts.join(', ')

    return new Response(JSON.stringify(body, null, 2), {
      status: 200,
      headers: { ...HEADERS_JSON, ...extraHeaders },
    })
  } catch (err) {
    console.error('[/api/agents/dataset]', err)
    return new Response(JSON.stringify({
      error: { code: 'internal_error', message: err.message },
      _attribution: attributionBlock({ sourceUrl: 'https://agentcrush.xyz' }),
    }), { status: 500, headers: HEADERS_JSON })
  }
}
