import { createClient } from '@/lib/supabase-client'
import { NextResponse } from 'next/server'
import { paid, paidPreflight } from '@/lib/x402Gate'
import { currentEntry, currentEntryNote } from '@/lib/agent-address'
import { readSnapshots, summarizeHistory } from '@/lib/agentHistory'

export const runtime = 'nodejs'

const DAYS = 30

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

async function handler(_req, context) {
  const { handle } = await context.params

  if (!handle || typeof handle !== 'string' || handle.trim() === '') {
    return err('Missing agent handle.', 400)
  }

  const supabase = getSupabase()
  if (!supabase) return err('Server is missing Supabase configuration.', 500)

  const { data: asked, error: agentErr } = await supabase
    .from('agents')
    .select('id, handle, display_name, tier, github_url')
    .eq('status', 'active')
    .ilike('handle', handle.trim())
    .maybeSingle()

  if (agentErr) {
    console.error('[history] agent lookup error:', agentErr)
    return err('Database error.', 500)
  }
  if (!asked) {
    return err('Agent not found.', 404)
  }
  const current = await currentEntry(supabase, asked, 'id, handle, display_name')
  const agent = current || asked

  const { data: rows, error: rowsErr } = await readSnapshots(agent.id, DAYS)
  if (rowsErr) {
    console.error('[history] snapshot lookup error:', rowsErr)
    return err('Database error fetching history.', 500)
  }

  // An error is not charged, an empty history would be.
  if (!rows?.length) return err(`No recorded days for this agent in the last ${DAYS} days.`, 404)

  const { history, summary, note: rowsNote } = summarizeHistory(rows)
  const note = [current ? currentEntryNote(asked.handle, current) : null, rowsNote].filter(Boolean).join(' ')

  return ok({
    handle: agent.handle,
    name:   agent.display_name,
    tier:   agent.tier ?? null,
    window_days: DAYS,
    history,
    summary,
    ...(note ? { note } : {}),
    source: `https://agentcrush.xyz/agent/${agent.handle}`,
  })
}

export const GET = paid(handler)
export const OPTIONS = paidPreflight
