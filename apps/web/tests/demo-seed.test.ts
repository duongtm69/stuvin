import { describe, it, expect } from 'vitest'
import { prisma } from '@stuvin/db'

describe.skipIf(process.env.RUN_DEMO_SEED_CERTIFICATION !== 'true')('Isolated demo dataset verification', () => {
  it('1. verifies Platform Admin personas and credentials', async () => {
    const adminEmails = [
      'admin@stuvin.com',
      'ops.admin@stuvin.com',
      'finance.admin@stuvin.com',
      'support.admin@stuvin.com',
      'security.admin@stuvin.com',
    ]

    for (const email of adminEmails) {
      const user = await prisma.user.findUnique({
        where: { email },
        include: { accounts: true, platformRoleAssignments: { include: { role: true } } },
      })
      expect(user).not.toBeNull()
      expect(user?.accounts.length).toBeGreaterThan(0)
      
      const credAccount = user?.accounts.find((a) => a.providerId === 'credential')
      expect(credAccount?.password).toBeDefined()
      expect(credAccount?.password).toMatch(/^\$2[aby]\$/)

      expect(user?.platformRoleAssignments.length).toBeGreaterThan(0)
    }
  })

  it('2. verifies Primary Studio "pusw" profile, settings, and branding', async () => {
    const org = await prisma.organization.findUnique({
      where: { slug: 'pusw' },
    })
    expect(org).not.toBeNull()
    expect(org?.name).toBe('PUSW Yoga & Pilates Boutique')
    expect(org?.planTier).toBe('ENTERPRISE')

    const settings = org?.settings as any
    expect(settings?.business?.phone).toBe('0909123456')
    expect(settings?.brand?.logo).toContain('r2.dev')
    expect(settings?.vietqr?.bankCode).toBe('MB')
    expect(settings?.vietqr?.accountNumber).toBe('9999088888')
  })

  it('3. verifies all 4 internal Studio Roles for pusw (Admin, Operator, FrontDesk, Instructors)', async () => {
    const org = await prisma.organization.findUnique({ where: { slug: 'pusw' } })
    expect(org).not.toBeNull()

    const memberships = await prisma.membership.findMany({
      where: { organizationId: org!.id },
      include: { user: true },
    })

    const roles = memberships.map((m) => m.role)
    expect(roles).toContain('ADMIN')
    expect(roles).toContain('OPERATOR')
    expect(roles).toContain('FRONT_DESK')
    expect(roles).toContain('INSTRUCTOR')

    const instructors = await prisma.instructorProfile.findMany({
      where: { organizationId: org!.id },
    })
    expect(instructors.length).toBeGreaterThanOrEqual(3)
  })

  it('4. verifies multi-locations, rooms, and spot layouts for pusw', async () => {
    const org = await prisma.organization.findUnique({ where: { slug: 'pusw' } })
    const locations = await prisma.location.findMany({
      where: { organizationId: org!.id },
      include: { rooms: { include: { spotLayouts: { include: { spots: true } } } } },
    })

    expect(locations.length).toBeGreaterThanOrEqual(2)

    const reformerRoom = locations
      .flatMap((l) => l.rooms)
      .find((r) => r.name.includes('Pilates Reformer'))
    expect(reformerRoom).toBeDefined()
    expect(reformerRoom?.capacity).toBe(8)
    expect(reformerRoom?.spotLayouts[0]?.spots.length).toBe(8)
  })

  it('5. verifies offerings, pricing, and active customer entitlements', async () => {
    const org = await prisma.organization.findUnique({ where: { slug: 'pusw' } })
    const offerings = await prisma.offering.findMany({
      where: { organizationId: org!.id },
      include: { prices: true },
    })

    expect(offerings.length).toBeGreaterThanOrEqual(7)
    for (const off of offerings) {
      expect(off.prices.length).toBeGreaterThan(0)
      expect(Number(off.prices[0]?.amount)).toBeGreaterThan(0)
    }

    const vipUser = await prisma.user.findUnique({
      where: { email: 'yen.nguyen@stuvin.com' },
      include: {
        customerProfiles: {
          include: {
            entitlements: true,
            signedWaiversAsParticipant: true,
          },
        },
      },
    })
    expect(vipUser).not.toBeNull()
    expect(vipUser?.customerProfiles[0]?.entitlements.length).toBeGreaterThan(0)
    expect(vipUser?.customerProfiles[0]?.signedWaiversAsParticipant.length).toBeGreaterThan(0)
  })

  it('6. verifies class sessions across past (with attendance), today, and future', async () => {
    const org = await prisma.organization.findUnique({ where: { slug: 'pusw' } })
    const sessions = await prisma.classSession.findMany({
      where: { organizationId: org!.id },
      include: { attendanceRecords: true, enrollments: true },
    })

    expect(sessions.length).toBeGreaterThanOrEqual(8)

    const completedWithAttendance = sessions.find(
      (s) => s.status === 'COMPLETED' && s.attendanceRecords.length > 0,
    )
    expect(completedWithAttendance).toBeDefined()

    const todaySession = sessions.find((s) => s.id.includes('today'))
    expect(todaySession).toBeDefined()
  })

  it('7. verifies POS inventory, completed sale order, and pay rates', async () => {
    const org = await prisma.organization.findUnique({ where: { slug: 'pusw' } })
    const inventory = await prisma.inventoryItem.findMany({
      where: { organizationId: org!.id },
    })
    expect(inventory.length).toBeGreaterThanOrEqual(5)

    const posOrders = await prisma.posOrder.findMany({
      where: { organizationId: org!.id, status: 'COMPLETED' },
      include: { lines: true },
    })
    expect(posOrders.length).toBeGreaterThan(0)

    const payRates = await prisma.payRate.findMany({
      where: { organizationId: org!.id },
    })
    expect(payRates.length).toBeGreaterThanOrEqual(3)
  })

  it('8. verifies multi-tenant isolation with saigon-yoga', async () => {
    const puswOrg = await prisma.organization.findUnique({ where: { slug: 'pusw' } })
    const saigonOrg = await prisma.organization.findUnique({ where: { slug: 'saigon-yoga' } })

    expect(puswOrg).not.toBeNull()
    expect(saigonOrg).not.toBeNull()
    expect(puswOrg!.id).not.toBe(saigonOrg!.id)

    // Ensure pusw sessions are strictly isolated from saigon-yoga
    const puswSessionsInSaigon = await prisma.classSession.findMany({
      where: { organizationId: saigonOrg!.id, id: { in: ['sess_pusw_today_morning', 'sess_pusw_today_afternoon'] } },
    })
    expect(puswSessionsInSaigon.length).toBe(0)
  })

  it('9. verifies STUVIN-parity Tuition Ledgers, installments, and conditional discounts', async () => {
    const org = await prisma.organization.findUnique({ where: { slug: 'pusw' } })
    const ledgers = await prisma.tuitionLedger.findMany({
      where: { organizationId: org!.id, deletedAt: null },
      include: { installments: true, discounts: true, classSchedules: true },
    })

    expect(ledgers.length).toBeGreaterThanOrEqual(2)
    const kidsLedger = ledgers.find((l) => l.name.includes('Lớp Năng Khiếu'))
    expect(kidsLedger).toBeDefined()
    expect(kidsLedger?.installments.length).toBe(3)
    expect(kidsLedger?.discounts.length).toBe(2)
    expect(Number(kidsLedger?.registrationFeePerChild)).toBe(200000)

    const pilatesLedger = ledgers.find((l) => l.name.includes('Pilates Toàn Diện'))
    expect(pilatesLedger).toBeDefined()
    expect(pilatesLedger?.onlyAllowBookingsViaTuitionLedger).toBe(true)
    expect(Number(pilatesLedger?.totalTuitionPriceCap)).toBe(35000000)
  })
})
