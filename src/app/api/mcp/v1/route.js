/**
 * AgentCrush MCP Server v1
 *
 * Implements MCP JSON-RPC 2.0 over HTTP (protocol version 2024-11-05).
 * Read-only. No auth required. No write actions.
 *
 * POST /api/mcp/v1  — JSON-RPC endpoint
 * GET  /api/mcp/v1  — server info + tool manifest
 *
 * v1 changes from v0 (/api/mcp):
 *   - 7 tools (up from 4): adds list_categories, get_category_ranking, get_methodology
 *   - Knows about the 5 category rankings: model_families, tokenized, service, developer, mcp_server
 *   - get_agent_details returns scores across ALL of an agent's relevant categories
 *   - search_agents takes a structured `filters` object (future-proofs for new filters)
 *   - Fuzzy-match suggestions on not-found (LLMs don't hallucinate "doesn't exist")
 *   - Basic per-IP rate limit (60/min, in-memory)
 *   - Cache-Control headers per endpoint
 *   - URL-versioned (/api/mcp/v1) so v2 can ship without breaking v1 consumers
 *
 * Companion: GET /.well-known/mcp.json (manifest for MCP discoverability)
 */

import { createClient } from '@supabase/supabase-js'
import { findAgents } from '@/lib/agent-find'
import { findByAddress } from '@/lib/agent-address'
import { trackHit, trackOutcome } from '@/lib/telemetry'
import { classifyToolResult } from '@/lib/mcp-outcome'
import { mcpCaller, mcpClientBucket } from '@/lib/mcp/client'
import { currentOffersSince } from '@/lib/bazaar-current'
import { verifyCounterparty } from '@/lib/verifyCounterparty'
import { recordedActivity, summarizeActivity, REBUILT_ACTIVITY_NOTE } from '@/lib/activity'
import { MODEL_FAMILY_DATA_NOTE } from '@/lib/modelFamilyData'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// ── DB ────────────────────────────────────────────────────────────────────────

function snapshotDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('Supabase not configured')
  return createClient(url, key)
}

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('Supabase not configured')
  return createClient(url, key)
}

// ── Constants ─────────────────────────────────────────────────────────────────

const VALID_CATEGORIES = ['model_family', 'tokenized', 'service', 'developer', 'mcp_server']

const CATEGORY_VIEW = {
  model_family: 'agent_score_model_family_v1',
  tokenized:    'agent_score_tokenized_v1',
  service:      'agent_score_service_v1',
  mcp_server:   'agent_score_mcp_server_v1',
  // 'developer' uses the existing universal rankings (agent_score_v2 view) — handled separately
}

const METHODOLOGY = {
  model_family: {
    name: 'Model Family',
    version: 'v1.4-with-deployment',
    description: 'Scores model families (Hermes, Llama, Mistral, Qwen, DeepSeek, etc.) on adoption, capability, downstream usage, research impact, and agent-economy deployment.',
    signals: [
      { key: 'hf_score',         label: 'HuggingFace',     weight: 30, note: 'Downloads, likes, recency, breadth, top-model — aggregated by author.' },
      { key: 'lmarena_score',    label: 'LMArena',         weight: 25, note: 'Bradley-Terry capability score from chat.lmarena.ai.' },
      { key: 'derivatives_score', label: 'HF Derivatives', weight: 20, note: 'Count of fine-tunes / downstream models per base. LOG10(SUM) × 25.' },
      { key: 'citations_score',  label: 'Paper Citations', weight: 15, note: 'Semantic Scholar citation counts on canonical lab papers.' },
      { key: 'deployment_score', label: 'Deployment',      weight: 10, note: 'Cross-protocol agent-economy mentions across 6 source tables.' },
    ],
    evidence_ready_rule: '3 of 5 signals AND ≥1 capability signal (derivatives, LMArena, citations, or deployment).',
    limitations: [
      MODEL_FAMILY_DATA_NOTE,
      'Citations API (Semantic Scholar) free tier rate-limited; some papers may have 0 cites due to indexing delay.',
      'Deployment signal is volume-based; high counts can indicate generic model adoption rather than specific deployment.',
      'Currently 5 seeded model families (Qwen, Gemini, DeepSeek, Llama, Hermes). View covers all model_family agents but seed set is curated.',
    ],
  },
  tokenized: {
    name: 'Tokenized Agent',
    version: 'v1.1-tokenized-tvl',
    description: 'Scores tokenized AI agents (Virtuals Protocol, etc.) economics-first: market cap, on-chain liquidity, holder distribution, capital locked, plus social.',
    signals: [
      { key: 'market_cap_score',       label: 'Market Cap',         weight: 25, note: 'Log-scaled USD market cap.' },
      { key: 'liquidity_volume_score', label: 'Liquidity + Volume', weight: 20, note: 'On-chain liquidity (65%) + 24h volume (35%). Anti-honeypot: low liquidity = low score regardless of cap.' },
      { key: 'holders_basket_score',   label: 'Holders',            weight: 15, note: 'Holder count (55%) + inverse top-10 concentration (45%). More distributed = higher score.' },
      { key: 'price_momentum_score',   label: 'Price Momentum 24h', weight: 10, note: 'Bounded around neutral 50. Extreme volatility (>±100%) treated as neutral.' },
      { key: 'tvl_score',              label: 'TVL',                weight: 15, note: 'Total value locked in token-related contracts. Capital commitment beyond market cap or liquidity.' },
      { key: 'social_score',           label: 'Social Visibility',  weight: 15, note: 'v1.0 binary curated flag. v1.2 will integrate X follower count + Farcaster engagement.' },
    ],
    evidence_ready_rule: '3 of 6 signals AND ≥1 economic signal (mc, liquidity, holders, or TVL > 0).',
    limitations: [
      'Cross-protocol presence signal is tracked but currently unweighted — agent economy hasn\'t penetrated cross-protocol descriptions enough yet.',
      'Social signal in v1.1 is binary; aixbt is the only socially-flagged agent.',
      'Only covers Virtuals Protocol agents (16 promoted). Other tokenized ecosystems (Daos.fun, Bittensor) not yet integrated.',
    ],
  },
  service: {
    name: 'Service Agent',
    version: 'v1.1-service-forks',
    description: 'Scores service agents (A2A protocol, Agentverse, x402, ERC-8004) on adoption, source quality, activity, protocol breadth, fork engagement, and social.',
    signals: [
      { key: 'adoption_score',         label: 'Adoption',         weight: 25, note: 'GitHub stars (A2A) OR Agentverse interactions (Fetch.ai). Log-scaled. Higher of the two wins.' },
      { key: 'source_quality_score',   label: 'Source Quality',   weight: 20, note: 'A2A signal_strength (0-100) OR Agentverse rating × 20.' },
      { key: 'activity_score',         label: 'Activity Recency', weight: 15, note: 'Age-decay since most recent push or last-seen. Recent = high score.' },
      { key: 'protocol_breadth_score', label: 'Protocol Breadth', weight: 15, note: 'Count of declared protocols/topics × 25.' },
      { key: 'forks_score',            label: 'Forks',            weight: 15, note: 'GitHub forks log-scaled. Forks measure active engagement vs passive starring.' },
      { key: 'social_score',           label: 'Discourse / Social', weight: 10, note: 'v1.2 will integrate X + Farcaster mention volume.' },
    ],
    evidence_ready_rule: '3 of 6 signals AND ≥1 adoption signal (stars > 0, interactions > 0, or forks > 0).',
    limitations: [
      'Currently sources from A2A (28 agents) + Agentverse (0 active — all is_active=false in current scrape).',
      'v1.2 will add ERC-8004 registry (29K agents) and Bazaar x402 endpoints (46K) as additional service surfaces.',
      'Cross-protocol presence tracked in cross_protocol_presence but unweighted in v1.1 composite.',
    ],
  },
  mcp_server: {
    name: 'MCP Server',
    version: 'v1.0-mcp',
    description: 'Scores Model Context Protocol servers on tool count, GitHub stars/forks, registry listings (Smithery, mcp.so, Official, Glama, Continue.dev), and community adoption.',
    signals: [
      { key: 'github_stars',      label: 'GitHub Stars',       weight: 30, note: 'Proxy for developer trust + discoverability. Capped at 50k.' },
      { key: 'tool_count',        label: 'Tool Count',         weight: 25, note: 'Number of tools the MCP server exposes. Capped at 30.' },
      { key: 'registry_listings', label: 'Registry Listings',  weight: 20, note: 'Presence on Smithery, mcp.so, Official registry, Glama, Continue.dev. Each = verified quality signal.' },
      { key: 'github_forks',      label: 'GitHub Forks',       weight: 15, note: 'Actual integrations — fork = someone using it. Capped at 5k.' },
      { key: 'follower_count',    label: 'Community Signal',   weight: 10, note: 'Follower count / social signal. Capped at 100k.' },
    ],
    evidence_ready_rule: 'At least 1 registry listing AND (github_stars > 0 OR tool_count > 0).',
    limitations: [
      'Tool counts are hand-seeded in v1.0; automated tool-count fetching from registry APIs planned for v1.1.',
      'Only covers MCP servers with a public GitHub repo or registry entry.',
      'Seed set of 15 servers (June 2026). New servers added via evidence ingest pipeline.',
    ],
  },
  developer: {
    name: 'Developer Agent',
    version: 'v2.c-public',
    description: 'Scores developer agents (frameworks, tools, operators) on GitHub activity, package usage, dependency adoption, ecosystem links, docs, discourse, and trust signals.',
    signals: [
      { key: 'github_score',        label: 'GitHub Activity',       weight: null, note: 'Stars, commits, contributors, recency.' },
      { key: 'package_usage_score', label: 'Package Usage',         weight: null, note: 'npm/PyPI download volume.' },
      { key: 'dependency_score',    label: 'Dependency Adoption',   weight: null, note: 'Reverse dependencies — how many other projects depend on this.' },
      { key: 'docs_quality_score',  label: 'Docs Quality',          weight: null, note: 'README depth, API docs, examples coverage.' },
      { key: 'ecosystem_score',     label: 'Ecosystem Relationships', weight: null, note: 'Cross-referenced with other indexed agents.' },
      { key: 'hn_score',            label: 'Discourse (HN)',        weight: null, note: 'Hacker News story/comment activity.' },
      { key: 'trust_score',         label: 'Trust Signals',         weight: null, note: 'Registry context, verified claims, identity.' },
    ],
    evidence_ready_rule: 'Multi-signal coverage threshold OR top-100 ranked OR single signal ≥ 90 with ≥ 2 corroborating signals > 50.',
    limitations: [
      'Methodology weights computed dynamically per agent (active_weight_total) rather than fixed.',
      'The universal ranking includes every tracked agent; only the evidence_ready subset is ranked publicly.',
    ],
  },
}

// ── Rate limiter (60 requests / minute per IP) ────────────────────────────────

const RATE_LIMIT = 60
const WINDOW_MS = 60_000
const ipBuckets = new Map() // ip -> { count, windowStart }

function rateLimit(ip) {
  const now = Date.now()
  const bucket = ipBuckets.get(ip)
  if (!bucket || now - bucket.windowStart > WINDOW_MS) {
    ipBuckets.set(ip, { count: 1, windowStart: now })
    return { allowed: true, remaining: RATE_LIMIT - 1, resetSeconds: 60 }
  }
  if (bucket.count >= RATE_LIMIT) {
    return { allowed: false, remaining: 0, resetSeconds: Math.ceil((WINDOW_MS - (now - bucket.windowStart)) / 1000) }
  }
  bucket.count++
  return { allowed: true, remaining: RATE_LIMIT - bucket.count, resetSeconds: Math.ceil((WINDOW_MS - (now - bucket.windowStart)) / 1000) }
}

// Best-effort GC every ~5min
let lastGc = Date.now()
function maybeGc() {
  const now = Date.now()
  if (now - lastGc < 300_000) return
  lastGc = now
  for (const [ip, b] of ipBuckets) if (now - b.windowStart > WINDOW_MS * 2) ipBuckets.delete(ip)
}

function getIp(req) {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || req.headers.get('x-real-ip')
      || 'unknown'
}

// ── Sanitization ──────────────────────────────────────────────────────────────

function sanitizeHandle(raw) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
}

function sanitizeSearch(raw) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[%_'"\\]/g, '').trim().slice(0, 100)
}

function clamp(val, def, min, max) {
  const n = Number(val)
  if (!Number.isFinite(n)) return def
  return Math.min(Math.max(Math.floor(n), min), max)
}

function isValidCategory(c) {
  return typeof c === 'string' && VALID_CATEGORIES.includes(c)
}

// ── Fuzzy match for not-found suggestions ─────────────────────────────────────

async function fuzzySuggestHandles(query, limit = 5) {
  if (!query || query.length < 2) return []
  const supabase = db()
  const safe = sanitizeSearch(query)
  const { data } = await supabase
    .from('agents')
    .select('handle, display_name')
    .or(`handle.ilike.%${safe}%,display_name.ilike.%${safe}%`)
    .limit(limit)
  return (data || []).map((r) => ({ handle: r.handle, name: r.display_name || r.handle }))
}

// ── Tool definitions ──────────────────────────────────────────────────────────
// All tools are read-only (no DB writes). annotations.readOnlyHint=true.
// openWorldHint=true on tools that hit live DB state (counts/rankings change).
// Every tool declares outputSchema so MCP clients know the response shape
// without a sample call.

const TOOLS = [
  {
    name: 'search_agents',
    title: 'Search AgentCrush Index',
    description: 'Search AI agents by name or keyword across AgentCrush\'s evidence-ranked index. Returns matching agents with category, tier, and rank info. Use the `filters` object for structured constraints; future versions will add filter keys without breaking the API.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keyword, partial agent name (1-100 chars), or the full https:// address of its website or code repository.' },
        filters: {
          type: 'object',
          description: 'Optional structured filters.',
          properties: {
            primary_category:      { type: 'string', enum: VALID_CATEGORIES, description: 'Restrict to one of the 4 AgentCrush categories.' },
            evidence_ranked_only:  { type: 'boolean', description: 'Only return evidence-ranked agents. Default false (include indexed too).' },
            limit:                 { type: 'number', description: 'Max results (1-50, default 10).' },
          },
        },
      },
      required: ['query'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        query:   { type: 'string' },
        filters: { type: 'object' },
        count:   { type: 'integer', description: 'Number of results returned.' },
        agents:  {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              handle:               { type: 'string' },
              name:                 { type: 'string' },
              primary_category:     { type: 'string', enum: VALID_CATEGORIES },
              secondary_categories: { type: 'array', items: { type: 'string' } },
              tier:                 { type: 'string' },
              archetype:            { type: 'string' },
              ecosystem_layer:      { type: 'string' },
              profile_url:          { type: 'string', format: 'uri' },
            },
          },
        },
      },
    },
  },
  {
    name: 'get_agent_details',
    title: 'Get Full Agent Details',
    description: 'Get full details for a specific AI agent including all category scores it qualifies for (model_family, tokenized, service, developer). Returns identity, raw signals, sub-scores, evidence-ready status. Returns fuzzy-match suggestions if the handle is not found — LLMs should use these instead of hallucinating "agent doesn\'t exist".',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: { handle: { type: 'string', description: 'Agent handle slug (e.g. "qwen", "crewai", "aixbt"). Alphanumeric/hyphen/underscore, max 64 chars.' } },
      required: ['handle'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        handle: { type: 'string' },
        name:   { type: 'string' },
        tier:   { type: 'string' },
        archetype: { type: 'string' },
        primary_category:     { type: 'string', enum: VALID_CATEGORIES },
        secondary_categories: { type: 'array', items: { type: 'string' } },
        verified:             { type: 'boolean' },
        erc8004_registered:   { type: 'boolean' },
        bio:           { type: 'string' },
        profile_url:   { type: 'string', format: 'uri' },
        identity:      { type: 'object', description: 'External identifiers (hf_author, lmarena_keys, paper_ids, virtuals_id, agentverse_id, github_full_name).' },
        scores:        { type: 'object', description: 'Per-category scoring data keyed by category slug.' },
        error:         { type: 'string', description: 'Set when agent not found.' },
        suggestions:   { type: 'array', items: { type: 'object' }, description: 'Fuzzy-match suggestions when not found.' },
      },
    },
  },
  {
    name: 'get_agent_history',
    title: 'Get Agent Rank/Score History',
    description: 'Get an AI agent\'s track record: daily rank, score and alive/quiet status for up to its whole recorded life (1–1000 days; days with a stored anchor are fingerprinted on the Base blockchain and verifiable; the earliest legacy days carry anchored:false). Returns trend summary (rising/falling/flat). Useful for showing how an agent\'s standing has evolved. Pass `date` (YYYY-MM-DD) instead to get the agent\'s record on one specific day, with that day\'s Merkle root, Base transaction and a link to the inclusion proof.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        handle: { type: 'string', description: 'Agent handle slug.' },
        days:   { type: 'number', description: 'Days of history to return (1-1000, default 30; use 1000 for the full record).' },
        date:   { type: 'string', description: 'Optional YYYY-MM-DD. Returns the record for that single day (rank, score, alive, anchor status, proof link) instead of a history window.' },
      },
      required: ['handle'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        handle:           { type: 'string' },
        name:             { type: 'string' },
        days_requested:   { type: 'integer' },
        snapshot_count:   { type: 'integer' },
        tracked_since:    { type: 'string', description: 'First day in the returned window (YYYY-MM-DD).' },
        alive_days_pct:   { type: ['number', 'null'], description: 'Share of days with an activity reading on which the agent was active (0-100). Null when no day has a reading.' },
        history:          { type: 'array', items: { type: 'object' }, description: 'Daily rows: date, rank, score_total, alive. Legacy rows (oldest days, from the earlier snapshot table) add source:"legacy", anchored:false and have alive:null.' },
        coverage_note:    { type: 'string', description: 'Present when legacy rows are included: what those rows can and cannot show, and the known gap in the record.' },
        verify:           { type: 'string', description: 'How to get an on-chain proof for a day.' },
        summary:          { type: 'object', description: 'rank_start, rank_current, score_start, score_current, trend (rising/falling/flat); computed from current (non-legacy) rows only, unless there are none.' },
        on_date:          { type: 'object', description: 'Only when `date` is passed: date, observed, rank, score_total, alive, anchored, merkle_root, tx_hash, chain, proof_url, note.' },
      },
    },
  },
  {
    name: 'compare_agents',
    title: 'Compare AI Agents Side-by-Side',
    description: 'Compare 2-5 AI agents side-by-side across all their categories. Returns full per-agent scoring data + comparison context. Use for "X vs Y" queries. AgentCrush does not declare a universal winner — comparison shows evidence differences.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        handles: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          maxItems: 5,
          description: 'Array of 2-5 agent handles to compare.',
        },
      },
      required: ['handles'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        compare_url: { type: 'string', format: 'uri', nullable: true, description: 'Human-readable comparison page URL (2-agent comparisons only).' },
        agents:      { type: 'array', items: { type: 'object', description: 'Full agent details per handle.' } },
      },
    },
  },
  {
    name: 'list_categories',
    title: 'List AgentCrush Categories',
    description: 'List the 5 AgentCrush agent categories with tracked + evidence-ranked counts and current methodology versions. Use this for market-level discovery — what kinds of agents does AgentCrush track and how many of each?',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: {} },
    outputSchema: {
      type: 'object',
      properties: {
        categories: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              category:             { type: 'string', enum: VALID_CATEGORIES },
              display_name:         { type: 'string' },
              description:          { type: 'string' },
              methodology_version:  { type: 'string', description: 'e.g. v1.4-with-deployment for model_family.' },
              total_tracked:        { type: 'integer' },
              evidence_ranked:      { type: 'integer' },
              ranking_url:          { type: 'string', format: 'uri' },
            },
          },
        },
      },
    },
  },
  {
    name: 'get_category_ranking',
    title: 'Get Category Ranking',
    description: 'Get the full ranking for one of the 5 categories. Returns agents ordered by composite score with all sub-scores visible. Defaults to evidence-ranked only.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        category:             { type: 'string', enum: VALID_CATEGORIES, description: 'Which of the 4 AgentCrush categories to rank.' },
        evidence_ready_only:  { type: 'boolean', description: 'Filter to evidence-ranked only. Default true.' },
        limit:                { type: 'number', description: 'Max results to return (1-100, default 50).' },
      },
      required: ['category'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        category:             { type: 'string', enum: VALID_CATEGORIES },
        methodology_version:  { type: 'string' },
        data_note:            { type: 'string', description: 'Only when the data is older than it looks: how old it is.' },
        count:                { type: 'integer' },
        ranking:              { type: 'array', items: { type: 'object', description: 'Per-agent ranking row with sub-scores.' } },
      },
    },
  },
  {
    name: 'get_methodology',
    title: 'Get Scoring Methodology',
    description: 'Get the scoring methodology for one category — weights, signal sources, formulas, evidence-ready rule, and known limitations. **Methodology travels with data**: call this when explaining HOW a ranking works so the LLM can give a methodology-accurate answer instead of guessing.',
    annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: { category: { type: 'string', enum: VALID_CATEGORIES, description: 'Which category methodology to retrieve.' } },
      required: ['category'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        category:             { type: 'string', enum: VALID_CATEGORIES },
        name:                 { type: 'string' },
        methodology_version:  { type: 'string' },
        description:          { type: 'string' },
        signals:              { type: 'array', items: { type: 'object', description: 'Per-signal weight + formula + note.' } },
        evidence_ready_rule:  { type: 'string' },
        limitations:          { type: 'array', items: { type: 'string' } },
        methodology_url:      { type: 'string', format: 'uri' },
      },
    },
  },
  {
    name: 'get_agent_trust',
    title: 'Get Composite Trust Score',
    description: 'Single-call composite trust score (0-100) + classification (verified / provisional / unverified / low_trust) for delegation decisions. Combines confidence_tier, evidence tier, ERC-8004 verified identity, and risk flags. Mirror of GET /api/agent/{handle}/trust.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: { handle: { type: 'string', description: 'Agent handle slug.' } },
      required: ['handle'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        handle:                    { type: 'string' },
        name:                      { type: 'string' },
        trust_score:               { type: 'number', description: '0-100 composite score.' },
        classification:            { type: 'string', enum: ['verified', 'provisional', 'unverified', 'low_trust'] },
        classification_thresholds: { type: 'object' },
        factors:                   { type: 'object', description: 'confidence_by_category, tier, risk_flags, surfaces.' },
        score_breakdown:           { type: 'array', items: { type: 'object' } },
        delegation_hint:           { type: 'string' },
      },
    },
  },
  {
    name: 'verify_counterparty',
    title: 'Verify Counterparty (pre-transaction check)',
    description: 'THE pre-transaction question in one free call: should my agent deal with this counterparty right now? Returns proceed / caution / reject with reasoning. Liveness-aware: an agent with no public activity signal in 30+ days never gets a clean proceed, even if well-ranked. Includes the observed track record from our daily snapshots (days observed, % days active, best/worst rank, anchored on Base since). Use before paying, delegating to, or integrating any agent. Deeper analysis (full risk decomposition, history, signed attestation) is x402/Pro priced — pointers included in the response.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: { handle: { type: 'string', description: 'Counterparty agent handle slug (e.g. "crewai").' } },
      required: ['handle'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        handle:    { type: 'string' },
        name:      { type: 'string' },
        decision:  { type: 'string', enum: ['proceed', 'caution', 'reject'] },
        reason:    { type: 'string' },
        trust:     { type: 'object', description: 'score, tier, verified, rank.' },
        liveness:  { type: 'object', description: 'alive (30d activity window), last_code_or_event_signal_at.' },
        checked_at:{ type: 'string' },
        deeper:    { type: 'object', description: 'Paid x402/Pro endpoints for full evaluation, history, signed attestation.' },
        track_record: { type: ['object', 'null'], description: 'Observed record in our daily snapshots: first/last snapshot date, days observed, days missing, % days with an activity signal, best/worst rank, anchored-on-Base-since date, and a link to prove any single day. null if unavailable.' },
      },
    },
  },
  {
    name: 'get_top_movers',
    title: 'Get Top Weekly Movers',
    description: 'Returns the top weekly rank movers (up + down) computed from agents.weekly_delta. Useful for surfacing notable changes since last week. Default limit 10 per direction.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['up', 'down', 'both'], description: 'Movement direction. Default "both".' },
        limit:     { type: 'number', description: 'Max results per direction (1-25, default 10).' },
        category:  { type: 'string', enum: VALID_CATEGORIES, description: 'Restrict to one category.' },
      },
    },
    outputSchema: {
      type: 'object',
      properties: {
        direction: { type: 'string' },
        up:        { type: 'array', items: { type: 'object', properties: { handle: { type: 'string' }, name: { type: 'string' }, weekly_delta: { type: 'number' }, tier: { type: 'string' }, primary_category: { type: 'string' }, profile_url: { type: 'string' } } } },
        down:      { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    name: 'get_protocol_adoption',
    title: 'Get Protocol Adoption Counts',
    description: 'How many indexed agents touch each major protocol/surface (ERC-8004 verified, Virtuals tokens, Agentverse, x402/Bazaar, HuggingFace, GitHub). Useful for ecosystem-state questions.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: {} },
    outputSchema: {
      type: 'object',
      properties: {
        total_agents:  { type: 'integer' },
        adoption: {
          type: 'object',
          properties: {
            erc_8004_verified:    { type: 'integer' },
            virtuals_token:       { type: 'integer' },
            agentverse_listed:    { type: 'integer' },
            github_mapped:        { type: 'integer' },
            x402_bazaar_endpoint: { type: 'integer' },
          },
        },
        last_updated: { type: 'string' },
      },
    },
  },
  {
    name: 'get_agent_changes',
    title: 'Get Per-Agent Change Feed',
    description: 'Pairwise delta scan over an agent\'s recent snapshots. Reports material changes in score, rank, github_stars, follower_count, identity_type, etc. Mirror of GET /api/agent/{handle}/changes.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        handle: { type: 'string', description: 'Agent handle slug.' },
        since:  { type: 'string', description: 'ISO date cutoff (default 7 days ago).' },
        limit:  { type: 'number', description: 'Max changes to return (1-100, default 30).' },
      },
      required: ['handle'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        handle:       { type: 'string' },
        since:        { type: 'string' },
        change_count: { type: 'integer' },
        changes:      { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    name: 'get_ecosystem_summary',
    title: 'Get Ecosystem Summary',
    description: 'One-call ecosystem-level summary: counts (total, evidence-ranked, archived), category mix (model_family/tokenized/service/developer/mcp_server), category leaders, snapshot volume last 30 days. Mirror of GET /api/trends/summary.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: {} },
    outputSchema: {
      type: 'object',
      properties: {
        summary:       { type: 'string' },
        totals:        { type: 'object' },
        category_mix:  { type: 'object' },
        leaders:       { type: 'object' },
        snapshot_window: { type: 'object' },
      },
    },
  },
  {
    name: 'find_agents',
    title: 'Find Payable Counterparty Agents',
    description:
      'Counterparty discovery: "which agents match X, and what should I know before I pay?" Returns the top 3 ranked candidates with liveness (30-day Ghost Index rule), trust tier, verified payment rails (x402/MCP/ERC-8004), scores, and endpoints, plus the total match count. The full ranked list (up to 50) is at https://agentcrush.xyz/api/agents/find/full — $0.05 via x402 on Base, or free with an AgentCrush Pro key.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Capability keyword (required), e.g. "trading", "wallet risk", "code review".' },
        category: { type: 'string', enum: VALID_CATEGORIES, description: 'Restrict to one AgentCrush category.' },
        rails: { type: 'string', description: 'Payment rail filter, e.g. "x402".' },
        alive: { type: 'boolean', description: 'true = only agents alive per the 30-day liveness rule.' },
        min_tier: { type: 'string', enum: ['evidence_ranked'], description: 'Exclude indexed-only agents.' },
      },
      required: ['q'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        filters: { type: 'object' },
        total_matches: { type: 'integer' },
        candidates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              rank: { type: 'integer' },
              handle: { type: 'string' },
              name: { type: 'string' },
              primary_category: { type: 'string' },
              tier: { type: 'string' },
              verified: { type: 'boolean' },
              liveness: { type: 'string', enum: ['alive', 'ghost'] },
              payment_rails: { type: 'array', items: { type: 'object' } },
              scores: { type: 'object' },
              profile_url: { type: 'string', format: 'uri' },
              trust_eval_url: { type: 'string', format: 'uri' },
            },
          },
        },
        full_results: { type: 'object', description: 'Pointer to the paid full-list endpoint when more matches exist.' },
      },
    },
  },
]

// Clients built on the official MCP SDK validate every result against outputSchema and throw on a
// mismatch. Our rows legitimately contain nulls (no bio, no rank yet), so what we advertise allows them.
function tolerant(schema) {
  if (!schema || typeof schema !== 'object') return schema
  const out = { ...schema }
  delete out.enum; delete out.format; delete out.nullable
  if (typeof out.type === 'string') out.type = [out.type === 'integer' ? 'number' : out.type, 'null']
  if (out.properties) out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, tolerant(v)]))
  if (out.items) out.items = tolerant(out.items)
  return out
}
const LISTED_TOOLS = TOOLS.map((t) => ({ ...t, outputSchema: { ...tolerant(t.outputSchema), type: 'object' } }))

// ── Tool implementations ──────────────────────────────────────────────────────

async function tool_find_agents(args) {
  const result = await findAgents({
    q: args?.q,
    category: args?.category && isValidCategory(args.category) ? args.category : undefined,
    rails: typeof args?.rails === 'string' ? args.rails.slice(0, 40) : undefined,
    alive: args?.alive === true,
    minTier: args?.min_tier === 'evidence_ranked' ? 'evidence_ranked' : undefined,
    limit: 3,
  })
  if (result.error) return result
  return {
    ...result,
    full_results:
      result.total_matches > result.candidates.length
        ? {
            url: 'https://agentcrush.xyz/api/agents/find/full',
            price: '$0.05 via x402 (Base USDC), or free with an AgentCrush Pro key (X-API-Key header)',
            returns: `up to 50 ranked candidates of ${result.total_matches} total matches`,
            pro: 'https://agentcrush.xyz/pricing',
          }
        : null,
  }
}

const SEARCH_COLUMNS = 'handle, display_name, primary_category, secondary_categories, tier, archetype, ecosystem_layer, visibility_score'

async function tool_search_agents(args) {
  // A full address is matched against the website and repository on record, never as text.
  if (/^\s*[a-z]+:\/\//i.test(args?.query || '')) {
    const { address, agents, error } = await findByAddress(db(), args.query, SEARCH_COLUMNS)
    if (error) return { error, agents: [] }
    return { query: address || '', filters: {}, count: agents.length, agents: agents.map(searchResult) }
  }
  const query = sanitizeSearch(args?.query)
  if (!query) return { error: 'query is required', agents: [] }

  const filters = args?.filters || {}
  const limit = clamp(filters.limit, 10, 1, 50)
  const supabase = db()

  let q = supabase
    .from('agents')
    .select(SEARCH_COLUMNS)
    .or(`display_name.ilike.%${query}%,handle.ilike.%${query}%`)

  if (filters.primary_category && isValidCategory(filters.primary_category)) {
    q = q.eq('primary_category', filters.primary_category)
  }
  if (filters.evidence_ranked_only === true) {
    q = q.eq('tier', 'evidence_ranked')
  }

  q = q.order('visibility_score', { ascending: false, nullsFirst: false }).limit(limit)
  const { data, error } = await q
  if (error) return { error: 'Search unavailable', agents: [] }

  return {
    query,
    filters,
    count: data?.length ?? 0,
    agents: (data || []).map(searchResult),
  }
}

const searchResult = (a) => ({
  handle: a.handle,
  name: a.display_name || a.handle,
  primary_category: a.primary_category,
  secondary_categories: a.secondary_categories || [],
  tier: a.tier,
  archetype: a.archetype,
  ecosystem_layer: a.ecosystem_layer,
  profile_url: `https://agentcrush.xyz/agent/${a.handle}`,
})

async function tool_get_agent_details(args) {
  const handle = sanitizeHandle(args?.handle)
  if (!handle) return { error: 'handle is required' }

  const supabase = db()
  const { data: agent } = await supabase
    .from('agents')
    .select('id, handle, display_name, tier, archetype, bio, tagline, primary_category, secondary_categories, ecosystem_layer, verified, identity_status, hf_author, lmarena_model_keys, semantic_scholar_paper_ids, virtuals_id, agentverse_id, github_full_name, socially_visible')
    .ilike('handle', handle)
    .maybeSingle()

  if (!agent) {
    const suggestions = await fuzzySuggestHandles(handle)
    return {
      error: `Agent not found: ${handle}`,
      suggestions,
      hint: suggestions.length > 0 ? 'Did you mean one of the suggestions? Use search_agents for broader search.' : 'No similar handles found. Try search_agents with a partial keyword.',
    }
  }

  // Collect category scores for all categories this agent participates in
  const categoriesToCheck = new Set([agent.primary_category, ...(agent.secondary_categories || [])])
  const categoryScores = {}

  for (const cat of categoriesToCheck) {
    if (cat === 'developer') continue // handled separately below
    const view = CATEGORY_VIEW[cat]
    if (!view) continue
    const { data } = await supabase.from(view).select('*').eq('agent_id', agent.id).maybeSingle()
    if (data) categoryScores[cat] = data
  }

  // Developer ranking via v2 view
  if (categoriesToCheck.has('developer')) {
    const { data } = await supabase
      .from('agent_score_v2_top50_public_candidate')
      .select('handle, rank_v2_c_public, score_v2_c_public_candidate, active_weight_total, coverage_tier, github_score, package_usage_score, dependency_score, ecosystem_score, docs_quality_score, hn_score, trust_score, evidence_ready_for_public_rank')
      .eq('handle', agent.handle)
      .maybeSingle()
    if (data) categoryScores.developer = data
  }

  return {
    handle: agent.handle,
    name: agent.display_name || agent.handle,
    tier: agent.tier,
    archetype: agent.archetype,
    primary_category: agent.primary_category,
    secondary_categories: agent.secondary_categories || [],
    ecosystem_layer: agent.ecosystem_layer,
    verified: agent.verified || agent.identity_status === 'verified',
    erc8004_registered: agent.identity_status === 'verified',
    bio: agent.bio || agent.tagline || null,
    profile_url: `https://agentcrush.xyz/agent/${agent.handle}`,
    identity: {
      hf_author: agent.hf_author,
      lmarena_model_keys: agent.lmarena_model_keys,
      semantic_scholar_paper_ids: agent.semantic_scholar_paper_ids,
      virtuals_id: agent.virtuals_id,
      agentverse_id: agent.agentverse_id,
      github_full_name: agent.github_full_name,
      socially_visible: agent.socially_visible,
    },
    scores: categoryScores,
  }
}

// G-23 (a): agent_snapshots starts 2026-05-22. Older days (2026-04-13 → 2026-05-15) are in the legacy
// table agent_daily_snapshots (global_rank/score_total, no liveness). No snapshots exist 2026-05-16 → 05-21.
const MODERN_SNAPSHOTS_START = '2026-05-22'
const LEGACY_COVERAGE_NOTE = 'Rows with source "legacy" come from the pre-2026-05-22 snapshot table: rank and score only, no liveness signal (alive:null), and never fingerprinted or anchored (anchored:false), so there is no proof for them. No snapshots exist from 2026-05-16 to 2026-05-21 (schema migration); a missing day means not observed, not down.'

function legacyHistoryRows(lrows, modernRows) {
  const seen = new Set((modernRows ?? []).map((m) => m.date))
  return (lrows ?? [])
    .filter((r) => r?.snapshot_date && r.snapshot_date < MODERN_SNAPSHOTS_START && !seen.has(r.snapshot_date))
    .map((r) => ({
      date: r.snapshot_date,
      rank: r.global_rank ?? null,
      score_total: r.score_total ?? 0,
      alive: null,
      anchored: false,
      source: 'legacy',
    }))
}

async function tool_get_agent_history(args) {
  const handle = sanitizeHandle(args?.handle)
  if (!handle) return { error: 'handle is required', history: [] }
  const days = clamp(args?.days, 30, 1, 1000)

  const supabase = db()
  const { data: agent } = await supabase
    .from('agents')
    .select('id, handle, display_name, tier')
    .ilike('handle', handle)
    .maybeSingle()

  if (!agent) {
    const suggestions = await fuzzySuggestHandles(handle)
    return { error: `Agent not found: ${handle}`, suggestions, history: [] }
  }

  if (args?.date !== undefined && args?.date !== null && args?.date !== '') {
    return agentOnDate(agent, String(args.date).trim())
  }

  // Daily snapshots (agent_snapshots) are the record that is fingerprinted and anchored on Base every day.
  // (The rankings table only keeps the latest computation, which made history look like 1 day.)
  // agent_snapshots is not anon-readable (RLS): read-only select with the service client, fixed columns only.
  const since = new Date()
  since.setDate(since.getDate() - days)
  const { data: rows } = await snapshotDb()
    .from('agent_snapshots')
    .select('snapshot_date, rank, score, is_alive, activity_rule, activity_rebuilt')
    .eq('agent_id', agent.id)
    .gte('snapshot_date', since.toISOString().slice(0, 10))
    .order('snapshot_date', { ascending: true })
    .limit(1000)

  const modern = (rows ?? []).map((r) => ({
    date: r.snapshot_date,
    rank: r.rank,
    score_total: r.score ?? 0,
    alive: recordedActivity(r),
  }))

  // G-23 (a): days before agent_snapshots began live in the legacy table agent_daily_snapshots.
  // It has no liveness column and was never fingerprinted, so those rows say alive:null, anchored:false.
  const sinceDate = since.toISOString().slice(0, 10)
  let legacy = []
  if (sinceDate < MODERN_SNAPSHOTS_START) {
    const { data: lrows } = await snapshotDb()
      .from('agent_daily_snapshots')
      .select('snapshot_date, global_rank, score_total')
      .eq('agent_id', agent.id)
      .gte('snapshot_date', sinceDate)
      .lt('snapshot_date', MODERN_SNAPSHOTS_START)
      .order('snapshot_date', { ascending: true })
      .limit(1000)
    legacy = legacyHistoryRows(lrows, modern)
  }
  const history = [...legacy, ...modern]
  const activity = summarizeActivity(rows)

  // Summary/trend from the current snapshot series only: legacy global_rank/score_total come from a
  // different table and may not be on the same scale (not verified), so they are never mixed into the trend.
  const series = modern.length ? modern : legacy
  const s0 = series[0]?.score_total ?? 0
  const sN = series[series.length - 1]?.score_total ?? 0
  let trend = 'flat'
  if (s0 > 0) {
    if (sN > s0 * 1.05) trend = 'rising'
    else if (sN < s0 * 0.95) trend = 'falling'
  }

  return {
    handle: agent.handle,
    name: agent.display_name || agent.handle,
    tier: agent.tier,
    days_requested: days,
    snapshot_count: history.length,
    tracked_since: history[0]?.date ?? null,
    alive_days_pct: activity.pct,
    history,
    verify: `Days from ${MODERN_SNAPSHOTS_START} on are part of that day's Merkle root; proof for one day: https://agentcrush.xyz/api/verify/agent/${agent.handle}?date=YYYY-MM-DD (days without a stored anchor have no proof).`,
    ...(legacy.length || activity.rebuilt
      ? { coverage_note: [legacy.length ? LEGACY_COVERAGE_NOTE : null, activity.rebuilt ? REBUILT_ACTIVITY_NOTE : null].filter(Boolean).join(' ') }
      : {}),
    activity_days_observed: activity.observed,
    summary: {
      rank_start: series[0]?.rank ?? null,
      rank_current: series[series.length - 1]?.rank ?? null,
      score_start: s0,
      score_current: sN,
      trend,
    },
    profile_url: `https://agentcrush.xyz/agent/${agent.handle}`,
  }
}

// G-23: one agent's record on one day. Points to /api/verify/agent for the Merkle inclusion proof
// (that route rebuilds the day's leaves; not duplicated here so roots can never diverge).
async function agentOnDate(agent, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    return { error: 'date must be YYYY-MM-DD', history: [] }
  }
  const sdb = snapshotDb()
  const [{ data: rows, error: rowErr }, { data: anchors, error: anchorErr }] = await Promise.all([
    sdb.from('agent_snapshots')
      .select('snapshot_date, rank, score, is_alive, activity_rule, activity_rebuilt')
      .eq('agent_id', agent.id)
      .eq('snapshot_date', date)
      .limit(1),
    sdb.from('snapshot_anchors')
      .select('*')
      .eq('snapshot_date', date)
      .limit(1),
  ])
  if (rowErr || anchorErr) return { error: `history lookup failed: ${(rowErr || anchorErr).message}`, history: [] }
  const row = rows?.[0] || null
  const anchor = anchors?.[0] || null
  const base = {
    handle: agent.handle,
    name: agent.display_name || agent.handle,
    profile_url: `https://agentcrush.xyz/agent/${agent.handle}`,
  }
  if (!row && date < MODERN_SNAPSHOTS_START) {
    const { data: lrows } = await sdb.from('agent_daily_snapshots')
      .select('snapshot_date, global_rank, score_total')
      .eq('agent_id', agent.id)
      .eq('snapshot_date', date)
      .limit(1)
    const l = legacyHistoryRows(lrows, [])[0]
    if (l) {
      return { ...base, on_date: { ...l, observed: true, merkle_root: null, tx_hash: null, chain: null, proof_url: null, note: LEGACY_COVERAGE_NOTE } }
    }
  }
  if (!row) {
    return { ...base, on_date: {
      date, observed: false, anchored: Boolean(anchor),
      note: 'No snapshot of this agent on that day. That means we did not observe it (not tracked yet, or no snapshot taken), not that it was down.',
    } }
  }
  return { ...base, on_date: {
    date,
    observed: true,
    rank: row.rank,
    score_total: row.score ?? 0,
    alive: recordedActivity(row),
    ...(row.activity_rule == null ? { recorded_flag: row.is_alive, activity_note: REBUILT_ACTIVITY_NOTE } : {}),
    anchored: Boolean(anchor),
    merkle_root: anchor?.merkle_root ?? null,
    tx_hash: anchor?.tx_hash ?? null,
    chain: anchor?.chain ?? null,
    proof_url: anchor ? `https://agentcrush.xyz/api/verify/agent/${encodeURIComponent(agent.handle)}?date=${date}` : null,
    note: anchor
      ? 'alive = a public activity signal was seen that day (not proof the business operates). proof_url returns the Merkle inclusion proof against the stored root.'
      : 'This day was archived but has no stored anchor, so no inclusion proof is available for it. alive = a public activity signal was seen that day.',
  } }
}

async function tool_compare_agents(args) {
  const handles = Array.isArray(args?.handles) ? args.handles.map(sanitizeHandle).filter(Boolean) : []
  if (handles.length < 2) return { error: 'Need at least 2 handles to compare' }
  if (handles.length > 5) return { error: 'Max 5 handles' }
  const unique = [...new Set(handles)]
  if (unique.length !== handles.length) return { error: 'Handles must be unique' }

  const details = await Promise.all(handles.map((h) => tool_get_agent_details({ handle: h })))
  return {
    compare_url: handles.length === 2 ? `https://agentcrush.xyz/compare/${handles[0]}-vs-${handles[1]}` : null,
    agents: details,
  }
}

async function tool_list_categories() {
  const supabase = db()
  const out = []
  for (const cat of VALID_CATEGORIES) {
    const meta = METHODOLOGY[cat]
    let totalCount = 0
    let evidenceCount = 0

    if (cat === 'developer') {
      const { count: tot } = await supabase
        .from('agents')
        .select('id', { count: 'exact', head: true })
        .eq('primary_category', cat)
      const { count: er } = await supabase
        .from('agent_score_v2_top50_public_candidate')
        .select('handle', { count: 'exact', head: true })
        .eq('evidence_ready_for_public_rank', true)
      totalCount = tot ?? 0
      evidenceCount = er ?? 0
    } else {
      const view = CATEGORY_VIEW[cat]
      const { count: tot } = await supabase.from(view).select('handle', { count: 'exact', head: true })
      // The mcp_server view has no evidence_ready_for_public_rank column; the tier on the entry says the same.
      const ranked = supabase.from(view).select('handle', { count: 'exact', head: true })
      const { count: er } = await (cat === 'mcp_server' ? ranked.eq('tier', 'evidence_ranked') : ranked.eq('evidence_ready_for_public_rank', true))
      totalCount = tot ?? 0
      evidenceCount = er ?? 0
    }

    out.push({
      category: cat,
      display_name: meta.name,
      description: meta.description,
      methodology_version: meta.version,
      total_tracked: totalCount,
      evidence_ranked: evidenceCount,
      ranking_url: `https://agentcrush.xyz/rankings/${cat === 'model_family' ? 'model-families' : cat === 'tokenized' ? 'tokenized-agents' : cat === 'service' ? 'service-agents' : cat === 'mcp_server' ? 'mcp-servers' : 'developer'}`,
    })
  }
  return { categories: out }
}

async function tool_get_category_ranking(args) {
  if (!isValidCategory(args?.category)) return { error: 'Invalid category. Use one of: ' + VALID_CATEGORIES.join(', ') }
  const cat = args.category
  const limit = clamp(args?.limit, 50, 1, 100)
  const evidenceReadyOnly = args?.evidence_ready_only !== false // default true

  const supabase = db()

  if (cat === 'developer') {
    let q = supabase
      .from('agent_score_v2_top50_public_candidate')
      .select('handle, rank_v2_c_public, score_v2_c_public_candidate, github_score, package_usage_score, dependency_score, ecosystem_score, docs_quality_score, hn_score, trust_score, coverage_tier, evidence_ready_for_public_rank')
      .order('rank_v2_c_public', { ascending: true })
      .limit(limit)
    if (evidenceReadyOnly) q = q.eq('evidence_ready_for_public_rank', true)
    const { data } = await q
    return {
      category: cat,
      methodology_version: METHODOLOGY[cat].version,
      count: data?.length ?? 0,
      ranking: data || [],
    }
  }

  const view = CATEGORY_VIEW[cat]
  const orderCol = cat === 'model_family' ? 'rank_in_model_family'
    : cat === 'tokenized' ? 'rank_in_tokenized'
    : cat === 'mcp_server' ? 'score'  // mcp_server view orders by score DESC natively; use score for limit
    : 'rank_in_service'
  // mcp_server view is already sorted by score DESC — order ascending=false for score
  const ascending = cat === 'mcp_server' ? false : true
  let q = supabase.from(view).select('*').order(orderCol, { ascending }).limit(limit)
  // mcp_server doesn't have evidence_ready_for_public_rank column
  if (evidenceReadyOnly && cat !== 'mcp_server') q = q.eq('evidence_ready_for_public_rank', true)
  const { data } = await q
  return {
    category: cat,
    methodology_version: METHODOLOGY[cat].version,
    ...(cat === 'model_family' && { data_note: MODEL_FAMILY_DATA_NOTE }),
    count: data?.length ?? 0,
    ranking: data || [],
  }
}

async function tool_get_methodology(args) {
  if (!isValidCategory(args?.category)) return { error: 'Invalid category. Use one of: ' + VALID_CATEGORIES.join(', ') }
  const meta = METHODOLOGY[args.category]
  return {
    category: args.category,
    name: meta.name,
    methodology_version: meta.version,
    description: meta.description,
    signals: meta.signals,
    evidence_ready_rule: meta.evidence_ready_rule,
    limitations: meta.limitations,
    methodology_url: `https://agentcrush.xyz/rankings/${args.category === 'model_family' ? 'model-families' : args.category === 'tokenized' ? 'tokenized-agents' : args.category === 'service' ? 'service-agents' : args.category === 'mcp_server' ? 'mcp-servers' : 'developer'}`,
  }
}

// ── New tool implementations (R-4.5) ──────────────────────────────────────────

async function tool_get_agent_trust(args) {
  const handle = sanitizeHandle(args?.handle)
  if (!handle) return { error: 'handle is required' }
  // Reuse the public trust endpoint logic by HTTP-fetching ourselves —
  // avoids duplicating the score formula in two places.
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://agentcrush.xyz'
  try {
    const res = await fetch(`${base}/api/agent/${encodeURIComponent(handle)}/trust`)
    if (!res.ok) {
      const j = await res.json().catch(() => null)
      return { error: j?.error?.message || `Trust lookup failed (${res.status})`, suggest: j?.error?.suggest }
    }
    const j = await res.json()
    // Drop _attribution from MCP payload (already in the JSON-RPC envelope)
    delete j._attribution
    return j
  } catch (e) {
    return { error: `Trust lookup failed: ${e.message}` }
  }
}

async function tool_verify_counterparty(args) {
  const handle = sanitizeHandle(args?.handle)
  if (!handle) return { error: 'handle is required' }
  try {
    const v = await verifyCounterparty(db(), handle)
    if (v.error) return { error: v.error }
    return { ...v, track_record: await trackRecord(v.handle) }
  } catch (e) {
    return { error: `verify_counterparty failed: ${e.message}` }
  }
}

// G-23: the agent's observed record in our daily snapshots (the rows anchored on Base).
// Additive and fail-soft: on any read error the verdict is returned with track_record: null.
// "alive" = a public activity signal was observed that day; it says nothing about the business itself.
async function trackRecord(handle) {
  try {
    const sdb = snapshotDb()
    const { data: agent } = await sdb.from('agents').select('id').ilike('handle', handle).maybeSingle()
    if (!agent) return null
    const [{ data: rows }, { data: firstAnchor }] = await Promise.all([
      sdb.from('agent_snapshots')
        .select('snapshot_date, rank, is_alive, activity_rule, activity_rebuilt')
        .eq('agent_id', agent.id)
        .order('snapshot_date', { ascending: true })
        .limit(2000),
      sdb.from('snapshot_anchors')
        .select('snapshot_date')
        .order('snapshot_date', { ascending: true })
        .limit(1),
    ])
    if (!rows?.length) return { days_observed: 0, note: 'No daily snapshots recorded for this agent yet.' }
    const ranks = rows.map((r) => r.rank).filter((r) => Number.isFinite(r))
    const activity = summarizeActivity(rows)
    const first = rows[0].snapshot_date
    const last = rows[rows.length - 1].snapshot_date
    const spanDays = Math.round((Date.parse(last) - Date.parse(first)) / 86400000) + 1
    const anchorStart = firstAnchor?.[0]?.snapshot_date || null
    return {
      first_snapshot_date: first,
      last_snapshot_date: last,
      days_observed: rows.length,
      days_missing_in_span: Math.max(0, spanDays - rows.length),
      alive_days_pct: activity.pct,
      activity_days_observed: activity.observed,
      ...(activity.rebuilt ? { activity_note: REBUILT_ACTIVITY_NOTE } : {}),
      best_rank: ranks.length ? Math.min(...ranks) : null,
      worst_rank: ranks.length ? Math.max(...ranks) : null,
      anchored_on_base_since: anchorStart ? (anchorStart > first ? anchorStart : first) : null,
      prove_a_day: `https://agentcrush.xyz/api/verify/agent/${encodeURIComponent(handle)}?date=YYYY-MM-DD`,
      note: 'Observed daily snapshots only. alive = a public activity signal was seen that day (not proof the business operates); a missing day means no snapshot was taken, not that the agent was down.',
    }
  } catch {
    return null
  }
}

async function tool_get_top_movers(args) {
  const direction = ['up', 'down', 'both'].includes(args?.direction) ? args.direction : 'both'
  const limit = Math.max(1, Math.min(25, parseInt(args?.limit ?? 10, 10) || 10))
  const category = isValidCategory(args?.category) ? args.category : null
  const supabase = db()
  const sel = 'handle, display_name, weekly_delta, tier, primary_category'

  const fetchSide = async (ascending) => {
    let q = supabase.from('agents').select(sel)
      .not('weekly_delta', 'is', null)
      [ascending ? 'lt' : 'gt']('weekly_delta', 0)
      .order('weekly_delta', { ascending })
      .limit(limit)
    if (category) q = q.eq('primary_category', category)
    const { data } = await q
    return (data || []).map(a => ({
      handle: a.handle, name: a.display_name || a.handle,
      weekly_delta: a.weekly_delta, tier: a.tier, primary_category: a.primary_category,
      profile_url: `https://agentcrush.xyz/agent/${encodeURIComponent(a.handle)}`,
    }))
  }

  const result = { direction, limit, category, up: [], down: [] }
  if (direction === 'up' || direction === 'both') result.up = await fetchSide(false)
  if (direction === 'down' || direction === 'both') result.down = await fetchSide(true)
  return result
}

async function tool_get_protocol_adoption() {
  const supabase = db()
  const count = () => supabase.from('agents').select('id', { count: 'exact', head: true }) // select() first: filters only exist after it
  const [
    { count: total },
    { count: erc8004 },
    { count: virtuals },
    { count: agentverse },
    { count: github },
  ] = await Promise.all([
    count(),
    count().eq('identity_status', 'verified'),
    count().not('virtuals_id', 'is', null),
    count().not('agentverse_id', 'is', null),
    count().not('github_url', 'is', null),
  ])
  // x402 endpoints in Coinbase's Bazaar at the latest collection
  let x402 = null
  try {
    const sdb = snapshotDb() // the public key can't read this table: it gets a count of 0 and no error
    const { count } = await sdb.from('bazaar_resources').select('id', { count: 'exact', head: true })
      .gte('last_seen_at', await currentOffersSince(sdb))
    x402 = count ?? null
  } catch { /* table may not exist */ }
  return {
    total_agents: total || 0,
    adoption: {
      erc_8004_verified: erc8004 || 0,
      virtuals_token: virtuals || 0,
      agentverse_listed: agentverse || 0,
      github_mapped: github || 0,
      x402_bazaar_endpoint: x402,
    },
    last_updated: new Date().toISOString(),
  }
}

async function tool_get_agent_changes(args) {
  const handle = sanitizeHandle(args?.handle)
  if (!handle) return { error: 'handle is required' }
  const since = args?.since
  const limit = Math.max(1, Math.min(100, parseInt(args?.limit ?? 30, 10) || 30))
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://agentcrush.xyz'
  try {
    const params = new URLSearchParams()
    if (since) params.set('since', since)
    params.set('limit', String(limit))
    const res = await fetch(`${base}/api/agent/${encodeURIComponent(handle)}/changes?${params}`)
    if (!res.ok) {
      const j = await res.json().catch(() => null)
      return { error: j?.error?.message || `Change feed failed (${res.status})`, suggest: j?.error?.suggest }
    }
    const j = await res.json()
    delete j._attribution
    return j
  } catch (e) {
    return { error: `Change feed failed: ${e.message}` }
  }
}

async function tool_get_ecosystem_summary() {
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://agentcrush.xyz'
  try {
    const res = await fetch(`${base}/api/trends/summary`)
    if (!res.ok) return { error: `Trends summary failed (${res.status})` }
    const j = await res.json()
    delete j._attribution
    return j
  } catch (e) {
    return { error: `Trends summary failed: ${e.message}` }
  }
}

// ── JSON-RPC ──────────────────────────────────────────────────────────────────

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

// Cache TTLs per method (seconds). 0 = no cache.
const CACHE_TTL = {
  'tools/list': 3600,
  'initialize': 3600,
  'ping': 0,
  'tools/call:list_categories':      300,
  'tools/call:get_methodology':     3600,
  'tools/call:get_category_ranking': 300,
  'tools/call:get_agent_history':    180,
  'tools/call:get_agent_details':    120,
  'tools/call:search_agents':         60,
  'tools/call:compare_agents':       120,
}

function buildHeaders(rl, ttl = 0) {
  const h = { ...CORS }
  if (ttl > 0) h['Cache-Control'] = `public, max-age=${ttl}, s-maxage=${ttl}, stale-while-revalidate=${Math.min(ttl, 60)}`
  if (rl) {
    h['X-RateLimit-Limit'] = String(RATE_LIMIT)
    h['X-RateLimit-Remaining'] = String(rl.remaining)
    h['X-RateLimit-Reset'] = String(rl.resetSeconds)
  }
  return h
}

function jsonResult(id, result, rl, ttl = 0) {
  return Response.json({ jsonrpc: '2.0', id: id ?? null, result }, { headers: buildHeaders(rl, ttl) })
}

function jsonError(id, code, message, rl) {
  return Response.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { headers: buildHeaders(rl) })
}

// Fixed allowlist for the outcome series (never log client-supplied names).
const OUTCOME_TOOLS = new Set(['search_agents', 'get_agent_details', 'get_agent_history', 'compare_agents',
  'list_categories', 'get_category_ranking', 'get_methodology', 'get_agent_trust', 'verify_counterparty',
  'get_top_movers', 'get_protocol_adoption', 'get_agent_changes', 'get_ecosystem_summary', 'find_agents'])

// In-process result cache (G-26 scale readiness). MCP is POST, so the Cache-Control
// headers above are never honoured by nginx or a CDN; without this every call hits
// the database. Successful results only; keyed by tool + arguments; bounded size.
// TTLs match CACHE_TTL where set; the hot G-24 tools get short TTLs of their own.
const SERVER_CACHE_TTL = {
  ...Object.fromEntries(Object.entries(CACHE_TTL).filter(([k]) => k.startsWith('tools/call:')).map(([k, v]) => [k.slice(11), v])),
  verify_counterparty: 120,
  find_agents: 120,
  get_agent_trust: 120,
}
const RESULT_CACHE_MAX = 2000
const resultCache = new Map() // key -> { at, result }

function stableKey(name, args) {
  const a = args && typeof args === 'object' ? args : {}
  const sorted = Object.keys(a).sort().map((k) => [k, a[k]])
  return `${name}|${JSON.stringify(sorted)}`
}

function cacheGet(key, ttl) {
  const hit = resultCache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > ttl * 1000) { resultCache.delete(key); return null }
  return hit.result
}

function cacheSet(key, result) {
  if (resultCache.size >= RESULT_CACHE_MAX) resultCache.delete(resultCache.keys().next().value)
  resultCache.set(key, { at: Date.now(), result })
}

async function dispatchTool(id, params, rl, request) {
  const { name, arguments: args } = params || {}
  const outcomeKey = `/api/mcp/v1/outcome#${OUTCOME_TOOLS.has(name) ? name : 'unknown_tool'}`
  const serverTtl = SERVER_CACHE_TTL[name] || 0
  const key = serverTtl > 0 ? stableKey(name, args) : null
  let result = key ? cacheGet(key, serverTtl) : null
  if (result) {
    if (request) trackOutcome(outcomeKey, request, classifyToolResult(result))
    return toolResult(id, name, result, rl)
  }
  try {
    switch (name) {
      case 'search_agents':         result = await tool_search_agents(args); break
      case 'get_agent_details':     result = await tool_get_agent_details(args); break
      case 'get_agent_history':     result = await tool_get_agent_history(args); break
      case 'compare_agents':        result = await tool_compare_agents(args); break
      case 'list_categories':       result = await tool_list_categories(); break
      case 'get_category_ranking':  result = await tool_get_category_ranking(args); break
      case 'get_methodology':       result = await tool_get_methodology(args); break
      case 'get_agent_trust':       result = await tool_get_agent_trust(args); break
      case 'verify_counterparty':  result = await tool_verify_counterparty(args); break
      case 'get_top_movers':        result = await tool_get_top_movers(args); break
      case 'get_protocol_adoption': result = await tool_get_protocol_adoption(); break
      case 'get_agent_changes':     result = await tool_get_agent_changes(args); break
      case 'get_ecosystem_summary': result = await tool_get_ecosystem_summary(); break
      case 'find_agents':           result = await tool_find_agents(args); break
      default:
        if (request) trackOutcome(outcomeKey, request, 'protocol_error')
        return jsonError(id, -32601, `Unknown tool: ${name}`, rl)
    }
  } catch (e) {
    if (request) trackOutcome(outcomeKey, request, 'tool_error')
    return jsonError(id, -32603, `Tool execution error: ${e.message}`, rl)
  }
  if (request) trackOutcome(outcomeKey, request, classifyToolResult(result))
  if (key && result && !result.error) cacheSet(key, result)
  return toolResult(id, name, result, rl)
}

function toolResult(id, name, result, rl) {
  const ttl = CACHE_TTL[`tools/call:${name}`] || 0
  return jsonResult(id, {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    // Required by the MCP spec for any tool that declares an outputSchema; without it SDK clients reject the call.
    structuredContent: result,
    isError: Boolean(result?.error),
  }, rl, ttl)
}

// ── Route handlers ────────────────────────────────────────────────────────────

// Newest first. Our tools only use features common to all of these (tools/list, tools/call, JSON responses).
const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function GET(request) {
  const ip = getIp(request)
  maybeGc()
  const rl = rateLimit(ip)
  return Response.json({
    name: 'AgentCrush MCP Server',
    version: '1.0.0',
    api_version: 'v1',
    protocol: 'MCP',
    protocolVersion: '2024-11-05',
    description: 'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
    tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
    endpoint: 'POST https://agentcrush.xyz/api/mcp/v1',
    docs: 'https://agentcrush.xyz/developers/mcp',
    rate_limit: `${RATE_LIMIT} requests/minute per IP`,
  }, { headers: buildHeaders(rl, 3600) })
}

export async function POST(request) {
  const ip = getIp(request)
  maybeGc()
  const rl = rateLimit(ip)
  if (!rl.allowed) {
    return jsonError(null, -32029, `Rate limit exceeded. ${RATE_LIMIT} requests/minute per IP. Reset in ${rl.resetSeconds}s.`, rl)
  }

  let body
  try { body = await request.json() } catch { return jsonError(null, -32700, 'Parse error: invalid JSON', rl) }
  const { jsonrpc, id, method, params } = body || {}
  if (jsonrpc !== '2.0') return jsonError(id, -32600, 'Invalid Request: jsonrpc must be "2.0"', rl)

  // JSON-RPC notifications (no id, e.g. notifications/initialized) must get
  // 202 Accepted with an EMPTY body (MCP Streamable HTTP). Replying with a
  // JSON-RPC object here made spec-strict clients (Codex/rmcp) drop the
  // connection right after initialize.
  if (id === undefined && typeof method === 'string' && (method.startsWith('notifications/') || method === 'initialized')) {
    return new Response(null, { status: 202, headers: { 'Access-Control-Allow-Origin': '*' } })
  }

  // /api/mcp/assistant (the store-listed plugin) runs on this same handler; count its traffic separately.
  const surface = new URL(request.url).pathname === '/api/mcp/assistant' ? '/api/mcp/assistant' : '/api/mcp/v1'

  switch (method) {
    case 'initialize':
      // G-24 north-star measurement: which MCP CLIENT is connecting (claude-code, codex, cursor, hermes…).
      // clientInfo.name is part of the MCP handshake; sanitized + bucketed into the existing daily telemetry.
      trackHit(`${surface}#initialize:${mcpClientBucket(params?.clientInfo?.name)}`, request, 'free_200')
      return jsonResult(id, {
        // Version negotiation per MCP spec: echo the client's version when we support it, else our latest.
        protocolVersion: SUPPORTED_PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : SUPPORTED_PROTOCOLS[0],
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: 'AgentCrush', title: 'AgentCrush: the background check for AI agents', version: '1.4.1', api_version: 'v1',
          websiteUrl: 'https://agentcrush.xyz' },
        instructions: 'Use AgentCrush BEFORE you hire, delegate to, or pay another AI agent or x402 endpoint: call verify_counterparty for a go / caution / no-go with reasons, find_agents to find candidates that match a task, and get_agent_history for its track record. Read-only, free, no API key.',
      }, rl, CACHE_TTL['initialize'])
    case 'initialized':
    case 'notifications/initialized':
      return jsonResult(id, {}, rl)
    case 'ping':
      return jsonResult(id, {}, rl)
    case 'tools/list':
      return jsonResult(id, { tools: LISTED_TOOLS }, rl, CACHE_TTL['tools/list'])
    case 'tools/call':
      // One plugin call can need several lookups here, so the assistant route counts its own calls.
      if (surface !== '/api/mcp/v1') return dispatchTool(id, params, rl)
      trackHit(`${surface}#${params?.name || 'unknown'}:${mcpCaller(request, params)}`, request, 'free_200')
      return dispatchTool(id, params, rl, request)
    // Standard MCP optional methods. We expose no resources / prompts —
    // returning empty arrays is the correct response (rather than "method
    // not found"). Smithery quality-score expects these.
    case 'resources/list':
      return jsonResult(id, { resources: [] }, rl, 3600)
    case 'resources/templates/list':
      return jsonResult(id, { resourceTemplates: [] }, rl, 3600)
    case 'prompts/list':
      return jsonResult(id, { prompts: [] }, rl, 3600)
    default:
      return jsonError(id, -32601, `Method not found: ${method}`, rl)
  }
}
