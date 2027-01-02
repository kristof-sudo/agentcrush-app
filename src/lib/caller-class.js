/**
 * Who made a request, for the usage counters: agent, browser, unknown, or internal for our own calls.
 * Our tests, monitors and workers send a User-Agent that starts with "agentcrush". They never count as outside use.
 * The packages we publish start the same way, but other people run them, so they do count.
 */

const AGENT_UA_HINTS = [
  'python', 'requests', 'httpx', 'aiohttp', 'axios', 'node', 'undici', 'got/',
  'curl', 'wget', 'go-http', 'okhttp', 'java/', 'ruby', 'php',
  'claude', 'gpt', 'openai', 'anthropic', 'langchain', 'llamaindex', 'autogen',
  'crewai', 'agent', 'bot', 'mcp', 'x402',
]

const PUBLISHED = /^agentcrush-(cli|py|crewai|llamaindex|langchain|guard|validate-action)\b/

export function callerClass(userAgent) {
  const ua = String(userAgent || '').toLowerCase()
  if (!ua) return 'unknown'
  if (ua.startsWith('agentcrush')) return PUBLISHED.test(ua) ? 'agent' : 'internal'
  if (AGENT_UA_HINTS.some((h) => ua.includes(h))) return 'agent'
  return ua.includes('mozilla') ? 'browser' : 'unknown'
}
