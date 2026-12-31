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

import { createClient } from '@/lib/supabase-client'
import { findAgents } from '@/lib/agent-find'
import { MIN_TREND_DAYS, trendOf } from '@/lib/agentHistory'
import { currentEntry, currentEntryNote, findByAddress } from '@/lib/agent-address'
import { trackHit, trackOutcome } from '@/lib/telemetry'
import { classifyToolResult } from '@/lib/mcp-outcome'
import { mcpCaller, mcpClientBucket } from '@/lib/mcp/client'
import { dualEra, LEGACY_PROTOCOLS } from '@/lib/mcp/dual-era'
import { currentOffersSince } from '@/lib/bazaar-current'
import { snapshotDb } from '@/lib/snapshot-db'
import { datedMarketRows } from '@/lib/market-figures'
import { verifyCounterparty } from '@/lib/verifyCounterparty'
import { recordedActivity, summarizeActivity, REBUILT_ACTIVITY_NOTE } from '@/lib/activity'
import { categoryRank, comparableRows, RULE_CHANGE_NOTE, RULES_TEXT, DEVELOPER_LIMITATIONS } from '@/lib/scoringRules'
import { MODEL_FAMILY_DATA_NOTE } from '@/lib/modelFamilyData'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// ── DB ────────────────────────────────────────────────────────────────────────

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
      { key: 'social_score',           label: 'Social Visibility',  weight: 15, note: 'Not measured yet, so it adds nothing. It was a hand-set flag on one agent until 27 December 2026.' },
    ],
    evidence_ready_rule: '3 of 6 signals AND ≥1 economic signal (mc, liquidity, holders, or TVL > 0).',
    limitations: [
      'Cross-protocol presence signal is tracked but currently unweighted — agent economy hasn\'t penetrated cross-protocol descriptions enough yet.',
      'The social signal is not measured yet and is empty for every agent.',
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
      'Currently sources from A2A (28 agents). Agentverse is paused since 27 December 2026 (Fetch.ai\'s terms do not allow automated access) and adds nothing to the scores.',
      'v1.2 will add ERC-8004 registry (29K agents) and Bazaar x402 endpoints (46K) as additional service surfaces.',
      'Cross-protocol presence tracked in cross_protocol_presence but unweighted in v1.1 composite.',
    ],
  },
  mcp_server: {
    name: 'MCP Server',
    version: 'v2.0-measured-only',
    description: 'Ranks Model Context Protocol servers by the overall score that every agent gets: GitHub stars and recent code activity.',
    signals: [
      { key: 'score', label: 'Overall score', weight: 100, note: RULES_TEXT.rank },
    ],
    evidence_ready_rule: RULES_TEXT.evidence,
    limitations: [
      'Tool counts and registry listings are shown for information. They were entered by hand, so they no longer count.',
      'Servers that share one repository share its stars.',
      RULES_TEXT.unranked,
    ],
  },
  developer: {
    name: 'Developer Agent',
    version: 'v2.d-measured-only',
    description: 'Scores developer agents (frameworks, runtimes, dev tools) on five measured sources: GitHub activity, package usage, dependency adoption, docs quality and Hacker News discussion.',
    signals: [
      { key: 'github_score', label: 'GitHub Activity',     weight: 20, note: 'Stars, forks, how recent the last push is, and whether there are releases.' },
      { key: 'package_usage_score', label: 'Package Usage',       weight: 20, note: 'npm / PyPI download volume.' },
      { key: 'dependency_score', label: 'Dependency Adoption', weight: 15, note: 'How many other projects depend on this.' },
      { key: 'docs_quality_score', label: 'Docs Quality',        weight: 10, note: 'README depth, API docs, examples coverage.' },
      { key: 'hn_score', label: 'Discourse (HN)',      weight: 10, note: 'Hacker News story / comment activity.' },
      { key: 'retired_inputs', label: 'Retired inputs',      weight: 15, note: 'Hand-linked relationships and claim status. Not measurements, so the same for every agent.' },
    ],
    evidence_ready_rule: RULES_TEXT.evidence,
    limitations: DEVELOPER_LIMITATIONS,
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
    .neq('tier', 'archived')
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
        summary:          { type: 'object', description: 'rank_start, rank_current, score_start, score_current, trend (rising/falling/flat, or null with fewer than 7 comparable days); computed from current (non-legacy) rows only, unless there are none.' },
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
        data_note:            { type: 'string', description: 'How old the data is, or what its fields mean, where that is not obvious.' },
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
    description: 'Our verdict (proceed / caution / reject) with its reason, a classification that follows from it (verified / provisional / unverified / low_trust), and a 0-100 score for how much public evidence we hold. A low score mostly means missing evidence, not a bad agent. Mirror of GET /api/agent/{handle}/trust.',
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
        trust_score:               { type: 'number', description: 'How much public evidence we hold, 0-100. Not a quality score.' },
        classification:            { type: 'string', enum: ['verified', 'provisional', 'unverified', 'low_trust'] },
        classification_thresholds: { type: 'object' },
        verdict:                   { type: 'string', enum: ['proceed', 'caution', 'reject'] },
        reason_codes:              { type: 'array', items: { type: 'string' } },
        factors:                   { type: 'object', description: 'confidence_by_category, tier, risk_flags, surfaces.' },
        score_breakdown:           { type: 'array', items: { type: 'object' } },
        delegation_hint:           { type: 'string' },
      },
    },
  },
  {
    name: 'verify_counterparty',
    title: 'Verify Counterparty (pre-transaction check)',
    description: 'THE pre-transaction question in one free call: should my agent deal with this counterparty right now? Returns proceed / caution / reject with reasoning. Liveness-aware: an agent with no public activity signal in 30+ days never gets a clean proceed, even if well-ranked. Includes the observed track record from our daily snapshots of the last 30 days (% of days active, best/worst rank, link to the on-chain proof). Use before paying, delegating to, or integrating any agent. Deeper analysis (full risk decomposition, history, signed attestation) is x402/Pro priced — pointers included in the response.',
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
        evidence:  { type: ['object', 'null'], description: 'Dated public facts we hold: summary, repository (owner account, created_on, stars, license, latest release, archived by its makers) and packages (weekly downloads). Not a quality score. null if none.' },
        trust:     { type: 'object', description: 'score, tier, verified, rank.' },
        liveness:  { type: 'object', description: 'alive (30d activity window), last_code_or_event_signal_at.' },
        checked_at:{ type: 'string' },
        deeper:    { type: 'object', description: 'Paid x402/Pro endpoints for full evaluation, history, signed attestation.' },
        track_record: { type: ['object', 'null'], description: 'Our daily snapshots of the last 30 days: window_days, last_snapshot_date, days_recorded, activity_days_observed, alive_days_pct (null below 7 days with an activity reading), best_rank and worst_rank (only days scored by the current rules), and a link to prove any single day. null if unavailable.' },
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
        note:      { type: 'string', description: 'Present when no agent has a recorded weekly rank change.' },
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
        adoption: {
          type: 'object',
          properties: {
            erc_8004_verified:    { type: ['integer', 'null'] },
            virtuals_token:       { type: 'integer' },
            agentverse_listed:    { type: 'integer' },
            github_mapped_pct:    { type: ['number', 'null'], description: 'Share of tracked agents with a GitHub project, in percent.' },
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
    description: 'One-call ecosystem-level summary: share of tracked agents that are evidence-ranked, category mix in percent (model_family/tokenized/service/developer/mcp_server), top weekly movers, and how many of the last 30 days the daily record covers. Mirror of GET /api/trends/summary.',
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: 'object', properties: {} },
    outputSchema: {
      type: 'object',
      properties: {
        summary:       { type: 'string' },
        evidence_ranked_pct: { type: 'number' },
        category_mix_pct:    { type: 'object' },
        daily_snapshots:     { type: 'object' },
        top_weekly_movers:   { type: 'object' },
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
        total_matches: { type: 'integer', description: 'Matches among the 1,000 entries with the most GitHub stars that contain the longest asked word.' },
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
const LISTED_TOOLS = TOOLS.map((t) => ({ ...t, annotations: { title: t.title, ...t.annotations }, outputSchema: { ...tolerant(t.outputSchema), type: 'object' } }))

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

const SEARCH_COLUMNS = 'handle, display_name, primary_category, secondary_categories, tier, archetype, ecosystem_layer'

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
    .neq('tier', 'archived') // old copies, see currentEntry()
    .or(`display_name.ilike.%${query}%,handle.ilike.%${query}%`)

  if (filters.primary_category && isValidCategory(filters.primary_category)) {
    q = q.eq('primary_category', filters.primary_category)
  }
  if (filters.evidence_ranked_only === true) {
    q = q.eq('tier', 'evidence_ranked')
  }

  q = q.order('github_stars_live', { ascending: false, nullsFirst: false }).limit(limit)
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

const DETAIL_COLUMNS = 'id, handle, display_name, tier, archetype, bio, tagline, primary_category, secondary_categories, ecosystem_layer, verified, identity_status, hf_author, lmarena_model_keys, semantic_scholar_paper_ids, virtuals_id, agentverse_id, github_full_name, github_url'

async function tool_get_agent_details(args) {
  const handle = sanitizeHandle(args?.handle)
  if (!handle) return { error: 'handle is required' }

  const supabase = db()
  const { data: asked } = await supabase
    .from('agents')
    .select(DETAIL_COLUMNS)
    .ilike('handle', handle)
    .maybeSingle()

  if (!asked) {
    const suggestions = await fuzzySuggestHandles(handle)
    return {
      error: `Agent not found: ${handle}`,
      suggestions,
      hint: suggestions.length > 0 ? 'Did you mean one of the suggestions? Use search_agents for broader search.' : 'No similar handles found. Try search_agents with a partial keyword.',
    }
  }
  const current = await currentEntry(supabase, asked, DETAIL_COLUMNS)
  const agent = current || asked

  // Collect category scores for all categories this agent participates in
  const categoriesToCheck = new Set([agent.primary_category, ...(agent.secondary_categories || [])])
  const categoryScores = {}

  for (const cat of categoriesToCheck) {
    if (cat === 'developer') continue // handled separately below
    const view = CATEGORY_VIEW[cat]
    if (!view) continue
    const { data: found } = await supabase.from(view).select('*').eq('agent_id', agent.id).maybeSingle()
    const data = found && cat === 'tokenized' ? (await datedMarketRows([found]))[0] : found
    if (data) categoryScores[cat] = { ...data, [`rank_in_${cat}`]: categoryRank(data, `rank_in_${cat}`) }
  }

  // Developer ranking via v2 view
  if (categoriesToCheck.has('developer')) {
    const { data } = await supabase
      .from('agent_score_v2_top50_public_candidate')
      .select('handle, rank_v2_c_public, score_v2_c_public_candidate, active_weight_total, coverage_tier, github_score, package_usage_score, dependency_score, ecosystem_score, docs_quality_score, hn_score, trust_score, evidence_ready_for_public_rank')
      .eq('handle', agent.handle)
      .maybeSingle()
    if (data) categoryScores.developer = { ...data, rank_v2_c_public: categoryRank(data, 'rank_v2_c_public') }
  }

  return {
    handle: agent.handle,
    name: agent.display_name || agent.handle,
    ...(current ? { note: currentEntryNote(asked.handle, current) } : {}),
    tier: agent.tier,
    archetype: agent.archetype,
    primary_category: agent.primary_category,
    secondary_categories: agent.secondary_categories || [],
    ecosystem_layer: agent.ecosystem_layer,
    verified: agent.verified === true,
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
    },
    scores: categoryScores,
  }
}

// G-23 (a): agent_snapshots starts 2026-05-22. Older days (2026-04-13 → 2026-05-15) are in the legacy
// table agent_daily_snapshots (global_rank/score_total, no liveness). No snapshots exist 2026-05-16 → 05-21.
const MODERN_SNAPSHOTS_START = '2026-05-22'
const LEGACY_COVERAGE_NOTE = 'Rows with source "legacy" come from an older snapshot table: rank and score only, no liveness signal (alive:null), and never fingerprinted or anchored (anchored:false), so there is no proof for them. Some days have no snapshot. A missing day means not observed, not down.'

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
  const { data: asked } = await supabase
    .from('agents')
    .select('id, handle, display_name, tier, github_url')
    .ilike('handle', handle)
    .maybeSingle()

  if (!asked) {
    const suggestions = await fuzzySuggestHandles(handle)
    return { error: `Agent not found: ${handle}`, suggestions, history: [] }
  }
  const current = await currentEntry(supabase, asked, 'id, handle, display_name')
  const agent = current || asked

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
    score_total: r.score ?? null,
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
  const series = comparableRows(modern.length ? modern : legacy, 'date')
  const s0 = series[0]?.score_total ?? 0
  const sN = series[series.length - 1]?.score_total ?? 0
  const trend = trendOf(s0, sN, series.length)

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
    ...(current || legacy.length || activity.rebuilt || series.length < modern.length
      ? { coverage_note: [current ? currentEntryNote(asked.handle, current) : null, legacy.length ? LEGACY_COVERAGE_NOTE : null, activity.rebuilt ? REBUILT_ACTIVITY_NOTE : null, series.length < modern.length ? RULE_CHANGE_NOTE : null].filter(Boolean).join(' ') }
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
    score_total: row.score ?? null,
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
  const asked = Array.isArray(args?.handles) ? args.handles.filter((h) => sanitizeHandle(h)) : []
  const handles = asked.map(sanitizeHandle)
  if (handles.length < 2) return { error: 'Need at least 2 handles to compare' }
  if (handles.length > 5) return { error: 'Max 5 handles' }
  const unique = [...new Set(handles)]
  if (unique.length !== handles.length) return { error: 'Handles must be unique' }

  // Same name lookup as the single-agent tools: "Claude Code" finds claude_code when exactly one entry has that name.
  const details = await Promise.all(asked.map((h) => withNameLookup(tool_get_agent_details, { handle: h })))
  const shown = details.map((d, i) => (d?.error ? handles[i] : d.handle))
  return {
    compare_url: shown.length === 2 ? `https://agentcrush.xyz/compare/${shown[0]}-vs-${shown[1]}` : null,
    agents: details,
  }
}

async function tool_list_categories() {
  const supabase = db()
  const out = []
  for (const cat of VALID_CATEGORIES) {
    const meta = METHODOLOGY[cat]
    let evidenceCount = 0

    if (cat === 'developer') {
      const { count: er } = await supabase
        .from('agent_score_v2_top50_public_candidate')
        .select('handle', { count: 'exact', head: true })
        .eq('evidence_ready_for_public_rank', true)
      evidenceCount = er ?? 0
    } else {
      const view = CATEGORY_VIEW[cat]
      // The mcp_server view has no evidence_ready_for_public_rank column; the tier on the entry says the same.
      const ranked = supabase.from(view).select('handle', { count: 'exact', head: true })
      const { count: er } = await (cat === 'mcp_server' ? ranked.eq('tier', 'evidence_ranked') : ranked.eq('evidence_ready_for_public_rank', true))
      evidenceCount = er ?? 0
    }

    out.push({
      category: cat,
      display_name: meta.name,
      description: meta.description,
      methodology_version: meta.version,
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
    ...(cat === 'tokenized' && { data_note: 'Fields ending in _score are scores from 0 to 100. Fields ending in _usd are US dollars, from Virtuals Protocol. figures_read_at is when we read them.' }),
    count: data?.length ?? 0,
    ranking: cat === 'tokenized' ? await datedMarketRows(data || []) : data || [],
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

const TRACK_RECORD_DAYS = 30

// G-23: the agent's observed record in our daily snapshots (the rows anchored on Base).
// Additive and fail-soft: on any read error the verdict is returned with track_record: null.
// "alive" = a public activity signal was observed that day; it says nothing about the business itself.
async function trackRecord(handle) {
  try {
    const sdb = snapshotDb()
    const { data: agent } = await db().from('agents').select('id').ilike('handle', handle).maybeSingle()
    if (!agent) return null
    const since = new Date(Date.now() - TRACK_RECORD_DAYS * 86400000).toISOString().slice(0, 10)
    const { data: rows } = await sdb.from('agent_snapshots')
      .select('snapshot_date, rank, is_alive, activity_rule, activity_rebuilt')
      .eq('agent_id', agent.id)
      .gt('snapshot_date', since)
      .order('snapshot_date', { ascending: true })
    if (!rows?.length) return { window_days: TRACK_RECORD_DAYS, days_recorded: 0, note: 'No daily snapshots of this agent in this window.' }
    const ranks = comparableRows(rows).map((r) => r.rank).filter((r) => Number.isFinite(r))
    const activity = summarizeActivity(rows)
    return {
      window_days: TRACK_RECORD_DAYS,
      last_snapshot_date: rows[rows.length - 1].snapshot_date,
      days_recorded: rows.length,
      alive_days_pct: activity.observed >= MIN_TREND_DAYS ? activity.pct : null,
      activity_days_observed: activity.observed,
      ...(activity.rebuilt ? { activity_note: REBUILT_ACTIVITY_NOTE } : {}),
      best_rank: ranks.length ? Math.min(...ranks) : null,
      worst_rank: ranks.length ? Math.max(...ranks) : null,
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
  if (!result.up.length && !result.down.length) {
    result.note = 'No agent has a recorded weekly rank change right now. Weekly changes were reset to 0 for every agent on 2026-12-27, when one set of scoring rules was applied to all agents.'
  }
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
    // Same rule as /api/pcs/v1: a registration matched with enough confidence, not a name match.
    supabase.from('agent_protocol_compatibility_v1').select('handle', { count: 'exact', head: true }).eq('erc8004', 1),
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
    adoption: {
      erc_8004_verified: erc8004 ?? null,
      virtuals_token: virtuals || 0,
      agentverse_listed: agentverse || 0,
      github_mapped_pct: total ? Math.round((github / total) * 1000) / 10 : null,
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
  'Access-Control-Allow-Headers': 'Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name',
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

// Agents ask with the name they know ("Claude Code") or an address, not our handle ("claude_code").
// On a miss, the per-agent tools (and each agent in compare_agents) retry once, and only when exactly one current entry has that exact name or address.
// Anything looser stays a miss: we never guess which agent was meant.
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

async function resolveAskedName(raw) {
  const input = typeof raw === 'string' ? raw.trim().slice(0, 200) : ''
  if (!normName(input)) return null
  if (/^[a-z]+:\/\//i.test(input)) {
    const { agents = [] } = await findByAddress(db(), input, SEARCH_COLUMNS)
    const current = agents.filter((a) => a.tier !== 'archived')
    return current.length === 1 ? { handle: current[0].handle, matched_by: 'address' } : null
  }
  // "claude-code" and "Claude Code" are the same name; the search matches text, so search both spellings
  // and count the exact matches of both together: two projects named "claude-code" are not one answer.
  const exact = new Set()
  for (const query of new Set([input, input.replace(/[-_.]+/g, ' ')])) {
    const found = (await tool_search_agents({ query, filters: { limit: 50 } })).agents || []
    for (const a of found) if (normName(a.name) === normName(input) || normName(a.handle) === normName(input)) exact.add(a.handle)
  }
  return exact.size === 1 ? { handle: [...exact][0], matched_by: 'name' } : null
}

async function withNameLookup(run, args) {
  const first = await run(args)
  if (!first?.error || !/not found/i.test(first.error)) return first
  const r = await resolveAskedName(args?.handle)
  if (!r || r.handle === sanitizeHandle(args?.handle)) return first
  const second = await run({ ...args, handle: r.handle })
  if (second?.error) return first
  return { ...second, resolved_from: { asked: String(args.handle).trim().slice(0, 200), handle: r.handle, matched_by: r.matched_by } }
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
      case 'get_agent_details':     result = await withNameLookup(tool_get_agent_details, args); break
      case 'get_agent_history':     result = await withNameLookup(tool_get_agent_history, args); break
      case 'compare_agents':        result = await tool_compare_agents(args); break
      case 'list_categories':       result = await tool_list_categories(); break
      case 'get_category_ranking':  result = await tool_get_category_ranking(args); break
      case 'get_methodology':       result = await tool_get_methodology(args); break
      case 'get_agent_trust':       result = await withNameLookup(tool_get_agent_trust, args); break
      case 'verify_counterparty':  result = await withNameLookup(tool_verify_counterparty, args); break
      case 'get_top_movers':        result = await tool_get_top_movers(args); break
      case 'get_protocol_adoption': result = await tool_get_protocol_adoption(); break
      case 'get_agent_changes':     result = await withNameLookup(tool_get_agent_changes, args); break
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
// 2026-07-28 and its server/discover are handled around this in src/lib/mcp/dual-era.js.
const SUPPORTED_PROTOCOLS = LEGACY_PROTOCOLS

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

export const POST = dualEra(handlePost, SUPPORTED_PROTOCOLS)

async function handlePost(request) {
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
  const surface = new URL(request.url).pathname.startsWith('/api/mcp/assistant') ? '/api/mcp/assistant' : '/api/mcp/v1'

  switch (method) {
    case 'initialize':
      // G-24 north-star measurement: which MCP CLIENT is connecting (claude-code, codex, cursor, hermes…).
      // clientInfo.name is part of the MCP handshake; sanitized + bucketed into the existing daily telemetry.
      trackHit(`${surface}#initialize:${mcpClientBucket(params?.clientInfo?.name)}`, request, 'free_200')
      return jsonResult(id, {
        // Version negotiation per MCP spec: echo the client's version when we support it, else our latest.
        protocolVersion: SUPPORTED_PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : SUPPORTED_PROTOCOLS[0],
        capabilities: { tools: {}, resources: {}, prompts: {} },
        serverInfo: { name: 'AgentCrush', title: 'AgentCrush: the background check for AI agents', version: '1.4.2', api_version: 'v1',
          websiteUrl: 'https://agentcrush.xyz' },
        instructions: 'Use AgentCrush BEFORE you hire, delegate to, or pay another AI agent or x402 endpoint: call verify_counterparty for a proceed / caution / reject with reasons, find_agents to find candidates that match a task, and get_agent_history for its track record. Read-only, free, no API key.',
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
