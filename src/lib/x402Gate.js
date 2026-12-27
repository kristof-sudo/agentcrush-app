/**
 * x402 payment gate for the premium endpoints.
 *
 * The gate wraps each route handler instead of running in src/proxy.js. A proxy
 * cannot see the route's response, so it settled the payment BEFORE the handler
 * ran and buyers paid for 404s and 400s. Here the handler runs first and the
 * payment settles only when its status is below 400.
 */
import { withX402FromHTTPServer, x402HTTPResourceServer, x402ResourceServer } from '@x402/next'
import { HTTPFacilitatorClient } from '@x402/core/server'
import { ExactEvmScheme } from '@x402/evm/exact/server'
import { facilitator } from '@coinbase/x402'
import { bazaarResourceServerExtension, declareDiscoveryExtension } from '@x402/extensions/bazaar'
import { extractApiKey, validateApiKey } from './apiKeys'
import { trackHit, trackKeyUsage } from './telemetry'
import { receiptLine } from './x402Receipt'

// CDP facilitator reads CDP_API_KEY_ID and CDP_API_KEY_SECRET from env vars.
const cdpClient = new HTTPFacilitatorClient(facilitator)
const resourceServer = new x402ResourceServer(cdpClient)
resourceServer.register('eip155:8453', new ExactEvmScheme())
resourceServer.registerExtension(bazaarResourceServerExtension)

// Example answers below never name a real agent: a buyer would read the made-up values as facts about it.
const PAY_TO = '0x58e632Fa698383820FFC22156352C9836790E2c0'

const ROUTES = {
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
          queryParams: { metric: 'liveness', handle: 'crewai' },
          queryParamsSchema: {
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
      'Rank and score history for an AI agent on AgentCrush. Daily snapshots including visibility, reputation, and weekly delta. Coverage varies by agent.',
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
              history: [
                {
                  date: '2026-04-01',
                  rank: 2,
                  score_total: 138,
                  weekly_delta: 0,
                },
              ],
              summary: {
                days_tracked: 30,
                rank_30d_ago: 2,
                rank_current: 1,
                score_30d_ago: 138,
                score_current: 142,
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
          queryParams: { handle: 'autogpt' },
          queryParamsSchema: {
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
              payment_rails: ['x402'],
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
      'Agent Discovery: ranked shortlist of AI agents that match X, with evidence to check before you pay. Filters by capability keyword, category, payment rails (x402/MCP/ERC-8004), liveness (30-day Ghost Index rule), and evidence tier. Each candidate includes trust tier, liveness verdict, verified payment rails, scores, and endpoints. Top-3 preview free at /api/agents/find.',
    mimeType: 'application/json',
    extensions: {
      bazaar: {
        discoverable: true,
        category: 'reputation',
        tags: ['ai-agents', 'discovery', 'counterparty', 'trust', 'x402', 'kya'],
        ...declareDiscoveryExtension({
          method: 'GET',
          queryParams: { q: 'wallet risk scoring', rails: 'x402', alive: 'true' },
          queryParamsSchema: {
            properties: {
              q: { type: 'string', description: 'Capability keyword (required), e.g. "trading", "risk scoring", "code review"' },
              category: { type: 'string', description: 'developer | tokenized | service | model_family | mcp_server' },
              rails: { type: 'string', description: 'Payment rail filter, e.g. "x402"' },
              alive: { type: 'string', description: '"true" = only agents alive per the 30-day liveness rule' },
              min_tier: { type: 'string', description: '"evidence_ranked" = exclude indexed-only agents' },
              limit: { type: 'string', description: 'Max candidates, 1-50 (default 25)' },
            },
            required: ['q'],
          },
          output: {
            example: {
              query: 'wallet risk scoring',
              filters: { category: null, rails: 'x402', alive: true, min_tier: null },
              total_matches: 7,
              tier: 'full',
              candidates: [
                {
                  rank: 1,
                  handle: 'example-agent',
                  name: 'Example Agent',
                  primary_category: 'service',
                  tier: 'evidence_ranked',
                  verified: false,
                  liveness: 'alive',
                  payment_rails: [{ rail: 'x402', status: 'verified', evidence_tier: 'verified_api' }],
                  scores: { visibility: 80, reputation: 62, weekly_delta: 3 },
                  profile_url: 'https://agentcrush.xyz/agent/example-agent',
                  trust_eval_url: 'https://agentcrush.xyz/api/trust/evaluate?handle=example-agent',
                },
              ],
              methodology_url: 'https://agentcrush.xyz/methodology',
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

// The machine-readable quote travels in the PAYMENT-REQUIRED header. The body
// repeats it in plain JSON for agents that only read bodies.
// The Bazaar lists some addresses with a literal ":handle", so the answer to those says what to fill in.
for (const [path, route] of Object.entries(ROUTES)) {
  const needsHandle = path.includes(':handle')
  const fillIn = `Put an agent's handle in place of :handle, for example https://agentcrush.xyz${path.replace(':handle', 'crewai')}.`
  const [{ price, network, payTo }] = route.accepts
  route.unpaidResponseBody = () => ({
    contentType: 'application/json',
    body: {
      error: 'payment_required',
      message: `This endpoint costs ${price} per call, paid in USDC on Base over x402. No account needed. You are charged only when the call succeeds.${needsHandle ? ` ${fillIn} A handle we don't know returns an error and is not charged.` : ''}`,
      price,
      network,
      asset: 'USDC',
      pay_to: payTo,
      how_to_pay: 'Decode the base64 JSON in the PAYMENT-REQUIRED response header, sign it with an x402 client, and retry with the PAYMENT-SIGNATURE header.',
      free_alternatives: ['https://agentcrush.xyz/api/trust/evaluate?handle={handle}', 'https://agentcrush.xyz/api/agents/find?q={job}'],
      docs: 'https://agentcrush.xyz/llms.txt',
    },
  })
}

const httpServer = new x402HTTPResourceServer(resourceServer, ROUTES)

// Fetch the facilitator's supported kinds once, on the first unpaid or paid
// call, and retry after a failure.
let initPromise = null
function init() {
  initPromise ??= httpServer.initialize().catch((error) => {
    initPromise = null
    throw error
  })
  return initPromise
}

// x402 v2 clients send the payment in `PAYMENT-SIGNATURE`; v1 clients use
// `X-PAYMENT`. Checking only the v1 header hid 6 of 7 real settlements in
// Oct 2026 from telemetry (brain Log.md 2026-11-05). Header lookup is
// case-insensitive.
function carriesX402Payment(request) {
  return Boolean(
    request.headers.get('payment-signature') || request.headers.get('x-payment'),
  )
}

// Behind nginx the app sees its internal origin (https://localhost:3000), and
// @x402/next copies request.url into the payment-required `resource.url`.
// The Bazaar indexes that URL, so it must be the public origin (G-32).
const X402_PUBLIC_ORIGIN = process.env.X402_PUBLIC_ORIGIN || 'https://agentcrush.xyz'

function withPublicUrl(request) {
  if (process.env.NODE_ENV !== 'production') return request
  const { pathname, search } = request.nextUrl
  const publicUrl = X402_PUBLIC_ORIGIN + pathname + search
  return new Proxy(request, {
    get(target, prop) {
      if (prop === 'url') return publicUrl
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, PAYMENT-SIGNATURE, X-PAYMENT',
  'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE',
}

export function paidPreflight() {
  return new Response(null, { status: 204, headers: CORS })
}

function withCors(res) {
  for (const [name, value] of Object.entries(CORS)) res.headers.set(name, value)
  return res
}

/** Wrap a GET handler: a Pro key skips payment, everyone else pays over x402. */
export function paid(handler) {
  return async function GET(request, context) {
    const { pathname } = request.nextUrl

    const apiKey = extractApiKey(request)
    if (apiKey && (await validateApiKey(apiKey)).valid) {
      trackHit(pathname, request, 'pro_pass')
      trackKeyUsage(apiKey.slice(0, 15), pathname)
      return withCors(await handler(request, context))
    }

    try {
      await init()
    } catch (error) {
      console.error('[x402] facilitator unavailable:', error)
      return withCors(Response.json({ error: 'payment_unavailable', message: 'The payment service is unreachable. You were not charged. Retry in a minute.' }, { status: 502 }))
    }

    const gated = withX402FromHTTPServer((req) => handler(req, context), httpServer, undefined, undefined, false)
    const res = await gated(withPublicUrl(request))
    if (res.status === 402) {
      trackHit(pathname, request, 'gated_402')
    } else if (carriesX402Payment(request) && res.status < 400) {
      trackHit(pathname, request, 'paid_pass')
      console.log(receiptLine(pathname, res))
    }
    // Never let a shared cache hand a paid answer to someone who has not paid.
    res.headers.set('Cache-Control', 'private, no-store')
    return withCors(res)
  }
}
