/**
 * MCP tool-contract snapshots (2026-12-13).
 *
 * snapshotServer(): initialize → notifications/initialized → every tools/list page
 * (follows nextCursor), then normalizes each tool to {name, title, description_hash,
 * input: {required, properties}, output: {required, properties}|null, annotations} and
 * hashes the whole contract. diffContracts() reports added / removed tools, changed
 * required fields, added/removed properties and type changes.
 *
 * Only initialize and tools/list are sent. No tools/call. Spec:
 * https://modelcontextprotocol.io/specification/2025-11-25/server/tools
 */
import crypto from 'node:crypto';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function canon(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(canon);
  return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, canon(v[k])]));
}

function normalizeSchema(schema) {
  if (!schema || typeof schema !== 'object') return null;
  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const properties = {};
  for (const [k, p] of Object.entries(props)) {
    properties[k] = canon({
      type: p?.type ?? null,
      enum: Array.isArray(p?.enum) ? [...p.enum].sort() : undefined,
      items_type: p?.items?.type,
      default: p?.default,
    });
  }
  return canon({ type: schema.type ?? null, required: Array.isArray(schema.required) ? [...schema.required].sort() : [], properties });
}

export function normalizeTool(t) {
  return canon({
    name: t.name,
    title: t.title ?? null,
    description_hash: t.description ? sha(t.description).slice(0, 16) : null,
    input: normalizeSchema(t.inputSchema),
    output: normalizeSchema(t.outputSchema),
    annotations: t.annotations ? canon(t.annotations) : null,
  });
}

export function contractOf(tools) {
  const normalized = tools.map(normalizeTool).sort((a, b) => a.name.localeCompare(b.name));
  return { tools: normalized, contract_hash: sha(JSON.stringify(normalized)) };
}

export function diffContracts(prev, next) {
  const P = new Map((prev?.tools || []).map((t) => [t.name, t]));
  const N = new Map((next?.tools || []).map((t) => [t.name, t]));
  const out = { added: [], removed: [], changed: [] };
  for (const name of N.keys()) if (!P.has(name)) out.added.push(name);
  for (const name of P.keys()) if (!N.has(name)) out.removed.push(name);
  for (const [name, n] of N) {
    const p = P.get(name);
    if (!p) continue;
    const ch = { name };
    for (const side of ['input', 'output']) {
      const a = p[side] || { required: [], properties: {} };
      const b = n[side] || { required: [], properties: {} };
      const reqAdded = b.required.filter((r) => !a.required.includes(r));
      const reqRemoved = a.required.filter((r) => !b.required.includes(r));
      const propAdded = Object.keys(b.properties).filter((k) => !(k in a.properties));
      const propRemoved = Object.keys(a.properties).filter((k) => !(k in b.properties));
      const typeChanged = Object.keys(b.properties).filter((k) => k in a.properties
        && JSON.stringify(a.properties[k]) !== JSON.stringify(b.properties[k]));
      if (reqAdded.length) ch[`${side}_required_added`] = reqAdded;
      if (reqRemoved.length) ch[`${side}_required_removed`] = reqRemoved;
      if (propAdded.length) ch[`${side}_properties_added`] = propAdded;
      if (propRemoved.length) ch[`${side}_properties_removed`] = propRemoved;
      if (typeChanged.length) ch[`${side}_properties_changed`] = typeChanged;
    }
    if (p.description_hash !== n.description_hash) ch.description_changed = true;
    if (Object.keys(ch).length > 1) out.changed.push(ch);
  }
  // Breaking for callers: tool removed, required input added, input property removed or retyped.
  out.breaking = out.removed.length > 0 || out.changed.some((c) =>
    c.input_required_added || c.input_properties_removed || c.input_properties_changed);
  return out;
}

async function rpc(url, body, { sessionId, ua, timeoutMs }) {
  const t0 = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'user-agent': ua,
      ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
    },
    body: JSON.stringify(body),
  });
  const ms = Date.now() - t0;
  const sid = res.headers.get('mcp-session-id') || sessionId;
  if (body.id === undefined) return { status: res.status, ms, sessionId: sid };
  const text = await res.text();
  let json = null;
  if ((res.headers.get('content-type') || '').includes('text/event-stream')) {
    const line = text.split('\n').find((l) => l.startsWith('data:'));
    json = line ? JSON.parse(line.slice(5)) : null;
  } else {
    try { json = JSON.parse(text); } catch { json = null; }
  }
  return { status: res.status, ms, json, sessionId: sid };
}

/**
 * Returns {ok, observed_at, server, protocol_version, pages, contract, timings, failure_class}.
 * failure_class: null | transport | http_error | protocol_error | invalid_result.
 */
export async function snapshotServer(url, { ua = 'AgentCrush-ContractProbe/1.0 (+https://agentcrush.xyz)', timeoutMs = 20000, maxPages = 20, protocolVersion = '2025-11-25' } = {}) {
  const observed_at = new Date().toISOString();
  const timings = {};
  try {
    const init = await rpc(url, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {
      protocolVersion, capabilities: {}, clientInfo: { name: 'agentcrush-contract-probe', version: '1.0' } } }, { ua, timeoutMs });
    timings.initialize_ms = init.ms;
    if (init.status >= 400) return { ok: false, observed_at, failure_class: 'http_error', detail: `initialize HTTP ${init.status}`, timings };
    if (!init.json?.result) return { ok: false, observed_at, failure_class: 'protocol_error', detail: JSON.stringify(init.json?.error || null).slice(0, 200), timings };
    const opts = { sessionId: init.sessionId, ua, timeoutMs };
    await rpc(url, { jsonrpc: '2.0', method: 'notifications/initialized' }, opts);
    const tools = [];
    let cursor;
    let pages = 0;
    let t = 0;
    do {
      const r = await rpc(url, { jsonrpc: '2.0', id: 2 + pages, method: 'tools/list', params: cursor ? { cursor } : {} }, opts);
      t += r.ms;
      pages += 1;
      if (r.status >= 400) return { ok: false, observed_at, failure_class: 'http_error', detail: `tools/list HTTP ${r.status}`, timings };
      if (!Array.isArray(r.json?.result?.tools)) return { ok: false, observed_at, failure_class: 'invalid_result', detail: 'tools/list without tools[]', timings };
      tools.push(...r.json.result.tools);
      cursor = r.json.result.nextCursor;
    } while (cursor && pages < maxPages);
    timings.tools_list_ms = t;
    return {
      ok: true, observed_at, failure_class: null, timings, pages,
      truncated: Boolean(cursor),
      server: init.json.result.serverInfo || null,
      protocol_version: init.json.result.protocolVersion || null,
      contract: contractOf(tools),
    };
  } catch (err) {
    return { ok: false, observed_at, failure_class: 'transport', detail: `${err.name}:${err.cause?.code || ''}`, timings };
  }
}
