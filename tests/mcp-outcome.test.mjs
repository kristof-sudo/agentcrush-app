import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyToolResult } from '../src/lib/mcp-outcome.js'

test('classifyToolResult', () => {
  assert.equal(classifyToolResult(null), 'result_empty')
  assert.equal(classifyToolResult({ error: 'not found' }), 'tool_error')
  assert.equal(classifyToolResult({ results: [], total: 0 }), 'result_empty')
  assert.equal(classifyToolResult({ results: [{ id: 1 }], related: [] }), 'result_nonempty')
  assert.equal(classifyToolResult({ methodology: 'v3', updated: '2026-12-01' }), 'result_nonempty')
  assert.equal(classifyToolResult('text'), 'result_nonempty')
})
