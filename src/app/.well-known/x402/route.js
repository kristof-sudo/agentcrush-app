export const dynamic = 'force-static'

// USDC on Base; amounts are in its 6-decimal base units.
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

const DISCOVERY = {
  x402Version: 2,
  service: {
    name: 'AgentCrush',
    description:
      'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
    url: 'https://agentcrush.xyz',
    seller: '0x58e632Fa698383820FFC22156352C9836790E2c0',
    network: 'eip155:8453',
  },
  resources: [
    {
      url: 'https://agentcrush.xyz/api/agent/{handle}/deep-check',
      method: 'GET',
      description:
        'The full background check for an AI agent before you hire or pay it: verdict (proceed/caution/reject), risk flags, raw signals, 90-day daily record and on-chain proof. Free basic verdict at /api/trust/evaluate.',
      mimeType: 'application/json',
      accepts: [
        {
          scheme: 'exact',
          price: '$0.02',
          amount: '20000',
          asset: USDC_BASE,
          network: 'eip155:8453',
          payTo: '0x58e632Fa698383820FFC22156352C9836790E2c0',
        },
      ],
    },
    {
      url: 'https://agentcrush.xyz/api/agent/{handle}/trust-summary',
      method: 'GET',
      description:
        'Current trust state, rank, and multi-signal score for an AI agent on AgentCrush. Updated every 4 hours.',
      mimeType: 'application/json',
      accepts: [
        {
          scheme: 'exact',
          price: '$0.02',
          amount: '20000',
          asset: USDC_BASE,
          network: 'eip155:8453',
          payTo: '0x58e632Fa698383820FFC22156352C9836790E2c0',
        },
      ],
    },
    {
      url: 'https://agentcrush.xyz/api/agent/{handle}/history',
      method: 'GET',
      description:
        'Rank and score history for an AI agent on AgentCrush: one row per recorded day of the last 30 days, and the trend once 7 days can be compared.',
      mimeType: 'application/json',
      accepts: [
        {
          scheme: 'exact',
          price: '$0.02',
          amount: '20000',
          asset: USDC_BASE,
          network: 'eip155:8453',
          payTo: '0x58e632Fa698383820FFC22156352C9836790E2c0',
        },
      ],
    },
    {
      url: 'https://agentcrush.xyz/api/agent/{handle}/verification-status',
      method: 'GET',
      description:
        'Verification and tier status for an AI agent on AgentCrush. Returns tier, verified flag, claim status, ERC-8004 registration, the date it became evidence-ranked, and when we read it.',
      mimeType: 'application/json',
      accepts: [
        {
          scheme: 'exact',
          price: '$0.005',
          amount: '5000',
          asset: USDC_BASE,
          network: 'eip155:8453',
          payTo: '0x58e632Fa698383820FFC22156352C9836790E2c0',
        },
      ],
    },
    {
      url: 'https://agentcrush.xyz/api/trust/evaluate/full',
      method: 'GET',
      description:
        'Full-depth trust evaluation for an AI agent: verdict, confidence tier, risk flags, liveness, plus raw signal breakdown. Standard-depth evaluation is free at /api/trust/evaluate. Also included with a Pro API key (https://agentcrush.xyz/pricing).',
      mimeType: 'application/json',
      accepts: [
        {
          scheme: 'exact',
          price: '$0.10',
          amount: '100000',
          asset: USDC_BASE,
          network: 'eip155:8453',
          payTo: '0x58e632Fa698383820FFC22156352C9836790E2c0',
        },
      ],
    },
    {
      url: 'https://agentcrush.xyz/api/agents/find/full',
      method: 'GET',
      description:
        'Agent Discovery: ranked shortlist of AI agents that match X, with evidence to check before you pay. Requires ?q=<capability> (e.g. "trading", "risk scoring"); optional filters category, rails, alive, min_tier, limit. Each candidate includes trust tier, liveness verdict, verified payment rails, scores, and endpoints. Top-3 preview free at /api/agents/find.',
      mimeType: 'application/json',
      accepts: [
        {
          scheme: 'exact',
          price: '$0.05',
          amount: '50000',
          asset: USDC_BASE,
          network: 'eip155:8453',
          payTo: '0x58e632Fa698383820FFC22156352C9836790E2c0',
        },
      ],
    },
    {
      url: 'https://agentcrush.xyz/api/oracle/attest',
      method: 'GET',
      description:
        'Signed Ed25519 attestation over AgentCrush index data (agent liveness, agent tier, daily Ghost Index). For prediction-market resolution, counterparty checks, and SLA monitors. Public key at /.well-known/agentcrush-oracle.json. Included with a Pro API key.',
      mimeType: 'application/json',
      accepts: [
        {
          scheme: 'exact',
          price: '$0.25',
          amount: '250000',
          asset: USDC_BASE,
          network: 'eip155:8453',
          payTo: '0x58e632Fa698383820FFC22156352C9836790E2c0',
        },
      ],
    },
  ],
}

export async function GET() {
  return new Response(JSON.stringify(DISCOVERY, null, 2), {
    headers: { 'Content-Type': 'application/json' },
  })
}
