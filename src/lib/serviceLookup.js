/**
 * What we know about a tool or paid service, found by its address, code repository or official name.
 * Listed and checked are kept apart in every answer: a listing proves nothing about a service.
 */
import { normalizeAddress } from './agent-address.js'
import { STATES, STATE_NAMES, REASON_NAMES, REASON_NOTES, CHECK_CHANGED } from './serviceRecord.js'

const COLUMNS = 'id, service_key, kind, address, name, description, website, repository, transport, stats, first_listed_at, delisted_at, state, state_since, last_checked_on, last_working_on, days_checked, days_working'
const MAX = 10

const MEANING = {
  mcp: {
    working: 'It completed the MCP handshake. Its tools were not run.',
    login: 'It answers, but asks for a key or sign-in, so we cannot see further.',
    answers: 'Something answers at this address, but not as an MCP server.',
  },
  x402: {
    working: 'It returned a valid price quote. Nothing was paid, so delivery is not tested.',
    login: 'It answers, but asks for a key or sign-in, so we cannot see further.',
    answers: 'It answers, but without a valid x402 price quote.',
  },
  mpp: {
    working: 'It returned a valid price quote for the Machine Payments Protocol. Nothing was paid, so delivery is not tested.',
    login: 'It answers, but asks for a key or sign-in, so we cannot see further.',
    answers: 'It answers, but without a valid price quote for the Machine Payments Protocol.',
  },
  any: {
    missing: 'The listed address does not exist (404 or 410).',
    error: 'The server reports a failure of its own.',
    unreachable: 'We could not connect to it.',
    limited: 'It asked us to slow down, which says nothing about whether it works.',
  },
}

/** Without this, "checked: null" on a paid service could look like a fault of the service. */
export const MPP_NOTE = 'Listed in the public directory of the Machine Payments Protocol (mpp.dev). Many services there name a price only after a complete request, which we do not send. Without a result their state is unknown, not bad.'

export function describeService(s, days = [], names = [], makers = []) {
  const state = s.state ? STATE_NAMES[s.state] : null
  return {
    type: { mcp: 'mcp_server', x402: 'x402_service', mpp: 'mpp_service' }[s.kind],
    name: s.name,
    description: s.description,
    connection: s.service_key.slice(s.kind.length + 1),
    website: s.website,
    repository: s.repository,
    listed: { now: !s.delisted_at, first_seen_by_us: s.first_listed_at, official_names: names, ...(makers.length && { named_in_repositories: makers, note: names.length ? undefined : 'Not in the official registry. This address is named in a public code repository whose owner has a homepage or a name that fits the domain. That is no proof that the owner runs the server.' }), ...(s.kind === 'x402' && s.stats ? { reported_by_x402_bazaar: { offers: s.stats.offers, calls_30d: s.stats.calls_30d, peak_payers_30d: s.stats.peak_payers_30d } } : {}) },
    checked: s.last_checked_on
      ? {
          last_day: s.last_checked_on,
          result: state,
          meaning: MEANING[s.kind][state] || MEANING.any[state],
          same_result_since: s.state_since,
          last_working_day: s.last_working_on,
          days_checked: s.days_checked,
          days_working: s.days_working,
          ...(s.kind === 'mcp' && s.first_listed_at < CHECK_CHANGED.since && s.last_checked_on >= CHECK_CHANGED.since && { check_changed: CHECK_CHANGED }),
        }
      : null,
    ...(s.kind === 'mpp' && { about: MPP_NOTE }),
    ...(days.length ? { recent_days: days.map((d) => ({ day: d.day, result: STATE_NAMES[d.state], http_status: d.http_status, latency_ms: d.latency_ms, ...(d.state === STATES.unreachable && d.reason ? { reason: REASON_NAMES[d.reason] } : {}), ...(REASON_NOTES[d.reason] && { note: REASON_NOTES[d.reason] }) })) } : {}),
  }
}

/** @returns {{ error?: string, unavailable?: boolean, matched_by?: string, services?: object[], more?: boolean }} */
export async function lookupService(db, { url, name }) {
  const by = async (column, value) => {
    const { data, error } = await db.from('service_registry').select(COLUMNS).eq(column, value).order('days_working', { ascending: false }).order('id').limit(MAX + 1)
    if (error) throw new Error(error.message)
    return data
  }
  let rows = [], matched_by = null
  if (name) {
    const { data, error } = await db.from('service_listings').select('service_key').eq('native_id', String(name).slice(0, 300)).neq('source', 'maker-repository').is('gone_at', null).limit(MAX + 1)
    if (error) throw new Error(error.message)
    if (data.length) {
      const r = await db.from('service_registry').select(COLUMNS).in('service_key', data.map((d) => d.service_key)).order('id')
      if (r.error) throw new Error(r.error.message)
      rows = r.data; matched_by = 'official_name'
    }
  } else {
    const address = normalizeAddress(url)
    if (!address) return { error: 'url must be a web address, for example https://example.com/mcp' }
    rows = await by('address', address); matched_by = 'address'
    // A paid service is recorded once per site, whatever page of it was asked about.
    for (const kind of ['x402', 'mpp']) if (!rows.length) { rows = await by('service_key', `${kind}:${address.split('/')[0]}`); matched_by = 'site' }
    if (!rows.length) { rows = await by('repository', address); matched_by = 'repository' }
  }
  if (!rows.length) return { matched_by: null, services: [] }
  const more = rows.length > MAX
  rows = rows.slice(0, MAX)

  const [days, names] = await Promise.all([
    rows.length === 1 ? db.from('service_daily').select('day, state, http_status, latency_ms, reason').eq('service_id', rows[0].id).order('day', { ascending: false }).limit(30) : { data: [] },
    db.from('service_listings').select('source, service_key, native_id').is('gone_at', null).in('service_key', rows.map((r) => r.service_key)).limit(100),
  ])
  if (days.error || names.error) throw new Error((days.error || names.error).message)
  return { matched_by, more, services: rows.map((r) => describeService(r, days.data, ...[false, true].map((maker) => names.data.filter((n) => n.service_key === r.service_key && (n.source === 'maker-repository') === maker).map((n) => n.native_id)))) }
}
