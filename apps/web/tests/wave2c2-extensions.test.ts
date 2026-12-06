import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET as getScheduleRoute } from '../app/api/schedule/route'
import { GET as getDashboardKpisRoute } from '../app/api/analytics/dashboard-kpis/route'
import { GET as getPoliciesRoute, PUT as putPoliciesRoute } from '../app/api/organization/policies/route'
import { GET as getVietQRRoute } from '../app/api/finance/vietqr/route'
import { auth, requirePermission, ForbiddenError } from '@stuvin/auth'
import { requireTenant } from '../lib/tenant'
import {
  createClassService,
  createAnalyticsService,
  createOrganizationService,
  createFinanceService,
} from '../lib/service-factory'

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('../lib/tenant', () => ({
  requireTenant: vi.fn(),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
  requirePermission: vi.fn(),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(perm: string) {
      super(`Permission denied: "${perm}" required`)
      this.name = 'ForbiddenError'
    }
  },
}))

vi.mock('../lib/service-factory', () => ({
  createClassService: vi.fn(),
  createAnalyticsService: vi.fn(),
  createOrganizationService: vi.fn(),
  createFinanceService: vi.fn(),
}))

vi.mock('@stuvin/db', () => ({
  withTenantContext: vi.fn(async (_organizationId, callback) => callback({})),
  createTenantDb: vi.fn(() => ({
    paymentProviderAccount: {
      findFirst: vi.fn().mockResolvedValue({
        bankAccount: '123456789',
        bankCode: '970422',
        isActive: true,
      }),
    },
    organization: {
      findUnique: vi.fn().mockResolvedValue({
        name: 'Pilot Studio',
        settings: {
          finance: {
            bankAccount: '123456789',
            bankCode: '970422',
            accountName: 'STUDIO',
          },
        },
      }),
    },
  })),
}))

describe('Wave 2C-2 Existing Service Extensions Suite', () => {
  const tenantCtx = {
    organizationId: 'org_pilot',
    slug: 'pilot',
    name: 'Pilot Studio',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
  }

  const mockClassService = {
    getCalendarSchedule: vi.fn(),
  }

  const mockAnalyticsService = {
    getDashboardKpis: vi.fn(),
  }

  const mockOrgService = {
    getPolicies: vi.fn(),
    updatePolicies: vi.fn(),
  }

  const mockFinanceService = {
    getInvoiceForVietQR: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireTenant).mockResolvedValue(tenantCtx)
    vi.mocked(createClassService).mockReturnValue(mockClassService as any)
    vi.mocked(createAnalyticsService).mockReturnValue(mockAnalyticsService as any)
    vi.mocked(createOrganizationService).mockReturnValue(mockOrgService as any)
    vi.mocked(createFinanceService).mockReturnValue(mockFinanceService as any)
  })

  // A. Schedule
  describe('GET /api/schedule', () => {
    it('SCH-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/schedule')
      const res = await getScheduleRoute(req)
      expect(res.status).toBe(401)
    })

    it('SCH-02: Rejects user without class.read with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_no_perm' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('class.read'))
      const req = new NextRequest('http://pilot.localhost:4000/api/schedule')
      const res = await getScheduleRoute(req)
      expect(res.status).toBe(403)
    })

    it('SCH-03: Delegates schedule lookup to ClassService with tenant-scoped context', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff', role: 'STAFF' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockClassService.getCalendarSchedule.mockResolvedValue([
        { id: 'sess_1', className: 'Yoga Flow', startsAt: new Date() },
      ])

      const req = new NextRequest('http://pilot.localhost:4000/api/schedule?date=TODAY&limit=5')
      const res = await getScheduleRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.data.length).toBe(1)
      expect(mockClassService.getCalendarSchedule).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org_pilot', userId: 'usr_staff' }),
        expect.objectContaining({ date: 'TODAY', limit: 5 }),
      )
    })
  })

  // B. Analytics Dashboard KPIs
  describe('GET /api/analytics/dashboard-kpis', () => {
    it('KPI-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/dashboard-kpis')
      const res = await getDashboardKpisRoute(req)
      expect(res.status).toBe(401)
    })

    it('KPI-02: Rejects user without analytics.read with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_no_perm' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('analytics.read'))
      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/dashboard-kpis')
      const res = await getDashboardKpisRoute(req)
      expect(res.status).toBe(403)
    })

    it('KPI-03: Delegates calculation with a transaction authorizer; currency is resolved by the domain', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_manager' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockAnalyticsService.getDashboardKpis.mockResolvedValue({
        kpis: { todayRevenue: '500000', todayBookings: 12, currency: 'VND' },
        sevenDaysRevenue: [],
        recentActivities: [],
        staffTasks: [],
      })

      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/dashboard-kpis')
      const res = await getDashboardKpisRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.data.kpis.todayRevenue).toBe('500000')
      expect(mockAnalyticsService.getDashboardKpis).toHaveBeenCalledWith('org_pilot', expect.any(Function))
      const authorize = mockAnalyticsService.getDashboardKpis.mock.calls[0]![1]
      const transaction = {}
      await authorize(transaction)
      expect(requirePermission).toHaveBeenLastCalledWith('usr_manager', 'org_pilot', 'analytics.read', transaction)
    })
  })

  // C. Organization Policies
  describe('Organization Policies (/api/organization/policies)', () => {
    it('POL-01: Rejects GET without org.settings.read with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_no_perm' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('org.settings.read'))
      const res = await getPoliciesRoute()
      expect(res.status).toBe(403)
    })

    it('POL-02: Delegates GET policies to OrganizationService', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockOrgService.getPolicies.mockResolvedValue({
        freezePolicy: { enabled: true, maxPauseMonths: 3 },
        cancellationPolicy: { lateCancelCutoffHours: 2 },
      })

      const res = await getPoliciesRoute()
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.freezePolicy.enabled).toBe(true)
      expect(mockOrgService.getPolicies).toHaveBeenCalledWith('org_pilot')
    })

    it('POL-03: Delegates PUT policies to OrganizationService', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockOrgService.updatePolicies.mockResolvedValue({
        freezePolicy: { enabled: false },
      })

      const req = new NextRequest('http://pilot.localhost:4000/api/organization/policies', {
        method: 'PUT',
        body: JSON.stringify({ freezePolicy: { enabled: false } }),
      })
      const res = await putPoliciesRoute(req)
      expect(res.status).toBe(200)
      expect(mockOrgService.updatePolicies).toHaveBeenCalledWith('org_pilot', {
        freezePolicy: { enabled: false },
      })
    })
  })

  // D. VietQR Invoice Lookup
  describe('GET /api/finance/vietqr', () => {
    it('VQR-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/finance/vietqr?invoiceId=inv_1')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(401)
    })

    it('VQR-02: Rejects user without finance.read with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_no_perm' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('finance.read'))
      const req = new NextRequest('http://pilot.localhost:4000/api/finance/vietqr?invoiceId=inv_1')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(403)
    })

    it('VQR-03: Returns 404 when invoice belongs to another tenant', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockFinanceService.getInvoiceForVietQR.mockResolvedValue(null) // Cross-tenant invoice returns null

      const req = new NextRequest('http://pilot.localhost:4000/api/finance/vietqr?invoiceId=inv_cross_tenant')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(404)
      const json = await res.json()
      expect(json.code).toBe('INVOICE_NOT_FOUND')
      expect(mockFinanceService.getInvoiceForVietQR).toHaveBeenCalledWith('org_pilot', 'inv_cross_tenant')
    })

    it('VQR-04: Returns invoice and QR URL when invoice exists for tenant', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockFinanceService.getInvoiceForVietQR.mockResolvedValue({
        id: 'inv_1',
        amount: 250000,
        currency: 'VND',
        description: 'Yoga pass',
        status: 'PENDING',
        paymentCode: 'STVYOGA123',
        paidAt: null,
      })

      const req = new NextRequest(
        'http://pilot.localhost:4000/api/finance/vietqr?invoiceId=inv_1&bankCode=970422&bankAccount=123456789&accountName=STUDIO',
      )
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.invoice.id).toBe('inv_1')
      expect(json.paymentCode).toBe('STVYOGA123')
      expect(json.qrUrl).toBeTruthy()
    })
  })
})
