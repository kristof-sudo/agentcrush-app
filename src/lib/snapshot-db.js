import { createClient } from '@supabase/supabase-js'

/**
 * Database access for the tables the public key can't see: agent_snapshots, agent_daily_snapshots,
 * snapshot_anchors and bazaar_resources.
 *
 * There the public key gets zero rows without an error, which reads as "no history". So a missing
 * server key is an error here, never a silent fallback. Everything else, `agents` above all, stays on the public
 * client: this key ignores the rules that hide rows.
 */
export function snapshotDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Daily history is not configured')
  return createClient(url, key)
}
