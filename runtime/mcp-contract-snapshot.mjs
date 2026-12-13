/**
 * Snapshot the tool contracts of the fixed service panel (runtime/data/service-panel.json).
 *
 *   node runtime/mcp-contract-snapshot.mjs [--out DIR] [--url URL]   # --url = one-off (tests)
 *
 * Writes <out>/<UTC date>/<member_id>.json and prints a diff against the newest earlier
 * snapshot of the same member. Record: UTC, vantage, operation, panel version, timing,
 * outcome, failure class. A member that fails keeps its row (failure is data).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { snapshotServer, diffContracts } from './lib/mcp-contract.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const OUT = arg('--out', '/var/lib/agentcrush/mcp-contracts');
const ONE_URL = arg('--url', null);
const VANTAGE = process.env.AGENTCRUSH_VANTAGE || os.hostname();

const panel = JSON.parse(await fs.readFile(new URL('./data/service-panel.json', import.meta.url), 'utf8'));
const members = ONE_URL ? [{ member_id: 'one-off', interface: 'mcp', url: ONE_URL, status: 'active' }] : panel.members;

for (const m of members) {
  if (m.interface !== 'mcp' || m.status !== 'active') continue;
  const snap = await snapshotServer(m.url);
  const record = { member_id: m.member_id, panel_version: panel.panel_version, vantage: VANTAGE,
                   operation: 'initialize+tools/list', url: m.url, ...snap };
  const day = snap.observed_at.slice(0, 10);
  // find previous snapshot
  let prev = null;
  try {
    const days = (await fs.readdir(OUT)).filter((d) => d < day).sort().reverse();
    for (const d of days) {
      try { prev = JSON.parse(await fs.readFile(path.join(OUT, d, `${m.member_id}.json`), 'utf8')); break; } catch { /* next */ }
    }
  } catch { /* first run */ }
  if (prev?.ok && snap.ok) record.diff_vs = { observed_at: prev.observed_at, ...diffContracts(prev.contract, snap.contract) };
  await fs.mkdir(path.join(OUT, day), { recursive: true });
  await fs.writeFile(path.join(OUT, day, `${m.member_id}.json`), JSON.stringify(record, null, 2));
  console.log(`[mcp-contract] ${m.member_id}: ${snap.ok ? 'ok' : `FAIL ${snap.failure_class}`} tools=${snap.contract?.tools.length ?? '-'} hash=${snap.contract?.contract_hash.slice(0, 12) ?? '-'} ${JSON.stringify(snap.timings)}${record.diff_vs ? ` diff=${JSON.stringify({ added: record.diff_vs.added, removed: record.diff_vs.removed, changed: record.diff_vs.changed.length, breaking: record.diff_vs.breaking })}` : ''}`);
}
