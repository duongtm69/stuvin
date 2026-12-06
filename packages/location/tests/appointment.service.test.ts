import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AppointmentService } from '../src/appointment.service'
import type { TenantContext } from '../src/appointment.types'
import { Prisma } from '@stuvin/db'

// Declared unit protocol doubles; actual session/row locks are covered by native lifecycle tests.
vi.mock('../src/appointment-staff-lifecycle.ts', () => ({
  authorizeAppointmentStaffMutation: vi.fn(),
  lockAppointmentStaffMutation: vi.fn(),
}))

describe('AppointmentService Lifecycle & Invariants', () => {
  let mockDb: any
  let service: AppointmentService

  const ctx: TenantContext = {
    organizationId: 'org_test_appt',
    userId: 'usr_admin',
    role: 'OWNER',
    permissions: ['appointment.manage', 'appointment.read'],
  }

  beforeEach(() => {
    vi.clearAllMocks()

    mockDb = {
      appointment: {
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn(),
        update: vi.fn(),
      },
      classSession: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
      },
      offering: {
        findFirst: vi.fn(),
      },
      offeringPrice: {
        findFirst: vi.fn(),
      },
      teacher: {
        findFirst: vi.fn(),
      },
      instructorProfile: {
        findFirst: vi.fn(),
      },
      location: {
        findFirst: vi.fn().mockResolvedValue({ id: 'loc_1', status: 'ACTIVE', deletedAt: null }),
      },
      room: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      resource: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      appointmentResource: {
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn(),
        createMany: vi.fn(),
      },
      outboxEvent: {
        create: vi.fn(),
      },
      $transaction: vi.fn(async (cb: any) => cb(mockDb)),
    }

    service = new AppointmentService(mockDb)
  })

  it('transitions REQUESTED to HELD with holdExpiresAt', async () => {
    mockDb.appointment.findFirst.mockResolvedValueOnce({
      id: 'appt_1',
      organizationId: ctx.organizationId,
      status: 'REQUESTED',
      version: 1,
      startAt: new Date('2026-09-01T14:00:00Z'),
      endAt: new Date('2026-09-01T15:00:00Z'),
      teacherId: 'tch_1',
      locationId: 'loc_1',
      resources: [],
    })
    mockDb.appointment.findMany.mockResolvedValue([])

    mockDb.appointment.update.mockResolvedValueOnce({
      id: 'appt_1',
      status: 'HELD',
      version: 2,
    })

    const held = await service.holdAppointment(ctx, 'appt_1', {
      holdDurationMinutes: 15,
      expectedVersion: 1,
    })

    expect(held.status).toBe('HELD')
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: 'appointment.held',
      }),
    })
  })

  it('confirms appointment, locks price snapshot, and increments OCC version', async () => {
    mockDb.appointment.findFirst.mockResolvedValueOnce({
      id: 'appt_1',
      organizationId: ctx.organizationId,
      status: 'HELD',
      version: 2,
      startAt: new Date('2026-09-01T14:00:00Z'),
      endAt: new Date('2026-09-01T15:00:00Z'),
      durationMinutes: 60,
      teacherId: 'tch_1',
      locationId: 'loc_1',
      offeringId: 'off_1',
      resources: [],
      offering: { name: 'Private PT', type: 'SERVICE' },
      teacher: { fullName: 'Coach Dan' },
      location: { name: 'Studio 1' },
      room: null,
    })
    mockDb.appointment.findMany.mockResolvedValue([])
    mockDb.offeringPrice.findFirst.mockResolvedValueOnce({
      amount: new Prisma.Decimal(500000),
      currency: 'VND',
    })

    mockDb.appointment.update.mockResolvedValueOnce({
      id: 'appt_1',
      status: 'CONFIRMED',
      priceAmount: new Prisma.Decimal(500000),
      currency: 'VND',
      version: 3,
    })

    const confirmed = await service.confirmAppointment(ctx, 'appt_1', {
      expectedVersion: 2,
    })

    expect(confirmed.status).toBe('CONFIRMED')
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: 'appointment.confirmed',
      }),
    })
  })

  it('reschedules an appointment, checks new slot overlaps, and increments version', async () => {
    mockDb.appointment.findFirst.mockResolvedValueOnce({
      id: 'appt_1',
      organizationId: ctx.organizationId,
      status: 'CONFIRMED',
      version: 3,
      startAt: new Date('2026-09-01T14:00:00Z'),
      endAt: new Date('2026-09-01T15:00:00Z'),
      durationMinutes: 60,
      teacherId: 'tch_1',
      locationId: 'loc_1',
      roomId: null,
      resources: [],
    })
    mockDb.appointment.findMany.mockResolvedValue([]) // New slot is clear

    mockDb.appointment.update.mockResolvedValueOnce({
      id: 'appt_1',
      status: 'CONFIRMED',
      startAt: new Date('2026-09-01T16:00:00Z'),
      endAt: new Date('2026-09-01T17:00:00Z'),
      version: 4,
    })

    const rescheduled = await service.rescheduleAppointment(ctx, 'appt_1', {
      startAt: '2026-09-01T16:00:00Z',
      expectedVersion: 3,
    })

    expect(rescheduled.version).toBe(4)
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: 'appointment.rescheduled',
      }),
    })
  })

  it('cancels appointment with reason and emits appointment.cancelled', async () => {
    mockDb.appointment.findFirst.mockResolvedValueOnce({
      id: 'appt_1',
      organizationId: ctx.organizationId,
      status: 'CONFIRMED',
      version: 4,
    })

    mockDb.appointment.update.mockResolvedValueOnce({
      id: 'appt_1',
      status: 'CANCELLED',
      cancellationReason: 'Customer request',
      version: 5,
    })

    const cancelled = await service.cancelAppointment(ctx, 'appt_1', {
      cancellationReason: 'Customer request',
      expectedVersion: 4,
    })

    expect(cancelled.status).toBe('CANCELLED')
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventType: 'appointment.cancelled',
      }),
    })
  })

  it('scans and expires outdated HELD holds', async () => {
    mockDb.appointment.findMany.mockResolvedValueOnce([
      { id: 'appt_held_1', organizationId: ctx.organizationId },
      { id: 'appt_held_2', organizationId: ctx.organizationId },
    ])

    const expiredCount = await service.expireHolds(ctx)

    expect(expiredCount).toBe(2)
    expect(mockDb.appointment.update).toHaveBeenCalledTimes(2)
    expect(mockDb.outboxEvent.create).toHaveBeenCalledTimes(2)
  })

  it('Task 0.2: getAvailableRoomsForAppointment resolves free rooms and suggests single room', async () => {
    mockDb.appointment.findFirst.mockResolvedValueOnce({
      id: 'appt_req_1',
      organizationId: ctx.organizationId,
      locationId: 'loc_1',
      startAt: new Date('2026-08-25T10:00:00Z'),
      endAt: new Date('2026-08-25T11:00:00Z'),
      status: 'REQUESTED',
      resources: [],
    })

    mockDb.room.findMany.mockResolvedValueOnce([
      { id: 'room_1', name: 'Room 1', capacity: 1, locationId: 'loc_1', status: 'ACTIVE' },
      { id: 'room_2', name: 'Room 2', capacity: 2, locationId: 'loc_1', status: 'ACTIVE' },
    ])

    // Overlap checks: room_1 has no overlap, room_2 has conflict
    mockDb.appointment.findMany.mockImplementation((args: any) => {
      if (args?.where?.roomId === 'room_2') {
        return Promise.resolve([{ id: 'appt_other', status: 'CONFIRMED', startAt: new Date(), endAt: new Date() }])
      }
      return Promise.resolve([])
    })

    const res = await service.getAvailableRoomsForAppointment(ctx, 'appt_req_1')
    expect(res.appointmentId).toBe('appt_req_1')
    expect(res.availableRooms).toHaveLength(2)
    expect(res.availableRooms[0]?.isAvailable).toBe(true)
    expect(res.availableRooms[1]?.isAvailable).toBe(false)
    expect(res.suggestedRoomId).toBe('room_1') // Exactly 1 free room
  })

  it('Task 0.2: confirmAppointment with roomId updates appointment room', async () => {
    mockDb.appointment.findFirst.mockResolvedValueOnce({
      id: 'appt_req_2',
      organizationId: ctx.organizationId,
      locationId: 'loc_1',
      teacherId: 'teach_1',
      offeringId: 'off_1',
      startAt: new Date('2026-08-25T10:00:00Z'),
      endAt: new Date('2026-08-25T11:00:00Z'),
      status: 'REQUESTED',
      version: 1,
      resources: [],
      offering: { name: 'Private Yoga', type: 'APPOINTMENT' },
      teacher: { fullName: 'Teacher 1' },
      location: { name: 'Main Studio' },
      room: null,
    })

    mockDb.room.findFirst
      .mockResolvedValueOnce({ id: 'room_1', status: 'ACTIVE', locationId: 'loc_1' })
      .mockResolvedValueOnce({ id: 'room_1', name: 'Room 1' })

    mockDb.appointment.findFirst.mockResolvedValueOnce(null) // No overlap
    mockDb.classSession = { findFirst: vi.fn().mockResolvedValue(null) }

    mockDb.appointment.update.mockResolvedValueOnce({
      id: 'appt_req_2',
      status: 'CONFIRMED',
      roomId: 'room_1',
      version: 2,
    })

    const confirmed = await service.confirmAppointment(ctx, 'appt_req_2', {
      roomId: 'room_1',
      expectedVersion: 1,
    })

    expect(confirmed.status).toBe('CONFIRMED')
    expect(mockDb.appointment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CONFIRMED',
          roomId: 'room_1',
        }),
      })
    )
  })
})
