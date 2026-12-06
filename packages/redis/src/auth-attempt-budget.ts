import { createHash, randomUUID } from 'node:crypto'
import type Redis from 'ioredis'
import { getRedisClient } from './redis-client'

export type AuthenticationBucket = {
  kind: 'login-source' | 'login-account' | 'second-factor'
  value: string
  limit: number
}
export type AuthenticationReservation = Readonly<{ member: string; keys: readonly string[] }>
export type AuthenticationBudget =
  | { allowed: false; remaining: 0; retryAfterMs: number }
  | { allowed: true; remaining: number; retryAfterMs: number; reservation: AuthenticationReservation }

export class AuthenticationBudgetUnavailableError extends Error {
  readonly code = 'AUTH_ATTEMPT_BUDGET_UNAVAILABLE'
  constructor(cause: unknown, readonly stage: 'CONNECTION' | 'RESERVATION' | 'RELEASE' = 'RESERVATION') {
    super('Shared authentication budget is unavailable', { cause })
    this.name = 'AuthenticationBudgetUnavailableError'
  }
}

const prefix = 'stuvin:auth:{admin-auth}:'
const kinds = new Set(['login-source', 'login-account', 'second-factor'])
const memberPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/

// A queued EVAL must not spend its command timeout on the initial connection/INFO.
// This coordinates readiness only; all security counters remain exclusively in Redis.
const pendingConnections = new WeakMap<Redis, Promise<void>>()
function readyForAuthentication(client: Redis): Promise<void> {
  if (client.status === 'ready') return Promise.resolve()
  const existing = pendingConnections.get(client)
  if (existing) return existing
  let fail!: (error: unknown) => void, startedConnection = false
  const connect = () => { startedConnection = true; void client.connect().catch(fail) }
  const pending = new Promise<void>((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); client.off('ready', ready); client.off('error', fail); client.off('end', ended) }
    const ready = () => { cleanup(); resolve() }
    fail = error => { cleanup(); reject(error) }
    const ended = () => {
      // A previous failed request may still be closing when this request arrives.
      if (!startedConnection) connect()
      else fail(new Error('Shared authentication Redis connection is closed'))
    }
    const timer = setTimeout(() => fail(new Error('Shared authentication Redis readiness timed out')), client.options.connectTimeout || 500)
    client.once('ready', ready); client.once('error', fail); client.once('end', ended)
  })
  pendingConnections.set(client, pending)
  const settled = () => { pendingConnections.delete(client) }
  void pending.then(settled, settled)
  if (client.status === 'wait' || client.status === 'end') connect()
  return pending
}

/** Strict readiness for authentication counters and temporary 2FA secrets. */
export async function getAuthenticationRedisClient(client: Redis = getRedisClient()): Promise<Redis> {
  await readyForAuthentication(client)
  return client
}

export function authenticationBucketKey(bucket: AuthenticationBucket): string {
  if (!kinds.has(bucket.kind) || typeof bucket.value !== 'string' || !bucket.value || bucket.value.length > 1024
    || !Number.isSafeInteger(bucket.limit) || bucket.limit < 1 || bucket.limit > 1000) throw new TypeError('Invalid authentication bucket')
  return prefix + bucket.kind + ':' + createHash('sha256').update(bucket.value).digest('hex')
}

// A reservation counts while credentials are checked. Failed/abandoned attempts expire naturally.
// One successful request releases only its own member, preserving concurrent failures.
const reserveScript = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local window = tonumber(ARGV[1])
local member = ARGV[2]
local blocked = false
local wait = 0
for i,key in ipairs(KEYS) do
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
  local count = redis.call('ZCARD', key)
  local own = redis.call('ZSCORE', key, member)
  if own then count = count - 1 end
  if count >= tonumber(ARGV[i + 2]) then
    blocked = true
    local first = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    wait = math.max(wait, tonumber(first[2]) + window - now)
  end
end
if blocked then return {0,0,math.max(1,wait)} end
local remaining = 1000
wait = 0
for i,key in ipairs(KEYS) do
  if not redis.call('ZSCORE', key, member) then
    redis.call('ZADD', key, 'NX', now, member)
    redis.call('PEXPIRE', key, window)
  end
  local left = tonumber(ARGV[i + 2]) - redis.call('ZCARD', key)
  remaining = math.min(remaining,left)
  if left == 0 then
    local first = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    wait = math.max(wait,tonumber(first[2]) + window - now)
  end
end
return {1,remaining,math.max(0,wait)}
`
const releaseScript = `
local removed = 0
for _,key in ipairs(KEYS) do removed = removed + redis.call('ZREM',key,ARGV[1]) end
return removed
`

export async function reserveAuthenticationAttempt(input: {
  buckets: AuthenticationBucket[]
  windowMs: number
  attemptId?: string
}, redisClient?: Redis): Promise<AuthenticationBudget> {
  if (!Array.isArray(input.buckets) || input.buckets.length < 1 || input.buckets.length > 8
    || !Number.isSafeInteger(input.windowMs) || input.windowMs < 1 || input.windowMs > 86_400_000) throw new TypeError('Invalid authentication budget')
  const keys = input.buckets.map(authenticationBucketKey), member = input.attemptId ?? randomUUID()
  if (new Set(keys).size !== keys.length || !memberPattern.test(member)) throw new TypeError('Invalid authentication reservation')
  let stage: AuthenticationBudgetUnavailableError['stage'] = 'CONNECTION'
  try {
    const client = await getAuthenticationRedisClient(redisClient)
    stage = 'RESERVATION'
    const result = await client.eval(reserveScript, keys.length, ...keys, input.windowMs, member, ...input.buckets.map(bucket => bucket.limit))
    if (!Array.isArray(result) || result.length !== 3) throw new Error('Invalid shared authentication budget response')
    const [allowed, remaining, retryAfterMs]: unknown[] = result
    if ((allowed !== 0 && allowed !== 1) || typeof remaining !== 'number' || typeof retryAfterMs !== 'number'
      || !Number.isSafeInteger(remaining) || remaining < 0 || remaining > 1000
      || !Number.isSafeInteger(retryAfterMs) || retryAfterMs < 0 || retryAfterMs > input.windowMs
      || (allowed === 0 && (remaining !== 0 || retryAfterMs < 1))) throw new Error('Invalid shared authentication budget response')
    if (allowed === 0) return { allowed: false, remaining: 0, retryAfterMs }
    return { allowed: true, remaining, retryAfterMs, reservation: Object.freeze({ member, keys: Object.freeze(keys) }) }
  } catch (cause) { throw new AuthenticationBudgetUnavailableError(cause, stage) }
}

export async function releaseAuthenticationAttempt(reservation: AuthenticationReservation, redisClient?: Redis): Promise<void> {
  if (!memberPattern.test(reservation.member) || reservation.keys.length < 1 || reservation.keys.length > 8
    || reservation.keys.some(key => !/^stuvin:auth:\{admin-auth\}:(login-source|login-account|second-factor):[a-f0-9]{64}$/.test(key))) throw new TypeError('Invalid authentication reservation')
  let stage: AuthenticationBudgetUnavailableError['stage'] = 'CONNECTION'
  try {
    const client = await getAuthenticationRedisClient(redisClient)
    stage = 'RELEASE'
    const removed = await client.eval(releaseScript, reservation.keys.length, ...reservation.keys, reservation.member)
    if (!Number.isSafeInteger(removed) || Number(removed) < 0 || Number(removed) > reservation.keys.length) throw new Error('Invalid shared authentication release response')
  } catch (cause) { throw new AuthenticationBudgetUnavailableError(cause, stage) }
}
