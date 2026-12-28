/**
 * Reads what public sources already know about one project. Read-only, free, nothing is installed or run.
 *
 *   GitHub    releases, commits per month, how issues are answered, published security advisories,
 *             archived or not, and whether GitHub has verified the owning organisation
 *   PyPI/npm  release dates set by the registry, withdrawn or deprecated, and whether the package is
 *             provably built from the repository
 *   OSV       known security problems, and which of them affect the newest version
 *
 * Every part is null when it could not be read. null means "unknown" and never "none".
 * The parse* functions are pure; tests/evidence-sources.mjs covers them.
 */

export const ISSUE_WINDOW = { fromDays: 120, toDays: 30, answerDays: 14, sample: 50 }
const DAY = 86400000
const UA = 'AgentCrush evidence collector'
const iso = (ms) => new Date(ms).toISOString()
const day = (v) => (v ? String(v).slice(0, 10) : null)
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

/** JSON, or null for "does not exist". Anything else throws, so a failed read is never taken for an empty one. */
async function getJson(url, init = {}, tries = 3) {
  for (let t = 1; ; t++) {
    try {
      const r = await fetch(url, { ...init, headers: { 'user-agent': UA, accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(30000) })
      if (r.status === 404) return null
      if (r.ok) return await r.json()
      const e = new Error(`HTTP ${r.status} ${new URL(url).host}`)
      e.final = r.status < 500 && r.status !== 429
      throw e
    } catch (e) {
      if (e.final || t >= tries) throw e
      await new Promise((ok) => setTimeout(ok, 1500 * t))
    }
  }
}

// ── Release dates ───────────────────────────────────────────────────────────

/** Rhythm from a list of dates. `complete: false` when the list doesn't reach back a year or to the start, so counts are minimums. */
export function releaseRhythm(dates, now, complete = true) {
  const t = dates.map((d) => Date.parse(d)).filter((x) => Number.isFinite(x) && x <= now + DAY).sort((a, b) => b - a)
  if (!t.length) return { total: 0, last_365_days: 0, latest: null, days_since: null, months_with_release: 0, median_days_between: null, complete }
  const year = t.filter((x) => now - x <= 365 * DAY)
  const gaps = year.slice(1).map((x, i) => (year[i] - x) / DAY)
  return {
    total: complete ? t.length : null, // null: the list was cut
    last_365_days: year.length,
    latest: day(iso(t[0])),
    days_since: Math.max(0, Math.floor((now - t[0]) / DAY)),
    months_with_release: new Set(year.map((x) => Math.floor((now - x) / (DAY * 30.4375)))).size,
    median_days_between: gaps.length >= 2 ? Math.round(median(gaps)) : null,
    complete: complete || now - t.at(-1) > 365 * DAY,
  }
}

// ── GitHub ──────────────────────────────────────────────────────────────────

const RELEASES = (after) => `releases(first: 100, orderBy: {field: CREATED_AT, direction: DESC}${after}) { pageInfo { hasNextPage endCursor } nodes { publishedAt isDraft isPrerelease } }`
const RELEASE_QUERY = `query($owner: String!, $name: String!, $after: String) { repository(owner: $owner, name: $name) { ${RELEASES(', after: $after')} } }`
const REPO_QUERY = (now) => {
  // Twelve 30-day steps back from now.
  const months = Array.from({ length: 12 }, (_, i) =>
    `m${i}: history(first: 0, since: "${iso(now - (i + 1) * 30 * DAY)}", until: "${iso(now - i * 30 * DAY)}") { totalCount }`).join('\n')
  return `query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      nameWithOwner isArchived archivedAt isFork createdAt pushedAt hasIssuesEnabled isSecurityPolicyEnabled
      owner { __typename login ... on Organization { isVerified websiteUrl } }
      ${RELEASES('')}
      defaultBranchRef { target { ... on Commit { ${months} } } }
    }
  }`
}
const ISSUE_QUERY = `query($q: String!, $n: Int!) {
  search(type: ISSUE, query: $q, first: $n) {
    issueCount
    nodes { ... on Issue { createdAt closedAt author { login } comments(first: 20) { nodes { createdAt authorAssociation author { __typename login } } } } }
  }
}`

async function graphql(token, query, variables) {
  const j = await getJson('https://api.github.com/graphql', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }),
  })
  if (j?.errors?.length) {
    if (j.errors.every((e) => e.type === 'NOT_FOUND')) return null
    throw new Error(`GitHub: ${j.errors[0].message}`)
  }
  return j.data
}

export function parseRepo(r, now) {
  const target = r.defaultBranchRef?.target
  const months = target ? Array.from({ length: 12 }, (_, i) => target[`m${i}`]?.totalCount ?? null) : null
  const known = months && months.every((m) => m !== null)
  return {
    name: r.nameWithOwner,
    archived: r.isArchived,
    archived_on: day(r.archivedAt),
    fork: r.isFork,
    created_on: day(r.createdAt),
    last_push: r.pushedAt,
    owner: r.owner.login,
    owner_type: r.owner.__typename,
    // GitHub sets this only after the organisation has proven control of its web domain.
    owner_verified_by_github: r.owner.__typename === 'Organization' ? r.owner.isVerified : null,
    owner_website: r.owner.websiteUrl || null,
    security_policy: r.isSecurityPolicyEnabled,
    issues_enabled: r.hasIssuesEnabled,
    commits_per_month: known ? months : null, // newest first, 30-day steps
    months_with_commits: known ? months.filter((m) => m > 0).length : null,
    releases: releaseRhythm(r.releases.nodes.filter((x) => !x.isDraft && !x.isPrerelease).map((x) => x.publishedAt), now, !r.releases.pageInfo.hasNextPage),
  }
}

const TEAM = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])
/**
 * Of the issues opened 30 to 120 days ago: how many got an answer from the team, or were closed, within 14 days.
 * An answer by a bot doesn't count. GitHub hides some team memberships, so the true share can be higher.
 */
export function parseIssues(search, { answerDays } = ISSUE_WINDOW) {
  const nodes = search.nodes.filter((n) => n?.createdAt)
  let answered = 0, closed = 0, either = 0
  const waits = []
  for (const n of nodes) {
    const start = Date.parse(n.createdAt)
    const first = n.comments.nodes.find((c) => TEAM.has(c.authorAssociation) && c.author?.__typename !== 'Bot' && !/\[bot\]$|-bot$/i.test(c.author?.login || '') && c.author?.login !== n.author?.login)
    const wait = first ? (Date.parse(first.createdAt) - start) / DAY : null
    const isAnswered = wait !== null && wait <= answerDays
    const isClosed = Boolean(n.closedAt) && (Date.parse(n.closedAt) - start) / DAY <= answerDays
    if (wait !== null) waits.push(wait)
    answered += isAnswered; closed += isClosed; either += isAnswered || isClosed
  }
  return { opened: search.issueCount, sample: nodes.length, team_answered: answered, closed, handled: either, median_days_to_answer: waits.length ? Math.round(median(waits) * 10) / 10 : null }
}

export function parseRepoAdvisories(list) {
  const pub = list.filter((a) => a.state === 'published' && !a.withdrawn_at)
  const worst = ['critical', 'high', 'medium', 'low'].find((s) => pub.some((a) => a.severity === s)) ?? null
  // The maintainers name the fixed version themselves. Missing means "not stated", so it is not called open.
  const noFix = pub.filter((a) => (a.vulnerabilities || []).length && a.vulnerabilities.every((v) => !v.patched_versions))
  return { published: pub.length, worst, without_stated_fix: noFix.length, latest: day(pub.map((a) => a.published_at).sort().at(-1)), ids: pub.slice(0, 10).map((a) => a.ghsa_id) }
}

export async function readGithub(fullName, token, now = Date.now()) {
  const [owner, name] = fullName.split('/')
  const data = await graphql(token, REPO_QUERY(now), { owner, name })
  if (!data?.repository) return { repo: { missing: true }, issues: null, advisories: null, errors: [] }
  // Nightly builds can fill page after page, so read on until the list covers a full year.
  const rel = data.repository.releases
  for (let page = 1; page < 10 && rel.pageInfo.hasNextPage && now - Date.parse(rel.nodes.at(-1).publishedAt ?? now) < 365 * DAY; page++) {
    const more = (await graphql(token, RELEASE_QUERY, { owner, name, after: rel.pageInfo.endCursor })).repository.releases
    rel.nodes.push(...more.nodes)
    rel.pageInfo = more.pageInfo
  }
  const repo = parseRepo(data.repository, now)
  const errors = []
  const attempt = async (label, fn) => { try { return await fn() } catch (e) { errors.push(`${label}: ${e.message}`); return null } }
  const from = day(iso(now - ISSUE_WINDOW.fromDays * DAY)), to = day(iso(now - ISSUE_WINDOW.toDays * DAY))
  const issues = repo.issues_enabled ? await attempt('issues', async () => {
    const d = await graphql(token, ISSUE_QUERY, { q: `repo:${repo.name} is:issue created:${from}..${to} sort:created-desc`, n: ISSUE_WINDOW.sample })
    return { from, to, ...parseIssues(d.search) }
  }) : null
  const advisories = await attempt('advisories', async () => {
    const list = await getJson(`https://api.github.com/repos/${repo.name}/security-advisories?state=published&per_page=100`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } })
    return list && parseRepoAdvisories(list)
  })
  return { repo, issues, advisories, errors }
}

// ── Package registries ──────────────────────────────────────────────────────

const sameRepo = (a, b) => Boolean(a && b) && a.toLowerCase().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '') === b.toLowerCase()

// Nightly builds and other pre-releases can come hundreds of times a year and say little about upkeep.
export const isPreRelease = (registry, v) => (registry === 'pypi' ? /(a|b|rc|dev|alpha|beta|c)\.?\d*/i.test(v) : v.includes('-'))
/** Rhythm of the finished releases, or of all when there are no finished ones. `versions`: [[version, date]] */
function versionRhythm(registry, versions, now) {
  const stable = versions.filter(([v]) => !isPreRelease(registry, v))
  return { ...releaseRhythm((stable.length ? stable : versions).map(([, t]) => t), now), only_pre_releases: !stable.length && versions.length > 0 }
}

/**
 * Does the registry page of the package name this repository? true, false if it names another one on GitHub,
 * null if it names none.
 */
function namesRepo(urls, repoName) {
  const named = namedRepos(urls)
  return repoName && named.length ? named.includes(repoName.toLowerCase()) : null
}
const namedRepos = (urls) => urls.flatMap((u) => (typeof u === 'string' ? u.match(/github\.com[/:]([\w.-]+\/[\w.-]+)/i)?.[1] ?? [] : [])).map((n) => n.replace(/\.git$/, '').toLowerCase())

export function parsePypi(info, simple, repoName, now) {
  const files = simple.files.filter((f) => f['upload-time'])
  const byVersion = {}
  for (const [v, list] of Object.entries(info.releases)) {
    const times = list.map((f) => f.upload_time_iso_8601).sort()
    if (times.length) byVersion[v] = times[0]
  }
  const status = simple['project-status']?.status ?? 'active'
  const version = info.info.version
  const current = info.urls || []
  return {
    registry: 'pypi', name: info.info.name, version,
    status, // active, archived, deprecated or quarantined; set at PyPI
    withdrawn: info.info.yanked === true,
    notice: simple['project-status']?.reason || info.info.yanked_reason || null,
    releases: versionRhythm('pypi', Object.entries(byVersion), now),
    provenance_urls: files.filter((f) => f.provenance && current.some((u) => u.filename === f.filename)).map((f) => f.provenance).slice(0, 1),
    built_from: null, built_from_repo: null,
    names_repo: namesRepo([info.info.home_page, ...Object.values(info.info.project_urls || {})], repoName),
    named_repos: namedRepos([info.info.home_page, ...Object.values(info.info.project_urls || {})]),
  }
}

export function parseNpm(doc, repoName, now) {
  const version = doc['dist-tags']?.latest
  const v = doc.versions?.[version]
  if (!v) return null
  return {
    registry: 'npm', name: doc.name, version,
    // npm replaces a package it took down with an empty one under this version name.
    status: /-security(\.|$)/.test(version) ? 'removed' : v.deprecated ? 'deprecated' : 'active',
    withdrawn: false,
    notice: v.deprecated ? String(v.deprecated).slice(0, 300) : null,
    releases: versionRhythm('npm', Object.entries(doc.time || {}).filter(([k]) => doc.versions[k]), now),
    provenance_urls: v.dist?.attestations?.url ? [v.dist.attestations.url] : [],
    built_from: null, built_from_repo: null,
    names_repo: namesRepo([v.repository?.url ?? v.repository, v.homepage], repoName),
    named_repos: namedRepos([v.repository?.url ?? v.repository, v.homepage]),
  }
}

/** The repository named in a signed build record. The registry checked the signature when it accepted the upload. */
export function repoInProvenance(registry, doc) {
  if (registry === 'pypi') {
    const p = doc?.attestation_bundles?.map((b) => b.publisher).find((x) => x?.kind === 'GitHub')
    return p?.repository ?? null
  }
  for (const a of doc?.attestations || []) {
    if (!/slsa\.dev\/provenance/.test(a.predicateType || '')) continue
    try {
      const s = JSON.parse(Buffer.from(a.bundle.dsseEnvelope.payload, 'base64').toString('utf8'))
      const url = s.predicate?.buildDefinition?.externalParameters?.workflow?.repository
      if (url) return url.replace(/^https:\/\/github\.com\//, '')
    } catch { /* not a record we can read */ }
  }
  return null
}

export async function readPackage({ registry, name }, repoName, now = Date.now(), token = null) {
  let pkg
  if (registry === 'pypi') {
    const [info, simple] = await Promise.all([
      getJson(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`),
      getJson(`https://pypi.org/simple/${encodeURIComponent(name.toLowerCase().replace(/[-_.]+/g, '-'))}/`, { headers: { accept: 'application/vnd.pypi.simple.v1+json' } }),
    ])
    if (!info || !simple) return null
    pkg = parsePypi(info, simple, repoName, now)
  } else {
    const doc = await getJson(`https://registry.npmjs.org/${name.replace('/', '%2F')}`)
    pkg = doc && parseNpm(doc, repoName, now)
    if (!pkg) return null
  }
  if (pkg.provenance_urls.length) {
    pkg.built_from = repoInProvenance(registry, await getJson(pkg.provenance_urls[0]))
    pkg.built_from_repo = pkg.built_from ? sameRepo(pkg.built_from, repoName) : null
  }
  delete pkg.provenance_urls
  // GitHub keeps the old address of a renamed repository alive, and packages often still name that one.
  if (token && repoName && pkg.built_from_repo !== true && pkg.names_repo !== true) {
    for (const old of new Set([pkg.built_from, ...pkg.named_repos].filter(Boolean))) {
      const [owner, repo] = old.split('/')
      const found = await graphql(token, 'query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { nameWithOwner } }', { owner, name: repo })
      if (!sameRepo(found?.repository?.nameWithOwner, repoName)) continue
      if (old === pkg.built_from) pkg.built_from_repo = true
      else pkg.names_repo = true
    }
  }
  delete pkg.named_repos
  // Two projects can share a name. Only a package that points back at the repository says something about it.
  pkg.belongs_to_repo = pkg.built_from_repo === true || pkg.names_repo
  return pkg
}

// ── OSV ─────────────────────────────────────────────────────────────────────

const RANK = ['CRITICAL', 'HIGH', 'MODERATE', 'LOW']
export function parseOsv(vulns) {
  // One problem often has two entries (GHSA and PYSEC) that name each other: count it once.
  const seen = new Set(), list = []
  const valid = vulns.filter((v) => !v.withdrawn).sort((a, b) => b.id.startsWith('GHSA') - a.id.startsWith('GHSA'))
  for (const v of valid) {
    const ids = [v.id, ...(v.aliases || [])]
    const known = ids.some((i) => seen.has(i))
    ids.forEach((i) => seen.add(i))
    if (!known) list.push({ id: v.id, severity: v.database_specific?.severity ?? null, published: day(v.published), malicious: v.id.startsWith('MAL-') })
  }
  return { count: list.length, worst: RANK.find((s) => list.some((v) => v.severity === s)) ?? null, malicious: list.some((v) => v.malicious), items: list.slice(0, 20) }
}

export async function readOsv({ registry, name, version }) {
  const pkg = { name, ecosystem: registry === 'pypi' ? 'PyPI' : 'npm' }
  const ask = async (body) => {
    const all = []
    for (let page_token; ;) {
      const j = await getJson('https://api.osv.dev/v1/query', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, page_token }) })
      all.push(...(j?.vulns || []))
      if (!(page_token = j?.next_page_token)) return parseOsv(all)
    }
  }
  const [ever, now] = await Promise.all([ask({ package: pkg }), ask({ package: pkg, version })])
  return { version, ever: ever.count, in_newest_version: now.count, worst_in_newest: now.worst,
    // A hijacked release that was taken down is history, not the state of the newest version.
    malicious_in_newest: now.malicious, malicious_before: ever.malicious && !now.malicious, items_in_newest: now.items }
}

// ── One project ─────────────────────────────────────────────────────────────

/** @param {{repo?: string, packages?: {registry: 'pypi'|'npm', name: string}[]}} target */
export async function collect(target, token, now = Date.now()) {
  const out = { repo: null, issues: null, advisories: null, packages: [], errors: [] }
  if (target.repo) {
    try {
      const g = await readGithub(target.repo, token, now)
      Object.assign(out, { repo: g.repo, issues: g.issues, advisories: g.advisories })
      out.errors.push(...g.errors)
    } catch (e) { out.errors.push(`github: ${e.message}`) }
  }
  for (const p of target.packages || []) {
    try {
      const pkg = await readPackage(p, out.repo?.name ?? target.repo, now, token)
      if (!pkg) { out.errors.push(`${p.registry}:${p.name}: not found`); continue }
      try { pkg.security = await readOsv(pkg) } catch (e) { pkg.security = null; out.errors.push(`osv ${p.name}: ${e.message}`) }
      out.packages.push(pkg)
    } catch (e) { out.errors.push(`${p.registry}:${p.name}: ${e.message}`) }
  }
  return out
}
