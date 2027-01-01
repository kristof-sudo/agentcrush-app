import net from 'node:net'
import { registeredDomain } from '../../src/lib/live-check.js'

/** Here every subdomain can belong to somebody else, so each one counts on its own. */
const SHARED = new Set('workers.dev pages.dev vercel.app netlify.app onrender.com railway.app fly.dev run.app supabase.co apify.actor deno.dev replit.app herokuapp.com azurewebsites.net azurecontainerapps.io amazonaws.com on.aws hf.space modal.run github.io trycloudflare.com ngrok.app ngrok-free.app ngrok-free.dev lhr.life sslip.io duckdns.org ts.net mcp-use.com'.split(' '))

/**
 * Whom a call reaches: one provider with 2,000 subdomains gets the same pace as one with a single host.
 * A shared platform missing from the list is only checked more slowly.
 */
export function providerOf(host) {
  if (net.isIP(host.replace(/^\[|\]$/g, ''))) return host
  const domain = registeredDomain(host).join('.')
  return SHARED.has(domain) ? host : domain
}

/**
 * Runs `task` over items with a global limit, and never more than one call at a time to one provider,
 * with a pause between calls and a daily cap for each. Items keep their order within a provider.
 * Stops handing out work once `stop()` is true. Items beyond the cap are simply not visited today.
 */
export async function runPolitely(items, task, { concurrency, gapMs, perProvider, stop = () => false }) {
  const queues = new Map()
  let skipped = 0
  for (const it of items) {
    const key = providerOf(it.host)
    let q = queues.get(key)
    if (!q) queues.set(key, (q = []))
    if (q.length < perProvider) q.push(it); else skipped++
  }
  const ready = [...queues.values()]
  let head = 0
  let left = items.length - skipped
  const waiting = []
  const wake = () => { for (const w of waiting.splice(0)) w() }

  const worker = async () => {
    while (left > 0 && !stop()) {
      if (head >= ready.length) { await new Promise((r) => { waiting.push(r); setTimeout(r, 250).unref?.() }); continue }
      const q = ready[head++]
      if (head > 5000) { ready.splice(0, head); head = 0 }
      const it = q.shift()
      try { await task(it) } finally { left-- }
      if (q.length) setTimeout(() => { ready.push(q); wake() }, gapMs)
      if (left === 0) wake()
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return { skipped, unvisited: left }
}
