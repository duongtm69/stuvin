import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, openSync, closeSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createServer, createConnection } from 'node:net'

// No client is imported until every database URL has been rewritten to an explicitly owned clone.
const [database, tag] = process.argv.slice(2)
assert.match(database ?? '', /^stuvin_web_gate_[a-z0-9_]+$/)
assert.match(tag ?? '', /^[a-z0-9-]+$/)
const originalEnv = { ...process.env }, env = { ...process.env }
for (const [key, role] of Object.entries({ DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' })) {
  const url = new URL(env[key]); assert.equal(url.username, role); assert.equal(url.pathname, '/stuvin_dev')
  assert.equal(url.port, '5434'); assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
  url.pathname = '/' + database; env[key] = url.toString()
}
assert.equal(env.STUVIN_REDIS_INTEGRATION, 'true', 'Run with a dedicated owned Redis test wrapper')
const redis = new URL(env.REDIS_URL)
assert.ok(['127.0.0.1', 'localhost'].includes(redis.hostname))
assert.equal(redis.port, env.STUVIN_AUTH_REDIS_OWNED_PORT)
assert.match(env.STUVIN_AUTH_REDIS_OWNED_PID ?? '', /^\d+$/)
const { PrismaClient } = createRequire(new URL('../packages/db/package.json', import.meta.url))('@prisma/client')
const owner = new PrismaClient({ datasourceUrl: env.DATABASE_URL }), db = new PrismaClient({ datasourceUrl: env.PLATFORM_DATABASE_URL })
const prefix = 'plan_uat_' + randomUUID().replaceAll('-', ''), actor = prefix + '_actor', customerProfileId = prefix + '_payer'
const slug = prefix.replace('plan_uat_', 'plan-uat-'), token = randomUUID(), secret = randomBytes(32).toString('base64url')
const directory = resolve('scratch', 'payment-plan-uat', tag); mkdirSync(directory, { recursive: true })
const temporary = mkdtempSync(join(tmpdir(), 'STUVIN-payment-plan-uat-'))
let server, testProcess, serverLog, testLog, fixtureStarted = false, baseline, ownership, port, testExitCode = 1, cleanupComplete = false, interrupted = false
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  interrupted = true
  if (testProcess && testProcess.exitCode === null && testProcess.signalCode === null) process.kill(-testProcess.pid, signal)
})
const save = (name, value) => writeFileSync(join(directory, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
async function hashes(tx) {
  const names = await tx.$queryRaw`SELECT tablename AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename`
  for (const { name } of names) assert.match(name, /^[a-z0-9_]+$/)
  const rows = await tx.$queryRawUnsafe(names.map(({ name }) => `SELECT '${name}' name,count(*)::int count,md5(COALESCE(string_agg(h,'' ORDER BY h),'')) hash FROM (SELECT md5(to_jsonb(t)::text) h FROM public."${name}" t) rows`).join(' UNION ALL '))
  return Object.fromEntries(rows.map(({ name, count, hash }) => [name, { count, hash }]))
}
async function child(command, args, options) {
  testProcess = spawn(command, args, { ...options, detached: true })
  return new Promise((resolve, reject) => { testProcess.once('error', reject); testProcess.once('exit', code => resolve(code ?? 1)) })
}
async function cleanup() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = new Promise(resolve => server.once('exit', resolve)); process.kill(-server.pid, 'SIGTERM'); await stopped
  }
  if (serverLog !== undefined) { closeSync(serverLog); serverLog = undefined }
  if (testLog !== undefined) { closeSync(testLog); testLog = undefined }
  if (fixtureStarted) {
    const where = { organizationId: prefix }
    save('persisted-results', {
      invoices: await db.invoice.findMany({ where, select: { id: true, amount: true, currency: true, status: true } }),
      plans: await db.paymentPlan.findMany({ where, select: { id: true, status: true, version: true, totalAmount: true } }),
      commands: await db.paymentPlanCommand.findMany({ where, select: { id: true, operation: true, status: true, version: true } }),
      payments: await db.payment.findMany({ where, select: { id: true, invoiceId: true, amount: true } }),
      allocations: await db.paymentAllocation.count({ where }), ledger: await db.tuitionLedgerEntry.count({ where }),
    })
    await owner.$transaction(async tx => {
      const identity = await tx.$queryRaw`SELECT current_database() AS database,shobj_description(oid,'pg_database') AS ownership FROM pg_database WHERE datname=current_database()`
      assert.deepEqual(identity, [{ database, ownership }])
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      // No other writer may have touched this test clone: rate-limit rows must belong to this newly seeded session.
      const limits = await tx.$queryRaw`SELECT id,key,md5(to_jsonb(t)::text) AS hash FROM auth_rate_limits t ORDER BY id`
      const initial = baseline.auth_rate_limits
      assert.equal(initial.count, 0); assert.ok(limits.length <= 2 && limits.every(row => row.key.includes('get-session')))
      save('owned-rate-limits', limits)
      for (const row of limits) await tx.$executeRaw`DELETE FROM auth_rate_limits t WHERE id=${row.id} AND md5(to_jsonb(t)::text)=${row.hash}`
      await tx.paymentPlanCommand.deleteMany({ where }); await tx.tuitionLedgerEntry.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where })
      await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where })
      await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
      await tx.paymentTransaction.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where })
      await tx.customerProfile.deleteMany({ where }); await tx.session.deleteMany({ where: { userId: actor } })
      await tx.membership.deleteMany({ where }); await tx.organization.deleteMany({ where: { id: prefix } }); await tx.user.deleteMany({ where: { id: actor } })
      const after = await hashes(tx)
      assert.deepEqual(after, baseline, 'Every baseline table hash must match before cleanup commits')
      save('cleanup-hashes', after)
    }, { maxWait: 10000, timeout: 20000 })
  }
  cleanupComplete = true
}
try {
  const proof = JSON.parse(readFileSync('apps/web/.next/STUVIN-payment-plan-uat-build.json', 'utf8'))
  assert.equal(proof.kind, 'STUVIN_PAYMENT_PLAN_PRODUCTION_BUILD_V1')
  assert.equal(proof.buildIdHash, createHash('sha256').update(readFileSync('apps/web/.next/BUILD_ID')).digest('hex'))
  for (const [path, expected] of Object.entries(proof.runtimeSource)) {
    assert.ok(!path.startsWith('/') && !path.split('/').includes('..') && !/(^|\/)\.env($|\.)/.test(path))
    assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), expected, 'Production artifact source changed: ' + path)
  }
  assert.ok(Object.keys(proof.runtimeSource).length > 2000, 'A complete runtime source proof is required')
  const [identity] = await owner.$queryRaw`SELECT current_database() AS database,shobj_description(oid,'pg_database') AS ownership FROM pg_database WHERE datname=current_database()`
  assert.equal(identity.database, database); assert.match(identity.ownership ?? '', /^STUVIN isolated /); ownership = identity.ownership
  assert.deepEqual(await owner.$queryRaw`SELECT state,count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() GROUP BY state`, [])
  baseline = await owner.$transaction(tx => hashes(tx), { maxWait: 10000, timeout: 20000 })
  assert.equal(baseline.auth_rate_limits.count, 0); assert.equal(baseline.users.count, 0)
  save('baseline', { database, ownership, tables: baseline, sourceDatabaseConnected: false })
  fixtureStarted = true
  await db.$transaction(async tx => {
    await tx.organization.create({ data: { id: prefix, slug, name: 'STUVIN isolated PaymentPlan UAT', planTier: 'SCALE', currency: 'VND', timezone: 'Asia/Ho_Chi_Minh' } })
    await tx.user.create({ data: { id: actor, email: actor + '@example.invalid', name: 'STUVIN UAT operator', emailVerified: true } })
    await tx.membership.create({ data: { organizationId: prefix, userId: actor, role: 'ADMIN' } })
    await tx.session.create({ data: { userId: actor, token, expiresAt: new Date(Date.now() + 3600000) } })
    await tx.customerProfile.create({ data: { id: customerProfileId, organizationId: prefix, fullName: 'STUVIN UAT payer' } })
  })
  const lease = createServer(); await new Promise((resolve, reject) => { lease.once('error', reject); lease.listen(0, 'localhost', resolve) })
  port = lease.address().port; await new Promise(resolve => lease.close(resolve))
  const origin = `http://localhost:${port}`, fixtureFile = join(temporary, 'fixture.json')
  const cookie = 'better-auth.session_token=' + token + '.' + encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))
  writeFileSync(fixtureFile, JSON.stringify({ kind: 'STUVIN_ISOLATED_PAYMENT_PLAN_UAT_V1', database, organizationId: prefix, slug, customerProfileId, origin, cookie, expiresAt: new Date(Date.now() + 3600000).toISOString() }), { mode: 0o600, flag: 'wx' })
  serverLog = openSync(join(directory, 'server.log'), 'wx', 0o600)
  server = spawn(process.execPath, ['scripts/run-web-server-isolated.mjs', database, String(port), 'production'], {
    env: { ...originalEnv, BETTER_AUTH_SECRET: secret }, detached: true, stdio: ['ignore', serverLog, serverLog],
  })
  const deadline = Date.now() + 30000
  while (true) {
    assert.equal(interrupted, false, 'Owned UAT interrupted')
    assert.equal(server.exitCode, null, 'Owned production Web server stopped during startup')
    const ready = await new Promise(resolve => { const socket = createConnection({ host: 'localhost', port }); socket.once('connect', () => { socket.destroy(); resolve(true) }); socket.once('error', () => resolve(false)); socket.setTimeout(1000, () => { socket.destroy(); resolve(false) }) })
    if (ready) break
    assert.ok(Date.now() < deadline, 'Owned production Web server did not listen'); await new Promise(resolve => setTimeout(resolve, 100))
  }
  testLog = openSync(join(directory, 'uat.log'), 'wx', 0o600)
  testExitCode = await child(process.execPath, ['scripts/run-web-e2e-isolated.mjs', database, String(port), 'e2e/e2e-17-tuition-payment-plans.spec.ts'], {
    env: { ...originalEnv, BETTER_AUTH_SECRET: secret, STUVIN_PAYMENT_PLAN_UAT_FIXTURE: fixtureFile }, stdio: ['ignore', testLog, testLog],
  })
} catch (error) {
  save('failure', { name: error?.name, code: typeof error?.code === 'string' ? error.code : undefined, ...(error?.name === 'AssertionError' ? { message: error.message } : {}) })
} finally {
  try { await cleanup() } catch (error) { save('cleanup-failure', { name: error?.name, code: error?.code, ...(error?.name === 'AssertionError' ? { message: error.message } : {}) }) }
  await Promise.allSettled([owner.$disconnect(), db.$disconnect()]); rmSync(temporary, { recursive: true, force: true })
  const result = { database, testExitCode, cleanupComplete, baselineHashTables: baseline ? Object.keys(baseline).length : 0, serverMode: 'production', seededSession: true, passwordLoginClaimed: false, externalProviderDelivery: false, sourceDatabaseConnected: false }
  save('result', result); console.log(JSON.stringify(result)); process.exitCode = testExitCode === 0 && cleanupComplete ? 0 : 1
}
