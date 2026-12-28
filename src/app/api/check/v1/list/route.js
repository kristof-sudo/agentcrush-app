/**
 * Check up to 20 tools at once against our latest nightly check.
 *
 *   GET  /api/check/v1/list?target=https://a.example/mcp&target=https://b.example/mcp
 *   POST /api/check/v1/list   {"targets": ["https://a.example/mcp", "https://b.example/mcp"]}
 *
 * FREE. Reads our own record only; the list is not stored. Rules: src/lib/tool-list.js.
 */
import { createClient } from '@/lib/supabase-client'
import { apiBadRequest, apiError, apiOk } from '@/lib/api-response'
import { trackHit } from '@/lib/telemetry'
import { checkList, readTargets } from '@/lib/tool-list'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PATH = '/api/check/v1/list'
const ENDPOINT = `https://agentcrush.xyz${PATH}`
const CORS = { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' } })
}

async function answer(req, raw) {
  const { targets, error } = readTargets(raw)
  if (error) {
    trackHit(PATH, req, 'free_4xx')
    return apiBadRequest({ message: error, suggest: { example_request: `${ENDPOINT}?target=https://mcp.context7.com/mcp&target=https://mcp.notion.com/mcp` }, endpointUrl: ENDPOINT })
  }
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    const result = await checkList(db, targets)
    trackHit(PATH, req, 'free_200')
    return apiOk(result, { endpointUrl: ENDPOINT, headers: { ...CORS, 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[check/v1/list]', e.message)
    trackHit(PATH, req, 'error_5xx')
    return apiError({ status: 503, code: 'record_unavailable', message: 'Our record could not be read. This says nothing about your tools. Try again in a minute.', endpointUrl: ENDPOINT })
  }
}

export async function GET(req) {
  return answer(req, new URL(req.url).searchParams.getAll('target'))
}

export async function POST(req) {
  return answer(req, (await req.json().catch(() => null))?.targets)
}
