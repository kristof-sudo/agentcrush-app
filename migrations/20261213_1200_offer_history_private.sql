-- 20261213_1200_offer_history_private.sql
--
-- Why: bazaar_resources is an upsert keyed on
-- resource_url, so every fetch overwrites the previous offer. Price, recipient,
-- schema and marketplace-reported demand at an earlier date are lost. This adds a
-- PRIVATE, append-only history next to that table:
--   collection_runs     one row per logical fetch (manifest: pages, rows, completeness, cursor)
--   resources           stable source-specific resource ids
--   offer_versions      each distinct sanitized offer projection (hash + the fields)
--   offer_observations  run x resource: which version was seen, when, plus reported demand
--   presence_events     first_seen / disappeared / reappeared (disappearance only after
--                       two complete, comparable enumerations)
--   archive_gaps        failed or partial archive attempts, with a retry reference
--   service_links       dated, evidence-backed resource -> agent links (never by name or
--                       wallet alone); empty until a reviewed link is added
--
-- Authorization: schema offer_history is NOT in PostgREST db-schemas, so anon and
-- authenticated cannot read it. Writes go through SECURITY DEFINER functions in
-- public that only service_role may execute (EXECUTE revoked from PUBLIC/anon/
-- authenticated). No public page, API route or MCP tool reads these tables.
--
-- Not changed: bazaar_resources, its columns, its writers and readers.
--
-- Rollback (nothing else depends on these objects):
--   begin;
--   drop function if exists public.offer_history_ingest_batch(jsonb, jsonb);
--   drop function if exists public.offer_history_finalize_run(text, jsonb);
--   drop function if exists public.offer_history_record_gap(jsonb);
--   drop function if exists public.offer_history_as_of(text, text, timestamptz);
--   drop schema offer_history cascade;
--   commit;

begin;

create schema if not exists offer_history;
revoke all on schema offer_history from public;

create table offer_history.collection_runs (
  run_id           bigserial primary key,
  logical_run_key  text not null unique,          -- e.g. bazaar:2026-12-14T06:00Z; a retry reuses it
  source           text not null,                 -- e.g. cdp_bazaar, fixture:bazaar
  started_at       timestamptz not null,
  ended_at         timestamptz,
  worker_version   text not null,
  scope            jsonb not null default '{}'::jsonb,  -- endpoint + page size + filters
  scope_hash       text not null,                 -- comparable enumerations share this
  pages_expected   integer,
  pages_read       integer,
  rows_parsed      integer,
  rows_archived    integer not null default 0,
  failures         integer not null default 0,
  reported_total   integer,
  last_cursor      text,                          -- last successful offset/cursor
  completeness     text not null default 'in_progress'
                   check (completeness in ('in_progress','complete','truncated','failed',
                                           'changed_scope','imported')),
  notes            text
);
create index on offer_history.collection_runs (source, started_at);

create table offer_history.resources (
  resource_id          bigserial primary key,
  source               text not null,
  source_resource_key  text not null,             -- sanitized resource URL (credentials hashed)
  first_run_id         bigint references offer_history.collection_runs(run_id),
  first_observed_at    timestamptz not null,
  unique (source, source_resource_key)
);

create table offer_history.offer_versions (
  version_id          bigserial primary key,
  resource_id         bigint not null references offer_history.resources(resource_id),
  offer_hash          text not null,               -- sha256 of canonical projection
  projection          jsonb not null,              -- the permitted fields, to rebuild the offer
  projection_version  integer not null,            -- bump when the projection rules change
  first_observed_at   timestamptz not null,
  first_run_id        bigint references offer_history.collection_runs(run_id),
  unique (resource_id, offer_hash)
);

create table offer_history.offer_observations (
  run_id                 bigint not null references offer_history.collection_runs(run_id),
  resource_id            bigint not null references offer_history.resources(resource_id),
  version_id             bigint not null references offer_history.offer_versions(version_id),
  observed_at            timestamptz not null,     -- UTC time our fetch saw it
  source_updated_at      timestamptz,              -- marketplace lastUpdated, as reported
  raw_hash               text not null,            -- sha256 of the raw item (incl. rolling fields)
  l30d_unique_payers     integer,                  -- marketplace-reported; null = not provided
  l30d_total_calls       bigint,                   -- marketplace-reported; null = not provided
  last_called_at         timestamptz,              -- marketplace-reported; null = not provided
  primary key (run_id, resource_id)
);
create index on offer_history.offer_observations (resource_id, observed_at);

create table offer_history.presence_events (
  resource_id   bigint not null references offer_history.resources(resource_id),
  run_id        bigint not null references offer_history.collection_runs(run_id),
  event         text not null check (event in ('first_seen','disappeared','reappeared')),
  effective_at  timestamptz not null,   -- disappeared: start of the confirming run
  evidence      text,
  primary key (resource_id, run_id, event)
);
create index on offer_history.presence_events (resource_id, effective_at);

create table offer_history.archive_gaps (
  gap_id           bigserial primary key,
  source           text not null,
  logical_run_key  text not null,
  detected_at      timestamptz not null default now(),
  reason           text not null,
  retry_batch_ref  text,                  -- local file holding the normalized batch
  resolved_at      timestamptz
);

create table offer_history.service_links (
  link_id        bigserial primary key,
  resource_id    bigint not null references offer_history.resources(resource_id),
  agent_id       uuid not null,
  evidence_type  text not null check (evidence_type in
                   ('operator_declared','registry_crossref','manual_review','same_domain_and_payto')),
  evidence       jsonb not null check (evidence <> '{}'::jsonb),
  confidence     numeric(3,2) not null check (confidence > 0 and confidence <= 1),
  valid_from     timestamptz not null,
  valid_to       timestamptz,
  created_at     timestamptz not null default now(),
  created_by     text not null,
  check (valid_to is null or valid_to > valid_from)
);

-- ── Ingest one chunk of a run (idempotent) ────────────────────────────────────
-- p_run:   {logical_run_key, source, started_at, worker_version, scope, scope_hash}
-- p_items: [{key, offer_hash, projection, projection_version, raw_hash, observed_at,
--            source_updated_at, l30d_unique_payers, l30d_total_calls, last_called_at}]
-- A retry of the same logical run inserts nothing new (first write wins).
create or replace function public.offer_history_ingest_batch(p_run jsonb, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path = offer_history, pg_temp
as $$
declare
  v_run_id bigint;
  v_new_resources int;
  v_new_versions int;
  v_new_obs int;
begin
  insert into collection_runs (logical_run_key, source, started_at, worker_version, scope, scope_hash)
  values (p_run->>'logical_run_key', p_run->>'source', (p_run->>'started_at')::timestamptz,
          p_run->>'worker_version', coalesce(p_run->'scope','{}'::jsonb), p_run->>'scope_hash')
  on conflict (logical_run_key) do nothing;
  select run_id into v_run_id from collection_runs where logical_run_key = p_run->>'logical_run_key';

  create temp table if not exists _oh_items (
    key text, offer_hash text, projection jsonb, projection_version int, raw_hash text,
    observed_at timestamptz, source_updated_at timestamptz,
    l30d_unique_payers int, l30d_total_calls bigint, last_called_at timestamptz
  ) on commit drop;
  truncate _oh_items;
  insert into _oh_items
  select * from jsonb_to_recordset(p_items) as x(
    key text, offer_hash text, projection jsonb, projection_version int, raw_hash text,
    observed_at timestamptz, source_updated_at timestamptz,
    l30d_unique_payers int, l30d_total_calls bigint, last_called_at timestamptz);

  with ins as (
    insert into resources (source, source_resource_key, first_run_id, first_observed_at)
    select distinct on (i.key) p_run->>'source', i.key, v_run_id, i.observed_at
    from _oh_items i order by i.key, i.observed_at
    on conflict (source, source_resource_key) do nothing
    returning resource_id)
  select count(*) into v_new_resources from ins;

  with ins as (
    insert into offer_versions (resource_id, offer_hash, projection, projection_version,
                                first_observed_at, first_run_id)
    select distinct on (r.resource_id, i.offer_hash)
           r.resource_id, i.offer_hash, i.projection, i.projection_version, i.observed_at, v_run_id
    from _oh_items i
    join resources r on r.source = p_run->>'source' and r.source_resource_key = i.key
    order by r.resource_id, i.offer_hash, i.observed_at
    on conflict (resource_id, offer_hash) do nothing
    returning version_id)
  select count(*) into v_new_versions from ins;

  with ins as (
    insert into offer_observations (run_id, resource_id, version_id, observed_at, source_updated_at,
                                    raw_hash, l30d_unique_payers, l30d_total_calls, last_called_at)
    select v_run_id, r.resource_id, v.version_id, i.observed_at, i.source_updated_at,
           i.raw_hash, i.l30d_unique_payers, i.l30d_total_calls, i.last_called_at
    from _oh_items i
    join resources r on r.source = p_run->>'source' and r.source_resource_key = i.key
    join offer_versions v on v.resource_id = r.resource_id and v.offer_hash = i.offer_hash
    on conflict (run_id, resource_id) do nothing
    returning 1)
  select count(*) into v_new_obs from ins;

  update collection_runs set rows_archived = rows_archived + v_new_obs where run_id = v_run_id;

  return jsonb_build_object('run_id', v_run_id, 'new_resources', v_new_resources,
                            'new_versions', v_new_versions, 'new_observations', v_new_obs);
end $$;

-- ── Close a run and infer presence events ─────────────────────────────────────
-- p_meta: {ended_at, completeness, pages_expected, pages_read, rows_parsed, failures,
--          reported_total, last_cursor, notes}
-- Disappearance is inferred only when this run AND the previous run with the same
-- source + scope_hash are both 'complete' and the resource is absent from both and
-- from every run in between. Truncated / failed / changed-scope runs infer nothing.
create or replace function public.offer_history_finalize_run(p_logical_run_key text, p_meta jsonb)
returns jsonb
language plpgsql security definer set search_path = offer_history, pg_temp
as $$
declare
  r          collection_runs%rowtype;
  prev       collection_runs%rowtype;
  v_first    int := 0;
  v_back     int := 0;
  v_gone     int := 0;
  v_gone_keys jsonb := '[]'::jsonb;
begin
  update collection_runs set
    ended_at       = coalesce((p_meta->>'ended_at')::timestamptz, now()),
    completeness   = coalesce(p_meta->>'completeness', 'failed'),
    pages_expected = (p_meta->>'pages_expected')::int,
    pages_read     = (p_meta->>'pages_read')::int,
    rows_parsed    = (p_meta->>'rows_parsed')::int,
    failures       = coalesce((p_meta->>'failures')::int, 0),
    reported_total = (p_meta->>'reported_total')::int,
    last_cursor    = p_meta->>'last_cursor',
    notes          = p_meta->>'notes'
  where logical_run_key = p_logical_run_key
  returning * into r;
  if not found then
    raise exception 'unknown run %', p_logical_run_key;
  end if;

  -- first_seen holds for any run type (it is a fact about our first observation)
  with ins as (
    insert into presence_events (resource_id, run_id, event, effective_at, evidence)
    select o.resource_id, r.run_id, 'first_seen', o.observed_at, 'first observation by AgentCrush'
    from offer_observations o join resources res using (resource_id)
    where o.run_id = r.run_id and res.first_run_id = r.run_id
    on conflict do nothing returning 1)
  select count(*) into v_first from ins;

  -- reappeared: observed now, latest earlier event is 'disappeared'
  with ins as (
    insert into presence_events (resource_id, run_id, event, effective_at, evidence)
    select o.resource_id, r.run_id, 'reappeared', o.observed_at, 'observed again after a confirmed disappearance'
    from offer_observations o
    where o.run_id = r.run_id
      and (select e.event from presence_events e
           where e.resource_id = o.resource_id and e.run_id <> r.run_id
           order by e.effective_at desc limit 1) = 'disappeared'
    on conflict do nothing returning 1)
  select count(*) into v_back from ins;

  if r.completeness = 'complete' then
    select * into prev from collection_runs c
    where c.source = r.source and c.scope_hash = r.scope_hash and c.completeness = 'complete'
      and c.started_at < r.started_at
    order by c.started_at desc limit 1;

    if found then
      with candidates as (
        select res.resource_id, res.source_resource_key,
               (select max(o.observed_at) from offer_observations o where o.resource_id = res.resource_id) as last_obs
        from resources res
        where res.source = r.source
      ), gone as (
        select c.* from candidates c
        where c.last_obs is not null
          and c.last_obs < prev.started_at          -- absent from prev, this run and anything between
          and coalesce((select e.event from presence_events e where e.resource_id = c.resource_id
                        order by e.effective_at desc limit 1), 'first_seen') <> 'disappeared'
      ), ins as (
        insert into presence_events (resource_id, run_id, event, effective_at, evidence)
        select g.resource_id, r.run_id, 'disappeared', r.started_at,
               'absent from complete runs ' || prev.logical_run_key || ' and ' || r.logical_run_key
               || '; last observed ' || to_char(g.last_obs at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        from gone g
        on conflict do nothing
        returning resource_id)
      select count(*) into v_gone from ins;
    end if;
  end if;

  -- Return every disappearance confirmed by THIS run (not only newly inserted ones), so a
  -- retry after a crash between finalize and the caller's soft-removal still applies it.
  select coalesce(jsonb_agg(res.source_resource_key), '[]'::jsonb) into v_gone_keys
  from presence_events e join resources res using (resource_id)
  where e.run_id = r.run_id and e.event = 'disappeared';

  return jsonb_build_object('run_id', r.run_id, 'completeness', r.completeness,
    'first_seen', v_first, 'reappeared', v_back, 'disappeared', v_gone,
    'disappeared_keys', v_gone_keys);
end $$;

create or replace function public.offer_history_record_gap(p_gap jsonb)
returns bigint
language sql security definer set search_path = offer_history, pg_temp
as $$
  insert into archive_gaps (source, logical_run_key, reason, retry_batch_ref)
  values (p_gap->>'source', p_gap->>'logical_run_key', p_gap->>'reason', p_gap->>'retry_batch_ref')
  returning gap_id;
$$;

-- ── As-of read: what offer did we know on date X, and how old was the evidence ─
-- Never returns anything observed after p_at. Returns status:
--   no_record      nothing observed on or before p_at (we do not invent history)
--   disappeared    confirmed disappearance after the last observation
--   last_known     latest observation on or before p_at; see evidence_age and
--                  complete_runs_since (complete runs after it that did not see it)
create or replace function public.offer_history_as_of(p_source text, p_key text, p_at timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = offer_history, pg_temp
as $$
declare
  v_res   resources%rowtype;
  v_obs   offer_observations%rowtype;
  v_ver   offer_versions%rowtype;
  v_run   collection_runs%rowtype;
  v_event presence_events%rowtype;
  v_since int;
begin
  select * into v_res from resources where source = p_source and source_resource_key = p_key;
  if not found then
    return jsonb_build_object('status','no_record','as_of',p_at);
  end if;
  select * into v_obs from offer_observations
   where resource_id = v_res.resource_id and observed_at <= p_at
   order by observed_at desc limit 1;
  if not found then
    return jsonb_build_object('status','no_record','as_of',p_at,
                              'first_observed_at', null);
  end if;
  select * into v_ver from offer_versions where version_id = v_obs.version_id;
  select * into v_run from collection_runs where run_id = v_obs.run_id;
  select * into v_event from presence_events
   where resource_id = v_res.resource_id and effective_at <= p_at and effective_at >= v_obs.observed_at
     and event = 'disappeared'
   order by effective_at desc limit 1;
  select count(*) into v_since from collection_runs c
   where c.source = p_source and c.completeness = 'complete'
     and c.started_at > v_obs.observed_at and c.started_at <= p_at;

  return jsonb_build_object(
    'status', case when v_event.resource_id is not null then 'disappeared' else 'last_known' end,
    'as_of', p_at,
    'offer', v_ver.projection,
    'offer_hash', v_ver.offer_hash,
    'evidence_observed_at', v_obs.observed_at,
    'evidence_age_seconds', extract(epoch from (p_at - v_obs.observed_at))::bigint,
    'evidence_run', v_run.logical_run_key,
    'evidence_run_completeness', v_run.completeness,
    'source_updated_at', v_obs.source_updated_at,
    'reported_demand', jsonb_build_object(
        'l30d_unique_payers', v_obs.l30d_unique_payers,
        'l30d_total_calls', v_obs.l30d_total_calls,
        'last_called_at', v_obs.last_called_at,
        'note', 'marketplace-reported rolling 30-day window; not summable, not unique customers'),
    'complete_runs_since_without_it', v_since,
    'disappeared_at', v_event.effective_at);
end $$;

revoke all on function public.offer_history_ingest_batch(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.offer_history_finalize_run(text, jsonb) from public, anon, authenticated;
revoke all on function public.offer_history_record_gap(jsonb) from public, anon, authenticated;
revoke all on function public.offer_history_as_of(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.offer_history_ingest_batch(jsonb, jsonb) to service_role;
grant execute on function public.offer_history_finalize_run(text, jsonb) to service_role;
grant execute on function public.offer_history_record_gap(jsonb) to service_role;
grant execute on function public.offer_history_as_of(text, text, timestamptz) to service_role;

commit;
