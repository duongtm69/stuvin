import { withTenantContext } from '@stuvin/db'
import { QuotaExceededError } from '@stuvin/auth'

export class LocationService {
  static async createLocation(
    organizationId: string,
    data: { name: string; code?: string | undefined; address?: string | undefined; timezone?: string | undefined },
    quotaLimit: number,
  ) {
    return withTenantContext(organizationId, async (tx) => {
      // Serialize creates for one studio so concurrent requests cannot both pass the quota check.
      const lockedStudio = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE
      `
      if (lockedStudio.length === 0) throw new Error('Organization not found')
      const currentCount = await tx.location.count({ where: { organizationId, deletedAt: null } })
      if (quotaLimit !== -1 && currentCount >= quotaLimit) {
        throw new QuotaExceededError('locations', quotaLimit)
      }
      const location = await tx.location.create({
        data: {
          organizationId,
          name: data.name,
          code: data.code ?? null,
          address: data.address ?? null,
          timezone: data.timezone ?? null,
        },
      })
      await tx.usageCounter.upsert({
        where: { organizationId_resourceKey: { organizationId, resourceKey: 'locations' } },
        create: { organizationId, resourceKey: 'locations', used: currentCount + 1 },
        update: { used: currentCount + 1 },
      })
      return location
    })
  }

  static async getLocations(organizationId: string, options?: { includeArchived?: boolean }) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.location.findMany({
        where: {
          organizationId,
          deletedAt: null,
          ...(options?.includeArchived ? {} : { status: 'ACTIVE' }),
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }

  static async getLocationById(organizationId: string, locationId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const location = await tx.location.findFirst({
        where: { id: locationId, organizationId, deletedAt: null },
      })
      if (!location) throw new Error('Location not found')
      return location
    })
  }

  static async updateLocation(organizationId: string, locationId: string, data: Partial<{ name: string | undefined; code: string | undefined; address: string | undefined; timezone: string | undefined; status: 'ACTIVE' | 'ARCHIVED' | undefined }>) {
    return withTenantContext(organizationId, async (tx) => {
      const location = await tx.location.findFirst({
        where: { id: locationId, organizationId, deletedAt: null },
        select: { id: true },
      })
      if (!location) throw new Error('Location not found')
      return tx.location.update({
        where: { id: locationId },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.code !== undefined ? { code: data.code } : {}),
          ...(data.address !== undefined ? { address: data.address } : {}),
          ...(data.timezone !== undefined ? { timezone: data.timezone } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
        },
      })
    })
  }

  static async deleteLocation(organizationId: string, locationId: string, deletedBy?: string) {
    await this.getLocationById(organizationId, locationId)

    return withTenantContext(organizationId, async (tx) => {
      return tx.location.update({
        where: { id: locationId },
        data: {
          deletedAt: new Date(),
          deletedBy: deletedBy ?? null,
          status: 'ARCHIVED',
        },
      })
    })
  }
}
