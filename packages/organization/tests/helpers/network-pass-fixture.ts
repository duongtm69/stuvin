import { createHmac, randomUUID } from 'node:crypto'
import { PrismaClient, Prisma } from '@stuvin/db'
import { it as register } from 'vitest'
import { NetworkPassAgreementService } from '../../src/network-pass-agreement.service'
import { NetworkPassAgreementRepository } from '../../src/network-pass-agreement.repository'

/** Proposal for an owner-allocated fresh schema133 clone. Never points at a source database. */
export const networkC1Database = 'stuvin_web_gate_network_c1_20261028_19'
export const networkC1Ownership = 'STUVIN isolated network C1 run 2026-10-28-19; schema133; owned upgrade clone only'
export const networkC1Selected = process.env.STUVIN_NETWORK_C1_NATIVE === 'true'
const connectionKeys = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'] as const
const namespace = () => `network_c1_${randomUUID().replaceAll('-', '')}`

export function createNetworkPassFixture() {
  const prefix = namespace(), organizationIds = [0, 1, 2].map(index => `${prefix}_org_${index}`)
  const userIds = [0, 1, 2].map(index => `${prefix}_user_${index}`)
  const sessionIds = userIds.map(id => `${id}_session`), tokens = userIds.map(() => randomUUID())
  const legacyNetworkId = `${prefix}_legacy_network`, legacyPassId = `${prefix}_legacy_pass`, customerId = `${prefix}_customer`
  const authorities = userIds.map((actorId, index) => ({ organizationId: organizationIds[index]!, actorId, sessionId: sessionIds[index]! }))
  let owner: PrismaClient | undefined, app: PrismaClient | undefined, ready = false
  let service: NetworkPassAgreementService
  const pending = new Set<Promise<unknown>>()
  const track = async <T>(promise: Promise<T>) => { pending.add(promise); try { return await promise } finally { pending.delete(promise) } }
  const drain = async () => { while (pending.size) await Promise.allSettled([...pending]) }
  const afterPending = <T>(run: () => Promise<T>, signal?: AbortSignal) => {
    const previous = [...pending]
    return track(Promise.resolve().then(async () => { await Promise.allSettled(previous); signal?.throwIfAborted(); return run() }))
  }
  function configuration() {
    if (!networkC1Selected || process.env.TEST_USE_APP_ROLE !== 'true') throw new Error('STUVIN C1 requires explicit native allocation')
    const urls = connectionKeys.map(key => new URL(process.env[key] ?? ''))
    if (!urls.every((url, index) => url.username === ['stuvin', 'stuvin_app', 'stuvin_platform_admin'][index]
      && ['postgres:', 'postgresql:'].includes(url.protocol) && ['127.0.0.1', 'localhost'].includes(url.hostname)
      && url.host === urls[0]!.host && url.port === '5434' && url.pathname === `/${networkC1Database}`
      && [...url.searchParams.keys()].every(key => ['schema', 'connection_limit', 'pool_timeout', 'connect_timeout'].includes(key))
      && url.searchParams.getAll('schema').every(value => value === 'public') && !url.hash)) {
      throw new Error('STUVIN C1 fixtures require their exact approved clone and explicit owner/app/platform roles')
    }
    return urls
  }
  async function assertOwnership() {
    configuration()
    const actual = await owner!.$queryRaw<Array<{ database: string; role: string; ownership: string | null }>>`
      SELECT current_database() AS database,current_user AS role,shobj_description(oid,'pg_database') AS ownership
      FROM pg_database WHERE datname=current_database()`
    if (JSON.stringify(actual) !== JSON.stringify([{ database: networkC1Database, role: 'stuvin', ownership: networkC1Ownership }])) {
      throw new Error('STUVIN C1 fixture clone ownership changed')
    }
    const [migrations] = await owner!.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
    if (migrations?.count !== 134) throw new Error('STUVIN C1 native fixtures require schema134')
  }
  async function setup() {
    const urls = configuration()
    owner = new PrismaClient({ datasourceUrl: urls[0]!.toString() })
    app = new PrismaClient({ datasourceUrl: urls[1]!.toString() })
    await assertOwnership()
    const [role] = await app.$queryRaw<Array<{ role: string; bypass: boolean }>>`SELECT current_user AS role,(rolsuper OR rolbypassrls) AS bypass FROM pg_roles WHERE rolname=current_user`
    if (!role || role.role !== 'stuvin_app' || role.bypass) throw new Error('STUVIN C1 runtime role must not bypass RLS')
    await owner.$transaction(async tx => {
      await tx.organization.createMany({ data: organizationIds.map(id => ({ id, slug: id, name: 'STUVIN network C1 fixture', planTier: 'SCALE' })) })
      await tx.user.createMany({ data: userIds.map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN network C1 operator', emailVerified: true })) })
      await tx.membership.createMany({ data: authorities.map(a => ({ organizationId: a.organizationId, userId: a.actorId, role: 'ADMIN' as const })) })
      await tx.membership.create({ data: { organizationId: organizationIds[0]!, userId: userIds[1]!, role: 'ADMIN' } })
      await tx.session.createMany({ data: authorities.map((a, index) => ({ id: a.sessionId, userId: a.actorId, token: tokens[index]!, expiresAt: new Date(Date.now() + 3600000) })) })
      await tx.customerProfile.create({ data: { id: customerId, organizationId: organizationIds[0]!, userId: userIds[0]!, fullName: 'STUVIN legacy holder fixture', status: 'ACTIVE' } })
      // A historical fixture predating migration133. Owner-only transactional DDL
      // is restricted to this exact isolated clone; no production bypass exists.
      await tx.$executeRaw`ALTER TABLE public.network_membership_networks DISABLE TRIGGER USER`
      await tx.$executeRaw`ALTER TABLE public.network_membership_passes DISABLE TRIGGER USER`
      await tx.networkMembershipNetwork.create({ data: { id: legacyNetworkId, ownerOrgId: organizationIds[0]!, name: 'STUVIN legacy network fixture' } })
      await tx.networkStudioMember.create({ data: { networkId: legacyNetworkId, organizationId: organizationIds[1]!, status: 'ACTIVE' } })
      await tx.networkMembershipPass.create({ data: { id: legacyPassId, networkId: legacyNetworkId, name: 'STUVIN unverified legacy pass', price: '200000', issuerState: 'LEGACY_REVIEW' } })
      await tx.customerNetworkPassHolder.create({ data: { passId: legacyPassId, customerId, validUntil: new Date(Date.now() + 86400000) } })
      await tx.$executeRaw`ALTER TABLE public.network_membership_passes ENABLE TRIGGER USER`
      await tx.$executeRaw`ALTER TABLE public.network_membership_networks ENABLE TRIGGER USER`
    }, { timeout: 20000 })
    // This callback exercises the currencies used by these tests. The actual Web
    // adapter supplies Finance.getCurrencyDecimals; SQL independently enforces it.
    service = new NetworkPassAgreementService(app, currency => currency === 'VND' ? 0 : currency === 'BHD' ? 3 : 2)
    ready = true
  }
  async function cleanup() {
    await drain()
    try {
      if (ready) {
        await assertOwnership()
        await owner!.$transaction(async tx => {
          const orgs = await tx.organization.findMany({ where: { id: { in: organizationIds } }, select: { id: true, slug: true } })
          if (orgs.length !== 3 || orgs.some(org => org.id !== org.slug || !org.id.startsWith(prefix + '_org_'))) throw new Error('STUVIN C1 cleanup namespace changed')
          const networks = await tx.networkMembershipNetwork.findMany({ where: { ownerOrgId: { in: organizationIds } }, select: { id: true } })
          const passIds = (await tx.networkMembershipPass.findMany({ where: { networkId: { in: networks.map(n => n.id) } }, select: { id: true } })).map(p => p.id)
          const commands = await tx.networkPassCommand.findMany({ where: { OR: [{ organizationId: { in: organizationIds } }, { passId: { in: passIds } }] } })
          if (commands.some(command => !organizationIds.includes(command.organizationId) || !passIds.includes(command.passId))) throw new Error('STUVIN C1 cleanup found a foreign command binding')
          for (const table of ['network_membership_networks', 'network_membership_passes', 'network_pass_agreements', 'network_pass_commands']) {
            await tx.$executeRawUnsafe(`ALTER TABLE public.${table} DISABLE TRIGGER USER`)
          }
          await tx.outboxEvent.deleteMany({ where: { organizationId: { in: organizationIds }, eventType: 'NETWORK_PASS_GOVERNANCE_RECORDED' } })
          await tx.auditLogBusiness.deleteMany({ where: { organizationId: { in: organizationIds }, entity: 'NetworkPass', entityId: { in: passIds } } })
          await tx.networkPassCommand.deleteMany({ where: { passId: { in: passIds } } })
          await tx.networkPassAgreement.deleteMany({ where: { passId: { in: passIds } } })
          await tx.customerNetworkPassHolder.deleteMany({ where: { passId: { in: passIds }, customerId } })
          await tx.networkMembershipPass.deleteMany({ where: { id: { in: passIds } } })
          await tx.networkStudioMember.deleteMany({ where: { networkId: { in: networks.map(n => n.id) }, organizationId: { in: organizationIds } } })
          await tx.networkMembershipNetwork.deleteMany({ where: { id: { in: networks.map(n => n.id) }, ownerOrgId: { in: organizationIds } } })
          for (const table of ['network_membership_networks', 'network_membership_passes', 'network_pass_agreements', 'network_pass_commands']) {
            await tx.$executeRawUnsafe(`ALTER TABLE public.${table} ENABLE TRIGGER USER`)
          }
          await tx.customerProfile.deleteMany({ where: { id: customerId, organizationId: organizationIds[0]! } })
          await tx.membership.deleteMany({ where: { organizationId: { in: organizationIds }, userId: { in: userIds } } })
          await tx.session.deleteMany({ where: { id: { in: sessionIds }, userId: { in: userIds } } })
          await tx.organization.deleteMany({ where: { id: { in: organizationIds }, slug: { startsWith: prefix + '_org_' } } })
          await tx.user.deleteMany({ where: { id: { in: userIds }, email: { endsWith: '@example.invalid' } } })
        }, { timeout: 20000 })
      }
    } finally { await Promise.allSettled([owner?.$disconnect(), app?.$disconnect()]) }
  }
  async function transaction<T>(index: number, run: (repository: NetworkPassAgreementRepository) => Promise<T>, write = false) {
    const a = authorities[index]!
    return app!.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id',${a.organizationId},true)`
      const repository = new NetworkPassAgreementRepository(tx); await repository.authorize(a, write); return run(repository)
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
  }
  function cookie(index = 0) {
    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret) throw new Error('STUVIN C1 API fixtures require the isolated signing secret')
    return `better-auth.session_token=${tokens[index]}.${encodeURIComponent(createHmac('sha256', secret).update(tokens[index]!).digest('base64'))}`
  }
  const key = () => `network_c1_${randomUUID().replaceAll('-', '')}`
  const createInput = (overrides: Record<string, unknown> = {}) => ({ commandKey: key(), confirmed: true,
    name: 'STUVIN C1 pass fixture', price: '100000', currency: 'VND', validDays: 30, credits: 10, ...overrides })
  return { prefix, organizationIds, userIds, sessionIds, authorities, legacyPassId, legacyNetworkId, customerId,
    setup, cleanup, track, drain, afterPending, transaction, cookie, key, createInput,
    it(name: string, run: () => Promise<void>) { register(name, ({ signal }) => afterPending(run, signal), 30000) },
    get owner() { if (!owner) throw new Error('STUVIN C1 fixture not initialized'); return owner },
    get app() { if (!app) throw new Error('STUVIN C1 fixture not initialized'); return app },
    get service() { return service },
  }
}
