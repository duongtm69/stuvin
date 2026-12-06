import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET as getOrgRoute, PATCH as patchOrgRoute } from '../app/api/organization/route'
import { POST as postOnboardingRoute } from '../app/api/dashboard/onboarding/route'
import { auth, requirePermission, ForbiddenError } from '@stuvin/auth'
import { requireTenant } from '../lib/tenant'
import { createOrganizationService } from '../lib/service-factory'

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
  getUserWorkspaceContext: vi.fn().mockResolvedValue({ workspaces: [] }),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(perm: string) {
      super(`Permission denied: "${perm}" required`)
      this.name = 'ForbiddenError'
    }
  },
}))

vi.mock('../lib/service-factory', () => ({
  createOrganizationService: vi.fn(),
}))

describe('Wave 2C-1 Organization & Onboarding Service Delegation Suite', () => {
  const tenantCtx = {
    organizationId: 'org_pilot',
    slug: 'pilot',
    name: 'Pilot Studio',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
  }

  const mockOrgService = {
    getOrganization: vi.fn(),
    updateOrganization: vi.fn(),
    updateOnboardingSettings: vi.fn(),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireTenant).mockResolvedValue(tenantCtx)
    vi.mocked(createOrganizationService).mockReturnValue(mockOrgService as any)
  })

  describe('GET /api/organization', () => {
    it('ORG-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/organization')
      const res = await getOrgRoute(req)
      expect(res.status).toBe(401)
    })

    it('ORG-02: Rejects user without org.settings.read with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_no_perm' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('org.settings.read'))
      const req = new NextRequest('http://pilot.localhost:4000/api/organization')
      const res = await getOrgRoute(req)
      expect(res.status).toBe(403)
    })

    it('ORG-03: Delegates read to OrganizationService with trusted organizationId', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockOrgService.getOrganization.mockResolvedValue({
        id: 'org_pilot',
        name: 'Pilot Studio',
        currency: 'VND',
      })

      const req = new NextRequest('http://pilot.localhost:4000/api/organization')
      const res = await getOrgRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.data.id).toBe('org_pilot')
      expect(mockOrgService.getOrganization).toHaveBeenCalledWith('org_pilot')
    })
  })

  describe('PATCH /api/organization', () => {
    it('ORG-04: Rejects unauthenticated update with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/organization', {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Renamed Studio' }),
      })
      const res = await patchOrgRoute(req)
      expect(res.status).toBe(401)
    })

    it('ORG-05: Rejects user without org.settings.write with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('org.settings.write'))
      const req = new NextRequest('http://pilot.localhost:4000/api/organization', {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Renamed Studio' }),
      })
      const res = await patchOrgRoute(req)
      expect(res.status).toBe(403)
    })

    it('ORG-06: Delegates update to OrganizationService with actorId and organizationId', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockOrgService.updateOrganization.mockResolvedValue({
        id: 'org_pilot',
        name: 'Renamed Studio',
        currency: 'USD',
      })

      const req = new NextRequest('http://pilot.localhost:4000/api/organization', {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Renamed Studio', currency: 'USD' }),
      })
      const res = await patchOrgRoute(req)
      expect(res.status).toBe(200)
      expect(mockOrgService.updateOrganization).toHaveBeenCalledWith('org_pilot', 'usr_owner', {
        name: 'Renamed Studio',
        currency: 'USD',
      })
    })
  })

  describe('POST /api/dashboard/onboarding', () => {
    it('ONB-01: Rejects unauthenticated request with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/onboarding', {
        method: 'POST',
        body: JSON.stringify({ zoomConnected: true }),
      })
      const res = await postOnboardingRoute(req)
      expect(res.status).toBe(401)
    })

    it('ONB-02: Rejects user without org.settings.write with 403', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_staff' } } as any)
      vi.mocked(requirePermission).mockRejectedValue(new ForbiddenError('org.settings.write'))
      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/onboarding', {
        method: 'POST',
        body: JSON.stringify({ zoomConnected: true }),
      })
      const res = await postOnboardingRoute(req)
      expect(res.status).toBe(403)
    })

    it('ONB-03: Delegates onboarding updates to OrganizationService', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_owner' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
      mockOrgService.updateOnboardingSettings.mockResolvedValue({
        zoomConnected: true,
        taxConfigured: true,
      })

      const req = new NextRequest('http://pilot.localhost:4000/api/dashboard/onboarding', {
        method: 'POST',
        body: JSON.stringify({ zoomConnected: true, taxConfigured: true }),
      })
      const res = await postOnboardingRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.onboarding.zoomConnected).toBe(true)
      expect(mockOrgService.updateOnboardingSettings).toHaveBeenCalledWith('org_pilot', {
        zoomConnected: true,
        taxConfigured: true,
      })
    })
  })
})
