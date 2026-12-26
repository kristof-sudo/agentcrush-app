// FIXTURES ONLY — synthetic tool lists, not observations of any real server.
import test from 'node:test'
import assert from 'node:assert/strict'
import { contractOf, diffContracts } from '../runtime/lib/mcp-contract.mjs'

const tool = (name, required = ['q'], props = { q: { type: 'string' } }, desc = 'd') =>
  ({ name, description: desc, inputSchema: { type: 'object', required, properties: props } })

test('contract hash ignores tool order and key order', () => {
  const a = contractOf([tool('a'), tool('b')])
  const b = contractOf([tool('b'), { inputSchema: { properties: { q: { type: 'string' } }, required: ['q'], type: 'object' }, description: 'd', name: 'a' }])
  assert.equal(a.contract_hash, b.contract_hash)
})

test('diff: added, removed, required added, property removed/retyped => breaking', () => {
  const prev = contractOf([tool('a'), tool('b'), tool('c', ['q'], { q: { type: 'string' }, n: { type: 'integer' } })])
  const next = contractOf([tool('a', ['q', 'limit'], { q: { type: 'string' }, limit: { type: 'integer' } }), tool('c', ['q'], { q: { type: 'number' } }), tool('d')])
  const d = diffContracts(prev, next)
  assert.deepEqual(d.added, ['d'])
  assert.deepEqual(d.removed, ['b'])
  const a = d.changed.find((c) => c.name === 'a')
  assert.deepEqual(a.input_required_added, ['limit'])
  const c = d.changed.find((x) => x.name === 'c')
  assert.deepEqual(c.input_properties_removed, ['n'])
  assert.deepEqual(c.input_properties_changed, ['q'])
  assert.equal(d.breaking, true)
})

test('diff: description-only change is not breaking', () => {
  const d = diffContracts(contractOf([tool('a')]), contractOf([tool('a', ['q'], { q: { type: 'string' } }, 'new words')]))
  assert.equal(d.breaking, false)
  assert.equal(d.changed[0].description_changed, true)
})
