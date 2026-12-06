import { platformPrisma } from '@stuvin/db'

export async function cleanupLoyaltyFixture(organizationIds: string[]) {
  const where = { organizationId: { in: organizationIds } }
  await platformPrisma.referralEvent.deleteMany({ where })
  await platformPrisma.referralCode.deleteMany({ where })
  await platformPrisma.loyaltyTransaction.deleteMany({ where })
  await platformPrisma.loyaltyAccount.deleteMany({ where })
  await platformPrisma.loyaltyTier.deleteMany({ where })
  await platformPrisma.loyaltyProgram.deleteMany({ where })
  await platformPrisma.creditLedgerEntry.deleteMany({ where })
  await platformPrisma.entitlement.deleteMany({ where })
  await platformPrisma.offering.deleteMany({ where })
  await platformPrisma.customerProfile.deleteMany({ where })
  await platformPrisma.organization.deleteMany({ where: { id: { in: organizationIds } } })
}

export async function createLoyaltyFixture(organizationId: string, customerIds: string[]) {
  await platformPrisma.organization.create({
    data: { id: organizationId, name: 'Loyalty Test Studio', slug: organizationId },
  })
  await platformPrisma.customerProfile.createMany({
    data: customerIds.map((id) => ({ id, organizationId, fullName: 'Loyalty Test Customer' })),
  })
}
