-- 20261228_0900_service_changes.sql
--
-- Three additions to the nightly record of tools and paid services (20261226_1100), and one correction:
--   1. service_prices: what a paid service asks for and which wallet gets it. One row per change.
--   2. service_listings.last_listed_at / gone_at: a publisher that dropped an address is no longer named.
--   3. service_registry.no_post_since: these took an empty POST without naming a price and get no more.
--   4. Removes the unclear paid-service readings of 27 December 2026. That night asked with GET only, so
--      "answers", "missing" and "error" can't be told from "asked the wrong way". The fingerprinted
--      record starts on 28 December, so no fingerprint changes.
--
-- No index for the tool search: measured on 28 December, a word search reads the whole table in 0.2 to
-- 0.4 seconds, and answers are kept for 30 minutes.
--
-- Run it by day (the nightly job writes from 00:20 to about 01:00 UTC), before the code that uses it.
-- Save service_daily of 27 December and service_registry first. Way back, once the old code runs again:
--   DROP FUNCTION service_apply_prices(date, jsonb); DROP TABLE service_prices;
--   ALTER TABLE service_listings DROP COLUMN last_listed_at, DROP COLUMN gone_at; ALTER TABLE service_registry DROP COLUMN no_post_since;

BEGIN;

CREATE TABLE service_prices (
  service_id   INTEGER NOT NULL REFERENCES service_registry (id),
  url          TEXT    NOT NULL,
  first_seen   DATE    NOT NULL,
  last_seen    DATE    NOT NULL,
  accepts      JSONB   NOT NULL,                  -- [{network, asset, amount, pay_to}], as the service said it
  PRIMARY KEY (service_id, url, first_seen)
);

-- The same offer as last time only moves last_seen. The first answer of a day stands.
CREATE FUNCTION service_apply_prices(p_day DATE, p_rows JSONB) RETURNS INTEGER
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH q AS (
    SELECT DISTINCT ON (service_id, url) * FROM jsonb_to_recordset(p_rows) AS x (service_id INTEGER, url TEXT, accepts JSONB) ORDER BY service_id, url
  ), cur AS (
    SELECT DISTINCT ON (p.service_id, p.url) p.* FROM service_prices p JOIN q USING (service_id, url) ORDER BY p.service_id, p.url, p.first_seen DESC
  ), same AS (
    UPDATE service_prices p SET last_seen = p_day FROM cur c JOIN q USING (service_id, url)
    WHERE (p.service_id, p.url, p.first_seen) = (c.service_id, c.url, c.first_seen) AND c.accepts = q.accepts AND p.last_seen < p_day
  ), changed AS (
    INSERT INTO service_prices SELECT q.service_id, q.url, p_day, p_day, q.accepts FROM q LEFT JOIN cur c USING (service_id, url)
    WHERE c.accepts IS DISTINCT FROM q.accepts ON CONFLICT DO NOTHING RETURNING 1
  ) SELECT COUNT(*)::int FROM changed
$$;

-- New objects in this database automatically give every API role full rights. Take them away first.
ALTER TABLE service_prices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON service_prices FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION service_apply_prices(DATE, JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON service_prices TO service_role;
GRANT EXECUTE ON FUNCTION service_apply_prices(DATE, JSONB) TO service_role;

-- What we have was last confirmed by the full read of 26 December.
ALTER TABLE service_listings ADD COLUMN last_listed_at TIMESTAMPTZ NOT NULL DEFAULT '2026-12-26 17:34:00+00', ADD COLUMN gone_at TIMESTAMPTZ;
ALTER TABLE service_listings ALTER COLUMN last_listed_at SET DEFAULT NOW();
ALTER TABLE service_registry ADD COLUMN no_post_since DATE;
UPDATE service_registry SET no_post_since = '2026-12-27'
  WHERE kind = 'x402' AND host IN ('via-router.floot.app', 'agents.ai-rook.com', 'agent44labs.com', 'design-drift.llmpreneur.com');

CREATE TEMP TABLE unclear ON COMMIT DROP AS
  SELECT d.service_id FROM service_daily d JOIN service_registry r ON r.id = d.service_id
  WHERE d.day = '2026-12-27' AND r.kind = 'x402' AND d.state IN (3, 4, 5);
DELETE FROM service_daily d USING unclear u WHERE d.service_id = u.service_id AND d.day = '2026-12-27';
UPDATE service_registry r SET
  days_checked    = r.days_checked - 1,
  state           = CASE WHEN r.last_checked_on = '2026-12-27' THEN NULL ELSE r.state END,
  state_since     = CASE WHEN r.last_checked_on = '2026-12-27' THEN NULL
                         WHEN r.state_since = '2026-12-27' THEN (SELECT MIN(day) FROM service_daily d WHERE d.service_id = r.id)
                         ELSE r.state_since END,
  last_checked_on = NULLIF(r.last_checked_on, '2026-12-27')
FROM unclear u WHERE r.id = u.service_id;
UPDATE service_runs SET note = CONCAT_WS('; ', note, (SELECT COUNT(*) FROM unclear) || ' unclear readings of paid services removed later') WHERE day = '2026-12-27';

COMMIT;

NOTIFY pgrst, 'reload schema';
