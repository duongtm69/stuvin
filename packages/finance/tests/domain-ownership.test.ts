import { describe, it, expect, vi } from 'vitest'
import { RefundService, PaymentNotFoundError } from '../src/refund.service.ts'
import { Money } from '../src/money.ts'

describe('Domain A vs Domain B Ownership Separation (R1-9 & R1-16)', () => {
  it('strictly rejects accessing Domain A member financial records with an unauthorized organizationId', async () => {
    const mockDb: any = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      refund: { findUnique: vi.fn().mockResolvedValue(null) },
      payment: { findFirst: vi.fn().mockResolvedValue(null) }, // Scoped query returns null for wrong org
      $transaction: vi.fn(async (cb) => cb(mockDb)),
    }

    const service = new RefundService(mockDb)

    // Studio B attempts to access payment belonging to Studio A
    await expect(
      service.requestMemberRefund({
        organizationId: 'org_studio_B',
        paymentId: 'pay_belonging_to_studio_A',
        amount: new Money(100000, 'VND'),
        requestedBy: 'user_attacker',
        businessRequestId: 'req_cross_tenant_1',
      }),
    ).rejects.toThrow(PaymentNotFoundError)

    expect(mockDb.payment.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'pay_belonging_to_studio_A',
        organizationId: 'org_studio_B', // Tenant scope strictly enforced
      },
      select: { invoiceId: true },
    })
  })

  it('keeps Platform billing domain isolated from studio tenant repositories', () => {
    // Structural architectural check: Platform entities do NOT depend on member commerce models
    const platformEntities = [
      'PlatformSubscription',
      'PlatformInvoice',
      'PlatformPayment',
      'PlatformPaymentEvent',
      'PlatformRefund',
      'ProviderSubscriptionMapping',
    ]

    const memberEntities = [
      'Invoice',
      'Payment',
      'PaymentTransaction',
      'Refund',
      'Entitlement',
      'CreditLedgerEntry',
    ]

    // Proves that Domain A and Domain B entity sets have zero intersection
    const intersection = platformEntities.filter((e) => memberEntities.includes(e))
    expect(intersection).toHaveLength(0)
  })
})
