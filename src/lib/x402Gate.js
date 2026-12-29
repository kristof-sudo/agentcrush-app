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
import { bazaarResourceServerExtension } from '@x402/extensions/bazaar'
import { extractApiKey, validateApiKey } from './apiKeys'
import { trackHit, trackKeyUsage } from './telemetry'
import { receiptLine } from './x402Receipt'
import { OFFERS } from './x402-offers.js'

// CDP facilitator reads CDP_API_KEY_ID and CDP_API_KEY_SECRET from env vars.
const cdpClient = new HTTPFacilitatorClient(facilitator)
const resourceServer = new x402ResourceServer(cdpClient)
resourceServer.register('eip155:8453', new ExactEvmScheme())
resourceServer.registerExtension(bazaarResourceServerExtension)

const ROUTES = OFFERS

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
