/** Native PostgreSQL concurrency oracle. Permissions below are explicit trusted-context
 * fixtures; app-role RLS is exercised without modifying the global permission catalog.
 */
import { describe, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import type { PrismaClient } from '@stuvin/db'
import type { AppointmentService } from '../src/appointment.service.ts'
import { appointmentConcurrencyAllocationRequested, createAppointmentConcurrencyFixture } from './helpers/appointment-concurrency-fixture.ts'

const slotBase = new Date()
slotBase.setUTCDate(slotBase.getUTCDate() + 14)
slotBase.setUTCHours(0, 0, 0, 0)
const slotAt = (day: number, hour: number) => new Date(slotBase.getTime() + day * 86400000 + hour * 3600000).toISOString()

describe.skipIf(!appointmentConcurrencyAllocationRequested())('Appointment Database-Safe Concurrency & Invariants (Real Database) — requires an approved appointment clone', () => {
  const fixture = createAppointmentConcurrencyFixture(), TEST_ORG = fixture.organizationId, ctx = fixture.context
  const { it } = fixture
  let prisma: PrismaClient
  let appointmentService: AppointmentService

  let offeringId: string
  let teacherId: string
  let locationId: string
  let roomId: string
  let resourceId: string

  beforeAll(() => fixture.afterPending(async () => {
    const initialized = await fixture.initialize()
    prisma = initialized.owner
    appointmentService = initialized.service
  }))

  afterEach(fixture.drain)

  beforeEach(test => fixture.afterPending(async () => {
    await fixture.reset()
    // Setup base fixtures
    const location = await prisma.location.create({
      data: {
        organizationId: TEST_ORG,
        name: 'Main Studio',
        address: '123 Concurrency Way',
        timezone: 'Asia/Ho_Chi_Minh',
        status: 'ACTIVE',
      },
    })
    locationId = location.id

    const room = await prisma.room.create({
      data: {
        organizationId: TEST_ORG,
        locationId,
        name: 'Private Room 1',
        capacity: 2,
        status: 'ACTIVE',
      },
    })
    roomId = room.id

    const resource = await prisma.resource.create({
      data: {
        organizationId: TEST_ORG,
        locationId,
        roomId,
        name: 'Pilates Reformer A1',
        type: 'EQUIPMENT',
        status: 'ACTIVE',
      },
    })
    resourceId = resource.id

    const staff = await prisma.staffProfile.create({
      data: {
        organizationId: TEST_ORG,
        fullName: 'Master Coach Alan',
        email: 'alan@concurrency.test',
        status: 'ACTIVE',
      },
    })
    const instructor = await prisma.instructorProfile.create({
      data: {
        organizationId: TEST_ORG,
        staffProfileId: staff.id,
        fullName: 'Master Coach Alan',
        status: 'ACTIVE',
      },
    })
    teacherId = instructor.id

    const offering = await prisma.offering.create({
      data: {
        organizationId: TEST_ORG,
        name: 'Private 1-on-1 Pilates Session',
        type: 'SERVICE',
        status: 'ACTIVE',
        prices: {
          create: {
            organizationId: TEST_ORG,
            amount: 750000,
            currency: 'VND',
            effectiveFrom: new Date('2026-01-01T00:00:00Z'),
            status: 'ACTIVE',
          },
        },
      },
    })
    offeringId = offering.id
  }, test.signal))

  afterAll(() => fixture.dispose())

  // ----------------------------------------------------------------
  // 1. Real-Database Concurrency Test
  // ----------------------------------------------------------------

  it('handles two simultaneous bookings for same slot/instructor/room/resource: exactly 1 succeeds, 1 SCHEDULE_CONFLICT, database has 1 reservation', async () => {
    const slot = {
      offeringId,
      teacherId,
      locationId,
      roomId,
      resourceIds: [resourceId],
      startAt: slotAt(0, 9),
      durationMinutes: 60,
    }

    const [res1, res2] = await Promise.allSettled([
      appointmentService.requestAppointment(ctx, { ...slot, notes: 'Client A request' }),
      appointmentService.requestAppointment(ctx, { ...slot, notes: 'Client B request' }),
    ])

    const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled')
    const rejected = [res1, res2].filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)

    const rejectionReason = (rejected[0] as PromiseRejectedResult).reason
    expect(rejectionReason.message).toMatch(/Schedule Conflict|Overlap Conflict/i)
    expect(rejectionReason.code).toBe('SCHEDULE_CONFLICT')

    // Confirm database has exactly 1 active appointment in this interval
    const inDb = await prisma.appointment.findMany({
      where: {
        organizationId: TEST_ORG,
        instructorProfileId: teacherId,
        startAt: new Date(slotAt(0, 9)),
      },
    })
    expect(inDb.length).toBe(1)
    expect(inDb[0]!.status).toBe('REQUESTED')
  })

  // ----------------------------------------------------------------
  // 2. Reject Confirmation of Expired Hold
  // ----------------------------------------------------------------

  it('rejects confirmation of an appointment when hold has expired', async () => {
    const appt = await appointmentService.requestAppointment(ctx, {
      offeringId,
      teacherId,
      locationId,
      roomId,
      startAt: slotAt(1, 14),
      durationMinutes: 45,
    })

    // Manually set appointment to HELD with expired timestamp in the past
    await prisma.appointment.update({
      where: { id: appt.id },
      data: {
        status: 'HELD',
        holdExpiresAt: new Date(Date.now() - 10000), // 10s ago
      },
    })

    await expect(
      appointmentService.confirmAppointment(ctx, appt.id, { expectedVersion: 1 })
    ).rejects.toThrow(/Hold has expired/i)
  })

  // ----------------------------------------------------------------
  // 3. Hold Expiration Cleanup is Idempotent
  // ----------------------------------------------------------------

  it('performs idempotent hold expiration cleanup', async () => {
    const appt1 = await appointmentService.requestAppointment(ctx, {
      offeringId,
      teacherId,
      locationId,
      startAt: slotAt(2, 8),
      durationMinutes: 60,
    })

    const appt2 = await appointmentService.requestAppointment(ctx, {
      offeringId,
      teacherId,
      locationId,
      startAt: slotAt(2, 10),
      durationMinutes: 60,
    })

    // Mark both as HELD with past holdExpiresAt
    await prisma.appointment.updateMany({
      where: { id: { in: [appt1.id, appt2.id] } },
      data: {
        status: 'HELD',
        holdExpiresAt: new Date(Date.now() - 30000),
      },
    })

    // First scan: should expire 2
    const expiredCount1 = await appointmentService.expireHolds(ctx)
    expect(expiredCount1).toBe(2)

    const updatedAppts = await prisma.appointment.findMany({
      where: { id: { in: [appt1.id, appt2.id] } },
    })
    expect(updatedAppts.every((a) => a.status === 'EXPIRED')).toBe(true)

    // Second scan: should find 0 and execute without error (idempotent)
    const expiredCount2 = await appointmentService.expireHolds(ctx)
    expect(expiredCount2).toBe(0)
  })

  // ----------------------------------------------------------------
  // 4. Back-to-Back Intervals Allowed [09:00, 10:00) and [10:00, 11:00)
  // ----------------------------------------------------------------

  it('allows back-to-back half-open intervals [09:00, 10:00) and [10:00, 11:00) for same instructor and room', async () => {
    const slot1 = await appointmentService.requestAppointment(ctx, {
      offeringId,
      teacherId,
      locationId,
      roomId,
      resourceIds: [resourceId],
      startAt: slotAt(3, 9),
      durationMinutes: 60,
    })

    const slot2 = await appointmentService.requestAppointment(ctx, {
      offeringId,
      teacherId,
      locationId,
      roomId,
      resourceIds: [resourceId],
      startAt: slotAt(3, 10),
      durationMinutes: 60,
    })

    expect(slot1.id).toBeDefined()
    expect(slot2.id).toBeDefined()

    // Confirm both
    const conf1 = await appointmentService.confirmAppointment(ctx, slot1.id)
    const conf2 = await appointmentService.confirmAppointment(ctx, slot2.id)

    expect(conf1.status).toBe('CONFIRMED')
    expect(conf2.status).toBe('CONFIRMED')
  })

  // ----------------------------------------------------------------
  // 5. Terminal Appointments Do NOT Block Slot
  // ----------------------------------------------------------------

  it('allows new appointments to book the same slot once previous appointment is CANCELLED or DECLINED', async () => {
    const appt = await appointmentService.requestAppointment(ctx, {
      offeringId,
      teacherId,
      locationId,
      roomId,
      startAt: slotAt(4, 14),
      durationMinutes: 60,
    })

    // Cancel first appointment
    await appointmentService.cancelAppointment(ctx, appt.id, { cancellationReason: 'Client sick' })

    // Book the exact same slot again
    const newAppt = await appointmentService.requestAppointment(ctx, {
      offeringId,
      teacherId,
      locationId,
      roomId,
      startAt: slotAt(4, 14),
      durationMinutes: 60,
      notes: 'New client replacement',
    })

    expect(newAppt.id).toBeDefined()
    expect(newAppt.status).toBe('REQUESTED')
  })

  // ----------------------------------------------------------------
  // 6. Archived Entities Rejected for New Bookings
  // ----------------------------------------------------------------

  it('rejects new bookings if instructor, location, room, or resource is ARCHIVED or INACTIVE', async () => {
    // 6a. Inactive teacher
    const inactiveStaff = await prisma.staffProfile.create({
      data: {
        organizationId: TEST_ORG,
        fullName: 'Inactive Teacher',
        email: 'inactive@test.com',
        status: 'ACTIVE',
      },
    })
    const inactiveTeacher = await prisma.instructorProfile.create({
      data: {
        organizationId: TEST_ORG,
        staffProfileId: inactiveStaff.id,
        fullName: 'Inactive Teacher',
        status: 'INACTIVE',
      },
    })
    await expect(
      appointmentService.requestAppointment(ctx, {
        offeringId,
        teacherId: inactiveTeacher.id,
        locationId,
        startAt: slotAt(5, 9),
        durationMinutes: 60,
      })
    ).rejects.toThrow(/Cannot book appointment with non-active teacher/i)

    // 6b. Archived location
    const archivedLoc = await prisma.location.create({
      data: {
        organizationId: TEST_ORG,
        name: 'Archived Branch',
        address: 'Old Town',
        status: 'ARCHIVED',
      },
    })
    await expect(
      appointmentService.requestAppointment(ctx, {
        offeringId,
        teacherId,
        locationId: archivedLoc.id,
        startAt: slotAt(5, 9),
        durationMinutes: 60,
      })
    ).rejects.toThrow(/Cannot book appointment at ARCHIVED location/i)

    // 6c. Archived room
    const archivedRoom = await prisma.room.create({
      data: {
        organizationId: TEST_ORG,
        locationId,
        name: 'Archived Room',
        capacity: 1,
        status: 'ARCHIVED',
      },
    })
    await expect(
      appointmentService.requestAppointment(ctx, {
        offeringId,
        teacherId,
        locationId,
        roomId: archivedRoom.id,
        startAt: slotAt(5, 9),
        durationMinutes: 60,
      })
    ).rejects.toThrow(/Cannot book appointment in ARCHIVED room/i)

    // 6d. Archived / Maintenance resource
    const maintResource = await prisma.resource.create({
      data: {
        organizationId: TEST_ORG,
        locationId,
        name: 'Broken Treadmill',
        status: 'MAINTENANCE',
      },
    })
    await expect(
      appointmentService.requestAppointment(ctx, {
        offeringId,
        teacherId,
        locationId,
        resourceIds: [maintResource.id],
        startAt: slotAt(5, 9),
        durationMinutes: 60,
      })
    ).rejects.toThrow(/Resource is not active/i)
  })

  // ----------------------------------------------------------------
  // 7. Historical Appointments Remain Readable After Archival
  // ----------------------------------------------------------------

  it('historical appointments remain fully readable after linked teacher or location is archived', async () => {
    // Declared pre-catalog historical booking: new quotes correctly reject past dates.
    // The actual service still performs completion and every historical read below.
    const historicalStart = new Date('2026-08-01T10:00:00.000Z')
    const historicalAppt = await prisma.appointment.create({ data: {
      organizationId: TEST_ORG, offeringId, instructorProfileId: teacherId, locationId, roomId,
      status: 'CONFIRMED', startAt: historicalStart, endAt: new Date(historicalStart.getTime() + 3600000),
      durationMinutes: 60, confirmedAt: historicalStart, priceAmount: '750000', currency: 'VND',
      resources: { create: { organizationId: TEST_ORG, resourceId } },
      serviceSnapshot: { offeringName: 'Private 1-on-1 Pilates Session', teacherName: 'Master Coach Alan', locationName: 'Main Studio' },
    } })
    const confirmed = historicalAppt
    await appointmentService.completeAppointment(ctx, confirmed.id, confirmed.version)

    // Now make the teacher inactive and archive the location
    await prisma.instructorProfile.update({
      where: { id: teacherId },
      data: { status: 'INACTIVE' },
    })
    await prisma.location.update({
      where: { id: locationId },
      data: { status: 'ARCHIVED' },
    })

    // Fetch historical appointment
    const read = await appointmentService.getAppointment(ctx, historicalAppt.id)
    expect(read).toBeDefined()
    expect(read.id).toBe(historicalAppt.id)
    expect(read.status).toBe('COMPLETED')
    expect(read.serviceSnapshot).toMatchObject({
      offeringName: 'Private 1-on-1 Pilates Session',
      teacherName: 'Master Coach Alan',
      locationName: 'Main Studio',
    })

    // List appointments still includes historical
    const list = await appointmentService.listAppointments(ctx, { status: 'COMPLETED' })
    expect(list.some((a) => a.id === historicalAppt.id)).toBe(true)
  })
})
