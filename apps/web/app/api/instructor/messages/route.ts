import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { type NextRequest } from 'next/server'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { Prisma, withTenantContext } from '@stuvin/db'
import { handleApiError } from '@/lib/api-response'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { requireTenant } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

const messageInput = z.object({
  body: z.string().trim().min(1).max(20_000),
  conversationId: z.string().min(1).optional(),
  idempotencyKey: z.string().min(8).max(128),
})

async function findInstructorIds(
  tx: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
): Promise<string[]> {
  const profiles = await tx.instructorProfile.findMany({
    where: {
      organizationId,
      status: 'ACTIVE',
      deletedAt: null,
      OR: [
        { userId },
        { staffProfile: { is: { userId } } },
      ],
    },
    select: { id: true },
  })
  return profiles.map((profile) => profile.id)
}

export async function GET(): Promise<Response> {
  try {
    const tenant = await requireTenant()
    await requireFeatureFlag(tenant.organizationId, 'feature_inbox_enabled')
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, tenant.organizationId, 'class.read')

    const data = await withTenantContext(tenant.organizationId, async (tx) => {
      const instructorIds = await findInstructorIds(tx, tenant.organizationId, session.user.id)
      if (instructorIds.length === 0) return { instructorLinked: false, conversations: [] }
      const conversations = await tx.inboxConversation.findMany({
        where: {
          organizationId: tenant.organizationId,
          subjectType: 'TEACHER',
          subjectId: { in: instructorIds },
          channel: 'IN_APP',
          deletedAt: null,
        },
        select: {
          id: true,
          status: true,
          latestMessageAt: true,
          createdAt: true,
          messages: {
            where: {
              redactedAt: null,
              channel: 'IN_APP',
              direction: { in: ['INBOUND', 'OUTBOUND'] },
            },
            select: {
              id: true,
              body: true,
              senderType: true,
              senderId: true,
              receivedAt: true,
            },
            orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
            take: 101,
          },
        },
        orderBy: [{ latestMessageAt: 'desc' }, { createdAt: 'desc' }],
        take: 50,
      })
      return {
        instructorLinked: true,
        conversations: conversations.map((conversation) => ({
          id: conversation.id,
          status: conversation.status,
          latestMessageAt: conversation.latestMessageAt,
          hasOlderMessages: conversation.messages.length > 100,
          messages: conversation.messages.slice(0, 100).reverse(),
        })),
      }
    })
    return Response.json(data)
  } catch (error) {
    return handleApiError(error)
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const tenant = await requireTenant()
    await requireFeatureFlag(tenant.organizationId, 'feature_inbox_enabled')
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, tenant.organizationId, 'class.read')
    const input = messageInput.parse(await request.json())

    const result = await withTenantContext(tenant.organizationId, async (tx) => {
      const instructorIds = await findInstructorIds(tx, tenant.organizationId, session.user.id)
      if (instructorIds.length === 0) return { error: 'Hồ sơ giảng viên chưa được liên kết', status: 403 }

      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`instructor_messages:${tenant.organizationId}:${session.user.id}`}))`)
      const payloadHash = createHash('sha256')
        .update(JSON.stringify({ senderId: session.user.id, body: input.body, conversationId: input.conversationId ?? null }))
        .digest('hex')
      const existing = await tx.inboxMessage.findFirst({
        where: { organizationId: tenant.organizationId, idempotencyKey: input.idempotencyKey },
        select: { id: true, payloadHash: true, conversationId: true },
      })
      if (existing) {
        return existing.payloadHash === payloadHash
          ? { messageId: existing.id, conversationId: existing.conversationId, repeated: true }
          : { error: 'Khóa gửi tin đã được dùng cho nội dung khác', status: 409 }
      }

      const conversation = input.conversationId
        ? await tx.inboxConversation.findFirst({
            where: {
              id: input.conversationId,
              organizationId: tenant.organizationId,
              subjectType: 'TEACHER',
              subjectId: { in: instructorIds },
              channel: 'IN_APP',
              status: { in: ['OPEN', 'PENDING'] },
              deletedAt: null,
            },
            select: { id: true },
          })
        : await tx.inboxConversation.findFirst({
            where: {
              organizationId: tenant.organizationId,
              subjectType: 'TEACHER',
              subjectId: { in: instructorIds },
              channel: 'IN_APP',
              status: { in: ['OPEN', 'PENDING'] },
              deletedAt: null,
            },
            select: { id: true },
            orderBy: { createdAt: 'desc' },
          })
      if (input.conversationId && !conversation) return { error: 'Cuộc trò chuyện không tồn tại hoặc đã đóng', status: 404 }

      let conversationId = conversation?.id
      if (!conversationId) {
        const created = await tx.inboxConversation.create({
          data: {
            organizationId: tenant.organizationId,
            subjectType: 'TEACHER',
            subjectId: instructorIds[0]!,
            channel: 'IN_APP',
            status: 'OPEN',
          },
          select: { id: true },
        })
        conversationId = created.id
        await tx.inboxParticipant.create({
          data: {
            organizationId: tenant.organizationId,
            conversationId,
            participantType: 'TEACHER',
            participantId: instructorIds[0]!,
            role: 'CUSTOMER_PARTICIPANT',
            status: 'ACTIVE',
          },
        })
        await tx.inboxConversationEvent.create({
          data: {
            organizationId: tenant.organizationId,
            conversationId,
            type: 'CREATED',
            actorId: session.user.id,
            payload: { subjectType: 'TEACHER', subjectId: instructorIds[0], channel: 'IN_APP' },
          },
        })
      }

      const now = new Date()
      const message = await tx.inboxMessage.create({
        data: {
          organizationId: tenant.organizationId,
          conversationId,
          senderType: 'TEACHER',
          senderId: session.user.id,
          direction: 'INBOUND',
          channel: 'IN_APP',
          purpose: 'INTERNAL',
          body: input.body,
          bodyPreview: input.body.slice(0, 500),
          idempotencyKey: input.idempotencyKey,
          payloadHash,
          sentAt: now,
          receivedAt: now,
        },
        select: { id: true },
      })
      await tx.inboxConversation.update({
        where: { id: conversationId, organizationId: tenant.organizationId },
        data: { latestMessageAt: now },
      })
      await tx.inboxConversationEvent.create({
        data: {
          organizationId: tenant.organizationId,
          conversationId,
          type: 'MESSAGE_SENT',
          actorId: session.user.id,
          payload: { messageId: message.id, direction: 'INBOUND', purpose: 'INTERNAL', channel: 'IN_APP' },
        },
      })
      return { messageId: message.id, conversationId, repeated: false }
    })

    if ('error' in result) return Response.json({ error: result.error }, { status: result.status ?? 400 })
    return Response.json(result, { status: result.repeated ? 200 : 201 })
  } catch (error) {
    return handleApiError(error)
  }
}
