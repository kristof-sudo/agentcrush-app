/** Database clients must not leave a timer behind: each one keeps its request in memory.  node tests/supabase-client.mjs */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createClient } from '../src/lib/supabase-client.js'

const timers = []
const { setInterval } = globalThis
globalThis.setInterval = (...args) => { const t = setInterval(...args); timers.push(t); return t }
createClient('http://localhost:1', 'test')
createClient('http://localhost:1', 'test', { auth: { persistSession: false } })
await new Promise((resolve) => setTimeout(resolve, 200))
globalThis.setInterval = setInterval
timers.forEach(clearInterval)
assert.equal(timers.length, 0, 'a database client started a repeating timer')

const direct = readdirSync('src', { recursive: true })
  .filter((f) => /\.(m?js|jsx|tsx?)$/.test(f) && f !== 'lib/supabase-client.js')
  .filter((f) => /^import .*['"]@supabase\/supabase-js['"]/m.test(readFileSync(`src/${f}`, 'utf8')))
assert.deepEqual(direct, [], 'import createClient from @/lib/supabase-client instead')

console.log('supabase client: ok')
