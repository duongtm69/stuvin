import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { parseEnv, stripVTControlCharacters } from 'node:util'
import { setTimeout as pause } from 'node:timers/promises'
import { clearTimeout as clearTimer, setTimeout as setTimer } from 'node:timers'
import { performance } from 'node:perf_hooks'

export const TASKS_SPEC = 'e2e/e2e-dashboard-tasks-modal.spec.ts'
const roles = { DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' }
const sha = /^[a-f0-9]{64}$/
const databaseName = /^stuvin_web_gate_[a-z0-9_]+$/
const proofKinds = ['STUVIN_BANK_APPLICATION_PRODUCTION_BUILD_V1', 'STUVIN_PAYMENT_PLAN_PRODUCTION_BUILD_V1']
const tasksProcesses = new WeakMap()

/** Only process groups spawned by this Tasks runner may be drained below. */
export function spawnTasksProcess(command, args, options) {
  const child = spawn(command, args, { ...options, detached: true, shell: false })
  tasksProcesses.set(child, child.pid)
  return child
}

export async function drainTasksProcess(child, {
  termGraceMs = 10000, killGraceMs = 5000, pollMs = 25, signal = process.kill.bind(process),
} = {}) {
  assert.ok(tasksProcesses.has(child), 'Refusing to signal a process not spawned by the Tasks runner')
  for (const budget of [termGraceMs, killGraceMs, pollMs]) assert.ok(Number.isInteger(budget) && budget > 0 && budget <= 60000, 'Invalid Tasks process drain budget')
  // A failed spawn has no PID and never created a process group.
  const pid = tasksProcesses.get(child)
  if (pid === undefined) return { groupAbsent: true, escalated: false }
  const group = -pid
  function inspect() {
    try { signal(group, 0); return true } catch (error) {
      if (error.code === 'ESRCH') return false
      throw new Error('Cannot verify ownership-group absence; preserve Tasks resources', { cause: error })
    }
  }
  function send(kind) {
    try { signal(group, kind) } catch (error) { if (error.code !== 'ESRCH') throw error }
  }
  async function absentWithin(milliseconds) {
    const deadline = Date.now() + milliseconds
    while (inspect()) {
      if (Date.now() >= deadline) return false
      await pause(Math.min(pollMs, Math.max(1, deadline - Date.now())))
    }
    return true
  }
  // A dead group leader can still have live browser descendants. Its exitCode
  // and completion promise are deliberately not evidence that the group drained.
  if (!inspect()) return { groupAbsent: true, escalated: false }
  send('SIGTERM')
  if (await absentWithin(termGraceMs)) return { groupAbsent: true, escalated: false }
  send('SIGKILL')
  assert.ok(await absentWithin(killGraceMs), 'Owned Tasks process group remains after SIGKILL; preserve database and private work directory')
  return { groupAbsent: true, escalated: true }
}

export async function drainTasksProcesses(children, options) {
  const results = await Promise.allSettled(children.filter(Boolean).map(child => drainTasksProcess(child, options)))
  assert.ok(results.every(result => result.status === 'fulfilled'), 'Owned Tasks test/server failed to drain; preserve database and private work directory')
  return results.map(result => result.value)
}

/** Observe backend disappearance; never terminate a PostgreSQL backend. */
export async function observeTasksSessionDrain(readSessions, {
  timeoutMs = 5000, pollMs = 50, onObservation = () => {},
} = {}) {
  assert.ok(typeof readSessions === 'function' && typeof onObservation === 'function')
  for (const budget of [timeoutMs, pollMs]) assert.ok(Number.isInteger(budget) && budget > 0 && budget <= 60000, 'Invalid Tasks session observation budget')
  const started = performance.now(), observations = []
  const elapsed = () => Math.round(performance.now() - started)
  function record(value) {
    const observation = { elapsedMs: elapsed(), ...value }
    observations.push(observation); onObservation(observation)
  }
  function failure(code, message) {
    return Object.assign(new Error(message), { code, observations })
  }
  while (true) {
    const remaining = Math.ceil(timeoutMs - (performance.now() - started))
    if (remaining <= 0) throw failure('TASKS_SESSION_DRAIN_TIMEOUT', 'Owned clone sessions did not drain within the observation budget')
    let rows, timer, queryTimedOut = false
    try {
      rows = await Promise.race([
        Promise.resolve().then(() => readSessions(remaining)),
        new Promise((_, reject) => { timer = setTimer(() => { queryTimedOut = true; reject(new Error('Session observation deadline reached')) }, remaining) }),
      ])
      assert.ok(Array.isArray(rows) && rows.every(row => Number.isSafeInteger(row.pid) && row.pid > 0), 'Invalid session observation')
      assert.equal(new Set(rows.map(row => row.pid)).size, rows.length, 'Duplicate session observation')
    } catch {
      record({ status: 'unverifiable', count: null, pids: [] })
      throw failure(queryTimedOut ? 'TASKS_SESSION_QUERY_TIMEOUT' : 'TASKS_SESSION_OBSERVATION_FAILED', 'Cannot verify owned clone session disappearance; preserve Tasks resources')
    } finally { clearTimer(timer) }
    record({ status: 'observed', count: rows.length, pids: rows.map(row => row.pid).sort((left, right) => left - right) })
    if (rows.length === 0 && performance.now() - started <= timeoutMs) return { verifiedEmpty: true, budgetMs: timeoutMs, elapsedMs: elapsed(), observations }
    const wait = timeoutMs - (performance.now() - started)
    if (wait <= 0) throw failure('TASKS_SESSION_DRAIN_TIMEOUT', 'Owned clone sessions did not drain within the observation budget')
    await pause(Math.min(pollMs, wait))
  }
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
function exactKeys(value, keys, label) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), label)
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), label)
}
function boundedString(value, maximum = 1024) {
  assert.ok(typeof value === 'string' && value.length > 0 && value.length <= maximum && ![...value].some(character => character.charCodeAt(0) < 32), 'Invalid bounded configuration string')
}
export function assertNodeVersion(version) {
  const match = /^v22\.(\d+)\.\d+$/.exec(version)
  assert.ok(match && Number(match[1]) >= 12, 'Use the qualified Node.js 22 LTS runtime, version 22.12 or later')
}

export function readPrivateJson(file, maximum = 32768) {
  const before = lstatSync(file)
  assert.ok(before.isFile() && !before.isSymbolicLink() && before.size <= maximum && (before.mode & 0o777) === 0o600
    && (!process.getuid || before.uid === process.getuid()), 'Configuration must be an owned 0600 regular file within its size limit')
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const opened = fstatSync(descriptor)
    assert.ok(opened.isFile() && opened.dev === before.dev && opened.ino === before.ino && opened.size <= maximum
      && (opened.mode & 0o777) === 0o600 && (!process.getuid || opened.uid === process.getuid()), 'Configuration changed while opening')
    const bytes = readFileSync(descriptor)
    assert.ok(bytes.length <= maximum, 'Configuration exceeded its size limit')
    try { return JSON.parse(bytes.toString('utf8')) } catch { throw new Error('Invalid gate JSON configuration') }
  } finally { closeSync(descriptor) }
}

export function validateConfig(value, root) {
  exactKeys(value, ['kind', 'database', 'template', 'build', 'redis', 'evidenceDirectory'], 'Invalid Tasks gate configuration shape')
  assert.equal(value.kind, 'STUVIN_TASKS_BROWSER_GATE_V1')
  assert.match(value.database, /^stuvin_web_gate_tasks_[a-z0-9_]+$/)
  assert.ok(value.database.length <= 63, 'Target database identifier exceeds PostgreSQL limit')
  exactKeys(value.template, ['database', 'ownership'], 'Explicit template identity required')
  assert.match(value.template.database, databaseName)
  assert.ok(value.template.database.length <= 63 && value.template.database !== value.database, 'Template and target must be distinct isolated databases')
  boundedString(value.template.ownership, 200)
  assert.match(value.template.ownership, /^STUVIN isolated /)
  exactKeys(value.build, ['proofPath', 'kind', 'tag', 'sha256'], 'Explicit build proof required')
  boundedString(value.build.proofPath)
  assert.ok(proofKinds.includes(value.build.kind), 'Unsupported build-proof schema')
  assert.match(value.build.tag, /^[a-z0-9][a-z0-9-]{0,150}$/)
  assert.match(value.build.sha256, sha)
  exactKeys(value.redis, ['binary', 'sha256'], 'Explicit pinned Redis executable required')
  assert.ok(isAbsolute(value.redis.binary), 'Redis executable must be an absolute path')
  assert.match(value.redis.sha256, sha)
  assert.match(value.evidenceDirectory, /^scratch\/tasks-browser-gate\/[a-z0-9][a-z0-9-]{0,100}$/)
  return { ...value, root: realpathSync(root), evidenceDirectory: resolve(root, value.evidenceDirectory) }
}

export function prepareDatabaseEnvironment(environment, database) {
  assert.match(database, /^stuvin_web_gate_tasks_[a-z0-9_]+$/)
  const maintenance = {}, clone = {}, wrappers = {}
  let host
  for (const [key, role] of Object.entries(roles)) {
    let url
    try { url = new URL(environment[key]) } catch { throw new Error('Missing or invalid PostgreSQL role URL') }
    assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\d+$/.test(url.port) && Number(url.port) >= 1 && Number(url.port) <= 65535
      && decodeURIComponent(url.username) === role && ['/postgres', '/stuvin_dev'].includes(url.pathname), 'Unexpected PostgreSQL role endpoint; an explicit database port is required')
    assert.ok(!url.hash && [...url.searchParams.keys()].every(key => ['schema', 'connection_limit', 'pool_timeout', 'connect_timeout'].includes(key)), 'Unsupported PostgreSQL connection options')
    host ??= url.host
    assert.equal(url.host, host, 'All PostgreSQL roles must use one local endpoint')
    url.pathname = '/postgres'; maintenance[key] = url.toString()
    url.pathname = '/' + database; clone[key] = url.toString()
    // Existing wrappers require this sentinel, and rewrite it before importing a client.
    // No client constructed by this runner receives the source-database path.
    url.pathname = '/stuvin_dev'; wrappers[key] = url.toString()
  }
  return { host, maintenance, clone, wrappers }
}

export function safeSourcePath(root, name) {
  root = realpathSync(root)
  assert.ok(typeof name === 'string' && !isAbsolute(name) && !name.includes('\\') && !name.split('/').some(part => ['', '.', '..'].includes(part))
    && !name.split('/').some(part => /^\.env(?:\.|$)/.test(part)), 'Unsafe runtime proof path')
  const file = realpathSync(resolve(root, name))
  const inside = relative(root, file)
  assert.ok(inside && !inside.startsWith('..' + sep) && !isAbsolute(inside), 'Runtime proof path escaped the repository')
  return file
}

export function verifyBuildProof(root, expected) {
  const proofFile = isAbsolute(expected.proofPath) ? expected.proofPath : resolve(root, expected.proofPath)
  const bytes = readFileSync(proofFile)
  assert.equal(sha256(bytes), expected.sha256, 'Pinned build proof changed')
  const proof = JSON.parse(bytes.toString('utf8'))
  exactKeys(proof, ['kind', 'tag', 'buildIdHash', 'runtimeSource'], 'Unsupported production build-proof shape')
  assert.equal(proof.kind, expected.kind); assert.equal(proof.tag, expected.tag); assert.match(proof.buildIdHash, sha)
  assert.ok(proof.runtimeSource && typeof proof.runtimeSource === 'object' && !Array.isArray(proof.runtimeSource), 'Missing runtime source proof')
  for (const required of ['pnpm-lock.yaml', 'apps/web/package.json', 'apps/web/next.config.js', 'apps/web/app/api/tasks/route.ts',
    'apps/web/components/dashboard/dashboard-overview-client.tsx', 'packages/auth/src/auth.ts', 'packages/db/prisma/schema.prisma']) {
    assert.ok(Object.hasOwn(proof.runtimeSource, required), 'Incomplete Tasks production runtime proof')
  }
  for (const [name, hash] of Object.entries(proof.runtimeSource)) {
    assert.match(hash, sha)
    assert.equal(sha256(readFileSync(safeSourcePath(root, name))), hash, 'Production runtime source changed')
  }
  const rootBuildId = readFileSync(resolve(root, 'apps/web/.next/BUILD_ID'))
  assert.equal(sha256(rootBuildId), proof.buildIdHash, 'Production BUILD_ID changed')
  assert.deepEqual(readFileSync(resolve(root, 'apps/web/.next/standalone/apps/web/.next/BUILD_ID')), rootBuildId, 'Standalone BUILD_ID differs')
  const migrations = Object.fromEntries(Object.entries(proof.runtimeSource).filter(([name]) => /^packages\/db\/prisma\/migrations\/[a-zA-Z0-9_-]+\/migration\.sql$/.test(name))
    .map(([name, hash]) => [name.split('/')[4], hash]))
  const names = readdirSync(resolve(root, 'packages/db/prisma/migrations'), { withFileTypes: true }).filter(entry => entry.isDirectory() && /^\d/.test(entry.name)).map(entry => entry.name).sort()
  assert.ok(names.length > 0, 'Missing migration source proof')
  assert.deepEqual(Object.keys(migrations).sort(), names, 'Migration manifest does not cover the current schema')
  return { proof, migrations }
}

export function assertMigrationRows(rows, expected) {
  assert.deepEqual(rows.map(row => row.migration_name).sort(), Object.keys(expected).sort(), 'Database migration set differs from the proven artifact')
  for (const row of rows) {
    assert.ok(row.finished_at && !row.rolled_back_at, 'Database contains unfinished or rolled-back migration metadata')
    assert.equal(row.checksum, expected[row.migration_name], 'Database migration checksum differs')
  }
}

export function createAttestation(config, runId, port, databaseHost, now = Date.now()) {
  assert.match(runId, /^[a-f0-9]{32}$/); assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535)
  return {
    kind: 'STUVIN_ISOLATED_TASKS_BROWSER_V1', runId, database: config.database, databaseHost,
    databaseOwnership: `STUVIN isolated Tasks browser ${runId}`, origin: `http://localhost:${port}`, port,
    expiresAt: new Date(now + 3600000).toISOString(), exclusiveDatabase: true, exclusiveServer: true,
    authRateLimitBaselineCount: 0, ownerStopsServerBeforeCleanup: true, ownerCleansAuthRateLimits: true, ownerVerifiesAllTableHashes: true,
  }
}

export function assertOwnedRateRows(rows, baseline) {
  assert.equal(baseline.auth_rate_limits?.count, 0, 'Global authentication baseline must be empty')
  assert.ok(rows.length <= 8, 'Unexpected authentication bucket count; preserve evidence')
  const ids = new Set(), keys = new Set()
  for (const row of rows) {
    const parts = typeof row.key === 'string' ? row.key.split('|') : []
    assert.ok(parts.length === 2 && ['/get-session', '/sign-in/email'].includes(parts[1])
      && ['no-trusted-ip', '127.0.0.1', '::1', '0000:0000:0000:0000:0000:0000:0000:0000'].includes(parts[0]), 'Unexpected authentication bucket; preserve evidence')
    assert.ok(typeof row.id === 'string' && row.id && /^[a-f0-9]{32}$/.test(row.hash) && !ids.has(row.id) && !keys.has(row.key), 'Invalid authentication CAS evidence')
    ids.add(row.id); keys.add(row.key)
  }
}

export function tasksAcceptancePassed(output, exitCode) {
  const text = stripVTControlCharacters(output)
  return exitCode === 0 && (text.match(/^\s*1 passed(?:\s+\([^\r\n]*\))?\s*$/gm) ?? []).length === 1
    && !/\b[1-9]\d* (?:skipped|failed|flaky|interrupted|did not run)\b/.test(text)
    && !/\bNo tests found\b/.test(text)
}

export function processPlan(root, database, port, evidenceDirectory) {
  assert.match(database, /^stuvin_web_gate_tasks_[a-z0-9_]+$/); assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535)
  assert.ok(typeof evidenceDirectory === 'string' && resolve(evidenceDirectory).startsWith(resolve(root, 'scratch/tasks-browser-gate') + sep), 'Private artifact directory required')
  return {
    server: [resolve(root, 'scripts/run-web-server-isolated.mjs'), database, String(port), 'production'],
    tests: [resolve(root, 'scripts/run-web-e2e-isolated.mjs'), database, String(port), TASKS_SPEC, '--output=' + resolve(evidenceDirectory, 'playwright-artifacts')],
  }
}

export function isolatedChildEnvironment(root, environment) {
  const result = { ...environment }
  const provider = /^(MARKETING_RESEND_|RESEND_|BREVO_|R2_|STRIPE_|TWILIO_|TELNYX_|ZALO_|SEPAY_|VNPAY_|POLAR_|PAYPAL_|FIREBASE_|FCM_|GEMINI_|OPENAI_)/
  const keys = new Set(Object.keys(result))
  for (const file of ['.env', '.env.local', 'apps/admin/.env', 'apps/web/.env.local', 'services/worker/.env', 'packages/auth/.env']) {
    const path = resolve(root, file)
    if (existsSync(path)) for (const key of Object.keys(parseEnv(readFileSync(path, 'utf8')))) keys.add(key)
  }
  for (const key of keys) if (provider.test(key)) result[key] = ''
  // The fixed wrappers install their own network preload; inherited execution
  // hooks or integration profiles must not alter this gate's process behavior.
  result.NODE_OPTIONS = ''; result.NODE_PATH = ''
  for (const key of Object.keys(result)) if (key.startsWith('STUVIN_TEST_') || key.startsWith('STUVIN_PAYMENT_PLAN_')) delete result[key]
  result.STUVIN_NOTIFICATION_INTEGRATION = 'false'
  return result
}

export function executableProof(binary, expectedHash) {
  const stat = lstatSync(binary)
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && (stat.mode & 0o111), 'Redis binary must be an executable regular file')
  assert.equal(sha256(readFileSync(binary)), expectedHash, 'Pinned Redis executable changed')
  return realpathSync(binary)
}

export function evidenceParent(config) {
  const parent = dirname(config.evidenceDirectory)
  assert.equal(resolve(parent), resolve(config.root, 'scratch/tasks-browser-gate'))
  return parent
}
