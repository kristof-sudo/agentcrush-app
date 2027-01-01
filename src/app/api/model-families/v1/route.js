/**
 * GET /api/model-families/v1
 *
 * This ranking ended on 1 January 2027. The address stays and says why.
 * `ranking` is an empty list, so a program that reads it gets no old numbers.
 */

import { MODEL_FAMILY_RANKING_ENDED } from '@/lib/modelFamilyData'
import { apiOk, corsPreflight } from '@/lib/api-response'

export function OPTIONS() { return corsPreflight() }

export function GET() {
  return apiOk({ ...MODEL_FAMILY_RANKING_ENDED, ranking: [], meta: { count: 0 } }, {
    sourceUrl: 'https://agentcrush.xyz/rankings/model-families',
    endpointUrl: 'https://agentcrush.xyz/api/model-families/v1',
    lastUpdated: MODEL_FAMILY_RANKING_ENDED.ended_on,
  })
}
