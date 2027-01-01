/** Every agent gets the same turn in the measuring jobs.  node tests/measure-order.mjs */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { allRows, longestWaiting, weeklyPart } from '../runtime/scanner/signals/agents-due.mjs'
import { currentAddress, mostLinkedRepository, pypiName, repositoryOf, unlistedRepository } from '../runtime/scanner/signals/repository-links.mjs'

const agent = (id, github_full_name = `o/${id}`) => ({ id, github_full_name })
const reading = (agent_id, observed_at, github_full_name = `o/${agent_id}`) => ({ agent_id, observed_at, github_full_name })
const ids = (list) => list.map((a) => a.id)

// never read first, then the oldest reading; a reading of another repository counts as none
const agents = [agent('a'), agent('b'), agent('c'), agent('d', 'New/Name')]
const readings = [reading('a', '2026-12-20'), reading('b', '2026-12-01'), reading('d', '2026-12-26', 'old/name')]
assert.deepEqual(ids(longestWaiting(agents, readings, 4)), ['c', 'd', 'b', 'a'])
assert.deepEqual(ids(longestWaiting(agents, [...readings, reading('d', '2026-12-27', 'new/name')], 9)), ['c', 'b', 'a', 'd'])
assert.equal(longestWaiting(agents, readings, 2).length, 2)

// the weekly parts together hold every agent once
const many = Array.from({ length: 1212 }, (_, i) => agent(String(i)))
const weeks = [0, 7, 14, 21].map((d) => weeklyPart(many, 310, new Date(Date.UTC(2027, 0, 3 + d, 4))))
assert.ok(weeks.every((w) => w.length <= 310))
assert.equal(new Set(weeks.flat().map((a) => a.id)).size, 1212)
assert.equal(weeks.flat().length, 1212)

// more than one page of rows
const page = async (from, to) => ({ data: many.slice(from, to + 1) })
assert.equal((await allRows(page)).length, 1212)
await assert.rejects(allRows(async () => ({ error: new Error('no') })))

// a package belongs to the repository its description links to most
assert.equal(mostLinkedRepository('https://github.com/Lang/Roid.git and https://github.com/lang/roid/issues, https://github.com/x/y.'), 'lang/roid')
assert.equal(mostLinkedRepository('https://github.com/a/b https://github.com/c/d'), null)
assert.equal(mostLinkedRepository(null), null)

assert.equal(pypiName('Crew_AI'), 'crew-ai')
assert.equal(pypiName('crewAI'), 'crewai')

// a registry page that still shows the name from before a rename belongs to the same repository
assert.equal(repositoryOf('git+https://github.com/Old/Name.git'), 'old/name')
assert.equal(repositoryOf('git@github.com:Old/Name.git'), 'old/name')
assert.equal(repositoryOf('https://notgithub.com/a/b'), null)
const ask = async (name) => ({ 'old/name': 'New/Name', 'fork/name': 'fork/name' })[name] ?? null
assert.equal(await currentAddress('https://github.com/Old/Name/issues', 'New/Name', ask), 'https://github.com/New/Name')
assert.equal(await currentAddress('https://github.com/fork/name', 'New/Name', ask), 'https://github.com/fork/name')
assert.equal(await currentAddress('https://example.com', 'New/Name', ask), 'https://example.com')
assert.equal(await currentAddress(null, 'New/Name', ask), null)

// a project we list under its new name, or list twice, isn't added again under its old name
const listed = new Set(['new/name'])
assert.equal(await unlistedRepository('Old/Name', listed, ask), null)
assert.equal(await unlistedRepository('New/Name', listed, () => assert.fail('no need to ask')), null)
assert.equal(await unlistedRepository('gone/name', listed, ask), null)
assert.equal(await unlistedRepository('fork/name', listed, ask), 'fork/name')
await assert.rejects(unlistedRepository('a/b', listed, async () => { throw new Error('GitHub 403') }))

// no job names an agent or a package it treats differently
const dir = new URL('../runtime/scanner/signals/', import.meta.url)
for (const file of readdirSync(dir)) {
  assert.doesNotMatch(readFileSync(new URL(file, dir), 'utf8'), /MANUAL_VERIFIED|_FALLBACKS|KNOWN_REPO/, `${file} has a hand-picked list`)
}

console.log('measure order: ok')
