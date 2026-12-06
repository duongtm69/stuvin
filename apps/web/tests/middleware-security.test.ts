/**
 * apps/web/tests/middleware-security.test.ts
 *
 * Regression test for Middleware Header Injection & Spoofing Defense.
 * Ensures client-supplied x-org-* headers are unconditionally stripped,
 * preventing tenant context bypass attacks on both root domain and subdomains.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { middleware, invalidateSlugCache } from '../proxy'
import { prisma } from '@stuvin/db'

// Mock Prisma
vi.mock('@stuvin/db', () => {
  const prisma = {
    organization: {
      findUnique: vi.fn(),
    },
  }
  return {
    prisma,
    platformPrisma: prisma,
  }
})

describe('Middleware Security — Header Injection Defense', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    invalidateSlugCache('studio1')
  })

  it('strips fake x-org-id header when client sends request to ROOT domain', async () => {
    const req = new NextRequest('http://localhost:4000/dashboard', {
      headers: {
        host: 'localhost:4000',
        'x-org-id': 'fake-hacked-org-id-999',
        'x-org-slug': 'fake-slug',
      },
    })

    const res = await middleware(req)

    // Inspect request headers passed downstream by NextResponse.next({ request: { headers } })
    const downstreamHeaders = res.headers.get('x-middleware-request-x-org-id') ??
      res.headers.get('x-org-id')

    // Expect fake x-org-id to be completely stripped (not present / null)
    expect(downstreamHeaders).toBeNull()
  })

  it('overwrites fake x-org-id header with trusted database org ID when request is to SUBDOMAIN', async () => {
    const REAL_ORG_ID = 'real_org_studio1_id'
    vi.mocked(prisma.organization.findUnique).mockResolvedValue({
      id: REAL_ORG_ID,
      slug: 'studio1',
      name: 'Dance Studio One',
      timezone: 'Asia/Ho_Chi_Minh',
      planTier: 'FREE',
    } as any)

    const req = new NextRequest('http://studio1.localhost:4000/dashboard', {
      headers: {
        host: 'studio1.localhost:4000',
        'x-org-id': 'ATTACKER_SPOOFED_ORG_ID',
        'x-org-slug': 'ATTACKER_SPOOFED_SLUG',
      },
    })

    const res = await middleware(req)

    // Next.js middleware passes modified request headers via x-middleware-request-x-org-id header in NextResponse
    const downstreamOrgId = res.headers.get('x-middleware-request-x-org-id')

    expect(downstreamOrgId).toBe(REAL_ORG_ID)
    expect(downstreamOrgId).not.toBe('ATTACKER_SPOOFED_ORG_ID')
  })
})
