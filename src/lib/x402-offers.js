/**
 * The paid offers: what each one costs, what to send and what comes back.
 *
 * One table for every place that states them: the price answer (x402Gate.js), the list at
 * /.well-known/x402 and the API description at /openapi.json. Services that recommend tools to
 * AI agents read all three and drop a seller whose places disagree.
 */
import { declareDiscoveryExtension } from '@x402/extensions/bazaar'

// The whole offer travels in one response header, and nginx refuses more than 4 KB of headers with a 502.
// `npm run test:offers` keeps every offer small enough.
// Example answers below never name a real agent: a buyer would read the made-up values as facts about it.
export const PAY_TO = '0x58e632Fa698383820FFC22156352C9836790E2c0'

export const OFFERS = {
  '/api/oracle/attest': {
    accepts: [
      {
        scheme: 'exact',
        price: '$0.25',
        network: 'eip155:8453',
        payTo: PAY_TO,
      },
    ],
    description:
      'Signed Ed25519 attestation over AgentCrush index data: agent liveness, agent tier, or the daily Ghost Index value. Canonical-JSON statement with timestamp, methodology link, and on-chain proof-of-index reference. Built for prediction-market resolution, counterparty checks, and SLA monitors. Public key at /.well-known/agentcrush-oracle.json.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'oracle', 'attestation', 'resolution', 'trust', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          input: { metric: 'liveness', handle: 'crewai' },
          inputSchema: {
            properties: {
              metric: { type: 'string', description: 'One of: liveness, tier, ghost_index' },
              handle: { type: 'string', description: 'Agent handle (required for liveness/tier)' },
            },
            required: ['metric'],
          },
          output: {
            example: {
              statement: {
                type: 'agentcrush.attestation.v1',
                issuer: 'https://agentcrush.xyz',
                metric: 'liveness',
                subject: 'example-agent',
                value: { liveness: 'alive', last_activity: '2026-06-09T18:00:00Z', window_days: 30 },
                observed_at: '2026-06-10T12:00:00Z',
                valid_for_hours: 24,
                methodology_url: 'https://agentcrush.xyz/methodology',
              },
              signed: true,
              signature_ed25519_b64: 'q1w2e3…',
              public_key_spki_b64: 'MCowBQYDK2VwAyEA…',
            },
          },
        }).bazaar,
      },
    },
  },

  '/api/agent/:handle/deep-check': {
    accepts: [
      {
        scheme: 'exact',
        price: '$0.02',
        network: 'eip155:8453',
        payTo: PAY_TO,
      },
    ],
    description:
      'AgentCrush deep check: the background check for an AI agent before you hire or pay it. Verdict (proceed/caution/reject), risk flags, raw signals, 90-day daily record (active days, rank range, score trend) and on-chain proof (latest day anchored on Base, inclusion flag). Free basic verdict at /api/trust/evaluate.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'background-check', 'trust', 'verification', 'due-diligence', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          pathParams: { handle: 'crewai' },
          pathParamsSchema: {
            properties: { handle: { type: 'string', description: 'Agent handle slug (e.g. "crewai")' } },
            required: ['handle'],
          },
          output: {
            example: {
              product: 'AgentCrush deep check',
              handle: 'example-agent',
              verdict: 'proceed',
              record: { window_days: 90, days_recorded: 90, active_days: 88, best_rank: 3, worst_rank: 7, score_trend: 'flat' },
              proof: { anchored_day: '2026-12-10', agent_included: true, chain: 'base', tx_url: 'https://basescan.org/tx/0x…' },
            },
          },
        }).bazaar,
      },
    },
  },

  '/api/agent/:handle/trust-summary': {
    accepts: [
      {
        scheme: 'exact',
        price: '$0.02',
        network: 'eip155:8453',
        payTo: PAY_TO,
      },
    ],
    description:
      'Current trust state, rank, and multi-signal score for an AI agent on AgentCrush. Updated every 4 hours.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'trust', 'verification', 'analytics', 'identity', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          pathParams: { handle: 'autogpt' },
          pathParamsSchema: {
            properties: { handle: { type: 'string', description: 'Agent handle slug (e.g. "autogpt", "devin", "cursor")' } },
            required: ['handle'],
          },
          output: {
            example: {
              handle: 'example-agent',
              name: 'Example Agent',
              rank: 1,
              score: { total: 142, weekly_delta: 3 },
              archetype: 'orchestration',
              claim_status: 'unclaimed',
              verified: false,
              tier: 'evidence_ranked',
              erc8004: {
                registered: true,
                chain_id: 'eip155:8453',
                chain_name: 'base',
                token_id: '42',
                x402_supported: true,
                match_confidence: 0.95,
                source: '8004scan',
              },
              last_updated: '2026-04-26T12:00:00Z',
              source: 'https://agentcrush.xyz/agent/example-agent',
            },
          },
        }).bazaar,
      },
    },
  },

  '/api/agent/:handle/history': {
    accepts: [
      {
        scheme: 'exact',
        price: '$0.02',
        network: 'eip155:8453',
        payTo: PAY_TO,
      },
    ],
    description:
      'Rank and score history for an AI agent on AgentCrush: one row per recorded day of the last 30 days, and the trend once 7 days can be compared.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'trust', 'verification', 'analytics', 'identity', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          pathParams: { handle: 'autogpt' },
          pathParamsSchema: {
            properties: { handle: { type: 'string', description: 'Agent handle slug (e.g. "autogpt", "devin", "cursor")' } },
            required: ['handle'],
          },
          output: {
            example: {
              handle: 'example-agent',
              name: 'Example Agent',
              tier: 'evidence_ranked',
              window_days: 30,
              history: [{ date: '2027-02-28', rank: 120, score_total: 138 }],
              summary: {
                days_recorded: 30,
                compared_from: '2027-01-30',
                rank_start: 122,
                rank_current: 120,
                score_start: 128,
                score_current: 138,
                trend: 'rising',
              },
              source: 'https://agentcrush.xyz/agent/example-agent',
            },
          },
        }).bazaar,
      },
    },
  },

  '/api/trust/evaluate/full': {
    accepts: [
      {
        scheme: 'exact',
        price: '$0.10',
        network: 'eip155:8453',
        payTo: PAY_TO,
      },
    ],
    description:
      'Full-depth trust evaluation for an AI agent on AgentCrush: verdict, confidence tier, risk flags, liveness, plus raw signal breakdown (GitHub stars/forks, follower count, visibility and reputation scores, weekly delta). Standard-depth evaluation is free at /api/trust/evaluate.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'trust', 'verification', 'analytics', 'risk', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          input: { handle: 'autogpt' },
          inputSchema: {
            properties: { handle: { type: 'string', description: 'Agent handle slug (e.g. "autogpt", "devin", "cursor")' } },
            required: ['handle'],
          },
          output: {
            example: {
              handle: 'example-agent',
              display_name: 'Example Agent',
              indexed: true,
              verdict: 'proceed',
              confidence_tier: 'high',
              liveness: 'alive',
              risk_flags: [],
              claim_status: 'unclaimed',
              tier: 'evidence_ranked',
              payment_rails: [{ rail: 'x402', status: 'verified', evidence_tier: 'verified_api' }],
              score: 142,
              rank: 1,
              raw_signals: {
                github_stars: 38000,
                github_forks: 4900,
                follower_count: 12000,
                weekly_delta: 3,
                last_snapshot: '2026-06-09',
              },
              methodology_url: 'https://agentcrush.xyz/methodology',
            },
          },
        }).bazaar,
      },
    },
  },

  '/api/agents/find/full': {
    accepts: [
      {
        scheme: 'exact',
        price: '$0.05',
        network: 'eip155:8453',
        payTo: PAY_TO,
      },
    ],
    description:
      'Agent search: a ranked shortlist of up to 50 AI agents for a job, each with activity, evidence tier, payment rails and scores. Top 3 free at /api/agents/find.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'discovery', 'counterparty', 'trust', 'x402', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          input: { q: 'wallet risk scoring', rails: 'x402', alive: 'true' },
          inputSchema: {
            properties: {
              q: { type: 'string', description: 'The job, e.g. "code review"' },
              category: { type: 'string', description: 'developer | tokenized | service | model_family | mcp_server' },
              rails: { type: 'string', description: 'Payment rail, e.g. "x402"' },
              alive: { type: 'string', description: '"true" = active in the last 30 days' },
              min_tier: { type: 'string', description: '"evidence_ranked" = only agents with evidence' },
              limit: { type: 'string', description: '1-50, default 25' },
            },
            required: ['q'],
          },
          output: {
            example: {
              query: 'wallet risk scoring',
              total_matches: 7,
              tier: 'full',
              candidates: [
                {
                  rank: 1,
                  handle: 'example-agent',
                  name: 'Example Agent',
                  tier: 'evidence_ranked',
                  verified: false,
                  liveness: 'alive',
                  payment_rails: [{ rail: 'x402', status: 'verified', evidence_tier: 'verified_api' }],
                  scores: { github_stars: 1200, weekly_delta: 3 },
                },
              ],
            },
          },
        }).bazaar,
      },
    },
  },

  '/api/agent/:handle/verification-status': {
    accepts: [
      {
        scheme: 'exact',
        price: '$0.005',
        network: 'eip155:8453',
        payTo: PAY_TO,
      },
    ],
    description:
      'Verification and tier status for an AI agent on AgentCrush. Returns tier, verified flag, claim status, ERC-8004 registration, the date it became evidence-ranked, and when we read it.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'trust', 'verification', 'identity', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          pathParams: { handle: 'autogpt' },
          pathParamsSchema: {
            properties: { handle: { type: 'string', description: 'Agent handle slug (e.g. "autogpt", "devin", "cursor")' } },
            required: ['handle'],
          },
          output: {
            example: {
              handle: 'example-agent',
              name: 'Example Agent',
              tier: 'evidence_ranked',
              verified: false,
              claim_status: 'unclaimed',
              erc8004_registered: true,
              evidence_ranked_since: '2026-04-01T00:00:00Z',
              read_at: '2026-12-27T12:00:00Z',
              source: 'agentcrush',
            },
          },
        }).bazaar,
      },
    },
  },
}

const ORIGIN = 'https://agentcrush.xyz'
const NETWORK = 'eip155:8453'
// USDC on Base. `extra` is what a buyer's wallet needs to sign the payment.
export const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const USDC_EXTRA = { name: 'USD Coin', version: '2' }
const PAY_WITHIN_SECONDS = 300

/** "/api/agent/:handle/history" as the API description writes it: "/api/agent/{handle}/history". */
export const templatePath = (path) => path.replace(/:(\w+)/g, '{$1}')

/** The inputs of an offer: where they go, their descriptions and an example of each. */
export function inputsOf(path) {
  const { info, schema } = OFFERS[path].extensions.bazaar
  const group = path.includes(':') ? 'pathParams' : 'queryParams'
  const { properties, required = [] } = schema.properties.input.properties[group]
  return { in: group === 'pathParams' ? 'path' : 'query', properties, required, example: info.input[group] }
}

/** The entries of /.well-known/x402. */
export function manifestResources() {
  return Object.entries(OFFERS).map(([path, offer]) => {
    const { in: place, properties, required, example } = inputsOf(path)
    const [{ scheme, price, payTo }] = offer.accepts
    return {
      url: ORIGIN + templatePath(path),
      method: 'GET',
      description: offer.description,
      mimeType: offer.mimeType,
      accepts: [{
        scheme,
        price,
        amount: String(Math.round(Number(price.slice(1)) * 1e6)), // USDC has 6 decimals
        asset: USDC_BASE,
        network: NETWORK,
        payTo,
        maxTimeoutSeconds: PAY_WITHIN_SECONDS,
        extra: USDC_EXTRA,
      }],
      input: { in: place, schema: { type: 'object', properties, required }, example },
      output: { example: offer.extensions.bazaar.info.output.example },
    }
  })
}

// Any value may be missing in a real answer, so nothing is required and every plain value may be null.
function schemaOf(value) {
  if (Array.isArray(value)) return { type: 'array', items: value.length ? schemaOf(value[0]) : {} }
  if (value && typeof value === 'object') {
    return { type: 'object', properties: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, schemaOf(v)])) }
  }
  return { type: [typeof value, 'null'] }
}

/** What the API description says about paying for an offer and about its answers. */
export function paidOperation(path, { ok }) {
  const offer = OFFERS[path]
  const { example } = offer.extensions.bazaar.info.output
  return {
    // Empty, because paying needs no key. With the Pro key named here, x402scan reads "key and payment".
    security: [],
    'x-payment-info': {
      price: { mode: 'fixed', currency: 'USD', amount: offer.accepts[0].price.slice(1) },
      protocols: [{ x402: {} }],
    },
    responses: {
      200: { description: ok, content: { 'application/json': { schema: schemaOf(example), example } } },
      402: { description: 'Payment Required. The x402 quote is in the PAYMENT-REQUIRED header (base64 JSON). You are charged only when the call succeeds.' },
      ...(path === '/api/agents/find/full' || path === '/api/oracle/attest' || path === '/api/trust/evaluate/full' ? { 400: { description: 'An input is missing or wrong (not charged)' } } : {}),
      ...(path === '/api/agents/find/full' ? {} : { 404: { description: 'Agent not indexed (not charged)' } }),
    },
  }
}
