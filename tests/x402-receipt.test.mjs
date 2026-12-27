import test from 'node:test'
import assert from 'node:assert/strict'
import { receiptLine } from '../src/lib/x402Receipt.js'

const answer = (value) => new Response('{}', { headers: value === undefined ? {} : { 'PAYMENT-RESPONSE': value } })
const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64')
const parse = (line) => JSON.parse(line.replace('[x402] paid ', ''))

test('a paid answer leaves its transaction in the log', () => {
  const receipt = { success: true, payer: '0xabc', transaction: '0xdef', network: 'eip155:8453', other: 'x' }
  assert.deepEqual(parse(receiptLine('/api/agent/crewai/deep-check', answer(encode(receipt)))), {
    path: '/api/agent/crewai/deep-check', success: true, transaction: '0xdef', payer: '0xabc', network: 'eip155:8453',
  })
})

test('a missing, broken or empty receipt is logged as missing and never throws', () => {
  for (const value of [undefined, 'not base64 json', encode(null), encode({ transaction: '' }), encode({ transaction: 5 })]) {
    const line = parse(receiptLine('/x', answer(value)))
    assert.equal(line.transaction, null)
    assert.equal(line.success, null)
  }
})
