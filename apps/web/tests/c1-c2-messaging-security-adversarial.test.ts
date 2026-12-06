import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockState } = vi.hoisted(() => ({
  mockState: {
    tenantOrgId: 'org_studio_a',
    sessionUser: { id: 'usr_staff_1', role: 'STAFF' } as { id: string; role?: string } | null,
    userPermissions: ['inbox.read', 'inbox.reply', 'inbox.assign'] as string[],
  },
}))

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({
    organizationId: mockState.tenantOrgId,
    slug: 'studio-a',
    userId: mockState.sessionUser?.id,
  })),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...actual,
    auth: {
      api: {
        getSession: vi.fn(async () => {
          if (!mockState.sessionUser) return null
          return { user: mockState.sessionUser }
        }),
      },
    },
    getUserPermissions: vi.fn(async (_userId: string, orgId: string) => {
      if (orgId === mockState.tenantOrgId) {
        return mockState.userPermissions
      }
      return []
    }),
  }
})

vi.mock('@/lib/feature-flags', () => ({
  requireFeatureFlag: vi.fn().mockResolvedValue(true),
}))

const { dbMock, conversationServiceMock, messageServiceMock, deliveryServiceMock } = vi.hoisted(() => {
  const db = {
    customerProfile: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn() },
    lead: { findMany: vi.fn().mockResolvedValue([]) },
    instructorProfile: { findMany: vi.fn().mockResolvedValue([]) },
    staffProfile: { findMany: vi.fn().mockResolvedValue([]) },
    membership: { findFirst: vi.fn().mockResolvedValue(null) },
    inboxConversation: { findFirst: vi.fn(), findMany: vi.fn() },
    inboxMessage: { findFirst: vi.fn(), findMany: vi.fn() },
    emailDeliveryLog: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  }
  const convSvc = {
    listConversations: vi.fn(),
    getConversation: vi.fn(),
    updateStatus: vi.fn(),
    assignStaff: vi.fn(),
  }
  const msgSvc = {
    listMessages: vi.fn(),
    redactMessage: vi.fn(),
  }
  const delSvc = {
    reconcileDelivery: vi.fn(),
  }
  return {
    dbMock: db,
    conversationServiceMock: convSvc,
    messageServiceMock: msgSvc,
    deliveryServiceMock: delSvc,
  }
})

vi.mock('@stuvin/db', () => ({
  prisma: dbMock,
  platformPrisma: dbMock,
  withTenantContext: vi.fn(async (_organizationId, callback) => callback(dbMock)),
}))

vi.mock('@/lib/service-factory', () => ({
  createInboxConversationService: vi.fn(() => conversationServiceMock),
  createInboxMessageService: vi.fn(() => messageServiceMock),
  createInboxDeliveryService: vi.fn(() => deliveryServiceMock),
}))

describe('Phase C1 & C2: Messaging Security & Adversarial Authentication Matrix', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockState.tenantOrgId = 'org_studio_a'
    mockState.sessionUser = { id: 'usr_staff_1', role: 'STAFF' }
    mockState.userPermissions = ['inbox.read', 'inbox.reply', 'inbox.assign']
  })

  describe('C1: Cross-Tenant Isolation Enforcement', () => {
    it('Studio A cannot list Studio B conversations even with spoofed searchParams, body, or headers', async () => {
      const { GET } = await import('@/app/api/inbox/conversations/route')

      conversationServiceMock.listConversations.mockResolvedValue({
        items: [],
        nextCursor: null,
      })

      // Attacker passes Studio B in URL query and spoofed header
      const req = new NextRequest('http://localhost:4000/api/inbox/conversations?organizationId=org_studio_b', {
        headers: {
          'x-organization-id': 'org_studio_b',
          'x-tenant-id': 'org_studio_b',
        },
      })

      const res = await GET(req)
      expect(res.status).toBe(200)

      // CRITICAL: Service MUST be called with authenticated tenant org_studio_a only!
      expect(conversationServiceMock.listConversations).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org_studio_a' }),
        expect.any(Object),
      )
    })

    it('prevents Studio A staff from mutating Studio B messages (cross-tenant redaction denial)', async () => {
      const { POST } = await import('@/app/api/inbox/messages/[id]/redact/route')

      // Grant inbox.redact to staff A in Studio A
      mockState.userPermissions = ['inbox.read', 'inbox.redact']

      // Service rejects when message belongs to Studio B
      messageServiceMock.redactMessage.mockRejectedValue(
        Object.assign(new Error('Message not found in tenant'), { statusCode: 404 }),
      )

      const req = new NextRequest('http://localhost:4000/api/inbox/messages/msg_studio_b_1/redact', {
        method: 'POST',
        body: JSON.stringify({ reason: 'Legal compliance' }),
      })

      const res = await POST(req, { params: Promise.resolve({ id: 'msg_studio_b_1' }) })
      expect(res.status).toBe(404)
      expect(messageServiceMock.redactMessage).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org_studio_a' }),
        'msg_studio_b_1',
        expect.any(Object),
      )
    })

    it('prevents unauthorized staff (e.g. FRONT_DESK) from redacting messages or reconciling deliveries', async () => {
      const { POST: redactPost } = await import('@/app/api/inbox/messages/[id]/redact/route')
      const { POST: reconcilePost } = await import('@/app/api/inbox/deliveries/[id]/reconcile/route')

      // Staff only has basic front desk permissions (no inbox.redact, no inbox.reconcile, no inbox.manage)
      mockState.userPermissions = ['inbox.read', 'inbox.reply', 'inbox.assign']

      const reqRedact = new NextRequest('http://localhost:4000/api/inbox/messages/msg_1/redact', {
        method: 'POST',
        body: JSON.stringify({ reason: 'Accidental leak' }),
      })
      const resRedact = await redactPost(reqRedact, { params: Promise.resolve({ id: 'msg_1' }) })
      expect(resRedact.status).toBe(403)

      const reqReconcile = new NextRequest('http://localhost:4000/api/inbox/deliveries/del_1/reconcile', {
        method: 'POST',
        body: JSON.stringify({ resolution: 'CONFIRMED_DELIVERED', note: 'Checked with client' }),
      })
      const resReconcile = await reconcilePost(reqReconcile, { params: Promise.resolve({ id: 'del_1' }) })
      expect(resReconcile.status).toBe(403)
    })
  })

  describe('C2: Authentication & Session Invariant Checks', () => {
    it('unconditionally rejects unauthenticated requests with 401 Unauthorized', async () => {
      const { GET } = await import('@/app/api/inbox/conversations/route')
      mockState.sessionUser = null // No session

      const req = new NextRequest('http://localhost:4000/api/inbox/conversations')
      const res = await GET(req)

      expect(res.status).toBe(401)
      expect(conversationServiceMock.listConversations).not.toHaveBeenCalled()
    })

    it('rejects access when user role or permissions have been revoked (missing inbox.read)', async () => {
      const { GET } = await import('@/app/api/inbox/conversations/route')
      mockState.userPermissions = [] // Revoked all permissions

      const req = new NextRequest('http://localhost:4000/api/inbox/conversations')
      const res = await GET(req)

      expect(res.status).toBe(403)
      expect(conversationServiceMock.listConversations).not.toHaveBeenCalled()
    })
  })
})
