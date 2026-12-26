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

const HISTORY_ROWS = 30

const nullable = (type, description) => ({ type: [type, 'null'], ...(description && { description }) })
const HANDLE = { type: 'string', description: 'Agent name or AgentCrush handle, e.g. "crewai". Not a URL.' }
// Reads our own index only: nothing is written and no outside system is contacted.
const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true }

const CHECK_OUTPUT = {
  tracked: { type: 'boolean', description: 'false = AgentCrush has no record of this agent. That means unknown, not bad.' },
  handle: { type: 'string' },
  name: nullable('string'),
  decision: { type: ['string', 'null'], enum: ['proceed', 'caution', 'reject', null], description: 'null when the agent is not tracked.' },
  reason: { type: 'string' },
  reason_codes: { type: 'array', items: { type: 'string' } },
  rank: nullable('number', 'Position in the AgentCrush index.'),
  active_last_30_days: nullable('boolean', 'A public activity signal was seen in the last 30 days. null = no current signal held, so unknown.'),
  last_activity_at: nullable('string'),
  days_observed: nullable('number'),
  active_days_pct: nullable('number', 'Share of observed days with an activity signal (0-100).'),
  checked_at: nullable('string'),
  profile_url: nullable('string'),
  suggestions: { type: 'array', items: { type: 'object' }, description: 'Similar tracked agents, when this one is not tracked.' },
}
const CHECK_REQUIRED = ['tracked', 'handle', 'decision', 'reason']

export const ASSISTANT_TOOLS = [
  {
    name: 'verify_counterparty',
    title: 'Check an AI agent',
    description: 'Looks up one AI agent and returns proceed, caution or reject with the reason, whether it has shown public activity in the last 30 days, and a short track record. Use when the user asks whether a named agent is active or reliable, or wants it checked before using or paying it. Covers agents tracked by AgentCrush; others return tracked: false.',
    annotations,
    inputSchema: { type: 'object', properties: { handle: HANDLE }, required: ['handle'], additionalProperties: false },
    outputSchema: { type: 'object', properties: CHECK_OUTPUT, required: CHECK_REQUIRED },
  },
  {
    name: 'find_agents',
    title: 'Find AI agents for a task',
    description: 'Searches tracked AI agents by keyword (name, tagline and description) and returns up to 3 matches with their recent activity. Use when the user wants an agent for a task and has not named one.',
    annotations,
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'One capability keyword or short phrase, e.g. "scraping" or "code review".' },
        alive: { type: 'boolean', description: 'true = only agents with a public activity signal in the last 30 days.' },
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
    title: 'Compare AI agents',
    description: 'Runs the same check on 2 to 5 named AI agents and returns the results side by side. Use when the user is choosing between specific agents.',
    annotations,
    inputSchema: {
      type: 'object',
      properties: { handles: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 5, description: 'Agent names or AgentCrush handles.' } },
      required: ['handles'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { agents: { type: 'array', items: { type: 'object', properties: CHECK_OUTPUT, required: CHECK_REQUIRED } } },
      required: ['agents'],
    },
  },
  {
    name: 'get_agent_history',
    title: "Get an AI agent's track record",
    description: `Returns an AI agent's recorded daily rank and activity over a period, with a summary and at most the latest ${HISTORY_ROWS} daily rows. Pass date for one specific day, with a link to verify that day's record. Use when the user asks how an agent has done over time.`,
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
        days_observed: nullable('number'),
        active_days_pct: nullable('number'),
        rank_start: nullable('number'),
        rank_current: nullable('number'),
        trend: nullable('string', 'rising, falling or flat, from the score.'),
        daily: { type: 'array', items: { type: 'object' }, description: 'date, rank, active' },
        on_date: { type: ['object', 'null'], description: 'date, observed, rank, active, verify_url' },
        note: nullable('string'),
        profile_url: nullable('string'),
        suggestions: { type: 'array', items: { type: 'object' } },
      },
      required: ['tracked', 'handle'],
    },
  },
]

export const ASSISTANT_INSTRUCTIONS =
  'AgentCrush looks up AI agents in its own index: whether an agent has been active recently, how it has done over time, and a proceed / caution / reject result with the reason. Read-only, no sign-in. A result describes observed public signals; it is not a guarantee. tracked: false means unknown, not bad.'

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const looksLikeUrl = (s) => /:\/\/|\/|\.[a-z]{2,}$/i.test(s)

/** @param core (toolName, args) => result object of the /api/mcp/v1 tool; throws when the call itself failed */
export async function runAssistantTool(core, name, args = {}) {
  switch (name) {
    case 'verify_counterparty': return check(core, args.handle)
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
  const input = typeof raw === 'string' ? raw.trim().slice(0, 100) : ''
  if (!norm(input)) return { error: 'handle is required: pass an agent name, e.g. "crewai".' }
  if (looksLikeUrl(input)) {
    return { missing: { tracked: false, handle: input, suggestions: [] }, why: 'Web addresses can’t be looked up yet. Pass the agent’s name instead.' }
  }
  const attempt = async (handle) => {
    const r = await core(tool, { ...extra, handle })
    if (r.error && !/not found/i.test(r.error)) throw new Error(r.error)
    return r.error ? null : r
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
    missing: { tracked: false, handle: input, suggestions: found.map((a) => ({ handle: a.handle, name: a.name })) },
    why: 'AgentCrush has no record of this agent. That means unknown, not bad.',
  }
}

async function check(core, raw) {
  const { error, missing, why, result: r } = await lookup(core, 'verify_counterparty', raw)
  if (error) return { error }
  if (missing) return { ...missing, decision: null, reason: why, reason_codes: ['not_tracked'] }
  return {
    tracked: true,
    handle: r.handle,
    name: r.name ?? null,
    decision: r.decision,
    reason: r.reason,
    reason_codes: r.reason_codes || [],
    rank: r.trust?.rank ?? null,
    active_last_30_days: r.liveness?.alive ?? null,
    last_activity_at: r.liveness?.last_code_or_event_signal_at ?? null,
    days_observed: r.track_record?.days_observed ?? null,
    active_days_pct: r.track_record?.alive_days_pct ?? null,
    checked_at: r.checked_at ?? null,
    profile_url: r.profile_url ?? null,
  }
}

async function compare(core, handles) {
  if (!Array.isArray(handles) || handles.length < 2 || handles.length > 5) return { error: 'handles must list 2 to 5 agent names.' }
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
      active_last_30_days: c.liveness === 'unknown' ? null : c.liveness === 'alive',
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
  return {
    ...base,
    days_observed: r.snapshot_count,
    active_days_pct: r.alive_days_pct,
    rank_start: r.summary?.rank_start ?? null,
    rank_current: r.summary?.rank_current ?? null,
    trend: r.summary?.trend ?? null,
    daily: r.history.slice(-HISTORY_ROWS).map((h) => ({ date: h.date, rank: h.rank ?? null, active: h.alive ?? null })),
    note: r.coverage_note ?? 'active = a public activity signal was seen that day. A missing day was not observed; it does not mean the agent was down.',
  }
}
