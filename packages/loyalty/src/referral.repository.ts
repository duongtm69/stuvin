import { withTenantContext } from '@stuvin/db'
import type { ReferralCode, ReferralEvent } from '@stuvin/db'
import { createHash } from 'node:crypto'

export class ReferralRepository {
  static hashReferralCode(code: string): string {
    return createHash('sha256').update(code.trim().toUpperCase()).digest('hex')
  }

  async findByCode(organizationId: string, code: string): Promise<ReferralCode | null> {
    const codeHash = ReferralRepository.hashReferralCode(code)
    return withTenantContext(organizationId, (tx) => tx.referralCode.findUnique({
      where: { organizationId_codeHash: { organizationId, codeHash } },
    }))
  }

  async findByCustomer(organizationId: string, customerId: string): Promise<ReferralCode | null> {
    return withTenantContext(organizationId, (tx) => tx.referralCode.findFirst({
      where: { organizationId, customerId, status: 'ACTIVE', deletedAt: null },
    }))
  }

  async createReferralCode(
    organizationId: string,
    customerId: string,
    code: string,
  ): Promise<ReferralCode> {
    const codeHash = ReferralRepository.hashReferralCode(code)
    return withTenantContext(organizationId, async (tx) => {
      await tx.customerProfile.findUniqueOrThrow({ where: { id: customerId, organizationId, deletedAt: null } })
      const created = await tx.referralCode.upsert({
        where: { organizationId_codeHash: { organizationId, codeHash } },
        create: {
          organizationId,
          customerId,
          code: code.trim().toUpperCase(),
          codeHash,
          status: 'ACTIVE',
        },
        update: {},
      })
      if (created.customerId !== customerId) throw new Error('Referral code is already owned by another customer')
      if (created.status !== 'ACTIVE' || created.deletedAt) throw new Error('Referral code is not active')
      return created
    })
  }

  async findReferralEventByReferee(
    organizationId: string,
    refereeId: string,
  ): Promise<ReferralEvent | null> {
    return withTenantContext(organizationId, (tx) => tx.referralEvent.findUnique({
      where: { organizationId_refereeId: { organizationId, refereeId } },
    }))
  }

  async listCustomerReferrals(
    organizationId: string,
    referrerId: string,
  ): Promise<ReferralEvent[]> {
    return withTenantContext(organizationId, (tx) => tx.referralEvent.findMany({
      where: { organizationId, referrerId },
      orderBy: { createdAt: 'desc' },
    }))
  }
}
