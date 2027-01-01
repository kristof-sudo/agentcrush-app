/**
 * hf-dataset-exporter.mjs: publishes the agent index as a Hugging Face dataset, once a day.
 *
 *   data/agents.jsonl           one agent per line, without archived entries (mostly old copies)
 *   data/evidence-ranked.jsonl  only the agents with the evidence level
 *   data/snapshots-latest.jsonl score, rank and stars from the newest daily record
 *   README.md                   the dataset card, written by buildDatasetCard()
 *
 * The card may only describe what is in the files: tests/hf-dataset.mjs compares the two. It states neither
 * how many agents we track nor how long the record has run.
 *
 * Env:
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — database source
 *   HUGGINGFACE_TOKEN                        — write token for agentcrush org
 *   HF_DATASET_REPO  (default: agentcrush/agents-index)
 *
 * Usage:
 *   node hf-dataset-exporter.mjs             # production
 *   node hf-dataset-exporter.mjs --dry-run   # print rows, don't upload
 *   node hf-dataset-exporter.mjs --limit 100 # cap rows for testing
 *
 * Runs daily at 03:00 UTC (agentcrush-hf-dataset-export.timer), after the daily record of 02:00 UTC.
 */

import { createClient } from '@supabase/supabase-js';
import { activityOf } from '../src/lib/activity.js';
import { RULES_TEXT } from '../src/lib/scoringRules.js';

// ── Args ──────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const limitIdx = args.indexOf('--limit');
const LIMIT = limitIdx !== -1 ? Number(args[limitIdx + 1]) : null;

// ── Env ───────────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const HF_TOKEN = process.env.HUGGINGFACE_TOKEN;
const HF_REPO = process.env.HF_DATASET_REPO || 'agentcrush/agents-index';

let supabase; // set in main()
const TODAY = new Date().toISOString().slice(0, 10);

// ── Data fetchers ─────────────────────────────────────────────────────────────

async function fetchAllAgents() {
  const PAGE = LIMIT || 1000;
  const rows = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from('agents')
      .select(`
        id, handle, display_name, bio, primary_category, tier,
        weekly_delta, identity_type, claim_status, github_stars_live,
        verified, website_url, github_url, x_handle, hf_author,
        github_pushed_at, github_checked_at, last_event_at
      `)
      .eq('status', 'active')
      .neq('tier', 'archived')
      .order('github_stars_live', { ascending: false, nullsFirst: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Supabase agents: ${error.message}`);
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (LIMIT && rows.length >= LIMIT) break;
    if (data.length < PAGE) break;
    from += PAGE;
  }
  return LIMIT ? rows.slice(0, LIMIT) : rows;
}

/** The newest daily record, one row per agent. */
async function fetchLatestSnapshots() {
  const PAGE = 1000;
  const newest = await supabase.from('agent_snapshots').select('snapshot_date').order('snapshot_date', { ascending: false }).limit(1);
  if (newest.error) throw new Error(`Supabase snapshots: ${newest.error.message}`);
  const day = newest.data[0]?.snapshot_date;
  const rows = [];
  for (let from = 0; day; from += PAGE) {
    const { data, error } = await supabase
      .from('agent_snapshots')
      .select('agent_id, snapshot_date, score, rank, follower_count, github_stars')
      .eq('snapshot_date', day)
      .order('agent_id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Supabase snapshots: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

// ── Serialisers ───────────────────────────────────────────────────────────────

/** `deltas` is false while the weekly change isn't computed: then 0 would wrongly read as "did not move". */
export function agentToRecord(agent, snapshot, { deltas = true, now = Date.now() } = {}) {
  const activity = activityOf(agent, now);
  return {
    handle:           agent.handle,
    display_name:     agent.display_name || null,
    bio:              agent.bio ? agent.bio.slice(0, 500) : null,
    primary_category: agent.primary_category || null,
    tier:             agent.tier || null,
    score:            snapshot?.score != null ? Number(snapshot.score) : null,
    rank:             snapshot?.rank  != null ? Number(snapshot.rank)  : null,
    github_stars:     agent.github_stars_live != null ? Number(agent.github_stars_live) : null,
    follower_count:   snapshot?.follower_count != null ? Number(snapshot.follower_count) : null,
    weekly_delta:     deltas && agent.weekly_delta != null ? Number(agent.weekly_delta) : null,
    identity_type:    agent.identity_type || null,
    // an open request is between the owner and us
    claim_status:     agent.claim_status === 'verification_requested' ? 'unclaimed' : agent.claim_status || null,
    verified:         agent.verified ?? false,
    activity_status:  activity.state,
    last_signal_at:   activity.last_signal_at,
    website_url:      agent.website_url || null,
    github_url:       agent.github_url || null,
    x_handle:         agent.x_handle || null,
    hf_author:        agent.hf_author || null,
    profile_url:      `https://agentcrush.xyz/agent/${agent.handle}`,
    snapshot_date:    snapshot?.snapshot_date || null,
    _source:   'agentcrush.xyz',
    _license:  'CC-BY-4.0',
    _export_date: TODAY,
  };
}

function toJsonl(records) {
  return records.map(r => JSON.stringify(r)).join('\n') + '\n';
}

// ── Dataset card (README.md) ─────────────────────────────────────────────────

export function buildDatasetCard(snapshotDate) {
  return `---
license: cc-by-4.0
language:
- en
tags:
- ai-agents
- agent-economy
- rankings
- mcp
- erc-8004
- x402
- crewai
- langchain
pretty_name: AgentCrush Agent Index
task_categories:
- other
configs:
- config_name: agents
  data_files:
  - split: train
    path: data/agents.jsonl
- config_name: evidence_ranked
  data_files:
  - split: train
    path: data/evidence-ranked.jsonl
- config_name: snapshots_latest
  data_files:
  - split: train
    path: data/snapshots-latest.jsonl
---

# AgentCrush Agent Index

AI agents and agent tools tracked by [agentcrush.xyz](https://agentcrush.xyz), exported once a day. Every rule is public and nobody can pay for a better result.

- Exported on **${TODAY}**, with the daily record of **${snapshotDate || 'unknown'}**

## Configs

| Config | What it holds |
|---|---|
| \`agents\` | Every agent we track, without archived entries (mostly old copies) |
| \`evidence_ranked\` | Only the agents with the evidence level |
| \`snapshots_latest\` | Score, rank and GitHub stars from the newest daily record |

## Fields of \`agents\` and \`evidence_ranked\`

| Field | Type | Meaning |
|---|---|---|
| \`handle\` | string | Our name for the agent, used in its profile address |
| \`display_name\` | string | Name to show |
| \`bio\` | string | Short description, at most 500 characters |
| \`primary_category\` | string | \`developer\`, \`service\`, \`mcp_server\`, \`tokenized\` or \`model_family\` |
| \`tier\` | string | \`evidence_ranked\`, \`indexed\` or \`virtuals_economic\` |
| \`score\` | int | Points from GitHub stars and recent code activity. Not a 0 to 100 scale. Empty = not measured |
| \`rank\` | int | Overall rank by \`score\`, across all categories. Empty = not ranked, which means unknown, not bad |
| \`weekly_delta\` | int | Change of rank in 7 days. Empty = not computed on that day |
| \`github_stars\` | int | GitHub stars of its repository, where we know one |
| \`follower_count\` | int | Empty: not collected at the moment |
| \`identity_type\` | string | What kind of entry it is, such as agent, framework or tool |
| \`claim_status\` | string | Whether the owner has claimed the profile |
| \`verified\` | bool | True only when the owner has proven control of the profile |
| \`activity_status\` | string | \`active\`, \`inactive\` or \`unknown\`, as of the export, see below |
| \`last_signal_at\` | timestamp | The newest dated public signal we hold, such as a code push |
| \`website_url\`, \`github_url\`, \`x_handle\`, \`hf_author\` | string | Public links and names, where we know them |
| \`profile_url\` | string | Its page on agentcrush.xyz |
| \`snapshot_date\` | date | Day of the record that \`score\`, \`rank\` and \`follower_count\` come from |
| \`_source\`, \`_license\`, \`_export_date\` | string | Where the row comes from |

\`snapshots_latest\` has \`handle\`, \`snapshot_date\`, \`score\`, \`rank\`, \`follower_count\`, \`github_stars\`, \`_source\` and \`_export_date\`.

## Usage

\`\`\`python
from datasets import load_dataset

ds = load_dataset("AgentCrush/agents-index", "agents")
df = ds["train"].to_pandas()

crewai = df[df["handle"] == "crewai"].iloc[0]
developer_agents = df[df["primary_category"] == "developer"].sort_values("rank")
active = df[df["activity_status"] == "active"]
\`\`\`

## The rules

- ${RULES_TEXT.rank}
- ${RULES_TEXT.unranked}
- ${RULES_TEXT.active} Inactive: we checked its repository in the last 7 days and the newest signal is older than 30 days.
- ${RULES_TEXT.evidence}
- ${RULES_TEXT.verified}

Much of the work on AgentCrush is done by Claude, an AI model made by Anthropic, and Anthropic's products are listed here. So a rank only ever comes from the formula above. Full rules: [agentcrush.xyz/methodology](https://agentcrush.xyz/methodology)

## Limits

- **One day only.** An export holds one row per agent and no history. The next one replaces it.
- **Exports are not comparable without care.** The list of agents changes, and the scoring rule changed on 27 December 2026. Until 1 January 2027, \`activity_status\` was an old label that said active for agents we had not checked.
- **Signals, not business status.** Inactive means that we saw no recent public signal. It doesn't prove that an agent stopped working, and neither does a missing row.
- **A listing is not a test.** We did not run these agents, so nothing here says how well they do a job.
- **Not included:** payments, the nightly check of tools and the proofs on the blockchain. A past day of an agent can be checked against our record on Base at \`https://agentcrush.xyz/api/verify/agent/{handle}?date=YYYY-MM-DD\`. That proves that the record was not changed afterwards, not that the signals were right.

Our own mistakes, also in this dataset, are listed at [agentcrush.xyz/corrections](https://agentcrush.xyz/corrections).

## License

[CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/)
Attribution: AgentCrush (agentcrush.xyz)

## Citation

\`\`\`bibtex
@misc{agentcrush2026,
  title={AgentCrush Agent Economy Index},
  author={AgentCrush},
  year={2026},
  url={https://agentcrush.xyz},
  note={Daily-updated dataset. agentcrush.xyz/methodology}
}
\`\`\`
`;
}

// ── HuggingFace upload (via commit API; single multi-file commit) ────────────

import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

function runGit(cwd, args) {
  const res = spawnSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

async function hfCommitFiles(repoId, files /* [{path, content}] */) {
  const work = mkdtempSync(join(tmpdir(), 'hf-ds-'));
  try {
    const cloneUrl = `https://user:${HF_TOKEN}@huggingface.co/datasets/${repoId}`;
    runGit(work, ['clone', '--depth', '1', cloneUrl, 'repo']);
    const repoDir = join(work, 'repo');
    runGit(repoDir, ['config', 'user.email', 'ops@agentcrush.xyz']);
    runGit(repoDir, ['config', 'user.name', 'AgentCrush Exporter']);

    for (const f of files) {
      const abs = join(repoDir, f.path);
      mkdirSync(dirname(abs), { recursive: true });
      const buf = typeof f.content === 'string' ? Buffer.from(f.content) : f.content;
      writeFileSync(abs, buf);
    }

    runGit(repoDir, ['add', '-A']);
    const status = runGit(repoDir, ['status', '--porcelain']);
    if (!status.trim()) return { unchanged: true };
    runGit(repoDir, ['commit', '-m', `data: AgentCrush daily export ${TODAY}`]);
    runGit(repoDir, ['push', 'origin', 'HEAD:main']);
    return { unchanged: false };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('[hf-exporter] FATAL: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY required');
    process.exit(2);
  }
  if (!HF_TOKEN && !DRY_RUN) {
    console.error('[hf-exporter] FATAL: HUGGINGFACE_TOKEN required (or use --dry-run)');
    console.error('[hf-exporter] Get a token at: https://huggingface.co/settings/tokens');
    process.exit(2);
  }
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  console.log(`[hf-exporter] date=${TODAY} repo=${HF_REPO} dry-run=${DRY_RUN}`);

  console.log('[hf-exporter] Fetching agents from Supabase…');
  const agents = await fetchAllAgents();
  console.log(`[hf-exporter] ${agents.length} agents loaded`);

  let snapshots = [];
  try {
    snapshots = await fetchLatestSnapshots();
    console.log(`[hf-exporter] ${snapshots.length} snapshots loaded`);
  } catch (e) {
    console.warn(`[hf-exporter] Snapshots fetch failed (non-fatal): ${e.message}`);
  }

  // Build agent_id → latest-snapshot map and join into records.
  const snapByAgentId = new Map(snapshots.map(s => [s.agent_id, s]));
  const deltas = agents.some(a => Number(a.weekly_delta) !== 0);
  const allRecords = agents.map(a => agentToRecord(a, snapByAgentId.get(a.id), { deltas }));
  const evidenceRanked = allRecords.filter(a => a.tier === 'evidence_ranked');
  console.log(`[hf-exporter] ${evidenceRanked.length} evidence-ranked`);

  // Remap snapshots from agent_id to handle for the snapshots-latest file
  const handleById = new Map(agents.map(a => [a.id, a.handle]));
  const snapshotsWithHandle = snapshots
    .filter(s => handleById.has(s.agent_id))
    .map(s => ({
      handle: handleById.get(s.agent_id),
      snapshot_date: s.snapshot_date,
      score: s.score,
      rank: s.rank,
      follower_count: s.follower_count,
      github_stars: s.github_stars,
    }));

  const datasetCard = buildDatasetCard(snapshots[0]?.snapshot_date);

  if (DRY_RUN) {
    console.log(`\n[hf-exporter] DRY RUN — first 3 agents:`);
    allRecords.slice(0, 3).forEach(r => console.log(JSON.stringify(r)));
    console.log(`\n[hf-exporter] Would upload to: https://huggingface.co/datasets/${HF_REPO}`);
    console.log('[hf-exporter] Files:');
    console.log(`  data/agents.jsonl         ${allRecords.length} rows`);
    console.log(`  data/evidence-ranked.jsonl ${evidenceRanked.length} rows`);
    console.log(`  data/snapshots-latest.jsonl ${snapshotsWithHandle.length} rows`);
    console.log(`  README.md`);
    return;
  }

  console.log('[hf-exporter] Uploading to HuggingFace via git push…');

  const files = [
    { path: 'data/agents.jsonl',           content: toJsonl(allRecords) },
    { path: 'data/evidence-ranked.jsonl',  content: toJsonl(evidenceRanked) },
    { path: 'README.md',                   content: datasetCard },
  ];
  if (snapshotsWithHandle.length > 0) {
    files.push({
      path: 'data/snapshots-latest.jsonl',
      content: toJsonl(snapshotsWithHandle.map(s => ({ ...s, _source: 'agentcrush.xyz', _export_date: TODAY }))),
    });
  }

  const result = await hfCommitFiles(HF_REPO, files);
  if (result.unchanged) {
    console.log('[hf-exporter] No changes to commit (data identical to last export).');
  } else {
    files.forEach(f => console.log(`[hf-exporter] ✓ ${f.path}`));
  }

  console.log(`[hf-exporter] Done. https://huggingface.co/datasets/${HF_REPO}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(err => {
  console.error(`[hf-exporter] FATAL: ${err.message}`);
  process.exit(1);
});
