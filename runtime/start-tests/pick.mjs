/**
 * pick.mjs: the widely used tool servers to test, by one rule for everyone.
 * An npm package counts when its own package.json names its entry in the official MCP registry (`mcpName`)
 * and it has a command. Order: npm's weekly downloads. No hand-picked names.
 *   node runtime/start-tests/pick.mjs 100 > list.json
 */
const REGISTRY = 'https://registry.npmjs.org'
const QUERIES = ['keywords:mcp', 'keywords:mcp-server', 'keywords:modelcontextprotocol', 'keywords:model-context-protocol', 'mcp server', 'mcp-server', 'mcp', 'model context protocol']
const PAGES = 4

async function json(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(25_000) })
      if (r.ok) return r.json()
      if (r.status === 404) return null
      throw new Error(`${r.status} ${url}`)
    } catch (e) {
      if (i === tries) throw e
      await new Promise((ok) => setTimeout(ok, 3000 * i))
    }
  }
}

async function each(items, width, fn) {
  const queue = [...items]
  await Promise.all(Array.from({ length: width }, async () => { while (queue.length) await fn(queue.shift()) }))
}

const want = Number(process.argv[2] ?? 100)
const found = new Map()
await each(QUERIES.flatMap((q) => Array.from({ length: PAGES }, (_, p) => [q, p])), 4, async ([q, p]) => {
  const d = await json(`${REGISTRY}/-/v1/search?text=${encodeURIComponent(q)}&size=250&from=${p * 250}`)
  for (const o of d?.objects ?? []) found.set(o.package.name, { name: o.package.name, version: o.package.version, weekly_downloads: o.downloads?.weekly ?? 0 })
})
const ranked = [...found.values()].sort((a, b) => b.weekly_downloads - a.weekly_downloads)
const picked = []
let read = 0
for (let i = 0; i < ranked.length && picked.length < want; i += 40) {
  const part = ranked.slice(i, i + 40)
  await each(part, 8, async (c) => {
    const m = await json(`${REGISTRY}/${c.name.replace('/', '%2f')}/${c.version}`)
    read++
    if (m && typeof m.mcpName === 'string' && m.bin) c.keep = { ...c, mcp_name: m.mcpName, repository: m.repository?.url ?? m.repository ?? null, unpacked_mb: Math.round((m.dist?.unpackedSize ?? 0) / 1e5) / 10 }
  })
  // Several packages can name one registry entry, for example one per operating system. The most used one counts.
  for (const { keep } of part) if (keep && !picked.some((p) => p.mcp_name === keep.mcp_name)) picked.push(keep)
}
console.error(`${found.size} packages found, ${read} read, ${Math.min(picked.length, want)} picked`)
console.log(JSON.stringify(picked.slice(0, want), null, 1))
