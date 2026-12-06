import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { dbMock, fetchMock, transactionRollbackCounter } = vi.hoisted(() => {
  const counter = { aborted: 0, committed: 0 }
  const fetchFn = vi.fn()
  const db = {
    customerProfile: {
      findMany: vi.fn().mockResolvedValue([{ organizationId: 'org_atomicity_1' }]),
      findFirst: vi.fn().mockResolvedValue({
        id: 'cust_atom_1',
        organizationId: 'org_atomicity_1',
        userId: 'usr_atom_1',
        fullName: 'Atomicity Customer',
        email: 'atom@stuvin.local',
      }),
      create: vi.fn(),
    },
    inboxConversation: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'conv_atom_1',
        organizationId: 'org_atomicity_1',
        subjectType: 'CUSTOMER',
        subjectId: 'cust_atom_1',
        channel: 'IN_APP',
        status: 'OPEN',
      }),
      update: vi.fn(),
    },
    inboxMessage: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
    inboxParticipant: { create: vi.fn() },
    inboxConversationEvent: { create: vi.fn() },
    emailDeliveryLog: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(async (fn) => {
      try {
        const res = await fn(db)
        counter.committed++
        return res
      } catch (err) {
        counter.aborted++
        throw err
      }
    }),
  }
  return { dbMock: db, fetchMock: fetchFn, transactionRollbackCounter: counter }
})

global.fetch = fetchMock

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
        user: { id: 'usr_atom_1', name: 'Atomicity Customer', email: 'atom@stuvin.local' },
      })),
    },
  },
}))

describe('STUVIN C10 message transaction unit rollback boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.RESEND_API_KEY = 're_test_real_key_123'
    process.env.EMAIL_FROM = 'STUVIN <noreply@stuvin.com>'
    transactionRollbackCounter.aborted = 0
    transactionRollbackCounter.committed = 0
  })

  describe('C10: Database Transaction Atomicity', () => {
    it('aborts cleanly on DB error inside transaction: 0 partial message sends committed', async () => {
      const { POST } = await import('@/app/api/customer/messages/route')

      dbMock.inboxMessage.create.mockResolvedValueOnce({
        id: 'msg_atom_1',
        conversationId: 'conv_atom_1',
        organizationId: 'org_atomicity_1',
      })

      // Force error during event creation after message insert
      dbMock.inboxConversationEvent.create.mockRejectedValueOnce(
        new Error('Database deadlock / connection lost during event append'),
      )

      const req = new NextRequest('http://localhost:4000/api/customer/messages', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: 'org_atomicity_1',
          message: 'Transactional atomicity test message',
          clientMessageId: 'key_atomicity_1',
        }),
      })

      const res = await POST(req)
      expect(res.status).toBe(500)
      expect(transactionRollbackCounter.aborted).toBe(1)
      expect(transactionRollbackCounter.committed).toBe(0)
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

})
