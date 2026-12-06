import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET as getLoyaltyProgram, PUT as putLoyaltyProgram } from '../app/api/loyalty/program/route'
import { GET as getLoyaltyAccount } from '../app/api/loyalty/account/[id]/route'
import { GET as getLoyaltyTransactions } from '../app/api/loyalty/transactions/route'
import { POST as postLoyaltyRedeem } from '../app/api/loyalty/redeem/route'
import { GET as getReferralCode, POST as postReferralCode } from '../app/api/loyalty/referral-code/route'
import { POST as postReferralQualify } from '../app/api/loyalty/referral/qualify/route'
import { POST as postAiMarketingCopy } from '../app/api/ai/marketing-copy/route'
import { POST as postAiReportInsights } from '../app/api/ai/report-insights/route'
import { GET as getGlobalSearch } from '../app/api/search/route'
import { auth, requirePermission, getUserPermissions, ForbiddenError } from '@stuvin/auth'
import { requireTenant } from '../lib/tenant'
import { createLoyaltyService, createReferralService, createAiService, createSearchService } from '../lib/service-factory'

// Mocks
vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
  requirePermission: vi.fn(),
  getUserPermissions: vi.fn(),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(permission: string) {
      super(`Forbidden: Missing permission ${permission}`)
      this.name = 'ForbiddenError'
    }
  },
}))

vi.mock('../lib/tenant', () => ({
  requireTenant: vi.fn(),
}))

vi.mock('../lib/service-factory', () => ({
  createLoyaltyService: vi.fn(),
  createReferralService: vi.fn(),
  createAiService: vi.fn(),
  createSearchService: vi.fn(),
}))

describe('Wave 2B Security & Authorization Suite', () => {
  const tenantCtx = {
    organizationId: 'org_pilot_studio',
    slug: 'pilot-studio',
    name: 'Pilot Studio Vietnam',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireTenant).mockResolvedValue(tenantCtx)
  })

  // -------------------------------------------------------------
  // 1. GET & PUT /api/loyalty/program
  // -------------------------------------------------------------
  describe('Loyalty Program Configuration (/api/loyalty/program)', () => {
    it('LP-01: GET rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const res = await getLoyaltyProgram()
      expect(res.status).toBe(401)
    })

    it('LP-02: GET rejects user with no loyalty/org permissions with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_no_perm' } } as any)
      vi.mocked(getUserPermissions).mockResolvedValue(['team.read'])
      const res = await getLoyaltyProgram()
      expect(res.status).toBe(403)
    })

    it('LP-03: GET allows user with customer.read or org.settings.read with 200', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(getUserPermissions).mockResolvedValue(['customer.read'])
      const mockService = { getOrCreateProgram: vi.fn().mockResolvedValue({ id: 'prog_123', pointsPerVnd: 0.001 }) }
      vi.mocked(createLoyaltyService).mockReturnValue(mockService as any)

      const res = await getLoyaltyProgram()
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.data.id).toBe('prog_123')
      expect(mockService.getOrCreateProgram).toHaveBeenCalledWith('org_pilot_studio')
    })

    it('LP-04: PUT rejects unauthenticated mutation with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/program', {
        method: 'PUT',
        body: JSON.stringify({ name: 'VIP Rewards', pointsPerVnd: 0.002 }),
      })
      const res = await putLoyaltyProgram(req)
      expect(res.status).toBe(401)
    })

    it('LP-05: PUT rejects user lacking org.settings.write with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('org.settings.write'))

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/program', {
        method: 'PUT',
        body: JSON.stringify({ name: 'VIP Rewards', pointsPerVnd: 0.002 }),
      })
      const res = await putLoyaltyProgram(req)
      expect(res.status).toBe(403)
    })

    it('LP-06: PUT allows authorized user to update program configuration', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      const mockService = { updateProgram: vi.fn().mockResolvedValue({ id: 'prog_123', name: 'VIP Rewards' }) }
      vi.mocked(createLoyaltyService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/program', {
        method: 'PUT',
        body: JSON.stringify({ name: 'VIP Rewards', pointsPerVnd: 0.002 }),
      })
      const res = await putLoyaltyProgram(req)
      expect(res.status).toBe(200)
      expect(mockService.updateProgram).toHaveBeenCalledWith('org_pilot_studio', expect.objectContaining({ name: 'VIP Rewards' }))
    })
  })

  // -------------------------------------------------------------
  // 2. GET /api/loyalty/account/[id] & GET /api/loyalty/transactions
  // -------------------------------------------------------------
  describe('Loyalty Balances & History', () => {
    it('LA-01: GET /api/loyalty/account/[id] rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/account/cust_123')
      const res = await getLoyaltyAccount(req, { params: Promise.resolve({ id: 'cust_123' }) })
      expect(res.status).toBe(401)
    })

    it('LA-02: GET /api/loyalty/account/[id] allows authorized user with customer.read', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      const mockService = { getAccount: vi.fn().mockResolvedValue({ customerId: 'cust_123', pointsBalance: 500 }) }
      vi.mocked(createLoyaltyService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/account/cust_123')
      const res = await getLoyaltyAccount(req, { params: Promise.resolve({ id: 'cust_123' }) })
      expect(res.status).toBe(200)
      expect(mockService.getAccount).toHaveBeenCalledWith('org_pilot_studio', 'cust_123')
    })

    it('LT-01: GET /api/loyalty/transactions rejects unauthorized user with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('customer.read'))

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/transactions?customerId=cust_123')
      const res = await getLoyaltyTransactions(req)
      expect(res.status).toBe(403)
    })

    it('LT-02: GET /api/loyalty/transactions allows authorized read scoped to tenant', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      const mockService = { listTransactions: vi.fn().mockResolvedValue([{ id: 'tx_1', points: 50 }]) }
      vi.mocked(createLoyaltyService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/transactions?customerId=cust_123&limit=20')
      const res = await getLoyaltyTransactions(req)
      expect(res.status).toBe(200)
      expect(mockService.listTransactions).toHaveBeenCalledWith('org_pilot_studio', 'cust_123', { limit: 20 })
    })
  })

  // -------------------------------------------------------------
  // 3. POST /api/loyalty/redeem
  // -------------------------------------------------------------
  describe('POST /api/loyalty/redeem', () => {
    it('RED-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/redeem', {
        method: 'POST',
        body: JSON.stringify({ customerId: 'cust_123', credits: 5, idempotencyKey: 'idem_1' }),
      })
      const res = await postLoyaltyRedeem(req)
      expect(res.status).toBe(401)
    })

    it('RED-02: Rejects user lacking pos.write or customer.manage with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(getUserPermissions).mockResolvedValue(['class.read'])

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/redeem', {
        method: 'POST',
        body: JSON.stringify({ customerId: 'cust_123', credits: 5, idempotencyKey: 'idem_1' }),
      })
      const res = await postLoyaltyRedeem(req)
      expect(res.status).toBe(403)
    })

    it('RED-03: Allows redemption by authorized staff with pos.write', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_pos_staff' } } as any)
      vi.mocked(getUserPermissions).mockResolvedValue(['pos.write'])
      const mockService = { redeemPoints: vi.fn().mockResolvedValue({ success: true, creditsAwarded: 5 }) }
      vi.mocked(createLoyaltyService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/redeem', {
        method: 'POST',
        body: JSON.stringify({ customerId: 'cust_123', credits: 5, idempotencyKey: 'idem_1' }),
      })
      const res = await postLoyaltyRedeem(req)
      expect(res.status).toBe(200)
      expect(mockService.redeemPoints).toHaveBeenCalledWith({
        organizationId: 'org_pilot_studio',
        customerId: 'cust_123',
        credits: 5,
        idempotencyKey: 'idem_1',
      })
    })
  })

  // -------------------------------------------------------------
  // 4. Referral Codes & Public Qualify Exception
  // -------------------------------------------------------------
  describe('Referrals & Public Qualify Exception', () => {
    it('REF-01: GET /api/loyalty/referral-code requires customer.read permission', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('customer.read'))

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/referral-code?customerId=cust_123')
      const res = await getReferralCode(req)
      expect(res.status).toBe(403)
    })

    it('REF-02: POST /api/loyalty/referral-code requires customer.manage permission', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      const mockService = { getOrCreateReferralCode: vi.fn().mockResolvedValue({ code: 'VANITYVIP', customerId: 'cust_123' }) }
      vi.mocked(createReferralService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/referral-code', {
        method: 'POST',
        body: JSON.stringify({ customerId: 'cust_123', customCode: 'VANITYVIP' }),
      })
      const res = await postReferralCode(req)
      expect(res.status).toBe(201)
      expect(mockService.getOrCreateReferralCode).toHaveBeenCalledWith('org_pilot_studio', 'cust_123', 'VANITYVIP')
    })

    it('REF-03: POST /api/loyalty/referral/qualify remains intentionally PUBLIC (Justified Exception)', async () => {
      // No session is established
      const mockService = { qualifyReferral: vi.fn().mockResolvedValue({ qualified: true, pointsAwarded: 100 }) }
      vi.mocked(createReferralService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/loyalty/referral/qualify', {
        method: 'POST',
        body: JSON.stringify({ referralCode: 'FRIEND50', newCustomerId: 'cust_new_1', idempotencyKey: 'idem_q1' }),
      })
      const res = await postReferralQualify(req)
      expect(res.status).toBe(200)
      expect(mockService.qualifyReferral).toHaveBeenCalledWith({
        organizationId: 'org_pilot_studio',
        referralCode: 'FRIEND50',
        newCustomerId: 'cust_new_1',
        idempotencyKey: 'idem_q1',
      })
    })
  })

  // -------------------------------------------------------------
  // 5. AI Assistant Endpoints
  // -------------------------------------------------------------
  describe('AI Assistant Endpoints (/api/ai/*)', () => {
    it('AI-01: POST /api/ai/marketing-copy rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/ai/marketing-copy', {
        method: 'POST',
        body: JSON.stringify({ prompt: 'Weekend special discount' }),
      })
      const res = await postAiMarketingCopy(req)
      expect(res.status).toBe(401)
    })

    it('AI-02: POST /api/ai/marketing-copy requires marketing.write permission', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      const mockAi = { generateMarketingCopy: vi.fn().mockResolvedValue({ text: 'Generated Copy' }) }
      vi.mocked(createAiService).mockReturnValue(mockAi as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/ai/marketing-copy', {
        method: 'POST',
        body: JSON.stringify({ campaignName: 'Weekend Special', discountPercent: 20 }),
      })
      const res = await postAiMarketingCopy(req)
      expect(res.status).toBe(200)
      expect(requirePermission).toHaveBeenCalledWith('usr_staff', 'org_pilot_studio', 'marketing.write')
    })

    it('AI-03: POST /api/ai/report-insights requires analytics.read and rejects client-supplied metrics', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/ai/report-insights', {
        method: 'POST',
        body: JSON.stringify({ reportType: 'revenue', data: { total: 1000000 } }),
      })
      const res = await postAiReportInsights(req)
      expect(res.status).toBe(400)
      expect(requirePermission).toHaveBeenCalledWith('usr_staff', 'org_pilot_studio', 'analytics.read')
    })
  })

  // -------------------------------------------------------------
  // 6. Global Search
  // -------------------------------------------------------------
  describe('Global Search (/api/search)', () => {
    it('SEARCH-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/search?q=yoga')
      const res = await getGlobalSearch(req)
      expect(res.status).toBe(401)
    })

    it('SEARCH-02: Rejects user who is not a member of the organization with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_outsider' } } as any)
      vi.mocked(getUserPermissions).mockResolvedValue([]) // Non-member has empty permissions

      const req = new NextRequest('http://pilot.localhost:4000/api/search?q=yoga')
      const res = await getGlobalSearch(req)
      expect(res.status).toBe(403)
    })

    it('SEARCH-03: Allows active tenant member with 200 and tenant-scoped search', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_member' } } as any)
      vi.mocked(getUserPermissions).mockResolvedValue(['class.read', 'student.read'])
      const mockSearch = {
        search: vi.fn().mockResolvedValue([
          { type: 'class', id: 'cls_1', title: 'Hatha Yoga', organizationId: 'org_pilot_studio' },
        ]),
      }
      vi.mocked(createSearchService).mockReturnValue(mockSearch as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/search?q=yoga&limit=10')
      const res = await getGlobalSearch(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.data[0].id).toBe('cls_1')
      expect(mockSearch.search).toHaveBeenCalledWith('org_pilot_studio', 'yoga', { limit: 10, types: undefined })
    })
  })
})
