/**
 * Shared index stats — single source of truth for headline numbers.
 *
 * getIndexStats(): live counts from Supabase, for server components. Cached per-request
 * via React cache(); pages should set `revalidate` for ISR.
 *
 * Don't publish the number of agents we track. Show a share or nothing.
 */

import { cache } from 'react'
import { createClient } from './supabase-client.js'

// Used when Supabase is unreachable (build without env, outage).
// Ghost Index shares of 1 January 2027 (v2.0). The other numbers are from 2 November 2026.
const FALLBACK = {
  indexed: 1457,
  evidenceRanked: 245,
  baseTier: 1212,
  ghostPct: 38.1,
  ghostUnknownPct: 18,
}

function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return null
  return createClient(url, key)
}

export const getIndexStats = cache(async function getIndexStats() {
  const s = { ...FALLBACK }
  const sb = supabase()
  if (!sb) return s
  try {
    // Evidence-ranked = agents.tier count, NOT the sum of the 4 per-category
    // score views: an agent evidence-ready in two categories appears in two
    // views, and that sum (179 vs the true 135 on 2026-07-01) is what put an
    // inflated count on /agent-economy. The tier count matches the Ghost
    // Index daily snapshot — one number everywhere.
    const [{ count: indexed }, { count: er }] = await Promise.all([
      sb.from('agents').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      sb.from('agents').select('id', { count: 'exact', head: true }).eq('status', 'active').eq('tier', 'evidence_ranked'),
    ])
    if (indexed) s.indexed = indexed
    if (er) s.evidenceRanked = er
    s.baseTier = s.indexed - s.evidenceRanked

    const { data: ghost } = await sb
      .from('ghost_index_daily')
      .select('liveness_score, methodology_version, unknown_pct')
      .order('snapshot_date', { ascending: false })
      .limit(1)
      .single()
    if (ghost?.unknown_pct != null && ghost.methodology_version !== 'v1.0') {
      s.ghostPct = Number(ghost.liveness_score)
      s.ghostUnknownPct = Number(ghost.unknown_pct)
    }
  } catch {
    // fall through with whatever resolved; FALLBACK covers the rest
  }
  return s
})

export function fmt(n) {
  return typeof n === 'number' ? n.toLocaleString('en-US') : n
}
