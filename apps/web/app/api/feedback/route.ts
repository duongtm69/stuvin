/**
 * apps/web/app/api/feedback/route.ts
 *
 * Product Feedback API (STUVIN Parity).
 * Receives feedback from studio staff/owners and persists to PostgreSQL.
 */

import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { prisma } from '@stuvin/db'
import { auth } from '@stuvin/auth'
import { getTenantContext } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

export interface FeedbackRecord {
  id: string
  organizationId: string
  userId: string
  userEmail: string
  userName: string
  pageUrl?: string | null
  subject: string
  problemContext: string
  proposedSolution?: string | null
  businessValue?: string | null
  urgency?: string | null
  attachments?: unknown
  status: string
  createdAt: Date | string
  updatedAt: Date | string
}

interface DynamicPrismaClient {
  feedback?: {
    create: (args: { data: Record<string, unknown> }) => Promise<FeedbackRecord>
    findMany: (args: { where: { organizationId: string }; orderBy: { createdAt: 'desc' }; take: number }) => Promise<FeedbackRecord[]>
  }
}

const feedbackSchema = z.object({
  subject: z.string().min(1, 'Vui lòng nhập tiêu đề').max(200, 'Tiêu đề không quá 200 ký tự'),
  problemContext: z.string().min(1, 'Vui lòng mô tả vấn đề/bối cảnh').max(5000),
  proposedSolution: z.string().max(5000).optional().nullable(),
  businessValue: z.enum([
    'TIME_SAVINGS',
    'REVENUE_INCREASE',
    'LEGAL_REGULATORY_COMPLIANCE',
    'IMPROVED_END_USER_EXPERIENCE',
    'OTHER',
  ]).optional().nullable(),
  urgency: z.enum([
    'DESIRABLE',
    'IMPORTANT',
    'CRITICAL',
  ]).optional().nullable(),
  pageUrl: z.string().max(1000).optional().nullable(),
  attachments: z.array(z.object({
    name: z.string(),
    url: z.string(),
    size: z.number().optional(),
    type: z.string().optional(),
  })).optional().nullable(),
})

export async function POST(request: NextRequest) {
  try {
    const tenantCtx = await getTenantContext()
    if (!tenantCtx) {
      return NextResponse.json({ error: 'Tenant context required' }, { status: 401 })
    }

    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const body = await request.json()
    const parsed = feedbackSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu không hợp lệ', details: parsed.error.format() },
        { status: 400 },
      )
    }

    const { subject, problemContext, proposedSolution, businessValue, urgency, pageUrl, attachments } = parsed.data

    let feedback: FeedbackRecord | undefined
    const prismaClient = prisma as unknown as DynamicPrismaClient

    if (prismaClient.feedback && typeof prismaClient.feedback.create === 'function') {
      feedback = await prismaClient.feedback.create({
        data: {
          organizationId: tenantCtx.organizationId,
          userId: session.user.id,
          userEmail: session.user.email,
          userName: session.user.name,
          pageUrl: pageUrl || null,
          subject,
          problemContext,
          proposedSolution: proposedSolution || null,
          businessValue: businessValue || null,
          urgency: urgency || null,
          attachments: attachments || [],
          status: 'PENDING',
        },
      })
    } else {
      const id = 'fb_' + Math.random().toString(36).substring(2, 11) + Date.now().toString(36)
      const results = await prisma.$queryRaw<FeedbackRecord[]>`
        INSERT INTO "feedbacks" (
          "id", "organizationId", "userId", "userEmail", "userName", "pageUrl",
          "subject", "problemContext", "proposedSolution", "businessValue", "urgency",
          "attachments", "status", "createdAt", "updatedAt"
        ) VALUES (
          ${id},
          ${tenantCtx.organizationId},
          ${session.user.id},
          ${session.user.email},
          ${session.user.name},
          ${pageUrl || null},
          ${subject},
          ${problemContext},
          ${proposedSolution || null},
          ${businessValue ? businessValue : null}::"FeedbackBusinessValue",
          ${urgency ? urgency : null}::"FeedbackUrgency",
          ${attachments ? JSON.stringify(attachments) : null}::jsonb,
          'PENDING'::"FeedbackStatus",
          NOW(),
          NOW()
        )
        RETURNING *;
      `
      feedback = results[0]
    }

    return NextResponse.json({
      success: true,
      message: 'Feedback submitted successfully',
      data: feedback,
    }, { status: 201 })
  } catch (error: unknown) {
    console.error('[API Feedback] Error submitting feedback:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error while saving feedback' },
      { status: 500 },
    )
  }
}

export async function GET(_request: NextRequest) {
  try {
    const tenantCtx = await getTenantContext()
    if (!tenantCtx) {
      return NextResponse.json({ error: 'Tenant context required' }, { status: 401 })
    }

    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    let feedbacks: FeedbackRecord[]
    const prismaClient = prisma as unknown as DynamicPrismaClient

    if (prismaClient.feedback && typeof prismaClient.feedback.findMany === 'function') {
      feedbacks = await prismaClient.feedback.findMany({
        where: {
          organizationId: tenantCtx.organizationId,
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      })
    } else {
      feedbacks = await prisma.$queryRaw<FeedbackRecord[]>`
        SELECT * FROM "feedbacks"
        WHERE "organizationId" = ${tenantCtx.organizationId}
        ORDER BY "createdAt" DESC
        LIMIT 50;
      `
    }

    return NextResponse.json({
      success: true,
      data: feedbacks,
    })
  } catch (error: unknown) {
    console.error('[API Feedback] Error listing feedbacks:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    )
  }
}
