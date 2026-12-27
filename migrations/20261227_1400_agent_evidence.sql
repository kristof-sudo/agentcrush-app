-- 20261227_1400_agent_evidence.sql
--
-- What public sources say about a project, one row per agent and day it was read.
-- Written by runtime/evidence/collect.mjs. Read only by our own server, which decides what to show.
--
-- A NULL part means "could not be read that day", never "none". Rows are not changed after their day:
-- the job may only insert, and a second run on the same day skips agents it already read.
--
-- New objects only; nothing existing is touched, and no rank, score or verdict reads this yet. Way back:
--   DROP VIEW agent_evidence_latest; DROP TABLE agent_evidence;

SET lock_timeout = '3s';
BEGIN;

CREATE TABLE IF NOT EXISTS agent_evidence (
  agent_id    UUID        NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
  read_on     DATE        NOT NULL DEFAULT CURRENT_DATE,
  read_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  repo_asked  TEXT        NOT NULL,  -- the agent's repository when it was read. A reading counts only while this is still its repository.
  repo        JSONB,      -- archived, owner, verified by GitHub, commits per month, releases; {"missing": true} if gone
  issues      JSONB,      -- opened 30 to 120 days ago: answered or closed within 14 days
  advisories  JSONB,      -- security advisories published by the project on GitHub
  packages    JSONB       NOT NULL DEFAULT '[]',  -- PyPI and npm: status, releases, build record, known problems (OSV)
  errors      JSONB       NOT NULL DEFAULT '[]',  -- why a part is NULL
  PRIMARY KEY (agent_id, read_on)
);

CREATE OR REPLACE VIEW agent_evidence_latest WITH (security_invoker = true) AS
SELECT DISTINCT ON (agent_id) * FROM agent_evidence ORDER BY agent_id, read_on DESC;

-- New tables here get full rights for the public API roles by default.
ALTER TABLE agent_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agent_evidence, agent_evidence_latest FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON agent_evidence TO service_role;
GRANT SELECT ON agent_evidence_latest TO service_role;

COMMIT;
