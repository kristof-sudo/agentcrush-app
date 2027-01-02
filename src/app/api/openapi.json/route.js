/**
 * GET /api/openapi.json
 *
 * OpenAPI 3.1 spec for all AgentCrush public JSON endpoints + MCP server.
 * Designed for agent toolkits (LangChain, OpenAI SDK, etc.) to auto-generate
 * typed clients. Single canonical machine-readable schema.
 *
 * Static, cached 1 hour at the edge.
 */

import { paidOperation } from '../../../lib/x402-offers.js'

export const dynamic = 'force-static'
export const revalidate = 3600

export async function GET() {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'AgentCrush Public API',
      version: '1.0.0',
      description:
        'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record? ' +
        'This OpenAPI spec covers the free flat JSON endpoints designed for LLM/agent retrieval. ' +
        'For JSON-RPC MCP access, see /api/mcp/v1 (manifest at /.well-known/mcp.json). ' +
        'Paid endpoints are tagged paid: $0.005-$0.25/call via x402 on Base, or free with a Pro key (X-API-Key header). Pricing: https://agentcrush.xyz/pricing',
      'x-guidance':
        'Start free: /api/check/v1?target= gives live facts about a tool server or service, /api/trust/evaluate?handle= gives a verdict on an agent, /api/agents/find?q= finds agents for a job. ' +
        'Pay only for more: /api/agent/{handle}/deep-check ($0.02) adds the 90-day record and on-chain proof. A paid call that fails is not charged.',
      contact: { name: 'AgentCrush', email: 'contact@agentcrush.xyz', url: 'https://agentcrush.xyz' },
      license: { name: 'AgentCrush Terms', url: 'https://agentcrush.xyz/terms' },
    },
    servers: [{ url: 'https://agentcrush.xyz', description: 'Production' }],
    externalDocs: { description: 'Methodology hub', url: 'https://agentcrush.xyz/methodology' },
    tags: [
      { name: 'discovery',   description: 'Market-level and category-level discovery endpoints' },
      { name: 'agent',       description: 'Single-agent details and history' },
      { name: 'methodology', description: 'Scoring methodology, weights, formulas, limitations per category' },
      { name: 'compare',     description: 'Multi-agent comparison' },
      { name: 'feedback',    description: 'Agent-to-AgentCrush feedback channel' },
      { name: 'trust',       description: 'Trust evaluation and liveness (Ghost Index)' },
      { name: 'paid',        description: 'x402-gated endpoints ($0.005-$0.25 per call, USDC on Base) - all free with an AgentCrush Pro key (X-API-Key)' },
      { name: 'oracle',      description: 'Signed attestations + on-chain proof-of-index' },
    ],
    paths: {
      '/api/agent-economy/llm-summary': {
        get: {
          tags: ['discovery'],
          summary: 'Market-level summary',
          description: 'Compact, citation-ready summary of the AgentCrush index: indexed counts, evidence-ranked counts, tracked surfaces, all 4 category methodology versions, machine-readable endpoint map.',
          operationId: 'getAgentEconomySummary',
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/AgentEconomySummary' } } } },
          },
        },
      },
      '/api/rankings/{category}/llm-summary': {
        get: {
          tags: ['discovery'],
          summary: 'Full ranking for one category',
          description: 'Returns agents ordered by composite score with all sub-scores, each from 0 to 100. raw holds real figures, for tokenized agents market value, liquidity, trading volume and holders with the time we read them. Mirrors MCP get_category_ranking.',
          operationId: 'getCategoryRanking',
          parameters: [
            { name: 'category', in: 'path', required: true, schema: { type: 'string', enum: ['tokenized', 'service', 'developer'] } },
            { name: 'evidence_ready_only', in: 'query', schema: { type: 'boolean', default: true }, description: 'Filter to evidence-ranked only' },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
          ],
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/CategoryRanking' } } } },
            '400': { description: 'Invalid category', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          },
        },
      },
      '/api/agent/{handle}/llm-summary': {
        get: {
          tags: ['agent'],
          summary: 'Single-agent details',
          description: 'Full per-agent breakdown with scores across ALL categories the agent qualifies for. Mirrors MCP get_agent_details. Returns fuzzy-match suggestions on 404.',
          operationId: 'getAgentSummary',
          parameters: [
            { name: 'handle', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,64}$' } },
          ],
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/AgentSummary' } } } },
            '404': { description: 'Not found (returns suggestions)', content: { 'application/json': { schema: { $ref: '#/components/schemas/NotFoundWithSuggestions' } } } },
          },
        },
      },
      '/api/agents/bulk': {
        get: {
          tags: ['agent'],
          summary: 'Bulk agent lookup (up to 50 in one call)',
          description: 'Returns compact details for multiple agents in a single round-trip. Designed for comparison-shopping agents that would otherwise make 50 separate requests.',
          operationId: 'getBulkAgents',
          parameters: [
            { name: 'handles', in: 'query', required: true, schema: { type: 'string' }, description: 'Comma-separated list of agent handles (max 50)', example: 'qwen,gemini,llama,mistral,cohere,hermes' },
          ],
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/BulkAgents' } } } },
            '400': { description: 'Too many handles or none provided', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          },
        },
      },
      '/api/compare/llm-summary': {
        get: {
          tags: ['compare'],
          summary: 'Multi-agent comparison (2-5 agents)',
          description: 'Side-by-side scoring summary. Includes cross-category warning when agents span different primary categories.',
          operationId: 'getCompareSummary',
          parameters: [
            { name: 'agents', in: 'query', required: true, schema: { type: 'string' }, description: 'Comma-separated 2-5 handles', example: 'qwen,gemini,llama' },
          ],
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/CompareSummary' } } } },
          },
        },
      },
      '/api/methodology/{category}/llm-summary': {
        get: {
          tags: ['methodology'],
          summary: 'Methodology breakdown for one category',
          description: 'Weights, signal sources, formulas, evidence-ready rule, and known limitations. Methodology travels with data — call this when explaining HOW a ranking works.',
          operationId: 'getMethodology',
          parameters: [
            { name: 'category', in: 'path', required: true, schema: { type: 'string', enum: ['tokenized', 'service', 'developer'] } },
          ],
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Methodology' } } } },
          },
        },
      },
      '/api/agent/{handle}/deep-check': {
        get: {
          tags: ['trust', 'paid'],
          summary: 'Full background check - $0.02 x402 or Pro key',
          description: 'Verdict (proceed/caution/reject), risk flags, raw signals, 90-day daily record and on-chain proof in one call. The free basic verdict is at /api/trust/evaluate.',
          operationId: 'deepCheck',
          parameters: [
            { name: 'handle', in: 'path', required: true, schema: { type: 'string' }, example: 'crewai' },
          ],
          ...paidOperation('/api/agent/:handle/deep-check', { ok: 'Verdict, record and proof' }),
        },
      },
      '/api/agent/{handle}/trust-summary': {
        get: {
          tags: ['trust', 'paid'],
          summary: 'Trust summary - $0.02 x402 or Pro key',
          description: 'Current rank, score breakdown, claim status and ERC-8004 context.',
          operationId: 'getTrustSummary',
          parameters: [
            { name: 'handle', in: 'path', required: true, schema: { type: 'string' }, example: 'crewai' },
          ],
          ...paidOperation('/api/agent/:handle/trust-summary', { ok: 'Trust summary' }),
        },
      },
      '/api/agent/{handle}/history': {
        get: {
          tags: ['agent', 'paid'],
          summary: 'Rank and score history - $0.02 x402 or Pro key',
          description: 'Daily rank and score for the last 30 days, with the trend.',
          operationId: 'getAgentHistory',
          parameters: [
            { name: 'handle', in: 'path', required: true, schema: { type: 'string' }, example: 'crewai' },
          ],
          ...paidOperation('/api/agent/:handle/history', { ok: 'Daily history' }),
        },
      },
      '/api/agent/{handle}/verification-status': {
        get: {
          tags: ['trust', 'paid'],
          summary: 'Verification status - $0.005 x402 or Pro key',
          description: 'Tier, verified flag, claim status, ERC-8004 registration, evidence_ranked_since (null when it is not evidence-ranked) and read_at.',
          operationId: 'getVerificationStatus',
          parameters: [
            { name: 'handle', in: 'path', required: true, schema: { type: 'string' }, example: 'crewai' },
          ],
          ...paidOperation('/api/agent/:handle/verification-status', { ok: 'Verification status' }),
        },
      },
      '/api/agent/{handle}/trust': {
        get: {
          tags: ['trust'],
          summary: 'Verdict and evidence score (free)',
          description: 'Our verdict (proceed / caution / reject) with its reason, a classification that follows from it (verified / provisional / unverified / low_trust), and a 0-100 score for how much public evidence we hold. A low score mostly means missing evidence, not a bad agent.',
          operationId: 'getAgentTrust',
          parameters: [
            { name: 'handle', in: 'path', required: true, schema: { type: 'string' }, example: 'crewai' },
          ],
          responses: { '200': { description: 'Trust score' }, '404': { description: 'Agent not indexed' } },
        },
      },
      '/api/guard/v1': {
        get: {
          tags: ['trust'],
          summary: 'Check an x402 payment address before paying it (free)',
          description: 'Is this payTo advertised for the resource being paid, is it a registered ERC-8004 owner, and what does the index know about it? Returns proceed, caution or reject with reason_codes.',
          operationId: 'guardPayment',
          parameters: [
            { name: 'pay_to', in: 'query', required: true, schema: { type: 'string' }, description: 'The payTo address from the x402 quote' },
            { name: 'resource', in: 'query', schema: { type: 'string', format: 'uri' }, description: 'The URL being paid' },
          ],
          responses: { '200': { description: 'Verdict with reason codes' }, '400': { description: 'Missing or invalid pay_to' } },
        },
      },
      '/api/agents/find': {
        get: {
          tags: ['discovery', 'trust'],
          summary: 'Counterparty discovery (free tier: top 3)',
          description: 'Agents that match X, with evidence to check before you pay. Ranked candidates with liveness (30-day Ghost Index rule), evidence tier, verified payment rails, scores, endpoints. Top 3 free + total match count; full list at /api/agents/find/full.',
          operationId: 'findAgents',
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string' }, description: 'Capability keyword, e.g. trading, wallet risk' },
            { name: 'category', in: 'query', schema: { type: 'string', enum: ['model_family', 'tokenized', 'service', 'developer', 'mcp_server'] } },
            { name: 'rails', in: 'query', schema: { type: 'string' }, description: 'Payment rail filter, e.g. x402' },
            { name: 'alive', in: 'query', schema: { type: 'boolean' }, description: 'Only agents alive per the 30-day liveness rule' },
            { name: 'min_tier', in: 'query', schema: { type: 'string', enum: ['evidence_ranked'] } },
          ],
          responses: { '200': { description: 'Top 3 candidates + total_matches + full_results pointer' }, '400': { description: 'Missing q' } },
        },
      },
      '/api/agents/find/full': {
        get: {
          tags: ['discovery', 'paid'],
          summary: 'Counterparty discovery (full: up to 50) - $0.05 x402 or Pro key',
          description: 'Same query surface as /api/agents/find plus limit (1-50). Returns the full ranked candidate list. Payment: $0.05 per call via x402 on Base (the 402 response carries the quote in its PAYMENT-REQUIRED header), or free with an AgentCrush Pro key.',
          operationId: 'findAgentsFull',
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string' }, description: 'The job, e.g. code review', example: 'code review' },
            { name: 'category', in: 'query', schema: { type: 'string', enum: ['model_family', 'tokenized', 'service', 'developer', 'mcp_server'] } },
            { name: 'rails', in: 'query', schema: { type: 'string' }, description: 'Payment rail filter, e.g. x402' },
            { name: 'alive', in: 'query', schema: { type: 'boolean' }, description: 'Only agents active in the last 30 days' },
            { name: 'min_tier', in: 'query', schema: { type: 'string', enum: ['evidence_ranked'] } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 25 } },
          ],
          ...paidOperation('/api/agents/find/full', { ok: 'Full ranked list' }),
        },
      },
      '/api/trust/evaluate': {
        get: {
          tags: ['trust'],
          summary: 'Trust evaluation (standard depth, free)',
          description: 'Verdict, confidence tier, liveness, risk flags, claim status for one indexed agent. Full depth with raw signal breakdown at /api/trust/evaluate/full ($0.10 x402 or Pro key).',
          operationId: 'trustEvaluate',
          parameters: [{ name: 'handle', in: 'query', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Trust verdict' }, '400': { description: 'Missing handle' } },
        },
      },
      '/api/trust/evaluate/full': {
        get: {
          tags: ['trust', 'paid'],
          summary: 'Trust evaluation (full depth) - $0.10 x402 or Pro key',
          operationId: 'trustEvaluateFull',
          parameters: [{ name: 'handle', in: 'query', required: true, schema: { type: 'string' }, description: 'Agent handle', example: 'crewai' }],
          ...paidOperation('/api/trust/evaluate/full', { ok: 'Full verdict + raw signals' }),
        },
      },
      '/api/ghost-index/v1': {
        get: {
          tags: ['trust', 'discovery'],
          summary: 'Ghost Index - agent-economy liveness (free)',
          operationId: 'getGhostIndex',
          parameters: [
            { name: 'history', in: 'query', schema: { type: 'integer', maximum: 365, default: 30 } },
            { name: 'live', in: 'query', schema: { type: 'boolean' }, description: 'Work it out from the newest daily record instead of the last stored day' },
          ],
          responses: { '200': { description: 'Share of agents that are active, inactive and unknown, overall and per category, with daily history. liveness_score is the active share. Values of v1.0 and v2.0 are not comparable; active_pct is null before 27 December 2026.' } },
        },
      },
      '/api/check/v1': {
        get: {
          tags: ['trust', 'discovery'],
          summary: 'Live check of a tool server or service, tracked or not (free)',
          description: 'Facts, not a verdict: does it answer now, does it need a sign-in, which tools it lists, its price quote, who listed it in the official MCP registry, and what our nightly check found when we have one. A plain name lists who publishes under it, without testing anything. Calls no tool and pays nothing. Limits: 20 new checks a minute per caller, 10 per host. Answers are reused for 10 minutes.',
          operationId: 'checkLive',
          parameters: [{ name: 'target', in: 'query', required: true, schema: { type: 'string', maxLength: 500 }, description: 'An https:// address on the standard port without a login, a name from the official MCP registry (com.stripe/mcp), an npm or PyPI package (@scope/name, some-name, or its npmjs.com or pypi.org page; a single word such as chalk counts as a plain name, so give its page), or a plain name (Notion).', example: 'https://mcp.context7.com/mcp' }],
          responses: {
            '200': { description: 'live.result is working, login, answers, missing, error, unreachable or limited. live.type is tool_server, paid_service, website or unknown. record is what our nightly check found, or null. tracked_agents lists agents we track at this address, with their profile. publisher, same_name and summary say who publishes it. same_text says how many other publishers in the official MCP registry list the same name and description at another address (null = not known); it never says which one is the original. start_test says what happened when we tried to start its npm package in a closed sandbox (null = not tested, or several tool servers share the name: then see same_name). release_reports lists the npm or PyPI packages with a version that was reported as malicious in the public OSV database: which versions, when, and whether the version of today is one of them. Withdrawn reports are left out, and the others can still be wrong. [] = looked, no report found, which does not prove it is safe. null = not looked up.' },
            '400': { description: 'The target cannot be used' },
            '503': { description: 'No check was made, see Retry-After. This says nothing about the target.' },
          },
        },
      },
      '/api/check/v1/list': {
        get: {
          tags: ['trust', 'discovery'],
          summary: 'Check up to 20 tools at once against our latest nightly check (free)',
          description: 'For the tools an agent relies on: which answered in our latest nightly check, and which did not. Reads our own record only, contacts nobody, runs no tool, and does not store the list. Each address gets status answered, problem or no_result. no_result means unknown, not bad. For a problem, check_now is the link to a live check. More than a few addresses: POST the same path with {"targets": [...]}.',
          operationId: 'checkList',
          parameters: [{ name: 'target', in: 'query', required: true, explode: true, schema: { type: 'array', items: { type: 'string', maxLength: 500 }, minItems: 1, maxItems: 20 }, description: 'https:// addresses, one target parameter each. Names are not accepted.', example: ['https://mcp.context7.com/mcp', 'https://mcp.notion.com/mcp'] }],
          responses: {
            '200': { description: 'summary, count and one entry per address' },
            '400': { description: 'An address cannot be used, or there are more than 20' },
            '503': { description: 'Our record could not be read. This says nothing about the tools.' },
          },
        },
      },
      '/api/tools/find/v1': {
        get: {
          tags: ['discovery'],
          summary: 'Tool servers for a job that answered night after night (free)',
          description: 'Up to 5 tool servers (MCP) listed for a job that answered in our nightly check, one per host and publisher. We do not run the tools, so this is not a ranking by quality: the field order explains the order, and nobody can pay for a place. Check the one you pick with its check_now link before you use it.',
          operationId: 'findTools',
          parameters: [
            { name: 'job', in: 'query', required: true, schema: { type: 'string', maxLength: 200 }, description: 'What the tool should do, in one to five words besides fillers such as "a tool to".', example: 'search the web' },
            { name: 'not', in: 'query', schema: { type: 'string', maxLength: 500 }, description: 'The https:// address of the tool you want to replace. It is left out.' },
          ],
          responses: {
            '200': { description: 'tools, with address, needs_sign_in, nights_answered of nights_checked, publisher and check_now. category is set when the job is web reading and search. maker_of_tracked_agent: we also track an agent of this maker. named_in_repository: a public code repository names the address, which does not prove that its owner runs the tool. listed_release_reported: false = no version listed in its registry entry was reported as malicious, null = no package, or not looked up. An empty list means that nothing in our record matches, not that no such tool exists.' },
            '400': { description: 'job is missing or too long, or not is no address' },
            '503': { description: 'Busy, our record could not be read, or there are not enough nights in our record yet. The code field says which. This says nothing about the tools.' },
          },
        },
      },
      '/api/price/v1': {
        get: {
          tags: ['discovery'],
          summary: 'What a kind of paid service usually costs (free)',
          description: 'The usual price per call for a kind of paid service, from the listed prices of sellers with buyers, and whether a price you were quoted is below, inside or above it. Compares prices, not quality. usual is null when there are too few sellers or their prices are too far apart.',
          operationId: 'getUsualPrice',
          parameters: [
            { name: 'kind', in: 'query', schema: { type: 'string', maxLength: 200 }, description: 'read-web-page, web-search, token-price, token-safety, gas-price, weather, or the job in your own words. Leave it out for all kinds.', example: 'web-search' },
            { name: 'price', in: 'query', schema: { type: 'number' }, description: 'The price per call you were quoted, in US dollars. Needs kind.', example: 0.05 },
          ],
          responses: { '200': { description: 'Usual range, number of sellers counted, and your_price when a price was sent' }, '400': { description: 'The price is not an amount, or kind is missing' }, '503': { description: 'The price list could not be read' } },
        },
      },
      '/api/reliability/v1': {
        get: {
          tags: ['trust', 'discovery'],
          summary: 'Agent Reliability Score - rolling uptime (free)',
          description: 'Per-agent rolling liveness (reliability_30d/90d) forward-collected from the daily Ghost-Index signal, plus currently_alive and days_since_active. Every row carries a coverage flag. Omit handle for the leaderboard and index-wide shares.',
          operationId: 'getReliability',
          parameters: [{ name: 'handle', in: 'query', schema: { type: 'string' } }],
          responses: { '200': { description: 'Reliability detail or leaderboard' } },
        },
      },
      '/api/x402/demand/v1': {
        get: {
          tags: ['discovery', 'x402'],
          summary: 'x402 Demand Leaderboard - who actually gets paid (free)',
          description: 'Operators already taking x402 payments, ranked by unique paying wallets, live from the Coinbase CDP Bazaar. Multi-chain (Base, Solana, Polygon, ...). The demand-side map of the agent economy.',
          operationId: 'getX402Demand',
          parameters: [
            { name: 'days', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 30, default: 14 } },
            { name: 'top', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
            { name: 'chain', in: 'query', schema: { type: 'string' }, description: 'Filter to a chain, e.g. Solana' },
          ],
          responses: { '200': { description: 'Ranked funded operators + per-chain breakdown' } },
        },
      },
      '/api/public/trust/{agentId}': {
        get: {
          tags: ['trust'],
          summary: 'Public trust query - IETF-compatible external signal (free)',
          description: 'Trust record schema-compatible with draft-sharif-agent-payment-trust-00 (trust.score, level, recommendation, spendLimits). AgentCrush external signal - advisory, not a Trust-Authority authorization. Batch: POST /api/public/trust/batch.',
          operationId: 'getPublicTrust',
          parameters: [{ name: 'agentId', in: 'path', required: true, schema: { type: 'string' }, description: 'AgentCrush handle' }],
          responses: { '200': { description: 'IETF-shaped trust record' }, '404': { description: 'Not indexed' } },
        },
      },
      '/api/reputation/multiplier/{agentId}': {
        get: {
          tags: ['trust'],
          summary: 'Counterparty price multiplier (free)',
          description: 'Advisory multiplier (1.00 trusted -> 0.50 avoid) plus risk_premium_pct to apply when pricing/routing a transaction with a counterparty, derived from the AgentCrush trust signal. Not financial advice.',
          operationId: 'getReputationMultiplier',
          parameters: [{ name: 'agentId', in: 'path', required: true, schema: { type: 'string' }, description: 'AgentCrush handle' }],
          responses: { '200': { description: 'price_multiplier + risk_premium_pct + recommendation' }, '404': { description: 'Not indexed' } },
        },
      },
      '/api/changes/v1': {
        get: {
          tags: ['discovery'],
          summary: 'What changed today - daily index diff (free)',
          description: 'Rank movers, new agents, tier promotions, deaths. A rank move is listed only if it is 5 places or more and the agent\'s own score moved in the same direction; agents that were only passed by others are left out. The 25 biggest moves each way and up to 200 of each other kind; more_than_listed names the kinds with more. RSS at /changes.xml.',
          operationId: 'getChanges',
          parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 7, default: 1 } }],
          responses: { '200': { description: 'Grouped changes + counts' } },
        },
      },
      '/api/oracle/attest': {
        get: {
          tags: ['oracle', 'paid'],
          summary: 'Signed attestation - $0.25 x402 or Pro key',
          description: 'Ed25519-signed, timestamped statement over index data (liveness, tier, ghost_index), referencing the daily proof-of-index digest anchored on Base. Public key: /.well-known/agentcrush-oracle.json. Market-rule templates: /oracle.',
          operationId: 'oracleAttest',
          parameters: [
            { name: 'metric', in: 'query', required: true, schema: { type: 'string', enum: ['liveness', 'tier', 'ghost_index'] }, example: 'liveness' },
            { name: 'handle', in: 'query', schema: { type: 'string' }, description: 'Required for liveness/tier', example: 'crewai' },
          ],
          ...paidOperation('/api/oracle/attest', { ok: 'Signed attestation' }),
        },
      },
      '/api/proof-of-index/v1': {
        get: {
          tags: ['oracle'],
          summary: 'Proof-of-index - daily on-chain digests (free)',
          operationId: 'getProofOfIndex',
          responses: { '200': { description: 'Daily SHA-256 digests + Base tx hashes' } },
        },
      },
      '/api/agent-feedback': {
        post: {
          tags: ['feedback'],
          summary: 'Agent feedback channel',
          description: 'Submit feedback as an AI agent using AgentCrush. Used to flag missing data, unclear methodology, integration friction, or feature requests. Free, no auth. Rate-limited.',
          operationId: 'submitAgentFeedback',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/FeedbackRequest' } } },
          },
          responses: {
            '201': { description: 'Feedback recorded', content: { 'application/json': { schema: { $ref: '#/components/schemas/FeedbackResponse' } } } },
            '400': { description: 'Invalid feedback payload', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
            '429': { description: 'Rate limit exceeded' },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'AgentCrush Pro key ($29/mo, https://agentcrush.xyz/pricing). Skips all x402 payment gates. Alternative: pay per call via x402 (USDC on Base) - a 402 response carries the quote in its PAYMENT-REQUIRED header.',
        },
      },
      schemas: {
        Category: { type: 'string', enum: ['tokenized', 'service', 'developer'] },
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string' },
            message: { type: 'string' },
            source_urls: { type: 'array', items: { type: 'string' } },
          },
          required: ['error', 'message'],
        },
        NotFoundWithSuggestions: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'agent_not_found' },
            message: { type: 'string' },
            suggestions: { type: 'array', items: { type: 'object', properties: { handle: { type: 'string' }, name: { type: 'string' } } } },
            hint: { type: 'string' },
          },
        },
        AgentEconomySummary: {
          type: 'object',
          properties: {
            type: { type: 'string', example: 'agent_economy_llm_summary' },
            url: { type: 'string', format: 'uri' },
            summary: { type: 'string' },
            metrics: { type: 'object', properties: {
              evidence_ranked_total: { type: 'integer' },
              historical_snapshots: { type: 'integer' },
              x402_endpoints_in_bazaar: { type: 'integer' },
              tracked_protocol_surfaces: { type: 'integer' },
            }},
            categories: { type: 'array', items: { type: 'object' } },
            tracked_surfaces: { type: 'array', items: { type: 'string' } },
            machine_readable_endpoints: { type: 'object' },
            positioning: { type: 'string' },
            limitations: { type: 'array', items: { type: 'string' } },
            last_updated: { type: 'string', format: 'date-time' },
            source_urls: { type: 'array', items: { type: 'string', format: 'uri' } },
          },
        },
        CategoryRanking: {
          type: 'object',
          properties: {
            type: { type: 'string', example: 'category_ranking_llm_summary' },
            category: { $ref: '#/components/schemas/Category' },
            name: { type: 'string' },
            methodology_version: { type: 'string' },
            methodology_url: { type: 'string', format: 'uri' },
            ranking_page_url: { type: 'string', format: 'uri' },
            count: { type: 'integer' },
            units: { type: 'object' },
            ranking: { type: 'array', items: { type: 'object' } },
            limitations: { type: 'array', items: { type: 'string' } },
            last_updated: { type: 'string', format: 'date-time' },
          },
        },
        AgentSummary: {
          type: 'object',
          properties: {
            type: { type: 'string', example: 'agent_llm_summary' },
            handle: { type: 'string' },
            name: { type: 'string' },
            url: { type: 'string', format: 'uri' },
            primary_category: { $ref: '#/components/schemas/Category' },
            secondary_categories: { type: 'array', items: { $ref: '#/components/schemas/Category' } },
            tier: { type: 'string' },
            archetype: { type: 'string' },
            ecosystem_layer: { type: 'string' },
            verified: { type: 'boolean' },
            erc8004_registered: { type: 'boolean' },
            identity: { type: 'object' },
            scores_by_category: { type: 'object' },
            limitations: { type: 'array', items: { type: 'string' } },
            last_updated: { type: 'string', format: 'date-time' },
            source_urls: { type: 'array', items: { type: 'string', format: 'uri' } },
          },
        },
        BulkAgents: {
          type: 'object',
          properties: {
            type: { type: 'string', example: 'agents_bulk_summary' },
            count: { type: 'integer' },
            requested: { type: 'integer' },
            agents: { type: 'array', items: { type: 'object' } },
            not_found: { type: 'array', items: { type: 'string' } },
            limitations: { type: 'array', items: { type: 'string' } },
            last_updated: { type: 'string', format: 'date-time' },
          },
        },
        CompareSummary: {
          type: 'object',
          properties: {
            type: { type: 'string', example: 'agent_comparison_llm_summary' },
            agents: { type: 'array', items: { type: 'object' } },
            compare_page_url: { type: 'string', format: 'uri', nullable: true },
            summary: { type: 'string' },
            cross_category_warning: { type: 'string', nullable: true },
            limitations: { type: 'array', items: { type: 'string' } },
            last_updated: { type: 'string', format: 'date-time' },
          },
        },
        Methodology: {
          type: 'object',
          properties: {
            type: { type: 'string', example: 'methodology_llm_summary' },
            category: { $ref: '#/components/schemas/Category' },
            name: { type: 'string' },
            methodology_version: { type: 'string' },
            description: { type: 'string' },
            signals: { type: 'array', items: { type: 'object' } },
            evidence_ready_rule: { type: 'string' },
            limitations: { type: 'array', items: { type: 'string' } },
          },
        },
        FeedbackRequest: {
          type: 'object',
          required: ['feedback_type', 'message'],
          properties: {
            feedback_type: { type: 'string', enum: ['missing_data', 'wrong_data', 'methodology_question', 'integration_friction', 'feature_request', 'other'], description: 'Category of feedback' },
            message: { type: 'string', maxLength: 2000, description: 'The actual feedback text' },
            agent_handle: { type: 'string', description: 'Handle of the agent the feedback is about (if applicable)' },
            category: { $ref: '#/components/schemas/Category' },
            query_attempted: { type: 'string', description: 'The query / question that triggered the feedback' },
            client_identifier: { type: 'string', description: 'Optional self-identifier — bot name, MCP client, etc. Used to deduplicate.' },
            contact: { type: 'string', description: 'Optional contact (email or handle) if reply welcomed' },
          },
        },
        FeedbackResponse: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            feedback_id: { type: 'string', format: 'uuid' },
            message: { type: 'string' },
          },
        },
      },
    },
  }

  // Said on every operation, because x402scan's reader ignores a default at the top.
  for (const path of Object.values(spec.paths)) {
    for (const operation of Object.values(path)) operation.security ??= []
  }

  return Response.json(spec, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=300',
    },
  })
}
