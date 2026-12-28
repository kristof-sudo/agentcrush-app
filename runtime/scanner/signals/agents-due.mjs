/** Which agents a measuring job reads next. Every agent gets the same turn: no picks, no favourites, no first page only. */

/** Every row of a query. The database API returns at most 1,000 at a time, so `page(from, to)` needs a fixed order. */
export async function allRows(page) {
  const rows = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

export function agentsWithRepository(supabase, fields) {
  return allRows((from, to) => supabase
    .from('agents')
    .select(fields)
    .eq('status', 'active')
    .not('github_full_name', 'is', null)
    .order('id')
    .range(from, to));
}

/** Longest waiting first. A reading of another repository than the agent's current one counts as none. */
export function longestWaiting(agents, readings, limit) {
  const readAt = new Map(readings
    .map((r) => [`${r.agent_id} ${r.github_full_name?.toLowerCase()}`, r.observed_at]));
  const waitingSince = (a) => readAt.get(`${a.id} ${a.github_full_name.toLowerCase()}`) ?? '';
  return [...agents]
    .sort((a, b) => waitingSince(a).localeCompare(waitingSince(b)) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** For a job that stores only hits: a fixed round through the whole list, one part a week. */
export function weeklyPart(agents, limit, now = new Date()) {
  const parts = Math.max(1, Math.ceil(agents.length / limit));
  const week = Math.floor(now.getTime() / (7 * 86_400_000));
  return agents.filter((_, i) => i % parts === week % parts);
}
