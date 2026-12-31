/**
 * GET /api/agent/[handle]/llm-summary
 *
 * Free flat JSON for retrieval-LLM clients. Returns a single agent's full
 * scoring breakdown across all categories the agent qualifies for + identity
 * signals + source URLs + limitations.
 *
 * No auth, no payment. Cached 2 min.
 */

import { categoryRank } from '@/lib/scoringRules'
import { currentEntry, currentEntryNote } from '@/lib/agent-address'
import { createClient } from '@/lib/supabase-client'
import { apiOk, apiError, apiBadRequest, apiNotFound, corsPreflight } from '@/lib/api-response'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('Supabase not configured')
  return createClient(url, key)
}

const CATEGORY_VIEW = {
  model_family: 'agent_score_model_family_v1',
  tokenized:    'agent_score_tokenized_v1',
  service:      'agent_score_service_v1',
}

const METHODOLOGY_VERSION = {
  model_family: 'v1.4-with-deployment',
  tokenized:    'v1.1-tokenized-tvl',
  service:      'v1.1-service-forks',
  developer:    'v2.d-measured-only',
}

function sanitizeHandle(raw) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
}

async function fuzzySuggest(supabase, q, limit = 5) {
  if (!q || q.length < 2) return []
  const safe = String(q).replace(/[%_'"\\]/g, '').slice(0, 100)
  const { data } = await supabase
    .from('agents')
    .select('handle, display_name')
    .or(`handle.ilike.%${safe}%,display_name.ilike.%${safe}%`)
    .neq('tier', 'archived') // old copies, see currentEntry() in agent-address.js
    .limit(limit)
  return (data || []).map(r => ({ handle: r.handle, name: r.display_name || r.handle }))
}

const COLUMNS = 'id, handle, display_name, tier, archetype, bio, tagline, primary_category, secondary_categories, ecosystem_layer, verified, identity_status, hf_author, lmarena_model_keys, semantic_scholar_paper_ids, virtuals_id, agentverse_id, github_full_name, github_url, website_url'

export async function OPTIONS() { return corsPreflight() }

export async function GET(req, { params }) {
  const raw = (await params).handle
  const handle = sanitizeHandle(raw)
  const endpointUrl = `https://agentcrush.xyz/api/agent/${encodeURIComponent(handle || raw || '')}/llm-summary`

  if (!handle) {
    return apiBadRequest({
      message: 'Handle parameter is required and must be alphanumeric / hyphen / underscore.',
      hint: 'Pass a valid handle in the URL path.',
      suggest: { example_request: 'https://agentcrush.xyz/api/agent/qwen/llm-summary', docs_url: 'https://agentcrush.xyz/developers' },
      sourceUrl: 'https://agentcrush.xyz/explore',
      endpointUrl,
    })
  }

  try {
    const supabase = db()
    const { data: asked } = await supabase
      .from('agents')
      .select(COLUMNS)
      .ilike('handle', handle)
      .maybeSingle()

    if (!asked) {
      const suggestions = await fuzzySuggest(supabase, handle)
      return apiNotFound({
        resource: 'Agent',
        requested: handle,
        validValues: suggestions.map(s => s.handle),
        exampleRequest: suggestions[0]
          ? `https://agentcrush.xyz/api/agent/${encodeURIComponent(suggestions[0].handle)}/llm-summary`
          : 'https://agentcrush.xyz/api/agent/qwen/llm-summary',
        docsUrl: 'https://agentcrush.xyz/api/agent-economy/llm-summary',
        sourceUrl: 'https://agentcrush.xyz/explore',
        endpointUrl,
      })
    }

    // An old duplicate says nothing about the project, so the current entry answers.
    const current = await currentEntry(supabase, asked, COLUMNS)
    const agent = current || asked
    const note = current ? currentEntryNote(asked.handle, current) : null

    // Collect category scores
    const categoriesToCheck = new Set([agent.primary_category, ...(agent.secondary_categories || [])])
    const categoryScores = {}

    for (const cat of categoriesToCheck) {
      if (cat === 'developer') continue
      const view = CATEGORY_VIEW[cat]
      if (!view) continue
      const { data } = await supabase.from(view).select('*').eq('agent_id', agent.id).maybeSingle()
      if (data) categoryScores[cat] = {
        methodology_version: METHODOLOGY_VERSION[cat],
        composite_score: data.model_family_score ?? data.tokenized_score ?? data.service_score ?? null,
        rank: categoryRank(data, `rank_in_${cat}`),
        signals_available: data.signals_available_count ?? null,
        evidence_ready: data.evidence_ready_for_public_rank ?? false,
        sub_scores: {
          ...(data.hf_score          !== undefined ? { hf_score: data.hf_score } : {}),
          ...(data.lmarena_score     !== undefined ? { lmarena_score: data.lmarena_score } : {}),
          ...(data.derivatives_score !== undefined ? { derivatives_score: data.derivatives_score } : {}),
          ...(data.citations_score   !== undefined ? { citations_score: data.citations_score } : {}),
          ...(data.deployment_score  !== undefined ? { deployment_score: data.deployment_score } : {}),
          ...(data.market_cap_score  !== undefined ? { market_cap_score: data.market_cap_score } : {}),
          ...(data.liquidity_volume_score !== undefined ? { liquidity_volume_score: data.liquidity_volume_score } : {}),
          ...(data.holders_basket_score !== undefined ? { holders_basket_score: data.holders_basket_score } : {}),
          ...(data.price_momentum_score !== undefined ? { price_momentum_score: data.price_momentum_score } : {}),
          ...(data.tvl_score         !== undefined ? { tvl_score: data.tvl_score } : {}),
          ...(data.adoption_score    !== undefined ? { adoption_score: data.adoption_score } : {}),
          ...(data.source_quality_score !== undefined ? { source_quality_score: data.source_quality_score } : {}),
          ...(data.activity_score    !== undefined ? { activity_score: data.activity_score } : {}),
          ...(data.protocol_breadth_score !== undefined ? { protocol_breadth_score: data.protocol_breadth_score } : {}),
          ...(data.forks_score       !== undefined ? { forks_score: data.forks_score } : {}),
          ...(data.social_score      !== undefined ? { social_score: data.social_score } : {}),
        },
      }
    }

    if (categoriesToCheck.has('developer')) {
      const { data } = await supabase
        .from('agent_score_v2_top50_public_candidate')
        .select('rank_v2_c_public, score_v2_c_public_candidate, active_weight_total, coverage_tier, github_score, package_usage_score, dependency_score, ecosystem_score, docs_quality_score, hn_score, trust_score, evidence_ready_for_public_rank')
        .eq('handle', agent.handle)
        .maybeSingle()
      if (data) categoryScores.developer = {
        methodology_version: METHODOLOGY_VERSION.developer,
        composite_score: data.score_v2_c_public_candidate ?? null,
        rank: categoryRank(data, 'rank_v2_c_public'),
        active_weight_total: data.active_weight_total ?? null,
        coverage_tier: data.coverage_tier ?? null,
        evidence_ready: data.evidence_ready_for_public_rank ?? false,
        sub_scores: {
          github_score: data.github_score,
          package_usage_score: data.package_usage_score,
          dependency_score: data.dependency_score,
          ecosystem_score: data.ecosystem_score,
          docs_quality_score: data.docs_quality_score,
          hn_score: data.hn_score,
          trust_score: data.trust_score,
        },
      }
    }

    const { data: overall } = await supabase
      .from('rankings').select('global_rank, score_total').eq('agent_id', agent.id).lt('global_rank', 90000).maybeSingle()

    return apiOk({
      type: 'agent_llm_summary',
      ...(note ? { note } : {}),
      handle: agent.handle,
      name: agent.display_name || agent.handle,
      url: `https://agentcrush.xyz/agent/${encodeURIComponent(agent.handle)}`,
      primary_category: agent.primary_category,
      secondary_categories: agent.secondary_categories || [],
      summary: agent.bio || agent.tagline || `${agent.display_name || agent.handle} is indexed by AgentCrush.`,
      tier: agent.tier,
      archetype: agent.archetype,
      ecosystem_layer: agent.ecosystem_layer,
      verified: agent.verified === true,
      erc8004_registered: agent.identity_status === 'verified',
      identity: {
        hf_author: agent.hf_author || null,
        lmarena_model_keys: agent.lmarena_model_keys || [],
        semantic_scholar_paper_ids: agent.semantic_scholar_paper_ids || [],
        virtuals_id: agent.virtuals_id || null,
        agentverse_id: agent.agentverse_id || null,
        github_full_name: agent.github_full_name || null,
        github_url: agent.github_url || null,
        website_url: agent.website_url || null,
      },
      overall: {
        rank: overall?.global_rank ?? null,
        score: overall?.score_total ?? null,
        note: 'The rank shown on the profile page. null means not ranked: we measure neither GitHub stars nor code activity for it.',
      },
      scores_by_category: categoryScores,
      scores_by_category_note: 'rank is the position inside that category. null means not ranked there: not enough evidence yet.',
      limitations: [
        'AgentCrush tracks public evidence only.',
        'Signal coverage varies per agent — missing signals do not prove absence of capability.',
        'Methodology versions evolve. Scores are valid for the methodology version shown.',
        'Composite scores across different categories are not directly comparable.',
      ],
      methodology_url: 'https://agentcrush.xyz/methodology',
      last_updated: new Date().toISOString(),
      source_urls: [
        `https://agentcrush.xyz/agent/${encodeURIComponent(agent.handle)}`,
        'https://agentcrush.xyz/methodology',
      ],
    }, {
      sourceUrl: `https://agentcrush.xyz/agent/${encodeURIComponent(agent.handle)}`,
      methodologyUrl: 'https://agentcrush.xyz/methodology',
      endpointUrl,
    })

  } catch (e) {
    return apiError({
      status: 503,
      code: 'temporary_unavailable',
      message: 'Agent summary temporarily unavailable.',
      hint: 'Data refresh in progress; retry after 30 seconds.',
      suggest: { docs_url: `https://agentcrush.xyz/agent/${encodeURIComponent(handle)}`, example_request: endpointUrl },
      sourceUrl: `https://agentcrush.xyz/agent/${encodeURIComponent(handle)}`,
      endpointUrl,
    })
  }
}
