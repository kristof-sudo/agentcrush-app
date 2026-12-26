-- 20261226_1000_activity_rule.sql
--
-- The daily "active" flag (agent_snapshots.is_alive) never changed for any agent between
-- 2026-06-26 and 2026-12-26. It was derived from agents.activity_status, a label no job updates,
-- and agents.last_event_at, which nothing has written since July. See src/lib/activity.js.
--
-- 1. activity_rule marks rows whose is_alive was written by the corrected rule (value 2).
--    NULL = older row holding the frozen flag.
-- 2. activity_rebuilt holds the real answer for older rows, worked out from the push dates that
--    github_repo_snapshots stored at the time. NULL = nothing was stored that day.
--
-- is_alive, rank and score of existing rows are NOT touched: they are the inputs of each day's
-- published Merkle root, and changing them would break verification.
--
-- Apply BEFORE deploying the code that selects these columns. Safe to re-run.
-- Way back: deploy the previous code, re-run section 2 of 20260613_1100_agent_reliability.sql
--   (the view uses the new columns, so it goes first), then
--   ALTER TABLE agent_snapshots DROP COLUMN activity_rule, DROP COLUMN activity_rebuilt;

-- Two transactions on purpose. The ALTER needs an exclusive lock for an instant and gives up after
-- 3 seconds instead of queueing every reader behind it. The slow UPDATE then runs without that
-- lock, so pages and the API keep reading the table meanwhile.

BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE agent_snapshots
  ADD COLUMN IF NOT EXISTS activity_rule    SMALLINT,
  ADD COLUMN IF NOT EXISTS activity_rebuilt BOOLEAN;
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';

-- Latest repository reading of each agent and UTC day, judged with the same 30-day window.
-- Every day is compared with the reading taken that day, never with later knowledge.
UPDATE agent_snapshots s
SET activity_rebuilt = g.active
FROM (
  SELECT DISTINCT ON (agent_id, (snapshot_time AT TIME ZONE 'UTC')::date)
         agent_id,
         (snapshot_time AT TIME ZONE 'UTC')::date          AS day,
         pushed_at >= snapshot_time - INTERVAL '30 days'   AS active
  FROM github_repo_snapshots
  WHERE pushed_at IS NOT NULL
  ORDER BY agent_id, (snapshot_time AT TIME ZONE 'UTC')::date, snapshot_time DESC
) g
WHERE s.agent_id = g.agent_id
  AND s.snapshot_date = g.day
  AND s.activity_rule IS NULL
  AND s.activity_rebuilt IS DISTINCT FROM g.active;

-- Same columns as before, so CREATE OR REPLACE keeps grants and consumers.
CREATE OR REPLACE VIEW agent_reliability_v1 AS
WITH readings AS (
  SELECT agent_id, snapshot_date,
         CASE WHEN activity_rule = 2 THEN is_alive ELSE activity_rebuilt END AS active
  FROM agent_snapshots
), windows AS (
  SELECT
    r.agent_id,
    COUNT(*) FILTER (WHERE r.active IS NOT NULL AND r.snapshot_date > CURRENT_DATE - 30) AS tracked_30d,
    COUNT(*) FILTER (WHERE r.active IS TRUE     AND r.snapshot_date > CURRENT_DATE - 30) AS alive_30d,
    COUNT(*) FILTER (WHERE r.active IS NOT NULL AND r.snapshot_date > CURRENT_DATE - 90) AS tracked_90d,
    COUNT(*) FILTER (WHERE r.active IS TRUE     AND r.snapshot_date > CURRENT_DATE - 90) AS alive_90d,
    MAX(r.snapshot_date) FILTER (WHERE r.active IS TRUE)                                 AS last_alive_date
  FROM readings r
  GROUP BY r.agent_id
), signals AS (
  SELECT id AS agent_id,
         GREATEST(github_pushed_at, last_event_at) AS last_signal_at,
         github_url IS NOT NULL AND github_pushed_at IS NOT NULL
           AND github_checked_at > NOW() - INTERVAL '7 days' AS watched
  FROM agents
)
SELECT
  a.id            AS agent_id,
  a.handle,
  a.display_name,
  a.primary_category,
  a.tier,
  -- Mirrors activityOf() in src/lib/activity.js. NULL = unknown.
  CASE WHEN g.last_signal_at > NOW() - INTERVAL '30 days' THEN TRUE
       WHEN g.watched THEN FALSE END                                                      AS currently_alive,
  FLOOR(EXTRACT(EPOCH FROM (NOW() - g.last_signal_at)) / 86400)::int                      AS days_since_active,
  COALESCE(w.tracked_30d, 0) AS days_tracked_30d,
  COALESCE(w.alive_30d, 0)   AS days_alive_30d,
  CASE WHEN COALESCE(w.tracked_30d,0) > 0
       THEN ROUND(w.alive_30d::numeric / w.tracked_30d * 100, 1) END                      AS reliability_30d,
  COALESCE(w.tracked_90d, 0) AS days_tracked_90d,
  CASE WHEN COALESCE(w.tracked_90d,0) > 0
       THEN ROUND(w.alive_90d::numeric / w.tracked_90d * 100, 1) END                      AS reliability_90d,
  w.last_alive_date,
  CASE
    WHEN COALESCE(w.tracked_30d,0) >= 28 THEN 'full'
    WHEN COALESCE(w.tracked_30d,0) >= 7  THEN 'partial'
    ELSE 'building'
  END AS coverage
FROM agents a
JOIN signals g ON g.agent_id = a.id
LEFT JOIN windows w ON w.agent_id = a.id;

COMMIT;

NOTIFY pgrst, 'reload schema';
