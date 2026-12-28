/**
 * Shared trust-evaluation logic.
 *
 * Used by:
 *   - /api/trust/evaluate        (free, standard depth)
 *   - /api/trust/evaluate/full   (x402-gated $0.10, full depth with raw signals)
 */

import { createClient } from './supabase-client.js'
import { activityOf } from './activity.js'
import { currentEntry, currentEntryNote } from './agent-address.js'
import { archivedByMakers, evidenceOf } from './evidence.js'
import { verdictFor, walletBindingOf } from './verdict.js'

export const TRUST_EVAL_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Payment, X-API-Key',
}

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

const EVAL_COLUMNS = `
  id, handle, display_name, bio, primary_category, tier,
  github_pushed_at, github_checked_at, github_stars_live, last_event_at, claim_status, verified,
  identity_type, payment_rails_supported, website_url, github_url,
  x_handle, weekly_delta
`

export async function evaluateTrust({ handle, depth = 'standard' }) {
  const supabase = db()

  const agentQuery = () => supabase
    .from('agents')
    .select(EVAL_COLUMNS)
    .eq('status', 'active')

  // Exact match first, then ignore case ("CrewAI" finds "crewai").
  let { data: agent } = await agentQuery().eq('handle', handle).maybeSingle()
  if (!agent) {
    const literal = handle.replace(/[\\%_]/g, '\\$&')
    ;({ data: agent } = await agentQuery().ilike('handle', literal).maybeSingle())
  }

  if (!agent) {
    return {
      status: 404,
      body: { error: `Agent '${handle}' not found in AgentCrush index.`, indexed: false },
    }
  }

  const asked = agent.handle
  const current = await currentEntry(supabase, agent, EVAL_COLUMNS)
  if (current) agent = current

  const { data: snap } = await supabase
    .from('agent_snapshots')
    .select('score, rank, github_stars, github_forks, follower_count, snapshot_date')
    .eq('agent_id', agent.id)
    .order('snapshot_date', { ascending: false })
    .limit(1)
    .maybeSingle()

  // Check for ERC-8004 registration (service-role key required — RLS blocks anon on this table)
  let hasErc8004 = false
  try {
    const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (svcKey) {
      const svcDb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, svcKey)
      const { data: erc8004Row } = await svcDb
        .from('agent_erc8004_registrations')
        .select('agent_id')
        .eq('agent_id', agent.id)
        .limit(1)
        .maybeSingle()
      hasErc8004 = !!erc8004Row
    }
  } catch {
    // table not accessible — treat as no ERC-8004 registration
  }

  const activity = activityOf(agent)

  // Confidence tier (mirrors scoring view logic)
  const signalsPresent = [
    snap?.github_stars > 0,
    snap?.follower_count > 0,
    agent.claim_status === 'claimed',
    agent.payment_rails_supported?.length > 0,
    agent.verified === true,
    activity.last_signal_at !== null,
  ].filter(Boolean).length
  const signalsTotal = 6

  const confidenceTier =
    signalsPresent / signalsTotal >= 0.95 ? 'high'        :
    signalsPresent / signalsTotal >= 0.75 ? 'medium'      :
    signalsPresent / signalsTotal >= 0.55 ? 'low'         :
                                            'provisional'

  // Risk flags = evidence that the agent may not do the job (dormant, too little data).
  // Profile status (unclaimed / unverified) and the ERC-8004 population disclaimer are
  // informational notes: they say nothing about the agent's behaviour, and counting them
  // as risks marked nearly every agent 'avoid' (fixed 2026-12-11).
  const riskFlags = []
  const notes = []
  if (activity.active === false) riskFlags.push({ flag: 'dormancy_risk', detail: `No activity signal in 30+ days (last seen ${activity.last_signal_at.slice(0, 10)})` })
  if (activity.active === null) riskFlags.push({ flag: 'activity_unknown', detail: 'We hold no current dated activity signal for this agent, so we cannot say whether it is active' })
  if (agent.tier === 'indexed' && signalsPresent < 2) riskFlags.push({ flag: 'thin_evidence', detail: 'Fewer than 2 signals present — score may not reflect reality' })
  if (agent.claim_status !== 'claimed') notes.push({ flag: 'unclaimed', detail: 'Agent profile not claimed by owner' })
  if (!agent.verified) notes.push({ flag: 'unverified', detail: 'Identity not independently verified' })
  // ERC-8004 registry counts (e.g. "325K agents registered") are self-reported by protocol
  // operators — AgentCrush has not independently audited the on-chain registry size.
  if (hasErc8004) notes.push({ flag: 'erc8004_count_unverified', detail: 'This agent holds an ERC-8004 identity. Note: ERC-8004 registry population counts are self-reported by protocol operators and have not been independently on-chain verified by AgentCrush. See agentcrush.xyz/methodology for scope.' })

  const [walletBinding, evidence] = await Promise.all([walletBindingOf(supabase, agent.id), evidenceOf(agent)])
  const { decision, reason: verdictReason, reason_codes } = verdictFor({
    tier: agent.tier,
    verified: agent.verified === true,
    alive: activity.active,
    walletBinding,
    repoArchived: archivedByMakers(evidence),
  })
  const reason = current ? `${currentEntryNote(asked, current)} ${verdictReason}` : verdictReason

  const result = {
    handle:              agent.handle,
    display_name:        agent.display_name,
    indexed:             true,
    verdict:             decision,
    reason,
    reason_codes,
    confidence_tier:     confidenceTier,
    liveness:            activity.active === null ? 'unknown' : activity.active ? 'alive' : 'ghost',
    last_activity:       activity.last_signal_at,
    risk_flags:          riskFlags,
    notes,
    claim_status:        agent.claim_status,
    verified:            agent.verified ?? false,
    tier:                agent.tier,
    category:            agent.primary_category,
    payment_rails:       agent.payment_rails_supported ?? [],
    signals_present:     signalsPresent,
    signals_total:       signalsTotal,
    score:               snap?.score ?? null,
    rank:                snap?.rank ?? null,
    evaluated_at:        new Date().toISOString(),
    methodology_version: 'v1.0',
    methodology_url:     'https://agentcrush.xyz/methodology',
    profile_url:         `https://agentcrush.xyz/agent/${agent.handle}`,
  }

  if (depth === 'full') {
    result.raw_signals = {
      github_stars:    snap?.github_stars ?? 0,
      github_forks:    snap?.github_forks ?? 0,
      follower_count:  snap?.follower_count ?? 0,
      weekly_delta:    agent.weekly_delta,
      last_snapshot:   snap?.snapshot_date ?? null,
    }
  }

  return { status: 200, body: result }
}
