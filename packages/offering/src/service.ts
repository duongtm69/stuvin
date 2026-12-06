import { withTenantContext, type TenantPrismaClient } from '@stuvin/db'
import { requirePermission } from '@stuvin/auth'
import type { TenantContext, ResolvedPrice } from './types'
import { CreateOfferingSchema, UpdateOfferingSchema, CreateOfferingPriceSchema, ArchiveOfferingSchema, ActivateOfferingSchema } from './validator'
import { OfferingRepository } from './repository'

export class OfferingService {
  constructor(_db: TenantPrismaClient) {}

  /** Permission and catalog operations share the same tenant transaction and current actor. */
  private transaction<T>(ctx: TenantContext, permission: string, run: (repo: OfferingRepository) => Promise<T>) {
    return withTenantContext(ctx.organizationId, async tx => {
      await requirePermission(ctx.userId, ctx.organizationId, permission, tx)
      return run(new OfferingRepository(tx))
    })
  }

  async createOffering(ctx: TenantContext, data: unknown) {
    const parsed = CreateOfferingSchema.parse(data)
    return this.transaction(ctx, 'offering.manage', repo => repo.createOffering(ctx.organizationId, parsed))
  }

  async activateOffering(ctx: TenantContext, offeringId: string, data: unknown) {
    const parsed = ActivateOfferingSchema.parse(data)
    return this.transaction(ctx, 'offering.manage', async repo => {
      const existing = await repo.findOfferingById(ctx.organizationId, offeringId)
      if (!existing) throw new Error('Offering not found')
      if (existing.status === 'ARCHIVED') throw new Error('Archived offerings cannot be re-activated')
      if (existing.status === 'ACTIVE') throw new Error('Offering is already active')
      if (!await repo.resolvePriceAtTime(ctx.organizationId, offeringId, new Date())) throw new Error('Offering must have an active price before it can be activated')
      return repo.activateOffering(ctx.organizationId, offeringId, parsed.expectedVersion)
    })
  }

  async updateOffering(ctx: TenantContext, offeringId: string, data: unknown) {
    const parsed = UpdateOfferingSchema.parse(data)
    return this.transaction(ctx, 'offering.manage', async repo => {
      if (!await repo.findOfferingById(ctx.organizationId, offeringId)) throw new Error('Offering not found')
      const { expectedVersion, ...changes } = parsed
      return repo.updateOffering(ctx.organizationId, offeringId, changes, expectedVersion)
    })
  }

  async archiveOffering(ctx: TenantContext, offeringId: string, data: unknown) {
    const parsed = ArchiveOfferingSchema.parse(data)
    return this.transaction(ctx, 'offering.manage', async repo => {
      const existing = await repo.findOfferingById(ctx.organizationId, offeringId)
      if (!existing) throw new Error('Offering not found')
      if (existing.status === 'ARCHIVED') throw new Error('Offering is already archived')
      return repo.archiveOffering(ctx.organizationId, offeringId, parsed.expectedVersion, ctx.userId)
    })
  }

  async updatePrice(ctx: TenantContext, offeringId: string, data: unknown) {
    const parsed = CreateOfferingPriceSchema.parse(data)
    return this.transaction(ctx, 'pricing.manage', async repo => {
      const existing = await repo.findOfferingById(ctx.organizationId, offeringId)
      if (!existing) throw new Error('Offering not found')
      if (existing.status === 'ARCHIVED') throw new Error('Archived offerings cannot receive new prices')
      return repo.replaceActivePrice(ctx.organizationId, offeringId, parsed.expectedVersion, {
        amount: parsed.amount, currency: parsed.currency, pricingModel: parsed.pricingModel,
        effectiveFrom: parsed.effectiveFrom ? new Date(parsed.effectiveFrom) : new Date(),
      })
    })
  }

  async createInitialPrice(ctx: TenantContext, offeringId: string, data: unknown) {
    return this.updatePrice(ctx, offeringId, data)
  }

  async resolvePriceAt(ctx: TenantContext, offeringId: string, atTime?: Date): Promise<ResolvedPrice | null> {
    return this.transaction(ctx, 'offering.read', async repo => {
      const resolvedAt = atTime ?? new Date()
      const price = await repo.resolvePriceAtTime(ctx.organizationId, offeringId, resolvedAt)
      return price ? { offeringId, priceId: price.id, amount: price.amount.toFixed(4), currency: price.currency, pricingModel: price.pricingModel, resolvedAt } : null
    })
  }

  async getOfferings(ctx: TenantContext, includeArchived = false) {
    return this.transaction(ctx, 'offering.read', repo => repo.findOfferings(ctx.organizationId, includeArchived))
  }

  async getOfferingById(ctx: TenantContext, offeringId: string) {
    return this.transaction(ctx, 'offering.read', repo => repo.findOfferingById(ctx.organizationId, offeringId))
  }
}
