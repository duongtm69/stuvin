const roles = [
  { key: 'DATABASE_URL', role: 'stuvin' },
  { key: 'APP_DATABASE_URL', role: 'stuvin_app' },
  { key: 'PLATFORM_DATABASE_URL', role: 'stuvin_platform_admin' },
]
const allowedParameters = new Set(['schema', 'connection_limit', 'pool_timeout', 'connect_timeout'])

export class IsolatedDatabasePreflightError extends Error {
  constructor(code, role = undefined, driverCode = undefined) {
    super(code)
    this.name = 'IsolatedDatabasePreflightError'
    this.code = code
    this.role = role
    this.driverCode = driverCode
  }
}

/** Consume only runner options, retaining the original package/Vitest argument vector. */
export function readPreflightOptions(args) {
  const remaining = [...args]
  let ownership
  while (remaining[0]?.startsWith('--database-ownership=')) {
    if (ownership !== undefined) throw new IsolatedDatabasePreflightError('PREFLIGHT_DUPLICATE_OWNERSHIP')
    ownership = remaining.shift().slice('--database-ownership='.length)
  }
  return { ownership, testFiles: remaining }
}

function driverCode(error) {
  const value = error?.errorCode ?? error?.code
  return typeof value === 'string' && /^(?:P\d{4}|E[A-Z0-9_]{1,50})$/.test(value) ? value : undefined
}

export function preflightFailure(error, database) {
  const known = error instanceof IsolatedDatabasePreflightError
  return { phase: 'database-preflight', status: 'failed',
    database: /^stuvin_web_gate_[a-z0-9_]{1,47}$/.test(database ?? '') ? database : undefined,
    code: known && /^PREFLIGHT_[A-Z_]+$/.test(error.code) ? error.code : 'PREFLIGHT_UNEXPECTED_FAILURE',
    role: known && roles.some(item => item.role === error.role) ? error.role : undefined,
    driverCode: known ? driverCode({ code: error.driverCode }) : undefined,
    vitestStarted: false, sourceDatabaseConnectionRequested: false }
}

/** Planning never connects. The caller must supply URLs already rewritten to the owned clone. */
export function prepareDatabasePreflight(env, database, ownership, expectedPlatformBypassRls) {
  if (typeof database !== 'string' || database.length > 63 || !/^stuvin_web_gate_[a-z0-9_]+$/.test(database)) {
    throw new IsolatedDatabasePreflightError('PREFLIGHT_DATABASE_INVALID')
  }
  if (typeof ownership !== 'string' || ownership.length > 600 || !ownership.startsWith('STUVIN isolated ') || /[\r\n\0]/.test(ownership)) {
    throw new IsolatedDatabasePreflightError('PREFLIGHT_EXACT_OWNERSHIP_REQUIRED')
  }
  if (typeof expectedPlatformBypassRls !== 'boolean') throw new IsolatedDatabasePreflightError('PREFLIGHT_PLATFORM_POLICY_REQUIRED')
  return roles.map(({ key, role }) => {
    let url, username
    try { url = new URL(env[key]); username = decodeURIComponent(url.username) } catch { throw new IsolatedDatabasePreflightError('PREFLIGHT_URL_INVALID', role) }
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || username !== role
      || !['localhost', '127.0.0.1'].includes(url.hostname) || url.port !== '5434' || url.pathname !== `/${database}` || url.hash
      || url.searchParams.getAll('schema').some(schema => schema !== 'public')
      || [...url.searchParams.keys()].some(key => !allowedParameters.has(key))) throw new IsolatedDatabasePreflightError('PREFLIGHT_URL_INVALID', role)
    // Probe caps affect a private URL copy. Actual test URLs/pool limits/deadlines stay untouched.
    url.searchParams.set('connection_limit', '1')
    url.searchParams.set('connect_timeout', '3')
    url.searchParams.set('pool_timeout', '3')
    return { role, url: url.toString(), database, ownership,
      expectedBypassRls: role === 'stuvin_app' ? false : role === 'stuvin_platform_admin' ? expectedPlatformBypassRls : undefined }
  })
}

/** One read-only connection per role, sequentially, in the runner's execution context. */
export async function preflightIsolatedDatabase({ env, database, ownership, expectedPlatformBypassRls, createClient }) {
  const plans = prepareDatabasePreflight(env, database, ownership, expectedPlatformBypassRls)
  const evidence = []
  for (const plan of plans) {
    let client, failure
    try {
      client = createClient(plan.url)
      const identity = await client.$transaction(async tx => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`
        const rows = await tx.$queryRaw`SELECT current_database() AS database,current_user AS role,
          shobj_description(d.oid,'pg_database') AS ownership,r.rolsuper,r.rolbypassrls,
          current_setting('transaction_read_only') AS readonly
          FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()`
        if (rows.length !== 1 || rows[0].database !== plan.database || rows[0].role !== plan.role || rows[0].ownership !== plan.ownership) {
          throw new IsolatedDatabasePreflightError('PREFLIGHT_IDENTITY_MISMATCH', plan.role)
        }
        const row = rows[0]
        if (row.readonly !== 'on') throw new IsolatedDatabasePreflightError('PREFLIGHT_TRANSACTION_NOT_READONLY', plan.role)
        if (plan.role !== 'stuvin' && (row.rolsuper !== false || row.rolbypassrls !== plan.expectedBypassRls)) {
          throw new IsolatedDatabasePreflightError('PREFLIGHT_ROLE_PRIVILEGES_MISMATCH', plan.role)
        }
        return { role: plan.role, superuser: row.rolsuper, bypassRls: row.rolbypassrls, ownershipVerified: true, readonly: true }
      }, { maxWait: 3000, timeout: 5000 })
      evidence.push(identity)
    } catch (error) {
      failure = error instanceof IsolatedDatabasePreflightError ? error
        : new IsolatedDatabasePreflightError('PREFLIGHT_CONNECTION_FAILED', plan.role, driverCode(error))
    } finally {
      if (client) {
        try { await client.$disconnect() }
        catch (error) { failure ??= new IsolatedDatabasePreflightError('PREFLIGHT_DISCONNECT_FAILED', plan.role, driverCode(error)) }
      }
    }
    if (failure) throw failure
  }
  return { phase: 'database-preflight', status: 'passed', database, roles: evidence,
    platformBypassIsExplicitFixturePolicy: expectedPlatformBypassRls,
    leastPrivilegeCertified: false, vitestStarted: false, sourceDatabaseConnected: false }
}
