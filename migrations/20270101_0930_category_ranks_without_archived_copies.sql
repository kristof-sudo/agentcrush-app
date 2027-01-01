-- 20270101_0930_category_ranks_without_archived_copies.sql
--
-- NOT APPLIED. Changes public category ranks: needs Kris's approval before it runs (Playbook/08, until 2027-01-12).
--
-- Why: archived entries (old duplicates and the copies of renamed projects, see 20261228_1100 and 20261231_0900) are
-- left out of the overall rank by recompute_blended_rankings(), but the two category views below still rank them.
-- Read live on 2027-01-01 09:10 UTC from get_category_ranking (top 50) and /agent/<handle> (308 to the kept entry):
--   service:   18 of the top 50 rows are archived copies of 3 projects (solace-agent-mesh x4, google sam/agentmesh x7,
--              pilotprotocol x7);
--   developer: 5 of the top 50 (agentscope_ai_agentscope #10, crewaiinc_crewai #18, openhands_openhands #32,
--              opendevin #39, camel_ai_camel #47).
-- Honest entries below a copy are pushed down, and one project holds several places.
--
-- What: the same formula, the same weights, the same evidence rule. Only the set of ranked rows changes: an entry with
-- tier 'archived' or status other than 'active' gets no category rank. Past days and anchors are not touched.
-- methodology_version strings are unchanged on purpose: no formula changed (dated note on /methodology instead).
--
-- Limitations: the developer rank column (rank_v2_c_public) is computed in agent_score_v2_top50_public_candidate_live,
-- whose definition is not in this repository. The check at the end fails the whole transaction if an archived entry is
-- still there after the change, so a wrong guess about that view changes nothing. Before applying, rehearse on a copy
-- and save pg_get_viewdef('agent_score_v2_top50_public_candidate_live') into this repository.
-- Columns of both views are unchanged, so CREATE OR REPLACE keeps the dependent *_with_confidence views.

BEGIN;
SET LOCAL lock_timeout = '3s';

-- 1. Service ranking (formula as in 20260516_2210_service_v11_forks_replaces_xp.sql)
CREATE OR REPLACE VIEW public.agent_score_service_v1 AS
WITH service_agents AS (
  SELECT
    id, handle, display_name, primary_category, secondary_categories,
    github_full_name, github_repo_url, agentverse_id,
    avatar_url, custom_background_url, website_url,
    socially_visible
  FROM public.agents
  WHERE (primary_category = 'service' OR 'service' = ANY(secondary_categories))
    -- archived copies keep their past days but take no place in the current ranking
    AND status = 'active' AND tier IS DISTINCT FROM 'archived'
),
joined AS (
  SELECT
    s.*,
    a.stars                AS a2a_stars,
    a.forks                AS a2a_forks,
    a.signal_strength      AS a2a_signal_strength,
    a.last_pushed_at       AS a2a_last_pushed_at,
    a.topics               AS a2a_topics,
    v.interactions_count   AS av_interactions,
    v.rating               AS av_rating,
    v.uptime_pct           AS av_uptime_pct,
    v.is_active            AS av_is_active,
    v.protocols            AS av_protocols,
    v.last_seen_at         AS av_last_seen_at
  FROM service_agents s
  LEFT JOIN public.a2a_agents a       ON a.repo_full_name = s.github_full_name
  LEFT JOIN public.agentverse_agents v ON v.agentverse_id  = s.agentverse_id
),
sub_scores AS (
  SELECT
    j.*,

    GREATEST(
      CASE WHEN a2a_stars IS NULL OR a2a_stars <= 0 THEN 0
           ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, a2a_stars::numeric)) * 18))::INTEGER
      END,
      CASE WHEN av_interactions IS NULL OR av_interactions <= 0 THEN 0
           ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, av_interactions::numeric)) * 22))::INTEGER
      END
    ) AS adoption_score_raw,

    GREATEST(
      COALESCE(a2a_signal_strength, 0),
      COALESCE(ROUND(av_rating * 20)::INTEGER, 0)
    ) AS source_quality_score_raw,

    CASE
      WHEN GREATEST(a2a_last_pushed_at, av_last_seen_at) > NOW() - INTERVAL '7 days'   THEN 100
      WHEN GREATEST(a2a_last_pushed_at, av_last_seen_at) > NOW() - INTERVAL '30 days'  THEN 80
      WHEN GREATEST(a2a_last_pushed_at, av_last_seen_at) > NOW() - INTERVAL '90 days'  THEN 60
      WHEN GREATEST(a2a_last_pushed_at, av_last_seen_at) > NOW() - INTERVAL '180 days' THEN 40
      WHEN GREATEST(a2a_last_pushed_at, av_last_seen_at) > NOW() - INTERVAL '365 days' THEN 20
      ELSE NULL::INTEGER
    END AS activity_score_raw,

    GREATEST(
      LEAST(100, COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(a2a_topics) = 'array' THEN a2a_topics ELSE '[]'::jsonb END), 0) * 25),
      LEAST(100, COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(av_protocols) = 'array' THEN av_protocols ELSE '[]'::jsonb END), 0) * 25)
    ) AS protocol_breadth_score_raw,

    -- NEW v1.1: Forks score — replaces cross-protocol placeholder
    CASE WHEN a2a_forks IS NULL OR a2a_forks <= 0 THEN NULL::INTEGER
         ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, a2a_forks::numeric)) * 22))::INTEGER
    END AS forks_score_raw,

    CASE
      WHEN socially_visible IS NULL THEN NULL::INTEGER
      WHEN socially_visible = TRUE THEN 100
      ELSE NULL::INTEGER
    END AS social_score_raw

  FROM joined j
)
SELECT
  id                                                  AS agent_id,
  handle,
  display_name,
  primary_category,
  secondary_categories,
  github_full_name,
  github_repo_url,
  agentverse_id,

  a2a_stars,
  a2a_forks,
  a2a_signal_strength,
  a2a_last_pushed_at,
  av_interactions,
  av_rating,
  av_uptime_pct,
  av_is_active,
  av_protocols,
  av_last_seen_at,

  NULLIF(adoption_score_raw, 0)         AS adoption_score,
  NULLIF(source_quality_score_raw, 0)   AS source_quality_score,
  activity_score_raw                    AS activity_score,
  NULLIF(protocol_breadth_score_raw, 0) AS protocol_breadth_score,
  forks_score_raw                       AS forks_score,
  social_score_raw                      AS social_score,

  -- Composite (weights: adoption 25, quality 20, recency 15, protocols 15, forks 15, social 10)
  ROUND(
    COALESCE(NULLIF(adoption_score_raw, 0), 0)         * 0.25 +
    COALESCE(NULLIF(source_quality_score_raw, 0), 0)   * 0.20 +
    COALESCE(activity_score_raw, 0)                    * 0.15 +
    COALESCE(NULLIF(protocol_breadth_score_raw, 0), 0) * 0.15 +
    COALESCE(forks_score_raw, 0)                       * 0.15 +
    COALESCE(social_score_raw, 0)                      * 0.10
  )::INTEGER AS service_score,

  RANK() OVER (
    ORDER BY (
      COALESCE(NULLIF(adoption_score_raw, 0), 0)         * 0.25 +
      COALESCE(NULLIF(source_quality_score_raw, 0), 0)   * 0.20 +
      COALESCE(activity_score_raw, 0)                    * 0.15 +
      COALESCE(NULLIF(protocol_breadth_score_raw, 0), 0) * 0.15 +
      COALESCE(forks_score_raw, 0)                       * 0.15 +
      COALESCE(social_score_raw, 0)                      * 0.10
    ) DESC
  )::INTEGER AS rank_in_service,

  (
    (CASE WHEN NULLIF(adoption_score_raw, 0)         IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN NULLIF(source_quality_score_raw, 0)   IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN activity_score_raw                    IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN NULLIF(protocol_breadth_score_raw, 0) IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN forks_score_raw                       IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN social_score_raw                      IS NOT NULL THEN 1 ELSE 0 END)
  )::INTEGER AS signals_available_count,

  (
    (
      (CASE WHEN NULLIF(adoption_score_raw, 0)         IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN NULLIF(source_quality_score_raw, 0)   IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN activity_score_raw                    IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN NULLIF(protocol_breadth_score_raw, 0) IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN forks_score_raw                       IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN social_score_raw                      IS NOT NULL THEN 1 ELSE 0 END)
    ) >= 3
    AND (
      (a2a_stars IS NOT NULL AND a2a_stars > 0)
      OR (av_interactions IS NOT NULL AND av_interactions > 0)
      OR (a2a_forks IS NOT NULL AND a2a_forks > 0)
    )
  ) AS evidence_ready_for_public_rank,

  'v1.1-service-forks'::TEXT AS methodology_version

FROM sub_scores;

-- 2. Developer score and evidence level (formula as in 20261227_0100_same_scoring_rules.sql, section 6)
CREATE OR REPLACE VIEW agent_score_v2_rank_comparison AS
WITH current_rankings AS (
         SELECT DISTINCT ON (rankings.agent_id) rankings.agent_id,
            rankings.score_total AS current_score,
            rankings.global_rank AS current_rank
           FROM rankings
          ORDER BY rankings.agent_id, rankings.global_rank
        ), all_scores AS (
         SELECT p.agent_id,
            p.handle,
            p.display_name,
            p.github_score,
            p.package_usage_score,
            p.dependency_score,
            p.ecosystem_score,
            p.docs_quality_score,
            p.hn_score,
            p.trust_score,
            p.native_score,
            p.github_available,
            p.package_usage_available,
            p.dependency_available,
            p.ecosystem_available,
            p.docs_quality_available,
            p.hn_available,
            p.trust_available,
            p.native_available,
            p.missing_github,
            p.missing_package_usage,
            p.missing_dependency_signal,
            p.missing_ecosystem_signal,
            p.missing_docs_quality,
            p.missing_hn_signal,
            p.missing_trust_signal,
            p.missing_native_signal,
            p.w_github,
            p.w_package,
            p.w_dependency,
            p.w_ecosystem,
            p.w_docs,
            p.w_hn,
            p.w_trust,
            p.w_native,
            p.active_weight_total,
            p.score_v2_a_candidate,
            p.score_v2_b_candidate,
            p.github_stars,
            p.github_forks,
            p.github_pushed_at,
            p.last_release_tag,
            p.weekly_downloads_total,
            p.package_count,
            p.unique_dependent_repos,
            p.external_dependent_repos,
            p.dependency_weighted_strength,
            p.total_relationships,
            p.weighted_rel_score,
            p.hn_relevant_mentions,
            p.recent_90d_log_strength,
            p.claim_status,
            p.verified_source,
            p.github_contribution_ratio,
            p.package_contribution_ratio,
            p.dependency_contribution_ratio,
            p.ecosystem_contribution_ratio,
            p.docs_contribution_ratio,
            p.hn_contribution_ratio,
            p.components,
            r.current_score,
            r.current_rank,
            rank() OVER (ORDER BY p.score_v2_a_candidate DESC NULLS LAST) AS rank_v2_a,
            rank() OVER (ORDER BY p.score_v2_b_candidate DESC NULLS LAST) AS rank_v2_b,
            rank() OVER (ORDER BY p.score_v2_c_candidate DESC NULLS LAST) AS rank_v2_c,
                CASE
                    WHEN p.active_weight_total >= 0.75 THEN 'high'::text
                    WHEN p.active_weight_total >= 0.55 THEN 'medium'::text
                    WHEN p.active_weight_total >= 0.25 THEN 'low'::text
                    ELSE 'very_low'::text
                END AS coverage_tier,
            -- The evidence rule. Measured public sources only: no hand-linked relationships, no claim or
            -- verification status, and not the current rank (which would feed the ranking back into itself).
            (
                CASE WHEN p.github_available OR a.github_stars_live IS NOT NULL THEN 0.20 ELSE 0 END +
                CASE WHEN p.package_usage_available THEN 0.20 ELSE 0 END +
                CASE WHEN p.dependency_available THEN 0.15 ELSE 0 END +
                CASE WHEN p.docs_quality_available THEN 0.10 ELSE 0 END +
                CASE WHEN p.hn_available THEN 0.10 ELSE 0 END
            ) >= 0.50
            OR (COALESCE(p.github_score, 0) >= 90 OR COALESCE(p.package_usage_score, 0) >= 90)
            AND (
                CASE WHEN p.github_score > 50 THEN 1 ELSE 0 END +
                CASE WHEN p.package_usage_score > 50 THEN 1 ELSE 0 END +
                CASE WHEN p.dependency_score > 50 THEN 1 ELSE 0 END +
                CASE WHEN p.docs_quality_score > 50 THEN 1 ELSE 0 END +
                CASE WHEN p.hn_score > 50 THEN 1 ELSE 0 END
            ) >= 2 AS evidence_ready_for_public_rank,
            p.score_v2_c_candidate
           FROM agent_score_v2_preview p
             JOIN agents a ON a.id = p.agent_id
             LEFT JOIN current_rankings r ON r.agent_id = p.agent_id
          -- archived copies keep their past days but take no place in the current ranking
          WHERE a.status = 'active' AND a.tier IS DISTINCT FROM 'archived'
        )
 SELECT agent_id,
    handle,
    display_name,
    github_score,
    package_usage_score,
    dependency_score,
    ecosystem_score,
    docs_quality_score,
    hn_score,
    trust_score,
    native_score,
    github_available,
    package_usage_available,
    dependency_available,
    ecosystem_available,
    docs_quality_available,
    hn_available,
    trust_available,
    native_available,
    missing_github,
    missing_package_usage,
    missing_dependency_signal,
    missing_ecosystem_signal,
    missing_docs_quality,
    missing_hn_signal,
    missing_trust_signal,
    missing_native_signal,
    w_github,
    w_package,
    w_dependency,
    w_ecosystem,
    w_docs,
    w_hn,
    w_trust,
    w_native,
    active_weight_total,
    score_v2_a_candidate,
    score_v2_b_candidate,
    github_stars,
    github_forks,
    github_pushed_at,
    last_release_tag,
    weekly_downloads_total,
    package_count,
    unique_dependent_repos,
    external_dependent_repos,
    dependency_weighted_strength,
    total_relationships,
    weighted_rel_score,
    hn_relevant_mentions,
    recent_90d_log_strength,
    claim_status,
    verified_source,
    github_contribution_ratio,
    package_contribution_ratio,
    dependency_contribution_ratio,
    ecosystem_contribution_ratio,
    docs_contribution_ratio,
    hn_contribution_ratio,
    components,
    current_score,
    current_rank,
    rank_v2_a,
    rank_v2_b,
    round(score_v2_a_candidate - COALESCE(current_score, 0)::numeric, 2) AS score_delta_a,
    round(score_v2_b_candidate - COALESCE(current_score, 0)::numeric, 2) AS score_delta_b,
    current_rank - rank_v2_a::integer AS rank_delta_a,
    current_rank - rank_v2_b::integer AS rank_delta_b,
    abs(current_rank - rank_v2_a::integer) >= 50 OR abs(current_rank - rank_v2_b::integer) >= 50 OR abs(current_rank - rank_v2_c::integer) >= 50 OR abs(score_v2_b_candidate - score_v2_a_candidate) >= 20::numeric OR active_weight_total < 0.40 OR rank_v2_a <= 20 AND COALESCE(current_rank, 9999) > 50 OR rank_v2_b <= 20 AND COALESCE(current_rank, 9999) > 50 OR rank_v2_c <= 20 AND COALESCE(current_rank, 9999) > 50 OR GREATEST(COALESCE(github_contribution_ratio, 0::numeric), COALESCE(package_contribution_ratio, 0::numeric), COALESCE(dependency_contribution_ratio, 0::numeric), COALESCE(ecosystem_contribution_ratio, 0::numeric), COALESCE(docs_contribution_ratio, 0::numeric), COALESCE(hn_contribution_ratio, 0::numeric)) > 0.75 AS needs_human_review,
    array_remove(ARRAY[
        CASE
            WHEN abs(current_rank - rank_v2_a::integer) >= 50 THEN 'rank_move_50+_under_v2a'::text
            ELSE NULL::text
        END,
        CASE
            WHEN abs(current_rank - rank_v2_b::integer) >= 50 THEN 'rank_move_50+_under_v2b'::text
            ELSE NULL::text
        END,
        CASE
            WHEN abs(current_rank - rank_v2_c::integer) >= 50 THEN 'rank_move_50+_under_v2c'::text
            ELSE NULL::text
        END,
        CASE
            WHEN abs(score_v2_b_candidate - score_v2_a_candidate) >= 20::numeric THEN 'formula_divergence_20+pts'::text
            ELSE NULL::text
        END,
        CASE
            WHEN active_weight_total < 0.40 THEN 'low_coverage_active_weight_below_40pct'::text
            ELSE NULL::text
        END,
        CASE
            WHEN rank_v2_a <= 20 AND COALESCE(current_rank, 9999) > 50 THEN 'obscure_agent_enters_top20_v2a'::text
            ELSE NULL::text
        END,
        CASE
            WHEN rank_v2_b <= 20 AND COALESCE(current_rank, 9999) > 50 THEN 'obscure_agent_enters_top20_v2b'::text
            ELSE NULL::text
        END,
        CASE
            WHEN rank_v2_c <= 20 AND COALESCE(current_rank, 9999) > 50 THEN 'obscure_agent_enters_top20_v2c'::text
            ELSE NULL::text
        END,
        CASE
            WHEN GREATEST(COALESCE(github_contribution_ratio, 0::numeric), COALESCE(package_contribution_ratio, 0::numeric), COALESCE(dependency_contribution_ratio, 0::numeric), COALESCE(ecosystem_contribution_ratio, 0::numeric), COALESCE(docs_contribution_ratio, 0::numeric), COALESCE(hn_contribution_ratio, 0::numeric)) > 0.75 THEN 'single_component_dominates_75pct'::text
            ELSE NULL::text
        END], NULL::text) AS review_reasons,
    score_v2_c_candidate,
    rank_v2_c,
    coverage_tier,
    evidence_ready_for_public_rank,
    round(score_v2_c_candidate - COALESCE(current_score, 0)::numeric, 2) AS score_delta_c,
    current_rank - rank_v2_c::integer AS rank_delta_c,
        CASE
            WHEN evidence_ready_for_public_rank THEN score_v2_c_candidate
            ELSE round(score_v2_c_candidate * 0.75, 2)
        END AS score_v2_c_public_candidate
   FROM all_scores;

-- As in 20261231_0900: rank moves of this day come from our clean-up, so the changes list leaves them out.
INSERT INTO scoring_rule_changes (effective_date, rule, note)
VALUES (current_date, 'category-ranks-without-archived-copies',
        'Archived copies no longer take a place in the service and developer rankings. The formula did not change. Agents below a copy moved up.')
ON CONFLICT (effective_date) DO NOTHING;

REFRESH MATERIALIZED VIEW public.agent_score_v2_top50_public_candidate_mv;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.agent_score_service_v1 v JOIN agents a ON a.id = v.agent_id
              WHERE a.tier = 'archived' OR a.status IS DISTINCT FROM 'active') THEN
    RAISE EXCEPTION 'service ranking still holds archived entries';
  END IF;
  IF EXISTS (SELECT 1 FROM public.agent_score_v2_top50_public_candidate v JOIN agents a ON a.handle = v.handle
              WHERE a.tier = 'archived' OR a.status IS DISTINCT FROM 'active') THEN
    RAISE EXCEPTION 'developer ranking still holds archived entries: agent_score_v2_top50_public_candidate_live needs its own filter';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ── Way back ────────────────────────────────────────────────────────────────
-- Re-run the two CREATE OR REPLACE VIEW blocks from 20260516_2210_service_v11_forks_replaces_xp.sql (as CREATE OR
-- REPLACE) and 20261227_0100_same_scoring_rules.sql section 6, then
-- REFRESH MATERIALIZED VIEW public.agent_score_v2_top50_public_candidate_mv;
