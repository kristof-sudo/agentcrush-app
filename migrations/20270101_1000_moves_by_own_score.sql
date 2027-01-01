-- 20270101_1000_moves_by_own_score.sql
--
-- When a few agents climb past a group of others, everyone in that group drops by the same few places. On 1 January six
-- agents climbed, and more than 100 others were listed as "down" although nothing about them had changed. The changes
-- view now lists a rank move only if the agent's own score moved in the same direction. If one
-- of the two scores is missing, the move is left out. Otherwise the view is the same as
-- in 20261227_0100_same_scoring_rules.sql. Ranks, scores and daily records are not touched. Safe to run again.
--
-- Way back: run the CREATE OR REPLACE VIEW changes_today_v1 statement of 20261227_0100_same_scoring_rules.sql.

BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE VIEW changes_today_v1 AS
WITH rank_pairs AS (
         SELECT s.agent_id,
            s.snapshot_date,
            s.rank,
            s.score,
            lag(s.rank) OVER (PARTITION BY s.agent_id ORDER BY s.snapshot_date) AS prev_rank,
            lag(s.score) OVER (PARTITION BY s.agent_id ORDER BY s.snapshot_date) AS prev_score,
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
            -- moved by its own doing: a lower place counts only with a lower score, a higher place only with a higher one
            AND sign(rank_pairs.score - rank_pairs.prev_score) = sign(rank_pairs.prev_rank - rank_pairs.rank)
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

-- CREATE OR REPLACE keeps the rights. Stated here so that the file also works after a DROP.
GRANT SELECT ON changes_today_v1 TO anon, authenticated;

COMMIT;
