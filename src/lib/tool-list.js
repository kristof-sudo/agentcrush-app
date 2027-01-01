/**
 * Many tools at once: which of the addresses an agent relies on answered in our latest nightly check?
 *
 * It only reads our own record, so nothing outside is contacted. Three groups, never a verdict:
 *   answered     it answered as what it is listed for, or asked for a sign-in
 *   problem      it did not
 *   no_result    not in our record, not checked, or the result says nothing about the tool
 */
import { readInput } from './live-check.js'
import { normalizeAddress } from './agent-address.js'
import { describeService } from './serviceLookup.js'
import { CHECK_CHANGED } from './serviceRecord.js'

export const MAX_TARGETS = 20
const COLUMNS = 'id, service_key, kind, address, stats, first_listed_at, delisted_at, state, state_since, last_checked_on, last_working_on, days_checked, days_working'
const GROUP = { working: 'answered', login: 'answered', answers: 'problem', missing: 'problem', error: 'problem', unreachable: 'problem' }
const CHECK_NOW = 'https://agentcrush.xyz/api/check/v1?target='

/** The addresses to look up, or an error in words. Queries and fragments are dropped: they can hold a key. */
export function readTargets(raw) {
  if (!Array.isArray(raw) || !raw.length) return { error: 'Give at least one https:// address.' }
  if (raw.length > MAX_TARGETS) return { error: `At most ${MAX_TARGETS} addresses per request.` }
  const targets = raw.map((t) => readInput(t)?.url)
  const bad = targets.findIndex((t) => !t)
  if (bad >= 0) return { error: `Address ${bad + 1} is not a public https:// address without a login or port. Names are not accepted here, because several publishers can use the same name.` }
  return { targets: [...new Set(targets)] }
}

const siteKeys = (address) => ['x402', 'mpp'].map((kind) => `${kind}:${address.split('/')[0]}`)

function resultOf(target, rows) {
  const address = normalizeAddress(target)
  const none = (note) => ({ target, status: 'no_result', note, check_now: CHECK_NOW + encodeURIComponent(target) })
  const exact = rows.filter((r) => r.address === address)
  // A paid service is recorded once per site, whatever page of it was asked about.
  const found = exact.length ? exact : rows.filter((r) => siteKeys(address).includes(r.service_key))
  if (!found.length) return none('Not in our record. That means unknown, not bad.')
  const seen = found.map((r) => ({ covers: r.kind === 'mcp' ? 'address' : 'site', ...describeService(r).checked }))
  if (seen.some((s) => !s.result)) return none('Listed, but we have no clear result for it.')
  if (new Set(seen.map((s) => s.result)).size > 1) return none('Several listings share this address and their results differ.')
  const [{ covers, last_day, result, meaning, same_result_since, last_working_day }] = seen
  if (!GROUP[result]) return none(meaning)
  const status = GROUP[result]
  return { target, status, result, meaning, covers, last_day, same_result_since, last_working_day, ...(status === 'problem' ? { check_now: CHECK_NOW + encodeURIComponent(target) } : {}) }
}

function inWords(count, total) {
  const parts = [`${count.answered} of ${total} answered in our latest check.`]
  if (count.problem) parts.push(`${count.problem} did not: check ${count.problem === 1 ? 'it' : 'them'} again now with check_now before you decide, because a tool can recover within the day.`)
  if (count.no_result) parts.push(`For ${count.no_result} we have no result, which means unknown, not bad.`)
  return parts.join(' ')
}

/** @param {string[]} targets from readTargets(). Throws when our record can't be read. */
export async function checkList(db, targets) {
  const addresses = [...new Set(targets.map(normalizeAddress))]
  const read = async (column, values) => {
    const { data, error } = await db.from('service_registry').select(COLUMNS).is('delisted_at', null).in(column, values).limit(1000)
    if (error) throw new Error(error.message)
    return data
  }
  const [byAddress, bySite] = await Promise.all([read('address', addresses), read('service_key', [...new Set(addresses.flatMap(siteKeys))])])
  const tools = targets.map((t) => resultOf(t, [...byAddress, ...bySite.filter((s) => !byAddress.some((r) => r.id === s.id))]))
  const count = { answered: 0, problem: 0, no_result: 0 }
  for (const t of tools) count[t.status]++
  const changed = tools.some((t) => t.covers === 'address' && t.last_day >= CHECK_CHANGED.since)
  return { summary: inWords(count, tools.length), count, tools, ...(changed && { check_changed: CHECK_CHANGED }), not_checked: 'No tool was run and nothing was paid, so whether answers are correct is not known.' }
}
