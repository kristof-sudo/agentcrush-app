/**
 * GET /api/services/v1: is this tool or paid service listed, and did it answer when we checked?
 *
 *   ?url=https://example.com/mcp   connection address, site or code repository
 *   ?name=com.example/server       official MCP registry name
 *   (none)                         how many are listed, and how many we really checked on the last day
 *
 * FREE.
 */
import { createClient } from '@/lib/supabase-client'
import { lookupService } from '@/lib/serviceLookup'
import { CHECK_CHANGED } from '@/lib/serviceRecord'
import { trackHit } from '@/lib/telemetry'

export const runtime = 'nodejs'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }
const json = (body, status = 200, cache = 'public, s-maxage=3600') => Response.json(body, { status, headers: { ...CORS, 'Cache-Control': status === 200 ? cache : 'no-store' } })

export async function OPTIONS() { return new Response(null, { status: 204, headers: CORS }) }

export async function GET(req) {
  trackHit('/api/services/v1', req, 'free_200')
  const q = new URL(req.url).searchParams
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  try {
    if (!q.get('url') && !q.get('name')) {
      const { data, error } = await db.from('service_runs').select('day, listed, checked, counts').not('finished_at', 'is', null).order('day', { ascending: false }).limit(1)
      if (error) throw new Error(error.message)
      return json({ last_complete_day: data[0] || null, check_changed: CHECK_CHANGED, note: 'listed = named by a public registry, or in the code repository of a maker whose agent we track. checked = we contacted it that day. Only checked services have a result. type = mcp_server, x402_service or mpp_service (Machine Payments Protocol, where many services name a price only after a complete request, so their state stays unknown).', usage: '/api/services/v1?url=https://example.com/mcp' })
    }
    const r = await lookupService(db, { url: q.get('url'), name: q.get('name') })
    if (r.error) return json({ error: r.error }, 400)
    if (!r.services.length) return json({ found: false, services: [], note: 'Not in our record. That is not a warning: we have no evidence either way.' })
    return json({ found: true, ...r })
  } catch (e) {
    console.error('[services/v1]', e.message)
    return json({ error: 'Lookup unavailable, try again in a minute' }, 503)
  }
}
