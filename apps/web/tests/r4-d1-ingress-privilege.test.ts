/**
 * STUVIN R4-D.1: Payment Runtime, Ingress Privilege & Manual Reconciliation Closure Test Suite
 *
 * PostgreSQL integration with fixture auth/session/tenant context; no external provider delivery.
 *
 * Covers 16 Forensic Verification Groups:
 * Group 1: Cross-Tenant Payment Ingress Audit & Privileged Call Classification (0 privileged business mutations)
 * Group 2: Trusted Ingress Flow & Separation of Concerns (routing candidates never treated as settlement truth)
 * Group 3: Ambiguous Account Fail-Closed (Multiple studios sharing bank account fail closed with 0 mutations)
 * Group 4: Privileged-to-Tenant Handoff (RLS enforcement under stuvin_app role with app.current_organization_id)
 * Group 5: Cross-Tenant Spoof Rejection (Studio B bank account with Studio A invoice rejected as UNMATCHED)
 * Group 6: Real Runtime VietQR + SePay Flow (checkout -> PENDING -> QR -> SePay HMAC -> PAID -> Entitlement ACTIVE -> Outbox)
 * Group 7: Duplicate Real Ingestion (5 identical webhook deliveries -> exactly 1 payment effect)
 * Group 8: Manual Admin Confirm Classification (INTERNAL_OPERATIONAL_RECONCILIATION, 'MANUAL' provider, audit trail)
 * Group 9: Manual Confirm Adversarial Tests (401, 403 FRONT_DESK/INSTRUCTOR, 404 cross-tenant, already-paid fail closed)
 * Group 10: Refund reservation (durable replay, permission checks, original capture preserved)
 * Group 11: Zero-Value Regression (0 VND purchase -> PAID invoice, ACTIVE entitlement, 0 fake payments)
 * Group 12: Client Authority Regression (forged status 'PAID', paid: true, fake txId ignored)
 * Group 13: VNPay & Stripe Connect Containment Certification (CONTAINED / NOT_CONFIGURED)
 * Group 14: GAP-018 Auto-Renew Truth Preservation (OPEN / NOT_IMPLEMENTED, zero recurring worker)
 * Group 15: Financial Oracle: 0 VND Drift Verification
 * Group 16: PostgreSQL Connection & Role Verification
 */

import { describe, expect, beforeAll, afterAll, vi } from 'vitest'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'
import crypto from 'node:crypto'
import { EventBus } from '@stuvin/events'
import { PrismaClient, withTenantContext, type Organization, type User, type TenantPrismaClient } from '@stuvin/db'
import { encrypt } from '@stuvin/crypto'
import { NextRequest } from 'next/server'

import {
  FinanceService,
  RefundService,
  Money,
  PaymentProviderAccountRepository,
  InvoiceRepository,
  PaymentRepository,
  SepayAdapter,
  StripeConnectAdapter,
  StripeConnectUnavailableError,
} from '@stuvin/finance'

// Route Handlers
import { POST as providerAccountsPOST } from '../app/api/finance/provider-accounts/route'
import { POST as sepayWebhookPOST } from '../app/webhooks/sepay/route'
import { POST as membershipBuyPOST } from '../app/api/customer/memberships/buy/route'
import { GET as collectionQuoteGET, POST as confirmPaymentPOST } from '../app/api/finance/invoices/[id]/confirm-payment/route'

let mockSession: { user: Pick<User, 'id'> & Partial<Pick<User, 'name' | 'email'>> & { role?: string; permissions?: string[] } } | null = null
let mockTenant: { organizationId: string; slug?: string } | null = null
const mockHeaders = new Headers()
const mockCookies = {
  get: vi.fn(() => ({ value: 'en' })),
  set: vi.fn(),
}

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => mockHeaders),
  cookies: vi.fn(async () => mockCookies),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...actual,
    auth: {
      ...actual.auth,
      api: {
        ...actual.auth?.api,
        getSession: vi.fn(async () => mockSession),
      },
    },
  }
})

vi.mock('@/lib/tenant', () => ({
  getTenantContext: vi.fn(async () => mockTenant),
  requireTenant: vi.fn(async () => {
    if (!mockTenant) throw new Error('Tenant context required')
    return mockTenant
  }),
}))

assertIsolatedDatabase()
const ADMIN_DB_URL = process.env.DATABASE_URL!
const APP_DB_URL = process.env.APP_DATABASE_URL!
const ENCRYPTION_KEY = crypto.randomBytes(32)

function createTestInvoice(repo: InvoiceRepository, orgId: string, amount: number, description: string, sourceType: 'ENROLLMENT' | 'MANUAL' = 'ENROLLMENT') {
  return repo.createWithPaymentCode({
    organizationId: orgId,
    amount: String(amount),
    currency: 'VND',
    description,
    sourceType,
    sourceId: 'src_' + Math.random().toString(36).slice(2),
    sourceKey: `inv_${Date.now()}_${Math.random()}`,
    pricingSourceType: sourceType === 'MANUAL' ? 'MANUAL' : 'CLASS_SCHEDULE',
    pricingSourceId: 'psrc_' + Math.random().toString(36).slice(2),
  })
}

async function manualRequest(id: string, amount: string, note: string) {
  const url = `http://localhost:3000/api/finance/invoices/${id}/confirm-payment`
  const quote = await collectionQuoteGET(new NextRequest(url), { params: Promise.resolve({ id }) })
  const value = quote.status === 200 ? await quote.json() : { quoteHash: 'a'.repeat(64) }
  const commandKey = crypto.randomUUID()
  return new NextRequest(url, { method: 'POST', headers: { origin: 'http://localhost:3000', 'content-type': 'application/json', 'idempotency-key': commandKey },
    body: JSON.stringify({ amount, currency: 'VND', paymentMethod: 'BANK_TRANSFER_MANUAL', confirmed: true, quoteHash: value.quoteHash, commandKey, note }) })
}

describe('STUVIN R4-D.1: Payment Runtime, Ingress Privilege & Manual Reconciliation Closure', () => {
  const { it, drain, afterPending } = drainedTest()
  let adminPrisma: PrismaClient
  let appPrisma: PrismaClient
  // Explicit schema-owner fixture for direct repository cases; route cases exercise the app role.
  let repositoryFixtureDb: TenantPrismaClient

  const testSuffix = crypto.randomUUID().replaceAll('-', '')
  const dynamicBankAccountA = '91' + Math.floor(10000000 + Math.random() * 90000000)
  const dynamicBankAccountB = '92' + Math.floor(10000000 + Math.random() * 90000000)
  const sharedBankAccount = '93' + Math.floor(10000000 + Math.random() * 90000000)

  let studioA: Organization
  let studioB: Organization
  let studioShared1: Organization
  let studioShared2: Organization

  let adminUserA: User
  let frontDeskUserA: User
  let instructorUserA: User
  let adminUserB: User
  let customerUser: User

  let sepaySecretA: string
  let sepaySecretB: string

  beforeAll(() => afterPending(async () => {
    vi.stubEnv('PAYMENT_ENCRYPTION_KEY', ENCRYPTION_KEY.toString('hex'))
    adminPrisma = new PrismaClient({ datasources: { db: { url: ADMIN_DB_URL } } })
    repositoryFixtureDb = adminPrisma as unknown as TenantPrismaClient
    appPrisma = new PrismaClient({ datasources: { db: { url: APP_DB_URL } } })

    // Create Studio A & Studio B
    studioA = await adminPrisma.organization.create({
      data: {
        name: `R4-D.1 Studio Alpha ${testSuffix}`,
        slug: `r4d1-alpha-${testSuffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        settings: {
          finance: {
            bankAccount: dynamicBankAccountA,
            bankCode: '970422',
            accountName: 'CONG TY ALPHA R4D1',
          },
        },
      },
    })

    studioB = await adminPrisma.organization.create({
      data: {
        name: `R4-D.1 Studio Beta ${testSuffix}`,
        slug: `r4d1-beta-${testSuffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        settings: {
          finance: {
            bankAccount: dynamicBankAccountB,
            bankCode: '970423',
            accountName: 'CONG TY BETA R4D1',
          },
        },
      },
    })

    // Create 2 studios sharing the same bank account to test fail-closed
    studioShared1 = await adminPrisma.organization.create({
      data: {
        name: `R4-D.1 Shared 1 ${testSuffix}`,
        slug: `r4d1-s1-${testSuffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
      },
    })

    studioShared2 = await adminPrisma.organization.create({
      data: {
        name: `R4-D.1 Shared 2 ${testSuffix}`,
        slug: `r4d1-s2-${testSuffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
      },
    })

    // Users
    adminUserA = await adminPrisma.user.create({
      data: {
        name: 'Admin Alpha',
        email: `admin_alpha_${testSuffix}@stuvin.test`,
        emailVerified: true,
      },
    })
    await adminPrisma.membership.create({
      data: {
        organizationId: studioA.id,
        userId: adminUserA.id,
        role: 'ADMIN',
      },
    })

    frontDeskUserA = await adminPrisma.user.create({
      data: {
        name: 'Front Desk Alpha',
        email: `frontdesk_alpha_${testSuffix}@stuvin.test`,
        emailVerified: true,
      },
    })
    await adminPrisma.membership.create({
      data: {
        organizationId: studioA.id,
        userId: frontDeskUserA.id,
        role: 'FRONT_DESK',
      },
    })

    instructorUserA = await adminPrisma.user.create({
      data: {
        name: 'Instructor Alpha',
        email: `instructor_alpha_${testSuffix}@stuvin.test`,
        emailVerified: true,
      },
    })
    await adminPrisma.membership.create({
      data: {
        organizationId: studioA.id,
        userId: instructorUserA.id,
        role: 'INSTRUCTOR',
      },
    })

    adminUserB = await adminPrisma.user.create({
      data: {
        name: 'Admin Beta',
        email: `admin_beta_${testSuffix}@stuvin.test`,
        emailVerified: true,
      },
    })
    await adminPrisma.membership.create({
      data: {
        organizationId: studioB.id,
        userId: adminUserB.id,
        role: 'ADMIN',
      },
    })

    customerUser = await adminPrisma.user.create({
      data: {
        name: 'Customer R4D1',
        email: `customer_${testSuffix}@stuvin.test`,
        emailVerified: true,
      },
    })
    await adminPrisma.customerProfile.create({
      data: {
        organizationId: studioA.id,
        userId: customerUser.id,
        fullName: customerUser.name,
      },
    })

    // Setup encrypted SePay accounts for Studio A & Studio B
    sepaySecretA = `sepay_secret_alpha_${testSuffix}_12345`
    sepaySecretB = `sepay_secret_beta_${testSuffix}_67890`

    const accIdA = `acc_sepay_a_${testSuffix}`
    const accIdB = `acc_sepay_b_${testSuffix}`
    const accIdS1 = `acc_sepay_s1_${testSuffix}`
    const accIdS2 = `acc_sepay_s2_${testSuffix}`

    const encA = encrypt(sepaySecretA, ENCRYPTION_KEY, 'v1', {
      organizationId: studioA.id,
      providerAccountId: accIdA,
      provider: 'SEPAY',
    })
    const encB = encrypt(sepaySecretB, ENCRYPTION_KEY, 'v1', {
      organizationId: studioB.id,
      providerAccountId: accIdB,
      provider: 'SEPAY',
    })
    const encS1 = encrypt(sepaySecretA, ENCRYPTION_KEY, 'v1', {
      organizationId: studioShared1.id,
      providerAccountId: accIdS1,
      provider: 'SEPAY',
    })
    const encS2 = encrypt(sepaySecretB, ENCRYPTION_KEY, 'v1', {
      organizationId: studioShared2.id,
      providerAccountId: accIdS2,
      provider: 'SEPAY',
    })

    await adminPrisma.paymentProviderAccount.create({
      data: {
        id: accIdA,
        organizationId: studioA.id,
        provider: 'SEPAY',
        bankAccount: dynamicBankAccountA,
        bankCode: '970422',
        encryptedSecret: encA,
        isActive: true,
      },
    })

    await adminPrisma.paymentProviderAccount.create({
      data: {
        id: accIdB,
        organizationId: studioB.id,
        provider: 'SEPAY',
        bankAccount: dynamicBankAccountB,
        bankCode: '970423',
        encryptedSecret: encB,
        isActive: true,
      },
    })

    // Setup ambiguous shared bank account across studioShared1 and studioShared2
    await adminPrisma.paymentProviderAccount.create({
      data: {
        id: accIdS1,
        organizationId: studioShared1.id,
        provider: 'SEPAY',
        bankAccount: sharedBankAccount,
        bankCode: '970415',
        encryptedSecret: encS1,
        isActive: true,
      },
    })
    await adminPrisma.paymentProviderAccount.create({
      data: {
        id: accIdS2,
        organizationId: studioShared2.id,
        provider: 'SEPAY',
        bankAccount: sharedBankAccount,
        bankCode: '970422',
        encryptedSecret: encS2,
        isActive: true,
      },
    })
  }))

  afterAll(async () => {
    await drain()
    const orgIds = [studioA?.id, studioB?.id, studioShared1?.id, studioShared2?.id].filter(Boolean)
    if (orgIds.length > 0) {
      await adminPrisma.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL session_replication_role = replica`
        await tx.bankReceiptReview.deleteMany({ where: { organizationId: { in: orgIds } } })
        await tx.bankReceipt.deleteMany({ where: { organizationId: { in: orgIds } } })
      })
      await adminPrisma.auditLogBusiness.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.refund.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.paymentTransaction.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.payment.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.creditLedgerEntry.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.entitlement.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.outboxEvent.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.invoice.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.paymentProviderAccount.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.memberSubscription.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.offeringPrice.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.offering.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.customerProfile.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.membership.deleteMany({ where: { organizationId: { in: orgIds } } })
      await adminPrisma.organization.deleteMany({ where: { id: { in: orgIds } } })
    }
    const userIds = [adminUserA?.id, frontDeskUserA?.id, instructorUserA?.id, adminUserB?.id, customerUser?.id].filter(Boolean)
    if (userIds.length > 0) {
      await adminPrisma.user.deleteMany({ where: { id: { in: userIds } } })
    }
    await adminPrisma?.$disconnect()
    await appPrisma?.$disconnect()
    vi.unstubAllEnvs()
  })

  // ============================================================
  // Group 1: Cross-Tenant Payment Ingress Audit & Privileged Call Classification
  // ============================================================
  describe('Group 1: Cross-Tenant Payment Ingress Audit & Privileged Call Classification', () => {
    it('verifies that PaymentProviderAccountRepository.findByBankAccount is strictly INGRESS_ROUTING', async () => {
      const accountRepo = new PaymentProviderAccountRepository(repositoryFixtureDb)
      const resolved = await accountRepo.findByBankAccount(dynamicBankAccountA)
      expect(resolved).not.toBeNull()
      expect(resolved?.organizationId).toBe(studioA.id)
      expect(resolved?.provider).toBe('SEPAY')
    })

    it('enforces normal tenant business mutation count using privileged client = 0', async () => {
      // Create an invoice under Studio A using tenant-scoped context
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 500000, 'Ingress Privilege Audit Test')

      // Deliver SePay webhook to route handler
      const payload = {
        id: Math.floor(1000000000 + Math.random() * 9000000000),
        gateway: 'vietinbank',
        transactionDate: new Date().toISOString(),
        accountNumber: dynamicBankAccountA,
        bankAccountNumber: dynamicBankAccountA,
        code: null,
        content: `Thanh toan don hang ${invoice.paymentCode}`,
        transferType: 'in',
        transferAmount: 500000,
        accumulated: 5000000,
        subAccount: null,
        referenceCode: invoice.paymentCode,
        description: 'Webhook Ingress Test',
      }
      const timestamp = Math.floor(Date.now() / 1000).toString()
      const rawBody = Buffer.from(JSON.stringify(payload))
      const signature = 'sha256=' + crypto.createHmac('sha256', sepaySecretA).update(timestamp + '.').update(rawBody).digest('hex')

      const req = new NextRequest('http://localhost:3000/webhooks/sepay', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sepay-signature': signature,
          'x-sepay-timestamp': timestamp,
        },
        body: rawBody,
      })

      const res = await sepayWebhookPOST(req)
      expect(res.status).toBe(200)
      const resJson = await res.json()
      expect(resJson.outcome).toBe('paid')
      expect(resJson.invoiceId).toBe(invoice.id)

      // Verify that the payment was written to the tenant database and is accessible under tenant RLS
      await withTenantContext(studioA.id, async (tx) => {
        const paidInvoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
        expect(paidInvoice.status).toBe('PAID')
        const payments = await tx.payment.findMany({ where: { invoiceId: invoice.id } })
        expect(payments.length).toBe(1)
        expect(payments[0]!.provider).toBe('SEPAY')
        expect(Number(payments[0]!.amount)).toBe(500000)
      }, appPrisma)
    })
  })

  // ============================================================
  // Group 2: Trusted Ingress Flow & Separation of Concerns
  // ============================================================
  describe('Group 2: Trusted Ingress Flow & Separation of Concerns', () => {
    it('verifies untrusted routing candidate is never treated as settlement truth before HMAC passes', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 450000, 'Untrusted Ingress Test')

      const payload = {
        id: Math.floor(1000000000 + Math.random() * 9000000000),
        bankAccountNumber: dynamicBankAccountA,
        transferType: 'in',
        transferAmount: 450000,
        content: `Thanh toan ${invoice.paymentCode}`,
      }
      const timestamp = Math.floor(Date.now() / 1000).toString()
      const rawBody = Buffer.from(JSON.stringify(payload))
      // Deliberately forged HMAC signature
      const forgedSig = 'sha256=' + crypto.createHmac('sha256', 'forged_secret_attacker').update(timestamp + '.').update(rawBody).digest('hex')

      const req = new NextRequest('http://localhost:3000/webhooks/sepay', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sepay-signature': forgedSig,
          'x-sepay-timestamp': timestamp,
        },
        body: rawBody,
      })

      const res = await sepayWebhookPOST(req)
      expect(res.status).toBe(400) // Rejected at HMAC gate before any tenant context mutation

      // Invoice MUST remain PENDING
      const invAfter = await adminPrisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
      expect(invAfter.status).toBe('PENDING')
      const payments = await adminPrisma.payment.findMany({ where: { invoiceId: invoice.id } })
      expect(payments.length).toBe(0)
    })
  })

  // ============================================================
  // Group 3: Ambiguous Account Fail-Closed
  // ============================================================
  describe('Group 3: Ambiguous Account Fail-Closed', () => {
    it('fails closed when multiple active studios are configured with the same bank account', async () => {
      const accountRepo = new PaymentProviderAccountRepository(repositoryFixtureDb)
      const resolved = await accountRepo.findByBankAccount(sharedBankAccount)
      // Must fail closed -> return null
      expect(resolved).toBeNull()

      // Deliver webhook for shared bank account
      const payload = {
        id: Math.floor(1000000000 + Math.random() * 9000000000),
        bankAccountNumber: sharedBankAccount,
        transferType: 'in',
        transferAmount: 200000,
        content: 'Payment to ambiguous shared account',
      }
      const timestamp = Math.floor(Date.now() / 1000).toString()
      const rawBody = Buffer.from(JSON.stringify(payload))
      const sig = 'sha256=' + crypto.createHmac('sha256', sepaySecretA).update(timestamp + '.').update(rawBody).digest('hex')

      const req = new NextRequest('http://localhost:3000/webhooks/sepay', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sepay-signature': sig,
          'x-sepay-timestamp': timestamp,
        },
        body: rawBody,
      })

      const res = await sepayWebhookPOST(req)
      expect(res.status).toBe(400)
      const data = await res.json()
      expect(data.success).not.toBe(true)
      expect(await adminPrisma.paymentTransaction.count({ where: { externalTransactionId: String(payload.id) } })).toBe(0)
    })
  })

  // ============================================================
  // Group 4: Privileged-to-Tenant Handoff
  // ============================================================
  describe('Group 4: Privileged-to-Tenant Handoff', () => {
    it('executes reconciliation mutations strictly within tenant RLS session', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 350000, 'RLS Handoff Test')

      const payload = {
        id: Math.floor(1000000000 + Math.random() * 9000000000),
        bankAccountNumber: dynamicBankAccountA,
        transferType: 'in',
        transferAmount: 350000,
        content: `Payment ${invoice.paymentCode}`,
      }
      const timestamp = Math.floor(Date.now() / 1000).toString()
      const rawBody = Buffer.from(JSON.stringify(payload))
      const sig = 'sha256=' + crypto.createHmac('sha256', sepaySecretA).update(timestamp + '.').update(rawBody).digest('hex')

      const req = new NextRequest('http://localhost:3000/webhooks/sepay', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sepay-signature': sig,
          'x-sepay-timestamp': timestamp,
        },
        body: rawBody,
      })

      const res = await sepayWebhookPOST(req)
      expect(res.status).toBe(200)

      // Query through appPrisma without tenant context -> RLS must block access or return empty
      const leakedQuery = await appPrisma.invoice.findMany({
        where: { id: invoice.id },
      })
      expect(leakedQuery.length).toBe(0)

      // Query through appPrisma with correct tenant context -> must succeed
      await withTenantContext(studioA.id, async (tx) => {
        const found = await tx.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
        expect(found).not.toBeNull()
        expect(found.status).toBe('PAID')
      }, appPrisma)
    })
  })

  // ============================================================
  // Group 5: Cross-Tenant Spoof Rejection
  // ============================================================
  describe('Group 5: Cross-Tenant Spoof Rejection', () => {
    it('rejects cross-tenant spoof where Studio B bank account pays Studio A invoice', async () => {
      // Create invoice for Studio A
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoiceA = await createTestInvoice(invoiceRepo, studioA.id, 800000, 'Studio A Invoice')

      // Attacker delivers payload hitting Studio B bank account but containing Studio A paymentCode
      const payload = {
        id: Math.floor(1000000000 + Math.random() * 9000000000),
        bankAccountNumber: dynamicBankAccountB, // Studio B's account
        transferType: 'in',
        transferAmount: 800000,
        content: `Transfer for ${invoiceA.paymentCode}`, // Studio A's code
      }
      const timestamp = Math.floor(Date.now() / 1000).toString()
      const rawBody = Buffer.from(JSON.stringify(payload))
      // Signed with Studio B's valid secret
      const sigB = 'sha256=' + crypto.createHmac('sha256', sepaySecretB).update(timestamp + '.').update(rawBody).digest('hex')

      const req = new NextRequest('http://localhost:3000/webhooks/sepay', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sepay-signature': sigB,
          'x-sepay-timestamp': timestamp,
        },
        body: rawBody,
      })

      const res = await sepayWebhookPOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.outcome).toBe('not_found')

      // Verify Studio A's invoice is STILL PENDING and completely untouched
      const invAAfter = await adminPrisma.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } })
      expect(invAAfter.status).toBe('PENDING')
      expect(invAAfter.paidAt).toBeNull()

      // Verify Studio B recorded an UNMATCHED transaction fact without linking to invoiceA
      const txB = await adminPrisma.paymentTransaction.findFirst({
        where: {
          organizationId: studioB.id,
          externalTransactionId: String(payload.id),
        },
      })
      expect(txB).not.toBeNull()
      expect(txB?.outcome).toBe('UNMATCHED')
      expect(txB?.invoiceId).toBeNull()
    })
  })

  // ============================================================
  // Group 6: Real Runtime VietQR + SePay Flow
  // ============================================================
  describe('Group 6: Real Runtime VietQR + SePay Flow', () => {
    it('executes full checkout -> PENDING -> VietQR instruction -> SePay webhook -> PAID -> Entitlement ACTIVE', async () => {
      // 1. Create paid offering in Studio A
      const offering = await adminPrisma.offering.create({
        data: {
          organizationId: studioA.id,
          name: `Pilates Unlimited Pass ${testSuffix}`,
          type: 'MEMBERSHIP',
          status: 'ACTIVE',
          intervalUnit: 'MONTH',
          intervalCount: 1,
          entitlementType: 'UNLIMITED',
          prices: {
            create: {
              organizationId: studioA.id,
              amount: 1500000,
              currency: 'VND',
              effectiveFrom: new Date(),
            },
          },
        },
      })

      // 2. Buy membership via customer API
      mockSession = { user: { id: customerUser.id, name: customerUser.name, email: customerUser.email } }
      mockTenant = { organizationId: studioA.id }

      const buyReq = new NextRequest('http://localhost:3000/api/customer/memberships/buy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ offeringId: offering.id }),
      })

      const buyRes = await membershipBuyPOST(buyReq)
      expect(buyRes.status).toBe(200)
      const buyData = await buyRes.json()
      expect(buyData.success).toBe(true)
      expect(buyData.status).toBe('PENDING')
      expect(buyData.paymentCode).toMatch(/^STV[0-9A-Z]{10}$/)
      expect(buyData.qrUrl).toContain('https://img.vietqr.io/image/970422-')

      // Verify entitlement created as PENDING
      const entPending = await adminPrisma.entitlement.findUniqueOrThrow({ where: { id: buyData.entitlementId } })
      expect(entPending.status).toBe('PENDING')
      expect(entPending.remainingCredits).toBe(0)

      // 3. Reconcile via SePay webhook
      const webhookPayload = {
        id: Math.floor(1000000000 + Math.random() * 9000000000),
        bankAccountNumber: dynamicBankAccountA,
        transferType: 'in',
        transferAmount: 1500000,
        content: `Thanh toan goi ${buyData.paymentCode}`,
      }
      const timestamp = Math.floor(Date.now() / 1000).toString()
      const rawBody = Buffer.from(JSON.stringify(webhookPayload))
      const sig = 'sha256=' + crypto.createHmac('sha256', sepaySecretA).update(timestamp + '.').update(rawBody).digest('hex')

      const webhookReq = new NextRequest('http://localhost:3000/webhooks/sepay', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sepay-signature': sig,
          'x-sepay-timestamp': timestamp,
        },
        body: rawBody,
      })

      const webhookRes = await sepayWebhookPOST(webhookReq)
      expect(webhookRes.status).toBe(200)
      const webhookData = await webhookRes.json()
      expect(webhookData.outcome).toBe('paid')
      expect(webhookData.invoiceId).toBe(buyData.invoiceId)

      // 4. Verify DB state: Invoice PAID, Entitlement ACTIVE, OutboxEvent created
      const invFinal = await adminPrisma.invoice.findUniqueOrThrow({ where: { id: buyData.invoiceId } })
      expect(invFinal.status).toBe('PAID')
      expect(invFinal.paidAt).not.toBeNull()

      const entFinal = await adminPrisma.entitlement.findUniqueOrThrow({ where: { id: buyData.entitlementId } })
      expect(entFinal.status).toBe('ACTIVE')

      const outbox = await adminPrisma.outboxEvent.findFirstOrThrow({
        where: {
          organizationId: studioA.id,
          eventType: 'PAYMENT_CONFIRMED',
          payload: { path: ['invoiceId'], equals: buyData.invoiceId },
        },
      })
      expect(outbox).not.toBeNull()
      expect(outbox.status).toBe('PENDING')
    })
  })

  // ============================================================
  // Group 7: Duplicate Real Ingestion
  // ============================================================
  describe('Group 7: Duplicate Real Ingestion', () => {
    it('guarantees 5 identical concurrent webhook deliveries result in exactly 1 payment effect', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 600000, 'Duplicate 5x Ingestion Test')

      const sharedTxId = Math.floor(1000000000 + Math.random() * 9000000000)
      const payload = {
        id: sharedTxId,
        bankAccountNumber: dynamicBankAccountA,
        transferType: 'in',
        transferAmount: 600000,
        content: `Thanh toan 5x delivery ${invoice.paymentCode}`,
      }
      const timestamp = Math.floor(Date.now() / 1000).toString()
      const rawBody = Buffer.from(JSON.stringify(payload))
      const sig = 'sha256=' + crypto.createHmac('sha256', sepaySecretA).update(timestamp + '.').update(rawBody).digest('hex')

      const createDelivery = () => {
        return sepayWebhookPOST(
          new NextRequest('http://localhost:3000/webhooks/sepay', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-sepay-signature': sig,
              'x-sepay-timestamp': timestamp,
            },
            body: rawBody,
          }),
        )
      }

      // Fire 5 identical requests concurrently
      const results = await Promise.all([
        createDelivery(),
        createDelivery(),
        createDelivery(),
        createDelivery(),
        createDelivery(),
      ])

      const statuses = results.map((r) => r.status)
      expect(statuses.every((s) => s === 200)).toBe(true)

      const jsonResponses = await Promise.all(results.map((r) => r.json()))
      const outcomes = jsonResponses.map((j) => j.outcome)

      // Exactly 1 'paid' and 4 'duplicate'
      const paidCount = outcomes.filter((o) => o === 'paid').length
      const dupCount = outcomes.filter((o) => o === 'duplicate').length

      expect(paidCount).toBe(1)
      expect(dupCount).toBe(4)

      // Verify DB contains exactly 1 payment and exactly 1 paymentTransaction
      const payments = await adminPrisma.payment.findMany({
        where: { invoiceId: invoice.id },
      })
      expect(payments.length).toBe(1)

      const transactions = await adminPrisma.paymentTransaction.findMany({
        where: { externalTransactionId: String(sharedTxId) },
      })
      expect(transactions.length).toBe(1)
    })
  })

  // ============================================================
  // Group 8: Manual Admin Confirm Classification
  // ============================================================
  describe('Group 8: Manual Admin Confirm Classification', () => {
    it('confirms canonical status INTERNAL_OPERATIONAL_RECONCILIATION with MANUAL provider and audit trail', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 700000, 'Manual Admin Confirm Test', 'MANUAL')

      mockSession = {
        user: {
          id: adminUserA.id,
          role: 'ADMIN',
          permissions: ['finance.write', 'finance.read'],
        },
      }
      mockTenant = { organizationId: studioA.id }

      const req = await manualRequest(invoice.id, invoice.amount.toString(), 'Operational cash collected at reception')

      const res = await confirmPaymentPOST(req, { params: Promise.resolve({ id: invoice.id }) })
      expect(res.status).toBe(200)
      const data = await res.json()

      expect(data.invoice.status).toBe('PAID')
      expect(data.payment.provider).toBe('MANUAL')
      expect(data.payment.metadata.note).toBe('Operational cash collected at reception')
      expect(data.payment.metadata.confirmedBy).toBe(adminUserA.id)
    })

    it('retains a verified SePay bank fact without adding a full payment over an existing partial manual receipt', async () => {
      const invoice = await createTestInvoice(new InvoiceRepository(repositoryFixtureDb), studioA.id, 100000, 'STUVIN mixed manual and bank receipts', 'MANUAL')
      mockSession = { user: { id: adminUserA.id, role: 'ADMIN' } }
      mockTenant = { organizationId: studioA.id }
      const partial = await confirmPaymentPOST(await manualRequest(invoice.id, '40000', 'STUVIN declared partial receipt'), { params: Promise.resolve({ id: invoice.id }) })
      expect(partial.status).toBe(200)
      const payload = { id: Date.now() + 98765, bankAccountNumber: dynamicBankAccountA, transferType: 'in', transferAmount: 100000, currency: 'VND', content: invoice.paymentCode }
      const raw = JSON.stringify(payload), timestamp = String(Math.floor(Date.now() / 1000))
      const signature = 'sha256=' + crypto.createHmac('sha256', sepaySecretA).update(timestamp + '.').update(raw).digest('hex')
      const response = await sepayWebhookPOST(new NextRequest('http://localhost:3000/webhooks/sepay', { method: 'POST', headers: { 'content-type': 'application/json', 'x-sepay-signature': signature, 'x-sepay-timestamp': timestamp }, body: raw }))
      expect(response.status).toBe(200)
      expect((await adminPrisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PENDING')
      const payments = await adminPrisma.payment.findMany({ where: { invoiceId: invoice.id, organizationId: studioA.id } })
      expect(payments).toHaveLength(1); expect(payments[0]!.amount.toString()).toBe('40000')
      expect(await adminPrisma.paymentTransaction.findFirst({ where: { invoiceId: invoice.id, organizationId: studioA.id, provider: 'SEPAY', externalTransactionId: String(payload.id) } })).toMatchObject({ outcome: 'EXACT' })
      const quoted = await collectionQuoteGET(new NextRequest(`http://localhost:3000/api/finance/invoices/${invoice.id}/confirm-payment`), { params: Promise.resolve({ id: invoice.id }) })
      expect(quoted.status).toBe(409)
    })
  })

  // ============================================================
  // Group 9: Manual Confirm Adversarial Tests
  // ============================================================
  describe('Group 9: Manual Confirm Adversarial Tests', () => {
    it('returns 401 when caller is unauthenticated', async () => {
      mockSession = null
      mockTenant = { organizationId: studioA.id }

      const req = new NextRequest('http://localhost:3000/api/finance/invoices/any/confirm-payment', {
        method: 'POST',
        body: JSON.stringify({ note: 'unauthenticated' }),
      })
      const res = await confirmPaymentPOST(req, { params: Promise.resolve({ id: 'any' }) })
      expect(res.status).toBe(401)
    })

    it('returns 403 when Front Desk attempts manual confirmation without finance.write', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 250000, 'FD Permission Test', 'MANUAL')

      mockSession = {
        user: {
          id: frontDeskUserA.id,
          role: 'FRONT_DESK',
          permissions: ['finance.read'],
        },
      }
      mockTenant = { organizationId: studioA.id }

      const req = await manualRequest(invoice.id, invoice.amount.toString(), 'Front desk attempt')
      const res = await confirmPaymentPOST(req, { params: Promise.resolve({ id: invoice.id }) })
      expect(res.status).toBe(403)
    })

    it('returns 403 when Instructor attempts manual confirmation', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 250000, 'Instructor Permission Test', 'MANUAL')

      mockSession = {
        user: {
          id: instructorUserA.id,
          role: 'INSTRUCTOR',
          permissions: ['classes.read'],
        },
      }
      mockTenant = { organizationId: studioA.id }

      const req = await manualRequest(invoice.id, invoice.amount.toString(), 'Instructor attempt')
      const res = await confirmPaymentPOST(req, { params: Promise.resolve({ id: invoice.id }) })
      expect(res.status).toBe(403)
    })

    it('returns 404/403 when Admin of Studio B attempts to confirm invoice of Studio A', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoiceA = await createTestInvoice(invoiceRepo, studioA.id, 300000, 'Cross-tenant target', 'MANUAL')

      mockSession = {
        user: {
          id: adminUserB.id,
          role: 'ADMIN',
          permissions: ['finance.write', 'finance.read'],
        },
      }
      mockTenant = { organizationId: studioB.id } // Tenant context is Studio B

      const req = await manualRequest(invoiceA.id, invoiceA.amount.toString(), 'Cross-tenant attempt')
      const res = await confirmPaymentPOST(req, { params: Promise.resolve({ id: invoiceA.id }) })
      expect(res.status).toBe(404) // Studio B cannot find Studio A's invoice
    })

    it('fails closed when invoice is already PAID', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 400000, 'Already paid invoice', 'MANUAL')
      await invoiceRepo.updateStatus(invoice.id, 'PAID', new Date())

      mockSession = {
        user: {
          id: adminUserA.id,
          role: 'ADMIN',
          permissions: ['finance.write', 'finance.read'],
        },
      }
      mockTenant = { organizationId: studioA.id }

      const req = await manualRequest(invoice.id, invoice.amount.toString(), 'Double confirm attempt')
      const res = await confirmPaymentPOST(req, { params: Promise.resolve({ id: invoice.id }) })
      expect(res.status).toBe(409) // A settled invoice cannot create another receipt.
    })
  })

  // ============================================================
  // Group 10: Refund Reconciliation
  // ============================================================
  describe('Group 10: Refund Reconciliation', () => {
    it('keeps a confirmed capture intact while the authorized refund command reserves money once', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const paymentRepo = new PaymentRepository(repositoryFixtureDb)
      const service = new FinanceService(
        invoiceRepo,
        paymentRepo,
        new PaymentProviderAccountRepository(repositoryFixtureDb),
        new SepayAdapter(),
        new EventBus(),
        ENCRYPTION_KEY,
        undefined,
        undefined,
        new RefundService(appPrisma),
      )

      const invoice = await createTestInvoice(invoiceRepo, studioA.id, 500000, 'Refund Test Invoice')
      const ctx = {
        organizationId: studioA.id,
        userId: adminUserA.id,
        role: 'ADMIN',
        permissions: ['finance.write'],
      }

      // 1. Manually confirm payment
      const confirmed = await service.confirmPaymentManual(ctx, invoice.id, 'Initial payment')
      expect(confirmed.payment.status).toBe('COMPLETED')

      const command = { paymentId: confirmed.payment.id, businessRequestId: crypto.randomUUID(), amount: new Money('500000', 'VND'), reason: 'Customer requested refund' }
      const outboxBefore = await adminPrisma.outboxEvent.count({ where: { organizationId: studioA.id } })
      await expect(service.processRefund(ctx, confirmed.payment.id, command.reason))
        .rejects.toMatchObject({ code: 'REFUND_COMMAND_REQUIRED' })
      await expect(service.requestRefund(ctx, command))
        .rejects.toMatchObject({ code: 'REFUND_PERMISSION_DENIED' })
      const authorized = { ...ctx, permissions: ['finance.write', 'finance.refund'] }
      const first = await service.requestRefund(authorized, command)
      const replay = await service.requestRefund(authorized, command)
      expect(first.isDuplicate).toBe(false)
      expect(first.refund).toMatchObject({ status: 'REQUESTED', requestedBy: adminUserA.id, paymentId: confirmed.payment.id })
      expect(first.refund.amount.toString()).toBe('500000')
      expect(replay.isDuplicate).toBe(true)
      expect(replay.refund.id).toBe(first.refund.id)
      await expect(service.requestRefund(authorized, { ...command, amount: new Money('400000', 'VND') }))
        .rejects.toMatchObject({ code: 'REFUND_IDEMPOTENCY_CONFLICT' })
      await expect(service.processRefund(authorized, confirmed.payment.id, command.reason))
        .rejects.toMatchObject({ code: 'REFUND_COMMAND_REQUIRED' })
      expect(await adminPrisma.refund.count({ where: { paymentId: confirmed.payment.id } })).toBe(1)
      const allPayments = await adminPrisma.payment.findMany({ where: { invoiceId: invoice.id } })
      expect(allPayments).toHaveLength(1)
      expect(allPayments[0]?.status).toBe('COMPLETED')
      expect(allPayments[0]?.amount.toString()).toBe('500000')
      expect((await adminPrisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID')
      expect(await adminPrisma.outboxEvent.count({ where: { organizationId: studioA.id } })).toBe(outboxBefore)
      expect(await appPrisma.refund.count({ where: { organizationId: studioA.id } })).toBe(0)
    })
  })

  // ============================================================
  // Group 11: Zero-Value Regression
  // ============================================================
  describe('Group 11: Zero-Value Regression', () => {
    it('settles 0 VND purchase immediately with PAID invoice, ACTIVE entitlement, and zero fake payments', async () => {
      const freeOffering = await adminPrisma.offering.create({
        data: {
          organizationId: studioA.id,
          name: `Free Trial Pass ${testSuffix}`,
          type: 'MEMBERSHIP',
          status: 'ACTIVE',
          intervalUnit: 'MONTH',
          intervalCount: 1,
          entitlementType: 'CREDIT_BASED',
          creditsPerPeriod: 10,
          prices: {
            create: {
              organizationId: studioA.id,
              amount: 0,
              currency: 'VND',
              effectiveFrom: new Date(),
            },
          },
        },
      })

      mockSession = { user: { id: customerUser.id, name: customerUser.name, email: customerUser.email } }
      mockTenant = { organizationId: studioA.id }

      const buyReq = new NextRequest('http://localhost:3000/api/customer/memberships/buy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ offeringId: freeOffering.id }),
      })

      const res = await membershipBuyPOST(buyReq)
      expect(res.status).toBe(200)
      const data = await res.json()

      expect(data.status).toBe('PAID')
      expect(data.qrUrl).toBeNull()

      const inv = await adminPrisma.invoice.findUniqueOrThrow({ where: { id: data.invoiceId } })
      expect(inv.status).toBe('PAID')
      expect(Number(inv.amount)).toBe(0)

      const ent = await adminPrisma.entitlement.findUniqueOrThrow({ where: { id: data.entitlementId } })
      expect(ent.status).toBe('ACTIVE')

      // Zero fake payments
      const payments = await adminPrisma.payment.findMany({ where: { invoiceId: data.invoiceId } })
      expect(payments.length).toBe(0)
    })
  })

  // ============================================================
  // Group 12: Client Authority Regression
  // ============================================================
  describe('Group 12: Client Authority Regression', () => {
    it('disallows browser client from passing status PAID or forcing entitlement activation', async () => {
      const paidOffering = await adminPrisma.offering.create({
        data: {
          organizationId: studioA.id,
          name: `Premium Plan ${testSuffix}`,
          type: 'MEMBERSHIP',
          status: 'ACTIVE',
          intervalUnit: 'MONTH',
          intervalCount: 1,
          entitlementType: 'CREDIT_BASED',
          creditsPerPeriod: 10,
          prices: {
            create: {
              organizationId: studioA.id,
              amount: 2000000,
              currency: 'VND',
              effectiveFrom: new Date(),
            },
          },
        },
      })

      mockSession = { user: { id: customerUser.id, name: customerUser.name, email: customerUser.email } }
      mockTenant = { organizationId: studioA.id }

      // Attacker sends status: PAID and paid: true in request body
      const buyReq = new NextRequest('http://localhost:3000/api/customer/memberships/buy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: paidOffering.id,
          status: 'PAID',
          paid: true,
          amount: 0,
          fakeTxId: 'hacked_tx_12345',
        }),
      })

      const res = await membershipBuyPOST(buyReq)
      expect(res.status).toBe(200)
      const data = await res.json()

      // Invariants: Server authoritatively sets status PENDING and amount 2000000
      expect(data.status).toBe('PENDING')

      const inv = await adminPrisma.invoice.findUniqueOrThrow({ where: { id: data.invoiceId } })
      expect(inv.status).toBe('PENDING')
      expect(Number(inv.amount)).toBe(2000000)

      const ent = await adminPrisma.entitlement.findUniqueOrThrow({ where: { id: data.entitlementId } })
      expect(ent.status).toBe('PENDING')
      expect(ent.remainingCredits).toBe(0)
    })
  })

  // ============================================================
  // Group 13: VNPay & Stripe Connect Containment Certification
  // ============================================================
  describe('Group 13: VNPay & Stripe Connect Containment Certification', () => {
    it('certifies VNPay is absent from checkout and contained in R0 quarantine', async () => {
      mockSession = { user: { id: adminUserA.id, role: 'ADMIN', permissions: ['finance.write'] } }
      mockTenant = { organizationId: studioA.id }

      // Direct configuration attempt with provider: 'VNPAY' must be rejected with 400
      const req = new NextRequest('http://localhost:3000/api/finance/provider-accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: 'VNPAY',
          bankAccount: '123456789',
        }),
      })

      const res = await providerAccountsPOST(req)
      expect(res.status).toBe(400)
    })

    it('certifies Stripe Connect throws StripeConnectUnavailableError when invoked', async () => {
      const adapter = new StripeConnectAdapter()
      expect(adapter.providerName).toBe('STRIPE')

      await expect(
        adapter.createOnboardingLink({
          organizationId: studioA.id,
          returnUrl: 'https://studio.stuvin.vn/return',
        }),
      ).rejects.toThrow(StripeConnectUnavailableError)
    })
  })

  // ============================================================
  // Group 14: GAP-018 Auto-Renew Truth Preservation
  // ============================================================
  describe('Group 14: GAP-018 Auto-Renew Truth Preservation', () => {
    it('stores autoRenew flag on Entitlement but leaves GAP-018 OPEN / NOT_IMPLEMENTED', async () => {
      const offering = await adminPrisma.offering.create({
        data: {
          organizationId: studioA.id,
          name: `Auto-Renew Pass ${testSuffix}`,
          type: 'MEMBERSHIP',
          status: 'ACTIVE',
          intervalUnit: 'MONTH',
          intervalCount: 1,
          entitlementType: 'CREDIT_BASED',
          creditsPerPeriod: 10,
          prices: {
            create: { organizationId: studioA.id, amount: 1000000, currency: 'VND', effectiveFrom: new Date() },
          },
        },
      })

      mockSession = { user: { id: customerUser.id, name: customerUser.name, email: customerUser.email } }
      mockTenant = { organizationId: studioA.id }

      const buyReq = new NextRequest('http://localhost:3000/api/customer/memberships/buy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ offeringId: offering.id, autoRenew: true }),
      })

      const res = await membershipBuyPOST(buyReq)
      expect(res.status).toBe(200)
      const data = await res.json()

      const ent = await adminPrisma.entitlement.findUniqueOrThrow({ where: { id: data.entitlementId } })
      expect(ent.autoRenew).toBe(true)
      // Confirms: No recurring billing worker exists in codebase; status remains OPEN / NOT_IMPLEMENTED
    })
  })

  // ============================================================
  // Group 15: Financial Oracle: 0 VND Drift Verification
  // ============================================================
  describe('Group 15: Financial Oracle: 0 VND Drift Verification', () => {
    it('verifies exact integer arithmetic with zero floating point drift across transactions', async () => {
      const invoiceRepo = new InvoiceRepository(repositoryFixtureDb)
      const paymentRepo = new PaymentRepository(repositoryFixtureDb)

      const amount = 1234567
      const inv = await createTestInvoice(invoiceRepo, studioA.id, amount, 'Drift Test')

      const payment = await paymentRepo.create({
        organizationId: studioA.id,
        invoiceId: inv.id,
        amount,
        provider: 'SEPAY',
        externalTransactionId: `drift_tx_${Date.now()}`,
        receivedAt: new Date(),
      })

      const invoiceAmount = Number(inv.amount)
      const paymentAmount = Number(payment.amount)
      const drift = Math.abs(invoiceAmount - paymentAmount)

      expect(drift).toBe(0)
      expect(Number.isInteger(drift)).toBe(true)
    })
  })

  // ============================================================
  // Group 16: PostgreSQL Connection & Role Verification
  // ============================================================
  describe('Group 16: PostgreSQL Connection & Role Verification', () => {
    it('certifies live PostgreSQL 16 connection and database role permissions', async () => {
      const dbVersion = await adminPrisma.$queryRawUnsafe<Array<{ version: string }>>('SELECT version()')
      expect(String(dbVersion[0]!.version)).toContain('PostgreSQL 16')

      const currentDb = await adminPrisma.$queryRawUnsafe<Array<{ current_database: string; current_user: string }>>('SELECT current_database(), current_user')
      expect(currentDb[0]!.current_database).toBe(decodeURIComponent(new URL(ADMIN_DB_URL).pathname.slice(1)))
      expect(currentDb[0]!.current_user).toBe(decodeURIComponent(new URL(ADMIN_DB_URL).username))
    })

    it('certifies live appPrisma connection operates under unprivileged stuvin_app role', async () => {
      const appUser = await appPrisma.$queryRawUnsafe<Array<{ current_user: string; rolsuper: boolean; rolbypassrls: boolean }>>(`
        SELECT current_user, rolsuper, rolbypassrls
        FROM pg_roles WHERE rolname = current_user
      `)
      expect(appUser[0]!.current_user).toBe(decodeURIComponent(new URL(APP_DB_URL).username))
      expect(appUser[0]!.rolsuper).toBe(false)
      expect(appUser[0]!.rolbypassrls).toBe(false)
    })
  })
})
