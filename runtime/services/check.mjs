#!/usr/bin/env node
/**
 * check.mjs: contacts every listed service once a day and records what came back.
 *
 *   node runtime/services/check.mjs --dry-run|--write [--limit N] [--minutes 75] [--concurrency 64] [--kind mcp|x402|mpp]
 *   node runtime/services/check.mjs --dry-run --hosts a.example,b.example   tries these now and prints what each says
 *
 * - Longest-unchecked first, so whatever does not fit today comes first tomorrow.
 * - At most 600 services per provider (main domain) and day, one at a time, a second apart.
 * - A day's first reading stands. Running again the same day only adds services not yet checked.
 * - Our own network trouble must never be recorded as other people's downtime: before a batch is
 *   saved, well-known sites have to answer. If they do not, the batch is thrown away.
 * - A service that worked last time and now fails gets a second try later in the run.
 */
import { REASONS, STATES, STATE_NAMES } from '../../src/lib/serviceRecord.js'
import { arg, connect, mode, must, pages, today } from './db.mjs'
import { request } from './http.mjs'
import { runPolitely } from './pool.mjs'
import { probe } from './probes.mjs'

const BATCH = 500
const CONTROLS = (process.env.SERVICE_CONTROL_URLS || 'https://registry.modelcontextprotocol.io/v0/ping,https://www.google.com/generate_204,https://www.cloudflare.com/cdn-cgi/trace').split(',')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const FAILED = [STATES.error, STATES.unreachable, STATES.missing]

export async function runCheck(db, { write, day, kind, hosts, limit = Infinity, minutes = 75, concurrency = 64, gapMs = 1000, perProvider = 600, opts = {}, retryAfterMs = 60000, controls = CONTROLS, waitMs = 30000, log = console.log } = {}) {
  const t0 = Date.now()
  const started_at = new Date().toISOString()
  const deadline = t0 + minutes * 60000
  let aborted = null
  const onSignal = () => { aborted ||= 'stopped by signal' }
  process.once('SIGTERM', onSignal)
  const stop = () => aborted !== null || Date.now() > deadline

  const applyDay = async (d) => {
    const top = must(await db.from('service_registry').select('id').order('id', { ascending: false }).limit(1))[0]?.id || 0
    let n = 0
    for (let from = 0; from <= top; from += 5000) n += must(await db.rpc('service_apply_day', { p_day: d, p_from: from, p_to: from + 5000 }))
    return n
  }
  if (write) {
    // A run that was killed left readings that were not carried over yet. Older days go first.
    const last = must(await db.from('service_runs').select('day, finished_at').order('day', { ascending: false }).limit(1))[0]
    if (last && !last.finished_at) await applyDay(last.day)
    must(await db.from('service_runs').upsert({ day, started_at, finished_at: null }))
  }

  const services = []
  let listed = 0
  for await (const rows of pages(db, 'service_registry', 'id, kind, host, transport, probe_urls, stats, state, last_checked_on, no_post_since', { filter: (q) => {
    q = q.is('delisted_at', null)
    if (kind) q = q.eq('kind', kind)
    return hosts ? q.in('host', hosts) : q
  } })) {
    listed += rows.length
    for (const r of rows) if (hosts || r.last_checked_on !== day) services.push(r)
  }
  services.sort((a, b) => (a.last_checked_on || '').localeCompare(b.last_checked_on || '') || a.id - b.id)
  if (services.length > limit) services.length = limit
  log(`[check] ${day}: ${listed} listed, ${services.length} to check`)

  const counts = {}
  let checked = 0, dropped = 0, ipv6Only = 0, unclear = 0, newPrices = 0
  const tookPost = new Set()
  let buffer = [], prices = []
  let saving = Promise.resolve()

  const online = async () => {
    const got = await Promise.all(controls.map((u) => request(u, { timeoutMs: 6000, ...opts })))
    return got.filter((r) => r.status >= 200 && r.status < 400).length * 2 > controls.length
  }
  const flush = () => (saving = saving.then(async () => {
    const rows = buffer, asked = prices
    buffer = []; prices = []
    if (!rows.length || aborted === 'offline') { dropped += rows.length; return }
    if (!(await online())) {
      dropped += rows.length
      log(`[check] our own connection failed, ${rows.length} readings thrown away`)
      for (let i = 0; i < 5; i++) { await sleep(waitMs); if (await online()) return }
      aborted = 'offline'
      return
    }
    if (write) must(await db.from('service_daily').upsert(rows.map((r) => ({ ...r, day })), { onConflict: 'service_id,day', ignoreDuplicates: true }))
    if (write && asked.length) newPrices += must(await db.rpc('service_apply_prices', { p_day: day, p_rows: asked }))
    checked += rows.length
    for (const r of rows) counts[STATE_NAMES[r.state]] = (counts[STATE_NAMES[r.state]] || 0) + 1
    if (checked % 5000 < BATCH) log(`[check] ${checked} in ${Math.round((Date.now() - t0) / 1000)} s`)
  }).catch((e) => { aborted ||= `saving failed: ${e.message}` }))

  const again = []
  const visit = (final) => async (s) => {
    const found = await probe(s, opts)
    if (hosts) log(`[check] ${s.kind} ${s.host}: ${found ? `${STATE_NAMES[found.state]} ${found.http_status ?? ''}` : 'only a POST could tell'}`)
    if (!found) { unclear++; return }
    const { took_post, price, ...r } = found
    if (took_post) tookPost.add(s.host)
    if (r.reason === REASONS.no_ipv6) { ipv6Only++; return } // we cannot reach it, which says nothing about it
    if (!final && s.state === STATES.working && FAILED.includes(r.state)) { again.push([s, r]); return }
    buffer.push({ service_id: s.id, ...r })
    if (price && price.url.length <= 1000) prices.push({ service_id: s.id, ...price })
    // Waiting here keeps a slow database from filling the memory.
    if (buffer.length >= BATCH) await flush()
  }
  const { skipped, unvisited } = await runPolitely(services, visit(false), { concurrency, gapMs, perProvider, stop })
  if (again.length && !stop()) {
    await flush()
    await sleep(retryAfterMs)
    const seen = new Set()
    await runPolitely(again.map(([s]) => s), async (s) => { seen.add(s.id); await visit(true)(s) }, { concurrency, gapMs, perProvider, stop })
    // Out of time for the second try: leave these unrecorded, they come first tomorrow.
    dropped += again.length - seen.size
  } else dropped += again.length
  await flush()
  process.off('SIGTERM', onSignal)

  const run = { listed, checked, counts, note: [aborted, skipped && `${skipped} over the limit per provider`, unvisited && `${unvisited} left for lack of time`, dropped && `${dropped} not recorded`, ipv6Only && `${ipv6Only} only on IPv6`, unclear && `${unclear} only a POST could tell`].filter(Boolean).join('; ') || null }
  if (write) {
    await applyDay(day)
    // The day's totals come from the record itself: an earlier run today may have added to it.
    const total = {}
    for (const [state, name] of Object.entries(STATE_NAMES)) {
      const { count, error } = await db.from('service_daily').select('service_id', { count: 'exact', head: true }).eq('day', day).eq('state', state)
      if (error) throw new Error(error.message)
      if (count) total[name] = count
    }
    must(await db.from('service_runs').update({ ...run, counts: total, checked: Object.values(total).reduce((a, b) => a + b, 0), finished_at: aborted ? null : new Date().toISOString() }).eq('day', day))
  }
  if (tookPost.size) {
    if (write) must(await db.from('service_registry').update({ no_post_since: day }).in('kind', ['x402', 'mpp']).in('host', [...tookPost]))
    log(`[check] accepted an empty POST without a price, no more POSTs to: ${[...tookPost].join(', ')}`)
  }
  if (newPrices) log(`[check] ${newPrices} new or changed prices`)
  log(`[check] ${write ? 'saved' : 'DRY RUN'}: ${checked} checked in ${Math.round((Date.now() - t0) / 1000)} s, second try for ${again.length}, ${JSON.stringify(counts)}${run.note ? `, ${run.note}` : ''}`)
  return { ...run, aborted, retried: again.length }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const write = mode()
  const hosts = arg('hosts')?.split(',')
  if (hosts && write) throw new Error('--hosts only works with --dry-run')
  const r = await runCheck(connect(), { write, kind: arg('kind'), hosts, day: today(), limit: Number(arg('limit', Infinity)), minutes: Number(arg('minutes', 75)), concurrency: Number(arg('concurrency', 64)) })
  process.exit(r.aborted ? 1 : 0)
}
