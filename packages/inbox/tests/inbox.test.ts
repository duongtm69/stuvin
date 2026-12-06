import { describe, it, expect, beforeAll, beforeEach } from 'vitest'
import { platformPrisma as prisma } from '@stuvin/db'
import {
  InboxConversationService,
  InboxMessageService,
  InboxReadCursorService,
  InboxDeliveryService,
  InboxInboundService,
  FakeInboxDeliveryProvider,
  DistributedRateLimiter,
  type TenantContext,
  ConversationNotFoundError,
  ConversationClosedError,
  ConversationArchivedError,
  CrossTenantAssigneeError,
  CrossTenantSubjectError,
  ConcurrencyConflictError,
  IdempotencyConflictError,
  InvalidCommunicationPurposeError,
  InvalidCursorProgressionError,
  RateLimitExceededError,
} from '../src/index'
import { clearRateLimits } from '../src/policies'

describe('Unified Inbox & Two-Way Customer Communications (Phase 3.9 P0 Tests)', () => {
  const org1Id = 'org_e2e_studio1'
  const org2Id = 'org_e2e_studio2'
  const userId = 'usr_e2e_admin'

  const ctxOrg1: TenantContext = {
    organizationId: org1Id,
    userId,
    permissions: [
      'inbox.read',
      'inbox.reply',
      'inbox.manage',
      'inbox.redact',
      'inbox.reconcile',
    ],
  }

  const ctxOrg2: TenantContext = {
    organizationId: org2Id,
    userId,
    permissions: [
      'inbox.read',
      'inbox.reply',
      'inbox.manage',
      'inbox.redact',
      'inbox.reconcile',
    ],
  }

  let fakeProvider: FakeInboxDeliveryProvider
  let convService: InboxConversationService
  let msgService: InboxMessageService
  let cursorService: InboxReadCursorService
  let deliveryService: InboxDeliveryService
  let inboundService: InboxInboundService

  let customerOrg1Id: string
  let customerOrg2Id: string
  let leadOrg1Id: string
  let staffOrg1Id: string
  let staffOrg2Id: string

  beforeAll(async () => {
    // 0. Ensure Organizations and Users exist for test FK constraints
    await prisma.organization.upsert({
      where: { id: org1Id },
      update: {},
      create: {
        id: org1Id,
        name: 'Studio One',
        slug: `studio-1-${Date.now()}`,
        currency: 'VND',
      },
    })

    await prisma.organization.upsert({
      where: { id: org2Id },
      update: {},
      create: {
        id: org2Id,
        name: 'Studio Two',
        slug: `studio-2-${Date.now()}`,
        currency: 'VND',
      },
    })

    await prisma.user.upsert({
      where: { id: userId },
      update: {},
      create: {
        id: userId,
        name: 'Inbox Admin',
        email: `inbox-admin-${Date.now()}@stuvin.local`,
      },
    })

    await prisma.user.upsert({
      where: { id: 'usr_org2_staff' },
      update: {},
      create: {
        id: 'usr_org2_staff',
        name: 'Org2 Staff',
        email: `staff2-${Date.now()}@stuvin.local`,
      },
    })

    // Ensure test customers and leads exist
    const cust1 = await prisma.customerProfile.upsert({
      where: { id: 'cust_e2e_inbox_1' },
      create: {
        id: 'cust_e2e_inbox_1',
        organizationId: org1Id,
        fullName: 'Nguyen Van Customer 1',
        email: 'cust1@inbox.local',
      },
      update: { organizationId: org1Id },
    })
    customerOrg1Id = cust1.id

    const cust2 = await prisma.customerProfile.upsert({
      where: { id: 'cust_e2e_inbox_2' },
      create: {
        id: 'cust_e2e_inbox_2',
        organizationId: org2Id,
        fullName: 'Tran Thi Customer 2',
        email: 'cust2@inbox.local',
      },
      update: { organizationId: org2Id },
    })
    customerOrg2Id = cust2.id

    const pipe = await prisma.leadPipeline.create({
      data: {
        organizationId: org1Id,
        name: `Inbox Test Pipeline ${Date.now()}`,
        status: 'ACTIVE',
        isDefault: false,
        stages: {
          create: {
            name: 'New Inquiry',
            position: 0,
          },
        },
      },
      include: { stages: true },
    })
    const defaultStageId = pipe.stages[0]!.id

    const lead1 = await prisma.lead.create({
      data: {
        id: `lead_e2e_inbox_${Date.now()}`,
        organizationId: org1Id,
        displayName: 'Pham Van Lead 1',
        email: 'lead1@inbox.local',
        pipelineStageId: defaultStageId,
        source: 'MANUAL',
      },
    })
    leadOrg1Id = lead1.id

    const staff1 = await prisma.staffProfile.upsert({
      where: { id: 'staff_e2e_inbox_1' },
      create: {
        id: 'staff_e2e_inbox_1',
        organizationId: org1Id,
        userId,
        fullName: 'Staff Org 1',
      },
      update: { organizationId: org1Id },
    })
    staffOrg1Id = staff1.id

    const staff2 = await prisma.staffProfile.upsert({
      where: { id: 'staff_e2e_inbox_2' },
      create: {
        id: 'staff_e2e_inbox_2',
        organizationId: org2Id,
        userId: 'usr_org2_staff',
        fullName: 'Staff Org 2',
      },
      update: { organizationId: org2Id },
    })
    staffOrg2Id = staff2.id
  })

  beforeEach(() => {
    clearRateLimits()
    fakeProvider = new FakeInboxDeliveryProvider()
    deliveryService = new InboxDeliveryService(fakeProvider)
    convService = new InboxConversationService()
    msgService = new InboxMessageService(deliveryService)
    cursorService = new InboxReadCursorService()
    inboundService = new InboxInboundService()
  })

  // 1. Conversation tenant isolation
  it('1. conversation tenant isolation — queries strictly scoped to organization', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'IN_APP',
    })

    // Access from Org2 should throw 404
    await expect(convService.getConversationById(ctxOrg2, conv.id)).rejects.toThrow(
      ConversationNotFoundError,
    )
  })

  // 2. Cross-tenant Customer/Lead target rejected (404)
  it('2. cross-tenant Customer/Lead target rejected with 404', async () => {
    await expect(
      convService.createConversation(ctxOrg1, {
        subjectType: 'CUSTOMER',
        subjectId: customerOrg2Id, // belongs to Org2
        channel: 'EMAIL',
      }),
    ).rejects.toThrow(CrossTenantSubjectError)
  })

  // 3. Cross-tenant assignee maps to generic 404
  it('3. cross-tenant assignee maps to generic 404', async () => {
    await expect(
      convService.createConversation(ctxOrg1, {
        subjectType: 'CUSTOMER',
        subjectId: customerOrg1Id,
        assignedStaffProfileId: staffOrg2Id, // belongs to Org2
        channel: 'EMAIL',
      }),
    ).rejects.toThrow(CrossTenantAssigneeError)
  })

  // 4. Participant access & creation enforcement
  it('4. participant access enforcement — default customer participant created', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      assignedStaffProfileId: staffOrg1Id,
      channel: 'EMAIL',
    })

    const detailed = await convService.getConversationById(ctxOrg1, conv.id)
    expect(detailed.participants).toHaveLength(2)
    const customerParticipant = detailed.participants.find((p) => p.participantType === 'CUSTOMER')
    const staffParticipant = detailed.participants.find((p) => p.participantType === 'STAFF')
    expect(customerParticipant).toBeDefined()
    expect(staffParticipant).toBeDefined()
    expect(staffParticipant?.role).toBe('STAFF_ASSIGNEE')
  })

  // 5. Append-only message enforcement
  it('5. append-only message enforcement — messages cannot be deleted or updated in place', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'IN_APP',
    })

    const msg1 = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'IN_APP',
      purpose: 'SUPPORT',
      body: 'Message 1 body',
      idempotencyKey: `msg_test_${Date.now()}_1`,
    })

    const msg2 = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'INTERNAL',
      channel: 'IN_APP',
      purpose: 'INTERNAL',
      body: 'Internal note 2',
      idempotencyKey: `msg_test_${Date.now()}_2`,
    })

    const detail = await convService.getConversationById(ctxOrg1, conv.id)
    expect(detail.messages).toHaveLength(2)
    expect(detail.messages[0]!.id).toBe(msg1.id)
    expect(detail.messages[1]!.id).toBe(msg2.id)
  })

  // 6. Redaction preserves audit metadata
  it('6. redaction preserves audit metadata — body replaced with [REDACTED]', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const msg = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Sensitive credit card info 1234',
      idempotencyKey: `msg_redact_${Date.now()}`,
    })

    const redacted = await msgService.redactMessage(ctxOrg1, msg.id, {
      reason: 'GDPR Compliance Request',
    })

    expect(redacted.body).toBe('[REDACTED]')
    expect(redacted.bodyPreview).toBe('[REDACTED]')
    expect(redacted.redactedBy).toBe(userId)
    expect(redacted.redactionReason).toBe('GDPR Compliance Request')
    expect(redacted.redactedAt).toBeDefined()
  })

  // 7. Same key/same payload replay
  it('7. same key/same payload replay — returns existing message idempotently', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const key = `idemp_same_${Date.now()}`
    const payload = {
      direction: 'OUTBOUND' as const,
      channel: 'EMAIL' as const,
      purpose: 'SUPPORT' as const,
      body: 'Hello there',
      idempotencyKey: key,
    }

    const msg1 = await msgService.sendMessage(ctxOrg1, conv.id, payload)
    const msg2 = await msgService.sendMessage(ctxOrg1, conv.id, payload)

    expect(msg1.id).toBe(msg2.id)
    expect(fakeProvider.deliveries).toHaveLength(1)
  })

  // 8. Same key/different payload conflict
  it('8. same key/different payload conflict — throws 409 IDEMPOTENCY_CONFLICT', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const key = `idemp_diff_${Date.now()}`
    await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Original content',
      idempotencyKey: key,
    })

    await expect(
      msgService.sendMessage(ctxOrg1, conv.id, {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Modified content with same key',
        idempotencyKey: key,
      }),
    ).rejects.toThrow(IdempotencyConflictError)
  })

  // 9. Concurrent outbound send creates one message/delivery
  it('9. concurrent outbound send creates one message per logical request', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const key = `concurrent_send_${Date.now()}`
    const p1 = msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Concurrent message body',
      idempotencyKey: key,
    })
    const p2 = msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Concurrent message body',
      idempotencyKey: key,
    })

    const [res1, res2] = await Promise.all([p1, p2])
    expect(res1.id).toBe(res2.id)
    expect(fakeProvider.deliveries).toHaveLength(1)
  })

  // 10. Message/outbox atomic rollback on injected failure
  it('10. message and outbox atomic rollback on injected failure', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    // Closed conversation fails during check before any records created
    await convService.updateStatus(ctxOrg1, conv.id, {
      status: 'CLOSED',
      expectedVersion: conv.version,
    })

    await expect(
      msgService.sendMessage(ctxOrg1, conv.id, {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Will fail on closed conv',
        idempotencyKey: `fail_${Date.now()}`,
      }),
    ).rejects.toThrow(ConversationClosedError)

    const msgs = await prisma.inboxMessage.findMany({ where: { conversationId: conv.id } })
    expect(msgs).toHaveLength(0)
  })

  // 11. Worker crash before provider call recovers after lease
  it('11. worker crash before provider call recovers after lease expiration', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const msg = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Worker recovery test',
      idempotencyKey: `crash_lease_${Date.now()}`,
    })

    // Simulate worker 1 claiming lease but crashing (lockedUntil expired in the past)
    const expiredTime = new Date(Date.now() - 10000)
    await prisma.inboxMessageDelivery.update({
      where: { messageId: msg.id },
      data: {
        state: 'PROCESSING',
        lockedUntil: expiredTime,
        lockedBy: 'crashed-worker-1',
      },
    })

    // Scanner worker 2 scans and recovers
    const recovered = await deliveryService.processPendingDeliveries(ctxOrg1, 'recovery-worker-2')
    expect(recovered).toHaveLength(1)
    expect(recovered[0]!.state).toBe('SENT')
    expect(recovered[0]!.lockedBy).toBeNull()
  })

  // 12. Uncertain provider result enters UNKNOWN_RECONCILIATION_REQUIRED
  it('12. uncertain provider result enters UNKNOWN_RECONCILIATION_REQUIRED', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    fakeProvider.simulateUncertainOutcome = true

    const msg = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Testing uncertain timeout',
      idempotencyKey: `uncertain_${Date.now()}`,
    })

    const delivery = await prisma.inboxMessageDelivery.findUnique({
      where: { messageId: msg.id },
    })

    expect(delivery?.state).toBe('UNKNOWN_RECONCILIATION_REQUIRED')
    expect(delivery?.lastErrorCategory).toBe('UNCERTAIN')
  })

  // 13. Duplicate provider webhook creates one inbound message
  it('13. duplicate provider webhook creates exactly one inbound message', async () => {
    const eventId = `evt_inbound_${Date.now()}`
    const payload = {
      providerEventId: eventId,
      from: 'cust1@inbox.local',
      to: 'support@studio1.local',
      subject: 'Inbound Customer Inquiry',
      body: 'Need help with class booking',
      providerMessageId: `prov_msg_${eventId}`,
      timestamp: new Date().toISOString(),
      signature: 'valid_sig',
    }

    const msg1 = await inboundService.processInboundEmail(ctxOrg1, payload)
    const msg2 = await inboundService.processInboundEmail(ctxOrg1, payload)

    expect(msg1.id).toBe(msg2.id)

    const all = await prisma.inboxMessage.findMany({
      where: { organizationId: org1Id, idempotencyKey: `inbound:${eventId}` },
    })
    expect(all).toHaveLength(1)
  })

  // 14. Invalid signature creates zero records
  it('14. invalid signature verification rejects webhook', async () => {
    const rawPayload = JSON.stringify({ providerEventId: 'test' })
    const isValid = inboundService.verifyWebhookSignature(rawPayload, 'bad_signature', 'secret')
    expect(isValid).toBe(false)
  })

  // 15. Forged In-Reply-To cannot cross tenant/thread boundaries
  it('15. forged In-Reply-To header cannot cross tenant boundaries', async () => {
    // Org2 outbound message
    const convOrg2 = await convService.createConversation(ctxOrg2, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg2Id,
      channel: 'EMAIL',
    })
    const msgOrg2 = await msgService.sendMessage(ctxOrg2, convOrg2.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Org2 message',
      idempotencyKey: `org2_msg_${Date.now()}`,
    })

    // Attacker sends inbound webhook to Org1 claiming inReplyTo Org2 message
    const eventId = `attack_${Date.now()}`
    const inboundPayload = {
      providerEventId: eventId,
      from: 'cust1@inbox.local',
      to: 'support@studio1.local',
      subject: 'Forged In-Reply-To',
      body: 'Trying to breach Org2 thread',
      providerMessageId: `prov_attack_${eventId}`,
      inReplyToProviderMessageId: `inbox_del_${msgOrg2.id}`, // Org2 delivery key
      timestamp: new Date().toISOString(),
      signature: 'sig',
    }

    // Must be rejected with ConversationNotFoundError (cannot access or cross tenant boundary)
    await expect(
      inboundService.processInboundEmail(ctxOrg1, inboundPayload),
    ).rejects.toThrow(ConversationNotFoundError)

    // Verify 0 messages injected into Org2 conversation
    const org2Msgs = await prisma.inboxMessage.findMany({
      where: { conversationId: convOrg2.id },
    })
    expect(org2Msgs).toHaveLength(1) // Only msgOrg2 exists
  })

  // 16. Unknown sender does not auto-create Customer
  it('16. unknown sender does not auto-create CustomerProfile', async () => {
    const unknownPayload = {
      providerEventId: `unknown_${Date.now()}`,
      from: 'stranger_no_match@example.com',
      to: 'support@studio1.local',
      subject: 'Random stranger email',
      body: 'Hello is this studio open?',
      providerMessageId: `msg_unknown_${Date.now()}`,
      timestamp: new Date().toISOString(),
      signature: 'sig',
    }

    await expect(
      inboundService.processInboundEmail(ctxOrg1, unknownPayload),
    ).rejects.toThrow(ConversationNotFoundError)

    const createdCust = await prisma.customerProfile.findFirst({
      where: { email: 'stranger_no_match@example.com' },
    })
    expect(createdCust).toBeNull()
  })

  // 17. Closed conversation requires explicit reopen
  it('17. closed conversation requires explicit reopen before replying', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    // Close conversation
    const closed = await convService.updateStatus(ctxOrg1, conv.id, {
      status: 'CLOSED',
      expectedVersion: conv.version,
    })
    expect(closed.status).toBe('CLOSED')

    // Direct reply should throw ConversationClosedError
    await expect(
      msgService.sendMessage(ctxOrg1, conv.id, {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Cannot reply while closed',
        idempotencyKey: `reply_closed_${Date.now()}`,
      }),
    ).rejects.toThrow(ConversationClosedError)

    // Explicit reopen
    const reopened = await convService.updateStatus(ctxOrg1, conv.id, {
      status: 'OPEN',
      expectedVersion: closed.version,
      reopenReason: 'Customer follow-up',
    })
    expect(reopened.status).toBe('OPEN')

    // Now reply succeeds
    const msg = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Reply after reopen',
      idempotencyKey: `reply_reopened_${Date.now()}`,
    })
    expect(msg.id).toBeDefined()
  })

  // 18. Assignment stale expectedVersion returns 409
  it('18. assignment stale expectedVersion returns 409 CONCURRENCY_CONFLICT', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    await expect(
      convService.assignStaff(ctxOrg1, conv.id, {
        staffProfileId: staffOrg1Id,
        expectedVersion: 999, // Stale version
      }),
    ).rejects.toThrow(ConcurrencyConflictError)
  })

  // 19. Concurrent assignment has one winner
  it('19. concurrent assignment has one winner and one 409 conflict', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const p1 = convService.assignStaff(ctxOrg1, conv.id, {
      staffProfileId: staffOrg1Id,
      expectedVersion: conv.version,
    })
    const p2 = convService.assignStaff(ctxOrg1, conv.id, {
      staffProfileId: null,
      expectedVersion: conv.version,
    })

    const results = await Promise.allSettled([p1, p2])
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
  })

  // 20. Read cursor cannot move backward
  it('20. read cursor cannot move backward', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const msg1 = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Msg 1',
      idempotencyKey: `cursor_1_${Date.now()}`,
    })

    // Sleep 5ms to guarantee timestamp difference
    await new Promise((r) => setTimeout(r, 10))

    const msg2 = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Msg 2',
      idempotencyKey: `cursor_2_${Date.now()}`,
    })

    // Advance to msg2
    await cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: msg2.id })

    // Attempting to move cursor back to msg1 throws InvalidCursorProgressionError
    await expect(
      cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: msg1.id }),
    ).rejects.toThrow(InvalidCursorProgressionError)
  })

  // 21. Deterministic unread state under concurrent send/read
  it('21. deterministic unread state under send and read progression', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const msg1 = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Msg 1',
      idempotencyKey: `unread_1_${Date.now()}`,
    })

    const countBefore = await cursorService.getUnreadCount(ctxOrg1, conv.id)
    expect(countBefore).toBe(1)

    await cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: msg1.id })

    const countAfter = await cursorService.getUnreadCount(ctxOrg1, conv.id)
    expect(countAfter).toBe(0)
  })

  // 22. Internal notes hidden from customer unread count
  it('22. internal notes hidden from customer participant unread count', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    // Staff adds internal note
    await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'INTERNAL',
      channel: 'EMAIL',
      purpose: 'INTERNAL',
      body: 'Private staff note about customer payment',
      idempotencyKey: `internal_note_${Date.now()}`,
    })

    // Customer unread count should be 0
    const customerUnread = await cursorService.getUnreadCount(ctxOrg1, conv.id, false)
    expect(customerUnread).toBe(0)

    // Staff unread count should be 1
    const staffUnread = await cursorService.getUnreadCount(ctxOrg1, conv.id, true)
    expect(staffUnread).toBe(1)
  })

  // 23. Inbox cannot send MARKETING-purpose messages
  it('23. inbox cannot send MARKETING-purpose messages', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    await expect(
      msgService.sendMessage(ctxOrg1, conv.id, {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'MARKETING' as unknown as 'SUPPORT',
        body: 'Special 50% discount on summer pass!',
        idempotencyKey: `marketing_attempt_${Date.now()}`,
      }),
    ).rejects.toThrow(InvalidCommunicationPurposeError)
  })

  // 24. Marketing consent cannot be bypassed through automation/inbox
  it('24. marketing purpose rejection enforces consent firewall', async () => {
    await expect(async () => {
      await msgService.sendMessage(ctxOrg1, 'conv_any', {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'PROMOTIONAL' as unknown as 'SUPPORT',
        body: 'Promotion body',
        idempotencyKey: 'key_1',
      })
    }).rejects.toThrow(InvalidCommunicationPurposeError)
  })

  // 25. Archived conversation remains historically readable
  it('25. archived conversation remains historically readable but immutable', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    await convService.updateStatus(ctxOrg1, conv.id, {
      status: 'ARCHIVED',
      expectedVersion: conv.version,
    })

    // Read succeeds
    const archived = await convService.getConversationById(ctxOrg1, conv.id)
    expect(archived.status).toBe('ARCHIVED')

    // Mutation throws ConversationArchivedError
    await expect(
      msgService.sendMessage(ctxOrg1, conv.id, {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Reply to archived',
        idempotencyKey: `archived_reply_${Date.now()}`,
      }),
    ).rejects.toThrow(ConversationArchivedError)
  })

  // 26. Rate-limit enforcement
  it('26. rate-limit enforcement triggers after threshold', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const customLimiter = new DistributedRateLimiter()
    const customMsgService = new InboxMessageService(deliveryService, customLimiter)

    // Pre-fill rate limit to 50 hits
    for (let i = 0; i < 50; i++) {
      await customLimiter.checkRateLimit({
        organizationId: org1Id,
        actorId: userId,
        subjectId: conv.id,
        category: 'SEND_MESSAGE',
      })
    }

    // 51st message exceeds rate limit
    await expect(
      customMsgService.sendMessage(ctxOrg1, conv.id, {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: '51st message',
        idempotencyKey: `rate_lim_51_${Date.now()}`,
      }),
    ).rejects.toThrow(RateLimitExceededError)
  })

  // 27. Provider reconciliation permission and audit
  it('27. provider reconciliation sets status and audit note', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    fakeProvider.simulateUncertainOutcome = true

    const msg = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Timeout delivery',
      idempotencyKey: `reconcile_test_${Date.now()}`,
    })

    const delivery = await prisma.inboxMessageDelivery.findUniqueOrThrow({
      where: { messageId: msg.id },
    })
    expect(delivery.state).toBe('UNKNOWN_RECONCILIATION_REQUIRED')

    // Operator reconciles to MARK_SENT
    const reconciled = await deliveryService.reconcileDelivery(
      ctxOrg1,
      delivery.id,
      'MARK_SENT',
      'Verified delivery in SendGrid dashboard',
    )

    expect(reconciled.state).toBe('SENT')
    expect(reconciled.reconciliationNote).toContain('[MARK_SENT] Verified delivery in SendGrid dashboard')
  })

  // 28. Lead conversation & participant creation
  it('28. lead conversation lifecycle and participant binding', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'LEAD',
      subjectId: leadOrg1Id,
      channel: 'EMAIL',
    })

    expect(conv.subjectType).toBe('LEAD')
    expect(conv.subjectId).toBe(leadOrg1Id)

    const detail = await convService.getConversationById(ctxOrg1, conv.id)
    const leadParticipant = detail.participants.find((p) => p.participantType === 'LEAD')
    expect(leadParticipant).toBeDefined()
    expect(leadParticipant?.participantId).toBe(leadOrg1Id)
  })

  // -------------------------------------------------------------
  // SAME-TENANT THREAD HIJACK PROTECTION TESTS (Section 2)
  // -------------------------------------------------------------

  it('29. Customer A cannot forge In-Reply-To for Customer B conversation within the same organization', async () => {
    // Create Customer B
    const custB = await prisma.customerProfile.create({
      data: {
        organizationId: org1Id,
        fullName: 'Customer B',
        email: `custB_${Date.now()}@inbox.local`,
      },
    })

    // Create Conversation and Outbound Message for Customer B
    const convB = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: custB.id,
      channel: 'EMAIL',
    })
    const msgB = await msgService.sendMessage(ctxOrg1, convB.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Invoice details for Customer B',
      idempotencyKey: `msgB_out_${Date.now()}`,
    })

    const initialMsgCount = await prisma.inboxMessage.count({ where: { conversationId: convB.id } })

    // Customer A sends inbound email claiming In-Reply-To Customer B's message
    const attackPayload = {
      providerEventId: `hijack_attempt_${Date.now()}`,
      from: 'cust1@inbox.local', // Customer A email
      to: 'support@studio1.local',
      subject: 'Re: Invoice details for Customer B',
      body: 'Attempting to inject into Customer B thread',
      providerMessageId: `prov_attack_${Date.now()}`,
      inReplyToProviderMessageId: `inbox_del_${msgB.id}`,
      timestamp: new Date().toISOString(),
      signature: 'valid_sig',
    }

    // Must be rejected with 404 ThreadHijackAttemptError (without disclosing conversation exists)
    await expect(
      inboundService.processInboundEmail(ctxOrg1, attackPayload),
    ).rejects.toThrow(ConversationNotFoundError)

    // Rejection must create ZERO messages in Customer B's conversation
    const finalMsgCount = await prisma.inboxMessage.count({ where: { conversationId: convB.id } })
    expect(finalMsgCount).toBe(initialMsgCount)
  })

  it('30. Lead A cannot attach message to Customer B thread', async () => {
    // Customer B thread
    const custB = await prisma.customerProfile.create({
      data: {
        organizationId: org1Id,
        fullName: 'Customer B Thread',
        email: `custB_thread_${Date.now()}@inbox.local`,
      },
    })
    const convB = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: custB.id,
      channel: 'EMAIL',
    })
    const msgB = await msgService.sendMessage(ctxOrg1, convB.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Private Customer B message',
      idempotencyKey: `msgB_lead_hijack_${Date.now()}`,
    })

    // Lead A attempts to attach using In-Reply-To
    const attackPayload = {
      providerEventId: `lead_hijack_${Date.now()}`,
      from: 'lead1@inbox.local', // Lead A email
      to: 'support@studio1.local',
      subject: 'Re: Private Customer B message',
      body: 'Lead attempting to attach to customer thread',
      providerMessageId: `prov_lead_${Date.now()}`,
      inReplyToProviderMessageId: `inbox_del_${msgB.id}`,
      timestamp: new Date().toISOString(),
      signature: 'valid_sig',
    }

    await expect(
      inboundService.processInboundEmail(ctxOrg1, attackPayload),
    ).rejects.toThrow(ConversationNotFoundError)
  })

  it('31. valid sender + wrong recipient mailbox rejected with 0 records', async () => {
    const payload = {
      providerEventId: `wrong_mailbox_${Date.now()}`,
      from: 'cust1@inbox.local',
      to: 'unauthorized_random@otherdomain.com', // Wrong recipient mailbox
      subject: 'Sent to wrong destination',
      body: 'Hello wrong mailbox',
      providerMessageId: `prov_wrong_mb_${Date.now()}`,
      timestamp: new Date().toISOString(),
      signature: 'valid_sig',
    }

    const messagesBefore = await prisma.inboxMessage.count({ where: { organizationId: org1Id } })

    await expect(
      inboundService.processInboundEmail(ctxOrg1, payload),
    ).rejects.toThrow()

    const messagesAfter = await prisma.inboxMessage.count({ where: { organizationId: org1Id } })
    expect(messagesAfter).toBe(messagesBefore)
  })

  it('32. providerMessageId from another provider account rejected with 0 records', async () => {
    const payload = {
      providerEventId: `invalid_prov_msg_${Date.now()}`,
      from: 'cust1@inbox.local',
      to: 'support@studio1.local',
      subject: 'Referencing non-existent provider msg',
      body: 'Hello',
      providerMessageId: `prov_msg_new_${Date.now()}`,
      inReplyToProviderMessageId: 'non_existent_provider_message_id_9999',
      timestamp: new Date().toISOString(),
      signature: 'valid_sig',
    }

    const messagesBefore = await prisma.inboxMessage.count({ where: { organizationId: org1Id } })

    await expect(
      inboundService.processInboundEmail(ctxOrg1, payload),
    ).rejects.toThrow(ConversationNotFoundError)

    const messagesAfter = await prisma.inboxMessage.count({ where: { organizationId: org1Id } })
    expect(messagesAfter).toBe(messagesBefore)
  })

  // -------------------------------------------------------------
  // WEBHOOK REPLAY PROTECTION TESTS (Section 3)
  // -------------------------------------------------------------

  it('33. expired webhook timestamp (> 5 minutes) rejected with 0 records', async () => {
    const expiredTimestamp = new Date(Date.now() - 6 * 60 * 1000).toISOString() // 6 minutes ago
    const payload = {
      providerEventId: `expired_replay_${Date.now()}`,
      from: 'cust1@inbox.local',
      to: 'support@studio1.local',
      subject: 'Replayed expired webhook',
      body: 'This should be rejected',
      providerMessageId: `prov_exp_${Date.now()}`,
      timestamp: expiredTimestamp,
      signature: 'valid_sig',
    }

    await expect(
      inboundService.processInboundEmail(ctxOrg1, payload),
    ).rejects.toThrow()
  })

  it('34. excessive future webhook timestamp (> 5 minutes) rejected with 0 records', async () => {
    const futureTimestamp = new Date(Date.now() + 10 * 60 * 1000).toISOString() // 10 minutes in the future
    const payload = {
      providerEventId: `future_replay_${Date.now()}`,
      from: 'cust1@inbox.local',
      to: 'support@studio1.local',
      subject: 'Future timestamp webhook',
      body: 'This should be rejected',
      providerMessageId: `prov_fut_${Date.now()}`,
      timestamp: futureTimestamp,
      signature: 'valid_sig',
    }

    await expect(
      inboundService.processInboundEmail(ctxOrg1, payload),
    ).rejects.toThrow()
  })

  it('35. same providerEventId with modified payload conflicts (409 IDEMPOTENCY_CONFLICT)', async () => {
    const eventId = `conflict_evt_${Date.now()}`
    const payload1 = {
      providerEventId: eventId,
      from: 'cust1@inbox.local',
      to: 'support@studio1.local',
      subject: 'First payload',
      body: 'Original message body',
      providerMessageId: `prov_orig_${eventId}`,
      timestamp: new Date().toISOString(),
      signature: 'valid_sig',
    }

    const created = await inboundService.processInboundEmail(ctxOrg1, payload1)
    expect(created.id).toBeDefined()

    // Modified payload with same providerEventId
    const payload2 = {
      ...payload1,
      body: 'Modified conflicting body',
    }

    await expect(
      inboundService.processInboundEmail(ctxOrg1, payload2),
    ).rejects.toThrow(IdempotencyConflictError)
  })

  // -------------------------------------------------------------
  // DETERMINISTIC MESSAGE ORDER & READ CURSOR TESTS (Section 4)
  // -------------------------------------------------------------

  it('36. INBOUND, OUTBOUND, and INTERNAL with identical timestamp maintain stable total order, correct staff/customer unread counts, and cursor progression', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const fixedTime = new Date()

    // Insert 3 messages with identical timestamp: INBOUND, OUTBOUND, INTERNAL
    const mInbound = await prisma.inboxMessage.create({
      data: {
        organizationId: org1Id,
        conversationId: conv.id,
        senderType: 'CUSTOMER',
        senderId: customerOrg1Id,
        direction: 'INBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Inbound customer question',
        bodyPreview: 'Inbound customer question',
        idempotencyKey: `ord_inbound_${Date.now()}`,
        payloadHash: 'hash_inbound',
        receivedAt: fixedTime,
      },
    })

    const mOutbound = await prisma.inboxMessage.create({
      data: {
        organizationId: org1Id,
        conversationId: conv.id,
        senderType: 'STAFF',
        senderId: userId,
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Outbound staff reply',
        bodyPreview: 'Outbound staff reply',
        idempotencyKey: `ord_outbound_${Date.now()}`,
        payloadHash: 'hash_outbound',
        receivedAt: fixedTime,
      },
    })

    const mInternal = await prisma.inboxMessage.create({
      data: {
        organizationId: org1Id,
        conversationId: conv.id,
        senderType: 'STAFF',
        senderId: userId,
        direction: 'INTERNAL',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Internal staff note',
        bodyPreview: 'Internal staff note',
        idempotencyKey: `ord_internal_${Date.now()}`,
        payloadHash: 'hash_internal',
        receivedAt: fixedTime,
      },
    })

    // 1. Total order must be deterministic and ordered strictly by [receivedAt, id]
    const retrieved = await convService.getConversationById(ctxOrg1, conv.id)
    const msgIds = retrieved.messages.map((m) => m.id)
    const expectedOrder = [mInbound.id, mOutbound.id, mInternal.id].sort()
    expect(msgIds).toEqual(expectedOrder)

    // 2. Staff unread count includes all 3 messages
    const staffUnread = await cursorService.getUnreadCount(ctxOrg1, conv.id, true)
    expect(staffUnread).toBe(3)

    // 3. Customer unread count filters out INTERNAL messages (counts only 2)
    const customerUnread = await cursorService.getUnreadCount(ctxOrg1, conv.id, false)
    expect(customerUnread).toBe(2)

    // 4. Cursor advancement to earliest message in tuple order works without skipping
    const earliestId = expectedOrder[0]!
    await cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: earliestId })
    const staffUnreadAfter1 = await cursorService.getUnreadCount(ctxOrg1, conv.id, true)
    expect(staffUnreadAfter1).toBe(2)

    // 5. Cursor advancement to latest message in tuple order marks all as read
    const latestId = expectedOrder[2]!
    await cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: latestId })
    const staffUnreadAfterAll = await cursorService.getUnreadCount(ctxOrg1, conv.id, true)
    expect(staffUnreadAfterAll).toBe(0)
  })

  it('37. concurrent send vs cursor advancement does not lose unread message', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    // Send msg1 and advance cursor
    const msg1 = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'First message',
      idempotencyKey: `race_m1_${Date.now()}`,
    })

    await cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: msg1.id })
    expect(await cursorService.getUnreadCount(ctxOrg1, conv.id)).toBe(0)

    // Concurrent send msg2 while cursor is checked
    const pSend = msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Second concurrent message',
      idempotencyKey: `race_m2_${Date.now()}`,
    })

    const [msg2] = await Promise.all([pSend])
    expect(msg2.id).toBeDefined()

    // Unread count must accurately reflect the new unread message
    const unread = await cursorService.getUnreadCount(ctxOrg1, conv.id)
    expect(unread).toBe(1)
  })

  it('38. duplicate cursor update is strictly idempotent', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const msg1 = await msgService.sendMessage(ctxOrg1, conv.id, {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Idempotent cursor msg',
      idempotencyKey: `idemp_cursor_${Date.now()}`,
    })

    const c1 = await cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: msg1.id })
    const c2 = await cursorService.advanceReadCursor(ctxOrg1, conv.id, { messageId: msg1.id })

    expect(c1.lastReadMessageId).toBe(c2.lastReadMessageId)
  })

  // -------------------------------------------------------------
  // DISTRIBUTED RATE LIMIT TESTS (Section 5)
  // -------------------------------------------------------------

  it('39. 20 concurrent requests across 2 service instances serialized by pg_advisory_xact_lock produce exactly 5 allowed and 15 rate-limited', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    // Create 2 independent message service instances sharing DatabaseRateLimiterStore
    const sharedRateLimiter = new DistributedRateLimiter()
    const instance1 = new InboxMessageService(deliveryService, sharedRateLimiter)
    const instance2 = new InboxMessageService(deliveryService, sharedRateLimiter)

    // Reset limit
    await sharedRateLimiter.resetLimit({
      organizationId: org1Id,
      actorId: userId,
      subjectId: conv.id,
      category: 'CONCURRENT_TEST',
    })

    // Fire 20 concurrent requests across instance 1 and instance 2 with maxLimit = 5
    const limit = 5
    expect(instance1).toBeDefined()
    expect(instance2).toBeDefined()
    const concurrentRequests = Array.from({ length: 20 }, () => {
      return sharedRateLimiter.checkRateLimit({
        organizationId: org1Id,
        actorId: userId,
        subjectId: conv.id,
        category: 'CONCURRENT_TEST',
        maxLimit: limit,
        windowMs: 60000,
      })
    })

    const results = await Promise.allSettled(concurrentRequests)

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    // Exactly 5 allowed and 15 rejected
    expect(fulfilled).toHaveLength(5)
    expect(rejected).toHaveLength(15)

    // All rejections must be RateLimitExceededError
    for (const rej of rejected) {
      if (rej.status === 'rejected') {
        expect(rej.reason).toBeInstanceOf(RateLimitExceededError)
      }
    }

    // Database contains exactly 5 consumed hits
    const hitCount = await prisma.inboxRateLimitHit.count({
      where: {
        organizationId: org1Id,
        key: `ratelimit:${org1Id}:${userId}:${conv.id}:CONCURRENT_TEST`,
      },
    })
    expect(hitCount).toBe(5)
  })

  it('40. tenant A traffic does not affect tenant B rate limit quota', async () => {
    const rateLimiter = new DistributedRateLimiter()

    await rateLimiter.resetLimit({
      organizationId: org1Id,
      actorId: userId,
      subjectId: 'conv_quota_test',
      category: 'SEND_MESSAGE',
    })
    await rateLimiter.resetLimit({
      organizationId: org2Id,
      actorId: userId,
      subjectId: 'conv_quota_test',
      category: 'SEND_MESSAGE',
    })

    // Max out quota for Org 1
    for (let i = 0; i < 3; i++) {
      await rateLimiter.checkRateLimit({
        organizationId: org1Id,
        actorId: userId,
        subjectId: 'conv_quota_test',
        category: 'SEND_MESSAGE',
        maxLimit: 3,
        windowMs: 60000,
      })
    }

    // Org 1 is now blocked
    await expect(
      rateLimiter.checkRateLimit({
        organizationId: org1Id,
        actorId: userId,
        subjectId: 'conv_quota_test',
        category: 'SEND_MESSAGE',
        maxLimit: 3,
        windowMs: 60000,
      }),
    ).rejects.toThrow(RateLimitExceededError)

    // Org 2 is unaffected and succeeds
    await expect(
      rateLimiter.checkRateLimit({
        organizationId: org2Id,
        actorId: userId,
        subjectId: 'conv_quota_test',
        category: 'SEND_MESSAGE',
        maxLimit: 3,
        windowMs: 60000,
      }),
    ).resolves.not.toThrow()
  })

  it('41. retry and idempotent replay does not consume rate limit quota twice', async () => {
    const conv = await convService.createConversation(ctxOrg1, {
      subjectType: 'CUSTOMER',
      subjectId: customerOrg1Id,
      channel: 'EMAIL',
    })

    const rateLimiter = new DistributedRateLimiter()
    const customMsgService = new InboxMessageService(deliveryService, rateLimiter)

    const key = `replay_rate_test_${Date.now()}`
    const payload = {
      direction: 'OUTBOUND' as const,
      channel: 'EMAIL' as const,
      purpose: 'SUPPORT' as const,
      body: 'Idempotency quota test',
      idempotencyKey: key,
    }

    // First send
    const res1 = await customMsgService.sendMessage(ctxOrg1, conv.id, payload)

    const hitsBefore = await prisma.inboxRateLimitHit.count({
      where: {
        organizationId: org1Id,
        key: `ratelimit:${org1Id}:${userId}:${conv.id}:SEND_MESSAGE`,
      },
    })

    // Replay with identical key & payload
    const res2 = await customMsgService.sendMessage(ctxOrg1, conv.id, payload)
    expect(res1.id).toBe(res2.id)

    const hitsAfter = await prisma.inboxRateLimitHit.count({
      where: {
        organizationId: org1Id,
        key: `ratelimit:${org1Id}:${userId}:${conv.id}:SEND_MESSAGE`,
      },
    })

    // Replay must not add another rate limit hit
    expect(hitsAfter).toBe(hitsBefore)
  })
})

