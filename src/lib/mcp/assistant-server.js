/**
 * The MCP server behind the AgentCrush plugin for AI assistants, at two addresses:
 *   /api/mcp/assistant          also looks at an address from outside when it is not in our index
 *   /api/mcp/assistant/lookup   reads our index only, for stores that don't allow contacting other agents (Google)
 *
 * A thin layer over /api/mcp/v1. Every message goes through the v1 handler (rate limit, protocol,
 * cache, telemetry, data), and only the tool list and the shape of the answers differ.
 * See src/lib/mcp/assistant.js for what assistants see and why.
 */
import { GET as coreGet, POST as corePost, OPTIONS as coreOptions } from '@/app/api/mcp/v1/route'
import { ASSISTANT_INSTRUCTIONS, ASSISTANT_TOOLS, INDEX_ONLY_TOOLS, runAssistantTool } from '@/lib/mcp/assistant'
import { liveCheck } from '@/lib/live-check'
import { lookupOwnRecord } from '@/lib/service-db'
import { mcpCaller } from '@/lib/mcp/client'
import { dualEra, LEGACY_PROTOCOLS } from '@/lib/mcp/dual-era'
import { trackHit } from '@/lib/telemetry'

const TOOL_NAMES = new Set(ASSISTANT_TOOLS.map((t) => t.name))

const forward = (request, message) =>
  corePost(new Request(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(message) }))

/** Same status and headers as the core reply, different result. */
function reply(res, id, result) {
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  return Response.json({ jsonrpc: '2.0', id: id ?? null, result }, { status: res.status, headers })
}

class CoreError extends Error {
  constructor(response) { super('core request failed'); this.response = response }
}

/** @param indexOnly true = never contact anything outside our own index */
export function assistantServer({ path, indexOnly = false }) {
  const tools = indexOnly ? INDEX_ONLY_TOOLS : ASSISTANT_TOOLS
  return {
    OPTIONS: coreOptions,
    GET: (request) => describe(request, path, tools),
    POST: dualEra((request) => handlePost(request, tools, indexOnly), LEGACY_PROTOCOLS),
  }
}

async function describe(request, path, tools) {
  const res = await coreGet(request)
  const info = await res.json()
  return Response.json({
    ...info,
    name: 'AgentCrush',
    description: ASSISTANT_INSTRUCTIONS,
    tools: tools.map((t) => ({ name: t.name, description: t.description })),
    endpoint: `POST https://agentcrush.xyz${path}`,
  }, { headers: { 'Access-Control-Allow-Origin': '*' } })
}

async function handlePost(request, tools, indexOnly) {
  const message = await request.clone().json().catch(() => null)
  const { id, method, params } = message || {}

  if (method === 'tools/call' && TOOL_NAMES.has(params?.name)) return callTool(request, id, params, indexOnly)
  // Tools that exist in v1 but are not part of the plugin must not be reachable here.
  if (method === 'tools/call') {
    return Response.json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: `Unknown tool: ${params?.name}` } })
  }

  const res = await corePost(request)
  if (method !== 'initialize' && method !== 'tools/list') return res
  const body = await res.clone().json()
  if (!body.result) return res
  if (method === 'tools/list') return reply(res, id, { tools })
  return reply(res, id, {
    ...body.result,
    serverInfo: { name: 'AgentCrush', title: 'AgentCrush', version: '1.0.0', websiteUrl: 'https://agentcrush.xyz' },
    instructions: ASSISTANT_INSTRUCTIONS,
  })
}

async function callTool(request, id, params, indexOnly) {
  let last
  const core = async (name, args) => {
    last = await forward(request, { jsonrpc: '2.0', id: id ?? 0, method: 'tools/call', params: { name, arguments: args } })
    const body = await last.clone().json()
    if (body.error) throw new CoreError(last)
    return body.result.structuredContent
  }
  // nginx sets x-real-ip itself; x-forwarded-for can start with anything the caller made up.
  const caller = request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
  // LIVE_CHECK_OFF=1 stops all outside requests made here (used by the tests, and as an off switch).
  const live = async (text) => (process.env.LIVE_CHECK_OFF === '1' ? null : liveCheck(text, { caller, lookup: lookupOwnRecord }))
  let result
  try {
    result = await runAssistantTool(core, params.name, params.arguments || {}, indexOnly ? undefined : live)
  } catch (e) {
    if (e instanceof CoreError) return e.response // rate limit or server error, already worded by the core
    console.error('[mcp/assistant]', params.name, e.message)
    result = { error: 'AgentCrush could not complete this lookup right now. Try again in a minute.' }
  }
  // Both addresses count as one server; the client name tells the stores apart.
  trackHit(`/api/mcp/assistant#${params.name}:${mcpCaller(request, params)}`, request, 'free_200')
  const payload = { content: [{ type: 'text', text: JSON.stringify(result) }] }
  if (result.error) payload.isError = true
  else payload.structuredContent = result
  return last ? reply(last, id, payload) : Response.json({ jsonrpc: '2.0', id: id ?? null, result: payload })
}
