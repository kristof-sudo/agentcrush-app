/**
 * serviceRecord.js: meaning, identity and fingerprint of the daily service record.
 * Shared by runtime/services/* and the site, so both always read a row the same way.
 */
import { createHash } from 'node:crypto'
import { merkleRoot } from './snapshotHash.js'
import { normalizeAddress } from './agent-address.js'

/** What one check found. Numbers are stored and fingerprinted: never renumber, only add. */
export const STATES = {
  working: 1,      // answered in its own protocol: an MCP handshake, or a valid price quote (x402 or MPP)
  login: 2,        // reachable, but asks for a key or sign-in, so we cannot see further
  answers: 3,      // something answers, but not in the protocol it is listed for
  missing: 4,      // the listed address does not exist (404 or 410)
  error: 5,        // the server reports a failure of its own (5xx)
  unreachable: 6,  // no connection: name, certificate, refusal or timeout
  limited: 7,      // told us to slow down (429): says nothing about whether it works
}
export const STATE_NAMES = Object.fromEntries(Object.entries(STATES).map(([k, v]) => [v, k]))
export const REASONS = { dns: 1, tls: 2, refused: 3, timeout: 4, reset: 5, other: 6, blocked: 7, no_ipv6: 8, moved: 9, payment: 10, transport: 11, elsewhere: 12 } // 8 is about us, not about the service: never recorded
/** 9 to 12 explain an answer that did arrive, in words for the public lookup. */
export const REASON_NOTES = {
  [REASONS.moved]: 'The listed address redirects to another one, in a way that many clients do not follow with a POST. The result is from the new address.',
  [REASONS.payment]: 'It asks for a payment before the handshake. We do not pay, so we cannot see further.',
  [REASONS.elsewhere]: 'The listed address redirects to another domain. We cannot tell whether that is the same service, so we did not follow it.',
  [REASONS.transport]: 'It is listed with the older SSE transport and answers only to the newer one (streamable HTTP).',
}
/** Set the day to the first night that runs with this rule. Results before and after it are not fully comparable. */
export const CHECK_CHANGED = {
  since: '2027-01-02',
  note: 'From 2 January 2027 the nightly check of tool servers also accepts the newer transport behind an older listing, a redirect inside the same domain and a protocol version that the server names, and it recognises more sign-in answers. A server that started to work or asked for a sign-in from that day on may have done so before. Earlier nights stay and count as they were recorded, so its share of answered nights can be too low.',
}
export const REASON_NAMES = Object.fromEntries(Object.entries(REASONS).map(([k, v]) => [v, k]))

export const SERVICE_ALGO = 'sha256-merkle-services-v1'

/**
 * Identity of an MCP server. The query string is kept because one path can serve different tools.
 * Returns null for addresses that cannot be called as they are (templates, credentials, no http).
 */
export function mcpService(url) {
  if (typeof url !== 'string' || /[{}\s]/.test(url) || url.length > 500) return null
  let u
  try { u = new URL(url) } catch { return null }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null
  const address = normalizeAddress(url)
  if (!address) return null
  u.hash = ''
  return { service_key: `mcp:${address}${u.search}`, address, host: u.hostname.toLowerCase(), url: u.href }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex')

/** One fingerprinted line. The key comes last because it is the only free-form part. */
export const canonicalServiceRow = (r) => `${r.state}|${r.http_status ?? ''}|${r.service_key}`

/** Rows must have distinct service_key. Sorted by code unit, so any language can repeat it. */
export function serviceDayRoot(rows, prevChainHash) {
  const sorted = [...rows].sort((a, b) => (a.service_key < b.service_key ? -1 : a.service_key > b.service_key ? 1 : 0))
  const merkle_root = merkleRoot(sorted.map((r) => sha256(canonicalServiceRow(r))))
  return { merkle_root, chain_hash: sha256((prevChainHash || 'GENESIS') + merkle_root), row_count: sorted.length, algo: SERVICE_ALGO }
}
