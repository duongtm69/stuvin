import { prisma, withTenantContext, withUserContext, type Prisma } from '@stuvin/db'

export const privacyReceiptSelect = { id: true, requestType: true, status: true, createdAt: true, updatedAt: true, completedAt: true } as const
export function latestDeletionRequest(tx: Prisma.TransactionClient, userId: string) {
  return tx.platformPrivacyRequest.findFirst({ where: { subjectUserId: userId, organizationId: null, requestType: 'DELETE' }, select: privacyReceiptSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
}

function contactFromSettings(settings: Prisma.JsonValue) {
  const value = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {}
  const business = value.business && typeof value.business === 'object' && !Array.isArray(value.business) ? value.business : value
  return { email: typeof business.email === 'string' ? business.email : null, phone: typeof business.phone === 'string' ? business.phone : null }
}

export async function readNativeProfile(userId: string, organizationId?: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, disabledAt: null }, select: { id: true, name: true, email: true, image: true } })
  if (!user) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const deletionRequest = await withUserContext(userId, tx => latestDeletionRequest(tx, userId))
  if (!organizationId) return { user, studio: null, statistics: null, contact: null, deletionRequest }
  return withTenantContext(organizationId, async tx => {
    const studio = await tx.organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true, name: true, slug: true, settings: true } })
    const profiles = await tx.customerProfile.findMany({ where: { organizationId, userId, deletedAt: null, status: { not: 'ARCHIVED' } }, select: { id: true } })
    if (!studio || !profiles.length) throw Object.assign(new Error('Studio access denied'), { code: 'PERMISSION_DENIED', statusCode: 403 })
    const customers = profiles.map(profile => profile.id), now = new Date()
    const [classVisits, appointmentVisits, entitlements, program] = await Promise.all([
      tx.attendanceRecord.count({ where: { organizationId, customerProfileId: { in: customers }, status: { in: ['PRESENT', 'LATE'] }, deletedAt: null, classSession: { organizationId, deletedAt: null, status: { not: 'CANCELLED' } } } }),
      tx.appointment.count({ where: { organizationId, OR: [{ customerId: { in: customers } }, { customerProfileId: { in: customers } }], status: 'COMPLETED', deletedAt: null } }),
      tx.entitlement.findMany({ where: { organizationId, customerId: { in: customers }, status: 'ACTIVE', deletedAt: null,
        AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validUntil: null }, { validUntil: { gte: now } }] }],
        OR: [{ remainingCredits: null }, { remainingCredits: { gt: 0 } }],
        freezes: { none: { organizationId, deletedAt: null, status: 'ACTIVE', startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] } },
      }, select: { remainingCredits: true } }),
      tx.loyaltyProgram.findFirst({ where: { organizationId, status: 'ACTIVE', deletedAt: null }, select: { id: true } }),
    ])
    const points = program ? await tx.loyaltyAccount.aggregate({ where: { organizationId, customerId: { in: customers }, programId: program.id }, _sum: { currentPoints: true } }) : null
    return {
      user, studio: { id: studio.id, name: studio.name, slug: studio.slug }, contact: contactFromSettings(studio.settings), deletionRequest,
      statistics: { visitsCount: classVisits + appointmentVisits,
        availableCredits: entitlements.reduce((sum, item) => sum + (item.remainingCredits ?? 0), 0),
        unlimitedCredits: entitlements.some(item => item.remainingCredits === null),
        loyaltyPoints: points ? points._sum.currentPoints ?? 0 : null,
      },
    }
  })
}
