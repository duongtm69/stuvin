import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { dbMock, createdMessages } = vi.hoisted(() => {
  const messages: any[] = []
  const db = {
    customerProfile: {
      findMany: vi.fn().mockResolvedValue([
        { organizationId: 'org_studio_1' },
        { organizationId: 'org_studio_2' },
      ]),
      findFirst: vi.fn().mockResolvedValue({
        id: 'cust_profile_deep_1',
        organizationId: 'org_studio_1',
        userId: 'usr_cust_deep_1',
        fullName: 'Deep Test Customer',
        email: 'deep@stuvin.local',
      }),
      create: vi.fn(),
    },
    inboxConversation: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'conv_deep_1',
        organizationId: 'org_studio_1',
        subjectType: 'CUSTOMER',
        subjectId: 'cust_profile_deep_1',
        channel: 'IN_APP',
        status: 'OPEN',
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    inboxMessage: {
      findFirst: vi.fn().mockImplementation(({ where }) => {
        return (
          messages.find(
            (m) =>
              m.organizationId === where.organizationId &&
              m.idempotencyKey === where.idempotencyKey,
          ) || null
        )
      }),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockImplementation(({ data }) => {
        // Enforce DB unique constraint on [organizationId, idempotencyKey]
        const duplicate = messages.find(
          (m) =>
            m.organizationId === data.organizationId &&
            m.idempotencyKey === data.idempotencyKey,
        )
        if (duplicate) {
          const err: any = new Error('Unique constraint failed on the fields: (`organizationId`,`idempotencyKey`)')
          err.code = 'P2002'
          throw err
        }
        const newMsg = {
          id: `msg_deep_${messages.length + 1}`,
          ...data,
          createdAt: new Date(),
        }
        messages.push(newMsg)
        return newMsg
      }),
    },
    inboxParticipant: { create: vi.fn() },
    inboxConversationEvent: { create: vi.fn() },
    $transaction: vi.fn(async (fn) => {
      if (typeof fn === 'function') {
        return fn(db)
      }
      return fn
    }),
  }
  return { dbMock: db, createdMessages: messages }
})

vi.mock('@stuvin/db', () => ({
  prisma: dbMock,
  platformPrisma: dbMock,
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => ({
        user: { id: 'usr_cust_deep_1', name: 'Deep Test Customer', email: 'deep@stuvin.local' },
      })),
    },
  },
}))

describe('Phase C5: High-Concurrency & Boundary Idempotency Deep Certification', () => {
  beforeEach(() => {
    createdMessages.length = 0
    vi.clearAllMocks()
  })

  it('Sequential Replay: exactly 1 canonical message created across multiple repeated requests', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const clientKey = 'seq_client_key_999'
    const body = {
      organizationId: 'org_studio_1',
      message: 'Hello, testing sequential duplicate submissions',
      clientMessageId: clientKey,
    }

    const responses = []
    for (let i = 0; i < 5; i++) {
      const req = new NextRequest('http://localhost:4000/api/customer/messages', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      responses.push(await POST(req))
    }

    expect(createdMessages.length).toBe(1)
    expect(responses[0]?.status).toBe(201)
    for (let i = 1; i < 5; i++) {
      expect(responses[i]?.status).toBe(200)
      const json = await responses[i]!.json()
      expect(json.isDuplicate).toBe(true)
      expect(json.message.id).toBe(createdMessages[0]!.id)
    }
  })

  it('Massive Concurrency: handles 2, 10, 25, and 50 concurrent duplicate submissions with zero duplication', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const concurrencyTiers = [2, 10, 25, 50]

    for (const tier of concurrencyTiers) {
      createdMessages.length = 0 // reset between tiers
      const sharedKey = `race_tier_${tier}_key`
      const body = {
        organizationId: 'org_studio_1',
        message: `High concurrency stress tier ${tier}`,
        clientMessageId: sharedKey,
      }

      const requests = Array.from({ length: tier }, () =>
        new NextRequest('http://localhost:4000/api/customer/messages', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      )

      const results = await Promise.all(requests.map((r) => POST(r)))

      // TARGET: Exactly 1 canonical message exists in DB
      expect(createdMessages.length).toBe(1)

      const parsed = await Promise.all(results.map((r) => r.json()))
      const ids = new Set(parsed.map((p) => p.message.id))
      expect(ids.size).toBe(1) // All returned responses point to the same message
      expect(ids.has(createdMessages[0].id)).toBe(true)
    }
  })

  it('Delayed Retry Integrity: verifies stable client key is NOT expired by the 15-second window', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const stableClientKey = 'stable_user_uuid_long_term'
    const body = {
      organizationId: 'org_studio_1',
      message: 'Persistent client key message',
      clientMessageId: stableClientKey,
    }

    // Initial submission at T=0
    const req0 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const res0 = await POST(req0)
    expect(res0.status).toBe(201)
    expect(createdMessages.length).toBe(1)

    // Simulate clock advancement by 30 seconds (past the 15s fallback window)
    const originalNow = Date.now
    try {
      Date.now = () => originalNow() + 30000 // +30 seconds

      const req30s = new NextRequest('http://localhost:4000/api/customer/messages', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      const res30s = await POST(req30s)
      expect(res30s.status).toBe(200)
      const json30s = await res30s.json()
      expect(json30s.isDuplicate).toBe(true)

      // CRITICAL PROOF: Exactly 1 canonical message exists.
      // Stable client key is NOT evicted or ignored because 15 seconds elapsed!
      expect(createdMessages.length).toBe(1)
      expect(json30s.message.id).toBe(createdMessages[0].id)
    } finally {
      Date.now = originalNow
    }
  })

  it('Cross-Tenant Dedup Collision Prevention: identical key across two studios creates two independent records', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const collisionCandidateKey = 'same_client_uuid_in_two_studios'

    // First studio
    const reqOrg1 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: 'org_studio_1',
        message: 'Message for Studio 1',
        clientMessageId: collisionCandidateKey,
      }),
    })
    const resOrg1 = await POST(reqOrg1)
    expect(resOrg1.status).toBe(201)

    // Second studio
    dbMock.customerProfile.findFirst.mockResolvedValueOnce({
      id: 'cust_profile_deep_2',
      organizationId: 'org_studio_2',
      userId: 'usr_cust_deep_1',
      fullName: 'Deep Test Customer',
      email: 'deep@stuvin.local',
    })
    dbMock.inboxConversation.findFirst.mockResolvedValueOnce({
      id: 'conv_deep_2',
      organizationId: 'org_studio_2',
      subjectType: 'CUSTOMER',
      subjectId: 'cust_profile_deep_2',
      channel: 'IN_APP',
      status: 'OPEN',
    })

    const reqOrg2 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: 'org_studio_2',
        message: 'Message for Studio 2',
        clientMessageId: collisionCandidateKey,
      }),
    })
    const resOrg2 = await POST(reqOrg2)
    expect(resOrg2.status).toBe(201)

    // Both messages exist independently scoped to their respective tenants!
    expect(createdMessages.length).toBe(2)
    expect(createdMessages[0]!.organizationId).toBe('org_studio_1')
    expect(createdMessages[1]!.organizationId).toBe('org_studio_2')
  })
})
