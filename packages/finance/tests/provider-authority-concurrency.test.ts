import { describe, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { assertIsolatedDatabase } from './helpers/assert-isolated-database.ts'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'
import { platformPrisma as prisma, PrismaClient, Prisma, PlatformPaymentProvider, PLATFORM_PROVIDER_DEFAULT_KEY } from '@stuvin/db'
import { ProviderMappingService } from '../src/index.ts'

describe('Provider Authority Concurrency Certification (Real PostgreSQL)', () => {
  const { it, track, drain } = drainedTest()
  const service = trackedAsyncService(new ProviderMappingService(prisma), track)
  const testOrgId = `org_prov_auth_${randomUUID().replaceAll('-', '')}`
  const testSubId = `${testOrgId}_sub`
  const actorId = `${testOrgId}_admin`
  const fixtureOrgIds = [testOrgId]
  let configOwned = false
  let migrationDb: PrismaClient
  const newSubscription = (suffix: string, preferredProvider?: PlatformPaymentProvider) => {
    const id = `${testOrgId}_${suffix}`
    fixtureOrgIds.push(id)
    return prisma.organization.create({ data: {
      id, name: 'STUVIN provider default fixture', slug: id,
      platformSubscription: { create: {
        id: `${id}_sub`, planTier: 'STARTER', status: 'TRIAL', ...(preferredProvider ? { preferredProvider } : {}),
        currentPeriodStart: new Date('2026-10-01Z'), currentPeriodEnd: new Date('2026-11-01Z'),
      } },
    }, include: { platformSubscription: true } })
  }

  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    migrationDb = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    expect(await prisma.platformRuntimeConfig.findUnique({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })).toBeNull()
    await prisma.organization.create({ data: {
      id: testOrgId, name: 'STUVIN Provider Authority Studio', slug: testOrgId,
      platformSubscription: { create: {
        id: testSubId, planTier: 'PROFESSIONAL', status: 'ACTIVE', preferredProvider: 'STRIPE',
        currentPeriodStart: new Date('2026-09-01Z'), currentPeriodEnd: new Date('2026-10-01Z'),
      } },
    } })
  })()))

  afterAll(async () => {
    await drain()
    try {
      await prisma.$transaction(async tx => {
        await tx.providerSubscriptionMapping.deleteMany({ where: { subscription: { organizationId: { in: fixtureOrgIds } } } })
        await tx.platformSubscription.deleteMany({ where: { organizationId: { in: fixtureOrgIds } } })
        await tx.organization.deleteMany({ where: { id: { in: fixtureOrgIds } } })
        await tx.adminAuditLog.deleteMany({ where: { actorId } })
        if (configOwned) {
          const removed = await tx.platformRuntimeConfig.deleteMany({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY, updatedBy: actorId } })
          expect(removed.count).toBe(1)
        }
      })
    } finally {
      await migrationDb?.$disconnect()
      await prisma.$disconnect()
    }
  })

  it('runs 24 concurrent attempts to activate competing providers (STRIPE, POLAR, PAYPAL): exactly ONE remains active in DB', async () => {
    const providers: PlatformPaymentProvider[] = ['STRIPE', 'POLAR', 'PAYPAL']

    // 24 concurrent requests across the 3 competing providers, all claiming isAuthoritative: true
    const promises = Array.from({ length: 24 }, (_, i) => {
      const provider = providers[i % providers.length]!
      return service.registerSubscriptionMapping({
        subscriptionId: testSubId,
        provider,
        externalSubscriptionId: `sub_ext_${provider.toLowerCase()}_${i}_${Date.now()}`,
        isAuthoritative: true,
      })
    })

    const results = await Promise.allSettled(promises)
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    expect(fulfilled.length).toBeGreaterThan(0)

    // Inspect real database state: exactly ONE mapping in provider_subscription_mappings must have isAuthoritative = true
    const activeMappings = await prisma.providerSubscriptionMapping.findMany({
      where: {
        subscriptionId: testSubId,
        isAuthoritative: true,
      },
    })

    expect(activeMappings).toHaveLength(1)
    const soleActive = activeMappings[0]!
    expect(['STRIPE', 'POLAR', 'PAYPAL']).toContain(soleActive.provider)

    // Verify PlatformSubscription.preferredProvider matches the sole authoritative provider
    const sub = await prisma.platformSubscription.findUnique({
      where: { id: testSubId },
    })
    expect(sub!.preferredProvider).toBe(soleActive.provider)

    // Verify history: other mappings exist but have isAuthoritative = false
    const nonActiveMappings = await prisma.providerSubscriptionMapping.findMany({
      where: {
        subscriptionId: testSubId,
        isAuthoritative: false,
      },
    })
    expect(nonActiveMappings.length).toBeGreaterThan(0)
  })

  it('proves changing platform default provider does NOT mutate the authoritative provider of an existing subscription', async () => {
    // Current authoritative provider
    const beforeActive = await prisma.providerSubscriptionMapping.findFirst({
      where: { subscriptionId: testSubId, isAuthoritative: true },
    })
    expect(beforeActive).toBeDefined()
    const establishedProvider = beforeActive!.provider

    // Persist a new default while an established subscription has an active authority.
    const targetProvider: PlatformPaymentProvider = establishedProvider === 'POLAR' ? 'PAYPAL' : 'POLAR'
    const updateResult = await service.updatePlatformDefaultProvider(targetProvider, 'NEW_SIGNUPS_ONLY', { actorId })
    configOwned = true

    expect(updateResult.newDefault).toBe(targetProvider)
    expect(updateResult.scope).toBe('NEW_SIGNUPS_ONLY')
    expect(updateResult.mutatedExistingCount).toBe(0)
    expect(await prisma.platformRuntimeConfig.findUniqueOrThrow({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })).toMatchObject({
      value: { provider: targetProvider, scope: 'NEW_SIGNUPS_ONLY' }, updatedBy: actorId, isSecret: false,
    })
    expect(await prisma.adminAuditLog.count({ where: { actorId, action: 'config.updated' } })).toBe(1)
    // A subsequent database INSERT resolves the persisted default without a provider argument.
    const created = await newSubscription('new_signup')
    expect(created.platformSubscription?.preferredProvider).toBe(targetProvider)
    expect((await newSubscription('explicit_choice', 'SEPAY')).platformSubscription?.preferredProvider).toBe('SEPAY')


    // Verify existing subscription's authoritative mapping was NOT mutated
    const afterActive = await prisma.providerSubscriptionMapping.findFirst({
      where: { subscriptionId: testSubId, isAuthoritative: true },
    })
    expect(afterActive!.provider).toBe(establishedProvider)

    const sub = await prisma.platformSubscription.findUnique({
      where: { id: testSubId },
    })
    expect(sub!.preferredProvider).toBe(establishedProvider)
  })

  it('uses the original STRIPE baseline when the configuration is absent', async () => {
    const saved = await prisma.platformRuntimeConfig.findUniqueOrThrow({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })
    await prisma.platformRuntimeConfig.delete({ where: { id: saved.id } })
    try {
      expect((await newSubscription('baseline')).platformSubscription?.preferredProvider).toBe('STRIPE')
    } finally {
      await prisma.platformRuntimeConfig.create({ data: { ...saved, value: saved.value === null ? Prisma.JsonNull : saved.value } })
    }
  })

  it('rejects unsupported scope, provider and missing actor without changing persisted config or audit', async () => {
    const before = await prisma.platformRuntimeConfig.findUniqueOrThrow({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })
    const auditCount = await prisma.adminAuditLog.count({ where: { actorId } })
    await expect(service.updatePlatformDefaultProvider('POLAR', 'ALL_SUBSCRIPTIONS', { actorId })).rejects.toThrow('INVALID_PROVIDER_DEFAULT')
    await expect(service.updatePlatformDefaultProvider('INVALID' as PlatformPaymentProvider, 'NEW_SIGNUPS_ONLY', { actorId })).rejects.toThrow('INVALID_PROVIDER_DEFAULT')
    await expect(service.updatePlatformDefaultProvider('POLAR', 'NEW_SIGNUPS_ONLY', { actorId: '' })).rejects.toThrow('INVALID_PROVIDER_DEFAULT')
    expect(await prisma.platformRuntimeConfig.findUniqueOrThrow({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })).toEqual(before)
    expect(await prisma.adminAuditLog.count({ where: { actorId } })).toBe(auditCount)
  })

  const malformedConfigs = [
    { value: Prisma.JsonNull }, { value: [] },
    { value: { provider: 'POLAR', scope: 'ALL_SUBSCRIPTIONS' } },
    { value: { provider: 'INVALID', scope: 'NEW_SIGNUPS_ONLY' } },
    { value: { provider: 7, scope: 'NEW_SIGNUPS_ONLY' } },
    { value: { provider: 'POLAR', scope: 'NEW_SIGNUPS_ONLY', extra: true } },
    { category: 'other' }, { isSecret: true },
  ]
  for (const [index, change] of malformedConfigs.entries()) {
    it(`rejects malformed persisted default ${index} before any signup row commits`, async () => {
      const saved = await prisma.platformRuntimeConfig.findUniqueOrThrow({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })
      await prisma.platformRuntimeConfig.update({ where: { id: saved.id }, data: change })
      try {
        await expect(newSubscription(`invalid_${index}`)).rejects.toThrow('Invalid platform provider default configuration')
        expect(await prisma.organization.count({ where: { id: `${testOrgId}_invalid_${index}` } })).toBe(0)
      } finally {
        await prisma.platformRuntimeConfig.update({ where: { id: saved.id }, data: {
          value: saved.value as Prisma.InputJsonValue, category: saved.category, isSecret: saved.isSecret, updatedAt: saved.updatedAt,
        } })
      }
    })
  }

  it('rolls back the config change when its audit fails, then retries with one audit', async () => {
    const saved = await prisma.platformRuntimeConfig.findUniqueOrThrow({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })
    const before = await prisma.adminAuditLog.count({ where: { actorId } })
    const trigger = `provider_default_${randomUUID().replaceAll('-', '')}`
    expect(actorId).toMatch(/^[A-Za-z0-9_]+$/)
    await migrationDb.$executeRawUnsafe(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."actorId" = '${actorId}' THEN RAISE EXCEPTION 'STUVIN isolated provider default audit fault'; END IF; RETURN NEW; END $$`)
    try {
      await migrationDb.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON admin_audit_logs FOR EACH ROW EXECUTE FUNCTION ${trigger}()`)
      await expect(service.updatePlatformDefaultProvider('MANUAL', 'NEW_SIGNUPS_ONLY', { actorId })).rejects.toThrow('STUVIN isolated provider default audit fault')
      expect(await prisma.platformRuntimeConfig.findUniqueOrThrow({ where: { key: PLATFORM_PROVIDER_DEFAULT_KEY } })).toEqual(saved)
      expect(await prisma.adminAuditLog.count({ where: { actorId } })).toBe(before)
    } finally {
      await migrationDb.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${trigger} ON admin_audit_logs`)
      await migrationDb.$executeRawUnsafe(`DROP FUNCTION ${trigger}()`)
    }
    await service.updatePlatformDefaultProvider('MANUAL', 'NEW_SIGNUPS_ONLY', { actorId })
    expect((await newSubscription('after_retry')).platformSubscription?.preferredProvider).toBe('MANUAL')
    expect(await prisma.adminAuditLog.count({ where: { actorId } })).toBe(before + 1)
    const functionSecurity = await migrationDb.$queryRaw<Array<{ prosecdef: boolean; proconfig: string[] }>>`SELECT prosecdef,proconfig FROM pg_proc WHERE oid='public.stuvin_default_platform_provider()'::regprocedure`
    expect(functionSecurity).toEqual([{ prosecdef: false, proconfig: ['search_path=pg_catalog'] }])
  })
})
