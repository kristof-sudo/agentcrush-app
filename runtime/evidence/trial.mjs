#!/usr/bin/env node
/**
 * Reads the sources for a list of projects and writes the answers to a file. Touches no database.
 *   GITHUB_TOKEN=… node runtime/evidence/trial.mjs list.json out.json
 * list.json: [{ "handle": "crewai", "repo": "crewAIInc/crewAI", "packages": [{ "registry": "pypi", "name": "crewai" }] }]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { collect } from './sources.mjs'

const [list, outFile] = process.argv.slice(2)
if (!list || !outFile) { console.error('Usage: trial.mjs list.json out.json'); process.exit(1) }
const token = process.env.GITHUB_TOKEN
const targets = JSON.parse(readFileSync(list, 'utf8'))
const out = []
const started = Date.now()
for (const t of targets) {
  const at = Date.now()
  out.push({ ...t, read_at: new Date().toISOString(), ...(await collect(t, token)), ms: Date.now() - at })
  if (out.length % 10 === 0) { writeFileSync(outFile, JSON.stringify(out, null, 1)); console.log(`${out.length}/${targets.length}, ${Math.round((Date.now() - started) / 1000)} s`) }
}
writeFileSync(outFile, JSON.stringify(out, null, 1))
console.log(`done: ${out.length} projects, ${out.filter((o) => o.errors.length).length} with an error, ${Math.round((Date.now() - started) / 1000)} s`)
