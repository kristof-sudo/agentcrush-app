/**
 * What does this kind of paid service usually cost?
 *
 *   GET /api/price/v1                                  all kinds we can answer for
 *   GET /api/price/v1?kind=web-search                  one kind, by our name or in your own words
 *   GET /api/price/v1?kind=web-search&price=0.05       and where a quoted price stands
 *
 * FREE. Listed prices of sellers with buyers, not a judgement of quality. Rules: src/lib/usual-price.js.
 */
import { createClient } from '@/lib/supabase-client'
import { apiBadRequest, apiError, apiOk } from '@/lib/api-response'
import { trackHit } from '@/lib/telemetry'
import { compare, kindAsked, KINDS, MIN_PAYERS, readPrice, usualPrices } from '@/lib/usual-price'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PATH = '/api/price/v1'
const ENDPOINT = `https://agentcrush.xyz${PATH}`
const HOW = `The middle half of the prices listed for offers that at least ${MIN_PAYERS} different wallets paid for in the last 30 days. Each seller counts once: addresses under one main domain, or paid into one wallet, are one seller. Fixed prices per call in USDC on Base, from Coinbase's x402 catalog; we sort offers into kinds by their own descriptions, so a few may be in the wrong kind.`
const LIMITS = 'A comparison of listed prices, not of quality. A price above the range can be fair for a bigger job, and one below it is not proof of a good service.'

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' } })
}

export async function GET(req) {
  const { searchParams } = new URL(req.url)
  const asked = searchParams.get('kind') || searchParams.get('job')
  const price = readPrice(searchParams.get('price'))
  const names = KINDS.map((k) => k.kind)
  if (price === null || (price !== undefined && !asked)) {
    trackHit(PATH, req, 'free_4xx')
    return apiBadRequest({
      message: price === null ? 'price must be an amount in US dollars, for example 0.05.' : 'Say which kind the price is for.',
      suggest: { kinds: names, example_request: `${ENDPOINT}?kind=web-search&price=0.05` },
      endpointUrl: ENDPOINT,
    })
  }
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    const { prices_read_at, kinds } = await usualPrices(db)
    const about = { how: HOW, limits: LIMITS, prices_read_at }
    trackHit(PATH, req, 'free_200')
    const options = { endpointUrl: ENDPOINT, lastUpdated: prices_read_at }
    if (!asked) return apiOk({ kinds, ...about }, options)
    const found = kindAsked(asked)
    if (!found) return apiOk({ kind: null, message: 'We have no usual price for this kind yet. That says nothing about the price you were quoted.', kinds_we_know: names, ...about }, options)
    const result = kinds.find((k) => k.kind === found.kind)
    return apiOk({ ...result, ...(price !== undefined ? { your_price: compare(price, result.usual) } : {}), ...about }, options)
  } catch (e) {
    console.error('[price/v1]', e.message)
    trackHit(PATH, req, 'error_5xx')
    return apiError({ status: 503, code: 'prices_unavailable', message: 'The price list could not be read. This says nothing about the price you were quoted. Try again in a minute.', endpointUrl: ENDPOINT })
  }
}
