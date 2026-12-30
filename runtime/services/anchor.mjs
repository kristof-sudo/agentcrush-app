#!/usr/bin/env node
/**
 * anchor.mjs: fingerprints a finished day of service_daily, the same way snapshot-anchor-worker.mjs
 * does for agent_snapshots, in a chain of its own.
 *
 *   node runtime/services/anchor.mjs --dry-run|--write [--date YYYY-MM-DD] [--onchain]
 *
 * Without --date it handles every past day that has no fingerprint yet. With --onchain also every day
 * whose fingerprint is stored but not published, so a day whose publication failed is caught up.
 * Only days that are over can be fingerprinted, because a day can still gain readings until midnight.
 * --onchain SPENDS a network fee, so it also needs ANCHOR_SERVICES_ENABLED=1.
 */
import { serviceDayRoot } from '../../src/lib/serviceRecord.js'
import { arg, connect, mode, must, pages, today } from './db.mjs'

/** On 27 December 2026, the first night, paid services were asked with GET only. That day is not fingerprinted. */
const FIRST_DAY = '2026-12-28'

async function sendOnChain(root) {
  if (process.env.ANCHOR_SERVICES_ENABLED !== '1') { console.log('[services-anchor] on-chain skipped: ANCHOR_SERVICES_ENABLED is not 1'); return null }
  const { CdpClient } = await import('@coinbase/cdp-sdk')
  const cdp = new CdpClient()
  const acct = await cdp.evm.getOrCreateAccount({ name: process.env.ANCHOR_ACCOUNT || 'agentcrush-anchor' })
  const tx = await cdp.evm.sendTransaction({ address: acct.address, network: 'base', transaction: { to: acct.address, value: 0n, data: '0x' + root } })
  return tx.transactionHash
}

export async function anchorDay(db, day, { write, onchain = false, send = sendOnChain } = {}) {
  if (!(day < today())) throw new Error(`${day} is not over yet`)
  const old = must(await db.from('service_anchors').select('*').eq('day', day))[0]

  const keys = new Map()
  for await (const rows of pages(db, 'service_registry', 'id, service_key')) for (const r of rows) keys.set(r.id, r.service_key)
  const lines = []
  for await (const rows of pages(db, 'service_daily', 'service_id, state, http_status', { by: 'service_id', filter: (q) => q.eq('day', day) })) {
    for (const r of rows) lines.push({ service_key: keys.get(r.service_id), state: r.state, http_status: r.http_status })
  }
  if (!lines.length) throw new Error(`no readings for ${day}`)

  const prev = must(await db.from('service_anchors').select('merkle_root, chain_hash').lt('day', day).order('day', { ascending: false }).limit(1))[0]
  const root = serviceDayRoot(lines, prev?.chain_hash)
  // A published fingerprint is never replaced. If the rows changed, that has to be seen, not hidden.
  if (old && old.merkle_root !== root.merkle_root) throw new Error(`${day} no longer matches its stored fingerprint`)
  if (write && !old) must(await db.from('service_anchors').insert({ day, prev_root: prev?.merkle_root || null, ...root }))
  if (write && onchain && !old?.tx_hash) {
    const tx_hash = await send(root.merkle_root)
    if (tx_hash) must(await db.from('service_anchors').update({ tx_hash, chain: 'base-mainnet', anchored_at: new Date().toISOString() }).eq('day', day))
  }
  return root
}

/** Past days with a run but no fingerprint yet, oldest first, so one failed night is caught up. */
export async function openDays(db, first = FIRST_DAY, onchain = false) {
  const unpublished = onchain ? must(await db.from('service_anchors').select('day').gte('day', first).is('tx_hash', null).order('day').limit(60)).map((r) => r.day) : []
  const last = must(await db.from('service_anchors').select('day').order('day', { ascending: false }).limit(1))[0]?.day || ''
  const open = must(await db.from('service_runs').select('day').gte('day', first).gt('day', last || '1970-01-01').lt('day', today()).or('checked.is.null,checked.gt.0').order('day').limit(60)).map((r) => r.day)
  return [...unpublished, ...open]
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const write = mode()
  let failed = false
  const db = connect()
  if (arg('date') && arg('date') < FIRST_DAY) throw new Error(`the fingerprinted record starts on ${FIRST_DAY}`)
  const onchain = process.argv.includes('--onchain')
  const days = arg('date') ? [arg('date')] : await openDays(db, FIRST_DAY, onchain && process.env.ANCHOR_SERVICES_ENABLED === '1')
  if (!days.length) console.log('[services-anchor] nothing to fingerprint')
  for (const day of days) {
    try {
      const r = await anchorDay(db, day, { write, onchain })
      console.log(`[services-anchor] ${write ? 'stored' : 'DRY RUN'} ${day}: ${r.row_count} rows, root ${r.merkle_root}`)
    } catch (e) { failed = true; console.error(`[services-anchor] FAILED: ${e.message}`) }
  }
  process.exit(failed ? 1 : 0)
}
