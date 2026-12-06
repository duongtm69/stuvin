import { withTenantContext, type TenantPrismaClient, type Prisma } from '@stuvin/db'
import {
  type TenantContext,
  type CreatePortalAccessDTO,
  PortalNotFoundError,
  PortalAccessDeniedError,
  DependentUnauthorizedError,
} from './types.ts'
import { assertCanAccessPortal } from './policies.ts'

export class PortalAccessService {
  constructor(_tenantDb?: TenantPrismaClient) {}

  /**
   * Get all portal access profiles and authorized dependents for the current user.
   */
  async getMyPortalAccess(ctx: TenantContext) {
    assertCanAccessPortal(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const accesses = await tx.customerPortalAccess.findMany({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          status: 'ACTIVE',
          deletedAt: null,
        },
        include: {
          customerProfile: {
            include: {
              relationships: {
                where: {
                  status: 'ACTIVE',
                  deletedAt: null,
                },
                include: {
                  relatedCustomer: true,
                },
              },
            },
          },
        },
      })

      if (accesses.length === 0) {
        throw new PortalNotFoundError('No active customer portal access found for this organization')
      }

      return accesses.map((access) => {
        const authorizedStudents: Array<{
          studentId: string
          customerProfileId: string
          fullName: string
          relationshipType: string
          isSelf: boolean
        }> = []

        // Self participant
        authorizedStudents.push({
          studentId: access.customerProfile.id,
          customerProfileId: access.customerProfile.id,
          fullName: access.customerProfile.fullName,
          relationshipType: 'SELF',
          isSelf: true,
        })

        // Add authorized dependents from active canonical relationships
        for (const rel of access.customerProfile.relationships) {
          if (rel.relatedCustomer && !rel.relatedCustomer.deletedAt) {
            if (!authorizedStudents.some((s) => s.customerProfileId === rel.relatedCustomerId)) {
              authorizedStudents.push({
                studentId: rel.relatedCustomerId,
                customerProfileId: rel.relatedCustomerId,
                fullName: rel.relatedCustomer.fullName,
                relationshipType: rel.relationshipType,
                isSelf: false,
              })
            }
          }
        }

        return {
          id: access.id,
          customerProfileId: access.customerProfileId,
          customerName: access.customerProfile.fullName,
          customerEmail: access.customerProfile.email,
          customerPhone: access.customerProfile.phone,
          customerVersion: access.customerProfile.version,
          accessRole: access.accessRole,
          authorizedStudents,
        }
      })
    })
  }

  /**
   * Get single profile summary with self student and dependents for portal UI.
   */
  async getMyPortalProfile(ctx: TenantContext) {
    const list = await this.getMyPortalAccess(ctx)
    const primary = list[0]
    if (!primary) {
      throw new PortalNotFoundError('No active customer portal access found for this organization')
    }
    return {
      customerProfileId: primary.customerProfileId,
      fullName: primary.customerName,
      email: primary.customerEmail,
      phone: primary.customerPhone,
      version: primary.customerVersion,
      accessRole: primary.accessRole,
      studentId: primary.authorizedStudents.find((s) => s.isSelf)?.studentId || null,
      studentName: primary.authorizedStudents.find((s) => s.isSelf)?.fullName || null,
      dependents: primary.authorizedStudents
        .filter((s) => !s.isSelf)
        .map((d) => ({
          studentId: d.studentId,
          studentName: d.fullName,
          relationshipType: d.relationshipType,
        })),
    }
  }

  /**
   * Link an auth user to a customer profile.
   */
  async linkUserToCustomer(ctx: TenantContext, dto: CreatePortalAccessDTO) {
    assertCanAccessPortal(ctx)

    return await withTenantContext(ctx.organizationId, async (tx) => {
      const customer = await tx.customerProfile.findFirst({
        where: {
          id: dto.customerProfileId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      if (!customer) {
        throw new PortalNotFoundError('Customer profile not found')
      }

      const access = await tx.customerPortalAccess.upsert({
        where: {
          organizationId_userId_customerProfileId: {
            organizationId: ctx.organizationId,
            userId: ctx.userId,
            customerProfileId: dto.customerProfileId,
          },
        },
        update: {
          accessRole: dto.accessRole,
          status: 'ACTIVE',
          deletedAt: null,
        },
        create: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          customerProfileId: dto.customerProfileId,
          accessRole: dto.accessRole,
          status: 'ACTIVE',
        },
      })

      return access
    })
  }

  /**
   * Verify if a user/customer is authorized to act on behalf of a student.
   * Throws DependentUnauthorizedError if not authorized.
   */
  async assertDependentAuthorized(
    ctx: TenantContext,
    customerProfileId: string,
    studentId: string,
    client?: Prisma.TransactionClient,
  ): Promise<void> {
    const run = async (tx: Prisma.TransactionClient) => {
      // Keep revocation/archive changes serialized with the booking transaction.
      await tx.$queryRaw`SELECT id FROM users WHERE id=${ctx.userId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM organizations WHERE id=${ctx.organizationId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM customer_portal_accesses WHERE "organizationId"=${ctx.organizationId} AND "userId"=${ctx.userId} AND "customerProfileId"=${customerProfileId} FOR SHARE`
      await tx.$queryRaw`SELECT id FROM customer_profiles WHERE "organizationId"=${ctx.organizationId} AND id IN (${customerProfileId},${studentId}) ORDER BY id FOR SHARE`
      const [user, organization, participant] = await Promise.all([
        tx.user.findFirst({ where: { id: ctx.userId, disabledAt: null }, select: { id: true } }),
        tx.organization.findFirst({ where: { id: ctx.organizationId, deletedAt: null }, select: { id: true } }),
        tx.customerProfile.findFirst({ where: { id: studentId, organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null }, select: { id: true } }),
      ])
      if (!user || !organization || !participant) {
        throw new PortalAccessDeniedError('User, studio or participant access is not active')
      }
      // 1. Verify user has portal access for this customer profile
      const access = await tx.customerPortalAccess.findFirst({
        where: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          customerProfileId,
          status: 'ACTIVE',
          deletedAt: null,
          customerProfile: { status: 'ACTIVE', deletedAt: null },
        },
      })

      if (!access) {
        throw new PortalAccessDeniedError('User does not have access to this customer profile')
      }

      // 2. Direct self participant match
      if (studentId === customerProfileId) {
        return
      }

      // 3. Check canonical CustomerRelationship (Strictly PARENT or GUARDIAN)
      await tx.$queryRaw`SELECT id FROM customer_relationships WHERE "organizationId"=${ctx.organizationId} AND "customerId"=${customerProfileId} AND "relatedCustomerId"=${studentId} FOR SHARE`
      const now = new Date()
      const canonicalRel = await tx.customerRelationship.findFirst({
        where: {
          organizationId: ctx.organizationId,
          customerId: customerProfileId,
          relatedCustomerId: studentId,
          relationshipType: { in: ['PARENT', 'GUARDIAN'] },
          status: 'ACTIVE',
          deletedAt: null,
          effectiveDate: { lte: now },
          OR: [{ endDate: null }, { endDate: { gt: now } }],
        },
      })

      if (canonicalRel) {
        return
      }

      throw new DependentUnauthorizedError(
        `Customer ${customerProfileId} is not authorized to act for participant ${studentId}`,
      )
    }

    if (client) {
      await run(client)
    } else {
      await withTenantContext(ctx.organizationId, run)
    }
  }
}
