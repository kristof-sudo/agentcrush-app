/**
 * agent-relevance.js: how well one agent fits the words of a search. No database, no imports.
 *
 * Every asked word has to appear in the name, the tagline or the description. A project that calls itself
 * a "coding agent" fits "coding" better than one that says "works with your coding assistant".
 */

const FILLER = new Set(['a', 'an', 'the', 'for', 'to', 'of', 'in', 'on', 'with', 'and', 'my', 'me', 'that', 'which', 'can', 'ai', 'agent', 'agents', 'tool', 'tools', 'find', 'need', 'best', 'good'])
/** Other names for the same job. Kept short on purpose: only where a search missed well-known agents. */
const SAME_JOB = [
  ['coding', 'software development', 'software engineering', 'pair programmer', 'pair programming'],
  ['scraping', 'scraper', 'crawler', 'crawling'],
  ['customer support', 'customer service'],
]

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** At the start of a word, so that "art" doesn't find "start". */
const find = (text, term) => String(text || '').search(new RegExp(`(?<![\\p{L}\\p{N}])${escape(term)}`, 'iu'))
/** "AI coding agent", but not "for your coding agent", which describes the user's own agent. */
const isOne = (text, term) => new RegExp(`(?<!\\b(?:your|any|existing|other|every|for|with|and)\\s(?:ai\\s)?)(?<![\\p{L}\\p{N}])${escape(term)}\\s(?:ai\\s)?agents?\\b`, 'iu').test(String(text || ''))

/** "an agent for web scraping" -> [["web"], ["scraping", "scraper", …]]. Each group is one asked word with its other names. */
export function searchGroups(q) {
  const text = String(q || '').toLowerCase().replace(/[%_,()"\\]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!text) return []
  const jobs = SAME_JOB.filter((names) => names.some((n) => find(text, n) !== -1))
  const rest = jobs.flat().reduce((t, n) => t.replaceAll(n, ' '), text)
  const words = [...new Set(rest.split(/\s+/).filter((w) => w.length > 1 && !FILLER.has(w)))].slice(0, 6)
  const groups = [...jobs, ...words.map((w) => [w])]
  return groups.length ? groups : [[text]]
}

/** 0 = it doesn't fit. Higher = it fits better. */
export function relevance(agent, groups) {
  let total = 0
  for (const terms of groups) {
    let best = 0
    for (const term of terms) {
      const inTagline = find(agent.tagline, term)
      const score = Math.max(
        find(agent.display_name, term) !== -1 || find(String(agent.handle || '').replace(/[_-]/g, ' '), term) !== -1 ? 3 : 0,
        inTagline === -1 ? 0 : inTagline < 60 ? 2 : 1,
        find(agent.bio, term) === -1 ? 0 : 1,
      ) + (isOne(agent.tagline, term) || isOne(agent.bio, term) ? 2 : 0)
      best = Math.max(best, score)
    }
    if (!best) return 0
    total += best
  }
  return total / groups.length
}
