-- 20261227_0100_same_scoring_rules.sql
--
-- One set of measured scoring rules for every agent.
--
-- Until this migration, part of the public ranking was typed in by hand:
--   * visibility and reputation points (142 agents, worth up to 2,500 ranking points). Some were typed into seed
--     migrations; some were handed out by create_daily_events(), which picked agents by a hash of the date.
--   * the evidence level of some agents, which nothing ever took away again.
--   * "verified" on four agents, with no recorded proof.
--   * a flat "active" bonus for every model family, with no activity measured.
--   * curated relationships, a curated social flag, and typed tool counts in the category scores.
-- In addition recalc_rankings(), an older formula made only of those points, overwrote the public ranks six times
-- a day until the hourly job corrected them.
--
-- After it:
--   score    = 500 * log10(stars + 1) + activity (pushed within 30 days 3000, within 90 days 1200, older 0, unknown 300)
--              A repository's stars are split between the entries that point to it, also under an old address.
--   unranked = we measured neither stars nor a push. Rank and score are NULL ("unknown"), not a low rank.
--   evidence = one rule over measured sources, applied in both directions.
--   verified = only with claim_status 'verified'. Enforced by a constraint.
--
-- Past days are not touched. Only today's snapshot row follows the current ranking, as it did before.
-- Needs 20261226_1000_activity_rule.sql first. Repeatable.
-- agent_score_v2_top50_public_candidate_mv must be refreshed afterwards (the hourly service does it).
--
-- Way back: the last section of this file.

SET lock_timeout = '3s';
BEGIN;

-- The change date is also in src/lib/scoringRules.js, where trends and rank moves must not be compared across it.
-- If this runs on another day, change both first. A repeat run is fine.
DO $$
BEGIN
  IF current_date <> DATE '2026-12-27' AND to_regclass('public.scoring_rule_changes') IS NULL THEN
    RAISE EXCEPTION 'Set the change date to % here and in src/lib/scoringRules.js first', current_date;
  END IF;
END $$;

-- 1. Keep what is being retired, for the public correction and for the way back. Not readable through the API.
CREATE TABLE IF NOT EXISTS retired_manual_scores AS
SELECT a.id AS agent_id, a.handle, a.visibility_score, a.reputation_score,
       r.score_visibility, r.score_reputation, r.score_total, r.global_rank,
       a.tier, a.tier_promoted_at, a.verified, a.socially_visible, now() AS retired_at
FROM agents a LEFT JOIN rankings r ON r.agent_id = a.id;
ALTER TABLE retired_manual_scores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON retired_manual_scores FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS scoring_rule_changes (
  effective_date date PRIMARY KEY,   -- first daily record that uses the rule
  rule           text NOT NULL,
  note           text NOT NULL
);
ALTER TABLE scoring_rule_changes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scoring_rule_changes_read ON scoring_rule_changes;
CREATE POLICY scoring_rule_changes_read ON scoring_rule_changes FOR SELECT USING (true);
GRANT SELECT ON scoring_rule_changes TO anon, authenticated, service_role;
INSERT INTO scoring_rule_changes (effective_date, rule, note)
SELECT DATE '2026-12-27', 'measured-only-1',
       'Hand-entered points, evidence levels and verified flags removed. Every agent is ranked on stars and recent code activity. Ranks before and after this date are not comparable.'
WHERE NOT EXISTS (SELECT 1 FROM scoring_rule_changes WHERE rule = 'measured-only-1');

-- 2. Unknown is NULL.
ALTER TABLE rankings ALTER COLUMN global_rank DROP NOT NULL;
ALTER TABLE rankings ALTER COLUMN score_total DROP NOT NULL;
ALTER TABLE agents ALTER COLUMN socially_visible DROP NOT NULL;
ALTER TABLE agents ALTER COLUMN socially_visible DROP DEFAULT;
COMMIT;

-- Separate transactions, so that no lock on a table or view is held while the evidence view is computed.
BEGIN;

-- 3. The ranking.
CREATE OR REPLACE FUNCTION recompute_blended_rankings()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  WITH repo AS (
    SELECT a.id, a.github_stars_live, a.github_pushed_at, a.github_checked_at,
           lower(regexp_replace(a.github_url, '(\.git)?/*$', '')) AS address
      FROM agents a
     WHERE a.status = 'active' AND a.tier IS DISTINCT FROM 'archived'
  ),
  live AS (
    -- GitHub keeps the old address of a renamed repository alive. So entries share a repository if they have the same
    -- address, or if GitHub reports the same last push (to the second) and nearly the same stars for both.
    SELECT r.id, r.github_stars_live, r.github_pushed_at, r.github_checked_at,
           (SELECT count(*) FROM repo o
             WHERE o.github_stars_live IS NOT NULL
               AND (o.id = r.id
                    OR o.address = r.address
                    OR (o.github_pushed_at = r.github_pushed_at
                        AND abs(o.github_stars_live - r.github_stars_live) <= greatest(5, 0.01 * r.github_stars_live)))
           ) AS sharing
      FROM repo r
  ),
  scored AS (
    SELECT id AS agent_id,
           (
             round(500 * log(greatest(coalesce(github_stars_live, 0), 0)::numeric / greatest(sharing, 1) + 1))
             + CASE  -- same windows and same "unknown" as activityOf() in src/lib/activity.js
                 WHEN github_pushed_at IS NULL THEN 300
                 WHEN github_pushed_at >= now() - interval '30 days' THEN 3000
                 WHEN github_checked_at IS NULL OR github_checked_at < now() - interval '7 days' THEN 300
                 WHEN github_pushed_at >= now() - interval '90 days' THEN 1200
                 ELSE 0
               END
           )::int AS total
      FROM live
     WHERE github_stars_live IS NOT NULL OR github_pushed_at IS NOT NULL
  ),
  ranked AS (
    SELECT agent_id, total, row_number() OVER (ORDER BY total DESC, agent_id) AS rn FROM scored
  )
  UPDATE rankings rk
     SET score_total = ranked.total, global_rank = ranked.rn, computed_at = now()
    FROM ranked
   WHERE rk.agent_id = ranked.agent_id;

  -- nothing measured: not ranked
  UPDATE rankings rk
     SET score_total = NULL, global_rank = NULL, computed_at = now()
    FROM agents a
   WHERE a.id = rk.agent_id
     AND a.tier IS DISTINCT FROM 'archived'
     AND a.github_stars_live IS NULL AND a.github_pushed_at IS NULL;

  -- archived duplicates stay at the bottom
  UPDATE rankings rk
     SET global_rank = 90000, computed_at = now()
    FROM agents a
   WHERE a.id = rk.agent_id AND a.tier = 'archived';

  -- today's record follows the current ranking until the day ends; earlier days are never changed
  UPDATE agent_snapshots s
     SET rank = rk.global_rank, score = rk.score_total
    FROM rankings rk
   WHERE s.agent_id = rk.agent_id AND s.snapshot_date = current_date;
END;
$$;

-- 4. The GitHub job calls this after every run. It now only adds and removes rows and leaves the score to the
--    one formula above.
CREATE OR REPLACE FUNCTION recalc_rankings()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO rankings (agent_id, global_rank, score_total, score_visibility, score_reputation, computed_at)
  SELECT a.id, NULL, NULL, 0, 0, now()
    FROM agents a
   WHERE a.status = 'active'
  ON CONFLICT (agent_id) DO NOTHING;

  DELETE FROM rankings r USING agents a WHERE r.agent_id = a.id AND a.status <> 'active';

  PERFORM recompute_blended_rankings();
END;
$$;

-- Anyone could call the ranking function through the public API. Only our own jobs need it.
REVOKE ALL ON FUNCTION recompute_blended_rankings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION recalc_rankings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION recompute_blended_rankings(), recalc_rankings() TO service_role;

-- Gave points to agents picked by a hash of the date. Nothing calls it any more.
DROP FUNCTION IF EXISTS create_daily_events(date, integer);

-- 5. Two inputs of the category score were not measurements: curated relationships, and whether an owner had
--    claimed the profile. The formula gives a missing signal 20 of 100, so both are now 20 for every agent and
--    can't move anyone past anyone else.
CREATE OR REPLACE VIEW agent_score_v2_ecosystem AS
WITH all_rels AS (
         SELECT agent_relationships.agent_a AS agent_id,
            agent_relationships.rel_type,
            agent_relationships.intensity
           FROM agent_relationships
        UNION ALL
         SELECT agent_relationships.agent_b AS agent_id,
            agent_relationships.rel_type,
            agent_relationships.intensity
           FROM agent_relationships
        ), weighted AS (
         SELECT all_rels.agent_id,
            count(*) AS total_relationships,
            sum(
                CASE all_rels.rel_type
                    WHEN 'framework_of'::text THEN 3.0
                    WHEN 'integrates_with'::text THEN 2.0
                    WHEN 'part_of_ecosystem'::text THEN 2.0
                    WHEN 'runs_on'::text THEN 1.5
                    WHEN 'derived_from'::text THEN 1.0
                    WHEN 'competes_with'::text THEN 0.5
                    WHEN 'adjacent_to'::text THEN 0.5
                    ELSE 1.0
                END * (COALESCE(all_rels.intensity, 7)::numeric / 10.0)) AS weighted_rel_score
           FROM all_rels
          GROUP BY all_rels.agent_id
        )
 SELECT agent_id,
    total_relationships,
    round(weighted_rel_score, 3) AS weighted_rel_score,
    LEAST(100.0, round(ln(1::numeric + weighted_rel_score) / ln(101::numeric) * 100.0, 2)) AS ecosystem_score
   FROM weighted
  WHERE false;

CREATE OR REPLACE VIEW agent_score_v2_signal_components AS
SELECT a.id AS agent_id,
    a.handle,
    a.display_name,
    gh.github_score,
    gh.agent_id IS NOT NULL AS github_available,
    gh.stars AS github_stars,
    gh.forks AS github_forks,
    gh.pushed_at AS github_pushed_at,
    gh.last_release_tag,
    pu.usage_score_candidate AS package_usage_score,
    pu.agent_id IS NOT NULL AS package_usage_available,
    pu.weekly_downloads_total,
    pu.package_count,
    dep.dependency_score_candidate AS dependency_score,
    dep.agent_id IS NOT NULL AS dependency_available,
    dep.unique_dependent_repos,
    dep.external_dependent_repos,
    dep.weighted_strength AS dependency_weighted_strength,
    eco.ecosystem_score,
    eco.agent_id IS NOT NULL AS ecosystem_available,
    eco.total_relationships,
    eco.weighted_rel_score,
    dq.docs_quality_score,
    dq.agent_id IS NOT NULL AS docs_quality_available,
    hn.hn_signal_score_candidate AS hn_score,
    hn.agent_id IS NOT NULL AS hn_available,
    hn.relevant_mentions AS hn_relevant_mentions,
    hn.recent_90d_log_strength,
        20.0 AS trust_score,
    true AS trust_available,
    a.claim_status,
    a.verified_source,
    NULL::numeric AS native_score,
    false AS native_available,
    gh.agent_id IS NULL AS missing_github,
    pu.agent_id IS NULL AS missing_package_usage,
    dep.agent_id IS NULL AS missing_dependency_signal,
    eco.agent_id IS NULL AS missing_ecosystem_signal,
    dq.agent_id IS NULL AS missing_docs_quality,
    hn.agent_id IS NULL AS missing_hn_signal,
    false AS missing_trust_signal,
    true AS missing_native_signal
   FROM agents a
     LEFT JOIN agent_score_v2_github gh ON gh.agent_id = a.id
     LEFT JOIN agent_package_usage_rollups pu ON pu.agent_id = a.id
     LEFT JOIN agent_dependency_signal_rollups dep ON dep.agent_id = a.id
     LEFT JOIN agent_score_v2_ecosystem eco ON eco.agent_id = a.id
     LEFT JOIN agent_docs_quality_latest dq ON dq.agent_id = a.id
     LEFT JOIN agent_hn_signal_rollups hn ON hn.agent_id = a.id;

-- 6. One evidence rule.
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

CREATE OR REPLACE FUNCTION refresh_evidence_tiers()
RETURNS TABLE (handle text, change text)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  WITH target AS (
    SELECT v.agent_id, CASE WHEN v.evidence_ready_for_public_rank THEN 'evidence_ranked' ELSE 'indexed' END AS tier
      FROM agent_score_v2_rank_comparison v
  )
  UPDATE agents a
     SET tier = t.tier,
         tier_promoted_at = CASE WHEN t.tier = 'evidence_ranked' THEN now() END
    FROM target t
   WHERE a.id = t.agent_id
     AND a.tier IN ('indexed', 'evidence_ranked')
     AND a.tier <> t.tier
  RETURNING a.handle::text, CASE WHEN t.tier = 'evidence_ranked' THEN 'gained' ELSE 'lost' END;
END;
$$;
REVOKE ALL ON FUNCTION refresh_evidence_tiers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION refresh_evidence_tiers() TO service_role;

-- 7. MCP servers: the overall score, instead of typed tool counts and registry listings.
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
  ORDER BY (round(rk.score_total::numeric, 1)) DESC NULLS LAST;

-- 8. Rank moves caused by this change are not reported as news about an agent.
CREATE OR REPLACE VIEW changes_today_v1 AS
WITH rank_pairs AS (
         SELECT s.agent_id,
            s.snapshot_date,
            s.rank,
            s.score,
            lag(s.rank) OVER (PARTITION BY s.agent_id ORDER BY s.snapshot_date) AS prev_rank,
            lag(s.snapshot_date) OVER (PARTITION BY s.agent_id ORDER BY s.snapshot_date) AS prev_date
           FROM agent_snapshots s
          WHERE s.snapshot_date >= (CURRENT_DATE - 8)
        ), rank_moves AS (
         SELECT rank_pairs.agent_id,
            rank_pairs.snapshot_date,
            rank_pairs.rank,
            rank_pairs.score,
            rank_pairs.prev_rank,
            rank_pairs.prev_date
           FROM rank_pairs
          WHERE rank_pairs.prev_rank IS NOT NULL AND rank_pairs.rank IS NOT NULL AND rank_pairs.rank <> rank_pairs.prev_rank AND rank_pairs.score > 0::numeric AND abs(rank_pairs.prev_rank - rank_pairs.rank) >= 5 AND rank_pairs.snapshot_date >= (CURRENT_DATE - 7)
            -- a move across a change of the scoring rule is our change, not the agent's
            AND NOT EXISTS (SELECT 1 FROM scoring_rule_changes c
                             WHERE c.effective_date > rank_pairs.prev_date AND c.effective_date <= rank_pairs.snapshot_date)
        ), recent_first_event AS (
         SELECT e.agent_id,
            min(e.created_at) AS first_recent
           FROM events e
          WHERE e.created_at >= (now() - '7 days'::interval)
          GROUP BY e.agent_id
        ), resurrections AS (
         SELECT rf.agent_id,
            rf.first_recent
           FROM recent_first_event rf
          WHERE (EXISTS ( SELECT 1
                   FROM events p
                  WHERE p.agent_id = rf.agent_id AND p.created_at < rf.first_recent)) AND NOT (EXISTS ( SELECT 1
                   FROM events p
                  WHERE p.agent_id = rf.agent_id AND p.created_at < rf.first_recent AND p.created_at > (rf.first_recent - '30 days'::interval)))
        )
 SELECT
        CASE
            WHEN m.rank < m.prev_rank THEN 'rank_up'::text
            ELSE 'rank_down'::text
        END AS change_type,
    a.handle,
    a.display_name,
    a.primary_category,
    a.tier,
    jsonb_build_object('rank_from', m.prev_rank, 'rank_to', m.rank, 'delta', m.prev_rank - m.rank, 'score', m.score) AS detail,
    m.snapshot_date::timestamp with time zone + '02:00:00'::interval AS happened_at
   FROM rank_moves m
     JOIN agents a ON a.id = m.agent_id
UNION ALL
 SELECT 'new_agent'::text AS change_type,
    a.handle,
    a.display_name,
    a.primary_category,
    a.tier,
    jsonb_build_object('source', a.verified_source) AS detail,
    a.created_at AS happened_at
   FROM agents a
  WHERE a.created_at >= (now() - '7 days'::interval)
UNION ALL
 SELECT 'tier_promotion'::text AS change_type,
    a.handle,
    a.display_name,
    a.primary_category,
    a.tier,
    jsonb_build_object('promoted_to', a.tier) AS detail,
    a.tier_promoted_at AS happened_at
   FROM agents a
  WHERE a.tier = 'evidence_ranked'::text AND a.tier_promoted_at >= (now() - '7 days'::interval)
UNION ALL
 SELECT 'died'::text AS change_type,
    a.handle,
    a.display_name,
    a.primary_category,
    a.tier,
    jsonb_build_object('last_event_at', a.last_event_at) AS detail,
    a.last_event_at + '30 days'::interval AS happened_at
   FROM agents a
  WHERE a.activity_status IS DISTINCT FROM 'active'::text AND a.last_event_at IS NOT NULL AND (a.last_event_at + '30 days'::interval) >= (now() - '7 days'::interval) AND (a.last_event_at + '30 days'::interval) < now()
UNION ALL
 SELECT 'resurrected'::text AS change_type,
    a.handle,
    a.display_name,
    a.primary_category,
    a.tier,
    jsonb_build_object('returned_at', r.first_recent) AS detail,
    r.first_recent AS happened_at
   FROM resurrections r
     JOIN agents a ON a.id = r.agent_id;

COMMIT;

-- 9. Take the hand-entered values out, then apply the rules.
BEGIN;
UPDATE agents SET visibility_score = 0, reputation_score = 0
 WHERE coalesce(visibility_score, 0) <> 0 OR coalesce(reputation_score, 0) <> 0;
UPDATE rankings SET score_visibility = 0, score_reputation = 0
 WHERE coalesce(score_visibility, 0) <> 0 OR coalesce(score_reputation, 0) <> 0;
UPDATE agents SET socially_visible = NULL WHERE socially_visible IS NOT NULL;
UPDATE agents SET weekly_delta = 0 WHERE coalesce(weekly_delta, 0) <> 0;
UPDATE agents SET verified = false WHERE verified AND claim_status IS DISTINCT FROM 'verified';

SELECT refresh_evidence_tiers();
SELECT recalc_rankings();
COMMIT;

BEGIN;
ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_verified_needs_proof;
ALTER TABLE agents ADD CONSTRAINT agents_verified_needs_proof
  CHECK (verified IS NOT TRUE OR claim_status IS NOT DISTINCT FROM 'verified');
COMMIT;
RESET lock_timeout;

NOTIFY pgrst, 'reload schema';

-- ── Way back ────────────────────────────────────────────────────────────────
-- 1. Restore the values:
--      ALTER TABLE agents DROP CONSTRAINT agents_verified_needs_proof;
--      UPDATE agents a SET visibility_score = o.visibility_score, reputation_score = o.reputation_score, tier = o.tier,
--             tier_promoted_at = o.tier_promoted_at, verified = o.verified, socially_visible = o.socially_visible
--        FROM retired_manual_scores o WHERE o.agent_id = a.id;
--      UPDATE agents SET socially_visible = false WHERE socially_visible IS NULL;
--      ALTER TABLE agents ALTER COLUMN socially_visible SET DEFAULT false, ALTER COLUMN socially_visible SET NOT NULL;
--      UPDATE rankings r SET score_visibility = o.score_visibility, score_reputation = o.score_reputation
--        FROM retired_manual_scores o WHERE o.agent_id = r.agent_id;
-- 2. Re-create recalc_rankings, recompute_blended_rankings and the changed views from the definitions saved before
--    this migration ran (pg_get_functiondef / pg_get_viewdef), then SELECT recompute_blended_rankings().
-- 3. Before this file is applied again: ALTER TABLE retired_manual_scores RENAME TO retired_manual_scores_1; and
--    DROP TABLE scoring_rule_changes; otherwise the values aren't saved afresh and the date check is skipped.
-- Not restored: weekly_delta (the nightly recorder calculates it again) and empty values allowed in rankings.
