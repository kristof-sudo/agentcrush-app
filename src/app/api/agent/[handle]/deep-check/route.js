/**
 * GET /api/agent/:handle/deep-check
 *
 * The paid background check: everything an agent needs before it hires or pays
 * another agent, in one call.
 *   - verdict (proceed / caution / reject) + risk flags + raw signals (full trust evaluation)
 *   - daily record for the last 90 days: active days, rank range, score trend
 *   - on-chain proof: the latest day anchored on Base and whether this agent is in it
 *
 * Payment: $0.02 per call via x402 (gated in src/lib/x402Gate.js). Price approved by Kris 2026-12-11.
 * The free basic verdict stays at /api/trust/evaluate.
 */
import { VERDICT_RULE } from '@/lib/verdict'
import { createClient } from '@supabase/supabase-js'
import { evaluateTrust, TRUST_EVAL_CORS as CORS } from '@/lib/trustEval'
import { latestAnchor, agentInSnapshot } from '@/lib/anchorProof'
import { recordedActivity, summarizeActivity, REBUILT_ACTIVITY_NOTE } from '@/lib/activity'
import { paid, paidPreflight } from '@/lib/x402Gate'
import { comparableRows, RULE_CHANGE_NOTE } from '@/lib/scoringRules'

export const runtime = 'nodejs'
const DAYS = 90

function service() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { global: { fetch: (url, opts = {}) => fetch(url, { ...opts, cache: 'no-store' }) } }
  )
}

async function handler(_req, context) {
  const { handle } = await context.params
  if (!handle || !handle.trim()) {
    return Response.json({ error: 'Missing agent handle.' }, { status: 400, headers: CORS })
  }

  const evalRes = await evaluateTrust({ handle: handle.trim(), depth: 'full' })
  if (evalRes.status !== 200) {
    return Response.json(evalRes.body, { status: evalRes.status, headers: CORS })
  }

  const db = service()
  const { data: agent } = await db.from('agents').select('id, handle').eq('status', 'active').ilike('handle', handle.trim()).maybeSingle()

  let record = null
  let proof = null
  if (agent) {
    const since = new Date(Date.now() - DAYS * 86400e3).toISOString().slice(0, 10)
    const { data: rows } = await db
      .from('agent_snapshots')
      .select('snapshot_date, rank, score, is_alive, activity_rule, activity_rebuilt')
      .eq('agent_id', agent.id)
      .gt('snapshot_date', since)
      .order('snapshot_date', { ascending: true })
    const days = (rows || []).map(r => ({ date: r.snapshot_date, rank: r.rank, score: r.score, active: recordedActivity(r) }))
    const scored = comparableRows(days, 'date')
    const ranks = scored.map(d => d.rank).filter(r => r != null)
    const first = scored[0], last = scored[scored.length - 1]
    let trend = 'flat'
    if (first?.score > 0 && last?.score != null) {
      if (last.score > first.score * 1.05) trend = 'rising'
      else if (last.score < first.score * 0.95) trend = 'falling'
    }
    const { observed: observedDays, active: activeDays, rebuilt } = summarizeActivity(rows)
    record = {
      window_days: DAYS,
      days_recorded: days.length,
      activity_days_observed: observedDays,
      active_days: activeDays,
      ...(rebuilt ? { activity_note: REBUILT_ACTIVITY_NOTE } : {}),
      best_rank: ranks.length ? Math.min(...ranks) : null,
      worst_rank: ranks.length ? Math.max(...ranks) : null,
      score_trend: trend,
      ...(scored.length < days.length ? { rank_note: RULE_CHANGE_NOTE } : {}),
      daily: days,
    }

    const anchor = await latestAnchor(db)
    if (anchor) {
      proof = {
        anchored_day: anchor.snapshot_date,
        agent_included: await agentInSnapshot(db, agent.id, anchor.snapshot_date),
        merkle_root: anchor.merkle_root,
        chain: anchor.chain || 'base',
        tx_hash: anchor.tx_hash,
        tx_url: anchor.tx_hash ? `https://basescan.org/tx/${anchor.tx_hash}` : null,
        verify_url: `https://agentcrush.xyz/api/verify/agent/${agent.handle}`,
      }
    }
  }

  return Response.json(
    {
      product: 'AgentCrush deep check',
      ...evalRes.body,
      verdict_rule: VERDICT_RULE,
      record,
      proof,
      methodology: 'https://agentcrush.xyz/methodology',
    },
    { status: 200, headers: { ...CORS, 'Cache-Control': 'no-store' } }
  )
}

export const GET = paid(handler)
export const OPTIONS = paidPreflight
