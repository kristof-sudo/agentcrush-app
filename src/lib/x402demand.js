/**
 * x402demand.js — live x402 demand leaderboard from Coinbase CDP Bazaar.
 *
 * Pulls the public CDP Bazaar discovery index, aggregates by host into "funded
 * operators" (services already taking x402 payments), ranks by unique paying
 * wallets, and keeps those active within `days`. This is the demand-side map of
 * the agent economy — who already spends/earns money via x402 — which nobody
 * else publishes. Shared by tools/x402-demand-radar.mjs and /api/x402/demand/v1.
 *
 * Fetch + aggregate. No DB, no auth. Only write: a cache snapshot file
 * (os.tmpdir() or AGENTCRUSH_CACHE_DIR) so restarts don't force a cold fetch.
 */

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const ENDPOINT = 'https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources'

export function hostOf(u) {
  try {
    return new URL(u).host
  } catch {
    return String(u).slice(0, 60)
  }
}

// x402 is multi-chain: each resource's accepts[].network names the chain it
// settles on. Map the common (scheme:network) ids to human chain labels.
const CHAIN_LABELS = {
  'eip155:8453': 'Base',
  base: 'Base',
  'eip155:1': 'Ethereum',
  'eip155:137': 'Polygon',
  'eip155:42161': 'Arbitrum',
  'eip155:10': 'Optimism',
  'eip155:43114': 'Avalanche',
  'eip155:56': 'BNB',
  'eip155:480': 'World Chain',
  'eip155:196': 'X Layer',
  'cosmos:noble-1': 'Noble',
  'hyperliquid:mainnet': 'Hyperliquid',
  'stellar:pubnet': 'Stellar',
  'lightning:mainnet': 'Lightning',
  'stripe:live': 'Stripe',
}
// Known testnets — excluded from the demand leaderboard (no real economic signal).
const TESTNETS = new Set([
  'eip155:84532', 'eip155:80002', 'eip155:11155111', 'solana:devnet', 'solana:testnet', 'base-sepolia',
])

export function chainLabel(network) {
  if (!network) return 'Unknown'
  if (CHAIN_LABELS[network]) return CHAIN_LABELS[network]
  if (network.startsWith('solana:') || network === 'solana') return 'Solana'
  const m = network.match(/^eip155:(\d+)$/)
  if (m) return `EVM:${m[1]}`
  return network.split(':')[0] || network
}

export function isTestnet(network) {
  return TESTNETS.has(network)
}

/** Distinct mainnet chains a resource settles on (labels). */
export function chainsOf(resource) {
  const nets = (resource.accepts || []).map((a) => a.network).filter((n) => n && !isTestnet(n))
  return [...new Set(nets.map(chainLabel))]
}

/** GET or POST if the seller says how the offer is called, otherwise null. x402 v2 says it once, v1 per price. */
export function methodOf(resource) {
  const said = [resource.extensions?.bazaar?.info?.input, ...(resource.accepts || []).map((a) => a?.outputSchema?.input)]
    .map((input) => String(input?.method || '').toUpperCase()).find(Boolean)
  return said === 'GET' || said === 'POST' ? said : null
}

/** Minimal projection of a Bazaar resource — everything ranking needs, nothing else. */
function slim(r) {
  const q = r.quality || {}
  return {
    resource: r.resource,
    serviceName: r.serviceName || null,
    tags: Array.isArray(r.tags) ? r.tags.slice(0, 12) : [],
    accepts: (r.accepts || []).map((a) => ({ network: a.network })),
    method: methodOf(r),
    quality: {
      l30DaysUniquePayers: q.l30DaysUniquePayers,
      l30DaysTotalCalls: q.l30DaysTotalCalls,
      lastCalledAt: q.lastCalledAt,
    },
  }
}

async function fetchPage(offset, limit) {
  let lastErr
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${ENDPOINT}?limit=${limit}&offset=${offset}`, {
        headers: { Accept: 'application/json' },
      })
      if (!res.ok) throw new Error(`CDP Bazaar HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr
}

/**
 * Fetch the full live Bazaar index (paginated, bounded concurrency).
 * Page 0 tells us the total; the remaining pages are fetched `concurrency` at a
 * time. Sequential paging took ~50s for 40 pages on the VPS and stopped at
 * 40,000 resources; parallel paging covers the whole index (~47K, 2026-12-08)
 * in a few seconds. maxPages is only a safety cap.
 */
export async function fetchBazaarIndex({ maxPages = 300, concurrency = 2, limit = 500 } = {}) {
  const first = await fetchPage(0, limit)
  const total = first.pagination?.total ?? null
  const pageSize = (first.items || []).length || limit
  const seen = new Set()
  const all = []
  // Keep only the fields rankOperators/chainsOf read. Full Bazaar records carry
  // input/output schemas (~KBs each); holding 40k of them blew the Node heap
  // (build OOM on /x402-demand + repeated runtime OOM restarts on the 1GB VPS).
  const add = (items) => {
    for (const r of items || []) {
      if (!r?.resource || seen.has(r.resource)) continue // pages can shift while we read
      seen.add(r.resource)
      all.push(slim(r))
    }
  }
  add(first.items)
  if (total != null && pageSize > 0) {
    const offsets = []
    for (let o = pageSize; o < total && offsets.length < maxPages - 1; o += pageSize) offsets.push(o)
    let next = 0
    const worker = async () => {
      while (next < offsets.length) {
        const body = await fetchPage(offsets[next++], pageSize)
        add(body.items)
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, offsets.length) }, worker))
  }
  return { items: all, total }
}

/**
 * Aggregate raw resources into ranked funded operators.
 * payers can't be summed across a host's endpoints (same wallet recurs), so we
 * take the peak unique-payer count as the host's reach; calls are summed.
 * `asOf` is when the items were read. The window ends there, not now: a cached
 * index can be hours old, and counting back from now would drop operators that
 * were active when it was read.
 */
export function rankOperators(items, { days = 14, top = 25, chain = null, asOf = Date.now() } = {}) {
  const cutoff = new Date(asOf).getTime() - days * 86400000
  const byHost = {}
  const chainTotals = {} // label -> { resources, payers }
  let scanned = 0
  for (const r of items) {
    const q = r.quality || {}
    const payers = +(q.l30DaysUniquePayers || 0)
    const calls = +(q.l30DaysTotalCalls || 0)
    const last = q.lastCalledAt ? Date.parse(q.lastCalledAt) : 0
    if (payers <= 0 || last < cutoff) continue
    const chains = chainsOf(r)
    if (chain && !chains.includes(chain)) continue // chain filter
    scanned += 1
    for (const c of chains) {
      const ct = (chainTotals[c] ||= { resources: 0, payers: 0 })
      ct.resources += 1
      ct.payers = Math.max(ct.payers, payers)
    }
    const h = hostOf(r.resource)
    const o = (byHost[h] ||= {
      host: h,
      name: r.serviceName || null,
      peak_payers: 0,
      calls_30d: 0,
      resources: 0,
      last_called: 0,
      tags: new Set(),
      chains: new Set(),
    })
    o.peak_payers = Math.max(o.peak_payers, payers)
    o.calls_30d += calls
    o.resources += 1
    o.last_called = Math.max(o.last_called, last)
    if (!o.name && r.serviceName) o.name = r.serviceName
    for (const t of r.tags || []) o.tags.add(t)
    for (const c of chains) o.chains.add(c)
  }
  const operators = Object.values(byHost)
    .map((o) => ({
      host: o.host,
      name: o.name,
      unique_payers: o.peak_payers,
      calls_30d: o.calls_30d,
      endpoints: o.resources,
      last_active: new Date(o.last_called).toISOString().slice(0, 10),
      chains: [...o.chains],
      tags: [...o.tags].slice(0, 6),
    }))
    .sort((a, b) => b.unique_payers - a.unique_payers)
    .slice(0, top)
  const chain_breakdown = Object.entries(chainTotals)
    .map(([label, v]) => ({ chain: label, resources: v.resources, peak_payers: v.payers }))
    .sort((a, b) => b.resources - a.resources)
  return { operators, active_resources: scanned, chain_breakdown }
}

// In-process cache of the slim Bazaar index. A cold fetch is ~50 pages (a few
// seconds with parallel paging; it was ~50s sequential), and on the VPS nothing
// honours the route's s-maxage (that was Vercel's edge). So: keep the last
// index for 1h, serve it stale while one background refresh runs, and dedupe
// concurrent cold fetches. Only the slim records are held (see slim()).
//
// The site process restarts (deploys, memory restarts), and every restart used
// to make the next caller wait for a full cold fetch — 49–58s measured on the
// VPS (2026-12-08/09), longer than most agent HTTP timeouts. So each refresh
// also writes a disk snapshot (~15MB JSON, resources with paying wallets — the
// only ones rankOperators can use), and a cold process serves that snapshot
// (if <24h old) while it refreshes in the background.
const INDEX_TTL_MS = 60 * 60 * 1000
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000
const indexCache = new Map() // maxPages -> { at, value, inflight, diskTried }

function snapshotPath(maxPages) {
  const dir = process.env.AGENTCRUSH_CACHE_DIR || os.tmpdir()
  return path.join(dir, `agentcrush-x402-demand-index-${maxPages}.json`)
}

async function readSnapshot(maxPages) {
  try {
    const snap = JSON.parse(await fs.readFile(snapshotPath(maxPages), 'utf8'))
    if (!snap?.at || !Array.isArray(snap.items)) return null
    if (Date.now() - snap.at > SNAPSHOT_MAX_AGE_MS) return null
    return snap
  } catch {
    return null
  }
}

async function writeSnapshot(maxPages, at, value) {
  try {
    const items = value.items.filter((r) => +(r.quality?.l30DaysUniquePayers || 0) > 0)
    const file = snapshotPath(maxPages)
    const tmp = `${file}.${process.pid}.tmp`
    await fs.writeFile(tmp, JSON.stringify({ at, total: value.total, scanned: value.items.length, items }))
    await fs.rename(tmp, file)
  } catch {
    // best effort — the in-memory cache still works without it
  }
}

async function cachedBazaarIndex({ maxPages }) {
  const entry = indexCache.get(maxPages) || {}
  indexCache.set(maxPages, entry)
  const refresh = () => {
    if (!entry.inflight) {
      entry.inflight = fetchBazaarIndex({ maxPages })
        .then((value) => {
          entry.value = value
          entry.at = Date.now()
          writeSnapshot(maxPages, entry.at, value)
          return value
        })
        .finally(() => {
          entry.inflight = null
        })
    }
    return entry.inflight
  }
  if (!entry.value && !entry.diskTried) {
    entry.diskTried = true
    const snap = await readSnapshot(maxPages)
    if (snap && !entry.value) {
      entry.value = { items: snap.items, total: snap.total, scanned: snap.scanned }
      entry.at = snap.at
      refresh().catch(() => {}) // snapshot is older than this process; refresh behind it
    }
  }
  if (entry.value) {
    if (Date.now() - entry.at > INDEX_TTL_MS) refresh().catch(() => {}) // stale-while-revalidate
    return { ...entry.value, fetched_at: new Date(entry.at).toISOString() }
  }
  const value = await refresh()
  return { ...value, fetched_at: new Date(entry.at).toISOString() }
}

/** What the demand list shows and what it can't. The page and the API say the same. */
export const DEMAND_METHODOLOGY = {
  coverage:
    'A live view of one reading of Coinbase\'s x402 catalog (CDP Bazaar), taken at the time given with it (bazaar_fetched_at). It shows no history and no trend.',
  sample:
    'Only offers listed in that catalog, so x402 services outside it are missing. Known test networks are left out. An offer counts if Coinbase reports at least one paying wallet in the last 30 days and its last call is inside the activity window (window_days, 14 unless you ask for another). Offers are grouped into operators by host name.',
  unique_payers:
    'Paying wallets as Coinbase reports them for one offer over 30 days (l30DaysUniquePayers). For an operator we show its offer with the most. That is not its number of customers: we can\'t tell whether the same wallet paid for several offers, and a wallet is not a person or a business.',
  calls_30d:
    'The sum of Coinbase\'s 30-day call counts (l30DaysTotalCalls) over the operator\'s counted offers. We did not check them on the blockchain. They can include tests and the operator\'s own wallets.',
  missing_operators:
    'An operator that is missing may have had no call inside the window, may rank below the end of the list, or may have left the catalog. This list can\'t tell which, and a missing operator is not proof of a closed business.',
  blockchain_record:
    'Our daily records on Base cover the agents we track and the nightly check of tools and paid services. They do not cover the payers and calls on this page.',
}

/** Convenience: fetch + rank in one call. */
export async function demandLeaderboard({ days = 14, top = 25, maxPages = 300, chain = null } = {}) {
  const { items, total, scanned, fetched_at } = await cachedBazaarIndex({ maxPages })
  const { operators, active_resources, chain_breakdown } = rankOperators(items, { days, top, chain, asOf: fetched_at })
  return {
    source: 'coinbase-cdp-bazaar',
    window_days: days,
    chain: chain || 'all',
    resources_scanned: scanned ?? items.length,
    resources_total: total,
    bazaar_fetched_at: fetched_at,
    active_resources,
    chain_breakdown,
    operators,
  }
}
