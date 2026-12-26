/**
 * Live check of one tool server, agent or paid service, also when AgentCrush has no record of it.
 *
 * It reports what can be seen from outside right now: does it answer, does it need a sign-in, how many
 * tools it lists, what it charges, and which publisher the official MCP registry confirmed. For a plain
 * name it lists who publishes under that name, because anyone can call their server "Notion".
 *
 * It never calls a tool, pays, signs in or stores the result, and it never turns the facts into
 * proceed / caution / reject: a server that works can still give wrong answers.
 *
 * What a checked server says about itself is a stranger's text that ends up in front of an AI
 * assistant. Only short names pass, cleaned; descriptions and instructions are never passed on.
 */

import { request } from '../../runtime/services/http.mjs'
import { REASON_NAMES, STATE_NAMES, STATES } from './serviceRecord.js'
import { stateOf } from '../../runtime/services/probes.mjs'
import { normalizeAddress } from './agent-address.js'

const REGISTRY = 'https://registry.modelcontextprotocol.io/v0/servers'
const OFFICIAL = 'io.modelcontextprotocol.registry/official'
const REGISTRY_PAGE = 100
const PROTOCOL_VERSION = '2025-11-25'
const USDC_ON_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
const BUDGET_MS = 5000
const SHOWN_TOOLS = 30
const SHOWN_MATCHES = 5
export const NOT_CHECKED = 'Whether its answers are correct, whether paid calls deliver, and whether it is safe with private data.'

const label = (v, max = 80) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} ._\-/@&+,()':]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max) || null : null)
const parse = (text) => { try { return JSON.parse(text) } catch { return null } }
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
/** Strangers choose the address, so only ordinary https is contacted, on every redirect too. */
const ordinaryHttps = (u) => u.protocol === 'https:' && u.port === '' && !u.username && !u.password

// ── Tool servers (MCP) ───────────────────────────────────────────────────────

/** The answer with this id, from a JSON body or an event stream. */
export function readRpc(text, id) {
  const isAnswer = (m) => isObject(m) && m.id === id && ('result' in m || 'error' in m)
  const whole = parse(text)
  if (whole) return [whole].flat().find(isAnswer) ?? null
  for (const event of text.split(/\r?\n\r?\n/)) {
    const message = parse(event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n'))
    if (isAnswer(message)) return message
  }
  return null
}

/** Some streams stay open, so reading ends once the answer is complete. Every event is parsed only once. */
function untilAnswer(id) {
  let from = 0
  return (text) => {
    if (!/\n\r?\n$/.test(text.slice(-3))) return false
    const news = text.slice(from)
    from = text.length
    return readRpc(news, id) !== null
  }
}

const call = (url, message, headers, opts) => request(url, {
  ...opts,
  method: 'POST',
  body: JSON.stringify({ jsonrpc: '2.0', ...message }),
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
  until: untilAnswer(message.id),
})

async function toolsOf(url, hello, first, opts, left) {
  const headers = { 'mcp-protocol-version': label(hello.protocolVersion, 20) }
  if (first.headers['mcp-session-id']) headers['mcp-session-id'] = first.headers['mcp-session-id']
  await call(url, { method: 'notifications/initialized' }, headers, { ...opts, timeoutMs: Math.min(left(), 1000) })
  const r = await call(url, { id: 2, method: 'tools/list', params: {} }, headers, { ...opts, timeoutMs: left(), maxBody: 2_000_000 })
  const result = r.body === undefined ? null : readRpc(r.body, 2)?.result
  // It did answer the handshake, so a missing list means "unknown", not "down".
  if (!Array.isArray(result?.tools)) return { tools_listed: null, tools: [] }
  return {
    tools_listed: result.tools.length,
    list_is_complete: !result.nextCursor,
    tools: result.tools.slice(0, SHOWN_TOOLS).map((t) => label(t?.name, 64)).filter(Boolean),
  }
}

// ── Paid services (x402) ─────────────────────────────────────────────────────

/** First payment option of a 402 answer: in a header since x402 v2, in the body before. */
export function readQuote(r) {
  const quote = [parse(Buffer.from(r.headers['payment-required'] || '', 'base64').toString('utf8')), parse(r.body)]
    .find((q) => Array.isArray(q?.accepts) && isObject(q.accepts[0]))
  if (!quote) return null
  const option = quote.accepts[0]
  const amount = String(option.amount ?? option.maxAmountRequired ?? '')
  const inUsdc = String(option.asset).toLowerCase() === USDC_ON_BASE && /^\d{1,15}$/.test(amount)
  return { price_usd: inUsdc ? Number(amount) / 1e6 : null, network: label(String(option.network ?? ''), 40), pay_to: label(String(option.payTo ?? ''), 80) }
}

// ── One address, right now ───────────────────────────────────────────────────

/** result uses the same words as the daily record, see STATES in serviceRecord.js. */
const seen = (type, state, r, extra) => ({ type, result: STATE_NAMES[state], http_status: r.status ?? null, response_ms: r.ms, ...(r.reason && { reason: REASON_NAMES[r.reason] }), ...extra })

export async function probe(url, opts = {}) {
  const deadline = Date.now() + BUDGET_MS
  const o = { allowUrl: ordinaryHttps, ...opts }
  const left = () => Math.max(deadline - Date.now(), 200)
  const first = await call(url, { id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'agentcrush-check', version: '1.0.0' } } }, {}, { ...o, timeoutMs: 3000 })
  if (first.status !== undefined) {
    const hello = readRpc(first.body, 1)?.result
    if (typeof hello?.protocolVersion === 'string') {
      return seen('tool_server', STATES.working, first, {
        server_name: label(hello.serverInfo?.title) || label(hello.serverInfo?.name),
        ...(await toolsOf(url, hello, first, o, left)),
      })
    }
    // Tool servers behind a sign-in say so in this header. A website that refuses a POST doesn't.
    if (first.status === 401 && /bearer/i.test(first.headers['www-authenticate'] || '')) return seen('tool_server', STATES.login, first)
  }
  const quoted = first.status === 402 ? first : null
  // A name that does not exist, a refused connection or an address we may not contact won't change with a GET.
  if (first.reason && !['timeout', 'reset'].includes(REASON_NAMES[first.reason])) return seen('unknown', STATES.unreachable, first)
  const page = quoted || await request(url, { ...o, timeoutMs: left(), headers: { accept: 'text/html, application/json;q=0.9, */*;q=0.5' }, maxBody: 64_000 })
  if (page.status === 402) {
    const quote = readQuote(page)
    return seen('paid_service', quote ? STATES.working : STATES.answers, page, { quote })
  }
  return seen(page.status >= 200 && page.status < 400 ? 'website' : 'unknown', stateOf(page), page)
}

// ── Who publishes it, from the official MCP registry ─────────────────────────

/**
 * A registry name starts with something the publisher had to prove control of: a domain written backwards
 * ("com.example/tool" is example.com) or a GitHub account ("io.github.name/tool").
 */
export function publisherOf(registryName) {
  const [namespace, rest] = String(registryName).split('/')
  if (!rest) return null
  const github = namespace.match(/^io\.github\.(.+)$/i)
  if (github) return { type: 'github_account', id: label(github[1], 100) }
  return { type: 'domain', id: label(namespace.split('.').reverse().join('.').toLowerCase(), 200) }
}

/** ["www","booking","co","uk"] -> ["booking","co","uk"]: the part someone registered. */
export function registeredDomain(host) {
  const parts = host.split('.')
  const twoPartEnding = parts.length > 2 && parts.at(-1).length === 2 && /^(com?|org|net|ac|gov|edu|gen|ne|or)$/.test(parts.at(-2))
  return parts.slice(twoPartEnding ? -3 : -2)
}

const connection = (remote) => (typeof remote?.url === 'string' && !/[{}]/.test(remote.url) ? normalizeAddress(remote.url) : null)

function registryEntry({ server, _meta }) {
  const publisher = publisherOf(server.name)
  const address = (server.remotes || []).map(connection).find(Boolean) || null
  const host = address?.split(/[/:]/)[0]
  return {
    registry_name: label(server.name, 200),
    title: label(server.title),
    publisher,
    address: address && `https://${address}`,
    runs_on_publisher_domain: address && publisher?.type === 'domain' ? `.${host}`.endsWith(`.${publisher.id.replace(/^www\./, '')}`) : null,
    listing_status: label(_meta?.[OFFICIAL]?.status, 20),
  }
}

async function searchRegistry(query, { registry = REGISTRY, ...opts }) {
  const r = await request(`${registry}?version=latest&limit=${REGISTRY_PAGE}&search=${encodeURIComponent(query)}`, { ...opts, timeoutMs: 2500, maxBody: 3_000_000 })
  const servers = r.status === 200 ? parse(r.body)?.servers : null
  return Array.isArray(servers) ? servers.filter((s) => typeof s?.server?.name === 'string') : null
}

/**
 * Entries whose name contains the text. The registry answers one alphabetical page, so when that is full the
 * entries we need could be missing; then the narrower text is asked for as well.
 */
async function searchWide(text, narrower, opts) {
  const servers = await searchRegistry(text, opts)
  if (!servers || servers.length < REGISTRY_PAGE) return { servers, cut: false }
  const more = await searchRegistry(narrower, opts)
  if (!more) return { servers: null, cut: true }
  const listed = new Set(servers.map((s) => s.server.name))
  return { servers: [...servers, ...more.filter((s) => !listed.has(s.server.name))], cut: true }
}

/**
 * The registry can't be searched by address. "mcp.context7.com" is found through "context7", which also finds
 * a publisher who proved a GitHub account instead of the domain ("io.github.upstash/context7").
 */
async function entryByAddress(address, opts) {
  const domain = registeredDomain(address.split(/[/:]/)[0])
  const { servers } = await searchWide(domain[0], [...domain].reverse().join('.'), opts)
  if (!servers) return { failed: true }
  const match = servers.find((s) => (s.server.remotes || []).some((r) => connection(r) === address))
  return { entry: match ? registryEntry(match) : null }
}

const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** "github-mcp-server" and "Stripe MCP" are really called "github" and "stripe". */
const bareName = (s) => plain(String(s || '').replace(/([\s_-]+(mcp|server|connector|plugin))+$/i, ''))
const GENERIC = new Set(['mcp', 'server', 'mcpserver', 'api'])

/**
 * Entries with this name, those whose publisher carries the name too first. That order helps to find the
 * right one, but proves nothing: "github.locker" carries the name GitHub as well.
 */
export function rankMatches(servers, name) {
  const wanted = bareName(name)
  return servers
    .map((s) => {
      const entry = registryEntry(s)
      const { type, id } = entry.publisher || {}
      const publisherHasName = plain(type === 'domain' ? registeredDomain(id)[0] : id) === wanted
      const own = s.server.name.split('/')[1]
      const named = [s.server.title, own].some((n) => bareName(n) === wanted) || (publisherHasName && GENERIC.has(plain(own)))
      return { ...entry, publisher_has_this_name: publisherHasName, named }
    })
    .filter((m) => m.named)
    .sort((a, b) => b.publisher_has_this_name - a.publisher_has_this_name)
    .map(({ named, ...m }) => m)
}

// ── In words ─────────────────────────────────────────────────────────────────

const PROBLEM = {
  blocked: 'It is, or redirects to, an address we do not contact.', dns: 'Its name does not exist.', tls: 'Its security certificate is not valid.',
  refused: 'It refused the connection.', timeout: 'It did not answer in time.', reset: 'It broke off the connection.', other: 'We could not connect to it.',
}

function inWords(live) {
  switch (live.result) {
    case 'unreachable': return PROBLEM[live.reason] || PROBLEM.other
    case 'missing': return 'The server is there, but nothing exists at this address.'
    case 'error': return `The server reports a failure of its own (${live.http_status}).`
    case 'limited': return 'It asked us to slow down, which says nothing about whether it works.'
    case 'login': return `It answers${live.type === 'tool_server' ? ' as a tool server' : ''}, but asks for a key or sign-in, so we cannot see further.`
  }
  if (live.type === 'tool_server') {
    return live.tools_listed === null ? 'It answers as a tool server, but gave no list of tools.'
      : `It answers as a tool server and lists ${live.list_is_complete ? '' : 'at least '}${live.tools_listed} tool${live.tools_listed === 1 ? '' : 's'}.`
  }
  if (live.type === 'paid_service') {
    if (!live.quote) return 'It asks for payment, but without a price we can read.'
    return live.quote.price_usd === null ? 'It answers and asks for payment in something other than USDC on Base.' : `It answers and asks for $${live.quote.price_usd} per call.`
  }
  return live.type === 'website' ? 'It answers as a normal web page, not as a tool server or paid service.' : 'Something answers, but not as a tool server or paid service.'
}

function publisherInWords(entry, failed) {
  if (failed) return 'The official MCP registry could not be read just now.'
  if (!entry) return 'We did not find this address in the official MCP registry. That means unknown, not bad.'
  if (entry.publisher?.type === 'github_account') return `The official MCP registry confirmed its publisher: the GitHub account ${entry.publisher.id}.`
  return `The official MCP registry confirmed its publisher: whoever controls ${entry.publisher?.id}.${entry.runs_on_publisher_domain === false ? ' The server itself runs on another domain.' : ''}`
}

function namesInWords(all, name, cut) {
  if (!all.length) return `The official MCP registry has no tool server called ${name}. That means unknown, not bad. If you have its address, check that.`
  const count = `${cut ? 'At least ' : ''}${all.length === 1 ? '1 tool server' : `${all.length} tool servers`}`
  return `${count} in the official MCP registry ${all.length === 1 ? 'uses' : 'use'} this name. Anyone can pick a name, so compare the publisher with the official website of the one you mean, then check its address.`
}

// ── Limits ───────────────────────────────────────────────────────────────────
// Every check makes our server contact someone else's, so these protect them as well as us.

const FRESH_MS = 10 * 60_000
const WINDOW_MS = 60_000
const LIMIT = { caller: 20, host: 10 }
const AT_ONCE = 8
const cache = new Map() // question -> { at, answer: Promise }
const counters = new Map()
let running = 0

function within(kind, id) {
  const now = Date.now()
  if (counters.size > 5000) for (const [k, c] of counters) if (now - c.since > WINDOW_MS) counters.delete(k)
  const key = `${kind}:${id}`
  const c = counters.get(key)
  if (!c || now - c.since > WINDOW_MS) { counters.set(key, { count: 1, since: now }); return true }
  return ++c.count <= LIMIT[kind]
}

// ── The check ────────────────────────────────────────────────────────────────

/** A web address (its query and fragment dropped, they can hold a key), an exact registry name, or a plain name. */
export function readInput(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!/[\p{L}\p{N}]/u.test(text) || text.length > 500) return null
  const scheme = text.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1].toLowerCase()
  if (scheme && scheme !== 'https') return null
  if (!scheme && /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[\w.-]+$/i.test(text)) return { registryName: text, address: normalizeAddress(text) }
  const address = normalizeAddress(text)
  if (address) {
    // The path keeps its capitals: normalizeAddress only lowers the host.
    return ordinaryHttps(new URL(`https://${address}`)) && !/^[a-z]+:\/\/[^/?#]*@/i.test(text) ? { address } : null
  }
  // People say "Stripe MCP" or "the Notion connector"; the registry only knows "Stripe" and "Notion".
  const name = text.slice(0, 100).replace(/^the\s+/i, '').replace(/(\s+(mcp|server|connector|plugin))+$/i, '')
  return scheme ? null : { name }
}

/**
 * Never throws. null = no check was made: input we can't use, a limit was reached, or the registry was down.
 * That says nothing about the target.
 * @param {string} raw
 * @param {{ caller?: string }} [context]  who asks, for the limit per caller
 * @param {object} [opts]  for tests: request options and another registry
 */
export async function liveCheck(raw, { caller = 'unknown' } = {}, opts = {}) {
  const input = readInput(raw)
  if (!input) return null
  const question = input.registryName || input.address || plain(input.name)
  let known = cache.get(question)
  if (known && Date.now() - known.at > FRESH_MS) known = null
  if (!known) {
    if (running >= AT_ONCE || !within('caller', caller) || !within('host', input.address?.split('/')[0] || 'registry')) return null
    running++
    known = { at: Date.now(), answer: check(input, opts).catch(() => null).finally(() => { running-- }) }
    cache.delete(question)
    cache.set(question, known)
    if (cache.size > 500) cache.delete(cache.keys().next().value)
  }
  const answer = await known.answer
  if (!answer && cache.get(question) === known) cache.delete(question)
  return answer
}

async function check({ registryName, address, name }, opts) {
  const base = { checked_at: new Date().toISOString(), live: null, publisher: null, same_name: [], not_checked: NOT_CHECKED }
  let known = null
  if (registryName) {
    const servers = await searchRegistry(registryName, opts)
    if (!servers && !address) return null
    const match = servers?.find((s) => s.server.name.toLowerCase() === registryName.toLowerCase())
    if (match) {
      known = registryEntry(match)
      if (!known.address) return { ...base, target: known.registry_name, publisher: known, summary: `It has no web address to test: it is a package you run yourself. ${publisherInWords(known)}` }
      address = known.address.slice('https://'.length)
    }
  }
  if (name) {
    const { servers, cut } = await searchWide(name, `.${plain(name)}/`, opts)
    if (!servers) return null
    const all = rankMatches(servers, name)
    return { ...base, target: label(name, 100), same_name_total: all.length, same_name_total_is_minimum: cut, same_name: all.slice(0, SHOWN_MATCHES), summary: namesInWords(all, label(name, 100), cut) }
  }
  const [live, found] = await Promise.all([probe(`https://${address}`, opts), known ? { entry: known } : entryByAddress(address, opts)])
  return { ...base, target: `https://${address}`, live, publisher: found.entry ?? null, summary: `${inWords(live)} ${publisherInWords(found.entry, found.failed)}` }
}
