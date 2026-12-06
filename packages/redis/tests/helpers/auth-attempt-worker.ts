import Redis from 'ioredis'
import { reserveAuthenticationAttempt, type AuthenticationBucket } from '../../src/auth-attempt-budget.ts'

const buckets = JSON.parse(process.argv[2]!) as AuthenticationBucket[]
const client = new Redis(process.env.REDIS_URL!, { lazyConnect: true, connectTimeout: 500, commandTimeout: 100, maxRetriesPerRequest: 1 })
async function main() {
try {
  await client.connect()
  const results = await Promise.all(Array.from({ length: 4 }, () => reserveAuthenticationAttempt({ buckets, windowMs: 900_000 }, client)))
  process.stdout.write(JSON.stringify({ allowed: results.filter(result => result.allowed).length, node: process.version }) + '\n')
} finally { client.disconnect() }
}
main().catch(error => { console.error(JSON.stringify({ type: error?.name, code: typeof error?.code === 'string' ? error.code : null })); process.exitCode = 1 })
