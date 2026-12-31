-- 20261231_0900_copies_of_renamed_projects.sql
--
-- From 29 to 31 December our daily job for new agents added copies of twelve entries every morning (names ending in _2,
-- _3, _4). It looks for a project under the name in its source list, and since 28 December our entries carry the name
-- the project has today. scripts/promote-a2a-to-agents.mjs now asks GitHub for the current name first.
--
-- This archives the copies. They stay in the daily records of the days they were listed.
-- Run after 20261228_1100_one_entry_per_project.sql, with the corrected job already on the server. Safe to run again.

BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TEMP TABLE copy ON COMMIT DROP AS
WITH listed AS (
  SELECT id, handle::text AS handle, tier, claim_status, created_at,
         lower(regexp_replace(github_url, '(\.git)?/*$', '')) AS address
    FROM agents WHERE status = 'active' AND github_url IS NOT NULL
), copies AS (
  SELECT c.* FROM listed c
   WHERE c.created_at >= TIMESTAMPTZ '2026-12-28 10:00+00'
     AND c.handle ~ '_[0-9]+$'
     AND EXISTS (SELECT 1 FROM listed o WHERE o.handle = regexp_replace(c.handle, '_[0-9]+$', '')
                                          AND o.address = c.address AND o.created_at < c.created_at)
)
SELECT c.id, c.handle, c.tier, c.claim_status,
       (SELECT string_agg(k.handle, ',') FROM listed k
         WHERE k.address = c.address AND k.tier IS DISTINCT FROM 'archived' AND k.id NOT IN (SELECT id FROM copies)) AS kept
  FROM copies c;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM copy WHERE kept IS NULL OR kept LIKE '%,%') THEN
    RAISE EXCEPTION 'these copies do not have exactly one entry that stays: %',
      (SELECT string_agg(handle, ', ' ORDER BY handle) FROM copy WHERE kept IS NULL OR kept LIKE '%,%');
  END IF;
  IF EXISTS (SELECT 1 FROM copy WHERE claim_status IS DISTINCT FROM 'unclaimed') THEN
    RAISE EXCEPTION 'a copy has been claimed';
  END IF;
END $$;

INSERT INTO retired_duplicate_entries (agent_id, handle, kept_handle, tier, tier_promoted_at, display_name, bio)
SELECT a.id, a.handle, c.kept, a.tier, a.tier_promoted_at, a.display_name, a.bio
FROM copy c JOIN agents a ON a.id = c.id
ON CONFLICT (agent_id) DO NOTHING;

UPDATE agents a SET tier = 'archived', tier_promoted_at = NULL
FROM copy c WHERE a.id = c.id AND a.tier IS DISTINCT FROM 'archived';

-- As in the file before: rank moves of this day come from our clean-up, so the changes list leaves them out.
INSERT INTO scoring_rule_changes (effective_date, rule, note)
SELECT current_date, 'copies-of-renamed-projects',
       'Copies that our own job added from 29 December 2026 archived. The formula did not change. Their projects no longer share stars with the copies, and agents below a copy moved up.'
WHERE EXISTS (SELECT 1 FROM copy WHERE tier IS DISTINCT FROM 'archived')
ON CONFLICT (effective_date) DO NOTHING;

SELECT recompute_blended_rankings();

COMMIT;

-- ── Way back ────────────────────────────────────────────────────────────────
--   UPDATE agents a SET tier = o.tier, tier_promoted_at = o.tier_promoted_at
--     FROM retired_duplicate_entries o WHERE o.agent_id = a.id AND o.handle ~ '_[0-9]+$' AND o.handle <> o.kept_handle;
--   DELETE FROM scoring_rule_changes WHERE rule = 'copies-of-renamed-projects';
--   SELECT recompute_blended_rankings();
