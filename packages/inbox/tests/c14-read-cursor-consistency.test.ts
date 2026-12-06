import { describe, it, expect, vi, beforeEach } from 'vitest'
import { InboxReadCursorService } from '../src/inbox-read-cursor.service'
import { InvalidCursorProgressionError } from '../src/types'

const { mockPrisma, messagesTable, readCursorsTable } = vi.hoisted(() => {
  const messages: any[] = []
  const cursors: any[] = []

  const db = {
    inboxConversation: {
      findFirst: vi.fn(({ where }) => ({
        id: where.id,
        organizationId: where.organizationId,
      })),
    },
    inboxMessage: {
      findFirst: vi.fn(({ where }) => {
        return messages.find((m) => m.id === where.id) || null
      }),
      count: vi.fn(({ where }) => {
        let count = 0
        const cursor = cursors.find(
          (c) => c.organizationId === where.organizationId && c.conversationId === where.conversationId,
        )
        for (const m of messages) {
          if (m.organizationId === where.organizationId && m.conversationId === where.conversationId) {
            if (!cursor) {
              count++
            } else if (
              m.receivedAt > cursor.lastReadAt ||
              (m.receivedAt.getTime() === cursor.lastReadAt.getTime() && m.id > cursor.lastReadMessageId)
            ) {
              count++
            }
          }
        }
        return count
      }),
    },
    inboxReadCursor: {
      findUnique: vi.fn(({ where }) => {
        const key = where.organizationId_conversationId_actorUserId
        return (
          cursors.find(
            (c) =>
              c.organizationId === key.organizationId &&
              c.conversationId === key.conversationId &&
              c.actorUserId === key.actorUserId,
          ) || null
        )
      }),
      upsert: vi.fn(({ where, create, update }) => {
        const key = where.organizationId_conversationId_actorUserId
        let existing = cursors.find(
          (c) =>
            c.organizationId === key.organizationId &&
            c.conversationId === key.conversationId &&
            c.actorUserId === key.actorUserId,
        )
        if (existing) {
          Object.assign(existing, update)
          return existing
        }
        const created = { ...create }
        cursors.push(created)
        return created
      }),
    },
  }

  return { mockPrisma: db, messagesTable: messages, readCursorsTable: cursors }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  platformPrisma: mockPrisma,
}))

describe('Phase C14: Read Cursor Monotonicity & Unread Consistency', () => {
  const service = new InboxReadCursorService()
  const ctx = { organizationId: 'org_read_cert', userId: 'usr_staff_1' }
  const convId = 'conv_read_1'

  beforeEach(() => {
    messagesTable.length = 0
    readCursorsTable.length = 0
    vi.clearAllMocks()
  })

  it('Monotonicity: advances forward and blocks regression from stale tabs/clients', async () => {
    const t1 = new Date('2026-09-11T10:00:00Z')
    const t2 = new Date('2026-09-11T10:05:00Z')
    const t3 = new Date('2026-09-11T10:10:00Z')

    messagesTable.push(
      { id: 'm1', conversationId: convId, organizationId: ctx.organizationId, receivedAt: t1 },
      { id: 'm2', conversationId: convId, organizationId: ctx.organizationId, receivedAt: t2 },
      { id: 'm3', conversationId: convId, organizationId: ctx.organizationId, receivedAt: t3 },
    )

    // 1. Mark read up to m2
    const cursor = await service.advanceReadCursor(ctx, convId, { messageId: 'm2' })
    expect(cursor.lastReadMessageId).toBe('m2')

    // 2. Unread count is exactly 1 (m3 is unread)
    const unreadAfterM2 = await service.getUnreadCount(ctx, convId)
    expect(unreadAfterM2).toBe(1)

    // 3. Stale tab sends request to advance to m1 (older than current cursor m2)
    await expect(service.advanceReadCursor(ctx, convId, { messageId: 'm1' })).rejects.toThrow(
      InvalidCursorProgressionError,
    )

    // 4. Cursor remains strictly at m2 (zero regression!)
    const currentCursor = await mockPrisma.inboxReadCursor.findUnique({
      where: {
        organizationId_conversationId_actorUserId: {
          organizationId: ctx.organizationId,
          conversationId: convId,
          actorUserId: ctx.userId,
        },
      },
    })
    expect(currentCursor?.lastReadMessageId).toBe('m2')

    // 5. Unread count remains non-negative and accurate
    const unreadFinal = await service.getUnreadCount(ctx, convId)
    expect(unreadFinal).toBe(1)
  })

  it('Idempotent Repeated Read: repeated reads of same messageId do not regress or error', async () => {
    const t1 = new Date('2026-09-11T10:00:00Z')
    messagesTable.push({ id: 'm1', conversationId: convId, organizationId: ctx.organizationId, receivedAt: t1 })

    await service.advanceReadCursor(ctx, convId, { messageId: 'm1' })
    const resRepeat = await service.advanceReadCursor(ctx, convId, { messageId: 'm1' })

    expect(resRepeat.lastReadMessageId).toBe('m1')
    const count = await service.getUnreadCount(ctx, convId)
    expect(count).toBe(0)
  })

  it('Concurrent Tab Mark Read: two tabs marking same or successive messages resolve safely', async () => {
    const t1 = new Date('2026-09-11T10:00:00Z')
    const t2 = new Date('2026-09-11T10:01:00Z')
    messagesTable.push(
      { id: 'm1', conversationId: convId, organizationId: ctx.organizationId, receivedAt: t1 },
      { id: 'm2', conversationId: convId, organizationId: ctx.organizationId, receivedAt: t2 },
    )

    const [tabA, tabB] = await Promise.all([
      service.advanceReadCursor(ctx, convId, { messageId: 'm1' }),
      service.advanceReadCursor(ctx, convId, { messageId: 'm2' }),
    ])

    expect(tabA).toBeDefined()
    expect(tabB).toBeDefined()

    // Cursor ends at latest message m2
    const finalCursor = await mockPrisma.inboxReadCursor.findUnique({
      where: {
        organizationId_conversationId_actorUserId: {
          organizationId: ctx.organizationId,
          conversationId: convId,
          actorUserId: ctx.userId,
        },
      },
    })
    expect(finalCursor?.lastReadMessageId).toBe('m2')
  })
})
