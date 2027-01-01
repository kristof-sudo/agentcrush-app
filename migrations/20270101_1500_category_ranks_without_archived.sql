-- 20270101_1500_category_ranks_without_archived.sql
--
-- We archive the second entry of a project that is listed twice. The overall rank leaves archived entries out, but the
-- category rankings didn't: on 1 January, 18 of the top 50 service agents and 5 of the top 50 developer agents were
-- archived copies, and agents below them stood too low.
--
-- The four category views now rank only entries that are active and not archived, as recompute_blended_rankings() does.
-- That is the only change: formulas, weights and the evidence rule are the same as in
--   20260516_2210_service_v11_forks_replaces_xp.sql,
--   20260516_2200_tokenized_v11_tvl_replaces_xp.sql and
--   20261227_0100_same_scoring_rules.sql (sections 6 and 7).
-- The token and tool server rankings had no archived entries on 1 January; they get the same filter so it stays that way.
-- If only the archived entries of a project were in the service ranking, the entry we kept gets that category first, so
-- that no project drops out. On 1 January that was one: solace-agent-mesh, which keeps its place 5.
-- The overall rank, saved days and evidence levels are not touched, so scoring_rule_changes gets no row.
-- Safe to run again.

BEGIN;
SET LOCAL lock_timeout = '3s';

-- 0. The entry we kept takes over the service category of the archived entries of the same repository.
UPDATE agents k SET secondary_categories = ARRAY['service']
 WHERE k.status = 'active' AND k.tier IS DISTINCT FROM 'archived'
   AND k.primary_category <> 'service' AND k.secondary_categories = '{}'
   AND EXISTS (SELECT 1 FROM agents o
                WHERE o.tier = 'archived' AND lower(o.github_full_name) = lower(k.github_full_name)
                  AND (o.primary_category = 'service' OR 'service' = ANY(o.secondary_categories)))
   AND NOT EXISTS (SELECT 1 FROM agents l
                    WHERE l.id <> k.id AND l.status = 'active' AND l.tier IS DISTINCT FROM 'archived'
                      AND lower(l.github_full_name) = lower(k.github_full_name));

-- 1. Service
CREATE OR REPLACE VIEW agent_score_service_v1 AS
WITH service_agents AS (
  SELECT
    id, handle, display_name, primary_category, secondary_categories,
    github_full_name, github_repo_url, agentverse_id,
    avatar_url, custom_background_url, website_url,
    socially_visible
  FROM public.agents
  WHERE (primary_category = 'service' OR 'service' = ANY(secondary_categories))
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

-- 2. Evidence level and developer score. agent_score_v2_top50_public_candidate_live ranks the rows of this view.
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

-- 3. Tokenized
CREATE OR REPLACE VIEW agent_score_tokenized_v1 AS
WITH tokenized_agents AS (
  SELECT
    id, handle, display_name, virtuals_id, secondary_categories, primary_category,
    socially_visible, bot_fetch_friendliness_score,
    avatar_url, custom_background_url, x_handle, website_url
  FROM public.agents
  WHERE (primary_category = 'tokenized' OR 'tokenized' = ANY(secondary_categories))
    AND status = 'active' AND tier IS DISTINCT FROM 'archived'
),
joined AS (
  SELECT
    t.*,
    v.name                 AS virtuals_name,
    v.ticker               AS virtuals_ticker,
    v.token_address,
    v.market_cap_usd,
    v.liquidity_usd,
    v.volume_24h_usd,
    v.tvl_usd,
    v.holders,
    v.top10_holder_pct,
    v.price_change_pct_24h,
    v.token_price_usd,
    v.image_url            AS virtuals_image_url,
    v.twitter_url          AS virtuals_twitter_url
  FROM tokenized_agents t
  LEFT JOIN public.virtuals_agents v ON v.virtuals_id = t.virtuals_id
),
sub_scores AS (
  SELECT
    j.*,

    -- Market cap (log-scaled USD, coef 12)
    CASE WHEN market_cap_usd IS NULL OR market_cap_usd <= 0 THEN NULL::INTEGER
         ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, market_cap_usd)) * 12))::INTEGER
    END AS market_cap_score,

    -- Liquidity (log-scaled, coef 16)
    CASE WHEN liquidity_usd IS NULL OR liquidity_usd <= 0 THEN NULL::INTEGER
         ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, liquidity_usd)) * 16))::INTEGER
    END AS liquidity_score,

    -- Volume 24h (log-scaled, coef 13)
    CASE WHEN volume_24h_usd IS NULL OR volume_24h_usd <= 0 THEN NULL::INTEGER
         ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, volume_24h_usd)) * 13))::INTEGER
    END AS volume_24h_score,

    -- Holder count (log-scaled, coef 18)
    CASE WHEN holders IS NULL OR holders <= 0 THEN NULL::INTEGER
         ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, holders::numeric)) * 18))::INTEGER
    END AS holders_count_score,

    -- Top-10 concentration (inverse, 0-100)
    CASE WHEN top10_holder_pct IS NULL THEN NULL::INTEGER
         ELSE GREATEST(0, LEAST(100, 100 - ROUND(top10_holder_pct)))::INTEGER
    END AS holder_concentration_score,

    -- Price momentum 24h (bounded around neutral 50)
    CASE
      WHEN price_change_pct_24h IS NULL THEN NULL::INTEGER
      WHEN ABS(price_change_pct_24h) > 100 THEN 50
      ELSE GREATEST(0, LEAST(100, 50 + ROUND(price_change_pct_24h)))::INTEGER
    END AS price_momentum_score,

    -- NEW v1.1: TVL (log-scaled USD, coef 14) — replaces cross-protocol placeholder
    CASE WHEN tvl_usd IS NULL OR tvl_usd <= 0 THEN NULL::INTEGER
         ELSE LEAST(100, ROUND(LOG(10, GREATEST(1, tvl_usd)) * 14))::INTEGER
    END AS tvl_score,

    -- Social visibility (binary curated flag, NULL when absent)
    CASE
      WHEN socially_visible IS NULL THEN NULL::INTEGER
      WHEN socially_visible = TRUE THEN 100
      ELSE 0
    END AS social_score

  FROM joined j
),
baskets AS (
  SELECT
    *,
    CASE WHEN liquidity_score IS NULL AND volume_24h_score IS NULL THEN NULL::INTEGER
         ELSE ROUND(COALESCE(liquidity_score, 0) * 0.65 + COALESCE(volume_24h_score, 0) * 0.35)::INTEGER
    END AS liquidity_volume_score,
    CASE WHEN holders_count_score IS NULL AND holder_concentration_score IS NULL THEN NULL::INTEGER
         ELSE ROUND(COALESCE(holders_count_score, 0) * 0.55 + COALESCE(holder_concentration_score, 0) * 0.45)::INTEGER
    END AS holders_basket_score
  FROM sub_scores
)
SELECT
  id                                                  AS agent_id,
  handle,
  display_name,
  virtuals_id,
  primary_category,
  secondary_categories,
  virtuals_name,
  virtuals_ticker,
  token_address,
  market_cap_usd,
  liquidity_usd,
  volume_24h_usd,
  tvl_usd,
  holders,
  top10_holder_pct,
  price_change_pct_24h,
  token_price_usd,

  -- Sub-scores
  market_cap_score,
  liquidity_score,
  volume_24h_score,
  liquidity_volume_score,
  holders_count_score,
  holder_concentration_score,
  holders_basket_score,
  price_momentum_score,
  tvl_score,
  social_score,

  -- Composite (weights: mc 25, liq+vol 20, holders 15, momentum 10, TVL 15, social 15)
  ROUND(
    COALESCE(market_cap_score, 0)         * 0.25 +
    COALESCE(liquidity_volume_score, 0)   * 0.20 +
    COALESCE(holders_basket_score, 0)     * 0.15 +
    COALESCE(price_momentum_score, 0)     * 0.10 +
    COALESCE(tvl_score, 0)                * 0.15 +
    COALESCE(social_score, 0)             * 0.15
  )::INTEGER AS tokenized_score,

  RANK() OVER (
    ORDER BY (
      COALESCE(market_cap_score, 0)       * 0.25 +
      COALESCE(liquidity_volume_score, 0) * 0.20 +
      COALESCE(holders_basket_score, 0)   * 0.15 +
      COALESCE(price_momentum_score, 0)   * 0.10 +
      COALESCE(tvl_score, 0)              * 0.15 +
      COALESCE(social_score, 0)           * 0.15
    ) DESC
  )::INTEGER AS rank_in_tokenized,

  -- Signals available count (6 signals: mc, liq+vol, holders, momentum, TVL, social)
  (
    (CASE WHEN market_cap_score IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN liquidity_volume_score IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN holders_basket_score IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN price_momentum_score IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN tvl_score IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN social_score IS NOT NULL THEN 1 ELSE 0 END)
  )::INTEGER AS signals_available_count,

  -- Evidence-ready: 3-of-6 AND ≥1 economic signal (mc OR liq OR holders OR tvl > 0)
  (
    (
      (CASE WHEN market_cap_score IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN liquidity_volume_score IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN holders_basket_score IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN price_momentum_score IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN tvl_score IS NOT NULL THEN 1 ELSE 0 END) +
      (CASE WHEN social_score IS NOT NULL THEN 1 ELSE 0 END)
    ) >= 3
    AND (
      (market_cap_usd IS NOT NULL AND market_cap_usd > 0)
      OR (liquidity_usd IS NOT NULL AND liquidity_usd > 0)
      OR (holders IS NOT NULL AND holders > 0)
      OR (tvl_usd IS NOT NULL AND tvl_usd > 0)
    )
  ) AS evidence_ready_for_public_rank,

  'v1.1-tokenized-tvl'::TEXT AS methodology_version

FROM baskets;

-- 4. MCP servers
CREATE OR REPLACE VIEW agent_score_mcp_server_v1 AS
WITH latest_snap AS (
         SELECT DISTINCT ON (agent_snapshots.agent_id) agent_snapshots.agent_id,
            agent_snapshots.github_stars,
            agent_snapshots.github_forks,
            agent_snapshots.follower_count,
            agent_snapshots.score AS snapshot_score,
            agent_snapshots.rank AS snapshot_rank,
            agent_snapshots.created_at AS snapped_at
           FROM agent_snapshots
          ORDER BY agent_snapshots.agent_id, agent_snapshots.created_at DESC
        )
 SELECT a.handle,
    a.display_name AS name,
    a.bio AS description,
    a.primary_category AS category,
    a.tier,
    COALESCE(a.github_stars_live, ls.github_stars, 0)::integer AS github_stars,
    COALESCE(ls.github_forks, 0) AS github_forks,
    COALESCE(ls.follower_count, 0) AS follower_count,
    m.tool_count,
    m.registry_listings,
    m.transport_types,
    m.npx_install,
    round(rk.score_total::numeric, 1) AS score,
    a.website_url AS homepage_url,
    ls.snapped_at AS updated_at
   FROM agents a
     LEFT JOIN latest_snap ls ON ls.agent_id = a.id
     LEFT JOIN mcp_server_metadata m ON m.handle = a.handle
     LEFT JOIN rankings rk ON rk.agent_id = a.id
  WHERE a.primary_category = 'mcp_server'::text
    AND a.status = 'active' AND a.tier IS DISTINCT FROM 'archived'
  ORDER BY (round(rk.score_total::numeric, 1)) DESC NULLS LAST;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM agents a
     WHERE (a.status IS DISTINCT FROM 'active' OR a.tier = 'archived')
       AND (a.id IN (SELECT agent_id FROM agent_score_service_v1)
         OR a.id IN (SELECT agent_id FROM agent_score_tokenized_v1)
         OR a.handle IN (SELECT handle FROM agent_score_mcp_server_v1))
  ) THEN
    RAISE EXCEPTION 'the service, token or tool server ranking still holds an archived entry';
  END IF;
  IF EXISTS (
    SELECT 1 FROM agents o
     WHERE o.tier = 'archived' AND (o.primary_category = 'service' OR 'service' = ANY(o.secondary_categories))
       AND NOT EXISTS (SELECT 1 FROM agent_score_service_v1 v
                        WHERE lower(v.github_full_name) = lower(o.github_full_name))
  ) THEN
    RAISE EXCEPTION 'a project drops out of the service ranking with its archived entries';
  END IF;
END $$;

-- CREATE OR REPLACE keeps the rights. Stated here so that the file also works after a DROP.
GRANT SELECT ON agent_score_service_v1, agent_score_v2_rank_comparison, agent_score_tokenized_v1,
  agent_score_mcp_server_v1 TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Outside the transaction: it takes about ten seconds, and readers shouldn't wait for it. Until it is done, the developer
-- ranking shows the old places.
REFRESH MATERIALIZED VIEW CONCURRENTLY agent_score_v2_top50_public_candidate_mv;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM agent_score_v2_top50_public_candidate v JOIN agents a ON a.handle = v.handle
     WHERE a.status IS DISTINCT FROM 'active' OR a.tier = 'archived'
  ) THEN
    RAISE EXCEPTION 'the developer ranking still holds an archived entry';
  END IF;
END $$;

-- ── Way back ────────────────────────────────────────────────────────────────
-- Run the four view statements of the three files named above as CREATE OR REPLACE VIEW, without their DROP lines, then
--   REFRESH MATERIALIZED VIEW CONCURRENTLY agent_score_v2_top50_public_candidate_mv;
--   UPDATE agents SET secondary_categories = '{}' WHERE handle = 'solacelabs_solace_agent_mesh' AND secondary_categories = '{service}';
