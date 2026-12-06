/**
 * packages/redis/src/redis-client.ts
 *
 * Production Redis Client Singleton with Fast-Fail & Circuit Breaker semantics.
 * Configured specifically for Next.js Node.js Middleware and Server Actions.
 */

import Redis, { type RedisOptions } from 'ioredis'

let redisInstance: Redis | null = null
let isConnected = false
let lastErrorLogTime = 0
const LOG_THROTTLE_MS = 30_000 // Throttled logging to prevent log storms

export interface StuvinRedisConfig {
  url?: string
  connectTimeout?: number
  commandTimeout?: number
}

export function getRedisClient(config?: StuvinRedisConfig): Redis {
  if (redisInstance) {
    return redisInstance
  }

  const redisUrl = config?.url ?? process.env.REDIS_URL ?? 'redis://localhost:6379'
  const options: RedisOptions = {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: config?.connectTimeout ?? 2000,
    commandTimeout: config?.commandTimeout ?? 1000,
    enableReadyCheck: true,
    autoResubscribe: false,
    retryStrategy(times) {
      if (times > 3) {
        return null // Stop retrying after 3 rapid attempts to avoid storm
      }
      return Math.min(times * 100, 1000)
    },
  }

  const client = new Redis(redisUrl, options)

  client.on('connect', () => {
    isConnected = true
  })

  client.on('ready', () => {
    isConnected = true
  })

  client.on('error', (err) => {
    isConnected = false
    const now = Date.now()
    if (now - lastErrorLogTime > LOG_THROTTLE_MS) {
      lastErrorLogTime = now
      console.warn('[Redis] Connection issue (falling back to degraded mode):', err.message)
    }
  })

  client.on('close', () => {
    isConnected = false
  })

  client.on('end', () => {
    isConnected = false
  })

  redisInstance = client
  return redisInstance
}

export function isRedisHealthy(): boolean {
  return isConnected && redisInstance !== null && redisInstance.status === 'ready'
}

export async function closeRedisConnection(): Promise<void> {
  if (redisInstance) {
    try {
      if (redisInstance.status === 'ready' || redisInstance.status === 'connecting') {
        await redisInstance.quit()
      } else {
        redisInstance.disconnect()
      }
    } catch {
      redisInstance.disconnect()
    } finally {
      redisInstance = null
      isConnected = false
    }
  }
}
