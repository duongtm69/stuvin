import { Prisma, withTenantContext } from '@stuvin/db'
import { getEffectiveQuotaLimit, QuotaExceededError, requirePermission, ForbiddenError } from '@stuvin/auth'
import { z } from 'zod'
import { OfferingRepository } from './repository'
import { CreateOfferingSchema, UpdateOfferingSchema, CreateOfferingPriceSchema } from './validator'
import { CatalogPriceSchema } from './catalog-price'
import type { TenantContext } from './types'

const priceFields = { price: z.unknown().optional(), amount: z.unknown().optional(), currency: z.string().optional(), pricingModel: z.enum(['FLAT_FEE', 'PER_SESSION']).optional() }
const createSchema = CreateOfferingSchema.extend({ ...priceFields, status: z.enum(['DRAFT', 'ACTIVE']).optional() })
const updateSchema = UpdateOfferingSchema.extend({ ...priceFields, expectedVersion: z.number().int().positive() })
export class OfferingCatalogError extends Error {
  constructor(readonly code: 'CONCURRENCY_CONFLICT' | 'VALIDATION_ERROR' | 'NOT_FOUND', message: string) { super(message) }
}
type PriceFields = z.infer<typeof createSchema>

/** All catalog writes use the current app role, one tenant transaction and one parent lock order. */
export class OfferingCatalogService {
  private async authorizeTransaction(ctx: TenantContext, tx: Prisma.TransactionClient, permission: string) {
    const [identity] = await tx.$queryRaw<Array<{role:string;safe:boolean;org:string|null}>>`SELECT current_user AS role,NOT rolsuper AND NOT rolbypassrls AS safe,current_setting('app.current_organization_id',true) AS org FROM pg_catalog.pg_roles WHERE rolname=current_user`
    if (!identity || identity.role!=='stuvin_app' || !identity.safe || identity.org!==ctx.organizationId) throw new ForbiddenError(permission)
      const organizations = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM organizations WHERE id=${ctx.organizationId} AND "deletedAt" IS NULL FOR UPDATE`
      if (organizations.length !== 1) throw new OfferingCatalogError('NOT_FOUND', 'Không tìm thấy studio.')
      const actors = await tx.$queryRaw<Array<{ id: string; disabledAt: Date | null }>>`SELECT id,"disabledAt" FROM users WHERE id=${ctx.userId} FOR SHARE`
      const memberships = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM memberships WHERE "organizationId"=${ctx.organizationId} AND "userId"=${ctx.userId} AND "deletedAt" IS NULL FOR SHARE`
      const sessions = ctx.sessionId ? await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM sessions WHERE id=${ctx.sessionId} AND "userId"=${ctx.userId} AND "expiresAt">clock_timestamp() FOR SHARE` : []
      if (!sessions.length) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
      if (!actors[0] || actors[0].disabledAt || !memberships.length) throw new ForbiddenError('offering.manage')
      await requirePermission(ctx.userId, ctx.organizationId, permission, tx)
  }
  private async transaction<T>(ctx: TenantContext, run: (tx: Prisma.TransactionClient, repo: OfferingRepository) => Promise<T>, permission='offering.manage') {
    return withTenantContext(ctx.organizationId,async tx=>{ await this.authorizeTransaction(ctx,tx,permission); return run(tx,new OfferingRepository(tx)) })
  }
  /** Shared atomic entry for appointment service configuration; no nested transaction or weaker actor check. */
  async createWithinTransaction(ctx: TenantContext, tx: Prisma.TransactionClient, input: unknown) {
    await this.authorizeTransaction(ctx,tx,'offering.manage')
    return this.createWithin(ctx,tx,new OfferingRepository(tx),createSchema.parse(input))
  }
  async updateWithinTransaction(ctx: TenantContext, tx: Prisma.TransactionClient, offeringId: string, input: unknown) {
    await this.authorizeTransaction(ctx,tx,'offering.manage')
    return this.updateWithin(ctx,tx,new OfferingRepository(tx),offeringId,updateSchema.parse(input))
  }
  private price(data: Pick<PriceFields, 'price' | 'amount' | 'currency' | 'pricingModel'>, currency: string) {
    if (data.price !== undefined && data.amount !== undefined) throw new OfferingCatalogError('VALIDATION_ERROR', 'Chỉ gửi một trường giá.')
    const raw = data.price !== undefined ? data.price : data.amount
    if (raw === undefined) {
      if (data.currency !== undefined || data.pricingModel !== undefined) throw new OfferingCatalogError('VALIDATION_ERROR', 'Thay tiền tệ hoặc cách tính giá cần có giá mới.')
      return null
    }
    return CatalogPriceSchema.parse({ amount: raw, currency: data.currency ?? currency, pricingModel: data.pricingModel ?? 'FLAT_FEE' })
  }
  private contract(value: { status?: string | undefined; type?: string | undefined; intervalUnit?: string | null | undefined; intervalCount?: number | null | undefined; entitlementType?: string | null | undefined; creditsPerPeriod?: number | null | undefined }) {
    if (value.status !== 'ACTIVE') return
    if (Boolean(value.intervalUnit) !== Boolean(value.intervalCount)) throw new OfferingCatalogError('VALIDATION_ERROR', 'Thời hạn cần đủ đơn vị và số kỳ.')
    if (value.type === 'MEMBERSHIP' && (!value.intervalUnit || !value.intervalCount || !value.entitlementType)) throw new OfferingCatalogError('VALIDATION_ERROR', 'Gói định kỳ cần cấu hình loại quyền và chu kỳ.')
    if (value.type === 'CREDIT_PACK' && (value.entitlementType !== 'CREDIT_BASED' || !value.creditsPerPeriod)) throw new OfferingCatalogError('VALIDATION_ERROR', 'Gói buổi cần cấu hình quyền CREDIT_BASED và số buổi.')
  }
  private async locations(tx: Prisma.TransactionClient, organizationId: string, ids?: string[]) {
    if (!ids?.length) return
    const distinct = [...new Set(ids)]
    if (await tx.location.count({ where: { id: { in: distinct }, organizationId, deletedAt: null } }) !== distinct.length) throw new OfferingCatalogError('VALIDATION_ERROR', 'Địa điểm không thuộc studio hoặc không còn hoạt động.')
  }
  private async quota(tx: Prisma.TransactionClient, organizationId: string, previousType: string | null, nextType: string) {
    if (nextType !== 'MEMBERSHIP' || previousType === 'MEMBERSHIP') return
    const limit = await getEffectiveQuotaLimit(organizationId, 'membership_types', tx)
    const count = await tx.offering.count({ where: { organizationId, type: 'MEMBERSHIP', deletedAt: null } })
    if (limit !== -1 && count >= limit) throw new QuotaExceededError('membership_types', limit)
  }
  private async usage(tx: Prisma.TransactionClient, organizationId: string) {
    const used = await tx.offering.count({ where: { organizationId, type: 'MEMBERSHIP', deletedAt: null } })
    await tx.usageCounter.upsert({ where: { organizationId_resourceKey: { organizationId, resourceKey: 'membership_types' } }, create: { organizationId, resourceKey: 'membership_types', used }, update: { used } })
  }
  private async audit(tx: Prisma.TransactionClient, ctx: TenantContext, offeringId: string, action: string, metadata: Prisma.InputJsonValue) {
    await tx.auditLogBusiness.create({ data: { organizationId: ctx.organizationId, actorId: ctx.userId, entity: 'Offering', entityId: offeringId, action, metadata } })
  }
  async create(ctx: TenantContext, input: unknown) {
    const parsed = createSchema.parse(input)
    return this.transaction(ctx, (tx, repo) => this.createWithin(ctx, tx, repo, parsed))
  }
  private async createWithin(ctx: TenantContext, tx: Prisma.TransactionClient, repo: OfferingRepository, parsed: z.infer<typeof createSchema>) {
    const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true } })
    const price = this.price(parsed, org.currency), status = parsed.status ?? (price ? 'ACTIVE' : 'DRAFT')
    this.contract({ ...parsed, status })
    if (status === 'ACTIVE' && !price) throw new OfferingCatalogError('VALIDATION_ERROR', 'Gói đang bán cần có giá hiện hành.')
    if (price) await requirePermission(ctx.userId, ctx.organizationId, 'pricing.manage', tx)
    await this.quota(tx, ctx.organizationId, null, parsed.type ?? 'CLASS')
    await this.locations(tx, ctx.organizationId, parsed.locationIds)
    const offering = await repo.createOffering(ctx.organizationId, { ...parsed, status })
    if (price) await tx.offeringPrice.create({ data: { ...price, organizationId: ctx.organizationId, offeringId: offering.id, effectiveFrom: new Date(), status: 'ACTIVE' } })
    if (parsed.type === 'MEMBERSHIP') await this.usage(tx, ctx.organizationId)
    await this.audit(tx, ctx, offering.id, 'OFFERING_CATALOG_CREATED', { version: offering.version, status, price })
    return repo.findOfferingById(ctx.organizationId, offering.id)
  }
  async duplicate(ctx: TenantContext, offeringId: string, input: unknown) {
    const { expectedVersion } = z.object({ expectedVersion: z.number().int().positive() }).parse(input)
    return this.transaction(ctx, async (tx, repo) => {
      const existing = await repo.findOfferingById(ctx.organizationId, offeringId)
      if (!existing) throw new OfferingCatalogError('NOT_FOUND', 'Offering not found')
      if (existing.version !== expectedVersion) throw new OfferingCatalogError('CONCURRENCY_CONFLICT', 'Gói đã thay đổi. Tải lại trước khi nhân bản.')
      const base = existing.name.slice(0, 180), now = new Date()
      let name = base + ' (Copy)', counter = 1
      while (await tx.offering.findUnique({ where: { organizationId_name: { organizationId: ctx.organizationId, name } }, select: { id: true } })) {
        if (++counter > 1000) throw new OfferingCatalogError('CONCURRENCY_CONFLICT', 'Không tìm được tên bản sao; hãy chọn tên mới.')
        name = `${base} (Copy ${counter})`
      }
      const price = existing.prices.find(p => p.status === 'ACTIVE' && p.effectiveFrom <= now && (!p.effectiveTo || p.effectiveTo > now))
      return this.createWithin(ctx, tx, repo, createSchema.parse({
        name, description: existing.description, type: existing.type, status: 'DRAFT',
        featuredAtCheckout: existing.featuredAtCheckout, tags: existing.tags, sortOrder: existing.sortOrder + 1,
        isAllLocations: existing.isAllLocations, isNetworkPass: existing.isNetworkPass, networkId: existing.networkId,
        entitlementType: existing.entitlementType, creditsPerPeriod: existing.creditsPerPeriod,
        intervalUnit: existing.intervalUnit, intervalCount: existing.intervalCount, rolloverPolicy: existing.rolloverPolicy,
        locationIds: existing.locationAvailabilities.map(location => location.locationId),
        ...(price ? { price: price.amount.toFixed(4), currency: price.currency, pricingModel: price.pricingModel } : {}),
      }))
    })
  }
  async update(ctx: TenantContext, offeringId: string, input: unknown) {
    const parsed=updateSchema.parse(input)
    return this.transaction(ctx,(tx,repo)=>this.updateWithin(ctx,tx,repo,offeringId,parsed))
  }
  private async updateWithin(ctx: TenantContext, tx: Prisma.TransactionClient, repo: OfferingRepository, offeringId: string, parsed: z.infer<typeof updateSchema>) {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM offerings WHERE id=${offeringId} AND "organizationId"=${ctx.organizationId} AND "deletedAt" IS NULL FOR UPDATE`
      if (locked.length !== 1) throw new OfferingCatalogError('NOT_FOUND', 'Offering not found')
      const existing = await repo.findOfferingById(ctx.organizationId, offeringId)
      if (!existing) throw new OfferingCatalogError('NOT_FOUND', 'Offering not found')
      if (existing.version !== parsed.expectedVersion) throw new OfferingCatalogError('CONCURRENCY_CONFLICT', 'Gói đã thay đổi. Tải lại dữ liệu trước khi lưu.')
      const org = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { currency: true } })
      const price = this.price(parsed, existing.prices.find(p => p.status === 'ACTIVE' && !p.effectiveTo)?.currency ?? org.currency)
      if (price) await requirePermission(ctx.userId, ctx.organizationId, 'pricing.manage', tx)
      if (existing.status === 'ARCHIVED' && (price || (parsed.status && parsed.status !== 'ARCHIVED'))) throw new OfferingCatalogError('VALIDATION_ERROR', 'Gói đã lưu trữ không thể mở bán lại; hãy tạo bản sao.')
      const now = new Date(), status = parsed.status ?? existing.status
      if (status === 'ARCHIVED' && price) throw new OfferingCatalogError('VALIDATION_ERROR', 'Lưu trữ gói không thể đồng thời tạo giá đang bán.')
      this.contract({ ...existing, ...parsed, status })
      if (price && existing.prices.some(p => p.status === 'ACTIVE' && p.effectiveFrom > now)) throw new OfferingCatalogError('CONCURRENCY_CONFLICT', 'Gói có giá lên lịch. Xử lý giá lên lịch trước khi thay giá hiện tại.')
      if (status === 'ACTIVE' && !price && !existing.prices.some(p => p.status === 'ACTIVE' && p.effectiveFrom <= now && (!p.effectiveTo || p.effectiveTo > now))) throw new OfferingCatalogError('VALIDATION_ERROR', 'Gói đang bán cần có giá hiện hành.')
      await this.quota(tx, ctx.organizationId, existing.type, parsed.type ?? existing.type)
      const { expectedVersion, price: _price, amount: _amount, currency: _currency, pricingModel: _model, ...changes } = parsed
      await this.locations(tx, ctx.organizationId, parsed.locationIds)
      await repo.updateOffering(ctx.organizationId, offeringId, changes, expectedVersion)
      if (status === 'ARCHIVED') await repo.closePrices(ctx.organizationId, offeringId, now)
      else if (price) await tx.offeringPrice.updateMany({ where: { organizationId: ctx.organizationId, offeringId, status: 'ACTIVE', effectiveTo: null }, data: { status: 'ARCHIVED', effectiveTo: now } })
      if (price) await tx.offeringPrice.create({ data: { ...price, organizationId: ctx.organizationId, offeringId, status: 'ACTIVE', effectiveFrom: now } })
      if (existing.type === 'MEMBERSHIP' || parsed.type === 'MEMBERSHIP') await this.usage(tx, ctx.organizationId)
      await this.audit(tx, ctx, offeringId, 'OFFERING_CATALOG_UPDATED', { previousVersion: existing.version, version: existing.version + 1, status, price })
      return repo.findOfferingById(ctx.organizationId, offeringId)
  }
  async replacePrice(ctx: TenantContext, offeringId: string, input: unknown) {
    const parsed = CreateOfferingPriceSchema.parse(input)
    return this.transaction(ctx, async (tx, repo) => {
      await tx.$queryRaw`SELECT id FROM offerings WHERE id=${offeringId} AND "organizationId"=${ctx.organizationId} AND "deletedAt" IS NULL FOR UPDATE`
      const existing = await repo.findOfferingById(ctx.organizationId, offeringId)
      if (!existing) throw new OfferingCatalogError('NOT_FOUND', 'Offering not found')
      if (existing.version !== parsed.expectedVersion) throw new OfferingCatalogError('CONCURRENCY_CONFLICT', 'Gói đã thay đổi. Tải lại trước khi thay giá.')
      if (existing.status === 'ARCHIVED') throw new OfferingCatalogError('VALIDATION_ERROR', 'Gói đã lưu trữ không thể nhận giá mới.')
      const effectiveFrom = parsed.effectiveFrom ? new Date(parsed.effectiveFrom) : new Date()
      if (existing.prices.some(p => p.status === 'ACTIVE' && !p.effectiveTo && p.effectiveFrom > effectiveFrom)) throw new OfferingCatalogError('CONCURRENCY_CONFLICT', 'Giá mới không thể bắt đầu trước giá đã lên lịch.')
      const result = await repo.replaceActivePrice(ctx.organizationId, offeringId, parsed.expectedVersion, { amount: parsed.amount, currency: parsed.currency, pricingModel: parsed.pricingModel, effectiveFrom })
      await this.audit(tx, ctx, offeringId, 'OFFERING_PRICE_CHANGED', { previousVersion: existing.version, version: existing.version + 1, priceId: result.id, amount: parsed.amount, currency: parsed.currency, effectiveFrom: effectiveFrom.toISOString() })
      return result
    }, 'pricing.manage')
  }
}
