/** PostgreSQL, permission resolution, public checkout and signed callback are real; session/domain discovery are declared request fixtures, not HTTP login/proxy proof. */
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, platformPrisma as db, withTenantContext } from '@stuvin/db'
import { encrypt } from '@stuvin/crypto'
import { retryClassCheckoutReview } from '@stuvin/class'
import { STUDIO_SCOPE_HEADERS } from '../lib/studio-scope-contract'
import { drainedTest } from './helpers/drained-test'
import { assertIsolatedDatabase } from './helpers/isolated-database'
let sessionFixture: { user: { id: string; email: string } } | null = null
let tenantFixture: { organizationId: string } | null = null
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ getTenantContext: async () => tenantFixture }))
vi.mock('@stuvin/auth', async () => { const actual = await vi.importActual<typeof import('@stuvin/auth')>('@stuvin/auth'); return { ...actual, auth: { ...actual.auth, api: { ...actual.auth.api, getSession: async () => sessionFixture } } } })
import { POST as book } from '../app/api/public/checkout/route'
import { POST as pay } from '../app/webhooks/sepay/route'
import { GET as list } from '../app/api/finance/class-checkout-reviews/route'
import { GET as get } from '../app/api/finance/class-checkout-reviews/[id]/route'
import { POST as retry } from '../app/api/finance/class-checkout-reviews/[id]/retry/route'
import { GET as getCommand } from '../app/api/finance/class-checkout-reviews/[id]/commands/[commandKey]/route'

describe('Staff review API with real tenant permission and financial writes', () => {
  const { it, drain } = drainedTest(), run = randomUUID().replaceAll('-', ''), key = randomBytes(32), secret = randomBytes(32).toString('hex'), organizations: string[] = [], users: string[] = []
  let sequence = 0
  beforeAll(() => { assertIsolatedDatabase(); vi.stubEnv('PAYMENT_ENCRYPTION_KEY', key.toString('hex')) })
  async function graph() {
    assertIsolatedDatabase(); sessionFixture = null
    const index = sequence++, org = `class_review_api_${run}_${index}`, actor = `${org}_actor`, reader = `${org}_reader`, schedule = `${org}_schedule`, occurrence = `${org}_occurrence`, provider = `${org}_provider`, occupant = `${org}_occupant`, occupied = `${org}_occupied`
    const bankAccount = '59' + BigInt('0x' + run).toString().slice(0, 16) + index, startsAt = new Date(Date.now() + 7 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000)
    organizations.push(org); users.push(actor, reader); tenantFixture = { organizationId: org }
    await db.$transaction([
      db.organization.create({ data: { id: org, slug: org, name: 'STUVIN staff review API fixture', settings: { customRoles: [{ id: 'review_reader', permissions: ['finance.read'] }] } } }),
      db.user.createMany({ data: [actor, reader].map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN review staff fixture' })) }),
      db.membership.createMany({ data: [{ organizationId: org, userId: actor, role: 'ADMIN' }, { organizationId: org, userId: reader, role: 'ADMIN', customRoleId: 'review_reader' }] }),
      db.paymentProviderAccount.create({ data: { id: provider, organizationId: org, provider: 'SEPAY', bankCode: 'MB', bankAccount, encryptedSecret: encrypt(secret, key, 'review-api-v1', { organizationId: org, providerAccountId: provider, provider: 'SEPAY' }) } }),
      db.classSchedule.create({ data: { id: schedule, organizationId: org, name: 'STUVIN Private Class', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 1, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: '100000', enrollmentFeeCurrency: 'VND' } }),
      db.classSession.create({ data: { id: occurrence, organizationId: org, classScheduleId: schedule, startsAt, endsAt } }),
    ])
    const booking = await book(new NextRequest('http://localhost:4000/api/public/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: occurrence, firstName: 'STUVIN', lastName: 'API learner', email: `learner_${org}@example.invalid`, idempotencyKey: `${org}:checkout` }) }))
    expect(booking.status).toBe(200); const receipt = await booking.json()
    const invoice = receipt.invoiceId as string, checkout = await db.onlineCheckoutSession.findFirstOrThrow({ where: { organizationId: org, invoiceId: invoice } })
    await db.$transaction([
      db.onlineCheckoutSession.update({ where: { id: checkout.id }, data: { status: 'EXPIRED', holdExpiresAt: new Date(Date.now() - 60000) } }),
      db.customerProfile.create({ data: { id: occupant, organizationId: org, fullName: 'STUVIN occupied seat fixture' } }),
      db.enrollment.create({ data: { id: occupied, organizationId: org, customerProfileId: occupant, classScheduleId: schedule, classSessionId: occurrence, status: 'ACTIVE' } }),
    ])
    const body = JSON.stringify({ id: Number.parseInt(run.slice(0, 10), 16) + index, accountNumber: bankAccount, transferType: 'in', transferAmount: 100000, content: `STUVIN ${receipt.paymentCode}`, transactionDate: new Date().toISOString() }), timestamp = String(Math.floor(Date.now() / 1000))
    expect((await pay(new NextRequest('http://localhost:4000/webhooks/sepay', { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-sepay-timestamp': timestamp, 'x-sepay-signature': 'sha256=' + createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex') } }))).status).toBe(200)
    const review = await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { organizationId_checkoutSessionId: { organizationId: org, checkoutSessionId: checkout.id } } })
    sessionFixture = { user: { id: actor, email: `${actor}@example.invalid` } }
    return { org, actor, reader, invoice, checkout: checkout.id, review: review.id, customer: checkout.customerProfileId, occupied }
  }
  type Graph = Awaited<ReturnType<typeof graph>>
  function request(g: Graph, path = '', options: { body?: unknown; raw?: string; headers?: Record<string, string>; method?: string } = {}) {
    return new NextRequest(`http://localhost:4000/api/finance/class-checkout-reviews${path}`, { method: options.method ?? 'GET', headers: { origin: 'http://localhost:4000', 'content-type': 'application/json', [STUDIO_SCOPE_HEADERS.organization]: g.org, [STUDIO_SCOPE_HEADERS.viewer]: sessionFixture?.user.id ?? g.actor, ...options.headers }, ...(options.raw !== undefined ? { body: options.raw } : options.body !== undefined ? { body: JSON.stringify(options.body) } : {}) })
  }
  const decision = (overrides = {}) => ({ commandKey: randomUUID(), expectedVersion: 1, note: 'Đã đối chiếu chứng từ và kiểm tra số chỗ.', ...overrides })
  const retryCase = (g: Graph, body = decision(), headers = {}) => retry(request(g, `/${g.review}/retry`, { body, method: 'POST', headers }), { params: Promise.resolve({ id: g.review }) })
  afterAll(async () => {
    await drain(); assertIsolatedDatabase()
    const owner = new PrismaClient(), where = { organizationId: { in: organizations } }
    try {
      const profiles = await owner.customerProfile.findMany({ where, select: { id: true } })
      await owner.$transaction([
        owner.$executeRaw`SET LOCAL session_replication_role = replica`, owner.bankReceiptReview.deleteMany({ where }), owner.bankReceipt.deleteMany({ where }),
        owner.verification.deleteMany({ where: { identifier: { in: profiles.map(p => `claim_profile:${p.id}`) } } }), owner.notification.deleteMany({ where }), owner.auditLogBusiness.deleteMany({ where }), owner.outboxEvent.deleteMany({ where }), owner.classCheckoutReviewCommand.deleteMany({ where }), owner.classCheckoutReviewCase.deleteMany({ where }), owner.onlineCheckoutSession.deleteMany({ where }), owner.enrollment.deleteMany({ where }), owner.refund.deleteMany({ where }), owner.paymentTransaction.deleteMany({ where }), owner.payment.deleteMany({ where }), owner.invoice.deleteMany({ where }), owner.customerTimelineEvent.deleteMany({ where }), owner.customerProfile.deleteMany({ where }), owner.membership.deleteMany({ where }), owner.paymentProviderAccount.deleteMany({ where }), owner.classSession.deleteMany({ where }), owner.classSchedule.deleteMany({ where }), owner.organization.deleteMany({ where: { id: { in: organizations } } }), owner.user.deleteMany({ where: { id: { in: users } } }),
      ])
    } finally { vi.unstubAllEnvs(); await owner.$disconnect() }
  })
  it('lists and reads the real public-checkout bank case with private scope and exact money', async () => {
    const g = await graph(), response = await list(request(g)), body = await response.json()
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(body).toMatchObject({ success: true, organizationId: g.org, viewerUserId: g.actor, data: { items: [{ id: g.review, amountExact: '100000', currency: 'VND', invoiceStatus: 'PAID', reason: 'CLASS_CAPACITY_EXCEEDED' }], nextCursor: null } })
    const detail = await get(request(g, `/${g.review}`), { params: Promise.resolve({ id: g.review }) })
    expect(await detail.json()).toMatchObject({ data: { review: { id: g.review, version: 1 }, invoice: { amountExact: '100000' }, payments: [{ amountExact: '100000', provider: 'SEPAY' }], receipts: [{ outcome: 'EXACT' }], actions: { canRetry: true } } })
    expect(JSON.stringify(body)).not.toContain('encryptedSecret'); expect(JSON.stringify(body)).not.toContain(secret)
  })
  it('records a failed attempt, then resolves at the current version and replays one command after capacity returns', async () => {
    const g = await graph()
    expect(await (await retryCase(g)).json()).toMatchObject({ data: { version: 2, outcome: 'REVIEW_REQUIRED' } })
    await db.enrollment.update({ where: { id: g.occupied }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    const intent = decision({ expectedVersion: 2 }), first = await retryCase(g, intent)
    expect(first.status).toBe(200); expect(await first.json()).toMatchObject({ data: { outcome: 'COMPLETED', version: 3, replayed: false } })
    expect(await (await retryCase(g, intent)).json()).toMatchObject({ data: { outcome: 'COMPLETED', version: 3, replayed: true } })
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(2)
    expect(await db.payment.count({ where: { invoiceId: g.invoice } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: g.org, customerProfileId: g.customer, status: 'ACTIVE' } })).toBe(1)
  })
  it('allows finance.read to inspect history but denies a write even with base ADMIN', async () => {
    const g = await graph(); sessionFixture = { user: { id: g.reader, email: `${g.reader}@example.invalid` } }
    const response = await get(request(g, `/${g.review}`), { params: Promise.resolve({ id: g.review }) })
    expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ data: { actions: { canRetry: false } } })
    expect((await retryCase(g)).status).toBe(403)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(0)
  })
  it('denies signed-out, disabled and removed members without writes', async () => {
    const g = await graph(); sessionFixture = null
    expect((await list(request(g))).status).toBe(401)
    sessionFixture = { user: { id: g.actor, email: `${g.actor}@example.invalid` } }
    await db.user.update({ where: { id: g.actor }, data: { disabledAt: new Date() } })
    expect((await list(request(g))).status).toBe(403); expect((await retryCase(g)).status).toBe(403)
    await db.user.update({ where: { id: g.actor }, data: { disabledAt: null } }); await db.membership.updateMany({ where: { organizationId: g.org, userId: g.actor }, data: { deletedAt: new Date() } })
    expect((await retryCase(g)).status).toBe(403)
  })
  it('rejects missing/stale studio or viewer identity and forged request origin', async () => {
    const g = await graph()
    for (const headers of [{ [STUDIO_SCOPE_HEADERS.organization]: '' }, { [STUDIO_SCOPE_HEADERS.organization]: 'another_studio' }, { [STUDIO_SCOPE_HEADERS.viewer]: 'another_user' }]) expect((await retryCase(g, decision(), headers)).status).toBe(409)
    expect((await retryCase(g, decision(), { origin: 'https://unrelated.example.invalid' })).status).toBe(403)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(0)
  })
  it('cannot inspect or retry another studio case through identifiers or cursors', async () => {
    const g = await graph(), foreign = await graph()
    expect((await get(request(foreign, `/${g.review}`), { params: Promise.resolve({ id: g.review }) })).status).toBe(404)
    expect((await retry(request(foreign, `/${g.review}/retry`, { body: decision(), method: 'POST' }), { params: Promise.resolve({ id: g.review }) })).status).toBe(404)
    const cursor = Buffer.from(JSON.stringify({ organizationId: g.org, status: 'OPEN', openedAt: new Date().toISOString(), id: g.review })).toString('base64url')
    expect((await list(request(foreign, `?cursor=${cursor}`))).status).toBe(400)
    expect((await list(request(foreign, '?limit=1000'))).status).toBe(400)
  })
  it('accepts the proxy-resolved tenant Host with an internal loopback URL and ignores spoofed forwarding headers', async () => {
    const g = await graph(), host = 'review-studio.localhost:4000', intent = decision()
    const response = await retryCase(g, intent, { host, origin: `http://${host}`, 'x-forwarded-host': 'unrelated.example.invalid' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: { version: 2, outcome: 'REVIEW_REQUIRED' } })
    for (const headers of [
      { host, origin: 'http://unrelated.example.invalid', 'x-forwarded-host': 'unrelated.example.invalid' },
      { host, origin: `https://${host}`, 'x-forwarded-proto': 'https' },
      { host: host + '/invalid', origin: `http://${host}` },
    ]) expect((await retryCase(g, decision({ expectedVersion: 2 }), headers)).status).toBe(403)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(1)
  })
  it('rejects malformed, oversized and actor-forging decisions before any command is committed', async () => {
    const g = await graph()
    for (const body of [decision({ actorUserId: g.reader }), decision({ expectedVersion: 0 }), decision({ note: '   ' }), decision({ commandKey: 'x' })]) expect((await retryCase(g, body)).status).toBe(400)
    expect((await retry(request(g, `/${g.review}/retry`, { method: 'POST', raw: '{broken' }), { params: Promise.resolve({ id: g.review }) })).status).toBe(400)
    expect((await retryCase(g, decision({ note: 'a'.repeat(17000) }))).status).toBe(400)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(0)
  })
  it('serves immutable decision history and rejects stale versions without a second payment', async () => {
    const g = await graph(); expect((await retryCase(g)).status).toBe(200)
    const response = await get(request(g, `/${g.review}`), { params: Promise.resolve({ id: g.review }) })
    expect(await response.json()).toMatchObject({ data: { history: { items: [{ actorUserId: g.actor, expectedVersion: 1, resultVersion: 2, outcome: 'REVIEW_REQUIRED' }], nextBeforeVersion: null } } })
    const rejected = await retryCase(g); expect(rejected.status).toBe(409); expect(await rejected.json()).toMatchObject({ code: 'CLASS_REVIEW_VERSION_CONFLICT' })
    expect(await db.payment.count({ where: { invoiceId: g.invoice } })).toBe(1)
  })
  it('paginates queue records with equal timestamps without duplicates and binds the filter', async () => {
    const g = await graph(), original = await db.classCheckoutReviewCase.findUniqueOrThrow({ where: { id: g.review } }), base = await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: g.checkout } })
    const invoice = `${g.org}_cursor_invoice`, checkout = `${g.org}_cursor_checkout`, review = `${g.review}_z`
    // Additional explicitly declared cursor fixture; no second bank payment is fabricated.
    await db.$transaction([
      db.invoice.create({ data: { id: invoice, organizationId: g.org, customerProfileId: g.customer, sourceType: 'ENROLLMENT', sourceId: base.classSessionId!, sourceKey: invoice, paymentCode: `STV${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`, status: 'PENDING', amount: '100000', currency: 'VND', description: 'Declared queue cursor fixture', pricingSourceType: 'CLASS_SCHEDULE', pricingSourceId: base.classScheduleId! } }),
      db.onlineCheckoutSession.create({ data: { id: checkout, organizationId: g.org, userId: g.actor, customerProfileId: g.customer, invoiceId: invoice, classSessionId: base.classSessionId, classScheduleId: base.classScheduleId, sessionType: 'CLASS_ENROLLMENT', status: 'FAILED', totalAmount: '100000', currency: 'VND', itemSnapshot: { declaredCursorFixture: true } } }),
      db.classCheckoutReviewCase.create({ data: { id: review, organizationId: g.org, invoiceId: invoice, checkoutSessionId: checkout, reason: 'INVOICE_NOT_SETTLED', initialReason: 'INVOICE_NOT_SETTLED', openedAt: original.openedAt } }),
    ])
    const first = await (await list(request(g, '?limit=1'))).json()
    expect(first.data.items.map((row: { id: string }) => row.id)).toEqual([review]); expect(first.data.nextCursor).toBeTruthy()
    const second = await (await list(request(g, `?limit=1&cursor=${encodeURIComponent(first.data.nextCursor)}`))).json()
    expect(second.data.items.map((row: { id: string }) => row.id)).toEqual([g.review]); expect(second.data.nextCursor).toBeNull()
    expect((await list(request(g, `?status=RESOLVED&cursor=${encodeURIComponent(first.data.nextCursor)}`))).status).toBe(400)
    expect(await db.payment.count({ where: { organizationId: g.org } })).toBe(1)
  })
  it('paginates all immutable decisions by version without hiding older staff actions', async () => {
    const g = await graph()
    for (let version = 1; version <= 21; version++) await withTenantContext(g.org, tx => retryClassCheckoutReview(tx, { organizationId: g.org, actorUserId: g.actor, caseId: g.review, commandKey: randomUUID(), expectedVersion: version, note: 'Đã kiểm tra và xác nhận lớp vẫn chưa còn chỗ.' }))
    const first = await (await get(request(g, `/${g.review}`), { params: Promise.resolve({ id: g.review }) })).json()
    expect(first.data.history.items).toHaveLength(20); expect(first.data.history.items[0].resultVersion).toBe(22); expect(first.data.history.nextBeforeVersion).toBe(3)
    const second = await (await get(request(g, `/${g.review}?beforeVersion=3`), { params: Promise.resolve({ id: g.review }) })).json()
    expect(second.data.history.items.map((row: { resultVersion: number }) => row.resultVersion)).toEqual([2]); expect(second.data.history.nextBeforeVersion).toBeNull()
    const ids = [...first.data.history.items, ...second.data.history.items].map((row: { id: string }) => row.id)
    expect(new Set(ids).size).toBe(21); expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(21)
    expect(await db.payment.count({ where: { invoiceId: g.invoice } })).toBe(1)
  })

  it('reads a committed lost-response decision after finance.write is revoked, without rerunning it', async () => {
    const g = await graph(); await db.enrollment.update({ where: { id: g.occupied }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    const intent = decision(), committed = await (await retryCase(g, intent)).json()
    expect(committed.data.outcome).toBe('COMPLETED')
    await db.membership.updateMany({ where: { organizationId: g.org, userId: g.actor }, data: { customRoleId: 'review_reader' } })
    expect((await retryCase(g, intent)).status).toBe(403)
    const response = await getCommand(request(g, `/${g.review}/commands/${intent.commandKey}`), { params: Promise.resolve({ id: g.review, commandKey: intent.commandKey }) })
    expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ data: { commandId: committed.data.commandId, actorUserId: g.actor, commandKey: intent.commandKey, expectedVersion: 1, version: 2, outcome: 'COMPLETED', enrollmentId: committed.data.enrollmentId } })
    expect(await db.payment.count({ where: { invoiceId: g.invoice } })).toBe(1)
    expect(await db.classCheckoutReviewCommand.count({ where: { caseId: g.review } })).toBe(1)
    expect((await getCommand(request(g, `/${g.review}/commands/not-recorded`), { params: Promise.resolve({ id: g.review, commandKey: 'not-recorded' }) })).status).toBe(404)
  })

})
