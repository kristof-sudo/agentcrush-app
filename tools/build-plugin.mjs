#!/usr/bin/env node
/**
 * Builds the AgentCrush plugin for every assistant from two sources:
 *   plugins/listing.json          all names, texts, links and reviewer test cases
 *   plugins/agentcrush/skills/    the skill
 *
 *   node tools/build-plugin.mjs           rewrite the manifests in this repo (Claude Code, Codex CLI, Gemini CLI)
 *                                         and build dist/plugin/agentcrush-openai/ for the OpenAI upload (ChatGPT, Codex)
 *   node tools/build-plugin.mjs --check   fail if a manifest in the repo is out of date or a store limit is broken
 *
 * The OpenAI package is not kept in plugins/agentcrush: its mcp.json needs an `extensions` block that the
 * uploader requires but local Codex installs reject (github.com/openai/codex/issues/68669).
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const L = JSON.parse(readFileSync(join(root, 'plugins/listing.json'), 'utf8'))

// Limits from developers.openai.com/plugins/deploy/submission and claude.com/docs/plugins (read 2026-12-26).
const problems = []
const limit = (what, value, max) => { if (!value || value.length > max) problems.push(`${what}: ${value?.length ?? 0} characters, must be 1-${max}`) }
limit('displayName', L.displayName, 30)
limit('tagline', L.tagline, 30)
limit('description', L.description, 1024)
limit('longDescription', L.longDescription, 2000) // Claude 2,000; OpenAI 4,000
for (const p of L.prompts) limit(`prompt "${p}"`, p, 128)
if (L.prompts.length > 3) problems.push('prompts: at most 3')
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(L.name)) problems.push('name: lowercase letters, digits and single hyphens only')
if (!/^\d+\.\d+\.\d+$/.test(L.version)) problems.push('version: must be x.y.z')
for (const k of ['mcpUrl', 'website', 'docs', 'privacy', 'terms', 'support']) if (!L[k]?.startsWith('https://')) problems.push(`${k}: must be an https URL`)
if (L.testCases.positive.length !== 5 || L.testCases.negative.length !== 3) problems.push('testCases: OpenAI asks for 5 positive and 3 negative')
// OpenAI 1.3 and 5.1: no pricing, plans or promotions in a listing.
const listingText = [L.tagline, L.description, L.longDescription, ...L.prompts].join(' ')
const banned = listingText.match(/\$\d|\bfree\b|\bpricing\b|\bsubscri\w+|\bupgrade\b|\bdiscount\b|\btrial\b|\bbest\b/i)
if (banned) problems.push(`listing text contains "${banned[0]}", which store rules do not allow`)

const author = { name: L.author, url: L.website }
const httpServer = { mcpServers: { [L.name]: { type: 'http', url: L.mcpUrl } } }

const repoFiles = {
  'plugins/agentcrush/.claude-plugin/plugin.json': {
    name: L.name, displayName: L.displayName, version: L.version, description: L.description, author,
    homepage: L.docs, repository: L.repository, privacyPolicyUrl: L.privacy, keywords: L.keywords,
  },
  'plugins/agentcrush/.mcp.json': httpServer,
  '.claude-plugin/marketplace.json': {
    name: L.name, owner: author, metadata: { description: L.description },
    plugins: [{ name: L.name, source: './plugins/agentcrush', description: L.description, category: 'productivity', homepage: L.docs }],
  },
  'gemini-extension.json': { name: L.name, version: L.version, description: L.description, ...httpServer },
}

const openaiFiles = {
  'plugin.json': {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: L.name, version: L.version, description: L.description, author, homepage: L.docs, repository: L.repository, keywords: L.keywords,
    extensions: {
      'com.openai': {
        interface: {
          displayName: L.displayName, shortDescription: L.tagline, longDescription: L.longDescription, developerName: L.author,
          category: L.openaiCategory, capabilities: [], websiteURL: L.website, supportURL: L.support,
          privacyPolicyURL: L.privacy, termsOfServiceURL: L.terms, defaultPrompt: L.prompts, brandColor: L.brandColor,
          composerIcon: './assets/icon.png', logo: './assets/logo.png',
        },
        review: { test_cases: L.testCases, commerce: false },
        publication: { release_notes: L.releaseNotes },
      },
    },
  },
  'mcp.json': {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
    mcpServers: { [L.name]: { type: 'streamable-http', url: L.mcpUrl, extensions: { 'com.openai': { auth: { type: 'none' } } } } },
  },
}

const json = (o) => JSON.stringify(o, null, 2) + '\n'
const read = (p) => { try { return readFileSync(p, 'utf8') } catch { return null } }

if (process.argv.includes('--check')) {
  for (const [p, o] of Object.entries(repoFiles)) if (read(join(root, p)) !== json(o)) problems.push(`${p} is out of date: run node tools/build-plugin.mjs`)
}
if (problems.length) {
  console.error('Plugin problems:\n- ' + problems.join('\n- '))
  process.exit(1)
}
if (process.argv.includes('--check')) {
  console.log('Plugin manifests are up to date and within store limits.')
  process.exit(0)
}

for (const [p, o] of Object.entries(repoFiles)) writeFileSync(join(root, p), json(o))
const out = join(root, 'dist/plugin/agentcrush-openai')
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'assets'), { recursive: true })
for (const [p, o] of Object.entries(openaiFiles)) writeFileSync(join(out, p), json(o))
cpSync(join(root, 'plugins/agentcrush/skills'), join(out, 'skills'), { recursive: true })
cpSync(join(root, 'public/agentcrush-icon-192.png'), join(out, 'assets/icon.png'))
cpSync(join(root, 'public/agentcrush-icon-512.png'), join(out, 'assets/logo.png'))
console.log(`Built v${L.version}. OpenAI package: dist/plugin/agentcrush-openai (zip its contents to upload).`)
