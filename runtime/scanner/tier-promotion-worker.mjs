/**
 * Evidence level worker (weekly).
 *
 * Applies the one evidence rule to every agent, in both directions: 'indexed' agents that meet it become
 * 'evidence_ranked', and 'evidence_ranked' agents that no longer meet it go back to 'indexed'.
 * The rule is agent_score_v2_rank_comparison.evidence_ready_for_public_rank and the change is made by
 * refresh_evidence_tiers(), both in migrations/20261227_0100_same_scoring_rules.sql. There is no manual exception.
 *
 * Modes:
 *   --dry-run   (default) Report what would change. No writes.
 *   --write     Apply it.
 *
 * Writes only agents.tier and agents.tier_promoted_at. Archived and economic-only entries are left alone.
 * If more than a quarter of the evidence-ranked agents would lose the level at once, a data source has probably
 * failed: nothing is written and the job exits with an error.
 */

import { createClient } from '@supabase/supabase-js';
import fs from 'fs/promises';

const ENV_PATHS = [
  '/opt/agentcrush/copydesk/.env',
  '/opt/agentcrush/scanner/.env',
];

// ─── Argument parsing ─────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = { dryRun: false, write: false };

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') { args.dryRun = true; continue; }
    if (arg === '--write')   { args.write  = true; continue; }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (args.dryRun && args.write) {
    throw new Error('Cannot use --dry-run and --write together. Pick one.');
  }
  if (!args.dryRun && !args.write) {
    // Default to dry-run
    args.dryRun = true;
  }

  return args;
}

// ─── Env loading ──────────────────────────────────────────────────────────────

function parseEnv(text) {
  const out = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

async function loadEnvFiles(paths) {
  for (const path of paths) {
    try {
      const text = await fs.readFile(path, 'utf8');
      for (const [key, value] of Object.entries(parseEnv(text))) {
        if (!process.env[key]) process.env[key] = value;
      }
    } catch {
      // Optional env files vary by deployment.
    }
  }
}

// ─── Paginated fetch ──────────────────────────────────────────────────────────
// Supabase REST API enforces a 1000-row page limit. With 1200+ agents, a
// single .select() silently truncates results. This helper fetches all rows.

async function fetchAll(query) {
  const PAGE_SIZE = 1000;
  const all = [];
  let offset = 0;
  while (true) {
    const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return all;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv);
  console.log(`[evidence-level] mode=${args.write ? 'WRITE' : 'DRY-RUN'} started ${new Date().toISOString()}`);

  await loadEnvFiles(ENV_PATHS);

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in env');
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const eligible = new Set((await fetchAll(
    supabase.from('agent_score_v2_rank_comparison').select('agent_id')
      .eq('evidence_ready_for_public_rank', true).order('agent_id')
  )).map((r) => r.agent_id));
  const agents = await fetchAll(
    supabase.from('agents').select('id, handle, tier').in('tier', ['evidence_ranked', 'indexed']).order('id')
  );

  const ranked = agents.filter((a) => a.tier === 'evidence_ranked');
  const gain = agents.filter((a) => a.tier === 'indexed' && eligible.has(a.id));
  const lose = ranked.filter((a) => !eligible.has(a.id));

  for (const a of gain) console.log(`  GAINS  ${a.handle}`);
  for (const a of lose) console.log(`  LOSES  ${a.handle}`);
  console.log(`[evidence-level] evidence_ranked now ${ranked.length}, gains ${gain.length}, loses ${lose.length}`);

  if (lose.length > ranked.length / 4) {
    throw new Error(`${lose.length} of ${ranked.length} agents would lose the level at once. Check the data sources first.`);
  }
  if (args.dryRun) {
    console.log('[evidence-level] DRY-RUN complete. No writes made. Re-run with --write to apply.');
    return;
  }

  const { data: changed, error } = await supabase.rpc('refresh_evidence_tiers');
  if (error) throw new Error(`refresh_evidence_tiers failed: ${error.message}`);
  console.log(`[evidence-level] WRITE complete. ${changed.length} agents changed.`);
}

main().catch((err) => {
  console.error('[evidence-level] FATAL:', err.message);
  process.exit(1);
});
