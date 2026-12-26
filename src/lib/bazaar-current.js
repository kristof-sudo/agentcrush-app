/**
 * bazaar_resources keeps offers that have left Coinbase's list, because removals are confirmed slowly.
 * Anything that counts or quotes offers has to ask only for those seen in the latest collection:
 *
 *   .from('bazaar_resources').select(…).gte('last_seen_at', await currentOffersSince(supabase))
 *
 * Two days of slack keep a collection that stopped halfway from hiding the offers it didn't reach.
 */
const SLACK_MS = 2 * 86400_000
const TTL_MS = 10 * 60_000
let cached = null

export async function currentOffersSince(supabase, now = Date.now()) {
  if (cached && now - cached.at < TTL_MS) return cached.since
  const { data, error } = await supabase
    .from('bazaar_resources')
    .select('last_seen_at')
    .order('last_seen_at', { ascending: false })
    .limit(1)
  if (error) throw new Error(`Bazaar offers: ${error.message}`)
  const newest = data?.[0]?.last_seen_at
  if (!newest) return new Date(0).toISOString()
  cached = { at: now, since: new Date(new Date(newest).getTime() - SLACK_MS).toISOString() }
  return cached.since
}
