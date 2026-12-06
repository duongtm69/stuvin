import { NextRequest, NextResponse } from 'next/server'
import { scheduleBlogPost, PublishValidationException } from '@stuvin/blog'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:publish')
  if (!auth.success) return auth.response

  const { id } = await context.params

  let body
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Payload không hợp lệ' }, { status: 400 })
  }

  if (!body.scheduledAt) {
    return NextResponse.json(
      { error: 'Vui lòng cung cấp thời gian xuất bản (scheduledAt)' },
      { status: 400 }
    )
  }

  const scheduledDate = new Date(body.scheduledAt)
  if (isNaN(scheduledDate.getTime())) {
    return NextResponse.json(
      { error: 'Định dạng thời gian scheduledAt không hợp lệ' },
      { status: 400 }
    )
  }

  try {
    const post = await scheduleBlogPost(id, scheduledDate, auth.actor)
    return NextResponse.json({
      success: true,
      message: `Bài viết đã được lên lịch xuất bản vào ${scheduledDate.toISOString()}`,
      post,
    })
  } catch (err) {
    if (err instanceof PublishValidationException) {
      return NextResponse.json(
        {
          error: err.message,
          validationErrors: err.validationErrors,
        },
        { status: 422 }
      )
    }
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Lỗi lên lịch xuất bản',
        validationErrors: [],
      },
      { status: 422 }
    )
  }
}
