import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { ForbiddenError } from '@stuvin/auth'

// Mock tenant context
let currentTenant: { organizationId: string; slug: string; name: string; timezone: string; currency: string; planTier: string } | null = {
  organizationId: 'org_a',
  slug: 'studio-a',
  name: 'Studio A',
  timezone: 'Asia/Ho_Chi_Minh',
  currency: 'VND',
  planTier: 'PRO',
}

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => {
    if (!currentTenant) {
      throw new Error('Tenant context required but not found.')
    }
    return currentTenant
  }),
  getTenantContext: vi.fn(async () => currentTenant),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

// Mock Auth
let currentSession: { user: { id: string; role?: string } } | null = {
  user: { id: 'usr_owner_a', role: 'OWNER' },
}

let userPermissions: string[] = ['org.settings.read', 'org.settings.write']

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => currentSession),
    },
  },
  requirePermission: vi.fn(async (_userId: string, orgId: string, permKey: string) => {
    if (orgId !== 'org_a') {
      throw new ForbiddenError(permKey)
    }
    if (!userPermissions.includes(permKey)) {
      throw new ForbiddenError(permKey)
    }
  }),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(perm: string) {
      super(`Permission denied: "${perm}" required`)
      this.name = 'ForbiddenError'
    }
  },
}))

// Mock Services
const mockCustomDomainService = {
  listDomains: vi.fn(),
  addDomain: vi.fn(),
  deleteDomain: vi.fn(),
  verifyDomain: vi.fn(),
}

const mockTenantExportService = {
  exportData: vi.fn(),
}

vi.mock('@/lib/service-factory', () => ({
  createCustomDomainService: vi.fn(() => mockCustomDomainService),
  createTenantExportService: vi.fn(() => mockTenantExportService),
  createOrganizationService: vi.fn(),
}))

import { GET as exportRoute } from '../app/api/organization/export/route'
import { GET as listDomainsRoute, POST as addDomainRoute } from '../app/api/organization/custom-domains/route'
import { DELETE as deleteDomainRoute } from '../app/api/organization/custom-domains/[id]/route'
import { POST as verifyDomainRoute } from '../app/api/organization/custom-domains/[id]/verify/route'

describe('Organization & Custom Domains Tenant Boundary Security Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentTenant = {
      organizationId: 'org_a',
      slug: 'studio-a',
      name: 'Studio A',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'PRO',
    }
    currentSession = { user: { id: 'usr_owner_a', role: 'OWNER' } }
    userPermissions = ['org.settings.read', 'org.settings.write']
  })

  // TEST 1: Unauthenticated request -> rejected (401)
  describe('TEST 1: Unauthenticated Requests (401)', () => {
    beforeEach(() => {
      currentSession = null
    })

    it('rejects GET /api/organization/export without session', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/export')
      const res = await exportRoute(req)
      expect(res.status).toBe(401)
      const json = await res.json()
      expect(json.error).toBe('Unauthorized')
    })

    it('rejects GET /api/organization/custom-domains without session', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains')
      const res = await listDomainsRoute(req)
      expect(res.status).toBe(401)
    })

    it('rejects POST /api/organization/custom-domains without session', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains', {
        method: 'POST',
        body: JSON.stringify({ domain: 'dance.studio-a.com' }),
      })
      const res = await addDomainRoute(req)
      expect(res.status).toBe(401)
    })

    it('rejects DELETE /api/organization/custom-domains/[id] without session', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains/dom_1', {
        method: 'DELETE',
      })
      const res = await deleteDomainRoute(req, { params: Promise.resolve({ id: 'dom_1' }) })
      expect(res.status).toBe(401)
    })

    it('rejects POST /api/organization/custom-domains/[id]/verify without session', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains/dom_1/verify', {
        method: 'POST',
      })
      const res = await verifyDomainRoute(req, { params: Promise.resolve({ id: 'dom_1' }) })
      expect(res.status).toBe(401)
    })
  })

  // TEST 2 & 6: Authenticated User A -> Organization A -> allowed (200/201)
  describe('TEST 2 & 6: Valid Authorized User in Org A (Success)', () => {
    it('allows GET /api/organization/export for authorized user', async () => {
      mockTenantExportService.exportData.mockResolvedValueOnce({
        content: 'Name,Email\nJohn,john@example.com',
        contentType: 'text/csv; charset=utf-8',
        filename: 'export.csv',
      })

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/export?entity=students&format=csv')
      const res = await exportRoute(req)
      expect(res.status).toBe(200)
      expect(res.headers.get('Content-Type')).toContain('text/csv')
      expect(mockTenantExportService.exportData).toHaveBeenCalledWith('org_a', 'students', 'csv')
    })

    it('allows GET /api/organization/custom-domains for authorized user', async () => {
      mockCustomDomainService.listDomains.mockResolvedValueOnce([
        { id: 'dom_1', domain: 'dance.studio-a.com', status: 'ACTIVE' },
      ])

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains')
      const res = await listDomainsRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.data).toHaveLength(1)
      expect(mockCustomDomainService.listDomains).toHaveBeenCalledWith('org_a')
    })

    it('allows POST /api/organization/custom-domains for authorized user', async () => {
      mockCustomDomainService.addDomain.mockResolvedValueOnce({
        id: 'dom_1',
        domain: 'portal.studio-a.com',
        status: 'PENDING_VERIFICATION',
      })

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains', {
        method: 'POST',
        body: JSON.stringify({ domain: 'portal.studio-a.com' }),
      })
      const res = await addDomainRoute(req)
      expect(res.status).toBe(201)
      expect(mockCustomDomainService.addDomain).toHaveBeenCalledWith('org_a', 'portal.studio-a.com')
    })

    it('allows DELETE /api/organization/custom-domains/[id] for authorized user', async () => {
      mockCustomDomainService.deleteDomain.mockResolvedValueOnce(undefined)

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains/dom_1', {
        method: 'DELETE',
      })
      const res = await deleteDomainRoute(req, { params: Promise.resolve({ id: 'dom_1' }) })
      expect(res.status).toBe(200)
      expect(mockCustomDomainService.deleteDomain).toHaveBeenCalledWith('org_a', 'dom_1')
    })

    it('allows POST /api/organization/custom-domains/[id]/verify for authorized user', async () => {
      mockCustomDomainService.verifyDomain.mockResolvedValueOnce({
        success: true,
        message: 'Verified',
        domain: { id: 'dom_1', status: 'ACTIVE' },
      })

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains/dom_1/verify', {
        method: 'POST',
      })
      const res = await verifyDomainRoute(req, { params: Promise.resolve({ id: 'dom_1' }) })
      expect(res.status).toBe(200)
      expect(mockCustomDomainService.verifyDomain).toHaveBeenCalledWith('org_a', 'dom_1')
    })
  })

  // TEST 3 & 4: Authenticated User A attempts access to Organization B -> Rejected (Forbidden 403)
  describe('TEST 3 & 4: Cross-Tenant Isolation (403 Forbidden)', () => {
    beforeEach(() => {
      currentTenant = {
        organizationId: 'org_b',
        slug: 'studio-b',
        name: 'Studio B',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'STARTER',
      }
    })

    it('rejects export attempt for Org B by user belonging to Org A', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/organization/export')
      const res = await exportRoute(req)
      expect(res.status).toBe(403)
      const json = await res.json()
      expect(json.code).toBe('FORBIDDEN')
      expect(mockTenantExportService.exportData).not.toHaveBeenCalled()
    })

    it('rejects listing custom domains of Org B by user from Org A', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/organization/custom-domains')
      const res = await listDomainsRoute(req)
      expect(res.status).toBe(403)
      expect(mockCustomDomainService.listDomains).not.toHaveBeenCalled()
    })

    it('rejects adding custom domain to Org B by user from Org A', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/organization/custom-domains', {
        method: 'POST',
        body: JSON.stringify({ domain: 'portal.studio-b.com' }),
      })
      const res = await addDomainRoute(req)
      expect(res.status).toBe(403)
      expect(mockCustomDomainService.addDomain).not.toHaveBeenCalled()
    })

    it('rejects deleting custom domain of Org B by user from Org A', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/organization/custom-domains/dom_b1', {
        method: 'DELETE',
      })
      const res = await deleteDomainRoute(req, { params: Promise.resolve({ id: 'dom_b1' }) })
      expect(res.status).toBe(403)
      expect(mockCustomDomainService.deleteDomain).not.toHaveBeenCalled()
    })

    it('rejects verifying custom domain of Org B by user from Org A', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/organization/custom-domains/dom_b1/verify', {
        method: 'POST',
      })
      const res = await verifyDomainRoute(req, { params: Promise.resolve({ id: 'dom_b1' }) })
      expect(res.status).toBe(403)
      expect(mockCustomDomainService.verifyDomain).not.toHaveBeenCalled()
    })
  })

  // TEST 5: Authenticated User without appropriate permission -> Rejected (403)
  describe('TEST 5: Permission RBAC Checks (403 Forbidden)', () => {
    it('rejects export if user lacks org.settings.read permission', async () => {
      userPermissions = ['student.read'] // Missing org.settings.read

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/export')
      const res = await exportRoute(req)
      expect(res.status).toBe(403)
      expect(mockTenantExportService.exportData).not.toHaveBeenCalled()
    })

    it('rejects adding domain if user has org.settings.read but lacks org.settings.write', async () => {
      userPermissions = ['org.settings.read'] // Read-only

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains', {
        method: 'POST',
        body: JSON.stringify({ domain: 'dance.studio-a.com' }),
      })
      const res = await addDomainRoute(req)
      expect(res.status).toBe(403)
      expect(mockCustomDomainService.addDomain).not.toHaveBeenCalled()
    })

    it('rejects deleting domain if user lacks org.settings.write', async () => {
      userPermissions = ['org.settings.read'] // Read-only

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains/dom_1', {
        method: 'DELETE',
      })
      const res = await deleteDomainRoute(req, { params: Promise.resolve({ id: 'dom_1' }) })
      expect(res.status).toBe(403)
      expect(mockCustomDomainService.deleteDomain).not.toHaveBeenCalled()
    })
  })

  // TEST 7: Custom domain verify cannot trigger verification for another tenant's domain
  describe('TEST 7: Domain Verification Isolation', () => {
    it('always passes the authenticated tenant organizationId to domain service', async () => {
      mockCustomDomainService.verifyDomain.mockRejectedValueOnce(
        new Error('DOMAIN_NOT_FOUND: Không tìm thấy cấu hình tên miền.')
      )

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/custom-domains/dom_belonging_to_b/verify', {
        method: 'POST',
      })
      const res = await verifyDomainRoute(req, { params: Promise.resolve({ id: 'dom_belonging_to_b' }) })
      
      expect(mockCustomDomainService.verifyDomain).toHaveBeenCalledWith('org_a', 'dom_belonging_to_b')
      expect(res.status).toBe(404)
    })
  })
})
