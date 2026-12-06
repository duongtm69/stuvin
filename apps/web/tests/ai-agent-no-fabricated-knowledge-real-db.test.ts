import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@stuvin/db'

const generateReply = vi.hoisted(() => vi.fn(async () => ({
  suggestedReply: 'Studio sẽ kiểm tra và phản hồi thông tin đã xác minh.',
  intent: 'GENERAL', confidence: 0.95, needsHuman: false, matchedFaq: null,
})))
vi.mock('@stuvin/ai', () => ({ AiService: class { generateInboxReply = generateReply } }))
import {
  executeAiAutoReply,
  getStudioAiAgentSettings,
  getStudioLiveContext,
} from '../lib/ai-agent-engine'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const platform = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
    return [admin, platform].every((url) =>
      ['127.0.0.1', 'localhost'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === platform.pathname
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('AI agent uses only verified studio knowledge', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const organizationId = `ai_no_mock_${process.pid}_${Date.now()}`
  let userId = ''
  let customerId = ''
  let conversationId = ''
  let inboundMessageId = ''

  beforeAll(async () => {
    await db.organization.create({ data: { id: organizationId, slug: organizationId, name: 'Verified Studio' } })
  }, 30_000)

  afterAll(async () => {
    await db.inboxMessage.deleteMany({ where: { organizationId } })
    await db.inboxConversation.deleteMany({ where: { organizationId } })
    await db.appActivation.deleteMany({ where: { organizationId } })
    await db.customerProfile.deleteMany({ where: { organizationId } })
    if (userId) await db.user.deleteMany({ where: { id: userId } })
    await db.organization.deleteMany({ where: { id: organizationId } })
    await db.$disconnect()
  }, 30_000)

  it('starts disabled with no invented FAQs or cancellation rule', async () => {
    const settings = await getStudioAiAgentSettings(organizationId)
    expect(settings.enabled).toBe(false)
    expect(settings.faqs).toEqual([])
    expect(settings.customPromptInstructions).toBe('')
    const context = await getStudioLiveContext(organizationId)
    expect(context.studioName).toBe('Verified Studio')
    expect(context.todaySchedule).toEqual([])
    expect(context.pricingSummary).toEqual([])
    expect(context.cancellationPolicy).toBe('')
  })

  it('respects an explicitly empty FAQ list and never replies without app activation', async () => {
    await db.organization.update({ where: { id: organizationId }, data: { settings: { aiAgent: { enabled: true, faqs: [] } } } })
    expect((await getStudioAiAgentSettings(organizationId)).faqs).toEqual([])
    expect(await executeAiAutoReply(organizationId, {
      conversationId: 'missing_conversation', incomingMessageId: 'missing_message', incomingMessageText: 'Chính sách đỗ xe?',
    })).toBeNull()
    expect(await db.inboxMessage.count({ where: { organizationId } })).toBe(0)
  })

  it('writes one tenant-scoped reply for a verified inbound message across retries', async () => {
    userId = `ai_no_mock_user_${process.pid}_${Date.now()}`
    await db.user.create({ data: { id: userId, name: 'AI Test Customer', email: `${userId}@example.test` } })
    customerId = (await db.customerProfile.create({ data: {
      organizationId, userId, fullName: 'AI Test Customer', status: 'ACTIVE',
    } })).id
    conversationId = (await db.inboxConversation.create({ data: {
      organizationId, subjectType: 'CUSTOMER', subjectId: customerId, channel: 'IN_APP', status: 'OPEN',
    } })).id
    inboundMessageId = (await db.inboxMessage.create({ data: {
      organizationId, conversationId, senderType: 'CUSTOMER', direction: 'INBOUND', channel: 'IN_APP',
      purpose: 'SUPPORT', body: 'Giờ mở cửa?', bodyPreview: 'Giờ mở cửa?',
      idempotencyKey: `ai_inbound_${organizationId}`, payloadHash: 'inbound',
    } })).id
    await db.appActivation.create({ data: { organizationId, appId: 'app-ai-support', activatedBy: userId } })

    const input = { conversationId, incomingMessageId: inboundMessageId, incomingMessageText: 'Giờ mở cửa?' }
    const first = await executeAiAutoReply(organizationId, input)
    expect(first?.message.conversationId).toBe(conversationId)
    expect(first?.message.organizationId).toBe(organizationId)
    expect(await executeAiAutoReply(organizationId, input)).toBeNull()
    expect(generateReply).toHaveBeenCalledTimes(1)
    expect(await db.inboxMessage.count({ where: { organizationId, conversationId, direction: 'OUTBOUND' } })).toBe(1)
    expect((await db.inboxConversation.findUniqueOrThrow({ where: { id: conversationId } })).status).toBe('OPEN')
  })
})
