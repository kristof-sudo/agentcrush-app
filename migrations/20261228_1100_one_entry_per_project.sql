-- 20261228_1100_one_entry_per_project.sql
--
-- 18 projects have two entries for one repository, mostly because we added the project again after it was renamed.
-- Seventeen of them take up two ranks, and the eighteenth has only archived entries. Each project keeps one entry.
--
-- The same rule for all of them: keep the entry with the most recorded days, because past days are never moved from one
-- entry to another. With equally many days, keep the entry named after the repository's current address.
-- Counted on 2026-12-28. The entries of modelcontextprotocol/servers are different tools in one repository: not touched.
--
-- Needs the site to answer for an archived copy with the current entry (currentEntry() in src/lib/agent-address.js),
-- otherwise the archived names get a "reject". Safe to run again.

BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS retired_duplicate_entries (
  agent_id     uuid PRIMARY KEY REFERENCES agents (id),
  handle       text NOT NULL,
  kept_handle  text NOT NULL,          -- the entry that stays; the same as handle for the entry itself
  tier         text,                   -- values before this file ran
  tier_promoted_at timestamptz,
  display_name text,
  bio          text,
  retired_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE retired_duplicate_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON retired_duplicate_entries FROM PUBLIC, anon, authenticated;

CREATE TEMP TABLE pair ON COMMIT DROP AS
SELECT k.id AS kept_id, k.handle::text AS kept, o.id AS old_id, o.handle::text AS old
FROM (VALUES
  ('2fastlabs_agent_squad',              'awslabs_agent_squad'),
  ('aaif_goose_goose',                   'block_goose'),
  ('ai_sns_ai_sns',                      'ai_sns_openclaw_hermes_agent_network'),
  ('areal_project_areal',                'inclusionai_areal'),
  ('chatlab_chatlab',                    'hellodigua_chatlab'),
  ('dmtrkovalenko_fff',                  'dmtrkovalenko_fff_nvim'),
  ('earendil_works_pi',                  'badlogic_pi_mono'),
  ('google_sam',                         'google_agentmesh'),
  ('kimyx0207_ai_coding_guide_zh',       'kimyx0207_claude_code_x_openclaw_guide_zh'),
  ('mokksy_ai_mocks',                    'mokksy_mokksy'),
  ('always_further_agentup',             'nolabs_ai_agentup'),
  ('open_multi_agent_open_multi_agent',  'jackchen_me_open_multi_agent'),
  ('openclaw_peekaboo',                  'steipete_peekaboo'),
  ('teoslayer_pilotprotocol',            'pilot_protocol_pilotprotocol'),
  ('qntx_ra2a',                          'qntx_labs_ra2a'),
  ('solacelabs_solace_agent_mesh',       'solaceproducts_solace_agent_mesh'),
  ('waooai_waoowaoo',                    'saturndec_waoowaoo'),
  ('zhayujie_cowagent',                  'zhayujie_chatgpt_on_wechat')
) AS p (kept, old)
JOIN agents k ON k.handle = p.kept AND k.status = 'active'
JOIN agents o ON o.handle = p.old AND o.status = 'active'
WHERE lower(regexp_replace(k.github_url, '(\.git)?/*$', '')) = lower(regexp_replace(o.github_url, '(\.git)?/*$', ''));

-- A repository may have been renamed or an entry claimed since the list was made. Then nothing changes.
DO $$
BEGIN
  IF (SELECT count(*) FROM pair) <> 18 THEN
    RAISE EXCEPTION 'expected 18 pairs with the same repository, found %', (SELECT count(*) FROM pair);
  END IF;
  IF EXISTS (SELECT 1 FROM agents a JOIN pair p ON a.id = p.old_id WHERE a.claim_status IS DISTINCT FROM 'unclaimed') THEN
    RAISE EXCEPTION 'an entry to be archived has been claimed';
  END IF;
END $$;

INSERT INTO retired_duplicate_entries (agent_id, handle, kept_handle, tier, tier_promoted_at, display_name, bio)
SELECT a.id, a.handle, p.kept, a.tier, a.tier_promoted_at, a.display_name, a.bio
FROM pair p JOIN agents a ON a.id IN (p.kept_id, p.old_id)
ON CONFLICT (agent_id) DO NOTHING;

-- Two kept entries still carry the project's old name.
UPDATE agents k SET display_name = o.display_name, bio = coalesce(o.bio, k.bio)
FROM pair p JOIN agents o ON o.id = p.old_id
WHERE k.id = p.kept_id AND p.kept IN ('google_sam', 'mokksy_ai_mocks')
  AND k.display_name IS DISTINCT FROM o.display_name;

UPDATE agents k SET website_url = o.website_url
FROM pair p JOIN agents o ON o.id = p.old_id
WHERE k.id = p.kept_id AND k.website_url IS NULL AND o.website_url IS NOT NULL;

UPDATE agents a SET tier = 'archived', tier_promoted_at = NULL
FROM pair p WHERE a.id = p.old_id AND a.tier IS DISTINCT FROM 'archived';

-- Only dmtrkovalenko_fff. The evidence rule gives it its level at the next weekly run.
UPDATE agents a SET tier = 'indexed'
FROM pair p WHERE a.id = p.kept_id AND a.tier = 'archived';

-- The kept entries no longer share their repository's stars with a second entry, and everyone below an archived entry
-- moves up. That is our change, so the changes list shows no rank moves for this day (real ones of the day are left out
-- too). One row per day: if another rule change has the same date, its row does the same job.
INSERT INTO scoring_rule_changes (effective_date, rule, note)
SELECT current_date, 'one-entry-per-project',
       'Second entries of 17 projects archived, one project listed again. The formula did not change. The kept entries no longer share the stars of their repository, and agents below an archived entry moved up.'
WHERE NOT EXISTS (SELECT 1 FROM scoring_rule_changes WHERE rule = 'one-entry-per-project')
ON CONFLICT (effective_date) DO NOTHING;

SELECT recompute_blended_rankings();

COMMIT;

-- ── Way back ────────────────────────────────────────────────────────────────
--   UPDATE agents a SET tier = o.tier, tier_promoted_at = o.tier_promoted_at, display_name = o.display_name, bio = o.bio
--     FROM retired_duplicate_entries o WHERE o.agent_id = a.id;
--   DELETE FROM scoring_rule_changes WHERE rule = 'one-entry-per-project';
--   DROP TABLE retired_duplicate_entries;
--   SELECT recompute_blended_rankings();
--   UPDATE rankings SET score_total = 0 WHERE agent_id = (SELECT id FROM agents WHERE handle = 'dmtrkovalenko_fff');
-- A website copied to a kept entry stays; both entries describe the same project.
