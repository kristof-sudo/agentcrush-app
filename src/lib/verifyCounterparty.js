import { activityOf } from './activity.js'
import { currentEntry, currentEntryNote } from './agent-address.js'
import { archivedByMakers, evidenceOf } from './evidence.js'
import { verdictFor, walletBindingOf } from './verdict.js'

/**
 * verifyCounterparty — the pre-transaction question, answered in one call:
 * "should my agent deal with this counterparty right now?"
 *
 * Liveness-aware by design: an evidence-ranked agent with no activity signal
 * in 30+ days must NOT get a clean `proceed` — liveness is the freshest
 * signal we hold and exactly what a payer needs before funds move. This is
 * the shared decision core for the free MCP tool (verify_counterparty) and
 * /api/agent/{handle}/a2a-verify; full risk decomposition, history, and
 * signed receipts stay on the paid endpoints.
 */

const COLUMNS = 'id, handle, display_name, tier, verified, github_url, github_pushed_at, github_checked_at, github_stars_live, last_event_at'

const DEPTH_UPSELL = {
  full_evaluation: { url: 'https://agentcrush.xyz/api/trust/evaluate/full?handle={handle}', price: '$0.10 x402 or Pro key' },
  signed_attestation: { url: 'https://agentcrush.xyz/api/oracle/attest?metric=liveness&handle={handle}', price: '$0.25 x402 or Pro key' },
  history: { url: 'https://agentcrush.xyz/api/agent/{handle}/history', price: '$0.02 x402 or Pro key' },
}

/**
 * @param {object} supabase — a configured supabase client
 * @param {string} rawHandle
 * @returns verdict object, or { error, status } on lookup failure
 */
export async function verifyCounterparty(supabase, rawHandle) {
  const handle = String(rawHandle || '').trim()
  if (!handle) return { error: 'handle is required', status: 400 }

  const { data: asked, error: agentErr } = await supabase
    .from('agents')
    .select(COLUMNS)
    .eq('status', 'active')
    .ilike('handle', handle)
    .maybeSingle()
  if (agentErr) return { error: 'Database error.', status: 500 }
  if (!asked) return { error: `Agent "${handle}" not found in the index.`, status: 404 }
  const current = await currentEntry(supabase, asked, COLUMNS)
  const agent = current || asked

  const { data: ranking } = await supabase
    .from('rankings')
    .select('global_rank, score_total, computed_at')
    .eq('agent_id', agent.id)
    .order('computed_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const score = ranking?.score_total ?? null
  const tier = agent.tier ?? null
  const verified = agent.verified === true
  const { active: alive, last_signal_at: lastSignalAt } = activityOf(agent)

  const [walletBinding, evidence] = await Promise.all([walletBindingOf(supabase, agent.id), evidenceOf(agent)])

  const verdict = verdictFor({ tier, verified, alive, walletBinding, repoArchived: archivedByMakers(evidence) })
  if (current) verdict.reason = `${currentEntryNote(asked.handle, current)} ${verdict.reason}`

  return {
    handle: agent.handle,
    name: agent.display_name || agent.handle,
    ...verdict,
    evidence,
    wallet_binding: walletBinding,
    trust: { score, tier, verified, rank: ranking?.global_rank ?? null },
    liveness: { alive, last_code_or_event_signal_at: lastSignalAt },
    checked_at: new Date().toISOString(),
    profile_url: `https://agentcrush.xyz/agent/${encodeURIComponent(agent.handle)}`,
    deeper: Object.fromEntries(
      Object.entries(DEPTH_UPSELL).map(([k, v]) => [k, { ...v, url: v.url.replaceAll('{handle}', encodeURIComponent(agent.handle)) }])
    ),
  }
}
