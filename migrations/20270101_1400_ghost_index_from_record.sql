-- 20270101_1400_ghost_index_from_record.sql
--
-- The Ghost Index (v2.0) is now the daily record itself: the share of its rows that are active, inactive and unknown.
-- Until now the view had its own rule, which counted `activity_status = 'active'`. That label was set by hand once and
-- never turned off, so the index said about 52% while the corrected record says about 38% active and 18% unknown.
-- The rule stays in one place: activityOf() in src/lib/activity.js writes is_alive every night (NULL = unknown), and
-- anyone can recompute the three shares from /api/verify/rows, which the fingerprint on Base covers.
--
-- 1. ghost_index_daily gets the three shares. Old values are not touched:
--    liveness_score, counts and methodology_version of past days stay as they were published.
-- 2. The shares are filled in for the days whose record already follows the corrected rule (from 27 December 2026).
-- 3. ghost_index_live reads the newest day of the record. `ghost_agents` now means inactive only.
--
-- Order: this file, then the site (its page and API read the new columns), then the new ghost-index-worker.mjs before
-- 23:50 UTC of the same day, because the old one would label the new values v1.0.
-- Repeatable. Way back: run section 2 of 20260618_1500_ghost_index_github_liveness.sql after DROP VIEW ghost_index_live,
-- then ALTER TABLE ghost_index_daily DROP COLUMN active_pct, DROP COLUMN inactive_pct, DROP COLUMN unknown_pct;

BEGIN;

ALTER TABLE ghost_index_daily
  ADD COLUMN IF NOT EXISTS active_pct   NUMERIC(5,1),
  ADD COLUMN IF NOT EXISTS inactive_pct NUMERIC(5,1),
  ADD COLUMN IF NOT EXISTS unknown_pct  NUMERIC(5,1);

UPDATE ghost_index_daily g
SET active_pct = r.active_pct, inactive_pct = r.inactive_pct, unknown_pct = r.unknown_pct
FROM (
  SELECT snapshot_date,
         round(100.0 * count(*) FILTER (WHERE is_alive IS TRUE)  / count(*), 1) AS active_pct,
         round(100.0 * count(*) FILTER (WHERE is_alive IS FALSE) / count(*), 1) AS inactive_pct,
         round(100.0 * count(*) FILTER (WHERE is_alive IS NULL)  / count(*), 1) AS unknown_pct
  FROM agent_snapshots
  WHERE snapshot_date >= DATE '2026-12-27' AND activity_rule = 2
  GROUP BY snapshot_date
) r
WHERE g.snapshot_date = r.snapshot_date AND g.active_pct IS NULL;

DROP VIEW IF EXISTS ghost_index_live;
CREATE VIEW ghost_index_live AS
WITH record AS (
  SELECT s.snapshot_date, s.is_alive, a.primary_category, a.tier
  FROM agent_snapshots s
  LEFT JOIN agents a ON a.id = s.agent_id
  WHERE s.snapshot_date = (SELECT max(snapshot_date) FROM agent_snapshots)
    AND s.activity_rule = 2
), by_category AS (
  SELECT primary_category,
         count(*)                                 AS total,
         count(*) FILTER (WHERE is_alive IS TRUE)  AS alive,
         count(*) FILTER (WHERE is_alive IS FALSE) AS inactive,
         count(*) FILTER (WHERE is_alive IS NULL)  AS unknown
  FROM record
  WHERE primary_category IS NOT NULL
  GROUP BY primary_category
)
SELECT
  max(snapshot_date)                                                       AS snapshot_date,
  count(*)::int                                                            AS total_agents,
  (count(*) FILTER (WHERE is_alive IS TRUE))::int                          AS alive_agents,
  (count(*) FILTER (WHERE is_alive IS FALSE))::int                         AS ghost_agents,
  round(100.0 * count(*) FILTER (WHERE is_alive IS TRUE)  / count(*), 1)   AS liveness_score,
  round(100.0 * count(*) FILTER (WHERE is_alive IS TRUE)  / count(*), 1)   AS active_pct,
  round(100.0 * count(*) FILTER (WHERE is_alive IS FALSE) / count(*), 1)   AS inactive_pct,
  round(100.0 * count(*) FILTER (WHERE is_alive IS NULL)  / count(*), 1)   AS unknown_pct,
  (SELECT jsonb_object_agg(primary_category, jsonb_build_object(
     'total', total, 'alive', alive,
     'liveness', round(100.0 * alive / total, 1),
     'inactive', round(100.0 * inactive / total, 1),
     'unknown',  round(100.0 * unknown / total, 1)))
   FROM by_category)                                                       AS category_breakdown,
  (count(*) FILTER (WHERE tier = 'evidence_ranked'))::int                  AS evidence_ranked,
  (count(*) FILTER (WHERE tier = 'indexed'))::int                          AS indexed_only,
  'v2.0'::text                                                             AS methodology_version,
  now()                                                                    AS computed_at
FROM record
HAVING count(*) > 0;

-- It counts agents, so only our own server reads it.
REVOKE ALL ON ghost_index_live FROM PUBLIC, anon, authenticated;
GRANT SELECT ON ghost_index_live TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
