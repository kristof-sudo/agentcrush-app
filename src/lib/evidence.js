/**
 * evidence.js: the public facts we already hold about one agent, for its background check.
 *
 * They come from what our workers read at GitHub, npm and PyPI. They are facts with a date, never a verdict:
 * stars and downloads show use, not quality. The one fact the verdict rule reads is `archived`.
 *
 * Names and version tags are written by strangers and end up in front of an AI assistant, so only values
 * that fit a strict pattern are passed on.
 */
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

/**
 * Without a usable detailed reading, the daily activity job's reading still gives the stars and the last code change.
 * It is taken straight from the address on the profile. It doesn't say whether the repository is archived, so that stays null.
 */
function dailyReading(name, daily, now) {
  if (!name || !daily || !(now - Date.parse(daily.github_checked_at) <= MAX_AGE_DAYS * DAY)) return null
  return { github_full_name: name, stars: daily.github_stars_live, pushed_at: daily.github_pushed_at, snapshot_time: daily.github_checked_at }
}

/** Turns the stored rows into the public answer. Null when there is nothing to show. */
export function describeEvidence({ githubUrl, repo, daily, downloads = [] }, now = Date.now()) {
  // The worker reads the repository by a stored name. If that isn't the one on the profile, the reading is about another project.
  const onProfile = parseGithubRepo(githubUrl)
  const fresh = repo && now - Date.parse(repo.snapshot_time) <= MAX_AGE_DAYS * DAY
  const r = fresh && (same(onProfile, repo.github_full_name) || same(onProfile, repo.full_name)) ? repo : dailyReading(onProfile, daily, now)
  const packages = downloads
    .filter((d) => d.downloads > 0 && safe(d.package_name) && now - Date.parse(d.period_end) <= MAX_AGE_DAYS * DAY)
    .map((d) => ({ registry: d.registry, name: d.package_name, weekly_downloads: d.downloads, week_ending: d.period_end }))
  if (!r && !packages.length) return null

  const repository = r && {
    name: safe(r.full_name) || safe(r.github_full_name),
    owner: safe(r.owner),
    owner_type: ['Organization', 'User'].includes(r.owner_type) ? r.owner_type.toLowerCase() : null,
    archived: typeof r.archived === 'boolean' ? r.archived : null,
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
  for (const p of packages) say.push(`Its ${p.registry === 'pypi' ? 'PyPI' : 'npm'} package ${p.name} was downloaded ${count(p.weekly_downloads)} times in the week to ${words(p.week_ending)}.`)
  return { summary: say.join(' '), repository, packages }
}

/** Fail-soft: a check without this block is still a check. `agent` needs id, github_url, github_pushed_at, github_checked_at and github_stars_live. */
export async function evidenceOf(agent) {
  try {
    const db = snapshotDb()
    const [repo, downloads] = await Promise.all([
      db.from('github_repo_snapshots').select(REPO_COLUMNS).eq('agent_id', agent.id).order('snapshot_time', { ascending: false }).limit(1),
      // Only packages we matched to the project with high confidence.
      db.from('agent_package_download_latest').select('registry, package_name, downloads, period_end')
        .eq('agent_id', agent.id).eq('download_window', 'weekly').eq('mapping_status', 'high_auto')
        .order('downloads', { ascending: false }).limit(3),
    ])
    return describeEvidence({ githubUrl: agent.github_url, repo: repo.data?.[0], daily: agent, downloads: downloads.data || [] })
  } catch {
    return null
  }
}

/** true, false, or null when we don't know. Input for the verdict rule. */
export const archivedByMakers = (evidence) => evidence?.repository?.archived ?? null
