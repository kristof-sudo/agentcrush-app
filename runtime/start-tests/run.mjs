/**
 * run.mjs: runs the start test over a list from pick.mjs. Writes one JSON line per package, no database.
 * A package that didn't start gets a second try, alone, so that a busy machine isn't counted against it.
 *   node runtime/start-tests/run.mjs list.json results.jsonl [--from 0] [--count 25] [--no-retry]
 * Needs Linux with bubblewrap, as root on a throwaway machine. Never on a server that holds data or keys.
 */
import { readFile, appendFile } from 'node:fs/promises'
import { testPackage } from './sandbox.mjs'

const [listFile, outFile, ...rest] = process.argv.slice(2)
const option = (name, or) => (rest.includes(name) ? Number(rest[rest.indexOf(name) + 1]) : or)
const from = option('--from', 0)
const list = JSON.parse(await readFile(listFile, 'utf8')).slice(from, from + option('--count', 1000))
const save = (item, r) => appendFile(outFile, JSON.stringify({ ...item, ...r }) + '\n')

const retry = !rest.includes('--no-retry')
const again = []
const queue = [...list]
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const item = queue.shift()
    const r = await testPackage(item.name, item.version)
    if (r.starts && r.tools !== null) await save(item, r)
    else again.push([item, r])
  }
}))
for (const [item, first] of again) {
  // Asking for settings or arguments won't change on a second try.
  const second = !retry || /^needs_(settings|arguments)$|^no_single_command$/.test(first.result) ? first : await testPackage(item.name, item.version)
  await save(item, retry ? { ...second, first_try: first.result } : first)
}
console.log(`${list.length} tested`)
