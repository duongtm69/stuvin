import { describe, it, expect, vi, beforeEach } from 'vitest'
import { RoomService } from '../src/room.service'
import { LocationService } from '../src/location.service'
import { SpotLayoutService } from '../src/spot-layout.service'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => ({
  withTenantContext: vi.fn(async (_organizationId, cb) => cb(prisma)),
  prisma: {
    location: { findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
    room: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    usageCounter: { upsert: vi.fn() },
    spotLayout: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    spot: { createMany: vi.fn() },
    classSchedule: { count: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(async (cb) => cb(prisma)),
  },
}))

describe('Location Domain - Tenant Isolation & Concurrency', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ id: 'org_A' }])
  })

  it('prevents creating a Room if Location belongs to another organization', async () => {
    // Mock location findFirst returning null (which simulates the where { id: locId, organizationId } check failing)
    vi.mocked(prisma.location.findFirst).mockResolvedValueOnce(null)

    await expect(
      RoomService.createRoom('org_A', 'loc_B', { name: 'Room 1' })
    ).rejects.toThrow('Location not found or does not belong to this organization')

    expect(prisma.location.findFirst).toHaveBeenCalledWith({
      where: { id: 'loc_B', organizationId: 'org_A', status: 'ACTIVE', deletedAt: null },
    })
    expect(prisma.room.create).not.toHaveBeenCalled()
  })

  it('enforces location quota before creation inside the tenant transaction', async () => {
    vi.mocked(prisma.location.count).mockResolvedValueOnce(2)

    await expect(
      LocationService.createLocation('org_A', { name: 'Cơ sở A' }, 2),
    ).rejects.toThrow(/Quota exceeded/)

    expect(prisma.$queryRaw).toHaveBeenCalled()
    expect(prisma.location.count).toHaveBeenCalledWith({
      where: { organizationId: 'org_A', deletedAt: null },
    })
    expect(prisma.location.create).not.toHaveBeenCalled()
    expect(prisma.usageCounter.upsert).not.toHaveBeenCalled()
  })

  it('creates a location and updates usage from the actual row count', async () => {
    vi.mocked(prisma.location.count).mockResolvedValueOnce(1)
    vi.mocked(prisma.location.create).mockResolvedValueOnce({ id: 'loc_new' } as never)

    const location = await LocationService.createLocation('org_A', { name: 'Cơ sở mới' }, 3)

    expect(location.id).toBe('loc_new')
    expect(prisma.location.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org_A',
        name: 'Cơ sở mới',
        code: null,
        address: null,
        timezone: null,
      },
    })
    expect(prisma.usageCounter.upsert).toHaveBeenCalledWith({
      where: { organizationId_resourceKey: { organizationId: 'org_A', resourceKey: 'locations' } },
      create: { organizationId: 'org_A', resourceKey: 'locations', used: 2 },
      update: { used: 2 },
    })
  })

  it('rejects cross-tenant location and room updates before writing', async () => {
    vi.mocked(prisma.location.findFirst).mockResolvedValueOnce(null)
    vi.mocked(prisma.room.findFirst).mockResolvedValueOnce(null)

    await expect(LocationService.updateLocation('org_A', 'loc_B', { name: 'Tên mới' })).rejects.toThrow('Location not found')
    await expect(RoomService.updateRoom('org_A', 'room_B', { name: 'Tên mới' })).rejects.toThrow('Room not found')
    expect(prisma.location.findFirst).toHaveBeenCalledWith({
      where: { id: 'loc_B', organizationId: 'org_A', deletedAt: null },
      select: { id: true },
    })
    expect(prisma.room.findFirst).toHaveBeenCalledWith({
      where: { id: 'room_B', organizationId: 'org_A', deletedAt: null },
      select: { id: true },
    })
    expect(prisma.location.update).not.toHaveBeenCalled()
    expect(prisma.room.update).not.toHaveBeenCalled()
  })

  it('prevents creating a SpotLayout if Room belongs to another organization', async () => {
    vi.mocked(prisma.room.findFirst).mockResolvedValueOnce(null)

    await expect(
      SpotLayoutService.createLayout('org_A', 'room_B', { name: 'Layout', spots: [] })
    ).rejects.toThrow('Room not found or does not belong to this organization')

    expect(prisma.room.findFirst).toHaveBeenCalledWith({
      where: { id: 'room_B', organizationId: 'org_A', deletedAt: null },
    })
    expect(prisma.spotLayout.create).not.toHaveBeenCalled()
  })

  it('uses Optimistic Concurrency Control (OCC) for SpotLayout updates', async () => {
    vi.mocked(prisma.spotLayout.findFirst).mockResolvedValueOnce({ id: 'layout_1', version: 2 } as never)
    vi.mocked(prisma.spotLayout.update).mockResolvedValueOnce({} as never)

    await SpotLayoutService.updateLayout('org_A', 'layout_1', 2, { name: 'New Name' })

    expect(prisma.spotLayout.update).toHaveBeenCalledWith({
      where: {
        id: 'layout_1',
        version: 2, // Must include version check!
      },
      data: {
        name: 'New Name',
        version: { increment: 1 },
      },
    })
  })

  it('throws an error if OCC check fails (silent lost update prevented)', async () => {
    vi.mocked(prisma.spotLayout.findFirst).mockResolvedValueOnce({ id: 'layout_1' } as never)
    vi.mocked(prisma.spotLayout.update).mockRejectedValueOnce({ code: 'P2025' } as never)

    await expect(
      SpotLayoutService.updateLayout('org_A', 'layout_1', 2, { name: 'New Name' })
    ).rejects.toThrow('Concurrency Error')
  })

  it('throws an error if duplicate spot labels are provided on update', async () => {
    vi.mocked(prisma.spotLayout.findFirst).mockResolvedValueOnce({ id: 'layout_1', version: 2 } as never)

    await expect(
      SpotLayoutService.updateLayout('org_A', 'layout_1', 2, {
        spots: [
          { label: 'A1', x: 0, y: 0, ordering: 1 },
          { label: 'A1', x: 1, y: 1, ordering: 2 }, // Duplicate!
        ],
      })
    ).rejects.toThrow('Duplicate spot labels are not allowed.')

    expect(prisma.spotLayout.update).not.toHaveBeenCalled()
  })

  it('rejects structural spot edits if the SpotLayout is historically referenced by class schedules', async () => {
    vi.mocked(prisma.spotLayout.findFirst).mockResolvedValueOnce({ id: 'layout_1', roomId: 'room_1', version: 1 } as never)
    vi.mocked(prisma.classSchedule.count).mockResolvedValueOnce(1) // Layout is referenced by a schedule

    await expect(
      SpotLayoutService.updateLayout('org_A', 'layout_1', 1, {
        spots: [{ label: 'A1', x: 0, y: 0, ordering: 1 }],
      })
    ).rejects.toThrow('Cannot structurally modify a SpotLayout that is historically referenced. Please create a new revision or layout instead.')

    expect(prisma.spotLayout.update).not.toHaveBeenCalled()
  })
})
