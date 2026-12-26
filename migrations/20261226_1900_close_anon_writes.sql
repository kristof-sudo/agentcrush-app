-- 20261226_1900_close_anon_writes.sql
--
-- Two older objects still carry the full rights that new objects in this database give the public API
-- roles. The view can be written through, and it runs with its owner's rights, so row level security on
-- `agents` does not stop a change or delete. nginx refuses public writes to the database API, which
-- was the only protection. Reading the view keeps working.
--
-- Safe to re-run. Way back:
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE ON agent_endpoint_uptime_v1 TO anon, authenticated;
--   GRANT EXECUTE ON FUNCTION process_relationship_signals() TO PUBLIC, anon, authenticated;

BEGIN;
SET LOCAL lock_timeout = '3s';

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON agent_endpoint_uptime_v1 FROM PUBLIC, anon, authenticated;

-- Not in the migrations of this repository, only in the database. service_role keeps its own right.
DO $$
BEGIN
  IF to_regprocedure('public.process_relationship_signals()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.process_relationship_signals() TO service_role;
    REVOKE ALL ON FUNCTION public.process_relationship_signals() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

COMMIT;
