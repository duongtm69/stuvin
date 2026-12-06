import { describe, it, expect, beforeEach } from 'vitest'
import { platformPrisma as prisma, createTenantDb } from '@stuvin/db'

describe('SessionPayrollRecord Adversarial Cross-Tenant Isolation (S0-1)', () => {
  const orgA = 'org_payroll_adv_a'
  const orgB = 'org_payroll_adv_b'

  const tenantDbA = createTenantDb(orgA, prisma)
  const tenantDbB = createTenantDb(orgB, prisma)

  let sessionAId: string
  let sessionBId: string
  let payrollAId: string
  let payrollBId: string

  beforeEach(async () => {
    // Clean up
    await prisma.sessionPayrollRecord.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    })
    await prisma.classSession.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    })
    await prisma.classSchedule.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    })
    await prisma.instructorProfile.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    })
    await prisma.staffProfile.deleteMany({
      where: { organizationId: { in: [orgA, orgB] } },
    })
    await prisma.organization.deleteMany({
      where: { id: { in: [orgA, orgB] } },
    })

    // Create Organizations
    await prisma.organization.createMany({
      data: [
        { id: orgA, name: 'Org A Studios', slug: 'org-a-studios' },
        { id: orgB, name: 'Org B Studios', slug: 'org-b-studios' },
      ],
    })

    // Create Staff & Instructors
    const staffA = await prisma.staffProfile.create({
      data: { id: 'staff_adv_a', organizationId: orgA, fullName: 'Teacher A' },
    })
    const instructorA = await prisma.instructorProfile.create({
      data: { id: 'teacher_adv_a', organizationId: orgA, staffProfileId: staffA.id, fullName: 'Teacher A' },
    })

    const staffB = await prisma.staffProfile.create({
      data: { id: 'staff_adv_b', organizationId: orgB, fullName: 'Teacher B' },
    })
    const instructorB = await prisma.instructorProfile.create({
      data: { id: 'teacher_adv_b', organizationId: orgB, staffProfileId: staffB.id, fullName: 'Teacher B' },
    })

    // Create Schedules
    const scheduleA = await prisma.classSchedule.create({
      data: {
        id: 'sched_adv_a',
        organizationId: orgA,
        name: 'Yoga A',
        instructorProfileId: instructorA.id,
        startAt: new Date('2026-08-25T08:00:00Z'),
        endAt: new Date('2026-08-25T09:00:00Z'),
      },
    })
    const scheduleB = await prisma.classSchedule.create({
      data: {
        id: 'sched_adv_b',
        organizationId: orgB,
        name: 'Pilates B',
        instructorProfileId: instructorB.id,
        startAt: new Date('2026-08-25T10:00:00Z'),
        endAt: new Date('2026-08-25T11:00:00Z'),
      },
    })

    // Create Sessions
    const sessionA = await prisma.classSession.create({
      data: {
        id: 'session_adv_a',
        organizationId: orgA,
        classScheduleId: scheduleA.id,
        startsAt: new Date('2026-08-25T08:00:00Z'),
        endsAt: new Date('2026-08-25T09:00:00Z'),
        status: 'COMPLETED',
      },
    })
    sessionAId = sessionA.id

    const sessionB = await prisma.classSession.create({
      data: {
        id: 'session_adv_b',
        organizationId: orgB,
        classScheduleId: scheduleB.id,
        startsAt: new Date('2026-08-25T10:00:00Z'),
        endsAt: new Date('2026-08-25T11:00:00Z'),
        status: 'COMPLETED',
      },
    })
    sessionBId = sessionB.id

    // Create SessionPayrollRecord for Org A using createTenantDb(orgA)
    const recA = await tenantDbA.sessionPayrollRecord.create({
      data: {
        organizationId: orgA,
        classSessionId: sessionAId,
        instructorProfileId: instructorA.id,
        staffProfileId: staffA.id,
        basePay: 200000,
        bonusPay: 50000,
        totalPay: 250000,
        attendeeCount: 5,
        currency: 'VND',
      },
    })
    payrollAId = recA.id

    // Create SessionPayrollRecord for Org B using createTenantDb(orgB)
    const recB = await tenantDbB.sessionPayrollRecord.create({
      data: {
        organizationId: orgB,
        classSessionId: sessionBId,
        instructorProfileId: instructorB.id,
        staffProfileId: staffB.id,
        basePay: 300000,
        bonusPay: 60000,
        totalPay: 360000,
        attendeeCount: 6,
        currency: 'VND',
      },
    })
    payrollBId = recB.id
  })

  it('1. Org A tenant client cannot read Org B session payroll record by ID', async () => {
    const rec = await tenantDbA.sessionPayrollRecord.findFirst({
      where: { id: payrollBId },
    })
    expect(rec).toBeNull()
  })

  it('2. Org A findMany returns ONLY Org A session payroll records', async () => {
    const listA = await tenantDbA.sessionPayrollRecord.findMany()
    expect(listA.length).toBe(1)
    expect(listA[0]?.id).toBe(payrollAId)
    expect(listA[0]?.organizationId).toBe(orgA)

    const listB = await tenantDbB.sessionPayrollRecord.findMany()
    expect(listB.length).toBe(1)
    expect(listB[0]?.id).toBe(payrollBId)
    expect(listB[0]?.organizationId).toBe(orgB)
  })

  it('3. Org A updateMany targeting Org B ID modifies 0 records', async () => {
    const updateRes = await tenantDbA.sessionPayrollRecord.updateMany({
      where: { id: payrollBId },
      data: { totalPay: 99999999 },
    })
    expect(updateRes.count).toBe(0)

    // Verify Org B record was not modified
    const originalB = await tenantDbB.sessionPayrollRecord.findUnique({
      where: { id: payrollBId },
    })
    expect(Number(originalB?.totalPay)).toBe(360000)
  })

  it('4. Hard delete and deleteMany are strictly blocked by createTenantDb', async () => {
    // Attempting direct hard delete or deleteMany on tenantDb throws HardDeleteForbiddenError
    await expect(
      tenantDbA.sessionPayrollRecord.deleteMany({
        where: { id: payrollBId },
      })
    ).rejects.toThrow(/Hard delete is forbidden/)

    await expect(
      tenantDbA.sessionPayrollRecord.delete({
        where: { id: payrollBId },
      })
    ).rejects.toThrow(/Hard delete is forbidden/)

    // Verify Org B record still exists intact
    const intactB = await tenantDbB.sessionPayrollRecord.findUnique({
      where: { id: payrollBId },
    })
    expect(intactB).not.toBeNull()
    expect(intactB?.id).toBe(payrollBId)
  })
})
