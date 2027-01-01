/**
 * changes.js: which kinds of change we leave out of every changes feed, and why.
 *
 * The view changes_today_v1 calls an agent "resurrected" when we recorded an event after 30 days without
 * one. That measures our own reading, not the agent: a gap in our reading looks like silence, and a new
 * GitHub star counts as a return although nobody touched the code. Until "came back" is worked out from
 * the daily activity readings (src/lib/activity.js), no surface shows it.
 *
 * No imports, so runtime/ can load it as well as the site.
 */
export const NOT_REPORTED = {
  resurrected:
    'Not reported since 27 December 2026: our rule could not tell a return from a gap in our own reading. See https://agentcrush.xyz/corrections',
}

/**
 * Leaves them out in the database query, so that they do not use up its row limit. Also leaves out old duplicates
 * that we archived: a second entry for a project is not a new agent.
 */
export const reportedOnly = (query) =>
  query.not('change_type', 'in', `(${Object.keys(NOT_REPORTED).join(',')})`).neq('tier', 'archived')

/**
 * Reads each kind of change with its own limit, so that a day with many rank moves can't push the new agents out.
 * `query(select)` starts the read of changes_today_v1. Rank moves come biggest first, everything else newest first.
 * `cut` names the kinds that have more rows than we return.
 */
export async function changesByType(query, types, { since, limit }) {
  const rows = {}
  const cut = []
  await Promise.all(types.filter((type) => !(type in NOT_REPORTED)).map(async (type) => {
    let read = reportedOnly(query()).eq('change_type', type)
    if (since) read = read.gte('happened_at', since)
    if (type === 'rank_up' || type === 'rank_down') read = read.order('detail->delta', { ascending: type === 'rank_down' })
    const { data, error } = await read.order('happened_at', { ascending: false }).limit(limit + 1)
    if (error) throw error
    if (data.length > limit) cut.push(type)
    rows[type] = data.slice(0, limit)
  }))
  return { rows, cut: types.filter((type) => cut.includes(type)) }
}
