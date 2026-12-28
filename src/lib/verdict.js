/**
 * verdict.js: the one rule for proceed / caution / reject.
 *
 * Every page and endpoint that gives a verdict must take it from here. Inputs:
 *   tier           agents.tier (evidence rule: scoringRules.js). 'archived' = an entry that we stopped updating, mostly
 *                  a duplicate. That is about our list, not about the project, so look for its current entry first
 *                  (currentEntry() in agent-address.js).
 *   alive          activityOf(agent).active: true, false, or null for unknown
 *   verified       owner has proven control. Reported, never required.
 *   walletBinding  'match' | 'mismatch' | null (no data), see walletBindingOf()
 *   repoArchived   its makers archived the code repository: true, false, or null for unknown
 *   steadyAndUsed  steady upkeep for a year and used by others, null for unknown. The other way to have enough
 *                  evidence, because the evidence rule asks for a package and many good projects have none
 *   seriousProblem the newest version of its package has a critical or high known security problem, null for unknown
 *   malicious      OSV lists the newest version of its package as malicious, null for unknown
 *                  The last four come from findingsOf() in evidence.js
 *
 * Missing evidence and silence are caution, never reject: a finished tool can be quiet
 * for a month and still work. An archived repository is caution as well, because a project can
 * move or go on as a hosted service. Reject is kept for a proven problem: so far only a
 * newest package version that the public OSV database lists as malicious.
 * Until 28 December 2026 it was given for entries we had archived ourselves, which was wrong. We don't test agents, so no verdict says "can do the job".
 */

export const VERDICT_RULE = {
  proceed: 'Proceed: enough evidence, a public activity signal in the last 30 days, and none of the problems listed under caution. Enough evidence means the evidence level, or steady upkeep: code changes in at least 6 of the last 12 months, a repository that is at least half a year old, and at least 100 GitHub stars or 1,000 package downloads a week. Stars can be bought, so they never count alone. Upkeep doesn’t count when several entries share one repository.',
  caution: 'Caution: evidence is missing, there was no activity in the last 30 days, activity is unknown, its makers have archived the code repository, the newest version of its package has a critical or high known security problem, the payment address does not match, or we no longer update the entry.',
  reject: 'Reject: kept for a proven problem. So far that is one thing only: the public OSV database lists the newest version of its package as malicious.',
  limits: 'No verdict means that we tested the agent. We don’t run test jobs, and we say when the owner is not confirmed. We can only look up known security problems when we know which package belongs to the agent. Otherwise the answer says that we have not checked.',
}

const enough = ({ tier, steadyAndUsed }) => tier === 'evidence_ranked' || (steadyAndUsed === true && tier !== 'archived')

export function decide({ tier, alive, walletBinding = null, repoArchived = null, steadyAndUsed = null, seriousProblem = null, malicious = null }) {
  if (malicious === true) return 'reject'
  // A separate treasury address can be legitimate, but the payer should know before funds move.
  return enough({ tier, steadyAndUsed }) && alive === true && walletBinding !== 'mismatch' && repoArchived !== true && seriousProblem !== true ? 'proceed' : 'caution'
}

/** Machine-readable codes, so callers can branch without parsing prose. */
export function reasonCodes({ tier, verified, alive, walletBinding = null, repoArchived = null, steadyAndUsed = null, seriousProblem = null, malicious = null }) {
  const codes = []
  if (tier === 'archived') codes.push('entry_not_updated')
  if (repoArchived === true) codes.push('repository_archived')
  if (malicious === true) codes.push('malicious_package')
  if (seriousProblem === true) codes.push('known_security_problem')
  if (alive === false) codes.push('not_alive')
  if (alive === null) codes.push('activity_unknown')
  if (!verified) codes.push('unverified')
  if (!enough({ tier, steadyAndUsed }) && tier !== 'archived') codes.push('awaiting_evidence')
  if (walletBinding === 'mismatch') codes.push('wallet_address_mismatch')
  return codes
}

export function decisionReason({ decision, tier, verified, alive, walletBinding = null, repoArchived = null, steadyAndUsed = null, seriousProblem = null, malicious = null }) {
  if (decision === 'proceed') {
    return [
      'It has enough measured public evidence and was active in the last 30 days. We have not tested whether it can do the job.',
      seriousProblem === null && 'We have not checked it for known security problems.',
      verified ? 'The owner has proven control of the profile.' : 'Its owner has not confirmed the profile with us.',
      walletBinding === 'match'
        ? 'Its advertised payment address matches its on-chain registration.'
        : 'Before a large payment, confirm the address through its official channels.',
    ].filter(Boolean).join(' ')
  }
  const parts = []
  if (malicious === true) parts.push('the public OSV database lists the newest version of its package as malicious')
  if (tier === 'archived') parts.push('this is an old entry that we no longer update, which says nothing about the project itself')
  if (walletBinding === 'mismatch') parts.push('its advertised payment address differs from the owner registered on-chain, so confirm the address before you pay')
  if (repoArchived === true) parts.push('its makers have archived its code repository, so expect no updates or security fixes there')
  if (seriousProblem === true) parts.push('the public OSV database lists a serious known security problem in the newest version of its package')
  if (alive === null) parts.push('we hold no current activity signal for it, so we cannot say whether it is active')
  if (alive === false) parts.push('it showed no public activity in the last 30 days')
  if (!enough({ tier, steadyAndUsed }) && tier !== 'archived') parts.push('we do not yet hold enough kinds of measured evidence for a proceed')
  if (!verified) parts.push('its owner has not confirmed the profile with us')
  return `${decision === 'reject' ? 'Do not use it' : 'Use caution'}: ${parts.join('; ')}.`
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
