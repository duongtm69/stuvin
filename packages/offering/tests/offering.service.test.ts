/**
 * offering.service.test.ts
 *
 * Integration tests for OfferingService.
 * Runs against real stuvin_dev DB (same as E2E fixtures).
 *
 * Key validations:
 * - DRAFT → ACTIVE lifecycle
 * - OCC price updates
 * - Archived offering rejection
 * - Historical price snapshot immutability
 * - Concurrent price update rejection (OCC)
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { TenantPrismaClient } from '@stuvin/db'
import { PrismaClient } from '@stuvin/db'
import { OfferingService } from '../src/service'

vi.mock('@stuvin/auth', () => ({
  requirePermission: vi.fn((_userId: string, _orgId: string, _permissionKey: string) => {
    // Policies check permissions from ctx.permissions — mock passes through
  }),
}))

const prisma = new PrismaClient()
const db = prisma as unknown as TenantPrismaClient
const MOCK_ORG_ID = 'org_test_offering_svc'
const MOCK_USER_ID = 'user_test_offering_svc'

describe('OfferingService', () => {
  const service = new OfferingService(db)

  const ctx = {
    organizationId: MOCK_ORG_ID,
    userId: MOCK_USER_ID,
    role: 'OWNER',
    permissions: ['offering.manage', 'pricing.manage', 'offering.read', 'pricing.read'],
  }

  beforeEach(async () => {
    await prisma.offeringPrice.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.offeringLocationAvailability.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
    await prisma.offering.deleteMany({ where: { organizationId: MOCK_ORG_ID } })
  })

  // ─── Lifecycle ─────────────────────────────────────────────────────────────

  it('creates offering in DRAFT status', async () => {
    const offering = await service.createOffering(ctx, {
      name: 'Yoga Cơ Bản',
      description: 'Lớp yoga mỗi tuần',
    })
    expect(offering.status).toBe('DRAFT')
    expect(offering.version).toBe(1)
  })

  it('DRAFT → ACTIVE requires at least one ACTIVE price', async () => {
    const offering = await service.createOffering(ctx, { name: 'Test Activate No Price' })
    await expect(service.activateOffering(ctx, offering.id, { expectedVersion: offering.version })).rejects.toThrow(
      'must have an active price'
    )
  })

  it('DRAFT + price → ACTIVE succeeds', async () => {
    const draft = await service.createOffering(ctx, { name: 'Yoga Nâng Cao' })
    await service.updatePrice(ctx, draft.id, { amount: 300000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: draft.version })

    // Re-read with updated version
    const updated = await service.getOfferingById(ctx, draft.id)
    if (!updated) throw new Error('Offering not found')

    const active = await service.activateOffering(ctx, draft.id, { expectedVersion: updated.version })
    expect(active?.status).toBe('ACTIVE')
  })

  it('already ACTIVE offering cannot be activated again', async () => {
    const draft = await service.createOffering(ctx, { name: 'Pilates' })
    await service.updatePrice(ctx, draft.id, { amount: 200000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: draft.version })
    
    let current = await service.getOfferingById(ctx, draft.id)
    await service.activateOffering(ctx, draft.id, { expectedVersion: current!.version })

    current = await service.getOfferingById(ctx, draft.id)
    await expect(service.activateOffering(ctx, draft.id, { expectedVersion: current!.version })).rejects.toThrow('already active')
  })

  it('ARCHIVED offering cannot be activated', async () => {
    const draft = await service.createOffering(ctx, { name: 'Zumba' })
    await service.updatePrice(ctx, draft.id, { amount: 150000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: draft.version })
    
    let current = await service.getOfferingById(ctx, draft.id)
    await service.activateOffering(ctx, draft.id, { expectedVersion: current!.version })
    
    current = await service.getOfferingById(ctx, draft.id)
    await service.archiveOffering(ctx, draft.id, { expectedVersion: current!.version })

    current = await service.getOfferingById(ctx, draft.id)
    await expect(service.activateOffering(ctx, draft.id, { expectedVersion: current!.version })).rejects.toThrow('cannot be re-activated')
  })

  // ─── Price Management ───────────────────────────────────────────────────────

  it('price update closes old price and opens new one atomically', async () => {
    const draft = await service.createOffering(ctx, { name: 'Kickboxing' })

    const now = new Date(Date.now() - 5000)
    const oldPrice = await service.updatePrice(ctx, draft.id, {
      amount: 100000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE',
      effectiveFrom: now.toISOString(),
      expectedVersion: draft.version,
    })

    const current = await service.getOfferingById(ctx, draft.id)
    const later = new Date(now.getTime() + 1000)
    const newPrice = await service.updatePrice(ctx, draft.id, {
      amount: 150000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE',
      effectiveFrom: later.toISOString(),
      expectedVersion: current!.version,
    })

    expect(newPrice.amount.toNumber()).toBe(150000)
    expect(newPrice.status).toBe('ACTIVE')
    expect(newPrice.effectiveTo).toBeNull()

    // Verify old price is ARCHIVED with effectiveTo set
    const closedPrice = await prisma.offeringPrice.findUnique({ where: { id: oldPrice.id } })
    expect(closedPrice?.status).toBe('ARCHIVED')
    expect(closedPrice?.effectiveTo).not.toBeNull()
  })

  it('archived offering cannot receive new prices', async () => {
    const draft = await service.createOffering(ctx, { name: 'Dance' })
    await service.updatePrice(ctx, draft.id, { amount: 100000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: draft.version })
    
    let current = await service.getOfferingById(ctx, draft.id)
    await service.activateOffering(ctx, draft.id, { expectedVersion: current!.version })
    
    current = await service.getOfferingById(ctx, draft.id)
    await service.archiveOffering(ctx, draft.id, { expectedVersion: current!.version })

    current = await service.getOfferingById(ctx, draft.id)
    await expect(
      service.updatePrice(ctx, draft.id, { amount: 200000, currency: 'VND', pricingModel: 'FLAT_FEE', effectiveFrom: new Date().toISOString(), expectedVersion: current!.version })
    ).rejects.toThrow('Archived offerings cannot receive new prices')
  })

  // ─── Historical Snapshot Immutability ─────────────────────────────────────

  it('historical prices are not modified when price is updated', async () => {
    const draft = await service.createOffering(ctx, { name: 'Aerial Yoga' })

    const t1 = new Date(Date.now() - 10000)
    const p1 = await service.updatePrice(ctx, draft.id, {
      amount: 100000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE',
      effectiveFrom: t1.toISOString(),
      expectedVersion: draft.version,
    })

    const current = await service.getOfferingById(ctx, draft.id)
    const t2 = new Date(t1.getTime() + 5000)
    await service.updatePrice(ctx, draft.id, {
      amount: 200000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE',
      effectiveFrom: t2.toISOString(),
      expectedVersion: current!.version,
    })

    // Original price should be unchanged except effectiveTo and status
    const historicalPrice = await prisma.offeringPrice.findUnique({ where: { id: p1.id } })
    expect(historicalPrice?.amount.toNumber()).toBe(100000)   // amount unchanged
    expect(historicalPrice?.currency).toBe('VND')             // currency unchanged
    expect(historicalPrice?.pricingModel).toBe('FLAT_FEE')    // pricingModel unchanged
    expect(historicalPrice?.status).toBe('ARCHIVED')           // closed
    expect(historicalPrice?.effectiveTo).not.toBeNull()       // closed boundary
  })

  // ─── Deterministic Price Resolution ──────────────────────────────────────

  it('resolvePriceAt returns correct price for a given timestamp', async () => {
    const draft = await service.createOffering(ctx, { name: 'Ballet' })

    const t1 = new Date('2026-01-01T00:00:00Z')
    await service.updatePrice(ctx, draft.id, {
      amount: 100000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE',
      effectiveFrom: t1.toISOString(),
      expectedVersion: draft.version,
    })

    const current = await service.getOfferingById(ctx, draft.id)
    const t2 = new Date('2026-06-01T00:00:00Z')
    await service.updatePrice(ctx, draft.id, {
      amount: 150000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE',
      effectiveFrom: t2.toISOString(),
      expectedVersion: current!.version,
    })

    // Query at a time between t1 and t2 → should get 100000
    const resolved = await service.resolvePriceAt(ctx, draft.id, new Date('2026-03-01T00:00:00Z'))
    expect(resolved?.amount).toBe('100000.0000')

    // Query after t2 → should get 150000
    const resolved2 = await service.resolvePriceAt(ctx, draft.id, new Date('2026-09-01T00:00:00Z'))
    expect(resolved2?.amount).toBe('150000.0000')
  })

  // ─── OCC Concurrency ──────────────────────────────────────────────────────

  it('concurrent price updates: second writer is rejected via OCC', async () => {
    const draft = await service.createOffering(ctx, { name: 'Swimming' })
    await service.updatePrice(ctx, draft.id, {
      amount: 100000,
      currency: 'VND',
      pricingModel: 'FLAT_FEE',
      effectiveFrom: new Date().toISOString(),
      expectedVersion: draft.version,
    })

    const offering = await service.getOfferingById(ctx, draft.id)
    const currentVersion = offering!.version

    const results = await Promise.allSettled([
      service.updatePrice(ctx, draft.id, {
        amount: 200000,
        currency: 'VND',
        pricingModel: 'FLAT_FEE',
        effectiveFrom: new Date().toISOString(),
        expectedVersion: currentVersion,
      }),
      service.updatePrice(ctx, draft.id, {
        amount: 300000,
        currency: 'VND',
        pricingModel: 'FLAT_FEE',
        effectiveFrom: new Date().toISOString(),
        expectedVersion: currentVersion,
      }),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason.message).toMatch(/Concurrent price update detected/)
  })
})
