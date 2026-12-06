import { withTenantContext } from '@stuvin/db'

export class RoomService {
  static async createRoom(organizationId: string, locationId: string, data: { name: string; code?: string | undefined; capacity?: number | undefined }) {
    return withTenantContext(organizationId, async (tx) => {
      const location = await tx.location.findFirst({
        where: { id: locationId, organizationId, status: 'ACTIVE', deletedAt: null },
      })

      if (!location) {
        throw new Error('Location not found or does not belong to this organization')
      }

      return tx.room.create({
        data: {
          organizationId,
          locationId,
          name: data.name,
          code: data.code ?? null,
          capacity: data.capacity ?? null,
        },
      })
    })
  }

  static async getRooms(organizationId: string, locationId?: string, options?: { includeArchived?: boolean }) {
    return withTenantContext(organizationId, async (tx) => {
      return tx.room.findMany({
        where: {
          organizationId,
          ...(locationId ? { locationId } : {}),
          deletedAt: null,
          ...(options?.includeArchived ? {} : { status: 'ACTIVE' }),
        },
        orderBy: { createdAt: 'desc' },
      })
    })
  }

  static async getRoomById(organizationId: string, roomId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const room = await tx.room.findFirst({
        where: { id: roomId, organizationId, deletedAt: null },
      })
      if (!room) throw new Error('Room not found')
      return room
    })
  }

  static async updateRoom(organizationId: string, roomId: string, data: Partial<{ name: string | undefined; code: string | undefined; capacity: number | undefined; status: 'ACTIVE' | 'ARCHIVED' | undefined }>) {
    return withTenantContext(organizationId, async (tx) => {
      const room = await tx.room.findFirst({
        where: { id: roomId, organizationId, deletedAt: null },
        select: { id: true },
      })
      if (!room) throw new Error('Room not found')
      return tx.room.update({
        where: { id: roomId },
        data: {
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.code !== undefined ? { code: data.code } : {}),
          ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
        },
      })
    })
  }

  static async deleteRoom(organizationId: string, roomId: string, deletedBy?: string) {
    await this.getRoomById(organizationId, roomId)

    return withTenantContext(organizationId, async (tx) => {
      return tx.room.update({
        where: { id: roomId },
        data: {
          deletedAt: new Date(),
          deletedBy: deletedBy ?? null,
          status: 'ARCHIVED',
        },
      })
    })
  }
}
