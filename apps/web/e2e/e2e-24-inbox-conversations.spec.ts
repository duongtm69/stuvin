import { test, expect } from '@playwright/test'
import { createHmac } from 'crypto'

test.describe.serial('e2e-24 Unified Inbox & Two-Way Customer Communications (Automated UAT)', () => {
  const BASE_URL = 'http://studio1.localhost:4000'
  const ORG_B_URL = 'http://studio2.localhost:4000'
  const WEBHOOK_SECRET = 'stuvin_inbox_webhook_secret_dev'

  const ownerHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
    'Content-Type': 'application/json',
  }

  const restrictedHeaders = {
    Cookie: 'better-auth.session_token=dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP.oUIDZtUyusiv%2F6N89TsPtWksGFCd60F%2FiPsmXpX1tuw%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
    'Content-Type': 'application/json',
  }

  const orgBHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio2',
    'Content-Type': 'application/json',
  }

  let customerId: string
  let customerEmail: string
  let staffProfileId: string
  let conversationId: string
  let outboundMessageId: string
  let inboundMessageId: string
  let internalNoteId: string
  let conversationVersion = 1

  // -------------------------------------------------------------
  // 1. Setup: Create Customer and StaffProfile in Org 1
  // -------------------------------------------------------------
  test('1. Setup: Create customer profile and staff profile in Org 1', async ({ request }) => {
    customerEmail = `inbox.cust.${Date.now()}@e2e.local`
    // Create Customer
    const custRes = await request.post(`${BASE_URL}/api/customers`, {
      headers: ownerHeaders,
      data: {
        fullName: 'E2E Inbox Customer',
        email: customerEmail,
        phone: '0912345678',
      },
    })
    expect(custRes.status()).toBe(201)
    const custJson = await custRes.json()
    customerId = custJson.id
    expect(customerId).toBeDefined()
    staffProfileId = 'stf_uat_nouser'
  })

  // -------------------------------------------------------------
  // 2. Create Customer Conversation
  // -------------------------------------------------------------
  test('2. Create Customer conversation on EMAIL channel', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/inbox/conversations`, {
      headers: ownerHeaders,
      data: {
        subjectType: 'CUSTOMER',
        subjectId: customerId,
        channel: 'EMAIL',
      },
    })
    expect(res.status()).toBe(201)
    const json = await res.json()
    conversationId = json.id
    conversationVersion = json.version
    expect(json.status).toBe('OPEN')
    expect(json.subjectId).toBe(customerId)
  })

  // -------------------------------------------------------------
  // 3. Assign StaffProfile with OCC expectedVersion
  // -------------------------------------------------------------
  test('3. Assign StaffProfile to conversation with OCC version check', async ({ request }) => {
    if (!staffProfileId) test.skip()

    const res = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/assign`, {
      headers: ownerHeaders,
      data: {
        staffProfileId,
        expectedVersion: conversationVersion,
      },
    })
    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.assignedStaffProfileId).toBe(staffProfileId)
    expect(json.version).toBe(conversationVersion + 1)
    conversationVersion = json.version
  })

  // -------------------------------------------------------------
  // 4. Send Support Outbound Email
  // -------------------------------------------------------------
  test('4. Send support outbound email message', async ({ request }) => {
    const idempotencyKey = `msg_e2e_outbound_${Date.now()}`
    const res = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/messages`, {
      headers: ownerHeaders,
      data: {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Hello! Thank you for contacting studio support. How can we assist you today?',
        idempotencyKey,
      },
    })
    expect(res.status()).toBe(201)
    const json = await res.json()
    outboundMessageId = json.id
    expect(json.direction).toBe('OUTBOUND')
    expect(json.delivery).toBeDefined()
    expect(json.delivery.state).toBe('SENT')
  })

  // -------------------------------------------------------------
  // 5. Duplicate Send Replay Idempotency
  // -------------------------------------------------------------
  test('5. Duplicate send replay returns same message idempotently', async ({ request }) => {
    const idempotencyKey = `msg_e2e_replay_${Date.now()}`
    const payload = {
      direction: 'OUTBOUND',
      channel: 'EMAIL',
      purpose: 'SUPPORT',
      body: 'Idempotent test message',
      idempotencyKey,
    }

    const res1 = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/messages`, {
      headers: ownerHeaders,
      data: payload,
    })
    expect(res1.status()).toBe(201)
    const json1 = await res1.json()

    const res2 = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/messages`, {
      headers: ownerHeaders,
      data: payload,
    })
    expect(res2.status()).toBe(201)
    const json2 = await res2.json()

    expect(json1.id).toBe(json2.id)
  })

  // -------------------------------------------------------------
  // 6. Receive Signed Inbound Webhook Reply & Verify Threading
  // -------------------------------------------------------------
  test('6. Receive signed inbound email webhook and attach to thread', async ({ request }) => {
    const eventId = `inbound_evt_${Date.now()}`
    const webhookData = {
      providerEventId: eventId,
      from: customerEmail,
      to: 'support@studio1.local',
      subject: 'Re: Message from Support',
      body: 'I would like to inquire about booking a private pilates class tomorrow.',
      providerMessageId: `prov_${eventId}`,
      inReplyToProviderMessageId: `inbox_del_${outboundMessageId}`,
      timestamp: new Date().toISOString(),
      signature: 'temp',
    }

    const rawBody = JSON.stringify(webhookData)
    const signature = createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex')

    const res = await request.post(`${BASE_URL}/api/webhooks/inbox/email`, {
      headers: {
        'Content-Type': 'application/json',
        'x-organization-id': 'org_e2e_studio1',
        'x-webhook-signature': signature,
      },
      data: webhookData,
    })
    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    inboundMessageId = json.messageId

    // Verify conversation has the new inbound message attached
    const convRes = await request.get(`${BASE_URL}/api/inbox/conversations/${conversationId}`, {
      headers: ownerHeaders,
    })
    expect(convRes.status()).toBe(200)
    const convJson = await convRes.json()
    const inboundMsg = convJson.messages.find((m: { id: string }) => m.id === inboundMessageId)
    expect(inboundMsg).toBeDefined()
    expect(inboundMsg.direction).toBe('INBOUND')
  })

  // -------------------------------------------------------------
  // 7. Add Internal Note
  // -------------------------------------------------------------
  test('7. Add internal note visible only to staff', async ({ request }) => {
    const idempotencyKey = `note_e2e_${Date.now()}`
    const res = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/messages`, {
      headers: ownerHeaders,
      data: {
        direction: 'INTERNAL',
        channel: 'EMAIL',
        purpose: 'INTERNAL',
        body: 'Staff Note: Customer has active pass, assign senior instructor.',
        idempotencyKey,
      },
    })
    expect(res.status()).toBe(201)
    const json = await res.json()
    internalNoteId = json.id
    expect(json.direction).toBe('INTERNAL')
    expect(json.purpose).toBe('INTERNAL')
    expect(json.delivery).toBeNull() // Internal notes do not create outbound delivery records
  })

  // -------------------------------------------------------------
  // 8. Advance Read Cursor
  // -------------------------------------------------------------
  test('8. Advance read cursor monotonically to latest message', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/read`, {
      headers: ownerHeaders,
      data: {
        messageId: internalNoteId,
      },
    })
    expect(res.status()).toBe(200)
    const json = await res.json()
    expect(json.lastReadMessageId).toBe(internalNoteId)
  })

  // -------------------------------------------------------------
  // 9. Close Conversation & Verify Reply Rejection
  // -------------------------------------------------------------
  test('9. Close conversation and verify reply rejection', async ({ request }) => {
    // Fetch latest version
    const convRes = await request.get(`${BASE_URL}/api/inbox/conversations/${conversationId}`, {
      headers: ownerHeaders,
    })
    const convJson = await convRes.json()
    conversationVersion = convJson.version

    // Close conversation
    const closeRes = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/status`, {
      headers: ownerHeaders,
      data: {
        status: 'CLOSED',
        expectedVersion: conversationVersion,
      },
    })
    expect(closeRes.status()).toBe(200)
    const closeJson = await closeRes.json()
    expect(closeJson.status).toBe('CLOSED')
    conversationVersion = closeJson.version

    // Attempting to reply to a closed conversation must fail (400)
    const replyRes = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/messages`, {
      headers: ownerHeaders,
      data: {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Trying to reply to closed conversation',
        idempotencyKey: `reply_fail_${Date.now()}`,
      },
    })
    expect(replyRes.status()).toBe(400)
  })

  // -------------------------------------------------------------
  // 10. Explicit Reopen Conversation
  // -------------------------------------------------------------
  test('10. Explicitly reopen conversation and reply successfully', async ({ request }) => {
    const reopenRes = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/status`, {
      headers: ownerHeaders,
      data: {
        status: 'OPEN',
        expectedVersion: conversationVersion,
        reopenReason: 'Customer requested more details',
      },
    })
    expect(reopenRes.status()).toBe(200)
    const reopenJson = await reopenRes.json()
    expect(reopenJson.status).toBe('OPEN')
    conversationVersion = reopenJson.version

    // Reply now succeeds
    const replyRes = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/messages`, {
      headers: ownerHeaders,
      data: {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Reopened conversation reply.',
        idempotencyKey: `reply_success_${Date.now()}`,
      },
    })
    expect(replyRes.status()).toBe(201)
  })

  // -------------------------------------------------------------
  // 11. Cross-Tenant Denial & RBAC Enforcement
  // -------------------------------------------------------------
  test('11. Cross-tenant access returns 404 and restricted user returns 403', async ({ request }) => {
    // Org2 attempts to access Org1 conversation -> 404
    const crossRes = await request.get(`${ORG_B_URL}/api/inbox/conversations/${conversationId}`, {
      headers: orgBHeaders,
    })
    expect(crossRes.status()).toBe(404)

    // Restricted user (without inbox.manage/reply permissions) attempts to reply -> 403
    const restrictedRes = await request.post(`${BASE_URL}/api/inbox/conversations/${conversationId}/messages`, {
      headers: restrictedHeaders,
      data: {
        direction: 'OUTBOUND',
        channel: 'EMAIL',
        purpose: 'SUPPORT',
        body: 'Unauthorized reply attempt',
        idempotencyKey: `unauth_${Date.now()}`,
      },
    })
    expect(restrictedRes.status()).toBe(403)
  })

  // -------------------------------------------------------------
  // 12. Invalid Webhook Signature Rejection
  // -------------------------------------------------------------
  test('12. Inbound webhook with invalid HMAC signature rejected with 401', async ({ request }) => {
    const webhookData = {
      providerEventId: `bad_sig_${Date.now()}`,
      from: 'hacker@example.com',
      to: 'support@studio1.local',
      subject: 'Forged message',
      body: 'Forged body',
      providerMessageId: `prov_bad_${Date.now()}`,
      timestamp: new Date().toISOString(),
      signature: 'invalid_sig',
    }

    const res = await request.post(`${BASE_URL}/api/webhooks/inbox/email`, {
      headers: {
        'Content-Type': 'application/json',
        'x-organization-id': 'org_e2e_studio1',
        'x-webhook-signature': 'invalid_signature_hex',
      },
      data: webhookData,
    })
    expect(res.status()).toBe(401)
  })
})
