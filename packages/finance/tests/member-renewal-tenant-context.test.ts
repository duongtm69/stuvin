import { describe, expect, it, vi } from 'vitest'
import { MemberSubscriptionService } from '../src/subscription/member-subscription.service.ts'

describe('Manual renewal tenant context', () => {
  it('sets the PostgreSQL tenant before taking the lock or reading a subscription', async () => {
    const setTenant = vi.fn(async () => 1)
    const lock = vi.fn(async () => 1)
    const findSubscription = vi.fn(async () => ({ id: 'sub_a', status: 'PAUSED', collectionMode: 'MANUAL_INVOICE', billingExecutionMode: 'MANUAL' }))
    const tx = { $executeRawUnsafe: setTenant, $executeRaw: lock, memberSubscription: { findFirst: findSubscription } }
    const db = { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) }
    const service = new MemberSubscriptionService(db as unknown as ConstructorParameters<typeof MemberSubscriptionService>[0])

    expect(await service.processManualRenewal({ organizationId: 'org_a', memberSubscriptionId: 'sub_a' })).toMatchObject({ outcome: 'SKIPPED_PAUSED' })
    expect(setTenant).toHaveBeenCalledWith("SELECT set_config('app.current_organization_id', $1, true)", 'org_a')
    expect(setTenant.mock.invocationCallOrder[0]).toBeLessThan(lock.mock.invocationCallOrder[0]!)
    expect(setTenant.mock.invocationCallOrder[0]).toBeLessThan(findSubscription.mock.invocationCallOrder[0]!)
    expect(findSubscription).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'sub_a', organizationId: 'org_a' } }))
  })

  it('does not read subscription data when setting the tenant fails', async () => {
    const findSubscription = vi.fn()
    const tx = {
      $executeRawUnsafe: vi.fn(async () => { throw new Error('Tenant context unavailable') }),
      memberSubscription: { findFirst: findSubscription },
    }
    const db = { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) }
    const service = new MemberSubscriptionService(db as unknown as ConstructorParameters<typeof MemberSubscriptionService>[0])

    await expect(service.processManualRenewal({ organizationId: 'org_a', memberSubscriptionId: 'sub_a' })).rejects.toThrow('Tenant context unavailable')
    expect(findSubscription).not.toHaveBeenCalled()
  })

  it('does not turn a missing or unavailable contract price into a free renewal', async () => {
    for (const canonicalPriceId of [null, 'price_missing']) {
      const createInvoice = vi.fn()
      const tx = {
        $executeRawUnsafe: vi.fn(async () => 1),
        $executeRaw: vi.fn(async () => 1),
        memberSubscription: { findFirst: vi.fn(async () => ({
          id: 'sub_a', status: 'ACTIVE', billingExecutionMode: 'MANUAL', collectionMode: 'MANUAL_INVOICE',
          currentPeriodEnd: new Date('2026-10-01T00:00:00Z'), intervalUnit: 'MONTH', intervalCount: 1,
          canonicalPriceId, offering: { id: 'off_a', name: 'Plan A', prices: [] },
        })) },
        memberPlanChange: { findFirst: vi.fn(async () => null) },
        invoice: { findFirst: vi.fn(async () => null), create: createInvoice },
        memberSubscriptionPeriod: { findUnique: vi.fn(async () => null) },
      }
      const db = { $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)) }
      const service = new MemberSubscriptionService(db as unknown as ConstructorParameters<typeof MemberSubscriptionService>[0])
      await expect(service.processManualRenewal({ organizationId: 'org_a', memberSubscriptionId: 'sub_a' })).rejects.toMatchObject({ code: 'PRICE_NOT_FOUND' })
      expect(createInvoice).not.toHaveBeenCalled()
    }
  })
})
