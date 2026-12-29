/**
 * The AgentCrush tools as shown inside AI assistants (ChatGPT, Claude, Gemini, …).
 *
 * Same data and same verdicts as /api/mcp/v1; this file only decides which tools are offered,
 * how they are described and which fields come back. Store rules it has to satisfy:
 *   - no prices, plans, upgrade links or paid endpoints (OpenAI plugin guidelines 5.1)
 *   - descriptions say what a tool does; they don't promote or steer the assistant
 *   - small answers, only the fields the question needs
 * Tool names match /api/mcp/v1, so one skill file works on both servers.
 *
 * All wording for assistants lives here and in plugins/listing.json.
 */

import { normalizeAddress } from '../agent-address.js'
import { comparableRows } from '../scoringRules.js'

const HISTORY_ROWS = 30
/** Days needed before we give a share or a trend. The website uses the same number. */
const MIN_DAYS = 7

const nullable = (type, description) => ({ type: [type, 'null'], ...(description && { description }) })
const HANDLE = { type: 'string', description: 'Name or AgentCrush handle, e.g. "crewai", or the https:// address of its website or code repository.' }
// Reads our own index only: nothing is written and no outside system is contacted.
const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true }

const START_TEST = {
  type: ['object', 'null'],
  description: 'We tried to start this npm package in a closed sandbox, without internet or keys, and asked for its list of tools. No tool was used, so it does not show that the tools work. null = not tested, which says nothing about it.',
  properties: {
    package: { type: 'string' }, version: { type: 'string' }, tested_on: { type: 'string' },
    result: { type: 'string', description: 'starts, needs_settings, needs_arguments, needs_network or broken_command. A need is not a fault.' },
    tools_listed: nullable('number'), summary: { type: 'string' },
  },
}

const LIVE_OUTPUT = {
  type: ['object', 'null'],
  description: 'Only when tracked is false: what can be seen from outside right now. Facts, not a verdict. null = no such check was made, which says nothing about it.',
  properties: {
    summary: { type: 'string', description: 'The findings in plain sentences.' },
    checked_at: { type: 'string' },
    address: nullable('string', 'The address that was contacted. null for a plain name.'),
    answers_as: nullable('string', 'tool_server, paid_service, website or unknown.'),
    result: nullable('string', 'For example working, login, missing, unreachable.'),
    tools_listed: nullable('number'),
    publishers: {
      type: 'array',
      description: 'Who lists it in the official MCP registry. For a plain name: everyone using that name, because anyone can pick one.',
      items: {
        type: 'object',
        properties: {
          registry_name: nullable('string'), publisher: nullable('string', 'The domain or GitHub account they proved.'), address: nullable('string'),
          runs_on_publisher_domain: { type: 'boolean', description: 'true = the server is on the domain its publisher proved. false = not proven that they run it.' },
          start_test: START_TEST,
        },
      },
    },
    start_test: START_TEST,
    not_checked: { type: 'string' },
  },
}

const ACTIVE_PCT = nullable('number', `Share of the days with an activity reading on which it was active (0-100). null = fewer than ${MIN_DAYS} such days, too few to say.`)

const EVIDENCE_OUTPUT = {
  type: ['object', 'null'],
  description: 'Dated public facts behind the result. They show use and upkeep, not quality. null = none held.',
  properties: {
    summary: { type: 'string', description: 'The facts in plain sentences.' },
    repository: {
      type: ['object', 'null'],
      properties: {
        name: nullable('string'), owner: nullable('string', 'The GitHub account that holds the code.'), owner_type: nullable('string', 'organization or user.'),
        archived: nullable('boolean', 'true = its makers have closed the repository.'), created_on: nullable('string'), last_push_on: nullable('string'),
        stars: nullable('number'), license: nullable('string'), latest_release: nullable('string'), latest_release_on: nullable('string'), read_on: nullable('string'),
      },
    },
    packages: { type: 'array', items: { type: 'object' }, description: 'registry, name, weekly_downloads, week_ending' },
    upkeep: {
      type: ['object', 'null'], description: 'Upkeep over the last year. null = not read, so unknown.',
      properties: {
        months_with_code_changes: nullable('number'), months_looked_at: nullable('number', '12, or fewer for a younger project.'),
        steady: nullable('boolean', 'Changes in at least 6 of the last 12 months, in a repository at least half a year old. null when unknown or when other entries share the repository.'),
        releases_last_12_months: nullable('number'), releases_is_minimum: nullable('boolean'),
        owner_domain_verified_by_github: nullable('boolean', 'null = the owner is a person or this was not read.'),
        repository_shared_with_other_entries: { type: 'boolean' }, read_on: nullable('string'),
      },
    },
    security: { type: 'array', items: { type: 'object' }, description: 'Known problems in the newest version of its packages, from the public OSV database. An empty list = not checked. No known problem does not mean safe.' },
    start_tests: { type: 'array', items: { type: 'object' }, description: 'Its npm packages that we tried to start in a closed sandbox: package, version, tested_on, result, tools_listed, summary. No tool was used. Empty = not tested.' },
  },
}

/** What the index says about one entry. Only the single check adds a live check of the address. */
const INDEX_OUTPUT = {
  tracked: { type: 'boolean', description: 'false = it is not in the AgentCrush index, so there is no verdict. That means unknown, not bad.' },
  handle: { type: 'string' },
  name: nullable('string'),
  decision: { type: ['string', 'null'], enum: ['proceed', 'caution', 'reject', null], description: 'null when it is not tracked.' },
  reason: { type: 'string' },
  reason_codes: { type: 'array', items: { type: 'string' } },
  evidence: EVIDENCE_OUTPUT,
  rank: nullable('number', 'Position in the AgentCrush index.'),
  active_last_30_days: nullable('boolean', 'A public activity signal was seen in the last 30 days. null = no current signal held, so unknown.'),
  last_activity_at: nullable('string'),
  activity_days_observed: nullable('number', `Days with an activity reading by AgentCrush. null = fewer than ${MIN_DAYS}. It says nothing about the age of the project.`),
  active_days_pct: ACTIVE_PCT,
  checked_at: nullable('string'),
  profile_url: nullable('string'),
  suggestions: { type: 'array', items: { type: 'object' }, description: 'Tracked entries it may be instead, when there is no single match.' },
}
const CHECK_OUTPUT = { ...INDEX_OUTPUT, live_check: LIVE_OUTPUT }
const CHECK_REQUIRED = ['tracked', 'handle', 'decision', 'reason']

export const ASSISTANT_TOOLS = [
  {
    name: 'verify_counterparty',
    title: 'Check an AI agent or tool',
    description: 'Looks up one AI agent or tool server (MCP server) and returns proceed, caution or reject with the reason, whether it has shown public activity in the last 30 days (or unknown), and a short track record. Use when the user asks whether a named agent or MCP server is active or reliable, or wants it checked before using or paying it. For anything AgentCrush does not track it returns tracked: false and, where possible, a live check: whether the address answers, how many tools it lists and who published it. It never calls a tool on the checked server.',
    // The live check contacts the address the user gave.
    annotations: { ...annotations, openWorldHint: true },
    inputSchema: { type: 'object', properties: { handle: HANDLE }, required: ['handle'], additionalProperties: false },
    outputSchema: { type: 'object', properties: CHECK_OUTPUT, required: CHECK_REQUIRED },
  },
  {
    name: 'find_agents',
    title: 'Find AI agents and tools for a task',
    description: 'Searches tracked AI agents and tool servers (MCP servers) by keyword (name, tagline and description) and returns up to 3 matches with their recent activity. Use when the user wants an agent or tool server for a task and has not named one.',
    annotations,
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'One capability keyword or short phrase, e.g. "scraping" or "code review".' },
        alive: { type: 'boolean', description: 'true = only entries with a public activity signal in the last 30 days.' },
      },
      required: ['q'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        total_matches: { type: 'number' },
        agents: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              handle: { type: 'string' }, name: { type: 'string' }, tagline: nullable('string'), category: nullable('string'),
              enough_evidence_to_rank: { type: 'boolean' }, active_last_30_days: nullable('boolean', 'null = no current activity signal held, so unknown.'),
              website_url: nullable('string'), profile_url: { type: 'string' },
            },
          },
        },
      },
      required: ['query', 'total_matches', 'agents'],
    },
  },
  {
    name: 'compare_agents',
    title: 'Compare AI agents and tools',
    description: 'Looks up 2 to 5 AI agents or tool servers (MCP servers) in the AgentCrush index and returns the stored results side by side. It reads only that index and contacts none of them. Use when the user is choosing between specific ones.',
    annotations,
    inputSchema: {
      type: 'object',
      properties: { handles: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 5, description: 'Names, AgentCrush handles or https:// addresses.' } },
      required: ['handles'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { agents: { type: 'array', items: { type: 'object', properties: INDEX_OUTPUT, required: CHECK_REQUIRED } } },
      required: ['agents'],
    },
  },
  {
    name: 'get_agent_history',
    title: "Get the track record of an AI agent or tool",
    description: `Returns the recorded daily rank and activity of an AI agent or tool server (MCP server) over a period, with a summary and at most the latest ${HISTORY_ROWS} daily rows. Pass date for one specific day, with a link to that day's published fingerprint. Use when the user asks how one has done over time.`,
    annotations,
    inputSchema: {
      type: 'object',
      properties: {
        handle: HANDLE,
        days: { type: 'number', description: 'Days to summarize, 1-1000. Default 30.' },
        date: { type: 'string', description: 'One day, YYYY-MM-DD. Replaces days.' },
      },
      required: ['handle'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        tracked: { type: 'boolean' },
        handle: { type: 'string' },
        name: nullable('string'),
        activity_days_observed: nullable('number', `Days with an activity reading by AgentCrush. null = fewer than ${MIN_DAYS}. It says nothing about the age of the project.`),
        active_days_pct: ACTIVE_PCT,
        compared_from: nullable('string', `First day whose rank can be compared with the latest one. null = fewer than ${MIN_DAYS} such days, so there is no trend yet.`),
        rank_start: nullable('number', 'Rank on compared_from.'),
        rank_current: nullable('number'),
        trend: nullable('string', 'rising, falling or flat, from the score since compared_from.'),
        daily: { type: 'array', items: { type: 'object' }, description: 'date, rank, active' },
        on_date: { type: ['object', 'null'], description: 'date, observed, rank, active, verify_url' },
        note: nullable('string'),
        profile_url: nullable('string'),
        suggestions: { type: 'array', items: { type: 'object' } },
      },
      required: ['tracked', 'handle'],
    },
  },
].map((t) => ({ ...t, annotations: { title: t.title, ...t.annotations } })) // some stores read the title only from here

/** The same tools without the look from outside. */
export const INDEX_ONLY_TOOLS = ASSISTANT_TOOLS.map((t) => (t.name !== 'verify_counterparty' ? t : {
  ...t,
  description: 'Looks up one AI agent or tool server (MCP server) in the AgentCrush index and returns proceed, caution or reject with the reason, whether it has shown public activity in the last 30 days (or unknown), and a short track record. Use when the user asks whether a named agent or MCP server is active or reliable, or wants it checked before using or paying it. For anything AgentCrush does not track it returns tracked: false. It reads only that index and contacts nothing else.',
  annotations: { ...t.annotations, openWorldHint: false },
  outputSchema: { ...t.outputSchema, properties: INDEX_OUTPUT },
}))

export const ASSISTANT_INSTRUCTIONS =
  'AgentCrush is the background check for AI agents. It looks up AI agents and tool servers (MCP servers) in its own index: recent activity, the record over time, and a proceed / caution / reject result with the reason. Read-only, no sign-in. A result describes observed public signals; it is not a guarantee. tracked: false means unknown, not bad.'

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const tracked = (a) => ({ handle: a.handle, name: a.name })
const UNKNOWN = 'This one is not in the AgentCrush index, so there is no verdict. That means unknown, not bad.'

/**
 * @param core (toolName, args) => result object of the /api/mcp/v1 tool; throws when the call itself failed
 * @param live (text) => liveCheck() result or null, for what we don't track; left out = nothing outside is contacted
 */
export async function runAssistantTool(core, name, args = {}, live) {
  switch (name) {
    case 'verify_counterparty': return check(core, args.handle, live)
    case 'compare_agents': return compare(core, args.handles)
    case 'find_agents': return find(core, args)
    case 'get_agent_history': return history(core, args)
    default: return null
  }
}

/**
 * Runs a per-agent core tool for whatever the user typed. "Good Agent" is not a handle, so on a miss
 * we search and retry only when one result is that exact name; anything looser is just a suggestion.
 */
async function lookup(core, tool, raw, extra = {}) {
  const input = typeof raw === 'string' ? raw.trim().slice(0, 500) : ''
  if (!norm(input)) return { error: 'handle is required: pass a name, e.g. "crewai", or an https:// address.' }
  const attempt = async (handle) => {
    const r = await core(tool, { ...extra, handle })
    if (r.error && !/not found/i.test(r.error)) throw new Error(r.error)
    return r.error ? null : r
  }
  // "crewai.com" is an address and "character.ai" a name, so a bare domain is tried as both.
  const address = normalizeAddress(input)
  if (address) {
    const { agents = [], error } = await core('search_agents', { query: `https://${address}` })
    if (error) throw new Error(error)
    // Some agents are listed twice, with the address only on the archived copy. That copy says nothing about
    // the project, and the same name alone doesn't prove it is the same agent, so the current entry is only suggested.
    if (agents.length === 1 && agents[0].tier === 'archived') {
      // Search on the longest word, because the copies may be spelled "Good Agent" and "good-agent".
      const word = agents[0].name.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0]
      const named = (await core('search_agents', { query: word, filters: { limit: 50 } })).agents || []
      const current = named.filter((a) => a.tier !== 'archived' && norm(a.name) === norm(agents[0].name))
      if (current.length) {
        return {
          missing: { tracked: false, handle: address, suggestions: current.map(tracked) },
          why: 'This address is on an old, archived entry, and there is a current entry with the same name. Check that one by its handle.',
        }
      }
    }
    const result = agents.length === 1 ? await attempt(agents[0].handle) : null
    if (result) return { result }
    if (agents.length || input.includes('/')) {
      return {
        missing: { tracked: false, handle: address, suggestions: agents.map(tracked) },
        why: agents.length ? 'Several tracked entries share this address. Check one of them by name.' : `${UNKNOWN} Addresses match only the website or code repository on record, so also try its name.`,
      }
    }
  }
  // The core drops characters a handle can't have, so only pass input that already is a handle.
  const direct = /^[\w-]{1,64}$/.test(input) ? await attempt(input) : null
  if (direct) return { result: direct }

  const found = (await core('search_agents', { query: input, filters: { limit: 5 } })).agents || []
  const exact = found.filter((a) => norm(a.name) === norm(input) || norm(a.handle) === norm(input))
  if (exact.length === 1) {
    const result = await attempt(exact[0].handle)
    if (result) return { result }
  }
  return {
    missing: { tracked: false, handle: input, suggestions: found.map(tracked) },
    why: UNKNOWN,
  }
}

/** The tool names stay out, the count is enough here. */
const startTest = (t) => (t ? { package: t.package, version: t.version, tested_on: t.tested_on, result: t.result, tools_listed: t.tools_listed, summary: t.summary } : null)

const publisher = (e) => ({
  registry_name: e.registry_name ?? null,
  publisher: e.publisher?.id ?? null,
  address: e.address ?? null,
  runs_on_publisher_domain: e.runs_on_publisher_domain === true,
  start_test: startTest(e.start_test),
})

/** The parts of a live check an assistant needs. Prices stay out: store rules allow none on this server. */
function liveResult(r) {
  if (!r) return null
  return {
    summary: r.summary.replace(/asks for \$\S+ per call/, 'asks for payment per call'),
    checked_at: r.checked_at,
    address: r.live ? r.target : null,
    answers_as: r.live?.type ?? null,
    result: r.live?.result ?? null,
    tools_listed: r.live?.tools_listed ?? null,
    publishers: (r.publisher ? [r.publisher] : r.same_name || []).map(publisher),
    start_test: startTest(r.start_test),
    not_checked: r.not_checked,
  }
}

/** "Active on 100% of days" means nothing when only one day has a reading, and "1 day observed" reads as if the project were new. How long our record runs is not published, so it is left out. */
const activeShare = (days, pct) => (days >= MIN_DAYS ? { activity_days_observed: days, active_days_pct: pct ?? null } : { activity_days_observed: null, active_days_pct: null })

async function check(core, raw, live) {
  const { error, missing, why, result: r } = await lookup(core, 'verify_counterparty', raw)
  if (error) return { error }
  if (missing) {
    // When we do hold entries for it, those are the answer, not a live check.
    const answer = { ...missing, decision: null, reason: why, reason_codes: ['not_tracked'] }
    return live ? { ...answer, live_check: why.startsWith(UNKNOWN) ? liveResult(await live(raw)) : null } : answer
  }
  return {
    tracked: true,
    handle: r.handle,
    name: r.name ?? null,
    decision: r.decision,
    reason: r.reason,
    reason_codes: r.reason_codes || [],
    evidence: r.evidence ?? null,
    rank: r.trust?.rank ?? null,
    active_last_30_days: r.liveness?.alive ?? null,
    last_activity_at: r.liveness?.last_code_or_event_signal_at ?? null,
    ...activeShare(r.track_record?.activity_days_observed, r.track_record?.alive_days_pct),
    checked_at: r.checked_at ?? null,
    profile_url: r.profile_url ?? null,
  }
}

async function compare(core, handles) {
  if (!Array.isArray(handles) || handles.length < 2 || handles.length > 5) return { error: 'handles must list 2 to 5 names or addresses.' }
  const agents = await Promise.all(handles.map((h) => check(core, h)))
  const bad = agents.find((a) => a.error)
  return bad ? { error: bad.error } : { agents }
}

async function find(core, { q, alive }) {
  if (typeof q !== 'string' || !q.trim()) return { error: 'q is required: a capability keyword, e.g. "scraping".' }
  const r = await core('find_agents', { q, alive: alive === true })
  if (r.error) throw new Error(r.error)
  return {
    query: r.query,
    total_matches: r.total_matches,
    agents: r.candidates.map((c) => ({
      handle: c.handle,
      name: c.name,
      tagline: c.tagline ?? null,
      category: c.primary_category ?? null,
      enough_evidence_to_rank: c.tier === 'evidence_ranked',
      active_last_30_days: c.liveness === 'unknown' || c.liveness == null ? null : c.liveness === 'alive',
      website_url: c.website_url ?? null,
      profile_url: c.profile_url,
    })),
  }
}

async function history(core, { handle, days, date }) {
  if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return { error: 'date must be YYYY-MM-DD.' }
  const { error, missing, why, result: r } = await lookup(core, 'get_agent_history', handle, date ? { date } : { days })
  if (error) return { error }
  if (missing) return { ...missing, note: why }
  const base = { tracked: true, handle: r.handle, name: r.name ?? null, profile_url: r.profile_url ?? null }
  if (date) {
    const d = r.on_date
    return { ...base, on_date: { date: d.date, observed: d.observed, rank: d.rank ?? null, active: d.alive ?? null, verify_url: d.proof_url ?? null }, note: [d.note, d.activity_note].filter(Boolean).join(' ') || null }
  }
  // Same rows as the core's summary: ranks from before a scoring change can't be compared with later ones.
  const current = r.history.filter((h) => h.anchored !== false) // false = the older table, on another scale
  const compared = comparableRows(current.length ? current : r.history, 'date')
  const enough = compared.length >= MIN_DAYS
  return {
    ...base,
    ...activeShare(r.activity_days_observed, r.alive_days_pct),
    compared_from: enough ? compared[0].date : null,
    rank_start: enough ? r.summary?.rank_start ?? null : null,
    rank_current: r.summary?.rank_current ?? null,
    trend: enough ? r.summary?.trend ?? null : null,
    daily: r.history.slice(-HISTORY_ROWS).map((h) => ({ date: h.date, rank: h.rank ?? null, active: h.alive ?? null })),
    note: r.coverage_note ?? 'active = a public activity signal was seen that day. A missing day was not observed; it does not mean the agent was down.',
  }
}
