/** Real, owned Redis process and TCP; no Redis command/result doubles. */
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer, createConnection } from 'node:net'
import { resolve as resolvePath } from 'node:path'
import Redis from 'ioredis'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { authenticationBucketKey, AuthenticationBudgetUnavailableError, reserveAuthenticationAttempt, releaseAuthenticationAttempt, type AuthenticationBucket } from '../src/auth-attempt-budget.ts'

describe('Shared authentication reservations on an owned real Redis process', () => {
  const run = randomUUID(), keys = new Set<string>(), clients: Redis[] = []
  let sequence = 0
  const bucket = (kind: AuthenticationBucket['kind'] = 'login-source', value = `${run}_${sequence++}`, limit = 5): AuthenticationBucket => {
    const result = { kind, value, limit }; keys.add(authenticationBucketKey(result)); return result
  }
  const reserve = (buckets: AuthenticationBucket[], client = clients[0]!, attemptId?: string, windowMs = 900_000) => reserveAuthenticationAttempt({ buckets, windowMs, ...(attemptId ? { attemptId } : {}) }, client)
  async function allowed(buckets: AuthenticationBucket[], client = clients[0]!, attemptId?: string, windowMs = 900_000) {
    const result = await reserve(buckets, client, attemptId, windowMs)
    expect(result.allowed).toBe(true)
    if (!result.allowed) throw new Error('Expected an actual Redis reservation')
    return result
  }
  beforeAll(async () => {
    const url = new URL(process.env.REDIS_URL ?? '')
    const owned = url.port === process.env.STUVIN_AUTH_REDIS_OWNED_PORT && Boolean(process.env.STUVIN_AUTH_REDIS_OWNED_PID)
    if (process.env.STUVIN_REDIS_INTEGRATION !== 'true' || !['127.0.0.1', 'localhost'].includes(url.hostname)
      || (!owned && url.port !== '6388')
      || url.password || !['', '/0'].includes(url.pathname)) throw new Error('Use owned Redis or the dedicated local integration service on 6388')
    for (let index = 0; index < 2; index++) clients.push(new Redis(url.toString(), { lazyConnect: true, connectTimeout: 500, commandTimeout: 100, maxRetriesPerRequest: 1 }))
    await Promise.all(clients.map(client => client.connect()))
    const info = await clients[0]!.info('server')
    if (owned) expect(info.match(/(?:^|\r?\n)process_id:(\d+)/)?.[1]).toBe(process.env.STUVIN_AUTH_REDIS_OWNED_PID)
    expect(info).toContain('redis_version:7.')
  })
  afterAll(async () => {
    try { if (clients[0]?.status === 'ready' && keys.size) await clients[0].del(...keys) }
    finally { clients.forEach(client => client.disconnect()) }
  })
  it('admits exactly five concurrent attempts across independent connections', async () => {
    const buckets = [bucket(), bucket('login-account')]
    const results = await Promise.all(Array.from({ length: 12 }, (_, index) => reserve(buckets, clients[index % 2]!)))
    expect(results.filter(result => result.allowed)).toHaveLength(5)
    expect(results.filter(result => !result.allowed)).toHaveLength(7)
    for (const item of buckets) { expect(await clients[0]!.zcard(authenticationBucketKey(item))).toBe(5); expect(await clients[0]!.pttl(authenticationBucketKey(item))).toBeGreaterThan(0) }
    expect(results.filter(result => !result.allowed).every(result => result.retryAfterMs > 0)).toBe(true)
  })
  it('does not charge a new account when another required bucket is already full', async () => {
    const source = bucket('login-source', undefined, 1), first = bucket('login-account'), second = bucket('login-account')
    await allowed([source, first]); expect((await reserve([source, second])).allowed).toBe(false)
    expect(await clients[0]!.exists(authenticationBucketKey(second))).toBe(0)
  })
  it('limits one account even when every attempt selects a different source', async () => {
    const account = bucket('login-account')
    for (let index = 0; index < 5; index++) await allowed([bucket(), account])
    const lastSource = bucket()
    expect((await reserve([lastSource, account])).allowed).toBe(false)
    expect(await clients[0]!.exists(authenticationBucketKey(lastSource))).toBe(0)
  })
  it('releases only the successful request while retaining a concurrent failure', async () => {
    const source = bucket(), accountA = bucket('login-account'), accountB = bucket('login-account')
    const successful = await allowed([source, accountA]); await allowed([source, accountB], clients[1]!)
    await releaseAuthenticationAttempt(successful.reservation, clients[1]!)
    expect(await clients[0]!.zcard(authenticationBucketKey(source))).toBe(1)
    expect(await clients[0]!.zcard(authenticationBucketKey(accountB))).toBe(1)
    expect(await clients[0]!.exists(authenticationBucketKey(accountA))).toBe(0)
    await releaseAuthenticationAttempt(successful.reservation, clients[0]!)
    expect(await clients[0]!.zcard(authenticationBucketKey(source))).toBe(1)
  })
  it('replays an EVAL reservation without double charging or refreshing its timestamp', async () => {
    const item = bucket('second-factor', undefined, 1), id = randomUUID()
    const first = await allowed([item], clients[0]!, id), key = authenticationBucketKey(item)
    const score = await clients[0]!.zscore(key, id), ttl = await clients[0]!.pttl(key)
    const replay = await allowed([item], clients[1]!, id)
    expect(replay.reservation.member).toBe(first.reservation.member)
    expect(await clients[0]!.zcard(key)).toBe(1); expect(await clients[0]!.zscore(key, id)).toBe(score)
    expect(await clients[0]!.pttl(key)).toBeLessThanOrEqual(ttl)
  })
  it('expires abandoned attempts according to the real Redis clock', async () => {
    const item = bucket('second-factor', undefined, 1)
    await allowed([item], clients[0]!, undefined, 50)
    expect((await reserve([item], clients[0]!, undefined, 50)).allowed).toBe(false)
    await new Promise(resolve => setTimeout(resolve, 75))
    expect((await reserve([item], clients[1]!, undefined, 50)).allowed).toBe(true)
  })
  it('fails closed when the actual Redis key has the wrong type', async () => {
    const item = bucket(), key = authenticationBucketKey(item)
    await clients[0]!.set(key, 'STUVIN declared corruption fixture')
    await expect(reserve([item])).rejects.toBeInstanceOf(AuthenticationBudgetUnavailableError)
    expect(await clients[0]!.get(key)).toBe('STUVIN declared corruption fixture')
  })
  it('fails closed on an actual transport closure', async () => {
    const fault = createServer(socket => socket.destroy())
    await new Promise<void>(resolve => fault.listen(0, '127.0.0.1', resolve))
    const address = fault.address()
    if (!address || typeof address === 'string') throw new Error('Missing owned TCP port')
    const client = new Redis(`redis://127.0.0.1:${address.port}`, { lazyConnect: true, connectTimeout: 500, commandTimeout: 100, maxRetriesPerRequest: 0, retryStrategy: () => null })
    client.on('error', () => { /* Expected emitter event; returned failure is asserted below. */ })
    try { await expect(reserve([bucket()], client)).rejects.toBeInstanceOf(AuthenticationBudgetUnavailableError) }
    finally { client.disconnect(); await new Promise<void>(resolve => fault.close(() => resolve())) }
  })
  it('recovers the same client after a real transport outage without losing prior failures', async () => {
    const target = new URL(process.env.REDIS_URL!), sockets = new Set<import('node:net').Socket>()
    let available = true
    const relay = createServer(front => {
      if (!available) { front.destroy(); return }
      const back = createConnection({ host: target.hostname, port: Number(target.port) })
      sockets.add(front); sockets.add(back)
      front.on('error', () => back.destroy()); back.on('error', () => front.destroy())
      front.on('close', () => { sockets.delete(front); back.destroy() }); back.on('close', () => { sockets.delete(back); front.destroy() })
      front.pipe(back); back.pipe(front)
    })
    await new Promise<void>(resolve => relay.listen(0, '127.0.0.1', resolve))
    const address = relay.address(); if (!address || typeof address === 'string') throw new Error('Missing recovery relay port')
    const client = new Redis(`redis://127.0.0.1:${address.port}`, { lazyConnect: true, connectTimeout: 500, commandTimeout: 100, maxRetriesPerRequest: 0, retryStrategy: () => null })
    client.on('error', () => { /* Expected outage; calls must fail closed. */ })
    const item = bucket('login-account', undefined, 2)
    try {
      expect((await reserve([item], client)).allowed).toBe(true)
      const ended = new Promise<void>(resolve => client.once('end', resolve))
      available = false; sockets.forEach(socket => socket.destroy()); await ended
      await expect(reserve([item], client)).rejects.toBeInstanceOf(AuthenticationBudgetUnavailableError)
      available = true
      expect((await reserve([item], client)).allowed).toBe(true)
      expect((await reserve([item], client)).allowed).toBe(false)
      expect(await clients[0]!.zcard(authenticationBucketKey(item))).toBe(2)
    } finally { client.disconnect(); sockets.forEach(socket => socket.destroy()); await new Promise<void>(resolve => relay.close(() => resolve())) }
  })
  it('separates cold connection readiness from each bounded Redis command', async () => {
    const target = new URL(process.env.REDIS_URL!), sockets = new Set<import('node:net').Socket>(), timers = new Set<ReturnType<typeof setTimeout>>()
    // Actual TCP relay and Redis replies: each downstream chunk has 150ms latency.
    // INFO and EVAL each fit the 250ms command budget; their combined startup does not.
    const relay = createServer(front => {
      const back = createConnection({ host: target.hostname, port: Number(target.port) })
      sockets.add(front); sockets.add(back)
      front.on('error', () => back.destroy()); back.on('error', () => front.destroy())
      front.on('close', () => { sockets.delete(front); back.destroy() }); back.on('close', () => { sockets.delete(back); front.destroy() })
      front.pipe(back)
      back.on('data', bytes => {
        const timer = setTimeout(() => { timers.delete(timer); if (!front.destroyed) front.write(bytes) }, 150)
        timers.add(timer)
      })
    })
    await new Promise<void>(resolve => relay.listen(0, '127.0.0.1', resolve))
    const address = relay.address(); if (!address || typeof address === 'string') throw new Error('Missing owned latency relay port')
    const client = new Redis(`redis://127.0.0.1:${address.port}`, { lazyConnect: true, connectTimeout: 500, commandTimeout: 250, maxRetriesPerRequest: 0, retryStrategy: () => null })
    client.on('error', () => { /* Error, if any, is asserted by the reservation result. */ })
    try {
      expect(client.status).toBe('wait')
      const budget = await reserve([bucket()], client)
      expect(budget.allowed).toBe(true)
      expect(client.status).toBe('ready')
    } finally {
      client.disconnect(); timers.forEach(clearTimeout); sockets.forEach(socket => socket.destroy())
      await new Promise<void>(resolve => relay.close(() => resolve()))
    }
  })
  it('shares the exact limit across two separate Node processes', async () => {
    const buckets = [bucket(), bucket('login-account')]
    const worker = () => new Promise<number>((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', resolvePath(__dirname, 'helpers/auth-attempt-worker.ts'), JSON.stringify(buckets)], { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
      let output = '', errors = ''
      child.stdout.on('data', bytes => { output += bytes }); child.stderr.on('data', bytes => { errors += bytes })
      child.once('error', reject); child.once('exit', code => {
        try { if (code !== 0) throw new Error('Owned auth worker failed: ' + errors.slice(0, 400)); const result = JSON.parse(output); expect(result.node).toBe(process.version); resolve(result.allowed) } catch (error) { reject(error) }
      })
    })
    const outcomes = await Promise.allSettled([worker(), worker()])
    const results = outcomes.map(result => { if (result.status === 'rejected') throw result.reason; return result.value })
    expect(results.reduce((sum, count) => sum + count, 0)).toBe(5)
    for (const item of buckets) expect(await clients[0]!.zcard(authenticationBucketKey(item))).toBe(5)
  })
  it('keeps sensitive identifiers out of keys and rejects malformed reservations', async () => {
    const item = bucket('login-account', `${run}@example.invalid`), key = authenticationBucketKey(item)
    expect(key).not.toContain('@'); expect(key).not.toContain(run)
    await expect(reserveAuthenticationAttempt({ buckets: [item, item], windowMs: 1000 }, clients[0])).rejects.toBeInstanceOf(TypeError)
    await expect(releaseAuthenticationAttempt({ member: randomUUID(), keys: ['STUVIN-unrelated-key'] }, clients[0])).rejects.toBeInstanceOf(TypeError)
    await expect(reserveAuthenticationAttempt({ buckets: [item], windowMs: 0 }, clients[0])).rejects.toBeInstanceOf(TypeError)
  })
})
