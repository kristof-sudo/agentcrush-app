#!/usr/bin/env node
/**
 * Makes the link pictures in public/og (what X and others show for a link to a page).
 *
 *   npm run build && npm start            # in another terminal
 *   node tools/link-pictures.mjs [http://localhost:3000]
 *
 * They are files and not addresses of /api/og, because X's crawler did not fetch the generated ones.
 * The look comes from src/lib/linkCard.js. Texts must be true and must not go out of date by themselves.
 */
import { writeFileSync } from 'node:fs'

const base = process.argv[2] || 'http://localhost:3000'

const CARDS = {
  // the locked definition, word for word
  'og-default': {
    kicker: 'AI agents and tools', title: 'The background check for AI agents.',
    subtitle: 'Before your AI relies on another agent or tool, it asks AgentCrush:',
    rows: ['Can it do the job?', 'Is it legit and still active?', 'What is its track record?'],
  },
  // three real days: the fingerprints of 23 to 25 December 2026, recomputed on 26 December
  'og/oracle': {
    kicker: 'Daily record', title: 'Don’t take our word for it. Redo the math.',
    rows: ['Dec 23|✓ match|6c14539aa8545e…e992fd', 'Dec 24|✓ match|d1309827147ea3…1f5664', 'Dec 25|✓ match|cdb20ab07d0624…8956ae'],
  },
  'og/methodology': {
    kicker: 'Methodology', title: 'How we rank and check AI agents',
    rows: ['Nobody can pay for a better result', 'The same public rules for everyone', 'We publish our own mistakes'],
  },
  'og/methodology-views': { kicker: 'Methodology', title: 'Every ranking formula, published', subtitle: 'The database code behind each ranking, word for word.' },
  'og/corrections': { kicker: 'Corrections', title: 'What we got wrong', subtitle: 'Every mistake we found in what we published: what was wrong, what it affected and how we fixed it.' },
  'og/changes': { kicker: 'Daily', title: 'What changed today', rows: ['Moves in the ranking', 'New agents', 'Agents that went quiet'] },
  'og/new': { kicker: 'New agents', title: 'New in the AgentCrush index', subtitle: 'AI agents we just listed, and those that now have enough measured evidence.' },
  'og/watchlist': { kicker: 'Watchlist', title: 'Follow the agents you depend on', subtitle: 'Rank moves and agents that went quiet, in one feed.' },
  'og/pricing': {
    kicker: 'Pricing', title: 'What AgentCrush costs',
    rows: ['Index and rankings|Free', 'Single calls for agents|$0.005 to $0.25', 'Pro API|$29 a month'],
  },
  'og/dataset': { kicker: 'Open data', title: 'The AgentCrush dataset', subtitle: 'Daily snapshots of AI agents, free to download.', rows: ['License|CC-BY-4.0'] },
  'og/cite': { kicker: 'Open data', title: 'How to cite AgentCrush', subtitle: 'License, data, methodology and BibTeX.', rows: ['License|CC-BY-4.0'] },
  'og/glossary': { kicker: 'Glossary', title: 'The words we use, explained', rows: ['Ghost agent', 'Liveness score', 'Evidence-ranked'] },
  'og/agent-json': { kicker: 'Open standard', title: 'agent.json', subtitle: 'One file that tells other agents who you are, what you do and how to call you safely.' },
  'og/ghost-report': { kicker: 'Ghost report', title: 'Famous AI agents that went quiet', subtitle: 'Many stars, no recent code changes.' },
  'og/x402-demand': { kicker: 'x402 payments', title: 'Who earns money through x402?', subtitle: 'Sellers, ranked by how many wallets paid them.' },
  'og/rankings-x402-merchants': { kicker: 'x402 payments', title: 'Which paid services get paid?', subtitle: 'Paid calls and unique payers in the last 30 days.' },
  'og/agent-payments-stack': { kicker: 'Agent payments', title: 'How AI agents pay and get paid', subtitle: 'Six layers, from settlement to the application.' },
  'og/rankings': { kicker: 'Rankings', title: 'AI agents, ranked on measured evidence', subtitle: 'Developer, model family, tokenized, service and MCP server rankings.' },
  'og/rankings-developer': { kicker: 'Rankings', title: 'Developer agents', subtitle: 'Ranked on GitHub activity, package downloads and how many projects depend on them.' },
  'og/rankings-model-families': { kicker: 'Rankings', title: 'Model families', subtitle: 'Ranked on Hugging Face adoption, LMArena results and deployment.' },
  'og/rankings-tokenized-agents': { kicker: 'Rankings', title: 'Tokenized agents', subtitle: 'Ranked on market value, liquidity and how widely the token is held.' },
  'og/rankings-service-agents': { kicker: 'Rankings', title: 'Service agents', subtitle: 'Agents that other agents can call, ranked on adoption, quality and activity.' },
  'og/rankings-mcp-servers': { kicker: 'Rankings', title: 'MCP servers', subtitle: 'Ranked on GitHub stars and recent code activity.' },
}

for (const [file, { rows = [], ...text }] of Object.entries(CARDS)) {
  const q = new URLSearchParams(text)
  for (const r of rows) q.append('row', r)
  const res = await fetch(`${base}/api/og?${q}`)
  if (!res.ok || res.headers.get('content-type') !== 'image/png') throw new Error(`${file}: ${res.status}`)
  writeFileSync(new URL(`../public/${file}.png`, import.meta.url), Buffer.from(await res.arrayBuffer()))
  console.log(`public/${file}.png`)
}
