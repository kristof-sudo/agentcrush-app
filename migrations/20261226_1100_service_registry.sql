-- 20261226_1100_service_registry.sql
--
-- A daily record of agents and tools an AI can actually connect to: hosted MCP servers and
-- x402 paid services. Separate from `agents` / `agent_snapshots`, which stay as they are.
--
-- Words used on purpose:
--   listed  = a public registry names it. Proves nothing about whether it works.
--   checked = we contacted it that day and recorded what came back. Only these get a daily row.
--
-- Written by runtime/services/{sync,check,anchor}.mjs. Service-role access only.
-- New tables only; nothing existing is touched. Way back:
--   DROP FUNCTION service_apply_day(date, integer, integer);
--   DROP TABLE service_anchors, service_runs, service_daily, service_listings, service_sources, service_registry;

BEGIN;

-- One row per thing that can be called. The same address listed twice is one service.
CREATE TABLE IF NOT EXISTS service_registry (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_key      TEXT NOT NULL UNIQUE,          -- 'mcp:host/path' | 'x402:host'
  kind             TEXT NOT NULL CHECK (kind IN ('mcp', 'x402')),
  address          TEXT NOT NULL,                 -- normalizeAddress() form, for exact lookup
  host             TEXT NOT NULL,
  name             TEXT,
  description      TEXT,
  website          TEXT,
  repository       TEXT,                          -- normalizeAddress() form
  probe_urls       TEXT[] NOT NULL,               -- what the check calls
  transport        TEXT,                          -- mcp: streamable-http | sse
  stats            JSONB,                         -- x402: offers, peak_payers_30d, calls_30d (as reported by Bazaar)
  first_listed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_listed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delisted_at      TIMESTAMPTZ,
  -- kept by service_apply_day()
  state            SMALLINT,                      -- see STATES in src/lib/serviceRecord.js
  state_since      DATE,
  last_checked_on  DATE,
  last_working_on  DATE,
  days_checked     INTEGER NOT NULL DEFAULT 0,
  days_working     INTEGER NOT NULL DEFAULT 0
) WITH (fillfactor = 85);
CREATE INDEX IF NOT EXISTS service_registry_address_idx    ON service_registry (address);
CREATE INDEX IF NOT EXISTS service_registry_host_idx       ON service_registry (host);
CREATE INDEX IF NOT EXISTS service_registry_repository_idx ON service_registry (repository) WHERE repository IS NOT NULL;

-- Which registry entries point at a service (many names can share one address).
CREATE TABLE IF NOT EXISTS service_listings (
  source       TEXT NOT NULL,                     -- 'mcp-registry' | 'x402-bazaar'
  native_id    TEXT NOT NULL,                     -- official name, or host
  service_key  TEXT NOT NULL REFERENCES service_registry (service_key) ON DELETE CASCADE,
  listed_at    TIMESTAMPTZ,                       -- date given by the source, where it gives one
  PRIMARY KEY (source, native_id, service_key)
);
CREATE INDEX IF NOT EXISTS service_listings_key_idx ON service_listings (service_key);

-- How far each public list has been read. Written only after a read that reached the end.
CREATE TABLE IF NOT EXISTS service_sources (
  source       TEXT PRIMARY KEY,
  read_at      TIMESTAMPTZ NOT NULL,
  full_read_at TIMESTAMPTZ NOT NULL,
  entries      INTEGER NOT NULL                   -- entries in the last full read
);

-- One row per service and day we really contacted it. No row = not checked that day.
CREATE TABLE IF NOT EXISTS service_daily (
  service_id   INTEGER  NOT NULL REFERENCES service_registry (id),
  day          DATE     NOT NULL,
  latency_ms   INTEGER,
  state        SMALLINT NOT NULL,
  http_status  SMALLINT,
  reason       SMALLINT,                          -- see REASONS in src/lib/serviceRecord.js
  PRIMARY KEY (service_id, day)
);
CREATE INDEX IF NOT EXISTS service_daily_day_idx ON service_daily USING BRIN (day);

CREATE TABLE IF NOT EXISTS service_runs (
  day          DATE PRIMARY KEY,
  started_at   TIMESTAMPTZ NOT NULL,
  finished_at  TIMESTAMPTZ,                       -- set only when the run ended normally
  listed       INTEGER,
  checked      INTEGER,
  counts       JSONB,                             -- {state name: n}
  note         TEXT
);

-- Same scheme as snapshot_anchors, over service_daily.
CREATE TABLE IF NOT EXISTS service_anchors (
  day          DATE PRIMARY KEY,
  merkle_root  TEXT NOT NULL,
  prev_root    TEXT,
  chain_hash   TEXT NOT NULL,
  row_count    INTEGER NOT NULL,
  algo         TEXT NOT NULL,
  tx_hash      TEXT,
  chain        TEXT,
  anchored_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE service_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_sources  ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_daily    ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_runs     ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_anchors  ENABLE ROW LEVEL SECURITY;
-- New objects in this database automatically give every API role full rights. Take them away first.
REVOKE ALL ON service_registry, service_listings, service_sources, service_daily, service_runs, service_anchors
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE service_registry_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON service_registry, service_listings, service_sources, service_runs, service_anchors TO service_role;
GRANT SELECT, INSERT ON service_daily TO service_role;   -- the record is append-only

-- Carries a day's readings over to service_registry, for one range of ids at a time so that no
-- statement runs long. Safe to call repeatedly for the same day; days must be applied in order.
CREATE OR REPLACE FUNCTION service_apply_day(p_day DATE, p_from INTEGER, p_to INTEGER) RETURNS INTEGER
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE service_registry r SET
      state_since     = CASE WHEN r.state IS DISTINCT FROM d.state THEN p_day ELSE r.state_since END,
      state           = d.state,
      last_checked_on = p_day,
      last_working_on = CASE WHEN d.state = 1 THEN p_day ELSE r.last_working_on END,
      days_checked    = r.days_checked + 1,
      days_working    = r.days_working + (d.state = 1)::int
    FROM service_daily d
    WHERE d.service_id = r.id AND d.day = p_day
      AND r.id >= p_from AND r.id < p_to
      AND (r.last_checked_on IS NULL OR r.last_checked_on < p_day)
    RETURNING 1
  ) SELECT COUNT(*)::int FROM u
$$;
REVOKE ALL ON FUNCTION service_apply_day(DATE, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION service_apply_day(DATE, INTEGER, INTEGER) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
