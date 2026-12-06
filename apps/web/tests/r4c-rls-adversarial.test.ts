/**
 * apps/web/tests/r4c-rls-adversarial.test.ts
 *
 * STUVIN PAYMENT GATE R4C: DIRECT DATABASE RLS ADVERSARIAL TEST SUITE
 *
 * Proves PostgreSQL kernel-level Row Level Security enforcement
 * using the unprivileged runtime application database role: `stuvin_app`
 * (rolsuper = false, rolbypassrls = false).
 *
 * Tests enforce isolation independently of:
 * - requireTenant()
 * - route authorization
 * - service query filters
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@stuvin/db'

const APP_DB_URL =
  process.env.APP_DATABASE_URL ||
  'postgresql://stuvin_app:stuvin_app_local_pwd@127.0.0.1:5434/stuvin_dev'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('Gate R4C: Direct Database RLS Adversarial Suite (Runtime Role stuvin_app)', () => {
  let appClient: PrismaClient
  let adminClient: PrismaClient

  const timestamp = Date.now()
  const ORG_A = `org_r4c_rls_a_${timestamp}`
  const ORG_B = `org_r4c_rls_b_${timestamp}`

  let studioBOfferingId: string
  let studioBCustomerProfileId: string
  let studioBSubId: string
  let studioBInvoiceId: string
  let studioBPaymentId: string
  let studioBRefundId: string
  let studioBEntitlementId: string
  let studioBLedgerEntryId: string
  let studioBMerchantConfigId: string

  beforeAll(async () => {
    appClient = new PrismaClient({
      datasources: { db: { url: APP_DB_URL } },
    })
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    await appClient.$connect()
    await adminClient.$connect()

    // 1. Seed Studio A and Studio B organizations via DDL/migration client
    await adminClient.organization.createMany({
      data: [
        { id: ORG_A, name: 'Studio A (Tenant A)', slug: `studio-a-${timestamp}` },
        { id: ORG_B, name: 'Studio B (Tenant B)', slug: `studio-b-${timestamp}` },
      ],
    })

    // Seed Studio B customer profile
    const custB = await adminClient.customerProfile.create({
      data: {
        id: `cust_b_${timestamp}`,
        organizationId: ORG_B,
        fullName: 'Studio B Member',
        email: `member_b_${timestamp}@example.com`,
      },
    })
    studioBCustomerProfileId = custB.id

    // Seed Studio B offering
    const offB = await adminClient.offering.create({
      data: {
        id: `off_b_${timestamp}`,
        organizationId: ORG_B,
        name: 'Studio B Premium Plan',
        type: 'MEMBERSHIP',
        prices: {
          create: {
            organizationId: ORG_B,
            currency: 'VND',
            amount: 1000000,
            effectiveFrom: new Date('2026-01-01T00:00:00Z'),
          },
        },
      },
    })
    studioBOfferingId = offB.id

    // Seed Studio B subscription
    const subB = await adminClient.memberSubscription.create({
      data: {
        id: `msub_b_${timestamp}`,
        organizationId: ORG_B,
        customerProfileId: studioBCustomerProfileId,
        offeringId: studioBOfferingId,
        status: 'ACTIVE',
        currentPeriodStart: new Date('2026-09-01T00:00:00Z'),
        currentPeriodEnd: new Date('2026-10-01T00:00:00Z'),
      },
    })
    studioBSubId = subB.id

    // Seed Studio B invoice
    const invB = await adminClient.invoice.create({
      data: {
        id: `inv_b_${timestamp}`,
        organizationId: ORG_B,
        customerProfileId: studioBCustomerProfileId,
        sourceType: 'MEMBER_SUBSCRIPTION',
        sourceId: studioBSubId,
        sourceKey: `inv_key_b_${timestamp}`,
        amount: 1000000,
        currency: 'VND',
        description: 'Studio B Membership Fee',
        pricingSourceType: 'OFFERING',
        pricingSourceId: studioBOfferingId,
        status: 'PAID',
        paymentCode: `STVB${timestamp.toString().slice(-6)}`,
        dueAt: new Date(),
      },
    })
    studioBInvoiceId = invB.id

    // Seed Studio B payment
    const payB = await adminClient.payment.create({
      data: {
        id: `pay_b_${timestamp}`,
        organizationId: ORG_B,
        invoiceId: studioBInvoiceId,
        amount: 1000000,
        provider: 'MANUAL',
        externalTransactionId: `ext_pay_b_${timestamp}`,
        status: 'COMPLETED',
        receivedAt: new Date(),
      },
    })
    studioBPaymentId = payB.id

    // Seed Studio B refund
    const refB = await adminClient.refund.create({
      data: {
        id: `ref_b_${timestamp}`,
        organizationId: ORG_B,
        paymentId: studioBPaymentId,
        amount: 200000,
        currency: 'VND',
        status: 'SUCCEEDED',
        provider: 'MANUAL',
        idempotencyKey: `idemp_ref_b_${timestamp}`,
      },
    })
    studioBRefundId = refB.id

    // Seed Studio B entitlement
    const entB = await adminClient.entitlement.create({
      data: {
        id: `ent_b_${timestamp}`,
        organizationId: ORG_B,
        customerId: studioBCustomerProfileId,
        offeringId: studioBOfferingId,
        status: 'ACTIVE',
        initialCredits: 10,
        remainingCredits: 10,
      },
    })
    studioBEntitlementId = entB.id

    // Seed Studio B credit ledger entry
    const ledB = await adminClient.creditLedgerEntry.create({
      data: {
        id: `led_b_${timestamp}`,
        organizationId: ORG_B,
        customerId: studioBCustomerProfileId,
        entitlementId: studioBEntitlementId,
        type: 'CREDIT_GRANTED',
        amount: 10,
        balanceAfter: 10,
        sourceType: 'INVOICE',
        sourceId: studioBInvoiceId,
        idempotencyKey: `idemp_led_b_${timestamp}`,
      },
    })
    studioBLedgerEntryId = ledB.id

    // Seed Studio B merchant provider account
    const mchB = await adminClient.paymentProviderAccount.create({
      data: {
        id: `mch_b_${timestamp}`,
        organizationId: ORG_B,
        provider: 'SEPAY',
        bankAccount: `ACCT_B_${timestamp}`,
        bankCode: 'MB',
      },
    })
    studioBMerchantConfigId = mchB.id
  })

  afterAll(async () => {
    // Cleanup fixtures using superuser/migration client
    await adminClient.paymentProviderAccount.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.creditLedgerEntry.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.entitlement.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.refund.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.payment.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.invoice.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.memberSubscription.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.offering.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.customerProfile.deleteMany({ where: { organizationId: { in: [ORG_A, ORG_B] } } }).catch(() => {})
    await adminClient.organization.deleteMany({ where: { id: { in: [ORG_A, ORG_B] } } }).catch(() => {})

    await appClient.$disconnect()
    await adminClient.$disconnect()
  })

  // ============================================================
  // 1. RUNTIME DB ROLE PROPERTIES
  // ============================================================
  it('verifies runtime application DB role (stuvin_app) is NOSUPERUSER and NOBYPASSRLS', async () => {
    const roles: Array<{
      rolname: string
      rolsuper: boolean
      rolbypassrls: boolean
    }> = await adminClient.$queryRaw`
      SELECT rolname, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = 'stuvin_app'
    `

    expect(roles).toHaveLength(1)
    expect(roles[0]?.rolname).toBe('stuvin_app')
    expect(roles[0]?.rolsuper).toBe(false)
    expect(roles[0]?.rolbypassrls).toBe(false)
  })

  // ============================================================
  // 2. UNSET CONTEXT (DEFAULT-DENY)
  // ============================================================
  it('proves that querying with NO tenant context fails closed (0 rows returned)', async () => {
    // When no tenant context is set, current_setting('app.current_organization_id', true) is NULL
    // All tenant-scoped financial records must return 0 rows
    const subCount = await appClient.memberSubscription.count({ where: { id: studioBSubId } })
    const invCount = await appClient.invoice.count({ where: { id: studioBInvoiceId } })
    const payCount = await appClient.payment.count({ where: { id: studioBPaymentId } })
    const refCount = await appClient.refund.count({ where: { id: studioBRefundId } })
    const ledCount = await appClient.creditLedgerEntry.count({ where: { id: studioBLedgerEntryId } })
    const mchCount = await appClient.paymentProviderAccount.count({ where: { id: studioBMerchantConfigId } })

    expect(subCount).toBe(0)
    expect(invCount).toBe(0)
    expect(payCount).toBe(0)
    expect(refCount).toBe(0)
    expect(ledCount).toBe(0)
    expect(mchCount).toBe(0)
  })

  // ============================================================
  // 3. STUDIO A CONTEXT READING STUDIO B RECORDS (ADVERSARIAL ATTACK)
  // ============================================================
  it('proves Studio A tenant context cannot read ANY Studio B financial entities (0 rows)', async () => {
    await appClient.$transaction(async (tx) => {
      // Set transaction-local session variable to Studio A
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${ORG_A}, true)`

      // Attempt to query known Studio B entities directly by primary key
      const sub = await tx.memberSubscription.findUnique({ where: { id: studioBSubId } })
      const inv = await tx.invoice.findUnique({ where: { id: studioBInvoiceId } })
      const pay = await tx.payment.findUnique({ where: { id: studioBPaymentId } })
      const ref = await tx.refund.findUnique({ where: { id: studioBRefundId } })
      const led = await tx.creditLedgerEntry.findUnique({ where: { id: studioBLedgerEntryId } })
      const mch = await tx.paymentProviderAccount.findUnique({ where: { id: studioBMerchantConfigId } })

      // Kernel-level RLS strictly hides Studio B rows
      expect(sub).toBeNull()
      expect(inv).toBeNull()
      expect(pay).toBeNull()
      expect(ref).toBeNull()
      expect(led).toBeNull()
      expect(mch).toBeNull()
    })
  })

  // ============================================================
  // 4. FORGED INSERT/MUTATION ATTACK
  // ============================================================
  it('proves Studio A tenant context CANNOT insert records with Studio B organizationId (WITH CHECK violation)', async () => {
    await appClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${ORG_A}, true)`

      // Attacker attempts to forge Studio B organizationId into a new invoice
      await expect(
        tx.invoice.create({
          data: {
            id: `inv_forged_${timestamp}`,
            organizationId: ORG_B, // FORGED TARGET
            customerProfileId: studioBCustomerProfileId,
            sourceType: 'MEMBER_SUBSCRIPTION',
            sourceId: studioBSubId,
            sourceKey: `inv_forged_key_${timestamp}`,
            amount: 500000,
            currency: 'VND',
            description: 'Forged Cross-Tenant Invoice',
            pricingSourceType: 'OFFERING',
            pricingSourceId: studioBOfferingId,
            status: 'PENDING',
            paymentCode: `STVF${timestamp.toString().slice(-6)}`,
            dueAt: new Date(),
          },
        })
      ).rejects.toThrow()
    })
  })

  it('proves Studio A tenant context CANNOT mutate Studio B records (0 rows updated)', async () => {
    await appClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${ORG_A}, true)`

      // Attacker attempts to cancel Studio B subscription
      const updateResult = await tx.memberSubscription.updateMany({
        where: { id: studioBSubId },
        data: { status: 'CANCELED' },
      })

      expect(updateResult.count).toBe(0)
    })

    // Verify via admin client that Studio B subscription was NOT modified
    const originalSub = await adminClient.memberSubscription.findUnique({
      where: { id: studioBSubId },
    })
    expect(originalSub?.status).toBe('ACTIVE')
  })
})
