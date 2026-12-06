import { prisma, withTenantContext } from '@stuvin/db'

export class StaffService {
  static async createStaffProfile(
    organizationId: string,
    data: { fullName: string; phone?: string; email?: string; userId?: string },
  ) {
    return withTenantContext(
      organizationId,
      (tx) =>
        tx.staffProfile.create({
          data: {
            organizationId,
            fullName: data.fullName,
            phone: data.phone ?? null,
            email: data.email ?? null,
            userId: data.userId ?? null,
          },
        }),
      prisma,
    )
  }

  static async getStaffProfiles(organizationId: string, options?: { includeArchived?: boolean }) {
    return withTenantContext(
      organizationId,
      (tx) =>
        tx.staffProfile.findMany({
          where: {
            organizationId,
            deletedAt: null,
            ...(options?.includeArchived ? {} : { NOT: { status: 'ARCHIVED' } }),
          },
          orderBy: { createdAt: 'desc' },
        }),
      prisma,
    )
  }

  static async getStaffById(organizationId: string, staffId: string) {
    return withTenantContext(
      organizationId,
      async (tx) => {
        const staff = await tx.staffProfile.findFirst({
          where: { id: staffId, organizationId, deletedAt: null },
        })
        if (!staff) throw new Error('Staff profile not found')
        return staff
      },
      prisma,
    )
  }
}
