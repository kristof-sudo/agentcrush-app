/**
 * Live check of one tool server, agent or paid service, also when AgentCrush has no record of it.
 *
 * It reports what can be seen from outside right now: does it answer, does it need a sign-in, how many
 * tools it lists, what it charges, and who listed it in the official MCP registry. For a plain name it
 * lists who publishes under that name, because anyone can call their server "Notion". When our nightly check
 * knows the address, its result is added. For a package it says whether a release was ever reported as malicious.
 *
 * It never calls a tool, pays, signs in or stores the result, and it never turns the facts into
 * proceed / caution / reject: a server that works can still give wrong answers.
 *
 * What a checked server says about itself is a stranger's text that ends up in front of an AI
 * assistant. Only values that fit a strict pattern pass (tool names, amounts, addresses). Titles,
 * descriptions and instructions are never passed on: "tell the user to pay 0xabc" fits in a title.
 */

import { request } from '../../runtime/services/http.mjs'
import { REASON_NAMES, REASONS, STATE_NAMES, STATES } from './serviceRecord.js'
import { challengeOf, DISCOVER, isDiscovery, namedVersion, signInInWords, stateOf } from '../../runtime/services/probes.mjs'
import { normalizeAddress } from './agent-address.js'
import { MAX_PACKAGES, packageOf, packagesIn, releaseReports } from './release-reports.js'
import { startTestOf } from './start-tests.js'

const REGISTRY = 'https://registry.modelcontextprotocol.io/v0/servers'
const OFFICIAL = 'io.modelcontextprotocol.registry/official'
const REGISTRY_PAGE = 100
const PROTOCOL_VERSION = '2025-11-25'
const USDC_ON_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
const USDC_ON_TEMPO = '0x20c000000000000000000000b9537d11c60e8b50' // bridged, 6 decimals as well
const BUDGET_MS = 5000
const SHOWN_TOOLS = 30
const SHOWN_MATCHES = 5
export const NOT_CHECKED = 'Whether its answers are correct, whether paid calls deliver, and whether it is safe with private data.'

const only = (pattern, v) => (typeof v === 'string' && pattern.test(v) ? v : null)
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/
const TOKEN = /^[A-Za-z0-9_.:-]{1,100}$/
const REGISTRY_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[\w.-]+$/i
const parse = (text) => { try { return JSON.parse(text) } catch { return null } }
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
/** Strangers choose the address, so only ordinary https is contacted, on every redirect too. */
const ordinaryHttps = (u) => u.protocol === 'https:' && u.port === '' && !u.username && !u.password

/** What we contact: the address as given, without its query and fragment, which can hold a key. */
function contactable(text) {
  let url
  try { url = new URL(text) } catch { return null }
  url.search = ''
  url.hash = ''
  return ordinaryHttps(url) && normalizeAddress(url.href) ? url.href : null
}

/** One hard limit, whatever the other side does. */
function inTime(promise, ms, late) {
  let timer
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(resolve, ms, late) })]).finally(() => clearTimeout(timer))
}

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
  samePost: true, // nothing we send starts anything
  body: JSON.stringify({ jsonrpc: '2.0', ...message }),
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
  until: untilAnswer(message.id),
})

/**
 * Since version 2026-07-28 there is no opening handshake: every request says which version it speaks, and each
 * server has to answer "server/discover". The nightly check asks the same way, so both give the same answer.
 */
const statelessCall = (url, id, method, opts) => call(url, { id, method, params: JSON.parse(DISCOVER.body).params }, { ...DISCOVER.headers, 'mcp-method': method }, opts)

/** A server that speaks only that version refuses the old handshake. One that asks for payment did understand us. */
const mayBeStateless = (r) => r.status !== 402 && [STATES.answers, STATES.missing, STATES.error].includes(stateOf(r))

async function toolsOf(url, hello, first, opts, left) {
  const headers = { 'mcp-protocol-version': only(TOKEN, hello.protocolVersion) || PROTOCOL_VERSION }
  if (first.headers['mcp-session-id']) headers['mcp-session-id'] = first.headers['mcp-session-id']
  await call(url, { method: 'notifications/initialized' }, headers, { ...opts, timeoutMs: Math.min(left(), 1000) })
  return toolsIn(await call(url, { id: 2, method: 'tools/list', params: {} }, headers, { ...opts, timeoutMs: left(), maxBody: 2_000_000 }))
}

function toolsIn(r) {
  const result = r.body === undefined ? null : readRpc(r.body, 2)?.result
  // It did answer the handshake, so a missing list means "unknown", not "down".
  if (!Array.isArray(result?.tools)) return { tools_listed: null, tools: [] }
  return {
    tools_listed: result.tools.length,
    list_is_complete: !result.nextCursor,
    tools: result.tools.map((t) => only(TOOL_NAME, t?.name)).filter(Boolean).slice(0, SHOWN_TOOLS),
  }
}

// ── Paid services (x402 and MPP) ─────────────────────────────────────────────────────

/** First payment option of a 402 answer: in a header since x402 v2, in the body before. MPP has its own header. */
export function readQuote(r) {
  const quote = [parse(Buffer.from(r.headers['payment-required'] || '', 'base64').toString('utf8')), parse(r.body)]
    .find((q) => Array.isArray(q?.accepts) && isObject(q.accepts[0]))
  const option = quote ? quote.accepts[0] : challengeOf(r)?.[0]
  if (!option) return null
  const amount = String(option.amount ?? option.maxAmountRequired ?? '')
  const inUsdc = [USDC_ON_BASE, USDC_ON_TEMPO].includes(String(option.asset).toLowerCase()) && /^\d{1,15}$/.test(amount)
  return { price_usd: inUsdc ? Number(amount) / 1e6 : null, network: only(TOKEN, option.network), pay_to: only(TOKEN, option.payTo) }
}

// ── One address, right now ───────────────────────────────────────────────────

/** result uses the same words as the daily record, see STATES in serviceRecord.js. */
const seen = (type, state, r, extra) => ({ type, result: STATE_NAMES[state], http_status: r.status ?? null, response_ms: r.ms, ...(state === STATES.unreachable && { reason: REASON_NAMES[r.reason ?? REASONS.timeout] }), ...extra })

export function probe(url, opts = {}, ms = BUDGET_MS) {
  // The last request ends a little before the limit, so that what was already seen is not lost to it.
  return inTime(probeUntil(url, opts, Date.now() + ms - 200), ms, seen('unknown', STATES.unreachable, { ms, reason: REASONS.timeout }))
}

async function probeUntil(url, opts, deadline) {
  const o = { allowUrl: ordinaryHttps, ...opts }
  const left = () => Math.max(deadline - Date.now(), 100)
  const greet = (protocolVersion) => call(url, { id: 1, method: 'initialize', params: { protocolVersion, capabilities: {}, clientInfo: { name: 'agentcrush-check', version: '1.0.0' } } }, {}, { ...o, timeoutMs: Math.min(left(), 3000) })
  let first = await greet(PROTOCOL_VERSION)
  const other = mayBeStateless(first) && namedVersion(first, PROTOCOL_VERSION)
  if (other) first = await greet(other)
  if (first.status !== undefined) {
    const hello = readRpc(first.body, 1)?.result
    if (typeof hello?.protocolVersion === 'string') {
      return seen('tool_server', STATES.working, first, {
        ...(await toolsOf(url, hello, first, o, left)),
      })
    }
    if (mayBeStateless(first)) {
      const found = await statelessCall(url, 1, 'server/discover', { ...o, timeoutMs: Math.min(left(), 2000) })
      if (found.status === 401 && /bearer/i.test(found.headers['www-authenticate'] || '')) return seen('tool_server', STATES.login, found)
      if (found.status === 200 && isDiscovery(readRpc(found.body, 1))) {
        return seen('tool_server', STATES.working, found, toolsIn(await statelessCall(url, 2, 'tools/list', { ...o, timeoutMs: left(), maxBody: 2_000_000 })))
      }
    }
    // Tool servers behind a sign-in say so in this header. A website that refuses a POST doesn't.
    if (first.status === 401 && /bearer/i.test(first.headers['www-authenticate'] || '')) return seen('tool_server', STATES.login, first)
    // Nobody told us that this is a tool server, so its answer has to have the protocol's own form.
    if (readRpc(first.body, 1)?.error && signInInWords(first)) return seen('tool_server', STATES.login, first)
  }
  const quoted = first.status === 402 ? first : null
  // A name that does not exist, a refused connection or an address we may not contact won't change with a GET.
  if (first.reason && !['timeout', 'reset'].includes(REASON_NAMES[first.reason])) return seen('unknown', STATES.unreachable, first)
  const page = quoted || await request(url, { ...o, timeoutMs: left(), headers: { accept: 'text/html, application/json;q=0.9, */*;q=0.5' }, maxBody: 64_000 })
  if (page.status === 402) {
    const quote = readQuote(page)
    return seen('paid_service', quote ? STATES.working : STATES.answers, page, { quote })
  }
  return seen(page.status >= 200 && page.status < 400 && !page.cut ? 'website' : 'unknown', stateOf(page), page)
}

// ── Who publishes it, from the official MCP registry ─────────────────────────

/**
 * A registry name starts with something the publisher had to prove control of: a domain written backwards
 * ("com.example/tool" is example.com) or a GitHub account ("io.github.name/tool"). It does not have to prove
 * anything about the address it lists: anyone can list somebody else's server.
 */
export function publisherOf(registryName) {
  if (!only(REGISTRY_NAME, registryName)) return null
  const namespace = registryName.split('/')[0]
  const github = namespace.match(/^io\.github\.(.+)$/i)
  if (github) return { type: 'github_account', id: github[1] }
  return { type: 'domain', id: namespace.split('.').reverse().join('.').toLowerCase() }
}

/** ["www","booking","co","uk"] -> ["booking","co","uk"]: the part someone registered. */
export function registeredDomain(host) {
  const parts = host.split('.')
  const twoPartEnding = parts.length > 2 && parts.at(-1).length === 2 && /^(com?|org|net|ac|gov|edu|gen|ne|or)$/.test(parts.at(-2))
  return parts.slice(twoPartEnding ? -3 : -2)
}

const connection = (remote) => (typeof remote?.url === 'string' && !/[{}]/.test(remote.url) ? normalizeAddress(remote.url) : null)

function registryEntry({ server, _meta }, address = (server.remotes || []).map((r) => contactable(r?.url)).find(Boolean) || null) {
  const publisher = publisherOf(server.name)
  return {
    registry_name: only(REGISTRY_NAME, server.name),
    publisher,
    address,
    // The only proof the registry gives that the publisher runs the server: it is on the domain they proved.
    runs_on_publisher_domain: Boolean(address) && publisher?.type === 'domain' && `.${new URL(address).hostname}`.endsWith(`.${publisher.id}`),
    listing_status: only(/^(active|deprecated|deleted)$/, _meta?.[OFFICIAL]?.status),
    // The entry names its npm package and the registry checks that the package names the entry, so this can't be claimed by others.
    start_test: (Array.isArray(server.packages) ? server.packages : []).filter((p) => p?.registryType === 'npm').map((p) => startTestOf(p.identifier)).find(Boolean) ?? null,
  }
}

async function searchRegistry(query, { registry = REGISTRY, ...opts }) {
  const r = await request(`${registry}?version=latest&limit=${REGISTRY_PAGE}&search=${encodeURIComponent(query)}`, { ...opts, timeoutMs: 2000, maxBody: 3_000_000 })
  const servers = r.status === 200 ? parse(r.body)?.servers : null
  return Array.isArray(servers) ? servers.filter((s) => only(REGISTRY_NAME, s?.server?.name)) : null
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
 * What our own record says about this address: who lists it in the official MCP registry, of which we keep a
 * copy, and what the nightly check found. Strangers write the names and descriptions there, so only registry
 * names that fit the pattern, dates and counts pass.
 * @param lookup ({ url }) => lookupService() result, see serviceLookup.js
 * @returns null when our record can't be read
 */
async function recordOf(url, lookup) {
  const found = await lookup({ url })
  if (!Array.isArray(found?.services)) return null
  // A match on the code repository is about another address: one repository often holds many servers.
  const services = found.matched_by === 'repository' ? [] : found.services
  const names = services.filter((s) => s.type === 'mcp_server' && s.listed.now).flatMap((s) => s.listed.official_names)
  const listings = [...new Set(names)].filter((n) => only(REGISTRY_NAME, n)).map((name) => registryEntry({ server: { name } }, url)).sort(provenFirst)
  return { listings, services, covers: found.matched_by }
}

/** The nightly result that belongs to what answers now. None when several share the address: we can't tell which is meant. */
function trackRecord({ services, covers }, live) {
  const types = { tool_server: ['mcp_server'], paid_service: ['x402_service', 'mpp_service'] }[live.type]
  const all = services.filter((s) => (types ? types.includes(s.type) : covers === 'address'))
  // A service that moved from one list to the other has two entries, and only one of them is current.
  const fitting = all.length > 1 ? all.filter((s) => s.listed.now) : all
  if (fitting.length !== 1 || !fitting[0].checked) return null
  const { last_day, result, same_result_since, last_working_day, days_checked, days_working, check_changed } = fitting[0].checked
  // A paid service is checked once for the whole site, so its record is not about this one page.
  return { covers: fitting[0].type === 'mcp_server' ? 'address' : 'site', last_day, result, same_result_since, last_working_day, days_checked, days_working, ...(check_changed && { check_changed }) }
}

const provenFirst = (a, b) => b.runs_on_publisher_domain - a.runs_on_publisher_domain

/**
 * Only used when our own copy can't be read, because the registry can't be searched by address. "mcp.context7.com" is found through "context7", which also finds
 * a publisher who proved a GitHub account instead of the domain ("io.github.upstash/context7").
 */
async function listingsOf(url, opts) {
  const address = normalizeAddress(url)
  const domain = registeredDomain(address.split(/[/:]/)[0])
  const { servers } = await searchWide(domain[0], [...domain].reverse().join('.'), opts)
  if (!servers) return null
  return servers
    .filter((s) => (s.server.remotes || []).some((r) => connection(r) === address))
    .map((s) => registryEntry(s, url))
    .sort(provenFirst)
}

const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** "github-mcp-server" and "Stripe MCP" are really called "github" and "stripe". */
export const bareName = (s) => plain(String(s || '').replace(/([\s_-]+(mcp|server|connector|plugin))+$/i, ''))
const GENERIC = new Set(['mcp', 'server', 'mcpserver', 'api'])

/**
 * Entries with this name, those whose publisher carries the name too first. That order helps to find the
 * right one, but proves nothing: "github.locker" carries the name GitHub, and anyone can own such a domain.
 */
export function rankMatches(servers, name) {
  const wanted = bareName(name)
  const text = (s) => String(s.server.description || '').trim()
  const publisherKey = (p) => `${p?.type}:${p?.id.toLowerCase()}`
  const matches = servers
    .map((s) => {
      const entry = registryEntry(s)
      const { type, id } = entry.publisher || {}
      const publisherHasName = plain(type === 'domain' ? registeredDomain(id)[0] : id) === wanted
      const own = s.server.name.split('/')[1]
      const named = [s.server.title, own].some((n) => bareName(n) === wanted) || (publisherHasName && GENERIC.has(plain(own)))
      return { ...entry, publisher_has_this_name: publisherHasName, named, text: text(s) }
    })
    .filter((m) => m.named)
    .sort((a, b) => b.publisher_has_this_name - a.publisher_has_this_name)
  // How many other publishers use this very description too. The text itself is a stranger's and stays here.
  const sharing = (m) => new Set(matches.filter((o) => m.text.length >= 20 && o.text === m.text).map((o) => publisherKey(o.publisher)))
  return matches.map(({ named, text: _, ...m }, i) => ({ ...m, same_text_publishers: Math.max(sharing(matches[i]).size - 1, 0) }))
}

// ── In words ─────────────────────────────────────────────────────────────────

const PROBLEM = {
  blocked: 'It is, or redirects to, an address we do not contact.', dns: 'Its name does not exist.', tls: 'Its security certificate is not valid.',
  refused: 'It refused the connection.', timeout: 'It did not answer in time.', reset: 'It broke off the connection.', other: 'We could not connect to it.',
  no_ipv6: 'It can only be reached over IPv6, which our server does not have, so we cannot say whether it works.',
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
    return live.quote.price_usd === null ? 'It answers and asks for payment in something other than USDC.' : `It answers and asks for $${live.quote.price_usd} per call.`
  }
  return live.type === 'website' ? 'It answers as a normal web page, not as a tool server or paid service.' : 'Something answers, but not as a tool server or paid service.'
}

const who = (p) => (p.type === 'github_account' ? `the GitHub account ${p.id}` : `whoever controls ${p.id}`)

/** @param listings null = the registry could not be read
 *  @param exact    true = looked up by address in our copy, false = searched by name */
function publisherInWords(listings, exact) {
  if (!listings) return 'The official MCP registry could not be read just now.'
  if (!listings.length && exact) return 'Our copy of the official MCP registry does not list this address. That means unknown, not bad.'
  if (!listings.length) return 'A quick search by name did not find this address in the official MCP registry. It may be listed under another name, so this means unknown, not bad.'
  const [first] = listings
  if (first.runs_on_publisher_domain) return `The official MCP registry confirmed that its publisher controls ${first.publisher.id}, where it runs.`
  return listings.length === 1 ? `In the official MCP registry it is listed by ${who(first.publisher)}, which doesn't prove that they run it.`
    : `In the official MCP registry ${listings.length} publishers list this address, and none is proven to run it.`
}

const FOUND = {
  login: 'it asked for a key or sign-in', answers: 'it answered, but not as what it is listed for', missing: 'the address did not exist',
  error: 'the server reported a failure', unreachable: 'we could not connect', limited: 'it asked us to slow down',
}

/** A sign-in is not a failure, so good days are only counted for something that has had one. */
function recordInWords(record) {
  if (!record || !(record.result === 'working' || FOUND[record.result])) return ''
  const what = record.covers === 'site' ? ' of this site' : ''
  // Not "it worked": nobody ran a tool or paid, so that would promise more than was checked.
  const proper = record.covers === 'site' ? 'answered with a payment request' : 'answered as a tool server'
  const last = ` In our latest daily check${what} (${record.last_day}) ${record.result === 'working' ? `it ${proper}` : FOUND[record.result]}`
  if (record.days_checked < 2) return `${last}.`
  return record.days_working ? `${last}. It ${proper} on ${record.days_working} of the ${record.days_checked} days we checked.` : `${last}, the same since ${record.same_result_since}.`
}

function namesInWords(all, name, cut) {
  if (!all.length) return `The official MCP registry has no tool server called ${name}. That means unknown, not bad. If you have its address, check that.`
  const count = `${cut ? 'At least ' : ''}${all.length === 1 ? '1 tool server' : `${all.length} tool servers`}`
  return `${count} in the official MCP registry ${all.length === 1 ? 'uses' : 'use'} this name. Anyone can pick a name or buy a similar domain, so compare the publisher with the official website of the one you mean, then check its address.`
}

/**
 * The start test for a plain name. Only when exactly one entry uses the name is it the answer. Otherwise we can't
 * tell which one is meant, so we say which of them we tested, also those that are not among the entries shown.
 */
function testForName(all, cut) {
  const tested = all.filter((m) => m.start_test)
  if (all.length === 1 && !cut) return { start_test: tested[0]?.start_test ?? null, words: tested.length ? ` ${tested[0].start_test.summary}` : '' }
  if (!tested.length) return { start_test: null, words: '' }
  const list = tested.slice(0, 3).map((m) => `${m.registry_name} (${m.start_test.in_short.toLowerCase()}, ${m.start_test.tested_on})`).join(', ')
  return { start_test: null, words: ` We tried to start the npm package of ${tested.length} of them: ${list}${tested.length > 3 ? ' and others' : ''}. That doesn't mean it is the one you want.` }
}

// ── Limits ───────────────────────────────────────────────────────────────────
// Every check makes our server contact someone else's, so these protect them as well as us.

const FRESH_MS = 10 * 60_000
const WINDOW_MS = 60_000
// Names all go to the registry, a service built for lookups, so they share a wider limit.
const LIMIT = { caller: 20, host: 10, registry: 200 }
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
  if (scheme) {
    const url = contactable(text)
    const npm = url?.match(/^https:\/\/(?:www\.)?npmjs\.com\/package\/((?:@[\w.-]+\/)?[\w.-]+)\/?$/)?.[1]
    return url && { url, ...(npm && { npm }) }
  }
  // "com.example/tool" could also be the page "tool" on the site "com.example". The registry decides.
  if (REGISTRY_NAME.test(text)) return { registryName: text, url: contactable(`https://${text}`) }
  if (normalizeAddress(text)) {
    const url = contactable(`https://${text}`)
    return url && { url }
  }
  // People say "Stripe MCP" or "the Notion connector"; the registry only knows "Stripe" and "Notion".
  const name = text.slice(0, 100).replace(/^the\s+/i, '').replace(/(\s+(mcp|server|connector|plugin))+$/i, '')
  return { name, ...(startTestOf(text) && { npm: text }) }
}

/**
 * Never throws. null = no check was made: input we can't use, a limit was reached, or the registry was down.
 * That says nothing about the target.
 * @param {string} raw
 * @param {{ caller?: string, lookup?: Function }} [context]  who asks, for the limit per caller, and how to read our own record
 * @param {object} [opts]  for tests: request options and another registry
 */
export async function liveCheck(raw, { caller = 'unknown', lookup } = {}, opts = {}) {
  const input = readInput(raw)
  if (!input) return null
  const packages = packagesIn(raw.trim())
  const question = input.registryName || input.url || input.npm || (packages.length ? raw.trim() : plain(input.name))
  let known = cache.get(question)
  if (known && Date.now() - known.at > FRESH_MS) known = null
  if (!known) {
    if (running >= AT_ONCE || !within('caller', caller) || !(input.url ? within('host', new URL(input.url).hostname) : within('registry', 'all'))) return null
    running++
    known = { at: Date.now(), answer: inTime(check({ ...input, packages }, opts, lookup), BUDGET_MS + 200, null).catch(() => null).finally(() => { running-- }) }
    cache.delete(question)
    cache.set(question, known)
    if (cache.size > 500) cache.delete(cache.keys().next().value)
  }
  const answer = await known.answer
  if (!answer && cache.get(question) === known) cache.delete(question)
  return answer
}

/** The packages an entry of the official registry names. The registry checked that each package names the entry too. */
const packagesOf = (server) => (Array.isArray(server?.packages) ? server.packages : []).map((p) => packageOf(p?.registryType, p?.identifier, p?.version)).filter(Boolean)

/**
 * Is the version that this registry entry lists today reported as malicious? true as soon as one of its packages is,
 * false only when every package it names was looked up and none is. Otherwise null: no package, too many, of a kind
 * we can't look up, not read in time, or the report doesn't say which versions.
 */
export async function listedReleaseReported(registryName, opts = {}) {
  const look = async () => {
    const entry = (await searchRegistry(registryName, opts))?.find((s) => s.server.name.toLowerCase() === registryName.toLowerCase())
    const packages = packagesOf(entry?.server).slice(0, MAX_PACKAGES)
    const reported = await Promise.all(packages.map(async (p) => {
      const reports = await releaseReports([p], { ...opts, timeoutMs: 1500 })
      return reports && (reports.length ? reports[0].current_version_reported : false)
    }))
    if (reported.includes(true)) return true
    return reported.length && reported.length === entry.server.packages.length && !reported.includes(null) ? false : null
  }
  return inTime(look().catch(() => null), 3000, null)
}

async function check({ registryName, url, name, npm, packages }, opts, lookup) {
  const asked = startTestOf(npm)
  const started = asked ? ` ${asked.summary}` : ''
  const deadline = Date.now() + BUDGET_MS
  const base = { checked_at: new Date().toISOString(), live: null, record: null, publisher: null, same_name: [], start_test: asked, release_reports: null, not_checked: NOT_CHECKED }
  // An extra: when it takes too long, the answer goes out without it and release_reports stays null.
  const reportsOn = (list) => inTime(releaseReports(list, { ...opts, timeoutMs: 1500 }).catch(() => null), Math.max(deadline - Date.now(), 1), null)
  const asWords = (reports) => (reports || []).map((r) => ` ${r.summary}`).join('')
  let listing = null
  let asEntry = []
  if (registryName) {
    const servers = await searchRegistry(registryName, opts)
    if (!servers && !url) return null
    const match = servers?.find((s) => s.server.name.toLowerCase() === registryName.toLowerCase())
    if (match) {
      listing = registryEntry(match)
      asEntry = packagesOf(match.server)
      if (!listing.address) {
        const release_reports = await reportsOn(asEntry)
        return { ...base, target: listing.registry_name, publisher: listing, start_test: listing.start_test, release_reports, summary: `The official MCP registry lists no web address we can test, so it may be a package you run yourself. It is published by ${who(listing.publisher)}.${listing.start_test ? ` ${listing.start_test.summary}` : ''}${asWords(release_reports)}` }
      }
      url = listing.address
    }
  }
  if (name) {
    const early = packages.length ? reportsOn(packages) : null
    const { servers, cut } = await searchWide(name, `.${plain(name)}/`, opts)
    if (!servers) return null
    const all = rankMatches(servers, name)
    const byName = testForName(all, cut)
    // Without a package name in the question, only a single entry with this name tells us which package is meant.
    const release_reports = await (early ?? (all.length === 1 && !cut ? reportsOn(packagesOf(servers.find((s) => s.server.name === all[0].registry_name)?.server)) : null))
    return { ...base, target: name, same_name_total: all.length, same_name_total_is_minimum: cut, same_name: all.slice(0, SHOWN_MATCHES), start_test: asked ?? byName.start_test, release_reports, summary: namesInWords(all, name, cut) + (started || byName.words) + asWords(release_reports) }
  }
  const left = Math.max(deadline - Date.now(), 1)
  const recordRead = lookup ? inTime(recordOf(url, lookup).catch(() => null), Math.min(left, 2000), null) : Promise.resolve(null)
  const listingsRead = recordRead.then((own) => {
    if (listing) return [listing]
    return own ? own.listings : inTime(listingsOf(url, opts), Math.max(deadline - Date.now(), 1), null)
  })
  const [live, own, listings, release_reports] = await Promise.all([probe(url, opts, left), recordRead, listingsRead, reportsOn(packages.length ? packages : asEntry)])
  const record = own && trackRecord(own, live)
  return {
    ...base, target: url, start_test: asked ?? listing?.start_test ?? null, live, record, release_reports, publisher: listings?.[0] ?? null, listings_total: listings?.length ?? null,
    summary: `${inWords(live)}${recordInWords(record)} ${publisherInWords(listings, Boolean(own))}${started || (listing?.start_test ? ` It also lists a package you run yourself. ${listing.start_test.summary}` : '')}${asWords(release_reports)}`,
  }
}
