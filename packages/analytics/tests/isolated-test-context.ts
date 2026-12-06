import { PrismaClient } from '@stuvin/db'
import { afterEach, it as register } from 'vitest'

export async function isolatedAnalyticsClient() {
  const keys = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL']
  const roles = ['stuvin', 'stuvin_app', 'stuvin_platform_admin']
  const urls = keys.map(key => new URL(process.env[key] ?? ''))
  if (process.env.TEST_USE_APP_ROLE !== 'true' || !urls.every((url, index) => url.username === roles[index]
    && url.port === '5434' && ['localhost', '127.0.0.1'].includes(url.hostname)
    && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]!.pathname)) {
    throw new Error('Analytics fixtures require matching owned clone URLs and explicit local database roles')
  }
  const db = new PrismaClient({ datasourceUrl: urls[2]!.toString() })
  try {
    const [row] = await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    if (!row?.ownership?.startsWith('STUVIN isolated ')) throw new Error('Owned analytics database required')
    return db
  } catch (error) { await db.$disconnect(); throw error }
}

/** Drain timed-out operations before fixture cleanup or a later case starts. */
export function drainedAnalyticsTest() {
  const pending = new Set<Promise<unknown>>()
  const drain = async () => { while (pending.size) await Promise.allSettled([...pending]) }
  afterEach(drain)
  const track = async <T>(operation: Promise<T>) => {
    pending.add(operation)
    try { return await operation } finally { pending.delete(operation) }
  }
  return { drain, track, it(name: string, run: () => Promise<void>) {
    register(name, context => {
      const previous = [...pending]
      return track(Promise.resolve().then(async () => { await Promise.allSettled(previous); context.signal.throwIfAborted(); await run() }))
    })
  } }
}
