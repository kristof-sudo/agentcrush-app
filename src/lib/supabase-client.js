import { createClient as create } from '@supabase/supabase-js'

/**
 * The only way to open a database client in src/. Checked by tests/supabase-client.mjs.
 *
 * With its default settings, every client starts a 30-second timer that renews a sign-in, and never stops it.
 * We have no sign-ins, but most clients are made per request, and each timer kept its whole request in memory
 * until the site hit its memory limit and restarted.
 */
export function createClient(url, key, options = {}) {
  return create(url, key, {
    ...options,
    auth: { persistSession: false, detectSessionInUrl: false, ...options.auth, autoRefreshToken: false },
  })
}
