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
 *   tokenByIndex(uint256). Token IDs are non-sequential. To enumerate, we
 *   query Transfer(from=address(0)) mint logs in block-range windows, dedupe
 *   token IDs, then for each ID call ownerOf(uint256) + tokenURI(uint256)
 *   and fetch the off-chain metadata JSON.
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
 *   --skip-metadata  Skip off-chain tokenURI fetch (faster, leaves metadata
 *                    fields null; used for the cron's quick "new tokens" pass)
 *
 *   --max-blocks N   Blocks to scan per chain and run (default 10,000,000)
 *   --max-minutes N  Stop a chain at the next step after this long (default 40)
 *
 * A run works in steps of --step blocks (default 20,000). Each step reads its agents, saves them in
 * batches of 200 and then moves the checkpoint. A run that stops inside a step skips the saved agents next time.
 * It stays some blocks behind the chain head: a service that is a little behind reports a new agent like a
 * burned one, and leaves out its mint event.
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
      'https://base.llamarpc.com',
      'https://1rpc.io/base',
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
      'https://eth.llamarpc.com',
      'https://1rpc.io/eth',
      'https://eth.drpc.org',
    ],
    defaultFromBlock: 21500000,
    settleBlocks: 30, // about 6 minutes
  },
};

const MIN_INTERVAL_MS = Number(process.env.ERC8004_MIN_INTERVAL_MS || 250); // per RPC service
const RETRY_WAIT_MS = Number(process.env.ERC8004_RETRY_WAIT_MS || 2000);
const SAVE_EVERY = 200; // agents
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
const STEP_BLOCKS = parseInt(argValue('--step', 20000), 10) || 20000;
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
if (MAX_TOKENS !== Infinity) console.log(`[erc8004-sync] Capping at ${MAX_TOKENS} tokens per chain`);
if (skipMetadata) console.log(`[erc8004-sync] --skip-metadata: tokenURI/metadata fetch disabled`);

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
  if (!/^0x[0-9a-f]{64}$/i.test(hex || '')) throw new Error(`unusable ownerOf answer: ${String(hex).slice(0, 20)}`);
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
  return meta.name || meta.agent_name || meta.agentName || null;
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

/** Reads one agent. Returns null when the token no longer exists (burned). */
async function readAgent(id, mintBlock) {
  let owner;
  try { owner = await readOwnerOf(id); } catch (err) {
    if (/execution reverted/i.test(err.message)) return null;
    throw err;
  }
  let uri = null;
  let meta = null;
  if (!skipMetadata) {
    try { uri = await readTokenURI(id); } catch (err) {
      if (!/execution reverted/i.test(err.message)) throw err;
    }
    meta = await fetchMetadata(uri);
  }
  const endpoints = extractEndpoints(meta);
  return {
    token_id: Number(id),
    owner_address: owner,
    metadata_uri: uri || null,
    agent_name: extractAgentName(meta),
    endpoints,
    x402_supported: extractX402Supported(meta, endpoints),
    metadata_hash: meta ? hashJson(meta) : null,
    chain: CHAIN_NAME,
    mint_block: mintBlock,
    // Nothing was learned about the metadata: saveAgents keeps what a known agent already has.
    metadataUnread: skipMetadata || (Boolean(uri) && !meta),
  };
}

async function readAgents(mints) {
  const queue = [...mints];
  const rows = [];
  let burned = 0;
  await Promise.all(Array.from({ length: READERS }, async () => {
    while (queue.length) {
      const [id, block] = queue.shift();
      const row = await readAgent(id, block);
      if (row) rows.push(row); else burned += 1;
    }
  }));
  return { rows, burned };
}

/** Leaves out agents that an interrupted run already saved from the same mint event. */
async function withoutSaved(mints) {
  const left = [];
  for (let i = 0; i < mints.length; i += SAVE_EVERY) {
    const batch = mints.slice(i, i + SAVE_EVERY);
    const { data, error } = await supabase.from('erc8004_registry').select('token_id,mint_block')
      .eq('chain', CHAIN_NAME).in('token_id', batch.map(([id]) => Number(id)));
    if (error) throw new Error(`Supabase select failed: ${error.message}`);
    const saved = new Map(data.map((r) => [r.token_id, r.mint_block]));
    left.push(...batch.filter(([id, block]) => saved.get(Number(id)) !== block));
  }
  return left;
}

/** Saves one batch. Returns how many agents were new. */
async function saveAgents(rows) {
  let added = 0;
  for (let i = 0; i < rows.length; i += SAVE_EVERY) {
    const batch = rows.slice(i, i + SAVE_EVERY);
    const { data, error } = await supabase.from('erc8004_registry').select('token_id,registered_at,metadata_uri,agent_name,endpoints,x402_supported,metadata_hash')
      .eq('chain', CHAIN_NAME).in('token_id', batch.map((r) => r.token_id));
    if (error) throw new Error(`Supabase select failed: ${error.message}`);
    const known = new Map(data.map((r) => [r.token_id, r]));
    const now = new Date().toISOString();
    // registered_at has to be sent for known rows too, or the upsert would set it to null.
    const upserts = batch.map(({ metadataUnread, ...row }) => {
      const old = known.get(row.token_id);
      if (metadataUnread && old) {
        for (const field of ['agent_name', 'endpoints', 'x402_supported', 'metadata_hash']) row[field] = old[field];
        row.metadata_uri ??= old.metadata_uri;
      }
      return storableJson({ ...row, last_seen_at: now, registered_at: old?.registered_at || now });
    });
    added += upserts.filter((r) => !known.has(r.token_id)).length;
    const save = (list) => supabase.from('erc8004_registry').upsert(list, { onConflict: 'token_id,chain' });
    let failed = (await save(upserts)).error;
    for (let attempt = 0; failed && attempt < 3; attempt++) {
      await sleep(RETRY_WAIT_MS * 2 ** attempt);
      failed = (await save(upserts)).error;
    }
    if (!failed) continue;
    // One bad row must not sink the rest. Only a data error (class 22 or 23) is about the row; anything else is
    // the database, and then the position must not move past agents that weren't saved.
    for (const row of upserts) {
      const { error: rowError } = await save([row]);
      if (!rowError) continue;
      if (!/^2[23]/.test(rowError.code || '')) throw new Error(`Supabase upsert failed: ${rowError.message}`);
      console.warn(`  skip token ${row.token_id} (${row.chain}): ${rowError.message.slice(0, 80)}`);
    }
  }
  return added;
}

async function runChain(chainConfig) {
  const startedAt = Date.now();
  CHAIN_NAME = chainConfig.name;
  // CLI --rpc overrides; if set, it's the only RPC tried.
  RPC_LIST = RPC_OVERRIDE ? [RPC_OVERRIDE] : process.env.ERC8004_RPCS?.split(',') || chainConfig.rpcs;
  RPC_AT = { logs: 0, call: 0 };
  logWindow = BLOCK_WINDOW;
  smallLimits = 0;
  const log = (text) => console.log(`[erc8004-sync][${CHAIN_NAME}] ${text}`);

  const checkpoint = await readCheckpoint(CHAIN_NAME);
  // A few blocks again, in case the chain reorganised around the checkpoint.
  const first = FROM_BLOCK_OVERRIDE ?? (checkpoint != null ? Math.max(0, checkpoint - 5) : chainConfig.defaultFromBlock);
  // --from-block and --max leave gaps, so such a run must not move the checkpoint.
  const moves = isWrite && FROM_BLOCK_OVERRIDE == null && MAX_TOKENS === Infinity;
  const total = { chain: CHAIN_NAME, status: 'ok', scanned: 0, burned: 0, added: 0, skipped: 0 };
  const outOfTime = () => Date.now() - startedAt > MAX_MINUTES * 60_000;
  let done = checkpoint;
  try {
    const head = await getBlockNumber();
    const last = Math.min(head - chainConfig.settleBlocks, first + MAX_BLOCKS_PER_RUN - 1);
    log(`checkpoint ${checkpoint ?? 'none'}, chain head ${head}; scanning ${first}..${last}`);
    steps: for (let from = first; from <= last; from += STEP_BLOCKS) {
      if (outOfTime()) { log(`time limit of ${MAX_MINUTES} minutes reached`); break; }
      const to = Math.min(from + STEP_BLOCKS - 1, last);
      let mints = (await findMints(from, to)).slice(0, MAX_TOKENS - total.scanned);
      if (moves) {
        const all = mints.length;
        mints = await withoutSaved(mints);
        total.skipped += all - mints.length;
      }
      for (let i = 0; i < mints.length; i += SAVE_EVERY) {
        if (i > 0 && outOfTime()) { log(`time limit of ${MAX_MINUTES} minutes reached inside ${from}..${to}`); break steps; }
        const { rows, burned } = await readAgents(mints.slice(i, i + SAVE_EVERY));
        if (isWrite) total.added += await saveAgents(rows);
        else if (rows.length && total.scanned === 0) log(`sample: ${JSON.stringify(rows.slice(0, 3))}`);
        total.scanned += rows.length;
        total.burned += burned;
      }
      done = to;
      if (moves) await writeCheckpoint(CHAIN_NAME, CONTRACT_ADDRESS, rpcUrl('logs'), done, total.scanned, 'ok', null, Date.now() - startedAt);
      log(`${from}..${to}: ${mints.length} agents (${total.scanned} so far), ${head - to} blocks left`);
      if (total.scanned + total.burned >= MAX_TOKENS) break;
    }
    if (moves && done == null && total.scanned === 0) throw new Error('nothing was scanned');
  } catch (err) {
    total.status = 'error';
    total.error = err.message;
    console.error(`[erc8004-sync][${CHAIN_NAME}] stopped: ${err.message}`);
    // The checkpoint stays at the last finished step.
    if (isWrite && done != null) await writeCheckpoint(CHAIN_NAME, CONTRACT_ADDRESS, rpcUrl('logs'), moves ? done : checkpoint, total.scanned, 'error', err.message, Date.now() - startedAt);
  }
  return total;
}

let logWindow = BLOCK_WINDOW;
let smallLimits = 0;
/** Mint events between two blocks, as [token id, mint block], oldest first. */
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
      continue;
    }
    for (const entry of logs) {
      if (entry.topics?.[3] && !mints.has(BigInt(entry.topics[3]))) mints.set(BigInt(entry.topics[3]), parseInt(entry.blockNumber, 16));
    }
    from = to + 1;
  }
  return [...mints];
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
    console.log(`  ${r.chain}: ${r.status}${r.scanned != null ? ` (${r.scanned} read, ${r.added} new, ${r.burned} burned, ${r.skipped} already saved)` : ''}${r.error ? ' — ' + r.error : ''}`);
  }
  if (results.some((r) => r.status === 'error')) process.exitCode = 1; // so the watchdog notices
}

main().catch((err) => {
  console.error('[erc8004-sync] FATAL:', err.message);
  process.exit(1);
});
