import { PAY_TO, manifestResources } from '../../../lib/x402-offers.js'

export const dynamic = 'force-static'

const DISCOVERY = {
  x402Version: 2,
  service: {
    name: 'AgentCrush',
    description:
      'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
    url: 'https://agentcrush.xyz',
    seller: PAY_TO,
    network: 'eip155:8453',
  },
  resources: manifestResources(),
}

export async function GET() {
  return new Response(JSON.stringify(DISCOVERY, null, 2), {
    headers: { 'Content-Type': 'application/json' },
  })
}
