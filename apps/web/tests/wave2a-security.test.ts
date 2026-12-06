import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST as processDuePost } from '../app/api/community/process-due/route'
import { GET as analyticsOverviewGet } from '../app/api/analytics/overview/route'
import { POST as analyticsSnapshotPost } from '../app/api/analytics/snapshot/route'
import { auth, requirePermission, ForbiddenError } from '@stuvin/auth'
import { requireTenant } from '../lib/tenant'
import { createCommunitySchedulerService, createAnalyticsService } from '../lib/service-factory'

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
  createCommunitySchedulerService: vi.fn(),
  createAnalyticsService: vi.fn(),
}))

describe('Wave 2A Authorization Hardening Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'test-secret-key-12345'
  })

  // -------------------------------------------------------------
  // 1. POST /api/community/process-due (Machine-to-Machine CRON)
  // -------------------------------------------------------------
  describe('POST /api/community/process-due (M2M CRON Secret)', () => {
    it('CRON-01: Rejects request with 401 when Authorization header is missing', async () => {
      const req = new NextRequest('http://localhost:4000/api/community/process-due', {
        method: 'POST',
      })
      const res = await processDuePost(req)
      expect(res.status).toBe(401)
      const data = await res.json()
      expect(data.error).toBe('Unauthorized')
    })

    it('CRON-02: Rejects request with 401 when Authorization header contains invalid token', async () => {
      const req = new NextRequest('http://localhost:4000/api/community/process-due', {
        method: 'POST',
        headers: {
          authorization: 'Bearer invalid-token-xyz',
        },
      })
      const res = await processDuePost(req)
      expect(res.status).toBe(401)
      const data = await res.json()
      expect(data.error).toBe('Unauthorized')
    })

    it('CRON-03: Allows request with 200 when valid CRON_SECRET is supplied via Bearer', async () => {
      const mockService = {
        processDuePosts: vi.fn().mockResolvedValue({ processed: 3, errors: 0 }),
      }
      vi.mocked(createCommunitySchedulerService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://localhost:4000/api/community/process-due', {
        method: 'POST',
        headers: {
          authorization: 'Bearer test-secret-key-12345',
          'x-worker-id': 'worker_test_1',
        },
      })

      const res = await processDuePost(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.data).toEqual({ processed: 3, errors: 0 })
      expect(mockService.processDuePosts).toHaveBeenCalledWith('worker_test_1', 50, 30000)
    })

    it('CRON-04: Allows request with 200 when valid CRON_SECRET is supplied via x-cron-secret header', async () => {
      const mockService = {
        processDuePosts: vi.fn().mockResolvedValue({ processed: 1, errors: 0 }),
      }
      vi.mocked(createCommunitySchedulerService).mockReturnValue(mockService as any)

      const req = new NextRequest('http://localhost:4000/api/community/process-due', {
        method: 'POST',
        headers: {
          'x-cron-secret': 'test-secret-key-12345',
        },
      })

      const res = await processDuePost(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.data).toEqual({ processed: 1, errors: 0 })
    })
  })

  // -------------------------------------------------------------
  // 2. GET /api/analytics/overview (Session + requirePermission)
  // -------------------------------------------------------------
  describe('GET /api/analytics/overview (RBAC)', () => {
    it('ANALYTICS-01: Returns 401 when session is missing', async () => {
      vi.mocked(requireTenant).mockResolvedValue({
        organizationId: 'org_pilot',
        slug: 'pilot',
        name: 'Pilot Studio',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'PRO',
      })
      vi.mocked(auth.api.getSession).mockResolvedValue(null)

      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/overview')
      const res = await analyticsOverviewGet(req)
      expect(res.status).toBe(401)
      const json = await res.json()
      expect(json.error).toBe('Unauthorized')
    })

    it('ANALYTICS-02: Returns 403 when user lacks analytics.read permission', async () => {
      vi.mocked(requireTenant).mockResolvedValue({
        organizationId: 'org_pilot',
        slug: 'pilot',
        name: 'Pilot Studio',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'PRO',
      })
      vi.mocked(auth.api.getSession).mockResolvedValue({
        user: { id: 'usr_no_permission' },
      } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('analytics.read'))

      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/overview')
      const res = await analyticsOverviewGet(req)
      expect(res.status).toBe(403)
      const json = await res.json()
      expect(json.code).toBe('FORBIDDEN')
    })

    it('ANALYTICS-03: Returns 200 with metrics when user has analytics.read permission', async () => {
      vi.mocked(requireTenant).mockResolvedValue({
        organizationId: 'org_pilot',
        slug: 'pilot',
        name: 'Pilot Studio',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'PRO',
      })
      vi.mocked(auth.api.getSession).mockResolvedValue({
        user: { id: 'usr_authorized' },
      } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)

      const mockAnalyticsService = {
        getDashboardMetrics: vi.fn().mockResolvedValue({
          totalRevenue: 50000000,
          activeStudents: 120,
          attendanceRate: 0.92,
        }),
      }
      vi.mocked(createAnalyticsService).mockReturnValue(mockAnalyticsService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/overview?from=2026-08-01&to=2026-08-20')
      const res = await analyticsOverviewGet(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.data.totalRevenue).toBe(50000000)
      expect(requirePermission).toHaveBeenCalledWith('usr_authorized', 'org_pilot', 'analytics.read')
    })
  })

  // -------------------------------------------------------------
  // 3. POST /api/analytics/snapshot (Session + requirePermission)
  // -------------------------------------------------------------
  describe('POST /api/analytics/snapshot (RBAC)', () => {
    it('SNAPSHOT-01: Returns 401 when session is missing', async () => {
      vi.mocked(requireTenant).mockResolvedValue({
        organizationId: 'org_pilot',
        slug: 'pilot',
        name: 'Pilot Studio',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'PRO',
      })
      vi.mocked(auth.api.getSession).mockResolvedValue(null)

      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/snapshot', {
        method: 'POST',
        body: JSON.stringify({ date: '2026-08-22' }),
      })
      const res = await analyticsSnapshotPost(req)
      expect(res.status).toBe(401)
    })

    it('SNAPSHOT-02: Returns 403 when user lacks analytics.read permission', async () => {
      vi.mocked(requireTenant).mockResolvedValue({
        organizationId: 'org_pilot',
        slug: 'pilot',
        name: 'Pilot Studio',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'PRO',
      })
      vi.mocked(auth.api.getSession).mockResolvedValue({
        user: { id: 'usr_no_permission' },
      } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('analytics.read'))

      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/snapshot', {
        method: 'POST',
        body: JSON.stringify({ date: '2026-08-22' }),
      })
      const res = await analyticsSnapshotPost(req)
      expect(res.status).toBe(403)
    })

    it('SNAPSHOT-03: Returns 201 when user has analytics.read permission', async () => {
      vi.mocked(requireTenant).mockResolvedValue({
        organizationId: 'org_pilot',
        slug: 'pilot',
        name: 'Pilot Studio',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'PRO',
      })
      vi.mocked(auth.api.getSession).mockResolvedValue({
        user: { id: 'usr_authorized' },
      } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)

      const mockAnalyticsService = {
        computeDailySnapshot: vi.fn().mockResolvedValue({
          id: 'snap_123',
          organizationId: 'org_pilot',
          date: '2026-08-22',
          totalRevenue: 15000000,
        }),
      }
      vi.mocked(createAnalyticsService).mockReturnValue(mockAnalyticsService as any)

      const req = new NextRequest('http://pilot.localhost:4000/api/analytics/snapshot', {
        method: 'POST',
        body: JSON.stringify({ date: '2026-08-22' }),
      })
      const res = await analyticsSnapshotPost(req)
      expect(res.status).toBe(201)
      const json = await res.json()
      expect(json.data.id).toBe('snap_123')
      expect(requirePermission).toHaveBeenCalledWith('usr_authorized', 'org_pilot', 'analytics.read')
    })
  })
})
