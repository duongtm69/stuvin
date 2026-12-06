import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { BrowserContext } from '@playwright/test'
import { platformPrisma as db } from '@stuvin/db'
import { z } from 'zod'

const attestationSchema = z.object({
  kind: z.literal('STUVIN_ISOLATED_TASKS_BROWSER_V1'),
  runId: z.string().regex(/^[a-f0-9]{32}$/),
  database: z.string().regex(/^stuvin_web_gate_tasks_[a-z0-9_]+$/),
  databaseHost: z.string().regex(/^(localhost|127\.0\.0\.1):\d+$/),
  databaseOwnership: z.string().min(1).max(200),
  origin: z.string().url(),
  port: z.number().int().min(1024).max(65535),
  expiresAt: z.string().datetime(),
  exclusiveDatabase: z.literal(true),
  exclusiveServer: z.literal(true),
  authRateLimitBaselineCount: z.literal(0),
  ownerStopsServerBeforeCleanup: z.literal(true),
  ownerCleansAuthRateLimits: z.literal(true),
  ownerVerifiesAllTableHashes: z.literal(true),
}).strict()

/**
 * The outer owner runner must allocate an exclusive empty clone/server and pass
 * STUVIN_TASKS_BROWSER_FIXTURE pointing to this schema in a private 0600 file.
 * databaseOwnership must equal `STUVIN isolated Tasks browser ${runId}` and the
 * PostgreSQL database comment. Fixtures use tasks_browser_org_${runId} and
 * tasks_browser_admin_${runId}, allowing exact recovery if this process exits.
 *
 * The runner must capture every table hash before setup, stop its Web server
 * before global cleanup, clean only its exact observed auth-rate rows with CAS,
 * and verify every baseline hash before committing cleanup. Auth rate limits
 * have no tenant FK; tenant cleanup below deliberately cannot remove them.
 * A boolean flag or a generic stuvin_web_gate_* database is insufficient.
 */
function loadOwnerAttestation() {
  const file = process.env.STUVIN_TASKS_BROWSER_FIXTURE
  if (!file) throw new Error('STUVIN Tasks browser fixture requires its exclusive owner-runner attestation')
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192 || (stat.mode & 0o777) !== 0o600
    || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error('STUVIN Tasks owner attestation must be a private, bounded regular file')
  }
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const opened = fstatSync(descriptor)
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size > 8192
      || (opened.mode & 0o777) !== 0o600 || (process.getuid && opened.uid !== process.getuid())) {
      throw new Error('STUVIN Tasks owner attestation changed while opening')
    }
    const content = readFileSync(descriptor, 'utf8')
    if (Buffer.byteLength(content, 'utf8') > 8192) throw new Error('STUVIN Tasks owner attestation exceeds its size limit')
    let attestation: z.infer<typeof attestationSchema>
    try { attestation = attestationSchema.parse(JSON.parse(content)) } catch {
      throw new Error('STUVIN Tasks owner attestation does not match its required schema')
    }
    const expiresAt = Date.parse(attestation.expiresAt)
    if (expiresAt <= Date.now() || expiresAt > Date.now() + 3600000
      || attestation.databaseOwnership !== `STUVIN isolated Tasks browser ${attestation.runId}`) {
      throw new Error('STUVIN Tasks owner attestation is expired or lacks exact ownership')
    }
    return attestation
  } finally { closeSync(descriptor) }
}

function isolatedConfiguration() {
  if (process.env.TEST_USE_APP_ROLE !== 'true' || process.env.STUVIN_TEST_SERVER_ENV !== 'production') {
    throw new Error('STUVIN Tasks browser fixture requires the isolated production runner')
  }
  const attestation = loadOwnerAttestation()
  const origin = new URL(attestation.origin)
  if (String(attestation.port) !== process.env.STUVIN_TEST_SERVER_PORT || origin.protocol !== 'http:'
    || !['localhost', '127.0.0.1'].includes(origin.hostname) || origin.port !== String(attestation.port)
    || origin.origin !== attestation.origin || origin.username || origin.password) {
    throw new Error('STUVIN Tasks browser fixture requires its attested isolated server origin')
  }
  const roles = { DATABASE_URL: 'stuvin', APP_DATABASE_URL: 'stuvin_app', PLATFORM_DATABASE_URL: 'stuvin_platform_admin' }
  const urls = Object.entries(roles).map(([key, role]) => {
    const url = new URL(process.env[key] ?? '')
    if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') throw new Error('STUVIN Tasks fixture requires PostgreSQL')
    if (decodeURIComponent(url.username) !== role || !['localhost', '127.0.0.1'].includes(url.hostname)
      || !/^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)) {
      throw new Error('STUVIN Tasks fixture requires isolated local PostgreSQL roles')
    }
    return url
  })
  if (!urls.every(url => url.host === attestation.databaseHost && url.pathname === '/' + attestation.database)) {
    throw new Error('STUVIN Tasks fixture database roles must select the attested exclusive clone')
  }
  return attestation
}

export function tasksBrowserFixtureEnabled(): boolean {
  try { isolatedConfiguration(); return true } catch { return false }
}

/** Test-only seeded account; authentication and all task commands use the real HTTP application. */
export function createTasksBrowserFixture() {
  let configuration: ReturnType<typeof isolatedConfiguration> | undefined
  try { configuration = isolatedConfiguration() } catch { /* Discovery remains safe without owner-runner resources. */ }
  const nonce = configuration?.runId ?? randomUUID().replaceAll('-', '')
  const organizationId = `tasks_browser_org_${nonce}`
  const slug = `tasks-browser-${nonce}`
  const userId = `tasks_browser_admin_${nonce}`
  const email = `${userId}@example.invalid`
  const password = `STUVIN-${randomUUID()}`
  let pendingSetup: Promise<void> | undefined

  function assertConfiguration() {
    const current = isolatedConfiguration()
    if (current.runId !== nonce || (configuration && (current.origin !== configuration.origin || current.database !== configuration.database
      || current.databaseHost !== configuration.databaseHost || current.databaseOwnership !== configuration.databaseOwnership))) {
      throw new Error('STUVIN Tasks fixture configuration changed during the run')
    }
    return current
  }

  async function buildFixture() {
    configuration = assertConfiguration()
    const bcrypt = createRequire(new URL('../../../../packages/auth/package.json', import.meta.url))('bcryptjs') as {
      hash(value: string, rounds: number): Promise<string>
    }
    const hash = await bcrypt.hash(password, 10)
    const now = new Date(), end = new Date(now.getTime() + 14 * 86400000)
    // Commit the graph together so failed setup cannot leave a partial studio.
    await db.$transaction(async (tx) => {
      const identity = await tx.$queryRaw<Array<{ database: string; ownership: string | null }>>`
        SELECT current_database() AS database,shobj_description(oid,'pg_database') AS ownership
        FROM pg_database WHERE datname=current_database()
      `
      if (identity.length !== 1 || identity[0]?.database !== configuration!.database
        || identity[0]?.ownership !== configuration!.databaseOwnership || await tx.authRateLimit.count() !== 0
        || await tx.user.count() !== 0) {
        throw new Error('STUVIN Tasks browser fixture requires its exclusive empty clone and zero auth-rate baseline')
      }
      await tx.organization.create({ data: {
        id: organizationId, slug, name: 'STUVIN Tasks Browser Studio', timezone: 'Asia/Ho_Chi_Minh',
        planTier: 'PRO', onboardingCompleted: true,
      } })
      await tx.platformSubscription.create({ data: {
        organizationId, planTier: 'PRO', billingCycle: 'MONTHLY', status: 'TRIAL',
        currentPeriodStart: now, currentPeriodEnd: end, trialEndsAt: end,
      } })
      await tx.user.create({ data: {
        id: userId, email, name: 'STUVIN Tasks Browser Administrator', emailVerified: true,
        accounts: { create: { providerId: 'credential', accountId: userId, password: hash } },
      } })
      await tx.membership.create({ data: { organizationId, userId, role: 'ADMIN' } })
    })
  }

  function setup() {
    pendingSetup ??= buildFixture()
    return pendingSetup
  }

  async function signIn(context: BrowserContext) {
    await setup()
    const { origin } = assertConfiguration()
    await context.setExtraHTTPHeaders({ 'x-tenant-slug': slug })
    await context.addCookies([{ name: 'stuvin_locale', value: 'vi', url: origin }])
    const response = await context.request.post(`${origin}/api/auth/sign-in/email`, {
      headers: { Origin: origin }, data: { email, password },
    })
    if (response.status() !== 200) throw new Error(`STUVIN Tasks fixture sign-in failed with HTTP ${response.status()}`)
  }

  async function cleanup() {
    if (!pendingSetup) return
    await pendingSetup.catch(() => {})
    assertConfiguration()
    await db.$transaction(async (tx) => {
      const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { slug: true } })
      if (!organization) return
      if (organization.slug !== slug) throw new Error('STUVIN Tasks fixture ownership mismatch')
      // Exact generated tenant owns every task in this run, including a POST whose response was lost.
      await tx.staffTask.deleteMany({ where: { organizationId } })
      await tx.auditLogBusiness.deleteMany({ where: { organizationId, actorId: userId } })
      await tx.platformSubscription.deleteMany({ where: { organizationId } })
      await tx.membership.deleteMany({ where: { organizationId, userId } })
      await tx.user.deleteMany({ where: { id: userId, email } })
      await tx.organization.deleteMany({ where: { id: organizationId, slug } })
    })
  }

  return {
    nonce, organizationId, setup, signIn, cleanup,
    get origin() {
      if (!configuration) throw new Error('STUVIN Tasks fixture must be set up before use')
      return configuration.origin
    },
  }
}
