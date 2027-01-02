/**
 * The definition of AgentCrush is fixed text. Every public file says it word for word, or leaves it out.
 *   node tests/definition.mjs
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const FIRST = 'AgentCrush is the background check for AI agents.'
const SECOND = 'Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?'
const FULL = `${FIRST} ${SECOND}`

// Markdown, tags and line breaks don't change the words.
const plain = (text) => text
  .replace(/\{' '\}|\{" "\}/g, ' ').replace(/<\/?[a-z][^<>]*>/gi, '').replace(/\*\*/g, '')
  .replace(/^\s*(>|\*|#|\/\/) /gm, ' ').replace(/\s+/g, ' ')

// Places an agent or a store reads first: the full text must be there.
const MUST_HAVE = [
  'README.md', 'AGENTS.md', 'CLAUDE.md', 'public/llms.txt', 'public/llms-full.txt',
  'public/.well-known/agent.json', 'public/.well-known/agent-card.json', 'public/.well-known/ai-agents.json', 'public/.well-known/mcp.json',
  'src/app/layout.js', 'src/app/page.js', 'src/app/about/page.js', 'src/app/developers/integrations/page.js',
  'src/app/.well-known/x402/route.js', 'src/app/api/openapi.json/route.js', 'src/app/api/mcp/v1/route.js', 'src/app/api/agent-economy/llm-summary/route.js',
  '.claude-plugin/marketplace.json', 'gemini-extension.json', 'plugins/listing.json',
  'plugins/agentcrush/.claude-plugin/plugin.json', 'plugins/agentcrush/README.md',
]

// Earlier descriptions of ourselves. They may not come back.
const OLD = /AgentCrush is (?:an? |the )?(?:protocol-neutral |neutral |independent |public )*(?:market[- ]intelligence|trust layer|platform|index|directory|leaderboard|marketplace|CoinMarketCap|Bloomberg)/gi
// The terms are a legal text: Kris decides on a new wording (asked in January 2027). Delete this line with that change.
const OLD_ALLOWED = new Set(['src/app/terms/page.js'])

/** Everything wrong with one file's wording. */
export function problems(file, raw) {
  const text = plain(raw)
  const found = []
  const expectAt = (pattern, wanted) => {
    for (const m of text.matchAll(pattern)) {
      if (!text.startsWith(wanted, m.index)) found.push(`"${text.slice(m.index, m.index + wanted.length + 10)}"`)
    }
  }
  expectAt(/AgentCrush is (?:the|a) background[- ]check/gi, FIRST.slice(0, -1))
  for (const m of text.matchAll(/\bthe background[- ]check for (?!AI agents\b|an AI agent\b)[^.]{0,40}/gi)) found.push(`"${m[0]}"`)
  for (const m of text.matchAll(/['"`>]What(?: is|['’]s) its (?!track record\?)[^?]{0,40}\?/gi)) found.push(`"${m[0].slice(1)}"`)
  // A label may stand alone in quotes or a tag ("Can it do the job?"), but its words are fixed too.
  const label = (at, wanted) => /^['"`<]/.test(text.slice(at + wanted.length))
  for (const [pattern, part] of [
    [/Before (?:your|an?|the) [^,.?]{2,60}, (?:it|they|you) asks? AgentCrush/gi, 'Before your AI relies on another agent or tool, it asks AgentCrush:'],
    [/Can (?:it|they) do (?:the|this|a) job\b/gi, 'Can it do the job?'],
    [/Is it legit\b/gi, 'Is it legit and still active?'],
  ]) {
    const rest = SECOND.slice(SECOND.indexOf(part))
    for (const m of text.matchAll(pattern)) {
      if (!text.startsWith(rest, m.index) && !(text.startsWith(part, m.index) && label(m.index, part))) found.push(`"${text.slice(m.index, m.index + 90)}"`)
    }
  }
  if (MUST_HAVE.includes(file) && !text.includes(FULL)) found.push('the full definition is missing')
  if (!OLD_ALLOWED.has(file)) {
    // A line that starts with ❌ shows what not to say.
    for (const m of text.matchAll(OLD)) if (!/❌ "?$/.test(text.slice(0, m.index))) found.push(`old description: "${m[0]}"`)
    for (const m of text.matchAll(/market-intelligence/gi)) found.push(`old description: "${text.slice(Math.max(m.index - 30, 0), m.index + 30)}"`)
  }
  return found
}

// The check itself works: the right text passes, one changed word doesn't.
assert.deepEqual(problems('x.md', `**${FIRST}**\n${SECOND}`), [])
for (const [from, to] of [['another agent', 'an agent'], ['still active', 'active'], ['track record', 'history'], ['the job', 'this job'], ['AI agents.', 'agents.'], ['relies on', 'uses'], ['Before your AI', 'Before an AI']]) {
  assert.ok(problems('README.md', FULL.replace(from, to)).length, `"${to}" instead of "${from}" is noticed`)
  if (from !== 'AI agents.' ) assert.ok(problems('x.md', FULL.replace(from, to)).length, `also outside the main files: "${to}"`)
}
assert.ok(problems('x.md', 'AgentCrush is a neutral market-intelligence index.').length)
for (const file of MUST_HAVE) assert.ok(existsSync(file), `${file} moved: correct the list in tests/definition.mjs`)

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n')
  .filter((f) => /\.(mjs|js|jsx|ts|tsx|json|md|txt|html|xml|ya?ml|toml|py)$/.test(f))
  // Internal working notes and old designs, never published, and this file itself.
  .filter((f) => !/^(docs|migrations|design-system-extracted|restructure|runtime\/copydesk|tests\/definition)/.test(f) && existsSync(f))
const wrong = files.flatMap((f) => problems(f, readFileSync(f, 'utf8')).map((p) => `${f}: ${p}`))
assert.deepEqual(wrong, [], `The definition is fixed (AGENTS.md). Use it word for word:\n${wrong.join('\n')}\n`)
console.log(`definition: ${files.length} files read, ${MUST_HAVE.length} carry the full text, no other wording`)
