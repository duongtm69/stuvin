/** Check all database roles before a worker fixture can start background jobs. */
export function requireIsolatedWorkerDatabase(): void {
  let database: string | undefined
  for (const [key, role] of [
    ['DATABASE_URL', 'stuvin'],
    ['APP_DATABASE_URL', 'stuvin_app'],
    ['PLATFORM_DATABASE_URL', 'stuvin_platform_admin'],
  ] as const) {
    let url: URL
    try {
      url = new URL(process.env[key] ?? '')
    } catch {
      throw new Error('Worker fixtures require matching isolated local PostgreSQL databases and roles')
    }
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.port !== '5434' ||
      decodeURIComponent(url.username) !== role ||
      !/^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) ||
      (database !== undefined && database !== url.pathname)
    ) {
      throw new Error('Worker fixtures require matching isolated local PostgreSQL databases and roles')
    }
    database = url.pathname
  }
  if (process.env.TEST_USE_APP_ROLE !== 'true') {
    throw new Error('Worker fixtures require the application database role')
  }
}
