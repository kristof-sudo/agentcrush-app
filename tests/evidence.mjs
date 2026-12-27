import assert from 'node:assert/strict'
import { isPreRelease, parseIssues, parseNpm, parseOsv, parsePypi, parseRepo, parseRepoAdvisories, releaseRhythm, repoInProvenance } from '../runtime/evidence/sources.mjs'

const NOW = Date.parse('2026-12-27T12:00:00Z')
const ago = (d) => new Date(NOW - d * 86400000).toISOString()

// Releases
const r = releaseRhythm([ago(1), ago(11), ago(31), ago(400)], NOW)
assert.deepEqual([r.total, r.last_365_days, r.days_since, r.median_days_between, r.months_with_release], [4, 3, 1, 15, 2])
assert.equal(releaseRhythm([], NOW).latest, null)
assert.deepEqual([false, true].map((far) => { const x = releaseRhythm([ago(1), ago(far ? 400 : 300)], NOW, false); return [x.total, x.complete] }), [[null, false], [null, true]])
assert.equal(releaseRhythm([ago(3)], NOW).median_days_between, null)

for (const [reg, v, pre] of [['pypi', '1.15.55', false], ['pypi', '1.15.0a3', true], ['pypi', '2.0.dev4', true], ['pypi', '1.0rc1', true], ['npm', '2.1.358', false], ['npm', '0.180.0-alpha.3', true]]) assert.equal(isPreRelease(reg, v), pre, v)

// Repository. A missing month makes the whole count unknown, never lower.
const months = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`m${i}`, { totalCount: i < 9 ? 5 : 0 }]))
const raw = {
  nameWithOwner: 'a/b', isArchived: true, archivedAt: ago(37), isFork: false, createdAt: ago(900), pushedAt: ago(40), hasIssuesEnabled: true, isSecurityPolicyEnabled: true,
  owner: { __typename: 'Organization', login: 'a', isVerified: true, websiteUrl: 'https://a.example' },
  releases: { pageInfo: { hasNextPage: false }, nodes: [{ publishedAt: ago(50) }, { publishedAt: ago(49), isPrerelease: true }] }, defaultBranchRef: { target: months },
}
const repo = parseRepo(raw, NOW)
assert.deepEqual([repo.archived, repo.owner_verified_by_github, repo.months_with_commits, repo.releases.total], [true, true, 9, 1])
assert.equal(parseRepo({ ...raw, defaultBranchRef: { target: { ...months, m3: null } } }, NOW).months_with_commits, null)
assert.equal(parseRepo({ ...raw, defaultBranchRef: null }, NOW).months_with_commits, null)
assert.equal(parseRepo({ ...raw, owner: { __typename: 'User', login: 'x' } }, NOW).owner_verified_by_github, null)

// Issues: bots and the reporter's own comments are not answers, late answers don't count as answered.
const c = (d, who, assoc = 'MEMBER', type = 'User') => ({ createdAt: ago(d), authorAssociation: assoc, author: { login: who, __typename: type } })
const issue = (closed, ...comments) => ({ createdAt: ago(60), closedAt: closed, author: { login: 'reporter' }, comments: { nodes: comments } })
const i = parseIssues({ issueCount: 80, nodes: [
  issue(null, c(58, 'dev')), issue(null, c(59, 'helper[bot]')), issue(null, c(59, 'app', 'MEMBER', 'Bot')), issue(null, c(59, 'reporter')), issue(null, c(59, 'user', 'NONE')),
  issue(null, c(20, 'dev')), issue(ago(55)),
] })
assert.deepEqual([i.opened, i.sample, i.team_answered, i.closed, i.handled], [80, 7, 1, 1, 2])

const adv = parseRepoAdvisories([
  { ghsa_id: 'GHSA-1', state: 'published', severity: 'high', published_at: ago(9), vulnerabilities: [{ patched_versions: '1.2' }] },
  { ghsa_id: 'GHSA-2', state: 'published', severity: 'low', published_at: ago(5), vulnerabilities: [{ patched_versions: null }] },
  { ghsa_id: 'GHSA-3', state: 'published', severity: 'critical', published_at: ago(5), withdrawn_at: ago(1), vulnerabilities: [] },
])
assert.deepEqual([adv.published, adv.worst, adv.without_stated_fix], [2, 'high', 1])

// OSV: two entries for one problem count once.
const osv = parseOsv([
  { id: 'PYSEC-1', aliases: ['CVE-1', 'GHSA-x'], published: ago(9) },
  { id: 'GHSA-x', aliases: ['CVE-1'], published: ago(9), database_specific: { severity: 'HIGH' } },
  { id: 'GHSA-y', withdrawn: ago(1), database_specific: { severity: 'CRITICAL' } },
])
assert.deepEqual([osv.count, osv.worst, osv.malicious, osv.items[0].id], [1, 'HIGH', false, 'GHSA-x'])

// Registries
const py = parsePypi(
  { info: { name: 'x', version: '1.0', yanked: false, project_urls: { Source: 'https://github.com/A/b/tree/main' } }, urls: [{ filename: 'x-1.0.whl' }], releases: { '1.0': [{ upload_time_iso_8601: ago(3) }], '1.1a1': [{ upload_time_iso_8601: ago(1) }], '0.9': [] } },
  { files: [{ filename: 'x-1.0.whl', 'upload-time': ago(3), provenance: 'https://pypi.org/p' }], 'project-status': { status: 'archived', reason: 'moved' } }, 'a/b', NOW)
assert.deepEqual([py.status, py.notice, py.releases.total, py.provenance_urls.length], ['archived', 'moved', 1, 1])
const np = parseNpm({ name: 'y', 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': { deprecated: 'Use z' } }, time: { created: ago(99), '1.0.0': ago(9) } }, 'a/b', NOW)
assert.equal(py.names_repo, true)
const npm = (version, repository) => parseNpm({ name: 'y', 'dist-tags': { latest: version }, versions: { [version]: { repository } }, time: { [version]: ago(9) } }, 'a/b', NOW)
assert.equal(npm('1.0.0', { url: 'git+https://github.com/a/b.git' }).names_repo, true)
assert.equal(npm('1.0.0', { url: 'git+https://github.com/a/bc.git' }).names_repo, false)
assert.equal(npm('1.0.0').names_repo, null)
assert.equal(npm('1.0.0', 'https://github.com/a/b/tree/main/x').names_repo, true)
assert.equal(npm('0.0.1-security').status, 'removed')
assert.deepEqual([np.status, np.notice, np.releases.total], ['deprecated', 'Use z', 1])
assert.equal(repoInProvenance('pypi', { attestation_bundles: [{ publisher: { kind: 'GitHub', repository: 'a/b' } }] }), 'a/b')
const payload = Buffer.from(JSON.stringify({ predicate: { buildDefinition: { externalParameters: { workflow: { repository: 'https://github.com/a/b' } } } } })).toString('base64')
assert.equal(repoInProvenance('npm', { attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload } } }] }), 'a/b')
assert.equal(repoInProvenance('npm', {}), null)

console.log('evidence: ok')
