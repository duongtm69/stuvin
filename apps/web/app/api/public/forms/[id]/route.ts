import { type NextRequest, NextResponse } from 'next/server'
import { platformPrisma as prisma } from '@stuvin/db'
import { IntakeFormService } from '@stuvin/customer'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params
    const form = await prisma.intakeForm.findFirst({
      where: { id, isPublished: true, deletedAt: null },
      select: {
        id: true,
        organizationId: true,
        title: true,
        description: true,
        fields: true,
        isRequired: true,
      },
    })

    if (!form) {
      return NextResponse.json({ error: 'Biểu mẫu không tồn tại hoặc đã ngừng nhận thông tin' }, { status: 404 })
    }

    const org = await prisma.organization.findUnique({
      where: { id: form.organizationId },
      select: { id: true, name: true, slug: true, logo: true },
    })

    return NextResponse.json({ data: form, studio: org })
  } catch (error: unknown) {
    const err = error as { message?: string }
    return NextResponse.json({ error: err.message || 'Lỗi tải biểu mẫu' }, { status: 500 })
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params
    const form = await prisma.intakeForm.findFirst({
      where: { id, isPublished: true, deletedAt: null },
      select: { id: true, organizationId: true },
    })

    if (!form) {
      return NextResponse.json({ error: 'Biểu mẫu không tồn tại hoặc đã đóng' }, { status: 404 })
    }

    const body = await request.json()
    if (!body.customerName || !String(body.customerName).trim()) {
      return NextResponse.json({ error: 'Họ và tên là bắt buộc' }, { status: 400 })
    }

    const submission = await IntakeFormService.submitForm({
      organizationId: form.organizationId,
      formId: form.id,
      customerName: String(body.customerName).trim(),
      ...(body.customerEmail ? { customerEmail: String(body.customerEmail).trim() } : {}),
      ...(body.customerPhone ? { customerPhone: String(body.customerPhone).trim() } : {}),
      ...(body.appointmentId ? { appointmentId: String(body.appointmentId).trim() } : {}),
      ...(body.classSessionId ? { classSessionId: String(body.classSessionId).trim() } : {}),
      responses: body.responses || {},
      ...(body.signatureUrl ? { signatureUrl: String(body.signatureUrl) } : {}),
    })

    return NextResponse.json(
      {
        success: true,
        message: 'Cảm ơn bạn đã hoàn thành biểu mẫu thông tin tiếp nhận!',
        submissionId: submission.id,
      },
      { status: 201 }
    )
  } catch (error: unknown) {
    const err = error as { message?: string }
    return NextResponse.json({ error: err.message || 'Lỗi gửi biểu mẫu' }, { status: 500 })
  }
}
