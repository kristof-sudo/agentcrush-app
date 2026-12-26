/**
 * verdict.js: the one rule for proceed / caution / reject.
 *
 * Every page and endpoint that gives a verdict must take it from here. Inputs:
 *   tier           agents.tier (evidence rule: scoringRules.js)
 *   alive          activityOf(agent).active: true, false, or null for unknown
 *   verified       owner has proven control. Reported, never required.
 *   walletBinding  'match' | 'mismatch' | null (no data), see walletBindingOf()
 *
 * Missing evidence and silence are caution, never reject: a finished tool can be quiet
 * for a month and still work. We don't test agents, so no verdict says "can do the job".
 */

export const VERDICT_RULE = {
  proceed: 'Proceed: enough measured evidence, a public activity signal in the last 30 days, and no payment address mismatch.',
  caution: 'Caution: evidence is missing, there was no activity in the last 30 days, activity is unknown, or the payment address does not match.',
  reject: 'Reject: we have archived the agent.',
  limits: 'No verdict means that we tested the agent. We don’t run test jobs, and we say when the owner is not confirmed.',
}

export function decide({ tier, alive, walletBinding = null }) {
  if (tier === 'archived') return 'reject'
  // A separate treasury address can be legitimate, but the payer should know before funds move.
  return tier === 'evidence_ranked' && alive === true && walletBinding !== 'mismatch' ? 'proceed' : 'caution'
}

/** Machine-readable codes, so callers can branch without parsing prose. */
export function reasonCodes({ tier, verified, alive, walletBinding = null }) {
  const codes = []
  if (tier === 'archived') codes.push('archived')
  if (alive === false) codes.push('not_alive')
  if (alive === null) codes.push('activity_unknown')
  if (!verified) codes.push('unverified')
  if (tier !== 'evidence_ranked' && tier !== 'archived') codes.push('awaiting_evidence')
  if (walletBinding === 'mismatch') codes.push('wallet_address_mismatch')
  return codes
}

export function decisionReason({ decision, tier, verified, alive, walletBinding = null }) {
  if (decision === 'reject') return 'We have archived this agent. It is no longer in the public index.'
  if (decision === 'proceed') {
    return [
      'It has enough measured public evidence and was active in the last 30 days. We have not tested whether it can do the job.',
      verified ? 'The owner has proven control of the profile.' : 'We have not confirmed who is behind it.',
      walletBinding === 'match'
        ? 'Its advertised payment address matches its on-chain registration.'
        : 'Before a large payment, confirm the address through its official channels.',
    ].join(' ')
  }
  const parts = []
  if (walletBinding === 'mismatch') parts.push('its advertised payment address differs from the owner registered on-chain, so confirm the address before you pay')
  if (alive === null) parts.push('we hold no current activity signal for it, so we cannot say whether it is active')
  if (alive === false) parts.push('it showed no public activity in the last 30 days')
  if (tier !== 'evidence_ranked') parts.push('we have not measured enough evidence about it')
  if (!verified) parts.push('we have not confirmed who is behind it')
  return `Use caution: ${parts.join('; ')}.`
}

/** The whole answer in one object. */
export function verdictFor(input) {
  const decision = decide(input)
  return { decision, reason: decisionReason({ decision, ...input }), reason_codes: reasonCodes(input) }
}

/** Does the payment address the agent advertises match its on-chain registration? null = no data. */
export async function walletBindingOf(supabase, agentId) {
  try {
    const { data } = await supabase
      .from('wallet_binding_check_v1')
      .select('binding_status')
      .eq('agent_id', agentId)
      .neq('binding_status', 'no_endpoint_data')
      .limit(10)
    if (!Array.isArray(data) || data.length === 0) return null
    return data.some((b) => b.binding_status === 'mismatch') ? 'mismatch' : 'match'
  } catch {
    return null
  }
}
