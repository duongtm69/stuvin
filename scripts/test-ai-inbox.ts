import { platformPrisma as prisma } from '../packages/db/src/index.ts'
import { AiService } from '../packages/ai/src/ai.service.ts'

async function run() {
  console.log('--- Testing AI Inbox Agent Real Engine Lifecycle ---')
  const org = await prisma.organization.findFirst({ where: { deletedAt: null } })
  if (!org) throw new Error('No organization found')

  const ai = new AiService()

  // 1. Schedule inquiry
  const resSchedule = await ai.generateInboxReply(org.id, {
    studioName: org.name,
    customerName: 'Lan Anh',
    incomingMessage: 'Shop ơi hôm nay có lớp Yoga nào lúc chiều tối không ạ?',
    studioContext: {
      todaySchedule: ['Hatha Yoga Cơ Bản (17:30)', 'Vinyasa Flow (19:00)'],
    },
  })
  console.log('✓ Schedule Inquiry test:', {
    intent: resSchedule.intent,
    needsHuman: resSchedule.needsHuman,
    replyPreview: resSchedule.suggestedReply.slice(0, 80),
  })
  if (resSchedule.intent !== 'SCHEDULE_INQUIRY' || resSchedule.needsHuman) {
    throw new Error('Schedule inquiry misclassified')
  }

  // 2. Pricing inquiry
  const resPricing = await ai.generateInboxReply(org.id, {
    studioName: org.name,
    customerName: 'Hoàng Minh',
    incomingMessage: 'Cho mình xin giá các gói thẻ tập theo tháng với ạ',
    studioContext: {
      pricingSummary: ['Gói 1 tháng: 1.200.000 đ', 'Gói 3 tháng: 3.200.000 đ'],
    },
  })
  console.log('✓ Pricing Inquiry test:', {
    intent: resPricing.intent,
    needsHuman: resPricing.needsHuman,
    replyPreview: resPricing.suggestedReply.slice(0, 80),
  })
  if (resPricing.intent !== 'PRICING_INQUIRY') {
    throw new Error('Pricing inquiry misclassified')
  }

  // 3. Complaint & Refund inquiry (Critical Human Escalation)
  const resRefund = await ai.generateInboxReply(org.id, {
    studioName: org.name,
    customerName: 'Thu Trang',
    incomingMessage: 'Tôi muốn khiếu nại và yêu cầu hoàn tiền gấp cho thẻ tập chưa kích hoạt của tôi',
  })
  console.log('✓ Complaint & Refund test (Human Escalation):', {
    intent: resRefund.intent,
    needsHuman: resRefund.needsHuman,
    replyPreview: resRefund.suggestedReply.slice(0, 80),
  })
  if (!resRefund.needsHuman || resRefund.intent !== 'COMPLAINT_REFUND') {
    throw new Error('Refund complaint was NOT flagged for human escalation!')
  }

  console.log('--- AI Inbox Agent Lifecycle Passed 100% ---')
}

run()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
