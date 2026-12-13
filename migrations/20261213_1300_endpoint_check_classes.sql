-- 20261213_1300_endpoint_check_classes.sql
--
-- Why: endpoint-uptime-worker GETs each agent's
-- website_url and stores ok = (HTTP < 500). So a 404, a login wall and a payment wall
-- all count as "up". That is website reachability, not service availability, and no
-- successful task can be inferred from it.
--
-- What: a PRIVATE, read-only reclassification of the EXISTING rows. Nothing is
-- rewritten: endpoint_checks.ok keeps its original definition (definition_version 1,
-- "website reachable: HTTP < 500"). The new class is derived from status_code/error.
--
--   website_reachable   2xx/3xx
--   auth_required       401, 403, 407
--   payment_required    402
--   missing_route       404, 405, 410, 501
--   rate_limited        429
--   server_error        500–599 except 501 (52x = CDN could not reach origin; flagged)
--   other_client_error  any other 4xx
--   transport_failure   no HTTP status (timeout / DNS / TLS / reset; subclass from error)
--   missing_observation agent was checked before and after, but not on that day
--
-- Rollback: drop schema measurement cascade;

begin;

create schema if not exists measurement;
revoke all on schema measurement from public;

create or replace view measurement.endpoint_check_classes as
select
  c.id, c.agent_id, c.endpoint_url, c.source, c.checked_at, c.status_code, c.error, c.latency_ms,
  c.ok                                      as ok_v1_website_reachable,
  1                                         as ok_definition_version,
  case
    when c.status_code is null                      then 'transport_failure'
    when c.status_code between 200 and 399          then 'website_reachable'
    when c.status_code in (401, 403, 407)           then 'auth_required'
    when c.status_code = 402                        then 'payment_required'
    when c.status_code in (404, 405, 410, 501)      then 'missing_route'
    when c.status_code = 429                        then 'rate_limited'
    when c.status_code between 500 and 599          then 'server_error'
    when c.status_code between 400 and 499          then 'other_client_error'
    else 'unclassified'
  end                                       as check_class,
  case
    when c.status_code is null and c.error ilike 'AbortError%'          then 'timeout'
    when c.status_code is null and c.error ilike '%ENOTFOUND%'          then 'dns'
    when c.status_code is null and c.error ~* '(CERT|TLS|SSL)'          then 'tls'
    when c.status_code is null and c.error ~* '(ECONNREFUSED|ECONNRESET|UND_ERR)' then 'connection'
    when c.status_code is null and c.error ilike 'TypeError%'           then 'fetch_failed_unspecified'
    when c.status_code between 520 and 530                              then 'cdn_origin_unreachable'
    else null
  end                                       as check_subclass
from public.endpoint_checks c;

-- One row per agent per UTC day between its first and last check, including days
-- with no observation (check_class = 'missing_observation'); multiple checks on a
-- day collapse to the worst class that day (transport > server > ... > reachable).
create or replace view measurement.endpoint_daily_classes as
with span as (
  select agent_id, min(checked_at)::date d0, max(checked_at)::date d1
  from public.endpoint_checks where agent_id is not null group by 1
), days as (
  select s.agent_id, gs::date as day from span s, generate_series(s.d0, s.d1, interval '1 day') gs
), ranked as (
  select agent_id, checked_at::date as day, check_class,
         row_number() over (partition by agent_id, checked_at::date order by
           case check_class when 'transport_failure' then 1 when 'server_error' then 2
             when 'rate_limited' then 3 when 'missing_route' then 4 when 'other_client_error' then 5
             when 'auth_required' then 6 when 'payment_required' then 7 when 'website_reachable' then 8 else 9 end) rn
  from measurement.endpoint_check_classes
)
select d.agent_id, d.day, coalesce(r.check_class, 'missing_observation') as check_class
from days d left join ranked r on r.agent_id = d.agent_id and r.day = d.day and r.rn = 1;

revoke all on all tables in schema measurement from public, anon, authenticated;

commit;
