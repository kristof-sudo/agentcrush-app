/**
 * sandbox.mjs: does a published MCP server start, and does it list its tools?
 *
 * Strangers' code runs here, so never use this on a server that holds data or keys. Two steps:
 *   1. Download, with a network and without running anything from the package (npm --ignore-scripts).
 *   2. Start, inside bubblewrap: no network, no environment variables, an empty home folder, a user without rights,
 *      only the system folders and the package itself visible, limits on memory, processes and time.
 * We send the standard hello and ask for the list of tools. We never call a tool.
 */
import { spawn } from 'node:child_process'
import { mkdtemp, rm, readFile, mkdir, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const START_MS = 25_000
const INSTALL_MS = 150_000
const MAX_OUTPUT = 4_000_000
const NOBODY = 65534
const NODE_DIR = dirname(dirname(process.execPath))
const PROTOCOL = '2025-06-18'

function run(cmd, args, { cwd, env, ms }) {
  return new Promise((resolve) => {
    let err = ''
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'ignore', 'pipe'], detached: true })
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL') } catch {} }, ms)
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000) })
    child.on('error', (e) => { err += e.message })
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, err }) })
  })
}

/** npx picks the only command, or the one named like the package. */
export function commandOf(pkg) {
  const base = pkg.name.split('/').pop()
  const bins = typeof pkg.bin === 'string' ? { [base]: pkg.bin } : pkg.bin || {}
  const names = Object.keys(bins)
  // npm drops the scope of a command that is named like the whole package.
  if (bins[pkg.name]) return base
  if (names.length === 0) return null
  return bins[base] ? base : new Set(Object.values(bins)).size === 1 ? names[0] : null
}

/** Reads one JSON message per line and keeps the answers by id. Other lines are noise some servers print by mistake. */
export function readMessages(buffer) {
  const answers = {}
  let noise = 0
  for (const line of buffer.split('\n')) {
    if (!line.trim()) continue
    try {
      const m = JSON.parse(line)
      if (m && m.jsonrpc === '2.0' && m.id !== undefined && (m.result || m.error)) answers[m.id] = m
    } catch { noise++ }
  }
  return { answers, noise }
}

/** Why it didn't get to the list. Only the first two say something about the tool; the rest is about our test. */
export function reasonOf({ stderr, timedOut, skippedScripts }) {
  const s = stderr.toLowerCase()
  if (/enotfound|eai_again|econnrefused|enetunreach|fetch failed|getaddrinfo|network is unreachable/.test(s)) return 'needs_network'
  if (/api[ _-]?key|access[ _-]?token|auth[ _-]?token|_token|_key\b|_secret|_url\b|credential|environment variable|env var|not logged in|connection string|is required|must be set|missing required/.test(s)) return 'needs_settings'
  if (/^\s*usage:|unknown command|missing argument|specify (a|the)|subcommand/m.test(s)) return 'needs_arguments'
  if (/could not locate the bindings|\.node'|prebuil|postinstall|native binding|platform package|binary not found|optional dependenc/.test(s) || (skippedScripts && /enoent|cannot find/.test(s))) return 'needs_install_script'
  if (/syntax error: |use strict: not found/.test(s)) return 'broken_command'
  if (/not authenticated|login' first/.test(s)) return 'needs_settings'
  if (/listening on (port|https?:)|server_listening/.test(s)) return 'serves_a_web_address'
  if (/unsupported engine|requires node|node\.?js version/.test(s)) return 'needs_other_node'
  return timedOut ? 'no_answer' : 'stopped'
}

function start(dir, command) {
  const args = [
    '--unshare-all', '--die-with-parent', '--new-session', '--clearenv', '--cap-drop', 'ALL', '--uid', String(NOBODY), '--gid', String(NOBODY),
    '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
    '--ro-bind', NODE_DIR, '/node', '--bind', dir, '/pkg', '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--dir', '/tmp/home',
    '--setenv', 'HOME', '/tmp/home', '--setenv', 'PATH', '/node/bin:/usr/bin', '--setenv', 'NODE_OPTIONS', '--max-old-space-size=700', '--chdir', '/tmp/home',
    '/pkg/node_modules/.bin/' + command,
  ]
  return new Promise((resolve) => {
    const t0 = Date.now()
    let out = '', err = '', done = false, timedOut = false
    const child = spawn('setpriv', [`--reuid=${NOBODY}`, `--regid=${NOBODY}`, '--clear-groups', '--no-new-privs', 'prlimit', '--nproc=2000', '--fsize=200000000', '--core=0', '--', 'bwrap', ...args], { env: { PATH: '/usr/bin:/bin' }, stdio: ['pipe', 'pipe', 'pipe'] })
    const send = (m) => { try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n') } catch {} }
    const finish = (code = null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      resolve({ out, err, code, timedOut, ms: Date.now() - t0 })
    }
    const timer = setTimeout(() => { timedOut = true; finish() }, START_MS)
    let greeted = false
    child.stdin.on('error', () => {})
    child.stdout.on('data', (d) => {
      out += d
      if (out.length > MAX_OUTPUT) return finish()
      const { answers } = readMessages(out)
      if (answers[1]?.error || answers[2]) return finish()
      if (answers[1]?.result && !greeted) {
        greeted = true
        send({ method: 'notifications/initialized' })
        send({ id: 2, method: 'tools/list', params: {} })
      }
    })
    child.stderr.on('data', (d) => { err = (err + d).slice(0, 20_000) })
    child.on('error', (e) => { err += e.message; finish() })
    child.on('close', (code) => finish(code))
    send({ id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'agentcrush-test', version: '1' } } })
  })
}

export async function testPackage(name, version) {
  const dir = await mkdtemp(join(tmpdir(), 'start-test-'))
  const home = await mkdtemp(join(tmpdir(), 'start-home-'))
  const row = { name, version, tested_at: new Date().toISOString() }
  try {
    const proxy = Object.fromEntries(['HTTPS_PROXY', 'https_proxy', 'NODE_EXTRA_CA_CERTS'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
    const t0 = Date.now()
    const got = await run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', '--loglevel=error', '--registry=https://registry.npmjs.org/', '--prefix', dir, `${name}@${version}`],
      { cwd: dir, env: { ...proxy, PATH: process.env.PATH, HOME: home }, ms: INSTALL_MS })
    row.install_ms = Date.now() - t0
    if (got.code !== 0) return { ...row, installs: got.signal ? null : false, result: got.signal ? 'install_too_slow' : 'install_failed', note: got.err.slice(-500) }
    row.installs = true
    const pkg = JSON.parse(await readFile(join(dir, 'node_modules', name, 'package.json'), 'utf8'))
    row.skipped_scripts = ['preinstall', 'install', 'postinstall'].filter((s) => pkg.scripts?.[s])
    const command = commandOf(pkg)
    if (!command) return { ...row, starts: null, result: 'no_single_command' }
    await mkdir(home, { recursive: true })
    // The package belongs to the same powerless user, because many servers write next to their own code.
    await run('chown', ['-R', `${NOBODY}:${NOBODY}`, dir], { env: { PATH: '/usr/bin:/bin' }, ms: 60_000 })
    await chmod(dir, 0o755)
    const s = await start(dir, command)
    const { answers, noise } = readMessages(s.out)
    Object.assign(row, { start_ms: s.ms, exit_code: s.code, noise_lines: noise, note: s.err.slice(0, 700), printed: s.out.slice(0, 700) })
    if (!answers[1]?.result) return { ...row, starts: false, result: reasonOf({ stderr: s.err + '\n' + s.out.slice(0, 3000), timedOut: s.timedOut, skippedScripts: row.skipped_scripts.length }) }
    const tools = answers[2]?.result?.tools
    return { ...row, starts: true, server: answers[1].result.serverInfo?.name ?? null, server_version: answers[1].result.serverInfo?.version ?? null,
      tools: Array.isArray(tools) ? tools.length : null, tool_names: Array.isArray(tools) ? tools.map((t) => String(t?.name).slice(0, 80)).slice(0, 300) : null,
      result: Array.isArray(tools) ? 'starts_and_lists_tools' : 'starts_only' }
  } catch (e) {
    return { ...row, result: 'our_error', note: String(e.message).slice(0, 300) }
  } finally {
    await Promise.all([dir, home].map((d) => rm(d, { recursive: true, force: true })))
  }
}
