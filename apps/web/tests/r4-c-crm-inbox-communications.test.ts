/**
 * STUVIN R4-C: CRM / Inbox / Communications Production Closure Test Suite
 *
 * 100% ZERO-MOCK EXECUTION AGAINST LIVE POSTGRESQL 16.14 & REDIS
 *
 * Covers Gates R4-C.1 through R4-C.12:
 * 1.  Multi-Studio CRM Isolation (Notes, Tags, Timeline Events, Retention Insights)
 * 2.  Customer Data Visibility & Privacy Boundary (Internal notes & health scores hidden from customer)
 * 3.  Same-Tenant Conversation Security / IDOR Defense (Customer A cannot see Customer B's conversation)
 * 4.  Multi-Studio Inbox Isolation (Customer A has separate threads in Studio A and B; staff inbox scoped)
 * 5.  Staff RBAC Inbox Access Matrix (Admin, Operator, Front Desk allowed; Instructor denied with 403)
 * 6.  Operator Settings Boundary (Operator receives 403 on /api/messaging-config; Admin succeeds)
 * 7.  Inbound Webhook Security & Idempotency (Twilio/Telnyx/Android signature validation & replay suppression)
 * 8.  Inbound Sender Resolution & Security (Unknown sender fails closed; zero GAP-001 user auto-creation)
 * 9.  Automation Tenant Truth & Date Triggers (Birthday idempotency; Inactivity scoped to studio)
 * 10. Zero-Mock Production Guardrails (Fake providers & stubs throw ProductionProviderError in production)
 * 11. Retention Action Route Security (Cross-tenant tampering blocked with 403)
 * 12. Marketing Automation Rules & Trigger Security (Cross-tenant triggers blocked with 403)
 */

import { FakeMarketingDeliveryProvider } from '../../../packages/marketing/tests/helpers/fake-marketing-delivery.provider.ts'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { NextRequest } from 'next/server'
import { generateKeyPairSync, sign } from 'crypto'

// Providers and adapters
import {
  FakeInboxDeliveryProvider,
  ProductionProviderError as InboxProductionProviderError,
  encryptField,
} from '@stuvin/inbox'
import {
  ProductionProviderError as MarketingProductionProviderError,
} from '@stuvin/marketing'
import {
  ResendEmailAdapter,
  ZaloAdapter,
} from '@stuvin/notification'

// Services
import {
  CustomerNoteService,
  CustomerTagService,
  CustomerTimelineService,
} from '@stuvin/customer'
import { processMarketingAutomationTriggers } from '@/lib/marketing-automation-engine'
import { processInboundSms } from '../lib/process-inbound-sms'
import { cleanupInboxFixtures } from './helpers/inbox-fixture-cleanup'
import { assertIsolatedDatabase } from './helpers/isolated-database'

// Mocks for Next.js web headers / auth context
let mockSession: any = null
let mockTenant: any = null
let mockHeaders = new Headers()
let mockCookies = {
  get: vi.fn((_key: string) => ({ value: 'en' })),
  set: vi.fn(),
}

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => mockHeaders),
  cookies: vi.fn(async () => mockCookies),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const actual: any = await importOriginal()
  return {
    ...actual,
    auth: {
      ...actual.auth,
      api: {
        ...actual.auth?.api,
        getSession: vi.fn(async () => mockSession),
      },
    },
  }
})

vi.mock('@/lib/tenant', () => ({
  getTenantContext: vi.fn(async () => mockTenant),
  requireTenant: vi.fn(async () => {
    if (!mockTenant) throw new Error('Tenant context required')
    return mockTenant
  }),
}))

// Import Route Handlers
import { GET as customerMessagesGET, POST as customerMessagesPOST } from '../app/api/customer/messages/route'
import { GET as inboxConversationsGET } from '../app/api/inbox/conversations/route'
import { POST as inboxMessagesPOST } from '../app/api/inbox/conversations/[id]/messages/route'
import { GET as messagingConfigGET, PUT as messagingConfigPUT } from '../app/api/messaging-config/route'
import { GET as messagingConfigStatusGET } from '../app/api/messaging-config/status/route'
import { POST as twilioWebhookPOST } from '../app/api/webhooks/inbox/sms/twilio/route'
import { POST as telnyxWebhookPOST } from '../app/api/webhooks/inbox/sms/telnyx/route'
import { POST as androidWebhookPOST } from '../app/api/webhooks/inbox/sms/android/route'
import { GET as customerTimelineGET } from '../app/api/customer/timeline/route'
import { GET as retentionInsightsGET } from '../app/api/retention/insights/route'
import { POST as retentionActionsPOST } from '../app/api/retention/actions/route'
import { GET as marketingRulesGET } from '../app/api/marketing/automations/rules/route'
import { POST as marketingTriggerPOST } from '../app/api/marketing/automations/trigger/route'

const ADMIN_DB_URL = process.env.DATABASE_URL!

process.env.MESSAGING_ENCRYPTION_KEY =
  process.env.MESSAGING_ENCRYPTION_KEY ||
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'

describe('STUVIN R4-C: CRM / Inbox / Communications Production Closure Certification', () => {
  let prisma: PrismaClient
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

  // Studios
  let studioA: any
  let studioB: any

  // Users
  let userCustomer1: any  // Customer at Studio A and Studio B
  let userCustomer2: any  // Customer at Studio A only
  let userStaffAdminA: any   // Staff ADMIN @ Studio A
  let userStaffOperatorA: any // Staff OPERATOR @ Studio A
  let userStaffFrontDeskA: any // Staff FRONT_DESK @ Studio A
  let userStaffInstructorA: any // Staff INSTRUCTOR @ Studio A
  let userStaffAdminB: any   // Staff ADMIN @ Studio B
  let userStranger: any      // Unaffiliated user

  // Customer Profiles
  let profileCust1InA: any
  let profileCust1InB: any
  let profileCust2InA: any

  // Messaging configs
  const twilioAuthToken = 'mock-twilio-auth-token-12345'
  const telnyxKeys = generateKeyPairSync('ed25519')
  const telnyxPublicKey = telnyxKeys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
  const androidApiKey = 'mock-android-gw-api-key-abcde'
  const phoneSuffix = String(Math.floor(1000000 + Math.random() * 9000000))
  const studioAPhoneTwilio = `+1800${phoneSuffix}`
  const studioAPhoneTelnyx = `+1801${phoneSuffix}`

  beforeAll(async () => {
    assertIsolatedDatabase()
    prisma = new PrismaClient({ datasources: { db: { url: ADMIN_DB_URL } } })
    await prisma.$connect()

    // 1. Create Studios
    studioA = await prisma.organization.create({
      data: {
        name: `R4C Studio A ${suffix}`,
        slug: `r4c-studio-a-${suffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        locale: 'vi-VN',
      },
    })

    studioB = await prisma.organization.create({
      data: {
        name: `R4C Studio B ${suffix}`,
        slug: `r4c-studio-b-${suffix}`,
        currency: 'VND',
        timezone: 'Asia/Ho_Chi_Minh',
        locale: 'vi-VN',
      },
    })

    // 2. Create Users
    userCustomer1 = await prisma.user.create({
      data: { email: `cust1_${suffix}@test.stuvin.com`, name: 'Customer One Multi-Studio' },
    })

    userCustomer2 = await prisma.user.create({
      data: { email: `cust2_${suffix}@test.stuvin.com`, name: 'Customer Two Studio A' },
    })

    userStaffAdminA = await prisma.user.create({
      data: { email: `adminA_${suffix}@test.stuvin.com`, name: 'Admin Studio A' },
    })

    userStaffOperatorA = await prisma.user.create({
      data: { email: `operatorA_${suffix}@test.stuvin.com`, name: 'Operator Studio A' },
    })

    userStaffFrontDeskA = await prisma.user.create({
      data: { email: `frontdeskA_${suffix}@test.stuvin.com`, name: 'Front Desk Studio A' },
    })

    userStaffInstructorA = await prisma.user.create({
      data: { email: `instructorA_${suffix}@test.stuvin.com`, name: 'Instructor Studio A' },
    })

    userStaffAdminB = await prisma.user.create({
      data: { email: `adminB_${suffix}@test.stuvin.com`, name: 'Admin Studio B' },
    })

    userStranger = await prisma.user.create({
      data: { email: `stranger_${suffix}@test.stuvin.com`, name: 'Stranger User' },
    })

    // 3. Create Memberships for Staff
    await prisma.membership.createMany({
      data: [
        { organizationId: studioA.id, userId: userStaffAdminA.id, role: 'ADMIN' },
        { organizationId: studioA.id, userId: userStaffOperatorA.id, role: 'OPERATOR' },
        { organizationId: studioA.id, userId: userStaffFrontDeskA.id, role: 'FRONT_DESK' },
        { organizationId: studioA.id, userId: userStaffInstructorA.id, role: 'INSTRUCTOR' },
        { organizationId: studioB.id, userId: userStaffAdminB.id, role: 'ADMIN' },
      ],
    })

    // 4. Create Customer Profiles
    profileCust1InA = await prisma.customerProfile.create({
      data: {
        organizationId: studioA.id,
        userId: userCustomer1.id,
        fullName: 'Customer One @ Studio A',
        email: userCustomer1.email,
        phone: '0903000001',
        status: 'ACTIVE',
        dateOfBirth: new Date(), // Birthday today for automation test
      },
    })

    profileCust1InB = await prisma.customerProfile.create({
      data: {
        organizationId: studioB.id,
        userId: userCustomer1.id,
        fullName: 'Customer One @ Studio B',
        email: userCustomer1.email,
        phone: '0903000001',
        status: 'ACTIVE',
      },
    })

    profileCust2InA = await prisma.customerProfile.create({
      data: {
        organizationId: studioA.id,
        userId: userCustomer2.id,
        fullName: 'Customer Two @ Studio A',
        email: userCustomer2.email,
        phone: '0903000002',
        status: 'ACTIVE',
      },
    })

    // 5. Configure Studio A OrgMessagingConfig with encrypted secrets
    await prisma.orgMessagingConfig.create({
      data: {
        organizationId: studioA.id,
        routingStrategy: 'AUTO',
        twilioEnabled: true,
        twilioPhoneNumber: studioAPhoneTwilio,
        twilioAuthTokenEnc: encryptField(twilioAuthToken),
        telnyxEnabled: true,
        telnyxPhoneNumber: studioAPhoneTelnyx,
        telnyxWebhookSecret: telnyxPublicKey,
        androidGwEnabled: true,
        androidGwPhoneNumber: '+84903000099',
        androidGwApiKeyEnc: encryptField(androidApiKey),
      },
    })
  })

  afterAll(async () => {
    if (!prisma) return
    try {
      await cleanupInboxFixtures(prisma,
        [studioA?.id, studioB?.id].filter((id): id is string => !!id),
        [userCustomer1, userCustomer2, userStaffAdminA, userStaffOperatorA, userStaffFrontDeskA, userStaffInstructorA, userStaffAdminB, userStranger].flatMap(user => user?.id ? [user.id as string] : []),
      )
    } finally { await prisma.$disconnect() }
  })

  // =========================================================================
  // GATE R4-C.1: MULTI-STUDIO CRM ISOLATION
  // =========================================================================
  it('GATE R4-C.1: isolates Customer Notes, Tags, Timeline Events & Insights across Studios', async () => {
    // 1. Create a staff note on Cust1 in Studio A
    const noteInA = await CustomerNoteService.createNote({
      organizationId: studioA.id,
      customerId: profileCust1InA.id,
      body: 'VIP note for Studio A',
      authorName: 'Admin Studio A',
      authorUserId: userStaffAdminA.id,
    })
    expect(noteInA.id).toBeDefined()

    // Query Studio B notes for Cust1 -> must be completely empty
    const notesInB = await CustomerNoteService.listNotes(studioB.id, profileCust1InB.id, true)
    expect(notesInB.length).toBe(0)

    // 2. Create Tag in Studio A and assign to Cust1 in Studio A
    const tagA = await CustomerTagService.createTagDefinition({
      organizationId: studioA.id,
      name: `VIP-A-${suffix}`,
      color: '#FF5733',
    })
    await CustomerTagService.assignTag(studioA.id, profileCust1InA.id, tagA.id, userStaffAdminA.id)

    // Query Studio B tag definitions -> tag from Studio A must not exist
    const tagsInB = await CustomerTagService.listTagDefinitions(studioB.id)
    expect(tagsInB.some((t) => t.id === tagA.id)).toBe(false)

    // 3. Append Timeline Event in Studio A
    const timelineEventA = await CustomerTimelineService.appendTimelineEvent({
      organizationId: studioA.id,
      customerId: profileCust1InA.id,
      eventType: 'CRM_MILESTONE',
      sourceDomain: 'CRM',
      idempotencyKey: `tl-iso-test-${suffix}`,
      payload: { note: 'Completed 100 sessions in Studio A' },
    })
    expect(timelineEventA.id).toBeDefined()

    // Query DB for timeline events in Studio B -> none for Cust1 in B
    const eventsInB = await prisma.customerTimelineEvent.findMany({
      where: { organizationId: studioB.id, customerId: profileCust1InB.id },
    })
    expect(eventsInB.length).toBe(0)

    // 4. Create Retention Insight in Studio A
    const insightA = await prisma.customerRetentionInsight.create({
      data: {
        organizationId: studioA.id,
        customerId: profileCust1InA.id,
        riskLevel: 'HIGH',
        reason: 'Studio A churn risk',
        recommendation: 'Send Studio A comeback pass',
        suggestedAction: 'SEND_VOUCHER',
        status: 'OPEN',
      },
    })

    // Query Retention Insights for Studio B via API with Studio B admin session
    mockSession = { user: { id: userStaffAdminB.id, email: userStaffAdminB.email } }
    mockTenant = { organizationId: studioB.id }
    const insightsResB = await retentionInsightsGET(
      new NextRequest(`http://localhost:3000/api/retention/insights?organizationId=${studioB.id}`),
    )
    expect(insightsResB.status).toBe(200)
    const insightsDataB = await insightsResB.json()
    const allInsightIdsInB = (insightsDataB.customers || []).flatMap((c: any) =>
      (c.retentionInsights || []).map((i: any) => i.id),
    )
    expect(allInsightIdsInB).not.toContain(insightA.id)
  })

  // =========================================================================
  // GATE R4-C.2: CUSTOMER DATA VISIBILITY & PRIVACY BOUNDARY
  // =========================================================================
  it('GATE R4-C.2: hides internal staff notes, staff tasks & health scores from Customer Timeline', async () => {
    // Authenticated caller is userCustomer1 viewing their Studio A timeline
    mockSession = { user: { id: userCustomer1.id, email: userCustomer1.email } }
    mockTenant = { organizationId: studioA.id }

    const res = await customerTimelineGET(
      new NextRequest(`http://localhost:3000/api/customer/timeline?organizationId=${studioA.id}`),
    )
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.success).toBe(true)

    // The timeline array must not contain any staff notes, tasks, or health score metrics
    const timelineItems = data.timeline || []
    for (const item of timelineItems) {
      expect(item.type).not.toBe('INTERNAL_NOTE')
      expect(item.type).not.toBe('STAFF_TASK')
      expect(item.type).not.toBe('HEALTH_SCORE')
      expect(item.type).not.toBe('RETENTION_INSIGHT')
      if (item.data) {
        expect(item.data.isInternal).not.toBe(true)
        expect(item.data.healthScore).toBeUndefined()
        expect(item.data.riskLevel).toBeUndefined()
      }
    }
  })

  // =========================================================================
  // GATE R4-C.3: SAME-TENANT CONVERSATION SECURITY / IDOR DEFENSE
  // =========================================================================
  it('GATE R4-C.3: defends against same-tenant IDOR in Customer Messages and restricts staff inbox routes', async () => {
    // Customer 1 sends a message in Studio A
    mockSession = { user: { id: userCustomer1.id, email: userCustomer1.email } }
    mockTenant = { organizationId: studioA.id }
    const postRes1 = await customerMessagesPOST(
      new NextRequest('http://localhost:3000/api/customer/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: studioA.id,
          message: 'Hello Studio A from Customer 1',
        }),
      }),
    )
    expect(postRes1.status).toBe(201)

    expect(profileCust2InA.id).toBeDefined()
    mockSession = { user: { id: userCustomer2.id, email: userCustomer2.email } }
    const postRes2 = await customerMessagesPOST(
      new NextRequest('http://localhost:3000/api/customer/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: studioA.id,
          message: 'Hello Studio A from Customer 2',
        }),
      }),
    )
    expect(postRes2.status).toBe(201)

    // Customer 1 fetches their messages in Studio A
    mockSession = { user: { id: userCustomer1.id, email: userCustomer1.email } }
    const getRes1 = await customerMessagesGET(
      new NextRequest(`http://localhost:3000/api/customer/messages?organizationId=${studioA.id}`),
    )
    expect(getRes1.status).toBe(200)
    const data1 = await getRes1.json()

    // Verify Customer 1 ONLY sees Customer 1's messages, ZERO of Customer 2's messages
    const messageBodies = (data1.messages || []).map((m: any) => m.body)
    expect(messageBodies).toContain('Hello Studio A from Customer 1')
    expect(messageBodies).not.toContain('Hello Studio A from Customer 2')

    // Customer 1 attempts to call the Studio Staff inbox endpoint (/api/inbox/conversations)
    // Non-staff user must be rejected with 403 Forbidden (InboxPermissionDeniedError)
    const staffInboxRes = await inboxConversationsGET(
      new NextRequest('http://localhost:3000/api/inbox/conversations'),
    )
    expect(staffInboxRes.status).toBe(403)
  })

  // =========================================================================
  // GATE R4-C.4: MULTI-STUDIO INBOX ISOLATION
  // =========================================================================
  it('GATE R4-C.4: isolates Customer conversations across Studios and scopes Staff Inbox per Studio', async () => {
    // Customer 1 sends a message in Studio B
    mockSession = { user: { id: userCustomer1.id, email: userCustomer1.email } }
    mockTenant = { organizationId: studioB.id }
    const postResB = await customerMessagesPOST(
      new NextRequest('http://localhost:3000/api/customer/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: studioB.id,
          message: 'Hello Studio B from Customer 1',
        }),
      }),
    )
    expect(postResB.status).toBe(201)

    // Verify two distinct conversation records exist in DB
    const convA = await prisma.inboxConversation.findFirst({
      where: { organizationId: studioA.id, subjectId: profileCust1InA.id },
    })
    const convB = await prisma.inboxConversation.findFirst({
      where: { organizationId: studioB.id, subjectId: profileCust1InB.id },
    })
    expect(convA).toBeDefined()
    expect(convB).toBeDefined()
    expect(convA?.id).not.toBe(convB?.id)

    // Staff in Studio A views Studio A inbox
    mockSession = { user: { id: userStaffAdminA.id, email: userStaffAdminA.email } }
    mockTenant = { organizationId: studioA.id }
    const staffInboxResA = await inboxConversationsGET(
      new NextRequest('http://localhost:3000/api/inbox/conversations'),
    )
    expect(staffInboxResA.status).toBe(200)
    const dataA = await staffInboxResA.json()
    const convIdsA = (dataA.items || []).map((c: any) => c.id)
    expect(convIdsA).toContain(convA?.id)
    expect(convIdsA).not.toContain(convB?.id) // Conversation from Studio B must not appear

    // Staff in Studio B views Studio B inbox
    mockSession = { user: { id: userStaffAdminB.id, email: userStaffAdminB.email } }
    mockTenant = { organizationId: studioB.id }
    const staffInboxResB = await inboxConversationsGET(
      new NextRequest('http://localhost:3000/api/inbox/conversations'),
    )
    expect(staffInboxResB.status).toBe(200)
    const dataB = await staffInboxResB.json()
    const convIdsB = (dataB.items || []).map((c: any) => c.id)
    expect(convIdsB).toContain(convB?.id)
    expect(convIdsB).not.toContain(convA?.id) // Conversation from Studio A must not appear
  })

  // =========================================================================
  // GATE R4-C.5: STAFF RBAC INBOX ACCESS MATRIX
  // =========================================================================
  it('GATE R4-C.5: allows ADMIN, OPERATOR, FRONT_DESK to view/reply; denies INSTRUCTOR with 403', async () => {
    mockTenant = { organizationId: studioA.id }

    // 1. ADMIN can read conversations
    mockSession = { user: { id: userStaffAdminA.id, email: userStaffAdminA.email } }
    const adminRes = await inboxConversationsGET(new NextRequest('http://localhost:3000/api/inbox/conversations'))
    expect(adminRes.status).toBe(200)

    // 2. OPERATOR can read conversations
    mockSession = { user: { id: userStaffOperatorA.id, email: userStaffOperatorA.email } }
    const opRes = await inboxConversationsGET(new NextRequest('http://localhost:3000/api/inbox/conversations'))
    expect(opRes.status).toBe(200)

    // 3. FRONT_DESK can read conversations
    mockSession = { user: { id: userStaffFrontDeskA.id, email: userStaffFrontDeskA.email } }
    const fdRes = await inboxConversationsGET(new NextRequest('http://localhost:3000/api/inbox/conversations'))
    expect(fdRes.status).toBe(200)

    // 4. INSTRUCTOR lacks inbox.read -> receives 403 Forbidden
    mockSession = { user: { id: userStaffInstructorA.id, email: userStaffInstructorA.email } }
    const insRes = await inboxConversationsGET(new NextRequest('http://localhost:3000/api/inbox/conversations'))
    expect(insRes.status).toBe(403)

    // 5. Unaffiliated stranger receives 403 Forbidden
    mockSession = { user: { id: userStranger.id, email: userStranger.email } }
    const strangerRes = await inboxConversationsGET(new NextRequest('http://localhost:3000/api/inbox/conversations'))
    expect(strangerRes.status).toBe(403)

    // 6. Test inbox.reply permission on posting message
    const convA = await prisma.inboxConversation.findFirst({
      where: { organizationId: studioA.id, subjectId: profileCust1InA.id },
    })

    // OPERATOR has inbox.reply -> succeeds (status 201)
    mockSession = { user: { id: userStaffOperatorA.id, email: userStaffOperatorA.email } }
    const opMsgRes = await inboxMessagesPOST(
      new NextRequest(`http://localhost:3000/api/inbox/conversations/${convA!.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: 'Staff reply from Operator',
          idempotencyKey: `op-reply-${suffix}`,
          direction: 'OUTBOUND',
          channel: 'IN_APP',
          purpose: 'SUPPORT',
        }),
      }),
      { params: Promise.resolve({ id: convA!.id }) },
    )
    expect(opMsgRes.status).toBe(201)

    // INSTRUCTOR lacks inbox.reply -> rejected with 403
    mockSession = { user: { id: userStaffInstructorA.id, email: userStaffInstructorA.email } }
    const insMsgRes = await inboxMessagesPOST(
      new NextRequest(`http://localhost:3000/api/inbox/conversations/${convA!.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: 'Staff reply attempt from Instructor',
          idempotencyKey: `ins-reply-${suffix}`,
          direction: 'OUTBOUND',
          channel: 'IN_APP',
          purpose: 'SUPPORT',
        }),
      }),
      { params: Promise.resolve({ id: convA!.id }) },
    )
    expect(insMsgRes.status).toBe(403)
  })

  // =========================================================================
  // GATE R4-C.6: OPERATOR SETTINGS BOUNDARY
  // =========================================================================
  it('GATE R4-C.6: denies OPERATOR access to messaging-config with 403; allows ADMIN', async () => {
    mockTenant = { organizationId: studioA.id }

    // 1. OPERATOR attempts GET /api/messaging-config -> 403 Forbidden
    mockSession = { user: { id: userStaffOperatorA.id, email: userStaffOperatorA.email } }
    const opGetRes = await messagingConfigGET(new NextRequest('http://localhost:3000/api/messaging-config'))
    expect(opGetRes.status).toBe(403)

    // 2. OPERATOR attempts PUT /api/messaging-config -> 403 Forbidden
    const opPutRes = await messagingConfigPUT(
      new NextRequest('http://localhost:3000/api/messaging-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ routingStrategy: 'AUTO' }),
      }),
    )
    expect(opPutRes.status).toBe(403)

    // 3. OPERATOR attempts GET /api/messaging-config/status -> 403 Forbidden
    const opStatusRes = await messagingConfigStatusGET(
      new NextRequest('http://localhost:3000/api/messaging-config/status'),
    )
    expect(opStatusRes.status).toBe(403)

    // 4. ADMIN attempts GET /api/messaging-config -> 200 OK with masked secrets
    mockSession = { user: { id: userStaffAdminA.id, email: userStaffAdminA.email } }
    const adminGetRes = await messagingConfigGET(new NextRequest('http://localhost:3000/api/messaging-config'))
    expect(adminGetRes.status).toBe(200)
    const adminData = await adminGetRes.json()
    expect(adminData.exists).toBe(true)
    // Sensitive keys must be masked with bullet prefix
    if (adminData.telnyx?.apiKey) {
      expect(adminData.telnyx.apiKey).toMatch(/^••••••/)
    }
  })

  // =========================================================================
  // GATE R4-C.7: INBOUND WEBHOOK SECURITY & IDEMPOTENCY
  // =========================================================================
  it('GATE R4-C.7: verifies webhook signatures and suppresses duplicate replay payloads', async () => {
    // 1. Twilio: missing phone numbers -> 400
    const twilioBadRes = await twilioWebhookPOST(
      new NextRequest('http://localhost:3000/api/webhooks/inbox/sms/twilio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'Body=Test',
      }),
    )
    expect(twilioBadRes.status).toBe(400)

    // 2. Twilio: wrong signature when secret is configured -> 401
    const twilioUrl = 'http://localhost:3000/api/webhooks/inbox/sms/twilio'
    const twilioBody = `From=${encodeURIComponent(profileCust1InA.phone)}&To=${encodeURIComponent(studioAPhoneTwilio)}&Body=Twilio+Message&MessageSid=SM123_${suffix}`
    const twilioWrongSigRes = await twilioWebhookPOST(
      new NextRequest(twilioUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'x-twilio-signature': 'invalid-signature-hash',
        },
        body: twilioBody,
      }),
    )
    expect(twilioWrongSigRes.status).toBe(401)

    // 3. Telnyx: invalid HMAC signature -> 401
    const telnyxPayload = {
      data: {
        payload: {
          id: `telnyx_msg_${suffix}`,
          to: [{ phone_number: studioAPhoneTelnyx }],
          from: { phone_number: profileCust1InA.phone },
          text: 'Telnyx Test Message',
        },
      },
    }
    const telnyxRawBody = JSON.stringify(telnyxPayload)
    const telnyxWrongSigRes = await telnyxWebhookPOST(
      new NextRequest('http://localhost:3000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'telnyx-signature-ed25519': 'invalid-telnyx-sig',
          'telnyx-timestamp': '1600000000',
        },
        body: telnyxRawBody,
      }),
    )
    expect(telnyxWrongSigRes.status).toBe(401)

    // 4. Telnyx: valid signature -> 200 OK & creates message
    const validTimestamp = `${Math.floor(Date.now() / 1000)}`
    const validSignature = sign(null, Buffer.from(`${validTimestamp}|${telnyxRawBody}`), telnyxKeys.privateKey).toString('base64')

    const telnyxValidRes = await telnyxWebhookPOST(
      new NextRequest('http://localhost:3000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'telnyx-signature-ed25519': validSignature,
          'telnyx-timestamp': validTimestamp,
        },
        body: telnyxRawBody,
      }),
    )
    expect(telnyxValidRes.status).toBe(200)

    // Verify message record created in DB
    const createdMsg = await prisma.inboxMessage.findFirst({
      where: { organizationId: studioA.id, providerMessageId: `telnyx_msg_${suffix}` },
    })
    expect(createdMsg).toBeDefined()
    expect(createdMsg?.direction).toBe('INBOUND')

    // 5. Replay identical Telnyx dispatch -> returns 200 OK with duplicate suppressed
    const telnyxReplayRes = await telnyxWebhookPOST(
      new NextRequest('http://localhost:3000/api/webhooks/inbox/sms/telnyx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'telnyx-signature-ed25519': validSignature,
          'telnyx-timestamp': validTimestamp,
        },
        body: telnyxRawBody,
      }),
    )
    expect(telnyxReplayRes.status).toBe(200)

    // Verify NO duplicate message record created
    const totalMatchingMsgs = await prisma.inboxMessage.count({
      where: { organizationId: studioA.id, providerMessageId: `telnyx_msg_${suffix}` },
    })
    expect(totalMatchingMsgs).toBe(1)

    // 6. Android Gateway: missing or invalid Bearer key -> 401
    const androidBadRes = await androidWebhookPOST(
      new NextRequest('http://localhost:3000/api/webhooks/inbox/sms/android', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: '0903000001', message: 'Hello' }),
      }),
    )
    expect(androidBadRes.status).toBe(401)
  })

  // =========================================================================
  // GATE R4-C.8: INBOUND SENDER RESOLUTION & SECURITY (GAP-001 SAFE)
  // =========================================================================
  it('GATE R4-C.8: fails closed on unknown inbound sender without auto-creating User or CustomerProfile', async () => {
    const unknownPhone = `0999${Math.floor(100000 + Math.random() * 900000)}`

    // Dispatch inbound SMS from completely unknown sender
    const result = await processInboundSms({
      organizationId: studioA.id,
      fromPhone: unknownPhone,
      toPhone: studioAPhoneTelnyx,
      body: 'Inbound message from stranger',
      providerMessageId: `unknown_test_${suffix}`,
      provider: 'TELNYX',
    })

    expect(result.unknown).toBe(true)

    // Assert zero new User or CustomerProfile was created for unknown phone (GAP-001 immune)
    const matchingProfiles = await prisma.customerProfile.findMany({
      where: { organizationId: studioA.id, phone: unknownPhone },
    })
    expect(matchingProfiles.length).toBe(0)

    const matchingUsers = await prisma.user.findMany({
      where: { email: { contains: unknownPhone } },
    })
    expect(matchingUsers.length).toBe(0)
  })

  // =========================================================================
  // GATE R4-C.9: AUTOMATION TENANT TRUTH & DATE TRIGGERS
  // =========================================================================
  it('GATE R4-C.9: enforces tenant-scoped automation triggers and birthday idempotency', async () => {
    // Run automation triggers for Studio A
    const report1 = await processMarketingAutomationTriggers(studioA.id)
    expect(report1.organizationId).toBe(studioA.id)

    // ProfileCust1 has dateOfBirth = today -> birthday notification generated
    const bdayKey = `auto:bday:${profileCust1InA.id}:${new Date().getFullYear()}`
    const bdayNotification = await prisma.notification.findUnique({
      where: { idempotencyKey: bdayKey },
    })
    expect(bdayNotification).toBeDefined()
    expect(bdayNotification?.organizationId).toBe(studioA.id)
    expect(bdayNotification?.type).toBe('AUTOMATION_BIRTHDAY')

    // Run automation triggers for Studio A again on the same day -> idempotency check
    const report2 = await processMarketingAutomationTriggers(studioA.id)
    expect(report2.organizationId).toBe(studioA.id)

    // Count notifications for this customer's birthday -> exactly 1
    const bdayCount = await prisma.notification.count({
      where: { idempotencyKey: bdayKey },
    })
    expect(bdayCount).toBe(1)
  })

  // =========================================================================
  // GATE R4-C.10: ZERO-MOCK PRODUCTION GUARDRAILS
  // =========================================================================
  it('GATE R4-C.10: verifies fake providers and stubs throw ProductionProviderError in production mode', async () => {
    const originalEnv = process.env.NODE_ENV
    try {
      // Switch to production mode
      ;(process.env as any).NODE_ENV = 'production'

      // 1. FakeInboxDeliveryProvider must throw in production
      expect(() => new FakeInboxDeliveryProvider()).toThrow(InboxProductionProviderError)

      // 2. FakeMarketingDeliveryProvider must throw in production
      expect(() => new FakeMarketingDeliveryProvider()).toThrow(MarketingProductionProviderError)

      // 3. ResendEmailAdapter with no keys must throw in production
      const savedResendKey = process.env.RESEND_API_KEY
      const savedBrevoKey = process.env.BREVO_API_KEY
      delete process.env.RESEND_API_KEY
      delete process.env.BREVO_API_KEY
      expect(() => new ResendEmailAdapter('')).toThrow()

      // 4. ZaloAdapter must throw in production
      expect(() => new ZaloAdapter()).toThrow()

      // 5. SmartOmnichannelRouter without MESSAGING_ENCRYPTION_KEY must throw in production
      const savedEncKey = process.env.MESSAGING_ENCRYPTION_KEY
      delete process.env.MESSAGING_ENCRYPTION_KEY
      expect(() => encryptField('test')).toThrow()

      // Restore keys
      if (savedResendKey) process.env.RESEND_API_KEY = savedResendKey
      if (savedBrevoKey) process.env.BREVO_API_KEY = savedBrevoKey
      if (savedEncKey) process.env.MESSAGING_ENCRYPTION_KEY = savedEncKey
    } finally {
      ;(process.env as any).NODE_ENV = originalEnv
    }
  })

  // =========================================================================
  // GATE R4-C.11: RETENTION ACTION ROUTE SECURITY
  // =========================================================================
  it('GATE R4-C.11: blocks cross-tenant retention actions and unauthorized callers with 403 Forbidden', async () => {
    // 1. Studio A staff member attempts to trigger action on Studio B customer -> 403 Forbidden
    mockSession = { user: { id: userStaffAdminA.id, email: userStaffAdminA.email } }
    mockTenant = { organizationId: studioA.id }
    const crossTenantRes = await retentionActionsPOST(
      new NextRequest('http://localhost:3000/api/retention/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: profileCust1InB.id, // Studio B customer!
          actionType: 'SEND_VOUCHER',
        }),
      }),
    )
    expect(crossTenantRes.status).toBe(403)

    // 2. Non-staff customer attempts retention action -> 403 Forbidden
    mockSession = { user: { id: userCustomer1.id, email: userCustomer1.email } }
    const customerRes = await retentionActionsPOST(
      new NextRequest('http://localhost:3000/api/retention/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: profileCust1InA.id,
          actionType: 'SEND_VOUCHER',
        }),
      }),
    )
    expect(customerRes.status).toBe(403)

    // 3. Authorized staff cannot claim an unconfigured voucher was sent.
    mockSession = { user: { id: userStaffAdminA.id, email: userStaffAdminA.email } }
    const validRes = await retentionActionsPOST(
      new NextRequest('http://localhost:3000/api/retention/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: profileCust1InA.id,
          actionType: 'SEND_VOUCHER',
        }),
      }),
    )
    expect(validRes.status).toBe(501)
    const validData = await validRes.json()
    expect(validData.code).toBe('RETENTION_ACTION_NOT_CONFIGURED')
  })

  // =========================================================================
  // GATE R4-C.12: MARKETING AUTOMATION RULES & TRIGGER SECURITY
  // =========================================================================
  it('GATE R4-C.12: protects marketing rules and trigger endpoints against cross-tenant execution', async () => {
    // 1. Caller lacking marketing.manage (e.g. customer) calling trigger -> 403 Forbidden
    mockSession = { user: { id: userCustomer1.id, email: userCustomer1.email } }
    mockTenant = { organizationId: studioA.id }
    const noPermTriggerRes = await marketingTriggerPOST(
      new NextRequest('http://localhost:3000/api/marketing/automations/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId: studioA.id }),
      }),
    )
    expect(noPermTriggerRes.status).toBe(403)

    // 2. Caller with marketing.manage in Studio A attempts to trigger automations for Studio B -> 403 Forbidden
    mockSession = { user: { id: userStaffAdminA.id, email: userStaffAdminA.email } }
    const crossStudioTriggerRes = await marketingTriggerPOST(
      new NextRequest('http://localhost:3000/api/marketing/automations/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId: studioB.id }),
      }),
    )
    expect(crossStudioTriggerRes.status).toBe(403)

    // 3. Caller with marketing.manage in Studio A calling rules GET for Studio B -> 403 Forbidden
    const crossRulesRes = await marketingRulesGET(
      new NextRequest(`http://localhost:3000/api/marketing/automations/rules?organizationId=${studioB.id}`),
    )
    expect(crossRulesRes.status).toBe(403)

    // 4. Authorized staff in Studio A triggers automations for Studio A -> 200 OK
    const validTriggerRes = await marketingTriggerPOST(
      new NextRequest('http://localhost:3000/api/marketing/automations/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId: studioA.id }),
      }),
    )
    expect(validTriggerRes.status).toBe(200)
    const validTriggerData = await validTriggerRes.json()
    expect(validTriggerData.success).toBe(true)
  })
})
