import { NextRequest, NextResponse } from 'next/server'
import { prisma, withTenantContext } from '@stuvin/db'
import { checkRateLimit } from '@stuvin/redis'
import { z } from 'zod'
import { getWebchatSettings } from '@/lib/webchat-settings'

const publicLeadSchema = z.object({
  studioSlug: z.string().min(1).max(100),
  name: z.string().trim().min(1, 'Họ tên không được để trống').max(200),
  phone: z.string().trim().min(8, 'Số điện thoại không hợp lệ').max(30),
  email: z.string().email().optional().or(z.literal('')),
  message: z.string().max(2000).optional(),
})

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get('x-real-ip')
      || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || '127.0.0.1'
    const allowed = await checkRateLimit({ ip, endpoint: '/api/public/webchat/lead', limit: 10, windowMs: 60_000 })
    if (!allowed) {
      return NextResponse.json({ error: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.' }, {
        status: 429,
        headers: { 'Retry-After': '60' },
      })
    }

    const body = await req.json()
    const parsed = publicLeadSchema.parse(body)

    const isPlatformInquiry = parsed.studioSlug === 'stuvin-platform'
    const org = isPlatformInquiry
      ? await prisma.organization.findFirst({
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          select: { id: true, settings: true },
        })
      : await prisma.organization.findUnique({
          where: { slug: parsed.studioSlug, deletedAt: null },
          select: { id: true, settings: true },
        })

    if (!org) {
      return NextResponse.json({ error: 'Studio không tồn tại' }, { status: 404 })
    }

    if (!isPlatformInquiry && !getWebchatSettings(org.settings).isEnabled) {
      return NextResponse.json({ error: 'Studio chưa bật Webchat' }, { status: 403 })
    }

    const lead = await withTenantContext(org.id, async (tx) => {
      // Find default pipeline and stage
      let pipeline = await tx.leadPipeline.findFirst({
        where: { organizationId: org.id, isDefault: true, deletedAt: null },
        include: { stages: { where: { deletedAt: null }, orderBy: { position: 'asc' } } },
      })

      if (!pipeline || pipeline.stages.length === 0) {
        pipeline = await tx.leadPipeline.findFirst({
          where: { organizationId: org.id, deletedAt: null },
          include: { stages: { where: { deletedAt: null }, orderBy: { position: 'asc' } } },
        })
      }

      const firstStage = pipeline?.stages[0]
      if (!firstStage) return null

      // Check if lead already exists with this phone
      const existingLead = await tx.lead.findFirst({
        where: { organizationId: org.id, phone: parsed.phone, deletedAt: null },
      })

      if (existingLead) {
        await tx.leadActivity.create({
          data: {
            organizationId: org.id,
            leadId: existingLead.id,
            type: 'NOTE',
            actorId: 'webchat_visitor',
            occurredAt: new Date(),
            payload: {
              content: `Khách liên hệ lại qua biểu mẫu tư vấn: "${parsed.message || 'Yêu cầu tư vấn trực tuyến'}"`,
            },
          },
        })
        return existingLead
      }

      return tx.lead.create({
        data: {
          organizationId: org.id,
          pipelineStageId: firstStage.id,
          displayName: parsed.name,
          phone: parsed.phone,
          email: parsed.email || null,
          source: 'WEBSITE',
          sourceKey: 'webchat_lead_form',
          lifecycleStatus: 'OPEN',
          activities: {
            create: {
              type: 'NOTE',
              actorId: 'webchat_visitor',
              occurredAt: new Date(),
              payload: {
                content: parsed.message
                  ? `Tin nhắn từ Webchat: "${parsed.message}"`
                  : 'Khách gửi yêu cầu tư vấn qua biểu mẫu trên website.',
              },
            },
          },
        },
      })
    }, undefined, { maxWait: 15000, timeout: 45000 })

    if (!lead) {
      return NextResponse.json({ error: 'Studio chưa thiết lập quy trình phễu leads' }, { status: 400 })
    }

    return NextResponse.json({
      success: true,
      message: 'Thông tin của bạn đã được gửi thành công!',
      leadId: lead.id,
    })
  } catch (error) {
    console.error('[POST /api/public/webchat/lead] error:', error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Thông tin gửi lên không hợp lệ' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Không thể gửi thông tin lúc này' }, { status: 500 })
  }
}
