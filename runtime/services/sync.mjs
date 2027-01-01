#!/usr/bin/env node
/**
 * sync.mjs: reads the public lists of tools and paid services into service_registry.
 *
 *   mcp   the official MCP registry (servers with a remote address). A full read once a week, which
 *         is also when services that left the list are noticed; in between only what changed.
 *   makers  tool servers that the makers of tracked agents name in their own repositories, see makers.mjs.
 *   x402  Coinbase's x402 Bazaar, grouped by host: one site with 1,800 paid addresses is one service.
 *         Read from the copy the website already fetches, so Bazaar is not asked twice.
 *
 *   mpp   the public directory of the Machine Payments Protocol, grouped by host as well. A host that is
 *         already listed for x402 stays one service and is not listed a second time.
 *
 *   node runtime/services/sync.mjs --dry-run|--write [--source mcp|makers|x402|mpp] [--full]
 */
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { mcpService } from '../../src/lib/serviceRecord.js'
import { normalizeAddress } from '../../src/lib/agent-address.js'
import { mainDomain } from '../../src/lib/usual-price.js'
import { connect, must, mode, arg } from './db.mjs'
import { keepNamed, syncMakers } from './makers.mjs'

const REGISTRY = process.env.MCP_REGISTRY_URL || 'https://registry.modelcontextprotocol.io/v0/servers'
const MPP = process.env.MPP_DIRECTORY_URL || 'https://mpp.dev/api/services'
const META = 'io.modelcontextprotocol.registry/official'
const DAY = 86400000
let db = null // stays null in a dry run
const clip = (s, n) => (typeof s === 'string' && s.trim() ? s.replace(/\u0000/g, '').trim().slice(0, n) : null)

async function getJson(url) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'AgentCrush/1.0 (+https://agentcrush.xyz)' }, signal: AbortSignal.timeout(30000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      if (i === 4) throw new Error(`${url}: ${e.message}`)
      await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i))
    }
  }
}

async function save(services, listings) {
  if (!db) return
  const rows = [...services.values()]
  for (let i = 0; i < rows.length; i += 500) must(await db.from('service_registry').upsert(rows.slice(i, i + 500), { onConflict: 'service_key', defaultToNull: false }))
  const links = [...listings.values()]
  for (let i = 0; i < links.length; i += 500) must(await db.from('service_listings').upsert(links.slice(i, i + 500), { onConflict: 'source,native_id,service_key' }))
}

/** Registry entry -> services. Exported shape is covered by tests/services.mjs. */
export function servicesOf(entry, now) {
  const s = entry.server
  const m = entry._meta?.[META] || {}
  if (m.status === 'deleted') return [] // the next full read takes it off the list
  return (s.remotes || []).flatMap((r) => {
    const id = mcpService(r.url)
    if (!id) return []
    return [{
      service: {
        service_key: id.service_key, kind: 'mcp', address: id.address, host: id.host,
        name: clip(s.title, 200) || clip(s.name, 200), description: clip(s.description, 500),
        website: clip(s.websiteUrl, 500), repository: normalizeAddress(s.repository?.url),
        probe_urls: [id.url], transport: r.type === 'sse' ? 'sse' : 'streamable-http', stats: null,
        last_listed_at: now, delisted_at: null,
      },
      listing: { source: 'mcp-registry', native_id: s.name, service_key: id.service_key, listed_at: m.publishedAt || null, last_listed_at: now, gone_at: null },
    }]
  })
}

/** Listings not named again since `before` are gone: a publisher can drop an address that others still list. */
async function dropListings(before, names) {
  if (!db) return
  for (let i = 0; i < (names?.length ?? 1); i += 50) {
    const q = db.from('service_listings').update({ gone_at: new Date().toISOString() }).eq('source', 'mcp-registry').is('gone_at', null).lt('last_listed_at', before)
    must(await (names ? q.in('native_id', names.slice(i, i + 50)) : q))
  }
}

/** Services of this kind that the source has not named since `before` are no longer listed. */
async function delist(kind, before) {
  if (db) must(await db.from('service_registry').update({ delisted_at: new Date().toISOString() }).eq('kind', kind).is('delisted_at', null).lt('last_listed_at', before))
}

async function syncMcp() {
  const started = new Date().toISOString()
  const last = db && must(await db.from('service_sources').select('*').eq('source', 'mcp-registry'))[0]
  const full = !last || process.argv.includes('--full') || Date.now() - Date.parse(last.full_read_at) > 6.5 * DAY
  // Two days of overlap: the registry's clock and ours need not agree.
  const since = full ? null : new Date(Date.parse(last.read_at) - 2 * DAY).toISOString()
  console.log(`[services] mcp registry: ${since ? `changes since ${since}` : 'full read'}`)
  let cursor = null, seen = 0, hosted = 0, unusable = 0
  do {
    const q = new URLSearchParams({ limit: '100', version: 'latest', ...(since && { updated_since: since }), ...(cursor && { cursor }) })
    const page = await getJson(`${REGISTRY}?${q}`)
    const now = new Date().toISOString()
    const services = new Map(), listings = new Map()
    for (const e of page.servers || []) {
      seen++
      const found = servicesOf(e, now)
      if (e.server.remotes?.length) { hosted++; if (!found.length) unusable++ }
      for (const f of found) {
        services.set(f.service.service_key, f.service)
        listings.set(`${f.listing.native_id}\n${f.listing.service_key}`, f.listing)
      }
    }
    await save(services, listings)
    // Each entry is the latest version, so an address it no longer has was dropped. A full read settles this at its end.
    if (!full) await dropListings(now, [...new Set((page.servers || []).map((e) => e.server.name).filter(Boolean))])
    cursor = page.metadata?.nextCursor || null
  } while (cursor)
  console.log(`[services] mcp registry: ${seen} entries, ${hosted} with a remote address, ${unusable} of them not callable as listed (templates, bad addresses, deleted)`)
  if (!db) return
  if (full) {
    // A list that suddenly shrinks is far more likely a fault at the source than a mass exit.
    if (last && seen < last.entries * 0.8) throw new Error(`full read returned ${seen} entries, last time ${last.entries}: nothing marked as delisted`)
    await keepNamed(db, new Date().toISOString()) // another source still names these
    await delist('mcp', started)
    await dropListings(started)
  }
  must(await db.from('service_sources').upsert({ source: 'mcp-registry', read_at: started, full_read_at: full ? started : last.full_read_at, entries: full ? seen : last.entries }))
}

/** Bazaar items -> one service per host, with its most-used offers as the addresses to check. */
export function groupOffers(items, now) {
  const hosts = new Map()
  for (const it of items) {
    let u
    try { u = new URL(it.resource) } catch { continue }
    if (!/^https?:$/.test(u.protocol) || u.username || /[{}]|%7B/i.test(u.href)) continue
    const address = normalizeAddress(u.origin)
    if (!address) continue
    const h = hosts.get(address) || { host: u.hostname.toLowerCase(), offers: [], name: null, calls: 0, peak: 0, tags: new Set() }
    const payers = Number(it.quality?.l30DaysUniquePayers) || 0
    h.offers.push([payers, Number(it.quality?.l30DaysTotalCalls) || 0, u.href, it.method || null])
    h.calls += Number(it.quality?.l30DaysTotalCalls) || 0
    h.peak = Math.max(h.peak, payers)
    h.name ||= clip(it.serviceName, 200)
    for (const t of it.tags || []) if (h.tags.size < 12) h.tags.add(String(t).slice(0, 40))
    hosts.set(address, h)
  }
  for (const h of hosts.values()) h.offers.sort((a, b) => b[0] - a[0] || b[1] - a[1])
  return [...hosts].map(([address, h]) => ({
    service_key: `x402:${address}`, kind: 'x402', address, host: h.host, name: h.name || address,
    description: h.tags.size ? [...h.tags].join(', ') : null, website: null, repository: null, transport: null,
    probe_urls: h.offers.slice(0, 3).map((o) => o[2]),
    stats: { methods: h.offers.slice(0, 3).map((o) => o[3]), offers: h.offers.length, peak_payers_30d: h.peak, calls_30d: h.calls, reported_by: 'x402 Bazaar' },
    last_listed_at: now, delisted_at: null,
  }))
}

async function syncX402() {
  const file = process.env.X402_INDEX_FILE || path.join(process.env.AGENTCRUSH_CACHE_DIR || os.tmpdir(), 'agentcrush-x402-demand-index-300.json')
  const cache = JSON.parse(await readFile(file, 'utf8'))
  // The site keeps only offers that somebody paid for in the last 30 days.
  const { at, items } = cache
  if (!Array.isArray(items) || !(Date.now() - at < 3 * DAY)) throw new Error(`the x402 list in ${file} is older than 3 days or unreadable`)
  const rows = groupOffers(items, new Date().toISOString())
  await save(new Map(rows.map((r) => [r.service_key, r])), new Map(rows.map((r) => [r.service_key, { source: 'x402-bazaar', native_id: r.address, service_key: r.service_key, listed_at: null, last_listed_at: r.last_listed_at, gone_at: null }])))
  await delist('x402', new Date(Date.now() - 7 * DAY).toISOString())
  console.log(`[services] x402 bazaar: ${items.length} offers on ${rows.length} hosts`)
}

// Asking one of these for its price could start something if it is not behind the payment: an order, a mail, a
// sign-up. The listing's own description says so where the path doesn't, most often with its first word.
const ACTS_PATH = /send|order|buy|purchase|pay|book|call|sms|mail|sign-?up|register|create|deploy|launch|post|publish|submit|upload|delete|cancel|transfer|swap|trade|bet|ticket|print|fax|subscribe|provision|bounty|task|job|run|exec|top-?up|extend|renew|refuel|contribut|fund|credit|gig|inbox(es)?$|number$|domains?$|pods?$|repos?$|sessions?$/i
const ACTS_TEXT = /^\W*(activate|add|book|bridge|buy|call|cancel|contribute|create|delete|deploy|extend|fund|invite|launch|load|make|mint|open|order|place|post|print|provision|publish|purchase|pin|refuel|register|renew|reserve|schedule|send|set|sign|stake|start|submit|subscribe|swap|top|transfer|update|upload)\b|\b(top[ -]?up|prepaid|refuel|buy|purchase|order an?)\b/i

/**
 * MPP directory -> one service per host, with up to three addresses whose price can be asked for: GET before
 * POST, a fixed price before an open one. Addresses with a placeholder can't be called as listed.
 * Many entries are run by somebody else than the brand they name, and then the name says through whom.
 */
export function groupDirectory(list, now) {
  const hosts = new Map()
  for (const s of list) {
    if (s?.status === 'deprecated') continue
    const address = normalizeAddress(s?.serviceUrl)?.split('/')[0]
    if (!address || !/^https:/.test(s.serviceUrl)) continue
    const h = hosts.get(address) || { services: [], ways: [], endpoints: 0 }
    h.services.push(s)
    for (const e of s.endpoints || []) {
      h.endpoints++
      const method = String(e.method).toUpperCase()
      if (!e.payment || String(e.payment.amount) === '0' || !['GET', 'POST'].includes(method)) continue
      if (/[:{}*[\]<>]/.test(e.path) || (method === 'POST' && ACTS_PATH.test(e.path)) || ACTS_TEXT.test(e.description || '')) continue
      h.ways.push({ url: s.serviceUrl.replace(/\/+$/, '') + e.path, method, open: e.payment.amount == null })
    }
    hosts.set(address, h)
  }
  return [...hosts].map(([address, { services, ways, endpoints }]) => {
    const [first] = services
    const host = address.split(':')[0]
    const via = mainDomain(host)
    const brand = services.length > 1 ? `${host} (${services.length} services)` : clip(first.name, 160) || host
    // "DeepL" at reseller.com is somebody else's brand, also when the directory names Reseller as its provider.
    const slug = (t) => String(t || '').toLowerCase().replace(/\W/g, '')
    const own = [brand, first.provider?.name].map(slug).some((n) => n && slug(via).includes(n) && slug(brand).includes(n))
    const resold = services.length === 1 && first.integration === 'third-party' && !own
    const best = ways.sort((a, b) => (a.method === 'POST') - (b.method === 'POST') || a.open - b.open).slice(0, 3)
    return {
      service_key: `mpp:${address}`, kind: 'mpp', address, host,
      name: resold ? `${brand}, through ${via}` : brand,
      description: services.length > 1 ? clip(`${services.length} services: ${services.map((s) => s.name).join(', ')}`, 500) : clip(first.description, 500),
      website: null, repository: null, transport: null, probe_urls: best.map((w) => w.url),
      stats: { methods: best.map((w) => w.method), offers: endpoints, services: services.length, reported_by: 'MPP directory' },
      last_listed_at: now, delisted_at: null,
    }
  })
}

async function syncMpp() {
  const list = (await getJson(MPP)).services
  const last = db && must(await db.from('service_sources').select('*').eq('source', 'mpp-directory'))[0]
  if (!Array.isArray(list) || !list.length || (last && list.length < last.entries * 0.8)) throw new Error(`the MPP directory returned ${list?.length ?? 'no'} services, last time ${last?.entries ?? 'unknown'}: nothing changed`)
  const now = new Date().toISOString()
  const all = groupDirectory(list, now)
  const known = new Set(db ? must(await db.from('service_registry').select('address').eq('kind', 'x402').is('delisted_at', null).in('address', all.map((r) => r.address))).map((r) => r.address) : [])
  const rows = all.filter((r) => !known.has(r.address))
  await save(new Map(rows.map((r) => [r.service_key, r])), new Map(rows.map((r) => [r.service_key, { source: 'mpp-directory', native_id: r.address, service_key: r.service_key, listed_at: null, last_listed_at: now, gone_at: null }])))
  await delist('mpp', now)
  if (db) must(await db.from('service_sources').upsert({ source: 'mpp-directory', read_at: now, full_read_at: now, entries: list.length }))
  console.log(`[services] mpp directory: ${list.length} services on ${all.length} hosts, ${known.size} of them already listed for x402, ${rows.filter((r) => !r.probe_urls.length).length} without an address whose price we can ask for`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (mode()) db = connect()
  const only = arg('source')
  let failed = false
  for (const [name, fn] of [['mcp', syncMcp], ['makers', () => db && syncMakers(db, { write: true })], ['x402', syncX402], ['mpp', syncMpp]]) {
    if (only && only !== name) continue
    try { await fn() } catch (e) { failed = true; console.error(`[services] ${name} sync FAILED: ${e.message}`) }
  }
  process.exit(failed ? 1 : 0)
}
