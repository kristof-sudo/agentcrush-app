/**
 * The checks. Both are free, read-only and need no account:
 *   mcp   the protocol's own handshake ("initialize"), or "server/discover", which replaced it in the
 *         version of 2026-07-28. Runs no tool.
 *   x402  asks for the price of an offer. Nothing is paid.
 *   mpp   the same question for the Machine Payments Protocol, which answers in a WWW-Authenticate header.
 */
import { REASONS, STATES } from '../../src/lib/serviceRecord.js'
import { request } from './http.mjs'

const CLIENT = { name: 'agentcrush-check', version: '1.0.0' }
const JSON_OR_STREAM = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
const VERSION = '2025-06-18'
const VERSIONS = ['2025-11-25', VERSION, '2025-03-26', '2024-11-05'] // the versions with this handshake, newest first
const hello = (protocolVersion) => ({
  headers: JSON_OR_STREAM,
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion, capabilities: {}, clientInfo: CLIENT } }),
})
export const DISCOVER = {
  headers: { ...JSON_OR_STREAM, 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'server/discover' },
  body: JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'server/discover',
    params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': CLIENT, 'io.modelcontextprotocol/clientCapabilities': {} } },
  }),
}

/** Outcome of any HTTP answer that is not a success in the service's own protocol. */
export function stateOf(r) {
  if (r.status === undefined) return STATES.unreachable
  if (r.status === 401 || r.status === 403) return STATES.login
  if (r.status === 404 || r.status === 410) return STATES.missing
  if (r.status === 429) return STATES.limited
  if (r.status >= 500) return STATES.error
  if (r.cut) return STATES.unreachable // it started to answer but did not finish in time
  return STATES.answers
}
const reading = (state, r) => ({ state, http_status: r.status ?? null, latency_ms: r.ms, reason: r.reason ?? (state === STATES.unreachable ? REASONS.timeout : null) })

function messages(r) {
  const text = r.body || ''
  const parts = /text\/event-stream/i.test(r.headers['content-type'] || '')
    ? text.split(/\r?\n\r?\n/).map((e) => e.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n'))
    : [text]
  return parts.flatMap((p) => { try { const j = JSON.parse(p); return Array.isArray(j) ? j : [j] } catch { return [] } })
}
const isHandshake = (m) => m?.id === 1 && typeof m?.result?.protocolVersion === 'string' && typeof m.result.serverInfo === 'object'
export const isDiscovery = (m) => m?.id === 1 && Array.isArray(m?.result?.supportedVersions)

/** Some servers refuse a stranger with a normal answer (200 or 400) whose error text asks for a sign-in. */
const SIGN_IN = /\bunauthori[sz]ed\b|\bunauthenticated\b|\bauthentication\b|\bauthorization\b|\bnot authenticated\b|\bapi[ _-]?key\b|\b(access|bearer|auth) token\b|\b(sign|log)[ -]?in\b/i
const asksToSignIn = (m) => m?.error && SIGN_IN.test(typeof m.error === 'string' ? m.error : `${m.error.message}`)
const plainSignIn = (r) => r.status === 400 && /^text\/plain/i.test(r.headers['content-type'] || '') && r.body.length < 300 && SIGN_IN.test(r.body)
/** True for an answer that is no error in HTTP, but asks for a sign-in in words. The live check uses this too. */
export const signInInWords = (r) => r.status !== undefined && r.status !== 402 && stateOf(r) === STATES.answers && (messages(r).some(asksToSignIn) || plainSignIn(r))
/** The version to try next when a server refuses the one we sent and names another. The live check uses this too. */
export const namedVersion = (r, sent) => {
  const said = r.status === undefined ? [] : messages(r)
  const text = JSON.stringify(said.filter((m) => m?.error).map((m) => m.error))
  return /version/i.test(text) ? VERSIONS.find((v) => v !== sent && text.includes(v)) : undefined
}

export async function probeMcp(service, opts) {
  const url = service.probe_urls[0]
  if (service.transport === 'sse') {
    const r = await request(url, { headers: { accept: 'text/event-stream' }, until: (t) => /event:\s*endpoint/.test(t), ...opts })
    const ok = r.status === 200 && /text\/event-stream/i.test(r.headers['content-type'] || '') && /event:\s*endpoint/.test(r.body)
    const old = reading(ok ? STATES.working : stateOf(r), r)
    if (r.status === 402) old.reason = REASONS.payment
    if (![STATES.answers, STATES.missing, STATES.error].includes(old.state)) return old
    // Many servers moved to the newer transport without changing their entry in the registry.
    const now = await probeMcp({ ...service, transport: 'streamable-http' }, opts)
    return [STATES.working, STATES.login].includes(now.state) ? { ...now, reason: REASONS.transport } : old
  }
  let other
  const ask = async (how, isAnswer) => {
    const r = await request(url, { method: 'POST', ...how, until: (t) => /"(result|error)"[^]*?\n\r?\n/.test(t), samePost: true, ...opts })
    const said = r.status === undefined ? [] : messages(r)
    const got = reading(r.status >= 200 && r.status < 300 && said.some(isAnswer) ? STATES.working : stateOf(r), r)
    if (r.status === 402) got.reason = REASONS.payment
    else if (signInInWords(r)) got.state = STATES.login
    other = namedVersion(r, VERSION)
    if (r.elsewhere) got.reason = REASONS.elsewhere
    if (r.moved && got.state !== STATES.unreachable) got.reason = REASONS.moved
    return got
  }
  let first = await ask(hello(VERSION), isHandshake)
  if (first.state === STATES.answers && other) first = await ask(hello(other), isHandshake)
  if (![STATES.answers, STATES.missing, STATES.error].includes(first.state)) return first
  // A server that speaks only the new version refuses the old handshake.
  const second = await ask(DISCOVER, isDiscovery)
  return [STATES.working, STATES.login].includes(second.state) ? second : first
}

/** The valid offers in a price quote, or null. */
export function quoteOf(r) {
  if (r.status !== 402) return null
  const valid = (text) => {
    try {
      const offers = JSON.parse(text).accepts.filter((a) => a?.payTo && a?.network && (a.amount ?? a.maxAmountRequired) != null)
      return offers.length ? offers : null
    } catch { return null }
  }
  return valid(r.body) || valid(Buffer.from(r.headers['payment-required'] || '', 'base64').toString('utf8')) // v2 sends it in a header
}

/**
 * Every "Payment" challenge in a WWW-Authenticate header, as plain objects. One header can hold several, and a
 * description may contain commas and the word payment, so it is read piece by piece instead of split.
 */
export function paymentChallenges(header) {
  const piece = /\s*,?\s*(?:([\w-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,"]*))|([\w-]+)(?=\s|,|$))/y
  const found = []
  let open = null
  for (const text = String(header || '').slice(0, 16384); piece.lastIndex < text.length;) {
    const m = piece.exec(text)
    if (!m) break
    if (m[4]) { open = /^payment$/i.test(m[4]) ? {} : null; if (open) found.push(open) }
    else if (open) open[m[1].toLowerCase()] ??= m[2] === undefined ? m[3] : m[2].replace(/\\(.)/g, '$1')
  }
  return found
}

/**
 * The valid offers in an MPP answer, in the shape of an x402 offer, or null. A payment by card names no
 * recipient, so a missing one does not make an offer invalid.
 */
export function challengeOf(r) {
  if (r.status !== 402) return null
  const offers = paymentChallenges(r.headers['www-authenticate']).flatMap((c) => {
    if (!c.id || !c.realm || !c.method || !c.intent || !c.request) return []
    try {
      const q = JSON.parse(Buffer.from(c.request, 'base64url').toString('utf8'))
      if (q?.amount == null || !q.currency) return []
      const chain = q.methodDetails?.chainId
      return [{ network: chain == null ? c.method : `${c.method}:${chain}`, asset: q.currency, amount: q.amount, payTo: q.recipient ?? null }]
    } catch { return [] }
  })
  return offers.length ? offers : null
}

const ASK = {
  GET: { headers: { accept: 'application/json' } },
  POST: { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', accept: 'application/json' } },
}
/** What a price quote asks for, in a fixed order so that two nights can be compared. */
const termsOf = (accepts) => [...new Set(accepts.map((a) => JSON.stringify(Object.fromEntries(
  Object.entries({ network: a.network, asset: a.asset, amount: a.amount ?? a.maxAmountRequired, pay_to: a.payTo }).map(([k, v]) => [k, v == null ? null : String(v).replace(/\u0000/g, '').slice(0, 200)]),
))))].sort().slice(0, 10).map((s) => JSON.parse(s))

/**
 * Tries up to three of the host's offers and keeps the most telling answer. GET always comes first, because it
 * can't start anything. A POST follows only if GET brought no price and the listing says POST. Its body is empty
 * and carries no payment.
 * Returns null if only a POST could tell and we don't send one: that is unknown, not broken.
 * `took_post` marks a service that accepted the POST without naming a price, so it may have started something.
 * check.mjs remembers that in no_post_since, and it gets no more POSTs.
 * `price` is what the service asked for: { url, accepts }.
 * For an MPP service a POST that is refused for its empty body (400, 422) also counts as unknown: many of them
 * look at the request before they name a price.
 */
export async function probePaid(service, opts) {
  const mpp = service.kind === 'mpp'
  if (!service.probe_urls.length) return null
  const rank = [STATES.working, STATES.login, STATES.answers, STATES.limited, STATES.error, STATES.missing, STATES.unreachable]
  let best = null, unknown = false, mayPost = !service.no_post_since, took_post = false
  for (const [i, url] of service.probe_urls.slice(0, 3).entries()) {
    const listed = service.stats?.methods?.[i]
    for (const how of [ASK.GET, ASK.POST]) {
      const r = await request(url, { ...how, ...opts })
      const offers = mpp ? challengeOf(r) : quoteOf(r)
      const got = reading(offers ? STATES.working : stateOf(r), r)
      if (!best || rank.indexOf(got.state) < rank.indexOf(best.state)) best = got
      // One host: if it cannot be reached at all, or already answered well, more calls tell us nothing.
      if ([STATES.working, STATES.unreachable, STATES.limited].includes(got.state)) return { ...best, took_post, ...(offers && { price: { url, accepts: termsOf(offers) } }) }
      if (how === ASK.POST) {
        if (r.status >= 200 && r.status < 300) { took_post = true; mayPost = false }
        else if (mpp && [400, 422].includes(r.status)) unknown = true
      } else if (listed === 'GET') break
      else if (listed !== 'POST' || !mayPost) {
        // Without a listed method, a refused GET can mean that the address only takes a POST.
        unknown ||= listed === 'POST' || [404, 405, 501].includes(r.status)
        break
      }
    }
  }
  return unknown && !took_post && best.state !== STATES.login ? null : { ...best, took_post }
}

export const probe = (service, opts) => (service.kind === 'mcp' ? probeMcp : probePaid)(service, opts)
