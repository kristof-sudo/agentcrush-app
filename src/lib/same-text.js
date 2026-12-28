/**
 * Who else lists a tool server with the same name and the same description, at another address.
 *
 * AI models tend to pick a copy as readily as the original when name and text match, so this is worth knowing
 * before choosing. It never says which one is the original: often one owner lists the same tool twice, once
 * under a domain and once under a GitHub account. The compared texts are written by strangers and never passed on.
 */
import { bareName, publisherOf } from './live-check.js'
import { normalizeAddress } from './agent-address.js'

const MIN_TEXT = 20 // "MCP server" says nothing about who copied whom
const POOL = 200
const SHOWN = 5
const FRESH_MS = 10 * 60_000
const REGISTRY_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[\w.-]+$/i
const ADDRESS = /^[a-z0-9.-]+(\/[\w./~%-]*)?$/i

const idOf = (p) => `${p.type}:${p.id.toLowerCase()}`
/** What a listing is called: its title, and the last part of its registry name. */
const callings = (row, official) => new Set([row.name, ...official.map((n) => n.split('/')[1])].map(bareName).filter(Boolean))

/** @returns {{ publishers: number, is_minimum: boolean, listings: object[], summary: string } | null} null = we don't know the address, or it has no text to compare
 *  throws when our record can't be read */
export async function sameText(db, url) {
  const address = normalizeAddress(url)
  if (!address) return null
  const read = async (query) => { const { data, error } = await query; if (error) throw new Error(error.message); return data }
  const listed = () => db.from('service_registry').select('service_key, address, host, name, description').eq('kind', 'mcp').is('delisted_at', null)

  const [own] = await read(listed().eq('address', address).order('id').limit(1))
  if (!own || (own.description || '').trim().length < MIN_TEXT) return null
  const others = await read(listed().eq('description', own.description).neq('host', own.host).order('id').limit(POOL))

  const keys = [own, ...others].map((r) => r.service_key)
  const listings = others.length
    ? (await Promise.all(Array.from({ length: Math.ceil(keys.length / 100) }, (_, i) =>
        read(db.from('service_listings').select('service_key, native_id').in('service_key', keys.slice(i * 100, i * 100 + 100)).limit(1000))))).flat()
    : []
  const namesOf = (r) => listings.filter((l) => l.service_key === r.service_key && REGISTRY_NAME.test(l.native_id)).map((l) => l.native_id)

  const ownNames = namesOf(own)
  const called = callings(own, ownNames)
  const seen = new Set(ownNames.map((n) => idOf(publisherOf(n))))
  const found = []
  for (const r of others) {
    const names = namesOf(r)
    if (![...callings(r, names)].some((c) => called.has(c))) continue
    for (const registry_name of names) {
      const publisher = publisherOf(registry_name)
      if (seen.has(idOf(publisher))) continue
      seen.add(idOf(publisher))
      found.push({ registry_name, publisher, address: ADDRESS.test(r.address) ? `https://${r.address}` : null })
    }
  }
  const is_minimum = others.length === POOL
  return { publishers: found.length, is_minimum, listings: found.slice(0, SHOWN), summary: inWords(found.length, is_minimum) }
}

function inWords(n, atLeast) {
  if (!n) return 'In our copy of the official MCP registry, no other publisher lists the same name and description at another address.'
  return `${atLeast ? 'At least ' : ''}${n} other publisher${n === 1 ? '' : 's'} in the official MCP registry list${n === 1 ? 's' : ''} the same name and description at another address. ` +
    'That can be one owner with several names or a copy, and we cannot tell which. Compare the publisher with the official website of the one you mean.'
}

const cache = new Map() // address -> { at, answer: Promise }

/** For the public answer: kept for ten minutes, never throws, and null when it takes too long. */
export function sameTextSoon(db, url, ms = 2000) {
  const key = normalizeAddress(url)
  if (!key) return Promise.resolve(null)
  let known = cache.get(key)
  if (!known || Date.now() - known.at > FRESH_MS) {
    known = { at: Date.now(), answer: sameText(db, url).catch((e) => { cache.delete(key); console.error('[same-text]', e.message); return null }) }
    cache.delete(key)
    cache.set(key, known)
    if (cache.size > 500) cache.delete(cache.keys().next().value)
  }
  let timer
  return Promise.race([known.answer, new Promise((resolve) => { timer = setTimeout(resolve, ms, null) })]).finally(() => clearTimeout(timer))
}
