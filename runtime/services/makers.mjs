#!/usr/bin/env node
/**
 * makers.mjs: tool servers that the makers of our tracked agents name themselves. The official registry is
 * voluntary, and some well-known makers never registered theirs.
 *
 * Once a week, for every GitHub account that owns a tracked agent: read the README of the tracked repositories
 * and of the account's repositories with "mcp" in their name. An address joins the nightly check if
 *   - it is on a domain of that maker (see ownDomains), and
 *   - it completes the MCP handshake, or asks for a sign-in the way a tool server does.
 * So a page of documentation or somebody else's server never gets in, and nothing is added by hand.
 * Once in, it is checked every night like the others, also when it stops working. It leaves the list when no
 * README has named it for four weeks.
 *
 *   node runtime/services/makers.mjs --dry-run|--write [--force] [--owners a,b]
 */
import { mcpService, STATES } from '../../src/lib/serviceRecord.js'
import { normalizeAddress } from '../../src/lib/agent-address.js'
import { arg, connect, mode, must, pages } from './db.mjs'
import { providerOf, runPolitely } from './pool.mjs'
import { probeMcp } from './probes.mjs'

export const SOURCE = 'maker-repository'
const DAY = 86400000
const MAX_IN_README = 30 // more than this is a catalogue with a page per tool, not a list of servers
const clip = (s, n) => (typeof s === 'string' && s.trim() ? s.replace(/\u0000/g, '').trim().slice(0, n) : null)
const hostOf = (url) => { try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.toLowerCase() } catch { return null } }

/** Addresses in a README that could be a tool server, without the part that holds a key or a setting. */
export function addressesIn(text) {
  const found = new Map()
  for (const [raw] of text.matchAll(/https:\/\/[^\s"'`<>()[\]\\|,]+/g)) {
    let u
    try { u = new URL(raw.split(/[?#]/)[0].replace(/[.:;*_]+$/, '')) } catch { continue }
    if (!/^mcp\.|[.-]mcp\.|^mcp-/.test(u.hostname) && !/\/(mcp|sse)(\/|$)/.test(u.pathname)) continue
    if (/\.\w{2,4}$|\/\.well-known\//.test(u.pathname)) continue // pictures, pages, cards
    if (/YOUR|(^|[/.])[A-Z]+[-_][A-Z_-]+/.test(raw.split('?')[0])) continue // .../YOUR-WORKSPACE-UUID
    const s = mcpService(u.href)
    if (s && !/%7B|\$/i.test(s.url)) found.set(s.service_key, s)
  }
  return [...found.values()]
}

/** "tavily-ai" -> "tavily", to compare with the name of a domain. "-labs" and "-team" stay: anyone may call themselves that. */
const plain = (name) => name.toLowerCase().replace(/[-_.](ai|dev|inc|io|hq|app|com|so)$/, '').replace(/[^a-z0-9]/g, '')

/**
 * The domains that belong to each maker: those of its homepages on GitHub and in our index, unless more than two
 * makers give the same one (then it is a platform such as pypi.org), and any domain with the maker's own name.
 * @param homes Map owner -> homepage addresses
 */
export function ownDomains(homes) {
  const users = new Map()
  const sites = new Map([...homes].map(([owner, urls]) => [owner, new Set(urls.map(hostOf).filter(Boolean).map(providerOf))]))
  for (const set of sites.values()) for (const d of set) users.set(d, (users.get(d) || 0) + 1)
  return (owner, host) => {
    const d = providerOf(host)
    if (sites.get(owner)?.has(d) && users.get(d) <= 2) return true
    return [plain(owner), owner.replace(/[^a-z0-9]/gi, '').toLowerCase()].includes(d.split('.')[0].replace(/-/g, ''))
  }
}

/** A tool server answers the handshake, or refuses a stranger with 401. A 403 can come from any firewall. */
export const isToolServer = (r) => r.state === STATES.working || (r.state === STATES.login && r.http_status !== 403)

const transportOf = (s) => (/\/sse$/.test(s.address) ? 'sse' : 'streamable-http')

async function get(url, headers = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'AgentCrush', ...headers }, signal: AbortSignal.timeout(20000) })
      if ([404, 410, 451].includes(r.status)) return null // the account or file is gone
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.text()
    } catch (e) {
      if (i === 2) throw new Error(`${url}: ${e.message}`)
      await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i))
    }
  }
}
const each = (items, n, task) => { const left = [...items]; return Promise.all(Array.from({ length: n }, async () => { while (left.length) await task(left.shift()) })) }

/** Keeps what makers still name on the list when the official registry doesn't name it. See delist() in sync.mjs. */
export async function keepNamed(db, now) {
  must(await db.from('service_listings').update({ gone_at: now }).eq('source', SOURCE).is('gone_at', null).lt('last_listed_at', new Date(Date.parse(now) - 28 * DAY).toISOString()))
  const keys = []
  for await (const rows of pages(db, 'service_listings', 'service_key, native_id', { by: 'service_key', filter: (q) => q.eq('source', SOURCE).is('gone_at', null) })) keys.push(...rows.map((r) => r.service_key))
  for (let i = 0; i < keys.length; i += 50) must(await db.from('service_registry').update({ last_listed_at: now, delisted_at: null }).in('service_key', keys.slice(i, i + 50)))
}

export async function syncMakers(db, { write, force = false, only, api = 'https://api.github.com', raw = 'https://raw.githubusercontent.com', check = probeMcp, gapMs = 1000, log = console.log }) {
  const last = must(await db.from('service_sources').select('*').eq('source', SOURCE))[0]
  if (!force && last && Date.now() - Date.parse(last.full_read_at) < 6.5 * DAY) return null
  const started = new Date().toISOString()
  const tracked = new Map(), homes = new Map()
  for await (const rows of pages(db, 'agents', 'id, github_url, website_url', { filter: (q) => q.eq('status', 'active').not('github_url', 'is', null) })) {
    for (const a of rows) {
      const [, owner, repo] = normalizeAddress(a.github_url)?.match(/^github\.com\/([a-z0-9-]+)\/([\w.-]+)/) || []
      if (!owner || (only && !only.includes(owner))) continue
      if (!tracked.has(owner)) { tracked.set(owner, new Set()); homes.set(owner, []) }
      tracked.get(owner).add(repo)
      if (a.website_url) homes.get(owner).push(a.website_url)
    }
  }

  const token = process.env.GITHUB_TOKEN
  const repos = []
  let failed = 0
  await each(tracked.keys(), 4, async (owner) => {
    try {
      for (let page = 1; page <= 3; page++) {
        const list = JSON.parse(await get(`${api}/users/${owner}/repos?type=owner&sort=pushed&per_page=100&page=${page}`, { accept: 'application/vnd.github+json', ...(token && { authorization: `Bearer ${token}` }) }) || '[]')
        for (const r of list) {
          const name = r.name.toLowerCase()
          if (r.homepage) homes.get(owner).push(r.homepage)
          if (!r.fork && !r.archived && !r.private && (/mcp/.test(name) || tracked.get(owner).has(name))) repos.push({ owner, full: r.full_name, name: r.name, about: r.description, home: r.homepage, branch: r.default_branch })
        }
        if (list.length < 100) break
      }
    } catch (e) { if (!failed++) log(`[makers] ${e.message}`) }
  })
  if (failed > tracked.size * 0.1) throw new Error(`${failed} of ${tracked.size} makers could not be read: nothing changed`)

  const own = ownDomains(homes)
  const named = new Map() // service_key -> { address, repos that name it }
  await each(repos, 6, async (r) => {
    const text = await get(`${raw}/${r.full}/${encodeURIComponent(r.branch || 'HEAD')}/README.md`).catch(() => null)
    const ours = text ? addressesIn(text).filter((s) => own(r.owner, s.host)) : []
    if (ours.length > MAX_IN_README) { log(`[makers] ${r.full}: ${ours.length} addresses, taken for a catalogue and skipped`); return }
    for (const s of ours) {
      if (!named.has(s.service_key)) named.set(s.service_key, { ...s, repos: [] })
      named.get(s.service_key).repos.push(r)
    }
  })

  for (const s of named.values()) s.repos.sort((a, b) => (a.full < b.full ? -1 : a.full > b.full ? 1 : 0)) // READMEs arrive in any order
  const repoNames = (s) => [...new Set(s.repos.map((r) => r.full))].join(', ')
  const keys = [...named.keys()], known = new Set()
  for (let i = 0; i < keys.length; i += 50) for (const r of must(await db.from('service_registry').select('service_key').in('service_key', keys.slice(i, i + 50)))) known.add(r.service_key)
  if (!write) for (const s of named.values()) if (known.has(s.service_key)) log(`[makers] known ${s.url} (${repoNames(s)})`)
  const fresh = []
  const { skipped } = await runPolitely([...named.values()].filter((s) => !known.has(s.service_key)), async (s) => {
    const r = await check({ probe_urls: [s.url], transport: transportOf(s) })
    if (isToolServer(r)) fresh.push(s)
    if (!write) log(`[makers] ${isToolServer(r) ? 'NEW ' : 'no  '} ${s.url} state ${r.state} ${r.http_status ?? ''} (${repoNames(s)})`)
  }, { concurrency: 16, gapMs, perProvider: 40 })
  log(`[makers] ${tracked.size} makers (${failed} not read), ${repos.length} repositories, ${named.size} addresses on their own domains: ${known.size} known, ${fresh.length} new, ${named.size - known.size - fresh.length - skipped} not tool servers, ${skipped} not asked`)
  if (!write) return { known, fresh }

  const now = new Date().toISOString()
  const rows = fresh.map((s) => {
    // A repository that only mentions the server must not lend it its name: OpenAI's "mcpfs" names its documentation server.
    const label = providerOf(s.host).split('.')[0].replace(/-/g, '')
    const r = s.repos.find((x) => /mcp/i.test(x.name) && x.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(label))
    return {
      service_key: s.service_key, kind: 'mcp', address: s.address, host: s.host, name: clip(r?.name, 200) || s.address, description: clip(r?.about, 500),
      website: clip(r?.home, 500), repository: r ? normalizeAddress(`https://github.com/${r.full}`) : null, probe_urls: [s.url],
      transport: transportOf(s), stats: null, last_listed_at: now, delisted_at: null,
    }
  })
  if (rows.length) must(await db.from('service_registry').upsert(rows, { onConflict: 'service_key', ignoreDuplicates: true, defaultToNull: false }))
  const links = [...named.values()].filter((s) => known.has(s.service_key) || fresh.includes(s)).flatMap((s) =>
    [...new Set(s.repos.map((r) => `github.com/${r.full.toLowerCase()}`))].map((native_id) => ({ source: SOURCE, native_id, service_key: s.service_key, listed_at: null, last_listed_at: now, gone_at: null })))
  if (links.length) must(await db.from('service_listings').upsert(links, { onConflict: 'source,native_id,service_key' }))
  await keepNamed(db, now)
  must(await db.from('service_sources').upsert({ source: SOURCE, read_at: started, full_read_at: started, entries: named.size }))
  return { known, fresh }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const write = mode()
  if (write && arg('owners')) throw new Error('--owners only works with --dry-run')
  await syncMakers(connect(), { write, force: !write || process.argv.includes('--force'), only: arg('owners')?.toLowerCase().split(',') })
  process.exit(0)
}
