import { Prisma } from '@stuvin/db'

type OfferingChanges = { [K in keyof Prisma.OfferingUncheckedCreateInput]?: Prisma.OfferingUncheckedCreateInput[K] | undefined } & { locationIds?: string[] | undefined }

type TxClient = Pick<Prisma.TransactionClient, 'offering' | 'offeringPrice' | 'offeringLocationAvailability'>

export class OfferingRepository {
  constructor(private db: TxClient) {}

  // ─── Offering CRUD ────────────────────────────────────────────────────────

  async createOffering(
    organizationId: string,
    data: OfferingChanges & { name: string }
  ) {
    return this.db.offering.create({
      data: {
        organizationId,
        name: data.name,
        description: data.description || null,
        type: data.type || 'CLASS',
        ...(data.entitlementType !== undefined ? { entitlementType: data.entitlementType } : {}),
        ...(data.creditsPerPeriod !== undefined ? { creditsPerPeriod: data.creditsPerPeriod } : {}),
        ...(data.intervalUnit !== undefined ? { intervalUnit: data.intervalUnit } : {}),
        ...(data.intervalCount !== undefined ? { intervalCount: data.intervalCount } : {}),
        ...(data.rolloverPolicy !== undefined ? { rolloverPolicy: data.rolloverPolicy } : {}),
        status: data.status || 'DRAFT',
        version: 1,
        featuredAtCheckout: data.featuredAtCheckout ?? true,
        tags: data.tags ?? [],
        sortOrder: data.sortOrder ?? 0,
        isAllLocations: data.isAllLocations ?? true,
        isNetworkPass: data.isNetworkPass ?? false,
        networkId: data.networkId || null,
        ...(data.locationIds && data.locationIds.length > 0 && {
          locationAvailabilities: {
            create: data.locationIds.map((locationId) => ({ locationId, organizationId })),
          },
        }),
      },
    })
  }

  async activateOffering(organizationId: string, offeringId: string, expectedVersion: number) {
    // OCC: update only if version matches — prevents concurrent double-activation
    const result = await this.db.offering.updateMany({
      where: { id: offeringId, organizationId, version: expectedVersion, deletedAt: null },
      data: { status: 'ACTIVE', version: { increment: 1 } },
    })
    if (result.count === 0) {
      throw new Error('Concurrent modification detected — please reload and retry.')
    }
    return this.db.offering.findUnique({ where: { id: offeringId } })
  }

  async archiveOffering(organizationId: string, offeringId: string, expectedVersion: number, actorId: string) {
    const result = await this.db.offering.updateMany({
      where: { id: offeringId, organizationId, version: expectedVersion, deletedAt: null },
      // Note: do NOT set deletedAt — archived offerings must remain accessible for
      // historical references and lifecycle checks. Use status=ARCHIVED as the tombstone.
      data: { status: 'ARCHIVED', deletedBy: actorId, version: { increment: 1 } },
    })
    if (result.count === 0) {
      throw new Error('Concurrent modification detected — please reload and retry.')
    }
    await this.closePrices(organizationId, offeringId, new Date())
  }

  /** Cancel future ranges as empty intervals while preserving past economic history. */
  async closePrices(organizationId: string, offeringId: string, at: Date) {
    const prices = await this.db.offeringPrice.findMany({ where: { organizationId, offeringId, status: 'ACTIVE', deletedAt: null } })
    for (const price of prices) {
      const end = price.effectiveTo && price.effectiveTo < at ? price.effectiveTo : at
      await this.db.offeringPrice.updateMany({ where: { id: price.id, organizationId, offeringId, status: 'ACTIVE' }, data: { status: 'ARCHIVED', effectiveTo: end < price.effectiveFrom ? price.effectiveFrom : end } })
    }
  }

  async updateOffering(
    organizationId: string,
    offeringId: string,
    data: OfferingChanges,
    expectedVersion?: number
  ) {
    // Replace location availabilities if provided
    if (data.locationIds !== undefined) {
      await this.db.offeringLocationAvailability.deleteMany({
        where: { organizationId, offeringId },
      })
    }

    const whereClause: Prisma.OfferingWhereInput = {
      id: offeringId,
      organizationId,
      deletedAt: null,
      ...(expectedVersion !== undefined ? { version: expectedVersion } : {}),
    }

    const result = await this.db.offering.updateMany({
      where: whereClause,
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description || null }),
        ...(data.type !== undefined && { type: data.type }),
        ...(data.entitlementType !== undefined ? { entitlementType: data.entitlementType } : {}),
        ...(data.creditsPerPeriod !== undefined ? { creditsPerPeriod: data.creditsPerPeriod } : {}),
        ...(data.intervalUnit !== undefined ? { intervalUnit: data.intervalUnit } : {}),
        ...(data.intervalCount !== undefined ? { intervalCount: data.intervalCount } : {}),
        ...(data.rolloverPolicy !== undefined ? { rolloverPolicy: data.rolloverPolicy } : {}),
        ...(data.featuredAtCheckout !== undefined && { featuredAtCheckout: data.featuredAtCheckout }),
        ...(data.tags !== undefined && { tags: data.tags }),
        ...(data.sortOrder !== undefined && { sortOrder: data.sortOrder }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.isAllLocations !== undefined && { isAllLocations: data.isAllLocations }),
        ...(data.isNetworkPass !== undefined && { isNetworkPass: data.isNetworkPass }),
        ...(data.networkId !== undefined && { networkId: data.networkId }),
        version: { increment: 1 },
      },
    })

    if (result.count === 0) {
      throw new Error('CONCURRENCY_CONFLICT: Concurrent modification detected or offering not found.')
    }

    if (data.locationIds && data.locationIds.length > 0) {
      await this.db.offeringLocationAvailability.createMany({
        data: data.locationIds.map((locationId) => ({ locationId, organizationId, offeringId })),
        skipDuplicates: true,
      })
    }

    return this.db.offering.findUnique({
      where: { id: offeringId },
      include: { prices: { where: { status: 'ACTIVE' }, orderBy: { effectiveFrom: 'desc' } }, locationAvailabilities: true },
    })
  }

  async findOfferingById(organizationId: string, offeringId: string) {
    return this.db.offering.findFirst({
      where: { id: offeringId, organizationId, deletedAt: null },
      include: {
        prices: { where: { deletedAt: null }, orderBy: { effectiveFrom: 'desc' } },
        locationAvailabilities: true,
      },
    })
  }

  async findOfferings(organizationId: string, includeArchived = false) {
    return this.db.offering.findMany({
      where: {
        organizationId,
        deletedAt: null,
        ...(!includeArchived && { status: { in: ['DRAFT', 'ACTIVE'] } }),
      },
      include: {
        prices: {
          where: { status: 'ACTIVE', deletedAt: null },
          orderBy: { effectiveFrom: 'desc' },
        },
        locationAvailabilities: true,
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  // ─── Price Management ─────────────────────────────────────────────────────

  /**
   * Atomic price replacement using OCC on the parent Offering.version.
   * 1. Close current ACTIVE price (effectiveTo = effectiveFrom of new price)
   * 2. Insert new ACTIVE price
   * 3. Increment Offering.version
   *
   * If two concurrent writers race, only one will succeed the version check.
   */
  async replaceActivePrice(
    organizationId: string,
    offeringId: string,
    expectedVersion: number,
    newPrice: {
      amount: Prisma.Decimal | number | string
      currency: string
      pricingModel: 'FLAT_FEE' | 'PER_SESSION'
      effectiveFrom: Date
    }
  ) {
    // OCC version bump — this is the serialization point
    const occResult = await this.db.offering.updateMany({
      where: { id: offeringId, organizationId, version: expectedVersion, deletedAt: null, status: { not: 'ARCHIVED' } },
      data: { version: { increment: 1 } },
    })

    if (occResult.count === 0) {
      throw new Error('CONCURRENCY_CONFLICT: Concurrent price update detected — please reload and retry.')
    }

    const openPrices = await this.db.offeringPrice.findMany({ where: { offeringId, organizationId, status: 'ACTIVE', effectiveTo: null, deletedAt: null }, select: { effectiveFrom: true } })
    if (openPrices.some(price => price.effectiveFrom > newPrice.effectiveFrom)) throw new Error('CONCURRENCY_CONFLICT: Replacement price cannot precede the scheduled open price.')
    // Close existing ACTIVE price
    await this.db.offeringPrice.updateMany({
      where: { offeringId, organizationId, status: 'ACTIVE', effectiveTo: null },
      data: { effectiveTo: newPrice.effectiveFrom, status: newPrice.effectiveFrom > new Date() ? 'ACTIVE' : 'ARCHIVED' },
    })

    // Create new ACTIVE price
    const price = await this.db.offeringPrice.create({
      data: {
        organizationId,
        offeringId,
        amount: newPrice.amount,
        currency: newPrice.currency,
        pricingModel: newPrice.pricingModel,
        effectiveFrom: newPrice.effectiveFrom,
        status: 'ACTIVE',
      },
    })

    return price
  }

  /**
   * Resolve the price active at a specific point in time.
   * Used to snapshot pricing at enrollment/invoice creation time.
   */
  async resolvePriceAtTime(organizationId: string, offeringId: string, atTime: Date) {
    return this.db.offeringPrice.findFirst({
      where: {
        organizationId,
        offeringId,
        deletedAt: null,
        effectiveFrom: { lte: atTime },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: atTime } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    })
  }

  // ─── Legacy Compatibility ─────────────────────────────────────────────────

  /** Keep old method name as alias so existing code doesn't break */
  async createPrice(organizationId: string, offeringId: string, amount: Prisma.Decimal | number | string, currency = 'VND') {
    return this.db.offeringPrice.create({
      data: {
        organizationId,
        offeringId,
        amount,
        currency,
        pricingModel: 'FLAT_FEE',
        effectiveFrom: new Date(),
        status: 'ACTIVE',
      },
    })
  }
}
