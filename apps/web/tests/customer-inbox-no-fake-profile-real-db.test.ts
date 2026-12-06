import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { platformPrisma } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const platform = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
    return [admin, platform].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === platform.pathname
  } catch {
    return false
  }
})()

let currentUserId = ''

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...original,
    auth: { api: { getSession: vi.fn(async () => ({ user: { id: currentUserId, name: 'Khách A', email: 'khach@example.test' } })) } },
  }
})

import { GET, POST } from '../app/api/customer/inbox/route'
import { GET as getConversationDetails, POST as markConversationRead } from '../app/api/customer/inbox/[id]/route'

describe.skipIf(!isolatedDatabase)('Customer inbox never creates a fake customer profile', () => {
  const db = platformPrisma
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `customer_inbox_safe_a_${nonce}`
  const orgB = `customer_inbox_safe_b_${nonce}`
  const userA = `customer_inbox_safe_user_${nonce}`
  let customerAId = ''
  let customerBId = ''
  let ownedConversationId = ''
  let foreignConversationId = ''

  beforeAll(async () => {
    currentUserId = userA
    await db.organization.createMany({
      data: [
        { id: orgA, slug: orgA, name: 'Customer Inbox A' },
        { id: orgB, slug: orgB, name: 'Customer Inbox B' },
      ],
    })
    await db.user.create({ data: { id: userA, name: 'Khách A', email: `${userA}@test.local` } })
    customerAId = (await db.customerProfile.create({
      data: { organizationId: orgA, userId: userA, fullName: 'Khách A' },
    })).id
    customerBId = (await db.customerProfile.create({
      data: { organizationId: orgB, fullName: 'Khách B' },
    })).id
    ownedConversationId = (await db.inboxConversation.create({
      data: { organizationId: orgA, subjectType: 'CUSTOMER', subjectId: customerAId, channel: 'IN_APP' },
    })).id
    await db.inboxMessage.create({
      data: {
        organizationId: orgA,
        conversationId: ownedConversationId,
        senderType: 'STAFF',
        direction: 'OUTBOUND',
        channel: 'IN_APP',
        purpose: 'SUPPORT',
        body: 'Chào khách hàng',
        bodyPreview: 'Chào khách hàng',
        idempotencyKey: `customer-inbox-owned-${nonce}`,
        payloadHash: `customer-inbox-owned-${nonce}`,
        sentAt: new Date(),
      },
    })
    foreignConversationId = (await db.inboxConversation.create({
      data: { organizationId: orgB, subjectType: 'CUSTOMER', subjectId: customerBId, channel: 'IN_APP' },
    })).id
  }, 30_000)

  afterAll(async () => {
    const where = { organizationId: { in: [orgA, orgB] } }
    await db.inboxReadCursor.deleteMany({ where })
    await db.inboxMessage.deleteMany({ where })
    await db.inboxConversation.deleteMany({ where })
    await db.customerProfile.deleteMany({ where })
    await db.user.deleteMany({ where: { id: userA } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
  }, 30_000)

  it('lists only studios where this account has a customer profile', async () => {
    const response = await GET(new NextRequest('http://localhost/api/customer/inbox'))
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.availableStudios.map((studio: { id: string }) => studio.id)).toEqual([orgA])
  })

  it('rejects a studio without a linked profile and never inserts placeholder contact data', async () => {
    const response = await POST(new NextRequest('http://localhost/api/customer/inbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId: orgB, message: 'Xin chào' }),
    }))
    expect(response.status).toBe(403)
    expect(await db.customerProfile.count({ where: { organizationId: orgB, userId: userA } })).toBe(0)
  })

  it('rejects a forged conversation from another studio', async () => {
    const response = await POST(new NextRequest('http://localhost/api/customer/inbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId: foreignConversationId, message: 'Tin trái phép' }),
    }))
    expect(response.status).toBe(403)
    expect(await db.inboxMessage.count({ where: { conversationId: foreignConversationId } })).toBe(0)
  })

  it('reads and marks only the account-owned thread through app-role RLS', async () => {
    const detail = await getConversationDetails(
      new NextRequest(`http://localhost/api/customer/inbox/${ownedConversationId}`),
      { params: Promise.resolve({ id: ownedConversationId }) },
    )
    expect(detail.status).toBe(200)
    expect((await detail.json()).messages).toHaveLength(1)

    const marked = await markConversationRead(
      new NextRequest(`http://localhost/api/customer/inbox/${ownedConversationId}`, { method: 'POST' }),
      { params: Promise.resolve({ id: ownedConversationId }) },
    )
    expect(marked.status).toBe(200)
    expect(await db.inboxReadCursor.count({
      where: { organizationId: orgA, conversationId: ownedConversationId, actorUserId: userA },
    })).toBe(1)
  })
})
