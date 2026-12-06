import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { PrismaClient } from '@stuvin/db'
import { customerFixture, isolatedCustomerFixtureEnabled } from './helpers/customer-fixture'

describe.skipIf(!isolatedCustomerFixtureEnabled)('STUVIN Customer Classes PostgreSQL fixture lifecycle', { timeout: 20000 }, () => {
  const fixture = customerFixture()
  const fixtureOrgId = fixture.state.organizationId
  let adminClient: PrismaClient

  beforeAll(async () => { await fixture.setup(); adminClient = fixture.state.db })
  afterAll(async () => { await fixture.cleanup() })

  it('1. Retrieves fixture schedules with the stored instructor and capacity', async () => {
    const schedules = await adminClient.classSchedule.findMany({
      where: {
        organizationId: fixtureOrgId,
        status: { not: 'CANCELLED' },
      },
      include: {
        room: true,
        location: true,
        enrollments: {
          where: { status: { in: ['BOOKED', 'WAITLISTED'] }, deletedAt: null },
        },
      },
      orderBy: { startAt: 'asc' },
    })

    expect(schedules.length).toBeGreaterThan(0)

    for (const sched of schedules) {
      // Must not be repetitive legacy mock data
      expect(sched.name).not.toBe('Pilates P1.5 Workflow Test Session')
      expect(sched.room).toBeDefined()
      expect(sched.maxCapacity).toBeGreaterThan(0)

      // Verify real instructor assignment if instructorProfileId exists
      if (sched.instructorProfileId) {
        const instructor = await adminClient.instructorProfile.findUnique({
          where: { id: sched.instructorProfileId },
          include: { staffProfile: true },
        })
        expect(instructor).toBeDefined()
        expect(instructor?.staffProfile?.fullName || instructor?.fullName).toBeTruthy()
      }

      // Compute spots
      const bookedCount = sched.enrollments.filter((e) => e.status === 'BOOKED').length
      const availableSpots = (sched.maxCapacity || 0) - bookedCount
      expect(availableSpots).toBeGreaterThanOrEqual(0)
    }
  })

  it('2. Resolves real teacher names and studio details for customer bookings (No "HLV chỉ định")', async () => {
    const fixtureMember = await adminClient.user.findFirst({
      where: { email: fixture.state.email },
    })
    expect(fixtureMember).toBeTruthy()
    if (!fixtureMember) return

    const customerProfileIds = (
      await adminClient.customerProfile.findMany({
        where: {
          OR: [
            { userId: fixtureMember.id },
            { email: fixtureMember.email! },
          ],
          deletedAt: null,
        },
        select: { id: true },
      })
    ).map((s) => s.id)

    expect(customerProfileIds.length).toBeGreaterThan(0)

    const enrollments = await adminClient.enrollment.findMany({
      where: {
        customerProfileId: { in: customerProfileIds },
        deletedAt: null,
      },
      include: {
        classSchedule: {
          include: {
            room: true,
            location: true,
          },
        },
      },
    })

    expect(enrollments.length).toBeGreaterThan(0)

    for (const enr of enrollments) {
      if (enr.classSchedule?.instructorProfileId) {
        const instructor = await adminClient.instructorProfile.findUnique({
          where: { id: enr.classSchedule.instructorProfileId },
        })
        expect(instructor).toBeDefined()
        expect(instructor?.fullName).not.toBe('HLV chỉ định')
      }

      const org = await adminClient.organization.findUnique({
        where: { id: enr.organizationId },
      })
      expect(org).toBeDefined()
      expect(org?.name).toBe('STUVIN Fixture Studio')
    }
  })

  it('3. Tenant isolation: customer without a studio sees no classes', async () => {
    const unenrolledUser = await adminClient.user.findFirst({
      where: { email: fixture.state.outsiderEmail },
    })
    expect(unenrolledUser).toBeTruthy()
    if (!unenrolledUser) return

    const unenrolledProfiles = await adminClient.customerProfile.findMany({
      where: {
        OR: [
          { userId: unenrolledUser.id },
          { email: unenrolledUser.email! },
        ],
        deletedAt: null,
      },
      select: { organizationId: true },
    })

    const unenrolledMemberships = await adminClient.membership.findMany({
      where: { userId: unenrolledUser.id, deletedAt: null },
      select: { organizationId: true },
    })

    const targetOrgIds = Array.from(
      new Set([
        ...unenrolledProfiles.map((cp) => cp.organizationId),
        ...unenrolledMemberships.map((m) => m.organizationId),
      ]),
    )

    // The isolated outsider has no association with this fixture studio.
    expect(targetOrgIds).not.toContain(fixtureOrgId)

    // The outsider's studio set cannot include this fixture studio.
    const classesForDuongtm69 = await adminClient.classSchedule.findMany({
      where: {
        organizationId: { in: targetOrgIds },
        status: { not: 'CANCELLED' },
      },
    })
    expect(classesForDuongtm69.some((c) => c.organizationId === fixtureOrgId)).toBe(false)
  })

  it('4. Persisted enrollment and cancellation fixture lifecycle', async () => {
    const fixtureMember = await adminClient.user.findFirst({
      where: { email: fixture.state.email },
    })
    expect(fixtureMember).toBeTruthy()
    if (!fixtureMember) return

    const customerProfile = await adminClient.customerProfile.findFirst({
      where: {
        OR: [
          { userId: fixtureMember.id },
          { email: fixtureMember.email! },
        ],
        deletedAt: null,
      },
    })
    expect(customerProfile).toBeTruthy()
    if (!customerProfile) return

    // Select this suite's stored future schedule.
    const schedule = await adminClient.classSchedule.findFirst({
      where: {
        organizationId: fixtureOrgId,
        status: { not: 'CANCELLED' },
        startAt: { gte: new Date(Date.now() + 24 * 60 * 60 * 1000) }, // >= 24h away
      },
    })
    expect(schedule).toBeTruthy()
    if (!schedule) return

    // Ensure not already enrolled in this test schedule
    await adminClient.enrollment.deleteMany({
      where: {
        classScheduleId: schedule.id,
        customerProfileId: customerProfile.id,
      },
    })

    // Step A: Create real enrollment
    const newEnrollment = await adminClient.enrollment.create({
      data: {
        organizationId: fixtureOrgId,
        customerProfileId: customerProfile.id,
        classScheduleId: schedule.id,
        status: 'BOOKED',
      },
    })
    expect(newEnrollment.id).toBeDefined()
    expect(newEnrollment.status).toBe('BOOKED')

    // Step B: Cancel enrollment with 12h policy check
    const timeDiffMs = new Date(schedule.startAt).getTime() - Date.now()
    const isEarly = timeDiffMs >= 12 * 60 * 60 * 1000
    expect(isEarly).toBe(true)

    const updated = await adminClient.enrollment.update({
      where: { id: newEnrollment.id },
      data: {
        status: isEarly ? 'CANCELLED_EARLY' : 'CANCELLED_LATE',
        cancelledAt: new Date(),
        cancelReason: 'Test cancellation lifecycle',
      },
    })

    expect(updated.status).toBe('CANCELLED_EARLY')

    // Clean up test enrollment
    await adminClient.enrollment.delete({ where: { id: newEnrollment.id } })
  })
})
