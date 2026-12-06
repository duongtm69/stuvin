import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, test } from 'node:test'
import { clearTimeout, setTimeout } from 'node:timers'
import {
  assertMigrationRows, assertNodeVersion, assertOwnedRateRows, createAttestation, drainTasksProcess, drainTasksProcesses, executableProof, isolatedChildEnvironment,
  prepareDatabaseEnvironment, processPlan, readPrivateJson, safeSourcePath, sha256, tasksAcceptancePassed, validateConfig, verifyBuildProof,
  spawnTasksProcess,
  observeTasksSessionDrain,
} from '../lib/tasks-browser-gate.mjs'

const temporary = []
afterEach(() => { for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true }) })
function directory() { const path = realpathSync(mkdtempSync(join(tmpdir(), 'STUVIN-tasks-gate-unit-'))); temporary.push(path); return path }
function write(root, name, bytes, mode = 0o600) { const path = join(root, name); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes, { mode }); return path }
const config = () => ({
  kind: 'STUVIN_TASKS_BROWSER_GATE_V1', database: 'stuvin_web_gate_tasks_unit',
  template: { database: 'stuvin_web_gate_template_unit', ownership: 'STUVIN isolated unit template' },
  build: { proofPath: 'apps/web/.next/proof.json', kind: 'STUVIN_BANK_APPLICATION_PRODUCTION_BUILD_V1', tag: 'unit-artifact', sha256: 'a'.repeat(64) },
  redis: { binary: '/private/tmp/unit-redis', sha256: 'b'.repeat(64) }, evidenceDirectory: 'scratch/tasks-browser-gate/unit',
})
const environment = () => Object.fromEntries(Object.entries({ DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' })
  .map(([key, role]) => [key, `postgresql://${role}:unit-secret@localhost:5434/stuvin_dev`]))
function artifact() {
  const root = directory(), value = config()
  const files = ['pnpm-lock.yaml', 'apps/web/package.json', 'apps/web/next.config.js', 'apps/web/app/api/tasks/route.ts',
    'apps/web/components/dashboard/dashboard-overview-client.tsx', 'packages/auth/src/auth.ts', 'packages/db/prisma/schema.prisma',
    'packages/db/prisma/migrations/100_foundation/migration.sql', 'packages/db/prisma/migrations/200_tasks/migration.sql']
  const runtimeSource = Object.fromEntries(files.map(name => { write(root, name, `unit source ${name}`); return [name, sha256(readFileSync(join(root, name)))] }))
  write(root, 'apps/web/.next/BUILD_ID', 'unit-build')
  write(root, 'apps/web/.next/standalone/apps/web/.next/BUILD_ID', 'unit-build')
  const proof = { kind: value.build.kind, tag: value.build.tag, buildIdHash: sha256('unit-build'), runtimeSource }
  function save() { write(root, value.build.proofPath, JSON.stringify(proof)); value.build.sha256 = sha256(readFileSync(join(root, value.build.proofPath))) }
  save(); return { root, value, proof, save }
}

test('private configuration rejects public permissions, symlinks and oversized files', () => {
  const root = directory(), file = write(root, 'config.json', JSON.stringify(config()))
  assert.equal(readPrivateJson(file).kind, config().kind)
  chmodSync(file, 0o644); assert.throws(() => readPrivateJson(file)); chmodSync(file, 0o600)
  const link = join(root, 'link.json'); symlinkSync(file, link); assert.throws(() => readPrivateJson(link))
  write(root, 'large.json', ' '.repeat(32769)); assert.throws(() => readPrivateJson(join(root, 'large.json')))
})
test('target/template/evidence and build proof are explicit rather than implicit historical defaults', () => {
  const root = directory(), valid = config()
  assert.equal(validateConfig(valid, root).database, valid.database)
  for (const patch of [{ database: 'stuvin_dev' }, { database: valid.template.database }, { evidenceDirectory: '../escape' }, { unknownFlag: true }, { template: { database: valid.database, ownership: 'STUVIN isolated other' } }]) {
    assert.throws(() => validateConfig({ ...valid, ...patch }, root))
  }
  assert.throws(() => validateConfig({ ...valid, build: { ...valid.build, kind: 'UNVERIFIED' } }, root))
})
test('database planning never constructs a source connection and rejects role/host/options mismatches', () => {
  const env = environment(), planned = prepareDatabaseEnvironment(env, config().database)
  for (const url of Object.values(planned.maintenance)) assert.equal(new URL(url).pathname, '/postgres')
  for (const url of Object.values(planned.clone)) assert.equal(new URL(url).pathname, '/' + config().database)
  assert.deepEqual(env, environment())
  for (const url of [env.DATABASE_URL, 'postgresql://stuvin_app:unit@localhost/stuvin_dev', 'postgresql://stuvin_app:unit@remote.invalid:5434/stuvin_dev', 'postgresql://stuvin_app:unit@localhost:5435/stuvin_dev', 'postgresql://stuvin_app:unit@localhost:5434/stuvin_dev?options=-c%20role=stuvin']) {
    assert.throws(() => prepareDatabaseEnvironment({ ...env, APP_DATABASE_URL: url }, config().database))
  }
})
test('build verification binds runtime source, both BUILD_ID files and complete migration checksums', () => {
  const { root, value } = artifact()
  const verified = verifyBuildProof(root, value.build)
  assert.deepEqual(Object.keys(verified.migrations), ['100_foundation', '200_tasks'])
  write(root, 'apps/web/app/api/tasks/route.ts', 'changed runtime')
  assert.throws(() => verifyBuildProof(root, value.build))
})
test('proof pin and root/standalone identity cannot be bypassed', () => {
  const { root, value } = artifact()
  assert.throws(() => verifyBuildProof(root, { ...value.build, sha256: 'c'.repeat(64) }))
  write(root, 'apps/web/.next/standalone/apps/web/.next/BUILD_ID', 'other-build')
  assert.throws(() => verifyBuildProof(root, value.build))
})
test('a proof missing a migration or mandatory runtime path cannot certify the artifact', () => {
  const { root, value, proof, save } = artifact()
  delete proof.runtimeSource['packages/db/prisma/migrations/200_tasks/migration.sql']; save()
  assert.throws(() => verifyBuildProof(root, value.build))
  delete proof.runtimeSource['packages/auth/src/auth.ts']; save()
  assert.throws(() => verifyBuildProof(root, value.build))
})
test('proof paths reject traversal, environment files and symlink escape', () => {
  const root = directory(), outside = directory(); write(outside, 'file.txt', 'outside')
  symlinkSync(join(outside, 'file.txt'), join(root, 'escape'))
  for (const path of ['../escape', '.env', 'apps/.env.local', 'apps/../secret', 'escape']) assert.throws(() => safeSourcePath(root, path))
})
test('schema verification rejects incomplete, duplicated, wrong-checksum and rolled-back migrations', () => {
  const expected = { migration_one: 'a'.repeat(64) }, valid = [{ migration_name: 'migration_one', checksum: expected.migration_one, finished_at: new Date(), rolled_back_at: null }]
  assertMigrationRows(valid, expected)
  for (const rows of [[], [...valid, ...valid], [{ ...valid[0], checksum: 'b'.repeat(64) }], [{ ...valid[0], finished_at: null }], [{ ...valid[0], rolled_back_at: new Date() }]]) assert.throws(() => assertMigrationRows(rows, expected))
})
test('global rate CAS accepts only observed exact auth paths on an empty baseline', () => {
  const baseline = { auth_rate_limits: { count: 0 } }, row = { id: 'owned-row', key: 'no-trusted-ip|/sign-in/email', hash: 'a'.repeat(32) }
  assertOwnedRateRows([row], baseline)
  for (const key of ['127.0.0.1|/unknown', '127.0.0.1|/get-session/other', '127.0.0.1|/get-session|other', 'invalid|/get-session', '192.0.2.1|/get-session']) assert.throws(() => assertOwnedRateRows([{ ...row, key }], baseline))
  assert.throws(() => assertOwnedRateRows([row], { auth_rate_limits: { count: 1 } }))
  assert.throws(() => assertOwnedRateRows([row, row], baseline))
  assert.throws(() => assertOwnedRateRows([{ ...row, hash: 'changed' }], baseline))
})
test('a skipped, undiscovered, failed or flaky Playwright process cannot pass acceptance', () => {
  assert.equal(tasksAcceptancePassed('1 passed (3.4s)\n', 0), true)
  for (const [text, code] of [['1 skipped\n', 0], ['1 passed\n1 skipped\n', 0], ['1 passed\n1 failed\n', 0], ['1 passed\n1 flaky\n', 0], ['No tests found\n', 0], ['1 passed\n', 1], ['1 passed\n1 passed\n', 0]]) assert.equal(tasksAcceptancePassed(text, code), false)
})
test('process plan uses only the existing isolated wrappers and the Tasks spec', () => {
  const root = directory(), evidence = join(root, 'scratch/tasks-browser-gate/unit'), planned = processPlan(root, config().database, 4129, evidence)
  assert.deepEqual(planned.tests, [join(root, 'scripts/run-web-e2e-isolated.mjs'), config().database, '4129', 'e2e/e2e-dashboard-tasks-modal.spec.ts', '--output=' + join(evidence, 'playwright-artifacts')])
  assert.equal(planned.server.at(-1), 'production')
  assert.throws(() => processPlan(root, 'stuvin_dev', 4129, evidence))
  assert.throws(() => processPlan(root, config().database, 80, evidence))
  assert.throws(() => processPlan(root, config().database, 4129, '/private/tmp/shared-output'))
})
test('child environment clears provider secrets loaded only from dotenv and inherited execution hooks', () => {
  const root = directory(); write(root, 'apps/web/.env.local', 'RESEND_API_KEY=must-not-load\nSEPAY_SECRET=must-not-load\n')
  const env = isolatedChildEnvironment(root, { NODE_OPTIONS: '--require=unexpected', OPENAI_API_KEY: 'private', STUVIN_TEST_EMAIL_PAYLOAD_ENCRYPTION_KEY: 'private', DATABASE_URL: 'opaque' })
  assert.equal(env.RESEND_API_KEY, ''); assert.equal(env.SEPAY_SECRET, ''); assert.equal(env.OPENAI_API_KEY, '')
  assert.equal(env.NODE_OPTIONS, ''); assert.equal(env.STUVIN_TEST_EMAIL_PAYLOAD_ENCRYPTION_KEY, undefined); assert.equal(env.DATABASE_URL, 'opaque')
})
test('executable pin rejects replaced content and attestation binds exact fixture ownership', () => {
  const root = directory(), file = write(root, 'redis-server', 'unit executable', 0o700), hash = sha256(readFileSync(file))
  assert.equal(executableProof(file, hash), file); writeFileSync(file, 'replaced'); assert.throws(() => executableProof(file, hash))
  const runId = 'd'.repeat(32), attestation = createAttestation(config(), runId, 4129, 'localhost:5434', 1000)
  assert.equal(attestation.databaseOwnership, `STUVIN isolated Tasks browser ${runId}`)
  assert.equal(attestation.authRateLimitBaselineCount, 0); assert.equal(attestation.ownerStopsServerBeforeCleanup, true)
  assert.equal(Date.parse(attestation.expiresAt), 3601000)
})
test('supported Node versions stay on the qualified LTS line without a fixed patch', () => {
  assertNodeVersion('v22.12.0'); assertNodeVersion('v22.22.3')
  assert.throws(() => assertNodeVersion('v22.11.0')); assert.throws(() => assertNodeVersion('v24.0.0'))
})

async function deadline(promise, milliseconds = 4000) {
  let timer
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Owned Node fixture timed out')), milliseconds) })]) }
  finally { clearTimeout(timer) }
}
function nodeFixture(source) {
  const child = spawnTasksProcess(process.execPath, ['-e', source], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
  const ready = new Promise((resolve, reject) => { child.once('message', resolve); child.once('error', reject) })
  const completion = new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
  return { child, ready, completion }
}
const resistantFixture = "process.on('SIGTERM',()=>{});process.send({ready:true});setInterval(()=>{},1000)"
const drainBudget = { termGraceMs: 50, killGraceMs: 2000, pollMs: 10 }

test('process drain rejects unowned PID handles without sending any signal', async () => {
  let signalled = false
  await assert.rejects(drainTasksProcess({ pid: process.pid }, { signal: () => { signalled = true } }))
  assert.equal(signalled, false)
})

test('a leader that already exited does not hide its live grandchild process group', { timeout: 10000 }, async () => {
  const fixture = nodeFixture(`
    const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e','process.send({ready:true});setInterval(()=>{},1000)'],{stdio:['ignore','ignore','ignore','ipc']});
    child.once('message',()=>process.send({grandchild:child.pid},()=>process.exit(0)));
  `)
  try {
    const message = await deadline(fixture.ready)
    await deadline(fixture.completion)
    assert.equal(fixture.child.exitCode, 0)
    assert.equal(process.kill(message.grandchild, 0), true)
    assert.equal(process.kill(-fixture.child.pid, 0), true)
    const result = await drainTasksProcess(fixture.child, drainBudget)
    assert.equal(result.groupAbsent, true)
    assert.throws(() => process.kill(-fixture.child.pid, 0), error => error.code === 'ESRCH')
  } finally { await drainTasksProcess(fixture.child, drainBudget) }
})

test('TERM-resistant owned processes escalate to KILL and verify group absence', { timeout: 10000 }, async () => {
  const fixture = nodeFixture(resistantFixture)
  try {
    await deadline(fixture.ready)
    const result = await drainTasksProcess(fixture.child, drainBudget)
    assert.equal(result.escalated, true)
    assert.equal(result.groupAbsent, true)
    await deadline(fixture.completion)
    assert.throws(() => process.kill(-fixture.child.pid, 0), error => error.code === 'ESRCH')
  } finally { await drainTasksProcess(fixture.child, drainBudget) }
})

test('unverifiable or still-present groups fail closed within the configured drain bounds', { timeout: 10000 }, async () => {
  const fixture = nodeFixture(resistantFixture)
  try {
    await deadline(fixture.ready)
    const signals = [], started = Date.now()
    await assert.rejects(drainTasksProcess(fixture.child, {
      termGraceMs: 10, killGraceMs: 10, pollMs: 2,
      signal: (group, kind) => { assert.equal(group, -fixture.child.pid); signals.push(kind); return true },
    }), /remains after SIGKILL/)
    assert.ok(Date.now() - started < 1000)
    assert.ok(signals.includes('SIGTERM') && signals.includes('SIGKILL'))
    await assert.rejects(drainTasksProcess(fixture.child, { ...drainBudget, signal: () => { throw Object.assign(new Error('Declared inspection denial'), { code: 'EPERM' }) } }), /Cannot verify/)
  } finally { await drainTasksProcess(fixture.child, drainBudget) }
})

test('failure to drain the test group still attempts and stops the owned server group', { timeout: 10000 }, async () => {
  const first = nodeFixture(resistantFixture), second = nodeFixture(resistantFixture)
  try {
    await deadline(Promise.all([first.ready, second.ready]))
    await assert.rejects(drainTasksProcesses([first.child, second.child], {
      ...drainBudget,
      signal: (group, kind) => {
        if (group === -first.child.pid) throw Object.assign(new Error('Declared first-group inspection denial'), { code: 'EPERM' })
        return process.kill(group, kind)
      },
    }), /failed to drain/)
    assert.equal(process.kill(-first.child.pid, 0), true)
    assert.throws(() => process.kill(-second.child.pid, 0), error => error.code === 'ESRCH')
  } finally { await Promise.all([drainTasksProcess(first.child, drainBudget), drainTasksProcess(second.child, drainBudget)]) }
})

test('session observation records delayed backend disappearance before accepting an empty clone', async () => {
  const samples = [[{ pid: 202 }, { pid: 101 }], [{ pid: 202 }], []], observations = [], budgets = []
  const result = await observeTasksSessionDrain(remaining => { budgets.push(remaining); return samples.shift() }, {
    timeoutMs: 500, pollMs: 2, onObservation: value => observations.push(value),
  })
  assert.equal(result.verifiedEmpty, true)
  assert.deepEqual(observations.map(row => row.count), [2, 1, 0])
  assert.deepEqual(observations[0].pids, [101, 202]); assert.deepEqual(observations.at(-1).pids, [])
  assert.ok(budgets.every(value => value > 0 && value <= 500))
})

test('persistent clone sessions preserve observed PIDs and fail within the bounded observation budget', async () => {
  const observations = [], started = Date.now()
  await assert.rejects(observeTasksSessionDrain(() => [{ pid: 303 }], {
    timeoutMs: 20, pollMs: 2, onObservation: value => observations.push(value),
  }), error => error.code === 'TASKS_SESSION_DRAIN_TIMEOUT')
  assert.ok(Date.now() - started < 1000)
  assert.ok(observations.length > 0 && observations.every(row => row.count === 1 && row.pids[0] === 303))
})

test('an observation query error fails closed without exposing its credentials or claiming zero sessions', async () => {
  const observations = []
  await assert.rejects(observeTasksSessionDrain(() => { throw new Error('private-database-credential') }, {
    timeoutMs: 100, pollMs: 2, onObservation: value => observations.push(value),
  }), error => error.code === 'TASKS_SESSION_OBSERVATION_FAILED' && !JSON.stringify(error).includes('private-database-credential'))
  assert.deepEqual(observations.map(({ status, count, pids }) => ({ status, count, pids })), [{ status: 'unverifiable', count: null, pids: [] }])
})

test('an unresponsive observation query cannot outlive the session observation deadline', async () => {
  const observations = [], started = Date.now()
  await assert.rejects(observeTasksSessionDrain(() => new Promise(() => {}), {
    timeoutMs: 20, pollMs: 2, onObservation: value => observations.push(value),
  }), error => error.code === 'TASKS_SESSION_QUERY_TIMEOUT')
  assert.ok(Date.now() - started < 1000)
  assert.equal(observations.at(-1).status, 'unverifiable')
  assert.equal(observations.at(-1).count, null)
})
