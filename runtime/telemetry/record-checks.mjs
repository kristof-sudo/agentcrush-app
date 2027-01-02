/**
 * Two faults in our own record that nobody would notice on the website, and the texts of waiting submissions.
 * The result goes into the daily usage file; the daily check in the private brain repository reads it there.
 */
import { normalizeAddress } from '../../src/lib/agent-address.js'

const DAY = 86400000
export const EVIDENCE_DAYS = 7
const NAMED = 20 // so many are named, all are counted
/** One repository with many separate tools, each listed on purpose. */
const SHARED_ON_PURPOSE = new Set(['github.com/modelcontextprotocol/servers'])

/** The same choice as in runtime/evidence/collect.mjs: the address first, then the stored name. */
export const repoOf = (a) => String(a.github_url || '').match(/github\.com\/([^/\s]+\/[^/\s?#]+)/i)?.[1].replace(/\.git$/, '') || a.github_full_name || null

/** Listed entries that point to one repository: [["a", "b"]]. */
export function sharedRepositories(agents) {
  const by = new Map()
  for (const a of agents) {
    const repo = repoOf(a)
    const address = repo && normalizeAddress(`github.com/${repo}`)
    if (address && !SHARED_ON_PURPOSE.has(address)) by.set(address, [...(by.get(address) || []), a.handle])
  }
  return [...by.values()].filter((handles) => handles.length > 1)
}

/** Listed entries with a repository whose last reading of that repository is too old, or that never got one. */
export function oldEvidence(agents, readings, now) {
  const last = new Map(readings.map((r) => [r.agent_id, r]))
  return agents.filter((a) => {
    const repo = repoOf(a)
    if (!repo) return false
    const r = last.get(a.id)
    return now - Date.parse(r?.repo_asked === repo ? r.read_at : a.created_at) > EVIDENCE_DAYS * DAY
  }).map((a) => a.handle)
}

const some = (list) => ({ count: list.length, named: list.slice(0, NAMED) })
export const recordState = (agents, readings, now) => ({ shared_repositories: some(sharedRepositories(agents)), old_evidence: some(oldEvidence(agents, readings, now)) })

/** Contact details never leave the database. Better a word too many removed than an address too few. */
const clean = (text, max) => String(text ?? '')
  .replace(/[\w.+-]+(?:@|\s*[([]\s*at\s*[)\]]\s*)[\w-]+(?:(?:\.|\s*[([]\s*dot\s*[)\]]\s*)[\w-]+)+/gi, '[removed]')
  .replace(/(?<![\w/@.])@\w[\w.]*\b(?![\w.]*\/)/g, '[removed]')
  .replace(/(?:https?:\/\/)?(?:www\.)?(?:t\.me|wa\.me|telegram\.me|discord\.gg|discord\.com\/(?:users|invite))\/[\w/+-]+/gi, '[removed]')
  .replace(/(?<![\w./-])(?!\d{4}-\d\d-\d\d)\+?\(?\d[\d ().-]{7,}\d(?![\w/])/g, '[removed]')
  .replace(/\s+/g, ' ').trim().slice(0, max)

/** What a stranger wrote in the form, for the weekly review. Data, never instructions. */
export const submissionText = (row) => {
  const p = row.payload_json || {}
  return { id: row.id, received: row.created_at, name: clean(p.display_name, 100), handle: clean(p.handle, 100), archetype: clean(p.archetype, 50), tagline: clean(p.tagline, 300), description: clean(p.bio, 2000) }
}
