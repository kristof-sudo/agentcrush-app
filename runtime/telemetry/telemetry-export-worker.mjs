/**
 * telemetry-export-worker.mjs — B13 daily machine-traffic export.
 *
 * Runs at 03:25 UTC daily (before the 03:30 morning brief, so the brief can
 * include yesterday's machine-traffic line).
 *
 * 1. Reads yesterday's api_telemetry_daily rows from Supabase
 * 2. Writes a daily JSON to the VPS brain clone:
 *      /opt/agentcrush-brain/Fetchers/telemetry/output/telemetry-YYYY-MM-DD.json
 *    (auto-sync picks it up like the other Fetchers outputs)
 *
 * Telegram summary removed 2026-08-18 (Lighthouse Mode: the 07:00 health check is
 * the single daily message; these numbers feed the monthly brief via the JSON files).
 *
 * The headline numbers — THE distribution KPI per the 2026-06-10 decision:
 *   - total machine (agent-UA) calls
 *   - 402s quoted vs paid passes vs pro passes  (the conversion funnel)
 *
 * Cost: 0 LLM calls. Pure DB read + file write.
 */

import { createClient } from '@supabase/supabase-js';
import { writeFileSync, mkdirSync, readFileSync } from 'fs';
import path from 'path';
import { pages } from '../services/db.mjs';
import { recordState, submissionText } from './record-checks.mjs';

const SB_URL  = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const BRAIN_DIR = process.env.BRAIN_DIR || '/opt/agentcrush-brain';

const day = process.argv[2] || new Date(Date.now() - 86400000).toISOString().slice(0, 10);

console.log(`[telemetry-export] exporting ${day}...`);

const sb = createClient(SB_URL, SB_KEY);
const { data, error } = await sb
  .from('api_telemetry_daily')
  .select('endpoint, ua_class, outcome, count')
  .eq('day', day);

if (error) {
  console.error('[telemetry-export] query failed:', error.message);
  await tg(`⚠️ telemetry export failed for ${day}: ${error.message}`);
  process.exit(1);
}

// The post-dispatch MCP outcome series (/api/mcp/v1/outcome#…, added 2026-12-13) counts the
// same calls a second time, by result. Keep it out of the call totals so they keep their meaning.
const OUTCOME_PREFIX = '/api/mcp/v1/outcome#';
const allRows = data || [];
const calls = allRows.filter((r) => !String(r.endpoint || '').startsWith(OUTCOME_PREFIX));
// Our own tests and monitors are no use by others: 'internal' by User-Agent, or ':self' in an MCP name (the
// only mark before 2 January 2027). They are counted apart and stay out of every total and endpoint below.
const isOwn = (r) => r.ua_class === 'internal' || String(r.endpoint || '').endsWith(':self');
const rows = calls.filter((r) => !isOwn(r));
const outcomeRows = allRows.filter((r) => String(r.endpoint || '').startsWith(OUTCOME_PREFIX));
const sum = (pred) => rows.filter(pred).reduce((n, r) => n + r.count, 0);

const totals = {
  all_calls: sum(() => true),
  machine_calls: sum((r) => r.ua_class === 'agent'),
  browser_calls: sum((r) => r.ua_class === 'browser'),
  gated_402: sum((r) => r.outcome === 'gated_402'),
  paid_pass: sum((r) => r.outcome === 'paid_pass'),
  pro_pass: sum((r) => r.outcome === 'pro_pass'),
  own_calls: calls.filter(isOwn).reduce((n, r) => n + r.count, 0),
};
totals.paid_conversion_pct = totals.gated_402 > 0
  ? Math.round((totals.paid_pass / totals.gated_402) * 1000) / 10
  : null;

// ── Honest funnel segmentation ────────────────────────────────────────────
// The headline gated_402 is dominated by automated probing of a few per-handle
// endpoints (/api/agent/<handle>/trust-summary|history|verification-status for
// a handful of famous names). That inflates "quotes/day" ~500x over real
// purchase intent. Split the funnel so the conversion denominator reflects the
// flagship paid products we actually sell, not crawler noise.
// See brain Notes/2026-06-13-funnel-reality-decomposition.md.
const PER_HANDLE_RE = /^\/api\/agent\/[^/]+\//; // /api/agent/<handle>/... (NOT /api/agents/)
const isPerHandle = (ep) => PER_HANDLE_RE.test(ep);
const sumGated = (pred) => rows.filter((r) => r.outcome === 'gated_402' && pred(r.endpoint)).reduce((n, r) => n + r.count, 0);
const sumPaid  = (pred) => rows.filter((r) => (r.outcome === 'paid_pass' || r.outcome === 'pro_pass') && pred(r.endpoint)).reduce((n, r) => n + r.count, 0);

const gatedFlagship  = sumGated((ep) => !isPerHandle(ep));
const gatedPerHandle = sumGated((ep) => isPerHandle(ep));
const paidFlagship   = sumPaid((ep) => !isPerHandle(ep));

// Concentration: how much of all gated_402 is the single busiest endpoint —
// a high share is the bot-probe signature.
const gatedByEndpoint = {};
for (const r of rows) {
  if (r.outcome !== 'gated_402') continue;
  gatedByEndpoint[r.endpoint] = (gatedByEndpoint[r.endpoint] || 0) + r.count;
}
const topGated = Object.entries(gatedByEndpoint).sort((a, b) => b[1] - a[1])[0] || [null, 0];

totals.gated_402_flagship   = gatedFlagship;
totals.gated_402_per_handle = gatedPerHandle;
totals.flagship_conversion_pct = gatedFlagship > 0
  ? Math.round((paidFlagship / gatedFlagship) * 1000) / 10
  : null;
totals.top_gated_endpoint  = topGated[0];
totals.top_gated_share_pct = totals.gated_402 > 0
  ? Math.round((topGated[1] / totals.gated_402) * 1000) / 10
  : null;

const byEndpoint = {};
for (const r of rows) {
  byEndpoint[r.endpoint] = byEndpoint[r.endpoint] || { total: 0, agent: 0, outcomes: {} };
  byEndpoint[r.endpoint].total += r.count;
  if (r.ua_class === 'agent') byEndpoint[r.endpoint].agent += r.count;
  byEndpoint[r.endpoint].outcomes[r.outcome] = (byEndpoint[r.endpoint].outcomes[r.outcome] || 0) + r.count;
}

// B6 — per-key Pro usage (key prefixes only; table may not exist yet)
let keyUsage = [];
try {
  const { data: ku } = await sb
    .from('api_key_usage_daily')
    .select('key_prefix, endpoint, count')
    .eq('day', day);
  const byKey = {};
  for (const r of ku || []) {
    byKey[r.key_prefix] = byKey[r.key_prefix] || { key_prefix: r.key_prefix, total: 0, endpoints: {} };
    byKey[r.key_prefix].total += r.count;
    byKey[r.key_prefix].endpoints[r.endpoint] = (byKey[r.key_prefix].endpoints[r.endpoint] || 0) + r.count;
  }
  keyUsage = Object.values(byKey).sort((a, b) => b.total - a.total);
} catch { /* migration not applied yet */ }

// How many agents, tools and paid services were really checked, next to how many are listed.
// A number is null when it could not be read or the check did not run, never 0.
// Agents: GitHub or endpoint read in the 24 hours before this export, so only for a normal daily run.
// Services: the nightly run of the morning of this export, only when it finished.
async function readChecked() {
  const out = { until: null, agents: null, agents_listed: null, services: null, services_listed: null };
  const now = new Date();
  if (day !== new Date(now - 86400000).toISOString().slice(0, 10)) return out;
  out.until = now.toISOString();
  const since = new Date(now - 86400000).toISOString();
  const agents = () => sb.from('agents').select('id', { count: 'exact', head: true }).neq('tier', 'archived');
  const [seen, listed, run] = await Promise.all([
    agents().or(`github_checked_at.gt.${since},endpoint_checked_at.gt.${since}`),
    agents(),
    sb.from('service_runs').select('checked, listed').eq('day', out.until.slice(0, 10)).not('finished_at', 'is', null).maybeSingle(),
  ]);
  for (const r of [seen, listed, run]) if (r.error) console.error('[telemetry-export] checked count:', r.error.message || 'failed');
  out.agents = seen.error ? null : seen.count || null;
  out.agents_listed = listed.error ? null : listed.count;
  out.services = run.data?.checked ?? null;
  out.services_listed = run.data?.listed ?? null;
  return out;
}
const checked = await readChecked();

// Agent submissions waiting for review. null = could not be read (never a false zero).
let submissions = null;
{
  const pendingDate = (ascending) => sb
    .from('submissions')
    .select('created_at', { count: 'exact' })
    .eq('status', 'pending')
    .order('created_at', { ascending })
    .limit(1);
  const [oldest, newest] = await Promise.all([pendingDate(true), pendingDate(false)]);
  const readError = oldest.error || newest.error;
  if (readError || !Number.isInteger(oldest.count)) {
    console.error('[telemetry-export] submissions not readable:', readError?.message || 'no count');
  } else {
    submissions = {
      pending: oldest.count,
      oldest_at: oldest.data?.[0]?.created_at ?? null,
      newest_at: newest.data?.[0]?.created_at ?? null,
    };
    // For the weekly review. The submitter's address is never read.
    const { data: texts, error: textError } = await sb.from('submissions').select('id, created_at, payload_json')
      .eq('status', 'pending').order('created_at', { ascending: false }).limit(50);
    if (textError) console.error('[telemetry-export] submission texts not readable:', textError.message);
    submissions.written_by_strangers = textError ? null : texts.map(submissionText);
  }
}

// Faults in our own record. null = could not be read (never a false zero).
let record = null;
try {
  const all = async (...args) => { const rows = []; for await (const page of pages(sb, ...args)) rows.push(...page); return rows; };
  const [agents, readings] = await Promise.all([
    all('agents', 'id, handle, github_url, github_full_name, created_at, tier', { filter: (q) => q.eq('status', 'active') }),
    all('agent_evidence_latest', 'agent_id, read_at, repo_asked', { by: 'agent_id' }),
  ]);
  const listed = agents.filter((a) => a.tier !== 'archived');
  if (!listed.length) throw new Error('no agents');
  record = recordState(listed, readings, Date.now());
} catch (e) {
  console.error('[telemetry-export] record not readable:', e.message);
}

const payload = {
  date: day,
  generated_at: new Date().toISOString(),
  kpi_note: 'Distribution KPI = machine_calls + paid funnel (gated_402 -> paid_pass/pro_pass). Zeros are valid numbers; print them honestly. HEADLINE gated_402 is inflated by per-handle bot probing (see top_gated_share_pct / gated_402_per_handle); flagship_conversion_pct over gated_402_flagship is the real purchase-intent funnel.',
  checked,
  totals,
  by_endpoint: byEndpoint,
  pro_key_usage: keyUsage,
  submissions,
  record,
  // Post-dispatch MCP outcomes: {tool: {ua_class: {outcome: count}}}. 'internal' = our own probes.
  mcp_outcomes: outcomeRows.reduce((acc, r) => {
    const tool = r.endpoint.slice(OUTCOME_PREFIX.length);
    acc[tool] = acc[tool] || {};
    acc[tool][r.ua_class] = acc[tool][r.ua_class] || {};
    acc[tool][r.ua_class][r.outcome] = (acc[tool][r.ua_class][r.outcome] || 0) + r.count;
    return acc;
  }, {}),
};

const outDir = path.join(BRAIN_DIR, 'Fetchers', 'telemetry', 'output');
mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, `telemetry-${day}.json`);
writeFileSync(outPath, JSON.stringify(payload, null, 2));
console.log(`[telemetry-export] wrote ${outPath} (${rows.length} rows)`);

// ── G-26 step 5: traffic-spike alert ───────────────────────────────────────
// Telegram when yesterday's machine calls exceed 5x the average of the previous
// 7 exported days (needs at least 3 prior files). Reads only the JSON files this
// worker already wrote; 0 extra DB calls. Playbook/07-scale-readiness.md runbook:
// check the anchor first, then caches/limits, then (💰) resize.
const SPIKE_FACTOR = Number(process.env.TELEMETRY_SPIKE_FACTOR || 5);
try {
  const prior = [];
  for (let i = 1; i <= 7; i++) {
    const d = new Date(Date.parse(`${day}T00:00:00Z`) - i * 86400000).toISOString().slice(0, 10);
    try {
      const j = JSON.parse(readFileSync(path.join(outDir, `telemetry-${d}.json`), 'utf8'));
      if (Number.isFinite(j?.totals?.machine_calls)) prior.push(j.totals.machine_calls);
    } catch { /* missing day: skip */ }
  }
  if (prior.length >= 3) {
    const avg = prior.reduce((a, b) => a + b, 0) / prior.length;
    const ratio = avg > 0 ? totals.machine_calls / avg : null;
    console.log(`[telemetry-export] spike check: ${totals.machine_calls} vs 7d avg ${Math.round(avg)} (${prior.length} days)`);
    if (ratio !== null && ratio > SPIKE_FACTOR) {
      await tg(`🚨 Traffic spike ${day}: ${totals.machine_calls} machine calls = ${ratio.toFixed(1)}x the ${prior.length}-day average (${Math.round(avg)}). Runbook: brain Playbook/07-scale-readiness.md — check today's anchor first.`);
    }
  } else {
    console.log(`[telemetry-export] spike check skipped: only ${prior.length} prior days`);
  }
} catch (e) {
  console.error('[telemetry-export] spike check failed:', e.message);
}

console.log('[telemetry-export] done.');

async function tg(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) { console.error('[telemetry-export] no Telegram env; alert not sent:', text); return; }
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    });
    if (!r.ok) console.error('[telemetry-export] Telegram HTTP', r.status);
  } catch (e) {
    console.error('[telemetry-export] Telegram send failed:', e.message);
  }
}
