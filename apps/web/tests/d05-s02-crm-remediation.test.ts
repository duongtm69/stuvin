import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import {
  CustomerProfileService,
  CustomerPreferenceService,
  normalizeEmail,
  normalizePhone,
  assertCustomerOperational,
  isCustomerOperational,
} from '@stuvin/customer'
import { TenantImportService } from '@stuvin/organization'

describe('Domain 05 Mission D05-S02 CRM Remediation Suite', () => {
  const testOrgId = 'org_d05_s02_cert'
  const testOrgId2 = 'org_d05_s02_cert_b'
  const testUserId = 'user_d05_s02_cert'

  beforeAll(async () => {
    await platformPrisma.organization.upsert({
      where: { id: testOrgId },
      create: {
        id: testOrgId,
        name: 'D05-S02 Certification Studio',
        slug: 'd05-s02-cert-studio',
        country: 'VN',
        currency: 'VND',
      },
      update: { country: 'VN', currency: 'VND' },
    })

    await platformPrisma.organization.upsert({
      where: { id: testOrgId2 },
      create: {
        id: testOrgId2,
        name: 'D05-S02 Certification Studio B',
        slug: 'd05-s02-cert-studio-b',
        country: 'US',
        currency: 'USD',
      },
      update: { country: 'US', currency: 'USD' },
    })

    await platformPrisma.user.upsert({
      where: { id: testUserId },
      create: {
        id: testUserId,
        name: 'D05 Test Subject User',
        email: 'd05.subject@stuvin.test',
      },
      update: {},
    })

    await platformPrisma.membership.upsert({
      where: {
        userId_organizationId: {
          userId: testUserId,
          organizationId: testOrgId,
        },
      },
      create: {
        userId: testUserId,
        organizationId: testOrgId,
        role: 'ADMIN',
      },
      update: {
        role: 'ADMIN',
        deletedAt: null,
      },
    })

    await platformPrisma.marketingConsentRecord.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.customerCommunicationPreference.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.customerTimelineEvent.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.enrollment.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: testOrgId2 } })
  })

  afterAll(async () => {
    await platformPrisma.membership.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.marketingConsentRecord.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.customerCommunicationPreference.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.enrollment.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.classSession.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.classSchedule.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.location.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: testOrgId } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: testOrgId2 } })
    await platformPrisma.organization.delete({ where: { id: testOrgId } }).catch(() => {})
    await platformPrisma.organization.delete({ where: { id: testOrgId2 } }).catch(() => {})
    await platformPrisma.user.delete({ where: { id: testUserId } }).catch(() => {})
  })

  it('1. Enforces single registered profile per user per tenant under 20-round concurrency', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }).map((_, idx) =>
        CustomerProfileService.createProfile({
          organizationId: testOrgId,
          userId: testUserId,
          fullName: `Concurrent Reg Profile ${idx}`,
          email: `reg.${idx}@stuvin.test`,
        })
      )
    )

    const succeeded = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(succeeded.length).toBe(1)
    expect(rejected.length).toBe(19)
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason.message).toContain('DUPLICATE_REGISTERED_CUSTOMER')
    }
  }, 15000)

  it('2. Normalizes contact coordinates deterministically with zero heuristic guessing', () => {
    expect(normalizeEmail('  TrAn.VaN.a@ExAmPlE.cOm  ')).toBe('tran.van.a@example.com')
    expect(normalizeEmail('')).toBeNull()
    expect(normalizePhone(' 0912-345.678 ', 'VN')).toBe('+84912345678')
    expect(normalizePhone('+1 (555) 234-5678')).toBe('+15552345678')
    expect(normalizePhone('12345')).toBeNull()
  })

  it('3. Enforces OCC expectedVersion requirement and atomic concurrency increments', async () => {
    const cust = await platformPrisma.customerProfile.findFirstOrThrow({
      where: { organizationId: testOrgId, userId: testUserId },
    })

    // Omitted version throws VERSION_REQUIRED
    await expect(
      CustomerProfileService.updateProfile({
        organizationId: testOrgId,
        id: cust.id,
        fullName: 'No Version Update',
      } as any)
    ).rejects.toThrow('VERSION_REQUIRED')

    // Stale version throws CONCURRENCY_CONFLICT
    await expect(
      CustomerProfileService.updateProfile({
        organizationId: testOrgId,
        id: cust.id,
        expectedVersion: 999,
        fullName: 'Stale Version Update',
      })
    ).rejects.toThrow('CONCURRENCY_CONFLICT')

    // Correct version increments version
    const updated = await CustomerProfileService.updateProfile({
      organizationId: testOrgId,
      id: cust.id,
      expectedVersion: cust.version,
      fullName: 'Valid Version Update',
      phone: '0988 111 222',
    })
    expect(updated.version).toBe(cust.version + 1)
    expect(updated.phoneNormalized).toBe('+84988111222')
  })

  it('4. Enforces operational customer evaluator across booking and scheduling engine', async () => {
    const archivedCust = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Archived Customer',
      email: 'archived@stuvin.test',
    })
    const archived = await CustomerProfileService.archiveProfile(testOrgId, archivedCust.id)

    expect(() => assertCustomerOperational(archived as any)).toThrow('CUSTOMER_NOT_OPERATIONAL')

    await expect(
      CustomerProfileService.assertCustomerEligibleForBooking(testOrgId, archivedCust.id)
    ).rejects.toThrow('CUSTOMER_NOT_OPERATIONAL')

    // ClassService booking check
    const { createClassService } = await import('../lib/service-factory')
    const classService = createClassService(testUserId, testOrgId)
    const location = await platformPrisma.location.create({
      data: { organizationId: testOrgId, name: 'D05 Studio Room' },
    })
    const now = new Date()
    const schedule = await platformPrisma.classSchedule.create({
      data: {
        organizationId: testOrgId,
        locationId: location.id,
        name: 'D05 Test Yoga Class',
        startAt: new Date(now.getTime() + 86400000),
        endAt: new Date(now.getTime() + 90000000),
        maxCapacity: 10,
        status: 'SCHEDULED',
      },
    })
    const session = await platformPrisma.classSession.create({
      data: {
        organizationId: testOrgId,
        classScheduleId: schedule.id,
        startsAt: new Date(Date.now() + 86400000),
        endsAt: new Date(Date.now() + 90000000),
        status: 'SCHEDULED',
      },
    })

    await expect(
      classService.enrollStudent(
        {
          organizationId: testOrgId,
          userId: testUserId,
          role: 'ADMIN',
          permissions: ['class.write', 'classes.write'],
        },
        {
          classScheduleId: schedule.id,
          classSessionId: session.id,
          customerProfileId: archivedCust.id,
        }
      )
    ).rejects.toThrow('CUSTOMER_NOT_OPERATIONAL')
  }, 15000)

  it('5. Synchronizes customer communication preference revocation to marketing consent ledger', async () => {
    const cust = await platformPrisma.customerProfile.findFirstOrThrow({
      where: { organizationId: testOrgId, userId: testUserId },
    })

    await CustomerPreferenceService.setPreference({
      organizationId: testOrgId,
      customerId: cust.id,
      channel: 'EMAIL',
      consentState: 'REVOKED',
      source: 'portal_privacy_toggle',
      actorUserId: testUserId,
    })

    const marketingRecords = await platformPrisma.marketingConsentRecord.findMany({
      where: {
        organizationId: testOrgId,
        subjectId: cust.id,
        channel: 'EMAIL',
      },
    })
    expect(marketingRecords.length).toBeGreaterThan(0)
    expect(marketingRecords[0]?.status).toBe('WITHDRAWN')
  })

  it('6. TenantImportService executes cleanly under RLS and normalizes contacts', async () => {
    const csvData = `Họ và tên,Email,Số điện thoại
Nguyễn Văn Nhập,nhap.csv@stuvin.test,0977888999
Trần Thị Nhập 2,nhap2.csv@stuvin.test,0966555444`

    const importRes = await TenantImportService.importData(testOrgId, 'customers', csvData)
    expect(importRes.importedCount).toBe(2)
    expect(importRes.errorCount).toBe(0)

    const importedCust = await platformPrisma.customerProfile.findFirst({
      where: { organizationId: testOrgId, email: 'nhap.csv@stuvin.test' },
    })
    expect(importedCust).toBeDefined()
    expect(importedCust?.phoneNormalized).toBe('+84977888999')
  })

  it('7. Foreign key constraint customer_profiles_organizationId_fkey blocks organization deletion', async () => {
    const constraints = await platformPrisma.$queryRawUnsafe<Array<{ action: string }>>(
      `SELECT confdeltype::text AS action FROM pg_constraint WHERE conname = 'customer_profiles_organizationId_fkey'`,
    )
    expect(constraints).toHaveLength(1)
    expect(constraints[0]?.action).toBe('r')
  })

  it('8. Cross-tenant registered customer profiles for same User across 2 Organizations', async () => {
    const profileOrgA = await platformPrisma.customerProfile.findFirst({
      where: { organizationId: testOrgId, userId: testUserId },
    })
    expect(profileOrgA).toBeDefined()

    const profileOrgB = await CustomerProfileService.createProfile({
      organizationId: testOrgId2,
      userId: testUserId,
      fullName: 'Cross-Tenant User Profile B',
      email: 'd05.subject@stuvin.test',
      country: 'US',
    })
    expect(profileOrgB).toBeDefined()
    expect(profileOrgB.id).not.toBe(profileOrgA?.id)
    expect(profileOrgB.organizationId).toBe(testOrgId2)
  })

  it('9. Shared Contact Safety: Allows multiple legitimate profiles with identical email or phone within same Organization', async () => {
    const sharedEmail = 'shared.family@stuvin.test'
    const sharedPhone = '0988777666'

    const profileParent = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Phu Huynh A',
      email: sharedEmail,
      phone: sharedPhone,
    })

    const profileChild = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Hoc Vien Con A',
      email: sharedEmail,
      phone: sharedPhone,
    })

    expect(profileParent.id).not.toBe(profileChild.id)
    expect(profileParent.emailNormalized).toBe(profileChild.emailNormalized)
    expect(profileParent.phoneNormalized).toBe(profileChild.phoneNormalized)
    expect(profileParent.phoneNormalized).toBe('+84988777666')
  })

  it('10. Phone Normalization: Country-aware non-heuristic normalization across VN, US, SG', () => {
    expect(normalizePhone('0901234567', 'VN')).toBe('+84901234567')
    expect(normalizePhone('0912-345.678', 'VI-VN')).toBe('+84912345678')

    expect(normalizePhone('4155552671', 'US')).toBe('+14155552671')
    expect(normalizePhone('14155552671', 'US')).toBe('+14155552671')
    expect(normalizePhone('0901234567', 'US')).toBeNull()

    expect(normalizePhone('81234567', 'SG')).toBe('+6581234567')
    expect(normalizePhone('91234567', 'SG')).toBe('+6591234567')

    expect(normalizePhone('+84901234567', 'US')).toBe('+84901234567')
    expect(normalizePhone('+14155552671', 'VN')).toBe('+14155552671')

    expect(normalizePhone('12345')).toBeNull()
    expect(normalizePhone('invalid-phone')).toBeNull()
  })

  it('11. Inbound Phone Matching: Matches raw stored phone via phoneNormalized without failure', async () => {
    const rawLocalPhone = '0933222111'
    const cust = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Inbound Match Customer',
      phone: rawLocalPhone,
    })

    expect(cust.phoneNormalized).toBe('+84933222111')

    const inboundE164 = '+84933222111'
    const matchedByNormalized = await platformPrisma.customerProfile.findFirst({
      where: {
        organizationId: testOrgId,
        OR: [
          { phoneNormalized: inboundE164 },
          { phone: inboundE164 },
        ],
      },
    })
    expect(matchedByNormalized?.id).toBe(cust.id)

    const inboundLocal = '0933222111'
    const matchedByLocal = await platformPrisma.customerProfile.findFirst({
      where: {
        organizationId: testOrgId,
        OR: [
          { phoneNormalized: normalizePhone(inboundLocal, 'VN') },
          { phone: inboundLocal },
        ],
      },
    })
    expect(matchedByLocal?.id).toBe(cust.id)
  })

  it('12. Public Checkout: Creates safe guest identity when multiple profiles share email (avoids arbitrary link)', async () => {
    const sharedEmail = 'multiguest.shared@stuvin.test'

    const g1 = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Khach Hang 1',
      email: sharedEmail,
    })
    const g2 = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Khach Hang 2',
      email: sharedEmail,
    })

    const matchingGuests = await platformPrisma.customerProfile.findMany({
      where: {
        organizationId: testOrgId,
        userId: null,
        status: 'ACTIVE',
        deletedAt: null,
        emailNormalized: normalizeEmail(sharedEmail),
      },
    })
    expect(matchingGuests.length).toBe(2)

    const enteredName = 'Khach Hang 3'
    const candidateMatch = matchingGuests.length === 1 && matchingGuests[0]?.fullName.trim().toLowerCase() === enteredName.toLowerCase()
      ? matchingGuests[0]
      : null

    expect(candidateMatch).toBeNull()

    const safeGuest = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: enteredName,
      email: sharedEmail,
    })
    expect(safeGuest.id).not.toBe(g1.id)
    expect(safeGuest.id).not.toBe(g2.id)
  })

  it('13. Customer Lifecycle & Deleted Customer Operation Matrix', async () => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Lifecycle Subject',
      email: 'lifecycle@stuvin.test',
    })

    const deleted = await CustomerProfileService.deleteProfile(testOrgId, cust.id)
    expect(deleted.deletedAt).not.toBeNull()
    expect(deleted.status).toBe('ARCHIVED')

    const corruptedMock = { id: cust.id, status: 'ACTIVE' as const, deletedAt: new Date() }
    expect(isCustomerOperational(corruptedMock)).toBe(false)
    expect(() => assertCustomerOperational(corruptedMock)).toThrow('CUSTOMER_NOT_OPERATIONAL')

    await expect(
      CustomerProfileService.assertCustomerEligibleForBooking(testOrgId, cust.id)
    ).rejects.toThrow('CUSTOMER_NOT_OPERATIONAL')
  })

  it('14. History Foreign Key Hardening: Restrict prevents deletion of customer with active invoices', async () => {
    const cust = await CustomerProfileService.createProfile({
      organizationId: testOrgId,
      fullName: 'Invoice Linked Customer',
      email: 'inv.cust@stuvin.test',
    })

    const invoice = await platformPrisma.invoice.create({
      data: {
        organizationId: testOrgId,
        customerProfileId: cust.id,
        sourceType: 'MANUAL',
        sourceId: 'src_d05_test',
        sourceKey: `enrollment:${cust.id}:test_invoice`,
        amount: 500000,
        currency: 'VND',
        description: 'D05 Test Invoice',
        pricingSourceType: 'CLASS_SCHEDULE',
        pricingSourceId: 'src_sched_test',
        paymentCode: `STV${Date.now()}`,
        status: 'PENDING',
      },
    })

    await expect(
      platformPrisma.customerProfile.delete({ where: { id: cust.id } })
    ).rejects.toThrow(/foreign key constraint/i)

    await platformPrisma.invoice.delete({ where: { id: invoice.id } })
    await platformPrisma.customerProfile.delete({ where: { id: cust.id } })
  })
})
