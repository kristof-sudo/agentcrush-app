/**
 * Daily record of tools and paid services: identity, checks, politeness, fingerprint.
 *   node tests/services.mjs
 * With a disposable database behind PostgREST (never production, it writes) it also runs the whole
 * job:  SERVICES_TEST_DB=1 SUPABASE_URL=http://localhost:3999 SUPABASE_SERVICE_ROLE_KEY=x node tests/services.mjs
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createSocket } from 'node:dgram'
import os from 'node:os'
import http from 'node:http'
import { mcpService, serviceDayRoot, STATES as S, REASONS as R, STATE_NAMES } from '../src/lib/serviceRecord.js'
import { isPublicIp, request, setServers } from '../runtime/services/http.mjs'
import { paymentChallenges, probe } from '../runtime/services/probes.mjs'
import { providerOf, runPolitely } from '../runtime/services/pool.mjs'
import { addressesIn, isToolServer, ownDomains, syncMakers } from '../runtime/services/makers.mjs'
import { groupDirectory, groupOffers, servicesOf } from '../runtime/services/sync.mjs'
import { methodOf } from '../src/lib/x402demand.js'

// ── identity ──
assert.equal(mcpService('https://Example.com/mcp/').service_key, mcpService('https://example.com/mcp').service_key)
assert.notEqual(mcpService('https://example.com/mcp?server=a').service_key, mcpService('https://example.com/mcp?server=b').service_key)
for (const bad of ['https://{tenant}.example.com/mcp', 'https://u:p@example.com/', 'ftp://example.com', 'nonsense', null]) assert.equal(mcpService(bad), null)

const META = 'io.modelcontextprotocol.registry/official'
const entry = { server: { name: 'com.example/a', title: 'A', repository: { url: 'https://github.com/x/y.git' }, remotes: [{ type: 'streamable-http', url: 'https://example.com/mcp' }, { type: 'sse', url: 'https://{t}.example.com/sse' }] }, _meta: { [META]: { status: 'active', publishedAt: '2026-01-01T00:00:00Z' } } }
const [found, ...rest] = servicesOf(entry, 'now')
assert.equal(rest.length, 0)
assert.deepEqual([found.service.name, found.service.host, found.listing.native_id], ['A', 'example.com', 'com.example/a'])
assert.equal(servicesOf({ ...entry, _meta: { [META]: { status: 'deleted' } } }, 'now').length, 0)

const offers = groupOffers([1, 9, 5, 7].map((n) => ({ resource: `https://pay.example/${n}`, serviceName: 'Pay', method: n === 7 ? 'POST' : null, quality: { l30DaysUniquePayers: n, l30DaysTotalCalls: n * 2 } })), 'now')
assert.equal(offers.length, 1)
assert.deepEqual(offers[0].probe_urls, ['https://pay.example/9', 'https://pay.example/7', 'https://pay.example/5'])
assert.deepEqual(offers[0].stats.methods, [null, 'POST', null])
assert.deepEqual([offers[0].stats.offers, offers[0].stats.peak_payers_30d, offers[0].stats.calls_30d], [4, 9, 44])

// ── tool servers that makers name in their own repositories ──
assert.deepEqual(addressesIn(`[add](https://mcp.maker.example/mcp/?key=YOUR_API_KEY), \`https://api.maker.example/v1/sse\`, **https://mcp.maker.example/mcp**
  https://{team}.maker.example/mcp https://maker.example/mcp/$ID https://maker.example/mcp/YOUR-WORKSPACE-ID https://maker.example/mcp/logo.png https://mcp.maker.example/.well-known/mcp https://maker.example/pricing`).map((s) => s.url), ['https://mcp.maker.example/mcp', 'https://api.maker.example/v1/sse'])
{
  const own = ownDomains(new Map([['maker-ai', ['https://pypi.example/p/maker', 'https://mcp-use.com']], ['other', ['https://www.othersite.example/en', 'https://pypi.example/p/o']], ['third', ['pypi.example']]]))
  assert.deepEqual([['maker-ai', 'mcp.maker.example'], ['other', 'mcp.othersite.example'], ['other', 'mcp.maker.example'], ['other', 'pypi.example'], ['maker-ai', 'calm-river-4x2ab.run.mcp-use.com'], ['stripe-labs', 'mcp.stripe.com']].map(([o, h]) => own(o, h)), [true, true, false, false, false, false])
}
assert.deepEqual([{ state: S.working, http_status: 200 }, { state: S.login, http_status: 401 }, { state: S.login, http_status: 403 }, { state: S.answers, http_status: 200 }].map(isToolServer), [true, true, false, false])
// the second payment directory: one service per host, no address that can't be called or could start something
{
  const at = (name, serviceUrl, endpoints, more) => ({ name, serviceUrl, status: 'active', integration: 'third-party', endpoints: endpoints.map(([method, path, amount]) => ({ method, path, payment: amount === undefined ? null : amount === 'open' ? { intent: 'session' } : { amount } })), ...more })
  const got = groupDirectory([
    at('DeepL', 'https://deepl.mpp.reseller.example', [['POST', '/translate', '100'], ['POST', '/send-mail', '5'], ['GET', '/free'], ['GET', '/v/:id', '5'], ['GET', '/usage', 'open'], ['GET', '/zero', '0'], ['GET', '/rate', '7']], { provider: { name: 'Reseller' } }),
    at('Shop', 'https://api.shop.example/', [['POST', '/order', '9']]),
    at('One', 'https://many.example/a', [['GET', '/x', '1']], { provider: { name: 'Many' } }), at('Two', 'https://many.example/b', [['GET', '/y', '1']]),
    at('Shop data', 'https://data.shop.example', [], { provider: { name: 'Shop' }, endpoints: [{ method: 'GET', path: '/card', description: 'Order a prepaid card', payment: { amount: '9' } }, { method: 'GET', path: '/jobs', description: 'Search job posts', payment: { amount: '9' } }] }),
    at('Gone', 'https://gone.example', [], { status: 'deprecated' }), at('Plain', 'http://plain.example', []),
  ], 'now')
  assert.deepEqual(got.map((g) => [g.service_key, g.name, g.probe_urls.map((u) => new URL(u).pathname), g.stats.methods]), [
    ['mpp:deepl.mpp.reseller.example', 'DeepL, through reseller.example', ['/rate', '/usage', '/translate'], ['GET', 'GET', 'POST']],
    ['mpp:api.shop.example', 'Shop', [], []],
    ['mpp:many.example', 'many.example (2 services)', ['/a/x', '/b/y'], ['GET', 'GET']],
    ['mpp:data.shop.example', 'Shop data', ['/jobs'], ['GET']],
  ])
}

// ── never call our own network ──
for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '172.20.0.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::']) assert.equal(isPublicIp(ip), false, ip)
for (const ip of ['8.8.8.8', '104.16.0.1', '2606:4700::1111']) assert.equal(isPublicIp(ip), true, ip)

// ── what each answer means ──
const hello = (id) => JSON.stringify({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x', version: '1' } } })
const quote = { x402Version: 1, accepts: [{ payTo: '0x1', network: 'base', maxAmountRequired: '1000' }] }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const challenge = (request, method = 'tempo') => `Payment id="a", realm="x", method="${method}", intent="charge", request="${b64(request)}", description="Pay, or use \\"Payment id=\\" with a key"`
const onTempo = { amount: '1000', currency: '0x20C000000000000000000000b9537d11c60E8b50', recipient: '0xB1', methodDetails: { chainId: 4217 } }
const calls = []
let flaky = 0, down = false, inside = 0, most = 0
const server = http.createServer((q, s) => {
  const send = (code, body, type = 'application/json', h = {}) => { s.writeHead(code, { 'content-type': type, ...h }); s.end(body) }
  const p = q.url.split('?')[0]
  calls.push(q.method)
  if (p === '/control') return down ? q.socket.destroy() : send(204)
  if (p === '/json') return send(200, hello(1))
  if (p === '/stream') { s.writeHead(200, { 'content-type': 'text/event-stream' }); return s.write(`event: message\ndata: ${hello(1)}\n\n`) } // left open
  if (p === '/sse') { s.writeHead(200, { 'content-type': 'text/event-stream' }); return s.write('event: endpoint\ndata: /m?id=1\n\n') }
  if (p === '/page') return send(200, '<h1>welcome</h1>', 'text/html')
  if (p === '/rpc-error') return send(200, '{"jsonrpc":"2.0","id":1,"error":{"code":-32600,"message":"no"}}')
  if (p === '/moved') return send(308, '', 'text/plain', { location: '/json' })
  if (p === '/moved-301') return send(301, '', 'text/plain', { location: '/moved-301/' })
  if (p === '/moved-301/') return q.method === 'POST' ? send(200, hello(1)) : send(405, '')
  if (p === '/moved-home') return send(301, '', 'text/plain', { location: '/json' })
  if (p === '/old-sse') return q.method === 'POST' ? send(200, hello(1)) : send(405, '')
  if (p === '/moved-away') return send(301, '', 'text/plain', { location: 'https://other.example/moved-away' })
  if (p === '/comments-first') { s.writeHead(200, { 'content-type': 'text/event-stream' }); s.write(': ready\n\ndata: {"result":{"protocolVersion":"2025-06-18",'); return setTimeout(() => s.write('"serverInfo":{"name":"x"}},"jsonrpc":"2.0","id":1}\n\n'), 30) }
  if (p === '/out-of-credit') return send(402, '{"jsonrpc":"2.0","id":1,"error":{"code":-1,"message":"This API key is out of credits"}}')
  if (p === '/sse-login') return q.method === 'POST' ? send(401, '') : send(404, '')
  if (p === '/plain-login') return send(400, 'Bearer token is required', 'text/plain')
  if (p === '/other-version') { let t = ''; return q.on('data', (d) => { t += d }).on('end', () => (t.includes('2025-11-25') ? send(200, hello(1)) : send(400, '{"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"Unsupported protocol version","data":{"supported":["2026-07-28","2025-11-25"]}}}'))) }
  if (p === '/rpc-login') return send(200, '{"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"Unauthorized: missing API key"}}')
  if (p === '/trap') return send(307, '', 'text/plain', { location: 'http://169.254.169.254/latest' })
  if (p === '/silent') return
  if (p === '/stalls') { s.writeHead(200, { 'content-type': 'application/json' }); return s.write('{') }
  if (p === '/late') return setTimeout(() => { s.writeHead(200, { 'content-type': 'application/json' }); s.write('{') }, 250)
  if (p === '/big') return send(200, 'x'.repeat(400000), 'text/plain')
  if (p === '/reset') return q.socket.destroy()
  if (p === '/402') return send(402, JSON.stringify(quote))
  if (p === '/402v2') return send(402, '{}', 'application/json', { 'payment-required': Buffer.from(JSON.stringify({ accepts: [{ payTo: '0x1', network: 'eip155:8453', amount: '5' }] })).toString('base64') })
  if (p === '/mpp') return send(402, '{}', 'application/json', { 'www-authenticate': `Bearer realm="x", ${challenge(onTempo)}, ${challenge({ amount: '2', currency: 'usd' }, 'stripe')}` })
  if (p === '/mpp-bad') return send(402, '{}', 'application/json', { 'www-authenticate': 'Payment id="a", realm="x", method="tempo", intent="charge"' })
  if (p === '/mpp-picky') return q.method === 'POST' ? send(400, '{"error":"text is required"}') : send(405, '')
  if (p === '/402bad') return send(402, '{"message":"pay up"}')
  if (p === '/post-only') return q.method === 'POST' ? send(402, JSON.stringify(quote)) : send(404, '')
  if (p === '/post-crash') return q.method === 'POST' ? send(500, '') : send(404, '')
  if (p === '/new-only' || p === '/new-login') {
    let text = ''
    q.on('data', (d) => { text += d }).on('end', () => {
      const m = JSON.parse(text), h = q.headers
      const ok = m.method === 'server/discover' && h['mcp-method'] === m.method && h['mcp-protocol-version'] === '2026-07-28' && m.params._meta['io.modelcontextprotocol/protocolVersion'] === '2026-07-28'
      if (!ok) return send(400, JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32020, message: 'Header mismatch' } }))
      if (p === '/new-login') return send(401, '')
      send(200, JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { resultType: 'complete', supportedVersions: ['2026-07-28'], capabilities: { tools: {} } } }))
    })
    return
  }
  if (p === '/flaky') return ++flaky === 1 ? send(503, '') : send(200, hello(1))
  if (p === '/slow') { most = Math.max(most, ++inside); return setTimeout(() => { inside--; send(200, hello(1)) }, 20) }
  if (/^\/\d{3}$/.test(p)) return send(Number(p.slice(1)), '')
  send(404, '')
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const base = `http://127.0.0.1:${server.address().port}`
const opts = { allowIps: ['127.0.0.1'], timeoutMs: 400 }
const mcp = async (path, transport = 'streamable-http') => probe({ kind: 'mcp', transport, probe_urls: [base + path] }, opts)
const pay = async (...paths) => probe({ kind: 'x402', probe_urls: paths.map((p) => base + p), stats: { methods: paths.map(() => 'POST') } }, opts)

for (const [path, state, transport] of [['/json', S.working], ['/stream', S.working], ['/moved', S.working], ['/sse', S.working, 'sse'], ['/page', S.answers], ['/page', S.answers, 'sse'], ['/rpc-error', S.answers], ['/401', S.login], ['/403', S.login], ['/404', S.missing], ['/410', S.missing], ['/429', S.limited], ['/500', S.error], ['/405', S.answers], ['/402', S.answers]]) {
  assert.equal((await mcp(path, transport)).state, state, `${path} ${transport || ''}`)
}
// the second payment protocol: its price is in another header, and an empty request may hide it
{
  const mpp = (path, method = 'POST', more) => probe({ kind: 'mpp', probe_urls: path ? [base + path] : [], stats: { methods: [method] }, ...more }, opts)
  assert.deepEqual((await mpp('/mpp')).price.accepts, [{ network: 'stripe', asset: 'usd', amount: '2', pay_to: null }, { network: 'tempo:4217', asset: onTempo.currency, amount: '1000', pay_to: '0xB1' }])
  for (const [path, state] of [['/mpp', S.working], ['/mpp-bad', S.answers], ['/402', S.answers], ['/404', S.missing], ['/500', S.error]]) assert.equal((await mpp(path)).state, state, path)
  assert.deepEqual([await mpp('/mpp-picky'), await mpp('/400', 'GET'), await mpp(null), await mpp('/mpp-picky', 'POST', { no_post_since: '2027-01-01' })], [null, null, null, null])
  assert.equal((await mpp('/page')).took_post, true)
  const t0 = Date.now()
  paymentChallenges(`Payment ${'a=b'.repeat(5000)}`); paymentChallenges(`Payment ${'a="\\'.repeat(4000)}`)
  assert(Date.now() - t0 < 200, 'a hostile header is read quickly')
}
// answers that used to hide behind "answers": each is either recognised or explained
for (const [path, state, reason, transport] of [['/moved-301', S.working, R.moved], ['/moved-home', S.answers, null], ['/moved', S.working, null], ['/old-sse', S.working, R.transport, 'sse'], ['/page', S.answers, null, 'sse'], ['/rpc-login', S.login, null], ['/402', S.answers, R.payment], ['/402', S.answers, R.payment, 'sse'], ['/out-of-credit', S.answers, R.payment], ['/moved-away', S.answers, R.elsewhere], ['/comments-first', S.working, null], ['/sse-login', S.login, R.transport, 'sse'], ['/plain-login', S.login, null], ['/other-version', S.working, null]]) {
  const got = await mcp(path, transport)
  assert.deepEqual([got.state, got.reason], [state, reason], path)
}
const { state, reason, http_status } = await mcp('/silent')
assert.deepEqual([state, reason, http_status], [S.unreachable, R.timeout, null])
// one time limit for everything, also when the headers came in time but the body does not
for (const path of ['/silent', '/stalls', '/late']) {
  const got = await mcp(path)
  assert.deepEqual([got.state, got.reason], [S.unreachable, R.timeout], path)
  assert(got.latency_ms < 600, `${path} took ${got.latency_ms} ms`)
}
{
  // A name with only an IPv6 address (the last 16 bytes of the answer), on a machine without IPv6.
  // Such a connection fails at once, which used to end the whole program.
  let ip6
  const dns = createSocket('udp4')
  dns.on('message', (q, from) => {
    const aaaa = q.readUInt16BE(q.indexOf(0, 12) + 1) === 28
    const question = q.subarray(12, q.indexOf(0, 12) + 5)
    const head = Buffer.from([q[0], q[1], 0x81, 0x80, 0, 1, 0, aaaa ? 1 : 0, 0, 0, 0, 0])
    dns.send(Buffer.concat([head, question, ...(aaaa ? [Buffer.from([0xc0, 12, 0, 28, 0, 1, 0, 0, 0, 60, 0, 16]), ip6] : [])]), from.port, from.address)
  })
  await new Promise((ok) => dns.bind(0, '127.0.0.1', ok))
  setServers([`127.0.0.1:${dns.address().port}`])
  ip6 = Buffer.from('26064700000000000000000000001111', 'hex')
  const interfaces = os.networkInterfaces
  os.networkInterfaces = () => ({ eth0: [{ family: 'IPv4', address: '192.0.2.2', internal: false }] })
  assert.equal((await request('http://six.example/', { timeoutMs: 1000 })).reason, R.no_ipv6)
  os.networkInterfaces = interfaces
  assert.equal(typeof (await request('http://six.example:1/', { timeoutMs: 1000, allowIps: ['2606:4700::1111'] })).reason, 'number')
  dns.close()
}
{
  const dns = createSocket('udp4') // a name server that never answers
  await new Promise((ok) => dns.bind(0, '127.0.0.1', ok))
  setServers([`127.0.0.1:${dns.address().port}`])
  const r = await request('http://slow-name.example/', { timeoutMs: 400 })
  assert.equal(r.reason, R.timeout)
  assert(r.ms < 600, `name lookup took ${r.ms} ms`)
  dns.close()
}
// servers of the protocol version of 2026-07-28 know no handshake
assert.deepEqual([(await mcp('/new-only')).state, (await mcp('/new-login')).state], [S.working, S.login])
for (const [path, n] of [['/json', 1], ['/401', 1], ['/429', 1], ['/404', 2]]) { calls.length = 0; await mcp(path); assert.equal(calls.length, n, path) }
assert.equal((await mcp('/reset')).reason, R.reset)
// Node's own TLS errors carry a text in `reason`; only our numbers may reach the record
assert.equal((await request(base.replace('http:', 'https:'), opts)).reason, R.tls)
assert.equal((await probe({ kind: 'mcp', probe_urls: ['http://127.0.0.1:1/'] }, opts)).reason, R.refused)
assert.equal((await pay('/402')).state, S.working)
assert.equal((await pay('/402v2')).state, S.working)
assert.deepEqual((await pay('/404', '/402')).price, { url: `${base}/402`, accepts: [{ network: 'base', asset: null, amount: '1000', pay_to: '0x1' }] })
assert.deepEqual((await pay('/402v2')).price.accepts, [{ network: 'eip155:8453', asset: null, amount: '5', pay_to: '0x1' }])
assert.equal((await pay('/402bad')).price, undefined)
assert.equal((await pay('/402bad')).state, S.answers)
assert.equal((await pay('/404', '/500', '/402')).state, S.working)
// a service that sells only through POST refuses a GET
assert.deepEqual([(await pay('/post-only')).state, (await pay('/post-only')).http_status], [S.working, 402])
assert.equal((await pay('/404', '/post-only')).state, S.working)
assert.equal((await pay('/404')).state, S.missing)
// a failure of its own proves that something is there
assert.equal((await pay('/404', '/500')).state, S.error)
assert.equal((await pay('/post-crash')).state, S.error)
// a POST could start something, so it is sent only where the listing says POST and a GET brought no price
{
  const asked = async (path, method) => { calls.length = 0; const r = await probe({ kind: 'x402', probe_urls: [base + path], stats: { methods: [method] } }, opts); return [r && r.state, ...calls] }
  for (const path of ['/page', '/401', '/403', '/402bad', '/400', '/500', '/429']) assert.deepEqual((await asked(path, null)).slice(1), ['GET'], path)
  for (const path of ['/404', '/405', '/501']) assert.deepEqual(await asked(path, null), [null, 'GET'], `${path}: it may only take a POST`)
  assert.deepEqual(await asked('/post-only', 'POST'), [S.working, 'GET', 'POST'])
  assert.deepEqual(await asked('/page', 'POST'), [S.answers, 'GET', 'POST'])
  // some take a POST without asking for money: they are reported, and once listed they get no POST and no verdict
  assert.equal((await probe({ kind: 'x402', probe_urls: [`${base}/page`], stats: { methods: ['POST'] } }, opts)).took_post, true)
  calls.length = 0
  await pay('/page', '/404')
  assert.deepEqual(calls, ['GET', 'POST', 'GET'], 'after the first accepted POST no other offer gets one')
  const listed = (path) => probe({ kind: 'x402', no_post_since: '2026-12-27', probe_urls: [base + path], stats: { methods: ['POST'] } }, opts)
  calls.length = 0
  assert.deepEqual([await listed('/404'), await listed('/405'), (await listed('/402')).state, (await listed('/401')).state, ...calls], [null, null, S.working, S.login, 'GET', 'GET', 'GET', 'GET'])
  assert.deepEqual(await asked('/402', 'POST'), [S.working, 'GET'], 'GET brought the price, so no POST')
  assert.deepEqual(await asked('/post-only', 'GET'), [S.missing, 'GET'])
  assert.deepEqual([methodOf({ extensions: { bazaar: { info: { input: { method: 'post' } } } } }), methodOf({ accepts: [{ outputSchema: { input: { method: 'GET' } } }] }), methodOf({ accepts: [{}] }), methodOf({ extensions: { bazaar: { info: { input: { method: 'DELETE' } } } } })], ['POST', 'GET', null, null])
}
// the guard is on by default, for the first address and for redirects
assert.equal((await request(`${base}/json`)).reason, R.blocked)
assert.equal((await request(`${base}/trap`, { ...opts, method: 'POST', body: '{}', timeoutMs: 300 })).reason, R.blocked)

{
  const asked = []
  const r1 = await request(`${base}/moved`, { ...opts, method: 'POST', body: '{}', allowUrl: (u) => { asked.push(u.pathname); return u.pathname !== '/json' } })
  assert.deepEqual([r1.reason, asked], [R.blocked, ['/moved', '/json']])
  const whole = await request(`${base}/big`, { ...opts, maxBody: 1e6 })
  const cut = await request(`${base}/big`, opts)
  assert.equal(whole.body.length, 400000)
  assert(cut.body.length < 400000)
}

// ── one call at a time per provider, daily limit, nobody forgotten ──
{
  const items = [...Array(40)].map((_, i) => ({ host: `h${i % 4}`, i }))
  const busy = new Set(), done = []
  const r = await runPolitely(items, async (it) => {
    assert(!busy.has(it.host)); busy.add(it.host)
    await new Promise((ok) => setTimeout(ok, 1)); busy.delete(it.host); done.push(it.i)
  }, { concurrency: 8, gapMs: 1, perProvider: 7 })
  assert.deepEqual([done.length, r.skipped, r.unvisited], [28, 12, 0])
}

// one provider with many subdomains shares one pace; customers of a shared platform don't
assert.deepEqual(['a.useful.io', 'b.useful.io', 'x.shop.co.uk', 'me.workers.dev', 'a.me.workers.dev', '8.8.8.8'].map(providerOf), ['useful.io', 'useful.io', 'shop.co.uk', 'me.workers.dev', 'a.me.workers.dev', '8.8.8.8'])
{
  const items = [1, 2, 3, 4].map((i) => ({ host: `s${i}.useful.io` }))
  let now = 0, most = 0
  const r = await runPolitely(items, async () => { most = Math.max(most, ++now); await new Promise((ok) => setTimeout(ok, 2)); now-- }, { concurrency: 4, gapMs: 1, perProvider: 3 })
  assert.deepEqual([most, r.skipped], [1, 1])
}

// ── fingerprint: anyone can repeat it from the published lines ──
{
  const sha = (s) => createHash('sha256').update(s).digest('hex')
  const rows = [{ service_key: 'b', state: 6, http_status: null }, { service_key: 'a', state: 1, http_status: 200 }]
  const r = serviceDayRoot(rows, null)
  assert.equal(r.merkle_root, sha(sha('1|200|a') + sha('6||b')))
  assert.equal(r.chain_hash, sha('GENESIS' + r.merkle_root))
  assert.notEqual(serviceDayRoot([{ ...rows[0], state: 1 }, rows[1]], null).merkle_root, r.merkle_root)
}

// ── the whole job against a disposable database ──
if (process.env.SERVICES_TEST_DB === '1') {
  assert(/^http:\/\/(localhost|127\.)/.test(process.env.SUPABASE_URL || ''), 'only a local database')
  const { connect, must, today } = await import('../runtime/services/db.mjs')
  const { runCheck } = await import('../runtime/services/check.mjs')
  const { anchorDay, openDays } = await import('../runtime/services/anchor.mjs')
  const db = connect()
  const paths = ['/json', '/stream', '/404', '/flaky', '/500', '/slow?1', '/slow?2', '/slow?3']
  must(await db.from('service_registry').insert(paths.map((p) => ({ service_key: `mcp:t${p}`, kind: 'mcp', address: `t${p}`, host: p.startsWith('/slow') ? 'slow' : p, transport: 'streamable-http', probe_urls: [base + p] }))))
  must(await db.from('service_registry').insert({ service_key: 'mcp:gone', kind: 'mcp', address: 'gone', host: 'gone', probe_urls: [base], delisted_at: new Date().toISOString() }))
  const run = (day, more) => runCheck(db, { write: true, day, gapMs: 5, opts, retryAfterMs: 5, waitMs: 5, controls: [`${base}/control`], log: () => {}, ...more })
  const service = async (p) => must(await db.from('service_registry').select('*').eq('service_key', `mcp:t${p}`))[0]
  const count = async (day) => must(await db.from('service_daily').select('service_id').eq('day', day)).length

  assert.equal((await run('2026-01-01', { write: false })).checked, 8)
  assert.equal(await count('2026-01-01'), 0)
  flaky = 1
  const one = await run('2026-01-01')
  assert.deepEqual([one.listed, one.checked, one.counts], [8, 8, { working: 6, missing: 1, error: 1 }])
  assert.equal(most, 1)
  // a trial of chosen hosts includes those already checked today, and saves nothing
  assert.equal((await run('2026-01-01', { write: false, kind: 'mcp', hosts: ['/json'] })).checked, 1)
  assert.equal((await run('2026-01-01', { write: false, kind: 'x402', hosts: ['/json'] })).checked, 0)
  // same day again: the first reading stands
  assert.equal((await run('2026-01-01')).checked, 0)
  assert.equal((await service('/json')).days_checked, 1)
  // worked yesterday, fails once, works on the second try
  flaky = 0
  const two = await run('2026-01-02')
  assert.deepEqual([two.retried, two.counts.working], [1, 6])
  // our own connection is down: nothing is recorded, nobody is blamed
  down = true
  const three = await run('2026-01-03')
  assert.deepEqual([three.checked, three.aborted, await count('2026-01-03')], [0, 'offline', 0])
  assert.equal(must(await db.from('service_runs').select('finished_at').eq('day', '2026-01-03'))[0].finished_at, null)
  down = false
  const j = await service('/json'), e = await service('/500')
  assert.deepEqual([j.days_checked, j.days_working, j.last_working_on, j.state_since], [2, 2, '2026-01-02', '2026-01-01'])
  assert.deepEqual([e.days_checked, e.days_working, e.last_working_on, e.state], [2, 0, null, S.error])

  assert.deepEqual(await openDays(db, '2026-01-01'), ['2026-01-01', '2026-01-02'])
  assert.deepEqual(await openDays(db), []) // nothing from before the first public day
  const a1 = await anchorDay(db, '2026-01-01', { write: true })
  const a2 = await anchorDay(db, '2026-01-02', { write: true, onchain: true, send: async () => '0xtest' })
  assert.equal(a2.chain_hash, createHash('sha256').update(a1.chain_hash + a2.merkle_root).digest('hex'))
  assert.equal(must(await db.from('service_anchors').select('tx_hash').eq('day', '2026-01-02'))[0].tx_hash, '0xtest')
  assert.equal((await anchorDay(db, '2026-01-01', { write: true })).merkle_root, a1.merkle_root)
  assert.deepEqual(await openDays(db), [])
  assert.deepEqual(await openDays(db, '2026-01-01', true), ['2026-01-01']) // stored, but not published yet
  await assert.rejects(anchorDay(db, today(), { write: true }), /not over/)
  // what an AI gets to see
  const { lookupService } = await import('../src/lib/serviceLookup.js')
  must(await db.from('service_registry').insert({ service_key: 'mcp:host.example/mcp', kind: 'mcp', address: 'host.example/mcp', host: 'host.example', repository: 'github.com/a/b', probe_urls: [base] }))
  must(await db.from('service_registry').insert({ service_key: 'x402:pay.example', kind: 'x402', address: 'pay.example', host: 'pay.example', probe_urls: [base], stats: { offers: 3, methods: ['GET'] } }))
  must(await db.from('service_listings').insert({ source: 'mcp-registry', native_id: 'com.example/x', service_key: 'mcp:t/json' }))
  const known = await lookupService(db, { name: 'com.example/x' })
  assert.deepEqual([known.services[0].checked.result, known.services[0].recent_days.length, known.services[0].listed.official_names[0]], ['working', 2, 'com.example/x'])
  const listedOnly = await lookupService(db, { url: 'https://host.example/mcp/' })
  assert.deepEqual([listedOnly.services[0].listed.now, listedOnly.services[0].checked], [true, null])
  assert.equal((await lookupService(db, { url: 'https://github.com/A/b.git' })).matched_by, 'repository')
  assert.equal((await lookupService(db, { url: 'https://pay.example/some/offer' })).matched_by, 'site')
  assert.equal((await lookupService(db, { url: 'https://nobody.example' })).services.length, 0)
  assert((await lookupService(db, { url: 'not an address' })).error)
  // a publisher that dropped the address is no longer named, nor found by it
  must(await db.from('service_listings').update({ gone_at: new Date().toISOString() }).eq('native_id', 'com.example/x'))
  must(await db.from('service_listings').insert(['kept', 'dropped'].map((n) => ({ source: 'mcp-registry', native_id: `com.example/${n}`, service_key: 'mcp:host.example/mcp', gone_at: n === 'dropped' ? new Date().toISOString() : null }))))
  assert.deepEqual((await lookupService(db, { url: 'https://host.example/mcp' })).services[0].listed.official_names, ['com.example/kept'])
  assert.equal((await lookupService(db, { name: 'com.example/x' })).services.length, 0)
  // the lists: an address dropped by one publisher, seen by a read of changes and by a full read
  {
    const at = (name, ...urls) => ({ server: { name, remotes: urls.map((url) => ({ type: 'streamable-http', url })) }, _meta: { [META]: { status: 'active' } } })
    let list = [at('one/x', 'https://both.example/mcp', 'https://own.example/mcp'), at('two/y', 'https://both.example/mcp'), at('three/z', 'https://quiet.example/mcp')]
    const registry = http.createServer((q, s) => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ servers: list, metadata: {} })) })
    await new Promise((ok) => registry.listen(0, '127.0.0.1', ok))
    const sync = async (...more) => {
      const { execFile } = await import('node:child_process')
      await new Promise((ok, no) => execFile(process.execPath, ['runtime/services/sync.mjs', '--write', '--source', 'mcp', ...more], { env: { ...process.env, MCP_REGISTRY_URL: `http://127.0.0.1:${registry.address().port}/` } }, (e) => (e ? no(e) : ok())))
    }
    const now = async () => must(await db.from('service_listings').select('native_id, service_key').is('gone_at', null).not('native_id', 'like', 'com.example/%').order('native_id').order('service_key')).map((l) => `${l.native_id} ${l.service_key.slice(4)}`)
    await sync()
    assert.deepEqual(await now(), ['one/x both.example/mcp', 'one/x own.example/mcp', 'three/z quiet.example/mcp', 'two/y both.example/mcp'])
    list = [at('one/x', 'https://own.example/mcp')]
    await sync()
    assert.deepEqual(await now(), ['one/x own.example/mcp', 'three/z quiet.example/mcp', 'two/y both.example/mcp'], 'the others did not change, so they stay')
    list = [at('one/x', 'https://both.example/mcp'), at('two/y', 'https://both.example/mcp'), at('three/z', 'https://quiet.example/mcp')]
    await sync()
    list = [at('one/x', 'https://both.example/mcp'), at('two/y', 'https://both.example/mcp'), at('four/w', 'https://four.example/mcp')]
    await sync('--full')
    assert.deepEqual(await now(), ['four/w four.example/mcp', 'one/x both.example/mcp', 'two/y both.example/mcp'])
    registry.close()
  }
  // the makers' own repositories: only a tracked maker, its own domain and a real tool server; kept when the registry is read in full
  {
    must(await db.from('agents').delete().like('handle', 'maker-test-%'))
    must(await db.from('agents').insert([['a', 'https://github.com/Maker-AI/sdk'], ['b', 'https://github.com/gone/x']].map(([h, github_url]) => ({ handle: `maker-test-${h}`, name: h, status: 'active', github_url }))))
    const repo = (name, more) => ({ name, full_name: `Maker-AI/${name}`, default_branch: 'main', description: 'Search', homepage: '', fork: false, archived: false, private: false, ...more })
    let readme = 'https://mcp.maker.example/mcp?key=<k> https://docs.maker.example/mcp https://mcp.stranger.example/mcp https://both.example/mcp', broken = false
    const github = http.createServer((q, s) => {
      const path = q.url.split('?')[0]
      if (broken) { s.statusCode = 403; return s.end() }
      if (path === '/users/maker-ai/repos') return s.end(JSON.stringify([repo('sdk'), repo('maker-mcp', { homepage: 'https://both.example' }), repo('mcpfs'), repo('mcp-fork', { fork: true }), repo('website')]))
      if (path === '/Maker-AI/maker-mcp/main/README.md') return s.end(readme)
      if (path === '/Maker-AI/mcpfs/main/README.md') return s.end('https://help.both.example/mcp')
      s.statusCode = 404; s.end()
    })
    await new Promise((ok) => github.listen(0, '127.0.0.1', ok))
    const here = `http://127.0.0.1:${github.address().port}`
    const asked = []
    const go = (more) => syncMakers(db, { write: true, api: here, raw: here, gapMs: 1, log: () => {}, check: async (s) => { asked.push(s.probe_urls[0]); return s.probe_urls[0].includes('docs.') ? { state: S.answers, http_status: 405 } : { state: S.login, http_status: 401 } }, ...more })
    const row = async () => must(await db.from('service_registry').select('name, repository, delisted_at').eq('service_key', 'mcp:mcp.maker.example/mcp'))[0]
    await go({ write: false, force: true })
    assert.equal(await row(), undefined, 'a dry run saves nothing')
    asked.length = 0
    await go()
    assert.deepEqual(asked.sort(), ['https://docs.maker.example/mcp', 'https://help.both.example/mcp', 'https://mcp.maker.example/mcp'], 'no stranger, and nothing that is already on the list')
    assert.deepEqual(await row(), { name: 'maker-mcp', repository: 'github.com/maker-ai/maker-mcp', delisted_at: null })
    assert.deepEqual(must(await db.from('service_registry').select('name, description, repository').eq('host', 'help.both.example')), [{ name: 'help.both.example/mcp', description: null, repository: null }], 'a repository that only mentions it')
    assert.equal(await go(), null, 'once a week')
    const seen = (await lookupService(db, { url: 'https://mcp.maker.example/mcp' })).services[0].listed
    assert.deepEqual([seen.official_names, seen.named_in_repositories, /Not in the official registry/.test(seen.note)], [[], ['github.com/maker-ai/maker-mcp'], true])
    const both = (await lookupService(db, { url: 'https://both.example/mcp' })).services[0].listed
    assert.deepEqual([both.official_names, both.named_in_repositories, both.note], [['one/x', 'two/y'], ['github.com/maker-ai/maker-mcp'], undefined])
    assert.equal((await lookupService(db, { name: 'github.com/maker-ai/maker-mcp' })).services.length, 0, 'not an official name')
    const { keepNamed } = await import('../runtime/services/makers.mjs')
    must(await db.from('service_registry').update({ last_listed_at: '2026-01-01' }).eq('service_key', 'mcp:mcp.maker.example/mcp'))
    await keepNamed(db, new Date().toISOString())
    assert(Date.parse(must(await db.from('service_registry').select('last_listed_at').eq('service_key', 'mcp:mcp.maker.example/mcp'))[0].last_listed_at) > Date.now() - 60000)
    broken = true
    await assert.rejects(go({ force: true }), /could not be read: nothing changed/)
    broken = false; readme = Array.from({ length: 31 }, (_, i) => `https://maker.example/mcp/${i}`).join(' ')
    must(await db.from('service_listings').update({ last_listed_at: '2026-01-01' }).eq('source', 'maker-repository'))
    asked.length = 0
    await go({ force: true })
    assert.equal(asked.length, 0, 'a catalogue is not asked')
    assert.equal((await lookupService(db, { url: 'https://mcp.maker.example/mcp' })).services[0].listed.named_in_repositories, undefined, 'no README has named it for four weeks')
    must(await db.from('agents').delete().like('handle', 'maker-test-%'))
    github.close()
  }
  // the second payment directory: a host that is listed for x402 stays one service
  {
    const list = ['pay', 'new'].map((n) => ({ name: n, status: 'active', integration: 'first-party', serviceUrl: `https://${n}.example`, endpoints: [{ method: 'GET', path: '/a', payment: { amount: '1' } }] }))
    let shown = list
    const directory = http.createServer((q, s) => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ version: 1, services: shown })) })
    await new Promise((ok) => directory.listen(0, '127.0.0.1', ok))
    const { execFile } = await import('node:child_process')
    const sync = () => new Promise((ok) => execFile(process.execPath, ['runtime/services/sync.mjs', '--write', '--source', 'mpp'], { env: { ...process.env, MPP_DIRECTORY_URL: `http://127.0.0.1:${directory.address().port}/` } }, (e) => ok(!e)))
    const current = async () => must(await db.from('service_registry').select('service_key').eq('kind', 'mpp').is('delisted_at', null)).map((r) => r.service_key)
    assert.equal(await sync(), true)
    assert.deepEqual(await current(), ['mpp:new.example'])
    assert.deepEqual((({ type, connection }) => [type, connection])((await lookupService(db, { url: 'https://new.example/a' })).services[0]), ['mpp_service', 'new.example'])
    shown = []
    assert.equal(await sync(), false)
    assert.deepEqual(await current(), ['mpp:new.example'], 'an empty list changes nothing')
    directory.close()
  }
  // prices: one row per change; an accepted empty POST is remembered
  {
    const terms = [{ network: 'base', asset: null, amount: '1', pay_to: '0x1' }]
    const apply = (day, ...rows) => db.rpc('service_apply_prices', { p_day: day, p_rows: rows }).then(must)
    const id = must(await db.from('service_registry').select('id').eq('address', 'pay.example'))[0].id
    const p = (amount) => ({ service_id: id, url: 'https://pay.example/a', accepts: [{ ...terms[0], amount }] })
    assert.deepEqual([await apply('2026-01-01', p('1')), await apply('2026-01-02', p('1')), await apply('2026-01-03', p('2')), await apply('2026-01-03', p('3')), await apply('2026-01-04', p('1'))], [1, 0, 1, 0, 1])
    assert.deepEqual(must(await db.from('service_prices').select('first_seen, last_seen, accepts').order('first_seen')).map((r) => [r.first_seen, r.last_seen, r.accepts[0].amount]), [['2026-01-01', '2026-01-02', '1'], ['2026-01-03', '2026-01-03', '2'], ['2026-01-04', '2026-01-04', '1']])
    must(await db.from('service_registry').insert([['/402', 'GET'], ['/page', 'POST']].map(([path, method]) => ({ service_key: `x402:x${path}`, kind: 'x402', address: `x${path}`, host: `x${path}`, probe_urls: [base + path], stats: { methods: [method] } }))))
    await run('2026-01-05', { kind: 'x402' })
    assert.equal((await db.from('service_prices').select('*').eq('url', `${base}/402`)).data[0].accepts[0].amount, '1000')
    assert.deepEqual(must(await db.from('service_registry').select('address, no_post_since').not('no_post_since', 'is', null)), [{ address: 'x/page', no_post_since: '2026-01-05' }])
    must(await db.from('service_registry').insert({ service_key: 'mpp:m/page', kind: 'mpp', address: 'm/page', host: 'm/page', probe_urls: [base + '/page'], stats: { methods: ['POST'] } }))
    await run('2026-01-06', { kind: 'mpp' })
    assert.equal(must(await db.from('service_registry').select('no_post_since').eq('address', 'm/page'))[0].no_post_since, '2026-01-06', 'remembered for the second directory as well')
  }
  // the record is append-only for the job itself
  assert((await db.from('service_daily').update({ state: 1 }).eq('day', '2026-01-01')).error)
  assert((await db.from('service_daily').delete().eq('day', '2026-01-01')).error)
  console.log('services: full job passed')
}
// the live check on our website says the same as the nightly one, so one answer can't contradict itself
{
  const { probe: live } = await import('../src/lib/live-check.js')
  for (const path of ['/json', '/stream', '/moved', '/moved-301', '/comments-first', '/other-version', '/new-only', '/rpc-login', '/404', '/410', '/429', '/500']) {
    const now = (await live(base + path, { ...opts, allowUrl: () => true })).result
    assert.equal(now, STATE_NAMES[(await mcp(path)).state], path)
    assert.notEqual(now, 'unreachable', `${path}: the test server has to be running`)
  }
  const paid = await live(base + '/mpp', { ...opts, allowUrl: () => true })
  assert.deepEqual([paid.type, paid.result, paid.quote], ['paid_service', 'working', { price_usd: 0.001, network: 'tempo:4217', pay_to: '0xB1' }])
}
server.closeAllConnections(); server.close()
console.log('services: all passed')

// the day the check changed is named only for a server that was listed before it and checked after it
{
  const { describeService } = await import('../src/lib/serviceLookup.js')
  const { CHECK_CHANGED } = await import('../src/lib/serviceRecord.js')
  const of = (...days) => describeService({ kind: 'mcp', service_key: 'mcp:a.example/mcp', state: 1, first_listed_at: days[0] + 'T00:00:00Z', last_checked_on: days.at(-1) }, days.map((day) => ({ day, state: 1, reason: 11 })))
  assert.equal(of('2026-12-31', CHECK_CHANGED.since).checked.check_changed, CHECK_CHANGED)
  assert.equal(of('2026-12-31').checked.check_changed, undefined)
  assert.match(of(CHECK_CHANGED.since).recent_days[0].note, /newer one/)
}
