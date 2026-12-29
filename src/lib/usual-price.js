/**
 * What a kind of paid service usually costs, from the prices sellers list in Coinbase's x402 catalog.
 *
 * Rules:
 * - Only offers that at least 3 different wallets paid in the last 30 days count. Most listed
 *   offers have almost none, and with them included prices of the same kind are spread much wider.
 * - A seller counts once, with the middle of its prices for that kind, so nobody can move the result with many
 *   offers or many addresses. Addresses under one main domain, or paid into one wallet, are one seller.
 * - Fixed prices in USDC on Base only.
 * - No range is given when too few sellers count, or when their prices are too far apart to call any of them usual.
 * - It is a price comparison. It says nothing about quality.
 */
export const MIN_PAYERS = 3
export const MIN_SELLERS = 20
export const MIN_NEAR_PCT = 60

const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
const HEAD = 110 // sellers say what they sell first; later words are often search terms
const PAGE = 1000
const FRESH_MS = 6 * 60 * 60 * 1000
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000

// `is` finds the kind in the opening words of a description, `not` leaves out bigger or different jobs.
// `asked` maps an agent's own words to the kind.
export const KINDS = [
  {
    kind: 'read-web-page',
    what: 'Read one public web page and return its text or Markdown',
    is: /(url|web ?page|website|any page|html|site)\b.{0,50}\b(markdown|text)\b|\b(scrape|read|fetch|crawl) (a|any|the|one)?\s*(single |public |live )*(web ?)?(page|url|site|website)/i,
    not: /\b(pdf|docx|ocr|bulk|batch|up to \d+ (urls|pages)|audit|seo|summar\w+|screenshot|image|youtube|robots|sitemap|broken|email|phone|monitor|change|diff|risk|scam|phish\w*|qr code|transcript)\b/i,
    asked: /\b(scrap\w*|crawl\w*|markdown|(read|fetch|extract)\b.*\b(page|url|site|website))\b/i,
  },
  {
    kind: 'web-search',
    what: 'One web search, returning a list of results',
    is: /\bweb search\b|\bsearch the (web|internet)\b|\bgoogle (web )?search\b|\bserp\b/i,
    not: /\b(bulk|batch|prepaid|no live web search|x402 (endpoints?|api)|endpoint selection|recommender|suggest\w*|autocomplete|rank(ing)? (check|track)\w*|answer|composed|deep|images?|maps|shopping|scholar|keyword volume)\b/i,
    asked: /\b((web|internet|google)\b.*\bsearch|search\b.*\b(web|internet)|serp)\b/i,
  },
  {
    kind: 'token-price',
    what: 'The current price of a crypto token',
    is: /\b(crypto\w*|token|coin|btc|bitcoin|eth|ethereum|solana)\b.{0,20}\bprices?\b|\bprices? (of|for) (any|a|one)?\s*(crypto\w*|token|coin|btc|bitcoin|eth)/i,
    not: /\b(forecast\w*|predict\w*|histor\w*|candles?|ohlc\w*|signals?|sentiment|gas|news|polymarket|alerts?|analysis|analytics|liquidat\w*|arbitrage|odds|impact|swap|quote|llm|per-million|context|snapshot|volatil\w*|technical|attestation|signed)\b/i,
    asked: /\b(crypto\w*|token|coin|btc|bitcoin|eth|ethereum|solana)\b.*\bprices?\b|\bprices?\b.*\b(crypto\w*|token|coin|btc|bitcoin|eth|ethereum|solana)\b/i,
  },
  {
    kind: 'token-safety',
    what: 'Check a crypto token for traps before buying (honeypot, rug pull)',
    is: /\bhoneypot\b|\brug ?(pull|check)\w*|\btoken (safety|security|risk|scan\w*)\b|\bcontract (safety|security|risk) (check|scan|score)/i,
    not: /\b(bulk|batch|wallet|portfolio|audit report|deep|mcp|prompt|threat intelligence|x402 (endpoint|seller))\b/i,
    asked: /\b(honeypot|rug|token\b.*\b(safe\w*|security|risk|scam)|(safe\w*|risk|scam)\b.*\btoken)\b/i,
  },
  {
    kind: 'gas-price',
    what: 'The current network fee on a blockchain',
    is: /\bgas (price|fee|tracker|estimate)s?\b|\bcurrent gas\b/i,
    not: /\b(natural gas|gasoline|electricity|bundle|histor\w*|oil|station|simulat\w*)\b/i,
    asked: /\bgas\b|\bnetwork fees?\b/i,
  },
  {
    kind: 'weather',
    what: 'Current weather or a forecast for one place',
    is: /\b(current|weather) (weather|forecast|conditions)\b|\bweather (api|now|by|at|for)\b/i,
    not: /\b(space|aviation|airport|metar|marine|histor\w*|alerts?|risk|farm|window|go\/no-go|archive|solar|activity|activities|index|polymarket|decision|trip)\b/i,
    asked: /\bweather\b/i,
  },
]

export const kindOfOffer = (description) => {
  const head = String(description || '').replace(/\s+/g, ' ').slice(0, HEAD)
  return KINDS.filter((k) => k.is.test(head) && !k.not.test(head)).map((k) => k.kind)
}

/** The kind an agent means: our own name for it, or the job in its own words. */
export function kindAsked(text) {
  const said = String(text || '').trim().toLowerCase()
  return KINDS.find((k) => k.kind === said || k.kind === said.replace(/[\s_]+/g, '-')) || KINDS.find((k) => k.asked.test(said)) || null
}

// Under these, every subdomain is somebody else.
const SHARED = /(^|\.)((vercel|fly|web|netlify|deno|replit|pages|lovable|railway|up\.railway)\.(app|dev)|netlify\.app|onrender\.com|herokuapp\.com|run\.app|github\.io|pages\.dev|repl\.co|replit\.(app|dev)|deno\.(dev|net)|fly\.dev|duckdns\.org|synology\.me|ngrok(-free)?\.(app|dev|io)|trycloudflare\.com|amazonaws\.com|azurewebsites\.net|hf\.space|modal\.run|grok\.bot|sslip\.io|nip\.io)$/

/** The part of an address that one seller owns: api.shop.com -> shop.com, but a.vercel.app stays whole. */
export function mainDomain(host) {
  const name = host.toLowerCase().replace(/:\d+$/, '')
  if (SHARED.test(name) || /^[\d.]+$/.test(name)) return name
  const parts = name.split('.')
  const long = name.endsWith('.workers.dev') || /\.(com|co|net|org|gov|ac)\.[a-z]{2}$/.test(name) // x.account.workers.dev, shop.com.br
  return parts.slice(long ? -3 : -2).join('.')
}

const fixedOffer = (accepts) => (Array.isArray(accepts) ? accepts : []).find((a) =>
    (a?.network === 'eip155:8453' || a?.network === 'base') && String(a.asset || '').toLowerCase() === USDC_BASE && (a.scheme || 'exact') === 'exact')

/** The fixed price in dollars of a catalog entry, or null. Also reads version 1 entries. */
export function priceOf(accepts) {
  const offer = fixedOffer(accepts)
  const raw = String(offer?.amount ?? offer?.maxAmountRequired ?? '')
  return /^\d{1,15}$/.test(raw) && Number(raw) > 0 ? Number(raw) / 1e6 : null
}

const at = (sorted, share) => sorted[Math.round(share * (sorted.length - 1))]
const middle = (values) => {
  const s = [...values].sort((a, b) => a - b)
  const half = s.length >> 1
  return s.length % 2 ? s[half] : (s[half - 1] + s[half]) / 2
}
const usd = (n) => Number(n.toPrecision(3))

/** Offers {domain, wallet, price} -> one middle price per seller. */
export function pricesPerSeller(offers) {
  const parent = new Map()
  const root = (x) => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x }
  const names = (o) => [`d:${o.domain}`, o.wallet ? `w:${o.wallet}` : `d:${o.domain}`]
  for (const o of offers) {
    const [a, b] = names(o).map(root)
    parent.set(a, b)
    if (!parent.has(b)) parent.set(b, b)
  }
  const sellers = new Map()
  for (const o of offers) {
    const seller = root(names(o)[0])
    if (!sellers.has(seller)) sellers.set(seller, [])
    sellers.get(seller).push(o.price)
  }
  return [...sellers.values()].map(middle)
}

/** One price per seller -> the usual range, or the reason there is none. */
export function rangeOf(sellerPrices) {
  const prices = [...sellerPrices].sort((a, b) => a - b)
  if (prices.length < MIN_SELLERS) return { usual: null, sellers_counted: prices.length, reason: 'too few sellers with buyers' }
  const mid = middle(prices)
  const near = Math.round((prices.filter((p) => p >= mid / 2 && p <= mid * 2).length / prices.length) * 100)
  if (near < MIN_NEAR_PCT) return { usual: null, sellers_counted: prices.length, reason: 'prices are too far apart' }
  return {
    usual: { currency: 'USD', from: usd(at(prices, 0.25)), to: usd(at(prices, 0.75)), middle: usd(mid) },
    sellers_counted: prices.length,
    within_half_to_double_pct: near,
  }
}

/** Catalog rows -> Map(kind -> offers). */
function collect(byKind, rows) {
  for (const row of rows) {
    if (!(Number(row.quality?.l30DaysUniquePayers) >= MIN_PAYERS)) continue
    const price = priceOf(row.accepts)
    if (price === null) continue
    let host
    try { host = new URL(row.resource_url).host } catch { continue }
    for (const kind of kindOfOffer(row.description)) {
      byKind.get(kind).push({ domain: mainDomain(host), wallet: String(fixedOffer(row.accepts).payTo || '').toLowerCase(), price })
    }
  }
}

/** All kinds, read from our daily copy of the catalog. */
export async function readUsualPrices(db, now = Date.now()) {
  const byKind = new Map(KINDS.map((k) => [k.kind, []]))
  let last = 0, seen = ''
  for (;;) {
    const { data, error } = await db
      .from('bazaar_resources')
      .select('id, resource_url, description, accepts, quality, last_seen_at')
      .is('removed_at', null)
      .gte('quality->l30DaysUniquePayers', MIN_PAYERS)
      .gt('id', last)
      .order('id', { ascending: true })
      .limit(PAGE)
    if (error) throw new Error(error.message)
    collect(byKind, data)
    for (const row of data) if (row.last_seen_at > seen) seen = row.last_seen_at
    if (data.length < PAGE) break
    last = data[data.length - 1].id
  }
  if (!seen || now - Date.parse(seen) > MAX_AGE_MS) throw new Error(`the catalog copy is too old (${seen || 'empty'})`)
  return { prices_read_at: new Date(seen).toISOString(), kinds: KINDS.map(({ kind, what }) => ({ kind, what, ...rangeOf(pricesPerSeller(byKind.get(kind))) })) }
}

let kept = null
let reading = null
/** The same, kept for 6 hours: the catalog copy changes once a day. An older answer is given while a new one is read. */
export function usualPrices(db) {
  if (!kept || Date.now() - kept.at > FRESH_MS) {
    reading ??= readUsualPrices(db)
      .then((value) => { kept = { at: Date.now(), value }; return value })
      .finally(() => { reading = null })
    if (!kept) return reading
    reading.catch((e) => console.error('[usual-price]', e.message))
  }
  return Promise.resolve(kept.value)
}

/** "$0.05" or "0.05" -> 0.05; undefined when nothing was sent, null when it isn't a price. */
export function readPrice(text) {
  if (text === null || text === undefined || text === '') return undefined
  const m = String(text).trim().match(/^\$?(\d{1,6}(?:\.\d{1,8})?)$/)
  return m && Number(m[1]) > 0 ? Number(m[1]) : null
}

/** Where a quoted price stands against the usual range. */
export function compare(price, usual) {
  if (!usual) return null
  return {
    price,
    position: price < usual.from ? 'below' : price > usual.to ? 'above' : 'inside',
    times_the_middle: Number((price / usual.middle).toPrecision(2)),
  }
}
