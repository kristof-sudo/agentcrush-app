/**
 * dual-era.js: lets one MCP endpoint serve both protocol eras.
 *
 * Up to 2025-11-25 a client opens with `initialize`. From 2026-07-28 there is no handshake: every request
 * names its version in `_meta`, and `server/discover` replaces `initialize`. The spec allows a server to
 * answer both on the same address, and that is what this does: a modern request is checked, passed to the
 * existing handler as an old-style one, and the answer gets the fields the new version requires.
 *
 * Spec: https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning
 */

export const MODERN = '2026-07-28'
/** Newest first. */
export const LEGACY_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const PREFIX = 'io.modelcontextprotocol/'
const VERSION = `${PREFIX}protocolVersion`
const HEADERS = ['mcp-protocol-version', 'mcp-method', 'mcp-name']

/** Results a client may keep, for an hour. The lists are the same for everyone. */
const CACHEABLE = new Set(['server/discover', 'tools/list', 'prompts/list', 'resources/list', 'resources/templates/list'])
/** Methods the new version no longer has. */
const REMOVED = new Set(['initialize', 'ping'])

const fail = (id, status, code, message, headers, data) =>
  Response.json({ jsonrpc: '2.0', ...(id !== undefined && { id }), error: { code, message, ...(data && { data }) } }, { status, headers })

/** Header values that aren't plain ASCII arrive as =?base64?…?= */
function headerValue(value) {
  const encoded = /^=\?base64\?(.*)\?=$/.exec(value || '')
  return encoded ? Buffer.from(encoded[1], 'base64').toString('utf8') : value
}

function problemWith(request, { id, method, params }, supported, cors) {
  const meta = params?._meta || {}
  const version = meta[VERSION]
  const expected = [['mcp-protocol-version', version], ['mcp-method', method], ...(method === 'tools/call' ? [['mcp-name', params?.name]] : [])]
  if (typeof version !== 'string' || typeof meta[`${PREFIX}clientCapabilities`] !== 'object' || !meta[`${PREFIX}clientCapabilities`]) {
    return fail(id, 400, -32602, `Invalid params: _meta must contain ${VERSION} and ${PREFIX}clientCapabilities`, cors)
  }
  for (const [name, value] of expected) {
    if (headerValue(request.headers.get(name)) !== value) return fail(id, 400, -32020, `Header mismatch: ${name} is missing or does not match the request body`, cors)
  }
  if (version !== MODERN) return fail(id, 400, -32022, 'Unsupported protocol version', cors, { supported: [MODERN, ...supported], requested: version })
  if (REMOVED.has(method)) return fail(id, 404, -32601, `Method not found: ${method}`, cors)
  return null
}

/**
 * @param handler POST handler for the old protocol versions
 * @param supported the old versions it speaks, newest first
 */
export function dualEra(handler, supported) {
  return async function POST(request) {
    const message = await request.clone().json().catch(() => null)
    // Only the body decides. The header alone also comes with ordinary 2025 requests.
    if (message?.method !== 'server/discover' && message?.params?._meta?.[VERSION] === undefined) return handler(request)

    const cors = { 'Access-Control-Allow-Origin': '*' }
    const problem = problemWith(request, message, supported, cors)
    if (problem) return problem

    const { id, method, params } = message
    const { [VERSION]: _version, ...meta } = params._meta
    const headers = new Headers(request.headers)
    for (const name of [...HEADERS, 'content-length']) headers.delete(name)
    const discover = method === 'server/discover'
    const old = discover
      ? { jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: supported[0], clientInfo: meta[`${PREFIX}clientInfo`], capabilities: {} } }
      : { ...message, params: { ...params, _meta: meta } }
    const res = await handler(new Request(request.url, { method: 'POST', headers, body: JSON.stringify(old) }))
    if (res.status === 202) return res

    const body = await res.json()
    const out = new Headers(res.headers)
    out.delete('content-length')
    if (body.error) {
      const { code, message: text } = body.error
      if (code === -32029) return fail(id, 429, -32000, text, out) // rate limit; the new version reserves our old code
      if (code === -32601 && method !== 'tools/call') return fail(id, 404, code, text, out)
      return fail(id, res.status, code === -32601 ? -32602 : code, text, out) // unknown tool = invalid params
    }
    const { protocolVersion: _old, serverInfo, ...rest } = body.result
    const result = {
      resultType: 'complete',
      ...rest,
      ...(discover && { supportedVersions: [MODERN, ...supported] }),
      ...(CACHEABLE.has(method) && { ttlMs: 3_600_000, cacheScope: 'public' }),
      _meta: { ...rest._meta, [`${PREFIX}serverInfo`]: serverInfo || SERVER },
    }
    return Response.json({ jsonrpc: '2.0', id, result }, { status: res.status, headers: out })
  }
}

const SERVER = { name: 'AgentCrush', version: '1.0.0', websiteUrl: 'https://agentcrush.xyz' }
