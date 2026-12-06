import type { TenantPrismaClient } from '@stuvin/db'
import { ResourcePolicies } from './policies.ts'
import type {
  TenantContext,
  CreateResourceInput,
  UpdateResourceInput,
  ResourceStatus,
  ResourceType,
} from './appointment.types.ts'

export class ResourceService {
  constructor(private readonly db: TenantPrismaClient) {}

  async createResource(ctx: TenantContext, input: CreateResourceInput) {
    await ResourcePolicies.canManage(ctx)

    // 1. Verify location exists and belongs to tenant
    const location = await this.db.location.findFirst({
      where: {
        id: input.locationId,
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
    })
    if (!location) {
      throw new Error(`Location not found: ${input.locationId}`)
    }
    if (location.status === 'ARCHIVED') {
      throw new Error(`Cannot add resource to ARCHIVED location: ${input.locationId}`)
    }

    // 2. Verify optional room belongs to location and tenant
    if (input.roomId) {
      const room = await this.db.room.findFirst({
        where: {
          id: input.roomId,
          locationId: input.locationId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })
      if (!room) {
        throw new Error(`Room not found in location: ${input.roomId}`)
      }
      if (room.status === 'ARCHIVED') {
        throw new Error(`Cannot add resource to ARCHIVED room: ${input.roomId}`)
      }
    }

    return this.db.resource.create({
      data: {
        organizationId: ctx.organizationId,
        locationId: input.locationId,
        roomId: input.roomId ?? null,
        name: input.name,
        code: input.code ?? null,
        type: input.type ?? 'EQUIPMENT',
        status: input.status ?? 'ACTIVE',
        version: 1,
      },
      include: {
        location: true,
        room: true,
      },
    })
  }

  async updateResource(ctx: TenantContext, resourceId: string, input: UpdateResourceInput) {
    await ResourcePolicies.canManage(ctx)

    const existing = await this.db.resource.findFirst({
      where: {
        id: resourceId,
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
    })
    if (!existing) {
      throw new Error(`Resource not found: ${resourceId}`)
    }

    if (existing.version !== input.expectedVersion) {
      const error = new Error(`OCC Conflict: Resource has been modified. Expected version ${input.expectedVersion}, got ${existing.version}`)
      ;(error as unknown as { code: string }).code = 'OCC_CONFLICT'
      throw error
    }

    if (input.roomId) {
      const room = await this.db.room.findFirst({
        where: {
          id: input.roomId,
          locationId: existing.locationId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })
      if (!room || room.status === 'ARCHIVED') {
        throw new Error(`Valid room not found: ${input.roomId}`)
      }
    }

    return this.db.resource.update({
      where: {
        id: resourceId,
        organizationId: ctx.organizationId,
      },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.code !== undefined && { code: input.code }),
        ...(input.roomId !== undefined && { roomId: input.roomId }),
        ...(input.type !== undefined && { type: input.type }),
        ...(input.status !== undefined && { status: input.status }),
        version: { increment: 1 },
      },
      include: {
        location: true,
        room: true,
      },
    })
  }

  async archiveResource(ctx: TenantContext, resourceId: string, expectedVersion: number) {
    await ResourcePolicies.canManage(ctx)

    return this.updateResource(ctx, resourceId, {
      status: 'ARCHIVED',
      expectedVersion,
    })
  }

  async getResourceById(ctx: TenantContext, resourceId: string) {
    await ResourcePolicies.canRead(ctx)

    const resource = await this.db.resource.findFirst({
      where: {
        id: resourceId,
        organizationId: ctx.organizationId,
        deletedAt: null,
      },
      include: {
        location: true,
        room: true,
      },
    })
    if (!resource) {
      throw new Error(`Resource not found: ${resourceId}`)
    }
    return resource
  }

  async listResources(
    ctx: TenantContext,
    filter?: {
      locationId?: string | undefined
      roomId?: string | undefined
      status?: ResourceStatus | undefined
      type?: ResourceType | undefined
    }
  ) {
    await ResourcePolicies.canRead(ctx)

    return this.db.resource.findMany({
      where: {
        organizationId: ctx.organizationId,
        deletedAt: null,
        ...(filter?.locationId && { locationId: filter.locationId }),
        ...(filter?.roomId && { roomId: filter.roomId }),
        ...(filter?.status ? { status: filter.status } : { status: { not: 'ARCHIVED' } }),
        ...(filter?.type && { type: filter.type }),
      },
      include: {
        location: true,
        room: true,
      },
      orderBy: { createdAt: 'desc' },
    })
  }
}
