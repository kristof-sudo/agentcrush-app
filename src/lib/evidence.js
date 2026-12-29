/**
 * evidence.js: the public facts we already hold about one agent, for its background check.
 *
 * They come from what our workers read at GitHub, npm, PyPI and OSV. They are facts with a date, never a verdict:
 * stars and downloads show use, not quality. What the verdict rule reads is in findingsOf().
 *
 * Names and version tags are written by strangers and end up in front of an AI assistant, so only values
 * that fit a strict pattern are passed on.
 */
import { startTestOf } from './start-tests.js'
import { snapshotDb } from './snapshot-db.js'
import { parseGithubRepo } from './githubLiveness.js'

const DAY = 86400000
/** An older reading says too little about today. */
const MAX_AGE_DAYS = 30
const SAFE = /^[\w.@/+-]{1,80}$/
const REPO_COLUMNS = [
  'github_full_name', 'stars', 'pushed_at', 'last_release_tag', 'last_release_published_at', 'snapshot_time',
  'full_name:raw->repo->>full_name', 'archived:raw->repo->archived', 'created_at:raw->repo->>created_at',
  'owner:raw->repo->owner->>login', 'owner_type:raw->repo->owner->>type', 'license:raw->repo->license->>spdx_id',
].join(', ')

const safe = (v) => (typeof v === 'string' && SAFE.test(v) ? v : null)
const day = (v) => (Number.isFinite(Date.parse(v)) ? new Date(v).toISOString().slice(0, 10) : null)
const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase()
const words = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const count = (n) => n.toLocaleString('en-US')

const WORST = { CRITICAL: 'critical', HIGH: 'high', MODERATE: 'moderate', LOW: 'low' }
const whole = (n) => (Number.isInteger(n) && n >= 0 ? n : null)

export const STEADY = { months: 6, minAgeDays: 183, stars: 100, weeklyDownloads: 1000 }
/**
 * Changes in at least 6 of the last 12 months, in a repository that is at least half a year old. Commit dates can be
 * invented, the day GitHub created the repository can't. When several entries share a repository, its upkeep
 * and stars say little about each of them, so they count for none. null = we can't tell.
 */
function steadyUpkeep({ months, createdOn, shared }, now) {
  const created = Date.parse(createdOn)
  if (shared || months === null || !Number.isFinite(created)) return null
  return months >= STEADY.months && now - created >= STEADY.minAgeDays * DAY
}

/**
 * Upkeep over the last year, the owner's verified domain and known security problems, from one row of
 * agent_evidence (runtime/evidence/). A part we could not read stays null: unknown, not "none".
 * `shared` = other entries point to the same repository, so its facts are about all of them together.
 */
function describeReading(row, onProfile, shared, now) {
  if (!row || now - Date.parse(row.read_at) > MAX_AGE_DAYS * DAY || !same(row.repo_asked, onProfile) || !row.repo || row.repo.missing) return null
  const age = Math.ceil((now - Date.parse(row.repo.created_on)) / (30 * DAY))
  const span = age >= 1 && age < 12 ? age : 12
  const months = whole(row.repo.months_with_commits)
  // Another project can use the same package name, so only packages tied to this repository count.
  const packages = (row.packages || []).filter((p) => p.belongs_to_repo === true && safe(p.name) && safe(p.version))
  // Some projects release on GitHub, some in a package registry. The fuller list is the better count.
  const lists = [row.repo.releases, ...packages.map((p) => p.releases)].filter((r) => whole(r?.last_365_days) !== null)
  const releases = lists.sort((a, b) => b.last_365_days - a.last_365_days)[0] ?? null
  const upkeep = {
    months_with_code_changes: months === null ? null : Math.min(months, span),
    months_looked_at: months === null ? null : span,
    releases_last_12_months: releases ? releases.last_365_days : null,
    releases_is_minimum: releases ? releases.complete === false : null,
    owner_domain_verified_by_github: typeof row.repo.owner_verified_by_github === 'boolean' ? row.repo.owner_verified_by_github : null,
    steady: steadyUpkeep({ months, createdOn: row.repo.created_on, shared }, now),
    repository_shared_with_other_entries: shared,
    read_on: day(row.read_at),
  }
  const security = packages.filter((p) => whole(p.security?.in_newest_version) !== null).map((p) => ({
    registry: p.registry, name: p.name, version: p.version,
    known_problems_in_version: p.security.in_newest_version,
    worst: WORST[p.security.worst_in_newest] ?? null,
    listed_as_malicious: p.security.malicious_in_newest === true,
    earlier_version_listed_as_malicious: p.security.malicious_before === true,
    source: 'OSV', read_on: day(row.read_at),
  }))

  const say = []
  if (upkeep.months_with_code_changes !== null) {
    const n = upkeep.months_with_code_changes
    say.push(n === span && span > 1 ? `Its code changed in each of the last ${span} months.` : `Its code changed in ${n} of the last ${span} month${span === 1 ? '' : 's'}.`)
  }
  if (upkeep.releases_last_12_months) say.push(`It published ${upkeep.releases_is_minimum ? 'at least ' : ''}${count(upkeep.releases_last_12_months)} release${upkeep.releases_last_12_months === 1 ? '' : 's'} in the last 12 months.`)
  if (upkeep.owner_domain_verified_by_github) say.push('GitHub has verified the web domain of the organization that owns the code.')
  if (shared && say.length) say.push('Other entries share this repository, so these facts describe all of them together.')
  for (const s of security) {
    const what = `version ${s.version} of its ${s.registry === 'pypi' ? 'PyPI' : 'npm'} package ${s.name}`
    if (s.listed_as_malicious) say.push(`Warning: the public OSV database lists ${what} as malicious.`)
    else if (s.known_problems_in_version) say.push(`The public OSV database lists ${s.known_problems_in_version} known security problem${s.known_problems_in_version === 1 ? '' : 's'} in ${what}${s.worst ? `, the worst rated ${s.worst}` : ''}.`)
    else say.push(`The public OSV database lists no known security problem in ${what}, which doesn't prove that it is safe.`)
    if (s.earlier_version_listed_as_malicious) say.push('It lists an earlier version of that package as malicious.')
  }
  if (!security.length) say.push('We have not checked it for known security problems, because we could not confirm which package belongs to it.')
  // A start test is about one package, so it needs a package that is proven to belong here.
  const start_tests = packages.filter((p) => p.registry === 'npm').map((p) => startTestOf(p.name)).filter(Boolean)
  for (const t of start_tests) say.push(t.summary)
  return { upkeep, security, start_tests, say, archived: typeof row.repo.archived === 'boolean' ? row.repo.archived : null }
}

/**
 * Without a usable detailed reading, the daily activity job's reading still gives the stars and the last code change.
 * It is taken straight from the address on the profile. It doesn't say whether the repository is archived, so that stays null.
 */
function dailyReading(name, daily, now) {
  if (!name || !daily || !(now - Date.parse(daily.github_checked_at) <= MAX_AGE_DAYS * DAY)) return null
  return { github_full_name: name, stars: daily.github_stars_live, pushed_at: daily.github_pushed_at, snapshot_time: daily.github_checked_at }
}

/** Turns the stored rows into the public answer. Null when there is nothing to show. */
export function describeEvidence({ githubUrl, repo, daily, downloads = [], reading = null, shared = false }, now = Date.now()) {
  // The worker reads the repository by a stored name. If that isn't the one on the profile, the reading is about another project.
  const onProfile = parseGithubRepo(githubUrl)
  const fresh = repo && now - Date.parse(repo.snapshot_time) <= MAX_AGE_DAYS * DAY
  const r = fresh && (same(onProfile, repo.github_full_name) || same(onProfile, repo.full_name)) ? repo : dailyReading(onProfile, daily, now)
  const packages = downloads
    .filter((d) => d.downloads > 0 && safe(d.package_name) && now - Date.parse(d.period_end) <= MAX_AGE_DAYS * DAY)
    .map((d) => ({ registry: d.registry, name: d.package_name, weekly_downloads: d.downloads, week_ending: d.period_end }))
  const more = describeReading(reading, onProfile, shared, now)
  if (!r && !packages.length && !more) return null

  const repository = r && {
    name: safe(r.full_name) || safe(r.github_full_name),
    owner: safe(r.owner),
    owner_type: ['Organization', 'User'].includes(r.owner_type) ? r.owner_type.toLowerCase() : null,
    archived: typeof r.archived === 'boolean' ? r.archived : more?.archived ?? null,
    created_on: day(r.created_at),
    last_push_on: day(r.pushed_at),
    stars: Number.isFinite(r.stars) ? r.stars : null,
    license: r.license === 'NOASSERTION' ? null : safe(r.license),
    latest_release: safe(r.last_release_tag),
    latest_release_on: day(r.last_release_published_at),
    read_on: day(r.snapshot_time),
  }

  const say = []
  if (repository) {
    const p = repository
    if (p.archived) say.push('Its makers have archived the code repository, so expect no updates or security fixes there.')
    if (p.name) say.push(`Its code is public at github.com/${p.name}${p.owner ? `, in the ${p.owner_type === 'organization' ? 'organization account' : 'account'} "${p.owner}"` : ''}.`)
    const facts = [p.created_on && `was created on ${words(p.created_on)}`, p.stars !== null && `has ${count(p.stars)} stars`, p.license && `uses the ${p.license} license`].filter(Boolean)
    if (facts.length) say.push(`The repository ${facts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`)
    if (p.latest_release_on) say.push(`Its latest release${p.latest_release ? ` (${p.latest_release})` : ''} came out on ${words(p.latest_release_on)}.`)
    if (p.last_push_on) say.push(`The last code change was on ${words(p.last_push_on)}.`)
  }
  if (more) say.push(...more.say)
  for (const p of packages) say.push(`Its ${p.registry === 'pypi' ? 'PyPI' : 'npm'} package ${p.name} was downloaded ${count(p.weekly_downloads)} times in the week to ${words(p.week_ending)}.`)
  return { summary: say.join(' '), repository, packages, upkeep: more?.upkeep ?? null, security: more?.security ?? [], start_tests: more?.start_tests ?? [] }
}

/** Fail-soft: a check without this block is still a check. `agent` needs id, github_url, github_pushed_at, github_checked_at and github_stars_live. */
export async function evidenceOf(agent) {
  try {
    const db = snapshotDb()
    const name = parseGithubRepo(agent.github_url)
    const [repo, downloads, reading, sharing] = await Promise.all([
      db.from('github_repo_snapshots').select(REPO_COLUMNS).eq('agent_id', agent.id).order('snapshot_time', { ascending: false }).limit(1),
      // Only packages we matched to the project with high confidence.
      db.from('agent_package_download_latest').select('registry, package_name, downloads, period_end')
        .eq('agent_id', agent.id).eq('download_window', 'weekly').eq('mapping_status', 'high_auto')
        .order('downloads', { ascending: false }).limit(3),
      db.from('agent_evidence_latest').select('repo_asked, read_at, repo, packages').eq('agent_id', agent.id).limit(1),
      name
        ? db.from('agents').select('id', { count: 'exact', head: true }).eq('status', 'active').neq('tier', 'archived').neq('id', agent.id)
          .or(['', '/', '.git', '/tree/*'].map((end) => `github_url.ilike."https://github.com/${name.replace(/[_%\\]/g, '\\\\$&')}${end}"`).join(','))
        : { count: 0 },
    ])
    return describeEvidence({ githubUrl: agent.github_url, repo: repo.data?.[0], daily: agent, downloads: downloads.data || [], reading: reading.data?.[0], shared: sharing.count > 0 })
  } catch {
    return null
  }
}

/** What the verdict rule reads from the evidence. null = unknown. */
export function findingsOf(evidence) {
  const { repository, packages = [], upkeep, security = [] } = evidence ?? {}
  const used = repository?.stars >= STEADY.stars || packages.some((p) => p.weekly_downloads >= STEADY.weeklyDownloads)
  return {
    repoArchived: repository?.archived ?? null,
    steadyAndUsed: upkeep?.steady == null ? null : upkeep.steady && used,
    seriousProblem: security.length ? security.some((s) => ['critical', 'high'].includes(s.worst)) : null,
    malicious: security.length ? security.some((s) => s.listed_as_malicious) : null,
  }
}
