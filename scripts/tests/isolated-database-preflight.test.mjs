import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  IsolatedDatabasePreflightError, preflightFailure, preflightIsolatedDatabase,
  prepareDatabasePreflight, readPreflightOptions,
} from '../lib/isolated-database-preflight.mjs'

const database = 'stuvin_web_gate_preflight_unit'
const ownership = 'STUVIN isolated preflight unit fixture'
const roles = ['stuvin', 'stuvin_app', 'stuvin_platform_admin']
const keys = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']
const environment = () => Object.fromEntries(keys.map((key, index) => [key,
  `postgresql://${roles[index]}:UNIT_ONLY_SECRET@localhost:5434/${database}?schema=public&connection_limit=17&connect_timeout=19&pool_timeout=23`]))

/** Declared transport doubles test the gate contract; native qualification uses real PostgreSQL separately. */
function driver(overrides = {}) {
  const events = [], opened = []
  const createClient = url => {
    const parsed = new URL(url), role = parsed.username
    opened.push(parsed)
    return {
      async $transaction(run, options) {
        events.push({ role, event: 'begin', options })
        if (overrides.failure) throw overrides.failure
        const identity = { database, role, ownership, rolsuper: role === 'stuvin', rolbypassrls: role !== 'stuvin_app', readonly: 'on', ...overrides[role] }
        return run({
          async $executeRaw(strings) {
            assert.equal(strings.join(''), 'SET TRANSACTION READ ONLY')
            events.push({ role, event: 'readonly' })
          },
          async $queryRaw() { events.push({ role, event: 'identity' }); return [identity] },
        })
      },
      async $disconnect() {
        events.push({ role, event: 'disconnect' })
        if (overrides.disconnectFailure) throw overrides.disconnectFailure
      },
    }
  }
  return { createClient, opened, events }
}
function config(transport, patch = {}) {
  return { env: environment(), database, ownership, expectedPlatformBypassRls: true, createClient: transport.createClient, ...patch }
}

test('runner ownership option is consumed without altering the original Vitest/package arguments', () => {
  const testArgs = ['--package-script', 'tests/example.test.ts', '--maxWorkers=4', '--testTimeout=5000']
  const args = [`--database-ownership=${ownership}`, ...testArgs]
  assert.deepEqual(readPreflightOptions(args), { ownership, testFiles: testArgs })
  assert.deepEqual(args, [`--database-ownership=${ownership}`, ...testArgs])
  assert.deepEqual(readPreflightOptions(testArgs), { ownership: undefined, testFiles: testArgs })
  assert.throws(() => readPreflightOptions([args[0], args[0], ...testArgs]), { code: 'PREFLIGHT_DUPLICATE_OWNERSHIP' })
})

test('probe caps are confined to URL copies; actual test limits and environment are preserved', () => {
  const env = environment(), original = { ...env }
  const plans = prepareDatabasePreflight(env, database, ownership, true)
  assert.deepEqual(env, original)
  for (const plan of plans) {
    const url = new URL(plan.url)
    assert.equal(url.pathname, '/' + database)
    assert.equal(url.searchParams.get('connection_limit'), '1')
    assert.equal(url.searchParams.get('connect_timeout'), '3')
    assert.equal(url.searchParams.get('pool_timeout'), '3')
  }
})

test('source, remote, alternate-port, schema and role substitutions fail before opening any client', async () => {
  const forbidden = [
    'postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5434/stuvin_dev',
    `postgresql://stuvin:UNIT_ONLY_SECRET@remote.invalid:5434/${database}`,
    `postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5435/${database}`,
    `postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5434/${database}?schema=private`,
    `postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5434/${database}?schema=public&schema=private`,
    `postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5434/${database}?options=-c%20role=stuvin_app`,
    `postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5434/${database}?host=remote.invalid`,
    `postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5434/${database}?host=%2Fprivate%2Ftmp%2Fsocket`,
    `postgresql://stuvin:UNIT_ONLY_SECRET@localhost:5434/${database}?unknown=anything`,
    `postgresql://stuvin_app:UNIT_ONLY_SECRET@localhost:5434/${database}`,
  ]
  for (const url of forbidden) {
    const transport = driver()
    await assert.rejects(preflightIsolatedDatabase(config(transport, { env: { ...environment(), DATABASE_URL: url } })), { code: 'PREFLIGHT_URL_INVALID' })
    assert.equal(transport.opened.length, 0)
  }
})

test('native execution requires an exact explicit ownership expectation and platform policy', async () => {
  for (const missing of [undefined, '', 'STUVIN isolated bad\ncomment']) {
    const transport = driver()
    await assert.rejects(preflightIsolatedDatabase(config(transport, { ownership: missing })), { code: 'PREFLIGHT_EXACT_OWNERSHIP_REQUIRED' })
    assert.equal(transport.opened.length, 0)
  }
  assert.throws(() => prepareDatabasePreflight(environment(), database, ownership), { code: 'PREFLIGHT_PLATFORM_POLICY_REQUIRED' })
  assert.throws(() => prepareDatabasePreflight(environment(), 'stuvin_dev', ownership, true), { code: 'PREFLIGHT_DATABASE_INVALID' })
})

test('all three roles are checked read-only and disconnected sequentially', async () => {
  const transport = driver(), result = await preflightIsolatedDatabase(config(transport))
  assert.equal(result.status, 'passed')
  assert.equal(result.vitestStarted, false)
  assert.equal(result.leastPrivilegeCertified, false)
  assert.equal(result.sourceDatabaseConnected, false)
  assert.deepEqual(result.roles.map(item => [item.role, item.bypassRls]), [['stuvin', true], ['stuvin_app', false], ['stuvin_platform_admin', true]])
  assert.deepEqual(transport.events.map(item => [item.role, item.event]), roles.flatMap(role => ['begin', 'readonly', 'identity', 'disconnect'].map(event => [role, event])))
  assert.ok(!JSON.stringify(result).includes('UNIT_ONLY_SECRET'))
})

test('a wrong clone/comment/current_user stops the chain and disconnects the first client', async () => {
  for (const identity of [{ database: 'stuvin_dev' }, { ownership: ownership + ' changed' }, { role: 'other' }]) {
    const transport = driver({ stuvin: identity })
    await assert.rejects(preflightIsolatedDatabase(config(transport)), { code: 'PREFLIGHT_IDENTITY_MISMATCH' })
    assert.equal(transport.opened.length, 1)
    assert.equal(transport.events.at(-1).event, 'disconnect')
  }
})

test('app bypass, platform superuser and platform policy drift are rejected', async () => {
  for (const patch of [{ stuvin_app: { rolbypassrls: true } }, { stuvin_platform_admin: { rolsuper: true } }, { stuvin_platform_admin: { rolbypassrls: false } }]) {
    const transport = driver(patch)
    await assert.rejects(preflightIsolatedDatabase(config(transport)), { code: 'PREFLIGHT_ROLE_PRIVILEGES_MISMATCH' })
    assert.equal(transport.events.at(-1).event, 'disconnect')
  }
})

test('an unverified read-only transaction never qualifies', async () => {
  const transport = driver({ stuvin: { readonly: 'off' } })
  await assert.rejects(preflightIsolatedDatabase(config(transport)), { code: 'PREFLIGHT_TRANSACTION_NOT_READONLY' })
  assert.equal(transport.events.at(-1).event, 'disconnect')
})

test('connection failures retain safe error codes without leaking driver details and never probe another role', async () => {
  for (const failure of [{ errorCode: 'P1001' }, { code: 'EPERM' }]) {
    const transport = driver({ failure: { ...failure, message: 'postgresql://stuvin:UNIT_ONLY_SECRET@localhost/secret' } })
    let caught
    await assert.rejects(preflightIsolatedDatabase(config(transport)), error => { caught = error; return error instanceof IsolatedDatabasePreflightError })
    const safe = preflightFailure(caught, database)
    assert.equal(safe.driverCode, failure.errorCode ?? failure.code)
    assert.equal(safe.vitestStarted, false)
    assert.equal(transport.opened.length, 1)
    assert.equal(transport.events.at(-1).event, 'disconnect')
    assert.ok(!JSON.stringify(safe).includes('UNIT_ONLY_SECRET'))
    assert.ok(!String(caught.stack).includes('UNIT_ONLY_SECRET'))
  }
  assert.ok(!JSON.stringify(preflightFailure(new Error('UNIT_ONLY_SECRET'), database)).includes('UNIT_ONLY_SECRET'))
})

test('failure to close the probe cannot authorize tests', async () => {
  const transport = driver({ disconnectFailure: { code: 'ECONNRESET' } })
  await assert.rejects(preflightIsolatedDatabase(config(transport)), { code: 'PREFLIGHT_DISCONNECT_FAILED', driverCode: 'ECONNRESET' })
  assert.equal(transport.opened.length, 1)
})
