import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { extractStorageKeyFromUrl, deleteFromCloudflareR2, uploadToCloudflareR2 } from '@stuvin/media'
import { POST as postLogoRoute, DELETE as deleteLogoRoute } from '../app/api/organization/logo/route'
import { auth, requirePermission } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { platformPrisma as prisma, withTenantContext } from '@stuvin/db'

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
    constructor(perm: string) {
      super(`Permission denied: "${perm}" required`)
      this.name = 'ForbiddenError'
    }
  },
}))

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(),
}))

vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/db')>()
  return {
    ...actual,
    platformPrisma: {
      organization: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
    },
    withTenantContext: vi.fn(async (_orgId, fn) => {
      return await fn({
        organization: {
          update: vi.fn().mockResolvedValue({ id: 'org_test', logo: null }),
        },
      })
    }),
  }
})

vi.mock('@stuvin/redis', () => ({
  invalidateTenantCache: vi.fn(),
}))

vi.mock('@stuvin/media', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/media')>()
  return {
    ...actual,
    deleteFromCloudflareR2: vi.fn().mockResolvedValue({ success: true, key: 'mock-key', provider: 'cloudflare-r2' }),
    uploadToCloudflareR2: vi.fn().mockResolvedValue({
      url: 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-new.webp',
      key: 'logos/pusw/logo-new.webp',
      provider: 'cloudflare-r2',
    }),
  }
})

describe('Cloudflare R2 Logo Management Suite', () => {
  describe('extractStorageKeyFromUrl', () => {
    it('extracts key from R2 public URL (.r2.dev)', () => {
      const url = 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-1728400000.webp'
      expect(extractStorageKeyFromUrl(url)).toBe('logos/pusw/logo-1728400000.webp')
    })

    it('extracts key from direct R2 storage endpoint', () => {
      const url = 'https://stuvin-media.4abebf4372197efed82fcbabcf6e3b29.r2.cloudflarestorage.com/logos/pusw/logo-1728400000.webp'
      expect(extractStorageKeyFromUrl(url)).toBe('logos/pusw/logo-1728400000.webp')
    })

    it('extracts key from local uploads path', () => {
      const url = '/uploads/logos/pusw/logo-1728400000.webp'
      expect(extractStorageKeyFromUrl(url)).toBe('logos/pusw/logo-1728400000.webp')
    })

    it('returns direct key if already formatted', () => {
      expect(extractStorageKeyFromUrl('logos/pusw/logo-1728400000.webp')).toBe('logos/pusw/logo-1728400000.webp')
    })

    it('returns null for external third-party images', () => {
      expect(extractStorageKeyFromUrl('https://images.unsplash.com/photo-12345')).toBeNull()
      expect(extractStorageKeyFromUrl('https://example.com/avatar.png')).toBeNull()
    })

    it('returns null for empty or invalid values', () => {
      expect(extractStorageKeyFromUrl('')).toBeNull()
      expect(extractStorageKeyFromUrl(null)).toBeNull()
      expect(extractStorageKeyFromUrl(undefined)).toBeNull()
    })
  })

  describe('DELETE /api/organization/logo', () => {
    const tenantCtx = {
      organizationId: 'org_pusw',
      slug: 'pusw',
      name: 'PUSW Studio',
    }

    beforeEach(() => {
      vi.clearAllMocks()
      vi.mocked(requireTenant).mockResolvedValue(tenantCtx as any)
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_admin' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
    })

    it('deletes file from Cloudflare R2 when organization has a logo', async () => {
      const existingLogo = 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-123.webp'
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org_pusw',
        logo: existingLogo,
      } as any)

      const res = await deleteLogoRoute()
      expect(res.status).toBe(200)

      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.url).toBeNull()

      // Verifies Cloudflare R2 deletion was called with exact storage key
      expect(deleteFromCloudflareR2).toHaveBeenCalledWith({
        storageKey: 'logos/pusw/logo-123.webp',
      })

      // Verifies DB was updated within tenant context
      expect(withTenantContext).toHaveBeenCalledWith('org_pusw', expect.any(Function))
    })

    it('handles gracefully when no previous logo exists', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org_pusw',
        logo: null,
      } as any)

      const res = await deleteLogoRoute()
      expect(res.status).toBe(200)
      expect(deleteFromCloudflareR2).not.toHaveBeenCalled()
      expect(withTenantContext).toHaveBeenCalledWith('org_pusw', expect.any(Function))
    })

    it('rejects unauthenticated requests with 401', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null)
      const res = await deleteLogoRoute()
      expect(res.status).toBe(401)
      expect(deleteFromCloudflareR2).not.toHaveBeenCalled()
    })
  })

  describe('POST /api/organization/logo', () => {
    const tenantCtx = {
      organizationId: 'org_pusw',
      slug: 'pusw',
      name: 'PUSW Studio',
    }

    beforeEach(() => {
      vi.clearAllMocks()
      vi.mocked(requireTenant).mockResolvedValue(tenantCtx as any)
      vi.mocked(auth.api.getSession).mockResolvedValue({ user: { id: 'usr_admin' } } as any)
      vi.mocked(requirePermission).mockResolvedValue(undefined as any)
    })

    it('cleans up previous logo from R2 when replacing with a new one', async () => {
      const oldLogo = 'https://pub-7f62d99a9e4a4498baa254d75be64807.r2.dev/logos/pusw/logo-old.webp'
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org_pusw',
        logo: oldLogo,
      } as any)

      const file = new File(['fake-image-bytes'], 'logo.png', { type: 'image/png' })
      const formData = new FormData()
      formData.append('file', file)

      const req = new NextRequest('http://pusw.localhost:4000/api/organization/logo', {
        method: 'POST',
        body: formData,
      })

      const res = await postLogoRoute(req)
      expect(res.status).toBe(200)

      expect(uploadToCloudflareR2).toHaveBeenCalled()
      expect(deleteFromCloudflareR2).toHaveBeenCalledWith({
        storageKey: 'logos/pusw/logo-old.webp',
      })
    })
  })
})
