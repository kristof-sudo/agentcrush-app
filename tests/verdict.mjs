/** Rules for src/lib/verdict.js. No database.  node tests/verdict.mjs */
import assert from 'node:assert/strict'
import { decide, verdictFor } from '../src/lib/verdict.js'

const good = { tier: 'evidence_ranked', alive: true, verified: false, walletBinding: null }
const is = (change, want) => assert.equal(decide({ ...good, ...change }), want, JSON.stringify(change))

is({}, 'proceed')
is({ walletBinding: 'match' }, 'proceed')
// silence and missing evidence are caution, never reject
is({ alive: null }, 'caution')
is({ alive: undefined }, 'caution')
is({ alive: false }, 'caution')
is({ tier: 'indexed' }, 'caution')
is({ tier: null, alive: null }, 'caution')
is({ walletBinding: 'mismatch' }, 'caution')
is({ repoArchived: true }, 'caution') // even with a push in the last 30 days
is({ repoArchived: false }, 'proceed')
is({ repoArchived: null }, 'proceed')
// steady upkeep is another way to have enough evidence; it never outweighs a problem
is({ tier: 'indexed', steadyAndUsed: true }, 'proceed')
is({ tier: 'indexed', steadyAndUsed: false }, 'caution')
is({ steadyAndUsed: false }, 'proceed')
is({ tier: 'archived', steadyAndUsed: true }, 'caution')
is({ tier: 'indexed', steadyAndUsed: true, alive: false }, 'caution')
is({ seriousProblem: true }, 'caution')
is({ tier: 'indexed', steadyAndUsed: true, seriousProblem: true }, 'caution')
// malware is the one proven problem, whatever else is true
for (const tier of ['evidence_ranked', 'indexed', 'archived']) for (const alive of [true, false, null]) is({ tier, alive, malicious: true }, 'reject')
is({ malicious: false }, 'proceed')
assert.match(verdictFor({ ...good, malicious: true }).reason, /^Do not use it: .*malicious/)
assert.match(verdictFor(good).reason, /have not checked it for known security problems/)
assert.doesNotMatch(verdictFor({ ...good, seriousProblem: false }).reason, /known security problems/)
assert.ok(!verdictFor({ ...good, tier: 'indexed', steadyAndUsed: true }).reason_codes.includes('awaiting_evidence'))
// archived = our own list was tidied up, which says nothing about the project
is({ tier: 'archived' }, 'caution')
assert.match(verdictFor({ ...good, tier: 'archived' }).reason, /says nothing about the project/)
assert.ok(verdictFor({ ...good, tier: 'archived' }).reason_codes.includes('entry_not_updated'))
// a confirmed owner never changes the verdict
for (const tier of ['evidence_ranked', 'indexed', 'archived']) for (const alive of [true, false, null])
  assert.equal(decide({ tier, alive, verified: true }), decide({ tier, alive, verified: false }))

// every caution names a reason, and proceed states its limits
for (const change of [{ alive: null }, { alive: false }, { tier: 'indexed' }, { walletBinding: 'mismatch' }, { repoArchived: true }, { seriousProblem: true }, { malicious: true }]) {
  const v = verdictFor({ ...good, verified: true, ...change })
  assert.equal(v.reason_codes.length, 1)
  assert.ok(v.reason.length > 'Use caution: .'.length)
}
assert.match(verdictFor(good).reason, /not tested whether it can do the job/)
assert.match(verdictFor(good).reason, /owner has not confirmed the profile/)
console.log('verdict: all checks passed')
