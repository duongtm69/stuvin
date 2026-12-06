import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PayRateService } from '../src/pay-rate.service'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => ({
  prisma: {
    payRate: {
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn(),
    },
    auditLogBusiness: { create: vi.fn() },
    $transaction: vi.fn(async (cb) => cb(prisma)),
  },
  withTenantContext: vi.fn(async (_organizationId, cb) => cb(prisma)),
}))

describe('PayRateService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('sets effectiveTo on the current rate when creating a new rate', async () => {
    const currentRate = { id: 'rate_1', effectiveFrom: new Date('2026-01-01') }
    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce(currentRate as any)

    const newDate = new Date('2026-02-01')
    await PayRateService.setEffectiveRate('org_A', 'inst_1', {
      type: 'HOURLY' as any,
      amount: 150000,
      effectiveFrom: newDate,
    })

    // Assert the old rate is terminated
    expect(prisma.payRate.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'rate_1',
        organizationId: 'org_A',
        type: 'HOURLY',
        effectiveTo: null,
      },
      data: { effectiveTo: newDate },
    })

    // Assert the new rate is created
    expect(prisma.payRate.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org_A',
        instructorProfileId: 'inst_1',
        type: 'HOURLY' as any,
        amount: 150000,
        effectiveFrom: newDate,
      },
    })
  })

  it('throws an error if new effective date is backwards in time', async () => {
    const currentRate = { id: 'rate_1', effectiveFrom: new Date('2026-02-01') }
    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce(currentRate as any)

    const backwardDate = new Date('2026-01-01') // Before current effectiveFrom

    await expect(
      PayRateService.setEffectiveRate('org_A', 'inst_1', {
        type: 'HOURLY' as any,
        amount: 150000,
        effectiveFrom: backwardDate,
      }),
    ).rejects.toThrow("New effective date must be after the current rate's effective date.")

    expect(prisma.payRate.updateMany).not.toHaveBeenCalled()
    expect(prisma.payRate.create).not.toHaveBeenCalled()
  })

  it('handles concurrent writers securely by rejecting if old rate was already terminated', async () => {
    // Simulate a race condition where the current rate is fetched, but when attempting to update it,
    // another transaction has already updated it (so effectiveTo is no longer null).
    const currentRate = { id: 'rate_1', effectiveFrom: new Date('2026-01-01'), effectiveTo: null }
    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce(currentRate as any)

    // Simulate updateMany returning count: 0 because the record no longer matches effectiveTo: null
    vi.mocked(prisma.payRate.updateMany).mockResolvedValueOnce({ count: 0 })

    const newDate = new Date('2026-02-01')

    await expect(
      PayRateService.setEffectiveRate('org_A', 'inst_1', {
        type: 'HOURLY' as any,
        amount: 150000,
        effectiveFrom: newDate,
      }),
    ).rejects.toThrow('Concurrency Error: The pay rate was modified concurrently.') // Expecting the transaction to fail safely
  })

  it('retires an active rate by closing its effective range and writing an audit event', async () => {
    const effectiveFrom = new Date('2026-01-01T00:00:00Z')
    const retiredAt = new Date('2026-03-01T00:00:00Z')
    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce({
      id: 'rate_1',
      type: 'HOURLY',
      amount: 100000,
      effectiveFrom,
    } as any)
    vi.mocked(prisma.payRate.updateMany).mockResolvedValueOnce({ count: 1 })

    await PayRateService.retireEffectiveRate('org_A', 'rate_1', 'user_1', retiredAt)

    expect(prisma.payRate.updateMany).toHaveBeenCalledWith({
      where: { id: 'rate_1', organizationId: 'org_A', effectiveTo: null },
      data: { effectiveTo: retiredAt },
    })
    expect(prisma.auditLogBusiness.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org_A',
        entityId: 'rate_1',
        action: 'pay_rate_retired',
        actorId: 'user_1',
      }),
    })
  })
})
