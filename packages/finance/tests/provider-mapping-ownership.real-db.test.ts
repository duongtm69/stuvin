import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { platformPrisma as prisma } from '@stuvin/db'
import { ProviderMappingService } from '../src/provider-mapping.service.ts'
import { assertIsolatedDatabase } from './helpers/assert-isolated-database.ts'
import { drainedTest, trackedAsyncService } from './helpers/drained-test.ts'

describe('Provider mapping ownership (real PostgreSQL)', () => {
  const { it, track, drain } = drainedTest()
  const service = trackedAsyncService(new ProviderMappingService(prisma), track)
  const prefix = `org_prov_owner_${randomUUID().replaceAll('-', '')}`
  const organizationIds: string[] = []
  const conflict = 'Provider subscription is already assigned to another subscription'

  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    const [database] = await prisma.$queryRaw<Array<{ name: string; ownership: string | null }>>`
      SELECT current_database() name, shobj_description(oid, 'pg_database') ownership
      FROM pg_database WHERE datname = current_database()
    `
    expect(database?.name).toMatch(/^stuvin_web_gate_/)
    expect(database?.ownership).toMatch(/^STUVIN isolated /)
  })()))

  afterAll(async () => {
    await drain()
    try {
      await prisma.$transaction(async tx => {
        await tx.providerSubscriptionMapping.deleteMany({ where: { subscription: { organizationId: { in: organizationIds } } } })
        await tx.platformSubscription.deleteMany({ where: { organizationId: { in: organizationIds } } })
        await tx.organization.deleteMany({ where: { id: { in: organizationIds } } })
      })
      expect(await prisma.organization.count({ where: { id: { in: organizationIds } } })).toBe(0)
    } finally {
      await prisma.$disconnect()
    }
  })

  async function fixture(suffix: string, foreignAuthority = false) {
    const orgs = ['owner', 'requester'].map(name => `${prefix}_${suffix}_${name}`)
    organizationIds.push(...orgs)
    const subscriptions = orgs.map(id => `${id}_sub`)
    const external = `${prefix}_${suffix}_external`
    await prisma.$transaction(async tx => {
      for (const [index, id] of orgs.entries()) {
        await tx.organization.create({ data: {
          id, slug: id, name: 'STUVIN provider ownership fixture',
          platformSubscription: { create: {
            id: subscriptions[index]!, preferredProvider: index === 0 && foreignAuthority ? 'POLAR' : 'STRIPE',
            planTier: 'STARTER', status: 'ACTIVE',
            currentPeriodStart: new Date('2026-10-01Z'), currentPeriodEnd: new Date('2026-11-01Z'),
            providerMappings: { create: {
              id: `${id}_stripe`, provider: 'STRIPE', externalSubscriptionId: `${id}_stripe_external`,
              isAuthoritative: index !== 0 || !foreignAuthority,
            } },
          } },
        } })
      }
      await tx.providerSubscriptionMapping.create({ data: {
        id: `${orgs[0]}_polar`, subscriptionId: subscriptions[0]!, provider: 'POLAR',
        externalSubscriptionId: external, status: 'ACTIVE', isAuthoritative: foreignAuthority,
      } })
    })
    const snapshot = () => prisma.platformSubscription.findMany({
      where: { id: { in: subscriptions } }, orderBy: { id: 'asc' },
      include: { providerMappings: { orderBy: { id: 'asc' } } },
    })
    return { orgs, subscriptions, external, snapshot }
  }

  it('rejects activation of another subscription mapping before changing either authority', async () => {
    const f = await fixture('activate')
    const before = await f.snapshot()
    await expect(service.registerSubscriptionMapping({
      subscriptionId: f.subscriptions[1]!, provider: 'POLAR', externalSubscriptionId: f.external,
      status: 'CANCELED', isAuthoritative: true,
    })).rejects.toThrow(conflict)
    expect(await f.snapshot()).toEqual(before)
  })

  it('rejects a non-authoritative update that would disable another subscription authority', async () => {
    const f = await fixture('disable', true)
    const before = await f.snapshot()
    await expect(service.registerSubscriptionMapping({
      subscriptionId: f.subscriptions[1]!, provider: 'POLAR', externalSubscriptionId: f.external,
      status: 'CANCELED', isAuthoritative: false,
    })).rejects.toThrow(conflict)
    expect(await f.snapshot()).toEqual(before)
  })

  it('leaves mappings unchanged when an outer transaction catches the ownership conflict and commits', async () => {
    const f = await fixture('caught')
    const before = await f.snapshot()
    let caught: unknown
    await prisma.$transaction(async tx => {
      try {
        await service.registerSubscriptionMapping({
          subscriptionId: f.subscriptions[1]!, provider: 'POLAR', externalSubscriptionId: f.external,
          status: 'PAST_DUE', isAuthoritative: true,
        }, tx)
      } catch (error) { caught = error }
      await tx.organization.update({ where: { id: f.orgs[1]! }, data: { name: 'STUVIN outer transaction committed' } })
    })
    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toBe(conflict)
    expect(await f.snapshot()).toEqual(before)
    expect((await prisma.organization.findUniqueOrThrow({ where: { id: f.orgs[1]! } })).name).toBe('STUVIN outer transaction committed')
  })

  it('keeps one owner for a fresh external ID claimed by 24 competing requests on two subscriptions', async () => {
    const f = await fixture('race')
    const external = `${f.external}_unclaimed`
    const attempts = f.subscriptions.flatMap(subscriptionId => Array.from({ length: 12 }, () => ({
      subscriptionId, provider: 'POLAR' as const, externalSubscriptionId: external, isAuthoritative: true,
    })))
    const results = await Promise.allSettled(attempts.map(input => service.registerSubscriptionMapping(input)))
    const mapping = await prisma.providerSubscriptionMapping.findUniqueOrThrow({
      where: { provider_externalSubscriptionId: { provider: 'POLAR', externalSubscriptionId: external } },
    })
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(12)
    for (const [index, result] of results.entries()) {
      if (attempts[index]!.subscriptionId === mapping.subscriptionId) {
        expect(result.status).toBe('fulfilled')
        if (result.status === 'fulfilled') expect(result.value.subscriptionId).toBe(mapping.subscriptionId)
      } else {
        expect(result.status).toBe('rejected')
        if (result.status === 'rejected') expect(result.reason).toMatchObject({ message: conflict })
      }
    }
    for (const sub of await f.snapshot()) {
      const active = sub.providerMappings.filter(item => item.isAuthoritative)
      expect(active).toHaveLength(1)
      expect(sub.preferredProvider).toBe(sub.id === mapping.subscriptionId ? 'POLAR' : 'STRIPE')
      expect(active[0]!.provider).toBe(sub.preferredProvider)
    }
  })

  it('allows the owner to activate and update its own mapping without creating a duplicate', async () => {
    const f = await fixture('owner_retry')
    const input = { subscriptionId: f.subscriptions[0]!, provider: 'POLAR' as const, externalSubscriptionId: f.external, isAuthoritative: true }
    const first = await service.registerSubscriptionMapping(input)
    const second = await service.registerSubscriptionMapping({ ...input, status: 'PAST_DUE' })
    expect(second.id).toBe(first.id)
    expect(second).toMatchObject({ subscriptionId: input.subscriptionId, status: 'PAST_DUE', isAuthoritative: true })
    const sub = (await f.snapshot()).find(item => item.id === input.subscriptionId)!
    expect(sub.preferredProvider).toBe('POLAR')
    expect(sub.providerMappings.filter(item => item.isAuthoritative).map(item => item.id)).toEqual([first.id])
  })
})
