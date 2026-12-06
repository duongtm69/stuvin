import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ResourceService } from '../src/resource.service'
import type { TenantContext } from '../src/appointment.types'

describe('ResourceService', () => {
  const mockDb = {
    location: {
      findFirst: vi.fn(),
    },
    room: {
      findFirst: vi.fn(),
    },
    resource: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  } as any

  const service = new ResourceService(mockDb)

  const ctx: TenantContext = {
    organizationId: 'org_test_resource',
    userId: 'usr_admin',
    role: 'OWNER',
    permissions: ['appointment_resource.manage', 'appointment.read'],
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates a new equipment resource with default version 1', async () => {
    mockDb.location.findFirst.mockResolvedValueOnce({
      id: 'loc_1',
      organizationId: 'org_test_resource',
      status: 'ACTIVE',
    })

    mockDb.resource.create.mockResolvedValueOnce({
      id: 'res_1',
      organizationId: 'org_test_resource',
      locationId: 'loc_1',
      name: 'Pilates Reformer A',
      type: 'EQUIPMENT',
      status: 'ACTIVE',
      version: 1,
    })

    const resource = await service.createResource(ctx, {
      locationId: 'loc_1',
      name: 'Pilates Reformer A',
      type: 'EQUIPMENT',
    })

    expect(resource.id).toBe('res_1')
    expect(resource.version).toBe(1)
    expect(mockDb.resource.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org_test_resource',
        locationId: 'loc_1',
        roomId: null,
        name: 'Pilates Reformer A',
        code: null,
        type: 'EQUIPMENT',
        status: 'ACTIVE',
        version: 1,
      },
      include: {
        location: true,
        room: true,
      },
    })
  })

  it('rejects creating a resource under an ARCHIVED location', async () => {
    mockDb.location.findFirst.mockResolvedValueOnce({
      id: 'loc_archived',
      status: 'ARCHIVED',
    })

    await expect(
      service.createResource(ctx, {
        locationId: 'loc_archived',
        name: 'Treadmill 1',
      })
    ).rejects.toThrow('Cannot add resource to ARCHIVED location')
  })

  it('enforces OCC version check during resource update', async () => {
    mockDb.resource.findFirst.mockResolvedValueOnce({
      id: 'res_1',
      organizationId: 'org_test_resource',
      version: 3, // Current DB version is 3
    })

    // Calling with stale expectedVersion 2
    await expect(
      service.updateResource(ctx, 'res_1', {
        name: 'Updated Name',
        expectedVersion: 2,
      })
    ).rejects.toThrow('OCC Conflict')

    expect(mockDb.resource.update).not.toHaveBeenCalled()
  })

  it('successfully updates and increments version when OCC expectedVersion matches', async () => {
    mockDb.resource.findFirst.mockResolvedValueOnce({
      id: 'res_1',
      organizationId: 'org_test_resource',
      version: 3,
    })

    mockDb.resource.update.mockResolvedValueOnce({
      id: 'res_1',
      name: 'Updated Name',
      version: 4,
    })

    const updated = await service.updateResource(ctx, 'res_1', {
      name: 'Updated Name',
      expectedVersion: 3,
    })

    expect(updated.version).toBe(4)
    expect(mockDb.resource.update).toHaveBeenCalledWith({
      where: {
        id: 'res_1',
        organizationId: 'org_test_resource',
      },
      data: {
        name: 'Updated Name',
        version: { increment: 1 },
      },
      include: {
        location: true,
        room: true,
      },
    })
  })
})
