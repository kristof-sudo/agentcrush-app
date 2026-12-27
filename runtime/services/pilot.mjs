#!/usr/bin/env node
/**
 * Sizing run for the daily service check: contacts about 3,000 listed services and prints how long
 * it took, what it cost in CPU and memory, and what came back. Uses no database and saves nothing.
 *
 *   node runtime/services/pilot.mjs
 */
import { readFileSync } from 'node:fs'
import { REASON_NAMES, STATE_NAMES } from '../../src/lib/serviceRecord.js'
import { runPolitely } from './pool.mjs'
import { probe } from './probes.mjs'
import { groupOffers, servicesOf } from './sync.mjs'

const LIMIT_MS = Number(process.env.PILOT_SECONDS || 240) * 1000
const now = new Date().toISOString()
// Every 2,650th name of the registry on 2026-12-26, so the sample is spread over the whole list.
const STARTS = `
ai.explorescience/mcp
ai.teable/teable
app.openkrill/app-tracker
ch.zenarion/booking
com.alohafungi/store
com.clawhard/tick
com.eventpack/eventpack
com.hellokazoo/kazoo
com.lyricvideoai/lyricvideoai-mcp
com.offmean/offmean-mcp
com.rbacmap/rbacmap
com.spencermcw.data/distill
com.uliketechnology/pcb
de.wogrill/catalog
dev.webanalyzer/webanalyzer
immo.cherchertrouver/immobilier
io.github.Avivcha/pody-mcp
io.github.Correctover/mcp
io.github.J0401/fl-tax-roll-nal
io.github.OlsOls4/currencykit
io.github.Thorium/fsharp-refactor
io.github.anipottsbuilds/imessage-mcp
io.github.chaoz23/king-county-permit-status
io.github.dockndevai/mcp-laya
io.github.gloria2creator/yangmao-deals
io.github.jmshinhwa/autohotkey-toml-devicetree-snippets
io.github.majiayu000/keyspoor
io.github.mohammad-abbasi-sh/ciceksepeti-mcp
io.github.mrfentmen/moving-diy-furniture-wrap-pads-compare-mcp
io.github.nick-ma/uk-parliament-bills
io.github.pipeworx-io/ema-medicines
io.github.raulkivi/musicxml-abc-mcp
io.github.sadri-dridi/sm3-len
io.github.spiritpath/tenderfit
io.github.toolhail/gateway
io.github.zenod-ai/zenod
io.usefulapi/kennel-booker
mx.micm/mcp
pl.mojefigurki/mcp
tours.yournext/guide
`.trim().split('\n')
const pick = new Map()
for (const s of STARTS) {
  const r = await fetch(`https://registry.modelcontextprotocol.io/v0/servers?limit=100&version=latest&cursor=${encodeURIComponent(s)}`)
  if (!r.ok) { console.log('page', s, r.status); continue }
  for (const e of (await r.json()).servers || []) for (const f of servicesOf(e, now)) pick.set(f.service.service_key, f.service)
}
try {
  const c = JSON.parse(readFileSync('/tmp/agentcrush-x402-demand-index-300.json', 'utf8'))
  groupOffers(c.items, now).filter((_, i) => i % 20 === 0).forEach((s) => pick.set(s.service_key, s))
} catch (e) { console.log('no x402 list here:', e.message) }
const list = [...pick.values()].sort(() => Math.random() - 0.5)
console.log(`${list.length} services on ${new Set(list.map((s) => s.host)).size} hosts`)

const counts = {}, reasons = {}, ms = []
const cpu0 = process.cpuUsage(), t0 = Date.now()
const run = await runPolitely(list, async (s) => {
  const r = await probe(s); if (!r) return
  const k = `${s.kind} ${STATE_NAMES[r.state]}`
  counts[k] = (counts[k] || 0) + 1; ms.push(r.latency_ms)
  if (r.reason) reasons[REASON_NAMES[r.reason]] = (reasons[REASON_NAMES[r.reason]] || 0) + 1
}, { concurrency: 48, gapMs: 1000, perProvider: 600, stop: () => Date.now() - t0 > LIMIT_MS })
const sec = (Date.now() - t0) / 1000
const c = process.cpuUsage(cpu0)
ms.sort((a, b) => a - b)
console.log(JSON.stringify({ done: ms.length, unvisited: run.unvisited, seconds: sec, per_second: ms.length / sec, cpu_ms_per_check: (c.user + c.system) / 1000 / ms.length, median_ms: ms[ms.length >> 1], p90_ms: ms[Math.floor(ms.length * 0.9)], mean_ms: ms.reduce((a, b) => a + b, 0) / ms.length, peak_mb: process.resourceUsage().maxRSS / 1024, counts, reasons }, null, 1))
process.exit(0)
