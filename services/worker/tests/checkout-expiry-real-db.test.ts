import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { expireDueClassCheckouts } from '../src/checkout-expiry'

const databaseUrl = process.env.DATABASE_URL ?? ''
const platformUrl = process.env.PLATFORM_DATABASE_URL ?? ''
const useClone = /^\/stuvin_web_gate_[a-z0-9_]+$/.test(new URL(databaseUrl || 'postgresql://x:x@localhost/x').pathname)
  && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(new URL(platformUrl || 'postgresql://x:x@localhost/x').pathname)

describe.runIf(useClone)('Due class checkout expiry on PostgreSQL', () => {
  let adminDb: PrismaClient
  let discoveryDb: PrismaClient
  let organizationId: string
  let customerProfileId: string
  let classScheduleId: string
  let classSessionId: string
  let userId: string
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

  beforeAll(async () => {
    adminDb = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
    discoveryDb = new PrismaClient({ datasources: { db: { url: platformUrl } } })
    const org = await adminDb.organization.create({ data: {
      name: `Checkout Expiry ${suffix}`,
      slug: `checkout-expiry-${suffix}`,
      currency: 'VND',
    } })
    organizationId = org.id
    const user = await adminDb.user.create({ data: {
      name: 'Expiry Buyer',
      email: `expiry_${suffix}@example.com`,
    } })
    userId = user.id
    const customer = await adminDb.customerProfile.create({ data: {
      organizationId,
      userId: user.id,
      fullName: 'Expiry Buyer',
      email: user.email,
    } })
    customerProfileId = customer.id
    const startsAt = new Date(Date.now() + 7 * 86400000)
    const endsAt = new Date(startsAt.getTime() + 3600000)
    const schedule = await adminDb.classSchedule.create({ data: {
      organizationId,
      name: 'Expiry Class',
      startAt: startsAt,
      endAt: endsAt,
      maxCapacity: 10,
      enrollmentFeeAmount: 1000,
      enrollmentFeeCurrency: 'VND',
    } })
    classScheduleId = schedule.id
    const classSession = await adminDb.classSession.create({ data: {
      organizationId,
      classScheduleId,
      startsAt,
      endsAt,
      status: 'SCHEDULED',
    } })
    classSessionId = classSession.id
  })

  afterAll(async () => {
    try {
      if (adminDb && organizationId) {
        const where = { organizationId }
        await adminDb.$transaction(async tx => {
          const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId } })
          expect(organization.slug).toBe(`checkout-expiry-${suffix}`)
          await tx.paymentTransaction.deleteMany({ where })
          await tx.onlineCheckoutSession.deleteMany({ where })
          await tx.invoice.deleteMany({ where })
          await tx.discount.deleteMany({ where })
          await tx.classSession.deleteMany({ where })
          await tx.classSchedule.deleteMany({ where })
          await tx.customerProfile.deleteMany({ where })
          await tx.organization.delete({ where: { id: organizationId } })
          if (userId) await tx.user.delete({ where: { id: userId } })
        })
        expect(await adminDb.organization.count({ where: { id: organizationId } })).toBe(0)
        expect(await adminDb.paymentTransaction.count({ where })).toBe(0)
      }
    } finally {
      await adminDb?.$disconnect()
      await discoveryDb?.$disconnect()
    }
  })

  async function createHeldCheckout(label: string, invoiceStatus: 'PENDING' | 'PAID', dueAt: Date) {
    const discount = await adminDb.discount.create({ data: {
      organizationId,
      code: `EXPIRY_${label}_${suffix}`,
      type: 'PERCENTAGE',
      value: 10,
      uses: 1,
      maxUses: 1,
    } })
    const invoice = await adminDb.invoice.create({ data: {
      organizationId,
      customerProfileId,
      sourceType: 'ENROLLMENT',
      sourceId: classSessionId,
      sourceKey: `expiry:${label}:${suffix}`,
      amount: 900,
      currency: 'VND',
      description: `Expiry ${label}`,
      pricingSourceType: 'CLASS_SCHEDULE',
      pricingSourceId: classScheduleId,
      paymentCode: `EXP${label}${suffix}`.slice(0, 30),
      status: invoiceStatus,
      dueAt,
      discountId: discount.id,
      discountAmount: 100,
    } })
    const user = await adminDb.customerProfile.findUniqueOrThrow({ where: { id: customerProfileId }, select: { userId: true } })
    const checkout = await adminDb.onlineCheckoutSession.create({ data: {
      organizationId,
      userId: user.userId!,
      customerProfileId,
      sessionType: 'CLASS_ENROLLMENT',
      status: 'HELD',
      classScheduleId,
      classSessionId,
      invoiceId: invoice.id,
      totalAmount: 900,
      currency: 'VND',
      holdExpiresAt: new Date(Date.now() - 3600000),
      itemSnapshot: { classScheduleId, classSessionId, totalAmount: 900 },
    } })
    return { discount, invoice, checkout }
  }

  it('expires only due unpaid holds and releases their discount exactly once', async () => {
    const now = new Date()
    const due = await createHeldCheckout('DUE', 'PENDING', new Date(now.getTime() - 3600000))
    const notDue = await createHeldCheckout('FUTURE', 'PENDING', new Date(now.getTime() + 86400000))
    const paid = await createHeldCheckout('PAID', 'PAID', new Date(now.getTime() - 3600000))
    const unresolved = await createHeldCheckout('UNDERPAID', 'PENDING', new Date(now.getTime() - 3600000))
    await adminDb.paymentTransaction.create({ data: {
      organizationId,
      provider: 'SEPAY',
      externalTransactionId: `expiry_underpaid_${suffix}`,
      amount: 100,
      currency: 'VND',
      invoiceId: unresolved.invoice.id,
      outcome: 'UNDERPAID',
      receivedAt: now,
    } })

    const first = await expireDueClassCheckouts(discoveryDb, { organizationId, now })
    expect(first.scanned).toBe(1)
    expect(first.expired).toBe(1)
    expect(first.errors).toBe(0)
    expect((await adminDb.onlineCheckoutSession.findUnique({ where: { id: due.checkout.id } }))?.status).toBe('EXPIRED')
    expect((await adminDb.invoice.findUnique({ where: { id: due.invoice.id } }))?.status).toBe('CANCELLED')
    expect((await adminDb.discount.findUnique({ where: { id: due.discount.id } }))?.uses).toBe(0)

    const second = await expireDueClassCheckouts(discoveryDb, { organizationId, now })
    expect(second.scanned).toBe(0)
    expect((await adminDb.discount.findUnique({ where: { id: due.discount.id } }))?.uses).toBe(0)
    expect((await adminDb.invoice.findUnique({ where: { id: notDue.invoice.id } }))?.status).toBe('PENDING')
    expect((await adminDb.discount.findUnique({ where: { id: notDue.discount.id } }))?.uses).toBe(1)
    expect((await adminDb.invoice.findUnique({ where: { id: paid.invoice.id } }))?.status).toBe('PAID')
    expect((await adminDb.discount.findUnique({ where: { id: paid.discount.id } }))?.uses).toBe(1)
    expect((await adminDb.invoice.findUnique({ where: { id: unresolved.invoice.id } }))?.status).toBe('PENDING')
    expect((await adminDb.discount.findUnique({ where: { id: unresolved.discount.id } }))?.uses).toBe(1)
  })
})
