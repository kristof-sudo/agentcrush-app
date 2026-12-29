/** The parts of runtime/start-tests that run nobody's code.  node tests/start-tests.mjs */
import assert from 'node:assert/strict'
import { commandOf, readMessages, reasonOf } from '../runtime/start-tests/sandbox.mjs'

assert.equal(commandOf({ name: '@a/b', bin: './x.js' }), 'b')
assert.equal(commandOf({ name: '@a/b', bin: { b: 'x', c: 'y' } }), 'b')
assert.equal(commandOf({ name: '@a/b', bin: { c: 'x', d: 'x' } }), 'c')
assert.equal(commandOf({ name: '@a/b', bin: { c: 'x', d: 'y' } }), null)
assert.equal(commandOf({ name: 'b' }), null)

const { answers, noise } = readMessages('hello\n{"jsonrpc":"2.0","id":1,"result":{}}\n{"jsonrpc":"2.0","method":"x"}\n{"jsonrpc":"2.0","id":2,"err')
assert.deepEqual(Object.keys(answers), ['1'])
assert.equal(noise, 2)

const why = (stderr, rest = {}) => reasonOf({ stderr, timedOut: false, skippedScripts: 0, ...rest })
assert.equal(why('Error: FOO_API_KEY must be set'), 'needs_settings')
assert.equal(why('getaddrinfo EAI_AGAIN api.example.com'), 'needs_network')
assert.equal(why('Usage: thing <folder>'), 'needs_arguments')
assert.equal(why("spawn /pkg/bin/tool ENOENT", { skippedScripts: 1 }), 'needs_install_script')
assert.equal(why('TypeError: x is not a function'), 'stopped')
assert.equal(why('', { timedOut: true }), 'no_answer')
console.log('start tests: all checks passed')
