-- 20261227_1200_repository_names_from_address.sql
--
-- The measuring jobs find a repository by agents.github_full_name; the ranking uses agents.github_url. The two were
-- filled separately, so some agents with a repository address were never measured for the evidence rule (the name was
-- empty), and some were measured on a different or an unreachable repository (names cut at a dot, or a fork).
--
-- After it the name always follows the address, by one rule for every agent. No score, tier or past record is changed
-- here: the jobs measure on their next run, and the evidence rule decides after that.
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
BEGIN
  IF github_name_of(NEW.github_url) IS NOT NULL
     AND lower(github_name_of(NEW.github_url)) IS DISTINCT FROM lower(NEW.github_full_name) THEN
    NEW.github_full_name := github_name_of(NEW.github_url);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS agents_repository_name ON agents;
CREATE TRIGGER agents_repository_name
  BEFORE INSERT OR UPDATE OF github_url, github_full_name ON agents
  FOR EACH ROW EXECUTE FUNCTION agents_repository_name();

COMMIT;
RESET lock_timeout;

-- Way back:
--   DROP TRIGGER agents_repository_name ON agents;
--   UPDATE agents a SET github_full_name = o.github_full_name, github_repo_url = o.github_repo_url
--     FROM retired_repository_names o WHERE o.agent_id = a.id;
