/** Our record of tools and paid services, read with the server key: the public key can't see these tables. */
import { createClient } from './supabase-client.js'
import { sameTextSoon } from './same-text.js'
import { lookupService } from './serviceLookup.js'

let db = null

const own = () => (db ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY))

export const lookupOwnRecord = (query) => lookupService(own(), query)

/** Other publishers with the same name and description, see same-text.js. */
export const sameTextInOwnRecord = (url) => sameTextSoon(own(), url)
