import { withTenantContext, type Prisma } from '@stuvin/db'
import type {
  LoyaltyProgram,
  LoyaltyTier,
  LoyaltyAccount,
  LoyaltyTransaction,
} from '@stuvin/db'

export interface UpsertProgramData {
  name?: string | undefined
  status?: 'ACTIVE' | 'PAUSED' | 'ARCHIVED' | undefined
  pointsPer1000Vnd?: number | undefined
  pointsForCheckIn?: number | undefined
  pointsForReferral?: number | undefined
  pointsPerCredit?: number | undefined
}

export class LoyaltyProgramRepository {
  async findByOrg(organizationId: string): Promise<(LoyaltyProgram & { tiers: LoyaltyTier[] }) | null> {
    return withTenantContext(organizationId, (tx) => tx.loyaltyProgram.findUnique({
      where: { organizationId },
      include: { tiers: { orderBy: { position: 'asc' } } },
    }))
  }

  async upsertProgram(organizationId: string, data: UpsertProgramData): Promise<LoyaltyProgram> {
    const cleanData = Object.fromEntries(
      Object.entries(data).filter((entry) => entry[1] !== undefined)
    )

    return withTenantContext(organizationId, (tx) => tx.loyaltyProgram.upsert({
      where: { organizationId },
      create: { organizationId, ...cleanData },
      update: { ...cleanData, updatedAt: new Date() },
    }))
  }

  async upsertTier(
    organizationId: string,
    programId: string,
    data: { name: string; minPoints: number; bonusMultiplier: number; perks?: Prisma.InputJsonValue | undefined; position: number },
  ): Promise<LoyaltyTier> {
    const createData: Prisma.LoyaltyTierCreateInput = {
      organizationId,
      name: data.name,
      minPoints: data.minPoints,
      bonusMultiplier: data.bonusMultiplier,
      position: data.position,
      program: { connect: { id: programId } },
      ...(data.perks !== undefined ? { perks: data.perks } : {}),
    }

    const updateData: Prisma.LoyaltyTierUpdateInput = {
      name: data.name,
      minPoints: data.minPoints,
      bonusMultiplier: data.bonusMultiplier,
      position: data.position,
      updatedAt: new Date(),
      ...(data.perks !== undefined ? { perks: data.perks } : {}),
    }

    return withTenantContext(organizationId, async (tx) => {
      await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: programId, organizationId, deletedAt: null } })
      return tx.loyaltyTier.upsert({
        where: { organizationId_programId_name: { organizationId, programId, name: data.name } },
        create: createData,
        update: updateData,
      })
    })
  }

  async findTierForPoints(organizationId: string, programId: string, lifetimePoints: number): Promise<LoyaltyTier | null> {
    return withTenantContext(organizationId, (tx) => tx.loyaltyTier.findFirst({
      where: {
        programId,
        organizationId,
        minPoints: { lte: lifetimePoints },
      },
      orderBy: { minPoints: 'desc' },
    }))
  }
}

export class LoyaltyAccountRepository {
  async findByCustomer(
    organizationId: string,
    customerId: string,
    programId: string,
  ): Promise<(LoyaltyAccount & { tier: LoyaltyTier | null }) | null> {
    return withTenantContext(organizationId, (tx) => tx.loyaltyAccount.findUnique({
      where: { organizationId_customerId_programId: { organizationId, customerId, programId } },
      include: { tier: true },
    }))
  }

  async upsertAccount(
    organizationId: string,
    customerId: string,
    programId: string,
  ): Promise<LoyaltyAccount> {
    return withTenantContext(organizationId, async (tx) => {
      await tx.customerProfile.findUniqueOrThrow({ where: { id: customerId, organizationId, deletedAt: null } })
      await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: programId, organizationId, deletedAt: null } })
      return tx.loyaltyAccount.upsert({
        where: { organizationId_customerId_programId: { organizationId, customerId, programId } },
        create: { organizationId, customerId, programId },
        update: {},
      })
    })
  }

  async listTransactions(
    organizationId: string,
    customerId: string,
    options: { limit?: number; cursor?: string },
  ): Promise<LoyaltyTransaction[]> {
    return withTenantContext(organizationId, (tx) => tx.loyaltyTransaction.findMany({
      where: { organizationId, customerId },
      orderBy: { createdAt: 'desc' },
      take: options.limit ?? 50,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    }))
  }
}
