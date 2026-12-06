import { prisma, withTenantContext } from '@stuvin/db'

export class StaffShiftService {
  static async getShiftOverview(organizationId: string, userId: string) {
    return withTenantContext(
      organizationId,
      async (tx) => {
        const staffProfile = await tx.staffProfile.findFirst({
          where: { userId, organizationId, deletedAt: null },
          include: {
            hours: {
              where: { deletedAt: null },
              orderBy: { startAt: 'desc' },
              take: 5,
            },
            tasks: {
              where: { deletedAt: null },
              orderBy: { createdAt: 'desc' },
              take: 5,
            },
          },
        })
        const activeShift = staffProfile?.hours.find((shift) => shift.endAt.getTime() === shift.startAt.getTime())

        return {
          staffProfile: staffProfile ? { id: staffProfile.id, displayName: staffProfile.fullName } : null,
          activeShift: activeShift
            ? {
                id: activeShift.id,
                startAt: activeShift.startAt.toISOString(),
                notes: activeShift.notes,
              }
            : null,
          recentHours: staffProfile?.hours || [],
          tasks: staffProfile?.tasks || [],
        }
      },
      prisma,
    )
  }

  static async clockIn(
    organizationId: string,
    user: { id: string; name?: string | null | undefined },
    options: {
      notes?: string | null | undefined
      timezone?: string | undefined
    },
  ) {
    return withTenantContext(
      organizationId,
      async (tx) => {
        let staffProfile = await tx.staffProfile.findFirst({
          where: { userId: user.id, organizationId, deletedAt: null },
        })
        if (!staffProfile) {
          staffProfile = await tx.staffProfile.create({
            data: {
              organizationId,
              userId: user.id,
              fullName: user.name || 'Staff Member',
              status: 'ACTIVE',
            },
          })
        }

        const now = new Date()
        const existing = await tx.staffHour.findFirst({
          where: {
            organizationId,
            staffProfileId: staffProfile.id,
            deletedAt: null,
            startAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
          },
          orderBy: { startAt: 'desc' },
        })
        if (existing && existing.startAt.getTime() === existing.endAt.getTime()) {
          return {
            alreadyClockedIn: true,
            shift: {
              id: existing.id,
              startAt: existing.startAt.toISOString(),
              notes: existing.notes,
            },
          }
        }

        const newShift = await tx.staffHour.create({
          data: {
            organizationId,
            staffProfileId: staffProfile.id,
            startAt: now,
            endAt: now,
            timezone: options.timezone ?? null,
            notes: options.notes || 'Shift started via Topbar',
            status: 'PENDING',
          },
        })
        await tx.auditLogBusiness.create({
          data: {
            organizationId,
            entity: 'StaffHour',
            entityId: newShift.id,
            action: 'staff_clocked_in',
            actorId: user.id,
            after: { startAt: newShift.startAt.toISOString() },
          },
        })

        return {
          alreadyClockedIn: false,
          shift: {
            id: newShift.id,
            startAt: newShift.startAt.toISOString(),
            notes: newShift.notes,
          },
        }
      },
      prisma,
    )
  }

  static async clockOut(organizationId: string, userId: string, options: { notes?: string | null | undefined }) {
    return withTenantContext(
      organizationId,
      async (tx) => {
        const staffProfile = await tx.staffProfile.findFirst({
          where: { userId, organizationId, deletedAt: null },
        })
        if (!staffProfile) return null

        const existing = await tx.staffHour.findFirst({
          where: {
            organizationId,
            staffProfileId: staffProfile.id,
            deletedAt: null,
          },
          orderBy: { startAt: 'desc' },
        })
        if (!existing || existing.startAt.getTime() !== existing.endAt.getTime()) return null

        const updated = await tx.staffHour.update({
          where: { id: existing.id },
          data: {
            endAt: new Date(),
            notes: options.notes ? `${existing.notes || ''} | ${options.notes}` : existing.notes,
          },
        })
        await tx.auditLogBusiness.create({
          data: {
            organizationId,
            entity: 'StaffHour',
            entityId: updated.id,
            action: 'staff_clocked_out',
            actorId: userId,
            before: { endAt: existing.endAt.toISOString() },
            after: { endAt: updated.endAt.toISOString() },
          },
        })

        return {
          id: updated.id,
          startAt: updated.startAt.toISOString(),
          endAt: updated.endAt.toISOString(),
          durationMinutes: Math.max(1, Math.round((updated.endAt.getTime() - updated.startAt.getTime()) / 60000)),
        }
      },
      prisma,
    )
  }
}
