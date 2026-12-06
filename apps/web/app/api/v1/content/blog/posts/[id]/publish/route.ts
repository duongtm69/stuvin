import { NextRequest, NextResponse } from 'next/server'
import { publishBlogPost, PublishValidationException } from '@stuvin/blog'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  // STRICT: Requires blog:publish scope
  const auth = await requireBlogApiScope(request, 'blog:publish')
  if (!auth.success) return auth.response

  const { id } = await context.params

  try {
    const post = await publishBlogPost(id, auth.actor)
    return NextResponse.json({
      success: true,
      message: 'Bài viết đã được xuất bản công khai',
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
        error: err instanceof Error ? err.message : 'Lỗi xuất bản bài viết',
        validationErrors: [],
      },
      { status: 422 }
    )
  }
}
