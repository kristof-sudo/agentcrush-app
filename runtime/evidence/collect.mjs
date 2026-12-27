#!/usr/bin/env node
/**
 * Reads the public sources in sources.mjs for every active agent with a repository, in turns: the ones read
 * longest ago come first, whoever they are. Stores one row per agent and day in agent_evidence.
 *
 *   node runtime/evidence/collect.mjs --dry-run [--max 5]
 *   node runtime/evidence/collect.mjs --write [--max 300] [--minutes 60]
 *
 * Needs GITHUB_TOKEN and migrations/20261227_1400_agent_evidence.sql.
 */
import { arg, connect, mode, must, pages, today } from '../services/db.mjs'
import { collect } from './sources.mjs'

const write = mode()
const max = Number(arg('max', 300))
const until = Date.now() + Number(arg('minutes', 60)) * 60000
const db = connect()
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
if (!token) throw new Error('GITHUB_TOKEN not set')

// The address first, like the rest of the site: some stored names are cut off at a dot.
const repoOf = (a) => String(a.github_url || '').match(/github\.com\/([^/\s]+\/[^/\s?#]+)/i)?.[1].replace(/\.git$/, '') || a.github_full_name || null

const agents = []
for await (const rows of pages(db, 'agents', 'id, handle, github_full_name, github_url', { filter: (q) => q.eq('status', 'active') })) {
  agents.push(...rows.map((a) => ({ id: a.id, handle: a.handle, repo: repoOf(a) })).filter((a) => a.repo))
}
const lastRead = new Map()
for await (const rows of pages(db, 'agent_evidence_latest', 'agent_id, read_on, repo_asked', { by: 'agent_id' })) for (const r of rows) lastRead.set(r.agent_id, r)

const packages = new Map()
for (let from = 0; ; from += 1000) {
  const rows = must(await db.from('agent_package_mapping_latest').select('agent_id, registry, package_name')
    .in('mapping_status', ['high_auto', 'good_warn']).gte('confidence', 85)
    .order('agent_id').order('registry').order('package_name').range(from, from + 999))
  for (const r of rows) packages.set(r.agent_id, [...(packages.get(r.agent_id) || []), { registry: r.registry, name: r.package_name }])
  if (rows.length < 1000) break
}

// A reading of another repository doesn't count, so an agent whose address changed is as new.
const turn = (a) => { const r = lastRead.get(a.id); return r?.repo_asked === a.repo ? r.read_on : '' }
const due = agents.filter((a) => lastRead.get(a.id)?.read_on !== today())
  .sort((a, b) => turn(a).localeCompare(turn(b)) || a.id.localeCompare(b.id)).slice(0, max)

let stored = 0, failed = 0, partial = 0, inARow = 0
for (const a of due) {
  if (Date.now() > until) { console.log('[evidence] time is up'); break }
  const e = await collect({ repo: a.repo, packages: (packages.get(a.id) || []).slice(0, 5) }, token)
  if (!e.repo) {
    // Nothing is stored, so the agent stays first in line. Many in a row means the problem is on our side.
    failed++; inARow++
    console.error(`[evidence] ${a.handle}: ${e.errors.join('; ')}`)
    if (inARow >= 10) { console.error('[evidence] 10 failures in a row, stopping'); process.exitCode = 1; break }
    continue
  }
  inARow = 0
  if (e.errors.length) partial++
  if (write) must(await db.from('agent_evidence').insert({ agent_id: a.id, repo_asked: a.repo, repo: e.repo, issues: e.issues, advisories: e.advisories, packages: e.packages, errors: e.errors }))
  else console.log(JSON.stringify({ handle: a.handle, ...e }))
  stored++
}
console.log(`[evidence] ${write ? 'stored' : 'read'} ${stored} of ${due.length} due, ${partial} with a part missing, ${failed} failed`)
