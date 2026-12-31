# AgentCrush Migrations

## Rule

From this point forward, every Supabase schema change must be written here first as a versioned `.sql` file.

No normal production DB edits should be treated as "real" unless the SQL is also saved in this folder and committed to GitHub.

## Naming format

Use:

YYYYMMDD_HHMM_description.sql

Example:

20260318_1535_add_roundup_candidate_constraint.sql

## Process

1. Identify required DB change
2. Create a migration file in this folder
3. Paste the exact SQL
4. Commit to GitHub
5. Apply to Supabase
6. Mark result in `migrations/MIGRATION_LOG.md`

## Scope

This includes:
- new columns
- constraints
- indexes
- views
- functions
- worker-related schema updates
- queue logic changes

## Emergency rule

If a direct production DB edit is ever required urgently, the matching SQL migration must still be written and committed immediately afterward.


## Rights for the API roles

Since `20261231_1100_api_role_rights.sql`, new tables, views, sequences and functions give `anon` and `authenticated` nothing. `service_role` still gets its rights automatically. A migration must say itself what the public may read, also after `DROP VIEW` + `CREATE VIEW`:

    GRANT SELECT ON my_view TO anon, authenticated;

Turn on row level security for every new table. A function that a public view calls also needs `GRANT EXECUTE ... TO anon, authenticated`. Never grant these roles anything beyond reading. The same goes for functions that a later `CREATE EXTENSION` or extension update adds, in any schema.
