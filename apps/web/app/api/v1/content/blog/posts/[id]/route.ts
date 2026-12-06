import { NextRequest, NextResponse } from 'next/server'
import {
  getBlogPostById,
  getBlogPostBySlug,
  updateBlogPost,
  deleteBlogPost,
  UpdateBlogPostSchema,
} from '@stuvin/blog'
import { requireBlogApiScope } from '@/lib/blog-api-auth'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:read')
  if (!auth.success) return auth.response

  const { id } = await context.params

  try {
    let post = await getBlogPostById(id)
    if (!post) {
      post = await getBlogPostBySlug(id, true)
    }

    if (!post) {
      return NextResponse.json({ error: 'Không tìm thấy bài viết' }, { status: 404 })
    }

    return NextResponse.json({ post })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lấy thông tin bài viết' },
      { status: 500 }
    )
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:update')
  if (!auth.success) return auth.response

  const { id } = await context.params

  let body
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Payload không hợp lệ' }, { status: 400 })
  }

  const parsed = UpdateBlogPostSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || 'Dữ liệu không hợp lệ',
        details: parsed.error.issues,
      },
      { status: 400 }
    )
  }

  try {
    const updated = await updateBlogPost(id, parsed.data, auth.actor)
    return NextResponse.json({ success: true, post: updated })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi cập nhật bài viết' },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireBlogApiScope(request, 'blog:delete')
  if (!auth.success) return auth.response

  const { id } = await context.params

  try {
    await deleteBlogPost(id, auth.actor)
    return NextResponse.json({ success: true, message: 'Đã xóa bài viết thành công' })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi xóa bài viết' },
      { status: 500 }
    )
  }
}
