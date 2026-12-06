import { describe, it, expect, beforeEach, beforeAll } from 'vitest'
import type { TenantPrismaClient } from '@stuvin/db'
import { PrismaClient } from '@stuvin/db'
import { EntitlementService } from '../src/service'

const prisma = new PrismaClient()
const db = prisma as unknown as TenantPrismaClient

const MOCK_ORG_ID = 'org_test_entitlement_svc'
const MOCK_CUSTOMER_ID = 'customer_test_entitlement_svc'

describe('EntitlementService', () => {
  const service = new EntitlementService(db)

  beforeAll(async () => {
    await prisma.organization.upsert({
      where: { id: MOCK_ORG_ID },
      create: {
        id: MOCK_ORG_ID,
        slug: 'test-entitlement-svc-org',
        name: 'Test Entitlement Org',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      update: {},
    })
    await prisma.customerProfile.upsert({
      where: { id: MOCK_CUSTOMER_ID },
      create: {
        id: MOCK_CUSTOMER_ID,
        organizationId: MOCK_ORG_ID,
        fullName: 'Test Customer Entitlement',
        email: 'test-entitlement@stuvin.test',
      },
      update: { organizationId: MOCK_ORG_ID },
    })
  })

  beforeEach(async () => {
    await prisma.invoice.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.creditLedgerEntry.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.membershipFreeze.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.entitlement.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.offering.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
  })

  async function createOffering(type: 'CLASS' | 'MEMBERSHIP' | 'CREDIT_PACK') {
    return prisma.offering.create({
      data: {
        organizationId: MOCK_ORG_ID,
        name: `Test Offering ${type}`,
        status: 'ACTIVE',
        type,
      }
    })
  }

  describe('provisionEntitlement', () => {
    it('provisions entitlement and adds credit ledger entry if credits provided', async () => {
      const offering = await createOffering('CREDIT_PACK')

      const result = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        initialCredits: 10,
        sourceId: 'invoice_123',
        idempotencyKey: 'idem_prov_1',
      })

      expect(result.success).toBe(true)
      expect(result.entitlement!.remainingCredits).toBe(10)

      const entries = await prisma.creditLedgerEntry.findMany({ where: { entitlementId: result.entitlement!.id } })
      expect(entries).toHaveLength(1)
      expect(entries[0]!.type).toBe('CREDIT_GRANTED')
      expect(entries[0]!.amount).toBe(10)
    })

    it('provisions entitlement without ledger entry if no initial credits', async () => {
      const offering = await createOffering('CLASS')

      const result = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        sourceId: 'invoice_124',
        idempotencyKey: 'idem_prov_2',
      })

      expect(result.success).toBe(true)
      expect(result.entitlement!.remainingCredits).toBeNull()

      const entries = await prisma.creditLedgerEntry.findMany({ where: { entitlementId: result.entitlement!.id } })
      expect(entries).toHaveLength(0)
    })

    it('returns idempotent success if idempotency key matches for credit packs', async () => {
      const offering = await createOffering('CREDIT_PACK')

      await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        initialCredits: 5,
        sourceId: 'invoice_125',
        idempotencyKey: 'idem_prov_3',
      })

      const r2 = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        initialCredits: 5,
        sourceId: 'invoice_125',
        idempotencyKey: 'idem_prov_3',
      })

      expect(r2.success).toBe(true)
      expect(r2.message).toMatch(/idempotent/)

      // Verify no duplicate entitlement created
      const entitlements = await prisma.entitlement.findMany({ where: { customerId: MOCK_CUSTOMER_ID } })
      expect(entitlements).toHaveLength(1)
    })

    it('throws IDEMPOTENCY_CONFLICT if payload differs for credit packs', async () => {
      const offering = await createOffering('CREDIT_PACK')

      await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        initialCredits: 5,
        sourceId: 'invoice_127',
        idempotencyKey: 'idem_prov_conflict',
        payload: { a: 1 }
      })

      await expect(service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        initialCredits: 5,
        sourceId: 'invoice_127',
        idempotencyKey: 'idem_prov_conflict',
        payload: { a: 2 }
      })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    })

    it('returns idempotent success via invoiceId for class offerings', async () => {
      const offering = await createOffering('CLASS')

      const invoice = await prisma.invoice.create({
        data: {
          id: 'invoice_126',
          organizationId: MOCK_ORG_ID,
          amount: 100,
          status: 'PAID',
          currency: 'VND',
          customerProfileId: MOCK_CUSTOMER_ID,
          sourceType: 'MANUAL',
          sourceId: 'manual',
          sourceKey: 'manual_invoice_126',
          description: 'Test invoice',
          pricingSourceType: 'MANUAL',
          pricingSourceId: 'manual',
          paymentCode: 'STV123456789A'
        }
      })

      await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        invoiceId: invoice.id,
        sourceId: invoice.id,
        idempotencyKey: 'idem_prov_4',
      })

      const r2 = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        invoiceId: invoice.id,
        sourceId: invoice.id,
        idempotencyKey: 'idem_prov_4_different', // Different key, but same invoice
      })

      expect(r2.success).toBe(true)
      expect(r2.message).toMatch(/idempotent/)

      const entitlements = await prisma.entitlement.findMany({ where: { invoiceId: invoice.id } })
      expect(entitlements).toHaveLength(1)
    })
  })

  describe('revokeEntitlement', () => {
    it('revokes entitlement and voids remaining credits', async () => {
      const offering = await createOffering('CREDIT_PACK')

      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        initialCredits: 10,
        sourceId: 'direct',
        idempotencyKey: 'idem_prov_5',
      })

      const ent = prov.entitlement!
      
      const rev = await service.revokeEntitlement(MOCK_ORG_ID, ent.id, ent.version, 'admin', 'idem_rev_1', 'CANCELLATION')
      
      expect(rev.success).toBe(true)

      const updated = await prisma.entitlement.findUnique({ where: { id: ent.id } })
      expect(updated?.status).toBe('REVOKED')
      expect(updated?.remainingCredits).toBe(0)

      // Ledger should have reversal of remaining credits
      const revEntries = await prisma.creditLedgerEntry.findMany({ where: { type: 'CREDIT_FORFEITED', organizationId: MOCK_ORG_ID } })
      expect(revEntries).toHaveLength(1)
      expect(revEntries[0]!.amount).toBe(-10) // Emptied 10 credits
    })

    it('throws IDEMPOTENCY_CONFLICT if payload differs on revoke', async () => {
      const offering = await createOffering('CREDIT_PACK')

      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        initialCredits: 10,
        sourceId: 'direct',
        idempotencyKey: 'idem_prov_6',
      })

      const ent = prov.entitlement!
      
      await service.revokeEntitlement(MOCK_ORG_ID, ent.id, ent.version, 'admin', 'idem_rev_conflict', 'CANCELLATION', { b: 1 })
      
      await expect(service.revokeEntitlement(MOCK_ORG_ID, ent.id, ent.version, 'admin', 'idem_rev_conflict', 'CANCELLATION', { b: 2 })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    })
  })

  describe('lifecycle methods (pause, resume, cancel)', () => {
    it('successfully pauses and resumes an entitlement', async () => {
      const offering = await createOffering('MEMBERSHIP')
      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        sourceId: 'direct',
        idempotencyKey: 'idem_prov_lifecycle_1',
      })

      const entId = prov.entitlement!.id
      const currentVersion = prov.entitlement!.version

      await service.pauseEntitlement(MOCK_ORG_ID, entId, currentVersion)
      
      let updated = await prisma.entitlement.findUnique({ where: { id: entId } })
      expect(updated?.status).toBe('PAUSED')
      
      await service.resumeEntitlement(MOCK_ORG_ID, entId, updated!.version)
      
      updated = await prisma.entitlement.findUnique({ where: { id: entId } })
      expect(updated?.status).toBe('ACTIVE')
    })

    it('successfully cancels an entitlement', async () => {
      const offering = await createOffering('MEMBERSHIP')
      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        sourceId: 'direct',
        idempotencyKey: 'idem_prov_lifecycle_2',
      })

      const entId = prov.entitlement!.id
      const currentVersion = prov.entitlement!.version

      await service.cancelEntitlement(MOCK_ORG_ID, entId, currentVersion, 'idem_cancel_1', 'user_request')
      
      const updated = await prisma.entitlement.findUnique({ where: { id: entId } })
      expect(updated?.status).toBe('CANCELLED')
    })
  })

  describe('Membership Freeze Policy (freezeMembership & unfreezeMembership)', () => {
    it('successfully freezes an active membership, sets status to PAUSED and creates freeze record with fee', async () => {
      const offering = await createOffering('MEMBERSHIP')
      const baseValidUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days ahead

      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        validFrom: new Date(),
        validUntil: baseValidUntil,
        sourceId: 'direct',
        idempotencyKey: 'idem_freeze_test_1',
      })

      const entId = prov.entitlement!.id

      const freezeResult = await service.freezeMembership(MOCK_ORG_ID, entId, {
        startDate: new Date(),
        endDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days freeze
        freezeFee: 150000, // 150,000 VND freeze fee
        reason: 'Di cong tac nuoc ngoai',
      })

      expect(freezeResult.success).toBe(true)
      expect(freezeResult.freeze.status).toBe('ACTIVE')
      expect(Number(freezeResult.freeze.freezeFee)).toBe(150000)
      expect(freezeResult.freeze.reason).toBe('Di cong tac nuoc ngoai')

      // Verify entitlement status is now PAUSED
      const updatedEntitlement = await prisma.entitlement.findUnique({ where: { id: entId } })
      expect(updatedEntitlement?.status).toBe('PAUSED')
    })

    it('rejects freeze on an already frozen membership', async () => {
      const offering = await createOffering('MEMBERSHIP')
      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        sourceId: 'direct',
        idempotencyKey: 'idem_freeze_test_2',
      })

      const entId = prov.entitlement!.id

      await service.freezeMembership(MOCK_ORG_ID, entId, {
        reason: 'First freeze',
      })

      // Attempt second freeze while already paused/frozen
      await expect(
        service.freezeMembership(MOCK_ORG_ID, entId, {
          reason: 'Second freeze attempt',
        })
      ).rejects.toThrow('INVALID_MEMBERSHIP_STATUS')
    })

    it('creates PENDING freeze when startDate is in the future without pausing entitlement immediately', async () => {
      const offering = await createOffering('MEMBERSHIP')
      const futureStart = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days in future
      const futureEnd = new Date(Date.now() + 21 * 24 * 60 * 60 * 1000)

      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        validUntil: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        sourceId: 'direct',
        idempotencyKey: 'idem_freeze_test_future',
      })

      const entId = prov.entitlement!.id

      const freezeResult = await service.freezeMembership(MOCK_ORG_ID, entId, {
        startDate: futureStart,
        endDate: futureEnd,
        reason: 'Du lich thang sau',
      })

      expect(freezeResult.freeze.status).toBe('PENDING')
      // Entitlement remains ACTIVE until scheduled date
      const ent = await prisma.entitlement.findUnique({ where: { id: entId } })
      expect(ent?.status).toBe('ACTIVE')
    })

    it('unfreezes membership, extends validUntil by exact days frozen, and restores status to ACTIVE', async () => {
      const offering = await createOffering('MEMBERSHIP')
      const actualUnfreezeDate = new Date()
      const initialValidUntil = new Date(actualUnfreezeDate.getTime() + 60 * 24 * 60 * 60 * 1000)
      const freezeStartDate = new Date(actualUnfreezeDate.getTime() - 10 * 24 * 60 * 60 * 1000)

      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        validUntil: initialValidUntil,
        sourceId: 'direct',
        idempotencyKey: 'idem_freeze_unfreeze_1',
      })

      const entId = prov.entitlement!.id

      // Freeze ten days before unfreezing.
      const freezeRes = await service.freezeMembership(MOCK_ORG_ID, entId, {
        startDate: freezeStartDate,
        reason: 'Chan thuong co tay',
      })

      // Unfreeze after exactly ten days.
      const unfreezeRes = await service.unfreezeMembership(MOCK_ORG_ID, freezeRes.freeze.id, {
        unfreezeDate: actualUnfreezeDate,
        reason: 'Hoi phuc som',
      })

      expect(unfreezeRes.success).toBe(true)
      expect(unfreezeRes.daysExtended).toBe(10)
      expect(unfreezeRes.freeze.status).toBe('COMPLETED')
      expect(unfreezeRes.freeze.resumedAt).toEqual(actualUnfreezeDate)

      const expectedValidUntil = new Date(initialValidUntil.getTime() + 10 * 24 * 60 * 60 * 1000)
      expect(unfreezeRes.newValidUntil).toEqual(expectedValidUntil)

      // Verify DB records
      const updatedEntitlement = await prisma.entitlement.findUnique({ where: { id: entId } })
      expect(updatedEntitlement?.status).toBe('ACTIVE')
      expect(updatedEntitlement?.validUntil).toEqual(expectedValidUntil)
    })

    it('cancelling a PENDING freeze results in 0 days extended and keeps original expiration date', async () => {
      const offering = await createOffering('MEMBERSHIP')
      const initialValidUntil = new Date('2026-12-31T23:59:59.000Z')
      const futureStart = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)

      const prov = await service.provisionEntitlement({
        organizationId: MOCK_ORG_ID,
        customerId: MOCK_CUSTOMER_ID,
        offeringId: offering.id,
        validUntil: initialValidUntil,
        sourceId: 'direct',
        idempotencyKey: 'idem_freeze_cancel_pending',
      })

      const entId = prov.entitlement!.id

      const freezeRes = await service.freezeMembership(MOCK_ORG_ID, entId, {
        startDate: futureStart,
        reason: 'Ke hoach nghi ngoi',
      })

      expect(freezeRes.freeze.status).toBe('PENDING')

      const cancelRes = await service.unfreezeMembership(MOCK_ORG_ID, freezeRes.freeze.id)
      expect(cancelRes.freeze.status).toBe('CANCELLED')
      expect(cancelRes.daysExtended).toBe(0)
      expect(cancelRes.newValidUntil).toEqual(initialValidUntil)

      const ent = await prisma.entitlement.findUnique({ where: { id: entId } })
      expect(ent?.status).toBe('ACTIVE')
      expect(ent?.validUntil).toEqual(initialValidUntil)
    })
  })
})
