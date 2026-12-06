import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type MarketingTemplate,
} from '@stuvin/db'
import {
  type TenantContext,
  type CreateTemplateDTO,
  type UpdateTemplateDTO,
  CreateTemplateSchema,
  UpdateTemplateSchema,
  TemplateNotFoundError,
  MarketingConcurrencyError,
} from './types.ts'
import { assertCanReadMarketing, assertCanWriteMarketing } from './policies.ts'

export class MarketingTemplateService {
  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
  }

  async getTemplates(
    ctx: TenantContext,
    options?: { status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'; page?: number; limit?: number },
  ) {
    assertCanReadMarketing(ctx)
    const page = Math.max(1, options?.page ?? 1)
    const limit = Math.min(100, Math.max(1, options?.limit ?? 50))
    const skip = (page - 1) * limit

    const where: Prisma.MarketingTemplateWhereInput = {
      organizationId: ctx.organizationId,
      deletedAt: null,
    }
    if (options?.status) {
      where.status = options.status
    }

    const [total, items] = await Promise.all([
      withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.count({ where })),
      withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      })),
    ])

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    }
  }

  async getTemplateById(ctx: TenantContext, id: string): Promise<MarketingTemplate> {
    assertCanReadMarketing(ctx)
    const template = await withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.findFirst({
      where: { id, organizationId: ctx.organizationId, deletedAt: null },
    }))
    if (!template) {
      throw new TemplateNotFoundError(`Marketing template ${id} not found`)
    }
    return template
  }

  async createTemplate(ctx: TenantContext, dto: CreateTemplateDTO): Promise<MarketingTemplate> {
    assertCanWriteMarketing(ctx)
    const parsed = CreateTemplateSchema.parse(dto)

    const template = await withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.create({
      data: {
        organizationId: ctx.organizationId,
        name: parsed.name,
        subject: parsed.subject,
        content: parsed.content,
        format: parsed.format ?? 'HTML',
        status: parsed.status ?? 'DRAFT',
        version: 1,
      },
    }))
    return template
  }

  async updateTemplate(ctx: TenantContext, id: string, dto: UpdateTemplateDTO): Promise<MarketingTemplate> {
    assertCanWriteMarketing(ctx)
    const parsed = UpdateTemplateSchema.parse(dto)

    const existing = await this.getTemplateById(ctx, id)

    if (parsed.expectedVersion !== undefined && existing.version !== parsed.expectedVersion) {
      throw new MarketingConcurrencyError('Template has been modified concurrently')
    }

    const updated = await withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.update({
      where: { id: existing.id },
      data: {
        name: parsed.name ?? existing.name,
        subject: parsed.subject ?? existing.subject,
        content: parsed.content ?? existing.content,
        format: parsed.format ?? existing.format,
        status: parsed.status ?? existing.status,
        version: { increment: 1 },
      },
    }))
    return updated
  }

  async archiveTemplate(ctx: TenantContext, id: string): Promise<MarketingTemplate> {
    assertCanWriteMarketing(ctx)
    const existing = await this.getTemplateById(ctx, id)
    return await withTenantContext(ctx.organizationId, (db) => db.marketingTemplate.update({
      where: { id: existing.id },
      data: {
        status: 'ARCHIVED',
        version: { increment: 1 },
      },
    }))
  }
}
