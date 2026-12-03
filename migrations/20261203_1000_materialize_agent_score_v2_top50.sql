-- 20261203_1000_materialize_agent_score_v2_top50.sql
--
-- Why: public.agent_score_v2_top50_public_candidate costs ~7s per query (same on
-- Supabase and on the VPS). Agent pages, OG images, llm-summary routes and MCP
-- query it ~350x/hour (crawlers), so on the 1-vCPU VPS the calls pile up, hit the
-- statement timeout (≈3,000 500s on the night of 2026-12-02→03) and starve the
-- PostgREST pool (504s on agents/rankings/events).
--
-- What: keep the expensive logic as *_live, store its result in a materialized
-- view, and put a thin view with the ORIGINAL name on top, so no caller changes.
-- The one dependent view (agent_score_developer_v2c_with_confidence) is re-created
-- from its own definition so it also reads the materialized copy.
--
-- Refresh: hourly at :07 by agentcrush-rankings.service on the VPS
--   REFRESH MATERIALIZED VIEW CONCURRENTLY public.agent_score_v2_top50_public_candidate_mv;
-- (scores only change on nightly/hourly jobs, so ≤1h staleness is invisible).
--
-- Rollback:
--   begin;
--   drop view public.agent_score_v2_top50_public_candidate cascade;  -- also drops dependent
--   drop materialized view public.agent_score_v2_top50_public_candidate_mv;
--   alter view public.agent_score_v2_top50_public_candidate_live rename to agent_score_v2_top50_public_candidate;
--   -- re-create agent_score_developer_v2c_with_confidence from git history
--   commit;

begin;

do $$
declare
  dep_def text := pg_get_viewdef('public.agent_score_developer_v2c_with_confidence'::regclass);
begin
  alter view public.agent_score_v2_top50_public_candidate
    rename to agent_score_v2_top50_public_candidate_live;

  create materialized view public.agent_score_v2_top50_public_candidate_mv as
    select * from public.agent_score_v2_top50_public_candidate_live;

  -- unique index required for REFRESH ... CONCURRENTLY (handle is unique, non-null)
  create unique index agent_score_v2_top50_pc_mv_handle
    on public.agent_score_v2_top50_public_candidate_mv (handle);

  create view public.agent_score_v2_top50_public_candidate as
    select * from public.agent_score_v2_top50_public_candidate_mv;

  -- repoint the dependent view: its stored definition text names the view, so
  -- re-creating it resolves to the new (materialized-backed) view.
  execute 'create or replace view public.agent_score_developer_v2c_with_confidence as '
          || replace(dep_def, 'agent_score_v2_top50_public_candidate_live', 'agent_score_v2_top50_public_candidate');
end $$;

grant select on public.agent_score_v2_top50_public_candidate    to anon, authenticated, service_role;
grant select on public.agent_score_v2_top50_public_candidate_mv to anon, authenticated, service_role;
revoke all on public.agent_score_v2_top50_public_candidate_live from anon, authenticated;

notify pgrst, 'reload schema';

commit;
