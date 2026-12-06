import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { dbMock, createdMessages } = vi.hoisted(() => {
  const messages: any[] = []
  const db = {
    customerProfile: {
      findMany: vi.fn().mockResolvedValue([{ organizationId: 'org_test_1' }]),
      findFirst: vi.fn().mockResolvedValue({
        id: 'cust_profile_1',
        organizationId: 'org_test_1',
        userId: 'usr_cust_1',
        fullName: 'Test Customer',
        email: 'customer@stuvin.local',
      }),
      create: vi.fn(),
    },
    inboxConversation: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'conv_cust_1',
        organizationId: 'org_test_1',
        subjectType: 'CUSTOMER',
        subjectId: 'cust_profile_1',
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
        // Check uniqueness on [organizationId, idempotencyKey]
        const existing = messages.find(
          (m) =>
            m.organizationId === data.organizationId &&
            m.idempotencyKey === data.idempotencyKey,
        )
        if (existing) {
          const err: any = new Error('Unique constraint failed on the fields: (`organizationId`,`idempotencyKey`)')
          err.code = 'P2002'
          throw err
        }
        const newMsg = {
          id: `msg_${messages.length + 1}`,
          ...data,
          createdAt: new Date(),
        }
        messages.push(newMsg)
        return newMsg
      }),
    },
    inboxParticipant: {
      create: vi.fn(),
    },
    inboxConversationEvent: {
      create: vi.fn(),
    },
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
        user: { id: 'usr_cust_1', name: 'Test Customer', email: 'customer@stuvin.local' },
      })),
    },
  },
}))

describe('MSG-R1-001: Customer Inbound Message Idempotency & Deduplication', () => {
  beforeEach(() => {
    createdMessages.length = 0
    vi.clearAllMocks()
  })

  it('deduplicates rapid consecutive requests with same content within 15-second window', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const body = {
      organizationId: 'org_test_1',
      message: 'Hello, I would like to book a trial class.',
    }

    // First request
    const req1 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const res1 = await POST(req1)
    expect(res1.status).toBe(201)
    const json1 = await res1.json()
    expect(json1.success).toBe(true)
    expect(createdMessages.length).toBe(1)

    // Second request: retry 500ms later with same payload
    const req2 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const res2 = await POST(req2)
    expect(res2.status).toBe(200)
    const json2 = await res2.json()
    expect(json2.success).toBe(true)

    // CRITICAL: Exactly 1 message created in DB, no duplicate!
    expect(createdMessages.length).toBe(1)
    expect(json2.message.id).toBe(json1.message.id)
  })

  it('deduplicates when client provides explicit idempotencyKey / clientMessageId', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const clientKey = 'client_uuid_abc_123'
    const body = {
      organizationId: 'org_test_1',
      message: 'Can I cancel my class tomorrow?',
      clientMessageId: clientKey,
    }

    const req1 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const res1 = await POST(req1)
    expect(res1.status).toBe(201)

    const req2 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const res2 = await POST(req2)
    expect(res2.status).toBe(200)

    expect(createdMessages.length).toBe(1)
  })

  it('handles concurrent identical submissions returning exactly one canonical message', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const body = {
      organizationId: 'org_test_1',
      message: 'Concurrent message race test',
      clientMessageId: 'concurrent_race_key_1',
    }

    const reqA = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    const reqB = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify(body),
    })

    const [resA, resB] = await Promise.all([POST(reqA), POST(reqB)])
    const jsonA = await resA.json()
    const jsonB = await resB.json()

    expect(createdMessages.length).toBe(1)
    expect(jsonA.success).toBe(true)
    expect(jsonB.success).toBe(true)
    const idA = jsonA.message?.id
    const idB = jsonB.message?.id
    expect(idA).toBe(idB)
  })

  it('allows same idempotency key for different tenant organizations (scoped isolation)', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const sharedKey = 'common_client_message_key_123'
    dbMock.customerProfile.findMany.mockResolvedValue([
      { organizationId: 'org_test_1' },
      { organizationId: 'org_test_2' },
    ])
    dbMock.customerProfile.findFirst.mockResolvedValueOnce({
      id: 'cust_profile_2',
      organizationId: 'org_test_2',
      userId: 'usr_cust_1',
      fullName: 'Test Customer Org 2',
      email: 'customer@stuvin.local',
    })
    dbMock.inboxConversation.findFirst.mockResolvedValueOnce({
      id: 'conv_cust_2',
      organizationId: 'org_test_2',
      subjectType: 'CUSTOMER',
      subjectId: 'cust_profile_2',
      channel: 'IN_APP',
      status: 'OPEN',
    })

    // Tenant 1
    const req1 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: 'org_test_1',
        message: 'Message in Org 1',
        clientMessageId: sharedKey,
      }),
    })
    const res1 = await POST(req1)
    expect(res1.status).toBe(201)

    // Tenant 2 with same clientMessageId
    const req2 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: 'org_test_2',
        message: 'Message in Org 2',
        clientMessageId: sharedKey,
      }),
    })
    const res2 = await POST(req2)
    expect(res2.status).toBe(201)

    // Both tenants successfully have their own independent messages
    expect(createdMessages.length).toBe(2)
    expect(createdMessages[0].organizationId).toBe('org_test_1')
    expect(createdMessages[1].organizationId).toBe('org_test_2')
  })

  it('creates independent messages when distinct idempotency keys are supplied', async () => {
    const { POST } = await import('@/app/api/customer/messages/route')

    const req1 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: 'org_test_1',
        message: 'Message Alpha',
        clientMessageId: 'key_alpha',
      }),
    })
    const req2 = new NextRequest('http://localhost:4000/api/customer/messages', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: 'org_test_1',
        message: 'Message Beta',
        clientMessageId: 'key_beta',
      }),
    })

    const res1 = await POST(req1)
    const res2 = await POST(req2)

    expect(res1.status).toBe(201)
    expect(res2.status).toBe(201)
    expect(createdMessages.length).toBe(2)
    expect(createdMessages[0].id).not.toBe(createdMessages[1].id)
  })
})
