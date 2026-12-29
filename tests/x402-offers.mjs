/**
 * Every paid offer must tell a buyer what to send, and fit into a response header. The discovery library ignores
 * field names it doesn't know, so a wrong name leaves the inputs empty without an error.
 * The list at /.well-known/x402 and the API description must state the same offers.
 *
 * Run: npm run test:offers
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { declareDiscoveryExtension, validateDiscoveryExtension } from '@x402/extensions/bazaar'
import { OFFERS, inputsOf, templatePath } from '../src/lib/x402-offers.js'
import { GET as getManifest } from '../src/app/.well-known/x402/route.js'
import { GET as getDescription } from '../src/app/api/openapi.json/route.js'

// The table is read as text too, to see the field names before the library drops the ones it ignores.
const source = readFileSync(new URL('../src/lib/x402-offers.js', import.meta.url), 'utf8')
const table = source.match(/const OFFERS = (\{[\s\S]*?\n\})\n/)?.[1]
assert.ok(table, 'the table of offers was not found in x402-offers.js')

const KNOWN = new Set(['method', 'input', 'inputSchema', 'pathParams', 'pathParamsSchema', 'output'])
// nginx allows 4,096 bytes for all response headers. The others take about 500, and the
// price header also repeats the buyer's own address and query, so leave room for both.
const MAX_HEADER = 3000
const declared = []
const routes = new Function('declareDiscoveryExtension', 'PAY_TO', `return ${table}`)((config) => {
  declared.push(config)
  return declareDiscoveryExtension(config)
}, '0x0')

const paths = Object.keys(routes)
assert.ok(paths.length > 0)
assert.equal(declared.length, paths.length)

paths.forEach((path, i) => {
  const config = declared[i]
  for (const key of Object.keys(config)) assert.ok(KNOWN.has(key), `${path}: the library ignores "${key}"`)

  const route = routes[path]
  const quote = {
    x402Version: 2,
    error: 'Payment required',
    resource: { url: `https://agentcrush.xyz${path}`, description: route.description, mimeType: route.mimeType },
    accepts: [{
      scheme: 'exact', network: 'eip155:8453', amount: '250000', asset: `0x${'0'.repeat(40)}`, payTo: `0x${'0'.repeat(40)}`,
      maxTimeoutSeconds: 300, extra: { name: 'USD Coin', version: '2' },
    }],
    extensions: route.extensions,
  }
  const size = Buffer.from(JSON.stringify(quote)).toString('base64').length
  assert.ok(size <= MAX_HEADER, `${path}: the price header has ${size} characters, more than ${MAX_HEADER}`)

  const { info, schema } = routes[path].extensions.bazaar
  const inPath = path.includes(':')
  const group = inPath ? 'pathParams' : 'queryParams'
  const described = schema.properties.input.properties[group]
  assert.ok(described?.required?.length, `${path}: no required input is described`)
  for (const name of described.required) {
    assert.ok(described.properties[name]?.description, `${path}: "${name}" has no description`)
    assert.ok(info.input[group]?.[name], `${path}: "${name}" has no example value`)
  }
  for (const name of Object.keys(info.input[group])) {
    assert.ok(described.properties[name], `${path}: the example sends "${name}", which is not described`)
  }
  const check = validateDiscoveryExtension({ info, schema })
  assert.ok(check.valid, `${path}: ${check.errors?.join(', ')}`)
})

assert.deepEqual(paths, Object.keys(OFFERS))

const manifest = await (await getManifest()).json()
const description = await (await getDescription()).json()
assert.equal(manifest.resources.length, paths.length)
for (const [path, operations] of Object.entries(description.paths)) {
  for (const op of Object.values(operations)) assert.deepEqual(op.security, [], `${path}: must say that it needs no sign-in`)
}

for (const path of paths) {
  const price = OFFERS[path].accepts[0].price.slice(1)
  const template = templatePath(path)

  const listed = manifest.resources.find((r) => r.url === `https://agentcrush.xyz${template}`)
  assert.ok(listed, `${path}: missing from /.well-known/x402`)
  const [accept] = listed.accepts
  assert.equal(Number(accept.amount) / 1e6, Number(price), `${path}: the listed amount differs from the price`)
  assert.equal(accept.payTo, OFFERS[path].accepts[0].payTo)
  assert.deepEqual(accept.extra, { name: 'USD Coin', version: '2' }, `${path}: a wallet can't sign without these`)
  assert.ok(accept.maxTimeoutSeconds <= 300)

  const op = description.paths[template]?.get
  assert.ok(op, `${path}: missing from the API description`)
  assert.deepEqual(op['x-payment-info'], { price: { mode: 'fixed', currency: 'USD', amount: price }, protocols: [{ x402: {} }] })
  assert.ok(op.summary.includes(`$${price}`), `${path}: the summary states another price`)
  assert.match(op.responses[402].description, /^Payment Required/)
  assert.ok(op.responses[200].content['application/json'].schema.properties, `${path}: the answer is not described`)
  const { in: place, properties, required } = inputsOf(path)
  assert.deepEqual(op.parameters.map((p) => p.name).sort(), Object.keys(properties).sort(), `${path}: the inputs differ`)
  for (const p of op.parameters) {
    assert.equal(p.in, place)
    assert.equal(p.required === true, required.includes(p.name), `${path}: "${p.name}" is required in one place only`)
    if (p.required) assert.ok(p.example, `${path}: "${p.name}" has no example`)
  }
}
const paidInDescription = Object.values(description.paths).filter((p) => p.get?.['x-payment-info'] || p.get?.tags?.includes('paid'))
assert.equal(paidInDescription.length, paths.length, 'the API description has a paid operation that is not an offer')

console.log(`x402 offers: ${paths.length} offers say what to send, the same in all three places`)
