/**
 * Runs `task` over items with a global limit, and never more than one call at a time to one host,
 * with a pause between calls and a daily cap per host. Items keep their order within a host.
 * Stops handing out work once `stop()` is true. Items beyond the cap are simply not visited today.
 */
export async function runPolitely(items, task, { concurrency, gapMs, perHost, stop = () => false }) {
  const hosts = new Map()
  let skipped = 0
  for (const it of items) {
    let q = hosts.get(it.host)
    if (!q) hosts.set(it.host, (q = []))
    if (q.length < perHost) q.push(it); else skipped++
  }
  const ready = [...hosts.values()]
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
