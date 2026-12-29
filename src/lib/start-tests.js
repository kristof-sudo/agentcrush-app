/**
 * start-tests.js: what happened when we tried to start a published tool server, see runtime/start-tests/.
 *
 * It ran in a closed sandbox without internet, keys or a folder, and we asked for its list of tools. We never
 * used a tool. So "starts" doesn't mean that the tools work, and a server that first needs a key is not at fault.
 * Tests that stopped for a reason we could not see, or where our own test got in the way, are not in the file: not tested.
 */
import tests from '../data/start-tests.json' with { type: 'json' }

const byPackage = new Map(tests.map((t) => [t.package, t]))
const words = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const RESULT = {
  starts: ['Starts', (t) => `It started and listed ${t.tools_listed} tool${t.tools_listed === 1 ? '' : 's'}. We used none of them, so this doesn't show that they work.`],
  needs_settings: ['Needs a key or settings first', () => 'It installed, but first needs a key, a sign-in or settings, so we have not seen its tools.'],
  needs_arguments: ['Needs extra input to start', () => 'It installed, but needs extra input to start, such as a folder, a name or a command, so we have not seen its tools.'],
  needs_network: ['Needs the internet to start', () => 'It installed, but needs the internet to start, which our test does not allow, so we have not seen its tools.'],
  broken_command: ['Start command fails on Linux', () => 'It installed, but its start command could not run on Linux.'],
}

/** @param name an exact npm package name. Null = not tested, which says nothing about it. */
export function startTestOf(name) {
  const t = typeof name === 'string' ? byPackage.get(name.trim()) : null
  if (!t) return null
  const [in_short, say] = RESULT[t.result]
  return {
    package: t.package, version: t.version, tested_on: t.tested_on, result: t.result, tools_listed: t.tools_listed ?? null, tools: t.tools ?? [], in_short,
    summary: `On ${words(t.tested_on)} we tried to start version ${t.version} of the npm package ${t.package} in a closed sandbox. ${say(t)}`,
  }
}
