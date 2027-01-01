/**
 * Contract test for the assistant plugin server and the v1 server it sits on.
 *
 *   npm run test:plugin                                       starts the app against an invented data set
 *   node tests/assistant-mcp.mjs https://agentcrush.xyz       checks a running site (skips data-specific cases)
 */
import { startTestOf } from '../src/lib/start-tests.js'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { runAssistantTool } from '../src/lib/mcp/assistant.js'
import { startMock } from './fixtures/mock-postgrest.mjs'

let base = process.argv[2]?.replace(/\/$/, '')
const live = Boolean(base)
let cleanup = () => {}
let mock

if (!live) {
  mock = await startMock()
  const port = 3900 + Math.floor(Math.random() * 90)
  base = `http://localhost:${port}`
  const app = spawn('npx', ['next', 'dev', '-p', String(port)], {
    stdio: 'ignore', detached: true,
    env: { ...process.env, NEXT_PUBLIC_SITE_URL: base, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${mock.address().port}`,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test', SUPABASE_SERVICE_ROLE_KEY: 'test', NEXT_TELEMETRY_DISABLED: '1', LIVE_CHECK_OFF: '1' },
  })
  cleanup = () => { try { process.kill(-app.pid) } catch { /* already gone */ } mock.close() }
}

const rpc = async (path, method, params, agent = 'agentcrush-test/1') => {
  const res = await fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': agent, ...(!live && { 'x-forwarded-for': `10.0.0.${caller}` }) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }),
  })
  return res.json()
}
const ASSISTANT = '/api/mcp/assistant'
/** A request as protocol version 2026-07-28 sends it: no handshake, version and client in every message. */
const modern = async (path, method, { version = '2026-07-28', headers = {}, meta, ...params } = {}) => {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'agentcrush-test/1', ...(!live && { 'x-forwarded-for': `10.0.0.${caller}` }),
      'mcp-protocol-version': version, 'mcp-method': method, ...(params.name && { 'mcp-name': params.name }), ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'm1', method, params: { ...params, _meta: meta || { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} } } }),
  })
  return { status: res.status, ...(await res.json()) }
}
const call = async (name, args, path = ASSISTANT) => (await rpc(path, 'tools/call', { name, arguments: args })).result

/** Minimal JSON Schema check: types, enum, required, nested properties and items. */
function conforms(value, schema, at = '$') {
  const types = [].concat(schema.type || [])
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  if (types.length) assert.ok(types.includes(actual), `${at}: got ${actual}, schema allows ${types}`)
  if (schema.enum) assert.ok(schema.enum.includes(value), `${at}: ${value} is not an allowed value`)
  if (actual === 'object') {
    for (const k of schema.required || []) assert.ok(k in value, `${at}.${k} is required`)
    for (const [k, s] of Object.entries(schema.properties || {})) if (k in value) conforms(value[k], s, `${at}.${k}`)
  }
  if (actual === 'array' && schema.items) value.forEach((v, i) => conforms(v, schema.items, `${at}[${i}]`))
}

let failed = 0
let caller = 0
const test = async (name, fn) => {
  caller++ // each local test is its own caller, so they don't share the 60 calls/minute limit
  try { await fn(); console.log(`ok    ${name}`) } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message}`) }
}

try {
  for (let i = 0; ; i++) {
    try { await fetch(base + ASSISTANT); break } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 1000)) }
  }
  const known = live ? 'crewai' : 'good-agent'
  const other = live ? 'autogen' : 'quiet-agent'
  const { tools } = (await rpc(ASSISTANT, 'tools/list')).result
  const SAMPLE = {
    verify_counterparty: { handle: known }, find_agents: { q: 'agent' },
    compare_agents: { handles: [known, other] }, get_agent_history: { handle: known, days: 60 },
  }

  await test('offers exactly the four plugin tools, each annotated', () => {
    assert.deepEqual(tools.map((t) => t.name).sort(), Object.keys(SAMPLE).sort())
    for (const t of tools) {
      assert.ok(t.title)
      assert.equal(t.annotations.title, t.title)
      for (const h of ['readOnlyHint', 'destructiveHint', 'openWorldHint']) assert.equal(typeof t.annotations[h], 'boolean', `${t.name}.${h}`)
    }
  })
  await test('answers match their declared schema', async () => {
    for (const t of tools) {
      const r = await call(t.name, SAMPLE[t.name])
      assert.ok(!r.isError, `${t.name}: ${r.content[0].text}`)
      conforms(r.structuredContent, t.outputSchema, t.name)
      assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent)
    }
  })
  await test('nothing the assistant sees contains a price or a paid endpoint', async () => {
    const seen = [JSON.stringify(tools), JSON.stringify((await rpc(ASSISTANT, 'initialize', { protocolVersion: '2025-06-18' })).result)]
    for (const t of tools) seen.push((await call(t.name, SAMPLE[t.name])).content[0].text)
    const hit = seen.join('\n').match(/\$\d|x402|pro key|pricing|subscri|\/full\b|\/attest/i)
    assert.ok(!hit, `found "${hit?.[0]}"`)
  })
  await test('tools outside the plugin are refused', async () => {
    assert.equal((await rpc(ASSISTANT, 'tools/call', { name: 'get_top_movers', arguments: {} })).error.code, -32602)
  })
  await test('an untracked agent is unknown, not an error and not a verdict', async () => {
    const r = await call('verify_counterparty', { handle: 'zzqx-unknown-agent-000' })
    assert.ok(!r.isError)
    assert.equal(r.structuredContent.tracked, false)
    assert.equal(r.structuredContent.decision, null)
  })
  await test('an address we have no record of is unknown, even when it contains a tracked name', async () => {
    const r = (await call('verify_counterparty', { handle: `https://github.com/zzqx/${known}` })).structuredContent
    assert.equal(r.tracked, false)
    assert.equal(r.decision, null)
    assert.match(r.reason, /unknown, not bad/)
  })
  if (!live) await test('a check shows the evidence we hold, and an archived project never gets proceed', async () => {
    const good = (await call('verify_counterparty', { handle: 'good-agent' })).structuredContent
    assert.equal(good.decision, 'proceed')
    assert.deepEqual([good.evidence.repository.owner, good.evidence.repository.stars, good.evidence.repository.archived], ['example', 1234, false])
    assert.deepEqual(good.evidence.packages.map((p) => p.name), ['good-agent'], 'only packages matched with high confidence')
    const closed = (await call('verify_counterparty', { handle: 'twin' })).structuredContent
    assert.deepEqual([closed.decision, closed.active_last_30_days], ['caution', true])
    assert.ok(closed.reason_codes.includes('repository_archived'))
    assert.match(closed.reason, /makers have archived/)
    const light = (await call('verify_counterparty', { handle: 'new-agent' })).structuredContent.evidence
    assert.deepEqual([light.repository.stars, light.repository.archived], [996, null], 'only the daily reading: stars, and nothing about archiving')
    assert.equal((await call('verify_counterparty', { handle: 'silent-agent' })).structuredContent.evidence, null)
  })
  await test('something we do not track gets live facts, without a verdict or a price', async () => {
    const schema = tools.find((t) => t.name === 'verify_counterparty').outputSchema
    const core = async (tool, a) => (tool === 'search_agents' ? { agents: a.query.includes('shared') ? [{ handle: 'a', name: 'A' }, { handle: 'b', name: 'B' }] : [] } : { error: 'not found' })
    const entry = { registry_name: 'com.example/pay', publisher: { type: 'domain', id: 'example.com' }, address: 'https://example.com/pay', runs_on_publisher_domain: true, title: 'x' }
    const facts = { checked_at: 'now', target: 'https://example.com/pay', live: { type: 'paid_service', result: 'working', quote: { price_usd: 0.05 } }, publisher: entry, same_name: [], summary: 'It answers and asks for $0.05 per call. Published.', not_checked: 'More.' }
    const ask = (handle, answer) => runAssistantTool(core, 'verify_counterparty', { handle }, async () => answer)
    const r = await ask('https://example.com/pay', facts)
    conforms(r, schema)
    const tested = await ask('tavily-mcp', { ...facts, start_test: startTestOf('tavily-mcp') })
    conforms(tested, schema)
    assert.deepEqual([tested.decision, tested.live_check.start_test.tools_listed, r.live_check.start_test], [null, 5, null])
    assert.equal(r.decision, null)
    assert.equal(r.live_check.publishers[0].publisher, 'example.com')
    assert.equal(r.live_check.summary, 'It answers and asks for payment per call. Published.')
    assert.ok(!/\$|0\.05|title/.test(JSON.stringify(r)))
    const name = await ask('Example', { ...facts, live: null, publisher: null, target: 'Example', same_name: [entry, { ...entry, runs_on_publisher_domain: false }], summary: 'Two.' })
    conforms(name, schema)
    assert.deepEqual([name.live_check.address, name.live_check.publishers.length], [null, 2])
    assert.equal((await ask('nothing', null)).live_check, null)
    assert.equal((await ask('https://shared.example.com/x', facts)).live_check, null, 'our own entries come first')
  })
  await test('the index-only address has the same four tools, but never names or makes a live check', async () => {
    const path = `${ASSISTANT}/lookup`
    const list = (await rpc(path, 'tools/list')).result.tools
    assert.deepEqual(list.map((t) => t.name), tools.map((t) => t.name))
    assert.ok(list.every((t) => t.annotations.openWorldHint === false && t.annotations.readOnlyHint === true))
    const ask = async (handle) => (await rpc(path, 'tools/call', { name: 'verify_counterparty', arguments: { handle } })).result.structuredContent
    const unknown = await ask('https://nobody.example.net/mcp')
    assert.deepEqual([unknown.tracked, unknown.decision], [false, null])
    assert.ok(!/live_check|contacted/.test(JSON.stringify([list, unknown])))
    assert.equal((await ask(known)).handle, known)
    assert.equal((await rpc(path, 'tools/call', { name: 'get_top_movers', arguments: {} })).error.code, -32602)
  })
  await test('protocol 2026-07-28 works on both servers, next to the older versions', async () => {
    for (const [path, count] of [[ASSISTANT, 4], ['/api/mcp/v1', 14]]) {
      const found = await modern(path, 'server/discover')
      assert.deepEqual([found.status, found.id, found.result.resultType, found.result.supportedVersions[0], found.result.cacheScope], [200, 'm1', 'complete', '2026-07-28', 'public'])
      assert.ok(found.result.supportedVersions.includes('2025-11-25') && found.result.capabilities.tools && found.result.instructions && found.result.ttlMs > 0)
      assert.equal(found.result._meta['io.modelcontextprotocol/serverInfo'].name, 'AgentCrush')
      assert.ok(!('protocolVersion' in found.result) && !('serverInfo' in found.result))
      const list = (await modern(path, 'tools/list')).result
      assert.deepEqual([list.tools.length, list.resultType, list.ttlMs > 0], [count, 'complete', true])
      const checked = (await modern(path, 'tools/call', { name: 'verify_counterparty', arguments: { handle: known } })).result
      assert.deepEqual([checked.resultType, checked.structuredContent.handle, 'ttlMs' in checked], ['complete', known, false])
      assert.equal((await rpc(path, 'initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18')
    }
  })
  await test('protocol 2026-07-28: wrong requests get the status and code the spec names', async () => {
    const error = async (...a) => { const r = await modern(ASSISTANT, ...a); return [r.status, r.error?.code] }
    const old = await modern(ASSISTANT, 'tools/list', { version: '1900-01-01' })
    assert.deepEqual([old.status, old.error.code, old.error.data.requested, old.error.data.supported[0]], [400, -32022, '1900-01-01', '2026-07-28'])
    assert.deepEqual(await error('tools/list', { headers: { 'mcp-method': 'tools/call' } }), [400, -32020])
    assert.deepEqual(await error('tools/call', { name: 'find_agents', headers: { 'mcp-name': 'other' } }), [400, -32020])
    assert.deepEqual(await error('server/discover', { meta: {} }), [400, -32602])
    assert.deepEqual(await error('initialize'), [404, -32601])
    assert.deepEqual(await error('no/such'), [404, -32601])
    assert.equal((await modern(ASSISTANT, 'tools/call', { name: 'get_top_movers' })).error.code, -32602)
    const encoded = `=?base64?${Buffer.from('find_agents').toString('base64')}?=`
    assert.equal((await modern(ASSISTANT, 'tools/call', { name: 'find_agents', arguments: { q: 'agent' }, headers: { 'mcp-name': encoded } })).status, 200)
  })
  await test('bad input gives a useful error', async () => {
    assert.match((await call('verify_counterparty', {})).content[0].text, /handle is required/)
    assert.match((await call('compare_agents', { handles: ['a'] })).content[0].text, /2 to 5/)
    // comparing reads the index only, so it neither makes nor announces a live check
    const compared = (await call('compare_agents', { handles: [known, 'https://nobody.example.net/mcp'] })).structuredContent.agents
    assert.equal(compared[1].tracked, false)
    assert.ok(!/live_check/.test(JSON.stringify([compared, tools.find((t) => t.name === 'compare_agents')])))
    assert.match((await call('get_agent_history', { handle: known, date: 'yesterday' })).content[0].text, /YYYY-MM-DD/)
  })
  await test('a share or trend is only given with at least 7 days behind it', async () => {
    const ask = async (tool, answer) => runAssistantTool(async () => answer, tool, { handle: 'x' })
    const row = (date, rank) => ({ date, rank, alive: null })
    const old = Array.from({ length: 20 }, (_, i) => row(`2026-12-${String(i + 7).padStart(2, '0')}`, 6))
    const history = (days, n) => ({ handle: 'x', snapshot_count: 20 + n, activity_days_observed: n, alive_days_pct: 100, summary: { rank_start: 36, rank_current: 35, trend: 'flat' }, history: [...old, ...days] })
    const one = await ask('get_agent_history', history([row('2026-12-27', 36)], 1))
    conforms(one, tools.find((t) => t.name === 'get_agent_history').outputSchema)
    assert.deepEqual([one.activity_days_observed, one.active_days_pct, one.compared_from, one.rank_start, one.rank_current, one.trend], [null, null, null, null, 35, null])
    const week = Array.from({ length: 7 }, (_, i) => row(new Date(Date.UTC(2026, 11, 27 + i)).toISOString().slice(0, 10), 36))
    const seven = await ask('get_agent_history', history(week, 7))
    assert.deepEqual([seven.active_days_pct, seven.compared_from, seven.rank_start, seven.trend], [100, '2026-12-27', 36, 'flat'])
    const check = await ask('verify_counterparty', { handle: 'x', track_record: { days_observed: 220, activity_days_observed: 1, alive_days_pct: 100 } })
    assert.deepEqual([check.activity_days_observed, check.active_days_pct], [null, null])
    for (const r of [one, seven, check]) assert.ok(!('days_observed' in r), 'the length of our record is not published')
  })
  await test('N days of history are N days, and six days are too few for a share', async () => {
    for (const days of [1, 6, 7]) {
      const core = (await call('get_agent_history', { handle: known, days }, '/api/mcp/v1')).structuredContent
      const mine = (await call('get_agent_history', { handle: known, days })).structuredContent
      assert.ok(core.history.length <= days && mine.daily.length <= days, `${days} days gave ${core.history.length} and ${mine.daily.length} rows`)
      if (days < 7) assert.deepEqual([core.alive_days_pct, mine.active_days_pct], [null, null])
    }
  })
  await test('history is capped at 30 rows', async () => {
    assert.ok((await call('get_agent_history', { handle: known, days: 60 })).structuredContent.daily.length <= 30)
  })

  if (!live) {
    await test('verdicts are the same as v1', async () => {
      for (const handle of ['good-agent', 'quiet-agent', 'gone-agent', 'new-agent']) {
        const mine = (await call('verify_counterparty', { handle })).structuredContent
        const core = (await call('verify_counterparty', { handle }, '/api/mcp/v1')).structuredContent
        assert.equal(mine.decision, core.decision)
        assert.equal(mine.reason, core.reason)
      }
      assert.equal((await call('verify_counterparty', { handle: 'good-agent' })).structuredContent.decision, 'proceed')
      assert.equal((await call('verify_counterparty', { handle: 'quiet-agent' })).structuredContent.decision, 'caution')
      assert.equal((await call('verify_counterparty', { handle: 'gone-agent' })).structuredContent.decision, 'caution')
    })
    await test('activity comes from dated signals, never from the old label', async () => {
      const silent = (await call('verify_counterparty', { handle: 'silent-agent' })).structuredContent
      assert.equal(silent.active_last_30_days, null)
      assert.equal(silent.active_days_pct, null)
      assert.equal(silent.decision, 'caution')
      const v1 = (await call('verify_counterparty', { handle: 'silent-agent' }, '/api/mcp/v1')).structuredContent
      assert.ok(v1.reason_codes.includes('activity_unknown'))
      // quiet-agent's older rows all carry the frozen "true": none of them may count as active
      const quiet = (await call('get_agent_history', { handle: 'quiet-agent', days: 60 })).structuredContent
      assert.equal(quiet.active_days_pct, 0)
      const found = (await call('find_agents', { q: 'silent' })).structuredContent.agents[0]
      assert.equal(found.active_last_30_days, null)
    })
    await test('a display name finds the agent; a loose name only gets suggestions', async () => {
      assert.equal((await call('verify_counterparty', { handle: 'Good Agent' })).structuredContent.handle, 'good-agent')
      const loose = (await call('verify_counterparty', { handle: 'good' })).structuredContent
      assert.equal(loose.tracked, false)
      assert.equal(loose.suggestions[0].handle, 'good-agent')
    })
    await test('the address on record finds the tool, and an archived duplicate does not get in the way', async () => {
      for (const handle of ['https://github.com/acme/tool-server.git', 'http://www.tool.example.org/?token=secret', 'tool.example.org']) {
        const r = (await call('verify_counterparty', { handle })).structuredContent
        assert.equal(r.handle, 'tool-server', handle)
      }
    })
    await test('the trust answer never disagrees with the verdict', async () => {
      for (const handle of live ? ['crewai', 'aaif_goose_goose'] : ['good-agent', 'quiet-agent', 'new-agent', 'closed']) {
        const [trust, check] = await Promise.all([fetch(`${base}/api/agent/${handle}/trust`).then((r) => r.json()), fetch(`${base}/api/trust/evaluate?handle=${handle}`).then((r) => r.json())])
        assert.equal(trust.verdict, check.verdict, handle)
        assert.equal(trust.delegation_hint, check.reason, handle)
        assert.ok({ proceed: ['verified', 'provisional'], caution: ['unverified'], reject: ['low_trust'] }[trust.verdict].includes(trust.classification), `${handle}: ${trust.classification}`)
      }
    })

    await test('an old duplicate gets the current entry in every answer about one agent', async () => {
      const dir = new URL('../src/app/api/agent/[handle]/', import.meta.url)
      for (const name of readdirSync(dir)) assert.match(readFileSync(new URL(`${name}/route.js`, dir), 'utf8'), /currentEntry\(|evaluateTrust\(/, `${name} answers for an archived entry`)
      if (live) return
      for (const name of ['llm-summary', 'trust', 'changes']) {
        const answer = await (await fetch(`${base}/api/agent/old-tool-server/${name}`)).json()
        assert.equal(answer.handle, 'tool-server', name)
        assert.match(answer.note, /"old-tool-server" is an old duplicate/, name)
        assert.ok(!/old duplicate/.test((await (await fetch(`${base}/api/agent/tool-server/${name}`)).json()).note ?? ''), name)
      }
      const missing = await (await fetch(`${base}/api/agent/tool-serve/llm-summary`)).json()
      assert.ok(JSON.stringify(missing).includes('tool-server') && !JSON.stringify(missing).includes('old-tool-server'), 'suggestions leave out old duplicates')
    })

    await test('an address on an archived copy points to the current entry; one without a current entry gets caution', async () => {
      const twin = (await call('verify_counterparty', { handle: 'https://twin.example.org' })).structuredContent
      assert.equal(twin.decision, null)
      assert.deepEqual(twin.suggestions.map((s) => s.handle), ['twin'])
      assert.equal((await call('verify_counterparty', { handle: 'https://closed.example.org' })).structuredContent.decision, 'caution')
    })
    await test('an old duplicate gets the answer of the current entry with the same repository', async () => {
      const now = (await call('verify_counterparty', { handle: 'tool-server' })).structuredContent
      const old = (await call('verify_counterparty', { handle: 'old-tool-server' })).structuredContent
      assert.deepEqual([old.handle, old.decision, old.rank], ['tool-server', now.decision, now.rank])
      assert.match(old.reason, /^This answer is for "tool-server".*"old-tool-server" is an old duplicate/)
      const past = (await call('get_agent_history', { handle: 'old-tool-server' })).structuredContent
      assert.equal(past.handle, 'tool-server')
      assert.match(past.note, /old duplicate/)
      const found = (await call('find_agents', { q: 'tool server' })).structuredContent.agents.map((a) => a.handle)
      assert.ok(!found.includes('old-tool-server'))
    })
    await test('an entry taken off the site is not tracked, by name or by address', async () => {
      for (const handle of ['removed-copy', 'https://removed.example.org']) {
        const r = (await call('verify_counterparty', { handle })).structuredContent
        assert.deepEqual([r.tracked, r.decision], [false, null], handle)
      }
    })
    await test('lookalike, deeper and shared addresses never get a verdict', async () => {
      for (const handle of ['https://tool.example.org.evil.com', 'https://tool.example.org@evil.com/', 'https://github.com/acme/tool-server/tree/main/other', 'https://eviltool.example.org']) {
        assert.equal((await call('verify_counterparty', { handle })).structuredContent.decision, null, handle)
      }
      const shared = (await call('verify_counterparty', { handle: 'https://example.com/' })).structuredContent
      assert.equal(shared.decision, null)
      assert.ok(shared.suggestions.length > 1)
    })
    await test('each check is counted once, with the assistant and never the raw client name', async () => {
      const count = async (path, agent, meta) => {
        mock.counted.length = 0
        await rpc(path, 'tools/call', { name: 'verify_counterparty', arguments: { handle: 'Good Agent' }, ...(meta && { _meta: meta }) }, agent)
        await new Promise((r) => setTimeout(r, 300))
        return mock.counted.join()
      }
      // Direct v1 calls also record how the call ended, under its own key, which the call totals leave out.
      const named = { 'io.modelcontextprotocol/clientInfo': { name: 'ChatGPT', version: '1' } }
      assert.equal(await count(ASSISTANT, 'claude-code/2.1 (jane-laptop)'), '/api/mcp/assistant#verify_counterparty:personal:claude-code')
      assert.equal(await count('/api/mcp/v1', 'node', named), '/api/mcp/v1#verify_counterparty:personal:chatgpt,/api/mcp/v1/outcome#verify_counterparty')
      assert.equal(await count('/api/mcp/v1', 'jane-script/1'), '/api/mcp/v1#verify_counterparty:other,/api/mcp/v1/outcome#verify_counterparty')
      assert.equal(await count(ASSISTANT), '/api/mcp/assistant#verify_counterparty:self')
    })
    await test('v1: every tool returns structured content that fits its schema', async () => {
      const v1 = (await rpc('/api/mcp/v1', 'tools/list')).result.tools
      assert.equal(v1.length, 14)
      const args = { handle: known, handles: [known, other], q: 'agent', query: 'agent', category: 'developer' }
      for (const t of v1) {
        const r = await call(t.name, Object.fromEntries((t.inputSchema.required || []).map((k) => [k, args[k]])), '/api/mcp/v1')
        assert.ok(r && !r.isError, `${t.name}: ${r?.content[0].text}`)
        conforms(r.structuredContent, t.outputSchema, t.name)
      }
    })
  }
} finally {
  cleanup()
}
console.log(failed ? `\n${failed} failed` : '\nAll passed')
process.exit(failed ? 1 : 0)
