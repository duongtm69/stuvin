import { randomUUID } from 'node:crypto'
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { PrismaClient, createTenantDb } from '@stuvin/db'
import { CreditService } from '../src/service'

const isolated = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()
const prisma = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL ?? process.env.DATABASE_URL ?? '' })

const suffix = randomUUID().replaceAll('-', '')
const MOCK_ORG_ID = `credit_service_org_${suffix}`
const MOCK_CUSTOMER_ID = `credit_service_customer_${suffix}`
const db = createTenantDb(MOCK_ORG_ID)

describe.skipIf(!isolated)('CreditService through actual tenant PostgreSQL transactions', () => {
  const service = new CreditService(db)

  async function cleanup() {
    await prisma.creditLedgerEntry.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.entitlement.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.offering.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
  }
  beforeAll(async () => {
    await prisma.organization.create({ data: { id: MOCK_ORG_ID, slug: MOCK_ORG_ID, name: 'STUVIN Credit Verification' } })
    await prisma.customerProfile.create({ data: { id: MOCK_CUSTOMER_ID, organizationId: MOCK_ORG_ID, fullName: 'STUVIN Credit Customer' } })
  })
  beforeEach(cleanup)
  afterAll(async () => {
    await cleanup()
    await prisma.customerProfile.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.organization.deleteMany({ where: { id: MOCK_ORG_ID } })
    await prisma.$disconnect()
  })

  async function createEntitlement(initialCredits: number, remainingCredits: number, validUntil: Date | null = null, validFrom: Date | null = null) {
    const offering = await prisma.offering.create({
      data: {
        organizationId: MOCK_ORG_ID,
        name: `Test Offering ${Math.random()}`,
        status: 'ACTIVE',
        type: 'CREDIT_PACK',
      }
    })

    return prisma.entitlement.create({
      data: {
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        status: 'ACTIVE',
        initialCredits,
        remainingCredits,
        validFrom,
        validUntil,
        version: 1
      }
    })
  }

  describe('consumeCredits', () => {
    it('consumes credits exactly available across multiple entitlements (FIFO)', async () => {
      const e1 = await createEntitlement(10, 5, new Date(Date.now() + 100000))
      const e2 = await createEntitlement(20, 20, null)
      
      const result = await service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 10, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_1',
        idempotencyKey: 'test_consume_1'
      })

      expect(result.success).toBe(true)
      expect(result.totalConsumed).toBe(10)
      expect(result.details).toHaveLength(2)
      expect(result.details?.find(d => d.entitlementId === e1.id)?.amountConsumed).toBe(5)
      expect(result.details?.find(d => d.entitlementId === e2.id)?.amountConsumed).toBe(5)

      const updatedE1 = await prisma.entitlement.findUnique({ where: { id: e1.id } })
      expect(updatedE1?.remainingCredits).toBe(0)

      const updatedE2 = await prisma.entitlement.findUnique({ where: { id: e2.id } })
      expect(updatedE2?.remainingCredits).toBe(15)

      const entries = await prisma.creditLedgerEntry.findMany({ where: { organizationId: MOCK_ORG_ID, idempotencyKey: { startsWith: 'test_consume_1' } } })
      expect(entries).toHaveLength(2)
      expect(entries.find(e => e.entitlementId === e1.id)?.amount).toBe(-5)
    })

    it('throws INSUFFICIENT_CREDITS if not enough credits', async () => {
      await createEntitlement(10, 5)

      await expect(service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 10, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_2',
        idempotencyKey: 'idem_consume_2'
      })).rejects.toThrow('INSUFFICIENT_CREDITS')
    })

    it('returns idempotent success if idempotency key exists', async () => {
      const e1 = await createEntitlement(10, 10)
      
      const r1 = await service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 5, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_3',
        idempotencyKey: 'idem_consume_3'
      })
      expect(r1.success).toBe(true)

      const r2 = await service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 5, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_3',
        idempotencyKey: 'idem_consume_3'
      })
      expect(r2.success).toBe(true)
      expect(r2.message).toMatch(/idempotent/)
      
      const updatedE1 = await prisma.entitlement.findUnique({ where: { id: e1.id } })
      expect(updatedE1?.remainingCredits).toBe(5)
    })

    it('throws IDEMPOTENCY_CONFLICT if idempotency key exists but payload hash differs', async () => {
      await createEntitlement(10, 10)
      
      await service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 5, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_4',
        idempotencyKey: 'idem_consume_4',
        payload: { a: 1 }
      })

      await expect(service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 5, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_4',
        idempotencyKey: 'idem_consume_4',
        payload: { a: 2 }
      })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    })
  })

  describe('reverseCredits', () => {
    it('successfully reverses previously consumed credits', async () => {
      const e1 = await createEntitlement(10, 10)
      
      await service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 6, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_4',
        idempotencyKey: 'idem_consume_4'
      })

      const updatedE1 = await prisma.entitlement.findUnique({ where: { id: e1.id } })
      expect(updatedE1?.remainingCredits).toBe(4)

      const revResult = await service.reverseCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 'idem_consume_4', 'idem_rev_4', 'CANCELLATION')
      
      expect(revResult.success).toBe(true)
      expect(revResult.totalReversed).toBe(6)

      const finalE1 = await prisma.entitlement.findUnique({ where: { id: e1.id } })
      expect(finalE1?.remainingCredits).toBe(10)
      expect(finalE1?.version).toBe(updatedE1!.version + 1)
      
      const entries = await prisma.creditLedgerEntry.findMany({ where: { type: 'CREDIT_RESTORED', organizationId: MOCK_ORG_ID } })
      expect(entries).toHaveLength(1)
      expect(entries[0]!.amount).toBe(6)
    })
    
    it('throws IDEMPOTENCY_CONFLICT on reverse if payload differs', async () => {
      await createEntitlement(10, 10)
      
      await service.consumeCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 6, {
        sourceType: 'CLASS_BOOKING',
        sourceId: 'booking_5',
        idempotencyKey: 'idem_consume_5'
      })

      await service.reverseCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 'idem_consume_5', 'idem_rev_5', 'CANCELLATION', { b: 1 })
      
      await expect(service.reverseCredits(MOCK_ORG_ID, MOCK_CUSTOMER_ID, 'idem_consume_5', 'idem_rev_5', 'CANCELLATION', { b: 2 })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    })
  })
})
