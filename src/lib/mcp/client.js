/**
 * Which kind of AI assistant made an MCP request, as a short label for the daily usage counters.
 *
 * Only a label from a fixed list is kept, never the raw name, so nothing about the person using the
 * assistant (or their device) is stored. An unrecognised client is 'other', never a guess.
 */

/** Send this as the User-Agent (or MCP client name) from our own tests and monitors: counted as 'self'. */
const OWN_TESTS = 'agentcrush-test'

const PERSONAL_CLIENTS = ['claude-code', 'claude-ai', 'claude', 'codex', 'openai', 'chatgpt', 'cursor', 'windsurf',
  'vscode', 'visual-studio-code', 'copilot', 'cline', 'roo', 'goose', 'zed', 'hermes', 'openclaw', 'grok', 'gemini',
  'continue', 'jetbrains', 'warp', 'lm-studio', 'msty', 'librechat', 'n8n']

export function mcpClientBucket(name) {
  const n = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
  if (!n) return 'unknown'
  if (n.startsWith(OWN_TESTS)) return 'self'
  const hit = PERSONAL_CLIENTS.find((c) => n === c || n.startsWith(c + '-') || (c.length >= 5 && n.startsWith(c)))
  return hit ? `personal:${hit}` : 'other'
}

/**
 * MCP 2026-07-28 clients name themselves in every request. Older ones do so only when connecting, and we
 * keep no sessions, so for those the User-Agent has to do (for example "claude-code/2.1").
 */
export function mcpCaller(request, params) {
  return mcpClientBucket(params?._meta?.['io.modelcontextprotocol/clientInfo']?.name || request.headers.get('user-agent'))
}
