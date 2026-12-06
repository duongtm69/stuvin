import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { createTenantDb } from '../src/tenant-client'

type QueryArgs = Record<string, unknown>
type Handler = (input: {
  model: string
  args: QueryArgs
  query: (args: QueryArgs) => Promise<QueryArgs>
}) => Promise<QueryArgs>

function tenantHandlers(): Record<string, Handler> {
  let handlers: Record<string, Handler> = {}
  const client = {
    $extends(extension: { query: { $allModels: Record<string, Handler> } }) {
      handlers = extension.query.$allModels
      return this
    },
  } as unknown as PrismaClient
  createTenantDb('org_a', client)
  return handlers
}

describe('tenant client operation boundaries', () => {
  it.each(['paymentAttempt', 'refund', 'memberSubscription', 'memberSubscriptionPeriod', 'memberProviderSubscriptionMapping'])(
    'scopes %s reads to the active organization',
    async (model) => {
      const query = vi.fn(async (args: QueryArgs) => args)
      const args = { where: { id: 'record_1', organizationId: 'org_b' } }
      await tenantHandlers().findUnique({ model, args, query })
      expect(query).toHaveBeenCalledWith({ where: { id: 'record_1', organizationId: 'org_a' } })
    },
  )

  it.each(['aggregate', 'groupBy'])(
    'scopes %s to the active organization',
    async (operation) => {
      const query = vi.fn(async (args: QueryArgs) => args)
      await tenantHandlers()[operation]({
        model: 'Refund',
        args: { where: { status: 'SUCCEEDED', organizationId: 'org_b' } },
        query,
      })
      expect(query).toHaveBeenCalledWith({
        where: { status: 'SUCCEEDED', organizationId: 'org_a' },
      })
    },
  )

  it('scopes findFirstOrThrow to the active organization', async () => {
    const query = vi.fn(async (args: QueryArgs) => args)
    await tenantHandlers().findFirstOrThrow({
      model: 'Refund',
      args: { where: { id: 'record_1', organizationId: 'org_b' } },
      query,
    })
    expect(query).toHaveBeenCalledWith({ where: { id: 'record_1', organizationId: 'org_a' } })
  })

  it('forces tenant ownership on createManyAndReturn', async () => {
    const query = vi.fn(async (args: QueryArgs) => args)
    await tenantHandlers().createManyAndReturn({
      model: 'Refund',
      args: { data: [{ id: 'one', organizationId: 'org_b' }, { id: 'two' }] },
      query,
    })
    expect(query).toHaveBeenCalledWith({
      data: [{ id: 'one', organizationId: 'org_a' }, { id: 'two', organizationId: 'org_a' }],
    })
  })

  it.each(['update', 'updateMany', 'updateManyAndReturn'])(
    'prevents %s from moving a record to another organization',
    async (operation) => {
      const query = vi.fn(async (args: QueryArgs) => args)
      await tenantHandlers()[operation]({
        model: 'MemberSubscription',
        args: { where: { id: 'record_1', organizationId: 'org_b' }, data: { status: 'ACTIVE', organizationId: 'org_b' } },
        query,
      })
      expect(query).toHaveBeenCalledWith({
        where: { id: 'record_1', organizationId: 'org_a' },
        data: { status: 'ACTIVE', organizationId: 'org_a' },
      })
    },
  )

  it('scopes both branches of upsert', async () => {
    const query = vi.fn(async (args: QueryArgs) => args)
    await tenantHandlers().upsert({
      model: 'MemberSubscriptionPeriod',
      args: {
        where: { id: 'record_1', organizationId: 'org_b' },
        create: { id: 'record_1', organizationId: 'org_b' },
        update: { status: 'ACTIVE', organizationId: 'org_b' },
      },
      query,
    })
    expect(query).toHaveBeenCalledWith({
      where: { id: 'record_1', organizationId: 'org_a' },
      create: { id: 'record_1', organizationId: 'org_a' },
      update: { status: 'ACTIVE', organizationId: 'org_a' },
    })
  })
})
