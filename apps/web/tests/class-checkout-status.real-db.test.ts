/** Real PostgreSQL/business routes; request session and tenant discovery are declared fixtures, not HTTP authentication proof. */
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, platformPrisma as db } from '@stuvin/db'
import { encrypt } from '@stuvin/crypto'
import { checkoutStatusSigningKey, signCheckoutStatus } from '../lib/public-checkout-status-token'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

let sessionFixture: { user: { id: string; email: string } } | null = null
let tenantFixture: { organizationId: string } | null = null
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@stuvin/auth', () => ({ auth: { api: { getSession: async () => sessionFixture } } }))
vi.mock('@/lib/tenant', () => ({ getTenantContext: async () => tenantFixture }))
import { POST as createCheckout } from '../app/api/public/checkout/route'
import { POST as statusCheckout } from '../app/api/public/checkout/status/route'
import { POST as bankWebhook } from '../app/webhooks/sepay/route'
import { GET as customerStatus } from '../app/api/customer/payments/[invoiceId]/route'

describe('Class checkout money/fulfillment projection and scoped receipt access', () => {
  const { it, drain } = drainedTest(), run = randomUUID().replaceAll('-', ''), encryptionKey = randomBytes(32), providerSecret = randomBytes(32).toString('hex')
  const organizations: string[] = [], users: string[] = []
  let sequence = 0
  beforeAll(() => { assertIsolatedDatabase(); vi.stubEnv('PAYMENT_ENCRYPTION_KEY', encryptionKey.toString('hex')) })
  async function graph(price = '100000') {
    assertIsolatedDatabase(); sessionFixture = null; tenantFixture = null
    const index = sequence++, org = `checkout_projection_${run}_${index}`, user = `${org}_user`, customer = `${org}_customer`, schedule = `${org}_schedule`, occurrence = `${org}_occurrence`, otherOccurrence = `${org}_other_occurrence`, account = `${org}_account`
    const email = `${user}@example.invalid`, bankAccount = '57' + BigInt('0x' + run).toString().slice(0, 16) + index
    const startsAt = new Date(Date.now() + 7 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000)
    organizations.push(org); users.push(user)
    await db.$transaction([
      db.organization.create({ data: { id: org, slug: org, name: 'STUVIN checkout projection fixture', settings: { finance: { bankCode: 'MB', bankAccount, accountName: 'STUVIN fixture' } } } }),
      db.user.create({ data: { id: user, name: 'STUVIN Customer', email } }),
      db.customerProfile.create({ data: { id: customer, organizationId: org, fullName: 'STUVIN Customer', email } }),
      db.classSchedule.create({ data: { id: schedule, organizationId: org, name: 'STUVIN Private Class', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 3, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: price, enrollmentFeeCurrency: 'VND' } }),
      db.classSession.createMany({ data: [occurrence, otherOccurrence].map((id, offset) => ({ id, organizationId: org, classScheduleId: schedule, startsAt: new Date(startsAt.getTime() + offset * 86400000), endsAt: new Date(endsAt.getTime() + offset * 86400000), status: 'SCHEDULED' as const })) }),
      db.paymentProviderAccount.create({ data: { id: account, organizationId: org, provider: 'SEPAY', bankCode: 'MB', bankAccount, encryptedSecret: encrypt(providerSecret, encryptionKey, 'projection-v1', { organizationId: org, providerAccountId: account, provider: 'SEPAY' }) } }),
    ])
    return { org, user, customer, schedule, occurrence, otherOccurrence, email, bankAccount, idempotencyKey: `projection_${run}_${index}` }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  async function book(f: Graph, overrides: Record<string, unknown> = {}) {
    return createCheckout(new NextRequest('http://localhost:4000/api/public/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: f.occurrence, firstName: 'STUVIN', lastName: 'Customer', email: f.email, idempotencyKey: f.idempotencyKey, ...overrides }) }))
  }
  async function receipt(f: Graph) {
    const response = await book(f)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.customer.id).toBe(f.customer)
    return body as { invoiceId: string; paymentCode: string; statusToken: string; statusTokenExpiresAt: string; status: string; qrUrl: string | null; fulfillment: { status: string; canPay: boolean } }
  }
  async function status(f: Graph, r: { invoiceId: string; statusToken: string }, overrides: Record<string, unknown> = {}) {
    return statusCheckout(new NextRequest('http://localhost:4000/api/public/checkout/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ organizationId: f.org, classSessionId: f.occurrence, invoiceId: r.invoiceId, token: r.statusToken, ...overrides }) }))
  }
  async function pay(f: Graph, r: { paymentCode: string }, amount = 100000) {
    const body = JSON.stringify({ id: Number.parseInt(run.slice(0, 10), 16) + sequence, transferType: 'in', transferAmount: amount, content: `STUVIN ${r.paymentCode}`, accountNumber: f.bankAccount, transactionDate: new Date().toISOString() })
    const timestamp = String(Math.floor(Date.now() / 1000))
    return bankWebhook(new NextRequest('http://localhost:4000/webhooks/sepay', { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-sepay-timestamp': timestamp, 'x-sepay-signature': 'sha256=' + createHmac('sha256', providerSecret).update(timestamp + '.' + body).digest('hex') } }))
  }
  async function deferredPayment(f: Graph, r: { paymentCode: string }) {
    const owner = new PrismaClient(), name = `fixture_checkout_status_${run}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' AND NEW.action='CLASS_CHECKOUT_FULFILLED' THEN RAISE EXCEPTION 'fixture projection inline fault'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER "${name}" BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION "${name}"()`)
      try { expect((await pay(f, r)).status).toBe(200) }
      finally { await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${name}" ON audit_logs_business`) }
    } finally { await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${name}"()`); await owner.$disconnect() }
  }
  afterAll(async () => {
    await drain(); assertIsolatedDatabase()
    const owner = new PrismaClient(), where = { organizationId: { in: organizations } }
    try {
      const profiles = await owner.customerProfile.findMany({ where, select: { id: true } })
      await owner.$transaction([
        owner.$executeRaw`SET LOCAL session_replication_role = replica`, owner.bankReceiptReview.deleteMany({ where }), owner.bankReceipt.deleteMany({ where }),
        owner.verification.deleteMany({ where: { identifier: { in: profiles.map(profile => `claim_profile:${profile.id}`) } } }),
        owner.notification.deleteMany({ where }), owner.auditLogBusiness.deleteMany({ where }), owner.outboxEvent.deleteMany({ where }), owner.classCheckoutReviewCommand.deleteMany({ where }), owner.classCheckoutReviewCase.deleteMany({ where }), owner.onlineCheckoutSession.deleteMany({ where }),
        owner.enrollment.deleteMany({ where }), owner.refund.deleteMany({ where }), owner.paymentTransaction.deleteMany({ where }), owner.payment.deleteMany({ where }), owner.invoice.deleteMany({ where }),
        owner.customerTimelineEvent.deleteMany({ where }), owner.paymentProviderAccount.deleteMany({ where }), owner.classSession.deleteMany({ where }), owner.classSchedule.deleteMany({ where }),
        owner.customerProfile.deleteMany({ where }), owner.organization.deleteMany({ where: { id: { in: organizations } } }), owner.user.deleteMany({ where: { id: { in: users } } }),
      ])
    } finally { vi.unstubAllEnvs(); await owner.$disconnect() }
  })

  it('returns a scoped no-store receipt for its own capacity-one hold without granting enrollment', async () => {
    const f = await graph(); await db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } })
    const r = await receipt(f), response = await status(f, r), body = await response.json()
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(body).toMatchObject({ invoice: { id: r.invoiceId, status: 'PENDING', amountExact: '100000', currency: 'VND' }, fulfillment: { status: 'AWAITING_PAYMENT', canPay: true } })
    expect(JSON.stringify(body)).not.toContain(f.email)
    expect(JSON.stringify(body)).not.toContain(f.customer)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('replays the same capacity-one checkout but rejects another occurrence using the same key', async () => {
    const f = await graph(); await db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } })
    const first = await receipt(f), second = await receipt(f)
    expect(second.invoiceId).toBe(first.invoiceId)
    expect((await book(f, { sessionId: f.otherOccurrence })).status).toBe(409)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('does not create a second invoice for another command while the same learner has a live hold', async () => {
    const f = await graph(); await receipt(f)
    expect((await book(f, { idempotencyKey: f.idempotencyKey + '_second' })).status).toBe(409)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('reports committed money awaiting fulfillment as PROCESSING rather than confirmed', async () => {
    const f = await graph(), r = await receipt(f); await deferredPayment(f, r)
    const response = await status(f, r)
    expect(await response.json()).toMatchObject({ invoice: { status: 'PAID' }, fulfillment: { status: 'PROCESSING', canPay: false } })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: f.org } })).toBe(0)
    const blocked = await book(f, { idempotencyKey: f.idempotencyKey + '_second' })
    expect(blocked.status).toBe(409); expect((await blocked.json()).code).toBe('CHECKOUT_REVIEW_REQUIRED')
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('confirms only an actual settled enrollment and stops confirming after cancellation', async () => {
    const f = await graph(), r = await receipt(f); expect((await pay(f, r)).status).toBe(200)
    expect(await (await status(f, r)).json()).toMatchObject({ invoice: { status: 'PAID' }, fulfillment: { status: 'CONFIRMED', canPay: false } })
    await db.classSession.update({ where: { id: f.occurrence }, data: { status: 'CANCELLED' } })
    expect(await (await status(f, r)).json()).toMatchObject({ fulfillment: { status: 'CANCELLED', canPay: false } })
    await db.classSession.update({ where: { id: f.occurrence }, data: { status: 'SCHEDULED' } })
    await db.enrollment.updateMany({ where: { organizationId: f.org }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    expect(await (await status(f, r)).json()).toMatchObject({ fulfillment: { status: 'CANCELLED', canPay: false } })
  })
  it('shows paid seat conflicts as review and refuses a replacement charge after capacity is restored', async () => {
    const f = await graph(), r = await receipt(f), other = `${f.org}_other`
    await db.$transaction([
      db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 1 } }),
      db.onlineCheckoutSession.updateMany({ where: { organizationId: f.org }, data: { status: 'EXPIRED', holdExpiresAt: new Date(Date.now() - 1000) } }),
      db.customerProfile.create({ data: { id: other, organizationId: f.org, fullName: 'STUVIN other learner' } }),
      db.enrollment.create({ data: { organizationId: f.org, customerProfileId: other, classScheduleId: f.schedule, classSessionId: f.occurrence, status: 'ACTIVE' } }),
    ])
    expect((await pay(f, r)).status).toBe(200)
    expect(await (await status(f, r)).json()).toMatchObject({ invoice: { status: 'PAID' }, fulfillment: { status: 'REVIEW_REQUIRED', canPay: false } })
    await db.classSchedule.update({ where: { id: f.schedule }, data: { maxCapacity: 3 } })
    expect((await book(f, { idempotencyKey: f.idempotencyKey + '_retry' })).status).toBe(409)
    expect(await db.invoice.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('removes payment instructions when a hold expires or a class is cancelled', async () => {
    const f = await graph(), r = await receipt(f)
    await db.onlineCheckoutSession.updateMany({ where: { organizationId: f.org }, data: { holdExpiresAt: new Date(Date.now() - 1000) } })
    expect(await (await status(f, r)).json()).toMatchObject({ fulfillment: { status: 'EXPIRED', canPay: false } })
    await db.onlineCheckoutSession.updateMany({ where: { organizationId: f.org }, data: { holdExpiresAt: new Date(Date.now() + 3600000) } })
    await db.classSession.update({ where: { id: f.occurrence }, data: { status: 'CANCELLED' } })
    expect(await (await status(f, r)).json()).toMatchObject({ fulfillment: { status: 'CANCELLED', canPay: false } })
  })
  it('does not ask for a full transfer again after an authenticated underpayment receipt', async () => {
    const f = await graph(), r = await receipt(f); expect((await pay(f, r, 40000)).status).toBe(200)
    expect(await (await status(f, r)).json()).toMatchObject({ invoice: { status: 'PENDING' }, fulfillment: { status: 'REVIEW_REQUIRED', canPay: false } })
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org, outcome: 'UNDERPAID' } })).toBe(1)
  })
  it('rejects missing, tampered, expired and cross-scope capabilities without exposing other bookings', async () => {
    const f = await graph(), r = await receipt(f), other = await graph()
    const key = checkoutStatusSigningKey(), expired = signCheckoutStatus({ organizationId: f.org, customerProfileId: f.customer, invoiceId: r.invoiceId, classSessionId: f.occurrence }, key, Date.now() - 3 * 3600000)
    const [payload, mac] = r.statusToken.split('.'), claims = JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8'))
    const tampered = Buffer.from(JSON.stringify({ ...claims, organizationId: other.org })).toString('base64url') + '.' + mac
    for (const token of ['', tampered, expired.token]) expect((await status(f, r, { token })).status).toBe(403)
    for (const overrides of [{ organizationId: other.org }, { invoiceId: 'unrelated_invoice' }, { classSessionId: f.otherOccurrence }]) expect((await status(f, r, overrides)).status).toBe(403)
    tenantFixture = { organizationId: other.org }
    expect((await status(f, r)).status).toBe(403)
    tenantFixture = null
    const wrongOwner = signCheckoutStatus({ organizationId: other.org, customerProfileId: other.customer, invoiceId: r.invoiceId, classSessionId: other.occurrence }, key)
    expect((await status(other, { invoiceId: r.invoiceId, statusToken: wrongOwner.token })).status).toBe(404)
    expect(await db.payment.count({ where: { organizationId: { in: [f.org, other.org] } } })).toBe(0)
  })
  it('revokes guest receipt reads when the customer profile is disabled', async () => {
    const f = await graph(), r = await receipt(f)
    await db.customerProfile.update({ where: { id: f.customer }, data: { status: 'INACTIVE' } })
    expect((await status(f, r)).status).toBe(404)
  })
  it('scopes the authenticated customer payment API to the current owner and tenant', async () => {
    const f = await graph(), r = await receipt(f), other = await graph()
    const read = (organizationId = f.org) => customerStatus(new NextRequest('http://localhost:4000/api/customer/payments/' + r.invoiceId, { headers: { 'x-tenant-id': organizationId } }), { params: Promise.resolve({ invoiceId: r.invoiceId }) })
    expect((await read()).status).toBe(401)
    await db.customerProfile.update({ where: { id: f.customer }, data: { userId: f.user } })
    sessionFixture = { user: { id: f.user, email: f.email } }
    expect(await (await read()).json()).toMatchObject({ invoice: { id: r.invoiceId, amount: 100000, amountExact: '100000' }, fulfillment: { status: 'AWAITING_PAYMENT' } })
    expect((await read(other.org)).status).toBe(403)
    tenantFixture = { organizationId: other.org }
    expect((await read()).status).toBe(403)
    tenantFixture = null
    sessionFixture = { user: { id: other.user, email: other.email } }
    await db.customerProfile.update({ where: { id: other.customer }, data: { userId: other.user } })
    expect((await read(other.org)).status).toBe(404)
  })
  it('keeps free bookings truthful with zero money records and a real enrollment', async () => {
    const f = await graph('0'), r = await receipt(f)
    expect(r).toMatchObject({ status: 'PAID', qrUrl: null, fulfillment: { status: 'CONFIRMED', canPay: false } })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.enrollment.count({ where: { organizationId: f.org, status: 'ACTIVE' } })).toBe(1)
    expect((await receipt(f)).invoiceId).toBe(r.invoiceId)
  })
  it('reads payment destinations from current server configuration and never rounds fractional or foreign currency into VND QR', async () => {
    const f = await graph(), r = await receipt(f), currentAccount = f.bankAccount + '9'
    await db.paymentProviderAccount.updateMany({ where: { organizationId: f.org }, data: { bankAccount: currentAccount } })
    expect(await (await status(f, r)).json()).toMatchObject({ paymentInstructions: { bankInfo: { bankAccount: currentAccount } } })
    await db.paymentProviderAccount.updateMany({ where: { organizationId: f.org }, data: { bankCode: null } })
    await db.organization.update({ where: { id: f.org }, data: { settings: { finance: { bankCode: 'VCB', bankAccount: 'manual-fixture-account' } } } })
    expect(await (await status(f, r)).json()).toMatchObject({ paymentInstructions: { bankInfo: { bankCode: 'VCB', bankAccount: 'manual-fixture-account' } } })
    const foreign = await graph()
    await db.classSchedule.update({ where: { id: foreign.schedule }, data: { enrollmentFeeCurrency: 'USD' } })
    expect(await receipt(foreign)).toMatchObject({ qrUrl: null })
    const fractional = await graph('100000.5')
    expect(await receipt(fractional)).toMatchObject({ qrUrl: null })
  })
  it('shows an actual refund reservation as review without rewriting the original payment', async () => {
    const f = await graph(), r = await receipt(f); expect((await pay(f, r)).status).toBe(200)
    const payment = await db.payment.findFirstOrThrow({ where: { organizationId: f.org } })
    await db.refund.create({ data: { organizationId: f.org, paymentId: payment.id, amount: '100000', currency: 'VND', provider: 'SEPAY', status: 'REQUESTED', idempotencyKey: `${f.org}:refund` } })
    expect(await (await status(f, r)).json()).toMatchObject({ fulfillment: { status: 'REVIEW_REQUIRED', canPay: false }, paymentInstructions: { qrUrl: null, bankInfo: null } })
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount.toString()).toBe('100000')
  })
  it('does not announce confirmation if a legacy completed checkout is bound to a different occurrence enrollment', async () => {
    const f = await graph(), r = await receipt(f); expect((await pay(f, r)).status).toBe(200)
    const other = await db.enrollment.create({ data: { organizationId: f.org, customerProfileId: f.customer, classScheduleId: f.schedule, classSessionId: f.otherOccurrence, status: 'ACTIVE', enrollmentFeeAmountSnapshot: '100000', enrollmentFeeCurrencySnapshot: 'VND' } })
    await db.invoice.update({ where: { id: r.invoiceId }, data: { sourceId: other.id } })
    expect(await (await status(f, r)).json()).toMatchObject({ fulfillment: { status: 'REVIEW_REQUIRED', canPay: false } })
  })
})
