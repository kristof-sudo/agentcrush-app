/**
 * The checks. Both are free, read-only and need no account:
 *   mcp   the protocol's own handshake ("initialize"), or "server/discover", which replaced it in the
 *         version of 2026-07-28. Runs no tool.
 *   x402  asks for the price of an offer. Nothing is paid.
 */
import { REASONS, STATES } from '../../src/lib/serviceRecord.js'
import { request } from './http.mjs'

const CLIENT = { name: 'agentcrush-check', version: '1.0.0' }
const JSON_OR_STREAM = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
const HELLO = {
  headers: JSON_OR_STREAM,
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: CLIENT } }),
}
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

export async function probeMcp(service, opts) {
  const url = service.probe_urls[0]
  if (service.transport === 'sse') {
    const r = await request(url, { headers: { accept: 'text/event-stream' }, until: (t) => /event:\s*endpoint/.test(t), ...opts })
    const ok = r.status === 200 && /text\/event-stream/i.test(r.headers['content-type'] || '') && /event:\s*endpoint/.test(r.body)
    return reading(ok ? STATES.working : stateOf(r), r)
  }
  const ask = async (how, isAnswer) => {
    const r = await request(url, { method: 'POST', ...how, until: (t) => /"result"|"error"/.test(t) && /\n\r?\n/.test(t), ...opts })
    return reading(r.status >= 200 && r.status < 300 && messages(r).some(isAnswer) ? STATES.working : stateOf(r), r)
  }
  const first = await ask(HELLO, isHandshake)
  if (![STATES.answers, STATES.missing, STATES.error].includes(first.state)) return first
  // A server that speaks only the new version refuses the old handshake.
  const second = await ask(DISCOVER, isDiscovery)
  return [STATES.working, STATES.login].includes(second.state) ? second : first
}

export function isQuote(r) {
  if (r.status !== 402) return false
  const valid = (q) => Array.isArray(q?.accepts) && q.accepts.some((a) => a?.payTo && a?.network && (a.amount ?? a.maxAmountRequired) != null)
  try { if (valid(JSON.parse(r.body))) return true } catch { /* v2 sends the quote in a header */ }
  try { return valid(JSON.parse(Buffer.from(r.headers['payment-required'] || '', 'base64').toString('utf8'))) } catch { return false }
}

const ASK = {
  GET: { headers: { accept: 'application/json' } },
  POST: { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', accept: 'application/json' } },
}
/** These accepted an empty POST without naming a price, so it may have started something. They get no more POSTs. */
const NO_POST = new Set(['via-router.floot.app', 'agents.ai-rook.com', 'agent44labs.com', 'design-drift.llmpreneur.com'])

/**
 * Tries up to three of the host's offers and keeps the most telling answer. GET always comes first, because it
 * can't start anything. A POST follows only if GET brought no price and the listing says POST. Its body is empty
 * and carries no payment.
 * Returns null if only a POST could tell and we don't send one: that is unknown, not broken.
 * `took_post` marks a service that accepted the POST without naming a price: add its host to NO_POST.
 */
export async function probeX402(service, opts) {
  const rank = [STATES.working, STATES.login, STATES.answers, STATES.limited, STATES.error, STATES.missing, STATES.unreachable]
  let best = null, unknown = false, mayPost = !NO_POST.has(service.host), took_post = false
  for (const [i, url] of service.probe_urls.slice(0, 3).entries()) {
    const listed = service.stats?.methods?.[i]
    for (const how of [ASK.GET, ASK.POST]) {
      const r = await request(url, { ...how, ...opts })
      const got = reading(isQuote(r) ? STATES.working : stateOf(r), r)
      if (!best || rank.indexOf(got.state) < rank.indexOf(best.state)) best = got
      // One host: if it cannot be reached at all, or already answered well, more calls tell us nothing.
      if ([STATES.working, STATES.unreachable, STATES.limited].includes(got.state)) return { ...best, took_post }
      if (how === ASK.POST) {
        if (r.status >= 200 && r.status < 300) { took_post = true; mayPost = false }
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

export const probe = (service, opts) => (service.kind === 'mcp' ? probeMcp : probeX402)(service, opts)
