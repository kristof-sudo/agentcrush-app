import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

export function connect() {
  for (const p of ['/opt/agentcrush/fetchers/.env', '/opt/agentcrush/scanner/.env', '.env.local', '.env']) {
    try {
      for (const l of readFileSync(p, 'utf8').split('\n')) {
        const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
        if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
      }
    } catch { /* try the next file */ }
  }
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set')
  return createClient(url, key, { auth: { persistSession: false } })
}

export const must = ({ data, error }) => { if (error) throw new Error(error.message); return data }

/** Pages by an ordered unique column, so rows are never skipped or read twice. */
export async function* pages(db, table, columns, { by = 'id', size = 1000, filter = (q) => q } = {}) {
  let after = null
  for (;;) {
    let q = filter(db.from(table).select(columns)).order(by, { ascending: true }).limit(size)
    if (after !== null) q = q.gt(by, after)
    const rows = must(await q)
    if (rows.length) yield rows
    if (rows.length < size) return
    after = rows[rows.length - 1][by]
  }
}

export const today = () => new Date().toISOString().slice(0, 10)
export const mode = () => {
  const write = process.argv.includes('--write')
  if (write === process.argv.includes('--dry-run')) { console.error('Pass --dry-run or --write'); process.exit(1) }
  return write
}
export const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? fallback : process.argv[i + 1] }
