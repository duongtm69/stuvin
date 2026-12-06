import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it as register } from 'vitest'
import { RedisConnection } from 'bullmq'
import { getRedisConnectionOptions } from '../src/queue-registry'
import {
  acquireRedisFixtureDatabase,
  REDIS_FIXTURE_OWNER_KEY,
  type RedisFixtureDatabase,
} from './helpers/isolated-redis-database'

interface RedisCommands {
  call(command: string, ...args: string[]): Promise<unknown>
}

async function withClient(url: string, run: (client: RedisCommands) => Promise<void>) {
  const connection = new RedisConnection(getRedisConnectionOptions(url))
  try {
    await run(await connection.client as unknown as RedisCommands)
  } finally {
    await connection.close()
  }
}

const deleteOwnMarker = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  return redis.call('DEL', KEYS[1])
`

describe.skipIf(process.env.STUVIN_REDIS_INTEGRATION !== 'true')('isolated fixture database ownership (real Redis)', () => {
  const pending = new Set<Promise<void>>()
  const it = (name: string, run: () => Promise<void>) => register(name, () => {
    const work = Promise.resolve().then(run)
    pending.add(work)
    return work.finally(() => pending.delete(work))
  })
  afterEach(async () => {
    while (pending.size) await Promise.allSettled([...pending])
  })

  it('allocates separate empty databases to competing owners without consuming existing keys', async () => {
    const first = await acquireRedisFixtureDatabase(process.env.REDIS_URL)
    let second: RedisFixtureDatabase | undefined
    const marker = `fixture-marker-${randomUUID()}`, value = randomUUID()
    try {
      await withClient(first.url, async client => {
        await client.call('SET', marker, value)
        try {
          second = await acquireRedisFixtureDatabase(process.env.REDIS_URL)
          expect(second.database).not.toBe(first.database)
          expect(await client.call('GET', marker)).toBe(value)
          const original = getRedisConnectionOptions(process.env.REDIS_URL).db ?? 0
          expect(first.database).not.toBe(original)
          expect(second.database).not.toBe(original)
          await withClient(second.url, async other => {
            expect(await other.call('DBSIZE')).toBe(1)
            expect(await other.call('GET', marker)).toBeNull()
          })
        } finally {
          await client.call('EVAL', deleteOwnMarker, '1', marker, value)
        }
      })
    } finally {
      try { await second?.release() }
      finally { await first.release() }
    }
  })

  it('retains ownership and all data until its fixture has actually removed its own keys', async () => {
    const fixture = await acquireRedisFixtureDatabase(process.env.REDIS_URL)
    const marker = `fixture-marker-${randomUUID()}`, value = randomUUID()
    try {
      await withClient(fixture.url, async client => {
        await client.call('SET', marker, value)
        try {
          await expect(fixture.release()).rejects.toThrow('still contains keys')
          expect(await client.call('GET', marker)).toBe(value)
          expect(await client.call('TYPE', REDIS_FIXTURE_OWNER_KEY)).toBe('string')
        } finally {
          await client.call('EVAL', deleteOwnMarker, '1', marker, value)
        }
        await Promise.all([fixture.release(), fixture.release()])
        expect(await client.call('DBSIZE')).toBe(0)
      })
    } finally {
      await fixture.release()
    }
  })

  it('refuses to release a database after its owner token changes', async () => {
    const fixture = await acquireRedisFixtureDatabase(process.env.REDIS_URL)
    const otherOwner = randomUUID()
    try {
      await withClient(fixture.url, async client => {
        const originalOwner = await client.call('GET', REDIS_FIXTURE_OWNER_KEY)
        if (typeof originalOwner !== 'string') throw new Error('Fixture owner token is missing')
        await client.call('SET', REDIS_FIXTURE_OWNER_KEY, otherOwner)
        try {
          await expect(fixture.release()).rejects.toThrow('ownership changed')
          expect(await client.call('GET', REDIS_FIXTURE_OWNER_KEY)).toBe(otherOwner)
        } finally {
          await client.call('EVAL', `if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]) return 1`, '1', REDIS_FIXTURE_OWNER_KEY, otherOwner, originalOwner)
        }
      })
    } finally {
      await fixture.release()
    }
  })
})
