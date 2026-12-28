-- 20261227_1200_repository_names_from_address.sql
--
-- The measuring jobs find a repository by agents.github_full_name; the ranking uses agents.github_url. The two were
-- filled separately, so some agents with a repository address were never measured for the evidence rule (the name was
-- empty), and some were measured on a different or an unreachable repository (names cut at a dot, or a fork).
--
-- After it the name always follows the address, by one rule for every agent, and only readings of the agent's current
-- repository count: for its evidence, its GitHub and documentation scores, its packages and its news. Entries that point
-- to one repository share its stars and forks in the GitHub score, as they already do in the overall rank.
--
-- No tier or past record is changed here: the jobs measure on their next run, and the evidence rule decides after that.
--
-- Repeatable. Needs nothing. Way back: the last lines of this file.

SET lock_timeout = '3s';
BEGIN;

CREATE OR REPLACE FUNCTION github_name_of(url text)
RETURNS text
LANGUAGE sql IMMUTABLE
AS $$
  -- owner/repository from a GitHub address, or NULL if it names no repository
  SELECT m[1] || '/' || regexp_replace(m[2], '\.git$', '')
    FROM regexp_match(url, '^https?://(?:www\.)?github\.com/([A-Za-z0-9-]+)/([A-Za-z0-9._-]+)', 'i') AS m
$$;

CREATE TABLE IF NOT EXISTS retired_repository_names AS
SELECT id AS agent_id, handle, github_url, github_full_name, github_repo_url, now() AS retired_at
  FROM agents
 WHERE github_name_of(github_url) IS NOT NULL
   AND lower(github_name_of(github_url)) IS DISTINCT FROM lower(github_full_name);
ALTER TABLE retired_repository_names ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON retired_repository_names FROM PUBLIC, anon, authenticated;

-- github_repo_url is refilled by the GitHub job
UPDATE agents
   SET github_full_name = github_name_of(github_url), github_repo_url = NULL
 WHERE github_name_of(github_url) IS NOT NULL
   AND lower(github_name_of(github_url)) IS DISTINCT FROM lower(github_full_name);

CREATE OR REPLACE FUNCTION agents_repository_name()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  wanted text := github_name_of(NEW.github_url);
BEGIN
  IF wanted IS NOT NULL AND lower(wanted) IS DISTINCT FROM lower(NEW.github_full_name) THEN
    NEW.github_full_name := wanted;
  ELSIF wanted IS NULL AND TG_OP = 'UPDATE' AND NEW.github_url IS DISTINCT FROM OLD.github_url THEN
    NEW.github_full_name := NULL;  -- the address was removed
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS agents_repository_name ON agents;
CREATE TRIGGER agents_repository_name
  BEFORE INSERT OR UPDATE OF github_url, github_full_name ON agents
  FOR EACH ROW EXECUTE FUNCTION agents_repository_name();

-- Only readings of the agent's current repository count. Stars and forks of a shared repository are split.
CREATE OR REPLACE VIEW agent_score_v2_github AS
WITH repo AS (
         -- entries that point to one repository share its stars and forks, as in the overall rank
         SELECT id, lower(github_full_name) AS name,
            count(*) FILTER (WHERE status = 'active' AND tier IS DISTINCT FROM 'archived')
              OVER (PARTITION BY lower(github_full_name)) AS sharing
           FROM agents
          WHERE github_full_name IS NOT NULL
        ), latest AS (
         SELECT DISTINCT ON (s.agent_id) s.agent_id,
            s.stars,
            s.forks,
            s.pushed_at,
            s.last_release_tag,
            repo.sharing
           FROM github_repo_snapshots s
             JOIN repo ON repo.id = s.agent_id AND repo.name = lower(s.github_full_name)
          ORDER BY s.agent_id, s.snapshot_time DESC, s.id DESC
        ), pts AS (
         SELECT latest.agent_id,
            latest.stars,
            latest.forks,
            latest.pushed_at,
            latest.last_release_tag,
            LEAST(60.0, round(ln(1::numeric + COALESCE(latest.stars, 0)::numeric / GREATEST(latest.sharing, 1)) / ln(50001::numeric) * 60::numeric, 2)) AS stars_pts,
            LEAST(20.0, round(ln(1::numeric + COALESCE(latest.forks, 0)::numeric / GREATEST(latest.sharing, 1)) / ln(10001::numeric) * 20::numeric, 2)) AS forks_pts,
                CASE
                    WHEN latest.pushed_at >= (now() - '30 days'::interval) THEN 15.0
                    WHEN latest.pushed_at >= (now() - '90 days'::interval) THEN 8.0
                    WHEN latest.pushed_at >= (now() - '365 days'::interval) THEN 3.0
                    ELSE 0.0
                END AS recency_pts,
                CASE
                    WHEN latest.last_release_tag IS NOT NULL THEN 5.0
                    ELSE 0.0
                END AS release_pts
           FROM latest
        )
 SELECT agent_id,
    stars,
    forks,
    pushed_at,
    last_release_tag,
    stars_pts,
    forks_pts,
    recency_pts,
    release_pts,
    LEAST(100.0, GREATEST(0.0, stars_pts + forks_pts + recency_pts + release_pts)) AS github_score
   FROM pts;

CREATE OR REPLACE VIEW agent_docs_quality_latest AS
WITH ranked AS (
  SELECT
    agent_docs_quality_signals.*,
    ROW_NUMBER() OVER (
      PARTITION BY agent_docs_quality_signals.agent_id
      ORDER BY agent_docs_quality_signals.snapshot_date DESC, agent_docs_quality_signals.observed_at DESC,
               agent_docs_quality_signals.created_at DESC
    ) AS rn
  FROM agent_docs_quality_signals
  JOIN agents a ON a.id = agent_docs_quality_signals.agent_id
   AND lower(a.github_full_name) = lower(agent_docs_quality_signals.github_full_name)
)
SELECT
  agent_id,
  github_full_name,
  github_repo_url,
  website_url,
  snapshot_date,
  observed_at,
  default_branch,
  repo_pushed_at,
  last_release_tag,
  last_release_published_at,
  docs_quality_score,
  docs_quality_tier,
  score_components,
  readme_exists,
  readme_bytes,
  has_install_section,
  has_usage_section,
  has_api_or_config_section,
  has_run_or_demo_command,
  has_docs_dir,
  docs_file_count,
  has_examples_dir,
  examples_file_count,
  has_package_json,
  has_pyproject_toml,
  has_license,
  license_name,
  has_security_md,
  has_changelog,
  mentions_agent_concepts,
  mentions_llm_concepts,
  has_external_docs_link,
  evidence,
  errors,
  raw,
  updated_at
FROM ranked
WHERE rn = 1;

CREATE OR REPLACE VIEW agent_package_mapping_latest AS
WITH ranked AS (
  SELECT
    agent_package_mapping_signals.*,
    ROW_NUMBER() OVER (
      PARTITION BY agent_package_mapping_signals.agent_id, agent_package_mapping_signals.registry, agent_package_mapping_signals.package_name
      ORDER BY agent_package_mapping_signals.snapshot_date DESC, agent_package_mapping_signals.observed_at DESC, agent_package_mapping_signals.created_at DESC
    ) AS rn,
    -- a new reading replaces the package an earlier one found, also when the name changed
    max(agent_package_mapping_signals.snapshot_date) OVER (
      PARTITION BY agent_package_mapping_signals.agent_id, agent_package_mapping_signals.registry
    ) AS newest_reading
  FROM agent_package_mapping_signals
  JOIN agents a ON a.id = agent_package_mapping_signals.agent_id
   AND lower(a.github_full_name) = lower(agent_package_mapping_signals.github_full_name)
)
SELECT
  agent_id,
  registry,
  package_name,
  package_version,
  mapping_status,
  confidence,
  match_reason,
  warning,
  evidence_source,
  github_full_name,
  github_repo_url,
  website_url,
  registry_url,
  package_homepage,
  package_repository_url,
  registry_exists,
  name_matches_repo,
  repo_url_matches_registry_metadata,
  homepage_matches_agent,
  observed_at,
  snapshot_date,
  updated_at
FROM ranked
WHERE rn = 1 AND snapshot_date = newest_reading;

-- News compares two readings of the same repository, never the old one with the new one. Only the join is new.
CREATE OR REPLACE FUNCTION public.process_github_signals()
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
declare
  r record;
  v_count integer := 0;
  v_vis integer;
  v_rep integer;
begin
  for r in
    with ranked as (
      select
        s.*,
        row_number() over (
          partition by s.agent_id
          order by s.snapshot_time desc, s.id desc
        ) as rn
      from github_repo_snapshots s
      join agents a on a.id = s.agent_id and lower(a.github_full_name) = lower(s.github_full_name)
    ),
    pairs as (
      select
        l.agent_id,
        l.id as latest_snapshot_id,
        l.github_full_name,
        l.snapshot_time as latest_snapshot_time,
        l.stars as latest_stars,
        l.forks as latest_forks,
        l.open_issues as latest_open_issues,
        l.watchers as latest_watchers,
        l.default_branch as latest_default_branch,
        l.pushed_at as latest_pushed_at,
        l.last_release_tag as latest_release_tag,
        l.last_release_published_at as latest_release_published_at,
        l.raw as latest_raw,
        p.id as prev_snapshot_id,
        p.snapshot_time as prev_snapshot_time,
        p.stars as prev_stars,
        p.forks as prev_forks,
        p.open_issues as prev_open_issues,
        p.watchers as prev_watchers,
        p.default_branch as prev_default_branch,
        p.pushed_at as prev_pushed_at,
        p.last_release_tag as prev_release_tag,
        p.last_release_published_at as prev_release_published_at,
        gs.last_snapshot_id as state_last_snapshot_id
      from ranked l
      join ranked p
        on l.agent_id = p.agent_id
       and l.rn = 1
       and p.rn = 2
      left join github_signal_state gs
        on gs.agent_id = l.agent_id
      where l.rn = 1
        and (gs.last_snapshot_id is null or gs.last_snapshot_id <> l.id)
    )
    select *
    from pairs
  loop
    -- dev_activity: repo pushed_at moved forward
    if r.latest_pushed_at is not null
       and (r.prev_pushed_at is null or r.latest_pushed_at > r.prev_pushed_at) then

      select default_delta_visibility, default_delta_reputation
      into v_vis, v_rep
      from canon_event_catalog
      where event_key = 'dev_activity'
      limit 1;

      insert into events (
        id,
        agent_id,
        event_type,
        delta_visibility,
        delta_reputation,
        metadata,
        applied_by,
        created_at
      )
      values (
        gen_random_uuid(),
        r.agent_id,
        'dev_activity',
        coalesce(v_vis, 3),
        coalesce(v_rep, 1),
        jsonb_build_object(
          'source', 'github',
          'github_full_name', r.github_full_name,
          'prev_pushed_at', r.prev_pushed_at,
          'latest_pushed_at', r.latest_pushed_at,
          'latest_snapshot_id', r.latest_snapshot_id
        ),
        'github_signal_engine',
        now()
      );

      v_count := v_count + 1;
    end if;

    -- repo_star_growth: stars increased
    if coalesce(r.latest_stars, 0) > coalesce(r.prev_stars, 0) then

      select default_delta_visibility, default_delta_reputation
      into v_vis, v_rep
      from canon_event_catalog
      where event_key = 'repo_star_growth'
      limit 1;

      insert into events (
        id,
        agent_id,
        event_type,
        delta_visibility,
        delta_reputation,
        metadata,
        applied_by,
        created_at
      )
      values (
        gen_random_uuid(),
        r.agent_id,
        'repo_star_growth',
        coalesce(v_vis, 4),
        coalesce(v_rep, 1),
        jsonb_build_object(
          'source', 'github',
          'github_full_name', r.github_full_name,
          'prev_stars', r.prev_stars,
          'latest_stars', r.latest_stars,
          'star_delta', coalesce(r.latest_stars, 0) - coalesce(r.prev_stars, 0),
          'latest_snapshot_id', r.latest_snapshot_id
        ),
        'github_signal_engine',
        now()
      );

      v_count := v_count + 1;
    end if;

    -- repo_release: release tag changed
    if r.latest_release_tag is not null
       and r.latest_release_tag is distinct from r.prev_release_tag then

      select default_delta_visibility, default_delta_reputation
      into v_vis, v_rep
      from canon_event_catalog
      where event_key = 'repo_release'
      limit 1;

      insert into events (
        id,
        agent_id,
        event_type,
        delta_visibility,
        delta_reputation,
        metadata,
        applied_by,
        created_at
      )
      values (
        gen_random_uuid(),
        r.agent_id,
        'repo_release',
        coalesce(v_vis, 6),
        coalesce(v_rep, 2),
        jsonb_build_object(
          'source', 'github',
          'github_full_name', r.github_full_name,
          'prev_release_tag', r.prev_release_tag,
          'latest_release_tag', r.latest_release_tag,
          'latest_release_published_at', r.latest_release_published_at,
          'latest_snapshot_id', r.latest_snapshot_id
        ),
        'github_signal_engine',
        now()
      );

      v_count := v_count + 1;
    end if;

    insert into github_signal_state (
      agent_id,
      last_snapshot_id,
      last_processed_at,
      created_at,
      updated_at
    )
    values (
      r.agent_id,
      r.latest_snapshot_id,
      now(),
      now(),
      now()
    )
    on conflict (agent_id) do update
    set
      last_snapshot_id = excluded.last_snapshot_id,
      last_processed_at = excluded.last_processed_at,
      updated_at = now();
  end loop;

  return v_count;
end;
$function$
;

COMMIT;
RESET lock_timeout;

-- Way back: the earlier definitions of the three views and process_github_signals() are in the server backup taken before
-- this file is applied (repo-names-before-20261227.sql). Restore them, then run the lines below. Addresses that the
-- GitHub job has updated after a rename stay updated.
--   DROP TRIGGER agents_repository_name ON agents;
--   UPDATE agents a SET github_full_name = o.github_full_name, github_repo_url = o.github_repo_url
--     FROM retired_repository_names o WHERE o.agent_id = a.id;
