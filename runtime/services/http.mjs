/**
 * One bounded request to an address we do not control.
 *
 * The addresses come from public registries, so anyone can put anything there. This runs on the
 * server that also hosts the database, therefore every connection, redirects included, may only go
 * to a public IP address, and the address that was checked is the one that gets connected to.
 */
import { mainDomain } from '../../src/lib/usual-price.js'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import os from 'node:os'
import { Resolver } from 'node:dns/promises'
import { REASONS } from '../../src/lib/serviceRecord.js'

const resolver = new Resolver({ timeout: 2500, tries: 2 })
export const setServers = (servers) => resolver.setServers(servers) // for tests
const UA = 'AgentCrush-Check/1.0 (+https://agentcrush.xyz/methodology)'
const MAX_BODY = 256 * 1024

const reserved = new net.BlockList()
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) reserved.addSubnet(ip, bits, 'ipv4')
const globalV6 = new net.BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
const reservedV6 = new net.BlockList()
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) reservedV6.addSubnet(ip, bits, 'ipv6')

export function isPublicIp(ip) {
  const v = net.isIP(ip)
  if (v === 4) return !reserved.check(ip, 'ipv4')
  return v === 6 && globalV6.check(ip, 'ipv6') && !reservedV6.check(ip, 'ipv6')
}

const fail = (reason, message) => Object.assign(new Error(message), { reason })

const hasIpv6 = () => Object.values(os.networkInterfaces()).flat().some((a) => a.family === 'IPv6' && !a.internal && globalV6.check(a.address, 'ipv6'))

async function resolvePublic(hostname, allowIps) {
  const literal = hostname.replace(/^\[|\]$/g, '')
  let ips
  if (net.isIP(literal)) ips = [literal]
  else {
    ips = await resolver.resolve4(hostname).catch(() => [])
    if (!ips.length) ips = await resolver.resolve6(hostname).catch((e) => { throw fail(e.code === 'ETIMEOUT' ? REASONS.timeout : REASONS.dns, e.code) })
  }
  const ok = ips.find((ip) => allowIps.includes(ip) || isPublicIp(ip))
  if (!ok) throw fail(REASONS.blocked, 'not a public address')
  if (net.isIPv6(ok) && !allowIps.includes(ok) && !hasIpv6()) throw fail(REASONS.no_ipv6, 'we have no IPv6')
  return ok
}

/** The lookup itself cannot be cancelled, but nobody waits for it beyond the deadline. */
function within(ms, promise) {
  let timer
  const late = new Promise((_, no) => { timer = setTimeout(() => no(fail(REASONS.timeout, 'timeout')), Math.max(ms, 1)) })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

function reasonOf(e) {
  if (typeof e.reason === 'number') return e.reason // Node puts a text there on certificate errors
  const c = e.code || ''
  if (c === 'ECONNREFUSED') return REASONS.refused
  if (c === 'ETIMEDOUT' || c === 'EHOSTUNREACH' || c === 'ENETUNREACH') return REASONS.timeout
  if (c === 'ECONNRESET' || c === 'EPIPE') return REASONS.reset
  if (/^ERR_TLS|^ERR_SSL|^CERT_|SIGNED_CERT|VERIFY|^EPROTO/.test(c)) return REASONS.tls
  return REASONS.other
}

/**
 * @returns {Promise<{status:number, headers:object, body:string, ms:number, cut?:boolean} | {reason:number, ms:number}>} never throws
 * `timeoutMs` covers everything: name lookup, connection, redirects and body. `cut` marks an answer
 * whose body was still coming when the time was up.
 * `until(text)` ends a streaming answer early once it returns true.
 * `samePost` also repeats a POST after a 301 or 302 that leads to the same path on the same main domain, for
 * example with www or a slash. Only for calls that start nothing. `moved` marks an answer that came that way.
 * `elsewhere` marks such a redirect to another domain: it is not followed, because the same path doesn't prove the same owner.
 * `allowUrl(url)` can narrow the addresses further. It is asked for every hop, redirects included.
 */
export async function request(url, { method = 'GET', headers = {}, body, timeoutMs = 8000, until, redirects = 2, maxBody = MAX_BODY, samePost = false, allowUrl, allowIps = [] } = {}) {
  const t0 = Date.now()
  const deadline = t0 + timeoutMs
  let moved = false
  try {
    let target = new URL(url)
    for (let hop = 0; ; hop++) {
      if (!/^https?:$/.test(target.protocol)) throw fail(REASONS.blocked, 'protocol')
      if (allowUrl && !allowUrl(target)) throw fail(REASONS.blocked, 'address not allowed')
      const ip = await within(deadline - Date.now(), resolvePublic(target.hostname, allowIps))
      const r = await once(target, ip, { method, headers, body, until, maxBody, left: Math.max(deadline - Date.now(), 1) })
      // 303 and friends would turn a POST into a GET; only 307/308 keep the call the same.
      const follow = method === 'GET' ? [301, 302, 303, 307, 308] : [307, 308]
      if (r.headers.location && hop < redirects) {
        const next = new URL(r.headers.location, target)
        const samePath = samePost && [301, 302].includes(r.status) && path(next) === path(target)
        const again = samePath && mainDomain(next.hostname) === mainDomain(target.hostname)
        if (samePath && !again) return { ...r, ms: Date.now() - t0, elsewhere: true }
        if (again || follow.includes(r.status)) { moved ||= again; target = next; continue }
      }
      return { ...r, ms: Date.now() - t0, ...(moved && { moved }) }
    }
  } catch (e) {
    return { reason: reasonOf(e), ms: Date.now() - t0 }
  }
}

const path = (u) => u.pathname.replace(/\/+$/, '') + u.search

function once(u, ip, { method, headers, body, until, maxBody, left }) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http
    const req = lib.request(u, {
      method, agent: false,
      headers: { 'user-agent': UA, ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) },
      // Never answer at once: a connection that fails right away would report its error before anyone listens.
      lookup: (_h, opts, cb) => process.nextTick(() => (opts.all ? cb(null, [{ address: ip, family: net.isIP(ip) }]) : cb(null, ip, net.isIP(ip)))),
    })
    let onTime = () => req.destroy(fail(REASONS.timeout, 'timeout'))
    const timer = setTimeout(() => onTime(), left)
    const done = (fn, v) => { clearTimeout(timer); fn(v); req.destroy() }
    req.on('error', (e) => done(reject, e))
    req.on('response', (res) => {
      let text = ''
      const answer = (cut) => done(resolve, { status: res.statusCode, headers: res.headers, body: text, ...(cut === true && { cut }) })
      res.setEncoding('utf8')
      res.on('data', (c) => { text += c; if (text.length > maxBody || until?.(text)) answer() })
      res.on('end', () => answer())
      res.on('error', () => answer())
      res.on('aborted', () => answer())
      onTime = () => answer(true)
    })
    req.end(body)
  })
}
