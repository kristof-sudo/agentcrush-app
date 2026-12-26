import { CORRECTIONS } from '@/lib/corrections'

/** GET /api/corrections: our own published mistakes, for agents. Free, no key. */
export async function GET() {
  return Response.json(
    { page: 'https://agentcrush.xyz/corrections', corrections: CORRECTIONS },
    { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' } }
  )
}
