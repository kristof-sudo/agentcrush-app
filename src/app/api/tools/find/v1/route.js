/**
 * GET /api/tools/find/v1?job=search the web : tools for a job that answered in our nightly check.
 *
 *   &not=https://broken.example/mcp   the tool that is being replaced
 *   &preview=1                        answer before there are enough nights, clearly marked
 *
 * FREE. How results are ordered: src/lib/tool-search.js.
 */
import { createClient } from '@/lib/supabase-client'
import { normalizeAddress } from '@/lib/agent-address'
import { apiBadRequest, apiError, apiOk, corsPreflight } from '@/lib/api-response'
import { CHECK_CHANGED } from '@/lib/serviceRecord'
import { listedReleaseReported } from '@/lib/live-check'
import { trackHit } from '@/lib/telemetry'
import { findToolsCached, MIN_NIGHTS, readJob } from '@/lib/tool-search'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const PATH = '/api/tools/find/v1'
const ENDPOINT = `https://agentcrush.xyz${PATH}`
const REST = 'One per host and publisher. A publisher with a known name is not proof that it is the original. named_in_repository means that a public code repository names this address; that is no proof that its owner runs the tool. A tool is left out when the package version in its registry entry was reported as malicious in the public OSV database; listed_release_reported is null when there was no package or we could not look it up. Nobody can pay for a place, stars and installs do not count, and this is not a ranking by quality.'
const LAST = 'then the share of nights it answered, then publishers who proved control of the domain it runs on, then the longest listed.'
const ORDER = `Words in the name first, then publishers with that name, then how much of the name the words are, then makers of whom we track an agent, then words in the description, then tools without a sign-in, ${LAST} ${REST}`
const CATEGORY_ORDER = `Makers of whom we track an agent first, then tools whose own text names the job, then tools without a sign-in, then words in the name, then how much of the name the words are, then words in the description, ${LAST} ${REST}`
const NOT_CHECKED = 'Whether it does the job well, whether its answers are correct, and whether it is safe with private data. We never ran these tools.'

export async function OPTIONS() { return corsPreflight() }

export async function GET(req) {
  const params = new URL(req.url).searchParams
  const words = readJob(params.get('job'))
  const not = params.get('not')
  const exclude = not && normalizeAddress(not)
  if (!words || (not && !exclude)) {
    trackHit(PATH, req, 'free_4xx')
    return apiBadRequest({
      message: words ? 'not must be the web address of the tool you want to replace.' : 'job must name what the tool should do, in one to five words besides fillers such as "a tool to".',
      suggest: { example_request: `${ENDPOINT}?job=web+search` },
      endpointUrl: ENDPOINT,
    })
  }
  const preview = params.get('preview') === '1'
  try {
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    // nginx sets x-real-ip itself; x-forwarded-for can start with anything the caller made up.
    const caller = req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
    const found = await findToolsCached(db, words, { exclude, releaseReported: listedReleaseReported, ...(preview && { minNights: 1 }) }, caller)
    if (!found) {
      trackHit(PATH, req, 'free_4xx')
      const res = apiError({ status: 503, code: 'busy', message: 'Too many new searches at the moment. Try again in a minute.', endpointUrl: ENDPOINT })
      res.headers.set('Retry-After', '60')
      return res
    }
    if (!found.ready) {
      trackHit(PATH, req, 'free_4xx')
      return apiError({ status: 503, code: 'not_enough_nights', message: `We only answer this once our nightly check has ${MIN_NIGHTS} complete nights, and it has ${found.nights} so far. To check a tool you already know, use /api/check/v1.`, endpointUrl: ENDPOINT })
    }
    trackHit(PATH, req, 'free_200')
    const { tools, more, broad, category } = found
    return apiOk({
      job: words.join(' '),
      ...(category && { category }),
      ...(preview && { preview: `This can rest on fewer than ${MIN_NIGHTS} nights, which proves little. See nights_checked.` }),
      summary: tools.length ? `${more ? 'The first ' : ''}${tools.length} tool${tools.length === 1 ? '' : 's'} listed for this that answered in our nightly check. Check the one you pick again with check_now before you use it.${broad ? ' Very many tools match these words and we compared only a part, so add a word.' : ''}` : 'No tool in our record matches this and answered reliably. Try other words.',
      tools, more, check_changed: CHECK_CHANGED, order: category ? CATEGORY_ORDER : ORDER, not_checked: NOT_CHECKED,
    }, { endpointUrl: ENDPOINT })
  } catch (e) {
    console.error('[tools/find/v1]', e.message)
    trackHit(PATH, req, 'error_5xx')
    return apiError({ status: 503, code: 'record_unavailable', message: 'Our record could not be read. Try again in a minute.', endpointUrl: ENDPOINT })
  }
}
