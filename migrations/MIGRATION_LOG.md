# AgentCrush Migration Log


## Status

This log records the intended canonical history of production database changes from the Operating Model Reset onward.

Older historical DB changes existed before this process was formalized and may not yet be fully reconstructed here.

## Entries

## 2027-01-01: category rankings without archived entries
- `20270101_1500_category_ranks_without_archived.sql`: the four category views rank only entries that are active and not archived. Formulas
  and weights are the same. The kept entry of solace-agent-mesh gets the service category of its archived copies.
  **STATUS: applied on 1 January 2027, 14:34 UTC.**

## 2027-01-01: rank moves only with a changed score
- `20270101_1000_moves_by_own_score.sql`: `changes_today_v1` lists a rank move only if the agent's own score moved in the
  same direction. **STATUS: APPLIED 2027-01-01 10:21 UTC.**

## 2026-12-31: one row added by hand
- `scoring_rule_changes` got the row `2026-12-30`, `copies-added-1` at 14:25 UTC: the 12 copies that our job added on
  29 December moved many agents down in the record of 30 December. Way back:
  `DELETE FROM scoring_rule_changes WHERE rule = 'copies-added-1';`

## 2027-01-01: the Ghost Index reads the daily record
- `20270101_1400_ghost_index_from_record.sql`: `ghost_index_live` now gives the active, inactive and unknown shares of the
  newest daily record instead of its own rule, and `ghost_index_daily` stores them in three new columns, filled from
  27 December. Published values of past days are not touched. **STATUS: APPLIED 2027-01-01 09:59 UTC, after a backup of the
  table and the view. All older columns are unchanged.**

## 2026-12-31: changes of tools and paid services
- `20261228_0900_service_changes.sql`: table `service_prices` (one row per change of price or wallet), and the columns
  `gone_at` and `no_post_since` in `service_registry`. **STATUS: APPLIED 2026-12-31, after a backup of the service
  tables. First filled by the run of 1 January.**

## 2026-12-31: copies of renamed projects
- `20261231_0900_copies_of_renamed_projects.sql`: archives the copies (`_2`, `_3`, `_4`) that our daily job for new agents
  added from 29 December, because it looked for renamed projects under their old name. The job is corrected in the same
  pull request and has to be on the server first. Runs after `20261228_1100_one_entry_per_project.sql`.
  **STATUS: APPLIED 2026-12-31 13:31 UTC, after a full backup and a rehearsal on a full copy: 36 copies archived, checksum
  of past days unchanged. The way back of the file before would now undo both.**

## 2026-12-28: one entry per project
- `20261228_1100_one_entry_per_project.sql`: 18 projects have two entries for the same repository, mostly after a rename.
  Each keeps the entry with the most recorded days (with equally many: the one named after the current address), the
  other is archived. `dmtrkovalenko_fff` is listed again, because both of its entries were archived. Old values are in
  `retired_duplicate_entries`. **STATUS: APPLIED 2026-12-31 13:27 UTC, after a full
  backup and two rehearsals on a full copy. Checksum of past days unchanged.**

## 2026-12-27: repository names follow the repository address
- `20261227_1200_repository_names_from_address.sql`: 32 agents had an empty or wrong `github_full_name`, so the evidence
  jobs measured nothing or another repository. The name now follows `github_url` for every agent, kept by a trigger. Old
  names are in `retired_repository_names`. Only readings of the current repository count (GitHub, documentation,
  packages, news), and entries that share a repository share its stars in the GitHub score. **STATUS: APPLIED
  2026-12-28 08:18 UTC, after a full backup and two rehearsals on a full copy. Checksums of past days unchanged.**

## 2026-12-27: evidence about agents
- `20261227_1400_agent_evidence.sql`: new table `agent_evidence` and view `agent_evidence_latest`, filled by
  `runtime/evidence/collect.mjs`. Nothing existing is touched, and no rank or score reads them. The public API roles have
  no rights on either; the service role can read and add rows, not change or delete them.
  **STATUS: APPLIED 2026-12-27 13:29 UTC. Rights checked per role afterwards.**

## 2026-12-27: the same scoring rules for every agent
- `20261227_0100_same_scoring_rules.sql`: removes hand-entered points, evidence levels and verified flags, and
  puts one measured formula in `recompute_blended_rankings()`. `recalc_rankings()` (called by `canonkeeper_tick()`
  and by the GitHub job) no longer has a formula of its own. `create_daily_events()` is dropped. Old values are kept
  in `retired_manual_scores`; past snapshot rows are not touched. Needs `20261226_1000_activity_rule.sql`.
  **STATUS: APPLIED 2026-12-27 07:20 UTC, after a fresh full backup and rehearsals on a full copy. Checksums of all past
  days are identical before and after.**

## 2026-12-26: No writes for the public API roles through an old view
- `20261226_1900_close_anon_writes.sql`: takes the write rights on `agent_endpoint_uptime_v1` and the right to call
  `process_relationship_signals()` away from `anon` and `authenticated`. **STATUS: APPLIED 2026-12-26 17:26 UTC.**

## 2026-12-26: Daily record of tools and paid services
- `20261226_1500_addresses_from_archived_copies.sql`: copies the website of nine archived duplicates (such as
  CrewAI) to the current entry of the same repository. **STATUS: APPLIED 2026-12-26 17:20 UTC, 9 rows.**
- `20261226_1100_service_registry.sql`: new tables `service_registry`, `service_listings`, `service_sources`, `service_daily`,
  `service_runs`, `service_anchors` and the function `service_apply_day`. Nothing existing is touched. Used by
  `runtime/services/*` and `/api/services/v1`. The public API roles have no rights on
  any of it. **STATUS: APPLIED 2026-12-26 17:21 UTC, after a fresh full backup.**

## 2026-12-26 — Correct the outdated AutoGPT description
- `20261226_1000_correct_autogpt_description.sql` — replaces the 2023 bio and fills the empty website URL for `autogpt`, from the project's public README. Text only, no scores or activity fields. **STATUS: APPLIED 2026-12-26** (checked on the live API at 15:47 UTC).

## 2026-12-26: private offer history and check classes
- `20261213_1200_offer_history_private.sql`, `20261213_1300_endpoint_check_classes.sql`: new private schemas
  `offer_history` and `measurement`. They change no existing object, and the public roles can't read them.
  Fresh full backup taken first. **STATUS: APPLIED to the server database 2026-12-26, before 14:57 UTC.**

## 2026-12-26: activity rule
- `20261226_1000_activity_rule.sql`: adds `activity_rule` and `activity_rebuilt` to `agent_snapshots`,
  rebuilds past activity from stored push dates, and points `agent_reliability_v1` at them. The daily
  `is_alive` flag had not changed for any agent since 26 June. Existing `is_alive`, rank and score
  values are not touched. **STATUS: applied to production
  on 2026-12-26 at 10:16 UTC, after a full backup and a rehearsal on a copy. Existing fingerprints verified afterwards.**

## 2026-12-03 — Materialize agent_score_v2_top50_public_candidate (VPS load fix)
- `20261203_1000_materialize_agent_score_v2_top50.sql` — the view cost ~7s/query (same on Supabase) and is hit ~350×/hour by agent pages/OG/llm-summary/MCP; on the 1-vCPU VPS that produced ~3,000 statement-timeout 500s overnight 2026-12-02→03 and pool-starvation 504s. Renames the logic to `*_live`, stores its result in `*_mv` (unique index on handle), and recreates the original name as a thin view over the MV; repoints dependent `agent_score_developer_v2c_with_confidence`. No caller changes. Refreshed hourly (:07) by `agentcrush-rankings.service` (`REFRESH MATERIALIZED VIEW CONCURRENTLY`, ~8s). Dry-run in a rolled-back transaction on the VPS DB: 1465 rows, query 7s → ~1ms. Rollback SQL in the file header. **STATUS: PENDING APPLY by Kris.**
## 2026-09-24 — Jepeta Risk Guard indexed-tier seed (inbound listing request)
- `20260924_1230_seed_jepeta_risk_guard.sql` — inserts `jepeta-risk-guard` (Jepeta Risk Guard) as a `service`-category, `indexed`-tier agent. Inbound listing request 2026-09-24; machine-readable pre-trade ERC-20 risk screening on Virtuals ACP v2 / Base. Verified live pre-seed: jepeta.dev 200, agent.json valid, risk-scan endpoint responds. Base tier only (score 0, verified false) — earns rank via the normal nightly scoring/liveness/snapshot pipeline; no hand-assigned scores. Anchored on canonical domain jepeta.dev (submitter moved hosts 4× in 4 days). Provenance in migration comment: Virtuals ACP id 01a0b446-374c-7eb8-8fe8-cd1a9945ea70, wallet 0xefcb…d7df. Idempotent (ON CONFLICT (handle) DO NOTHING). Durable path = Virtuals ACP-v2 ingestion coverage (VPS adapter); manual seed meanwhile. **STATUS: PENDING APPLY by Kris.**
## 2026-07-23 — CrewAI evidence_ranked promotion (SR-G8)
- `20260723_0500_evidence_rank_crewai.sql` — promotes `crewai` (CrewAI) from `indexed` to `evidence_ranked` in the `developer` category. Sets `github_full_name = 'crewAIInc/crewAI'` and `github_repo_url` so the daily `github-snapshot-worker` picks up live star counts immediately on next run. Evidence: (1) GitHub 47k+ stars meets `github_score >= 90` threshold; (2) 8 relationship entries (LangChain, LiteLLM, Composio, Mem0, AgentOps, AutoGen) give `ecosystem_score > 50`; (3) ERC-8004 token #17997 manually verified (VERIFIED_MATCHES allowlist). Path 3 evidence gate satisfied (github >= 90 + 2 signals > 50). Seeds `agent_snapshots` row (score 85 initial; overwritten Sunday). `verified = false` — ERC-8004 token is verified but on-chain domain corroboration not yet complete. **STATUS: PENDING APPLY by Kris.**
## 2026-07-21 — Concept4Hub x402 compliance endpoints ingest (SR-G7)
- `20260721_0440_ingest_concept4hub_x402.sql` — inserts 3 rows into `bazaar_resources` for Concept4Hub's live x402-gated compliance API (concept-4-zeta.vercel.app). All three endpoints live-verified 2026-07-21 returning HTTP 402 + `x-payment-required` header (x402 v2, Base mainnet, payTo `0x271D2069F0e98B8aDbfcaA26B499dA4406598213`): (1) EU VAT validation — verify-vat-de, $0.05 USDC/call; (2) AI Agent KYA trust score — verify-agent, $0.05 USDC/call; (3) Corporate KYB registry check — verify-biz, $0.50 USDC/call (10× for company lookup). Note: original task referenced /vat /ofac /kyc paths (404); actual x402-gated paths use /api/v1/ prefix. Ingest as orphan rows (no agent entity — Concept4Hub has no confirmed GitHub repo; entity deferred). Evidence tier: self-reported (live 402 confirmed, no Bazaar CDP listing nor on-chain identity corroboration yet). No code changes required; rows will feed Guard v1 payTo resolution once the GIN index (20260719_1200) is applied. **STATUS: PENDING APPLY by Kris.**

## 2026-07-17 — HANKO ERC-8004 registry ingest (SR-G3)
- `20260717_0800_ingest_hanko_erc8004_registry.sql` — inserts `hanko_registry` (HANKO) as a `service`-category, `evidence_ranked` agent. HANKO is the ERC-8004 agent trust registry on Solana mainnet: Ed25519-typed attestations, bonded registration, karma 0–1000. Launched July 2026. Evidence tier: `verified_onchain` (Solana mainnet live per @hanko_registry, 2026-07-10). Initial scores: visibility 52, reputation 48 (conservative baseline — new infrastructure, no historical data). Seeds `agent_snapshots` row for the Sunday scoring run. One follow-up: `github_url` is NULL in this migration — Kris should confirm from @hanko_registry X bio and `UPDATE agents SET github_url='...' WHERE handle='hanko_registry'` if found. **STATUS: PENDING APPLY by Kris.**
## 2026-07-19 — Guard v1 wallet-binding + payTo lookup index (SR-H2)
- `20260719_1200_guard_v1_wallet_binding.sql` — GIN index `bazaar_resources_accepts_gin` (jsonb_path_ops) so `/api/guard/v1` resolves payTo addresses against 46K+ Bazaar listings via containment instead of seq scans, + `wallet_binding_check_v1` view (ERC-8004 registered owner vs Bazaar-advertised payTo per matched agent; match/mismatch/no_endpoint_data). Consumed by `src/lib/verifyCounterparty.js` (proceed→caution downgrade on mismatch, reason_code `wallet_address_mismatch`) and `/api/guard/v1`. Both consumers degrade gracefully until applied (route works un-indexed, binding check try/catches to null). Data reality at ship: 1 matched registration — view is the growth path, Bazaar lookup carries day one. x402_payers deliberately not referenced (B23 migration still unapplied). **STATUS: PENDING APPLY by Kris.**

## 2026-07-04 — snapshot archive refs for data availability (K13)
- `20260704_1000_proof_archive_refs.sql` — adds nullable `arweave_tx` + `archive_sha256` to `snapshot_anchors`. Each night `runtime/snapshot-anchor-worker.mjs` now serializes the day's canonical rows (`agent_id|rank|score|is_alive`, sorted by agent_id) to a deterministic JSON file, records its sha256, writes a local fallback copy to `/var/log/agentcrush/snapshot-archive/<date>.json`, and — once `ARWEAVE_JWK` is set on the VPS — uploads it to Arweave so the Merkle anchor is independently checkable forever. Exposed by `/api/verify` when present. Worker probes for the columns and degrades gracefully until applied; the anchor path never depends on them. **STATUS: PENDING APPLY by Kris.**

## 2026-07-04 — Bradley-Terry shadow scoring infrastructure (B29)
- `20260704_0430_agent_bt_scores.sql` — `agent_bt_scores` table (agent_id, category, bt_score, bt_rank, pair_count, fit_date; unique on agent_id+category+fit_date; RLS enabled, service-role only) + `agent_score_v3_bt_preview` shadow view (joins latest BT fit with v2.c rank for internal delta inspection). Populated by `runtime/bt-scoring-worker.mjs` (weekly Sunday 09:30 UTC). Zero public surface — internal shadow only. **STATUS: PENDING APPLY by Kris.**

## 2026-07-02 — watchlist webhook subscriptions (monitoring product v1, K10)
- `20260702_1500_watch_subscriptions.sql` — `watch_subscriptions` table: one row per webhook alert subscription (handles[], target_url, plaintext signing secret — service-role-only via RLS-no-policies, api_keys pattern; status active/paused/revoked; consecutive_failures; last_alerted_at watermark). Consumed by `POST /api/watchlist/subscribe` and `runtime/watchlist-alert-worker.mjs` (hourly timer). Code degrades gracefully until applied (subscribe returns 503 "not enabled", worker exits clean). **STATUS: PENDING APPLY by Kris.**

## 2026-06-16 — x402 payer scan results (B23)
- `20260616_0900_x402_payers.sql` — `x402_payers` table: on-chain verified USDC Transfer records for x402 settlement on Base. One row per tx (UNIQUE on tx_hash). Columns: payer_wallet, payee_address, resource_url (from Bazaar), tx_hash, block_number, amount_usdc (NUMERIC 6dp), network, tx_timestamp, matched_agent_id (nullable FK, Phase 2 identity match). Anon read; service-role write. Populated by `runtime/x402-payer-scan-worker.mjs` (01:30 UTC daily timer). Run topology checker (`runtime/x402-topology-checker.mjs --discover`) first to confirm direct-settlement assumption. **STATUS: PENDING APPLY by Kris.**

## 2026-06-13 — agent reliability score (foundation)
- `20260613_1100_agent_reliability.sql` — adds `is_alive` to `agent_snapshots` (forward-collected daily liveness, Ghost Index rule) + `agent_reliability_v1` view (rolling 30d/90d uptime with honest `coverage` states + immediately-accurate currently_alive/days_since_active). Seeds today's rows honestly. Idempotent. Powers `/api/reliability/v1`. **Apply before deploying the updated snapshot worker** (worker probes for the column and degrades safely, but applying first avoids a day of skipped liveness capture).


### 2026-06-12
- `migrations/20260526_1200_create_a2a_interactions.sql` — (ported from the May Seeker-lab branch with the a2a-verify endpoint, PR pending) `a2a_interactions` log table for the $0.001 A2A pre-transaction verification endpoint. Service-role write, used by /api/agent/{handle}/a2a-verify. **STATUS: PENDING APPLY by Kris (needed before the Seeker A2A demo run).**

### 2026-06-11
- `migrations/20260611_2100_glama_mcp_candidates.sql` — B8 MCP v2 ingestion staging. Creates `glama_mcp_candidates` (handle unique, repo/description/tool_count/attributes, promoted_at + promoted_agent_id). Populated weekly by `runtime/glama-mcp-fetcher.mjs` (dry-run default). Staging — NOT agents — because Glama's list API has no quality discriminator and bulk agent inserts would move the Ghost Index denominator; promotion is a separate Kris-gated step joining GitHub evidence (Virtuals-pipeline precedent). Service-role only.
- `migrations/20260611_2000_pcs_view.sql` — B7 Protocol Compatibility Score. Creates `agent_protocol_compatibility_v1` view: 0-4 integer per agent (ERC-8004 confidence-gated >= 0.75 / x402 / A2A agent card / MCP), all from already-collected signals (scanner JSONB, erc8004 registrations, payment_rails entries, mcp_server category). Anon SELECT granted (free open data). Consumed by `/api/pcs/v1` (distribution + leaderboard + per-handle). Degrades gracefully until applied.
- `migrations/20260611_1800_api_key_usage.sql` — B6 per-key Pro usage telemetry. Creates `api_key_usage_daily` (day/key_prefix/endpoint counters) + `bump_key_usage()` RPC (SECURITY DEFINER, service_role-only). Stores key PREFIX only (15 chars), never the key or hash. Written by `trackKeyUsage()` from the x402 gate (Pro passes) and `/api/agents/bulk`; read by the telemetry export worker (per-key JSON section + Telegram line). Degrades gracefully until applied.
  **STATUS: PENDING APPLY by Kris.**
- `migrations/20260611_1500_api_telemetry.sql` — B13 machine-traffic telemetry. Creates `api_telemetry_daily` (day/endpoint/ua_class/outcome counters, PK on the tuple) + `bump_api_telemetry()` RPC (SECURITY DEFINER, execute granted to service_role only). RLS: service-role only, no anon. Written fire-and-forget by `src/lib/telemetry.js` from the x402 gate (`gated_402`/`paid_pass`/`pro_pass` — the conversion funnel) and the main free endpoints (MCP per-tool, agents/find, trust/evaluate, ghost-index, changes). Read by `runtime/telemetry/telemetry-export-worker.mjs` (03:25 UTC daily → brain Fetchers JSON + Telegram line). Code degrades gracefully until applied (RPC 404s are swallowed).
  **STATUS: PENDING APPLY by Kris.**
- `migrations/20260611_1200_changes_today.sql` — B14 "What changed today". Creates `changes_today_v1` view: 7-day UNION feed of rank moves (day-over-day from `agent_snapshots`, gated |delta| ≥ 5 and score > 0), new agents (`agents.created_at`), tier promotions (`tier_promoted_at`), deaths (30-day liveness window expired, Ghost Index rule) and resurrections (first `events` row after 30+ days of silence). Adds `events_agent_created_idx` on `events(agent_id, created_at DESC)`. View is security-definer (Postgres default) over the service-role-only `agent_snapshots`; anon gets SELECT on the view only. Consumed by `/changes`, `/api/changes/v1`, `/changes.xml`, homepage strip — all degrade gracefully until applied.
  **STATUS: PENDING APPLY by Kris.**

### 2026-06-10
- `migrations/20260610_2200_proof_of_index.sql` — B15 Proof-of-Index. Creates `proof_of_index` table (snapshot_date PK, digest_sha256, record_count, chain, tx_hash, posted_at, status pending/posted/failed). RLS: public read (digests are meant to be verified by anyone), service-role write. Written by `runtime/proof-of-index/proof-of-index-worker.mjs` (daily 00:15 UTC timer), read by `/api/proof-of-index/v1`, `/methodology#proof-of-index`, and oracle attestations. Code degrades gracefully until applied.
  **STATUS: PENDING APPLY by Kris.**
- `migrations/20260610_1300_api_keys.sql` — Pro API keys for the $29/mo AgentCrush Pro subscription. Creates `api_keys` table (key_hash unique, key_prefix, key_once one-time plaintext, email, plan, status active/past_due/revoked, Stripe customer/subscription/checkout-session ids, timestamps) + indexes on session and subscription ids. RLS enabled with no policies — service-role only. Keys are issued by the Stripe webhook on `checkout.session.completed` (metadata.product=pro_api), retrieved once via `/api/keys/by-session`, validated in `src/proxy.js` (skips x402 gate) and `/api/agents/bulk` (500-handle cap). Until applied, Pro checkout works but key issuance fails (webhook 500s and Stripe retries — apply before first sale).
  **STATUS: PENDING APPLY by Kris.**

### 2026-06-08
- `migrations/20260608_1000_restore_model_family_v14.sql` — **URGENT RESTORATION.** Restores `agent_score_model_family_v1` to v1.4-with-deployment (HF 30% + derivatives 20% + LMArena 25% + citations 15% + deployment 10%) plus the dependent wrapper view `agent_score_model_family_v1_with_confidence`. Both were dropped by today's earlier `20260608_0920` which mistakenly assumed model_family had no scoring view and replaced it with a simpler v1.0 lacking columns the rankings page depends on. `/rankings/model-families` was broken in prod between apply of 0920 and apply of this migration. `/api/model-families/v1` route also rewritten to consume v1.4 columns + confidence_tier.
  **STATUS: PENDING APPLY by Kris (URGENT).**
- `migrations/20260608_0920_model_family_scoring_view.sql` — Creates `agent_score_model_family_v1` view. Methodology v1.0-model-family-v0: expert visibility 40% (analyst-curated proxy for HF/LMSYS/derivatives/adoption pending ingestion) + GitHub stars 20% (log-scaled) + followers 15% (log-scaled) + reputation 15% + recency 10%. Evidence-ready: 3-of-5 signals AND visibility_score ≥ 50. Backs `/api/model-families/v1`. v1.1 will replace expert_visibility with ingested sub-signals.
  **STATUS: PENDING APPLY by Kris.**
- `migrations/20260608_0910_backfill_mcp_activity.sql` — Fixes Ghost Index measurement gap. Sets `activity_status='active'` + `last_event_at=NOW()` for 15 mcp_server rows seeded 2026-06-07 without activity columns (caused 0/15 alive readout despite all being live official MCP repos). Idempotent.
  **STATUS: PENDING APPLY by Kris.**
- `migrations/20260608_0900_model_family_seed_big10.sql` — model_family scoring seed for the big 10 models. UPSERTs evidence-ranked entries for: OpenAI/GPT-4o (95), Anthropic Claude model (94), Google Gemini (88), Meta Llama (86), Alibaba Qwen (83), DeepSeek (80), Mistral (76), xAI Grok (72), Cohere Command (65). Hermes (82) already seeded 2026-06-07. Updates existing low-score handles (gemini/llama/qwen/deepseek/mistral/cohere) and inserts new handles (openai, anthropic_claude, xai_grok). Seeds initial agent_snapshots with baseline rank + GitHub stars. Scoring rubric: HF downloads 25% + LMSYS rank 25% + GitHub stars 15% + derivative count 15% + agentic adoption 20%. Idempotent (ON CONFLICT DO UPDATE / DO NOTHING).
  **STATUS: PENDING APPLY by Kris.**

### 2026-06-07 (continued)
- `migrations/20260607_2100_seed_claude_code_nous_research.sql` — Adds Claude Code (Anthropic, developer, evidence_ranked, visibility 92) and Nous Research / Hermes (model_family, evidence_ranked, visibility 82). Both seeded with initial agent_snapshots. **STATUS: PENDING APPLY by Kris.**
- `migrations/20260607_1400_ghost_index.sql` — G-1 Ghost Index. Creates `ghost_index_daily` table (snapshot_date PK, liveness_score, total/alive/ghost agents, category_breakdown JSONB, tier counts). Creates `ghost_index_live` view for real-time computation (alive = activity_status=active OR last_event_at<30d). Seeds today's first snapshot. RLS: anon read, service_role write. Worker runs nightly 23:50 UTC.
  **STATUS: PENDING APPLY by Kris.**

### 2026-06-07
- `migrations/20260607_0900_mcp_server_category.sql` — R-4.3 MCP Server Index (v3 — extends check constraint). **Step 0:** `DROP CONSTRAINT agents_primary_category_check` + `ADD CONSTRAINT` with 5 values (adds `mcp_server` to model_family/tokenized/service/developer). Creates `mcp_server_metadata` table (tool_count, resource_count, transport_types, registry_listings, mcp_spec_version, server_url, npm_package, pypi_package, npx_install). Seeds 15 top MCP servers using correct column names (display_name/bio/primary_category/website_url). Creates `agent_score_mcp_server_v1` view: stars 30% + tool_count 25% + registry_count 20% + forks 15% + followers 10%. Fully idempotent.
  **STATUS: APPLIED 2026-06-07 by Kris (v3).** v1 failed on wrong column names; v2 failed on check constraint; v3 succeeded.

### 2026-06-06
- `migrations/20260606_2200_weekly_digest_sections.sql` — Auto Weekly Digest (Phase R-3.1). Creates `weekly_digest_sections` table (week_id PK + ecosystem_section TEXT + briefs_included + model + token usage + timestamps). Updated-at trigger. RLS enabled with anon-read policy; service_role bypasses RLS for worker writes. NOTIFY pgrst at end to refresh PostgREST schema cache. Idempotent (CREATE IF NOT EXISTS + DROP/CREATE policy + trigger).
  **STATUS: PENDING APPLY by Kris.** Auto Weekly Digest worker scheduled Sundays 19:00 UTC; until table exists the worker errors gracefully and the `/weekly/[week]` page renders the "Ecosystem section pending" placeholder.

### 2026-05-26
- `migrations/20260526_1000_confidence_tier_all_categories.sql` — Extends confidence_tier wrapper pattern (established in 20260523_0753) to remaining 3 categories. Creates `agent_score_tokenized_v1_with_confidence` (6 signals), `agent_score_service_v1_with_confidence` (6 signals), and `agent_score_developer_v2c_with_confidence` (developer uses active_weight_total fraction directly, cutoffs ≥0.95/0.75/0.55). All non-destructive CREATE OR REPLACE VIEW — base views unchanged. Completes Caliber-inspired structural primitive across all 4 category scoring views.
  **STATUS: APPLIED 2026-05-26 by Kris.** Verified: tokenized → high, service → medium, developer → medium (expected — thin coverage on many service agents).
- `migrations/20260526_1100_risk_flags_view.sql` — Risk flags infrastructure. Caliber methodology follow-up (b). Creates helper function `build_risk_flag()` + per-category risk-flag views. Implements 2 of 4 rules where data exists: (1) `concentration_risk` for tokenized (top10_holder_pct > 80%, joins virtuals_agents); (2) `dormancy_risk` for developer (github_pushed_at NULL or > 90 days, joins agent_score_v2_top50_public_candidate). Unified view `agent_risk_flags_v1` (UNION of per-category views). Stubs for sybil_risk + volume_anomaly_risk pending data ingestion. All non-destructive — no changes to base tables or scoring views.
  **STATUS: APPLIED 2026-05-26 by Kris.** Views created in Postgres. PostgREST schema cache needs `NOTIFY pgrst, 'reload schema'` in SQL editor to expose via REST API (cosmetic — no UI consumers yet).

### 2026-05-23
- `migrations/20260523_0753_score_confidence_tier.sql` — Caliber methodology lesson applied (smallest durable diff). Creates `score_confidence_tier(signals_present, signals_total)` function mapping signal coverage to {high, medium, low, provisional} with cutoffs 95/75/55%. Creates wrapper view `agent_score_model_family_v1_with_confidence` exposing base v1.4 view + new `confidence_tier` column. Non-destructive: base view unchanged, consumers opt in per page. Expected end-state: Qwen/Gemini/DeepSeek/Llama/Mistral/Cohere → high (5/5); Hermes → medium (4/5). Filed as separate Queue items: (b) risk_flags JSONB, (c) credibility weighting, methodology page changelog, extending the wrapper pattern to tokenized/service/developer.
  **STATUS: APPLIED 2026-05-23 by Kris.**
- `migrations/20260523_0746_ingest_blueagent.sql` — Ingest BlueAgent (@blueagent_) entity surfaced via Ajsa social brief 2026-05-23. INSERT-only on `agents` table: handle `blueagent`, entity_type `platform`, ecosystem_layer `infrastructure`, github `madebyshun/blue-agent`, website `https://blueagent.dev`, tier `indexed`. Tier will auto-promote to `evidence_ranked` once developer scoring view picks up GitHub signal. Token $BLUEAGENT (0xf895783b2931c919955e18b5e3343e7c7c456ba3, Base) NOT added to tokenized ranking — needs MC/liquidity/holder signals from token adapters. 34 x402 endpoints already in `bazaar_resources` via daily Bazaar ingest; explicit agent↔resources linking deferred (no agent_id FK exists yet — separate schema decision). Idempotent via ON CONFLICT (handle) DO UPDATE.
  **STATUS: APPLIED 2026-05-23 by Kris.**

### 2026-05-22
- `migrations/20260522_2100_create_agent_payments_stack.sql` — Phase 3.5 Week 1: creates `agent_payments_stack_projects` table (taxonomy of payments-stack projects, distinct from `agents` which holds entities with handles) + `agent_payments_stack_v1` view that computes `layers_spanned` + weighted `stack_coverage_score` (L0=4, L1=3, L2=2, L3=4, L4=5, L5=3). Seeds ~35 projects from Keyrock "Who Pays The Agent?" May 2026 6-layer map: Coinbase + Stripe (5/6 layers each), Circle (4/6), Tempo, Base, Solana, Arc, VisaNet, Safe, AgentKit, MoonPay OWS, Privy, Dynamic, ZeroDev, NEAR AI Wallets, CCTP, deBridge, Bridge, LayerZero, BVNK, x402, MPP, Google AP2, ACP, Circle Nanopayments, Visa Intelligent Commerce, Mastercard Agentic Tokens, Amex ACE, ERC-8004, AIS-1, Virtuals, ElizaOS, Felix, Nansen, Olas, Fetch Agent Launch, Brex, CoW Protocol. Idempotent via ON CONFLICT (slug). Anon RLS read enabled per registry-mirror pattern. See [[Decisions/2026-05-22-phase-35-agent-payments-stack-index]] (brain) for full scope.
  **STATUS: APPLIED 2026-05-22 by Kris (re-applied 2026-05-23, no-op via ON CONFLICT).**

### 2026-05-16
- `migrations/20260516_2210_service_v11_forks_replaces_xp.sql` — Service methodology v1.1. Replaces v1.0 cross_protocol_score placeholder (uniformly 25 for all 28 agents — all came from A2A only) with `forks_score = LEAST(100, ROUND(LOG10(forks) * 22))`. Why forks > stars for service agents: forks measure active engagement (use/modify) vs passive starring. Top 15 A2A repos range 38 → 2,399 forks. Composite weights unchanged (adoption 25 / quality 20 / activity 15 / protocols 15 / forks 15 / social 10). End-state: a2aproject/A2A still #1 at 77 (was 70). Methodology v1.0-service-v0 → v1.1-service-forks. Cross-protocol presence parked in cross_protocol_presence table for v1.2 (currently 0 matches for all agents — agent economy hasn't yet penetrated cross-protocol descriptions).
  **STATUS: APPLIED 2026-05-16 by Kris.**
- `migrations/20260516_2200_tokenized_v11_tvl_replaces_xp.sql` — Tokenized methodology v1.1. Replaces v1.0 cross_protocol_score placeholder (was NULL for all 16 agents) with `tvl_score = LEAST(100, ROUND(LOG10(tvl_usd) * 14))`. TVL = capital locked in token-related contracts (governance/staking/LP) — different dimension from market cap or liquidity. Real data range: $22K → $1.5M across the 16 agents. Composite weights unchanged (mc 25 / liq+vol 20 / holders 15 / momentum 10 / TVL 15 / social 15). End-state: aixbt #1 at composite 82 (was 70 in v1.0), TIBBIR #2 at 73, GAME #3 at 67. All 16 agents now have 6/6 signals (except 2 with mc=0 → 5/6). Methodology v1.0-tokenized-v0 → v1.1-tokenized-tvl.
  **STATUS: APPLIED 2026-05-16 by Kris.**
- `migrations/20260516_2100_tighten_cross_protocol_keywords.sql` — Round 2 fix for cross_protocol_search_keywords. Round 1 (20260516_2000) kept lowercase 5+ char single-word names; that allowed "predi" → 387 prefix-overlap false positives ("prediction", "predict", "predicate"). This migration STRICTLY drops all bare single-word names; only $TICKER + multi-word/dotted phrases. Trade-off: loses "aixbt" bare-name match but keeps $AIXBT/$aixbt. After re-run: ~0 matches for most agents (agent economy hasn't yet started referencing Virtuals tokens in cross-protocol descriptions). Triggered the strategic pivot to TVL (tokenized) + forks (service) for v1.1 — concrete data beats empty placeholder.
  **STATUS: APPLIED 2026-05-16 by Kris.**
- `migrations/20260516_2000_fix_cross_protocol_keywords.sql` — Round 1 fix for cross_protocol_search_keywords. Initial keywords had two bugs: bare "port" matched 1,114 results (regex docs, USB ports, etc.); $$PORT double-dollar from leading-$ in ticker. Fixed by stripping leading $ and requiring multi-word/dotted names. Superseded by 20260516_2100 (round 2 was stricter still).
  **STATUS: APPLIED 2026-05-16 by Kris.**
- `migrations/20260516_1900_create_cross_protocol_presence.sql` — Creates `cross_protocol_presence` table + `agents.cross_protocol_search_keywords TEXT[]`. Generic equivalent of model_family_deployments for tokenized + service categories. Aggregator `runtime/cross-protocol-aggregator.mjs` ILIKE-scans 6 source tables for keyword matches. After investigation (see 20260516_2100 entry), the agent economy hasn't yet penetrated cross-protocol descriptions enough to populate this — table is in place, populated, but unweighted in composite for v1.1. Will activate as v1.2 signal when match volume becomes meaningful.
  **STATUS: APPLIED 2026-05-16 by Kris.**
- `migrations/20260516_1700_service_scoring_view.sql` — Step (f) of the Category Index Pivot. Third category index. Creates `agent_score_service_v1` view joining agents → a2a_agents (via github_full_name) AND agents → agentverse_agents (via agentverse_id). Methodology v1.0-service-v0: adoption (25%, GH stars OR Agentverse interactions log-scaled, max wins) + source quality (20%, a2a signal_strength OR Agentverse rating × 20) + activity recency (15%, age-decay since GH push or AV last-seen) + protocol breadth (15%, count of topics/protocols × 25) + cross-protocol presence (15%, count of distinct surfaces × 25 — v0 covers A2A + Agentverse only; v1.1 adds ERC-8004 + Bazaar) + social (10%, placeholder NULL). Evidence-ready: 3-of-6 AND ≥1 adoption signal. Includes primary OR secondary 'service' category. Required pre-step: patched `scripts/promote-a2a-to-agents.mjs` to set primary_category='service' on insert, then UPDATE-backfilled 28 existing A2A-sourced agents (already in agents table from prior ingestion) to primary_category='service'. End-state: 28 evidence-ready service agents. Top: a2aproject/A2A (23K stars) 70, a2aproject/a2a-python (1907) 69, EvoMap/evolver (7414) 67.
  **STATUS: APPLIED 2026-05-16 by Kris. 28 service agents ranked.**
- `migrations/20260516_1500_tokenized_scoring_view.sql` — Step (e) of the Category Index Pivot. Second category index. Creates `agent_score_tokenized_v1` view joining agents → virtuals_agents via virtuals_id BIGINT. Includes agents where primary_category='tokenized' OR 'tokenized' is in secondary_categories (multi-category support — aixbt is primary=developer + secondary=tokenized). Economics-first methodology v1.0-tokenized-v0: market cap 25% (log-scaled USD × 12) + liquidity/volume basket 20% (liquidity log × 16 weighted 65%, volume log × 13 weighted 35%) + holders basket 15% (count log × 18 weighted 55%, inverse top10 concentration weighted 45%) + price momentum 10% (bounded ±50 around neutral 50, extreme volatility >100% treated neutral) + cross-protocol 15% (v1.0 proxy via bot_fetch_friendliness_score, v1.1 will scan Bazaar/ERC-8004/Agentverse) + social visibility 15% (v1.0 binary curated flag, v1.1 X+FC engagement). Evidence-ready: 3-of-6 signals AND ≥1 economic (mc/liquidity/holders > 0). Also adds aixbt secondary_categories=['tokenized']. End-state: 16 evidence-ready (aixbt 70 lead, TIBBIR 60, GAME 54, …). Honeypot-aware: low liquidity ($5K-$130K range) correctly suppresses composite even when market cap is high.
  **STATUS: APPLIED 2026-05-16 by Kris. 16 tokenized agents ranked, aixbt #1 via cross-category listing.**
- `migrations/20260516_1200_plumb_deployment_into_model_family_view.sql` — Step (c.4.b). Replaces `agent_score_model_family_v1` with **v1.4-with-deployment** — methodology COMPLETION, all 5 signal slots filled. Repurposes the previously-NULL `social_score` slot as `deployment_score` (HN/Reddit was commodity; cross-protocol deployment mentions are the moat). `deployment_score = LEAST(100, ROUND(LOG10(SUM(deployment_count)) * 30))`. Adds raw aggregates total_deployments / sources_with_deployments / top_source_deployments / deployments_by_source. Composite weights unchanged: HF 30 / der 20 / LM 25 / cites 15 / dep 10. Evidence-ready rule extended: deployment counts as capability signal alongside derivatives/LMArena/citations. All 5 model_family seeds now evidence-ready: Qwen 85, Gemini 82, DeepSeek 75, Llama 70, Hermes 34 (the methodology rule correctly admits Hermes once it has 4 signals; low composite reflects its real footprint).
  **STATUS: APPLIED 2026-05-16 by Kris. Verified end-state matches projections.**
- `migrations/20260516_1100_create_model_family_deployments.sql` — Step (c.4). Creates `model_family_deployments` aggregation table. PK is (model_family_handle, source_table). Columns: deployment_count INTEGER, sample_matches JSONB (top-10 sample rows for transparency), match_keywords TEXT[], last_aggregated_at. Adds `agents.model_family_search_keywords TEXT[]` with seed keywords for all 5 model_family agents (Hermes uses "nous hermes"/"hermes-3"/"nousresearch" — avoids bare "hermes" false-positive risk). Populated by `runtime/deployment-aggregator.mjs` which ILIKE-scans text fields across agents/bazaar_resources/erc8004_registry/agentverse_agents/virtuals_agents/a2a_agents. **This is the moat signal — only AgentCrush has the unified cross-protocol index to compute it.** No external API calls; pure SQL aggregation.
  **STATUS: APPLIED 2026-05-16 by Kris. Adapter run produced 30 rows: Gemini 144 total deployments (top), Qwen 72, Llama 63, DeepSeek 38, Hermes 8.**
- `migrations/20260516_0930_plumb_citations_into_model_family_view.sql` — Step (c.3.b). Replaces view with v1.3-hf+lmarena+derivatives+citations. Plumbs `citations_score = LEAST(100, ROUND(LOG10(SUM(citation_count)) * 16))` per agent via `agents.semantic_scholar_paper_ids` → `paper_citations.arxiv_id` (LATERAL unnest + REGEXP_REPLACE 'arxiv:' prefix). Adds raw aggregates total_citations / total_influential_citations / papers_matched_count / top_paper_citations. Methodology v1.2 → v1.3.
  **STATUS: APPLIED 2026-05-16 by Kris. Hermes hit evidence-ready at composite 31 from citations alone (3 signals + citations as capability).**
- `migrations/20260516_0900_create_paper_citations.sql` — Step (c.3). Creates `paper_citations` aggregation table (Semantic Scholar mirror). PK is canonical S2 paperId (40-char hex). Columns: arxiv_id, doi, corpus_id, title, authors JSONB, venue, publication_year/date, citation_count, influential_citation_count, reference_count, abstract, fields_of_study, raw_payload, payload_hash, lifecycle (first_seen/last_seen/removed_at). Adds `agents.semantic_scholar_paper_ids TEXT[]` storing tokens like "arxiv:2408.11857". Seeds 13 canonical papers across the 5 model_family agents (Hermes 1, Gemini 2, DeepSeek 3, Qwen 4, Llama 3). Populated by `runtime/citations-adapter.mjs` (free API tier ~3.5s sleep, with `SEMANTIC_SCHOLAR_API_KEY` env: 1.1s sleep). Adapter has built-in 429 backoff and `--skip-existing` mode for retries.
  **STATUS: APPLIED 2026-05-16 by Kris. Initial fetch 7/13 papers, backfill with S2 API key brought it to 12/13 (only arxiv:2312.11805 remains 404 — paper not in S2 under that ID). Real citations: Llama 51,449 / Qwen 13,617 / DeepSeek 6,556 / Gemini 3,528 / Hermes 33.**

### 2026-05-15
- `migrations/20260515_2330_seed_qwen_llama_model_family.sql` — Seeds Qwen and Meta Llama as `model_family` agents so the v1.2 view has more than just Gemini + DeepSeek populated. INSERT new agent `qwen` (hf_author='Qwen', 8 LMArena keys covering top variants 1418–1470 BT incl. qwen3.5-max-preview, qwen3.6-max-preview, qwen3-235b-a22b-instruct-2507). UPDATE existing `llama` row (was mis-categorized as 'developer'): primary_category='model_family', hf_author='meta-llama', 8 LMArena keys covering Meta-authored variants only (llama-4-maverick, llama-3.1-405b-{bf16,fp8}, llama-4-scout, llama-3.3-70b, llama-3.1-70b, llama-3-70b, llama-3.1-8b — explicitly excludes NVIDIA Nemotron / AllenAI Tulu derivatives which correctly count toward Meta's derivatives_score instead). Projected scores from v1.2 formulas: Qwen ~69 composite (HF~100+LM=96+Der=63 → evidence-ready); Meta Llama ~56 composite (HF~96+LM=73+Der=54 → evidence-ready). Both clear the 3-of-5 + capability-signal rule on apply. All values verified against live `hf_models`, `hf_derivatives`, `lmarena_models` tables before writing the migration. Idempotent (ON CONFLICT for insert, WHERE-guarded UPDATE for llama).
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260515_2200_plumb_derivatives_into_model_family_view.sql` — Step (c.2.b). Replaces `agent_score_model_family_v1` with v1.2-hf+lmarena+derivatives. Plumbs `derivatives_score = LEAST(100, ROUND(LOG(10, GREATEST(1, SUM(derivatives_count))) * 25))` per `base_author`, joined to agents via `hf_author`. Adds raw aggregates total_derivatives / base_models_with_derivatives / top_base_derivatives_count / total_derivative_downloads. Composite weights unchanged (HF 30 / der 20 / LM 25 / cites 15 / social 10). First two evidence-ready model_family agents on apply: Gemini (composite=67) and DeepSeek (composite=61). Hermes stays not-yet at composite=27 (no LMArena coverage, only 21 declared derivatives → 2/5 signals). Idempotent (DROP VIEW IF EXISTS CASCADE then recreate).
  **STATUS: APPLIED 2026-05-15 by Kris via Supabase dashboard. Verified: Gemini 67, DeepSeek 61, Hermes 27 — matches projections exactly.**
- `migrations/20260515_2030_create_hf_derivatives.sql` — Step (c.2) of the Category Index Pivot. Creates `hf_derivatives` aggregation table. PK is canonical `base_model` HF id ("owner/name"). Columns: `base_author` (owner prefix), `derivatives_count` INTEGER, `derivatives_total_downloads` BIGINT, `derivatives_total_likes` INTEGER, `sample_derivative_ids` JSONB (top 10 by downloads for transparency display), `last_aggregated_at`, plus `created_at` / `updated_at` with touch trigger. Indexes on `derivatives_count DESC`, `derivatives_total_downloads DESC`, `base_author`, `last_aggregated_at DESC`. Populated daily by `runtime/hf-derivatives-aggregator.mjs` which scans `hf_models.tags` for `base_model:OWNER/NAME` (and `:finetune:` / `:quantized:` / `:adapter:` / `:merge:` variants) — local aggregation against the cached `hf_models` table, no HF API calls. Second capability signal for `model_family` scoring after LMArena. No scoring impact in this migration; linkage into `agent_score_model_family_v1.derivatives_score` is a SEPARATE downstream migration (sketch: `LEAST(100, ROUND(LOG(10, GREATEST(1, SUM(derivatives_count) GROUP BY base_author)) * 25))`).
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260515_1900_plumb_lmarena_into_model_family_view.sql` — Step (c.1.b) of the Category Index Pivot. Plumbs LMArena Bradley-Terry scores into `agent_score_model_family_v1`. Adds `agents.lmarena_model_keys TEXT[]` (joins agent → multiple LMArena variants). Backfills 3 seeds (Hermes → 4 variants, DeepSeek → 4, Gemini → 4). Replaces view: `lmarena_score` now computed via `LEAST(100, ROUND((MAX(arena_score) - 700) / 8))` mapping BT 700-1500 → 0-100. Methodology version bumps `v1.0-hf-only` → `v1.1-hf+lmarena`. Evidence-ready still requires 3-of-5 signals AND ≥1 capability — with HF+LMArena only, 2-of-5 means still false; derivatives (step c.2) is the unlock. Idempotent.
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260515_1137_create_lmarena_models.sql` — Step (c.1) of the Category Index Pivot. Create `lmarena_models` table to mirror the canonical LMArena (Chatbot Arena) Bradley-Terry leaderboard. PK is normalized `model_name` (lowercased, date-suffix stripped). Columns: `display_name`, `organization`, `arena_score` (BT rating, ~700..1500), `arena_rank`, `votes`, `license`, `model_url`, `category_ranks` JSONB (per-category sub-rankings: hard / coding / vision / style_control / etc.), `leaderboard_publish_date`, `raw_payload` JSONB, sha256 `payload_hash`. Lifecycle: `first_seen_at`, `last_seen_at`, `removed_at` (soft-remove on disappearance). Indexes on `arena_score DESC`, `arena_rank ASC`, `organization`, `votes DESC`, `last_seen_at DESC`, `payload_hash`. `updated_at` touch trigger. Source: HF dataset `lmarena-ai/leaderboard-dataset` (config=text, split=latest, ~8.8k category rows collapsed to ~600 unique models). Populated by `runtime/lmarena-adapter.mjs`. Highest-leverage source signal for the `model_family` agent category — feeds the `lmarena_score` column reserved in `agent_score_model_family_v1`. No scoring impact in this migration; linkage to `agents` happens in a separate downstream migration (planned: `agents.lmarena_model_keys` text[] + view update mapping max(arena_score)→0..100 via `LEAST(100, ROUND((MAX(arena_score) - 700) / 8))`).
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260515_1600_model_family_scoring_view.sql` — Step (c) of the Category Index Pivot. Adds `agents.hf_author` column (joins to `hf_models.author`). Backfills the 3 model_family seeds (NousResearch, deepseek-ai, google). Creates view `agent_score_model_family_v1` aggregating HF signals by author into 5 sub-scores (downloads, likes, recency, breadth, top_model) → composite `hf_score`. Reserves NULL columns for future signal slices (derivatives, LMArena, citations, social) — top-level weights: HF 30 / derivatives 20 / LMArena 25 / citations 15 / social 10 (Kris-approved 2026-05-15). `evidence_ready_for_public_rank` is **strict**: requires 3 of 5 signals AND at least one of (derivatives, LMArena, citations). Since those adapters haven't shipped, every model_family agent is `evidence_ready = false` today. /rankings/model-families launches empty with methodology transparency. Rankings populate as adapters land. Methodology version: 'v1.0-hf-only'. Design doc: `agentcrush-brain/Decisions/2026-05-15-model-family-scoring-design.md`.
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260515_1430_create_hf_models.sql` — Step (b) of the Category Index Pivot. Create `hf_models` table for the daily HuggingFace model-index mirror. Read-only mirror of `huggingface.co/api/models`; one row per HF `model_id` ("owner/name"). Stores normalized fields (author, pipeline_tag, tags JSONB, downloads, likes, library_name, gated, created_at_hf, last_modified_at) plus full `raw_payload` JSONB and a sha256 `payload_hash` for change detection. Lifecycle columns: `first_seen_at`, `last_seen_at`, `removed_at` (soft-remove when a row falls out of the top-N fetch). Indexes on `downloads DESC`, `likes DESC`, `author`, `pipeline_tag`, `last_modified_at DESC`, `last_seen_at DESC`, `payload_hash`. `updated_at` touch trigger. Populated by `runtime/hf-models-adapter.mjs` — fetches top ~10k by downloads. Source signal for the `model_family` agent category. Promotion into the `agents` table is a SEPARATE gated step (planned threshold: `downloads > 100,000` AND author in known-model-family allowlist). No scoring impact.
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260515_1200_add_agent_categories.sql` — Step (a) of the Category Index Pivot. Adds `agents.primary_category` (text, required, default 'developer', CHECK in 4 values), `agents.secondary_categories` (text[], max 1 entry, must differ from primary_category, same enum), `agents.socially_visible` (bool, default FALSE — metadata flag for tokenized agents with social/KOL footprint since Social/KOL is deferred as a standalone category). Backfill: re-maps `tier='virtuals_economic'` → `primary_category='tokenized', tier='indexed'`. Re-maps `tier='agentverse_service'` → `primary_category='service', tier='indexed'`. Seeds 3 known model_family agents (nousresearch_hermes_agent, deepseek, gemini); HF adapter (step b) will discover the rest. Sets socially_visible=TRUE on aixbt. Indexes on primary_category, secondary_categories (GIN), socially_visible. Idempotent. Tier system reverts to universal — old tier-as-category values (virtuals_economic, agentverse_service) remain in CHECK constraint for transitional safety but are now unused. Decision doc: `agentcrush-brain/Decisions/2026-05-14-category-index-pivot.md`.
  **STATUS: Written — requires manual apply via Supabase dashboard.**

### 2026-05-14
- `migrations/20260514_2100_update_evidence_ready_rule.sql` — Update `agent_score_v2_rank_comparison.evidence_ready_for_public_rank` rule. Adds third OR clause: `(github_score >= 90 OR package_usage_score >= 90 OR ecosystem_score >= 90) AND (count of signals > 50) >= 2`. Top-tier on any primary signal counts, provided multi-signal corroboration (prevents vanity-metric / signal-manipulation promotions). Kris-approved 2026-05-14 — canonicalizes the app-layer override that was previously in `src/app/rankings/page.js`.
  **STATUS: APPLIED 2026-05-14 by Kris via Supabase dashboard.**
- `migrations/20260514_1819_extend_agents_tier_for_external_ecosystems.sql` — Extend `agents.tier` CHECK constraint to accept two new tier values (`virtuals_economic`, `agentverse_service`) alongside the existing core track (`evidence_ranked`, `indexed`, `archived`). Adds nullable cross-reference columns `agents.virtuals_id BIGINT` and `agents.agentverse_id TEXT` linking promoted rows back to `virtuals_agents` / `agentverse_agents` source tables. Partial UNIQUE indexes enforce at-most-one mapping per source id while allowing many NULLs. Enables the 3-tier promoter scripts. Kris-approved scope 2026-05-14 — these tiers stay OUT of the main `/rankings` view to preserve "decision-grade reputation" positioning.
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260514_1716_create_a2a_agents.sql` — Create `a2a_agents` table for the external A2A (Agent-to-Agent Protocol) activity crawler v0. Read-only mirror of GitHub repos that declare A2A support via topics (`a2a-protocol`, `agent2agent`, `agent-to-agent`, `a2a`, `agent-protocol`), dependencies (`@google/a2a-sdk`, `@a2a-project`), or description keyword (`"A2A protocol"`). One row per `repo_full_name` (UNIQUE). Stores normalized fields (repo_url, name, owner, description, stars, forks, language, topics, homepage_url, discovery_method, last_pushed_at, signal_strength 0..100) plus `raw_payload` and a sha256 `payload_hash` for change detection. Indexes on `signal_strength DESC`, `stars DESC`, `last_seen_at DESC`, `discovery_method`. `updated_at` touch trigger. v0 scope is GitHub discovery only; live-endpoint pinging is deferred to v1. No scoring impact. Populated by `runtime/a2a-crawler.mjs`.
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260514_1200_create_virtuals_agents.sql` — Create `virtuals_agents` table for the daily Virtuals Protocol agent-index mirror. One row per Virtuals numeric id; stores name, ticker, description, token_address (Base), market_cap / fdv / tvl / price denominated in VIRTUAL token (Virtuals API native), liquidity_usd + volume_24h_usd (USD-denominated), holders, top10_holder_pct, price_change_pct_24h, category, archetype (`role`), image/twitter URLs, plus full raw_payload JSONB and a sha256 payload_hash for change detection. Indexes on name, token_address, market_cap_virtual DESC, market_cap_usd DESC, last_seen_at DESC, ticker. updated_at touch trigger. Read-only mirror, no scoring impact. Populated by `runtime/virtuals-agents-adapter.mjs`.
  **STATUS: Written — requires manual apply via Supabase dashboard.**
- `migrations/20260514_0530_create_agentverse_agents.sql` — Create `agentverse_agents` table for the Agentverse (Fetch.ai) read-only adapter. Read-only mirror of the public `POST https://agentverse.ai/v1/search/agents` index. PK `agentverse_id` (bech32 address). Stores normalized fields (name, description, category, address, endpoint_url, is_active, status, protocols, runtime, interactions_count, rating, uptime_pct, tags) plus `raw_payload` and a sha256 `payload_hash` for change detection. Indexes on name, address, is_active, last_seen_at DESC, payload_hash. `updated_at` touch trigger. Idempotent upserts on `agentverse_id`; `last_seen_at` bumps every run. No scoring impact. Populated by `runtime/agentverse-agents-adapter.mjs`.
  **STATUS: Written — requires manual apply via Supabase dashboard.**

### 2026-05-13
- `migrations/20260513_2030_erc8004_registry_multichain_checkpoint.sql` — Multi-chain + checkpoint support for `erc8004_registry`. Adds `mint_block` column, changes PK from `(token_id)` to `(token_id, chain)` (same token id can exist on Base AND Ethereum), creates `erc8004_sync_state` table for per-chain checkpoint (last_scanned_block, run history, error state) so daily runs resume from where they left off instead of re-scanning the full block range. Compatible with v1 (additive on empty table).
  **STATUS: APPLIED 2026-05-13 by Kris via Supabase dashboard.**
- `migrations/20260513_1948_create_erc8004_registry_sync.sql` — Create `erc8004_registry` table for the daily ERC-8004 AgentRegistry sync on Base mainnet (contract `0x8004a169fb4a3325136eb29fa0ceb6d2e539a432`). Stores `token_id` (PK), `owner_address`, `metadata_uri`, `agent_name`, `endpoints` (jsonb), `x402_supported`, `metadata_hash` (sha256 for change detection), `chain` (default `'base'`), `registered_at` (set on insert), `last_seen_at` (bumped each run). Indexes on `agent_name`, `owner_address`, partial index on `x402_supported`, and `registered_at DESC` for "new this week" queries. Distinct from `agent_erc8004_registrations` (AC-agent ↔ token matches via 8004scan). Populated by `runtime/erc8004-registry-sync.mjs`.
  **STATUS: APPLIED 2026-05-13 by Kris via Supabase dashboard.**
- `migrations/20260513_1500_add_bot_fetch_friendliness.sql` — Add `agents.bot_fetch_friendliness` (jsonb) and `agents.bot_fetch_friendliness_score` (smallint) plus index `idx_agents_bot_fetch_friendliness_score`. Stores per-agent machine-discoverability scan results: presence of `/.well-known/x402`, `/.well-known/agent-card.json`, `/.well-known/mcp.json`, OpenAPI spec, and permissive robots.txt. Display-only — NOT a ranking input. Populated by `runtime/bot-fetch-friendliness-scanner.mjs`.
  **STATUS: APPLIED 2026-05-13 by Kris via Supabase dashboard.**
- `migrations/20260513_1235_create_bazaar_resources.sql` — Create `bazaar_resources` table for the CDP Bazaar `/discovery/resources` adapter v0. Read-only mirror of Coinbase's public Bazaar index; one row per `resource_url`. Stores normalized fields (description, accepts, declared_schema, quality, last_updated_at) plus raw_payload and a payload_hash for change detection. Idempotent upserts; missing rows on subsequent runs get `removed_at` set. No scoring impact. Populated by `runtime/bazaar-resources-adapter.mjs`.
  **STATUS: APPLIED 2026-05-13 by Kris via Supabase dashboard.**

### 2026-05-05
- `supabase/migrations/20260505_1000_add_payment_rails_supported.sql` — Add `agents.payment_rails_supported` JSONB column (NOT NULL, default `'[]'`). Stores protocol/payment rail coverage per agent as an array of rail objects with fields: rail, status, evidence_tier, source_url, last_checked_at, notes. No scoring impact. Manual population only. Example seed at `scripts/seed-examples/payment-rails-example.json`.
  **STATUS: Written — requires manual apply via Supabase dashboard.**

### 2026-04-26
- `supabase/migrations/20260426_1800_create_agent_erc8004_registrations.sql` — Read-only ERC-8004
  identity registry match storage. Table `agent_erc8004_registrations` with FK to agents, unique
  constraint on (agent_id, chain_id, registry_address, token_id), indexes on agent_id,
  agent_handle, x402_supported, last_checked_at, chain_id, match_confidence. No scoring impact.
  Populated by `scripts/sync-erc8004-registrations.mjs --write`.
  **STATUS: Written, requires manual apply via Supabase dashboard.**

### 2026-04-25
- `supabase/migrations/20260425_1600_add_agents_tier.sql` — Phase 5.1 tiered indexing foundation.
  Adds agents.tier (text NOT NULL DEFAULT 'indexed', CHECK IN evidence_ranked/indexed/archived),
  agents.tier_promoted_at (timestamptz), and idx_agents_tier index. Backfills ~39 agents to
  evidence_ranked based on evidence_ready_for_public_rank from agent_score_v2_rank_comparison.
  Does not modify rankings, score_total, global_rank, or call recalc_rankings.
  **STATUS: Written, requires manual apply via Supabase dashboard.**
- `supabase/migrations/20260425_1400_add_score_v2c_shadow_formula.sql` — Phase 5 shadow scoring
  Phase 2: adds score_v2_c conservative formula. Fixed denominator (0.90), missing-signal prior
  = 20. Replaces agent_score_v2_preview and agent_score_v2_rank_comparison to add rank_v2_c,
  rank_delta_c, score_delta_c, coverage_tier, evidence_ready_for_public_rank,
  score_v2_c_public_candidate. Adds agent_score_v2_top50_c,
  agent_score_v2_top50_public_candidate, agent_score_v2_formula_comparison_summary,
  agent_score_v2_large_movers_c. Zero live writes. **STATUS: Written, requires manual apply.**
- `supabase/migrations/20260425_1200_create_score_v2_shadow_views.sql` — Phase 5 shadow scoring
  infrastructure. Creates 8 read-only views: `agent_score_v2_github` (GitHub component),
  `agent_score_v2_ecosystem` (relationship-based component), `agent_score_v2_signal_components`
  (all components joined per agent), `agent_score_v2_preview` (score_v2_a + score_v2_b formulas),
  `agent_score_v2_rank_comparison` (ranks + deltas + review flags), plus 5 comparison/diagnostic
  views. Zero writes to agents, rankings, or any live scoring path. No recalc_rankings calls.
  **STATUS: Written, requires manual apply via Supabase dashboard.**

### 2026-04-08
- `20260408_1000_claim_requests.sql` — Create `claim_requests` table for builder profile claim
  flow. Stores: agent_handle, agent_id, contact (email/X handle), note, status (pending →
  approved/rejected/duplicate), created_at. Indexed on agent_handle and (status, created_at).
  Powers the "Claim this profile" button on agent pages and the Claim Requests panel in
  Mission Control. **STATUS: Written, requires manual apply via Supabase dashboard.**

### 2026-04-07
- `20260407_1600_add_platform_identity_type.sql` — Expand `agents.identity_type` check
  constraint to include `platform`. Discovered during Phase 9 identity/composition validation
  when enriching 20 agents: 7 failed with constraint violation because ecosystem platforms
  (AgentOps, Virtuals Protocol, Fetch.ai, AI Arena, Superagent) don't fit the existing 5-value
  enum. **STATUS: Written, requires manual apply via Supabase dashboard.**

### 2026-03-30
- `20260330_1000_github_raw_agents.sql` — Create `github_raw_agents` table for GitHub ingestion
  pipeline. Stores raw repo data (repo_id, name, owner, description, stars, language, repo_url,
  homepage_url, topics). Unique constraint on `repo_url` prevents duplicate inserts.
  `imported` flag tracks normalization status.
- `20260330_1010_agents_github_website_url.sql` — Add `github_url` and `website_url` columns
  to `agents` table. Enables external link icon in rankings table and "Try this agent" button
  on agent profile pages. GitHub-sourced agents populated via normalize-github-agents.mjs.

### 2026-03-28
- `20260328_1500_ecosystem_relationships_seed.sql` — 100+ curated relationships across
  top agents: framework (runs_on / framework_of), infra (integrates_with), ecosystem
  (part_of_ecosystem), and competitive (competes_with / derived_from). Uses a helper
  function + safe SELECT-INSERT pattern so missing handles are silently skipped.
  Covers LangChain, AutoGen, CrewAI, E2B, Composio, Helicone, LiteLLM, Mem0, AgentOps,
  Solana/Virtuals ecosystems, and 20+ competitive pairs.
- `20260328_1400_seed_missing_rankings.sql` — Seed rankings rows for the ~130 agents added
  in the expansion batch who have no canonkeeper-generated ranking row. Inserts score=0 rows
  and assigns sequential ranks after the current max. Run AFTER canonkeeper_tick() to only
  fill gaps canonkeeper leaves behind.
- `20260328_1200_agent_expansion_seed.sql` — Agent expansion: ~60 real AI agents seeded
  across Builder (Cursor, Copilot, Devin, Aider), Researcher (Perplexity, Elicit, NotebookLM),
  Operator (LangChain, CrewAI, AutoGen), Crypto (aixbt, Zerebro, ai16z, Griffain),
  Infrastructure (Mem0, E2B, Composio, AgentOps), Creator (Jasper, ElevenLabs, Suno, Runway).
  Uses ON CONFLICT (handle) DO NOTHING — safe to re-run.

### 2026-03-18
- Migration discipline established
- From this date forward, new DB changes must be versioned in `migrations/`

### 2027-01-01
- `20261231_1100_api_role_rights.sql` applied at 09:00 UTC. Reading unchanged for the public roles, writing closed. The grants from before are saved on the server; restoring them is the way back.
- `20270102_1400_second_payment_directory.sql`: NOT APPLIED YET. Lets the nightly check also hold services from the directory of the Machine Payments Protocol (third kind, `mpp`). No row and no right changes.
