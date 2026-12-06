import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../app/api/billing/card/route.ts'
import { StudioSubscriptionService } from '@stuvin/organization'

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn().mockResolvedValue({
    organizationId: 'org_test_123',
    slug: 'test-studio',
  }),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn().mockResolvedValue({
        user: { id: 'usr_admin_1', role: 'OWNER' },
      }),
    },
  },
  requirePermission: vi.fn().mockResolvedValue(true),
}))

vi.mock('@stuvin/organization', () => ({
  StudioSubscriptionService: {
    saveCardOnFile: vi.fn(),
    removeCardOnFile: vi.fn(),
  },
}))

describe('PCI Ingestion Hardening: POST /api/billing/card (R0-2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('strictly rejects any request containing raw cardNumber (PAN)', async () => {
    const req = new NextRequest('http://localhost:4000/api/billing/card', {
      method: 'POST',
      body: JSON.stringify({
        cardNumber: '4242424242424242',
        expMonth: 12,
        expYear: 2028,
        cardholderName: 'Alice',
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error).toBe('RAW_CARD_DATA_FORBIDDEN')
    expect(StudioSubscriptionService.saveCardOnFile).not.toHaveBeenCalled()
  })

  it('strictly rejects requests containing pan, cvv, cvc, or securityCode', async () => {
    for (const bannedKey of ['pan', 'cvv', 'cvc', 'securityCode']) {
      const req = new NextRequest('http://localhost:4000/api/billing/card', {
        method: 'POST',
        body: JSON.stringify({
          paymentMethodId: 'pm_123',
          [bannedKey]: '123',
        }),
      })

      const res = await POST(req)
      expect(res.status).toBe(400)
      const json = await res.json()
      expect(json.error).toBe('RAW_CARD_DATA_FORBIDDEN')
    }
  })

  it('rejects missing or empty paymentMethodId', async () => {
    const req = new NextRequest('http://localhost:4000/api/billing/card', {
      method: 'POST',
      body: JSON.stringify({
        last4: '4242',
        expMonth: 12,
        expYear: 2028,
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.code).toBe('INVALID_PAYMENT_METHOD_ID')
  })

  it('accepts valid tokenized paymentMethodId and saves to service', async () => {
    vi.mocked(StudioSubscriptionService.saveCardOnFile).mockResolvedValueOnce({
      brand: 'VISA',
      last4: '4242',
      expMonth: 12,
      expYear: 2028,
      cardholderName: 'Studio Owner',
      updatedAt: '2026-09-11T10:00:00.000Z',
    } as any)

    const req = new NextRequest('http://localhost:4000/api/billing/card', {
      method: 'POST',
      body: JSON.stringify({
        paymentMethodId: 'pm_tok_test_4242',
        last4: '4242',
        expMonth: 12,
        expYear: 2028,
        cardholderName: 'Studio Owner',
        brand: 'Visa',
      }),
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.card.last4).toBe('4242')

    expect(StudioSubscriptionService.saveCardOnFile).toHaveBeenCalledWith('org_test_123', {
      paymentMethodId: 'pm_tok_test_4242',
      last4: '4242',
      expMonth: 12,
      expYear: 2028,
      cardholderName: 'Studio Owner',
      brand: 'Visa',
    })
  })
})
