/**
 * "Give me one that works": tools for a job that answered in our nightly check, night after night.
 *
 * It never says which is best, because we don't run tools, and nobody can pay for a place. The order is public:
 *   1. how many of the asked words are in the tool's name
 *   2. publishers whose own name is one of the words, so that GitHub's tool comes before others called "GitHub".
 *      It proves nothing: anyone can own a domain with a known name in it.
 *   3. how much of the name the words are
 *   4. how many of the words are in the description
 *   5. the share of nights on which it answered
 *   6. publishers who proved control of the domain the tool runs on
 *   7. longest listed in the official registry
 * One result per host and per publisher, so that nobody can fill the list with copies.
 *
 * Names and descriptions are written by strangers and end up in front of an AI assistant, so they are only
 * searched, never passed on. What is shown fits a strict pattern: registry names, addresses, dates, counts.
 */
import { publisherOf, registeredDomain } from './live-check.js'
import { STATES } from './serviceRecord.js'

/** Fewer nights than this prove too little, so until then there is no answer. */
export const MIN_NIGHTS = 14
/** One missed night in ten can be our own connection. */
const MIN_SHARE = 0.9
const SHOWN = 5
const POOL = 1000 // the most the database returns at once
const FRESH_MS = 30 * 60_000 // the record changes once a night
const PER_MINUTE = 15
const AT_ONCE = 2
const COLUMNS = 'id, service_key, kind, address, host, name, description, state, state_since, first_listed_at, last_checked_on, days_checked, days_working'
const REGISTRY_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[\w.-]+$/i
const ADDRESS = /^[a-z0-9.-]+(\/[\w./~%-]*)?$/i
const FILLER = new Set(['a', 'an', 'and', 'for', 'the', 'to', 'of', 'in', 'on', 'with', 'my', 'me', 'that', 'which', 'can', 'tool', 'tools', 'mcp', 'server', 'servers', 'find', 'need', 'agent', 'ai'])

const wordsOf = (text) => [...new Set((String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 && !FILLER.has(w)))]

/** "a tool to search the web" -> ["search", "web"]. Null when nothing is left to look for. */
export function readJob(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return null
  const words = wordsOf(raw)
  return words.length && words.length <= 5 ? words : null
}

const nights = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

/** Nights on which it answered. For a tool behind a sign-in we only count the latest unbroken run. */
const nightsAnswered = (r) => (r.state === STATES.working ? r.days_working : Math.min(nights(r.state_since, r.last_checked_on), r.days_checked))

/** At the start of a word, so that "art" doesn't find "start". Words hold only letters and digits, see readJob. */
const hits = (text, words) => words.filter((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w}`, 'iu').test(text || '')).length

/** "github.com" and the account "github" are both called "github". */
const ownName = (publisher) => (publisher.type === 'domain' ? registeredDomain(publisher.id)[0] : publisher.id).toLowerCase()

const related = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)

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
 * @returns {{ ready: boolean, nights?: number, tools?: object[], more?: boolean, broad?: boolean }}  broad = more matches than we could compare
 *  throws when our record can't be read
 */
export async function findTools(db, words, { exclude = null, minNights = MIN_NIGHTS } = {}) {
  const read = async (query) => { const { data, error } = await query; if (error) throw new Error(error.message); return data }
  const runs = await read(db.from('service_runs').select('day').not('finished_at', 'is', null).order('day', { ascending: false }).limit(minNights))
  if (runs.length < minNights) return { ready: false, nights: runs.length }

  const base = () => db.from('service_registry').select(COLUMNS)
    .eq('kind', 'mcp').is('delisted_at', null).in('state', [STATES.working, STATES.login]).eq('last_checked_on', runs[0].day).gte('days_checked', minNights)
  const search = (column) => read(words.reduce((q, w) => q.filter(column, 'imatch', `\\m${w}`), base()).order('days_working', { ascending: false }).order('id').limit(POOL))
  const [byName, byText] = await Promise.all([search('name'), search('description')])

  // An address with a query is left out: what it opens depends on the query, which can hold anything.
  const broad = byName.length === POOL || byText.length === POOL
  const found = [...new Map([...byName, ...byText].map((r) => [r.id, r])).values()]
    .filter((r) => ADDRESS.test(r.address) && !r.service_key.includes('?') && r.address !== exclude && nightsAnswered(r) / r.days_checked >= MIN_SHARE)
  if (!found.length) return { ready: true, tools: [], more: false, broad }

  const keys = found.map((r) => r.service_key)
  const listings = (await Promise.all(Array.from({ length: Math.ceil(keys.length / 100) }, (_, i) =>
    read(db.from('service_listings').select('service_key, native_id, listed_at').is('gone_at', null).in('service_key', keys.slice(i * 100, i * 100 + 100)).limit(1000))))).flat()
  const namesOf = Map.groupBy(listings, (l) => l.service_key)

  const ranked = found
    .map((r) => {
      const listed = namesOf.get(r.service_key) || []
      const e = entry(r, listed.map((l) => l.native_id))
      const inName = hits(r.name, words)
      const name = wordsOf(r.name)
      return {
        r, e, inName, inText: hits(r.description, words),
        exact: name.filter((w) => words.includes(w)).length / Math.max(name.length, 1), // whole words: "notionscheduler" is not "notion"
        named: Boolean(e.publisher) && words.includes(ownName(e.publisher)),
        since: Math.min(...listed.map((l) => Date.parse(l.listed_at)).filter(Number.isFinite), Date.parse(r.first_listed_at)),
      }
    })
    .sort((a, b) => b.inName - a.inName || b.named - a.named || b.exact - a.exact || b.inText - a.inText
      || b.e.nights_answered / b.e.nights_checked - a.e.nights_answered / a.e.nights_checked
      || b.e.runs_on_publisher_domain - a.e.runs_on_publisher_domain
      || a.since - b.since || a.r.id - b.r.id)
  const tools = []
  for (const { r, e } of ranked) {
    const copy = tools.some((t) => t.host === r.host || (t.e.publisher && e.publisher && t.e.publisher.type === e.publisher.type && related(t.e.publisher.id, e.publisher.id)))
    if (!copy) tools.push({ host: r.host, e })
    if (tools.length > SHOWN) break
  }
  return { ready: true, tools: tools.slice(0, SHOWN).map((t) => t.e), more: tools.length > SHOWN, broad }
}

// Each new question reads every name and description, so answers are kept and new questions are limited.
const cache = new Map() // question -> { at, answer: Promise }
const callers = new Map() // caller -> { since, count }
let running = 0

function mayAsk(caller) {
  const now = Date.now()
  if (callers.size > 5000) callers.clear()
  const c = callers.get(caller)
  if (!c || now - c.since > 60_000) { callers.set(caller, { since: now, count: 1 }); return true }
  return ++c.count <= PER_MINUTE
}

/** Like findTools(), from memory when it was asked before. null = too many questions at the moment. */
export async function findToolsCached(db, words, options = {}, caller = 'unknown') {
  const question = JSON.stringify([[...words].sort(), options.exclude || null, options.minNights || MIN_NIGHTS])
  let known = cache.get(question)
  if (known && Date.now() - known.at > FRESH_MS) known = null
  if (!known) {
    if (running >= AT_ONCE || !mayAsk(caller)) return null
    running++
    known = { at: Date.now(), answer: findTools(db, words, options).finally(() => { running-- }) }
    cache.set(question, known)
    if (cache.size > 500) cache.delete(cache.keys().next().value)
    known.answer.catch(() => cache.delete(question))
  }
  return known.answer
}
