import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import enDict from '../dictionaries/en.json'
import viDict from '../dictionaries/vi.json'

// Mock dependencies
const { dbMock, sessionMock } = vi.hoisted(() => {
  const session = {
    user: {
      id: 'usr_test_cust',
      name: 'Nguyen Van A',
      email: 'customer@test.stuvin.local',
      role: 'MEMBER',
    },
  }

  const db = {
    customerProfile: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    organization: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    inboxConversation: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    inboxMessage: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      count: vi.fn(),
    },
    inboxParticipant: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    inboxConversationEvent: {
      create: vi.fn(),
    },
    inboxReadCursor: {
      upsert: vi.fn(),
    },
    staffProfile: {
      findMany: vi.fn(),
    },
  }

  return { dbMock: db, sessionMock: session }
})

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn().mockImplementation(() => Promise.resolve(sessionMock)),
    },
  },
}))

vi.mock('@stuvin/db', () => ({
  platformPrisma: dbMock,
  prisma: dbMock,
  withTenantContext: vi.fn((_orgId: string, fn: (db: typeof dbMock) => unknown) => fn(dbMock)),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@/lib/ai-agent-engine', () => ({
  executeAiAutoReply: vi.fn(),
}))

import { GET as getInbox, POST as postInbox } from '../app/api/customer/inbox/route'
import { GET as getUnreadCount } from '../app/api/customer/inbox/unread-count/route'
import { GET as getConversationDetails, POST as markAsRead } from '../app/api/customer/inbox/[id]/route'

describe('Customer Inbox Integration & Parity Test Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('1. Dictionary & Layout Navigation Parity', () => {
    it('has inbox in customerNav in en.json directly after feed', () => {
      const keys = Object.keys(enDict.customerNav)
      const feedIndex = keys.indexOf('feed')
      const inboxIndex = keys.indexOf('inbox')

      expect(feedIndex).toBeGreaterThanOrEqual(0)
      expect(inboxIndex).toBe(feedIndex + 1)
      expect(enDict.customerNav.inbox).toBe('Inbox')
    })

    it('has inbox in customerNav in vi.json directly after feed', () => {
      const keys = Object.keys(viDict.customerNav)
      const feedIndex = keys.indexOf('feed')
      const inboxIndex = keys.indexOf('inbox')

      expect(feedIndex).toBeGreaterThanOrEqual(0)
      expect(inboxIndex).toBe(feedIndex + 1)
      expect(viDict.customerNav.inbox).toBe('Hộp thư')
    })

    it('contains full customerInbox localization keys in both languages', () => {
      expect(enDict).toHaveProperty('customerInbox')
      expect(viDict).toHaveProperty('customerInbox')

      const enInbox = enDict.customerInbox
      const viInbox = viDict.customerInbox

      expect(enInbox.title).toBe('Inbox')
      expect(viInbox.title).toBe('Hộp thư')
      expect(enInbox.newMessage).toBe('New message')
      expect(viInbox.newMessage).toBe('Nhắn tin mới')
      expect(enInbox.send).toBe('Send')
      expect(viInbox.send).toBe('Gửi')
    })
  })

  describe('2. Customer Inbox Unread Count API (/api/customer/inbox/unread-count)', () => {
    it('returns unread count 0 when customer has no profiles', async () => {
      dbMock.customerProfile.findMany.mockResolvedValueOnce([])

      const req = new NextRequest('http://localhost:4000/api/customer/inbox/unread-count')
      const res = await getUnreadCount(req)
      const json = await res.json()

      expect(res.status).toBe(200)
      expect(json.success).toBe(true)
      expect(json.unreadCount).toBe(0)
    })

    it('computes unread outbound messages when sent after customer read cursor', async () => {
      dbMock.customerProfile.findMany.mockResolvedValueOnce([
        { id: 'cp_1', organizationId: 'org_1' },
      ])

      const cursorTime = new Date('2026-10-10T10:00:00Z')
      const msgTime = new Date('2026-10-10T11:00:00Z')

      dbMock.inboxConversation.findMany.mockResolvedValueOnce([
        {
          id: 'conv_1',
          organizationId: 'org_1',
          latestMessageAt: msgTime,
          readCursors: [{ lastReadAt: cursorTime }],
          messages: [{ sentAt: msgTime, createdAt: msgTime }],
        },
      ])

      const req = new NextRequest('http://localhost:4000/api/customer/inbox/unread-count')
      const res = await getUnreadCount(req)
      const json = await res.json()

      expect(res.status).toBe(200)
      expect(json.success).toBe(true)
      expect(json.unreadCount).toBe(1)
    })
  })

  describe('3. Customer Inbox API (/api/customer/inbox)', () => {
    it('lists conversations and available studios', async () => {
      dbMock.customerProfile.findMany.mockResolvedValueOnce([
        { id: 'cp_1', organizationId: 'org_pusw', fullName: 'Nguyen Van A' },
      ])

      dbMock.organization.findMany.mockResolvedValueOnce([
        { id: 'org_pusw', name: 'Pilates Saigon', slug: 'pusw', logo: '/logo.png' },
      ])

      const now = new Date()
      dbMock.inboxConversation.findMany.mockResolvedValueOnce([
        {
          id: 'conv_1',
          organizationId: 'org_pusw',
          status: 'OPEN',
          latestMessageAt: now,
          messages: [
            {
              id: 'msg_1',
              body: 'Welcome to the studio!',
              bodyPreview: 'Welcome to the studio!',
              direction: 'OUTBOUND',
              senderType: 'STAFF',
              sentAt: now,
              createdAt: now,
            },
          ],
          readCursors: [],
        },
      ])

      dbMock.inboxMessage.count.mockResolvedValueOnce(1)

      const req = new NextRequest('http://localhost:4000/api/customer/inbox')
      const res = await getInbox(req)
      const json = await res.json()

      expect(res.status).toBe(200)
      expect(json.success).toBe(true)
      expect(json.conversations).toHaveLength(1)
      expect(json.conversations[0].studioName).toBe('Pilates Saigon')
      expect(json.conversations[0].unreadCount).toBe(1)
      expect(json.availableStudios).toHaveLength(1)
      expect(json.availableStudios[0].isEnrolled).toBe(true)
    })

    it('sends an inbound message to studio and advances read cursor', async () => {
      dbMock.customerProfile.findFirst.mockResolvedValueOnce({
        id: 'cp_1',
        organizationId: 'org_pusw',
        userId: 'usr_test_cust',
      })

      dbMock.inboxConversation.findFirst.mockResolvedValueOnce({
        id: 'conv_1',
        organizationId: 'org_pusw',
        subjectType: 'CUSTOMER',
        subjectId: 'cp_1',
        status: 'OPEN',
      })

      dbMock.inboxMessage.findFirst.mockResolvedValueOnce(null) // no duplicate

      const createdMsg = {
        id: 'msg_new_1',
        organizationId: 'org_pusw',
        conversationId: 'conv_1',
        direction: 'INBOUND',
        senderType: 'CUSTOMER',
        senderId: 'cp_1',
        body: 'Em muốn hỏi về lịch tập ngày mai',
        sentAt: new Date(),
      }
      dbMock.inboxMessage.create.mockResolvedValueOnce(createdMsg)

      const req = new NextRequest('http://localhost:4000/api/customer/inbox', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: 'org_pusw',
          message: 'Em muốn hỏi về lịch tập ngày mai',
        }),
      })

      const res = await postInbox(req)
      const json = await res.json()

      expect(res.status).toBe(201)
      expect(json.success).toBe(true)
      expect(json.conversationId).toBe('conv_1')
      expect(json.message.body).toBe('Em muốn hỏi về lịch tập ngày mai')
      expect(json.message.direction).toBe('INBOUND')

      // Verifies conversation was updated and cursor advanced
      expect(dbMock.inboxConversation.update).toHaveBeenCalled()
      expect(dbMock.inboxReadCursor.upsert).toHaveBeenCalled()
    })
  })

  describe('4. Detailed Thread API (/api/customer/inbox/[id])', () => {
    it('retrieves message stream and maps staff sender info', async () => {
      const now = new Date()
      dbMock.inboxConversation.findUnique
        .mockResolvedValueOnce({ organizationId: 'org_pusw' })
        .mockResolvedValueOnce({
        id: 'conv_1',
        organizationId: 'org_pusw',
        subjectType: 'CUSTOMER',
        subjectId: 'cp_1',
        channel: 'IN_APP',
        deletedAt: null,
        messages: [
          {
            id: 'm1',
            direction: 'INBOUND',
            senderType: 'CUSTOMER',
            senderId: 'cp_1',
            body: 'Hello studio',
            sentAt: now,
            createdAt: now,
            channel: 'IN_APP',
          },
          {
            id: 'm2',
            direction: 'OUTBOUND',
            senderType: 'STAFF',
            senderId: 'staff_1',
            body: 'Chào bạn, studio có thể hỗ trợ gì?',
            sentAt: now,
            createdAt: now,
            channel: 'IN_APP',
          },
        ],
        })

      dbMock.customerProfile.findMany.mockResolvedValueOnce([
        { id: 'cp_1', organizationId: 'org_pusw' },
      ])

      dbMock.organization.findUnique.mockResolvedValueOnce({
        id: 'org_pusw',
        name: 'Pilates Saigon',
        slug: 'pusw',
        logo: '/logo.png',
      })

      dbMock.staffProfile.findMany.mockResolvedValueOnce([
        {
          id: 'staff_1',
          fullName: 'Mai Coach',
          avatarUrl: '/staff.jpg',
          user: null,
        },
      ])

      const req = new NextRequest('http://localhost:4000/api/customer/inbox/conv_1')
      const res = await getConversationDetails(req, { params: Promise.resolve({ id: 'conv_1' }) })
      const json = await res.json()

      expect(res.status).toBe(200)
      expect(json.success).toBe(true)
      expect(json.messages).toHaveLength(2)
      expect(json.messages[0].isFromCustomer).toBe(true)
      expect(json.messages[1].senderName).toBe('Mai Coach')
      expect(json.messages[1].isFromCustomer).toBe(false)
      expect(dbMock.inboxReadCursor.upsert).toHaveBeenCalled()
    })

    it('rejects access if conversation is not IN_APP (e.g. EMAIL or SMS)', async () => {
      dbMock.inboxConversation.findUnique
        .mockResolvedValueOnce({ organizationId: 'org_pusw' })
        .mockResolvedValueOnce({
        id: 'conv_email',
        organizationId: 'org_pusw',
        subjectId: 'cp_1',
        channel: 'EMAIL',
        deletedAt: null,
        messages: [],
        })

      const req = new NextRequest('http://localhost:4000/api/customer/inbox/conv_email')
      const res = await getConversationDetails(req, { params: Promise.resolve({ id: 'conv_email' }) })
      expect(res.status).toBe(404)
    })

    it('does not expose another customer conversation in the same studio', async () => {
      dbMock.inboxConversation.findUnique
        .mockResolvedValueOnce({ organizationId: 'org_pusw' })
        .mockResolvedValueOnce({
        id: 'conv_private',
        organizationId: 'org_pusw',
        subjectType: 'CUSTOMER',
        subjectId: 'cp_other',
        channel: 'IN_APP',
        deletedAt: null,
        messages: [{ id: 'private_message' }],
        })
      dbMock.customerProfile.findMany.mockResolvedValueOnce([{ id: 'cp_1' }])
      dbMock.inboxParticipant.findFirst.mockResolvedValueOnce(null)

      const req = new NextRequest('http://localhost:4000/api/customer/inbox/conv_private')
      const res = await getConversationDetails(req, { params: Promise.resolve({ id: 'conv_private' }) })
      expect(res.status).toBe(404)
      expect(dbMock.inboxReadCursor.upsert).not.toHaveBeenCalled()
    })

    it('advances read cursor via POST /api/customer/inbox/[id]', async () => {
      dbMock.inboxConversation.findUnique
        .mockResolvedValueOnce({ organizationId: 'org_pusw' })
        .mockResolvedValueOnce({
        id: 'conv_1',
        organizationId: 'org_pusw',
        subjectType: 'CUSTOMER',
        subjectId: 'cp_1',
        channel: 'IN_APP',
        deletedAt: null,
        messages: [{ id: 'm_latest' }],
        })
      dbMock.customerProfile.findMany.mockResolvedValueOnce([{ id: 'cp_1' }])

      const req = new NextRequest('http://localhost:4000/api/customer/inbox/conv_1', {
        method: 'POST',
      })
      const res = await markAsRead(req, { params: Promise.resolve({ id: 'conv_1' }) })
      const json = await res.json()

      expect(res.status).toBe(200)
      expect(json.success).toBe(true)
      expect(dbMock.inboxReadCursor.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId_conversationId_actorUserId: {
              organizationId: 'org_pusw',
              conversationId: 'conv_1',
              actorUserId: 'usr_test_cust',
            },
          }),
        }),
      )
    })

    it('cannot advance the read cursor of another customer conversation', async () => {
      dbMock.inboxConversation.findUnique
        .mockResolvedValueOnce({ organizationId: 'org_pusw' })
        .mockResolvedValueOnce({
        id: 'conv_private',
        organizationId: 'org_pusw',
        subjectType: 'CUSTOMER',
        subjectId: 'cp_other',
        channel: 'IN_APP',
        deletedAt: null,
        messages: [{ id: 'private_message' }],
        })
      dbMock.customerProfile.findMany.mockResolvedValueOnce([{ id: 'cp_1' }])
      dbMock.inboxParticipant.findFirst.mockResolvedValueOnce(null)

      const req = new NextRequest('http://localhost:4000/api/customer/inbox/conv_private', { method: 'POST' })
      const res = await markAsRead(req, { params: Promise.resolve({ id: 'conv_private' }) })
      expect(res.status).toBe(404)
      expect(dbMock.inboxReadCursor.upsert).not.toHaveBeenCalled()
    })
  })
})
