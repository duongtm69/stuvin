import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname
  } catch {
    return false
  }
})()

let currentOrganizationId = ''
let currentUserId = ''

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })),
}))

vi.mock('@/lib/feature-flags', () => ({
  requireFeatureFlag: vi.fn(async () => undefined),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...original,
    auth: { api: { getSession: vi.fn(async () => ({ user: { id: currentUserId } })) } },
    requirePermission: vi.fn(async () => undefined),
  }
})

import { GET, POST } from '../app/api/instructor/messages/route'

describe.skipIf(!isolatedDatabase)('Instructor internal messages with real PostgreSQL', () => {
  const db = new PrismaClient()
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `instructor_messages_a_${nonce}`
  const orgB = `instructor_messages_b_${nonce}`
  const userA = `instructor_messages_user_a_${nonce}`
  const userB = `instructor_messages_user_b_${nonce}`
  let instructorAId = ''
  let instructorBId = ''
  let conversationId = ''
  let setupCompleted = false

  beforeAll(async () => {
    currentOrganizationId = orgA
    currentUserId = userA
    await db.organization.createMany({
      data: [
        { id: orgA, slug: orgA, name: 'Instructor Messages A' },
        { id: orgB, slug: orgB, name: 'Instructor Messages B' },
      ],
    })
    await db.user.createMany({
      data: [
        { id: userA, email: `${userA}@test.local`, name: 'Instructor A' },
        { id: userB, email: `${userB}@test.local`, name: 'Instructor B' },
      ],
    })
    instructorAId = (await db.instructorProfile.create({
      data: { organizationId: orgA, userId: userA, fullName: 'Instructor A', specialties: [] },
    })).id
    instructorBId = (await db.instructorProfile.create({
      data: { organizationId: orgA, userId: userB, fullName: 'Instructor B', specialties: [] },
    })).id
    setupCompleted = true
  }, 30_000)

  afterAll(async () => {
    if (!setupCompleted) {
      await db.$disconnect()
      return
    }
    await db.inboxMessage.deleteMany({ where: { organizationId: orgA, conversationId } })
    await db.inboxConversationEvent.deleteMany({ where: { organizationId: orgA, conversationId } })
    await db.inboxParticipant.deleteMany({ where: { organizationId: orgA, conversationId } })
    await db.inboxConversation.deleteMany({ where: { organizationId: orgA, id: conversationId } })
    await db.instructorProfile.deleteMany({ where: { id: { in: [instructorAId, instructorBId].filter(Boolean) } } })
    await db.user.deleteMany({ where: { id: { in: [userA, userB] } } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await db.$disconnect()
  }, 30_000)

  async function send(body: string, idempotencyKey: string, targetConversationId?: string) {
    return POST(new NextRequest('http://localhost/api/instructor/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body, idempotencyKey, ...(targetConversationId ? { conversationId: targetConversationId } : {}) }),
    }))
  }

  it('creates a tenant-scoped internal conversation and persists the instructor message', async () => {
    const response = await send('Cần đổi ca dạy ngày mai', `message_${nonce}_1`)
    expect(response.status).toBe(201)
    const result = await response.json()
    conversationId = result.conversationId
    const conversation = await db.inboxConversation.findUniqueOrThrow({ where: { id: conversationId } })
    expect(conversation).toMatchObject({ organizationId: orgA, subjectType: 'TEACHER', subjectId: instructorAId, channel: 'IN_APP' })
    const message = await db.inboxMessage.findUniqueOrThrow({ where: { id: result.messageId } })
    expect(message).toMatchObject({ senderType: 'TEACHER', senderId: userA, direction: 'INBOUND', purpose: 'INTERNAL', body: 'Cần đổi ca dạy ngày mai' })
    const list = await GET()
    expect(list.status).toBe(200)
    expect((await list.json()).conversations[0].messages).toEqual([expect.objectContaining({ id: message.id })])
  })

  it('replays the same idempotency key without creating another message', async () => {
    const response = await send('Cần đổi ca dạy ngày mai', `message_${nonce}_1`)
    expect(response.status).toBe(200)
    expect((await response.json()).repeated).toBe(true)
    expect(await db.inboxMessage.count({ where: { organizationId: orgA, conversationId } })).toBe(1)
    expect((await send('Nội dung khác', `message_${nonce}_1`)).status).toBe(409)
  })

  it('does not expose staff-only internal notes to the instructor', async () => {
    const note = await db.inboxMessage.create({
      data: {
        organizationId: orgA,
        conversationId,
        senderType: 'STAFF',
        senderId: userB,
        direction: 'INTERNAL',
        channel: 'IN_APP',
        purpose: 'INTERNAL',
        body: 'Ghi chú riêng của nhân viên',
        bodyPreview: 'Ghi chú riêng của nhân viên',
        idempotencyKey: `staff_internal_${nonce}`,
        payloadHash: `staff_internal_${nonce}`,
      },
    })
    const response = await GET()
    expect(response.status).toBe(200)
    const messages = (await response.json()).conversations[0].messages
    expect(messages.map((item: { id: string }) => item.id)).not.toContain(note.id)
  })

  it('does not let another instructor or studio read or send into the conversation', async () => {
    currentUserId = userB
    const ownList = await GET()
    expect((await ownList.json()).conversations).toEqual([])
    expect((await send('Tin trái phép', `message_${nonce}_2`, conversationId)).status).toBe(404)
    currentOrganizationId = orgB
    const otherStudio = await GET()
    expect((await otherStudio.json()).instructorLinked).toBe(false)
    currentOrganizationId = orgA
    currentUserId = userA
  })
})
