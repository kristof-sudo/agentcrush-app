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
