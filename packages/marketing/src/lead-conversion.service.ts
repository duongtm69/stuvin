import { createHash } from 'node:crypto'
import {
  withTenantContext,
  type TenantPrismaClient,
  type Prisma,
  type Lead,
  type CustomerProfile,
} from '@stuvin/db'
import {
  type TenantContext,
  type ConvertLeadDTO,
  LeadNotFoundError,
  LeadAlreadyConvertedError,
  MarketingConcurrencyError,
  IdempotencyConflictError,
  MarketingDomainError,
} from './types.ts'
import { assertCanConvertLead } from './policies.ts'

export interface LeadConversionResult {
  lead: Lead
  customerProfile: CustomerProfile
  isExistingCustomerLinked: boolean
}

export class LeadConversionService {
  constructor(_tenantDb?: TenantPrismaClient) {
    void _tenantDb
  }

  private async acquireAdvisoryLock(tx: Prisma.TransactionClient, key: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
  }

  private computePayloadHash(dto: ConvertLeadDTO): string {
    const raw = JSON.stringify({
      leadId: dto.leadId,
      targetCustomerProfileId: dto.targetCustomerProfileId || null,
      newCustomerData: dto.newCustomerData || null,
      expectedLeadVersion: dto.expectedLeadVersion,
    })
    return createHash('sha256').update(raw).digest('hex')
  }

  /**
   * Convert a Lead into a canonical CustomerProfile atomically with idempotency and OCC protection.
   */
  async convertLead(ctx: TenantContext, dto: ConvertLeadDTO): Promise<LeadConversionResult> {
    assertCanConvertLead(ctx)

    // 1. Check Idempotency
    if (dto.idempotencyKey) {
      const existingOutbox = await withTenantContext(ctx.organizationId, (db) => db.outboxEvent.findFirst({
        where: {
          organizationId: ctx.organizationId,
          idempotencyKey: dto.idempotencyKey,
        },
      }))
      if (existingOutbox) {
        const payload = existingOutbox.payload as Record<string, unknown> | null
        const expectedHash = this.computePayloadHash(dto)
        if (payload?.payloadHash && payload.payloadHash !== expectedHash) {
          throw new IdempotencyConflictError('Idempotency conflict for lead conversion')
        }
        return payload?.result as LeadConversionResult
      }
    }

    return await withTenantContext(ctx.organizationId, async (tx) => {
      // 2. Lock Lead for atomic single-winner conversion
      await this.acquireAdvisoryLock(tx, `org:${ctx.organizationId}:lead:${dto.leadId}`)

      const lead = await tx.lead.findFirst({
        where: {
          id: dto.leadId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      if (!lead) {
        throw new LeadNotFoundError('Lead not found')
      }

      if (lead.lifecycleStatus === 'CONVERTED' || lead.convertedCustomerProfileId) {
        throw new LeadAlreadyConvertedError('Lead has already been converted and cannot be converted again.')
      }

      if (lead.version !== dto.expectedLeadVersion) {
        throw new MarketingConcurrencyError('Lead has been modified concurrently')
      }

      let customerProfile: CustomerProfile
      let isExistingCustomerLinked = false

      if (dto.targetCustomerProfileId) {
        // Link to existing customer profile
        const existing = await tx.customerProfile.findFirst({
          where: {
            id: dto.targetCustomerProfileId,
            organizationId: ctx.organizationId,
            deletedAt: null,
          },
        })

        if (!existing) {
          throw new MarketingDomainError('Target customer profile not found', 'CUSTOMER_NOT_FOUND', 404)
        }

        customerProfile = existing
        isExistingCustomerLinked = true
      } else {
        // Create canonical CustomerProfile (does NOT automatically create Student)
        const fullName = dto.newCustomerData?.fullName || lead.displayName
        const email = dto.newCustomerData?.email !== undefined ? dto.newCustomerData.email : lead.email
        const phone = dto.newCustomerData?.phone !== undefined ? dto.newCustomerData.phone : lead.phone
        const dateOfBirth = dto.newCustomerData?.dateOfBirth ? new Date(dto.newCustomerData.dateOfBirth) : null
        const gender = dto.newCustomerData?.gender || null

        customerProfile = await tx.customerProfile.create({
          data: {
            organizationId: ctx.organizationId,
            fullName: fullName.trim(),
            email: email ? email.trim().toLowerCase() : null,
            phone: phone ? phone.trim() : null,
            dateOfBirth,
            gender,
            status: 'ACTIVE',
          },
        })
      }

      // 3. Mark Lead as CONVERTED and link convertedCustomerProfileId
      const convertedLead = await tx.lead.update({
        where: { id: lead.id },
        data: {
          lifecycleStatus: 'CONVERTED',
          convertedCustomerProfileId: customerProfile.id,
          version: { increment: 1 },
        },
      })

      // 4. Append CONVERTED Activity to Lead
      await tx.leadActivity.create({
        data: {
          organizationId: ctx.organizationId,
          leadId: lead.id,
          type: 'CONVERTED',
          actorId: ctx.userId,
          payload: {
            customerProfileId: customerProfile.id,
            customerFullName: customerProfile.fullName,
            isExistingCustomerLinked,
          },
        },
      })

      const result: LeadConversionResult = {
        lead: convertedLead,
        customerProfile,
        isExistingCustomerLinked,
      }

      // 5. Emit Outbox Event for Idempotency Replay
      if (dto.idempotencyKey) {
        const payloadHash = this.computePayloadHash(dto)
        await tx.outboxEvent.create({
          data: {
            organizationId: ctx.organizationId,
            eventType: 'marketing.lead_converted',
            idempotencyKey: dto.idempotencyKey,
            payload: JSON.parse(
              JSON.stringify({
                result,
                payloadHash,
              }),
            ),
          },
        })
      }

      return result
    })
  }
}
