import { prisma, withTenantContext, type TenantPrismaClient } from '@stuvin/db'

export interface TenantContext {
  organizationId: string
  userId?: string
  role?: string
  permissions?: string[]
}

export type InstructorAssignability =
  | { assignable: true }
  | {
      assignable: false
      reason: 'NOT_FOUND' | 'INACTIVE' | 'ON_LEAVE' | 'ARCHIVED'
    }

export class InstructorService {
  constructor(private readonly db?: TenantPrismaClient | typeof prisma) {}

  async isInstructorAssignable(ctx: TenantContext, instructorProfileId: string): Promise<InstructorAssignability> {
    return InstructorService.isInstructorAssignable(ctx, instructorProfileId, this.db)
  }

  static async isInstructorAssignable(
    ctx: TenantContext,
    instructorProfileId: string,
    customDb?: TenantPrismaClient | typeof prisma,
  ): Promise<InstructorAssignability> {
    const run = async (client: any): Promise<InstructorAssignability> => {
      const instructor = await client.instructorProfile.findFirst({
        where: {
          id: instructorProfileId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        include: {
          staffProfile: true,
        },
      })

      if (!instructor) {
        return { assignable: false, reason: 'NOT_FOUND' }
      }

      if (instructor.status === 'INACTIVE') {
        return { assignable: false, reason: 'INACTIVE' }
      }

      if (instructor.status === 'ARCHIVED') {
        return { assignable: false, reason: 'ARCHIVED' }
      }

      if (instructor.staffProfile) {
        if (instructor.staffProfile.deletedAt !== null || instructor.staffProfile.status === 'INACTIVE') {
          return { assignable: false, reason: 'INACTIVE' }
        }
        if (instructor.staffProfile.status === 'ARCHIVED') {
          return { assignable: false, reason: 'ARCHIVED' }
        }
      }

      return { assignable: true }
    }

    if (customDb && typeof (customDb as any).$transaction !== 'function') {
      return run(customDb)
    }

    return withTenantContext(ctx.organizationId, (tx: any) => run(tx), (customDb as any) || prisma)
  }

  async isStaffEligibleToTeach(ctx: TenantContext, staffProfileId: string): Promise<InstructorAssignability> {
    return InstructorService.isStaffEligibleToTeach(ctx, staffProfileId, this.db)
  }

  static async isStaffEligibleToTeach(
    ctx: TenantContext,
    staffProfileId: string,
    customDb?: TenantPrismaClient | typeof prisma,
  ): Promise<InstructorAssignability> {
    const run = async (client: any): Promise<InstructorAssignability> => {
      const staff = await client.staffProfile.findFirst({
        where: {
          id: staffProfileId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
        include: {
          instructorProfile: true,
        },
      })

      if (!staff) {
        return { assignable: false, reason: 'NOT_FOUND' }
      }

      if (staff.status === 'INACTIVE') {
        return { assignable: false, reason: 'INACTIVE' }
      }

      if (staff.status === 'ARCHIVED') {
        return { assignable: false, reason: 'ARCHIVED' }
      }

      if (!staff.instructorProfile || staff.instructorProfile.deletedAt !== null) {
        return { assignable: false, reason: 'NOT_FOUND' }
      }

      if (staff.instructorProfile.status === 'INACTIVE') {
        return { assignable: false, reason: 'INACTIVE' }
      }

      if (staff.instructorProfile.status === 'ARCHIVED') {
        return { assignable: false, reason: 'ARCHIVED' }
      }

      return { assignable: true }
    }

    if (customDb && typeof (customDb as any).$transaction !== 'function') {
      return run(customDb)
    }

    return withTenantContext(ctx.organizationId, (tx: any) => run(tx), (customDb as any) || prisma)
  }

  async getInstructorById(organizationId: string, instructorId: string) {
    return InstructorService.getInstructorById(organizationId, instructorId, this.db)
  }

  static async getInstructorById(organizationId: string, instructorId: string, customDb?: any) {
    const run = async (client: any) => {
      const instructor = await client.instructorProfile.findFirst({
        where: { id: instructorId, organizationId, deletedAt: null },
        include: { staffProfile: true },
      })
      if (!instructor) throw new Error(`Instructor not found: ${instructorId}`)
      return instructor
    }

    if (customDb && typeof customDb.$transaction !== 'function') {
      return run(customDb)
    }

    return withTenantContext(organizationId, (tx: any) => run(tx), customDb || prisma)
  }

  /**
   * Fetch an InstructorProfile by legacyTeacherId (bridging lookup).
   */
  static async getInstructorByLegacyId(organizationId: string, legacyTeacherId: string) {
    return withTenantContext(
      organizationId,
      async (tx: any) => {
        const existing = await tx.instructorProfile.findFirst({
          where: { organizationId, legacyTeacherId, deletedAt: null },
        })
        if (!existing) throw new Error(`Instructor not found for legacyTeacherId: ${legacyTeacherId}`)
        return existing
      },
      prisma,
    )
  }

  async getInstructors(organizationId: string, options?: { includeArchived?: boolean }) {
    return InstructorService.getInstructors(organizationId, options, this.db)
  }

  static async getInstructors(organizationId: string, options?: { includeArchived?: boolean }, customDb?: any) {
    const run = (client: any) =>
      client.instructorProfile.findMany({
        where: {
          organizationId,
          deletedAt: null,
          ...(options?.includeArchived ? {} : { NOT: { status: 'ARCHIVED' } }),
        },
        include: {
          staffProfile: true,
        },
        orderBy: { createdAt: 'desc' },
      })

    if (customDb && typeof customDb.$transaction !== 'function') {
      return run(customDb)
    }

    return withTenantContext(organizationId, (tx: any) => run(tx), customDb || prisma)
  }
}
