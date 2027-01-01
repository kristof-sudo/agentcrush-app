-- The nightly check also reads the directory of the Machine Payments Protocol (MPP), C-67.
-- service_registry.kind gets a third value. No row changes, and no rights change.
--
-- Way back (the rows go first, with their daily results):
--   UPDATE service_registry SET delisted_at = now() WHERE kind = 'mpp';   -- enough to stop checking them
-- The old rule can only return when no 'mpp' row exists. Published days stay as they are, so don't delete rows.
-- Code from before this migration treats an unknown kind as x402: delist first, then go back.

BEGIN;

ALTER TABLE service_registry DROP CONSTRAINT service_registry_kind_check;
ALTER TABLE service_registry ADD CONSTRAINT service_registry_kind_check CHECK (kind IN ('mcp', 'x402', 'mpp'));
COMMENT ON COLUMN service_registry.service_key IS 'mcp:host/path, x402:host or mpp:host. A host listed for both payment protocols is one x402 service.';

COMMIT;

NOTIFY pgrst, 'reload schema';
