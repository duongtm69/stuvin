import { describe, it, expect } from 'vitest'
import { z } from 'zod'

const FreezeSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional().nullable(),
  reason: z.string().min(1, 'Lý do bảo lưu là bắt buộc').max(500),
  freezeFee: z.number().optional().nullable(),
})

const AdjustSchema = z.object({
  entitlementId: z.string().min(1, 'Mã thẻ tập là bắt buộc'),
  amount: z.number().int().refine((n) => n !== 0, 'Số buổi điều chỉnh phải khác 0'),
  reason: z.string().min(1, 'Lý do điều chỉnh là bắt buộc').max(500),
})

const ProvisionSchema = z.object({
  customerId: z.string(),
  offeringId: z.string(),
  invoiceId: z.string().optional(),
  initialCredits: z.number().int().optional(),
  validFrom: z.string().datetime().optional(),
  validUntil: z.string().datetime().optional(),
  sourceId: z.string().default('manual_grant'),
  idempotencyKey: z.string().default(() => `grant_${Date.now()}`),
  payload: z.record(z.unknown()).optional(),
})

describe('Memberships & Entitlements System (STUVIN Parity)', () => {
  it('validates freeze payload correctly', () => {
    const validFreeze = {
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      reason: 'Đi công tác nước ngoài 2 tuần',
      freezeFee: 50000,
    }

    const result = FreezeSchema.safeParse(validFreeze)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.reason).toBe('Đi công tác nước ngoài 2 tuần')
      expect(result.data.freezeFee).toBe(50000)
    }
  })

  it('rejects freeze request without reason', () => {
    const invalidFreeze = {
      startDate: new Date().toISOString(),
      reason: '',
    }

    const result = FreezeSchema.safeParse(invalidFreeze)
    expect(result.success).toBe(false)
  })

  it('validates credit adjustment payload', () => {
    const validAdjust = {
      entitlementId: 'ent_123456',
      amount: 5,
      reason: 'Bù buổi tập do phòng nghỉ lễ',
    }

    const result = AdjustSchema.safeParse(validAdjust)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.amount).toBe(5)
    }
  })

  it('rejects zero amount credit adjustment', () => {
    const invalidAdjust = {
      entitlementId: 'ent_123456',
      amount: 0,
      reason: 'Test',
    }

    const result = AdjustSchema.safeParse(invalidAdjust)
    expect(result.success).toBe(false)
  })

  it('calculates days extended and new expiry date accurately', () => {
    const startDate = new Date('2026-09-01T00:00:00Z')
    const endDate = new Date('2026-09-15T00:00:00Z')
    const currentValidUntil = new Date('2026-10-01T00:00:00Z')

    const diffMs = endDate.getTime() - startDate.getTime()
    const daysFrozen = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)))
    expect(daysFrozen).toBe(14)

    const newValidUntil = new Date(currentValidUntil.getTime() + daysFrozen * 24 * 60 * 60 * 1000)
    expect(newValidUntil.toISOString()).toBe('2026-10-15T00:00:00.000Z')
  })

  it('validates direct membership provisioning payload', () => {
    const validProvision = {
      customerId: 'cust_pilot_01',
      offeringId: 'off_yoga_unlimited',
      initialCredits: 20,
      validFrom: '2026-09-01T00:00:00.000Z',
      validUntil: '2026-10-01T00:00:00.000Z',
      sourceId: 'manual_grant',
    }

    const result = ProvisionSchema.safeParse(validProvision)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.customerId).toBe('cust_pilot_01')
      expect(result.data.initialCredits).toBe(20)
    }
  })
})
