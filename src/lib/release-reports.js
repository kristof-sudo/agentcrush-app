/**
 * Was a release of this npm or PyPI package ever reported as malicious?
 *
 * Even a real tool from its real maker can ship a stolen update. The public OSV database collects such reports
 * (ids starting with MAL-). We pass on which versions were reported and when, and whether the version of today is
 * one of them. Withdrawn reports were false alarms and are left out. The others can still be wrong, and no report
 * doesn't mean that a package is safe.
 *
 * Reports hold text by strangers, so only ids, dates and version numbers that fit a strict pattern pass.
 */
import { request } from '../../runtime/services/http.mjs'

const OSV = 'https://api.osv.dev/v1/query'
const NPM = 'https://registry.npmjs.org'
const PYPI = 'https://pypi.org'
export const MAX_PACKAGES = 3
const SHOWN_REPORTS = 3
const SHOWN_VERSIONS = 5

const NPM_NAME = /^(?:@[a-z0-9~][\w.~-]*\/)?[a-z0-9~][\w.~-]*$/i
const PYPI_NAME = /^[a-z0-9](?:[\w.-]*[a-z0-9])?$/i
const VERSION = /^\d[\w.+!-]{0,39}$/
const ECOSYSTEM = { npm: 'npm', pypi: 'PyPI' }
const parse = (text) => { try { return JSON.parse(text) } catch { return null } }
/** PyPI treats "My_Tool" and "my-tool" as one name. */
const sameName = (registry, name) => (registry === 'pypi' ? name.toLowerCase().replace(/[-_.]+/g, '-') : name)
const version = (v) => (typeof v === 'string' && VERSION.test(v) ? v : null)

/** { registry, name, version } when it can be looked up, otherwise null. */
export function packageOf(registry, name, current = null) {
  const pattern = { npm: NPM_NAME, pypi: PYPI_NAME }[registry]
  if (!pattern || typeof name !== 'string' || name.length > 214 || !pattern.test(name)) return null
  return { registry, name: sameName(registry, name), version: version(current) }
}

/**
 * The packages someone means by this text: a package page, "@scope/name" (always npm) or "some-name", which can
 * exist in both registries. A single word such as "Notion" is a brand, not a package.
 */
export function packagesIn(text) {
  const page = text.match(/^https:\/\/(?:www\.)?(?:(npmjs)\.com\/package|(?:pypi)\.org\/project)\/((?:@[\w.~-]+\/)?[\w.~-]+)/i)
  if (page) return [packageOf(page[1] ? 'npm' : 'pypi', page[2])].filter(Boolean)
  if (text.startsWith('@')) return [packageOf('npm', text)].filter(Boolean)
  return /^[a-z0-9_]+(?:[-_][a-z0-9_]+)+$/i.test(text) ? [packageOf('npm', text), packageOf('pypi', text)].filter(Boolean) : []
}

/** Reports about exactly this package. versions: null = the report covers all, [] = it doesn't say which. */
export function readReports(vulns, { registry, name }) {
  return vulns
    .filter((v) => /^MAL-\d{4}-\d+$/.test(v?.id) && !v.withdrawn)
    .flatMap((v) => {
      const about = (Array.isArray(v.affected) ? v.affected : []).filter((a) => a?.package?.ecosystem === ECOSYSTEM[registry] && sameName(registry, String(a.package.name)) === name)
      if (!about.length) return []
      const listed = [...new Set(about.flatMap((a) => (Array.isArray(a.versions) ? a.versions : [])).map(version).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'en', { numeric: true }))
      const all = !listed.length && about.some((a) => (a.ranges || []).some((r) => {
        const events = r?.events || []
        return events.some((e) => e.introduced === '0') && !events.some((e) => e.fixed || e.last_affected || e.limit)
      }))
      return [{ id: v.id, url: `https://osv.dev/vulnerability/${v.id}`, reported_on: /^\d{4}-\d\d-\d\d/.test(v.published) ? v.published.slice(0, 10) : null, versions: all ? null : listed }]
    })
    .sort((a, b) => String(b.reported_on).localeCompare(String(a.reported_on)))
}

const day = (d) => (d ? ` on ${new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}` : '')
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)

function whichVersions(versions) {
  if (!versions) return 'All versions'
  if (!versions.length) return 'Some versions'
  const more = versions.length - SHOWN_VERSIONS
  return `Version${versions.length === 1 ? '' : 's'} ${and(more > 0 ? [...versions.slice(0, SHOWN_VERSIONS), `${more} more`] : versions)}`
}

/** @param current { version, is: 'listed' | 'newest' } or null when it could not be read */
export function describe(pkg, reports, current) {
  const placeholder = pkg.registry === 'npm' && /-security(\.\d+)?$/.test(current?.version ?? '')
  const reported = placeholder || !current ? null
    : reports.some((r) => r.versions === null || r.versions.includes(current.version)) ? true
      : reports.some((r) => !r.versions.length) ? null : false
  const now = placeholder ? 'npm has since replaced the package with an empty placeholder.'
    : !current ? 'We could not read which version is offered now.'
      : `The ${current.is === 'listed' ? 'version in the official MCP registry' : 'newest version on offer'}, ${current.version}, ${reported === null ? 'may or may not be one of them' : reported ? 'is one of them' : 'is not one of them'}.`
  const said = reports.slice(0, SHOWN_REPORTS).map((r) => `${whichVersions(r.versions)} of the ${ECOSYSTEM[pkg.registry]} package ${pkg.name} ${r.versions?.length === 1 ? 'was' : 'were'} reported as malicious${day(r.reported_on)} (${r.id} in the public OSV database).`)
  return {
    registry: pkg.registry, package: pkg.name, reports: reports.slice(0, SHOWN_REPORTS), reports_total: reports.length,
    current_version: current?.version ?? null, current_version_is: current?.is ?? null, current_version_reported: reported,
    summary: `${said.join(' ')} ${now} Such reports can be wrong.`,
  }
}

async function newest({ registry, name }, { npm = NPM, pypi = PYPI, ...opts }) {
  const r = await request(registry === 'npm' ? `${npm}/-/package/${name.replace('/', '%2f')}/dist-tags` : `${pypi}/pypi/${name}/json`, { ...opts, maxBody: 5_000_000 })
  const body = r.status === 200 ? parse(r.body) : null
  const v = version(registry === 'npm' ? body?.latest : body?.info?.version)
  return v && { version: v, is: 'newest' }
}

async function reportOn(pkg, { osv = OSV, ...opts }) {
  const r = await request(osv, { ...opts, method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ package: { ecosystem: ECOSYSTEM[pkg.registry], name: pkg.name } }), maxBody: 3_000_000 })
  const answer = r.status === 200 ? parse(r.body) : null
  if (!answer || (answer.vulns !== undefined && !Array.isArray(answer.vulns))) throw new Error('OSV could not be read')
  const reports = readReports(answer.vulns || [], pkg)
  if (!reports.length) {
    if (answer.next_page_token) throw new Error('not all entries were read')
    return null
  }
  return describe(pkg, reports, pkg.version ? { version: pkg.version, is: 'listed' } : await newest(pkg, opts).catch(() => null))
}

/**
 * @returns {Promise<object[] | null>} [] = we looked and found no report. null = there was no package to look up, or
 *   not every one could be read. Neither means "safe".
 */
export async function releaseReports(packages, opts = {}) {
  const asked = [...new Map(packages.map((p) => [`${p.registry}:${p.name}`, p])).values()].slice(0, MAX_PACKAGES)
  if (!asked.length) return null
  const answers = await Promise.allSettled(asked.map((p) => reportOn(p, opts)))
  const found = answers.map((a) => a.value).filter(Boolean)
  return found.length || answers.every((a) => a.status === 'fulfilled') ? found : null
}
