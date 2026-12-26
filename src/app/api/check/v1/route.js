/**
 * GET /api/check/v1?target=… : live check of a tool server, agent or paid service, tracked by us or not.
 *
 *   ?target=https://example.com/mcp   an address
 *   ?target=com.example/tool          a name in the official MCP registry
 *   ?target=Example                   a plain name: who publishes under it
 *
 * FREE. Facts only, nothing is stored. Rules and limits: src/lib/live-check.js.
 */
import { findByAddress } from '@/lib/agent-address'
import { apiBadRequest, apiError, apiOk, corsPreflight } from '@/lib/api-response'
import { liveCheck, readInput } from '@/lib/live-check'
import { lookupOwnRecord } from '@/lib/service-db'
import { getSupabase } from '@/lib/supabase'
import { trackHit } from '@/lib/telemetry'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PATH = '/api/check/v1'
const ENDPOINT = `https://agentcrush.xyz${PATH}`

/** Agents we already track at this address: for those, the full record says more than a live check. null = could not look. */
async function trackedAt(target) {
  if (!readInput(target).url) return []
  const { agents, error } = await findByAddress(getSupabase(), target, 'handle, name')
  return error ? null : agents.map((a) => ({ handle: a.handle, name: a.name, profile_url: `https://agentcrush.xyz/agent/${a.handle}` }))
}

export async function OPTIONS() { return corsPreflight() }

export async function GET(req) {
  // Our own checker, sent back to us, would go round in circles.
  const isOurs = /^AgentCrush-Check\//.test(req.headers.get('user-agent') || '')
  const target = new URL(req.url).searchParams.get('target')
  if (isOurs || !readInput(target)) {
    trackHit(PATH, req, 'free_4xx')
    return apiBadRequest({
      message: 'target must be a public https:// address without a login or port, a name from the official MCP registry, or a plain name.',
      suggest: { example_request: `${ENDPOINT}?target=https://example.com/mcp` },
      endpointUrl: ENDPOINT,
    })
  }
  // nginx sets x-real-ip itself; x-forwarded-for can start with anything the caller made up.
  const caller = req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  const [result, tracked_agents] = await Promise.all([liveCheck(target, { caller, lookup: lookupOwnRecord }), trackedAt(target).catch(() => null)])
  if (!result) {
    trackHit(PATH, req, 'free_4xx')
    const res = apiError({ status: 503, code: 'no_check_made', message: 'No check was made: too many checks at the moment, or the registry did not answer. This says nothing about the target. Try again in a minute.', endpointUrl: ENDPOINT })
    res.headers.set('Retry-After', '60')
    return res
  }
  trackHit(PATH, req, 'free_200')
  return apiOk({ ...result, tracked_agents }, { endpointUrl: ENDPOINT, lastUpdated: result.checked_at, headers: { 'Cache-Control': 'no-store' } })
}
