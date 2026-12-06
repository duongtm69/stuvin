import { withTenantContext } from '@stuvin/db'
import { normalizePhone } from '@stuvin/customer'

// ─── Shared inbound SMS processor ─────────────────────────────────────────────

interface InboundSmsParams {
  organizationId: string
  fromPhone: string // Số của khách (người gửi)
  toPhone: string // Số của Studio
  body: string
  providerMessageId: string
  provider: 'TELNYX' | 'TWILIO' | 'ANDROID_GW'
}

export async function processInboundSms(params: InboundSmsParams) {
  const { organizationId, fromPhone, body, providerMessageId, provider } =
    params
  return withTenantContext(organizationId, async (tx) => {
    // Deduplication: check providerMessageId
    if (providerMessageId) {
      const existing = await tx.inboxMessage.findFirst({
        where: { organizationId, providerMessageId },
      })
      if (existing) {
        console.log(
          `[InboundSMS] Duplicate event ignored: ${providerMessageId}`,
        )
        return { duplicate: true }
      }
    }

    // Tìm khách hàng theo số điện thoại đã chuẩn hóa
    const phoneE164 = normalizePhone(fromPhone)
    const normalizedPhone = fromPhone.startsWith('+84')
      ? '0' + fromPhone.slice(3)
      : fromPhone

    const customer = await tx.customerProfile.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        OR: [
          ...(phoneE164 ? [{ phoneNormalized: phoneE164 }] : []),
          { phone: fromPhone },
          { phone: normalizedPhone },
        ],
      },
    })

    const lead = !customer
      ? await tx.lead.findFirst({
          where: {
            organizationId,
            OR: [{ phone: fromPhone }, { phone: normalizedPhone }],
          },
        })
      : null

    const subjectType = customer ? 'CUSTOMER' : lead ? 'LEAD' : null
    const subjectId = customer?.id ?? lead?.id ?? null

    if (!subjectType || !subjectId) {
      console.warn(
        `[InboundSMS] Unknown sender ${fromPhone} for org ${organizationId}`,
      )
      // TODO: auto-create Lead nếu muốn
      return { unknown: true, fromPhone }
    }

    // Tìm conversation SMS mở hoặc tạo mới
    let conversation = await tx.inboxConversation.findFirst({
      where: {
        organizationId,
        subjectType,
        subjectId,
        channel: 'SMS',
        status: { in: ['OPEN', 'PENDING'] },
      },
      orderBy: { latestMessageAt: 'desc' },
    })

    if (!conversation) {
      conversation = await tx.inboxConversation.create({
        data: {
          organizationId,
          subjectType,
          subjectId,
          channel: 'SMS',
          status: 'OPEN',
          version: 1,
        },
      })
      // Tạo participant
      await tx.inboxParticipant.create({
        data: {
          organizationId,
          conversationId: conversation.id,
          participantType: subjectType,
          participantId: subjectId,
          role: 'CUSTOMER_PARTICIPANT',
          status: 'ACTIVE',
        },
      })
    }

    // Tạo message inbound
    const idempotencyKey =
      providerMessageId ||
      `sms_inbound_${organizationId}_${fromPhone}_${Date.now()}`
    await tx.inboxMessage.create({
      data: {
        organizationId,
        conversationId: conversation.id,
        senderType: subjectType === 'CUSTOMER' ? 'CUSTOMER' : 'LEAD',
        senderId: subjectId,
        direction: 'INBOUND',
        channel: 'SMS',
        purpose: 'SUPPORT',
        body,
        bodyPreview: body.slice(0, 500),
        providerMessageId: providerMessageId || null,
        idempotencyKey,
        payloadHash: idempotencyKey,
        receivedAt: new Date(),
        metadata: { provider },
      },
    })

    // Cập nhật latestMessageAt + auto-reopen
    await tx.inboxConversation.update({
      where: { id: conversation.id },
      data: {
        latestMessageAt: new Date(),
        status: 'OPEN',
        version: { increment: 1 },
      },
    })

    return { success: true, conversationId: conversation.id }
  })
}
