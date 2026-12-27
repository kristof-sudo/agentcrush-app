/**
 * Every paid offer must tell a buyer what to send, and fit into a response header. The discovery library ignores
 * field names it doesn't know, so a wrong name leaves the inputs empty without an error.
 *
 * Run: npm run test:offers
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { declareDiscoveryExtension, validateDiscoveryExtension } from '@x402/extensions/bazaar'

// x402Gate.js needs the Next.js runtime, so only its table of offers is loaded here.
const source = readFileSync(new URL('../src/lib/x402Gate.js', import.meta.url), 'utf8')
const table = source.match(/const ROUTES = (\{[\s\S]*?\n\})\n/)?.[1]
assert.ok(table, 'the table of offers was not found in x402Gate.js')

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

console.log(`x402 offers: ${paths.length} offers say what to send`)
