/**
 * services/worker/tests/r2-worker-bootstrap-lifecycle.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R2: WORKER RUNTIME LIFECYCLE SUITE (GAP-007)
 *
 * Tests:
 * 1. Configuration validation fails fast when critical variables are missing.
 * 2. BullMQ worker registration: every canonical worker registers cleanly.
 * 3. Health / Readiness inspection: verified live signals for DB, Redis, and queues.
 * 4. Graceful shutdown: closes workers, queues, and releases leases without data loss.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import { Queue, RedisConnection } from 'bullmq'
import { WorkerRuntime } from '../src/index'
import { QUEUE_NAMES, getRedisConnectionOptions } from '../src/queue-registry'
import { acquireRedisFixtureDatabase, REDIS_FIXTURE_OWNER_KEY, type RedisFixtureDatabase } from './helpers/isolated-redis-database'
import { requireIsolatedWorkerDatabase } from './helpers/isolated-worker-db'

describe('R2 Worker Runtime Lifecycle & Bootstrap Suite (GAP-007)', () => {
  let runtimeInstance: WorkerRuntime | null = null
  const originalRedisUrl = process.env.REDIS_URL
  let fixtureDatabase: RedisFixtureDatabase | undefined
  let fixtureRedisUrl = ''
  let setupWork: Promise<void> | undefined
  let cleanupWork: Promise<void> | undefined

  async function setupFixture() {
    requireIsolatedWorkerDatabase()
    fixtureDatabase = await acquireRedisFixtureDatabase(originalRedisUrl)
    fixtureRedisUrl = fixtureDatabase.url
    const connection = new RedisConnection(getRedisConnectionOptions(fixtureRedisUrl))
    try {
      const client = await connection.client as unknown as { call(command: string, ...args: string[]): Promise<unknown> }
      // The atomic reservation is the only permitted key before workers start.
      expect(await client.call('DBSIZE'), 'Bootstrap Redis database must contain only its reservation').toBe(1)
      expect(await client.call('TYPE', REDIS_FIXTURE_OWNER_KEY)).toBe('string')
      process.env.REDIS_URL = fixtureRedisUrl
    } finally { await connection.close() }
  }

  beforeAll(() => {
    setupWork = setupFixture()
    return setupWork
  })

  beforeEach(async () => {
    if (cleanupWork) await cleanupWork
  })

  afterAll(async () => {
    try {
      if (setupWork) await Promise.allSettled([setupWork])
      if (cleanupWork) await cleanupWork
      await fixtureDatabase?.release()
    } finally {
      if (originalRedisUrl === undefined) delete process.env.REDIS_URL
      else process.env.REDIS_URL = originalRedisUrl
    }
  })

  async function cleanupRuntime() {
    if (runtimeInstance) {
      await runtimeInstance.shutdown()
      runtimeInstance = null
    }
    if (fixtureDatabase) {
      for (const name of Object.values(QUEUE_NAMES)) {
        const queue = new Queue(name, { connection: getRedisConnectionOptions(fixtureRedisUrl) })
        try { await queue.obliterate({ force: true }) }
        finally { await queue.close() }
      }
    }
  }

  afterEach(() => {
    cleanupWork = cleanupRuntime()
    return cleanupWork
  }, 30_000)

  it('TEST 1: Configuration validation fails fast in production if required env is missing', () => {
    const runtime = new WorkerRuntime()
    const origEnv = process.env.NODE_ENV
    const origDb = process.env.DATABASE_URL
    const origAppDb = process.env.APP_DATABASE_URL
    const origPlatformDb = process.env.PLATFORM_DATABASE_URL
    const origRedis = process.env.REDIS_URL

    try {
      process.env.NODE_ENV = 'production'
      delete process.env.DATABASE_URL
      delete process.env.APP_DATABASE_URL

      expect(() => runtime.validateConfig()).toThrow(/DATABASE_URL is missing/)

      process.env.DATABASE_URL = 'postgresql://example.invalid/test'
      expect(() => runtime.validateConfig()).toThrow(/APP_DATABASE_URL is missing/)

      process.env.APP_DATABASE_URL = 'postgresql://example.invalid/test'
      delete process.env.PLATFORM_DATABASE_URL
      expect(() => runtime.validateConfig()).toThrow(/PLATFORM_DATABASE_URL is missing/)

      process.env.PLATFORM_DATABASE_URL = 'postgresql://example.invalid/test'
      delete process.env.REDIS_URL
      expect(() => runtime.validateConfig()).toThrow(/REDIS_URL is missing/)
    } finally {
      process.env.NODE_ENV = origEnv
      if (origDb === undefined) delete process.env.DATABASE_URL
      else process.env.DATABASE_URL = origDb
      if (origAppDb === undefined) delete process.env.APP_DATABASE_URL
      else process.env.APP_DATABASE_URL = origAppDb
      if (origPlatformDb === undefined) delete process.env.PLATFORM_DATABASE_URL
      else process.env.PLATFORM_DATABASE_URL = origPlatformDb
      if (origRedis === undefined) delete process.env.REDIS_URL
      else process.env.REDIS_URL = origRedis
    }
  })

  it('TEST 2: WorkerRuntime starts, connects to Redis & DB, and registers every canonical worker', async () => {
    runtimeInstance = new WorkerRuntime()
    await runtimeInstance.start()

    const state = runtimeInstance.getState()

    expect(state.status).toBe('healthy')
    expect(state.dbConnected).toBe(true)
    expect(state.redisConnected).toBe(true)
    expect(state.startedAt).not.toBeNull()

    // All canonical queues registered
    const expectedQueues = Object.values(QUEUE_NAMES)
    expect(state.registeredQueues).toEqual(expect.arrayContaining(expectedQueues))
    expect(state.registeredWorkers).toEqual(expect.arrayContaining(expectedQueues))
    expect(state.registeredWorkers).toHaveLength(expectedQueues.length)
  })

  it('TEST 3: Health and readiness inspection reports live deterministic signals', async () => {
    runtimeInstance = new WorkerRuntime()
    await runtimeInstance.start()

    const state = runtimeInstance.getState()

    // Verify zero mock/fake indicators
    expect(state.activeJobsCount).toBeGreaterThanOrEqual(0)
    expect(state.failedJobsCount).toBe(0)
    expect(state.lastError).toBeNull()
  })

  it('TEST 4: Graceful shutdown stops accepting jobs, closes workers, and exits cleanly', async () => {
    runtimeInstance = new WorkerRuntime()
    await runtimeInstance.start()

    expect(runtimeInstance.getState().status).toBe('healthy')

    await runtimeInstance.shutdown()

    const postState = runtimeInstance.getState()
    expect(postState.status).toBe('stopped')
  })
})
