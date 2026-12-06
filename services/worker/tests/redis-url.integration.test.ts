import { describe, expect, it } from 'vitest'
import { Queue, Worker } from 'bullmq'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type TLSSocket } from 'node:tls'
import { connect, type Socket } from 'node:net'
import { once } from 'node:events'
import { getRedisConnectionOptions } from '../src/queue-registry'

const redisUrl = process.env.REDIS_URL
const enabled = process.env.STUVIN_REDIS_INTEGRATION === 'true'
interface RedisTransport {
  call(command: string, ...args: string[]): Promise<unknown>
  ping(): Promise<string>
  stream: TLSSocket
  options: { db?: number }
}
if (enabled) {
  const url = new URL(redisUrl ?? '')
  if (url.protocol !== 'redis:' || !['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '6388') {
    throw new Error('Redis certification requires the dedicated loopback test Redis on port 6388')
  }
}

describe.skipIf(!enabled)('Worker Redis URL over real BullMQ connections', () => {
  it('uses the requested database and decoded ACL credentials for producer and worker', async () => {
    const suffix = randomUUID().replaceAll('-', '')
    const queueName = `stuvin-url-${suffix}`
    const username = `stuvin_user_${suffix}`, password = `pass:@+%/${suffix}`
    const admin = new Queue(queueName, { connection: getRedisConnectionOptions(redisUrl) })
    let selected: Queue | undefined
    let worker: Worker | undefined
    let other: Queue | undefined
    try {
      // BullMQ's adapter forwards ioredis transport commands at runtime.
      const client = await admin.client as unknown as RedisTransport
      await client.call('ACL', 'SETUSER', username, 'on', `>${password}`, '~*', '&*', '+@all')
      const url = new URL(redisUrl!)
      url.username = encodeURIComponent(username); url.password = encodeURIComponent(password); url.pathname = '/12'
      const connection = getRedisConnectionOptions(url.toString())
      selected = new Queue(queueName, { connection })
      const otherUrl = new URL(redisUrl!)
      otherUrl.pathname = '/13'
      other = new Queue(queueName, { connection: getRedisConnectionOptions(otherUrl.toString()) })
      const job = await selected.add('private-class', { capacity: 4 }, { jobId: suffix })
      const selectedClient = await selected.client as unknown as RedisTransport
      expect(await selectedClient.call('ACL', 'WHOAMI')).toBe(username)
      expect(await other.getJob(job.id!)).toBeUndefined()
      expect(await admin.getJob(job.id!)).toBeUndefined()
      worker = new Worker(queueName, async item => {
        expect(item.data.capacity).toBe(4)
        return { capacity: item.data.capacity, processed: true }
      }, { connection })
      const [completed, result] = await once(worker, 'completed', { signal: AbortSignal.timeout(10_000) })
      expect(completed.id).toBe(job.id)
      expect(result).toEqual({ capacity: 4, processed: true })
      expect((await selected.getJob(job.id!))?.returnvalue).toEqual(result)
      expect(await other.getJob(job.id!)).toBeUndefined()
    } finally {
      await worker?.close()
      await selected?.obliterate({ force: true })
      await Promise.allSettled([selected?.close(), other?.close()])
      const client = await admin.client as unknown as RedisTransport
      await client.call('ACL', 'DELUSER', username)
      await admin.close()
    }
  }, 20_000)

  it('uses actual TLS, verifies the certificate and routes commands to the requested Redis database', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stuvin-redis-tls-'))
    const sockets = new Set<Socket | TLSSocket>()
    const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem')
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=STUVIN test Redis',
      '-addext', 'subjectAltName=IP:127.0.0.1',
    ], { stdio: 'ignore', timeout: 10_000 })
    const proxy = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, socket => {
      sockets.add(socket); socket.once('close', () => sockets.delete(socket))
      const upstream = connect({ host: '127.0.0.1', port: 6388 })
      sockets.add(upstream); upstream.once('close', () => sockets.delete(upstream))
      socket.on('error', () => upstream.destroy())
      upstream.on('error', () => socket.destroy())
      socket.once('close', () => upstream.destroy())
      upstream.once('close', () => socket.destroy())
      socket.pipe(upstream).pipe(socket)
    })
    proxy.on('tlsClientError', () => {})
    let queue: Queue | undefined, untrusted: Queue | undefined
    try {
      proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening')
      const address = proxy.address()
      if (!address || typeof address === 'string') throw new Error('TLS listener unavailable')
      const connection = getRedisConnectionOptions(`rediss://127.0.0.1:${address.port}/14`)
      const name = `stuvin-tls-${randomUUID()}`
      queue = new Queue(name, {
        connection: { ...connection, tls: { rejectUnauthorized: true, ca: readFileSync(cert) } },
      })
      const client = await queue.client as unknown as RedisTransport
      expect(await client.ping()).toBe('PONG')
      expect(client.options.db).toBe(14)
      expect(client.stream.encrypted).toBe(true)
      expect(client.stream.authorized).toBe(true)
      const job = await queue.add('tls-verification', { brand: 'STUVIN' })
      expect((await queue.getJob(job.id!))?.data.brand).toBe('STUVIN')

      untrusted = new Queue(`${name}-untrusted`, {
        connection: { ...connection, retryStrategy: () => null, connectTimeout: 1_000 },
      })
      untrusted.on('error', () => {})
      await expect(untrusted.waitUntilReady()).rejects.toThrow(/self.signed|certificate|Connection is closed/i)
    } finally {
      await queue?.obliterate({ force: true })
      await Promise.allSettled([queue?.close(), untrusted?.close()])
      for (const socket of sockets) socket.destroy()
      await new Promise<void>(resolve => proxy.close(() => resolve()))
      rmSync(dir, { recursive: true, force: true })
    }
  }, 20_000)
})
