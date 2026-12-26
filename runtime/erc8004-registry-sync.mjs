#!/usr/bin/env node
/**
 * ERC-8004 AgentRegistry daily on-chain sync
 *
 * Enumerates the full ERC-8004 IdentityRegistry on Base mainnet
 * (proxy: 0x8004a169fb4a3325136eb29fa0ceb6d2e539a432) and persists every
 * token's metadata so we can answer "how many agents registered this week?"
 * and surface protocol-level discovery signals.
 *
 * Discovery strategy:
 *   The deployed contract is an EIP-1967 proxy over IdentityRegistryUpgradeable.
 *   It does NOT implement ERC-721 Enumerable — there is no totalSupply() or
 *   tokenByIndex(uint256). Token IDs are non-sequential. So a run has two parts:
 *   1. Registrations: every Transfer(from=address(0)) mint log gives token, first owner and block. They are
 *      saved without any further read. One mass campaign alone registered about 1.1 million agents.
 *   2. Details: with the time that is left, ownerOf(uint256) + tokenURI(uint256) and the off-chain metadata
 *      JSON of agents not read yet, newest first. metadata_uri is null until then, '' when there is none.
 *      A burned agent keeps its row, with the zero address as owner.
 *
 * Read-only on-chain (eth_call / eth_getLogs only). No private keys.
 *
 * Usage:
 *   node runtime/erc8004-registry-sync.mjs --dry-run [--max N] [--rpc URL]
 *   node runtime/erc8004-registry-sync.mjs --write   [--max N] [--rpc URL]
 *
 * Optional flags:
 *   --from-block N   Lower bound for log scan (default: contract creation
 *                    or, in write mode, the lowest registered_at-mapped block)
 *   --window N       Block window per eth_getLogs call (default: 50000)
 *   --max N          Read the details of at most N agents per chain
 *   --skip-metadata  Registrations only, no details
 *
 *   --max-blocks N   Blocks to scan per chain and run (default 10,000,000)
 *   --max-minutes N  Stop a chain at the next step after this long (default 40)
 *
 * Registrations are scanned in steps of --step blocks (default 5,000: a crowded one holds about 100,000 agents). Each step saves its agents and then
 * moves the checkpoint. Agents we already have are left as they are. The scan stays some blocks behind the
 * chain head: a service that is a little behind leaves out new mint events without an error.
 *
 * registered_at is the time we first saved an agent. For "new agents this week", use mint_block.
 *
 * Idempotent, safe to re-run. At most 4 reads per second per RPC service: the only free one that still
 * serves old blocks (Tenderly) refuses faster callers. Exits non-zero when a chain failed.
 *
 * Env (optional for --dry-run, which then starts at the saved checkpoint): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *   Loaded with the same fallback list as runtime/bazaar-resources-adapter.mjs.
 */

import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { storableJson } from './lib/offer-history.mjs';
import { request } from './services/http.mjs';

// ── Constants ─────────────────────────────────────────────────────────────────

// Same contract address is deployed on Base and Ethereum mainnet.
const CONTRACT_ADDRESS = '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432';

// Per-chain config. AgentCrush is protocol-neutral — we index both chains
// without picking favorites.
const CHAINS = {
  base: {
    name: 'base',
    // RPC failover list — tried in order on hard errors (filter errors, etc.)
    rpcs: [
      'https://base-rpc.publicnode.com',
      // Serves archive (older) logs without a key, max 1000 blocks per eth_getLogs.
      // publicnode refuses archive ranges with 403 "Archive requests require a personal token".
      'https://gateway.tenderly.co/public/base',
      'https://mainnet.base.org',
    ],
    defaultFromBlock: 26000000,
    settleBlocks: 300, // about 10 minutes
  },
  ethereum: {
    name: 'ethereum',
    rpcs: [
      'https://ethereum-rpc.publicnode.com',
      'https://gateway.tenderly.co/public/mainnet',
      'https://eth.drpc.org',
    ],
    defaultFromBlock: 21500000,
    settleBlocks: 30, // about 6 minutes
  },
};

const MIN_INTERVAL_MS = Number(process.env.ERC8004_MIN_INTERVAL_MS || 250); // per RPC service
const RETRY_WAIT_MS = Number(process.env.ERC8004_RETRY_WAIT_MS || 2000);
const SAVE_EVERY = 200; // agents with details
const RETRY_UNREADABLE = 50; // per chain and run
const REGISTER_EVERY = 1000; // plain registrations
const READERS = 4; // agents read at once; slow metadata hosts then don't hold up the rest
const DEFAULT_WINDOW = 10000; // publicnode caps eth_getLogs around 10k blocks; can grow via flag

// Per-run mutable: set at the start of each chain's run by runChain().
// The helpers below (rpcCall, etc.) close over these.
let CHAIN_NAME = null;
let RPC_LIST = [];       // current chain's failover list
// Old logs need an archive service and reading an agent does not, so each keeps its own place in the list.
let RPC_AT = { logs: 0, call: 0 };

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ZERO_TOPIC     = '0x0000000000000000000000000000000000000000000000000000000000000000';
const ZERO_ADDRESS   = '0x0000000000000000000000000000000000000000';

// Standard ERC-721 selectors used by IdentityRegistryUpgradeable
const SELECTOR_OWNER_OF  = '0x6352211e';                  // ownerOf(uint256)
const SELECTOR_TOKEN_URI = '0xc87b56dd';                  // tokenURI(uint256)

// ── Args ──────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const isWrite  = args.includes('--write');
const skipMetadata = args.includes('--skip-metadata');

function argValue(name, fallback) {
  const i = args.indexOf(name);
  if (i === -1) return fallback;
  return args[i + 1];
}

const MAX_TOKENS = (() => {
  const v = argValue('--max');
  if (!v) return Infinity;
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : Infinity;
})();
const RPC_OVERRIDE = argValue('--rpc', null);
const FROM_BLOCK_OVERRIDE = (() => {
  const v = argValue('--from-block');
  if (!v) return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
})();
const BLOCK_WINDOW = (() => {
  const v = argValue('--window');
  if (!v) return DEFAULT_WINDOW;
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_WINDOW;
})();

// Which chains to sync. Default: both. --chain base or --chain ethereum to limit.
const CHAIN_FILTER = argValue('--chain', null);
// Bounded catch-up: a long backlog advances over several runs.
const MAX_BLOCKS_PER_RUN = (() => {
  const v = argValue('--max-blocks');
  const n = v ? parseInt(v, 10) : 10_000_000;
  return Number.isFinite(n) && n > 0 ? n : 10_000_000;
})();
const MAX_MINUTES = Number(argValue('--max-minutes', 40)) || 40;
const STEP_BLOCKS = parseInt(argValue('--step', 5000), 10) || 5000;
const CHAINS_TO_RUN = CHAIN_FILTER
  ? (CHAINS[CHAIN_FILTER]
      ? [CHAINS[CHAIN_FILTER]]
      : (() => { console.error(`[erc8004-sync] Unknown --chain ${CHAIN_FILTER}. Valid: ${Object.keys(CHAINS).join(', ')}`); process.exit(1); })())
  : Object.values(CHAINS);

if (!isDryRun && !isWrite) {
  console.error('[erc8004-sync] ERROR: Must specify --dry-run or --write.');
  process.exit(1);
}
if (isDryRun && isWrite) {
  console.error('[erc8004-sync] ERROR: Cannot combine --dry-run and --write.');
  process.exit(1);
}

const MODE = isDryRun ? 'DRY-RUN' : 'WRITE';
console.log(`[erc8004-sync] Mode: ${MODE}`);
console.log(`[erc8004-sync] Contract: ${CONTRACT_ADDRESS}`);
console.log(`[erc8004-sync] Chains: ${CHAINS_TO_RUN.map(c => c.name).join(', ')}`);
console.log(`[erc8004-sync] window: ${BLOCK_WINDOW}`);
if (MAX_TOKENS !== Infinity) console.log(`[erc8004-sync] Details of at most ${MAX_TOKENS} agents per chain`);
if (skipMetadata) console.log(`[erc8004-sync] --skip-metadata: registrations only`);

// ── Env loading ─────────────────────────────────────────────

const ENV_CANDIDATES = [
  '/opt/agentcrush/fetchers/.env',
  '/opt/agentcrush/scanner/.env',
  '/opt/agentcrush/selector/.env',
  '/opt/agentcrush/briefing/.env',
  '/opt/agentcrush/copydesk/.env',
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), '.env'),
];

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

async function loadSupabaseEnv() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return; // explicit env wins (tests); the systemd unit sets none
  for (const envPath of ENV_CANDIDATES) {
    let text;
    try { text = await fs.readFile(envPath, 'utf8'); } catch { continue; }
    const parsed = parseEnv(text);
    if (parsed.SUPABASE_URL && parsed.SUPABASE_SERVICE_ROLE_KEY) {
      for (const [k, v] of Object.entries(parsed)) {
        if (!process.env[k]) process.env[k] = v;
      }
      console.log(`[erc8004-sync] Loaded env from ${envPath}`);
      return;
    }
  }
  throw new Error(
    `[erc8004-sync] Could not find SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in:\n  ${ENV_CANDIDATES.join('\n  ')}`
  );
}

let supabase = null;
try {
  await loadSupabaseEnv();
  supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
} catch (err) {
  if (isWrite) { console.error(err.message); process.exit(1); }
  console.warn('[erc8004-sync] No database settings: the dry run starts at the default block, not at the checkpoint.');
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

const nextSlot = new Map(); // RPC service -> earliest time of its next call
async function throttle(url) {
  const at = Math.max(Date.now(), nextSlot.get(url) || 0);
  nextSlot.set(url, at + MIN_INTERVAL_MS);
  await sleep(at - Date.now());
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const out = {};
  for (const k of Object.keys(value).sort()) out[k] = canonicalize(value[k]);
  return out;
}

function hashJson(obj) {
  const canonical = JSON.stringify(canonicalize(obj));
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function encodeUint256(n) {
  const bn = typeof n === 'bigint' ? n : BigInt(n);
  return bn.toString(16).padStart(64, '0');
}

function decodeAddress(hex) {
  if (!/^0x[0-9a-f]{64}$/i.test(hex || '')) throw new Error(`not an address: ${String(hex).slice(0, 20)}`);
  const h = hex.replace(/^0x/, '').padStart(64, '0');
  return '0x' + h.slice(24).toLowerCase();
}

function decodeString(hex) {
  // ABI: offset (32) | length (32) | data (padded)
  const h = hex.replace(/^0x/, '');
  if (h.length < 128) return '';
  const len = Number(BigInt('0x' + h.slice(64, 128)));
  if (len === 0) return '';
  const dataHex = h.slice(128, 128 + len * 2);
  return Buffer.from(dataHex, 'hex').toString('utf8');
}

// ── RPC ───────────────────────────────────────────────────────────────────────

let rpcId = 1;
const rpcUrl = (use) => RPC_LIST[RPC_AT[use]];
function nextRpc(use, from, why) {
  if (rpcUrl(use) !== from) return; // another reader already moved on
  RPC_AT[use] = (RPC_AT[use] + 1) % RPC_LIST.length;
  console.log(`[erc8004-sync][${CHAIN_NAME}] RPC failover (${use}) -> ${rpcUrl(use)} after: ${why.slice(0, 80)}`);
}

async function rpcCall(method, params, use = 'call') {
  let lastErr = null;
  let waits = 0;
  for (let attempt = 0; attempt < RPC_LIST.length; ) {
    const url = rpcUrl(use);
    await throttle(url);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await res.text();
      let body = null;
      try { body = JSON.parse(text); } catch { /* not JSON */ }
      if (body?.error) throw new Error(`RPC error: HTTP ${res.status} ${JSON.stringify(body.error)}`);
      if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
      if (!body) throw new Error('RPC HTTP 502 (answer is not JSON)');
      // Every read here returns at least one word, so an empty answer comes from a broken service: try the next.
      if (method === 'eth_call' && !/^0x[0-9a-f]{64}/i.test(body.result || '')) throw new Error('RPC empty answer');
      return body.result;
    } catch (err) {
      lastErr = err;
      const msg = String(err.message || '');
      if (/execution reverted/i.test(msg)) throw err; // an answer about the agent, not a failure of the service
      // Too fast: the same service answers again after a pause. The others mostly refuse old blocks.
      const tooFast = /HTTP 429|too many requests|rate limit/i.test(msg);
      if (tooFast && waits < 5) {
        const wait = RETRY_WAIT_MS * 2 ** waits++;
        nextSlot.set(url, Math.max(nextSlot.get(url) || 0, Date.now() + wait));
        continue;
      }
      const tooWide = use === 'logs' && !tooFast && /range|too large|limited to|exceed/i.test(msg) && !/archive/i.test(msg);
      if (tooWide) throw err; // the caller asks for fewer blocks
      attempt += 1;
      waits = 0;
      nextRpc(use, url, msg);
    }
  }
  throw lastErr;
}

async function ethCall(data) {
  return rpcCall('eth_call', [{ to: CONTRACT_ADDRESS, data }, 'latest']);
}

async function readOwnerOf(tokenId) {
  const data = SELECTOR_OWNER_OF + encodeUint256(tokenId);
  return decodeAddress(await ethCall(data));
}

async function readTokenURI(tokenId) {
  const data = SELECTOR_TOKEN_URI + encodeUint256(tokenId);
  return decodeString(await ethCall(data));
}

/** The newest block that both the log service and the agent service know. */
async function getBlockNumber() {
  const heads = [await rpcCall('eth_blockNumber', [], 'logs'), await rpcCall('eth_blockNumber', [], 'call')];
  return Math.min(...heads.map((h) => parseInt(h, 16)));
}

async function getMintLogs(fromBlock, toBlock) {
  const params = [{
    address: CONTRACT_ADDRESS,
    topics: [TRANSFER_TOPIC, ZERO_TOPIC],
    fromBlock: '0x' + fromBlock.toString(16),
    toBlock: '0x' + toBlock.toString(16),
  }];
  return rpcCall('eth_getLogs', params, 'logs');
}

// ── Metadata fetch ────────────────────────────────────────────────────────────

async function fetchMetadata(uri) {
  if (!uri) return null;
  let resolvedUri = uri;
  if (resolvedUri.startsWith('ipfs://')) {
    const cid = resolvedUri.replace(/^ipfs:\/\//, '');
    resolvedUri = `https://ipfs.io/ipfs/${cid}`;
  }
  if (resolvedUri.startsWith('data:application/json')) {
    const comma = resolvedUri.indexOf(',');
    if (comma === -1) return null;
    const payload = resolvedUri.slice(comma + 1);
    const isBase64 = resolvedUri.slice(0, comma).includes(';base64');
    try {
      const text = isBase64
        ? Buffer.from(payload, 'base64').toString('utf8')
        : decodeURIComponent(payload);
      return JSON.parse(text);
    } catch { return null; }
  }
  if (!/^https?:\/\//i.test(resolvedUri)) return null;
  // Anyone can register any address, so this goes through the guarded request: public hosts only, size-limited.
  const res = await request(resolvedUri, { headers: { accept: 'application/json' }, timeoutMs: 8000 });
  if (res.status !== 200) return null;
  try { return JSON.parse(res.body); } catch { return null; }
}

function extractEndpoints(meta) {
  if (!meta || typeof meta !== 'object') return null;
  if (Array.isArray(meta.services)) return meta.services; // current ERC-8004 field: [{ name, endpoint }]
  if (Array.isArray(meta.endpoints)) return meta.endpoints;
  if (Array.isArray(meta.supported_protocols)) return meta.supported_protocols;
  if (meta.endpoint && typeof meta.endpoint === 'string') return [meta.endpoint];
  return null;
}

function extractX402Supported(meta, endpoints) {
  if (!meta) return false;
  if (typeof meta.x402Support === 'boolean') return meta.x402Support; // current ERC-8004 field
  if (typeof meta.x402_supported === 'boolean') return meta.x402_supported;
  if (typeof meta.x402Supported === 'boolean') return meta.x402Supported;
  if (Array.isArray(endpoints)) {
    return endpoints.some((e) => String((typeof e === 'string' ? e : e?.name) || '').toLowerCase().includes('x402'));
  }
  if (Array.isArray(meta.supported_protocols)) {
    return meta.supported_protocols.some((p) => typeof p === 'string' && p.toLowerCase().includes('x402'));
  }
  return false;
}

function extractAgentName(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const name = [meta.name, meta.agent_name, meta.agentName].find((n) => typeof n === 'string' && n.trim());
  return name ? Array.from(name).slice(0, 200).join('') : null; // the name is indexed, and very long ones are refused
}

// ── Per-chain run ─────────────────────────────────────────────────────────────

async function readCheckpoint(chainName) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('erc8004_sync_state')
    .select('last_scanned_block')
    .eq('chain', chainName)
    .maybeSingle();
  // Only a missing row means "start at the beginning": a failed read must not move the saved position back.
  if (error) throw new Error(`checkpoint read failed: ${error.message}`);
  return data?.last_scanned_block ?? null;
}

async function writeCheckpoint(chainName, contract, rpc, lastScannedBlock, totalTokens, status, errorMsg, durationMs) {
  if (!supabase) return;
  const { error } = await supabase
    .from('erc8004_sync_state')
    .upsert({
      chain: chainName,
      contract_address: contract,
      rpc_url: rpc,
      last_scanned_block: lastScannedBlock,
      total_tokens_seen: totalTokens,
      last_run_at: new Date().toISOString(),
      last_run_status: status,
      last_run_error: errorMsg,
      last_run_duration_ms: durationMs,
    }, { onConflict: 'chain' });
  if (error) {
    console.warn(`[erc8004-sync][${chainName}] checkpoint write failed: ${error.message}`);
  }
}

/** Reads one saved agent. Returns the columns that change. */
async function readDetails(id) {
  let owner;
  try { owner = await readOwnerOf(id); } catch (err) {
    if (/execution reverted/i.test(err.message)) return { owner_address: ZERO_ADDRESS, metadata_uri: '', x402_supported: false }; // burned
    throw err;
  }
  let uri = null;
  try { uri = await readTokenURI(id); } catch (err) {
    if (!/execution reverted/i.test(err.message)) throw err;
  }
  const plain = { owner_address: owner, metadata_uri: uri || '', agent_name: null, endpoints: null, x402_supported: false, metadata_hash: null };
  // Anyone can register anything. Metadata that can't be handled counts as unreadable and must not stop the chain.
  try {
    const meta = await fetchMetadata(uri);
    if (!meta) return plain;
    const endpoints = extractEndpoints(meta);
    return storableJson({
      ...plain,
      agent_name: extractAgentName(meta),
      endpoints,
      x402_supported: extractX402Supported(meta, endpoints),
      metadata_hash: hashJson(meta),
    });
  } catch (err) {
    console.warn(`  metadata of token ${id} (${CHAIN_NAME}) not usable: ${String(err?.message).slice(0, 80)}`);
    return storableJson(plain);
  }
}

async function readAll(agents) {
  const queue = [...agents];
  const rows = [];
  await Promise.all(Array.from({ length: READERS }, async () => {
    while (queue.length) {
      const agent = queue.shift();
      rows.push({ ...agent, ...await readDetails(agent.token_id) });
    }
  }));
  return rows;
}

/** Tries a write again after a short database outage. Returns { data, error } of the last try. */
async function persist(write) {
  let result = await write();
  for (let attempt = 0; result.error && !isDataError(result.error) && attempt < 3; attempt++) {
    await sleep(RETRY_WAIT_MS * 2 ** attempt);
    result = await write();
  }
  return result;
}
// Classes 22, 23 and 54 are about the content of a row. Anything else is the database itself.
const isDataError = (error) => /^(22|23|54)/.test(error.code || '');

/** Adds the agents we don't have yet. Known ones stay untouched. Returns how many were new. */
async function saveRegistrations(mints) {
  let added = 0;
  for (let i = 0; i < mints.length; i += REGISTER_EVERY) {
    const now = new Date().toISOString();
    const rows = mints.slice(i, i + REGISTER_EVERY).map(({ id, block, owner }) => (
      { token_id: id, chain: CHAIN_NAME, owner_address: owner, mint_block: block, registered_at: now, last_seen_at: now }));
    const { data, error } = await persist(() => supabase.from('erc8004_registry')
      .upsert(rows, { onConflict: 'token_id,chain', ignoreDuplicates: true }).select('token_id'));
    if (error) throw new Error(`Supabase insert failed: ${error.message}`);
    added += data.length;
  }
  return added;
}

async function saveDetails(rows) {
  const now = new Date().toISOString();
  const updates = rows.map((row) => ({ ...row, last_seen_at: now }));
  const save = (list) => persist(() => supabase.from('erc8004_registry').upsert(list, { onConflict: 'token_id,chain' }));
  const { error } = await save(updates);
  if (!error) return;
  if (!isDataError(error)) throw new Error(`Supabase upsert failed: ${error.message}`);
  // One bad row must not sink the rest. It is marked as read, or every run would try it again.
  for (const row of updates) {
    const { error: rowError } = await save([row]);
    if (!rowError) continue;
    if (!isDataError(rowError)) throw new Error(`Supabase upsert failed: ${rowError.message}`);
    console.warn(`  details of token ${row.token_id} (${row.chain}) not storable: ${rowError.message.slice(0, 80)}`);
    const { error: markError } = await persist(() => supabase.from('erc8004_registry').update({ metadata_uri: '' })
      .eq('chain', row.chain).eq('token_id', row.token_id));
    if (markError) throw new Error(`Supabase update failed: ${markError.message}`);
  }
}

/** Reads details of agents that have none yet, newest first, until the time or --max is used up. */
async function fillDetails(total, outOfTime) {
  const agents = () => supabase.from('erc8004_registry').select('token_id,chain,owner_address,mint_block,registered_at').eq('chain', CHAIN_NAME);
  const read = async ({ data, error }) => {
    if (error) throw new Error(`Supabase select failed: ${error.message}`);
    const rows = await readAll(data);
    if (rows.length) await saveDetails(rows);
    total.detailed += rows.length;
    total.burned += rows.filter((r) => r.owner_address === ZERO_ADDRESS).length;
    return rows.length;
  };
  // First a few whose metadata could not be read before: the host may have been down. The longest untried go first.
  const dayAgo = new Date(Date.now() - 20 * 3600_000).toISOString();
  await read(await agents().neq('metadata_uri', '').is('metadata_hash', null).lt('last_seen_at', dayAgo)
    .order('last_seen_at', { ascending: true }).limit(Math.min(RETRY_UNREADABLE, MAX_TOKENS)));
  while (total.detailed < MAX_TOKENS && !outOfTime()) {
    const count = await read(await agents().is('metadata_uri', null).order('mint_block', { ascending: false })
      .limit(Math.min(SAVE_EVERY, MAX_TOKENS - total.detailed)));
    if (!count) return;
  }
}

async function runChain(chainConfig) {
  const startedAt = Date.now();
  CHAIN_NAME = chainConfig.name;
  // CLI --rpc overrides; if set, it's the only RPC tried.
  RPC_LIST = RPC_OVERRIDE ? [RPC_OVERRIDE] : process.env.ERC8004_RPCS?.split(',') || chainConfig.rpcs;
  RPC_AT = { logs: 0, call: 0 };
  logWindow = BLOCK_WINDOW;
  windowCap = BLOCK_WINDOW;
  smallLimits = 0;
  const log = (text) => console.log(`[erc8004-sync][${CHAIN_NAME}] ${text}`);

  const checkpoint = await readCheckpoint(CHAIN_NAME);
  // A few blocks again, in case the chain reorganised around the checkpoint.
  const first = FROM_BLOCK_OVERRIDE ?? (checkpoint != null ? Math.max(0, checkpoint - 5) : chainConfig.defaultFromBlock);
  // --from-block leaves a gap, so such a run must not move the checkpoint.
  const moves = isWrite && FROM_BLOCK_OVERRIDE == null;
  const total = { chain: CHAIN_NAME, status: 'ok', found: 0, added: 0, detailed: 0, burned: 0 };
  const outOfTime = () => Date.now() - startedAt > MAX_MINUTES * 60_000;
  let done = checkpoint;
  try {
    const head = await getBlockNumber();
    const last = Math.min(head - chainConfig.settleBlocks, first + MAX_BLOCKS_PER_RUN - 1);
    log(`checkpoint ${checkpoint ?? 'none'}, chain head ${head}; scanning ${first}..${last}`);
    let sample = [];
    for (let from = first; from <= last; from += STEP_BLOCKS) {
      if (outOfTime()) break;
      const to = Math.min(from + STEP_BLOCKS - 1, last);
      const mints = await findMints(from, to);
      total.found += mints.length;
      if (isWrite) total.added += await saveRegistrations(mints);
      else if (!sample.length) sample = mints.slice(0, 3);
      done = to;
      if (moves) await writeCheckpoint(CHAIN_NAME, CONTRACT_ADDRESS, rpcUrl('logs'), done, total.found, 'ok', null, Date.now() - startedAt);
      log(`${from}..${to}: ${mints.length} agents (${total.found} so far), ${head - to} blocks left`);
    }
    if (moves && done == null) throw new Error('nothing was scanned');
    if (!skipMetadata) {
      if (isWrite) await fillDetails(total, outOfTime);
      else log(`sample: ${JSON.stringify(await readAll(sample.map((m) => ({ token_id: m.id, mint_block: m.block }))))}`);
    }
    if (outOfTime()) log(`time limit of ${MAX_MINUTES} minutes reached`);
  } catch (err) {
    total.status = 'error';
    total.error = err.message;
    console.error(`[erc8004-sync][${CHAIN_NAME}] stopped: ${err.message}`);
    // The checkpoint stays at the last finished step.
    if (isWrite && done != null) await writeCheckpoint(CHAIN_NAME, CONTRACT_ADDRESS, rpcUrl('logs'), moves ? done : checkpoint, total.found, 'error', err.message, Date.now() - startedAt);
  }
  return total;
}

let logWindow = BLOCK_WINDOW;
let smallLimits = 0;
let windowCap = Infinity; // a limit the current services have declared
/** Mint events between two blocks, oldest first. */
async function findMints(fromBlock, toBlock) {
  const mints = new Map();
  for (let from = fromBlock; from <= toBlock; ) {
    const to = Math.min(from + logWindow - 1, toBlock);
    let logs;
    try { logs = await getMintLogs(from, to); } catch (err) {
      // e.g. "Block range too large: maximum 1000 blocks" or "limited to 0 - 50 blocks"
      const declared = Number(err.message.match(/(?:limited to\s+\d+\s*-?\s*|maximum\s+)(\d+)\s*blocks?/i)?.[1]) || Infinity;
      const smaller = Math.min(declared, Math.floor(logWindow / 2));
      if (/HTTP 429|too many requests|rate limit/i.test(err.message)) throw err;
      if (!/range|too large|limited to|exceed/i.test(err.message) || logWindow <= 25) throw err;
      if (declared < 1000 && RPC_LIST.length > 1) { nextRpc('logs', rpcUrl('logs'), `limit of ${declared} blocks`); if (++smallLimits > RPC_LIST.length) throw err; continue; }
      logWindow = Math.max(25, declared < logWindow ? declared : smaller);
      if (declared < windowCap) windowCap = Math.max(25, declared);
      continue;
    }
    for (const entry of logs) {
      if (!entry.topics?.[3]) continue;
      const id = Number(BigInt(entry.topics[3]));
      if (!mints.has(id)) mints.set(id, { id, block: parseInt(entry.blockNumber, 16), owner: decodeAddress(entry.topics[2]) });
    }
    from = to + 1;
    logWindow = Math.min(logWindow * 2, windowCap); // a crowded stretch must not slow down the rest
  }
  return [...mints.values()];
}

async function main() {
  const results = [];
  for (const chain of CHAINS_TO_RUN) {
    try {
      const result = await runChain(chain);
      results.push(result);
    } catch (err) {
      console.error(`[erc8004-sync][${chain.name}] runChain crashed: ${err.message}`);
      results.push({ chain: chain.name, status: 'error', error: err.message });
    }
  }

  console.log(`\n[erc8004-sync] ── done ── ${results.length} chain(s)`);
  for (const r of results) {
    console.log(`  ${r.chain}: ${r.status}${r.found != null ? ` (${r.found} registrations, ${r.added} new; details of ${r.detailed} read, ${r.burned} burned)` : ''}${r.error ? ' — ' + r.error : ''}`);
  }
  if (results.some((r) => r.status === 'error')) process.exitCode = 1; // so the watchdog notices
}

main().catch((err) => {
  console.error('[erc8004-sync] FATAL:', err.message);
  process.exit(1);
});
