/** Our record of tools and paid services, read with the server key: the public key can't see these tables. */
import { createClient } from '@supabase/supabase-js'
import { lookupService } from './serviceLookup.js'

let db = null

export function lookupOwnRecord(query) {
  db ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  return lookupService(db, query)
}
