/** Rules for src/lib/agent-relevance.js. No database.  node tests/agent-relevance.mjs */
import assert from 'node:assert/strict'
import { relevance, searchGroups } from '../src/lib/agent-relevance.js'

const order = (q, agents) => agents.map((a) => ({ n: a.handle, fit: relevance(a, searchGroups(q)) })).filter((a) => a.fit).sort((a, b) => b.fit - a.fit).map((a) => a.n)
const video = { handle: 'montage', tagline: "World's first agentic video production system. 12 pipelines, 52 tools. Turn your AI coding assistant into a studio." }
const pi = { handle: 'pi', tagline: 'AI Coding agent for the terminal' }
const hands = { handle: 'hands', tagline: 'Open source AI software development agent' }
const helper = { handle: 'helper', tagline: 'Issue lists for your coding agent' }

const coding = order('coding', [video, helper, pi, hands])
assert.deepEqual(coding.slice(0, 2).sort(), ['hands', 'pi'], 'coding agents come before things that mention coding')
assert.equal(coding.at(-1), 'montage')
assert.deepEqual(order('an AI agent for coding', [video, pi]), ['pi', 'montage'], 'filler words change nothing')
// every word must fit, in any order
assert.deepEqual(order('web scraping', [{ handle: 'a', tagline: 'Scraper for the web' }, { handle: 'b', tagline: 'Web browser' }]), ['a'])
assert.deepEqual(order('art', [{ handle: 'x', tagline: 'Start here' }]), [])
// nothing but filler is searched as it is, and signs can't break the query
assert.deepEqual(searchGroups('agent'), [['agent']])
assert.deepEqual(searchGroups('  %,() '), [])
assert.ok(searchGroups('c++ [x').length)
assert.equal(relevance({ handle: 'q', tagline: 'c++ helper' }, searchGroups('c++')) > 0, true)
console.log('agent relevance: all checks passed')
