/** Aborting must let go of the objects that made the error.  node --expose-gc tests/release-abort-stacks.mjs */
import assert from 'node:assert/strict'
import { releaseAbortStacks } from '../src/lib/release-abort-stacks.js'

class Visit {
  constructor() { this.controller = new AbortController() }
  end() { this.controller.abort(new Error('page finished')) }
}
async function keptAfterEnd() {
  let visit = new Visit()
  visit.end()
  const { signal } = visit.controller
  const ref = new WeakRef(visit)
  visit = null
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 10)); globalThis.gc() }
  assert.equal(signal.aborted, true)
  assert.match(signal.reason.stack, /page finished[\s\S]+Visit\.end/)
  return ref.deref() !== undefined
}

if (!(await keptAfterEnd())) console.log('Node no longer keeps them by itself: the workaround may not be needed any more')
releaseAbortStacks()
assert.equal(await keptAfterEnd(), false, 'the error still keeps the objects that made it')
const plain = new AbortController(); plain.abort(); assert.equal(plain.signal.reason.name, 'AbortError')
const text = new AbortController(); text.abort('stop'); assert.equal(text.signal.reason, 'stop')
console.log('abort stacks: ok')
