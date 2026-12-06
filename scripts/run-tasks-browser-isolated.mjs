import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clearTimeout, setTimeout } from 'node:timers'
import {
  assertMigrationRows, assertNodeVersion, assertOwnedRateRows, createAttestation, drainTasksProcess, drainTasksProcesses, evidenceParent, executableProof,
  isolatedChildEnvironment, prepareDatabaseEnvironment, processPlan, readPrivateJson, tasksAcceptancePassed, validateConfig, verifyBuildProof,
  observeTasksSessionDrain, spawnTasksProcess,
} from './lib/tasks-browser-gate.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [option, configFile, ...extra] = process.argv.slice(2)
assert.ok(option === '--config' && configFile && extra.length === 0, 'Usage: node scripts/run-tasks-browser-isolated.mjs --config /absolute/private.json')
assertNodeVersion(process.version)
assert.notEqual(process.platform, 'win32', 'This gate requires Unix process groups')
const config = validateConfig(readPrivateJson(configFile), root)
const endpoints = prepareDatabaseEnvironment(process.env, config.database)
const build = verifyBuildProof(root, config.build)
const redisBinary = executableProof(config.redis.binary, config.redis.sha256)
const parent = evidenceParent(config)
mkdirSync(parent, { recursive: true }); assert.equal(realpathSync(parent), parent, 'Evidence parent must not resolve through a symlink')
mkdirSync(config.evidenceDirectory, { mode: 0o700 })
const save = (name, value) => writeFileSync(join(config.evidenceDirectory, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
const temporary = mkdtempSync(join(tmpdir(), 'STUVIN-tasks-browser-'))
const runId = randomUUID().replaceAll('-', ''), ownership = `STUVIN isolated Tasks browser ${runId}`
const organizationId = `tasks_browser_org_${runId}`, userId = `tasks_browser_admin_${runId}`
const secret = randomBytes(32).toString('base64url')
const { PrismaClient } = createRequire(new URL('../packages/db/package.json', import.meta.url))('@prisma/client')
// Import occurs only after every client URL has been selected as maintenance or owned clone.
const maintenance = new PrismaClient({ datasourceUrl: endpoints.maintenance.DATABASE_URL })
let owner, server, tests, redis, baseline, cloneCreated = false, cleanupComplete = false, interrupted = false
let testExitCode = 1, passwordLoginTested = false, serverPort, redisPort, stage = 'preflight', sourceVerifiedAfter = false
const logs = []
function child(command, args, environment, logName) {
  const descriptor = openSync(join(config.evidenceDirectory, logName), 'wx', 0o600); logs.push(descriptor)
  const process = spawnTasksProcess(command, args, { cwd: root, env: environment, stdio: ['ignore', descriptor, descriptor] })
  process.completion = new Promise((resolve, reject) => { process.once('error', reject); process.once('exit', (code, signal) => resolve({ code: code ?? 1, signal })) })
  process.completion.catch(() => {})
  return process
}
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
async function bounded(promise, milliseconds, message) {
  let timer
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), milliseconds) })]) }
  finally { clearTimeout(timer) }
}
function signalGroup(process, signal) {
  if (!process?.pid) return
  try { globalThis.process.kill(-process.pid, signal) } catch (error) { if (error.code !== 'ESRCH') throw error }
}
async function stop(process) {
  if (process) await drainTasksProcess(process)
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { interrupted = true; signalGroup(tests, signal) })
async function freePort(host) {
  const lease = createServer()
  await new Promise((resolve, reject) => { lease.once('error', reject); lease.listen(0, host, resolve) })
  const port = lease.address().port
  await new Promise((resolve, reject) => lease.close(error => error ? reject(error) : resolve()))
  return port
}
async function portOpen(host, port) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port })
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', error => ['ECONNREFUSED', 'EADDRNOTAVAIL', 'ENETUNREACH'].includes(error.code) ? resolve(false) : reject(error))
    socket.setTimeout(1000, () => { socket.destroy(); reject(new Error('Owned port probe timed out')) })
  })
}
async function ready(process, host, port) {
  const deadline = Date.now() + 30000
  while (!await portOpen(host, port)) {
    assert.ok(!interrupted && process.exitCode === null && process.signalCode === null && Date.now() < deadline, 'Owned process did not listen')
    await delay(100)
  }
}
async function verifyRedisProcess(port, pid) {
  const response = await new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port }); let text = ''
    socket.once('connect', () => socket.write('INFO server\r\nCONFIG GET appendonly save\r\nQUIT\r\n'))
    socket.on('data', bytes => { text += bytes.toString('utf8'); if (text.length > 65536) socket.destroy(new Error('Redis ownership response too large')) })
    socket.once('end', () => resolve(text)); socket.once('error', reject)
    socket.setTimeout(2000, () => socket.destroy(new Error('Redis ownership probe timed out')))
  })
  assert.ok(response.includes(`process_id:${pid}\r\n`) && /\$10\r\nappendonly\r\n\$2\r\nno\r\n/.test(response)
    && /\$4\r\nsave\r\n\$0\r\n\r\n/.test(response), 'Redis PID or persistence configuration differs from the owned process')
}
async function fingerprints(tx) {
  const tables = await tx.$queryRaw`SELECT tablename name FROM pg_tables WHERE schemaname='public' ORDER BY tablename`
  assert.ok(tables.length > 0)
  for (const { name } of tables) assert.match(name, /^[a-z0-9_]+$/)
  const rows = await tx.$queryRawUnsafe(tables.map(({ name }) => `SELECT '${name}' name,count(*)::int count,md5(COALESCE(string_agg(h,'' ORDER BY h),'')) hash FROM (SELECT md5(to_jsonb(t)::text) h FROM public."${name}" t) rows`).join(' UNION ALL '))
  return Object.fromEntries(rows.map(({ name, count, hash }) => [name, { count, hash }]))
}
async function schemaProof(tx) {
  const migrations = await tx.$queryRaw`SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY migration_name`
  assertMigrationRows(migrations, build.migrations)
  const tenantTables = await tx.$queryRaw`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped) ORDER BY c.relname`
  assert.ok(tenantTables.length > 0 && tenantTables.every(row => row.relrowsecurity && row.relforcerowsecurity), 'Tenant FORCE RLS differs from the required schema')
  return { migrationChecksums: migrations.length, tenantTables }
}
async function cleanup() {
  await drainTasksProcesses([tests, server])
  if (serverPort) {
    const states = await Promise.all(['127.0.0.1', '::1'].map(host => portOpen(host, serverPort)))
    assert.ok(states.every(open => !open), 'Owned HTTP port remains open; preserve database')
    save('server-stopped', { port: serverPort, ipv4Closed: !states[0], ipv6Closed: !states[1] })
  }
  if (owner && baseline) {
    assert.deepEqual(await owner.$queryRaw`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()`, [], 'Unexpected database session after server stop')
    await owner.$transaction(async tx => {
      const identity = await tx.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
      assert.deepEqual(identity, [{ database: config.database, ownership }])
      const rateRows = await tx.$queryRaw`SELECT id,key,md5(to_jsonb(t)::text) hash FROM auth_rate_limits t ORDER BY id`
      assertOwnedRateRows(rateRows, baseline); save('observed-auth-rate-rows', rateRows)
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      for (const row of rateRows) assert.equal(await tx.$executeRaw`DELETE FROM auth_rate_limits t WHERE id=${row.id} AND key=${row.key} AND md5(to_jsonb(t)::text)=${row.hash}`, 1, 'Authentication CAS changed; rollback cleanup')
      await tx.staffTask.deleteMany({ where: { organizationId } })
      await tx.auditLogBusiness.deleteMany({ where: { organizationId, actorId: userId } })
      await tx.platformSubscription.deleteMany({ where: { organizationId } })
      await tx.session.deleteMany({ where: { userId } }); await tx.account.deleteMany({ where: { userId } })
      await tx.membership.deleteMany({ where: { organizationId, userId } })
      await tx.user.deleteMany({ where: { id: userId, email: userId + '@example.invalid' } })
      await tx.organization.deleteMany({ where: { id: organizationId, slug: 'tasks-browser-' + runId } })
      const after = await fingerprints(tx)
      assert.deepEqual(after, baseline, 'Every baseline table hash must match before cleanup commits')
      save('cleanup-hashes', after); save('final-schema', await schemaProof(tx))
    }, { maxWait: 10000, timeout: 20000 })
  } else if (cloneCreated) throw new Error('Clone baseline unavailable; preserve database for review')
  cleanupComplete = true
}

try {
  stage = 'clone-preflight'
  const template = await maintenance.$queryRaw`SELECT datname,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=${config.template.database}`
  assert.deepEqual(template, [{ datname: config.template.database, ownership: config.template.ownership }], 'Template ownership does not match')
  assert.deepEqual(await maintenance.$queryRaw`SELECT pid FROM pg_stat_activity WHERE datname=${config.template.database}`, [], 'Template is currently in use')
  assert.deepEqual(await maintenance.$queryRaw`SELECT datname FROM pg_database WHERE datname=${config.database}`, [], 'Target clone already exists')
  await maintenance.$executeRawUnsafe(`CREATE DATABASE "${config.database}" TEMPLATE "${config.template.database}" OWNER stuvin`); cloneCreated = true
  await maintenance.$executeRawUnsafe(`COMMENT ON DATABASE "${config.database}" IS '${ownership}'`)
  owner = new PrismaClient({ datasourceUrl: endpoints.clone.DATABASE_URL })
  baseline = await owner.$transaction(tx => fingerprints(tx), { maxWait: 10000, timeout: 20000 })
  assert.equal(baseline.users?.count, 0); assert.equal(baseline.auth_rate_limits?.count, 0)
  save('baseline', { database: config.database, ownership, template: config.template, hashes: baseline, schema: await owner.$transaction(tx => schemaProof(tx)) })
  stage = 'owned-services'
  redisPort = await freePort('127.0.0.1')
  redis = child(redisBinary, ['--bind', '127.0.0.1', '--port', String(redisPort), '--protected-mode', 'yes', '--save', '', '--appendonly', 'no', '--dir', temporary, '--daemonize', 'no'], process.env, 'redis.log')
  await ready(redis, '127.0.0.1', redisPort)
  await verifyRedisProcess(redisPort, redis.pid)
  do { serverPort = await freePort('localhost') } while (serverPort === redisPort)
  const environment = { ...isolatedChildEnvironment(root, process.env), ...endpoints.wrappers, TEST_USE_APP_ROLE: 'true', BETTER_AUTH_SECRET: secret,
    REDIS_URL: `redis://127.0.0.1:${redisPort}`, STUVIN_REDIS_INTEGRATION: 'true', STUVIN_AUTH_REDIS_OWNED_PORT: String(redisPort), STUVIN_AUTH_REDIS_OWNED_PID: String(redis.pid) }
  // Provider keys are explicitly blanked by the existing isolated Web/server wrappers.
  const attestation = createAttestation(config, runId, serverPort, endpoints.host)
  const fixtureFile = join(temporary, 'fixture.json'); writeFileSync(fixtureFile, JSON.stringify(attestation) + '\n', { flag: 'wx', mode: 0o600 })
  const plan = processPlan(root, config.database, serverPort, config.evidenceDirectory)
  server = child(process.execPath, plan.server, environment, 'server.log')
  await ready(server, 'localhost', serverPort)
  stage = 'tasks-browser'
  tests = child(process.execPath, plan.tests, { ...environment, STUVIN_TASKS_BROWSER_FIXTURE: fixtureFile }, 'tasks.log')
  const completed = await bounded(tests.completion, 180000, 'Tasks process exceeded the outer drain budget')
  testExitCode = completed.code
  passwordLoginTested = tasksAcceptancePassed(readFileSync(join(config.evidenceDirectory, 'tasks.log'), 'utf8'), testExitCode)
  assert.ok(passwordLoginTested, 'Tasks acceptance must execute and pass exactly one test without skips')
} catch (error) { save('failure', { stage, name: error.name, code: typeof error.code === 'string' ? error.code : undefined }) }
finally {
  stage = 'cleanup'
  try { await cleanup() } catch (error) { save('cleanup-failure', { stage, name: error.name, code: typeof error.code === 'string' ? error.code : undefined }) }
  try {
    await stop(redis)
    const closed = redisPort === undefined || !await portOpen('127.0.0.1', redisPort)
    save('redis-stopped', { port: redisPort, portClosed: closed, persistenceEnabled: false })
    assert.ok(closed, 'Owned Redis port remains open')
  } catch (error) { cleanupComplete = false; save('redis-cleanup-failure', { name: error.name }) }
  const finalSessionObservations = []
  let disconnectStage = 'owner-disconnect'
  try {
    await owner?.$disconnect()
    if (cloneCreated) {
      disconnectStage = 'session-observation'
      const observation = await observeTasksSessionDrain(remainingMs => maintenance.$transaction(async tx => {
        // Limit only this read on the maintenance connection. No backend is
        // killed, and no source-database connection is opened.
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${remainingMs}`)
        return tx.$queryRaw`SELECT pid FROM pg_stat_activity WHERE datname=${config.database} ORDER BY pid`
      }, { maxWait: remainingMs, timeout: remainingMs }), {
        onObservation: value => finalSessionObservations.push(value),
      })
      save('final-sessions', { database: config.database, sessions: [], ...observation })
    }
  } catch (error) {
    cleanupComplete = false
    save('database-disconnect-failure', { stage: disconnectStage, name: error.name,
      code: typeof error.code === 'string' ? error.code : undefined, observations: finalSessionObservations })
  }
  try { await maintenance.$disconnect() } catch (error) { cleanupComplete = false; save('maintenance-disconnect-failure', { name: error.name }) }
  try { verifyBuildProof(root, config.build); sourceVerifiedAfter = true } catch (error) { save('source-proof-failure', { name: error.name }) }
  for (const descriptor of logs) closeSync(descriptor)
  if (cleanupComplete) rmSync(temporary, { recursive: true, force: true })
  const result = { database: config.database, ownership, cloneCreated, testExitCode, passwordLoginTested, cleanupComplete,
    baselineHashTables: baseline ? Object.keys(baseline).length : 0, sourceVerifiedAfter, productionBuildTag: build.proof.tag,
    externalEmailDelivery: false, sourceDatabaseConnected: false, evidenceDirectory: config.evidenceDirectory,
    privateWorkDirectoryPreserved: !cleanupComplete }
  save('result', result); console.log(JSON.stringify(result))
  process.exitCode = passwordLoginTested && cleanupComplete && sourceVerifiedAfter && !interrupted ? 0 : 1
}
