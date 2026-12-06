import { PrismaClient } from '@prisma/client'
import { Queue } from 'bullmq'
import { getRedisConnectionOptions, QUEUE_NAMES } from './queue-registry'

async function checkDependencies(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && !process.env.PLATFORM_DATABASE_URL) {
    throw new Error('Platform PostgreSQL URL is missing')
  }
  const databaseUrl = process.env.PLATFORM_DATABASE_URL || process.env.DATABASE_URL
  const redisUrl = process.env.REDIS_URL
  if (!databaseUrl) throw new Error('PostgreSQL URL is missing')
  if (!redisUrl) throw new Error('Redis URL is missing')

  const parsedRedisUrl = new URL(redisUrl)
  if (!['redis:', 'rediss:'].includes(parsedRedisUrl.protocol) || !parsedRedisUrl.hostname) {
    throw new Error('Redis URL is invalid')
  }

  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  const queue = new Queue(QUEUE_NAMES.OUTBOX_POLLER, {
    connection: getRedisConnectionOptions(redisUrl),
  })

  try {
    try {
      await db.$queryRaw`SELECT 1`
    } catch {
      throw new Error('PostgreSQL is unavailable')
    }

    try {
      const client = await queue.client
      if (await (client as unknown as { ping(): Promise<string> }).ping() !== 'PONG') {
        throw new Error('Unexpected Redis response')
      }
    } catch {
      throw new Error('Redis is unavailable')
    }
  } finally {
    await Promise.allSettled([db.$disconnect(), queue.disconnect()])
  }
}

const timeout = setTimeout(() => {
  console.error('[worker-health] Dependency probe timed out')
  process.exit(1)
}, 7000)

checkDependencies()
  .catch((error: unknown) => {
    console.error(`[worker-health] ${error instanceof Error ? error.message : 'Dependency probe failed'}`)
    process.exitCode = 1
  })
  .finally(() => clearTimeout(timeout))
