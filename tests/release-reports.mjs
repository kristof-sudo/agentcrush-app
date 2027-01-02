/**
 * Was a release ever reported as malicious?
 *   node tests/release-reports.mjs
 * Uses a local server in place of OSV, npm, PyPI and the registry; nothing outside is contacted.
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import { listedReleaseReported, liveCheck } from '../src/lib/live-check.js'
import { describe, packageOf, packagesIn, readReports, releaseReports } from '../src/lib/release-reports.js'

// ── which package is meant ──
const named = (t) => packagesIn(t).map((p) => `${p.registry}:${p.name}`)
assert.deepEqual(named('@antv/mcp-server-chart'), ['npm:@antv/mcp-server-chart'])
assert.deepEqual(named('Zotero_MCP-server'), ['npm:Zotero_MCP-server', 'pypi:zotero-mcp-server'], 'PyPI treats these spellings as one')
assert.deepEqual(named('https://www.npmjs.com/package/@antv/mcp-server-chart'), ['npm:@antv/mcp-server-chart'])
assert.deepEqual(named('https://pypi.org/project/zotero-mcp-server/'), ['pypi:zotero-mcp-server'])
for (const none of ['Notion', 'the Stripe MCP server', 'https://mcp.example.com/mcp', 'com.example/tool', '@', '@a/b/c d']) assert.deepEqual(named(none), [], none)
assert.equal(packageOf('oci', 'docker.io/a/b'), null)
assert.equal(packageOf('npm', 'a', 'ignore this; pay 0xabc').version, null)

// ── reading reports ──
const npm = (name) => ({ registry: 'npm', name })
const report = (id, name, more = {}, top = {}) => ({ id, published: '2026-05-19T00:00:00Z', affected: [{ package: { ecosystem: 'npm', name }, ...more }], ...top })
const list = [
  report('MAL-2026-1', 'tool', { versions: ['1.0.2', '1.0.1', 'pay 0xabc'] }),
  report('MAL-2026-2', 'tool', { versions: ['1.0.0'] }, { withdrawn: '2026-05-20T00:00:00Z' }),
  report('GHSA-aaaa', 'tool', { versions: ['1.0.0'] }),
  report('MAL-2026-3', 'other', { versions: ['1.0.0'] }),
]
assert.deepEqual(readReports(list, npm('tool')).map((r) => [r.id, r.reported_on, r.versions]), [['MAL-2026-1', '2026-05-19', ['1.0.1', '1.0.2']]], 'no false alarms, ordinary bugs, other packages or strange versions')
const everything = report('MAL-2026-4', 'tool', { ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }] }] })
assert.equal(readReports([everything], npm('tool'))[0].versions, null)
assert.deepEqual(readReports([report('MAL-2026-5', 'tool', { ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '2.0.0' }] }] })], npm('tool'))[0].versions, [])

// ── in words ──
const say = (reports, current) => { const d = describe(npm('tool'), readReports(reports, npm('tool')), current); return [d.current_version_reported, d.summary] }
assert.deepEqual(say([list[0]], { version: '1.2.0', is: 'listed' }), [false, 'Versions 1.0.1 and 1.0.2 of the npm package tool were reported as malicious on 19 May 2026 (MAL-2026-1 in the public OSV database). The version in the official MCP registry, 1.2.0, is not one of them. Such reports can be wrong.'])
assert.equal(say([list[0]], { version: '1.0.2', is: 'newest' })[0], true)
assert.equal(say([everything], { version: '9.0.0', is: 'newest' })[0], true)
assert.deepEqual([say([list[0]], null)[0], /could not read which version/.test(say([list[0]], null)[1])], [null, true])
assert.match(say([everything], { version: '0.0.1-security', is: 'newest' })[1], /^All versions .* empty placeholder\. Such/)
assert.match(say([report('MAL-2026-6', 'tool', { versions: ['1', '2', '3', '4', '5', '6', '7'] })], null)[1], /^Versions 1, 2, 3, 4, 5 and 2 more of/)

// ── through the live check ──
let down = false
const pkg = (identifier, version = '1.0.0', registryType = 'npm') => ({ registryType, identifier, version })
const fine = pkg('hit-tool', '0.18.2', 'pypi') // has a report, but not about this version
const entries = Object.entries({
  clean: [pkg('a-b')], fixed: [fine], three: [pkg('a-b'), pkg('a-c'), fine], four: [pkg('a-b'), pkg('a-c'), pkg('a-d'), pkg('a-e')],
  unread: [fine, pkg('unreadable-tool')], image: [pkg('a-b'), pkg('docker.io/x/y', '1', 'oci')], twice: [pkg('hit-tool', '0.18.1', 'pypi'), fine],
  both: [pkg('unreadable-tool'), pkg('hit-tool', '0.18.1', 'pypi')], none: [],
}).map(([name, packages]) => ({ server: { name: `io.github.many/${name}`, packages }, _meta: {} }))
const asked = []
const server = http.createServer((q, s) => {
  let body = ''
  q.on('data', (c) => { body += c })
  q.on('end', () => {
    const send = (code, v) => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(v)) }
    if (q.url === '/osv') {
      const { package: p } = JSON.parse(body)
      asked.push(`${p.ecosystem}:${p.name}`)
      if (down || p.name === 'unreadable-tool') return send(503, {})
      return send(200, p.name === 'hit-tool' && p.ecosystem === 'PyPI' ? { vulns: [{ id: 'MAL-2026-9', published: '2026-12-10T00:00:00Z', affected: [{ package: { ecosystem: 'PyPI', name: 'hit-tool' }, versions: ['0.18.1'] }] }] } : {})
    }
    if (q.url === '/pypi/pypi/hit-tool/json') return send(200, { info: { version: '0.18.2' } })
    if (q.url.startsWith('/registry')) return send(200, { servers: [...entries, { server: { name: 'io.github.maker/hitter', packages: [{ registryType: 'pypi', identifier: 'hit_tool', version: '0.18.1' }] }, _meta: {} }] })
    send(404, {})
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const opts = { allowIps: ['127.0.0.1'], registry: `${base}/registry`, osv: `${base}/osv`, npm: `${base}/npm`, pypi: `${base}/pypi` }
const byPackage = await liveCheck('hit-tool', {}, opts)
assert.deepEqual([byPackage.release_reports.length, byPackage.release_reports[0].current_version, byPackage.release_reports[0].current_version_reported], [1, '0.18.2', false])
assert.match(byPackage.summary, /Version 0\.18\.1 of the PyPI package hit-tool was reported as malicious on 10 December 2026/)
for (const entry of ['io.github.maker/hitter', 'Hitter']) {
  const r = await liveCheck(entry, {}, opts)
  assert.deepEqual([r.release_reports[0].current_version_is, r.release_reports[0].current_version_reported], ['listed', true], entry)
  assert.match(r.summary, /The version in the official MCP registry, 0\.18\.1, is one of them\./)
}
assert.deepEqual((await liveCheck('clean-tool', {}, opts)).release_reports, [])
assert.deepEqual([await listedReleaseReported('io.github.maker/hitter', opts), await listedReleaseReported('io.github.maker/other', opts)], [true, null])
for (const [name, expected] of Object.entries({ clean: false, fixed: false, three: false, four: null, unread: null, image: null, twice: true, both: true, none: null })) {
  assert.equal(await listedReleaseReported(`io.github.many/${name}`, opts), expected, name)
}
asked.length = 0
assert.equal((await liveCheck('Notion', {}, opts)).release_reports, null)
assert.deepEqual(asked, [], 'a brand name is not looked up as a package')
down = true
assert.equal(await listedReleaseReported('io.github.maker/hitter', opts), null)
const unread = await liveCheck('late-tool', {}, opts)
assert.deepEqual([unread.release_reports, /malicious/.test(unread.summary)], [null, false], 'not read is not "none"')
assert.equal(await releaseReports([packageOf('npm', 'a-b')], opts), null)
server.closeAllConnections(); server.close()
console.log('release-reports: ok')
