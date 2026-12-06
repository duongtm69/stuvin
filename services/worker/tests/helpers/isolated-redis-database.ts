import { randomUUID } from 'node:crypto'
import { RedisConnection } from 'bullmq'
import { getRedisConnectionOptions } from '../../src/queue-registry'

export const REDIS_FIXTURE_OWNER_KEY = 'stuvin:test:worker-bootstrap:owner'

export interface RedisFixtureDatabase {
  readonly url: string
  readonly database: number
  release(): Promise<void>
}

interface RedisCommands {
  call(command: string, ...args: string[]): Promise<unknown>
}

// The reservation has no expiry: a suspended test must not lose ownership while
// its workers can still resume. An interrupted run leaves evidence for inspection.
const claimEmptyDatabase = `
  if redis.call('DBSIZE') ~= 0 then return 0 end
  redis.call('SET', KEYS[1], ARGV[1])
  return 1
`
const releaseEmptyDatabase = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return -1 end
  if redis.call('DBSIZE') ~= 1 then return -2 end
  redis.call('DEL', KEYS[1])
  return 1
`

/** Claim a genuinely empty database without consuming or erasing existing jobs. */
export async function acquireRedisFixtureDatabase(
  sourceUrl: string | undefined,
): Promise<RedisFixtureDatabase> {
  let original: URL
  try {
    original = new URL(sourceUrl ?? '')
  } catch {
    throw new Error('Redis fixtures require the dedicated loopback test Redis on port 6388')
  }
  if (
    original.protocol !== 'redis:' ||
    !['127.0.0.1', 'localhost'].includes(original.hostname) ||
    original.port !== '6388'
  ) {
    throw new Error('Redis fixtures require the dedicated loopback test Redis on port 6388')
  }
  const originalDatabase = getRedisConnectionOptions(original.toString()).db ?? 0
  const owner = randomUUID()

  for (let database = 15; database >= 1; database--) {
    if (database === originalDatabase) continue
    const selected = new URL(original)
    selected.pathname = `/${database}`
    const url = selected.toString()
    const connection = new RedisConnection(getRedisConnectionOptions(url))
    let claimed = false
    try {
      const client = await connection.client as unknown as RedisCommands
      const result = await client.call('EVAL', claimEmptyDatabase, '1', REDIS_FIXTURE_OWNER_KEY, owner)
      if (result !== 0 && result !== 1) throw new Error('Unexpected Redis fixture reservation result')
      claimed = result === 1
    } finally {
      await connection.close()
    }
    if (!claimed) continue

    let releaseWork: Promise<void> | undefined
    async function releaseOnce(): Promise<void> {
      const connection = new RedisConnection(getRedisConnectionOptions(url))
      try {
        const client = await connection.client as unknown as RedisCommands
        const result = await client.call('EVAL', releaseEmptyDatabase, '1', REDIS_FIXTURE_OWNER_KEY, owner)
        if (result === -1) throw new Error('Redis fixture database ownership changed; no keys were deleted')
        if (result === -2) throw new Error('Redis fixture still contains keys; close workers and remove its own queues first')
        if (result !== 1) throw new Error('Unexpected Redis fixture release result')
      } finally {
        await connection.close()
      }
    }
    return {
      url,
      database,
      release() {
        if (!releaseWork) {
          releaseWork = releaseOnce().catch(error => {
            releaseWork = undefined
            throw error
          })
        }
        return releaseWork
      },
    }
  }
  throw new Error('No empty isolated Redis database is available; existing reservations and jobs were preserved')
}
