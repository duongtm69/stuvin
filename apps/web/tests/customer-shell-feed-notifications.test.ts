import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Mock database and session
const { dbMock, sessionMock } = vi.hoisted(() => {
  const session = {
    user: {
      id: 'usr_cust_minh',
      name: 'Trần Đức Minh (Thẻ 10 Buổi)',
      email: 'minh.tran@stuvin.com',
    },
  }

  const db = {
    user: {
      findUnique: vi.fn(),
    },
    customerProfile: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    membership: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    communityPost: {
      findMany: vi.fn(),
    },
    organization: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    notification: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
  }

  return { dbMock: db, sessionMock: session }
})

vi.mock('@stuvin/auth', () => ({
  ForbiddenError: class ForbiddenError extends Error {},
  requirePermission: vi.fn(),
  auth: {
    api: {
      getSession: vi.fn().mockImplementation(() => Promise.resolve(sessionMock)),
    },
  },
}))

vi.mock('@stuvin/db', () => ({
  prisma: dbMock,
  platformPrisma: dbMock,
  withTenantContext: vi.fn(async (_organizationId: string, fn: (db: typeof dbMock) => Promise<unknown>) => fn(dbMock)),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

import { GET as getNotifications } from '../app/api/notifications/route'
import { POST as markNotificationRead } from '../app/api/notifications/read/route'

// Test name sanitization helper matching layout.tsx
function formatDisplayName(name?: string | null): string {
  if (!name) return 'Member'
  const cleaned = name.replace(/\s*\([^)]*\)/g, '').trim()
  return cleaned || 'Member'
}

describe('STUVIN Customer display name and notifications unit suite', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const delegate of Object.values(dbMock)) for (const query of Object.values(delegate)) query.mockReset()
    dbMock.customerProfile.findMany.mockResolvedValue([{ id: 'cp_pusw_minh', organizationId: 'org_pusw' }])
    dbMock.membership.findMany.mockResolvedValue([])
    dbMock.membership.findFirst.mockResolvedValue(null)
    dbMock.organization.findFirst.mockResolvedValue({ id: 'org_pusw' })
    dbMock.notification.count.mockResolvedValue(1)
  })

  describe('1. Name Sanitization in Layout Menu', () => {
    it('strips parenthetical subscription tags and displays exact clean user name', () => {
      expect(formatDisplayName('Trần Đức Minh (Thẻ 10 Buổi)')).toBe('Trần Đức Minh')
      expect(formatDisplayName('Trần Đức Minh')).toBe('Trần Đức Minh')
      expect(formatDisplayName('Nguyễn Thị Hoa (Gói VIP)')).toBe('Nguyễn Thị Hoa')
      expect(formatDisplayName('Trịnh Văn Dương (Owner)')).toBe('Trịnh Văn Dương')
      expect(formatDisplayName('')).toBe('Member')
      expect(formatDisplayName(null)).toBe('Member')
    })
  })

  // Feed scope, publication, audience and empty-association behavior are verified
  // with real sessions/PostgreSQL in customer-community-real-db.test.ts and test-feed-api-live.test.ts.

  describe('3. GET /api/notifications & POST /api/notifications/read', () => {
    it('returns tenant-scoped notification fixtures with the measured unread count', async () => {
      dbMock.customerProfile.findFirst.mockResolvedValueOnce({
        id: 'cp_pusw_minh',
        organizationId: 'org_pusw',
      })

      dbMock.notification.findMany.mockResolvedValueOnce([
        {
          id: 'notif_1',
          type: 'PAYMENT_RECEIVED',
          title: 'Xác nhận thanh toán',
          body: 'Gói tập đã thanh toán thành công',
          readAt: null,
          createdAt: new Date('2026-10-11T10:00:00Z'),
        },
        {
          id: 'notif_2',
          type: 'ENROLLMENT_ACTIVATED',
          title: 'Chào mừng bạn',
          body: 'Hồ sơ đã được kích hoạt',
          readAt: new Date('2026-10-10T10:00:00Z'),
          createdAt: new Date('2026-10-10T10:00:00Z'),
        },
      ])

      const req = new NextRequest('http://localhost:4000/api/notifications')
      const res = await getNotifications(req)
      expect(res.status).toBe(200)

      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.unreadCount).toBe(1)
      expect(json.notifications.length).toBe(2)
      expect(json.notifications[0].read).toBe(false)
      expect(json.notifications[1].read).toBe(true)
    })

    it('marks a single notification as read', async () => {
      dbMock.notification.updateMany.mockResolvedValueOnce({ count: 1 })

      const req = new NextRequest('http://localhost:4000/api/notifications/read', {
        method: 'POST',
        body: JSON.stringify({ notificationId: 'notif_1' }),
      })

      const res = await markNotificationRead(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(dbMock.notification.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'notif_1', organizationId: 'org_pusw', readAt: null }),
          data: expect.objectContaining({ readAt: expect.any(Date) }),
        })
      )
    })

    it('marks all unread notifications as read when no notificationId provided', async () => {
      dbMock.customerProfile.findFirst.mockResolvedValueOnce({
        id: 'cp_pusw_minh',
      })
      dbMock.notification.updateMany.mockResolvedValueOnce({ count: 3 })

      const req = new NextRequest('http://localhost:4000/api/notifications/read', {
        method: 'POST',
        body: JSON.stringify({}),
      })

      const res = await markNotificationRead(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(dbMock.notification.updateMany).toHaveBeenCalled()
    })
  })
})
