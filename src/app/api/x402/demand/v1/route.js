/**
 * GET /api/x402/demand/v1 — x402 demand leaderboard
 *
 * The demand-side map of the agent economy: operators already taking x402
 * payments, ranked by unique paying wallets (live from Coinbase CDP Bazaar).
 * This is intelligence nobody else publishes — who actually spends and earns
 * money via x402 — and the qualified-counterparty list for any agent with a
 * wallet.
 *
 * Query params:
 *   ?days=14   — activity window (default 14, max 30)
 *   ?top=25    — number of operators (default 25, max 100)
 *
 * x402 pricing: FREE — open to maximize citation (same policy as Ghost Index/PCS).
 * Cache: in-process 1h SWR of the full Bazaar index (src/lib/x402demand.js).
 */

import { trackHit } from '@/lib/telemetry'
import { demandLeaderboard, DEMAND_METHODOLOGY } from '@/lib/x402demand'

export const runtime = 'nodejs'
export const revalidate = 3600
export const maxDuration = 60

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function GET(req) {
  trackHit('/api/x402/demand/v1', req, 'free_200')
  const { searchParams } = new URL(req.url)
  const days = Math.min(Math.max(parseInt(searchParams.get('days') || '14', 10) || 14, 1), 30)
  const top = Math.min(Math.max(parseInt(searchParams.get('top') || '25', 10) || 25, 1), 100)
  const chain = searchParams.get('chain') || null // e.g. ?chain=Solana — filter operators to that chain

  try {
    const data = await demandLeaderboard({ days, top, chain })
    const generatedAt = new Date().toISOString()
    const leader = data?.operators?.[0]
    return Response.json(
      {
        ...data,
        generated_at: generatedAt,
        methodology_url: 'https://agentcrush.xyz/methodology',
        note: 'unique_payers is the peak unique-wallet count across an operator\'s endpoints (wallets recur, so payers are not summed). Source: Coinbase CDP Bazaar quality metrics.',
        methodology: DEMAND_METHODOLOGY,
        _attribution: {
          index: 'AgentCrush x402 Demand Leaderboard',
          version: '1.0',
          produced_by: 'https://agentcrush.xyz',
          source_url: 'https://agentcrush.xyz/x402-demand',
          upstream_source: 'Coinbase CDP Bazaar discovery API (quality metrics)',
          license: 'CC-BY-4.0',
          cite_as: `AgentCrush x402 Demand Leaderboard v1.0 — top ${data?.operators?.length ?? 0} operators by unique payers, ${data?.resources_scanned ?? 0} resources scanned, ${days}-day window${chain ? `, chain ${chain}` : ''}${leader ? `; #1 ${leader.host} (${leader.unique_payers} unique payers)` : ''} as of ${data?.bazaar_fetched_at ?? generatedAt}`,
        },
      },
      { status: 200, headers: { ...CORS, 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } }
    )
  } catch (e) {
    return Response.json(
      { error: 'demand_unavailable', detail: String(e?.message || e) },
      { status: 503, headers: { ...CORS, 'Cache-Control': 'no-store' } }
    )
  }
}
