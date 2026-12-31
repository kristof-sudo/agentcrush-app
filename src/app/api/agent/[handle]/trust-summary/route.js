import { currentEntry, currentEntryNote } from '@/lib/agent-address'
import { createClient } from '@/lib/supabase-client'
import { NextResponse } from 'next/server'
import { paid, paidPreflight } from '@/lib/x402Gate'

export const runtime = 'nodejs'

function ok(data) {
  return NextResponse.json(data, {
    status: 200,
    headers: { 'Cache-Control': 'public, max-age=300' },
  })
}

function err(message, status) {
  return NextResponse.json({ error: message }, { status })
}

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return null
  return createClient(url, key)
}

const COLUMNS = 'id, handle, display_name, archetype, claim_status, verified, weekly_delta, tier, github_url'

async function handler(_req, context) {
  const { handle } = await context.params

  if (!handle || typeof handle !== 'string' || handle.trim() === '') {
    return err('Missing agent handle.', 400)
  }

  const supabase = getSupabase()
  if (!supabase) return err('Server is missing Supabase configuration.', 500)

  const { data: asked, error: agentErr } = await supabase
    .from('agents')
    .select(COLUMNS)
    .ilike('handle', handle.trim())
    .maybeSingle()

  if (agentErr) {
    console.error('[trust-summary] agent lookup error:', agentErr)
    return err('Database error.', 500)
  }
  if (!asked) {
    return err('Agent not found.', 404)
  }

  // An old duplicate says nothing about the project, so the current entry answers.
  const current = await currentEntry(supabase, asked, COLUMNS)
  const agent = current || asked

  const { data: ranking, error: rankErr } = await supabase
    .from('rankings')
    .select('global_rank, score_total, computed_at')
    .eq('agent_id', agent.id)
    .order('computed_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (rankErr) {
    console.error('[trust-summary] rankings lookup error:', rankErr)
    // Non-fatal — return agent data with null rank
  }

  const scoreTotal = ranking?.score_total ?? null

  let erc8004 = { registered: false, chain_id: null, chain_name: null, token_id: null, x402_supported: null, match_confidence: null, source: null }
  try {
    const svcUrl  = process.env.NEXT_PUBLIC_SUPABASE_URL
    const svcKey  = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (svcUrl && svcKey) {
      const svcDb = createClient(svcUrl, svcKey)
      const { data: erc8004Row } = await svcDb
        .from('agent_erc8004_registrations')
        .select('chain_id, chain_name, token_id, x402_supported, match_confidence, source')
        .eq('agent_id', agent.id)
        .order('match_confidence', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (erc8004Row) {
        erc8004 = {
          registered:       true,
          chain_id:         erc8004Row.chain_id,
          chain_name:       erc8004Row.chain_name ?? null,
          token_id:         erc8004Row.token_id,
          x402_supported:   erc8004Row.x402_supported ?? null,
          match_confidence: erc8004Row.match_confidence ?? null,
          source:           erc8004Row.source ?? '8004scan',
        }
      }
    }
  } catch {
    // table not accessible — erc8004 defaults to registered: false
  }

  return ok({
    ...(current ? { note: currentEntryNote(asked.handle, current) } : {}),
    handle:       agent.handle,
    name:         agent.display_name,
    rank:         ranking?.global_rank ?? null,
    score: {
      total:        scoreTotal,
      weekly_delta: agent.weekly_delta ?? 0,
    },
    archetype:    agent.archetype    ?? null,
    claim_status: agent.claim_status ?? null,
    verified:     agent.verified === true,
    tier:         agent.tier         ?? null,
    erc8004,
    last_updated: ranking?.computed_at ?? null,
    source:       `https://agentcrush.xyz/agent/${agent.handle}`,
  })
}

export const GET = paid(handler)
export const OPTIONS = paidPreflight
