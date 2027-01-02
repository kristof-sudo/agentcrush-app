/**
 * "Give me one that works": tools for a job that answered in our nightly check, night after night.
 *
 * It never says which is best, because we don't run tools, and nobody can pay for a place. The order is public:
 *   1. how many of the asked words are in the tool's name
 *   2. publishers whose own name is one of the words, so that GitHub's tool comes before others called "GitHub".
 *      It proves nothing: anyone can own a domain with a known name in it.
 *   3. how much of the name the words are
 *   4. makers of whom we track an agent: the publisher proved control of the agent's website domain or GitHub
 *      account, or the agent's maker names the tool in a repository of its own (see runtime/services/makers.mjs)
 *   5. how many of the words are in the description
 *   6. tools that need no sign-in
 *   7. the share of nights on which it answered
 *   8. publishers who proved control of the domain the tool runs on
 *   9. longest listed in the official registry
 * One result per host and per publisher, so that nobody can fill the list with copies.
 *
 * A tool is left out when the package version in its registry entry was reported as malicious.
 *
 * Web reading and search is the first category: "scrape a website" and "crawl web pages" ask for the same tools,
 * and the best known ones often describe themselves in other words. See categoryOf(). In a category the order
 * starts with the makers we track, then tools whose own text names the job, then those without a sign-in; the rest is as above. Stars and
 * installs count nowhere.
 *
 * Names and descriptions are written by strangers and end up in front of an AI assistant, so they are only
 * searched, never passed on. What is shown fits a strict pattern: registry names, addresses, dates, counts.
 */
import { normalizeAddress } from './agent-address.js'
import { publisherOf, registeredDomain } from './live-check.js'
import { STATES } from './serviceRecord.js'

/** Fewer nights than this prove too little, so until then there is no answer. */
export const MIN_NIGHTS = 14
/** One missed night in ten can be our own connection. */
const MIN_SHARE = 0.9
const SHOWN = 5
const SPARE = 3 // looked up as well, to fill the places of tools that are left out
const PAGE = 1000 // the most the database returns at once
const MAX_PAGES = 5
const COMPARED = 1000 // the best fitting by their text, for which we look up who published them
const FRESH_MS = 30 * 60_000 // the record changes once a night
const KEPT_MS = 24 * 3600_000 // an older answer is given at once while a new one is made
const PER_MINUTE = 15
const AT_ONCE = 2
const COLUMNS = 'id, service_key, kind, address, host, name, description, state, state_since, first_listed_at, last_checked_on, days_checked, days_working'
const REGISTRY_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[\w.-]+$/i
const ADDRESS = /^[a-z0-9.-]+(\/[\w./~%-]*)?$/i
const FILLER = new Set(['a', 'an', 'and', 'for', 'the', 'to', 'of', 'in', 'on', 'from', 'with', 'my', 'me', 'that', 'which', 'can', 'tool', 'tools', 'mcp', 'server', 'servers', 'find', 'need', 'agent', 'ai'])

const wordsOf = (text) => [...new Set((String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 1 && !FILLER.has(w)))]

/** "a tool to search the web" -> ["search", "web"]. Null when nothing is left to look for. */
export function readJob(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return null
  const words = wordsOf(raw)
  return words.length && words.length <= 5 ? words : null
}

/**
 * Words for one and the same job. A "$" at the end means the whole word, so that "read" doesn't find "ready";
 * without it the word may go on. Crawling and scraping are always about the web.
 */
const CRAWL = ['crawl', 'scrape', 'scraping']
const WEB = ['web$', 'website$', 'websites$', 'webpage$', 'webpages$', 'internet$', 'url$', 'urls$', ...CRAWL]
const ACTIONS = { search: ['search'], read: ['read$', 'reads$', 'reading$', 'reader$', 'fetch', 'extract', ...CRAWL] }
const ASKED_ONLY = ['page$', 'pages$', 'site$', 'sites$', 'online$'] // too vague in a description
const SAYS_NOTHING = ['content$', 'contents$', 'data$', 'text$']
export const WEB_CATEGORY = 'web reading and search'

const pattern = (term) => new RegExp(`(?<![\\p{L}\\p{N}])${term.replace('$', '(?![\\p{L}\\p{N}])')}`, 'iu')
const anyOf = (terms) => { const p = terms.map(pattern); return (text) => p.some((x) => x.test(text || '')) }
const isWeb = anyOf([...WEB, ...ASKED_ONLY]), saysNothing = anyOf(SAYS_NOTHING)
const actions = Object.values(ACTIONS).map((terms) => ({ terms, is: anyOf(terms) }))

/** The word groups of the category when the job is nothing but that: "search the web", not "search web logs". */
export function categoryOf(words) {
  const asked = actions.filter((a) => words.some(a.is))
  if (!asked.length || !words.some(isWeb)) return null
  return words.every((w) => isWeb(w) || saysNothing(w) || asked.some((a) => a.is(w))) ? [WEB, ...asked.map((a) => a.terms)] : null
}

const nights = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

/** Nights on which it answered. For a tool behind a sign-in we only count the latest unbroken run. */
const nightsAnswered = (r) => (r.state === STATES.working ? r.days_working : Math.min(nights(r.state_since, r.last_checked_on), r.days_checked))

/** "github.com" and the account "github" are both called "github". */
const ownName = (publisher) => (publisher.type === 'domain' ? registeredDomain(publisher.id)[0] : publisher.id).toLowerCase()

const related = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)

const IN_REPOSITORY = 'maker-repository'
const REPOSITORY = /^github\.com\/[a-z0-9-]+\/[\w.-]+$/i
const ownerOf = (repository) => String(repository || '').split('/')[1]?.toLowerCase()

function entry(r, listed) {
  const names = listed.filter((l) => l.source !== IN_REPOSITORY).map((l) => l.native_id).filter((n) => REGISTRY_NAME.test(n))
  const repository = listed.find((l) => l.source === IN_REPOSITORY && REPOSITORY.test(l.native_id))?.native_id
  const proven = names.find((n) => { const p = publisherOf(n); return p.type === 'domain' && `.${r.host}`.endsWith(`.${p.id}`) })
  const registry_name = proven || names[0] || null
  return {
    registry_name,
    ...(repository && { named_in_repository: repository }),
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

/** The websites and GitHub accounts of the agents we track, and what those agents say they do. */
async function readMakers(pagesOf, db) {
  const { rows } = await pagesOf(() => db.from('agents').select('id, display_name, tagline, bio, github_url, website_url').eq('status', 'active').neq('tier', 'archived').order('id'), 50)
  const sites = new Map(), texts = new Map() // GitHub account -> texts of its agents
  for (const a of rows) {
    const site = normalizeAddress(a.website_url)?.split(/[/:]/)[0]
    const owner = normalizeAddress(a.github_url)?.match(/^github\.com\/([a-z0-9-]+)/)?.[1]
    if (site) sites.set(site, (sites.get(site) || new Set()).add(owner || a.id))
    if (owner) texts.set(owner, [...(texts.get(owner) || []), [a.display_name, a.tagline, a.bio].join(' ')])
  }
  return {
    isMaker: (p) => (p.type === 'github_account' ? texts.has(p.id.toLowerCase()) : sites.has(p.id) && sites.get(p.id).size <= 2), // given by more makers, it is a platform such as pypi.org
    /** At least half of its agents, so that one odd project doesn't put a large company in every category. */
    does: (owner, groups) => { const all = texts.get(owner) || []; return all.length > 0 && all.filter((t) => groups.every((fits) => fits(t))).length * 2 >= all.length },
  }
}

/**
 * @param words   from readJob()
 * @param options.exclude  a normalized address to leave out: the tool that is being replaced
 * @param options.minNights fewer than MIN_NIGHTS only for a preview that says so
 * @param options.releaseReported  listedReleaseReported() from live-check.js
 * @returns {{ ready: boolean, nights?: number, tools?: object[], more?: boolean, broad?: boolean, category?: string }}  broad = more matches than we could compare
 *  throws when our record can't be read
 */
export async function findTools(db, words, { exclude = null, minNights = MIN_NIGHTS, releaseReported = async () => null } = {}) {
  const read = async (query) => { const { data, error } = await query; if (error) throw new Error(error.message); return data }
  const pagesOf = async (query, max = MAX_PAGES) => {
    const rows = []
    for (let i = 0; i < max; i++) {
      const page = await read(query().range(i * PAGE, (i + 1) * PAGE - 1))
      rows.push(...page)
      if (page.length < PAGE) return { rows, cut: false }
    }
    return { rows, cut: true }
  }
  const byKeys = async (keys, query) => (await Promise.all(Array.from({ length: Math.ceil(keys.length / 100) }, (_, i) => read(query(keys.slice(i * 100, i * 100 + 100)).limit(PAGE))))).flat()

  const runs = await read(db.from('service_runs').select('day').not('finished_at', 'is', null).order('day', { ascending: false }).limit(minNights))
  if (runs.length < minNights) return { ready: false, nights: runs.length }

  const category = categoryOf(words)
  const terms = category || words.map((w) => [w]) // one group per thing that must be in the text
  const groups = terms.map(anyOf)
  const hits = (text) => groups.filter((fits) => fits(text)).length
  const base = () => db.from('service_registry').select(COLUMNS)
    .eq('kind', 'mcp').is('delisted_at', null).in('state', [STATES.working, STATES.login]).eq('last_checked_on', runs[0].day).gte('days_checked', minNights)
  // Terms hold only letters and digits, see readJob(), so nothing in them has a meaning in the filter syntax.
  // A group is one pattern, not one per word: measured on 80,000 rows, that takes a third of the time.
  const inSql = (group) => (group.length === 1 ? `\\m${group[0].replace('$', '\\M')}` : `"\\\\m(${group.map((t) => t.replace('$', '\\\\M')).join('|')})"`)
  const search = (columns) => pagesOf(() => terms.reduce((q, group) => q.or(columns.map((c) => `${c}.imatch.${inSql(group)}`).join(',')), base()).order('days_working', { ascending: false }).order('id'))
  const [byText, makers, named] = await Promise.all([
    search(['name', 'description']), readMakers(pagesOf, db),
    pagesOf(() => db.from('service_listings').select('service_key, native_id').eq('source', IN_REPOSITORY).is('gone_at', null).order('native_id').order('service_key')),
  ])
  // With more matches than we read, those in the name must not be among the missing ones.
  const byName = byText.cut ? await search(['name']) : { rows: [], cut: false }
  const makerKeys = new Set(named.rows.filter((l) => !category || makers.does(ownerOf(l.native_id), groups)).map((l) => l.service_key))
  const byMaker = category ? await byKeys([...makerKeys], (keys) => base().in('service_key', keys)) : []

  // An address with a query is left out: what it opens depends on the query, which can hold anything.
  const broad = byText.cut
  const wordsAsked = (name) => name.filter((w) => (category ? groups.some((fits) => fits(w)) : words.includes(w))) // whole words: "notionscheduler" is not "notion"
  const found = [...new Map([...byName.rows, ...byText.rows, ...byMaker].map((r) => [r.id, r])).values()]
    .filter((r) => ADDRESS.test(r.address) && !r.service_key.includes('?') && r.address !== exclude && nightsAnswered(r) / r.days_checked >= MIN_SHARE)
    .map((r) => {
      const name = wordsOf(r.name)
      return { r, inName: hits(r.name), inText: hits(r.description), ownText: hits(`${r.name} ${r.description}`) === groups.length, exact: wordsAsked(name).length / Math.max(name.length, 1) }
    })
    .sort((a, b) => makerKeys.has(b.r.service_key) - makerKeys.has(a.r.service_key) || b.inName - a.inName || b.exact - a.exact || b.inText - a.inText || a.r.id - b.r.id)
    .slice(0, COMPARED)

  const listings = await byKeys(found.map((f) => f.r.service_key), (keys) => db.from('service_listings').select('service_key, source, native_id, listed_at').is('gone_at', null).in('service_key', keys))
  const listedFor = Map.groupBy(listings, (l) => l.service_key)
  const ranked = found
    .map((f) => {
      const listed = listedFor.get(f.r.service_key) || []
      const e = entry(f.r, listed)
      const publishers = [e.publisher, e.named_in_repository && { type: 'github_account', id: ownerOf(e.named_in_repository) }].filter(Boolean)
      return {
        ...f, e, publishers,
        named: !category && publishers.some((p) => words.includes(ownName(p))),
        maker: publishers.some(makers.isMaker),
        since: Math.min(...listed.map((l) => Date.parse(l.listed_at)).filter(Number.isFinite), Date.parse(f.r.first_listed_at)),
      }
    })
    .sort((a, b) => (category && (b.maker - a.maker || b.ownText - a.ownText || a.e.needs_sign_in - b.e.needs_sign_in))
      || b.inName - a.inName || b.named - a.named || b.exact - a.exact || b.maker - a.maker || b.inText - a.inText
      || a.e.needs_sign_in - b.e.needs_sign_in
      || b.e.nights_answered / b.e.nights_checked - a.e.nights_answered / a.e.nights_checked
      || b.e.runs_on_publisher_domain - a.e.runs_on_publisher_domain
      || a.since - b.since || a.r.id - b.r.id)
  const samePublisher = (a, b) => a.publishers.some((p) => b.publishers.some((o) => p.type === o.type && related(p.id.toLowerCase(), o.id.toLowerCase())))
  const places = []
  for (const t of ranked) {
    if (!places.some((o) => o.r.host === t.r.host || samePublisher(o, t))) places.push(t)
    if (places.length > SHOWN + SPARE) break
  }
  const reported = await Promise.all(places.map((t) => (t.e.registry_name ? releaseReported(t.e.registry_name) : null)))
  const tools = places.map((t, i) => ({ ...t.e, maker_of_tracked_agent: t.maker, listed_release_reported: reported[i] })).filter((t) => t.listed_release_reported !== true)
  return { ready: true, tools: tools.slice(0, SHOWN), more: tools.length > SHOWN, broad, ...(category && { category: WEB_CATEGORY }) }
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
  const question = JSON.stringify([categoryOf(words) || [...words].sort(), options.exclude || null, options.minNights || MIN_NIGHTS])
  let known = cache.get(question)
  const age = known ? Date.now() - known.at : Infinity
  const make = () => {
    running++
    return findTools(db, words, options).finally(() => { running-- })
  }
  if (age > KEPT_MS) {
    if (running >= AT_ONCE || !mayAsk(caller)) return null
    known = { at: Date.now(), answer: make() }
    cache.delete(question)
    cache.set(question, known)
    if (cache.size > 500) cache.delete(cache.keys().next().value)
    // "Not enough nights yet" can change with the next night, so it isn't kept.
    known.answer.then((a) => { if (!a.ready) cache.delete(question) }, () => cache.delete(question))
  } else if (age > FRESH_MS && !known.renewing && running < AT_ONCE) {
    known.renewing = true
    make().then((answer) => { cache.set(question, { at: Date.now(), answer: Promise.resolve(answer) }) }, () => { known.renewing = false })
  }
  return known.answer
}
