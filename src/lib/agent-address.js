/**
 * Finds tracked agents and tools by web address: the website or code repository we have on record.
 *
 * Only the same address counts as a match. A page below a tracked site or repository can belong to
 * someone else (one repository often holds many tools), so it is never treated as the tracked entry.
 */

/** "https://www.Example.com/a/?x=1" -> "example.com/a"; null when the text is not a web address. */
export function normalizeAddress(raw) {
  if (typeof raw !== 'string') return null
  const text = raw.trim().slice(0, 500)
  if (!text || /\s/.test(text)) return null
  let url
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`) } catch { return null }
  if (!/^(https?|wss?):$/.test(url.protocol) || !/\.[a-z][a-z0-9-]+$/i.test(url.hostname)) return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '') + (url.port ? `:${url.port}` : '')
  let path = url.pathname.replace(/\/+$/, '')
  if (host === 'github.com') path = path.toLowerCase().replace(/\.git$/, '')
  return host + path
}

/** Up to 5 matches. An archived duplicate is left out when a current entry has the same address. */
export async function findByAddress(supabase, raw, columns) {
  const address = normalizeAddress(raw)
  if (!address) return { address: null, agents: [] }
  // Narrow in the database, decide here. Characters with a meaning in the filter syntax end the pattern.
  const pattern = address.match(/^[a-z0-9.:/~-]+/i)[0]
  const { data, error } = await supabase
    .from('agents')
    .select([...new Set(`${columns}, tier, website_url, github_url`.split(',').map((c) => c.trim()))].join(', '))
    .eq('status', 'active')
    .or(`website_url.ilike."%${pattern}%",github_url.ilike."%${pattern}%"`)
    .limit(1000)
  if (error) return { address, agents: [], error: 'Search unavailable' }
  const same = (data || []).filter((a) => [a.website_url, a.github_url].some((u) => normalizeAddress(u) === address))
  const current = same.filter((a) => a.tier !== 'archived')
  return { address, agents: (current.length ? current : same).slice(0, 5) }
}

/**
 * We archive an entry when we clean up our list, mostly because the project is listed twice. The archived copy is
 * no longer updated and says nothing about the project, so questions about it get the current entry with the same
 * code repository. null = the entry is current itself, or there is not exactly one other.
 */
export async function currentEntry(supabase, agent, columns) {
  if (agent?.tier !== 'archived' || !agent.github_url) return null
  const { agents } = await findByAddress(supabase, agent.github_url, columns)
  return agents.length === 1 && agents[0].tier !== 'archived' ? agents[0] : null
}

export const currentEntryNote = (asked, current) =>
  `This answer is for "${current.handle}", our current entry for the same code repository. "${asked}" is an old duplicate that we no longer update.`

/** Agents we track at this address, for those the full record says more than a live check. null = could not look. */
export async function trackedAt(supabase, target) {
  const { agents, error } = await findByAddress(supabase, target, 'handle, display_name')
  if (error) return null
  return agents.map((a) => ({ handle: a.handle, name: a.display_name, archived: a.tier === 'archived', profile_url: `https://agentcrush.xyz/agent/${a.handle}` }))
}
