/**
 * Demo data must never be written to a production or shared development database.
 * The confirmation must name the exact isolated database selected in DATABASE_URL.
 */
export function assertDemoSeedSafe(env: NodeJS.ProcessEnv = process.env): string {
  if (env.NODE_ENV === 'production') {
    throw new Error('DEMO SEED ABORTED: demo data is forbidden in production')
  }

  const rawUrl = env.DATABASE_URL
  if (!rawUrl) {
    throw new Error('DEMO SEED ABORTED: DATABASE_URL is required')
  }

  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new Error('DEMO SEED ABORTED: DATABASE_URL is invalid')
  }

  const database = decodeURIComponent(url.pathname.slice(1))
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  const isolatedName = database === 'stuvin_e2e' || /^stuvin_(?:demo|web_gate|seed)_[a-z0-9_]+$/.test(database)
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !localHost || !isolatedName) {
    throw new Error('DEMO SEED ABORTED: use a local isolated demo, Web gate, seed, or CI E2E database')
  }
  if (env.STUVIN_DEMO_SEED_CONFIRM !== database) {
    throw new Error(`DEMO SEED ABORTED: set STUVIN_DEMO_SEED_CONFIRM=${database} to confirm this isolated database`)
  }
  return database
}
