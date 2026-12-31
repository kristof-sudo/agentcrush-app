-- 20261231_1100_api_role_rights.sql
--
-- The API roles `anon` and `authenticated` keep what the site uses: reading. They lose the write rights
-- that this database gave every new object by default, and new objects no longer get any automatically.
-- Row level security and nginx already refuse public writes; this makes the grants say the same.
--
-- From now on a migration that creates a table, view or function must grant what it needs itself, also
-- after DROP + CREATE of an existing view:
--   GRANT SELECT ON <table or view> TO anon, authenticated;      -- only if the public may read it
--   GRANT EXECUTE ON FUNCTION <name>(<args>) TO anon, authenticated;  -- also when a public view calls it
-- `service_role` still gets its rights automatically.
--
-- Run with ON_ERROR_STOP=1. Safe to re-run. It checks its own result and changes nothing if a check fails.
-- Way back: restore the grants saved before it ran (see MIGRATION_LOG.md).

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TEMP TABLE _before ON COMMIT DROP AS
SELECT c.oid, c.relname, r.rolname,
       has_table_privilege(r.rolname, c.oid, 'SELECT') AS can_read
FROM pg_class c CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) r(rolname)
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f');

CREATE TEMP TABLE _service_before ON COMMIT DROP AS
SELECT c.oid, c.relname, p.priv
FROM pg_class c CROSS JOIN (VALUES ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND has_table_privilege('service_role', c.oid, p.priv);

-- 1. Existing tables, views and sequences: reading stays, everything else goes.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- 2. Functions that only the workers call. order_pair, score_confidence_tier and github_name_of stay
--    open: they only compute a value, and views may call them with the reader's rights.
DO $$
DECLARE
  f regprocedure;
  names text[] := ARRAY[
    'alerts_emit', 'alerts_resolve', 'backfill_ecosystem_signals', 'build_ecosystem_signal_from_event',
    'canon_apply_event', 'canon_queue_scene_job', 'canonkeeper_tick', 'claim_copydesk_job',
    'cleanup_old_news', 'create_daily_events', 'process_github_signals', 'process_x_signals',
    'recompute_blended_rankings'];
BEGIN
  FOR f IN SELECT oid::regprocedure FROM pg_proc
           WHERE pronamespace = 'public'::regnamespace AND proname = ANY (names)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_depend d
               WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = f::oid
                 AND d.classid = 'pg_rewrite'::regclass) THEN
      RAISE EXCEPTION 'a view uses %, so closing it could break reading', f;
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

-- 3. New objects made by postgres.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
-- PostgreSQL itself lets everyone run a new function. That can only be taken back for all schemas.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- 4. Check the result, including what a new object really gets.
CREATE TABLE public._rights_probe (id bigserial PRIMARY KEY);
CREATE FUNCTION public._rights_probe_fn() RETURNS int LANGUAGE sql AS 'SELECT 1';

DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(DISTINCT b.relname || ' (' || b.rolname || ')', ', ') INTO bad FROM _before b
  WHERE b.can_read IS DISTINCT FROM has_table_privilege(b.rolname, b.oid, 'SELECT');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'reading changed: %', bad; END IF;

  SELECT string_agg(s.relname || ' ' || s.priv, ', ') INTO bad FROM _service_before s
  WHERE NOT has_table_privilege('service_role', s.oid, s.priv);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'service_role lost: %', bad; END IF;

  SELECT string_agg(DISTINCT c.relname, ', ') INTO bad
  FROM pg_class c CROSS JOIN (VALUES ('anon'), ('authenticated')) r(rolname)
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND has_table_privilege(r.rolname, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'still more than reading: %', bad; END IF;

  IF has_table_privilege('anon', 'public._rights_probe', 'SELECT')
     OR has_sequence_privilege('anon', 'public._rights_probe_id_seq', 'USAGE')
     OR has_function_privilege('anon', 'public._rights_probe_fn()', 'EXECUTE') THEN
    RAISE EXCEPTION 'a new object is still open to anon';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public._rights_probe', 'INSERT')
     AND has_sequence_privilege('service_role', 'public._rights_probe_id_seq', 'USAGE')
     AND has_function_privilege('service_role', 'public._rights_probe_fn()', 'EXECUTE')) THEN
    RAISE EXCEPTION 'service_role no longer gets rights on new objects';
  END IF;
END $$;

DROP FUNCTION public._rights_probe_fn();
DROP TABLE public._rights_probe;

COMMIT;
