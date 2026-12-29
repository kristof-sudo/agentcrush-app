/**
 * The usual price of a kind of paid service.   node tests/usual-price.mjs
 */
import assert from 'node:assert/strict'
import { compare, kindAsked, kindOfOffer, KINDS, mainDomain, priceOf, pricesPerSeller, rangeOf, readPrice, readUsualPrices } from '../src/lib/usual-price.js'

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const offer = (amount, more) => [{ scheme: 'exact', network: 'eip155:8453', asset: USDC, amount: String(amount), ...more }]

assert.equal(priceOf(offer(5000)), 0.005)
assert.equal(priceOf([{ network: 'base', asset: USDC, scheme: 'exact', maxAmountRequired: '10000' }]), 0.01)
assert.equal(priceOf(offer(5000, { scheme: 'upto' })), null, 'a maximum is not a price')
assert.equal(priceOf(offer(5000, { network: 'eip155:84532' })), null, 'test money')
assert.equal(priceOf(offer(5000, { asset: '0x1' })), null, 'another currency')
assert.equal(priceOf(null), null)

assert.deepEqual(kindOfOffer('Fetch a public web page and return it as clean Markdown'), ['read-web-page'])
assert.deepEqual(kindOfOffer('Bulk web search: run up to 5 queries in one paid call'), [])
assert.deepEqual(kindOfOffer('Honeypot check for an EVM token: can it be sold?'), ['token-safety'])
assert.deepEqual(kindOfOffer('Live gas price in gwei for Base'), ['gas-price'])
assert.deepEqual(kindOfOffer('Space weather forecast'), [])
assert.deepEqual(kindOfOffer(null), [])

for (const [said, kind] of [['web-search', 'web-search'], ['Web Search', 'web-search'], ['search the web for news', 'web-search'], ['scrape a website', 'read-web-page'], ['price of bitcoin', 'token-price'], ['is this token safe', 'token-safety'], ['gas on Base', 'gas-price'], ['weather in Budapest', 'weather'], ['generate an image', undefined], ['', undefined]]) {
  assert.equal(kindAsked(said)?.kind, kind, said)
}
for (const k of KINDS) assert.equal(kindAsked(k.kind).kind, k.kind)

for (const [host, domain] of [['api.shop.com', 'shop.com'], ['shop.com', 'shop.com'], ['a.shop.com.br', 'shop.com.br'], ['a.vercel.app', 'a.vercel.app'], ['x.joe.workers.dev', 'joe.workers.dev'], ['b.up.railway.app', 'b.up.railway.app'], ['10.0.0.1:8080', '10.0.0.1']]) {
  assert.equal(mainDomain(host), domain, host)
}
assert.deepEqual(pricesPerSeller([
  { domain: 'a.com', wallet: '0x1', price: 1 }, { domain: 'b.com', wallet: '0x1', price: 3 }, // one wallet, two domains
  { domain: 'b.com', wallet: '0x2', price: 5 }, // and one domain, two wallets
  { domain: 'c.com', wallet: '0x3', price: 7 }, { domain: 'd.com', wallet: '', price: 9 }, { domain: 'e.com', wallet: '', price: 9 },
]).sort(), [3, 7, 9, 9])

assert.equal(rangeOf(Array(19).fill(0.01)).usual, null, 'too few sellers')
assert.match(rangeOf([...Array(10).fill(0.001), ...Array(10).fill(1)]).reason, /far apart/)
const flood = [...Array.from({ length: 20 }, (_, i) => ({ domain: `s${i}.example`, wallet: `0x${i}`, price: 0.01 })), ...Array.from({ length: 500 }, () => ({ domain: 'loud.example', wallet: '0xff', price: 5 }))]
assert.deepEqual(rangeOf(pricesPerSeller(flood)).usual, { currency: 'USD', from: 0.01, to: 0.01, middle: 0.01 }, 'one seller with 500 offers counts once')

assert.deepEqual([readPrice('$0.05'), readPrice('0.05'), readPrice(''), readPrice('cheap'), readPrice('-1'), readPrice('0')], [0.05, 0.05, undefined, null, null, null])
const usual = { from: 0.004, to: 0.01, middle: 0.005 }
assert.deepEqual([0.001, 0.004, 0.01, 0.05].map((p) => compare(p, usual).position), ['below', 'inside', 'inside', 'above'])
assert.equal(compare(0.05, usual).times_the_middle, 10)
assert.equal(compare(0.05, null), null)

// A stand-in for the database that pages like the real one.
const NOW = Date.parse('2027-01-02T08:00:00Z')
const row = (id, more) => ({ id, resource_url: `https://s${id}-shop.example/search`, description: 'Web search: ranked results', accepts: offer(5000), quality: { l30DaysUniquePayers: 5 }, last_seen_at: '2027-01-02T05:40:00+00:00', ...more })
const fake = (rows, error = null) => ({ from: () => { let after = 0; const q = { select: () => q, is: () => q, gte: () => q, order: () => q, gt: (_, v) => { after = v; return q }, limit: async (n) => ({ data: error ? null : rows.filter((r) => r.id > after).slice(0, n), error }) }; return q } })
const rows = Array.from({ length: 1500 }, (_, i) => row(i + 1))
rows[0] = row(1, { quality: { l30DaysUniquePayers: 2 } })
rows[1] = row(2, { resource_url: 'not an address' })
const read = await readUsualPrices(fake(rows), NOW)
const search = read.kinds.find((k) => k.kind === 'web-search')
assert.equal(search.sellers_counted, 1498)
assert.equal(search.usual.middle, 0.005)
assert.equal(read.kinds.find((k) => k.kind === 'weather').usual, null)
await assert.rejects(readUsualPrices(fake(rows), NOW + 5 * 86400e3), /too old/)
await assert.rejects(readUsualPrices(fake([]), NOW), /empty/)
await assert.rejects(readUsualPrices(fake(null, { message: 'down' }), NOW), /down/)

console.log('usual price: all checks passed')
