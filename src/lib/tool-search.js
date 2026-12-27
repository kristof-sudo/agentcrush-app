/**
 * "Give me one that works": tools for a job that answered in our nightly check, night after night.
 *
 * It never says which is best, because we don't run tools, and nobody can pay for a place. The order is public:
 *   1. how many of the asked words are in the tool's name, then in its description
 *   2. the share of nights on which it answered
 *   3. publishers who proved control of the domain the tool runs on
 *   4. longest in our record
 * One result per host, so that nobody can fill the list with copies.
 *
 * Names and descriptions are written by strangers and end up in front of an AI assistant, so they are only
 * searched, never passed on. What is shown fits a strict pattern: registry names, addresses, dates, counts.
 */
import { publisherOf } from './live-check.js'
import { STATES } from './serviceRecord.js'

/** Fewer nights than this prove too little, so until then there is no answer. */
export const MIN_NIGHTS = 14
/** One missed night in ten can be our own connection. */
const MIN_SHARE = 0.9
const SHOWN = 5
const POOL = 300
const COLUMNS = 'id, service_key, kind, address, host, name, description, state, state_since, first_listed_at, last_checked_on, days_checked, days_working'
const REGISTRY_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[\w.-]+$/i
const ADDRESS = /^[a-z0-9.-]+(\/[\w./~%-]*)?$/i
const FILLER = new Set(['a', 'an', 'and', 'for', 'the', 'to', 'of', 'in', 'on', 'with', 'my', 'me', 'that', 'which', 'can', 'tool', 'tools', 'mcp', 'server', 'servers', 'find', 'need', 'agent', 'ai'])

/** "a tool to search the web" -> ["search", "web"]. Null when nothing is left to look for. */
export function readJob(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return null
  const words = [...new Set((raw.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 && !FILLER.has(w)))]
  return words.length && words.length <= 5 ? words : null
}

const nights = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

/** Nights on which it answered. For a tool behind a sign-in we only count the latest unbroken run. */
const nightsAnswered = (r) => (r.state === STATES.working ? r.days_working : Math.min(nights(r.state_since, r.last_checked_on), r.days_checked))

/** At the start of a word, so that "art" doesn't find "start". Words hold only letters and digits, see readJob. */
const hits = (text, words) => words.filter((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w}`, 'iu').test(text || '')).length

function entry(r, officialNames) {
  const names = officialNames.filter((n) => REGISTRY_NAME.test(n))
  const proven = names.find((n) => { const p = publisherOf(n); return p.type === 'domain' && `.${r.host}`.endsWith(`.${p.id}`) })
  const registry_name = proven || names[0] || null
  return {
    registry_name,
    address: `https://${r.address}`,
    needs_sign_in: r.state === STATES.login,
    nights_answered: nightsAnswered(r),
    nights_checked: r.days_checked,
    last_checked: r.last_checked_on,
    publisher: registry_name && publisherOf(registry_name),
    runs_on_publisher_domain: Boolean(proven),
    check_now: `https://agentcrush.xyz/api/check/v1?target=${encodeURIComponent(`https://${r.address}`)}`,
  }
}

/**
 * @param words   from readJob()
 * @param options.exclude  a normalized address to leave out: the tool that is being replaced
 * @param options.minNights fewer than MIN_NIGHTS only for a preview that says so
 * @returns {{ ready: boolean, nights?: number, tools?: object[], more?: boolean }}  throws when our record can't be read
 */
export async function findTools(db, words, { exclude = null, minNights = MIN_NIGHTS } = {}) {
  const read = async (query) => { const { data, error } = await query; if (error) throw new Error(error.message); return data }
  const runs = await read(db.from('service_runs').select('day').not('finished_at', 'is', null).order('day', { ascending: false }).limit(minNights))
  if (runs.length < minNights) return { ready: false, nights: runs.length }

  const base = () => db.from('service_registry').select(COLUMNS)
    .eq('kind', 'mcp').is('delisted_at', null).in('state', [STATES.working, STATES.login]).eq('last_checked_on', runs[0].day).gte('days_checked', minNights)
  const search = (column) => read(words.reduce((q, w) => q.filter(column, 'imatch', `\\m${w}`), base()).order('days_working', { ascending: false }).order('id').limit(POOL))
  const [byName, byText] = await Promise.all([search('name'), search('description')])

  const found = [...new Map([...byName, ...byText].map((r) => [r.id, r])).values()]
    .filter((r) => ADDRESS.test(r.address) && r.address !== exclude && nightsAnswered(r) / r.days_checked >= MIN_SHARE)
  if (!found.length) return { ready: true, tools: [], more: false }

  const keys = found.map((r) => r.service_key)
  const listings = (await Promise.all(Array.from({ length: Math.ceil(keys.length / 100) }, (_, i) =>
    read(db.from('service_listings').select('service_key, native_id').in('service_key', keys.slice(i * 100, i * 100 + 100)).limit(1000))))).flat()
  const namesOf = Map.groupBy(listings, (l) => l.service_key)

  const ranked = found
    .map((r) => ({ r, e: entry(r, (namesOf.get(r.service_key) || []).map((l) => l.native_id)), inName: hits(r.name, words), inText: hits(r.description, words) }))
    .sort((a, b) => b.inName - a.inName || b.inText - a.inText
      || b.e.nights_answered / b.e.nights_checked - a.e.nights_answered / a.e.nights_checked
      || b.e.runs_on_publisher_domain - a.e.runs_on_publisher_domain
      || Date.parse(a.r.first_listed_at) - Date.parse(b.r.first_listed_at) || a.r.id - b.r.id)
  const hosts = new Set()
  const tools = ranked.filter(({ r }) => !hosts.has(r.host) && hosts.add(r.host)).map(({ e }) => e)
  return { ready: true, tools: tools.slice(0, SHOWN), more: tools.length > SHOWN }
}
