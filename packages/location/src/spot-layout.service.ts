import { prisma, Prisma } from '@stuvin/db'


export class SpotLayoutService {
  static async createLayout(organizationId: string, roomId: string, data: { name: string; spots: { label: string; x: number; y: number; ordering: number; metadata?: unknown }[] }) {
    // Validate room ownership
    const room = await prisma.room.findFirst({
      where: { id: roomId, organizationId, deletedAt: null },
    })

    if (!room) {
      throw new Error('Room not found or does not belong to this organization')
    }

    return prisma.$transaction(async (tx) => {
      const layout = await tx.spotLayout.create({
        data: {
          organizationId,
          roomId,
          name: data.name,
        },
      })

      if (data.spots && data.spots.length > 0) {
        await tx.spot.createMany({
          data: data.spots.map((s) => ({
            organizationId,
            spotLayoutId: layout.id,
            label: s.label,
            x: s.x,
            y: s.y,
            ordering: s.ordering,
            metadata: s.metadata || {},
          })),
        })
      }

      return tx.spotLayout.findUnique({
        where: { id: layout.id },
        include: { spots: true },
      })
    })
  }

  static async getLayoutById(organizationId: string, layoutId: string) {
    const layout = await prisma.spotLayout.findFirst({
      where: { id: layoutId, organizationId, deletedAt: null },
      include: { spots: { where: { deletedAt: null }, orderBy: { ordering: 'asc' } } },
    })
    if (!layout) throw new Error('Spot Layout not found')
    return layout
  }

  /**
   * Update SpotLayout using Optimistic Concurrency Control (OCC)
   */
  static async updateLayout(
    organizationId: string,
    layoutId: string,
    expectedVersion: number,
    data: {
      name?: string
      status?: 'ACTIVE' | 'ARCHIVED'
      spots?: { label: string; x: number; y: number; ordering: number; metadata?: unknown }[]
    }
  ) {
    // 1. Verify existence & ownership
    const layout = await this.getLayoutById(organizationId, layoutId)

    // If structural spot changes are attempted, verify layout is not historically referenced
    if (data.spots) {
      const labels = data.spots.map(s => s.label)
      const uniqueLabels = new Set(labels)
      if (labels.length !== uniqueLabels.size) {
        throw new Error('Duplicate spot labels are not allowed.')
      }

      const isReferenced = await this.isLayoutReferenced(organizationId, layoutId, layout.roomId)
      if (isReferenced) {
        throw new Error('Cannot structurally modify a SpotLayout that is historically referenced. Please create a new revision or layout instead.')
      }
    }

    // 2. Perform optimistic update within a transaction
    try {
      return await prisma.$transaction(async (tx) => {
        // Update layout (and bump version)
        await tx.spotLayout.update({
          where: {
            id: layoutId,
            version: expectedVersion, // OCC check
          },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.status !== undefined ? { status: data.status } : {}),
            version: { increment: 1 }, // OCC increment
          },
        })

        // Replace spots if provided using atomic diff
        if (data.spots) {
          const currentSpots = await tx.spot.findMany({
            where: { spotLayoutId: layoutId, deletedAt: null },
          })
          
          const currentSpotLabels = new Map(currentSpots.map(s => [s.label, s]))
          const inputSpotLabels = new Set(data.spots.map(s => s.label))

          // 1. Soft-delete spots that are no longer in input
          const toDelete = currentSpots.filter(s => !inputSpotLabels.has(s.label))
          if (toDelete.length > 0) {
            await tx.spot.updateMany({
              where: { id: { in: toDelete.map(s => s.id) } },
              data: { deletedAt: new Date(), status: 'UNAVAILABLE' },
            })
          }

          // 2. Upsert (update existing, create new)
          for (const s of data.spots) {
            const existing = currentSpotLabels.get(s.label)
            if (existing) {
              await tx.spot.update({
                where: { id: existing.id },
                data: {
                  x: s.x,
                  y: s.y,
                  ordering: s.ordering,
                  metadata: (s.metadata as Prisma.InputJsonValue) || {},
                },
              })
            } else {
              await tx.spot.create({
                data: {
                  organizationId,
                  spotLayoutId: layoutId,
                  label: s.label,
                  x: s.x,
                  y: s.y,
                  ordering: s.ordering,
                  metadata: (s.metadata as Prisma.InputJsonValue) || {},
                },
              })
            }
          }
        }

        return tx.spotLayout.findUnique({
          where: { id: layoutId },
          include: { spots: { where: { deletedAt: null }, orderBy: { ordering: 'asc' } } },
        })
      })
    } catch (err: unknown) {
      // Prisma throws P2025 (Record to update not found) if the version mismatched or id didn't exist
      if (err && typeof err === 'object' && 'code' in err && err.code === 'P2025') {
        throw new Error('Concurrency Error: The Spot Layout was modified by another user. Please refresh and try again.')
      }
      throw err
    }
  }

  /**
   * Check if a SpotLayout or its room is historically referenced by schedules.
   */
  static async isLayoutReferenced(organizationId: string, layoutId: string, roomId?: string): Promise<boolean> {
    const targetRoomId = roomId || (await prisma.spotLayout.findUnique({ where: { id: layoutId }, select: { roomId: true } }))?.roomId
    if (!targetRoomId) return false

    const count = await prisma.classSchedule.count({
      where: {
        organizationId,
        roomId: targetRoomId,
        deletedAt: null,
      },
    })
    return count > 0
  }
}
